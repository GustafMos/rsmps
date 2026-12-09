/* RSMPS service worker: lets the web app open offline after the first visit.
 *  - Pages (navigations, index.html): network first, the saved copy when offline.
 *  - Vite's hashed files under assets/ and the bundled fonts and icons: saved on first use, then served from the saved copy.
 *  - Everything else passes straight through untouched: other websites (AI model downloads from Hugging Face), the optional AI
 *    runtime and bundled model files, and anything the app keeps itself (projects, models, backups live in IndexedDB).
 * BUILD below is replaced at build time, so every release is a new worker; it takes over at once and deletes the old saved copies. */
const BUILD = '__BUILD__';
const SCOPE = new URL('./', self.location.href).href;
// The web beta lives in the /beta/ folder beside the stable app. Their caches must not touch each other: the stable worker
// deletes every cache named "rsmps-..." that is not its own, so the beta uses another prefix and only cleans up its own.
const PREFIX = /\/beta\/$/.test(SCOPE) ? 'betarsmps-' : 'rsmps-';
const CACHE = PREFIX + BUILD;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

function isStatic(path) {
  return /^assets\//.test(path) || /^(fonts|icons)\//.test(path) || /^(favicon-\d+|apple-touch-icon)\.png$/.test(path) || path === 'manifest.webmanifest';
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(SCOPE)) return; // other sites, other apps on this host: not ours
  if (req.headers.has('range')) return; // media seeking: let the network answer
  const path = url.href.slice(SCOPE.length).split(/[?#]/)[0];
  if (path === 'phone.html' || path === 'play.html') return; // the phone-companion page and the web game runtime page are never cached
  if (path === 'crowd.html' || path.startsWith('api/') || path.startsWith('j/')) return; // Crowd Cameras page and relay: always live
  if (path === 'download-beta.html') return; // the newest-beta download page (linked from Gumroad): always live, never saved as the app

  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        try {
          const res = await fetch(req);
          if (res.ok) cache.put(SCOPE + 'index.html', res.clone()).catch(() => undefined);
          return res;
        } catch (err) {
          const saved = (await cache.match(SCOPE + 'index.html')) || (await cache.match(req, { ignoreSearch: true }));
          if (saved) return saved;
          throw err;
        }
      })(),
    );
    return;
  }

  if (isStatic(path)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const saved = await cache.match(req);
        if (saved) return saved;
        const res = await fetch(req);
        if (res.ok && res.type === 'basic') cache.put(req, res.clone()).catch(() => undefined);
        return res;
      })(),
    );
  }
});
