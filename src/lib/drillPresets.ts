// The coach-approved drill list (RJ, Dec 29 2026). A coach picks drills for each pitcher; nothing is assigned on its own.
// No drill here has a study showing it raises high school velocity: they are low-risk coaching tools.
// "Throws" drills use a regular baseball at catch-play effort, and every rep counts in his daily throwing total.
// Left out on purpose: towel or dry drills, separate stride drills, held separation stretches, one-arm 2 lb med ball,
// weighted and underload balls, pulldowns, run-and-guns, max crow hops, max-distance long toss and heavy plyo drills.

export interface DrillPreset {
  id: string;
  name: string;
  purpose: string;
  /** Each rep is a throw with a regular baseball and counts in his daily total. */
  throws: boolean;
  dose: string;
  how: string;
  group: 'Every plan' | 'Delivery drills' | 'Power' | 'Mobility';
  /** The moving picture shown with it, when there is one. */
  figure?: string;
  optional?: boolean;
}

export const DRILL_PRESETS: DrillPreset[] = [
  { id: 'catchLongToss', group: 'Every plan', figure: 'catchPlay', name: 'Catch play out to long toss on a line', purpose: 'Builds the arm.', throws: true, dose: 'As in your daily plan',
    how: 'Start close and easy. Back up as the arm loosens, keep every throw on a line, then work back in. Never throw for max distance.' },
  { id: 'rocker', group: 'Every plan', figure: 'rocker', name: 'Rocker throws', purpose: 'Rhythm and weight shift.', throws: true, dose: '3 to 5 throws',
    how: 'Feet set at stride width, sideways to the target. Rock back onto the back leg, rock forward, and throw.' },
  { id: 'walkingWindup', group: 'Every plan', figure: 'walkingWindup', name: 'Walking windups', purpose: 'Carries momentum into the delivery.', throws: true, dose: '3 to 5 throws',
    how: 'Take two walking steps toward the target, flow into the delivery, and throw.' },
  { id: 'pecSequence', group: 'Delivery drills', name: 'Pec sequence', purpose: 'Arm path and timing.', throws: true, dose: '3 to 5 throws',
    how: 'Your coach shows the setup. Catch-play effort, regular baseball.' },
  { id: 'static45Skier', group: 'Delivery drills', name: 'Static 45 skier', purpose: 'Hip and trunk position.', throws: true, dose: '3 to 5 throws',
    how: 'Your coach shows the setup. Catch-play effort, regular baseball.' },
  { id: 'postureSquat', group: 'Delivery drills', name: 'Posture squat', purpose: 'Holding posture through the throw.', throws: true, dose: '3 to 5 throws',
    how: 'Your coach shows the setup. Catch-play effort, regular baseball.' },
  { id: 'pivotPickoff', group: 'Delivery drills', name: 'Pivot pickoffs', purpose: 'Hip turn into the throw.', throws: true, dose: '3 to 5 throws',
    how: 'Start facing away from the target, pivot on the back foot, turn the hips, and throw. Regular baseball.' },
  { id: 'reverseThrow', group: 'Delivery drills', name: 'Reverse throws into a net', purpose: 'Arm path and slowing the arm down.', throws: true, dose: '3 to 5 throws', optional: true,
    how: 'Back to a net, throw the ball behind you into it, and let the arm slow down on its own. Regular baseball only.' },
  { id: 'landStrong', group: 'Delivery drills', name: 'Front leg land strong', purpose: 'A firm front leg at release.', throws: true, dose: '3 to 5 throws',
    how: 'Stride and land with the front leg firm, then throw over it. Hold the finish for a second.' },
  { id: 'kingOfHill', group: 'Delivery drills', name: 'Drive drill (King of the Hill)', purpose: 'Push off the back leg.', throws: true, dose: '3 to 5 throws',
    how: 'Balance on the back leg, sink into it, push toward the target, and throw.' },
  { id: 'mbRotational', group: 'Power', figure: 'medballRotation', name: 'Two-hand rotational med ball throws', purpose: 'Power. Already in the strength plan.', throws: false, dose: 'As your strength coach sets',
    how: 'Side-on to a wall, ball at the back hip, turn the hips and throw it into the wall with both hands. Both sides.' },
  { id: 'mbSlam', group: 'Power', name: 'Two-hand overhead med ball slams', purpose: 'Power, on lift days.', throws: false, dose: 'As your strength coach sets',
    how: 'Reach the ball overhead with both hands and slam it into the ground in front of you.' },
  { id: 'threadNeedle', group: 'Mobility', figure: 'threadNeedle', name: 'Thread the needle', purpose: 'For a stiff upper back.', throws: false, dose: '8 each side',
    how: 'Hands and knees. Reach one arm under your body, then open it up to the ceiling, eyes following the hand.' },
  { id: 'hip9090', group: 'Mobility', figure: 'hip9090', name: '90/90 hip switches, extra', purpose: 'For tight hip rotation.', throws: false, dose: '10 switches, twice a day',
    how: 'Sit with both knees bent at 90 degrees and rotate side to side, slow and tall.' },
];

/** A coaching cue checked on video, not a drill of its own. */
export const DRILL_CUES = [
  { id: 'chestOverKnee', name: 'Chest over the front knee', note: 'A cue to check on his video, not its own drill. More forward lean went with more velocity and slightly more elbow stress.' },
];

export const DAILY_GUIDE = 'Usually 2 or 3 drills a day and 8 to 12 throws total, picked for him by a coach.';

/** The text saved with the drill, so the player sees what it is for and whether it counts as throws. */
export function presetHow(p: DrillPreset): string {
  return `${p.purpose} ${p.how} ${p.dose}.${p.throws ? ' Each rep counts in your throwing for the day.' : ' Not a throw.'}`.replace(/\.\./g, '.');
}

/** The picture for a drill a coach assigned from the list, matched by its name. */
export function figureForDrill(name: string): string | null {
  return DRILL_PRESETS.find((d) => d.name === name)?.figure ?? null;
}
