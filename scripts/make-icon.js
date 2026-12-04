/* Makes the Android launcher icons from the website icon (icons/icon-512.png,
 * Buddy's face), so the app and the site look the same.
 *   - legacy square + round icons, adaptive foreground, adaptive background colour
 * Run: node scripts/make-icon.js   (no dependencies: tiny PNG reader/writer below) */
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const ROOT = path.join(__dirname, '..');

/* ---------- PNG reader (8-bit RGBA, not interlaced: what icons/ uses) ---------- */
function readPng(file) {
  const b = fs.readFileSync(file);
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  if (b[24] !== 8 || b[25] !== 6 || b[28] !== 0) throw new Error(file + ': expected 8-bit RGBA, not interlaced');
  const idat = [];
  for (let o = 8; o < b.length;) {
    const len = b.readUInt32BE(o), type = b.toString('ascii', o + 4, o + 8);
    if (type === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * 4, out = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? out[y * stride + x - 4] : 0, up = y ? out[(y - 1) * stride + x] : 0, c = x >= 4 && y ? out[(y - 1) * stride + x - 4] : 0;
      const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
      const pred = [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f];
      out[y * stride + x] = (line[x] + pred) & 255;
    }
  }
  return { w, h, data: out };
}

/* ---------- PNG writer ---------- */
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = b => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/* ---------- resize (nearest neighbour keeps the pixel art sharp) ---------- */
const src = readPng(path.join(ROOT, 'icons/icon-512.png'));
const BG = [...src.data.subarray(0, 3)];                      // the icon's own background colour (top-left pixel)

// size: output size; content: share of it the source icon fills; round: clear outside a circle.
function render(size, { content, round }) {
  const art = Math.round(size * content), off = Math.floor((size - art) / 2), r = size / 2;
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (round && (x + 0.5 - r) ** 2 + (y + 0.5 - r) ** 2 > r * r) continue;
    const i = (y * size + x) * 4;
    const sx = Math.floor((x - off) * src.w / art), sy = Math.floor((y - off) * src.h / art);
    if (sx >= 0 && sy >= 0 && sx < src.w && sy < src.h) src.data.copy(out, i, (sy * src.w + sx) * 4, (sy * src.w + sx) * 4 + 4);
    else { out[i] = BG[0]; out[i + 1] = BG[1]; out[i + 2] = BG[2]; out[i + 3] = 255; }
  }
  return png(size, size, out);
}

const write = (rel, buf) => { const f = path.join(ROOT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); };
const RES = 'android/app/src/main/res/';
const DENSITY = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [d, k] of Object.entries(DENSITY)) {
  write(`${RES}mipmap-${d}/ic_launcher.png`, render(48 * k, { content: 1 }));
  write(`${RES}mipmap-${d}/ic_launcher_round.png`, render(48 * k, { content: 0.9, round: true }));
  // Adaptive icon: Android crops the outer part, so the face sits in the middle.
  write(`${RES}mipmap-${d}/ic_launcher_foreground.png`, render(108 * k, { content: 0.64 }));
}
const hex = '#' + BG.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
write(`${RES}values/ic_launcher_background.xml`, `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${hex}</color>\n</resources>\n`);
console.log('Android icons made from icons/icon-512.png, background ' + hex);
