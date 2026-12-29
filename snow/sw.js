// Offline spielbar nach dem ersten Laden. Network-first, damit Updates sofort ankommen.
const CACHE = 'gipfelking-v5';
const FILES = ['./', 'index.html', 'style.css', 'icon.svg', 'manifest.webmanifest',
  'js/main.js', 'js/audio.js', 'js/render.js', 'js/sim.js', 'js/track.js', 'js/net.js', 'vendor/three.min.js', 'vendor/peerjs.min.js',
  'js/gfx/noise.js', 'js/gfx/textures.js', 'js/gfx/sky.js', 'js/gfx/terrain.js', 'js/gfx/scenery.js', 'js/gfx/trees.js', 'js/gfx/world.js', 'js/gfx/rider.js', 'js/gfx/fx.js', 'js/gfx/post.js', 'js/gfx/light.js',
  'models/rider.bin', 'models/jacket.webp', 'models/jacket_n.webp', 'models/pants.webp', 'models/pants_n.webp', 'models/boots.webp', 'models/boots_n.webp',
  'models/face_m.webp', 'models/face_f.webp', 'models/hair.webp',
  'models/rocks.bin', 'models/rock0.webp', 'models/rock0_n.webp', 'models/rock1.webp', 'models/rock1_n.webp', 'models/snow.webp', 'models/powder.webp', 'world/sky.webp', 'world/crowd.webp', 'world/night_sky.webp', 'world/thumb_park.webp', 'world/thumb_night.webp',
  ...['carve', 'glide', 'wind', 'grind', 'land1', 'land2', 'land3', 'pop', 'crash', 'swish1', 'swish2', 'swish3', 'tick', 'cheer', 'note1', 'note2', 'note3', 'note4', 'note5'].map((n) => 'audio/' + n + '.mp3'),
  'fonts/barlow-600.woff2', 'fonts/barlow-800.woff2', 'fonts/barlow-900.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('gipfelking') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  // Musik wird in Teilstücken gestreamt (Range), das kann der Cache nicht speichern.
  // Panorama und Bäume landen beim ersten Laden im Cache, je nach Gerät groß oder klein.
  if (e.request.method !== 'GET' || e.request.headers.has('range') || e.request.url.endsWith('music.mp3')) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        // Seitenaufrufe mit ?map=… oder ?raum=… sind immer dieselbe Datei und liegen schon im Cache
        if (res.ok && !new URL(e.request.url).search && e.request.url.startsWith(self.location.origin)) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {}); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
