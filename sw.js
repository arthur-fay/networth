// Caches the app's own files so it opens offline. It never touches requests to your
// Apps Script link: those always go to the network, and the app keeps its own encrypted copy.
const VERSION = 'nwplus-1.0.1';
const SHELL = [
  './', './index.html', './manifest.webmanifest', './css/app.css', './vendor/chart.umd.min.js',
  './js/main.js', './js/util.js', './js/vault.js', './js/api.js', './js/store.js', './js/model.js',
  './js/rules.js', './js/sim.js', './js/charts.js', './js/ui.js', './js/icons.js',
  './js/views/gate.js', './js/views/home.js', './js/views/log.js', './js/views/debts.js',
  './js/views/plan.js', './js/views/insights.js', './js/views/settings.js',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('nwplus-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(req, { ignoreSearch: true });
    const net = fetch(req).then((res) => {
      if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    const res = await net;
    if (res) return res;
    if (req.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
    return Response.error();
  })());
});
