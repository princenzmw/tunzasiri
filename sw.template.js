// TunzaSiri service worker: caches the app shell offline; share-inbox holds Android-shared PDFs transiently until read.
const VERSION = '__VERSION__';
const CACHE = `tunzasiri-${VERSION}`;
const PRECACHE = __ASSETS__;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('tunzasiri-') && k !== CACHE && k !== 'tunzasiri-share-inbox').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // Android share sheet → installed TunzaSiri: keep the shared PDF in a private on-device cache, then open the app.
  if (req.method === 'POST' && url.origin === self.location.origin && url.pathname === '/share-target') {
    e.respondWith((async () => {
      try {
        const form = await req.formData();
        const file = form.get('statement');
        if (file && typeof file !== 'string') {
          const inbox = await caches.open('tunzasiri-share-inbox');
          await inbox.put('/shared-statement', new Response(file, { headers: { 'Content-Type': file.type || 'application/pdf', 'X-Name': encodeURIComponent(file.name || 'statement.pdf') } }));
        }
      } catch { /* fall through to the app */ }
      return Response.redirect('/?shared=1', 303);
    })());
    return;
  }
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // Firebase and AI calls go straight to the network
  if (req.mode === 'navigate') {
    // Network first for the page, so updates arrive; cached shell when offline.
    e.respondWith(fetch(req).then((r) => { const copy = r.clone(); if (r.ok) caches.open(CACHE).then((c) => c.put('/index.html', copy)); return r; })
      .catch(() => caches.match('/index.html')));
    return;
  }
  // Hashed assets never change: cache first, and lazily cache anything else of ours (e.g. the PDF worker, fonts).
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
    if (r.ok && (url.pathname.startsWith('/assets/') || /\.(png|svg|webmanifest)$/.test(url.pathname))) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return r;
  })));
});
