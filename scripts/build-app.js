/* Copies the app files into app-www/ for the phone app (Capacitor).
 * Same files the website serves (index.html, css, js, icons, scenes, ui), minus the
 * service worker, plus Capacitor's small bridge script loaded first so
 * the app knows it runs on a phone. Run: npm run app:build */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'app-www');
const FILE = /^(index\.html|manifest\.webmanifest|(css|js|icons|scenes|ui)\/[\w.-]+)$/;

fs.rmSync(OUT, { recursive: true, force: true });
const copy = rel => { fs.mkdirSync(path.dirname(path.join(OUT, rel)), { recursive: true }); fs.copyFileSync(path.join(ROOT, rel), path.join(OUT, rel)); };
copy('index.html'); copy('manifest.webmanifest');
let n = 2;
for (const dir of ['css', 'js', 'icons', 'scenes', 'ui']) {
  for (const f of fs.readdirSync(path.join(ROOT, dir))) if (FILE.test(dir + '/' + f)) { copy(dir + '/' + f); n++; }
}
fs.copyFileSync(require.resolve('@capacitor/core/dist/capacitor.js'), path.join(OUT, 'js/capacitor.js'));
const html = path.join(OUT, 'index.html');
const page = fs.readFileSync(html, 'utf8');
if (!page.includes('<script src="js/config.js">')) throw new Error('index.html: js/config.js script tag not found');
fs.writeFileSync(html, page.replace('<script src="js/config.js">', '<script src="js/capacitor.js"></script>\n  <script src="js/config.js">'));
console.log(`app-www: ${n + 1} files`);
