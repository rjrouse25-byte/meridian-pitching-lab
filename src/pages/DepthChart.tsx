import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db, displayName } from '../db';
import { Photo } from '../components/common';
import { gradeFromGradYear, gradeLabel } from '../lib/grade';
import { boiseDate, prettyDate } from '../lib/bullpen';
import { pitcherProgress, rankOverall, readStandards, type PitcherProgress } from '../lib/progress';
import {
  DEPTH_ROLES,
  DEPTH_TEAMS,
  MAX_SPOTS,
  chartText,
  clearSpot,
  counts,
  draftChart,
  emptyChart,
  neededSpots,
  normalize,
  setBusy,
  type Busy,
  type DepthTeam,
  findSpot,
  moveSpot,
  moveTo,
  placeAt,
  setCount,
  spotLabel,
  withoutMissing,
  type DepthChart as Chart,
  type Spot,
} from '../lib/depth';
import type { Athlete } from '../types';
import type { DepthRole } from '../lib/depth';

// Projected pitching depth chart. The coach places every pitcher; the app only shows his bullpen numbers beside him.
// Arm check-ins and health records are never read here.

function useBoard() {
  return useLiveQuery(async () => {
    const [athletes, sessions, pitches, saved] = await Promise.all([
      db.athletes.filter((a) => !a.archived && !a.staff).toArray(),
      db.sessions.toArray(),
      db.pitches.toArray(),
      db.depth.get('main'),
    ]);
    const progress = new Map<string, PitcherProgress>();
    for (const a of athletes) progress.set(a.id, pitcherProgress(a.id, sessions, pitches, []));
    const rows = rankOverall(athletes.map((a) => a.id), progress, readStandards());
    const place = new Map(rows.map((r, i) => [r.athleteId, i + 1]));
    const info: Info = new Map(rows.map((r) => [r.athleteId, { tier: TIERS.has(r.label) ? r.label : '', small: r.small }]));
    // Best overall order first, then pitchers without enough bullpen data, A to Z.
    athletes.sort((x, y) => (place.get(x.id) ?? Infinity) - (place.get(y.id) ?? Infinity)
      || x.lastName.localeCompare(y.lastName) || x.firstName.localeCompare(y.firstName));
    // First visit: the board opens with a first draft already filled in.
    const fresh = !saved;
    const chart = fresh ? draftChart(emptyChart(), draftInput(athletes, progress, place)) : withoutMissing(normalize(saved), new Set(athletes.map((a) => a.id)));
    return { athletes, progress, place, info, chart, fresh };
  }, []);
}

type Picking = { spot: Spot } | { athleteId: string } | { exact: string } | null;
type View = 'all' | DepthTeam;
type Info = Map<string, { tier: string; small: boolean }>;
const TIERS = new Set(['Varsity starter velo', 'Varsity velo', 'Building velo']);
const SHORT_GRADE: Record<string, string> = { Freshman: 'Fr', Sophomore: 'So', Junior: 'Jr', Senior: 'Sr' };

function draftInput(athletes: Athlete[], progress: Map<string, PitcherProgress>, place: Map<string, number>) {
  return athletes.map((a) => ({
    id: a.id,
    grade: gradeFromGradYear(a.gradYear),
    place: place.get(a.id) ?? null,
    topMph: progress.get(a.id)?.topMph ?? null,
    name: `${a.lastName} ${a.firstName}`,
  }));
}

export function DepthChart() {
  const data = useBoard();
  const [picking, setPicking] = useState<Picking>(null);
  const [copied, setCopied] = useState('');
  const [undo, setUndo] = useState<Chart | null>(null);
  const [view, setViewState] = useState<View>(() => {
    const v = localStorage.getItem('depth-view');
    return v === 'Varsity' || v === 'JV' || v === 'Freshman' ? v : 'all';
  });
  const setView = (v: View) => { setViewState(v); localStorage.setItem('depth-view', v); };
  useEffect(() => { try { window.scrollTo(0, 0); } catch { /* not in tests */ } }, [picking]);
  useEffect(() => { if (data?.fresh) void db.depth.put(data.chart); }, [data]);
  if (!data) return null;
  const { athletes, progress, place, info, chart } = data;
  const byId = new Map(athletes.map((a) => [a.id, a]));
  // Every change starts from the stored board, not the screen's copy, so quick taps never undo each other.
  const edit = (fn: (c: Chart) => Chart) => {
    void db.transaction('rw', db.depth, async () => {
      const stored = await db.depth.get('main');
      await db.depth.put(fn(stored ? normalize(stored) : chart));
    });
  };
  const save = (next: Chart) => edit(() => next);
  // Reads the stored board, not the screen's copy, so a tap made a moment earlier is what Undo brings back.
  const redraft = async () => {
    const current = normalize((await db.depth.get('main')) ?? chart);
    setUndo(current);
    await db.depth.put(draftChart(current, draftInput(athletes, progress, place)));
  };
  const { spots, filled } = counts(chart);
  const unplaced = athletes.filter((a) => !findSpot(chart, a.id));
  const charted = athletes.filter((a) => (progress.get(a.id)?.bullpens ?? 0) > 0).length;
  const line = (a: Athlete) => numbersLine(a, progress.get(a.id), place.get(a.id));

  const share = async () => {
    const text = chartText(chart, (id) => (byId.get(id) ? displayName(byId.get(id)!) : 'open'), prettyDate(boiseDate()));
    try {
      if (navigator.share) { await navigator.share({ text }); setCopied('Shared'); return; }
    } catch { /* closed the share sheet: fall back to copy */ }
    try { await navigator.clipboard.writeText(text); setCopied('Copied. Paste it into a text to your coaches.'); }
    catch { setCopied('Copy did not work on this phone.'); }
  };

  if (picking) {
    if ('athleteId' in picking) {
      const id = picking.athleteId;
      return (
        <MoveSheet athlete={byId.get(id)!} chart={chart} line={line(byId.get(id)!)}
          onMove={(team, role) => { edit((c) => moveTo(c, id, team, role)); setPicking(null); }}
          onRemove={() => { edit((c) => { const s = findSpot(c, id); return s ? clearSpot(c, s) : c; }); setPicking(null); }}
          onExact={() => setPicking({ exact: id })}
          onCancel={() => setPicking(null)} />
      );
    }
    return 'spot' in picking ? (
      <PickPitcher spot={picking.spot} chart={chart} athletes={athletes} line={line} info={info}
        onPick={(id) => { edit((c) => placeAt(c, picking.spot, id)); setPicking(null); }}
        onClear={() => { edit((c) => clearSpot(c, picking.spot)); setPicking(null); }}
        onCancel={() => setPicking(null)} />
    ) : (
      <PickSpot athlete={byId.get(picking.exact)!} chart={chart} byId={byId}
        onPick={(s) => { edit((c) => placeAt(c, s, picking.exact)); setPicking(null); }}
        onCancel={() => setPicking(null)} />
    );
  }

  const teams = view === 'all' ? DEPTH_TEAMS : [view];

  return (
    <div>
      <header className="page-head">
        <h1>Depth chart</h1>
        <button className="btn small" onClick={() => void redraft()}>Redo draft</button>
      </header>
      {undo && (
        <div className="row"><span className="hint">Draft redone.</span><button className="btn small ghost" onClick={() => { save(undo); setUndo(null); }}>Undo</button></div>
      )}

      <div className="depth-levels" role="group" aria-label="Levels">
        {DEPTH_TEAMS.map((t) => {
          const all = DEPTH_ROLES.flatMap(([r]) => chart.teams[t][r]);
          return (
            <button key={t} className={`depth-level ${view === t ? 'on' : ''}`} onClick={() => setView(view === t ? 'all' : t)} aria-pressed={view === t}>
              <strong>{t}</strong>
              <span>{all.filter(Boolean).length} of {all.length}</span>
            </button>
          );
        })}
      </div>
      <p className="count">
        {view === 'all' ? `${filled} of ${spots} spots filled · ` : ''}{unplaced.length ? `${unplaced.length} not placed` : 'every pitcher placed'}
        {charted < athletes.length && ` · ${charted} of ${athletes.length} have a charted bullpen`}
      </p>

      {teams.map((team) => (
        <section key={team} className="panel depth-team">
          <h2>{team}</h2>
          {DEPTH_ROLES.map(([role, label, short]) => {
            const list = chart.teams[team][role];
            return (
              <div key={role} className="depth-role">
                <div className="depth-role-head">
                  <h3>{label}</h3>
                  <div className="stepper small" role="group" aria-label={`${team} ${label.toLowerCase()} spots`}>
                    <button className="btn small" aria-label={`Fewer ${team} ${label.toLowerCase()}`} disabled={list.length === 0}
                      onClick={() => edit((c) => setCount(c, team, role, c.teams[team][role].length - 1))}>−</button>
                    <strong aria-live="polite">{list.length}</strong>
                    <button className="btn small" aria-label={`More ${team} ${label.toLowerCase()}`} disabled={list.length >= MAX_SPOTS}
                      onClick={() => edit((c) => setCount(c, team, role, c.teams[team][role].length + 1))}>+</button>
                  </div>
                </div>
                {list.map((id, index) => {
                  const spot = { team, role, index };
                  const a = id ? byId.get(id) : undefined;
                  return (
                    <div key={index} className={`depth-spot ${a ? '' : 'open'}`}>
                      <span className="depth-tag">{short}{index + 1}</span>
                      {a ? (
                        <>
                          <button className="depth-who" onClick={() => setPicking({ athleteId: a.id })} aria-label={`${spotLabel(spot)}: ${displayName(a)}. Move`}>
                            <Photo athlete={a} size={40} />
                            <span className="depth-text">
                              <strong>{displayName(a)}</strong>
                              <span className="hint">{line(a)}</span>
                              <Tags info={info.get(a.id)} />
                            </span>
                          </button>
                          <span className="depth-moves">
                            <button className="btn small ghost" aria-label={`Move ${displayName(a)} up`} disabled={index === 0} onClick={() => edit((c) => moveSpot(c, spot, -1))}>↑</button>
                            <button className="btn small ghost" aria-label={`Move ${displayName(a)} down`} disabled={index === list.length - 1} onClick={() => edit((c) => moveSpot(c, spot, 1))}>↓</button>
                          </span>
                        </>
                      ) : (
                        <button className="depth-who" onClick={() => setPicking({ spot })}>
                          <span className="depth-text"><strong>Choose pitcher</strong></span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
          <details className="depth-schedule">
            <summary>{needLine(chart.busy[team])}</summary>
            <BusyRow label="Busiest 4 days" value={chart.busy[team].four} team={team} onStep={(d) => edit((c) => setBusy(c, team, 'four', c.busy[team].four + d))} />
            <BusyRow label="Busiest 7 days" value={chart.busy[team].seven} team={team} onStep={(d) => edit((c) => setBusy(c, team, 'seven', c.busy[team].seven + d))} />
            <p className="hint">Games from the {chart.busy[team].source}. Changing these resizes {team}.</p>
          </details>
        </section>
      ))}

      {unplaced.length > 0 && (
        <section className="panel">
          <h2>Not placed ({unplaced.length})</h2>
          {unplaced.map((a) => (
            <button key={a.id} className="depth-who row-pick" onClick={() => setPicking({ athleteId: a.id })}>
              <Photo athlete={a} size={40} />
              <span className="depth-text">
                <strong>{displayName(a)}</strong>
                <span className="hint">{line(a)}</span>
                <Tags info={info.get(a.id)} />
              </span>
            </button>
          ))}
        </section>
      )}

      <div className="row no-print">
        <button className="btn" onClick={() => void share()} disabled={filled === 0}>Send to coaches</button>
        <button className="btn" onClick={() => window.print()}>Print</button>
      </div>
      {copied && <p className="hint" role="status">{copied}</p>}
      <details className="hint">
        <summary>How the counts and the draft are set</summary>
        <p>{chart.draftedAt ? `First draft made ${prettyDate(chart.draftedAt.slice(0, 10))}. ` : ''}Every spot is yours to change, and roles stay open as pitchers develop.</p>
        <p>Schedules (MaxPreps, read Dec 19, 2026): varsity uses the posted 2027 schedule, with 3 games on Apr 6 to 8 and 4 games in 7 days twice (Mar 10 to 16, Apr 20 to 26). JV and freshman 2027 schedules are not posted yet, so their 2026 schedules stand in: JV had 4 games Apr 20 to 24, freshman 5 games Mar 23 to 28 with a Saturday doubleheader.</p>
        <p>Starters: one for each game in the busiest 4 days, plus a spare for rainouts and doubleheaders. Under the 2027 IDHSAA rest chart a start of 50 or more pitches costs 2 to 3 full days off (varsity before April 2: 50 to 70 pitches 2 days, 71 to 88 3 days; JV and freshman: 29 to 49 2 days, 50 to 70 3 days), so nobody starts twice in 4 days.</p>
        <p>Relief: about two relief outings per game. Each reliever takes at most two in 7 days, kept under the no-rest line (28 pitches before April 2) and never three days running, so relief arms equal games in the busiest 7 days. One of them is the closer. A pitcher who throws on two levels combines his counts and uses the varsity rest chart.</p>
        <p>Draft: Best overall order (your velo standards, then Target %) fills varsity first, then JV, then freshman. The best-placed start, the hardest remaining fastball closes, the rest relieve. Pitchers with no charted pitches go by grade: juniors and seniors toward varsity, sophomores JV, freshmen the freshman team, which only takes freshmen. Nobody is left off: a full level gets another reliever spot.</p>
        <p>Numbers are recent bullpens only: top fastball at the effort shown and Target % with how many pitches they rest on. Arm check-ins never appear here.</p>
      </details>
    </div>
  );
}

function Tags({ info }: { info?: { tier: string; small: boolean } }) {
  if (!info || (!info.tier && !info.small)) return null;
  return (
    <span className="depth-tags">
      {info.tier && <span className={`pill ${info.tier === 'Varsity starter velo' ? 'ok' : ''}`}>{info.tier}</span>}
      {info.small && <span className="pill warn">small sample</span>}
    </span>
  );
}

function needLine(b: Busy): string {
  const n = neededSpots(b);
  if (!b.seven) return 'No games set.';
  return `Schedule: ${b.four} games in 4 days, ${b.seven} in 7. Needs ${n.starters} starters, ${n.closers} closer, ${n.relievers} relievers.`;
}

function BusyRow({ label, value, team, onStep }: { label: string; value: number; team: DepthTeam; onStep: (d: -1 | 1) => void }) {
  return (
    <div className="depth-role-head">
      <span>{label}</span>
      <div className="stepper" role="group" aria-label={`${team} ${label.toLowerCase()}`}>
        <button className="btn small" aria-label={`Fewer games, ${team} ${label.toLowerCase()}`} disabled={value <= 0} onClick={() => onStep(-1)}>−</button>
        <strong>{value}</strong>
        <button className="btn small" aria-label={`More games, ${team} ${label.toLowerCase()}`} disabled={value >= 10} onClick={() => onStep(1)}>+</button>
      </div>
    </div>
  );
}

/** Grade, hand and the recent bullpen numbers with their counts. */
export function numbersLine(a: Athlete, p: PitcherProgress | undefined, place: number | undefined): string {
  const grade = gradeLabel(a.gradYear);
  const bits = [SHORT_GRADE[grade] ?? grade, a.throws ? `${a.throws}HP` : ''].filter(Boolean);
  if (place) bits.unshift(`#${place}`);
  if (!p || p.points.length === 0) return [...bits, 'nothing charted yet'].join(' · ');
  if (p.topMph !== null) bits.push(`${p.topMph} mph${p.veloEffort ? ` at ${p.veloEffort}` : ''}`);
  if (p.target.recent !== null) bits.push(`${p.target.recent}% target of ${p.target.recentN}`);
  return bits.join(' · ');
}

function PickPitcher({ spot, chart, athletes, line, info, onPick, onClear, onCancel }: {
  spot: Spot; chart: Chart; athletes: Athlete[]; line: (a: Athlete) => string; info: Info;
  onPick: (id: string) => void; onClear: () => void; onCancel: () => void;
}) {
  const current = chart.teams[spot.team][spot.role][spot.index];
  const others = athletes.filter((a) => a.id !== current);
  const open = others.filter((a) => !findSpot(chart, a.id));
  const placed = others.filter((a) => findSpot(chart, a.id));
  const row = (a: Athlete, note = '') => (
    <button key={a.id} className="depth-who row-pick" onClick={() => onPick(a.id)}>
      <Photo athlete={a} size={40} />
      <span className="depth-text">
        <strong>{displayName(a)}</strong>
        <span className="hint">{line(a)}</span>
        <Tags info={info.get(a.id)} />
        {note && <span className="hint depth-note">{note}</span>}
      </span>
    </button>
  );
  return (
    <div>
      <header className="page-head">
        <h1>{spotLabel(spot)}</h1>
        <button className="btn small" onClick={onCancel}>Back</button>
      </header>
      {current && <button className="btn" onClick={onClear}>Leave this spot open</button>}
      <h2>Not placed</h2>
      {open.length ? open.map((a) => row(a)) : <p className="hint">Everyone has a spot. Pick from below to move someone.</p>}
      {placed.length > 0 && <h2>Already on the board</h2>}
      {placed.map((a) => {
        const from = findSpot(chart, a.id)!;
        return row(a, current ? `Swaps with ${spotLabel(from)}` : `Moves from ${spotLabel(from)}`);
      })}
    </div>
  );
}

const ROLE_WORD: Record<DepthRole, string> = { starters: 'Starter', closers: 'Closer', relievers: 'Reliever' };

function MoveSheet({ athlete, chart, line, onMove, onRemove, onExact, onCancel }: {
  athlete: Athlete; chart: Chart; line: string;
  onMove: (team: DepthTeam, role: DepthRole) => void; onRemove: () => void; onExact: () => void; onCancel: () => void;
}) {
  const now = findSpot(chart, athlete.id);
  const grade = gradeFromGradYear(athlete.gradYear);
  return (
    <div>
      <header className="page-head">
        <h1>{displayName(athlete)}</h1>
        <button className="btn small" onClick={onCancel}>Back</button>
      </header>
      <p className="hint">{line}</p>
      <p className="count">{now ? `Now ${spotLabel(now)}. ` : 'Not placed. '}Tap where he goes.</p>
      <div className="move-grid" role="group" aria-label="Move to">
        <span />
        {DEPTH_ROLES.map(([r]) => <span key={r} className="move-col">{ROLE_WORD[r]}</span>)}
        {DEPTH_TEAMS.map((team) => {
          const blocked = team === 'Freshman' && grade !== null && grade !== 9;
          return [
            <span key={team} className="move-row">{team}</span>,
            ...DEPTH_ROLES.map(([r]) => {
              const here = now?.team === team && now.role === r;
              return (
                <button key={team + r} className={`btn move-cell ${here ? 'on' : ''}`} disabled={blocked || here}
                  aria-label={`${team} ${ROLE_WORD[r].toLowerCase()}`} onClick={() => onMove(team, r)}>
                  {here ? 'Here' : (() => { const l = chart.teams[team][r]; const open = l.filter((x) => !x).length; return open ? `${open} open` : 'Add spot'; })()}
                </button>
              );
            }),
          ];
        })}
      </div>
      {grade !== null && grade !== 9 && <p className="hint">Freshman team is freshmen only.</p>}
      <p className="hint">He takes the first open spot there; if it is full, a spot is added. The arrows on the board set the order.</p>
      <div className="row">
        <button className="btn" onClick={onExact}>Pick an exact spot</button>
        {now && <button className="btn ghost" onClick={onRemove}>Take off the board</button>}
      </div>
    </div>
  );
}

function PickSpot({ athlete, chart, byId, onPick, onCancel }: {
  athlete: Athlete; chart: Chart; byId: Map<string, Athlete>; onPick: (s: Spot) => void; onCancel: () => void;
}) {
  return (
    <div>
      <header className="page-head">
        <h1>{displayName(athlete)}</h1>
        <button className="btn small" onClick={onCancel}>Back</button>
      </header>
      <p className="hint">Choose his spot. A filled spot sends that pitcher back to Not placed.</p>
      {DEPTH_TEAMS.map((team) => (
        <section key={team} className="panel">
          <h2>{team}</h2>
          <div className="chips">
            {DEPTH_ROLES.flatMap(([role, , short]) => chart.teams[team][role].map((id, index) => {
              const who = id ? byId.get(id) : undefined;
              return (
                <button key={`${role}${index}`} className={`chip ${who ? '' : 'on'}`} onClick={() => onPick({ team, role, index })}>
                  {short}{index + 1}{who ? ` (${who.preferredName || who.firstName} ${who.lastName.charAt(0)}.)` : ' open'}
                </button>
              );
            }))}
          </div>
        </section>
      ))}
    </div>
  );
}
