import { useState } from 'react';
import { db } from '../db';
import { exportAll, saveBackupFile } from '../lib/backup';
import { rebuildFromServer, teamKeyFromText, type RebuildResult } from '../lib/sync';

const WEEK = 7 * 24 * 3600 * 1000;

/** Saves a backup through the share sheet (Save to Files, iCloud Drive, or email it to yourself). */
export async function backupNow(): Promise<boolean> {
  const json = await exportAll(db);
  const ok = await saveBackupFile(json, `pitching-lab-backup-${new Date().toISOString().slice(0, 10)}.json`);
  if (ok) localStorage.setItem('lastBackup', new Date().toISOString());
  return ok;
}

export function backupDue(players: number): boolean {
  if (players === 0) return false;
  const last = localStorage.getItem('lastBackup');
  return !last || Date.now() - new Date(last).getTime() > WEEK;
}

/** On the roster: a weekly nudge to save a backup that leaves the phone. */
export function BackupNudge({ players }: { players: number }) {
  const [due, setDue] = useState(() => backupDue(players));
  const [busy, setBusy] = useState(false);
  if (!due || !backupDue(players)) return null;
  return (
    <div className="panel nudge" role="status">
      <p><strong>Save a backup.</strong> Your roster lives only on this phone. Deleting the app icon erases it.</p>
      <p className="hint">Tap Back up now, then Save to Files (iCloud Drive) or email it to yourself.</p>
      <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); try { if (await backupNow()) setDue(false); } finally { setBusy(false); } }}>Back up now</button>
    </div>
  );
}

/** Settings: bring back names and helper-charted bullpens from the helper link. Only adds. */
export function RebuildPanel() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RebuildResult | null>(null);
  const [error, setError] = useState('');
  const key = teamKeyFromText(text);
  return (
    <section className="panel" id="rebuild">
      <h2>Lost your roster?</h2>
      <p className="hint">Paste the helper link you sent your helpers. This brings back the names your helpers saw (first name and last initial) and every bullpen a helper charted. It only adds: nothing on this phone is replaced or removed. Photos, full names and bullpens charted on this phone can&rsquo;t come back this way.</p>
      <textarea aria-label="Helper link" rows={3} value={text} onChange={(e) => { setText(e.target.value); setResult(null); setError(''); }} />
      {text.trim() && !key && <p className="error" role="alert">That doesn&rsquo;t look like a helper link.</p>}
      <button className="btn primary" disabled={!key || busy} onClick={async () => {
        setBusy(true); setError('');
        try { setResult(await rebuildFromServer(db, key!)); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
      }}>{busy ? 'Rebuilding\u2026' : 'Rebuild'}</button>
      {error && <p className="error" role="alert">{error}</p>}
      {result && (
        <p role="status">
          Added {result.pitchersAdded} pitchers and {result.bullpensAdded} bullpens ({result.pitches} pitches).
          {result.pitchersKept + result.bullpensKept > 0 && ` Already here and left alone: ${result.pitchersKept} pitchers, ${result.bullpensKept} bullpens.`}
          {result.relinked && ' Helper sync is reconnected to your team.'}
          {' '}Add photos and full last names on each pitcher&rsquo;s page, then save a backup.
        </p>
      )}
    </section>
  );
}
