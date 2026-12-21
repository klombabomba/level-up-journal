/* =====================================================================
 * Skill pack: 32 more skills, each with its own animation and its own place.
 * Sports (rock climbing, skydiving, swimming, skateboarding, football,
 * basketball, tennis, volleyball, surfing, skiing, snowboarding, boxing,
 * martial arts, cycling, hiking, kayaking, fishing, baseball, golf, bowling,
 * archery, ice skating, dancing) and hobbies (gardening, photography,
 * singing, piano, baking, gaming, chess, camping, pottery).
 *
 * Same pixel rules as js/sprite.js: an 80x56 room (FLOOR at 46), drawn in
 * half pixels, Buddy standing at STAND_X/STAND_Y. Each scene paints the full
 * width X0..X1; SCENE_DECO paints the band above the room on tall screens.
 * The skills themselves are listed in js/config.js (DEFAULT_TOPICS).
 * ===================================================================== */
LU.Sprite.extend(K => {
  const { ANIMS, SCENES, SCENE_UP, SCENE_DECO, CEIL_MAT, FLOOR, HALF, SCALE, X0, X1, VW, STAND_X, STAND_Y,
    rect, fine, box, line, ring, glow, fade, speckle, bricks, plant, stamp, sprite, shapes, blit, drawCharacter, layerFor,
    wrap, every, wave, arc, snap, blinkAt, from, wallFrame, ceiling, hang, TREE, CLOUD, SUN, MOON } = K;
  const H = K.H;
  const TX = STAND_X + 2, TY = STAND_Y + 14;          // torso top-left of Buddy standing in place
  const lerp = (a, b, k) => a + (b - a) * k;
  const clamp01 = k => Math.max(0, Math.min(1, k));
  const smooth = k => { k = clamp01(k); return k * k * (3 - 2 * k); };
  const phase = (t, ms) => (t % ms) / ms;              // 0..1 through a loop of `ms`
  const seg = (k, a, b) => clamp01((k - a) / (b - a)); // 0..1 while k goes a..b
  const noise = (x, y = 0) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };

  /* ---------- Arm poses (tx, ty = torso top-left; see drawCharacter) ---------- */
  const upL = (tx, ty, d = 0) => ({ x: tx - 4, y: ty - 7 + d, rot: 180 });     // hand up at (tx, ty-7)
  const upR = (tx, ty, d = 0) => ({ x: tx + 12, y: ty - 7 + d, rot: 180 });    // hand up at (tx+14, ty-7)
  const outL = (tx, ty, d = 0) => ({ x: tx - 8, y: ty + 1 + d, rot: 90 });     // hand out at (tx-6, ty+3)
  const outR = (tx, ty, d = 0) => ({ x: tx + 12, y: ty + 1 + d, rot: 270 });   // hand out at (tx+20, ty+3)
  const inL = (tx, ty, d = 0) => ({ x: tx + 1, y: ty + d });                   // hand in front, at (tx+5, ty+7)
  const inR = (tx, ty, d = 0) => ({ x: tx + 6.5, y: ty + d });                 // hand in front, at (tx+8.5, ty+7)

  /* ---------- Buddy turned (lying, swimming, upside down) ----------
   * Drawn upright on a small canvas, then rotated about (cx, cy) by deg (multiples of 90 stay crisp). */
  let offC = null;
  function turned(c, cx, cy, deg, rig, flip) {
    const off = offC || (offC = Object.assign(document.createElement('canvas'), { width: 28 * SCALE, height: 32 * SCALE }));
    const o = off.getContext('2d');
    o.setTransform(SCALE, 0, 0, SCALE, 0, 0); o.clearRect(0, 0, 28, 32);
    drawCharacter(o, 6, 2, rig);
    const lc = layerFor(c, 'buddy (turned)');
    lc.save(); lc.translate(snap(cx), snap(cy)); lc.rotate(deg * Math.PI / 180); if (flip) lc.scale(-1, 1);
    lc.imageSmoothingEnabled = false; lc.drawImage(off, -14, -16, 28, 32); lc.restore();
  }

  /* ---------- Shared pieces of scenery ---------- */
  const DAY = ['#62b8ec', '#6ec0ef', '#7cc7f1', '#88cdf3', '#a5daf6', '#c4e8f8'];
  const NIGHT = ['#141a3d', '#1a2149', '#1f2756', '#262e63', '#2c3570', '#3a4486'];
  function sky(c, n, bottom = 36, day = DAY, night = NIGHT) {
    const cols = n ? night : day, h = Math.ceil(bottom / cols.length);
    cols.forEach((col, i) => rect(c, X0, i * h, VW, h, col));
  }
  function stars(c, t, n = 18, maxY = 26) {
    for (let i = 0; i < n; i++) {
      const on = every(t + i * 400, 900) || i % 3;
      fine(c, (i * 23) % 94 + X0 + 1, (i * 11) % maxY + 1, on ? 1 : HALF, on ? 1 : HALF, i % 5 ? '#fff' : '#fff59d');
    }
  }
  function sunMoon(c, t, n, x = 63, y = 4) {
    if (n) { glow(c, x + 4, y + 4, 9, '255,249,196', 0.08); stamp(c, sprite('moon', MOON, { a: '#fff9c4', c: '_#fff9c4' }), x + 1, y + 1); }
    else { glow(c, x + 4, y + 4, 11, '255,241,118', 0.12); stamp(c, sprite('sun', SUN, { a: '#ffd54f' }), x, y); }
  }
  function clouds(c, t, n, sp = 0, y0 = 4, count = 3) {
    for (let i = 0; i < count; i++) {
      const x = wrap(i * 31 - t * (0.002 + sp * 0.1), VW + 20) - 14 + X0;
      stamp(c, sprite('cloud' + n, CLOUD, { a: n ? '#3e4a7a' : '#ffffff' }, { glint: false }), x, y0 + i * 5);
    }
  }
  // A mountain range: peaks along a sum of sines, filled down to `bottom`, with snow above snowY.
  function range(c, t, sp, base, amp, col, bottom, seed, snowY = null, shade = null) {
    for (let x = X0; x < X1; x++) {
      const hx = x + t * sp + seed * 50;
      const y = Math.round(base - amp * (0.55 + 0.3 * Math.sin(hx / 11) + 0.15 * Math.sin(hx / 4.1 + seed)));
      rect(c, x, y, 1, bottom - y, col);
      if (shade && Math.sin(hx / 11) > 0.2) fine(c, x, y + 1, 1, bottom - y - 1, shade);
      if (snowY != null && y < snowY) fine(c, x, y, 1, Math.min(2.5, snowY - y), '#f5f7fa');
    }
  }
  const PINE = shapes(16, 30, [['r', 7, 23, 2, 7, 'w'], ['t', 8, 0, 9, 4.5, 'a'], ['t', 8, 5, 16, 6.5, 'a', 2], ['t', 8, 11, 24, 8, 'a', 3],
    ['t', 8, 1, 8, 2, 'b'], ['t', 8, 7, 14, 3.5, 'b', 1], ['t', 8, 13, 21, 4.5, 'b', 1.5]]);
  const SNOWPINE = shapes(16, 30, [['r', 7, 23, 2, 7, 'w'], ['t', 8, 0, 9, 4.5, 'a'], ['t', 8, 5, 16, 6.5, 'a', 2], ['t', 8, 11, 24, 8, 'a', 3],
    ['t', 8, 0, 3, 1.5, 's'], ['t', 8, 5, 7, 2.5, 's', 1.5], ['t', 8, 11, 13, 3.5, 's', 2.5], ['r', 2, 23, 12, 1, 's']]);
  function pine(c, x, y, n, snowy) {
    stamp(c, snowy ? sprite('spine' + n, SNOWPINE, { a: n ? '#1b4d2a' : '#2e6b3a', w: '#5d4037', s: '=#f5f7fa' })
      : sprite('pine' + n, PINE, { a: n ? '#173f22' : '#2e7d32', b: n ? '#1d4d29' : '#388e3c', w: '#5d4037' }), x, y);
  }
  function tree(c, x, y, n) { stamp(c, sprite('tree' + n, TREE, n ? { a: '#1b5e20', b: '#236b29', w: '#4e342e' } : { a: '#388e3c', b: '#4caf50', w: '#6d4c41' }), x, y); }
  // Grass with mown stripes from y down to the bottom.
  function grass(c, y, n, a = '#6abf4b', b = '#5fb042', stripe = 10) {
    rect(c, X0, y, VW, H - y, n ? '#2e5a2a' : a);
    for (let x = from(0, stripe * 2); x < X1; x += stripe * 2) fine(c, x, y, stripe, H - y, n ? '#2a5326' : b);
    fine(c, X0, y, VW, HALF, n ? '#3f7039' : '#86d466');
  }
  function sand(c, y, n) {
    rect(c, X0, y, VW, H - y, n ? '#6b6050' : '#ecd9a6');
    speckle(c, X0, y, VW, H - y, n ? 'rgba(0,0,0,.15)' : 'rgba(160,120,60,.25)', 0.08, 3);
    speckle(c, X0, y, VW, H - y, 'rgba(255,255,255,.3)', 0.03, 9);
    fine(c, X0, y, VW, HALF, n ? '#7a6e5c' : '#f6e8c0');
  }
  function planks(c, y, base, gap, step = 12) {
    rect(c, X0, y, VW, H - y, base);
    for (let r = 0, yy = y; yy < H; yy += 3, r++) {
      fine(c, X0, yy, VW, HALF, gap);
      for (let x = from((r % 2) * step / 2, step); x < X1; x += step) fine(c, x, yy, HALF, 3, gap);
    }
    fine(c, X0, y, VW, HALF, 'rgba(255,255,255,.25)');
  }
  // Rows of fans: small heads in many colours, bobbing a little (more when `cheer`).
  function crowd(c, t, y0, rows, dim = false, cheer = false) {
    const skins = ['#ffad60', '#e0a070', '#8d5524', '#ffd2a8', '#c68642'];
    const shirts = ['#e53935', '#1e88e5', '#fdd835', '#43a047', '#8e24aa', '#fb8c00', '#eceff1', '#00acc1'];
    for (let r = 0; r < rows; r++) for (let x = from(r % 2 ? 1.5 : 0, 3); x < X1; x += 3) {
      const k = noise(x, r), bob = every(t + k * 900, cheer ? 180 : 700) ? (cheer ? -1 : -HALF) : 0;
      const y = y0 + r * 4 + bob;
      fine(c, x, y + 1.5, 2.5, 2.5, dim ? 'rgba(0,0,0,.45)' : shirts[Math.floor(k * 8)]);
      fine(c, x + 0.5, y, 1.5, 1.5, skins[Math.floor(noise(r, x) * 5)]);
      if (dim) fine(c, x, y, 2.5, 4, 'rgba(10,10,30,.55)');
      if (cheer && k > 0.7) fine(c, x + 0.5, y - 1.5, HALF, 1.5, skins[0]);
    }
  }
  function shadow(c, x, w) { fine(c, x, FLOOR - HALF, w, 1, 'rgba(0,0,0,.18)'); }
  // A round ball with a soft shadow on the ground under it.
  const BALL = shapes(7, 7, [['e', 3.5, 3.5, 3.5, 3.5, 'a'], ['p', [[3, 2], [2, 3], [3, 3], [4, 3], [3, 4], [1, 1], [5, 5], [5, 1], [1, 5]], 'b']]);
  const BBALL = shapes(8, 8, [['e', 4, 4, 4, 4, 'a'], ['r', 0, 4, 8, 0.6, 'b'], ['r', 4, 0, 0.6, 8, 'b']]);
  function ball(c, kind, x, y, shadowY) {
    if (shadowY != null) fine(c, x - 1, shadowY, 5, HALF, 'rgba(0,0,0,.2)');
    if (kind === 'soccer') stamp(c, sprite('soccer', BALL, { a: '#fafafa', b: '=#263238' }), x, y);
    else if (kind === 'basket') stamp(c, sprite('bball', BBALL, { a: '#ef6c00', b: '=#4e2a12' }), x, y);
    else if (kind === 'volley') stamp(c, sprite('vball', BBALL, { a: '#fff8e1', b: '=#1e88e5' }), x, y);
    else if (kind === 'tennis') { fine(c, x, y, 1.5, 1.5, '#d4e157'); fine(c, x, y, HALF, HALF, '#f0f4c3'); }
    else if (kind === 'base') { fine(c, x, y, 2, 2, '#fafafa'); fine(c, x + 0.5, y + 0.5, 1, HALF, '#e53935'); }
    else if (kind === 'golf') fine(c, x, y, 1, 1, '#ffffff');
  }
  // The band above outdoor rooms on tall screens: the sky goes on, with stars at night.
  function skyUp(deep = ['#6ec0ef', '#5ab4ea', '#49a6e3'], deepNight = ['#141a3d', '#10153a', '#0b0f2c']) {
    return (c, t, e) => {
      const top = K.top(), cols = e.night ? deepNight : deep;
      for (let y = -1, i = 0; y >= -top; y--, i++) rect(c, X0, y, VW, 1, cols[Math.min(cols.length - 1, Math.floor(i / 14))]);
      if (e.night) for (let i = 0; i < 31; i++) {
        const x = (i * 37 + 11) % VW + X0, y = -1 - ((i * 23) % Math.max(1, top));
        if (every(t + i * 333, 1100) === 0 || i % 4) rect(c, x, y, 1, 1, i % 5 ? '#fff' : '#fff59d');
      }
    };
  }
  // The band above indoor rooms: a ceiling (it can break, see CEIL_MAT) and some lights.
  function roofUp(dark, trim, lights = '#fffde7') {
    return (c, t) => {
      ceiling(c, dark, trim);
      const top = K.top();
      for (const x of [16, 40, 64]) { rect(c, x, -top + 3, 1, 2, '#37474f'); rect(c, x - 2, -top + 5, 5, 1, lights); c.fillStyle = 'rgba(255,255,255,.08)'; c.fillRect(x - 5, -top + 6, 11, 6); }
    };
  }
  const outdoor = (name, deco = skyUp()) => { SCENE_DECO[name] = deco; };
  const indoor = (name, mat, dark, trim) => { SCENE_DECO[name] = roofUp(dark, trim); CEIL_MAT[name] = mat; };

  /* =====================================================================
   * Scenes
   * ===================================================================== */
  Object.assign(SCENES, {
    // Rock face going up past the top of the screen; it scrolls down as Buddy climbs.
    cliff(c, t, e) {
      const n = e.night, sc = t * (e.speed || 0);
      sky(c, n, H);
      sunMoon(c, t, n, 2, 3);
      range(c, 0, 0, 44, 10, n ? '#26324a' : '#9fb7cf', H, 2);
      range(c, 0, 0, 52, 8, n ? '#1f3a2a' : '#6f9e6a', H, 5);
      const rock = n ? ['#4a4038', '#544840', '#3f3630'] : ['#a08a74', '#b09a82', '#8e7862'];
      for (let y = 0; y < H; y++) {
        const yy = y + sc, l = 8 + Math.round(Math.sin(yy / 6) * 2 + Math.sin(yy / 2.7)), r = 72 + Math.round(Math.sin(yy / 5) * 2 + Math.cos(yy / 3.1));
        rect(c, l, y, r - l, 1, rock[Math.floor(wrap(yy, 15) / 5)]);
        fine(c, l, y, 1, 1, n ? '#2e2622' : '#6d5a48'); fine(c, r - 1, y, 1, 1, n ? '#2e2622' : '#6d5a48');
        if (wrap(yy, 5) < 1) fine(c, l + 1, y, r - l - 2, HALF, 'rgba(0,0,0,.12)');
      }
      for (let i = 0; i < 6; i++) {                                    // cracks
        const x = 14 + (i * 19) % 54, y = wrap(i * 17 + sc, 70) - 10;
        line(c, x, y, x + 3, y + 5, 'rgba(40,25,15,.45)'); line(c, x + 3, y + 5, x + 1, y + 9, 'rgba(40,25,15,.45)');
      }
      const holds = ['#e53935', '#fdd835', '#43a047', '#1e88e5', '#8e24aa', '#fb8c00'];
      for (let i = 0; i < 14; i++) {                                   // climbing holds
        const x = 12 + (i * 23) % 56, y = wrap(i * 11 + sc, 66) - 6;
        box(c, x, y, 3, 2, holds[i % 6]);
      }
    },

    // High in the air: deep sky above, clouds rushing up, fields far below.
    skyfall(c, t, e) {
      const n = e.night, sp = e.speed || 0;
      sky(c, n, H, ['#3d8fd6', '#4b9be0', '#5aa8e8', '#6bb5ee', '#82c4f2', '#a2d4f5', '#c4e4f8'], NIGHT);
      if (n) stars(c, t, 22, 40);
      for (let x = X0; x < X1; x += 4) for (let y = 47; y < H; y += 3) {
        const k = noise(x, y);
        rect(c, x, y, 4, 3, n ? (k > 0.5 ? '#1f3324' : '#26402c') : ['#7cb342', '#9ccc65', '#c0ca33', '#8bc34a', '#d4b96a'][Math.floor(k * 5)]);
      }
      fade(c, X0, 40, VW, 10, n ? 'rgba(20,26,61,A)' : 'rgba(196,228,248,A)', 0.9, true);
      for (let i = 0; i < 6; i++) {                                    // clouds racing upward
        const y = wrap(70 - i * 13 - t * (0.004 + sp), 80) - 14, x = (i * 37) % 80 - 10;
        stamp(c, sprite('cloud' + n, CLOUD, { a: n ? '#3e4a7a' : '#ffffff' }, { glint: false }), x, y);
      }
    },

    // Indoor pool: tiled wall, flags, water with lane ropes.
    pool(c, t, e) {
      // e.front: drawn over the SpriteCook picture, so only the moving parts (flags, wave
      // glints, lane ropes): the picture has its own wall and water.
      const n = e.night, sc = t * (e.speed || 0), front = e.front;
      if (!front) bricks(c, X0, 0, VW, 31, n ? '#5d7f96' : '#b3e0f2', n ? '#4b6a80' : '#e8f6fb');
      if (!front) for (const x of [6, 54]) { box(c, x, 4, 20, 13, '#90a4ae'); fine(c, x + 1, 5, 18, 11, n ? '#22305a' : '#e1f5fe'); fine(c, x + 10, 5, HALF, 11, '#90a4ae'); }
      for (let x = from(-sc * 0.3, 6); x < X1; x += 6) {              // backstroke flags
        fine(c, x, 20, 6, HALF, '#37474f');
        for (let r = 0; r < 3; r++) fine(c, x + r * 0.5, 20.5 + r * 0.5, 3 - r, HALF, ['#e53935', '#fdd835', '#1e88e5'][wrap(Math.round(x / 6), 3)]);
      }
      if (!front) {
        fine(c, X0, 29, VW, 2, '#eceff1'); fine(c, X0, 30.5, VW, HALF, '#b0bec5');
        rect(c, X0, 31, VW, H - 31, n ? '#0d47a1' : '#1e88e5');
        fade(c, X0, 31, VW, 6, 'rgba(255,255,255,A)', 0.18);
      }
      for (let y = 36; y < H; y += 4) for (let x = from(wrap(-sc + y * 3, 9), 9); x < X1; x += 9) {
        fine(c, x + Math.sin((t / 400) + y) * 1.5, y, 3, HALF, 'rgba(255,255,255,.35)');
      }
      if (!front) fine(c, X0, 52, VW, 1.5, n ? '#0a2f6b' : '#1565c0');    // lane line on the bottom
      for (const y of [33, 50]) for (let x = from(-sc, 3), i = 0; x < X1; x += 3, i++) {
        const col = wrap(Math.round((x + sc) / 3), 8) < 4 ? '#e53935' : '#fafafa';
        fine(c, x, y, 2.5, 1.5, col); fine(c, x, y + 1, 2.5, HALF, 'rgba(0,0,0,.2)');
      }
    },

    // Skatepark: graffiti wall, fence, ramps and smooth concrete.
    skatepark(c, t, e) {
      const n = e.night;
      sky(c, n, 24);
      sunMoon(c, t, n, 64, 2);
      for (let i = 0, x = X0; x < X1; i++) { const w = 8 + (i * 7) % 9, h = 8 + (i * 13) % 12; rect(c, x, 24 - h, w, h, n ? '#232b45' : '#90a4c0'); for (let wy = 26 - h; wy < 22; wy += 3) for (let wx = x + 1; wx < x + w - 1; wx += 2) if (noise(wx, wy) > (n ? 0.5 : 0.7)) fine(c, wx, wy, 1, 1, n ? '#ffe082' : '#cfd8e6'); x += w; }
      rect(c, X0, 22, VW, 18, n ? '#5a5f66' : '#b0b6bd');                  // concrete wall
      speckle(c, X0, 22, VW, 18, 'rgba(0,0,0,.08)', 0.06, 4);
      const tags = [['#e91e63', 4], ['#00bcd4', 22], ['#ffc107', 50], ['#7c4dff', 66]];
      for (const [col, x] of tags) {                                      // graffiti
        box(c, x, 26, 12, 7, col, { outline: false });
        fine(c, x + 2, 28, 8, 1, '#212121'); fine(c, x + 3, 30, 5, 1, '#fafafa');
      }
      for (let x = from(0, 4); x < X1; x += 4) { line(c, x, 14, x + 4, 22, 'rgba(84,95,105,.6)'); line(c, x + 4, 14, x, 22, 'rgba(84,95,105,.6)'); }
      fine(c, X0, 14, VW, HALF, '#546e7a');
      rect(c, X0, 40, VW, H - 40, n ? '#6d7278' : '#c9ced3');              // ground
      speckle(c, X0, 40, VW, H - 40, 'rgba(0,0,0,.08)', 0.05, 6);
      for (let x = from(0, 16); x < X1; x += 16) fine(c, x, 40, HALF, H - 40, 'rgba(0,0,0,.12)');
      for (const [x0, dir] of [[64, 1], [X0, -1]]) {                    // quarter pipes
        for (let i = 0; i < 24; i++) {
          const k = i / 24, h = Math.round(16 * (1 - Math.cos(k * Math.PI / 2)));
          const x = dir > 0 ? x0 + i : x0 + 23 - i;
          rect(c, x, 46 - h, 1, h, n ? '#7d8389' : '#d6dbe0');
          fine(c, x, 46 - h, 1, HALF, n ? '#9aa0a6' : '#eef1f4');
        }
      }
      rect(c, 64 + 23, 30, 2, 16, '#78909c');
    },

    // Football stadium: crowd, ad boards, striped pitch and a goal.
    pitch(c, t, e) {
      const n = e.night;
      sky(c, n, 12);
      rect(c, X0, 8, VW, 20, n ? '#263238' : '#546e7a');
      crowd(c, t, 9, 4, n, e.cheer);
      for (let x = from(0, 14), i = 0; x < X1; x += 14, i++) {           // ad boards
        rect(c, x, 26, 14, 4, ['#1565c0', '#c62828', '#2e7d32', '#f9a825'][i % 4]);
        fine(c, x + 3, 27.5, 8, 1, 'rgba(255,255,255,.85)');
      }
      grass(c, 30, n, '#4caf50', '#43a047', 8);
      fine(c, X0, 34, VW, HALF, 'rgba(255,255,255,.85)');
      if (n) for (const x of [4, 76]) glow(c, x, 4, 16, '255,255,230', 0.12);
    },

    // Indoor basketball court: bleachers, hardwood, hoop on the right.
    court(c, t, e) {
      const n = e.night;
      rect(c, X0, 0, VW, 34, n ? '#1a2238' : '#2c3e66');
      for (let r = 0; r < 5; r++) fine(c, X0, 8 + r * 4.5, VW, 1, n ? '#26304d' : '#3b5080');
      crowd(c, t, 7, 5, n, e.cheer);
      for (const [x, col] of [[6, '#ef6c00'], [30, '#fdd835'], [54, '#e53935']]) { rect(c, x, 1, 6, 5, col); fine(c, x + 1, 2, 4, 1, 'rgba(255,255,255,.6)'); }
      rect(c, X0, 34, VW, H - 34, '#d9a066');                               // hardwood
      for (let y = 34; y < H; y += 2) fine(c, X0, y, VW, HALF, '#c98f55');
      for (let x = from(0, 6); x < X1; x += 6) fine(c, x, 34, HALF, H - 34, 'rgba(120,70,30,.25)');
      fade(c, X0, 34, VW, 6, 'rgba(255,255,255,A)', 0.25);
      fine(c, 54, 38, 34, 1, '#e65100'); fine(c, 54, 38, 1, 18, '#e65100');   // the key
      fine(c, 55, 39, 33, 17, 'rgba(230,81,0,.25)');
      rect(c, 80, 6, 2, 40, '#455a64');                                    // pole + backboard + rim + net
      box(c, 66, 4, 14, 10, '#fafafa'); fine(c, 70, 8, 6, 4, 'rgba(0,0,0,0)'); fine(c, 70, 7.5, 6, HALF, '#e53935'); fine(c, 70, 7.5, HALF, 4, '#e53935'); fine(c, 75.5, 7.5, HALF, 4, '#e53935');
      fine(c, 65, 14, 9, 1, '#ff6f00');
      const sw = e.swish || 0;
      for (let i = 0; i < 4; i++) line(c, 65.5 + i * 2.5, 15, 66.5 + i * 2 + sw * (i - 1.5) * 0.4, 20 + sw, 'rgba(255,255,255,.9)');
    },

    // Tennis: windscreen fence, trees above it, blue hard court with the net.
    tennis(c, t, e) {
      const n = e.night;
      sky(c, n, 16); sunMoon(c, t, n, 4, 2);
      for (let i = 0; i < 6; i++) tree(c, i * 18 - 12, -6, n);
      rect(c, X0, 14, VW, 18, n ? '#123320' : '#1b5e20');
      for (let x = from(0, 3); x < X1; x += 3) { line(c, x, 14, x + 3, 32, 'rgba(0,0,0,.2)'); }
      fine(c, X0, 14, VW, 1, '#2e7d32');
      rect(c, X0, 32, VW, H - 32, n ? '#2d4f2a' : '#5d9b4a');
      rect(c, X0, 34, VW, H - 34, n ? '#1c3a66' : '#2f6fbf');
      fine(c, X0, 34, VW, HALF, '#fafafa'); fine(c, X0, 52, VW, HALF, '#fafafa');
      fine(c, 4, 34, HALF, 18, '#fafafa');
      rect(c, 61, 26, 1, 16, '#37474f');                                   // net
      for (let y = 30; y < 42; y += 1.5) fine(c, 61.5, y, 2, HALF, 'rgba(250,250,250,.6)');
      fine(c, 61, 29.5, 3, 1, '#fafafa');
    },

    // Beach: sea with glints, sand, a palm and the volleyball net.
    beach(c, t, e) {
      const n = e.night;
      sky(c, n, 26); sunMoon(c, t, n, 62, 2); clouds(c, t, n, 0, 3, 2);
      rect(c, X0, 24, VW, 10, n ? '#123a6b' : '#1e88e5');
      fine(c, X0, 24, VW, 1, n ? '#1a4a85' : '#64b5f6');
      for (let i = 0; i < 16; i++) { const x = wrap(i * 13 + t * 0.004 * (i % 3 + 1), VW) + X0, y = 25.5 + (i * 7) % 8; fine(c, x, y, 2.5, HALF, 'rgba(255,255,255,.55)'); }
      for (let x = X0; x < X1; x++) { const y = 33 + Math.sin(x / 5 + t / 500) * 0.8; fine(c, x, y, 1, 1.5, 'rgba(255,255,255,.8)'); }
      sand(c, 34, n);
      line(c, 4, 46, 9, 12, n ? '#4e3a2a' : '#8d6e63'); line(c, 5, 46, 10, 12, n ? '#4e3a2a' : '#8d6e63');   // palm
      for (const [dx, dy] of [[-9, 3], [8, 4], [-6, -3], [7, -2], [0, -5]]) line(c, 9.5, 12, 9.5 + dx, 12 + dy, n ? '#1d4d29' : '#388e3c');
      for (const x of [58, 86]) rect(c, x, 22, 1, 24, '#eceff1');           // volleyball net
      fine(c, 58, 22, 29, 1, '#fafafa');
      for (let y = 23; y < 28; y += 1.25) fine(c, 58.5, y, 28, HALF, 'rgba(33,33,33,.45)');
      for (let x = 59; x < 86; x += 1.5) fine(c, x, 23, HALF, 5, 'rgba(33,33,33,.35)');
    },

    // Out at sea: a big wave rolling toward the shore, foam on its lip.
    surf(c, t, e) {
      const n = e.night, sc = t * (e.speed || 0);
      sky(c, n, 20, ['#64b5f6', '#7ec3f5', '#9ed2f5', '#bfe2f7'], NIGHT); sunMoon(c, t, n, 8, 2); clouds(c, t, n, 0, 2, 2);
      rect(c, X0, 18, VW, 6, n ? '#123a6b' : '#1976d2');
      for (let x = X0; x < X1; x++) {
        const hx = x + sc, crest = 22 + Math.round(Math.sin(hx / 13) * 3 + Math.sin(hx / 5) * 0.8);
        rect(c, x, crest, 1, H - crest, n ? '#0f4c5c' : '#0097a7');
        fine(c, x, crest + 3, 1, 6, n ? '#13606f' : '#26c6da');
        fine(c, x, crest + 9, 1, H, n ? '#0b3a47' : '#00838f');
        fine(c, x, crest, 1, 1.5, '#e0f7fa');
        if (Math.sin(hx / 13) > 0.7) fine(c, x, crest - 1, 1, 1.5, 'rgba(255,255,255,.9)');
      }
      for (let i = 0; i < 10; i++) { const x = wrap(i * 11 - sc * 1.3, VW) + X0, y = 34 + (i * 7) % 18; fine(c, x, y, 3, HALF, 'rgba(255,255,255,.35)'); }
    },

    // Snowy slope: white peaks, snowy pines, a chairlift, falling snow.
    snow(c, t, e) {
      const n = e.night, sp = e.speed || 0;
      sky(c, n, 30, ['#9fd0f5', '#b3daf7', '#c6e3f8', '#d8ecfa'], NIGHT);
      range(c, t, sp * 0.1, 26, 16, n ? '#3a4766' : '#9eb3cc', 40, 1, 18, n ? '#33405c' : '#8ea4bf');
      range(c, t, sp * 0.25, 34, 10, n ? '#5b6a88' : '#dfe8f2', 42, 4, 40);
      line(c, X0, 10, X1, 2, '#37474f');                                   // chairlift cable
      for (let i = 0; i < 3; i++) {
        const x = wrap(t * 0.006 + i * 34, VW + 10) - 5 + X0, y = 10 - (x - X0) * 8 / VW;
        fine(c, x, y, HALF, 3, '#37474f'); box(c, x - 2, y + 3, 5, 3, '#e53935');
      }
      rect(c, X0, 38, VW, H - 38, n ? '#cdd6e6' : '#f5f9fc');
      for (let x = X0; x < X1; x += 2) fine(c, x, 38 + Math.sin(x / 7) * 0.8, 2, 1, n ? '#b9c4d8' : '#e3edf6');
      for (let i = 0; i < 6; i++) { const x = wrap(i * 19 - t * sp * 0.7, VW + 16) - 8 + X0; pine(c, x, 22 + (i % 2) * 2, n, true); }
      for (let i = 0; i < 10; i++) { const x = wrap(i * 23 - t * sp, VW + 4) + X0; fine(c, x, 42 + (i * 5) % 12, 4, HALF, n ? '#aab6cc' : '#dce8f3'); }
      for (let i = 0; i < 26; i++) {                                     // snowflakes
        const x = wrap(i * 29 + Math.sin(t / 900 + i) * 3 - t * sp * 0.4, VW) + X0, y = wrap(i * 17 + t * 0.012, H);
        fine(c, x, y, HALF, HALF, '#ffffff');
      }
    },

    // Boxing ring under a spotlight; dark crowd behind the ropes.
    ring(c, t, e) {
      rect(c, X0, 0, VW, H, '#14121c');
      crowd(c, t, 8, 5, true);
      glow(c, 40, 14, 30, '255,248,220', 0.12);
      c.fillStyle = 'rgba(255,248,220,.08)'; c.beginPath(); c.moveTo(34, -2); c.lineTo(46, -2); c.lineTo(66, 46); c.lineTo(14, 46); c.fill();
      rect(c, X0, 40, VW, H - 40, '#cfd8dc'); fine(c, X0, 40, VW, HALF, '#eceff1');
      rect(c, X0, 46, VW, H - 46, '#b71c1c'); fine(c, X0, 46, VW, HALF, '#e53935');
      fine(c, 30, 42, 20, 3, 'rgba(183,28,28,.25)');
      for (const x of [3, 75]) box(c, x, 14, 3, 28, '#37474f', { glint: true });
      for (const [y, col] of [[20, '#e53935'], [27, '#fafafa'], [34, '#1e88e5']]) { fine(c, X0, y, VW, 1, col); fine(c, X0, y + 1, VW, HALF, 'rgba(0,0,0,.3)'); }
    },

    // Dojo: wooden walls, paper windows, a banner, staffs on a rack, tatami.
    dojo(c, t, e) {
      const n = e.night;
      rect(c, X0, 0, VW, 40, n ? '#4a3626' : '#c49a6c');
      for (let x = from(0, 4); x < X1; x += 4) fine(c, x, 0, HALF, 40, n ? '#3d2c1f' : '#a97f55');
      for (const x of [2, 62]) { box(c, x, 6, 16, 20, '#5d4037'); fine(c, x + 1, 7, 14, 18, n ? '#3e4a5a' : '#fff8e1'); for (let y = 11; y < 25; y += 5) fine(c, x + 1, y, 14, HALF, '#8d6e63'); fine(c, x + 7.5, 7, HALF, 18, '#8d6e63'); }
      box(c, 33, 2, 14, 16, '#f5f5f5'); fine(c, 33, 2, 14, 1, '#5d4037');   // banner with a brush mark
      line(c, 37, 6, 43, 6, '#212121'); line(c, 40, 5, 40, 14, '#212121'); line(c, 37, 10, 43, 12, '#212121'); ring(c, 40, 10, 2.2, 'rgba(198,40,40,.8)');
      fine(c, 22, 10, 1, 26, '#5d4037'); fine(c, 26, 12, 1, 24, '#6d4c41'); fine(c, 20, 30, 9, 1.5, '#4e342e');  // staffs
      rect(c, X0, 40, VW, H - 40, n ? '#7d8a5a' : '#cfd69a');
      for (let x = from(0, 20); x < X1; x += 20) fine(c, x, 40, 1, H - 40, n ? '#4d5636' : '#6b7a3a');
      for (let y = 48; y < H; y += 8) fine(c, X0, y, VW, 1, n ? '#4d5636' : '#6b7a3a');
      fine(c, X0, 40, VW, 1, '#3e2723');
    },

    // Country road: hills, fields, fence posts and a dashed centre line.
    road(c, t, e) {
      const n = e.night, sp = e.speed || 0;
      sky(c, n, 30); sunMoon(c, t, n, 66, 2); clouds(c, t, n, sp, 3, 3);
      range(c, t, sp * 0.1, 30, 8, n ? '#26442e' : '#8bc581', 40, 3);
      for (let x = X0; x < X1; x += 6) { const k = noise(Math.floor((x + t * sp * 0.4) / 6)); rect(c, x, 30, 6, 6, n ? '#2a3d22' : k > 0.5 ? '#c0ca33' : '#9ccc65'); }
      for (let x = from(-t * sp * 0.4, 6); x < X1; x += 6) fine(c, x, 30, HALF, 6, 'rgba(0,0,0,.08)');
      grass(c, 36, n, '#6abf4b', '#6abf4b');
      for (let i = 0; i < 9; i++) { const x = wrap(i * 11 - t * sp * 0.9, VW + 4) - 2 + X0; rect(c, x, 33, 1, 6, n ? '#4e3a2a' : '#8d6e63'); }
      fine(c, X0, 34.5, VW, HALF, n ? '#4e3a2a' : '#a1887f'); fine(c, X0, 36.5, VW, HALF, n ? '#4e3a2a' : '#a1887f');
      rect(c, X0, 41, VW, H - 41, n ? '#2b2b30' : '#5f6368');
      fine(c, X0, 41, VW, 1, n ? '#3a3a40' : '#8a8e93');
      for (let x = from(-t * sp, 12); x < X1; x += 12) fine(c, x, 50, 6, 1, '#fdd835');
      speckle(c, X0, 41, VW, H - 41, 'rgba(255,255,255,.08)', 0.04, 2);
    },

    // Mountain trail: three layers of peaks, a pine forest, a rocky path.
    trail(c, t, e) {
      const n = e.night, sp = e.speed || 0;
      sky(c, n, 30); sunMoon(c, t, n, 6, 3); clouds(c, t, n, sp, 2, 2);
      range(c, t, sp * 0.05, 22, 16, n ? '#2b3656' : '#8fa6c7', 36, 1, 12, n ? '#253050' : '#7f97ba');
      range(c, t, sp * 0.15, 30, 10, n ? '#1f3a2e' : '#5f8f72', 40, 6, null, n ? '#1b3329' : '#567f66');
      for (let i = 0; i < 9; i++) { const x = wrap(i * 13 - t * sp * 0.5, VW + 16) - 8 + X0; pine(c, x, 14 + (i % 3) * 2, n, false); }
      rect(c, X0, 40, VW, H - 40, n ? '#3d3428' : '#8d7155');
      speckle(c, X0, 40, VW, H - 40, 'rgba(0,0,0,.15)', 0.06, 5);
      fine(c, X0, 40, VW, 1, n ? '#2f4a2a' : '#6a9b4f');
      for (let i = 0; i < 8; i++) { const x = wrap(i * 13 - t * sp, VW + 8) - 4 + X0; box(c, x, 44 + (i % 3) * 3, 3 + (i % 2), 2, n ? '#5a5048' : '#a1968a', { outline: false }); }
      for (let i = 0; i < 7; i++) { const x = wrap(i * 15 + 6 - t * sp, VW + 6) - 3 + X0; fine(c, x, 39, 1, 1, ['#f06292', '#ffd54f', '#ba68c8', '#fff'][i % 4]); fine(c, x + HALF / 2, 40, HALF, 1, '#4e9a35'); }
    },

    // Mountain lake: peaks and their reflection, a pine shore, calm water.
    lake(c, t, e) {
      const n = e.night;
      sky(c, n, 24); sunMoon(c, t, n, 64, 1); clouds(c, t, n, 0, 2, 2);
      range(c, 0, 0, 22, 14, n ? '#2b3656' : '#8fa6c7', 27, 2, 12);
      for (let i = 0; i < 12; i++) pine(c, i * 8 - 10, 13 + (i % 2), n, false);
      rect(c, X0, 27, VW, H - 27, n ? '#14284a' : '#3f8fd0');
      for (let x = X0; x < X1; x++) {                                    // the peaks, upside down in the water
        const hx = x + 100, y = Math.round(22 - 14 * (0.55 + 0.3 * Math.sin(hx / 11) + 0.15 * Math.sin(hx / 4.1 + 2)));
        fine(c, x, 27, 1, (22 - y) * 0.8, n ? 'rgba(60,80,130,.35)' : 'rgba(170,195,225,.45)');
      }
      fade(c, X0, 27, VW, 3, 'rgba(0,0,0,A)', 0.2);
      for (let i = 0; i < 18; i++) { const x = wrap(i * 17 + t * 0.003 * ((i % 3) + 1), VW) + X0, y = 29 + (i * 5) % 26; fine(c, x, y, 3 + (i % 3), HALF, 'rgba(255,255,255,.3)'); }
      for (let x = X0; x < 4; x += 1.5) { const h = 6 + noise(x) * 6; line(c, x, 47, x + Math.sin(t / 700 + x) * 0.8, 47 - h, n ? '#1d3a22' : '#558b2f'); }
    },

    // Ballpark: outfield wall with a scoreboard, grass, a dirt infield.
    diamond(c, t, e) {
      const n = e.night;
      sky(c, n, 18); clouds(c, t, n, 0, 2, 2);
      rect(c, X0, 14, VW, 14, n ? '#1b3d25' : '#2e7d32');
      fine(c, X0, 14, VW, 1, '#fdd835');
      box(c, 8, 2, 22, 13, '#263238');                                     // scoreboard
      for (let i = 0; i < 6; i++) fine(c, 10 + i * 3, 5, 2, 2, every(t + i * 200, 600) ? '#ffca28' : '#5d4037');
      fine(c, 10, 9, 18, 3, '#37474f'); fine(c, 12, 10, 4, 1, '#ffca28'); fine(c, 22, 10, 4, 1, '#ffca28');
      if (n) for (const x of [56, 76]) { rect(c, x, 0, 1, 14, '#455a64'); fine(c, x - 3, 0, 7, 2, '#fffde7'); glow(c, x, 1, 12, '255,255,230', 0.12); }
      grass(c, 28, n, '#5cb848', '#55ad42', 7);
      rect(c, X0, 38, VW, H - 38, n ? '#6b5038' : '#c8955c');
      speckle(c, X0, 38, VW, H - 38, 'rgba(0,0,0,.1)', 0.06, 7);
      fine(c, X0, 38, VW, HALF, n ? '#7d6044' : '#d9a66b');
      line(c, X0, 54, 60, 38, 'rgba(255,255,255,.9)');
      box(c, 44, 46.5, 6, 2, '#fafafa');
    },

    // Golf course: tree line, rolling fairway, a bunker and the flag on the green.
    golf(c, t, e) {
      const n = e.night;
      sky(c, n, 26); sunMoon(c, t, n, 6, 2); clouds(c, t, n, 0, 3, 2);
      for (let i = 0; i < 7; i++) tree(c, i * 15 - 12, -2 + (i % 2) * 2, n);
      for (let x = X0; x < X1; x++) { const y = 30 + Math.round(Math.sin(x / 14) * 1.5); rect(c, x, y, 1, H - y, n ? '#2a5326' : '#7cc95b'); }
      for (let x = from(0, 12); x < X1; x += 24) fine(c, x, 34, 12, H - 34, n ? '#27502a' : '#72bf52');
      for (let x = X0; x < X1; x++) fine(c, x, 30 + Math.round(Math.sin(x / 14) * 1.5), 1, HALF, n ? '#3f7039' : '#9be07a');
      for (let i = 0; i < 22; i++) { const k = i / 22, w = Math.sin(k * Math.PI) * 6; fine(c, 56 + i * 0.9, 31, HALF, 0.5 + w * 0.25, '#000'); }
      for (let i = 0; i < 28; i++) { const x = 52 + i, h = Math.sin(i / 28 * Math.PI) * 2.5; fine(c, x, 31 - h * 0.2, 1, h, n ? '#2f6b2a' : '#8fe06b'); }   // the green
      rect(c, 68, 18, HALF, 13, '#eceff1');
      const fl = every(t, 300);
      fine(c, 68.5, 18, 5 - fl, 2, '#e53935'); fine(c, 68.5, 20, 4 + fl, 1, '#c62828');
      for (let i = 0; i < 30; i++) { const x = 6 + i, h = Math.sin(i / 30 * Math.PI) * 3; fine(c, x, 49 - h, 1, h + 1, n ? '#8a7a55' : '#f1dfa7'); }   // bunker
    },

    // Disco: light-up floor, mirror ball, coloured beams, speakers.
    dance(c, t, e) {
      rect(c, X0, 0, VW, 38, '#1c1030');
      const beams = ['rgba(255,64,129,.12)', 'rgba(64,196,255,.12)', 'rgba(255,215,64,.12)'];
      for (let i = 0; i < 3; i++) {
        const a = Math.sin(t / 1500 + i * 2) * 0.6;
        c.fillStyle = beams[i]; c.beginPath(); c.moveTo(40, 5); c.lineTo(40 + Math.sin(a - 0.15) * 70, 5 + Math.cos(a - 0.15) * 60); c.lineTo(40 + Math.sin(a + 0.15) * 70, 5 + Math.cos(a + 0.15) * 60); c.fill();
      }
      rect(c, 40, 0, HALF, 2, '#9e9e9e');
      for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) { const dx = x - 2.5, dy = y - 2.5; if (dx * dx + dy * dy > 7.5) continue; fine(c, 37.5 + x, 2 + y, 1, 1, noise(x + every(t, 200, 9), y) > 0.5 ? '#eceff1' : '#90a4ae'); }
      for (let i = 0; i < 10; i++) { const x = (i * 29 + every(t, 300, 7) * 11) % VW + X0, y = (i * 13) % 34 + 2; fine(c, x, y, 1, 1, '#ffffff'); }
      for (const x of [0, 70]) { box(c, x, 22, 10, 18, '#212121'); ring(c, x + 5, 28, 2.5, '#616161'); ring(c, x + 5, 35, 1.8, '#616161'); }
      const cols = ['#ff4081', '#40c4ff', '#ffd740', '#69f0ae', '#b388ff'];
      for (let y = 38; y < H; y += 4) for (let x = from(0, 8); x < X1; x += 8) {
        const on = wrap(Math.floor(x / 8) + Math.floor(y / 4) + every(t, 400, 5), 5);
        fine(c, x, y, 8, 4, on < 2 ? cols[on + wrap(Math.floor(t / 400), 3)] : '#2a1845');
        fine(c, x, y, 8, HALF, 'rgba(0,0,0,.35)'); fine(c, x, y, HALF, 4, 'rgba(0,0,0,.35)');
      }
    },

    // Bowling alley: lanes running away from us, pins at the end, a neon wall.
    bowling(c, t, e) {
      rect(c, X0, 0, VW, H, '#1d1a2e');
      for (let x = from(0, 30), i = 0; x < X1; x += 30, i++) fine(c, x + 10, 4, 10, 4, ['#ff4081', '#40c4ff', '#ffd740', '#69f0ae'][i % 4]);
      fine(c, X0, 10, VW, 14, '#121020');
      const lane = (y) => { const k = (y - 20) / 36; return [lerp(47, 14, k), lerp(53, 86, k)]; };   // same lane as the SpriteCook picture
      for (let y = 20; y < H; y++) {
        const [l, r] = lane(y);
        fine(c, l - (r - l) * 0.12, y, (r - l) * 1.24, 1, '#3a3a48');      // gutters
        fine(c, l, y, r - l, 1, y < 26 ? '#e6c48a' : '#d9a066');
        if (y % 3 === 0) fine(c, l, y, r - l, HALF, 'rgba(120,70,30,.2)');
      }
      fade(c, 20, 24, 60, 10, 'rgba(0,0,0,A)', 0.35);
      for (let i = 0; i < 5; i++) { const y = 40, [l, r] = lane(y); fine(c, l + (r - l) * (0.2 + i * 0.15), y, 1, 1.5, '#5d4037'); }
      const down = e.pinsDown || 0;
      const pins = [[50, 20.5], [48.5, 19.5], [51.5, 19.5], [47, 18.5], [50, 18.5], [53, 18.5]];
      pins.forEach(([x, y], i) => {
        const off = down * (i - 2.5) * 2, up = down * (3 + i % 3);
        fine(c, x + off, y - up, 1, 3, '#fafafa'); fine(c, x + off, y + 0.5 - up, 1, HALF, '#e53935');
      });
      box(c, X0, 34, 14, 12, '#37474f'); fine(c, X0 + 2, 36, 10, 3, '#263238');   // ball return
      for (const [x, col] of [[X0 + 3, '#7b1fa2'], [X0 + 7, '#1565c0']]) { fine(c, x, 34.5, 3, 2.5, col); fine(c, x + HALF, 35, HALF, HALF, 'rgba(255,255,255,.7)'); }
    },

    // Archery range: a meadow, tree line, a target on a straw bale.
    range(c, t, e) {
      const n = e.night;
      if (!e.front) {                                                   // e.front: over the SpriteCook picture, only the target
        sky(c, n, 28); sunMoon(c, t, n, 4, 2); clouds(c, t, n, 0, 3, 2);
        for (let i = 0; i < 7; i++) tree(c, i * 15 - 10, 0, n);
        grass(c, 30, n, '#6abf4b', '#63b544', 12);
      }
      box(c, 62, 34, 16, 10, '#e0c068');                                    // straw bale + stand
      for (let y = 35; y < 43; y += 2) fine(c, 63, y, 14, HALF, '#b99a40');
      const wob = e.wobble || 0;
      const tx = 70 + wob, ty = 26;
      for (const [r, col] of [[8, '#fafafa'], [6.5, '#212121'], [5, '#1e88e5'], [3.5, '#e53935'], [2, '#fdd835']]) {
        for (let y = -r; y < r; y += HALF) { const w = Math.sqrt(Math.max(0, r * r - y * y)) * 0.45; fine(c, tx - w, ty + y, w * 2, HALF, col); }
      }
      fine(c, 68, 34, 1, 2, '#5d4037'); fine(c, 72, 34, 1, 2, '#5d4037');
    },

    // Ice rink: arena seats, dasher boards with ads, shiny ice.
    rink(c, t, e) {
      rect(c, X0, 0, VW, 30, '#1f2a44');
      for (let r = 0; r < 5; r++) fine(c, X0, 6 + r * 4.5, VW, 1, '#2c3a5c');
      crowd(c, t, 5, 5, false);
      fade(c, X0, 0, VW, 12, 'rgba(0,0,0,A)', 0.4);
      rect(c, X0, 28, VW, 7, '#fafafa');
      for (let x = from(0, 16), i = 0; x < X1; x += 16, i++) { fine(c, x + 2, 29.5, 12, 4, ['#1565c0', '#c62828', '#00897b', '#f9a825'][i % 4]); fine(c, x + 4, 31, 8, 1, '#fff'); }
      fine(c, X0, 34, VW, 1, '#fdd835');
      rect(c, X0, 35, VW, H - 35, '#e6f2fb');
      fine(c, X0, 41, VW, 1, 'rgba(198,40,40,.5)');
      fine(c, X0, 49, VW, 1, 'rgba(30,136,229,.45)');
      for (let i = 0; i < 14; i++) { const x = (i * 29) % VW + X0, y = 36 + (i * 7) % 18; line(c, x, y, x + 6 + (i % 4), y + (i % 3) - 1, 'rgba(160,190,215,.6)'); }
      for (const x of [10, 40, 70]) fine(c, x - 4, 36, 10, 18, 'rgba(255,255,255,.25)');
    },

    // Back garden: wooden fence, flower bed, sunflowers, lawn.
    garden(c, t, e) {
      const n = e.night;
      sky(c, n, 24); sunMoon(c, t, n, 60, 2); clouds(c, t, n, 0, 3, 2);
      for (let x = from(0, 5); x < X1; x += 5) { box(c, x, 18, 4.5, 20, n ? '#6d5038' : '#c49a6c', { outline: false }); fine(c, x + 1.5, 17, 1.5, 1, n ? '#6d5038' : '#c49a6c'); fine(c, x + 4.5, 18, HALF, 20, n ? '#4e3a28' : '#8d6e4a'); }
      fine(c, X0, 22, VW, 1, n ? '#5a4230' : '#a77f55'); fine(c, X0, 32, VW, 1, n ? '#5a4230' : '#a77f55');
      for (const x of [6, 70]) {                                          // sunflowers
        const sw = Math.sin(t / 900 + x) * 0.8;
        line(c, x, 38, x + sw, 16, '#558b2f');
        fine(c, x + sw - 3, 13, 7, 7, '#fdd835'); fine(c, x + sw - 1.5, 14.5, 4, 4, '#6d4c41');
        fine(c, x - 3, 26, 3, 1.5, '#689f38');
      }
      rect(c, X0, 38, VW, 7, n ? '#3e2a1e' : '#6d4c41');                  // soil + flowers
      speckle(c, X0, 38, VW, 7, 'rgba(0,0,0,.2)', 0.08, 8);
      const fl = ['#e53935', '#ec407a', '#ffb300', '#ab47bc', '#fafafa', '#42a5f5'];
      for (let i = 0; i < 16; i++) {
        const x = X0 + 3 + i * 6, h = 3 + (i * 5) % 4, sw = Math.sin(t / 700 + i) * 0.5, grow = e.grow != null ? e.grow : 1;
        line(c, x, 38, x + sw, 38 - h * grow, '#43a047');
        fine(c, x + sw - 1, 37 - h * grow, 2.5, 2, fl[i % fl.length]); fine(c, x + sw - 0.25, 37.5 - h * grow, 1, 1, '#ffeb3b');
      }
      grass(c, 45, n, '#7cc95b', '#74c053', 9);
      for (let i = 0; i < 2; i++) {                                       // butterflies
        const x = wrap(t * 0.006 + i * 50, VW) + X0, y = 12 + Math.sin(t / 300 + i * 3) * 4 + i * 6, w = every(t + i * 90, 140);
        fine(c, x, y, 1, 1, '#37474f'); fine(c, x - 1.5, y - w * 0.5, 1.5, 1.5 - w * 0.5, ['#ff7043', '#7e57c2'][i]); fine(c, x + 1, y - w * 0.5, 1.5, 1.5 - w * 0.5, ['#ff7043', '#7e57c2'][i]);
      }
    },

    // City street at golden hour (blue hour at night): towers, lit windows, a lamp post.
    city(c, t, e) {
      const n = e.night;
      sky(c, n, 36, ['#ff8a65', '#ffab70', '#ffc680', '#ffd89a', '#ffe8b8', '#fff1d0'], ['#1a1f4a', '#262a5c', '#33346a', '#433f78', '#574a82', '#6b5590']);
      glow(c, 52, 30, 16, n ? '255,200,150' : '255,236,170', 0.18);
      for (let i = 0, x = X0; x < X1; i++) {
        const w = 9 + (i * 7) % 8, h = 18 + (i * 13) % 16, y = 40 - h;
        rect(c, x, y, w, h, n ? '#20203a' : ['#7e6a8a', '#8a7393', '#6f5d7e'][i % 3]);
        fine(c, x, y, w, HALF, n ? '#2c2c4a' : '#a28fae');
        for (let wy = y + 2; wy < 38; wy += 3) for (let wx = x + 1.5; wx < x + w - 1.5; wx += 2.5) {
          const lit = noise(wx, wy) > (n ? 0.45 : 0.75);
          fine(c, wx, wy, 1.5, 1.5, lit ? (n ? '#ffd54f' : '#ffe9a8') : (n ? '#2a2a48' : '#5e4e6c'));
        }
        x += w + 1;
      }
      rect(c, X0, 40, VW, H - 40, n ? '#3a3a4a' : '#bcaaa4');                 // sidewalk
      for (let x = from(0, 8); x < X1; x += 8) fine(c, x, 40, HALF, H - 40, 'rgba(0,0,0,.12)');
      for (let y = 44; y < H; y += 4) fine(c, X0, y, VW, HALF, 'rgba(0,0,0,.1)');
      fine(c, X0, 40, VW, 1, n ? '#4a4a5c' : '#d7ccc8');
      rect(c, 70, 14, 1, 32, '#263238'); box(c, 67.5, 12, 6, 3, '#37474f');   // lamp post
      fine(c, 68.5, 14.5, 4, 1, n ? '#fff59d' : '#fff8e1'); if (n) glow(c, 70.5, 16, 10, '255,241,118', 0.2);
    },

    // Concert stage: red curtains, spotlights, footlights on a wooden floor.
    stage(c, t, e) {
      rect(c, X0, 0, VW, 40, '#120c18');
      for (let i = 0; i < 2; i++) {
        const a = Math.sin(t / 1800 + i * 3) * 0.25, x0 = i ? 64 : 16;
        c.fillStyle = i ? 'rgba(255,224,130,.10)' : 'rgba(129,212,250,.10)'; c.beginPath(); c.moveTo(x0, -2); c.lineTo(40 + a * 40 - 12, 46); c.lineTo(40 + a * 40 + 12, 46); c.fill();
      }
      glow(c, 40, 34, 18, '255,240,200', 0.12);
      for (const [x0, dir] of [[X0, 1], [X1 - 16, -1]]) {
        rect(c, x0, 0, 16, 40, '#8e1b1b');
        for (let x = 0; x < 16; x += 3) { fine(c, x0 + x, 0, 1, 40, '#b71c1c'); fine(c, x0 + x + 2, 0, HALF, 40, '#5d0f0f'); }
      }
      rect(c, X0, 0, VW, 4, '#7a1414'); for (let x = from(0, 6); x < X1; x += 6) fine(c, x, 4, 6, 1.5, '#5d0f0f');
      planks(c, 40, '#8d5a36', '#6d4128', 14);
      for (let x = from(2, 8); x < X1; x += 8) { fine(c, x, 45, 3, 1, '#fff59d'); glow(c, x + 1.5, 45, 4, '255,241,118', 0.12); }
    },

    // Bakery: cream tiles, bread on shelves, a brick oven glowing on the right.
    bakery(c, t, e) {
      const n = e.night;
      rect(c, X0, 0, VW, 36, n ? '#5c5446' : '#f6ead2');
      for (let y = 0; y < 36; y += 4) for (let x = from((y / 4) % 2 ? 2 : 0, 4); x < X1; x += 4) fine(c, x, y, HALF, 4, 'rgba(0,0,0,.05)');
      for (let y = 4; y < 36; y += 4) fine(c, X0, y, VW, HALF, 'rgba(0,0,0,.05)');
      for (const y of [8, 18]) {                                          // bread shelves
        fine(c, 2, y + 4, 30, 1.5, '#8d5a36');
        for (let i = 0; i < 5; i++) { const x = 3 + i * 6; box(c, x, y, 5, 4, ['#c98a3c', '#b5762e', '#d9a25a'][i % 3]); fine(c, x + 1, y + 1.5, 3, HALF, 'rgba(255,255,255,.35)'); }
      }
      bricks(c, 58, 6, 28, 34, '#a1553a', '#7a3f2a');                    // oven
      for (let i = 0; i < 9; i++) { const k = i / 8, w = Math.sin(k * Math.PI) * 8; fine(c, 72 - w, 18 + i * 1.5, w * 2, 1.5, '#2b1a14'); }
      const fl = every(t, 120, 3);
      for (let i = 0; i < 5; i++) fine(c, 66 + i * 2.5, 28 - ((i + fl) % 3), 2, 3 + ((i + fl) % 3), ['#ffca28', '#ff7043', '#ffb300'][(i + fl) % 3]);
      glow(c, 72, 26, 10, '255,160,60', 0.18);
      rect(c, X0, 36, VW, H - 36, n ? '#4e3a2a' : '#8d6748');
      for (let x = from(0, 10); x < X1; x += 10) fine(c, x, 36, HALF, H - 36, 'rgba(0,0,0,.15)');
    },

    // Gaming room: dark walls, an RGB light strip, posters, a monitor with a game on it.
    gameroom(c, t, e) {
      rect(c, X0, 0, VW, 40, '#161a2e');
      const hue = (t / 20) % 360;
      for (let x = X0; x < X1; x += 2) fine(c, x, 2, 2, 1, `hsl(${(hue + x * 4) % 360} 90% 60%)`);
      fade(c, X0, 3, VW, 6, `hsla(${hue} 90% 60% / A)`, 0.15);
      for (const [x, col] of [[4, '#7c4dff'], [16, '#00e5ff']]) { box(c, x, 8, 10, 13, col); fine(c, x + 2, 10, 6, 6, '#161a2e'); fine(c, x + 3, 17, 4, 1, '#fff'); }
      box(c, 54, 8, 30, 20, '#212121');                                    // monitor
      const s = t / 30;
      fine(c, 55.5, 9.5, 27, 17, '#4fc3f7');
      for (let i = 0; i < 8; i++) { const x = wrap(i * 9 - s, 36) + 52; if (x < 55.5 || x > 80) continue; fine(c, x, 22 - (i % 3) * 3, 3, 1.5, '#8d6e63'); }
      fine(c, 55.5, 24, 27, 2.5, '#66bb6a');
      fine(c, 62, 21 - Math.abs(Math.sin(t / 250)) * 4, 2, 2.5, '#e53935');
      fine(c, 67.5, 28, 3, 6, '#37474f'); fine(c, 63, 34, 12, 1.5, '#37474f');
      rect(c, 50, 35, 38, 2, '#3e2723');                                   // desk
      rect(c, X0, 40, VW, H - 40, '#262a40');
      for (let x = from(0, 12); x < X1; x += 12) fine(c, x, 40, HALF, H - 40, 'rgba(0,0,0,.2)');
      glow(c, 68, 18, 20, '79,195,247', 0.10);
    },

    // Chess club: warm wall, bookshelf, window, a lamp.
    chess(c, t, e) {
      const n = e.night;
      rect(c, X0, 0, VW, 40, n ? '#3b2f2a' : '#d7b98f');
      speckle(c, X0, 0, VW, 40, 'rgba(0,0,0,.05)', 0.05, 2);
      box(c, 2, 4, 22, 34, '#6d4128');
      for (let y = 6; y < 36; y += 8) { fine(c, 3, y + 6, 20, 1, '#4e2e1a'); for (let x = 4; x < 22; x += 2) fine(c, x, y, 1.5, 6 - (x % 3), ['#c62828', '#1565c0', '#2e7d32', '#f9a825', '#6a1b9a'][x % 5]); }
      box(c, 52, 6, 22, 16, '#8d6e63'); fine(c, 53, 7, 20, 14, n ? '#1a2240' : '#bbdefb'); fine(c, 62.75, 7, HALF, 14, '#8d6e63'); fine(c, 53, 13.75, 20, HALF, '#8d6e63');
      if (n) for (let i = 0; i < 5; i++) fine(c, 54 + i * 4, 8 + (i * 3) % 5, HALF, HALF, '#fff');
      rect(c, 40, 0, HALF, 8, '#3e2723'); box(c, 36, 8, 9, 4, '#2e7d32'); glow(c, 40.5, 14, 14, '255,236,179', 0.15);
      planks(c, 40, n ? '#5d4030' : '#a0683f', n ? '#4a3226' : '#87542f', 10);
    },

    // Campsite at dusk: pine silhouettes, a tent, stars coming out.
    campsite(c, t, e) {
      const n = e.night;
      sky(c, false, 36, n ? ['#0f1330', '#161a3e', '#1f2150', '#2c2660', '#3d2c66', '#55316a'] : ['#2c3e75', '#47508a', '#6b5b96', '#a0679a', '#d77f8a', '#f2a06e'], NIGHT);
      stars(c, t, n ? 24 : 10, 18);
      for (let i = 0; i < 12; i++) { const x = i * 9 - 8, h = noise(i) * 6; stamp(c, sprite('pinedusk', PINE, { a: '#141a2e', b: '#1a2238', w: '#141a2e' }), x, 8 - h); }
      rect(c, X0, 38, VW, H - 38, n ? '#1a2416' : '#2f3d24');
      speckle(c, X0, 38, VW, H - 38, 'rgba(0,0,0,.25)', 0.07, 4);
      for (let i = 0; i < 14; i++) {                                     // tent
        const w = i * 1.4;
        fine(c, 12 - w, 24 + i, w * 2, 1, i % 4 === 0 ? '#e65100' : '#ef6c00');
      }
      for (let i = 0; i < 14; i++) fine(c, 12 - i * 0.5, 24 + i, i, 1, '#3e2410');
      line(c, 12, 22, 12, 38, '#5d4037');
    },

    // Pottery studio: plaster wall, shelves of finished pots, a window.
    pottery(c, t, e) {
      const n = e.night;
      rect(c, X0, 0, VW, 40, n ? '#4a4038' : '#e9dccb');
      speckle(c, X0, 0, VW, 40, 'rgba(120,80,40,.06)', 0.06, 3);
      box(c, 56, 4, 24, 16, '#8d6e63'); fine(c, 57, 5, 22, 14, n ? '#1a2240' : '#cfe8fa'); fine(c, 67.75, 5, HALF, 14, '#8d6e63');
      const pots = [['#c0663a', 3, 5], ['#5c8a9e', 4, 4], ['#d9b38c', 3, 6], ['#7a4e2d', 5, 3], ['#9e5c3a', 3, 4]];
      for (const y of [12, 26]) {
        fine(c, 2, y, 46, 1.5, '#6d4128');
        pots.forEach(([col, w, h], i) => { const x = 4 + i * 9 + (y > 20 ? 3 : 0); box(c, x, y - h, w + 2, h, col); fine(c, x + 1, y - h + 1, HALF, h - 2, 'rgba(255,255,255,.3)'); });
      }
      rect(c, X0, 40, VW, H - 40, n ? '#5a4c40' : '#b9a48c');
      speckle(c, X0, 40, VW, H - 40, 'rgba(120,80,40,.2)', 0.06, 9);
    },
  });

  // The band above each room on tall screens (open sky outdoors, a ceiling indoors).
  for (const name of ['cliff', 'skatepark', 'pitch', 'tennis', 'beach', 'surf', 'road', 'trail', 'lake', 'diamond', 'golf', 'range', 'garden']) outdoor(name);
  outdoor('skyfall', skyUp(['#3d8fd6', '#327fc4', '#2a6fb0']));
  outdoor('snow', skyUp(['#9fd0f5', '#8cc4f0', '#79b8eb']));
  outdoor('city', skyUp(['#ff8a65', '#f4796a', '#e56a70'], ['#1a1f4a', '#141840', '#0f1236']));
  outdoor('campsite', skyUp(['#2c3e75', '#24336a', '#1d2a5e'], ['#0f1330', '#0b0f28', '#080b20']));
  indoor('pool', 'tile', '#90a4ae', '#cfd8dc');
  indoor('court', 'concrete', '#1a2238', '#2c3e66');
  indoor('ring', 'concrete', '#0c0a12', '#1c1a24');
  indoor('dojo', 'wood', '#5d4037', '#8d6e63');
  indoor('dance', 'foam', '#120a20', '#2a1845');
  indoor('bowling', 'tile', '#121020', '#1d1a2e');
  indoor('rink', 'concrete', '#141c30', '#1f2a44');
  indoor('stage', 'wood', '#0c0810', '#7a1414');
  indoor('bakery', 'tile', '#d9c7a6', '#c49a6c');
  indoor('gameroom', 'plaster', '#0e1120', '#161a2e');
  indoor('chess', 'wood', '#6d4128', '#8d5a36');
  indoor('pottery', 'wood', '#8d6e63', '#a1887f');
  SCENE_UP.ring = [0, 1]; SCENE_UP.dance = [0, 1];

  /* =====================================================================
   * Animations. Each loops on its own clock; `face` is the animation's default face.
   * ===================================================================== */
  const A = (label, scene, face, draw, extra = {}) => Object.assign({ label, scene, face, draw }, extra);
  const harness = (c, tx, ty) => { fine(c, tx + 1, ty + 5.5, 12, 1.5, '#37474f'); fine(c, tx + 6, ty + 5, 2, 2.5, '#fdd835'); };
  const gloves = (c, x, y, col = '#d32f2f') => { box(c, x - 1.5, y - 1.5, 4, 4, col); fine(c, x - 0.5, y - 0.5, 1, HALF, 'rgba(255,255,255,.5)'); };

  Object.assign(ANIMS, {
    rockclimbing: A('Rock climbing', 'cliff', 'effort', (c, t, face) => {
      // A loop: two reaches up, then a foot slips and he slides back down with a scared face,
      // dangles from one hand shaking, grabs the wall again and gets his breath back, then climbs on.
      const k = phase(t, 4200);
      let lift, mode, q = 0;
      if (k < 0.45) { q = k / 0.45; mode = 'climb'; }
      else if (k < 0.53) { q = (k - 0.45) / 0.08; mode = 'slip'; }
      else if (k < 0.75) { q = (k - 0.53) / 0.22; mode = 'hang'; }
      else if (k < 0.88) { q = (k - 0.75) / 0.13; mode = 'regrip'; }
      else mode = 'rest';
      const r = q * 2, kk = r % 1, side = kk < 0.5, s = arc(side ? kk * 2 : (kk - 0.5) * 2);
      if (mode === 'climb') lift = -4 * Math.floor(r) - 4 * smooth(kk);
      else if (mode === 'slip') lift = -8 + 11 * q * q;               // speeds up as he falls
      else if (mode === 'hang') lift = 3;
      else if (mode === 'regrip') lift = 3 - 3 * smooth(q);
      else lift = 0;
      const scared = mode === 'slip' || mode === 'hang';
      const jx = mode === 'hang' ? snap(Math.sin(t / 32) * 0.8) : 0;    // shaking while he dangles
      const oy = STAND_Y - 4 + snap(lift + (mode === 'climb' ? s : 0)), tx = TX + jx, ty = oy + 14;
      line(c, TX + 6, -20, tx + 6, ty + 6, '#ff7043');                   // rope from above
      // Holds: under his hands and feet while he climbs; while he slips they stay up where he left them.
      const hold = (hx, hy, col) => box(c, hx - 1.5, hy - 0.5, 5, 3, col);
      if (mode === 'climb') {
        const dl = side ? -snap(2 * s) : 2, dr = side ? 2 : -snap(2 * s), fl = side ? 0 : -snap(3 * s), fr = side ? -snap(3 * s) : 0;
        for (const [hx, hy, col] of [[tx - 1, ty - 7 + dl, '#e53935'], [tx + 13, ty - 7 + dr, '#fdd835'], [tx + 1, oy + 25 + fl, '#43a047'], [tx + 9, oy + 25 + fr, '#1e88e5']]) hold(hx, hy, col);
        drawCharacter(c, STAND_X + jx, oy, {
          face, blink: blinkAt(t),
          armL: upL(tx, ty, dl), armR: upR(tx, ty, dr), legL: { dy: fl }, legR: { dy: fr },
        });
      } else {
        const top = STAND_Y - 4 - 8 + 14;                                 // where his hands were when he slipped
        if (mode === 'slip') { hold(TX - 1, top - 7, '#e53935'); hold(TX + 13, top - 5, '#fdd835'); }
        hold(tx - 1, ty - 7, '#e53935');                                  // the one he catches
        if (mode !== 'hang') hold(tx + 13, ty - 7, '#fdd835');
        hold(TX + 1, STAND_Y + 21, '#43a047'); hold(TX + 9, STAND_Y + 21, '#1e88e5');
        const flail = mode === 'slip' ? snap(Math.sin(t / 25) * 2) : 0;
        drawCharacter(c, STAND_X + jx, oy, {
          face: scared ? 'shock' : 'effort', blink: false,
          armL: upL(tx, ty, 0),
          armR: mode === 'hang' ? { x: tx + 13, y: ty + 2 + flail, rot: 120 } : upR(tx, ty, mode === 'slip' ? -2 + flail : 0),
          legL: { dy: scared ? 2 + flail : 0 }, legR: { dy: scared ? 1 - flail : 0 },
        });
        if (scared) for (let i = 0; i < 2; i++) fine(c, tx + 15 + i * 2, oy + 2 + wrap(t / 60 + i * 4, 6), 1, 1.5, '#4fc3f7');   // sweat
        if (mode === 'slip') for (let i = 0; i < 4; i++) fine(c, tx + 2 + i * 3, oy + 28 - q * 6 - i, 1, 1, 'rgba(176,150,120,.8)');   // grit
      }
      harness(c, tx, ty);
      fine(c, tx + 11, ty + 6, 3, 3, '#5d4037');                              // chalk bag
      if (mode === 'rest') for (let i = 0; i < 4; i++) fine(c, tx + 12 + i, ty + 4 - i * 1.5 - (k - 0.88) * 30, 1, 1, 'rgba(255,255,255,.6)');   // chalk puff
    }, { speed: 0 }),

    skydiving: A('Skydiving', 'skyfall', 'shock', (c, t, face) => {
      // Free fall in an arch for a few seconds, then the canopy opens and he drifts.
      // The canopy springs open (overshoots, then settles), yanking him up a few pixels, and
      // swings as a pendulum: he leads, the canopy follows a moment later.
      const k = phase(t, 7000), open = k > 0.55, sway = Math.sin(t / 900), lag = Math.sin((t - 260) / 900);
      if (!open) {
        const wob = snap(Math.sin(t / 160) * 0.5), flap = every(t, 70), x = STAND_X + snap(Math.sin(t / 700) * 3), oy = STAND_Y - 8 + wob, tx = x + 2, ty = oy + 14;
        // Arms and legs buffet in the wind; legs a beat behind the arms.
        drawCharacter(c, x, oy, { face, headDy: flap ? -HALF : 0,
          armL: outL(tx, ty, -2 + wob - (flap ? HALF : 0)), armR: outR(tx, ty, -2 - wob - (flap ? 0 : HALF)),
          legL: { dx: -2, dy: -1 - (flap ? 0 : HALF) }, legR: { dx: 2, dy: -1 - (flap ? HALF : 0) } });
        for (let i = 0; i < 10; i++) { const lx = X0 + (i * 13) % VW, ly = wrap(60 - i * 9 - t * 0.12, 64) - 4; fine(c, lx, ly, HALF, 4 + (i % 3), `rgba(255,255,255,${0.35 + (i % 3) * 0.12})`); }
      } else {
        const o = seg(k, 0.55, 0.68), spring = o >= 1 ? 1 : 1 - Math.exp(-6 * o) * Math.cos(11 * o);   // 0 -> overshoot -> 1
        const yank = snap(Math.exp(-5 * o) * Math.sin(o * 9) * 3);
        const x = STAND_X + snap(sway * 3), oy = STAND_Y - 2 - yank, tx = x + 2, ty = oy + 14;
        const cx = x + 8 + snap(lag * 1.5 - sway * 1.5), cy = oy - 16, g = Math.max(0, spring), w = 15 * g;
        for (let i = -w; i <= w; i += HALF) {
          const h = Math.sqrt(Math.max(0, 1 - (i / Math.max(1, w)) ** 2)) * 6 * Math.min(1.15, g);
          const stripe = wrap(Math.floor((i + 15) / 5), 2);
          fine(c, cx + i, cy - h, HALF, h + 2, stripe ? '#e53935' : '#fdd835');
          fine(c, cx + i, cy - h, HALF, HALF, stripe ? '#ff7961' : '#fff176');                 // lit top edge
          if (i > w * 0.35) fine(c, cx + i, cy - h + 1, HALF, h + 1, 'rgba(0,0,0,.12)');       // shaded side
        }
        fine(c, cx - w, cy + 2, w * 2, HALF, 'rgba(0,0,0,.25)');
        if (g > 0.5) for (const ex of [-w, -w / 2, w / 2, w]) line(c, cx + ex, cy + 2, tx + (ex < 0 ? 1 : 11), ty - 6, 'rgba(255,255,255,.75)');
        const settle = o < 1 ? 'shock' : 'smile';
        drawCharacter(c, x, oy, { face: settle, blink: o >= 1 && blinkAt(t), armL: upL(tx, ty, -1), armR: upR(tx, ty, -1),
          legL: { dy: snap(lag * 0.5) }, legR: { dy: -snap(lag * 0.5) } });
      }
    }, { speed: 0.03 }),

    swimming: A('Swimming', 'pool', 'effort', (c, t, face) => {
      // Front crawl: lying in the water, one arm reaching ahead while the other pulls; legs flutter.
      const k = phase(t, 900), a = k < 0.5, kick = every(t, 150);
      const bob = snap(Math.sin(t / 300) * 0.5);
      turned(c, 42, 34.5 + bob, 90, {
        face, armL: a ? { x: 6 + 2 - 4, y: 16 - 7, rot: 180 } : {}, armR: a ? {} : { x: 6 + 2 + 12, y: 16 - 7, rot: 180 },
        legL: { dy: kick ? -1 : 0 }, legR: { dy: kick ? 0 : -1 },
      });
      fine(c, X0, 37.5, VW, H - 37.5, 'rgba(30,136,229,.45)');                     // water over his lower half
      for (let x = 22; x < 66; x += 2) fine(c, x, 36.5 + Math.sin(x / 2 + t / 120) * 0.5, 2, HALF, 'rgba(255,255,255,.7)');
      for (let i = 0; i < 5; i++) fine(c, 22 - i * 2 - (kick ? 1 : 0), 35 + noise(i, every(t, 150, 9)) * 3, 1.5, 1, 'rgba(255,255,255,.85)');
      const hx = 60 + (a ? 0 : 2);
      for (let i = 0; i < 3; i++) fine(c, hx + i, 34 - i * 0.5 - (k % 0.5) * 4, 1, 1, 'rgba(255,255,255,.8)');
    }, { speed: 0.03 }),

    skateboarding: A('Skateboarding', 'skatepark', 'smile', (c, t, face) => {
      // Rolls back and forth; in the middle of each pass he pops an ollie and the board comes up with him.
      const k = phase(t, 2600), x = STAND_X + snap(Math.sin(k * Math.PI * 2) * 14);
      const pass = (k * 2) % 1, jump = pass > 0.35 && pass < 0.65 ? arc((pass - 0.35) / 0.3) : 0;
      const up = snap(jump * 7), oy = STAND_Y - 2 - up, tx = x + 2, ty = oy + 14, crouch = jump > 0;
      const by = FLOOR - 2 - up, tilt = jump > 0 && jump < 0.6 ? -1 : 0;
      shadow(c, x - 2, 20);
      drawCharacter(c, x, oy + (crouch ? 1 : 0), { face, blink: blinkAt(t),
        legL: crouch ? { grid: 'legSquat', dx: -2 } : { dx: -2 }, legR: crouch ? { grid: 'legSquat', dx: 2 } : { dx: 2 },
        armL: outL(tx, ty, -1 - snap(jump * 2)), armR: outR(tx, ty, 1 - snap(jump * 2)) });
      line(c, x - 3, by + tilt, x + 19, by - tilt, '#5d4037'); line(c, x - 3, by + 0.5 + tilt, x + 19, by + 0.5 - tilt, '#8d6e63');
      fine(c, x - 1, by - HALF + tilt, 18, HALF, '#e53935');
      for (const wx of [x, x + 15]) { fine(c, wx, by + 1, 2, 2, '#fafafa'); fine(c, wx + (every(t, 80) ? 1 : 0), by + 1.5, HALF, HALF, '#9e9e9e'); }
    }),

    football: A('Football', 'pitch', 'smile', (c, t, face) => {
      // Dribble, plant, strike: the ball curls into the top corner and the net bulges.
      // Wind-up (kicking leg swings back, arms open) before the strike sells the power of it;
      // after the goal he jumps with both arms up.
      const k = phase(t, 2400), x = STAND_X - 6 + snap(smooth(seg(k, 0, 0.3)) * 8), tx = x + 2, ty = STAND_Y + 14;
      const windup = k >= 0.3 && k <= 0.35, kick = k > 0.35 && k < 0.47, follow = k >= 0.47 && k < 0.6, party = k > 0.8;
      const step = every(t, 160), hop = party ? snap(arc(seg(k, 0.8, 0.9)) * 3 + arc(seg(k, 0.9, 1)) * 2) : 0;
      const oy = STAND_Y - (kick ? 1 : 0) - hop, ty2 = oy + 14;
      drawCharacter(c, x, oy, { face: party ? 'smile' : 'effort', blink: blinkAt(t), headDx: windup ? -HALF : kick ? HALF : 0,
        legL: { dy: k < 0.3 ? (step ? -1 : 0) : 0 },
        legR: windup ? { dx: -2, dy: -1.5 } : kick ? { dx: 3, dy: -3 } : follow ? { dx: 2, dy: -1.5 } : { dy: k < 0.3 ? (step ? 0 : -1) : 0 },
        armL: party ? upL(tx, ty2, -1) : windup || kick || follow ? outL(tx, ty, -2) : {},
        armR: party ? upR(tx, ty2, -1) : windup || kick || follow ? outR(tx, ty, windup ? -1 : 2) : {} });
      if (kick && k < 0.4) for (let i = 0; i < 5; i++) fine(c, tx + 13 + i * 1.2, FLOOR - 1 - noise(i, 3) * 3 - (k - 0.35) * 40 * noise(i), 1, HALF, i % 2 ? '#7cb342' : '#558b2f');  // turf spray
      // The SpriteCook goal (front post at x 68, crossbar at y 25) is smaller than the drawn one,
      // so the ball's top corner (gx, gy) moves with it.
      const goal = K.propReady('goal'), gx = goal ? 75 : 80, gy = goal ? 28 : 22;
      const bpos = kk => {
        if (kk < 0.4) return [tx + 15, FLOOR - 3.5 - (kk < 0.3 ? Math.abs(Math.sin(t / 160)) : 0)];
        if (kk < 0.75) { const f = (kk - 0.4) / 0.35; return [lerp(tx + 15, gx, f), lerp(FLOOR - 3.5, gy, f) - Math.sin(f * Math.PI) * 10]; }
        return [gx + Math.min(2, (kk - 0.75) * 30), Math.min(gy + (kk - 0.75) * 40, FLOOR - 3.5)];
      };
      const [bx, by] = bpos(k);
      if (k > 0.4 && k < 0.75) for (let i = 1; i <= 3; i++) { const [gx, gy] = bpos(k - i * 0.018); fine(c, gx + 2, gy + 2, 2, 2, `rgba(255,255,255,${0.4 - i * 0.11})`); }  // speed trail
      if (!K.prop(c, 'goal', 68 + 8.25, FLOOR)) {                             // goal (in front of the ball)
        for (const gx of [68, 88]) rect(c, gx, 18, 1, 28, '#fafafa');
        fine(c, 68, 18, 21, 1, '#fafafa');
        const bulge = k > 0.75 && k < 0.9 ? 1.5 : 0;
        for (let y = 19.5; y < 46; y += 2) fine(c, 69, y, 19 + bulge, HALF, 'rgba(255,255,255,.35)');
        for (let gx = 70; gx < 88; gx += 2) fine(c, gx + (bulge && gx > 76 ? bulge : 0), 19, HALF, 27, 'rgba(255,255,255,.35)');
      }
      ball(c, 'soccer', bx, by, k < 0.75 ? FLOOR - 0.5 : null);
    }),

    basketball: A('Basketball', 'court', 'focus', (c, t, face) => {
      // Dribbles a few times, then rises into a jump shot; the ball drops through the net.
      const k = phase(t, 2800), tx = TX, ty = TY;
      if (k < 0.5) {
        const b = Math.abs(Math.sin(t / 220 * Math.PI)), hand = 1 - b;
        drawCharacter(c, STAND_X, STAND_Y + 1, { face, blink: blinkAt(t), legL: { grid: 'legSquat', dx: -1 }, legR: { grid: 'legSquat' }, armR: { dy: snap(hand * 2) } });
        ball(c, 'basket', tx + 13, lerp(ty + 10, FLOOR - 4, b), FLOOR - 0.5);
      } else if (k < 0.55) {
        // Gather: sinks into a crouch with the ball brought up to the chest.
        const d = smooth(seg(k, 0.5, 0.55)), oy = STAND_Y + snap(d * 2), ty2 = oy + 14;
        drawCharacter(c, STAND_X, oy, { face, legL: { grid: 'legSquat', dx: -1 }, legR: { grid: 'legSquat' }, armL: inL(tx, ty2, -2), armR: inR(tx, ty2, -2) });
        ball(c, 'basket', tx + 4, ty2 + 1, FLOOR - 0.5);
      } else {
        // Jump shot: rises, releases at the top with a wrist flick, lands softly back into a squat.
        const air = seg(k, 0.55, 0.8), up = snap(arc(air) * 5), land = k > 0.8 && k < 0.86;
        const oy = STAND_Y - up + (land ? 1 : 0), ty2 = oy + 14, flick = k > 0.62 && k < 0.7 ? -1 : 0;
        drawCharacter(c, STAND_X, oy, { face: k > 0.92 ? 'smile' : 'focus', blink: k > 0.92 && blinkAt(t),
          legL: land ? { grid: 'legSquat', dx: -1 } : { dy: up > 1 ? -1 : 0 }, legR: land ? { grid: 'legSquat' } : { dy: up > 1 ? -1 : 0 },
          armL: k > 0.86 ? {} : upL(tx, ty2, -1), armR: k > 0.86 ? {} : upR(tx, ty2, -1 + flick) });
        if (up) fine(c, STAND_X + 3, FLOOR - HALF, 10 - up, 1, 'rgba(0,0,0,.18)');                    // shadow shrinks as he rises
        const rim = K.propReady('hoop') ? 6.5 : 0;                              // the SpriteCook hoop's rim is lower
        const path = f => [lerp(tx + 4, 66, f), lerp(STAND_Y - 2, 9 + rim, f) - Math.sin(f * Math.PI) * 14];
        if (k < 0.62) ball(c, 'basket', tx + 4, ty2 - 12);
        else if (k < 0.86) {
          const f = (k - 0.62) / 0.24, [bx, by] = path(f);
          for (let i = 1; i <= 2; i++) { const [gx, gy] = path(Math.max(0, f - i * 0.06)); fine(c, gx + 2.5, gy + 2.5, 3, 3, `rgba(239,108,0,${0.3 - i * 0.12})`); }
          ball(c, 'basket', bx, by);
        } else {
          // Through the net, then a little bounce on the floor.
          const rim = K.propReady('hoop') ? 6.5 : 0;
          const f = (k - 0.86) / 0.14, drop = f < 0.6 ? 10 + rim + (f / 0.6) * (32 - rim) : FLOOR - 4 - arc((f - 0.6) / 0.4) * 5;
          ball(c, 'basket', 66, Math.min(drop, FLOOR - 4), FLOOR - 0.5);
        }
      }
    }),
  });
  // The net swings when the ball drops through; the crowd cheers after a goal.
  // What the room does in answer to Buddy (the target shakes, pins fall, the crowd cheers). While he is
  // being thrown around (e.rag) he isn't doing it, so the room waits as it is at the start of the loop.
  const sceneFx = (scene, fx) => { const draw = SCENES[scene]; SCENES[scene] = (c, t, e) => draw(c, t, Object.assign({}, e, fx(e.rag ? 0 : t))); };
  sceneFx('court', t => { const k = phase(t, 2800); return { swish: k > 0.86 && k < 0.95 ? 2 : 0, cheer: k > 0.88 }; });
  sceneFx('pitch', t => ({ cheer: phase(t, 2400) > 0.75 }));
  Object.assign(ANIMS, {
    tennis: A('Tennis', 'tennis', 'focus', (c, t, face) => {
      // The ball comes over the net; he winds the racket back and hits a forehand return.
      const k = phase(t, 1800), tx = TX, ty = TY;
      const swing = k > 0.45 && k < 0.6, back = k > 0.25 && k <= 0.45;
      drawCharacter(c, STAND_X, STAND_Y, { face, blink: blinkAt(t), legL: { dx: -1 }, legR: { dx: 1, dy: swing ? -1 : 0 },
        armR: swing ? outR(tx, ty, -1) : back ? { dy: 1, dx: -1 } : {}, armL: swing ? {} : outL(tx, ty, 1) });
      const [hx, hy] = swing ? [tx + 20, ty + 2] : back ? [tx + 12, ty + 8] : [tx + 13.5, ty + 7];
      const [rx, ry] = swing ? [hx + 4, hy - 3] : back ? [hx - 2, hy + 4] : [hx + 3, hy - 4];
      line(c, hx, hy, rx, ry, '#37474f');
      for (let r = 2.4; r > 0; r -= 0.8) ring(c, rx + (rx - hx) * 0.35, ry + (ry - hy) * 0.35, r, r > 2 ? '#e53935' : 'rgba(255,255,255,.6)');
      let bx, by;
      if (k < 0.5) { const f = k / 0.5; bx = lerp(86, tx + 22, f); by = lerp(24, ty, f) - Math.sin(f * Math.PI) * 10; }
      else { const f = (k - 0.5) / 0.5; bx = lerp(tx + 22, 90, f); by = lerp(ty, 28, f) - Math.sin(f * Math.PI) * 12; }
      ball(c, 'tennis', bx, by, FLOOR - 0.5);
    }),

    volleyball: A('Volleyball', 'beach', 'smile', (c, t, face) => {
      // Bump, then set: the ball goes up and comes back down onto his arms.
      if (K.tallAt(0, 0)) K.prop(c, 'vbnet', 74, FLOOR);                      // the wide picture has its own net
      const k = phase(t, 2000), bump = k < 0.5, f = bump ? k * 2 : (k - 0.5) * 2, tx = TX, ty = TY;
      const hit = f < 0.15 || f > 0.9;
      drawCharacter(c, STAND_X, STAND_Y + (bump && hit ? 1 : 0), { face, blink: blinkAt(t),
        legL: bump && hit ? { grid: 'legSquat', dx: -1 } : { dx: -1 }, legR: bump && hit ? { grid: 'legSquat' } : { dx: 1 },
        armL: bump ? inL(tx, ty, -1) : upL(tx, ty, hit ? -1 : 1), armR: bump ? inR(tx, ty, -1) : upR(tx, ty, hit ? -1 : 1) });
      const top = bump ? ty - 22 : ty - 26, low = bump ? ty + 4 : ty - 12;
      const y = lerp(low, top, Math.sin(f * Math.PI));
      ball(c, 'volley', tx + 3, y, FLOOR - 0.5);
      fine(c, tx + 2, FLOOR - HALF, 6, HALF, 'rgba(0,0,0,.15)');
    }),

    surfing: A('Surfing', 'surf', 'smile', (c, t, face) => {
      // Crouched on the board, riding along the face of the wave, arms out for balance.
      const bob = Math.sin(t / 500), x = STAND_X + snap(Math.sin(t / 1700) * 6), oy = STAND_Y + 2 + snap(bob * 1.5), tx = x + 2, ty = oy + 14;
      const by = oy + 27, tilt = snap(Math.sin(t / 1700 + 1) * 1.5);
      for (let i = 0; i < 6; i++) fine(c, x - 4 - i * 2, by - 1 - noise(i, every(t, 120, 7)) * 3, 1.5, 1.5, 'rgba(255,255,255,.85)');
      drawCharacter(c, x, oy, { face, blink: blinkAt(t), legL: { grid: 'legSquat', dx: -3 }, legR: { grid: 'legSquat', dx: 3 },
        armL: outL(tx, ty, -2 + snap(bob)), armR: outR(tx, ty, 1 - snap(bob)) });
      for (let i = -13; i <= 13; i += HALF) {
        const y = by + tilt * (i / 13) - (Math.abs(i) > 11 ? (Math.abs(i) - 11) * 0.5 : 0);
        fine(c, x + 8 + i, y, HALF, 1.5, '#fdd835');
      }
      line(c, x - 4, by + 0.5 - tilt, x + 20, by + 0.5 + tilt, '#e53935');
      fine(c, X0, by + 2, VW, H - by - 2, 'rgba(0,131,143,.55)');
    }, { speed: 0.04, noGrab: true }),               // out on the wave: he can't be picked up

    skiing: A('Skiing', 'snow', 'focus', (c, t, face) => {
      // Tucked low, carving left and right; poles behind, snow spraying off the edges.
      const s = Math.sin(t / 650), x = STAND_X + snap(s * 6), oy = STAND_Y + 1, tx = x + 2, ty = oy + 14;
      for (let i = 0; i < 7; i++) fine(c, x + (s > 0 ? -2 : 18) - (s > 0 ? i : -i) * 1.5, FLOOR - 1 - noise(i, every(t, 100, 7)) * 4, 1.5, 1.5, 'rgba(255,255,255,.95)');
      line(c, tx - 5, ty + 5, tx - 12, FLOOR - 1, '#455a64'); line(c, tx + 19, ty + 5, tx + 10, FLOOR - 1, '#455a64');
      drawCharacter(c, x, oy, { face, blink: blinkAt(t), legL: { grid: 'legSquat', dx: -1 }, legR: { grid: 'legSquat' },
        armL: outL(tx, ty, 3), armR: outR(tx, ty, 3) });
      fine(c, x - 1, oy + 4, 18, 2.5, '#263238'); fine(c, x + 1, oy + 4.5, 14, 1.5, '#ff9800');   // goggles
      for (const dx of [0, 8]) { line(c, x + dx - 3, FLOOR - 0.5, x + dx + 12, FLOOR - 1.5, '#e53935'); fine(c, x + dx + 11, FLOOR - 2.5, 2, 1, '#e53935'); }
    }, { speed: 0.05 }),

    snowboarding: A('Snowboarding', 'snow', 'smile', (c, t, face) => {
      // Sideways on the board; every few seconds he launches off a bump and grabs the board.
      const k = phase(t, 2600), air = k > 0.6 ? arc((k - 0.6) / 0.4) : 0, up = snap(air * 9);
      const x = STAND_X + snap(Math.sin(t / 900) * 3), oy = STAND_Y - up, tx = x + 2, ty = oy + 14, by = FLOOR - 1.5 - up;
      shadow(c, x - 2, 20);
      if (k > 0.5 && k < 0.62) box(c, 52, FLOOR - 4, 14, 4, '#e3edf6', { outline: false });
      drawCharacter(c, x, oy - 1, { face, blink: blinkAt(t), legL: { grid: 'legSquat', dx: -3 }, legR: { grid: 'legSquat', dx: 3 },
        armL: air > 0.3 ? { dy: 3 } : outL(tx, ty, -1), armR: outR(tx, ty, air > 0.3 ? -4 : 1) });
      box(c, x - 5, by, 26, 2.5, '#7e57c2'); fine(c, x - 3, by + HALF, 22, HALF, '#b39ddb');
      if (!air) for (let i = 0; i < 6; i++) fine(c, x - 6 - i * 1.5, by - noise(i, every(t, 110, 5)) * 3, 1.5, 1.5, '#ffffff');
    }, { speed: 0.05 }),

    boxing: A('Boxing', 'ring', 'effort', (c, t, face) => {
      // Light on his feet, guard up; jab, jab, cross into the heavy bag, which swings.
      const k = phase(t, 1500), tx = TX, ty = TY, bounce = snap(Math.abs(Math.sin(t / 180)) * 1);
      const punch = k < 0.12 ? 'jab' : k > 0.25 && k < 0.37 ? 'jab' : k > 0.55 && k < 0.7 ? 'cross' : '';
      const oy = STAND_Y - bounce, ty2 = oy + 14;
      const hitAt = punch ? 0 : Math.min(k % 0.3, 0.3);
      const swing = Math.sin(t / 160) * Math.max(0, 1.5 - (k > 0.55 ? (k - 0.55) * 6 : k * 4)) * (k > 0.55 ? 1.5 : 1);
      // The bag hangs right where the gloves land (they reach x 57), and only swings away from them.
      const bx = 57 + snap(Math.abs(swing));
      if (K.propReady('bag')) { line(c, 61.5, -4, bx + 6, 4, '#9e9e9e'); K.prop(c, 'bag', bx + 6, 40); }   // SpriteCook bag, 12 x 36.5
      else {
        line(c, 61.5, -4, bx + 4, 14, '#9e9e9e');
        box(c, bx, 14, 9, 22, '#8e1b1b', { glint: true }); fine(c, bx + 1, 17, 7, 1, '#5d0f0f'); fine(c, bx + 1, 30, 7, 1, '#5d0f0f');
        fine(c, bx + 2, 23, 5, 2, '#fdd835');
      }
      const guardL = { x: tx - 3, y: ty2 - 5, rot: 180 }, guardR = { x: tx + 11, y: ty2 - 5, rot: 180 };
      drawCharacter(c, STAND_X, oy, { face, blink: blinkAt(t), legL: { dx: -1 }, legR: { dx: 1 },
        armL: punch === 'cross' ? { x: tx + 10, y: ty2 + 0.5, rot: 270 } : guardL, armR: punch === 'jab' ? outR(tx, ty2, -0.5) : guardR });
      gloves(c, punch === 'cross' ? tx + 20 : tx - 1, punch === 'cross' ? ty2 + 2.5 : ty2 - 5);
      gloves(c, punch === 'jab' ? tx + 20 : tx + 13, punch === 'jab' ? ty2 + 2.5 : ty2 - 5);
      if (punch) for (let i = 0; i < 3; i++) fine(c, tx + 23 + i, ty2 + 1 + (i - 1) * 2, 1.5, HALF, 'rgba(255,255,255,.7)');
      void hitAt;
    }),

    martialarts: A('Martial arts', 'dojo', 'focus', (c, t, face) => {
      // A short kata: ready, right punch, left punch, front kick. Each move snaps into place.
      const m = every(t, 650, 4), tx = TX, ty = TY;
      const rig = { face: m ? 'effort' : face, blink: blinkAt(t), legL: { dx: -2 }, legR: { dx: 2 } };
      if (m === 0) Object.assign(rig, { armL: { dy: -2, dx: 1 }, armR: { dy: -2, dx: -1 } });
      if (m === 1) Object.assign(rig, { armL: { dy: -2, dx: 1 }, armR: outR(tx, ty, -0.5) });
      if (m === 2) Object.assign(rig, { armL: outL(tx, ty, -0.5), armR: { dy: -2, dx: -1 } });
      if (m === 3) Object.assign(rig, { armL: upL(tx, ty, 3), armR: upR(tx, ty, 3), legR: { dx: 4, dy: -6 } });
      drawCharacter(c, STAND_X, STAND_Y, rig);
      fine(c, tx + 1, ty + 5, 12, 1.5, '#212121'); fine(c, tx + 5, ty + 6.5, 1, 3, '#212121'); fine(c, tx + 7, ty + 6.5, 1, 2.5, '#212121');   // black belt
      if (m === 1 || m === 2) for (let i = 0; i < 3; i++) fine(c, m === 1 ? tx + 23 + i : tx - 9 - i, ty + 1 + (i - 1) * 2, 1.5, HALF, 'rgba(255,255,255,.75)');
    }),

    cycling: A('Cycling', 'road', 'smile', (c, t, face) => {
      // On the saddle, pedalling; the wheels spin and the road rushes past.
      const a = t / 140, ox = STAND_X - 2, oy = FLOOR - 34, tx = ox + 2, ty = oy + 14;
      const w1 = [ox - 2, FLOOR - 5], w2 = [ox + 22, FLOOR - 5], crank = [ox + 10, FLOOR - 6], seat = [ox + 8, ty + 7.5], bar = [ox + 20, ty + 2];
      for (const [wx, wy] of [w1, w2]) {
        ring(c, wx, wy, 5, '#212121'); ring(c, wx, wy, 4.4, '#424242');
        for (let i = 0; i < 4; i++) { const r = a + i * Math.PI / 4; line(c, wx - Math.cos(r) * 4, wy - Math.sin(r) * 4, wx + Math.cos(r) * 4, wy + Math.sin(r) * 4, 'rgba(189,189,189,.8)'); }
      }
      for (const [p, q] of [[w1, crank], [crank, seat], [seat, w1], [crank, bar], [seat, [bar[0] - 2, bar[1] + 1]], [bar, w2]]) { line(c, p[0], p[1], q[0], q[1], '#1e88e5'); }
      fine(c, seat[0] - 2, seat[1] - 0.5, 5, 1, '#212121'); line(c, bar[0], bar[1], bar[0] + 2, bar[1] - 2, '#212121');
      const p = Math.cos(a * 0.7);
      drawCharacter(c, ox, oy, { face, blink: blinkAt(t), legL: { dy: snap(1 + p * 1.5), dx: 1 }, legR: { dy: snap(1 - p * 1.5), dx: 1 },
        armL: { hide: true }, armR: { x: tx + 11, y: ty + 0.5, rot: 270 } });
      box(c, ox + 0.5, oy - 1.5, 16, 4, '#fdd835'); fine(c, ox + 3, oy - 1, 3, 1, '#212121'); fine(c, ox + 9, oy - 1, 3, 1, '#212121');   // helmet
      const pd = [crank[0] + Math.cos(a * 0.7) * 2.5, crank[1] + Math.sin(a * 0.7) * 2.5];
      fine(c, pd[0] - 1, pd[1], 2.5, 1, '#616161');
      for (let i = 0; i < 4; i++) fine(c, X0 + 2 + ((i * 17 + t / 4) % 30), 18 + i * 5, 6, HALF, 'rgba(255,255,255,.5)');
    }, { speed: 0.06 }),

    hiking: A('Hiking', 'trail', 'smile', (c, t, face) => {
      // Steady uphill walk with a backpack, planting a walking stick with each other step.
      const cyc = 1200, cc = Math.cos(t / cyc * Math.PI * 2), tx = TX, oy = STAND_Y - snap(Math.abs(cc) * 0.5), ty = oy + 14;
      box(c, tx - 1.5, ty - 4, 17, 12, '#2e7d32'); fine(c, tx, ty - 3, 14, 1.5, '#43a047'); fine(c, tx + 4, ty - 6, 6, 2.5, '#d84315');   // backpack + bedroll
      drawCharacter(c, STAND_X, oy, { face, blink: blinkAt(t), legL: { dy: snap(-Math.max(0, cc) * 1.5) }, legR: { dy: snap(-Math.max(0, -cc) * 1.5) },
        armL: { dy: snap(cc) }, armR: { dy: snap(-cc * 0.5) } });
      fine(c, tx + 2.5, ty, 1.5, 7, '#1b5e20'); fine(c, tx + 10, ty, 1.5, 7, '#1b5e20');   // straps
      const plant = cc > 0, sx = tx + 14 + (plant ? 2 : 0);
      line(c, sx, ty + 6, sx + (plant ? 3 : 1), FLOOR, '#8d6e63');
      box(c, STAND_X + 1, oy - 2.5, 14, 3, '#a1887f'); fine(c, STAND_X - 1.5, oy + 0.5, 19, 1, '#8d6e63');   // sun hat
    }, { speed: 0.015 }),

    kayaking: A('Kayaking', 'lake', 'smile', (c, t, face) => {
      // Sitting in the kayak, the double paddle dips left, then right; rings spread where it bites.
      const a = Math.sin(t / 550) * 0.55, oy = FLOOR - 26 + snap(Math.sin(t / 700) * 0.5), tx = TX, ty = oy + 14;
      const cx = tx + 6, cy = ty + 3, L = 17;
      const ex = Math.cos(a) * L, ey = Math.sin(a) * L;
      drawCharacter(c, STAND_X, oy, { face, blink: blinkAt(t), armL: inL(tx, ty, -2 + snap(a * 2)), armR: inR(tx, ty, -2 - snap(a * 2)) });
      line(c, cx - ex, cy - ey, cx + ex, cy + ey, '#5d4037');
      for (const s of [-1, 1]) { const bx = cx + s * ex, by = cy + s * ey; fine(c, bx - 1.5, by - 1, 3, 2.5, '#ffb300'); }
      if (!K.prop(c, 'kayak', cx, FLOOR)) {                                 // the hull
        for (let i = -24; i <= 24; i += HALF) {
          const d = Math.abs(i) / 24, top = 40 + d * d * 2;
          fine(c, cx + i, top, HALF, 46 - top, d > 0.9 ? '#e65100' : '#ff7043');
        }
        fine(c, cx - 22, 40, 44, HALF, '#ffab91'); box(c, cx - 7, 39, 14, 2.5, '#37474f', { outline: false });
      }
      fine(c, X0, 44, VW, H - 44, 'rgba(25,90,160,.55)');
      const dip = a > 0 ? 1 : -1, rx = cx + dip * ex, rp = phase(t, 1100);
      ring(c, rx, 45, 1 + rp * 4, `rgba(255,255,255,${(0.6 * (1 - rp)).toFixed(2)})`);
    }),

    fishing: A('Fishing', 'lake', 'calm', (c, t, face) => {
      // Sitting on the jetty with a rod; the float bobs, dips, and every so often a fish comes out.
      const k = phase(t, 6000), bite = k > 0.6 && k < 0.7, catchK = seg(k, 0.7, 0.9);
      const tx = TX - 8, oy = 40 - 21, ty = oy + 14;
      for (let x = X0; x < 46; x += 4) { box(c, x, 40, 4, 3, '#8d6e63', { outline: false }); fine(c, x, 40, HALF, 3, '#5d4037'); }
      for (const x of [2, 18, 34]) rect(c, x, 43, 2, 13, '#4e342e');
      drawCharacter(c, STAND_X - 8, oy, { face: catchK > 0 ? 'smile' : face, blink: blinkAt(t), legL: { dy: 1 }, legR: { dy: 2 },
        armL: inL(tx, ty, -2), armR: inR(tx, ty, -2 - (catchK > 0 ? 2 : 0)) });
      const bend = bite ? 4 : catchK > 0 ? 6 * (1 - catchK) : 0;
      const hx = tx + 9, hy = ty + 4, mx = 54, my = 14 + bend * 0.5, tipx = 70 - bend, tipy = 8 + bend;
      line(c, hx, hy, mx, my, '#3e2723'); line(c, mx, my, tipx, tipy, '#5d4037');
      const fy = bite ? 37 + every(t, 120) : 35.5 + Math.sin(t / 600) * 0.5;
      if (catchK <= 0) {
        line(c, tipx, tipy, 72, fy, 'rgba(255,255,255,.6)');
        fine(c, 71.5, fy, 1.5, 1, '#e53935'); fine(c, 71.5, fy + 1, 1.5, 1, '#fafafa');
        if (bite) ring(c, 72, 37, 2 + every(t, 120) * 1.5, 'rgba(255,255,255,.5)');
      } else {
        const fx = lerp(72, tipx, catchK), fyy = lerp(36, tipy + 6, catchK) - Math.sin(catchK * Math.PI) * 6;
        line(c, tipx, tipy, fx, fyy, 'rgba(255,255,255,.6)');
        box(c, fx - 2, fyy, 4, 6, '#90a4ae'); fine(c, fx - 1.5, fyy + 6, 3, 1.5, '#78909c'); fine(c, fx - 1, fyy + 1, 1, 1, '#212121');
        if (catchK < 0.2) for (let i = 0; i < 5; i++) fine(c, 70 + i * 1.2, 35 - catchK * 30 - i * 0.6, 1, 1, 'rgba(255,255,255,.8)');
      }
    }),

    baseball: A('Baseball', 'diamond', 'focus', (c, t, face) => {
      // Bat up over the shoulder; the pitch comes in, he swings through and drives it deep.
      const k = phase(t, 2400), tx = TX, ty = TY, swung = k > 0.5;
      drawCharacter(c, STAND_X, STAND_Y, { face, blink: blinkAt(t), legL: { dx: -2 }, legR: { dx: 2, dy: swung && k < 0.6 ? -1 : 0 },
        armL: swung ? outR(tx - 4, ty, -1) : { x: tx + 7, y: ty - 4, rot: 180 }, armR: swung ? outR(tx, ty, -1) : { x: tx + 9, y: ty - 4, rot: 180 },
        hat: (g, i) => { box(g, i.hx + 0.5, i.hy - 1.5, 16, 5, '#1a237e'); fine(g, i.hx + 12, i.hy + 2.5, 6, 1, '#1a237e'); } });
      const [hx, hy] = swung ? [tx + 20, ty + 3] : [tx + 11, ty - 5];
      const [ex, ey] = swung ? (k < 0.6 ? [hx + 11, hy - 1] : [hx - 2, hy - 11]) : [hx - 6, hy - 9];
      line(c, hx, hy, ex, ey, '#8d6e63'); line(c, hx + 0.5, hy, ex + 0.5, ey, '#a1887f');
      if (k < 0.52) { const f = k / 0.52; ball(c, 'base', lerp(90, tx + 24, f), lerp(26, ty + 1, f) - Math.sin(f * Math.PI) * 3); }
      else { const f = (k - 0.52) / 0.48; ball(c, 'base', lerp(tx + 24, 100, f), lerp(ty + 1, -20, f) - Math.sin(f * Math.PI) * 8); }
    }),

    golf: A('Golf', 'golf', 'focus', (c, t, face) => {
      // Address the ball, slow backswing, strike, follow through; the ball flies toward the flag.
      const k = phase(t, 3200), tx = TX, ty = TY;
      const st = k < 0.25 ? 'address' : k < 0.5 ? 'back' : k < 0.56 ? 'hit' : 'through';
      const arms = { address: [inL(tx, ty, 0), inR(tx, ty, 0)], back: [upR(tx - 8, ty, 2), upR(tx, ty, 2)], hit: [inL(tx, ty, 0), inR(tx, ty, 0)], through: [upL(tx, ty, 2), upL(tx + 6, ty, 2)] }[st];
      drawCharacter(c, STAND_X, STAND_Y, { face, blink: blinkAt(t), legL: { dx: -1 }, legR: { dx: 1 }, armL: arms[0], armR: arms[1] });
      const [hx, hy] = { address: [tx + 7, ty + 7], back: [tx + 13, ty - 7], hit: [tx + 7, ty + 7], through: [tx + 2, ty - 7] }[st];
      const [cx, cy] = { address: [tx + 10, FLOOR - 1], back: [tx + 20, ty - 14], hit: [tx + 11, FLOOR - 1], through: [tx - 6, ty - 12] }[st];
      line(c, hx, hy, cx, cy, '#90a4ae'); fine(c, cx - 1, cy - 0.5, 2.5, 1.5, '#37474f');
      if (k < 0.55) ball(c, 'golf', tx + 12, FLOOR - 1.5);
      else if (k < 0.9) { const f = (k - 0.55) / 0.35; ball(c, 'golf', lerp(tx + 12, 80, f), lerp(FLOOR - 1.5, 35, f) - Math.sin(f * Math.PI) * 24); }   // to the hole
      fine(c, tx + 11.5, FLOOR - HALF, 2, HALF, '#fafafa');                  // the tee
    }),
  });
  const ARCHERY_MS = 3400, ARROW_HIT = 0.74, ARCHER_X = 0;   // one shot; when its arrow lands; where he stands
  const targetShake = t => { const k = phase(t, ARCHERY_MS); return k > ARROW_HIT && k < ARROW_HIT + 0.1 ? every(t, 60) - 0.5 : 0; };
  sceneFx('range', t => ({ wobble: targetShake(t) }));
  const notes = (c, t, x, y) => {
    for (let i = 0; i < 3; i++) { const p = ((t / 1800) + i / 3) % 1; blit(c, 'note', x + i * 3 + Math.sin(p * 6) * 2, y - p * 20, { color: ['#ff4081', '#40c4ff', '#ffd740'][i] }); }
  };
  Object.assign(ANIMS, {
    archery: A('Archery', 'range', 'focus', (c, t, face) => {
      // He stands at the far left, across the meadow from the target, like a real archer: bow arm
      // straight out at shoulder height with the grip in his fist, string drawn to the jaw with the
      // elbow out behind him, one eye closed to aim. The limbs bend with the pull. After the release
      // his hand follows through past the jaw, and the eye opens when the arrow hits.
      const LOOSE = 0.6, x0 = ARCHER_X, k = phase(t, ARCHERY_MS), tx = x0 + 2, ty = TY, loose = k > LOOSE;
      const aiming = k > 0.2 && k < ARROW_HIT, pull = loose ? 0 : smooth(seg(k, 0.1, 0.35));
      const gripX = tx + 21, gripY = ty - 0.5, LEN = 16;       // the fist on the bow; the arrow's length
      const rest = gripX - 4, jaw = tx + 6, nockX = lerp(rest, jaw, pull), nockY = ty - 1.5;
      const hand = loose ? lerp(jaw - 1.5 * smooth(seg(k, LOOSE, LOOSE + 0.04)), rest, smooth(seg(k, 0.82, 0.97))) : nockX;
      const hum = loose && k < LOOSE + 0.08 ? (every(t, 40) - 0.5) : 0;   // the string still shaking
      const bow = cc => {
        const half = 10.5 - pull, bend = 4 + pull * 2;          // pulled: the tips come closer together and further back
        const at = u => snap(gripX - bend * Math.pow(Math.abs(u), 1.7) + (Math.abs(u) > 0.88 ? HALF : 0));
        const tipX = at(0.88), top = gripY - half, low = gripY + half;
        const sx = pull ? nockX : tipX + hum;
        line(cc, tipX, top + 1, sx, nockY, '#f5f5f5'); line(cc, sx, nockY, tipX, low - 1, '#f5f5f5');
        for (let y = -half; y <= half; y += HALF) {
          const x = at(y / half), grip = Math.abs(y) < 2.5;
          fine(cc, x, gripY + y, 1.5, HALF, grip ? '#3e2723' : '#5d3a1f');
          if (!grip) fine(cc, x + HALF, gripY + y, HALF, HALF, '#b9773f');
        }
      };
      drawCharacter(c, x0, STAND_Y, { face: aiming ? 'aim' : face, blink: !aiming && blinkAt(t), legL: { dx: -2 }, legR: { dx: 2 },
        mid: bow, armL: { x: tx + 12.5, y: ty - 2.5, rot: 270 }, armR: { x: snap(hand - 7), y: ty - 3, rot: 270 } });   // armR is drawn last: the near arm pulls, over the far arm that holds the bow
      const arrow = (x, y, rise) => {                            // x, y = its nock; rise = how much higher its point is
        line(c, x, y, x + LEN, y - rise, '#4e342e');
        fine(c, snap(x + LEN), snap(y - rise) - HALF, 1.5, 1.5, '#cfd8dc'); fine(c, snap(x), snap(y) - 1, 2, 1, '#e53935'); fine(c, snap(x), snap(y) + HALF, 2, HALF, '#e53935');
      };
      const endX = 70 - LEN, endY = 26;
      if (!loose && k > 0.05) arrow(nockX, nockY, 1.5);
      else if (loose && k < ARROW_HIT) { const f = (k - LOOSE) / (ARROW_HIT - LOOSE); arrow(lerp(jaw, endX, f), lerp(nockY, endY, f) - Math.sin(f * Math.PI), lerp(1.5, 0.5, f)); }
      else if (loose) {                                          // in the target: the head goes in, the rest sticks out and shakes with it
        const deep = 3.5 * seg(k, ARROW_HIT, ARROW_HIT + 0.015), hit = 70 + targetShake(t), x = hit - LEN + deep;
        fine(c, hit - HALF, endY - 1, 1, 2, '#3e2723');          // the hole around the shaft
        line(c, x, endY, hit - HALF, endY - 0.5, '#4e342e');
        fine(c, snap(x), endY - 1, 2, 1, '#e53935'); fine(c, snap(x), endY + HALF, 2, HALF, '#e53935');
      }
    }, { standX: ARCHER_X }),

    iceskating: A('Ice skating', 'rink', 'calm', (c, t, face) => {
      // Long glides from side to side with one leg trailing, then a quick spin with arms up.
      const k = phase(t, 4400), spin = k > 0.78, x = STAND_X + snap(Math.sin(k / 0.78 * Math.PI * 2) * 12), tx = x + 2, ty = TY;
      const left = Math.cos(k / 0.78 * Math.PI * 2) > 0;
      fine(c, x - 2, FLOOR, 20, HALF, 'rgba(120,160,200,.35)');
      if (spin) {
        const f = every(t, 90);
        const lc = layerFor(c, 'buddy');
        lc.save(); if (f) { lc.translate(snap(x * 2 + 16), 0); lc.scale(-1, 1); }
        drawCharacter(lc, x, STAND_Y, { face: 'smile', armL: upL(tx, ty, -1), armR: upR(tx, ty, -1), legR: { dy: -1 } });
        lc.restore();
        for (let i = 0; i < 3; i++) ring(c, x + 8, STAND_Y + 14, 10 + i * 2, `rgba(255,255,255,${(0.3 - i * 0.08).toFixed(2)})`);
      } else {
        drawCharacter(c, x, STAND_Y, { face, blink: blinkAt(t), legL: { dy: left ? -2 : 0, dx: left ? -2 : 0 }, legR: { dy: left ? 0 : -2, dx: left ? 0 : 2 },
          armL: outL(tx, ty, left ? -1 : 1), armR: outR(tx, ty, left ? 1 : -1) });
      }
      for (const dx of [2.5, 7.5]) fine(c, x + dx + 1, FLOOR - HALF, 4, HALF, '#cfd8dc');
      for (let i = 0; i < 3; i++) fine(c, x + (left ? 20 + i * 2 : -4 - i * 2), FLOOR - 1 - i * 0.5, 1, HALF, 'rgba(255,255,255,.8)');
    }),

    dancing: A('Dancing', 'dance', 'smile', (c, t, face) => {
      // Four counts: point up right, point up left, arms wide, hands on hips; he bounces on the beat.
      const beat = 420, m = every(t, beat, 4), b = snap(arc(phase(t, beat)) * 1.5), tx = TX, ty = TY;
      const x = STAND_X + [2, -2, 0, 0][m], tx2 = x + 2;
      const arms = [[{ dy: -1, dx: 1 }, upR(tx2, ty, 1)], [upL(tx2, ty, 1), { dy: -1, dx: -1 }], [outL(tx2, ty, -2), outR(tx2, ty, -2)], [{ x: tx2 - 4, y: ty + 2, rot: 90 }, { x: tx2 + 10, y: ty + 2, rot: 270 }]][m];
      drawCharacter(c, x, STAND_Y + b, { face: m === 2 ? 'talk' : face, blink: blinkAt(t), headDy: -b * 0.5,
        legL: { dx: m === 1 ? -2 : -1, dy: m === 0 ? -1 : 0 }, legR: { dx: m === 0 ? 2 : 1, dy: m === 1 ? -1 : 0 }, armL: arms[0], armR: arms[1] });
      void tx;
    }),

    bowling: A('Bowling', 'bowling', 'focus', (c, t, face) => {
      // Ball at the chest, step and swing back, roll it low; it runs down the lane into the pins.
      // He stands beside the picture's centre lane; the ball rolls to its far end
      // (room 50, 19.5 on the wide picture; on phones, that spot of the tall picture).
      const at = K.tallAt(0.51, 0.385), [ex, ey] = at ? [at.x, at.y] : [50, 19.5];
      const k = phase(t, 3200), bx0 = STAND_X - 10, tx = bx0 + 2, ty = TY;   // left of the lane, so the pins show
      const st = k < 0.25 ? 'hold' : k < 0.42 ? 'back' : k < 0.5 ? 'roll' : 'watch';
      drawCharacter(c, bx0, STAND_Y + (st === 'roll' ? 1 : 0), { face: st === 'watch' && k > 0.85 ? 'smile' : face, blink: blinkAt(t),
        legL: st === 'roll' ? { grid: 'legSquat', dx: -2 } : {}, legR: st === 'roll' ? { grid: 'legSquat', dx: 2 } : st === 'back' ? { dy: -1 } : {},
        armL: st === 'hold' ? inL(tx, ty, -2) : outL(tx, ty, 1), armR: st === 'hold' ? inR(tx, ty, -2) : st === 'back' ? { x: tx + 9, y: ty + 2, rot: 270 } : st === 'roll' ? outR(tx, ty, 4) : {} });
      const ballAt = st === 'hold' ? [tx + 5, ty + 4, 3] : st === 'back' ? [tx + 18, ty + 2, 3] : null;
      let bx, by, r;
      if (ballAt) [bx, by, r] = ballAt;
      else { const f = seg(k, 0.45, 0.82), y = lerp(FLOOR - 3, ey + 2, f); bx = lerp(tx + 20, ex, f); by = y; r = lerp(3, 1, f); }
      if (k < 0.85) {                                                   // a round ball (half-pixel rows), dark rim, finger holes, shine
        for (let y = -r; y < r; y += HALF) {
          const w = Math.sqrt(Math.max(0, r * r - (y + HALF / 2) ** 2)), x0 = snap(bx - w), x1 = snap(bx + w);
          if (x1 > x0) { fine(c, x0, snap(by + y), x1 - x0, HALF, y > r * 0.3 ? '#311b92' : '#4527a0'); fine(c, x0, snap(by + y), HALF, HALF, '#1a0f4d'); fine(c, x1 - HALF, snap(by + y), HALF, HALF, '#1a0f4d'); }
        }
        if (r > 2) for (const [hx, hy] of [[-0.5, -1], [0.5, -1], [0, 0]]) fine(c, snap(bx + hx), snap(by + hy), HALF, HALF, '#120a33');
        fine(c, snap(bx - r * 0.5), snap(by - r * 0.6), HALF, HALF, 'rgba(255,255,255,.85)');
      }
    }),

    gardening: A('Gardening', 'garden', 'smile', (c, t, face) => {
      // Tips the watering can over the flower bed; a stream of drops falls and the flowers perk up.
      const k = phase(t, 3200), pour = k < 0.65, tx = TX, ty = TY;
      drawCharacter(c, STAND_X - 6, STAND_Y, { face, blink: blinkAt(t), armR: outR(tx - 6, ty, pour ? 0 : 3) });
      const cx = tx + 14, cy = ty + (pour ? 1 : 4);
      box(c, cx, cy, 7, 5, '#26a69a', { glint: true }); line(c, cx + 6, cy + 1, cx + 11, cy + (pour ? 3 : -2), '#26a69a');
      fine(c, cx + 1, cy - 1.5, 4, 1.5, '#00897b');
      if (pour) for (let i = 0; i < 9; i++) { const p = ((t / 500) + i / 9) % 1; fine(c, cx + 11 + p * 3, cy + 3 + p * 10, HALF, 1, 'rgba(100,181,246,.9)'); }
      if (pour) for (let i = 0; i < 3; i++) fine(c, cx + 13 + i * 1.5, 37.5 - every(t + i * 100, 200) * 0.5, 1, HALF, 'rgba(179,229,252,.9)');
    }),

    photography: A('Photography', 'city', 'focus', (c, t, face) => {
      // Camera up to his eye, a moment to frame, flash; then lowers it to check the shot.
      const k = phase(t, 2600), up = k < 0.7, flash = k > 0.45 && k < 0.5, tx = TX, ty = TY;
      drawCharacter(c, STAND_X, STAND_Y, { face: up ? 'focus' : 'smile', blink: !up && blinkAt(t),
        armL: up ? { x: tx - 1, y: ty - 6, rot: 180 } : inL(tx, ty, -2), armR: up ? { x: tx + 11, y: ty - 6, rot: 180 } : inR(tx, ty, -2) });
      const [cx, cy] = up ? [STAND_X + 2, STAND_Y + 5] : [tx + 3, ty + 4];
      box(c, cx, cy, 12, 7, '#263238', { glint: true }); fine(c, cx + 1, cy - 1, 3, 1.5, '#37474f');
      ring(c, cx + 6, cy + 3.5, 2.2, '#90a4ae'); fine(c, cx + 5.5, cy + 3, 1, 1, '#81d4fa');
      if (!up) fine(c, cx + 2, cy + 1.5, 8, 4, '#4fc3f7');
      if (flash) { glow(c, cx + 2, cy + 1, 22, '255,255,255', 0.4); fine(c, cx + 1.5, cy - 0.5, 2, 1, '#ffffff'); }
    }),

    singing: A('Singing', 'stage', 'talk', (c, t, face) => {
      // Mic in one hand, the other arm sweeping out with the song; he sways to the beat.
      const sw = Math.sin(t / 700), x = STAND_X + snap(sw * 1.5), tx = x + 2, ty = TY, open = every(t, 260);
      rect(c, STAND_X + 7.5, STAND_Y + 13, 1, 13, '#455a64'); fine(c, STAND_X + 5, FLOOR - 1, 6, 1, '#37474f');   // mic stand
      drawCharacter(c, x, STAND_Y, { face: open ? 'talk' : 'smile', blink: blinkAt(t), headDy: wave(t, 700, 1),
        armR: { x: tx + 8, y: ty - 4, rot: 180 }, armL: sw > 0.3 ? outL(tx, ty, -2) : sw < -0.3 ? upL(tx, ty, 2) : {} });
      box(c, tx + 8, ty - 7, 3, 4, '#37474f'); fine(c, tx + 8.5, ty - 7, 2, 1.5, '#9e9e9e');
      notes(c, t, x + 18, STAND_Y + 12);
    }),

    piano: A('Piano', 'stage', 'focus', (c, t, face) => {
      // Seated at a grand piano, hands moving along the keys; notes rise from the open lid.
      if (K.propReady('piano')) {
        // The SpriteCook grand's keys run along its front at y 31.5, x 49-68: too high for him
        // seated on a bench, so he sits on a tall piano stool at the left end of the keyboard,
        // turned to the keys (his head already faces right), both hands on them.
        K.prop(c, 'piano', 64, FLOOR);
        const bx = STAND_X - 4, by = STAND_Y - 5.5, sx = bx + 2, sy = by + 14, hl = every(t, 200), hr = every(t + 130, 170);
        box(c, bx - 1, by + 15, 18, 2.5, '#3e2723');                            // stool seat
        for (const x of [bx, bx + 14.5]) fine(c, x, by + 17.5, 1.5, FLOOR - by - 17.5, '#2b1b17');
        fine(c, bx + 1, FLOOR - 5, 14, 1, '#2b1b17');                           // footrest bar
        drawCharacter(c, bx, by, { face, blink: blinkAt(t), headDy: wave(t, 900, 1),
          legL: { grid: 'legSquat', dx: -1 }, legR: { grid: 'legSquat' },
          armL: { x: sx + 9, y: sy + 1.5 - hl, rot: 270 }, armR: outR(sx, sy, -hr) });
        notes(c, t, 60, 20);
        return;
      }
      const tx = TX, ty = TY + 3;
      {                                                                        // the piano: open lid, body, legs
        box(c, 46, 20, 36, 14, '#151515', { glint: true });
        line(c, 50, 20, 76, 6, '#212121'); line(c, 76, 6, 80, 20, '#2b2b2b'); fine(c, 78, 9, HALF, 11, '#424242');
        for (const x of [50, 78]) rect(c, x, 34, 2, 12, '#151515');
      }
      box(c, STAND_X - 2, FLOOR - 8, 20, 3, '#3e2723'); for (const x of [STAND_X - 1, STAND_X + 15]) rect(c, x, FLOOR - 5, 1, 5, '#3e2723');   // bench
      const hl = every(t, 200), hr = every(t + 130, 170);
      drawCharacter(c, STAND_X, STAND_Y + 3, { face, blink: blinkAt(t), headDy: wave(t, 900, 1),
        legL: { grid: 'legSquat', dx: -1 }, legR: { grid: 'legSquat' }, armL: inL(tx, ty, -2 - hl), armR: inR(tx, ty, -2 - hr) });
      fine(c, STAND_X - 4, ty + 6, 26, 3, '#fafafa');                         // keyboard in front of him
      for (let x = STAND_X - 3; x < STAND_X + 21; x += 2) { fine(c, x, ty + 6, HALF, 3, '#bdbdbd'); if (wrap(x, 7) < 4) fine(c, x + 0.75, ty + 6, 1, 1.75, '#212121'); }
      fine(c, STAND_X - 5, ty + 9, 28, 2, '#151515');
      notes(c, t, 60, 20);
    }),

    baking: A('Baking', 'bakery', 'smile', (c, t, face) => {
      // Kneading dough on a floured table: push with one hand, then the other; flour puffs up.
      const k = phase(t, 900), l = k < 0.5, s = arc(l ? k * 2 : (k - 0.5) * 2), tx = TX, ty = TY;
      drawCharacter(c, STAND_X, STAND_Y, { face, blink: blinkAt(t),
        armL: inL(tx, ty, l ? snap(s * 2) : 0), armR: inR(tx, ty, l ? 0 : snap(s * 2)),
        hat: (g, i) => { box(g, i.hx + 2, i.hy - 6, 12, 7, '#fafafa'); box(g, i.hx + 1, i.hy - 1, 14, 2.5, '#eeeeee'); } });
      const tbl = K.prop(c, 'lowtable', 40, FLOOR), dy = tbl ? -1.5 : 0;     // SpriteCook table: top at 36.5
      if (!tbl) { box(c, 10, 38, 60, 4, '#a1887f'); fine(c, 10, 42, 60, 4, '#6d4c41'); }     // table
      speckle(c, 14, 38 + dy, 50, 1.5, 'rgba(255,255,255,.8)', 0.25, 5);
      const sq = snap(s * 1.5);
      box(c, tx + 1 - sq, 36 + dy + sq * 0.5, 12 + sq * 2, 3 - sq * 0.5, '#f3d9a4', { outline: false });
      if (s > 0.8) for (let i = 0; i < 4; i++) fine(c, tx + 2 + i * 3, 35 + dy - i % 2, 1, 1, 'rgba(255,255,255,.85)');
    }),

    gaming: A('Gaming', 'gameroom', 'focus', (c, t, face) => {
      // In the gaming chair, controller in both hands, thumbs mashing; the screen lights his face.
      const tx = TX, ty = TY + 3;
      if (!K.prop(c, 'gamingchair', STAND_X + 8, FLOOR)) {                  // chair back, seat, stem
        box(c, STAND_X - 2, STAND_Y - 4, 20, 26, '#b71c1c'); fine(c, STAND_X, STAND_Y - 2, 16, 4, '#212121');
        box(c, STAND_X - 4, FLOOR - 9, 24, 4, '#212121'); rect(c, STAND_X + 7, FLOOR - 5, 2, 4, '#424242'); fine(c, STAND_X + 2, FLOOR - 1, 12, 1, '#424242');
      }
      const j = every(t, 90), j2 = every(t + 45, 110);
      drawCharacter(c, STAND_X, STAND_Y + 3, { face: every(t, 2400) ? face : 'shock', blink: blinkAt(t),
        legL: { grid: 'legSquat', dx: -1 }, legR: { grid: 'legSquat' }, armL: inL(tx, ty, -3 - j * HALF), armR: inR(tx, ty, -3 - j2 * HALF) });
      box(c, tx + 2, ty + 3, 11, 4, '#37474f', { glint: true });
      fine(c, tx + 3, ty + 4, 1.5, 1.5, '#9e9e9e'); fine(c, tx + 10, ty + 4, 1, 1, j ? '#e53935' : '#43a047'); fine(c, tx + 11, ty + 5, 1, 1, j2 ? '#1e88e5' : '#fdd835');
      c.fillStyle = `rgba(79,195,247,${(0.06 + every(t, 300) * 0.04).toFixed(2)})`; c.fillRect(STAND_X, STAND_Y, 16, 24);
    }),

    chess: A('Chess', 'chess', 'focus', (c, t, face) => {
      // Chin in hand, thinking; then a move, and a tap on the chess clock.
      const k = phase(t, 4000), tx = TX, ty = TY + 3, move = k > 0.6 && k < 0.8, tap = k >= 0.8 && k < 0.88;
      K.prop(c, 'deskchair', TX + 5.5, TY + 3 + 18.5);                // he sits on a chair, not on air
      drawCharacter(c, STAND_X, STAND_Y + 3, { face: move ? 'smile' : face, blink: blinkAt(t), legL: { grid: 'legSquat', dx: -1 }, legR: { grid: 'legSquat' },
        armL: inL(tx, ty, -2), armR: move ? outR(tx, ty, 4) : tap ? outR(tx, ty, 2) : { x: tx + 8, y: ty - 5, rot: 180 } });
      box(c, 4, 38, 72, 3, '#6d4128'); fine(c, 4, 41, 72, 5, '#4e2e1a'); for (const x of [8, 70]) rect(c, x, 41, 2, 5, '#3e2410');   // table
      for (let i = 0; i < 12; i++) fine(c, 28 + i * 2, 36.5, 2, 1.5, (i % 2) ? '#f5e6c8' : '#5d4037');   // board edge-on
      const pieces = [[29, '#fafafa', 3], [33, '#fafafa', 2.5], [38, '#212121', 3.5], [43, '#212121', 2.5], [47, '#fafafa', 4]];
      for (const [x, col, h] of pieces) { fine(c, x, 36.5 - h, 1.5, h, col); fine(c, x - 0.5, 36, 2.5, HALF, col); }
      const px = move ? lerp(50, 44, seg(k, 0.62, 0.78)) : k >= 0.8 ? 44 : 50;
      fine(c, px, 32 - (move ? 2 : 0), 1.5, 4.5 + (move ? 2 : 0) - (move ? 2 : 0), '#fafafa'); fine(c, px - 0.5, 31.5 - (move ? 2 : 0), 2.5, 1, '#fafafa');
      box(c, 58, 32, 10, 5, '#8d6e63'); fine(c, 59.5, 33, 3, 2, '#fffde7'); fine(c, 63.5, 33, 3, 2, '#fffde7');
      fine(c, tap || k >= 0.88 ? 64 : 60, 31 + (tap ? 0.5 : 0), 2, 1, '#e53935');
    }),

    camping: A('Camping', 'campsite', 'smile', (c, t, face) => {
      // Sitting on a log by the fire, toasting a marshmallow on a stick; sparks drift up.
      const log = K.prop(c, 'lowlog', STAND_X + 3, FLOOR), up = log ? 4 : 0;   // SpriteCook log, 8 tall: he sits 4 higher
      const tx = TX - 6, ty = TY + 3 - up, fx = 73;                    // fx: the fire pit in the campsite picture
      if (!log) { box(c, STAND_X - 9, FLOOR - 4, 24, 4, '#6d4c41'); fine(c, STAND_X - 8, FLOOR - 3, 22, HALF, '#8d6e63'); }   // log
      glow(c, fx, FLOOR - 6, 18, '255,152,0', 0.18);
      drawCharacter(c, STAND_X - 6, STAND_Y + 3 - up, { face, blink: blinkAt(t), legL: { grid: 'legSquat', dx: -1 }, legR: { grid: 'legSquat' },
        armR: { x: tx + 12, y: ty + 2, rot: 270 } });
      glow(c, STAND_X + 10, STAND_Y + 14, 9, '255,152,0', 0.05);      // firelight on his front (was a hard box)
      line(c, tx + 19, ty + 4, fx - 2, FLOOR - 12, '#8d6e63');
      const brown = phase(t, 9000);
      box(c, fx - 3, FLOOR - 14, 3, 3, `rgb(${255 - brown * 90},${245 - brown * 120},${230 - brown * 170})`, { outline: false });
      line(c, fx - 6, FLOOR - 1, fx + 6, FLOOR - 3, '#4e342e'); line(c, fx - 6, FLOOR - 3, fx + 6, FLOOR - 1, '#5d4037');   // fire
      for (let i = 0; i < 7; i++) {
        const h = 4 + noise(i, every(t, 110, 6)) * 5, x = fx - 4 + i * 1.3;
        fine(c, x, FLOOR - 2 - h, 1.3, h, i % 3 === 0 ? '#ffca28' : i % 3 === 1 ? '#ff7043' : '#ff9800');
        fine(c, x + 0.3, FLOOR - 2 - h * 0.5, HALF, h * 0.4, '#fff59d');
      }
      for (let i = 0; i < 5; i++) { const p = ((t / 1600) + i / 5) % 1; fine(c, fx + Math.sin(p * 9 + i) * 3, FLOOR - 8 - p * 22, HALF, HALF, `rgba(255,200,80,${(1 - p).toFixed(2)})`); }
    }),

    pottery: A('Pottery', 'pottery', 'focus', (c, t, face) => {
      // At the wheel: the clay spins under his hands and slowly rises into a pot, then he starts again.
      const wheel = K.propReady('lowwheel'), b = wheel ? 33 : 36;          // b: the wheel head, where the clay sits
      const k = phase(t, 6000), h = 3 + smooth(k / 0.85) * 7, tx = TX, ty = TY + 3, cx = tx + 7, top = b - h;
      drawCharacter(c, STAND_X, STAND_Y + 3, { face, blink: blinkAt(t), legL: { grid: 'legSquat', dx: -1 }, legR: { grid: 'legSquat' },
        armL: { x: cx - 10, y: top + 1, rot: 90 }, armR: { x: cx + 5, y: top + 1, rot: 270 } });
      if (wheel) K.prop(c, 'lowwheel', cx, FLOOR);
      else { box(c, cx - 11, 37, 22, 9, '#78909c'); fine(c, cx - 10, 38, 20, 1, '#90a4ae'); fine(c, cx - 8, 36, 16, 1.5, '#b0bec5'); }   // wheel
      for (let i = 0; i < 3; i++) fine(c, cx - 7 + wrap(t / 40 + i * 5, 14), b + 0.5, 1, HALF, '#607d8b');   // spin marks
      for (let y = 0; y < h; y += HALF) {
        const w = 3 + Math.sin(y / h * Math.PI) * 2 + (y > h - 1.5 ? 0.5 : 0);
        fine(c, cx - w, b - y - HALF, w * 2, HALF, '#b5683e');
        fine(c, cx - w + wrap(t / 30 + y * 3, w * 2), b - y - HALF, HALF, HALF, '#8d4a28');
      }
      fine(c, cx - 2, top, 4, HALF, '#7a3e1f');
      if (every(t, 400) === 0) fine(c, cx + 8 + phase(t, 400) * 6, b - 2, 1, 1, '#b5683e');
    }),
  });
  sceneFx('bowling', t => { const k = phase(t, 3200); return { pinsDown: k > 0.82 ? smooth(seg(k, 0.82, 0.9)) : 0 }; });
  sceneFx('garden', t => ({ grow: 0.8 + 0.2 * smooth(seg(phase(t, 3200), 0.1, 0.6)) }));
});
