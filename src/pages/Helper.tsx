import { useEffect, useState } from 'react';
import { CallButtons, EFFORT, EffortSwitch, EndPanel, MotionSwitch, RubberPicker, MphField, PitchGrid, ScoringKey, firstMotion } from '../components/practice';
import { BOX_LIMIT, CALL_LABEL, PITCH_TYPES, boiseDate, validMph } from '../lib/bullpen';
import { encodeCard, loadCards, saveCards, type HelperCard } from '../lib/helper';
import { helperRoster, helperTeam, pullRoster, pushPending, readHelperLink } from '../lib/sync';
import { newId } from '../db';
import type { Call, PitchRecord } from '../types';

/** Charting on a helper's own phone. No roster, no names, no health information. */
export function Helper({ query = '' }: { query?: string }) {
  const [linked] = useState(() => {
    readHelperLink(query);
    return !!helperTeam();
  });
  const [cards, setCardsState] = useState<HelperCard[]>(loadCards);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [rosterTick, setRosterTick] = useState(0);

  // Send changed cards now, every few seconds, and whenever the signal comes back.
  useEffect(() => {
    if (!linked) return;
    const go = () => {
      void pushPending().then(() => setCardsState(loadCards()));
      void pullRoster().then((changed) => changed && setRosterTick((n) => n + 1)).catch(() => undefined);
    };
    const on = () => { setOnline(navigator.onLine); go(); };
    go();
    const t = setInterval(go, 8000);
    window.addEventListener('online', on);
    window.addEventListener('offline', on);
    return () => { clearInterval(t); window.removeEventListener('online', on); window.removeEventListener('offline', on); };
  }, [linked]);
  const [active, setActive] = useState<string | null>(() => loadCards().find((c) => !isDone(c))?.id ?? null);
  const [adding, setAdding] = useState(false);
  const setCards = (c: HelperCard[]) => {
    setCardsState(c);
    saveCards(c);
    if (linked) void pushPending().then(() => setCardsState(loadCards()));
  };
  const touch = (c: HelperCard, prev?: HelperCard): HelperCard => ({ ...c, dirty: true, version: (prev?.version ?? c.version ?? 0) + 1 });
  const today = boiseDate();
  const update = (c: HelperCard) => {
    const fresh = loadCards();
    setCards(fresh.map((x) => (x.id === c.id ? touch(c, x) : x)));
  };
  const waiting = cards.filter((c) => c.dirty).length;
  const roster = helperRoster();
  const nameFor = (code: string) => roster.find(([c]) => c === code)?.[1] ?? code;
  // Every card from today on this phone, in the order started. Tap one to go back to him.
  const todays = cards.filter((c) => c.date === today);
  const card = cards.find((c) => c.id === active && c.date === today) ?? null;
  function resume(c: HelperCard) {
    setActive(c.id);
    setAdding(false);
  }
  function pickCode(code: string, effort: string) {
    const fresh = loadCards();
    const mine = fresh.filter((c) => c.code === code && c.date === today && !c.stopped);
    const keep = mine[mine.length - 1];
    if (keep) {
      if (keep.done) setCards(fresh.map((x) => (x.id === keep.id ? touch({ ...keep, done: false }, x) : x)));
      resume(keep);
      return;
    }
    const c: HelperCard = { id: newId(), code, date: today, effort, start: '', rubber: '', limit: BOX_LIMIT, pitches: [], stopped: false, note: '' };
    setCards([...fresh, touch(c)]);
    resume(c);
  }

  return (
    <div className="helper">
      <header className="page-head">
        <div>
          <h1>Helper charting</h1>
          <p className="hint">{linked ? 'Pitches go to the pitching coach automatically.' : 'When a pitcher finishes, send his card to the pitching coach.'}</p>
        </div>
      </header>
      {linked && (
        <p className={`sync-line ${waiting ? 'wait' : 'ok'}`} role="status">
          {waiting ? `${waiting} card${waiting === 1 ? '' : 's'} waiting to send${online ? '' : ', no signal. They send when it comes back.'}` : 'Everything sent to the pitching coach.'}
        </p>
      )}

      <div className="pstrip" role="tablist" aria-label="Pitchers">
        {todays.map((c) => (
          <button key={c.id} role="tab" aria-selected={c.id === active && !adding} className={`pchip ${c.id === active && !adding ? 'on' : ''} ${isDone(c) ? 'done' : ''}`} onClick={() => resume(c)}>
            <span className="pc-name">{nameFor(c.code)}</span>
            <span className="pc-count">{c.pitches.length} pitch{c.pitches.length === 1 ? '' : 'es'}</span>
          </button>
        ))}
        <button className={`pchip add ${adding || !card ? 'on' : ''}`} onClick={() => setAdding(!adding)} aria-expanded={adding}>+ Pitcher</button>
      </div>

      {(adding || !card) && (
        <NewCard
          rosterTick={rosterTick}
          onPick={(code, effort) => pickCode(code, effort)}
          onCancel={card ? () => setAdding(false) : undefined}
          last={cards[cards.length - 1]}
        />
      )}

      {!adding && card && !isDone(card) && <Charting key={card.id} card={card} name={nameFor(card.code)} onChange={update} />}
      {!adding && card && isDone(card) && !card.stopped && (
        <section className="panel">
          <p>{nameFor(card.code)} is finished at {card.pitches.length}.</p>
          <button className="btn" onClick={() => update({ ...card, done: false })}>Keep charting him</button>
        </section>
      )}

      {cards.filter(isDone).length > 0 && (
        <section className="panel">
          <h2>Finished cards</h2>
          {cards.filter(isDone).slice().reverse().map((c) => <SendRow key={c.id} card={c} name={nameFor(c.code)} onSent={() => update({ ...c, sentAt: new Date().toISOString() })} />)}
          <p className="hint">Cards stay on this phone until you clear them. {today}</p>
          <button className="btn ghost small" onClick={() => { if (confirm('Clear finished cards from this phone? Send them first.')) setCards(cards.filter((c) => !isDone(c))); }}>Clear finished cards</button>
        </section>
      )}
    </div>
  );
}

function isDone(c: HelperCard): boolean {
  return c.done === true || c.stopped;
}

// rosterTick only re-renders the list when names change; it must never remount, or taps would be lost.
function NewCard({ onPick, onCancel, last }: { onPick: (code: string, effort: string) => void; onCancel?: () => void; last?: HelperCard; rosterTick?: number }) {
  const [code, setCode] = useState('');
  const roster = [...helperRoster()].sort((x, y) => x[1].localeCompare(y[1]));
  const [typing, setTyping] = useState(false);
  const [effort, setEffort] = useState(last?.effort ?? '');
  const norm = code.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^P/, '');
  const full = `P-${norm}`;
  const ok = /^[0-9A-Z]{3}$/.test(norm);
  return (
    <section className="panel">
      <h2>Who is throwing?</h2>
      {roster.length > 0 && (
        <div className="pgrid-pick">
          {roster.map(([c, n]) => <button key={c} type="button" className="ptile" onClick={() => onPick(c, effort)}>{n}</button>)}
        </div>
      )}
      {(!roster.length || typing) && <label>
        {roster.length ? 'His code' : 'Player code from the pitching coach'}
        <input value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" aria-describedby="code-hint" />
      </label>}
      {(!roster.length || typing) && <p className="hint" id="code-hint">{ok ? `Code ${full}` : 'Three letters or numbers after P-'}</p>}
      {(!roster.length || typing) && <button className="btn primary" disabled={!ok} onClick={() => onPick(full, effort)}>Start charting</button>}
      {roster.length > 0 && !typing && <button className="linklike" onClick={() => setTyping(true)}>Not on the list? Type his code</button>}
      <div className="label">Effort today</div>
      <div className="chips">{EFFORT.map((e) => <button key={e} className={`chip ${effort === e ? 'on' : ''}`} aria-pressed={effort === e} onClick={() => setEffort(effort === e ? '' : e)}>{e}</button>)}</div>
      {onCancel && <div className="row"><button className="btn ghost" onClick={onCancel}>Cancel</button></div>}
    </section>
  );
}

function Charting({ card, name, onChange }: { card: HelperCard; name: string; onChange: (c: HelperCard) => void }) {
  const lastType = card.pitches[card.pitches.length - 1]?.type;
  const [type, setType] = useState(lastType ?? 'Fastball');
  const [motion, setMotion] = useState(() => firstMotion(card.start, card.pitches[card.pitches.length - 1]?.start));
  const [mph, setMph] = useState('');
  const [openSeq, setOpenSeq] = useState<number | null>(null); // pitch just saved without mph
  const [msg, setMsg] = useState('');
  const [stopping, setStopping] = useState(false);
  const [ending, setEnding] = useState(false);
  const [note, setNote] = useState('');
  const [showKey, setShowKey] = useState(false);
  const n = card.pitches.length;
  const full = n >= card.limit;
  const last = card.pitches[n - 1];

  function tap(call: Call) {
    if (full) return;
    const m = mph.trim() ? Number(mph) : null;
    if (!validMph(m)) {
      setMsg('Check the mph reading.');
      return;
    }
    // Read the newest saved card so a fast second tap cannot reuse a pitch number.
    const fresh = loadCards().find((c) => c.id === card.id) ?? card;
    if (fresh.pitches.length >= fresh.limit) return;
    const seq = fresh.pitches.reduce((x, p) => Math.max(x, p.seq), 0) + 1;
    // mph typed after the last call belongs to that pitch, not this one.
    const before = openSeq !== null && m !== null ? fresh.pitches.map((p) => (p.seq === openSeq ? { ...p, mph: m } : p)) : fresh.pitches;
    const mine = openSeq !== null ? null : m;
    onChange({ ...fresh, pitches: [...before, { seq, type, call, mph: mine, start: motion }] });
    setOpenSeq(mine === null ? seq : null);
    setMph('');
    setMsg('');
  }

  function saveMph() {
    if (openSeq === null || !mph.trim()) return;
    const m = Number(mph);
    if (!validMph(m)) {
      setMsg('Check the mph reading.');
      return;
    }
    const fresh = loadCards().find((c) => c.id === card.id) ?? card;
    onChange({ ...fresh, pitches: fresh.pitches.map((p) => (p.seq === openSeq ? { ...p, mph: m } : p)) });
    setOpenSeq(null);
    setMph('');
    setMsg('');
  }

  const rows: PitchRecord[] = card.pitches.map((p) => ({ id: String(p.seq), sessionId: card.id, athleteId: '', date: card.date, seq: p.seq, pitchType: p.type, call: p.call, mph: p.mph, start: p.start, source: 'live', at: '' }));

  return (
    <section className="lane">
      <div className="lane-head">
        <div className="grow">
          <h1 className="lane-name">{name}</h1>
        </div>
      </div>
      {stopping && (
        <div className="panel stop">
          <p><strong>Stop him now</strong> and tell the pitching coach right away. Saved pitches are kept.</p>
          <label>What happened<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="row">
            <button className="btn danger" onClick={() => onChange({ ...card, stopped: true, note })}>Stop this card</button>
            <button className="btn ghost" onClick={() => setStopping(false)}>Cancel</button>
          </div>
        </div>
      )}
      <div className="next-line">
        <span className="next-n">{full ? 'Card complete' : `Pitch ${n + 1}`}</span>
        {card.limit - n <= 5 && <span className="hint grow right">{card.limit - n} left</span>}
      </div>
      <EffortSwitch value={card.effort} onChange={(effort) => onChange({ ...(loadCards().find((c) => c.id === card.id) ?? card), effort })} />
      <RubberPicker value={card.rubber} onChange={(rubber) => onChange({ ...(loadCards().find((c) => c.id === card.id) ?? card), rubber })} />
      <MotionSwitch value={motion} onChange={setMotion} />
      <div className="chips types" role="group" aria-label="Pitch type">
        {PITCH_TYPES.map((t) => <button key={t} className={`chip ${type === t ? 'on' : ''}`} aria-pressed={type === t} onClick={() => setType(t)}>{t}</button>)}
        <button className={`chip ${type === '' ? 'on' : ''}`} aria-pressed={type === ''} onClick={() => setType('')}>Unknown</button>
      </div>
      <CallButtons onCall={tap} disabled={full} />
      <MphField value={mph} onChange={setMph} forSeq={openSeq ?? n + 1} afterCall={openSeq !== null} onSave={saveMph} />
      {(last || msg) && (
        <div className="saved" role="status">
          <span>{msg || `Saved #${last.seq} · ${last.start ? `${last.start} · ` : ''}${last.type || 'Unknown type'} · ${CALL_LABEL[last.call]}${last.mph ? ` · ${last.mph} mph` : ''}`}</span>
          {last && <button className="btn small" onClick={() => { setOpenSeq(null); onChange({ ...card, pitches: card.pitches.slice(0, -1) }); }}>Undo last</button>}
        </div>
      )}
      <PitchGrid rows={rows} />
      <div className="row lane-tools">
        <button className="btn small" onClick={() => setShowKey(!showKey)}>Key</button>
      </div>
      {showKey && <div className="panel"><ScoringKey /></div>}
      {ending ? (
        <EndPanel
          n={n}
          onDone={() => onChange({ ...card, done: true })}
          onShort={() => onChange({ ...card, done: true, note: [card.note, 'Cut short, arm fine.'].filter(Boolean).join(' ') })}
          onPain={() => { setEnding(false); setStopping(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
          onCancel={() => setEnding(false)}
        />
      ) : (
        <button className="btn big primary finish" onClick={() => setEnding(true)}>End bullpen at {n}</button>
      )}
    </section>
  );
}

function SendRow({ card, name, onSent }: { card: HelperCard; name: string; onSent: () => void }) {
  const [shown, setShown] = useState(false);
  const [msg, setMsg] = useState('');
  const text = encodeCard(card);
  async function send() {
    try {
      if (navigator.share) {
        await navigator.share({ title: `Bullpen card ${card.code}`, text });
        onSent();
        return;
      }
    } catch {
      // Share sheet closed; fall back to copying.
    }
    try {
      await navigator.clipboard.writeText(text);
      setMsg('Copied. Paste it in a text to the pitching coach.');
      onSent();
    } catch {
      setShown(true);
    }
  }
  return (
    <div className="concern">
      <div className="row">
        <span className="grow"><strong>{name}</strong> · {card.pitches.length} pitches{card.stopped ? ' · stopped, tell the coach' : ''}{card.sentAt ? ' · sent' : ''}</span>
        <button className="btn small primary" onClick={send}>Send to coach</button>
        <button className="btn small ghost" onClick={() => setShown(!shown)}>Show text</button>
      </div>
      {msg && <p className="hint">{msg}</p>}
      {shown && <textarea readOnly rows={6} value={text} aria-label={`Card text for ${card.code}`} onFocus={(e) => e.target.select()} />}
    </div>
  );
}
