// Private admin app service worker.
// Intentionally does not cache requests or responses: authenticated admin data must stay network-only.
self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});
self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});
