// Level Up: sign in with a USERNAME + password (email sign-in goes straight to Supabase Auth).
// Deployed with verify_jwt = false: it is called before the user has a session and
// checks the password itself. It never reveals an email address, and it locks a
// username for 15 minutes after 5 failed attempts.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const ALLOWED_ORIGINS = new Set([
  'https://level-up-journal.onrender.com',
  'http://localhost:5173',
  'https://levelup.local',
]);
const MAX_FAILS = 5;
const WINDOW_MS = 15 * 60 * 1000;

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const admin = createClient(URL_, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

function cors(origin: string | null): Record<string, string> {
  const h: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'apikey, content-type, x-client-info, authorization',
    'Vary': 'Origin',
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

function reply(status: number, body: unknown, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(origin), 'Content-Type': 'application/json' } });
}

const WRONG = { error: 'Wrong username or password' };

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' }, origin);

  let username = '', password = '';
  try {
    const body = await req.json();
    username = String(body.username || '').trim().toLowerCase();
    password = String(body.password || '');
  } catch { return reply(400, { error: 'Bad request' }, origin); }
  if (!/^[a-z0-9_]{3,20}$/.test(username) || password.length < 6 || password.length > 200) return reply(400, WRONG, origin);

  // Too many recent failures for this username? Lock it for a while.
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const { count } = await admin.from('login_attempts').select('*', { count: 'exact', head: true })
    .eq('username', username).gte('at', since);
  if ((count ?? 0) >= MAX_FAILS) return reply(429, { error: 'Too many attempts. Try again in 15 minutes.' }, origin);

  const fail = async () => {
    await admin.from('login_attempts').insert({ username });
    // Housekeeping: drop attempts older than a day.
    await admin.from('login_attempts').delete().lt('at', new Date(Date.now() - 86400000).toISOString());
    return reply(400, WRONG, origin);
  };

  // A made-up username and a real one must take the same time to answer, or the
  // reply's speed itself tells an attacker which usernames exist. So this always
  // makes the same call to Supabase Auth, real email or not.
  const DUMMY_EMAIL = 'no-such-player@levelup.invalid';
  const { data: profile } = await admin.from('profiles').select('id').eq('username', username).maybeSingle();
  let email: string | undefined;
  if (profile) {
    const { data: found } = await admin.auth.admin.getUserById(profile.id);
    email = found?.user?.email;
  }

  const r = await fetch(`${URL_}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON_KEY },
    body: JSON.stringify({ email: email || DUMMY_EMAIL, password }),
  });
  const s = await r.json().catch(() => ({}));
  if (!r.ok || !email) {
    if (email && s.error_code === 'email_not_confirmed') return reply(400, { error: 'Please confirm your email first (check your inbox).' }, origin);
    return fail();
  }
  return reply(200, {
    access_token: s.access_token,
    refresh_token: s.refresh_token,
    expires_at: s.expires_at,
    user: { id: s.user?.id, email: s.user?.email },
  }, origin);
});
