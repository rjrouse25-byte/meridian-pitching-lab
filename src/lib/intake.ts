import type { StageProposal } from '../types';
import { normalize } from './names';

export interface IntakeField {
  id: string;
  question: string; // the wording used on the form, also the template header
  match: string[]; // lowercase phrases that identify the column in an export
  health?: boolean; // routed to the athletic trainer's table
}

// Mirrors the question set in the assessment document. Order matches the form.
export const FIELDS: IntakeField[] = [
  { id: 'timestamp', question: 'Timestamp', match: ['timestamp', 'submitted', 'completion time', 'start time'] },
  { id: 'fullName', question: 'Full name', match: ['full name', 'legal name', 'your name'] },
  { id: 'preferredName', question: 'Preferred name, and how to say it', match: ['preferred name'] },
  { id: 'gradYear', question: 'Graduation year', match: ['graduation year', 'grad year', 'class of'] },
  { id: 'positions', question: 'Positions played', match: ['positions'] },
  { id: 'throwingHand', question: 'Throwing hand', match: ['throwing hand', 'throw with'] },
  { id: 'lastGame', question: 'When did you last pitch in a game?', match: ['last pitch in a game'] },
  { id: 'lastMound', question: 'When did you last throw off a mound?', match: ['off a mound'] },
  { id: 'lastThrow', question: 'When did you last throw at all?', match: ['throw at all'] },
  { id: 'daysPerWeek', question: 'In the last four weeks, how many days per week did you throw?', match: ['days per week'] },
  { id: 'throwsPerDay', question: 'On a typical throwing day, about how many throws?', match: ['how many throws'] },
  { id: 'distance', question: 'Farthest distance you usually throw', match: ['farthest distance'] },
  { id: 'effort', question: 'Usual effort when throwing', match: ['usual effort'] },
  { id: 'bullpens', question: 'Bullpens in the last four weeks', match: ['bullpens in the last'] },
  { id: 'pitchesPerPen', question: 'Typical pitches per bullpen', match: ['pitches per bullpen'] },
  { id: 'lastAllOut', question: 'When was your last all-out throwing session?', match: ['all-out', 'all out'] },
  { id: 'velocity', question: 'Typical and highest velocity you know of, and what measured it', match: ['velocity'] },
  { id: 'longestBreak', question: 'This year, what was your longest continuous break from all throwing?', match: ['longest continuous break', 'longest break'] },
  { id: 'outsideBaseball', question: 'Fall ball, travel ball, lessons: which, and how many months this year', match: ['fall ball', 'travel ball'] },
  { id: 'catching', question: 'Do you also catch or play another position with heavy throwing? How many games this year?', match: ['also catch'] },
  { id: 'otherSports', question: 'Other sports you play now or will play before March', match: ['other sports'] },
  { id: 'methods', question: 'Experience with long toss, pulldowns, weighted balls', match: ['long toss', 'weighted'] },
  { id: 'strengthExperience', question: 'Strength training experience', match: ['strength training experience'] },
  { id: 'workouts', question: 'Your current workouts, if any', match: ['current workouts'] },
  { id: 'availability', question: 'Days and times you are available to train', match: ['available to train'] },
  { id: 'injuries', question: 'Any arm, shoulder, elbow or back injury in the past, with year', match: ['injury', 'injuries'], health: true },
  { id: 'restriction', question: 'Any current restriction from a doctor or trainer', match: ['restriction'], health: true },
  { id: 'armFeel', question: 'Right now, how does your throwing arm feel?', match: ['arm feel'], health: true },
  { id: 'painWhere', question: 'Where, if not normal', match: ['where, if not normal', 'if not normal'], health: true },
  { id: 'dayAfter', question: 'How does your arm usually feel the day after you throw hard?', match: ['day after'], health: true },
  { id: 'goal', question: 'What do you most want to get better at this season?', match: ['most want to get better'] },
  { id: 'selfAssessment', question: 'What do you think is your biggest strength as a pitcher, and the thing holding you back most?', match: ['biggest strength'] },
  { id: 'coachesShouldKnow', question: 'Anything you want coaches to know about you', match: ['anything you want coaches'] },
];

export const HEALTH_FIELDS = FIELDS.filter((f) => f.health).map((f) => f.id);

/** Maps each field to the export column that best matches it. Each column is used once. */
export function mapHeaders(headers: string[]): Record<string, string | null> {
  const used = new Set<string>();
  const result: Record<string, string | null> = {};
  for (const f of FIELDS) {
    const h = headers.find((hdr) => !used.has(hdr) && f.match.some((m) => hdr.toLowerCase().includes(m)));
    result[f.id] = h ?? null;
    if (h) used.add(h);
  }
  return result;
}

export function splitRow(
  row: Record<string, string>,
  mapping: Record<string, string | null>,
): { fields: Record<string, string>; health: Record<string, string> } {
  const fields: Record<string, string> = {};
  const health: Record<string, string> = {};
  for (const f of FIELDS) {
    const col = mapping[f.id];
    const v = col ? (row[col] ?? '').trim() : '';
    if (f.health) health[f.id] = v;
    else fields[f.id] = v;
  }
  return { fields, health };
}

export function fingerprint(fields: Record<string, string>): string {
  return [normalize(fields.fullName ?? ''), (fields.timestamp ?? '').trim()].join('|');
}

/** Splits "Mason Brooks" into first and last; everything after the first word is the last name. */
export function splitFullName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/);
  if (parts.length < 2) return { firstName: parts[0] ?? '', lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

export const STAGES: Record<number, string> = {
  1: 'Rest',
  2: 'Return to catch play',
  3: 'Throwing base',
  4: 'Flat ground pitching',
  5: 'Mound, submaximal',
  6: 'Mound, game intent',
  7: 'Live hitters and simulated innings',
  8: 'Game ready',
};

// Answer scales from the form. Index 0 is the most recent or the smallest.
const RECENCY = ['within 2 weeks', '2 to 4 weeks', '1 to 2 months', '2 to 3 months', 'more than 3 months'];
const BREAK = ['under 2 weeks', '2 to 4 weeks', '1 to 2 months', '2 to 3 months', 'more than 3 months'];
const DAYS = ['0', '1 to 2', '3 to 4', '5 or more'];
const PENS = ['none', '1 to 2', '3 to 5', 'more than 5'];

export function scaleIndex(answer: string, scale: string[]): number | null {
  const a = answer.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!a) return null;
  // Longest option first so "2 to 4 weeks" is not read as "2 weeks".
  const order = scale.map((s, i) => [s, i] as const).sort((x, y) => y[0].length - x[0].length);
  for (const [s, i] of order) if (a.includes(s)) return i;
  if (scale === DAYS && /^0\b|none|zero/.test(a)) return 0;
  return null;
}

function isNone(v: string): boolean {
  return /^(none|no|n\/a|na|nope|nothing|-)?\.?$/i.test(v.trim());
}

/**
 * Proposes a starting stage from throwing history. Deterministic and conservative.
 * It is a proposal for the coach, never a clearance. Pain or a restriction always means hold.
 */
export function proposeStage(fields: Record<string, string>, health: Record<string, string>): StageProposal {
  const reasons: string[] = [];
  const flags: string[] = [];
  const armFeel = (health.armFeel ?? '').toLowerCase();
  const restriction = health.restriction ?? '';

  if (armFeel.includes('pain')) {
    return {
      stage: null,
      hold: true,
      reasons: ['Reported a painful arm right now. No throwing until the athletic trainer evaluates.'],
      flags,
    };
  }
  if (restriction && !isNone(restriction)) {
    return {
      stage: null,
      hold: true,
      reasons: ['Reported a current restriction from a doctor or trainer. Follow it and confirm details with the athletic trainer.'],
      flags,
    };
  }

  const lastThrow = scaleIndex(fields.lastThrow ?? '', RECENCY);
  const longestBreak = scaleIndex(fields.longestBreak ?? '', BREAK);
  const days = scaleIndex(fields.daysPerWeek ?? '', DAYS);
  const pens = scaleIndex(fields.bullpens ?? '', PENS);
  const lastMound = scaleIndex(fields.lastMound ?? '', RECENCY);

  const missing: string[] = [];
  if (lastThrow === null) missing.push('last throw');
  if (longestBreak === null) missing.push('longest break');
  if (missing.length) {
    return { stage: null, hold: false, reasons: [`Not enough information: missing ${missing.join(' and ')}. Ask before planning.`], flags };
  }

  let stage: number;
  const restIncomplete = (longestBreak as number) <= 2; // under 2 months
  if (restIncomplete && (lastThrow as number) <= 2) {
    stage = 1;
    reasons.push(
      'Longest throwing break this year was under 2 months. Pitch Smart advises 2 to 3 continuous months with no overhead throwing each year. Confirm the dates before starting a throwing program.',
    );
  } else if ((lastThrow as number) >= 2) {
    stage = 2;
    reasons.push(`Has not thrown in ${RECENCY[lastThrow as number]}. Restart with catch play.`);
  } else if ((days ?? 0) >= 2 && (pens ?? 0) >= 2 && lastMound !== null && lastMound === 0) {
    stage = 5;
    reasons.push('Throwing 3 or more days a week, 3 or more bullpens in the last four weeks, and on a mound within 2 weeks.');
    reasons.push('Starts at submaximal mound work; game intent waits for coach observation.');
  } else if ((days ?? 0) >= 2) {
    stage = 3;
    reasons.push('Throwing 3 or more days a week recently without a steady bullpen routine.');
  } else {
    stage = 2;
    reasons.push('Throwing fewer than 3 days a week. Build catch play first.');
  }

  if (armFeel.includes('sore') || armFeel.includes('little off')) {
    flags.push(`Arm feels ${armFeel} right now. Check with the athletic trainer before throwing.`);
    if (stage > 2) {
      stage = 2;
      reasons.push('Held at catch play because the arm does not feel normal.');
    }
  }
  const catching = fields.catching ?? '';
  if (catching && !isNone(catching)) flags.push('Also catches or plays a heavy-throwing position. Count those throws too.');
  if (/mostly hard/i.test(fields.effort ?? '')) flags.push('Usually throws hard. Watch intent early in the build.');
  if (/regularly/i.test(fields.methods ?? '')) flags.push('Uses long toss, pulldowns or weighted balls regularly. Ask which and how often.');
  const injuries = health.injuries ?? '';
  if (injuries && !isNone(injuries)) flags.push('Past arm or back injury reported. Athletic trainer to review.');
  if (/sore|pain|days/i.test(health.dayAfter ?? '')) flags.push('Slow recovery after hard throwing reported.');

  return { stage, hold: false, reasons, flags };
}

/** A blank CSV with the exact question headers, for building the form or testing the import. */
export function templateCsv(): string {
  return FIELDS.map((f) => `"${f.question.replace(/"/g, '""')}"`).join(',') + '\n';
}
