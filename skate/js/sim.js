// =====================================================================
// Skate-Physik, Tricks und Punkte. Ohne Grafik, fester Takt von 120 Hz.
// =====================================================================
import { ray, floorAt, rails, railAt, V3, STAIRS, spots } from './park.js';
const { sub, cross, dot, norm } = V3;
const { PI, abs, min, max, sin, cos, sign, hypot, round, floor } = Math;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const len = (a) => hypot(a[0], a[1], a[2]);
const UP = [0, 1, 0];
// Drehung um eine Achse (Rodrigues)
export const spinAbout = (v, k, a) => { const c = cos(a), s = sin(a), d = dot(k, v) * (1 - c), x = cross(k, v); return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d]; };
const flat = (v, n) => norm(add(v, n, -dot(v, n)));

export const G = 11.5, CRUISE = 9.0, FAST = 11.4, VMAX = 17;
export const PUSH = { on: 0.20, off: 0.44, again: 0.60, re: 0.08, len: 0.90 };                 // Zeiten in der Schubbewegung (s)
const SPIN = 7.4;

// ---------------------------------------------------------------------
// Tricks. roll/yaw/pitch = Umdrehungen des Boards, up = was ein weiterer Tipp daraus macht
// Richtungen: n(eutral) u d l r ul ur dl dr
// ---------------------------------------------------------------------
export const FLIPS = {
  kickflip: { name: 'Kickflip', pts: 100, roll: 1, dur: 0.50, up: 'double' },
  double: { name: 'Double Kickflip', pts: 500, roll: 2, dur: 0.74, up: 'triple' },
  triple: { name: 'Triple Kickflip', pts: 1000, roll: 3, dur: 0.98 },
  heelflip: { name: 'Heelflip', pts: 100, roll: -1, dur: 0.50, up: 'dheel' },
  dheel: { name: 'Double Heelflip', pts: 500, roll: -2, dur: 0.74 },
  impossible: { name: 'Impossible', pts: 100, pitch: 1, dur: 0.56, up: 'dimp' },
  dimp: { name: 'Double Impossible', pts: 550, pitch: 2, dur: 0.82 },
  shove: { name: 'Pop Shove-It', pts: 100, yaw: 0.5, dur: 0.44, up: 'shove3' },
  shove3: { name: '360 Shove-It', pts: 350, yaw: 1, dur: 0.60, up: 'shove5' },
  shove5: { name: '540 Shove-It', pts: 750, yaw: 1.5, dur: 0.80 },
  hardflip: { name: 'Hardflip', pts: 300, roll: 1, yaw: -0.5, tip: 0.9, dur: 0.56, up: 'hard3' },
  hard3: { name: '360 Hardflip', pts: 700, roll: 1, yaw: -1, tip: 0.7, dur: 0.74 },
  inward: { name: 'Inward Heelflip', pts: 350, roll: -1, yaw: 0.5, dur: 0.56, up: 'inward3' },
  inward3: { name: '360 Inward Heelflip', pts: 750, roll: -1, yaw: 1, dur: 0.74 },
  varial: { name: 'Varial Kickflip', pts: 300, roll: 1, yaw: 0.5, dur: 0.54, up: 'tre' },
  tre: { name: '360 Flip', pts: 600, roll: 1, yaw: 1, dur: 0.70, up: 'tre5' },
  tre5: { name: '540 Flip', pts: 1100, roll: 1, yaw: 1.5, dur: 0.94 },
  varheel: { name: 'Varial Heelflip', pts: 300, roll: -1, yaw: -0.5, dur: 0.54, up: 'laser' },
  laser: { name: 'Laser Flip', pts: 650, roll: -1, yaw: -1, dur: 0.72 },
};
export const FLIP_DIR = { n: 'kickflip', l: 'kickflip', r: 'heelflip', u: 'impossible', d: 'shove', ul: 'hardflip', ur: 'inward', dl: 'varial', dr: 'varheel' };
export const GRABS = {
  indy: { name: 'Indy', pts: 200 }, melon: { name: 'Melon', pts: 200 }, nose: { name: 'Nosegrab', pts: 250 }, tail: { name: 'Tailgrab', pts: 250 }, method: { name: 'Method', pts: 350 },
  stale: { name: 'Stalefish', pts: 350 }, japan: { name: 'Japan Air', pts: 400 }, mute: { name: 'Mute', pts: 300 }, airwalk: { name: 'Airwalk', pts: 500 },
};
export const GRAB_DIR = { n: 'indy', r: 'indy', l: 'melon', u: 'nose', d: 'tail', ul: 'japan', ur: 'airwalk', dl: 'method', dr: 'stale' };
// yaw = Winkel des Boards zur Kante (Grad), pitch = Spitze hoch, off = Versatz längs des Boards
export const GRINDS = {
  fifty: { name: '50-50', pts: 100 }, nosegrind: { name: 'Nosegrind', pts: 150, pitch: -19, off: 0.20 }, five: { name: '5-0', pts: 150, pitch: 19, off: -0.20 },
  crook: { name: 'Crooked Grind', pts: 250, yaw: 24, pitch: -15, off: 0.20, roll: 8 }, over: { name: 'Overcrook', pts: 250, yaw: -24, pitch: -15, off: 0.20, roll: -8 }, smith: { name: 'Smith Grind', pts: 250, yaw: -20, pitch: 12, off: -0.20, roll: 10 }, feeble: { name: 'Feeble', pts: 250, yaw: 20, pitch: 12, off: -0.20, roll: -10 },
  board: { name: 'Boardslide', pts: 200, yaw: 88, slide: 1 }, nslide: { name: 'Noseslide', pts: 200, yaw: 84, off: 0.31, slide: 1 }, tslide: { name: 'Tailslide', pts: 250, yaw: -84, off: -0.31, slide: 1 },
};
export const GRIND_DIR = { n: 'fifty', u: 'nosegrind', d: 'five', l: 'nslide', r: 'tslide', ul: 'crook', ur: 'over', dl: 'smith', dr: 'feeble' };
export const LIPS = { axle: { name: 'Axle Stall', pts: 250 }, nose: { name: 'Nose Stall', pts: 350 }, tail: { name: 'Tail Stall', pts: 350 }, invert: { name: 'Invert', pts: 700 } };
export const SPECIALS = { nine: { name: 'The 900', pts: 4000 }, mctwist: { name: 'McTwist', pts: 2500 }, backflip: { name: 'Kickflip Backflip', pts: 3000 }, christ: { name: 'Christ Air', pts: 2000 } };

// Stick oder Wischrichtung -> eine von acht Richtungen
export function dir8(x, y) {
  if (hypot(x, y) < 0.42) return 'n';
  return ['r', 'ur', 'u', 'ul', 'l', 'dl', 'd', 'dr'][(round(Math.atan2(y, x) / (PI / 4)) + 8) % 8];
}

export const newInput = () => ({ x: 0, y: 0, jump: false, flip: null, grab: null, grind: null, manual: false, special: false });   // flip/grab/grind: Richtung bei Druck
export function newSkater(o = {}) {
  return Object.assign({
    mode: 'ground', p: spots.start.slice(), n: [0, 1, 0], f: [1, 0, 0], up: [0, 1, 0], v: 0, vel: [0, 0, 0], stance: 0, yaw: 0, spinW: 0, lean: 0, held: false, charge: 0,
    flip: null, grab: null, grabW: 0, grind: null, lip: null, manual: null, vert: null, airT: 0, airMax: 0, y0: 0, groundT: 9, pushT: 9, pushN: 0, brake: 0, fakieT: 0, turn180: 0, trickT: 9, bail: null, wait: 0, flipRot: 0, back: null,
    wantGrind: 0, grindDir: 'n', wantManual: 0, combo: null, score: 0, special: 0, used: {}, bestCombo: 0, tricks: 0, bails: 0, airBest: 0, grindBest: 0, land: 9, impact: 0, rng: 1, frozen: false, over: false, slowT: 0, roll: 0,
  }, o);
}
const rnd = (S) => { S.rng = (S.rng * 16807 + 11) % 2147483647; return S.rng / 2147483647; };

// ---------- Combo ----------
function comboAdd(S, name, pts, kind, ev) {
  const n = S.used[name] = (S.used[name] || 0) + 1, decay = [1, 0.8, 0.65, 0.5, 0.4][min(4, n - 1)];
  if (!S.combo) S.combo = { items: [], t: 0 };
  const it = { name, pts: round(pts * decay), kind };
  S.combo.items.push(it); S.tricks++; S.trickT = 0;
  ev.push({ type: 'trick', S, name, kind, pts: it.pts });
  return it;
}
export const comboPts = (S) => (S.combo ? S.combo.items.reduce((a, i) => a + i.pts, 0) : 0);
export const comboMult = (S) => (S.combo ? S.combo.items.filter((i) => i.kind !== 'bonus').length || 1 : 1);
function bank(S, ev) {
  if (!S.combo) return;
  const base = comboPts(S), mult = comboMult(S), total = base * mult;
  S.score += total; S.bestCombo = max(S.bestCombo, total); S.special = clamp(S.special + total / 9000 + 0.04, 0, 1);
  ev.push({ type: 'combo', S, base, mult, total, items: S.combo.items });
  S.combo = null;
}
function bail(S, why, ev, hit = null) {
  if (S.mode === 'bail') return;
  const vel = S.mode === 'air' ? S.vel.slice() : S.mode === 'grind' ? mul(railAt(S.grind.rail, S.grind.s).d, S.grind.v * S.grind.dir) : mul(S.f, S.v);
  ev.push({ type: 'bail', S, why, vel, hit, lost: comboPts(S) * comboMult(S) });
  Object.assign(S, { mode: 'bail', bail: { t: 0, vel, why }, combo: null, flip: null, grab: null, grabW: 0, grind: null, lip: null, manual: null, vert: null, back: null, held: false, charge: 0, wantGrind: 0, wantManual: 0, special: S.special * 0.4, bails: S.bails + 1 });
  S.lastSafe = S.safe;
}
// Nach dem Sturz wieder auf dem Board stehen (ruft die Grafik auf, wenn das Aufstehen fertig ist)
export function recover(S, p, yaw) {
  const h = floorAt(p[0], p[1], p[2], 1.2);
  let q = h && h.n[1] > 0.9 && inside(p[0], p[2]) ? h.p : (S.lastSafe || spots.start);
  const f = norm([cos(yaw), 0, -sin(yaw)]);
  Object.assign(S, { mode: 'ground', p: q.slice(), n: [0, 1, 0], up: [0, 1, 0], f, v: 0.8, vel: [0, 0, 0], stance: 0, yaw: 0, spinW: 0, groundT: 0, pushT: 9, pushN: 0, bail: null, land: 9, airT: 0, turn180: 0, fakieT: 0 });
}
export const inside = (x, z) => !!ray([x, 14, z], [0, -1, 0], 30, { ground: true });

// ---------- Bodenkontakt ----------
function takeoff(S, vel, ev, o = {}) {
  S.mode = 'air'; S.vel = vel; S.airT = 0; S.airMax = 0; S.y0 = S.p[1]; S.yaw = 0; S.spinW = 0; S.h0 = S.f.slice(); S.up = S.n.slice(); S.grabW = 0; S.grab = null; S.manual = null; S.vert = null; S.used180 = 0; S.userSpin = false; S.flipRot = 0; S.back = null; S.brake = 0;
  if (o.vert) {
    const nh = norm([S.n[0], 0, S.n[2]]), side = dot(cross(nh, UP), vel);                 // seitliche Fahrt bestimmt die Drehrichtung
    S.vert = { nh, y: S.p[1], T: 2 * max(0.1, vel[1]) / G, sgn: side >= 0 ? 1 : -1 };
    S.vel = add(vel, nh, 0.28 - dot(vel, nh));
  }
  ev.push({ type: 'air', S, vert: !!o.vert, pop: o.pop || 0 });
}
function jump(S, ev, k) {
  const pow = 4.1 + 2.1 * k, steep = S.n[1] < 0.5;
  let d = norm(add(mul(S.n, 0.55), UP, 0.75));
  let vel = mul(S.f, S.v);
  if (steep) { vel = add(vel, UP, pow * 0.62); } else { vel = add(vel, d, pow); if (S.n[1] > 0.9) vel[1] = max(vel[1], pow * 0.98); }
  const vert = steep && vel[1] > 2;
  S.held = false; S.charge = 0;
  const wasManual = S.manual;
  if (vert && S.wantOut) { takeoff(S, add(vel, norm([S.n[0], 0, S.n[2]]), -2.6), ev, { pop: k }); } else takeoff(S, vel, ev, { vert, pop: k });
  S.ollied = true;
  if (!S.combo && !wasManual) S.airFresh = true;
}
const steer = (S, a) => { S.f = flat(spinAbout(S.f, S.n, -a), S.n); };

function stepGround(S, I, dt, ev) {
  S.groundT += dt; S.pushT += dt; S.land += dt;
  const flatness = S.n[1], steep = flatness < 0.72;
  // ----- Lenken -----
  const rate = (3.0 - 0.10 * min(S.v, 10)) * (S.manual ? 0.5 : 1) * (S.held ? 0.8 : 1);
  S.lean += (I.x - S.lean) * (1 - Math.exp(-dt * 10));
  steer(S, I.x * abs(I.x) ** 0.35 * rate * dt);
  // ----- Tempo -----
  const slope = -G * S.f[1];                                   // Hangabtrieb in Fahrtrichtung
  S.v += slope * (S.f[1] > 0 ? (steep ? 0.58 : 0.85) : 1.0) * dt;          // in der Rampe wird mitgepumpt
  S.v -= (S.v > CRUISE || I.y < -0.3 ? 0.18 + 0.0045 * S.v * S.v : 0.05 + 0.0010 * S.v * S.v) * dt;      // gute Rollen: Reisetempo hält lange
  const want = S.over ? 0 : I.y > 0.5 ? FAST : CRUISE;
  S.brake += ((I.y < -0.62 && !S.manual && flatness > 0.9 && S.v > 0.4 ? 1 : 0) - S.brake) * (1 - Math.exp(-dt * 10));
  if (S.brake > 0.1) S.v = max(0, S.v - 11 * S.brake * dt);
  // Anschubsen: erst wenn das Tempo deutlich gefallen ist, dann ein bis drei Schübe am Stück, danach wird gerollt
  if (S.pushN) {
    const t = S.pushT; if (t > PUSH.on && t < PUSH.off && flatness > 0.86) S.v += S.pushA / (PUSH.off - PUSH.on) * dt;
    if (t >= PUSH.again && S.pushN < 3 && S.v < want - 1.4 && flatness > 0.88 && S.brake < 0.1) { S.pushN++; S.pushT = PUSH.re; S.pushA = clamp(want - S.v, 1.2, 3.2); ev.push({ type: 'push', S }); }
    else if (t >= PUSH.len) S.pushN = 0;
  } else if (S.v < (I.y > 0.5 ? FAST - 2.2 : CRUISE * 0.58) && flatness > 0.9 && S.brake < 0.1 && !S.manual && !S.held && !S.turn180 && !S.combo && S.groundT > (S.v < 2.5 ? 0.3 : 0.8) && S.pushT > (S.v < 2.5 ? 0 : 2.4) && I.y > -0.5 && !S.over) { S.pushN = 1; S.pushT = 0; S.pushA = clamp(want - S.v, 1.0, 3.2); ev.push({ type: 'push', S }); }
  if (S.over && S.v > 0) S.v = max(0, S.v - 2.5 * dt);
  // Umkehren, wenn der Schwung am Hang aufgebraucht ist
  if (S.v < 0.15 && slope < -0.6) { S.f = mul(S.f, -1); S.stance ^= 1; S.v = 0.2; if (S.manual) S.manual = null; }
  S.v = clamp(S.v, 0, VMAX);
  // An der Wand zieht die Falllinie die Rollen nach unten, wenn man langsam wird
  if (flatness < 0.9 && S.v < 5) { const down = flat([0, -1, 0], S.n), s = dot(cross(S.f, down), S.n), c = dot(S.f, down); if (c > -0.985) S.f = flat(spinAbout(S.f, S.n, clamp(s, -1, 1) * (1.6 - S.v * 0.3) * dt), S.n); }
  // ----- Rückwärts unterwegs: nach kurzer Zeit von allein zurückdrehen (Kickturn) -----
  if (S.turn180) { S.turn180 -= dt / 0.42; if (S.turn180 <= 0) S.turn180 = 0; }
  else if (S.stance && !steep && !S.manual && !S.combo) { S.fakieT += dt; if (S.fakieT > 0.55 && flatness > 0.93) { S.stance = 0; S.turn180 = 1; S.fakieT = 0; ev.push({ type: 'turn', S }); } } else S.fakieT = 0;
  // ----- Manual -----
  if (S.manual) balance(S, S.manual, S.manual.nose ? -I.y : I.y, dt, 0.8, () => { S.manual = null; ev.push({ type: 'drop', S }); });
  if (S.manual) { S.manual.t += dt; S.manual.item.pts += 62 * dt; if (S.v < 1.2) S.manual = null; }
  if (S.wantManual > 0 && S.groundT > 0.02 && flatness > 0.9 && !S.manual && S.v > 1.5) { const nose = I.y > 0.4; S.manual = { nose, bal: (rnd(S) - 0.5) * 0.1, balV: 0, t: 0, item: null }; S.manual.item = comboAdd(S, nose ? 'Nose Manual' : 'Manual', 100, 'manual', ev); S.wantManual = 0; S.pushN = 0; ev.push({ type: 'manual', S }); }
  if (S.combo && !S.manual) { S.wait += dt; if (S.wait > 0.22) bank(S, ev); } else S.wait = 0;
  // ----- Sprung -----
  S.wantOut = I.y > 0.55;
  if (I.jump && !S.over) { S.held = true; S.charge = min(1, S.charge + dt / 0.45); S.pushN = 0; }
  else if (S.held) { jump(S, ev, S.charge); return; }
  // ----- Bewegen -----
  const d = S.v * dt; if (S.n[1] > 0.95 && S.v > 2) S.safeT = (S.safeT || 0) + dt;
  if (S.safeT > 0.5 && inside(S.p[0], S.p[2])) { S.safeT = 0; S.safe = S.p.slice(); }
  // Hindernisse: Strahl auf Kniehöhe und knapp über dem Boden
  for (const h of [0.10, 0.45]) {
    const w = ray(add(S.p, S.n, h), S.f, 0.34 + d);
    if (w && dot(w.n, S.n) < 0.34 && abs(w.n[1]) < 0.5) {
      const head = -dot(S.f, w.n);
      if (head > 0.86 && S.v > 7.5 && !steep) { S.p = add(S.p, w.n, 0.1); return bail(S, h < 0.3 ? 'HÄNGEN GEBLIEBEN' : 'GEGEN DIE WAND', ev, w.n); }
      if (head > 0.8) { S.f = flat(add(mul(S.f, -1), w.n, 0.4), S.n); S.stance ^= 1; S.v *= 0.35; S.pushN = 0; ev.push({ type: 'bump', S }); } else if (head > 0) { let t = add(S.f, w.n, head); if (len(t) < 0.2) t = spinAbout(S.f, S.n, 1.2); S.f = flat(add(norm(t), w.n, 0.12), S.n); S.v *= 1 - 0.55 * head; }
      break;
    }
  }
  const q = add(S.p, S.f, S.v * dt), hit = ray(add(q, S.n, 0.5), mul(S.n, -1), 0.5 + 0.06 + d * 0.8, { ground: true });
  if (!hit) {
    if (!inside(q[0], q[2]) && S.n[1] > 0.5) { S.f = mul(S.f, -1); S.stance ^= 1; S.v *= 0.3; return; }
    if (steep) { S.p = q; if (S.v * S.f[1] > 1.2) { takeoff(S, S.wantOut ? add(mul(S.f, S.v), norm([S.n[0], 0, S.n[2]]), -2.4) : mul(S.f, S.v), ev, { vert: !S.wantOut }); S.ollied = false; return; } const top = floorAt(q[0] - S.n[0] * 0.25, q[1], q[2] - S.n[2] * 0.25, 0.6); if (top) { S.p = top.p; S.n = top.n; S.f = flat([-S.n[0] || S.f[0], 0, S.f[2]], S.n); } return; }
    S.p = q; takeoff(S, mul(S.f, S.v), ev); S.ollied = false; return;
  }
  const ang = Math.acos(clamp(dot(S.n, hit.n), -1, 1)), convex = dot(hit.n, S.f) > dot(S.n, S.f) + 1e-4;
  if (convex && ang > 0.14 && S.v * sin(ang) > 1.9) { S.p = q; takeoff(S, mul(S.f, S.v), ev); S.ollied = false; return; }
  if (!convex && ang > 0.95 && S.v > 4) return bail(S, 'HÄNGEN GEBLIEBEN', ev, hit.n);
  if (ang > 0.12) { S.impact = max(S.impact, S.v * sin(ang)); if (!convex) S.v *= 1 - 0.06 * ang; }
  // Fahrtrichtung mit der Fläche mitdrehen
  const ax = cross(S.n, hit.n), s = len(ax);
  if (s > 1e-6) S.f = spinAbout(S.f, mul(ax, 1 / s), Math.asin(min(1, s)));
  S.p = hit.p; S.n = hit.n; S.f = flat(S.f, S.n); S.up = S.n.slice();
  // Treppe: rumpelt und bremst
  const p = S.p; S.rough = p[0] > STAIRS.x0 && p[0] < STAIRS.x1 - 0.1 && p[2] > STAIRS.z0 && p[2] < STAIRS.z1 && p[1] < 1.39 ? 1 : 0;
  if (S.rough) { S.v -= 2.5 * dt; if (S.v > 6.5 || S.manual) return bail(S, 'TREPPE!', ev); }
}

function balance(S, b, ctl, dt, hard, fall) {
  const k = (2.2 + min(4.5, b.t * 0.55)) * hard;
  b.balV += (b.bal * k + (rnd(S) - 0.5) * 9 * hard - ctl * 5.2 - b.balV * 1.5) * dt;
  b.bal += b.balV * dt;
  // am Anfang verzeiht die Balance alles
  if (b.t < 0.5) b.bal = clamp(b.bal, -0.45, 0.45);
  if (abs(b.bal) >= 1) fall();
}

// Nächste grindbare Kante in Reichweite
export function findRail(p, r, yLo, yHi, skip) {
  let best = null, bd = r;
  for (const R of rails) {
    if (R === skip) continue;
    for (let i = 0; i < R.pts.length - 1; i++) {
      const a = R.pts[i], b = R.pts[i + 1], ab = sub(b, a), t = clamp(dot(sub(p, a), ab) / dot(ab, ab), 0, 1), q = add(a, ab, t), dy = p[1] - q[1], d = hypot(p[0] - q[0], p[2] - q[2]);
      if (d < bd && dy > yLo && dy < yHi) { bd = d; best = { rail: R, s: R.len[i] + t * (R.len[i + 1] - R.len[i]), q, d }; }
    }
  }
  return best;
}
function startGrind(S, h, ev) {
  const at = railAt(h.rail, h.s), hv = [S.vel[0], 0, S.vel[2]], sp = len(hv), al = dot(hv, at.d), fw = heading(S);
  // Quarterpipe-Kante ohne seitliche Fahrt: Stall auf dem Coping
  if (h.rail.kind === 'coping' && S.vert && abs(al) < 2.4) {
    const id = { u: 'nose', d: 'tail', l: 'invert', r: 'invert', ul: 'invert', ur: 'invert' }[S.grindDir] || 'axle', L = LIPS[id];
    S.mode = 'lip'; S.lip = { id, nh: S.vert.nh, rail: h.rail, s: h.s, t: 0, bal: (rnd(S) - 0.5) * 0.2, balV: 0, item: null }; landAir(S, ev); S.lip.item = comboAdd(S, L.name, L.pts, 'lip', ev); S.p = h.q; S.vel = [0, 0, 0]; S.flip = null; S.grab = null; S.vert = null; S.wantGrind = 0;
    ev.push({ type: 'grind', S, kind: 'coping', slide: false }); return;
  }
  const dir = abs(al) > 0.6 ? sign(al) : sign(dot(fw, at.d)) || 1, cr = sp > 0.5 ? abs(al) / sp : 1;
  let id = GRIND_DIR[S.grindDir]; if (id === 'fifty' && cr < 0.62) id = 'board';
  const T = GRINDS[id];
  landAir(S, ev);
  S.stance = dot(fw, mul(at.d, dir)) < 0 ? 1 : 0;
  S.mode = 'grind'; S.grind = { rail: h.rail, s: h.s, dir, id, T, v: clamp(max(abs(al), sp * 0.82), 3.2, VMAX), bal: (rnd(S) - 0.5) * 0.15, balV: 0, t: 0, len: 0, item: null, from: S.p.slice() };
  S.grind.item = comboAdd(S, (S.stance ? 'Switch ' : '') + T.name, T.pts + (S.stance ? 50 : 0), 'grind', ev);
  S.flip = null; S.grab = null; S.vert = null; S.wantGrind = 0; S.held = false; S.charge = 0; S.land = 0; S.impact = max(0, -S.vel[1]);
  ev.push({ type: 'grind', S, kind: h.rail.kind, slide: !!T.slide });
}
function stepGrind(S, I, dt, ev) {
  const g = S.grind, at = railAt(g.rail, g.s), d = mul(at.d, g.dir);
  g.t += dt; S.land += dt;
  g.v += (-G * d[1] * 0.9 - 0.55 - (g.T.slide ? 0.5 : 0)) * dt; g.v = min(g.v, VMAX); g.s += g.dir * g.v * dt; g.len += g.v * dt; g.item.pts += 135 * dt; S.grindBest = max(S.grindBest, g.len);
  balance(S, g, I.x, dt, 1, () => bail(S, 'BALANCE VERLOREN', ev));
  if (S.mode !== 'grind') return;
  const q = railAt(g.rail, g.s); S.p = q.p; S.f = norm(mul(q.d, g.dir)); S.n = norm(cross(cross(S.f, UP), S.f)); S.up = S.n.slice(); S.v = g.v;
  if (I.jump) { S.held = true; S.charge = min(1, S.charge + dt / 0.4); }
  const end = !g.rail.closed && (g.s <= 0.01 || g.s >= g.rail.total - 0.01), leave = (S.held && !I.jump) || !!I.flip;
  if (!end && !leave && g.v > 0.9) return;
  const vel = mul(S.f, g.v), rail = g.rail, side = flat(cross(S.f, UP), UP);
  S.grind = null; S.n = [0, 1, 0]; S.f = flat(S.f, UP); S.lastRail = rail; S.railT = 0;
  if (leave) { vel[1] = max(vel[1], 0) + 4.3 + 1.6 * S.charge; const k = I.x * 1.9; vel[0] += side[0] * k; vel[2] += side[2] * k; }
  else vel[1] = max(vel[1], 0) + 1.1;
  // Ledges und Coping: etwas von der Kante weg, damit man nicht hängen bleibt
  takeoff(S, vel, ev, { pop: leave ? 0.5 : 0 }); S.ollied = leave; S.held = false; S.charge = 0; S.p = add(S.p, UP, 0.05);
}
function stepLip(S, I, dt, ev) {
  const l = S.lip; l.t += dt; l.item.pts += 210 * dt;
  balance(S, l, I.x, dt, 1.15, () => bail(S, 'BALANCE VERLOREN', ev));
  if (S.mode !== 'lip') return;
  if (I.jump) S.held = true;
  const go = (S.held && !I.jump) || (l.t > 0.35 && !I.grindHeld);
  S.up = norm(add(UP, l.nh, 0.35)); S.f = mul(l.nh, 1);
  if (!go) return;
  // zurück in die Rampe kippen
  const h = ray(add(add(S.p, l.nh, 1.4), UP, -0.35), mul(l.nh, -1), 2.2, { ground: true });
  S.lip = null; S.held = false; S.charge = 0; S.mode = 'ground'; S.groundT = 0; S.land = 9;
  if (h) { S.p = h.p; S.n = h.n; S.f = flat([0, -1, 0], S.n); S.v = 2.4; S.stance = 0; } else { S.n = [0, 1, 0]; S.v = 1; }
}

// Blickrichtung des Boards in der Luft
export const heading = (S) => (S.mode === 'air' ? spinAbout(flat(S.h0, S.up), S.up, -S.yaw) : S.f);
// Zeit bis zur Landung (grob, für Anzeige und Hilfen)
export function timeLeft(S) {
  if (S.mode !== 'air') return 0;
  if (S.vert) { const h = S.p[1] - S.vert.y, v = S.vel[1]; return (v + Math.sqrt(max(0, v * v + 2 * G * max(0, h)))) / G; }
  const q = S.p.slice(), v = S.vel.slice(); let t = 0;
  while (t < 3) { const dt = 0.05; v[1] -= G * dt; const o = q.slice(); for (let i = 0; i < 3; i++) q[i] += v[i] * dt; t += dt; if (v[1] < 1) { const d = sub(q, o), l = len(d), h = ray(o, mul(d, 1 / l), l, { ground: true }); if (h) return t - dt + dt * h.d / l; } if (q[1] < -1) break; }
  return t;
}
const airHeight = (S) => (S.vert ? S.p[1] - S.vert.y : S.p[1] - S.y0);

// Tricks der Flugphase abrechnen (Landung, Grind, Lip)
function landAir(S, ev) {
  const deg = round(abs(S.yaw) / PI) * 180, auto = S.vert ? 180 : 0;
  if (S.back) { S.back = null; }
  if (S.grab && S.grab.item) S.grab.item.pts = round(S.grab.item.pts);
  if (S.userSpin && deg > auto) { const names = { 180: 250, 360: 700, 540: 1300, 720: 2200, 900: 3600, 1080: 5200 }; comboAdd(S, (S.yaw > 0 ? 'FS ' : 'BS ') + deg, names[deg] || deg * 5, 'spin', ev); }
  const h = S.airMax;
  if (S.vert && h > 1.2) { S.airBest = max(S.airBest, h); if (S.combo) S.combo.items.push({ name: 'Höhe ' + h.toFixed(1).replace('.', ',') + ' m', pts: round(h * 120), kind: 'bonus' }); }
  S.airFresh = false;
}
function touchdown(S, hit, ev) {
  const fw = heading(S), vn = -dot(S.vel, hit.n), vt = add(S.vel, hit.n, vn), sp = len(vt), fl = S.flip;
  S.p = hit.p; S.n = hit.n; S.impact = max(0, vn);
  const f = sp > 0.6 ? norm(vt) : flat(fw, hit.n), b = flat(fw, hit.n), c = dot(f, b);
  const late = fl ? fl.t / fl.T.dur : 1;
  if (S.back && abs(S.flipRot) < PI * 2 * 0.86) return bail(S, 'AUF DEN KOPF!', ev, hit.n);
  if (late < 0.80) return bail(S, 'ZU SPÄT GEFLIPPT', ev, hit.n);
  if (S.grabW > 0.6) return bail(S, 'GRAB ZU LANG GEHALTEN', ev, hit.n);
  if (abs(c) < 0.55 && sp > 1.4) return bail(S, 'QUER GELANDET', ev, hit.n);
  if (S.up[1] < -0.2 && !S.vert) return bail(S, 'AUF DEN KOPF!', ev, hit.n);
  if (fl) endFlip(S, ev);
  landAir(S, ev);
  const clean = abs(c) > 0.965;
  S.mode = 'ground'; S.up = S.n.slice(); S.stance = c < 0 ? S.stance ^ 1 : S.stance; S.f = f; S.v = clamp(sp * (clean ? 1 : 0.9), 0, VMAX); S.groundT = 0; S.land = 0; S.wait = 0; S.turn180 = 0; S.fakieT = 0; S.brake = 0;
  const combo = !!S.combo;
  if (combo && clean) { S.combo.items.push({ name: 'Sauber', pts: 50, kind: 'bonus' }); }
  ev.push({ type: 'land', S, impact: S.impact, clean, airT: S.airT, height: S.airMax, vert: !!S.vert, combo });
  S.vert = null; S.grab = null; S.grabW = 0; S.yaw = 0;
}
function endFlip(S, ev) { const f = S.flip; S.flip = null; ev.push({ type: 'catch', S, id: f.id }); }
function startFlip(S, id, ev) { const T = FLIPS[id]; S.flip = { id, T, t: 0, item: comboAdd(S, T.name, T.pts, 'flip', ev), r0: 0 }; ev.push({ type: 'flip', S, id }); }
function startSpecial(S, I, ev) {
  const left = timeLeft(S), id = S.vert ? (left > 1.35 ? 'nine' : 'mctwist') : left > 0.75 ? 'backflip' : 'christ', T = SPECIALS[id];
  S.special = 0; S.flip = null; S.grab = null; S.slowT = 1; comboAdd(S, T.name, T.pts, 'special', ev);
  const sgn = S.yaw !== 0 ? sign(S.yaw) : I.x ? sign(I.x) : S.vert ? S.vert.sgn : 1;
  if (id === 'nine' || id === 'mctwist') { S.auto = { to: sgn * (id === 'nine' ? 5 : 3) * PI, T: max(0.3, left - 0.16) }; S.auto.w = (S.auto.to - S.yaw) / S.auto.T; if (id === 'mctwist') S.back = { T: max(0.4, left - 0.14), t: 0, dir: 1, tilt: 1 }; else S.back = { T: max(0.4, left - 0.14), t: 0, dir: 0 }; S.flipRot = 0; }
  else if (id === 'backflip') { S.back = { T: max(0.45, left - 0.10), t: 0, dir: 1 }; S.flipRot = 0; S.flip = { id: 'kickflip', T: { ...FLIPS.kickflip, dur: max(0.4, left * 0.7) }, t: 0 }; }
  else S.grab = { id: 'christ', t: 0, item: null, special: true };
  ev.push({ type: 'special', S, id, name: T.name });
}

function stepAir(S, I, dt, ev) {
  S.airT += dt; S.trickT += dt; S.railT = (S.railT || 0) + dt; S.land += dt;
  // ----- Drehen -----
  const left = S.airT < 0.05 || (S._left === undefined) || (S._lc = (S._lc || 0) + 1) % 6 === 0 ? (S._left = timeLeft(S)) : S._left -= dt;
  if (S.auto) { S.yaw += S.auto.w * dt; if (sign(S.auto.w) * (S.auto.to - S.yaw) <= 0) { S.yaw = S.auto.to; S.auto = null; S.spinW = 0; } S.userSpin = false; }
  else if (abs(I.x) > 0.35 && !S.over) {
    const t = clamp(I.x, -1, 1) * SPIN * (S.special >= 1 ? 1.12 : 1); S.spinW += clamp(t - S.spinW, -34 * dt * (sign(t) !== sign(S.spinW) ? 2 : 1), 34 * dt * (sign(t) !== sign(S.spinW) ? 2 : 1)); S.userSpin = true; S.yaw += S.spinW * dt;
  } else {
    // Losgelassen: zur nächsten landbaren Stellung weiterdrehen; in der Rampe gehört eine halbe Drehung dazu
    let to;
    if (!S.userSpin) to = S.vert ? S.vert.sgn * PI : 0;
    else { const k = S.yaw / PI + clamp(S.spinW * 0.045, -0.35, 0.35); to = round(k) * PI; if (S.vert && round(k) % 2 === 0 && left > 0.35) to = (S.yaw > to ? to / PI + 1 : to / PI - 1) * PI; }
    if (!S.userSpin && S.vert) { const q = clamp(1 - left / max(0.3, S.vert.T), 0, 1), e = q * q * (3 - 2 * q); S.yaw = to * clamp(e * 1.06, 0, 1); S.spinW = 0; }
    else { const need = (to - S.yaw) / max(0.10, min(0.28, left * 0.7)); S.spinW += (clamp(need, -11, 11) - S.spinW) * (1 - Math.exp(-dt * 16)); S.yaw += S.spinW * dt; }
  }
  // ----- Salto (Special) -----
  if (S.back) { S.back.t += dt; const q = clamp(S.back.t / S.back.T, 0, 1), e = q * q * (3 - 2 * q) * 0.35 + q * 0.65; S.flipRot = (S.back.dir ? 1 : 0) * PI * 2 * e; if (!S.back.dir) S.flipRot = PI * 2; if (q >= 1) { S.back = null; S.flipRot = 0; } }
  // ----- Flip / Grab -----
  if (S.flip) {
    S.flip.t += dt;
    if (I.flip && S.flip.T.up && S.flip.t > 0.07 && S.flip.t < S.flip.T.dur * 0.72 && S.flip.item) { const q = S.flip.t / S.flip.T.dur, n = S.flip.T.up, T = FLIPS[n], old = S.flip; old.item.name = T.name; old.item.pts = round(T.pts * (old.item.pts / old.T.pts)); S.flip = { id: n, T, t: q * old.T.dur, item: old.item, from: old.id }; ev.push({ type: 'upgrade', S, id: n, name: T.name }); }
    else if (S.flip.t >= S.flip.T.dur) endFlip(S, ev);
  } else if (I.flip && !S.grab && !S.back && !S.over) startFlip(S, FLIP_DIR[I.flip], ev);
  if (I.grab && !S.grab && (!S.flip || S.flip.t / S.flip.T.dur > 0.7) && !S.back && !S.over) { if (S.flip) endFlip(S, ev); const id = GRAB_DIR[I.grab], T = GRABS[id]; S.grab = { id, t: 0, item: null }; S.grab.T = T; }
  if (S.grab) {
    S.grab.t += dt; const hold = S.grab.special ? left > 0.28 : I.grabHeld;
    S.grabW = clamp(S.grabW + (hold ? 6.5 : -8.5) * dt, 0, 1);
    if (S.grabW > 0.6 && !S.grab.item && !S.grab.special) { S.grab.item = comboAdd(S, S.grab.T.name, S.grab.T.pts, 'grab', ev); ev.push({ type: 'grab', S, id: S.grab.id }); }
    if (S.grab.item && hold) S.grab.item.pts += 260 * dt;
    if (S.grabW <= 0 && !hold) { if (S.grab.item) S.grab.item.pts = round(S.grab.item.pts); S.grab = null; }
  }
  if (I.special && S.special >= 1 && !S.back && !S.auto) startSpecial(S, I, ev);
  // ----- Flugbahn -----
  const o = S.p.slice();
  S.vel[1] -= G * dt;
  let q = add(S.p, S.vel, dt);
  if (!inside(q[0], q[2])) { S.vel[0] *= -0.25; S.vel[2] *= -0.25; q = [S.p[0], q[1], S.p[2]]; }
  // Wände von der Seite
  const hv = [S.vel[0], 0, S.vel[2]], hs = len(hv);
  if (hs > 0.5) for (const h of [0.15, 0.9]) {
    const w = ray(add(o, UP, h), mul(hv, 1 / hs), 0.30 + hs * dt);
    if (w && abs(w.n[1]) < 0.35 && w.wall) { const k = dot(S.vel, w.n); if (k < 0) { if (-k > 5.5 && h > 0.5) { S.p = o; return bail(S, 'GEGEN DIE WAND', ev, w.n); } S.vel = add(S.vel, w.n, -k * 1.15); q = add(o, S.vel, dt); } break; }
  }
  S.p = q; S.airMax = max(S.airMax, airHeight(S));
  // ----- Lage: in der Rampe parallel zur Wand, sonst aufrichten und vor der Landung an den Boden anpassen -----
  if (S.vert) { const k = clamp(airHeight(S) / 2.2, 0, 1); S.up = norm(add(mul(S.vert.nh, 1), UP, 0.10 + 0.34 * k)); }
  else {
    let to = UP, r = 3.2;
    if (left < 0.4) { const d = sub(add(S.p, S.vel, left + 0.06), S.p); d[1] -= G * 0.5 * (left + 0.06) ** 2; const L = len(d), h = L > 0.01 && ray(add(S.p, UP, 0.05), mul(d, 1 / L), L + 0.5, { ground: true }); if (h) { to = h.n; r = 9; } }
    S.up = norm(add(S.up, sub(to, S.up), 1 - Math.exp(-dt * r)));
  }
  // ----- Grind suchen -----
  if (S.wantGrind > 0 && !(S.back && S.back.dir)) {
    const reach = S.vert ? 0.5 : 0.85, h = findRail(S.p, reach, S.vert ? -0.35 : -0.30, 0.55, S.railT < 0.45 ? S.lastRail : null);
    if (h && S.vel[1] < (S.vert ? 0 : 2.2) && S.airT > 0.08) return startGrind(S, h, ev);
  }
  // ----- Landung -----
  if (S.vert) {
    if (S.vel[1] < 0 && S.p[1] < S.vert.y - 0.04) {
      const h = ray(add(S.p, S.vert.nh, 1.3), mul(S.vert.nh, -1), 3.4, { ground: true });
      if (h && h.n[1] < 0.9) return touchdown(S, h, ev);
      S.vert = null;
    }
    return;
  }
  const a = add(o, S.up, 0.30), d = sub(S.p, a), L = len(d), h = ray(a, mul(d, 1 / L), L, { ground: true });
  if (h && dot(S.vel, h.n) < 0) return touchdown(S, h, ev);
  if (S.p[1] < -3) { S.p = (S.safe || spots.start).slice(); S.p[1] += 0.3; S.vel = [0, 0, 0]; }
}

// ---------- Ein Schritt ----------
export function step(S, I, dt, ev) {
  if (S.frozen) return;
  if (S.mode === 'bail') { S.bail.t += dt; return; }
  S.impact *= Math.exp(-dt * 8);
  // Eingaben kurz merken: GRAB schon vor dem Abheben oder im Flip, FLIP aus dem Grind heraus
  if (I.grab && !S.grab) S.keep = { k: 'grab', d: I.grab, t: 0.35 }; if (I.flip && S.mode === 'grind') S.keep = { k: 'flip', d: I.flip, t: 0.2 };
  if (S.keep) { const K = S.keep; K.t -= dt; if (K.t <= 0 || S.grab || (K.k === 'grab' && K.t < 0.3 && !I.grabHeld)) S.keep = null; else if (S.mode === 'air' && !I[K.k]) { I[K.k] = K.d; if (K.k === 'flip') S.keep = null; } }
  S.wantGrind = I.grind ? 0.45 : I.grindHeld ? max(S.wantGrind, 0.05) : S.wantGrind - dt; if (I.grind) S.grindDir = I.grind;
  S.wantManual = I.manual ? 0.6 : S.wantManual - dt;
  if (S.slowT > 0) S.slowT -= dt;
  if (S.mode === 'ground') {
    // Ein Knopf genügt: FLIP am Boden springt und flippt, GRIND vor einer Kante springt darauf
    if (!S.over && I.flip && S.v > 0.5) { const d = I.flip; jump(S, ev, max(0.45, S.charge)); startFlip(S, FLIP_DIR[d], ev); }
    else if (!S.over && I.grind) { const ahead = add(S.p, S.f, S.v * 0.36), h = findRail(ahead, 1.15, -1.3, 0.4); if (h && S.n[1] > 0.7) { const need = h.q[1] - S.p[1] + 0.22; jump(S, ev, 0); S.vel[1] = max(3.4, Math.sqrt(2 * G * max(0.3, need)) + 0.55); const T = max(0.25, S.vel[1] / G + 0.05), to = sub(h.q, add(S.p, S.vel, T)); S.vel[0] += clamp(to[0] / T, -3, 3); S.vel[2] += clamp(to[2] / T, -3, 3); S.wantGrind = 1; } }
    if (S.mode === 'ground') stepGround(S, I, dt, ev);
  } else if (S.mode === 'air') stepAir(S, I, dt, ev);
  else if (S.mode === 'grind') stepGrind(S, I, dt, ev);
  else if (S.mode === 'lip') stepLip(S, I, dt, ev);
  I.flip = I.grab = I.grind = null; I.manual = I.special = false;
  for (const k of ['p', 'f', 'up']) if (!(S[k][0] === S[k][0] && S[k][1] === S[k][1] && S[k][2] === S[k][2])) throw new Error('NaN in ' + k + ' ' + S.mode);
}

// ---------------------------------------------------------------------
// Automatischer Fahrer (Menü, Tests): pendelt zwischen den Rampen und macht Tricks
// ---------------------------------------------------------------------
const WAY = [[4, -19.6], [5, 19.6], [-1.5, 0], [31.4, -2], [13, 0], [-14, -4], [-24, -1], [-24, -14], [-14, -8], [-5, -9.5], [5, -9.5], [18, -19.6], [14, 19.6], [-3, 7.5], [6, 7.5], [-24, 15]];
export function botInput(S, I, skill = 0.7) {
  const B = S.bot ||= { i: 0, t: 0, plan: 0, hold: 0 };
  I.x = 0; I.y = 0.2; I.jump = false; I.grabHeld = false; I.grindHeld = false; B.t += 1 / 120;
  const r = () => rnd(S);
  if (S.mode === 'ground') {
    const w = WAY[B.i], d = [w[0] - S.p[0], 0, w[1] - S.p[2]]; if (len(d) < 2.2 || B.t > 9) { B.i = floor(r() * WAY.length); B.t = 0; }
    if (S.n[1] > 0.8) { const s = dot(cross(S.f, norm(d)), S.n); I.x = clamp(-s * 2.2 - (dot(S.f, d) < 0 ? sign(s) * 1 : 0), -1, 1); }
    const rail = findRail(add(S.p, S.f, S.v * 0.36), 0.9, -1.3, 0.2); B.cd = (B.cd || 0) - 1 / 120;
    if (S.v > 4 && B.cd < 0 && S.groundT > 0.3) {
      if (rail && S.n[1] > 0.9 && r() < 0.08 * skill) { I.grind = ['n', 'u', 'd', 'l', 'r', 'ul'][floor(r() * 6)]; B.cd = 1; }
      else if (S.n[1] > 0.95 && r() < 0.008 * skill) { I.flip = ['n', 'r', 'd', 'u', 'dl', 'ul'][floor(r() * 6)]; B.cd = 1.4; }
    }
    if (S.n[1] < 0.6 && S.f[1] > 0.3 && S.v > 3) I.jump = S.n[1] > 0.14;
    if (S.manual) I.y = clamp(S.manual.bal * 2.4 + S.manual.balV * 1.2, -1, 1);
  } else if (S.mode === 'air') {
    if (!B.air) { B.air = 1; B.sp = S.vert && r() < 0.55 * skill + 0.1 ? (r() < 0.5 ? 1 : -1) : 0; B.gr = r() < 0.6 ? ['n', 'l', 'u', 'd', 'dl', 'ul', 'ur'][floor(r() * 7)] : null; B.fl = !B.gr && r() < 0.7 ? ['n', 'r', 'd', 'dl'][floor(r() * 4)] : null; B.man = r() < 0.4 * skill; }
    const left = S._left ?? 1;
    if (B.sp && left > 0.5) I.x = B.sp;
    if (S.vert || left > 0.9) { if (S.special >= 1 && left > 1.0) I.special = true; if (B.gr && S.airT > 0.12 && left > 0.55) { if (!S.grab) I.grab = B.gr; I.grabHeld = true; } if (B.fl && S.airT > 0.1 && left > 0.95) { I.flip = B.fl; B.fl = null; } }
    if (B.man && left < 0.3 && left > 0.2 && !S.vert) I.manual = true;
  } else if (S.mode === 'grind') { const g = S.grind; I.x = clamp(g.bal * 2.4 * skill + g.balV * 1.2, -1, 1); }
  else if (S.mode === 'lip') { I.x = clamp(S.lip.bal * 2 + S.lip.balV, -1, 1); I.grindHeld = S.lip.t < 1; }
  if (S.mode !== 'air') B.air = 0;
}
