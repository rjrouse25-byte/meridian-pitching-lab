// Creates player and coach logins (username + password, no email needed) and resets passwords.
// Only a signed-in coach can call it. Runs with the service key, which never leaves the server.
import { createClient } from 'npm:@supabase/supabase-js@2';

const DOMAIN = 'accounts.meridian-pitching-lab.app';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// No look-alike characters (0/O, 1/l/I), so a kid can type it from a text message.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
function password(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const s = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}
function slug(s: string): string {
  return s.normalize('NFD').replace(/[^A-Za-z]/g, '').toLowerCase();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  const { data: who } = await admin.auth.getUser(token);
  if (!who.user) return json({ error: 'Sign in first.' }, 401);
  const { data: coach } = await admin.from('coaches').select('user_id').eq('user_id', who.user.id).maybeSingle();
  if (!coach) return json({ error: 'Only coaches can manage logins.' }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: 'Bad request.' }, 400); }
  const action = body.action;

  async function newLogin(base: string) {
    for (let n = 0; n < 50; n++) {
      const username = n === 0 ? base : `${base}${n + 1}`;
      const pw = password();
      const { data, error } = await admin.auth.admin.createUser({ email: `${username}@${DOMAIN}`, password: pw, email_confirm: true });
      if (!error && data.user) return { username, password: pw, userId: data.user.id };
      if (!/already|registered|exists/i.test(error?.message ?? '')) throw new Error(error?.message ?? 'Could not create login.');
    }
    throw new Error('Could not find a free username.');
  }

  try {
    if (action === 'create_player') {
      const first = String(body.first_name ?? '').trim();
      const last = String(body.last_name ?? '').trim();
      const grade = body.grade == null || body.grade === '' ? null : Number(body.grade);
      if (!first || !last) return json({ error: 'First and last name are required.' }, 400);
      if (grade !== null && !(grade >= 9 && grade <= 12)) return json({ error: 'Grade must be 9 to 12.' }, 400);
      const permission = String(body.permission_date ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(permission)) return json({ error: 'Record permission before giving a login.' }, 400);
      const base = (slug(first) + slug(last).slice(0, 1)) || 'player';
      const login = await newLogin(base);
      const { data, error } = await admin.from('players').insert({ user_id: login.userId, first_name: first, last_name: last, grade, username: login.username, permission_date: permission }).select('id').single();
      if (error) { await admin.auth.admin.deleteUser(login.userId); throw error; }
      return json({ player_id: data.id, username: login.username, password: login.password });
    }
    if (action === 'create_coach') {
      const name = String(body.name ?? '').trim();
      if (!name) return json({ error: 'Name is required.' }, 400);
      const login = await newLogin('coach' + slug(name));
      const { error } = await admin.from('coaches').insert({ user_id: login.userId, name });
      if (error) { await admin.auth.admin.deleteUser(login.userId); throw error; }
      return json({ username: login.username, password: login.password });
    }
    if (action === 'reset_password') {
      const { data: p } = await admin.from('players').select('user_id, username').eq('id', String(body.player_id ?? '')).maybeSingle();
      if (!p?.user_id) return json({ error: 'Player not found.' }, 404);
      const pw = password();
      const { error } = await admin.auth.admin.updateUserById(p.user_id, { password: pw });
      if (error) throw error;
      return json({ username: p.username, password: pw });
    }
    return json({ error: 'Unknown action.' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
