const CACHE_PREFIX = 'little-mazes-' + self.registration.scope + '-';
const CACHE_NAME = CACHE_PREFIX + 'v16';
const APP_SHELL = [
  './', './index.html', './styles.css', './app.js', './maze.js', './celebration.js', './hints.js', './explorer.js', './sounds.js', './rewards.js', './layout.js',
  './manifest.webmanifest', './assets/icon-192.png', './assets/icon-512.png', './assets/victory.mp3'
];
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_SHELL.map(path => new Request(path, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    if (event.request.mode === 'navigate') return (await cache.match('./index.html')) || fetch(event.request);
    return (await cache.match(event.request)) || fetch(event.request);
  })());
});
