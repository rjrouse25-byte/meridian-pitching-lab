import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db } from '../db';
import { clearAll, exportAll, importAll } from '../lib/backup';
import { removeFictional, seedFictional } from '../lib/seed';
import { PLAN_STATUS } from '../plan/plans';

export function Settings() {
  const count = useLiveQuery(() => db.athletes.count(), []);
  const fictional = useLiveQuery(() => db.athletes.filter((a) => a.fictional).count(), []);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [message, setMessage] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [restoreFile, setRestoreFile] = useState<File | null>(null);

  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted);
  }, []);

  async function backup() {
    const json = await exportAll(db);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `pitching-lab-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    localStorage.setItem('lastBackup', new Date().toISOString());
    setMessage('Backup file saved. Keep it somewhere the school approves.');
  }

  async function restore() {
    if (!restoreFile) return;
    try {
      const r = await importAll(db, await restoreFile.text());
      setMessage(`Restored ${r.athletes} athletes.`);
      setRestoreFile(null);
    } catch (e) {
      setMessage((e as Error).message);
    }
  }

  async function sharePlan() {
    const url = new URL('./plan.html', window.location.href).href;
    const canShare = typeof navigator.share === 'function';
    try {
      if (canShare) await navigator.share({ title: 'Today\u2019s arm plan', url });
      else {
        await navigator.clipboard.writeText(url);
        setMessage('Plan page link copied.');
      }
    } catch {
      // Closing the share sheet is not an error. If copying failed, show the link to copy by hand.
      if (!canShare) setMessage(`Plan page link: ${url}`);
    }
  }

  const lastBackup = localStorage.getItem('lastBackup');

  return (
    <div>
      <header className="page-head"><h1>Settings</h1></header>

      <section className="panel">
        <h2>Where your data lives</h2>
        <p>Everything in this version stays on this device. Nothing is uploaded, and no faces are analyzed.</p>
        <p className="hint">
          {persisted === true && 'This device has agreed to keep the data.'}
          {persisted === false && 'This device may clear the data if storage runs low or the app goes unused. Add the app to your Home Screen and make regular backups.'}
        </p>
        {persisted === false && navigator.storage?.persist && (
          <button className="btn" onClick={async () => setPersisted(await navigator.storage.persist())}>Ask to keep data</button>
        )}
      </section>

      <section className="panel">
        <h2>Player arm plan</h2>
        <p className="hint">The page players open to get each day&rsquo;s arm care. A player with a login (see the Arm tab) has his answers saved for the coaches; anyone else can still get a plan, with nothing saved.{PLAN_STATUS === 'draft' && ' The exercises are still a draft until the athletic trainer and strength coach approve them, so don\u2019t send it to players yet.'}</p>
        <div className="row">
          <a className="btn" href="./plan.html" target="_blank" rel="noopener">Open the plan page</a>
          <button className="btn" onClick={sharePlan}>{typeof navigator.share === 'function' ? 'Share link' : 'Copy link'}</button>
        </div>
      </section>

      <section className="panel">
        <h2>Backup</h2>
        <p className="hint">{lastBackup ? `Last backup ${new Date(lastBackup).toLocaleString()}.` : 'No backup yet.'} A backup includes photos and health answers, so store it carefully.</p>
        <div className="row">
          <button className="btn primary" onClick={backup}>Save a backup file</button>
          <label className="btn">Choose a backup to restore<input type="file" accept="application/json,.json" hidden onChange={(e) => setRestoreFile(e.target.files?.[0] ?? null)} /></label>
        </div>
        {restoreFile && (
          <div className="row">
            <span>Replace everything on this device with {restoreFile.name}?</span>
            <button className="btn danger" onClick={restore}>Replace</button>
            <button className="btn ghost" onClick={() => setRestoreFile(null)}>Cancel</button>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Fictional practice roster</h2>
        <p className="hint">Twelve invented athletes with illustrated faces, for trying the app. {fictional ? `${fictional} loaded.` : ''}</p>
        <div className="row">
          <button className="btn" onClick={async () => setMessage(`Added ${await seedFictional(db)} fictional athletes.`)}>Load fictional athletes</button>
          {!!fictional && <button className="btn ghost" onClick={async () => setMessage(`Removed ${await removeFictional(db)} fictional athletes.`)}>Remove fictional athletes</button>}
        </div>
      </section>

      <section className="panel">
        <h2>App version</h2>
        <p className="hint">Version {typeof __BUILD__ === 'string' ? __BUILD__ : 'development'} (UTC). Once loaded online, the app opens with no signal.</p>
      </section>

      <section className="panel danger-zone">
        <h2>Delete everything</h2>
        <p className="hint">Removes all {count ?? 0} athletes, photos, memory progress and throwing histories from this device. Type DELETE to confirm.</p>
        <div className="row">
          <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} aria-label="Type DELETE to confirm" autoCapitalize="characters" />
          <button className="btn danger" disabled={confirmText !== 'DELETE'} onClick={async () => { await clearAll(db); setConfirmText(''); setMessage('All data deleted from this device.'); }}>Delete everything</button>
        </div>
      </section>

      {message && <p className="toast" role="status">{message}</p>}
    </div>
  );
}
