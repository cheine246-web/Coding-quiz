// Snowboarder: echtes Menschenmodell (MakeHuman, CC0) mit Skelett, Jacke, Snowpants,
// Boots, Handschuhen, Helm und Brille. Gebaut von tools/build_rider.py -> models/rider.bin
// Lokal: Board liegt längs z (vorn = -z), der Körper schaut nach +x (Regular-Stance).
import * as THREE from '../../vendor/three.min.js';
import { RoundedBoxGeometry } from '../../vendor/three.min.js';
import { groundHeight, railHeight } from '../track.js';
import { GRAB_KEYS } from '../sim.js';
import { boardTexture, canvas, texture, noiseNormal } from './textures.js';
import { lerp, clamp } from './noise.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const RAD = Math.PI / 180;
const SIDES = ['L', 'R'];                 // L = vorderes Bein / vorderer Arm

// ---------------------------------------------------------------------
// Daten laden
// ---------------------------------------------------------------------
let DATA = null;
export async function loadRider(base = '') {
  const url = (f) => new URL(base + '../../models/' + f, import.meta.url).href;
  const loader = new THREE.TextureLoader();
  const names = ['jacket', 'jacket_n', 'pants', 'pants_n', 'boots', 'boots_n', 'face_m', 'face_f', 'hair'];
  const [buf, ...tex] = await Promise.all([
    fetch(url('rider.bin')).then((r) => { if (!r.ok) throw new Error('rider.bin ' + r.status); return r.arrayBuffer(); }),
    ...names.map((n) => loader.loadAsync(url(n + '.webp'))),
  ]);
  const T = {};
  names.forEach((n, i) => {
    T[n] = tex[i];
    T[n].anisotropy = 8;
    if (/^(face|hair)/.test(n)) T[n].colorSpace = THREE.SRGBColorSpace;
  });
  const n = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  const off = 4 + n;
  const models = {};
  for (const [name, m] of Object.entries(head.models)) {
    const geo = {};
    for (const [part, d] of Object.entries(m.parts)) {
      const arr = (k, Type) => new Type(buf, off + d[k][0], d[k][1]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(arr('pos', Float32Array), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(arr('nor', Int8Array), 3, true));
      g.setAttribute('uv', new THREE.BufferAttribute(arr('uv', Float32Array), 2));
      g.setAttribute('skinIndex', new THREE.BufferAttribute(arr('si', Uint8Array), 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(arr('sw', Uint8Array), 4, true));
      g.setIndex(new THREE.BufferAttribute(arr('idx', Uint16Array), 1));
      geo[part] = g;
    }
    const J = {};
    for (const [k, v] of Object.entries(m.joints)) J[k] = V(...v);
    models[name] = { geo, J, info: m.info };
  }
  DATA = { bones: head.bones, models, tex: T };
}

// ---------------------------------------------------------------------
// Posen. Längen in Metern, Winkel in Grad.
// pel/ch = Becken und Brust [Drehung zur Boardspitze, Vorbeugen, Seitneigung]
// look = Blick [Drehung, Senken], hF/hB = Handgelenk vorn/hinten relativ zum Hüftpunkt
// ---------------------------------------------------------------------
const POSE = {
  ride:   { hip: [-0.12, 0.785, 0.02], pel: [18, 16, 0], ch: [38, 24, -3], look: [76, 8], hF: [0.30, 0.13, -0.50], hB: [0.24, 0.03, 0.40], bx: 0, by: 0, roll: 0 },
  tuck:   { hip: [-0.15, 0.66, 0.02], pel: [20, 34, 0], ch: [42, 44, -3], look: [78, 4], hF: [0.34, 0.08, -0.44], hB: [0.24, -0.02, 0.38], bx: 0, by: 0, roll: 0 },
  carve:  { hip: [-0.13, 0.72, 0.02], pel: [16, 26, 0], ch: [40, 28, -5], look: [74, 8], hF: [0.26, 0.24, -0.58], hB: [0.12, 0.22, 0.52], bx: 0, by: 0, roll: 0 },
  air:    { hip: [-0.08, 0.80, 0], pel: [16, 24, 0], ch: [34, 24, 0], look: [70, 20], hF: [0.16, 0.42, -0.62], hB: [0.02, 0.34, 0.60], bx: 0, by: 0.14, roll: 0 },
  indy:   { hip: [-0.16, 0.74, 0], pel: [12, 48, 0], ch: [20, 74, 10], look: [58, 26], hF: [-0.04, 0.72, -0.56], hB: [0.30, -0.28, 0.02], bx: 0, by: 0.30, roll: 0.12 },
  melon:  { hip: [0.02, 0.74, 0], pel: [28, 30, 0], ch: [44, 52, -22], look: [74, 22], hF: [-0.13, -0.26, -0.10], hB: [0.10, 0.62, 0.58], bx: -0.02, by: 0.32, roll: -0.18 },
  tail:   { hip: [-0.10, 0.76, 0.08], pel: [8, 36, 14], ch: [14, 50, 34], look: [60, 20], hF: [0.06, 0.72, -0.58], hB: [0.08, -0.24, 0.66], bx: 0, by: 0.30, roll: 0 },
  method: { hip: [0.14, 0.86, 0], pel: [22, -8, 0], ch: [46, -6, -24], look: [74, 6], hF: [-0.36, -0.10, -0.16], hB: [-0.06, 0.92, 0.46], bx: -0.34, by: 0.50, roll: -0.95 },
  rail:   { hip: [-0.08, 0.80, 0], pel: [12, 20, 0], ch: [22, 22, 0], look: [70, 14], hF: [0.14, 0.40, -0.66], hB: [0.02, 0.36, 0.64], bx: 0, by: 0, roll: 0 },
};
const POSE_KEYS = ['hip', 'pel', 'ch', 'look', 'hF', 'hB'];
const clonePose = (p) => { const q = { bx: p.bx, by: p.by, roll: p.roll }; for (const k of POSE_KEYS) q[k] = p[k].slice(); return q; };

// ---------------------------------------------------------------------
// Mathe-Helfer
// ---------------------------------------------------------------------
const bodyQuat = ([yaw, lean, side]) => new THREE.Quaternion()
  .setFromAxisAngle(V(0, 1, 0), yaw * RAD)
  .multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), -lean * RAD))
  .multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), side * RAD));

const mA = new THREE.Matrix4(), mB = new THREE.Matrix4(), tx = V(), ty = V(), tz = V();
function basis(m, dir, pole) {
  tx.copy(dir).normalize();
  ty.copy(pole).addScaledVector(tx, -pole.dot(tx));
  if (ty.lengthSq() < 1e-6) ty.set(0, 0, 1).addScaledVector(tx, -tx.z);
  ty.normalize();
  tz.crossVectors(tx, ty);
  return m.makeBasis(tx, ty, tz);
}
// Drehung, die (restDir, restPole) auf (dir, pole) abbildet
function aim(q, restDir, restPole, dir, pole) {
  basis(mA, dir, pole); basis(mB, restDir, restPole);
  return q.setFromRotationMatrix(mA.multiply(mB.transpose()));
}
function joint(a, target, l1, l2, hint) {
  const d = target.clone().sub(a);
  let len = d.length() || 0.001;
  d.divideScalar(len);
  len = clamp(len, Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.996);
  const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const p = hint.clone().addScaledVector(d, -hint.dot(d)).normalize();
  return { k: a.clone().addScaledVector(d, x).addScaledVector(p, h), e: a.clone().addScaledVector(d, len), pole: p };
}

// ---------------------------------------------------------------------
// Materialien
// ---------------------------------------------------------------------
let fabric;
const fabricNormal = () => (fabric ||= noiseNormal(128, 16, 3, 4));

function backPrint(name, color) {
  return texture(canvas(512, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'italic 900 150px "Barlow Condensed", "Arial Black", sans-serif';
    g.fillText(name, w / 2, h * 0.40, w - 30);
    g.beginPath(); g.moveTo(70, 190); g.lineTo(450, 176); g.lineTo(440, 192); g.lineTo(60, 206); g.fill();
    g.font = 'italic 800 34px "Barlow Condensed", sans-serif'; g.fillText('FREESTYLE TEAM', w / 2 + 40, 228);
  }));
}
function helmetTexture(c) {
  // waagerecht = rund um den Kopf (Mitte = Stirn), oben = Scheitel, unten = Kante
  const t = texture(canvas(1024, 512, (g, W, H) => {
    g.fillStyle = c.helmet; g.fillRect(0, 0, W, H);
    g.fillStyle = c.helmet2;
    g.beginPath(); g.moveTo(0, H * 0.56);
    g.bezierCurveTo(W * 0.16, H * 0.5, W * 0.3, H * 0.6, W * 0.38, H * 0.84); g.lineTo(W * 0.62, H * 0.84);
    g.bezierCurveTo(W * 0.7, H * 0.6, W * 0.84, H * 0.5, W, H * 0.56); g.lineTo(W, H); g.lineTo(0, H); g.fill();
    // Belüftungsschlitze: laufen vom Scheitel nach außen
    for (const [u, y0, y1, w] of [[0.5, 0.40, 0.62, 13], [0.41, 0.36, 0.60, 13], [0.59, 0.36, 0.60, 13], [0.32, 0.34, 0.52, 12], [0.68, 0.34, 0.52, 12], [0.0, 0.34, 0.56, 14], [1.0, 0.34, 0.56, 14], [0.1, 0.34, 0.54, 13], [0.9, 0.34, 0.54, 13]]) {
      g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = w * 2 + 6; g.lineCap = 'round';
      g.beginPath(); g.moveTo(u * W, y0 * H); g.lineTo(u * W, y1 * H); g.stroke();
      g.strokeStyle = '#06070b'; g.lineWidth = w * 2;
      g.beginPath(); g.moveTo(u * W, y0 * H); g.lineTo(u * W, y1 * H); g.stroke();
    }
    g.fillStyle = '#0a0b10'; g.fillRect(0, H * 0.85, W, H);          // Innenpolster
    g.fillStyle = c.logo; g.font = 'italic 900 54px "Barlow Condensed", sans-serif'; g.textAlign = 'center';
    for (const u of [0.22, 0.78]) { g.save(); g.translate(u * W, H * 0.7); g.scale(-1, 1); g.fillText('GIPFEL', 0, 0); g.restore(); }
  }));
  t.flipY = false;
  return t;
}

function finish(m, ghost, colors, list) {
  if (ghost) { m.transparent = true; m.opacity = 0.6; m.emissive = new THREE.Color(colors.jacket); m.emissiveIntensity = 0.22; }
  // zarte Lichtkante, damit sich der Fahrer im Gegenlicht vom Schnee abhebt
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(m, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { float f = pow(clamp(1.0 - abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 3.5);
        totalEmissiveRadiance += (vec3(0.95, 0.78, 0.58) * 0.32 + diffuseColor.rgb * 0.5) * f + diffuseColor.rgb * 0.07; }`);
  };
  m.customProgramCacheKey = () => key + 'edge' + (m.map ? 1 : 0);
  list.push(m);
  return m;
}
// Stoff mit frei wählbaren Farben: Falten und Nähte kommen aus der Textur
function clothMaterial(T, TN, opts) {
  const m = new THREE.MeshStandardMaterial({ map: T, normalMap: TN, normalScale: new THREE.Vector2(opts.bump, opts.bump), roughness: opts.rough, metalness: 0, envMapIntensity: 0.8, side: THREE.DoubleSide });
  const u = { cA: { value: new THREE.Color(opts.a) }, cB: { value: new THREE.Color(opts.b) }, cC: { value: new THREE.Color(opts.c) }, cIn: { value: new THREE.Color(opts.inner) },
    uFab: { value: fabricNormal() }, uPrint: { value: opts.print || null }, uBox: { value: opts.box || new THREE.Vector4() }, uGain: { value: opts.gain } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest, vRestN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vRestN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest, vRestN; uniform vec3 cA, cB, cC, cIn; uniform sampler2D uFab, uPrint; uniform vec4 uBox; uniform float uGain;')
      .replace('#include <map_fragment>', `
        vec3 tx0 = texture2D(map, vMapUv).rgb;
        float lum = pow(clamp(tx0.r * uGain, 0.0, 1.25), 1.7);
        ${opts.zones}
        vec3 cloth = mix(zone, cIn, tx0.g);
        diffuseColor.rgb = cloth * lum;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 fb = texture2D(uFab, vRest.zy * 9.0 + vRest.x * 5.0).xyz * 2.0 - 1.0; normal = normalize(normal + vec3(fb.xy, 0.0) * 0.16); }`);
  };
  m.customProgramCacheKey = () => 'cloth' + opts.key;
  return m;
}
const JACKET_ZONES = `
  float az = abs(vRest.z), line = vRest.y - (uBox.y + az * 0.34);
  float w = fwidth(line) + 0.0006;
  vec3 zone = mix(cA, cB, smoothstep(-w, w, line));
  zone = mix(zone, cC, smoothstep(0.013 + w, 0.013 - w, abs(line + 0.016)));
  // Rückendruck
  vec2 pu = vec2((vRest.z - 0.0) / uBox.z * -1.0 + 0.5, (vRest.y - uBox.x) / uBox.w + 0.5);
  if (vRestN.x < -0.35 && pu.x > 0.0 && pu.x < 1.0 && pu.y > 0.0 && pu.y < 1.0 && az < 0.2) { vec4 pr = texture2D(uPrint, vec2(1.0 - pu.x, pu.y)); zone = mix(zone, pr.rgb, pr.a * 0.95); }`;
const PANTS_ZONES = `
  vec3 zone = cA;
  float kn = vRest.y - (uBox.x + abs(vRest.x + 0.02) * 0.5);
  float w = fwidth(kn) + 0.0006;
  zone = mix(cB, zone, smoothstep(-w, w, kn));
  zone = mix(zone, cC, smoothstep(0.007 + w, 0.007 - w, abs(kn)));`;

// ---------------------------------------------------------------------
export class RiderModel {
  constructor(colors, ghost = false, label = '') {
    const D = DATA.models[colors.body || 'm'], T = DATA.tex, J = D.J;
    this.J = J; this.ghost = ghost;
    this.root = new THREE.Group();
    this.heading = new THREE.Group();
    this.slope = new THREE.Group();
    this.flip = new THREE.Group(); this.flip.position.y = 0.95;
    this.spin = new THREE.Group();
    this.body = new THREE.Group(); this.body.position.y = -0.95;
    this.root.add(this.heading); this.heading.add(this.slope); this.slope.add(this.flip);
    this.flip.add(this.spin); this.spin.add(this.body);

    this.materials = [];
    const fin = (m) => finish(m, ghost, colors, this.materials);
    const mk = (color, o = {}) => fin(new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.6, metalness: 0, envMapIntensity: 0.9 }, o)));
    const fab = { normalMap: fabricNormal(), normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.85 };
    const chestY = J.chest.y, kneeY = J.shinL.y;
    const mats = {
      jacket: fin(clothMaterial(T.jacket, T.jacket_n, { key: 'jacket', a: colors.jacket, b: colors.jacket2, c: colors.line, inner: colors.hoodie, bump: 1.7, rough: 0.7, gain: 1.17, zones: JACKET_ZONES,
        print: backPrint(colors.brand, colors.print), box: new THREE.Vector4(chestY + 0.03, chestY + 0.10, 0.30, 0.15) })),
      pants: fin(clothMaterial(T.pants, T.pants_n, { key: 'pants', a: colors.pants, b: colors.pants2, c: colors.line, inner: colors.pants, bump: 1.8, rough: 0.78, gain: 1.22, zones: PANTS_ZONES, box: new THREE.Vector4(kneeY - 0.1, 0, 0, 0) })),
      face: mk(0xffffff, { map: T['face_' + (colors.body || 'm')], roughness: 0.55, envMapIntensity: 0.6 }),
      gaiter: mk(colors.gaiter, fab),
      glove: mk(colors.glove, Object.assign({}, fab, { roughness: 0.6 })),
      boots: mk(colors.boots, { map: T.boots, normalMap: T.boots_n, roughness: 0.5 }),
      helmet: mk(0xffffff, { map: helmetTexture(colors), roughness: 0.3, envMapIntensity: 1.1, side: THREE.DoubleSide }),
      lens: mk(colors.lens, { metalness: 1, roughness: 0.08, envMapIntensity: 2.4 }),
      frame: mk(colors.frame, { roughness: 0.35 }),
      strap: mk(colors.strap, Object.assign({}, fab, { side: THREE.DoubleSide })),
      hair: mk(colors.hair || 0xffffff, { map: T.hair, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.6 }),
    };
    mats.gloveL = mats.gloveR = mats.glove;

    // Flaches Skelett: jeder Knochen bekommt Lage und Drehung direkt
    this.bone = {};
    const bones = [], inv = [];
    for (const n of DATA.bones) {
      const b = new THREE.Bone();
      b.position.copy(J[n]);
      this.body.add(b);
      this.bone[n] = b; bones.push(b);
      inv.push(new THREE.Matrix4().makeTranslation(-J[n].x, -J[n].y, -J[n].z));
    }
    const skeleton = new THREE.Skeleton(bones, inv);
    for (const [part, geo] of Object.entries(D.geo)) {
      const m = new THREE.SkinnedMesh(geo, mats[part]);
      m.bind(skeleton, new THREE.Matrix4());
      m.castShadow = !ghost; m.frustumCulled = false;
      this.body.add(m);
    }

    // ----- Board -----
    const mesh = (geo, material, parent) => {
      const x = new THREE.Mesh(geo, material);
      x.castShadow = !ghost;
      parent.add(x);
      return x;
    };
    const dark = mk(0x15171e, { roughness: 0.45 }), metal = mk(0xb9c4d4, { metalness: 0.95, roughness: 0.28, envMapIntensity: 1.3 });
    const accent = mk(colors.line, { roughness: 0.4 });
    this.board = new THREE.Group(); this.body.add(this.board);
    const shape = new THREE.Shape();
    shape.moveTo(-0.155, -0.62); shape.bezierCurveTo(-0.155, -0.88, 0.155, -0.88, 0.155, -0.62);
    shape.quadraticCurveTo(0.124, 0, 0.155, 0.62); shape.bezierCurveTo(0.155, 0.88, -0.155, 0.88, -0.155, 0.62);
    shape.quadraticCurveTo(-0.124, 0, -0.155, -0.62);
    const bend = (geo) => {
      const p = geo.getAttribute('position');
      for (let i = 0; i < p.count; i++) { const e = Math.max(0, Math.abs(p.getZ(i)) - 0.54); p.setY(i, p.getY(i) + e * e * 1.25); }
      geo.computeVertexNormals();
      return geo;
    };
    const flat = (geo, y) => { geo.rotateX(Math.PI / 2); geo.translate(0, y, 0); return geo; };
    const extrude = { depth: 0.012, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1, curveSegments: 28 };
    mesh(bend(flat(new THREE.ExtrudeGeometry(shape, extrude), 0.034)), metal, this.board);
    // Deckblatt und Belag folgen genau der Boardform; Texturkoordinaten aus der Lage
    const sheet = (y, up) => {
      const g = new THREE.ShapeGeometry(shape, 28);
      const src = g.getAttribute('position'), idx = [...g.index.array], pos = [];
      for (let i = 0; i < src.count; i++) pos.push(V(src.getX(i), y, src.getY(i)));
      // in Längsrichtung unterteilen, damit sich die Enden mitbiegen
      let tri = [];
      for (let i = 0; i < idx.length; i += 3) tri.push([pos[idx[i]], pos[idx[i + 1]], pos[idx[i + 2]]]);
      for (let k = 0; k < 3; k++) {
        tri = tri.flatMap((t) => {
          const l = [0, 1, 2].map((i) => t[i].distanceTo(t[(i + 1) % 3])), m = l.indexOf(Math.max(...l));
          if (l[m] < 0.09) return [t];
          const [a, b, c] = [t[m], t[(m + 1) % 3], t[(m + 2) % 3]], h = a.clone().lerp(b, 0.5);
          return [[a, h, c], [h, b, c]];
        });
      }
      const p = [], uv = [];
      for (const t of tri) {
        const n = tx.subVectors(t[1], t[0]).cross(ty.subVectors(t[2], t[0]));
        for (const q of (n.y > 0) === up ? t : [t[0], t[2], t[1]]) { p.push(q.x, q.y, q.z); uv.push(q.x / 0.32 + 0.5, 0.5 - q.z / 1.66); }
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      return bend(out);
    };
    const art = boardTexture(colors.board, colors.accent, colors.brand);
    mesh(sheet(0.0372, true), mk(0xffffff, { map: art, roughness: 0.22, envMapIntensity: 1 }), this.board);
    mesh(sheet(0.0188, false), mk(0xffffff, { map: art, roughness: 0.3 }), this.board);

    // ----- Bindungen -----
    this.sole = 0.052;
    const arc = (w, h, r) => {
      const pts = [];
      for (let i = 0; i <= 14; i++) { const t = Math.PI * i / 14; pts.push(V(0, Math.pow(Math.sin(t), 0.7) * h, -Math.cos(t) * w)); }
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, r, 6); g.scale(1, 1, 1);
      return g;
    };
    this.duck = [16, -9];
    [-0.27, 0.27].forEach((z, i) => {
      const g = new THREE.Group(); g.position.set(0, 0.038, z); g.rotation.y = this.duck[i] * RAD;
      this.board.add(g);
      mesh(new RoundedBoxGeometry(0.25, 0.016, 0.12, 2, 0.007), dark, g).position.y = 0.007;
      for (const s of [-1, 1]) mesh(new RoundedBoxGeometry(0.15, 0.05, 0.012, 2, 0.005), dark, g).position.set(-0.035, 0.032, s * 0.066);
      const hb = new THREE.CylinderGeometry(0.052, 0.07, 0.19, 18, 4, true, -Math.PI * 0.86, Math.PI * 0.72);       // Highback, oben schmaler
      const back = mesh(hb, dark, g); back.material.side = THREE.DoubleSide; back.position.set(-0.052, 0.13, 0); back.rotation.z = -0.24;
      const st1 = mesh(arc(0.068, 0.155, 0.012), accent, g); st1.position.set(-0.03, 0.03, 0); st1.scale.set(2.2, 1, 1); st1.rotation.z = -0.42;
      const st2 = mesh(arc(0.063, 0.088, 0.010), accent, g); st2.position.set(0.085, 0.02, 0); st2.scale.set(2, 1, 1); st2.rotation.z = -0.15;
    });

    if (label) {
      const tex = texture(canvas(256, 64, (g, w, h) => {
        g.fillStyle = 'rgba(8,14,34,.7)'; g.beginPath(); g.roundRect ? g.roundRect(30, 8, w - 60, h - 16, 10) : g.rect(30, 8, w - 60, h - 16); g.fill();
        g.fillStyle = colors.css || '#fff'; g.fillRect(40, 18, 7, h - 36);
        g.fillStyle = '#fff'; g.font = 'italic 900 34px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(label.toUpperCase(), w / 2 + 6, h / 2 + 2);
      }));
      this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
      this.tag.scale.set(1.5, 0.375, 1); this.tag.position.y = 2.3;
      this.root.add(this.tag);
    }
    this.pose = clonePose(POSE.ride);
    this.pitch = 0; this.squash = 0; this.squashV = 0; this.prevMode = 'ground'; this.prevVy = 0;
    this.solve(this.pose, 0, 0);
  }

  // Geister ausblenden, wenn sie den Spieler oder die Kamera verdecken würden
  fade(toPlayer, toCamera) {
    const k = clamp(Math.min((toPlayer - 1) / 3, (toCamera - 4) / 5), 0, 1);
    for (const m of this.materials) m.opacity = 0.1 + 0.52 * k;
    if (this.tag) this.tag.visible = toCamera > 9 && toCamera < 55;
    this.root.visible = toCamera > 2.5;
  }

  update(R, dt, time) {
    this.root.position.set(R.x, R.y, -R.s);
    this.heading.rotation.y = -R.psi;

    // Landung federt ein
    if (this.prevMode === 'air' && R.mode === 'ground') this.squashV += clamp(-this.prevVy * 0.3, 0.8, 3.8);
    this.prevMode = R.mode; this.prevVy = R.vy;
    this.squashV += (-this.squash * 95 - this.squashV * 12) * dt;
    this.squash = clamp(this.squash + this.squashV * dt, -0.05, 0.27);

    const carve = R.mode === 'ground' ? clamp(Math.abs(R.lean) + (R.brake ? 0.6 : 0), 0, 1) : 0;
    let target = R.mode === 'air' ? POSE.air : R.mode === 'rail' ? POSE.rail : POSE.ride;
    if (R.mode === 'ground') {
      if (R.popT > 0 || (R.v > 20 && carve < 0.2)) target = POSE.tuck;
      else if (carve > 0.35) target = POSE.carve;
    }
    for (const k of GRAB_KEYS) if (R.grabW[k] > 0.25) target = POSE[k];
    const p = this.pose, a = Math.min(1, dt * (R.mode === 'air' ? 10 : 7));
    for (const key of POSE_KEYS) for (let i = 0; i < p[key].length; i++) p[key][i] = lerp(p[key][i], target[key][i], a);
    p.bx = lerp(p.bx, target.bx, a); p.by = lerp(p.by, target.by, a); p.roll = lerp(p.roll, target.roll, a);
    this.solve(p, this.squash, time + R.lane, R.mode === 'ground' ? R.v : 0, R.lean);

    let pitch;
    if (R.mode === 'ground' || R.mode === 'crash') pitch = Math.atan((groundHeight(R.x, R.s + 0.6) - groundHeight(R.x, R.s - 0.3)) / 0.9);
    else if (R.mode === 'rail') pitch = Math.atan(railHeight(R.rail, R.s + 0.5) - railHeight(R.rail, R.s - 0.5));
    else pitch = Math.atan(R.vy / Math.max(8, R.v)) * 0.45;
    this.pitch = lerp(this.pitch, pitch, Math.min(1, dt * 10));
    this.slope.rotation.x = this.pitch;

    this.spin.rotation.y = -(R.spin + R.stance * Math.PI + R.board);
    this.body.rotation.z = -R.lean * 0.5;
    this.flip.position.y = 0.95;
    this.flip.rotation.set(R.flip, 0, 0);
    if (R.mode === 'crash') {
      const t = Math.min(R.crashT, 0.9);
      this.flip.rotation.set(t * 9, 0, Math.sin(t * 7) * 0.8);
      this.flip.position.y = 0.55 + Math.abs(Math.sin(t * 6)) * 0.5 * (1 - t);
    }
  }

  // Pose -> Lage aller Knochen
  solve(p, down, time, speed = 0, lean = 0) {
    const { J, bone } = this;
    const wob = Math.sin(time * 5.1) * 0.5 + Math.sin(time * 8.3) * 0.3;       // Unruhe der Piste
    const bump = speed ? wob * 0.006 : wob * 0.003;
    this.board.position.set(p.bx, p.by, 0);
    this.board.rotation.z = p.roll;

    const qP = bodyQuat(p.pel), qC = bodyQuat([p.ch[0] - lean * 8, p.ch[1] + down * 60 + wob * 0.6, p.ch[2]]);
    const qL = bodyQuat([p.look[0], p.look[1], 0]);
    const set = (n, pos, q) => { bone[n].position.copy(pos); bone[n].quaternion.copy(q); };
    const at = (parent, child) => J[child].clone().sub(J[parent]).applyQuaternion(bone[parent].quaternion).add(bone[parent].position);
    const mix = (a, b, t) => a.clone().slerp(b, t);

    const hip = V(p.hip[0] - down * 0.25, p.hip[1] - down + bump, p.hip[2]);
    set('pelvis', hip, qP);
    set('spine1', at('pelvis', 'spine1'), mix(qP, qC, 0.35));
    set('spine2', at('spine1', 'spine2'), mix(qP, qC, 0.7));
    set('chest', at('spine2', 'chest'), qC);
    set('neck', at('chest', 'neck'), mix(qC, qL, 0.45));
    set('head', at('neck', 'head'), qL);

    const qB = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), p.roll);
    SIDES.forEach((s, i) => {
      const side = i ? 1 : -1;
      // Bein: Knöchel sitzt fest in der Bindung
      const yaw = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), this.duck[i] * RAD + side * 0.12);
      const ankle = V(-0.052, this.sole + J['foot' + s].y, side * 0.27).applyQuaternion(qB).add(V(p.bx, p.by, 0));
      const th = at('pelvis', 'thigh' + s);
      const l1 = J['thigh' + s].distanceTo(J['shin' + s]), l2 = J['shin' + s].distanceTo(J['foot' + s]);
      const k = joint(th, ankle, l1, l2, V(1, 0.1, side * 0.42).applyQuaternion(mix(new THREE.Quaternion(), qB, 0.6)));
      const q = new THREE.Quaternion();
      set('thigh' + s, th, aim(q, tx.subVectors(J['shin' + s], J['thigh' + s]).clone(), V(1, 0, 0), k.k.clone().sub(th), k.pole));
      set('shin' + s, k.k, aim(q, J['foot' + s].clone().sub(J['shin' + s]), V(1, 0, 0), k.e.clone().sub(k.k), k.pole));
      set('foot' + s, k.e, qB.clone().multiply(yaw));

      // Arm: Schulter geht bei erhobener Hand mit
      const target = V(...(i ? p.hB : p.hF)).add(hip);
      target.y += (speed ? wob * 0.02 * side : 0) + down * 0.35;
      set('clav' + s, at('chest', 'clav' + s), qC);
      const lift = clamp((target.y - at('clav' + s, 'uarm' + s).y) * 0.9 + 0.12, -0.12, 0.42);
      bone['clav' + s].quaternion.copy(qC).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), side * -lift));
      const sh = at('clav' + s, 'uarm' + s);
      const a1 = J['uarm' + s].distanceTo(J['farm' + s]), a2 = J['farm' + s].distanceTo(J['hand' + s]);
      const elbow = V(-0.55, -1, side * 0.55).applyQuaternion(mix(new THREE.Quaternion(), qC, 0.6));   // Ellbogen nach hinten/unten
      const e = joint(sh, target, a1, a2, elbow);
      set('uarm' + s, sh, aim(q, J['farm' + s].clone().sub(J['uarm' + s]), V(-1, -0.35, 0), e.k.clone().sub(sh), e.pole));
      set('farm' + s, e.k, aim(q, J['hand' + s].clone().sub(J['farm' + s]), V(-1, -0.35, 0), e.e.clone().sub(e.k), e.pole));
      set('hand' + s, e.e, q);
    });
  }
}

export const COLORS = {
  player: { body: 'm', jacket: '#ff6512', jacket2: '#1b2650', line: '#f3f5f9', hoodie: '#c9ced8', print: '#f3f5f9', pants: '#27305a', pants2: '#1c2346', gaiter: '#11131c', glove: '#16181f', boots: '#3a3f4c', helmet: '#f0f2f6', helmet2: '#141b38', logo: '#ff6a1a', lens: '#ff8a2b', frame: '#101218', strap: '#ff6512', board: '#0596b4', accent: '#ffd23f', brand: 'GIPFEL', css: '#ff6a00' },
  Max:    { body: 'm', jacket: '#b5121f', jacket2: '#17181d', line: '#ffc21a', hoodie: '#3b3d45', print: '#ffc21a', pants: '#26282f', pants2: '#1b1c22', gaiter: '#17181d', glove: '#d9a00f', boots: '#c9ccd3', helmet: '#17181d', helmet2: '#b5121f', logo: '#ffc21a', lens: '#ffd23f', frame: '#17181d', strap: '#b5121f', board: '#d99a05', accent: '#111111', brand: 'MAX', css: '#e8272f' },
  Lena:   { body: 'f', jacket: '#6d28c9', jacket2: '#e6e0f4', line: '#27d79a', hoodie: '#27d79a', print: '#ffffff', pants: '#e2ddeb', pants2: '#cfc8dd', gaiter: '#6d28c9', glove: '#e6e0f4', boots: '#e8e8ee', helmet: '#e6e0f4', helmet2: '#6d28c9', logo: '#6d28c9', lens: '#6ce8ff', frame: '#f2f0f8', strap: '#27d79a', hair: '#c79a5c', board: '#14a96a', accent: '#ffffff', brand: 'LENA', css: '#a855f7' },
  Kai:    { body: 'm', jacket: '#0b7a47', jacket2: '#e9ecef', line: '#0b2a52', hoodie: '#20242c', print: '#0b7a47', pants: '#6b5236', pants2: '#574229', gaiter: '#20242c', glove: '#2a1f14', boots: '#4a3a2a', helmet: '#0a72b0', helmet2: '#0b2a52', logo: '#ffffff', lens: '#b45cff', frame: '#e9ecef', strap: '#0b2a52', board: '#d11a40', accent: '#ffffff', brand: 'KAI', css: '#16a34a' },
};
export const POSES = Object.keys(POSE);
export const poseOf = (n) => clonePose(POSE[n]);
