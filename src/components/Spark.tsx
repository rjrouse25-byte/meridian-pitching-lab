import { useState } from 'react';
import { prettyDate } from '../lib/bullpen';

export interface SparkSeries {
  name: string; // shown at the line's right end when there is more than one series
  values: Array<number | null>; // one per x, null where there is no reading
  dashed?: boolean;
}

/**
 * A small time chart: one or two series on one axis, a dot per day.
 * Tap a day to read its numbers underneath. Lines are named at their right end.
 */
export function Spark({ x, series, notes, unit, min, max, label }: { x: string[]; series: SparkSeries[]; notes: string[]; unit: string; min?: number; max?: number; label: string }) {
  const [hit, setHit] = useState<number | null>(null);
  if (x.length === 0) return null;
  const multi = series.length > 1;
  const W = 320, H = 120, L = 34, R = multi ? 44 : 10, T = 10, B = 22;
  const ys = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  if (!ys.length) return null;
  let lo = min ?? Math.floor(Math.min(...ys));
  let hi = max ?? Math.ceil(Math.max(...ys));
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const px = (i: number) => (x.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (x.length - 1));
  const py = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const shown = hit ?? x.length - 1;
  return (
    <figure className="spark">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {[lo, hi].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={py(v)} y2={py(v)} className="spark-grid" />
            <text x={L - 4} y={py(v) + 4} textAnchor="end" className="spark-axis">{Math.round(v)}{unit}</text>
          </g>
        ))}
        <text x={L} y={H - 4} className="spark-axis">{prettyDate(x[0])}</text>
        {x.length > 1 && <text x={W - R} y={H - 4} textAnchor="end" className="spark-axis">{prettyDate(x[x.length - 1])}</text>}
        <line x1={px(shown)} x2={px(shown)} y1={T} y2={H - B} className="spark-grid" />
        {series.map((s, k) => {
          const pts = s.values.map((v, i) => (v === null ? null : [px(i), py(v)] as const)).filter((p): p is readonly [number, number] => p !== null);
          const d = pts.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)},${b.toFixed(1)}`).join(' ');
          const last = pts[pts.length - 1];
          return (
            <g key={s.name} className={`spark-s${k}`}>
              {pts.length > 1 && <path d={d} className={`spark-line${s.dashed ? ' dashed' : ''}`} />}
              {pts.map(([a, b], i) => <circle key={i} cx={a} cy={b} r={3.5} className="spark-dot" />)}
              {multi && last && <text x={last[0] + 6} y={last[1] + 4} className="spark-name">{s.name}</text>}
            </g>
          );
        })}
        {x.map((d, i) => (
          <rect key={d + i} x={px(i) - 14} y={0} width={28} height={H} fill="transparent" style={{ cursor: 'pointer' }} onClick={() => setHit(i)}>
            <title>{`${prettyDate(d)}: ${notes[i]}`}</title>
          </rect>
        ))}
      </svg>
      <figcaption className="hint">{prettyDate(x[shown])}: {notes[shown]}</figcaption>
    </figure>
  );
}
