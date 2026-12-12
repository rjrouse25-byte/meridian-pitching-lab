import { useLiveQuery } from 'dexie-react-hooks';
import Papa from 'papaparse';
import { useState } from 'react';
import { db, displayName, newId } from '../db';
import { Photo } from '../components/common';
import { FIELDS, fingerprint, mapHeaders, proposeStage, splitFullName, splitRow, STAGES, templateCsv } from '../lib/intake';
import { normalize } from '../lib/names';
import type { Athlete, IntakeRecord } from '../types';

interface Pending {
  fields: Record<string, string>;
  health: Record<string, string>;
  matchId: string; // athlete id, 'new', or 'skip'
  duplicate: boolean;
}

export function Intake() {
  const athletes = useLiveQuery(() => db.athletes.toArray(), []);
  const records = useLiveQuery(() => db.intakes.orderBy('importedAt').reverse().toArray(), []);
  const [mapping, setMapping] = useState<Record<string, string | null> | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [matchIds, setMatchIds] = useState<string[]>([]);
  const [message, setMessage] = useState('');

  if (!athletes || !records) return null;
  const pending: Pending[] = mapping
    ? rows.map((row, k) => {
        const { fields, health } = splitRow(row, mapping);
        return { fields, health, matchId: matchIds[k] ?? 'new', duplicate: false };
      })
    : [];
  const byId = new Map(athletes.map((a) => [a.id, a]));
  const known = new Set(records.map((r) => r.fingerprint));
  for (const p of pending) p.duplicate = known.has(fingerprint(p.fields));

  function matchAthlete(fullName: string): string {
    const n = normalize(fullName);
    const hit = athletes!.find((a) => normalize(a.firstName + a.lastName) === n || normalize(a.preferredName + a.lastName) === n);
    return hit ? hit.id : 'new';
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setMessage('');
    Papa.parse<Record<string, string>>(f, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        const hs = res.meta.fields ?? [];
        const m = mapHeaders(hs);
        if (!m.fullName) {
          setMessage('No column with the athlete\'s full name was found. The form needs a "Full name" question.');
          return;
        }
        setHeaders(hs);
        setMapping(m);
        setRows(res.data);
        setMatchIds(res.data.map((row) => matchAthlete(splitRow(row, m).fields.fullName)));
      },
      error: () => setMessage('That file could not be read. Export the form responses as CSV and try again.'),
    });
  }

  async function importAll() {
    if (!mapping) return;
    let added = 0;
    const seen = new Set(known);
    for (const p of pending) {
      const fp = fingerprint(p.fields);
      if (p.matchId === 'skip' || p.duplicate || !p.fields.fullName || seen.has(fp)) continue;
      seen.add(fp);
      let athleteId: string | null = p.matchId;
      if (p.matchId === 'new') {
        const { firstName, lastName } = splitFullName(p.fields.fullName);
        const now = new Date().toISOString();
        const a: Athlete = {
          id: newId(), firstName, lastName, preferredName: (p.fields.preferredName.split(/[,(]/)[0] ?? '').trim() === firstName ? '' : (p.fields.preferredName.split(/[,(]/)[0] ?? '').trim(),
          pronunciation: '', birthDate: '', gradYear: Number(p.fields.gradYear.replace(/\D/g, '')) || null, level: '', jersey: '',
          throws: /left/i.test(p.fields.throwingHand) ? 'L' : /right/i.test(p.fields.throwingHand) ? 'R' : '',
          positions: ['P'], photo: null, pronunciationAudio: null, faceCue: '', mnemonic: '', fictional: false, archived: false, createdAt: now, updatedAt: now,
        };
        await db.athletes.add(a);
        athleteId = a.id;
      }
      const rec: IntakeRecord = {
        athleteId, matchName: p.fields.fullName, importedAt: new Date().toISOString(), submittedAt: p.fields.timestamp,
        fields: p.fields, proposal: proposeStage(p.fields, p.health), status: 'proposed', approvedStage: null, approvedHold: false, approvedAt: null,
        fingerprint: fingerprint(p.fields),
      };
      const intakeId = await db.intakes.add(rec);
      await db.health.add({ intakeId: intakeId as number, athleteId, answers: p.health });
      added++;
    }
    setMessage(`Imported ${added} ${added === 1 ? 'response' : 'responses'}.`);
    setMapping(null);
    setRows([]);
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([templateCsv()], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'throwing-history-questions.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <header className="page-head"><h1>Throwing history</h1></header>

      {!mapping && (
        <section className="panel">
          <p>Import the responses from your school form as a CSV file. Each response becomes a proposed starting stage for you to approve or change.</p>
          <div className="row">
            <label className="btn primary">Import responses<input type="file" accept=".csv,text/csv" hidden onChange={onFile} /></label>
            <button className="btn ghost" onClick={downloadTemplate}>Download the question list</button>
          </div>
          {message && <p className="hint" role="status">{message}</p>}
        </section>
      )}

      {mapping && (
        <section className="panel">
          <h2>Check the columns</h2>
          <table className="table small">
            <tbody>
              {FIELDS.map((f) => (
                <tr key={f.id}>
                  <td>{f.question}{f.health ? ' (health, kept separate)' : ''}</td>
                  <td>
                    <select value={mapping[f.id] ?? ''} onChange={(e) => {
                      const m = { ...mapping, [f.id]: e.target.value || null };
                      setMapping(m);
                    }}>
                      <option value="">Not in this file</option>
                      {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <h2>Match responses to athletes</h2>
          {pending.map((p, k) => (
            <div key={k} className="row match">
              <span className="grow">{p.fields.fullName || 'No name given'}{p.duplicate ? ' (already imported)' : ''}</span>
              <select value={p.matchId} disabled={p.duplicate} onChange={(e) => setMatchIds(matchIds.map((x, j) => (j === k ? e.target.value : x)))}>
                <option value="new">Add as new athlete</option>
                <option value="skip">Skip</option>
                {athletes.map((a) => <option key={a.id} value={a.id}>{displayName(a)}</option>)}
              </select>
            </div>
          ))}
          <div className="row">
            <button className="btn primary" onClick={() => void importAll()}>Import {pending.filter((p) => p.matchId !== 'skip' && !p.duplicate).length}</button>
            <button className="btn ghost" onClick={() => { setMapping(null); setRows([]); }}>Cancel</button>
          </div>
        </section>
      )}

      <h2>Proposed starting stages</h2>
      <p className="hint">Proposals follow fixed rules from the athlete's answers. They are not medical clearance. Pain or a restriction always means hold for the athletic trainer.</p>
      {records.length === 0 && <p className="hint">No responses imported yet.</p>}
      {records.map((r) => <IntakeCard key={r.id} r={r} athlete={r.athleteId ? byId.get(r.athleteId) : undefined} />)}
    </div>
  );
}

function IntakeCard({ r, athlete }: { r: IntakeRecord; athlete?: Athlete }) {
  const [choice, setChoice] = useState<string>(r.status === 'approved' ? (r.approvedHold ? 'hold' : String(r.approvedStage)) : r.proposal.hold ? 'hold' : r.proposal.stage ? String(r.proposal.stage) : '');
  const proposed = r.proposal.hold ? 'Hold for athletic trainer' : r.proposal.stage ? `Stage ${r.proposal.stage}: ${STAGES[r.proposal.stage]}` : 'Needs more information';
  async function approve() {
    if (!choice || r.id === undefined) return;
    await db.intakes.update(r.id, { status: 'approved', approvedHold: choice === 'hold', approvedStage: choice === 'hold' ? null : Number(choice), approvedAt: new Date().toISOString() });
  }
  return (
    <section className={`panel intake ${r.proposal.hold ? 'hold' : ''}`}>
      <div className="row">
        {athlete && <Photo athlete={athlete} size={48} />}
        <div className="grow">
          <strong>{athlete ? displayName(athlete) : r.matchName}</strong>
          <div className="hint">Proposed: {proposed}</div>
        </div>
        {r.status === 'approved' && <span className="tag ok">Approved</span>}
      </div>
      <ul>{r.proposal.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
      {r.proposal.flags.length > 0 && <ul className="flags">{r.proposal.flags.map((x) => <li key={x}>{x}</li>)}</ul>}
      <details>
        <summary>Answers</summary>
        <dl>
          {FIELDS.filter((f) => !f.health && r.fields[f.id]).map((f) => (
            <div key={f.id}><dt>{f.question}</dt><dd>{r.fields[f.id]}</dd></div>
          ))}
        </dl>
      </details>
      <div className="row">
        <select value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="Starting stage">
          <option value="">Choose a stage</option>
          <option value="hold">Hold for athletic trainer</option>
          {Object.entries(STAGES).map(([n, label]) => <option key={n} value={n}>Stage {n}: {label}</option>)}
        </select>
        <button className="btn primary" disabled={!choice} onClick={approve}>{r.status === 'approved' ? 'Update' : 'Approve'}</button>
      </div>
    </section>
  );
}
