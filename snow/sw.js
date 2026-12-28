// Offline spielbar nach dem ersten Laden. Network-first, damit Updates sofort ankommen.
const CACHE = 'gipfelking-v3';
const FILES = ['./', 'index.html', 'style.css', 'icon.svg', 'manifest.webmanifest',
  'js/main.js', 'js/render.js', 'js/sim.js', 'js/track.js', 'vendor/three.min.js',
  'js/gfx/noise.js', 'js/gfx/textures.js', 'js/gfx/sky.js', 'js/gfx/terrain.js', 'js/gfx/scenery.js', 'js/gfx/rider.js', 'js/gfx/fx.js', 'js/gfx/post.js',
  'models/rider.bin', 'models/jacket.webp', 'models/jacket_n.webp', 'models/pants.webp', 'models/pants_n.webp', 'models/boots.webp', 'models/boots_n.webp',
  'models/face_m.webp', 'models/face_f.webp', 'models/hair.webp',
  'fonts/barlow-600.woff2', 'fonts/barlow-800.woff2', 'fonts/barlow-900.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('gipfelking') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {}); return res; })
      .catch(() => caches.match(e.request))
  );
});
