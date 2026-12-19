import { useState } from 'react';
import { db } from '../db';
import {
  BLANK_SETUP,
  BOX_LIMIT,
  CALL_LABEL,
  CALLS,
  PITCH_TYPES,
  byType,
  openItems,
  rate,
  saveCheckIn,
  short,
  summarize,
  type Summary,
} from '../lib/bullpen';
import type { ArmFeel, CheckIn, LastResponse, PitchPlan, PitchRecord, RecentWork, Restriction, RestAnswer, SessionSetup } from '../types';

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

const ARM: Opt<ArmFeel> = [['good', 'Good'], ['tired', 'Tired or tight'], ['sore', 'Sore'], ['pain', 'Pain']];
const RESTRICT: Opt<Restriction> = [['none', 'No restriction'], ['yes', 'Has a restriction']];
const LAST: Opt<LastResponse> = [['normal', 'Felt normal'], ['sore', 'Sore or tired'], ['pain', 'Pain'], ['none', 'No recent session']];
const WORK: Opt<RecentWork> = [['none', 'Nothing else'], ['light', 'Light catch only'], ['hard', 'Pitched or threw hard']];
const REST: Opt<RestAnswer> = [['enough', 'Rested per plan'], ['short', 'Short on rest']];

/** Private arrival check-in. Blank answers stay unknown and need review. */
export function CheckInForm({ athleteId, date, onDone }: { athleteId: string; date: string; onDone: () => void }) {
  const [c, setC] = useState<Omit<CheckIn, 'id' | 'at'>>({
    athleteId, date, armFeel: '', restriction: '', lastResponse: '', recentWork: '', pitchesElsewhereToday: null, rest: '',
    planReviewed: false, coachReviewed: false, note: '',
  });
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof c>(k: K, v: (typeof c)[K]) => setC({ ...c, [k]: v });
  const items = openItems({ ...c, at: '' });
  const concern = c.armFeel === 'pain' || c.lastResponse === 'pain' || c.restriction === 'yes';
  const noThrow = concern || c.armFeel === 'tired' || c.armFeel === 'sore' || c.rest === 'short';

  async function save() {
    setBusy(true);
    try {
      await saveCheckIn(db, c);
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="checkin private-box">
      <p className="hint">Ask privately. Leave anything you could not confirm blank: blank means unknown.</p>
      <Choice label="How does the arm feel today?" value={c.armFeel} options={ARM} onChange={(v) => set('armFeel', v)} />
      <Choice label="Any restriction from a doctor, trainer or parent?" value={c.restriction} options={RESTRICT} onChange={(v) => set('restriction', v)} />
      <Choice label="How did the arm respond to the last session?" value={c.lastResponse} options={LAST} onChange={(v) => set('lastResponse', v)} />
      <Choice label="Throwing for other teams, lessons or games since?" value={c.recentWork} options={WORK} onChange={(v) => set('recentWork', v)} />
      <label>
        Pitches already thrown today somewhere else
        <input inputMode="numeric" pattern="[0-9]*" value={c.pitchesElsewhereToday ?? ''} onChange={(e) => set('pitchesElsewhereToday', e.target.value === '' ? null : Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
      </label>
      <Choice label="Rest since the last outing" value={c.rest} options={REST} onChange={(v) => set('rest', v)} />
      <label className="toggle"><input type="checkbox" checked={c.planReviewed} onChange={(e) => set('planReviewed', e.target.checked)} /> Reviewed today's approved plan with him</label>
      <label>Private note<textarea rows={2} value={c.note} onChange={(e) => set('note', e.target.value)} /></label>
      {concern && <p className="alert">No further throwing today. Refer to the athletic trainer and notify the guardian through the school's process. This adds a hold and a next-day follow-up.</p>}
      {!concern && noThrow && <p className="alert soft">No throwing today. A next-day follow-up is added.</p>}
      {!noThrow && c.armFeel === 'good' && c.restriction === 'none' && items.length > 0 && (
        <div className="review-box">
          <p className="hint">Still open:</p>
          <ul>{items.map((i) => <li key={i}>{i}</li>)}</ul>
          <label className="toggle"><input type="checkbox" checked={c.coachReviewed} onChange={(e) => set('coachReviewed', e.target.checked)} /> I reviewed these and will follow the approved plan</label>
        </div>
      )}
      <div className="row">
        <button className="btn primary" disabled={busy} onClick={save}>Save check-in</button>
        <button className="btn ghost" onClick={onDone}>Cancel</button>
      </div>
    </div>
  );
}

export const RUBBER = ['Third-base side', 'Middle', 'First-base side'];
export const START = ['Stretch', 'Windup', 'Both'];
export const SURFACE = ['Mound', 'Flat ground'];
export const EFFORT = ['Easy', 'Moderate', 'Game-like'];

export function SetupFields({ setup, onChange }: { setup: SessionSetup; onChange: (s: SessionSetup) => void }) {
  const sel = (k: keyof SessionSetup, label: string, opts: string[]) => (
    <label>
      {label}
      <select value={setup[k]} onChange={(e) => onChange({ ...setup, [k]: e.target.value })}>
        <option value="" />
        {opts.map((o) => <option key={o}>{o}</option>)}
      </select>
    </label>
  );
  return (
    <div className="two">
      {sel('surface', 'Surface', SURFACE)}
      <label>Distance (ft)<input inputMode="decimal" value={setup.distance} onChange={(e) => onChange({ ...setup, distance: e.target.value })} /></label>
      {sel('start', 'Start', START)}
      {sel('effort', 'Effort', EFFORT)}
      {sel('rubber', 'Rubber', RUBBER)}
    </div>
  );
}

export function setupLine(s: SessionSetup): string {
  return [s.surface, s.distance && `${s.distance} ft`, s.start, s.effort, s.rubber].filter(Boolean).join(' · ') || 'Setup not set';
}

/** The coach-approved plan. Saving it is the approval. */
export function PlanForm({ athleteId, plan, onDone }: { athleteId: string; plan: PitchPlan | undefined; onDone: () => void }) {
  const [p, setP] = useState<PitchPlan>(
    plan ?? { athleteId, ceiling: null, pitches: [], setup: { ...BLANK_SETUP }, note: '', approvedAt: null, updatedAt: '' },
  );
  const [ceiling, setCeiling] = useState(p.ceiling === null ? '' : String(p.ceiling));
  const toggle = (t: string) => setP({ ...p, pitches: p.pitches.includes(t) ? p.pitches.filter((x) => x !== t) : [...p.pitches, t] });

  async function save() {
    const n = ceiling.trim() === '' ? null : Math.max(0, Math.floor(Number(ceiling)));
    const at = new Date().toISOString();
    await db.plans.put({ ...p, ceiling: Number.isFinite(n as number) ? n : null, approvedAt: at, updatedAt: at });
    onDone();
  }

  return (
    <div className="plan-form">
      <label>
        Approved pitch ceiling for a day
        <input inputMode="numeric" pattern="[0-9]*" value={ceiling} onChange={(e) => setCeiling(e.target.value.replace(/[^0-9]/g, ''))} aria-describedby="ceiling-hint" />
      </label>
      <p className="hint" id="ceiling-hint">Blank means no live throwing. Cards stop at {BOX_LIMIT} even if this is higher.</p>
      <div className="label">Pitches he already throws</div>
      <div className="chips">
        {PITCH_TYPES.map((t) => (
          <button key={t} type="button" className={`chip ${p.pitches.includes(t) ? 'on' : ''}`} aria-pressed={p.pitches.includes(t)} onClick={() => toggle(t)}>{t}</button>
        ))}
      </div>
      <div className="label">Usual setup</div>
      <SetupFields setup={p.setup} onChange={(setup) => setP({ ...p, setup })} />
      <label>Plan note<textarea rows={2} value={p.note} onChange={(e) => setP({ ...p, note: e.target.value })} /></label>
      <div className="row">
        <button className="btn primary" onClick={save}>Approve plan</button>
        <button className="btn ghost" onClick={onDone}>Cancel</button>
      </div>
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
        <div><dt>Z Zone only</dt><dd>Outside the circle, inside the 17″ × 24″ box, line included.</dd></div>
        <div><dt>O Outside</dt><dd>Outside the box, or bounced.</dd></div>
        <div><dt>? Unscored</dt><dd>View blocked or unsure. Still a pitch.</dd></div>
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
  return (
    <div className="summary">
      <div className="stats">
        <div><strong>{s.thrown}</strong><span>Pitches thrown (actual workload)</span></div>
        <div><strong>{s.unknown}</strong><span>Unscored (?), still counted</span></div>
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
      {previous !== undefined && (
        <p className="hint compare">
          {previous && previous.sessions
            ? `His earlier similar sessions (${previous.sessions}, same surface, distance, start and effort), pooled: target ${rate(previous.summary.targets, previous.summary.scored)}, zone ${rate(previous.summary.zone, previous.summary.scored)}, velocity ${mphText(previous.summary)}.`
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
