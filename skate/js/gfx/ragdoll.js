// Gelenkpuppe für Stürze: 13 Punkte mit festen Abständen, Gelenkgrenzen, Reibung und etwas Muskelspannung.
// Der Körper streckt zuerst die Arme zum Boden, rollt ab, rutscht aus und bleibt liegen.
import { V, Q, DECK, axis, aim } from './body.js';
import { ray } from '../park.js';
import { clamp } from './noise.js';

const N = ['hipL', 'hipR', 'shL', 'shR', 'head', 'elL', 'elR', 'haL', 'haR', 'knL', 'knR', 'anL', 'anR'], I = Object.fromEntries(N.map((n, i) => [n, i]));
const RAD = [0.115, 0.115, 0.095, 0.095, 0.125, 0.05, 0.05, 0.045, 0.045, 0.065, 0.065, 0.075, 0.075], W = [0.45, 0.45, 0.55, 0.55, 0.9, 1.6, 1.6, 2.4, 2.4, 1, 1, 1.5, 1.5];
const BONE = { hipL: 'thighL', hipR: 'thighR', shL: 'uarmL', shR: 'uarmR', elL: 'farmL', elR: 'farmR', haL: 'handL', haR: 'handR', knL: 'shinL', knR: 'shinR', anL: 'footL', anR: 'footR' };
const a = V(), b = V(), c = V(), X = V(1, 0, 0);

export class Ragdoll {
  constructor() { this.p = N.map(() => V()); this.o = N.map(() => V()); this.hist = N.map(() => V()); this.front = V(1, 0, 0); this.spine = V(0, 1, 0); this.speed = 0; this.hit = 0; }
  read(body, out) { N.forEach((n, i) => { if (n === 'head') body.bone.head.localToWorld(out[i].set(0.02, 0.09, 0)); else body.bone[BONE[n]].getWorldPosition(out[i]); }); }
  start(body, vel, wall, squash, S) {
    this.body = body; this.read(body, this.p); this.acc = 0; this.t = 0; const P = this.p, L = body.len, d = (x, y) => P[I[x]].distanceTo(P[I[y]]), D = 1 / 120;
    this.links = []; const add = (x, y, l, k = 1) => this.links.push([I[x], I[y], l ?? d(x, y), k]);
    const J = body.J, r = (x, y) => J[x].distanceTo(J[y]);
    add('hipL', 'hipR', r('thighL', 'thighR')); add('shL', 'shR', r('uarmL', 'uarmR')); add('hipL', 'shL', r('thighL', 'uarmL'), 0.55); add('hipR', 'shR', r('thighR', 'uarmR'), 0.55); add('hipL', 'shR', r('thighL', 'uarmR'), 0.4); add('hipR', 'shL', r('thighR', 'uarmL'), 0.4);
    const hd = J.head.clone().add(V(0.02, 0.09, 0)); add('head', 'shL', hd.distanceTo(J.uarmL), 0.7); add('head', 'shR', hd.distanceTo(J.uarmR), 0.7); add('head', 'hipL', hd.distanceTo(J.thighL), 0.10); add('head', 'hipR', hd.distanceTo(J.thighR), 0.10);
    for (const s of ['L', 'R']) { add('sh' + s, 'el' + s, L.uarm); add('el' + s, 'ha' + s, L.farm); add('hip' + s, 'kn' + s, L.thigh); add('kn' + s, 'an' + s, L.shin); }
    // Mindestabstände (Gelenke klappen nicht ganz zu, Gliedmaßen gehen nicht durch den Körper)
    this.mins = [['shL', 'haL', 0.20], ['shR', 'haR', 0.20], ['hipL', 'anL', 0.34], ['hipR', 'anR', 0.34], ['knL', 'knR', 0.15], ['anL', 'anR', 0.13], ['haL', 'haR', 0.10], ['head', 'haL', 0.17], ['head', 'haR', 0.17], ['head', 'knL', 0.25], ['head', 'knR', 0.25], ['elL', 'hipL', 0.16], ['elR', 'hipR', 0.16], ['haL', 'hipR', 0.15], ['haR', 'hipL', 0.15], ['shL', 'knL', 0.24], ['shR', 'knR', 0.24], ['elL', 'shR', 0.22], ['elR', 'shL', 0.22]].map(([x, y, l]) => [I[x], I[y], l]);
    // Anfangsgeschwindigkeit: Fahrt, dazu Kippen in Fahrtrichtung (die Füße bleiben hängen)
    const sp = vel.length(), dir = sp > 0.3 ? vel.clone().normalize() : V(1, 0, 0), tip = clamp(0.25 + sp * 0.06, 0.25, 0.85), y0 = P[I.anL].y, rnd = () => (Math.random() - 0.5);
    N.forEach((n, i) => { const h = clamp((P[i].y - y0) / 1.5, 0, 1.1), v = vel.clone(); if (wall) { const k = v.dot(wall); if (k < 0) v.addScaledVector(wall, -k * (h < 0.25 ? 1.25 : 0.55)); } else v.multiplyScalar(1 - tip * (1 - h) * (S.mode === 'ground' || vel.y > -2 ? 0.8 : 0.35)); v.y += h * 0.5 + (i > 4 ? rnd() * 0.5 : 0); v.addScaledVector(c.set(-dir.z, 0, dir.x), h * this.side(i) * 0.9 * (this.sgn ||= Math.random() < 0.5 ? 1 : -1)); this.o[i].copy(P[i]).addScaledVector(v, -D); });
    this.dir = dir; this.sgn = 0; this.touch = 0;
  }
  side(i) { return i === I.shL || i === I.haL || i === I.elL ? 1 : i === I.shR || i === I.haR || i === I.elR ? -0.4 : 0.2; }
  step(dt) { this.acc = Math.min(this.acc + dt, 0.1); while (this.acc >= 1 / 120) { this.acc -= 1 / 120; this.tick(1 / 120); } }
  tick(h) {
    const P = this.p, O = this.o; this.t += h; let sp = 0; this.hit *= 0.9;
    const mid = (x, y, out) => out.addVectors(P[I[x]], P[I[y]]).multiplyScalar(0.5), vel = V();
    const old = P.map((p) => p.clone());
    P.forEach((p, i) => { vel.subVectors(p, O[i]).multiplyScalar(0.9985); const m = vel.length(); if (m > 0.16) vel.multiplyScalar(0.16 / m); O[i].copy(p); p.add(vel); p.y -= 11.5 * h * h; });
    // ----- Muskeln -----
    const hipM = mid('hipL', 'hipR', V()), shM = mid('shL', 'shR', V()), chest = shM.clone(), v = shM.clone().sub(mid('shL', 'shR', a).clone().sub(a).add(V().addVectors(O[I.shL], O[I.shR]).multiplyScalar(0.5))).divideScalar(h), awake = clamp(1.25 - this.t * 0.55, 0.15, 1);
    const bz = a.subVectors(P[I.shR], P[I.shL]).normalize().clone(), by = b.subVectors(shM, hipM).normalize().clone(), fr = c.crossVectors(by, bz).normalize().clone(); this.front.copy(fr); this.spine.copy(by);
    const g = ray([chest.x, chest.y, chest.z], [0, -1, 0], 2.2), high = g ? g.d : 2.2;
    if (high > 0.28 && v.y < 1.5) for (const s of ['L', 'R']) { // Hände suchen den Boden vor der Brust
      const t = chest.clone().addScaledVector(V(v.x, 0, v.z).normalize(), 0.34).addScaledVector(bz, s === 'L' ? -0.24 : 0.24).addScaledVector(fr, 0.16); t.y = chest.y - Math.min(0.50, high); const q = I['ha' + s]; P[q].addScaledVector(a.subVectors(t, P[q]), 0.055 * awake); P[I['el' + s]].addScaledVector(fr, -0.0006 * awake); }
    for (const s of ['L', 'R']) { // lockere Beugung der Beine und Arme; Knie nur nach vorn, Ellbogen nur nach hinten
      const H = P[I['hip' + s]], K = P[I['kn' + s]], A = P[I['an' + s]], len = this.body.len.thigh + this.body.len.shin; a.subVectors(A, H); const l = a.length(), want = len * (high > 0.5 ? 0.70 : 0.82); a.multiplyScalar((want - l) / l * 0.02 * awake); A.add(a); H.addScaledVector(a, -0.3);
      const m = b.addVectors(H, A).multiplyScalar(0.5), k = c.subVectors(K, m).dot(fr); if (k < 0.03) { K.addScaledVector(fr, (0.03 - k) * 0.25); A.addScaledVector(fr, -(0.03 - k) * 0.08); }
      const S = P[I['sh' + s]], E = P[I['el' + s]], U = P[I['ha' + s]], m2 = b.addVectors(S, U).multiplyScalar(0.5), e = c.subVectors(E, m2).dot(fr); if (e > 0.02) E.addScaledVector(fr, -(e - 0.02) * 0.2);
      // Beine nicht durch den Rücken, Spagat begrenzen
      const back = a.subVectors(K, H).dot(fr); if (back < -0.16) K.addScaledVector(fr, (-0.16 - back) * 0.3);
    }
    const nod = a.subVectors(P[I.head], shM).dot(fr); P[I.head].addScaledVector(fr, clamp(0.03 - nod, -0.05, 0.05) * 0.2);           // Kinn zur Brust
    // ----- Abstände -----
    for (let it = 0; it < 7; it++) {
      for (const [i, j, l, k] of this.links) { a.subVectors(P[j], P[i]); const d = a.length() || 1e-4, e = (d - l) / d * k, w = W[i] + W[j]; P[i].addScaledVector(a, e * W[i] / w); P[j].addScaledVector(a, -e * W[j] / w); }
      for (const [i, j, l] of this.mins) { a.subVectors(P[j], P[i]); const d = a.length() || 1e-4; if (d < l) { const e = (d - l) / d * 0.5, w = W[i] + W[j]; P[i].addScaledVector(a, e * W[i] / w); P[j].addScaledVector(a, -e * W[j] / w); } }
    }
    // ----- Park: Boden und Wände -----
    let contacts = 0;
    P.forEach((p, i) => {
      const o = old[i], r = RAD[i], m = a.subVectors(p, o), l = m.length();
      if (l > 1e-5) { const w = ray(o.toArray(), m.clone().divideScalar(l).toArray(), l + r * 0.6); if (w && w.wall) { b.set(...w.n); const d = p.clone().sub(c.set(...w.p)).dot(b); if (d < r) { p.addScaledVector(b, r - d); const vn = p.clone().sub(O[i]).dot(b); if (vn < 0) O[i].addScaledVector(b, vn * 1.1); } } }
      const top = Math.max(o.y, p.y) + 0.35, f = ray([p.x, top, p.z], [0, -1, 0], top - p.y + r + 0.02, { ground: true });
      if (f) { b.set(...f.n); c.set(p.x - f.p[0], p.y - f.p[1], p.z - f.p[2]); const d = c.dot(b); if (d < r) {
        contacts++; const vb = V().subVectors(p, O[i]), vn = vb.dot(b); p.addScaledVector(b, r - d); if (vn * 120 < -2.2) this.hit = Math.max(this.hit, -vn * 120 * (i < 5 ? 1 : 0.4));
        // Aufprall schluckt, Reibung bremst das Rutschen
        const t = vb.addScaledVector(b, -vn), tl = t.length(), fr2 = Math.min(1, ((r - d) * 0.50 + 0.00075) / (tl + 1e-6)) * (i > 6 && i < 9 ? 0.45 : 1); O[i].copy(p).addScaledVector(t, -(1 - fr2)); } }
      sp = Math.max(sp, p.distanceTo(O[i]) / h * (i < 5 ? 1 : 0.55));
    });
    this.contacts = contacts; this.speed += (sp - this.speed) * 0.12;
  }
  // Punkte -> Pose in Weltkoordinaten (Wurzel im Ursprung)
  pose(out, body) {
    const P = this.p, k = body.scale, J = body.J, fr = (l, r, lo, hi) => { const z = a.subVectors(P[I[r]], P[I[l]]).normalize().clone(), y0 = b.subVectors(hi, lo).clone(), x = c.crossVectors(y0, z).normalize().clone(), y = V().crossVectors(z, x); return aim(Q(), V(0, 1, 0), X, y, x); };
    const H = V().addVectors(P[I.hipL], P[I.hipR]).multiplyScalar(0.5), S = V().addVectors(P[I.shL], P[I.shR]).multiplyScalar(0.5); out.pel.copy(fr('hipL', 'hipR', H, S)); out.ch.copy(fr('shL', 'shR', H, S));
    const hip = H.clone().sub(a.addVectors(J.thighL, J.thighR).multiplyScalar(0.5).sub(J.pelvis).applyQuaternion(out.pel)); out.hip.set(hip.x / k, DECK + (hip.y - DECK) / k, hip.z / k);
    const up = a.subVectors(P[I.head], S).normalize().clone(), x = V(1, 0, 0).applyQuaternion(out.ch); aim(out.hd, V(0.06, 1, 0), X, up, x); const an = out.hd.angleTo(out.ch); if (an > 0.85) out.hd.slerp(out.ch, 1 - 0.85 / an);
    for (const [s, f] of [['L', 'F'], ['R', 'B']]) {
      const sh = P[I['sh' + s]], e = P[I['el' + s]], h = P[I['ha' + s]], K = P[I['kn' + s]], A = P[I['an' + s]], T = P[I['hip' + s]]; out['w' + f].subVectors(h, hip).divideScalar(k); out['e' + f].subVectors(e, a.addVectors(sh, h).multiplyScalar(0.5)).normalize(); out['k' + f].subVectors(K, a.addVectors(T, A).multiplyScalar(0.5)).normalize(); out['a' + f].copy(A).setY(A.y - (J.footL.y - body.J.footL.y));
      aim(out['f' + f], V().subVectors(J['foot' + s], J['shin' + s]), X, V().subVectors(A, K), out['k' + f]); out['f' + f].multiply(axis(V(0, 0, 1), -0.35)); out['h' + f].copy(out.ch);
    }
    out.bp.set(0, 0, 0); out.bq.identity();
  }
}
