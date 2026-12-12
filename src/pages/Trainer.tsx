import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { db, displayName, firstName } from '../db';
import { Photo, speakName } from '../components/common';
import { checkAnswer } from '../lib/names';
import { applyReview, buildQueue, gradeFor, newMemoryCards, percent, pickChoices } from '../lib/memory';
import type { Athlete, Direction, Level, MemoryCard } from '../types';

type Mode = 'daily' | 'learn' | 'quick' | 'test';
interface Item { athleteId: string; direction: Direction; requeued?: boolean }
interface Result { item: Item; correct: boolean; ms: number; answered: Athlete | null; typed: string }

const SESSION_MS = 5 * 60 * 1000;
const LEARN_BATCH = 5;

export function Trainer() {
  const athletes = useLiveQuery(() => db.athletes.filter((a) => !a.archived).toArray(), []);
  const cards = useLiveQuery(() => db.memory.toArray(), []);
  const reviews = useLiveQuery(() => db.reviews.toArray(), []);
  const confusions = useLiveQuery(() => db.confusions.toArray(), []);
  const tests = useLiveQuery(() => db.retention.orderBy('at').toArray(), []);
  const [session, setSession] = useState<{ mode: Mode; items: Item[] } | null>(null);
  const [quickLevel, setQuickLevel] = useState<Level>('');

  if (!athletes || !cards || !reviews || !confusions || !tests) return null;

  const byId = new Map(athletes.map((a) => [a.id, a]));
  const activeCards = cards.filter((c) => byId.has(c.athleteId));
  const learnedIds = new Set(activeCards.map((c) => c.athleteId));
  const unlearned = athletes.filter((a) => !learnedIds.has(a.id));
  const now = new Date();
  const due = activeCards.filter((c) => c.due <= now.getTime());
  const weekAgo = Date.now() - 7 * 864e5;
  const recent = reviews.filter((r) => (r.mode === 'daily' || r.mode === 'learn') && Date.parse(r.at) >= weekAgo);
  const recentCorrect = recent.filter((r) => r.correct);
  const avgMs = recentCorrect.length ? Math.round(recentCorrect.reduce((s, r) => s + r.responseMs, 0) / recentCorrect.length) : null;

  // Confusion pairs, counted both ways.
  const pairCounts = new Map<string, number>();
  for (const c of confusions) {
    if (!byId.has(c.a) || !byId.has(c.b)) continue;
    const key = [c.a, c.b].sort().join('|');
    pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
  }
  const pairs = [...pairCounts.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5);

  // Retention checks at about 1 and 4 weeks after you started learning.
  const firstLearn = activeCards.reduce<number | null>((m, c) => (m === null || Date.parse(c.learnedAt) < m ? Date.parse(c.learnedAt) : m), null);
  const lastTest = tests.length ? Date.parse(tests[tests.length - 1].at) : null;
  const testDue = firstLearn !== null && [7, 28].some((d) => Date.now() >= firstLearn + d * 864e5 && (lastTest === null || lastTest < firstLearn + d * 864e5));

  function start(mode: Mode) {
    if (!athletes || !cards) return;
    let items: Item[] = [];
    if (mode === 'daily') items = buildQueue(activeCards, new Date()).map((c) => ({ athleteId: c.athleteId, direction: c.direction }));
    if (mode === 'learn') items = unlearned.slice(0, LEARN_BATCH).map((a) => ({ athleteId: a.id, direction: 'f2n' }));
    if (mode === 'quick') items = shuffle(athletes.filter((a) => !quickLevel || a.level === quickLevel)).map((a) => ({ athleteId: a.id, direction: 'f2n' }));
    if (mode === 'test') items = shuffle(athletes.filter((a) => learnedIds.has(a.id))).map((a) => ({ athleteId: a.id, direction: 'f2n' }));
    setSession({ mode, items });
  }

  if (session) {
    return <Session mode={session.mode} items={session.items} athletes={athletes} cards={activeCards} confusions={confusions.map((c) => [c.a, c.b])} onExit={() => setSession(null)} />;
  }

  return (
    <div>
      <header className="page-head"><h1>Names and faces</h1></header>
      {athletes.length < 4 ? (
        <div className="empty"><p>Add at least four athletes to start training.</p><p className="hint">The fictional practice roster in Settings works for trying it out.</p></div>
      ) : (
        <>
          <div className="stats">
            <div><strong>{due.length}</strong><span>reviews due</span></div>
            <div><strong>{learnedIds.size} of {athletes.length}</strong><span>athletes learned</span></div>
            <div><strong>{percent(recentCorrect.length, recent.length)}</strong><span>correct, last 7 days ({recent.length} answers)</span></div>
            <div><strong>{avgMs === null ? 'No data yet' : `${(avgMs / 1000).toFixed(1)} s`}</strong><span>average correct answer time</span></div>
          </div>
          <div className="stack">
            <button className="btn primary big" disabled={!due.length} onClick={() => start('daily')}>
              {due.length ? `Daily review (up to 5 minutes)` : 'No reviews due right now'}
            </button>
            <button className="btn big" disabled={!unlearned.length} onClick={() => start('learn')}>
              {unlearned.length ? `Learn ${Math.min(LEARN_BATCH, unlearned.length)} new athletes (${unlearned.length} left)` : 'Everyone is learned'}
            </button>
            <div className="row">
              <select value={quickLevel} onChange={(e) => setQuickLevel(e.target.value as Level)} aria-label="Level for quick review">
                <option value="">All levels</option><option>Varsity</option><option>JV</option><option>Freshman</option>
              </select>
              <button className="btn" onClick={() => start('quick')}>Pre-practice quick review</button>
            </div>
            <button className={`btn ${testDue ? 'primary' : ''}`} disabled={!learnedIds.size} onClick={() => start('test')}>
              {testDue ? 'Full roster check is due' : 'Full roster check'}
            </button>
          </div>

          {pairs.length > 0 && (
            <section className="panel">
              <h2>Names you mix up</h2>
              {pairs.map(([key, n]) => {
                const [x, y] = key.split('|').map((i) => byId.get(i)!);
                return (
                  <div key={key} className="pair">
                    <div className="stack center"><Photo athlete={x} size={72} /><span>{displayName(x)}</span><span className="hint">{x.faceCue}</span></div>
                    <span className="hint">{n}x</span>
                    <div className="stack center"><Photo athlete={y} size={72} /><span>{displayName(y)}</span><span className="hint">{y.faceCue}</span></div>
                  </div>
                );
              })}
              <p className="hint">Mixed-up athletes show up as choices for each other more often until you separate them.</p>
            </section>
          )}

          {tests.length > 0 && (
            <section className="panel">
              <h2>Full roster checks</h2>
              <table className="table">
                <thead><tr><th>Date</th><th>Correct</th><th>Average time</th></tr></thead>
                <tbody>
                  {[...tests].reverse().map((t) => (
                    <tr key={t.id}><td>{new Date(t.at).toLocaleDateString()}</td><td>{t.correct} of {t.total} ({percent(t.correct, t.total)})</td><td>{(t.avgMs / 1000).toFixed(1)} s</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

type SR = { start: () => void; stop: () => void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; lang: string; interimResults: boolean };
function getRecognizer(): SR | null {
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  const C = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return C ? new C() : null;
}

function Session({ mode, items: initial, athletes, cards, confusions, onExit }: {
  mode: Mode; items: Item[]; athletes: Athlete[]; cards: MemoryCard[]; confusions: string[][]; onExit: () => void;
}) {
  const [items, setItems] = useState(initial);
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<'study' | 'ask' | 'feedback' | 'done'>(mode === 'learn' ? 'study' : 'ask');
  const [typed, setTyped] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [listening, setListening] = useState(false);
  const startedAt = useRef(Date.now());
  const shownAt = useRef(Date.now());
  const inputRef = useRef<HTMLInputElement>(null);

  const item = items[i];
  const athlete = item ? athletes.find((a) => a.id === item.athleteId) : undefined;
  const confusedIds = useMemo(
    () => (item ? confusions.filter((p) => p.includes(item.athleteId)).flat().filter((x) => x !== item.athleteId) : []),
    [item, confusions],
  );
  const choices = useMemo(
    () => (item && item.direction === 'n2f' ? pickChoices(item.athleteId, athletes, confusedIds) : []),
    [item, athletes, confusedIds],
  );

  useEffect(() => {
    shownAt.current = Date.now();
    setTyped('');
    setRevealed(false);
    if (phase === 'ask' && item?.direction === 'f2n' && mode !== 'quick') setTimeout(() => inputRef.current?.focus(), 50);
  }, [i, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!item || !athlete || phase === 'done') {
    const correct = results.filter((r) => r.correct).length;
    return (
      <div className="session">
        <h1>Session complete</h1>
        <p className="big-number">{correct} of {results.length} correct</p>
        {results.some((r) => !r.correct) && (
          <section className="panel">
            <h2>Missed</h2>
            {results.filter((r) => !r.correct).map((r, k) => {
              const a = athletes.find((x) => x.id === r.item.athleteId)!;
              return <div key={k} className="row"><Photo athlete={a} size={48} /><span>{displayName(a)}{r.answered ? `, not ${displayName(r.answered)}` : ''}</span></div>;
            })}
          </section>
        )}
        <button className="btn primary" onClick={onExit}>Done</button>
      </div>
    );
  }

  async function record(correct: boolean, answered: Athlete | null) {
    if (!item || !athlete) return;
    const ms = Date.now() - shownAt.current;
    const r: Result = { item, correct, ms, answered, typed };
    setResult(r);
    setResults((prev) => [...prev, r]);
    const now = new Date();
    const grade = gradeFor(correct, ms, item.direction);
    const cardId = `${item.athleteId}:${item.direction}`;
    if (mode === 'daily') {
      const card = cards.find((c) => c.id === cardId) ?? (await db.memory.get(cardId));
      if (card) await db.memory.put(applyReview(card, grade, now));
      if (!correct && !item.requeued) setItems((prev) => [...prev, { ...item, requeued: true }]);
    }
    if (mode === 'learn') {
      const fresh = newMemoryCards(item.athleteId, now);
      await db.memory.bulkPut([applyReview(fresh[0], grade, now), fresh[1]]);
    }
    await db.reviews.add({ cardId, athleteId: item.athleteId, direction: item.direction, at: now.toISOString(), correct, responseMs: ms, rating: grade, answeredAthleteId: answered?.id ?? null, mode });
    if (answered && answered.id !== item.athleteId) await db.confusions.add({ a: item.athleteId, b: answered.id, at: now.toISOString() });
    setPhase('feedback');
  }

  async function next() {
    const timeUp = mode === 'daily' && Date.now() - startedAt.current > SESSION_MS;
    if (i + 1 >= items.length || timeUp) {
      if (mode === 'test') {
        const all = [...results];
        const correct = all.filter((r) => r.correct);
        await db.retention.add({ at: new Date().toISOString(), total: all.length, correct: correct.length, avgMs: correct.length ? correct.reduce((s, r) => s + r.ms, 0) / correct.length : 0 });
      }
      setPhase('done');
      return;
    }
    setI(i + 1);
    setResult(null);
    setPhase(mode === 'learn' ? 'study' : 'ask');
  }

  function submitTyped() {
    if (!athlete) return;
    const { correct, confusedWith } = checkAnswer(typed, athlete, athletes);
    void record(correct, confusedWith);
  }

  function listen() {
    const rec = getRecognizer();
    if (!rec) return;
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (e) => setTyped(e.results[0][0].transcript);
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  }

  const remaining = Math.max(0, Math.ceil((SESSION_MS - (Date.now() - startedAt.current)) / 60000));

  return (
    <div className="session">
      <div className="session-top">
        <button className="btn ghost" onClick={() => setPhase('done')}>End</button>
        <span className="hint">{i + 1} of {items.length}{mode === 'daily' ? `, about ${remaining} min left` : ''}</span>
      </div>

      {phase === 'study' && (
        <div className="stack center">
          <Photo athlete={athlete} size={240} />
          <h1>{displayName(athlete)}</h1>
          {athlete.pronunciation && <p className="hint">Say it: {athlete.pronunciation}</p>}
          <button className="btn ghost" onClick={() => speakName(athlete)}>Hear it</button>
          <div className="panel private">
            {athlete.faceCue || athlete.mnemonic ? (
              <>
                {athlete.faceCue && <p><strong>Feature:</strong> {athlete.faceCue}</p>}
                {athlete.mnemonic && <p><strong>Picture:</strong> {athlete.mnemonic}</p>}
              </>
            ) : (
              <p className="hint">Pick one distinctive feature, turn the name into a picture, and imagine the picture on that feature. <a href={`#/athlete/${athlete.id}`}>Write it down on his profile</a>.</p>
            )}
          </div>
          <button className="btn primary big" onClick={() => setPhase('ask')}>Test me</button>
        </div>
      )}

      {phase === 'ask' && item.direction === 'f2n' && mode !== 'quick' && (
        <div className="stack center">
          <Photo athlete={athlete} size={240} />
          <form className="answer" onSubmit={(e) => { e.preventDefault(); submitTyped(); }}>
            <input ref={inputRef} value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="His name" autoComplete="off" autoCapitalize="words" spellCheck={false} />
            <button className="btn primary" type="submit" disabled={!typed.trim()}>Check</button>
          </form>
          <div className="row">
            {getRecognizer() && <button className="btn" onClick={listen} disabled={listening}>{listening ? 'Listening' : 'Say it'}</button>}
            <button className="btn ghost" onClick={() => void record(false, null)}>I don't know</button>
          </div>
        </div>
      )}

      {phase === 'ask' && mode === 'quick' && (
        <div className="stack center">
          <Photo athlete={athlete} size={240} />
          {revealed ? (
            <>
              <h1>{displayName(athlete)}</h1>
              <div className="row">
                <button className="btn primary" onClick={() => void record(true, null).then(next)}>Knew it</button>
                <button className="btn" onClick={() => void record(false, null).then(next)}>Missed it</button>
              </div>
            </>
          ) : (
            <button className="btn big" onClick={() => setRevealed(true)}>Show name</button>
          )}
        </div>
      )}

      {phase === 'ask' && item.direction === 'n2f' && (
        <div className="stack center">
          <h1>{displayName(athlete)}</h1>
          <button className="btn ghost" onClick={() => speakName(athlete)}>Hear it</button>
          <div className="choices">
            {choices.map((c) => (
              <button key={c.id} className="choice" onClick={() => void record(c.id === athlete.id, c.id === athlete.id ? null : c)} aria-label={`Choice ${choices.indexOf(c) + 1}`}>
                <Photo athlete={c} size={140} />
              </button>
            ))}
          </div>
        </div>
      )}

      {phase === 'feedback' && result && (
        <div className="stack center">
          <p className={result.correct ? 'ok big-word' : 'miss big-word'}>{result.correct ? 'Correct' : 'Not quite'}</p>
          <Photo athlete={athlete} size={200} />
          <h1>{displayName(athlete)}</h1>
          {!result.correct && result.answered && (
            <div className="pair">
              <div className="stack center"><Photo athlete={result.answered} size={72} /><span>That is {firstName(result.answered)}</span><span className="hint">{result.answered.faceCue}</span></div>
            </div>
          )}
          {(athlete.faceCue || athlete.mnemonic) && <p className="hint">{[athlete.faceCue, athlete.mnemonic].filter(Boolean).join('. ')}</p>}
          <p className="hint">{(result.ms / 1000).toFixed(1)} s</p>
          <button className="btn ghost" onClick={() => speakName(athlete)}>Hear it</button>
          <button className="btn primary big" onClick={() => void next()} autoFocus>Next</button>
        </div>
      )}
    </div>
  );
}
