import { useEffect, useState } from 'react';
import { cloud, cloudReady, localDay, type Checkin, type CloudPlayer, type Location, type Me } from '../lib/cloud';
import { DAYS, FEELS, PLAN_STATUS, planFor, type DayKind, type Feel, type Plan } from './plans';

const PLACES: Array<{ id: Location; label: string }> = [
  { id: 'shoulder', label: 'Shoulder' },
  { id: 'elbow', label: 'Elbow' },
  { id: 'elsewhere', label: 'Somewhere else' },
  { id: 'not_sure', label: 'Not sure' },
];

// The player-facing daily plan. Works without signing in (nothing saved). Signed in, the answer is saved
// for the coaches once the head coach has turned saving on.
export function PlanPage() {
  const [me, setMe] = useState<Me | null>(cloudReady() ? null : { kind: 'none' });
  const [guest, setGuest] = useState(!cloudReady());
  const [error, setError] = useState('');

  async function refresh() {
    try {
      setMe(await cloud.me());
    } catch (e) {
      setError((e as Error).message);
      setMe({ kind: 'none' });
    }
  }
  useEffect(() => {
    if (cloudReady()) void refresh();
  }, []);

  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  let body;
  if (!me) body = <p className="hint">Loading&hellip;</p>;
  else if (me.kind === 'player') body = <PlayerHome player={me.player} onSignOut={async () => { await cloud.signOut(); setGuest(false); await refresh(); }} />;
  else if (guest || me.kind !== 'none') body = (
    <>
      {cloudReady() && (
        <p className="hint">
          {me.kind === 'none' ? 'Not signed in. Nothing is saved.' : 'Signed in as a coach. Nothing is saved from this page.'}{' '}
          <button className="btn ghost" onClick={async () => { if (me.kind !== 'none') await cloud.signOut(); setGuest(false); await refresh(); }}>{me.kind === 'none' ? 'Sign in' : 'Sign out'}</button>
        </p>
      )}
      <PlanFlow askWhere={false} />
    </>
  );
  else body = <SignIn onDone={refresh} onGuest={() => setGuest(true)} />;

  return (
    <div className="app plan">
      {PLAN_STATUS === 'draft' && <p className="draft-banner" role="note">Draft for coach review. Not for players yet.</p>}
      <header className="page-head"><div><h1>Today&rsquo;s arm plan</h1><p className="hint">{today}</p></div></header>
      {error && <p className="error">{error}</p>}
      {body}
      <footer className="hint plan-foot">
        {me?.kind === 'player'
          ? 'Your answers are seen only by you and your coaches. This page is not medical advice or a medical clearance. If something hurts, tell your coach and the athletic trainer.'
          : 'Without signing in, this page doesn\u2019t save your answers or know who you are. It is not medical advice or a medical clearance. If something hurts, tell your coach and the athletic trainer.'}
      </footer>
    </div>
  );
}

function SignIn({ onDone, onGuest }: { onDone: () => Promise<void>; onGuest: () => void }) {
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await cloud.signIn(name, pw);
      await onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel stack" onSubmit={submit}>
      <h2>Sign in</h2>
      <label>Username<input autoComplete="username" autoCapitalize="none" autoCorrect="off" value={name} onChange={(e) => setName(e.target.value)} required /></label>
      <label>Password<input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
      {error && <p className="error">{error}</p>}
      <button className="btn primary big" disabled={busy}>{busy ? 'Signing in\u2026' : 'Sign in'}</button>
      <p className="hint">Your coach gives you your username and password.</p>
      <button type="button" className="btn ghost" onClick={onGuest}>Show me a plan without signing in</button>
    </form>
  );
}

function PlayerHome({ player, onSignOut }: { player: CloudPlayer; onSignOut: () => void }) {
  const [todays, setTodays] = useState<Checkin[] | null>(null);
  const [again, setAgain] = useState(false);
  const day = localDay();

  useEffect(() => {
    cloud.checkinsSince(day, player.id).then(setTodays, () => setTodays([]));
  }, [player.id, day]);

  if (todays === null) return <p className="hint">Loading&hellip;</p>;
  const last = todays.filter((c) => c.day === day).at(-1);

  return (
    <>
      <p className="hint">Hi {player.first_name}. <button className="btn ghost" onClick={onSignOut}>Sign out</button></p>
      {last && !again ? (
        <>
          <p className="hint">You already checked in today.</p>
          <PlanView plan={planFor(last.feel, last.day_kind)!} feel={last.feel} day={last.day_kind} onReset={() => setAgain(true)} resetLabel="Check in again" />
        </>
      ) : (
        <PlanFlow
          askWhere
          onDone={async (feel, location, kind) => {
            await cloud.addCheckin({ player_id: player.id, day, feel, location, day_kind: kind });
          }}
          savedNote="Saved. Your coaches can see today\u2019s answer."
        />
      )}
    </>
  );
}

export function PlanFlow({ askWhere, onDone, savedNote }: {
  askWhere: boolean;
  onDone?: (feel: Feel, location: Location | null, day: DayKind | null) => Promise<void>;
  savedNote?: string;
}) {
  const [feel, setFeel] = useState<Feel | null>(null);
  const [where, setWhere] = useState<Location | null | undefined>(undefined);
  const [day, setDay] = useState<DayKind | null>(null);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');

  const needWhere = askWhere && (feel === 'sore' || feel === 'pain');
  const whereDone = !needWhere || where !== undefined;
  const plan = feel && whereDone ? planFor(feel, day) : null;

  useEffect(() => {
    if (!plan || !feel || !onDone || status !== 'idle') return;
    setStatus('saving');
    onDone(feel, needWhere ? (where ?? null) : null, feel === 'pain' ? null : day).then(() => setStatus('saved'), () => setStatus('failed'));
  }, [plan, feel, where, day, onDone, needWhere, status]);

  function reset() {
    setFeel(null);
    setWhere(undefined);
    setDay(null);
    setStatus('idle');
    if (!navigator.userAgent.includes('jsdom')) window.scrollTo(0, 0);
  }

  if (!feel) return (
    <section aria-labelledby="q-feel">
      <h2 id="q-feel">How does your arm feel today?</h2>
      <div className="stack">
        {FEELS.map((f) => (
          <button key={f.id} className={`btn big choose feel-${f.id}`} onClick={() => setFeel(f.id)}>
            <span className="pick-label">{f.label}</span>
            <span className="pick-hint">{f.hint}</span>
          </button>
        ))}
      </div>
    </section>
  );

  const feelLine = <p className="hint">Arm: <strong>{FEELS.find((f) => f.id === feel)!.label}</strong> <button className="btn ghost" onClick={reset}>Change</button></p>;

  if (!whereDone) return (
    <section aria-labelledby="q-where">
      {feelLine}
      <h2 id="q-where">Where?</h2>
      <div className="two">
        {PLACES.map((p) => <button key={p.id} className="btn big" onClick={() => setWhere(p.id)}>{p.label}</button>)}
      </div>
      <p className="hint">This goes to your coaches and the athletic trainer. It doesn&rsquo;t change your exercises.</p>
    </section>
  );

  if (!plan) return (
    <section aria-labelledby="q-day">
      {feelLine}
      <h2 id="q-day">What kind of day is it?</h2>
      <div className="stack">
        {DAYS.map((d) => (
          <button key={d.id} className="btn big choose" onClick={() => setDay(d.id)}>
            <span className="pick-label">{d.label}</span>
            <span className="pick-hint">{d.hint}</span>
          </button>
        ))}
      </div>
    </section>
  );

  return (
    <>
      {status === 'saving' && <p className="hint" role="status">Saving&hellip;</p>}
      {status === 'saved' && savedNote && <p className="hint ok" role="status">{savedNote}</p>}
      {status === 'failed' && <p className="error" role="alert">Your answer didn&rsquo;t save. Tell your coach how your arm feels.</p>}
      <PlanView plan={plan} feel={feel} day={day} onReset={reset} />
    </>
  );
}

function PlanView({ plan, feel, day, onReset, resetLabel = 'Start over' }: { plan: Plan; feel: Feel; day: DayKind | null; onReset: () => void; resetLabel?: string }) {
  const feelLabel = FEELS.find((f) => f.id === feel)!.label;
  const dayLabel = day ? DAYS.find((d) => d.id === day)!.label : null;
  return (
    <section aria-live="polite">
      <p className="hint">{feelLabel}{dayLabel && feel !== 'pain' ? ` · ${dayLabel}` : ''}</p>
      <div className={`panel ${plan.stop ? 'hold' : ''}`}>
        <p className="big-word">{plan.headline}</p>
        {plan.say.length > 0 && <ul className="say">{plan.say.map((s) => <li key={s}>{s}</li>)}</ul>}
      </div>
      {plan.blocks.map((b) => (
        <div key={b.title} className="panel">
          <h2>{b.title}</h2>
          {b.note && <p className="hint">{b.note}</p>}
          {b.items.length > 0 && (
            <ol className="ex-list">
              {b.items.map((x) => (
                <li key={x.id}>
                  <strong>{x.name}</strong>{x.dose && <span className="dose"> {x.dose}</span>}
                  <div className="hint">{x.how}</div>
                </li>
              ))}
            </ol>
          )}
        </div>
      ))}
      <button className="btn big" onClick={onReset}>{resetLabel}</button>
    </section>
  );
}
