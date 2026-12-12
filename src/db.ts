import Dexie, { type Table } from 'dexie';
import type {
  Athlete,
  Confusion,
  HealthRecord,
  IntakeRecord,
  MemoryCard,
  RetentionTest,
  ReviewLog,
} from './types';

export class LabDB extends Dexie {
  athletes!: Table<Athlete, string>;
  memory!: Table<MemoryCard, string>;
  reviews!: Table<ReviewLog, number>;
  confusions!: Table<Confusion, number>;
  retention!: Table<RetentionTest, number>;
  intakes!: Table<IntakeRecord, number>;
  health!: Table<HealthRecord, number>;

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
