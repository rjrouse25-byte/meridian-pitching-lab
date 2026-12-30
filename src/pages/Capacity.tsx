import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db, displayName, newId } from '../db';
import { boiseDate, prettyDate } from '../lib/bullpen';
import {
  FB_DAYS_AFTER,
  FB_DAYS_BEFORE,
  MEASURE_LABEL,
  MIN_FIT_RECORDS,
  MIN_PLACES,
  READING_TEXT,
  bandReading,
  bestFit,
  fitRecords,
  jumpPower,
  latestFull,
  placeRows,
  staffBall,
  twiceOutside,
  type CapacityTest,
  type Reading,
} from '../lib/capacity';
import type { Athlete } from '../types';

// Coach only. Lives on the pitching coach's phone with the rest of the roster; nothing here syncs.

const BALL_KEY = 'capacity.ballLb';

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${s}`;
}

function ftIn(inches: number | null): string {
  if (inches == null) return '';
  const ft = Math.floor(inches / 12);
  const i = Math.round((inches - ft * 12) * 10) / 10;
  return `${ft}' ${i}"`;
}

function num(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function inches(ft: string, inch: string): number | null {
  const f = num(ft) ?? 0;
  const i = Number(inch.trim() || '0');
  if (!Number.isFinite(i) || i < 0) return null;
  const total = f * 12 + i;
  return total > 0 ? total : null;
}

function useData() {
  return useLiveQuery(async () => {
    const [athletes, tests, sessions, pitches] = await Promise.all([
      db.athletes.filter((a) => !a.archived && !a.staff).toArray(),
      db.tests.toArray(),
      db.sessions.toArray(),
      db.pitches.toArray(),
    ]);
    athletes.sort((x, y) => x.lastName.localeCompare(y.lastName) || x.firstName.localeCompare(y.firstName));
    return { athletes, tests, sessions, pitches };
  }, []);
}

const READING_CLASS: Record<Reading, string> = { below: 'cap-below', inline: 'cap-inline', above: 'cap-above' };

export function Capacity() {
  const data = useData();
  const derived = useMemo(() => {
    if (!data) return null;
    const ids = data.athletes.map((a) => a.id);
    const full = latestFull(ids, data.tests, data.sessions, data.pitches);
    const rows = fitRecords(data.tests.filter((t) => ids.includes(t.athleteId)), data.sessions, data.pitches);
    const fit = rows.length >= MIN_FIT_RECORDS ? bestFit(rows) : null;
    return { full, places: placeRows(full), fit, fitN: rows.length, ball: staffBall(data.tests) };
  }, [data]);
  if (!data || !derived) return null;
  const byId = new Map(data.athletes.map((a) => [a.id, a]));
  const name = (id: string) => { const a = byId.get(id); return a ? displayName(a) : 'Removed pitcher'; };

  return (
    <div>
      <header className="page-head">
        <h1>Velocity capacity</h1>
        <p className="hint">Coach only. Engine tests (med ball, body weight, jump) set beside each pitcher's top fastball.</p>
      </header>

      <section className="panel">
        <h2>Staff comparison</h2>
        {derived.fit ? (
          <FitView fit={derived.fit} full={derived.full} name={name} tests={data.tests} sessions={data.sessions} pitches={data.pitches} />
        ) : derived.places.length ? (
          <>
            <p className="hint">
              Places among the {derived.places.length} pitchers with a full record. Engine place averages his places on med ball, body weight and jump power, equally weighted. A gap of a quarter of the staff or more between engine and fastball is called out. Meridian's own formula takes over at {MIN_FIT_RECORDS} full records ({derived.fitN} so far).
            </p>
            <table className="table cap-table">
              <thead><tr><th>Pitcher</th><th>Engine</th><th>Fastball</th><th>Reading</th></tr></thead>
              <tbody>
                {derived.places.map((r) => (
                  <tr key={r.athleteId}>
                    <td>{name(r.athleteId)}<div className="hint">Med ball {ordinal(r.places.medBall)}, weight {ordinal(r.places.weight)}, jump {ordinal(r.places.jump)}</div></td>
                    <td>{ordinal(r.enginePlace)}</td>
                    <td>{ordinal(r.fastballPlace)}<div className="hint">{r.record.fb.mph} mph</div></td>
                    <td className={READING_CLASS[r.reading]}>{READING_TEXT[r.reading]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="hint">With about 20 pitchers, one place up or down is noise. Use the reading to pick whose video to look at first, not as a verdict.</p>
          </>
        ) : (
          <p>
            {derived.full.size} of {MIN_PLACES} pitchers needed have a full record. A full record is a test day with med ball (same ball as the staff), body weight and broad jump, plus a fastball on the radar at 90% effort or more within {FB_DAYS_BEFORE} days before or {FB_DAYS_AFTER} days after it.
          </p>
        )}
      </section>

      <TestForm athletes={data.athletes} tests={data.tests} />

      <History athletes={data.athletes} tests={data.tests} ball={derived.ball} />

      <section className="panel">
        <h2>How to test</h2>
        <ul className="hint">
          <li>Body weight in the morning or before practice, shoes off. Height in socks.</li>
          <li>Med ball: the same ball for everyone, every time (4 to 8 lb). Two-hand rotational scoop throw into a wall from about 10 feet, no step. Pocket Radar in the same spot every time. 2 warm-up throws, then 3 each side. Record the best.</li>
          <li>Broad jump: two feet, swing the arms, land and hold. Measure to the back heel. Best of 3.</li>
          <li>Fastball comes from bullpens already charted. No extra throwing for this test.</li>
        </ul>
      </section>
    </div>
  );
}

function FitView({ fit, full, name, tests, sessions, pitches }: {
  fit: NonNullable<ReturnType<typeof bestFit>>;
  full: ReturnType<typeof latestFull>;
  name: (id: string) => string;
  tests: CapacityTest[];
  sessions: Parameters<typeof twiceOutside>[3];
  pitches: Parameters<typeof twiceOutside>[4];
}) {
  const rows = [...full.entries()].map(([id, rec]) => ({ id, rec, reading: bandReading(fit, rec), twice: twiceOutside(fit, id, tests, sessions, pitches) }));
  return (
    <>
      <p className="hint">
        Meridian's own formula from {fit.n} full records, using {fit.measures.map((m) => MEASURE_LABEL[m].toLowerCase()).join(' and ')}. Typical miss {fit.looMiss.toFixed(1)} mph (checked by leaving each record out). A fastball counts as below or above only when it sits more than {fit.band.toFixed(1)} mph from the formula. The formula's own mph is never shown, and it is not a goal.
      </p>
      <table className="table cap-table">
        <thead><tr><th>Pitcher</th><th>Fastball</th><th>Reading</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{name(r.id)}</td>
              <td>{r.rec.fb.mph} mph</td>
              <td className={r.reading ? READING_CLASS[r.reading] : ''}>
                {r.reading ? READING_TEXT[r.reading] : 'Missing a measure the formula uses'}
                {r.twice && <div className="hint">Outside the band two test days in a row: worth a video look.</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function TestForm({ athletes, tests }: { athletes: Athlete[]; tests: CapacityTest[] }) {
  const [athleteId, setAthleteId] = useState('');
  const [date, setDate] = useState(boiseDate());
  const [weight, setWeight] = useState('');
  const [hFt, setHFt] = useState('');
  const [hIn, setHIn] = useState('');
  const [ball, setBall] = useState(() => localStorage.getItem(BALL_KEY) ?? '');
  const [mb, setMb] = useState('');
  const [glove, setGlove] = useState('');
  const [jFt, setJFt] = useState('');
  const [jIn, setJIn] = useState('');
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState('');

  const last = athleteId ? tests.filter((t) => t.athleteId === athleteId).sort((a, b) => b.date.localeCompare(a.date))[0] : undefined;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!athleteId) return;
    const t: CapacityTest = {
      id: newId(),
      athleteId,
      date,
      weightLb: num(weight),
      heightIn: inches(hFt, hIn),
      ballLb: num(ball),
      medBallMph: num(mb),
      gloveMph: num(glove),
      broadJumpIn: inches(jFt, jIn),
      note: note.trim(),
      at: new Date().toISOString(),
    };
    await db.tests.add(t);
    if (t.ballLb != null) localStorage.setItem(BALL_KEY, String(t.ballLb));
    const a = athletes.find((x) => x.id === athleteId);
    setSaved(a ? `Saved for ${displayName(a)}.` : 'Saved.');
    setWeight(''); setHFt(''); setHIn(''); setMb(''); setGlove(''); setJFt(''); setJIn(''); setNote(''); setAthleteId('');
  }

  return (
    <form className="panel stack" onSubmit={save}>
      <h2>Record a test day</h2>
      <label>Pitcher
        <select value={athleteId} onChange={(e) => { setAthleteId(e.target.value); setSaved(''); }} required>
          <option value="">Choose</option>
          {athletes.map((a) => <option key={a.id} value={a.id}>{displayName(a)}</option>)}
        </select>
      </label>
      {last && <p className="hint">Last test {prettyDate(last.date)}: {last.weightLb ?? '?'} lb, med ball {last.medBallMph ?? '?'} mph, jump {ftIn(last.broadJumpIn) || '?'}.</p>}
      <label>Date <input type="date" value={date} max={boiseDate()} onChange={(e) => setDate(e.target.value)} required /></label>
      <div className="row2">
        <label>Body weight, lb <input inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} size={5} /></label>
        <label>Height <span className="cap-pair"><input inputMode="numeric" value={hFt} onChange={(e) => setHFt(e.target.value)} size={2} aria-label="Height feet" /> ft <input inputMode="decimal" value={hIn} onChange={(e) => setHIn(e.target.value)} size={3} aria-label="Height inches" /> in</span></label>
      </div>
      <div className="row2">
        <label>Med ball weight, lb <input inputMode="decimal" value={ball} onChange={(e) => setBall(e.target.value)} size={3} /></label>
        <label>Med ball mph, throwing side <input inputMode="decimal" value={mb} onChange={(e) => setMb(e.target.value)} size={4} /></label>
      </div>
      <div className="row2">
        <label>Med ball mph, glove side <input inputMode="decimal" value={glove} onChange={(e) => setGlove(e.target.value)} size={4} /></label>
        <label>Broad jump <span className="cap-pair"><input inputMode="numeric" value={jFt} onChange={(e) => setJFt(e.target.value)} size={2} aria-label="Broad jump feet" /> ft <input inputMode="decimal" value={jIn} onChange={(e) => setJIn(e.target.value)} size={3} aria-label="Broad jump inches" /> in</span></label>
      </div>
      <label>Note <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></label>
      <button className="btn primary" type="submit" disabled={!athleteId}>Save test day</button>
      {saved && <p className="hint" role="status">{saved}</p>}
    </form>
  );
}

function History({ athletes, tests, ball }: { athletes: Athlete[]; tests: CapacityTest[]; ball: number | null }) {
  const byId = new Map(athletes.map((a) => [a.id, a]));
  const list = tests.filter((t) => byId.has(t.athleteId)).sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at));
  if (!list.length) return null;
  return (
    <section className="panel">
      <h2>Test days</h2>
      {ball !== null && <p className="hint">Staff ball: {ball} lb. Med ball speeds from another ball are kept but not compared.</p>}
      <table className="table cap-table">
        <thead><tr><th>Pitcher</th><th>Date</th><th>Weight</th><th>Med ball</th><th>Jump</th><th></th></tr></thead>
        <tbody>
          {list.map((t) => (
            <tr key={t.id}>
              <td>{displayName(byId.get(t.athleteId)!)}</td>
              <td>{prettyDate(t.date)}</td>
              <td>{t.weightLb != null ? `${t.weightLb} lb` : ''}{t.heightIn != null && <div className="hint">{ftIn(t.heightIn)}</div>}</td>
              <td>{t.medBallMph != null ? `${t.medBallMph} mph` : ''}{t.ballLb != null && <div className="hint">{t.ballLb} lb ball{t.gloveMph != null ? `, glove ${t.gloveMph}` : ''}</div>}</td>
              <td>{ftIn(t.broadJumpIn)}{jumpPower(t) != null && <div className="hint">Power {jumpPower(t)}</div>}</td>
              <td><button type="button" className="btn ghost small" onClick={() => { if (confirm('Delete this test day?')) void db.tests.delete(t.id); }}>Delete</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">Jump power is calculated: body weight times jump distance in feet. It compares pitchers; it is not watts.</p>
    </section>
  );
}
