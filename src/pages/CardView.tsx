import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, displayName } from '../db';
import { Photo, navigate } from '../components/common';
import { PitchGrid, SummaryTable, setupLine } from '../components/practice';
import { byType, loadDay, nextQuestion, playerCode, pool, prettyDate, similar, summarize } from '../lib/bullpen';
import type { OtherKind, PitchRecord } from '../types';

const OTHER: Array<[OtherKind, string]> = [['catch', 'Catch play'], ['warmup', 'Warm-up'], ['other', 'Other throwing']];

export function CardView({ id }: { id: string }) {
  const data = useLiveQuery(async () => {
    const s = await db.sessions.get(id);
    if (!s) return null;
    const rows = (await db.pitches.where('sessionId').equals(id).toArray()).sort((a, b) => a.seq - b.seq);
    const athlete = await db.athletes.get(s.athleteId);
    const day = await loadDay(db, s.athleteId, s.date);
    const others = await db.otherThrows.where('athleteId').equals(s.athleteId).filter((o) => o.date === s.date).toArray();
    const earlier = (await db.sessions.where('athleteId').equals(s.athleteId).toArray()).filter(
      (x) => x.id !== s.id && x.date < s.date && similar(x.setup, s.setup),
    );
    const earlierRows: PitchRecord[][] = await Promise.all(earlier.map((x) => db.pitches.where('sessionId').equals(x.id).toArray()));
    const withRows = earlierRows.filter((r) => r.length > 0);
    return { s, rows, athlete, day, others, previous: withRows.length ? { summary: pool(withRows), sessions: withRows.length } : null };
  }, [id]);
  const [kind, setKind] = useState<OtherKind>('catch');
  const [count, setCount] = useState('');

  if (data === undefined) return null;
  if (data === null) return <p>Card not found. <a href="#/practice">Back to Practice</a></p>;
  const { s, rows, athlete, day, others, previous } = data;
  const ceiling = s.ceiling ?? null;
  const over = ceiling !== null && day.usedToday > ceiling;
  const today = summarize(rows);
  const question = nextQuestion(today, byType(rows), previous?.summary ?? null);

  async function addOther() {
    const n = Math.floor(Number(count));
    if (!n || n < 0) return;
    await db.otherThrows.add({ athleteId: s.athleteId, date: s.date, kind, count: n, note: '', at: new Date().toISOString() });
    setCount('');
  }

  return (
    <div>
      <header className="page-head">
        <div className="row">
          {athlete && <Photo athlete={athlete} size={48} />}
          <div>
            <h1>{athlete ? displayName(athlete) : 'Removed player'}</h1>
            <p className="hint">{prettyDate(s.date)} · {playerCode(s.athleteId)} · {setupLine(s.setup)}</p>
          </div>
        </div>
      </header>

      {s.stopped && <p className="alert">Stopped and reported during this session.</p>}
      {over && <p className="alert soft">Recorded work today ({day.usedToday}) is above today's limit of {ceiling}. The record stays as actual work, and any hold stays in place.</p>}
      {s.status === 'open' && s.groupId && <button className="btn" onClick={() => navigate(`/practice/group/${s.groupId}`)}>Back to the live group</button>}

      <section className="panel">
        <h2>Summary · {s.source === 'live' ? 'charted live' : s.source === 'paper' ? 'entered from paper' : s.source === 'helper' ? 'charted by a helper' : 'live and paper'}</h2>
        <SummaryTable rows={rows} previous={previous} />
      </section>

      <section className="panel">
        <h2>One question to test next time</h2>
        <p>{question}</p>
        <p className="hint">One short bullpen is not enough for a firm change. Any plan or player message still needs your approval.</p>
      </section>

      <section className="panel">
        <h2>Pitches</h2>
        <PitchGrid rows={rows} planned={s.planned} />
        <div className="row">
          <button className="btn" onClick={() => navigate(`/practice/paper?session=${s.id}`)}>Add rows from paper</button>
        </div>
      </section>

      <section className="panel">
        <h2>Other throwing this day</h2>
        <p className="hint">Recorded once, separate from bullpen pitches.</p>
        {others.length > 0 && (
          <ul>{others.map((o) => <li key={o.id}>{OTHER.find(([k]) => k === o.kind)?.[1]}: {o.count}</li>)}</ul>
        )}
        <div className="row">
          <select value={kind} onChange={(e) => setKind(e.target.value as OtherKind)} aria-label="Kind of throwing">
            {OTHER.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
          <input inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/[^0-9]/g, ''))} aria-label="Number of throws" />
          <button className="btn" onClick={addOther} disabled={!count}>Add</button>
        </div>
      </section>

      {s.note && <section className="panel"><h2>Notes</h2><p>{s.note}</p></section>}
      <button className="btn ghost" onClick={() => navigate('/practice')}>Practice home</button>
    </div>
  );
}
