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
 * itself is SCALE (6) times larger. Scenes, props and clothes draw in
 * logical and half pixels (GRID = 2, HALF); Buddy's body parts and face
 * draw in third pixels, the same size as the pixels of the HD kitchen
 * pictures, made automatically from his half-pixel art (see thirdOf).
 * ===================================================================== */
LU.Sprite = (function () {
  const W = 80, H = 56, FLOOR = 46;
  const SCALE = 6, GRID = 2, HALF = 1 / GRID, THIRD = 1 / 3;   // canvas pixels per game pixel; the scenes' half-pixel grid; Buddy's third-pixel grid
  // Home shows a little more than the room: SIDE extra columns of wall and floor on each side.
  // Room coordinates stay 0..W; backgrounds paint from X0 to X1 (VW wide), and Buddy's walls are X0 / X1.
  const SIDE = 8, VW = W + 2 * SIDE, X0 = -SIDE, X1 = W + SIDE;
  // First x of a repeating pattern (start a, step s) at or left of X0, so it lines up with the room's.
  const from = (a, s) => a - s * Math.ceil((a - X0) / s);

  // Palette sampled from the reference character (+ a few prop colours).
  const PAL = {
    O: '#8b5524', S: '#ffad60', s: '#c8843f', h: '#e0ac6a', H: '#ffe29e',
    W: '#ffffff', K: '#000000', M: '#a86b3e', m: '#8a5a32',
    d: '#e0e0e0', b: '#b0bec5', B: '#78909c', N: '#455a64',
    P: '#ff8a80', T: '#7fc8ff', G: '#90a4ae', g: '#cfd8dc',
    R: '#d84315', r: '#ff7043', D: '#4e2a12',
    L: '#ffc47e',                                          // lit skin edge (top-left)
    X: '#e53935', x: '#b71c1c', Y: '#ff8a80', Z: '#6b0f0f', // sleeve colours, set by setOutfit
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
  // Head, torso, arms and legs are traced pixel for pixel from the reference Buddy
  // (fine grid, so 2 columns = 1 game pixel). The face is drawn on top by drawFace.
  FINE.head = [
    '.........sssssssssssssssssssO...', '.......ssssssssssssssssssssssOO.', '.......sshSSSSSSSSSSSSSSSSSSSsO.',
    '.....sshhSSSSSSSSSSSSSSSSSSSSSsO', '.....sshhSSSSSSSSSSSSSSSSSSSSSsO', '....sshhSSSSSSSSSSSSSSSSSSSSSSsO',
    '....sshhSSSSSSSSSSSSSSSSSSSSSSsO', '....sshhSSSSSSSSSSSSSSSSSSSSSSsO', '....sshhSSSSSSSSSSSSSSSSSSSSSSsO',
    '....shhSSSSSSSSSSSSSSSSSSSSSSSsO', '..OOOhhSSSSSSSSSSSSSSSSSSSSSSSsO', '.OSSSSSSSSSSSSSSSSSSSSSSSSSSSSsO',
    'OSsssSSSSSSSSSSSSSSSSSSSSSSSSSsO', 'OSsSSSSSSSSSSSSSSSSSSSSSSSSSSSsO', 'OSsSSSSSSSSSSSSSSSSSSSSSSSSSSSsO',
    'OSsMsSSSSSSSSSSSSSSSSSSSSSSSSSsO', 'OSssSSSSSSSSSSSSSSSSSSSSSSSSSSsO', 'OSSSSSSSSSSSSSSSSSSSSSSSSSSSSSsO',
    '.OSSsSSSSSSSSSSSSSSSSSSSSSSSSSsO', '..OOOsSSSSSSSSSSSSSSSSSSSSSSSSsO', '...OOSSSSSSSSSSSSSSSSSSSSSSSSSsO',
    '....OSSSSSSSSSSSSSSSSSSSSSSSSSO.', '....OssSSSSSSSSSSSSSSSSSSSSSSSO.', '.....OsssSSSSSSSSSSSSSSSSSSSsO..',
    '.....OsssSSSSSSSSSSSSSSSSSSssO..', '......OssssSSSSSSSSSSSSSSsssOO..', '......OOssssssssssssssssssssOO..',
    '......OOOOssssssssssssssssOOOO..',
  ];
  // Torso: 10 px wide body with a light belly and the nappy; drawn 1 px in from its box.
  FINE.torso = [
    '..OSSSSSSSSSSSSSSSSSSO..', '..OSSSSSSSSHHHHSSSSSSO..', '..OSSSSSSHHHHHHHHSSSSO..', '..OSSSSSSHHHHHHHHSSSSO..',
    '..OSSSSSHHHHHHHHHHSSSO..', '..OSSSSSHHHHHHHHHHSSSO..', '..OSSSSSSHHHHHHHHSSSSO..', '..OSSSSSSHHHHHHHHSSSSO..',
    '..OSSSSSSSHHHHHHSSSSSO..', '..OBbbddWWWWWWWWWWWWBO..', '..OBBbbddWWWWWWWWWWBBO..', '..OBBbbddWWWWWWWWWWBBO..',
    '.OBBBBbbddWWWWWWWWBBBBO.', '..OBNNNNNNNNNNNNNNNNBO..', '...ONNNNNNNNNNNNNNNNO...',
  ];
  // Arm (left side; the right arm is this flipped): light on the outer side, fingers at the bottom.
  FINE.arm = [
    '...OOOO.', '.OOSsOOO', '.OSSSsOO', 'OSSSSSsO', 'OHHSSSsO', 'OHHHSSsO', 'OHHHSSsO', 'OHHSSSsO',
    'OSSSSSsO', 'OSSSSSsO', 'OSSSSSsO', 'OSSSSSsO', 'OsSsSssO', '.OssSsO.', '.OOssOO.', '...OO...',
  ];
  FINE.leg = ['OSSSSSsO..', 'OSSSSSsO..', 'OSSSSSsO..', 'OSSSSSsO..', 'OSSSSSSsO.', 'OsSSSSSsO.', 'OOsSSSSSsO', 'OOOsssssOO', '.OOOOOOOO.'];

  /* ---------- Third-pixel body parts (3 per game pixel) ----------
   * Each fine grid goes through Scale3x (rounder curves), then every 2x2 block becomes one pixel
   * (its most common colour; ties keep the outline, then the colour, over empty), then the
   * outline is thinned to one pixel. Built on first use, so sleeves and shoes follow too. */
  function scale3x(g) {
    const h = g.length, w = g[0].length, at = (x, y) => (y < 0 || y >= h || x < 0 || x >= w ? '.' : g[y][x]);
    const out = Array.from({ length: h * 3 }, () => Array(w * 3).fill('.'));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const A = at(x - 1, y - 1), B = at(x, y - 1), C = at(x + 1, y - 1), D = at(x - 1, y), E = g[y][x], F = at(x + 1, y),
        G = at(x - 1, y + 1), H = at(x, y + 1), I = at(x + 1, y + 1);
      const db = D === B && D !== H && B !== F, bf = B === F && B !== D && F !== H, dh = D === H && D !== B && H !== F, hf = H === F && H !== D && F !== B;
      const e = [db ? D : E, (db && E !== C) || (bf && E !== A) ? B : E, bf ? F : E,
        (db && E !== G) || (dh && E !== A) ? D : E, E, (bf && E !== I) || (hf && E !== C) ? F : E,
        dh ? D : E, (hf && E !== G) || (dh && E !== I) ? H : E, hf ? F : E];
      for (let k = 0; k < 9; k++) out[3 * y + (k / 3 | 0)][3 * x + k % 3] = e[k];
    }
    return out;
  }
  const rank = c => (c === 'O' || c === 'Z' ? 2 : c === '.' ? 0 : 1);
  function third(rows) {
    const g = scale3x(rows.map(r => r.split(''))), h = Math.ceil(g.length / 2), w = Math.ceil(g[0].length / 2);
    const at = (x, y) => (y < g.length && x < g[0].length ? g[y][x] : '.');
    let out = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => {
      const n = {};
      for (const c of [at(2 * x, 2 * y), at(2 * x + 1, 2 * y), at(2 * x, 2 * y + 1), at(2 * x + 1, 2 * y + 1)]) n[c] = (n[c] || 0) + 1;
      return Object.keys(n).sort((a, b) => n[b] - n[a] || rank(b) - rank(a))[0];
    }));
    const o = (x, y) => (y < 0 || y >= h || x < 0 || x >= w ? '.' : out[y][x]);
    out = out.map((r, y) => r.map((c, x) => {
      if (c !== 'O' && c !== 'Z') return c;
      const n = [o(x, y - 1), o(x + 1, y), o(x, y + 1), o(x - 1, y)];
      if (n.includes('.')) return c;
      return n.find(k => k !== 'O' && k !== 'Z') || c;
    }));
    return out.map(r => r.join(''));
  }
  const TFINE = {};
  const thirdOf = name => TFINE[name] || (TFINE[name] = third(FINE[name]));
  // Head at third-pixel size, from the user's buddy.psd (Dec 2026): a rounder chin than third(FINE.head).
  TFINE.head = [
    '..............ssssssssssssssssssssssssssssO.....', '............sssssssssssssssssssssssssssssssOO...',
    '...........ssssssssssssssssssssssssssssssssssO..', '..........sssshSSSSSSSSSSSSSSSSSSSSSSSSSSSSsssO.',
    '.........ssshhSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO.', '........ssshhhSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO',
    '.......ssshhhSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO', '.......ssshhhSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO',
    '......ssshhhSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO', '......ssshhhSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO',
    '......ssshhhSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO', '......ssshhhSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO',
    '......ssshhhSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO', '......sshhhSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO',
    '......sshhhSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO', '...OOOsshhSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO',
    '..OSSSSShSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO', '.OSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO',
    'OSSSssssSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO', 'OSSssssSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO',
    'OSSssSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO', 'OSSssSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO',
    'OSSssSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO', 'OSSssMssSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO',
    'OSSsssSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO', 'OSSSsSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO',
    'OSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO', '.OSSSSssSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO',
    '..OSSSssSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO', '...OOOsssSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO',
    '....OOOsSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSssO', '.....OOSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSsO.',
    '......OSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSO.', '......OsssSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSO..',
    '.......OssssSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSO..', '.......OsssssSSSSSSSSSSSSSSSSSSSSSSSSSSSSSsSO...',
    '........OsssssSSSSSSSSSSSSSSSSSSSSSSSSSSSsssO...', '........OssssssSSSSSSSSSSSSSSSSSSSSSSSSsssssO...',
    '.........OsssssssSSSSSSSSSSSSSSSSSSSSssssssOO...', '.........OOOsssssssssssssssssssssssssssssssOO...',
    '............OsssssssssssssssssssssssssssssOO....', '.............OOssssssssssssssssssssssssOOOOO....',
  ];

  // Sleeved arms: the top n fine rows take the shirt's colours (PAL X/x/Y/Z), with a hem below.
  for (const n of [6, 11]) FINE['arm' + n] = FINE.arm.map((r, y) => (y < n ? r.replace(/O/g, 'Z').replace(/L/g, 'Y').replace(/[SH]/g, 'X').replace(/[sh]/g, 'x') : y === n ? r.replace(/[SHLsh]/g, 'Z') : r));
  // Elbow: each arm also comes as an upper arm (fine rows 0-8) and a forearm (rows 7-15), each 5 px long
  // with a rounded cap at the elbow, so they overlap 1 px there. drawCharacter uses them when a rig arm has `fore`.
  for (const k of ['arm', 'arm6', 'arm11']) {
    const g = FINE[k], cap = r => { const o = r.replace(/\./g, '')[0]; return '.' + o.repeat(6) + '.'; };
    FINE[k + 'U'] = [...g.slice(0, 9), cap(g[8])];
    FINE[k + 'F'] = [cap(g[8]), ...g.slice(7)];
  }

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
    // One eye shut to aim (archery): its brow pressed down on it, the eye nearer the target open.
    aim: [[5, 3, 4, 1, 'O'], [5, 5, 4, 1, 'O'], [11, 2, 4, 1, 'O'], [11, 4, 3, 3, 'W'], [12, 4, 2, 2, 'K'], ...NOSE, [8, 10, 3, 1, 'M']],
    talk: [...BROWS, ...EYES_OPEN, [7, 4, 2, 2, 'K'], [12, 4, 2, 2, 'K'], ...NOSE, [8, 9, 3, 3, 'm'], [8, 9, 3, 1, 'M']],
    shock: [[5, 1, 4, 1, 'O'], [11, 1, 4, 1, 'O'], ...EYES_OPEN, [7, 5, 1, 1, 'K'], [12, 5, 1, 1, 'K'], ...NOSE,
      [8, 9, 3, 3, 'm'], [9, 10, 1, 1, 'K'], [3, 2, 1, 2, 'T']],
    dizzy: [...BROWS, [5, 4, 1, 1, 'O'], [8, 4, 1, 1, 'O'], [6, 5, 2, 1, 'O'], [5, 6, 1, 1, 'O'], [8, 6, 1, 1, 'O'],
      [11, 4, 1, 1, 'O'], [13, 4, 1, 1, 'O'], [12, 5, 1, 1, 'O'], [11, 6, 1, 1, 'O'], [13, 6, 1, 1, 'O'], ...NOSE,
      [7, 10, 1, 1, 'M'], [8, 11, 1, 1, 'M'], [9, 10, 1, 1, 'M'], [10, 11, 1, 1, 'M'], [11, 10, 1, 1, 'M']],
  };
  const BLINK = [[5, 2, 4, 1, 'O'], [11, 2, 4, 1, 'O'], [5, 5, 4, 1, 'O'], [11, 5, 3, 1, 'O']];

  /* ---------- Drawing helpers ---------- */
  const cache = {}, partArt = new Map();
  function transformed(name, rot = 0, flip = false, fine = false) {
    const key = name + rot + flip + fine;
    if (cache[key]) return cache[key];
    let g = (fine === 't' ? thirdOf(name) : (fine ? FINE : PARTS)[name]).map(r => r.split(''));
    if (flip) g = g.map(r => r.slice().reverse());
    for (let i = 0; i < ((rot / 90) % 4 + 4) % 4; i++) {           // rotate 90° clockwise
      const h = g.length, w = g[0].length, n = [];
      for (let x = 0; x < w; x++) { const row = []; for (let y = h - 1; y >= 0; y--) row.push(g[y][x]); n.push(row); }
      g = n;
    }
    return (cache[key] = g);
  }
  // Positions snap to the half-pixel grid (the canvas's real pixels), so moving things glide in smaller steps.
  const snap = v => Math.round(v * GRID) / GRID;
  function rect(ctx, x, y, w, h, color) { ctx.fillStyle = color; ctx.fillRect(snap(x), snap(y), w, h); }
  // Unrounded rectangle, for half pixels.
  function fine(ctx, x, y, w, h, color) { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); }
  function blit(ctx, name, x, y, o = {}) {
    if (FINE[name] && !o.color) {                         // body parts: the third-pixel grid, painted once per colour set
      const g = transformed(name, o.rot || 0, !!o.flip, 't');
      const used = g.used || (g.used = [...new Set(g.flat())].filter(c => c !== '.'));
      const key = name + '|' + (o.rot || 0) + (o.flip ? 'f' : '') + '|' + used.map(c => PAL[c] || c).join();
      let img = partArt.get(key);
      if (!img) {
        img = Object.assign(document.createElement('canvas'), { width: g[0].length, height: g.length });
        const q = img.getContext('2d');
        for (let j = 0; j < g.length; j++) for (let i = 0; i < g[j].length; i++)
          if (g[j][i] !== '.') { q.fillStyle = PAL[g[j][i]] || g[j][i]; q.fillRect(i, j, 1, 1); }
        partArt.set(key, img);
      }
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, snap(x), snap(y), img.width * THIRD, img.height * THIRD);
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
    x0 = Math.round(x0 * GRID); y0 = Math.round(y0 * GRID); x1 = Math.round(x1 * GRID); y1 = Math.round(y1 * GRID);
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
    const seen = new Set(), n = Math.max(24, Math.ceil(r * GRID * 7));
    ctx.fillStyle = color;
    for (let a = 0; a < n; a++) {
      const x = Math.round((cx + Math.cos(a / n * Math.PI * 2) * r) * GRID), y = Math.round((cy + Math.sin(a / n * Math.PI * 2) * r) * GRID);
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
      c = speckles[key] = Object.assign(document.createElement('canvas'), { width: w * GRID, height: h * GRID });
      const g = c.getContext('2d'); g.fillStyle = color;
      for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++)
        if (noise2(i + x * GRID + seed, j + y * GRID) < density) g.fillRect(i, j, 1, 1);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(c, x, y, w, h);
  }
  // Soft vertical shade: a band that fades from `color` over `h` logical pixels.
  function fade(ctx, x, y, w, h, color, alpha, up = false) {
    for (let j = 0; j < h * GRID; j++) {
      const a = alpha * (1 - j / (h * GRID));
      ctx.fillStyle = color.replace('A', a.toFixed(3));
      ctx.fillRect(x, up ? y + h - (j + 1) * HALF : y + j * HALF, w, HALF);
    }
  }
  const wrap = (v, m) => ((v % m) + m) % m;
  const blinkAt = t => (t % 3700) < 140;
  const every = (t, ms, n = 2) => Math.floor(t / ms) % n;
  // Smooth motion, moved in half-pixel steps (the finest pixel Buddy is drawn in):
  //   ease(t, ms)       0 -> 1 -> 0 over `ms`, slow at both ends (breathing, bobbing);
  //   wave(t, ms, amp)  the same curve scaled to `amp` pixels and snapped to half pixels;
  //   arc(k)            0 -> 1 -> 0 as k goes 0 -> 1 (one lift / dip), for a phase k.
  const ease = (t, ms, phase = 0) => 0.5 - 0.5 * Math.cos((t / ms + phase) * Math.PI * 2);
  const wave = (t, ms, amp, phase = 0) => snap(ease(t, ms, phase) * amp);
  const arc = k => Math.sin(Math.max(0, Math.min(1, k)) * Math.PI);

  // Face rectangles at (hx, hy). Pupils get a brown iris ring and a white glint in half pixels.
  // exact: hx, hy are already on the half-pixel grid (the head moves in half pixels).
  // The face is laid on Buddy's third-pixel grid: each edge snaps to the nearest third (from the
  // head's corner), the iris ring and glint are one third wide.
  function drawFace(ctx, hx, hy, rects, exact) {
    if (!exact) { hx = Math.round(hx); hy = Math.round(hy); }
    const t = v => Math.round(v * 3) / 3, T = THIRD;
    const box = (x, y, w, h, col) => { const x0 = t(x), y0 = t(y); fine(ctx, hx + x0, hy + y0, Math.max(T, t(x + w) - x0), Math.max(T, t(y + h) - y0), col); };
    for (const [x, y, w, h, c] of rects) {
      if (c === 'K' && w >= 2 && h >= 2) {
        box(x, y, w, h, PAL.D);
        box(x + T, y + T, w - 2 * T, h - 2 * T, PAL.K);
        box(x + T, y + T, T, T, PAL.W);
      } else box(x, y, w, h, PAL[c]);
    }
  }

  /* ---------- Style kit ----------
   * One look for every sprite (see docs/ART-STYLE.md):
   *  - outlines are a dark, more saturated version of the colour they wrap, never black;
   *  - every colour has a ramp: outline, shadow, base, light, glint. Shadows lean toward
   *    blue-violet and lights toward warm yellow;
   *  - light comes from the top-left: a lit edge along the top and left, shadow along the
   *    bottom and right, and one near-white glint near the top-left of the main shape.
   * Sprites are drawn as letter grids at the fine (half-pixel) resolution. Each letter maps
   * to a base colour and sprite() shades it; '=#rrggbb' paints a colour flat. */
  function hsl(c) {
    const n = parseInt(c.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    let h = 0, s = 0;
    if (d) {
      s = d / (1 - Math.abs(2 * l - 1));
      h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h = (h * 60 + 360) % 360;
    }
    return [h, s * 100, l * 100];
  }
  function toHex(h, s, l) {
    s = Math.max(0, Math.min(100, s)) / 100; l = Math.max(0, Math.min(100, l)) / 100; h = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return '#' + [r, g, b].map(v => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
  }
  // Turn hue h toward hue t by at most k degrees.
  const toward = (h, t, k) => { const d = ((t - h + 540) % 360) - 180; return h + Math.sign(d) * Math.min(Math.abs(d), k); };
  const RAMPS = {};
  function ramp(base) {
    if (RAMPS[base]) return RAMPS[base];
    const [h, s, l] = hsl(base), grey = s < 12;
    const cool = grey ? 230 : toward(h, 250, 18), warm = grey ? 45 : toward(h, 55, 12);
    return (RAMPS[base] = {
      o: toHex(cool, grey ? 22 : s + 10, Math.max(8, l * 0.36)),
      d: toHex(grey ? 230 : toward(h, 250, 9), grey ? s + 6 : s + 4, l > 30 ? l - 14 : l * 0.62),
      b: base,
      l: toHex(warm, grey ? s + 4 : s - 2, l + (100 - l) * 0.32),
      g: toHex(warm, 70, 95),
    });
  }

  // Shade a letter grid into a little canvas (cached). Fine pixels: 1 letter = half a pixel.
  const SPRITES = {};
  function sprite(key, grid, map, o = {}) {
    if (SPRITES[key]) return SPRITES[key];
    const h = grid.length, w = Math.max(...grid.map(r => r.length));
    const at = (x, y) => (y < 0 || y >= h || x < 0 || x >= w ? '.' : grid[y][x] || '.');
    const empty = k => k === '.' || k === ' ' || map[k] == null;
    const flat = k => !empty(k) && '=^_!'.includes(map[k][0]);
    // '=#hex' paints that colour; '^#hex', '_#hex' and '!#hex' paint the light, shadow or outline of its ramp.
    const flatColour = v => (v[0] === '=' ? v.slice(1) : ramp(v.slice(1))[{ '^': 'l', _: 'd', '!': 'o' }[v[0]]]);
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = c.getContext('2d');
    let glint = null, best = 1e9, count = 0;
    for (let y = 0; y < h; y++) {
      let x0 = w, x1 = -1;
      for (let x = 0; x < w; x++) if (!empty(at(x, y))) { x0 = Math.min(x0, x); x1 = x; }
      for (let x = x0; x <= x1; x++) {
        const k = at(x, y);
        if (empty(k)) continue;
        if (flat(k)) { g.fillStyle = flatColour(map[k]); g.fillRect(x, y, 1, 1); continue; }
        const r = ramp(map[k]);
        const near = (dx, dy) => empty(at(x + dx, y + dy));
        let col;
        if (near(0, -1) || near(1, 0) || near(0, 1) || near(-1, 0)) col = r.o;
        else if (o.soft) col = r.b;
        else if (near(0, -2) || near(-2, 0)) col = r.l;
        else if (near(0, 2) || near(2, 0)) col = r.d;
        else if (at(x, y + 1) !== k && !flat(at(x, y + 1))) col = r.d;           // seam with the colour below
        else if (x1 - x0 >= 9 && x > x1 - (x1 - x0) * 0.2) col = r.d;             // the far side turns away from the light
        else col = r.b;
        if (k === (o.glint || 'a') && col === r.l && !near(-1, -1)) {
          count++;
          if (x + y < best) { best = x + y; glint = [x, y, r.g]; }
        }
        g.fillStyle = col; g.fillRect(x, y, 1, 1);
      }
    }
    if (glint && count > 3 && o.glint !== false) { g.fillStyle = glint[2]; g.fillRect(glint[0], glint[1], 1, 1); }
    return (SPRITES[key] = c);
  }
  // Draw a sprite with its top-left at logical (x, y).
  function stamp(ctx, c, x, y, flip = false) {
    ctx.imageSmoothingEnabled = false;
    if (!flip) return ctx.drawImage(c, snap(x), snap(y), c.width * HALF, c.height * HALF);
    ctx.save(); ctx.translate(snap(x) + c.width * HALF, snap(y)); ctx.scale(-1, 1);
    ctx.drawImage(c, 0, 0, c.width * HALF, c.height * HALF); ctx.restore();
  }
  // SpriteCook props (js/prop-art.js, one picture pixel per fine pixel, never resized).
  // prop() draws one centred on x with its bottom at y and returns false while it is not
  // loaded (or not shipped), so the caller can draw its old hand-made version instead.
  const PROP = {};
  for (const [k, src] of Object.entries((window.LU && LU.PROP_ART) || {})) { const i = new Image(); i.src = src; PROP[k] = i; }
  const propReady = name => { const i = PROP[name]; return i && i.complete && i.naturalWidth > 0 ? i : null; };
  function prop(ctx, name, x, y, flip = false) {
    const i = propReady(name);
    if (!i) return false;
    stamp(ctx, i, x - i.width * HALF / 2, y - i.height * HALF, flip);
    return true;
  }
  // A shaded rounded box, for furniture: fill, outline, lit top-left edge, shaded bottom-right.
  function box(ctx, x, y, w, h, base, o = {}) {
    const r = ramp(base), q = HALF;
    fine(ctx, x + q, y + q, w - 2 * q, h - 2 * q, r.b);
    if (o.flat !== true) {
      fine(ctx, x + q, y + h - 1, w - 2 * q, q, r.d); fine(ctx, x + w - 1, y + q, q, h - 2 * q, r.d);
      fine(ctx, x + q, y + q, w - 2 * q, q, r.l); fine(ctx, x + q, y + q, q, h - 2 * q - q, r.l);
    }
    if (o.outline !== false) {
      const ol = o.line || r.o;
      fine(ctx, x + q, y, w - 2 * q, q, ol); fine(ctx, x + q, y + h - q, w - 2 * q, q, ol);
      fine(ctx, x, y + q, q, h - 2 * q, ol); fine(ctx, x + w - q, y + q, q, h - 2 * q, ol);
    }
    if (o.glint) fine(ctx, x + 1, y + 1, q, q, r.g);
  }

  /* ---------- Wardrobe: clothes and skin tones ----------
   * Each item draws itself in logical pixels relative to the head's top-left (hats, hair,
   * glasses) or the torso's top-left (shirts, shorts). Skin tones swap the skin colours.
   * The page picks what Buddy wears with setOutfit({ hat, glasses, shirt, pants, skin }). */
  const R = (c, x, y, w, h, col) => rect(c, x, y, w, h, col);
  // Skin ramps: base, shadow, warm edge, highlight, plus the outline (O) and the lit edge (L).
  const SKINS = {
    peach: { S: '#ffad60', s: '#c8843f', h: '#e0ac6a', H: '#ffe29e', O: '#8b5524', L: '#ffc47e' },
    light: { S: '#ffd2a8', s: '#d9a57a', h: '#eec09a', H: '#fff0dc', O: '#9a5e3a', L: '#ffe4c8' },
    tan: { S: '#d98a4e', s: '#a8622f', h: '#c27a45', H: '#f2b47a', O: '#6e3a1c', L: '#eba468' },
    brown: { S: '#9c5a32', s: '#6e3a1e', h: '#86492a', H: '#c58258', O: '#45200e', L: '#b27046' },
    mint: { S: '#8fdc9a', s: '#5aa86a', h: '#78c487', H: '#c8f5ce', O: '#2f6b47', L: '#aeeab6' },
    sky: { S: '#8fc4f5', s: '#5a8fd0', h: '#7aaee6', H: '#d4ebff', O: '#2b4a8a', L: '#b0d8fa' },
  };
  const BASE_SKIN = Object.assign({}, SKINS.peach);

  /* Build a letter grid from simple shapes (all in fine pixels):
   *   ['r', x, y, w, h, k]        rectangle            ['e', cx, cy, rx, ry, k]   filled ellipse
   *   ['o', cx, cy, rx, ry, k, t] ring, t thick        ['t', cx, y0, y1, hw1, k, hw0] wedge: half-width
   *                                                    hw0 at row y0 growing to hw1 at row y1
   *   ['p', [[x, y], ...], k]     single pixels        ['g', rows, x, y]           rows pasted at x, y
   *   ['b', y0, every, thick, k]  horizontal bands, only over filled cells
   *   ['m', x, y, w, h, k, sx, sy] every sx-th column and sy-th row, only over filled cells
   * A shape with k '.' cuts a hole. */
  function shapes(w, h, list) {
    const g = Array.from({ length: h }, () => Array(w).fill('.'));
    const set = (x, y, k, onlyFilled) => {
      x = Math.floor(x); y = Math.floor(y);
      if (x < 0 || y < 0 || x >= w || y >= h || (onlyFilled && g[y][x] === '.')) return;
      g[y][x] = k;
    };
    for (const [t, ...a] of list) {
      if (t === 'r') { const [x, y, rw, rh, k] = a; for (let j = y; j < y + rh; j++) for (let i = x; i < x + rw; i++) set(i, j, k); }
      else if (t === 'e' || t === 'o') {
        const [cx, cy, rx, ry, k, th = 1] = a;
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const dx = i + 0.5 - cx, dy = j + 0.5 - cy;
          if ((dx / rx) ** 2 + (dy / ry) ** 2 > 1) continue;
          if (t === 'o' && rx > th && ry > th && (dx / (rx - th)) ** 2 + (dy / (ry - th)) ** 2 <= 1) continue;
          set(i, j, k);
        }
      } else if (t === 't') {
        const [cx, y0, y1, hw1, k, hw0 = 0] = a, n = Math.abs(y1 - y0) || 1;
        for (let s = 0; s <= n; s++) {
          const j = y0 + Math.sign(y1 - y0 || 1) * s, hw = hw0 + (hw1 - hw0) * (s / n);
          for (let i = Math.ceil(cx - hw - 0.5); i < cx + hw - 0.5 + 1e-6; i++) set(i, j, k);
        }
      } else if (t === 'p') { const [pts, k] = a; for (const [x, y] of pts) set(x, y, k); }
      else if (t === 'g') { const [rows, x0 = 0, y0 = 0] = a; rows.forEach((r, j) => [...r].forEach((k, i) => { if (k !== '.') set(x0 + i, y0 + j, k); })); }
      else if (t === 'b') { const [y0, every, thick, k] = a; for (let j = 0; j < h; j++) if (j >= y0 && (j - y0) % every < thick) for (let i = 0; i < w; i++) set(i, j, k, true); }
      else if (t === 'm') { const [x, y, mw, mh, k, sx = 1, sy = 1] = a; for (let j = y; j < y + mh; j += sy) for (let i = x; i < x + mw; i += sx) set(i, j, k, true); }
    }
    return g.map(r => r.join(''));
  }

  /* ---------- Wardrobe ----------
   * Each item is a shaded sprite placed relative to the head's top-left (hats, hair, glasses)
   * or the torso's top-left (shirts, shorts); `at` is that offset in logical pixels.
   * slot = where it is worn (one item per slot); cat = the inventory category it is shown in;
   * top = how far a hat reaches above the head (for the speech bubble); sleeve = how many fine
   * rows of the arm a shirt covers. Price 0 = free from the start. */
  const HEART = ['.aaa...aaa.', 'aaaaa.aaaaa', 'aaaaaaaaaaa', 'aaaaaaaaaaa', '.aaaaaaaaa.', '..aaaaaaa..', '...aaaaa...', '....aaa....', '.....a.....'];
  const STAR = ['.....a.....', '....aaa....', '....aaa....', 'aaaaaaaaaaa', '.aaaaaaaaa.', '..aaaaaaa..', '..aaaaaaa..', '.aaaa.aaaa.', '.aaa...aaa.', '.a.......a.'];
  // The body is fine columns 2-21 of the 24-wide torso box; the nappy starts at fine row 9.
  const SHIRT = [['r', 2, 0, 20, 10, 'a'], ['p', [[2, 0], [21, 0]], '.']];
  const SHORTS = [['r', 1, 0, 22, 6, 'a'], ['r', 3, 6, 8, 3, 'a'], ['r', 13, 6, 8, 3, 'a'], ['r', 1, 0, 22, 2, 'b']];
  const NECK = ['e', 12, -0.5, 4, 2.5, '.'];
  const ITEMS = [
    // ---- Hats (head offset; y < 0 is above the head) ----
    { id: 'cap', slot: 'hat', cat: 'hats', name: 'Red cap', price: 0, at: [1, -3.5], top: 4, w: 38, h: 11,
      map: { a: '#e53935', b: '#b71c1c', c: '#fff3e0' },
      shapes: [['e', 16.5, 10.5, 15, 10.5, 'a'], ['e', 16.5, 0.8, 2.2, 1.2, 'b'], ['e', 10, 5.5, 2.5, 2.2, 'c'], ['r', 1, 9, 37, 2, 'b']] },
    { id: 'beanie', slot: 'hat', cat: 'hats', name: 'Cozy beanie', price: 30, at: [1, -5], top: 5, w: 34, h: 14,
      map: { a: '#3f6fd8', b: '#2f57b8', c: '=#5a8cf0', k: '_#3f6fd8', w: '#f4f1ea' },
      shapes: [['e', 16, 14, 15.5, 11.5, 'a'], ['m', 6, 6, 22, 4, 'k', 4, 1], ['r', 0, 10, 33, 4, 'b'], ['m', 1, 11, 32, 2, 'c', 2, 1], ['e', 16, 2.5, 3.5, 2.6, 'w']] },
    { id: 'bandana', slot: 'hat', cat: 'hats', name: 'Pirate bandana', price: 60, at: [-1.5, -2], top: 2, w: 40, h: 13,
      map: { a: '#d32f2f', b: '#b02525', w: '=#ffffff' },
      shapes: [['e', 21.5, 9, 15.5, 9, 'a'], ['r', 0, 8, 40, 5, '.'], ['m', 10, 2, 24, 6, 'w', 5, 3], ['e', 4.5, 7, 3, 2.5, 'b'],
        ['g', ['bbb.bb', 'bb..bbb', 'bb...bb', 'b.....b'], 0, 8]] },
    { id: 'party', slot: 'hat', cat: 'hats', name: 'Party hat', price: 50, at: [4, -8], top: 8, w: 18, h: 17,
      map: { a: '#ab47bc', b: '#ffca28', w: '#fff176' },
      shapes: [['t', 9, 3, 16, 8.5, 'a', 0.5], ['b', 5, 5, 2, 'b'], ['e', 9, 2, 2.6, 2.2, 'w']] },
    { id: 'beret', slot: 'hat', cat: 'hats', name: 'Artist beret', price: 45, at: [2, -3], top: 3, w: 30, h: 10,
      map: { a: '#c62828', b: '#8e1b1b' },
      shapes: [['e', 14, 6, 14.5, 4.5, 'a'], ['r', 0, 9, 30, 1, '.'], ['r', 13, 0, 2, 2, 'b'], ['b', 7, 100, 2, 'b']] },
    { id: 'tophat', slot: 'hat', cat: 'hats', name: 'Top hat', price: 90, at: [1, -7.5], top: 8, w: 30, h: 15,
      map: { a: '#2b2b3a', b: '#e53935', c: '#2b2b3a' },
      shapes: [['r', 5, 0, 19, 13, 'a'], ['p', [[5, 0], [23, 0]], '.'], ['r', 5, 9, 19, 3, 'b'], ['e', 14.5, 13.5, 15, 1.8, 'c']] },
    { id: 'wizard', slot: 'hat', cat: 'hats', name: 'Wizard hat', price: 110, at: [1, -10], top: 10, w: 32, h: 22,
      map: { a: '#3949ab', b: '#283593', c: '#ffca28', s: '=#fff59d' },
      shapes: [['t', 15, 1, 19, 9, 'a', 0.5], ['g', ['aaa', '.aaa', '..aa'], 16, 0], ['e', 15.5, 19.5, 16, 2.5, 'b'], ['b', 15, 100, 2, 'c'],
        ['p', [[13, 8], [12, 9], [13, 9], [14, 9], [13, 10], [18, 12], [17, 13], [18, 13], [19, 13], [18, 14], [15, 4]], 's']] },
    { id: 'crown', slot: 'hat', cat: 'hats', name: 'Gold crown', price: 150, at: [3, -3.5], top: 4, w: 25, h: 10,
      map: { a: '#ffc107', r: '#e53935', u: '#29b6f6', v: '#66bb6a' },
      shapes: [['r', 1, 5, 23, 5, 'a'], ['t', 3, 1, 5, 2.5, 'a'], ['t', 12.5, 0, 5, 3, 'a'], ['t', 22, 1, 5, 2.5, 'a'],
        ['e', 6, 7.5, 1.6, 1.5, 'r'], ['e', 12.5, 7.5, 1.9, 1.7, 'u'], ['e', 19, 7.5, 1.6, 1.5, 'v']] },
    // ---- Hair ----
    { id: 'spiky', slot: 'hat', cat: 'hair', name: 'Spiky hair', price: 40, at: [0.5, -3.5], top: 4, w: 34, h: 16,
      map: { a: '#f57c00', h: '^#f57c00' },
      shapes: [['e', 17, 11.5, 15.5, 7, 'a'], ['t', 7, 2, 8, 3, 'a'], ['t', 13, 0, 7, 3, 'a'], ['t', 19, 1, 7, 3, 'a'], ['t', 25, 2, 8, 3, 'a'], ['t', 30, 4, 9, 2.5, 'a'],
        ['r', 9, 12, 25, 4, '.'], ['g', ['aa..aaa...aa...aaa..aa'], 10, 12], ['e', 4, 13, 4, 3.5, 'a'],
        ['p', [[8, 6], [9, 7], [14, 4], [15, 5], [20, 5], [21, 6], [26, 7], [12, 9], [13, 9], [24, 9]], 'h']] },
    { id: 'curly', slot: 'hat', cat: 'hair', name: 'Curly hair', price: 40, at: [0, -3.5], top: 4, w: 34, h: 17,
      map: { a: '#5d3a1a', h: '^#5d3a1a', k: '_#5d3a1a' },
      shapes: [['e', 17, 12, 16.5, 9, 'a'], ...[5, 10.5, 16, 21.5, 27].map(cx => ['e', cx, 3.6 + Math.abs(cx - 16) * 0.22, 3.8, 3.2, 'a']),
        ['r', 9, 12, 25, 5, '.'], ...[12, 17, 22, 27].map(cx => ['e', cx, 12, 2.6, 2, 'a']), ['e', 4, 14, 4, 3, 'a'],
        ['p', [[8, 4], [9, 4], [14, 2], [15, 2], [20, 3], [21, 3], [26, 5], [5, 9], [6, 9], [12, 8], [13, 8], [18, 7], [19, 7], [24, 9], [25, 9], [29, 9]], 'h'],
        ['p', [[10, 5], [16, 3], [22, 4], [27, 6], [7, 10], [14, 9], [20, 8], [26, 10]], 'k']] },
    { id: 'bob', slot: 'hat', cat: 'hair', name: 'Shiny bob', price: 40, at: [0, -3], top: 3, w: 34, h: 24,
      map: { a: '#2a2338', h: '^#4a3d63' },
      shapes: [['e', 17, 10.5, 16.5, 10.5, 'a'], ['r', 0, 10, 10, 11, 'a'], ['e', 5, 20.5, 5.5, 3, 'a'], ['r', 10, 10, 24, 14, '.'],
        ['g', ['hhhhh', '.....hhhhhhhh', '.............hhhh'], 5, 3], ['p', [[3, 8], [3, 9], [2, 10], [2, 11]], 'h']] },
    // ---- Face: glasses and headphones ----
    { id: 'round', slot: 'glasses', cat: 'face', name: 'Round glasses', price: 0, at: [2, 3], w: 26, h: 11,
      map: { g: '=rgba(200,235,255,.28)', f: '=#3b2a1a', w: '=rgba(255,255,255,.75)' },
      shapes: [['e', 9, 5.5, 5, 5.5, 'g'], ['e', 20, 5.5, 4.5, 5.5, 'g'], ['o', 9, 5.5, 5, 5.5, 'f', 1.5], ['o', 20, 5.5, 4.5, 5.5, 'f', 1.5],
        ['r', 0, 4, 5, 1, 'f'], ['p', [[6, 2], [7, 2], [6, 3], [17, 2], [18, 2]], 'w']] },
    { id: 'shades', slot: 'glasses', cat: 'face', name: 'Sunglasses', price: 40, at: [2, 3], w: 27, h: 10,
      map: { a: '#1a1a24', w: '=#7f8fb3' },
      shapes: [['r', 3, 1, 12, 8, 'a'], ['r', 16, 1, 10, 8, 'a'], ['p', [[3, 8], [14, 8], [16, 8], [25, 8]], '.'], ['r', 14, 2, 3, 1, 'a'], ['r', 0, 2, 4, 2, 'a'],
        ['p', [[6, 3], [7, 3], [6, 4], [19, 3], [20, 3]], 'w']] },
    { id: 'hearts', slot: 'glasses', cat: 'face', name: 'Heart glasses', price: 60, at: [2, 2.5], w: 27, h: 10,
      map: { a: '#ff4f9a' }, shapes: [['g', HEART, 3, 0], ['g', HEART, 15, 0], ['r', 13, 3, 3, 1, 'a'], ['r', 0, 3, 4, 1, 'a']] },
    { id: 'stars', slot: 'glasses', cat: 'face', name: 'Star glasses', price: 80, at: [2, 2.5], w: 27, h: 10,
      map: { a: '#ffd54f' }, shapes: [['g', STAR, 3, 0], ['g', STAR, 15, 0], ['r', 13, 4, 3, 1, 'a'], ['r', 0, 4, 4, 1, 'a']] },
    { id: 'monocle', slot: 'glasses', cat: 'face', name: 'Monocle', price: 70, at: [2, 3], w: 27, h: 18,
      map: { g: '=rgba(200,235,255,.3)', f: '#e0a800', c: '=#c79100', w: '=rgba(255,255,255,.8)' },
      shapes: [['e', 20, 5.5, 5, 5.5, 'g'], ['o', 20, 5.5, 5, 5.5, 'f', 1.6], ['p', [[17, 2], [18, 2], [17, 3]], 'w'],
        ['p', [[22, 11], [22, 12], [21, 13], [20, 14], [19, 15], [18, 16], [17, 17]], 'c']] },
    { id: 'visor', slot: 'glasses', cat: 'face', name: 'Cyber visor', price: 90, at: [2, 3], w: 28, h: 10,
      map: { f: '#37474f', g: '=rgba(0,229,255,.5)', b: '=rgba(255,255,255,.65)' },
      shapes: [['r', 2, 1, 26, 8, 'f'], ['p', [[2, 1], [27, 1], [2, 8], [27, 8]], '.'], ['r', 4, 2.5, 22, 5, 'g'], ['r', 6, 4, 18, 1, 'b'], ['r', 0, 3, 3, 2, 'f']] },
    { id: 'phones', slot: 'hat', cat: 'face', name: 'Headphones', price: 70, at: [-1.5, -2], top: 2, w: 40, h: 24,
      map: { k: '#37474f', c: '#26c6da', d: '#00838f' },
      shapes: [['o', 19.5, 13.5, 18, 13, 'k', 2.2], ['r', 8, 12, 24, 12, '.'], ['e', 4.5, 18, 4.5, 5.5, 'c'], ['e', 5.5, 18, 2.3, 3.5, 'd'], ['e', 37, 18, 2.6, 4.5, 'c']] },
    // ---- Trend drop: SpriteCook pictures (art/spritecook/wear, rebuilt at head size by scripts/fit-wear.py) ----
    // art = the picture's name in LU.PROP_ART; at = its head offset like the drawn items; top = reach above the head.
    ...[
      ['bucket', 'hat', 'hats', 'Corduroy bucket hat', 55, [-1, -9]], ['trucker', 'hat', 'hats', 'Backwards trucker', 50, [-0.5, -9]],
      ['cowboy', 'hat', 'hats', 'Cowboy hat', 85, [-3, -10.5]], ['catbeanie', 'hat', 'hats', 'Cat-ear beanie', 65, [-0.5, -10]],
      ['fisherman', 'hat', 'hats', 'Fisherman beanie', 45, [-0.5, -6.5]], ['frog', 'hat', 'hats', 'Frog bucket hat', 95, [-1, -8]],
      ['visor', 'hat', 'hats', 'Tennis visor', 40, [-1, -4]], ['halo', 'hat', 'hats', 'Angel halo', 120, [0, -7.5]],
      ['horns', 'hat', 'hats', 'Devil horns', 100, [0, -8]], ['bow', 'hat', 'hats', 'Coquette bow', 45, [8.5, -4]],
      ['balaclava', 'hat', 'hats', 'Knit balaclava', 75, [-0.5, -3]], ['catheadset', 'hat', 'face', 'Cat-ear headset', 110, [-1.5, -6]],
      ['wolfcut', 'hat', 'hair', 'Wolf cut', 60, [-1.5, -3.5]], ['buns', 'hat', 'hair', 'Space buns', 60, [-1.5, -6]],
      ['mullet', 'hat', 'hair', 'Mullet', 55, [-1.5, -3.5]], ['buzz', 'hat', 'hair', 'Bleached buzz cut', 50, [-0.5, -2.5]],
      ['afro', 'hat', 'hair', 'Afro puff', 70, [-3, -14]],
      // Costume, adventure and fashion headwear and hair (sheets hats20g, hair20h), fitted by rule: x = 8.5 - w/4,
      // the hat's bottom 4.5 below the head top, hair's 11; fine-tune in the editor's Clothes fitting card.
      ['knighthelm', 'hat', 'hats', 'Knight helmet', 120, [-1.0, -9.5]], ['ninjaband', 'hat', 'hats', 'Ninja headband', 45, [-1.0, -6.5]],
      ['crown', 'hat', 'hats', 'Royal crown', 150, [1.0, -7.5]], ['tricorn', 'hat', 'hats', 'Pirate tricorn', 90, [-2.0, -8.0]],
      ['wizardhat', 'hat', 'hats', 'Wizard hat', 110, [-1.5, -11.0]], ['kabuto', 'hat', 'hats', 'Samurai helmet', 130, [-1.0, -12.5]],
      ['chefhat', 'hat', 'hats', 'Chef hat', 50, [0, -6.5]], ['tophat', 'hat', 'hats', 'Top hat', 90, [-0.5, -10]],
      ['cybervisor', 'hat', 'hats', 'Cyber visor', 100, [-1, -0.5]],   // (flower crown: its flowers vanish at head size, not shipped)
      ['tiara', 'hat', 'hats', 'Tiara', 80, [1.5, -5.0]], ['mushroom', 'hat', 'hats', 'Mushroom cap', 65, [-1.5, -7.5]],
      ['bunny', 'hat', 'hats', 'Bunny ears', 45, [0.5, -11.0]], ['propeller', 'hat', 'hats', 'Propeller beanie', 55, [-0.5, -8.5]],
      ['pith', 'hat', 'hats', 'Safari pith helmet', 70, [-1.5, -8.0]], ['aviator', 'hat', 'hats', 'Aviator cap', 85, [-0.5, -10]],
      ['gradcap', 'hat', 'hats', 'Graduation cap', 60, [-1.5, -9.5]], ['archer', 'hat', 'hats', 'Archer hat', 65, [-1.5, -7.5]],
      ['hardhat', 'hat', 'hats', 'Hard hat', 40, [-1, -8.5]], ['captain', 'hat', 'hats', 'Captain hat', 75, [-1.0, -7.5]],
      ['spiky', 'hat', 'hair', 'Spiky hero hair', 70, [-2.0, -8.0]], ['pigtails', 'hat', 'hair', 'Pink pigtails', 60, [-3.0, -4.5]],
      ['mohawk', 'hat', 'hair', 'Green mohawk', 60, [-0.5, -7.0]], ['longblue', 'hat', 'hair', 'Long blue hair', 65, [-1.0, -7.5]],
      ['braids', 'hat', 'hair', 'Box braids', 70, [-1.0, -7.5]], ['curly', 'hat', 'hair', 'Red curly top', 55, [-1.5, -7.0]],
      ['ponytail', 'hat', 'hair', 'High ponytail', 55, [-2.0, -7.5]], ['bob', 'hat', 'hair', 'Platinum bob', 55, [-1.0, -6.5]],
      ['dreads', 'hat', 'hair', 'Dreadlocks', 70, [-1.5, -6.0]], ['orangespiky', 'hat', 'hair', 'Orange spikes', 60, [-1.5, -7.5]],
      ['spacebob', 'hat', 'hair', 'Space-age bob', 65, [-1.0, -7.5]], ['herohair', 'hat', 'hair', 'Swoopy white hair', 70, [-1.5, -6.5]],
      ['halfbun', 'hat', 'hair', 'Teal half-up bun', 60, [-1.0, -9.5]], ['rainbowhair', 'hat', 'hair', 'Rainbow streak hair', 80, [-1.0, -7.0]],
      ['silverlong', 'hat', 'hair', 'Silver long hair', 70, [-1.5, -6.5]], ['pompadour', 'hat', 'hair', 'Pompadour', 60, [-1.0, -6.0]],
      ['surfer', 'hat', 'hair', 'Surfer waves', 55, [-1.5, -6.0]], ['sidepart', 'hat', 'hair', 'Side part', 45, [-0.5, -6.0]],
      ['emo', 'hat', 'hair', 'Emo fringe', 55, [-1.0, -7.5]], ['braidcrown', 'hat', 'hair', 'Braid crown', 65, [-0.5, -6.0]],
      ['shield', 'glasses', 'face', 'Y2K shield shades', 85, [2, 3.5]], ['oval', 'glasses', 'face', 'Tiny oval shades', 60, [1.5, 4]],
      ['rect', 'glasses', 'face', '90s slim shades', 65, [1, 4]],
    ].map(([id, slot, cat, name, price, at]) => ({ id: 't-' + id, art: 'wear-' + id, slot, cat, name, price, at, ...(slot === 'hat' ? { top: Math.ceil(-at[1]) } : {}) })),
    // Tops (20x10 fine, on the body columns 2-21) and shorts (22x9) from the SpriteCook clothes sheet.
    // color = the sleeve colour; sleeve = fine rows of the arm it covers (0: bare arms).
    ...[
      ['flame', 'Flame tee', 60, '#252423', 6], ['babytee', 'Y2K baby tee', 45, '#f1b8b9', 6], ['tiedye', 'Tie-dye tee', 50, '#ee6aac', 6],
      ['rugby', 'Rugby polo', 65, '#2e7d32', 11], ['jersey', 'Number 23 jersey', 70, '#b10302', 0], ['varsity', 'Varsity jacket', 110, '#efe3c8', 11],
      ['puffer', 'Puffer vest', 95, '#a7a8ac', 0], ['denimjkt', 'Denim jacket', 85, '#6b8eab', 11], ['hoodie', 'Cropped hoodie', 70, '#c0a6d4', 11],
      ['mesh', 'Mesh tank', 40, '#2b2b2b', 0],
      ['blokecore', 'Retro football shirt', 70, '#efede6', 6], ['argyle', 'Argyle sweater vest', 60, '#b9915f', 0],
      ['flannel', 'Plaid flannel', 65, '#a31515', 11], ['windbreaker', 'Colour-block windbreaker', 90, '#2a9d9a', 11],
      ['smiley', 'Smiley tee', 45, '#f9ca19', 6],   // (crochet vest and star tee: their pattern vanishes at 20x10, not shipped)
      ['utility', 'Utility vest', 70, '#414a27', 0], ['moto', 'Racing jacket', 110, '#c62828', 11], ['cardigan', 'Knit cardigan', 80, '#f1dab2', 11],
      ['bolt', 'Lightning tee', 45, '#fd7703', 6], ['panda', 'Panda sweater', 80, '#f4f4f3', 11], ['limetank', 'Lime stripe tank', 35, '#a1da13', 0],
      ['split', 'Split colour tee', 45, '#e53935', 6], ['moon', 'Moon tee', 50, '#6a3fa0', 6], ['heart', 'Big heart tee', 45, '#e7e7e6', 6],
      ['sailor', 'Sailor top', 60, '#1e2f55', 6], ['flower', 'Flower tee', 45, '#8fdcc0', 6], ['hazard', 'Hazard vest', 55, '#f0c50c', 0],
      ['rainbow', 'Rainbow sweater', 85, '#e53935', 11],
      // Costume, adventure and streetwear tops (sheets tops20d, tops20e).
      ['knight', 'Knight tabard', 120, '#9e9e9e', 11], ['ninja', 'Ninja gi', 90, '#212121', 11], ['astro', 'Astronaut suit', 140, '#eeeeee', 11],
      ['cyber', 'Neon cyber jacket', 120, '#1b1b24', 11], ['pirate', 'Pirate shirt and vest', 85, '#f1ede4', 11], ['wizard', 'Wizard robe', 110, '#5e35b1', 11],
      ['hero', 'Superhero suit', 130, '#d32f2f', 11], ['racer', 'Racing suit', 110, '#f57c00', 11], ['samurai', 'Samurai armour', 140, '#b71c1c', 6],
      ['sheriff', 'Sheriff vest', 80, '#f1ede4', 6], ['mech', 'Mech pilot suit', 130, '#f57c00', 11], ['zombie', 'Zombie rags', 50, '#6d8b3a', 6],
      ['vampire', 'Vampire top', 95, '#1b1b1b', 11], ['explorer', 'Explorer shirt', 70, '#b59a6a', 6], ['hockey', 'Hockey jersey', 75, '#1e4fa0', 11],
      ['karate', 'Karate gi', 70, '#f5f5f5', 11], ['scuba', 'Scuba wetsuit', 90, '#1b1b1b', 11], ['chef', 'Chef jacket', 65, '#f5f5f5', 11],
      ['alien', 'Alien suit', 120, '#4caf50', 11], ['pharaoh', 'Pharaoh collar', 150, '#f2e6c8', 0], ['skate', 'Checkerboard skate tee', 50, '#1b1b1b', 6],
      ['bomber', 'Bomber jacket', 95, '#556b2f', 11], ['biker', 'Leather biker jacket', 120, '#1b1b1b', 11], ['overall', 'Denim overalls', 70, '#f1ede4', 6],
      ['trackjkt', 'Track jacket', 80, '#d32f2f', 11], ['camohood', 'Camo hoodie', 75, '#4b5d2a', 11], ['hawaii', 'Hawaiian shirt', 60, '#1e6fc0', 6],
      ['bowling', 'Bowling shirt', 65, '#1a9a9a', 6], ['turtle', 'Black turtleneck', 70, '#1b1b1b', 11], ['fleece', 'Quarter-zip fleece', 75, '#1e2f55', 11],
      ['gingham', 'Gingham top', 50, '#cc736d', 0], ['bluejersey', 'Basketball jersey', 60, '#1a4590', 0], ['redpuffer', 'Cropped puffer', 110, '#ce3024', 11],
      ['chore', 'Chore jacket', 85, '#673e0f', 11], ['kimono', 'Blossom kimono jacket', 100, '#d9969c', 11], ['fringe', 'Suede fringe vest', 80, '#a7691f', 0],
      ['sequin', 'Sequin top', 90, '#bdbdbd', 0], ['raincoat', 'Yellow raincoat', 70, '#f8c408', 11], ['polo', 'Tennis polo', 55, '#f6f6f6', 6],
      ['lavhood', 'Lavender hoodie', 70, '#b39ddb', 11],
    ].map(([id, name, price, color, sleeve]) => ({ id: 't-' + id, art: 'wear-' + id, slot: 'shirt', cat: 'tops', name, price, color, sleeve, at: [1, 0] })),
    ...[
      ['jorts', 'Baggy jorts', 50], ['camo', 'Camo cargo shorts', 55], ['track', 'Track shorts', 40], ['skirt', 'Pleated tennis skirt', 55],
      ['bball', 'Basketball shorts', 45], ['parachute', 'Parachute shorts', 60], ['checker', 'Checkerboard shorts', 50],
      ['cord', 'Corduroy shorts', 45], ['bike', 'Neon bike shorts', 40], ['sweat', 'Sweat shorts', 35],
      ['floral', 'Floral board shorts', 50], ['plaid', 'Plaid golf shorts', 45], ['miniskirt', 'Denim mini skirt', 50],
      ['cargo', 'Khaki cargo shorts', 45], ['runner', 'Retro running shorts', 40], ['linen', 'Linen shorts', 45],
      ['flameswim', 'Flame swim trunks', 55], ['nylon', 'Colour-block nylon shorts', 50], ['leopard', 'Leopard skirt', 60],
      ['utilshort', 'Black utility shorts', 45],
      ['swim', 'Orange swim shorts', 40], ['cherry', 'Cherry gym shorts', 40], ['skyjorts', 'Sky denim shorts', 45], ['lilac', 'Lilac pleated skirt', 50],
      ['bee', 'Bumblebee shorts', 40], ['pinkcheck', 'Pink check shorts', 45], ['camoskirt', 'Green camo shorts', 45], ['starshort', 'Star shorts', 45],
      ['tennis', 'Tennis shorts', 40], ['tartan', 'Tartan skirt', 55],
      ['knightskirt', 'Knight armour skirt', 110], ['ninjashort', 'Ninja shorts', 60], ['astroshort', 'Astronaut shorts', 90], ['cybershort', 'Cyber cargo shorts', 80],
      ['pirateshort', 'Pirate striped shorts', 60], ['wizardskirt', 'Wizard robe skirt', 80], ['heroshort', 'Superhero shorts', 75], ['hakama', 'Samurai hakama', 90],
      ['chaps', 'Cowboy chaps', 70], ['karateshort', 'Karate shorts', 45], ['kilt', 'Plaid kilt', 65], ['hula', 'Grass hula skirt', 55],
      ['tutu', 'Ballet tutu', 60], ['leather', 'Leather shorts', 75], ['overallshort', 'Red overall shorts', 55], ['orangebball', 'Orange basketball shorts', 45],
      ['rainbowskirt', 'Rainbow sequin skirt', 90], ['greysweat', 'Grey sweat shorts', 35], ['safari', 'Safari shorts', 50], ['pharaohskirt', 'Pharaoh linen skirt', 100],
    ].map(([id, name, price]) => ({ id: 't-' + id, art: 'wear-' + id, slot: 'pants', cat: 'bottoms', name, price, at: [0.5, 4.5] })),
    // ---- Tops (torso offset) ----
    { id: 'tee', slot: 'shirt', cat: 'tops', name: 'Red tee', price: 0, w: 24, h: 10, color: '#e53935', sleeve: 6,
      map: { a: '#e53935', w: '#ffffff' }, shapes: [...SHIRT, NECK, ['e', 8, 4.5, 2.2, 2, 'w']] },
    { id: 'stripes', slot: 'shirt', cat: 'tops', name: 'Sailor stripes', price: 40, w: 24, h: 10, color: '#f5f5f5', sleeve: 6,
      map: { a: '#f5f5f5', n: '=#1e4fa8', c: '#1e4fa8' }, shapes: [...SHIRT, ['b', 4, 4, 2, 'n'], ['t', 12, 0, 4, 0, 'c', 7], NECK] },
    { id: 'hoodie', slot: 'shirt', cat: 'tops', name: 'Green hoodie', price: 60, w: 24, h: 10, color: '#43a047', sleeve: 11,
      map: { a: '#43a047', h: '#2e7d32', p: '#43a047', w: '=#eeeeee' },
      shapes: [...SHIRT, ['e', 12, 0, 7, 3.5, 'h'], ['e', 12, -0.5, 4, 2.2, '.'], ['r', 7, 5, 10, 5, 'p'], ['r', 9, 3, 1, 4, 'w'], ['r', 14, 3, 1, 4, 'w']] },
    { id: 'star', slot: 'shirt', cat: 'tops', name: 'Star tee', price: 50, w: 24, h: 10, color: '#7e57c2', sleeve: 6,
      map: { a: '#7e57c2', s: '#ffd54f' }, shapes: [...SHIRT, NECK, ['g', STAR.map(r => r.replace(/a/g, 's')), 6, 1]] },
    { id: 'sweater', slot: 'shirt', cat: 'tops', name: 'Cozy sweater', price: 55, w: 24, h: 10, color: '#efe3c8', sleeve: 11,
      map: { a: '#efe3c8', r: '#c0504d', w: '=#efe3c8', k: '_#efe3c8' },
      shapes: [...SHIRT, ['b', 4, 100, 3, 'r'], ['m', 0, 5, 24, 1, 'w', 2, 1], ['m', 3, 8, 18, 2, 'k', 2, 1], NECK] },
    { id: 'hawaii', slot: 'shirt', cat: 'tops', name: 'Beach shirt', price: 65, w: 24, h: 10, color: '#26a69a', sleeve: 6,
      map: { a: '#26a69a', f: '=#ffeb3b', q: '=#ff7043', u: '=#e0f2f1' },
      shapes: [...SHIRT, ['t', 12, 0, 3, 0, '.', 3], ...[[6, 4], [17, 3], [10, 7], [19, 7]].map(([x, y]) => ['g', ['.q.', 'qfq', '.q.'], x - 1, y - 1]), ['m', 12, 4, 1, 6, 'u', 1, 3]] },
    { id: 'jacket', slot: 'shirt', cat: 'tops', name: 'Leather jacket', price: 90, w: 24, h: 10, color: '#4e3a33', sleeve: 11,
      map: { a: '#4e3a33', l: '#3b2b26', z: '=#cfd8dc', p: '_#4e3a33' },
      shapes: [...SHIRT, ['t', 12, 0, 4, 0, 'l', 7], ['t', 12, 0, 3, 0, '.', 3.5], ['r', 12, 3, 1, 7, 'z'], ['r', 4, 6, 4, 1, 'p'], ['r', 16, 6, 4, 1, 'p']] },
    { id: 'suit', slot: 'shirt', cat: 'tops', name: 'Fancy suit', price: 120, w: 24, h: 10, color: '#263238', sleeve: 11,
      map: { a: '#263238', l: '#37474f', w: '#fafafa', r: '#e53935' },
      shapes: [...SHIRT, ['t', 12, 0, 9, 0, 'l', 6.5], ['t', 12, 0, 8, 0, 'w', 5], ['r', 11, 1, 2, 7, 'r'], ['r', 10, 1, 4, 1, 'r'], NECK] },
    // ---- Bottoms (torso offset: they cover the nappy from fine row 9 and the tops of the legs) ----
    { id: 'denim', slot: 'pants', cat: 'bottoms', name: 'Denim shorts', price: 0, at: [0, 4.5], w: 24, h: 9,
      map: { a: '#3f6fd8', b: '#2f57b8', l: '_#2f57b8', c: '#6a92ee' },
      shapes: [...SHORTS, ['p', [[5, 0], [5, 1], [12, 0], [12, 1], [18, 0], [18, 1]], 'l'], ['r', 3, 7, 8, 2, 'c'], ['r', 13, 7, 8, 2, 'c']] },
    { id: 'redshorts', slot: 'pants', cat: 'bottoms', name: 'Red shorts', price: 30, at: [0, 4.5], w: 24, h: 9,
      map: { a: '#e53935', b: '#b71c1c', w: '=#ffffff' }, shapes: [...SHORTS, ['r', 2, 2, 1, 6, 'w'], ['r', 21, 2, 1, 6, 'w']] },
    { id: 'plaid', slot: 'pants', cat: 'bottoms', name: 'Plaid shorts', price: 50, at: [0, 4.5], w: 24, h: 9,
      map: { a: '#8d6e63', b: '#5d4037', y: '=#ffca28', z: '=#6d4c41' }, shapes: [...SHORTS, ['m', 4, 2, 16, 7, 'y', 6, 1], ['b', 4, 3, 1, 'z']] },
    { id: 'blackpants', slot: 'pants', cat: 'bottoms', name: 'Black shorts', price: 40, at: [0, 4.5], w: 24, h: 9,
      map: { a: '#37474f', b: '#263238', w: '=#eceff1' }, shapes: [...SHORTS, ['p', [[11, 2], [12, 2], [10, 3], [13, 3]], 'w']] },
    { id: 'cargo', slot: 'pants', cat: 'bottoms', name: 'Cargo shorts', price: 45, at: [0, 4.5], w: 24, h: 9,
      map: { a: '#b5a26b', b: '#8f7f4f', p: '#a08d58' }, shapes: [...SHORTS, ['r', 2, 3, 4, 4, 'p'], ['r', 18, 3, 4, 4, 'p']] },
    { id: 'swim', slot: 'pants', cat: 'bottoms', name: 'Swim shorts', price: 35, at: [0, 4.5], w: 24, h: 9,
      map: { a: '#00acc1', b: '#00838f', w: '=#e0f7fa' }, shapes: [...SHORTS, ['g', ['...w...w...w...w...w..', 'w.w.w.w.w.w.w.w.w.w.w.', '.w...w...w...w...w...w'], 1, 3]] },
    // ---- Shoes (worn on the feet: they recolour the foot of every leg pose, see shod()) ----
    // shoe = colours of the worn pair: 1 upper, 2 its shade, 3 sole, 4 collar/laces.
    // The shapes are only the inventory picture (a shoe seen from the side).
    ...[
      ['sneakers', 'Canvas sneakers', 0, { 1: '#f5f5f5', 2: '#cfd8dc', 3: '#e53935', 4: '#e53935' }, { o: '=#5d4037', a: '=#f5f5f5', b: '=#cfd8dc', c: '=#e53935', s: '=#e53935' }],
      ['runners', 'Running shoes', 40, { 1: '#42a5f5', 2: '#1e88e5', 3: '#fafafa', 4: '#ffca28' }, { o: '=#0d47a1', a: '=#42a5f5', b: '=#1e88e5', c: '=#ffca28', s: '=#fafafa' }],
      ['hightops', 'Black high-tops', 45, { 1: '#37474f', 2: '#263238', 3: '#eceff1', 4: '#eceff1' }, { o: '=#1c262b', a: '=#37474f', b: '=#263238', c: '=#eceff1', s: '=#eceff1' }],
      ['slippers', 'Fluffy slippers', 30, { 1: '#f8bbd0', 2: '#f48fb1', 3: '#ec407a', 4: '#fce4ec' }, { o: '=#ad1457', a: '=#f8bbd0', b: '=#f48fb1', c: '=#fce4ec', s: '=#ec407a' }],
      ['boots', 'Hiking boots', 60, { 1: '#8d6e63', 2: '#6d4c41', 3: '#3e2723', 4: '#ffb300' }, { o: '=#3e2723', a: '=#8d6e63', b: '=#6d4c41', c: '=#ffb300', s: '=#3e2723' }],
      ['goldkicks', 'Gold kicks', 120, { 1: '#ffca28', 2: '#ffa000', 3: '#fafafa', 4: '#fff8e1' }, { o: '=#8d5a00', a: '=#ffca28', b: '=#ffa000', c: '=#fff8e1', s: '=#fafafa' }],
      // Trend drop colourways: 1 upper, 2 its shade, 3 sole, 4 collar/laces; the outline is the last value.
      ...[
        ['dadshoes', 'Chunky dad sneakers', 55, '#eceff1', '#b0bec5', '#90a4ae', '#1e88e5', '#37474f'],
        ['clogs', 'Garden clogs', 40, '#7cb342', '#558b2f', '#33691e', '#aed581', '#1b3d0c'],
        ['platform', 'Platform boots', 85, '#2b2b2b', '#151515', '#616161', '#9e9e9e', '#000000'],
        ['terrace', 'Terrace trainers', 60, '#fafafa', '#e0e0e0', '#b07a4f', '#212121', '#3e2723'],
        ['retro', 'Retro high-tops', 95, '#e53935', '#212121', '#fafafa', '#fafafa', '#3b0d0d'],
        ['moon', 'Moon boots', 70, '#ce93d8', '#ab47bc', '#fafafa', '#f3e5f5', '#4a148c'],
      ].map(([id, name, price, u, d, sole, lace, o]) => [id, name, price, { 1: u, 2: d, 3: sole, 4: lace },
        { o: '=' + o, a: '=' + u, b: '=' + d, c: '=' + lace, s: '=' + sole }]),
    ].map(([id, name, price, shoe, map]) => ({ id, slot: 'shoes', cat: 'shoes', name, price, shoe, w: 14, h: 7, map,
      shapes: [['g', ['..oooo........', '.oaccaoo......', '.oaacaabboo...', 'oaaaaaaaaaaoo.', 'oaaaaaaaaaaaao', 'osssssssssssso', '.oooooooooooo.']]] })),
    // ---- Skin tones ----
    ...Object.keys(SKINS).map(id => ({ id, slot: 'skin', cat: 'skin', name: id[0].toUpperCase() + id.slice(1), price: { mint: 80, sky: 80 }[id] || 0 })),
  ];
  /* Fitting: where an item sits can be moved in the animation editor's "Clothes fitting" card.
   * js/wear-fix.js (LU.WEAR_FIX, shipped) and this computer's own fittings (localStorage) give
   * { id: [x, y] }, [x, y, degrees] or [x, y, degrees, width, height], used instead of the item's `at`. */
  const WEAR_FIX_KEY = 'levelup.wearFix';
  const localFix = () => { try { return JSON.parse(localStorage.getItem(WEAR_FIX_KEY) || '{}'); } catch (e) { return {}; } };
  let WEAR_FIX = Object.assign({}, LU.WEAR_FIX || {}, localFix());
  const atOf = it => WEAR_FIX[it.id] || it.at || [0, 0];
  function setWearAt(id, at) {
    const mine = localFix();
    if (at) mine[id] = at; else delete mine[id];
    localStorage.setItem(WEAR_FIX_KEY, JSON.stringify(mine));
    WEAR_FIX = Object.assign({}, LU.WEAR_FIX || {}, mine);
  }
  addEventListener('storage', e => { if (e.key === WEAR_FIX_KEY) WEAR_FIX = Object.assign({}, LU.WEAR_FIX || {}, localFix()); });
  /* A fitting's third number turns the item (degrees, clockwise) round its centre; the fourth and
   * fifth stretch it (width and height, 1 = as drawn), also from its centre. The new picture is
   * made pixel by pixel (nearest pixel, no blur) and kept, one per item and shape. */
  const TURNED = new WeakMap();
  function turned(img, deg, sx, sy) {
    let byKey = TURNED.get(img); if (!byKey) TURNED.set(img, byKey = new Map());
    const key = deg + ',' + sx + ',' + sy;
    if (byKey.has(key)) return byKey.get(key);
    const w = img.width, h = img.height, a = deg * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
    const ws = w * sx, hs = h * sy;
    const W = Math.max(1, Math.round(Math.abs(ws * cs) + Math.abs(hs * sn))), H = Math.max(1, Math.round(Math.abs(ws * sn) + Math.abs(hs * cs)));
    const src = document.createElement('canvas'); src.width = w; src.height = h;
    const sc = src.getContext('2d'); sc.drawImage(img, 0, 0);
    const from = sc.getImageData(0, 0, w, h).data;
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    const oc = out.getContext('2d'), to = oc.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const rx = x + 0.5 - W / 2, ry = y + 0.5 - H / 2;   // back from the new pixel to the old one
      const u = Math.floor((rx * cs + ry * sn) / sx + w / 2), v = Math.floor((-rx * sn + ry * cs) / sy + h / 2);
      if (u < 0 || v < 0 || u >= w || v >= h) continue;
      const i = (v * w + u) * 4, j = (y * W + x) * 4;
      for (let k = 0; k < 4; k++) to.data[j + k] = from[i + k];
    }
    oc.putImageData(to, 0, 0);
    const r = { c: out, ox: (W - w) / 2 * HALF, oy: (H - h) / 2 * HALF };
    byKey.set(key, r); return r;
  }
  function stampTurned(c, img, x, y, deg = 0, sx = 1, sy = 1) {
    if (!deg && sx === 1 && sy === 1) return stamp(c, img, x, y);
    const t = turned(img, deg, sx, sy); stamp(c, t.c, x - t.ox, y - t.oy);
  }
  for (const it of ITEMS) if (it.shapes) {
    it.draw = (c, x, y) => { const [dx, dy, r, sx, sy] = atOf(it); stampTurned(c, sprite('item:' + it.id, shapes(it.w, it.h, it.shapes), it.map), x + dx, y + dy, r, sx, sy); };
  } else if (it.art) {                                      // a picture item: nothing is drawn until it has loaded
    it.draw = (c, x, y) => { const [dx, dy, r, sx, sy] = atOf(it), i = propReady(it.art); if (i) stampTurned(c, i, x + dx, y + dy, r, sx, sy); };
  }
  const ITEM = Object.fromEntries(ITEMS.map(i => [i.id, i]));

  let outfit = {};
  function setOutfit(o) {
    outfit = Object.assign({}, o || {});
    Object.assign(PAL, SKINS[outfit.skin] || BASE_SKIN);
    const s = worn('shirt');
    if (s) { const r = ramp(s.color); Object.assign(PAL, { X: r.b, x: r.d, Y: r.l, Z: r.o }); }
    const f = worn('shoes');
    if (f) Object.assign(PAL, f.shoe);
  }
  const worn = slot => { const it = ITEM[outfit[slot]]; return it && it.slot === slot && it.draw ? it : null; };
  /* Shoes: a worn pair recolours the feet of every leg grid (standing, bent, crossed legs and
   * the thrown ragdoll), so they follow every pose. FOOT says which fine pixels are the foot.
   * In the foot, skin becomes '1' (upper) or '2' (its shade), the top row '4' (collar) and the
   * lowest painted pixel of each column '3' (sole); setOutfit puts the pair's colours in PAL. */
  const FOOT = { leg: (x, y) => y >= 4, legSquat: (x, y) => y >= 2, legsCross: (x, y, w) => y >= 2 && (x < 6 || x >= w - 6) };
  function shod(name) {
    if (!worn('shoes') || !FOOT[name]) return name;
    const key = name + ':shoe';
    if (!FINE[key]) {
      const g = FINE[name], w = g[0].length;
      const rows = g.map((r, y) => [...r].map((c, x) => (!FOOT[name](x, y, w) || c === '.' || c === 'O' ? c : c === 's' ? '2' : '1')));
      const top = rows.findIndex(r => r.some(c => c === '1' || c === '2'));
      for (let x = 0; x < w; x++) {
        let low = -1;
        for (let y = 0; y < rows.length; y++) if (rows[y][x] === '1' || rows[y][x] === '2') low = y;
        if (low > top) rows[low][x] = '3';
        if (top >= 0 && (rows[top][x] === '1' || rows[top][x] === '2')) rows[top][x] = '4';
      }
      FINE[key] = rows.map(r => r.join(''));
    }
    return key;
  }
  // The arm grid to draw: with a shirt on, the top of the arm is a sleeve.
  const armPart = () => { const s = worn('shirt'); return s && s.sleeve ? 'arm' + s.sleeve : 'arm'; };
  function drawTorsoWear(ctx, tx, ty) { const p = worn('pants'), s = worn('shirt'); if (p) p.draw(ctx, tx, ty); if (s) s.draw(ctx, tx, ty); }
  function drawHeadWear(ctx, hx, hy, animHat) {
    const g = worn('glasses'); if (g) g.draw(ctx, hx, hy);
    const h = worn('hat'); if (h && !animHat) h.draw(ctx, hx, hy);       // an animation's own hat (chef) wins
  }

  /* Draw Buddy in outfit `o` on a canvas. closet: true paints a little wardrobe room behind
   * him (48x52 logical pixels); otherwise just him on a clear background (24x40).
   * stand: a colour (an item's rarity) for the block he stands on: flat, lighter top edge,
   * darker shade under it. Without it the closet keeps its cyan rug and the plain one has none. */
  /* The stand: SpriteCook's display pedestal (art/ui/stand-a-raw.png) redrawn by hand at game size,
   * in 4 shades (1 outline, 2 shade, 3 base, 4 light) so it takes any rarity colour. */
  const STAND = {
    28: ['....11111111111111111111....',
         '..114444444444444444444411..',
         '.14444444444444444444444441.',
         '.14444444444444444444444441.',
         '.13444444444444444444444431.',
         '.13334444444444444444443331.',
         '.12333333333333333333333321.',
         '.12422222222222222222222421.',
         '.12333333333333333333333321.',
         '1123333333333333333333333211',
         '1222222222222222222222222221',
         '.11111111111111111111111111.'],
    22: ['...1111111111111111...',
         '.11444444444444444411.',
         '1444444444444444444441',
         '1344444444444444444431',
         '1233344444444444433321',
         '1242222222222222222421',
         '1233333333333333333321',
         '1222222222222222222221',
         '.11111111111111111111.'],
  };
  const STAND_RANK = ['#9e9e9e', '#42a5f5', '#ab47bc', '#ffb300', '#e53935'];   // chest tier colours, rarest last
  function drawStand(c, x, y, w, col) {
    const r = ramp(col), shade = { 1: r.o, 2: r.d, 3: r.b, 4: r.l };
    STAND[w].forEach((row, j) => { for (let i = 0; i < row.length; i++) if (shade[row[i]]) R(c, x + i, y + j, 1, 1, shade[row[i]]); });
  }
  /* The stand's effect: a soft glow rising off its top and sparkles floating up, more of them
   * and faster the rarer the piece. Behind Buddy (glow) or in front (sparkles), by `front`. */
  function standGlow(c, x, y, w, col, t, front) {
    const r = ramp(col), rank = Math.max(0, STAND_RANK.indexOf(col));
    if (!front) {
      const pulse = 0.5 + 0.5 * Math.sin(t / 420);
      const tall = 10 + rank * 4;
      for (let j = 1; j <= tall; j++) {                          // a column of light as wide as the stand, fading upwards
        const a = (0.3 + 0.08 * rank) * (1 - j / (tall + 1)) * (0.65 + 0.35 * pulse);
        R(c, x + 1 + Math.floor(j / 6), y + 1 - j, w - 2 - 2 * Math.floor(j / 6), 1, `rgba(${parseInt(r.l.slice(1, 3), 16)},${parseInt(r.l.slice(3, 5), 16)},${parseInt(r.l.slice(5, 7), 16)},${a.toFixed(2)})`);
      }
      return;
    }
    const n = 5 + rank * 3, speed = 1700 - rank * 220, high = 18 + rank * 5;
    for (let i = 0; i < n; i++) {
      const ph = ((t / speed) + i / n) % 1, sx = x + 2 + ((i * 11 + Math.floor(t / speed + i / n) * 7) % (w - 4));
      const sy = Math.round(y + 2 - ph * high);
      const colr = i % 3 === 0 ? r.g : r.l;
      if (ph > 0.85 && i % 2) continue;                            // twinkle out near the top
      R(c, sx, sy, 1, 1, colr);
      if (rank >= 3 && ph > 0.3 && ph < 0.6) { R(c, sx - 1, sy, 3, 1, colr); R(c, sx, sy - 1, 1, 3, colr); }   // Legendary+: little crosses
    }
  }
  function renderOutfit(canvas, o, opts = {}) {
    const keep = outfit, closet = !!opts.closet, t = opts.t || 0;
    const lw = closet ? 48 : 24, lh = closet ? 52 : 40, k = Math.max(1, Math.floor(canvas.width / lw));
    const c = canvas.getContext('2d');
    c.imageSmoothingEnabled = false;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, canvas.width, canvas.height);
    c.setTransform(k, 0, 0, k, Math.floor((canvas.width - lw * k) / 2), Math.floor((canvas.height - lh * k) / 2));
    // bg: a SpriteCook room picture (ui/shop-bg.png, ui/wardrobe-bg.png) behind him instead of the
    // drawn closet. Its rug's centre is 3 pixels lower, so he and the stand move down 3 to stand in it.
    const bg = closet && opts.bg && opts.bg.complete && opts.bg.naturalWidth ? opts.bg : null, dy = bg ? 3 : 0;
    if (bg) c.drawImage(bg, 0, 0, lw, lh);
    else if (closet) {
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
      if (!opts.stand) { R(c, 10, 37, 28, 4, '#4dd0e1'); R(c, 12, 41, 24, 1, '#26a6b8'); }   // round rug under his feet
    }
    const st = opts.stand && (closet ? [10, 34 + dy, 28] : [1, 31, 22]);
    if (st) { drawStand(c, st[0], st[1], st[2], opts.stand); standGlow(c, st[0], st[1], st[2], opts.stand, t, false); }
    setOutfit(o);
    const ox = closet ? 16 : 4, oy = closet ? 12 + dy : 9;
    drawCharacter(c, ox, oy, { face: opts.face || 'smile', blink: closet && blinkAt(t) });
    if (st) standGlow(c, st[0], st[1], st[2], opts.stand, t, true);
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
  // Which edited frame plays at time t. A frame with hold: n stays on screen n frame-times.
  function overrideFrame(o, t) {
    const ms = o.frameMs || 100, F = o.frames, total = F.reduce((n, f) => n + (f.hold || 1), 0);
    let k = Math.floor(t / ms) % total;
    for (const f of F) { k -= f.hold || 1; if (k < 0) return f; }
    return F[F.length - 1];
  }
  function drawAnim(name, c, t, face) {
    const o = OVERRIDES[name];
    if (!o || !o.frames || !o.frames.length) return ANIMS[name].draw(c, t, face);
    const fr = overrideFrame(o, t);
    rigPatch = fr.patch || null;
    try { ANIMS[name].draw(c, fr.t, face); } finally { rigPatch = null; }
  }

  // While exporting art, each body part goes to its own layer (see artFrame).
  let artSink = null;
  const layerFor = (ctx, part) => (artSink ? artSink(ctx, part) : ctx);

  /* ---------- Character (rig -> pixels) ---------- */
  // Where a point (px, py) of an unrotated w x len part lands after blit's 90-degree clockwise turns.
  const turnPt = (rot, px, py, w, len) => [[px, py], [len - py, px], [w - px, len - py], [py, w - px]][((rot / 90) % 4 + 4) % 4];
  const DIR = [[0, 1], [-1, 0], [0, -1], [1, 0]];              // which way a turned part points
  // An arm whose box top-left is (x, y). With arm.fore (the forearm's own turn) it bends at the elbow:
  // the upper arm keeps `rot`, the forearm turns to `fore` and can shift by arm.fdx / arm.fdy.
  function drawArm(ctx, arm, x, y, rot = 0, flip = false) {
    if (arm.fore == null) { blit(ctx, armPart(), x, y, { rot, flip }); return; }
    const q = ((rot / 90) % 4 + 4) % 4;
    const [sx, sy] = turnPt(rot, 2, 0, 4, 8), shX = x + sx, shY = y + sy;    // shoulder
    const elX = shX + DIR[q][0] * 4 + (arm.fdx || 0), elY = shY + DIR[q][1] * 4 + (arm.fdy || 0);
    const [ux, uy] = turnPt(rot, 2, 0, 4, 5), [fx, fy] = turnPt(arm.fore, 2, 1, 4, 5);
    blit(ctx, armPart() + 'U', shX - ux, shY - uy, { rot, flip });
    blit(ctx, armPart() + 'F', elX - fx, elY - fy, { rot: arm.fore, flip });
  }

  // Origin (ox, oy) = top-left of head. tx = ox+2; the 24-fine-wide torso box sits at (tx+1, oy+14).
  // Explicit armL.x values were laid out for the old, wider torso, so they get +2.
  function drawCharacter(ctx, ox, oy, rig) {
    const P = rigPatch || {}, off = n => P[n] || {}, X = n => off(n).x || 0, Y = n => off(n).y || 0;
    ox += X('body'); oy += Y('body');
    const tx = ox + 2, ty = oy + 14 + (rig.torsoDy || 0);
    const L = rig.legL || {}, R = rig.legR || {}, lp = off('legL'), rp = off('legR');
    if (!rig.legsGrid) {
      const gl = lp.grid || L.grid || 'leg', gr = rp.grid || R.grid || 'leg';
      if (!lp.hide) blit(layerFor(ctx, 'leg L'), shod(gl), tx + 2.5 + (L.dx || 0) + X('legL'), ty + 7.5 + (L.dy || 0) + Y('legL'));
      if (!rp.hide) blit(layerFor(ctx, 'leg R'), shod(gr), tx + 7.5 + (R.dx || 0) - (gr === 'legSquat' ? 1 : 0) + X('legR'), ty + 7.5 + (R.dy || 0) + Y('legR')); // both feet point the way he faces
    }
    const bx = tx + 1 + X('torso'), by = ty + Y('torso');
    blit(layerFor(ctx, 'torso'), 'torso', bx, by);
    drawTorsoWear(layerFor(ctx, 'clothes'), snap(bx), snap(by));
    if (rig.legsGrid) blit(layerFor(ctx, 'legs'), shod(rig.legsGrid), tx - 1 + X('legs'), ty + 7 + Y('legs'));

    const hx = ox + (rig.headDx || 0) + X('head'), hy = oy + (rig.headDy || 0) + Y('head');
    blit(layerFor(ctx, 'head'), 'head', hx, hy);
    const fname = P.face || rig.face;
    const f = FACES[fname] || FACES.neutral;
    const face = rig.blink && !['sleep', 'calm'].includes(fname) ? BLINK.concat(f.filter(r => r[1] >= 7 || NOSE.includes(r))) : f;
    // The face sits one pixel below the head's top-left and moves with it in half pixels.
    drawFace(layerFor(ctx, 'face'), snap(hx), snap(hy) + 1, face, true);
    drawHeadWear(layerFor(ctx, 'hat & glasses'), snap(hx), snap(hy), !!rig.hat);
    const info = { tx, ty, hx, hy };
    const hatTop = rig.hat ? 8 : worn('hat') ? (WEAR_FIX[worn('hat').id] ? Math.max(1, Math.ceil(-atOf(worn('hat'))[1])) : worn('hat').top || 3) : 1;
    if (!headAt || hy < headAt.y) headAt = { x: hx, y: hy, over: hatTop };   // topmost head this frame
    if (rig.hat) rig.hat(layerFor(ctx, 'hat & glasses'), info);
    if (rig.mid) rig.mid(layerFor(ctx, 'held item'), info);   // props between body and arms (held objects)

    const aL = rig.armL || {}, aR = rig.armR || {}, al = off('armL'), ar = off('armR');
    // Resting arms hang straight down flush against the torso: shoulders level with the top
    // of the body, sharing its outline, hands at the hips.
    if (!(al.hide ?? aL.hide)) drawArm(layerFor(ctx, 'arm L'), aL, (aL.x != null ? aL.x + 2 : tx - 1.5 + (aL.dx || 0)) + X('armL'), (aL.y != null ? aL.y : ty - 0.5 + (aL.dy || 0)) + Y('armL'),
      al.rot ?? aL.rot, al.flip ?? false);
    if (!(ar.hide ?? aR.hide)) drawArm(layerFor(ctx, 'arm R'), aR, (aR.x != null ? aR.x : tx + 11.5 + (aR.dx || 0)) + X('armR'), (aR.y != null ? aR.y : ty - 0.5 + (aR.dy || 0)) + Y('armR'),
      ar.rot ?? aR.rot, ar.flip ?? true);
    return info;
  }

  const STAND_X = 32, STAND_Y = FLOOR - 26, DESK_TOP = 38;

  /* ---------- Shared furniture ---------- */
  // A desk whose top surface (y 38-41) is visible, so items on it sit in front of the arms.
  function desk(ctx, top = '#c97b4a', front = '#a0522d') {
    box(ctx, 13.5, DESK_TOP + 3.5, 53, FLOOR - DESK_TOP - 3, front);                 // front panel
    for (const x of [18, 46]) {                                                    // drawers with handles
      box(ctx, x, DESK_TOP + 5, 16, 3, front);
      fine(ctx, x + 6.5, DESK_TOP + 6, 3, 1, ramp(front).o); fine(ctx, x + 7, DESK_TOP + 6, 2, HALF, ramp(front).l);
    }
    box(ctx, 11.5, DESK_TOP, 57, 4.5, top, { glint: true });                        // top slab
    fine(ctx, 13.5, DESK_TOP + 4.5, 53, HALF, 'rgba(0,0,0,.25)');                  // shadow under the top
  }

  // Seated at a desk. mode: 'type' (both hands typing) | 'write' (right hand moves along the desk).
  function seated(ctx, t, face, o = {}) {
    const oy = STAND_Y, tx = STAND_X + 2, ty = oy + 14, top = DESK_TOP;
    if (!prop(ctx, 'deskchair', tx + 5.5, ty + 18.5)) box(ctx, tx - 1.5, ty - 2.5, 15, 11, '#7a5245', { glint: true });   // chair back
    if (o.behind) o.behind(ctx, t);
    // A slow breath, plus a small eased nod now and then.
    const nod = snap(arc((t % 4200) / 700) + ease(t, 3000) * 0.5);
    let armL, armR;
    if (o.mode === 'write') {
      // The hand glides along the line, then sweeps back quickly to start the next one.
      const p = (t % 2400) / 2400, reach = p < 0.85 ? p / 0.85 : 1 - (p - 0.85) / 0.15;
      armL = { x: tx - 3, y: top - 3 + wave(t, 3000, 0.5), rot: 270 };
      armR = { x: tx + 4 + snap(reach * 6), y: top - 3 - every(t, 140) * 0.5, rot: 90 };
    } else {
      // Elbows at the desk: upper arms hang, forearms rest on the keyboard and the hands take turns tapping.
      const k = every(t, 170);
      armL = { rot: 0, fore: 270, fdy: -k * 0.5 };
      armR = { rot: 0, fore: 90, fdy: -(1 - k) * 0.5 };
    }
    const info = drawCharacter(ctx, STAND_X, oy, { face, blink: blinkAt(t), headDy: nod, armL, armR, hat: o.hat });
    if (!prop(ctx, 'desk', 40, DESK_TOP + 13)) desk(ctx, o.deskTop, o.deskFront);   // its top is at DESK_TOP, its front stands nearer us
    if (o.front) o.front(ctx, t, Object.assign(info, { handR: armR.x, top }));
  }

  /* ---------- Desk props ---------- */
  function openBook(ctx, x, y, t, cover = '#c62828') {
    box(ctx, x - 1.5, y - 0.5, 15, 4, cover);
    fine(ctx, x, y, 6, 2.5, '#fffdf5'); fine(ctx, x + 6, y, 6, 2.5, '#f2ead6');
    fine(ctx, x + 6, y, HALF, 3, '#8d6e63');
    for (let i = 0; i < 2; i++) { fine(ctx, x + 1, y + 0.5 + i, 4, HALF, '#c9bea6'); fine(ctx, x + 7.5, y + 0.5 + i, 4, HALF, '#c9bea6'); }
    const p = (t % 3000) / 3000;                              // page turn
    if (p > 0.85) { const k = (p - 0.85) / 0.15; rect(ctx, x + 6 - Math.round(Math.sin(k * Math.PI) * 4), y - Math.round(Math.sin(k * Math.PI) * 3), 3, 2, '#ffffff'); }
  }
  const LAMP = shapes(14, 26, [['t', 6.5, 0, 7, 7, 'a', 3], ['r', 5, 7, 3, 16, 'p'], ['e', 6.5, 24.5, 6.5, 2, 'p'], ['r', 4, 7, 5, 1, 'y']]);
  function lamp(ctx, x, on = true) {
    if (on) { ctx.fillStyle = 'rgba(255,236,150,.18)'; ctx.beginPath(); ctx.moveTo(x, DESK_TOP - 9); ctx.lineTo(x + 6, DESK_TOP - 9); ctx.lineTo(x + 12, DESK_TOP); ctx.lineTo(x - 6, DESK_TOP); ctx.fill(); }
    stamp(ctx, sprite('lamp' + on, LAMP, { a: '#ffb300', p: '#455a64', y: on ? '=#fff59d' : '=#8d6e63' }), x - 0.5, DESK_TOP - 13);
  }
  const MUG = shapes(13, 10, [['o', 9.5, 5, 3, 3, 'a', 1.2], ['r', 1, 1, 8, 9, 'a'], ['r', 2, 1, 6, 1, 'c'], ['e', 5, 5.5, 1.6, 1.4, 'h']]);
  function mug(ctx, x, t) {
    stamp(ctx, sprite('mug', MUG, { a: '#ef5350', c: '=#5d4037', h: '=#ffffff' }), x - 0.5, DESK_TOP - 4);
    const s = every(t, 300, 3);
    rect(ctx, x + 1 + (s % 2), DESK_TOP - 5 - s, 1, 1, 'rgba(255,255,255,.8)');
    rect(ctx, x + 2 - (s % 2), DESK_TOP - 7 - s, 1, 1, 'rgba(255,255,255,.6)');
  }
  function bookStack(ctx, x) {
    ['#1e88e5', '#43a047', '#fb8c00', '#8e24aa'].forEach((c, i) => {
      const bx = x + (i % 2), by = DESK_TOP - 2.5 - i * 2;
      box(ctx, bx, by, 8.5, 2.5, c, { glint: i === 3 });
      fine(ctx, bx + 7.5, by + HALF, HALF, 1.5, '#fff8e1');                       // page edges
    });
  }
  function monitor(ctx, x, y, w, h) {
    box(ctx, x + Math.floor(w / 2) - 1.5, y + h, 3, DESK_TOP - (y + h) + 0.5, '#455a64');
    box(ctx, x + Math.floor(w / 2) - 4.5, DESK_TOP - 1.5, 9, 2, '#455a64');
    box(ctx, x - 1.5, y - 1.5, w + 3, h + 3, '#2f3b46', { glint: true });
  }
  // A generic lit screen (code lines), for previews.
  function screen(ctx, x, y, w, h) {
    fine(ctx, x, y, w, h, '#16243a');
    [[1, 1, 7, '#7fc8ff'], [2, 3, 9, '#ffd54f'], [2, 5, 6, '#a5d6a7'], [1, 7, 10, '#7fc8ff']].forEach(([dx, dy, lw, c]) => fine(ctx, x + dx, y + dy, Math.min(lw, w - dx - 1), 1, c));
    fine(ctx, x, y, w, HALF, 'rgba(255,255,255,.15)');
  }
  // Guitar body (9 x 7, neck to the right) and dumbbell (6 x 3, or 3 x 6 upright).
  const GUITAR = shapes(22, 14, [['e', 6, 7, 6, 6.5, 'a'], ['e', 12, 7, 4.5, 5, 'a'], ['r', 15, 5.5, 7, 3, 'n'], ['e', 9.5, 7, 2, 2, 'h'], ['r', 4, 6, 1, 3, 'b']]);
  const BELL = shapes(12, 6, [['r', 0, 0, 3, 6, 'w'], ['r', 9, 0, 3, 6, 'w'], ['r', 3, 2, 6, 2, 'g']]);
  const BELL_UP = BELL[0].split('').map((_, x) => BELL.map(r => r[x]).join(''));
  function guitar(ctx, x, y) { stamp(ctx, sprite('guitar', GUITAR, { a: '#e0662a', n: '#6d4128', h: '=#3b1d0e', b: '=#3b1d0e' }), x, y); }
  function dumbbell(ctx, x, y, up) { stamp(ctx, sprite('bell' + !!up, up ? BELL_UP : BELL, { w: '#546e7a', g: '#b0bec5' }), x, y); }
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
    rect(ctx, X0, 0, VW, H, wall);
    speckle(ctx, X0, 0, VW, FLOOR - 16, 'rgba(0,0,0,.05)', 0.05, 1);
    speckle(ctx, X0, 0, VW, FLOOR - 16, 'rgba(255,255,255,.07)', 0.04, 7);
    fade(ctx, X0, 0, VW, 6, 'rgba(0,0,0,A)', 0.10);                           // ceiling shadow
    // wainscot under the rail: panels with a lit top edge and a dark bottom edge
    fine(ctx, X0, FLOOR - 15, VW, 15, 'rgba(0,0,0,.05)');
    for (let x = from(2, 13); x < X1; x += 13) {
      fine(ctx, x, FLOOR - 12, 10, HALF, 'rgba(0,0,0,.10)'); fine(ctx, x, FLOOR - 12, HALF, 9, 'rgba(0,0,0,.10)');
      fine(ctx, x, FLOOR - 3 - HALF, 10, HALF, 'rgba(255,255,255,.18)'); fine(ctx, x + 10 - HALF, FLOOR - 12, HALF, 9, 'rgba(255,255,255,.18)');
    }
    rect(ctx, X0, FLOOR - 16, VW, 1, rail);
    fine(ctx, X0, FLOOR - 16, VW, HALF, 'rgba(255,255,255,.35)'); fine(ctx, X0, FLOOR - 15, VW, HALF, 'rgba(0,0,0,.15)');
    // floor planks
    rect(ctx, X0, FLOOR, VW, H - FLOOR, floor);
    // The last row (y 55) is stretched down behind the diary: it only gets the plank seams,
    // which become long boards there, never a horizontal seam or speckles.
    for (let r = 0, y = FLOOR + 1; y < H; r++, y += 3) {
      if (y + 3 < H) fine(ctx, X0, y + 3 - HALF, VW, HALF, 'rgba(0,0,0,.12)');
      for (let x = from((r % 2) * 9 + 4, 18); x < X1; x += 18) fine(ctx, x, y, HALF, Math.min(3 - HALF, H - y), 'rgba(0,0,0,.16)');
    }
    speckle(ctx, X0, FLOOR + 1, VW, H - FLOOR - 2, 'rgba(0,0,0,.08)', 0.07, 3);
    speckle(ctx, X0, FLOOR + 1, VW, H - FLOOR - 2, 'rgba(255,255,255,.10)', 0.04, 9);
    rect(ctx, X0, FLOOR, VW, 1, floorLine);
    fade(ctx, X0, FLOOR + 1, VW, 3, 'rgba(0,0,0,A)', 0.18);                  // wall shadow on the floor
    // skirting board
    fine(ctx, X0, FLOOR - 1 - HALF, VW, 1 + HALF, floorLine); fine(ctx, X0, FLOOR - 1 - HALF, VW, HALF, 'rgba(255,255,255,.25)');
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
  const PLANT = shapes(20, 24, [
    ['e', 9.5, 8.5, 6.5, 5.5, 'a'], ['e', 4, 10, 4, 3, 'b'], ['e', 15.5, 10, 4, 3, 'b'], ['e', 6.5, 4, 3.5, 3.5, 'b'], ['e', 13, 4.5, 3.5, 3.5, 'a'], ['e', 9.5, 2, 2.5, 2, 'b'],
    ['p', [[9, 5], [9, 6], [10, 7], [5, 9], [6, 10], [14, 9], [15, 10]], 'v'],
    ['t', 9.5, 15, 23, 5, 'p', 6.5], ['r', 2, 12, 16, 3, 'r'],
  ]);
  function plant(ctx, x, y) {
    stamp(ctx, sprite('plant', PLANT, { a: '#43a047', b: '#5cb85c', v: '_#43a047', p: '#c1653c', r: '#d9774a' }, { glint: 'r' }), x - 1.5, y - 0.5);
  }
  function shelf(ctx, x, y, w) {
    const cs = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#00897b'];
    for (let i = 0, cx = x + 1; cx < x + w - 2; i++) {
      const bw = 2 + (i % 2), by = y + (i % 3 === 0 ? 1 : 0), bh = 6 - (i % 3 === 0 ? 1 : 0), c = cs[i % cs.length];
      box(ctx, cx, by, bw + HALF, bh, c, { flat: true });
      fine(ctx, cx + HALF, by + HALF, HALF, bh - 1, ramp(c).l);                      // lit left edge
      fine(ctx, cx + HALF, by + 1.5, bw - HALF, HALF, ramp(c).g); fine(ctx, cx + HALF, by + bh - 1.5, bw - HALF, HALF, ramp(c).d);   // spine bands
      cx += bw + (i % 4 === 3 ? 1 : 0);
    }
    box(ctx, x, y + 5.5, w, 1.5, '#7a5236');                                         // plank
  }
  // Wooden chair, side view (back on the left). x, y = top-left of the backrest.
  function chair(ctx, x, y, wood = '#8d5a36', dark = '#6d4128') {
    box(ctx, x - HALF, y, 2, 14.5, dark);                                            // back post + back leg
    for (const r of [1.5, 4]) box(ctx, x + 1, y + r, 2, 2, wood, { flat: true });    // backrest slats
    box(ctx, x + 8, y + 8, 2, 6.5, dark);                                            // front leg
    fine(ctx, x + 1.5, y + 11.5, 6.5, 1, ramp(dark).o);                             // stretcher
    box(ctx, x - HALF, y + 6.5, 11, 2.5, wood, { glint: true });                     // seat
    fine(ctx, x - 1, y + 14.5, 12, HALF, 'rgba(0,0,0,.15)');                         // shadow
  }
  // Round rug on the floor, centred at cx.
  function rug(ctx, cx, w, c1, c2) {
    const y = FLOOR + 1, o = ramp(c1).o;
    fine(ctx, cx - w / 2 + 1, y - HALF, w - 2, 4.5, o); fine(ctx, cx - w / 2 - HALF, y, w + 1, 3.5, o);
    fine(ctx, cx - w / 2 + 1, y, w - 2, 3.5, c1); fine(ctx, cx - w / 2, y + HALF, w, 2.5, c1);
    fine(ctx, cx - w / 2 + 2, y + 1, w - 4, HALF, c2); fine(ctx, cx - w / 2 + 2, y + 2.5, w - 4, HALF, c2);
    fine(ctx, cx - w / 2 + 1, y, w - 2, HALF, ramp(c1).l);
    for (let i = cx - w / 2 + 1; i < cx + w / 2 - 1; i += 1) fine(ctx, i, y + 4, HALF, HALF, c2);   // fringe
  }
  // Small table with two legs. x, y = top-left of the table top (12 wide, 10 tall).
  function sideTable(ctx, x, y, wood = '#8d5a36', dark = '#6d4128') {
    box(ctx, x + 1, y + 1, 2, 9.5, dark); box(ctx, x + 9, y + 1, 2, 9.5, dark);
    fine(ctx, x + 2.5, y + 6, 7, 1, ramp(dark).o);
    box(ctx, x, y, 12, 2, wood, { glint: true });
    fine(ctx, x - 1, y + 10.5, 14, HALF, 'rgba(0,0,0,.15)');
  }
  // Round wall clock, 10 x 10, hands moving with t.
  const CLOCK = shapes(20, 20, [['e', 10, 10, 10, 10, 'a'], ['e', 10, 10, 7.5, 7.5, 'f'], ['p', [[10, 3], [10, 16], [3, 10], [16, 10]], 'k']]);
  function wallClock(ctx, x, y, t) {
    stamp(ctx, sprite('clock', CLOCK, { a: '#e53935', f: '=#fffde7', k: '=#455a64' }), x, y);
    const a = t / 6000;
    line(ctx, x + 5, y + 5, x + 5 + Math.cos(a) * 2.5, y + 5 + Math.sin(a) * 2.5, '#263238');
    line(ctx, x + 5, y + 5, x + 5, y + 2.5, '#263238');
  }
  // A framed poster, 12 x 14 (alert: red warning instead of the orange arrow).
  function poster(ctx, x, y, alert) {
    box(ctx, x, y, 12, 14, '#8b5524', { glint: true });
    fine(ctx, x + 1, y + 1, 10, 12, alert ? '#ffcdd2' : '#fff3e0'); fine(ctx, x + 1, y + 1, 10, HALF, 'rgba(0,0,0,.15)');
    const c = alert ? '#e53935' : '#ff9f43';
    box(ctx, x + 3, y + 3.5, 2.5, 6.5, c, { outline: false }); box(ctx, x + 3, y + 7.5, 5, 2.5, c, { outline: false });
  }
  // Curtains hanging from a rod: one 3-wide curtain at each x in xs, with folds.
  function curtains(ctx, xs, y, h, color) {
    const r = ramp(color);
    for (const cx of xs) {
      fine(ctx, cx - HALF, y + 1, 4, h, r.o); fine(ctx, cx, y + 1, 3, h - HALF, color);
      for (let k = 0; k < 3; k++) fine(ctx, cx + HALF + k, y + 1, HALF, h - HALF, k % 2 ? r.l : r.d);
    }
    fine(ctx, Math.min(...xs) - 1, y, Math.max(...xs) - Math.min(...xs) + 5, 1, '#6d4128'); fine(ctx, Math.min(...xs) - 1, y, Math.max(...xs) - Math.min(...xs) + 5, HALF, '#8d5a36');
  }
  // A wooden picture frame; paint(x, y, w, h) draws the picture inside it.
  function frame(ctx, x, y, w, h, wood, paint) {
    fine(ctx, x + HALF, y + h, w, HALF, 'rgba(0,0,0,.15)');
    box(ctx, x, y, w, h, wood, { glint: true });
    paint(x + 1, y + 1, w - 2, h - 2);
    fine(ctx, x + 1, y + 1, w - 2, HALF, 'rgba(0,0,0,.18)');
  }
  // Soft light: three stepped discs, so the glow keeps a pixel-art banded look.
  function glow(ctx, cx, cy, r, rgb, a = 0.1) {
    ctx.fillStyle = `rgba(${rgb},${a})`;
    for (let i = 3; i >= 1; i--) { ctx.beginPath(); ctx.arc(cx, cy, (r * i) / 3, 0, Math.PI * 2); ctx.fill(); }
  }
  // Brick wall: staggered 8 x 3 bricks, each with a lit top edge and a shaded bottom edge.
  function bricks(ctx, x0, y0, w, h, base, mortar) {
    const r = ramp(base);
    fine(ctx, x0, y0, w, h, mortar);
    for (let row = 0, y = y0; y < y0 + h; row++, y += 3) {
      for (let x = x0 - (row % 2 ? 4 : 0); x < x0 + w; x += 8) {
        const bx = Math.max(x0, x + HALF), bw = Math.min(x + 8, x0 + w) - bx, bh = Math.min(2.5, y0 + h - y - HALF);
        if (bw <= 0 || bh <= 0) continue;
        const tone = noise2(x * 3, y * 5) > 0.7 ? r.d : base;
        fine(ctx, bx, y + HALF, bw, bh, tone); fine(ctx, bx, y + HALF, bw, HALF, r.l);
        if (bh > 1) fine(ctx, bx, y + bh, bw, HALF, r.d);
      }
    }
    speckle(ctx, x0, y0, w, h, 'rgba(0,0,0,.06)', 0.05, 4);
  }
  // Acoustic foam tile (5 x 5): lit top-left, shaded bottom-right, a raised centre.
  function foam(ctx, x, y, base) {
    const r = ramp(base);
    fine(ctx, x, y, 5, 5, base);
    fine(ctx, x, y, 5, HALF, r.l); fine(ctx, x, y, HALF, 5, r.l);
    fine(ctx, x, y + 4.5, 5, HALF, r.o); fine(ctx, x + 4.5, y, HALF, 5, r.o);
    fine(ctx, x + 1.5, y + 1.5, 2, 2, r.d); fine(ctx, x + 1.5, y + 1.5, 2, HALF, r.l);
  }
  const PENDANT = shapes(10, 7, [['t', 5, 0, 5, 5, 'a', 1.5], ['r', 3, 6, 4, 1, 'y']]);
  const SUN = shapes(16, 16, [['e', 8, 8, 8, 8, 'a']]);
  const MOON = shapes(12, 12, [['e', 6, 6, 6, 6, 'a'], ['e', 4, 4.5, 1.5, 1.5, 'c'], ['e', 8, 8, 1.2, 1.2, 'c']]);
  const CLOUD = shapes(28, 10, [['e', 9, 6, 7, 4, 'a'], ['e', 16, 4.5, 7, 4.5, 'a'], ['e', 21, 6.5, 6, 3.5, 'a'], ['r', 3, 7, 22, 3, 'a']]);
  const TREE = shapes(24, 44, [['r', 10, 22, 4, 22, 'w'], ['e', 12, 12, 11.5, 10.5, 'a'], ['e', 7, 15, 5.5, 5.5, 'b'], ['e', 15.5, 7.5, 5.5, 5.5, 'b'], ['e', 9, 6, 4, 4, 'a']]);
  const SHADE = shapes(16, 12, [['t', 8, 0, 11, 8, 'a', 4], ['r', 6, 11, 4, 1, 'y']]);

  /* ---------- Decor from SpriteCook ----------
   * Nine room items generated with SpriteCook (art/spritecook/decor-sheet.png, asset id in
   * spritecook-assets.json; its terms allow commercial use on every plan, no credit needed),
   * then sliced, shrunk to game size and cut to 12 colours each. One letter = one fine pixel. */
  const DECOR = {
    cactus: { pal: {"a":"#8e4234","b":"#622c24","c":"#b15846","d":"#e17e56","e":"#365a3e","f":"#d06c47","g":"#2e291d","h":"#417146","i":"#50844a","j":"#230705","k":"#60944e","l":"#8d9051"},
      rows: [".....abbb......","....acdccb.....","....ebfdcgg....","...ehhbceiej...","..eikikhkikhj..","..ekilkikiike..",".ekhkkkikkikhg.",".ekikkkikkhkhg.",".ehikkiikkhieg.",".eehikkikkhhej.",".beheiihihhhbj.","gfbeehhehehgbcj","gffcbbbbbbbcfcj","gcddddddddddfaj","jafffffffffffb.",".gacfffffffab..","..bcaaaaaaccg..","..jcffffffcaj..","..gcffffffcaj..","..jbffffffcbj..","...jbcfffabj...","....jjjjjj....."] },
    globe: { pal: {"a":"#210503","b":"#1c3e5c","c":"#411b12","d":"#885238","e":"#0f162b","f":"#51a1b0","g":"#55916a","h":"#438577","i":"#306a72","j":"#67311c","k":"#61aec9","l":"#130100"},
      rows: ["............aaa.....","......bbbbb.cdda....","....ebfgghibdcjdc...","...bbkkkkkkfielcdc..","..bgkfkkkkkkgbeljjl.",".bigkgkkkkkfgib.lda.","ebggggkkkkfgggieljja","biggfkkkkkghgghbecda","bghfkkkkkkfhffibeada","bfghfkkkkfggggiieada","bffgghkkkfggggiibada","bifggggfkkfggiibeada","bifhgggfkkkkiiie.jda",".biiiggkkkffiib.acjl",".eiiiihffffiiib.lda.","..eiiiiffifiib.ajcl.","...eeiifffibealdjl..","...cdaeeeeelajdjl...","...cjdjjjjjjdjll....","....alcjjjjcll......","......lacjcal.......","......aajdcaa.......","....acjjjdcjjcl.....","...laddjjjjjdda.....","....lcjdddddjca.....",".....allallall......"] },
    cushion: { pal: {"a":"#240603","b":"#461d12","c":"#74371f","d":"#f6bd7f","e":"#fbe0b2","f":"#fce5ba","g":"#e0753a","h":"#f7a550","i":"#face95","j":"#ec9447","k":"#cf5632","l":"#faae59"},
      rows: ["......aaaaaaa......","....abcdeffedca....","..bcghhhdffihhjkb..",".agdddhhhiihhhlljc.",".ceffffdjggjdefffla","bjefeddlgkkjlldific","bdedhhhhdiidhhhhlic","bllhhhjiffffdhhhjlc","bjggjhiffffffdjgggc",".ckkggiefffeidggkkb",".bkkkgldiiiidlkkkca","..bkkkjjjjjjjjkkca.","...abcgjjjjjjkca...","......acccccba....."] },
    photo: { pal: {"a":"#230603","b":"#3d1811","c":"#7f4c2c","d":"#b16c3b","e":"#b18466","f":"#6f3b20","g":"#4f2c1d","h":"#a45e31","i":"#8e5839","j":"#e8e0d7","k":"#97c2dd","l":"#82aecd"},
      rows: [".........aaaaaaa...","..baaaaabcccdedfa..",".bgcceeeeddddhcca..",".bfhddhihicdeecia..",".bfdceejjjjkkjihg..",".bfhhjkkllllljihb..",".gbchjlkjklllkihf..",".gbchjljjklllkjchb.",".bbcdejllllllkjcdg.","..bfdejlllllfclcdb.","..bfdiklcilcffjihg.",".bafdhjeffffffeihia",".bbghhjcffffffeeiia",".bbbihekffffffejcha","bbgbcdekffeejjjjfdb","bggbfdejjjjjeedicib","bfgafdieeiihhddddhb","baaafdhdddddhifbbaa","...gbchifgbaaaaaa..","....aaaaaaa........"] },
    radio: { pal: {"a":"#31100e","b":"#290707","c":"#572d1a","d":"#9d3a34","e":"#905543","f":"#cc7967","g":"#c8564c","h":"#f6e2bb","i":"#eecda1","j":"#dbb58e","k":"#9d765b","l":"#cca37f"},
      rows: ["......a............","......aaaa.........","..........aba......","..bbbbbbbbbaaaaab..",".cddddddddddddeedc.","bdfggggggggggggdgdb","aghhhhhhhhhhhhhhiga","afjkkkkkkkkkkkkklfa","afkcccccccdccccckfa","aflcccccccdccccclfa","afijjjjjjihhjlihhfa","afjljjjjjihkkeeihfa","aflkkkkkkjheiflkhfa","afjlllllljheiifkhfa","afiljjjjjihkkkeihfa","agijjjjjjihhlkihiga",".cdeeeeeeeeeedeedc.","..babbbbbbbbbbbab.."] },
    fishbowl: { pal: {"a":"#163051","b":"#28536f","c":"#5494b4","d":"#72adcd","e":"#a9d8e8","f":"#65a7c7","g":"#7bceec","h":"#4d769f","i":"#4288cc","j":"#ab6946","k":"#4289ac","l":"#b3a087"},
      rows: ["......abaaaaaaaa......","....aacdeeeeeedcaa....","...beedffffffffgeda...","...heccffffffffcfeb...","...bgedcbbbbbbcdefa...","..beeddgeeeeeedddeca..",".adedgggddddddgggdeha.",".bedgggggggggggggedea.","acdiidggggggggggdiigh.","bgigeiiiiiiiiiiiiiidga","bdidiiigfiijjhiiiiiida","bdiiiikiikjjjhhjhiiida","bdiiiihkijljjjjjhiiida","bdikcihkkjjjjjjjiiiffa","aciibhbkkhjjjjjjbhifba",".bdikhbhkihjjiibhbida.",".ackbbbbiiihbikhhkfba.","..bdllbllldhdllbhcfa..","...hdllllllllllllfb...","...abhdljjllljldha....",".....abhffffffhba.....",".......aaaaaaaa......."] },
    records: { pal: {"a":"#100404","b":"#251417","c":"#3b1a1b","d":"#64373a","e":"#964345","f":"#ab6f45","g":"#e1924f","h":"#e06153","i":"#35282e","j":"#1c1b24","k":"#42665a","l":"#374042"},
      rows: [".........aaaaa.......","...bbbacdefggfaaaa...","..cffffffeehhgijjjj..","..chhekljjjlggfkljja.","..cghildeeijdgffgljja","..bgfjjhhhdjjggegdija",".cfegijdhhdjihhedlkia","bggdheijjjllehhgjila.","bbfdgheijjlehhhhljaa.","bklcghhhhgggggffcjkka",".bkkdgggdcbbbccblkla.","aedlbjcefgfffdlklldda","adeedlkdgggflkkiddi..",".bcddekklfdlkliedba..","...bdddikkkkiddicb...","......ccdiidecc......","........caeda........","..........cb........."] },
    teddy: { pal: {"a":"#210604","b":"#814225","c":"#8f4d2b","d":"#66301d","e":"#592617","f":"#37130c","g":"#72361e","h":"#c37946","i":"#954e29","j":"#97522c","k":"#b0693d","l":"#944d29"},
      rows: ["....aaaa..aaa..aaaa..","...abbcdaeeeeffbccga.","...aghhgciiiicgdhhja.","...agkbciiiiiiijchba.","....afblliiiiiiibda..","....abclliiiiiiilfa..","....ajcgiiiibbiiiea..","....ajjdbiiljeiilea..","....abcdcbjkggiigea..","....aabkjejhklbbga...",".....afbhkhhjbgdfa...","....aaffgjjcdeeeea...","...afdddbeeedggllda..","..aecgdbkkjcccgilcda.",".aecbegkhhhhhjgdcljf.",".addedbhhhhhhkgfbiiba","afddfdchhhhhhbefeiiga","fkjlbdbjkhhkbdddebgda","fhhicceckhhbdijleeddf","fhhkicggclddchhkcaaa.","akhkggdegcggkhhhba...",".fkdddfaaaaekhhhda...","..aaaaa...aabkjba....","............faaa....."] },
    lights: { pal: {"a":"#1c0201","b":"#1e0805","c":"#140201","d":"#280f0d","e":"#1a0201","f":"#b8875b","g":"#f4de83","h":"#efc16e","i":"#2f1917","j":"#905942","k":"#130000","l":"#fae98f"},
      rows: ["ab...................c",".bd.................b.","..bb..............eed.","..ffceab......ccba.d..","..gh..d.aaaiaajff.ki..",".....fff..ff...lgjjdh.",".....fhf..lgl..jjihhh.","......f........ed..h..","..............eei.....","...........ka.jff.....",".........k.di..ff.....","b.....kkd..gg.........",".baceb.i...hg.........","..f...hgh.............",".gll...h..............","..g..................."] },
  };
  const decorSize = n => ({ w: DECOR[n].rows[0].length * HALF, h: DECOR[n].rows.length * HALF });
  // Draw a decor item with its bottom-left corner at logical (x, bottom).
  function decor(ctx, n, x, bottom) {
    const it = DECOR[n], map = Object.fromEntries(Object.entries(it.pal).map(([k, c]) => [k, "=" + c]));
    stamp(ctx, sprite("decor:" + n, it.rows, map), x, bottom - decorSize(n).h);
  }

  /* ---------- Inventory: categories, icons, props and room previews ----------
   * Categories group things the way a player looks for them; they are separate from the
   * slot an item is worn in (headphones sit in the hat slot but are filed under Face). */
  const CATEGORIES = [
    { id: 'hair', group: 'wear', name: 'Hair' },
    { id: 'hats', group: 'wear', name: 'Hats' },
    { id: 'face', group: 'wear', name: 'Face' },
    { id: 'tops', group: 'wear', name: 'Tops' },
    { id: 'bottoms', group: 'wear', name: 'Bottoms' },
    { id: 'shoes', group: 'wear', name: 'Shoes' },
    { id: 'skin', group: 'wear', name: 'Skin' },
    { id: 'rooms', group: 'room', name: 'Rooms' },
    { id: 'furniture', group: 'room', name: 'Furniture' },
    { id: 'decor', group: 'room', name: 'Decor' },
    { id: 'gear', group: 'room', name: 'Gear' },
  ];
  // Room objects: [name, category, label, x0, y0, w, h, draw]. Drawn in scene coordinates,
  // then cropped to the box (x0, y0, w, h).
  const PROPS = [
    ['desk', 'furniture', 'Desk', 10, 36, 60, 11, c => desk(c)],
    ['chair', 'furniture', 'Wooden chair', 0, 0, 13, 16, c => chair(c, 1, 1)],
    ['shelf', 'furniture', 'Book shelf', 0, 0, 20, 9, c => shelf(c, 1, 1, 18)],
    ['sidetable', 'furniture', 'Side table', 0, 0, 14, 12, c => sideTable(c, 1, 1)],
    ['rug', 'furniture', 'Round rug', 0, FLOOR - 1, 32, 7, c => rug(c, 16, 30, '#c0504d', '#e8a87c')],
    ['plant', 'decor', 'House plant', 0, 0, 11, 13, c => plant(c, 2, 1)],
    ['lamp', 'decor', 'Desk lamp', 0, DESK_TOP - 14, 10, 15, c => lamp(c, 2, false)],
    ['window', 'decor', 'Window', 0, 0, 20, 18, c => windowFrame(c, 2, 2, 16, 14, false)],
    ['clock', 'decor', 'Wall clock', 0, 0, 12, 12, c => wallClock(c, 1, 1, 0)],
    ['poster', 'decor', 'Poster', 0, 0, 14, 16, c => poster(c, 1, 1, false)],
    ['mug', 'gear', 'Mug', 0, DESK_TOP - 8, 8, 9, c => mug(c, 2, 0)],
    ['books', 'gear', 'Book stack', 0, DESK_TOP - 10, 11, 11, c => bookStack(c, 1)],
    ['monitor', 'gear', 'Monitor', 0, DESK_TOP - 15, 22, 16, c => { monitor(c, 2, DESK_TOP - 14, 18, 10); screen(c, 2, DESK_TOP - 14, 18, 10); }],
    ['guitar', 'gear', 'Guitar', 0, 0, 11, 9, c => guitar(c, 0, 1)],
    ['dumbbell', 'gear', 'Dumbbell', 0, 0, 8, 5, c => dumbbell(c, 1, 1)],
    ['cactus', 'decor', 'Cactus', 0, 0, 9, 12, c => decor(c, 'cactus', 0.5, 11.5)],
    ['globe', 'gear', 'Desk globe', 0, 0, 11, 14, c => decor(c, 'globe', 0.5, 13.5)],
    ['cushion', 'furniture', 'Floor cushion', 0, 0, 11, 8, c => decor(c, 'cushion', 0.5, 7.5)],
    ['photo', 'decor', 'Framed photo', 0, 0, 11, 11, c => decor(c, 'photo', 0.5, 10.5)],
    ['radio', 'gear', 'Radio', 0, 0, 11, 10, c => decor(c, 'radio', 0.5, 9.5)],
    ['fishbowl', 'decor', 'Fishbowl', 0, 0, 12, 12, c => decor(c, 'fishbowl', 0.5, 11.5)],
    ['records', 'gear', 'Vinyl records', 0, 0, 12, 10, c => decor(c, 'records', 0.5, 9.5)],
    ['teddy', 'decor', 'Teddy bear', 0, 0, 12, 13, c => decor(c, 'teddy', 0.5, 12.5)],
    ['lights', 'decor', 'Fairy lights', 0, 0, 12, 9, c => decor(c, 'lights', 0.5, 8.5)],
  ].map(([id, cat, name, x0, y0, w, h, draw]) => ({ id, cat, name, x0, y0, w, h, draw }));

  // Clear a canvas and fit a logical w x h box into it at a whole-number scale (even, so half
  // pixels stay sharp). Returns the 2D context, already transformed.
  function fitCanvas(canvas, w, h, pad = 1) {
    const c = canvas.getContext('2d');
    c.imageSmoothingEnabled = false;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, canvas.width, canvas.height);
    let k = Math.floor(Math.min(canvas.width / (w + 2 * pad), canvas.height / (h + 2 * pad)));
    // Below 2x (tiny thumbnails) use the exact fit; half pixels then blur a little, which is fine at that size.
    k = k >= SCALE ? k - (k % SCALE) : k >= GRID ? k - (k % GRID) : Math.min(canvas.width / (w + 2 * pad), canvas.height / (h + 2 * pad));
    c.setTransform(k, 0, 0, k, Math.round((canvas.width - w * k) / 2), Math.round((canvas.height - h * k) / 2));
    return c;
  }
  // An inventory icon: the item on its own (skins show Buddy's head).
  function renderItem(canvas, id) {
    const it = ITEM[id];
    if (!it) return;
    if (it.slot === 'skin') {
      const keep = outfit, c = fitCanvas(canvas, 17, 15);
      setOutfit({ skin: id }); blit(c, 'head', 1, 1); drawFace(c, 1, 1.5, FACES.smile); setOutfit(keep);
      return;
    }
    const spr = it.art ? propReady(it.art) : sprite('item:' + id, shapes(it.w, it.h, it.shapes), it.map);
    if (!spr) return;
    const w = spr.width * HALF, h = spr.height * HALF, arms = it.slot === 'shirt' ? 3 : 0;
    const c = fitCanvas(canvas, w + arms * 2, h);
    if (arms) {
      const sh = it.sleeve > 6 ? 5.5 : 3.5;
      box(c, 0, 0.5, 3.5, sh, it.color); box(c, w + 2.5, 0.5, 3.5, sh, it.color);
    }
    stamp(c, spr, arms, 0);
  }
  function renderProp(canvas, id) {
    const p = PROPS.find(q => q.id === id);
    if (!p) return;
    const c = fitCanvas(canvas, p.w, p.h);
    c.save(); c.translate(-p.x0, -p.y0); p.draw(c); c.restore();
  }
  // A room as the game shows it, with Buddy standing in it (opts: night, t, outfit, buddy).
  function renderScene(canvas, name, opts = {}) {
    const c = fitCanvas(canvas, W, H, 0), keep = outfit;
    SCENES[name](c, opts.t || 0, { night: !!opts.night });
    if (opts.buddy !== false) {
      setOutfit(opts.outfit || keep);
      drawCharacter(c, STAND_X, STAND_Y, { face: 'smile' });
      setOutfit(keep); headAt = null;
    }
  }
  /* A skill's card picture: Buddy doing that skill's animation (edits included) in the
   * animation's own room, at time t. An unknown pose falls back to the idle animation. */
  function renderPose(canvas, name, opts = {}) {
    const anim = ANIMS[resolve(name)], keepCeil = ceilCols, t = opts.t || 0;
    const c = fitCanvas(canvas, W, H, 0);
    SCENES[anim.scene](c, t, { night: !!opts.night, alert: false, speed: anim.speed || 0 });
    try { drawAnim(resolve(name), c, t, anim.face); }
    finally { headAt = null; ceilCols = keepCeil; }
  }

  const SCENES = {
    home(ctx, t, e) {
      room(ctx, e.night ? '#2e2a48' : '#f6e7cf', e.night ? '#3b3660' : '#ead5b4', e.night ? '#4a3b5c' : '#c99e72', e.night ? '#5d4a73' : '#b5875a');
      windowFrame(ctx, 5, 7, 16, 14, e.night);
      // curtains on both sides of the window, with folds
      for (const cx of [3, 20]) { fine(ctx, cx, 6, 3, 17, '#e57373'); for (let k = 0; k < 3; k++) fine(ctx, cx + HALF + k, 6, HALF, 17, k % 2 ? '#ef9a9a' : '#c62828'); }
      fine(ctx, 2, 5, 22, 1, '#6d4128'); fine(ctx, 2, 5, 22, HALF, '#8d5a36');               // curtain rod
      poster(ctx, 62, 8, e.alert);
      fine(ctx, 68, 21.5, 1, HALF, 'rgba(0,0,0,.2)'); fine(ctx, 67.5, 6, 1, 2, '#5d4037');      // poster nail + string
      // little shelf with a clock and books above the side table
      fine(ctx, 40, 9, 14, 1, '#8d5a36'); fine(ctx, 40, 9, 14, HALF, '#b07a4e'); fine(ctx, 41, 10, 12, HALF, 'rgba(0,0,0,.15)');
      [['#5c6bc0', 3.5], ['#26a69a', 4], ['#ffb300', 3]].forEach(([c, h], i) => { fine(ctx, 41 + i * 1.5, 9 - h, 1.5, h, c); fine(ctx, 41 + i * 1.5, 9 - h, HALF, h, 'rgba(255,255,255,.25)'); });
      box(ctx, 46.5, 4, 5.5, 5.5, '#455a64'); fine(ctx, 47.5, 5, 3.5, 3.5, '#fffde7');
      const a = t / 6000; fine(ctx, 49, 6.5, HALF, HALF, '#263238');
      fine(ctx, 49 + Math.round(Math.cos(a) * 2.5) / 2, 6.5 + Math.round(Math.sin(a) * 2.5) / 2, HALF, HALF, '#e53935');
      // rug, chair under the window, side table with a plant on the right
      rug(ctx, 40, 30, e.night ? '#5c3a6e' : '#c0504d', e.night ? '#7d5a8e' : '#e8a87c');
      chair(ctx, 9, 32, e.night ? '#5d4a73' : '#8d5a36', e.night ? '#4a3b5c' : '#6d4128');
      decor(ctx, 'teddy', 9.5, 39);                                            // teddy on the chair
      sideTable(ctx, 62, 36, e.night ? '#5d4a73' : '#8d5a36', e.night ? '#4a3b5c' : '#6d4128');
      plant(ctx, 65, 25);
    },
    bedroom(ctx, t) {
      room(ctx, '#2b2850', '#36326a', '#3f3354', '#55466e');
      windowFrame(ctx, 58, 6, 16, 14, true);
      curtains(ctx, [56, 73], 5, 17, '#5c6bc0');
      for (let i = 0; i < 6; i++) if (every(t + i * 700, 900) === 0) rect(ctx, 6 + i * 8, 4 + (i * 5) % 10, 1, 1, '#fffde7');
      decor(ctx, 'lights', 25, 9);                                             // fairy lights
      frame(ctx, 6, 8, 14, 11, '#6d4128', (x, y, w, h) => {                   // picture: moon over hills
        fine(ctx, x, y, w, h, '#283593'); fine(ctx, x, y, w, 3, '#1a237e');
        box(ctx, x + w - 5, y + 1, 3, 3, '#fff59d', { outline: false });
        for (let i = 0; i < w * 2; i++) { const hh = 2.5 + Math.abs(Math.sin(i / 4)) * 2; fine(ctx, x + i * HALF, y + h - hh, HALF, hh, i % 9 < 5 ? '#3949ab' : '#303f9f'); }
      });
      glow(ctx, 70, 29, 14, '255,224,130', 0.08);
      sideTable(ctx, 64, 36, '#5d4a73', '#4a3b5c');
      stamp(ctx, sprite('lamp-n', LAMP, { a: '#ffcc80', p: '#5d4a73', y: '=#fff59d' }), 66.5, 23);
      rug(ctx, 40, 28, '#3f4f8a', '#6a7bbf');
    },
    library(ctx, t, e) {
      room(ctx, e.night ? '#3e2c22' : '#e9d2b0', e.night ? '#4e3a2c' : '#d4b48a', '#8d5a36', '#6d4128');
      for (const x of [1.5, 57.5]) {                                          // two bookcases
        fine(ctx, x - 1, 32, 23, HALF, 'rgba(0,0,0,.18)');
        box(ctx, x, 3, 21, 29.5, '#6d4128', { glint: true });
        fine(ctx, x + 1, 4, 19, 27, '#3e2415');
        for (const y of [5, 13, 21]) shelf(ctx, x + 1.5, y, 18);
      }
      fine(ctx, 39.75, 0, HALF, 5, '#3e2723');                               // pendant lamp
      glow(ctx, 40, 9, 12, '255,214,120', e.night ? 0.1 : 0.05);
      stamp(ctx, sprite('pendant', PENDANT, { a: '#ffb300', y: '=#fff59d' }), 35, 4.5);
      rug(ctx, 40, 32, '#7b3f61', '#c98aa8');
      decor(ctx, 'globe', 21.5, FLOOR + 0.5);
    },
    office(ctx, t, e) {
      room(ctx, e.night ? '#263046' : '#dfe7ee', e.night ? '#2f3a55' : '#c7d3dd', '#78909c', '#607d8b');
      box(ctx, 2.5, 3.5, 27, 21, '#546e7a', { glint: true });                 // big window with the city
      const sky = e.night ? ['#0b1533', '#0d1b3e', '#13234d'] : ['#8fd0f7', '#a8dcf9', '#c3e8fb'];
      sky.forEach((c, i) => fine(ctx, 3.5, 4.5 + i * 6.5, 25, 6.5, c));
      [[5, 12, 5, '#78909c'], [11, 8, 4, '#90a4ae'], [16, 14, 5, '#78909c'], [22, 10, 5, '#8a9ba6']].forEach(([x, y, w, c]) => {
        const col = e.night ? '#1c2a4a' : c;
        box(ctx, x - HALF, y, w + 1, 24 - y, col, { outline: false });
        for (let wy = y + 1.5; wy < 23; wy += 2) for (let wx = x + 0.5; wx < x + w - 0.5; wx += 1.5)
          if ((Math.round(wx * 2) * 7 + Math.round(wy) * 3) % 5 !== 0) fine(ctx, wx, wy, 1, 1, e.night ? '#ffe082' : '#e3f2fd');
      });
      fine(ctx, 15.75, 4.5, 1, 19, '#546e7a'); fine(ctx, 3.5, 13.5, 25, 1, '#546e7a');       // mullions
      box(ctx, 1.5, 24, 29, 2, '#607d8b');                                     // sill
      decor(ctx, 'cactus', 21, 24.5);                                          // cactus on the sill
      box(ctx, 36, 5, 18, 12, '#b08968', { glint: true });                     // cork board with notes
      [[38, 7, '#fff176'], [43, 6.5, '#f48fb1'], [48, 7.5, '#81d4fa'], [39.5, 11.5, '#a5d6a7'], [45, 11, '#fff176']].forEach(([x, y, c]) => {
        fine(ctx, x + HALF, y + HALF, 4, 4, 'rgba(0,0,0,.2)'); fine(ctx, x, y, 4, 4, c); fine(ctx, x, y, 4, HALF, ramp(c).l);
        fine(ctx, x + 0.5, y + 1.5, 3, HALF, ramp(c).o); fine(ctx, x + 1.5, y - HALF, 1, 1, '#e53935');
      });
      wallClock(ctx, 64, 5, t * 1.5);
      plant(ctx, 70, 35);
    },
    studio(ctx, t, e) {
      room(ctx, e.night ? '#33304a' : '#fbf7f0', e.night ? '#3e3a58' : '#ece4d6', '#d7ccc8', '#bcaaa4');
      box(ctx, 19.5, -1, 41, 5, '#8d6e63');                                   // skylight
      fine(ctx, 21, 0, 38, 2.5, e.night ? '#1a237e' : '#90caf9'); fine(ctx, 21, 0, 38, HALF, e.night ? '#283593' : '#bbdefb');
      ctx.fillStyle = e.night ? 'rgba(160,170,255,.07)' : 'rgba(255,255,255,.2)';
      ctx.beginPath(); ctx.moveTo(21, 4); ctx.lineTo(59, 4); ctx.lineTo(64, FLOOR); ctx.lineTo(16, FLOOR); ctx.fill();
      frame(ctx, 2.5, 7.5, 13, 11, '#5d4037', (x, y, w, h) => {               // sunset painting
        fine(ctx, x, y, w, h, '#ffcc80'); fine(ctx, x, y + h - 3, w, 3, '#ef6c00');
        box(ctx, x + 3, y + 2, 4, 4, '#ef5350', { outline: false }); fine(ctx, x, y + h - 3, w, HALF, '#ffa726');
      });
      frame(ctx, 65.5, 5.5, 11, 14, '#5d4037', (x, y, w, h) => {              // sea painting
        fine(ctx, x, y, w, h, '#b2dfdb'); fine(ctx, x, y + h - 5, w, 5, '#26a69a'); fine(ctx, x, y + h - 5, w, HALF, '#80cbc4');
        box(ctx, x + 3, y + h - 7, 4, 3, '#fafafa', { outline: false });
      });
      box(ctx, 2.5, 30.5, 14, 1.5, '#8d6e63');                                // paint shelf with jars
      [['#ef5350', 3.5], ['#42a5f5', 7.5], ['#ffca28', 11.5]].forEach(([c, x]) => { box(ctx, x, 27, 3, 3.5, '#eceff1'); fine(ctx, x + HALF, 27.5, 2, 1, c); });
      for (const [x, y, c] of [[10, 50, '#ef5350'], [30, 52, '#42a5f5'], [60, 49, '#ffca28'], [70, 53, '#66bb6a']]) {
        fine(ctx, x, y, 2.5, 1, c); fine(ctx, x + HALF, y - HALF, 1.5, HALF, c); fine(ctx, x + 3, y + HALF, HALF, HALF, c);
      }
    },
    outdoor(ctx, t, e) {
      const n = e.night, sp = e.speed || 0;
      const sky = n ? ['#141a3d', '#1a2149', '#1f2756', '#262e63', '#2c3570', '#3a4486'] : ['#62b8ec', '#6ec0ef', '#7cc7f1', '#88cdf3', '#a5daf6', '#c4e8f8'];
      sky.forEach((c, i) => rect(ctx, X0, i * 6, VW, 6, c));
      if (n) {
        for (let i = 0; i < 14; i++) fine(ctx, (i * 23) % 94 + X0 + 1, (i * 11) % 26 + 1, every(t + i * 400, 700) ? 1 : HALF, every(t + i * 400, 700) ? 1 : HALF, '#fff');
        glow(ctx, 67, 8, 9, '255,249,196', 0.08);
        stamp(ctx, sprite('moon', MOON, { a: '#fff9c4', c: '_#fff9c4' }), 64, 5);
      } else {
        glow(ctx, 67, 8, 11, '255,241,118', 0.12);
        stamp(ctx, sprite('sun', SUN, { a: '#ffd54f' }), 63, 4);
      }
      for (let i = 0; i < 3; i++) {                                           // clouds
        const x = wrap(i * 31 - t * (0.002 + sp * 0.1), VW + 20) - 14 + X0;
        stamp(ctx, sprite('cloud' + n, CLOUD, { a: n ? '#3e4a7a' : '#ffffff' }, { glint: false }), x, 4 + i * 5);
      }
      for (let x = X0; x < X1; x++) {                                         // hills (slow parallax)
        const hx = x + t * sp * 0.2, hy = 30 + Math.round(Math.sin(hx / 9) * 3 + Math.sin(hx / 4.3));
        rect(ctx, x, hy, 1, 40 - hy, n ? '#26442e' : '#8bc581');
        fine(ctx, x, hy, 1, HALF, n ? '#335a3c' : '#a5d69b');
        if (Math.sin(hx / 9) > 0.6) fine(ctx, x, hy + 1.5, 1, 40 - hy, n ? '#22402a' : '#7eb874');
      }
      rect(ctx, X0, 38, VW, H - 38, n ? '#2e5a2a' : '#6abf4b');
      fine(ctx, X0, 38, VW, HALF, n ? '#3f7039' : '#86d466');
      for (let i = 0; i < 5; i++) {                                           // trees (fast parallax)
        const x = wrap(i * 24 - t * sp * 0.6, VW + 24) - 12 + X0;
        stamp(ctx, sprite('tree' + n, TREE, n ? { a: '#1b5e20', b: '#236b29', w: '#4e342e' } : { a: '#388e3c', b: '#4caf50', w: '#6d4c41' }), x - 1, 18);
      }
      for (let i = 0; i < 12; i++) {                                          // grass tufts
        const x = wrap(i * 9 - t * sp * 0.9, VW + 6) - 3 + X0;
        fine(ctx, x, 40, HALF, 1, n ? '#3f7039' : '#4e9a35'); fine(ctx, x + 1, 39.5, HALF, 1.5, n ? '#3f7039' : '#4e9a35'); fine(ctx, x + 2, 40, HALF, 1, n ? '#3f7039' : '#4e9a35');
      }
      rect(ctx, X0, 42, VW, 7, n ? '#6d5a48' : '#d9b88a');                     // path
      fine(ctx, X0, 42, VW, HALF, n ? '#806a55' : '#e8cda2'); fine(ctx, X0, 48.5, VW, HALF, n ? '#5a4a3a' : '#c4a06f');
      for (let i = 0; i < 7; i++) {
        const x = wrap(i * 15 - t * sp, VW + 10) - 5 + X0;
        box(ctx, x, 44.5 + (i % 2), 3.5, 2, n ? '#5a4a3a' : '#bfa074', { outline: false });
      }
    },
    gym(ctx, t, e) {
      bricks(ctx, X0, 0, VW, FLOOR, '#6f7d87', '#56626b');
      fine(ctx, 21, 28.5, 38, HALF, 'rgba(0,0,0,.2)');
      box(ctx, 21.5, 3.5, 37, 25, '#90a4ae', { glint: true });                 // mirror
      fine(ctx, 23, 5, 34, 22, '#bcd3de'); fine(ctx, 23, 5, 34, 1, '#d6e6ee');
      line(ctx, 26, 25, 34, 7, 'rgba(255,255,255,.55)'); line(ctx, 29, 25, 36, 9, 'rgba(255,255,255,.3)');
      box(ctx, 2.5, 25.5, 13, 21, '#37474f', { glint: true });                 // dumbbell rack
      for (let y = 30; y < 45; y += 5) { fine(ctx, 3, y, 12, 1, '#263238'); dumbbell(ctx, 3, y - 2.5); dumbbell(ctx, 9, y - 2.5); }
      box(ctx, 63.5, 7.5, 13, 7, '#ffeb3b', { glint: true });                  // sign
      fine(ctx, 65.5, 9.5, 9, 1, '#3b2a1a'); fine(ctx, 66.5, 11.5, 7, 1, '#3b2a1a');
      rect(ctx, X0, FLOOR, VW, H - FLOOR, '#263238');                          // rubber floor tiles
      for (let x = from(0, 10); x < X1; x += 10) fine(ctx, x, FLOOR, HALF, H - FLOOR, '#1c262b');
      for (let y = FLOOR + 4; y < H - 1; y += 4) fine(ctx, X0, y, VW, HALF, '#1c262b');
      fine(ctx, X0, FLOOR, VW, 1, '#37474f'); fade(ctx, X0, FLOOR + 1, VW, 3, 'rgba(0,0,0,A)', 0.2);
    },
    zen(ctx, t, e) {
      room(ctx, e.night ? '#2d3b35' : '#e3eadb', e.night ? '#36463f' : '#cfd9c4', '#c8b48e', '#b09a72');
      for (const x of [4, 62]) {                                              // shoji screens
        box(ctx, x - HALF, 5.5, 15, 23, '#8d6e63', { glint: true });
        fine(ctx, x + 1, 7, 12, 20, e.night ? '#4a5a50' : '#fffde7');
        fine(ctx, x + 6.75, 7, HALF, 20, '#a1887f');
        for (let y = 11.75; y < 27; y += 5) fine(ctx, x + 1, y, 12, HALF, '#a1887f');
        fine(ctx, x + 1, 7, 12, HALF, 'rgba(0,0,0,.12)');
      }
      fine(ctx, 35, 2.5, 10, 1, '#5d4037'); fine(ctx, 35, 2.5, 10, HALF, '#8d6e63');          // hanging scroll
      fine(ctx, 36, 3.5, 8, 11, e.night ? '#cfd8c4' : '#fffde7'); fine(ctx, 43.5, 3.5, HALF, 11, 'rgba(0,0,0,.08)');
      ring(ctx, 40, 8.5, 2.3, '#37474f');
      fine(ctx, 35, 14.5, 10, 1, '#5d4037');
      ctx.fillStyle = 'rgba(255,255,230,.15)'; ctx.fillRect(18, 0, 44, 46);
      plant(ctx, 26, 34); plant(ctx, 50, 34);
    },
    musicroom(ctx, t, e) {
      rect(ctx, X0, 0, VW, H, e.night ? '#26163a' : '#3b2754');
      for (let y = 2; y < 40; y += 6) for (let x = from(y % 12 ? 2 : 5, 7); x < X1; x += 7) foam(ctx, x, y, e.night ? '#3e2858' : '#4a3266');
      rect(ctx, X0, FLOOR, VW, H - FLOOR, '#5d4037');                         // wood floor
      for (let x = from(3, 9); x < X1; x += 9) fine(ctx, x, FLOOR + 1, HALF, H - FLOOR, '#4e342e');
      fine(ctx, X0, FLOOR, VW, 1, '#795548'); fade(ctx, X0, FLOOR + 1, VW, 3, 'rgba(0,0,0,A)', 0.2);
      const b = every(t, 250) ? '#ff4081' : '#40c4ff', rgb = every(t, 250) ? '255,64,129' : '64,196,255';
      glow(ctx, 11, 7, 10, rgb, 0.1);                                         // neon strip
      box(ctx, 3.5, 5.5, 15, 3, b); fine(ctx, 5, 6.75, 12, HALF, '#ffffff');
      box(ctx, 61.5, 31.5, 15, 15, '#2b2b33', { glint: true });                // amp
      fine(ctx, 63, 33, 12, 9, '#3d3d48');
      for (let y = 33.5; y < 42; y += 1) fine(ctx, 63, y, 12, HALF, '#34343e');
      ring(ctx, 69, 37.5, 3, '#9e9e9e'); ring(ctx, 69, 37.5, 1.5, '#616161');
      [64.5, 67, 69.5].forEach(x => fine(ctx, x, 43.5, 1, 1, '#ffb300')); fine(ctx, 73, 43.5, 1.5, 1, '#e53935');
      decor(ctx, 'radio', 64.5, 32); decor(ctx, 'records', 50, FLOOR + 0.5);
    },
    kitchen(ctx, t, e) {
      rect(ctx, X0, 0, VW, H, e.night ? '#3a4650' : '#f1f5f8');
      for (let y = 18; y < DESK_TOP; y += 4) for (let x = from(0, 4); x < X1; x += 4) rect(ctx, x + 3, y, 1, 4, e.night ? '#4a5864' : '#d3e0ea'), rect(ctx, x, y + 3, 4, 1, e.night ? '#4a5864' : '#d3e0ea');
      rect(ctx, X0, 2, VW, 14, '#8d6e63'); for (let x = from(1, 16); x < X1; x += 16) { rect(ctx, x, 3, 15, 12, '#a1887f'); rect(ctx, x + 12, 8, 1, 3, '#5d4037'); }
      // cabinet doors: lit top edge, dark bottom, knob highlight
      for (let x = from(1, 16); x < X1; x += 16) { fine(ctx, x, 3, 15, HALF, '#bcaaa4'); fine(ctx, x, 14.5, 15, HALF, '#6d4c41'); fine(ctx, x + 12, 8, HALF, 1, '#8d6e63'); }
      fine(ctx, X0, 16, VW, 1, 'rgba(0,0,0,.18)');                                           // shadow under the cabinets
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
      rect(ctx, X0, FLOOR, VW, H - FLOOR, '#90a4ae');
      for (let y = FLOOR; y < H - 1; y += 2) for (let x = from((y - FLOOR) % 4 ? 2 : 0, 4); x < X1; x += 4) fine(ctx, x, y, 2, Math.min(2, H - 1 - y), '#a7b6be');
      fine(ctx, X0, FLOOR, VW, HALF, 'rgba(0,0,0,.2)');
    },
    livingroom(ctx, t, e) {
      room(ctx, e.night ? '#3a2a3e' : '#f3e0e6', e.night ? '#4a364e' : '#e6c8d2', '#a1887f', '#8d6e63');
      for (let x = from(2, 6); x < X1; x += 6) fine(ctx, x, 0, 2, FLOOR - 16, e.night ? '#40304a' : '#efd3dc');
      frame(ctx, 29.5, 3.5, 21, 15, '#5d4037', (x, y, w, h) => {              // painting: hills and a lake
        fine(ctx, x, y, w, h, '#ffe0b2'); fine(ctx, x, y + h - 5, w, 5, '#81c784'); fine(ctx, x, y + h - 5, w, HALF, '#a5d6a7');
        box(ctx, x + 11, y + 2, 5, 8, '#4fc3f7', { outline: false }); box(ctx, x + 3, y + 5, 6, 4, '#66bb6a', { outline: false });
      });
      glow(ctx, 5, 18, 10, '255,204,128', e.night ? 0.12 : 0.05);              // floor lamp
      box(ctx, 4, 20, 2, 26, '#5d4037'); box(ctx, 2, 44.5, 6, 2, '#5d4037');
      stamp(ctx, sprite('shade', SHADE, { a: '#ffcc80', y: '=#fff59d' }), 1, 14);
      sideTable(ctx, 62, 36); decor(ctx, 'fishbowl', 62.5, 36.5); decor(ctx, 'cushion', 10, FLOOR + 1);
    },
  };

  /* =====================================================================
   * ANIMATIONS — one per skill, plus idle / lazy / sleep.
   * ===================================================================== */
  const ANIMS = {
    idle: { label: 'Idle', scene: 'home', face: 'smile', draw(ctx, t, face) {
      // Slow breathing: the head rises and falls, the arms follow a moment later.
      // Every 10 s he gives a little wave: the right arm lifts out, the forearm goes up and rocks.
      const p = t % 10000, waving = p > 7200 && p < 8800, breath = wave(t, 2600, 1);
      const armR = waving
        ? { x: STAND_X + 2 + 12, y: STAND_Y + 14 - 0.5 + breath, rot: 270, fore: 180, fdx: every(t, 200) * 0.5 - 0.25 }
        : { dy: wave(t, 2600, 1, -0.12) };
      drawCharacter(ctx, STAND_X, STAND_Y, { face, blink: blinkAt(t), headDy: breath + (waving ? -0.5 : 0),
        armL: { dy: wave(t, 2600, 1, -0.08) }, armR });
    } },

    lazy: { label: 'Being lazy', scene: 'livingroom', face: 'lazy', draw(ctx, t, face) { couchScene(ctx, t, face, false); } },

    sleep: { label: 'Sleeping', scene: 'bedroom', face: 'sleep', draw(ctx, t) {
      const bed = prop(ctx, 'bed', 29, FLOOR);                     // SpriteCook bed: headboard left, pillow at x 11-21
      if (!bed) {
        rect(ctx, 8, 26, 5, 20, '#6d4c41'); rect(ctx, 9, 27, 3, 18, '#8d6e63');
        rect(ctx, 67, 33, 5, 13, '#6d4c41'); rect(ctx, 68, 34, 3, 11, '#8d6e63');
        rect(ctx, 13, 36, 54, 6, '#eceff1'); rect(ctx, 13, 42, 54, 2, '#8d6e63');
        rect(ctx, 14, 44, 2, 2, '#5d4037'); rect(ctx, 64, 44, 2, 2, '#5d4037');
        rect(ctx, 13, 31, 11, 6, '#ffffff'); rect(ctx, 13, 36, 11, 1, '#cfd8dc');
      }
      // character lying down: draw upright on an offscreen canvas, rotate -90°
      const off = sleepCanvas || (sleepCanvas = Object.assign(document.createElement('canvas'), { width: 20 * SCALE, height: 28 * SCALE }));
      const o = off.getContext('2d');
      o.setTransform(SCALE, 0, 0, SCALE, 0, 0);
      o.clearRect(0, 0, 20, 28);
      drawCharacter(o, 2, 0, { face: 'sleep', blink: false });
      const lc = layerFor(ctx, 'buddy (lying down)');
      lc.save(); lc.translate(13, 44); lc.rotate(-Math.PI / 2); lc.drawImage(off, 0, 0, 20, 28); lc.restore();
      const br = wave(t, 1800, 1);                                 // the blanket rises and falls
      if (bed) {                                                   // in the bed's own blue, over him up to the footboard
        const bl = '#4f80b2', d = ramp(bl).d;
        box(ctx, 21, 31 + br, 27, 11 - br, bl);
        for (let x = 26; x < 46; x += 6) fine(ctx, x, 34 + br, HALF, 7 - br, d);
      } else {
        rect(ctx, 27, 28 + br, 40, 14 - br, '#42a5f5'); rect(ctx, 27, 28 + br, 40, 2, '#90caf9');
        for (let x = 31; x < 67; x += 8) rect(ctx, x, 32 + br, 1, 9 - br, '#1e88e5');
      }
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
      if (!prop(ctx, 'armchair', 40, FLOOR)) {                                              // armchair
        rect(ctx, 24, 24, 32, 22, '#2e7d32'); rect(ctx, 25, 25, 30, 20, '#388e3c');
        rect(ctx, 20, 34, 6, 12, '#1b5e20'); rect(ctx, 54, 34, 6, 12, '#1b5e20');
      }
      const oy = STAND_Y + 3, flip = (t % 3600) > 3300;
      drawCharacter(ctx, STAND_X, oy, {
        face, blink: blinkAt(t), headDy: wave(t, 3600, 1),
        legL: { grid: 'legSquat', dy: -1, dx: -1 }, legR: { grid: 'legSquat', dy: -1 },
        // Elbows bent: both forearms hold the book's sides; the right hand lifts to turn the page.
        armL: { rot: 0, fore: 270, fdy: 2 }, armR: { rot: 0, fore: 90, fdy: flip ? 0.5 : 2 },
        mid: (c, i) => {
          rect(c, i.tx, i.ty + 2 + (flip ? 1 : 0), 12, 7, '#1565c0'); rect(c, i.tx + 1, i.ty + 3 + (flip ? 1 : 0), 10, 5, '#1976d2');
          rect(c, i.tx + 3, i.ty + 4 + (flip ? 1 : 0), 6, 1, '#ffd54f');
          if (flip) rect(c, i.tx + 2, i.ty + 1, 8, 1, '#ffffff');
        },
      });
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
      // easel: the SpriteCook one (its blank canvas spans x 43-63.5, y 2-28), painted in
      // cells of 1.5; or the drawn one with 1-pixel cells
      const art = prop(ctx, 'easel', 53.75, FLOOR), cs = art ? 1.5 : 1, cx = art ? 43 : 47, cy = art ? 7 : 14;
      if (!art) {
        line(ctx, 49, 26, 44, FLOOR, '#8d6e63'); line(ctx, 58, 26, 63, FLOOR, '#8d6e63'); line(ctx, 54, 26, 54, FLOOR, '#6d4c41');
        rect(ctx, cx - 1, cy - 1, PAINT_W + 2, PAINT_H + 2, '#6d4c41'); rect(ctx, cx, cy, PAINT_W, PAINT_H, '#ffffff');
        rect(ctx, cx - 2, cy + PAINT_H + 1, PAINT_W + 4, 1, '#5d4037');
      }
      const total = PAINT_W * PAINT_H, n = Math.floor(t / 35) % (total + 50);
      const shown = Math.min(n, total);
      for (let k = 0; k < shown; k++) { const x = k % PAINT_W, y = Math.floor(k / PAINT_W); fine(ctx, cx + x * cs, cy + y * cs, cs, cs, paintColor(x, y)); }
      const k = Math.min(n, total - 1), tipX = cx + (k % PAINT_W) * cs, tipY = cy + Math.floor(k / PAINT_W) * cs;
      const armY = Math.max(ty - 3, Math.min(ty + 3, tipY - 2));
      drawCharacter(ctx, ox, oy, { face, blink: blinkAt(t), armR: { x: tx + 12, y: armY, rot: 270 } });
      line(ctx, tx + 19, armY + 1, tipX - 1, tipY, '#8d6e63');
      rect(ctx, tipX - 1, tipY, 1, 1, n < total ? paintColor(k % PAINT_W, Math.floor(k / PAINT_W)) : '#8d6e63');
      // palette in the other hand
      rect(ctx, tx - 6, ty + 7, 6, 3, '#d7a86e'); rect(ctx, tx - 5, ty + 7, 1, 1, '#e53935'); rect(ctx, tx - 3, ty + 8, 1, 1, '#1e88e5'); rect(ctx, tx - 2, ty + 7, 1, 1, '#fdd835');
    } },

    running: { label: 'Running', scene: 'outdoor', speed: 0.05, face: 'smile', draw(ctx, t, face) {
      // One stride every 440 ms: legs and arms swing on a smooth cycle, the body rises on each step.
      const f = every(t, 110, 4), c = Math.cos(t / 440 * Math.PI * 2);
      drawCharacter(ctx, STAND_X, STAND_Y - snap(Math.abs(c)), {
        face, blink: blinkAt(t), legL: { dy: snap(-1 - c) }, legR: { dy: snap(-1 + c) }, armL: { dy: snap(c) }, armR: { dy: snap(-c) },
      });
      if (f === 0 || f === 2) { rect(ctx, STAND_X - 2 + (f ? 2 : 0), FLOOR - 2, 2, 1, '#e8d5b5'); rect(ctx, STAND_X - 4, FLOOR - 3, 1, 1, '#e8d5b5'); }
      for (let k = 0; k < 3; k++) rect(ctx, wrap(k * 29 - Math.floor(t / 12), 90) - 8, 24 + k * 6, 5, 1, 'rgba(255,255,255,.6)');
    } },

    walking: { label: 'Walking', scene: 'outdoor', speed: 0.015, face: 'smile', draw(ctx, t, face) {
      // One stride every 1120 ms: each foot lifts in turn, arms swing opposite.
      // The head trails the body's bounce by a moment, so the step has some weight.
      const c = Math.cos(t / 1120 * Math.PI * 2), late = Math.cos((t - 140) / 1120 * Math.PI * 2);
      drawCharacter(ctx, STAND_X, STAND_Y - snap(Math.abs(c)), {
        face, blink: blinkAt(t), headDy: snap(Math.abs(c) - Math.abs(late)),
        legL: { dy: snap(-Math.max(0, c)) }, legR: { dy: snap(-Math.max(0, -c)) },
        armL: { dy: snap(c) }, armR: { dy: snap(-c) },
      });
      const bx = wrap(90 - t / 40, 110) - 15, by = 12 + Math.round(Math.sin(t / 300) * 2), wing = every(t, 200);
      rect(ctx, bx, by, 1, 1, '#37474f'); rect(ctx, bx - 1, by - wing, 1, 1, '#37474f'); rect(ctx, bx + 1, by - wing, 1, 1, '#37474f');
    } },

    workout: { label: 'Working out', scene: 'gym', face: 'effort', draw(ctx, t, face) {
      // Alternates a lateral raise and a squat; within each half the move eases in and out.
      const up = every(t, 500) === 0, k = arc((t % 500) / 500);
      const oy = STAND_Y + (up ? 0 : snap(1 + k)), tx = STAND_X + 2, ty = oy + 14, lift = snap(k * 1.5);
      rect(ctx, 18, FLOOR, 44, 1, '#4db6ac');
      if (t % 6000 > 5000) {      // dumbbells down, a proud double-biceps flex
        const pump = every(t, 250) * 0.5;
        drawCharacter(ctx, STAND_X, STAND_Y, { face: 'smile', blink: blinkAt(t), headDy: pump,
          armL: { x: STAND_X + 2 - 8, y: STAND_Y + 14 - 0.5 + pump, rot: 90, fore: 180 },
          armR: { x: STAND_X + 2 + 12, y: STAND_Y + 14 - 0.5 + pump, rot: 270, fore: 180 } });
        dumbbell(ctx, STAND_X - 6, FLOOR - 3); dumbbell(ctx, STAND_X + 18, FLOOR - 3);
      } else if (up) {
        drawCharacter(ctx, STAND_X, oy, { face, armL: { x: tx - 8, y: ty + 1 - lift, rot: 90 }, armR: { x: tx + 12, y: ty + 1 - lift, rot: 270 } });
        dumbbell(ctx, tx - 10, ty - lift, true); dumbbell(ctx, tx + 19, ty - lift, true);
        if (every(t, 250)) rect(ctx, STAND_X + 17, oy + 1, 1, 2, PAL.T);
      } else {
        drawCharacter(ctx, STAND_X, oy, { face, blink: blinkAt(t), legL: { grid: 'legSquat', dx: -1 }, legR: { grid: 'legSquat' } });
        dumbbell(ctx, tx - 4, ty + 8); dumbbell(ctx, tx + 10, ty + 8);
      }
    } },

    yoga: { label: 'Yoga', scene: 'zen', face: 'calm', draw(ctx, t, face) {
      rect(ctx, 20, FLOOR, 40, 1, '#9575cd'); rect(ctx, 20, FLOOR - 1, 40, 1, '#b39ddb');
      const tx = STAND_X + 2, ty = STAND_Y + 14, phase = every(t, 2200), k = (t % 2200) / 2200;
      // Slow breath while holding the pose; the knee rises over the first moments of the tree pose.
      const br = wave(t, 2200, 1), knee = snap(4 * Math.min(1, k / 0.15));
      if (phase === 0) {          // arms up, palms together
        drawCharacter(ctx, STAND_X, STAND_Y, { face, headDy: br * 0.5, armL: { x: tx - 4, y: ty - 7 - br, rot: 180 }, armR: { x: tx + 12, y: ty - 7 - br, rot: 180 } });
        rect(ctx, tx + 4, STAND_Y - 3 - br, 4, 2, PAL.S); rect(ctx, tx + 4, STAND_Y - 4 - br, 4, 1, PAL.O);
      } else {                    // tree pose: one knee up, arms out
        drawCharacter(ctx, STAND_X, STAND_Y, { face, headDy: br * 0.5, legR: { dy: -knee, dx: 1 }, armL: { x: tx - 8, y: ty + 1 - br, rot: 90 }, armR: { x: tx + 12, y: ty + 1 - br, rot: 270 } });
      }
      const ph = (t % 4400) / 4400;
      ring(ctx, STAND_X + 8, STAND_Y + 6, 14 + Math.sin(ph * Math.PI * 2) * 2, 'rgba(149,117,205,.25)');
    } },

    meditation: { label: 'Meditating', scene: 'zen', face: 'calm', draw(ctx, t, face) {
      const float = snap(Math.sin(t / 700) * 1.5) - 1, oy = STAND_Y + 6 + float;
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
        face, blink: blinkAt(t), headDy: wave(t, 720, 1),              // nods along to the beat
        armL: { x: tx - 8, y: ty, rot: 90 },                          // reaches along the neck
        armR: { rot: 0, fore: 90, fdy: strum * 0.5 },                 // forearm across the body, strumming
        mid: (c, i) => {
          line(c, i.tx + 4, i.ty + 4, i.tx - 10, i.ty - 2, '#6d4c41'); line(c, i.tx + 4, i.ty + 5, i.tx - 10, i.ty - 1, '#8d6e63');
          rect(c, i.tx - 13, i.ty - 4, 4, 3, '#4e342e');
          guitar(c, i.tx + 3, i.ty + 2);
        },
      });
      for (let i = 0; i < 3; i++) {
        const p = ((t / 1800) + i / 3) % 1;
        blit(ctx, 'note', STAND_X + 18 + i * 3 + Math.sin(p * 6) * 2, STAND_Y + 14 - p * 20, { color: ['#ff4081', '#40c4ff', '#ffd740'][i] });
      }
    } },

    chores: { label: 'Doing chores', scene: 'home', face: 'smile', draw(ctx, t, face) {
      const s = Math.sin(t / 220), sw = Math.round(s * 4), tx = STAND_X + 2, ty = STAND_Y + 14;
      // The arm on the broom and the head follow the sweep a little.
      drawCharacter(ctx, STAND_X, STAND_Y, { face, blink: blinkAt(t), headDx: snap(s * 0.5), armL: { dy: 1 }, armR: { dx: 1 + snap(s * 0.5) } });
      line(ctx, tx + 12, ty - 2, tx + 17 + sw, FLOOR - 5, '#6d4c41'); line(ctx, tx + 13, ty - 2, tx + 18 + sw, FLOOR - 5, '#8d6e63');
      rect(ctx, tx + 13 + sw, FLOOR - 5, 9, 5, '#e0b050'); rect(ctx, tx + 13 + sw, FLOOR - 5, 9, 1, '#c62828');
      for (let x = 0; x < 9; x += 2) rect(ctx, tx + 13 + sw + x, FLOOR - 3, 1, 3, '#c49432');
      for (let i = 0; i < 4; i++) rect(ctx, tx + 22 + sw + i * 2, FLOOR - 1 - ((t / 90 + i) % 3), 1, 1, 'rgba(120,100,80,.6)');
      rect(ctx, 8, FLOOR - 7, 8, 7, '#42a5f5'); rect(ctx, 8, FLOOR - 7, 8, 1, '#1e88e5'); rect(ctx, 9, FLOOR - 6, 6, 1, '#bbdefb'); // bucket
    } },

    cooking: { label: 'Cooking', scene: 'kitchen', face: 'smile', draw(ctx, t, face) {
      const tx = STAND_X + 2, ty = STAND_Y + 14, p = (t % 1500) / 1500;
      const flick = snap(arc((p - 0.5) / 0.2) * 1.5);                    // the arm flicks the pan up to flip
      // SpriteCook stove: its right burner (top y 33.5) sits under the pan at x 59; pan and hand rise to match.
      const stove = propReady('stove'), DT = stove ? 35.5 : DESK_TOP, lift = stove ? 2.5 : 0;
      drawCharacter(ctx, STAND_X, STAND_Y, {
        face, blink: blinkAt(t), headDy: snap(arc((p - 0.6) / 0.35) * 0.5), armR: { x: tx + 12, y: ty + 2 - lift - flick, rot: 270 },
        hat: (c, i) => {
          rect(c, i.hx + 2, i.hy - 8, 12, 5, '#ffffff'); rect(c, i.hx + 4, i.hy - 9, 8, 1, '#ffffff');   // puff
          rect(c, i.hx + 4, i.hy - 3, 9, 4, '#ffffff'); rect(c, i.hx + 4, i.hy, 9, 1, '#cfd8dc');        // band
          rect(c, i.hx + 6, i.hy - 7, 1, 3, '#eceff1'); rect(c, i.hx + 9, i.hy - 7, 1, 3, '#eceff1');
        },
      });
      // counter + stove
      if (stove) prop(ctx, 'stove', 51.5, FLOOR);
      else {
        rect(ctx, 0, DESK_TOP, W, 3, '#b0bec5'); rect(ctx, 0, DESK_TOP + 3, W, FLOOR - DT - 3, '#eceff1');
        for (let x = 2; x < W; x += 13) { rect(ctx, x, DESK_TOP + 4, 12, 7, '#ffffff'); rect(ctx, x + 5, DESK_TOP + 6, 2, 1, '#90a4ae'); }
        rect(ctx, 52, DT - 1, 14, 1, '#212121');
      }
      if (every(t, 150)) rect(ctx, 56, DT - 2, 6, 1, '#ff7043'); else rect(ctx, 55, DT - 2, 8, 1, '#ffab40');
      // pan + flipping pancake
      rect(ctx, tx + 18, DT - 4, 3, 1, '#37474f');
      rect(ctx, 54, DT - 5, 10, 2, '#263238'); rect(ctx, 53, DT - 6, 1, 1, '#263238'); rect(ctx, 64, DT - 6, 1, 1, '#263238');
      if (p < 0.55) rect(ctx, 56, DT - 6, 6, 1, '#ffcc80');
      else { const k = (p - 0.55) / 0.45, y = DT - 6 - Math.round(Math.sin(k * Math.PI) * 12), edge = k > 0.35 && k < 0.65;
        rect(ctx, edge ? 58 : 56, y, edge ? 2 : 6, edge ? 2 : 1, '#ffb74d'); }
      for (let i = 0; i < 2; i++) { const q = ((t / 1100) + i / 2) % 1; rect(ctx, 57 + i * 3 + Math.round(Math.sin(q * 7)), DT - 9 - q * 10, 1, 1, `rgba(255,255,255,${(0.8 * (1 - q)).toFixed(2)})`); }
    } },

    leisure: { label: 'Chilling', scene: 'livingroom', face: 'lazy', draw(ctx, t, face) { couchScene(ctx, t, face, true); } },
  };
  let sleepCanvas = null;

  function couchScene(ctx, t, face, tv) {
    if (!prop(ctx, 'couch', 40, FLOOR)) {
      rect(ctx, 18, 26, 44, 15, '#5e35b1'); rect(ctx, 19, 27, 42, 13, '#7e57c2');
      rect(ctx, 14, 34, 8, 11, '#5e35b1'); rect(ctx, 58, 34, 8, 11, '#5e35b1');
      rect(ctx, 15, 35, 6, 9, '#9575cd'); rect(ctx, 59, 35, 6, 9, '#9575cd');
      rect(ctx, 20, 40, 40, 4, '#9575cd'); rect(ctx, 20, 44, 40, 1, '#4527a0');
      rect(ctx, 18, 45, 2, 1, '#3e2723'); rect(ctx, 60, 45, 2, 1, '#3e2723');
    }
    const droop = 2 + wave(t, 3200, 1), oy = STAND_Y + 4;                  // head slowly nods off and back
    const { tx, ty } = drawCharacter(ctx, STAND_X, oy, {
      face, headDy: droop, legL: { grid: 'legSquat', dy: -2, dx: -1 }, legR: { grid: 'legSquat', dy: -2 }, armL: { dy: 1 },
      armR: { rot: 0, fore: 90, fdy: 1 },
    });
    rect(ctx, tx + 8, ty + 2, 3, 4, '#263238');                         // phone, held at the chest
    rect(ctx, tx + 9, ty + 3, 1, 2, every(t, 400) ? '#80deea' : '#4dd0e1');
    if (tv) {
      // The TV's light flickers over him as a soft glow, not a hard-edged box.
      const tvc = ['100,181,246', '239,83,80', '255,241,118', '129,199,132'][every(t, 700, 4)];
      glow(ctx, STAND_X + 8, oy + 10, 22, tvc, 0.07);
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
      if (p.g) { p.vy += p.g; p.vx *= 0.96; if (p.y > FLOOR - 1 && p.vy > 0) { p.y = FLOOR - 1; p.vy *= -0.2; p.vx *= 0.5; } }   // dust falls and settles
      if (p.sway) p.vx += Math.sin(p.life / 6 + p.sway) * 0.03;                     // paper and foam flutter
      p.x += p.vx; p.y += p.vy; p.life--;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      const w = p.w || p.s || 1, h = p.h || p.s || 1, spin = p.spin && (p.life >> 2) % 2;   // spinning bits swap width and height
      if (p.fade) ctx.globalAlpha = Math.min(1, p.life / p.fade);
      rect(ctx, p.x, p.y, spin ? h : w, spin ? w : h, p.c2 && (p.life >> 1) % 3 === 0 ? p.c2 : p.c);
      ctx.globalAlpha = 1;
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
    CAM_M: 10,                  // the camera starts following once he is 10 m above the room
    CAM_EASE: 0.16,             // camera smoothing (0..1, higher = snappier)
    CAM_AT: 0.4,                // where he sits on screen while followed (0 = top, 1 = bottom)
    DUST_MIN: 1.2,              // landing speed that starts kicking up dust
  };
  const listeners = [];
  const emit = (type, v) => listeners.forEach(fn => { try { fn(type, v); } catch (e) { /* ignore */ } });

  let rag = null;              // active ragdoll state, or null
  const partCanvas = {};
  function partImage(name, flip, face) {
    const key = name + flip + (face || '');
    let c = partCanvas[key];
    const g = transformed(name.split(':')[0], 0, flip);   // size of the plain part ('leg:shoe' only exists as a fine grid)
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

  // Where Buddy stands in the animation on screen: the middle, unless it has its own place (standX).
  const standX = () => (ANIMS[showing] && ANIMS[showing].standX) ?? STAND_X;
  function standingPoints() {
    const ox = standX(), oy = STAND_Y;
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
      breakCeiling(P.pelvis.x, Math.hypot(P.pelvis.x - P.pelvis.px, P.pelvis.y - P.pelvis.py));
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
        if (p.x < X0 + p.r) { p.x = X0 + p.r; p.px = p.x + vx * RAG.BOUNCE; impact = Math.max(impact, Math.abs(vx)); }
        if (p.x > X1 - p.r) { p.x = X1 - p.r; p.px = p.x + vx * RAG.BOUNCE; impact = Math.max(impact, Math.abs(vx)); }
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
    limb([P.pelvis.x + px * 3, P.pelvis.y + py * 3], P.footL, partImage(shod('leg'), false), 4);
    limb([P.pelvis.x - px * 3, P.pelvis.y - py * 3], P.footR, partImage(shod('leg'), false), 4);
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
      return [(e.clientX - r.left) * VW / r.width - SIDE, (e.clientY - r.top) * (H + TOP + BOT) / r.height - TOP + Math.round(camY)];
    };
    let last = null;
    canvas.addEventListener('pointerdown', e => {
      const [x, y] = toLogical(e);
      if (!rag) {
        if (x < standX() - 8 || x > standX() + 24 || y < STAND_Y - 8 || y > FLOOR + 2) return;   // only when clicking on Buddy
        if (ANIMS[showing] && ANIMS[showing].noGrab) return;                                       // e.g. out on a wave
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
          : x > standX() - 8 && x < standX() + 24 && y > STAND_Y - 8 && y < FLOOR + 2;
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
  /* Full-size scene pictures. The room and Buddy are drawn at 192 px wide (cvs, off screen);
   * the page canvas (view) is D times that, close to the screen's real pixels, so a scene
   * picture from js/hd-scenes.js is drawn at its own resolution between the sky and the room,
   * not shrunk to the room's grid. backdrop(c, img) is how a scene hands its picture over. */
  let view = null, vctx = null, D = 1, skyC = null, sctx = null, hdPic = null;
  // hdTall: an optional 9:16 version of the scene picture for tall (phone) screens, drawn as one
  // scene from floor to ceiling. When the band above the room is at least TALL_MIN rows it
  // replaces the wide picture and the band: it is scaled (never narrower than the room; wider
  // crops its sides) so its top meets the top of the screen and its feet row meets the room's
  // floor line. tallInfo: { feet: that row as a fraction of its height, ceil: { dark, trim }
  // colours of its ceiling, for the hole Buddy can break in it }.
  let hdTall = null, tallInfo = null, craters = [];
  const TALL_MIN = 30;
  // slide: { off, pano, feet } for scenes Buddy moves through (road, slope, trail...). Their picture is a
  // seamless panorama (its left edge continues its right edge): it is scaled so its feet row (fraction of
  // its height) meets the floor and the top of the screen is covered, then the whole of it slides off room
  // pixels to the left and repeats end to end.
  let hdSlide = null;
  const backdrop = (c, img, tall, info, slide) => { if (c !== rctx) return false; hdPic = cleanEdges(img); hdTall = tall ? cleanEdges(tall) : null; tallInfo = info || null; hdSlide = slide || null; return true; };
  // Some pictures were cropped with a dark line left on an edge (office: a black right column). Those
  // lines (up to 3 px) are painted over with the clean pixels beside them, so they never show or spread.
  const cleaned = new WeakMap();
  function cleanEdges(p) {
    if (cleaned.has(p)) return cleaned.get(p);
    const w = p.width, h = p.height, c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(p, 0, 0);
    const mean = (x, y, sw, sh) => { const d = g.getImageData(x, y, sw, sh).data; let n = 0; for (let i = 0; i < d.length; i += 4) n += d[i] + d[i + 1] + d[i + 2]; return n / d.length; };
    const lines = at => {                                    // how many lines from this edge are border
      const m = [0, 1, 2, 3, 4, 5].map(at);
      let n = 0; while (n < 3 && m[n] < 0.65 * Math.max(...m.slice(n, n + 3))) n++;
      return n;
    };
    const l = lines(i => mean(i, 0, 1, h)), r = lines(i => mean(w - 1 - i, 0, 1, h)), b = lines(i => mean(0, h - 1 - i, w, 1));
    for (let i = 0; i < l; i++) g.drawImage(c, 2 * l - 1 - i, 0, 1, h, i, 0, 1, h);
    for (let i = 0; i < r; i++) g.drawImage(c, w - 2 * r + i, 0, 1, h, w - 1 - i, 0, 1, h);
    for (let i = 0; i < b; i++) g.drawImage(c, 0, h - 2 * b + i, w, 1, 0, h - 1 - i, w, 1);
    const out = l || r || b ? c : p;
    cleaned.set(p, out);
    return out;
  }
  // Picture p at x, y, w, h (whole page pixels), carried on to x0..x1 and down to y1 by its own mirror
  // image: the sides reflect the picture, the bottom reflects its floor (from row ff, a fraction of its
  // height) back and forth. Stretching the edge pixels instead smears them into streaks.
  function drawExtended(g, p, x, y, w, h, x0, x1, y1, ff) {
    const pw = p.width, ph = p.height, f0 = Math.min(ph - 1, Math.round(ph * ff)), bh = Math.max(1, Math.round((ph - f0) * h / ph));
    const col = (i, sy, sh, dy, dh, up) => {                  // copy i across: odd copies are mirrored
      g.save(); g.translate(i % 2 ? x + (i + 1) * w : x + i * w, up ? dy + dh : dy); g.scale(i % 2 ? -1 : 1, up ? -1 : 1);
      g.drawImage(p, 0, sy, pw, sh, 0, 0, w, dh); g.restore();
    };
    g.save(); g.beginPath(); g.rect(x0, y, x1 - x0, Math.max(h, y1 - y)); g.clip();
    for (let i = Math.floor((x0 - x) / w); x + i * w < x1; i++) {
      col(i, 0, ph, y, h, false);
      for (let j = 0, dy = y + h; dy < y1; j++, dy += bh) col(i, f0, ph - f0, dy, bh, j % 2 === 0);
    }
    g.restore();
  }
  // A panorama p, w x h page pixels per copy with its top at y, slid left by off, repeated to cover
  // the strip from x0, cw wide.
  function drawPano(g, p, x0, cw, y, w, h, off) {
    const o = ((off % w) + w) % w;
    g.save(); g.beginPath(); g.rect(x0, y, cw, h); g.clip();
    for (let x = x0 - o; x < x0 + cw; x += w) g.drawImage(p, Math.floor(x), y, Math.ceil(w) + 1, h);
    g.restore();
  }
  // Below a panorama that ends above y1: its ground (from row ff) reflected back and forth, sliding along with it.
  function drawPanoFloor(g, p, x0, cw, y, w, h, off, ff, y1) {
    const f0 = Math.round(y + h * ff), end = Math.round(y + h), bh = Math.max(1, end - f0);
    for (let j = 0, dy = end; dy < y1; j++, dy += bh) {
      g.save(); g.beginPath(); g.rect(x0, dy, cw, Math.min(bh, y1 - dy)); g.clip();
      if (j % 2) g.translate(0, dy - f0); else { g.translate(0, dy + end); g.scale(1, -1); }
      drawPano(g, p, x0, cw, y, w, h, off); g.restore();
    }
  }
  const tallOn = () => !!(hdTall && tallInfo && TOP >= TALL_MIN);
  function tallRect() {                                      // where it goes, in logical rows from the top of the screen
    // Its ceiling always meets the top of the screen (where Buddy breaks through), so on a
    // shorter band it is scaled down; the frame then stretches its edge columns over the sides.
    const ph = VW * hdTall.height / hdTall.width, feet = tallInfo.feet * ph, s = (TOP + FLOOR) / feet;
    // cover (outdoor scenes): never narrower than the room; its top (sky) goes off screen instead.
    if (tallInfo.cover && s < 1) return { x: 0, y: TOP + FLOOR - feet, w: VW, h: ph };
    return { x: (VW - VW * s) / 2, y: 0, w: VW * s, h: ph * s };
  }
  // A spot in the tall picture (fx, fy = fractions of its width and height) in room coordinates,
  // so a scene's moving parts (an oven's fire) can sit on it; null when no tall picture is showing.
  const tallAt = (fx, fy) => {
    if (!tallOn()) return null;
    const r = tallRect();
    return { x: X0 + r.x + fx * r.w, y: r.y - TOP + fy * r.h, s: r.w / VW };
  };
  // How to continue each scene upward: [source row, pattern height]. Default: stretch row 0.
  // A function draws the extra rows itself (patterned walls with objects near the top).
  const SCENE_UP = {
    studio: [31, 1],
    gym(c) {
      rect(c, X0, -TOP, VW, TOP, '#5f6b73');
      for (let y = -4; y >= -TOP - 4; y -= 4) for (let x = from((y / 4) % 2 ? 0 : 5, 10); x < X1; x += 10) rect(c, x, y, 9, 3, '#68757e');
    },
    musicroom(c, night) {
      rect(c, X0, -TOP, VW, TOP, night ? '#26163a' : '#3b2754');
      for (let y = -4; y >= -TOP - 6; y -= 6) for (let x = from(2, 7); x < X1; x += 7) { rect(c, x, y, 5, 5, '#4a3266'); rect(c, x + 1, y + 1, 3, 3, '#563c75'); }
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
    const cw = view.clientWidth, ch = view.clientHeight;
    const diaryH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--diary-h')) || 230;  // 230 = CSS fallback
    const bot = cw && diaryH > DIARY_PEEK ? Math.round((diaryH - DIARY_PEEK) * VW / cw) : 0;
    const top = cw && ch ? Math.max(0, Math.round(VW * ch / cw) - H - bot) : 0;
    const d = Math.max(1, Math.min(8, Math.ceil(cw * (window.devicePixelRatio || 1) / (VW * SCALE))));
    if (top === TOP && bot === BOT && d === D && rcvs) return;
    TOP = top; BOT = bot; D = d;
    cvs.height = (H + TOP + BOT) * SCALE;                    // resets the context state
    ctx.imageSmoothingEnabled = false;
    view.width = cvs.width * D; view.height = cvs.height * D;
    vctx.imageSmoothingEnabled = false;
    skyC = skyC || document.createElement('canvas');
    skyC.width = cvs.width; skyC.height = cvs.height;
    sctx = skyC.getContext('2d');
    rcvs = rcvs || document.createElement('canvas');
    rcvs.width = VW * SCALE; rcvs.height = (H + TOP + BOT) * SCALE;
    rctx = rcvs.getContext('2d'); rctx.imageSmoothingEnabled = false;
  }
  // Continue the floor downward by stretching the room's last row.
  function extendDown() {
    if (!BOT) return;
    const w = VW * SCALE;
    rctx.save(); rctx.setTransform(1, 0, 0, 1, 0, 0);
    rctx.drawImage(rcvs, 0, (TOP + H - 1) * SCALE, w, SCALE, 0, (TOP + H) * SCALE, w, BOT * SCALE);
    rctx.restore();
  }
  // The most common colour of a picture's top row: its sky.
  const skies = new WeakMap();
  function skyOf(p) {
    if (skies.has(p)) return skies.get(p);
    const g = Object.assign(document.createElement('canvas'), { width: p.width, height: 1 }).getContext('2d');
    g.drawImage(p, 0, 0, p.width, 1, 0, 0, p.width, 1);
    const d = g.getImageData(0, 0, p.width, 1).data, n = {};
    let best = 'rgb(0,0,0)', most = 0;
    for (let i = 0; i < d.length; i += 4) { const k = `rgb(${d[i]},${d[i + 1]},${d[i + 2]})`; if ((n[k] = (n[k] || 0) + 1) > most) { most = n[k]; best = k; } }
    skies.set(p, best);
    return best;
  }
  function extendUp(scene, night) {
    if (!TOP) return;
    if (hdPic) {                                   // a scene picture: continue it upward on the room canvas,
      if (tallOn() || (hdSlide && hdSlide.pano)) return;   // (its tall version / a panorama already fills the band)
      rctx.save(); rctx.setTransform(1, 0, 0, 1, 0, 0);   // so a broken ceiling still shows the sky
      if (CEIL_MAT[scene]) rctx.drawImage(hdPic, 0, 0, hdPic.width, 1, 0, 0, VW * SCALE, TOP * SCALE);   // walls: its top row
      else { rctx.fillStyle = skyOf(hdPic); rctx.fillRect(0, 0, VW * SCALE, TOP * SCALE); }   // outside: plain sky (a stretched
      rctx.restore();                                                                    // row turns each cloud pixel into a line)
      return;
    }
    if (typeof SCENE_UP[scene] === 'function') { SCENE_UP[scene](rctx, night); return; }
    const [row, period] = SCENE_UP[scene] || [0, 1];
    const src = (TOP + row) * SCALE, p = period * SCALE, w = VW * SCALE;
    rctx.save(); rctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let y = TOP * SCALE; y > 0; y -= p) { const d = Math.max(0, y - p), h = y - d; rctx.drawImage(rcvs, 0, src + p - h, w, h, 0, d, w, h); }
    rctx.restore();
  }

  /* ---------- Camera, altitude and the sky above the room ---------- */
  let camY = 0, shake = 0, lastMeters = null;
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

  /* ---------- The sky above the room ----------
   * One continuous climb, not separate slides. Every screen row knows its own altitude
   * (row y is (up - y) / PX_PER_M metres up, `up` = how far the camera has risen), so the
   * air colour, the cloud haze and the stars blend by height, and the set pieces sit at
   * fixed altitudes and scroll past at their own depth (parallax) while Buddy flies.
   *   0 m Sky -> 120 m Clouds (thickest ~190 m, breaking up by 330 m) -> 330 m Space
   *   (rocket ~420 m) -> 520 m Deep space (astronaut ~600, meteor ~680, planets ~760,
   *   galaxies ~830) -> 880 m+ the void. */
  const SKY_ZONES = [[0, 'Sky'], [120, 'Clouds'], [330, 'Space'], [520, 'Deep space'], [880, 'The void']];
  const zoneAt = m => SKY_ZONES.reduce((n, [a, name]) => (m >= a ? name : n), SKY_ZONES[0][1]);
  const SKY_STOPS = [[0, '#9ad6f6'], [60, '#76c2f1'], [140, '#57a5e3'], [230, '#4085d1'], [300, '#2e5fae'],
    [370, '#1d3678'], [450, '#121a4a'], [560, '#0c0e2c'], [700, '#07081b'], [820, '#030309'], [900, '#000000']]
    .map(([m, h]) => [m, [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))]);
  const hash = i => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  const smooth = (a, b, x) => { const s = Math.max(0, Math.min(1, (x - a) / (b - a))); return s * s * (3 - 2 * s); };
  function skyRGB(m) {
    let i = 0; while (i < SKY_STOPS.length - 2 && m > SKY_STOPS[i + 1][0]) i++;
    const [m0, a] = SKY_STOPS[i], [m1, b] = SKY_STOPS[i + 1], k = smooth(m0, m1, m);
    const rgb = a.map((v, j) => v + (b[j] - v) * k);
    const haze = 0.5 * Math.exp(-(((m - 195) / 55) ** 2));             // inside the cloud deck the air goes milky
    return rgb.map(v => Math.round(v + (244 - v) * haze));
  }
  function disc(c, cx, cy, r, col) { for (let y = -r; y <= r; y++) { const w = Math.round(Math.sqrt(r * r - y * y)); rect(c, cx - w, cy + y, w * 2 + 1, 1, col); } }

  // A flat-bottomed cumulus of round puffs: shaded body, lit top-left, darker underside.
  // brk 0..1 breaks it apart: puffs spread, shrink and drop out (high, thinning clouds).
  function puffCloud(c, x, y, w, brk, seed) {
    const n = 3 + Math.floor(w / 9), step = (w / n) * (1 + brk * 0.9), puffs = [];
    for (let k = 0; k < n; k++) {
      if (brk > 0.15 && hash(seed + k * 7) < brk * 0.55) continue;
      const r = Math.max(1, Math.round((2.5 + hash(seed + k) * w / 6) * (1 - brk * 0.45) * (k === 0 || k === n - 1 ? 0.7 : 1)));
      puffs.push([Math.round(x + k * step), r]);
    }
    for (const [px, r] of puffs) disc(c, px, y - r + 1, r, '#c9dcee');
    for (const [px, r] of puffs) disc(c, px - 1, y - r, Math.max(1, r - 1), '#f4f9fd');
    for (const [px, r] of puffs) if (r > 2) rect(c, px - Math.round(r / 2) - 1, y - r - Math.round(r / 2), 2, 1, '#ffffff');
    if (brk < 0.25 && puffs.length) rect(c, puffs[0][0] - 1, y, puffs[puffs.length - 1][0] - puffs[0][0] + 3, 1, '#aec5dd');
  }

  /* Set pieces. Astronaut: generated with SpriteCook (art/spritecook/sky/astronaut.png, asset id in
   * spritecook-assets.json). The rest is built from shapes and shaded with the style kit. */
  const ASTRONAUT = { pal: {"a":"#000001","b":"#9bacbc","c":"#f9fdff","d":"#c9d5df","e":"#8596a7","f":"#333f4e","g":"#909c9b","h":"#596567","i":"#556577","j":"#2d3335","k":"#ba5c3c","l":"#974936","m":"#445364","n":"#68798c","o":"#8f3d3f","p":"#dc7e41","q":"#aa7359","r":"#baabae","s":"#368b93","t":"#64818e"},
    rows: ["................aaaaaaaa........................","..............aabcccccccaa......................",".............abccccccccccca.....................","aa..........abcccccbbbbbbbda....................","aca........abbcccbeaaaaaaaaba...................","aea........abcccbaafffffccffa...................","aea.......abbccbaffffgghfccffa..................",".ada......abbcbeafhggggggfcffa..................",".ada......abbcbaffgggggggffdfa..................","..ada.....affcbafgggagggaffffa..................","..ada.....accibafggaagggaghffa..................","...ada....abcibafgggaggggghffa..................","....ada..aabcibafhgggggggghfha..................",".....adaadabbfbaffggggjjjghfaa..................","......aaccdaifbdaffggjggghhaa...................","......accciiabbbdaahhggghaadaaaa................","......abbbiiiabbbcdaaaaaaddfbcklaa..............","......abifbiiaabbbbcccccdbfcdcckcbaaa...........","......abffbiiabffbbbbbbbmmcccicccbcccaaa........","......abbbbiabdddmmmmnnbccffnmedcbcccndda.......",".......abbbaocccdccccccfffddncjebndcdnddda......",".......abbnaopqccbcccffddddodiaafbbbiddidda.....",".......abbaopocccbcccfddgfdddicaaaaaafdaada.....","........abarooccdebccfndffdsdiaaa....abana......","........aabcccccbabccnfdtbddiaddda....aaaa......",".........aibbccbabbcccaeddmmbdaffa..............",".........abddecaabbbccaaffbccccceaaaa...........","........abcccdnaabbbdadabccccccceccccaa.........","........abcccdannabbadabccccccccdcccibba........","........abcccdanaaabcabccccccccbdccccnbba.......","........annnnbanadddabbbeeecccbbbcccdcmnda......","........abdddaennaaannndccceebbfbbbdncccca..aa..","........abddddabnnnannccccccibaaabbibccciiaacca.","........abbdadaabnnaabbccccccaa..aaabbcnddbccdba","........aeddaaaaaaaaabbbcccnnna.....abnnddccbiia",".........amda........abbbcnbbbea.....afbbdcbiiia","..........aaa.........abbdnbbbea......abbbbiiia.",".......................abnbibbnda......abbiiia..","........................anbciicca.......aiiaa...",".........................abccccca........aa.....",".........................abbccnna...............","..........................abibddaaa.............","..........................aibddcccca............","...........................abbccccca............","...........................anbcciiia............","............................abiiiia.............","............................aiiiaa..............",".............................aaa................"] };
  const ROCKET = shapes(38, 17, [['r', 6, 3, 21, 11, 'a'], ['e', 27, 8.5, 8, 5.5, 'a'], ['e', 33, 8.5, 4, 3.2, 'r'],
    ['g', ['rr....', 'rrrr..', 'rrrrrr'], 5, 0], ['g', ['rrrrrr', 'rrrr..', 'rr....'], 5, 14], ['r', 2, 5, 4, 7, 'k'],
    ['o', 21, 8.5, 3.5, 3.5, 'k', 1.2], ['e', 21, 8.5, 2.4, 2.4, 'w'], ['r', 12, 3, 2, 11, 'r']]);
  const METEOR = shapes(12, 11, [['e', 6, 5.5, 5.5, 5, 'a'], ['e', 4, 4, 1.5, 1.3, 'd'], ['e', 8, 7, 1.3, 1.1, 'd'], ['p', [[7, 3], [3, 7]], 'd']]);
  // A lit sphere (light from the top-left), banded for gas giants, cached as a fine-pixel canvas.
  const PLANETS = {};
  function planet(key, R, cols, bands, ring) {
    if (PLANETS[key]) return PLANETS[key];
    const pad = ring ? Math.ceil(R * 0.95) : 1, w = 2 * (R + pad), h = 2 * R + 2;
    const cv = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = cv.getContext('2d');
    const cx = w / 2, cy = h / 2, L = [-0.55, -0.5, 0.67];
    const ringPts = front => {
      for (let a = 0; a < Math.PI * 2; a += 0.01) {
        const sn = Math.sin(a); if ((sn > 0) !== front) continue;
        for (let d = 0; d < 3; d++) {
          const rx = R * 1.75 + d, ry = R * 0.42 + d * 0.3, px = Math.cos(a) * rx, py = sn * ry, tilt = -0.22;
          g.fillStyle = d === 1 ? ring[1] : ring[0];
          g.fillRect(Math.round(cx + px * Math.cos(tilt) - py * Math.sin(tilt)), Math.round(cy + px * Math.sin(tilt) + py * Math.cos(tilt)), 1, 1);
        }
      }
    };
    if (ring) ringPts(false);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d2 = dx * dx + dy * dy;
      if (d2 > R * R) continue;
      const nz = Math.sqrt(R * R - d2) / R, lit = (dx / R) * L[0] + (dy / R) * L[1] + nz * L[2];
      const base = bands ? cols[Math.floor((dy / R + 1) * bands) % cols.length] : cols[0], r = ramp(base);
      g.fillStyle = d2 > (R - 1.2) ** 2 ? r.o : lit < 0.05 ? r.o : lit < 0.38 ? r.d : lit < 0.86 ? r.b : r.l;
      g.fillRect(x, y, 1, 1);
    }
    if (ring) ringPts(true);
    return (PLANETS[key] = cv);
  }
  // Draw a fine-pixel canvas centred at (x, y) logical, rotated by ang (nearest neighbour keeps it pixelated).
  function spin(c, cv, x, y, ang) {
    c.save(); c.imageSmoothingEnabled = false; c.translate(snap(x), snap(y)); c.rotate(ang);
    c.drawImage(cv, -cv.width * HALF / 2, -cv.height * HALF / 2, cv.width * HALF, cv.height * HALF); c.restore();
  }

  /* Paint the sky as seen with the middle of the screen at `metres` up (for tools and tests).
   * canvas: W*SCALE wide; its height sets how many rows are shown. */
  function renderSky(canvas, metres, t = 0, night = false) {
    const keep = [camY, TOP, BOT], rows = Math.round(canvas.height / SCALE);
    TOP = rows - H; BOT = 0; camY = -(metres * FLIGHT.PX_PER_M + rows * 0.45);
    try { drawSky(canvas.getContext("2d"), t, night); } finally { [camY, TOP, BOT] = keep; }
  }
  // night: the low sky is dark navy with stars, matching the room's night look.
  // The scene picture's top edge as the page shows it, one softened colour per room column.
  // The sky above fades out of it, so every scene (tall, sliding, cover, night) joins without a line.
  let edgeC = null, edgeScene = '';
  function sampleEdge(top, night) {
    const k = SCALE * D, y = Math.round(top * k) + 1;
    if (y < 0 || y >= view.height) return;
    const d = vctx.getImageData(0, y, view.width, 1).data, col = [];
    for (let i = 0; i < VW; i++) {
      const a = Math.floor(i * k), b = Math.max(a + 1, Math.floor((i + 1) * k)), s = [0, 0, 0];
      for (let x = a; x < b; x++) for (let j = 0; j < 3; j++) s[j] += d[x * 4 + j];
      col.push(s.map(v => v / (b - a)));
    }
    if (!edgeC) edgeC = Object.assign(document.createElement('canvas'), { width: VW, height: 1 });
    const g = edgeC.getContext('2d'), img = g.createImageData(VW, 1), R = 6;
    const tint = night && ceilScene !== 'bedroom';          // the room's night shade, laid on later
    for (let i = 0; i < VW; i++) {
      const s = [0, 0, 0]; let n = 0;
      for (let j = Math.max(0, i - R); j <= Math.min(VW - 1, i + R); j++) { for (let q = 0; q < 3; q++) s[q] += col[j][q]; n++; }
      for (let q = 0; q < 3; q++) { const v = s[q] / n; img.data[i * 4 + q] = tint ? v + ([20, 10, 50][q] - v) * 0.15 : v; }
      img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    edgeScene = ceilScene;
  }
  function drawSky(c, t, night) {
    const VH = H + TOP + BOT, up = -camY, ppm = FLIGHT.PX_PER_M;
    const rowAlt = y => Math.max(0, (up - y) / ppm);
    // Where something at altitude A (metres) sits on screen, at depth p (1 = moves with the camera).
    const at = (A, p) => VH * 0.45 + (up - A * ppm - VH * 0.45) * p;
    const near = (y, m = 50) => y > -m && y < VH + m;
    c.setTransform(SCALE, 0, 0, SCALE, (c.canvas.width / SCALE - W) / 2 * SCALE, 0);   // room x 0 is SIDE in on the page
    c.imageSmoothingEnabled = false;
    // 1. The air: one colour per logical row, from its own altitude.
    const NIGHT = [18, 24, 62];
    // Outdoor scene picture: start from its own sky (as the room shows it, night tint included) and fade
    // into the open sky above. Indoors the roof is the edge, so the sky starts plain.
    const pic = tallOn() ? hdTall : hdPic, outdoor = pic && !CEIL_MAT[ceilScene];
    const base = outdoor && skyOf(pic).match(/\d+/g).map(Number).map((v, i) => night && ceilScene !== 'bedroom' ? v + ([20, 10, 50][i] - v) * 0.15 : v);
    for (let y = 0; y < VH; y++) {
      const m = rowAlt(y), k = night ? 0.88 * (1 - smooth(320, 520, m)) : 0, b0 = base ? 1 - smooth(0, 90, m) : 0;
      const [r, g, b] = skyRGB(m).map((v, i) => v + (NIGHT[i] - v) * k).map((v, i) => Math.round(b0 ? v + (base[i] - v) * b0 : v));
      c.fillStyle = `rgb(${r},${g},${b})`; c.fillRect(X0, y, VW, 1);
      if (b0 > 0 && edgeC && edgeScene === ceilScene) { c.globalAlpha = b0; c.drawImage(edgeC, X0, y, VW, 1); c.globalAlpha = 1; }
    }
    // 2. Stars come out as the air thins, three depths, and go out again at the edge of the void.
    const starA = m => (night ? Math.max(0.75, smooth(290, 450, m)) : smooth(290, 450, m)) * (1 - smooth(830, 900, m));
    [[46, 0.08, ['#ffffff', '#b3e5fc']], [32, 0.16, ['#ffffff', '#fff59d', '#ffcdd2']], [12, 0.3, ['#ffffff']]].forEach(([n, p, cols], L) => {
      for (let i = 0; i < n; i++) {
        const s = i + L * 100, x = X0 + Math.floor(hash(s) * VW), y = Math.floor(wrap(hash(s + 50) * VH * 3 + up * p, VH));
        const a = starA(rowAlt(y)) * (0.45 + 0.55 * ease(t, 1300 + hash(s + 7) * 2600, hash(s + 9)));
        if (a < 0.04) continue;
        c.globalAlpha = a; rect(c, x, y, 1, 1, cols[i % cols.length]);
        if (L === 2 && a > 0.75) { c.globalAlpha = a - 0.6; rect(c, x - 1, y, 3, 1, '#ffffff'); rect(c, x, y - 1, 1, 3, '#ffffff'); }
      }
    });
    c.globalAlpha = 1;
    // Deep-space nebula glow, far behind everything.
    const neb = at(760, 0.2);
    if (near(neb, 80)) {
      const a = smooth(560, 700, rowAlt(neb)) * (1 - smooth(840, 900, rowAlt(neb)));
      if (a > 0.01) {
        const gr = c.createRadialGradient(26, neb, 2, 26, neb, 46);
        gr.addColorStop(0, `rgba(149,94,190,${0.28 * a})`); gr.addColorStop(0.6, `rgba(70,60,150,${0.12 * a})`); gr.addColorStop(1, 'rgba(20,20,60,0)');
        c.fillStyle = gr; c.fillRect(X0, neb - 50, VW, 100);
      }
    }
    // 3. Galaxies, slowly turning (~830 m, very far).
    for (const [gx, A, r, dir, cA, cB] of [[22, 830, 13, 1, '#ce93d8', '#f48fb1'], [60, 800, 9, -1, '#90caf9', '#b39ddb']]) {
      const cy = at(A, 0.25); if (!near(cy)) continue;
      c.globalAlpha = 1 - smooth(850, 905, rowAlt(cy));
      const gl = c.createRadialGradient(gx, cy, 0, gx, cy, r * 1.3);
      gl.addColorStop(0, 'rgba(255,240,220,.35)'); gl.addColorStop(1, 'rgba(255,240,220,0)'); c.fillStyle = gl; c.fillRect(gx - r * 1.4, cy - r * 1.4, r * 2.8, r * 2.8);
      for (let i = 0; i < 120; i++) {
        const arm = i % 2, d = (i / 120) * r, ang = d * 0.5 + arm * Math.PI + dir * t / 6000;
        rect(c, Math.round(gx + Math.cos(ang) * d * 1.4), Math.round(cy + Math.sin(ang) * d * 0.62), 1, 1, i % 3 ? cA : cB);
      }
      rect(c, gx - 1, cy - 1, 3, 2, '#fff8e1');
    }
    c.globalAlpha = 1;
    // 4. Planets (~760 m, far): a ringed giant with a moon on an orbit, and a small red world.
    const py = at(760, 0.45);
    if (near(py, 60)) {
      const giant = planet('giant', 20, ['#ff9f43', '#f08a2c', '#ffb866', '#e57a24'], 7, ['#ffe0b2', '#c9a77c']);
      const mo = t / 5200, mx = 56 + Math.cos(mo) * 22, my = py + Math.sin(mo) * 6, behind = Math.sin(mo) < 0;
      const moon = planet('moon', 4, ['#b0bec5']);
      if (behind) stamp(c, moon, mx - 2, my - 2);
      stamp(c, giant, 56 - giant.width * HALF / 2, py - giant.height * HALF / 2);
      if (!behind) stamp(c, moon, mx - 2, my - 2);
      if (every(t, 2400, 6) === 0) { c.globalAlpha = 0.7; rect(c, 56 - 15 + (t % 2400) / 2400 * 8, py + 3, 1, 1, '#ffffff'); c.globalAlpha = 1; }  // ring glint
      const red = planet('red', 6, ['#e5534b']);
      stamp(c, red, 14 - 3, at(735, 0.4) - 3);
    }
    // 5. Meteor (~680 m): streaks across every few seconds, the rock tumbling at the head of its trail.
    const mY = at(680, 0.9);
    if (near(mY, 60)) {
      const k = (t % 3400) / 3400, mx = X1 + 14 - k * (VW + 50), my = mY - 22 + k * 40, rock = sprite('meteor', METEOR, { a: '#7a5a48', d: '#4e342e' });
      for (let i = 1; i < 26; i++) {
        const f = i / 26; c.globalAlpha = (1 - f) * 0.95;
        rect(c, Math.round(mx + i * 1.2), Math.round(my - i * 0.9), i < 6 ? 2 : 1, i < 9 ? 2 : 1, f < 0.2 ? '#fffde7' : f < 0.45 ? '#ffd54f' : f < 0.7 ? '#ff9f43' : '#e5534b');
      }
      c.globalAlpha = 0.35; disc(c, Math.round(mx), Math.round(my), 4, '#ffb74d'); c.globalAlpha = 1;
      spin(c, rock, mx, my, t / 180);
    }
    // 6. The dead astronaut (~600 m): tumbling slowly end over end, drifting, his snapped tether trailing.
    const aY = at(600, 0.75);
    if (near(aY, 60)) {
      const ax = 40 + Math.sin(t / 5200) * 18, ay = aY + Math.sin(t / 2300) * 3;
      spin(c, sprite('astronaut', ASTRONAUT.rows, Object.fromEntries(Object.entries(ASTRONAUT.pal).map(([k, v]) => [k, '=' + v]))), ax, ay, t / 7000);
    }
    // 7. Rocket (~420 m): crosses the frame on a gentle climb, flame flickering, leaving puffs of smoke.
    const rY = at(420, 0.9);
    if (near(rY, 50)) {
      const k = (t % 7000) / 7000, rx = X0 - 24 + k * (VW + 48), ry = rY + 8 - k * 16 + Math.sin(t / 260) * 0.5;
      for (let i = 1; i <= 6; i++) {                            // smoke left behind, fading and spreading
        const age = i / 6, sx = rx - 10 - i * 6, sy = ry + 1 + i * 2.6 + Math.sin(i * 1.7 + t / 500);
        c.globalAlpha = 0.5 * (1 - age); disc(c, Math.round(sx), Math.round(sy), 1 + Math.round(age * 2.5), '#cfd8dc');
      }
      c.globalAlpha = 1;
      const fl = every(t, 70, 3), rk = sprite('rocket', ROCKET, { a: '#eceff1', r: '#e53935', k: '#78909c', w: '=#4fc3f7' });
      c.save(); c.translate(snap(rx), snap(ry)); c.rotate(-0.12);
      rect(c, -12 - fl * 2, -2, 4 + fl * 2, 4, '#ff7043'); rect(c, -10 - fl, -1, 3 + fl, 2, '#ffd54f'); rect(c, -8, -0.5, 1, 1, '#fffde7');
      stamp(c, rk, -9.5, -4.5); c.restore();
    }
    // 8. Clouds (40-340 m): world-anchored layers at different depths, drifting; the higher
    //    they are, the thinner, more transparent and more broken apart.
    for (let i = 0; i < 30; i++) {
      const A = 40 + hash(i + 300) * 300 + (i % 3) * 8, p = [0.7, 0.85, 1, 1.15][i % 4], y = at(A, p);
      if (!near(y, 20)) continue;
      const w = Math.round(14 + hash(i + 400) * 22 * p), brk = smooth(230, 335, A);
      const x = wrap(hash(i + 500) * VW * 2 + t * (0.0025 + p * 0.002), VW + w + 30) - w - 15 + X0;
      c.globalAlpha = (1 - smooth(300, 345, A)) * (0.55 + 0.45 * p) * smooth(25, 70, A) * (1 - brk * 0.35) * (night ? 0.3 : 1);
      if (c.globalAlpha > 0.03) puffCloud(c, x, Math.round(y), w, brk, i * 31);
    }
    c.globalAlpha = 1;
    // 9. Birds near the ground, flapping (they sleep at night).
    for (let i = 0; i < (night ? 0 : 3); i++) {
      const y = at(30 + i * 18, 1); if (!near(y)) continue;
      const x = wrap(t * 0.01 + i * 23, VW + 20) - 10 + X0, f = every(t + i * 130, 200);
      rect(c, x, y + f, 1, 1, '#37474f'); rect(c, x + 1, y + 1, 1, 1, '#37474f'); rect(c, x + 2, y + f, 1, 1, '#37474f');
    }
  }

  /* ---------- Details for the extra rows above each scene ----------
   * Drawn in logical pixels with y < 0 (the band is -TOP..0). Things hang from the
   * ceiling (anchored at -TOP) or sit just above the old scene (anchored at 0), and
   * only appear when the band is tall enough for them. */
  // Where hanging things end: low enough to show below the floating header on a tall screen.
  const hang = () => Math.max(-TOP + 8, Math.round(-TOP * 0.45));
  function ceiling(c, dark, trim) { rect(c, X0, -TOP, VW, 2, dark); rect(c, X0, -TOP + 2, VW, 1, trim); ceilCols = { dark, trim }; }

  /* ---------- Breaking the ceiling ----------
   * Thrown out through the top, Buddy smashes a hole in the ceiling. The hole, its cracks and
   * the falling debris follow the room's theme: the colours come from that room's ceiling()
   * (day or night) and the material from CEIL_MAT. The sky shows through the hole (the page
   * paints the sky behind the room while a hole is open), and it is patched up a few seconds
   * after he is back on his feet. Rooms without a ceiling (outdoor) have nothing to break. */
  const CEIL_MAT = { home: 'wood', bedroom: 'plaster', livingroom: 'plaster', library: 'wood', office: 'tile', kitchen: 'tile',
    studio: 'wood', gym: 'concrete', zen: 'paper', musicroom: 'foam' };
  const CEIL_FX = {   // per material: debris count, gravity, piece size [w, h], shake, dust colour (null = none)
    plaster: { n: 1, g: 0.11, size: [[1, 1], [2, 1], [2, 2]], shake: 2.5, dust: '#f3ece0' },
    wood: { n: 0.8, g: 0.12, size: [[3, 1], [2, 1], [1, 3]], shake: 2.5, dust: null, spin: true },
    tile: { n: 0.7, g: 0.12, size: [[2, 2], [3, 1]], shake: 2, dust: '#e0e6ea', spin: true },
    glass: { n: 1.1, g: 0.13, size: [[1, 2], [2, 1], [1, 1]], shake: 1.5, dust: null, glint: '#ffffff', spin: true },
    concrete: { n: 1, g: 0.14, size: [[2, 2], [3, 2], [1, 1]], shake: 4, dust: '#b0b6ba' },
    paper: { n: 0.9, g: 0.02, size: [[2, 1], [3, 2], [1, 1]], shake: 1, dust: null, sway: true, life: 120 },
    foam: { n: 0.9, g: 0.03, size: [[2, 2], [1, 1]], shake: 1, dust: null, sway: true, life: 100 },
  };
  let ceilCols = null, ceilScene = '', holes = [], repairAt = 0, nowT = 0;
  const ceilMat = x => (ceilScene === 'studio' && x > 20 && x < 60 ? 'glass' : CEIL_MAT[ceilScene] || 'plaster');
  function breakCeiling(x, speed) {
    if (!TOP || !ceilCols) return;                                   // open sky: nothing to break
    const mat = ceilMat(x), fx = CEIL_FX[mat], seed = Math.floor(Math.random() * 1000);
    const w = Math.min(28, 14 + speed * 0.8);
    const cracks = [];                                               // a few cracks running out from the hole
    for (let k = 0; k < 4; k++) {
      const dir = k % 2 ? 1 : -1, down = k > 1, pts = [];
      let cx = x + dir * w * 0.45, cy = -TOP + (down ? 3 : 1);
      for (let i = 0; i < (down ? 12 : 6) + (hash(seed + k) * (down ? 14 : 8) | 0); i++) {
        if (down) { cy += 1; cx += hash(seed + k * 9 + i) < 0.5 ? dir : 0; } else { cx += dir; cy += hash(seed + k * 7 + i) < 0.3 ? 1 : 0; }
        pts.push([Math.round(cx), Math.min(-TOP + 2 + (down ? 30 : 3), Math.round(cy))]);
      }
      cracks.push(pts);
    }
    holes.push({ x, w, t0: nowT, seed, cracks, mat });
    if (holes.length > 3) holes.shift();
    repairAt = 0;
    // Debris in this room's colours, thrown up a little then falling into the room.
    const r = ramp(ceilCols.dark), tr = ramp(ceilCols.trim);
    const cols = mat === 'glass' ? ['#bbdefb', '#e3f2fd', '#90caf9'] : mat === 'paper' ? ['#fffde7', '#f5f0dc', ceilCols.trim]
      : [ceilCols.dark, r.d, ceilCols.trim, tr.d];
    const n = Math.round(Math.min(46, 14 + speed * 2.5) * fx.n);
    for (let i = 0; i < n; i++) {
      const [pw, ph] = fx.size[i % fx.size.length];
      particles.push({ x: x + (Math.random() - 0.5) * w, y: -TOP + 1 + Math.random() * 3, vx: (Math.random() - 0.5) * 1.6, vy: -Math.random() * 1.2 + 0.2,
        g: fx.g, life: (fx.life || 70) + Math.random() * 40, w: pw, h: ph, c: cols[i % cols.length], c2: fx.glint, spin: fx.spin && i % 2,
        sway: fx.sway ? Math.random() * 6 : 0, fade: 20 });
    }
    if (fx.dust) for (let i = 0; i < 16; i++) {                      // a puff of dust from the hole
      particles.push({ x: x + (Math.random() - 0.5) * w * 1.2, y: -TOP + 2 + Math.random() * 3, vx: (Math.random() - 0.5) * 0.7, vy: Math.random() * 0.4,
        g: 0.004, life: 40 + Math.random() * 30, s: Math.random() < 0.4 ? 2 : 1, c: fx.dust, fade: 30 });
    }
    shake = Math.min(6, shake + fx.shake);
    emit('smash', mat);
  }
  // Cut the holes out of the room canvas (after the room is painted), with torn edges and cracks.
  // A few seconds after he is back on his feet the holes are patched up: each one closes from
  // its rim inward in whole-pixel steps (fresh plaster first, settling into the ceiling colour),
  // its cracks fade out and a little dust puffs off the working edge.
  const REPAIR_MS = 1600, REPAIR_GAP = 350;                          // per hole; holes are patched one after another
  function carveCeiling(c, t) {
    if (!holes.length) return;
    if (!rag && !repairAt) repairAt = t + 3500;                      // back on his feet: patch it up soon
    if (rag) repairAt = 0;
    const fixing = repairAt && t > repairAt;
    if (fixing && t > repairAt + (holes.length - 1) * REPAIR_GAP + REPAIR_MS) {   // all patched: a last puff
      for (const h of holes) for (let i = 0; i < 8; i++) particles.push({ x: h.x + (Math.random() - 0.5) * h.w * 0.6, y: -TOP + 2, vx: (Math.random() - 0.5) * 0.5, vy: Math.random() * 0.3, life: 30, c: '#f5f5f5', fade: 20 });
      holes = []; repairAt = 0; return;
    }
    if (!TOP || !ceilCols) return;
    const edge = ramp(ceilCols.dark).o, crack = ramp(ceilCols.dark).d, fresh = ramp(ceilCols.dark).l;
    holes.forEach((h, i) => {
      const full = (h.w / 2) * Math.min(1, (t - h.t0) / 120);        // bursts open over 120 ms
      // Repair progress 0..1, eased so the last bits go in slowly.
      const p = fixing ? Math.max(0, Math.min(1, (t - repairAt - i * REPAIR_GAP) / REPAIR_MS)) : 0;
      const half = Math.floor(full * (1 - (1 - (1 - p) * (1 - p))) * 2) / 2;
      if (fixing && p > 0) {
        // Fresh patch over the part already closed; it fades into the ceiling colour as the hole shrinks.
        const lo = Math.floor(h.x - full), hi = Math.ceil(h.x + full), wet = 1 - p;
        c.globalAlpha = 0.35 + 0.65 * wet;
        for (let x = lo; x <= hi; x++) if (Math.abs(x + 0.5 - h.x) > half) rect(c, x, -TOP, 1, 2, fresh);
        c.globalAlpha = 1;
        if (half !== h.half) {                                       // the edge moved in: dust and a tap
          for (const side of [-1, 1]) for (let k = 0; k < 2; k++) particles.push({ x: h.x + side * (half + 0.5), y: -TOP + 2 + Math.random() * 2,
            vx: side * -Math.random() * 0.3, vy: Math.random() * 0.25, g: 0.004, life: 18 + Math.random() * 14, c: '#f3ece0', fade: 14 });
          if (h.half != null && (h.taps = (h.taps || 0) + 1) % 2) emit('patch', h.mat);
          h.half = half;
        }
      }
      // Cracks: each one disappears, point by point, as the patch goes in.
      h.cracks.forEach((pts, k) => pts.forEach(([x, y], j) => {
        if (Math.abs(x - h.x) > Math.max(half, 0.5) && hash(h.seed + k * 31 + j) >= p) rect(c, x, y, 1, 1, crack);
      }));
      if (half < 1) return;
      for (let x = Math.floor(h.x - half); x <= Math.ceil(h.x + half); x++) {
        const dx = Math.abs(x + 0.5 - h.x) / half, j = hash(h.seed + x);
        // A jagged crater: deepest in the middle (it reaches below the floating header), ragged rim.
        const depth = dx > 1 ? 0 : Math.round(Math.sqrt(1 - dx * dx) * half * 1.25 + 2 + j * 3);
        if (depth <= 0) continue;
        c.clearRect(x, -TOP, 1, depth); craters.push([x, -TOP, 1, depth]);
        rect(c, x, -TOP + depth, 1, 1, edge);                         // torn edge
        rect(c, x, -TOP + depth + 1, 1, 1, crack);
        if (j > 0.72) rect(c, x, -TOP + depth + 1, 1, 1, j > 0.86 ? ceilCols.trim : edge);   // bits left hanging
      }
    });
  }
  function hangLamp(c, x, len, shade, glow) {
    const y = -TOP + 3;
    rect(c, x, y, 1, len, '#5d4037');
    rect(c, x - 3, y + len, 7, 2, shade); rect(c, x - 4, y + len + 2, 9, 1, shade);
    rect(c, x - 1, y + len + 3, 3, 1, glow);
    c.fillStyle = 'rgba(255,236,170,.12)'; c.fillRect(x - 7, y + len + 3, 15, 6);
  }
  function wallFrame(c, x, y, w, h, inner) { rect(c, x, y, w, h, '#8b5524'); rect(c, x + 1, y + 1, w - 2, h - 2, inner); }
  function stringLights(c, t, y, colors) {               // a sagging string of blinking bulbs
    for (let x = X0; x < X1; x++) {
      const sag = Math.round(Math.sin(wrap(x, 40) / 40 * Math.PI) * 3);
      rect(c, x, y + sag, 1, 1, '#4e342e');
      if (wrap(x, 6) === 3) rect(c, x, y + sag + 1, 1, 2, colors[wrap(Math.floor(x / 6) + every(t, 600), colors.length)]);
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
      for (let i = 0; i < 17; i++) {                            // glow-in-the-dark star stickers
        const x = (i * 29 + 7) % (VW - 2) + X0, y = -3 - ((i * 17) % Math.max(1, TOP - 6));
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
      if (!hdPic) rect(c, 20, 0, 40, 4, wall);                  // the skylight moves up to the ceiling
      rect(c, X0, -TOP, VW, 3, '#8d6e63'); ceilCols = { dark: '#8d6e63', trim: '#6d4c41' };
      rect(c, 20, -TOP, 40, 3, '#90caf9'); rect(c, 20, -TOP + 3, 40, 1, '#8d6e63');
      c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(22, -TOP + 4, 36, TOP + 4);
      if (TOP >= 12) stringLights(c, t, Math.max(-TOP + 7, hang() - 4), ['#ef5350', '#ffca28', '#42a5f5', '#66bb6a']);
      if (TOP >= 22) { wallFrame(c, 64, -18, 12, 12, '#ffe0b2'); rect(c, 66, -15, 4, 4, '#42a5f5'); rect(c, 70, -12, 4, 4, '#ef5350'); } // canvas on the wall
    },
    outdoor(c, t, e) {
      const deep = e.night ? ['#141a3d', '#10153a', '#0b0f2c'] : ['#6ec0ef', '#5ab4ea', '#49a6e3'];
      for (let y = -1, i = 0; y >= -TOP; y--, i++) rect(c, X0, y, VW, 1, deep[Math.min(2, Math.floor(i / 14))]);
      if (e.night) {
        for (let i = 0; i < 31; i++) {
          const x = (i * 37 + 11) % VW + X0, y = -1 - ((i * 23) % Math.max(1, TOP));
          if (every(t + i * 333, 1100) === 0 || i % 4) rect(c, x, y, 1, 1, i % 5 ? '#fff' : '#fff59d');
        }
      } else {
        for (let i = 0; i < 3; i++) {                           // high clouds, slower than the low ones
          const x = wrap(i * 29 - t * 0.0012, VW + 24) - 12 + X0, y = -6 - i * 11;
          if (y < -TOP + 2) continue;
          rect(c, x, y, 12, 2, '#ffffff'); rect(c, x + 3, y - 1, 6, 1, '#ffffff'); rect(c, x + 1, y + 2, 9, 1, '#e3f2fd');
        }
        for (let i = 0; i < 2; i++) {                           // birds
          const x = wrap(t * 0.008 + i * 9, VW + 20) - 10 + X0, y = -10 - i * 4 + Math.round(Math.sin(t / 400 + i));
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
        rect(c, X0, y, VW, 1, '#263238');
        for (let x = from(2, 7), i = 0; x < X1 - 4; x += 7, i++) for (let r = 0; r < 4; r++) rect(c, x + r, y + 1 + r, 5 - 2 * r > 0 ? 5 - 2 * r : 1, 1, cols[i % 4]);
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
  const SHOWCASE = [];
  const showcaseList = () => Object.keys(ANIMS).filter(k => !['idle', 'lazy'].includes(k));
  SHOWCASE.push(...showcaseList());

  /* ---------- Add-on animations ----------
   * More skills live in their own file (js/skills-pack.js). It calls LU.Sprite.extend(fn) once,
   * right after this file loads; fn gets the drawing helpers and adds its scenes (SCENES, plus
   * SCENE_UP / SCENE_DECO for the band above the room and CEIL_MAT for the ceiling's material)
   * and animations (ANIMS). The pose and scene lists below are read live, so they include them. */
  function extend(fn) {
    fn({
      ANIMS, SCENES, SCENE_UP, SCENE_DECO, CEIL_MAT, PAL, W, H, FLOOR, HALF, SCALE, X0, X1, VW, STAND_X, STAND_Y,
      rect, fine, box, line, ring, glow, fade, speckle, bricks, room, plant, shelf, stamp, sprite, shapes, ramp, blit, drawCharacter, layerFor,
      wrap, every, ease, wave, arc, snap, blinkAt, from, guitar, dumbbell, wallFrame, ceiling, hang, top: () => TOP, backdrop, tallAt, prop, propReady,
      TREE, CLOUD, SUN, MOON,
    });
    SHOWCASE.length = 0; SHOWCASE.push(...showcaseList());
  }

  // Where Buddy's head is on the page, so the speech bubble can sit above it.
  // drawCharacter records the head (logical pixels, room coordinates) each frame.
  let headAt = null, headSent = null;
  function trackHead(cam) {
    let x, y;
    if (rag) { x = rag.pts.head.x; y = rag.pts.head.y - 9; }
    else if (headAt) { x = headAt.x + 5; y = headAt.y - headAt.over; }
    else { x = STAND_X + 6; y = STAND_Y - 1; }
    const cw = view.clientWidth, ch = view.clientHeight, rows = H + TOP + BOT;
    if (!cw || !ch) return;
    const k = Math.max(cw / VW, ch / rows);                   // object-fit: cover, anchored at the bottom
    const px = (cw - VW * k) / 2 + (x + SIDE) * k, py = ch - rows * k + (TOP + y - cam) * k;
    // Small bobs don't move the bubble; flying always does.
    if (!rag && headSent && Math.abs(py - headSent.y) < 8 && Math.abs(px - headSent.x) < 8) return;
    headSent = { x: Math.round(px), y: Math.round(py) };
    emit('head', headSent);
  }

  function init(canvas) {
    view = canvas; vctx = canvas.getContext('2d');
    cvs = document.createElement('canvas');
    cvs.width = VW * SCALE; cvs.height = H * SCALE;
    ctx = cvs.getContext('2d');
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
      rctx.setTransform(SCALE, 0, 0, SCALE, SIDE * SCALE, TOP * SCALE);   // logical pixels; the band above is y < 0
      rctx.clearRect(X0, -TOP, VW, H + TOP + BOT);
      const env = { night, alert: s.alert, rag: !!rag, speed: rag ? 0 : anim.speed || 0 };
      hdPic = null; hdTall = null; tallInfo = null; craters = [];
      SCENES[anim.scene](rctx, t, env);
      extendUp(anim.scene, night);
      extendDown();
      nowT = t; ceilCols = null; ceilScene = anim.scene;
      if (tallOn()) ceilCols = tallInfo.ceil || null;          // the tall picture replaces the drawn decorations
      else if (TOP && SCENE_DECO[anim.scene] && !(hdSlide && hdSlide.pano)) SCENE_DECO[anim.scene](rctx, t, env);
      if (night && anim.scene !== 'bedroom') { rctx.fillStyle = 'rgba(20,10,50,.15)'; rctx.fillRect(X0, -TOP, VW, H + TOP + BOT); }
      carveCeiling(rctx, t);
      // 2. Physics, then the camera follows him up.
      if (rag) stepRagdoll();
      updateCamera();
      shake *= 0.82; if (shake < 0.1) shake = 0;
      const sx = shake ? Math.round((Math.random() - 0.5) * shake) : 0, sy = shake ? Math.round((Math.random() - 0.5) * shake) : 0;
      // 3. Page canvas: the sky (only while the room is scrolled away), the room, then Buddy.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      const cam = Math.round(camY);
      const sky = cam < 0 || holes.length;                            // the sky also shows through a broken ceiling
      if (sky) { sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.clearRect(0, 0, skyC.width, skyC.height); drawSky(sctx, t, night); }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(rcvs, sx * SCALE, (sy - cam) * SCALE);
      ctx.setTransform(SCALE, 0, 0, SCALE, (SIDE + sx) * SCALE, (TOP - cam + sy) * SCALE);
      if (rag) drawRagdoll(ctx, t); else drawAnim(name, ctx, t, face);
      if (show) {                                              // quick fade between animations
        const k = (t % turnMs) / turnMs, edge = Math.min(k, 1 - k) * turnMs;
        if (edge < 180) { ctx.fillStyle = `rgba(251,241,223,${(1 - edge / 180).toFixed(2)})`; ctx.fillRect(X0, -TOP + cam, VW, H + TOP + BOT); }
      }
      drawParticles(ctx);
      // 4. Onto the page: sky, the scene picture at full size (with the bands above and below
      // the room continuing its top and bottom rows), then the room and Buddy.
      vctx.setTransform(1, 0, 0, 1, 0, 0);
      vctx.clearRect(0, 0, view.width, view.height);
      if (sky) vctx.drawImage(skyC, 0, 0, view.width, view.height);
      if (hdPic) {
        const p = hdPic, pw = p.width, ph = p.height, k = SCALE * D;
        const x = sx * k, y = (sy - cam + TOP) * k, w = VW * k, h = H * k;   // the room's place on the page
        if (hdSlide && hdSlide.pano) {                         // a panorama: fills the height, slides, repeats
          const rh = VW * ph / pw, room = TOP + FLOOR;         // its height in room pixels at the room's width
          const sc = Math.max(1, room / (hdSlide.feet * rh));  // feet on the floor, never narrower than the room
          const dw = VW * sc * k, dh = rh * sc * k, y0 = (sy - cam) * k, top = y0 + (room - hdSlide.feet * rh * sc) * k;
          const end = (TOP + H + BOT - cam + sy) * k;
          if (top > y0) { vctx.fillStyle = skyOf(p); vctx.fillRect(sx * k, y0, w, top - y0 + 1); }   // sky above it
          drawPano(vctx, p, sx * k, w, top, dw, dh, hdSlide.off * k);
          drawPanoFloor(vctx, p, sx * k, w, top, dw, dh, hdSlide.off * k, (1 + hdSlide.feet) / 2, end);   // only the ground's lower half: no path or road repeating
        } else if (tallOn()) {                                 // phone: the tall picture, floor to ceiling
          const r = tallRect(), ty = Math.round((r.y + sy - cam) * k), tx = Math.round((r.x + sx) * k);
          drawExtended(vctx, hdTall, tx, ty, Math.round(r.w * k), Math.round(r.h * k),
            sx * k, sx * k + w, Math.round((TOP + H + BOT - cam + sy) * k), tallInfo.feet);
          if (sky && craters.length) {                         // a broken ceiling shows the sky, not the picture
            vctx.save(); vctx.beginPath();
            for (const [cx, cy, cw, ch] of craters) vctx.rect((cx - X0 + sx) * k, (cy + TOP + sy - cam) * k, cw * k, ch * k);
            vctx.clip(); vctx.drawImage(skyC, 0, 0, view.width, view.height); vctx.restore();
          }
        } else {
          drawExtended(vctx, p, x, y, w, h, x, x + w, y + h + BOT * k, FLOOR / H);
        }
      }
      if (hdPic && sky) sampleEdge(sy - cam, night);           // what the sky has to continue from
      // Hand the floor to the page, which carries it on below the canvas (an iPhone's screen can be taller than
      // the height it reports): the bottom rows mirrored, then as they are, so it joins on and repeats cleanly.
      const fk = [anim.scene, night, tallOn(), !!hdPic, TOP, BOT, D].join();   // again once its picture has loaded
      if (fk !== floorKey && !cam && !sx && !sy && !rag) {
        floorKey = fk;
        const fh = Math.max(1, Math.min(BOT, 20)) * SCALE * D, vw = view.width, fy = view.height - fh;
        const f = document.createElement('canvas'); f.width = vw; f.height = 2 * fh;
        const fg = f.getContext('2d'); fg.imageSmoothingEnabled = false;
        const put = () => { fg.drawImage(view, 0, fy, vw, fh, 0, 0, vw, fh); fg.drawImage(rcvs, 0, fy / D, vw / D, fh / D, 0, 0, vw, fh); };
        fg.save(); fg.translate(0, fh); fg.scale(1, -1); put(); fg.restore();
        fg.save(); fg.translate(0, fh); put(); fg.restore();
        emit('floor', f.toDataURL());
      }
      vctx.drawImage(cvs, 0, 0, view.width, view.height);
      trackHead(cam);
      // The altitude counter (shown by the page) changes once per whole meter.
      const m = rag && rag.pts.pelvis.y < -TOP ? Math.floor(altitude()) : null;
      if (m !== lastMeters) { lastMeters = m; emit('altitude', m == null ? null : { m, zone: zoneAt(m) }); }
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
      const g = FINE[name], [c, x] = artCanvas(g[0].length * SCALE * HALF, g.length * SCALE * HALF);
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
    wearAt: id => ITEM[id] ? atOf(ITEM[id]).slice() : null, defaultWearAt: id => ITEM[id] ? (ITEM[id].at || [0, 0]).slice() : null,
    setWearAt, wearFixes: () => localFix(),
    artFrame, artParts, setOverride, overrides: () => JSON.parse(JSON.stringify(OVERRIDES)), localOverrides: () => { try { return JSON.parse(localStorage.getItem(OVERRIDE_KEY) || '{}'); } catch (e) { return {}; } },
    get SCENES() { return Object.keys(SCENES); }, extend, SIZE: { w: W * SCALE, h: H * SCALE, scale: SCALE }, ARM_ROTS: [0, 90, 180, 270], LEG_GRIDS: ['leg', 'legSquat'],
    init,
    set(pose, face, alert) { current = { pose, face, alert: !!alert }; },
    preview(pose, face) { preview = pose ? { pose, face, alert: false } : null; },
    burst,
    on: fn => { listeners.push(fn); floorKey = ''; },     // a new listener gets the current floor next frame
    isRagdoll: () => !!rag,
    skin: () => ({ O: PAL.O, s: PAL.s, h: PAL.h, S: PAL.S, L: PAL.L, H: PAL.H }),   // the notebook hands match it
    has: name => !!ANIMS[name],
    resolve,
    label: name => name === 'showcase' ? 'Showing off'
      : Array.isArray(name) ? name.map(n => ANIMS[resolve(n)].label).join(' / ') : ANIMS[resolve(name)].label,
    showing: () => showing,
    // Wardrobe: the item list, what Buddy wears, and a picture of him in any outfit.
    items: () => ITEMS.map(({ id, slot, cat, name, price }) => ({ id, slot, cat, name, price })),
    // Inventory previews (tools/asset-sheet.html): categories, room objects and icons.
    CATEGORIES, props: () => PROPS.map(({ id, cat, name }) => ({ id, cat, name })), renderItem, renderProp, renderScene, renderPose, renderSky, zoneAt, smashCeiling: breakCeiling, ramp,
    setOutfit,
    renderOutfit,
    defaultFace: name => ANIMS[resolve(name)].face,
    get POSES() { return Object.keys(ANIMS); },
    FACES: Object.keys(FACES),
  };
})();
