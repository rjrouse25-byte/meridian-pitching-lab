// Logins for the player app. Usernames and passwords, no email. Runs with the service key, which never leaves the server.
// bootstrap_coach: the pitching coach's phone proves it holds the team key and gets the one head-coach login.
// create_player / reset_password: any signed-in coach of that team.
// add_coach / reset_coach_password / remove_coach / delete_player: only the owner coach (the pitching coach).
import { createClient } from 'npm:@supabase/supabase-js@2';

const DOMAIN = 'accounts.meridian-pitching-lab.app';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// No look-alike characters, so a kid can type it from a text.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
function randomText(n: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}
const kidPassword = () => { const s = randomText(8); return `${s.slice(0, 4)}-${s.slice(4)}`; };
const slug = (s: string) => s.normalize('NFD').replace(/[^A-Za-z]/g, '').toLowerCase();
async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: 'Bad request.' }, 400); }

  async function newLogin(base: string, password: string) {
    for (let n = 0; n < 50; n++) {
      const username = n === 0 ? base : `${base}${n + 1}`;
      const { data, error } = await admin.auth.admin.createUser({ email: `${username}@${DOMAIN}`, password, email_confirm: true });
      if (!error && data.user) return { username, userId: data.user.id };
      if (!/already|registered|exists/i.test(error?.message ?? '')) throw new Error(error?.message ?? 'Could not create login.');
    }
    throw new Error('Could not find a free username.');
  }

  try {
    if (body.action === 'bootstrap_coach') {
      const key = String(body.team_key ?? '');
      if (!/^[0-9a-f]{48}$/.test(key)) return json({ error: 'Turn on helper sync first.' }, 400);
      const { data: team } = await admin.from('teams').select('id').eq('key_hash', await sha256(key)).maybeSingle();
      if (!team) return json({ error: 'Unknown team.' }, 403);
      const { data: existing } = await admin.from('coaches').select('user_id').eq('team_id', team.id).limit(1);
      if (existing?.length) return json({ error: 'This team already has a pitching coach login. Sign in with it.' }, 409);
      const password = randomText(24);
      const login = await newLogin('coach', password);
      const { error } = await admin.from('coaches').insert({ user_id: login.userId, team_id: team.id, is_owner: true, username: login.username });
      if (error) { await admin.auth.admin.deleteUser(login.userId); throw error; }
      return json({ username: login.username, password });
    }

    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
    const { data: who } = await admin.auth.getUser(token);
    if (!who?.user) return json({ error: 'Sign in first.' }, 401);
    const { data: coach } = await admin.from('coaches').select('team_id, is_owner').eq('user_id', who.user.id).maybeSingle();
    if (!coach) return json({ error: 'Only a coach can manage logins.' }, 403);
    const ownerOnly = () => json({ error: 'Only the pitching coach can do that.' }, 403);

    if (body.action === 'add_coach') {
      if (!coach.is_owner) return ownerOnly();
      const name = String(body.name ?? '').trim().slice(0, 40);
      if (!name) return json({ error: 'Name is required.' }, 400);
      const password = kidPassword() + '-' + randomText(4);
      const login = await newLogin('coach' + (slug(name.split(/\s+/)[0] ?? '') || 'staff'), password);
      const { error } = await admin.from('coaches').insert({ user_id: login.userId, team_id: coach.team_id, name, username: login.username, is_owner: false });
      if (error) { await admin.auth.admin.deleteUser(login.userId); throw error; }
      return json({ user_id: login.userId, username: login.username, password, name });
    }

    if (body.action === 'reset_coach_password' || body.action === 'remove_coach') {
      if (!coach.is_owner) return ownerOnly();
      const { data: c } = await admin.from('coaches').select('user_id, username, is_owner').eq('user_id', String(body.user_id ?? '')).eq('team_id', coach.team_id).maybeSingle();
      if (!c) return json({ error: 'Coach not found.' }, 404);
      if (c.is_owner) return json({ error: 'The pitching coach login stays.' }, 400);
      if (body.action === 'remove_coach') {
        await admin.auth.admin.deleteUser(c.user_id);
        return json({ ok: true });
      }
      const password = kidPassword() + '-' + randomText(4);
      const { error } = await admin.auth.admin.updateUserById(c.user_id, { password });
      if (error) throw error;
      return json({ username: c.username, password });
    }

    if (body.action === 'create_player') {
      const first = String(body.first_name ?? '').trim();
      const last = String(body.last_name ?? '').trim();
      const localId = String(body.local_id ?? '').trim();
      if (!first || !last || !localId) return json({ error: 'First name, last name and player are required.' }, 400);
      const { data: dup } = await admin.from('players').select('id').eq('team_id', coach.team_id).eq('local_id', localId).maybeSingle();
      if (dup) return json({ error: 'He already has a login. Use New password.' }, 409);
      const password = kidPassword();
      const login = await newLogin((slug(first) + slug(last).slice(0, 1)) || 'player', password);
      const { data, error } = await admin.from('players')
        .insert({ team_id: coach.team_id, user_id: login.userId, local_id: localId, first_name: first, last_name: last, username: login.username })
        .select('id').single();
      if (error) { await admin.auth.admin.deleteUser(login.userId); throw error; }
      return json({ player_id: data.id, username: login.username, password });
    }

    if (body.action === 'reset_password') {
      const { data: p } = await admin.from('players').select('user_id, username').eq('id', String(body.player_id ?? '')).eq('team_id', coach.team_id).maybeSingle();
      if (!p?.user_id) return json({ error: 'Player not found.' }, 404);
      const password = kidPassword();
      const { error } = await admin.auth.admin.updateUserById(p.user_id, { password });
      if (error) throw error;
      return json({ username: p.username, password });
    }

    if (body.action === 'delete_player') {
      if (!coach.is_owner) return ownerOnly();
      const { data: p } = await admin.from('players').select('id, user_id').eq('id', String(body.player_id ?? '')).eq('team_id', coach.team_id).maybeSingle();
      if (!p) return json({ error: 'Player not found.' }, 404);
      await admin.from('players').delete().eq('id', p.id);
      if (p.user_id) await admin.auth.admin.deleteUser(p.user_id);
      return json({ ok: true });
    }

    return json({ error: 'Unknown action.' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
