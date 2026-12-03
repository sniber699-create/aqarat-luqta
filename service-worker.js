const CACHE_NAME = 'aqarat-luqta-shell-v3';
const SHELL_FILES = [
  '/',
  '/manifest.json',
  '/icons/launchericon-192x192.png',
  '/icons/launchericon-512x512.png',
  '/icons/icon-512-maskable.png',
  '/icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try { await cache.addAll(SHELL_FILES); } catch (_) { /* Online site remains available even if a cache item fails. */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('aqarat-luqta-shell-') && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

// Cache only the app shell. Supabase authentication, database and storage requests
// are deliberately left network-only so private or stale data is never cached here.
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Only the root app shell is cached. Other navigation pages must never overwrite it.
  if (url.pathname !== '/' && url.pathname !== '/index.html') return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put('/', response.clone());
      }
      return response;
    } catch (_) {
      return (await caches.match('/')) || Response.error();
    }
  })());
});
