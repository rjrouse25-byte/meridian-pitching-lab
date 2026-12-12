import { createEmptyCard, fsrs, Rating, type Card, type Grade } from 'ts-fsrs';
import type { Direction, MemoryCard, StoredFsrs } from '../types';

// Spaced review scheduler (open-source FSRS). Target 92% recall at review time.
const scheduler = fsrs({ enable_fuzz: true, request_retention: 0.92 });

export function toStored(c: Card): StoredFsrs {
  return {
    due: c.due.toISOString(),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsed_days: c.elapsed_days,
    scheduled_days: c.scheduled_days,
    learning_steps: c.learning_steps,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state,
    last_review: c.last_review ? c.last_review.toISOString() : null,
  };
}

export function fromStored(s: StoredFsrs): Card {
  return {
    due: new Date(s.due),
    stability: s.stability,
    difficulty: s.difficulty,
    elapsed_days: s.elapsed_days,
    scheduled_days: s.scheduled_days,
    learning_steps: s.learning_steps,
    reps: s.reps,
    lapses: s.lapses,
    state: s.state,
    last_review: s.last_review ? new Date(s.last_review) : undefined,
  } as Card;
}

export function newMemoryCards(athleteId: string, now: Date): MemoryCard[] {
  return (['f2n', 'n2f'] as Direction[]).map((direction) => {
    const c = createEmptyCard(now);
    return {
      id: `${athleteId}:${direction}`,
      athleteId,
      direction,
      due: c.due.getTime(),
      fsrs: toStored(c),
      learnedAt: now.toISOString(),
    };
  });
}

/**
 * Converts a result into a review grade. Wrong is Again. A slow correct answer counts as Hard,
 * so names you hesitate on come back sooner than names you know instantly.
 * Recognition (picking a face from four) is easier, so its time limits are shorter.
 */
export function gradeFor(correct: boolean, responseMs: number, direction: Direction): Grade {
  if (!correct) return Rating.Again;
  const [fast, slow] = direction === 'n2f' ? [2500, 7000] : [3500, 10000];
  if (responseMs <= fast) return Rating.Easy;
  if (responseMs > slow) return Rating.Hard;
  return Rating.Good;
}

export function applyReview(card: MemoryCard, grade: Grade, now: Date): MemoryCard {
  const result = scheduler.next(fromStored(card.fsrs), now, grade);
  return { ...card, due: result.card.due.getTime(), fsrs: toStored(result.card) };
}

/** Due cards, most overdue first, alternating directions and never the same athlete twice in a row. */
export function buildQueue(cards: MemoryCard[], now: Date, max = 40): MemoryCard[] {
  const due = cards.filter((c) => c.due <= now.getTime()).sort((a, b) => a.due - b.due);
  const out: MemoryCard[] = [];
  const pool = [...due];
  while (pool.length && out.length < max) {
    const last = out[out.length - 1];
    let idx = pool.findIndex((c) => !last || (c.athleteId !== last.athleteId && c.direction !== last.direction));
    if (idx < 0) idx = pool.findIndex((c) => !last || c.athleteId !== last.athleteId);
    if (idx < 0) idx = 0;
    out.push(pool.splice(idx, 1)[0]);
  }
  return out;
}

/** Picks the distractor faces for a name-to-face question, preferring athletes you have confused with this one. */
export function pickChoices<T extends { id: string }>(
  targetId: string,
  all: T[],
  confusedIds: string[],
  count = 4,
  rand: () => number = Math.random,
): T[] {
  const target = all.find((a) => a.id === targetId);
  if (!target) return [];
  const others = all.filter((a) => a.id !== targetId);
  const preferred = others.filter((a) => confusedIds.includes(a.id));
  const rest = others.filter((a) => !confusedIds.includes(a.id)).sort(() => rand() - 0.5);
  const distractors = [...preferred.slice(0, 2), ...rest].slice(0, count - 1);
  return [target, ...distractors].sort(() => rand() - 0.5);
}

export function percent(n: number, d: number): string {
  return d ? `${Math.round((n / d) * 100)}%` : 'No data yet';
}
