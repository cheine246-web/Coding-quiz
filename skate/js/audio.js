// Ton: gemischte Aufnahmen (audio/*.mp3) und zwei Musikstücke. Keine Piepser.
const LOOPS = { roll: 3, grind: 2.4, slide: 2.4, wind: 6 };
const SHOTS = ['pop1', 'pop2', 'pop3', 'land1', 'land2', 'land3', 'catch1', 'catch2', 'joint', 'lock', 'push1', 'push2', 'swish1', 'swish2', 'swish3', 'body1', 'body2', 'clack1', 'clack2', 'clack3', 'tick', 'cheer', 'ooh', 'horn', 'note1', 'note2', 'note3', 'note4', 'note5'];
const SONGS = { punk: 0.42, jam: 0.55 };

export function createAudio(prefs) {
  const at = (f) => new URL('../audio/' + f + '.mp3', import.meta.url).href, buffers = {}, loops = {}, songs = {};
  let ac = null, out = null, fx = null, level = 1, now = 'jam', joint = 0, nextJoint = 1;
  async function load(name) {
    try {
      const data = await (await fetch(at(name))).arrayBuffer(); buffers[name] = await new Promise((ok, no) => ac.decodeAudioData(data, ok, no));
      if (LOOPS[name]) { const src = ac.createBufferSource(), g = ac.createGain(); src.buffer = buffers[name]; src.loop = true; src.loopStart = 0.1; src.loopEnd = 0.1 + LOOPS[name]; g.gain.value = 0; src.connect(g); g.connect(fx); src.start(0, 0.1); loops[name] = { src, g }; }
    } catch (e) { /* ein fehlendes Geräusch darf das Spiel nicht aufhalten */ }
  }
  // Browser erlauben Ton erst nach der ersten Berührung
  function init() {
    if (ac) { if (ac.state !== 'running') ac.resume().catch(() => {}); playSong(); return; }
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    out = ac.createDynamicsCompressor(); out.threshold.value = -14; out.ratio.value = 4; out.connect(ac.destination); fx = ac.createGain(); fx.gain.value = prefs.muted ? 0 : 0.9; fx.connect(out);
    for (const n of Object.keys(SONGS)) { const el = new Audio(at(n)); el.loop = true; el.preload = n === now ? 'auto' : 'metadata'; const g = ac.createGain(); g.gain.value = 0; ac.createMediaElementSource(el).connect(g); g.connect(out); songs[n] = { el, g, on: false }; }
    for (const n of [...Object.keys(LOOPS), ...SHOTS]) load(n);
    playSong();
  }
  function playSong() {
    for (const [n, s] of Object.entries(songs)) {
      const want = prefs.music && !document.hidden && n === now;
      s.g.gain.setTargetAtTime(want ? SONGS[n] * level : 0, ac.currentTime, 0.2);
      if (want && !s.on) { s.on = true; clearTimeout(s.stop); s.el.play().catch(() => { s.on = false; }); }
      if (!want && s.on) { s.on = false; clearTimeout(s.stop); s.stop = setTimeout(() => { if (!s.on) s.el.pause(); }, document.hidden ? 0 : 700); }
    }
  }
  function play(name, vol = 1, rate = 1, delay = 0) { if (!ac || !buffers[name]) return; const src = ac.createBufferSource(), g = ac.createGain(); src.buffer = buffers[name]; src.playbackRate.value = rate; g.gain.value = vol; src.connect(g); g.connect(fx); src.start(ac.currentTime + delay); }
  const vary = (name, n, vol, rate = 1, delay = 0) => play(name + (1 + ((Math.random() * n) | 0)), vol, rate * (0.93 + Math.random() * 0.14), delay);
  const loop = (name, vol, rate, t) => { const l = loops[name]; if (!l) return; l.g.gain.setTargetAtTime(vol, ac.currentTime, t); if (rate) l.src.playbackRate.setTargetAtTime(rate, ac.currentTime, 0.08); };
  return {
    init, play, vary,
    debug: () => ({ ac, out, buffers, songs, loops }),
    apply() { if (ac) { fx.gain.setTargetAtTime(prefs.muted ? 0 : 0.9, ac.currentTime, 0.03); playSong(); } },
    music(name, l = 1) { if (now === name && level === l) return; if (now !== name && songs[name]) { try { songs[name].el.currentTime = 0; } catch (e) { /* noch nicht geladen */ } } now = name; level = l; if (ac) playSong(); },
    click() { play('tick', 0.5); },
    notes(n, vol = 0.3) { for (let i = 0; i < n; i++) play('note' + (Math.min(i, 4) + 1), vol, 1, i * 0.08); },
    // läuft jedes Bild; S = Skater oder null (Pause, Menü)
    ride(S, dt) {
      if (!ac) return; const g = S && S.mode === 'ground', v = S ? (S.mode === 'air' ? Math.hypot(...S.vel) : S.v) : 0;
      loop('roll', g ? Math.min(1, v / 9) ** 0.8 * (S.manual ? 0.30 : 0.46) * (S.land < 0.08 ? 1.4 : 1) : 0, 0.62 + v * 0.045, 0.03);
      loop('wind', S ? Math.min(1, v / 15) * (S.mode === 'air' ? 0.34 : 0.13) : 0, 0.85 + v * 0.02, 0.15);
      const gr = S && S.mode === 'grind' ? S.grind : null, slide = gr && gr.T.slide; loop('grind', gr && !slide ? 0.42 : 0, 0.75 + (gr ? gr.v : 0) * 0.03, 0.02); loop('slide', (slide ? 0.5 : 0) + (g && S.brake > 0.3 ? Math.min(0.4, v * 0.06) : 0), 0.8 + v * 0.03, 0.02);
      // Fugen zwischen den Betonplatten: zweimal kurz "tock" (vorn, hinten)
      if (g && v > 1.2) { joint += v * dt; if (joint > nextJoint) { joint = 0; nextJoint = 2.4 + Math.random() * 1.6; const k = Math.min(0.30, v * 0.028); play('joint', k, 0.95 + Math.random() * 0.1); if (!S.manual) play('joint', k * 0.8, 0.9 + Math.random() * 0.1, Math.min(0.2, 0.43 / v)); } if (S.rough) { joint += v * dt * 6; } }
    },
  };
}
