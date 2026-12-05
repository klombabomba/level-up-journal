/* =====================================================================
 * HD scene backgrounds (PixelLab), day and night.
 * Each picture is 192x112: one pixel per half pixel of the 96x56 room (X0..X1),
 * the finest grid the game draws, so it lines up with Buddy's own pixels.
 * The picture replaces the scene's painted background; whatever moves (clouds,
 * the hoop's net, camera flashes, confetti) is still drawn on top here.
 * Pictures live in js/hd-art.js (made by scripts/embed-hd-art.js from art/hd).
 * A scene whose picture has not loaded yet falls back to the painted one.
 * Only day pictures are needed: a scene without a <scene>-night picture gets its
 * night made here from the day one (nightFrom), so PixelLab is spent on days only.
 * ===================================================================== */
LU.Sprite.extend(K => {
  const { SCENES, SCENE_DECO, CEIL_MAT, X0, VW, H, HALF, rect, fine, line, stamp, sprite, glow, wrap, every, CLOUD } = K;
  const ART = LU.HD_ART || {};
  const img = {}, made = {};
  for (const [key, src] of Object.entries(ART)) { const i = new Image(); i.src = src; img[key] = i; }
  const ready = i => i && i.complete && i.naturalWidth > 0;
  const noise = (x, y = 0) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };

  /* Night from a day picture, pixel by pixel:
   *  - sky (blue pixels connected to the top edge, outdoor scenes only) becomes a deep night
   *    gradient with stars;
   *  - lights (bright warm or white pixels: lamps, windows, screens, boards) stay lit, warmed,
   *    and spill a soft glow around them;
   *  - everything else is darkened and shifted to moonlit blue. */
  function nightFrom(day, outdoor) {
    const w = day.naturalWidth, h = day.naturalHeight;
    const cv = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = cv.getContext('2d');
    g.drawImage(day, 0, 0);
    const im = g.getImageData(0, 0, w, h), d = im.data;
    const isSky = new Uint8Array(w * h), lit = new Float32Array(w * h);
    const skyish = i => { const r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2]; return b > r + 25 && b >= gg - 10 && b > 120; };
    if (outdoor) {                                             // flood fill from the top row
      const stack = [];
      for (let x = 0; x < w; x++) if (skyish(x)) { isSky[x] = 1; stack.push(x); }
      while (stack.length) {
        const p = stack.pop(), x = p % w, y = (p - x) / w;
        for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y < h - 1 ? p + w : -1, y > 0 ? p - w : -1])
          if (q >= 0 && !isSky[q] && skyish(q)) { isSky[q] = 1; stack.push(q); }
      }
    }
    let skyBottom = 0;
    for (let p = 0; p < w * h; p++) if (isSky[p]) skyBottom = Math.max(skyBottom, Math.floor(p / w));
    for (let p = 0; p < w * h; p++) {
      const i = p * 4, r = d[i], gg = d[i + 1], b = d[i + 2], y = Math.floor(p / w);
      const lum = 0.3 * r + 0.59 * gg + 0.11 * b, max = Math.max(r, gg, b), min = Math.min(r, gg, b);
      if (isSky[p]) {
        const k = skyBottom ? y / skyBottom : 0;                 // 0 at the top, 1 at the horizon
        d[i] = 8 + 22 * k; d[i + 1] = 14 + 30 * k; d[i + 2] = 42 + 50 * k;
        const s = noise(p % w, y);
        if (s > 0.996 && k < 0.8) { d[i] = d[i + 1] = 255; d[i + 2] = s > 0.999 ? 190 : 255; }   // stars
        else if (s > 0.99 && k < 0.8) { d[i] += 45; d[i + 1] += 45; d[i + 2] += 55; }              // faint stars
        continue;
      }
      // A light: near white (indoors only: outside, white is clouds and painted lines, which
      // just catch the moonlight), or bright and warm (lamps, windows, screens). Grass, wood
      // and other mid-bright surfaces are not lights and go dark with the rest.
      const green = (gg > r + 10 && gg > b + 10) || (gg >= r - 6 && gg > b + 40), white = max - min < 45;   // green or yellow-green (grass, tatami)
      const light = !green && ((lum > 232 && !(outdoor && white)) || (lum > 200 && max - min > 60 && r > b + 40));
      if (light) {
        lit[p] = Math.min(1, (lum - 140) / 100);
        d[i] = Math.min(255, r * 1.05 + 10); d[i + 1] = Math.min(255, gg * 0.98 + 6); d[i + 2] = b * 0.85;
        continue;
      }
      d[i] = r * 0.32 + 8; d[i + 1] = gg * 0.4 + 12; d[i + 2] = b * 0.55 + 32;
    }
    // Glow: each light brightens its neighbours a little, falling off over 4 pixels.
    const out = new Uint8ClampedArray(d);
    for (let p = 0; p < w * h; p++) {
      if (!lit[p]) continue;
      const x0 = p % w, y0 = (p - x0) / w;
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const x = x0 + dx, y = y0 + dy, dist = Math.abs(dx) + Math.abs(dy);
        if (!dist || x < 0 || y < 0 || x >= w || y >= h || isSky[y * w + x] || lit[y * w + x]) continue;
        const a = lit[p] * 0.035 * (1 - dist / 9), q = (y * w + x) * 4;
        out[q] += 255 * a; out[q + 1] += 210 * a; out[q + 2] += 130 * a;
      }
    }
    im.data.set(out); g.putImageData(im, 0, 0);
    return cv;
  }
  const picture = (name, night) => {
    const day = img[name + '-day'];
    if (!ready(day)) return null;
    if (!night) return day;
    const n = img[name + '-night'];
    if (n) return ready(n) ? n : day;
    return made[name] || (made[name] = nightFrom(day, !CEIL_MAT[name]));
  };
  const phase = (t, ms) => (t % ms) / ms;

  // Camera flashes in the stands: a few always (more at night), a burst when the crowd cheers.
  function flashes(c, t, y0, y1, n, cheer) {
    const count = cheer ? 14 : n;
    for (let i = 0; i < count; i++) {
      const slot = Math.floor(t / 130) + i * 7;
      if (noise(slot, i) > (cheer ? 0.55 : 0.93)) {
        const x = X0 + noise(i, slot) * VW, y = y0 + noise(slot, i + 3) * (y1 - y0);
        fine(c, x, y, HALF, HALF, '#ffffff');
        fine(c, x - HALF, y, HALF, HALF, 'rgba(255,255,255,.5)'); fine(c, x + HALF, y, HALF, HALF, 'rgba(255,255,255,.5)');
        fine(c, x, y - HALF, HALF, HALF, 'rgba(255,255,255,.5)'); fine(c, x, y + HALF, HALF, HALF, 'rgba(255,255,255,.5)');
      }
    }
  }
  // Confetti drifting down after a goal (k = 0..1 through the celebration).
  function confetti(c, k) {
    const cols = ['#ffd54f', '#e53935', '#42a5f5', '#66bb6a', '#ffffff', '#ab47bc'];
    for (let i = 0; i < 26; i++) {
      const x = X0 + noise(i) * VW + Math.sin(k * 9 + i) * 2, y = -4 + k * 44 * (0.6 + noise(i, 2) * 0.6) + noise(i, 5) * 8;
      fine(c, x, y, every(k * 4000 + i * 50, 90) ? 1 : HALF, HALF, cols[i % cols.length]);
    }
  }
  // Night stars in the band above an outdoor room on tall screens (the sky itself is the picture's top row).
  const starsUp = (c, t, e) => {
    if (!e.night) return;
    const top = K.top();
    for (let i = 0; i < 31; i++) {
      const x = (i * 37 + 11) % VW + X0, y = -1 - ((i * 23) % Math.max(1, top));
      if (every(t + i * 333, 1100) === 0 || i % 4) rect(c, x, y, 1, 1, i % 5 ? '#fff' : '#fff59d');
    }
  };

  const OVERLAY = {
    pitch(c, t, e) {
      const k = phase(t, 2400), cheer = k > 0.75;
      flashes(c, t, 21, 31, e.night ? 5 : 2, cheer);                 // the stands in the picture
      if (cheer) confetti(c, (k - 0.75) / 0.25);
      if (e.night) for (const x of [-2, 82]) glow(c, x, 3, 14, '255,255,235', 0.08 + 0.02 * Math.sin(t / 700));   // floodlights
    },
    court(c, t, e) {
      const k = phase(t, 2800), swish = k > 0.86 && k < 0.95 ? 2 : 0, cheer = k > 0.88;
      flashes(c, t, 14, 32, e.night ? 5 : 2, cheer);
      // Pole, backboard, rim and net: the ball in the basketball animation drops through this rim.
      rect(c, 80, 6, 2, 40, '#37474f'); fine(c, 81.5, 6, HALF, 40, '#607d8b');
      fine(c, 79, 45, 5, 1, 'rgba(0,0,0,.25)');
      fine(c, 66, 4, 14, 10, '#263238'); fine(c, 66.5, 4.5, 13, 9, '#eef4f8');      // backboard
      fine(c, 66.5, 4.5, 13, HALF, '#ffffff'); fine(c, 66.5, 13, 13, HALF, '#b0bec5');
      fine(c, 70, 7.5, 6, HALF, '#e53935'); fine(c, 70, 7.5, HALF, 4, '#e53935'); fine(c, 75.5, 7.5, HALF, 4, '#e53935');
      fine(c, 74, 13.5, 6, 1, '#455a64');                                          // rim bracket
      fine(c, 65, 14, 9, 1, '#ff6f00'); fine(c, 65, 14, 9, HALF, '#ffa040');
      for (let i = 0; i < 4; i++) line(c, 65.5 + i * 2.5, 15, 66.5 + i * 2 + swish * (i - 1.5) * 0.4, 20 + swish, 'rgba(255,255,255,.9)');
      line(c, 66, 17.5 + swish / 2, 73, 17.5 + swish / 2, 'rgba(255,255,255,.55)');
    },
    skyfall(c, t, e) {
      // Clouds rushing up past him, faster while he falls (speed comes from the animation).
      const sp = e.speed || 0, cloud = sprite('cloud' + e.night, CLOUD, { a: e.night ? '#4a5890' : '#ffffff' }, { glint: false });
      // Fast in free fall, slow under the canopy (it opens 55% into the 7 s skydiving loop);
      // the distance is summed piecewise so the clouds never jump when the speed changes.
      const v1 = 0.004 + sp, v2 = 0.004 + sp * 0.12, cyc = 7000, open = 3850, r = t % cyc;
      const dist = Math.floor(t / cyc) * (open * v1 + (cyc - open) * v2) + (r < open ? r * v1 : open * v1 + (r - open) * v2);
      c.save(); c.globalAlpha = 0.85;
      for (let i = 0; i < 6; i++) {
        const y = wrap(70 - i * 13 - dist, 80) - 14, x = (i * 37) % 80 - 10;
        stamp(c, cloud, x, y);
      }
      c.restore();
    },
    golf(c, t) {
      // Flag in the picture's hole (the golf ball flies to it); it flaps.
      const x = 80.5, fl = every(t, 300);
      rect(c, x, 22, HALF, 13.5, '#eceff1'); fine(c, x + HALF, 22, HALF, 13.5, '#b0bec5');
      fine(c, x + 1, 22, 5 - fl, 2, '#e53935'); fine(c, x + 1, 24, 4 + fl, 1, '#c62828');
    },
    bakery(c, t) {
      // The fire in the oven flickers.
      const f = 0.1 + 0.05 * Math.sin(t / 90) + 0.04 * Math.sin(t / 37);
      glow(c, 76, 27, 9, '255,150,50', f);
      for (let i = 0; i < 4; i++) {
        const h = 1.5 + noise(i, every(t, 120, 6)) * 2.5;
        fine(c, 73 + i * 1.5, 30 - h, 1, h, ['#ffca28', '#ff7043', '#ffb300', '#ff9800'][i]);
      }
    },
    tennis(c) {
      // The net stays drawn here: the tennis animation's ball flies over this exact spot.
      rect(c, 61, 26, 1, 16, '#37474f'); fine(c, 61, 41.5, 3, HALF, 'rgba(0,0,0,.25)');
      for (let y = 30; y < 42; y += 1.5) fine(c, 61.5, y, 2, HALF, 'rgba(250,250,250,.6)');
      fine(c, 61, 29.5, 3, 1, '#fafafa');
    },
  };

  // Every scene that has a day picture uses it; OVERLAY adds its moving parts, if it has any.
  const scenes = Object.keys(ART).filter(k => k.endsWith('-day')).map(k => k.slice(0, -4)).filter(n => SCENES[n]);
  for (const name of scenes) {
    const painted = SCENES[name];
    SCENES[name] = (c, t, e) => {
      const p = picture(name, e.night);
      if (!p) return painted(c, t, e);
      // On the live room the picture goes to the full-size layer under it (K.backdrop);
      // anywhere else (art export, previews) it is drawn in place at the room's grid.
      if (!K.backdrop(c, p)) c.drawImage(p, X0, 0, VW, H);
      if (OVERLAY[name]) OVERLAY[name](c, t, e);
    };
  }
  // Outdoor HD scenes: the band above the room continues the picture's own sky (the default
  // stretch of row 0), with stars at night. The court keeps its ceiling and lights.
  for (const name of scenes) if (!CEIL_MAT[name]) SCENE_DECO[name] = starsUp;
});
