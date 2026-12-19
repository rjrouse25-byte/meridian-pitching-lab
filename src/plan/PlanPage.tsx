import { useState } from 'react';
import { DAYS, FEELS, PLAN_STATUS, planFor, type DayKind, type Feel, type Plan } from './plans';

// The player-facing daily plan. No login, no names, and nothing is saved or sent anywhere.
export function PlanPage() {
  const [feel, setFeel] = useState<Feel | null>(null);
  const [day, setDay] = useState<DayKind | null>(null);
  const plan = feel ? planFor(feel, day) : null;
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  function reset() {
    setFeel(null);
    setDay(null);
    if (!navigator.userAgent.includes('jsdom')) window.scrollTo(0, 0);
  }

  return (
    <div className="app plan">
      {PLAN_STATUS === 'draft' && (
        <p className="draft-banner" role="note">Draft for coach review. Not for players yet.</p>
      )}
      <header className="page-head"><div><h1>Today&rsquo;s arm plan</h1><p className="hint">{today}</p></div></header>

      {!feel && (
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
      )}

      {feel && !plan && (
        <section aria-labelledby="q-day">
          <p className="hint">Arm: <strong>{FEELS.find((f) => f.id === feel)!.label}</strong> <button className="btn ghost" onClick={reset}>Change</button></p>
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
      )}

      {plan && feel && <PlanView plan={plan} feel={feel} day={day} onReset={reset} />}

      <footer className="hint plan-foot">
        This page doesn&rsquo;t save your answers or know who you are. It is not medical advice or a medical clearance. If something hurts, tell your coach and the athletic trainer.
      </footer>
    </div>
  );
}

function PlanView({ plan, feel, day, onReset }: { plan: Plan; feel: Feel; day: DayKind | null; onReset: () => void }) {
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
      <button className="btn big" onClick={onReset}>Start over</button>
    </section>
  );
}
