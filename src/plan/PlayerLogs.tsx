// The player's own logs: arm care done today, what he threw, and his drills with his progress.
import { useCallback, useEffect, useState } from 'react';
import { client, player, type RemotePlayer, type TestSummary } from '../lib/playerApp';
import { THROW_KINDS, drillProgress, logs, shift, throwLabel, type ArmCareLog, type Drill, type DrillLog, type ThrowKind, type ThrowLog } from '../lib/logs';
import { boiseDay } from './PlanPage';
import { ExerciseFigure } from './figures';
import { figureForDrill } from '../lib/drillPresets';

const api = () => logs(client('player'));
const EFFORTS = [50, 60, 70, 80, 90, 100];
const num = (s: string): number | null => (s.trim() === '' || Number.isNaN(Number(s)) ? null : Number(s));

/** Under today's plan: one tap for arm care, a few taps for throwing. */
export function LogToday({ me, role }: { me: RemotePlayer; role: string }) {
  const day = boiseDay();
  const [care, setCare] = useState<ArmCareLog | null | undefined>(undefined);
  const [throws, setThrows] = useState<ThrowLog[]>([]);
  const [kind, setKind] = useState<ThrowKind | null>(null);
  const [count, setCount] = useState('');
  const [minutes, setMinutes] = useState('');
  const [effort, setEffort] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [c, t] = await Promise.all([api().armCare([me.id], day), api().throws([me.id], day)]);
    setCare(c.find((x) => x.day === day) ?? null);
    setThrows(t.filter((x) => x.day === day));
  }, [me.id, day]);
  useEffect(() => { load().catch(() => setCare(null)); }, [load]);

  async function run(f: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await f(); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <section className="panel log-today" aria-labelledby="log-h">
      <h2 id="log-h">Log today</h2>
      <p className="label">Arm care</p>
      <div className="chips">
        {([['all', 'Did it all'], ['some', 'Did some'], ['none', 'Not today']] as const).map(([id, label]) => (
          <button key={id} className={`chip ${care?.done === id ? 'on' : ''}`} aria-pressed={care?.done === id} disabled={busy}
            onClick={() => run(() => api().setArmCare({ player_id: me.id, day, role, done: id }))}>{label}</button>
        ))}
      </div>

      <p className="label">Throwing</p>
      {throws.length > 0 && (
        <ul className="log-list">
          {throws.map((t) => (
            <li key={t.id}>
              <span>{throwLabel(t.kind)}{t.throws ? `, ${t.throws} throws` : ''}{t.minutes ? `, ${t.minutes} min` : ''}{t.effort ? `, ${t.effort}%` : ''}</span>
              <button className="btn ghost small" disabled={busy} onClick={() => run(() => api().removeThrow(t.id))}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <div className="chips">
        {THROW_KINDS.map((k) => (
          <button key={k.id} className={`chip ${kind === k.id ? 'on' : ''}`} aria-pressed={kind === k.id} onClick={() => setKind(kind === k.id ? null : k.id)}>{k.label}</button>
        ))}
      </div>
      {kind && (
        <form className="stack" onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await api().addThrow({ player_id: me.id, day, kind, throws: num(count), minutes: num(minutes), effort, note: '' });
            setKind(null); setCount(''); setMinutes(''); setEffort(null);
          });
        }}>
          <div className="row2">
            <label>{kind === 'bullpen' || kind === 'game' ? 'Pitches' : 'Throws'}<input inputMode="numeric" pattern="[0-9]*" value={count} onChange={(e) => setCount(e.target.value)} /></label>
            <label>Minutes<input inputMode="numeric" pattern="[0-9]*" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
          </div>
          <p className="label">Effort</p>
          <div className="chips">
            {EFFORTS.map((x) => <button type="button" key={x} className={`chip ${effort === x ? 'on' : ''}`} aria-pressed={effort === x} onClick={() => setEffort(effort === x ? null : x)}>{x}%</button>)}
          </div>
          <button className="btn primary" disabled={busy}>Save {throwLabel(kind).toLowerCase()}</button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <p className="hint">Your coach sees this and uses it to decide your next step.</p>
    </section>
  );
}

/** A small line of his own values, oldest to newest. */
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return null;
  const w = 160, h = 40, lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * (w - 8) + 4},${h - 4 - ((v - lo) / span) * (h - 8)}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={label}>
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

export function DrillCard({ d, all, children }: { d: Drill; all: DrillLog[]; children?: React.ReactNode }) {
  const p = drillProgress(d, all);
  const unit = d.unit ? ` ${d.unit}` : '';
  return (
    <div className="panel drill">
      {figureForDrill(d.name) && <ExerciseFigure id={figureForDrill(d.name)!} size={72} />}
      <h3>{d.name}</h3>
      {d.how && <p>{d.how}</p>}
      {d.measure && <p className="hint">Record: {d.measure}{d.unit ? ` (${d.unit})` : ''}. {d.higher_better ? 'Higher is better.' : 'Lower is better.'}</p>}
      {p.values.length >= 2 ? (
        <div className="drill-progress">
          <Sparkline values={p.values.map((v) => v.value)} label={`${d.name} over ${p.values.length} entries`} />
          <p>First {p.first}{unit}, latest {p.latest}{unit}, best {p.best}{unit} <span className="hint">({p.values.length} entries)</span></p>
        </div>
      ) : p.values.length === 1 ? <p className="hint">First entry: {p.first}{unit}. Progress shows after the next one.</p>
        : <p className="hint">{p.entries ? `${p.entries} done, no number recorded yet.` : 'Nothing recorded yet.'}</p>}
      {children}
    </div>
  );
}

export function MyDrills({ me }: { me: RemotePlayer }) {
  const day = boiseDay();
  const [drills, setDrills] = useState<Drill[] | null>(null);
  const [all, setAll] = useState<DrillLog[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const [d, l] = await Promise.all([api().drills([me.id]), api().drillLogs([me.id])]);
    setDrills(d.filter((x) => x.active));
    setAll(l);
  }, [me.id]);
  useEffect(() => { load().catch((e) => setError((e as Error).message)); }, [load]);

  if (error) return <p className="error">{error}</p>;
  if (!drills) return <p className="hint">Loading&hellip;</p>;
  return (
    <>
      <section aria-label="My drills">
        <h2>My drills</h2>
        {!drills.length && <p className="hint">No drills yet. Your coach adds yours here.</p>}
        {drills.map((d) => <DrillCard key={d.id} d={d} all={all}><LogDrill d={d} me={me} day={day} today={all.filter((l) => l.drill_id === d.id && l.day === day)} onDone={load} /></DrillCard>)}
      </section>
      <MyTests me={me} />
    </>
  );
}

const TEST_ROWS: Array<[keyof Omit<TestSummary, 'day' | 'ballLb'>, string, string, boolean]> = [
  ['jumpIn', 'Broad jump', 'in', false],
  ['mbThrowSide', 'Med ball, throwing side', 'mph', true],
  ['mbGloveSide', 'Med ball, glove side', 'mph', true],
  ['strideMph', 'Stride push throw', 'mph', true],
];

/** His own test day results: latest best and change since his last test. Med ball numbers compare only with the same ball. */
export function MyTests({ me }: { me: RemotePlayer }) {
  const [tests, setTests] = useState<TestSummary[] | null>(null);
  useEffect(() => { player.tests(me.id).then(setTests).catch(() => setTests([])); }, [me.id]);
  if (!tests || !tests.length) return null;
  const latest = tests[tests.length - 1];
  return (
    <section aria-label="My tests">
      <h2>My tests</h2>
      <p className="hint">Test day, {latest.day}. Compared only with your own last test.</p>
      {TEST_ROWS.map(([k, label, unit, ball]) => {
        const mine = tests.filter((t) => t[k] !== null && (!ball || t.ballLb === latest.ballLb));
        const now = latest[k];
        if (now === null) return null;
        const before = mine.length >= 2 ? mine[mine.length - 2][k]! : null;
        const diff = before === null ? null : Math.round((now - before) * 10) / 10;
        return (
          <div key={k} className="panel drill">
            <h3>{label}</h3>
            <p><strong>{now} {unit}</strong>{diff !== null && <> <span className={`delta ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}`}>{diff > 0 ? '+' : ''}{diff} {unit}</span> since last test</>}{ball && latest.ballLb ? <span className="hint"> ({latest.ballLb} lb ball)</span> : null}</p>
            <Sparkline values={mine.map((t) => t[k]!)} label={`${label} over ${mine.length} tests`} />
          </div>
        );
      })}
    </section>
  );
}

function LogDrill({ d, me, day, today, onDone }: { d: Drill; me: RemotePlayer; day: string; today: DrillLog[]; onDone: () => Promise<void> }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form className="row2 log-drill" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      setError('');
      try {
        await api().logDrill({ drill_id: d.id, player_id: me.id, day, value: num(value), note: '' });
        setValue('');
        await onDone();
      } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
    }}>
      {d.measure ? <label>Today{d.unit ? ` (${d.unit})` : ''}<input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} required /></label> : null}
      <button className="btn primary" disabled={busy}>{d.measure ? 'Save' : 'Done today'}</button>
      {today.length > 0 && <p className="hint">Done today{today.some((t) => t.value !== null) ? `: ${today.map((t) => t.value).filter((v) => v !== null).join(', ')}` : ''}.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

export const since = (n: number) => shift(boiseDay(), -n);
