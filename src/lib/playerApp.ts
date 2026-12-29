// Player app server: player logins, their own arm check-ins, focus points and bullpen summaries.
// Same Supabase project as helper sync. Row-level security decides who sees what:
// the pitching coach sees his team; a player sees only himself.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { LabDB } from '../db';
import type { Athlete, PitchRecord, PitchSession, TestDay } from '../types';
import { boiseDate, pool, saveCheckIn } from './bullpen';
import { best } from './testDay';
import { SYNC_PUBLIC_KEY, SYNC_URL, ensureTeamKey } from './sync';
import { gamePlanFor, type GamePlan } from './gamePlan';
import { throwLabel, type ThrowLog } from './logs';

export const LOGIN_DOMAIN = 'accounts.meridian-pitching-lab.app';

export interface RemotePlayer {
  id: string;
  local_id: string;
  first_name: string;
  last_name: string;
  username: string;
  arm_permission: boolean;
  focus: string[];
  trainer_program: string[];
  trainer_note: string;
  game_plan?: GamePlan | null;
  /** A coach's own profile: listed under Coaches in the coach view, not with the pitchers. */
  staff?: boolean;
  active: boolean;
}
export interface RemoteCheckin { id: string; player_id: string; day: string; arm_scale: number | null; areas: string[]; flag: '' | 'pain' | 'restriction'; created_at: string }
export interface Login { username: string; password: string; player_id?: string }

/** What a player sees about one bullpen. Counts with their denominators, never a score. */
export interface BullpenSummary {
  date: string;
  /** The card is still open: numbers can still change. */
  live: boolean;
  thrown: number;
  scored: number;
  targets: number;
  zone: number;
  reads: number;
  meanMph: number | null;
  highMph: number | null;
  effort: string;
  types: Array<{ type: string; thrown: number; scored: number; targets: number; zone: number; reads: number; highMph: number | null }>;
  motions: Array<{ motion: string; thrown: number; scored: number; targets: number; zone: number }>;
}

export function usernameToEmail(name: string): string {
  return `${name.trim().toLowerCase()}@${LOGIN_DOMAIN}`;
}

// Separate sign-in storage for the coach app and the player app, so one phone can hold both.
const clients = new Map<string, SupabaseClient>();
export function client(kind: 'coach' | 'player' | 'staff'): SupabaseClient {
  let c = clients.get(kind);
  if (!c) {
    c = createClient(SYNC_URL, SYNC_PUBLIC_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: `mpl-${kind}` } });
    clients.set(kind, c);
  }
  return c;
}
export function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export async function callAccounts(sb: SupabaseClient | null, body: Record<string, unknown>): Promise<Login> {
  const headers: Record<string, string> = { apikey: SYNC_PUBLIC_KEY, 'Content-Type': 'application/json' };
  if (sb) {
    const { data } = await sb.auth.getSession();
    if (data.session) headers.Authorization = `Bearer ${data.session.access_token}`;
  }
  const res = await fetch(`${SYNC_URL}/functions/v1/accounts`, { method: 'POST', headers, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error ?? `Server error (${res.status})`);
  return out as Login;
}

// ---------------------------------------------------------------------------
// Pitching coach's phone

const COACH_LOGIN = 'playerApp.coachLogin';

export function playerAppOn(): boolean {
  return !!localStorage.getItem(COACH_LOGIN);
}
export function coachLogin(): Login | null {
  try { return JSON.parse(localStorage.getItem(COACH_LOGIN) ?? 'null'); } catch { return null; }
}

/** Signs the coach's phone in, creating the one pitching-coach login the first time. */
export async function ensureCoach(): Promise<SupabaseClient> {
  const sb = client('coach');
  const { data } = await sb.auth.getSession();
  if (data.session) return sb;
  let login = coachLogin();
  if (!login) {
    login = await callAccounts(null, { action: 'bootstrap_coach', team_key: await ensureTeamKey() });
    localStorage.setItem(COACH_LOGIN, JSON.stringify(login));
    window.dispatchEvent(new Event('player-app-on'));
  }
  const { error } = await sb.auth.signInWithPassword({ email: usernameToEmail(login.username), password: login.password });
  if (error) throw new Error(error.message);
  return sb;
}

/** On a second phone: sign in with the coach login shown in Settings on the first. */
export async function coachSignIn(username: string, password: string): Promise<void> {
  const sb = client('coach');
  const { error } = await sb.auth.signInWithPassword({ email: usernameToEmail(username), password });
  if (error) throw new Error('That username and password don\u2019t match.');
  localStorage.setItem(COACH_LOGIN, JSON.stringify({ username: username.trim().toLowerCase(), password }));
  window.dispatchEvent(new Event('player-app-on'));
}

export async function listPlayers(): Promise<RemotePlayer[]> {
  const sb = await ensureCoach();
  return must(await sb.from('players').select('id, local_id, first_name, last_name, username, arm_permission, focus, trainer_program, trainer_note, active')) as RemotePlayer[];
}

export async function giveLogin(a: Pick<Athlete, 'id' | 'firstName' | 'preferredName' | 'lastName'>): Promise<Login> {
  const sb = await ensureCoach();
  return callAccounts(sb, { action: 'create_player', local_id: a.id, first_name: (a.preferredName || a.firstName).trim(), last_name: a.lastName.trim() });
}
export async function newPassword(playerId: string): Promise<Login> {
  return callAccounts(await ensureCoach(), { action: 'reset_password', player_id: playerId });
}
export async function removeLogin(playerId: string): Promise<void> {
  await callAccounts(await ensureCoach(), { action: 'delete_player', player_id: playerId });
}
export async function setArmPermission(playerId: string, on: boolean): Promise<void> {
  const sb = await ensureCoach();
  must(await sb.from('players').update({ arm_permission: on }).eq('id', playerId));
}

/** The athletic trainer's exercises for him, one per line. An empty list puts him back on the regular plan. */
export async function setTrainerProgram(playerId: string, lines: string[], note: string): Promise<void> {
  const sb = await ensureCoach();
  const program = lines.map((l) => l.trim()).filter(Boolean).slice(0, 20);
  must(await sb.from('players').update({ trainer_program: program, trainer_note: program.length ? note.trim() : '' }).eq('id', playerId));
}

export function playerLink(base = window.location.href): string {
  return new URL('./plan.html', base.split('#')[0]).href;
}

export function loginMessage(name: string, login: Login, base?: string): string {
  return `${name}, here's your Pitching Lab app.\n${playerLink(base)}\nUsername: ${login.username}\nPassword: ${login.password}\nOn iPhone, tap Share, then Add to Home Screen.`;
}

/** One pitcher's day: every card that day pooled, built from the coach's own records. */
export function summarizeDay(cards: PitchSession[], rows: PitchRecord[]): BullpenSummary {
  const s = cards[0];
  const all = pool(cards.map((c) => rows.filter((r) => r.sessionId === c.id)).filter((x) => x.length));
  const groupBy = (key: (r: PitchRecord) => string) => {
    const m = new Map<string, PitchRecord[]>();
    for (const r of rows) { const k = key(r); if (k) m.set(k, [...(m.get(k) ?? []), r]); }
    return [...m.entries()].map(([k, v]) => [k, pool(cards.map((c) => v.filter((r) => r.sessionId === c.id)).filter((x) => x.length))] as const);
  };
  return {
    date: s.date,
    live: cards.some((c) => c.status !== 'finished'),
    thrown: all.thrown, scored: all.scored, targets: all.targets, zone: all.zone,
    reads: all.reads, meanMph: all.meanMph === null ? null : Math.round(all.meanMph * 10) / 10, highMph: all.highMph,
    effort: [...new Set(cards.map((c) => c.setup.effort).filter(Boolean))].join(', '),
    types: groupBy((r) => r.pitchType).map(([type, x]) => ({ type, thrown: x.thrown, scored: x.scored, targets: x.targets, zone: x.zone, reads: x.reads, highMph: x.highMph })),
    motions: groupBy((r) => r.start ?? '').map(([motion, x]) => ({ motion, thrown: x.thrown, scored: x.scored, targets: x.targets, zone: x.zone })),
  };
}

const SENT = 'playerApp.sent';
function sentMap(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(SENT) ?? '{}'); } catch { return {}; }
}

function shiftDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export interface SyncResult { checkins: number; bullpens: number; focus: number; plans: number; throws: number; tests: number }

/** What a player sees from one test day: his best results and the ball weight. Never his height or body weight. */
export interface TestSummary { day: string; ballLb: number | null; jumpIn: number | null; mbThrowSide: number | null; mbGloveSide: number | null; strideMph: number | null }

export function testSummary(t: TestDay): TestSummary {
  return { day: t.date, ballLb: t.ballLb, jumpIn: best(t.jumpIn), mbThrowSide: best(t.mbThrowSide), mbGloveSide: best(t.mbGloveSide), strideMph: best(t.strideMph) };
}

/**
 * One round trip: brings players' new check-ins onto this phone (they then show in Practice like any check-in),
 * sends finished bullpens and changed focus points to the players who have logins. Safe to run again and again.
 */
export async function syncPlayers(db: LabDB): Promise<SyncResult> {
  const sb = await ensureCoach();
  const players = (must(await sb.from('players').select('id, local_id, focus, active, staff')) as Array<Pick<RemotePlayer, 'id' | 'local_id' | 'focus' | 'active' | 'staff'>>);
  const byId = new Map(players.map((p) => [p.id, p]));
  const byLocal = new Map(players.map((p) => [p.local_id, p]));
  const today = boiseDate();
  const out: SyncResult = { checkins: 0, bullpens: 0, focus: 0, plans: 0, throws: 0, tests: 0 };

  // Players' check-ins from the last three days.
  const rows = must(await sb.from('player_checkins').select('*').gte('day', shiftDays(today, -3)).order('created_at')) as RemoteCheckin[];
  for (const r of rows) {
    const p = byId.get(r.player_id);
    if (!p) continue;
    const seen = await db.checkins.where('athleteId').equals(p.local_id).filter((c) => c.remoteId === r.id).count();
    if (seen) continue;
    await saveCheckIn(db, { athleteId: p.local_id, date: r.day, armScale: r.arm_scale, areas: r.areas ?? [], flag: r.flag ?? '', note: 'From his phone', remoteId: r.id });
    out.checkins++;
  }

  // Players' own throwing logs from the last 14 days, so Game readiness counts throwing days at home.
  // A bullpen or game he logs counts as an outing unless that day was charted here (then the chart counts).
  const logged = must(await sb.from('player_throws').select('*').gte('day', shiftDays(today, -14))) as ThrowLog[];
  for (const t of logged) {
    const p = byId.get(t.player_id);
    if (!p) continue;
    const seen = await db.otherThrows.where('athleteId').equals(p.local_id).filter((o) => o.remoteId === t.id).count();
    if (seen) continue;
    const charted = await db.pitches.where('athleteId').equals(p.local_id).filter((x) => x.date === t.day).count();
    const outing = (t.kind === 'bullpen' || t.kind === 'game') && !!t.throws && !charted;
    await db.otherThrows.add({
      athleteId: p.local_id, date: t.day, kind: outing ? 'outing' : t.kind === 'other' ? 'other' : 'catch', count: outing ? t.throws! : (t.throws ?? 0),
      note: `From his phone: ${throwLabel(t.kind)}${t.minutes ? `, ${t.minutes} min` : ''}${t.effort ? `, ${t.effort}%` : ''}`, at: t.created_at, remoteId: t.id,
    });
    out.throws++;
  }
  // A log he removed on his phone comes off here too.
  const live = new Set(logged.map((t) => t.id));
  const gone = await db.otherThrows.where('date').aboveOrEqual(shiftDays(today, -14)).filter((o) => !!o.remoteId && !live.has(o.remoteId)).primaryKeys();
  if (gone.length) { await db.otherThrows.bulkDelete(gone); out.throws += gone.length; }

  // Bullpens from the last 60 days, one summary per pitcher per day pooled across every card (live, helper, paper),
  // open cards included, so a pitcher sees his numbers as soon as he throws.
  const sent = sentMap();
  const sessions = await db.sessions.where('date').aboveOrEqual(shiftDays(today, -60)).filter((s) => byLocal.has(s.athleteId)).toArray();
  const days = new Map<string, PitchSession[]>();
  for (const s of sessions) days.set(`${s.athleteId}|${s.date}`, [...(days.get(`${s.athleteId}|${s.date}`) ?? []), s]);
  for (const [key, list] of days) {
    const pitches = (await Promise.all(list.map((s) => db.pitches.where('sessionId').equals(s.id).toArray()))).flat();
    if (!pitches.length) continue;
    const summary = summarizeDay(list, pitches);
    const stamp = JSON.stringify(summary);
    if (sent[`d:${key}`] === stamp) continue;
    const p = byLocal.get(list[0].athleteId)!;
    must(await sb.from('player_bullpens').upsert({ id: `${p.id}:${list[0].date}`, player_id: p.id, day: list[0].date, summary, updated_at: new Date().toISOString() }));
    sent[`d:${key}`] = stamp;
    out.bullpens++;
  }

  // Test day bests (no height or body weight). Sent when they change; a test day deleted here comes off his phone.
  const tests = await db.tests.filter((t) => byLocal.has(t.athleteId)).toArray();
  const liveTests = new Set<string>();
  for (const t of tests) {
    const p = byLocal.get(t.athleteId)!;
    const sum = testSummary(t);
    if (sum.jumpIn === null && sum.mbThrowSide === null && sum.mbGloveSide === null && sum.strideMph === null) continue;
    const id = `${p.id}:${t.date}`;
    liveTests.add(id);
    const stamp = JSON.stringify(sum);
    if (sent[`t:${id}`] === stamp) continue;
    must(await sb.from('player_tests').upsert({ id, player_id: p.id, day: t.date, results: sum, updated_at: new Date().toISOString() }));
    sent[`t:${id}`] = stamp;
    out.tests++;
  }
  for (const key of Object.keys(sent).filter((k) => k.startsWith('t:') && !liveTests.has(k.slice(2)))) {
    must(await sb.from('player_tests').delete().eq('id', key.slice(2)));
    delete sent[key];
    out.tests++;
  }

  // Focus points typed on this phone.
  const athletes = await db.athletes.bulkGet([...byLocal.keys()]);
  for (const a of athletes) {
    if (!a) continue;
    const p = byLocal.get(a.id)!;
    if (!!a.staff !== !!p.staff) must(await sb.from('players').update({ staff: !!a.staff }).eq('id', p.id));
    const focus = (a.focus ?? []).map((f) => f.trim()).filter(Boolean).slice(0, 2);
    if (JSON.stringify(focus) === JSON.stringify(p.focus ?? [])) continue;
    must(await sb.from('players').update({ focus }).eq('id', p.id));
    out.focus++;
  }

  // Each pitcher's game readiness plan, after his check-ins above are in. Sent only when it changes.
  const depth = await db.depth.get('main');
  for (const a of athletes) {
    if (!a) continue;
    const p = byLocal.get(a.id)!;
    const plan = await gamePlanFor(db, a, today, depth);
    const stamp = JSON.stringify(plan);
    if (sent[`g:${p.id}`] === stamp) continue;
    must(await sb.from('players').update({ game_plan: plan }).eq('id', p.id));
    sent[`g:${p.id}`] = stamp;
    out.plans++;
  }

  localStorage.setItem(SENT, JSON.stringify(sent));
  localStorage.setItem('playerApp.lastSync', new Date().toISOString());
  return out;
}

// ---------------------------------------------------------------------------
// Player's phone

export interface Me { player: RemotePlayer }

export const player = {
  async me(): Promise<RemotePlayer | null> {
    const sb = client('player');
    const { data } = await sb.auth.getSession();
    if (!data.session) return null;
    const row = must(await sb.from('players').select('id, local_id, first_name, last_name, username, arm_permission, focus, trainer_program, trainer_note, game_plan, active').eq('user_id', data.session.user.id).maybeSingle());
    if (!row) return null;
    const r = row as RemotePlayer;
    return { ...r, focus: r.focus ?? [], trainer_program: r.trainer_program ?? [], trainer_note: r.trainer_note ?? '' };
  },
  async signIn(username: string, password: string): Promise<void> {
    const { error } = await client('player').auth.signInWithPassword({ email: usernameToEmail(username), password });
    if (error) throw new Error(/invalid/i.test(error.message) ? 'That username and password don\u2019t match.' : error.message);
  },
  async signOut(): Promise<void> {
    await client('player').auth.signOut();
  },
  async checkins(playerId: string, since: string): Promise<RemoteCheckin[]> {
    return must(await client('player').from('player_checkins').select('*').eq('player_id', playerId).gte('day', since).order('created_at')) as RemoteCheckin[];
  },
  async checkIn(c: { player_id: string; day: string; arm_scale: number | null; areas: string[]; flag: '' | 'pain' | 'restriction' }): Promise<void> {
    must(await client('player').from('player_checkins').insert(c));
  },
  async bullpens(playerId: string): Promise<BullpenSummary[]> {
    const rows = must(await client('player').from('player_bullpens').select('summary, day').eq('player_id', playerId).order('day', { ascending: false }).limit(40)) as Array<{ summary: BullpenSummary }>;
    return rows.map((r) => r.summary);
  },
  async tests(playerId: string): Promise<TestSummary[]> {
    const rows = must(await client('player').from('player_tests').select('results, day').eq('player_id', playerId).order('day')) as Array<{ results: TestSummary }>;
    return rows.map((r) => r.results);
  },
};
