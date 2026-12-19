import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { LabDB, db } from '../src/db';
import { clearAll, exportAll, importAll } from '../src/lib/backup';
import { seedFictional } from '../src/lib/seed';
import {
  applyMerge,
  boiseDate,
  classify,
  editPitch,
  finishSession,
  gate,
  loadDay,
  newPaperSession,
  paperToRecords,
  previewMerge,
  rate,
  recordPitch,
  remaining,
  resolveConcern,
  saveCheckIn,
  startGroup,
  stopAndReport,
  summarize,
  undoLast,
  type PaperRow,
} from '../src/lib/bullpen';
import type { Call, CheckIn, PitchRecord } from '../src/types';

const A = 'demo-mason-brooks';
const B = 'demo-jack-thornton';
const C = 'demo-jackson-reyes';

const goodCheckIn = (athleteId: string, extra: Partial<CheckIn> = {}): Omit<CheckIn, 'id' | 'at'> => ({
  athleteId, date: boiseDate(), armFeel: 'good', restriction: 'none', lastResponse: 'normal', recentWork: 'none',
  pitchesElsewhereToday: 0, rest: 'enough', planReviewed: true, coachReviewed: false, note: '', ...extra,
});

async function approve(athleteId: string, ceiling: number | null) {
  const at = new Date().toISOString();
  await db.plans.put({ athleteId, ceiling, pitches: ['Fastball', 'Changeup'], setup: { rubber: 'Middle', start: 'Stretch', surface: 'Mound', distance: '60.5', effort: 'Moderate' }, note: '', approvedAt: at, updatedAt: at });
}

async function ready(athleteId: string, ceiling: number | null = 20) {
  await approve(athleteId, ceiling);
  await saveCheckIn(db, goodCheckIn(athleteId));
}

const rowsOf = async (sid: string) => (await db.pitches.where('sessionId').equals(sid).toArray()).sort((a, b) => a.seq - b.seq);

beforeEach(async () => {
  await clearAll(db);
  await seedFictional(db);
});

describe('scoring', () => {
  it('8 T, 6 Z, 4 O and 2 ? gives 20 thrown, 18 scored, 8/18 target and 14/18 zone', () => {
    const calls: Call[] = [...Array(8).fill('T'), ...Array(6).fill('Z'), ...Array(4).fill('O'), '?', '?'];
    const rows = calls.map((call, i) => ({ seq: i + 1, call, pitchType: 'Fastball', mph: i === 0 ? 74 : i === 19 ? 76 : null }));
    const s = summarize(rows);
    expect(s.thrown).toBe(20);
    expect(s.scored).toBe(18);
    expect(s.unknown).toBe(2);
    expect(rate(s.targets, s.scored)).toBe('8 / 18 (44.4%)');
    expect(rate(s.zone, s.scored)).toBe('14 / 18 (77.8%)');
    // The second radar read is on an unscored pitch: it still counts as a valid reading.
    expect(rows[19].call).toBe('?');
    expect(s.meanMph).toBe(75);
    expect(s.highMph).toBe(76);
    expect(s.reads).toBe(2);
  });

  it('shows a dash when nothing is scored', () => {
    const s = summarize([{ seq: 1, call: '?', pitchType: '', mph: null }]);
    expect(s.thrown).toBe(1);
    expect(rate(s.targets, s.scored)).toBe('–');
    expect(s.meanMph).toBeNull();
  });

  it('rejects pitch 21 and repeated numbers', () => {
    expect(() => summarize([{ seq: 21, call: 'T', pitchType: '', mph: null }])).toThrow();
    expect(() => summarize([{ seq: 2, call: 'T', pitchType: '', mph: null }, { seq: 2, call: 'Z', pitchType: '', mph: null }])).toThrow();
  });

  it('classifies the board: 4 over and 4 up is T, 5 and 5 is Z, 9 across is O, lines count in', () => {
    expect(classify(4, 4)).toBe('T');
    expect(classify(5, 5)).toBe('Z');
    expect(classify(9, 0)).toBe('O');
    expect(classify(6, 0)).toBe('T');
    expect(classify(8.5, 12)).toBe('Z');
    expect(classify(0, -12.01)).toBe('O');
  });

  it('remaining follows the reference rules', () => {
    expect(remaining(0, 3, 12, false)).toBe(9);
    expect(remaining(5, 5, null, false)).toBe(0);
    expect(remaining(5, 5, 40, false)).toBe(15);
    expect(remaining(5, 5, 40, true)).toBe(0);
    expect(remaining(5, 4, 40, false)).toBe(0);
  });

  it('uses the Boise calendar date across the UTC day change', () => {
    expect(boiseDate(new Date('2026-12-20T06:30:00Z'))).toBe('2026-12-19'); // 11:30 PM Saturday in Boise
    expect(boiseDate(new Date('2026-12-20T07:30:00Z'))).toBe('2026-12-20');
    expect(boiseDate(new Date('2027-07-01T05:59:00Z'))).toBe('2027-06-30'); // daylight time, UTC-6
  });
});

describe('readiness gate', () => {
  it('Good alone never enables throwing, and a missing plan means no live throwing', async () => {
    await saveCheckIn(db, goodCheckIn(A));
    expect((await loadDay(db, A, boiseDate())).gate.status).toBe('no-plan');
    await approve(A, null);
    expect((await loadDay(db, A, boiseDate())).gate.canThrow).toBe(false);
    await approve(A, 12);
    expect((await loadDay(db, A, boiseDate())).gate.canThrow).toBe(true);
  });

  it('unknown answers need review before throwing', async () => {
    await approve(A, 20);
    await saveCheckIn(db, goodCheckIn(A, { lastResponse: '', pitchesElsewhereToday: null }));
    const g = (await loadDay(db, A, boiseDate())).gate;
    expect(g.status).toBe('review');
    expect(g.canThrow).toBe(false);
  });

  it('pain adds a hold that a new check-in cannot clear; only a recorded return clears it', async () => {
    await approve(A, 20);
    await saveCheckIn(db, goodCheckIn(A, { armFeel: 'pain' }));
    expect((await loadDay(db, A, boiseDate())).gate.status).toBe('hold');
    await saveCheckIn(db, goodCheckIn(A));
    expect((await loadDay(db, A, boiseDate())).gate.canThrow).toBe(false);
    const c = (await db.concerns.toArray())[0];
    expect(c.followUpDate > c.date).toBe(true);
    await expect(resolveConcern(db, c.id!, '  ')).rejects.toThrow();
    await resolveConcern(db, c.id!, 'Athletic trainer cleared after evaluation');
    // Still not today: a pain check-in earlier today means no throwing today.
    expect((await loadDay(db, A, boiseDate())).gate.status).toBe('not-today');
  });

  it('a restriction or a questionnaire hold overrides the plan', async () => {
    await approve(A, 20);
    await saveCheckIn(db, goodCheckIn(A, { restriction: 'yes' }));
    expect((await loadDay(db, A, boiseDate())).gate.status).toBe('hold');
    const g = gate({
      plan: { athleteId: B, ceiling: 20, pitches: [], setup: { rubber: '', start: '', surface: '', distance: '', effort: '' }, note: '', approvedAt: 'x', updatedAt: 'x' },
      checkinsToday: [{ ...goodCheckIn(B), at: 'x' }], concerns: [],
      intakes: [{ athleteId: B, matchName: '', importedAt: 'x', submittedAt: '', fields: {}, proposal: { stage: null, hold: true, reasons: [], flags: [] }, status: 'proposed', approvedStage: null, approvedHold: false, approvedAt: null, fingerprint: 'f' }],
    });
    expect(g.status).toBe('hold');
  });
});

describe('live bullpen', () => {
  it('three players with 20 rows each survive a reload; no pitch 21', async () => {
    for (const id of [A, B, C]) await ready(id, 25);
    const groupId = await startGroup(db, [A, B, C], 1);
    const sessions = await db.sessions.where('groupId').equals(groupId).sortBy('lane');
    expect(sessions.map((s) => s.radar)).toEqual([true, false, false]);
    // Interleave lanes like a staggered group.
    for (let i = 0; i < 20; i++) {
      for (const s of sessions) await recordPitch(db, s.id, { pitchType: 'Fastball', call: 'T', mph: s.radar ? 70 + (i % 5) : null });
    }
    await expect(recordPitch(db, sessions[0].id, { pitchType: 'Fastball', call: 'T', mph: null })).rejects.toThrow();
    db.close();
    const reopened = new LabDB();
    await reopened.open();
    for (const s of sessions) expect(await reopened.pitches.where('sessionId').equals(s.id).count()).toBe(20);
    reopened.close();
    await db.open();
  });

  it('never puts velocity on a lane without the radar', async () => {
    await ready(A);
    await ready(B);
    const g = await startGroup(db, [A, B], 1);
    const [, s2] = await db.sessions.where('groupId').equals(g).sortBy('lane');
    await expect(recordPitch(db, s2.id, { pitchType: 'Fastball', call: 'T', mph: 70 })).rejects.toThrow('radar lane');
  });

  it('finishing at 7 keeps exactly 7', async () => {
    await ready(A);
    const g = await startGroup(db, [A]);
    const [s] = await db.sessions.where('groupId').equals(g).toArray();
    for (let i = 0; i < 7; i++) await recordPitch(db, s.id, { pitchType: 'Changeup', call: 'Z', mph: null });
    await finishSession(db, s.id);
    expect(await db.pitches.where('sessionId').equals(s.id).count()).toBe(7);
    await expect(recordPitch(db, s.id, { pitchType: '', call: 'Z', mph: null })).rejects.toThrow('finished');
    expect(await db.pitches.where('sessionId').equals(s.id).count()).toBe(7);
  });

  it('a player with 12 approved and 3 already used today gets at most 9 new pitches', async () => {
    await ready(A, 12);
    const g1 = await startGroup(db, [A]);
    const [first] = await db.sessions.where('groupId').equals(g1).toArray();
    for (let i = 0; i < 3; i++) await recordPitch(db, first.id, { pitchType: 'Fastball', call: 'O', mph: null });
    await finishSession(db, first.id);
    const g2 = await startGroup(db, [A]);
    const [second] = await db.sessions.where('groupId').equals(g2).toArray();
    let saved = 0;
    for (let i = 0; i < 12; i++) {
      try { await recordPitch(db, second.id, { pitchType: 'Fastball', call: 'T', mph: null }); saved++; } catch { /* limit */ }
    }
    expect(saved).toBe(9);
  });

  it('pitches reported elsewhere today count toward the ceiling', async () => {
    await approve(A, 12);
    await saveCheckIn(db, goodCheckIn(A, { pitchesElsewhereToday: 10 }));
    const day = await loadDay(db, A, boiseDate());
    expect(remaining(0, day.usedToday, 12, !day.gate.canThrow)).toBe(2);
  });

  it('a double tap cannot save the same pitch number twice', async () => {
    await ready(A);
    const g = await startGroup(db, [A]);
    const [s] = await db.sessions.where('groupId').equals(g).toArray();
    await Promise.allSettled([
      recordPitch(db, s.id, { pitchType: 'Fastball', call: 'T', mph: null }),
      recordPitch(db, s.id, { pitchType: 'Fastball', call: 'T', mph: null }),
    ]);
    const rows = await rowsOf(s.id);
    expect(new Set(rows.map((r) => r.seq)).size).toBe(rows.length);
  });

  it('undo removes only the last pitch; editing a result keeps the hold', async () => {
    await ready(A);
    const g = await startGroup(db, [A]);
    const [s] = await db.sessions.where('groupId').equals(g).toArray();
    await recordPitch(db, s.id, { pitchType: 'Fastball', call: 'T', mph: null });
    await recordPitch(db, s.id, { pitchType: 'Fastball', call: 'O', mph: null });
    expect((await undoLast(db, s.id))?.seq).toBe(2);
    expect((await rowsOf(s.id)).length).toBe(1);
    await stopAndReport(db, s.id, 'pain', '');
    await editPitch(db, `${s.id}:1`, { call: 'Z' });
    expect((await rowsOf(s.id))[0].call).toBe('Z');
    expect((await loadDay(db, A, boiseDate())).gate.status).toBe('hold');
    expect((await db.sessions.get(s.id))?.stopped).toBe(true);
  });

  it('stop and report keeps completed work and turns live entry off', async () => {
    await ready(A);
    const g = await startGroup(db, [A]);
    const [s] = await db.sessions.where('groupId').equals(g).toArray();
    for (let i = 0; i < 4; i++) await recordPitch(db, s.id, { pitchType: 'Fastball', call: '?', mph: null });
    await stopAndReport(db, s.id, 'sore', 'tight forearm');
    expect(await db.pitches.where('sessionId').equals(s.id).count()).toBe(4);
    const g2 = await startGroup(db, [A]);
    const [s2] = await db.sessions.where('groupId').equals(g2).toArray();
    await expect(recordPitch(db, s2.id, { pitchType: 'Fastball', call: 'T', mph: null })).rejects.toThrow();
  });

  it('an unknown pitch type and an unscored call still count as workload', async () => {
    await ready(A);
    const g = await startGroup(db, [A]);
    const [s] = await db.sessions.where('groupId').equals(g).toArray();
    await recordPitch(db, s.id, { pitchType: '', call: '?', mph: null });
    const sum = summarize(await rowsOf(s.id));
    expect(sum.thrown).toBe(1);
    expect(sum.unknownType).toBe(1);
    expect(sum.scored).toBe(0);
  });
});

describe('paper cards', () => {
  const paper = (entries: Array<[number, string, Call | '', string]>): PaperRow[] => entries.map(([seq, pitchType, call, mph]) => ({ seq, pitchType, call, mph }));

  it('merges by pitch number: matches are not double counted, conflicts wait for a choice', async () => {
    await ready(A);
    const g = await startGroup(db, [A]);
    const [s] = await db.sessions.where('groupId').equals(g).toArray();
    await recordPitch(db, s.id, { pitchType: 'Fastball', call: 'T', mph: null });
    await recordPitch(db, s.id, { pitchType: 'Fastball', call: 'Z', mph: null });
    const recs = paperToRecords(s, paper([[1, 'Fastball', 'T', ''], [2, 'Fastball', 'O', ''], [3, 'Changeup', '', '']]));
    expect(recs[2].call).toBe('?');
    const lines = previewMerge(await rowsOf(s.id), recs);
    expect(lines.map((l) => l.kind)).toEqual(['same', 'conflict', 'new']);
    // Nothing is written by the preview.
    expect((await rowsOf(s.id)).length).toBe(2);
    await applyMerge(db, s.id, lines, new Set());
    let rows = await rowsOf(s.id);
    expect(rows.length).toBe(3);
    expect(rows[1].call).toBe('Z');
    await applyMerge(db, s.id, previewMerge(rows, recs), new Set([2]));
    rows = await rowsOf(s.id);
    expect(rows.length).toBe(3);
    expect(rows[1].call).toBe('O');
    // Entering the same paper card again adds nothing.
    expect((await applyMerge(db, s.id, previewMerge(rows, recs), new Set([2])))).toEqual({ added: 0, replaced: 0 });
  });

  it('records actual work even over the ceiling or on hold, and the hold stays', async () => {
    await approve(A, 5);
    await saveCheckIn(db, goodCheckIn(A, { armFeel: 'pain' }));
    const sid = await newPaperSession(db, A, boiseDate());
    const s = (await db.sessions.get(sid))!;
    const rows = paper(Array.from({ length: 8 }, (_, i) => [i + 1, 'Fastball', 'T', ''] as [number, string, Call, string]));
    await applyMerge(db, sid, previewMerge([], paperToRecords(s, rows)), new Set());
    const day = await loadDay(db, A, boiseDate());
    expect(day.usedToday).toBe(8);
    expect(day.gate.status).toBe('hold');
  });
});

describe('database and backups', () => {
  it('upgrades a version 1 database without losing anything', async () => {
    const name = 'upgrade-test';
    const old = new Dexie(name);
    old.version(1).stores({
      athletes: 'id, lastName, level, archived', memory: 'id, athleteId, due', reviews: '++id, cardId, athleteId, at',
      confusions: '++id, a, b', retention: '++id, at', intakes: '++id, athleteId, importedAt, &fingerprint', health: '++id, athleteId, intakeId',
    });
    await old.open();
    await old.table('athletes').add({ id: 'x1', firstName: 'Test', lastName: 'Player', photo: new Blob(['img'], { type: 'image/png' }) });
    await old.table('memory').add({ id: 'x1:f2n', athleteId: 'x1', due: 1 });
    await old.table('health').add({ intakeId: 1, athleteId: 'x1', answers: { restriction: 'none' } });
    old.close();
    const upgraded = new LabDB(name);
    await upgraded.open();
    expect(upgraded.verno).toBe(2);
    expect((await upgraded.athletes.get('x1'))?.firstName).toBe('Test');
    expect((await upgraded.athletes.get('x1'))?.photo).toBeTruthy();
    expect(await upgraded.memory.count()).toBe(1);
    expect(await upgraded.health.count()).toBe(1);
    expect(await upgraded.sessions.count()).toBe(0);
    upgraded.close();
    await Dexie.delete(name);
  });

  it('restores an old version 1 backup', async () => {
    const v1 = JSON.stringify({
      format: 'meridian-pitching-lab-backup', version: 1, exportedAt: '2026-12-12', athletes: [
        { id: 'o1', firstName: 'Old', lastName: 'Backup', preferredName: '', pronunciation: '', birthDate: '', gradYear: 2028, level: '', jersey: '', throws: 'R', positions: [], photo: 'data:image/png;base64,aW1n', pronunciationAudio: null, faceCue: '', mnemonic: 'aid', fictional: true, archived: false, createdAt: '', updatedAt: '' },
      ], memory: [{ id: 'o1:f2n', athleteId: 'o1', direction: 'f2n', due: 1, fsrs: {}, learnedAt: '' }], reviews: [], confusions: [], retention: [], intakes: [], health: [],
    });
    expect((await importAll(db, v1)).athletes).toBe(1);
    expect((await db.athletes.get('o1'))?.photo).toBeTruthy();
    expect(await db.memory.count()).toBe(1);
    expect(await db.pitches.count()).toBe(0);
  });

  it('round-trips practice records, photos and memory progress in a new backup', async () => {
    await ready(A);
    const g = await startGroup(db, [A]);
    const [s] = await db.sessions.where('groupId').equals(g).toArray();
    await recordPitch(db, s.id, { pitchType: 'Fastball', call: 'T', mph: 72 });
    await db.memory.add({ id: `${A}:f2n`, athleteId: A, direction: 'f2n', due: 5, fsrs: { due: '', stability: 1, difficulty: 1, elapsed_days: 0, scheduled_days: 0, learning_steps: 0, reps: 1, lapses: 0, state: 1, last_review: null }, learnedAt: '' });
    const json = await exportAll(db);
    expect(JSON.parse(json).version).toBe(2);
    await clearAll(db);
    await importAll(db, json);
    const rows: PitchRecord[] = await db.pitches.toArray();
    expect(rows.length).toBe(1);
    expect(rows[0].mph).toBe(72);
    expect(await db.plans.count()).toBe(1);
    expect(await db.checkins.count()).toBe(1);
    expect(await db.memory.count()).toBe(1);
    expect((await db.athletes.get(A))?.photo).toBeTruthy();
  });
});
