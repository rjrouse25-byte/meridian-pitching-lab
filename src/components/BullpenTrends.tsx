import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../db';
import { Spark } from './Spark';
import { MIN_BULLPENS_FOR_TREND, TOP_GAP, pitcherProgress, topChange, topInfo, windows, withDays, type Change } from '../lib/progress';

export function TrendPill({ c }: { c: Change }) {
  if (c.direction === 'early') return <span className="pill">Too early</span>;
  if (c.direction === 'flat') return <span className="pill">Steady</span>;
  return <span className={`pill ${c.direction === 'up' ? 'ok' : 'warn'}`}>{c.direction === 'up' ? '▲ Up' : '▼ Down'}</span>;
}

/** One plain sentence: lately against before, with the counts behind both. */
export function changeWords(c: Change, unit: '%' | ' mph', what: string): string {
  if (c.direction === 'early') {
    return c.recent === null ? '' : `Trend shows after ${MIN_BULLPENS_FOR_TREND} bullpens.`;
  }
  const d = c.diff ?? 0;
  const by = `${d > 0 ? '+' : ''}${d}${unit === '%' ? ' points' : unit}`;
  return `Last ${c.recentDays} bullpens: ${c.recent}${unit} (${c.recentN} ${what}) against ${c.earlier}${unit} in the ${c.earlierDays} before (${c.earlierN}), ${by}${c.direction === 'flat' ? ', within normal bounce' : ''}.`;
}

/** Top fastball lately against before. Up or Down only past TOP_GAP mph. */
export function topWords(c: Change): string {
  if (c.direction === 'early') return c.recent === null ? '' : `Trend shows after ${MIN_BULLPENS_FOR_TREND} bullpens.`;
  const d = c.diff ?? 0;
  return `Top in the last ${c.recentDays} bullpens: ${c.recent} mph (best of ${c.recentN}) against ${c.earlier} in the ${c.earlierDays} before, ${d > 0 ? '+' : ''}${d} mph${c.direction === 'flat' ? `, within ${TOP_GAP} mph, so steady` : ''}.`;
}

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null);

/** Over-time charts for his page: top and average velocity, and accuracy. */
export function BullpenTrends({ athleteId }: { athleteId: string }) {
  const data = useLiveQuery(async () => {
    const [sessions, pitches] = await Promise.all([db.sessions.where('athleteId').equals(athleteId).toArray(), db.pitches.where('athleteId').equals(athleteId).toArray()]);
    return pitcherProgress(athleteId, sessions, pitches, []);
  }, [athleteId]);
  const [pickedEffort, setPickedEffort] = useState<string | null>(null);
  if (!data || data.points.length === 0) return null;

  const radarDays = data.points.filter((p) => p.fbMph.length > 0);
  const efforts = [...new Set(radarDays.map((p) => p.effort))];
  const effort = pickedEffort !== null && efforts.includes(pickedEffort) ? pickedEffort : data.veloEffort;
  const velo = radarDays.filter((p) => p.effort === effort);
  const vw = windows(velo);
  const veloChange = withDays(topChange(vw.recent.flatMap((p) => p.fbMph), vw.earlier.flatMap((p) => p.fbMph), velo.length >= MIN_BULLPENS_FOR_TREND), vw);
  const avg = (xs: number[]) => Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10;

  const acc = data.points.filter((p) => p.scored > 0);

  return (
    <div className="trends">

      <div className="session-top"><h3 className="trend-h">Top fastball</h3><TrendPill c={veloChange} /></div>
      {velo.length === 0 ? (
        <p className="hint">No radar fastballs yet.</p>
      ) : (
        <>
          {efforts.length > 1 && (
            <div className="chips">
              {efforts.map((e) => (
                <button key={e || 'none'} className={`chip ${e === effort ? 'on' : ''}`} onClick={() => setPickedEffort(e)}>{e || 'Effort not set'}</button>
              ))}
            </div>
          )}
          <Spark
            label="Top and average fastball by bullpen"
            unit=""
            x={velo.map((p) => p.date)}
            series={[
              { name: 'Top', values: velo.map((p) => Math.max(...p.fbMph)) },
              { name: 'Avg', values: velo.map((p) => avg(p.fbMph)), dashed: true },
            ]}
            notes={velo.map((p) => { const t = topInfo(p.fbMph); return `top ${t.top}, average ${avg(p.fbMph)} mph (${p.fbMph.length} radar fastball${p.fbMph.length === 1 ? '' : 's'})${t.check ? `. Check the top: his next best was ${t.next}` : ''}`; })}
          />
          <p className="hint">{topWords(veloChange)} {effort ? `Only ${effort} effort days are shown, since effort changes speed.` : ''}</p>
        </>
      )}

      <div className="session-top"><h3 className="trend-h">Accuracy</h3><TrendPill c={data.target} /></div>
      {acc.length === 0 ? (
        <p className="hint">No scored pitches yet.</p>
      ) : (
        <>
          <Spark
            label="Target and zone percent by bullpen"
            unit="%"
            min={0}
            max={100}
            x={acc.map((p) => p.date)}
            series={[
              { name: 'Target', values: acc.map((p) => pct(p.targets, p.scored)) },
              { name: 'Zone', values: acc.map((p) => pct(p.zone, p.scored)), dashed: true },
            ]}
            notes={acc.map((p) => `target ${p.targets} of ${p.scored}, zone ${p.zone} of ${p.scored}`)}
          />
          <p className="hint">Target: {changeWords(data.target, '%', 'pitches')} Up or Down shows only when the change is bigger than a normal day-to-day swing.</p>
        </>
      )}
    </div>
  );
}
