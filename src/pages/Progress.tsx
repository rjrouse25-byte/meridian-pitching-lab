import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db, displayName } from '../db';
import { Photo, navigate } from '../components/common';
import { Spark } from '../components/Spark';
import { TrendPill } from '../components/BullpenTrends';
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
  rankOverall,
  readStandards,
  saveStandards,
  hasStandards,
  type VeloStandards,
  weeklyZone,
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
      db.athletes.filter((a) => !a.archived && !a.staff).toArray(),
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
// Staff

export function Progress() {
  const data = useProgress();
  const [group, setGroup] = useState<GroupKey>('all');
  const [metric, setMetric] = useState<RankMetric>('target');
  const [standards, setStandards] = useState<VeloStandards>(readStandards);
  const derived = useMemo(() => {
    if (!data) return null;
    const members = data.athletes.filter((a) => inGroup(a, group));
    const ids = members.map((a) => a.id);
    return {
      members,
      summary: groupSummary(group, GROUPS.find(([k]) => k === group)![1], data.athletes, data.progress),
      groups: shownGroups(data.athletes),
      breakdown: shownGroups(data.athletes).filter(([k]) => k !== 'all').map(([k, label]) => groupSummary(k, label, data.athletes, data.progress)),
      weeks: weeklyZone(members, data.progress),
      best: rankBest(ids, data.progress, metric),
      overall: rankOverall(ids, data.progress, standards),
      hardest: leader(rankBest(ids, data.progress, 'velo')),
      accurate: leader(rankBest(ids, data.progress, 'target')),
      improved: rankChange(ids, data.progress, metric, 'improved'),
      dropping: rankChange(ids, data.progress, metric, 'dropping'),
    };
  }, [data, group, metric, standards]);
  if (!data || !derived) return null;
  const byId = new Map(data.athletes.map((a) => [a.id, a]));
  const s = derived.summary;
  const isVelo = metric === 'velo';
  const u = isVelo ? ' mph' : '%';
  const du = isVelo ? ' mph' : ' pts';
  const unranked = derived.members.filter((a) => !derived.best.some((r) => r.athleteId === a.id));

  return (
    <div>
      <header className="page-head"><h1>Staff stats</h1></header>
      <p><a className="btn" href="#/readiness">Game readiness: how built up each pitcher is</a></p>
      <div className="chips">
        {derived.groups.map(([k, label]) => (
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
          <Overview derived={derived} byId={byId} progress={data.progress} standards={standards} onStandards={(v) => { saveStandards(v); setStandards(v); }} />
          <h2>Group numbers</h2>
          <div className="stats">
            <div><strong>{s.targetPct}%</strong><span>Target % · {s.scored} pitches</span></div>
            <div><strong>{s.zonePct}%</strong><span>Zone % · {s.scored} pitches</span></div>
            <div><strong>{s.fbZonePct ?? '–'}{s.fbZonePct !== null && '%'}</strong><span>Fastball zone % · {s.fbScored} fastballs</span></div>
            <div><strong>{s.fbMph ?? '–'}{s.fbMph !== null && ' mph'}</strong><span>Top fastball · average of {s.fbMphPitchers} pitcher{s.fbMphPitchers === 1 ? '' : 's'}' tops</span></div>
          </div>
          <p className="hint">
            {s.withBullpens} of {s.pitchers} pitchers have charted bullpens ({s.bullpens} total). Target % lately against their own earlier bullpens: {s.improving} up, {s.steady} steady, {s.dropping} down, {s.tooEarly} too early to tell.
          </p>

          {derived.weeks.length > 0 && (
            <section className="panel">
              <h2>Target % by week</h2>
              <Spark label="Group target and zone percent by week" unit="%" min={0} max={100} x={derived.weeks.map((w) => w.week)} series={[{ name: 'Target', values: derived.weeks.map((w) => w.targetPct) }, { name: 'Zone', values: derived.weeks.map((w) => w.zonePct), dashed: true }]} notes={derived.weeks.map((w) => `week of ${prettyDate(w.week)}: target ${w.targetPct}%, zone ${w.zonePct}% of ${w.scored} pitches, ${w.pitchers} pitcher${w.pitchers === 1 ? '' : 's'}`)} />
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
            <RankList title="Best lately" rows={derived.best.map((r) => ({ id: r.athleteId, main: `${r.value}${u}`, sub: (isVelo ? `best of ${r.n} radar reading${r.n === 1 ? '' : 's'}${data.progress.get(r.athleteId)!.topCheck.check ? `; check it, next best ${data.progress.get(r.athleteId)!.topCheck.next}` : ''}` : `${r.n} pitches`) + (r.small ? ' · small sample' : '') }))} byId={byId} empty="No charted pitches yet." />
            <RankList title="Most improved" rows={derived.improved.slice(0, 5).map((r) => ({ id: r.athleteId, main: `+${r.value}${du}`, sub: r.change.direction === 'up' ? 'beyond normal bounce' : 'could still be normal bounce' }))} byId={byId} empty={`Needs ${MIN_BULLPENS_FOR_TREND} bullpens per pitcher.`} />
            <RankList title="Dropping the most" rows={derived.dropping.slice(0, 5).map((r) => ({ id: r.athleteId, main: `${r.value}${du}`, sub: r.change.direction === 'down' ? 'beyond normal bounce' : 'could still be normal bounce' }))} byId={byId} empty={`Needs ${MIN_BULLPENS_FOR_TREND} bullpens per pitcher.`} />
            {unranked.length > 0 && <p className="hint">No {isVelo ? 'radar readings' : 'calls'} yet: {unranked.map((a) => displayName(a)).join(', ')}.</p>}
            <p className="hint">Change is against each pitcher's own earlier bullpens. Velocity is compared only at the same effort, and older, stronger players usually throw harder, so lean on change over raw speed. Arm check-ins are never ranked.</p>
          </section>
        </>
      )}

      <section className="panel">
        <h2>{derived.groups.some(([k]) => !k.startsWith('g') && k !== 'all') ? 'By team and grade' : 'By grade'}</h2>
        <table className="table">
          <thead><tr><th>Group</th><th className="right">Target %</th><th className="right">FB mph</th><th className="right">Up / steady / down</th></tr></thead>
          <tbody>
            {derived.breakdown.map((g) => (
              <tr key={g.key}>
                <td><button className="linklike" onClick={() => setGroup(g.key)}>{g.label}</button><br /><span className="hint">{g.withBullpens} of {g.pitchers} pitchers · {g.scored} pitches</span></td>
                <td className="right">{g.targetPct ?? '–'}{g.targetPct !== null && '%'}</td>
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
                <button className="linkrow" onClick={() => navigate(`/athlete/${a.id}`)}>
                  <span>{displayName(a)}<br /><span className="hint">{p.bullpens} bullpen{p.bullpens === 1 ? '' : 's'}{p.target.recent !== null ? ` · target ${p.target.recent}%` : ''}{p.velo.recent !== null ? ` · ${p.velo.recent} mph top` : ''}</span></span>
                  <TrendPill c={p.target} />
                </button>
              </li>
            );
          })}
        </ul>
        <p className="hint">The pill is target % lately against his own earlier bullpens. Tap a pitcher to open his page with his charts over time.</p>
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
                <button className="pick" onClick={() => navigate(`/athlete/${r.id}`)}>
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

const ord = (n: number) => {
  const r = Number.isInteger(n) ? n : n.toFixed(1);
  if (!Number.isInteger(n)) return `${r} (tie)`;
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${s}`;
};

const GAME_EFFORT = new Set(['100%', 'Game-like']);

function Overview({ derived, byId, progress, standards, onStandards }: {
  standards: VeloStandards;
  onStandards: (v: VeloStandards) => void;
  derived: { overall: ReturnType<typeof rankOverall>; hardest: ReturnType<typeof rankBest>[number] | null; accurate: ReturnType<typeof rankBest>[number] | null };
  byId: Map<string, Athlete>;
  progress: Map<string, PitcherProgress>;
}) {
  const { overall, hardest, accurate } = derived;
  const efforts = new Set(overall.map((r) => r.veloEffort));
  const set = hasStandards(standards);
  const belowGame = overall.some((r) => r.velo !== null && !GAME_EFFORT.has(r.veloEffort));
  const [editing, setEditing] = useState(false);
  return (
    <section className="panel">
      <h2>Quick look</h2>
      <div className="stats">
        <button className="tile" onClick={() => hardest && navigate(`/athlete/${hardest.athleteId}`)} disabled={!hardest}>
          <span>Hardest thrower</span>
          {hardest ? (
            <>
              <strong>{displayName(byId.get(hardest.athleteId)!)}</strong>
              <span>{hardest.value} mph top fastball{progress.get(hardest.athleteId)!.veloAvg !== null && `, ${progress.get(hardest.athleteId)!.veloAvg} average`} · {hardest.n} radar reading{hardest.n === 1 ? '' : 's'}{progress.get(hardest.athleteId)!.veloEffort && ` at ${progress.get(hardest.athleteId)!.veloEffort}`}{hardest.small ? ' · small sample' : ''}</span>
              {progress.get(hardest.athleteId)!.topCheck.check && <span className="check">Check that top: his next best was {progress.get(hardest.athleteId)!.topCheck.next}</span>}
            </>
          ) : <span>Needs 5 radar fastballs</span>}
        </button>
        <button className="tile" onClick={() => accurate && navigate(`/athlete/${accurate.athleteId}`)} disabled={!accurate}>
          <span>Most accurate</span>
          {accurate ? (
            <>
              <strong>{displayName(byId.get(accurate.athleteId)!)}</strong>
              <span>{accurate.value}% on target · {Math.round((accurate.value / 100) * accurate.n)} of {accurate.n} pitches{progress.get(accurate.athleteId)!.zone.recent !== null && ` · zone ${progress.get(accurate.athleteId)!.zone.recent}%`}{accurate.small ? ' · small sample' : ''}</span>
            </>
          ) : <span>Needs one full bullpen</span>}
        </button>
      </div>
      <div className="rank">
        <h3>Best overall</h3>
        {overall.length === 0 ? (
          <p className="hint">Needs pitchers with both radar fastballs and a full bullpen of calls.</p>
        ) : (
          <ol className="plist">
            {overall.map((r, i) => {
              const a = byId.get(r.athleteId)!;
              const newGroup = i === 0 || overall[i - 1].group !== r.group;
              return (
                <li key={r.athleteId} className={newGroup && i > 0 ? 'group-start' : ''}>
                  <button className="pick" onClick={() => navigate(`/athlete/${r.athleteId}`)}>
                    <span className="rank-n">{i + 1}</span>
                    <Photo athlete={a} size={36} />
                    <span className="pname">
                      <strong>{displayName(a)}</strong>
                      <span className="hint">{r.velo !== null ? `${r.velo} mph top${r.veloEffort ? ` at ${r.veloEffort}` : ''}${progress.get(r.athleteId)!.topCheck.check ? ' (check)' : ''}` : 'no radar yet'} · {r.target !== null ? `target ${r.targetHits} of ${r.targetN} (${r.target}%)` : 'no calls yet'}{r.small ? ' · small sample' : ''}</span>
                    </span>
                    {newGroup && <span className="pill">{r.label}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        {editing ? (
          <StandardsForm standards={standards} onSave={(v) => { onStandards(v); setEditing(false); }} onCancel={() => setEditing(false)} />
        ) : (
          <button className="btn small" onClick={() => setEditing(true)}>{set ? 'Change velo standards' : 'Set velo standards'}</button>
        )}
        <p className="hint">{set
          ? `Velocity first, by your standards: varsity starter ${standards.starter ?? 'not set'}, varsity ${standards.varsity ?? 'not set'} mph top fastball. Inside each tier the higher Target % goes first.`
          : 'Velocity first: until you set your standards, pitchers within 2 mph of each other on top fastball share a velo group. Inside a group the higher Target % goes first.'}{belowGame ? ' Most readings so far are below game effort, so tops will read low against a game-speed standard until full-effort bullpens start.' : ''} Uses each pitcher's most recent bullpens (up to 3). Velocity counts fastballs plus pitches with no type tapped. Small sample means under 20 calls or under 5 radar readings. Other pitches will count once they're charted.{efforts.size > 1 ? ' Not everyone\'s latest radar bullpen was at the same effort, so velocity places are rough.' : ''}</p>
      </div>
    </section>
  );
}

/** Team chips appear only once teams are assigned; during evaluation everyone is one staff, by grade. */
function shownGroups(athletes: readonly Athlete[]): Array<[GroupKey, string]> {
  const levels = new Set(athletes.map((a) => a.level).filter(Boolean));
  return GROUPS.filter(([k]) => k === 'all' || k.startsWith('g') || levels.has(k as Athlete['level']));
}

/** The leader from full samples when there is one; otherwise the best small sample, labelled. */
function leader<T extends { small?: boolean }>(rows: T[]): T | null {
  return rows.find((r) => !r.small) ?? rows[0] ?? null;
}

/** The coach types his own cutoffs. Blank stays blank: no numbers are suggested. */
function StandardsForm({ standards, onSave, onCancel }: { standards: VeloStandards; onSave: (v: VeloStandards) => void; onCancel: () => void }) {
  const [starter, setStarter] = useState(standards.starter?.toString() ?? '');
  const [varsity, setVarsity] = useState(standards.varsity?.toString() ?? '');
  const num = (x: string) => { const n = Number(x); return x.trim() && Number.isFinite(n) && n > 0 ? n : null; };
  const bad = (starter.trim() && num(starter) === null) || (varsity.trim() && num(varsity) === null);
  return (
    <div className="private-box">
      <p className="hint">Top fastball at game effort, in mph, that you'd want in your league. Your standard, not a measured one. Leave one blank to skip that tier.</p>
      <div className="two">
        <label>Good enough to start on varsity<input inputMode="decimal" value={starter} onChange={(e) => setStarter(e.target.value)} /></label>
        <label>Good enough to pitch on varsity<input inputMode="decimal" value={varsity} onChange={(e) => setVarsity(e.target.value)} /></label>
      </div>
      {bad && <p className="error">Use a number of mph.</p>}
      <div className="row">
        <button className="btn small primary" disabled={!!bad} onClick={() => onSave({ starter: num(starter), varsity: num(varsity) })}>Save</button>
        <button className="btn small ghost" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
