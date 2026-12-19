import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db, displayName } from '../db';
import { Photo, navigate } from '../components/common';
import { gradeLabel } from '../lib/grade';
import { prettyDate } from '../lib/bullpen';
import {
  GROUPS,
  MIN_BULLPENS_FOR_TREND,
  RANK_METRICS,
  groupSummary,
  inGroup,
  pitcherProgress,
  rankBest,
  rankChange,
  weeklyZone,
  type Change,
  type GroupKey,
  type PitcherProgress,
  type RankMetric,
} from '../lib/progress';
import type { Athlete } from '../types';

// ---------------------------------------------------------------------------
// Data

function useProgress() {
  return useLiveQuery(async () => {
    const [athletes, sessions, pitches, checkins] = await Promise.all([
      db.athletes.filter((a) => !a.archived).toArray(),
      db.sessions.toArray(),
      db.pitches.toArray(),
      db.checkins.toArray(),
    ]);
    const progress = new Map<string, PitcherProgress>();
    for (const a of athletes) progress.set(a.id, pitcherProgress(a.id, sessions, pitches, checkins));
    athletes.sort((x, y) => x.lastName.localeCompare(y.lastName) || x.firstName.localeCompare(y.firstName));
    return { athletes, progress };
  }, []);
}

// ---------------------------------------------------------------------------
// Small pieces

const UNIT: Record<string, string> = { pct: '%', mph: ' mph', scale: '' };

function changeWords(c: Change, unit: 'pct' | 'mph' | 'scale', what: string): string {
  const u = UNIT[unit];
  const pts = unit === 'pct' ? ' points' : u;
  if (c.direction === 'early') {
    return c.recent === null ? `No ${what} yet.` : `${c.recent}${u} so far (${c.recentN} ${what}). Trend shows after ${MIN_BULLPENS_FOR_TREND} bullpens.`;
  }
  const base = `${c.recent}${u} lately (${c.recentN} ${what}) against ${c.earlier}${u} before (${c.earlierN})`;
  const d = c.diff ?? 0;
  const sign = d > 0 ? '+' : '';
  if (c.direction === 'flat') return `${base}: ${sign}${d}${pts}, within normal bounce.`;
  return `${base}: ${sign}${d}${pts}.`;
}

function TrendPill({ c, higherIsBetter = true }: { c: Change; higherIsBetter?: boolean }) {
  if (c.direction === 'early') return <span className="pill">Too early</span>;
  if (c.direction === 'flat') return <span className="pill">Steady</span>;
  const good = (c.direction === 'up') === higherIsBetter;
  const word = c.direction === 'up' ? '▲ Up' : '▼ Down';
  return <span className={`pill ${higherIsBetter ? (good ? 'ok' : 'warn') : ''}`}>{word}</span>;
}

/** One series over time. Dots are bullpens (or reports); tap a dot for its numbers. */
function Spark({ points, unit, min, max, label }: { points: Array<{ x: string; y: number; note: string }>; unit: string; min?: number; max?: number; label: string }) {
  const [hit, setHit] = useState<number | null>(null);
  if (points.length === 0) return null;
  const W = 320, H = 110, L = 34, R = 10, T = 10, B = 22;
  const ys = points.map((p) => p.y);
  let lo = min ?? Math.min(...ys);
  let hi = max ?? Math.max(...ys);
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const x = (i: number) => (points.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (points.length - 1));
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ');
  const shown = hit ?? points.length - 1;
  return (
    <figure className="spark">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {[lo, hi].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="spark-grid" />
            <text x={L - 4} y={y(v) + 4} textAnchor="end" className="spark-axis">{Math.round(v)}{unit}</text>
          </g>
        ))}
        <text x={L} y={H - 4} className="spark-axis">{prettyDate(points[0].x)}</text>
        {points.length > 1 && <text x={W - R} y={H - 4} textAnchor="end" className="spark-axis">{prettyDate(points[points.length - 1].x)}</text>}
        {points.length > 1 && <path d={path} className="spark-line" />}
        {points.map((p, i) => (
          <g key={i} onClick={() => setHit(i)} style={{ cursor: 'pointer' }}>
            <circle cx={x(i)} cy={y(p.y)} r={14} fill="transparent" />
            <circle cx={x(i)} cy={y(p.y)} r={i === shown ? 5.5 : 4} className="spark-dot" />
            <title>{`${prettyDate(p.x)}: ${p.note}`}</title>
          </g>
        ))}
      </svg>
      <figcaption className="hint">{prettyDate(points[shown].x)}: {points[shown].note}</figcaption>
    </figure>
  );
}

const pctOf = (n: number, d: number) => Math.round((n / d) * 1000) / 10;

// ---------------------------------------------------------------------------
// One pitcher

export function PitcherProgressPage({ id }: { id: string }) {
  const data = useProgress();
  if (!data) return null;
  const a = data.athletes.find((x) => x.id === id);
  const p = data.progress.get(id);
  if (!a || !p) return <p className="empty">Player not found.</p>;
  const scored = p.points.filter((pt) => pt.scored > 0);
  const fb = p.points.filter((pt) => pt.fbScored > 0);
  const recentArm = p.armPoints.slice(-12);
  return (
    <div>
      <header className="page-head">
        <button className="btn ghost" onClick={() => navigate('/progress')}>‹ Progress</button>
      </header>
      <div className="lane-head">
        <Photo athlete={a} size={56} />
        <div>
          <h1 className="lane-name">{displayName(a)}</h1>
          <p className="hint">{[a.level, gradeLabel(a.gradYear)].filter(Boolean).join(' · ')} · {p.bullpens} bullpen{p.bullpens === 1 ? '' : 's'} charted</p>
        </div>
      </div>
      <p className="hint">Compared with his own earlier bullpens. Lately means his last {MIN_BULLPENS_FOR_TREND} or fewer bullpens; before means the ones just ahead of those.</p>

      <section className="panel">
        <div className="session-top"><h2>Zone %</h2><TrendPill c={p.zone} /></div>
        <p>{changeWords(p.zone, 'pct', 'pitches')}</p>
        <Spark label="Zone percent by bullpen" unit="%" min={0} max={100} points={scored.map((pt) => ({ x: pt.date, y: pctOf(pt.zone, pt.scored), note: `${pt.zone} of ${pt.scored} in the zone` }))} />
      </section>

      <section className="panel">
        <div className="session-top"><h2>Target %</h2><TrendPill c={p.target} /></div>
        <p>{changeWords(p.target, 'pct', 'pitches')}</p>
        <Spark label="Target percent by bullpen" unit="%" min={0} max={100} points={scored.map((pt) => ({ x: pt.date, y: pctOf(pt.targets, pt.scored), note: `${pt.targets} of ${pt.scored} on target` }))} />
      </section>

      <section className="panel">
        <div className="session-top"><h2>Fastball zone %</h2><TrendPill c={p.fbZone} /></div>
        <p>{changeWords(p.fbZone, 'pct', 'fastballs')}</p>
        <Spark label="Fastball zone percent by bullpen" unit="%" min={0} max={100} points={fb.map((pt) => ({ x: pt.date, y: pctOf(pt.fbZone, pt.fbScored), note: `${pt.fbZone} of ${pt.fbScored} fastballs in the zone` }))} />
      </section>

      <section className="panel">
        <div className="session-top"><h2>Fastball velocity</h2><TrendPill c={p.velo} /></div>
        {p.veloPoints.length === 0 ? (
          <p className="hint">No radar readings yet. Velocity comes from bullpens thrown in the radar lane.</p>
        ) : (
          <>
            <p>{changeWords(p.velo, 'mph', 'radar fastballs')}{p.topMph !== null && ` Top lately: ${p.topMph} mph.`}</p>
            <p className="hint">Only bullpens at {p.veloEffort ? `${p.veloEffort} effort` : 'the same effort setting'} are compared, since effort changes speed.</p>
            <Spark label="Average fastball velocity by bullpen" unit="" points={p.veloPoints.map((v) => ({ x: v.date, y: v.mean, note: `average ${v.mean} mph, top ${v.high}, ${v.n} radar fastball${v.n === 1 ? '' : 's'}` }))} />
          </>
        )}
      </section>

      <section className="panel private">
        <div className="session-top"><h2>Arm check-ins</h2><TrendPill c={p.arm} higherIsBetter={false} /></div>
        <p className="hint">Private to coaches. His own trend only: never part of rankings or comparisons. A rising number is a reason to talk with him and the athletic trainer. It is not a diagnosis or clearance.</p>
        {p.armPoints.length === 0 ? (
          <p className="hint">No arm check-ins yet.</p>
        ) : (
          <>
            {p.arm.recent !== null && <p>{changeWords(p.arm, 'scale', 'check-ins')} (0 is nothing, 10 is worst.)</p>}
            <Spark label="Arm number by check-in" unit="" min={0} max={10} points={p.armPoints.filter((x) => x.scale !== null).map((x) => ({ x: x.date, y: x.scale!, note: `${x.scale} of 10${x.areas.length ? `, ${x.areas.join(', ')}` : ''}${x.pain ? ', pain flagged' : ''}` }))} />
            <table className="table small">
              <tbody>
                {recentArm.slice().reverse().map((x, i) => (
                  <tr key={i}>
                    <td>{prettyDate(x.date)}</td>
                    <td>{x.scale !== null ? `${x.scale} of 10` : x.word ? x.word[0].toUpperCase() + x.word.slice(1) : ''}{x.areas.length ? ` · ${x.areas.join(', ')}` : ''}{x.pain ? ' · pain' : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Staff

export function Progress() {
  const data = useProgress();
  const [group, setGroup] = useState<GroupKey>('all');
  const [metric, setMetric] = useState<RankMetric>('zone');
  const derived = useMemo(() => {
    if (!data) return null;
    const members = data.athletes.filter((a) => inGroup(a, group));
    const ids = members.map((a) => a.id);
    return {
      members,
      summary: groupSummary(group, GROUPS.find(([k]) => k === group)![1], data.athletes, data.progress),
      breakdown: GROUPS.filter(([k]) => k !== 'all').map(([k, label]) => groupSummary(k, label, data.athletes, data.progress)),
      weeks: weeklyZone(members, data.progress),
      best: rankBest(ids, data.progress, metric),
      improved: rankChange(ids, data.progress, metric, 'improved'),
      dropping: rankChange(ids, data.progress, metric, 'dropping'),
    };
  }, [data, group, metric]);
  if (!data || !derived) return null;
  const byId = new Map(data.athletes.map((a) => [a.id, a]));
  const s = derived.summary;
  const isVelo = metric === 'velo';
  const u = isVelo ? ' mph' : '%';
  const du = isVelo ? ' mph' : ' pts';
  const unranked = derived.members.filter((a) => !derived.best.some((r) => r.athleteId === a.id));

  return (
    <div>
      <header className="page-head"><h1>Progress</h1></header>
      <div className="chips">
        {GROUPS.map(([k, label]) => (
          <button key={k} className={`chip ${group === k ? 'on' : ''}`} onClick={() => setGroup(k)}>{label}</button>
        ))}
      </div>

      {s.withBullpens === 0 ? (
        <div className="empty">
          <p>No finished bullpens for this group yet.</p>
          <p className="hint">Trends fill in from bullpens charted on the Practice tab.</p>
        </div>
      ) : (
        <>
          <div className="stats">
            <div><strong>{s.zonePct}%</strong><span>Zone % · {s.scored} pitches</span></div>
            <div><strong>{s.targetPct}%</strong><span>Target % · {s.scored} pitches</span></div>
            <div><strong>{s.fbZonePct ?? '–'}{s.fbZonePct !== null && '%'}</strong><span>Fastball zone % · {s.fbScored} fastballs</span></div>
            <div><strong>{s.fbMph ?? '–'}{s.fbMph !== null && ' mph'}</strong><span>Fastball velo · average of {s.fbMphPitchers} pitcher{s.fbMphPitchers === 1 ? '' : 's'}</span></div>
          </div>
          <p className="hint">
            {s.withBullpens} of {s.pitchers} pitchers have charted bullpens ({s.bullpens} total). Zone % lately against their own earlier bullpens: {s.improving} up, {s.steady} steady, {s.dropping} down, {s.tooEarly} too early to tell.
          </p>

          {derived.weeks.length > 0 && (
            <section className="panel">
              <h2>Zone % by week</h2>
              <Spark label="Group zone percent by week" unit="%" min={0} max={100} points={derived.weeks.map((w) => ({ x: w.week, y: w.zonePct, note: `week of ${prettyDate(w.week)}: ${w.zonePct}% of ${w.scored} pitches, ${w.pitchers} pitcher${w.pitchers === 1 ? '' : 's'}` }))} />
              <p className="hint">Which pitchers threw changes week to week, so a dip can be who threw, not a staff slump.</p>
            </section>
          )}

          <section className="panel">
            <h2>Rankings</h2>
            <div className="chips">
              {RANK_METRICS.map(([k, label]) => (
                <button key={k} className={`chip ${metric === k ? 'on' : ''}`} onClick={() => setMetric(k)}>{label}</button>
              ))}
            </div>
            <RankList title="Best lately" rows={derived.best.map((r) => ({ id: r.athleteId, main: `${r.value}${u}`, sub: `${r.n} ${isVelo ? 'radar fastballs' : 'pitches'}` }))} byId={byId} empty="Nobody has enough pitches yet (one full bullpen)." />
            <RankList title="Most improved" rows={derived.improved.slice(0, 5).map((r) => ({ id: r.athleteId, main: `+${r.value}${du}`, sub: r.change.direction === 'up' ? 'beyond normal bounce' : 'could still be normal bounce' }))} byId={byId} empty={`Needs ${MIN_BULLPENS_FOR_TREND} bullpens per pitcher.`} />
            <RankList title="Dropping the most" rows={derived.dropping.slice(0, 5).map((r) => ({ id: r.athleteId, main: `${r.value}${du}`, sub: r.change.direction === 'down' ? 'beyond normal bounce' : 'could still be normal bounce' }))} byId={byId} empty={`Needs ${MIN_BULLPENS_FOR_TREND} bullpens per pitcher.`} />
            {unranked.length > 0 && <p className="hint">Not ranked yet: {unranked.map((a) => displayName(a)).join(', ')}.</p>}
            <p className="hint">Change is against each pitcher's own earlier bullpens. Velocity is compared only at the same effort, and older, stronger players usually throw harder, so lean on change over raw speed. Arm check-ins are never ranked.</p>
          </section>
        </>
      )}

      <section className="panel">
        <h2>By team and grade</h2>
        <table className="table">
          <thead><tr><th>Group</th><th className="right">Zone %</th><th className="right">FB mph</th><th className="right">Up / steady / down</th></tr></thead>
          <tbody>
            {derived.breakdown.map((g) => (
              <tr key={g.key}>
                <td><button className="linklike" onClick={() => setGroup(g.key)}>{g.label}</button><br /><span className="hint">{g.withBullpens} of {g.pitchers} pitchers · {g.scored} pitches</span></td>
                <td className="right">{g.zonePct ?? '–'}{g.zonePct !== null && '%'}</td>
                <td className="right">{g.fbMph ?? '–'}</td>
                <td className="right">{g.withBullpens ? `${g.improving} / ${g.steady} / ${g.dropping}` : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel">
        <h2>Every pitcher</h2>
        <ul className="cards">
          {derived.members.map((a) => {
            const p = data.progress.get(a.id)!;
            return (
              <li key={a.id}>
                <button className="linkrow" onClick={() => navigate(`/progress/${a.id}`)}>
                  <span>{displayName(a)}<br /><span className="hint">{p.bullpens} bullpen{p.bullpens === 1 ? '' : 's'}{p.zone.recent !== null ? ` · zone ${p.zone.recent}%` : ''}{p.velo.recent !== null ? ` · ${p.velo.recent} mph` : ''}</span></span>
                  <TrendPill c={p.zone} />
                </button>
              </li>
            );
          })}
        </ul>
        <p className="hint">The pill is zone % lately against his own earlier bullpens. Tap a pitcher for every trend, including his arm check-ins.</p>
      </section>
    </div>
  );
}

function RankList({ title, rows, byId, empty }: { title: string; rows: Array<{ id: string; main: string; sub: string }>; byId: Map<string, Athlete>; empty: string }) {
  return (
    <div className="rank">
      <h3>{title}</h3>
      {rows.length === 0 ? (
        <p className="hint">{empty}</p>
      ) : (
        <ol className="plist">
          {rows.map((r, i) => {
            const a = byId.get(r.id)!;
            return (
              <li key={r.id}>
                <button className="pick" onClick={() => navigate(`/progress/${r.id}`)}>
                  <span className="rank-n">{i + 1}</span>
                  <Photo athlete={a} size={36} />
                  <span className="pname"><strong>{displayName(a)}</strong><span className="hint">{r.sub}</span></span>
                  <strong>{r.main}</strong>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
