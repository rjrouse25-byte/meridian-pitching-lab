// The daily arm plans players see. Fixed, coach-approved content: the page only picks among these,
// it never builds a workout on the spot. Source: "Meridian arm care routine (draft for trainer review)".
// Doses: arm strength from the published Thrower's Ten (2 x 10 off-season, 1 x 10 once games start, hold 2 seconds at the top);
// warm-up and band counts are our starting point. Band colors and every dose are the athletic trainer's to change.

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
  openBooks: { id: 'openBooks', dose: '10 each side', name: 'Open books', how: 'Lie on your side, knees bent, and rotate your top arm open. Both sides.' },
  hip9090: { id: 'hip9090', dose: '10 switches', name: '90/90 hip switches', how: 'Sit with both knees bent at 90 degrees and rotate side to side. Both sides.' },
  shoulderStretch: { id: 'shoulderStretch', dose: '30 seconds, 2 times', name: 'Back-of-shoulder stretch', how: 'Cross-body stretch on your throwing arm. Gentle, no pain.' },
  balanceReach: { id: 'balanceReach', dose: '5 each leg', name: 'Single-leg balance reach', how: 'Stand on one leg and reach out with the other foot. Both legs.' },
  dynamic: { id: 'dynamic', dose: 'About 3 minutes', name: 'Moving warm-up', how: 'Light jog, skips, walking lunges with a twist, leg swings and big arm circles until you break a sweat.' },
  bandFwdExt: { id: 'bandFwdExt', dose: '10', name: 'Band forearm extensions', how: 'Band clipped behind you, step into a lunge and straighten your forearms forward overhead. Elbows stay still.', band: true },
  bandSideExt: { id: 'bandSideExt', dose: '10 each way', name: 'Band side and diagonal reaches', how: 'From a lunge, reach out to the side, then up on a diagonal, from your back hip through your fingertips.', band: true },
  bandFlies: { id: 'bandFlies', dose: '10 each way', name: 'Band forward and reverse flies', how: 'Clip at chest height. Bring your palms together with soft elbows, then turn around and pull them apart.', band: true },
  bandIrEr: { id: 'bandIrEr', dose: '10 each way', name: 'Band internal and external rotation', how: 'Clip at hip height, elbow pinned to your side. Turn the arm in, then out. Both directions.', band: true },
  bandElevated: { id: 'bandElevated', dose: '10 each way', name: 'Band rotation, arm up', how: 'Clip at shoulder height, elbow up at shoulder level. Rotate forward, then back. Elbow stays still.', band: true },
  bandThrows: { id: 'bandThrows', dose: '10 each way', name: 'Band reverse and forward throws', how: 'Clip at waist height. Slow full arm circles backward, then forward, in your own arm slot.', band: true },
  pushUpPlus: { id: 'pushUpPlus', dose: '10', name: 'Push-up plus or wall slides', how: 'Push all the way through at the top.' },
  rocker: { id: 'rocker', dose: "10 throws", name: 'Rocker throws', how: 'Feet apart facing your partner, rock your weight back and forward, then throw. Regular baseball, catch-play effort.', drill: true },
  walkingWindup: { id: 'walkingWindup', dose: "10 throws", name: 'Walking windups', how: 'Take a few walking steps into your delivery and throw. Regular baseball, catch-play effort.', drill: true },
  shoulderTube: { id: 'shoulderTube', dose: 'About 30 seconds each position', name: 'Shoulder tube (if you have one)', how: 'Short shakes with the arm in front, out to the side and overhead. Skip it if the team has none.' },
  catchPlay: { id: 'catchPlay', dose: "About 10 minutes", name: 'Catch play into long toss', how: 'Start short and easy. Move back slowly throwing on an easy arc, only as far as you can throw without strain. Then work back in throwing on a line, a little firmer each step. No max-distance throws.' },
  lightEr: { id: 'lightEr', dose: '10 each', name: 'Light band cool-down', how: 'Easy external rotation, reverse flies and reverse throws with your lightest band.', band: true },
  stretchAgain: { id: 'stretchAgain', dose: '30 seconds each', name: 'Back-of-shoulder stretch and open books', how: 'Same as the warm-up.' },
  sideLyingEr: { id: 'sideLyingEr', dose: '2 x 10', name: 'Side-lying external rotation', how: 'Light dumbbell, elbow tucked at your side.' },
  proneYT: { id: 'proneYT', dose: '2 x 10 each', name: 'Prone Y and T raises', how: 'Face down, light dumbbells.' },
  d2Diagonal: { id: 'd2Diagonal', dose: '2 x 10', name: 'Band diagonal pull-ups', how: 'Band under the opposite foot. Pull up and out across your body like drawing a sword, thumb ending up.', band: true },
  scaption: { id: 'scaption', dose: '2 x 10', name: 'Scaption raises', how: 'Light dumbbells, thumbs up, raise to shoulder height slightly in front of your body.' },
  proneRowEr: { id: 'proneRowEr', dose: '2 x 10', name: 'Prone row into rotation', how: 'Face down, row the dumbbell up, then rotate it forward until your forearm points ahead. Lower slowly.' },
  elbowCurlPress: { id: 'elbowCurlPress', dose: '2 x 10 each', name: 'Biceps curls and triceps extensions', how: 'Light dumbbells, slow on the way down.' },
  forearmGrip: { id: 'forearmGrip', dose: '2 x 10 each', name: 'Forearm work for the elbow', how: 'Light dumbbell wrist curls, then slow forearm turns palm up and palm down holding a light hammer near the head. Plus grip squeezes.' },
  // Recovery day mat flow (8 to 10 minutes) and the daily dead bug.
  rollDown: { id: 'rollDown', dose: '5 slow reps', name: 'Roll-down', how: 'Stand tall, chin to chest, roll down one bone at a time, hang, roll back up. Knees soft. Breathe out going down.' },
  deadBug: { id: 'deadBug', dose: '2 x 6 each side', name: 'Dead bug', how: 'On your back, arms up, knees over hips. Lower the opposite arm and leg slowly. Low back stays pressed flat. Breathe out as you reach.' },
  singleLegBridge: { id: 'singleLegBridge', dose: '2 x 6 each leg, 2-second hold', name: 'Single-leg bridge', how: 'One foot flat, other knee pulled in. Drive through the heel, hips level, no arching. Feel it in the glute, not the low back.' },
  sideLyingLegLift: { id: 'sideLyingLegLift', dose: '1 x 12 each leg', name: 'Side-lying leg lift', how: 'On your side in a straight line, top leg slightly behind. Lift with the heel leading, toes forward, hips stacked. No rolling back.' },
  sidePlank: { id: 'sidePlank', dose: '2 x 20 seconds each side', name: 'Side plank', how: 'Elbow under shoulder, knees down to start. Straight line head to feet.' },
  birdDog: { id: 'birdDog', dose: '1 x 6 each side, 3-second hold', name: 'Bird dog', how: 'Hands and knees. Reach the opposite arm and leg long, no twisting. Back stays flat enough to hold a ball.' },
  threadNeedle: { id: 'threadNeedle', dose: '8 each side', name: 'Thread the needle', how: 'Hands and knees. Reach one arm under your body, then open it up to the ceiling, eyes following the hand. Both sides.' },
  lowerCore: { id: 'lowerCore', dose: "Strength coach's plan", name: 'Lower body and core', how: 'Your normal lifting plan.' },
};

export const mobility = [EX.openBooks, EX.hip9090, EX.shoulderStretch, EX.balanceReach];
/** The full band series, in order, done the same way every time. */
export const bandSeries = [EX.bandFwdExt, EX.bandSideExt, EX.bandFlies, EX.bandIrEr, EX.bandElevated, EX.bandThrows];
/** Thrower's Ten style arm strength, in order. */
export const armStrength = [EX.d2Diagonal, EX.sideLyingEr, EX.proneYT, EX.scaption, EX.proneRowEr, EX.elbowCurlPress, EX.forearmGrip];
export const armWarmup = [EX.dynamic, EX.deadBug, ...mobility, ...bandSeries, EX.pushUpPlus];
/** Recovery day mat flow, in order. Arm number 5 or more skips the two that put weight through the shoulder. */
export const matFlow = [EX.rollDown, EX.deadBug, EX.singleLegBridge, EX.sideLyingLegLift, EX.sidePlank, EX.birdDog];
export const matFlowNoShoulder = matFlow.filter((x) => x.id !== 'sidePlank' && x.id !== 'birdDog');
const afterThrowing = [EX.shoulderTube, EX.lightEr, EX.stretchAgain];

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
        { title: 'Warm-up', note: 'About 20 minutes, same order every time. Light band, smooth and controlled.', items: [...armWarmup, EX.shoulderTube] },
        { title: 'Throwing warm-up', note: 'About 10 minutes. Regular baseball only.', items: [EX.catchPlay, EX.rocker, EX.walkingWindup] },
        { title: 'Throwing', note: 'Throw what your coach planned for today. If anything starts to hurt, stop and tell your coach.', items: [] },
        { title: 'After throwing', note: 'About 5 minutes. Ice only if you want it.', items: afterThrowing },
      ],
    },
    lift: {
      headline: 'Arm care warm-up, then lift.',
      say: ['This warm-up counts as one of your three arm care days this week.'],
      blocks: [
        { title: 'Before lifting', note: 'About 15 minutes. The band series builds strength on lifting days.', items: armWarmup },
        { title: 'Arm strength', note: 'Light weights, about 2 to 5 pounds. Hold 2 seconds at the top, lower slowly. 1 x 10 once games start. Stop any exercise that hurts.', items: armStrength },
        { title: 'Lift', items: [EX.lowerCore] },
      ],
    },
    off: {
      headline: 'No throwing today. Just your 10-minute daily arm care.',
      say: ['Every day, even off days: keeps the arm moving without tiring it.'],
      blocks: [{ title: 'Daily arm care', note: 'About 10 minutes. Lightest band, one easy round.', items: [EX.dynamic, EX.deadBug, ...mobility, ...bandSeries.map((x) => ({ ...x, dose: '10' }))] }],
    },
  },
  tired: {
    throw: {
      headline: 'Catch play only today.',
      say: ['No bullpen and no hard throws unless your coach says otherwise.', tellCoach],
      blocks: [
        { title: 'Before throwing', note: 'Use your lightest band today.', items: [...armWarmup, { ...EX.catchPlay, name: 'Easy catch play', how: 'Short and relaxed on an easy arc. No long toss today.' }] },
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
      headline: 'No throwing. Easy daily arm care.',
      say: ['Check in again before your next practice.'],
      blocks: [{ title: 'Daily arm care', note: 'About 8 minutes. Lightest band, slow and easy.', items: [...mobility, EX.lightEr] }],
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
