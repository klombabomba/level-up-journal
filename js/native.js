/* =====================================================================
 * Phone app only (Capacitor, Android first). On the website every
 * function here does nothing, so the rest of the app can call it freely.
 *  - Daily reminder: a local notification at a time the user picks.
 *    It is scheduled for the next 14 days, one day at a time, so a day
 *    you already journaled is simply left out. Rescheduled every time the
 *    app opens or an entry is saved, so the list never runs out while
 *    the app is used. Nothing goes through a server.
 *  - Google sign-in in the real browser (Google blocks it in app views),
 *    coming back through the app link com.levelupjournal.app://auth
 * ===================================================================== */
LU.Native = (function () {
  const on = !!LU.NATIVE;
  const plugin = name => (on && window.Capacitor.registerPlugin ? window.Capacitor.registerPlugin(name) : null);
  const Notes = plugin('LocalNotifications'), Browser = plugin('Browser'), App = plugin('App');

  /* ---------------- Daily reminder ---------------- */
  const KEY = 'levelup.reminder';
  const DAYS_AHEAD = 14, FIRST_ID = 1000;
  const LINES = [
    'Buddy is waiting. What did you do today?',
    'One line is enough. How was your day?',
    "Don't lose your streak: write today's entry.",
    'Your skills want their XP. Journal time!',
    'Quick check-in: what did you work on today?',
  ];

  function reminder() {
    let r = null;
    try { r = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* ignore */ }
    return Object.assign({ on: false, time: '20:00' }, r);
  }
  function saveReminder(r) { try { localStorage.setItem(KEY, JSON.stringify(r)); } catch (e) { /* ignore */ } }

  // Asks Android for permission (Android 13+ shows a dialog the first time). true = allowed.
  async function allowed() {
    let p = await Notes.checkPermissions();
    if (p.display === 'prompt' || p.display === 'prompt-with-rationale') p = await Notes.requestPermissions();
    return p.display === 'granted';
  }

  let queue = Promise.resolve();
  // journaledToday: skip today's reminder. Calls run one after another, never overlapping.
  function schedule(journaledToday) {
    if (!on) return Promise.resolve();
    queue = queue.then(() => scheduleNow(journaledToday)).catch(e => console.warn('Reminder not set:', e.message));
    return queue;
  }
  async function scheduleNow(journaledToday) {
    const pending = (await Notes.getPending()).notifications || [];
    const ours = pending.filter(n => n.id >= FIRST_ID && n.id < FIRST_ID + DAYS_AHEAD);
    if (ours.length) await Notes.cancel({ notifications: ours.map(n => ({ id: n.id })) });
    const r = reminder();
    if (!r.on) return;
    if ((await Notes.checkPermissions()).display !== 'granted') return;
    const [h, m] = r.time.split(':').map(Number);
    const list = [];
    for (let d = 0; d < DAYS_AHEAD; d++) {
      const at = new Date();
      at.setDate(at.getDate() + d); at.setHours(h, m, 0, 0);
      if (at.getTime() <= Date.now() + 60000 || (d === 0 && journaledToday)) continue;
      // Not exact: a few minutes late is fine for a reminder, and exact alarms make Android
      // send the user to a "set alarms" settings page first.
      list.push({ id: FIRST_ID + d, title: 'Level Up', body: LINES[(at.getDate() + d) % LINES.length], schedule: { at, allowWhileIdle: true }, isExactNotification: false });
    }
    if (list.length) await Notes.schedule({ notifications: list });
  }

  // Turns the reminder on or off / changes its time. Returns the saved setting
  // (on stays false when the user refused notifications).
  async function setReminder(change, journaledToday) {
    const r = Object.assign(reminder(), change);
    if (on && r.on && !(await allowed())) r.on = false;
    saveReminder(r);
    await schedule(journaledToday);
    return r;
  }

  /* ---------------- Browser + app link ---------------- */
  function openBrowser(url) { return Browser.open({ url }); }

  // fn(url) runs when the app is opened through its link (Google sign-in coming back).
  function onReturn(fn) {
    if (!on) return;
    App.addListener('appUrlOpen', ({ url }) => {
      if (!/^com\.levelupjournal\.app:/.test(url || '')) return;
      Browser.close().catch(() => {});
      fn(url);
    });
  }
  // fn() runs when the app comes back to the front.
  function onResume(fn) { if (on) App.addListener('resume', fn); }
  // Android back button: fn() returns true when it closed something; otherwise the app goes to the background.
  function onBack(fn) {
    if (!on) return;
    App.addListener('backButton', () => { if (!fn()) App.minimizeApp(); });
  }

  return { on, reminder, setReminder, schedule, openBrowser, onReturn, onResume, onBack };
})();
