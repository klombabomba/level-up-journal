/* =====================================================================
 * Connection monitor: how "online" are we really?
 *   online  - the server answered recently, and fast
 *   slow    - it answers, but slowly (weak Wi-Fi, 2G, flaky mobile data)
 *   waking  - no answer yet after a few seconds: free hosting is starting
 *             the server (this takes about 30-60 s)
 *   offline - no network, or the server can't be reached
 *   noai    - the server works but has no AI key (or the page is a file)
 * navigator.onLine can only prove we are offline, so the real test is a
 * timed /api/health call. Checks run at start-up, when the network comes
 * back, when the app is shown again, when you start typing, and with a
 * growing delay while offline. Nothing polls while the app is hidden, to
 * save battery.
 * ===================================================================== */
LU.Net = (function () {
  const SLOW_MS = 2500;             // average round trip above this = "slow"
  const WAKING_AFTER_MS = 4000;     // still waiting after this = server is starting
  const HEALTH_TIMEOUT_MS = 70000;  // a cold start can take ~60 s
  const BACKOFF_MS = [5e3, 15e3, 30e3, 60e3, 120e3, 300e3];
  const FRESH_MS = 60000;           // a check younger than this is trusted

  const isFile = location.protocol === 'file:';
  let status = isFile ? 'noai' : 'unknown';
  let quota = null, aiOk = false;
  let rtt = null;                   // smoothed round-trip time in ms
  let fails = 0, lastOk = 0, retryTimer = null, inflight = null;
  const subs = [];

  // Anonymous random ID per browser/phone, used only for the server's daily AI cap.
  function deviceId() {
    let id = null;
    try { id = localStorage.getItem('levelup.device'); } catch (e) { /* storage blocked */ }
    if (!id || !/^[a-f0-9-]{36}$/.test(id)) {
      id = (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
      })).toLowerCase();
      try { localStorage.setItem('levelup.device', id); } catch (e) { /* ignore */ }
    }
    return id;
  }

  function emit() { for (const fn of subs) { try { fn(status); } catch (e) { console.error(e); } } }
  function setStatus(s) { status = s; emit(); }

  // The browser's own hint (Chrome/Edge/Android only; iPhone has none).
  function browserSaysSlow() {
    const c = navigator.connection;
    return !!c && (/(^|-)2g$/.test(c.effectiveType || '') || c.saveData === true);
  }

  function liveStatus() {
    if (!aiOk) return 'noai';
    return browserSaysSlow() || (rtt != null && rtt > SLOW_MS) ? 'slow' : 'online';
  }

  // A request that came back: update the average and the status.
  // `ai` = true when that request proved the AI works.
  function reachable(ms, ai) {
    if (ai) aiOk = true;
    if (ms != null) rtt = rtt == null ? ms : rtt * 0.7 + ms * 0.3;
    fails = 0; lastOk = Date.now();
    clearTimeout(retryTimer);
    setStatus(liveStatus());
  }

  // A request that never reached the server.
  function unreachable() {
    fails++;
    setStatus('offline');
    scheduleRetry();
  }

  function scheduleRetry() {
    clearTimeout(retryTimer);
    if (document.hidden || isFile) return; // picked up again on visibilitychange
    const base = BACKOFF_MS[Math.min(Math.max(fails, 1) - 1, BACKOFF_MS.length - 1)];
    retryTimer = setTimeout(() => check(), base * (0.8 + Math.random() * 0.4)); // jitter
  }

  // Signed in: the server checks the account (the owner account has no daily AI cap).
  async function authHeaders() {
    const t = LU.Cloud && LU.Cloud.signedIn() ? await LU.Cloud.accessToken() : null;
    return t ? { Authorization: 'Bearer ' + t } : {};
  }

  async function timedFetch(url, opts, ms) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try { return await fetch(url, Object.assign({}, opts, { signal: ctl.signal })); }
    finally { clearTimeout(t); }
  }

  function check() {
    if (isFile) return Promise.resolve(status);
    if (inflight) return inflight;
    if (!navigator.onLine) { unreachable(); return Promise.resolve(status); }
    const t0 = performance.now();
    let woke = false;
    const wakeTimer = setTimeout(() => { woke = true; setStatus('waking'); }, WAKING_AFTER_MS);
    inflight = (async () => {
      try {
        const r = await timedFetch(LU.API_BASE + '/api/health', { headers: Object.assign({ 'X-Device-Id': deviceId() }, await authHeaders()), cache: 'no-store' }, HEALTH_TIMEOUT_MS);
        const j = await r.json();
        aiOk = !!(j.ai || j.qwen);
        quota = j.quota || null;
        reachable(woke ? null : performance.now() - t0); // a cold start says nothing about the network
      } catch (e) {
        unreachable();
      } finally {
        clearTimeout(wakeTimer);
        inflight = null;
      }
      return status;
    })();
    return inflight;
  }

  // Called when the user starts typing: wakes a sleeping server early,
  // so it is ready by the time they press "Write entry".
  function warm() { if (Date.now() - lastOk > FRESH_MS) check(); }

  // How long "Write entry" waits for the AI before scoring with the offline reader.
  function budget() {
    if (status === 'online') return 8000;
    if (status === 'slow') return 5000;
    return 0;
  }

  window.addEventListener('online', () => check());
  window.addEventListener('offline', () => unreachable());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (status !== 'online' || Date.now() - lastOk > 5 * 60000)) check();
  });
  if (navigator.connection && navigator.connection.addEventListener) {
    navigator.connection.addEventListener('change', () => { if (status === 'online' || status === 'slow') setStatus(liveStatus()); });
  }

  return {
    deviceId, authHeaders, check, warm, budget, timedFetch, reachable, unreachable,
    status: () => status,
    quota: () => quota,
    setQuota: q => { if (q) { quota = q; emit(); } },
    on: fn => subs.push(fn),
  };
})();
