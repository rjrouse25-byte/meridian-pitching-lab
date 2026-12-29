import { useState } from 'react';
import { db } from '../db';
import {
  CALL_LABEL,
  CALLS,
  byType,
  rate,
  saveCheckIn,
  short,
  summarize,
  type Summary,
} from '../lib/bullpen';
import type { PitchRecord, SessionSetup } from '../types';

type Opt<T extends string> = Array<[T, string]>;

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Opt<T>; onChange: (v: T) => void }) {
  return (
    <div className="choice-group" role="group" aria-label={label}>
      <div className="label">{label}</div>
      <div className="chips">
        {options.map(([v, text]) => (
          <button key={v} type="button" className={`chip ${value === v ? 'on' : ''}`} aria-pressed={value === v} onClick={() => onChange(value === v ? ('' as T) : v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

export const AREAS = ['Shoulder', 'Elbow', 'Forearm', 'Biceps', 'Back', 'Other'];

/** Arm check-in in two taps: a number on his own 0 to 10 scale, and where, if anywhere. */
export function CheckInForm({ athleteId, date, lastScale, onDone, onCancel, timing, sessionId, title, cancelLabel }: { athleteId: string; date: string; lastScale?: number | null; onDone: () => void; onCancel?: () => void; timing?: 'before' | 'after'; sessionId?: string; title?: string; cancelLabel?: string }) {
  const [scale, setScale] = useState<number | null>(null);
  const [areas, setAreas] = useState<string[]>([]);
  const [flag, setFlag] = useState<'' | 'pain' | 'restriction'>('');
  const [busy, setBusy] = useState(false);
  const toggle = (x: string) => setAreas(areas.includes(x) ? areas.filter((y) => y !== x) : [...areas, x]);

  async function save() {
    if (scale === null && !flag) return;
    setBusy(true);
    try {
      await saveCheckIn(db, { athleteId, date, armScale: scale, areas: scale ? areas : [], flag, note: '', ...(timing ? { timing } : {}), ...(sessionId ? { sessionId } : {}) });
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="checkin private-box">
      {title && <h2>{title}</h2>}
      <div className="label">How sore is your arm{timing === 'after' ? ' now' : ''}? Lower is better.{lastScale !== null && lastScale !== undefined ? ` Last time: ${lastScale}.` : ''}</div>
      <div className="scale" role="group" aria-label="Arm soreness, 0 none to 10 worst">
        {Array.from({ length: 11 }, (_, n) => (
          <button key={n} type="button" className={`scale-n ${scale === n ? 'on' : ''}`} aria-pressed={scale === n} onClick={() => setScale(scale === n ? null : n)}>{n}</button>
        ))}
      </div>
      <div className="scale-ends" aria-hidden="true"><span>0 = no soreness</span><span>10 = worst soreness</span></div>
      {!!scale && (
        <>
          <div className="label">Where?</div>
          <div className="chips">
            {AREAS.map((x) => <button key={x} type="button" className={`chip ${areas.includes(x) ? 'on' : ''}`} aria-pressed={areas.includes(x)} onClick={() => toggle(x)}>{x}</button>)}
          </div>
        </>
      )}
      <div className="chips">
        <button type="button" className={`chip warn-chip ${flag === 'pain' ? 'on' : ''}`} aria-pressed={flag === 'pain'} onClick={() => setFlag(flag === 'pain' ? '' : 'pain')}>Pain, not just soreness</button>
        <button type="button" className={`chip warn-chip ${flag === 'restriction' ? 'on' : ''}`} aria-pressed={flag === 'restriction'} onClick={() => setFlag(flag === 'restriction' ? '' : 'restriction')}>Has a restriction</button>
      </div>
      {flag && <p className="alert">No throwing today. Refer to the athletic trainer and tell the guardian through the school's process. This adds a hold and a next-day follow-up.</p>}
      <div className="row">
        <button className="btn primary" disabled={busy || (scale === null && !flag)} onClick={save}>Save</button>
        {(onCancel ?? (timing === 'after' ? null : onDone)) && <button className="btn ghost" onClick={onCancel ?? onDone}>{cancelLabel ?? (timing === 'after' ? 'Back' : 'Cancel')}</button>}
      </div>
    </div>
  );
}

export const RUBBER = ['Third-base side', 'Middle', 'First-base side'];
export const START = ['Stretch', 'Windup', 'Both'];
// Percent of game intent. Cards saved before Dec 19 keep their old words (Easy, Moderate, Game-like).
export const EFFORT = ['50%', '60%', '70%', '80%', '90%', '100%'];
export const MOTIONS = ['Windup', 'Stretch'];

/**
 * Radar mph, before or after the call. Right after a pitch is saved without mph, the box belongs to that pitch
 * (call first, mph second). Otherwise it belongs to the next pitch. mph is never required.
 */
export function MphField({ value, onChange, forSeq, afterCall, onSave }: { value: string; onChange: (v: string) => void; forSeq: number; afterCall: boolean; onSave: () => void }) {
  return (
    <div className={`mph-box ${afterCall ? 'after' : ''}`}>
      <span className="hint">{afterCall ? `mph for pitch ${forSeq} (just saved)` : `mph for pitch ${forSeq}, optional`}</span>
      <div className="row">
        <input className="mph grow" inputMode="decimal" enterKeyHint="done" value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ''))}
          onKeyDown={(e) => { if (e.key === 'Enter' && afterCall) onSave(); }} placeholder="mph" aria-label="Radar mph for this pitch" />
        {afterCall && value.trim() !== '' && <button type="button" className="btn primary" onClick={onSave}>Add</button>}
      </div>
    </div>
  );
}

/** One way to end a bullpen. The reason decides what happens: pain or a concern still stops him and goes to the trainer. */
export function EndPanel({ n, onDone, onShort, onPain, onCancel }: { n: number; onDone: () => void; onShort: () => void; onPain: () => void; onCancel: () => void }) {
  return (
    <div className="panel end">
      <h2>Why is he done at {n}?</h2>
      <div className="stack">
        <button className="btn big primary" onClick={onDone}>Finished his pitches</button>
        <button className="btn big" onClick={onShort}>Cut short, arm feels fine</button>
        <button className="btn big danger" onClick={onPain}>Arm pain or something felt wrong</button>
        <button className="btn ghost" onClick={onCancel}>Keep charting</button>
      </div>
    </div>
  );
}

/** Effort for this bullpen, one tap, shown like the other switches. */
export function EffortSwitch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const opts = value && !EFFORT.includes(value) ? [value, ...EFFORT] : EFFORT;
  return (
    <div className="effort-pick">
      <div className="label">Effort</div>
      <div className="chips" role="group" aria-label="Effort">
        {opts.map((e) => <button key={e} type="button" className={`chip ${value === e ? 'on' : ''}`} aria-pressed={value === e} onClick={() => onChange(value === e ? '' : e)}>{e}</button>)}
      </div>
    </div>
  );
}

/** Sticky Windup / Stretch switch for the next pitch. */
export function MotionSwitch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="chips" role="group" aria-label="Windup or stretch">
      {MOTIONS.map((m) => <button key={m} type="button" className={`chip ${value === m ? 'on' : ''}`} aria-pressed={value === m} onClick={() => onChange(m)}>{m}</button>)}
    </div>
  );
}

/** First pitch's motion: the card setup if it names one, otherwise windup. */
export function firstMotion(setupStart: string | undefined, lastStart: string | undefined): string {
  if (lastStart === 'Windup' || lastStart === 'Stretch') return lastStart;
  return setupStart === 'Stretch' ? 'Stretch' : 'Windup';
}

export function SetupFields({ setup, onChange, effort = true }: { setup: SessionSetup; onChange: (s: SessionSetup) => void; effort?: boolean }) {
  const sel = (k: keyof SessionSetup, label: string, opts: string[]) => (
    <label>
      {label}
      <select value={setup[k]} onChange={(e) => onChange({ ...setup, [k]: e.target.value })}>
        <option value="" />
        {(setup[k] && !opts.includes(setup[k]) ? [setup[k], ...opts] : opts).map((o) => <option key={o}>{o}</option>)}
      </select>
    </label>
  );
  return (
    <div className="two">
      {sel('rubber', 'Rubber', RUBBER)}
      {sel('start', 'Start', START)}
      {effort && sel('effort', 'Effort', EFFORT)}
    </div>
  );
}

export function setupLine(s: SessionSetup): string {
  return s.effort ? `Effort ${s.effort}` : 'Set effort';
}

/**
 * Where his foot is on the rubber, drawn as the rubber itself. Seen from behind the mound, looking at home plate,
 * so third base is on the left. One tap; stays set for his next bullpen.
 */
export function RubberPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const spots: Array<[string, string]> = [['Third-base side', '3B side'], ['Middle', 'Middle'], ['First-base side', '1B side']];
  return (
    <div className="rubber-pick" role="group" aria-label="Spot on the rubber">
      <div className="rp-plate" aria-hidden="true">Home plate</div>
      <div className="rp-mound">
        <div className="rp-slab">
          {spots.map(([v, label]) => (
            <button key={v} type="button" className={`rp-spot ${value === v ? 'on' : ''}`} aria-pressed={value === v} aria-label={`Rubber: ${v}`} onClick={() => onChange(value === v ? '' : v)}>
              {value === v && <span className="rp-foot" aria-hidden="true" />}
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="hint rp-caption">{value ? `Rubber: ${value}` : 'Tap where his foot is on the rubber'}</div>
    </div>
  );
}

/** Practice board, drawn to scale in inches. */
export function ZoneDiagram({ size = 180 }: { size?: number }) {
  return (
    <svg className="zone" viewBox="-16 -46 32 32" width={size} height={size} role="img" aria-label="Practice target: 6 inch radius circle centered 30 inches high inside a 17 by 24 inch box from 18 to 42 inches high">
      <rect x={-8.5} y={-42} width={17} height={24} className="zone-box" />
      <circle cx={0} cy={-30} r={6} className="zone-target" />
      <line x1={0} y1={-44} x2={0} y2={-15} className="zone-center" />
      <text x={0} y={-29} className="zone-t">T</text>
      <text x={-6.2} y={-38.6} className="zone-z">Z</text>
      <text x={-12.8} y={-29} className="zone-o">O</text>
      <text x={0} y={-43} className="zone-dim">17″</text>
      <text x={10.6} y={-41.2} className="zone-dim small">42″</text>
      <text x={10.6} y={-29.4} className="zone-dim small">30″</text>
      <text x={10.6} y={-17.6} className="zone-dim small">18″</text>
      <text x={0} y={-22.4} className="zone-dim small">6″ radius</text>
    </svg>
  );
}

export function ScoringKey() {
  return (
    <div className="key">
      <ZoneDiagram />
      <dl>
        <div><dt>T Target</dt><dd>Ball center within 6″ of the original pocket, line included.</dd></div>
        <div><dt>Z Zone</dt><dd>Outside the circle, inside the 17″ × 24″ box, line included.</dd></div>
        <div><dt>O Out</dt><dd>Outside the box, or bounced.</dd></div>
        <div><dt>? No call</dt><dd>View blocked or unsure. Still a pitch.</dd></div>
      </dl>
      <p className="hint">Pocket on the plate centerline, 30″ high, same depth every pitch. Judge the ball at arrival, before framing. 4″ over and 4″ up is T. 5″ over and 5″ up is Z. Visual estimates for practice, not umpire strikes.</p>
    </div>
  );
}

/** Twenty slots in four groups of five. An empty slot is unused. */
export function PitchGrid({ rows, planned, onPick, selected }: { rows: PitchRecord[]; planned?: string[]; onPick?: (seq: number) => void; selected?: number | null }) {
  const bySeq = new Map(rows.map((r) => [r.seq, r]));
  return (
    <div className="pgrid">
      {[0, 1, 2, 3].map((g) => (
        <div className="pgroup" key={g}>
          {[1, 2, 3, 4, 5].map((k) => {
            const seq = g * 5 + k;
            const r = bySeq.get(seq);
            const plan = planned?.[seq - 1];
            return (
              <button
                key={seq}
                type="button"
                className={`slot ${r ? `c-${r.call === '?' ? 'u' : r.call}` : 'empty'} ${selected === seq ? 'sel' : ''}`}
                disabled={!onPick || (!r && !plan)}
                onClick={() => onPick?.(seq)}
                aria-label={r ? `Pitch ${seq}: ${r.pitchType || 'unknown type'}, ${CALL_LABEL[r.call]}${r.mph ? `, ${r.mph} mph` : ''}` : `Pitch ${seq}: unused`}
              >
                <span className="slot-n">{seq}</span>
                <span className="slot-call">{r ? r.call : ''}</span>
                <span className="slot-type">{r ? short(r.pitchType) : plan ? short(plan) : ''}</span>
                {r?.mph ? <span className="slot-mph">{r.mph}</span> : null}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function mphText(s: Summary): string {
  if (!s.reads) return '–';
  return `${s.meanMph!.toFixed(1)} mean · ${s.highMph} peak · n=${s.reads}`;
}

export function SummaryTable({ rows, previous }: { rows: PitchRecord[]; previous?: { summary: Summary; sessions: number } | null }) {
  const s = summarize(rows);
  const types = byType(rows);
  const motions = MOTIONS.map((m) => [m, rows.filter((r) => r.start === m)] as const).filter(([, r]) => r.length);
  return (
    <div className="summary">
      <div className="stats">
        <div><strong>{s.thrown}</strong><span>Pitches thrown (actual workload)</span></div>
        <div><strong>{s.unknown}</strong><span>No call (?), still counted</span></div>
        <div><strong>{rate(s.targets, s.scored)}</strong><span>Target: T / scored · estimated</span></div>
        <div><strong>{rate(s.zone, s.scored)}</strong><span>Zone: (T + Z) / scored · estimated</span></div>
      </div>
      <p className="hint">Velocity, measured by radar: {mphText(s)}</p>
      <p className="hint">Scored = T + Z + O = {s.scored}. Locations are the catcher's visual estimates. Rates are calculated. {s.unknownType ? `${s.unknownType} pitch type${s.unknownType === 1 ? '' : 's'} not recorded.` : ''}</p>
      {types.length > 0 && (
        <table className="table">
          <thead><tr><th>Pitch</th><th>n</th><th>T / scored</th><th>(T+Z) / scored</th><th>mph</th></tr></thead>
          <tbody>
            {types.map(([t, x]) => (
              <tr key={t || 'unknown'}>
                <td>{t || 'Unknown'}</td>
                <td>{x.thrown}</td>
                <td>{rate(x.targets, x.scored)}</td>
                <td>{rate(x.zone, x.scored)}</td>
                <td>{x.reads ? `${x.meanMph!.toFixed(1)} / ${x.highMph} (n=${x.reads})` : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {motions.length > 1 && (
        <table className="table">
          <thead><tr><th>Motion</th><th>n</th><th>T / scored</th><th>(T+Z) / scored</th><th>mph</th></tr></thead>
          <tbody>
            {motions.map(([m, r]) => {
              const x = summarize(r);
              return (
                <tr key={m}>
                  <td>{m}</td>
                  <td>{x.thrown}</td>
                  <td>{rate(x.targets, x.scored)}</td>
                  <td>{rate(x.zone, x.scored)}</td>
                  <td>{x.reads ? `${x.meanMph!.toFixed(1)} / ${x.highMph} (n=${x.reads})` : '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {previous !== undefined && (
        <p className="hint compare">
          {previous && previous.sessions
            ? `His earlier similar sessions (${previous.sessions}, same start and effort), pooled: target ${rate(previous.summary.targets, previous.summary.scored)}, zone ${rate(previous.summary.zone, previous.summary.scored)}, velocity ${mphText(previous.summary)}.`
            : 'No earlier session with the same setup yet. This one becomes his baseline.'}
        </p>
      )}
    </div>
  );
}

export function CallButtons({ onCall, disabled }: { onCall: (c: (typeof CALLS)[number]) => void; disabled: boolean }) {
  return (
    <div className="calls">
      {CALLS.map((c) => (
        <button key={c} type="button" className={`call c-${c === '?' ? 'u' : c}`} disabled={disabled} onClick={() => onCall(c)} aria-label={`${c} ${CALL_LABEL[c]}`}>
          <span className="call-letter">{c}</span>
          <span className="call-label">{CALL_LABEL[c]}</span>
        </button>
      ))}
    </div>
  );
}
