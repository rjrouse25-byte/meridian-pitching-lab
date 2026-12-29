// Core record types. Everything is stored on the device (IndexedDB) in this first slice.

export type Level = 'Freshman' | 'JV' | 'Varsity' | '';
export type Hand = 'R' | 'L' | 'S' | '';

export interface Athlete {
  id: string;
  firstName: string;
  lastName: string;
  preferredName: string;
  pronunciation: string;
  birthDate: string; // YYYY-MM-DD or ''
  gradYear: number | null;
  level: Level;
  jersey: string;
  throws: Hand;
  positions: string[];
  photo: Blob | null;
  pitches?: string[]; // pitches he throws, picked on his player page
  pronunciationAudio: Blob | null;
  // Private memory aids. Never shown to athletes.
  faceCue: string;
  mnemonic: string;
  /** The coach's one or two current priorities for him, used in his messages. */
  focus?: string[];
  fictional: boolean;
  /** A coach's own pitcher profile: for testing the player app and his own throwing. Kept out of the roster, rankings, depth chart and name trainer. */
  staff?: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export type Direction = 'f2n' | 'n2f';

export interface StoredFsrs {
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review: string | null;
}

export interface MemoryCard {
  id: string; // `${athleteId}:${direction}`
  athleteId: string;
  direction: Direction;
  due: number; // epoch ms, indexed
  fsrs: StoredFsrs;
  learnedAt: string;
}

export interface ReviewLog {
  id?: number;
  cardId: string;
  athleteId: string;
  direction: Direction;
  at: string;
  correct: boolean;
  responseMs: number;
  rating: number;
  answeredAthleteId: string | null;
  mode: 'daily' | 'learn' | 'quick' | 'test';
}

export interface Confusion {
  id?: number;
  a: string; // the athlete shown
  b: string; // the athlete named or picked instead
  at: string;
}

export interface RetentionTest {
  id?: number;
  at: string;
  total: number;
  correct: number;
  avgMs: number;
}

export interface StageProposal {
  stage: number | null; // 1 to 8, null when on hold or not enough information
  hold: boolean;
  reasons: string[];
  flags: string[];
}

export interface IntakeRecord {
  id?: number;
  athleteId: string | null;
  matchName: string;
  importedAt: string;
  submittedAt: string;
  fields: Record<string, string>; // non-health answers keyed by field id
  proposal: StageProposal;
  status: 'proposed' | 'approved';
  approvedStage: number | null;
  approvedHold: boolean;
  approvedAt: string | null;
  fingerprint: string; // prevents importing the same response twice
}

// Health answers are kept in their own table so they can be restricted later.
export interface HealthRecord {
  id?: number;
  intakeId: number;
  athleteId: string | null;
  answers: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Practice: bullpen tracking (added in database version 2, keyed to existing athlete ids).

export type Call = 'T' | 'Z' | 'O' | '?';

export interface SessionSetup {
  rubber: string; // where on the rubber the pitcher usually stands
  start: string; // stretch or windup
  surface: string; // mound or flat ground
  distance: string; // feet, as text so a blank stays blank
  effort: string;
}

/** The coach-approved individual plan. A blank ceiling means no live throwing. */
export interface PitchPlan {
  athleteId: string;
  ceiling: number | null; // approved upper limit of bullpen pitches for a day
  pitches: string[]; // pitches the athlete already throws
  setup: SessionSetup; // usual setup, pre-fills each card
  note: string;
  approvedAt: string | null;
  updatedAt: string;
}

export type ArmFeel = 'good' | 'tired' | 'sore' | 'pain' | '';
export type LastResponse = 'normal' | 'sore' | 'pain' | 'none' | '';
export type RecentWork = 'none' | 'light' | 'hard' | '';
export type RestAnswer = 'enough' | 'short' | '';
export type Restriction = 'none' | 'yes' | '';

/** A private arrival check-in. Kept apart from anything used to rank players. */
export interface CheckIn {
  id?: number;
  athleteId: string;
  date: string; // Boise calendar date, YYYY-MM-DD
  at: string;
  armScale?: number | null; // 0 to 10 on his own scale: 0 nothing, 10 the worst. Tracked over time, never a clearance.
  areas?: string[]; // where he feels it, only when the number is above 0
  flag?: '' | 'pain' | 'restriction'; // pain or a restriction: no throwing, hold, athletic trainer
  timing?: 'before' | 'after'; // before throwing, or right after a bullpen (required to end it). Missing on older records = before.
  sessionId?: string; // the bullpen card an after-throwing check-in belongs to
  note: string;
  /** Set when the player checked in on his own phone. */
  remoteId?: string;
  // Fields from the first version of the check-in, kept so older records still read correctly.
  armFeel?: ArmFeel;
  restriction?: Restriction;
  lastResponse?: LastResponse;
  recentWork?: RecentWork;
  pitchesElsewhereToday?: number | null;
  rest?: RestAnswer;
  planReviewed?: boolean;
  coachReviewed?: boolean;
}

export type ConcernKind = 'pain' | 'restriction' | 'stop' | 'sore' | 'tired' | 'other';

/** A reported concern. Blocking concerns stop all live throwing until the school's return process is recorded. */
export interface Concern {
  id?: number;
  athleteId: string;
  date: string;
  at: string;
  kind: ConcernKind;
  blocking: boolean;
  note: string;
  sessionId: string | null;
  followUpDate: string; // next Boise day
  followUpDoneAt: string | null;
  followUpNote: string;
  resolvedAt: string | null;
  resolvedNote: string; // who cleared the athlete and through what process
}

export interface PitchSession {
  id: string;
  athleteId: string;
  date: string; // Boise calendar date
  groupId: string | null;
  lane: number; // 1 to 3, 0 for a paper-only record
  radar: boolean;
  ceiling?: number | null; // pitches allowed for this practice, set for everyone when the card starts
  setup: SessionSetup;
  planned: string[]; // 20 slots, '' when nothing is planned
  status: 'open' | 'finished';
  stopped: boolean; // ended through Stop and report
  source: 'live' | 'paper' | 'mixed' | 'helper';
  note: string;
  startedAt: string;
  finishedAt: string | null;
}

export interface PitchRecord {
  id: string; // `${sessionId}:${seq}` so a pitch number can exist once per card
  sessionId: string;
  athleteId: string;
  date: string;
  seq: number; // 1 to 20
  pitchType: string; // '' means unknown
  call: Call;
  mph: number | null; // measured by radar, or null
  start?: string; // 'Windup' or 'Stretch' for this pitch; missing on older cards
  source: 'live' | 'paper';
  at: string;
}

/** 'outing' is a whole outing entered by hand (live hitters, a simulated game, a game): its pitches count toward game readiness. */
export type OtherKind = 'catch' | 'warmup' | 'other' | 'outing';

/** Catch play, warm-up and other throws, recorded once, separate from bullpen pitches. */
export interface OtherThrows {
  id?: number;
  athleteId: string;
  date: string;
  kind: OtherKind;
  count: number;
  note: string;
  at: string;
  /** From a player's own throwing log on his phone: the server row it came from. */
  remoteId?: string;
}

// ---------------------------------------------------------------------------
// Test day (database version 4): a short battery every 6 to 8 weeks. Physical records:
// coaches and that player only, never in rankings, Stats, Depth or role decisions.

/** One pitcher's results on one test day. Each attempt is kept; the best one counts. Blank attempts are null. */
export interface TestDay {
  id: string; // `${athleteId}:${date}`
  athleteId: string;
  date: string; // Boise calendar date
  heightIn: number | null; // measured, shoes off. Coach-only.
  weightLb: number | null; // measured, same scale, morning. Coach-only, never shown to players.
  jumpIn: Array<number | null>; // broad jump, inches to the back heel, up to 3
  ballLb: number | null; // med ball weight used for every throw below
  mbThrowSide: Array<number | null>; // rotational throw, throwing-arm side, mph, up to 3
  mbGloveSide: Array<number | null>; // rotational throw, glove side, mph, up to 3
  strideMph: Array<number | null>; // optional stride-and-push throw, flat ground, mph, up to 3
  note: string;
  updatedAt: string;
}
