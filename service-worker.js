const CACHE_NAME = "aqarat-luqta-shell-v4";
const SHELL_FILES = ["/", "/index.html", "/manifest.json", "/icons/launchericon-192x192.png", "/icons/launchericon-512x512.png", "/icons/icon-512-maskable.png", "/icons/apple-touch-icon.png"];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      // Install only when every required shell asset is cached successfully.
      await cache.addAll(SHELL_FILES);
    } catch (error) {
      // Discard a partial new cache and keep the previous active worker untouched.
      await caches.delete(CACHE_NAME);
      throw error;
    }
  })());
});

self.addEventListener("message", event => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith("aqarat-luqta-shell-") && name !== CACHE_NAME).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname !== "/" && url.pathname !== "/index.html") return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put("/", response.clone());
      }
      return response;
    } catch (_) {
      return (await caches.match("/")) || Response.error();
    }
  })());
});
