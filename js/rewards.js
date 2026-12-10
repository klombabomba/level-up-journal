/* Level rewards for the wardrobe: after a random 2 to 5 levels the player wins a clothes piece.
 * Pure logic (no page), so tests/rewards.test.js can run it in Node.
 * The pieces in POOL can only be won, never bought. A new journal starts in STARTER (see LU.Store.fresh).
 * Icons: pixel art drawn for the pixelated-clothes feature (art/ui/*.png, embedded here). */
window.LU = window.LU || {};
LU.Rewards = (function () {
  const POOL = ['t-halo', 't-wizardhat', 't-kabuto', 't-knighthelm', 't-rainbowhair', 'stars',
    't-astro', 't-samurai', 't-hero', 't-pharaoh', 't-rainbowskirt', 'goldkicks'];
  const STARTER = { shirt: 't-babytee', pants: 't-jorts', shoes: 'sneakers' };
  const STARTER_IDS = Object.values(STARTER);
  const GAP_MIN = 2, GAP_MAX = 5;
  const gap = rng => GAP_MIN + Math.floor(rng() * (GAP_MAX - GAP_MIN + 1));
  const isReward = id => POOL.includes(id);
  const isStarter = id => STARTER_IDS.includes(id);

  // Give a wardrobe its first reward level (current level + 2..5) if it has none yet.
  function schedule(w, level, rng = Math.random) {
    if (!(w.nextReward > 0)) w.nextReward = level + gap(rng);
    return w.nextReward;
  }

  // The player is now at `level`: add every piece won on the way to w.won ({ id: level }) and
  // return their ids in order. Pieces already won or bought are not given again.
  function check(w, level, rng = Math.random) {
    w.won = w.won || {};
    schedule(w, level, rng);
    const got = [];
    while (level >= w.nextReward) {
      const left = POOL.filter(id => !w.won[id] && !(w.owned || []).includes(id));
      if (!left.length) break;                          // all won: nothing more to give
      const id = left[Math.floor(rng() * left.length)];
      w.won[id] = w.nextReward; got.push(id);
      w.nextReward += gap(rng);
    }
    return got;
  }

  // Won pieces the player has not looked at yet (they get the NEW label and the dot on the wardrobe button).
  const unseen = w => Object.keys(w.won || {}).filter(id => !(w.seen || []).includes(id));
  function markSeen(w, id) { if (!(w.seen || []).includes(id)) w.seen = [...(w.seen || []), id]; }

  const ICONS = {
    'bag-dot': 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAJ0lEQVR4nGNgYGBg6A7X+g/CIDYLiJHjLARiMzAwaP1ngrJQAbIWAMJnDCigffoFAAAAAElFTkSuQmCC',
    'lock': 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAcAAAAJCAYAAAD+WDajAAAAPklEQVR4nGNkgAJtBYn/MPbVBy8YYWwUCWQ+E7IgOmBE14UMWEBE64w1GBLVGSGoxoIEkAFeO1Ek0Y3H6yAAjWwPmCEdAGYAAAAASUVORK5CYII=',
    'new-label': 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABEAAAAJCAYAAADU6McMAAAAZklEQVR4nGPUVpD4z0AhYAERZ6pUyDbApO0OAxOMw5GwngGdzZGwHo7R1SDz4YZgUwQCPxYEgjE+dSiGgBRz4LANH0AxBGYQAx4+Nq+BAxYfgCmGGYZsKEyOERTFlMYO2BCyTYACAIcmJ/KANzd4AAAAAElFTkSuQmCC',
    'sparkle1': 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAkAAAAJCAYAAADgkQYQAAAAKUlEQVR4nGNgQAP/H1T8RxdjYqAa+I9m/P9fr1H5WKwnz2QQoKLDiQEAM/kRQGwbDusAAAAASUVORK5CYII=',
    'sparkle2': 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAkAAAAJCAYAAADgkQYQAAAAOUlEQVR4nGNgQAP/H1T8RxfDUPD/1+v/GAr/owlg4zOiSEgVI2Sf9YIpRoUORqJMIs5N6ICgAooAAOBlNdB++gZEAAAAAElFTkSuQmCC',
    'sparkle3': 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAkAAAAJCAYAAADgkQYQAAAAPElEQVR4nGNgYGBg+P+g4j8DFoAh/h8qgE5j1fn/1+v/6AoYUXRJFSNknvVCFCh0gNUQNIl4NxHtO4oBAC7hPHzbLzjrAAAAAElFTkSuQmCC',
  };

  return { POOL, STARTER, STARTER_IDS, GAP_MIN, GAP_MAX, isReward, isStarter, schedule, check, unseen, markSeen, ICONS };
})();
