/* =====================================================================
 * Art pack: every animation as PNG sprite sheets, cut into layers.
 * Used by the animation editor (tools/animator.html, "Export PNG art pack").
 *
 * Why PNG sprite sheets: lossless, keeps transparency, and every pixel-art
 * tool opens them (Aseprite, LibreSprite, Piskel, Photoshop, GIMP).
 * A sheet is one row of frames, each frame W x H (see animation.json), so
 * the layers of one animation line up exactly when stacked.
 *
 * Buddy is "clean": no clothes, base skin.
 * ===================================================================== */
window.ArtExport = (function () {
  const DEFAULT_FRAMES = 24, DEFAULT_MS = 100;

  const blank = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  function sheet(canvases) {
    const { w, h } = LU.Sprite.SIZE, c = blank(w * canvases.length, h), g = c.getContext('2d');
    canvases.forEach((x, i) => g.drawImage(x, i * w, 0));
    return c;
  }
  function stack(...layers) {
    const c = blank(layers[0].width, layers[0].height), g = c.getContext('2d');
    layers.forEach(l => g.drawImage(l, 0, 0));
    return c;
  }
  const empty = c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return false; return true; };
  const sameAll = cs => { const a = cs[0].toDataURL(); return cs.every(c => c.toDataURL() === a); };
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  // The frames an animation plays: the edited version if there is one, else the original sampled.
  function framesOf(name) {
    const o = LU.Sprite.overrides()[name];
    if (o && o.frames && o.frames.length) return { frameMs: o.frameMs || DEFAULT_MS, frames: o.frames, edited: true };
    return { frameMs: DEFAULT_MS, frames: Array.from({ length: DEFAULT_FRAMES }, (_, i) => ({ t: 1000 + i * DEFAULT_MS, patch: null })), edited: false };
  }

  // Yields { path, canvas } or { path, text }.
  function* animation(name) {
    const { frameMs, frames, edited } = framesOf(name);
    const fr = frames.map(f => LU.Sprite.artFrame(name, f.t, { patch: f.patch }));
    const dir = `animations/${name}/`;
    const partNames = [];
    for (const f of fr) for (const p of f.parts) if (!partNames.includes(p.name) && !empty(p.canvas)) partNames.push(p.name);   // bottom to top, skip empty ones
    const { w, h } = LU.Sprite.SIZE;
    const pick = (f, part) => (f.parts.find(p => p.name === part) || {}).canvas || blank(w, h);
    const bgs = fr.map(f => f.bg), moving = !sameAll(bgs);
    yield { path: dir + 'scene.png', canvas: fr[0].bg };
    if (moving) yield { path: dir + 'scene-sheet.png', canvas: sheet(bgs) };
    const hasProps = fr.some(f => !empty(f.props));
    if (hasProps) yield { path: dir + 'props-sheet.png', canvas: sheet(fr.map(f => f.props)) };
    yield { path: dir + 'buddy-sheet.png', canvas: sheet(fr.map(f => f.buddy)) };
    for (const part of partNames) yield { path: `${dir}buddy-parts/${slug(part)}-sheet.png`, canvas: sheet(fr.map(f => pick(f, part))) };
    yield { path: dir + 'preview-sheet.png', canvas: sheet(fr.map(f => stack(f.bg, f.props, f.buddy))) };
    yield {
      path: dir + 'animation.json',
      text: JSON.stringify({
        name, label: fr[0].label, scene: fr[0].scene, edited,
        frameWidth: w, frameHeight: h, frames: fr.length, frameMs,
        layersBottomToTop: [moving ? 'scene-sheet.png' : 'scene.png', hasProps ? 'props-sheet.png' : null,
          ...partNames.map(p => `buddy-parts/${slug(p)}-sheet.png`)].filter(Boolean),
        note: 'Every sheet is one row of frames, each frameWidth x frameHeight. Stack the layers in this order. 1 pixel = the finest pixel of the game.',
      }, null, 2),
    };
  }

  function* all() {
    yield { path: 'README.txt', text: README };
    for (const p of LU.Sprite.artParts()) {
      const folder = p.kind === 'face' ? 'character/faces/' : p.kind === 'prop' ? 'character/props/' : 'character/parts/';
      yield { path: folder + slug(p.name) + '.png', canvas: p.canvas };
    }
    // Each scene once, empty: taken from the first animation that plays there.
    const seen = new Set();
    for (const name of LU.Sprite.POSES) {
      const f = LU.Sprite.artFrame(name, 1000);
      if (seen.has(f.scene)) continue;
      seen.add(f.scene);
      yield { path: `scenes/${f.scene}-day.png`, canvas: f.bg };
      yield { path: `scenes/${f.scene}-night.png`, canvas: LU.Sprite.artFrame(name, 1000, { night: true }).bg };
    }
    for (const name of LU.Sprite.POSES) yield* animation(name);
  }

  const toBlob = item => item.text != null ? new Blob([item.text], { type: 'text/plain' }) : new Promise(r => item.canvas.toBlob(r, 'image/png'));

  // Writes the pack into a folder the user picks (Chrome / Edge).
  async function saveToFolder(onProgress) {
    if (!window.showDirectoryPicker) throw new Error('Saving a folder needs Chrome or Edge.');
    const root = await window.showDirectoryPicker({ mode: 'readwrite' });
    let n = 0;
    for (const item of all()) {
      const parts = item.path.split('/');
      let dir = root;
      for (const d of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(d, { create: true });
      const fh = await dir.getFileHandle(parts[parts.length - 1], { create: true });
      const wr = await fh.createWritable();
      await wr.write(await toBlob(item)); await wr.close();
      if (onProgress) onProgress(++n, item.path);
    }
    return n;
  }

  const README = `Level Up art pack (PNG)
=======================

Buddy is clean here: no clothes, base skin. 1 pixel = the finest pixel in the game
(the game shows it pixelated and scaled up). Zoom in and use a pencil, not a brush.

character/parts/   each body part on its own (head, torso, arm, leg, squat legs, crossed legs)
character/faces/   Buddy standing, one picture per face
character/props/   small props (dumbbell, guitar, z, note, bulb)
scenes/            every background, empty, day and night
animations/<name>/ one folder per animation:
   scene.png             the empty background (scene-sheet.png too if it moves)
   props-sheet.png       furniture and items, without Buddy
   buddy-sheet.png       Buddy alone, every frame
   buddy-parts/          Buddy split into body parts, one sheet each (head, face, arms, legs...)
   preview-sheet.png     everything together, to see the animation
   animation.json        frame size, frame count, milliseconds per frame, layer order

A sheet is one row of frames. In Aseprite: File > Import Sprite Sheet, type "Horizontal strip",
size = frameWidth x frameHeight from animation.json. Do that for each layer you want to edit.

To change how an animation moves (positions, faces, timing) use the editor instead:
run the app on your computer (npm start) and open http://localhost:5173/tools/animator.html
`;

  return { all, animation, saveToFolder, framesOf, sheet, stack, blank };
})();
