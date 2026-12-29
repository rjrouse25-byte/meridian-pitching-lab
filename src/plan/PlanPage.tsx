import { useCallback, useEffect, useState } from 'react';
import { client, player, type BullpenSummary, type RemoteCheckin, type RemotePlayer } from '../lib/playerApp';
import { logs } from '../lib/logs';
import { AREAS, DAYS, FEELS, PLAN_STATUS, feelFromCheckIn, planFor, type DayKind, type Feel, type Plan } from './plans';
import { ROLE_LABEL, addDays, carryFromYesterday, daysFromGamePlan, planForRole, schedule, withCarry, type GamePlanDays } from './cycle';
import { LogToday, MyDrills } from './PlayerLogs';
import { ExerciseFigure } from './figures';
import { Brand } from '../components/Brand';
import { useTopOn } from '../components/common';

/** Today's date in Boise, the same calendar the coach's phone uses. */
export function boiseDay(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Boise', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

// The player app. Signed in: two-tap arm check-in, today's plan and focus, and his own bullpens.
export function PlanPage() {
  const [me, setMe] = useState<RemotePlayer | null | undefined>(undefined);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      setMe(await player.me());
    } catch (e) {
      setError(navigator.onLine ? (e as Error).message : 'No connection. Try again when you have signal.');
      setMe(null);
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  return (
    <div className="app plan">
      <Brand who={me ? me.first_name : undefined} />
      {error && <p className="error">{error}</p>}
      {me === undefined && <p className="hint">Loading&hellip;</p>}
      {me && <PlayerHome me={me} onSignOut={async () => { await player.signOut(); await refresh(); }} />}
      {me === null && <SignIn onDone={refresh} />}
    </div>
  );
}

function SignIn({ onDone }: { onDone: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form className="stack signin" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      setError('');
      try {
        await player.signIn(name, pw);
        await onDone();
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
    }}>
      <h1>Sign in</h1>
      <label>Username<input autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} required /></label>
      <label>Password<input type="password" autoComplete="current-password" autoCapitalize="none" value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary big" disabled={busy}>{busy ? 'Signing in\u2026' : 'Sign in'}</button>
      <p className="hint">Your coach gives you your login.</p>
    </form>
  );
}

function PlayerHome({ me, onSignOut }: { me: RemotePlayer; onSignOut: () => void }) {
  const [tab, setTab] = useState<'today' | 'drills' | 'bullpens'>('today');
  useTopOn(tab);
  return (
    <>
      <header className="page-head">
        <h1>{tab === 'today' ? 'Today' : tab === 'drills' ? 'My drills' : 'My bullpens'}</h1>
        <button className="btn ghost" onClick={onSignOut}>Sign out</button>
      </header>
      {tab === 'today' ? <Today me={me} /> : tab === 'drills' ? <MyDrills me={me} /> : <Bullpens me={me} />}
      <nav className="tabs" aria-label="Sections">
        <a href="#today" className={tab === 'today' ? 'on' : ''} aria-current={tab === 'today' ? 'page' : undefined} onClick={(e) => { e.preventDefault(); setTab('today'); }}>Today</a>
        <a href="#drills" className={tab === 'drills' ? 'on' : ''} aria-current={tab === 'drills' ? 'page' : undefined} onClick={(e) => { e.preventDefault(); setTab('drills'); }}>My drills</a>
        <a href="#bullpens" className={tab === 'bullpens' ? 'on' : ''} aria-current={tab === 'bullpens' ? 'page' : undefined} onClick={(e) => { e.preventDefault(); setTab('bullpens'); }}>My bullpens</a>
      </nav>
    </>
  );
}

function Today({ me }: { me: RemotePlayer }) {
  const day = boiseDay();
  const [todays, setTodays] = useState<RemoteCheckin[] | null>(me.arm_permission ? null : []);
  const [again, setAgain] = useState(false);
  const load = useCallback(async () => {
    if (!me.arm_permission) return;
    setTodays(await player.checkins(me.id, day).catch(() => []));
  }, [me.id, me.arm_permission, day]);
  useEffect(() => { void load(); }, [load]);

  const last = todays?.filter((c) => c.day === day).at(-1);
  const feel = last ? feelFromCheckIn(last.arm_scale, last.flag) : null;
  const [askedFeel, setAskedFeel] = useState<Feel | null>(null);
  const [lastBullpen, setLastBullpen] = useState<string | null>(null);
  useEffect(() => {
    player.bullpens(me.id).then((b) => setLastBullpen(b.filter((x) => x.date <= day).map((x) => x.date).sort().at(-1) ?? null), () => undefined);
  }, [me.id, day]);
  const planFeel: Feel | null = me.arm_permission ? (last && !again ? feel : null) : askedFeel;
  const showPlan = planFeel !== null;

  return (
    <>
      {me.focus.length > 0 && (
        <section className="panel focus">
          <h2>Your focus</h2>
          {me.focus.length === 1 ? <p className="big-line">{me.focus[0]}</p> : <ol className="big-list">{me.focus.map((f) => <li key={f}>{f}</li>)}</ol>}
        </section>
      )}

      {me.arm_permission && todays === null && <p className="hint">Loading&hellip;</p>}
      {me.arm_permission && todays && (!last || again) && (
        <CheckIn lastScale={null} onSave={async (c) => { await player.checkIn({ player_id: me.id, day, ...c }); setAgain(false); await load(); }} />
      )}
      {last && !again && (
        <p className="hint checked">
          Arm today: <strong>{last.flag === 'pain' ? 'Pain' : last.flag === 'restriction' ? 'Restriction' : last.arm_scale}</strong>
          {last.areas.length > 0 && ` (${last.areas.join(', ')})`}. Your coach can see it.{' '}
          <button className="btn ghost" onClick={() => setAgain(true)}>Change</button>
        </p>
      )}

      {!me.arm_permission && !askedFeel && (
        <section aria-labelledby="q-feel">
          <h2 id="q-feel">How does your arm feel today?</h2>
          <div className="stack">
            {FEELS.map((f) => (
              <button key={f.id} className={`btn big choose feel-${f.id}`} onClick={() => setAskedFeel(f.id)}>
                <span className="pick-label">{f.label}</span>
                <span className="pick-hint">{f.hint}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {showPlan && planFeel === 'pain' && <PlanView plan={planFor('pain', null)!} feel="pain" day={null} onReset={() => setAskedFeel(null)} resetLabel="Change" hideReset={!!last} />}
      {showPlan && planFeel !== 'pain' && me.trainer_program.length > 0 && (
        <section className="panel trainer">
          <h2>From the athletic trainer</h2>
          {me.trainer_note && <p>{me.trainer_note}</p>}
          <ol className="ex-list">{me.trainer_program.map((x, i) => <li key={i}><strong>{x}</strong></li>)}</ol>
          <p className="hint">Do this in place of the regular arm care until the athletic trainer says you&rsquo;re done. If anything hurts, stop and tell them.</p>
        </section>
      )}
      {showPlan && planFeel !== 'pain' && me.trainer_program.length === 0 && <Cycle feel={planFeel!} lastBullpen={lastBullpen} gamePlan={me.game_plan as GamePlanDays | null | undefined} playerId={me.id} />}
      <LogToday me={me} role={planFeel === 'pain' ? 'stop' : me.trainer_program.length ? 'trainer' : (daysFromGamePlan(me.game_plan as GamePlanDays | null | undefined, day) ?? schedule(day, lastBullpen))[0]?.role ?? ''} />
    </>
  );
}

export function CheckIn({ lastScale, onSave }: { lastScale: number | null; onSave: (c: { arm_scale: number | null; areas: string[]; flag: '' | 'pain' | 'restriction' }) => Promise<void> }) {
  const [scale, setScale] = useState<number | null>(null);
  const [areas, setAreas] = useState<string[]>([]);
  const [flag, setFlag] = useState<'' | 'pain' | 'restriction'>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toggle = (x: string) => setAreas(areas.includes(x) ? areas.filter((y) => y !== x) : [...areas, x]);

  return (
    <section className="panel" aria-labelledby="q-arm">
      <h2 id="q-arm">How sore is your arm?</h2>
      <p className="hint">Lower is better.{lastScale !== null ? ` Last time: ${lastScale}.` : ''}</p>
      <div className="scale" role="group" aria-label="Arm soreness, 0 none to 10 worst">
        {Array.from({ length: 11 }, (_, n) => (
          <button key={n} type="button" className={`scale-n ${scale === n ? 'on' : ''}`} aria-pressed={scale === n} onClick={() => setScale(scale === n ? null : n)}>{n}</button>
        ))}
      </div>
      <div className="scale-ends" aria-hidden="true"><span>0 = no soreness</span><span>10 = worst soreness</span></div>
      {!!scale && (
        <>
          <p className="label">Where?</p>
          <div className="chips">
            {AREAS.map((x) => <button key={x} type="button" className={`chip ${areas.includes(x) ? 'on' : ''}`} aria-pressed={areas.includes(x)} onClick={() => toggle(x)}>{x}</button>)}
          </div>
        </>
      )}
      <div className="chips">
        <button type="button" className={`chip warn-chip ${flag === 'pain' ? 'on' : ''}`} aria-pressed={flag === 'pain'} onClick={() => setFlag(flag === 'pain' ? '' : 'pain')}>Pain, not just soreness</button>
        <button type="button" className={`chip warn-chip ${flag === 'restriction' ? 'on' : ''}`} aria-pressed={flag === 'restriction'} onClick={() => setFlag(flag === 'restriction' ? '' : 'restriction')}>A doctor or trainer limited me</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary big" disabled={busy || (scale === null && !flag)} onClick={async () => {
        setBusy(true);
        setError('');
        try {
          await onSave({ arm_scale: scale, areas: scale ? areas : [], flag });
        } catch {
          setError('That didn\u2019t save. Check your connection and try again, or tell your coach at practice.');
        } finally {
          setBusy(false);
        }
      }}>{busy ? 'Saving\u2026' : 'Save'}</button>
    </section>
  );
}

function rate(n: number, d: number): string {
  return d ? `${Math.round((n / d) * 100)}% (${n} of ${d})` : 'none called';
}

function Bullpens({ me }: { me: RemotePlayer }) {
  const [rows, setRows] = useState<BullpenSummary[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { player.bullpens(me.id).then(setRows, (e) => setError((e as Error).message)); }, [me.id]);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 15000);
    return () => clearInterval(t);
  }, [load]);

  if (error) return <p className="error">{error}</p>;
  if (!rows) return <p className="hint">Loading&hellip;</p>;
  if (!rows.length) return <p className="empty hint">Your bullpens show up here as soon as you throw one.</p>;
  const pretty = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return (
    <>
      <p className="hint">On target and in the zone count only pitches that were called. Compare yourself with yourself.</p>
      {rows.map((b) => (
        <section key={`${b.date}-${b.thrown}-${b.scored}-${b.highMph}`} className="panel pen">
          <div className="row">
            <h2 className="grow">{pretty(b.date)}{b.effort ? ` · ${b.effort}` : ''}</h2>
            {b.live && <span className="pill warn">In progress</span>}
          </div>
          <div className="pen-stats">
            <div><strong>{b.thrown}</strong><span>pitches</span></div>
            <div><strong>{rate(b.targets, b.scored)}</strong><span>on target</span></div>
            <div><strong>{rate(b.zone, b.scored)}</strong><span>in the zone</span></div>
            <div><strong>{b.highMph !== null ? `${b.highMph}` : '\u2013'}</strong><span>{b.reads ? `top mph, avg ${Math.round(b.meanMph ?? 0)} (${b.reads} on radar)` : 'no radar'}</span></div>
          </div>
          {b.types.length > 1 && (
            <ul className="type-lines">
              {b.types.map((t) => (
                <li key={t.type}><strong>{t.type}</strong>: {t.thrown} thrown, on target {rate(t.targets, t.scored)}{t.highMph !== null ? `, top ${t.highMph}` : ''}</li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}

/** Today's piece of the plan and every day up to his next bullpen. */
const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

/** Built so far and the road to a full game, from the coach's plan. Dates are the earliest if every step goes well. */
function RoadToGame({ gp }: { gp: GamePlanDays & { built?: number; target?: number; fullBy?: string | null } }) {
  if (!gp.target) return null;
  const line = gp.state === 'catch-play' ? 'Catch play first, then your first 20-pitch outing.'
    : gp.state === 'holding' ? 'Next outing repeats your last one. Your coach will tell you why.'
      : gp.state === 'full' ? 'You are built up to a full game.'
        : null;
  return (
    <section className="panel road" aria-label="Road to a full game">
      <h2>Road to a full game</h2>
      <p className="big-line"><strong>{gp.built ?? 0}</strong> of {gp.target} pitches built</p>
      {line && <p>{line}</p>}
      {gp.next && <p>Next outing: <strong>{gp.next.pitches} pitches</strong>, {shortDate(gp.next.date)} at the earliest.</p>}
      {gp.road.length > 1 && (
        <ol className="road-steps">{gp.road.slice(1).map((m) => <li key={m.date}>{shortDate(m.date)}: {m.pitches}</li>)}</ol>
      )}
      {gp.fullBy && gp.state !== 'full' && <p className="hint">Full game by {shortDate(gp.fullBy)} if every step feels good. Pain or a bad check-in always comes first; missed days are never made up.</p>}
    </section>
  );
}

export function Cycle({ feel, lastBullpen, gamePlan, playerId }: { feel: Feel; lastBullpen: string | null; gamePlan?: GamePlanDays | null; playerId: string }) {
  const today = boiseDay();
  const fromCoach = daysFromGamePlan(gamePlan, today);
  const days = fromCoach ?? schedule(today, lastBullpen);
  const [pick, setPick] = useState(0);
  const yesterday = addDays(today, -1);
  const [yDone, setYDone] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (fromCoach) return;
    logs(client('player')).armCare([playerId], yesterday).then((r) => setYDone(r.find((x) => x.day === yesterday)?.done ?? null), () => setYDone(undefined));
  }, [playerId, yesterday, !!fromCoach]);
  const carry = !fromCoach && yDone !== undefined ? carryFromYesterday(schedule(yesterday, lastBullpen, undefined, 1)[0].role, yDone, days[0].role, feel) : null;
  const sel = days[Math.min(pick, days.length - 1)];
  const label = (d: string, i: number) => (i === 0 ? 'Today' : new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' }));
  const plan = pick === 0 ? withCarry(planForRole(feel, sel.role), carry) : planForRole('good', sel.role);
  const title = fromCoach ? 'Until your next outing' : 'Your week';
  return (
    <>
      {fromCoach && gamePlan && <RoadToGame gp={gamePlan} />}
      <section aria-label={title}>
        <div className="cycle" role="tablist" aria-label={title}>
          {days.map((d, i) => (
            <button key={d.date} role="tab" aria-selected={i === pick} className={`cycle-day ${i === pick ? 'on' : ''} role-${d.role}`} onClick={() => setPick(i)}>
              <span className="cycle-when">{label(d.date, i)}</span>
              <span className="cycle-what">{ROLE_LABEL[d.role]}</span>
            </button>
          ))}
        </div>
        {pick > 0 && <p className="hint">If your arm feels good that day.</p>}
        {sel.throwing && (pick > 0 || feel === 'good') && <p className="panel throw-line"><strong>{sel.throwing}</strong></p>}
        <PlanView plan={plan} feel={pick === 0 ? feel : 'good'} day={null} onReset={() => setPick(0)} resetLabel="Back to today" hideReset={pick === 0} quiet note={pick === 0 ? carry?.line : null} />
      </section>
    </>
  );
}

/** Arm care: by his check-in when there is one, otherwise by asking how the arm feels. */
export function PlanFlow({ fixedFeel }: { fixedFeel?: Feel }) {
  const [feel, setFeel] = useState<Feel | null>(fixedFeel ?? null);
  const [day, setDay] = useState<DayKind | null>(null);
  const plan = feel ? planFor(feel, day) : null;

  function reset() {
    if (!fixedFeel) setFeel(null);
    setDay(null);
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

  if (!plan) return (
    <section aria-labelledby="q-day">
      {!fixedFeel && <p className="hint">Arm: <strong>{FEELS.find((f) => f.id === feel)!.label}</strong> <button className="btn ghost" onClick={reset}>Change</button></p>}
      <h2 id="q-day">What kind of day is it?</h2>
      <div className="day-picks">
        {DAYS.map((d) => (
          <button key={d.id} className="btn big choose" onClick={() => setDay(d.id)}>
            <span className="pick-label">{d.label}</span>
            <span className="pick-hint">{d.hint}</span>
          </button>
        ))}
      </div>
    </section>
  );

  return <PlanView plan={plan} feel={feel} day={day} onReset={reset} resetLabel={fixedFeel ? 'Pick another kind of day' : 'Start over'} hideReset={fixedFeel === 'pain'} />;
}

function PlanView({ plan, feel, day, onReset, resetLabel, hideReset, quiet, note }: { plan: Plan; feel: Feel; day: DayKind | null; onReset: () => void; resetLabel: string; hideReset?: boolean; quiet?: boolean; note?: string | null }) {
  const dayLabel = day ? DAYS.find((d) => d.id === day)!.label : null;
  return (
    <section aria-live="polite">
      {!quiet && <p className="hint">{FEELS.find((f) => f.id === feel)!.label}{dayLabel && feel !== 'pain' ? ` · ${dayLabel}` : ''}</p>}
      <div className={`panel ${plan.stop ? 'hold' : ''}`}>
        <p className="big-word">{plan.headline}</p>
        {plan.say.length > 0 && <ul className="say">{plan.say.map((s) => <li key={s}>{s}</li>)}</ul>}
        {note && <p className="moved-line">{note}</p>}
      </div>
      {PLAN_STATUS === 'draft' && !plan.stop && <p className="hint draft-note">Draft routine, still being reviewed by your coaches.</p>}
      {plan.blocks.map((b) => b.items.length === 0 ? (
        <div key={b.title} className="panel">
          <h2>{b.title}</h2>
          {b.note && <p className="hint">{b.note}</p>}
        </div>
      ) : (
        <details key={b.title} className="panel block" open={plan.blocks.length === 1}>
          <summary>
            <h2>{b.title}</h2>
            <span className="hint">{b.items.length} {b.items.length === 1 ? 'move' : 'moves'}{b.note ? `. ${b.note}` : ''}</span>
          </summary>
          {(
            <ol className="ex-list">
              {b.items.map((x) => (
                <li key={x.id} className="ex-item">
                  <ExerciseFigure id={x.id} size={72} />
                  <details className="ex-text">
                    <summary><strong>{x.name}</strong>{x.dose && <span className="dose">{x.dose}</span>}</summary>
                    <p className="hint">{x.how}</p>
                  </details>
                </li>
              ))}
            </ol>
          )}
        </details>
      ))}
      {!hideReset && <button className="btn big" onClick={onReset}>{resetLabel}</button>}
    </section>
  );
}
