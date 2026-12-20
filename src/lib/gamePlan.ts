// What a pitcher's phone gets from Game readiness: built so far, next outing, road to full length and the next 7 days.
// Worked out on the coach's phone with the same rules as Stats > Game readiness. Numbers and day types only.
import type { LabDB } from '../db';
import type { Athlete } from '../types';
import { findSpot, normalize, type DepthChart } from './depth';
import { readiness, type DayPlan, type GameTeam, type Milestone, type ReadinessState } from './readiness';

export interface GamePlan {
  made: string;
  state: ReadinessState;
  built: number;
  target: number;
  next: Milestone | null;
  fullBy: string | null;
  road: Milestone[];
  week: Array<{ date: string; kind: DayPlan['kind'] }>;
}

export function teamOf(a: Athlete, depth: DepthChart | undefined): GameTeam {
  const spot = depth ? findSpot(normalize(depth), a.id) : null;
  if (spot) return spot.team === 'Varsity' ? 'Varsity' : 'Sub-varsity';
  return a.level === 'Varsity' ? 'Varsity' : 'Sub-varsity';
}

export async function gamePlanFor(db: LabDB, a: Athlete, today: string, depth?: DepthChart): Promise<GamePlan> {
  const [sessions, pitches, other, checkins, concerns, intakes] = await Promise.all([
    db.sessions.where('athleteId').equals(a.id).toArray(),
    db.pitches.where('athleteId').equals(a.id).toArray(),
    db.otherThrows.where('athleteId').equals(a.id).toArray(),
    db.checkins.where('athleteId').equals(a.id).toArray(),
    db.concerns.where('athleteId').equals(a.id).toArray(),
    db.intakes.where('athleteId').equals(a.id).toArray(),
  ]);
  const r = readiness({ today, team: teamOf(a, depth), sessions, pitches, other, checkins, concerns, intakes });
  return { made: today, state: r.state, built: r.built, target: r.target, next: r.next, fullBy: r.fullBy, road: r.roadmap, week: r.week.map((d) => ({ date: d.date, kind: d.kind })) };
}
