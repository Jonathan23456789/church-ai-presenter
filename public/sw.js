// Churchly Offline Service Worker: Cache-First for Whisper/MarianMT/WASM assets + Network-First shell fallback
const SHELL_CACHE = 'churchly-shell-v2';
const MODEL_CACHE = 'transformers-cache';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(['/']).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws')) return;

  // 1) Cache-first for offline Whisper models & ONNX WASM runtime
  if (url.pathname.startsWith('/vendor/transformers/') || url.pathname.startsWith('/models/')) {
    event.respondWith(
      caches.open(MODEL_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        const ct = (fresh && fresh.headers && fresh.headers.get('content-type')) || '';
        if (fresh && fresh.ok && !ct.includes('text/html')) {
          cache.put(req, fresh.clone()).catch(() => {});
        }
        return fresh;
      })
    );
    return;
  }

  // 2) Network-first with cache fallback for HTML shell and static frontend bundles
  if (
    req.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname.startsWith('/assets/') ||
    url.pathname === '/favicon.ico'
  ) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(req, copy).catch(() => {}));
          }
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          const cached = await cache.match(req);
          if (cached) return cached;
          if (req.mode === 'navigate') {
            const rootFallback = await cache.match('/');
            if (rootFallback) return rootFallback;
          }
          throw new Error('Offline and not cached');
        })
    );
  }
});
