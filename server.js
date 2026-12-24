/* =====================================================================
 * Level Up server — zero dependencies (Node 20.12+).
 *
 *  GET  /             -> the app (index.html, css, js, icons, scenes)
 *  GET  /api/health   -> is the AI configured? how many replies are left today?
 *  POST /api/entry    -> { text, name, topics } -> AI reads the journal entry
 *
 * The browser never sees the API key and never sends a prompt: this server
 * builds the prompt from ai-prompt.txt, so the endpoint can only be used for
 * journal entries (not as a free general chatbot on your bill).
 *
 * MODES
 *   node server.js           this PC only, no limits (personal use)
 *   node server.js --lan     phones on the same Wi-Fi, no limits
 *   PUBLIC=1 node server.js  hosted on the internet: listens on 0.0.0.0, trusts
 *                            the host's proxy for the user's IP, and enforces caps
 *
 * SETTINGS (environment variables, or a .env file next to this script)
 *   OPENROUTER_API_KEY     OpenRouter key (preferred when present)
 *   QWEN_MODEL             default qwen/qwen3.7-flash
 *   QWEN_REASONING         "on" lets the model think first (slower, pricier). Default off.
 *   GEMINI_API_KEY         Google AI Studio key (used if no OpenRouter key)
 *   GEMINI_MODEL           default gemini-flash-lite-latest
 *   GEMINI_FALLBACK_MODEL  tried once when the main model is busy
 *   QWEN_API_KEY           Alibaba Cloud DashScope key (+ QWEN_BASE_URL)
 *   PORT                   default 5173 (hosts usually set this)
 *
 *   Public-mode caps (AI replies; after that the app uses its offline reader):
 *   DAILY_LIMIT_PER_DEVICE default 5    per browser/phone per day
 *   DAILY_LIMIT_PER_IP     default 20   per internet connection per day
 *   DAILY_LIMIT_TOTAL      default 2000 for the whole app per day (your wallet guard)
 *   MIN_SECONDS_BETWEEN    default 3    per connection
 * ===================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const ROOT = __dirname;
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch (e) { /* no .env file: use real env vars */ }
const env = process.env;

/* ---------- Provider: OpenRouter > Gemini > DashScope ---------- */
const OPENROUTER = !!env.OPENROUTER_API_KEY;
const GEMINI_KEY = env.GEMINI_API_KEY || env.GOOGLE_API_KEY || '';
const GEMINI = !OPENROUTER && !!GEMINI_KEY;
const KEY = OPENROUTER ? env.OPENROUTER_API_KEY : GEMINI ? GEMINI_KEY : (env.QWEN_API_KEY || env.DASHSCOPE_API_KEY || '');
const BASE = (OPENROUTER ? 'https://openrouter.ai/api/v1'
  : GEMINI ? 'https://generativelanguage.googleapis.com/v1beta/openai'
  : env.QWEN_BASE_URL || 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1').replace(/\/+$/, '');
const MODEL = OPENROUTER ? (env.QWEN_MODEL || 'qwen/qwen3.7-flash')
  : GEMINI ? (env.GEMINI_MODEL || 'gemini-flash-lite-latest')
  : (env.QWEN_MODEL || 'qwen-plus');
const FALLBACK_MODEL = GEMINI ? (env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash-lite') : '';
const PROVIDER = OPENROUTER ? 'OpenRouter' : GEMINI ? 'Google AI Studio' : 'DashScope';

/* ---------- Mode ---------- */
const PUBLIC = env.PUBLIC === '1';
const LAN = PUBLIC || process.argv.includes('--lan') || env.LAN === '1';
const PORT = Number(env.PORT) || 5173;
const LIMITS = {
  device: Number(env.DAILY_LIMIT_PER_DEVICE) || 5,
  ip: Number(env.DAILY_LIMIT_PER_IP) || 20,
  total: Number(env.DAILY_LIMIT_TOTAL) || 2000,
  gapMs: (Number(env.MIN_SECONDS_BETWEEN) || 3) * 1000,
};
// Owner accounts: no daily AI cap. Supabase user ids, comma separated (default: the "klomba" account).
const OWNER_IDS = new Set((env.OWNER_USER_IDS || '90ed9292-73ac-4174-ae04-25cc9ddbf16b').split(',').map(s => s.trim()).filter(Boolean));
const SUPABASE_URL = 'https://tyfmrlsumuztyowneglb.supabase.co';
const SUPABASE_KEY = 'sb_publishable_BB-lP2XuvXqHMN--h-HUrA_T8wWP8zX';   // public key, same as js/cloud.js
const PROMPT = fs.readFileSync(path.join(ROOT, 'ai-prompt.txt'), 'utf8');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg',
};
// Only these files/folders are ever served.
const PUBLIC_FILES = /^(index\.html|privacy\.html|manifest\.webmanifest|sw\.js|(css|js|icons|scenes|ui)\/[\w.-]+)$/;
const APP_DIRS = ['css', 'js', 'icons', 'scenes', 'ui'];

// The offline app cache (sw.js) gets the list of app files plus a hash of their
// contents, so every change to the app ships as a new, complete offline copy.
function appFiles() {
  const list = ['index.html', 'privacy.html', 'manifest.webmanifest'];
  for (const dir of APP_DIRS) {
    if (!fs.existsSync(path.join(ROOT, dir))) continue;
    for (const f of fs.readdirSync(path.join(ROOT, dir)).sort()) if (PUBLIC_FILES.test(dir + '/' + f)) list.push(dir + '/' + f);
  }
  return list;
}
// Browsers ask for sw.js on every page load. Hashing every app file (about 9 MB) each time made
// each load wait on the disk, so the hash is reused until a file's size or time changes.
let swCache = null;
function serviceWorker() {
  const files = appFiles();
  const stamp = files.map(f => { const st = fs.statSync(path.join(ROOT, f)); return f + ':' + st.size + ':' + st.mtimeMs; }).join('|');
  if (swCache && swCache.stamp === stamp) return swCache.body;
  const hash = crypto.createHash('sha256');
  for (const f of files) hash.update(f).update(fs.readFileSync(path.join(ROOT, f)));
  const build = JSON.stringify({ id: hash.digest('hex').slice(0, 12), files });
  const body = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').replace(/\/\*BUILD\*\/[\s\S]*?\/\*END\*\//, build);
  swCache = { stamp, body };
  return body;
}

const APP_ORIGINS = new Set(['https://localhost', 'capacitor://localhost']);

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com 'unsafe-inline'; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com https://tyfmrlsumuztyowneglb.supabase.co; frame-ancestors 'none'",
};

function send(res, status, body, type = 'application/json', extra = {}) {
  res.writeHead(status, Object.assign({ 'Content-Type': type, 'Cache-Control': 'no-store' }, SECURITY_HEADERS, extra));
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, limit = 32 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('Body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/* ---------- Daily caps (public mode). In memory: they also reset if the server restarts. ---------- */
const utcDay = () => new Date().toISOString().slice(0, 10);
const usage = { day: utcDay(), device: new Map(), ip: new Map(), last: new Map(), total: 0 };
function rollDay() {
  if (usage.day !== utcDay()) { usage.day = utcDay(); usage.device.clear(); usage.ip.clear(); usage.last.clear(); usage.total = 0; }
}
// Behind a host's proxy, use the IP the proxy saw: the LAST X-Forwarded-For entry (the
// one the host added — the first entry can be faked by the visitor). Cloudflare's own
// CF-Connecting-IP header is trusted too, but only when BEHIND_CLOUDFLARE=1 says this
// deployment actually sits behind Cloudflare: otherwise that header is just more text
// a visitor can set themselves, and trusting it would let anyone claim a fresh IP on
// every request and dodge the per-IP daily cap.
const BEHIND_CLOUDFLARE = env.BEHIND_CLOUDFLARE === '1';
function clientIp(req) {
  if (PUBLIC) {
    if (BEHIND_CLOUDFLARE) {
      const cf = req.headers['cf-connecting-ip'];
      if (cf) return String(cf).trim();
    }
    const fwd = req.headers['x-forwarded-for'];
    if (fwd) return String(fwd).split(',').pop().trim();
  }
  return (req.socket.remoteAddress || '').trim();
}
function deviceId(req) {
  const id = String(req.headers['x-device-id'] || '');
  return /^[a-f0-9-]{36}$/.test(id) ? id : 'none';
}
/* ---------- Owner check ----------
 * The app sends the signed-in user's Supabase access token. Supabase itself confirms
 * who it belongs to (a header can't be faked this way). Answers are kept for 10 minutes. */
const ownerCache = new Map();   // token -> { owner, until }
async function isOwner(req) {
  const m = /^Bearer ([\w.-]{20,4096})$/.exec(req.headers.authorization || '');
  if (!m || !OWNER_IDS.size) return false;
  const token = m[1], now = Date.now(), hit = ownerCache.get(token);
  if (hit && hit.until > now) return hit.owner;
  let owner = false;
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(5000) });
    if (r.ok) owner = OWNER_IDS.has((await r.json()).id);
  } catch (e) { return false; }   // Supabase unreachable: treat as a normal user, don't cache
  if (ownerCache.size > 500) ownerCache.clear();
  ownerCache.set(token, { owner, until: now + 10 * 60 * 1000 });
  return owner;
}
const UNLIMITED = { unlimited: true };

function quotaFor(req) {
  if (!PUBLIC) return null;
  rollDay();
  const used = usage.device.get(deviceId(req)) || 0;
  return { limit: LIMITS.device, remaining: Math.max(0, LIMITS.device - used) };
}
// Returns null if allowed, or a reason string.
function checkLimits(req) {
  if (!PUBLIC) return null;
  rollDay();
  const ip = clientIp(req), dev = deviceId(req), now = Date.now();
  if (dev === 'none') return 'missing device id';
  if (now - (usage.last.get(ip) || 0) < LIMITS.gapMs) return 'slow down';
  if ((usage.device.get(dev) || 0) >= LIMITS.device) return 'daily limit reached';
  if ((usage.ip.get(ip) || 0) >= LIMITS.ip) return 'daily limit reached';
  if (usage.total >= LIMITS.total) return 'the app reached its daily AI budget';
  return null;
}
function countUse(req) {
  if (!PUBLIC) return;
  const ip = clientIp(req), dev = deviceId(req);
  usage.last.set(ip, Date.now());
  usage.device.set(dev, (usage.device.get(dev) || 0) + 1);
  usage.ip.set(ip, (usage.ip.get(ip) || 0) + 1);
  usage.total++;
}

/* ---------- Build the prompt from the user's skills (sanitised) ---------- */
const MAX_KEYWORDS = 12;    // and with KEYWORDS_SENT in js/qwen.js
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').slice(0, n).trim();
function buildMessages(body) {
  const text = clean(body.text, 2000);
  const name = clean(body.name, 24) || 'Buddy';
  // Every skill goes to the AI (there is no skill limit), so none is left out of the count.
  // Each keeps up to MAX_KEYWORDS keywords.
  const list = Array.isArray(body.topics) ? body.topics : [];
  const topics = list
    .filter(t => t && /^[a-z0-9-]{1,40}$/.test(t.id))
    .map(t => `- ${t.id}: ${clean(t.name, 40)}${t.negative === true ? ' [bad habit]' : ''} (keywords: ${(Array.isArray(t.keywords) ? t.keywords : []).slice(0, MAX_KEYWORDS).map(k => clean(k, 30)).join(', ')})`);
  if (!text || !topics.length) return null;
  // A few short lines the page builds from the journal (streak, skill levels, recent entries).
  const memory = (Array.isArray(body.memory) ? body.memory : []).slice(0, 14).map(l => '- ' + clean(l, 220)).filter(l => l.length > 2);
  // A function replacer (not a string) is used so a journal name/skill/memory line
  // containing "$&", "$'", "$`" etc. is inserted literally and can't splice other
  // parts of this template into the prompt (String.replace treats a string
  // replacement's $-sequences as special, even though the matched text never came
  // from this string).
  const system = PROMPT.replace('{{NAME}}', () => name).replace('{{SKILLS}}', () => topics.join('\n'))
    .replace('{{MEMORY}}', () => (memory.length ? memory.join('\n') : '(nothing yet: this is one of their first entries)'));
  return [{ role: 'system', content: system }, { role: 'user', content: text }];
}

async function callAI(messages) {
  const payload = { messages, temperature: 0.2, max_tokens: 500 };
  if (OPENROUTER && env.QWEN_REASONING !== 'on') payload.reasoning = { enabled: false };
  if (!OPENROUTER && !GEMINI) payload.response_format = { type: 'json_object' };
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY };
  if (OPENROUTER) { headers['HTTP-Referer'] = env.PUBLIC_URL || 'http://localhost:' + PORT; headers['X-Title'] = 'Level Up Journal'; }
  const call = model => fetch(BASE + '/chat/completions', {
    method: 'POST', headers, body: JSON.stringify(Object.assign({ model }, payload)), signal: AbortSignal.timeout(30000),
  });
  let r = await call(MODEL);
  if ((r.status === 429 || r.status === 503) && FALLBACK_MODEL && FALLBACK_MODEL !== MODEL) r = await call(FALLBACK_MODEL);
  if (!r.ok) throw Object.assign(new Error('AI provider HTTP ' + r.status), { status: r.status });
  const j = await r.json();
  const content = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
  if (typeof content !== 'string') throw new Error('Empty AI reply');
  return content;
}

async function entryRoute(req, res) {
  if (!KEY) return send(res, 503, { error: 'AI is not configured on this server' });
  const owner = await isOwner(req);
  const quota = () => (owner ? UNLIMITED : quotaFor(req));
  const blocked = owner ? null : checkLimits(req);
  if (blocked) return send(res, 429, { error: blocked, quota: quota() });
  let body;
  try { body = JSON.parse(await readBody(req, 256 * 1024)); } catch (e) { return send(res, 400, { error: 'Bad request' }); }
  const messages = buildMessages(body);
  if (!messages) return send(res, 400, { error: 'text and topics required' });
  if (!owner) countUse(req);                     // count before calling, so parallel spam can't slip through
  try {
    const content = await callAI(messages);
    send(res, 200, { content, quota: quota() });
  } catch (e) {
    // Never log or echo journal text: entries are private.
    console.error('AI call failed:', e.message);
    send(res, 502, { error: 'AI is unavailable right now', quota: quota() });
  }
}

const gzCache = new Map();                       // file -> { size, mtime, gz }: compress each version once
function gzipped(file, data) {
  const st = fs.statSync(file), hit = gzCache.get(file);
  if (hit && hit.size === st.size && hit.mtime === st.mtimeMs) return hit.gz;
  const gz = zlib.gzipSync(data, { level: 9 });
  gzCache.set(file, { size: st.size, mtime: st.mtimeMs, gz });
  return gz;
}

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html'; } catch (e) { return send(res, 400, 'Bad path', 'text/plain'); }
  // tools/ (the animation editor) is for this computer only, never served when hosted.
  if (!PUBLIC_FILES.test(rel) && (PUBLIC || !/^tools\/[\w.-]+$/.test(rel))) return send(res, 404, 'Not found', 'text/plain');
  if (rel === 'sw.js') {
    try { return send(res, 200, serviceWorker(), TYPES['.js'], { 'Cache-Control': 'no-cache' }); }
    catch (e) { return send(res, 500, 'Offline cache unavailable', 'text/plain'); }
  }
  const file = path.join(ROOT, rel);
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const extra = { 'Cache-Control': rel === 'index.html' ? 'no-cache' : 'public, max-age=300', 'Vary': 'Accept-Encoding' };
    // Text files (the game's scripts are about 1 MB) go out gzipped when the browser accepts it:
    // about 4 times less to download on a phone. PNGs are already compressed.
    if (/^text\/|json/.test(type) && data.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      return send(res, 200, gzipped(file, data), type, Object.assign(extra, { 'Content-Encoding': 'gzip' }));
    }
    send(res, 200, data, type, extra);
  });
}

http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  // The Android/iPhone app runs from its own origin (https://localhost or capacitor://localhost)
  // and calls the AI here: allow only those origins, and only for /api/.
  if (pathname.startsWith('/api/')) {
    const origin = req.headers.origin, app = APP_ORIGINS.has(origin);
    if (app) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
    if (req.method === 'OPTIONS') {
      // No body and no Content-Type, and no-transform: otherwise the host's proxy
      // compresses the empty reply and older Android WebViews fail to decode it.
      res.writeHead(204, Object.assign({ 'Cache-Control': 'no-store, no-transform' }, app ? {
        'Access-Control-Allow-Methods': 'GET, POST',
        'Access-Control-Allow-Headers': 'Content-Type, X-Device-Id, Authorization',
        'Access-Control-Max-Age': '86400',
      } : {}));
      return res.end();
    }
  }
  if (pathname === '/api/health') {
    return isOwner(req).then(owner => send(res, 200, { ai: !!KEY, model: PUBLIC ? undefined : MODEL, quota: owner ? UNLIMITED : quotaFor(req) }));
  }
  if (pathname === '/api/entry' && req.method === 'POST') return entryRoute(req, res);
  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, pathname);
  send(res, 405, 'Method not allowed', 'text/plain');
}).listen(PORT, LAN ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`Level Up running at http://localhost:${PORT}${PUBLIC ? '  (PUBLIC mode)' : ''}`);
  if (LAN && !PUBLIC) {
    const ips = Object.values(require('os').networkInterfaces()).flat()
      .filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
    console.log('On your iPhone (same Wi-Fi), open in Safari:');
    ips.forEach(ip => console.log(`   http://${ip}:${PORT}`));
    console.log('Then tap Share -> Add to Home Screen.');
  }
  if (PUBLIC) console.log(`Caps: ${LIMITS.device}/device, ${LIMITS.ip}/IP, ${LIMITS.total} total AI replies per day`);
  console.log(KEY ? `AI enabled via ${PROVIDER} (model ${MODEL})` : 'AI disabled: put OPENROUTER_API_KEY in .env to enable. Using the offline reader.');
});
