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
  pronunciationAudio: Blob | null;
  // Private memory aids. Never shown to athletes.
  faceCue: string;
  mnemonic: string;
  fictional: boolean;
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
