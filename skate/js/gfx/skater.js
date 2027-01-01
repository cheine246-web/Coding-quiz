// Bewegungen des Skaters. Grundlage sind echte Bewegungsaufnahmen (models/moves.bin); Flips, Grabs und Grinds sind von
// Hand gesetzte Posen. Alles läuft durch gefederte Gelenke, damit Arme, Kopf und Oberkörper natürlich nachschwingen.
// Beim Sturz übernimmt eine Gelenkpuppe mit Muskelspannung (ragdoll.js), danach wird aufgestanden.
import * as THREE from '../../vendor/three.min.js';
import { Body, LOOKS, DATA, V, Q, CHANNELS, DECK, newPose, copyPose, mixPose, samplePose, clipLength, bodyQuat, axis } from './body.js';
import { ray, floorAt } from '../park.js';
import { recover, PUSH } from '../sim.js';
import { SUN_DIR } from './sky.js';
import { Ragdoll } from './ragdoll.js';
import { clamp, lerp } from './noise.js';

const { PI, abs, min, max, sin, cos, sign } = Math, RAD = PI / 180;
const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ANK = 0.0;
// Fußplätze auf dem Board [quer, längs, Drehung]
const SLOT = { F: [-0.035, -0.185, 24], B: [-0.035, 0.235, 4] };

// hip, pel/ch [Drehung zur Spitze, Vorbeugen, Seitneigung]. Arme: entweder A* = [Oberarm vor/hoch/außen, Unterarm vor/hoch/außen]
// gegenüber dem Brustkorb (Ellbogen immer gebeugt) oder h* = Handgelenk relativ zur Hüfte für die greifende Hand
const HAND = {
  air:    { hip: [-0.13, 0.69, 0.04], pel: [14, 32, 0], ch: [30, 38, -4], AF: [0.29, -0.62, 0.68, 0.78, 0.10, 0.22], AB: [-0.06, -0.55, 0.76, 0.58, 0.22, 0.34] },
  tuck:   { hip: [-0.14, 0.66, 0.03], pel: [12, 38, 0], ch: [22, 48, 0], AF: [0.42, -0.72, 0.53, 0.90, -0.02, 0.17], AB: [0.16, -0.70, 0.64, 0.76, 0.14, 0.26] },
  reach:  { hip: [-0.09, 0.87, 0.03], pel: [14, 18, 0], ch: [28, 24, 0], AF: [0.26, -0.72, 0.61, 0.71, -0.18, 0.23], AB: [-0.01, -0.66, 0.69, 0.56, -0.05, 0.34] },
  spinF:  { hip: [-0.10, 0.74, 0.03], pel: [-4, 26, 0], ch: [-16, 30, -4], AF: [0.66, -0.62, 0.32, 0.55, 0.02, -0.58], AB: [-0.34, -0.55, 0.68, 0.34, 0.10, 0.44] },     // Brust dreht nach hinten
  spinB:  { hip: [-0.10, 0.74, 0.03], pel: [26, 26, 0], ch: [44, 28, 4], AF: [-0.34, -0.55, 0.68, 0.34, 0.12, 0.34], AB: [0.66, -0.62, 0.32, 0.55, 0.02, -0.58] },
  indy:   { hip: [-0.14, 0.66, 0.02], pel: [12, 50, 0], ch: [24, 74, 8], AF: [-0.12, 0.02, 0.95, 0.20, 0.66, 0.50], hB: [0.34, -0.30, 0.04], roll: 0.10 },
  melon:  { hip: [-0.02, 0.66, 0.00], pel: [26, 30, 0], ch: [46, 54, -20], hF: [-0.14, -0.26, -0.10], AB: [0.10, 0.10, 0.95, 0.25, 0.68, 0.45], roll: -0.24 },
  nose:   { hip: [-0.12, 0.66, -0.02], pel: [26, 42, -10], ch: [52, 62, -24], hF: [0.16, -0.24, -0.46], AB: [-0.05, 0.20, 0.95, 0.20, 0.66, 0.48], nose: 0.34 },
  tail:   { hip: [-0.10, 0.68, 0.06], pel: [4, 38, 12], ch: [6, 54, 30], AF: [0.00, 0.20, 0.95, 0.25, 0.66, 0.45], hB: [0.10, -0.24, 0.46], nose: -0.30 },
  method: { hip: [0.16, 0.76, 0.00], pel: [20, -14, 0], ch: [44, -12, -26], hF: [-0.36, -0.10, -0.14], AB: [-0.18, 0.42, 0.86, 0.12, 0.84, 0.30], bx: -0.30, by: 0.34, roll: -1.05 },
  stale:  { hip: [-0.02, 0.66, 0.02], pel: [2, 34, 0], ch: [-14, 52, 20], AF: [0.10, 0.06, 0.95, 0.30, 0.62, 0.45], hB: [-0.16, -0.26, 0.12], roll: -0.16 },
  japan:  { hip: [0.10, 0.74, 0.00], pel: [26, 4, 0], ch: [50, 8, -20], hF: [0.26, -0.22, -0.16], AB: [-0.15, 0.42, 0.86, 0.15, 0.82, 0.30], bx: -0.26, by: 0.26, roll: -0.62 },
  mute:   { hip: [-0.14, 0.66, 0.00], pel: [20, 48, 0], ch: [40, 72, -10], hF: [0.34, -0.30, -0.10], AB: [-0.10, 0.10, 0.95, 0.20, 0.68, 0.45], roll: 0.12 },
  airwalk:{ hip: [-0.06, 0.84, 0.00], pel: [20, 12, 0], ch: [44, 22, -14], hF: [0.12, -0.22, -0.52], AB: [-0.05, 0.25, 0.93, 0.20, 0.70, 0.42], nose: 0.20, by: 0.08 },
  christ: { hip: [0.00, 1.02, 0.00], pel: [6, 0, 0], ch: [6, -4, 0], AF: [0.00, 0.10, 0.99, 0.12, 0.10, 0.95], hB: [0.20, 0.44, 0.60] },
  flip:   { hip: [-0.12, 0.72, 0.02], pel: [10, 48, 0], ch: [14, 60, 0], AF: [0.55, -0.74, 0.34, 0.70, -0.25, -0.20], AB: [0.55, -0.74, 0.34, 0.70, -0.25, -0.20] },
  grind:  { hip: [-0.13, 0.72, 0.03], pel: [14, 30, 0], ch: [32, 36, -3], AF: [0.26, -0.42, 0.81, 0.68, 0.22, 0.26], AB: [-0.08, -0.36, 0.85, 0.51, 0.38, 0.35] },
  noseW:  { hip: [-0.08, 0.80, -0.13], pel: [14, 22, -6], ch: [28, 30, -10], AF: [0.24, -0.40, 0.85, 0.61, 0.32, 0.28], AB: [0.04, -0.60, 0.79, 0.61, 0.10, 0.39] },
  tailW:  { hip: [-0.08, 0.80, 0.16], pel: [6, 22, 6], ch: [14, 28, 10], AF: [0.26, -0.62, 0.77, 0.66, 0.08, 0.29], AB: [0.06, -0.42, 0.86, 0.58, 0.34, 0.35] },
  slide:  { hip: [-0.15, 0.69, 0.02], pel: [10, 36, 0], ch: [26, 46, -3], AF: [0.38, -0.52, 0.74, 0.80, 0.12, 0.21], AB: [-0.01, -0.28, 0.87, 0.46, 0.48, 0.34] },
  brake:  { hip: [-0.10, 0.84, 0.16], pel: [6, 22, 8], ch: [18, 22, 12], AF: [0.28, -0.66, 0.64, 0.74, -0.08, 0.21], AB: [0.06, -0.66, 0.68, 0.64, -0.05, 0.32], nose: 0.20 },
  invert: { hip: [-0.02, 0.94, 0.00], pel: [10, 4, 0], ch: [16, 6, 10], hF: [0.10, -0.20, -0.20], hB: [0.10, 1.00, 0.16] },
  stall:  { hip: [-0.16, 0.70, 0.02], pel: [10, 36, 0], ch: [20, 48, 0], AF: [0.28, -0.36, 0.83, 0.66, 0.26, 0.26], AB: [0.06, -0.34, 0.85, 0.58, 0.32, 0.34] },
};
// Arm aus Richtungen: liefert Handgelenk (relativ zur Hüfte) und Ellbogenrichtung
function setArm(p, i, A) {
  const J = DATA.models.m.J, s = i ? 'R' : 'L', f = i ? 'B' : 'F', z = i ? 1 : -1, q = (t) => Q().copy(p.pel).slerp(p.ch, t), d = (a, b) => J[b].clone().sub(J[a]);
  const sh = d('pelvis', 'spine1').applyQuaternion(p.pel).add(d('spine1', 'spine2').applyQuaternion(q(0.35))).add(d('spine2', 'chest').applyQuaternion(q(0.7))).add(d('chest', 'uarm' + s).applyQuaternion(p.ch));
  const u = V(A[0], A[1], A[2] * z).normalize().applyQuaternion(p.ch), v = V(A[3], A[4], A[5] * z).normalize().applyQuaternion(p.ch), l1 = d('uarm' + s, 'farm' + s).length(), l2 = d('farm' + s, 'hand' + s).length();
  const e = sh.clone().addScaledVector(u, l1), w = e.clone().addScaledVector(v, l2); p['w' + f].copy(w); p['e' + f].copy(e).sub(sh.add(w).multiplyScalar(0.5)).normalize();
}
// Greifpunkt am Board [quer, längs] und Hand (0 = vorn)
const GRIP = { indy: [0.104, 0.03, 1], melon: [-0.104, -0.02, 0], nose: [0.02, -0.395, 0], tail: [0.02, 0.395, 1], method: [-0.104, -0.02, 0], stale: [-0.104, 0.05, 1], japan: [0.104, -0.06, 0], mute: [0.104, -0.06, 0], airwalk: [0.0, -0.395, 0], invert: [-0.104, -0.02, 0] };
const SPRING = { hip: [190, 25], pel: [170, 24], ch: [130, 18.5], hd: [170, 24], wF: [92, 13], wB: [100, 14], eF: [130, 20], eB: [130, 20], hF: [140, 20], hB: [140, 20], aF: [900, 56], aB: [900, 56], kF: [300, 32], kB: [300, 32], fF: [700, 50], fB: [700, 50] };
// Weg des Schubfußes: [Zeit, quer, hoch, längs] – Knöchel über dem Boden
const STEP = [[0, -0.035, 0.187, 0.235], [0.08, 0.05, 0.30, 0.18], [0.15, 0.17, 0.22, -0.02], [0.20, 0.205, 0.084, -0.14], [0.27, 0.205, 0.078, 0.10], [0.36, 0.205, 0.092, 0.42], [0.43, 0.20, 0.14, 0.64], [0.50, 0.17, 0.24, 0.74], [0.60, 0.10, 0.35, 0.60], [0.70, 0.01, 0.33, 0.38], [0.80, -0.035, 0.225, 0.25], [0.86, -0.035, 0.187, 0.235], [9, -0.035, 0.187, 0.235]];
function track(K, t, out) { let i = 0; while (i < K.length - 2 && K[i + 1][0] <= t) i++; const a = K[max(0, i - 1)], b = K[i], c = K[i + 1], d = K[min(K.length - 2, i + 2)], u = clamp((t - b[0]) / (c[0] - b[0]), 0, 1), f = (n) => { const m0 = (c[n] - a[n]) / max(0.01, c[0] - a[0]) * (c[0] - b[0]) * (i ? 1 : 0), m1 = (d[n] - b[n]) / max(0.01, d[0] - b[0]) * (c[0] - b[0]), u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * b[n] + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * c[n] + (u3 - u2) * m1; }; return out.set(f(1), f(2), f(3)); }
const POS = {};
function library() {
  if (POS.ride) return;
  const clip = (n, t = 0) => samplePose(newPose(), n, t);
  POS.ride = clip('duck', 0.14); POS.m_land = clip('ollie', 1.24); POS.turnA = clip('turnA', 0.42); POS.turnB = clip('turnA', 0.16);
  const el = { F: V(-0.55, -1, -0.55).normalize(), B: V(-0.55, -1, 0.55).normalize() };
  for (const [n, h] of Object.entries(HAND)) {
    const p = newPose(); p.hip.set(...h.hip); p.pel.copy(bodyQuat(h.pel)); p.ch.copy(bodyQuat(h.ch)); p.hd.copy(bodyQuat([h.ch[0] + 20, 10, 0])); if (h.hF) p.wF.set(...h.hF); if (h.hB) p.wB.set(...h.hB);
    p.eF.copy(el.F).applyQuaternion(Q().slerp(p.ch, 0.6)); p.eB.copy(el.B).applyQuaternion(Q().slerp(p.ch, 0.6)); if (h.AF) setArm(p, 0, h.AF); if (h.AB) setArm(p, 1, h.AB); p.hF.copy(p.ch); p.hB.copy(p.ch); p.kF.set(1, 0.1, -0.34).normalize(); p.kB.set(1, 0.1, 0.22).normalize();
    p.bp.set(h.bx || 0, h.by || 0, 0); p.bq.copy(axis(Z, h.roll || 0)).multiply(axis(X, h.nose || 0)); POS[n] = p;
  }
}
const qa = Q(), qb = Q(), qc = Q(), va = V(), vb = V(), vc = V();
const rotVec = (out, q) => { const s = q.w < 0 ? -1 : 1, w = clamp(q.w * s, -1, 1), a = 2 * Math.acos(w), k = a < 1e-4 ? 2 : a / Math.sqrt(1 - w * w); return out.set(q.x * s * k, q.y * s * k, q.z * s * k); };
const expo = (q, v, dt) => { const a = v.length() * dt; if (a < 1e-7) return q.identity(); return q.setFromAxisAngle(vc.copy(v).normalize(), a); };

export class Skater {
  constructor(look) {
    library(); this.look = look; this.body = new Body(LOOKS[look]); this.root = new THREE.Group(); this.tilt = new THREE.Group(); this.root.add(this.tilt); this.tilt.add(this.body.root);
    this.pose = copyPose(newPose(), POS.ride); this.t = newPose(); this.tmp = newPose(); this.vel = {}; for (const [k] of CHANNELS) this.vel[k] = V();
    this.q = Q(); this.p = V(); this.offQ = Q(); this.offP = V(); this.hard = null; this.squash = 0; this.squashV = 0; this.charge = 0; this.lean = 0; this.man = 0; this.flipW = 0; this.grindW = 0; this.boardQ = Q(); this.boardP = V(); this.boardAng = V(); this.phase = Math.random() * 9;
    this.popT = 9; this.style = 0; this.gripW = 0; this.gripK = null; this.feet = V(0, 0, 0); this.focus = V(); this.chest = V(); this.state = 'ride'; this.sunT = 0; this.sun = 1; this.sky = 1; this.prevV = V(); this.still = 0; this.feetOff = [0, 0]; this.wheel = 0; this.shadowN = V(0, 1, 0);
    this.rag = new Ragdoll(this.body); this.coastT = Math.random() * 2; this.carve = 0; this.pushes = 0; this.pushW = 0; this.flew = 0;
  }
  reset(S) { this.hard = null; this.state = 'ride'; this.offP.set(0, 0, 0); this.offQ.identity(); copyPose(this.pose, POS.ride); this.feetLock(this.pose, 0, 0); for (const k in this.vel) this.vel[k].set(0, 0, 0); this.squash = this.squashV = 0; this.body.grip[0].w = this.body.grip[1].w = 0; this.update(S, 0, 0, []); }

  // Füße auf dem Board festhalten; lift = abgehoben (Flip), spread = Füße auseinander
  feetLock(p, liftF, liftB, sF = 0, sB = 0) {
    const a = this.body.J.footL.y;
    for (const [f, lift, s] of [['F', liftF, sF], ['B', liftB, sB]]) {
      const [x, z, yaw] = SLOT[f], on = 1 - clamp(lift * 9, 0, 1);
      qa.identity().slerp(p.bq, on); va.set(x, DECK + 0.118 * 0 + a * 0 + this.ankleH(), z).applyQuaternion(qa); vb.copy(p.bp).multiplyScalar(on);
      const k = Math.max(0, abs(z) - 0.215); va.y += k * k * 1.15 + k * 0.07;
      p['a' + f].copy(va).add(vb); p['a' + f].y += lift; p['a' + f].x += s;
      p['f' + f].copy(qa).multiply(axis(Y, yaw * RAD)); if (lift > 0) p['f' + f].multiply(axis(Z, -lift * 1.6));
    }
  }
  ankleH() { return 0.0715 + ANK; }

  // ---------- Zielpose ----------
  target(S, dt, time) {
    const T = this.t, c = this.charge, P = POS; let liftF = 0, liftB = 0, sF = 0, sB = 0, lock = true, grab = null, arms = 1, bq = null;
    const wob = (f, k = 0) => sin(time * f + this.phase + k);
    if (S.mode === 'ground') {
      // Grundhaltung aus der Aufnahme „in die Hocke gehen“: je schneller, desto tiefer; die Arme hängen dabei locker mit
      const sp = clamp((S.v - 2) / 8, 0, 1), L = clamp(abs(this.lean) * 1.1, 0, 1), steep = smooth(0.95, 0.55, S.n[1]);
      const deep = clamp(0.15 + 0.13 * sp + 0.10 * steep + 0.05 * L + 0.012 * wob(1.7) + this.carve * 0.05, 0.1, 0.34) + 0.24 * smooth(0, 1, c); samplePose(T, 'duck', deep);
      this.coastT = (this.coastT + dt * 0.8) % (2 * clipLength('coast')); const cl = clipLength('coast'); samplePose(this.tmp, 'coast', this.coastT > cl ? 2 * cl - this.coastT : this.coastT); this.upper(T, this.tmp, 0.38 * (1 - c));
      const lean = this.lean * (S.stance ? -1 : 1); if (L > 0.01) this.upper(T, lean > 0 ? P.turnA : P.turnB, L * (0.45 + 0.25 * sp) * (1 - c * 0.7)); T.ch.premultiply(axis(Z, -0.10 * sp)); T.wF.x += 0.04 * sp; T.wB.x += 0.02 * sp;
      // Landung: die Arme kommen aus dem Flug herunter
      if (S.groundT < 0.5 && this.flew) { samplePose(this.tmp, 'ollie', 1.16 + S.groundT * 0.25); this.upper(T, this.tmp, (1 - smooth(0.05, 0.5, S.groundT)) * 0.6 * this.flew); }
      if (this.brakeW > 0.01) { mixPose(T, T, P.brake, this.brakeW); }
      if (S.manual) { const m = S.manual, w = m.nose ? P.noseW : P.tailW, b = clamp(m.bal, -1, 1); mixPose(T, T, w, this.man); const a = (m.nose ? -1 : 1) * (0.20 + b * 0.10 * (m.nose ? 1 : 1)) * this.man; bq = axis(X, a); const zc = (m.nose ? -1 : 1) * 0.215; va.set(0, 0.0265, zc); vb.copy(va).applyQuaternion(bq); T.bp.copy(va).sub(vb); this.sway(T, b * (m.nose ? -1 : 1), time, 0.9); T.hip.z += -b * 0.08; }
      if (S.pushN && !S.held) {
        const t = S.pushT, first = S.pushN === 1; samplePose(this.tmp, this.pushes % 2 ? 'push2' : 'push', t); const w = first ? smooth(0, 0.12, t) * (1 - smooth(0.72, 0.90, t)) : 1 - smooth(0.72, 0.90, t); mixPose(T, T, this.tmp, w); T.hip.y -= 0.035 * w; T.hip.x += 0.03 * w; T.ch.premultiply(axis(Z, -0.10 * w)); lock = false; this.pushW = w; }
      else this.pushW = 0;
      // kleine Gewichtsverlagerungen, niemand steht still
      const m = (1 - c) * (1 - L * 0.5) * (1 - this.pushW); T.hip.y += 0.010 * wob(1.9) * m; T.hip.z += 0.014 * wob(1.3, 2) * m; T.ch.multiply(axis(X, 0.025 * wob(1.5, 3) * m));
    } else if (S.mode === 'air') {
      const h = this.popT, left = S._left ?? 1, vert = !!S.vert; copyPose(T, vert ? P.tuck : P.air);
      const tot = max(0.35, S.airT + left), rec = S.ollied && !vert ? 1 : 0;
      if (vert) mixPose(T, T, P.air, 0.4);
      if (rec) { // echter Ollie aus der Aufnahme: Abdruck, Arme hoch, Scheitel, Landung – auf die Flugdauer gestreckt
        const q = S.airT, t = q < 0.22 ? 0.72 + q : q > tot - 0.16 ? 1.12 + (q - tot + 0.16) * 0.75 : 0.94 + 0.18 * (q - 0.22) / max(0.05, tot - 0.38), k = [0.85, 0.6, 0.72][this.style % 3]; samplePose(this.tmp, 'ollie', t);
        this.tmp.wF.y = min(this.tmp.wF.y, 0.56); mixPose(T, T, this.tmp, k * (1 - smooth(0.16, 0.42, q) * (0.68 - 0.3 * smooth(tot - 0.24, tot, q)))); T.hip.y = lerp(T.hip.y, P.air.hip.y, smooth(0.1, 0.3, q) * 0.6); }
      const sp = clamp((abs(S.spinW) - 2) / 4, 0, 1), dir = S.spinW * (S.stance ? 1 : 1) > 0; if (sp > 0) mixPose(T, T, dir ? P.spinF : P.spinB, sp * 0.8);
      if (S.back && S.back.dir) mixPose(T, T, P.flip, smooth(0, 0.18, S.back.t / S.back.T) * (1 - smooth(0.74, 0.96, S.back.t / S.back.T)));
      // Ollie: Tail knallt auf den Boden, Spitze steigt, vorderer Fuß zieht hoch, dann wird das Board waagerecht
      if (rec && h < 0.30) T.hip.y += 0.10 * (1 - smooth(0.06, 0.28, h));
      T.bp.set(0, 0, 0); T.bq.identity();
      if (S.grab) { grab = S.grab.id; const w = smooth(0.05, 0.85, S.grabW), g = P[grab] || P.indy; mixPose(T, T, g, w); if (grab === 'airwalk') { liftF = 0.02 * w; sF = -0.05 * w; liftB = 0.04 * w; sB = 0.10 * w; } if (grab === 'christ') { lock = false; this.christ(T, w); } }
      // Flugbogen: Knie ziehen bis zum Scheitel an, danach öffnet sich der Körper wieder, Arme sinken
      if (!S.back) { const q = S.airT / tot, a = sin(PI * clamp(q, 0, 1)); T.hip.y -= 0.09 * a * (vert ? 0.5 : 1); if (!S.grab) { const d = (q - 0.45) * 2; T.wF.y += 0.05 * a + 0.05 * d; T.wB.y += 0.07 * a - 0.03 * d; T.wF.x += 0.05 * a; T.ch.premultiply(axis(Z, -0.14 * a)); T.ch.premultiply(axis(Y, (this.style % 2 ? 1 : -1) * 0.22 * a)); } }
      if (left < 0.34) mixPose(T, T, P.reach, smooth(0.34, 0.10, left) * (1 - S.grabW) * (S.back ? 0.3 : 1) * (rec ? 0.5 : 1));
      if (S.ollied && !vert) { const a = 0.62 * smooth(0, 0.09, h) * (1 - smooth(0.12, 0.34, h)); if (a > 0.001) { bq = T.bq.clone().multiply(axis(X, a)); T.bp.y += 0.235 * sin(a) * 0.9; } }
      if (S.flip) {
        const F = S.flip, q = clamp(F.t / F.T.dur, 0, 1), up = sin(PI * clamp(q * 1.06, 0, 1)), R = F.T, flick = smooth(0, 0.16, q) * (1 - smooth(0.30, 0.62, q)), rol = R.roll || 0;
        liftF = 0.25 * up; liftB = 0.22 * up; sF = -sign(rol || 0) * 0.13 * flick * (rol ? 1 : 0); sB = (R.yaw ? sign(R.yaw) * 0.10 * flick : 0); T.hip.y += 0.02 * up; T.hip.x -= 0.03 * up; T.ch.premultiply(axis(Z, -0.20 * up)); T.bp.y -= 0.02 * up; if (R.pitch) { liftF = 0.26 * up; liftB = 0.05 * up; }
        T.aFz = -0.07 * flick;
      } else T.aFz = 0;
      if (!S.grab && !S.back) { T.wF.y += 0.025 * wob(5.2); T.wB.y -= 0.025 * wob(4.7); T.wF.x += 0.02 * wob(4.1, 2); }
    } else if (S.mode === 'grind') {
      const g = S.grind, G = g.T; copyPose(T, G.slide ? P.slide : (G.off || 0) > 0 ? P.noseW : (G.off || 0) < 0 ? P.tailW : P.grind); mixPose(T, T, P.m_land, 0.2); this.sway(T, g.bal, time, 1);
      bq = axis(X, (G.pitch || 0) * RAD).premultiply(axis(Z, ((G.roll || 0) + g.bal * 5) * RAD)); va.set(0, G.slide ? DECK - 0.0115 : 0.021, -(G.off || 0)).applyQuaternion(bq); T.bp.copy(va).negate(); T.hip.add(va.set(T.bp.x, T.bp.y * 0.7, T.bp.z * 0.55));
    } else if (S.mode === 'lip') {
      const l = S.lip, id = l.id; if (id === 'invert') { copyPose(T, P.invert); grab = 'invert'; T.bp.set(0, 0, 0); T.bq.identity(); this.sway(T, l.bal * 0.5, time, 0.4); }
      else { copyPose(T, P.stall); this.sway(T, l.bal, time, 1); const o = id === 'nose' ? 0.215 : id === 'tail' ? -0.215 : 0, a = id === 'nose' ? -0.42 : id === 'tail' ? 0.42 : 0; bq = axis(X, a); va.set(0, 0.021, -o).applyQuaternion(bq); T.bp.copy(va).negate(); T.hip.add(va.set(0, T.bp.y * 0.6, T.bp.z * 0.6)); }
    }
    if (bq) T.bq.copy(bq);
    // Board glättet seine Lage selbst; Flips drehen obendrauf
    const k = 1 - Math.exp(-dt * (S.mode === 'air' ? 26 : 22)); this.boardP.lerp(T.bp, k); this.boardQ.slerp(T.bq, k); T.bp.copy(this.boardP); T.bq.copy(this.boardQ);
    if (lock) { this.feetLock(T, liftF, liftB, sF, sB); if (T.aFz) T.aF.z += T.aFz; }
    else if (S.pushN) { // vorderer Fuß dreht nach vorn, hinterer setzt neben ihm auf, zieht durch und schwingt zurück aufs Board
      const t = S.pushT, w = this.pushW, qF = T.fF.clone(), qB = T.fB.clone(); this.feetLock(T, 0, 0); T.fF.slerp(qF, w * 0.9); track(STEP, t, va); const on = smooth(0, 0.07, t) * (1 - smooth(0.78, 0.86, t)), k = S.pushN > 1 && t < 0.3 ? 1 : on; T.aB.lerp(va, k); T.fB.slerp(qB, k * (1 - smooth(0.62, 0.80, t))); }
    this.grab = grab; return T;
  }
  // nur Oberkörper und Arme aus einer anderen Pose übernehmen
  upper(T, A, w) { for (const k of ['pel', 'ch', 'hF', 'hB']) T[k].slerp(A[k], k === 'pel' ? w * 0.5 : w); for (const k of ['wF', 'wB', 'eF', 'eB']) T[k].lerp(A[k], w); }
  sway(T, b, time, k) { // Balancieren: Hüfte weicht aus, Oberkörper hält dagegen, die Arme rudern gegenläufig und nie gleichzeitig
    const p = this.phase, j = sin(time * 6.1 + p) * 0.55 + sin(time * 9.7 + p * 2) * 0.3 + sin(time * 2.7 + p) * 0.45, j2 = sin(time * 4.9 + p * 3) * 0.6 + sin(time * 8.3) * 0.4, n = 0.30 + abs(b) * 0.9;
    T.ch.premultiply(axis(Z, (b * 0.30 + j * 0.05 * n) * k)).premultiply(axis(Y, j2 * 0.14 * n * k)); T.ch.multiply(axis(X, j * 0.16 * n * k)); T.pel.premultiply(axis(Z, b * 0.12 * k)); T.hip.x += (b * 0.05 + j2 * 0.02 * n) * k; T.hip.y += j2 * 0.02 * n * k;
    T.wF.y += (-b * 0.10 + j * 0.17 * n) * k; T.wB.y += (-b * 0.06 - j * 0.15 * n) * k; T.wF.x += (-b * 0.16 + j2 * 0.10 * n) * k; T.wB.x += (-b * 0.16 - j2 * 0.12 * n) * k; T.wF.z += j2 * 0.05 * n * k; T.wB.z += j * 0.06 * n * k;
  }
  christ(T, w) { T.hip.lerp(va.set(0, 1.0, 0), w); this.feetLock(T, 0, 0); T.aF.lerp(va.set(0, 0.20, -0.05), w); T.aB.lerp(va.set(0, 0.20, 0.07), w); T.bp.lerp(va.set(0.10, 1.50, 0.66), w); T.bq.slerp(axis(X, 1.45), w); }

  // ---------- Ablauf je Bild ----------
  update(S, dt, time, ev) {
    const b = this.body;
    for (const e of ev) {
      if (e.S !== S) continue;
      if (e.type === 'air') { this.popT = e.pop || S.ollied ? 0 : 9; this.style++; this.vel.wF.y += 1.2; this.vel.wB.y += 1.0; if (S.ollied) this.squashV -= 0.9; }
      if (e.type === 'push') this.pushes++;
      if (e.type === 'land') { this.flew = clamp(e.airT / 0.5, 0, 1); const h = clamp(e.impact * 0.30, 0.5, 3.0); this.squashV += h; this.vel.wF.y -= h * 1.1; this.vel.wB.y -= h * 0.9; this.vel.ch.z -= h * 0.9; }
      if (e.type === 'grind') { this.squashV += 1.3; this.vel.wF.y -= 1; this.vel.wB.y -= 1; }
      if (e.type === 'bail') this.fall(S, e);
    }
    this.popT += dt;
    if (this.state !== 'ride') { this.down(S, dt, time); return; }
    const ease = (a, to, s) => lerp(a, to, 1 - Math.exp(-dt * s)), ground = S.mode === 'ground';
    this.charge = ease(this.charge, S.held ? max(0.55, S.charge) : 0, S.held ? 13 : 16); this.lean = ease(this.lean, ground ? S.lean : 0, 8); this.man = ease(this.man, S.manual ? 1 : 0, 12); this.brakeW = ease(this.brakeW || 0, ground && S.brake > 0.3 ? 1 : 0, 9);
    // Kompression in Mulden und Übergängen
    va.set(...(ground ? S.f : S.vel)).multiplyScalar(ground ? S.v : 1); if (ground && this.wasGround && dt > 0) { vb.copy(va).sub(this.prevV); const g = vb.dot(vc.set(...S.n)); this.squashV += clamp(g * 0.16, -0.5, 0.6); } this.prevV.copy(va); this.wasGround = ground;
    const n = max(1, Math.ceil(dt / 0.011)), h = dt / n;
    for (let i = 0; i < n; i++) { this.squashV += (-this.squash * 105 - this.squashV * 14) * h; this.squash = clamp(this.squash + this.squashV * h, -0.07, 0.30); }

    // ----- Lage im Raum -----
    const up = va.set(...S.up).normalize().clone(), yawBoard = S.mode === 'grind' ? (S.grind.T.yaw || 0) * RAD : 0; let f = V(...(S.mode === 'air' ? S.h0 : S.f)); f.addScaledVector(up, -f.dot(up)).normalize();
    const turn = S.turn180 ? PI * smooth(0, 1, S.turn180) : 0, yaw = -(S.mode === 'air' ? S.yaw : 0) + S.stance * PI + turn + yawBoard * (S.stance ? -1 : 1);
    const right = vb.crossVectors(f, up).clone(), M = new THREE.Matrix4().makeBasis(right, up, f.clone().negate()); qb.setFromRotationMatrix(M).multiply(axis(Y, yaw)); const pos = V(...S.p);
    if (this.hard) { // Übergang ohne Ruck: Abweichung merken und abklingen lassen
      const jump = this.last.angleTo(qb), far = this.lastP.distanceTo(pos), v = (ground || S.mode === 'grind' ? S.v : V(...S.vel).length()) * dt;
      if (jump > 0.22 + abs(S.spinW) * dt * 1.5) { this.offQ.copy(this.hardQ).multiply(qc.copy(qb).invert()); } if (far > v + 0.05 && far < 2.2) this.offP.copy(this.hardP).sub(pos);
    }
    this.last = (this.last || Q()).copy(qb); this.lastP = (this.lastP || V()).copy(pos); this.hard = true;
    this.offQ.slerp(qc.identity(), 1 - Math.exp(-dt * 13)); this.offP.multiplyScalar(Math.exp(-dt * 14));
    this.root.quaternion.copy(this.offQ).multiply(qb); this.root.position.copy(pos).add(this.offP); this.hardQ = (this.hardQ || Q()).copy(this.root.quaternion); this.hardP = (this.hardP || V()).copy(this.root.position);
    // Kurvenlage und Saltodrehung um die Körpermitte
    const bank = -this.lean * clamp(0.10 + S.v * 0.026, 0.1, 0.40) * (S.stance ? -1 : 1), inv = S.mode === 'lip' && S.lip.id === 'invert'; this.inv = ease(this.inv || 0, inv ? 1 : 0, 9);
    const rot = S.back || S.flipRot ? (S.back && S.back.tilt ? S.flipRot : S.flipRot) * (S.stance ? -1 : 1) : 0, piv = 0.92;
    this.tilt.quaternion.copy(axis(X, rot + this.inv * PI)).multiply(axis(Z, bank)); this.tilt.position.set(0, piv, 0).sub(va.set(0, piv, 0).applyQuaternion(axis(X, rot + this.inv * PI))); this.tilt.position.y += this.inv * 0.12; if (S.mode === 'ground') this.tilt.position.y += abs(sin(bank)) * 0.03;

    // ----- Zielpose, Blick, Federn -----
    const T = this.target(S, dt, time); this.gaze(S, T, yaw); this.spring(T, dt, n, h, S);
    // Griff ans Board
    const g = this.grab && GRIP[this.grab] ? this.grab : null, W = this.grab === 'invert' ? this.inv : S.grabW; if (g && (this.gripK === g || this.gripW < 0.05)) this.gripK = g; this.gripW = ease(this.gripW, g && this.gripK === g ? smooth(0.3, 0.9, W) : 0, g ? 14 : 18);
    b.grip[0].w = b.grip[1].w = 0;
    const P = this.pose; P.bp.copy(T.bp); P.bq.copy(T.bq); this.out(P);
    if (this.gripK && this.gripW > 0.002) { const G = GRIP[this.gripK], o = b.grip[G[2]]; o.w = this.gripW; o.p.set(G[0] * 1.35, DECK + 0.02, G[1]).applyQuaternion(this.o.bq).add(this.o.bp); if (abs(G[0]) < 0.05) o.p.z += sign(G[1]) * 0.05; }
    if (this.inv > 0.3) { const o = b.grip[1]; o.w = smooth(0.3, 0.9, this.inv); o.p.set(0.05, 1.96, 0.10); }
    // Board dreht beim Flip unter den Füßen
    if (S.flip) { const F = S.flip, R = F.T, q = clamp(F.t / (R.dur * 0.90), 0, 1), e = q < 0.1 ? q * 0.6 : 0.06 + (q - 0.1) / 0.9 * 0.94, d = S.stance ? 1 : 1; qa.identity(); if (R.yaw) qa.multiply(axis(Y, R.yaw * 2 * PI * e * d)); if (R.tip) qa.multiply(axis(X, sin(PI * e) * R.tip)); if (R.roll) qa.multiply(axis(Z, R.roll * 2 * PI * e));
      if (R.pitch) { const a = R.pitch * 2 * PI * e; va.set(0.10, 0.10, 0.20); qa.copy(axis(X, a)); vb.set(0, DECK, 0.20); this.o.bp.add(vb).sub(vc.copy(vb).applyQuaternion(qa)); this.o.bq.multiply(qa); } else { vb.set(0, 0.095, 0); vc.copy(vb).applyQuaternion(qa); this.o.bp.add(vb.sub(vc).applyQuaternion(this.o.bq)); this.o.bq.multiply(qa); } }
    b.solve(this.o); this.finish(S, dt, time);
  }
  // Blick geht in Fahrtrichtung, vor der Landung zum Boden; der Kopf dreht höchstens 80 Grad gegen die Brust
  gaze(S, T, yaw) {
    const w = va; if (S.mode === 'air') { w.set(...S.vel); if (S.vert) { w.set(-S.vert.nh[0] * -0.4, -1.0, -S.vert.nh[2] * -0.4); w.addScaledVector(vb.set(...S.vel).setY(0), 0.12); } else w.y = w.y * 0.25 - (S._left < 0.5 ? 2.6 : 1.2); } else w.set(...S.f).setY(S.f[1] * 0.6 - (S.manual ? 0.12 : 0.16));
    if (S.mode === 'lip') w.set(S.lip.nh[0], -0.5, S.lip.nh[2]); w.normalize().applyQuaternion(qa.copy(this.root.quaternion).invert());
    const c = vb.set(1, 0, 0).applyQuaternion(T.ch), cy = Math.atan2(-c.z, c.x); let y = Math.atan2(-w.z, w.x) - cy; y -= 2 * PI * Math.round(y / (2 * PI)); if (S.mode === 'air' && abs(y) > 2.4) y = sign(y) * 0.9; y = clamp(y, -1.38, 1.38); const pitch = clamp(-Math.asin(clamp(w.y, -1, 1)), -0.4, 0.75);
    const look = bodyQuat([(cy + y) / RAD, pitch / RAD + 4, 0]); T.hd.slerp(look, S.pushN ? 0.72 : 0.85);
  }
  spring(T, dt, n, h, S, gain = 1) {
    const P = this.pose, flip = S && S.flip, quick = S && S.mode === 'air' ? 1.25 : 1;
    for (const [k, c] of CHANNELS) {
      let [K, D] = SPRING[k]; const v = this.vel[k], q0 = (S && S.pushN && this.pushW > 0.2) || gain > 1 ? 2.4 : quick; if (!/^[af][FB]$/.test(k)) { K *= q0 * q0; D *= q0; } else if (flip) { K *= 1.6; D *= 1.27; }
      for (let i = 0; i < n; i++) {
        if (c === 3) { vb.subVectors(T[k], P[k]); v.addScaledVector(vb, K * h).multiplyScalar(1 / (1 + D * h)); P[k].addScaledVector(v, h); }
        else { rotVec(vb, qa.copy(T[k]).multiply(qb.copy(P[k]).invert())); v.addScaledVector(vb, K * h).multiplyScalar(1 / (1 + D * h)); P[k].premultiply(expo(qa, v, h)).normalize(); }
      }
      if (/^[ek]/.test(k) && P[k].lengthSq() < 0.05) P[k].copy(T[k]);
    }
  }
  // Federung beim Aufprall: Hüfte sinkt, Oberkörper klappt nach vorn
  out(P) { const o = this.o ||= newPose(), d = this.squash; copyPose(o, P); o.hip.y -= d; o.hip.x -= d * 0.28; o.pel.premultiply(axis(Z, -d * 0.75)); o.ch.premultiply(axis(Z, -d * 1.55)); o.wF.y += d * 0.25; o.wB.y += d * 0.25; o.wF.x += d * 0.35; o.wB.x += d * 0.35;
    // Hände gehen am Körper vorbei, nicht hindurch
    for (const n of ['wF', 'wB']) { const w = o[n].applyQuaternion(qa.copy(o.pel).invert()), e = Math.hypot(w.x / 0.26, w.z / 0.29), k = smooth(-0.34, -0.16, w.y) * (1 - smooth(0.30, 0.46, w.y)); if (e < 1 && e > 0.05 && k > 0) { const f = 1 + (1 / e - 1) * k; w.x *= f; w.z *= f; } w.applyQuaternion(o.pel); } }
  finish(S, dt, time) {
    const b = this.body; b.wind.value.set(time % 100, clamp((S.mode === 'air' ? Math.hypot(...S.vel) : S.v) / 11, 0, 1.2), clamp(-this.squashV * 0.02, -0.03, 0.03), 0);
    this.wheel += (S.mode === 'ground' ? S.v : max(0, (this.wheelV || 0) * 0.985)) * dt / 0.0265; if (S.mode === 'ground') this.wheelV = S.v; b.board.userData.wheels.forEach((w) => { w.rotation.x = -this.wheel; });
    this.root.updateWorldMatrix(true, true); b.bone.pelvis.getWorldPosition(this.focus); b.bone.chest.getWorldPosition(this.chest); this.lightAt(dt);
  }
  // Sonne und Himmel am Ort des Skaters: Strahlen gegen den Park
  lightAt(dt) {
    this.sunT -= dt; if (this.sunT <= 0) { this.sunT = 0.05; let s = 0; const d = SUN_DIR.toArray(); for (const [o, y] of [[0, -0.5], [0, 0.1], [0.15, 0.5]]) if (!ray([this.focus.x + o, max(0.1, this.focus.y + y), this.focus.z], d, 30, { both: true })) s++; this.sunTo = s / 3; let k = 0; for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!ray(this.focus.toArray(), [x * 0.8, 0.6, z * 0.8], 5, { both: true })) k++; this.skyTo = 0.62 + 0.38 * k / 4; }
    const e = dt ? 1 - Math.exp(-dt * 14) : 1; this.sun = lerp(this.sun, this.sunTo, e); this.sky = lerp(this.sky, this.skyTo, e); this.body.light.value.set(this.sun, this.sky);
  }

  // ---------- Sturz ----------
  fall(S, e) {
    this.state = 'rag'; this.fallT = 0; this.restT = 0; this.root.updateWorldMatrix(true, true); this.tilt.updateWorldMatrix(true, true);
    this.rag.start(this.body, V(...e.vel), e.hit ? V(...e.hit) : null, this.squashV, S); const bd = this.body.board; bd.updateWorldMatrix(true, false); this.bw = { p: bd.getWorldPosition(V()), q: bd.getWorldQuaternion(Q()), v: V(...e.vel).multiplyScalar(e.hit ? -0.25 : 0.9).add(V((Math.random() - 0.5) * 2, 1.2 + Math.random(), (Math.random() - 0.5) * 2)), w: V((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 12) };
    this.squash = this.squashV = 0; this.grab = null; this.gripW = 0; this.hurry = 1;
  }
  flyBoard(dt) {
    const b = this.bw; if (!b) return; b.v.y -= 11.5 * dt; const o = b.p.clone(); b.p.addScaledVector(b.v, dt); b.q.premultiply(expo(qa, b.w, dt));
    const d = b.v.clone().multiplyScalar(dt), l = d.length(); if (l > 1e-5) { const w = ray([o.x, o.y + 0.12, o.z], d.clone().divideScalar(l).toArray(), l + 0.25); if (w && w.wall) { vb.set(...w.n); const k = b.v.dot(vb); if (k < 0) b.v.addScaledVector(vb, -1.4 * k); b.p.copy(o); } }
    const h = floorAt(b.p.x, b.p.y, b.p.z, 0.5);
    if (h && b.p.y < h.p[1] + 0.02) { const N = vb.set(...h.n); b.p.y = h.p[1]; const k = b.v.dot(N); this.boardHit = max(0, -k); if (k < 0) b.v.addScaledVector(N, -(k < -1.5 ? 1.38 : 1) * k); // auf die Rollen oder den Rücken legen
      const up = vc.set(0, 1, 0).applyQuaternion(b.q), s = up.dot(N) >= 0 ? 1 : -1, t = N.clone().multiplyScalar(s); qa.setFromUnitVectors(up, t); b.q.premultiply(qb.identity().slerp(qa, 1 - Math.exp(-dt * 16))); b.w.multiplyScalar(Math.exp(-dt * 9)); const roll = va.set(0, 0, 1).applyQuaternion(b.q), al = b.v.dot(roll), side = b.v.clone().addScaledVector(roll, -al).addScaledVector(N, -b.v.dot(N)); b.v.addScaledVector(side, -(1 - Math.exp(-dt * 6))); if (s < 0) { b.v.multiplyScalar(Math.exp(-dt * 3.5)); b.p.y += 0.0; } else b.v.multiplyScalar(Math.exp(-dt * 0.5)); this.flat = s < 0 ? 0.118 : 0; } else this.boardHit = 0;
  }
  boardWorld() { const b = this.bw, o = this.o ||= newPose(); this.tilt.updateWorldMatrix(true, false); const q = this.tilt.getWorldQuaternion(Q()).invert(); o.bq.copy(q).multiply(b.q); const up = vc.set(0, 1, 0).applyQuaternion(b.q).y < 0 ? this.flat || 0 : 0; o.bp.copy(b.p).setY(b.p.y + up); this.tilt.worldToLocal(o.bp); }
  down(S, dt, time) {
    const b = this.body; this.fallT += dt; const hold = this.fallT * 1; void hold;
    if (this.state === 'rag') {
      this.flyBoard(dt); this.rag.step(dt); this.root.position.set(0, 0, 0); this.root.quaternion.identity(); this.tilt.position.set(0, 0, 0); this.tilt.quaternion.identity();
      this.rag.pose(this.pose, b); const o = this.o ||= newPose(); copyPose(o, this.pose); this.boardWorld(); b.limp = true; b.solve(o); b.limp = false; this.finish(S, dt, time);
      this.restT = this.rag.speed < 0.9 ? this.restT + dt : 0;
      if ((this.restT > 0.16 && this.fallT > 0.8) || this.fallT > 2.0 || (this.hurry > 1 && this.fallT > 0.7 && this.rag.speed < 2.5)) { this.rise(S); copyPose(o, this.pose); this.boardWorld(); b.solve(o); this.finish(S, 0, time); }
      return;
    }
    // ----- Aufstehen -----
    this.riseT += dt * this.riseV * this.hurry; const L = clipLength(this.clip), T = this.t; samplePose(T, this.clip, this.riseT); this.flyBoard(dt);
    const w = smooth(L - 0.9, L - 0.05, this.riseT), n = max(1, Math.ceil(dt / 0.011)); // Gelände: Füße auf den Boden
    this.spring(T, dt, n, dt / n, null, 1); const P = this.pose; for (const f of ['aF', 'aB']) P[f].y = max(P[f].y, this.body.J.footL.y * 0.9);
    const o = this.o; copyPose(o, P);
    // Das Board rollt zurück unter die Füße
    if (w > 0) { const bp = this.bw.p; this.root.updateWorldMatrix(true, false); va.copy(this.root.position); bp.lerp(va, 1 - Math.exp(-dt * 7 * w)); this.bw.q.slerp(this.root.quaternion, 1 - Math.exp(-dt * 9 * w)); this.bw.v.multiplyScalar(0.8); this.bw.w.multiplyScalar(0.8); }
    this.boardWorld(); b.solve(o); this.finish(S, dt, time);
    if (this.riseT >= L) {
      const fw = va.set(0, 0, -1).applyQuaternion(this.root.quaternion), yaw = Math.atan2(-fw.z, fw.x), from = this.root.position.clone(); recover(S, from.toArray(), yaw); this.state = 'ride'; this.boardP.copy(o.bp); this.boardQ.copy(o.bq); this.hard = null; this.offP.copy(from).sub(va.set(...S.p)); if (this.offP.length() > 3) this.offP.set(0, 0, 0); this.offQ.identity(); this.body.grip[0].w = this.body.grip[1].w = 0;
      this.update(S, 0, time, []);
    }
  }
  rise(S) {
    const r = this.rag, P = this.pose, front = r.front.y < 0; this.clip = front ? 'upFront' : 'upBack'; this.riseV = front ? 2.3 : 2.5; this.riseT = 0; this.state = 'up';
    const T = samplePose(this.t, this.clip, 0), tor = V(0, 1, 0).applyQuaternion(T.ch).setY(0), cur = r.spine.clone().setY(0), a = Math.atan2(-cur.z, cur.x) - Math.atan2(-tor.z, tor.x), q = axis(Y, a), hip = V(P.hip.x, P.hip.y, P.hip.z), k = this.body.scale;
    const off = V(T.hip.x * k, 0, T.hip.z * k).applyQuaternion(q), fl = floorAt(hip.x, hip.y + 0.3, hip.z, 0.6); this.root.quaternion.copy(q); this.root.position.set(hip.x * k - off.x, fl ? fl.p[1] : 0, hip.z * k - off.z); const inv = q.clone().invert();
    // Pose der Puppe in das neue Bezugssystem umrechnen
    const w = V(hip.x * k, DECK + (P.hip.y - DECK) * k, hip.z * k).sub(this.root.position).applyQuaternion(inv); P.hip.set(w.x / k, DECK + (w.y - DECK) / k, w.z / k); for (const n of ['wF', 'wB', 'eF', 'eB', 'kF', 'kB']) P[n].applyQuaternion(inv); for (const n of ['aF', 'aB']) P[n].sub(this.root.position).applyQuaternion(inv); for (const n of ['pel', 'ch', 'hd', 'hF', 'hB', 'fF', 'fB']) P[n].premultiply(inv);
    for (const n in this.vel) this.vel[n].set(0, 0, 0);
  }
}
