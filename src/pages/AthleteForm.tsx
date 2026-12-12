import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db, displayName, newId } from '../db';
import { navigate, speakName, useObjectUrl } from '../components/common';
import { PhotoPicker } from '../components/PhotoPicker';
import { Recorder } from '../components/Recorder';
import { findDuplicate } from '../lib/names';
import { suggestImages } from '../lib/mnemonics';
import { deleteAthlete } from '../lib/backup';
import { STAGES } from '../lib/intake';
import type { Athlete, Hand, IntakeRecord, Level } from '../types';

const POSITIONS = ['P', 'C', '1B', '2B', '3B', 'SS', 'IF', 'OF', 'DH'];

function blank(): Athlete {
  const now = new Date().toISOString();
  return {
    id: newId(), firstName: '', lastName: '', preferredName: '', pronunciation: '', birthDate: '', gradYear: null,
    level: '', jersey: '', throws: '', positions: ['P'], photo: null, pronunciationAudio: null, faceCue: '', mnemonic: '',
    fictional: false, archived: false, createdAt: now, updatedAt: now,
  };
}

export function AthleteForm({ id }: { id: string }) {
  const isNew = id === 'new';
  const stored = useLiveQuery<Athlete | undefined | null>(async () => (isNew ? null : (await db.athletes.get(id)) ?? null), [id]);
  const intakes = useLiveQuery<IntakeRecord[]>(async () => (isNew ? [] : db.intakes.where('athleteId').equals(id).toArray()), [id]);
  const [a, setA] = useState<Athlete | null>(isNew ? blank() : null);
  const [picking, setPicking] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmDup, setConfirmDup] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const photoUrl = useObjectUrl(a?.photo);

  useEffect(() => {
    if (!isNew && stored && !a) setA(stored);
  }, [stored, isNew, a]);

  if (!isNew && stored === undefined && !a) return <p className="hint">Loading.</p>;
  if (!a) return <p>Athlete not found. <a href="#/roster">Back to roster</a></p>;

  const set = <K extends keyof Athlete>(k: K, v: Athlete[K]) => setA({ ...a, [k]: v });
  const suggestions = suggestImages(a.firstName, a.lastName, a.preferredName);

  async function save() {
    if (!a) return;
    if (!a.firstName.trim() || !a.lastName.trim()) {
      setMessage('First and last name are required.');
      return;
    }
    const all = await db.athletes.toArray();
    const dup = findDuplicate(a, all);
    if (dup.kind === 'exact') {
      setMessage(`${displayName(dup.athlete)} with this birth date is already on the roster.`);
      return;
    }
    if (dup.kind === 'possible' && confirmDup !== dup.athlete.id) {
      setConfirmDup(dup.athlete.id);
      setMessage(`There is already a ${displayName(dup.athlete)}. If this is a different person, add a birth date for both or press Save again.`);
      return;
    }
    await db.athletes.put({ ...a, firstName: a.firstName.trim(), lastName: a.lastName.trim(), preferredName: a.preferredName.trim(), updatedAt: new Date().toISOString() });
    navigate('/roster');
  }

  return (
    <div className="form">
      <header className="page-head">
        <button className="btn ghost" onClick={() => navigate('/roster')}>Roster</button>
        <h1>{isNew ? 'New athlete' : displayName(a)}</h1>
      </header>
      {a.fictional && <p className="tag">Fictional practice athlete</p>}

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
        <label>Preferred name<input value={a.preferredName} onChange={(e) => set('preferredName', e.target.value)} autoComplete="off" /></label>
        <label>How to say it<input value={a.pronunciation} onChange={(e) => set('pronunciation', e.target.value)} autoComplete="off" /></label>
        <div className="row">
          <Recorder onDone={(b) => set('pronunciationAudio', b)} />
          {(a.pronunciationAudio || a.pronunciation || a.firstName) && <button className="btn ghost" onClick={() => speakName(a)}>Play</button>}
          {a.pronunciationAudio && <button className="btn ghost" onClick={() => set('pronunciationAudio', null)}>Delete recording</button>}
        </div>
      </section>

      <section className="panel">
        <h2>Details</h2>
        <div className="two">
          <label>Level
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
          <label>Graduation year<input inputMode="numeric" value={a.gradYear ?? ''} onChange={(e) => set('gradYear', e.target.value ? Number(e.target.value.replace(/\D/g, '')) : null)} /></label>
          <label>Birth date<input type="date" value={a.birthDate} onChange={(e) => set('birthDate', e.target.value)} /></label>
        </div>
        <p className="label">Positions</p>
        <div className="chips">
          {POSITIONS.map((p) => (
            <button key={p} className={`chip ${a.positions.includes(p) ? 'on' : ''}`}
              onClick={() => set('positions', a.positions.includes(p) ? a.positions.filter((x) => x !== p) : [...a.positions, p])}>{p}</button>
          ))}
        </div>
      </section>

      <section className="panel private">
        <h2>Memory aids</h2>
        <p className="hint">Private to you. Never shown to athletes. Keep it respectful.</p>
        <label>Face feature to anchor on<input value={a.faceCue} onChange={(e) => set('faceCue', e.target.value)} autoComplete="off" /></label>
        <label>Picture linking the name to that feature<textarea rows={2} value={a.mnemonic} onChange={(e) => set('mnemonic', e.target.value)} /></label>
        {suggestions.length > 0 && (
          <div className="suggest">
            <p className="label">Sound-alike pictures from the name</p>
            {suggestions.map((s) => (
              <button key={s} className="chip" onClick={() => set('mnemonic', a.mnemonic ? `${a.mnemonic} ${s}` : s)}>{s}</button>
            ))}
          </div>
        )}
      </section>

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
            <button className="btn ghost danger-text" onClick={() => setConfirmDelete(true)}>Delete athlete</button>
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
