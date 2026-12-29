import { useEffect, useState } from 'react';
import { db, displayName } from '../db';
import {
  coachLogin, coachSignIn, ensureCoach, giveLogin, listPlayers, loginMessage, newPassword, playerAppOn, playerLink,
  removeLogin, setArmPermission, setTrainerProgram, syncPlayers, type Login, type RemotePlayer,
} from '../lib/playerApp';
import type { Athlete } from '../types';

/** Keeps players' check-ins, bullpens and focus points moving while the coach app is open. */
export function PlayerSync() {
  const [on, setOn] = useState(playerAppOn);
  useEffect(() => {
    const enable = () => setOn(playerAppOn());
    window.addEventListener('player-app-on', enable);
    return () => window.removeEventListener('player-app-on', enable);
  }, []);
  useEffect(() => {
    if (!on) return;
    let busy = false;
    const go = () => {
      if (busy || document.visibilityState === 'hidden' || !navigator.onLine) return;
      busy = true;
      void syncPlayers(db).catch(() => undefined).finally(() => { busy = false; });
    };
    go();
    const t = setInterval(go, 10000);
    document.addEventListener('visibilitychange', go);
    window.addEventListener('online', go);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', go); window.removeEventListener('online', go); };
  }, [on]);
  return null;
}

async function copy(text: string): Promise<boolean> {
  try {
    if (typeof navigator.share === 'function') await navigator.share({ text });
    else await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Settings: turn the player app on once, and see the coach login for a second phone. */
export function PlayerAppSettings() {
  const [on, setOn] = useState(playerAppOn);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [show, setShow] = useState(false);
  const [other, setOther] = useState(false);
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const login = coachLogin();

  async function turnOn() {
    setBusy(true);
    setMsg('');
    try {
      await ensureCoach();
      setOn(true);
      setMsg('The player app is on. Give each pitcher a login from his page on the Roster.');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <h2>Player app</h2>
      {!on ? (
        <>
          <p className="hint">Pitchers get the app on their own phones: a two-tap arm check-in that shows up on your Practice tab, their focus points, and their own bullpen numbers as soon as they throw. Photos, memory aids and throwing history stay on this phone.</p>
          <div className="row">
            <button className="btn primary" disabled={busy} onClick={turnOn}>{busy ? 'Turning on\u2026' : 'Turn on the player app'}</button>
            <button className="btn ghost" onClick={() => setOther(!other)}>I turned it on on another phone</button>
          </div>
          {other && (
            <form className="stack" onSubmit={async (e) => { e.preventDefault(); try { await coachSignIn(u, p); setOn(true); } catch (err) { setMsg((err as Error).message); } }}>
              <div className="two">
                <label>Coach username<input autoCapitalize="none" value={u} onChange={(e) => setU(e.target.value)} required /></label>
                <label>Coach password<input type="password" value={p} onChange={(e) => setP(e.target.value)} required /></label>
              </div>
              <button className="btn">Sign in</button>
            </form>
          )}
        </>
      ) : (
        <>
          <p className="hint">On. Give each pitcher a login from his page on the Roster. His check-ins arrive on your Practice tab, and his bullpens and focus points go to his phone automatically.</p>
          <div className="row">
            <a className="btn" href={playerLink()} target="_blank" rel="noopener">Open the player app</a>
            <a className="btn" href={playerLink().replace('plan.html', 'staff.html')} target="_blank" rel="noopener">Open the coach view</a>
            {login && <button className="btn ghost" onClick={() => setShow(!show)}>{show ? 'Hide coach login' : 'Your coach login'}</button>}
          </div>
          {show && login && <p className="private-box">Username: <strong>{login.username}</strong><br />Password: <strong>{login.password}</strong><br />Use it to sign in to the coach view or a second phone. Give other coaches their own logins from Coaches in the coach view.</p>}
        </>
      )}
      {msg && <p className="hint" role="status">{msg}</p>}
    </section>
  );
}

/** On a player's page: his login, arm check-in permission, and a fresh password when he forgets. */
export function PlayerAppPanel({ athlete }: { athlete: Athlete }) {
  const [on] = useState(playerAppOn);
  const [remote, setRemote] = useState<RemotePlayer | null | undefined>(undefined);
  const [login, setLogin] = useState<Login | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<'permission' | 'remove' | null>(null);
  const [copied, setCopied] = useState(false);

  async function load() {
    try {
      setRemote((await listPlayers()).find((p) => p.local_id === athlete.id) ?? null);
    } catch (e) {
      setError((e as Error).message);
      setRemote(null);
    }
  }
  useEffect(() => { if (on) void load(); }, [on, athlete.id]);

  if (!on || athlete.fictional) return null;

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }

  return (
    <section className="panel">
      <h2>Player app</h2>
      {remote === undefined && <p className="hint">Loading&hellip;</p>}
      {remote === null && (
        <>
          <p className="hint">No login yet. Only his name goes to the server.</p>
          <button className="btn primary" disabled={busy} onClick={() => act(async () => { setLogin(await giveLogin(athlete)); setCopied(false); })}>{busy ? 'Making login\u2026' : 'Give login'}</button>
        </>
      )}
      {login && (
        <div className="private-box">
          <p>Username: <strong>{login.username}</strong><br />Password: <strong>{login.password}</strong></p>
          <p className="hint">Send it to him privately. The password isn&rsquo;t shown again; you can make a new one any time.</p>
          <div className="row">
            <button className="btn primary" onClick={async () => setCopied(await copy(loginMessage(athlete.preferredName || athlete.firstName, login)))}>{copied ? 'Done' : 'Send or copy'}</button>
            <button className="btn ghost" onClick={() => setLogin(null)}>Hide</button>
          </div>
        </div>
      )}
      {remote && (
        <>
          <p>Username: <strong>{remote.username}</strong></p>
          <p className="hint">
            Arm check-ins from his phone: <strong>{remote.arm_permission ? 'on' : 'off until permission is recorded'}</strong>.
            {' '}His bullpens and focus points show on his phone either way.
          </p>
          <div className="row">
            {!remote.arm_permission && confirm !== 'permission' && <button className="btn" onClick={() => setConfirm('permission')}>Record permission</button>}
            {confirm === 'permission' && (
              <>
                <span>Permission to collect his arm answers is in.</span>
                <button className="btn primary" disabled={busy} onClick={() => act(() => setArmPermission(remote.id, true))}>Turn on</button>
                <button className="btn ghost" onClick={() => setConfirm(null)}>Cancel</button>
              </>
            )}
            {remote.arm_permission && <button className="btn ghost" disabled={busy} onClick={() => act(() => setArmPermission(remote.id, false))}>Turn arm check-ins off</button>}
            <button className="btn" disabled={busy} onClick={() => act(async () => { setLogin(await newPassword(remote.id)); setCopied(false); })}>New password</button>
          </div>
          <TrainerProgram key={remote.id + remote.trainer_program.join('|')} remote={remote} busy={busy} onSave={(lines, note) => act(() => setTrainerProgram(remote.id, lines, note))} />
          {confirm === 'remove' ? (
            <div className="row">
              <span>Remove {displayName(athlete)}&rsquo;s login and everything on the server for him? This phone keeps its records.</span>
              <button className="btn danger" disabled={busy} onClick={() => act(() => removeLogin(remote.id))}>Remove</button>
              <button className="btn ghost" onClick={() => setConfirm(null)}>Keep</button>
            </div>
          ) : (
            <button className="btn ghost danger-text" onClick={() => setConfirm('remove')}>Remove login</button>
          )}
        </>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}

/** The athletic trainer's exercises for him. Shown on his phone in place of the regular arm care until cleared. */
function TrainerProgram({ remote, busy, onSave }: { remote: RemotePlayer; busy: boolean; onSave: (lines: string[], note: string) => void }) {
  const [text, setText] = useState(remote.trainer_program.join('\n'));
  const [note, setNote] = useState(remote.trainer_note);
  const active = remote.trainer_program.length > 0;
  const changed = text !== remote.trainer_program.join('\n') || note !== remote.trainer_note;
  return (
    <div className={`private-box ${active ? 'trainer-on' : ''}`}>
      <p className="label">Athletic trainer&rsquo;s program{active ? ': showing on his phone' : ''}</p>
      <p className="hint">Only what the athletic trainer gave him, one exercise per line with sets and reps. It replaces his regular arm care until you clear it.</p>
      <label>Exercises<textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <label>Note from the trainer<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="row">
        <button className="btn primary" disabled={busy || !changed || !text.trim()} onClick={() => onSave(text.split('\n'), note)}>Save</button>
        {active && <button className="btn ghost" disabled={busy} onClick={() => onSave([], '')}>Trainer says he&rsquo;s done</button>}
      </div>
    </div>
  );
}
