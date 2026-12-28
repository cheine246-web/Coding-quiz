// =====================================================================
// Spielablauf, Eingabe (Sticks/Tastatur), HUD, Sound, Highscores
// =====================================================================
import { newRider, newInput, stepRider, botInput, trickItems, comboMult, streakMult, predictAir, nextKicker } from './sim.js';
import { createView } from './render.js';
import { loadRider } from './gfx/rider.js';
import { FINISH } from './track.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const fmt = (n) => Math.round(n).toLocaleString('de-DE');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DT = 1 / 120;
const MEDALS = [['🥉', 15000], ['🥈', 30000], ['🥇', 50000]];   // Test-Bot (Stärke 1.0) holt ca. 60.000
const medalCount = (score) => MEDALS.filter(([, v]) => score >= v).length;
const BOTS = [
  { name: 'Max', skill: 0.45, x: -4, lane: -3.2, drag: 1.03, color: '#e8272f' },
  { name: 'Lena', skill: 0.65, x: 4, lane: 2.6, drag: 1.0, color: '#a855f7' },
  { name: 'Kai', skill: 0.82, x: -8, lane: -2.0, drag: 0.98, color: '#16a34a' },
];
const dotColor = (R) => (R.isPlayer ? '#ff6a00' : BOTS.find((b) => b.name === R.name).color);

// ---------- Speicher ----------
const KEY = 'gipfelking.v1';
const store = { best: 0, scores: [], name: 'Fahrer', muted: false, seenHint: false, quality: 'auto' };
try { Object.assign(store, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { /* ohne Speicher spielbar */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* voll oder gesperrt */ } };

// ---------- Sound (synthetisch) ----------
const sfx = (() => {
  let ac, master, wind, carve, noiseBuf;
  function noiseSource(type, freq) {
    const src = ac.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ac.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(master); src.start();
    return { f, g };
  }
  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    master = ac.createGain(); master.gain.value = store.muted ? 0 : 0.6; master.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    wind = noiseSource('lowpass', 500); carve = noiseSource('bandpass', 2600);
  }
  function tone(f, dur, type = 'square', vol = 0.1, slide = 0, delay = 0) {
    if (!ac) return;
    const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  function thump(vol, freq, dur) {
    if (!ac) return;
    const t = ac.currentTime, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + dur);
  }
  return {
    init, tone, thump,
    mute(m) { if (master) master.gain.value = m ? 0 : 0.6; },
    ride(speed, lean, grounded) {
      if (!ac) return;
      const t = ac.currentTime;
      wind.g.gain.setTargetAtTime(speed > 0 ? 0.04 + speed * 0.005 : 0, t, 0.1);
      wind.f.frequency.setTargetAtTime(250 + speed * 35, t, 0.1);
      carve.g.gain.setTargetAtTime(grounded ? 0.015 + Math.abs(lean) * 0.12 : 0, t, 0.05);
    },
    fanfare() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'square', 0.1, 0, i * 0.1)); },
  };
})();

// ---------- Zustand ----------
// Erst den Ladebildschirm zeigen und die Schrift laden, dann den Berg aufbauen
await Promise.race([
  Promise.all([600, 800, 900].map((w) => document.fonts.load('italic ' + w + ' 40px "Barlow Condensed"'))),
  new Promise((r) => setTimeout(r, 2500)),
]).catch(() => {});
await new Promise((r) => setTimeout(r, 60));
let view;
try { await loadRider(); view = createView($('game'), store.quality, () => { if (store.quality !== 'low') { store.quality = 'low'; save(); location.reload(); } }); } catch (e) { $('loading').remove(); $('screen-menu').classList.remove('active'); $('nogl').classList.add('active'); throw e; }
const game = { state: 'menu', time: 0, finishT: 0, cheer: 0, autopilot: 0 };
const input = newInput();
const botIn = [newInput(), newInput(), newInput()];
let riders = [], events = [];
const player = () => riders[0];

function setupRiders(withBots) {
  const me = newRider({ isPlayer: true, name: 'Du', skill: 0.8 });
  riders = [me, ...(withBots ? BOTS.map((b) => newRider({ name: b.name, skill: b.skill, x: b.x, lane: b.lane, drag: b.drag })) : [])];
  view.setRiders(riders);
  view.snap(me);
}

// ---------- HUD ----------
const hud = { last: {}, predT: 0, airLeft: 9 };
function set(key, val, fn) { if (hud.last[key] !== val) { hud.last[key] = val; fn(val); } }
function popup(text, cls = '') {
  $('hint').classList.add('hidden');
  const d = document.createElement('div');
  d.className = 'pop ' + cls; d.textContent = text;
  $('popups').appendChild(d);
  setTimeout(() => d.remove(), 1500);
  while ($('popups').children.length > 5) $('popups').firstChild.remove();
}
function updateHud(dt) {
  const R = player();
  set('score', Math.round(R.score), (v) => { $('score').textContent = fmt(v); });
  set('best', Math.max(store.best, Math.round(R.score)), (v) => { $('best').textContent = fmt(v); });
  const next = MEDALS[medalCount(R.score)];
  set('goal', next ? 'ZIEL ' + next[0] + ' ' + fmt(next[1]) : '🥇 GOLD GEHOLT!', (v) => { $('goal').textContent = v; });
  set('bar', Math.round(clamp(R.s / FINISH, 0, 1) * 200), (v) => { $('bar').style.width = v / 2 + '%'; });
  riders.forEach((r, i) => {
    if (!i) return;
    const el = $('progress').querySelector('[data-n="' + r.name + '"]');
    if (el) el.style.left = clamp(r.s / FINISH, 0, 1) * 100 + '%';
  });
  set('speed', Math.round(R.v * 3.6), (v) => { $('speed').textContent = v + ' km/h'; });
  set('streak', R.streak, (v) => { $('streak').textContent = v ? '🔥 STREAK ×' + streakMult(R).toFixed(1) : ''; });
  const rank = riders.slice().sort((a, b) => b.score - a.score);
  set('board', rank.map((r) => r.name + Math.round(r.score)).join(), () => {
    $('board').innerHTML = rank.map((r, i) => '<div class="br' + (r.isPlayer ? ' me' : '') + '"><span class="dot-c" style="background:' + dotColor(r) + '"></span>' + (i + 1) + '. ' + r.name + '<b>' + fmt(r.score) + '</b></div>').join('');
  });
  // Live-Combo, Warnung, Absprung-Hinweis
  let chips = '', warn = false, cue = 0;
  if (R.mode === 'air') {
    const items = R.airT > 0.5 ? trickItems(R) : [];
    chips = items.map((i) => '<span class="chip">' + i.name + ' +' + i.pts + '</span>').join('');
    if (items.length > 1) chips += '<span class="chip mult">COMBO ×' + comboMult(items.length).toFixed(1) + '</span>';
    hud.predT -= dt;
    if (hud.predT <= 0) { hud.predT = 0.08; hud.airLeft = predictAir(R); }
    warn = hud.airLeft < 0.45 && Object.values(R.grabW).some((w) => w > 0.4);
  } else if (R.mode === 'rail') {
    chips = '<span class="chip">' + (R.board ? 'Boardslide ' : 'Grind ') + '+' + fmt(R.railPts) + '</span>';
  } else if (R.mode === 'ground' && !R.done) {
    const k = nextKicker(R.x, R.s);
    if (k && R.s > k.s - k.len - 6) cue = R.popT > 0 ? 2 : (k.s - R.s) / R.v < 0.9 ? 1 : 0;
  }
  set('chips', chips, (v) => { $('combo').innerHTML = v; });
  set('warn', warn, (v) => $('warn').classList.toggle('hidden', !v));
  set('cue', cue, (v) => { $('cue').classList.toggle('hidden', !v); $('cue').classList.toggle('armed', v === 2); $('cue').textContent = v === 2 ? '✓ GELADEN' : '▲ SPRING!'; });
}

// ---------- Ereignisse aus der Simulation ----------
function handle(e) {
  const R = e.R;
  if (!R.isPlayer || game.state !== 'play') return;
  const z = -R.s;
  switch (e.type) {
    case 'pop':
      popup(e.perfect ? 'PERFECT POP!  +100' : 'POP!', e.perfect ? 'lime' : 'cyan');
      sfx.tone(e.perfect ? 520 : 380, 0.1, 'square', 0.1, e.perfect ? 600 : 200);
      break;
    case 'nopop': popup('KEIN ABSPRUNG!', 'yellow'); break;
    case 'early': popup('ZU FRÜH!', 'yellow'); break;
    case 'ollie': sfx.tone(300, 0.09, 'triangle', 0.12, 200); break;
    case 'rail': if (e.fromAir) popup('AUF DIE RAIL!  +200', 'cyan'); sfx.tone(900, 0.2, 'sawtooth', 0.06, -300); break;
    case 'grind': popup((e.time > 0.4 ? 'GRIND ' : '') + '+' + fmt(e.pts), 'yellow'); break;
    case 'land':
      view.burst(R.x, R.y, z, clamp(Math.round(e.airT * 30), 10, 60), 4 + e.airT * 2);
      view.shake(clamp(e.airT * 0.3, 0.1, 0.7));
      sfx.thump(0.3, 900, 0.2);
      if (navigator.vibrate) navigator.vibrate(20);
      if (e.total) {
        e.items.forEach((i, n) => popup(i.name.toUpperCase() + '  +' + fmt(i.pts), n % 2 ? 'cyan' : 'yellow'));
        if (e.mult > 1) popup('COMBO ×' + e.mult.toFixed(1), 'lime');
        popup('+' + fmt(e.total), 'total');
        if (e.perfect) popup('PERFECT LANDING!', 'pink');
        game.cheer = 1;
        [523, 659, 784, 1047].slice(0, clamp(e.items.length + 1, 2, 4)).forEach((f, n) => sfx.tone(f, 0.12, 'square', 0.08, 0, n * 0.07));
      }
      break;
    case 'crash':
      popup(e.reason, 'bad');
      view.burst(R.x, R.y, z, 90, 9); view.shake(1.2);
      sfx.thump(0.7, 500, 0.6); sfx.tone(110, 0.4, 'sawtooth', 0.2, -60);
      if (navigator.vibrate) navigator.vibrate([60, 40, 120]);
      break;
    case 'finish':
      $('banner').textContent = 'ZIEL!'; $('banner').classList.remove('hidden');
      game.finishT = 0; game.cheer = 1.5; sfx.fanfare();
      break;
    default:
  }
}

// ---------- Simulation ----------
function step() {
  const me = player();
  if (game.state === 'menu' || game.state === 'over' || game.autopilot) botInput(me, input);
  if (me.done && game.state === 'play') { input.x = 0; input.y = 0; input.grab = null; input.jump = false; }
  stepRider(me, input, DT, events);
  for (let i = 1; i < riders.length; i++) {
    botInput(riders[i], botIn[i - 1]);
    stepRider(riders[i], botIn[i - 1], DT, events);
  }
  for (const e of events) handle(e);
  events.length = 0;
  if (game.state === 'play' && me.done) { game.finishT += DT; if (game.finishT > 3.5) endGame(); }
}

// ---------- Screens & Ablauf ----------
const screens = ['menu', 'howto', 'scores', 'pause', 'over'];
const show = (name) => screens.forEach((s) => $('screen-' + s).classList.toggle('active', s === name));
function playUI(on) {
  for (const id of ['hud', 'controls']) $(id).classList.toggle('hidden', !on);
  if (on) { stickHome(stickL); stickHome(stickR); return; }
  for (const id of ['warn', 'cue', 'banner', 'hint']) $(id).classList.add('hidden');
  $('combo').innerHTML = ''; $('popups').innerHTML = '';
}
function updateMenu() {
  $('menu-best').textContent = fmt(store.best);
  $('menu-medals').textContent = MEDALS.slice(0, medalCount(store.best)).map((m) => m[0]).join('');
}
function startGame() {
  sfx.init();
  releaseAll();
  setupRiders(true);
  game.state = 'play'; game.finishT = 0; game.cheer = 0;
  hud.last = {}; hud.airLeft = 9;
  $('progress').querySelectorAll('.dot').forEach((d) => d.remove());
  for (const r of riders.slice(1)) {
    const d = document.createElement('span');
    d.className = 'dot'; d.dataset.n = r.name; d.style.background = dotColor(r);
    $('progress').appendChild(d);
  }
  $('banner').classList.add('hidden'); $('popups').innerHTML = '';
  show(null); playUI(true); updateHud(0);
  if (!store.seenHint) {
    $('hint').innerHTML = 'Links: <b>lenken</b>, <b>↑ springen</b> (kurz vor der blauen Kante)<br>Rechts: <b>Grab halten</b>, vor der Landung loslassen';
    $('hint').classList.remove('hidden');
    setTimeout(() => $('hint').classList.add('hidden'), 8000);
    store.seenHint = true; save();
  }
}
function renderScores(target, limit, highlight) {
  const list = store.scores.slice(0, limit);
  if (!list.length) { target.innerHTML = '<div class="empty">Noch keine Einträge – ab auf den Berg!</div>'; return; }
  target.innerHTML = '<table>' + list.map((e, i) => '<tr class="' + (e.id === highlight ? 'me' : '') + '"><td>' + (i + 1) + '.</td><td>' +
    (e.id === highlight ? '<input class="name" maxlength="12" value="' + esc(e.name) + '">' : esc(e.name)) +
    '</td><td class="sc">' + fmt(e.score) + '</td></tr>').join('') + '</table>';
  const inp = target.querySelector('.name');
  if (inp) inp.addEventListener('input', () => {
    const e = store.scores.find((x) => x.id === highlight);
    if (e) { e.name = inp.value.slice(0, 12) || 'Fahrer'; store.name = e.name; save(); }
  });
}
function endGame() {
  game.state = 'over';
  releaseAll(); playUI(false);
  // Bots, die noch unterwegs sind, im Schnelldurchlauf ins Ziel bringen
  for (let n = 0; n < 120 * 200 && riders.some((r) => !r.done); n++) {
    for (let i = 1; i < riders.length; i++) {
      if (riders[i].done) continue;
      botInput(riders[i], botIn[i - 1]);
      stepRider(riders[i], botIn[i - 1], DT, events);
    }
  }
  events.length = 0;
  const me = player(), score = Math.round(me.score), S = me.stats;
  const rank = riders.slice().sort((a, b) => b.score - a.score);
  const place = rank.indexOf(me) + 1;
  const record = score > store.best, newMedal = medalCount(score) > medalCount(store.best);
  let id = null;
  if (score > 0) {
    id = Date.now();
    store.scores.push({ id, score, name: store.name });
    store.scores.sort((a, b) => b.score - a.score);
    store.scores = store.scores.slice(0, 10);
  }
  store.best = Math.max(store.best, score); save();
  $('over-title').textContent = place === 1 ? '🏆 Sieg!' : '🏁 Platz ' + place + ' von ' + riders.length;
  $('over-score').textContent = fmt(score);
  $('over-badge').classList.toggle('hidden', !record);
  $('over-badge').textContent = newMedal ? '🏅 NEUE MEDAILLE!' : '🏆 NEUER REKORD!';
  $('over-medals').innerHTML = MEDALS.map(([icon, v]) => '<span class="medal' + (score >= v ? ' got' : '') + '">' + icon + ' ' + fmt(v) + '</span>').join('');
  $('over-stats').innerHTML = [['Sprünge', S.jumps], ['Beste Combo', fmt(S.bestCombo)], ['Perfect Pops', S.pops], ['Perfekte Landungen', S.perfect], ['Längste Luft', S.maxAir.toFixed(1) + ' s'], ['Stürze', S.crashes]]
    .map(([k, v]) => '<span>' + k + ' <b>' + v + '</b></span>').join('');
  $('over-race').innerHTML = rank.map((r, i) => '<div class="br' + (r.isPlayer ? ' me' : '') + '"><span class="dot-c" style="background:' + dotColor(r) + '"></span>' + (i + 1) + '. ' + r.name + '<b>' + fmt(r.score) + '</b></div>').join('');
  renderScores($('over-table'), 5, id);
  updateMenu(); show('over');
  if (place === 1 || record) sfx.fanfare();
  setupRiders(false);
}
function pause() { if (game.state === 'play') { releaseAll(); game.state = 'paused'; sfx.ride(0, 0, false); show('pause'); } }
function resume() { if (game.state === 'paused') { game.state = 'play'; show(null); } }
function toMenu() { game.state = 'menu'; playUI(false); setupRiders(false); updateMenu(); show('menu'); }

const click = (id, fn) => $(id).addEventListener('click', () => { sfx.init(); sfx.tone(620, 0.05, 'square', 0.08); fn(); });
click('btn-start', startGame);
click('btn-retry', startGame);
click('btn-restart', startGame);
click('btn-resume', resume);
click('btn-quit', toMenu);
click('btn-menu', toMenu);
click('btn-pause', pause);
click('btn-howto', () => show('howto'));
click('btn-scores', () => { renderScores($('scores-list'), 10); show('scores'); });
const soundLabel = () => { $('btn-sound').textContent = store.muted ? 'Sound: Aus' : 'Sound: An'; };
click('btn-sound', () => { store.muted = !store.muted; save(); sfx.mute(store.muted); soundLabel(); });
const QNAMES = { auto: 'Auto', high: 'Hoch', medium: 'Mittel', low: 'Niedrig' };
const qualityLabel = () => { $('btn-quality').textContent = 'Grafik: ' + QNAMES[store.quality]; };
click('btn-quality', () => {
  const order = Object.keys(QNAMES);
  store.quality = order[(order.indexOf(store.quality) + 1) % order.length];
  save(); location.reload();
});
qualityLabel();
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => show(b.dataset.goto)));

// ---------- Sticks ----------
const stickL = { el: $('stick-l'), zone: $('zone-l'), id: null, latch: false };
const stickR = { el: $('stick-r'), zone: $('zone-r'), id: null };
function place(st, cx, cy) {
  const r = st.el.offsetWidth / 2;
  st.cx = cx; st.cy = cy;
  st.el.style.left = cx - r + 'px'; st.el.style.top = cy - r + 'px';
}
function stickHome(st) {
  const r = (st.el.offsetWidth || 120) / 2, m = r + 30;
  place(st, st === stickL ? m + 6 : window.innerWidth - m - 6, window.innerHeight - m + 4);
}
const lbl = (st, sel, on) => st.el.querySelector(sel).classList.toggle('on', on);
function onLeft(x, y) {
  const dz = (v) => (Math.abs(v) < 0.18 ? 0 : Math.sign(v) * (Math.abs(v) - 0.18) / 0.82);
  input.x = dz(x); input.y = dz(y);
  if (y < -0.6 && !stickL.latch) { stickL.latch = true; input.jump = true; }
  if (y > -0.35) stickL.latch = false;
  lbl(stickL, '.up', stickL.latch); lbl(stickL, '.down', y > 0.6);
  lbl(stickL, '.left', x < -0.3); lbl(stickL, '.right', x > 0.3);
}
function setGrab(g) {
  if (input.grab === g) return;
  input.grab = g;
  if (g && player().mode === 'air') sfx.tone(760, 0.06, 'square', 0.06);
  stickR.el.querySelectorAll('.lbl').forEach((l) => l.classList.toggle('on', l.dataset.g === g));
}
function onRight(x, y) {
  setGrab(Math.hypot(x, y) > 0.5 ? (Math.abs(x) > Math.abs(y) ? (x > 0 ? 'indy' : 'melon') : (y < 0 ? 'method' : 'tail')) : null);
}
function move(st, e, fn) {
  const r = st.el.offsetWidth / 2;
  let dx = e.clientX - st.cx, dy = e.clientY - st.cy;
  const m = Math.hypot(dx, dy);
  if (m > r) { dx *= r / m; dy *= r / m; }
  st.el.querySelector('.knob').style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
  fn(dx / r, dy / r);
}
function release(st, fn) {
  const id = st.id;
  st.id = null;
  if (id !== null) { try { st.zone.releasePointerCapture(id); } catch (e) { /* schon frei */ } }
  st.el.querySelector('.knob').style.transform = '';
  st.el.classList.remove('active');
  stickHome(st); fn(0, 0);
}
function bind(st, fn) {
  st.zone.addEventListener('pointerdown', (e) => {
    if (st.id !== null || game.state !== 'play') return;
    e.preventDefault(); sfx.init(); $('hint').classList.add('hidden');
    st.id = e.pointerId;
    try { st.zone.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    const r = st.el.offsetWidth / 2;
    place(st, clamp(e.clientX, r + 6, window.innerWidth - r - 6), clamp(e.clientY, r + 70, window.innerHeight - r - 6));
    st.el.classList.add('active');
    move(st, e, fn);
  });
  st.zone.addEventListener('pointermove', (e) => { if (e.pointerId === st.id) { e.preventDefault(); move(st, e, fn); } });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) st.zone.addEventListener(type, (e) => { if (e.pointerId === st.id) release(st, fn); });
}
bind(stickL, onLeft);
bind(stickR, onRight);

// ---------- Tastatur ----------
const keys = new Set();
let grabKeys = [];
const GRAB_MAP = { i: 'method', k: 'tail', j: 'melon', l: 'indy' };
function keyAxes() {
  input.x = (keys.has('arrowright') || keys.has('d') ? 1 : 0) - (keys.has('arrowleft') || keys.has('a') ? 1 : 0);
  input.y = (keys.has('arrowdown') || keys.has('s') ? 1 : 0) - (keys.has('arrowup') || keys.has('w') ? 1 : 0);
}
function releaseAll() {
  keys.clear(); grabKeys = [];
  input.x = 0; input.y = 0; input.jump = false; input.grab = null;
  if (stickL.id !== null) release(stickL, onLeft);
  if (stickR.id !== null) release(stickR, onRight);
}
window.addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  sfx.init();
  if (k === 'p' || k === 'escape') { if (game.state === 'play') pause(); else resume(); return; }
  if (game.state !== 'play') return;
  if (k.startsWith('arrow') || k === ' ') e.preventDefault();
  if (e.repeat) return;
  if (k === ' ' || k === 'arrowup' || k === 'w') input.jump = true;
  if (GRAB_MAP[k]) { grabKeys.push(k); setGrab(GRAB_MAP[k]); return; }
  keys.add(k); keyAxes();
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (GRAB_MAP[k]) { grabKeys = grabKeys.filter((x) => x !== k); setGrab(GRAB_MAP[grabKeys[grabKeys.length - 1]] || null); return; }
  if (keys.delete(k)) keyAxes();
});
window.addEventListener('blur', () => { releaseAll(); pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { releaseAll(); pause(); } });
document.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- Schleife ----------
function resize() {
  view.resize(window.innerWidth, window.innerHeight);
  stickHome(stickL); stickHome(stickR);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 150));

let last = performance.now(), acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (game.state !== 'paused') {
    game.time += dt;
    acc += dt;
    for (let n = 0; acc >= DT && n < 8; n++) { step(); acc -= DT; }
    if (acc >= DT) acc = 0;
    game.cheer = Math.max(0, game.cheer - dt * 0.5);
    const me = player();
    if (game.state !== 'play' && me.done) setupRiders(false);   // Demo-Fahrt von vorn
    if (game.state === 'play') {
      updateHud(dt);
      sfx.ride(me.done ? 0 : me.v, me.lean, me.mode === 'ground');
    } else sfx.ride(0, 0, false);
  }
  view.update(riders, game.state === 'paused' ? 0 : dt, game.time, game.cheer, game.state === 'menu' ? 'menu' : game.state === 'over' || (game.state === 'play' && player().done) ? 'finish' : false);
}

setupRiders(false);
resize();
updateMenu();
soundLabel();
requestAnimationFrame(frame);
$('loading').classList.add('done');
setTimeout(() => $('loading').remove(), 700);
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});

// Debug / Tests
window.GK = { view, game, input, step, startGame, store, get riders() { return riders; } };
