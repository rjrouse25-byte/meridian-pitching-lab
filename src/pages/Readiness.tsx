import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, displayName } from '../db';
import { Photo, navigate } from '../components/common';
import { boiseDate, prettyDate } from '../lib/bullpen';
import { findSpot, normalize, type DepthChart } from '../lib/depth';
import { fullLength, legalMax, readiness, type GameTeam, type Readiness as R } from '../lib/readiness';
import type { Athlete } from '../types';
import { pullReports, surveyKey, surveyLink } from '../lib/survey';

const STATE_ORDER: Record<R['state'], number> = { stopped: 0, holding: 1, 'catch-play': 2, building: 3, full: 4 };

/** Varsity or sub-varsity: the depth chart first, then his level. A blank level counts as sub-varsity, the lower limit. */
function teamOf(a: Athlete, depth: DepthChart | undefined): { team: GameTeam; from: string } {
  const spot = depth ? findSpot(normalize(depth), a.id) : null;
  if (spot) return { team: spot.team === 'Varsity' ? 'Varsity' : 'Sub-varsity', from: `${spot.team} on the depth chart` };
  if (a.level === 'Varsity') return { team: 'Varsity', from: 'his level' };
  if (a.level) return { team: 'Sub-varsity', from: 'his level' };
  return { team: 'Sub-varsity', from: 'no level set, so the lower limit' };
}

async function loadOne(a: Athlete, today: string, depth: DepthChart | undefined) {
  const [sessions, pitches, other, checkins, concerns, intakes] = await Promise.all([
    db.sessions.where('athleteId').equals(a.id).toArray(),
    db.pitches.where('athleteId').equals(a.id).toArray(),
    db.otherThrows.where('athleteId').equals(a.id).toArray(),
    db.checkins.where('athleteId').equals(a.id).toArray(),
    db.concerns.where('athleteId').equals(a.id).toArray(),
    db.intakes.where('athleteId').equals(a.id).toArray(),
  ]);
  const { team, from } = teamOf(a, depth);
  return { athlete: a, team, teamFrom: from, r: readiness({ today, team, sessions, pitches, other, checkins, concerns, intakes }) };
}

/** Built so far against full game length, with the early-season limit and the next step marked. */
export function ReadinessBar({ r, team }: { r: R; team: GameTeam }) {
  const full = fullLength(team);
  const early = legalMax(team, '2027-03-10');
  const pct = (n: number) => `${Math.min(100, (n / full) * 100)}%`;
  return (
    <div className="rbar" role="img" aria-label={`Built to ${r.built} of ${full} pitches`}>
      <div className={`rbar-fill ${r.state}`} style={{ width: pct(r.built) }} />
      {r.next && r.next.pitches > r.built && <div className="rbar-next" style={{ left: pct(r.built), width: `calc(${pct(r.next.pitches)} - ${pct(r.built)})` }} />}
      <div className="rbar-tick" style={{ left: pct(early) }} title={`Game limit until April 1: ${early}`} />
    </div>
  );
}

export function Readiness() {
  const today = boiseDate();
  const rows = useLiveQuery(async () => {
    const [athletes, depth] = await Promise.all([db.athletes.filter((a) => !a.archived).toArray(), db.depth.get('main')]);
    const out = await Promise.all(athletes.map((a) => loadOne(a, today, depth)));
    return out.sort((x, y) => (x.team === y.team ? 0 : x.team === 'Varsity' ? -1 : 1)
      || STATE_ORDER[x.r.state] - STATE_ORDER[y.r.state]
      || y.r.built - x.r.built
      || x.athlete.lastName.localeCompare(y.athlete.lastName));
  }, [today]);

  return (
    <div>
      <header className="page-head">
        <button className="btn ghost" onClick={() => navigate('/progress')}>Stats</button>
        <h1>Game readiness</h1>
      </header>
      <p className="hint">
        How far each pitcher has built toward a full game: the most pitches he has thrown in one day in the last two weeks,
        against his level's season limit (varsity 110, sub-varsity 85). The line marks the limit until April 1 (88 and 70).
        Pain or an open concern stops the build. Nothing here is a clearance.
      </p>
      <SurveyPanel />
      {!rows ? <p>Loading…</p> : rows.length === 0 ? <p className="empty">No pitchers yet.</p> : (
        <ul className="rlist">
          {rows.map(({ athlete: a, team, r }) => (
            <li key={a.id}>
              <a href={`#/readiness/${encodeURIComponent(a.id)}`} className="rrow">
                <Photo athlete={a} size={40} />
                <div className="grow">
                  <div className="rrow-top">
                    <strong>{displayName(a)}</strong>
                    <span className={`rstate ${r.state}`}>{r.headline}</span>
                  </div>
                  <ReadinessBar r={r} team={team} />
                  <div className="hint">
                    {team} · built to {r.built} of {r.target}
                    {r.next ? ` · next ${r.next.pitches} on ${prettyDate(r.next.date)}` : ''}
                  </div>
                </div>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const OUTING_KINDS = ['Live hitters', 'Simulated game', 'Game', 'Bullpen not charted'];

export function ReadinessDetail({ id }: { id: string }) {
  const today = boiseDate();
  const data = useLiveQuery(async () => {
    const [a, depth] = await Promise.all([db.athletes.get(id), db.depth.get('main')]);
    return a ? loadOne(a, today, depth) : null;
  }, [id, today]);
  const [date, setDate] = useState(today);
  const [count, setCount] = useState('');
  const [kind, setKind] = useState(OUTING_KINDS[0]);
  const [msg, setMsg] = useState('');

  if (data === undefined) return <p>Loading…</p>;
  if (data === null) return <p className="empty">Pitcher not found. <a href="#/readiness">Back</a></p>;
  const { athlete: a, team, teamFrom, r } = data;

  async function addOuting() {
    const n = Number(count);
    if (!Number.isInteger(n) || n < 1 || n > 150) { setMsg('Enter the pitches he threw, 1 to 150.'); return; }
    if (date > today) { setMsg('That date has not happened yet.'); return; }
    await db.otherThrows.add({ athleteId: id, date, kind: 'outing', count: n, note: kind, at: new Date().toISOString() });
    setCount('');
    setMsg(`Saved: ${n} pitches, ${kind.toLowerCase()}, ${prettyDate(date)}.`);
  }

  async function addCatch() {
    await db.otherThrows.add({ athleteId: id, date: today, kind: 'catch', count: 0, note: 'Throwing day', at: new Date().toISOString() });
    setMsg('Saved a throwing day for today.');
  }

  return (
    <div>
      <header className="page-head">
        <button className="btn ghost" onClick={() => navigate('/readiness')}>All pitchers</button>
        <h1>{displayName(a)}</h1>
      </header>

      <section className="panel">
        <h2>Game readiness <span className={`rstate ${r.state}`}>{r.headline}</span></h2>
        <ReadinessBar r={r} team={team} />
        <table className="table rfacts">
          <tbody>
            <tr><td>Built to</td><td><strong>{r.built}</strong> pitches{r.builtDate ? ` on ${prettyDate(r.builtDate)}` : ''} <span className="tag">counted</span></td></tr>
            <tr><td>Full game</td><td>{r.target} pitches ({team}, from {teamFrom}) <span className="tag">IDHSAA limit</span></td></tr>
            <tr><td>Game limit today</td><td>{r.legalToday} pitches</td></tr>
            <tr><td>Throwing days, last 7</td><td>{r.throwingDays7} <span className="tag">recorded only</span></td></tr>
            {r.next && <tr><td>Next outing</td><td><strong>{r.next.pitches}</strong> pitches, {prettyDate(r.next.date)} or later <span className="tag">rule</span></td></tr>}
          </tbody>
        </table>
        {r.reasons.length > 0 && <ul className="reasons">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>}
      </section>

      <section className="panel">
        <h2>Next 7 days</h2>
        <ul className="rweek">
          {r.week.map((d) => (
            <li key={d.date} className={d.kind}><span className="rweek-day">{prettyDate(d.date)}</span> {d.text}</li>
          ))}
        </ul>
        <p className="hint">Every throwing day starts with the arm check-in. Pain means no throwing and the athletic trainer.</p>
      </section>

      {r.roadmap.length > 0 && (
        <section className="panel">
          <h2>Road to full length</h2>
          <p className="hint">Earliest dates if every outing feels fine. A step only happens after the last one did. Missed time is repeated, never made up.</p>
          <table className="table rroad">
            <tbody>
              {r.roadmap.map((m) => (
                <tr key={m.date + m.pitches}><td>{prettyDate(m.date)}</td><td><strong>{m.pitches}</strong> pitches</td></tr>
              ))}
            </tbody>
          </table>
          {r.fullBy && <p><strong>Full length, earliest:</strong> {prettyDate(r.fullBy)}</p>}
        </section>
      )}

      <section className="panel">
        <h2>Add throwing the app didn't chart</h2>
        <div className="row">
          <button className="btn" onClick={addCatch}>He threw today (catch play)</button>
        </div>
        <div className="row">
          <label>Outing <select value={kind} onChange={(e) => setKind(e.target.value)}>{OUTING_KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
          <label>Date <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></label>
          <label>Pitches <input inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} size={4} /></label>
          <button className="btn primary" onClick={addOuting}>Save outing</button>
        </div>
        {msg && <p className="saved" role="status">{msg}</p>}
      </section>
    </div>
  );
}

/** The weekly throwing check players open from GameChanger. Their answers land here on their own. */
function SurveyPanel() {
  const [link, setLink] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const base = window.location.href.split('#')[0];
  const has = !!surveyKey();
  async function get(fresh = false) {
    setMsg('');
    try {
      const l = await surveyLink(db, base, fresh);
      setLink(l);
      if (navigator.share) await navigator.share({ title: 'Throwing check', text: 'Tap the days you threw this week:', url: l }).catch(() => undefined);
      else if (navigator.clipboard) { await navigator.clipboard.writeText(l); setMsg('Link copied. Paste it into a GameChanger message.'); }
    } catch {
      setMsg('Could not reach the server. Try again with a signal.');
    }
  }
  async function check() {
    try {
      const n = await pullReports(db);
      setMsg(n ? `${n} new report${n === 1 ? '' : 's'} added.` : 'No new reports.');
    } catch {
      setMsg('Could not reach the server. Try again with a signal.');
    }
  }
  return (
    <section className="panel">
      <h2>Player throwing check</h2>
      <p className="hint">A link players open from GameChanger: they pick their name, tap the days they threw and add any outing elsewhere. Their answers add throwing days here automatically. The server keeps only player codes, dates and pitch counts, never pain answers.</p>
      <div className="row">
        <button className="btn primary" onClick={() => get(false)}>{has ? 'Share the link' : 'Make the link'}</button>
        {has && <button className="btn" onClick={check}>Check for reports</button>}
        {has && <button className="btn ghost" onClick={() => get(true)}>New link (old one stops)</button>}
      </div>
      {link && <p className="hint" style={{ wordBreak: 'break-all' }}>{link}</p>}
      {msg && <p className="saved" role="status">{msg}</p>}
    </section>
  );
}
