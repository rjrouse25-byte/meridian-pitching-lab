import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useState } from 'react';
import { db } from '../db';
import { byDay, flagsFor, placeLabel, shiftDay, shortDay } from '../lib/armFlags';
import { cloud, cloudReady, localDay, type Checkin, type CloudPlayer, type Login, type Me } from '../lib/cloud';
import { gradeFromGradYear } from '../lib/grade';
import { FEELS } from '../plan/plans';

const DAYS_SHOWN = 14;
const LETTER: Record<string, string> = { good: 'G', tired: 'T', sore: 'S', pain: 'P' };

// Coach view of the shared server: player logins, the saving switch, and each pitcher's daily arm answers.
export function Arm() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try {
      setMe(await cloud.me());
    } catch (e) {
      setError((e as Error).message);
      setMe({ kind: 'none' });
    }
  }, []);
  useEffect(() => {
    if (cloudReady()) void refresh();
  }, [refresh]);

  if (!cloudReady()) return (
    <div>
      <header className="page-head"><h1>Arm</h1></header>
      <section className="panel"><p>The shared server isn&rsquo;t connected yet, so player logins aren&rsquo;t available.</p></section>
    </div>
  );

  return (
    <div>
      <header className="page-head">
        <h1>Arm</h1>
        {me && me.kind !== 'none' && <button className="btn ghost" onClick={async () => { await cloud.signOut(); await refresh(); }}>Sign out</button>}
      </header>
      {error && <p className="error">{error}</p>}
      {!me && <p className="hint">Loading&hellip;</p>}
      {me?.kind === 'none' && <CoachSignIn onDone={refresh} />}
      {me?.kind === 'unknown' && <ClaimCoach onDone={refresh} />}
      {me?.kind === 'player' && <section className="panel"><p>This login belongs to a player. Sign out and sign in with a coach login.</p></section>}
      {me?.kind === 'coach' && <CoachHome />}
    </div>
  );
}

function CoachSignIn({ onDone }: { onDone: () => Promise<void> }) {
  const [mode, setMode] = useState<'in' | 'new'>('in');
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      if (mode === 'in') {
        await cloud.signIn(name, pw);
        await onDone();
      } else if (await cloud.signUpHeadCoach(name, pw)) await onDone();
      else setMsg('Check your email for a confirmation link. Open it on this phone, then sign in here.');
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel stack" onSubmit={submit}>
      <h2>{mode === 'in' ? 'Coach sign in' : 'Create the head coach account'}</h2>
      <label>{mode === 'in' ? 'Email or username' : 'Your email'}<input autoComplete="username" autoCapitalize="none" autoCorrect="off" type={mode === 'new' ? 'email' : 'text'} value={name} onChange={(e) => setName(e.target.value)} required /></label>
      <label>Password<input type="password" minLength={mode === 'new' ? 8 : undefined} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
      {msg && <p className="hint">{msg}</p>}
      <button className="btn primary" disabled={busy}>{mode === 'in' ? 'Sign in' : 'Create account'}</button>
      <button type="button" className="btn ghost" onClick={() => { setMode(mode === 'in' ? 'new' : 'in'); setMsg(''); }}>
        {mode === 'in' ? 'First time? Create the head coach account' : 'I already have an account'}
      </button>
    </form>
  );
}

function ClaimCoach({ onDone }: { onDone: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');
  return (
    <form className="panel stack" onSubmit={async (e) => {
      e.preventDefault();
      try {
        if (await cloud.claimFirstCoach(name)) await onDone();
        else setMsg('A head coach already exists. Ask them to add you as a coach.');
      } catch (err) {
        setMsg((err as Error).message);
      }
    }}>
      <h2>Finish setting up</h2>
      <label>Your name, as players know you<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
      {msg && <p className="hint">{msg}</p>}
      <button className="btn primary">Become the head coach</button>
    </form>
  );
}

function CoachHome() {
  const [players, setPlayers] = useState<CloudPlayer[] | null>(null);
  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [login, setLogin] = useState<(Login & { who: string }) | null>(null);
  const [error, setError] = useState('');
  const today = localDay();

  const load = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([cloud.players(), cloud.checkinsSince(shiftDay(today, -(DAYS_SHOWN - 1)))]);
      setPlayers(p);
      setCheckins(c);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [today]);
  useEffect(() => { void load(); }, [load]);

  async function run(who: string, body: Record<string, unknown>) {
    setError('');
    try {
      setLogin({ ...(await cloud.accounts(body)), who });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!players) return <p className="hint">{error || 'Loading\u2026'}</p>;
  const active = players.filter((p) => p.active);
  const days = Array.from({ length: DAYS_SHOWN }, (_, i) => shiftDay(today, -i)).reverse();

  return (
    <>
      {error && <p className="error">{error}</p>}
      {login && <LoginCard login={login} onClose={() => setLogin(null)} />}

      <section className="panel">
        <h2>Daily arm answers</h2>
        {active.length === 0 && <p className="hint">No players have logins yet. Add them below.</p>}
        {active.length > 0 && <p className="hint">Last {DAYS_SHOWN} days, oldest on the left. G Good, T Tired or tight, S Sore, P Pain. If a player answered more than once in a day, the worst answer shows.</p>}
        <div className="arm-rows">
          {active.map((p) => {
            const mine = byDay(checkins.filter((c) => c.player_id === p.id));
            const flags = flagsFor(mine, today);
            const map = new Map(mine.map((d) => [d.day, d]));
            const todayAns = map.get(today);
            return (
              <div key={p.id} className="arm-row">
                <div className="row">
                  <strong className="grow">{p.first_name} {p.last_name}</strong>
                  <span className="hint">{todayAns ? `Today: ${FEELS.find((f) => f.id === todayAns.feel)!.label}${todayAns.location ? ` (${placeLabel(todayAns.location)})` : ''}` : 'No answer today'}</span>
                </div>
                <div className="strip" aria-label={`${p.first_name} ${p.last_name}, last ${DAYS_SHOWN} days`}>
                  {days.map((d) => {
                    const a = map.get(d);
                    return <span key={d} className={`dot ${a ? `f-${a.feel}` : ''}`} title={`${shortDay(d)}: ${a ? FEELS.find((f) => f.id === a.feel)!.label : 'no answer'}`}>{a ? LETTER[a.feel] : ''}</span>;
                  })}
                </div>
                {flags.map((f) => <p key={f.kind} className="flag">{f.text}</p>)}
              </div>
            );
          })}
        </div>
      </section>

      <AddPlayers players={players} onAdd={(first, last, grade, permission) => run(`${first} ${last}`, { action: 'create_player', first_name: first, last_name: last, grade, permission_date: permission })} />

      <section className="panel">
        <h2>Player logins</h2>
        {players.length === 0 && <p className="hint">None yet.</p>}
        <table className="table">
          <tbody>
            {players.map((p) => (
              <tr key={p.id} className={p.active ? '' : 'muted'}>
                <td>{p.first_name} {p.last_name}{p.active ? '' : ' (turned off)'}</td>
                <td>{p.username}</td>
                <td className="row">
                  {p.active && <button className="btn" onClick={() => run(`${p.first_name} ${p.last_name}`, { action: 'reset_password', player_id: p.id })}>New password</button>}
                  <button className="btn ghost" onClick={async () => { await cloud.setPlayerActive(p.id, !p.active); await load(); }}>{p.active ? 'Turn off' : 'Turn on'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <AddCoach onAdd={(name) => run(name, { action: 'create_coach', name })} />
    </>
  );
}

function AddPlayers({ players, onAdd }: { players: CloudPlayer[]; onAdd: (first: string, last: string, grade: number | null, permission: string) => Promise<void> }) {
  const athletes = useLiveQuery(() => db.athletes.filter((a) => !a.archived && !a.fictional).toArray(), []);
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [grade, setGrade] = useState('');
  const [hasPermission, setHasPermission] = useState(false);
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const has = new Set(players.map((p) => `${p.first_name} ${p.last_name}`.toLowerCase()));
  const notYet = (athletes ?? []).filter((a) => !has.has(`${a.firstName} ${a.lastName}`.toLowerCase()));
  const ready = notYet.filter((a) => a.armPermission);
  const waiting = notYet.filter((a) => !a.armPermission);

  async function add(key: string, f: string, l: string, g: number | null, permission: string) {
    setBusy(key);
    await onAdd(f, l, g, permission);
    setBusy('');
  }

  return (
    <section className="panel">
      <h2>Permission and logins</h2>
      <p className="hint">Arm tracking stays locked for each player until you record permission. Then you can give him a login. Only his name and grade go to the server; photos and everything else stay on this phone.</p>
      {ready.length > 0 && (
        <>
          <p className="label">Permission recorded, no login yet</p>
          <div className="stack">
            {ready.map((a) => (
              <div key={a.id} className="row">
                <span className="grow">{a.firstName} {a.lastName}</span>
                <button className="btn primary" disabled={Boolean(busy)} onClick={() => add(a.id, a.firstName, a.lastName, gradeFromGradYear(a.gradYear), a.armPermission!)}>{busy === a.id ? 'Adding\u2026' : 'Give login'}</button>
              </div>
            ))}
          </div>
        </>
      )}
      {waiting.length > 0 && (
        <>
          <p className="label">Waiting for permission</p>
          <div className="stack">
            {waiting.map((a) => (
              <div key={a.id} className="row">
                <span className="grow">{a.firstName} {a.lastName}</span>
                {confirm === a.id ? (
                  <>
                    <button className="btn primary" onClick={async () => { await db.athletes.update(a.id, { armPermission: localDay(), updatedAt: new Date().toISOString() }); setConfirm(null); }}>Yes, permission is in</button>
                    <button className="btn ghost" onClick={() => setConfirm(null)}>Cancel</button>
                  </>
                ) : (
                  <button className="btn" onClick={() => setConfirm(a.id)}>Record permission</button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      <form className="stack" onSubmit={async (e) => { e.preventDefault(); await add('form', first.trim(), last.trim(), grade ? Number(grade) : null, localDay()); setFirst(''); setLast(''); setGrade(''); setHasPermission(false); }}>
        <p className="label">Someone not on your roster</p>
        <div className="two">
          <label>First name<input value={first} onChange={(e) => setFirst(e.target.value)} required /></label>
          <label>Last name<input value={last} onChange={(e) => setLast(e.target.value)} required /></label>
        </div>
        <label>Grade<select value={grade} onChange={(e) => setGrade(e.target.value)}><option value="" /><option value="9">9</option><option value="10">10</option><option value="11">11</option><option value="12">12</option></select></label>
        <label className="toggle"><input type="checkbox" checked={hasPermission} onChange={(e) => setHasPermission(e.target.checked)} /> Permission for arm tracking is in</label>
        <button className="btn" disabled={Boolean(busy) || !hasPermission}>{busy === 'form' ? 'Adding\u2026' : 'Add player and give login'}</button>
      </form>
    </section>
  );
}

function AddCoach({ onAdd }: { onAdd: (name: string) => Promise<void> }) {
  const [name, setName] = useState('');
  return (
    <section className="panel">
      <h2>Add a coach</h2>
      <p className="hint">Coaches see every player&rsquo;s answers.</p>
      <form className="row" onSubmit={async (e) => { e.preventDefault(); await onAdd(name.trim()); setName(''); }}>
        <input aria-label="Coach name" value={name} onChange={(e) => setName(e.target.value)} required />
        <button className="btn">Add coach</button>
      </form>
    </section>
  );
}

function LoginCard({ login, onClose }: { login: Login & { who: string }; onClose: () => void }) {
  const url = new URL('./plan.html', window.location.href).href;
  const text = `Your Meridian arm plan login\n${url}\nUsername: ${login.username}\nPassword: ${login.password}`;
  const [copied, setCopied] = useState(false);
  return (
    <section className="panel hold" role="status">
      <h2>Login for {login.who}</h2>
      <p>Username: <strong>{login.username}</strong><br />Password: <strong>{login.password}</strong></p>
      <p className="hint">Send it to him now, privately. The password isn&rsquo;t shown again; you can make a new one any time.</p>
      <div className="row">
        <button className="btn primary" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); } }}>{copied ? 'Copied' : 'Copy message'}</button>
        <button className="btn ghost" onClick={onClose}>Done</button>
      </div>
    </section>
  );
}
