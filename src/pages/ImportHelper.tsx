import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, displayName } from '../db';
import { navigate } from '../components/common';
import { applyMerge, prettyDate, previewMerge, type MergeLine } from '../lib/bullpen';
import { decodeCards, ensureSession, findByCode, toRecords, type HelperCard } from '../lib/helper';
import type { PitchSession } from '../types';

interface Item {
  card: HelperCard;
  athleteId: string | null;
  session: PitchSession | null;
  lines: MergeLine[];
}

/** Brings a helper's card onto this phone. Matches by player code, then by card and pitch number. */
export function ImportHelper() {
  const athletes = useLiveQuery(() => db.athletes.toArray(), []);
  const [text, setText] = useState('');
  const [items, setItems] = useState<Item[] | null>(null);
  const [replace, setReplace] = useState<Record<string, Set<number>>>({});
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');

  if (!athletes) return null;

  async function read(t = text) {
    setErr('');
    setDone('');
    try {
      const cards = decodeCards(t);
      const out: Item[] = [];
      for (const card of cards) {
        const athleteId = findByCode(card.code, athletes!);
        if (!athleteId) {
          out.push({ card, athleteId: null, session: null, lines: [] });
          continue;
        }
        const { session, pitches } = toRecords(card, athleteId);
        const saved = await db.pitches.where('sessionId').equals(session.id).toArray();
        out.push({ card, athleteId, session, lines: previewMerge(saved, pitches) });
      }
      setItems(out);
      setReplace({});
    } catch (e) {
      setErr((e as Error).message);
      setItems(null);
    }
  }

  async function paste() {
    try {
      const t = await navigator.clipboard.readText();
      setText(t);
      await read(t);
    } catch {
      setErr('Could not read the clipboard. Press and hold in the box, then Paste.');
    }
  }

  async function save() {
    if (!items) return;
    let added = 0;
    for (const it of items) {
      if (!it.session) continue;
      await ensureSession(db, it.session);
      const r = await applyMerge(db, it.session.id, it.lines, replace[it.session.id] ?? new Set());
      added += r.added + r.replaced;
    }
    setDone(`Saved ${added} pitch${added === 1 ? '' : 'es'}.`);
    setItems(null);
    setText('');
  }

  const name = (id: string | null) => {
    const a = athletes.find((x) => x.id === id);
    return a ? displayName(a) : '';
  };

  return (
    <div>
      <header className="page-head"><h1>Add a helper's card</h1></header>
      <p className="hint">Open the helper's text in Messages, copy it, then paste it here. Pasting the same card twice does not count pitches twice.</p>
      <div className="row">
        <button className="btn primary" onClick={paste}>Paste from clipboard</button>
      </div>
      <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} aria-label="Helper card text" />
      <div className="row">
        <button className="btn" disabled={!text.trim()} onClick={() => read()}>Read card</button>
        <button className="btn ghost" onClick={() => navigate('/practice')}>Practice home</button>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {done && <p className="toast" role="status">{done}</p>}

      {items && (
        <section className="panel">
          <h2>Review</h2>
          {items.map((it) => (
            <div key={it.card.id} className="concern">
              <p>
                <strong>{it.card.code}</strong> {it.athleteId ? `· ${name(it.athleteId)}` : '· no player on this phone has this code. It will be skipped.'} · {prettyDate(it.card.date)} · {it.card.pitches.length} pitches
                {it.card.stopped && <span className="error"> · the helper stopped him{it.card.note ? `: ${it.card.note}` : ''}. This adds a hold.</span>}
              </p>
              {it.session && (
                <p className="hint">
                  {it.lines.filter((l) => l.kind === 'new').length} new, {it.lines.filter((l) => l.kind === 'same').length} already saved
                </p>
              )}
              {it.lines.filter((l) => l.kind === 'conflict').map((l) => (
                <label key={l.seq} className="toggle">
                  <input type="checkbox" checked={replace[it.session!.id]?.has(l.seq) ?? false} onChange={(e) => {
                    const s = new Set(replace[it.session!.id] ?? []);
                    if (e.target.checked) s.add(l.seq); else s.delete(l.seq);
                    setReplace({ ...replace, [it.session!.id]: s });
                  }} />
                  #{l.seq} differs from what is saved. Replace with this version
                </label>
              ))}
            </div>
          ))}
          <button className="btn primary" onClick={save} disabled={!items.some((i) => i.session)}>Save</button>
        </section>
      )}
    </div>
  );
}
