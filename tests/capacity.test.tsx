import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { db } from '../src/db';
import { clearAll, exportAll, importAll } from '../src/lib/backup';
import {
  bandReading,
  bestFit,
  fastballNear,
  fitRecords,
  jumpPower,
  latestFull,
  ols,
  percentiles,
  placeRows,
  staffBall,
  type CapacityTest,
} from '../src/lib/capacity';
import type { Athlete, PitchRecord, PitchSession } from '../src/types';

function test(athleteId: string, date: string, over: Partial<CapacityTest> = {}): CapacityTest {
  return { id: `${athleteId}-${date}-${Math.random()}`, athleteId, date, weightLb: 170, heightIn: 72, ballLb: 6, medBallMph: 30, gloveMph: null, broadJumpIn: 96, note: '', at: date + 'T12:00:00Z', ...over };
}

function pen(athleteId: string, date: string, mph: number[], effort = '100%'): { s: PitchSession; ps: PitchRecord[] } {
  const id = `${athleteId}-${date}`;
  const s = {
    id, athleteId, date, groupId: null, lane: 1, radar: true, setup: { rubber: '', start: '', surface: 'mound', distance: '', effort },
    planned: [], status: 'finished', stopped: false, source: 'live', note: '', startedAt: date + 'T10:00:00Z', finishedAt: null,
  } as PitchSession;
  const ps = mph.map((m, i) => ({ id: `${id}:${i + 1}`, sessionId: id, athleteId, date, seq: i + 1, pitchType: 'Fastball', call: 'Z', mph: m, source: 'live', at: date }) as PitchRecord);
  return { s, ps };
}

describe('capacity math', () => {
  it('jump power is weight times jump in feet', () => {
    expect(jumpPower({ weightLb: 180, broadJumpIn: 96 })).toBe(1440);
    expect(jumpPower({ weightLb: null, broadJumpIn: 96 })).toBeNull();
  });

  it('percentiles run 0 to 1 and share ties', () => {
    expect(percentiles([1, 2, 3])).toEqual([0, 0.5, 1]);
    expect(percentiles([5, 5, 9])).toEqual([0.25, 0.25, 1]);
  });

  it('staff ball is the most used weight', () => {
    expect(staffBall([test('a', '2027-01-10'), test('b', '2027-01-10'), test('c', '2027-01-10', { ballLb: 8 })])).toBe(6);
  });

  it('ols recovers an exact line', () => {
    const b = ols([[1], [2], [3], [4]], [5, 7, 9, 11])!;
    expect(b[0]).toBeCloseTo(3);
    expect(b[1]).toBeCloseTo(2);
  });

  it('fastball counts only full effort bullpens inside the window', () => {
    const a = pen('a', '2027-02-10', [78, 80]);
    const easy = pen('a', '2027-02-12', [85], '80%');
    const far = pen('a', '2027-06-01', [88]);
    const fb = fastballNear('a', '2027-02-01', [a.s, easy.s, far.s], [...a.ps, ...easy.ps, ...far.ps]);
    expect(fb?.mph).toBe(80);
    expect(fastballNear('a', '2026-10-01', [a.s], a.ps)).toBeNull();
  });

  it('needs 8 full records before places, and calls out a fastball far below the engine', () => {
    const ids = 'abcdefghij'.split('');
    const tests: CapacityTest[] = [];
    const sessions: PitchSession[] = [];
    const pitches: PitchRecord[] = [];
    ids.forEach((id, i) => {
      tests.push(test(id, '2027-02-01', { medBallMph: 25 + i, weightLb: 150 + i * 5, broadJumpIn: 85 + i }));
      // Fastball follows engine, except "j" (strongest) throws slowest.
      const p = pen(id, '2027-02-05', [id === 'j' ? 66 : 70 + i]);
      sessions.push(p.s); pitches.push(...p.ps);
    });
    const seven = latestFull(ids.slice(0, 7), tests, sessions, pitches);
    expect(placeRows(seven)).toEqual([]);
    const rows = placeRows(latestFull(ids, tests, sessions, pitches));
    expect(rows).toHaveLength(10);
    const j = rows.find((r) => r.athleteId === 'j')!;
    expect(j.enginePlace).toBe(1);
    expect(j.reading).toBe('below');
    expect(rows.find((r) => r.athleteId === 'e')!.reading).toBe('inline');
  });

  it('a different ball is never compared', () => {
    const tests = [test('a', '2027-02-01'), test('b', '2027-02-01'), test('c', '2027-02-01', { ballLb: 10 })];
    const ps = ['a', 'b', 'c'].map((id) => pen(id, '2027-02-02', [75]));
    const full = latestFull(['a', 'b', 'c'], tests, ps.map((p) => p.s), ps.flatMap((p) => p.ps));
    expect([...full.keys()].sort()).toEqual(['a', 'b']);
  });

  it('fits only at 40 records and reads against the band', () => {
    const tests: CapacityTest[] = [];
    const sessions: PitchSession[] = [];
    const pitches: PitchRecord[] = [];
    for (let i = 0; i < 40; i++) {
      const id = `p${i}`;
      const mb = 20 + (i % 20);
      tests.push(test(id, '2027-02-01', { medBallMph: mb, weightLb: 140 + ((i * 7) % 60), heightIn: 66 + ((i * 3) % 10) }));
      const p = pen(id, '2027-02-05', [50 + mb + ((i % 3) - 1)]);
      sessions.push(p.s); pitches.push(...p.ps);
    }
    expect(bestFit(fitRecords(tests.slice(0, 39), sessions, pitches))).toBeNull();
    const rows = fitRecords(tests, sessions, pitches);
    const fit = bestFit(rows)!;
    expect(fit.n).toBe(40);
    expect(fit.measures).toContain('medBall');
    expect(fit.looMiss).toBeLessThan(1.5);
    const slow = { test: test('x', '2027-02-01', { medBallMph: 35 }), fb: { mph: 70, date: '2027-02-05', effort: '100%', readings: 1 } };
    expect(bandReading(fit, slow)).toBe('below');
  });
});

describe('capacity page', () => {
  beforeEach(async () => { await clearAll(db); });
  afterEach(() => cleanup());

  it('records a test day and keeps it in backups', async () => {
    const a: Athlete = {
      id: 'a1', firstName: 'Test', lastName: 'Pitcher', preferredName: '', pronunciation: '', birthDate: '', gradYear: null, level: '', jersey: '',
      throws: 'R', positions: [], photo: null, pronunciationAudio: null, faceCue: '', mnemonic: '', fictional: true, archived: false, createdAt: '', updatedAt: '',
    };
    await db.athletes.add(a);
    window.location.hash = '#/capacity';
    render(<App />);
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Velocity capacity' });
    expect(screen.getByText(/0 of 8 pitchers needed/)).toBeTruthy();
    await user.selectOptions(screen.getByLabelText(/Pitcher/), 'a1');
    await user.type(screen.getByLabelText(/Body weight/), '180');
    await user.clear(screen.getByLabelText(/Med ball weight/));
    await user.type(screen.getByLabelText(/Med ball weight/), '6');
    await user.type(screen.getByLabelText(/throwing side/), '31.5');
    await user.type(screen.getByLabelText('Broad jump feet'), '8');
    await user.type(screen.getByLabelText('Broad jump inches'), '2');
    await user.click(screen.getByRole('button', { name: 'Save test day' }));
    await waitFor(async () => expect(await db.tests.count()).toBe(1));
    const t = (await db.tests.toArray())[0];
    expect(t).toMatchObject({ athleteId: 'a1', weightLb: 180, ballLb: 6, medBallMph: 31.5, broadJumpIn: 98 });
    expect(await screen.findByText('Power 1470')).toBeTruthy();

    const json = await exportAll(db);
    await clearAll(db);
    await importAll(db, json);
    expect(await db.tests.count()).toBe(1);
  });
});
