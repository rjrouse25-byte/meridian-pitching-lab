import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db, displayName } from '../db';
import { Photo, navigate } from '../components/common';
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
  placeAt,
  setCount,
  spotLabel,
  withoutMissing,
  type DepthChart as Chart,
  type Spot,
} from '../lib/depth';
import type { Athlete } from '../types';

// Projected pitching depth chart. The coach places every pitcher; the app only shows his bullpen numbers beside him.
// Arm check-ins and health records are never read here.

function useBoard() {
  return useLiveQuery(async () => {
    const [athletes, sessions, pitches, saved] = await Promise.all([
      db.athletes.filter((a) => !a.archived).toArray(),
      db.sessions.toArray(),
      db.pitches.toArray(),
      db.depth.get('main'),
    ]);
    const progress = new Map<string, PitcherProgress>();
    for (const a of athletes) progress.set(a.id, pitcherProgress(a.id, sessions, pitches, []));
    const place = new Map(rankOverall(athletes.map((a) => a.id), progress, readStandards()).map((r, i) => [r.athleteId, i + 1]));
    // Best overall order first, then pitchers without enough bullpen data, A to Z.
    athletes.sort((x, y) => (place.get(x.id) ?? Infinity) - (place.get(y.id) ?? Infinity)
      || x.lastName.localeCompare(y.lastName) || x.firstName.localeCompare(y.firstName));
    // First visit: the board opens with a first draft already filled in.
    const fresh = !saved;
    const chart = fresh ? draftChart(emptyChart(), draftInput(athletes, progress, place)) : withoutMissing(normalize(saved), new Set(athletes.map((a) => a.id)));
    return { athletes, progress, place, chart, fresh };
  }, []);
}

type Picking = { spot: Spot } | { athleteId: string } | null;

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
  useEffect(() => { try { window.scrollTo(0, 0); } catch { /* not in tests */ } }, [picking]);
  useEffect(() => { if (data?.fresh) void db.depth.put(data.chart); }, [data]);
  if (!data) return null;
  const { athletes, progress, place, chart } = data;
  const redraft = () => { setUndo(chart); save(draftChart(chart, draftInput(athletes, progress, place))); };
  const byId = new Map(athletes.map((a) => [a.id, a]));
  const save = (next: Chart) => { void db.depth.put(next); };
  const { spots, filled } = counts(chart);
  const unplaced = athletes.filter((a) => !findSpot(chart, a.id));
  const charted = athletes.filter((a) => (progress.get(a.id)?.bullpens ?? 0) > 0).length;

  const share = async () => {
    const text = chartText(chart, (id) => (byId.get(id) ? displayName(byId.get(id)!) : 'open'), prettyDate(boiseDate()));
    try {
      if (navigator.share) { await navigator.share({ text }); setCopied('Shared'); return; }
    } catch { /* closed the share sheet: fall back to copy */ }
    try { await navigator.clipboard.writeText(text); setCopied('Copied. Paste it into a text to your coaches.'); }
    catch { setCopied('Copy did not work on this phone.'); }
  };

  if (picking) {
    return 'spot' in picking ? (
      <PickPitcher spot={picking.spot} chart={chart} athletes={athletes} progress={progress} place={place}
        onPick={(id) => { save(placeAt(chart, picking.spot, id)); setPicking(null); }}
        onClear={() => { save(clearSpot(chart, picking.spot)); setPicking(null); }}
        onCancel={() => setPicking(null)} />
    ) : (
      <PickSpot athlete={byId.get(picking.athleteId)!} chart={chart} byId={byId}
        onPick={(s) => { save(placeAt(chart, s, picking.athleteId)); setPicking(null); }}
        onCancel={() => setPicking(null)} />
    );
  }

  return (
    <div>
      <header className="page-head">
        <h1>Depth chart</h1>
        <button className="btn small" onClick={() => navigate('/progress')}>Stats</button>
      </header>
      <p className="draft-note">
        {chart.draftedAt ? `First draft from bullpen numbers and grade, made ${prettyDate(chart.draftedAt.slice(0, 10))}. ` : 'Projected. '}
        Every spot is yours to change, and roles stay open as pitchers develop.
        {charted < athletes.length && ` ${charted} of ${athletes.length} pitchers have a charted bullpen so far, so most spots are still a guess.`}
      </p>
      <div className="row">
        <button className="btn small" onClick={redraft}>Redo first draft</button>
        {undo && <button className="btn small ghost" onClick={() => { save(undo); setUndo(null); }}>Undo redo</button>}
      </div>
      <p className="count">{filled} of {spots} spots filled · {unplaced.length} pitcher{unplaced.length === 1 ? '' : 's'} not placed</p>

      {DEPTH_TEAMS.map((team) => (
        <section key={team} className="panel depth-team">
          <h2>{team}</h2>
          <BusyRow label="Busiest 4 days" value={chart.busy[team].four} team={team} onSet={(n) => save(setBusy(chart, team, 'four', n))} />
          <BusyRow label="Busiest 7 days" value={chart.busy[team].seven} team={team} onSet={(n) => save(setBusy(chart, team, 'seven', n))} />
          <p className="hint">{needLine(chart.busy[team])}</p>
          {DEPTH_ROLES.map(([role, label, short]) => {
            const list = chart.teams[team][role];
            return (
              <div key={role} className="depth-role">
                <div className="depth-role-head">
                  <h3>{label}</h3>
                  <div className="stepper" role="group" aria-label={`${team} ${label.toLowerCase()} spots`}>
                    <button className="btn small" aria-label={`Fewer ${team} ${label.toLowerCase()}`} disabled={list.length === 0}
                      onClick={() => save(setCount(chart, team, role, list.length - 1))}>−</button>
                    <strong aria-live="polite">{list.length}</strong>
                    <button className="btn small" aria-label={`More ${team} ${label.toLowerCase()}`} disabled={list.length >= MAX_SPOTS}
                      onClick={() => save(setCount(chart, team, role, list.length + 1))}>+</button>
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
                          <button className="depth-who" onClick={() => setPicking({ spot })} aria-label={`${spotLabel(spot)}: ${displayName(a)}. Change`}>
                            <Photo athlete={a} size={44} />
                            <span className="depth-text">
                              <strong>{displayName(a)}</strong>
                              <span className="hint">{numbersLine(a, progress.get(a.id), place.get(a.id))}</span>
                            </span>
                          </button>
                          <span className="depth-moves">
                            <button className="btn small ghost" aria-label={`Move ${displayName(a)} up`} disabled={index === 0} onClick={() => save(moveSpot(chart, spot, -1))}>↑</button>
                            <button className="btn small ghost" aria-label={`Move ${displayName(a)} down`} disabled={index === list.length - 1} onClick={() => save(moveSpot(chart, spot, 1))}>↓</button>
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
        </section>
      ))}

      <section className="panel">
        <h2>Not placed ({unplaced.length})</h2>
        {unplaced.length === 0 ? <p className="hint">Every pitcher has a spot.</p> : (
          <>
            <p className="hint">Best overall order first. Tap one to give him a spot.</p>
            {unplaced.map((a) => (
              <button key={a.id} className="depth-who row-pick" onClick={() => setPicking({ athleteId: a.id })}>
                <Photo athlete={a} size={44} />
                <span className="depth-text">
                  <strong>{displayName(a)}</strong>
                  <span className="hint">{numbersLine(a, progress.get(a.id), place.get(a.id))}</span>
                </span>
              </button>
            ))}
          </>
        )}
      </section>

      <div className="row no-print">
        <button className="btn" onClick={() => void share()} disabled={filled === 0}>Send to coaches</button>
        <button className="btn" onClick={() => window.print()}>Print</button>
      </div>
      {copied && <p className="hint" role="status">{copied}</p>}
      <details className="hint">
        <summary>How the counts and the draft are set</summary>
        <p>Schedules (MaxPreps, read Dec 19, 2026): varsity uses the posted 2027 schedule, with 3 games on Apr 6 to 8 and 4 games in 7 days twice (Mar 10 to 16, Apr 20 to 26). JV and freshman 2027 schedules are not posted yet, so their 2026 schedules stand in: JV had 4 games Apr 20 to 24, freshman 5 games Mar 23 to 28 with a Saturday doubleheader.</p>
        <p>Starters: one for each game in the busiest 4 days, plus a spare for rainouts and doubleheaders. Under the 2027 IDHSAA rest chart a start of 50 or more pitches costs 2 to 3 full days off (varsity before April 2: 50 to 70 pitches 2 days, 71 to 88 3 days; JV and freshman: 29 to 49 2 days, 50 to 70 3 days), so nobody starts twice in 4 days.</p>
        <p>Relief: about two relief outings per game. Each reliever takes at most two in 7 days, kept under the no-rest line (28 pitches before April 2) and never three days running, so relief arms equal games in the busiest 7 days. One of them is the closer. A pitcher who throws on two levels combines his counts and uses the varsity rest chart.</p>
        <p>Draft: pitchers with a Best overall place fill varsity first, then JV, then freshman. The best-placed are starters, the hardest remaining fastball closes, the rest relieve. Pitchers without enough bullpen data go by grade: juniors and seniors toward varsity, sophomores JV, freshmen the freshman team, which only takes freshmen. Nobody is left off: a full level gets another reliever spot.</p>
      </details>
      <p className="hint">Numbers are recent bullpens only: top fastball at the effort shown and Target % with how many pitches they rest on. Arm check-ins never appear here.</p>
    </div>
  );
}

function needLine(b: Busy): string {
  const n = neededSpots(b);
  if (!b.seven) return 'No games set.';
  return `Needs ${n.starters} starters, ${n.closers} closer and ${n.relievers} relievers. Games from the ${b.source}.`;
}

function BusyRow({ label, value, team, onSet }: { label: string; value: number; team: DepthTeam; onSet: (n: number) => void }) {
  return (
    <div className="depth-role-head">
      <span>{label}</span>
      <div className="stepper" role="group" aria-label={`${team} ${label.toLowerCase()}`}>
        <button className="btn small" aria-label={`Fewer games, ${team} ${label.toLowerCase()}`} disabled={value <= 0} onClick={() => onSet(value - 1)}>−</button>
        <strong>{value}</strong>
        <button className="btn small" aria-label={`More games, ${team} ${label.toLowerCase()}`} disabled={value >= 10} onClick={() => onSet(value + 1)}>+</button>
      </div>
    </div>
  );
}

/** Grade, hand and the recent bullpen numbers with their counts. */
export function numbersLine(a: Athlete, p: PitcherProgress | undefined, place: number | undefined): string {
  const bits = [gradeLabel(a.gradYear), a.throws ? `${a.throws}HP` : ''].filter(Boolean);
  if (!p || p.bullpens === 0) return [...bits, 'no bullpen charted yet'].join(' · ');
  if (place) bits.push(`overall ${place}`);
  if (p.topMph !== null) bits.push(`top FB ${p.topMph} (${p.velo.recentN} on radar${p.veloEffort ? `, ${p.veloEffort}` : ''})`);
  if (p.target.recent !== null) bits.push(`Target ${p.target.recent}% of ${p.target.recentN}`);
  bits.push(`${p.bullpens} bullpen${p.bullpens === 1 ? '' : 's'}`);
  return bits.join(' · ');
}

function PickPitcher({ spot, chart, athletes, progress, place, onPick, onClear, onCancel }: {
  spot: Spot; chart: Chart; athletes: Athlete[]; progress: Map<string, PitcherProgress>; place: Map<string, number>;
  onPick: (id: string) => void; onClear: () => void; onCancel: () => void;
}) {
  const current = chart.teams[spot.team][spot.role][spot.index];
  const others = athletes.filter((a) => a.id !== current);
  const open = others.filter((a) => !findSpot(chart, a.id));
  const placed = others.filter((a) => findSpot(chart, a.id));
  const row = (a: Athlete, note = '') => (
    <button key={a.id} className="depth-who row-pick" onClick={() => onPick(a.id)}>
      <Photo athlete={a} size={44} />
      <span className="depth-text">
        <strong>{displayName(a)}</strong>
        <span className="hint">{numbersLine(a, progress.get(a.id), place.get(a.id))}</span>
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
