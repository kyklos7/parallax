/* Untitled Chat service worker — pass-through only.
   Keeps the app installable as a PWA without caching stale builds. */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', () => {
  /* default browser network handling */
});
