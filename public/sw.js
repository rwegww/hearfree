const CACHE_NAME = 'hearfree-shell-v11';
const SHELL_ASSETS = [
  '/hearfree',
  '/styles.css?v=11',
  '/app.js?v=10',
  '/manifest.json',
  '/icons/apple-touch-icon.png?v=2',
  '/icons/icon-192.png?v=2',
  '/icons/icon-512.png',
  '/icons/default-cover.png?v=2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // CRITICAL for iOS Safari: Never intercept /api/ requests or HTTP Range streams.
  if (req.method !== 'GET' || url.pathname.startsWith('/api/') || req.headers.has('range')) {
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && url.origin === self.location.origin) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => { });
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

