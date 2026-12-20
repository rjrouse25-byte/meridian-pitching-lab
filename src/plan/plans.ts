// The daily arm plans players see. Fixed, coach-approved content: the page only picks among these,
// it never builds a workout on the spot. Source: "Meridian arm care routine (draft for trainer review)".
// Sets, reps and band colors stay blank until the athletic trainer and strength coach set them.

/** 'draft' until RJ, the athletic trainer and the strength coach sign off. While draft, the page says so on every screen. */
export const PLAN_STATUS: 'draft' | 'approved' = 'draft';

export type Feel = 'good' | 'tired' | 'sore' | 'pain';
export type DayKind = 'throw' | 'lift' | 'off';

export const FEELS: Array<{ id: Feel; label: string; hint: string }> = [
  { id: 'good', label: 'Good', hint: 'Normal, ready to go' },
  { id: 'tired', label: 'Tired or tight', hint: 'Heavy, stiff or not fresh' },
  { id: 'sore', label: 'Sore', hint: 'Achy, but not sharp' },
  { id: 'pain', label: 'Pain', hint: 'Sharp, hurts to throw, or something feels wrong' },
];

export const DAYS: Array<{ id: DayKind; label: string; hint: string }> = [
  { id: 'throw', label: 'Throwing day', hint: 'Practice or throwing on your own' },
  { id: 'lift', label: 'Lifting day', hint: 'Strength work, no throwing' },
  { id: 'off', label: 'Off day', hint: 'No practice, no lifting' },
];

export interface Exercise { id: string; name: string; how: string; dose?: string; band?: boolean; /** A throwing drill: only on a Good day. */ drill?: boolean }

export const EX: Record<string, Exercise> = {
  openBooks: { id: 'openBooks', name: 'Open books', how: 'Lie on your side, knees bent, and rotate your top arm open. Both sides.' },
  hip9090: { id: 'hip9090', name: '90/90 hip switches', how: 'Sit with both knees bent at 90 degrees and rotate side to side. Both sides.' },
  shoulderStretch: { id: 'shoulderStretch', name: 'Back-of-shoulder stretch', how: 'Cross-body stretch on your throwing arm. Gentle, no pain.' },
  balanceReach: { id: 'balanceReach', name: 'Single-leg balance reach', how: 'Stand on one leg and reach out with the other foot. Both legs.' },
  bandEr: { id: 'bandEr', name: 'Band external rotation', how: 'Arm at your side, then arm out at 90 degrees.', band: true },
  bandRowYT: { id: 'bandRowYT', name: 'Band rows, Y and T raises', how: 'Squeeze your shoulder blades back and down.', band: true },
  pushUpPlus: { id: 'pushUpPlus', name: 'Push-up plus or wall slides', how: 'Push all the way through at the top.' },
  rocker: { id: 'rocker', name: 'Rocker throws', how: 'Feet apart facing your partner, rock your weight back and forward, then throw. Regular baseball, catch-play effort.', drill: true },
  walkingWindup: { id: 'walkingWindup', name: 'Walking windups', how: 'Take a few walking steps into your delivery and throw. Regular baseball, catch-play effort.', drill: true },
  catchPlay: { id: 'catchPlay', name: 'Catch play', how: 'Start short and build out to today\u2019s planned distance. Only as far as you can throw without strain.' },
  lightEr: { id: 'lightEr', name: 'Light band external rotation', how: 'Easy, just to cool down.', band: true },
  stretchAgain: { id: 'stretchAgain', name: 'Back-of-shoulder stretch and open books', how: 'Same as the warm-up.' },
  sideLyingEr: { id: 'sideLyingEr', name: 'Side-lying external rotation', how: 'Light dumbbell, elbow tucked at your side.' },
  proneYT: { id: 'proneYT', name: 'Prone Y and T raises', how: 'Face down, light dumbbells.' },
  forearmGrip: { id: 'forearmGrip', name: 'Forearm and grip work', how: 'As set by the strength coach.' },
  lowerCore: { id: 'lowerCore', name: 'Lower body and core', how: 'Your normal lifting plan.' },
};

const mobility = [EX.openBooks, EX.hip9090, EX.shoulderStretch, EX.balanceReach];
const armWarmup = [...mobility, EX.bandEr, EX.bandRowYT, EX.pushUpPlus];
const afterThrowing = [EX.lightEr, EX.stretchAgain];

export interface Block { title: string; note?: string; items: Exercise[] }
export interface Plan {
  headline: string;
  /** Short lines shown above the workout, most important first. */
  say: string[];
  blocks: Block[];
  /** Pain: no exercises at all, only stop and tell. */
  stop?: boolean;
}

const tellCoach = 'Tell your coach how your arm feels at the start of practice.';
const soreTwice = 'If you were sore last session too, see the athletic trainer before you throw again.';

export const PAIN_PLAN: Plan = {
  headline: 'Stop. No throwing and no arm exercises today.',
  stop: true,
  say: [
    'Tell your coach and the athletic trainer today.',
    'You go back to throwing only after the athletic trainer clears you.',
    'Telling us about pain never costs you your spot or your playing time.',
  ],
  blocks: [],
};

export const PLANS_BY_FEEL: Record<Exclude<Feel, 'pain'>, Record<DayKind, Plan>> = {
  good: {
    throw: {
      headline: 'Full arm care, then throw your planned work.',
      say: [],
      blocks: [
        { title: 'Before throwing', note: 'About 15 minutes.', items: [...armWarmup, EX.catchPlay, EX.rocker, EX.walkingWindup] },
        { title: 'Throwing', note: 'Throw what your coach planned for today. If anything starts to hurt, stop and tell your coach.', items: [] },
        { title: 'After throwing', note: 'About 5 minutes. Ice only if you want it.', items: afterThrowing },
      ],
    },
    lift: {
      headline: 'Arm care warm-up, then lift.',
      say: ['This warm-up counts as one of your three arm care days this week.'],
      blocks: [
        { title: 'Before lifting', note: 'About 10 minutes.', items: armWarmup },
        { title: 'Lift', items: [EX.sideLyingEr, EX.proneYT, EX.forearmGrip, EX.lowerCore] },
      ],
    },
    off: {
      headline: 'Rest day. Nothing required.',
      say: ['If you want to move, the four mobility exercises are fine.'],
      blocks: [{ title: 'Optional', items: mobility }],
    },
  },
  tired: {
    throw: {
      headline: 'Catch play only today.',
      say: ['No bullpen and no hard throws unless your coach says otherwise.', tellCoach],
      blocks: [
        { title: 'Before throwing', note: 'Use your lightest band today.', items: [...armWarmup, EX.catchPlay] },
        { title: 'After throwing', note: 'Ice only if you want it.', items: afterThrowing },
      ],
    },
    lift: {
      headline: 'Light arm care, then lower body and core.',
      say: ['Skip the dumbbell shoulder work today.'],
      blocks: [
        { title: 'Before lifting', note: 'Use your lightest band today.', items: armWarmup },
        { title: 'Lift', items: [EX.lowerCore] },
      ],
    },
    off: {
      headline: 'Rest day. Let your arm recover.',
      say: ['If you want to move, the four mobility exercises are fine.', 'Check in again before your next practice.'],
      blocks: [{ title: 'Optional', items: mobility }],
    },
  },
  sore: {
    throw: {
      headline: 'No hard throwing today.',
      say: ['Tell your coach before practice. Your coach decides whether you play light catch.', soreTwice],
      blocks: [{ title: 'Arm care', note: 'Mobility only. No bands.', items: mobility }],
    },
    lift: {
      headline: 'Mobility, then lower body and core only.',
      say: ['Nothing that loads your throwing arm today.', soreTwice],
      blocks: [
        { title: 'Before lifting', note: 'Mobility only. No bands.', items: mobility },
        { title: 'Lift', items: [EX.lowerCore] },
      ],
    },
    off: {
      headline: 'Rest day. Mobility only.',
      say: ['Tell your coach at your next practice.', soreTwice],
      blocks: [{ title: 'Arm care', note: 'No bands.', items: mobility }],
    },
  },
};

/** Pain overrides the day: there is no workout to pick. */
export function planFor(feel: Feel, day: DayKind | null): Plan | null {
  if (feel === 'pain') return PAIN_PLAN;
  if (!day) return null;
  return PLANS_BY_FEEL[feel][day];
}

/** Same places as the coach's check-in. */
export const AREAS = ['Shoulder', 'Elbow', 'Forearm', 'Biceps', 'Back', 'Other'];

/**
 * Which arm care version a 0 to 10 check-in gets. DRAFT thresholds for the athletic trainer to approve:
 * 0 to 2 the full routine, 3 to 4 the light version, 5 or more mobility only. Pain or a restriction: stop.
 * This only picks among the fixed plans above. It is never a clearance to throw.
 */
export function feelFromCheckIn(scale: number | null, flag: '' | 'pain' | 'restriction'): Feel {
  if (flag) return 'pain';
  if (scale === null) return 'good';
  if (scale <= 2) return 'good';
  if (scale <= 4) return 'tired';
  return 'sore';
}
