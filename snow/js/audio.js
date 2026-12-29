// Ton: aufgenommene/gerechnete Geräusche (audio/*.mp3) und Musik. Keine Piepser.
const LOOPS = { carve: 3, glide: 3, wind: 6, grind: 2.4 };      // Länge der nahtlosen Schleife in Sekunden
const SHOTS = ['land1', 'land2', 'land3', 'pop', 'crash', 'swish1', 'swish2', 'swish3', 'tick', 'cheer', 'note1', 'note2', 'note3', 'note4', 'note5'];
const MUSIC_VOL = 0.5;

export function createAudio(prefs) {
  const at = (f) => new URL('../audio/' + f + '.mp3', import.meta.url).href;
  const buffers = {}, loops = {};
  let ac = null, out = null, fx = null, musicGain = null, song = null, songOn = false, level = 1;

  async function load(name) {
    try {
      const data = await (await fetch(at(name))).arrayBuffer();
      buffers[name] = await new Promise((ok, no) => ac.decodeAudioData(data, ok, no));
      if (LOOPS[name]) {
        const src = ac.createBufferSource(), g = ac.createGain();
        src.buffer = buffers[name]; src.loop = true; src.loopStart = 0.1; src.loopEnd = 0.1 + LOOPS[name];
        g.gain.value = 0; src.connect(g); g.connect(fx); src.start(0, 0.1);
        loops[name] = { src, g };
      }
    } catch (e) { /* ein fehlendes Geräusch darf das Spiel nicht aufhalten */ }
  }
  // Browser erlauben Ton erst nach der ersten Berührung
  function init() {
    if (ac) { if (ac.state !== 'running') ac.resume().catch(() => {}); playSong(); return; }
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    out = ac.createDynamicsCompressor(); out.threshold.value = -14; out.ratio.value = 4; out.connect(ac.destination);
    fx = ac.createGain(); fx.gain.value = prefs.muted ? 0 : 0.9; fx.connect(out);
    song = new Audio(at('music')); song.loop = true; song.preload = 'auto';
    musicGain = ac.createGain(); musicGain.gain.value = 0;
    ac.createMediaElementSource(song).connect(musicGain); musicGain.connect(out);
    for (const n of [...Object.keys(LOOPS), ...SHOTS]) load(n);
    playSong();
  }
  function playSong() {
    if (!song) return;
    const want = prefs.music && !document.hidden;
    if (want && !songOn) { songOn = true; song.play().catch(() => { songOn = false; }); }
    if (!want && songOn) { songOn = false; song.pause(); }
    musicGain.gain.setTargetAtTime(want ? MUSIC_VOL * level : 0, ac.currentTime, 0.25);
  }
  function play(name, vol = 1, rate = 1, delay = 0) {
    if (!ac || !buffers[name]) return;
    const src = ac.createBufferSource(), g = ac.createGain();
    src.buffer = buffers[name]; src.playbackRate.value = rate; g.gain.value = vol;
    src.connect(g); g.connect(fx); src.start(ac.currentTime + delay);
  }
  const vary = (names, vol, rate = 1) => play(names[(Math.random() * names.length) | 0], vol, rate * (0.94 + Math.random() * 0.12));
  const loop = (name, vol, rate, t) => {
    const l = loops[name];
    if (!l) return;
    l.g.gain.setTargetAtTime(vol, ac.currentTime, t);
    if (rate) l.src.playbackRate.setTargetAtTime(rate, ac.currentTime, 0.1);
  };
  return {
    init, play,
    debug: () => ({ ac, out, buffers, song }),
    apply() { if (ac) { fx.gain.setTargetAtTime(prefs.muted ? 0 : 0.9, ac.currentTime, 0.03); playSong(); } },
    // 1 = Fahrt, kleiner = Pause/Menü leiser
    music(l) { if (level !== l) { level = l; if (ac) playSong(); } },
    click() { play('tick', 0.5); },
    swish(vol = 0.5) { vary(['swish1', 'swish2', 'swish3'], vol); },
    land(hard) { vary(['land1', 'land2', 'land3'], 0.45 + hard * 0.5, 1.05 - hard * 0.15); },
    // ruhige Marimba-Töne in der Tonart der Musik; mehr Tricks = längere Folge
    notes(n, vol = 0.32) { for (let i = 0; i < n; i++) play('note' + (Math.min(i, 4) + 1), vol, 1, i * 0.085); },
    ride(R) {
      if (!ac) return;
      const v = R ? R.v : 0, ground = R && R.mode === 'ground', edge = ground ? Math.min(1, Math.abs(R.lean) + (R.brake ? 0.9 : 0)) : 0;
      loop('wind', R ? 0.05 + Math.min(1, v / 30) * (R.mode === 'air' ? 0.42 : 0.26) : 0, 0.85 + v * 0.012, 0.2);
      loop('glide', ground ? 0.10 + Math.min(1, v / 28) * 0.20 : 0, 0.85 + v * 0.012, 0.05);
      loop('carve', edge * Math.min(1, v / 14) * 0.5, 0.85 + edge * 0.2, 0.06);
      loop('grind', R && R.mode === 'rail' ? 0.4 : 0, 0.8 + v * 0.012, 0.03);
    },
  };
}
