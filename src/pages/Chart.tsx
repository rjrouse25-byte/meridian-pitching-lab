import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db, displayName } from '../db';
import { Photo, navigate } from '../components/common';
import { BOX_LIMIT, boiseDate, getOrStartCard, getSettings, loadDay } from '../lib/bullpen';
import type { Athlete } from '../types';
import { LaneView } from './Lanes';

const ACTIVE = 'chart.active';

/**
 * One screen for charting any number of pitchers. Tap a name to chart him; tap another name to switch.
 * Each pitcher keeps one card for the day, so throwing 10, resting and coming back just continues it.
 */
export function Chart({ pick }: { pick?: string | null }) {
  const today = boiseDate();
  const athletes = useLiveQuery(() => db.athletes.filter((a) => !a.archived).toArray(), []);
  const todays = useLiveQuery(async () => {
    const sessions = await db.sessions.where('date').equals(today).toArray();
    const pitches = await db.pitches.where('date').equals(today).toArray();
    const count = new Map<string, number>();
    for (const p of pitches) count.set(p.athleteId, (count.get(p.athleteId) ?? 0) + 1);
    // Pitchers charted today on any phone, in the order they started.
    const order = [...sessions].sort((a, b) => a.startedAt.localeCompare(b.startedAt)).map((s) => s.athleteId);
    return { order: [...new Set(order)], count };
  }, [today]);
  const [active, setActive] = useState<string | null>(() => pick ?? localStorage.getItem(ACTIVE));
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!active) return;
    localStorage.setItem(ACTIVE, active);
    let gone = false;
    getOrStartCard(db, active, today, getSettings())
      .then((id) => { if (!gone) setSessionId(id); })
      .catch((e: Error) => setError(e.message));
    return () => { gone = true; };
  }, [active, today]);

  const lane = useLiveQuery(async () => {
    if (!sessionId) return null;
    const session = await db.sessions.get(sessionId);
    if (!session) return null;
    return {
      session,
      athlete: await db.athletes.get(session.athleteId),
      rows: (await db.pitches.where('sessionId').equals(session.id).toArray()).sort((a, b) => a.seq - b.seq),
      day: await loadDay(db, session.athleteId, session.date),
    };
  }, [sessionId]);

  if (!athletes || !todays) return null;
  const byId = new Map(athletes.map((a) => [a.id, a]));
  const strip = todays.order.filter((id) => byId.has(id));
  if (active && byId.has(active) && !strip.includes(active)) strip.push(active);
  const ceiling = getSettings().ceiling || BOX_LIMIT;
  const choose = (id: string) => { setError(''); setPicking(false); setSessionId(null); setActive(id); };

  return (
    <div className="chart">
      <div className="pstrip" role="tablist" aria-label="Pitchers today">
        {strip.map((id) => {
          const a = byId.get(id)!;
          const n = todays.count.get(id) ?? 0;
          return (
            <button key={id} role="tab" aria-selected={id === active} className={`pchip ${id === active ? 'on' : ''} ${n >= ceiling ? 'done' : ''}`} onClick={() => choose(id)}>
              <Photo athlete={a} size={32} />
              <span className="pc-name">{a.preferredName || a.firstName} {a.lastName.charAt(0)}.</span>
              <span className="pc-count">{n}/{ceiling}</span>
            </button>
          );
        })}
        <button className={`pchip add ${picking || !active ? 'on' : ''}`} onClick={() => setPicking(!picking)} aria-expanded={picking}>+ Pitcher</button>
      </div>

      {(picking || !active) && <Picker athletes={athletes} todays={strip} onPick={choose} />}
      {error && <p className="error" role="alert">{error}</p>}
      {!picking && lane && lane.session.athleteId === active && <LaneView key={lane.session.id} lane={lane} />}

      <div className="row lane-foot">
        <button className="btn ghost" onClick={() => navigate('/practice')}>Practice home</button>
        {active && <button className="btn ghost" onClick={() => navigate(`/athlete/${encodeURIComponent(active)}`)}>His page</button>}
      </div>
    </div>
  );
}

function Picker({ athletes, todays, onPick }: { athletes: Athlete[]; todays: string[]; onPick: (id: string) => void }) {
  const sorted = [...athletes].sort((x, y) => (x.preferredName || x.firstName).localeCompare(y.preferredName || y.firstName) || x.lastName.localeCompare(y.lastName));
  if (!sorted.length) return <p className="hint">Add players on the Roster first.</p>;
  return (
    <section className="panel">
      <h2>Who is throwing?</h2>
      <div className="pgrid-pick">
        {sorted.map((a) => (
          <button key={a.id} className={`ptile ${todays.includes(a.id) ? 'on' : ''}`} onClick={() => onPick(a.id)}>
            <Photo athlete={a} size={56} />
            <span>{displayName(a)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
