// =====================================================================
// Spielablauf, Bedienung (Touch, Tastatur, Gamepad), Anzeige, Contest
// =====================================================================
import { newSkater, newInput, step as simStep, botInput, dir8, comboPts, comboMult, findRail, SPECIALS } from './sim.js';
import { createView, LOOKS } from './render.js';
import { createContest, TIERS, JUDGES, HEATS, HEAT_TIME } from './contest.js';
import { createAudio } from './audio.js';

const $ = (id) => document.getElementById(id), clamp = (v, a, b) => (v < a ? a : v > b ? b : v), fmt = (n) => Math.round(n).toLocaleString('de-DE'), de1 = (n) => n.toFixed(1).replace('.', ',');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DT = 1 / 120, WHO = Object.keys(LOOKS), ARROW = { n: '', u: '▲', d: '▼', l: '◀', r: '▶', ul: '◤', ur: '◥', dl: '◣', dr: '◢' };

// ---------- Speicher ----------
const KEY = 'betonking.v1', store = { who: 'Nico', tier: 'am', muted: false, music: true, quality: 'auto', name: 'Du', scores: [], bestCombo: 0, medals: {}, seen: 0 };
try { Object.assign(store, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { /* ohne Speicher spielbar */ }
if (!LOOKS[store.who]) store.who = 'Nico'; if (!TIERS[store.tier]) store.tier = 'am';
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* voll oder gesperrt */ } };
const sfx = createAudio(store), buzz = (p) => { if (navigator.vibrate) navigator.vibrate(p); };

// ---------- Aufbau ----------
await Promise.race([Promise.all([600, 800, 900].map((w) => document.fonts.load('italic ' + w + ' 40px "Barlow Condensed"'))), new Promise((r) => setTimeout(r, 2500))]).catch(() => {});
await new Promise((r) => setTimeout(r, 50));
let view;
try { view = await createView($('game'), store.quality, () => { if (store.quality !== 'low') { store.quality = 'low'; save(); location.reload(); } }); } catch (e) { $('loading').remove(); $('screen-menu').classList.remove('active'); $('nogl').classList.add('active'); throw e; }
// Zustände: menu, count (Ansage vor dem Lauf), play, judge, paused
const game = { state: 'menu', mode: 'contest', time: 0, left: 0, count: 0, cheer: 0, slow: 1, endT: 0, auto: 0, tick: 0, lastCombo: 0 };
const input = newInput(), frameEv = [];
let S = null, contest = null;
const MENU_SPOT = { p: [-6.5, 0, -5.6], f: [0.94, 0, 0.34] };
function spawn(o = {}) { S = newSkater(Object.assign({ rng: 1 + Math.floor(Math.random() * 1e6) }, o)); return S; }
function menuSkater(rebuild) { const l = Math.hypot(MENU_SPOT.f[0], MENU_SPOT.f[2]); spawn({ p: MENU_SPOT.p.slice(), f: MENU_SPOT.f.map((v) => v / l), v: 0, over: true }); if (rebuild || !view.skater || view.skater.look !== store.who) view.setSkater(store.who, S); else { view.skater.reset(S); view.snap(S); } }

// ---------- Anzeige ----------
const last = {}; const set = (k, v, fn) => { if (last[k] !== v) { last[k] = v; fn(v); } };
function popup(text, cls = '') { $('hint').classList.add('hidden'); const d = document.createElement('div'); d.className = 'pop ' + cls; d.textContent = text; $('popups').appendChild(d); setTimeout(() => d.remove(), 1500); while ($('popups').children.length > 4) $('popups').firstChild.remove(); }
function banner(text, ms = 1000) { const b = $('banner'); b.textContent = text; b.classList.remove('hidden', 'count'); void b.offsetWidth; b.classList.add('count'); clearTimeout(banner.t); banner.t = setTimeout(() => b.classList.add('hidden'), ms); }
function hint(html, ms = 6500) { $('hint').innerHTML = html; $('hint').classList.remove('hidden'); clearTimeout(hint.t); hint.t = setTimeout(() => $('hint').classList.add('hidden'), ms); }
const trickLine = (items) => { const l = items.map((i) => i.name); return (l.length > 7 ? '… <s>+</s> ' : '') + l.slice(-7).map(esc).join(' <s>+</s> '); };
function comboBox(cls, items, pts, ms) { const c = $('combo'); c.className = cls; $('tricks').innerHTML = trickLine(items); $('points').innerHTML = pts; game.comboHold = ms; last.combo = null; }
function updateHud(dt) {
  set('score', Math.round(S.score), (v) => { $('score').textContent = fmt(v); });
  const t = Math.max(0, Math.ceil(game.left)); set('timer', game.mode === 'free' ? '∞' : Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'), (v) => { $('timer').textContent = v; }); set('hot', game.mode !== 'free' && t <= 10 && game.state === 'play', (v) => $('timer').classList.toggle('hot', v));
  set('special', Math.round(S.special * 50), (v) => { $('special').firstElementChild.style.transform = 'scaleX(' + v / 50 + ')'; }); set('full', S.special >= 1, (v) => { $('special').classList.toggle('full', v); $('controls').classList.toggle('full', v); if (v && game.state === 'play') { popup('SPECIAL BEREIT!', 'pink'); sfx.notes(4, 0.22); } });
  // laufende Combo unten in der Mitte
  game.comboHold = (game.comboHold || 0) - dt;
  if (S.combo) { game.comboHold = 0; const m = comboMult(S), p = comboPts(S); set('combo', S.combo.items.length + ':' + Math.round(p / 10), () => { $('combo').className = ''; $('tricks').innerHTML = trickLine(S.combo.items); $('points').innerHTML = fmt(p) + ' <em>× ' + m + '</em>'; }); } else if (game.comboHold <= 0) set('combo', '', () => { $('combo').className = 'hidden'; });
  // Balance
  const b = S.grind || S.lip || S.manual, bal = b ? clamp(b.bal, -1, 1) : null; set('balOn', b ? (S.manual ? 2 : 1) : 0, (v) => { $('balance').className = v ? (v === 2 ? 'v' : '') : 'hidden'; }); if (b) $('balance').firstElementChild.style.transform = 'rotate(' + (S.manual ? (S.manual.nose ? 1 : -1) * bal : bal) * 84 + 'deg)';
  const air = S.mode === 'air'; set('air', air, (v) => $('controls').classList.toggle('air', v)); set('charge', Math.round((S.held ? S.charge : 0) * 30), (v) => $('btn-jump').style.setProperty('--c', v / 30));
  // Hinweise am Knopf: Kante in Reichweite, Grab loslassen
  const ahead = S.mode === 'ground' ? S.p.map((v, i) => v + S.f[i] * S.v * 0.34) : S.p, rail = !S.over && (S.mode === 'ground' ? S.n[1] > 0.7 && S.v > 2.5 && findRail(ahead, 1.1, -1.3, 0.3) : air && !S.flip && S.vel[1] < 2 && findRail(S.p, 1.0, -0.4, 1.0)); set('rail', !!rail, (v) => pads.grind.classList.toggle('call', v));
  const left = S._left ?? 9; set('warn', air && S.grabW > 0.5 && left < 0.42 ? 'LOSLASSEN!' : S.mode === 'bail' && S.bail.t > 0.5 && view.skater.hurry <= 1 && !S.over ? 'TIPPEN = SCHNELL AUFSTEHEN' : '', (v) => { $('warn').textContent = v; $('warn').classList.toggle('hidden', !v); });
}

// ---------- Ereignisse aus der Simulation ----------
function handle(e) {
  if (game.state !== 'play') return;
  switch (e.type) {
    case 'push': sfx.vary('push', 2, 0.55, 1, 0.24); break;
    case 'air': if (S.ollied || e.pop) sfx.vary('pop', 3, 0.5 + 0.35 * e.pop); break;
    case 'flip': sfx.vary('swish', 3, 0.7); break;
    case 'upgrade': sfx.vary('swish', 3, 0.5, 1.15); break;
    case 'catch': sfx.vary('catch', 2, 0.55); break;
    case 'grab': sfx.vary('swish', 3, 0.5, 0.85); break;
    case 'grind': sfx.play('lock', e.kind === 'ledge' ? 0.35 : 0.6, 0.94 + Math.random() * 0.12); if (e.slide) sfx.vary('catch', 2, 0.6, 0.8); buzz(15); break;
    case 'manual': sfx.vary('catch', 2, 0.4, 0.8); break;
    case 'turn': sfx.vary('catch', 2, 0.25, 0.9); break;
    case 'drop': sfx.vary('catch', 2, 0.5, 0.9); break;
    case 'bump': sfx.vary('catch', 2, 0.7, 0.7); break;
    case 'land': if (e.impact > 0.8) { const h = clamp(e.impact / 9, 0, 1); sfx.vary('land', 3, 0.3 + h * 0.6, 1.08 - h * 0.18); buzz(10 + h * 25); } if (e.height > 2.6 && e.vert) { popup(de1(e.height) + ' M HOCH', e.height > 4 ? 'pink' : 'cyan'); game.cheer = Math.max(game.cheer, e.height / 5); } break;
    case 'special': banner(e.name.toUpperCase(), 1100); sfx.vary('swish', 3, 0.9, 0.7); sfx.play('cheer', 0.5); game.cheer = 1.2; break;
    case 'combo':
      comboBox('won', e.items, fmt(e.base) + ' <em>× ' + e.mult + '</em> = ' + fmt(e.total), 1.6); store.bestCombo = Math.max(store.bestCombo, e.total); game.cheer = Math.max(game.cheer, clamp(e.total / 5000, 0.15, 1.3));
      sfx.notes(clamp(1 + Math.round(Math.log2(1 + e.total / 400)), 1, 5)); if (e.total > 2500) sfx.play('cheer', clamp(e.total / 12000, 0.25, 0.8));
      if (e.total > 15000) popup('UNGLAUBLICH!', 'pink'); else if (e.total > 6000) popup('WAS FÜR EINE LINE!', 'yellow'); else if (e.total > 2500) popup('STARK!', 'lime'); if (e.total > 10000) view.celebrate(false); break;
    case 'bail': popup(e.why, 'bad'); if (e.lost) comboBox('lost', last.items || [], '−' + fmt(e.lost), 1.8); sfx.vary('body', 2, 0.9); sfx.vary('body', 2, 0.55, 0.85, 0.26); sfx.vary('clack', 3, 0.6, 1, 0.14); if (Math.random() < 0.8) sfx.play('ooh', 0.35, 1, 0.1); buzz([50, 40, 90]); break;
    default:
  }
}
function tick() {
  const n = frameEv.length; if (S.combo) last.items = S.combo.items.slice();
  if (game.auto) botInput(S, input, game.auto);
  simStep(S, input, DT, frameEv); for (let i = n; i < frameEv.length; i++) handle(frameEv[i]);
}

// ---------- Ablauf ----------
const screens = ['menu', 'howto', 'scores', 'pause', 'judge'], show = (name) => screens.forEach((s) => $('screen-' + s).classList.toggle('active', s === name));
function playUI(on) { for (const id of ['hud', 'controls']) $(id).classList.toggle('hidden', !on); if (on) { stickHome(); return; } for (const id of ['warn', 'banner', 'hint', 'combo', 'balance']) $(id).classList.add('hidden'); $('popups').innerHTML = ''; }
function startMode(mode) { game.mode = mode; if (mode === 'contest') contest = createContest(store.tier, store.name || 'Du'); else contest = null; startRun(); }
function goal() { const t = contest.target(); return t && t.score > 0 ? 'Platz ' + t.place + ' ab ca. ' + fmt(t.score) : TIERS[contest.tier].sub; }
function startRun() {
  sfx.init(); goLandscape(); releaseAll(); spawn({ frozen: true }); view.setSkater(store.who, S); for (const k in last) delete last[k];
  const free = game.mode === 'free'; Object.assign(game, { state: 'count', left: HEAT_TIME, count: free ? 0.7 : 2.6, cheer: 0.3, endT: 0, slow: 1, comboHold: 0, tick: 0, said: -1 });
  $('hud-label').textContent = free ? 'TRAINING' : 'LAUF ' + (contest.heat + 1) + ' VON ' + HEATS; $('target').textContent = free ? 'Beste Combo ' + fmt(store.bestCombo) : goal();
  show(null); playUI(true); updateHud(0); sfx.music(free ? 'jam' : 'punk', 0.9); view.world.screen(free ? 'TRAINING' : 'LAUF ' + (contest.heat + 1), store.who.toUpperCase(), TIERS[store.tier].sub);
  if (store.seen < 3) { hint('<b>OLLIE</b> halten und loslassen = springen · in der Luft <b>FLIP</b> oder <b>GRAB</b> + Richtung<br>Nahe an Rails und Kanten: <b>GRIND</b> · vor der Landung: <b>MANUAL</b> für längere Combos', 9000); store.seen++; save(); }
}
function endRun() {
  releaseAll(); playUI(false); game.state = 'judge'; sfx.music('jam', 0.6); const run = { score: Math.round(S.score), bails: S.bails, kinds: Object.keys(S.used).length, best: Math.round(S.bestCombo), tricks: S.tricks, air: S.airBest, grind: S.grindBest };
  const { marks, mean } = contest.judge(run), done = contest.done(), table = contest.table(), place = contest.place(), record = run.score > Math.max(0, ...store.scores.map((s) => s.score));
  if (run.score > 0) { store.scores.push({ score: run.score, who: store.who, tier: contest.tier, combo: run.best, id: Date.now() }); store.scores.sort((a, b) => b.score - a.score); store.scores = store.scores.slice(0, 10); }
  const medal = done && place <= 3 ? ['🥇', '🥈', '🥉'][place - 1] : ''; if (medal) { const old = store.medals[contest.tier]; if (!old || place < old) store.medals[contest.tier] = place; } save();
  $('judge-title').textContent = done ? (place === 1 ? '👑 Du bist Beton King!' : medal + ' Platz ' + place + ' von ' + table.length) : 'Lauf ' + contest.heat + ' · Platz ' + place; $('judge-badge').classList.toggle('hidden', !record); $('judge-badge').textContent = '🏆 NEUER PUNKTEREKORD';
  $('judges').innerHTML = marks.map((m, i) => '<div class="judge" style="animation-delay:' + (0.25 + i * 0.35) + 's"><b>' + de1(m) + '</b><i>' + JUDGES[i] + '</i></div>').join(''); $('judge-mean').textContent = de1(mean);
  $('judge-stats').innerHTML = [['Punkte', fmt(run.score)], ['Beste Combo', fmt(run.best)], ['Tricks', run.tricks], ['Verschiedene', run.kinds], ['Höchster Air', de1(run.air) + ' m'], ['Längster Grind', de1(run.grind) + ' m'], ['Stürze', run.bails]].map(([k, v]) => '<span>' + k + ' <b>' + v + '</b></span>').join('');
  $('judge-table').innerHTML = table.map((r, i) => '<div class="br' + (r.me ? ' me' : '') + '">' + (i + 1) + '. ' + esc(r.me ? 'Du' : r.name) + '<i>' + esc(r.me ? store.who : r.town) + '</i><small>' + r.all.map(de1).join(' · ') + '</small><b>' + de1(r.total) + '</b></div>').join('');
  $('judge-table-title').textContent = done ? 'Endstand · zwei beste Läufe' : 'Zwischenstand · zwei beste Läufe'; $('btn-next').textContent = done ? 'NEUER CONTEST' : 'LAUF ' + (contest.heat + 1) + ' STARTEN'; show('judge');
  for (let i = 0; i < 3; i++) sfx.play('note' + (i + 1), 0.35, 1, 0.3 + i * 0.35); if (mean > 75 || (done && place <= 3)) sfx.play('cheer', 0.8, 1, 1.3); if (done && place <= 3) { view.celebrate(place === 1); game.cheer = 2.5; } view.world.screen(done ? 'PLATZ ' + place : 'WERTUNG', de1(mean), store.who.toUpperCase());
  if (S.mode !== 'bail') { S.over = true; }
}
function pause() { if (game.state !== 'play' && game.state !== 'count') return; game.was = game.state; releaseAll(); game.state = 'paused'; sfx.ride(null, 0); sfx.music(game.mode === 'free' ? 'jam' : 'punk', 0.3); show('pause'); }
function resume() { if (game.state !== 'paused') return; game.state = game.was; sfx.music(game.mode === 'free' ? 'jam' : 'punk', 0.9); show(null); }
function toMenu() { game.state = 'menu'; contest = null; sfx.ride(null, 0); sfx.music('jam', 0.7); playUI(false); menuSkater(); updateMenu(); show('menu'); view.world.screen('BETON KING', 'HAFEN-PLAZA', 'CONTEST HEUTE'); }
function updateMenu() {
  $('skaters').innerHTML = WHO.map((n) => '<button class="who' + (n === store.who ? ' on' : '') + '" data-id="' + n + '" aria-pressed="' + (n === store.who) + '"><span>' + n + '</span></button>').join('');
  $('tiers').innerHTML = Object.entries(TIERS).map(([id, t]) => '<button class="tier' + (id === store.tier ? ' on' : '') + '" data-id="' + id + '" aria-pressed="' + (id === store.tier) + '"><b>' + t.name + '</b><i>' + t.sub + '</i><em>' + (store.medals[id] ? ['🥇', '🥈', '🥉'][store.medals[id] - 1] : '') + '</em></button>').join('');
}
$('skaters').addEventListener('click', (e) => { const b = e.target.closest('.who'); if (!b) return; sfx.init(); sfx.click(); if (b.dataset.id !== store.who) { store.who = b.dataset.id; save(); menuSkater(true); updateMenu(); } });
$('tiers').addEventListener('click', (e) => { const b = e.target.closest('.tier'); if (!b) return; sfx.init(); sfx.click(); store.tier = b.dataset.id; save(); updateMenu(); });
const click = (id, fn) => $(id).addEventListener('click', () => { sfx.init(); sfx.click(); fn(); });
click('btn-contest', () => startMode('contest')); click('btn-free', () => startMode('free')); click('btn-next', () => { if (contest && !contest.done()) startRun(); else startMode('contest'); }); click('btn-judge-menu', toMenu);
click('btn-restart', () => startRun()); click('btn-resume', resume); click('btn-quit', toMenu); click('btn-pause', pause); click('btn-howto', () => show('howto'));
click('btn-scores', () => { $('scores-list').innerHTML = (store.scores.length ? '<table>' + store.scores.map((s, i) => '<tr><td>' + (i + 1) + '.</td><td>' + esc(s.who) + ' · ' + esc((TIERS[s.tier] || TIERS.am).name) + '</td><td class="sc">' + fmt(s.score) + '</td></tr>').join('') + '</table>' : '<div class="empty">Noch keine Läufe. Ab aufs Board!</div>') + '<p class="center">Beste Combo: <b>' + fmt(store.bestCombo) + '</b></p>'; show('scores'); });
const labels = () => { $('btn-sound').textContent = 'Effekte: ' + (store.muted ? 'Aus' : 'An'); for (const id of ['btn-music', 'btn-music2']) $(id).textContent = 'Musik: ' + (store.music ? 'An' : 'Aus'); $('btn-quality').textContent = 'Grafik: ' + QN[store.quality]; }, QN = { auto: 'Auto', high: 'Hoch', medium: 'Mittel', low: 'Niedrig' };
const toggleMusic = () => { store.music = !store.music; save(); sfx.apply(); labels(); }; click('btn-music', toggleMusic); click('btn-music2', toggleMusic); click('btn-sound', () => { store.muted = !store.muted; save(); sfx.apply(); labels(); });
click('btn-quality', () => { const o = Object.keys(QN); store.quality = o[(o.indexOf(store.quality) + 1) % o.length]; save(); location.reload(); });
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => show(b.dataset.goto)));

// ---------- Querformat ----------
const touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0, root = document.documentElement, canLock = !!(root.requestFullscreen && screen.orientation && screen.orientation.lock);
let portraitOk = false, startedAt = 0;
async function goLandscape() { startedAt = performance.now(); if (!touch || !canLock || portraitOk) return; try { if (!document.fullscreenElement) await root.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation.lock('landscape'); } catch (e) { /* z. B. iPhone: dort hilft nur selbst drehen */ } }
function checkRotate() { const need = touch && !portraitOk && window.innerHeight > window.innerWidth * 1.05; $('rotate').classList.toggle('hidden', !need); if (need) pause(); }
$('btn-rotate').classList.toggle('hidden', !canLock); click('btn-rotate', goLandscape); click('btn-portrait', () => { portraitOk = true; checkRotate(); });

// ---------- Aktionen ----------
const pads = Object.fromEntries([...document.querySelectorAll('.pad')].map((b) => [b.dataset.g, b])), playing = () => game.state === 'play';
function hurry() { if (S && S.mode === 'bail') view.skater.hurry = 2.2; }
function act(g, dir) { if (!playing()) return; hurry(); if (g === 'manual') input.manual = true; else if (g === 'special') input.special = true; else input[g] = dir; pads[g].dataset.d = ARROW[dir] || ''; }
function hold(g, on) { if (g === 'jump') { if (on) hurry(); input.jump = on; } else if (g === 'grab') input.grabHeld = on; else if (g === 'grind') input.grindHeld = on; pads[g].classList.toggle('on', on); if (!on) delete pads[g].dataset.d; }

// ---------- Stick links ----------
const stick = { el: $('stick-l'), zone: $('zone-l'), id: null, x: 0, y: 0, cx: 0, cy: 0 };
function place(cx, cy) { const r = stick.el.offsetWidth / 2; stick.cx = cx; stick.cy = cy; stick.el.style.left = cx - r + 'px'; stick.el.style.top = cy - r + 'px'; }
function stickHome() { const r = (stick.el.offsetWidth || 120) / 2, safe = parseFloat(getComputedStyle($('controls')).paddingLeft) || 0; place(safe + r + 34, window.innerHeight - r - 30); }
const dz = (v, d = 0.16) => (Math.abs(v) < d ? 0 : Math.sign(v) * (Math.abs(v) - d) / (1 - d));
function setStick(x, y) { stick.x = x; stick.y = y; }                         // y nach oben positiv
function moveStick(e) { const r = stick.el.offsetWidth / 2; let dx = e.clientX - stick.cx, dy = e.clientY - stick.cy; const m = Math.hypot(dx, dy); if (m > r) { dx *= r / m; dy *= r / m; } stick.el.querySelector('.knob').style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; setStick(dx / r, -dy / r); }
function dropStick() { const id = stick.id; stick.id = null; if (id !== null) { try { stick.zone.releasePointerCapture(id); } catch (e) { /* schon frei */ } } stick.el.querySelector('.knob').style.transform = ''; stick.el.classList.remove('active'); stickHome(); setStick(0, 0); }
stick.zone.addEventListener('pointerdown', (e) => { if (stick.id !== null || !playing()) return; e.preventDefault(); sfx.init(); stick.id = e.pointerId; try { stick.zone.setPointerCapture(e.pointerId); } catch (err) { /* egal */ } const r = stick.el.offsetWidth / 2; place(clamp(e.clientX, r + 6, window.innerWidth - r - 6), clamp(e.clientY, r + 60, window.innerHeight - r - 6)); stick.el.classList.add('active'); moveStick(e); });
stick.zone.addEventListener('pointermove', (e) => { if (e.pointerId === stick.id) { e.preventDefault(); moveStick(e); } });
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) stick.zone.addEventListener(t, (e) => { if (e.pointerId === stick.id) dropStick(); });

// ---------- Knöpfe rechts: antippen, Richtung mit dem Stick oder durch Wegziehen ----------
// Am Boden zählt die freie Fläche als OLLIE. Vom OLLIE-Knopf darf der Daumen direkt auf einen Trick rutschen.
const zoneR = $('zone-r'), fingers = new Map();
function hit(x, y) { let best = null, bd = 1.25; for (const g in pads) { if (g === 'special' && S.special < 1) continue; const r = pads[g].getBoundingClientRect(); if (!r.width) continue; const d = Math.hypot(x - r.left - r.width / 2, y - r.top - r.height / 2) / (r.width / 2); if (d < bd) { bd = d; best = g; } } return best; }
function press(f, g, x, y) {
  f.g = g; f.x = x; f.y = y; f.sent = false; hold(g, true); if (g === 'jump') return; const d = dir8(stick.x, stick.y);
  if (g === 'manual' || g === 'special' || d !== 'n') { f.sent = true; act(g, d); } else f.wait = setTimeout(() => { if (!f.sent) { f.sent = true; act(g, 'n'); } }, 95);
}
function lift(f) { clearTimeout(f.wait); if (f.g && f.g !== 'jump' && !f.sent) act(f.g, 'n'); if (f.g) hold(f.g, false); f.g = null; }
zoneR.addEventListener('pointerdown', (e) => { if (!playing()) return; e.preventDefault(); sfx.init(); try { zoneR.setPointerCapture(e.pointerId); } catch (err) { /* egal */ } const f = {}; fingers.set(e.pointerId, f); press(f, hit(e.clientX, e.clientY) || 'jump', e.clientX, e.clientY); });
zoneR.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId); if (!f || !f.g) return; e.preventDefault(); const dx = e.clientX - f.x, dy = e.clientY - f.y;
  if (f.g === 'jump') { const g = hit(e.clientX, e.clientY); if (g && g !== 'jump' && Math.hypot(dx, dy) > 20) { hold('jump', false); press(f, g, e.clientX, e.clientY); } return; }
  if (!f.sent && Math.hypot(dx, dy) > 15) { clearTimeout(f.wait); f.sent = true; act(f.g, dir8(dx / 20, -dy / 20)); }
});
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) zoneR.addEventListener(t, (e) => { const f = fingers.get(e.pointerId); if (f) { fingers.delete(e.pointerId); lift(f); } });

// ---------- Tastatur und Gamepad ----------
const keys = new Set(), KEYS = { ' ': 'jump', j: 'flip', l: 'grab', i: 'grind', k: 'manual', u: 'special' }, pad = { b: [], x: 0, y: 0 };
const on = (...k) => k.some((e) => keys.has(e)) ? 1 : 0;
function axes() { const kx = on('arrowright', 'd') - on('arrowleft', 'a'), ky = on('arrowup', 'w') - on('arrowdown', 's'); return stick.id !== null ? [stick.x, stick.y] : kx || ky ? [kx, ky] : [pad.x, pad.y]; }
function trigger(g) { if (g === 'jump') return hold('jump', true); const [x, y] = axes(); hold(g, true); act(g, dir8(x, y)); }
window.addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT') return; const k = e.key.toLowerCase();
  if (k === 'p' || k === 'escape') { if (game.state === 'paused') resume(); else pause(); return; } if (game.state !== 'play') return; if (k.startsWith('arrow') || k === ' ') e.preventDefault(); if (e.repeat) return; sfx.init(); if (KEYS[k]) trigger(KEYS[k]); else keys.add(k);
});
window.addEventListener('keyup', (e) => { const k = e.key.toLowerCase(); if (KEYS[k]) hold(KEYS[k], false); else keys.delete(k); });
const GP = { 0: 'jump', 2: 'flip', 1: 'grab', 3: 'grind', 5: 'manual', 4: 'manual', 7: 'special', 6: 'special' };
function pollPad() {
  const p = navigator.getGamepads && [...navigator.getGamepads()].find((g) => g && g.connected); if (!p) return; const b = (i) => !!(p.buttons[i] && p.buttons[i].pressed);
  pad.x = clamp(dz(p.axes[0] || 0, 0.2) + b(15) - b(14), -1, 1); pad.y = clamp(-dz(p.axes[1] || 0, 0.2) + b(12) - b(13), -1, 1);
  for (const i in GP) { const now = b(i); if (now !== !!pad.b[i]) { pad.b[i] = now; if (playing()) { if (now) trigger(GP[i]); else hold(GP[i], false); } } }
  if (b(9) !== !!pad.b[9]) { pad.b[9] = b(9); if (b(9)) { if (game.state === 'paused') resume(); else pause(); } } if (b(0) && !pad.ok && document.activeElement === document.body) { const s = game.state; if (s === 'menu' && $('screen-menu').classList.contains('active')) startMode('contest'); else if (s === 'judge') $('btn-next').click(); } pad.ok = b(0);
}
function releaseAll() { keys.clear(); for (const f of fingers.values()) { clearTimeout(f.wait); f.g = null; } fingers.clear(); for (const g in pads) hold(g, false); Object.assign(input, newInput()); if (S) { S.held = false; S.charge = 0; } if (stick.id !== null) dropStick(); else setStick(0, 0); }
window.addEventListener('blur', () => { if (performance.now() - startedAt > 1500) pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); sfx.apply(); }); document.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- Schleife ----------
function resize() { view.resize(window.innerWidth, window.innerHeight); if (stick.id === null) stickHome(); checkRotate(); }
window.addEventListener('resize', resize); window.addEventListener('orientationchange', () => setTimeout(resize, 150));
let before = performance.now(), acc = 0;
function frame(now) { requestAnimationFrame(frame); const dt = clamp((now - before) / 1000, 0, 0.05); before = now; if (!game.hold) advance(dt); }
function advance(dt) {
  pollPad(); const st = game.state; frameEv.length = 0;
  const [x, y] = axes(); input.x = dz(x); input.y = dz(y);
  const slowing = st === 'play' && S.slowT > 0 && S.mode === 'air'; game.slow += ((slowing ? 0.42 : 1) - game.slow) * Math.min(1, dt * 11); const sdt = st === 'paused' ? 0 : dt * game.slow;
  if (st === 'count') { game.count -= dt; if (game.mode !== 'free') { const n = Math.ceil(game.count / 0.85); if (n !== game.said && n > 0) { game.said = n; banner(n === 4 ? '' : n, 800); sfx.notes(1, 0.35); } } if (game.count <= 0) { game.state = 'play'; S.frozen = false; banner('LOS!', 700); sfx.notes(4, 0.35); } }
  if (st !== 'paused') {
    game.time += sdt; acc += sdt; for (let n = 0; acc >= DT && n < 8; n++) { tick(); acc -= DT; } if (acc >= DT) acc = 0;
    game.cheer = Math.max(0, game.cheer - dt * 0.45);
  }
  if (st === 'play') {
    if (game.mode === 'contest') {
      const was = Math.ceil(game.left); game.left -= sdt; const n = Math.ceil(game.left); if (n !== was && n <= 5 && n > 0) sfx.play('tick', 0.8);
      if (game.left <= 0) { if (!game.horn) { game.horn = true; sfx.play('horn', 0.55); if (S.combo) popup('LETZTE COMBO!', 'yellow'); } if (!S.combo && (S.mode === 'ground' || S.mode === 'bail')) S.over = true; if (S.over) { game.endT += dt; if (game.endT > 1.7) { game.horn = false; endRun(); } else if (game.endT - dt <= 0) banner('ZEIT!', 1500); } }
    }
    if (game.state === 'play') updateHud(dt);
  }
  sfx.ride(game.state === 'play' && S.mode !== 'bail' ? S : null, sdt);
  view.update(S, sdt, game.time, { ev: frameEv, cheer: game.cheer, real: st === 'paused' ? 0 : dt, cine: st === 'menu' ? 'menu' : game.state === 'judge' ? 'end' : false, focus: st === 'paused' ? 1 : game.state === 'judge' ? 0.8 : st === 'menu' ? 0.45 : 0 });
  if (view.skater.hitNow) { if (game.state === 'play' && game.time - (game.hitT || 0) > 0.12) { sfx.vary('body', 2, clamp(view.skater.hitNow / 12, 0.1, 0.6), 1.1); game.hitT = game.time; } view.skater.hitNow = 0; }
}
menuSkater(true); resize(); updateMenu(); labels(); view.world.screen('BETON KING', 'HAFEN-PLAZA', 'CONTEST HEUTE');
requestAnimationFrame((t) => { before = t; frame(t); }); $('loading').classList.add('done'); setTimeout(() => $('loading').remove(), 700);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

// Prüfzugang für Tests
window.BK = { view, sfx, game, input, store, startMode, endRun, advance, toMenu, get S() { return S; }, get contest() { return contest; } };
