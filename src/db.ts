import Dexie, { type Table } from 'dexie';
import type {
  Athlete,
  CheckIn,
  Concern,
  Confusion,
  OtherThrows,
  PitchPlan,
  PitchRecord,
  PitchSession,
  HealthRecord,
  IntakeRecord,
  MemoryCard,
  RetentionTest,
  ReviewLog,
} from './types';
import type { DepthChart } from './lib/depth';
import type { CapacityTest } from './lib/capacity';

export class LabDB extends Dexie {
  athletes!: Table<Athlete, string>;
  memory!: Table<MemoryCard, string>;
  reviews!: Table<ReviewLog, number>;
  confusions!: Table<Confusion, number>;
  retention!: Table<RetentionTest, number>;
  intakes!: Table<IntakeRecord, number>;
  health!: Table<HealthRecord, number>;
  plans!: Table<PitchPlan, string>;
  checkins!: Table<CheckIn, number>;
  concerns!: Table<Concern, number>;
  sessions!: Table<PitchSession, string>;
  pitches!: Table<PitchRecord, string>;
  otherThrows!: Table<OtherThrows, number>;
  depth!: Table<DepthChart, string>;
  tests!: Table<CapacityTest, string>;

  constructor(name = 'meridian-pitching-lab') {
    super(name);
    this.version(1).stores({
      athletes: 'id, lastName, level, archived',
      memory: 'id, athleteId, due',
      reviews: '++id, cardId, athleteId, at',
      confusions: '++id, a, b',
      retention: '++id, at',
      intakes: '++id, athleteId, importedAt, &fingerprint',
      health: '++id, athleteId, intakeId',
    });
    // Version 2 only adds tables. Everything from version 1 stays exactly as it was.
    this.version(2).stores({
      plans: 'athleteId',
      checkins: '++id, athleteId, date',
      concerns: '++id, athleteId, date',
      sessions: 'id, athleteId, date, groupId',
      pitches: 'id, sessionId, athleteId, date',
      otherThrows: '++id, athleteId, date',
    });
    // Version 3 only adds the projected depth chart.
    this.version(3).stores({
      depth: 'id',
    });
    // Version 4 only adds velocity capacity test days (coach only).
    this.version(4).stores({
      tests: 'id, athleteId, date',
    });
  }
}

export const db = new LabDB();

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function displayName(a: Pick<Athlete, 'firstName' | 'preferredName' | 'lastName'>): string {
  const first = a.preferredName.trim() || a.firstName.trim();
  return `${first} ${a.lastName.trim()}`.trim();
}

export function firstName(a: Pick<Athlete, 'firstName' | 'preferredName'>): string {
  return a.preferredName.trim() || a.firstName.trim();
}
