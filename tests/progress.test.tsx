import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { db } from '../src/db';
import { clearAll } from '../src/lib/backup';
import { seedFictional } from '../src/lib/seed';
import {
  armPoints,
  groupSummary,
  pitcherProgress,
  proportionChange,
  rankBest,
  places,
  rankChange,
  rankOverall,
  standardTier,
  topChange,
  topInfo,
  sessionPoints,
  weekOf,
  windows,
} from '../src/lib/progress';
import type { Call, CheckIn, PitchRecord, PitchSession } from '../src/types';

const A = 'demo-mason-brooks';
const B = 'demo-jack-thornton';

/** One finished fictional bullpen: `zone` of 20 in the zone (first `targets` of them on target), fastballs at `mph`. */
function bullpen(athleteId: string, date: string, zone: number, opts: { targets?: number; mph?: number | null; effort?: string; status?: 'open' | 'finished'; kind?: string } = {}) {
  const id = `${athleteId}-${date}`;
  const s = {
    id, athleteId, date, groupId: null, lane: 1, radar: opts.mph != null,
    setup: { rubber: '', start: '', surface: 'Mound', distance: '60.5', effort: opts.effort ?? 'Moderate' },
    planned: [], status: opts.status ?? 'finished', stopped: false, source: 'live', note: '', startedAt: date, finishedAt: date,
    ...(opts.kind ? { kind: opts.kind } : {}),
  } as PitchSession;
  const rows: PitchRecord[] = [];
  for (let seq = 1; seq <= 20; seq++) {
    const call: Call = seq <= (opts.targets ?? 0) ? 'T' : seq <= zone ? 'Z' : 'O';
    const fb = seq % 2 === 1;
    rows.push({ id: `${id}:${seq}`, sessionId: id, athleteId, date, seq, pitchType: fb ? 'Fastball' : 'Changeup', call, mph: fb && opts.mph != null ? opts.mph + (seq % 3) * 0.5 : null, source: 'live', at: date });
  }
  return { s, rows };
}

function build(list: Array<ReturnType<typeof bullpen>>) {
  return { sessions: list.map((b) => b.s), pitches: list.flatMap((b) => b.rows) };
}

const checkIn = (athleteId: string, date: string, extra: Record<string, unknown>): CheckIn =>
  ({ athleteId, date, at: date, armFeel: '', restriction: 'none', lastResponse: '', recentWork: '', pitchesElsewhereToday: 0, rest: '', planReviewed: false, coachReviewed: false, note: '', ...extra }) as CheckIn;

describe('progress math', () => {
  it('counts zone, target and fastball pitches per bullpen day, open cards included, moving-target kept out', () => {
    const { sessions, pitches } = build([
      bullpen(A, '2026-12-01', 14, { targets: 4, mph: 70 }),
      bullpen(A, '2026-12-02', 20, { status: 'open' }),
      bullpen(A, '2026-12-03', 20, { kind: 'moving' }),
    ]);
    const pts = sessionPoints(sessions, pitches);
    expect(pts.map((p) => p.date)).toEqual(['2026-12-01', '2026-12-02']);
    expect(pts[0]).toMatchObject({ scored: 20, zone: 14, targets: 4, fbScored: 10, fbZone: 7 });
    expect(pts[0].fbMph).toHaveLength(10);
  });

  it('splits windows: recent up to 3, earlier up to 3 before them', () => {
    expect(windows([1, 2])).toEqual({ earlier: [], recent: [1, 2] });
    expect(windows([1, 2, 3])).toEqual({ earlier: [1], recent: [2, 3] });
    expect(windows([1, 2, 3, 4, 5, 6, 7, 8])).toEqual({ earlier: [3, 4, 5], recent: [6, 7, 8] });
  });

  it('calls a small change normal bounce and a big one up', () => {
    expect(proportionChange(13, 20, 12, 20, true).direction).toBe('flat');
    const big = proportionChange(54, 60, 30, 60, true);
    expect(big.direction).toBe('up');
    expect(big.diff).toBe(40);
    expect(proportionChange(20, 20, 10, 20, false).direction).toBe('early');
  });

  it('builds one pitcher: accuracy trend, velocity at one effort, arm trend kept apart', () => {
    const { sessions, pitches } = build([
      bullpen(A, '2026-12-01', 8, { mph: 66 }),
      bullpen(A, '2026-12-03', 9, { mph: 66 }),
      bullpen(A, '2026-12-05', 9, { mph: 66 }),
      bullpen(A, '2026-12-06', 12, { mph: 75, effort: 'Easy' }), // different effort: left out of velocity
      bullpen(A, '2026-12-08', 17, { mph: 69 }),
      bullpen(A, '2026-12-10', 18, { mph: 69 }),
      bullpen(A, '2026-12-12', 18, { mph: 69 }),
    ]);
    const checkins = [
      checkIn(A, '2026-12-01', { armScale: 1 }),
      checkIn(A, '2026-12-03', { armScale: 1 }),
      checkIn(A, '2026-12-05', { armFeel: 'tired' }),
      checkIn(A, '2026-12-08', { armScale: 4, areas: ['Elbow'] }),
      checkIn(A, '2026-12-10', { armScale: 5, flag: 'pain' }),
    ];
    const p = pitcherProgress(A, sessions, pitches, checkins);
    expect(p.bullpens).toBe(7);
    expect(p.zone.direction).toBe('up');
    expect(p.veloEffort).toBe('Moderate');
    expect(p.veloPoints).toHaveLength(6);
    expect(p.velo.direction).toBe('up');
    expect(p.velo.recent).toBe(70); // top, not average
    expect(p.velo.diff).toBe(3);
    expect(p.veloAvg).toBeCloseTo(69.5, 1);
    expect(p.armPoints).toHaveLength(5);
    expect(p.painReports).toBe(1);
    expect(p.arm.recent).not.toBeNull();
  });

  it('reads old word check-ins and new numbers', () => {
    const pts = armPoints([checkIn(A, '2026-12-02', { armFeel: 'pain' }), checkIn(A, '2026-12-01', { armScale: 0 }), checkIn(A, '2026-12-03', {})]);
    expect(pts.map((x) => [x.date, x.scale, x.pain])).toEqual([['2026-12-01', 0, false], ['2026-12-02', null, true]]);
  });

  it('ranks best, most improved and biggest drop, and never ranks the arm number', () => {
    const { sessions, pitches } = build([
      bullpen(A, '2026-12-01', 8), bullpen(A, '2026-12-03', 8), bullpen(A, '2026-12-05', 18), bullpen(A, '2026-12-07', 18),
      bullpen(B, '2026-12-01', 18), bullpen(B, '2026-12-03', 18), bullpen(B, '2026-12-05', 10), bullpen(B, '2026-12-07', 10),
    ]);
    const map = new Map([A, B].map((id) => [id, pitcherProgress(id, sessions, pitches, [])]));
    expect(rankBest([A, B], map, 'zone').map((r) => r.athleteId)).toEqual([A, B]);
    expect(rankChange([A, B], map, 'zone', 'improved').map((r) => r.athleteId)).toEqual([A]);
    expect(rankChange([A, B], map, 'zone', 'dropping').map((r) => r.athleteId)).toEqual([B]);
    // @ts-expect-error the arm number is not a ranking metric
    expect(() => rankBest([A], map, 'arm')).not.toThrow();
  });

  it('overall: velocity groups 2 mph wide, Target % orders inside a group', () => {
    expect([...places(new Map([['a', 5], ['b', 7], ['c', 5]]))]).toEqual([['b', 1], ['a', 2.5], ['c', 2.5]]);
    const C = 'demo-caleb-whitaker';
    const D = 'demo-diego-ramirez';
    const { sessions, pitches } = build([
      bullpen(A, '2026-12-01', 12, { targets: 10, mph: 69 }), // top 70, most on target
      bullpen(B, '2026-12-01', 18, { targets: 2, mph: 70 }), // top 71, fastest, few targets
      bullpen(C, '2026-12-01', 15, { targets: 6, mph: 65 }), // top 66, next group
      bullpen(D, '2026-12-01', 15, { targets: 12, mph: 60 }), // top 61, best target but slowest
    ]);
    const map = new Map([A, B, C, D].map((id) => [id, pitcherProgress(id, sessions, pitches, [])]));
    const rows = rankOverall([A, B, C, D], map);
    expect(rows.map((r) => [r.athleteId, r.group])).toEqual([[A, 1], [B, 1], [C, 2], [D, 3]]);
  });

  it('keeps a pitcher with only 10 untyped, uncalled radar pitches: listed, labelled small sample', () => {
    const C = 'demo-caleb-whitaker';
    const id = `${C}-helper`;
    const s = { ...bullpen(C, '2026-12-19', 0).s, id, status: 'open' } as PitchSession;
    const rows: PitchRecord[] = Array.from({ length: 10 }, (_, i) => ({ id: `${id}:${i + 1}`, sessionId: id, athleteId: C, date: '2026-12-19', seq: i + 1, pitchType: '', call: '?' as Call, mph: 71 + (i % 4), source: 'live' as const, at: '' }));
    const full = build([bullpen(A, '2026-12-19', 15, { targets: 5, mph: 64 })]);
    const sessions = [...full.sessions, s];
    const pitches = [...full.pitches, ...rows];
    const map = new Map([A, C].map((x) => [x, pitcherProgress(x, sessions, pitches, [])]));
    expect(map.get(C)!.velo.recent).toBe(74);
    const best = rankBest([A, C], map, 'velo');
    expect(best[0]).toMatchObject({ athleteId: C, value: 74, n: 10, small: false });
    const overall = rankOverall([A, C], map);
    expect(overall.map((r) => r.athleteId)).toEqual([C, A]);
    expect(overall[0]).toMatchObject({ target: null, small: true, group: 1 });
  });

  it("tiers by the coach's own velo standards, Target % inside a tier", () => {
    const st = { starter: 72, varsity: 66 };
    expect(standardTier(72, st).tier).toBe(1);
    expect(standardTier(70, st).tier).toBe(2);
    expect(standardTier(60, st)).toEqual({ tier: 3, label: 'Building velo' });
    expect(standardTier(80, { starter: null, varsity: 66 }).tier).toBe(2);
    const C = 'demo-caleb-whitaker';
    const { sessions, pitches } = build([
      bullpen(A, '2026-12-01', 12, { targets: 10, mph: 66 }), // top 67: varsity tier, most targets
      bullpen(B, '2026-12-01', 18, { targets: 2, mph: 70 }), // top 71: varsity tier
      bullpen(C, '2026-12-01', 15, { targets: 6, mph: 72 }), // top 73: starter tier
    ]);
    const map = new Map([A, B, C].map((id) => [id, pitcherProgress(id, sessions, pitches, [])]));
    expect(rankOverall([A, B, C], map, st).map((r) => [r.athleteId, r.label])).toEqual([[C, 'Varsity starter velo'], [A, 'Varsity velo'], [B, 'Varsity velo']]);
  });

  it('flags a top reading that stands apart and only calls top changes past 2 mph', () => {
    expect(topInfo([70, 71, 75])).toEqual({ top: 75, next: 71, check: true });
    expect(topInfo([70, 71, 72])).toEqual({ top: 72, next: 71, check: false });
    expect(topChange([71, 72], [70, 70.5], true).direction).toBe('flat');
    expect(topChange([74], [71], true)).toMatchObject({ direction: 'up', diff: 3 });
    expect(topChange([68], [71], true).direction).toBe('down');
  });

  it('weeks start on Monday', () => {
    expect(weekOf('2026-12-19')).toBe('2026-12-14');
    expect(weekOf('2026-12-14')).toBe('2026-12-14');
  });
});

describe('progress pages', () => {
  beforeEach(async () => {
    await clearAll(db);
    await seedFictional(db);
    window.location.hash = '#/roster';
  });
  afterEach(() => cleanup());

  async function go(path: string) {
    await act(async () => {
      window.location.hash = path;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
  }

  it('shows staff numbers, group breakdown, rankings and a pitcher page', async () => {
    const list = [
      bullpen(A, '2026-12-01', 8, { targets: 1, mph: 66 }), bullpen(A, '2026-12-03', 9, { targets: 1, mph: 66 }), bullpen(A, '2026-12-05', 18, { targets: 9, mph: 70 }), bullpen(A, '2026-12-07', 18, { targets: 9, mph: 70 }),
      bullpen(B, '2026-12-01', 15, { targets: 4 }), bullpen(B, '2026-12-03', 15, { targets: 4 }), bullpen(B, '2026-12-05', 14, { targets: 4 }),
    ];
    const { sessions, pitches } = build(list);
    await db.sessions.bulkAdd(sessions);
    await db.pitches.bulkAdd(pitches);
    await db.checkins.add(checkIn(A, '2026-12-07', { armScale: 3, areas: ['Shoulder'] }));

    render(<App />);
    await go('/progress');
    expect(await screen.findByRole('heading', { name: 'Staff stats' })).toBeTruthy();
    // 53 + 44 in the zone of 140 scored pitches
    expect(document.querySelectorAll('.stats')[1].textContent).toContain('69.3%');
    const rankings = screen.getByRole('heading', { name: 'Rankings' }).closest('section')!;
    const best = within(rankings).getByRole('heading', { name: 'Best lately' }).parentElement!;
    expect(within(best).getAllByRole('button')[0].textContent).toContain('Mason');
    const improved = within(rankings).getByRole('heading', { name: 'Most improved' }).parentElement!;
    expect(improved.textContent).toContain('Mason');
    expect(rankings.textContent).not.toMatch(/arm number|of 10/);
    const quick = screen.getByRole('heading', { name: 'Quick look' }).closest('section')!;
    expect(within(quick).getByRole('button', { name: /Hardest thrower/ }).textContent).toContain('Mason');
    expect(within(quick).getByRole('button', { name: /Most accurate/ }).textContent).toContain('on target');
    expect(within(quick).getByRole('heading', { name: 'Best overall' })).toBeTruthy();

    const user = userEvent.setup();
    await user.click(within(best).getAllByRole('button')[0]);
    // His own page: the day-by-day Bullpens table plus the over-time charts.
    expect(await screen.findByRole('heading', { name: 'Top fastball' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Day by day' })).toBeTruthy();
    expect(screen.getByText(/Only Moderate effort days are shown/)).toBeTruthy();
    expect(screen.getByText(/Top in the last 2 bullpens: 71 mph \(best of 20\) against 67 in the 2 before, \+4 mph\./)).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Top and average fastball by bullpen' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Target and zone percent by bullpen' })).toBeTruthy();
  });

  it('roster lists pitchers best first, with A to Z one tap away', async () => {
    const { sessions, pitches } = build([
      bullpen(B, '2026-12-01', 18, { targets: 8, mph: 75 }), // Jack Thornton, fastest
      bullpen(A, '2026-12-01', 18, { targets: 8, mph: 65 }), // Mason Brooks
    ]);
    await db.sessions.bulkAdd(sessions);
    await db.pitches.bulkAdd(pitches);
    localStorage.removeItem('roster-order');
    render(<App />);
    await go('/roster');
    await waitFor(() => expect(document.querySelectorAll('.place-badge').length).toBe(2));
    const names = () => [...document.querySelectorAll('.card .card-last')].map((e) => e.textContent);
    expect(names().slice(0, 2)).toEqual(['Thornton', 'Brooks']);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'A to Z' }));
    await waitFor(() => expect(names()[0]).toBe('Banks'));
  });

  it('saves velo standards typed by the coach, none suggested', async () => {
    localStorage.removeItem('velo-standards');
    const { sessions, pitches } = build([bullpen(A, '2026-12-01', 18, { targets: 8, mph: 75 })]);
    await db.sessions.bulkAdd(sessions);
    await db.pitches.bulkAdd(pitches);
    render(<App />);
    await go('/progress');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Set velo standards' }));
    const starter = screen.getByLabelText('Good enough to start on varsity') as HTMLInputElement;
    expect(starter.value).toBe('');
    await user.type(starter, '74');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Varsity starter velo')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('velo-standards')!)).toEqual({ starter: 74, varsity: null });
    localStorage.removeItem('velo-standards');
  });

  it('hides team chips until teams are assigned', async () => {
    await db.athletes.toCollection().modify({ level: '' });
    render(<App />);
    await go('/progress');
    expect(await screen.findByRole('heading', { name: 'By grade' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Varsity' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Juniors' }).length).toBeGreaterThan(0);
  });

  it('switches to a group with no bullpens', async () => {
    render(<App />);
    await go('/progress');
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: 'Sophomores' }))[0]);
    expect(await screen.findByText('No finished bullpens for this group yet.')).toBeTruthy();
  });

  it('group summary averages each pitcher, not each pitch', () => {
    const { sessions, pitches } = build([bullpen(A, '2026-12-01', 10, { mph: 60 }), bullpen(B, '2026-12-01', 10, { mph: 70 })]);
    const map = new Map([A, B].map((id) => [id, pitcherProgress(id, sessions, pitches, [])]));
    const athletes = [A, B].map((id) => ({ id, level: 'Varsity', gradYear: null }) as never);
    const g = groupSummary('all', 'Whole staff', athletes, map);
    expect(g.fbMphPitchers).toBe(2);
    expect(g.fbMph).toBe(66); // tops 61 and 71
  });
});
