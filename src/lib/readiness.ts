// Game readiness: how far each pitcher has built toward a full game, and the next steps to get there.
// Plain, deterministic rules. No score: every number shown is either counted from his own records or a rule below.
//
// Sources (checked Dec 19, 2026):
// - IDHSAA 2027 baseball: game limits are 88 varsity / 70 sub-varsity through April 1, then 110 / 85.
// - The preseason ramp doc (Dec 19, 2026): a calendar ceiling for one outing, so nobody is rushed in January.
// The step sizes and days between outings are coaching practice, not tested values. They are written here so they
// can be changed in one place.

import type { CheckIn, Concern, IntakeRecord, OtherThrows, PitchRecord, PitchSession } from '../types';
import { intakeHold, stopsToday } from './bullpen';

export type GameTeam = 'Varsity' | 'Sub-varsity';

/** IDHSAA 2027: most pitches allowed in a game day, by level and date. */
export function legalMax(team: GameTeam, date: string): number {
  const md = date.slice(5);
  const early = md <= '04-01' || md >= '12-01'; // no games before Feb 26 anyway; the early limit is the safer one
  if (team === 'Varsity') return early ? 88 : 110;
  return early ? 70 : 85;
}

/** Full game length: the season limit for his level, which is what "all 7 if he had to" can legally be. */
export function fullLength(team: GameTeam): number {
  return team === 'Varsity' ? 110 : 85;
}

/**
 * Most pitches in one outing for a pitcher on schedule, by calendar week (the Group A row of the ramp doc).
 * After the opener the calendar no longer caps; the step size and the legal limit do.
 */
const CALENDAR: Array<[string, number]> = [
  ['2026-12-01', 20],
  ['2027-01-11', 25],
  ['2027-01-18', 30],
  ['2027-01-25', 25], // two shorter bullpens that week
  ['2027-02-01', 25], // lighter week
  ['2027-02-08', 30],
  ['2027-02-15', 35],
  ['2027-02-22', 40], // practice starts Thu Feb 26: bullpen, then first live hitters
  ['2027-03-01', 45], // live and simulated games
  ['2027-03-08', 55], // opening week
  ['2027-03-15', 999],
];

export function calendarCap(date: string): number {
  let cap = 20;
  for (const [from, n] of CALENDAR) if (date >= from) cap = n;
  return cap;
}

/** Next outing size after building to `built`: short steps while short, bigger once past 35. */
export function stepUp(built: number): number {
  if (built < 20) return 20;
  if (built < 35) return built + 5;
  return built + 10;
}

/** Days off between outings, by the size of the last one. Stricter than the IDHSAA rest chart on purpose. */
export function daysBetween(pitches: number): number {
  if (pitches >= 50) return 4;
  if (pitches >= 30) return 3;
  return 2;
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n, 12)).toISOString().slice(0, 10);
}

function daysFrom(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export interface ReadinessInput {
  today: string;
  team: GameTeam;
  sessions: PitchSession[];
  pitches: PitchRecord[];
  other: OtherThrows[];
  checkins: CheckIn[];
  concerns: Concern[];
  intakes: IntakeRecord[];
}

export type ReadinessState = 'stopped' | 'catch-play' | 'building' | 'holding' | 'full';

export interface Milestone { date: string; pitches: number }

export interface DayPlan { date: string; kind: 'outing' | 'recovery' | 'catch' | 'light' | 'off' | 'stop'; text: string }

export interface Readiness {
  state: ReadinessState;
  headline: string;
  reasons: string[];
  built: number; // most pitches in one day in the last 14 days (measured or entered)
  builtDate: string | null;
  target: number; // full game length for his level
  legalToday: number;
  throwingDays7: number; // days with any recorded throw in the last 7
  lastOuting: string | null;
  next: Milestone | null;
  roadmap: Milestone[]; // each new outing size, at its earliest date if every step goes well
  fullBy: string | null;
  week: DayPlan[];
}

/** Pitches thrown in each day's outing: charted bullpen pitches plus outings logged by hand. Stopped cards don't count toward the build. */
export function outingsByDay(sessions: PitchSession[], pitches: PitchRecord[], other: OtherThrows[]): Map<string, number> {
  const stopped = new Set(sessions.filter((s) => s.stopped).map((s) => s.id));
  const stoppedDays = new Set(sessions.filter((s) => s.stopped).map((s) => s.date));
  const byDay = new Map<string, number>();
  for (const p of pitches) {
    if (stopped.has(p.sessionId)) continue;
    byDay.set(p.date, (byDay.get(p.date) ?? 0) + 1);
  }
  for (const o of other) {
    if (o.kind !== 'outing') continue;
    byDay.set(o.date, (byDay.get(o.date) ?? 0) + o.count);
  }
  for (const d of stoppedDays) byDay.delete(d);
  return byDay;
}

/** The pitcher's usual arm number: the median of his earlier check-ins, once there are at least 3. */
function usualArm(checkins: CheckIn[], before: string): number | null {
  const xs = checkins.filter((c) => c.date < before && typeof c.armScale === 'number').map((c) => c.armScale as number).sort((a, b) => a - b);
  if (xs.length < 3) return null;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
}

export function readiness(input: ReadinessInput): Readiness {
  const { today, team, sessions, pitches, other, checkins, concerns, intakes } = input;
  const target = fullLength(team);
  const byDay = outingsByDay(sessions, pitches, other);
  const recent = [...byDay].filter(([d]) => d <= today && daysFrom(d, today) < 14);
  let built = 0;
  let builtDate: string | null = null;
  for (const [d, n] of recent) if (n > built || (n === built && builtDate && d > builtDate)) { built = n; builtDate = d; }
  const allDays = [...byDay.keys()].filter((d) => d <= today).sort();
  const lastOuting = allDays.length ? allDays[allDays.length - 1] : null;

  const throwDays = new Set<string>();
  for (const d of byDay.keys()) throwDays.add(d);
  for (const o of other) throwDays.add(o.date);
  const throwingDays7 = [...throwDays].filter((d) => d <= today && daysFrom(d, today) < 7).length;

  const base = { built, builtDate, target, legalToday: legalMax(team, today), throwingDays7, lastOuting };

  // Pain, a restriction or an open concern stops the build. Nothing here lowers a number instead.
  const blocking = concerns.some((c) => c.blocking && !c.resolvedAt);
  const painToday = checkins.some((c) => c.date === today && stopsToday(c));
  if (blocking || intakeHold(intakes) || painToday) {
    const reasons = blocking ? ['Open concern: the athletic trainer clears him through the school\'s process first.']
      : painToday ? ['Pain or a restriction at check-in today.']
        : ['The throwing-history questionnaire has a hold. Review it in History.'];
    const week: DayPlan[] = Array.from({ length: 7 }, (_, i) => ({ date: addDays(today, i), kind: 'stop', text: 'No throwing until the athletic trainer clears him' }));
    return { ...base, state: 'stopped', headline: 'Stopped', reasons, next: null, roadmap: [], fullBy: null, week };
  }

  const reasons: string[] = [];
  let hold = false;
  const latest = [...checkins].filter((c) => typeof c.armScale === 'number').sort((a, b) => a.at.localeCompare(b.at)).pop();
  const usual = latest ? usualArm(checkins, latest.date) : null;
  if (latest && usual !== null && (latest.armScale as number) >= usual + 2 && daysFrom(latest.date, today) <= 3) {
    hold = true;
    reasons.push(`Arm number ${latest.armScale} on ${latest.date.slice(5)}, above his usual ${usual}. Repeat the last outing; two in a row goes to the trainer.`);
  }
  if (lastOuting && daysFrom(lastOuting, today) > 7) {
    hold = true;
    reasons.push(`No outing for ${daysFrom(lastOuting, today)} days. Repeat, don't make up the missed time.`);
  }

  // No mound work in two weeks: catch play first.
  if (built === 0) {
    const ready = throwingDays7 >= 3;
    const first = ready ? addDays(today, 1) : addDays(today, 14);
    reasons.push(ready
      ? `${throwingDays7} throwing days this week. Ready for a first 20-pitch outing.`
      : 'Catch play 3 or more days a week for about two weeks before his first 20-pitch outing. Home throwing counts once it is recorded.');
    const road = roadmap(first, 0, team, target);
    return { ...base, state: 'catch-play', headline: 'Catch play first', reasons, next: road[0] ?? null, roadmap: road, fullBy: road.length ? road[road.length - 1].date : null, week: weekPlan(today, road[0]?.date ?? null, null, road[0]?.pitches ?? null) };
  }

  if (throwingDays7 < 3) {
    hold = true;
    reasons.push(`${throwingDays7} recorded throwing day${throwingDays7 === 1 ? '' : 's'} in the last 7. Steps up need 3 or more.`);
  }

  if (built >= target) {
    return { ...base, state: 'full', headline: 'Built to full game length', reasons, next: null, roadmap: [], fullBy: builtDate, week: weekPlan(today, null, lastOuting) };
  }

  const lastSize = lastOuting ? byDay.get(lastOuting) ?? built : built;
  const earliest = lastOuting ? addDays(lastOuting, daysBetween(lastSize) + 1) : addDays(today, 1);
  const nextDate = earliest > today ? earliest : today;
  const capNow = Math.min(calendarCap(nextDate), legalMax(team, nextDate), target);
  const wanted = hold ? built : stepUp(built);
  const nextSize = Math.max(Math.min(wanted, capNow), Math.min(built, capNow));
  if (!hold && nextSize <= built) reasons.push(`The calendar holds outings to ${capNow} pitches this week.`);
  const next: Milestone = { date: nextDate, pitches: nextSize };
  const top = Math.max(nextSize, built);
  // The next outing, then only sizes above anything he has already thrown.
  const road = [next, ...roadmap(addDays(nextDate, daysBetween(nextSize) + 1), top, team, target)];
  return {
    ...base,
    state: hold ? 'holding' : 'building',
    headline: hold ? 'Holding' : 'Building',
    reasons,
    next,
    roadmap: road,
    fullBy: road.length && road[road.length - 1].pitches >= target ? road[road.length - 1].date : null,
    week: weekPlan(today, nextDate, lastOuting, nextSize),
  };
}

/** Each new outing size, from `from` with `built` pitches already done, if every step feels fine. */
export function roadmap(from: string, built: number, team: GameTeam, target: number): Milestone[] {
  const out: Milestone[] = [];
  let date = from;
  let size = built;
  for (let guard = 0; guard < 200 && size < target; guard++) {
    const cap = Math.min(calendarCap(date), legalMax(team, date), target);
    const n = Math.min(stepUp(size), cap);
    if (n > size) {
      out.push({ date, pitches: n });
      size = n;
    }
    date = addDays(date, daysBetween(Math.max(n, size)) + 1);
  }
  return out;
}

/** Seven days from today around the next outing. Every throwing day starts with the arm check-in. */
export function weekPlan(today: string, nextOuting: string | null, lastOuting: string | null, nextSize: number | null = null): DayPlan[] {
  const days: DayPlan[] = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(today, i);
    const dow = new Date(date + 'T12:00:00Z').getUTCDay();
    const afterOuting = (lastOuting && addDays(lastOuting, 1) === date) || (nextOuting && addDays(nextOuting, 1) === date);
    if (nextOuting === date) days.push({ date, kind: 'outing', text: nextSize ? `Outing: ${nextSize} pitches after the arm check-in` : 'Outing' });
    else if (afterOuting) days.push({ date, kind: 'recovery', text: 'Recovery: light catch play 10 to 15 minutes, arm care' });
    else if (nextOuting && addDays(date, 1) === nextOuting) days.push({ date, kind: 'light', text: 'Light catch play, short distance' });
    else if (dow === 0) days.push({ date, kind: 'off', text: 'Off' });
    else days.push({ date, kind: 'catch', text: 'Catch play out to 90 to 120 ft on a line' });
  }
  return days;
}
