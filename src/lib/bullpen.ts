// 20-pitch bullpen: scoring, limits, readiness gate and the database writes that enforce them.
// Plain deterministic rules. Nothing here is medical clearance or an injury prediction.
import type { LabDB } from '../db';
import { newId } from '../db';
import type {
  Call,
  CheckIn,
  Concern,
  ConcernKind,
  IntakeRecord,
  PitchRecord,
  PitchSession,
  SessionSetup,
} from '../types';

export const BOX_LIMIT = 20;
export const CALLS: Call[] = ['T', 'Z', 'O', '?'];
// Spoken calls agreed with the staff. Letters stay T, Z, O, ?.
export const CALL_LABEL: Record<Call, string> = { T: 'Target', Z: 'Zone', O: 'Out', '?': 'No call' };
export const PITCH_TYPES = ['Fastball', 'Changeup', 'Curveball', 'Slider', 'Cutter', 'Sinker', 'Splitter', 'Other'];
export const SHORT: Record<string, string> = {
  Fastball: 'FB', Changeup: 'CH', Curveball: 'CB', Slider: 'SL', Cutter: 'CT', Sinker: 'SI', Splitter: 'SP', Other: 'OT', '': '?',
};
export const short = (t: string) => SHORT[t] ?? t.slice(0, 2).toUpperCase();

// Practice board geometry, inches. Pocket on the plate centerline, 30 inches above the ground.
export const TARGET_HEIGHT = 30;
export const TARGET_RADIUS = 6;
export const BOX_WIDTH = 17;
export const BOX_HEIGHT = 24;

/** Classifies a ball center measured from the original pocket. Lines count as in. */
export function classify(dx: number, dy: number): Exclude<Call, '?'> {
  if (Math.hypot(dx, dy) <= TARGET_RADIUS) return 'T';
  if (Math.abs(dx) <= BOX_WIDTH / 2 && Math.abs(dy) <= BOX_HEIGHT / 2) return 'Z';
  return 'O';
}

export const outcome = {
  T: { str: 1, hits: 1 },
  Z: { str: 1, hits: 0 },
  O: { str: 0, hits: 0 },
  '?': { str: null, hits: null },
} as const;

export interface Summary {
  thrown: number;
  scored: number;
  unknown: number;
  targets: number;
  zone: number;
  outside: number;
  targetRate: number | null;
  zoneRate: number | null;
  reads: number;
  meanMph: number | null;
  highMph: number | null;
  unknownType: number;
}

export function validMph(mph: number | null): boolean {
  return mph === null || (Number.isFinite(mph) && mph >= 20 && mph <= 110);
}

/** Rows from one player's single card. Scored means T + Z + O. */
export function summarize(rows: readonly Pick<PitchRecord, 'seq' | 'call' | 'mph' | 'pitchType'>[]): Summary {
  const ids = new Set<number>();
  let targets = 0, zone = 0, scored = 0, reads = 0, sum = 0, unknownType = 0;
  let high: number | null = null;
  for (const { seq, call, mph, pitchType } of rows) {
    if (!Number.isInteger(seq) || seq < 1 || seq > BOX_LIMIT || ids.has(seq)) throw new Error('Invalid or repeated pitch number in this bullpen');
    ids.add(seq);
    if (!Object.prototype.hasOwnProperty.call(outcome, call)) throw new Error('Unknown location call');
    const { str, hits } = outcome[call];
    if (str !== null) {
      scored += 1;
      zone += str;
      targets += hits ?? 0;
    }
    if (!pitchType) unknownType += 1;
    if (mph !== null) {
      if (!validMph(mph)) throw new Error('Review radar entry');
      reads += 1;
      sum += mph;
      high = high === null ? mph : Math.max(high, mph);
    }
  }
  return {
    thrown: ids.size, scored, unknown: ids.size - scored, targets, zone, outside: scored - zone,
    targetRate: scored ? targets / scored : null,
    zoneRate: scored ? zone / scored : null,
    reads, meanMph: reads ? sum / reads : null, highMph: high, unknownType,
  };
}

/** Counts pooled across distinct cards, for comparing with earlier sessions. */
export function pool(cards: readonly PitchRecord[][]): Summary {
  const s = cards.map((c) => summarize(c));
  const sum = (k: keyof Summary) => s.reduce((a, x) => a + ((x[k] as number) ?? 0), 0);
  const scored = sum('scored');
  const reads = sum('reads');
  const mphTotal = s.reduce((a, x) => a + (x.meanMph ?? 0) * x.reads, 0);
  const highs = s.map((x) => x.highMph).filter((x): x is number => x !== null);
  return {
    thrown: sum('thrown'), scored, unknown: sum('unknown'), targets: sum('targets'), zone: sum('zone'), outside: sum('outside'),
    targetRate: scored ? sum('targets') / scored : null, zoneRate: scored ? sum('zone') / scored : null,
    reads, meanMph: reads ? mphTotal / reads : null, highMph: highs.length ? Math.max(...highs) : null, unknownType: sum('unknownType'),
  };
}

export function byType(rows: readonly PitchRecord[]): Array<[string, Summary]> {
  const groups = new Map<string, PitchRecord[]>();
  for (const r of rows) {
    const k = r.pitchType || '';
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, v]) => [k, summarize(v)]);
}

/** "8 / 18 (44.4%)" or a dash when the denominator is zero. */
export function rate(n: number, d: number): string {
  if (!d) return '–';
  return `${n} / ${d} (${((n / d) * 100).toFixed(1)}%)`;
}

/** UI counter. The caller resolves holds, plan, date and rest first. No function grants clearance. */
export function remaining(usedInThisCard: number, usedTodayIncludingThisCard: number, ceiling: number | null, blocked: boolean): number {
  if (blocked !== false || ceiling === null) return 0;
  if (![usedInThisCard, usedTodayIncludingThisCard, ceiling].every((n) => Number.isInteger(n) && n >= 0)) return 0;
  if (usedTodayIncludingThisCard < usedInThisCard) return 0;
  return Math.max(0, Math.min(BOX_LIMIT - usedInThisCard, ceiling - usedTodayIncludingThisCard));
}

/** Calendar date in Boise (Mountain time), so a late session never lands on the wrong day. */
export function boiseDate(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Boise', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function nextDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + 1, 12));
  return t.toISOString().slice(0, 10);
}

export function prettyDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** Short code for paper cards, so no names go on paper. Stable for an athlete id. */
export function playerCode(id: string): string {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  let out = '';
  let x = h >>> 0;
  for (let i = 0; i < 3; i++) {
    out += alphabet[x % alphabet.length];
    x = Math.floor(x / alphabet.length);
  }
  return `P-${out}`;
}

export const BLANK_SETUP: SessionSetup = { rubber: '', start: '', surface: 'Mound', distance: '', effort: '' };

/** One setting for everyone at this practice. Stored on this device. */
export interface PracticeSettings {
  ceiling: number; // pitches each pitcher may throw today
  effort: string;
}
const SETTINGS_KEY = 'practice.settings';
export function getSettings(): PracticeSettings {
  try {
    const v = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
    const ceiling = Number.isInteger(v.ceiling) && v.ceiling >= 0 ? v.ceiling : BOX_LIMIT;
    return { ceiling, effort: typeof v.effort === 'string' ? v.effort : '' };
  } catch {
    return { ceiling: BOX_LIMIT, effort: '' };
  }
}
export function saveSettings(p: PracticeSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(p));
}

// ---------------------------------------------------------------------------
// Readiness gate

export type GateStatus = 'ready' | 'hold' | 'not-today' | 'needs-checkin';

export interface Gate {
  status: GateStatus;
  canThrow: boolean;
  reasons: string[];
}

export function intakeHold(intakes: IntakeRecord[]): boolean {
  const latest = [...intakes].sort((a, b) => (a.importedAt < b.importedAt ? 1 : -1))[0];
  if (!latest) return false;
  return latest.status === 'approved' ? latest.approvedHold : latest.proposal.hold;
}

/** True when a check-in means no throwing today, whatever is entered later. */
export function stopsToday(c: CheckIn): boolean {
  return c.flag === 'pain' || c.flag === 'restriction'
    // Answers from the first version of the check-in.
    || c.armFeel === 'tired' || c.armFeel === 'sore' || c.armFeel === 'pain' || c.restriction === 'yes' || c.lastResponse === 'pain' || c.rest === 'short';
}

/** Deterministic. The 0 to 10 number is tracked, never used to clear anyone. */
export function gate(input: { checkinsToday: CheckIn[]; concerns: Concern[]; intakes: IntakeRecord[] }): Gate {
  const { checkinsToday, concerns, intakes } = input;
  if (concerns.some((c) => c.blocking && !c.resolvedAt)) {
    return { status: 'hold', canThrow: false, reasons: ['On hold until the school\'s return process is recorded. A new check-in cannot clear it.'] };
  }
  if (intakeHold(intakes)) {
    return { status: 'hold', canThrow: false, reasons: ['The throwing-history questionnaire has a hold. Review it in History.'] };
  }
  if (checkinsToday.some(stopsToday)) {
    return { status: 'not-today', canThrow: false, reasons: ['Pain or a restriction at check-in today. No throwing today.'] };
  }
  // No check-in is a reminder, not a block (RJ, Dec 19): charting must never wait on it.
  if (!checkinsToday.length) return { status: 'needs-checkin', canThrow: true, reasons: ['No arm check-in yet today.'] };
  return { status: 'ready', canThrow: true, reasons: [] };
}

export interface AthleteDay {
  gate: Gate;
  usedToday: number; // bullpen pitches on every card today
  concerns: Concern[];
  lastScale: number | null; // most recent arm number before today
  todayScale: number | null;
  todayAreas: string[];
}

export async function loadDay(db: LabDB, athleteId: string, date: string): Promise<AthleteDay> {
  const [checkins, concerns, intakes, pitchesToday] = await Promise.all([
    db.checkins.where('athleteId').equals(athleteId).toArray(),
    db.concerns.where('athleteId').equals(athleteId).toArray(),
    db.intakes.where('athleteId').equals(athleteId).toArray(),
    db.pitches.where('athleteId').equals(athleteId).filter((p) => p.date === date).count(),
  ]);
  const sorted = checkins.sort((a, b) => a.at.localeCompare(b.at));
  const checkinsToday = sorted.filter((c) => c.date === date);
  const elsewhere = Math.max(0, ...checkinsToday.map((c) => c.pitchesElsewhereToday ?? 0));
  const before = sorted.filter((c) => c.date < date && typeof c.armScale === 'number');
  const latestToday = [...checkinsToday].reverse().find((c) => typeof c.armScale === 'number');
  return {
    gate: gate({ checkinsToday, concerns, intakes }),
    usedToday: pitchesToday + elsewhere,
    concerns,
    lastScale: before.length ? (before[before.length - 1].armScale as number) : null,
    todayScale: latestToday ? (latestToday.armScale as number) : null,
    todayAreas: latestToday?.areas ?? [],
  };
}

// ---------------------------------------------------------------------------
// Writes

const now = () => new Date().toISOString();
const ALL = (db: LabDB) => [db.sessions, db.pitches, db.checkins, db.concerns, db.intakes];

export function emptyPlan(): string[] {
  return Array.from({ length: BOX_LIMIT }, () => '');
}

export async function startGroup(db: LabDB, athleteIds: string[], radarLane = 1, date = boiseDate(), settings: PracticeSettings = getSettings()): Promise<string> {
  if (athleteIds.length < 1 || athleteIds.length > 3) throw new Error('Pick one to three players.');
  if (new Set(athleteIds).size !== athleteIds.length) throw new Error('Each lane needs a different player.');
  const groupId = newId();
  await db.sessions.bulkAdd(
    athleteIds.map((athleteId, i) => ({
      id: newId(), athleteId, date, groupId, lane: i + 1, radar: i + 1 === radarLane, ceiling: settings.ceiling,
      setup: { ...BLANK_SETUP, effort: settings.effort }, planned: emptyPlan(), status: 'open' as const, stopped: false,
      source: 'live' as const, note: '', startedAt: now(), finishedAt: null,
    })),
  );
  return groupId;
}

/**
 * The one card a pitcher uses on this phone today. Coming back after a break resumes it;
 * a finished card that still has room is reopened. Every card takes radar readings.
 */
export async function getOrStartCard(db: LabDB, athleteId: string, date = boiseDate(), settings: PracticeSettings = getSettings()): Promise<string> {
  return db.transaction('rw', db.sessions, async () => {
    const mine = (await db.sessions.where('athleteId').equals(athleteId).filter((s) => s.date === date && s.source === 'live' && !s.groupId && !s.stopped).toArray())
      .sort((x, y) => y.startedAt.localeCompare(x.startedAt));
    const open = mine.find((s) => s.status === 'open');
    if (open) return open.id;
    if (mine[0]) {
      await db.sessions.update(mine[0].id, { status: 'open', finishedAt: null });
      return mine[0].id;
    }
    const id = newId();
    // Most pitchers keep the same spot on the rubber, so start from his last bullpen's.
    const before = (await db.sessions.where('athleteId').equals(athleteId).toArray()).filter((s) => s.setup?.rubber).sort((x, y) => y.startedAt.localeCompare(x.startedAt));
    const rubber = before[0]?.setup.rubber ?? '';
    await db.sessions.add({
      id, athleteId, date, groupId: null, lane: 0, radar: true, ceiling: settings.ceiling, setup: { ...BLANK_SETUP, effort: settings.effort, rubber }, planned: emptyPlan(),
      status: 'open', stopped: false, source: 'live', note: '', startedAt: now(), finishedAt: null,
    });
    return id;
  });
}

export async function newPaperSession(db: LabDB, athleteId: string, date: string): Promise<string> {
  const settings = getSettings();
  const id = newId();
  await db.sessions.add({
    id, athleteId, date, groupId: null, lane: 0, radar: false, ceiling: settings.ceiling, setup: { ...BLANK_SETUP, effort: settings.effort }, planned: emptyPlan(),
    status: 'finished', stopped: false, source: 'paper', note: '', startedAt: now(), finishedAt: now(),
  });
  return id;
}

/** Live entry. Checks the same rules as the screen inside one transaction, so a double tap cannot save twice. */
export async function recordPitch(db: LabDB, sessionId: string, input: { pitchType: string; call: Call; mph: number | null; start?: string }): Promise<PitchRecord> {
  if (!CALLS.includes(input.call)) throw new Error('Unknown location call');
  if (!validMph(input.mph)) throw new Error('Check the mph reading.');
  return db.transaction('rw', ALL(db), async () => {
    const s = await db.sessions.get(sessionId);
    if (!s) throw new Error('Card not found.');
    if (s.status !== 'open') throw new Error('This card is finished.');
    if (s.date !== boiseDate()) throw new Error('This card belongs to an earlier day. Start a new card.');
    if (input.mph !== null && !s.radar) throw new Error('Radar readings go only on the radar lane.');
    const rows = await db.pitches.where('sessionId').equals(sessionId).toArray();
    const day = await loadDay(db, s.athleteId, s.date);
    const left = remaining(rows.length, day.usedToday, s.ceiling ?? BOX_LIMIT, !day.gate.canThrow);
    if (left <= 0) throw new Error(day.gate.canThrow ? 'No pitches left on this card or today\'s ceiling.' : day.gate.reasons[0]);
    const seq = rows.reduce((m, r) => Math.max(m, r.seq), 0) + 1;
    if (seq > BOX_LIMIT) throw new Error('This card is full.');
    const rec: PitchRecord = {
      id: `${sessionId}:${seq}`, sessionId, athleteId: s.athleteId, date: s.date, seq, pitchType: input.pitchType, call: input.call,
      mph: input.mph, ...(input.start ? { start: input.start } : {}), source: 'live', at: now(),
    };
    await db.pitches.add(rec);
    return rec;
  });
}

/** Removes the most recent pitch on a card. */
export async function undoLast(db: LabDB, sessionId: string): Promise<PitchRecord | null> {
  return db.transaction('rw', db.pitches, async () => {
    const rows = await db.pitches.where('sessionId').equals(sessionId).sortBy('seq');
    const last = rows[rows.length - 1];
    if (!last) return null;
    await db.pitches.delete(last.id);
    return last;
  });
}

/** Corrects a saved pitch. It only changes the pitch: holds and concerns are untouched. */
export async function editPitch(db: LabDB, id: string, change: Partial<Pick<PitchRecord, 'pitchType' | 'call' | 'mph'>>): Promise<void> {
  if (change.call !== undefined && !CALLS.includes(change.call)) throw new Error('Unknown location call');
  if (change.mph !== undefined && !validMph(change.mph)) throw new Error('Check the mph reading.');
  await db.pitches.update(id, change);
}

export async function finishSession(db: LabDB, sessionId: string): Promise<void> {
  await db.sessions.update(sessionId, { status: 'finished', finishedAt: now() });
}

export async function reopenSession(db: LabDB, sessionId: string): Promise<void> {
  const s = await db.sessions.get(sessionId);
  if (!s || s.stopped || s.date !== boiseDate()) throw new Error('Only today\'s cards that were not stopped can be reopened.');
  await db.sessions.update(sessionId, { status: 'open', finishedAt: null });
}

export const CONCERN_LABEL: Record<ConcernKind, string> = {
  pain: 'Pain', restriction: 'Restriction', stop: 'Stopped during a session', sore: 'Sore', tired: 'Tired or tight', other: 'Other concern',
};

export async function addConcern(db: LabDB, c: Omit<Concern, 'id' | 'at' | 'followUpDate' | 'followUpDoneAt' | 'followUpNote' | 'resolvedAt' | 'resolvedNote'>): Promise<number> {
  return db.concerns.add({ ...c, at: now(), followUpDate: nextDay(c.date), followUpDoneAt: null, followUpNote: '', resolvedAt: null, resolvedNote: '' });
}

/** Stop and report: keeps every saved pitch, ends the card and puts a hold on the athlete. */
export async function stopAndReport(db: LabDB, sessionId: string, kind: ConcernKind, note: string): Promise<void> {
  await db.transaction('rw', [db.sessions, db.concerns], async () => {
    const s = await db.sessions.get(sessionId);
    if (!s) throw new Error('Card not found.');
    await db.sessions.update(sessionId, { status: 'finished', stopped: true, finishedAt: s.finishedAt ?? now() });
    await addConcern(db, { athleteId: s.athleteId, date: boiseDate(), kind, blocking: true, note, sessionId });
  });
}

/** Saves a check-in. Concerning answers add a concern; nothing here can clear one. */
export async function saveCheckIn(db: LabDB, c: Omit<CheckIn, 'id' | 'at'>): Promise<void> {
  await db.transaction('rw', [db.checkins, db.concerns], async () => {
    await db.checkins.add({ ...c, at: now() });
    const where = c.areas?.length ? ` (${c.areas.join(', ')})` : '';
    const base = { athleteId: c.athleteId, date: c.date, sessionId: null, note: `${c.note}${where}`.trim() };
    if (c.flag === 'pain') await addConcern(db, { ...base, kind: 'pain', blocking: true });
    if (c.flag === 'restriction') await addConcern(db, { ...base, kind: 'restriction', blocking: true });
  });
}

export async function resolveConcern(db: LabDB, id: number, who: string): Promise<void> {
  if (!who.trim()) throw new Error('Record who cleared him and through what process.');
  await db.concerns.update(id, { resolvedAt: now(), resolvedNote: who.trim() });
}

export async function completeFollowUp(db: LabDB, id: number, note: string): Promise<void> {
  await db.concerns.update(id, { followUpDoneAt: now(), followUpNote: note.trim() });
}

// ---------------------------------------------------------------------------
// Paper cards

export interface PaperRow {
  seq: number;
  pitchType: string;
  call: Call | '';
  mph: string;
}

export type MergeKind = 'new' | 'same' | 'conflict' | 'saved-only';

export interface MergeLine {
  seq: number;
  kind: MergeKind;
  paper: PitchRecord | null;
  saved: PitchRecord | null;
}

export function rowFilled(r: PaperRow): boolean {
  return !!(r.pitchType || r.call || r.mph.trim());
}

/** Turns filled paper rows into pitch records. A row with no call is a real pitch with an unscored result. */
export function paperToRecords(session: PitchSession, rows: PaperRow[]): PitchRecord[] {
  return rows.filter(rowFilled).map((r) => {
    const mph = r.mph.trim() ? Number(r.mph) : null;
    if (!validMph(mph)) throw new Error(`Check the mph on row ${r.seq}.`);
    return {
      id: `${session.id}:${r.seq}`, sessionId: session.id, athleteId: session.athleteId, date: session.date, seq: r.seq,
      pitchType: r.pitchType, call: (r.call || '?') as Call, mph, source: 'paper' as const, at: now(),
    };
  });
}

/** Lines up paper rows with what is already saved, by pitch number. Nothing is written. */
export function previewMerge(saved: PitchRecord[], paper: PitchRecord[]): MergeLine[] {
  const bySeq = new Map(saved.map((p) => [p.seq, p]));
  const lines: MergeLine[] = [];
  for (let seq = 1; seq <= BOX_LIMIT; seq++) {
    const s = bySeq.get(seq) ?? null;
    const p = paper.find((x) => x.seq === seq) ?? null;
    if (!s && !p) continue;
    if (p && !s) lines.push({ seq, kind: 'new', paper: p, saved: null });
    else if (s && !p) lines.push({ seq, kind: 'saved-only', paper: null, saved: s });
    else if (s && p) {
      const same = s.pitchType === p.pitchType && s.call === p.call && s.mph === p.mph;
      lines.push({ seq, kind: same ? 'same' : 'conflict', paper: p, saved: s });
    }
  }
  return lines;
}

/** Adds new paper rows and replaces only the conflicts the coach chose. Matching rows are not counted twice. */
export async function applyMerge(db: LabDB, sessionId: string, lines: MergeLine[], replace: Set<number>): Promise<{ added: number; replaced: number }> {
  let added = 0, replaced = 0;
  await db.transaction('rw', [db.pitches, db.sessions], async () => {
    for (const l of lines) {
      if (l.kind === 'new' && l.paper) {
        await db.pitches.put(l.paper);
        added++;
      } else if (l.kind === 'conflict' && l.paper && replace.has(l.seq)) {
        await db.pitches.put(l.paper);
        replaced++;
      }
    }
    const s = await db.sessions.get(sessionId);
    if (s && (added || replaced) && s.source === 'live') await db.sessions.update(sessionId, { source: 'mixed' });
  });
  return { added, replaced };
}

// ---------------------------------------------------------------------------
// After the session

export function similar(a: SessionSetup, b: SessionSetup): boolean {
  return a.effort === b.effort && a.start === b.start;
}

/** One question to test next time. Never a prescription. */
export function nextQuestion(today: Summary, types: Array<[string, Summary]>, previous: Summary | null): string {
  if (today.scored < 10) return 'Too few scored pitches to read much yet. Repeat this setup next time to start a baseline.';
  if (today.unknown >= 4) return 'Several pitches went unscored. Can the charter get a clearer view next time so more pitches count?';
  const scoredTypes = types.filter(([t, s]) => t && s.scored >= 5);
  if (scoredTypes.length >= 2) {
    const sorted = [...scoredTypes].sort((a, b) => (b[1].targetRate ?? 0) - (a[1].targetRate ?? 0));
    const [hi, lo] = [sorted[0], sorted[sorted.length - 1]];
    if ((hi[1].targetRate ?? 0) - (lo[1].targetRate ?? 0) >= 0.2) {
      return `Does the gap between ${hi[0]} (${hi[1].targets} of ${hi[1].scored} on target) and ${lo[0]} (${lo[1].targets} of ${lo[1].scored}) show up again at the same effort?`;
    }
  }
  if (previous && previous.scored >= 10) {
    return `Today he hit the target on ${today.targets} of ${today.scored}. Earlier similar sessions pooled: ${previous.targets} of ${previous.scored}. Does another session at this setup confirm a change?`;
  }
  return 'Repeat this setup once more before changing anything, so the next session has something fair to compare with.';
}
