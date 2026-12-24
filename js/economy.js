/* Economy: coins and diamonds (Obsidian: level up/workspace/_shared/economy.md).
 * Pure logic, no page, so tests/economy.test.js can run it in Node.
 *
 * The wallet is worked out from the journal, like XP, so syncing two devices can never
 * add coins twice or lose them. state.wallet keeps only what the journal can't tell:
 *   since      when this journal switched to these rules (entries before it pay the old 1 coin per 2 XP)
 *   sinceLevel the overall level at that moment (level-up coins count from the next level)
 *   peak       the highest overall level reached (levelling up again after a penalty pays nothing)
 *   logins     days the app was opened (5 coins each)
 *   paid       what each shop piece cost: { id: { coins, diamonds } }
 *   grants     coins and diamonds given by hand (the owner's gifts): [{ ts, coins, diamonds, note }]
 *   chests     chests opened (LU.Chests): their price is spent, duplicate refunds come back
 * Every number is in RULES, so the economy can be retuned without changing the code. */
window.LU = window.LU || {};
LU.Economy = (function () {
  const RULES = {
    free: { perXp: 10, dayCap: 20, login: 5, streakCoins: 50, streakDiamonds: 1 },
    sub: { perXp: 2, dayCap: 100, login: 20, streakCoins: 50, streakDiamonds: 1, monthlyDiamonds: 60 },
    STREAK: 7,                 // a streak bonus every 7 journal days in a row
    NEW_PLAYER_DAYS: 14,       // journaling coins are doubled in the first 14 days
    LEVEL_MIN: 2, LEVEL_MAX: 5,
    LEGACY_PER_XP: 2,          // the old rule: 1 coin for every 2 XP
    DIAMOND_RATE: 15,          // diamond price = coin price / 15, rounded up
  };
  const rules = state => (state && state.subscribed ? RULES.sub : RULES.free);

  // Same random 2..5 on every device: a small hash of the level number.
  function levelCoins(level) {
    let h = (level * 2654435761) >>> 0;
    h = (h ^ (h >>> 15)) >>> 0; h = Math.imul(h, 2246822519) >>> 0; h = (h ^ (h >>> 13)) >>> 0;
    return RULES.LEVEL_MIN + (h % (RULES.LEVEL_MAX - RULES.LEVEL_MIN + 1));
  }
  const diamondPrice = coins => (coins > 0 ? Math.ceil(coins / RULES.DIAMOND_RATE) : 0);
  const dayOf = ts => LU.Days.key(new Date(ts));

  // Give an older journal (or a new one) its wallet. Coins it already had stay: entries written
  // before `since` keep paying the old rate.
  function ensure(state, now = Date.now()) {
    if (state.wallet && state.wallet.since) return state.wallet;
    const lv = LU.Game.overallLevel(state).level;
    state.wallet = Object.assign({ since: now, sinceLevel: lv, peak: lv, logins: [], paid: {} }, state.wallet || {});
    return state.wallet;
  }

  // Call after every change to XP. Returns the levels newly reached (each pays level coins).
  function notePeak(state) {
    const w = ensure(state), lv = LU.Game.overallLevel(state).level;
    if (lv <= w.peak) return [];
    const got = [];
    for (let l = Math.max(w.peak, w.sinceLevel) + 1; l <= lv; l++) got.push(l);
    w.peak = lv;
    return got;
  }

  // The first time the app opens on a day pays login coins once. Returns true if it paid.
  function login(state, day) {
    const w = ensure(state);
    if (w.logins.includes(day)) return false;
    w.logins.push(day);
    return true;
  }

  /* Everything that adds or takes coins and diamonds, from the journal. */
  function breakdown(state) {
    const w = ensure(state), R = rules(state), sinceDay = dayOf(w.since);
    const out = { grants: 0, grantDiamonds: 0, legacy: 0, journal: 0, levels: 0, logins: 0, streaks: 0, streakDiamonds: 0, spentCoins: 0, spentDiamonds: 0 };

    let legacyXp = 0;
    const dayXp = new Map();
    for (const e of state.entries) {
      const xp = Math.max(0, e.total || 0);
      if (e.ts < w.since) legacyXp += xp;
      else dayXp.set(e.day, (dayXp.get(e.day) || 0) + xp);
    }
    out.legacy = Math.floor(legacyXp / RULES.LEGACY_PER_XP);
    for (const g of w.grants || []) { out.grants += g.coins || 0; out.grantDiamonds += g.diamonds || 0; }
    for (const [day, xp] of dayXp) {
      const x = day < state.createdDay + RULES.NEW_PLAYER_DAYS ? 2 : 1;
      out.journal += Math.min(R.dayCap * x, Math.floor((xp * x) / R.perXp));
    }

    for (let l = w.sinceLevel + 1; l <= w.peak; l++) out.levels += levelCoins(l);
    out.logins = w.logins.filter(d => d >= sinceDay).length * R.login;

    // Streak bonus on every 7th journal day in a row (days from the switch on).
    const days = [...new Set(state.entries.map(e => e.day))].sort((a, b) => a - b);
    let run = 0, prev = null;
    for (const d of days) {
      run = prev === d - 1 ? run + 1 : 1; prev = d;
      if (run % RULES.STREAK === 0 && d >= sinceDay) { out.streaks += R.streakCoins; out.streakDiamonds += R.streakDiamonds; }
    }

    const owned = (state.wardrobe && state.wardrobe.owned) || [];
    for (const id of owned) {
      const p = w.paid[id];
      if (p) { out.spentCoins += p.coins || 0; out.spentDiamonds += p.diamonds || 0; }
      else out.spentCoins += priceOf(id);           // bought before diamonds existed: paid in coins
    }
    out.chests = LU.Chests ? LU.Chests.spent(w) : 0;   // chests opened, minus duplicate refunds
    out.spentCoins += out.chests;
    return out;
  }

  // Coins journalled today and today's cap (both doubled for new players), for the inventory page.
  function today(state, day) {
    const w = ensure(state), R = rules(state), x = day < state.createdDay + RULES.NEW_PLAYER_DAYS ? 2 : 1;
    const xp = state.entries.reduce((t, e) => t + (e.day === day && e.ts >= w.since ? Math.max(0, e.total || 0) : 0), 0);
    return { coins: Math.min(R.dayCap * x, Math.floor((xp * x) / R.perXp)), cap: R.dayCap * x };
  }

  let priceOf = () => 0;                             // set by the game: (id) => coin price
  const setPrices = fn => { priceOf = fn; };

  function balance(state) {
    const b = breakdown(state);
    const earned = b.grants + b.legacy + b.journal + b.levels + b.logins + b.streaks;
    return { coins: Math.max(0, earned - b.spentCoins), diamonds: Math.max(0, b.grantDiamonds + b.streakDiamonds - b.spentDiamonds) };
  }

  // Buy a shop piece with 'coins' or 'diamonds'. Returns false if the player can't afford it.
  function buy(state, id, price, currency) {
    const w = ensure(state), bal = balance(state);
    const cost = currency === 'diamonds' ? diamondPrice(price) : price;
    if (bal[currency] < cost) return false;
    w.paid[id] = currency === 'diamonds' ? { coins: 0, diamonds: cost } : { coins: cost, diamonds: 0 };
    if (!state.wardrobe.owned.includes(id)) state.wardrobe.owned.push(id);
    return true;
  }

  // Total for several shop pieces at once (what Buddy is trying on). Each piece is bought on its
  // own, so the diamond total adds each piece's diamond price (not the coin total / 15).
  function total(ids) {
    const out = { coins: 0, diamonds: 0, count: 0 };
    for (const id of ids || []) {
      const p = priceOf(id);
      if (!(p > 0)) continue;
      out.coins += p; out.diamonds += diamondPrice(p); out.count++;
    }
    return out;
  }

  // Cloud sync: the earliest switch wins (with its level), logins and purchases are unions.
  function merge(a, b) {
    if (!a || !a.since) return b ? JSON.parse(JSON.stringify(b)) : undefined;
    if (!b || !b.since) return JSON.parse(JSON.stringify(a));
    const first = b.since < a.since ? b : a;
    return {
      since: first.since, sinceLevel: first.sinceLevel,
      peak: Math.max(a.peak || 0, b.peak || 0),
      logins: [...new Set([...(a.logins || []), ...(b.logins || [])])],
      paid: Object.assign({}, b.paid || {}, a.paid || {}),
      grants: [...new Map([...(a.grants || []), ...(b.grants || [])].map(g => [g.ts + ':' + g.coins + ':' + (g.diamonds || 0), g])).values()],
      chests: LU.Chests ? LU.Chests.merge(a.chests, b.chests) : [...(a.chests || [])],
    };
  }

  return { RULES, levelCoins, diamondPrice, ensure, notePeak, login, today, breakdown, balance, buy, total, merge, setPrices };
})();
