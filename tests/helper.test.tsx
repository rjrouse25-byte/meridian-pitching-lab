import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { db } from '../src/db';
import { clearAll } from '../src/lib/backup';
import { applyMerge, boiseDate, loadDay, playerCode, previewMerge } from '../src/lib/bullpen';
import { decodeCards, encodeCard, ensureSession, findByCode, loadCards, toRecords, type HelperCard } from '../src/lib/helper';
import { seedFictional } from '../src/lib/seed';

const A = 'demo-mason-brooks';

function card(extra: Partial<HelperCard> = {}): HelperCard {
  return {
    id: 'c1', code: playerCode(A), date: boiseDate(), effort: 'Moderate', start: 'Stretch', rubber: 'Middle', limit: 20, note: '', stopped: false,
    pitches: [{ seq: 1, type: 'Fastball', call: 'T', mph: 72 }, { seq: 2, type: '', call: '?', mph: null }, { seq: 3, type: 'Changeup', call: 'Z', mph: null }],
    ...extra,
  };
}

beforeEach(async () => {
  await clearAll(db);
  await seedFictional(db);
  localStorage.clear();
});
afterEach(() => cleanup());

describe('helper cards', () => {
  it('round-trips through plain text', () => {
    const c = card({ note: 'felt tight | after 10' });
    const [back] = decodeCards(`Here you go\n${encodeCard(c)}\nthanks`);
    expect(back.code).toBe(c.code);
    expect(back.pitches).toEqual(c.pitches);
    expect(back.note).toBe('felt tight   after 10');
    expect(() => decodeCards('hello')).toThrow();
    expect(() => decodeCards(encodeCard(c).replace('2|-|?|-', '2|-|X|-'))).toThrow();
  });

  it('keeps windup or stretch on every pitch, and reads older cards without it', () => {
    const c: HelperCard = { id: 'w1', code: 'P-ABC', date: '2026-12-19', effort: '', start: 'Both', rubber: '', limit: 20, stopped: false, note: '',
      pitches: [{ seq: 1, type: 'Fastball', call: 'T', mph: null, start: 'Windup' }, { seq: 2, type: '', call: 'Z', mph: null, start: 'Stretch' }] };
    const [back] = decodeCards(encodeCard(c));
    expect(back.pitches.map((p) => p.start)).toEqual(['Windup', 'Stretch']);
    expect(toRecords(back, 'a').pitches.map((p) => p.start)).toEqual(['Windup', 'Stretch']);
    const old = decodeCards(encodeCard(c).replace('1|Fastball|T|-|Windup', '1|Fastball|T|-'));
    expect(old[0].pitches[0].start).toBeUndefined();
  });

  it('imports once by code: pasting twice does not double count', async () => {
    const athletes = await db.athletes.toArray();
    const id = findByCode(card().code, athletes)!;
    expect(id).toBe(A);
    for (let i = 0; i < 2; i++) {
      const { session, pitches } = toRecords(card(), id);
      await ensureSession(db, session);
      const saved = await db.pitches.where('sessionId').equals(session.id).toArray();
      await applyMerge(db, session.id, previewMerge(saved, pitches), new Set());
    }
    expect(await db.pitches.count()).toBe(3);
    expect((await loadDay(db, A, boiseDate())).usedToday).toBe(3);
  });

  it('a stop on the helper phone becomes a hold on the coach phone', async () => {
    const { session } = toRecords(card({ stopped: true, note: 'elbow' }), A);
    await ensureSession(db, session);
    await ensureSession(db, session);
    expect((await db.concerns.toArray()).length).toBe(1);
    expect((await loadDay(db, A, boiseDate())).gate.status).toBe('hold');
  });

  it('helper taps names, switches between pitchers and comes back to the same card', async () => {
    localStorage.setItem('helper.roster', JSON.stringify([['P-AAA', 'Mason B.'], ['P-BBB', 'Jack T.']]));
    window.location.hash = '#/helper';
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: '70%' }));
    await user.click(screen.getByRole('button', { name: 'Mason B.' }));
    expect(await screen.findByRole('heading', { name: 'Mason B.' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'T Target' }));
    await user.type(screen.getByLabelText('Radar mph for this pitch'), '71');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(loadCards()[0].pitches[0].mph).toBe(71);
    await user.click(screen.getByRole('button', { name: '+ Pitcher' }));
    await user.click(screen.getByRole('button', { name: 'Jack T.' }));
    await user.click(await screen.findByRole('button', { name: 'O Out' }));
    await user.click(screen.getByRole('tab', { name: /Mason B\..*1 pitch\b/ }));
    expect(await screen.findByText('Pitch 2')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '+ Pitcher' }));
    await user.click(screen.getByRole('button', { name: 'Mason B.' }));
    expect(await screen.findByText('Pitch 2')).toBeTruthy(); // same card, not a new one
    const saved = loadCards();
    expect(saved.map((c) => [c.code, c.pitches.length, c.effort])).toEqual([['P-AAA', 1, '70%'], ['P-BBB', 1, '70%']]);
    localStorage.removeItem('helper.roster');
  });

  it('helper screen charts a pitcher by code with no roster or tabs', async () => {
    window.location.hash = '#/helper';
    render(<App />);
    const user = userEvent.setup();
    expect(screen.queryByText('Roster')).toBeNull();
    await user.type(await screen.findByLabelText('Player code from the pitching coach'), 'rcb');
    await user.click(screen.getByRole('button', { name: 'Start charting' }));
    await user.type(screen.getByLabelText('Radar mph for this pitch'), '70');
    await user.click(screen.getByRole('button', { name: 'T Target' }));
    await user.click(screen.getByRole('button', { name: 'Stretch' }));
    await user.click(screen.getByRole('button', { name: 'O Out' }));
    expect(screen.getByText(/Saved #2 · Stretch/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Undo last' }));
    await user.click(screen.getByRole('button', { name: 'End bullpen at 1' }));
    await user.click(screen.getByRole('button', { name: 'Finished his pitches' }));
    const saved = loadCards();
    expect(saved[0].code).toBe('P-RCB');
    expect(saved[0].pitches).toEqual([{ seq: 1, type: 'Fastball', call: 'T', mph: 70, start: 'Windup' }]);
    expect(saved[0].done).toBe(true);
    expect(screen.getByRole('button', { name: 'Send to coach' })).toBeTruthy();
  });
});
