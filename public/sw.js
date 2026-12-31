const CACHE_VERSION = 'speaksphere-pwa-v3';
const PRECACHE_ASSETS = [
  '/',
  '/offline.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
];

const STATIC_EXT_RE = /\.(?:js|css|png|jpg|jpeg|webp|svg|ico|woff2?|webmanifest)$/i;

function isPrivateOrDevRequest(request, url) {
  if (request.method !== 'GET') return true;
  if (url.origin !== self.location.origin) return true;
  if (request.headers.get('authorization')) return true;

  const p = url.pathname;
  // Never cache backend APIs, auth endpoints, or Vite dev internals
  if (p.startsWith('/api/')) return true;
  if (p.startsWith('/__')) return true;
  if (p.startsWith('/@vite') || p.startsWith('/@react-refresh') || p.startsWith('/@fs')) return true;
  if (p.startsWith('/node_modules/') || p.startsWith('/src/')) return true;
  if (p === '/sw.js') return true;
  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) =>
        Promise.all(
          PRECACHE_ASSETS.map((asset) =>
            cache.add(new Request(asset, { cache: 'reload' })).catch(() => undefined)
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (isPrivateOrDevRequest(request, url)) return;

  // Navigation requests: Network-first so deployments update immediately,
  // falling back to cached shell or branded offline page when disconnected.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const clone = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put('/', clone));
          }
          return response;
        })
        .catch(() =>
          caches.match('/offline.html').then((offline) => offline || caches.match('/'))
        )
    );
    return;
  }

  // Essential static assets: Network-first with cache fallback so updates stay fresh
  // while installed icons, manifest, and built bundles remain available offline.
  if (STATIC_EXT_RE.test(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const clone = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
  }
});
