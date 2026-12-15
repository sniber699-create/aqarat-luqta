const CACHE_NAME = "aqarat-luqta-shell-v16";
const SHELL_FILES = [
  "/", "/index.html", "/manifest.json",
  "/admin/", "/admin/messages.html", "/admin/requests.html",
  "/messages.html", "/requests.html",
  "/icons/launchericon-192x192.png", "/icons/launchericon-512x512.png",
  "/icons/icon-512-maskable.png", "/icons/apple-touch-icon.png"
];
const NAVIGATION_PATHS = new Set([
  "/", "/index.html", "/admin/", "/admin/index.html",
  "/admin/messages.html", "/admin/requests.html",
  "/messages.html", "/requests.html"
]);
self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try { await cache.addAll(SHELL_FILES); }
    catch (error) {
      // A missing optional shell asset must not break the live site.
      console.warn("Some app-shell assets could not be cached:", error);
    }
  })());
});
self.addEventListener("message", event => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name =>
      name.startsWith("aqarat-luqta-shell-") && name !== CACHE_NAME
    ).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !NAVIGATION_PATHS.has(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(request, { cache: "no-store" });
      if (response && response.ok) {
        await cache.put(request, response.clone());
        if (url.pathname === "/" || url.pathname === "/index.html") {
          await cache.put("/", response.clone());
        }
      }
      return response;
    } catch (_) {
      return (await cache.match(request)) ||
        ((url.pathname === "/" || url.pathname === "/index.html") ? await cache.match("/") : null) ||
        Response.error();
    }
  })());
});
