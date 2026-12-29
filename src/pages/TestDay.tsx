import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db, displayName } from '../db';
import { navigate } from '../components/common';
import { ExerciseFigure } from '../plan/figures';
import { boiseDate, prettyDate } from '../lib/bullpen';
import {
  ATTEMPTS, BALL_CHOICES, DEFAULT_BALL, TEST_LABEL, UNIT, blankTest, best, change, feetInches, hasAny, sideGap, whyNoTest,
  type TestKey,
} from '../lib/testDay';
import type { Athlete, TestDay as TestRecord } from '../types';

/** Exactly how to run each test, the same way every time. */
export const HOW: Record<'size' | 'jumpIn' | 'medball' | 'strideMph', { title: string; figure?: string; steps: string[] }> = {
  size: {
    title: 'Height and body weight',
    steps: [
      'Same time of day each test day, shoes off.',
      'Height: back and heels against a wall, flat object on top of the head, mark it, tape from the floor. Nearest half inch.',
      'Weight: the same scale every time. Nearest pound.',
      'Coaches only. Never shown to players and never a goal.',
    ],
  },
  jumpIn: {
    title: 'Broad jump',
    figure: 'broadJump',
    steps: [
      'Toes behind a taped line on a flat floor or turf. No running start.',
      'Swing the arms and jump forward off both feet. Land on both feet and hold the landing.',
      'Tape from the line to the back of the heel closest to the line. Nearest half inch.',
      'A fall or a step back counts as no jump: do it again.',
      '3 jumps with about 30 seconds between. Enter all three. The best one counts.',
    ],
  },
  medball: {
    title: 'Rotational med ball throw',
    figure: 'medballRotation',
    steps: [
      'The same soft med ball every test day (4 to 8 lb). Change the ball and his numbers start over.',
      'Stand sideways about 10 feet from a concrete wall or rebounder, feet shoulder width, no step.',
      'Ball in both hands at the back hip, arms long. Turn the hips and swing it into the wall with both hands.',
      'Radar: the same person in the same spot every time, directly behind the thrower in line with the ball\u2019s path, on the regular speed setting.',
      'Throwing-arm side first (back hip on the same side as in his delivery), then turn around for the glove side.',
      '2 easy warm-up throws, then 3 full throws each side about 30 seconds apart. Enter all three. The best one counts.',
    ],
  },
  strideMph: {
    title: 'Stride push throw (optional)',
    figure: 'stridePush',
    steps: [
      'An extra test with its own trend. It never replaces the rotational throw and is never compared with it.',
      'Flat ground, never the mound. Same ball and same radar spot as the rotational throw.',
      'Start sideways like his stretch, ball in both hands at the back hip.',
      'Stride toward the wall like his delivery and push the ball out with both hands as the front foot lands.',
      'Both hands every time, never one-armed.',
      '3 throws about 30 seconds apart. Enter all three. The best one counts.',
    ],
  },
};

export function HowTo({ which }: { which: keyof typeof HOW }) {
  const [open, setOpen] = useState(false);
  const h = HOW[which];
  return (
    <div className="howto">
      <button className="btn ghost small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide how' : 'How to measure'}</button>
      {open && (
        <div className="howto-body">
          {h.figure && <ExerciseFigure id={h.figure} size={120} />}
          <ol>{h.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        </div>
      )}
    </div>
  );
}

const BALL_KEY = 'testDay.ballLb';

/** Test day: pick a pitcher, enter his attempts, see his change since his last test. Saves as you type. */
export function TestDayPage({ pick }: { pick?: string | null }) {
  const [date, setDate] = useState(boiseDate());
  const [ball, setBallState] = useState<number>(() => Number(localStorage.getItem(BALL_KEY)) || DEFAULT_BALL);
  const athletes = useLiveQuery(async () => (await db.athletes.toArray()).filter((a) => !a.archived).sort((a, b) => Number(!!a.staff) - Number(!!b.staff) || displayName(a).localeCompare(displayName(b))), []);
  const tests = useLiveQuery(() => db.tests.toArray(), []);
  const checkins = useLiveQuery(() => db.checkins.where('date').equals(date).toArray(), [date]);
  const concerns = useLiveQuery(() => db.concerns.toArray(), []);
  const [open, setOpen] = useState<string | null>(pick ?? null);

  const ready = !!athletes;
  useEffect(() => {
    if (ready && pick && !navigator.userAgent.includes('jsdom')) document.getElementById(`test-${pick}`)?.scrollIntoView({ block: 'start' });
  }, [ready, pick]);

  function setBall(n: number) { setBallState(n); localStorage.setItem(BALL_KEY, String(n)); }
  if (!athletes || !tests || !checkins || !concerns) return <p className="hint">Loading.</p>;

  const today = new Map(tests.filter((t) => t.date === date).map((t) => [t.athleteId, t]));
  const done = athletes.filter((a) => today.get(a.id) && hasAny(today.get(a.id)!)).length;

  return (
    <div className="test-day">
      <header className="page-head">
        <button className="btn ghost" onClick={() => navigate('/more')}>More</button>
        <h1>Test day</h1>
      </header>
      <p className="hint">Every 6 to 8 weeks, run the same way each time. Each pitcher is compared only with his own last test. Results stay out of rankings, Stats and Depth. No extra throwing, and no testing on a pain, sore or hold day.</p>
      <section className="panel">
        <div className="row2">
          <label>Date <input type="date" value={date} max={boiseDate()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
          <div>
            <span className="label">Med ball</span>
            <div className="chips" role="group" aria-label="Med ball weight">
              {BALL_CHOICES.map((n) => <button key={n} className={`chip ${ball === n ? 'on' : ''}`} aria-pressed={ball === n} onClick={() => setBall(n)}>{n} lb</button>)}
            </div>
          </div>
        </div>
        <p className="hint">{done} of {athletes.length} tested on {prettyDate(date)}. Use the same ball every test day.</p>
      </section>

      <ul className="test-list">
        {athletes.map((a) => {
          const t = today.get(a.id);
          const stop = whyNoTest(date, checkins.filter((c) => c.athleteId === a.id), concerns.filter((c) => c.athleteId === a.id));
          const isOpen = open === a.id;
          return (
            <li key={a.id} id={`test-${a.id}`} className={`panel test-row ${isOpen ? 'open' : ''}`}>
              <button className="test-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : a.id)}>
                <strong>{displayName(a)}</strong>
                {a.staff && <span className="tag">coach</span>}
                <span className="hint">{stop ? 'No testing today' : t && hasAny(t) ? summaryLine(t) : 'Not tested yet'}</span>
              </button>
              {isOpen && (stop
                ? <p className="error" role="alert">{stop}</p>
                : <TestEntry key={`${a.id}:${date}`} athlete={a} date={date} ball={ball} record={t ?? null} all={tests} />)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function summaryLine(t: TestRecord): string {
  const bits: string[] = [];
  const j = best(t.jumpIn); if (j !== null) bits.push(`jump ${j} in`);
  const a = best(t.mbThrowSide); const b = best(t.mbGloveSide);
  if (a !== null || b !== null) bits.push(`med ball ${a ?? '–'} / ${b ?? '–'} mph`);
  const s = best(t.strideMph); if (s !== null) bits.push(`stride ${s} mph`);
  if (!bits.length && (t.heightIn !== null || t.weightLb !== null)) bits.push('size only');
  return bits.join(', ');
}

function num(v: string): number | null {
  const n = Number(v);
  return v.trim() === '' || !Number.isFinite(n) || n <= 0 ? null : n;
}

function TestEntry({ athlete, date, ball, record, all }: { athlete: Athlete; date: string; ball: number; record: TestRecord | null; all: TestRecord[] }) {
  const t = record ?? blankTest(athlete.id, date, ball);
  const ballMismatch = record && record.ballLb !== null && record.ballLb !== ball && (best(record.mbThrowSide) !== null || best(record.mbGloveSide) !== null || best(record.strideMph) !== null);

  /** Reads the stored record first so quick taps between boxes never overwrite each other. */
  async function save(make: (cur: TestRecord) => Partial<TestRecord>) {
    await db.transaction('rw', db.tests, async () => {
      const cur = (await db.tests.get(t.id)) ?? blankTest(athlete.id, date, ball);
      const patch = make(cur);
      const usesBall = 'mbThrowSide' in patch || 'mbGloveSide' in patch || 'strideMph' in patch;
      await db.tests.put({ ...cur, ...patch, ballLb: usesBall && !ballMismatch ? ball : cur.ballLb ?? ball, updatedAt: new Date().toISOString() });
    });
  }
  function setAttempt(key: TestKey, i: number, v: string) {
    void save((cur) => {
      const xs = [...(cur[key] ?? [])];
      while (xs.length < ATTEMPTS) xs.push(null);
      xs[i] = num(v);
      return { [key]: xs } as Partial<TestRecord>;
    });
  }
  const ft = t.heightIn === null ? '' : String(Math.floor(t.heightIn / 12));
  const inch = t.heightIn === null ? '' : String(Math.round((t.heightIn - Math.floor(t.heightIn / 12) * 12) * 10) / 10);
  function setHeight(f: string, i: string) {
    const fv = Number(f) || 0; const iv = Number(i) || 0;
    void save(() => ({ heightIn: fv || iv ? fv * 12 + iv : null }));
  }

  const row = (key: TestKey, label = TEST_LABEL[key]) => (
    <div className="attempts">
      <span className="label">{label} <span className="hint">({UNIT[key]})</span></span>
      <div className="attempt-boxes">
        {Array.from({ length: ATTEMPTS }, (_, i) => (
          <input key={i} type="number" inputMode="decimal" step="0.5" min="0" aria-label={`${label}, attempt ${i + 1}`}
            defaultValue={t[key]?.[i] ?? ''} onBlur={(e) => setAttempt(key, i, e.target.value)} />
        ))}
      </div>
      <ChangeLine all={all} t={t} k={key} />
    </div>
  );

  return (
    <div className="test-entry">
      <section>
        <h3>Size <span className="tag private-tag">coaches only</span></h3>
        <HowTo which="size" />
        <div className="row2">
          <label>Height
            <span className="ft-in">
              <input type="number" inputMode="numeric" min="0" aria-label="Height, feet" defaultValue={ft} onBlur={(e) => setHeight(e.target.value, inch)} /> ft
              <input type="number" inputMode="decimal" step="0.5" min="0" aria-label="Height, inches" defaultValue={inch} onBlur={(e) => setHeight(ft, e.target.value)} /> in
            </span>
          </label>
          <label>Weight (lb)
            <input type="number" inputMode="decimal" min="0" aria-label="Body weight, pounds" defaultValue={t.weightLb ?? ''} onBlur={(e) => void save(() => ({ weightLb: num(e.target.value) }))} />
          </label>
        </div>
      </section>

      <section>
        <h3>{HOW.jumpIn.title}</h3>
        <HowTo which="jumpIn" />
        {row('jumpIn', 'Jumps')}
      </section>

      <section>
        <h3>{HOW.medball.title}</h3>
        <HowTo which="medball" />
        {ballMismatch
          ? <p className="error" role="alert">His throws today were with a {record!.ballLb} lb ball. Switch the ball above back to {record!.ballLb} lb to keep entering them.</p>
          : <>
            {row('mbThrowSide', 'Throwing side')}
            {row('mbGloveSide', 'Glove side')}
            <GapLine t={t} />
          </>}
      </section>

      <section>
        <h3>{HOW.strideMph.title}</h3>
        <HowTo which="strideMph" />
        {!ballMismatch && row('strideMph', 'Throws')}
      </section>

      <label>Note
        <input type="text" defaultValue={t.note} onBlur={(e) => void save(() => ({ note: e.target.value }))} />
      </label>
      <p className="hint">Saved as you go. {t.ballLb ? `Med ball: ${t.ballLb} lb.` : ''}</p>
    </div>
  );
}

function ChangeLine({ all, t, k }: { all: TestRecord[]; t: TestRecord; k: TestKey }) {
  const c = change(all, t, k);
  if (!c) return null;
  const u = UNIT[k];
  if (c.diff === null) return <p className="hint">Best {c.now} {u}. First test{k === 'jumpIn' ? '' : ` with a ${t.ballLb} lb ball`}.</p>;
  const sign = c.diff > 0 ? '+' : '';
  return <p className="hint">Best {c.now} {u}: <strong>{sign}{c.diff} {u}</strong> ({sign}{c.pct}%) since {prettyDate(c.beforeDate!)}.</p>;
}

function GapLine({ t }: { t: TestRecord }) {
  const g = sideGap(t);
  if (g === null) return null;
  return <p className="hint">Glove side is {g > 0 ? `${g}% below` : g < 0 ? `${-g}% above` : 'even with'} the throwing side.</p>;
}

/** His test days on his page: each result with the change since his last test. Coaches only. */
export function TestHistory({ athleteId }: { athleteId: string }) {
  const tests = useLiveQuery(() => db.tests.where('athleteId').equals(athleteId).toArray(), [athleteId]);
  if (!tests) return null;
  const list = tests.filter(hasAny).sort((a, b) => b.date.localeCompare(a.date));
  return (
    <section className="panel private">
      <h2>Test day</h2>
      {!list.length && <p className="hint">No tests yet.</p>}
      {list.length > 0 && (
        <table className="table test-history">
          <thead><tr><th>Date</th><th>Jump</th><th>Med ball throw / glove</th><th>Stride</th><th>Size</th></tr></thead>
          <tbody>
            {list.map((t) => (
              <tr key={t.id}>
                <td>{prettyDate(t.date)}</td>
                <td><Cell all={tests} t={t} k="jumpIn" /></td>
                <td><Cell all={tests} t={t} k="mbThrowSide" /> / <Cell all={tests} t={t} k="mbGloveSide" />{t.ballLb && (best(t.mbThrowSide) !== null || best(t.mbGloveSide) !== null) ? <div className="hint">{t.ballLb} lb ball{sideGap(t) !== null ? `, glove side ${sideGap(t)}% off` : ''}</div> : null}</td>
                <td><Cell all={tests} t={t} k="strideMph" /></td>
                <td className="hint">{[feetInches(t.heightIn), t.weightLb ? `${t.weightLb} lb` : ''].filter(Boolean).join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="row"><a className="btn" href={`#/tests?p=${encodeURIComponent(athleteId)}`}>Enter test results</a></p>
    </section>
  );
}

function Cell({ all, t, k }: { all: TestRecord[]; t: TestRecord; k: TestKey }) {
  const c = change(all, t, k);
  if (!c) return <span className="hint">–</span>;
  return <>{c.now}{c.diff !== null && <span className={`delta ${c.diff > 0 ? 'up' : c.diff < 0 ? 'down' : ''}`}> {c.diff > 0 ? '+' : ''}{c.diff}</span>}</>;
}
