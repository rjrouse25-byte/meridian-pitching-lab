import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { navigate } from './common';
import { BullpenTrends } from './BullpenTrends';
import { pool, prettyDate, type Summary } from '../lib/bullpen';
import type { PitchRecord } from '../types';

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '–');
const mph = (s: Summary) => (s.reads ? `${s.meanMph!.toFixed(1)} avg · ${s.highMph} top` : '–');

/** One row per day. Every card that day counts: his own phone's, helpers', paper. Updates as pitches are saved. */
export function bullpenDays(pitches: PitchRecord[]): Array<{ date: string; summary: Summary }> {
  const byDate = new Map<string, Map<string, PitchRecord[]>>();
  for (const p of pitches) {
    const d = byDate.get(p.date) ?? new Map<string, PitchRecord[]>();
    d.set(p.sessionId, [...(d.get(p.sessionId) ?? []), p]);
    byDate.set(p.date, d);
  }
  return [...byDate.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, cards]) => ({ date, summary: pool([...cards.values()]) }));
}

export function BullpenHistory({ athleteId }: { athleteId: string }) {
  const pitches = useLiveQuery(() => db.pitches.where('athleteId').equals(athleteId).toArray(), [athleteId]);
  if (!pitches) return null;
  const days = bullpenDays(pitches);
  const recent = days.slice(0, 5);
  const last5 = recent.length ? pool(recent.map((d) => pitches.filter((p) => p.date === d.date)).map((rows) => {
    // Pool needs one list per card so pitch numbers stay unique.
    const bySession = new Map<string, PitchRecord[]>();
    for (const r of rows) bySession.set(r.sessionId, [...(bySession.get(r.sessionId) ?? []), r]);
    return [...bySession.values()];
  }).flat()) : null;

  return (
    <section className="panel">
      <div className="row">
        <h2 className="grow">Bullpens</h2>
        <button className="btn small primary" onClick={() => navigate(`/chart?p=${encodeURIComponent(athleteId)}`)}>Chart him now</button>
      </div>
      {days.length === 0 ? (
        <p className="hint">No bullpen pitches yet. They show up here as soon as they are charted, on this phone or a helper's.</p>
      ) : (
        <>
          {last5 && (
            <div className="stats">
              <div><strong>{mph(last5)}</strong><span>mph, radar, last {recent.length} bullpen{recent.length === 1 ? '' : 's'} (n={last5.reads})</span></div>
              <div><strong>{pct(last5.targets, last5.scored)}</strong><span>Target, {last5.targets} of {last5.scored} scored</span></div>
              <div><strong>{pct(last5.zone, last5.scored)}</strong><span>Zone (Target + Zone), {last5.zone} of {last5.scored}</span></div>
            </div>
          )}
          <BullpenTrends athleteId={athleteId} />
          <h3 className="trend-h">Day by day</h3>
          <table className="table">
            <thead><tr><th>Day</th><th>Pitches</th><th>Target</th><th>Zone</th><th>mph</th></tr></thead>
            <tbody>
              {days.slice(0, 20).map(({ date, summary: s }) => (
                <tr key={date}>
                  <td>{prettyDate(date)}</td>
                  <td>{s.thrown}</td>
                  <td>{pct(s.targets, s.scored)}</td>
                  <td>{pct(s.zone, s.scored)}</td>
                  <td>{mph(s)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">Target and Zone are the catcher's calls divided by scored pitches (No call left out). mph is measured by radar. Small samples swing a lot; compare him to his own trend.</p>
        </>
      )}
    </section>
  );
}
