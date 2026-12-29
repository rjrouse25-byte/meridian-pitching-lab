import { blankTest } from '../src/lib/testDay';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A tiny in-memory stand-in for the Supabase server, enough to check what the app reads and writes.
type Row = Record<string, unknown>;
const server = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  session: null as null | { user: { id: string }; access_token: string },
  writes: [] as Array<[string, string, unknown]>,
}));

vi.mock('@supabase/supabase-js', () => {
  function query(table: string) {
    let rows = () => server.tables[table] ?? [];
    const filters: Array<(r: Row) => boolean> = [];
    let op: { kind: 'select' | 'insert' | 'update' | 'upsert' | 'delete'; value?: unknown } = { kind: 'select' };
    let single = false;
    const run = () => {
      if (op.kind === 'insert') { const v = { id: `r${Math.random()}`, created_at: new Date().toISOString(), ...(op.value as Row) }; (server.tables[table] ??= []).push(v); server.writes.push([table, 'insert', op.value]); return { data: v, error: null }; }
      if (op.kind === 'upsert') { const v = op.value as Row; const t = (server.tables[table] ??= []); const same = (r: Row) => (v.id !== undefined ? r.id === v.id : r.player_id === v.player_id && r.day === v.day); const i = t.findIndex(same); if (i >= 0) t[i] = v; else t.push(v); server.writes.push([table, 'upsert', v]); return { data: null, error: null }; }
      const hit = rows().filter((r) => filters.every((f) => f(r)));
      if (op.kind === 'delete') { server.tables[table] = rows().filter((r) => !hit.includes(r)); server.writes.push([table, 'delete', null]); return { data: null, error: null }; }
      if (op.kind === 'update') { hit.forEach((r) => Object.assign(r, op.value)); server.writes.push([table, 'update', op.value]); return { data: null, error: null }; }
      return { data: single ? hit[0] ?? null : hit, error: null };
    };
    const b: Record<string, unknown> = {
      select: () => b, order: () => b, limit: () => b,
      eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return b; },
      in: (k: string, v: unknown[]) => { filters.push((r) => v.includes(r[k])); return b; },
      delete: () => { op = { kind: 'delete' }; return b; },
      gte: (k: string, v: string) => { filters.push((r) => String(r[k]) >= v); return b; },
      maybeSingle: () => { single = true; return b; },
      insert: (v: unknown) => { op = { kind: 'insert', value: v }; return b; },
      update: (v: unknown) => { op = { kind: 'update', value: v }; return b; },
      upsert: (v: unknown) => { op = { kind: 'upsert', value: v }; return b; },
      then: (res: (x: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
    };
    return b;
  }
  return {
    createClient: () => ({
      from: query,
      auth: {
        getSession: async () => ({ data: { session: server.session } }),
        signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
          const u = (server.tables.users ?? []).find((x) => x.email === email && x.password === password);
          if (!u) return { error: { message: 'Invalid login credentials' } };
          server.session = { user: { id: u.id as string }, access_token: 't' };
          return { error: null };
        },
        signOut: async () => { server.session = null; },
      },
    }),
  };
});

import { db } from '../src/db';
import { clearAll } from '../src/lib/backup';
import { seedFictional } from '../src/lib/seed';
import { BLANK_SETUP, emptyPlan, loadDay } from '../src/lib/bullpen';
import { summarizeDay, syncPlayers } from '../src/lib/playerApp';
import { PlanPage } from '../src/plan/PlanPage';
import { addDays, planForRole, schedule } from '../src/plan/cycle';
import { CoachPage, flagsFor } from '../src/coach/CoachPage';
import { drillProgress } from '../src/lib/logs';

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Boise' }).format(new Date());
const P1: Record<string, unknown> = { id: 'p1', user_id: 'u1', local_id: 'L1', first_name: 'Avery', last_name: 'Stone', username: 'averys', arm_permission: true, focus: ['Stay tall'], trainer_program: [] as string[], trainer_note: '', active: true };

beforeEach(() => {
  server.tables = { users: [{ id: 'u1', email: 'averys@accounts.meridian-pitching-lab.app', password: 'abcd-efgh' }], players: [{ ...P1 }], player_checkins: [], player_bullpens: [], player_throws: [], player_armcare: [], drills: [], drill_logs: [], player_tests: [] };
  server.session = null;
  server.writes = [];
  localStorage.clear();
});
afterEach(() => cleanup());

describe('player app', () => {
  it('signs in with a username, shows his focus, and saves a two-tap check-in', async () => {
    const user = userEvent.setup();
    render(<PlanPage />);
    await user.type(await screen.findByLabelText('Username'), 'AveryS');
    await user.type(screen.getByLabelText('Password'), 'abcd-efgh');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Avery')).toBeTruthy();
    expect(screen.getByText('Pitching Lab')).toBeTruthy();
    expect(screen.getByText('Stay tall')).toBeTruthy();
    await user.click(await screen.findByRole('button', { name: '3' }));
    await user.click(screen.getByRole('button', { name: 'Elbow' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(server.tables.player_checkins).toHaveLength(1));
    expect(server.tables.player_checkins[0]).toMatchObject({ player_id: 'p1', day: today, arm_scale: 3, areas: ['Elbow'], flag: '' });
    // 3 picks the light version of today's piece of the bullpen-to-bullpen plan.
    expect(await screen.findByRole('tablist', { name: 'Your week' })).toBeTruthy();
    expect(screen.getByText(planForRole('tired', schedule(today, null)[0].role).headline)).toBeTruthy();
  });

  it('pain at check-in shows only stop and tell the trainer', async () => {
    server.session = { user: { id: 'u1' }, access_token: 't' };
    const user = userEvent.setup();
    render(<PlanPage />);
    await user.click(await screen.findByRole('button', { name: 'Pain, not just soreness' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Stop\. No throwing/)).toBeTruthy();
    expect(screen.queryByText('What kind of day is it?')).toBeNull();
  });

  it('without arm permission there is no check-in to save, only arm care by feel', async () => {
    server.tables.players[0].arm_permission = false;
    server.session = { user: { id: 'u1' }, access_token: 't' };
    render(<PlanPage />);
    expect(await screen.findByText('How does your arm feel today?')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('shows his own bullpens with counts, not scores', async () => {
    server.session = { user: { id: 'u1' }, access_token: 't' };
    server.tables.player_bullpens = [{ id: 's1', player_id: 'p1', day: today, summary: { date: today, live: true, thrown: 12, scored: 10, targets: 4, zone: 8, reads: 6, meanMph: 70.2, highMph: 73, effort: '80%', types: [], motions: [] } }];
    const user = userEvent.setup();
    render(<PlanPage />);
    await user.click(await screen.findByRole('link', { name: 'My bullpens' }));
    expect(await screen.findByText('40% (4 of 10)')).toBeTruthy();
    expect(screen.getByText('80% (8 of 10)')).toBeTruthy();
    expect(screen.getByText('In progress')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/score/i);
  });
});

describe('trainer program', () => {
  it('follows the coach\u2019s game readiness plan: road to a full game and what to throw each day', async () => {
    const plus = (n: number) => addDays(today, n);
    server.tables.players[0].game_plan = {
      made: today, state: 'building', built: 30, target: 85, fullBy: plus(20),
      next: { date: plus(2), pitches: 40 }, road: [{ date: plus(2), pitches: 40 }, { date: plus(6), pitches: 50 }],
      week: [{ date: today, kind: 'catch' }, { date: plus(1), kind: 'light' }, { date: plus(2), kind: 'outing' }, { date: plus(3), kind: 'recovery' }],
    };
    server.session = { user: { id: 'u1' }, access_token: 't' };
    server.tables.player_checkins.push({ id: 'k0', player_id: 'p1', day: today, arm_scale: 1, areas: [], flag: '', created_at: new Date().toISOString() });
    const user = userEvent.setup();
    render(<PlanPage />);
    expect(await screen.findByText('Road to a full game')).toBeTruthy();
    expect(screen.getByRole('tablist', { name: 'Until your next outing' })).toBeTruthy();
    expect(screen.getByText(/catch play out to 90 to 120 feet/)).toBeTruthy();
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    await user.click(screen.getAllByRole('tab')[2]);
    expect(screen.getByText(/Throw: 40 pitches/)).toBeTruthy();
  });

  it('replaces the regular plan with the trainer\u2019s exercises, but pain still stops everything', async () => {
    server.tables.players[0].trainer_program = ['Side-lying ER 3x15', 'Wrist flexion 3x15'];
    server.tables.players[0].trainer_note = 'Every day until I see you Wednesday';
    server.session = { user: { id: 'u1' }, access_token: 't' };
    server.tables.player_checkins.push({ id: 'k0', player_id: 'p1', day: today, arm_scale: 2, areas: ['Elbow'], flag: '', created_at: new Date().toISOString() });
    render(<PlanPage />);
    expect(await screen.findByText('From the athletic trainer')).toBeTruthy();
    expect(screen.getByText('Side-lying ER 3x15')).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: 'Your week' })).toBeNull();
    cleanup();
    server.tables.player_checkins.push({ id: 'k1', player_id: 'p1', day: today, arm_scale: null, areas: [], flag: 'pain', created_at: new Date(Date.now() + 1000).toISOString() });
    render(<PlanPage />);
    expect(await screen.findByText(/Stop\. No throwing/)).toBeTruthy();
    expect(screen.queryByText('Side-lying ER 3x15')).toBeNull();
  });
});

describe('coach phone sync', () => {
  beforeEach(async () => {
    await clearAll(db);
    localStorage.setItem('playerApp.coachLogin', JSON.stringify({ username: 'coach', password: 'x' }));
    server.tables.users.push({ id: 'c1', email: 'coach@accounts.meridian-pitching-lab.app', password: 'x' });
  });

  it('sends his test day bests without height or body weight, and takes a deleted test day off', async () => {
    await seedFictional(db);
    const a = (await db.athletes.toArray())[0];
    server.tables.players[0].local_id = a.id;
    await db.tests.put({ ...blankTest(a.id, today, 6), heightIn: 70, weightLb: 165, jumpIn: [88, 91, null], mbThrowSide: [40, 42, 41] });
    const r = await syncPlayers(db);
    expect(r.tests).toBe(1);
    const row = server.tables.player_tests[0] as { results: Record<string, unknown> };
    expect(row.results).toEqual({ day: today, ballLb: 6, jumpIn: 91, mbThrowSide: 42, mbGloveSide: null, strideMph: null });
    expect(JSON.stringify(row)).not.toMatch(/165|weight|height/i);
    expect((await syncPlayers(db)).tests).toBe(0);
    await db.tests.clear();
    expect((await syncPlayers(db)).tests).toBe(1);
    expect(server.tables.player_tests).toHaveLength(0);
  });

  it('brings a player\u2019s pain check-in onto the phone once, as a hold, and publishes his bullpen and focus', async () => {
    await seedFictional(db);
    const a = (await db.athletes.toArray())[0];
    server.tables.players[0].local_id = a.id;
    await db.athletes.update(a.id, { focus: ['Finish over the front leg'] });
    server.tables.player_checkins.push({ id: 'k1', player_id: 'p1', day: today, arm_scale: null, areas: [], flag: 'pain', created_at: new Date().toISOString() });
    const at = new Date().toISOString();
    await db.sessions.add({ id: 's1', athleteId: a.id, date: today, groupId: null, lane: 1, radar: true, setup: { ...BLANK_SETUP, effort: '80%' }, planned: emptyPlan(), status: 'open', stopped: false, source: 'live', note: '', startedAt: at, finishedAt: null });
    await db.pitches.bulkAdd([
      { id: 's1:1', sessionId: 's1', athleteId: a.id, date: today, seq: 1, pitchType: 'Fastball', call: 'T', mph: 72, source: 'live', at, start: 'Windup' },
      { id: 's1:2', sessionId: 's1', athleteId: a.id, date: today, seq: 2, pitchType: 'Changeup', call: 'O', mph: null, source: 'live', at, start: 'Stretch' },
    ]);

    const r1 = await syncPlayers(db);
    expect(r1).toEqual({ checkins: 1, bullpens: 1, focus: 1, plans: 1, throws: 0, tests: 0 });
    const day = await loadDay(db, a.id, today);
    expect(day.gate.canThrow).toBe(false);
    expect(day.concerns.some((c) => c.kind === 'pain' && c.blocking)).toBe(true);
    const pen = server.tables.player_bullpens[0] as { summary: { live: boolean; thrown: number; targets: number; scored: number; highMph: number; motions: unknown[] } };
    expect(pen.summary).toMatchObject({ live: true, thrown: 2, targets: 1, scored: 2, highMph: 72 });
    expect(pen.summary.motions).toHaveLength(2);
    expect(server.tables.players[0].focus).toEqual(['Finish over the front leg']);
    // His game readiness plan goes too: stopped by the pain check-in, and only numbers and day types, no health text.
    const gp = server.tables.players[0].game_plan as { state: string; week: Array<{ kind: string }> };
    expect(gp.state).toBe('stopped');
    expect(gp.week.every((d) => d.kind === 'stop')).toBe(true);
    expect(JSON.stringify(gp)).not.toMatch(/pain|trainer|concern/i);

    // Running again changes nothing.
    expect(await syncPlayers(db)).toEqual({ checkins: 0, bullpens: 0, focus: 0, plans: 0, throws: 0, tests: 0 });
    // A new pitch sends the bullpen again.
    await db.pitches.add({ id: 's1:3', sessionId: 's1', athleteId: a.id, date: today, seq: 3, pitchType: 'Fastball', call: 'Z', mph: 74, source: 'live', at, start: 'Windup' });
    expect((await syncPlayers(db)).bullpens).toBe(1);
  });

  it('summaries split by pitch type and motion', () => {
    const at = '';
    const s = summarizeDay([{ id: 's', athleteId: 'a', date: '2026-12-19', groupId: null, lane: 1, radar: false, setup: BLANK_SETUP, planned: emptyPlan(), status: 'finished', stopped: false, source: 'live', note: '', startedAt: at, finishedAt: at }], [
      { id: 's:1', sessionId: 's', athleteId: 'a', date: '2026-12-19', seq: 1, pitchType: 'Fastball', call: 'T', mph: null, source: 'live', at, start: 'Windup' },
      { id: 's:2', sessionId: 's', athleteId: 'a', date: '2026-12-19', seq: 2, pitchType: 'Fastball', call: '?', mph: null, source: 'live', at, start: 'Windup' },
    ]);
    expect(s).toMatchObject({ live: false, thrown: 2, scored: 1, targets: 1, reads: 0, highMph: null });
    expect(s.types).toEqual([{ type: 'Fastball', thrown: 2, scored: 1, targets: 1, zone: 1, reads: 0, highMph: null }]);
  });

  it('his own throwing logs reach Game readiness here: bullpen as an outing, catch play as a throwing day, removals follow', async () => {
    await seedFictional(db);
    await db.pitches.clear();
    await db.sessions.clear();
    await db.otherThrows.clear();
    const a = (await db.athletes.toArray())[0];
    server.tables.players[0].local_id = a.id;
    const y = addDays(today, -1);
    server.tables.player_throws.push(
      { id: 't1', player_id: 'p1', day: y, kind: 'bullpen', throws: 25, minutes: null, effort: 80, note: '', created_at: new Date().toISOString() },
      { id: 't2', player_id: 'p1', day: today, kind: 'catch', throws: null, minutes: 15, effort: null, note: '', created_at: new Date().toISOString() },
    );
    expect((await syncPlayers(db)).throws).toBe(2);
    const mine = await db.otherThrows.where('athleteId').equals(a.id).toArray();
    expect(mine.find((o) => o.remoteId === 't1')).toMatchObject({ kind: 'outing', count: 25, date: y });
    expect(mine.find((o) => o.remoteId === 't2')).toMatchObject({ kind: 'catch', count: 0 });
    expect((await syncPlayers(db)).throws).toBe(0);
    server.tables.player_throws = server.tables.player_throws.filter((t) => t.id !== 't2');
    expect((await syncPlayers(db)).throws).toBe(1);
    expect(await db.otherThrows.where('athleteId').equals(a.id).count()).toBe(1);
  });
});

describe('player logs and drills', () => {
  beforeEach(() => { server.session = { user: { id: 'u1' }, access_token: 't' }; });

  it('logs arm care in one tap and a throwing session in a few', async () => {
    const user = userEvent.setup();
    server.tables.player_checkins.push({ id: 'k0', player_id: 'p1', day: today, arm_scale: 1, areas: [], flag: '', created_at: new Date().toISOString() });
    render(<PlanPage />);
    await user.click(await screen.findByRole('button', { name: 'Did it all' }));
    await waitFor(() => expect(server.tables.player_armcare).toHaveLength(1));
    expect(server.tables.player_armcare[0]).toMatchObject({ player_id: 'p1', day: today, done: 'all' });
    await user.click(screen.getByRole('button', { name: 'Long toss' }));
    await user.type(screen.getByLabelText('Throws'), '40');
    await user.click(screen.getByRole('button', { name: '70%' }));
    await user.click(screen.getByRole('button', { name: 'Save long toss' }));
    await waitFor(() => expect(server.tables.player_throws).toHaveLength(1));
    expect(server.tables.player_throws[0]).toMatchObject({ player_id: 'p1', day: today, kind: 'long_toss', throws: 40, effort: 70 });
    expect(await screen.findByText(/Long toss, 40 throws, 70%/)).toBeTruthy();
  });

  it('shows his drills, records a number and shows his own progress, no score', async () => {
    const user = userEvent.setup();
    server.tables.drills.push({ id: 'd1', player_id: 'p1', name: 'Front-leg hold', how: 'Hold your finish 2 seconds', measure: 'Strikes out of 10', unit: 'strikes', higher_better: true, active: true, created_at: '1' });
    server.tables.drill_logs.push({ id: 'l1', drill_id: 'd1', player_id: 'p1', day: addDays(today, -3), value: 4, note: '', created_at: '1' });
    render(<PlanPage />);
    await user.click(await screen.findByRole('link', { name: 'My drills' }));
    expect(await screen.findByText('Front-leg hold')).toBeTruthy();
    expect(screen.getByText(/First entry: 4 strikes/)).toBeTruthy();
    await user.type(screen.getByLabelText(/Today/), '7');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/First 4 strikes, latest 7 strikes, best 7 strikes/)).toBeTruthy();
    expect(server.tables.drill_logs).toHaveLength(2);
  });

  it('drill progress compares him with himself; lower-is-better picks the lowest as best', () => {
    const d = { id: 'd', player_id: 'p', name: 'x', how: '', measure: 'Seconds', unit: 's', higher_better: false, active: true, created_at: '' };
    const l = (v: number | null, day: string) => ({ id: day, drill_id: 'd', player_id: 'p', day, value: v, note: '', created_at: '' });
    expect(drillProgress(d, [l(1.6, '2026-12-01'), l(null, '2026-12-02'), l(1.4, '2026-12-03'), l(1.5, '2026-12-04')])).toMatchObject({ entries: 4, first: 1.6, latest: 1.5, best: 1.4 });
  });
});

describe('coach view', () => {
  beforeEach(() => {
    server.tables.users.push({ id: 'c2', email: 'coachsam@accounts.meridian-pitching-lab.app', password: 'pw' });
    server.tables.coaches = [{ user_id: 'c2', name: 'Sam', username: 'coachsam', is_owner: false }];
  });

  it('a coach signs in with his own login, sees pain first, opens a pitcher and gives him a drill', async () => {
    const user = userEvent.setup();
    server.tables.players.push({ ...P1, id: 'p2', user_id: 'u2', local_id: 'L2', first_name: 'Blake', last_name: 'Rivers', username: 'blaker' });
    server.tables.player_checkins.push({ id: 'k9', player_id: 'p2', day: today, arm_scale: null, areas: ['Elbow'], flag: 'pain', created_at: new Date().toISOString() });
    server.tables.player_throws.push({ id: 't9', player_id: 'p1', day: today, kind: 'catch', throws: 30, minutes: 15, effort: null, note: '', created_at: '1' });
    render(<CoachPage />);
    await user.type(await screen.findByLabelText('Username'), 'coachsam');
    await user.type(screen.getByLabelText('Password'), 'pw');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    const rows = await screen.findAllByRole('row');
    expect(rows[1].textContent).toMatch(/Blake Rivers.*Pain reported/);
    await user.click(screen.getByRole('link', { name: 'Avery Stone' }));
    expect(await screen.findByText('Throwing log')).toBeTruthy();
    expect(screen.getByText('Catch play')).toBeTruthy();
    await user.type(screen.getByLabelText('Drill'), 'Towel drill');
    await user.click(screen.getByRole('button', { name: 'Add drill' }));
    await waitFor(() => expect(server.tables.drills).toHaveLength(1));
    expect(server.tables.drills[0]).toMatchObject({ player_id: 'p1', name: 'Towel drill', higher_better: true });
    // Or pick one from the coach-approved list: name and how-to fill in, with whether it counts as throws.
    await user.selectOptions(screen.getByLabelText('Pick from the drill list'), 'rocker');
    expect((screen.getByLabelText('Drill') as HTMLInputElement).value).toBe('Rocker throws');
    await user.click(screen.getByRole('button', { name: 'Add drill' }));
    await waitFor(() => expect(server.tables.drills).toHaveLength(2));
    expect(server.tables.drills[1]).toMatchObject({ name: 'Rocker throws', how: expect.stringMatching(/Rhythm and weight shift.*counts in your throwing/) });
    // An assistant sees the staff list but can't hand out coach logins.
    await user.click(screen.getByRole('button', { name: 'All pitchers' }));
    await user.click(screen.getByRole('link', { name: 'Coaches' }));
    expect(await screen.findByText('The pitching coach adds and removes coach logins.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Give a coach login' })).toBeNull();
  });

  it('coach profiles show under Coaches, not in the pitcher list', async () => {
    const user = userEvent.setup();
    server.tables.players.push({ ...P1, id: 'p3', user_id: 'u3', local_id: 'L3', first_name: 'Rob', last_name: 'Coachman', username: 'robc', staff: true });
    server.session = { user: { id: 'c2' }, access_token: 't' };
    render(<CoachPage />);
    const rows = await screen.findAllByRole('row');
    expect(rows.map((r) => r.textContent).join(' ')).not.toMatch(/Coachman/);
    const sec = screen.getByRole('heading', { name: 'Coaches' }).closest('section')!;
    expect(sec.textContent).toMatch(/Rob Coachman/);
    void user;
  });

  it('a player login is not a coach login', async () => {
    const user = userEvent.setup();
    render(<CoachPage />);
    await user.type(await screen.findByLabelText('Username'), 'averys');
    await user.type(screen.getByLabelText('Password'), 'abcd-efgh');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('That login is not a coach login.')).toBeTruthy();
  });

  it('flags: pain stops, a number 2 above his usual and a missing check-in are to watch', () => {
    const p = { ...P1, focus: [], trainer_program: [], trainer_note: '' } as never;
    const c = (day: string, n: number | null, flag = '') => ({ id: day + n, player_id: 'p1', day, arm_scale: n, areas: [], flag, created_at: day });
    expect(flagsFor(p, { checkins: [c(today, null, 'pain')] as never }, today)[0]).toMatchObject({ kind: 'stop' });
    const up = flagsFor(p, { checkins: [c(addDays(today, -9), 1), c(addDays(today, -7), 1), c(addDays(today, -5), 2), c(today, 4)] as never }, today);
    expect(up.map((f) => f.text)).toContain('Arm 4, usual 1');
    expect(flagsFor(p, { checkins: [c(addDays(today, -5), 1)] as never }, today).map((f) => f.text)).toContain('No check-in in 3 days');
  });
});
