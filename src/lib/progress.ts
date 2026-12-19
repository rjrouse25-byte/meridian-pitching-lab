// Progress: per-pitcher trends, staff analytics by group, and rankings.
// Plain deterministic arithmetic over fixed-middle bullpen days (all cards that day pooled). No AI, no projections.
//
// Definitions (every rate names its denominator):
// - Zone %: (Target + Zone) / scored pitches. Scored = Target + Zone + Out; No call is left out.
// - Target %: Target / scored pitches.
// - Fastball zone %: the same as zone %, fastballs only.
// - Fastball velocity: TOP radar-measured fastball (coach's choice, Dec 19: one slow pitch or a low
//   misread should not drag him down). Average stays visible as a second number. Only compared
//   between bullpens at the same effort. A top more than TOP_GAP mph above his next best reading is
//   flagged to check, since top speed is the number most exposed to one high misread.
// - Arm number: the player's own 0 to 10 report (0 nothing, 10 worst). Manually entered, his own
//   trend only. It never enters a ranking or a comparison between players.
//
// Trend: the most recent bullpens (up to 3) against the ones before them (up to 3), pooled.
// A change counts as "up" or "down" only when its 90% interval leaves zero. Pitches inside one
// bullpen are not independent, so the interval is a guide, not proof.
import type { Athlete, CheckIn, PitchRecord, PitchSession } from '../types';
import { gradeFromGradYear } from './grade';

export const MIN_BULLPENS_FOR_TREND = 3;
/** mph. A top this far above his next best reading is flagged; a change in top this big counts as Up or Down. */
export const TOP_GAP = 2;
export const WINDOW = 3;
const Z90 = 1.645;

export interface SessionPoint {
  sessionId: string;
  date: string;
  effort: string;
  scored: number;
  zone: number; // Target + Zone
  targets: number;
  fbScored: number;
  fbZone: number;
  fbMph: number[]; // radar readings on fastballs and on pitches with no type
  untypedMph: number; // of those, readings with no pitch type
}

export type Direction = 'up' | 'down' | 'flat' | 'early';

export interface Change {
  /** Recent minus earlier. Percentage points for rates, mph for velocity, scale points for the arm number. */
  diff: number | null;
  low: number | null;
  high: number | null;
  direction: Direction;
  recentN: number; // denominator of the recent window (pitches, or reports)
  earlierN: number;
  recent: number | null;
  earlier: number | null;
  recentDays?: number; // bullpens in each window
  earlierDays?: number;
}

export function withDays(c: Change, w: { recent: unknown[]; earlier: unknown[] }): Change {
  return { ...c, recentDays: w.recent.length, earlierDays: w.earlier.length };
}

/** Sessions that may be pooled for accuracy. Moving-target sessions, once they exist, are kept out. */
export function isFixedMiddle(s: PitchSession): boolean {
  const kind = (s as PitchSession & { kind?: string }).kind;
  return !kind || kind === 'fixed';
}

/** Pitches whose speed counts as fastball velocity: typed Fastball, or no type tapped (Dec 19: helper
 * cards often leave the type blank, and dropping those hid real readings). Top speed is barely moved
 * by an occasional untyped off-speed pitch; the count of untyped readings is shown. */
export function countsForVelo(pitchType: string): boolean {
  return pitchType === 'Fastball' || pitchType === '';
}

export function isFastball(pitchType: string): boolean {
  return pitchType === 'Fastball';
}

/**
 * One point per bullpen day, like the Bullpens section on his page: every card that day counts
 * (his own phone's, helpers', paper), finished or still open. Moving-target sessions are kept out.
 * Effort is the day's last card's effort.
 */
export function sessionPoints(sessions: readonly PitchSession[], pitches: readonly PitchRecord[]): SessionPoint[] {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const days = new Map<string, SessionPoint & { effortAt: string }>();
  for (const p of pitches) {
    const s = byId.get(p.sessionId);
    if (s && !isFixedMiddle(s)) continue;
    const key = `${p.athleteId}|${p.date}`;
    let pt = days.get(key);
    if (!pt) {
      pt = { sessionId: key, date: p.date, effort: '', effortAt: '', scored: 0, zone: 0, targets: 0, fbScored: 0, fbZone: 0, fbMph: [], untypedMph: 0 };
      days.set(key, pt);
    }
    const effort = s?.setup?.effort ?? '';
    const startedAt = s?.startedAt ?? '';
    if (effort && startedAt >= pt.effortAt) { pt.effort = effort; pt.effortAt = startedAt; }
    const fb = isFastball(p.pitchType);
    if (p.call !== '?') {
      pt.scored += 1;
      if (p.call !== 'O') pt.zone += 1;
      if (p.call === 'T') pt.targets += 1;
      if (fb) {
        pt.fbScored += 1;
        if (p.call !== 'O') pt.fbZone += 1;
      }
    }
    if (countsForVelo(p.pitchType) && typeof p.mph === 'number' && Number.isFinite(p.mph)) {
      pt.fbMph.push(p.mph);
      if (!p.pitchType) pt.untypedMph += 1;
    }
  }
  return [...days.values()]
    .map(({ effortAt: _e, ...pt }) => pt)
    .filter((pt) => pt.scored > 0 || pt.fbMph.length > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Splits a time-ordered list into the earlier and recent windows used for every trend. */
export function windows<T>(list: readonly T[]): { earlier: T[]; recent: T[] } {
  const n = list.length;
  if (n < MIN_BULLPENS_FOR_TREND) return { earlier: [], recent: list.slice() };
  const recentSize = Math.min(WINDOW, Math.ceil(n / 2));
  const recent = list.slice(n - recentSize);
  const earlier = list.slice(Math.max(0, n - recentSize - WINDOW), n - recentSize);
  return { earlier, recent };
}

const pp = (x: number) => Math.round(x * 1000) / 10;

/** Change in a pooled proportion, in percentage points, with a 90% normal interval. */
export function proportionChange(recentHits: number, recentN: number, earlierHits: number, earlierN: number, enough: boolean): Change {
  const recent = recentN > 0 ? recentHits / recentN : null;
  const earlier = earlierN > 0 ? earlierHits / earlierN : null;
  if (!enough || recent === null || earlier === null) {
    return { diff: null, low: null, high: null, direction: 'early', recentN, earlierN, recent: recent === null ? null : pp(recent), earlier: earlier === null ? null : pp(earlier) };
  }
  const d = recent - earlier;
  const se = Math.sqrt((recent * (1 - recent)) / recentN + (earlier * (1 - earlier)) / earlierN);
  // With a perfect or empty rate the normal interval collapses; borrow a floor so 20/20 is not "certain".
  const seFloor = Math.max(se, Math.sqrt(0.25 / recentN + 0.25 / earlierN) / 2);
  const low = d - Z90 * seFloor;
  const high = d + Z90 * seFloor;
  return { diff: pp(d), low: pp(low), high: pp(high), direction: low > 0 ? 'up' : high < 0 ? 'down' : 'flat', recentN, earlierN, recent: pp(recent), earlier: pp(earlier) };
}

function meanSd(xs: readonly number[]): { mean: number; sd: number } {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const v = xs.length > 1 ? xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1) : 0;
  return { mean, sd: Math.sqrt(v) };
}

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Change in a mean (velocity or arm number), with a 90% normal interval. */
export function meanChange(recentXs: readonly number[], earlierXs: readonly number[], enough: boolean, minSe = 0): Change {
  const recent = recentXs.length ? meanSd(recentXs) : null;
  const earlier = earlierXs.length ? meanSd(earlierXs) : null;
  const base = { recentN: recentXs.length, earlierN: earlierXs.length, recent: recent ? r1(recent.mean) : null, earlier: earlier ? r1(earlier.mean) : null };
  if (!enough || !recent || !earlier || recentXs.length < 2 || earlierXs.length < 2) return { ...base, diff: null, low: null, high: null, direction: 'early' };
  const d = recent.mean - earlier.mean;
  const se = Math.max(minSe, Math.sqrt(recent.sd ** 2 / recentXs.length + earlier.sd ** 2 / earlierXs.length));
  const low = d - Z90 * se;
  const high = d + Z90 * se;
  return { ...base, diff: r1(d), low: r1(low), high: r1(high), direction: low > 0 ? 'up' : high < 0 ? 'down' : 'flat' };
}

export interface TopInfo {
  top: number | null;
  next: number | null; // his next best reading in the same window
  check: boolean; // top stands more than TOP_GAP above the next best
}

export function topInfo(xs: readonly number[]): TopInfo {
  if (!xs.length) return { top: null, next: null, check: false };
  const sorted = [...xs].sort((a, b) => b - a);
  const next = sorted.length > 1 ? sorted[1] : null;
  return { top: sorted[0], next, check: next !== null && sorted[0] - next > TOP_GAP };
}

/**
 * Change in top fastball: highest reading lately against highest before.
 * A set rule, not a statistical test: Up or Down only when the tops differ by more than TOP_GAP mph.
 */
export function topChange(recentXs: readonly number[], earlierXs: readonly number[], enough: boolean): Change {
  const r = topInfo(recentXs).top;
  const e = topInfo(earlierXs).top;
  const base = { recentN: recentXs.length, earlierN: earlierXs.length, recent: r, earlier: e };
  if (!enough || r === null || e === null) return { ...base, diff: null, low: null, high: null, direction: 'early' };
  const d = r1(r - e);
  return { ...base, diff: d, low: null, high: null, direction: d > TOP_GAP ? 'up' : d < -TOP_GAP ? 'down' : 'flat' };
}

// ---------------------------------------------------------------------------
// Arm reports. Read the new 0 to 10 number when present; older check-ins only had words.

export interface ArmPoint {
  date: string;
  scale: number | null; // 0 to 10, 10 worst; null for older check-ins without a number
  word: string; // older check-ins: good, tired, sore, pain
  areas: string[];
  pain: boolean; // flagged pain, or the older Pain answer
}

type CheckInLike = CheckIn & { armScale?: number | null; areas?: string[]; flag?: string };

export function armPoints(checkins: readonly CheckIn[]): ArmPoint[] {
  return (checkins as readonly CheckInLike[])
    .map((c) => {
      const scale = typeof c.armScale === 'number' && Number.isFinite(c.armScale) ? c.armScale : null;
      const word = c.armFeel ?? '';
      return { date: c.date, scale, word, areas: c.areas ?? [], pain: c.flag === 'pain' || word === 'pain' };
    })
    .filter((a) => a.scale !== null || a.word || a.pain)
    .sort((a, b) => a.date.localeCompare(b.date));
}

// ---------------------------------------------------------------------------
// One pitcher.

export interface PitcherProgress {
  athleteId: string;
  bullpens: number;
  points: SessionPoint[];
  zone: Change;
  target: Change;
  fbZone: Change;
  velo: Change; // top fastball
  veloAvg: number | null; // average fastball, same window
  topCheck: TopInfo;
  veloEffort: string; // effort the velocity trend is compared at
  veloPoints: Array<{ date: string; mean: number; high: number; n: number }>;
  topMph: number | null; // highest measured fastball at that effort, recent window
  arm: Change; // own trend only
  armPoints: ArmPoint[];
  painReports: number;
}

function sum(list: readonly SessionPoint[], k: 'scored' | 'zone' | 'targets' | 'fbScored' | 'fbZone'): number {
  return list.reduce((a, p) => a + p[k], 0);
}

export function pitcherProgress(athleteId: string, sessions: readonly PitchSession[], pitches: readonly PitchRecord[], checkins: readonly CheckIn[]): PitcherProgress {
  const points = sessionPoints(sessions, pitches.filter((p) => p.athleteId === athleteId));
  const scoredPts = points.filter((p) => p.scored > 0);
  const { earlier, recent } = windows(scoredPts);
  const enough = scoredPts.length >= MIN_BULLPENS_FOR_TREND;

  const fbPts = points.filter((p) => p.fbScored > 0);
  const fbw = windows(fbPts);

  // Velocity: only bullpens at the effort of the most recent radar bullpen.
  const radar = points.filter((p) => p.fbMph.length > 0);
  const veloEffort = radar.length ? radar[radar.length - 1].effort : '';
  const sameEffort = radar.filter((p) => p.effort === veloEffort);
  const vw = windows(sameEffort);
  const recentMph = vw.recent.flatMap((p) => p.fbMph);
  const velo = withDays(topChange(recentMph, vw.earlier.flatMap((p) => p.fbMph), sameEffort.length >= MIN_BULLPENS_FOR_TREND), vw);

  const arms = armPoints(checkins.filter((c) => c.athleteId === athleteId));
  const scaled = arms.filter((a) => a.scale !== null);
  const aw = windows(scaled);
  const arm = meanChange(aw.recent.map((a) => a.scale!), aw.earlier.map((a) => a.scale!), scaled.length >= MIN_BULLPENS_FOR_TREND, 0.5);

  return {
    athleteId,
    bullpens: scoredPts.length,
    points,
    zone: withDays(proportionChange(sum(recent, 'zone'), sum(recent, 'scored'), sum(earlier, 'zone'), sum(earlier, 'scored'), enough), { recent, earlier }),
    target: withDays(proportionChange(sum(recent, 'targets'), sum(recent, 'scored'), sum(earlier, 'targets'), sum(earlier, 'scored'), enough), { recent, earlier }),
    fbZone: withDays(proportionChange(sum(fbw.recent, 'fbZone'), sum(fbw.recent, 'fbScored'), sum(fbw.earlier, 'fbZone'), sum(fbw.earlier, 'fbScored'), fbPts.length >= MIN_BULLPENS_FOR_TREND), fbw),
    velo,
    veloAvg: recentMph.length ? r1(meanSd(recentMph).mean) : null,
    topCheck: topInfo(recentMph),
    veloEffort,
    veloPoints: sameEffort.map((p) => ({ date: p.date, mean: r1(meanSd(p.fbMph).mean), high: Math.max(...p.fbMph), n: p.fbMph.length })),
    topMph: recentMph.length ? Math.max(...recentMph) : null,
    arm,
    armPoints: arms,
    painReports: arms.filter((a) => a.pain).length,
  };
}

// ---------------------------------------------------------------------------
// Groups: whole staff, by team level, by grade.

export type GroupKey = 'all' | 'Varsity' | 'JV' | 'Freshman' | 'g9' | 'g10' | 'g11' | 'g12';

export const GROUPS: Array<[GroupKey, string]> = [
  ['all', 'Whole staff'],
  ['Varsity', 'Varsity'],
  ['JV', 'JV'],
  ['Freshman', 'Freshman team'],
  ['g12', 'Seniors'],
  ['g11', 'Juniors'],
  ['g10', 'Sophomores'],
  ['g9', 'Freshmen (9th grade)'],
];

export function inGroup(a: Athlete, key: GroupKey, now: Date = new Date()): boolean {
  if (key === 'all') return true;
  if (key.startsWith('g')) return gradeFromGradYear(a.gradYear, now) === Number(key.slice(1));
  return a.level === key;
}

export interface GroupSummary {
  key: GroupKey;
  label: string;
  pitchers: number;
  withBullpens: number;
  bullpens: number;
  scored: number;
  zonePct: number | null;
  targetPct: number | null;
  fbScored: number;
  fbZonePct: number | null;
  /** Mean of each pitcher's own recent top fastball, so one pitcher with many pitches does not dominate. */
  fbMph: number | null;
  fbMphPitchers: number;
  improving: number;
  steady: number;
  dropping: number;
  tooEarly: number;
}

export function groupSummary(key: GroupKey, label: string, athletes: readonly Athlete[], progress: ReadonlyMap<string, PitcherProgress>, now: Date = new Date()): GroupSummary {
  const members = athletes.filter((a) => inGroup(a, key, now));
  let bullpens = 0, scored = 0, zone = 0, targets = 0, fbScored = 0, fbZone = 0, withBullpens = 0;
  let improving = 0, steady = 0, dropping = 0, tooEarly = 0;
  const velos: number[] = [];
  for (const a of members) {
    const p = progress.get(a.id);
    if (!p || p.bullpens === 0) continue;
    withBullpens += 1;
    bullpens += p.bullpens;
    for (const pt of p.points) {
      scored += pt.scored; zone += pt.zone; targets += pt.targets; fbScored += pt.fbScored; fbZone += pt.fbZone;
    }
    if (p.velo.recent !== null) velos.push(p.velo.recent);
    const d = p.target.direction; // Target % leads (coach's choice, Dec 19)
    if (d === 'up') improving += 1;
    else if (d === 'down') dropping += 1;
    else if (d === 'flat') steady += 1;
    else tooEarly += 1;
  }
  return {
    key, label, pitchers: members.length, withBullpens, bullpens, scored,
    zonePct: scored ? pp(zone / scored) : null,
    targetPct: scored ? pp(targets / scored) : null,
    fbScored,
    fbZonePct: fbScored ? pp(fbZone / fbScored) : null,
    fbMph: velos.length ? r1(velos.reduce((x, y) => x + y, 0) / velos.length) : null,
    fbMphPitchers: velos.length,
    improving, steady, dropping, tooEarly,
  };
}

/** Pooled zone % for a group, by week (Monday start), for the staff trend line. */
export function weeklyZone(athletes: readonly Athlete[], progress: ReadonlyMap<string, PitcherProgress>): Array<{ week: string; zonePct: number; targetPct: number; scored: number; pitchers: number }> {
  const weeks = new Map<string, { zone: number; targets: number; scored: number; ids: Set<string> }>();
  for (const a of athletes) {
    for (const pt of progress.get(a.id)?.points ?? []) {
      if (!pt.scored) continue;
      const w = weekOf(pt.date);
      const e = weeks.get(w) ?? { zone: 0, targets: 0, scored: 0, ids: new Set<string>() };
      e.zone += pt.zone; e.targets += pt.targets; e.scored += pt.scored; e.ids.add(a.id);
      weeks.set(w, e);
    }
  }
  return [...weeks.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([week, e]) => ({ week, zonePct: pp(e.zone / e.scored), targetPct: pp(e.targets / e.scored), scored: e.scored, pitchers: e.ids.size }));
}

export function weekOf(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Rankings. Accuracy and velocity only. The arm number never appears here.

export type RankMetric = 'zone' | 'target' | 'fbZone' | 'velo';

export const RANK_METRICS: Array<[RankMetric, string]> = [
  ['target', 'Target %'],
  ['zone', 'Zone %'],
  ['fbZone', 'Fastball zone %'],
  ['velo', 'Top fastball'],
];

export const MIN_RECENT_PITCHES = 20; // below a full bullpen of calls, a row is labelled small sample
export const MIN_RADAR = 5; // below this many readings, velocity is labelled small sample

export interface RankRow {
  athleteId: string;
  value: number; // recent value, or the change for improved/dropping lists
  n: number; // denominator behind it
  change: Change;
  small?: boolean; // fewer than a full bullpen of calls, or fewer than 5 radar readings
}

function changeFor(p: PitcherProgress, m: RankMetric): Change {
  return m === 'zone' ? p.zone : m === 'target' ? p.target : m === 'fbZone' ? p.fbZone : p.velo;
}

/** Best right now: recent window value, highest first. Needs a full bullpen's worth of pitches. */
export function rankBest(ids: readonly string[], progress: ReadonlyMap<string, PitcherProgress>, m: RankMetric): RankRow[] {
  return ids
    .map((id) => progress.get(id))
    .filter((p): p is PitcherProgress => !!p)
    .map((p) => ({ p, c: changeFor(p, m) }))
    .filter(({ c }) => c.recent !== null && c.recentN > 0)
    .map(({ p, c }) => ({ athleteId: p.athleteId, value: c.recent!, n: c.recentN, change: c, small: c.recentN < (m === 'velo' ? MIN_RADAR : MIN_RECENT_PITCHES) }))
    .sort((a, b) => b.value - a.value);
}

/** Most improved (or biggest drop): change against his own earlier bullpens. Needs 3 bullpens. */
export function rankChange(ids: readonly string[], progress: ReadonlyMap<string, PitcherProgress>, m: RankMetric, which: 'improved' | 'dropping'): RankRow[] {
  const rows = ids
    .map((id) => progress.get(id))
    .filter((p): p is PitcherProgress => !!p)
    .map((p) => ({ athleteId: p.athleteId, change: changeFor(p, m) }))
    .filter(({ change }) => change.diff !== null && (which === 'improved' ? change.diff > 0 : change.diff < 0))
    .map(({ athleteId, change }) => ({ athleteId, value: change.diff!, n: change.recentN, change }));
  return rows.sort((a, b) => (which === 'improved' ? b.value - a.value : a.value - b.value));
}

// ---------------------------------------------------------------------------
// Overall (coach's rule, Dec 19): velocity leads, Target % breaks near-ties. No weights, no score.
// Pitchers are sorted by top fastball. A velocity group starts with the fastest remaining pitcher
// and takes everyone within TOP_GAP mph of him. Inside a group, higher Target % goes first.
// Other pitches are not part of this yet.

/**
 * The coach's own velocity standards (top fastball, mph, at game effort). Typed by the coach; the app
 * supplies no numbers. Blank means not set, and Best overall falls back to 2 mph groups.
 */
export interface VeloStandards {
  starter: number | null; // good enough to start on varsity
  varsity: number | null; // good enough to compete on varsity
}

export const NO_STANDARDS: VeloStandards = { starter: null, varsity: null };
const STANDARDS_KEY = 'velo-standards';

export function readStandards(): VeloStandards {
  try {
    const v = JSON.parse(localStorage.getItem(STANDARDS_KEY) ?? 'null');
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : null);
    return v ? { starter: num(v.starter), varsity: num(v.varsity) } : NO_STANDARDS;
  } catch {
    return NO_STANDARDS;
  }
}

export function saveStandards(s: VeloStandards): void {
  localStorage.setItem(STANDARDS_KEY, JSON.stringify(s));
  window.dispatchEvent(new Event('velo-standards'));
}

export function hasStandards(s: VeloStandards): boolean {
  return s.starter !== null || s.varsity !== null;
}

/** Tier from the coach's standards: 1 starter, 2 varsity, 3 below both. */
export function standardTier(top: number, s: VeloStandards): { tier: number; label: string } {
  if (s.starter !== null && top >= s.starter) return { tier: 1, label: 'Varsity starter velo' };
  if (s.varsity !== null && top >= s.varsity) return { tier: 2, label: 'Varsity velo' };
  return { tier: 3, label: 'Building velo' };
}

export interface OverallRow {
  athleteId: string;
  label: string; // the group's name shown on screen
  group: number; // velocity group, 1 is the fastest; 0 means no radar readings yet (listed last)
  velo: number | null;
  veloN: number;
  veloEffort: string;
  target: number | null; // null when no pitch has a call yet
  targetN: number;
  targetHits: number;
  zone: number | null; // shown second, not used in the order
  small: boolean; // under a full bullpen of calls or under 5 radar readings
}

/** Places 1..n, highest value first; tied values share the mean of their places. */
export function places(values: ReadonlyMap<string, number>): Map<string, number> {
  const sorted = [...values.entries()].sort((a, b) => b[1] - a[1]);
  const out = new Map<string, number>();
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1][1] === sorted[i][1]) j++;
    const place = (i + 1 + (j + 1)) / 2;
    for (let k = i; k <= j; k++) out.set(sorted[k][0], place);
    i = j + 1;
  }
  return out;
}

/** Every pitcher with any charted pitch. Small samples are labelled, never dropped. */
export function rankOverall(ids: readonly string[], progress: ReadonlyMap<string, PitcherProgress>, standards: VeloStandards = NO_STANDARDS): OverallRow[] {
  const velo = new Map(rankBest(ids, progress, 'velo').map((r) => [r.athleteId, r]));
  const target = new Map(rankBest(ids, progress, 'target').map((r) => [r.athleteId, r]));
  const any = ids.filter((id) => velo.has(id) || target.has(id));
  const byVelo = any.filter((id) => velo.has(id)).sort((a, b) => velo.get(b)!.value - velo.get(a)!.value);
  const groupOf = new Map<string, number>();
  const labelOf = new Map<string, string>();
  if (hasStandards(standards)) {
    for (const id of byVelo) {
      const t = standardTier(velo.get(id)!.value, standards);
      groupOf.set(id, t.tier);
      labelOf.set(id, t.label);
    }
  } else {
    let group = 0;
    let leader = Infinity;
    for (const id of byVelo) {
      const v = velo.get(id)!.value;
      if (leader - v > TOP_GAP) { group += 1; leader = v; }
      groupOf.set(id, group);
      labelOf.set(id, `Velo group ${group}`);
    }
  }
  const rows: OverallRow[] = any.map((id) => {
    const v = velo.get(id);
    const t = target.get(id);
    return {
      athleteId: id, group: groupOf.get(id) ?? 0, label: labelOf.get(id) ?? 'No radar yet', velo: v?.value ?? null, veloN: v?.n ?? 0, veloEffort: progress.get(id)!.veloEffort,
      target: t?.value ?? null, targetN: t?.n ?? 0, targetHits: t ? Math.round((t.value / 100) * t.n) : 0, zone: progress.get(id)!.zone.recent,
      small: !!(v?.small || t?.small || !v || !t),
    };
  });
  const g = (r: OverallRow) => (r.group === 0 ? Infinity : r.group);
  return rows.sort((a, b) => g(a) - g(b) || (b.target ?? -1) - (a.target ?? -1) || (b.velo ?? 0) - (a.velo ?? 0));
}
