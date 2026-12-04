/* =====================================================================
 * Pixel character + rig + scenes + animations.
 * ---------------------------------------------------------------------
 * The character is split into body parts (head, torso, arms, legs), each
 * a small pixel grid (one char = one pixel, '.' = transparent). An
 * animation is a function of time that sets up a "rig": per-part offsets,
 * rotations (0/90/180/270) and flips, plus props drawn around the body.
 * Faces are drawn as rectangles on top of the head.
 *
 * Every animation has:   label  – name shown in the UI
 *                        scene  – which background/location it plays in
 *                        face   – default face when the mood is neutral
 *                        draw   – (ctx, t, face) draws props + character
 * Add a new skill animation by adding one entry to ANIMS below.
 *
 * The scene is 80x56 logical pixels, scaled up with CSS
 * (image-rendering: pixelated) so every pixel stays crisp. The canvas
 * itself is SCALE times larger: scenes and props still draw in logical
 * pixels, but the character's body parts and face draw at the finer
 * resolution (half-size pixels), for smoother curves and more detail.
 * ===================================================================== */
LU.Sprite = (function () {
  const W = 80, H = 56, FLOOR = 46;
  const SCALE = 2, HALF = 1 / SCALE;

  // Palette sampled from the reference character (+ a few prop colours).
  const PAL = {
    O: '#8b5524', S: '#ffad60', s: '#c8843f', h: '#e0ac6a', H: '#ffe29e',
    W: '#ffffff', K: '#000000', M: '#a86b3e', m: '#8a5a32',
    d: '#e0e0e0', b: '#b0bec5', B: '#78909c', N: '#455a64',
    P: '#ff8a80', T: '#7fc8ff', G: '#90a4ae', g: '#cfd8dc',
    R: '#d84315', r: '#ff7043', D: '#4e2a12',
  };

  const pad = rows => { const w = Math.max(...rows.map(r => r.length)); return rows.map(r => r.padEnd(w, '.')); };

  /* ---------- Body part + prop grids ---------- */
  const PARTS = {
    head: pad([
      '....ssssssssssO.',
      '...shSSSSSSSSSSO',
      '..shSSSSSSSSSSSO',
      '..shSSSSSSSSSSSO',
      '..shSSSSSSSSSSSO',
      '.OhSSSSSSSSSSSSO',
      'OHOSSSSSSSSSSSSO',
      'OSOSSSSSSSSSSSSO',
      'OSSOSSSSSSSSSSSO',
      '.OOSSSSSSSSSSSSO',
      '..OSSSSSSSSSSSSO',
      '..OsSSSSSSSSSSO.',
      '...OsSSSSSSSSsO.',
      '...OOssssssssOO.',
    ]),
    torso: pad([
      'OSSSSSSSSSSO',
      'OSSSSHHHSSSO',
      'OSSSHHHHHSSO',
      'OSSSHHHHHSSO',
      'OSSSSHHHSSSO',
      'OBbdWWWWWWBO',
      'OBBbdWWWWBBO',
      '.ONNNNNNNNO.',
    ]),
    // Shoulder at the top: rounded on the outside, flat where it meets the body.
    arm: pad(['.OOO', 'OSSO', 'OHSO', 'OHSO', 'OSSO', 'OSSO', 'OSSO', '.OO.']),
    leg: pad(['OSSO', 'OSSO', 'OSSO', 'OSSSO', 'OOOOO']),
    legSquat: pad(['OSSSO', 'OSSSSO', 'OOOOOO']),
    legsCross: pad([
      '..OOOOOOOOOOOO..',
      '.OSSSSSSSSSSSSO.',
      'OSSSSOSSSSOSSSSO',
      'OSSSSSOOOOSSSSSO',
      '.OOOOO....OOOOO.',
    ]),
    dumbbell: pad(['GG..GG', 'GgbbgG', 'GG..GG']),
    guitar: pad([
      '..OOOOO..',
      '.OrRRRRO.',
      'ORRRRRRRO',
      'ORRRDDRRO',
      'ORRRDDRRO',
      '.ORRRRRO.',
      '..OOOOO..',
    ]),
    z: pad(['####', '..#.', '.#..', '####']),
    note: pad(['.##', '.#.', '.#.', '##.']),
    bulb: pad(['.##.', '#..#', '#..#', '.##.', '.##.']),
  };

  /* ---------- Fine body parts (2x resolution) ----------
   * Made from the grids above: Scale2x rounds off the stair-step corners,
   * the outline is thinned to one fine pixel, skin next to the outline on the
   * right and bottom gets a shadow, and the hands get fingers. */
  function upscale(rows) {
    const g = rows.map(r => r.split('')), h = g.length, w = g[0].length;
    const at = (x, y) => (y < 0 || y >= h || x < 0 || x >= w ? '.' : g[y][x]);
    const out = Array.from({ length: h * 2 }, () => Array(w * 2).fill('.'));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const P = g[y][x], A = at(x, y - 1), B = at(x + 1, y), C = at(x - 1, y), D = at(x, y + 1);
      out[2 * y][2 * x] = C === A && C !== D && A !== B ? A : P;
      out[2 * y][2 * x + 1] = A === B && A !== C && B !== D ? B : P;
      out[2 * y + 1][2 * x] = D === C && D !== B && C !== A ? C : P;
      out[2 * y + 1][2 * x + 1] = B === D && B !== A && D !== C ? D : P;
    }
    return out;
  }
  function refine(g) {
    const h = g.length, w = g[0].length;
    const at = (x, y) => (y < 0 || y >= h || x < 0 || x >= w ? '.' : g[y][x]);
    // Thin the outline: an outline pixel with nothing transparent around it takes its neighbour's colour.
    let out = g.map((r, y) => r.map((c, x) => {
      if (c !== 'O') return c;
      const n = [at(x, y - 1), at(x + 1, y), at(x, y + 1), at(x - 1, y)];
      if (n.includes('.')) return c;
      return n.find(k => k !== 'O') || c;
    }));
    // Shade: skin touching the outline on its right or bottom side.
    const o = (x, y) => (y < 0 || y >= h || x < 0 || x >= w ? '.' : out[y][x]);
    out = out.map((r, y) => r.map((c, x) => (c === 'S' && (o(x + 1, y) === 'O' || o(x, y + 1) === 'O') ? 's' : c)));
    return out.map(r => r.join(''));
  }
  const FINE = {};
  for (const name of ['head', 'torso', 'arm', 'leg', 'legSquat', 'legsCross']) FINE[name] = refine(upscale(PARTS[name]));
  // Ear (fine rows 10-19, columns 0-5), drawn by hand: outline, a curl with the ear
  // opening, and a lobe. No line where it joins the head, so it reads as one shape.
  const EAR = [
    '..OOOh', '.OSSSS', 'OSsssS', 'OSsSSS', 'OSsSSS',
    'OSsMsS', 'OSssSS', 'OSSSSS', '.OSSsS', '..OOOs',
  ];
  FINE.head = FINE.head.map((r, y) => (y >= 10 && y < 10 + EAR.length ? EAR[y - 10] + r.slice(EAR[0].length) : r));
  // Fingers: little creases across the bottom of each hand.
  FINE.arm = FINE.arm.map((r, y) => (y === 12 || y === 13 ? r.slice(0, 3) + 's' + r.slice(4, 5) + 's' + r.slice(6) : r));

  // 5x5 glyphs for the language-learning speech bubble.
  const GLYPHS = [
    ['.###.', '#...#', '#####', '#...#', '#...#'],
    ['..#..', '#####', '..#..', '.####', '#.#.#'],
    ['#.#.#', '.###.', '..#..', '.###.', '#.#.#'],
    ['..#..', '#####', '.#.#.', '..#..', '##.##'],
  ];

  /* ---------- Faces: [x, y, w, h, paletteKey] relative to head ---------- */
  const EYES_OPEN = [[5, 4, 4, 3, 'W'], [11, 4, 3, 3, 'W']];
  // Half-pixel nose, below the eyes (rows 4-6) and above the mouth (row 9+):
  // a shadow down the right side of the bridge, a rounded tip, one nostril.
  const NOSE = [[11, 7, 0.5, 1, 's'], [10, 8, 1.5, 0.5, 's'], [10, 8.5, 1, 0.5, 'M']];
  const BROWS = [[5, 2, 4, 1, 'O'], [11, 2, 4, 1, 'O']];
  const FACES = {
    neutral: [...BROWS, ...EYES_OPEN, [7, 4, 2, 2, 'K'], [12, 4, 2, 2, 'K'], ...NOSE, [7, 10, 5, 1, 'M'], [8, 10, 3, 1, 'm']],
    smile: [...BROWS, ...EYES_OPEN, [7, 4, 2, 2, 'K'], [12, 4, 2, 2, 'K'], ...NOSE,
      [6, 9, 1, 1, 'M'], [7, 10, 5, 1, 'M'], [12, 9, 1, 1, 'M'], [8, 10, 3, 1, 'm'], [4, 8, 2, 1, 'P'], [13, 8, 2, 1, 'P']],
    sad: [[5, 3, 2, 1, 'O'], [7, 2, 2, 1, 'O'], [11, 2, 2, 1, 'O'], [13, 3, 2, 1, 'O'], ...EYES_OPEN,
      [6, 5, 2, 2, 'K'], [11, 5, 2, 2, 'K'], ...NOSE, [8, 10, 3, 1, 'M'], [7, 11, 1, 1, 'M'], [11, 11, 1, 1, 'M'], [5, 7, 1, 2, 'T']],
    lazy: [[5, 3, 4, 1, 'O'], [11, 3, 4, 1, 'O'], [5, 5, 4, 2, 'W'], [11, 5, 3, 2, 'W'], [5, 4, 4, 1, 'O'], [11, 4, 3, 1, 'O'],
      [7, 5, 2, 2, 'K'], [12, 5, 2, 2, 'K'], ...NOSE, [8, 10, 4, 1, 'M']],
    sleep: [[5, 3, 4, 1, 'O'], [11, 3, 4, 1, 'O'], [5, 5, 1, 1, 'O'], [6, 6, 2, 1, 'O'], [8, 5, 1, 1, 'O'],
      [11, 5, 1, 1, 'O'], [12, 6, 1, 1, 'O'], [13, 5, 1, 1, 'O'], ...NOSE, [9, 10, 2, 1, 'M']],
    calm: [...BROWS, [5, 6, 1, 1, 'O'], [6, 5, 2, 1, 'O'], [8, 6, 1, 1, 'O'], [11, 6, 1, 1, 'O'], [12, 5, 1, 1, 'O'], [13, 6, 1, 1, 'O'],
      ...NOSE, [7, 9, 1, 1, 'M'], [8, 10, 3, 1, 'M'], [11, 9, 1, 1, 'M'], [4, 8, 2, 1, 'P'], [13, 8, 2, 1, 'P']],
    effort: [[5, 2, 2, 1, 'O'], [7, 3, 2, 1, 'O'], [11, 3, 2, 1, 'O'], [13, 2, 2, 1, 'O'],
      [5, 4, 2, 1, 'O'], [7, 5, 2, 1, 'O'], [5, 6, 2, 1, 'O'], [13, 4, 2, 1, 'O'], [11, 5, 2, 1, 'O'], [13, 6, 2, 1, 'O'],
      ...NOSE, [7, 9, 5, 1, 'M'], [7, 10, 5, 1, 'W'], [7, 11, 5, 1, 'M'], [3, 2, 1, 2, 'T']],
    focus: [...BROWS, ...EYES_OPEN, [7, 5, 2, 2, 'K'], [12, 5, 2, 2, 'K'], ...NOSE, [8, 10, 3, 1, 'M']],
    talk: [...BROWS, ...EYES_OPEN, [7, 4, 2, 2, 'K'], [12, 4, 2, 2, 'K'], ...NOSE, [8, 9, 3, 3, 'm'], [8, 9, 3, 1, 'M']],
    shock: [[5, 1, 4, 1, 'O'], [11, 1, 4, 1, 'O'], ...EYES_OPEN, [7, 5, 1, 1, 'K'], [12, 5, 1, 1, 'K'], ...NOSE,
      [8, 9, 3, 3, 'm'], [9, 10, 1, 1, 'K'], [3, 2, 1, 2, 'T']],
    dizzy: [...BROWS, [5, 4, 1, 1, 'O'], [8, 4, 1, 1, 'O'], [6, 5, 2, 1, 'O'], [5, 6, 1, 1, 'O'], [8, 6, 1, 1, 'O'],
      [11, 4, 1, 1, 'O'], [13, 4, 1, 1, 'O'], [12, 5, 1, 1, 'O'], [11, 6, 1, 1, 'O'], [13, 6, 1, 1, 'O'], ...NOSE,
      [7, 10, 1, 1, 'M'], [8, 11, 1, 1, 'M'], [9, 10, 1, 1, 'M'], [10, 11, 1, 1, 'M'], [11, 10, 1, 1, 'M']],
  };
  const BLINK = [[5, 2, 4, 1, 'O'], [11, 2, 4, 1, 'O'], [5, 5, 4, 1, 'O'], [11, 5, 3, 1, 'O']];

  /* ---------- Drawing helpers ---------- */
  const cache = {};
  function transformed(name, rot = 0, flip = false, fine = false) {
    const key = name + rot + flip + fine;
    if (cache[key]) return cache[key];
    let g = (fine ? FINE : PARTS)[name].map(r => r.split(''));
    if (flip) g = g.map(r => r.slice().reverse());
    for (let i = 0; i < ((rot / 90) % 4 + 4) % 4; i++) {           // rotate 90° clockwise
      const h = g.length, w = g[0].length, n = [];
      for (let x = 0; x < w; x++) { const row = []; for (let y = h - 1; y >= 0; y--) row.push(g[y][x]); n.push(row); }
      g = n;
    }
    return (cache[key] = g);
  }
  // Positions snap to the half-pixel grid (the canvas's real pixels), so moving things glide in smaller steps.
  const snap = v => Math.round(v * SCALE) / SCALE;
  function rect(ctx, x, y, w, h, color) { ctx.fillStyle = color; ctx.fillRect(snap(x), snap(y), w, h); }
  // Unrounded rectangle, for half pixels.
  function fine(ctx, x, y, w, h, color) { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); }
  function blit(ctx, name, x, y, o = {}) {
    if (FINE[name] && !o.color) {                         // body parts: draw the fine grid
      const g = transformed(name, o.rot || 0, !!o.flip, true), x0 = snap(x), y0 = snap(y);
      for (let j = 0; j < g.length; j++) for (let i = 0; i < g[j].length; i++) {
        const c = g[j][i];
        if (c !== '.') fine(ctx, x0 + i * HALF, y0 + j * HALF, HALF, HALF, PAL[c] || c);
      }
      return;
    }
    const g = transformed(name, o.rot || 0, !!o.flip);
    for (let j = 0; j < g.length; j++) for (let i = 0; i < g[j].length; i++) {
      const c = g[j][i];
      if (c !== '.') rect(ctx, x + i, y + j, 1, 1, o.color || PAL[c] || c);
    }
  }
  function glyph(ctx, rows, x, y, color) {
    rows.forEach((r, j) => [...r].forEach((c, i) => { if (c === '#') rect(ctx, x + i, y + j, 1, 1, color); }));
  }
  // Bresenham on the half-pixel grid: steps are half as big, so slopes look smoother.
  // Each step paints two half pixels across the line, keeping it one logical pixel thick
  // without overlaps (translucent lines stay even).
  function line(ctx, x0, y0, x1, y1, color) {
    x0 = Math.round(x0 * SCALE); y0 = Math.round(y0 * SCALE); x1 = Math.round(x1 * SCALE); y1 = Math.round(y1 * SCALE);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    const flat = dx >= -dy;
    let err = dx + dy;
    ctx.fillStyle = color;
    for (let i = 0; i < 400; i++) {
      ctx.fillRect(x0 * HALF, y0 * HALF, flat ? HALF : 1, flat ? 1 : HALF);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  // A one-pixel ring traced in half pixels; each half pixel is painted once.
  function ring(ctx, cx, cy, r, color) {
    const seen = new Set(), n = Math.max(24, Math.ceil(r * SCALE * 7));
    ctx.fillStyle = color;
    for (let a = 0; a < n; a++) {
      const x = Math.round((cx + Math.cos(a / n * Math.PI * 2) * r) * SCALE), y = Math.round((cy + Math.sin(a / n * Math.PI * 2) * r) * SCALE);
      for (const [px, py] of [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]]) {
        const k = px * 4096 + py; if (seen.has(k)) continue; seen.add(k);
        ctx.fillRect(px * HALF, py * HALF, HALF, HALF);
      }
    }
  }
  // Fine-detail helpers for backgrounds: everything below is in half pixels.
  const noise2 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  // Sparse random speckles (texture), stable from frame to frame.
  // Scenes redraw every frame, so each texture is painted once and cached.
  const speckles = {};
  function speckle(ctx, x, y, w, h, color, density = 0.06, seed = 0) {
    const key = [x, y, w, h, color, density, seed].join();
    let c = speckles[key];
    if (!c) {
      c = speckles[key] = Object.assign(document.createElement('canvas'), { width: w * SCALE, height: h * SCALE });
      const g = c.getContext('2d'); g.fillStyle = color;
      for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++)
        if (noise2(i + x * SCALE + seed, j + y * SCALE) < density) g.fillRect(i, j, 1, 1);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(c, x, y, w, h);
  }
  // Soft vertical shade: a band that fades from `color` over `h` logical pixels.
  function fade(ctx, x, y, w, h, color, alpha, up = false) {
    for (let j = 0; j < h * SCALE; j++) {
      const a = alpha * (1 - j / (h * SCALE));
      ctx.fillStyle = color.replace('A', a.toFixed(3));
      ctx.fillRect(x, up ? y + h - (j + 1) * HALF : y + j * HALF, w, HALF);
    }
  }
  const wrap = (v, m) => ((v % m) + m) % m;
  const blinkAt = t => (t % 3700) < 140;
  const every = (t, ms, n = 2) => Math.floor(t / ms) % n;

  // Face rectangles at (hx, hy). Pupils get a brown iris ring and a white glint in half pixels.
  function drawFace(ctx, hx, hy, rects) {
    hx = Math.round(hx); hy = Math.round(hy);
    for (const [x, y, w, h, c] of rects) {
      if (c === 'K' && w >= 2 && h >= 2) {
        fine(ctx, hx + x, hy + y, w, h, PAL.D);
        fine(ctx, hx + x + HALF, hy + y + HALF, w - 2 * HALF, h - 2 * HALF, PAL.K);
        fine(ctx, hx + x + HALF, hy + y + HALF, HALF, HALF, PAL.W);
      } else fine(ctx, hx + x, hy + y, w, h, PAL[c]);
    }
  }

  /* ---------- Wardrobe: clothes and skin tones ----------
   * Each item draws itself in logical pixels relative to the head's top-left (hats, hair,
   * glasses) or the torso's top-left (shirts, shorts). Skin tones swap the skin colours.
   * The page picks what Buddy wears with setOutfit({ hat, glasses, shirt, pants, skin }). */
  const R = (c, x, y, w, h, col) => rect(c, x, y, w, h, col);
  const SKINS = {
    peach: { S: '#ffad60', s: '#c8843f', h: '#e0ac6a', H: '#ffe29e' },
    light: { S: '#ffd2a8', s: '#d9a57a', h: '#eec09a', H: '#fff0dc' },
    tan: { S: '#d98a4e', s: '#a8622f', h: '#c27a45', H: '#f2b47a' },
    brown: { S: '#9c5a32', s: '#6e3a1e', h: '#86492a', H: '#c58258' },
    mint: { S: '#8fdc9a', s: '#5aa86a', h: '#78c487', H: '#c8f5ce' },
  };
  const BASE_SKIN = Object.assign({}, SKINS.peach);
  // [id, slot, name, price, draw(ctx, x, y)] — price 0 = free from the start.
  const ITEMS = [
    // Hats and hair (on the head; y < 0 is above it)
    ['cap', 'hat', 'Red cap', 0, (c, x, y) => { R(c, x + 4, y - 2, 10, 1, '#e53935'); R(c, x + 3, y - 1, 12, 2, '#e53935'); R(c, x + 5, y - 2, 3, 1, '#ff8a80'); R(c, x + 13, y + 1, 5, 1, '#b71c1c'); R(c, x + 8, y - 3, 2, 1, '#b71c1c'); }],
    ['beanie', 'hat', 'Cozy beanie', 30, (c, x, y) => { R(c, x + 4, y - 3, 10, 1, '#3f6fd8'); R(c, x + 3, y - 2, 12, 2, '#3f6fd8'); for (let i = 4; i < 14; i += 2) R(c, x + i, y - 2, 1, 2, '#5a8cf0'); R(c, x + 2, y, 14, 2, '#2a4fa8'); R(c, x + 8, y - 5, 3, 2, '#ffffff'); }],
    ['spiky', 'hat', 'Spiky hair', 40, (c, x, y) => { const k = '#f57c00', d = '#c25e00'; R(c, x + 3, y - 1, 12, 2, k); R(c, x + 4, y - 3, 2, 2, k); R(c, x + 7, y - 4, 2, 3, k); R(c, x + 10, y - 3, 2, 2, k); R(c, x + 13, y - 2, 2, 2, k); R(c, x + 2, y + 1, 3, 3, d); R(c, x + 5, y + 1, 9, 1, d); }],
    ['curly', 'hat', 'Curly hair', 40, (c, x, y) => { const k = '#5d3a1a', l = '#7b4f2a'; R(c, x + 3, y - 2, 12, 3, k); for (let i = 3; i < 15; i += 3) R(c, x + i, y - 3, 2, 1, l); R(c, x + 2, y, 3, 4, k); R(c, x + 4, y - 2, 2, 1, l); R(c, x + 9, y - 1, 2, 1, l); }],
    ['bandana', 'hat', 'Pirate bandana', 60, (c, x, y) => { const k = '#d32f2f'; R(c, x + 3, y - 1, 12, 3, k); R(c, x + 4, y - 2, 10, 1, k); for (const [a, b] of [[5, -1], [9, 0], [12, -1], [7, 1], [13, 1]]) R(c, x + a, y + b, 1, 1, '#ffffff'); R(c, x, y + 1, 3, 2, k); R(c, x - 1, y + 3, 2, 2, '#b71c1c'); }],
    ['party', 'hat', 'Party hat', 50, (c, x, y) => { for (let i = 0; i < 5; i++) R(c, x + 4 + i, y - 1 - i, 10 - i * 2, 1, i % 2 ? '#ffca28' : '#ab47bc'); R(c, x + 8, y - 7, 2, 2, '#ffeb3b'); }],
    ['tophat', 'hat', 'Top hat', 90, (c, x, y) => { R(c, x + 2, y - 1, 14, 1, '#212121'); R(c, x + 4, y - 8, 10, 7, '#212121'); R(c, x + 4, y - 3, 10, 1, '#e53935'); R(c, x + 5, y - 7, 1, 3, '#424242'); }],
    ['crown', 'hat', 'Gold crown', 150, (c, x, y) => { const g = '#ffc107', d = '#c79100'; R(c, x + 4, y - 1, 10, 2, g); R(c, x + 4, y - 3, 2, 2, g); R(c, x + 8, y - 4, 2, 3, g); R(c, x + 12, y - 3, 2, 2, g); R(c, x + 4, y, 10, 1, d); R(c, x + 6, y - 1, 1, 1, '#e53935'); R(c, x + 9, y - 1, 1, 1, '#29b6f6'); R(c, x + 12, y - 1, 1, 1, '#66bb6a'); }],
    ['phones', 'hat', 'Headphones', 70, (c, x, y) => { const k = '#37474f'; R(c, x + 4, y - 2, 10, 1, k); R(c, x + 3, y - 1, 1, 2, k); R(c, x + 14, y - 1, 1, 2, k); R(c, x - 1, y + 4, 4, 5, '#26c6da'); R(c, x - 1, y + 4, 1, 5, k); R(c, x + 15, y + 4, 2, 5, '#26c6da'); }],
    // Glasses (eyes are at rows 4-6)
    ['round', 'glasses', 'Round glasses', 0, (c, x, y) => { const k = '#3b2a1a'; R(c, x + 4, y + 3, 5, 1, k); R(c, x + 4, y + 7, 5, 1, k); R(c, x + 4, y + 4, 1, 3, k); R(c, x + 8, y + 4, 1, 3, k); R(c, x + 10, y + 3, 5, 1, k); R(c, x + 10, y + 7, 5, 1, k); R(c, x + 10, y + 4, 1, 3, k); R(c, x + 14, y + 4, 1, 3, k); R(c, x + 9, y + 4, 1, 1, k); R(c, x + 2, y + 4, 2, 1, k); }],
    ['shades', 'glasses', 'Sunglasses', 40, (c, x, y) => { R(c, x + 4, y + 3, 5, 4, '#111111'); R(c, x + 10, y + 3, 5, 4, '#111111'); R(c, x + 9, y + 4, 1, 1, '#111111'); R(c, x + 2, y + 4, 2, 1, '#111111'); R(c, x + 5, y + 4, 1, 1, '#90a4ae'); R(c, x + 11, y + 4, 1, 1, '#90a4ae'); }],
    ['hearts', 'glasses', 'Heart glasses', 60, (c, x, y) => { const p = '#ff4f9a'; for (const ox of [4, 10]) { R(c, x + ox, y + 3, 2, 1, p); R(c, x + ox + 3, y + 3, 2, 1, p); R(c, x + ox, y + 4, 5, 2, p); R(c, x + ox + 1, y + 6, 3, 1, p); R(c, x + ox + 2, y + 7, 1, 1, p); R(c, x + ox + 1, y + 4, 1, 1, '#ffc1dc'); } R(c, x + 9, y + 4, 1, 1, p); R(c, x + 2, y + 4, 2, 1, p); }],
    ['stars', 'glasses', 'Star glasses', 80, (c, x, y) => { const g = '#ffd54f', d = '#f9a825'; for (const ox of [4, 10]) { R(c, x + ox + 2, y + 2, 1, 1, g); R(c, x + ox, y + 3, 5, 1, g); R(c, x + ox + 1, y + 4, 3, 2, g); R(c, x + ox, y + 6, 2, 1, d); R(c, x + ox + 3, y + 6, 2, 1, d); } R(c, x + 9, y + 4, 1, 1, d); R(c, x + 2, y + 4, 2, 1, d); }],
    // Shirts (the chest is torso rows 0-4; columns 0 and 11 are the outline)
    ['tee', 'shirt', 'Red tee', 0, (c, x, y) => shirt(c, x, y, '#e53935', '#b71c1c', () => R(c, x + 5, y + 2, 2, 1, '#ffffff'))],
    ['stripes', 'shirt', 'Sailor stripes', 40, (c, x, y) => shirt(c, x, y, '#ffffff', '#cfd8dc', () => { R(c, x + 1, y + 1, 10, 1, '#1e4fa8'); R(c, x + 1, y + 3, 10, 1, '#1e4fa8'); })],
    ['hoodie', 'shirt', 'Green hoodie', 60, (c, x, y) => shirt(c, x, y, '#43a047', '#2e7d32', () => { R(c, x + 3, y + 3, 6, 2, '#2e7d32'); R(c, x + 4, y, 1, 2, '#e0e0e0'); R(c, x + 7, y, 1, 2, '#e0e0e0'); })],
    ['star', 'shirt', 'Star tee', 50, (c, x, y) => shirt(c, x, y, '#7e57c2', '#5e35b1', () => { R(c, x + 5, y + 1, 2, 3, '#ffd54f'); R(c, x + 4, y + 2, 4, 1, '#ffd54f'); })],
    ['suit', 'shirt', 'Fancy suit', 120, (c, x, y) => shirt(c, x, y, '#263238', '#102027', () => { R(c, x + 4, y, 4, 3, '#ffffff'); R(c, x + 5, y + 1, 2, 3, '#e53935'); R(c, x + 3, y + 1, 1, 3, '#37474f'); R(c, x + 8, y + 1, 1, 3, '#37474f'); })],
    // Shorts (replace the nappy: torso rows 5-7)
    ['denim', 'pants', 'Denim shorts', 0, (c, x, y) => shorts(c, x, y, '#3f6fd8', '#2a4fa8')],
    ['redshorts', 'pants', 'Red shorts', 30, (c, x, y) => shorts(c, x, y, '#e53935', '#b71c1c')],
    ['plaid', 'pants', 'Plaid shorts', 50, (c, x, y) => { shorts(c, x, y, '#8d6e63', '#5d4037'); R(c, x + 3, y + 5, 1, 2, '#ffca28'); R(c, x + 8, y + 5, 1, 2, '#ffca28'); }],
    ['blackpants', 'pants', 'Black shorts', 40, (c, x, y) => shorts(c, x, y, '#37474f', '#212121')],
    // Skin tones
    ['peach', 'skin', 'Peach', 0], ['light', 'skin', 'Light', 0], ['tan', 'skin', 'Tan', 0], ['brown', 'skin', 'Brown', 0], ['mint', 'skin', 'Mint', 80],
  ].map(([id, slot, name, price, draw]) => ({ id, slot, name, price, draw }));
  const ITEM = Object.fromEntries(ITEMS.map(i => [i.id, i]));
  function shirt(c, x, y, col, shade, extra) {
    R(c, x + 1, y, 10, 5, col); R(c, x + 9, y, 2, 5, shade);            // body + shadow on the right
    R(c, x + 4, y, 4, 1, PAL.S);                                          // neck opening
    if (extra) extra();
  }
  function shorts(c, x, y, col, shade) { R(c, x + 1, y + 5, 10, 2, col); R(c, x + 2, y + 7, 8, 1, shade); R(c, x + 1, y + 5, 10, 1, shade); R(c, x + 5, y + 6, 1, 2, shade); }

  let outfit = {};
  function setOutfit(o) {
    outfit = Object.assign({}, o || {});
    Object.assign(PAL, SKINS[outfit.skin] || BASE_SKIN);
  }
  const worn = slot => { const it = ITEM[outfit[slot]]; return it && it.slot === slot && it.draw ? it : null; };
  // How far a worn hat reaches above the head (for the speech bubble).
  const HAT_TOP = { cap: 3, beanie: 5, spiky: 4, curly: 3, bandana: 2, party: 8, tophat: 8, crown: 4, phones: 2 };
  function drawTorsoWear(ctx, tx, ty) { const p = worn('pants'), s = worn('shirt'); if (p) p.draw(ctx, tx, ty); if (s) s.draw(ctx, tx, ty); }
  function drawHeadWear(ctx, hx, hy, animHat) {
    const g = worn('glasses'); if (g) g.draw(ctx, hx, hy);
    const h = worn('hat'); if (h && !animHat) h.draw(ctx, hx, hy);       // an animation's own hat (chef) wins
  }

  /* Draw Buddy in outfit `o` on a canvas. closet: true paints a little wardrobe room behind
   * him (48x52 logical pixels); otherwise just him on a clear background (24x40). */
  function renderOutfit(canvas, o, opts = {}) {
    const keep = outfit, closet = !!opts.closet, t = opts.t || 0;
    const lw = closet ? 48 : 24, lh = closet ? 52 : 40, k = Math.max(1, Math.floor(canvas.width / lw));
    const c = canvas.getContext('2d');
    c.imageSmoothingEnabled = false;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, canvas.width, canvas.height);
    c.setTransform(k, 0, 0, k, Math.floor((canvas.width - lw * k) / 2), Math.floor((canvas.height - lh * k) / 2));
    if (closet) {
      R(c, 0, 0, lw, 38, '#7a4a2e');                                        // back wall
      for (let x = 0; x < lw; x += 8) R(c, x, 0, 1, 38, '#6a3e25');
      R(c, 2, 4, 44, 2, '#5a3420');                                         // shelf + rail
      R(c, 3, 10, 42, 1, '#b0bec5');
      [['#e57373', 5], ['#64b5f6', 9], ['#81c784', 13], ['#ffd54f', 33], ['#ba68c8', 37], ['#4db6ac', 41]].forEach(([col, x]) => {
        R(c, x + 1, 10, 1, 2, '#90a4ae'); R(c, x - 1, 12, 4, 7, col); R(c, x - 1, 18, 4, 1, 'rgba(0,0,0,.2)');
      });
      for (const [x, col] of [[6, '#ef5350'], [10, '#42a5f5'], [36, '#ffca28'], [40, '#66bb6a']]) R(c, x, 1, 3, 3, col);   // boxes on the shelf
      R(c, 0, 38, lw, 14, '#a0673f');                                       // floor
      for (let x = 0; x < lw; x += 12) R(c, x, 38, 1, 14, '#8a5532');
      R(c, 10, 37, 28, 4, '#4dd0e1'); R(c, 12, 41, 24, 1, '#26a6b8');        // round rug under his feet
    }
    setOutfit(o);
    const ox = closet ? 16 : 4, oy = closet ? 12 : 9;
    drawCharacter(c, ox, oy, { face: opts.face || 'smile', blink: closet && blinkAt(t) });
    setOutfit(keep);
    headAt = null;
  }

  /* ---------- Edited animations (tools/animator.html) ----------
   * An edited animation is a list of frames: { t, patch }. The original animation code is
   * played at time `t` (so props and scenery stay in step) while `patch` moves or changes
   * Buddy's body parts on top of what the code does:
   *   patch = { face, body:{x,y}, head:{x,y}, torso:{x,y}, legs:{x,y},
   *             legL/legR:{x,y,grid,hide}, armL/armR:{x,y,rot,flip,hide} }
   * Edits come from js/anim-overrides.js (shipped) and, on this computer, from the editor
   * (localStorage), which wins so you can try changes before saving them to the project. */
  const OVERRIDE_KEY = 'levelup.animOverrides';
  let OVERRIDES = {};
  function loadOverrides() {
    OVERRIDES = Object.assign({}, LU.ANIM_OVERRIDES || {});
    try { Object.assign(OVERRIDES, JSON.parse(localStorage.getItem(OVERRIDE_KEY) || '{}')); } catch (e) { /* ignore */ }
  }
  loadOverrides();
  addEventListener('storage', e => { if (e.key === OVERRIDE_KEY) loadOverrides(); });   // saved in the editor tab
  let rigPatch = null;
  function drawAnim(name, c, t, face) {
    const o = OVERRIDES[name];
    if (!o || !o.frames || !o.frames.length) return ANIMS[name].draw(c, t, face);
    const fr = o.frames[Math.floor(t / (o.frameMs || 100)) % o.frames.length];
    rigPatch = fr.patch || null;
    try { ANIMS[name].draw(c, fr.t, face); } finally { rigPatch = null; }
  }

  // While exporting art, each body part goes to its own layer (see artFrame).
  let artSink = null;
  const layerFor = (ctx, part) => (artSink ? artSink(ctx, part) : ctx);

  /* ---------- Character (rig -> pixels) ---------- */
  // Origin (ox, oy) = top-left of head. Torso sits at (ox+2, oy+14).
  function drawCharacter(ctx, ox, oy, rig) {
    const P = rigPatch || {}, off = n => P[n] || {}, X = n => off(n).x || 0, Y = n => off(n).y || 0;
    ox += X('body'); oy += Y('body');
    const tx = ox + 2, ty = oy + 14 + (rig.torsoDy || 0);
    const L = rig.legL || {}, R = rig.legR || {}, lp = off('legL'), rp = off('legR');
    if (!rig.legsGrid) {
      const gl = lp.grid || L.grid || 'leg', gr = rp.grid || R.grid || 'leg';
      if (!lp.hide) blit(layerFor(ctx, 'leg L'), gl, tx + 1 + (L.dx || 0) + X('legL'), ty + 8 + (L.dy || 0) + Y('legL'));
      if (!rp.hide) blit(layerFor(ctx, 'leg R'), gr, tx + 6 + (R.dx || 0) - (gr === 'legSquat' ? 1 : 0) + X('legR'), ty + 8 + (R.dy || 0) + Y('legR')); // both feet point the way he faces
    }
    const bx = tx + X('torso'), by = ty + Y('torso');
    blit(layerFor(ctx, 'torso'), 'torso', bx, by);
    drawTorsoWear(layerFor(ctx, 'clothes'), Math.round(bx), Math.round(by));
    if (rig.legsGrid) blit(layerFor(ctx, 'legs'), rig.legsGrid, tx - 2 + X('legs'), ty + 7 + Y('legs'));

    const hx = ox + (rig.headDx || 0) + X('head'), hy = oy + (rig.headDy || 0) + Y('head');
    blit(layerFor(ctx, 'head'), 'head', hx, hy);
    const fname = P.face || rig.face;
    const f = FACES[fname] || FACES.neutral;
    const face = rig.blink && !['sleep', 'calm'].includes(fname) ? BLINK.concat(f.filter(r => r[1] >= 7 || NOSE.includes(r))) : f;
    drawFace(layerFor(ctx, 'face'), hx, hy, face);
    drawHeadWear(layerFor(ctx, 'hat & glasses'), Math.round(hx), Math.round(hy), !!rig.hat);
    const info = { tx, ty, hx, hy };
    const hatTop = rig.hat ? 8 : worn('hat') ? HAT_TOP[outfit.hat] || 3 : 1;
    if (!headAt || hy < headAt.y) headAt = { x: hx, y: hy, over: hatTop };   // topmost head this frame
    if (rig.hat) rig.hat(layerFor(ctx, 'hat & glasses'), info);
    if (rig.mid) rig.mid(layerFor(ctx, 'held item'), info);   // props between body and arms (held objects)

    const aL = rig.armL || {}, aR = rig.armR || {}, al = off('armL'), ar = off('armR');
    // Resting arms hang straight down flush against the torso: shoulders level with the top
    // of the body, sharing its outline, hands at the hips.
    if (!(al.hide ?? aL.hide)) blit(layerFor(ctx, 'arm L'), 'arm', (aL.x != null ? aL.x : tx - 3 + (aL.dx || 0)) + X('armL'), (aL.y != null ? aL.y : ty + (aL.dy || 0)) + Y('armL'),
      { rot: al.rot ?? aL.rot, flip: al.flip ?? false });
    if (!(ar.hide ?? aR.hide)) blit(layerFor(ctx, 'arm R'), 'arm', (aR.x != null ? aR.x : tx + 11 + (aR.dx || 0)) + X('armR'), (aR.y != null ? aR.y : ty + (aR.dy || 0)) + Y('armR'),
      { rot: ar.rot ?? aR.rot, flip: ar.flip ?? true });
    return info;
  }

  const STAND_X = 32, STAND_Y = FLOOR - 27, DESK_TOP = 38;

  /* ---------- Shared furniture ---------- */
  // A desk whose top surface (y 38-41) is visible, so items on it sit in front of the arms.
  function desk(ctx, top = '#c97b4a', front = '#a0522d') {
    rect(ctx, 12, DESK_TOP, 56, 4, top); rect(ctx, 12, DESK_TOP, 56, 1, '#e0a070');
    rect(ctx, 12, DESK_TOP + 4, 56, 1, '#7a3e22');
    rect(ctx, 14, DESK_TOP + 5, 52, FLOOR - DESK_TOP - 5, front);
    rect(ctx, 20, DESK_TOP + 6, 12, 1, '#7a3e22'); rect(ctx, 48, DESK_TOP + 6, 12, 1, '#7a3e22');
  }

  // Seated at a desk. mode: 'type' (both hands typing) | 'write' (right hand moves along the desk).
  function seated(ctx, t, face, o = {}) {
    const oy = STAND_Y + 1, tx = STAND_X + 2, ty = oy + 14, top = DESK_TOP;
    rect(ctx, tx - 1, ty - 2, 14, 10, '#6d4c41'); rect(ctx, tx, ty - 1, 12, 8, '#8d6e63'); // chair back
    if (o.behind) o.behind(ctx, t);
    const nod = (t % 4200) < 350 ? 1 : 0;
    let armL, armR;
    if (o.mode === 'write') {
      const p = (t % 2400) / 2400;
      armL = { x: tx - 3, y: top - 3, rot: 270 };
      armR = { x: tx + 7 + Math.round(p * 6) - 3, y: top - 3 - every(t, 140), rot: 90 };
    } else {
      const k = every(t, 170);
      armL = { x: tx - 3, y: top - 3 - k, rot: 270 };
      armR = { x: tx + 7, y: top - 3 - (1 - k), rot: 90 };
    }
    const info = drawCharacter(ctx, STAND_X, oy, { face, blink: blinkAt(t), headDy: nod, armL, armR, hat: o.hat });
    desk(ctx, o.deskTop, o.deskFront);
    if (o.front) o.front(ctx, t, Object.assign(info, { handR: armR.x, top }));
  }

  /* ---------- Desk props ---------- */
  function openBook(ctx, x, y, t, cover = '#c62828') {
    rect(ctx, x - 1, y, 14, 3, cover);
    rect(ctx, x, y, 6, 2, '#fffdf5'); rect(ctx, x + 6, y, 6, 2, '#f5f0e0');
    rect(ctx, x + 6, y, 1, 3, '#8d6e63');
    for (let i = 0; i < 2; i++) { rect(ctx, x + 1, y + i, 4, 1, i ? '#cfc6b0' : '#bdb39c'); rect(ctx, x + 8, y + i, 4, 1, i ? '#cfc6b0' : '#bdb39c'); }
    const p = (t % 3000) / 3000;                              // page turn
    if (p > 0.85) { const k = (p - 0.85) / 0.15; rect(ctx, x + 6 - Math.round(Math.sin(k * Math.PI) * 4), y - Math.round(Math.sin(k * Math.PI) * 3), 3, 2, '#ffffff'); }
  }
  function lamp(ctx, x, on = true) {
    rect(ctx, x, DESK_TOP - 1, 6, 1, '#37474f'); rect(ctx, x + 2, DESK_TOP - 9, 1, 8, '#37474f');
    rect(ctx, x, DESK_TOP - 12, 6, 3, '#ffb300'); rect(ctx, x + 1, DESK_TOP - 13, 4, 1, '#ffb300');
    if (on) { ctx.fillStyle = 'rgba(255,236,150,.18)'; ctx.beginPath(); ctx.moveTo(x, DESK_TOP - 9); ctx.lineTo(x + 6, DESK_TOP - 9); ctx.lineTo(x + 12, DESK_TOP); ctx.lineTo(x - 6, DESK_TOP); ctx.fill(); }
  }
  function mug(ctx, x, t) {
    rect(ctx, x, DESK_TOP - 3, 4, 4, '#ef5350'); rect(ctx, x + 4, DESK_TOP - 2, 1, 2, '#ef5350');
    const s = every(t, 300, 3);
    rect(ctx, x + 1 + (s % 2), DESK_TOP - 5 - s, 1, 1, 'rgba(255,255,255,.8)');
    rect(ctx, x + 2 - (s % 2), DESK_TOP - 7 - s, 1, 1, 'rgba(255,255,255,.6)');
  }
  function bookStack(ctx, x) {
    ['#1e88e5', '#43a047', '#fb8c00', '#8e24aa'].forEach((c, i) => rect(ctx, x + (i % 2), DESK_TOP - 2 - i * 2, 8, 2, c));
  }
  function monitor(ctx, x, y, w, h) {
    rect(ctx, x - 1, y - 1, w + 2, h + 2, '#263238');
    rect(ctx, x + Math.floor(w / 2) - 1, y + h + 1, 2, DESK_TOP - (y + h + 1), '#37474f');
    rect(ctx, x + Math.floor(w / 2) - 4, DESK_TOP - 1, 8, 1, '#37474f');
  }
  function cube(ctx, cx, cy, s, t, color) {
    const a = t / 900, b = 0.5 + Math.sin(t / 2000) * 0.3;
    const V = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) V.push([x, y, z]);
    const P = V.map(([x, y, z]) => {
      const X = x * Math.cos(a) - z * Math.sin(a), Z = x * Math.sin(a) + z * Math.cos(a);
      const Y = y * Math.cos(b) - Z * Math.sin(b);
      return [cx + X * s, cy + Y * s];
    });
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++)
      if (V[i].reduce((n, v, k) => n + (v !== V[j][k] ? 1 : 0), 0) === 1) line(ctx, P[i][0], P[i][1], P[j][0], P[j][1], color);
  }

  /* ---------- Painting shown on the easel (revealed pixel by pixel) ---------- */
  const PAINT_W = 14, PAINT_H = 11;
  function paintColor(x, y) {
    const dx = x - 10, dy = y - 3;
    if (dx * dx + dy * dy <= 5) return '#ffca28';
    if (y > 6 + Math.round(Math.sin(x / 2.5) * 1.5)) return y > 8 ? '#2e7d32' : '#66bb6a';
    return y < 3 ? '#64b5f6' : '#90caf9';
  }

  /* =====================================================================
   * SCENES (backgrounds / locations)
   * ===================================================================== */
  // Walls get a faint texture and soft shading, the rail a highlight, the floor planks
  // with staggered seams and wood grain, and a shadow where wall meets floor. All in half pixels.
  function room(ctx, wall, rail, floor, floorLine) {
    rect(ctx, 0, 0, W, H, wall);
    speckle(ctx, 0, 0, W, FLOOR - 16, 'rgba(0,0,0,.05)', 0.05, 1);
    speckle(ctx, 0, 0, W, FLOOR - 16, 'rgba(255,255,255,.07)', 0.04, 7);
    fade(ctx, 0, 0, W, 6, 'rgba(0,0,0,A)', 0.10);                           // ceiling shadow
    // wainscot under the rail: panels with a lit top edge and a dark bottom edge
    fine(ctx, 0, FLOOR - 15, W, 15, 'rgba(0,0,0,.05)');
    for (let x = 2; x < W; x += 13) {
      fine(ctx, x, FLOOR - 12, 10, HALF, 'rgba(0,0,0,.10)'); fine(ctx, x, FLOOR - 12, HALF, 9, 'rgba(0,0,0,.10)');
      fine(ctx, x, FLOOR - 3 - HALF, 10, HALF, 'rgba(255,255,255,.18)'); fine(ctx, x + 10 - HALF, FLOOR - 12, HALF, 9, 'rgba(255,255,255,.18)');
    }
    rect(ctx, 0, FLOOR - 16, W, 1, rail);
    fine(ctx, 0, FLOOR - 16, W, HALF, 'rgba(255,255,255,.35)'); fine(ctx, 0, FLOOR - 15, W, HALF, 'rgba(0,0,0,.15)');
    // floor planks
    rect(ctx, 0, FLOOR, W, H - FLOOR, floor);
    // The last row (y 55) is stretched down behind the diary: it only gets the plank seams,
    // which become long boards there, never a horizontal seam or speckles.
    for (let r = 0, y = FLOOR + 1; y < H; r++, y += 3) {
      if (y + 3 < H) fine(ctx, 0, y + 3 - HALF, W, HALF, 'rgba(0,0,0,.12)');
      for (let x = (r % 2) * 9 + 4; x < W; x += 18) fine(ctx, x, y, HALF, Math.min(3 - HALF, H - y), 'rgba(0,0,0,.16)');
    }
    speckle(ctx, 0, FLOOR + 1, W, H - FLOOR - 2, 'rgba(0,0,0,.08)', 0.07, 3);
    speckle(ctx, 0, FLOOR + 1, W, H - FLOOR - 2, 'rgba(255,255,255,.10)', 0.04, 9);
    rect(ctx, 0, FLOOR, W, 1, floorLine);
    fade(ctx, 0, FLOOR + 1, W, 3, 'rgba(0,0,0,A)', 0.18);                  // wall shadow on the floor
    // skirting board
    fine(ctx, 0, FLOOR - 1 - HALF, W, 1 + HALF, floorLine); fine(ctx, 0, FLOOR - 1 - HALF, W, HALF, 'rgba(255,255,255,.25)');
  }
  function windowFrame(ctx, x, y, w, h, night, frame = '#8b5524') {
    rect(ctx, x, y, w, h, frame);
    const sky = night ? ['#141c5c', '#1a237e', '#24308f'] : ['#7fbff2', '#90caf9', '#a6d5fb'];
    for (let i = 0; i < 3; i++) fine(ctx, x + 1, y + 1 + i * (h - 2) / 3, w - 2, (h - 2) / 3 + HALF, sky[i]);
    if (night) { rect(ctx, x + w - 6, y + 3, 3, 3, '#fff59d'); fine(ctx, x + w - 6, y + 3, HALF, HALF, '#141c5c'); fine(ctx, x + w - 4, y + 3 + HALF, 1, 1, '#fff9c4');
      rect(ctx, x + 3, y + 4, 1, 1, '#fff'); rect(ctx, x + 6, y + h - 5, 1, 1, '#fff'); fine(ctx, x + 2.5, y + h - 3, HALF, HALF, '#c5cae9'); }
    else { rect(ctx, x + 3, y + 3, 3, 3, '#fff59d'); fine(ctx, x + 2.5, y + 3.5, 4, 2, 'rgba(255,245,157,.35)');
      rect(ctx, x + w - 9, y + h - 6, 6, 2, '#fff'); fine(ctx, x + w - 8, y + h - 6.5, 3, HALF, '#fff'); fine(ctx, x + w - 9, y + h - 4.5, 6, HALF, '#dbeefc'); }
    // glass glare: two thin diagonal streaks
    for (let i = 0; i < 4; i++) { fine(ctx, x + 2 + i * HALF + 4, y + h - 3 - i, HALF, HALF, 'rgba(255,255,255,.35)'); fine(ctx, x + 3 + i * HALF + 4, y + h - 3 - i, HALF, HALF, 'rgba(255,255,255,.2)'); }
    rect(ctx, x + Math.floor(w / 2), y + 1, 1, h - 2, frame); rect(ctx, x + 1, y + Math.floor(h / 2), w - 2, 1, frame);
    fine(ctx, x, y, w, HALF, 'rgba(255,255,255,.25)'); fine(ctx, x, y, HALF, h, 'rgba(255,255,255,.15)');
    fine(ctx, x + 1, y + 1, w - 2, HALF, 'rgba(0,0,0,.25)');                       // inner frame shadow
    rect(ctx, x - 1, y + h, w + 2, 1, frame); fine(ctx, x - 1, y + h, w + 2, HALF, 'rgba(255,255,255,.3)');   // sill
    fine(ctx, x - 1, y + h + 1, w + 2, HALF, 'rgba(0,0,0,.15)');
  }
  function plant(ctx, x, y) {
    rect(ctx, x, y + 6, 6, 5, '#8d6e63'); rect(ctx, x - 1, y + 6, 8, 1, '#6d4c41');
    fine(ctx, x + 1, y + 7, HALF, 3.5, 'rgba(255,255,255,.2)'); fine(ctx, x + 5, y + 7, 1, 4, 'rgba(0,0,0,.18)');
    for (const [dx, dy] of [[2, 0], [0, 2], [4, 1], [1, 4], [3, 3], [5, 4], [-1, 5], [6, 2]]) {
      rect(ctx, x + dx, y + dy, 2, 2, '#43a047');
      fine(ctx, x + dx, y + dy, 1, HALF, '#66bb6a'); fine(ctx, x + dx + 1 + HALF, y + dy + 1, HALF, 1, '#2e7d32');
    }
  }
  function shelf(ctx, x, y, w) {
    rect(ctx, x, y + 6, w, 1, '#6d4c41'); fine(ctx, x, y + 6, w, HALF, '#8d6e63');
    const cs = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#00897b'];
    for (let i = 0, cx = x + 1; cx < x + w - 2; i++) {
      const bw = 2 + (i % 2), by = y + (i % 3 === 0 ? 1 : 0), bh = 6 - (i % 3 === 0 ? 1 : 0);
      rect(ctx, cx, by, bw, bh, cs[i % cs.length]);
      fine(ctx, cx, by, HALF, bh, 'rgba(255,255,255,.25)'); fine(ctx, cx + bw - HALF, by, HALF, bh, 'rgba(0,0,0,.25)');
      fine(ctx, cx, by + 1.5, bw, HALF, 'rgba(255,255,255,.45)'); fine(ctx, cx, by + bh - 1.5, bw, HALF, 'rgba(255,255,255,.3)');   // spine bands
      cx += bw + (i % 4 === 3 ? 1 : 0);
    }
  }
  // Wooden chair, side view (back on the left). x, y = top-left of the backrest.
  function chair(ctx, x, y, wood = '#8d5a36', dark = '#6d4128') {
    rect(ctx, x, y, 1.5, 14, dark); fine(ctx, x, y, HALF, 14, 'rgba(255,255,255,.2)');           // back post + back leg
    for (const r of [1.5, 4]) { rect(ctx, x + 1.5, y + r, 1, 1.5, wood); }                      // backrest slats
    rect(ctx, x, y + 7, 10, 1.5, wood); fine(ctx, x, y + 7, 10, HALF, '#b07a4e');               // seat
    fine(ctx, x, y + 8.5, 10, HALF, 'rgba(0,0,0,.25)');
    rect(ctx, x + 8.5, y + 8.5, 1.5, 5.5, dark); fine(ctx, x + 8.5, y + 8.5, HALF, 5.5, 'rgba(255,255,255,.15)');   // front leg
    fine(ctx, x + 1.5, y + 11.5, 7, HALF, dark);                                                   // stretcher
    fine(ctx, x - 1, y + 14, 12, HALF, 'rgba(0,0,0,.15)');                                         // shadow
  }
  // Round rug on the floor, centred at cx.
  function rug(ctx, cx, w, c1, c2) {
    const y = FLOOR + 1;
    fine(ctx, cx - w / 2 + 1, y, w - 2, 3.5, c1); fine(ctx, cx - w / 2, y + HALF, w, 2.5, c1);
    fine(ctx, cx - w / 2 + 2, y + 1, w - 4, HALF, c2); fine(ctx, cx - w / 2 + 2, y + 2.5, w - 4, HALF, c2);
    for (let i = cx - w / 2 + 1; i < cx + w / 2 - 1; i += 1) fine(ctx, i, y + 3.5, HALF, HALF, c2);   // fringe
  }

  const SCENES = {
    home(ctx, t, e) {
      room(ctx, e.night ? '#2e2a48' : '#f6e7cf', e.night ? '#3b3660' : '#ead5b4', e.night ? '#4a3b5c' : '#c99e72', e.night ? '#5d4a73' : '#b5875a');
      windowFrame(ctx, 5, 7, 16, 14, e.night);
      // curtains on both sides of the window, with folds
      for (const cx of [3, 20]) { fine(ctx, cx, 6, 3, 17, '#e57373'); for (let k = 0; k < 3; k++) fine(ctx, cx + HALF + k, 6, HALF, 17, k % 2 ? '#ef9a9a' : '#c62828'); }
      fine(ctx, 2, 5, 22, 1, '#6d4128'); fine(ctx, 2, 5, 22, HALF, '#8d5a36');               // curtain rod
      rect(ctx, 62, 8, 12, 14, '#8b5524'); rect(ctx, 63, 9, 10, 12, e.alert ? '#ffcdd2' : '#fff3e0');
      fine(ctx, 62, 8, 12, HALF, '#a86b3e'); fine(ctx, 63, 9, 10, HALF, 'rgba(0,0,0,.15)');
      rect(ctx, 65, 12, 2, 6, e.alert ? '#e53935' : '#ff9f43'); rect(ctx, 65, 16, 4, 2, e.alert ? '#e53935' : '#ff9f43');
      fine(ctx, 68, 21.5, 1, HALF, 'rgba(0,0,0,.2)'); fine(ctx, 67.5, 6, 1, 2, '#5d4037');      // poster nail + string
      // little shelf with a clock and books above the side table
      fine(ctx, 40, 9, 14, 1, '#8d5a36'); fine(ctx, 40, 9, 14, HALF, '#b07a4e'); fine(ctx, 41, 10, 12, HALF, 'rgba(0,0,0,.15)');
      [['#5c6bc0', 3.5], ['#26a69a', 4], ['#ffb300', 3]].forEach(([c, h], i) => { fine(ctx, 41 + i * 1.5, 9 - h, 1.5, h, c); fine(ctx, 41 + i * 1.5, 9 - h, HALF, h, 'rgba(255,255,255,.25)'); });
      fine(ctx, 47, 4.5, 4.5, 4.5, '#455a64'); fine(ctx, 47.5, 5, 3.5, 3.5, '#fffde7');
      const a = t / 6000; fine(ctx, 49, 6.5, HALF, HALF, '#263238');
      fine(ctx, 49 + Math.round(Math.cos(a) * 2.5) / 2, 6.5 + Math.round(Math.sin(a) * 2.5) / 2, HALF, HALF, '#e53935');
      // rug, chair under the window, side table with a plant on the right
      rug(ctx, 40, 30, e.night ? '#5c3a6e' : '#c0504d', e.night ? '#7d5a8e' : '#e8a87c');
      chair(ctx, 9, 32, e.night ? '#5d4a73' : '#8d5a36', e.night ? '#4a3b5c' : '#6d4128');
      rect(ctx, 62, 36, 12, 1.5, '#8d5a36'); fine(ctx, 62, 36, 12, HALF, '#b07a4e'); fine(ctx, 62, 37.5, 12, HALF, 'rgba(0,0,0,.25)');
      fine(ctx, 63, 37.5, 1.5, 8.5, '#6d4128'); fine(ctx, 71.5, 37.5, 1.5, 8.5, '#6d4128'); fine(ctx, 64.5, 42, 7, 1, '#6d4128');
      fine(ctx, 61, 46, 14, HALF, 'rgba(0,0,0,.15)');
      plant(ctx, 65, 25);
    },
    bedroom(ctx, t) {
      room(ctx, '#2b2850', '#36326a', '#3f3354', '#55466e');
      windowFrame(ctx, 58, 6, 16, 14, true);
      for (let i = 0; i < 6; i++) if (every(t + i * 700, 900) === 0) rect(ctx, 6 + i * 8, 4 + (i * 5) % 10, 1, 1, '#fffde7');
      rect(ctx, 72, 26, 5, 20, '#5d4037'); rect(ctx, 73, 22, 3, 4, '#ffe082');           // night lamp
      ctx.fillStyle = 'rgba(255,224,130,.12)'; ctx.fillRect(64, 14, 16, 32);
    },
    library(ctx, t, e) {
      room(ctx, e.night ? '#3e2c22' : '#e9d2b0', e.night ? '#4e3a2c' : '#d4b48a', '#8d5a36', '#6d4128');
      rect(ctx, 2, 4, 20, 26, '#6d4128'); rect(ctx, 58, 4, 20, 26, '#6d4128');
      for (const y of [5, 13, 21]) { shelf(ctx, 3, y, 18); shelf(ctx, 59, y, 18); }
      rect(ctx, 30, 6, 20, 2, '#6d4128'); rect(ctx, 38, 8, 4, 3, '#ffb300');             // little pendant light
    },
    office(ctx, t, e) {
      room(ctx, e.night ? '#263046' : '#dfe7ee', e.night ? '#2f3a55' : '#c7d3dd', '#78909c', '#607d8b');
      rect(ctx, 3, 4, 26, 20, '#455a64'); rect(ctx, 4, 5, 24, 18, e.night ? '#0d1b3e' : '#b3e5fc');
      [[5, 12, 5], [11, 8, 4], [16, 14, 5], [22, 10, 5]].forEach(([x, y, w]) => {
        rect(ctx, x, y, w, 23 - y, e.night ? '#1c2a4a' : '#78909c');
        for (let wy = y + 1; wy < 22; wy += 2) for (let wx = x + 1; wx < x + w - 1; wx += 2)
          if ((wx * 7 + wy * 3) % 5 !== 0) rect(ctx, wx, wy, 1, 1, e.night ? '#ffe082' : '#cfd8dc');
      });
      rect(ctx, 64, 6, 10, 10, '#37474f'); rect(ctx, 65, 7, 8, 8, '#fff');                // wall clock
      const a = t / 4000; line(ctx, 69, 11, 69 + Math.round(Math.cos(a) * 3), 11 + Math.round(Math.sin(a) * 3), '#e53935');
      rect(ctx, 69, 8, 1, 3, '#263238');
      plant(ctx, 70, 35);
    },
    studio(ctx, t, e) {
      room(ctx, e.night ? '#33304a' : '#fbf7f0', e.night ? '#3e3a58' : '#ece4d6', '#d7ccc8', '#bcaaa4');
      rect(ctx, 20, 0, 40, 3, '#90caf9'); rect(ctx, 20, 3, 40, 1, '#8d6e63');             // skylight
      ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(22, 4, 36, 26);
      rect(ctx, 3, 8, 12, 10, '#5d4037'); rect(ctx, 4, 9, 10, 8, '#ffcc80'); rect(ctx, 6, 12, 4, 4, '#ef5350');
      rect(ctx, 66, 6, 10, 13, '#5d4037'); rect(ctx, 67, 7, 8, 11, '#b2dfdb'); rect(ctx, 68, 13, 6, 4, '#26a69a');
      for (const [x, y, c] of [[10, 50, '#ef5350'], [30, 52, '#42a5f5'], [60, 49, '#ffca28'], [70, 53, '#66bb6a']]) rect(ctx, x, y, 2, 1, c);
    },
    outdoor(ctx, t, e) {
      const sky = e.night ? ['#141a3d', '#1f2756', '#2c3570', '#3a4486'] : ['#6ec0ef', '#88cdf3', '#a5daf6', '#c4e8f8'];
      sky.forEach((c, i) => rect(ctx, 0, i * 9, W, 9, c));
      if (e.night) { rect(ctx, 64, 5, 5, 5, '#fff9c4'); for (let i = 0; i < 9; i++) rect(ctx, (i * 23) % 78, (i * 11) % 26, 1, 1, '#fff'); }
      else { rect(ctx, 63, 4, 7, 7, '#fff176'); rect(ctx, 64, 3, 5, 9, '#fff176'); }
      const sp = e.speed || 0;
      for (let i = 0; i < 3; i++) {                                        // clouds
        const x = wrap(i * 31 - t * (0.002 + sp * 0.1), W + 20) - 12;
        rect(ctx, x, 6 + i * 5, 10, 2, e.night ? '#3e4a7a' : '#ffffff'); rect(ctx, x + 2, 5 + i * 5, 5, 1, e.night ? '#3e4a7a' : '#ffffff');
      }
      for (let x = 0; x < W; x++) {                                        // hills (slow parallax)
        const hx = x + t * sp * 0.2;
        const hy = 30 + Math.round(Math.sin(hx / 9) * 3 + Math.sin(hx / 4.3));
        rect(ctx, x, hy, 1, 40 - hy, e.night ? '#26442e' : '#8bc581');
      }
      rect(ctx, 0, 38, W, H - 38, e.night ? '#2e5a2a' : '#6abf4b');
      for (let i = 0; i < 4; i++) {                                        // trees (fast parallax)
        const x = wrap(i * 24 - t * sp * 0.6, W + 24) - 12;
        rect(ctx, x + 4, 30, 2, 10, '#6d4c41');
        rect(ctx, x, 22, 10, 8, e.night ? '#1b5e20' : '#388e3c'); rect(ctx, x + 2, 19, 6, 3, e.night ? '#1b5e20' : '#43a047');
      }
      rect(ctx, 0, 42, W, 7, e.night ? '#6d5a48' : '#d9b88a');                // path
      for (let i = 0; i < 6; i++) rect(ctx, wrap(i * 15 - t * sp, W + 10) - 5, 45, 4, 1, e.night ? '#5a4a3a' : '#c4a06f');
    },
    gym(ctx, t, e) {
      rect(ctx, 0, 0, W, H, '#5f6b73');
      for (let y = 0; y < FLOOR; y += 4) for (let x = (y / 4) % 2 ? 0 : 5; x < W; x += 10) rect(ctx, x, y, 9, 3, '#68757e');
      rect(ctx, 22, 4, 36, 24, '#90a4ae'); rect(ctx, 23, 5, 34, 22, '#b0bec5');            // mirror
      line(ctx, 26, 25, 34, 7, 'rgba(255,255,255,.5)');
      rect(ctx, 3, 26, 12, 20, '#37474f'); for (let y = 29; y < 45; y += 5) { rect(ctx, 2, y, 14, 1, '#263238'); rect(ctx, 4, y - 2, 3, 3, '#212121'); rect(ctx, 10, y - 2, 3, 3, '#212121'); }
      rect(ctx, 64, 8, 12, 6, '#ffeb3b'); rect(ctx, 66, 10, 8, 2, '#212121');            // sign
      rect(ctx, 0, FLOOR, W, H - FLOOR, '#263238'); rect(ctx, 0, FLOOR, W, 1, '#37474f');
    },
    zen(ctx, t, e) {
      room(ctx, e.night ? '#2d3b35' : '#e3eadb', e.night ? '#36463f' : '#cfd9c4', '#c8b48e', '#b09a72');
      for (const x of [4, 62]) { rect(ctx, x, 6, 14, 22, '#8d6e63'); rect(ctx, x + 1, 7, 12, 20, e.night ? '#4a5a50' : '#fffde7');
        rect(ctx, x + 7, 7, 1, 20, '#8d6e63'); for (let y = 12; y < 27; y += 5) rect(ctx, x + 1, y, 12, 1, '#a1887f'); }
      ctx.fillStyle = 'rgba(255,255,230,.15)'; ctx.fillRect(18, 0, 44, 46);
      plant(ctx, 26, 34); plant(ctx, 50, 34);
    },
    musicroom(ctx, t, e) {
      rect(ctx, 0, 0, W, H, e.night ? '#26163a' : '#3b2754');
      for (let y = 2; y < 40; y += 6) for (let x = (y % 12 ? 2 : 5); x < W; x += 7) { rect(ctx, x, y, 5, 5, '#4a3266'); rect(ctx, x + 1, y + 1, 3, 3, '#563c75'); }
      rect(ctx, 0, FLOOR, W, H - FLOOR, '#5d4037'); rect(ctx, 0, FLOOR, W, 1, '#795548');
      rect(ctx, 62, 32, 14, 14, '#212121'); rect(ctx, 63, 33, 12, 9, '#424242'); ring(ctx, 69, 37, 3, '#757575'); rect(ctx, 64, 43, 4, 1, '#ffb300');
      const b = every(t, 250) ? '#ff4081' : '#40c4ff'; rect(ctx, 4, 6, 14, 2, b);         // neon strip
    },
    kitchen(ctx, t, e) {
      rect(ctx, 0, 0, W, H, e.night ? '#3a4650' : '#f1f5f8');
      for (let y = 18; y < DESK_TOP; y += 4) for (let x = 0; x < W; x += 4) rect(ctx, x + 3, y, 1, 4, e.night ? '#4a5864' : '#d3e0ea'), rect(ctx, x, y + 3, 4, 1, e.night ? '#4a5864' : '#d3e0ea');
      rect(ctx, 0, 2, W, 14, '#8d6e63'); for (let x = 1; x < W; x += 16) { rect(ctx, x, 3, 15, 12, '#a1887f'); rect(ctx, x + 12, 8, 1, 3, '#5d4037'); }
      // cabinet doors: lit top edge, dark bottom, knob highlight
      for (let x = 1; x < W; x += 16) { fine(ctx, x, 3, 15, HALF, '#bcaaa4'); fine(ctx, x, 14.5, 15, HALF, '#6d4c41'); fine(ctx, x + 12, 8, HALF, 1, '#8d6e63'); }
      fine(ctx, 0, 16, W, 1, 'rgba(0,0,0,.18)');                                           // shadow under the cabinets
      windowFrame(ctx, 6, 19, 14, 12, e.night, '#78909c');
      // utensil rail with a ladle, spatula and whisk
      fine(ctx, 24, 18, 16, 1, '#90a4ae'); fine(ctx, 24, 18, 16, HALF, '#cfd8dc');
      fine(ctx, 26.5, 19, HALF, 5, '#78909c'); fine(ctx, 25.5, 24, 2.5, 2, '#78909c'); fine(ctx, 26, 24, 1.5, HALF, '#b0bec5');        // ladle
      fine(ctx, 31, 19, HALF, 4.5, '#5d4037'); fine(ctx, 30, 23.5, 2.5, 3, '#455a64');                                            // spatula
      fine(ctx, 35.5, 19, HALF, 3, '#b0bec5'); for (let k = 0; k < 3; k++) fine(ctx, 34.5 + k, 22, HALF, 4 - Math.abs(k - 1) * HALF, '#b0bec5');   // whisk
      // spice shelf with little jars
      fine(ctx, 44, 27, 14, 1, '#8d6e63'); fine(ctx, 44, 27, 14, HALF, '#a1887f');
      [['#e53935', 3], ['#fdd835', 2.5], ['#43a047', 3], ['#8d6e63', 2], ['#fb8c00', 3]].forEach(([c, h], i) => {
        const jx = 45 + i * 2.5; fine(ctx, jx, 27 - h, 2, h, c); fine(ctx, jx, 27 - h, 2, HALF, '#eceff1'); fine(ctx, jx, 27 - h + HALF, HALF, h - HALF, 'rgba(255,255,255,.35)');
      });
      // hanging pans with a shine
      for (const [x, c] of [[62, '#455a64'], [70, '#b71c1c']]) {
        rect(ctx, x + 2, 17, 1, 4, '#37474f'); rect(ctx, x, 21, 6, 4, c);
        fine(ctx, x + HALF, 21.5, 2, HALF, 'rgba(255,255,255,.35)'); fine(ctx, x, 24.5, 6, HALF, 'rgba(0,0,0,.25)');
      }
      // floor: checker tiles in half pixels
      rect(ctx, 0, FLOOR, W, H - FLOOR, '#90a4ae');
      for (let y = FLOOR; y < H - 1; y += 2) for (let x = (y - FLOOR) % 4 ? 2 : 0; x < W; x += 4) fine(ctx, x, y, 2, Math.min(2, H - 1 - y), '#a7b6be');
      fine(ctx, 0, FLOOR, W, HALF, 'rgba(0,0,0,.2)');
    },
    livingroom(ctx, t, e) {
      room(ctx, e.night ? '#3a2a3e' : '#f3e0e6', e.night ? '#4a364e' : '#e6c8d2', '#a1887f', '#8d6e63');
      for (let x = 2; x < W; x += 6) rect(ctx, x, 0, 2, FLOOR - 16, e.night ? '#40304a' : '#efd3dc');
      rect(ctx, 30, 4, 20, 14, '#5d4037'); rect(ctx, 31, 5, 18, 12, '#ffe0b2'); rect(ctx, 34, 10, 6, 6, '#81c784'); rect(ctx, 42, 8, 4, 8, '#4fc3f7');
      rect(ctx, 4, 20, 2, 26, '#5d4037'); rect(ctx, 1, 14, 8, 6, '#ffcc80');
    },
  };

  /* =====================================================================
   * ANIMATIONS — one per skill, plus idle / lazy / sleep.
   * ===================================================================== */
  const ANIMS = {
    idle: { label: 'Idle', scene: 'home', face: 'smile', draw(ctx, t, face) {
      const b = every(t, 650);
      drawCharacter(ctx, STAND_X, STAND_Y, { face, blink: blinkAt(t), headDy: b, armL: { dy: b }, armR: { dy: b } });
    } },

    lazy: { label: 'Being lazy', scene: 'livingroom', face: 'lazy', draw(ctx, t, face) { couchScene(ctx, t, face, false); } },

    sleep: { label: 'Sleeping', scene: 'bedroom', face: 'sleep', draw(ctx, t) {
      rect(ctx, 8, 26, 5, 20, '#6d4c41'); rect(ctx, 9, 27, 3, 18, '#8d6e63');
      rect(ctx, 67, 33, 5, 13, '#6d4c41'); rect(ctx, 68, 34, 3, 11, '#8d6e63');
      rect(ctx, 13, 36, 54, 6, '#eceff1'); rect(ctx, 13, 42, 54, 2, '#8d6e63');
      rect(ctx, 14, 44, 2, 2, '#5d4037'); rect(ctx, 64, 44, 2, 2, '#5d4037');
      rect(ctx, 13, 31, 11, 6, '#ffffff'); rect(ctx, 13, 36, 11, 1, '#cfd8dc');
      // character lying down: draw upright on an offscreen canvas, rotate -90°
      const off = sleepCanvas || (sleepCanvas = Object.assign(document.createElement('canvas'), { width: 20 * SCALE, height: 28 * SCALE }));
      const o = off.getContext('2d');
      o.setTransform(SCALE, 0, 0, SCALE, 0, 0);
      o.clearRect(0, 0, 20, 28);
      drawCharacter(o, 2, 0, { face: 'sleep', blink: false });
      const lc = layerFor(ctx, 'buddy (lying down)');
      lc.save(); lc.translate(13, 39); lc.rotate(-Math.PI / 2); lc.drawImage(off, 0, 0, 20, 28); lc.restore();
      const br = every(t, 900);
      rect(ctx, 27, 28 + br, 40, 14 - br, '#42a5f5'); rect(ctx, 27, 28 + br, 40, 2, '#90caf9');
      for (let x = 31; x < 67; x += 8) rect(ctx, x, 32 + br, 1, 9 - br, '#1e88e5');
      for (let i = 0; i < 3; i++) {
        const p = ((t / 1400) + i / 3) % 1;
        blit(ctx, 'z', 20 + p * 14 + i, 22 - p * 18, { color: `rgba(159,168,218,${(1 - p).toFixed(2)})` });
      }
    } },

    studying: { label: 'Studying', scene: 'library', face: 'focus', draw(ctx, t, face) {
      seated(ctx, t, face, {
        mode: 'write',
        behind: c => lamp(c, 58),
        front: (c, tt, i) => {
          openBook(c, 35, DESK_TOP, tt);
          rect(c, i.handR + 1, DESK_TOP - 1, 1, 3, '#ffee58'); rect(c, i.handR + 1, DESK_TOP + 2, 1, 1, '#f9a825'); // highlighter
          bookStack(c, 16);
          if ((tt % 5000) > 4200) { blit(c, 'bulb', STAND_X + 17, STAND_Y - 4, { color: '#ffd54f' }); }
        },
      });
    } },

    reading: { label: 'Reading', scene: 'library', face: 'focus', draw(ctx, t, face) {
      rect(ctx, 24, 24, 32, 22, '#2e7d32'); rect(ctx, 25, 25, 30, 20, '#388e3c');          // armchair
      rect(ctx, 20, 34, 6, 12, '#1b5e20'); rect(ctx, 54, 34, 6, 12, '#1b5e20');
      const oy = STAND_Y + 3, flip = (t % 3600) > 3300;
      const info = drawCharacter(ctx, STAND_X, oy, {
        face, blink: blinkAt(t), headDy: every(t, 1800),
        legL: { grid: 'legSquat', dy: -1, dx: -1 }, legR: { grid: 'legSquat', dy: -1 },
        armL: { dy: 0 }, armR: { dy: 0 },
        mid: (c, i) => {
          rect(c, i.tx, i.ty + 2 + (flip ? 1 : 0), 12, 7, '#1565c0'); rect(c, i.tx + 1, i.ty + 3 + (flip ? 1 : 0), 10, 5, '#1976d2');
          rect(c, i.tx + 3, i.ty + 4 + (flip ? 1 : 0), 6, 1, '#ffd54f');
          if (flip) rect(c, i.tx + 2, i.ty + 1, 8, 1, '#ffffff');
        },
      });
      rect(ctx, info.tx - 1, info.ty + 6, 2, 2, PAL.S); rect(ctx, info.tx + 11, info.ty + 6, 2, 2, PAL.S); // thumbs
      rect(ctx, 64, 20, 2, 26, '#5d4037'); rect(ctx, 61, 15, 8, 5, '#ffcc80');           // floor lamp
    } },

    writing: { label: 'Writing', scene: 'library', face: 'focus', draw(ctx, t, face) {
      seated(ctx, t, face, {
        mode: 'write',
        front: (c, tt, i) => {
          rect(c, 33, DESK_TOP, 16, 4, '#fffdf5');
          const p = (tt % 2400) / 2400, row = every(tt, 2400, 3);
          for (let r = 0; r < 3; r++) {
            const len = r < row ? 12 : r === row ? Math.round(p * 12) : 0;
            if (len) rect(c, 35, DESK_TOP + 1 + r, len, 1, '#546e7a');
          }
          line(c, i.handR + 1, DESK_TOP - 2, i.handR + 3, DESK_TOP + 1 + row, '#ffb300');    // pencil
          mug(c, 18, tt);
        },
      });
    } },

    languages: { label: 'Languages', scene: 'library', face: 'talk', draw(ctx, t, face) {
      const talking = every(t, 260) === 0;
      seated(ctx, t, talking && face === 'talk' ? 'talk' : (face === 'talk' ? 'smile' : face), {
        mode: 'write',
        front: (c, tt) => { openBook(c, 35, DESK_TOP, tt, '#00897b'); bookStack(c, 58); },
      });
      const g = GLYPHS[every(t, 1200, GLYPHS.length)];
      rect(ctx, 51, 4, 13, 11, '#ffffff'); rect(ctx, 50, 5, 15, 9, '#ffffff');
      rect(ctx, 50, 4, 1, 1, PAL.O); rect(ctx, 51, 15, 2, 2, '#ffffff');
      glyph(ctx, g, 55, 7, '#00897b');
    } },

    coding: { label: 'Coding', scene: 'office', face: 'focus', draw(ctx, t, face) {
      seated(ctx, t, face, {
        mode: 'type',
        behind: c => {
          monitor(c, 52, 20, 16, 12); rect(c, 52, 20, 16, 12, '#1e272e');
          const cs = ['#81c784', '#64b5f6', '#ffb74d', '#e57373', '#ba68c8', '#4dd0e1'];
          const scroll = Math.floor(t / 220);
          for (let r = 0; r < 6; r++) {
            const n = scroll + r;
            rect(c, 53 + (n % 3), 21 + r * 2, 3 + (n * 7) % 9, 1, cs[n % cs.length]);
          }
          if (every(t, 400)) rect(c, 53 + 4, 31, 2, 1, '#fff');
        },
        front: (c, tt) => { rect(c, 32, DESK_TOP + 1, 18, 2, '#37474f'); for (let x = 33; x < 49; x += 2) rect(c, x, DESK_TOP + 1, 1, 1, '#90a4ae'); mug(c, 18, tt); },
      });
    } },

    work: { label: 'Working', scene: 'office', face: 'focus', draw(ctx, t, face) {
      seated(ctx, t, face, {
        mode: 'type',
        front: (c, tt) => {
          rect(c, 50, DESK_TOP - 9, 12, 9, '#607d8b'); rect(c, 51, DESK_TOP - 8, 10, 7, '#b0bec5');
          rect(c, 55, DESK_TOP - 5, 2, 2, every(tt, 600) ? '#ffffff' : '#e3f2fd'); rect(c, 48, DESK_TOP, 16, 2, '#455a64');
          const n = 2 + every(tt, 1500, 4);
          for (let i = 0; i < n; i++) rect(c, 17 + (i % 2), DESK_TOP - 1 - i, 9, 1, i % 2 ? '#eceff1' : '#ffffff');
          mug(c, 28, tt);
        },
      });
    } },

    design3d: { label: '3D Design', scene: 'studio', face: 'focus', draw(ctx, t, face) {
      seated(ctx, t, face, {
        mode: 'write',
        behind: c => { monitor(c, 52, 18, 18, 14); rect(c, 52, 18, 18, 14, '#263238'); cube(c, 61, 25, 4, t, '#ff9f43'); },
        front: (c, tt, i) => { rect(c, 33, DESK_TOP + 1, 16, 3, '#37474f'); rect(c, 34, DESK_TOP + 1, 14, 2, '#546e7a');
          line(c, i.handR + 1, DESK_TOP - 2, i.handR + 2, DESK_TOP + 1, '#212121'); },
      });
    } },

    drawing: { label: 'Drawing', scene: 'studio', face: 'smile', draw(ctx, t, face) {
      const ox = 20, oy = STAND_Y, tx = ox + 2, ty = oy + 14;
      const cx = 47, cy = 14;
      // easel
      line(ctx, 49, 26, 44, FLOOR, '#8d6e63'); line(ctx, 58, 26, 63, FLOOR, '#8d6e63'); line(ctx, 54, 26, 54, FLOOR, '#6d4c41');
      rect(ctx, cx - 1, cy - 1, PAINT_W + 2, PAINT_H + 2, '#6d4c41'); rect(ctx, cx, cy, PAINT_W, PAINT_H, '#ffffff');
      rect(ctx, cx - 2, cy + PAINT_H + 1, PAINT_W + 4, 1, '#5d4037');
      const total = PAINT_W * PAINT_H, n = Math.floor(t / 35) % (total + 50);
      const shown = Math.min(n, total);
      for (let k = 0; k < shown; k++) { const x = k % PAINT_W, y = Math.floor(k / PAINT_W); rect(ctx, cx + x, cy + y, 1, 1, paintColor(x, y)); }
      const k = Math.min(n, total - 1), tipX = cx + (k % PAINT_W), tipY = cy + Math.floor(k / PAINT_W);
      const armY = Math.max(ty - 3, Math.min(ty + 3, tipY - 2));
      drawCharacter(ctx, ox, oy, { face, blink: blinkAt(t), armR: { x: tx + 12, y: armY, rot: 270 } });
      line(ctx, tx + 19, armY + 1, tipX - 1, tipY, '#8d6e63');
      rect(ctx, tipX - 1, tipY, 1, 1, n < total ? paintColor(k % PAINT_W, Math.floor(k / PAINT_W)) : '#8d6e63');
      // palette in the other hand
      rect(ctx, tx - 6, ty + 7, 6, 3, '#d7a86e'); rect(ctx, tx - 5, ty + 7, 1, 1, '#e53935'); rect(ctx, tx - 3, ty + 8, 1, 1, '#1e88e5'); rect(ctx, tx - 2, ty + 7, 1, 1, '#fdd835');
    } },

    running: { label: 'Running', scene: 'outdoor', speed: 0.05, face: 'smile', draw(ctx, t, face) {
      const f = every(t, 110, 4), bounce = f % 2 ? 0 : -1;
      const legs = [[-2, 0], [-1, -1], [0, -2], [-1, -1]][f];
      const arms = [[1, -1], [0, 0], [-1, 1], [0, 0]][f];
      drawCharacter(ctx, STAND_X, STAND_Y + bounce, {
        face, blink: blinkAt(t), legL: { dy: legs[0] }, legR: { dy: legs[1] }, armL: { dy: arms[0] }, armR: { dy: arms[1] },
      });
      if (f === 0 || f === 2) { rect(ctx, STAND_X - 2 + (f ? 2 : 0), FLOOR - 2, 2, 1, '#e8d5b5'); rect(ctx, STAND_X - 4, FLOOR - 3, 1, 1, '#e8d5b5'); }
      for (let k = 0; k < 3; k++) rect(ctx, wrap(k * 29 - Math.floor(t / 12), 90) - 8, 24 + k * 6, 5, 1, 'rgba(255,255,255,.6)');
    } },

    walking: { label: 'Walking', scene: 'outdoor', speed: 0.015, face: 'smile', draw(ctx, t, face) {
      const f = every(t, 280, 4);
      const legs = [[-1, 0], [0, 0], [0, -1], [0, 0]][f];
      const arms = [[1, -1], [0, 0], [-1, 1], [0, 0]][f];
      drawCharacter(ctx, STAND_X, STAND_Y - (f % 2 ? 0 : 1), {
        face, blink: blinkAt(t), legL: { dy: legs[0] }, legR: { dy: legs[1] }, armL: { dy: arms[0] }, armR: { dy: arms[1] },
      });
      const bx = wrap(90 - t / 40, 110) - 15, by = 12 + Math.round(Math.sin(t / 300) * 2), wing = every(t, 200);
      rect(ctx, bx, by, 1, 1, '#37474f'); rect(ctx, bx - 1, by - wing, 1, 1, '#37474f'); rect(ctx, bx + 1, by - wing, 1, 1, '#37474f');
    } },

    workout: { label: 'Working out', scene: 'gym', face: 'effort', draw(ctx, t, face) {
      const up = every(t, 500) === 0, oy = STAND_Y + (up ? 0 : 2), tx = STAND_X + 2, ty = oy + 14;
      rect(ctx, 18, FLOOR, 44, 1, '#4db6ac');
      if (up) {
        drawCharacter(ctx, STAND_X, oy, { face, armL: { x: tx - 8, y: ty + 1, rot: 90 }, armR: { x: tx + 12, y: ty + 1, rot: 270 } });
        blit(ctx, 'dumbbell', tx - 10, ty, { rot: 90 }); blit(ctx, 'dumbbell', tx + 19, ty, { rot: 90 });
        if (every(t, 250)) rect(ctx, STAND_X + 17, oy + 1, 1, 2, PAL.T);
      } else {
        drawCharacter(ctx, STAND_X, oy, { face, blink: blinkAt(t), legL: { grid: 'legSquat', dx: -1 }, legR: { grid: 'legSquat' } });
        blit(ctx, 'dumbbell', tx - 4, ty + 8); blit(ctx, 'dumbbell', tx + 10, ty + 8);
      }
    } },

    yoga: { label: 'Yoga', scene: 'zen', face: 'calm', draw(ctx, t, face) {
      rect(ctx, 20, FLOOR, 40, 1, '#9575cd'); rect(ctx, 20, FLOOR - 1, 40, 1, '#b39ddb');
      const tx = STAND_X + 2, ty = STAND_Y + 14, phase = every(t, 2200);
      if (phase === 0) {          // arms up, palms together
        drawCharacter(ctx, STAND_X, STAND_Y, { face, armL: { x: tx - 4, y: ty - 7, rot: 180 }, armR: { x: tx + 12, y: ty - 7, rot: 180 } });
        rect(ctx, tx + 4, STAND_Y - 3, 4, 2, PAL.S); rect(ctx, tx + 4, STAND_Y - 4, 4, 1, PAL.O);
      } else {                    // tree pose: one knee up, arms out
        drawCharacter(ctx, STAND_X, STAND_Y, { face, legR: { dy: -4, dx: 1 }, armL: { x: tx - 8, y: ty + 1, rot: 90 }, armR: { x: tx + 12, y: ty + 1, rot: 270 } });
      }
      const br = (t % 4400) / 4400;
      ring(ctx, STAND_X + 8, STAND_Y + 6, 14 + Math.sin(br * Math.PI * 2) * 2, 'rgba(149,117,205,.25)');
    } },

    meditation: { label: 'Meditating', scene: 'zen', face: 'calm', draw(ctx, t, face) {
      const float = Math.round(Math.sin(t / 700) * 1.5) - 1, oy = STAND_Y + 6 + float;
      rect(ctx, STAND_X - 1, FLOOR - 1, 18 + float, 1, 'rgba(0,0,0,.15)');
      rect(ctx, 22, FLOOR, 36, 1, '#a5d6a7');
      for (let i = 0; i < 3; i++) {
        const p = ((t / 2600) + i / 3) % 1;
        ring(ctx, STAND_X + 8, oy + 14, 6 + p * 22, `rgba(129,199,132,${(0.5 * (1 - p)).toFixed(2)})`);
      }
      drawCharacter(ctx, STAND_X, oy, { face, legsGrid: 'legsCross', armL: { dy: 2, dx: -1 }, armR: { dy: 2, dx: 1 } });
    } },

    music: { label: 'Playing music', scene: 'musicroom', face: 'smile', draw(ctx, t, face) {
      const strum = every(t, 180), tx = STAND_X + 2, ty = STAND_Y + 14;
      drawCharacter(ctx, STAND_X, STAND_Y, {
        face, blink: blinkAt(t), headDy: every(t, 360),
        armL: { x: tx - 8, y: ty, rot: 90 },
        armR: { x: tx + 8, y: ty + 2 + strum },
        mid: (c, i) => {
          line(c, i.tx + 4, i.ty + 4, i.tx - 10, i.ty - 2, '#6d4c41'); line(c, i.tx + 4, i.ty + 5, i.tx - 10, i.ty - 1, '#8d6e63');
          rect(c, i.tx - 13, i.ty - 4, 4, 3, '#4e342e');
          blit(c, 'guitar', i.tx + 3, i.ty + 2);
        },
      });
      for (let i = 0; i < 3; i++) {
        const p = ((t / 1800) + i / 3) % 1;
        blit(ctx, 'note', STAND_X + 18 + i * 3 + Math.sin(p * 6) * 2, STAND_Y + 14 - p * 20, { color: ['#ff4081', '#40c4ff', '#ffd740'][i] });
      }
    } },

    chores: { label: 'Doing chores', scene: 'home', face: 'smile', draw(ctx, t, face) {
      const sw = Math.round(Math.sin(t / 220) * 4), tx = STAND_X + 2, ty = STAND_Y + 14;
      drawCharacter(ctx, STAND_X, STAND_Y, { face, blink: blinkAt(t), armL: { dy: 1 }, armR: { dx: 1 } });
      line(ctx, tx + 12, ty - 2, tx + 17 + sw, FLOOR - 5, '#6d4c41'); line(ctx, tx + 13, ty - 2, tx + 18 + sw, FLOOR - 5, '#8d6e63');
      rect(ctx, tx + 13 + sw, FLOOR - 5, 9, 5, '#e0b050'); rect(ctx, tx + 13 + sw, FLOOR - 5, 9, 1, '#c62828');
      for (let x = 0; x < 9; x += 2) rect(ctx, tx + 13 + sw + x, FLOOR - 3, 1, 3, '#c49432');
      for (let i = 0; i < 4; i++) rect(ctx, tx + 22 + sw + i * 2, FLOOR - 1 - ((t / 90 + i) % 3), 1, 1, 'rgba(120,100,80,.6)');
      rect(ctx, 8, FLOOR - 7, 8, 7, '#42a5f5'); rect(ctx, 8, FLOOR - 7, 8, 1, '#1e88e5'); rect(ctx, 9, FLOOR - 6, 6, 1, '#bbdefb'); // bucket
    } },

    cooking: { label: 'Cooking', scene: 'kitchen', face: 'smile', draw(ctx, t, face) {
      const tx = STAND_X + 2, ty = STAND_Y + 14;
      drawCharacter(ctx, STAND_X, STAND_Y, {
        face, blink: blinkAt(t), armR: { x: tx + 12, y: ty + 2, rot: 270 },
        hat: (c, i) => {
          rect(c, i.hx + 2, i.hy - 8, 12, 5, '#ffffff'); rect(c, i.hx + 4, i.hy - 9, 8, 1, '#ffffff');   // puff
          rect(c, i.hx + 4, i.hy - 3, 9, 4, '#ffffff'); rect(c, i.hx + 4, i.hy, 9, 1, '#cfd8dc');        // band
          rect(c, i.hx + 6, i.hy - 7, 1, 3, '#eceff1'); rect(c, i.hx + 9, i.hy - 7, 1, 3, '#eceff1');
        },
      });
      // counter + stove
      rect(ctx, 0, DESK_TOP, W, 3, '#b0bec5'); rect(ctx, 0, DESK_TOP + 3, W, FLOOR - DESK_TOP - 3, '#eceff1');
      for (let x = 2; x < W; x += 13) { rect(ctx, x, DESK_TOP + 4, 12, 7, '#ffffff'); rect(ctx, x + 5, DESK_TOP + 6, 2, 1, '#90a4ae'); }
      rect(ctx, 52, DESK_TOP - 1, 14, 1, '#212121');
      if (every(t, 150)) rect(ctx, 56, DESK_TOP - 2, 6, 1, '#ff7043'); else rect(ctx, 55, DESK_TOP - 2, 8, 1, '#ffab40');
      // pan + flipping pancake
      rect(ctx, tx + 18, DESK_TOP - 4, 3, 1, '#37474f');
      rect(ctx, 54, DESK_TOP - 5, 10, 2, '#263238'); rect(ctx, 53, DESK_TOP - 6, 1, 1, '#263238'); rect(ctx, 64, DESK_TOP - 6, 1, 1, '#263238');
      const p = (t % 1500) / 1500;
      if (p < 0.55) rect(ctx, 56, DESK_TOP - 6, 6, 1, '#ffcc80');
      else { const k = (p - 0.55) / 0.45, y = DESK_TOP - 6 - Math.round(Math.sin(k * Math.PI) * 12), edge = k > 0.35 && k < 0.65;
        rect(ctx, edge ? 58 : 56, y, edge ? 2 : 6, edge ? 2 : 1, '#ffb74d'); }
      for (let i = 0; i < 2; i++) { const q = ((t / 1100) + i / 2) % 1; rect(ctx, 57 + i * 3 + Math.round(Math.sin(q * 7)), DESK_TOP - 9 - q * 10, 1, 1, `rgba(255,255,255,${(0.8 * (1 - q)).toFixed(2)})`); }
    } },

    leisure: { label: 'Chilling', scene: 'livingroom', face: 'lazy', draw(ctx, t, face) { couchScene(ctx, t, face, true); } },
  };
  let sleepCanvas = null;

  function couchScene(ctx, t, face, tv) {
    rect(ctx, 18, 26, 44, 15, '#5e35b1'); rect(ctx, 19, 27, 42, 13, '#7e57c2');
    rect(ctx, 14, 34, 8, 11, '#5e35b1'); rect(ctx, 58, 34, 8, 11, '#5e35b1');
    rect(ctx, 15, 35, 6, 9, '#9575cd'); rect(ctx, 59, 35, 6, 9, '#9575cd');
    rect(ctx, 20, 40, 40, 4, '#9575cd'); rect(ctx, 20, 44, 40, 1, '#4527a0');
    rect(ctx, 18, 45, 2, 1, '#3e2723'); rect(ctx, 60, 45, 2, 1, '#3e2723');
    const droop = (t % 3200) < 1600 ? 2 : 3, oy = STAND_Y + 4;
    const { tx, ty } = drawCharacter(ctx, STAND_X, oy, {
      face, headDy: droop, legL: { grid: 'legSquat', dy: -2, dx: -1 }, legR: { grid: 'legSquat', dy: -2 }, armL: { dy: 1 },
    });
    rect(ctx, tx + 12, ty + 7, 3, 4, '#263238');
    rect(ctx, tx + 13, ty + 8, 1, 2, every(t, 400) ? '#80deea' : '#4dd0e1');
    if (tv) {
      const tvc = ['rgba(100,181,246,.22)', 'rgba(239,83,80,.18)', 'rgba(255,241,118,.2)', 'rgba(129,199,132,.2)'][every(t, 700, 4)];
      ctx.fillStyle = tvc; ctx.fillRect(14, 16, 52, 30);
      rect(ctx, 66, 36, 10, 6, '#ef5350'); rect(ctx, 67, 35, 8, 2, '#fff8e1');          // popcorn
      for (let i = 0; i < 4; i++) rect(ctx, 67 + i * 2, 34 - (i % 2), 1, 1, '#fffde7');
    } else {
      const n = every(t, 500, 4);
      for (let i = 0; i < n; i++) rect(ctx, STAND_X + 17 + i * 3, oy - 3, 2, 2, '#8b5524');
    }
  }

  // Old pose names (saved data, custom skills) map onto the new animations.
  const ALIASES = { desk: 'studying', run: 'running', walk: 'walking' };
  const resolve = name => ANIMS[name] ? name : (ALIASES[name] && ANIMS[ALIASES[name]] ? ALIASES[name] : 'idle');

  /* ---------- Particles (level-up sparkles, penalty drops) ---------- */
  const particles = [];
  function burst(kind) {
    const colors = kind === 'up' ? ['#ffd54f', '#ff9f43', '#ffffff', '#81c784'] : ['#e53935', '#8b5524'];
    for (let i = 0; i < 26; i++) {
      particles.push({
        x: 40 + (Math.random() - 0.5) * 20, y: 30 + (Math.random() - 0.5) * 16,
        vx: (Math.random() - 0.5) * 0.9, vy: kind === 'up' ? -Math.random() * 0.9 - 0.2 : Math.random() * 0.5 + 0.1,
        life: 50 + Math.random() * 30, c: colors[i % colors.length],
      });
    }
  }
  function drawParticles(ctx) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      if (p.g) { p.vy += p.g; p.vx *= 0.96; if (p.y > FLOOR - 1 && p.vy > 0) { p.y = FLOOR - 1; p.vy *= -0.2; } }   // dust falls and settles
      p.x += p.vx; p.y += p.vy; p.life--;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      rect(ctx, p.x, p.y, p.s || 1, p.s || 1, p.c);
    }
  }

  /* =====================================================================
   * RAGDOLL — grab Buddy with the mouse/finger and throw him around.
   * ---------------------------------------------------------------------
   * Verlet physics: 7 points (head, neck, pelvis, hands, feet) joined by
   * distance constraints. Body-part sprites are drawn rotated between the
   * points. Walls, ceiling and floor bounce him back. When he comes to
   * rest he is dizzy for a moment, then stands back up.
   * Events (for sounds/speech): grab, throw(v), bonk(v), land, getup.
   * ===================================================================== */
  const RAG = {
    GRAVITY: 0.27, DAMPING: 0.992, BOUNCE: 0.55, FRICTION: 0.82, ITERATIONS: 8,
    REST_FRAMES: 70, GETUP_FRAMES: 28, GRAB_RADIUS: 10,
    MAX_THROW: 9,               // fastest release speed (logical px per frame)
  };
  /* Flying out of the room. The top of the room is open: throw Buddy up hard enough and he
   * leaves it. All the knobs are here. */
  const FLIGHT = {
    BOOST: 2.5,                 // launch: speed is multiplied by this as he leaves through the top
    GRAVITY: 0.2,               // weight in the open air (higher = heavier, shorter flights)
    AIR_DRAG: 0.998,            // speed kept per frame in the air
    PX_PER_M: 2.1,              // logical pixels per meter
    BIOME_M: 100,               // the background changes every 100 m
    CAM_M: 10,                  // the camera starts following once he is 10 m above the room
    CAM_EASE: 0.16,             // camera smoothing (0..1, higher = snappier)
    CAM_AT: 0.4,                // where he sits on screen while followed (0 = top, 1 = bottom)
    WIPE_MS: 450,               // pixel-wipe time between backgrounds
    DUST_MIN: 1.2,              // landing speed that starts kicking up dust
  };
  const listeners = [];
  const emit = (type, v) => listeners.forEach(fn => { try { fn(type, v); } catch (e) { /* ignore */ } });

  let rag = null;              // active ragdoll state, or null
  const partCanvas = {};
  function partImage(name, flip, face) {
    const key = name + flip + (face || '');
    let c = partCanvas[key];
    const g = transformed(name, 0, flip);
    // The head gets room around it for hats and headphones; padX/padY say where the head starts.
    const px = face ? 3 : 0, py = face ? 9 : 0, w = g[0].length + 2 * px, h = g.length + py;
    if (!c) { c = partCanvas[key] = Object.assign(document.createElement('canvas'), { width: w * SCALE, height: h * SCALE, padX: px, padY: py }); }
    const x = c.getContext('2d');
    x.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    x.clearRect(0, 0, w, h);
    blit(x, name, px, py, { flip });
    if (name === 'torso') drawTorsoWear(x, 0, 0);
    if (face) { drawFace(x, px, py, FACES[face]); drawHeadWear(x, px, py, false); }
    return c;
  }

  function standingPoints() {
    const ox = STAND_X, oy = STAND_Y;
    return {
      head: [ox + 8, oy + 7, 7], neck: [ox + 8, oy + 14, 2], pelvis: [ox + 8, oy + 21, 2],
      handL: [ox + 1, oy + 21, 1.5], handR: [ox + 15, oy + 21, 1.5], footL: [ox + 5, oy + 26, 1.5], footR: [ox + 11, oy + 26, 1.5],
    };
  }
  const LINKS = [['head', 'neck'], ['neck', 'pelvis'], ['head', 'pelvis'], ['neck', 'handL'], ['neck', 'handR'],
    ['pelvis', 'footL'], ['pelvis', 'footR'], ['handL', 'pelvis', 0.4], ['handR', 'pelvis', 0.4]];

  function startRagdoll() {
    const pts = {};
    for (const [k, [x, y, r]] of Object.entries(standingPoints())) pts[k] = { x, y, px: x, py: y, r };
    const links = LINKS.map(([a, b, stiff = 1]) => ({ a, b, stiff, len: Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y) }));
    rag = { pts, links, grabbed: null, still: 0, getup: 0, dizzy: 0, bonkCd: 0, mx: 0, my: 0, vx: 0, vy: 0, landed: false };
  }

  function stepRagdoll() {
    const P = rag.pts;
    let impact = 0, landV = 0, landX = 0;
    const out = P.pelvis.y < -TOP;                            // above the room, in the open air
    if (out && !rag.launched && !rag.grabbed && P.pelvis.y < P.pelvis.py) {   // just left through the open top
      rag.launched = true;
      for (const p of Object.values(P)) { p.px = p.x - (p.x - p.px) * FLIGHT.BOOST; p.py = p.y - (p.y - p.py) * FLIGHT.BOOST; }
      emit('launch');
    }
    if (!out && rag.launched && P.pelvis.y > -TOP + 4) rag.launched = false;  // back inside: next exit launches again
    for (const p of Object.values(P)) {                       // integrate
      const k = out ? FLIGHT.AIR_DRAG : RAG.DAMPING;
      const vx = (p.x - p.px) * k, vy = (p.y - p.py) * k;
      p.px = p.x; p.py = p.y;
      p.x += vx; p.y += vy + (out ? FLIGHT.GRAVITY : RAG.GRAVITY);
    }
    if (rag.grabbed) {                                        // the grabbed point follows the pointer
      const g = P[rag.grabbed];
      g.x = rag.mx; g.y = rag.my; g.px = rag.mx - rag.vx; g.py = rag.my - rag.vy;
    }
    for (let it = 0; it < RAG.ITERATIONS; it++) {
      for (const l of rag.links) {                            // keep limbs attached
        const a = P[l.a], b = P[l.b];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.001;
        const diff = (d - l.len) / d * 0.5 * l.stiff;
        const aFixed = rag.grabbed === l.a, bFixed = rag.grabbed === l.b;
        const ka = aFixed ? 0 : bFixed ? 2 : 1, kb = bFixed ? 0 : aFixed ? 2 : 1;
        a.x += dx * diff * ka; a.y += dy * diff * ka;
        b.x -= dx * diff * kb; b.y -= dy * diff * kb;
      }
      for (const [k, p] of Object.entries(P)) {               // walls, ceiling, floor
        if (rag.grabbed === k) continue;
        const vx = p.x - p.px, vy = p.y - p.py;
        if (p.y > FLOOR - p.r) {
          if (vy > landV) { landV = vy; landX = p.x; }
          p.y = FLOOR - p.r; p.py = p.y + vy * RAG.BOUNCE; p.px = p.x - vx * RAG.FRICTION; impact = Math.max(impact, Math.abs(vy));
        }
        // No ceiling: the top of the room is open (walls and floor stay solid).
        if (p.x < p.r) { p.x = p.r; p.px = p.x + vx * RAG.BOUNCE; impact = Math.max(impact, Math.abs(vx)); }
        if (p.x > W - p.r) { p.x = W - p.r; p.px = p.x + vx * RAG.BOUNCE; impact = Math.max(impact, Math.abs(vx)); }
      }
    }
    rag.dustCd = Math.max(0, (rag.dustCd || 0) - 1);
    if (landV > FLIGHT.DUST_MIN && !rag.dustCd) { dust(landX, landV); rag.dustCd = 8; }
    rag.bonkCd = Math.max(0, rag.bonkCd - 1);
    if (impact > 1.1 && rag.bonkCd === 0) { emit('bonk', impact); rag.bonkCd = 6; if (impact > 3) burstAt(P.head.x, P.head.y, 'hit'); }

    const speed = Math.max(...Object.values(P).map(p => Math.hypot(p.x - p.px, p.y - p.py)));
    rag.speed = speed;
    if (!rag.grabbed && speed < 0.12) rag.still++; else rag.still = 0;
    if (rag.still === 20 && !rag.landed) { rag.landed = true; rag.dizzy = 1; emit('land'); }
    if (rag.still >= RAG.REST_FRAMES && !rag.getup) { rag.getup = 1; emit('getup'); }
    if (rag.getup) {                                          // ease back to standing, then hand back to the animation
      const target = standingPoints(), k = rag.getup / RAG.GETUP_FRAMES;
      for (const [n, p] of Object.entries(P)) {
        p.x += (target[n][0] - p.x) * (0.08 + k * 0.4); p.y += (target[n][1] - p.y) * (0.08 + k * 0.4);
        p.px = p.x; p.py = p.y;
      }
      if (++rag.getup > RAG.GETUP_FRAMES) rag = null;
    }
  }

  function drawPart(c, img, x, y, angle, ox, oy) {
    c.save(); c.translate(Math.round(x), Math.round(y)); c.rotate(angle); c.drawImage(img, ox, oy, img.width / SCALE, img.height / SCALE); c.restore();
  }
  function drawRagdoll(c, t) {
    const P = rag.pts;
    const tdx = P.pelvis.x - P.neck.x, tdy = P.pelvis.y - P.neck.y, tl = Math.hypot(tdx, tdy) || 1;
    const ux = tdx / tl, uy = tdy / tl, px = -uy, py = ux;        // torso axis + perpendicular
    const torsoA = Math.atan2(tdy, tdx) - Math.PI / 2;
    const limb = (from, to, img, w) => drawPart(c, img, from[0], from[1], Math.atan2(to.y - from[1], to.x - from[0]) - Math.PI / 2, -Math.floor(w / 2), 0);

    const face = rag.grabbed || rag.speed > 1.5 ? 'shock' : rag.landed && !rag.getup ? 'dizzy' : rag.getup ? 'smile' : 'shock';
    limb([P.pelvis.x + px * 3, P.pelvis.y + py * 3], P.footL, partImage('leg', false), 4);
    limb([P.pelvis.x - px * 3, P.pelvis.y - py * 3], P.footR, partImage('leg', false), 4);
    drawPart(c, partImage('torso', false), P.neck.x, P.neck.y, torsoA, -6, 0);
    limb([P.neck.x + px * 5 + ux, P.neck.y + py * 5 + uy], P.handL, partImage('arm', false), 4);
    limb([P.neck.x - px * 5 + ux, P.neck.y - py * 5 + uy], P.handR, partImage('arm', true), 4);
    const headA = Math.atan2(P.head.y - P.neck.y, P.head.x - P.neck.x) + Math.PI / 2;
    const headImg = partImage('head', false, face);
    drawPart(c, headImg, P.head.x, P.head.y, headA, -8 - headImg.padX, -7 - headImg.padY);

    if (face === 'dizzy') for (let i = 0; i < 3; i++) {       // stars circling the head
      const a = t / 160 + i * 2.1;
      rect(c, P.head.x + Math.cos(a) * 9, P.head.y - 8 + Math.sin(a) * 3, 1, 1, '#ffeb3b');
    }
    if (rag.grabbed) { const g = P[rag.grabbed]; rect(c, g.x - 1, g.y - 1, 3, 3, 'rgba(255,255,255,.5)'); }
  }

  /* ---------- Pointer handling ---------- */
  function attachPointer(canvas) {
    canvas.style.touchAction = 'none';
    const toLogical = e => {
      const r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * (H + TOP + BOT) / r.height - TOP + Math.round(camY)];
    };
    let last = null;
    canvas.addEventListener('pointerdown', e => {
      const [x, y] = toLogical(e);
      if (!rag) {
        if (x < STAND_X - 8 || x > STAND_X + 24 || y < STAND_Y - 8 || y > FLOOR + 2) return;   // only when clicking on Buddy
        startRagdoll();
      }
      let best = null, bd = Infinity;
      for (const [k, p] of Object.entries(rag.pts)) { const d = Math.hypot(p.x - x, p.y - y) - p.r; if (d < bd) { bd = d; best = k; } }
      if (bd > RAG.GRAB_RADIUS) return;
      rag.grabbed = best; rag.mx = x; rag.my = y; rag.vx = rag.vy = 0; rag.getup = 0; rag.still = 0; rag.landed = false;
      last = { x, y, t: performance.now() };
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
      emit('grab');
      e.preventDefault();
    });
    canvas.addEventListener('pointermove', e => {
      const [x, y] = toLogical(e);
      if (rag && rag.grabbed) {
        const now = performance.now(), dt = Math.max(1, now - last.t) / 16.7;
        rag.vx = rag.vx * 0.5 + ((x - last.x) / dt) * 0.5; rag.vy = rag.vy * 0.5 + ((y - last.y) / dt) * 0.5;
        rag.mx = x; rag.my = y; last = { x, y, t: now };
      } else {
        const over = rag ? Object.values(rag.pts).some(p => Math.hypot(p.x - x, p.y - y) < p.r + 4)
          : x > STAND_X - 8 && x < STAND_X + 24 && y > STAND_Y - 8 && y < FLOOR + 2;
        canvas.style.cursor = over ? 'grab' : '';
      }
    });
    const release = e => {
      if (!rag || !rag.grabbed) return;
      const max = RAG.MAX_THROW, v = Math.hypot(rag.vx, rag.vy), k = v > max ? max / v : 1;
      const g = rag.pts[rag.grabbed];
      g.px = g.x - rag.vx * k; g.py = g.y - rag.vy * k;
      for (const p of Object.values(rag.pts)) {               // the rest of the body can't be faster than the throw
        const pv = Math.hypot(p.x - p.px, p.y - p.py);
        if (pv > max) { p.px = p.x - (p.x - p.px) * max / pv; p.py = p.y - (p.y - p.py) * max / pv; }
      }
      rag.grabbed = null;
      canvas.style.cursor = 'grab';
      emit('throw', v);
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* already released */ }
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
  }

  function burstAt(x, y, kind) {
    const colors = kind === 'hit' ? ['#ffffff', '#ffeb3b'] : ['#ffd54f'];
    for (let i = 0; i < 8; i++) particles.push({ x, y, vx: (Math.random() - 0.5) * 1.6, vy: (Math.random() - 0.5) * 1.6, life: 14 + Math.random() * 8, c: colors[i % colors.length] });
  }

  /* ---------- Tall stage ----------
   * Scenes are drawn on an 80x56 grid. When the canvas box on the page is
   * taller than that (phone layout), TOP extra rows are added above and the
   * wall is continued upward, so the room fills the screen. */
  let TOP = 0, cvs = null;
  // How to continue each scene upward: [source row, pattern height]. Default: stretch row 0.
  // A function draws the extra rows itself (patterned walls with objects near the top).
  const SCENE_UP = {
    studio: [31, 1],
    gym(c) {
      rect(c, 0, -TOP, W, TOP, '#5f6b73');
      for (let y = -4; y >= -TOP - 4; y -= 4) for (let x = (y / 4) % 2 ? 0 : 5; x < W; x += 10) rect(c, x, y, 9, 3, '#68757e');
    },
    musicroom(c, night) {
      rect(c, 0, -TOP, W, TOP, night ? '#26163a' : '#3b2754');
      for (let y = -4; y >= -TOP - 6; y -= 6) for (let x = 2; x < W; x += 7) { rect(c, x, y, 5, 5, '#4a3266'); rect(c, x + 1, y + 1, 3, 3, '#563c75'); }
    },
  };
  // The room is painted on its own canvas (rcvs) and then placed on the page canvas, so the
  // camera can scroll it away when Buddy flies out of the top.
  let rcvs = null, rctx = null;
  // The diary box sits over the bottom of the canvas. The room's floor peeks out 36px above
  // the box (see .diary in style.css); BOT more rows of floor continue down behind the box.
  const DIARY_PEEK = 36;
  let BOT = 0, floorKey = '';
  function fitHeight() {
    const cw = cvs.clientWidth, ch = cvs.clientHeight;
    const diaryH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--diary-h')) || 230;  // 230 = CSS fallback
    const bot = cw && diaryH > DIARY_PEEK ? Math.round((diaryH - DIARY_PEEK) * W / cw) : 0;
    const top = cw && ch ? Math.max(0, Math.round(W * ch / cw) - H - bot) : 0;
    if (top === TOP && bot === BOT && rcvs) return;
    TOP = top; BOT = bot;
    cvs.height = (H + TOP + BOT) * SCALE;                    // resets the context state
    ctx.imageSmoothingEnabled = false;
    rcvs = rcvs || document.createElement('canvas');
    rcvs.width = W * SCALE; rcvs.height = (H + TOP + BOT) * SCALE;
    rctx = rcvs.getContext('2d'); rctx.imageSmoothingEnabled = false;
  }
  // Continue the floor downward by stretching the room's last row.
  function extendDown() {
    if (!BOT) return;
    const w = W * SCALE;
    rctx.save(); rctx.setTransform(1, 0, 0, 1, 0, 0);
    rctx.drawImage(rcvs, 0, (TOP + H - 1) * SCALE, w, SCALE, 0, (TOP + H) * SCALE, w, BOT * SCALE);
    rctx.restore();
  }
  function extendUp(scene, night) {
    if (!TOP) return;
    if (typeof SCENE_UP[scene] === 'function') { SCENE_UP[scene](rctx, night); return; }
    const [row, period] = SCENE_UP[scene] || [0, 1];
    const src = (TOP + row) * SCALE, p = period * SCALE, w = W * SCALE;
    rctx.save(); rctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let y = TOP * SCALE; y > 0; y -= p) { const d = Math.max(0, y - p), h = y - d; rctx.drawImage(rcvs, 0, src + p - h, w, h, 0, d, w, h); }
    rctx.restore();
  }

  /* ---------- Camera, altitude and the sky above the room ---------- */
  let camY = 0, shake = 0, lastMeters = null;
  let biome = 0, prevBiome = 0, wipeAt = -1e9;
  const altitude = () => rag ? Math.max(0, (-TOP - rag.pts.pelvis.y) / FLIGHT.PX_PER_M) : 0;
  function updateCamera() {
    // Held in the air: the camera stays put (if it followed, the pointer would map higher and higher
    // and pull him up with it).
    if (rag && rag.grabbed) return;
    const m = altitude();
    let target = 0;
    if (m > FLIGHT.CAM_M) {                                    // keep him at CAM_AT of the screen
      const p = rag.pts.pelvis, lead = (p.y - p.py) * 4;       // look a little ahead of where he's going
      target = Math.min(0, p.y + lead + TOP - FLIGHT.CAM_AT * (H + TOP));
    }
    camY += (target - camY) * FLIGHT.CAM_EASE;
    if (Math.abs(camY) < 0.05) camY = 0;
  }

  // Landing: a burst of floor dust, bigger and wider the harder he lands, and a little screen shake.
  function dust(x, v) {
    const n = Math.min(46, Math.round(6 + v * 5)), spread = 0.4 + v * 0.22;
    const cols = ['#e8d5b5', '#d7b98e', '#c99e72', '#f3e6cc'];
    for (let i = 0; i < n; i++) {
      const dir = Math.random() < 0.5 ? -1 : 1;
      particles.push({ x: x + (Math.random() - 0.5) * 4, y: FLOOR - 1, vx: dir * Math.random() * spread * 1.6, vy: -Math.random() * spread,
        g: 0.04, life: 22 + Math.random() * 26 + v * 3, c: cols[i % cols.length], s: Math.random() < 0.3 ? 2 : 1 });
    }
    shake = Math.min(5, shake + v * 0.6);
  }

  /* The backgrounds above the room, one per 100 m. Painted in screen pixels (0..W, 0..VH);
   * `up` is how far the camera has risen, for parallax. */
  const hash = i => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  function disc(c, cx, cy, r, col) { for (let y = -r; y <= r; y++) { const w = Math.round(Math.sqrt(r * r - y * y)); rect(c, cx - w, cy + y, w * 2 + 1, 1, col); } }
  function starField(c, n, VH, up, k, t, cols = ['#ffffff']) {
    for (let i = 0; i < n; i++) {
      const x = Math.floor(hash(i) * W), y = Math.floor(wrap(hash(i + 99) * VH * 2 + up * k, VH));
      if ((i % 5) || every(t + i * 271, 900) === 0) rect(c, x, y, 1, 1, cols[i % cols.length]);
    }
  }
  function bands(c, VH, cols) { const h = Math.ceil(VH / cols.length); cols.forEach((col, i) => rect(c, 0, i * h, W, h, col)); }
  function cloud(c, x, y, w, col, shade) {
    rect(c, x, y, w, 3, col); rect(c, x + 2, y - 2, w - 6, 2, col); rect(c, x + 4, y - 3, Math.max(2, w - 12), 1, col); rect(c, x + 1, y + 3, w - 2, 1, shade);
  }
  const SKY = [
    { name: 'Sky', draw(c, t, VH, up) {
      bands(c, VH, ['#4fa9e6', '#5fb4ea', '#6ec0ef', '#88cdf3']);
      for (let i = 0; i < 4; i++) cloud(c, wrap(i * 27 + t * 0.004, W + 30) - 15, wrap(i * 41 + up * 0.35, VH + 20) - 10, 14, '#ffffff', '#e3f2fd');
      for (let i = 0; i < 3; i++) {                            // birds
        const x = wrap(t * 0.01 + i * 23, W + 20) - 10, y = wrap(i * 37 + up * 0.5, VH), f = every(t + i * 130, 200);
        rect(c, x, y + f, 1, 1, '#37474f'); rect(c, x + 1, y + 1, 1, 1, '#37474f'); rect(c, x + 2, y + f, 1, 1, '#37474f');
      }
    } },
    { name: 'Clouds', draw(c, t, VH, up) {
      bands(c, VH, ['#8fcbef', '#a5d6f3', '#bfe2f7', '#d5ecfa']);
      for (let layer = 0; layer < 3; layer++) for (let i = 0; i < 4; i++) {
        const w = 18 + layer * 8, x = wrap(i * 31 + layer * 13 + t * (0.003 + layer * 0.002), W + w) - w / 2;
        cloud(c, x, wrap(i * 29 + layer * 17 + up * (0.3 + layer * 0.25), VH + 20) - 10, w, layer === 2 ? '#ffffff' : '#f1f8fd', '#d6e9f6');
      }
    } },
    { name: 'Space', draw(c, t, VH, up) {                    // a rocket flies past
      bands(c, VH, ['#0d1030', '#141a45', '#1c2357', '#26306a']);
      starField(c, 30, VH, up, 0.15, t);
      const x = wrap(t * 0.02, W + 40) - 20, y = Math.round(VH * 0.32 + Math.sin(t / 700) * 2);
      rect(c, x, y, 12, 5, '#eceff1'); rect(c, x + 12, y + 1, 2, 3, '#e53935'); rect(c, x + 14, y + 2, 1, 1, '#e53935');
      rect(c, x + 7, y + 1, 2, 2, '#4fc3f7'); rect(c, x + 2, y - 2, 3, 2, '#e53935'); rect(c, x + 2, y + 5, 3, 2, '#e53935');
      const fl = every(t, 90);
      rect(c, x - 3 - fl, y + 1, 3 + fl, 3, '#ff9f43'); rect(c, x - 2, y + 2, 2, 1, '#fff59d');
    } },
    { name: 'Lost astronaut', draw(c, t, VH, up) {           // drifting, helmet open
      bands(c, VH, ['#0a0c26', '#0f1233', '#151a42', '#1b2150']);
      starField(c, 36, VH, up, 0.12, t);
      const x = Math.round(28 + Math.sin(t / 2600) * 14), y = Math.round(VH * 0.3 + Math.cos(t / 2100) * 5);
      rect(c, x + 13, y + 9, 10, 1, '#9e9e9e'); rect(c, x + 22, y + 10, 8, 1, '#9e9e9e');           // broken tether
      rect(c, x + 1, y + 7, 3, 7, '#b0bec5');                                                     // backpack
      rect(c, x + 3, y + 7, 9, 8, '#eceff1'); rect(c, x + 5, y + 9, 3, 2, '#90a4ae'); rect(c, x + 9, y + 9, 2, 1, '#e53935');
      rect(c, x - 1, y + 8, 4, 2, '#eceff1'); rect(c, x + 12, y + 6, 4, 2, '#eceff1');             // arms out
      rect(c, x + 4, y + 15, 3, 4, '#eceff1'); rect(c, x + 8, y + 15, 3, 3, '#eceff1');             // legs
      rect(c, x + 3, y, 9, 7, '#eceff1');                                                         // helmet
      rect(c, x + 5, y + 2, 5, 4, '#cfd8dc');                                                     // face (visor open)
      rect(c, x + 6, y + 3, 1, 1, '#37474f'); rect(c, x + 8, y + 3, 1, 1, '#37474f');               // x_x eyes
      rect(c, x + 7, y + 5, 1, 1, '#78909c');
      rect(c, x + 4, y - 2, 7, 2, '#ffb300'); rect(c, x + 5, y - 3, 5, 1, '#ffb300');                // visor flipped up
    } },
    { name: 'Meteor', draw(c, t, VH, up) {
      bands(c, VH, ['#090a20', '#0d0f2b', '#121536', '#171b42']);
      starField(c, 40, VH, up, 0.12, t);
      const k = (t % 2600) / 2600, x = Math.round(W + 12 - k * (W + 40)), y = Math.round(-8 + k * VH * 0.75);
      for (let i = 1; i < 14; i++) rect(c, x + i, y - Math.round(i * 0.6), 2, 2, i < 5 ? '#fff59d' : i < 9 ? '#ff9f43' : '#e5534b');
      disc(c, x, y, 3, '#6d4c41'); rect(c, x - 2, y - 1, 2, 2, '#8d6e63'); rect(c, x + 1, y + 1, 1, 1, '#4e342e');
    } },
    { name: 'Planets', draw(c, t, VH, up) {
      bands(c, VH, ['#07081c', '#0b0d26', '#101330', '#14183a']);
      starField(c, 40, VH, up, 0.1, t);
      const py = Math.round(VH * 0.3 + up * 0.05) % VH;
      disc(c, 56, py, 10, '#ff9f43'); rect(c, 48, py - 4, 16, 2, '#ffb74d'); rect(c, 47, py + 3, 18, 2, '#e07a1c');
      rect(c, 40, py, 33, 1, '#ffe0b2'); rect(c, 42, py + 1, 29, 1, '#d7b98e');                  // ring
      disc(c, 16, Math.round(VH * 0.62) % VH, 5, '#e5534b'); rect(c, 13, Math.round(VH * 0.62) % VH - 2, 3, 1, '#ef9a9a');
      disc(c, 30, Math.round(VH * 0.14), 2, '#4fc3f7');
    } },
    { name: 'Stars', draw(c, t, VH, up) {
      bands(c, VH, ['#04051a', '#06071f', '#080a25', '#0a0c2a']);
      starField(c, 110, VH, up, 0.2, t, ['#ffffff', '#fff59d', '#b3e5fc', '#ffffff', '#ffcdd2']);
      for (let i = 0; i < 4; i++) {                            // a few bright twinkling ones
        const x = Math.floor(hash(i + 500) * W), y = Math.floor(wrap(hash(i + 600) * VH + up * 0.25, VH)), b = every(t + i * 300, 600);
        rect(c, x, y, 1, 1, '#fff'); if (b) { rect(c, x - 1, y, 3, 1, 'rgba(255,255,255,.6)'); rect(c, x, y - 1, 1, 3, 'rgba(255,255,255,.6)'); }
      }
    } },
    { name: 'Galaxies', draw(c, t, VH, up) {
      bands(c, VH, ['#07031a', '#0c0524', '#12072e', '#180a38']);
      starField(c, 60, VH, up, 0.12, t, ['#ffffff', '#e1bee7']);
      for (const [gx, gy, r, a, cA, cB] of [[24, 0.28, 13, 1, '#ce93d8', '#f48fb1'], [60, 0.66, 9, -1, '#90caf9', '#b39ddb']]) {
        const cx = gx, cy = Math.round(VH * gy);
        for (let i = 0; i < 90; i++) {                         // two spiral arms
          const arm = i % 2, d = (i / 90) * r, ang = d * 0.55 + arm * Math.PI + a * t / 5000;
          rect(c, Math.round(cx + Math.cos(ang) * d * 1.4), Math.round(cy + Math.sin(ang) * d * 0.7), 1, 1, i % 3 ? cA : cB);
        }
        rect(c, cx - 1, cy - 1, 3, 2, '#fff8e1'); rect(c, cx, cy - 1, 1, 1, '#ffffff');
      }
    } },
    { name: 'The void', draw(c, t, VH, up) {
      rect(c, 0, 0, W, VH, '#000000');
      for (let i = 0; i < 6; i++) if (every(t + i * 977, 1700, 5) === 0) rect(c, Math.floor(hash(i + 900) * W), Math.floor(hash(i + 950) * VH), 1, 1, '#2a2a2a');
    } },
  ];
  function drawSky(c, t) {
    const VH = H + TOP + BOT, up = -camY;
    const b = Math.min(SKY.length - 1, Math.floor(altitude() / FLIGHT.BIOME_M));
    if (b !== biome) { prevBiome = biome; biome = b; wipeAt = t; }
    const k = Math.min(1, (t - wipeAt) / FLIGHT.WIPE_MS);
    c.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    if (k < 1) SKY[prevBiome].draw(c, t, VH, up);
    // Pixel wipe: the new background drops in from the top in 4-pixel steps.
    const rows = k < 1 ? Math.floor(k * VH / 4) * 4 : VH;
    c.save(); c.beginPath(); c.rect(0, 0, W, rows); c.clip();
    SKY[biome].draw(c, t, VH, up);
    c.restore();
  }

  /* ---------- Details for the extra rows above each scene ----------
   * Drawn in logical pixels with y < 0 (the band is -TOP..0). Things hang from the
   * ceiling (anchored at -TOP) or sit just above the old scene (anchored at 0), and
   * only appear when the band is tall enough for them. */
  // Where hanging things end: low enough to show below the floating header on a tall screen.
  const hang = () => Math.max(-TOP + 8, Math.round(-TOP * 0.45));
  function ceiling(c, dark, trim) { rect(c, 0, -TOP, W, 2, dark); rect(c, 0, -TOP + 2, W, 1, trim); }
  function hangLamp(c, x, len, shade, glow) {
    const y = -TOP + 3;
    rect(c, x, y, 1, len, '#5d4037');
    rect(c, x - 3, y + len, 7, 2, shade); rect(c, x - 4, y + len + 2, 9, 1, shade);
    rect(c, x - 1, y + len + 3, 3, 1, glow);
    c.fillStyle = 'rgba(255,236,170,.12)'; c.fillRect(x - 7, y + len + 3, 15, 6);
  }
  function wallFrame(c, x, y, w, h, inner) { rect(c, x, y, w, h, '#8b5524'); rect(c, x + 1, y + 1, w - 2, h - 2, inner); }
  function stringLights(c, t, y, colors) {               // a sagging string of blinking bulbs
    for (let x = 0; x < W; x++) {
      const sag = Math.round(Math.sin((x % 40) / 40 * Math.PI) * 3);
      rect(c, x, y + sag, 1, 1, '#4e342e');
      if (x % 6 === 3) rect(c, x, y + sag + 1, 1, 2, colors[(x / 6 + every(t, 600)) % colors.length | 0]);
    }
  }

  const SCENE_DECO = {
    home(c, t, e) {
      ceiling(c, e.night ? '#241f3a' : '#d9c19c', e.night ? '#3b3660' : '#ead5b4');
      if (TOP >= 14) hangLamp(c, 40, hang() + TOP - 3, '#ff9f43', '#fff59d');
      if (TOP >= 18) {                                          // shelf with a plant and books
        rect(c, 54, -7, 23, 1, '#8b5524'); rect(c, 55, -6, 1, 2, '#8b5524'); rect(c, 75, -6, 1, 2, '#8b5524');
        plant(c, 56, -18); shelf(c, 64, -13, 12);
      }
      if (TOP >= 24) {                                          // little landscape picture
        wallFrame(c, 6, -20, 13, 10, '#c8e6c9');
        rect(c, 8, -14, 3, 3, '#81c784'); rect(c, 11, -16, 3, 5, '#66bb6a'); rect(c, 14, -14, 3, 3, '#81c784'); rect(c, 15, -18, 2, 1, '#fff59d');
      }
      if (TOP >= 34) { wallFrame(c, 24, -30, 8, 8, '#fff'); rect(c, 27, -28, 1, 3, '#3b2a1a'); rect(c, 27, -26, 3, 1, '#3b2a1a'); } // clock
    },
    bedroom(c, t) {
      ceiling(c, '#211e40', '#36326a');
      for (let i = 0; i < 14; i++) {                            // glow-in-the-dark star stickers
        const x = (i * 29 + 7) % (W - 2), y = -3 - ((i * 17) % Math.max(1, TOP - 6));
        if (every(t + i * 400, 1300) === 0 || i % 3) rect(c, x, y, 1, 1, '#fff9c4');
        if (i % 4 === 0) { rect(c, x - 1, y, 3, 1, 'rgba(255,249,196,.5)'); rect(c, x, y - 1, 1, 3, 'rgba(255,249,196,.5)'); }
      }
      if (TOP >= 16) {                                          // moon mobile
        const sw = Math.round(Math.sin(t / 900));
        const y = hang();
        rect(c, 20, -TOP + 3, 1, y + TOP - 3, '#9e9e9e');
        rect(c, 18 + sw, y, 4, 5, '#fff59d'); rect(c, 20 + sw, y + 1, 2, 3, '#2b2850');
      }
    },
    library(c, t, e) {
      for (const x of [2, 58]) {                                // the bookcases go up to the ceiling
        rect(c, x, -TOP, 20, TOP + 4, '#6d4128');
        for (let y = -3; y > -TOP + 2; y -= 8) shelf(c, x + 1, y, 18);
      }
      ceiling(c, e.night ? '#2e2018' : '#c9a57a', '#6d4128');
      rect(c, 40, -TOP + 3, 1, TOP + 3, '#6d4128');            // cord of the pendant light
    },
    office(c, t, e) {
      ceiling(c, e.night ? '#1f2738' : '#c7d3dd', e.night ? '#2f3a55' : '#b0bec5');
      for (const x of [8, 50]) { rect(c, x, -TOP + 3, 22, 2, '#eceff1'); c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(x - 2, -TOP + 5, 26, 5); }
      if (TOP >= 18) { wallFrame(c, 34, -15, 12, 10, '#fffde7'); rect(c, 36, -13, 8, 1, '#90a4ae'); rect(c, 36, -11, 6, 1, '#90a4ae'); rect(c, 38, -8, 4, 2, '#ffb300'); } // certificate
      if (TOP >= 26) { rect(c, 62, -22, 14, 4, '#b0bec5'); for (let x = 63; x < 75; x += 2) rect(c, x, -21, 1, 2, '#78909c'); } // air vent
    },
    studio(c, t, e) {
      const wall = e.night ? '#33304a' : '#fbf7f0';
      rect(c, 20, 0, 40, 4, wall);                              // the skylight moves up to the ceiling
      rect(c, 0, -TOP, W, 3, '#8d6e63');
      rect(c, 20, -TOP, 40, 3, '#90caf9'); rect(c, 20, -TOP + 3, 40, 1, '#8d6e63');
      c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(22, -TOP + 4, 36, TOP + 4);
      if (TOP >= 12) stringLights(c, t, Math.max(-TOP + 7, hang() - 4), ['#ef5350', '#ffca28', '#42a5f5', '#66bb6a']);
      if (TOP >= 22) { wallFrame(c, 64, -18, 12, 12, '#ffe0b2'); rect(c, 66, -15, 4, 4, '#42a5f5'); rect(c, 70, -12, 4, 4, '#ef5350'); } // canvas on the wall
    },
    outdoor(c, t, e) {
      const deep = e.night ? ['#141a3d', '#10153a', '#0b0f2c'] : ['#6ec0ef', '#5ab4ea', '#49a6e3'];
      for (let y = -1, i = 0; y >= -TOP; y--, i++) rect(c, 0, y, W, 1, deep[Math.min(2, Math.floor(i / 14))]);
      if (e.night) {
        for (let i = 0; i < 26; i++) {
          const x = (i * 37 + 11) % W, y = -1 - ((i * 23) % Math.max(1, TOP));
          if (every(t + i * 333, 1100) === 0 || i % 4) rect(c, x, y, 1, 1, i % 5 ? '#fff' : '#fff59d');
        }
      } else {
        for (let i = 0; i < 3; i++) {                           // high clouds, slower than the low ones
          const x = wrap(i * 29 - t * 0.0012, W + 24) - 12, y = -6 - i * 11;
          if (y < -TOP + 2) continue;
          rect(c, x, y, 12, 2, '#ffffff'); rect(c, x + 3, y - 1, 6, 1, '#ffffff'); rect(c, x + 1, y + 2, 9, 1, '#e3f2fd');
        }
        for (let i = 0; i < 2; i++) {                           // birds
          const x = wrap(t * 0.008 + i * 9, W + 20) - 10, y = -10 - i * 4 + Math.round(Math.sin(t / 400 + i));
          if (y < -TOP + 1) continue;
          const up = every(t + i * 150, 220);
          rect(c, x, y + up, 1, 1, '#37474f'); rect(c, x + 1, y + 1, 1, 1, '#37474f'); rect(c, x + 2, y + up, 1, 1, '#37474f');
        }
      }
    },
    gym(c, t) {
      ceiling(c, '#4a555c', '#37474f');
      for (const x of [16, 64]) { rect(c, x, -TOP + 3, 1, 3, '#263238'); rect(c, x - 3, -TOP + 6, 7, 2, '#cfd8dc'); c.fillStyle = 'rgba(255,255,255,.1)'; c.fillRect(x - 6, -TOP + 8, 13, 8); }
      if (TOP >= 14) {                                          // pennant flags
        const y = Math.max(-TOP + 10, hang() - 4), cols = ['#ef5350', '#ffca28', '#42a5f5', '#66bb6a'];
        rect(c, 0, y, W, 1, '#263238');
        for (let x = 2, i = 0; x < W - 4; x += 7, i++) for (let r = 0; r < 4; r++) rect(c, x + r, y + 1 + r, 5 - 2 * r > 0 ? 5 - 2 * r : 1, 1, cols[i % 4]);
      }
    },
    zen(c, t, e) {
      ceiling(c, e.night ? '#24302b' : '#cfd9c4', '#8d6e63');
      for (const [x, col] of [[24, '#ef5350'], [56, '#fffde7']]) { // paper lanterns
        if (TOP < 12) break;
        const sw = Math.round(Math.sin(t / 1100 + x) * 1), len = hang() + TOP - 3 - (x > 40 ? 4 : 0);
        rect(c, x, -TOP + 3, 1, len, '#5d4037');
        const y = -TOP + 3 + len;
        rect(c, x - 2 + sw, y, 5, 1, '#5d4037'); rect(c, x - 3 + sw, y + 1, 7, 6, col); rect(c, x - 2 + sw, y + 7, 5, 1, '#5d4037');
        rect(c, x - 3 + sw, y + 3, 7, 1, 'rgba(0,0,0,.12)');
        c.fillStyle = 'rgba(255,230,160,.12)'; c.fillRect(x - 6 + sw, y, 13, 9);
      }
    },
    musicroom(c, t) {
      ceiling(c, '#1f1230', '#4a3266');
      if (TOP < 12) return;
      const y = hang();                                       // disco ball
      rect(c, 40, -TOP + 3, 1, y + TOP - 3, '#9e9e9e');
      rect(c, 37, y, 7, 7, '#bdbdbd'); rect(c, 38, y - 1, 5, 9, '#bdbdbd');
      for (let i = 0; i < 6; i++) rect(c, 37 + (i * 3 + every(t, 200, 3)) % 7, y + (i * 5) % 7, 1, 1, '#ffffff');
      const beam = every(t, 250) ? 'rgba(255,64,129,.12)' : 'rgba(64,196,255,.12)';
      c.fillStyle = beam;
      for (let r = 0; r < 18; r++) { c.fillRect(30 - r, y + 7 + r, 3, 1); c.fillRect(48 + r, y + 7 + r, 3, 1); }
    },
    kitchen(c, t, e) {
      ceiling(c, e.night ? '#2c363e' : '#d3e0ea', '#8d6e63');
      if (TOP >= 12) {                                          // pot rack with pans
        const y = hang();
        rect(c, 12, y, 56, 1, '#5d4037'); rect(c, 12, -TOP + 3, 1, y + TOP - 3, '#5d4037'); rect(c, 67, -TOP + 3, 1, y + TOP - 3, '#5d4037');
        for (const [x, col] of [[18, '#455a64'], [30, '#b71c1c'], [44, '#455a64'], [56, '#ef6c00']]) {
          rect(c, x + 2, y + 1, 1, 2, '#37474f'); rect(c, x, y + 3, 5, 4, col); rect(c, x + 2, y + 7, 1, 2, '#37474f');
        }
      }
    },
    livingroom(c, t, e) {
      ceiling(c, e.night ? '#2c2030' : '#e6c8d2', '#8d6e63');
      if (TOP >= 10) {                                          // ceiling fan
        const y = hang(), f = every(t, 140);
        rect(c, 40, -TOP + 3, 1, y + TOP - 3, '#5d4037'); rect(c, 38, y, 5, 2, '#8d6e63');
        if (f) { rect(c, 28, y, 10, 1, '#a1887f'); rect(c, 43, y + 1, 10, 1, '#a1887f'); }
        else { rect(c, 30, y + 1, 8, 1, '#a1887f'); rect(c, 43, y, 8, 1, '#a1887f'); }
      }
      if (TOP >= 18) for (const [x, col] of [[8, '#ffcc80'], [64, '#b39ddb']]) { wallFrame(c, x, -14, 9, 9, col); rect(c, x + 3, -11, 3, 3, '#fff'); }
    },
  };

  /* ---------- Loop ---------- */
  let ctx, current = { pose: 'idle', face: 'neutral', alert: false }, preview = null, showing = 'idle';
  const SHOWCASE_MS = 3500;
  const CYCLE_MS = 5000;                     // each activity's turn when an entry has several
  const SHOWCASE = Object.keys(ANIMS).filter(k => !['idle', 'lazy'].includes(k));

  // Where Buddy's head is on the page, so the speech bubble can sit above it.
  // drawCharacter records the head (logical pixels, room coordinates) each frame.
  let headAt = null, headSent = null;
  function trackHead(cam) {
    let x, y;
    if (rag) { x = rag.pts.head.x; y = rag.pts.head.y - 9; }
    else if (headAt) { x = headAt.x + 5; y = headAt.y - headAt.over; }
    else { x = STAND_X + 6; y = STAND_Y - 1; }
    const cw = cvs.clientWidth, ch = cvs.clientHeight, rows = H + TOP + BOT;
    if (!cw || !ch) return;
    const k = Math.max(cw / W, ch / rows);                    // object-fit: cover, anchored at the bottom
    const px = (cw - W * k) / 2 + x * k, py = ch - rows * k + (TOP + y - cam) * k;
    // Small bobs don't move the bubble; flying always does.
    if (!rag && headSent && Math.abs(py - headSent.y) < 8 && Math.abs(px - headSent.x) < 8) return;
    headSent = { x: Math.round(px), y: Math.round(py) };
    emit('head', headSent);
  }

  function init(canvas) {
    canvas.width = W * SCALE; canvas.height = H * SCALE;
    cvs = canvas;
    ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    attachPointer(canvas);
    const frame = t => {
      const s = preview || current;
      // "showcase": play every skill animation in turn (SHOWCASE_MS each) with its own default face.
      // A list of poses (an entry with several activities) takes turns the same way, CYCLE_MS each.
      const showAll = s.pose === 'showcase';
      const list = showAll ? SHOWCASE : Array.isArray(s.pose) && s.pose.length > 1 ? s.pose.map(resolve) : null;
      const show = !!list, turnMs = showAll ? SHOWCASE_MS : CYCLE_MS;
      const name = list ? list[Math.floor(t / turnMs) % list.length] : resolve(Array.isArray(s.pose) ? s.pose[0] : s.pose);
      const anim = ANIMS[name], face = showAll || !FACES[s.face] ? anim.face : s.face;
      headAt = null;
      showing = name;
      const hr = new Date().getHours(), night = hr < 6 || hr >= 20;
      fitHeight();
      // 1. The room, on its own canvas.
      rctx.setTransform(SCALE, 0, 0, SCALE, 0, TOP * SCALE);   // logical pixels; the band above is y < 0
      rctx.clearRect(0, -TOP, W, H + TOP + BOT);
      const env = { night, alert: s.alert, speed: rag ? 0 : anim.speed || 0 };
      SCENES[anim.scene](rctx, t, env);
      extendUp(anim.scene, night);
      extendDown();
      if (TOP && SCENE_DECO[anim.scene]) SCENE_DECO[anim.scene](rctx, t, env);
      if (night && anim.scene !== 'bedroom') { rctx.fillStyle = 'rgba(20,10,50,.15)'; rctx.fillRect(0, -TOP, W, H + TOP + BOT); }
      // Hand the floor's last row to the page, which continues it down behind the rest of Home.
      const fk = anim.scene + night;
      if (fk !== floorKey) {
        floorKey = fk;
        const f = document.createElement('canvas'); f.width = W; f.height = 1;
        f.getContext('2d').drawImage(rcvs, 0, (TOP + H + BOT - 1) * SCALE, W * SCALE, 1, 0, 0, W, 1);
        emit('floor', f.toDataURL());
      }
      // 2. Physics, then the camera follows him up.
      if (rag) stepRagdoll();
      updateCamera();
      shake *= 0.82; if (shake < 0.1) shake = 0;
      const sx = shake ? Math.round((Math.random() - 0.5) * shake) : 0, sy = shake ? Math.round((Math.random() - 0.5) * shake) : 0;
      // 3. Page canvas: the sky (only while the room is scrolled away), the room, then Buddy.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      const cam = Math.round(camY);
      if (cam < 0) drawSky(ctx, t);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(rcvs, sx * SCALE, (sy - cam) * SCALE);
      ctx.setTransform(SCALE, 0, 0, SCALE, sx * SCALE, (TOP - cam + sy) * SCALE);
      if (rag) drawRagdoll(ctx, t); else drawAnim(name, ctx, t, face);
      if (show) {                                              // quick fade between animations
        const k = (t % turnMs) / turnMs, edge = Math.min(k, 1 - k) * turnMs;
        if (edge < 180) { ctx.fillStyle = `rgba(251,241,223,${(1 - edge / 180).toFixed(2)})`; ctx.fillRect(0, -TOP + cam, W, H + TOP + BOT); }
      }
      drawParticles(ctx);
      trackHead(cam);
      // The altitude counter (shown by the page) changes once per whole meter.
      const m = rag && rag.pts.pelvis.y < -TOP ? Math.floor(altitude()) : null;
      if (m !== lastMeters) { lastMeters = m; emit('altitude', m == null ? null : { m, zone: SKY[Math.min(SKY.length - 1, Math.floor(m / FLIGHT.BIOME_M))].name }); }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /* ---------- Art export + animation editor support ----------
   * Same drawing code as the game, at the canvas's real resolution (W*SCALE x H*SCALE: one
   * pixel = the finest pixel Buddy uses). A frame comes apart into transparent layers:
   * the empty scene, the props, and Buddy split into body parts (bottom to top). */
  function artCanvas(w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    return [c, g];
  }
  // opts: { night, patch, outfit } (outfit null = clean: no clothes, base skin)
  function artFrame(name, t, opts = {}) {
    name = resolve(name);
    const anim = ANIMS[name], keepOutfit = outfit;
    setOutfit(opts.outfit || null);
    const [bg, b] = artCanvas(W * SCALE, H * SCALE);
    SCENES[anim.scene](b, t, { night: !!opts.night, alert: false, speed: anim.speed || 0 });
    if (opts.night && anim.scene !== 'bedroom') { b.fillStyle = 'rgba(20,10,50,.15)'; b.fillRect(0, 0, W, H); }
    const [props, pctx] = artCanvas(W * SCALE, H * SCALE);
    const parts = [];
    artSink = (ctx, part) => {
      if (ctx !== pctx) return ctx;                                 // e.g. the off-screen canvas of the sleeping pose
      let l = parts.find(p => p.name === part);
      if (!l) { const [c, g] = artCanvas(W * SCALE, H * SCALE); g.setTransform(ctx.getTransform()); l = { name: part, canvas: c, ctx: g }; parts.push(l); }
      return l.ctx;
    };
    rigPatch = opts.patch || null;
    try { anim.draw(pctx, t, opts.face || anim.face); }
    finally { artSink = null; rigPatch = null; setOutfit(keepOutfit); headAt = null; }
    const [buddy, bc] = artCanvas(W * SCALE, H * SCALE);
    bc.setTransform(1, 0, 0, 1, 0, 0); parts.forEach(p => bc.drawImage(p.canvas, 0, 0));
    return { bg, props, buddy, parts: parts.map(({ name, canvas }) => ({ name, canvas })), scene: anim.scene, label: anim.label };
  }
  // Body parts and small props on their own, plus clean Buddy standing in every face.
  function artParts() {
    const keep = outfit; setOutfit(null);
    const out = [];
    for (const name of Object.keys(FINE)) {
      const g = FINE[name], [c, x] = artCanvas(g[0].length, g.length);
      blit(x, name, 0, 0); out.push({ kind: 'part', name, canvas: c });
    }
    for (const name of ['dumbbell', 'guitar', 'z', 'note', 'bulb']) {
      const g = PARTS[name], [c, x] = artCanvas(g[0].length * SCALE, g.length * SCALE);
      blit(x, name, 0, 0, /#/.test(g.join('')) ? { color: '#37474f' } : {}); out.push({ kind: 'prop', name, canvas: c });
    }
    for (const face of Object.keys(FACES)) {
      const [c, x] = artCanvas(24 * SCALE, 34 * SCALE);
      drawCharacter(x, 4, 6, { face }); out.push({ kind: 'face', name: face, canvas: c });
    }
    setOutfit(keep); headAt = null;
    return out;
  }
  // The editor saves here; the game picks it up on the next frame.
  function setOverride(name, data) {
    let all = {};
    try { all = JSON.parse(localStorage.getItem(OVERRIDE_KEY) || '{}'); } catch (e) { /* ignore */ }
    if (data) all[name] = data; else delete all[name];
    try { localStorage.setItem(OVERRIDE_KEY, JSON.stringify(all)); } catch (e) { /* ignore */ }
    loadOverrides();
  }

  return {
    artFrame, artParts, setOverride, overrides: () => JSON.parse(JSON.stringify(OVERRIDES)), localOverrides: () => { try { return JSON.parse(localStorage.getItem(OVERRIDE_KEY) || '{}'); } catch (e) { return {}; } },
    SCENES: Object.keys(SCENES), SIZE: { w: W * SCALE, h: H * SCALE, scale: SCALE }, ARM_ROTS: [0, 90, 180, 270], LEG_GRIDS: ['leg', 'legSquat'],
    init,
    set(pose, face, alert) { current = { pose, face, alert: !!alert }; },
    preview(pose, face) { preview = pose ? { pose, face, alert: false } : null; },
    burst,
    on: fn => { listeners.push(fn); floorKey = ''; },     // a new listener gets the current floor next frame
    isRagdoll: () => !!rag,
    has: name => !!ANIMS[name],
    resolve,
    label: name => name === 'showcase' ? 'Showing off'
      : Array.isArray(name) ? name.map(n => ANIMS[resolve(n)].label).join(' / ') : ANIMS[resolve(name)].label,
    showing: () => showing,
    // Wardrobe: the item list, what Buddy wears, and a picture of him in any outfit.
    items: () => ITEMS.map(({ id, slot, name, price }) => ({ id, slot, name, price })),
    setOutfit,
    renderOutfit,
    defaultFace: name => ANIMS[resolve(name)].face,
    POSES: Object.keys(ANIMS),
    FACES: Object.keys(FACES),
  };
})();
