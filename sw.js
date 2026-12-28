// Bump VERSION on every release so installed copies pick up the new files.
const VERSION = 'gym-v6';
const FILES = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'js/app.js', 'js/store.js', 'js/logic.js',
  'js/charts.js', 'js/sync.js', 'js/dom.js', 'js/rest.js', 'js/ui.js', 'js/cardio.js', 'js/train.js', 'js/progress.js', 'js/history.js', 'js/settings.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(VERSION);
  await c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('gym-') && k !== VERSION) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    return (await c.match(e.request, { ignoreSearch: true })) ?? fetch(e.request);
  })());
});
