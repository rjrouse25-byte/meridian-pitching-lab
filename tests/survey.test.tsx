import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { db } from '../src/db';
import { clearAll } from '../src/lib/backup';
import { seedFictional } from '../src/lib/seed';
import { boiseDate, playerCode } from '../src/lib/bullpen';
import { mirrorReports } from '../src/lib/survey';
import { addDays, readiness } from '../src/lib/readiness';

describe('player throwing check', () => {
  beforeEach(async () => { await clearAll(db); await seedFictional(db); localStorage.clear(); });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.location.hash = ''; });

  it('adds each report once as throwing days and an outing, and readiness counts them', async () => {
    const a = (await db.athletes.toArray())[0];
    const today = boiseDate();
    const report = { id: 'report-0001', code: playerCode(a.id), days: [addDays(today, -1), addDays(today, -3), addDays(today, -3)], outing_date: addDays(today, -2), outing_pitches: 25, outing_kind: 'Lesson', created_at: new Date().toISOString() };
    expect((await mirrorReports(db, [report, { ...report, id: 'report-0002', code: 'P-ZZZ' }])).added).toBe(1);
    expect((await mirrorReports(db, [report])).added).toBe(0); // never twice
    const other = await db.otherThrows.where('athleteId').equals(a.id).toArray();
    expect(other.filter((o) => o.kind === 'catch')).toHaveLength(2);
    expect(other.find((o) => o.kind === 'outing')!.count).toBe(25);
    const r = readiness({ today, team: 'Varsity', sessions: [], pitches: [], other, checkins: [], concerns: [], intakes: [] });
    expect(r.built).toBe(25);
    expect(r.throwingDays7).toBe(3);
  });

  it('a player picks his name, taps days and sends with no health question', async () => {
    const calls: Array<{ fn: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const fn = url.split('/rpc/')[1];
      calls.push({ fn, body: JSON.parse(String(init.body)) });
      const out = fn === 'survey_roster' ? [['P-ABC', 'Sam T.'], ['P-DEF', 'Leo R.']] : null;
      return new Response(out ? JSON.stringify(out) : '', { status: 200 });
    }));
    const key = 'a'.repeat(36);
    window.location.hash = `#/survey?s=${key}`;
    render(<App />);
    const u = userEvent.setup();
    await u.selectOptions(await screen.findByLabelText('Your name'), 'P-DEF');
    await u.click(screen.getByRole('button', { name: 'Today' }));
    await u.click(screen.getByRole('button', { name: /Add a bullpen/ }));
    await u.type(screen.getByLabelText('Pitches'), '30');
    await u.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Sent. Thanks!')).toBeTruthy();
    const push = calls.find((c) => c.fn === 'push_report')!;
    expect(push.body).toMatchObject({ survey_key: key, code: 'P-DEF', days: [boiseDate()], outing_pitches: 30, outing_kind: 'Bullpen' });
    expect(Object.keys(push.body).some((k) => /pain|arm|health/i.test(k))).toBe(false);
    await waitFor(() => expect(screen.queryByText(/athletic trainer/)).toBeTruthy());
  });
});
