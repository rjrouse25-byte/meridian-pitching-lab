import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { db, displayName } from '../db';
import { Photo, navigate } from '../components/common';
import { CallButtons, CheckInForm, EndPanel, MotionSwitch, RubberPicker, MphField, PitchGrid, ScoringKey, SetupFields, SummaryTable, firstMotion, setupLine } from '../components/practice';
import {
  BOX_LIMIT,
  CALL_LABEL,
  PITCH_TYPES,
  boiseDate,
  editPitch,
  finishSession,
  loadDay,
  playerCode,
  recordPitch,
  remaining,
  reopenSession,
  stopAndReport,
  undoLast,
  type AthleteDay,
} from '../lib/bullpen';
import type { Athlete, Call, ConcernKind, PitchRecord, PitchSession } from '../types';
import { StatusPill } from './Practice';

export interface Lane {
  session: PitchSession;
  athlete: Athlete | undefined;
  rows: PitchRecord[];
  day: AthleteDay;
}

/** Card progress: "7 / 20", or "7 / 12" when a lower individual ceiling applies. */
export function progress(l: Lane): string {
  const used = l.rows.length;
  const ceiling = l.session.ceiling ?? BOX_LIMIT;
  return `${used} / ${used + remaining(used, l.day.usedToday, ceiling, false)}`;
}

function dayLine(l: Lane): string {
  const others = l.day.usedToday - l.rows.length;
  return others > 0 ? `${others} more today on other cards · ` : '';
}

const laneKey = (g: string) => `practice.lane.${g}`;
const typeKey = (s: string) => `practice.type.${s}`;
const motionKey = (s: string) => `practice.motion.${s}`;

export function Lanes({ groupId }: { groupId: string }) {
  const lanes = useLiveQuery(async () => {
    const sessions = (await db.sessions.where('groupId').equals(groupId).toArray()).sort((a, b) => a.lane - b.lane);
    return Promise.all(
      sessions.map(async (session) => ({
        session,
        athlete: await db.athletes.get(session.athleteId),
        rows: (await db.pitches.where('sessionId').equals(session.id).toArray()).sort((a, b) => a.seq - b.seq),
        day: await loadDay(db, session.athleteId, session.date),
      })),
    );
  }, [groupId]);
  const [active, setActive] = useState(() => Number(localStorage.getItem(laneKey(groupId)) || 1));

  useEffect(() => localStorage.setItem(laneKey(groupId), String(active)), [groupId, active]);

  if (!lanes) return null;
  if (lanes.length === 0) return <p>Group not found. <a href="#/practice">Back to Practice</a></p>;
  const lane = lanes.find((l) => l.session.lane === active) ?? lanes[0];
  const allDone = lanes.every((l) => l.session.status === 'finished');

  return (
    <div className="lanes">
      <div className="lane-tabs" role="tablist">
        {lanes.map((l) => (
          <button key={l.session.id} role="tab" aria-selected={l === lane} className={`lane-tab ${l === lane ? 'on' : ''} ${l.session.status === 'finished' ? 'done' : ''}`} onClick={() => setActive(l.session.lane)}>
            {l.athlete && <Photo athlete={l.athlete} size={34} />}
            <span className="lt-text">
              <strong>{l.athlete ? l.athlete.preferredName || l.athlete.firstName : '?'}</strong>
              <span>L{l.session.lane}{l.session.radar ? ' · radar' : ''}</span>
            </span>
            <span className="lt-count">{progress(l)}</span>
          </button>
        ))}
      </div>
      <LaneView key={lane.session.id} lane={lane} />
      <div className="row lane-foot">
        <button className="btn ghost" onClick={() => navigate('/practice')}>Practice home</button>
        <button className="btn ghost" onClick={() => navigate(`/practice/print?group=${groupId}`)}>Print cards for this group</button>
        {allDone && <span className="hint">Every card in this group is finished.</span>}
      </div>
    </div>
  );
}

export function LaneView({ lane }: { lane: Lane }) {
  const { session: s, athlete: a, rows, day } = lane;
  const choices: string[] = a?.pitches?.length ? a.pitches : PITCH_TYPES;
  const nextSeq = rows.reduce((m, r) => Math.max(m, r.seq), 0) + 1;
  const plannedNext = s.planned[nextSeq - 1] ?? '';
  const [type, setTypeState] = useState<string>(() => localStorage.getItem(typeKey(s.id)) ?? (plannedNext || choices[0] || ''));
  const [motion, setMotionState] = useState<string>(() => localStorage.getItem(motionKey(s.id)) ?? firstMotion(s.setup.start, rows[rows.length - 1]?.start));
  const setMotion = (m: string) => {
    setMotionState(m);
    localStorage.setItem(motionKey(s.id), m);
  };
  const [mph, setMph] = useState('');
  const [openSeq, setOpenSeq] = useState<number | null>(null); // pitch just saved without mph
  const [skipBefore, setSkipBefore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [last, setLast] = useState<PitchRecord | null>(null);
  const [panel, setPanel] = useState<'' | 'end' | 'after-done' | 'after-short' | 'stop' | 'setup' | 'checkin' | 'pplan' | 'key' | 'notes'>('');
  const [editSeq, setEditSeq] = useState<number | null>(null);
  const prevNext = useRef(nextSeq);

  const setType = (t: string) => {
    setTypeState(t);
    localStorage.setItem(typeKey(s.id), t);
  };

  // When the next pitch number changes, preselect the planned pitch if there is one.
  useEffect(() => {
    if (prevNext.current !== nextSeq) {
      prevNext.current = nextSeq;
      if (plannedNext) setType(plannedNext);
    }
  });

  const isToday = s.date === boiseDate();
  const left = remaining(rows.length, day.usedToday, s.ceiling ?? BOX_LIMIT, !day.gate.canThrow);
  const live = s.status === 'open' && isToday && left > 0;

  async function tap(call: Call) {
    if (busy) return;
    setBusy(true);
    setMsg('');
    try {
      const m = mph.trim() === '' ? null : Number(mph);
      // mph typed after the last call belongs to that pitch, not this one.
      if (openSeq !== null && m !== null) await editPitch(db, `${s.id}:${openSeq}`, { mph: m });
      const rec = await recordPitch(db, s.id, { pitchType: type, call, mph: openSeq !== null ? null : m, start: motion });
      setLast(rec);
      setOpenSeq(rec.mph === null && s.radar ? rec.seq : null);
      setMph('');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveMph() {
    if (openSeq === null || !mph.trim()) return;
    try {
      const m = Number(mph);
      await editPitch(db, `${s.id}:${openSeq}`, { mph: m });
      if (last && last.seq === openSeq) setLast({ ...last, mph: m });
      setOpenSeq(null);
      setMph('');
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  async function undo() {
    setOpenSeq(null);
    const r = await undoLast(db, s.id);
    setLast(null);
    setMsg(r ? `Removed pitch ${r.seq}.` : '');
    if (r) setType(r.pitchType);
  }

  async function stop(kind: ConcernKind, note: string) {
    await stopAndReport(db, s.id, kind, note);
    setPanel('');
  }

  if (!a) return <p className="hint">This player was removed.</p>;

  return (
    <section className="lane">
      <div className="lane-head">
        <Photo athlete={a} size={56} />
        <div className="grow">
          <h1 className="lane-name">{displayName(a)}</h1>
          <p className="hint">{s.lane ? `Lane ${s.lane}${s.radar ? ' · radar' : ''} · ` : ''}{dayLine(lane)}<button className="linklike" onClick={() => setPanel(panel === 'setup' ? '' : 'setup')}>{setupLine(s.setup)}</button></p>
        </div>
      </div>

      {panel === 'stop' && <StopPanel onStop={stop} onCancel={() => setPanel('')} />}
      {panel === 'setup' && (
        <div className="panel">
          <SetupFields setup={s.setup} onChange={(setup) => db.sessions.update(s.id, { setup })} />
          <button className="btn" onClick={() => setPanel('')}>Done</button>
        </div>
      )}

      {s.stopped && (
        <div className="alert">Stopped and reported. No further throwing today. Completed pitches are kept. Notify the athletic trainer and guardian through the school's process. Follow-up is due tomorrow.</div>
      )}

      {s.status === 'open' && !day.gate.canThrow && !s.stopped && (
        <div className="blocked">
          <StatusPill day={day} /> <span>Live entry is off.</span>
          <ul className="reasons">{day.gate.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
          <div className="row">
            {day.gate.status === 'needs-checkin' && <button className="btn primary" onClick={() => setPanel('checkin')}>Arm check-in</button>}
          </div>
        </div>
      )}
      {s.status === 'open' && day.gate.status === 'needs-checkin' && rows.length === 0 && !skipBefore && panel !== 'checkin' && (
        <CheckInForm athleteId={a.id} date={s.date} lastScale={day.lastScale} timing="before" title="Before he throws" cancelLabel="Skip" onDone={() => undefined} onCancel={() => setSkipBefore(true)} />
      )}
      {s.status === 'open' && day.gate.status === 'needs-checkin' && (rows.length > 0 || skipBefore) && panel !== 'checkin' && (
        <p className="hint">No arm check-in before throwing. <button className="linklike" onClick={() => setPanel('checkin')}>Add one</button> You'll be asked after, either way.</p>
      )}
      {panel === 'checkin' && <CheckInForm athleteId={a.id} date={s.date} lastScale={day.lastScale} timing="before" onDone={() => setPanel('')} />}

      {s.status === 'open' && day.gate.canThrow && (
        <>
          <div className="next-line">
            {nextSeq <= BOX_LIMIT && left > 0 ? (
              <>
                <span className="next-n">Pitch {nextSeq}</span>
                {plannedNext && plannedNext !== type && <span className="hint">Planned {plannedNext}</span>}
                {(left <= 5 || (s.ceiling ?? BOX_LIMIT) < BOX_LIMIT) && <span className="hint grow right">{left} left</span>}
              </>
            ) : (
              <span className="next-n">{rows.length >= BOX_LIMIT ? 'Card complete' : `Ceiling reached: ${rows.length} on this card`}</span>
            )}
          </div>
          <RubberPicker value={s.setup.rubber} onChange={(rubber) => db.sessions.update(s.id, { setup: { ...s.setup, rubber } })} />
          <MotionSwitch value={motion} onChange={setMotion} />
          <div className="chips types" role="group" aria-label="Pitch type">
            {choices.map((t) => (
              <button key={t} type="button" className={`chip ${type === t ? 'on' : ''}`} aria-pressed={type === t} onClick={() => setType(t)}>{t}</button>
            ))}
            <button type="button" className={`chip ${type === '' ? 'on' : ''}`} aria-pressed={type === ''} onClick={() => setType('')}>Unknown</button>
          </div>
          <CallButtons onCall={tap} disabled={!live || busy} />
          {s.radar ? (
            <MphField value={mph} onChange={setMph} forSeq={openSeq ?? nextSeq} afterCall={openSeq !== null} onSave={saveMph} />
          ) : (
            <p className="hint">No radar on this lane. <button className="linklike" onClick={() => moveRadar(s)}>Move radar here</button></p>
          )}
        </>
      )}

      {(last || msg) && (
        <div className="saved" role="status">
          {last ? (
            <span>Saved #{last.seq} · {last.start ? `${last.start} · ` : ''}{last.pitchType || 'Unknown type'} · {CALL_LABEL[last.call]}{last.mph ? ` · ${last.mph} mph` : ''}</span>
          ) : (
            <span>{msg}</span>
          )}
          {rows.length > 0 && s.status === 'open' && <button className="btn small" onClick={undo}>Undo last</button>}
        </div>
      )}

      <PitchGrid rows={rows} planned={s.planned} onPick={(seq) => setEditSeq(editSeq === seq ? null : seq)} selected={editSeq} />
      {editSeq !== null && rows.find((r) => r.seq === editSeq) && (
        <EditPitch key={editSeq} rec={rows.find((r) => r.seq === editSeq)!} choices={choices} radar={s.radar} onDone={() => setEditSeq(null)} />
      )}

      <div className="row lane-tools">
        {s.status === 'open' && <button className="btn small" onClick={() => setPanel(panel === 'pplan' ? '' : 'pplan')}>Plan pitches</button>}
        <button className="btn small" onClick={() => setPanel(panel === 'key' ? '' : 'key')}>Key</button>
        <button className="btn small" onClick={() => setPanel(panel === 'notes' ? '' : 'notes')}>Notes</button>
      </div>
      {panel === 'pplan' && <PlannedEditor session={s} choices={choices} from={nextSeq} onDone={() => setPanel('')} />}
      {panel === 'key' && <div className="panel"><ScoringKey /></div>}
      {panel === 'notes' && (
        <div className="panel">
          <label>Notes for this card<textarea rows={3} defaultValue={s.note} onBlur={(e) => db.sessions.update(s.id, { note: e.target.value })} /></label>
        </div>
      )}

      {s.status === 'open' ? (
        panel === 'end' ? (
          <EndPanel
            n={rows.length}
            onDone={() => setPanel('after-done')}
            onShort={() => setPanel('after-short')}
            onPain={() => { setPanel('stop'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onCancel={() => setPanel('')}
          />
        ) : panel === 'after-done' || panel === 'after-short' ? (
          <CheckInForm
            athleteId={a.id} date={s.date} timing="after" sessionId={s.id} lastScale={day.todayScale ?? day.lastScale}
            title="Last step: his arm right after throwing"
            onCancel={() => setPanel('end')}
            onDone={async () => {
              const short = panel === 'after-short';
              setPanel('');
              if (short) await db.sessions.update(s.id, { note: [s.note, 'Cut short, arm fine.'].filter(Boolean).join(' ') });
              await finishSession(db, s.id);
            }}
          />
        ) : (
          <button className="btn big primary finish" onClick={() => setPanel('end')}>End bullpen at {rows.length}</button>
        )
      ) : (
        <div className="panel">
          <h2>Card finished · {rows.length} pitches</h2>
          <SummaryTable rows={rows} />
          <div className="row">
            <button className="btn" onClick={() => navigate(`/practice/card/${s.id}`)}>Full summary</button>
            {!s.stopped && isToday && <button className="btn ghost" onClick={() => reopenSession(db, s.id)}>Reopen card</button>}
          </div>
        </div>
      )}
    </section>
  );
}

async function moveRadar(s: PitchSession) {
  if (!s.groupId) return;
  await db.transaction('rw', db.sessions, async () => {
    const all = await db.sessions.where('groupId').equals(s.groupId!).toArray();
    for (const x of all) await db.sessions.update(x.id, { radar: x.id === s.id });
  });
}

function StopPanel({ onStop, onCancel }: { onStop: (k: ConcernKind, note: string) => void; onCancel: () => void }) {
  const [kind, setKind] = useState<ConcernKind | ''>('');
  const [note, setNote] = useState('');
  const opts: Array<[ConcernKind, string]> = [['pain', 'Pain'], ['sore', 'Soreness, tightness or fatigue'], ['restriction', 'Restriction came up'], ['other', 'Other concern']];
  return (
    <div className="panel stop">
      <p><strong>Stop throwing now.</strong> Saved pitches are kept. He goes on hold until the school's return process is recorded.</p>
      <div className="chips">
        {opts.map(([k, t]) => <button key={k} className={`chip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{t}</button>)}
      </div>
      <label>Private note<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <p className="hint">Pain: no further throwing today and refer to the athletic trainer. Notify the guardian through the school's process. Follow the emergency plan for serious symptoms.</p>
      <div className="row">
        <button className="btn danger" disabled={!kind} onClick={() => kind && onStop(kind, note)}>Stop &amp; report</button>
        <button className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function EditPitch({ rec, choices, radar, onDone }: { rec: PitchRecord; choices: string[]; radar: boolean; onDone: () => void }) {
  const [type, setType] = useState(rec.pitchType);
  const [call, setCall] = useState<Call>(rec.call);
  const [mph, setMph] = useState(rec.mph === null ? '' : String(rec.mph));
  const [err, setErr] = useState('');
  async function save() {
    try {
      await editPitch(db, rec.id, { pitchType: type, call, mph: mph.trim() ? Number(mph) : null });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  return (
    <div className="panel edit">
      <h2>Edit pitch {rec.seq}</h2>
      <div className="chips">
        {[...new Set([...choices, ...(rec.pitchType && !choices.includes(rec.pitchType) ? [rec.pitchType] : [])])].map((t) => (
          <button key={t} className={`chip ${type === t ? 'on' : ''}`} onClick={() => setType(t)}>{t}</button>
        ))}
        <button className={`chip ${type === '' ? 'on' : ''}`} onClick={() => setType('')}>Unknown</button>
      </div>
      <div className="chips">
        {(['T', 'Z', 'O', '?'] as Call[]).map((c) => <button key={c} className={`chip ${call === c ? 'on' : ''}`} onClick={() => setCall(c)}>{c} {CALL_LABEL[c]}</button>)}
      </div>
      {(radar || rec.mph !== null) && <label>mph<input inputMode="decimal" value={mph} onChange={(e) => setMph(e.target.value.replace(/[^0-9.]/g, ''))} /></label>}
      {err && <p className="error">{err}</p>}
      <div className="row">
        <button className="btn primary" onClick={save}>Save pitch {rec.seq}</button>
        <button className="btn ghost" onClick={onDone}>Cancel</button>
      </div>
    </div>
  );
}

/** Paint the plan: pick a pitch, then tap slots. Only future slots change. */
function PlannedEditor({ session, choices, from, onDone }: { session: PitchSession; choices: string[]; from: number; onDone: () => void }) {
  const [brush, setBrush] = useState(choices[0] ?? '');
  const planned = session.planned;
  const save = (p: string[]) => db.sessions.update(session.id, { planned: p });
  const paint = (seq: number) => {
    if (seq < from) return;
    const p = [...planned];
    p[seq - 1] = p[seq - 1] === brush ? '' : brush;
    void save(p);
  };
  const fill = () => void save(planned.map((x, i) => (i + 1 >= from && !x ? brush : x)));
  const clear = () => void save(planned.map((x, i) => (i + 1 >= from ? '' : x)));
  return (
    <div className="panel">
      <p className="hint">Use only pitches he already throws, at his normal effort. Pick a pitch, then tap slots.</p>
      <div className="chips">
        {choices.map((t) => <button key={t} className={`chip ${brush === t ? 'on' : ''}`} onClick={() => setBrush(t)}>{t}</button>)}
      </div>
      <div className="pgrid plan">
        {[0, 1, 2, 3].map((g) => (
          <div className="pgroup" key={g}>
            {[1, 2, 3, 4, 5].map((k) => {
              const seq = g * 5 + k;
              return (
                <button key={seq} className={`slot ${planned[seq - 1] ? 'planned' : 'empty'}`} disabled={seq < from} onClick={() => paint(seq)} aria-label={`Plan slot ${seq}: ${planned[seq - 1] || 'open'}`}>
                  <span className="slot-n">{seq}</span>
                  <span className="slot-type">{planned[seq - 1] ? planned[seq - 1].slice(0, 2).toUpperCase() : ''}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="row">
        <button className="btn small" onClick={fill}>Fill open slots with {brush}</button>
        <button className="btn small ghost" onClick={clear}>Clear plan</button>
        <button className="btn small primary" onClick={onDone}>Done</button>
      </div>
    </div>
  );
}
