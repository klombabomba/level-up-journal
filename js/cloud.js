/* =====================================================================
 * Cloud accounts + sync (Supabase), no library: plain REST calls.
 *  - Sign in with email or username + password, or with Google (PKCE).
 *  - The journal is saved as one document per user (table `journals`),
 *    protected by row-level security: each account sees only its own row.
 *  - Sync = pull, merge, push. Push only succeeds if nobody saved since
 *    our pull (revision number); otherwise pull and merge again.
 *  - The key below is the project's *publishable* key: it is meant to be
 *    public. Access rules in the database decide what it can do.
 * ===================================================================== */
LU.Cloud = (function () {
  const URL_ = 'https://tyfmrlsumuztyowneglb.supabase.co';
  const KEY = 'sb_publishable_BB-lP2XuvXqHMN--h-HUrA_T8wWP8zX';
  const SESSION_KEY = 'levelup.session', PKCE_KEY = 'levelup.pkce';
  const subs = [];
  const here = () => location.origin + location.pathname;
  // Where emails and Google send people back to. The phone app has no web address of its own:
  // email links open the website, and Google comes back into the app through its own link scheme.
  const site = () => LU.NATIVE ? LU.SITE + '/' : here();
  const APP_RETURN = 'com.levelupjournal.app://auth';
  const emit = () => subs.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });

  /* ---------------- Session ---------------- */
  function readSession() { try { return JSON.parse(localStorage.getItem(SESSION_KEY)); } catch (e) { return null; } }
  let session = readSession();
  function store(s) {
    session = s;
    try { if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s)); else localStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ }
    emit();
  }
  const fromAuth = j => ({
    access_token: j.access_token, refresh_token: j.refresh_token,
    expires_at: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600),
    user: { id: j.user && j.user.id, email: j.user && j.user.email },
  });

  const FRIENDLY = {
    invalid_credentials: 'Wrong email or password.',
    email_not_confirmed: 'Please confirm your email first (check your inbox).',
    user_already_exists: 'That email already has an account. Sign in instead.',
    email_exists: 'That email already has an account. Sign in instead.',
    weak_password: 'That password is too weak: use at least 6 characters.',
    over_email_send_rate_limit: 'Too many emails sent. Try again in a little while.',
    over_request_rate_limit: 'Too many tries. Wait a minute and try again.',
  };
  async function call(url, body, headers) {
    let r;
    try {
      r = await fetch(url, { method: 'POST', headers: Object.assign({ apikey: KEY, 'Content-Type': 'application/json' }, headers), body: JSON.stringify(body) });
    } catch (e) { throw Object.assign(new Error("Can't reach the cloud. Check your connection."), { network: true }); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(FRIENDLY[j.error_code] || j.error || j.msg || j.error_description || j.message || 'Something went wrong (' + r.status + ')'), { status: r.status });
    return j;
  }
  const auth = (path, body, headers) => call(`${URL_}/auth/v1/${path}`, body, headers);

  // A valid access token, refreshed when it is about to expire. Another tab may
  // have refreshed already, so re-read the stored session first.
  let refreshing = null;
  async function token() {
    session = readSession();
    if (!session) return null;
    if (session.expires_at * 1000 - Date.now() > 60000) return session.access_token;
    if (!refreshing) {
      refreshing = auth('token?grant_type=refresh_token', { refresh_token: session.refresh_token })
        .then(j => store(fromAuth(j)))
        .catch(e => { if (e.status === 400 || e.status === 401) store(null); throw e; }) // revoked: signed out
        .finally(() => { refreshing = null; });
    }
    await refreshing;
    return session && session.access_token;
  }

  async function rest(path, opts) {
    const t = await token();
    if (!t) throw new Error('Not signed in');
    let r;
    try {
      r = await fetch(`${URL_}/rest/v1/${path}`, Object.assign({}, opts, {
        headers: Object.assign({ apikey: KEY, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, opts && opts.headers),
      }));
    } catch (e) { throw Object.assign(new Error("Can't reach the cloud."), { network: true }); }
    const j = r.status === 204 ? null : await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error((j && j.message) || 'Cloud error ' + r.status), { status: r.status });
    return j;
  }

  /* ---------------- Sign up / in / out ---------------- */
  const USERNAME = /^[a-z0-9_]{3,20}$/;

  async function signUp(email, password, username) {
    username = String(username || '').trim().toLowerCase();
    if (!USERNAME.test(username)) throw new Error('Username: 3 to 20 lowercase letters, numbers or _.');
    const free = await call(`${URL_}/rest/v1/rpc/username_available`, { p_username: username });
    if (!free) throw new Error('That username is taken. Try another one.');
    const j = await auth('signup?redirect_to=' + encodeURIComponent(site()), { email: email.trim(), password, data: { username } });
    if (j.access_token) { store(fromAuth(j)); return { signedIn: true }; }
    return { confirmEmail: true }; // the project asks new users to confirm their email
  }

  async function signIn(identifier, password) {
    identifier = String(identifier || '').trim();
    const j = identifier.includes('@')
      ? await auth('token?grant_type=password', { email: identifier, password })
      : await call(`${URL_}/functions/v1/username-login`, { username: identifier.toLowerCase(), password });
    store(fromAuth(j));
  }

  const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  async function signInWithGoogle() {
    if (!window.isSecureContext || !crypto.subtle) throw new Error('Google sign-in needs the https version of the app.');
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    localStorage.setItem(PKCE_KEY, verifier);
    const url = `${URL_}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(LU.NATIVE ? APP_RETURN : here())}&code_challenge=${challenge}&code_challenge_method=s256`;
    // Google refuses sign-in inside an app's WebView: the phone app opens the real browser,
    // and Google's answer comes back through the app link (see LU.Native.onReturn).
    if (LU.NATIVE) return LU.Native.openBrowser(url);
    location.assign(url);
  }

  // Back from Google (?code=) or from an email confirmation link (#access_token=).
  // `from` = the link the phone app was opened with; else this page's own address.
  async function finishRedirect(from) {
    const u = from ? new URL(from) : location;
    const q = new URLSearchParams(u.search), h = new URLSearchParams(u.hash.slice(1));
    const err = q.get('error_description') || h.get('error_description');
    const code = q.get('code'), access = h.get('access_token');
    if (!err && !code && !access) return false;
    if (!from) history.replaceState(null, '', here());
    if (err) throw new Error(err);
    if (code) {
      const verifier = localStorage.getItem(PKCE_KEY);
      localStorage.removeItem(PKCE_KEY);
      if (!verifier) throw new Error('Sign-in was started in another window. Please try again here.');
      store(fromAuth(await auth('token?grant_type=pkce', { auth_code: code, code_verifier: verifier })));
      return true;
    }
    const r = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: 'Bearer ' + access } });
    const user = await r.json();
    if (!r.ok) throw new Error('That link expired. Sign in with your password.');
    store(fromAuth({ access_token: access, refresh_token: h.get('refresh_token'), expires_at: +h.get('expires_at') || 0, expires_in: +h.get('expires_in') || 3600, user }));
    return true;
  }

  // Signing out keeps this device's copy of the journal. Only this device is signed out:
  // without scope=local Supabase ends the session on every phone and computer too.
  async function signOut() {
    const t = session && session.access_token;
    store(null);
    if (t) fetch(`${URL_}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + t } }).catch(() => {});
  }

  // Deletes the account and everything saved with it in the cloud (journal, username).
  // The copy on this device stays until the user clears it.
  async function deleteAccount() {
    await rest('rpc/delete_my_account', { method: 'POST', body: '{}' });
    store(null);
  }

  // { username, chosen }: chosen is false for a Google account that has not picked its username yet.
  async function profile() {
    const rows = await rest('profiles?select=username,username_set');
    return rows && rows[0] ? { username: rows[0].username, chosen: !!rows[0].username_set } : null;
  }
  async function username() {
    const p = await profile();
    return p ? p.username : null;
  }

  // Pick a username once. After that it is permanent, and nobody else can take it.
  const CLAIM_ERRORS = {
    bad_username: 'Username: 3 to 20 lowercase letters, numbers or _.',
    username_taken: 'That username is taken. Try another one.',
    username_locked: 'Your username is already set and can’t be changed.',
  };
  async function claimUsername(name) {
    name = String(name || '').trim().toLowerCase();
    if (!USERNAME.test(name)) throw new Error(CLAIM_ERRORS.bad_username);
    try { return await rest('rpc/claim_username', { method: 'POST', body: JSON.stringify({ p_username: name }) }); }
    catch (e) { throw new Error(CLAIM_ERRORS[e.message] || e.message); }
  }

  /* ---------------- Journal document ---------------- */
  async function pull() {
    const rows = await rest(`journals?select=doc,rev&user_id=eq.${encodeURIComponent(session.user.id)}`);
    return rows && rows[0] ? rows[0] : { doc: null, rev: 0 };
  }
  // New revision number, or null when someone else saved first.
  const push = (doc, rev) => rest('rpc/push_journal', { method: 'POST', body: JSON.stringify({ p_doc: doc, p_rev: rev }) });

  // Everybody's streak: [{ place, username, streak, me, wear }], best first. Counted in the database from
  // the synced journals (supabase/migrations/*_streak_leaderboard.sql); no diary text is shared.
  const leaderboard = today => rest('rpc/streak_leaderboard', { method: 'POST', body: JSON.stringify({ p_today: today }) });

  // What goes to the cloud: everything except per-device test settings.
  function toDoc(state) {
    const doc = LU.Store.clone(state);
    delete doc.dayOffset;
    delete doc.owner;        // which account this device's copy belongs to: local only
    return doc;
  }

  /* Merge this device's journal (local) with the cloud copy (remote).
   *  - entries: union by id; for the same entry prefer the one with the AI reply
   *  - a "reset everything" on any device wins over older entries
   *  - missed days: union; settings: whichever side changed them last
   * Totals are then recomputed from the events (LU.Game.rebuildTotals). */
  function merge(local, remote) {
    const out = LU.Store.clone(local);
    const ra = local.resetAt || 0, rb = remote.resetAt || 0, resetAt = Math.max(ra, rb);
    out.resetAt = resetAt;
    out.createdDay = ra !== rb ? (rb > ra ? remote : local).createdDay : Math.min(local.createdDay, remote.createdDay);

    const score = e => (e.pendingAi ? 0 : 2) + (e.source === 'qwen' ? 1 : 0);
    const byId = new Map();
    for (const e of [...local.entries, ...(remote.entries || [])]) {
      if (e.ts < resetAt) continue;
      const cur = byId.get(e.id);
      if (!cur || score(e) > score(cur) || (score(e) === score(cur) && (e.total || 0) > (cur.total || 0))) byId.set(e.id, LU.Store.clone(e));
    }
    out.entries = [...byId.values()];

    const byDay = new Map();
    for (const m of [...local.missed, ...(remote.missed || [])]) if (m.day >= out.createdDay && !byDay.has(m.day)) byDay.set(m.day, LU.Store.clone(m));
    out.missed = [...byDay.values()];

    // A side created later than the merged journal never checked the earlier days.
    const checked = s => (s.createdDay > out.createdDay ? out.createdDay - 1 : s.penalizedThrough);
    out.penalizedThrough = Math.max(checked(local), checked(remote));

    const settings = (remote.settingsUpdatedAt || 0) > (local.settingsUpdatedAt || 0) ? remote : local;
    for (const k of ['name', 'topics', 'tuning', 'useQwen', 'autoSkills', 'hideRank']) if (settings[k] !== undefined) out[k] = LU.Store.clone(settings[k]);
    // Which skill packs the topics already went through travels with the topics (see Store.upgrade).
    if (settings.topics !== undefined) out.skillPack = settings.skillPack || 0;
    out.settingsUpdatedAt = Math.max(local.settingsUpdatedAt || 0, remote.settingsUpdatedAt || 0);

    // Wardrobe: clothes bought on any device stay bought (union), so a device that
    // never saw a purchase can't undo it. What he wears comes from the side that
    // changed it last (wardrobe.at); a brand-new journal's default outfit has at = 0.
    const wa = local.wardrobe || {}, wb = remote.wardrobe || {};
    const worn = (wb.at || 0) > (wa.at || 0) ? wb : wa;
    // Level rewards (LU.Rewards): pieces won on either device stay won (earliest level kept), seen
    // NEW labels stay seen, and the next reward level is the later one so a piece is never won twice.
    const wonAll = Object.assign({}, wb.won || {});
    for (const [id, lv] of Object.entries(wa.won || {})) wonAll[id] = wonAll[id] ? Math.min(wonAll[id], lv) : lv;
    out.wardrobe = {
      owned: [...new Set([...(wa.owned || []), ...(wb.owned || [])])],
      wear: LU.Store.clone(worn.wear || wa.wear || wb.wear || { skin: 'peach' }),
      at: Math.max(wa.at || 0, wb.at || 0),
      won: wonAll,
      got: LU.Inventory ? LU.Inventory.mergeGot(wa.got, wb.got) : Object.assign({}, wb.got || {}, wa.got || {}),   // when each piece came in
      seen: [...new Set([...(wa.seen || []), ...(wb.seen || [])])],
      nextReward: Math.max(wa.nextReward || 0, wb.nextReward || 0) || undefined,
    };

    // Coins and diamonds: the earliest switch to the new rules wins; logins and purchases from both stay.
    const wallet = LU.Economy.merge(local.wallet, remote.wallet);
    if (wallet) out.wallet = wallet;

    out.dayOffset = local.dayOffset || 0;
    LU.Store.applyTuning(out);
    return LU.Game.rebuildTotals(out);
  }

  return {
    signedIn: () => !!(session && session.user && session.user.id),
    email: () => session && session.user && session.user.email,
    userId: () => session && session.user && session.user.id,
    signUp, signIn, signInWithGoogle, finishRedirect, signOut, deleteAccount,
    accessToken: () => (session ? token().catch(() => null) : Promise.resolve(null)), username, profile, claimUsername,
    pull, push, toDoc, merge, leaderboard,
    onChange: fn => subs.push(fn),
    reloadSession: () => { session = readSession(); emit(); },
  };
})();
