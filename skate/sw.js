// Offline spielbar nach dem ersten Laden. Network-first, damit Updates sofort ankommen.
const CACHE = 'betonking-v2';
const FILES = ['./', 'index.html', 'style.css', 'icon.svg', 'manifest.webmanifest',
  'js/audio.js', 'js/contest.js', 'js/main.js', 'js/park.js', 'js/render.js', 'js/sim.js',
  'js/gfx/body.js', 'js/gfx/fx.js', 'js/gfx/noise.js', 'js/gfx/post.js', 'js/gfx/ragdoll.js', 'js/gfx/skater.js',
  'js/gfx/sky.js', 'js/gfx/textures.js', 'js/gfx/world.js', 'vendor/three.min.js', 'models/brow_f.webp', 'models/brow_m.webp',
  'models/eyes.webp', 'models/hair_long.webp', 'models/hair_tail.webp', 'models/jacket_m.webp', 'models/jacket_m_n.webp', 'models/jacket_f.webp', 'models/jacket_f_n.webp', 'models/lash.webp',
  'models/moves.bin', 'models/pants_m.webp', 'models/pants_m_n.webp', 'models/pants_f.webp', 'models/pants_f_n.webp', 'models/skater.bin', 'models/skin_f0.webp', 'models/skin_f1.webp',
  'models/skin_m0.webp', 'models/skin_m1.webp', 'models/tee_m.webp', 'models/tee_m_n.webp', 'models/tee_f.webp', 'models/tee_f_n.webp', 'world/crowd.webp', 'world/deck.webp',
  'world/deck_n.webp', 'world/ground.webp', 'world/ground_n.webp', 'world/light.webp', 'world/noise.webp', 'world/ramp.webp',
  'world/ramp_n.webp', 'world/sheet.webp', 'world/sheet_n.webp', 'world/sky.webp', 'world/sun.webp', 'world/trees.webp',
  'world/wall.webp', 'world/wall_n.webp', 'world/who_Jule.webp', 'world/who_Malik.webp', 'world/who_Nico.webp', 'world/who_Yuki.webp',
  'world/wood.webp', 'world/wood_n.webp', 'audio/body1.mp3', 'audio/body2.mp3', 'audio/catch1.mp3', 'audio/catch2.mp3',
  'audio/cheer.mp3', 'audio/clack1.mp3', 'audio/clack2.mp3', 'audio/clack3.mp3', 'audio/grind.mp3', 'audio/horn.mp3',
  'audio/joint.mp3', 'audio/land1.mp3', 'audio/land2.mp3', 'audio/land3.mp3', 'audio/lock.mp3', 'audio/note1.mp3',
  'audio/note2.mp3', 'audio/note3.mp3', 'audio/note4.mp3', 'audio/note5.mp3', 'audio/ooh.mp3', 'audio/pop1.mp3',
  'audio/pop2.mp3', 'audio/pop3.mp3', 'audio/push1.mp3', 'audio/push2.mp3', 'audio/roll.mp3', 'audio/slide.mp3',
  'audio/swish1.mp3', 'audio/swish2.mp3', 'audio/swish3.mp3', 'audio/tick.mp3', 'audio/wind.mp3', 'fonts/barlow-600.woff2',
  'fonts/barlow-800.woff2', 'fonts/barlow-900.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('betonking') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  // Musik wird in Teilstücken gestreamt (Range), das kann der Cache nicht speichern.
  // Das Panorama landet beim ersten Laden im Cache, je nach Gerät groß oder klein.
  if (e.request.method !== 'GET' || e.request.headers.has('range') || /(punk|jam)\.mp3$/.test(e.request.url)) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && !new URL(e.request.url).search && e.request.url.startsWith(self.location.origin)) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {}); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
