// =====================================================================
// Spielablauf, Eingabe (Sticks/Tastatur), HUD, Sound, Highscores
// =====================================================================
import { newRider, newInput, stepRider, botInput, trickItems, comboMult, streakMult, predictAir, nextKicker } from './sim.js';
import { createView } from './render.js';
import { loadRider } from './gfx/rider.js';
import { FINISH } from './track.js';
import { createAudio } from './audio.js';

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
const store = { best: 0, scores: [], name: 'Fahrer', muted: false, music: true, seenHint2: false, quality: 'auto' };
try { Object.assign(store, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { /* ohne Speicher spielbar */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* voll oder gesperrt */ } };

const sfx = createAudio(store);
const buzz = (p) => { if (navigator.vibrate) navigator.vibrate(p); };

// ---------- Zustand ----------
// Erst den Ladebildschirm zeigen und die Schrift laden, dann den Berg aufbauen
await Promise.race([
  Promise.all([600, 800, 900].map((w) => document.fonts.load('italic ' + w + ' 40px "Barlow Condensed"'))),
  new Promise((r) => setTimeout(r, 2500)),
]).catch(() => {});
await new Promise((r) => setTimeout(r, 60));
let view;
try { await loadRider(); view = await createView($('game'), store.quality, () => { if (store.quality !== 'low') { store.quality = 'low'; save(); location.reload(); } }); } catch (e) { $('loading').remove(); $('screen-menu').classList.remove('active'); $('nogl').classList.add('active'); throw e; }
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
    if (k) {
      // Zeit bis zur Kante: erst "halten", kurz davor "loslassen"
      const eta = (k.s - R.s) / Math.max(R.v, 5);
      if (R.popT > 0) cue = 3; else if (eta < 0.24) cue = R.held ? 2 : 1; else if (eta < 1.3) cue = R.held ? 4 : 1;
    }
  }
  set('chips', chips, (v) => { $('combo').innerHTML = v; });
  set('warn', warn, (v) => $('warn').classList.toggle('hidden', !v));
  set('cue', cue, (v) => {
    $('cue').classList.toggle('hidden', !v); $('cue').classList.toggle('armed', v === 2 || v === 3); $('cue').classList.toggle('calm', v === 4);
    $('cue').textContent = ['', 'SPRUNG HALTEN', 'LOSLASSEN!', '✓', 'HALTEN …'][v];
    $('btn-jump').classList.toggle('call', v === 1); $('btn-jump').classList.toggle('now', v === 2);
  });
  set('air', R.mode === 'air', (v) => {
    $('controls').classList.toggle('air', v);
    const t = v ? ['FRONTFLIP', 'BACKFLIP'] : ['TEMPO', 'BREMSE'];
    stickL.el.querySelector('.up').textContent = t[0]; stickL.el.querySelector('.down').textContent = t[1];
  });
  set('charge', Math.round((R.held ? R.charge : 0) * 40), (v) => $('btn-jump').style.setProperty('--c', v / 40));
}

// ---------- Ereignisse aus der Simulation ----------
function handle(e) {
  const R = e.R;
  if (!R.isPlayer || game.state !== 'play') return;
  const z = -R.s;
  switch (e.type) {
    case 'pop':
      popup(e.perfect ? 'PERFECT POP!  +100' : e.late ? 'SPÄT LOSGELASSEN' : 'POP!', e.perfect ? 'lime' : e.late ? 'yellow' : 'cyan');
      sfx.play('pop', e.perfect ? 1 : 0.7); if (e.perfect) { sfx.notes(2, 0.25); buzz(15); }
      break;
    case 'nopop': popup('KEIN ABSPRUNG!', 'yellow'); break;
    case 'early': popup('ZU FRÜH!', 'yellow'); break;
    case 'ollie': sfx.play('pop', 0.6, 1.08); break;
    case 'rail': if (e.fromAir) popup('AUF DIE RAIL!  +200', 'cyan'); sfx.play('land3', 0.5, 1.25); break;
    case 'grind': popup((e.time > 0.4 ? 'GRIND ' : '') + '+' + fmt(e.pts), 'yellow'); break;
    case 'land':
      view.burst(R.x, R.y, z, clamp(Math.round(e.airT * 26), 10, 50), 4 + e.airT * 2);
      view.shake(clamp(e.airT * 0.3, 0.1, 0.7));
      sfx.land(clamp(e.airT / 2.5, 0, 1));
      buzz(20);
      if (e.total) {
        e.items.forEach((i, n) => popup(i.name.toUpperCase() + '  +' + fmt(i.pts), n % 2 ? 'cyan' : 'yellow'));
        if (e.mult > 1) popup('COMBO ×' + e.mult.toFixed(1), 'lime');
        popup('+' + fmt(e.total), 'total');
        if (e.perfect) popup('PERFECT LANDING!', 'pink');
        game.cheer = 1;
        sfx.notes(clamp(e.items.length + (e.perfect ? 2 : 1), 2, 5));
        if (e.total >= 2500) sfx.play('cheer', 0.45);
      }
      break;
    case 'crash':
      popup(e.reason, 'bad');
      view.burst(R.x, R.y, z, 60, 9); view.shake(1.2);
      sfx.play('crash', 0.9);
      buzz([60, 40, 120]);
      break;
    case 'finish':
      $('banner').textContent = 'ZIEL!'; $('banner').classList.remove('hidden');
      game.finishT = 0; game.cheer = 1.5; sfx.notes(5, 0.4); sfx.play('cheer', 0.8);
      break;
    default:
  }
}

// ---------- Simulation ----------
function step() {
  const me = player();
  if (game.state === 'menu' || game.state === 'over' || game.autopilot) botInput(me, input);
  if (me.done && game.state === 'play') { input.x = 0; input.y = 0; input.grab = null; input.jump = false; input.hold = false; }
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
  if (on) { stickHome(stickL); return; }
  for (const id of ['warn', 'cue', 'banner', 'hint']) $(id).classList.add('hidden');
  $('combo').innerHTML = ''; $('popups').innerHTML = '';
}
function updateMenu() {
  $('menu-best').textContent = fmt(store.best);
  $('menu-medals').textContent = MEDALS.slice(0, medalCount(store.best)).map((m) => m[0]).join('');
}
function startGame() {
  sfx.init(); sfx.music(1); goLandscape();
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
  if (!store.seenHint2) {
    $('hint').innerHTML = 'Links <b>lenken</b> · Rechts <b>SPRUNG halten</b> = Schwung laden, an der Kante <b>loslassen</b><br>In der Luft: Stick = <b>drehen</b>, Knöpfe rechts = <b>Grabs</b>';
    $('hint').classList.remove('hidden');
    setTimeout(() => $('hint').classList.add('hidden'), 9000);
    store.seenHint2 = true; save();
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
  if (place === 1 || record) sfx.play('cheer', 0.7);
  sfx.music(0.6);
  setupRiders(false);
}
function pause() { if (game.state === 'play') { releaseAll(); game.state = 'paused'; sfx.ride(null); sfx.music(0.35); show('pause'); } }
function resume() { if (game.state === 'paused') { game.state = 'play'; sfx.music(1); show(null); } }
function toMenu() { game.state = 'menu'; sfx.music(0.6); playUI(false); setupRiders(false); updateMenu(); show('menu'); }

const click = (id, fn) => $(id).addEventListener('click', () => { sfx.init(); sfx.click(); fn(); });
click('btn-start', startGame);
click('btn-retry', startGame);
click('btn-restart', startGame);
click('btn-resume', resume);
click('btn-quit', toMenu);
click('btn-menu', toMenu);
click('btn-pause', pause);
click('btn-howto', () => show('howto'));
click('btn-scores', () => { renderScores($('scores-list'), 10); show('scores'); });
const soundLabel = () => {
  $('btn-sound').textContent = 'Effekte: ' + (store.muted ? 'Aus' : 'An');
  for (const id of ['btn-music', 'btn-music2']) $(id).textContent = 'Musik: ' + (store.music ? 'An' : 'Aus');
};
const toggleMusic = () => { store.music = !store.music; save(); sfx.apply(); soundLabel(); };
click('btn-sound', () => { store.muted = !store.muted; save(); sfx.apply(); soundLabel(); });
click('btn-music', toggleMusic);
click('btn-music2', toggleMusic);
const QNAMES = { auto: 'Auto', high: 'Hoch', medium: 'Mittel', low: 'Niedrig' };
const qualityLabel = () => { $('btn-quality').textContent = 'Grafik: ' + QNAMES[store.quality]; };
click('btn-quality', () => {
  const order = Object.keys(QNAMES);
  store.quality = order[(order.indexOf(store.quality) + 1) % order.length];
  save(); location.reload();
});
qualityLabel();
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => show(b.dataset.goto)));

// ---------- Querformat ----------
const touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
const root = document.documentElement;
const canLock = !!(root.requestFullscreen && screen.orientation && screen.orientation.lock);
let portraitOk = false, startedAt = 0;
async function goLandscape() {
  startedAt = performance.now();
  if (!touch || !canLock || portraitOk) return;
  try {
    if (!document.fullscreenElement) await root.requestFullscreen({ navigationUI: 'hide' });
    await screen.orientation.lock('landscape');
  } catch (e) { /* z. B. iPhone: dort hilft nur selbst drehen */ }
}
function checkRotate() {
  const need = touch && !portraitOk && window.innerHeight > window.innerWidth * 1.05;
  $('rotate').classList.toggle('hidden', !need);
  if (need) pause();
}
$('btn-rotate').classList.toggle('hidden', !canLock);
click('btn-rotate', goLandscape);
click('btn-portrait', () => { portraitOk = true; checkRotate(); });

// ---------- Stick links: lenken, Tempo, bremsen, in der Luft drehen ----------
const stickL = { el: $('stick-l'), zone: $('zone-l'), id: null };
function place(st, cx, cy) {
  const r = st.el.offsetWidth / 2;
  st.cx = cx; st.cy = cy;
  st.el.style.left = cx - r + 'px'; st.el.style.top = cy - r + 'px';
}
function stickHome(st) {
  const r = (st.el.offsetWidth || 120) / 2, safe = parseFloat(getComputedStyle($('controls')).paddingLeft) || 0;
  place(st, safe + r + 34, window.innerHeight - r - 30);
}
const lbl = (st, sel, on) => st.el.querySelector(sel).classList.toggle('on', on);
function onLeft(x, y) {
  const dz = (v) => (Math.abs(v) < 0.18 ? 0 : Math.sign(v) * (Math.abs(v) - 0.18) / 0.82);
  input.x = dz(x); input.y = dz(y);
  lbl(stickL, '.up', y < -0.55); lbl(stickL, '.down', y > 0.6);
  lbl(stickL, '.left', x < -0.3); lbl(stickL, '.right', x > 0.3);
}

// ---------- Rechts: großer Sprungknopf und vier Grab-Knöpfe ----------
// Am Boden zählt die ganze rechte Hälfte als Sprung, man muss also nicht hinsehen.
// In der Luft kann der Daumen vom Sprungknopf direkt auf einen Grab rutschen.
const padBtns = [...document.querySelectorAll('.pad')], fingers = new Map();
function hit(x, y) {
  let best = 'jump', bestD = Infinity;
  const air = player().mode === 'air';
  for (const b of padBtns) {
    const r = b.getBoundingClientRect(), d = Math.hypot(x - r.left - r.width / 2, y - r.top - r.height / 2) / (r.width / 2);
    if (b.dataset.g && !air && d > 1) continue;
    if (d < bestD) { bestD = d; best = b.dataset.g || 'jump'; }
  }
  return best;
}
function applyPad() {
  const vals = [...fingers.values()];
  setHold(vals.includes('jump'));
  setGrab(vals.filter((v) => v !== 'jump').pop() || null);
}
function setHold(on) {
  if (input.hold === on) return;
  input.hold = on;
  $('btn-jump').classList.toggle('on', on);
}
function setGrab(g) {
  if (input.grab === g) return;
  input.grab = g;
  if (g && player().mode === 'air') sfx.swish(0.5);
  padBtns.forEach((b) => { if (b.dataset.g) b.classList.toggle('on', b.dataset.g === g); });
}
const zoneR = $('zone-r');
zoneR.addEventListener('pointerdown', (e) => {
  if (game.state !== 'play') return;
  e.preventDefault(); sfx.init(); $('hint').classList.add('hidden');
  try { zoneR.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  fingers.set(e.pointerId, hit(e.clientX, e.clientY)); applyPad();
});
zoneR.addEventListener('pointermove', (e) => {
  if (!fingers.has(e.pointerId)) return;
  e.preventDefault();
  if (player().mode === 'air' || fingers.get(e.pointerId) !== 'jump') { fingers.set(e.pointerId, hit(e.clientX, e.clientY)); applyPad(); }
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) zoneR.addEventListener(type, (e) => { if (fingers.delete(e.pointerId)) applyPad(); });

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
  fingers.clear(); setHold(false); setGrab(null);
  input.x = 0; input.y = 0; input.jump = false;
  if (player()) { player().held = false; player().charge = 0; }      // Pause darf keinen Sprung auslösen
  if (stickL.id !== null) release(stickL, onLeft);
}
window.addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  sfx.init();
  if (k === 'p' || k === 'escape') { if (game.state === 'play') pause(); else resume(); return; }
  if (game.state !== 'play') return;
  if (k.startsWith('arrow') || k === ' ') e.preventDefault();
  if (e.repeat) return;
  if (k === ' ') { setHold(true); return; }
  if (GRAB_MAP[k]) { grabKeys.push(k); setGrab(GRAB_MAP[k]); return; }
  keys.add(k); keyAxes();
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (GRAB_MAP[k]) { grabKeys = grabKeys.filter((x) => x !== k); setGrab(GRAB_MAP[grabKeys[grabKeys.length - 1]] || null); return; }
  if (k === ' ') { setHold(false); return; }
  if (keys.delete(k)) keyAxes();
});
// das Umschalten ins Vollbild kann kurz den Fokus nehmen: dann nicht pausieren
window.addEventListener('blur', () => { if (performance.now() - startedAt > 1500) { releaseAll(); pause(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) { releaseAll(); pause(); } sfx.apply(); });
document.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- Schleife ----------
function resize() {
  view.resize(window.innerWidth, window.innerHeight);
  if (stickL.id === null) stickHome(stickL);
  checkRotate();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 150));

let last = performance.now(), acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.05);      // der erste Zeitstempel kann vor "last" liegen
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
      sfx.ride(me.done && me.v < 1 ? null : me);
    } else sfx.ride(null);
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
window.GK = { view, sfx, game, input, step, startGame, store, get riders() { return riders; } };
