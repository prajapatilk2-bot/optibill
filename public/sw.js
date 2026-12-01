// OptiBill service worker: makes the app installable and keeps its static files (scripts, styles, icons) available.
// It deliberately does NOT cache pages or /api/ responses: those hold customer and billing data, which must not
// stay on a shared computer after logout and must always be fresh.
const CACHE_NAME = 'optibill-v1';
const STATIC_ASSETS = ['/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Only these are safe to keep: build files and the app icons.
function isStatic(url) {
  return url.pathname.startsWith('/_next/static/') || /^\/icon-\d+\.png$/.test(url.pathname);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !isStatic(url)) return; // pages and /api/ go straight to the network

  // Network first, cached copy when offline
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
