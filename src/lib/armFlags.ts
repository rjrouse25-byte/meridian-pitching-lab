// Plain rules over a pitcher's daily arm answers. No scores and no predictions: each flag says who to check on and why.
import type { Feel } from '../plan/plans';

export interface DayAnswer { day: string; feel: Feel; location: string | null; changed: boolean }
export interface Flag { kind: 'pain' | 'sore-twice'; text: string }

const RANK: Record<Feel, number> = { good: 0, tired: 1, sore: 2, pain: 3 };

/** One entry per day. If he answered more than once, the worst answer that day counts, so a Pain never hides behind a later Good. */
export function byDay(rows: Array<{ day: string; feel: Feel; location: string | null; created_at: string }>): DayAnswer[] {
  const map = new Map<string, DayAnswer>();
  for (const r of [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const cur = map.get(r.day);
    if (!cur) map.set(r.day, { day: r.day, feel: r.feel, location: r.location, changed: false });
    else {
      const worse = RANK[r.feel] > RANK[cur.feel];
      map.set(r.day, { day: r.day, feel: worse ? r.feel : cur.feel, location: worse ? r.location : cur.location, changed: cur.changed || r.feel !== cur.feel });
    }
  }
  return [...map.values()].sort((a, b) => b.day.localeCompare(a.day));
}

/** Flags from the draft arm care rules: any Pain goes to the athletic trainer the same day; Sore two check-ins in a row goes to the trainer. */
export function flagsFor(days: DayAnswer[], today: string, windowDays = 7): Flag[] {
  const flags: Flag[] = [];
  const cutoff = shiftDay(today, -windowDays + 1);
  const pain = days.find((d) => d.feel === 'pain' && d.day >= cutoff);
  if (pain) flags.push({ kind: 'pain', text: `Pain on ${shortDay(pain.day)}${pain.location ? ` (${placeLabel(pain.location)})` : ''}. Athletic trainer.` });
  const [a, b] = days;
  if (a && b && RANK[a.feel] >= 2 && RANK[b.feel] >= 2 && !(a.feel === 'pain' || b.feel === 'pain'))
    flags.push({ kind: 'sore-twice', text: `Sore two check-ins in a row (${shortDay(b.day)}, ${shortDay(a.day)}). Athletic trainer.` });
  return flags;
}

export function shiftDay(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function shortDay(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'numeric', day: 'numeric' });
}
export function placeLabel(l: string): string {
  return ({ shoulder: 'shoulder', elbow: 'elbow', elsewhere: 'somewhere else', not_sure: 'not sure where' } as Record<string, string>)[l] ?? l;
}
