// =====================================================================
// 3D-Darstellung (three.js): Berg, Kicker, Rails, Fahrer, Kamera, Schnee.
// Welt: x = quer, y = Höhe, z = -s (bergab nach vorn).
// =====================================================================
import * as THREE from '../vendor/three.min.js';
import { KICKERS, RAILS, HALF_WIDTH, FINISH, END, START, groundHeight, railHeight } from './track.js';
import { GRAB_KEYS } from './sim.js';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const mat = (color, o = {}) => new THREE.MeshLambertMaterial(Object.assign({ color }, o));

// ---------------------------------------------------------------------
// Gelände
// ---------------------------------------------------------------------
function buildTerrain(scene) {
  const xs = new Set(), ss = new Set();
  for (let x = -18; x <= 18; x += 1) xs.add(x);
  for (const x of [22, 27, 34, 44, 58, 76]) { xs.add(x); xs.add(-x); }
  for (let s = START - 20; s <= END; s += 1) ss.add(s);
  for (const k of KICKERS) {
    ss.add(k.s); ss.add(k.s + 0.03); ss.add(k.s - 0.35); ss.add(k.s - k.len);
    for (const d of [k.w / 2, k.w / 2 + 1.2]) { xs.add(k.x + d); xs.add(k.x - d); }
  }
  const X = [...xs].sort((a, b) => a - b), S = [...ss].sort((a, b) => a - b);
  const nx = X.length, ns = S.length;
  const pos = new Float32Array(nx * ns * 3), col = new Float32Array(nx * ns * 3);
  const c = new THREE.Color();
  const onKicker = (x, s, a, b) => KICKERS.some((k) => Math.abs(x - k.x) <= k.w / 2 + 0.01 && s >= k.s + a(k) && s <= k.s + b(k));
  for (let j = 0; j < ns; j++) {
    for (let i = 0; i < nx; i++) {
      const x = X[i], s = S[j], p = (j * nx + i) * 3;
      pos[p] = x; pos[p + 1] = groundHeight(x, s); pos[p + 2] = -s;
      c.setRGB(0.80, 0.85, 0.93, THREE.SRGBColorSpace);
      if (Math.abs(x) <= HALF_WIDTH) {
        if (Math.floor(x + 100) % 2 === 0) c.multiplyScalar(0.93);            // Pistenraupen-Rillen
        c.multiplyScalar(0.985 + rnd() * 0.03);
      } else c.setRGB(0.88, 0.92, 0.97, THREE.SRGBColorSpace);
      if (onKicker(x, s, (k) => -k.len, () => -0.36)) c.setRGB(0.70, 0.80, 0.95, THREE.SRGBColorSpace);
      if (onKicker(x, s, () => -0.36, () => 0.001)) c.setRGB(0.10, 0.45, 0.95, THREE.SRGBColorSpace);   // Absprungkante
      if (onKicker(x, s, (k) => k.table - 0.6, (k) => k.table + 0.6)) c.setRGB(0.93, 0.25, 0.30, THREE.SRGBColorSpace); // Knuckle
      if (s > FINISH - 0.6 && s < FINISH + 0.6 && Math.abs(x) <= HALF_WIDTH) c.setRGB(0.1, 0.1, 0.12, THREE.SRGBColorSpace);
      col[p] = c.r; col[p + 1] = c.g; col[p + 2] = c.b;
    }
  }
  const posA = new THREE.BufferAttribute(pos, 3), colA = new THREE.BufferAttribute(col, 3);
  const full = new THREE.BufferGeometry();
  full.setAttribute('position', posA);
  const all = [];
  for (let j = 0; j < ns - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, d = a + nx, e = d + 1;
      all.push(a, b, d, b, e, d);
    }
  }
  full.setIndex(all);
  full.computeVertexNormals();
  const norA = full.getAttribute('normal');
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const perRow = (nx - 1) * 6, chunk = 90;
  for (let j = 0; j < ns - 1; j += chunk) {
    const j1 = Math.min(ns - 1, j + chunk);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', posA); g.setAttribute('normal', norA); g.setAttribute('color', colA);
    g.setIndex(all.slice(j * perRow, j1 * perRow));
    const mid = (S[j] + S[j1]) / 2;
    g.boundingSphere = new THREE.Sphere(V(0, groundHeight(0, mid), -mid), Math.hypot(80, (S[j1] - S[j]) * 0.6) + 25);
    const m = new THREE.Mesh(g, material);
    m.receiveShadow = true;
    scene.add(m);
  }
}

function buildTrees(scene) {
  const spots = [];
  for (let s = START - 20; s < END; s += 2.6) {
    for (const side of [-1, 1]) {
      if (rnd() < 0.75) spots.push([side * (HALF_WIDTH + 5 + rnd() * 9), s + rnd() * 2, 0.8 + rnd() * 0.9]);
      if (rnd() < 0.55) spots.push([side * (HALF_WIDTH + 16 + rnd() * 26), s + rnd() * 2, 1 + rnd() * 1.3]);
    }
  }
  const cone = (r, h, y) => { const g = new THREE.ConeGeometry(r, h, 7); g.translate(0, y, 0); return g; };
  const layers = [
    [new THREE.CylinderGeometry(0.16, 0.24, 1.2, 5).translate(0, 0.6, 0), mat(0x5b3b28)],
    [cone(1.55, 2.4, 2.0), mat(0x1f5a3f, { flatShading: true })],
    [cone(1.15, 2.0, 3.3), mat(0x26694a, { flatShading: true })],
    [cone(0.55, 0.9, 4.25), mat(0xeef4ff, { flatShading: true })],
  ];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  // in Abschnitte teilen, damit weit entfernte Bäume nicht gezeichnet werden
  for (let a = START - 20; a < END + 20; a += 150) {
    const part = spots.filter((t) => t[1] >= a && t[1] < a + 150);
    if (!part.length) continue;
    for (const [geo, material] of layers) {
      const im = new THREE.InstancedMesh(geo, material, part.length);
      part.forEach(([x, s, k], i) => {
        m.compose(V(x, groundHeight(x, s) - 0.15, -s), q, V(k, k, k));
        im.setMatrixAt(i, m);
      });
      im.computeBoundingSphere();
      scene.add(im);
    }
  }
}

function banner(text, bg, fg) {
  return canvasTexture(1024, 160, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.font = 'italic 900 100px Arial Black, Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 6);
  });
}

function buildGate(scene, s, text, bg, fg) {
  const y = groundHeight(0, s), w = HALF_WIDTH - 3;
  const pole = mat(0x23232f);
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 7, 8), pole);
    m.position.set(side * w, y + 3.2, -s);
    scene.add(m);
  }
  const b = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, w * 2 * 160 / 1024), new THREE.MeshBasicMaterial({ map: banner(text, bg, fg), side: THREE.DoubleSide }));
  b.position.set(0, y + 6, -s);
  scene.add(b);
}

function buildProps(scene) {
  // Pfosten am Pistenrand + Fähnchen an den Kickern
  const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.3, 5);
  const orange = mat(0xff6a00), blue = mat(0x1768e8), flagMat = mat(0xffd23f, { side: THREE.DoubleSide });
  for (let s = 0; s < FINISH; s += 14) {
    for (const side of [-1, 1]) {
      const x = side * (HALF_WIDTH + 0.4);
      const p = new THREE.Mesh(postGeo, side < 0 ? orange : blue);
      p.position.set(x, groundHeight(x, s) + 0.6, -s);
      scene.add(p);
    }
  }
  const flagGeo = new THREE.BufferGeometry();
  flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1.1, -0.3, 0, 0, -0.6, 0], 3));
  flagGeo.computeVertexNormals();
  for (const k of KICKERS) {
    for (const side of [-1, 1]) {
      const x = k.x + side * (k.w / 2 + 0.3), y = groundHeight(k.x, k.s);
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.4, 5), orange);
      p.position.set(x, y + 0.7, -k.s);
      const f = new THREE.Mesh(flagGeo, flagMat);
      f.position.set(x, y + 1.9, -k.s);
      scene.add(p, f);
    }
  }
  // Rails / Boxen (folgen dem Gefälle)
  const top = mat(0xdfe6f2), sideA = mat(0xff2e93), sideB = mat(0x19c3e6);
  RAILS.forEach((r, ri) => {
    const n = Math.ceil((r.s1 - r.s0) / 2);
    for (let i = 0; i < n; i++) {
      const a = r.s0 + (r.s1 - r.s0) * i / n, b = r.s0 + (r.s1 - r.s0) * (i + 1) / n;
      const pa = V(r.x, railHeight(r, a), -a), pb = V(r.x, railHeight(r, b), -b);
      const len = pa.distanceTo(pb) + 0.02;
      const side = ri % 2 ? sideB : sideA;
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.7, r.up * 0.75, len), [side, side, top, side, side, side]);
      box.position.copy(pa).add(pb).multiplyScalar(0.5);
      box.position.y -= r.up * 0.375;
      box.lookAt(box.position.clone().add(pb.sub(pa)));
      scene.add(box);
    }
  });
  buildGate(scene, 4, 'GIPFEL PARK', '#1768e8', '#ffffff');
  buildGate(scene, FINISH, 'ZIEL', '#111118', '#ffd23f');

  // Werbebanden + Publikum im Zielraum
  const ads = ['POWDER', 'ICE KING', 'SEND IT', 'BIG AIR', 'FRESH SNOW', 'PEAK ENERGY'];
  const cols = ['#e8272f', '#1e6fe8', '#f2b705', '#16a34a', '#d946ef', '#f97316'];
  for (let i = 0; i < 12; i++) {
    const s = FINISH - 30 + (i % 6) * 9, side = i < 6 ? -1 : 1, x = side * (HALF_WIDTH + 1.4);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 1.3), new THREE.MeshBasicMaterial({ map: banner(ads[i % 6], cols[i % 6], i % 6 === 2 ? '#111' : '#fff') }));
    m.position.set(x, groundHeight(x, s) + 0.7, -s);
    m.rotation.y = -side * Math.PI / 2;
    scene.add(m);
  }
  const count = 420;
  const body = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.28, 0.6, 2, 6), mat(0xffffff), count);
  const head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 8, 6), mat(0xf1c8a0), count);
  const m = new THREE.Matrix4(), color = new THREE.Color();
  const palette = [0xff2e93, 0xffd23f, 0x19e3ff, 0x9dff3a, 0xff6a00, 0x7a5cff, 0xff5a5a, 0x2233aa];
  const fans = [];
  for (let i = 0; i < count; i++) {
    const side = i % 2 ? 1 : -1;
    const x = side * (HALF_WIDTH + 2.4 + rnd() * 2.8), s = FINISH - 34 + rnd() * 62;
    fans.push([x, groundHeight(x, s) + 0.55, -s, rnd() * 6]);
    body.setColorAt(i, color.setHex(palette[(rnd() * palette.length) | 0]));
  }
  body.userData.fans = fans;
  const place = (t, amp) => {
    fans.forEach(([x, y, z, ph], i) => {
      const bob = Math.max(0, Math.sin(t * 7 + ph)) * amp;
      body.setMatrixAt(i, m.makeTranslation(x, y + bob, z));
      head.setMatrixAt(i, m.makeTranslation(x, y + 0.85 + bob, z));
    });
    body.instanceMatrix.needsUpdate = true; head.instanceMatrix.needsUpdate = true;
  };
  place(0, 0);
  body.computeBoundingSphere(); head.computeBoundingSphere();
  scene.add(body, head);
  return place;
}

function buildMountains(scene) {
  const g = new THREE.Group();
  const rock = new THREE.MeshLambertMaterial({ color: 0x7d93b8, flatShading: true, fog: false });
  const snow = new THREE.MeshLambertMaterial({ color: 0xf4f8ff, flatShading: true, fog: false });
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + rnd() * 0.2;
    const r = 330 + rnd() * 90, h = 80 + rnd() * 110, w = 70 + rnd() * 60;
    const m = new THREE.Mesh(new THREE.ConeGeometry(w, h, 6), rock);
    m.position.set(Math.sin(a) * r, h / 2 - 120, Math.cos(a) * r);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(w * 0.42, h * 0.42, 6), snow);
    cap.position.copy(m.position); cap.position.y += h * 0.295;
    m.rotation.y = cap.rotation.y = rnd() * 3;
    g.add(m, cap);
  }
  scene.add(g);
  return g;
}

// ---------------------------------------------------------------------
// Fahrer (aus Einzelteilen, mit Knie- und Ellbogen-IK)
// Lokal: Board liegt längs z (vorn = -z), Körper schaut nach +x.
// ---------------------------------------------------------------------
const UP = V(0, 1, 0);
function segment(mesh, a, b) {
  const d = b.clone().sub(a), len = d.length() || 0.001;
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.scale.y = len;
  mesh.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
}
// Gelenk zwischen a und Ziel t; "pole" gibt an, in welche Richtung es knickt
function joint(a, t, l1, l2, pole) {
  const d = t.clone().sub(a);
  let len = d.length() || 0.001;
  d.divideScalar(len);
  const max = l1 + l2 - 0.005;
  if (len > max) len = max;
  const end = a.clone().addScaledVector(d, len);
  const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return { k: a.clone().addScaledVector(d, x).addScaledVector(p, h), e: end };
}

const POSE = {
  //         Hüfte              Brust               Hand vorn            Hand hinten         Board (x, y, Roll)
  ride:   { hip: V(-0.04, 0.72, 0), chest: V(0.06, 1.14, 0),  hF: V(0.20, 0.92, -0.62), hB: V(0.10, 0.90, 0.62),  bx: 0, by: 0, roll: 0 },
  air:    { hip: V(-0.04, 0.70, 0), chest: V(0.06, 1.12, 0),  hF: V(0.12, 1.22, -0.72), hB: V(0.02, 1.18, 0.72),  bx: 0, by: 0.14, roll: 0 },
  indy:   { hip: V(-0.12, 0.62, 0), chest: V(0.14, 0.94, 0.04), hF: V(0.0, 1.35, -0.66), hB: V(0.17, 0.36, 0.03),  bx: 0, by: 0.28, roll: 0 },
  melon:  { hip: V(0.02, 0.62, 0),  chest: V(0.02, 0.96, -0.04), hF: V(-0.17, 0.36, -0.03), hB: V(0.06, 1.32, 0.68), bx: 0, by: 0.28, roll: 0 },
  tail:   { hip: V(-0.04, 0.62, 0.16), chest: V(0.08, 0.93, 0.28), hF: V(0.02, 1.30, -0.6), hB: V(0.02, 0.34, 0.76), bx: 0, by: 0.26, roll: 0 },
  method: { hip: V(0.08, 0.72, 0),  chest: V(0.02, 1.12, -0.06), hF: V(-0.44, 0.62, -0.06), hB: V(-0.1, 1.62, 0.56), bx: -0.34, by: 0.42, roll: -0.9 },
  rail:   { hip: V(-0.04, 0.66, 0), chest: V(0.05, 1.06, 0),  hF: V(0.08, 1.16, -0.76), hB: V(0.0, 1.14, 0.76),   bx: 0, by: 0, roll: 0 },
};

export class RiderModel {
  constructor(colors, ghost = false, label = '') {
    this.root = new THREE.Group();
    this.heading = new THREE.Group();
    this.slope = new THREE.Group();
    this.flip = new THREE.Group(); this.flip.position.y = 0.9;
    this.spin = new THREE.Group();
    this.body = new THREE.Group(); this.body.position.y = -0.9;
    this.root.add(this.heading); this.heading.add(this.slope); this.slope.add(this.flip);
    this.flip.add(this.spin); this.spin.add(this.body);

    this.materials = [];
    const m = (c) => { const x = mat(c, ghost ? { transparent: true, opacity: 0.42 } : {}); this.materials.push(x); return x; };
    const M = { jacket: m(colors.jacket), pants: m(colors.pants), board: m(colors.board), stripe: m(colors.stripe),
      boot: m(0x15151c), skin: m(0xf1c8a0), glove: m(colors.glove), helmet: m(colors.helmet), goggle: m(0x15a5ff), dark: m(0x101018) };
    const mesh = (geo, material, parent = this.body) => {
      const x = new THREE.Mesh(geo, material);
      x.castShadow = !ghost;
      parent.add(x);
      return x;
    };
    const tube = (r1, r2, material) => mesh(new THREE.CylinderGeometry(r2, r1, 1, 8), material);
    const ball = (r, material, parent) => mesh(new THREE.SphereGeometry(r, 10, 8), material, parent);

    // Board mit runden Enden
    this.board = new THREE.Group(); this.body.add(this.board);
    const sh = new THREE.Shape();
    sh.moveTo(-0.16, -0.66); sh.quadraticCurveTo(-0.16, -0.86, 0, -0.86); sh.quadraticCurveTo(0.16, -0.86, 0.16, -0.66);
    sh.lineTo(0.14, 0); sh.lineTo(0.16, 0.66); sh.quadraticCurveTo(0.16, 0.86, 0, 0.86); sh.quadraticCurveTo(-0.16, 0.86, -0.16, 0.66);
    sh.lineTo(-0.14, 0); sh.closePath();
    const bg = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false });
    bg.rotateX(Math.PI / 2); bg.translate(0, 0.08, 0);
    mesh(bg, M.board, this.board);
    for (const z of [-0.55, 0.55]) mesh(new THREE.BoxGeometry(0.3, 0.012, 0.12), M.stripe, this.board).position.set(0, 0.087, z);
    for (const z of [-0.28, 0.28]) mesh(new THREE.BoxGeometry(0.26, 0.14, 0.16), M.boot, this.board).position.set(0.01, 0.15, z);

    this.legs = [0, 1].map(() => ({ up: tube(0.12, 0.095, M.pants), low: tube(0.095, 0.08, M.pants), knee: ball(0.095, M.pants) }));
    this.arms = [0, 1].map(() => ({ up: tube(0.085, 0.07, M.jacket), low: tube(0.07, 0.055, M.jacket), sh: ball(0.1, M.jacket), el: ball(0.072, M.jacket), hand: ball(0.082, M.glove) }));
    this.torso = tube(0.17, 0.21, M.jacket);
    this.hipBall = ball(0.17, M.pants);
    this.chestBall = ball(0.215, M.jacket);
    this.belt = mesh(new THREE.CylinderGeometry(0.182, 0.182, 0.07, 10), M.stripe);
    this.neck = tube(0.07, 0.07, M.skin);
    this.head = new THREE.Group(); this.body.add(this.head);
    ball(0.15, M.skin, this.head);
    const helm = mesh(new THREE.SphereGeometry(0.175, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), M.helmet, this.head);
    helm.position.y = 0.02;
    mesh(new THREE.BoxGeometry(0.11, 0.085, 0.24), M.goggle, this.head).position.set(0.125, 0.02, 0);
    mesh(new THREE.BoxGeometry(0.09, 0.03, 0.34), M.dark, this.head).position.set(0.05, 0.03, 0);

    if (label) {
      const tex = canvasTexture(256, 64, (g, w, h) => {
        g.fillStyle = 'rgba(10,8,30,.65)'; g.beginPath(); g.roundRect ? g.roundRect(20, 6, w - 40, h - 12, 26) : g.rect(20, 6, w - 40, h - 12); g.fill();
        g.fillStyle = '#fff'; g.font = '900 34px Arial Black, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(label, w / 2, h / 2 + 2);
      });
      this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.85, depthWrite: false }));
      this.tag.scale.set(1.8, 0.45, 1); this.tag.position.y = 2.35;
      this.root.add(this.tag);
    }
    this.pose = { hip: POSE.ride.hip.clone(), chest: POSE.ride.chest.clone(), hF: POSE.ride.hF.clone(), hB: POSE.ride.hB.clone(), bx: 0, by: 0, roll: 0 };
    this.pitch = 0;
  }

  // Geister ausblenden, wenn sie den Spieler oder die Kamera verdecken würden
  fade(toPlayer, toCamera) {
    const k = clamp(Math.min((toPlayer - 1) / 3, (toCamera - 4) / 5), 0, 1);
    for (const m of this.materials) m.opacity = 0.06 + 0.36 * k;
    if (this.tag) this.tag.visible = toCamera > 9 && toCamera < 60;
    this.root.visible = toCamera > 2.5;
  }

  update(R, dt, time) {
    this.root.position.set(R.x, R.y, -R.s);
    this.heading.rotation.y = -R.psi;

    // Pose mischen
    let target = R.mode === 'air' ? POSE.air : R.mode === 'rail' ? POSE.rail : POSE.ride;
    for (const k of GRAB_KEYS) if (R.grabW[k] > 0.25) target = POSE[k];
    const p = this.pose, a = Math.min(1, dt * 12);
    for (const key of ['hip', 'chest', 'hF', 'hB']) p[key].lerp(target[key], a);
    p.bx = lerp(p.bx, target.bx, a); p.by = lerp(p.by, target.by, a); p.roll = lerp(p.roll, target.roll, a);
    this.apply(p, R.mode === 'ground' ? clamp(Math.abs(R.lean) + (R.brake ? 0.6 : 0), 0, 1) : 0, time);

    // Neigung zum Hang bzw. zur Flugbahn
    let pitch;
    if (R.mode === 'ground' || R.mode === 'crash') pitch = Math.atan((groundHeight(R.x, R.s + 0.6) - groundHeight(R.x, R.s - 0.3)) / 0.9);
    else if (R.mode === 'rail') pitch = Math.atan((railHeight(R.rail, R.s + 0.5) - railHeight(R.rail, R.s - 0.5)));
    else pitch = Math.atan(R.vy / Math.max(8, R.v)) * 0.45;
    this.pitch = lerp(this.pitch, pitch, Math.min(1, dt * 10));
    this.slope.rotation.x = this.pitch;

    const spin = R.spin + R.stance * Math.PI + R.board;
    this.spin.rotation.y = -spin;
    this.body.rotation.z = -R.lean * 0.38;
    this.flip.position.y = 0.9;
    this.flip.rotation.set(R.flip, 0, 0);
    if (R.mode === 'crash') {
      const t = Math.min(R.crashT, 0.9);
      this.flip.rotation.set(t * 9, 0, Math.sin(t * 7) * 0.8);
      this.flip.position.y = 0.55 + Math.abs(Math.sin(t * 6)) * 0.5 * (1 - t);
    }
  }

  apply(p, crouch) {
    const down = crouch * 0.1;
    const hip = p.hip.clone(); hip.y -= down;
    const chest = p.chest.clone(); chest.y -= down;
    this.board.position.set(p.bx, p.by, 0);
    this.board.rotation.z = p.roll;
    const q = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), p.roll);
    const feet = [-0.28, 0.28].map((z) => V(0.01, 0.19, z).applyQuaternion(q).add(V(p.bx, p.by, 0)));
    feet.forEach((foot, i) => {
      const side = i ? 1 : -1, leg = this.legs[i];
      const start = hip.clone(); start.z += side * 0.1;
      const j = joint(start, foot, 0.36, 0.36, V(1, 0, side * 0.35));       // Knie Richtung Zehenkante
      segment(leg.up, start, j.k); segment(leg.low, j.k, foot); leg.knee.position.copy(j.k);
    });
    [p.hF, p.hB].forEach((hand, i) => {
      const side = i ? 1 : -1, arm = this.arms[i];
      const sh = chest.clone(); sh.z += side * 0.24; sh.y += 0.07;
      const j = joint(sh, hand, 0.33, 0.33, V(-0.25, -1, side * 0.45));     // Ellbogen nach unten/außen
      segment(arm.up, sh, j.k); segment(arm.low, j.k, j.e);
      arm.sh.position.copy(sh); arm.el.position.copy(j.k); arm.hand.position.copy(j.e);
    });
    segment(this.torso, hip, chest);
    this.hipBall.position.copy(hip); this.chestBall.position.copy(chest);
    this.belt.position.copy(hip).lerp(chest, 0.22);
    this.belt.quaternion.copy(this.torso.quaternion);
    const head = chest.clone().add(V(0.04, 0.36, -0.03));
    segment(this.neck, chest, head);
    this.head.position.copy(head);
    this.head.rotation.y = 1.15;             // Blick nach vorn (bergab)
  }
}

export const COLORS = {
  player: { jacket: 0xff6a00, pants: 0x1c2340, board: 0x19e3ff, stripe: 0xffffff, glove: 0x15151c, helmet: 0xffffff },
  Max:    { jacket: 0xe8272f, pants: 0x222226, board: 0xffd23f, stripe: 0x222226, glove: 0xffd23f, helmet: 0xe8272f },
  Lena:   { jacket: 0xa855f7, pants: 0x1f3a2a, board: 0x22c55e, stripe: 0xffffff, glove: 0xffffff, helmet: 0x22c55e },
  Kai:    { jacket: 0x16a34a, pants: 0x3a2a1f, board: 0xf43f5e, stripe: 0xffffff, glove: 0x111111, helmet: 0x0ea5e9 },
};

// ---------------------------------------------------------------------
// Szene
// ---------------------------------------------------------------------
export function createView(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = canvasTexture(16, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#1d5fc4'); gr.addColorStop(0.55, '#7db8f0'); gr.addColorStop(1, '#dcecfb');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  scene.fog = new THREE.Fog(0xcfe3f7, 90, 320);
  scene.add(new THREE.HemisphereLight(0xd6e9ff, 0x8a96b8, 1.55));
  const sun = new THREE.DirectionalLight(0xfff0d8, 1.65);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -14; sc.right = sc.top = 14; sc.near = 1; sc.far = 80;
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);

  const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 900);
  buildTerrain(scene);
  buildTrees(scene);
  const crowd = buildProps(scene);
  const mountains = buildMountains(scene);

  // Schneeflocken rund um die Kamera
  const NF = 500, flake = new Float32Array(NF * 3);
  for (let i = 0; i < NF; i++) { flake[i * 3] = rnd() * 40 - 20; flake[i * 3 + 1] = rnd() * 16; flake[i * 3 + 2] = rnd() * 40 - 20; }
  const flakeGeo = new THREE.BufferGeometry();
  flakeGeo.setAttribute('position', new THREE.BufferAttribute(flake, 3));
  const flakes = new THREE.Points(flakeGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.07, transparent: true, opacity: 0.8, depthWrite: false }));
  flakes.frustumCulled = false;
  scene.add(flakes);

  // Schneestaub / Funken
  const NP = 600, ppos = new Float32Array(NP * 3).fill(-9999), pcol = new Float32Array(NP * 3), pv = [];
  for (let i = 0; i < NP; i++) pv.push({ vx: 0, vy: 0, vz: 0, life: 0 });
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(ppos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pcol, 3));
  const dot = canvasTexture(32, 32, (g) => {
    const gr = g.createRadialGradient(16, 16, 2, 16, 16, 15);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
  });
  const spray = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.32, map: dot, vertexColors: true, transparent: true, depthWrite: false }));
  spray.frustumCulled = false;
  scene.add(spray);
  let pi = 0;
  function burst(x, y, z, n, speed, color = [1, 1, 1], drag = [0, 0, 0]) {
    for (let k = 0; k < n; k++) {
      const i = pi++ % NP, p = pv[i];
      ppos[i * 3] = x + (Math.random() - 0.5) * 0.6; ppos[i * 3 + 1] = y + Math.random() * 0.15; ppos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.6;
      p.vx = (Math.random() - 0.5) * speed + drag[0]; p.vy = Math.random() * speed * 0.7 + drag[1]; p.vz = (Math.random() - 0.5) * speed + drag[2];
      p.life = 0.35 + Math.random() * 0.45;
      pcol.set(color, i * 3);
    }
  }

  // Spur im Schnee
  const NT = 220;
  const tpos = new Float32Array(NT * 6), tidx = [];
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(tpos, 3));
  for (let i = 0; i < NT - 1; i++) tidx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  trailGeo.setIndex(tidx);
  const trail = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({ color: 0x8fa9d6, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }));
  trail.frustumCulled = false;
  scene.add(trail);
  let trailPts = [];
  function updateTrail(R) {
    const last = trailPts[trailPts.length - 1];
    if (!last || R.s - last.s > 0.5 || R.s < last.s) {
      if (last && R.s < last.s) trailPts = [];
      const w = R.mode === 'ground' ? 0.12 + Math.abs(R.lean) * 0.22 + (R.brake ? 0.4 : 0) : 0;
      trailPts.push({ x: R.x, s: R.s, w });
      if (trailPts.length > NT) trailPts.shift();
    }
    for (let i = 0; i < NT; i++) {
      const p = trailPts[Math.min(i, trailPts.length - 1)];
      const y = groundHeight(p.x, p.s) + 0.03;
      tpos.set([p.x - p.w, y, -p.s, p.x + p.w, y, -p.s], i * 6);
    }
    trailGeo.attributes.position.needsUpdate = true;
  }

  let models = [];
  const cam = V(0, 6, 14), look = V(), tmp = V();
  let fovBase = 62, dist = 1, shake = 0;

  return {
    setRiders(riders) {
      for (const m of models) scene.remove(m.root);
      models = riders.map((R) => new RiderModel(R.isPlayer ? COLORS.player : COLORS[R.name], !R.isPlayer, R.isPlayer ? '' : R.name));
      for (const m of models) scene.add(m.root);
      trailPts = [];
    },
    resize(w, h) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const portrait = h > w;
      fovBase = portrait ? 76 : 60; dist = portrait ? 1.15 : 1;
      camera.updateProjectionMatrix();
    },
    burst,
    shake(v) { shake = Math.max(shake, v); },
    snap(R) {
      cam.set(R.x * 0.88, R.y + 2.05, -R.s + 4.3 * dist);
      look.set(R.x, R.y + 0.35, -R.s - 5);
    },
    update(riders, dt, time, cheer, orbit) {
      riders.forEach((R, i) => {
        models[i].update(R, dt, time);
        if (!R.isPlayer) models[i].fade(Math.hypot(R.x - riders[0].x, R.y - riders[0].y, R.s - riders[0].s), models[i].root.position.distanceTo(camera.position));
      });
      const R = riders[0];
      // Verfolgerkamera
      const g = groundHeight(R.x, R.s);
      const air = Math.max(0, R.y - g);
      if (orbit) {
        tmp.set(R.x + Math.sin(time * 0.35) * 6, R.y + 2.6, -R.s + Math.cos(time * 0.35) * 6);
        cam.lerp(tmp, Math.min(1, dt * 2));
        look.lerp(tmp.set(R.x, R.y + 1, -R.s), Math.min(1, dt * 6));
      } else {
        const back = (4.3 + Math.min(air, 6) * 0.3) * dist;
        const cz = -R.s + back;
        // Kamera steigt nur teilweise mit: so sieht man den Fahrer wirklich abheben
        const cy = Math.max(g + 2.05 + air * 0.76, groundHeight(R.x * 0.85, R.s - back) + 1.7);
        cam.x = lerp(cam.x, R.x * 0.88, Math.min(1, dt * 5));
        cam.y = lerp(cam.y, cy, Math.min(1, dt * 9));
        cam.z = lerp(cam.z, cz, Math.min(1, dt * 16));
        look.x = lerp(look.x, R.x, Math.min(1, dt * 8));
        look.y = lerp(look.y, g + 0.35 + air * 0.86, Math.min(1, dt * 9));
        look.z = -R.s - 5;
      }
      camera.position.copy(cam);
      if (shake > 0.01) { camera.position.x += (Math.random() - 0.5) * shake * 0.5; camera.position.y += (Math.random() - 0.5) * shake * 0.5; }
      shake *= Math.max(0, 1 - dt * 6);
      camera.lookAt(look);
      if (this.debug) { camera.position.set(R.x + this.debug[0], R.y + this.debug[1], -R.s + this.debug[2]); camera.lookAt(R.x, R.y + 0.9, -R.s); }
      const fov = fovBase + clamp((R.v - 14) * 0.7, 0, 12);
      if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = lerp(camera.fov, fov, Math.min(1, dt * 3)); camera.updateProjectionMatrix(); }

      sun.position.set(R.x - 14, R.y + 30, -R.s + 16);
      sun.target.position.set(R.x, R.y, -R.s - 2);
      mountains.position.set(camera.position.x * 0.5, camera.position.y - 6, camera.position.z);

      for (let i = 0; i < NF; i++) {
        flake[i * 3 + 1] -= dt * 1.6;
        flake[i * 3] += Math.sin(time + i) * dt * 0.4;
        if (flake[i * 3 + 1] < 0) flake[i * 3 + 1] += 16;
      }
      flakeGeo.attributes.position.needsUpdate = true;
      flakes.position.set(camera.position.x, camera.position.y - 9, camera.position.z - 14);

      for (let i = 0; i < NP; i++) {
        const p = pv[i];
        if (p.life <= 0) continue;
        p.life -= dt; p.vy -= 9 * dt;
        ppos[i * 3] += p.vx * dt; ppos[i * 3 + 1] += p.vy * dt; ppos[i * 3 + 2] += p.vz * dt;
        if (p.life <= 0) ppos[i * 3 + 1] = -9999;
      }
      pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;

      // Staub vom Board
      const back = [-Math.sin(R.psi) * 2, 1, Math.cos(R.psi) * 2];
      if (R.mode === 'ground' && R.v > 7) {
        const power = Math.abs(R.lean) + (R.brake ? 1.2 : 0);
        if (power > 0.25 || Math.random() < 0.3) burst(R.x, R.y, -R.s + 0.5, Math.ceil(power * 4), 2.5 + power * 2, [1, 1, 1], back);
      }
      if (R.mode === 'rail') burst(R.x, R.y, -R.s + 0.4, 2, 3, [1, 0.8, 0.25], back);

      updateTrail(R);
      if (Math.abs(R.s - FINISH) < 90) crowd(time, 0.12 + cheer * 0.45);
      renderer.render(scene, camera);
    },
  };
}
