import { describe, expect, it } from 'vitest';
import { Rating } from 'ts-fsrs';
import { checkAnswer, findDuplicate, levenshtein, normalize } from '../src/lib/names';
import { applyReview, buildQueue, gradeFor, newMemoryCards, pickChoices } from '../src/lib/memory';
import { mapHeaders, proposeStage, scaleIndex, splitRow, FIELDS, templateCsv, splitFullName } from '../src/lib/intake';
import { suggestImages } from '../src/lib/mnemonics';
import type { Athlete } from '../src/types';

function ath(id: string, firstName: string, lastName: string, extra: Partial<Athlete> = {}): Athlete {
  return { id, firstName, lastName, preferredName: '', pronunciation: '', birthDate: '', gradYear: null, level: '', jersey: '', throws: '',
    positions: [], photo: null, pronunciationAudio: null, faceCue: '', mnemonic: '', fictional: true, archived: false, createdAt: '', updatedAt: '', ...extra };
}

describe('names', () => {
  it('normalizes accents and punctuation', () => {
    expect(normalize("José O'Neil-Ruiz")).toBe('joseoneilruiz');
    expect(levenshtein('jackson', 'jakson')).toBe(1);
  });
  it('blocks an exact duplicate and flags a possible one', () => {
    const a = ath('1', 'Mason', 'Brooks', { birthDate: '2009-04-02' });
    expect(findDuplicate({ firstName: 'mason', lastName: 'BROOKS', birthDate: '2009-04-02' }, [a]).kind).toBe('exact');
    expect(findDuplicate({ firstName: 'Mason', lastName: 'Brooks', birthDate: '' }, [a]).kind).toBe('possible');
    expect(findDuplicate({ firstName: 'Mason', lastName: 'Brooks', birthDate: '2009-04-02', id: '1' }, [a]).kind).toBe('none');
    expect(findDuplicate({ firstName: 'Mason', lastName: 'Banks', birthDate: '' }, [a]).kind).toBe('none');
  });
  it('accepts first, preferred or full name and logs mix-ups', () => {
    const jack = ath('j', 'Jack', 'Thornton');
    const jax = ath('x', 'Jackson', 'Reyes', { preferredName: 'Jax' });
    const all = [jack, jax];
    expect(checkAnswer('jack', jack, all).correct).toBe(true);
    expect(checkAnswer('Jack Thornton', jack, all).correct).toBe(true);
    expect(checkAnswer('Jax', jax, all).correct).toBe(true);
    expect(checkAnswer('Jakson', jax, all).correct).toBe(true); // one typo allowed on longer names
    const wrong = checkAnswer('Jackson', jack, all);
    expect(wrong.correct).toBe(false);
    expect(wrong.confusedWith?.id).toBe('x');
    expect(checkAnswer('', jack, all).correct).toBe(false);
  });
});

describe('memory scheduling', () => {
  it('grades by correctness and speed', () => {
    expect(gradeFor(false, 1000, 'f2n')).toBe(Rating.Again);
    expect(gradeFor(true, 2000, 'f2n')).toBe(Rating.Easy);
    expect(gradeFor(true, 6000, 'f2n')).toBe(Rating.Good);
    expect(gradeFor(true, 12000, 'f2n')).toBe(Rating.Hard);
  });
  it('schedules a missed name sooner than a known one', () => {
    const now = new Date('2026-12-12T15:00:00Z');
    const [card] = newMemoryCards('a', now);
    const good = applyReview(card, Rating.Easy, now);
    const again = applyReview(card, Rating.Again, now);
    expect(again.due).toBeLessThan(good.due);
    const later = new Date(good.due + 1000);
    const missedAfterKnown = applyReview(good, Rating.Again, later);
    const knownAgain = applyReview(good, Rating.Good, later);
    expect(missedAfterKnown.due).toBeLessThan(knownAgain.due);
  });
  it('builds a due queue that avoids back-to-back repeats', () => {
    const now = new Date('2026-12-12T15:00:00Z');
    const cards = ['a', 'b', 'c'].flatMap((id) => newMemoryCards(id, new Date(now.getTime() - 1000)));
    const q = buildQueue(cards, now);
    expect(q).toHaveLength(6);
    for (let i = 1; i < q.length; i++) expect(q[i].athleteId).not.toBe(q[i - 1].athleteId);
    const future = newMemoryCards('d', new Date(now.getTime() + 864e5));
    expect(buildQueue(future, now)).toHaveLength(0);
  });
  it('offers four faces including the target and past mix-ups', () => {
    const all = ['t', 'a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));
    const choices = pickChoices('t', all, ['e']);
    expect(choices).toHaveLength(4);
    expect(choices.map((c) => c.id)).toContain('t');
    expect(choices.map((c) => c.id)).toContain('e');
    expect(new Set(choices.map((c) => c.id)).size).toBe(4);
  });
});

describe('mnemonics', () => {
  it('suggests pictures from the name only', () => {
    expect(suggestImages('Mason', 'Brooks')).toEqual(['Mason: a brick mason laying bricks', 'Brooks: a babbling brook']);
    expect(suggestImages('Luke', 'Hartley')[0]).toBe('Hartley starts like hart: a deer with antlers');
    expect(suggestImages('Xyz', 'Qwv')).toEqual([]);
  });
});

describe('intake', () => {
  const q = (id: string) => FIELDS.find((f) => f.id === id)!.question;
  it('maps form headers, including slightly different wording', () => {
    const headers = ['Timestamp', 'Full name', 'Preferred name, and how to say it', 'When did you last throw at all?', 'Right now, how does your throwing arm feel?', 'How does your arm usually feel the day after you throw hard?', 'Any current restriction from a doctor or trainer?'];
    const m = mapHeaders(headers);
    expect(m.fullName).toBe('Full name');
    expect(m.preferredName).toBe('Preferred name, and how to say it');
    expect(m.armFeel).toBe('Right now, how does your throwing arm feel?');
    expect(m.dayAfter).toBe('How does your arm usually feel the day after you throw hard?');
    expect(m.restriction).toBe('Any current restriction from a doctor or trainer?');
    expect(m.goal).toBeNull();
  });
  it('maps every question in the template to its own column', () => {
    const headers = templateCsv().trim().split('","').map((h) => h.replace(/^"|"$/g, '').replace(/""/g, '"'));
    const m = mapHeaders(headers);
    for (const f of FIELDS) expect(m[f.id], f.id).toBe(f.question);
    expect(q('armFeel')).toContain('arm feel');
  });
  it('keeps health answers out of the general fields', () => {
    const m = mapHeaders(FIELDS.map((f) => f.question));
    const row = Object.fromEntries(FIELDS.map((f) => [f.question, `answer ${f.id}`]));
    const { fields, health } = splitRow(row, m);
    expect(health.armFeel).toBe('answer armFeel');
    expect(fields.armFeel).toBeUndefined();
    expect(fields.goal).toBe('answer goal');
  });
  it('reads answer scales without confusing similar options', () => {
    expect(scaleIndex('2 to 4 weeks', ['within 2 weeks', '2 to 4 weeks'])).toBe(1);
    expect(scaleIndex('Within 2 weeks', ['within 2 weeks', '2 to 4 weeks'])).toBe(0);
    expect(scaleIndex('', ['a'])).toBeNull();
  });
  it('splits full names', () => {
    expect(splitFullName('Mateo De La Cruz')).toEqual({ firstName: 'Mateo', lastName: 'De La Cruz' });
  });

  const base = { lastThrow: 'Within 2 weeks', longestBreak: '2 to 3 months', daysPerWeek: '3 to 4', bullpens: '3 to 5', lastMound: 'Within 2 weeks' };
  it('holds anyone reporting pain or a restriction, whatever else they say', () => {
    expect(proposeStage(base, { armFeel: 'Painful' })).toMatchObject({ hold: true, stage: null });
    expect(proposeStage(base, { armFeel: 'Normal', restriction: 'No throwing until Jan 5' })).toMatchObject({ hold: true });
    expect(proposeStage(base, { armFeel: 'Normal', restriction: 'None' }).hold).toBe(false);
  });
  it('asks for more information when key answers are missing', () => {
    const p = proposeStage({ lastThrow: '' }, {});
    expect(p.stage).toBeNull();
    expect(p.hold).toBe(false);
    expect(p.reasons[0]).toContain('Not enough information');
  });
  it('proposes rest when the annual break looks incomplete', () => {
    expect(proposeStage({ ...base, longestBreak: '2 to 4 weeks' }, { armFeel: 'Normal' }).stage).toBe(1);
  });
  it('restarts with catch play after a month or more off', () => {
    expect(proposeStage({ ...base, lastThrow: '2 to 3 months', longestBreak: '2 to 3 months' }, { armFeel: 'Normal' }).stage).toBe(2);
  });
  it('starts an active pitcher at submaximal mound work, never game intent', () => {
    expect(proposeStage(base, { armFeel: 'Normal' }).stage).toBe(5);
    expect(proposeStage({ ...base, bullpens: 'None' }, { armFeel: 'Normal' }).stage).toBe(3);
    expect(proposeStage({ ...base, daysPerWeek: '1 to 2' }, { armFeel: 'Normal' }).stage).toBe(2);
  });
  it('drops a sore arm back to catch play and flags it', () => {
    const p = proposeStage(base, { armFeel: 'Sore' });
    expect(p.stage).toBe(2);
    expect(p.flags.join(' ')).toContain('athletic trainer');
  });
  it('flags catching and heavy throwing methods', () => {
    const p = proposeStage({ ...base, catching: 'Yes, about 20 games', methods: 'Weighted balls: regularly' }, { armFeel: 'Normal', injuries: 'Elbow 2025' });
    expect(p.flags.length).toBe(3);
  });
});
