/* =====================================================================
 * Level Up service worker: keeps the app itself on the device, so it
 * opens instantly with no connection (and while free hosting is still
 * waking the server up).
 *  - The journal lives in localStorage and never passes through here.
 *  - /api/* (the AI) always goes to the network, never to a cache.
 *  - App files: served from the cache. server.js stamps BUILD below with
 *    a hash of the files, so any deploy changes this file; the browser
 *    then installs the new version as one complete set (no mix of old
 *    and new files) and the next launch uses it.
 *  - Google Fonts: cached after first use, refreshed in the background.
 * ===================================================================== */
const BUILD = /*BUILD*/{ id: 'dev', files: ['index.html'] }/*END*/;
const CACHE = 'levelup-app-' + BUILD.id;
const FONTS = 'levelup-fonts';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache: 'reload' skips the browser's HTTP cache, so the set is really fresh.
    await cache.addAll(BUILD.files.map(f => new Request(f, { cache: 'reload' })));
    await self.skipWaiting(); // pages already open keep the scripts they loaded
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('levelup-app-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/api/')) return; // live data only
    if (url.pathname.startsWith('/tools/')) return; // the local animation editor: not part of the app
    event.respondWith(fromApp(req, url));
    return;
  }
  if (FONT_HOSTS.includes(url.hostname)) event.respondWith(staleWhileRevalidate(req));
});

async function fromApp(req, url) {
  const cache = await caches.open(CACHE);
  // Pages: the app, except the privacy policy, which is its own page.
  const key = req.mode === 'navigate' && url.pathname !== '/privacy.html' ? 'index.html' : url.pathname.replace(/^\//, '');
  const hit = await cache.match(key, { ignoreSearch: true });
  if (hit) return hit;
  try { return await fetch(req); }
  catch (e) {
    if (req.mode === 'navigate') return (await cache.match('index.html')) || Response.error();
    return Response.error();
  }
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(FONTS);
  const hit = await cache.match(req);
  const update = fetch(req)
    .then(res => { if (res.ok) cache.put(req, res.clone()); return res; })
    .catch(() => hit || Response.error());
  return hit || update;
}
