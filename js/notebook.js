/* The diary as an open pixel notebook (vault: features/notebook-diary).
 *
 * The text box stays a real <textarea> on the left page; this file draws around it:
 *  - the book itself (back canvas), bobbing with the hand that holds it,
 *  - the book hand and the pen hand (front canvas), in Buddy's current skin colours,
 *  - the pen tip following the last letter typed, resting / tapping / fidgeting when idle,
 *  - a page turn when the writing runs past the last line of the page, and a tick on Write entry.
 *
 * Art: ui/nb-*.png, made by scripts/notebook-art.py. Everything is drawn in "art pixels" of the
 * book (141 x 78), so the hands and the book share one pixel size. */
(function () {
  const LU = window.LU = window.LU || {};

  /* ---------- Pure helpers (tests/notebook.test.js) ---------- */

  /** Where the end of `text` lands in a box `cols` letters wide (monospace, word wrap like a textarea). */
  function caretSpot(text, cols) {
    cols = Math.max(1, cols | 0);
    let line = 0, col = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '\n') { line++; col = 0; continue; }
      if (ch === ' ') { if (col < cols) col++; continue; }        // spaces hang off the end of a line
      if (col > 0 && (i === 0 || text[i - 1] === ' ' || text[i - 1] === '\n')) {
        let n = 0; while (i + n < text.length && !/[ \n]/.test(text[i + n])) n++;
        if (col + n > cols) { line++; col = 0; }                   // the word moves to the next line
      }
      if (col >= cols) { line++; col = 0; }                        // a word longer than the line breaks
      col++;
    }
    return { line, col };
  }
  /** The page a line is on, with `perPage` lines on each page. */
  const pageOf = (line, perPage) => Math.floor(Math.max(0, line) / Math.max(1, perPage));

  const SKIN_KEYS = ['O', 's', 'h', 'S', 'L', 'H'];
  // The colours the hands were drawn in (Buddy's base "peach" skin, sprite.js SKINS.peach).
  const BASE_SKIN = { O: '#8b5524', s: '#c8843f', h: '#e0ac6a', S: '#ffad60', L: '#ffc47e', H: '#ffe29e' };
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const skinKey = skin => SKIN_KEYS.map(k => (skin && skin[k]) || BASE_SKIN[k]).join();
  /** Recolour RGBA pixels drawn in BASE_SKIN into `skin` (in place). Other colours stay. */
  function tint(data, skin) {
    const map = new Map();
    for (const k of SKIN_KEYS) {
      const [r, g, b] = rgb(BASE_SKIN[k]);
      map.set((r << 16) | (g << 8) | b, rgb((skin && skin[k]) || BASE_SKIN[k]));
    }
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      const to = map.get((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      if (to) { data[i] = to[0]; data[i + 1] = to[1]; data[i + 2] = to[2]; }
    }
    return data;
  }

  LU.Notebook = { caretSpot, pageOf, tint, skinKey, BASE_SKIN, tick() {} };
  if (typeof document === 'undefined' || !document.getElementById('notebook')) return;

  /* ---------- Art and layout (art pixels) ---------- */
  const BOOK = { w: 141, h: 78 };
  const ART = {                                       // numbers printed by scripts/notebook-art.py
    turn: { w: 141, h: 101, n: 6, at: [0, 23] },
    pen: { w: 47, h: 59, tip: [0, 0], arm: [25, 22, 0.458] },   // arm: [x, width, sideways step per row] of its bottom row
    hand: { w: 39, h: 95, arm: [2, 23, -0.042], cut: 16, thumbX: 0 },   // cut: first row below the knuckles; thumbX: where the thumb starts
    twirl: { w: 51, h: 59, n: 6, at: [2, 0] },
  };
  const ABOVE = 23, BELOW = 120, RIGHT = 9, LEFT = 14;   // front canvas reaches above (page turn), below and to the sides (arms) of the book
  const PEN_REST = [109, 52];                         // pen tip resting on the right page, bottom right
  const BOOK_EDGE = BOOK.h - 1;                       // the book's last row is see-through, so the hand starts one row up (no gap)
  const HAND_AT = [6, BOOK_EDGE - ART.hand.cut];          // Klomba's hand, pulled up onto the book: thumb on the page, palm out from under its bottom-left
  const INK = '#1e3a8a';
  const REST_MS = 3000, TURN_MS = 420;

  const nb = document.getElementById('notebook');
  const box = document.getElementById('entry');
  const back = document.getElementById('nbBack'), front = document.getElementById('nbFront');
  const bctx = back.getContext('2d'), fctx = front.getContext('2d');

  // A hidden twin of the text box: it lays out the same text with the same font, padding and
  // width, so the caret's true line and spot come from the browser's own wrapping. Counting
  // letters instead drifts further off with every line, until the pen leaves the words and the
  // wrong page is shown. Fixed, so a long entry never makes the page itself taller.
  const HIDE = 'position:fixed; visibility:hidden; pointer-events:none; top:0; left:-9999px; margin:0; border:0; white-space:pre-wrap; overflow-wrap:break-word;';
  const mirror = document.createElement('div');
  mirror.setAttribute('aria-hidden', 'true'); mirror.style.cssText = HIDE;
  document.body.appendChild(mirror);
  let inset = 0, seen = null;                          // inset: iPhone's own extra space inside a textarea
  function syncMirror(cs) {
    const probe = document.createElement('textarea');
    probe.tabIndex = -1; probe.setAttribute('aria-hidden', 'true'); probe.style.cssText = HIDE + 'height:0; min-height:0; overflow:hidden; resize:none;';
    for (const el of [mirror, probe]) for (const p of ['fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'fontVariant',
      'letterSpacing', 'wordSpacing', 'lineHeight', 'textTransform', 'textIndent', 'tabSize', 'direction', 'wordBreak', 'lineBreak'])
      el.style[p] = cs[p];
    // Safari on iPhone keeps 3 px free on each side of a textarea's text, whatever the CSS says, so its
    // lines wrap sooner than the twin's. Seen by whether ten letters still fit with 2 px to spare.
    probe.style.padding = '0'; probe.style.boxSizing = 'border-box';
    probe.style.width = Math.ceil(charW * 10) + 2 + 'px'; probe.value = 'mmmmmmmmmm';
    document.body.appendChild(probe);
    inset = probe.scrollHeight > lineH * 1.5 ? 3 : 0;
    probe.remove();
    mirror.style.boxSizing = 'border-box'; mirror.style.width = box.clientWidth + 'px';
    mirror.style.padding = `${padT}px ${parseFloat(cs.paddingRight) + inset}px 0 ${padL + inset}px`;
    seen = null;
  }
  const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const img = {};
  for (const k of ['book', 'turn', 'pen', 'hand', 'twirl']) { img[k] = new Image(); img[k].src = `ui/nb-${k}.png`; }
  const ready = k => img[k].complete && img[k].naturalWidth > 0;

  // Hands in the current skin: redrawn only when the skin changes (wardrobe), checked every frame.
  let skinNow = '', skinned = {};
  function skinArt() {
    const skin = LU.Sprite && LU.Sprite.skin ? LU.Sprite.skin() : BASE_SKIN;
    const key = skinKey(skin);
    if (key === skinNow && skinned.pen) return;
    if (!ready('pen') || !ready('hand') || !ready('twirl')) return;
    skinNow = key; skinned = {};
    for (const k of ['pen', 'hand', 'twirl']) {
      const c = document.createElement('canvas'); c.width = img[k].naturalWidth; c.height = img[k].naturalHeight;
      const x = c.getContext('2d'); x.drawImage(img[k], 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height); tint(d.data, skin); x.putImageData(d, 0, 0);
      skinned[k] = c;
    }
  }

  /* ---------- Measuring: art pixel size, lines per page, letter width ---------- */
  let u = 2, lineH = 22, perPage = 6, charW = 8, cols = 16, padL = 0, padT = 0, extra = 0, extraR = 0, extraL = 0;
  const measure = document.createElement('canvas').getContext('2d');
  function layout() {
    const w = nb.clientWidth; if (!w) return;
    u = w / BOOK.w;
    nb.style.setProperty('--nb-u', u + 'px');
    const fs = Math.max(14, Math.round(u * 7.6)); lineH = Math.round(fs * 1.12);
    box.style.fontSize = fs + 'px'; box.style.lineHeight = lineH + 'px'; box.style.setProperty('--nb-line', lineH + 'px');
    const cs = getComputedStyle(box);
    padL = parseFloat(cs.paddingLeft); padT = parseFloat(cs.paddingTop);
    measure.font = `${cs.fontStyle} ${cs.fontWeight} ${fs}px ${cs.fontFamily}`;
    charW = measure.measureText('mmmmmmmmmm').width / 10 || fs * 0.4;
    syncMirror(cs);
    // The text box fills the rest of the left page, a whole number of lines tall.
    const free = box.parentElement.clientHeight - box.offsetTop;   // the page is the text box's offsetParent
    perPage = Math.max(2, Math.floor((free - padT) / lineH));
    box.style.height = (perPage * lineH + padT) + 'px';
    box.style.paddingBottom = (perPage * lineH) + 'px';           // so the last page can scroll to its top
    cols = Math.max(4, Math.floor((box.clientWidth - padL - parseFloat(cs.paddingRight)) / charW));
    size(back, w, (BOOK.h + 2) * u, -1 * u);
    extra = -1; fitFront();
    shownPage = -1;
  }
  // The front canvas reaches below the book for the wrists, but never past the bottom of the
  // screen, so Home never scrolls. Checked again as the page settles and the keyboard opens.
  function fitFront() {
    const r = nb.getBoundingClientRect();
    const want = Math.round(Math.max(0, Math.min(BELOW * u, window.innerHeight - r.bottom)));
    const side = Math.round(Math.max(0, Math.min(RIGHT * u, document.documentElement.clientWidth - r.right)));
    const sideL = Math.round(Math.max(0, Math.min(LEFT * u, r.left)));
    if (want === extra && side === extraR && sideL === extraL) return;
    extra = want; extraR = side; extraL = sideL;
    size(front, BOOK.w * u + side + sideL, (ABOVE + BOOK.h) * u + extra, -ABOVE * u, -sideL);
  }
  function size(c, w, h, top, left = 0) {
    const dpr = window.devicePixelRatio || 1;
    c.style.width = w + 'px'; c.style.height = h + 'px'; c.style.top = top + 'px'; c.style.left = left + 'px';
    c._ox = -left / u;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    c._dpr = dpr;
  }
  if ('ResizeObserver' in window) new ResizeObserver(layout).observe(nb);
  window.addEventListener('resize', layout);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);

  /* ---------- Typing ---------- */
  let lastInput = -1e9, lastKey = -1e9, shownPage = -1, turn = null, turns = 0;
  // The caret's real line, and its spot in CSS px from the text box's left edge, read from the twin.
  // Measured again only when the text, the caret or the layout changed.
  function caret() {
    const text = box.value, end = box.selectionEnd == null ? text.length : box.selectionEnd;
    if (seen && seen.text === text && seen.end === end) return seen;
    const marker = document.createElement('span'), rest = text.slice(end);
    // The marker holds the text after the caret, so words wrap as they do in the box. At the very end it
    // stays empty (any letter there could wrap to a line of its own), except after a new line, which
    // needs something on it to exist.
    marker.textContent = rest || (text.endsWith('\n') ? '\u200b' : '');
    mirror.textContent = text.slice(0, end); mirror.appendChild(marker);
    const max = mirror.clientWidth - parseFloat(mirror.style.paddingRight || 0);   // spaces hang off the end of a full line
    seen = { text, end, line: Math.max(0, Math.round((marker.offsetTop - padT) / lineH)), left: Math.min(marker.offsetLeft, max) };
    return seen;
  }
  box.addEventListener('input', () => { lastInput = lastKey = performance.now(); });
  box.addEventListener('focus', () => { lastInput = performance.now(); });
  document.addEventListener('selectionchange', () => { if (document.activeElement === box) lastInput = performance.now(); });

  function syncPage(now) {
    const spot = caret(), page = pageOf(spot.line, perPage);
    if (page !== shownPage) {
      // Typing on to the next page (or deleting back) turns it; a cleared or reloaded box just shows page 1.
      if (shownPage >= 0 && Math.abs(page - shownPage) === 1 && box.value && !reduced) { turn = { start: now, back: page < shownPage }; turns++; }
      shownPage = page;
    }
    const top = page * perPage * lineH;
    if (Math.abs(box.scrollTop - top) > 1) box.scrollTop = top;
    return spot;
  }

  /* ---------- Pen ---------- */
  const pen = { x: PEN_REST[0], y: PEN_REST[1] };
  let idle = { next: 0, kind: null, start: 0 }, tickAt = -1e9;
  // Tick drawn next to Write entry, in art pixels relative to the right page.
  const TICK = [[120, 9], [122, 12], [127, 4]];
  LU.Notebook.tick = () => { tickAt = performance.now(); };
  LU.Notebook.state = () => ({ page: shownPage, line: caret().line, left: caret().left, inset, perPage, cols, lineH, u, turning: !!turn, turns });

  function penTarget(now) {
    if (now - tickAt < 1300) {                      // drawing the tick
      const p = Math.min(1, (now - tickAt) / 450), seg = p < 0.4 ? 0 : 1, f = seg ? (p - 0.4) / 0.6 : p / 0.4;
      const a = TICK[seg], b = TICK[seg + 1];
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, true];
    }
    if (document.activeElement === box && now - lastInput < REST_MS) {
      const s = caret(), r = box.getBoundingClientRect(), n = nb.getBoundingClientRect();
      const x = (r.left - n.left + s.left) / u;
      const y = (r.top - n.top + padT + (s.line % perPage) * lineH + lineH * 0.8) / u;
      return [x, y, true];
    }
    return [PEN_REST[0], PEN_REST[1], false];
  }

  /* ---------- Drawing ---------- */
  function begin(c, ctx, oy) {
    const s = c._dpr * u;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(s, 0, 0, s, (c._ox || 0) * s, oy * s); ctx.imageSmoothingEnabled = false;
  }
  const strip = (ctx, im, a, i, x, y) => ctx.drawImage(im, i * a.w, 0, a.w, im.height, x, y, a.w, im.height);
  // A long arm: the picture's bottom row repeated on down (and sideways along the arm) to the screen edge.
  function drawArm(ctx, im, a, x, y) {
    const [ax, aw, dx] = a.arm, h = a.h, bottom = BOOK.h + extra / u;
    for (let k = 1; y + h - 1 + k < bottom + 1; k++) ctx.drawImage(im, ax, h - 1, aw, 1, x + ax + Math.round(k * dx), y + h - 1 + k, aw, 1);
  }

  let last = 0, checks = 0;
  let lastBob = null;
  function frame(now) {
    requestAnimationFrame(frame);
    if (!nb.offsetParent || !back._dpr) return;            // Home is not showing
    const dt = Math.min(100, now - last); last = now;
    if (++checks % 20 === 0) fitFront();
    skinArt();
    syncPage(now);

    // The book and the hand that holds it bob together, one art pixel, every ~3 s.
    const bob = !reduced && now % 3000 > 1500 ? -1 : 0;
    if (bob !== lastBob) { lastBob = bob; nb.style.setProperty('--nb-bob', bob); }   // the pages' text moves with it
    begin(back, bctx, 1);
    if (ready('book')) bctx.drawImage(img.book, 0, bob);

    begin(front, fctx, ABOVE);
    // Page turn: the whole spread flips over the text for a moment; the pen lifts out of the way.
    let turning = false;
    if (turn) {
      const p = (now - turn.start) / TURN_MS;
      if (p >= 1) turn = null;
      else if (ready('turn')) {
        const i = Math.min(ART.turn.n - 1, Math.floor(p * ART.turn.n));
        strip(fctx, img.turn, ART.turn, turn.back ? ART.turn.n - 1 - i : i, -ART.turn.at[0], -ART.turn.at[1] + bob);
        turning = true;
      }
    }
    // The hand holding the book (it keeps holding it through a page turn).
    if (skinned.hand) {
      // Over the book only the thumb shows; the rest of the hand is behind it and comes out below its edge.
      const hx = HAND_AT[0], hy = HAND_AT[1] + bob, edge = BOOK_EDGE + bob;
      fctx.save(); fctx.beginPath();
      fctx.rect(hx + ART.hand.thumbX, hy, ART.hand.w, ART.hand.h);              // the thumb, in front
      fctx.rect(hx - 50, edge, ART.hand.w + 100, BOOK.h + BELOW);                // below the book: all of it
      fctx.clip();
      fctx.drawImage(skinned.hand, hx, hy);
      drawArm(fctx, skinned.hand, ART.hand, hx, hy);
      fctx.restore();
    }
    if (turning) return;

    // Pen: slides to its target (about 0.1 s), on whole art pixels so it stays crisp.
    const [tx, ty, busy] = penTarget(now);
    const k = reduced ? 1 : 1 - Math.exp(-dt / 45);
    pen.x += (tx - pen.x) * k; pen.y += (ty - pen.y) * k;
    let px = pen.x, py = pen.y, twirl = -1;
    if (busy) {
      idle.next = now + 2500 + Math.random() * 2500; idle.kind = null;
      if (now - lastKey < 220 && !reduced) { px += Math.sin(now / 35); py += Math.cos(now / 28) * 0.6; }   // writing
    } else if (!reduced) {
      if (!idle.kind && now > idle.next) { idle.kind = Math.random() < 0.5 ? 'tap' : 'twirl'; idle.start = now; }
      const t = now - idle.start;
      if (idle.kind === 'tap') { py -= [0, 2, 0, 2, 0][Math.min(4, Math.floor(t / 90))]; if (t > 450) idle.kind = null; }
      if (idle.kind === 'twirl') { twirl = Math.floor(t / 110); if (twirl >= ART.twirl.n * 2) { idle.kind = null; twirl = -1; } else twirl %= ART.twirl.n; }
      if (!idle.kind && idle.next < now) idle.next = now + 3500 + Math.random() * 3000;
    }

    // The tick stays a moment after it is drawn.
    const tp = (now - tickAt) / 450;
    if (tp > 0 && tp < 3) {
      fctx.globalAlpha = tp < 2 ? 1 : 3 - tp; fctx.fillStyle = INK;
      const steps = Math.floor(Math.min(1, tp) * 12);
      for (let i = 0; i <= steps; i++) {
        const f = i / 12, seg = f < 0.4 ? 0 : 1, g = seg ? (f - 0.4) / 0.6 : f / 0.4;
        const a = TICK[seg], b = TICK[seg + 1];
        fctx.fillRect(Math.round(a[0] + (b[0] - a[0]) * g), Math.round(a[1] + (b[1] - a[1]) * g), 1, 1);
      }
      fctx.globalAlpha = 1;
    }

    px = Math.round(px - ART.pen.tip[0]); py = Math.round(py - ART.pen.tip[1]);
    if (skinned.pen) drawArm(fctx, skinned.pen, ART.pen, px, py);
    if (twirl >= 0 && skinned.twirl) strip(fctx, skinned.twirl, ART.twirl, twirl, px - ART.twirl.at[0], py - ART.twirl.at[1]);
    else if (skinned.pen) fctx.drawImage(skinned.pen, px, py);
  }
  layout();
  requestAnimationFrame(frame);
})();
