// The shared server (Supabase) for player logins and arm check-ins. Everything else stays on the coach's phone.
// The URL and public key are safe to ship in the page: row-level security on the server decides who sees what.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { DayKind, Feel } from '../plan/plans';

export const CLOUD_URL = '';
export const CLOUD_KEY = '';
/** Player and extra-coach logins are usernames; the server stores them under this made-up address. No email is ever sent to it. */
export const LOGIN_DOMAIN = 'accounts.meridian-pitching-lab.app';

export type Location = 'shoulder' | 'elbow' | 'elsewhere' | 'not_sure';
export interface CloudPlayer { id: string; user_id: string | null; first_name: string; last_name: string; grade: number | null; username: string; permission_date: string; active: boolean }
export interface Checkin { id: string; player_id: string; day: string; feel: Feel; location: Location | null; day_kind: DayKind | null; created_at: string }
export type Me = { kind: 'none' } | { kind: 'coach'; name: string } | { kind: 'player'; player: CloudPlayer } | { kind: 'unknown' };
export interface Login { username: string; password: string; player_id?: string }

let client: SupabaseClient | null = null;
export function cloudReady(): boolean {
  return Boolean(CLOUD_URL && CLOUD_KEY);
}
function sb(): SupabaseClient {
  if (!cloudReady()) throw new Error('The shared server is not set up yet.');
  client ??= createClient(CLOUD_URL, CLOUD_KEY, { auth: { persistSession: true, storageKey: 'mpl-auth' } });
  return client;
}
function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

/** Usernames for players; a full email address for the head coach. */
export function loginEmail(name: string): string {
  const t = name.trim().toLowerCase();
  return t.includes('@') ? t : `${t}@${LOGIN_DOMAIN}`;
}

/** Today's date where the phone is, as YYYY-MM-DD. */
export function localDay(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const cloud = {
  async signIn(name: string, password: string): Promise<void> {
    const { error } = await sb().auth.signInWithPassword({ email: loginEmail(name), password });
    if (error) throw new Error(/invalid/i.test(error.message) ? 'That username and password don\u2019t match.' : error.message);
  },
  async signOut(): Promise<void> {
    await sb().auth.signOut();
  },
  /** Head coach only: makes the first account with a real email address. Returns true if already signed in. */
  async signUpHeadCoach(email: string, password: string): Promise<boolean> {
    const r = await sb().auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: window.location.href.split('#')[0] } });
    if (r.error) throw new Error(r.error.message);
    return Boolean(r.data.session);
  },
  async me(): Promise<Me> {
    const { data } = await sb().auth.getSession();
    const uid = data.session?.user.id;
    if (!uid) return { kind: 'none' };
    const coach = must(await sb().from('coaches').select('name').eq('user_id', uid).maybeSingle());
    if (coach) return { kind: 'coach', name: coach.name };
    const player = must(await sb().from('players').select('*').eq('user_id', uid).maybeSingle());
    if (player) return { kind: 'player', player: player as CloudPlayer };
    return { kind: 'unknown' };
  },
  async claimFirstCoach(name: string): Promise<boolean> {
    return must(await sb().rpc('claim_first_coach', { coach_name: name.trim() })) as boolean;
  },
  async addCheckin(c: { player_id: string; day: string; feel: Feel; location: Location | null; day_kind: DayKind | null }): Promise<void> {
    must(await sb().from('checkins').insert(c));
  },
  async checkinsSince(day: string, playerId?: string): Promise<Checkin[]> {
    let q = sb().from('checkins').select('*').gte('day', day).order('created_at');
    if (playerId) q = q.eq('player_id', playerId);
    return must(await q) as Checkin[];
  },
  async players(): Promise<CloudPlayer[]> {
    return must(await sb().from('players').select('*').order('last_name').order('first_name')) as CloudPlayer[];
  },
  async setPlayerActive(id: string, active: boolean): Promise<void> {
    must(await sb().from('players').update({ active }).eq('id', id));
  },
  async accounts(body: Record<string, unknown>): Promise<Login> {
    const { data, error } = await sb().functions.invoke('accounts', { body });
    if (error) {
      let msg = error.message;
      try { msg = (await (error as { context?: Response }).context?.json())?.error ?? msg; } catch { /* keep the generic message */ }
      throw new Error(msg);
    }
    return data as Login;
  },
};
