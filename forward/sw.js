// Replaces the app's offline copy so phones that opened the old address get the forwarding page.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('pitching-lab-')).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
