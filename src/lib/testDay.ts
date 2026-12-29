// Test day: plain arithmetic only. Best of the attempts counts; each result compares with his own last test.
// Med ball results compare only when the ball weight is the same. No formula converts between ball weights.
import type { CheckIn, Concern, TestDay } from '../types';

export const ATTEMPTS = 3;
/** The speed test stays at or under 8 lb (heavier turns it into a slow strength throw). */
export const BALL_CHOICES = [4, 5, 6, 8];
export const DEFAULT_BALL = 6;

export type TestKey = 'jumpIn' | 'mbThrowSide' | 'mbGloveSide' | 'strideMph';
export const TEST_LABEL: Record<TestKey, string> = {
  jumpIn: 'Broad jump',
  mbThrowSide: 'Med ball, throwing side',
  mbGloveSide: 'Med ball, glove side',
  strideMph: 'Stride push throw',
};
export const UNIT: Record<TestKey, string> = { jumpIn: 'in', mbThrowSide: 'mph', mbGloveSide: 'mph', strideMph: 'mph' };
export const USES_BALL: Record<TestKey, boolean> = { jumpIn: false, mbThrowSide: true, mbGloveSide: true, strideMph: true };

export function blankTest(athleteId: string, date: string, ballLb: number | null): TestDay {
  const three = () => [null, null, null] as Array<number | null>;
  return { id: `${athleteId}:${date}`, athleteId, date, heightIn: null, weightLb: null, jumpIn: three(), ballLb, mbThrowSide: three(), mbGloveSide: three(), strideMph: three(), note: '', updatedAt: new Date().toISOString() };
}

/** The best attempt, or null when none was recorded. */
export function best(xs: ReadonlyArray<number | null> | undefined): number | null {
  const v = (xs ?? []).filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0);
  return v.length ? Math.max(...v) : null;
}

export function attempts(xs: ReadonlyArray<number | null> | undefined): number {
  return (xs ?? []).filter((x) => typeof x === 'number' && x > 0).length;
}

/** His last earlier test that has this result, with the same ball for med ball throws. */
export function previous(all: readonly TestDay[], current: TestDay, key: TestKey): TestDay | null {
  const earlier = all
    .filter((t) => t.athleteId === current.athleteId && t.date < current.date && best(t[key]) !== null)
    .filter((t) => !USES_BALL[key] || t.ballLb === current.ballLb)
    .sort((a, b) => b.date.localeCompare(a.date));
  return earlier[0] ?? null;
}

export interface Change { now: number; before: number | null; beforeDate: string | null; diff: number | null; pct: number | null }

export function change(all: readonly TestDay[], current: TestDay, key: TestKey): Change | null {
  const now = best(current[key]);
  if (now === null) return null;
  const prev = previous(all, current, key);
  const before = prev ? best(prev[key]) : null;
  if (before === null) return { now, before: null, beforeDate: null, diff: null, pct: null };
  return { now, before, beforeDate: prev!.date, diff: round1(now - before), pct: Math.round(((now - before) / before) * 100) };
}

/** Glove side as a percent below (or above) the throwing side, from the two best throws with the same ball. */
export function sideGap(t: TestDay): number | null {
  const a = best(t.mbThrowSide);
  const b = best(t.mbGloveSide);
  if (a === null || b === null) return null;
  return Math.round(((a - b) / a) * 100);
}

/** His results over time for one test, oldest first. Med ball throws keep only those made with the given ball. */
export function series(all: readonly TestDay[], athleteId: string, key: TestKey, ballLb: number | null = null): Array<{ date: string; value: number; ballLb: number | null }> {
  return all
    .filter((t) => t.athleteId === athleteId && best(t[key]) !== null)
    .filter((t) => !USES_BALL[key] || ballLb === null || t.ballLb === ballLb)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((t) => ({ date: t.date, value: best(t[key])!, ballLb: t.ballLb }));
}

/** No testing today: arm pain or a restriction, a sore check-in (5 or more on his 0 to 10), or an open hold. */
export function whyNoTest(date: string, checkins: readonly CheckIn[], concerns: readonly Concern[]): string | null {
  if (concerns.some((c) => c.blocking && !c.resolvedAt)) return 'Open hold. No testing until it is cleared.';
  const today = checkins.filter((c) => c.date === date);
  if (today.some((c) => c.flag === 'pain' || c.flag === 'restriction' || c.armFeel === 'pain' || c.restriction === 'yes')) return 'Pain or a restriction reported today. No testing.';
  if (today.some((c) => (c.armScale ?? 0) >= 5 || c.armFeel === 'sore')) return 'Sore check-in today. No testing.';
  return null;
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** "5 ft 9 in" from inches. */
export function feetInches(inches: number | null): string {
  if (inches === null) return '';
  const ft = Math.floor(inches / 12);
  const rest = round1(inches - ft * 12);
  return `${ft} ft ${rest} in`;
}

export function hasAny(t: TestDay): boolean {
  return t.heightIn !== null || t.weightLb !== null || (['jumpIn', 'mbThrowSide', 'mbGloveSide', 'strideMph'] as TestKey[]).some((k) => best(t[k]) !== null);
}
