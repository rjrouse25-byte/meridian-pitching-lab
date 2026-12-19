import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, displayName } from '../db';
import { navigate } from '../components/common';
import { SetupFields } from '../components/practice';
import {
  BLANK_SETUP,
  BOX_LIMIT,
  CALLS,
  PITCH_TYPES,
  applyMerge,
  boiseDate,
  emptyPlan,
  loadDay,
  newPaperSession,
  paperToRecords,
  playerCode,
  previewMerge,
  prettyDate,
  type MergeLine,
  type PaperRow,
} from '../lib/bullpen';
import type { Call, PitchRecord, PitchSession, SessionSetup } from '../types';

const blankRows = (): PaperRow[] => Array.from({ length: BOX_LIMIT }, (_, i) => ({ seq: i + 1, pitchType: '', call: '', mph: '' }));

const fmt = (p: PitchRecord | null) => (p ? `${p.pitchType || 'Unknown'} · ${p.call}${p.mph !== null ? ` · ${p.mph}` : ''}` : '');

export function PaperEntry({ sessionId }: { sessionId: string | null }) {
  const athletes = useLiveQuery(() => db.athletes.toArray(), []);
  const target = useLiveQuery(async () => (sessionId ? (await db.sessions.get(sessionId)) ?? null : null), [sessionId]);
  const [athleteId, setAthleteId] = useState('');
  const [date, setDate] = useState(boiseDate());
  const [setup, setSetup] = useState<SessionSetup>({ ...BLANK_SETUP });
  const [rows, setRows] = useState<PaperRow[]>(blankRows);
  const [preview, setPreview] = useState<{ session: PitchSession; lines: MergeLine[]; over: string } | null>(null);
  const [replace, setReplace] = useState<Set<number>>(new Set());
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');

  const saved = useLiveQuery(async () => (target ? db.pitches.where('sessionId').equals(target.id).toArray() : []), [target?.id]);
  const plan = useLiveQuery(async () => (athleteId || target ? db.plans.get(target?.athleteId ?? athleteId) : undefined), [athleteId, target?.athleteId]);

  if (!athletes || target === undefined || !saved) return null;
  const sorted = [...athletes].sort((x, y) => x.lastName.localeCompare(y.lastName));
  const choices = plan?.pitches.length ? plan.pitches : PITCH_TYPES;
  const savedBySeq = new Map(saved.map((p) => [p.seq, p]));
  const who = target ? athletes.find((a) => a.id === target.athleteId) : athletes.find((a) => a.id === athleteId);

  function setRow(i: number, change: Partial<PaperRow>) {
    setRows((rs) => {
      const next = [...rs];
      const r = { ...next[i], ...change };
      // Choosing a call on a row with no type copies the type from the row above.
      if (change.call && !r.pitchType && i > 0) r.pitchType = next[i - 1].pitchType;
      next[i] = r;
      return next;
    });
  }

  async function review() {
    setErr('');
    try {
      let session = target;
      if (!session) {
        if (!athleteId) throw new Error('Choose the player first.');
        // A temporary session object; the record is created only when you save.
        session = { id: 'pending', athleteId, date, groupId: null, lane: 0, radar: false, setup, planned: emptyPlan(), status: 'finished', stopped: false, source: 'paper', note: '', startedAt: '', finishedAt: '' };
      }
      const paper = paperToRecords(session, rows);
      if (!paper.length) throw new Error('No rows filled in.');
      const lines = previewMerge(target ? saved! : [], paper);
      const day = await loadDay(db, session.athleteId, session.date);
      const adds = lines.filter((l) => l.kind === 'new').length;
      const ceiling = day.plan?.approvedAt ? day.plan.ceiling : null;
      const total = day.usedToday + adds;
      const over = ceiling === null
        ? 'He had no approved ceiling for this day. The rows are saved as a record of actual work only.'
        : total > ceiling ? `This brings his day to ${total}, above the approved ceiling of ${ceiling}. It is saved as actual work and flagged. Any hold stays.` : '';
      setPreview({ session, lines, over });
      setReplace(new Set());
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function apply() {
    if (!preview) return;
    let sid = preview.session.id;
    let lines = preview.lines;
    if (sid === 'pending') {
      sid = await newPaperSession(db, preview.session.athleteId, preview.session.date);
      await db.sessions.update(sid, { setup });
      const real = (await db.sessions.get(sid))!;
      lines = previewMerge([], paperToRecords(real, rows));
    }
    const r = await applyMerge(db, sid, lines, replace);
    setDone(`Saved: ${r.added} added, ${r.replaced} replaced, ${preview.lines.filter((l) => l.kind === 'same').length} already matched.`);
    navigate(`/practice/card/${sid}`);
  }

  return (
    <div className="paper">
      <header className="page-head"><h1>Enter a paper card</h1></header>

      {target ? (
        <p className="hint">Adding to {who ? displayName(who) : 'a removed player'} · {prettyDate(target.date)}. Rows already saved are shown on the right; leave them blank unless the paper differs.</p>
      ) : (
        <section className="panel">
          <label>
            Player
            <select value={athleteId} onChange={(e) => { setAthleteId(e.target.value); void db.plans.get(e.target.value).then((p) => p && setSetup({ ...BLANK_SETUP, ...p.setup })); }}>
              <option value="" />
              {sorted.map((a) => <option key={a.id} value={a.id}>{playerCode(a.id)} · {displayName(a)}</option>)}
            </select>
          </label>
          <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <SetupFields setup={setup} onChange={setSetup} />
        </section>
      )}

      {!preview && (
        <>
          <table className="table paper-table">
            <thead><tr><th>#</th><th>Pitch</th><th>Call</th><th>mph</th>{target && <th>Saved</th>}</tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.seq} className={r.seq % 5 === 0 ? 'five' : ''}>
                  <td>{r.seq}</td>
                  <td>
                    <select value={r.pitchType} onChange={(e) => setRow(i, { pitchType: e.target.value })} aria-label={`Pitch ${r.seq} type`}>
                      <option value="" />
                      {[...new Set([...choices, ...PITCH_TYPES])].map((t) => <option key={t}>{t}</option>)}
                    </select>
                  </td>
                  <td>
                    <div className="mini-calls" role="group" aria-label={`Pitch ${r.seq} call`}>
                      {CALLS.map((c) => (
                        <button key={c} type="button" className={`mini c-${c === '?' ? 'u' : c} ${r.call === c ? 'on' : ''}`} aria-pressed={r.call === c} onClick={() => setRow(i, { call: r.call === c ? '' : (c as Call) })}>{c}</button>
                      ))}
                    </div>
                  </td>
                  <td><input className="mph-cell" inputMode="decimal" value={r.mph} onChange={(e) => setRow(i, { mph: e.target.value.replace(/[^0-9.]/g, '') })} aria-label={`Pitch ${r.seq} mph`} /></td>
                  {target && <td className="hint">{fmt(savedBySeq.get(r.seq) ?? null)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">Leave unused rows blank. A row with a pitch but no call is saved as ? (unscored) and still counts as a pitch.</p>
          {err && <p className="error" role="alert">{err}</p>}
          <div className="row">
            <button className="btn primary" onClick={review}>Review before saving</button>
            <button className="btn ghost" onClick={() => navigate('/practice')}>Cancel</button>
          </div>
        </>
      )}

      {preview && (
        <section className="panel">
          <h2>Review</h2>
          {preview.over && <p className="alert soft">{preview.over}</p>}
          <ul className="merge">
            {preview.lines.map((l) => (
              <li key={l.seq} className={`m-${l.kind}`}>
                <strong>#{l.seq}</strong>{' '}
                {l.kind === 'new' && <>Add: {fmt(l.paper)}</>}
                {l.kind === 'same' && <>Already saved, matches. Not counted twice.</>}
                {l.kind === 'saved-only' && <>Saved earlier: {fmt(l.saved)}. Kept.</>}
                {l.kind === 'conflict' && (
                  <label className="toggle">
                    <input type="checkbox" checked={replace.has(l.seq)} onChange={(e) => { const n = new Set(replace); if (e.target.checked) n.add(l.seq); else n.delete(l.seq); setReplace(n); }} />
                    Differs. Saved: {fmt(l.saved)}. Paper: {fmt(l.paper)}. Replace with paper
                  </label>
                )}
              </li>
            ))}
          </ul>
          <div className="row">
            <button className="btn primary" onClick={apply}>Save</button>
            <button className="btn ghost" onClick={() => setPreview(null)}>Back to editing</button>
          </div>
        </section>
      )}
      {done && <p className="toast" role="status">{done}</p>}
    </div>
  );
}
