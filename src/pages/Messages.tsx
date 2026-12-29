import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, displayName } from '../db';
import { boiseDate, pool, prettyDate } from '../lib/bullpen';
import { composeMessage } from '../lib/messages';
import { PLAN_STATUS } from '../plan/plans';
import type { Athlete } from '../types';

const sentKey = (date: string, id: string) => `msgSent:${date}:${id}`;

// One message per player who checked in or threw that day, written from the coach's own records.
export function Messages({ date: given }: { date?: string | null }) {
  const [date, setDate] = useState(given || boiseDate());
  const data = useLiveQuery(async () => {
    const [checkins, sessions, concerns, athletes] = await Promise.all([
      db.checkins.where('date').equals(date).toArray(),
      db.sessions.where('date').equals(date).filter((s) => s.status === 'finished').toArray(),
      db.concerns.toArray(),
      db.athletes.filter((a) => !a.staff).toArray(),
    ]);
    const pitches = await db.pitches.where('date').equals(date).toArray();
    const ids = new Set([...checkins.map((c) => c.athleteId), ...sessions.map((s) => s.athleteId)]);
    return [...ids].map((id) => {
      const a = athletes.find((x) => x.id === id);
      if (!a) return null;
      const mine = checkins.filter((c) => c.athleteId === id).sort((x, y) => x.at.localeCompare(y.at));
      const last = mine.at(-1);
      const cards = sessions.filter((s) => s.athleteId === id).map((s) => pitches.filter((p) => p.sessionId === s.id));
      const stop = mine.some((c) => c.flag === 'pain' || c.flag === 'restriction' || c.armFeel === 'pain' || c.lastResponse === 'pain' || c.restriction === 'yes')
        || concerns.some((c) => c.athleteId === id && c.blocking && !c.resolvedAt);
      return { a, armFeel: last?.armFeel ?? '', stop, bullpen: cards.some((c) => c.length) ? pool(cards.filter((c) => c.length)) : null };
    }).filter((x): x is NonNullable<typeof x> => x !== null).sort((x, y) => x.a.lastName.localeCompare(y.a.lastName));
  }, [date]);

  const planLink = PLAN_STATUS === 'approved' ? new URL('./plan.html', window.location.href).href : null;

  return (
    <div>
      <header className="page-head">
        <h1>Player messages</h1>
        <a className="btn ghost" href="#/practice">Back</a>
      </header>
      <label>Day<input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
      <p className="hint">Read each message, fix anything, then copy it into GameChanger and send it to that player. Nothing is sent from here.{!planLink && ' The arm plan link is left out until the athletic trainer and strength coach approve the routine.'}</p>
      {data && data.length === 0 && <p className="empty hint">Nobody checked in or threw a bullpen on {prettyDate(date)}.</p>}
      {data?.map((d) => <MessageCard key={`${date}:${d.a.id}`} date={date} athlete={d.a} input={{ firstName: d.a.preferredName || d.a.firstName, armFeel: d.armFeel, stop: d.stop, bullpen: d.bullpen, planLink }} />)}
    </div>
  );
}

function MessageCard({ date, athlete, input }: { date: string; athlete: Athlete; input: Omit<Parameters<typeof composeMessage>[0], 'focus'> }) {
  const [focus, setFocus] = useState<string[]>(() => [athlete.focus?.[0] ?? '', athlete.focus?.[1] ?? '']);
  const [edited, setEdited] = useState<string | null>(null);
  const [sent, setSent] = useState(() => localStorage.getItem(sentKey(date, athlete.id)) === '1');
  const [copied, setCopied] = useState(false);
  const text = edited ?? composeMessage({ ...input, focus });

  async function saveFocus(next: string[]) {
    setFocus(next);
    await db.athletes.update(athlete.id, { focus: next.map((f) => f.trim()).filter(Boolean), updatedAt: new Date().toISOString() });
  }
  function markSent(v: boolean) {
    setSent(v);
    if (v) localStorage.setItem(sentKey(date, athlete.id), '1');
    else localStorage.removeItem(sentKey(date, athlete.id));
  }

  return (
    <section className={`panel ${input.stop ? 'hold' : ''} ${sent ? 'sent' : ''}`}>
      <div className="row">
        <h2 className="grow">{displayName(athlete)}</h2>
        {input.stop && <span className="pill bad">Athletic trainer</span>}
        {sent && <span className="pill ok">Sent</span>}
      </div>
      {!input.stop && (
        <div className="two">
          <label>Focus 1<input value={focus[0]} onChange={(e) => void saveFocus([e.target.value, focus[1]])} disabled={edited !== null} /></label>
          <label>Focus 2<input value={focus[1]} onChange={(e) => void saveFocus([focus[0], e.target.value])} disabled={edited !== null} /></label>
        </div>
      )}
      <label>Message<textarea rows={Math.min(18, text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 34)), 1))} value={text} onChange={(e) => setEdited(e.target.value)} /></label>
      <div className="row">
        <button className="btn primary" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); } }}>{copied ? 'Copied' : 'Copy'}</button>
        <label className="toggle"><input type="checkbox" checked={sent} onChange={(e) => markSent(e.target.checked)} /> Sent in GameChanger</label>
        {edited !== null && <button className="btn ghost" onClick={() => setEdited(null)}>Undo my edits</button>}
      </div>
    </section>
  );
}
