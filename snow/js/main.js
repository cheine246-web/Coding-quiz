// =====================================================================
// Spielablauf, Eingabe (Sticks/Tastatur), HUD, Sound, Highscores
// =====================================================================
import { newRider, newInput, stepRider, botInput, trickItems, comboMult, streakMult, predictAir, nextKicker, nextLip } from './sim.js';
import { createView } from './render.js';
import { loadRider } from './gfx/rider.js';
import { LEVEL, LEVELS, FINISH, PIPE, LIP, groundHeight } from './track.js';
import { createNet, Remote, packRider, cleanName, cleanCode, MAX_PLAYERS } from './net.js';
import { createAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const fmt = (n) => Math.round(n).toLocaleString('de-DE');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DT = 1 / 120;
const medalsOf = (level) => ['🥉', '🥈', '🥇'].map((m, i) => [m, level.medals[i]]);
const MEDALS = medalsOf(LEVEL);                       // Test-Bot (Stärke 1.0) holt ca. 75.000
const medalCount = (score, list = MEDALS) => list.filter(([, v]) => score >= v).length;
const BOTS = [
  { name: 'Max', skill: 0.45, x: -4, lane: -3.2, drag: 1.03, color: '#e8272f' },
  { name: 'Lena', skill: 0.65, x: 4, lane: 2.6, drag: 1.0, color: '#a855f7' },
  { name: 'Kai', skill: 0.82, x: -8, lane: -2.0, drag: 0.98, color: '#16a34a' },
];
const LOOKS = BOTS.map((b) => ({ look: b.name, color: b.color }));       // Aussehen der Mitspieler
const ME_COLOR = '#ff6a00';

// ---------- Speicher ----------
const KEY = 'gipfelking.v1';
const store = { levels: {}, name: 'Fahrer', muted: false, music: true, seenHint2: false, flips: 0, quality: 'auto' };
try { Object.assign(store, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { /* ohne Speicher spielbar */ }
// frühere Fassung kannte nur eine Strecke
if (store.best || store.scores) { store.levels.park = store.levels.park || { best: store.best || 0, scores: store.scores || [] }; delete store.best; delete store.scores; }
for (const id of Object.keys(LEVELS)) store.levels[id] = Object.assign({ best: 0, scores: [] }, store.levels[id]);
const mine = store.levels[LEVEL.id];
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
const game = { state: 'menu', time: 0, finishT: 0, cheer: 0, autopilot: 0, count: 0, overlay: false, slow: 1, slowT: 0, slowReady: 0, sendT: 0 };
const input = newInput();
const botIn = [newInput(), newInput(), newInput()];
let riders = [], events = [];
let race = null;            // Online-Rennen: { others: [{ slot, name, color, R, remote, score, done, left }], final }
const player = () => riders[0];

// Eigene Fahrer: 'bots' (Solo-Rennen), 'net' (Freunde) oder nur ich (Menü)
function setupRiders(kind) {
  const me = newRider({ isPlayer: true, name: 'Du', skill: 0.8, color: ME_COLOR });
  riders = [me];
  if (kind === 'bots') for (const b of BOTS) riders.push(newRider({ name: b.name, skill: b.skill, x: b.x, lane: b.lane, drag: b.drag, color: b.color }));
  if (kind === 'net') {
    const lane = (slot) => (slot - 1.5) * 3.2;
    me.x = lane(net.room.me);
    for (const o of race.others) {
      o.R = newRider({ name: o.name, look: o.look, color: o.color, x: lane(o.slot) });
      o.remote = new Remote(o.R);
      riders.push(o.R);
    }
  }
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
// wer vor dem Ziel aussteigt, steht hinten
const byScore = (a, b) => !!(a.left && !a.done) - !!(b.left && !b.done) || b.score - a.score;
const rankRow = (r, i) => '<div class="br' + (r.isPlayer ? ' me' : '') + (r.left ? ' gone' : '') + '"><span class="dot-c" style="background:' + r.color + '"></span>' + (i + 1) + '. ' + esc(r.name) + (r.note ? '<span class="wait">' + r.note + '</span>' : '') + '<b>' + fmt(r.score) + '</b></div>';
function updateHud(dt) {
  const R = player();
  set('score', Math.round(R.score), (v) => { $('score').textContent = fmt(v); });
  set('best', Math.max(mine.best, Math.round(R.score)), (v) => { $('best').textContent = fmt(v); });
  const next = MEDALS[medalCount(R.score)];
  set('goal', next ? 'ZIEL ' + next[0] + ' ' + fmt(next[1]) : '🥇 GOLD GEHOLT!', (v) => { $('goal').textContent = v; });
  set('bar', Math.round(clamp(R.s / FINISH, 0, 1) * 200), (v) => { $('bar').style.width = v / 2 + '%'; });
  riders.forEach((r, i) => {
    if (!i) return;
    const el = $('progress').querySelector('[data-n="' + i + '"]');
    if (el) el.style.left = clamp(r.s / FINISH, 0, 1) * 100 + '%';
  });
  set('speed', Math.round(R.v * 3.6), (v) => { $('speed').textContent = v + ' km/h'; });
  set('streak', R.streak, (v) => { $('streak').textContent = v ? '🔥 STREAK ×' + streakMult(R).toFixed(1) : ''; });
  const rank = riders.slice().sort(byScore);
  set('board', rank.map((r) => r.name + Math.round(r.score) + !!r.left).join(), () => { $('board').innerHTML = rank.map(rankRow).join(''); });
  // Live-Combo, Warnung, Absprung-Hinweis
  let chips = '', warn = false, cue = 0;
  if (R.mode === 'air') {
    const items = R.airT > 0.5 ? trickItems(R) : [];
    chips = items.map((i) => '<span class="chip">' + i.name + ' +' + i.pts + '</span>').join('');
    if (items.length > 1) chips += '<span class="chip mult">COMBO ×' + comboMult(items.length).toFixed(1) + '</span>';
    hud.predT -= dt;
    if (hud.predT <= 0) { hud.predT = 0.08; hud.airLeft = predictAir(R); }
    if (store.flips < 2 && !R.done && Math.abs(R.flip) < 0.5 && R.airT > 0.15 && hud.airLeft > 0.95) cue = 5;       // so lange, bis man es kann
    warn = hud.airLeft < 0.45 && Object.values(R.grabW).some((w) => w > 0.4);
  } else if (R.mode === 'rail') {
    chips = '<span class="chip">' + (R.board ? 'Boardslide ' : 'Grind ') + '+' + fmt(R.railPts) + '</span>';
  } else if (R.mode === 'ground' && !R.done) {
    const k = nextKicker(R.x, R.s), lip = nextLip(R);
    if (k || lip !== null) {
      // Zeit bis zur Kante (Wand oder Kicker): erst "halten", kurz davor "loslassen"
      const eta = lip !== null ? lip : (k.s - R.s) / Math.max(R.v, 5);
      if (R.popT > 0) cue = 3; else if (eta < 0.24) cue = R.held ? 2 : 1; else if (eta < 1.3) cue = R.held ? 4 : 1;
    }
  }
  set('chips', chips, (v) => { $('combo').innerHTML = v; });
  set('warn', warn, (v) => $('warn').classList.toggle('hidden', !v));
  set('cue', cue, (v) => {
    $('cue').classList.toggle('hidden', !v); $('cue').classList.toggle('armed', v === 2 || v === 3); $('cue').classList.toggle('calm', v === 4); $('cue').classList.toggle('tip', v === 5);
    $('cue').textContent = ['', 'SPRUNG HALTEN', 'LOSLASSEN!', '✓', 'HALTEN …', touch ? 'KNOPF TIPPEN ODER STICK ↓ = BACKFLIP' : 'LEERTASTE ODER ↓ = BACKFLIP'][v];
    $('btn-jump').classList.toggle('call', v === 1); $('btn-jump').classList.toggle('now', v === 2);
  });
  // rückwärts unterwegs: Knopf zum Zurückdrehen anbieten
  set('turn', R.stance === 1 && R.mode === 'ground' && !R.done, (v) => $('controls').classList.toggle('switch', v));
  // Höhe über der Halfpipe-Kante
  const high = R.pipe && R.airT > 0.12 ? Math.max(0, Math.round((R.y - groundHeight(R.pipe.sd * (LIP + 0.1), R.s)) * 10) / 10) : 0;
  set('high', high, (v) => { $('height').classList.toggle('hidden', !v); if (v) $('height').firstElementChild.textContent = v.toFixed(1).replace('.', ','); });
  set('air', R.mode === 'air', (v) => {
    $('controls').classList.toggle('air', v);
    const t = v ? ['FRONTFLIP', 'BACKFLIP'] : ['TEMPO', 'BREMSE'];
    stickL.el.querySelector('.up').textContent = t[0]; stickL.el.querySelector('.down').textContent = t[1];
    $('btn-jump').children[0].textContent = v ? 'BACKFLIP' : 'SPRUNG'; $('btn-jump').children[1].textContent = v ? 'tippen' : 'halten';
  });
  set('charge', Math.round((R.held ? R.charge : 0) * 40), (v) => $('btn-jump').style.setProperty('--c', v / 40));
}

// Schneespritzer auf der Linse nach einem Sturz
function lensSnow() {
  const el = $('lens'), rnd = (a, b) => a + Math.random() * (b - a);
  el.style.backgroundImage = Array.from({ length: 26 }, () => {
    const r = rnd(5, 34), a = rnd(0.45, 0.9).toFixed(2);
    return 'radial-gradient(ellipse ' + (r * rnd(0.8, 1.4)).toFixed() + 'px ' + r.toFixed() + 'px at ' + rnd(0, 100).toFixed(1) + '% ' + rnd(0, 100).toFixed(1) + '%, rgba(244,249,255,' + a + ') 0 35%, rgba(232,242,255,' + (a * 0.4).toFixed(2) + ') 70%, transparent)';
  }).join(',');
  el.classList.add('on');
  setTimeout(() => el.classList.remove('on'), 120);
}

// ---------- Ereignisse aus der Simulation ----------
function handle(e) {
  const R = e.R;
  if (!R.isPlayer || game.state !== 'play') return;
  const z = -R.s;
  switch (e.type) {
    case 'pop':
      popup(e.perfect ? 'PERFECT POP!  +100' : e.late ? 'SPÄT LOSGELASSEN' : 'POP!', e.perfect ? 'lime' : e.late ? 'yellow' : 'cyan');
      sfx.play('pop', e.perfect ? 1 : 0.7); if (e.perfect) { sfx.notes(2, 0.25); buzz(15); view.flames(R.s, R.x); }
      break;
    case 'lip': sfx.swish(0.6); break;
    case 'turn': sfx.play('land3', 0.45, 1.3); view.burst(R.x, R.y, z, 14, 4); break;
    case 'nopop': popup('KEIN ABSPRUNG!', 'yellow'); break;
    case 'early': popup('ZU FRÜH!', 'yellow'); break;
    case 'ollie': sfx.play('pop', 0.6, 1.08); break;
    case 'rail': if (e.fromAir) popup('AUF DIE RAIL!  +200', 'cyan'); sfx.play('land3', 0.5, 1.25); break;
    case 'grind': popup((e.time > 0.4 ? 'GRIND ' : '') + '+' + fmt(e.pts), 'yellow'); break;
    case 'land':
      view.burst(R.x, R.y, z, clamp(Math.round(e.airT * 26), 10, 50), 4 + e.airT * 2);
      view.shake(clamp(e.airT * 0.3, 0.1, 0.7));
      if (e.airT > 0.7) view.ring(R.x, R.y, z, 1.6 + e.airT * 1.5);
      game.slowT = 0;
      sfx.land(clamp(e.airT / 2.5, 0, 1));
      buzz(20);
      if (e.height >= 3) { popup((e.height >= 6 ? 'RIESIG! ' : '') + e.height.toFixed(1).replace('.', ',') + ' M HOCH', e.height >= 6 ? 'pink' : 'cyan'); if (e.height >= 6) game.cheer = 1; }
      if (e.total) {
        e.items.forEach((i, n) => popup(i.name.toUpperCase() + '  +' + fmt(i.pts), n % 2 ? 'cyan' : 'yellow'));
        if (e.mult > 1) popup('COMBO ×' + e.mult.toFixed(1), 'lime');
        popup('+' + fmt(e.total), 'total');
        if (e.perfect) popup('PERFECT LANDING!', 'pink');
        if (e.boost > 0) sfx.play('swish1', 0.7, 0.62);
        if (e.items.some((i) => i.name.endsWith('flip'))) { store.flips++; save(); }
        game.cheer = 1;
        sfx.notes(clamp(e.items.length + (e.perfect ? 2 : 1), 2, 5));
        if (e.total >= 6000) view.flames(R.s, R.x);
        if (e.total >= 2500) sfx.play('cheer', 0.45);
      }
      break;
    case 'crash':
      popup(e.reason, 'bad');
      view.burst(R.x, R.y, z, 60, 9); view.shake(1.2); lensSnow(); game.slowT = 0;
      sfx.play('crash', 0.9);
      buzz([60, 40, 120]);
      break;
    case 'finish':
      $('banner').textContent = 'ZIEL!'; $('banner').classList.remove('hidden');
      game.finishT = 0; game.cheer = 1.5; sfx.notes(5, 0.4); sfx.play('cheer', 0.8);
      view.celebrate(true);
      for (let i = 0; i < 6; i++) sfx.play('land1', 0.35, 0.55, 0.35 + i * 0.42);
      break;
    default:
  }
}

// ---------- Simulation ----------
function step() {
  const me = player();
  if (game.state === 'menu' || game.state === 'over' || game.autopilot) botInput(me, input);
  if (me.done && game.state === 'play') { input.x = 0; input.y = 0; input.grab = null; input.jump = false; input.hold = false; input.turn = false; }
  stepRider(me, input, DT, events);
  for (let i = 1; i < riders.length && !race; i++) {
    botInput(riders[i], botIn[i - 1]);
    stepRider(riders[i], botIn[i - 1], DT, events);
  }
  for (const e of events) handle(e);
  events.length = 0;
  if (game.state === 'play' && me.done) { game.finishT += DT; if (game.finishT > 3.5) endGame(); }
}

// ---------- Screens & Ablauf ----------
const screens = ['menu', 'net', 'howto', 'scores', 'pause', 'over'];
const show = (name) => screens.forEach((s) => $('screen-' + s).classList.toggle('active', s === name));
function playUI(on) {
  for (const id of ['hud', 'controls']) $(id).classList.toggle('hidden', !on);
  if (on) { stickHome(stickL); return; }
  for (const id of ['warn', 'cue', 'banner', 'hint']) $(id).classList.add('hidden');
  $('combo').innerHTML = ''; $('popups').innerHTML = '';
}
function updateMenu() {
  $('menu-best').textContent = fmt(mine.best);
  $('menu-medals').textContent = '';
  $('levels').innerHTML = Object.values(LEVELS).map((l) => {
    const list = medalsOf(l), n = medalCount(store.levels[l.id].best, list);
    return '<button class="level' + (l === LEVEL ? ' on' : '') + '" data-id="' + l.id + '" aria-pressed="' + (l === LEVEL) + '"><em>' + (n ? list[n - 1][0] : '') + '</em><b>' + l.name + '</b><i>' + l.sub + '</i></button>';
  }).join('');
}
// Andere Strecke = andere Welt: Seite mit der neuen Map laden
function chooseLevel(id) {
  if (id === LEVEL.id) return;
  try { localStorage.setItem('gipfelking.map', id); } catch (e) { /* gilt dann nur für dieses Mal */ }
  document.querySelectorAll('.level').forEach((b) => { b.classList.toggle('on', b.dataset.id === id); }); $('btn-start').disabled = true; $('btn-start').textContent = 'LÄDT …';
  location.href = location.pathname + '?map=' + id;
}
$('levels').addEventListener('click', (e) => { const b = e.target.closest('.level'); if (b) { sfx.init(); sfx.click(); chooseLevel(b.dataset.id); } });

const startSolo = () => { race = null; startGame(); };
function startGame() {
  sfx.init(); sfx.music(1); goLandscape();
  releaseAll();
  setupRiders(race ? 'net' : 'bots');
  Object.assign(game, { state: 'play', finishT: 0, cheer: 0, count: race ? 3.6 : 0, overlay: false, slow: 1, slowT: 0, slowReady: 0, sendT: 0 });
  hud.last = {}; hud.airLeft = 9;
  $('progress').querySelectorAll('.dot').forEach((d) => d.remove());
  riders.forEach((r, i) => {
    if (!i) return;
    const d = document.createElement('span');
    d.className = 'dot'; d.dataset.n = i; d.style.background = r.color;
    $('progress').appendChild(d);
  });
  $('banner').classList.add('hidden'); $('popups').innerHTML = '';
  show(null); playUI(true); updateHud(0);
  if (!store.seenHint2) {
    $('hint').innerHTML = 'Links <b>lenken</b> · Rechts <b>SPRUNG halten</b> = Schwung laden, an der Kante <b>loslassen</b><br>In der Luft: Stick = <b>drehen</b>, großer Knopf = <b>Backflip</b>, kleine Knöpfe = <b>Grabs</b>';
    $('hint').classList.remove('hidden');
    setTimeout(() => $('hint').classList.add('hidden'), 9000);
    store.seenHint2 = true; save();
  } else if (PIPE.swing && !store.seenPipe) {
    $('hint').innerHTML = 'Stick zur Seite = <b>die Wand hochfahren</b>, danach pendelst du von allein<br><b>SPRUNG halten</b> und an der Kante <b>loslassen</b> = höher fliegen';
    $('hint').classList.remove('hidden');
    setTimeout(() => $('hint').classList.add('hidden'), 9000);
    store.seenPipe = true; save();
  }
}
function renderScores(target, limit, highlight) {
  const list = mine.scores.slice(0, limit);
  if (!list.length) { target.innerHTML = '<div class="empty">Noch keine Einträge – ab auf den Berg!</div>'; return; }
  target.innerHTML = '<table>' + list.map((e, i) => '<tr class="' + (e.id === highlight ? 'me' : '') + '"><td>' + (i + 1) + '.</td><td>' +
    (e.id === highlight ? '<input class="name" maxlength="12" value="' + esc(e.name) + '">' : esc(e.name)) +
    '</td><td class="sc">' + fmt(e.score) + '</td></tr>').join('') + '</table>';
  const inp = target.querySelector('.name');
  if (inp) inp.addEventListener('input', () => {
    const e = mine.scores.find((x) => x.id === highlight);
    if (e) { e.name = inp.value.slice(0, 12) || 'Fahrer'; store.name = e.name; save(); }
  });
}
function endGame() {
  game.state = 'over';
  releaseAll(); playUI(false);
  // Bots, die noch unterwegs sind, im Schnelldurchlauf ins Ziel bringen
  for (let n = 0; !race && n < 120 * 200 && riders.some((r) => !r.done); n++) {
    for (let i = 1; i < riders.length; i++) {
      if (riders[i].done) continue;
      botInput(riders[i], botIn[i - 1]);
      stepRider(riders[i], botIn[i - 1], DT, events);
    }
  }
  events.length = 0;
  const me = player(), score = Math.round(me.score), S = me.stats;
  if (race) race.final = packRider(me, input, game.time);
  const rank = riders.slice().sort(byScore);
  const place = rank.indexOf(me) + 1;
  const record = score > mine.best, newMedal = medalCount(score) > medalCount(mine.best);
  let id = null;
  if (score > 0) {
    id = Date.now();
    mine.scores.push({ id, score, name: store.name });
    mine.scores.sort((a, b) => b.score - a.score);
    mine.scores = mine.scores.slice(0, 10);
  }
  mine.best = Math.max(mine.best, score); save();
  $('over-score').textContent = fmt(score);
  $('over-badge').classList.toggle('hidden', !record);
  $('over-badge').textContent = newMedal ? '🏅 NEUE MEDAILLE!' : '🏆 NEUER REKORD!';
  $('over-medals').innerHTML = MEDALS.map(([icon, v]) => '<span class="medal' + (score >= v ? ' got' : '') + '">' + icon + ' ' + fmt(v) + '</span>').join('');
  $('over-stats').innerHTML = [['Sprünge', S.jumps], ['Beste Combo', fmt(S.bestCombo)], ['Perfect Pops', S.pops], ['Perfekte Landungen', S.perfect], S.maxHeight ? ['Höchster Wandsprung', S.maxHeight.toFixed(1).replace('.', ',') + ' m'] : ['Längste Luft', S.maxAir.toFixed(1) + ' s'], ['Stürze', S.crashes]]
    .map(([k, v]) => '<span>' + k + ' <b>' + v + '</b></span>').join('');
  if (race) { race.mine = score; showNetResult(); } else showResult(rank, me);
  renderScores($('over-table'), 5, id);
  updateMenu(); show('over');
  if (place === 1 || record) sfx.play('cheer', 0.7);
  sfx.music(0.6);
  setupRiders();
}
function showResult(rank, me, open = false) {
  const place = rank.indexOf(me) + 1;
  $('over-title').textContent = open ? '⏱ Zwischenstand' : place === 1 ? '🏆 Sieg!' : '🏁 Platz ' + place + ' von ' + rank.length;
  $('over-race').innerHTML = rank.map(rankRow).join('');
  $('btn-menu').textContent = race ? 'Zum Raum' : 'Menü';
  const wait = race && (open || !net.room.host || !net.active);
  $('btn-retry').disabled = !!wait;
  $('btn-retry').textContent = !race ? '↺ NOCHMAL' : !net.active ? 'RAUM GESCHLOSSEN' : open ? 'WARTE AUF DIE ANDEREN …' : net.room.host ? '↺ NOCHMAL FÜR ALLE' : 'GASTGEBER STARTET …';
}
function showNetResult() {
  const me = { isPlayer: true, name: 'Du', color: ME_COLOR, score: race.mine };
  const others = race.others.map((o) => ({ name: o.name, color: o.color, score: o.score, left: o.left, done: o.done, note: o.left ? 'weg' : o.done ? '' : 'fährt noch …' }));
  showResult([me, ...others].sort(byScore), me, race.others.some((o) => !o.left && !o.done));
}
function pause() {
  if (game.state !== 'play') return;
  releaseAll();
  $('pause-net').classList.toggle('hidden', !race); $('btn-restart').classList.toggle('hidden', !!race);
  $('btn-quit').textContent = race ? 'Rennen verlassen' : 'Menü';
  // online läuft das Rennen weiter, nur das Menü liegt darüber
  if (race) game.overlay = true; else { game.state = 'paused'; sfx.ride(null); }
  sfx.music(0.35); show('pause');
}
function resume() {
  if (game.overlay) { game.overlay = false; sfx.music(1); show(null); return; }
  if (game.state === 'paused') { game.state = 'play'; sfx.music(1); show(null); }
}
function toMenu(screen = 'menu') { race = null; game.overlay = false; game.state = 'menu'; sfx.music(0.6); playUI(false); setupRiders(); updateMenu(); show(screen); }

// ---------- Mehrspieler ----------
const params = new URLSearchParams(location.search);
let roomSize = 0;
const net = createNet({
  lobby: (room) => {
    if (!room.host && room.map !== LEVEL.id) return switchTo(room);
    if (room.players.length > roomSize) netMsg('');
    roomSize = room.players.length;
    renderRoom();
    if (game.state === 'over' && race) showNetResult();
  },
  go: (players) => {
    const others = players.filter((p) => p.slot !== net.room.me && p.playing);
    race = { mine: 0, others: others.map((p, i) => ({ slot: p.slot, name: p.name, ...LOOKS[i % LOOKS.length], score: 0, done: false, left: false })) };
    netMsg('');
    startGame();
  },
  state: (slot, d) => {
    const o = race && race.others.find((q) => q.slot === slot);
    if (!o) return;
    if (game.state === 'play') o.remote.push(d, performance.now() / 1000);
    o.score = d[15]; o.done = !!(d[14] & 8);
  },
  left: (slot, name) => {
    const o = race && race.others.find((q) => q.slot === slot);
    if (o) { o.left = true; o.R.left = true; if (game.state === 'play') popup(name + ' ist weg', 'yellow'); }
    else netMsg(name + ' hat den Raum verlassen.');
  },
  closed: (why) => {
    if (race) for (const o of race.others) { if (!o.done) { o.left = true; o.R.left = true; } }
    netMsg(why); renderRoom();
    if (game.state === 'play') popup('VERBINDUNG WEG', 'bad'); else if (game.state === 'over' && race) showNetResult();
  },
});
const netMsg = (t) => { $('net-msg').textContent = t; };
// Der Gastgeber fährt auf einer anderen Strecke: dorthin wechseln und wieder beitreten
function switchTo(room) {
  const { map, code } = room;
  net.leave();
  if (!Object.hasOwn(LEVELS, map)) return netMsg('Eure Spielversionen passen nicht zusammen. Bitte beide die Seite neu laden.');
  netMsg('Strecke ' + LEVELS[map].name + ' wird geladen …');
  setTimeout(() => location.replace(location.pathname + '?map=' + map + '&raum=' + code), 600);
}
function renderRoom() {
  const room = net.room, on = net.active;
  $('net-setup').classList.toggle('hidden', on); $('net-room').classList.toggle('hidden', !on);
  $('btn-net-back').textContent = on ? 'Raum verlassen' : 'Zurück';
  if (!on) return;
  $('room-code').textContent = room.code; $('room-map').textContent = 'Strecke: ' + LEVEL.name;
  const rows = room.players.map((p) => {
    const mark = p.slot === 0 ? 'Gastgeber' : room.racing && p.playing ? 'fährt' : p.ready ? '✓ bereit' : 'wartet';
    return '<div class="br' + (p.ready || p.slot === 0 ? ' ok' : '') + '">' + esc(p.name) + (p.slot === room.me ? ' (du)' : '') + '<b>' + mark + '</b></div>';
  });
  while (rows.length < MAX_PLAYERS) rows.push('<div class="br free">– frei –</div>');
  $('room-players').innerHTML = rows.join('');
  const me = room.players.find((p) => p.slot === room.me), go = $('btn-go');
  go.classList.toggle('alt', !room.host && !!(me && me.ready));
  if (room.racing) { go.disabled = true; go.textContent = 'RENNEN LÄUFT …'; }
  else if (room.host) { go.disabled = room.players.length < 2; go.textContent = go.disabled ? 'WARTE AUF FREUNDE …' : 'RENNEN STARTEN'; }
  else { go.disabled = false; go.textContent = me && me.ready ? '✓ BEREIT' : 'ICH BIN BEREIT'; }
}
async function connect(fn, wait) {
  if ($('btn-host').disabled) return;
  store.name = cleanName($('net-name').value); $('net-name').value = store.name; save();
  for (const id of ['btn-host', 'btn-join']) $(id).disabled = true;
  netMsg(wait);
  try { await fn(); netMsg(''); } catch (e) { netMsg(e.message); }
  for (const id of ['btn-host', 'btn-join']) $(id).disabled = false;
  renderRoom();
}
function joinRoom() {
  const code = cleanCode($('net-code').value);
  $('net-code').value = code;
  if (code.length !== 5) return netMsg('Der Raumcode hat fünf Buchstaben.');
  return connect(() => net.join(code, store.name), 'Verbinde …');
}
async function invite() {
  const url = location.origin + location.pathname + '?map=' + LEVEL.id + '&raum=' + net.room.code;
  const msg = { title: 'Gipfel King', text: 'Fahr mit mir! Raumcode: ' + net.room.code, url };
  try {
    if (navigator.share) await navigator.share(msg); else { await navigator.clipboard.writeText(url); netMsg('Link kopiert, jetzt an deine Freunde schicken.'); }
  } catch (e) { if (e.name !== 'AbortError') netMsg(url); }
}
// Positionen senden; nach dem Ziel den Endstand wiederholen, bis alle fertig sind
function netTick(dt) {
  if (!race) return;
  game.sendT -= dt;
  if (game.sendT > 0) return;
  if (game.state === 'play') { game.sendT = 1 / 15; net.state(packRider(player(), input, performance.now() / 1000)); }
  else if (game.state === 'over') {
    game.sendT = 0.5;
    race.final[0] = Math.round(performance.now()) / 1000; net.state(race.final);
    showNetResult();
  }
}

const click = (id, fn) => $(id).addEventListener('click', () => { sfx.init(); sfx.click(); fn(); });
click('btn-start', startSolo);
click('btn-retry', () => { if (race) net.start(); else startSolo(); });
click('btn-restart', startSolo);
click('btn-net', () => { $('net-name').value = store.name; renderRoom(); show('net'); });
click('btn-host', () => connect(() => net.host(store.name, LEVEL.id), 'Raum wird geöffnet …'));
click('btn-join', joinRoom);
click('btn-share', invite);
click('btn-go', () => {
  if (net.room.host) return net.start();
  goLandscape();                                     // die Berührung für Vollbild und Ton nutzen
  const me = net.room.players.find((p) => p.slot === net.room.me);
  net.ready(!(me && me.ready));
});
const leaveRoom = () => { net.leave(); netMsg(''); renderRoom(); if (params.has('raum')) { params.delete('raum'); history.replaceState(null, '', '?map=' + LEVEL.id); } };
click('btn-net-back', () => { if (net.active) leaveRoom(); else { netMsg(''); show('menu'); } });
$('net-code').addEventListener('input', (e) => { e.target.value = cleanCode(e.target.value); });
$('net-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom(); });
window.addEventListener('pagehide', () => net.leave());
click('btn-resume', resume);
click('btn-quit', () => { if (race) leaveRoom(); toMenu(); });
click('btn-menu', () => { const back = race && net.active; toMenu(back ? 'net' : 'menu'); if (back) renderRoom(); });
click('btn-pause', pause);
click('btn-howto', () => show('howto'));
click('btn-scores', () => { $('scores-map').textContent = LEVEL.name; renderScores($('scores-list'), 10); show('scores'); });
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
  if (need && !race) pause();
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
// In der Luft ist der große Knopf der Salto-Knopf
function tapFlip(x, y) {
  const r = $('btn-jump').getBoundingClientRect();
  if (player().mode === 'air' && Math.hypot(x - r.left - r.width / 2, y - r.top - r.height / 2) < r.width * 0.68) { input.flip = 1; sfx.swish(0.5); }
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
  if ($('controls').classList.contains('switch')) {
    const r = $('btn-turn').getBoundingClientRect();
    if (Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) < r.width * 0.62) { input.turn = true; return; }
  }
  try { zoneR.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  fingers.set(e.pointerId, hit(e.clientX, e.clientY)); applyPad();
  if (fingers.get(e.pointerId) === 'jump') tapFlip(e.clientX, e.clientY);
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
  input.x = 0; input.y = 0; input.jump = false; input.flip = 0; input.turn = false;
  if (player()) { player().held = false; player().charge = 0; }      // Pause darf keinen Sprung auslösen
  if (stickL.id !== null) release(stickL, onLeft);
}
window.addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  sfx.init();
  if (k === 'p' || k === 'escape') { if (game.state === 'play' && !game.overlay) pause(); else resume(); return; }
  if (game.state !== 'play' || game.overlay) return;
  if (k.startsWith('arrow') || k === ' ') e.preventDefault();
  if (e.repeat) return;
  if (k === ' ') { if (player().mode === 'air') { input.flip = 1; sfx.swish(0.5); } setHold(true); return; }
  if (k === 'r') { input.turn = true; return; }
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
window.addEventListener('blur', () => { if (performance.now() - startedAt > 1500) { releaseAll(); if (!race) pause(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) { releaseAll(); if (!race) pause(); } sfx.apply(); });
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
  const me = player();
  // Zeitlupe bei großen Tricks (nur allein, online müssen alle Uhren gleich laufen)
  if (game.state === 'play' && !race) {
    game.slowReady -= dt; game.slowT -= dt;
    if (me.mode === 'air' && game.slowReady <= 0 && me.vy < 2 && me.vy > -3 && me.airT + hud.airLeft > 1.6 && (!me.pipe || me.peak > 5.5) && hud.airLeft > 0.6 && (Math.abs(me.flip) > 2.2 || Math.abs(me.spin) > 7)) { game.slowT = 0.75; game.slowReady = 10; }
  } else game.slowT = 0;
  const slowing = game.slowT > 0 && me.mode === 'air';
  game.slow += ((slowing ? 0.34 : 1) - game.slow) * Math.min(1, dt * 11);
  const sdt = dt * game.slow;
  if (game.state !== 'paused') {
    game.time += sdt;
    if (game.count > 0 && game.state === 'play') {
      const was = Math.ceil(game.count - 0.6);
      game.count -= dt;
      const n = Math.ceil(game.count - 0.6);
      if (n !== was || !hud.last.count) {
        hud.last.count = 1;
        const b = $('banner'); b.textContent = n > 0 ? n : 'LOS!'; b.classList.remove('hidden', 'count'); void b.offsetWidth; b.classList.add('count');
        sfx.notes(n > 0 ? 1 : 4, 0.35);
      }
      if (game.count <= 0) { $('banner').classList.add('hidden'); $('banner').classList.remove('count'); }
    }
    if (game.count <= 0.6) {
      acc += sdt;
      for (let n = 0; acc >= DT && n < 8; n++) { step(); acc -= DT; }
      if (acc >= DT) acc = 0;
    } else acc = 0;
    if (race && game.state === 'play') for (const o of race.others) if (!o.left) o.remote.update(now / 1000, dt);
    netTick(dt);
    game.cheer = Math.max(0, game.cheer - dt * 0.5);
    const cur = player();
    if (game.state !== 'play' && cur.done) setupRiders();   // Demo-Fahrt von vorn
    if (game.state === 'play') {
      updateHud(dt);
      sfx.ride(cur.done && cur.v < 1 ? null : cur);
    } else sfx.ride(null);
  }
  const cine = game.state === 'menu' ? 'menu' : game.state === 'over' || (game.state === 'play' && player().done) ? 'finish' : false;
  const focus = game.state === 'paused' ? 1 : game.state === 'over' ? 0.9 : cine === 'finish' ? 0.45 : cine === 'menu' ? 0.55 : slowing ? 0.7 : 0;
  view.update(riders, game.state === 'paused' ? 0 : sdt, game.time, game.cheer, cine, focus);
}

setupRiders();
resize();
updateMenu();
soundLabel();
requestAnimationFrame(frame);
$('loading').classList.add('done');
setTimeout(() => $('loading').remove(), 700);
// Einladung geöffnet: direkt in den Raum
if (cleanCode(params.get('raum')).length === 5) {
  $('net-name').value = store.name; $('net-code').value = cleanCode(params.get('raum'));
  renderRoom(); show('net'); joinRoom();
}
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});

// Debug / Tests
window.GK = { view, sfx, game, input, step, startGame, store, net, get race() { return race; }, get riders() { return riders; } };
