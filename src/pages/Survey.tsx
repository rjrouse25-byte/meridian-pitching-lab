import { useEffect, useState } from 'react';
import { newId } from '../db';
import { boiseDate, prettyDate } from '../lib/bullpen';
import { addDays } from '../lib/readiness';
import { readSurveyLink, sendReport, surveyRoster } from '../lib/survey';

const KINDS = ['Bullpen', 'Lesson', 'Game', 'Live hitters'];
const ME = 'survey.player.code';

/** A player's weekly throwing survey. No login, no health questions. */
export function Survey({ query = '' }: { query?: string }) {
  const [key] = useState(() => readSurveyLink(query));
  const [roster, setRoster] = useState<Array<[string, string]> | null>(null);
  const [code, setCode] = useState(() => localStorage.getItem(ME) ?? '');
  const [days, setDays] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState(KINDS[0]);
  const today = boiseDate();
  const [date, setDate] = useState(today);
  const [pitches, setPitches] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!key) return;
    surveyRoster(key).then(setRoster).catch(() => { setRoster([]); setError('Could not load the name list. Check your signal and open the link again.'); });
  }, [key]);

  if (!key) return <div className="panel"><h1>Throwing check</h1><p>This link is not complete. Ask Coach for the survey link again.</p></div>;

  const last7 = Array.from({ length: 7 }, (_, i) => addDays(today, -i));
  const toggle = (d: string) => setDays((xs) => (xs.includes(d) ? xs.filter((x) => x !== d) : [...xs, d]));

  async function send() {
    setError('');
    if (!code) { setError('Pick your name first.'); return; }
    let outing = null;
    if (adding) {
      const n = Number(pitches);
      if (!Number.isInteger(n) || n < 1 || n > 150) { setError('Enter how many pitches, 1 to 150.'); return; }
      outing = { date, pitches: n, kind };
    }
    setState('sending');
    try {
      const all = outing && !days.includes(outing.date) ? [...days, outing.date] : days;
      await sendReport(key!, newId(), { code, days: all.sort(), outing });
      localStorage.setItem(ME, code);
      setState('sent');
    } catch {
      setState('error');
      setError('Not sent. Check your signal and press Send again.');
    }
  }

  if (state === 'sent') {
    return (
      <div className="panel survey">
        <h1>Sent. Thanks!</h1>
        <p>Coach will see it on his phone. If anything hurts, don't throw, and tell Coach and the athletic trainer in person.</p>
        <button className="btn" onClick={() => { setState('idle'); setDays([]); setAdding(false); setPitches(''); }}>Send another</button>
      </div>
    );
  }

  return (
    <div className="survey">
      <h1>Throwing check</h1>
      <p className="hint">Takes 20 seconds. Count every day you threw a baseball: catch play, bullpens, lessons, games.</p>

      <section className="panel">
        <h2>Your name</h2>
        {!roster ? <p>Loading…</p> : (
          <select value={code} onChange={(e) => setCode(e.target.value)} aria-label="Your name">
            <option value="">Pick your name</option>
            {roster.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
          </select>
        )}
      </section>

      <section className="panel">
        <h2>Days you threw, last 7 days</h2>
        <div className="chips">
          {last7.map((d) => (
            <button key={d} type="button" className={`chip ${days.includes(d) ? 'on' : ''}`} aria-pressed={days.includes(d)} onClick={() => toggle(d)}>
              {d === today ? 'Today' : prettyDate(d)}
            </button>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2>Pitching outside team practice</h2>
        {!adding ? (
          <button className="btn" onClick={() => setAdding(true)}>Add a bullpen, lesson or game</button>
        ) : (
          <div className="stack">
            <label>What <select value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
            <label>Day <select value={date} onChange={(e) => setDate(e.target.value)}>{last7.map((d) => <option key={d} value={d}>{d === today ? 'Today' : prettyDate(d)}</option>)}</select></label>
            <label>Pitches <input inputMode="numeric" value={pitches} onChange={(e) => setPitches(e.target.value.replace(/\D/g, ''))} size={4} /></label>
            <button className="btn ghost" onClick={() => { setAdding(false); setPitches(''); }}>Remove</button>
          </div>
        )}
      </section>

      <p className="hint">If anything hurts, don't throw. Tell Coach and the athletic trainer in person.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary" disabled={state === 'sending'} onClick={send}>{state === 'sending' ? 'Sending…' : 'Send'}</button>
    </div>
  );
}
