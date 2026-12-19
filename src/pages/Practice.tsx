import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, displayName } from '../db';
import { Photo, navigate } from '../components/common';
import { CheckInForm, PlanForm, ScoringKey } from '../components/practice';
import {
  CONCERN_LABEL,
  boiseDate,
  completeFollowUp,
  loadDay,
  playerCode,
  prettyDate,
  resolveConcern,
  startGroup,
  type AthleteDay,
} from '../lib/bullpen';
import type { Athlete, Concern } from '../types';

const STATUS: Record<string, [string, string]> = {
  ready: ['Ready', 'ok'],
  hold: ['Hold', 'bad'],
  'not-today': ['No throwing today', 'bad'],
  'no-plan': ['No plan', 'warn'],
  'needs-checkin': ['Check in', 'warn'],
  review: ['Review', 'warn'],
};

export function StatusPill({ day }: { day: AthleteDay }) {
  const [text, cls] = STATUS[day.gate.status];
  return <span className={`pill ${cls}`}>{text}</span>;
}

export function ceilingText(day: AthleteDay): string {
  const c = day.plan?.ceiling;
  if (c === null || c === undefined || !day.plan?.approvedAt) return 'no ceiling';
  return `${day.usedToday} of ${c} used today`;
}

export function Practice() {
  const today = boiseDate();
  const athletes = useLiveQuery(() => db.athletes.filter((a) => !a.archived).toArray(), []);
  const days = useLiveQuery(async () => {
    const list = await db.athletes.filter((a) => !a.archived).toArray();
    const entries = await Promise.all(list.map(async (a) => [a.id, await loadDay(db, a.id, today)] as const));
    return new Map(entries);
  }, [today]);
  const sessions = useLiveQuery(() => db.sessions.where('date').equals(today).toArray(), [today]);
  const recent = useLiveQuery(() => db.sessions.orderBy('date').reverse().filter((s) => s.date !== today).limit(12).toArray(), [today]);
  const concerns = useLiveQuery(() => db.concerns.toArray(), []);
  const [picked, setPicked] = useState<string[]>([]);
  const [radarLane, setRadarLane] = useState(1);
  const [open, setOpen] = useState<{ id: string; what: 'checkin' | 'plan' } | null>(null);
  const [error, setError] = useState('');
  const [showKey, setShowKey] = useState(false);

  if (!athletes || !days || !sessions || !recent || !concerns) return null;
  const byId = new Map(athletes.map((a) => [a.id, a]));
  const sorted = [...athletes].sort((x, y) => x.lastName.localeCompare(y.lastName) || x.firstName.localeCompare(y.firstName));
  const openGroups = [...new Set(sessions.filter((s) => s.status === 'open' && s.groupId).map((s) => s.groupId!))];
  const finished = sessions.filter((s) => s.status === 'finished');
  const holds = concerns.filter((c) => c.blocking && !c.resolvedAt);
  const followUps = concerns.filter((c) => !c.followUpDoneAt && c.followUpDate <= today);

  function toggle(id: string) {
    setError('');
    if (picked.includes(id)) setPicked(picked.filter((x) => x !== id));
    else if (picked.length >= 3) setError('A group has at most three pitchers.');
    else setPicked([...picked, id]);
  }

  async function start() {
    try {
      const groupId = await startGroup(db, picked, Math.min(radarLane, picked.length));
      setPicked([]);
      navigate(`/practice/group/${groupId}`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="practice">
      <header className="page-head">
        <div>
          <h1>Practice</h1>
          <p className="hint">{prettyDate(today)} · Boise time</p>
        </div>
        <div className="row">
          <a className="btn" href="#/practice/messages">Player messages</a>
          <button className="btn" onClick={() => setShowKey(!showKey)} aria-expanded={showKey}>Scoring key</button>
        </div>
      </header>

      {showKey && <section className="panel"><ScoringKey /></section>}

      {openGroups.map((g) => (
        <button key={g} className="panel resume" onClick={() => navigate(`/practice/group/${g}`)}>
          <strong>Resume group</strong>
          <span>{sessions.filter((s) => s.groupId === g).sort((a, b) => a.lane - b.lane).map((s) => byId.get(s.athleteId)?.firstName ?? '').join(', ')}</span>
        </button>
      ))}

      {(holds.length > 0 || followUps.length > 0) && (
        <section className="panel private">
          <h2>Holds and follow-ups</h2>
          {holds.map((c) => <ConcernRow key={c.id} c={c} athlete={byId.get(c.athleteId)} mode="hold" />)}
          {followUps.map((c) => <ConcernRow key={`f${c.id}`} c={c} athlete={byId.get(c.athleteId)} mode="follow" />)}
        </section>
      )}

      <section className="panel">
        <h2>Next group</h2>
        {athletes.length === 0 ? (
          <p className="hint">Add players on the Roster first.</p>
        ) : (
          <>
            <p className="hint">Tap up to three pitchers. Check in each one privately and make sure he has an approved plan.</p>
            <ul className="plist">
              {sorted.map((a) => {
                const day = days.get(a.id);
                if (!day) return null;
                const lane = picked.indexOf(a.id) + 1;
                return (
                  <li key={a.id} className={lane ? 'on' : ''}>
                    <div className="prow">
                      <button className="pick" onClick={() => toggle(a.id)} aria-pressed={!!lane} aria-label={`${lane ? 'Remove' : 'Add'} ${displayName(a)}`}>
                        <Photo athlete={a} size={44} />
                        <span className="pname">
                          <strong>{displayName(a)}</strong>
                          <span className="hint">{playerCode(a.id)} · {ceilingText(day)}</span>
                        </span>
                        {lane ? <span className="lane-badge">Lane {lane}</span> : <StatusPill day={day} />}
                      </button>
                      <div className="prow-actions">
                        <button className="btn small" onClick={() => setOpen(open?.id === a.id && open.what === 'checkin' ? null : { id: a.id, what: 'checkin' })}>Check in</button>
                        <button className="btn small ghost" onClick={() => setOpen(open?.id === a.id && open.what === 'plan' ? null : { id: a.id, what: 'plan' })}>Plan</button>
                      </div>
                    </div>
                    {open?.id === a.id && open.what === 'checkin' && <CheckInForm athleteId={a.id} date={today} onDone={() => setOpen(null)} />}
                    {open?.id === a.id && open.what === 'plan' && <PlanForm athleteId={a.id} plan={day.plan} onDone={() => setOpen(null)} />}
                    {open?.id === a.id && day.gate.reasons.length > 0 && <ul className="reasons">{day.gate.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

      {picked.length > 0 && (
        <div className="sticky-actions start-bar">
          <div className="row">
            <span className="hint">Radar lane</span>
            {picked.map((_, i) => (
              <button key={i} className={`chip ${radarLane === i + 1 ? 'on' : ''}`} onClick={() => setRadarLane(i + 1)}>Lane {i + 1}</button>
            ))}
          </div>
          <button className="btn primary big" onClick={start}>Start group of {picked.length}</button>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      {finished.length > 0 && (
        <section className="panel">
          <h2>Today's cards</h2>
          <CardList sessions={finished} byId={byId} />
        </section>
      )}

      <section className="panel">
        <h2>Paper</h2>
        <p className="hint">Paper cards carry player codes only. Enter them here afterward; rows already saved live are not counted twice.</p>
        <div className="row">
          <button className="btn" onClick={() => navigate('/practice/print')}>Print three cards</button>
          <button className="btn" onClick={() => navigate('/practice/paper')}>Enter a paper card</button>
        </div>
      </section>

      {recent.length > 0 && (
        <section className="panel">
          <h2>Earlier cards</h2>
          <CardList sessions={recent} byId={byId} />
        </section>
      )}
    </div>
  );
}

function CardList({ sessions, byId }: { sessions: import('../types').PitchSession[]; byId: Map<string, Athlete> }) {
  const counts = useLiveQuery(async () => Promise.all(sessions.map((s) => db.pitches.where('sessionId').equals(s.id).count())), [sessions.map((s) => s.id).join()]);
  return (
    <ul className="cards">
      {sessions.map((s, i) => {
        const a = byId.get(s.athleteId);
        return (
          <li key={s.id}>
            <button className="linkrow" onClick={() => navigate(`/practice/card/${s.id}`)}>
              <span>{a ? displayName(a) : 'Removed player'}</span>
              <span className="hint">{prettyDate(s.date)} · {counts?.[i] ?? '…'} pitches{s.stopped ? ' · stopped' : ''}{s.source !== 'live' ? ` · ${s.source}` : ''}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ConcernRow({ c, athlete, mode }: { c: Concern; athlete: Athlete | undefined; mode: 'hold' | 'follow' }) {
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState('');
  const name = athlete ? displayName(athlete) : 'Removed player';
  async function done() {
    try {
      if (mode === 'hold') await resolveConcern(db, c.id!, text);
      else await completeFollowUp(db, c.id!, text);
      setEditing(false);
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  return (
    <div className="concern">
      <div className="row">
        <span className="grow">
          <strong>{name}</strong> · {CONCERN_LABEL[c.kind]} · {prettyDate(c.date)}
          {mode === 'follow' && <span className="hint"> · follow-up due {prettyDate(c.followUpDate)}</span>}
          {c.note && <span className="hint"> · {c.note}</span>}
        </span>
        <button className="btn small" onClick={() => setEditing(!editing)}>{mode === 'hold' ? 'Record return' : 'Record follow-up'}</button>
      </div>
      {editing && (
        <div className="stack">
          <label>
            {mode === 'hold' ? 'Who cleared him, and through what school process' : 'What he reported'}
            <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="row"><button className="btn primary" onClick={done}>Save</button></div>
          {err && <p className="error">{err}</p>}
        </div>
      )}
    </div>
  );
}


