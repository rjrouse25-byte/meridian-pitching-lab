// Bullpen to bullpen: what each day between two bullpens is for. Plain date rules, no AI.
// The plans themselves are the fixed, draft routine in plans.ts; this only decides which one each day gets.
import { EX, PLANS_BY_FEEL, PAIN_PLAN, mobility, armWarmup, armStrength, type Feel, type Plan } from './plans';

export type Role = 'bullpen' | 'recover' | 'strength' | 'prep' | 'off';

/** Offseason bullpen days: Wednesday and Saturday practices. */
export const PRACTICE_DAYS = [3, 6];

export const ROLE_LABEL: Record<Role, string> = {
  bullpen: 'Bullpen',
  recover: 'Recovery',
  strength: 'Strength',
  prep: 'Get ready',
  off: 'Off',
};

const dt = (d: string) => new Date(`${d}T12:00:00Z`);
export function addDays(d: string, n: number): string {
  const x = dt(d);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
const weekday = (d: string) => dt(d).getUTCDay();
const gap = (a: string, b: string) => Math.round((dt(b).getTime() - dt(a).getTime()) / 86400000);

export function nextBullpen(today: string, practice = PRACTICE_DAYS): string {
  for (let i = 0; i < 8; i++) if (practice.includes(weekday(addDays(today, i)))) return addDays(today, i);
  return today;
}
function previousBullpen(today: string, practice = PRACTICE_DAYS): string {
  for (let i = 1; i < 9; i++) if (practice.includes(weekday(addDays(today, -i)))) return addDays(today, -i);
  return addDays(today, -1);
}

export interface PlanDay { date: string; role: Role; /** From the coach's game readiness plan: what to throw that day. */ throwing?: string }

/**
 * Every day from today through his next bullpen. The day after a bullpen is recovery, the day before the next one
 * is getting ready, any days between are strength. His own last bullpen counts when it is recent; otherwise the last practice day.
 */
export function schedule(today: string, lastBullpen: string | null, practice = PRACTICE_DAYS): PlanDay[] {
  const next = nextBullpen(today, practice);
  const prevPractice = previousBullpen(today, practice);
  const prev = lastBullpen && lastBullpen < today && gap(lastBullpen, today) <= 4 && lastBullpen > prevPractice ? lastBullpen : prevPractice;
  const out: PlanDay[] = [];
  for (let d = today; d <= next; d = addDays(d, 1)) {
    let role: Role;
    if (d === next) role = 'bullpen';
    else if (d === addDays(prev, 1)) role = 'recover';
    else if (d === addDays(next, -1)) role = 'prep';
    else role = 'strength';
    out.push({ date: d, role });
  }
  return out;
}

const soreTwice = 'If you were sore last session too, see the athletic trainer before you throw again.';
const easyCatch = { ...EX.catchPlay, id: 'easyCatch', name: 'Easy catch play', how: 'Short and relaxed. Only as far as you can throw without strain.' };

const RECOVER: Record<Exclude<Feel, 'pain'>, Plan> = {
  good: {
    headline: 'Recovery day. Light arm care, no hard throwing.',
    say: ['The goal is to feel fresh for your next bullpen.', 'Sleep at least 8 hours tonight.'],
    blocks: [
      { title: 'Recovery', note: 'About 10 minutes. Lightest band, easy pace.', items: [EX.dynamic, EX.shoulderTube, EX.lightEr, ...mobility] },
      { title: 'Arm strength, light', note: 'One easy set of each with your lightest weight. This gets blood to the arm; it should not feel hard.', items: armStrength.map((x) => ({ ...x, dose: '1 x 10' })) },
    ],
  },
  tired: {
    headline: 'Recovery day. Easy on the arm.',
    say: ['Use your lightest band. Tell your coach if it still feels tired at your next practice.'],
    blocks: [{ title: 'Recovery', note: 'Lightest band.', items: [EX.lightEr, ...mobility] }],
  },
  sore: {
    headline: 'Recovery day. Mobility only.',
    say: ['No bands and no throwing today.', soreTwice],
    blocks: [{ title: 'Recovery', note: 'No bands.', items: mobility }],
  },
};

const PREP: Record<Exclude<Feel, 'pain'>, Plan> = {
  good: {
    headline: 'Get ready for your bullpen.',
    say: ['Full arm care, then easy catch play. Nothing hard today.'],
    blocks: [
      { title: 'Warm-up', note: 'About 20 minutes. Same order as bullpen day.', items: [...armWarmup, EX.shoulderTube] },
      { title: 'Easy throwing', note: 'Nothing hard today. Regular baseball only.', items: [easyCatch, EX.rocker, EX.walkingWindup] },
    ],
  },
  tired: {
    headline: 'Get ready, easy.',
    say: ['Use your lightest band. Tell your coach how your arm feels before your bullpen.'],
    blocks: [{ title: 'Arm care', note: 'Lightest band.', items: [...armWarmup, easyCatch] }],
  },
  sore: {
    headline: 'Mobility only. No throwing today.',
    say: ['Tell your coach before your bullpen. Your coach decides whether you throw it.', soreTwice],
    blocks: [{ title: 'Arm care', note: 'No bands.', items: mobility }],
  },
};

export function planForRole(feel: Feel, role: Role): Plan {
  if (feel === 'pain') return PAIN_PLAN;
  if (role === 'bullpen') return PLANS_BY_FEEL[feel].throw;
  if (role === 'strength') return PLANS_BY_FEEL[feel].lift;
  if (role === 'recover') return RECOVER[feel];
  if (role === 'off') return PLANS_BY_FEEL[feel].off;
  return PREP[feel];
}

/** The coach's game readiness plan, as the player's phone receives it. */
export interface GamePlanDays {
  made: string;
  state: 'stopped' | 'catch-play' | 'building' | 'holding' | 'full';
  next: { date: string; pitches: number } | null;
  road: Array<{ date: string; pitches: number }>;
  week: Array<{ date: string; kind: 'outing' | 'recovery' | 'catch' | 'light' | 'off' | 'stop' }>;
}

const KIND_ROLE: Record<Exclude<GamePlanDays['week'][number]['kind'], 'stop'>, Role> = { outing: 'bullpen', recovery: 'recover', light: 'prep', catch: 'strength', off: 'off' };

/**
 * His own days from the coach's plan, today through his next outing (at most 7 days). Null when there is no plan
 * from the last 3 days, or the plan is stopped (then the stop plan shows instead).
 */
export function daysFromGamePlan(gp: GamePlanDays | null | undefined, today: string): PlanDay[] | null {
  if (!gp || gp.state === 'stopped' || gp.made > today || gap(gp.made, today) > 3) return null;
  const week = gp.week.filter((d) => d.date >= today);
  if (!week.length || week[0].date !== today) return null;
  const out: PlanDay[] = [];
  for (const d of week) {
    if (d.kind === 'stop') return null;
    const size = gp.road.find((m) => m.date === d.date)?.pitches ?? (gp.next?.date === d.date ? gp.next.pitches : null);
    const throwing = d.kind === 'outing' ? (size ? `Throw: ${size} pitches, after your check-in.` : 'Throw: your planned bullpen or game.')
      : d.kind === 'recovery' ? 'Throw: light catch play, 10 to 15 minutes.'
        : d.kind === 'light' ? 'Throw: light catch play, short distance.'
          : d.kind === 'catch' ? 'Throw: catch play out to 90 to 120 feet on a line.'
            : 'No throwing today.';
    out.push({ date: d.date, role: KIND_ROLE[d.kind], throwing });
    if (d.kind === 'outing') break;
  }
  return out;
}
