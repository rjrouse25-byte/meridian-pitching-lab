import { PlayerAppPanel } from '../components/PlayerApp';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db, displayName, newId } from '../db';
import { navigate, useObjectUrl } from '../components/common';
import { PhotoPicker } from '../components/PhotoPicker';
import { BullpenHistory } from '../components/BullpenHistory';
import { TestHistory } from './TestDay';
import { findDuplicate } from '../lib/names';
import { buildAids } from '../lib/mnemonics';
import { GRADES, gradeFromGradYear, gradYearFromGrade } from '../lib/grade';
import { deleteAthlete } from '../lib/backup';
import { STAGES } from '../lib/intake';
import { PITCH_TYPES, prettyDate } from '../lib/bullpen';
import type { Athlete, Hand, IntakeRecord, Level } from '../types';

function blank(): Athlete {
  const now = new Date().toISOString();
  return {
    id: newId(), firstName: '', lastName: '', preferredName: '', pronunciation: '', birthDate: '', gradYear: null,
    level: '', jersey: '', throws: '', positions: ['P'], photo: null, pronunciationAudio: null, faceCue: '', mnemonic: '',
    fictional: false, archived: false, createdAt: now, updatedAt: now,
  };
}

export function AthleteForm({ id, staff = false }: { id: string; staff?: boolean }) {
  const isNew = id === 'new';
  const stored = useLiveQuery<Athlete | undefined | null>(async () => (isNew ? null : (await db.athletes.get(id)) ?? null), [id]);
  const intakes = useLiveQuery<IntakeRecord[]>(async () => (isNew ? [] : db.intakes.where('athleteId').equals(id).toArray()), [id]);
  const arm = useLiveQuery(async () => (isNew ? [] : (await db.checkins.where('athleteId').equals(id).toArray()).filter((c) => typeof c.armScale === 'number' || c.flag).sort((x, y) => y.at.localeCompare(x.at))), [id]);
  const [a, setA] = useState<Athlete | null>(isNew ? { ...blank(), staff } : null);
  const [picking, setPicking] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmDup, setConfirmDup] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [aidIndex, setAidIndex] = useState(0);
  const photoUrl = useObjectUrl(a?.photo);

  useEffect(() => {
    if (!isNew && stored && !a) setA(stored);
  }, [stored, isNew, a]);

  if (!isNew && stored === undefined && !a) return <p className="hint">Loading.</p>;
  if (!a) return <p>Athlete not found. <a href="#/roster">Back to roster</a></p>;

  const set = <K extends keyof Athlete>(k: K, v: Athlete[K]) => setA({ ...a, [k]: v });
  const aids = buildAids(a.preferredName || a.firstName, a.lastName);
  const autoAid = aids[aidIndex % Math.max(1, aids.length)]?.text ?? '';
  const grade = gradeFromGradYear(a.gradYear);

  async function save() {
    if (!a) return;
    if (!a.firstName.trim() || !a.lastName.trim()) {
      setMessage('First and last name are required.');
      return;
    }
    const all = await db.athletes.toArray();
    const dup = findDuplicate(a, all);
    if (dup.kind === 'exact') {
      setMessage(`${displayName(dup.athlete)} is already on the roster.`);
      return;
    }
    if (dup.kind === 'possible' && confirmDup !== dup.athlete.id) {
      setConfirmDup(dup.athlete.id);
      setMessage(`There is already a ${displayName(dup.athlete)}. If this is a different player, press Save again.`);
      return;
    }
    await db.athletes.put({ ...a, firstName: a.firstName.trim(), lastName: a.lastName.trim(), preferredName: a.preferredName.trim(), updatedAt: new Date().toISOString() });
    navigate('/roster');
  }

  return (
    <div className="form">
      <header className="page-head">
        <button className="btn ghost" onClick={() => navigate('/roster')}>Roster</button>
        <h1>{isNew ? (a.staff ? 'New coach profile' : 'New player') : displayName(a)}</h1>
      </header>
      {a.fictional && <p className="tag">Fictional practice player</p>}
      {a.staff && <p className="tag">Coach profile: kept out of the roster, rankings, depth chart and name trainer</p>}
      {!isNew && <BullpenHistory athleteId={id} />}
      {!isNew && <p><a className="btn" href={`#/readiness/${encodeURIComponent(id)}`}>Game readiness and the next 7 days</a></p>}

      <section className="panel">
        <h2>Photo</h2>
        {picking ? (
          <PhotoPicker onCancel={() => setPicking(false)} onDone={(b) => { set('photo', b); setPicking(false); }} />
        ) : (
          <div className="row">
            {photoUrl ? <img src={photoUrl} className="photo big" alt="" /> : <div className="photo big initials">No photo</div>}
            <div className="stack">
              <button className="btn" onClick={() => setPicking(true)}>{a.photo ? 'Change photo' : 'Add photo'}</button>
              {a.photo && <button className="btn ghost" onClick={() => set('photo', null)}>Remove photo</button>}
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Name</h2>
        <label>First name<input value={a.firstName} onChange={(e) => set('firstName', e.target.value)} autoComplete="off" /></label>
        <label>Last name<input value={a.lastName} onChange={(e) => set('lastName', e.target.value)} autoComplete="off" /></label>
      </section>

      <section className="panel">
        <h2>Details</h2>
        <div className="two">
          <label>Grade
            <select value={grade && grade >= 9 && grade <= 12 ? String(grade) : ''} onChange={(e) => set('gradYear', e.target.value ? gradYearFromGrade(Number(e.target.value)) : null)}>
              <option value="">Not set</option>
              {GRADES.map(([n, label]) => <option key={n} value={n}>{label}</option>)}
            </select>
          </label>
          <label>Team
            <select value={a.level} onChange={(e) => set('level', e.target.value as Level)}>
              <option value="">Not set</option><option>Freshman</option><option>JV</option><option>Varsity</option>
            </select>
          </label>
          <label>Jersey<input inputMode="numeric" value={a.jersey} onChange={(e) => set('jersey', e.target.value)} /></label>
          <label>Throws
            <select value={a.throws} onChange={(e) => set('throws', e.target.value as Hand)}>
              <option value="">Not set</option><option value="R">Right</option><option value="L">Left</option><option value="S">Both</option>
            </select>
          </label>
        </div>
        {a.gradYear && grade !== null && (grade < 9 || grade > 12) && <p className="hint">Class of {a.gradYear}</p>}
      </section>

      <section className="panel">
        <h2>Pitches he throws</h2>
        <div className="chips">
          {PITCH_TYPES.map((t) => {
            const on = (a.pitches ?? []).includes(t);
            return <button key={t} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => set('pitches', on ? (a.pitches ?? []).filter((x) => x !== t) : [...(a.pitches ?? []), t])}>{t}</button>;
          })}
        </div>
        <p className="hint">These are the choices on his bullpen card. Tap Save when done.</p>
      </section>

      <section className="panel private">
        <h2>Memory aid</h2>
        <p className="hint">Written from his name. Private to you, never shown to players.</p>
        {a.firstName.trim() && a.lastName.trim() ? (
          <>
            <textarea rows={4} aria-label="Memory aid" value={a.mnemonic || autoAid} onChange={(e) => set('mnemonic', e.target.value)} />
            <div className="row">
              {aids.length > 1 && (
                <button className="btn ghost" onClick={() => { const n = aidIndex + 1; setAidIndex(n); set('mnemonic', aids[n % aids.length].text); }}>Another idea</button>
              )}
              {a.mnemonic && <button className="btn ghost" onClick={() => { setAidIndex(0); set('mnemonic', ''); }}>Back to the first idea</button>}
            </div>
            <p className="hint">Tip: picture it on something you notice about him, like his hair or his smile.</p>
            <label>Something you notice about him (optional)<input value={a.faceCue} onChange={(e) => set('faceCue', e.target.value)} autoComplete="off" /></label>
          </>
        ) : (
          <p className="hint">Type his first and last name to get a memory aid.</p>
        )}
      </section>

      {!isNew && arm && arm.length > 0 && (
        <section className="panel private">
          <h2>Arm check-ins</h2>
          <p className="hint">His own 0 to 10 number, newest first. For spotting trends with him, not a clearance or a diagnosis.</p>
          <table className="table arm-history">
            <tbody>
              {arm.slice(0, 30).map((c) => (
                <tr key={c.id}>
                  <td>{prettyDate(c.date)}</td>
                  <td><strong>{c.armScale ?? '–'}</strong> <span className="armbar" style={{ width: `${(c.armScale ?? 0) * 8}px` }} /></td>
                  <td>{[...(c.areas ?? []), c.flag === 'pain' ? 'pain reported' : c.flag === 'restriction' ? 'restriction' : ''].filter(Boolean).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {!isNew && <TestHistory athleteId={id} />}

      {!isNew && stored && <PlayerAppPanel athlete={stored} />}

      {!isNew && intakes && intakes.length > 0 && (
        <section className="panel">
          <h2>Throwing history</h2>
          {intakes.map((r) => (
            <div key={r.id}>
              <p><strong>{r.status === 'approved' ? 'Approved start:' : 'Proposed start:'}</strong> {stageText(r)}</p>
              <p className="hint">Submitted {r.submittedAt || 'date not given'}. <a href="#/intake">Review in History</a></p>
            </div>
          ))}
        </section>
      )}

      {message && <p className="error" role="alert">{message}</p>}
      <div className="row sticky-actions">
        <button className="btn primary" onClick={save}>Save</button>
        <button className="btn ghost" onClick={() => navigate('/roster')}>Cancel</button>
      </div>

      {!isNew && (
        <section className="panel danger-zone">
          <button className="btn" onClick={async () => { await db.athletes.update(a.id, { archived: !a.archived }); navigate('/roster'); }}>
            {a.archived ? 'Return to active roster' : 'Archive (graduated or left the program)'}
          </button>
          {confirmDelete ? (
            <div className="row">
              <span>Delete {displayName(a)} and all of his records from this device?</span>
              <button className="btn danger" onClick={async () => { await deleteAthlete(db, a.id); navigate('/roster'); }}>Delete</button>
              <button className="btn ghost" onClick={() => setConfirmDelete(false)}>Keep</button>
            </div>
          ) : (
            <button className="btn ghost danger-text" onClick={() => setConfirmDelete(true)}>Delete player</button>
          )}
        </section>
      )}
    </div>
  );
}

function stageText(r: IntakeRecord): string {
  const approved = r.status === 'approved';
  const hold = approved ? r.approvedHold : r.proposal.hold;
  const stage = approved ? r.approvedStage : r.proposal.stage;
  if (hold) return 'Hold for athletic trainer';
  return stage ? `Stage ${stage}: ${STAGES[stage]}` : 'Needs more information';
}
