import { describe, expect, it } from 'vitest';
import { composeMessage } from '../src/lib/messages';
import { summarize } from '../src/lib/bullpen';

const pen = summarize([
  { seq: 1, call: 'T', mph: 74, pitchType: 'Fastball' },
  { seq: 2, call: 'Z', mph: 72, pitchType: 'Fastball' },
  { seq: 3, call: 'O', mph: null, pitchType: 'Changeup' },
  { seq: 4, call: '?', mph: null, pitchType: '' },
]);
const base = { firstName: 'Avery', armFeel: 'good' as const, stop: false, bullpen: pen, focus: [], planLink: null };

describe('player messages', () => {
  it('reports the bullpen with its denominators and no score', () => {
    const t = composeMessage(base);
    expect(t).toMatch(/^Hi Avery/);
    expect(t).toContain('Bullpen: 4 pitches.');
    expect(t).toContain('On target 1 of 3, in the zone 2 of 3.');
    expect(t).toContain('Radar: top 74, average 73 mph over 2 pitches.');
    expect(t).not.toMatch(/%|score/i);
  });

  it('pain or an open concern sends him to the athletic trainer with no stats and no workout', () => {
    const t = composeMessage({ ...base, stop: true, focus: ['Stay tall'], planLink: 'https://x/plan.html' });
    expect(t).toMatch(/athletic trainer clears you/);
    expect(t).not.toContain('Bullpen');
    expect(t).not.toContain('Stay tall');
    expect(t).not.toContain('plan.html');
  });

  it('uses at most two coach priorities', () => {
    expect(composeMessage({ ...base, focus: ['Stay tall', ''] })).toContain('Focus this week: Stay tall');
    const t = composeMessage({ ...base, focus: ['A', 'B', 'C'] });
    expect(t).toContain('1. A\n2. B');
    expect(t).not.toContain('C');
  });

  it('mentions a tired or sore arm and adds the plan link only when given', () => {
    expect(composeMessage({ ...base, armFeel: 'sore' })).toMatch(/still sore, see the athletic trainer/);
    expect(composeMessage({ ...base, armFeel: 'tired' })).toMatch(/tired or tight/);
    expect(composeMessage(base)).not.toMatch(/arm care/);
    expect(composeMessage({ ...base, planLink: 'https://x/plan.html' })).toContain('https://x/plan.html');
  });

  it('leaves out the bullpen line when he did not throw one, and uses no em dashes', () => {
    const t = composeMessage({ ...base, bullpen: null, armFeel: 'tired' });
    expect(t).not.toContain('Bullpen');
    expect(t).not.toContain('\u2014');
  });
});

import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach } from 'vitest';
import { db } from '../src/db';
import { clearAll } from '../src/lib/backup';
import { seedFictional } from '../src/lib/seed';
import { BLANK_SETUP, emptyPlan } from '../src/lib/bullpen';
import { Messages } from '../src/pages/Messages';

describe('player messages page', () => {
  beforeEach(async () => { await clearAll(db); localStorage.clear(); });
  afterEach(() => cleanup());

  it('writes one message per player from the day\u2019s records, keeps his focus, and marks sent', async () => {
    await seedFictional(db);
    const [a, b] = (await db.athletes.toArray()).sort((x, y) => x.lastName.localeCompare(y.lastName));
    const date = '2026-12-19';
    const at = `${date}T16:00:00Z`;
    const ck = { date, at, restriction: 'none', lastResponse: 'normal', recentWork: 'none', pitchesElsewhereToday: null, rest: 'enough', planReviewed: true, coachReviewed: true, note: '' } as const;
    await db.checkins.bulkAdd([{ ...ck, athleteId: a.id, armFeel: 'good' }, { ...ck, athleteId: b.id, armFeel: 'pain' }]);
    await db.sessions.add({ id: 's1', athleteId: a.id, date, groupId: null, lane: 1, radar: true, setup: BLANK_SETUP, planned: emptyPlan(), status: 'finished', stopped: false, source: 'live', note: '', startedAt: at, finishedAt: at });
    await db.pitches.bulkAdd([
      { id: 's1:1', sessionId: 's1', athleteId: a.id, date, seq: 1, pitchType: 'Fastball', call: 'T', mph: 70, source: 'live', at },
      { id: 's1:2', sessionId: 's1', athleteId: a.id, date, seq: 2, pitchType: 'Fastball', call: 'O', mph: 72, source: 'live', at },
    ]);

    const user = userEvent.setup();
    render(<Messages date={date} />);
    const boxes = await screen.findAllByLabelText('Message');
    expect(boxes).toHaveLength(2);
    const texts = boxes.map((x) => (x as HTMLTextAreaElement).value);
    expect(texts.find((t) => t.includes('Bullpen: 2 pitches.'))).toContain('On target 1 of 2');
    expect(texts.find((t) => t.includes('athletic trainer clears you'))).toBeTruthy();

    const cardA = boxes.find((x) => (x as HTMLTextAreaElement).value.includes('Bullpen'))!.closest('section')!;
    await user.type(within(cardA).getByLabelText('Focus 1'), 'Finish over the front leg');
    expect((within(cardA).getByLabelText('Message') as HTMLTextAreaElement).value).toContain('Focus this week: Finish over the front leg');
    expect((await db.athletes.get(a.id))!.focus).toEqual(['Finish over the front leg']);

    await user.click(within(cardA).getByLabelText(/Sent in GameChanger/));
    expect(within(cardA).getByText('Sent')).toBeTruthy();
    expect(localStorage.getItem(`msgSent:${date}:${a.id}`)).toBe('1');
  });
});
