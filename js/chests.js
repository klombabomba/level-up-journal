/* Item rarity and chests (Obsidian: level up/workspace/features/item-rarity-and-chests).
 * Pure logic, no page, so tests/chests.test.js can run it in Node.
 *
 * Every clothes piece has a tier. Chests are bought with coins only and give one piece:
 * first the tier is rolled with the chest's odds, then a random piece of that tier.
 * A piece you already own refunds 25% of the chest price. Chests never give coins or diamonds.
 * Opened chests are kept in state.wallet.chests, so the coins they cost sync like everything else. */
window.LU = window.LU || {};
LU.Chests = (function () {
  const TIERS = [
    { id: 'common', name: 'Common', color: '#9e9e9e' },
    { id: 'rare', name: 'Rare', color: '#42a5f5' },
    { id: 'epic', name: 'Epic', color: '#ab47bc' },
    { id: 'legendary', name: 'Legendary', color: '#ffb300' },
    { id: 'unsellable', name: 'Unsellable', color: '#e53935' },
  ];
  const RANK = Object.fromEntries(TIERS.map((t, i) => [t.id, i]));
  // Odds in percent, in tier order. `pity`: a Legendary or better is sure by this many opens.
  const CHESTS = [
    { id: 'silver', name: 'Silver chest', price: 800, odds: [70, 25, 4.5, 0.5, 0] },
    { id: 'gold', name: 'Gold chest', price: 2000, odds: [40, 40, 15, 4.5, 0.5], pity: 10 },
    { id: 'diamond', name: 'Diamond chest', price: 5000, odds: [10, 40, 35, 12, 3], pity: 4 },
  ];
  const CHEST = Object.fromEntries(CHESTS.map(c => [c.id, c]));
  const REFUND = 0.25;

  // Tier of a clothes piece. Chest-only pieces can set `tier` themselves.
  function tierOf(it) {
    if (it.tier) return it.tier;
    if (LU.Rewards && LU.Rewards.isReward(it.id)) return 'legendary';
    return it.price >= 120 ? 'epic' : it.price >= 60 ? 'rare' : 'common';
  }
  // What a chest can give: every piece except the free ones, the starter outfit and skins.
  const pool = items => items.filter(it => it.slot !== 'skin' && (it.price > 0 || it.tier) && !(LU.Rewards && LU.Rewards.isStarter(it.id)));

  // Opens since the last Legendary-or-better from this kind of chest.
  function sinceBig(log, kind) {
    let n = 0;
    for (let i = log.length - 1; i >= 0; i--) {
      if (log[i].kind !== kind) continue;
      if (RANK[log[i].tier] >= RANK.legendary) break;
      n++;
    }
    return n;
  }

  // Roll the tier. A tier with no pieces falls to the next lower one that has some.
  function rollTier(chest, rng, log, have) {
    let tier;
    if (chest.pity && sinceBig(log, chest.id) >= chest.pity - 1) {
      // Pity: this open is a Legendary or better, with the odds between those two.
      const [l, u] = chest.odds.slice(3), r = rng() * (l + u);
      tier = r < u ? 'unsellable' : 'legendary';
    } else {
      let r = rng() * 100, i = 0;
      while (i < TIERS.length - 1 && r >= chest.odds[i]) { r -= chest.odds[i]; i++; }
      tier = TIERS[i].id;
    }
    while (RANK[tier] > 0 && !have(tier)) tier = TIERS[RANK[tier] - 1].id;
    return tier;
  }

  /* Open a chest. Returns null if the player can't afford it, else the log record:
   * { ts, kind, id, tier, dup, refund }. The piece goes into the wardrobe for free. */
  function open(state, kind, items, rng = Math.random, now = Date.now()) {
    const chest = CHEST[kind], E = LU.Economy;
    if (!chest || E.balance(state).coins < chest.price) return null;
    const w = E.ensure(state), log = (w.chests = w.chests || []);
    const all = pool(items), inTier = t => all.filter(it => tierOf(it) === t);
    const tier = rollTier(chest, rng, log, t => inTier(t).length > 0);
    const list = inTier(tier), it = list[Math.floor(rng() * list.length)];
    const owned = state.wardrobe.owned.includes(it.id) || !!(state.wardrobe.won && state.wardrobe.won[it.id]);
    const rec = { ts: now, kind, id: it.id, tier, dup: owned, refund: owned ? Math.floor(chest.price * REFUND) : 0 };
    log.push(rec);
    if (!owned) {
      w.paid[it.id] = { coins: 0, diamonds: 0 };       // from a chest: costs no coins beyond the chest
      state.wardrobe.owned.push(it.id);
    }
    return rec;
  }

  // Coins spent on chests, minus duplicate refunds (LU.Economy adds this to what was spent).
  const spent = w => ((w && w.chests) || []).reduce((t, c) => t + ((CHEST[c.kind] && CHEST[c.kind].price) || 0) - (c.refund || 0), 0);

  // Cloud sync: chests opened on either device (same time and piece = the same open).
  function merge(a, b) {
    const seen = new Map();
    for (const c of [...(a || []), ...(b || [])]) seen.set(c.ts + ':' + c.id, c);
    return [...seen.values()].sort((x, y) => x.ts - y.ts);
  }

  return { TIERS, RANK, CHESTS, CHEST, REFUND, tierOf, pool, rollTier, open, spent, merge, sinceBig };
})();
