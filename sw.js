/* Service worker: lets the app open offline and load fast.
   - App files (HTML, CSS, JS, icons): served from the cache, refreshed in the background.
   - Data files (feed and glossary): always try the network first, so you see
     the newest news; fall back to the cached copy when offline.
   Change VERSION whenever you change app files, so phones pick up the update. */

const VERSION = 'v6';
const CACHE = `ai-news-${VERSION}`;

const APP_FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './mine.js',
  './extras.js',
  './reddit.js',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './data/feed.json',
  './data/glossary.json',
  './data/tracker.json',
  './data/subreddits.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(APP_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Only handle our own files. Links to articles are left alone.
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (url.pathname.includes('/data/')) {
    event.respondWith(networkFirst(request));
  } else {
    event.respondWith(staleWhileRevalidate(request));
  }
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (err) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    throw err;
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);
  if (cached) return cached;
  const response = await network;
  if (response) return response;
  // Offline and not cached: show the app shell for page visits.
  if (request.mode === 'navigate') return cache.match('./index.html');
  return Response.error();
}
