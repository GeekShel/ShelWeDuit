/* Keeps the tracker working offline. Your data is never sent anywhere: this only stores the app's own files. */
const VERSION = '2.1'; // keep in step with version.js
const APP = 'app-' + VERSION;
const CDN = 'cdn-v1';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'parser.js', 'version.js', 'changes.json', 'relief.json', 'manifest.webmanifest',
  'jszip.min.js', 'pdf.min.js', 'pdf.worker.min.js', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  // 'reload' skips the browser's own short-term cache, so a new version never stores old files
  // A new version waits until you choose "Update now" on the PIN screen (the first install starts straight away).
  e.waitUntil(caches.open(APP).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))));
});
self.addEventListener('message', (e) => {
  if (e.data === 'update-now') self.skipWaiting();
  if (e.data === 'version' && e.ports[0]) e.ports[0].postMessage(VERSION);
  // the new version's own list of changes, read from the copy it has just saved
  if (e.data === 'changes' && e.ports[0]) e.waitUntil(caches.open(APP).then((c) => c.match('changes.json')).then((r) => (r ? r.json() : null)).catch(() => null).then((j) => e.ports[0].postMessage(j)));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== APP && k !== CDN).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // The screenshot reader and the app's fonts are downloaded once, then kept for offline use.
  if (url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(CDN).then(async (c) => {
      const hit = await c.match(req, { ignoreVary: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') c.put(req, res.clone());
      return res;
    }));
    return;
  }
  if (url.origin !== location.origin) return;
  // App files: always from this version's saved copy, so nothing changes until you choose to update.
  e.respondWith(caches.open(APP).then(async (c) => {
    const hit = (await c.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? await c.match('index.html') : null);
    if (hit) return hit;
    try { const res = await fetch(req); if (res.ok) c.put(req, res.clone()); return res; }
    catch { return new Response('Offline', { status: 503 }); }
  }));
});
