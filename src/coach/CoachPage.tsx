// Coach view: every coach signs in with his own login and sees the whole team's player logs, arm check-ins,
// bullpens and drills from the server. The pitching coach's phone stays the place for charting and the roster.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { callAccounts, client, must, usernameToEmail, type BullpenSummary, type RemoteCheckin, type RemotePlayer } from '../lib/playerApp';
import { drillProgress, logs, shift, throwLabel, throwingDays, type ArmCareLog, type Drill, type DrillLog, type ThrowLog } from '../lib/logs';
import { DrillCard } from '../plan/PlayerLogs';
import { boiseDay } from '../plan/PlanPage';
import { Brand } from '../components/Brand';
import { useTopOn } from '../components/common';
import { DAILY_GUIDE, DRILL_CUES, DRILL_PRESETS, presetHow } from '../lib/drillPresets';

const sb = () => client('staff');
const api = () => logs(sb());

interface Me { user_id: string; name: string; username: string | null; is_owner: boolean }
interface Team {
  players: RemotePlayer[];
  checkins: RemoteCheckin[];
  throws: ThrowLog[];
  care: ArmCareLog[];
  pens: Array<{ player_id: string; day: string; summary: BullpenSummary }>;
  drills: Drill[];
  drillLogs: DrillLog[];
}

export function CoachPage() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try {
      const { data } = await sb().auth.getSession();
      if (!data.session) { setMe(null); return; }
      const row = must(await sb().from('coaches').select('user_id, name, username, is_owner').eq('user_id', data.session.user.id).maybeSingle()) as Me | null;
      if (!row) { await sb().auth.signOut(); setError('That login is not a coach login.'); setMe(null); return; }
      setMe(row);
    } catch (e) { setError((e as Error).message); setMe(null); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  return (
    <div className="app coach-wide">
      <Brand who="Coaches" />
      {error && <p className="error">{error}</p>}
      {me === undefined && <p className="hint">Loading&hellip;</p>}
      {me === null && <CoachSignIn onDone={async () => { setError(''); await refresh(); }} />}
      {me && <CoachHome me={me} onSignOut={async () => { await sb().auth.signOut(); await refresh(); }} />}
      <footer className="hint plan-foot">Coaches only. Arm and health details are for coaches and that player only, never for rankings.</footer>
    </div>
  );
}

function CoachSignIn({ onDone }: { onDone: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form className="stack signin" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      setError('');
      const { error: err } = await sb().auth.signInWithPassword({ email: usernameToEmail(name), password: pw });
      setBusy(false);
      if (err) setError('That username and password don\u2019t match.');
      else await onDone();
    }}>
      <h1>Coach sign in</h1>
      <label>Username<input autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} required /></label>
      <label>Password<input type="password" autoComplete="current-password" autoCapitalize="none" value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary big" disabled={busy}>{busy ? 'Signing in\u2026' : 'Sign in'}</button>
      <p className="hint">The pitching coach gives each coach a login.</p>
    </form>
  );
}

async function loadTeam(today: string): Promise<Team> {
  const players = (must(await sb().from('players').select('id, local_id, first_name, last_name, username, arm_permission, focus, trainer_program, trainer_note, game_plan, staff, active').eq('active', true).order('first_name')) as RemotePlayer[])
    .map((p) => ({ ...p, focus: p.focus ?? [], trainer_program: p.trainer_program ?? [], trainer_note: p.trainer_note ?? '' }));
  const ids = players.map((p) => p.id);
  const from = shift(today, -42);
  const [checkins, throws, care, pens, drills, drillLogs] = await Promise.all([
    ids.length ? must(await sb().from('player_checkins').select('*').in('player_id', ids).gte('day', from).order('created_at')) as RemoteCheckin[] : [],
    api().throws(ids, from),
    api().armCare(ids, from),
    ids.length ? must(await sb().from('player_bullpens').select('player_id, day, summary').in('player_id', ids).gte('day', from).order('day', { ascending: false })) as Team['pens'] : [],
    api().drills(ids),
    api().drillLogs(ids),
  ]);
  return { players, checkins, throws, care, pens, drills, drillLogs };
}

/** Plain rules, no score: what a coach should look at first. */
export function flagsFor(p: RemotePlayer, t: Pick<Team, 'checkins'>, today: string): Array<{ kind: 'stop' | 'watch'; text: string }> {
  const out: Array<{ kind: 'stop' | 'watch'; text: string }> = [];
  const mine = t.checkins.filter((c) => c.player_id === p.id);
  const recent = mine.filter((c) => c.day >= shift(today, -2));
  if (recent.some((c) => c.flag === 'pain')) out.push({ kind: 'stop', text: 'Pain reported' });
  else if (recent.some((c) => c.flag === 'restriction')) out.push({ kind: 'stop', text: 'Restriction' });
  const nums = mine.filter((c) => typeof c.arm_scale === 'number');
  const latest = nums.at(-1);
  if (latest && latest.day >= shift(today, -2)) {
    const earlier = nums.filter((c) => c.day < latest.day).map((c) => c.arm_scale as number).sort((a, b) => a - b);
    if (earlier.length >= 3) {
      const m = Math.floor(earlier.length / 2);
      const usual = earlier.length % 2 ? earlier[m] : (earlier[m - 1] + earlier[m]) / 2;
      if ((latest.arm_scale as number) >= usual + 2) out.push({ kind: 'watch', text: `Arm ${latest.arm_scale}, usual ${usual}` });
    }
  }
  if (p.arm_permission && !mine.some((c) => c.day >= shift(today, -2))) out.push({ kind: 'watch', text: 'No check-in in 3 days' });
  if (p.trainer_program.length) out.push({ kind: 'watch', text: 'Trainer\u2019s program' });
  return out;
}

function CoachHome({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const today = boiseDay();
  const [team, setTeam] = useState<Team | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<'team' | 'staff'>('team');
  useTopOn(tab, open);
  const load = useCallback(async () => {
    try { setTeam(await loadTeam(today)); setError(''); } catch (e) { setError((e as Error).message); }
  }, [today]);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 30000); return () => clearInterval(t); }, [load]);

  const player = team?.players.find((p) => p.id === open) ?? null;
  return (
    <>
      <header className="page-head">
        <h1>{player ? `${player.first_name} ${player.last_name}` : 'Pitchers'}</h1>
        {player ? <button className="btn ghost" onClick={() => setOpen(null)}>All pitchers</button> : <button className="btn ghost" onClick={onSignOut}>Sign out</button>}
      </header>
      {error && <p className="error">{error}</p>}
      {!team && !error && <p className="hint">Loading&hellip;</p>}
      {team && !player && tab === 'team' && <TeamTable team={team} today={today} onOpen={setOpen} />}
      {team && player && <PlayerDetail p={player} team={team} today={today} onChange={load} />}
      {!player && tab === 'staff' && <Staff me={me} />}
      {!player && (
        <nav className="tabs" aria-label="Sections">
          <a href="#team" className={tab === 'team' ? 'on' : ''} onClick={(e) => { e.preventDefault(); setTab('team'); }}>Pitchers</a>
          <a href="#staff" className={tab === 'staff' ? 'on' : ''} onClick={(e) => { e.preventDefault(); setTab('staff'); }}>Coaches</a>
        </nav>
      )}
    </>
  );
}

function TeamTable({ team, today, onOpen }: { team: Team; today: string; onOpen: (id: string) => void }) {
  const rows = useMemo(() => team.players.filter((p) => !p.staff).map((p) => {
    const flags = flagsFor(p, team, today);
    const last = team.checkins.filter((c) => c.player_id === p.id).at(-1);
    const t = team.throws.filter((x) => x.player_id === p.id);
    const care = team.care.filter((c) => c.player_id === p.id && c.day >= shift(today, -6) && c.done !== 'none');
    const pen = team.pens.find((x) => x.player_id === p.id);
    const drills = team.drills.filter((d) => d.player_id === p.id && d.active);
    const order = flags.some((f) => f.kind === 'stop') ? 0 : flags.length ? 1 : 2;
    return { p, flags, last, throwDays: throwingDays(t, today), care: care.length, pen, drills: drills.length, order };
  }).sort((a, b) => a.order - b.order || a.p.first_name.localeCompare(b.p.first_name)), [team, today]);

  const coaches = team.players.filter((p) => p.staff);
  const coachList = coaches.length > 0 && (
    <section className="panel">
      <h2>Coaches</h2>
      <p className="hint">Coach profiles, kept out of the pitcher list.</p>
      <ul className="log-list">{coaches.map((p) => <li key={p.id}><a href={`#p-${p.id}`} onClick={(e) => { e.preventDefault(); onOpen(p.id); }}>{p.first_name} {p.last_name}</a></li>)}</ul>
    </section>
  );
  if (!rows.length) return <>{coachList}<p className="hint">No pitchers have logins yet. The pitching coach gives them out from each pitcher&rsquo;s page on his phone.</p></>;
  return (
    <>
      <p className="hint">Last 7 days. Tap a pitcher for everything he logged.</p>
      <table className="staff-table">
        <thead><tr><th>Pitcher</th><th>Arm soreness</th><th>Throwing days</th><th>Arm care days</th><th>Last bullpen</th><th>Drills</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.p.id} className="go" onClick={() => onOpen(r.p.id)}>
              <td><a href={`#p-${r.p.id}`} onClick={(e) => { e.preventDefault(); onOpen(r.p.id); }}><strong>{r.p.first_name} {r.p.last_name}</strong></a><div>{r.flags.map((f) => <span key={f.text} className={`flag ${f.kind}`}>{f.text}</span>)}</div></td>
              <td>{!r.p.arm_permission ? <span className="hint">Locked</span> : r.last ? <>{r.last.flag ? (r.last.flag === 'pain' ? 'Pain' : 'Restriction') : r.last.arm_scale} <span className="hint">{r.last.day.slice(5)}</span></> : <span className="hint">None</span>}</td>
              <td>{r.throwDays} of 7</td>
              <td>{r.care} of 7</td>
              <td>{r.pen ? <>{r.pen.summary.thrown} <span className="hint">{r.pen.day.slice(5)}</span></> : <span className="hint">None</span>}</td>
              <td>{r.drills}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {coachList}
    </>
  );
}

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}% (${n} of ${d})` : '\u2014');

function PlayerDetail({ p, team, today, onChange }: { p: RemotePlayer; team: Team; today: string; onChange: () => Promise<void> }) {
  const checkins = team.checkins.filter((c) => c.player_id === p.id).slice().reverse();
  const throws = team.throws.filter((t) => t.player_id === p.id);
  const care = team.care.filter((c) => c.player_id === p.id);
  const pens = team.pens.filter((x) => x.player_id === p.id).slice(0, 6);
  const drills = team.drills.filter((d) => d.player_id === p.id);
  const gp = p.game_plan;
  const flags = flagsFor(p, team, today);
  return (
    <>
      {flags.length > 0 && <p>{flags.map((f) => <span key={f.text} className={`flag ${f.kind}`}>{f.text}</span>)}</p>}
      {p.focus.length > 0 && <p><strong>Focus:</strong> {p.focus.join('; ')}</p>}
      {p.trainer_program.length > 0 && <div className="panel trainer"><h2>Athletic trainer&rsquo;s program</h2>{p.trainer_note && <p>{p.trainer_note}</p>}<ol>{p.trainer_program.map((x, i) => <li key={i}>{x}</li>)}</ol></div>}

      {gp && (
        <section className="panel">
          <h2>Next step</h2>
          <p>Built to <strong>{gp.built}</strong> of {gp.target} pitches. {gp.state === 'stopped' ? 'Stopped until the athletic trainer clears him.' : gp.state === 'holding' ? 'Holding: next outing repeats the last.' : gp.state === 'catch-play' ? 'Catch play first.' : gp.state === 'full' ? 'Built to full game length.' : 'Building.'}</p>
          {gp.next && <p>Next outing: {gp.next.pitches} pitches, {gp.next.date} at the earliest.</p>}
          <p className="hint">Worked out on the pitching coach&rsquo;s phone from charted bullpens, his throwing log and check-ins, as of {gp.made}.</p>
        </section>
      )}

      <section className="panel">
        <h2>Arm check-ins</h2>
        {!p.arm_permission ? <p className="hint">Locked until the pitching coach records parent permission.</p>
          : checkins.length === 0 ? <p className="hint">None in the last 6 weeks.</p> : (
            <table className="staff-table"><thead><tr><th>Day</th><th>Soreness (0 none, 10 worst)</th><th>Where</th></tr></thead><tbody>
              {checkins.slice(0, 21).map((c) => <tr key={c.id}><td>{c.day}</td><td>{c.flag === 'pain' ? <span className="flag stop">Pain</span> : c.flag === 'restriction' ? <span className="flag stop">Restriction</span> : c.arm_scale}</td><td>{c.areas.join(', ')}</td></tr>)}
            </tbody></table>
          )}
      </section>

      <section className="panel">
        <h2>Throwing log</h2>
        <p className="hint">{throwingDays(throws, today)} throwing days in the last 7, {throwingDays(throws, today, 28)} in the last 28. Logged by him.</p>
        {throws.length === 0 ? <p className="hint">Nothing logged yet.</p> : (
          <table className="staff-table"><thead><tr><th>Day</th><th>What</th><th>Throws</th><th>Minutes</th><th>Effort</th></tr></thead><tbody>
            {throws.slice(0, 30).map((t) => <tr key={t.id}><td>{t.day}</td><td>{throwLabel(t.kind)}</td><td>{t.throws ?? ''}</td><td>{t.minutes ?? ''}</td><td>{t.effort ? `${t.effort}%` : ''}</td></tr>)}
          </tbody></table>
        )}
      </section>

      <section className="panel">
        <h2>Arm care</h2>
        <p className="hint">{care.filter((c) => c.day >= shift(today, -6) && c.done === 'all').length} days all done and {care.filter((c) => c.day >= shift(today, -6) && c.done === 'some').length} days some, in the last 7. Logged by him.</p>
        {care.length > 0 && <p>{care.slice(0, 14).map((c) => <span key={c.day} className={`flag ${c.done === 'all' ? '' : 'watch'}`}>{c.day.slice(5)} {c.done === 'all' ? 'all' : c.done === 'some' ? 'some' : 'none'}</span>)}</p>}
      </section>

      <section className="panel">
        <h2>Bullpens</h2>
        {pens.length === 0 ? <p className="hint">None charted in the last 6 weeks.</p> : (
          <table className="staff-table"><thead><tr><th>Day</th><th>Pitches</th><th>On target</th><th>In zone</th><th>Top mph</th></tr></thead><tbody>
            {pens.map((x) => <tr key={x.day}><td>{x.day}</td><td>{x.summary.thrown}</td><td>{pct(x.summary.targets, x.summary.scored)}</td><td>{pct(x.summary.zone, x.summary.scored)}</td><td>{x.summary.highMph ?? ''}</td></tr>)}
          </tbody></table>
        )}
      </section>

      <section>
        <h2>Drills</h2>
        {drills.filter((d) => d.active).map((d) => (
          <DrillCard key={d.id} d={d} all={team.drillLogs}>
            <p className="hint">{drillProgress(d, team.drillLogs).entries} entries. </p>
            <button className="btn ghost small" onClick={async () => { await api().setDrillActive(d.id, false); await onChange(); }}>Take off his list</button>
          </DrillCard>
        ))}
        <AddDrill playerId={p.id} onDone={onChange} />
        {drills.some((d) => !d.active) && <p className="hint">Off his list: {drills.filter((d) => !d.active).map((d) => d.name).join(', ')}</p>}
      </section>
    </>
  );
}

function AddDrill({ playerId, onDone }: { playerId: string; onDone: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [how, setHow] = useState('');
  const [measure, setMeasure] = useState('');
  const [unit, setUnit] = useState('');
  const [higher, setHigher] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form className="panel stack" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      setError('');
      try {
        await api().addDrill({ player_id: playerId, name: name.trim(), how: how.trim(), measure: measure.trim(), unit: unit.trim(), higher_better: higher });
        setName(''); setHow(''); setMeasure(''); setUnit(''); setHigher(true);
        await onDone();
      } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
    }}>
      <h3>Add a drill for him</h3>
      <label>From the drill list
        <select value="" aria-label="Pick from the drill list" onChange={(e) => {
          const d = DRILL_PRESETS.find((x) => x.id === e.target.value);
          if (!d) return;
          setName(d.name); setHow(presetHow(d)); setMeasure(''); setUnit(''); setHigher(true);
        }}>
          <option value="">Pick a drill, or type your own below</option>
          {(['Every plan', 'Delivery drills', 'Power', 'Mobility'] as const).map((g) => (
            <optgroup key={g} label={g}>
              {DRILL_PRESETS.filter((d) => d.group === g).map((d) => <option key={d.id} value={d.id}>{d.name}{d.optional ? ' (optional)' : ''}{d.throws ? ' · throws' : ''}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <p className="hint">{DAILY_GUIDE} Cue to check on video, not a drill: {DRILL_CUES.map((c) => c.name.toLowerCase()).join(', ')}.</p>
      <label>Drill<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} /></label>
      <label>How to do it<textarea value={how} onChange={(e) => setHow(e.target.value)} maxLength={600} rows={3} /></label>
      <div className="row2">
        <label>What he records (leave blank for done or not)<input value={measure} onChange={(e) => setMeasure(e.target.value)} maxLength={80} /></label>
        <label>Unit<input value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={20} /></label>
      </div>
      {measure.trim() && (
        <div className="chips">
          <button type="button" className={`chip ${higher ? 'on' : ''}`} aria-pressed={higher} onClick={() => setHigher(true)}>Higher is better</button>
          <button type="button" className={`chip ${!higher ? 'on' : ''}`} aria-pressed={!higher} onClick={() => setHigher(false)}>Lower is better</button>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary" disabled={busy}>Add drill</button>
    </form>
  );
}

interface CoachRow { user_id: string; name: string; username: string | null; is_owner: boolean }
function Staff({ me }: { me: Me }) {
  const [rows, setRows] = useState<CoachRow[]>([]);
  const [name, setName] = useState('');
  const [shown, setShown] = useState<{ username: string; password: string; name?: string } | null>(null);
  const [arm, setArm] = useState<string | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setRows(must(await sb().from('coaches').select('user_id, name, username, is_owner').order('created_at')) as CoachRow[]);
  }, []);
  useEffect(() => { load().catch((e) => setError((e as Error).message)); }, [load]);
  async function act(body: Record<string, unknown>, after?: (out: Record<string, string>) => void) {
    setError('');
    try { const out = await callAccounts(sb(), body) as unknown as Record<string, string>; after?.(out); await load(); } catch (e) { setError((e as Error).message); }
  }
  return (
    <section>
      <h2>Coaches</h2>
      <ul className="log-list">
        {rows.map((c) => (
          <li key={c.user_id}>
            <span><strong>{c.is_owner ? 'Pitching coach' : c.name}</strong> <span className="hint">{c.username}</span></span>
            {me.is_owner && !c.is_owner && (
              <span>
                <button className="btn ghost small" onClick={() => act({ action: 'reset_coach_password', user_id: c.user_id }, (o) => setShown({ username: o.username, password: o.password, name: c.name }))}>New password</button>
                {arm === c.user_id
                  ? <button className="btn danger small" onClick={() => { setArm(null); void act({ action: 'remove_coach', user_id: c.user_id }); }}>Tap again to remove</button>
                  : <button className="btn ghost small" onClick={() => setArm(c.user_id)}>Remove</button>}
              </span>
            )}
          </li>
        ))}
      </ul>
      {shown && (
        <div className="panel">
          <p>Login for <strong>{shown.name}</strong>. It shows only now, so send it to them.</p>
          <p>Username: <strong>{shown.username}</strong><br />Password: <strong>{shown.password}</strong></p>
          <button className="btn" onClick={() => void navigator.clipboard?.writeText(`Pitching Lab coach login\n${location.href.split('#')[0]}\nUsername: ${shown.username}\nPassword: ${shown.password}`)}>Copy</button>
          <button className="btn ghost" onClick={() => setShown(null)}>Done</button>
        </div>
      )}
      {me.is_owner ? (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); const n = name.trim(); void act({ action: 'add_coach', name: n }, (o) => { setShown({ username: o.username, password: o.password, name: n }); setName(''); }); }}>
          <label>Coach&rsquo;s name<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} /></label>
          <button className="btn primary">Give a coach login</button>
        </form>
      ) : <p className="hint">The pitching coach adds and removes coach logins.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
