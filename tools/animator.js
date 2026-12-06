/* =====================================================================
 * Buddy Animator: edit the game's animations frame by frame.
 * ---------------------------------------------------------------------
 * An animation here is { frameMs, frames: [{ t, patch }] }:
 *   t      the moment of the game's original animation this frame shows
 *          (so furniture, props and scenery stay in step);
 *   patch  your changes to Buddy on top of it: move any body part (x, y in
 *          game pixels, steps of 0.5), rotate/mirror arms, bend/straighten
 *          legs, hide parts, change the face;
 *   key    (optional) a key pose: "Fill in-betweens" blends the frames between keys;
 *   hold   (optional) how many frame-times the frame stays on screen (default 1).
 * Save stores it on this computer (the game in another tab updates at once).
 * "Download for project" writes js/anim-overrides.js so it ships with the app.
 * ===================================================================== */
(function () {
  const $ = s => document.querySelector(s);
  const S = LU.Sprite, { w: W, h: H, scale: SCALE } = S.SIZE;

  const PARTS = [['body', 'Whole body'], ['head', 'Head + face'], ['torso', 'Torso'], ['armL', 'Arm L'], ['armR', 'Arm R'],
    ['legL', 'Leg L'], ['legR', 'Leg R'], ['legs', 'Crossed legs']];
  const LAYER_PART = { 'leg L': 'legL', 'leg R': 'legR', torso: 'torso', clothes: 'torso', legs: 'legs', head: 'head', face: 'head',
    'hat & glasses': 'head', 'held item': 'body', 'arm L': 'armL', 'arm R': 'armR', 'buddy (lying down)': 'body' };
  const ARMS = ['armL', 'armR'], LEGS = ['legL', 'legR'];

  let name = '', data = null, cur = 0, sel = 'body', playing = false, undo = [], redo = [];
  const view = { scene: true, props: true, onion: false, night: false, clothes: false };
  const stage = $('#stage'), sctx = stage.getContext('2d');
  sctx.imageSmoothingEnabled = false;

  // The outfit Buddy wears in the game on this computer (for the "Clothes" view).
  function gameOutfit() {
    try { const s = JSON.parse(localStorage.getItem(LU.CONFIG.STORAGE_KEY)); return (s && s.wardrobe && s.wardrobe.wear) || null; } catch (e) { return null; }
  }
  // Clothes fitting: what Buddy wears in the editor (picked in the card), else his game outfit.
  const fit = {};
  const editorOutfit = () => Object.keys(fit).some(k => fit[k]) ? Object.assign({}, gameOutfit() || {}, fit) : gameOutfit();

  /* ---------- Data ---------- */
  const clone = o => JSON.parse(JSON.stringify(o));
  function fromOriginal(count, ms) {
    return { frameMs: ms, frames: Array.from({ length: count }, (_, i) => ({ t: 1000 + i * ms, patch: {} })) };
  }
  function load(n) {
    name = n;
    const o = S.overrides()[n];
    data = o && o.frames && o.frames.length ? clone(o) : fromOriginal(+$('#count').value || 24, +$('#ms').value || 100);
    data.frames.forEach(f => { f.patch = f.patch || {}; });
    $('#count').value = data.frames.length; $('#ms').value = data.frameMs;
    cur = 0; undo = []; redo = []; cache.clear();
    renderAll();
  }
  const savedJson = () => JSON.stringify(S.localOverrides()[name] || null);
  const isEdited = () => data.frames.some(f => Object.keys(f.patch).length || f.key || (f.hold || 1) > 1);
  const holdOf = f => f.hold || 1;
  const totalTicks = () => data.frames.reduce((n, f) => n + holdOf(f), 0);
  const shippedJson = () => JSON.stringify((LU.ANIM_OVERRIDES || {})[name] || null);
  function status() {
    const now = JSON.stringify(data), el = $('#status');
    const edited = isEdited();
    const saved = now === savedJson() || (!edited && !S.localOverrides()[name] && !S.overrides()[name]);
    el.textContent = !saved ? 'Unsaved changes' : S.localOverrides()[name] ? (savedJson() === shippedJson() ? 'Saved, in the project' : 'Saved on this computer') : edited ? 'Unsaved changes' : 'Not edited';
    el.className = saved ? '' : 'dirty';
  }
  // Every change goes through here (undo + redraw).
  function change(fn, all = false) {
    undo.push(JSON.stringify(data)); if (undo.length > 200) undo.shift(); redo = [];
    fn();
    clean(data.frames[cur].patch);
    if (all) { cache.clear(); renderAll(); } else { cache.delete(cur); renderFrameThumb(cur); draw(); panel(); status(); }
  }
  // Drop empty bits so the saved file stays small.
  function clean(p) {
    for (const k of Object.keys(p)) {
      if (p[k] && typeof p[k] === 'object') {
        for (const j of Object.keys(p[k])) if (p[k][j] === 0 || p[k][j] === '' || p[k][j] == null || p[k][j] === false && j === 'hide') delete p[k][j];
        if (!Object.keys(p[k]).length) delete p[k];
      } else if (p[k] === '' || p[k] == null) delete p[k];
    }
  }
  const frame = () => data.frames[cur];
  const partPatch = (k = sel) => (frame().patch[k] = frame().patch[k] || {});

  /* ---------- Rendering ---------- */
  const cache = new Map();
  function rendered(i) {
    if (!cache.has(i)) {
      const f = data.frames[i];
      cache.set(i, S.artFrame(name, f.t, { patch: f.patch, night: view.night, outfit: view.clothes ? editorOutfit() : null }));
    }
    return cache.get(i);
  }
  function tint(canvas, color) {
    const c = ArtExport.blank(canvas.width, canvas.height), g = c.getContext('2d');
    g.drawImage(canvas, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
    return c;
  }
  function draw() {
    const r = rendered(cur);
    sctx.clearRect(0, 0, W, H);
    if (view.scene) sctx.drawImage(r.bg, 0, 0);
    if (view.props) sctx.drawImage(r.props, 0, 0);
    if (view.onion && data.frames.length > 1 && !playing) {        // previous frame red, next frame green
      const n = data.frames.length;
      sctx.globalAlpha = 0.35; sctx.drawImage(tint(rendered((cur - 1 + n) % n).buddy, '#ff5a5a'), 0, 0);
      if (n > 2) sctx.drawImage(tint(rendered((cur + 1) % n).buddy, '#5af0a0'), 0, 0);
      sctx.globalAlpha = 1;
    }
    sctx.drawImage(r.buddy, 0, 0);
    if (!playing) {                                         // outline the selected part
      const mine = r.parts.filter(p => LAYER_PART[p.name] === sel || sel === 'body');
      for (const p of mine) {
        const t = tint(p.canvas, '#ffd54f');
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) sctx.drawImage(t, dx, dy);
      }
      for (const p of mine) sctx.drawImage(p.canvas, 0, 0);
    }
    const h = holdOf(frame());
    $('#frameNo').textContent = `Frame ${cur + 1} / ${data.frames.length} · ${data.frameMs} ms${h > 1 ? ' × ' + h : ''} · loop ${(totalTicks() * data.frameMs / 1000).toFixed(2)} s`;
  }
  function renderFrameThumb(i) {
    const el = $('#frames').children[i]; if (!el) return;
    const c = el.querySelector('canvas'), g = c.getContext('2d'), r = rendered(i);
    g.imageSmoothingEnabled = false; g.clearRect(0, 0, W, H);
    g.drawImage(r.bg, 0, 0); g.drawImage(r.props, 0, 0); g.drawImage(r.buddy, 0, 0);
    el.classList.toggle('edited', Object.keys(data.frames[i].patch).length > 0);
    el.classList.toggle('key', !!data.frames[i].key);
    el.querySelector('span').textContent = (i + 1) + (holdOf(data.frames[i]) > 1 ? ' ×' + holdOf(data.frames[i]) : '');
  }
  function renderTimeline() {
    const box = $('#frames'); box.innerHTML = '';
    data.frames.forEach((f, i) => {
      const b = document.createElement('button');
      b.className = 'frame'; b.setAttribute('aria-current', String(i === cur)); b.setAttribute('aria-label', 'Frame ' + (i + 1));
      b.innerHTML = `<canvas width="${W}" height="${H}"></canvas><span>${i + 1}</span>`;
      b.addEventListener('click', () => go(i));
      box.appendChild(b);
      renderFrameThumb(i);
    });
  }
  function panel() {
    document.querySelectorAll('#parts button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.part === sel)));
    const p = frame().patch[sel] || {};
    $('#px').value = p.x || 0; $('#py').value = p.y || 0;
    $('#armRow').hidden = !ARMS.includes(sel);
    $('#legRow').hidden = !LEGS.includes(sel);
    $('#flip').setAttribute('aria-pressed', String(p.flip != null ? p.flip : sel === 'armR'));
    $('#grid').value = p.grid || '';
    $('#hide').setAttribute('aria-pressed', String(!!p.hide));
    $('#hide').disabled = !(ARMS.includes(sel) || LEGS.includes(sel));
    $('#face').value = frame().patch.face || '';
    $('#ft').value = frame().t;
    $('#key').setAttribute('aria-pressed', String(!!frame().key));
    $('#hold').value = holdOf(frame());
    $('#paste').disabled = !poseClip;
  }
  function renderAll() { renderTimeline(); draw(); panel(); status(); }
  function go(i) {
    cur = (i + data.frames.length) % data.frames.length;
    document.querySelectorAll('.frame').forEach((el, j) => el.setAttribute('aria-current', String(j === cur)));
    const el = $('#frames').children[cur]; if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    draw(); panel();
  }

  /* ---------- Playback ---------- */
  let playStart = 0, raf = 0;
  function play(on) {
    playing = on; $('#play').textContent = on ? '❚❚ Pause' : '▶ Play';
    cancelAnimationFrame(raf);
    if (!on) { draw(); return; }
    const speed = +$('#speed').value || 1, before = data.frames.slice(0, cur).reduce((n, f) => n + holdOf(f), 0);
    playStart = performance.now() - before * data.frameMs / speed;
    const tick = now => {
      let k = Math.floor((now - playStart) * speed / data.frameMs) % totalTicks(), i = 0;
      while (k >= holdOf(data.frames[i])) { k -= holdOf(data.frames[i]); i++; }
      if (i !== cur) go(i);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  /* ---------- Stage: pick and drag parts ---------- */
  const toPx = e => { const r = stage.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
  function partAt(x, y) {
    const parts = rendered(cur).parts;
    for (let i = parts.length - 1; i >= 0; i--) {
      const a = parts[i].canvas.getContext('2d').getImageData(Math.floor(x), Math.floor(y), 1, 1).data[3];
      if (a) return LAYER_PART[parts[i].name] || 'body';
    }
    return null;
  }
  let drag = null;
  stage.addEventListener('pointerdown', e => {
    if (playing) play(false);
    const [x, y] = toPx(e), hit = partAt(x, y);
    if (hit) { sel = hit; panel(); draw(); }
    const p = frame().patch[sel] || {};
    drag = { x, y, ox: p.x || 0, oy: p.y || 0, moved: false };
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', e => {
    if (!drag) return;
    const [x, y] = toPx(e);
    const nx = drag.ox + Math.round((x - drag.x) / SCALE * 2) / 2, ny = drag.oy + Math.round((y - drag.y) / SCALE * 2) / 2;   // half-pixel steps
    const p = frame().patch[sel] || {};
    if (nx === (p.x || 0) && ny === (p.y || 0)) return;
    if (!drag.moved) { undo.push(JSON.stringify(data)); redo = []; drag.moved = true; }
    partPatch().x = nx; partPatch().y = ny; clean(frame().patch);
    cache.delete(cur); draw(); panel();
  });
  stage.addEventListener('pointerup', () => { if (drag && drag.moved) { renderFrameThumb(cur); status(); } drag = null; });

  /* ---------- Controls ---------- */
  for (const [k, label] of PARTS) {
    const b = document.createElement('button'); b.textContent = label; b.dataset.part = k;
    b.addEventListener('click', () => { sel = k; panel(); draw(); });
    $('#parts').appendChild(b);
  }
  $('#face').innerHTML = '<option value="">as animated</option>' + S.FACES.map(f => `<option value="${f}">${f}</option>`).join('');
  $('#anim').innerHTML = S.POSES.map(p => `<option value="${p}">${S.label(p)}${S.overrides()[p] ? ' •' : ''}</option>`).join('');
  const refreshAnimList = () => [...$('#anim').options].forEach(o => { o.textContent = S.label(o.value) + (S.overrides()[o.value] ? ' •' : ''); });

  const nudge = (dx, dy) => change(() => { const p = partPatch(); p.x = (p.x || 0) + dx; p.y = (p.y || 0) + dy; });
  $('#px').addEventListener('change', e => change(() => { partPatch().x = Math.round(+e.target.value * 2) / 2 || 0; }));
  $('#py').addEventListener('change', e => change(() => { partPatch().y = Math.round(+e.target.value * 2) / 2 || 0; }));
  const rotate = () => { if (!ARMS.includes(sel)) return; change(() => { const p = partPatch(); p.rot = ((p.rot || 0) + 90) % 360; if (!p.rot) p.rot = 360; }); };
  $('#rot').addEventListener('click', rotate);
  const mirror = () => { if (!ARMS.includes(sel)) return; change(() => { const p = partPatch(), now = p.flip != null ? p.flip : sel === 'armR'; p.flip = !now; if (p.flip === (sel === 'armR')) delete p.flip; }); };
  $('#flip').addEventListener('click', mirror);
  $('#grid').addEventListener('change', e => change(() => { partPatch().grid = e.target.value; }));
  const hide = () => { if (!(ARMS.includes(sel) || LEGS.includes(sel))) return; change(() => { const p = partPatch(); p.hide = !p.hide; }); };
  $('#hide').addEventListener('click', hide);
  $('#resetPart').addEventListener('click', () => change(() => { delete frame().patch[sel]; if (sel === 'body') delete frame().patch.body; }));
  $('#face').addEventListener('change', e => change(() => { frame().patch.face = e.target.value; }));
  $('#ft').addEventListener('change', e => change(() => { frame().t = Math.max(0, Math.round(+e.target.value) || 0); }));
  // Key poses, holds, copy/paste of a pose.
  let poseClip = null;
  const toggleKey = () => change(() => { if (frame().key) delete frame().key; else frame().key = true; });
  $('#key').addEventListener('click', toggleKey);
  $('#hold').addEventListener('change', e => change(() => { const v = Math.max(1, Math.min(12, Math.round(+e.target.value) || 1)); if (v > 1) frame().hold = v; else delete frame().hold; }, true));
  const copyPose = () => { poseClip = clone(frame().patch); panel(); };
  const pastePose = () => { if (poseClip) change(() => { frame().patch = clone(poseClip); }); };
  $('#copy').addEventListener('click', copyPose);
  $('#paste').addEventListener('click', pastePose);

  /* In-betweens: every frame between two key poses gets a blend of the two. x/y move along the
   * chosen ease and snap to half pixels; on/off things (rotation, mirror, leg shape, hidden, face)
   * switch halfway. Key frames themselves are never changed. */
  const EASES = { linear: u => u, inout: u => u * u * (3 - 2 * u), out: u => 1 - (1 - u) * (1 - u), in: u => u * u };
  function blend(A, B, u) {
    const p = {};
    for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) {
      if (k === 'face') continue;
      const a = A[k] || {}, b = B[k] || {}, o = Object.assign({}, u < 0.5 ? a : b);
      for (const c of ['x', 'y']) o[c] = Math.round(((a[c] || 0) + ((b[c] || 0) - (a[c] || 0)) * u) * 2) / 2;
      p[k] = o;
    }
    const face = u < 0.5 ? A.face : B.face; if (face) p.face = face;
    clean(p); return p;
  }
  function fillBetweens() {
    const n = data.frames.length, keys = data.frames.map((f, i) => (f.key ? i : -1)).filter(i => i >= 0);
    if (keys.length < 2) { alert('Mark at least two frames as key poses first (◆ Key pose, or K).'); return; }
    const ease = EASES[$('#ease').value] || EASES.inout, pairs = keys.slice(0, -1).map((a, j) => [a, keys[j + 1]]);
    if ($('#loopKeys').checked) pairs.push([keys[keys.length - 1], keys[0] + n]);
    change(() => {
      for (const [a, b] of pairs) {
        const A = data.frames[a].patch, B = data.frames[b % n].patch;
        for (let i = a + 1; i < b; i++) { const f = data.frames[i % n]; if (!f.key) f.patch = blend(A, B, ease((i - a) / (b - a))); }
      }
    }, true);
  }
  $('#tween').addEventListener('click', fillBetweens);

  $('#dup').addEventListener('click', () => change(() => { data.frames.splice(cur + 1, 0, clone(frame())); cur++; }, true));
  $('#del').addEventListener('click', () => { if (data.frames.length < 2) return; change(() => { data.frames.splice(cur, 1); cur = Math.min(cur, data.frames.length - 1); }, true); });
  const move = d => { const j = cur + d; if (j < 0 || j >= data.frames.length) return; change(() => { [data.frames[cur], data.frames[j]] = [data.frames[j], data.frames[cur]]; cur = j; }, true); };
  $('#left').addEventListener('click', () => move(-1));
  $('#right').addEventListener('click', () => move(1));
  $('#resetFrame').addEventListener('click', () => change(() => { frame().patch = {}; }));
  $('#toAll').addEventListener('click', () => {
    if (!confirm('Copy this frame\'s changes (positions, face, hidden parts) to every frame? Other frames lose their own changes.')) return;
    const p = clone(frame().patch);
    change(() => data.frames.forEach(f => { f.patch = clone(p); }), true);
  });
  $('#ms').addEventListener('change', e => change(() => { data.frameMs = Math.max(16, Math.round(+e.target.value) || 100); }, true));
  $('#rebuild').addEventListener('click', () => {
    if (!confirm('Start this animation again from the game\'s original, with ' + $('#count').value + ' frames? Your unsaved changes are lost (Undo brings them back).')) return;
    change(() => { data = fromOriginal(Math.max(1, Math.min(96, +$('#count').value || 24)), Math.max(16, +$('#ms').value || 100)); cur = 0; }, true);
  });
  $('#anim').addEventListener('change', e => {
    if (JSON.stringify(data) !== savedJson() && isEdited() && !confirm('Leave without saving this animation?')) { e.target.value = name; return; }
    play(false); load(e.target.value);
  });
  $('#prev').addEventListener('click', () => { play(false); go(cur - 1); });
  $('#next').addEventListener('click', () => { play(false); go(cur + 1); });
  $('#play').addEventListener('click', () => play(!playing));
  $('#speed').addEventListener('change', () => { if (playing) play(true); });
  for (const k of ['scene', 'props', 'onion', 'night', 'clothes']) {
    const b = $('#' + (k === 'scene' ? 'showScene' : k === 'props' ? 'showProps' : k));
    b.addEventListener('click', () => {
      view[k] = !view[k]; b.setAttribute('aria-pressed', String(view[k]));
      if (k === 'night' || k === 'clothes') { cache.clear(); renderTimeline(); }
      draw();
    });
  }

  function save() {
    S.setOverride(name, clone(data)); refreshAnimList(); status();
  }
  $('#save').addEventListener('click', save);
  $('#revert').addEventListener('click', () => {
    if (!confirm(`Delete your edit of "${S.label(name)}" on this computer and go back to the game's original?`)) return;
    S.setOverride(name, null); refreshAnimList();
    const shipped = (LU.ANIM_OVERRIDES || {})[name];
    if (shipped) alert('This animation also has an edit saved in the project (js/anim-overrides.js). That one still plays until you remove it there.');
    load(name);
  });
  $('#download').addEventListener('click', () => {
    const all = S.overrides();
    const text = `/* Edited animations, made in the animation editor (tools/animator.html, local only:
 * run \`npm start\` and open http://localhost:5173/tools/animator.html).
 * The editor's "Download for project" button writes this whole file.
 * Format per animation: { frameMs, frames: [{ t, patch }] } (see js/sprite.js). */
LU.ANIM_OVERRIDES = ${JSON.stringify(all, null, 1)};
`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
    a.download = 'anim-overrides.js'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    alert(`Saved ${Object.keys(all).length} edited animation(s) as anim-overrides.js.\nPut it in the project's js folder (replace the old one), then commit and push to put it online.`);
  });
  $('#export').addEventListener('click', async () => {
    const b = $('#export'), label = b.textContent;
    b.disabled = true;
    try {
      const n = await ArtExport.saveToFolder((i, path) => { b.textContent = `Exporting ${i}… ${path.split('/').slice(-2).join('/')}`; });
      alert(`Done: ${n} files. Open README.txt in that folder for what is where.`);
    } catch (e) { if (e.name !== 'AbortError') alert(e.message); }
    finally { b.disabled = false; b.textContent = label; }
  });

  addEventListener('keydown', e => {
    if (e.target.closest('input, select')) return;
    const step = e.shiftKey ? 2 : 0.5;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && !getSelection().toString()) { e.preventDefault(); copyPose(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') { e.preventDefault(); pastePose(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (undo.length) { redo.push(JSON.stringify(data)); data = JSON.parse(undo.pop()); cur = Math.min(cur, data.frames.length - 1); cache.clear(); renderAll(); } return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); if (redo.length) { undo.push(JSON.stringify(data)); data = JSON.parse(redo.pop()); cur = Math.min(cur, data.frames.length - 1); cache.clear(); renderAll(); } return; }
    const keys = { ArrowLeft: () => nudge(-step, 0), ArrowRight: () => nudge(step, 0), ArrowUp: () => nudge(0, -step), ArrowDown: () => nudge(0, step),
      ',': () => go(cur - 1), '.': () => go(cur + 1), ' ': () => play(!playing), r: rotate, f: mirror, h: hide,
      k: toggleKey, t: fillBetweens, o: () => $('#onion').click() };
    const fn = keys[e.key] || keys[e.key.toLowerCase()];
    if (fn && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); fn(); }
  });
  addEventListener('beforeunload', e => { if (JSON.stringify(data) !== savedJson() && isEdited()) e.preventDefault(); });

  /* ---------- Clothes fitting ---------- */
  const SLOTS = ['hat', 'glasses', 'shirt', 'pants', 'shoes'];
  for (const slot of SLOTS) {
    const sel = $('#wear-' + slot);
    sel.innerHTML = '<option value="">(game outfit)</option>' + S.items().filter(i => i.slot === slot)
      .map(i => `<option value="${i.id}">${i.name}${i.id.startsWith('t-') || ['dadshoes', 'clogs', 'platform', 'terrace', 'retro', 'moon'].includes(i.id) ? ' (new)' : ''}</option>`).join('');
    sel.addEventListener('change', () => {
      fit[slot] = sel.value || undefined;
      if (slot !== 'shoes' && sel.value) $('#wearMove').value = slot;
      if (!view.clothes) $('#clothes').click(); else { cache.clear(); renderTimeline(); draw(); }
      fitPanel();
    });
  }
  const movingId = () => { const slot = $('#wearMove').value, o = editorOutfit() || {}; return o[slot] || null; };
  function fitPanel() {
    const id = movingId(), at = id && S.wearAt(id);
    $('#wx').value = at ? at[0] : ''; $('#wy').value = at ? at[1] : ''; $('#wrot').value = at ? at[2] || 0 : '';
    $('#wsw').value = at ? Math.round((at[3] || 1) * 100) : ''; $('#wsh').value = at ? Math.round((at[4] || 1) * 100) : '';
    for (const k of ['wx', 'wy', 'wrot', 'wccw', 'wcw', 'wsw', 'wsh', 'wbig', 'wsmall', 'wwide', 'wnarrow', 'wtall', 'wshort']) $('#' + k).disabled = !at;
    const n = Object.keys(S.wearFixes()).length;
    $('#wstatus').dataset.n = n;
    $('#wreset').disabled = !(id && S.wearFixes()[id]);
    $('#wdownload').textContent = `Download wear-fix.js (${n} fitted)`;
  }
  /* A fitting is [x, y], [x, y, degrees] or [x, y, degrees, width, height] (width and height as
   * stretch factors, 1 = as drawn). Trailing defaults are left off. `abs` sets every number at once;
   * otherwise move by dx, dy, turn by `turn` degrees and multiply the size by gw, gh. */
  function moveWear(dx, dy, abs, turn = 0, gw = 1, gh = 1) {
    const id = movingId(); if (!id) return;
    const [x, y, r = 0, w = 1, h = 1] = abs || S.wearAt(id), half = v => Math.round(v * 2) / 2;
    const deg = ((Math.round(abs ? r : r + turn) % 360) + 540) % 360 - 180;   // -180..179
    const size = v => Math.min(4, Math.max(0.25, Math.round(v * 100) / 100));
    const at = abs ? [half(x), half(y)] : [half(x + dx), half(y + dy)];
    const sw = size(w * gw), sh = size(h * gh);
    if (sw !== 1 || sh !== 1) at.push(deg, sw, sh); else if (deg) at.push(deg);
    S.setWearAt(id, at); cache.clear(); renderTimeline(); draw(); fitPanel();
  }
  $('#wearMove').addEventListener('change', fitPanel);
  for (const [b, dx, dy] of [['wl', -1, 0], ['wr', 1, 0], ['wu', 0, -1], ['wd', 0, 1]])
    $('#' + b).addEventListener('click', e => moveWear(dx * (e.shiftKey ? 2 : 0.5), dy * (e.shiftKey ? 2 : 0.5)));
  for (const [b, d] of [['wccw', -1], ['wcw', 1]])
    $('#' + b).addEventListener('click', e => moveWear(0, 0, null, d * (e.shiftKey ? 15 : 5)));
  // Resize (both ways) and stretch (one way): 5% a click, Shift 20%.
  for (const [b, gw, gh] of [['wbig', 1, 1], ['wsmall', -1, -1], ['wwide', 1, 0], ['wnarrow', -1, 0], ['wtall', 0, 1], ['wshort', 0, -1]])
    $('#' + b).addEventListener('click', e => { const k = e.shiftKey ? 0.2 : 0.05; moveWear(0, 0, null, 0, 1 + gw * k, 1 + gh * k); });
  for (const k of ['wx', 'wy', 'wrot', 'wsw', 'wsh']) $('#' + k).addEventListener('change', () => moveWear(0, 0,
    [+$('#wx').value || 0, +$('#wy').value || 0, +$('#wrot').value || 0, (+$('#wsw').value || 100) / 100, (+$('#wsh').value || 100) / 100]));
  $('#wreset').addEventListener('click', () => { const id = movingId(); if (id) { S.setWearAt(id, null); cache.clear(); renderTimeline(); draw(); fitPanel(); } });
  $('#wdownload').addEventListener('click', () => {
    const all = Object.assign({}, LU.WEAR_FIX || {}, S.wearFixes());
    const text = `/* Clothes fittings, made in the animation editor's "Clothes fitting" card (tools/animator.html,
 * local only: run \`npm start\` and open http://localhost:5173/tools/animator.html).
 * The card's "Download wear-fix.js" button writes this whole file.
 * Format: { itemId: [x, y] }, [x, y, degrees] or [x, y, degrees, width, height] in game pixels from the head's (hats, hair,
 * glasses) or the torso's (tops, bottoms) top-left; it replaces the item's own \`at\` in
 * js/sprite.js. The third number turns the item clockwise round its centre; width and height
 * stretch it from its centre (1 = as drawn). */
window.LU = window.LU || {};
LU.WEAR_FIX = ${JSON.stringify(all, null, 1)};
`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
    a.download = 'wear-fix.js'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    alert(`Saved ${Object.keys(all).length} fitting(s) as wear-fix.js.\nPut it in the project's js folder (replace the old one), or just tell Claude it is done: the fittings are also saved on this computer.`);
  });
  fitPanel();

  load(S.POSES[0]);
})();
