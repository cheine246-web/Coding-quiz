// =====================================================================
// Spiellogik: Physik, Tricks, Punkte, Bots. Ohne Grafik (auch in Node testbar).
// =====================================================================
import { KICKERS, RAILS, HALF_WIDTH, FINISH, SLOPE, PIPE, LIP, LIP_ANGLE, groundHeight, railHeight, pipeRun, wallHeight, wallAngle, wallTilt, wallStep, wallX, sideLimit } from './track.js';

export const GRAV = 14;
const DRAG = 0.0055;
const FRICTION = 0.5;
const POP_WINDOW = 0.5;
const POP_PERFECT = 0.18;
const TAU = Math.PI * 2;

export const GRABS = {
  indy:   { name: 'Indy',      pts: 150 },
  melon:  { name: 'Melon',     pts: 250 },
  tail:   { name: 'Tail Grab', pts: 350 },
  method: { name: 'Method',    pts: 500 },
};
export const GRAB_KEYS = Object.keys(GRABS);
const SPIN_PTS = [0, 100, 300, 600, 1000, 1500, 2200];
const FLIP_PTS = { back: [0, 600, 2000, 4000], front: [0, 800, 2600, 5000] };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const fmtT = (n) => (n === 2 ? 'Double ' : n === 3 ? 'Triple ' : n > 3 ? n + 'x ' : '');

// hold = Sprungknopf gedrückt (Spieler): halten lädt auf, loslassen springt.
// jump = sofort abspringen (nutzen die Bots direkt).
// turn = am Boden zurück in die normale Fahrtrichtung drehen, wenn man rückwärts fährt.
// flip = in der Luft einmal antippen: ganzer Salto (1 rückwärts, -1 vorwärts).
export function newInput() { return { x: 0, y: 0, hold: false, jump: false, flip: 0, turn: false, grab: null }; }

export function newRider(opts = {}) {
  return Object.assign({
    name: 'Du', isPlayer: false, skill: 0.8, drag: 1, lane: 0,
    x: 0, s: -6, y: groundHeight(0, -6), v: 9, psi: 0, vy: 0,
    mode: 'ground',              // ground | air | rail | crash
    airT: 0, spin: 0, spinW: 0, flip: 0, flipW: 0,
    grabW: { indy: 0, melon: 0, tail: 0, method: 0 },
    grabT: { indy: 0, melon: 0, tail: 0, method: 0 },
    armedX: false, armedY: false, dirY: 0, flipGoal: null, flipBack: false, boost: 0, pipe: null, peak: 0, lockX: 0,
    popT: 0, charge: 0, held: false, spent: false, tuck: false, lastLip: null, rail: null, railT: 0, railPts: 0, board: 0, brake: false,
    stance: 0, crashT: 0, groundT: 1, lean: 0,
    score: 0, streak: 0, done: false,
    stats: { bestCombo: 0, maxAir: 0, jumps: 0, tricks: 0, perfect: 0, pops: 0, crashes: 0, grind: 0 },
    plan: null,
  }, opts);
}

export const streakMult = (R) => 1 + 0.1 * Math.min(R.streak, 10);
export const comboMult = (n) => (n <= 1 ? 1 : 1 + 0.5 * (n - 1));

export function trickItems(R) {
  const items = [];
  for (const k of GRAB_KEYS) if (R.grabT[k] >= 0.25) items.push({ name: GRABS[k].name, pts: GRABS[k].pts });
  const half = Math.round(Math.abs(R.spin) / Math.PI);
  if (half > 0) items.push({ name: String(half * 180), pts: half < SPIN_PTS.length ? SPIN_PTS[half] : 2200 + 800 * (half - 6) });
  const n = Math.round(Math.abs(R.flip) / TAU);
  if (n > 0) {
    const dir = R.flip > 0 ? 'back' : 'front';
    items.push({ name: fmtT(n) + (dir === 'back' ? 'Backflip' : 'Frontflip'), pts: FLIP_PTS[dir][Math.min(n, 3)] });
  }
  return items;
}

// Nächster Kicker in Fahrtrichtung, dessen Spur wir treffen
export function nextKicker(x, s) {
  for (const k of KICKERS) if (k.s >= s && Math.abs(x - k.x) <= k.w / 2 + 0.6) return k;
  return null;
}

export function predictAir(R) {
  let x = R.x, s = R.s, y = R.y, vy = R.vy;
  const dt = 0.05, vx = R.pipe ? R.pipe.vx : R.v * Math.sin(R.psi), vs = R.pipe ? R.pipe.vs : R.v * Math.cos(R.psi);
  for (let t = dt; t < 5; t += dt) {
    vy -= GRAV * dt; x += vx * dt; s += vs * dt; y += vy * dt;
    if (y <= groundHeight(x, s)) return t;
  }
  return 5;
}

// Halfpipe: Zeit bis zur Wandkante, wenn der Schwung bis dorthin reicht (sonst null)
export function nextLip(R) {
  if (!pipeRun(R.s)) return null;
  const dir = Math.sign(R.psi) || 1, dt = 0.04;
  let u = R.x * dir, w = Math.abs(Math.sin(R.psi)) * R.v, s = R.s;
  const vs = Math.cos(R.psi) * R.v;
  if (w < 3) return null;
  let a = u > PIPE.flat ? wallAngle(u) : 0;
  for (let t = 0; t < 1.5; t += dt) {
    s += vs * dt;
    const h = wallHeight(s);
    if (u < PIPE.flat) { u += w * dt; continue; }
    w -= GRAV * Math.sin(wallTilt(wallX(a), h)) * dt;
    if (w < 2.4) return null;
    a += w * dt / wallStep(a, h);
    if (a >= LIP_ANGLE) return h > 2.2 ? t : null;
  }
  return null;
}

// Sprungknopf auswerten: beim Loslassen wird daraus ein Absprung
function chargeJump(R, I, dt) {
  if (I.hold && !R.spent) {
    R.held = true; R.charge = Math.min(1, R.charge + dt / 0.4);
  } else {
    if (!I.hold) R.spent = false;
    if (R.held) { R.held = false; I.jump = true; } else if (R.popT <= 0) R.charge = 0;
  }
}

function takeoff(R, vy) {
  if (R.held) R.spent = true;                 // erst wieder laden, wenn der Knopf losgelassen wurde
  R.held = false; R.charge = 0; R.tuck = false;
  R.mode = 'air'; R.vy = vy; R.airT = 0;
  R.unturn = R.spin !== 0; R.spinW = 0; R.flip = 0; R.flipW = 0;       // R.spin bleibt: ein angefangenes Zurückdrehen läuft in der Luft weiter
  R.armedX = false; R.armedY = false; R.dirY = null; R.flipGoal = null; R.flipBack = false; R.pipe = null; R.peak = 0;
  R.popT = 0; R.plan = null; R.rail = null;
  for (const k of GRAB_KEYS) R.grabT[k] = 0;
}

function crash(R, reason, ev) {
  R.mode = 'crash'; R.crashT = 0; R.held = false; R.charge = 0; R.spent = true; R.tuck = false; R.streak = 0; R.boost = 0; R.stats.crashes++;
  R.v *= 0.35; R.vy = 0; R.pipe = null;
  for (const k of GRAB_KEYS) R.grabW[k] = 0;
  ev.push({ type: 'crash', reason, R });
}

function land(R, ev) {
  const spinErr = Math.abs(R.spin - Math.round(R.spin / Math.PI) * Math.PI);
  const flipErr = Math.abs(R.flip - Math.round(R.flip / TAU) * TAU);
  const weight = GRAB_KEYS.reduce((a, k) => a + R.grabW[k], 0);
  R.y = groundHeight(R.x, R.s);
  if (flipErr > 0.85) return crash(R, 'AUF DEN KOPF!', ev);
  if (spinErr > 0.75) return crash(R, 'VERKANTET!', ev);
  if (weight > 0.55) return crash(R, 'GRAB NICHT BEENDET!', ev);

  const airT = R.airT;
  const perfect = spinErr < 0.28 && flipErr < 0.3;
  const items = airT >= 0.6 ? trickItems(R) : [];
  const half = Math.round(Math.abs(R.spin) / Math.PI);
  R.stance = (R.stance + half) % 2;          // ungerade Drehung = "switch" weiterfahren
  R.spin = 0; R.flip = 0; R.spinW = 0; R.flipW = 0;
  R.mode = 'ground'; R.groundT = 0;
  const wall = wallHeight(R.s), pipeAir = R.pipe ? Math.max(0, R.peak) : 0;
  if (wall > 0.3) landWall(R, wall);
  R.pipe = null;
  R.vy = (groundHeight(R.x, R.s + 0.2) - R.y) / 0.2 * R.v;
  if (!perfect) R.v *= 0.9;
  if (airT > 0.6) { R.stats.jumps++; R.stats.maxAir = Math.max(R.stats.maxAir, airT); }

  let total = 0, mult = 1;
  // Halfpipe: Höhe über der Kante gibt Punkte
  const height = pipeAir > 0.8 ? Math.round(pipeAir * 10) / 10 : 0;
  if (height) { R.stats.maxHeight = Math.max(R.stats.maxHeight || 0, height); if (!items.length) { total = Math.round(height * 5) * 10; R.score += total; } }
  if (items.length) {
    mult = comboMult(items.length);
    for (const it of items) total += it.pts;
    total = total * mult + airT * 50 + height * 50;
    if (perfect) { total *= 1.25; R.streak++; R.stats.perfect++; }
    total = Math.round(total * streakMult(R) / 10) * 10;
    R.score += total;
    R.stats.tricks += items.length;
    R.stats.bestCombo = Math.max(R.stats.bestCombo, total);
    // sauber gelandeter Trick = kurzer Tempo-Schub
    if (perfect && total >= 600) R.boost = clamp(0.5 + total / 6000, 0.6, 1.5);
  }
  ev.push({ type: 'land', items, total, mult, perfect, airT, height, boost: R.boost, R });
}

// In der Wand gelandet: aus dem Fall wird Fahrt die Wand hinunter
function landWall(R, wall) {
  const sd = Math.sign(R.x) || 1, tilt = wallTilt(R.x, wall);
  const vs = R.pipe ? R.pipe.vs : R.v * Math.cos(R.psi), vx = R.pipe ? R.pipe.vx : R.v * Math.sin(R.psi), fall = R.vy + SLOPE * vs;
  let w = sd * (vx * sd * Math.cos(tilt) + fall * Math.sin(tilt));
  if (R.pipe) { w = -sd * Math.max(6, Math.abs(w)); R.lockX = 0.7; }
  R.v = clamp(Math.hypot(w, vs), 8, 30); R.psi = Math.atan2(w, vs);
}

function endRail(R, ev) {
  const pts = Math.round(R.railPts / 10) * 10;
  if (pts > 0) {
    R.score += pts; R.stats.grind += R.railT;
    ev.push({ type: 'grind', pts, time: R.railT, R });
  }
  R.rail = null; R.railPts = 0; R.board = 0;
}

function stepGround(R, I, dt, ev) {
  R.groundT += dt;
  const done = R.done;
  // Lenken (Carven)
  let steer = done ? 0 : clamp(I.x, -1, 1);
  // Nach der Landung in der Wand lenkt der noch gehaltene Drehstick nicht gleich wieder zurück
  R.lockX = Math.abs(steer) < 0.3 ? 0 : Math.max(0, R.lockX - dt);
  if (R.lockX > 0 && steer * R.psi < 0) steer = 0;
  // Zurückdrehen: aus Rückwärtsfahrt in die normale Richtung
  if (I.turn && !done && R.stance === 1 && Math.abs(R.spin) < 0.01) { R.stance = 0; R.spin = Math.PI; ev.push({ type: 'turn', R }); }
  I.turn = false;
  if (R.spin) R.spin = Math.sign(R.spin) * Math.max(0, Math.abs(R.spin) - (2.5 + 7 * Math.sin(Math.min(1, Math.abs(R.spin) / Math.PI) * Math.PI)) * dt);
  R.lean += (steer - R.lean) * Math.min(1, dt * 8);
  R.brake = !done && I.y > 0.6;
  R.tuck = !done && I.y < -0.45;             // Stick nach vorn = Tempohocke: weniger Luftwiderstand
  if (!done) chargeJump(R, I, dt); else { R.held = false; R.charge = 0; }
  const wall = wallHeight(R.s);
  if (wall > 0.05 && !done) return stepWall(R, I, steer, wall, dt, ev);
  if (Math.abs(R.psi) > 0.75) R.psi -= Math.sign(R.psi) * 2.6 * dt;          // aus der Pipe heraus wieder geradeaus
  else if (Math.abs(steer) > 0.08) R.psi = clamp(R.psi + steer * 1.9 * dt, -0.75, 0.75);
  else R.psi -= R.psi * Math.min(1, 1.1 * dt);

  const vs = Math.cos(R.psi), vx = Math.sin(R.psi);
  const slope = (groundHeight(R.x + vx * 0.4, R.s + vs * 0.4) - groundHeight(R.x - vx * 0.4, R.s - vs * 0.4)) / 0.8;
  const acc = -GRAV * slope / Math.sqrt(1 + slope * slope) - FRICTION - DRAG * R.drag * (R.tuck ? 0.7 : 1) * R.v * R.v
    - Math.abs(steer) * 0.6 - (R.brake ? 6 : 0) - (done ? 7 : 0) + (R.boost > 0 && !R.brake ? 2.6 : 0);
  R.boost = done ? 0 : Math.max(0, R.boost - dt);
  R.v = clamp(R.v + acc * dt, done ? 0 : R.brake ? 6 : 8, 33);

  // Springen: vor einem Kicker wird der Absprung "geladen", sonst direkter Ollie
  if (I.jump && !done) {
    I.jump = false;
    const k = nextKicker(R.x, R.s);
    if (k && R.s > k.s - k.len - 6) R.popT = POP_WINDOW;
    else if (R.groundT > 0.15) {
      ev.push({ type: 'ollie', R });
      takeoff(R, R.vy + 2.9 + 2.1 * (R.isPlayer ? R.charge : 0.5));
      R.y += 0.02;
      return;
    }
  }
  if (R.popT > 0) {
    R.popT -= dt;
    if (R.popT <= 0) ev.push({ type: 'early', R });
  }

  const lim = sideLimit(R.s), hard = Math.max(lim + 2 * (lim >= HALF_WIDTH), Math.abs(R.x) - 9 * dt);
  const nx = clamp(R.x + R.v * vx * dt, -hard, hard);
  const ns = R.s + R.v * vs * dt;
  const h = groundHeight(nx, ns);
  if (Math.abs(nx) > lim) R.psi -= Math.sign(nx) * 2.5 * dt;   // Schneewand lenkt zurück

  const ballistic = R.y + (R.vy - GRAV * dt) * dt;
  if (h < ballistic - 0.012) {
    // Boden fällt schneller weg als die Flugbahn -> abheben
    let vy = R.vy;
    const lip = KICKERS.find((k) => Math.abs(R.x - k.x) <= k.w / 2 + 0.8 && R.s > k.s - 1.6 && R.s < k.s + 1.2);
    R.x = nx; R.s = ns;
    if (lip && lip !== R.lastLip && !done) {
      R.lastLip = lip;
      if (R.popT > 0) {
        const perfect = POP_WINDOW - R.popT <= POP_PERFECT;
        vy += perfect ? 4.4 : 3.3;
        if (perfect) { R.score += 100; R.stats.pops++; }
        ev.push({ type: 'pop', perfect, R });
      } else {
        if (R.held) {                           // über die Kante hinaus gehalten: springt trotzdem ab
          vy += 2.4;
          ev.push({ type: 'pop', perfect: false, late: true, R });
        } else {
          vy *= 0.55;
          ev.push({ type: 'nopop', R });
        }
      }
    }
    takeoff(R, vy);
    R.y = Math.max(h, R.y + R.vy * dt);
    return;
  }
  R.vy = clamp((h - R.y) / dt, -30, 14);
  R.x = nx; R.s = ns; R.y = h;
  mountRail(R, ev);
}

// Halfpipe: Fahrt über Boden und Wände. Die Geschwindigkeit liegt in der Fläche:
// quer (w, über den Bogen gemessen) und bergab (vs). Die Schwerkraft bremst hinauf und schiebt hinunter.
function stepWall(R, I, steer, wall, dt, ev) {
  const sd = Math.sign(R.x) || 1, a = wallAngle(R.x), tilt = wallTilt(R.x, wall), high = a / LIP_ANGLE;
  const up = R.psi * sd > 0;
  // Lenken dreht die Fahrtrichtung, oben an der Wand kaum noch
  if (Math.abs(steer) > 0.08) {
    const to = R.psi + steer * 2.1 * (1 - high * 0.75) * dt;
    if (Math.abs(to) < 1.12 || Math.abs(to) < Math.abs(R.psi)) R.psi = to;
  } else if (a === 0) {
    // ohne Lenken: in der Halfpipe weiterpendeln, auf der breiten Piste langsam geradeaus
    if (PIPE.swing && Math.abs(R.psi) > 0.12) R.psi += (Math.sign(R.psi) * 0.98 - R.psi) * Math.min(1, 1.8 * dt);
    else if (!PIPE.swing) R.psi -= R.psi * Math.min(1, 1.1 * dt);
  }
  let vs = R.v * Math.cos(R.psi), w = R.v * Math.sin(R.psi);
  const pump = (R.tuck ? 1.6 : 0.8) + (steer * w > 0 ? 1.1 : 0) + (R.boost > 0 ? 1.4 : 0);          // Schwung holen
  const drag = FRICTION + DRAG * R.drag * (R.tuck ? 0.7 : 1) * R.v * R.v + (R.brake ? 6 : 0) - (R.brake || high > 0.6 ? 0 : pump);
  R.boost = Math.max(0, R.boost - dt);
  const f = Math.max(0, 1 - drag * dt / Math.max(R.v, 1));
  vs = vs * f + GRAV * SLOPE / Math.sqrt(1 + SLOPE * SLOPE) * dt; w = w * f - sd * GRAV * Math.sin(tilt) * dt;
  // kommt der Fahrer fast zum Stehen, rollt er die Wand wieder hinunter
  R.v = clamp(Math.hypot(vs, w), R.brake ? 6 : 8, 30); R.psi = Math.atan2(w, vs);
  vs = R.v * Math.cos(R.psi); w = R.v * Math.sin(R.psi);

  if (I.jump) {
    I.jump = false;
    if (nextLip(R) !== null) R.popT = POP_WINDOW;
    else if (a < 0.25 && R.groundT > 0.15) {
      ev.push({ type: 'ollie', R });
      takeoff(R, R.vy + 2.9 + 2.1 * (R.isPlayer ? R.charge : 0.5));
      R.y += 0.02;
      return;
    }
  }
  if (R.popT > 0) { R.popT -= dt; if (R.popT <= 0) ev.push({ type: 'early', R }); }

  R.s += vs * dt;
  let ax = Math.abs(R.x), na = a;
  if (ax < PIPE.flat || (a === 0 && !up)) { R.x += w * dt; ax = Math.abs(R.x); if (ax > PIPE.flat) na = Math.max(0.001, wallAngle(R.x)); }
  else { na = a + sd * w * dt / wallStep(a, wall); R.x = na > 0 ? sd * wallX(na) : sd * (PIPE.flat - 0.001); }
  if (na >= LIP_ANGLE) return launch(R, sd, sd * w, vs, ev);
  const h = groundHeight(R.x, R.s);
  R.vy = clamp((h - R.y) / dt, -30, 30);
  R.y = h;
  mountRail(R, ev);
}

// Über die Wandkante hinaus: fast senkrecht hoch, leicht nach innen, damit man wieder in der Wand landet
function launch(R, sd, w, vs, ev) {
  R.x = sd * LIP;
  const wall = wallHeight(R.s);
  if (w < 2.4 || wall < 2.2) { R.psi = Math.atan2(-sd * Math.max(1, w * 0.4), vs); R.x = sd * (LIP - 0.02); R.y = groundHeight(R.x, R.s); return; }
  let up = w < 9 ? w : 9 + (Math.min(w, 16) - 9) * 0.55;
  if (R.popT > 0 || R.held) {
    const late = R.popT <= 0, perfect = !late && POP_WINDOW - R.popT <= POP_PERFECT;
    up += perfect ? 2.6 : late ? 1.0 : 1.7;
    if (perfect) { R.score += 100; R.stats.pops++; }
    ev.push({ type: 'pop', perfect, late, wall: true, R });
  } else ev.push({ type: 'lip', R });
  takeoff(R, up - SLOPE * vs);
  const T = 2 * up / GRAV + 0.12;
  R.pipe = { sd, vs, vx: -sd * 0.8 / T, lip: R.y = groundHeight(sd * (LIP + 0.01), R.s), s: R.s };
  R.x = sd * (LIP - 0.002);
}

// Auf eine Box/Rail auffahren
function mountRail(R, ev) {
  for (const r of RAILS) {
    if (!R.done && R.s >= r.s0 && R.s < r.s0 + 1.2 && Math.abs(R.x - r.x) < 0.8) { startRail(R, r, false, ev); return; }
  }
}

function startRail(R, r, fromAir, ev) {
  R.mode = 'rail'; R.rail = r; R.railT = 0; R.railPts = fromAir ? 200 : 0;
  R.psi = 0; R.x = r.x; R.y = railHeight(r, R.s); R.popT = 0;
  for (const k of GRAB_KEYS) R.grabW[k] = 0;
  ev.push({ type: 'rail', fromAir, R });
}

function stepRail(R, I, dt, ev) {
  const r = R.rail;
  R.railT += dt;
  chargeJump(R, I, dt);
  R.v = Math.max(9, R.v - 0.8 * dt);
  R.s += R.v * dt;
  R.y = railHeight(r, Math.min(R.s, r.s1));
  const slide = Math.abs(I.x) > 0.45 ? Math.sign(I.x) : 0;        // Stick zur Seite = Boardslide
  R.board += (slide * Math.PI / 2 - R.board) * Math.min(1, dt * 10);
  R.railPts += (slide ? 330 : 220) * dt;
  R.lean += (0 - R.lean) * Math.min(1, dt * 8);
  const off = I.jump;
  if (off || R.s >= r.s1) {
    I.jump = false;
    endRail(R, ev);
    takeoff(R, off ? 4.6 : 0.5);
    R.y += 0.02;
  }
}

function stepAir(R, I, dt, ev) {
  R.airT += dt;
  R.vy -= GRAV * dt;
  const px = R.x, ps = R.s, py = R.y;
  if (R.pipe) {
    // Halfpipe: die Nase folgt der Flugbahn, erst die Wand hinauf, oben bergab, dann die Wand hinunter
    const P = R.pipe, up = R.vy + SLOPE * P.vs;
    R.x += P.vx * dt; R.s += P.vs * dt;
    R.psi = Math.atan2(P.sd * up, P.vs); R.v = Math.hypot(up, P.vs);
    R.peak = Math.max(R.peak, R.y - P.lip + SLOPE * (R.s - P.s));
  } else {
    const wall = wallHeight(R.s), side = wall > 0.3 ? LIP - 0.25 : Math.max(sideLimit(R.s) + 2 * (LIP >= HALF_WIDTH), 0), keep = Math.max(side, Math.abs(R.x) - 6 * dt);
    R.x = clamp(R.x + R.v * Math.sin(R.psi) * dt, -keep, keep);
    R.s += R.v * Math.cos(R.psi) * dt;
  }
  R.y += R.vy * dt;
  R.lean += (0 - R.lean) * Math.min(1, dt * 6);

  // Drehungen erst, wenn der Stick einmal in der Mitte war (sonst dreht man beim Anfahren ungewollt)
  // Gegenlenken geht immer
  if (Math.abs(I.x) < 0.3 || I.x * R.spinW < -0.5) R.armedX = true;
  // Salto: Stick einmal zur Mitte oder in die Gegenrichtung seit dem Absprung
  if (R.dirY === null) R.dirY = Math.abs(I.y) < 0.3 ? 0 : Math.sign(I.y);
  if (Math.abs(I.y) < 0.3 || Math.sign(I.y) !== R.dirY) R.armedY = true;
  const ix = R.armedX && Math.abs(I.x) > 0.25 ? clamp(I.x, -1, 1) : 0;
  let iy = R.armedY && Math.abs(I.y) > 0.45 ? clamp(I.y, -1, 1) : 0;
  // Verdreht? Stick in die Gegenrichtung bremst sofort und dreht zurück
  if (ix) R.unturn = false;
  if (ix) R.spinW += (ix * 8 - R.spinW) * Math.min(1, dt * (ix * R.spinW < 0 ? 18 : 9));
  else {
    // losgelassen: immer auf die nächste landbare Stellung eindrehen, nie quer hängen bleiben
    let d = (R.unturn ? 0 : Math.round(R.spin / Math.PI) * Math.PI) - R.spin;
    if (!R.unturn && Math.abs(d) > 1.0 && Math.abs(R.spinW) > 1.2 && d * R.spinW < 0) d += Math.sign(R.spinW) * Math.PI;
    R.spinW += (30 * d - 9 * R.spinW) * dt;
  }
  // Salto zurücknehmen: Stick gegen die Drehrichtung führt zur letzten aufrechten Lage und hält dort an
  if (iy && iy * R.flip < 0 && Math.abs(R.flip) > 0.5 && !R.flipBack) {
    R.flipBack = true; R.backTo = (R.flip > 0 ? Math.floor((R.flip - 0.3) / TAU) : Math.ceil((R.flip + 0.3) / TAU));
  }
  if (R.flipBack) {
    const d = R.backTo * TAU - R.flip;
    if (iy) { if (Math.abs(d) < 0.9 || d * iy < 0) { iy = 0; R.armedY = false; R.dirY = Math.sign(I.y); } }
    if (!iy) { R.flipGoal = R.backTo; if (Math.abs(I.y) < 0.3) R.flipBack = Math.abs(d) > 0.2; }
  }
  if (I.flip) {
    // Antippen dreht genau eine Runde, aber nur, wenn die Zeit bis zum Boden dafür reicht
    const goal = (R.flipGoal ?? Math.round(R.flip / TAU)) + I.flip;
    if (Math.abs(goal * TAU - R.flip) / 8 < predictAir(R) - 0.12) R.flipGoal = goal;
    I.flip = 0;
  }
  if (iy) { R.flipW += (iy * 7 - R.flipW) * Math.min(1, dt * (iy * R.flipW < 0 ? 18 : 9)); R.flipGoal = null; }      // Stick unten = Backflip
  else {
    // losgelassen mit Schwung: den angefangenen Salto selbst zu Ende drehen
    if (R.flipGoal === null && Math.abs(R.flipW) > 2.5) {
      const goal = R.flipW > 0 ? Math.ceil(R.flip / TAU) : Math.floor(R.flip / TAU);
      const back = Math.round(R.flip / TAU);
      R.flipGoal = Math.abs(goal * TAU - R.flip) / 9 < predictAir(R) - 0.05 ? goal : back;
    }
    const d = (R.flipGoal ?? Math.round(R.flip / TAU)) * TAU - R.flip;
    if (Math.abs(d) < 1.25) R.flipW += (30 * d - 9 * R.flipW) * dt;
    else if (R.flipGoal !== null) R.flipW += (Math.sign(d) * clamp(Math.abs(d) / Math.max(0.2, predictAir(R) - 0.35), 6.6, 9.5) - R.flipW) * Math.min(1, dt * 9);
    else R.flipW *= 1 - 0.4 * dt;
  }
  R.spin += R.spinW * dt;
  R.flip += R.flipW * dt;

  for (const k of GRAB_KEYS) {
    const on = I.grab === k && R.airT > 0.08;
    R.grabW[k] += ((on ? 1 : 0) - R.grabW[k]) * Math.min(1, dt * 12);
    if (on && R.grabW[k] > 0.7) R.grabT[k] += dt;
  }
  I.jump = false; I.flip = 0;
  if (!I.hold) R.spent = false; else R.spent = true;

  // Auf einer Rail aufsetzen
  if (R.vy < 0) {
    for (const r of RAILS) {
      if (R.s < r.s0 - 0.5 || R.s > r.s1 - 2 || Math.abs(R.x - r.x) > 1.0) continue;
      if (py >= railHeight(r, ps) - 0.25 && R.y <= railHeight(r, R.s)) {
        if (Math.abs(R.flip - Math.round(R.flip / TAU) * TAU) > 0.85) break;
        const weight = GRAB_KEYS.reduce((a, k) => a + R.grabW[k], 0);
        if (weight > 0.55) break;
        const items = R.airT >= 0.6 ? trickItems(R) : [];
        if (items.length) {
          const total = Math.round(items.reduce((a, i) => a + i.pts, 0) * comboMult(items.length) / 10) * 10;
          R.score += total; R.stats.tricks += items.length;
          ev.push({ type: 'land', items, total, mult: comboMult(items.length), perfect: false, airT: R.airT, R });
        }
        R.spin = 0; R.flip = 0; R.pipe = null;
        startRail(R, r, true, ev);
        return;
      }
    }
  }
  const h = groundHeight(R.x, R.s);
  if (R.y <= h) {
    // In die Stirnwand eines Kickers gekracht
    if (!R.pipe && wallHeight(R.s) < 0.3 && h - groundHeight(px, ps) > 1.6 && R.airT > 0.3) { R.y = h; return crash(R, 'KANTE GETROFFEN!', ev); }
    land(R, ev);
  }
}

function stepCrash(R, I, dt, ev) {
  R.crashT += dt;
  R.v = Math.max(3, R.v - 6 * dt);
  R.s += R.v * dt;
  // in der Wand gestürzt: hinunterrutschen
  if (wallHeight(R.s) > 0.05 && Math.abs(R.x) > PIPE.flat - 0.6) R.x -= Math.sign(R.x) * (2 + 5 * Math.min(1, R.crashT)) * Math.cos(wallTilt(R.x, wallHeight(R.s))) * dt;
  R.y = groundHeight(R.x, R.s);
  I.jump = false; I.turn = false;
  if (R.crashT > 1.5) {
    R.mode = 'ground'; R.v = 9; R.vy = (groundHeight(R.x, R.s + 0.2) - R.y) / 0.2 * 9; R.psi = PIPE.swing && pipeRun(R.s) ? -(Math.sign(R.x) || 1) * 0.6 : 0; R.spin = 0; R.flip = 0; R.groundT = 0;
    R.lastLip = null;
    ev.push({ type: 'recover', R });
  }
}

export function stepRider(R, I, dt, ev) {
  if (R.mode === 'ground') {
    for (const k of GRAB_KEYS) R.grabW[k] *= Math.max(0, 1 - 12 * dt);
    stepGround(R, I, dt, ev);
  } else if (R.mode === 'air') stepAir(R, I, dt, ev);
  else if (R.mode === 'rail') stepRail(R, I, dt, ev);
  else stepCrash(R, I, dt, ev);
  I.flip = 0;
  if (!R.done && R.s >= FINISH && R.mode !== 'air') {
    if (R.mode === 'rail') endRail(R, ev);
    R.done = true;
    if (R.mode === 'rail') R.mode = 'ground';
    ev.push({ type: 'finish', R });
  }
}

// ---------------------------------------------------------------------
// Bot-Steuerung. skill 0..1
// ---------------------------------------------------------------------
function nextFeature(R) {
  let best = null, bestD = Infinity;
  for (const k of KICKERS) {
    const d = k.s - R.s;
    // bei zwei Kickern nebeneinander nimmt ein guter Bot den großen
    const score = d - k.h * (R.skill > 0.8 ? 2 : 0) + Math.abs(k.x - R.x) * (R.skill > 0.8 ? 0 : 0.5);
    if (d > 0 && score < bestD) { bestD = score; best = { x: k.x, s: k.s, kicker: k }; }
  }
  for (const r of RAILS) {
    const d = r.s0 - R.s;
    if (d > 0 && d < bestD - 10) { bestD = d; best = { x: r.x, s: r.s0 }; }
  }
  return best;
}

export function botInput(R, I, random = Math.random) {
  const sk = R.skill;
  I.grab = null; I.y = 0; I.x = 0;
  if (R.mode === 'ground') {
    const run = pipeRun(R.s);
    // Seitenwände: manche Bots nehmen sie mit, in der Halfpipe alle
    if (run && R.wallRun !== run) { R.wallRun = run; R.wallGo = !!PIPE.swing || random() < 0.25 + sk * 0.4; }
    if (run && R.wallGo && (PIPE.swing || R.s < run.s1 - 34)) {
      const dir = Math.abs(R.psi) > 0.12 ? Math.sign(R.psi) : R.lane < 0 ? -1 : 1;
      if (Math.abs(R.x) < PIPE.flat + 1.5) I.x = clamp((dir * (0.86 + 0.2 * sk) - R.psi) * 4, -1, 1);
      const eta = R.popT > 0 ? null : nextLip(R);
      if (eta === null) R.popAt = R.popT > 0 ? R.popAt : 0;
      else if (!R.popAt) R.popAt = random() < 0.4 + sk * 0.55 ? 0.05 + random() * (0.08 + (1 - sk) * 0.35) : -1;
      else if (R.popAt > 0 && eta <= R.popAt) { I.jump = true; R.popAt = -1; }
      return;
    }
    const f = nextFeature(R);
    // jeder Bot hat seine eigene Spur, damit nicht alle übereinander fahren
    const room = f && f.kicker ? Math.max(0, f.kicker.w / 2 - 1.2) : 0;
    const tx = f ? f.x + clamp(R.lane, -room, room) : R.lane;
    const dist = f ? Math.max(8, f.s - R.s - 8) : 30;
    const wantPsi = clamp(Math.atan2(tx - R.x, dist), -0.6, 0.6);
    I.x = clamp((wantPsi - R.psi) * 4, -1, 1);
    const k = nextKicker(R.x, R.s);
    if (k && R.popT <= 0) {
      if (R.popFor !== k) {
        R.popFor = k;
        R.popAt = random() < 0.55 + sk * 0.45 ? 0.06 + random() * (0.1 + (1 - sk) * 0.3) : -1;
      }
      if (R.popAt > 0 && (k.s - R.s) / Math.max(R.v, 5) <= R.popAt) { I.jump = true; R.popAt = 0; }
    }
    return;
  }
  if (R.mode === 'rail') {
    I.x = sk > 0.7 ? 1 : 0;
    return;
  }
  if (R.mode !== 'air') return;
  if (!R.plan) {
    const sk = R.skill * (PIPE.swing && R.pipe ? 0.8 : 1);      // in der Halfpipe gibt es doppelt so viele Sprünge
    const air = predictAir(R);
    const room = air - 0.45;
    let flips = 0, half = 0;
    if (room > 1.0 && random() < sk * 0.55) flips = room > 2.0 && sk > 0.85 ? 2 : 1;
    if (room > 0.5) half = Math.floor(clamp((room - 0.15) * 7 / Math.PI, 0, 5) * (0.3 + 0.7 * sk) * random() + sk * 0.6);
    const slots = room > 0.35 ? Math.min(3, Math.floor(room / 0.45)) : 0;
    const order = ['method', 'tail', 'melon', 'indy'];
    if (sk < 0.85) order.sort(() => random() - 0.5);
    R.plan = {
      air, flips, dir: random() < 0.65 ? 1 : -1, half, spinDir: random() < 0.5 ? 1 : -1,
      grabs: order.slice(0, Math.round(slots * (0.35 + 0.65 * sk))),
      margin: random() < (1 - sk) * 0.2 ? -0.1 : 0.42 + (1 - sk) * 0.25,   // schwache Bots lassen manchmal zu spät los
    };
  }
  const p = R.plan, t = R.airT;
  if (p.half && Math.abs(R.spin) < p.half * Math.PI - 0.55 && t > 0.05) I.x = p.spinDir;
  if (p.flips && Math.abs(R.flip) < p.flips * TAU - 0.8 && t > 0.05) I.y = p.dir;
  const slot = Math.floor((t - 0.12) / 0.45);
  if (t > 0.12 && (t - 0.12) % 0.45 < 0.38 && slot < p.grabs.length && t < p.air - p.margin) I.grab = p.grabs[slot];
}
