/* =====================================================================
 * Inventory: which clothes the player owns, where each piece came from and when.
 * Only rules here, no drawing (the page itself is in js/app.js).
 *  - From: read from what the journal already keeps (wardrobe.won, wallet.chests).
 *  - When: a chest piece uses the day the chest was opened, a starter piece the
 *    day the journal began. Everything else uses wardrobe.got ({ id: time }),
 *    filled in by stamp() the first time the game sees the piece owned.
 * ===================================================================== */
window.LU = window.LU || {};
LU.Inventory = (function () {
  const SORTS = ['rarity', 'newest', 'name'];
  const DAY = 86400000;
  const R = () => LU.Rewards, C = () => LU.Chests;
  const wardrobe = state => state.wardrobe || {};
  const isFree = it => !it.price || R().isStarter(it.id);
  const isWon = (state, it) => !!(wardrobe(state).won && wardrobe(state).won[it.id]);

  const owns = (state, it) => isFree(it) || (wardrobe(state).owned || []).includes(it.id) || isWon(state, it);
  // The chest that gave this piece (not one that gave a second copy).
  const chestOf = (state, it) => ((state.wallet && state.wallet.chests) || []).find(c => c.id === it.id && !c.dup) || null;

  // { tag, label }: the small tag on the card, and the longer text on the big card.
  function source(state, it) {
    if (isFree(it)) return { tag: 'Starter', label: 'Starter' };
    if (isWon(state, it)) return { tag: 'Level', label: `Level ${wardrobe(state).won[it.id]}` };
    const c = chestOf(state, it);
    if (c) return { tag: 'Chest', label: (C().CHEST[c.kind] || { name: 'Chest' }).name };
    return { tag: 'Shop', label: 'Shop' };
  }

  // The day number (LU.Days) the player got it, or null if nobody knows.
  function gotDay(state, it) {
    if (isFree(it)) return state.createdDay;
    const c = isWon(state, it) ? null : chestOf(state, it);
    const ts = c ? c.ts : (wardrobe(state).got || {})[it.id];
    return ts ? LU.Days.key(new Date(ts)) : null;
  }
  const gotTime = (state, it) => {
    if (isFree(it)) return state.createdDay * DAY;
    const c = isWon(state, it) ? null : chestOf(state, it);
    return (c ? c.ts : (wardrobe(state).got || {})[it.id]) || 0;
  };

  // Write down when each owned piece was first seen. Returns true if anything was added.
  function stamp(state, items, now = Date.now()) {
    const w = state.wardrobe;
    if (!w) return false;
    let added = false;
    for (const it of items) {
      if (isFree(it) || !owns(state, it) || (w.got && w.got[it.id])) continue;
      w.got = w.got || {};
      w.got[it.id] = now; added = true;
    }
    return added;
  }

  // 0 Common .. 4 Unsellable, -1 for pieces with no rarity (free ones, the starter outfit and skins).
  const rank = it => (it.slot === 'skin' || isFree(it) ? -1 : C().RANK[C().tierOf(it)]);

  function sorted(state, list, by) {
    const name = (a, b) => a.name.localeCompare(b.name);
    const cmp = by === 'name' ? name
      : by === 'newest' ? (a, b) => gotTime(state, b) - gotTime(state, a) || name(a, b)
      : (a, b) => rank(b) - rank(a) || name(a, b);
    return [...list].sort(cmp);
  }

  // The pieces of one tab. 'all' is every kind of clothes; skin tones only show in their own tab.
  const inTab = (items, tab) => items.filter(it => (tab === 'all' ? it.slot !== 'skin' : it.slot === tab));
  const list = (state, items, tab = 'all', by = 'rarity') => sorted(state, inTab(items, tab).filter(it => owns(state, it)), by);
  const missing = (state, items, tab = 'all') => sorted(state, inTab(items, tab).filter(it => !owns(state, it)), 'rarity');

  // "23 / 221": skin tones are not counted.
  function collection(state, items) {
    const all = inTab(items, 'all');
    return { have: all.filter(it => owns(state, it)).length, total: all.length };
  }

  // Cloud sync: the earliest date of the two devices wins.
  function mergeGot(a, b) {
    const out = Object.assign({}, b || {});
    for (const [id, ts] of Object.entries(a || {})) out[id] = out[id] ? Math.min(out[id], ts) : ts;
    return out;
  }

  return { SORTS, owns, source, gotDay, stamp, rank, list, missing, collection, mergeGot };
})();
