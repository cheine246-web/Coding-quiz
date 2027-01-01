// Skater: Menschenmodell (MakeHuman, CC0) mit genähter Kleidung, Materialien, Skateboard und Skelett-Löser.
// Lokal: Board längs z (Spitze -z), Brust zeigt nach +x, linker Fuß vorn. Eine „Pose“ beschreibt Hüfte, Drehungen
// von Becken/Brust/Kopf sowie Handgelenke (relativ zur Hüfte) und Knöchel – siehe CH in tools/moves.py.
import * as THREE from '../../vendor/three.min.js';
import { canvas, texture, noiseNormal } from './textures.js';
import { clamp } from './noise.js';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const Q = (x = 0, y = 0, z = 0, w = 1) => new THREE.Quaternion(x, y, z, w);
const RAD = Math.PI / 180, SIDES = ['L', 'R'];
export const CHANNELS = [['hip', 3], ['pel', 4], ['ch', 4], ['hd', 4], ['wF', 3], ['wB', 3], ['eF', 3], ['eB', 3], ['hF', 4], ['hB', 4], ['aF', 3], ['aB', 3], ['kF', 3], ['kB', 3], ['fF', 4], ['fB', 4]];
export const DECK = 0.115;                       // Oberkante des Boards über dem Boden
export let DATA = null;

export async function loadBodies() {
  const url = (f) => new URL('../../models/' + f, import.meta.url).href, loader = new THREE.TextureLoader();
  const names = [...['jacket', 'tee', 'pants'].flatMap((n) => [n + '_m', n + '_m_n', n + '_f', n + '_f_n']), 'skin_m0', 'skin_m1', 'skin_f0', 'skin_f1', 'hair_long', 'hair_tail', 'eyes', 'brow_m', 'brow_f', 'lash'];
  const bin = (f) => fetch(url(f)).then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.arrayBuffer(); });
  const [buf, mov, ...tex] = await Promise.all([bin('skater.bin'), bin('moves.bin'), ...names.map((n) => loader.loadAsync(url(n + '.webp')))]);
  const T = {}; names.forEach((n, i) => { T[n] = tex[i]; T[n].anisotropy = 8; if (/^(skin|hair|eyes|brow|lash)/.test(n)) T[n].colorSpace = THREE.SRGBColorSpace; });
  const parse = (b) => { const n = new DataView(b).getUint32(0, true); return [JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), 4 + n]; };
  const [head, off] = parse(buf), models = {};
  for (const [name, m] of Object.entries(head.models)) {
    const geo = {};
    for (const [part, d] of Object.entries(m.parts)) {
      const arr = (k, Type) => new Type(buf, off + d[k][0], d[k][1]), g = new THREE.BufferGeometry(), A = THREE.BufferAttribute;
      g.setAttribute('position', new A(arr('pos', Float32Array), 3)); g.setAttribute('normal', new A(arr('nor', Int8Array), 3, true)); g.setAttribute('uv', new A(arr('uv', Float32Array), 2));
      g.setAttribute('skinIndex', new A(arr('si', Uint8Array), 4)); g.setAttribute('skinWeight', new A(arr('sw', Uint8Array), 4, true));
      if (d.aux) g.setAttribute('aux', new A(arr('aux', Int16Array), 4, true)); if (d.col) g.setAttribute('color', new A(arr('col', Uint8Array), 3, true));
      g.setIndex(new A(arr('idx', Uint16Array), 1)); geo[part] = g;
    }
    const J = {}; for (const [k, v] of Object.entries(m.joints)) J[k] = V(...v);
    models[name] = { geo, J, info: m.info, inv: head.bones.map((n) => new THREE.Matrix4().compose(V(...m.bind[n]), Q(...m.bind[n].slice(3)), V(1, 1, 1)).invert()) };
  }
  const [mh, mo] = parse(mov), clips = {}, W = 55;
  for (const [k, [o, n]] of Object.entries(mh.clips)) clips[k] = { n, fps: mh.fps, data: Float32Array.from(new Int16Array(mov, mo + o * 2, n * W), (v) => v / 8000) };
  DATA = { bones: head.bones, models, tex: T, clips };
}

// ---------- Posen ----------
export function newPose() { const p = { bp: V(), bq: Q() }; for (const [k, n] of CHANNELS) p[k] = n === 3 ? V() : Q(); return p; }      // bp/bq: Lage des Boards
export function copyPose(a, b) { for (const [k] of CHANNELS) a[k].copy(b[k]); a.bp.copy(b.bp); a.bq.copy(b.bq); return a; }
export function mixPose(out, a, b, t) { for (const [k, n] of CHANNELS) { if (n === 3) out[k].lerpVectors(a[k], b[k], t); else out[k].slerpQuaternions(a[k], b[k], t); } out.bp.lerpVectors(a.bp, b.bp, t); out.bq.slerpQuaternions(a.bq, b.bq, t); return out; }
export function samplePose(out, name, t) {       // t in Sekunden
  const c = DATA.clips[name], f = clamp(t * c.fps, 0, c.n - 1), i = Math.min(c.n - 1, Math.floor(f)), j = Math.min(c.n - 1, i + 1), k = f - i, d = c.data; let o = 0;
  for (const [key, n] of CHANNELS) {
    const a = i * 55 + o, b = j * 55 + o;
    if (n === 3) out[key].set(d[a] + (d[b] - d[a]) * k, d[a + 1] + (d[b + 1] - d[a + 1]) * k, d[a + 2] + (d[b + 2] - d[a + 2]) * k);
    else { const s = d[a] * d[b] + d[a + 1] * d[b + 1] + d[a + 2] * d[b + 2] + d[a + 3] * d[b + 3] < 0 ? -1 : 1; out[key].set(d[a] + (d[b] * s - d[a]) * k, d[a + 1] + (d[b + 1] * s - d[a + 1]) * k, d[a + 2] + (d[b + 2] * s - d[a + 2]) * k, d[a + 3] + (d[b + 3] * s - d[a + 3]) * k).normalize(); }
    o += n;
  }
  out.bp.set(0, 0, 0); out.bq.set(0, 0, 0, 1);
  return out;
}
export const clipLength = (n) => (DATA.clips[n].n - 1) / DATA.clips[n].fps;
const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
export const axis = (v, a) => Q().setFromAxisAngle(v, a);
// [Drehung zur Boardspitze, Vorbeugen, Seitneigung] in Grad
export const bodyQuat = (a) => axis(Y, a[0] * RAD).multiply(axis(Z, -a[1] * RAD)).multiply(axis(X, (a[2] || 0) * RAD));

// ---------- Skelett-Löser ----------
const mA = new THREE.Matrix4(), mB = new THREE.Matrix4(), tx = V(), ty = V(), tz = V();
function basis(m, dir, pole) { tx.copy(dir).normalize(); ty.copy(pole).addScaledVector(tx, -pole.dot(tx)); if (ty.lengthSq() < 1e-6) ty.set(0, 0, 1).addScaledVector(tx, -tx.z); ty.normalize(); tz.crossVectors(tx, ty); return m.makeBasis(tx, ty, tz); }
export function aim(q, restDir, restPole, dir, pole) { basis(mA, dir, pole); basis(mB, restDir, restPole); return q.setFromRotationMatrix(mA.multiply(mB.transpose())); }
function joint(a, target, l1, l2, hint) {
  const d = target.clone().sub(a); let len = d.length() || 0.001; d.divideScalar(len); len = clamp(len, Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.997);
  const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), p = hint.clone().addScaledVector(d, -hint.dot(d)).normalize();
  return { k: a.clone().addScaledVector(d, x).addScaledVector(p, h), e: a.clone().addScaledVector(d, len), pole: p };
}

// ---------- Materialien ----------
let fabric; const fabricNormal = () => (fabric ||= noiseNormal(128, 16, 3, 4));
// Gemeinsame Ergänzung: eigener Sonnenanteil (aus dem Park gemessen), Himmelslicht am Ort, zarte Lichtkante
function finish(m, light, list, rim = 1) {
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(m, sh, r);
    sh.uniforms.uKey = light;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec2 uKey;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= uKey.x; reflectedLight.directSpecular *= uKey.x; reflectedLight.indirectDiffuse *= uKey.y; reflectedLight.indirectSpecular *= uKey.y;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float f = pow(clamp(1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal))), 0.0, 1.0), 3.0); totalEmissiveRadiance += (vec3(0.50, 0.55, 0.62) * 0.10 + diffuseColor.rgb * 0.34) * f * uKey.y * ${rim.toFixed(2)}; }`);
  };
  m.customProgramCacheKey = () => key + 'fin' + rim + (m.map ? 1 : 0); list.push(m); return m;
}
// Stoff: Textur R = Schatten, Falten, Nähte · G = zweite Farbe · B = Zierfarbe; aux: Ruhelage (quer, Höhe/2), Lockerheit, Rücken
function cloth(T, TN, o, wind) {
  const m = new THREE.MeshStandardMaterial({ map: T, normalMap: TN, normalScale: new THREE.Vector2(o.bump, o.bump), roughness: o.rough, metalness: 0, envMapIntensity: 0.9, side: THREE.DoubleSide });
  const u = { cA: { value: new THREE.Color(o.a) }, cB: { value: new THREE.Color(o.b) }, cC: { value: new THREE.Color(o.c) }, uFab: { value: fabricNormal() }, uPrint: { value: o.print || null }, uBox: { value: o.box || new THREE.Vector4(0, 0, 1, 1) }, uWind: wind };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aux; varying vec4 vAux; uniform vec4 uWind;').replace('#include <begin_vertex>', `#include <begin_vertex>
        vAux = vec4(aux.x, aux.y * 2.0, aux.z, aux.w);
        { float ph = position.y * 21.0 + position.z * 13.0, fl = sin(ph - uWind.x * 24.0) * 0.6 + sin(ph * 1.7 + position.x * 17.0 - uWind.x * 37.0) * 0.4;
          transformed += normal * aux.z * (fl * uWind.y * 0.008) + vec3(0.0, aux.z * uWind.z, 0.0); }`);
    if (o.hip) sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        { float over = 0.018 * smoothstep(${(o.hip + 0.16).toFixed(3)}, ${o.hip.toFixed(3)}, vAux.y) * step(abs(aux.x), 0.27); vec4 pz = projectionMatrix * (mvPosition + vec4(0.0, 0.0, over, 0.0)); gl_Position.z = pz.z / pz.w * gl_Position.w; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vAux; uniform vec3 cA, cB, cC; uniform sampler2D uFab, uPrint; uniform vec4 uBox;')
      .replace('#include <map_fragment>', `
        vec3 tx0 = texture2D(map, vMapUv).rgb; vec3 cl = mix(mix(cA, cB, smoothstep(0.35, 0.65, tx0.g)), cC, smoothstep(0.35, 0.65, tx0.b));
        ${o.print ? `{ vec2 pu = vec2((vAux.w > 0.5 ? vAux.x : -vAux.x) / uBox.z + 0.5, (vAux.y - uBox.x) / uBox.w + 0.5); if (pu.x > 0.0 && pu.x < 1.0 && pu.y > 0.0 && pu.y < 1.0) { vec4 pr = texture2D(uPrint, vec2(pu.x * 0.5 + (vAux.w > 0.5 ? 0.0 : 0.5), pu.y)); cl = mix(cl, pr.rgb, pr.a * 0.94); } }` : ''}
        ${o.fade ? 'cl *= 0.86 + 0.30 * smoothstep(0.55, 0.95, texture2D(uFab, vMapUv * 1.3).a) + 0.16 * smoothstep(0.75, 0.45, vAux.y) * step(0.30, vAux.y);' : ''}
        if (!gl_FrontFacing) cl *= 0.35; diffuseColor.rgb = cl * pow(tx0.r * 1.14, 1.5);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 fb = texture2D(uFab, vMapUv * ${o.weave || '24.0'}).xyz * 2.0 - 1.0; normal = normalize(normal + vec3(fb.xy, 0.0) * 0.13); }`);
  };
  m.customProgramCacheKey = () => 'cl' + o.key + (o.print ? 'p' : '') + (o.fade ? 'f' : '') + (o.hip || 0).toFixed(3);
  return m;
}
const FONT = '"Barlow Condensed", "Arial Black", sans-serif';
// linke Hälfte = Rücken, rechte Hälfte = Brust
function shirtPrint(c) {
  return texture(canvas(1024, 512, (g) => {
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = c.print; g.strokeStyle = c.print;
    g.save(); g.translate(256, 250); g.font = `italic 900 168px ${FONT}`; g.fillText(c.brand[0], 0, -70, 440); g.fillText(c.brand[1], 0, 76, 440); g.lineWidth = 9; g.beginPath(); g.moveTo(-190, 168); g.lineTo(200, 146); g.stroke(); g.restore();
    g.save(); g.translate(768, 190);
    if (c.logo === 'crown') { g.lineWidth = 16; g.lineJoin = 'round'; g.beginPath(); g.moveTo(-100, 40); g.lineTo(-120, -60); g.lineTo(-50, -6); g.lineTo(0, -92); g.lineTo(50, -6); g.lineTo(120, -60); g.lineTo(100, 40); g.closePath(); g.stroke(); g.font = `italic 900 74px ${FONT}`; g.fillText('BETON', 0, 96); }
    else if (c.logo === 'wave') { g.lineWidth = 20; for (let k = 0; k < 3; k++) { g.beginPath(); for (let t = -20; t <= 20; t++) g.lineTo(t * 6.6, k * 46 - 46 + Math.sin(t * 0.32) * 24); g.stroke(); } }
    else if (c.logo === 'bolt') { g.beginPath(); g.moveTo(30, -130); g.lineTo(-70, 20); g.lineTo(-6, 20); g.lineTo(-34, 130); g.lineTo(74, -34); g.lineTo(8, -34); g.closePath(); g.fill(); }
    else { g.beginPath(); g.arc(0, 0, 96, 0, 7); g.fill(); g.globalCompositeOperation = 'destination-out'; g.font = `italic 900 120px ${FONT}`; g.fillText('BK', -4, 8); }
    g.restore();
  }));
}
function deckArt(c) {        // 1:4, links oben = Spitze
  return texture(canvas(256, 1024, (g, W, H) => {
    g.fillStyle = c.deck[0]; g.fillRect(0, 0, W, H); g.fillStyle = c.deck[1]; g.beginPath(); g.moveTo(0, H * 0.28); g.bezierCurveTo(W, H * 0.34, 0, H * 0.58, W, H * 0.66); g.lineTo(W, H); g.lineTo(0, H); g.fill();
    g.strokeStyle = c.deck[2]; g.lineWidth = 16; for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(-10, H * 0.28 + k * 44); g.bezierCurveTo(W, H * 0.34 + k * 44, 0, H * 0.58 + k * 44, W + 10, H * 0.66 + k * 44); g.stroke(); }
    g.fillStyle = c.deck[2]; g.beginPath(); g.arc(W * 0.5, H * 0.17, 74, 0, 7); g.fill(); g.fillStyle = c.deck[0]; g.beginPath(); g.arc(W * 0.5, H * 0.17, 48, 0, 7); g.fill();
    g.save(); g.translate(W * 0.5, H * 0.53); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `italic 900 190px ${FONT}`; g.strokeStyle = '#10121b'; g.lineWidth = 26; g.lineJoin = 'round'; g.strokeText('KING', 0, 6); g.fillStyle = '#fff'; g.fillText('KING', 0, 6); g.restore();
    g.globalAlpha = 0.5; g.strokeStyle = '#c9b48d'; for (let k = 0; k < 60; k++) { const y = H * (0.3 + Math.random() * 0.4); g.lineWidth = 1 + Math.random() * 3; g.beginPath(); g.moveTo(Math.random() * W, y); g.lineTo(Math.random() * W, y + (Math.random() - 0.5) * 20); g.stroke(); }
  }));
}
function gripTape(c) {
  return texture(canvas(256, 1024, (g, W, H) => { g.fillStyle = '#17181c'; g.fillRect(0, 0, W, H); for (let i = 0; i < 9000; i++) { const v = 20 + Math.random() * 50; g.fillStyle = `rgb(${v},${v},${v + 3})`; g.fillRect(Math.random() * W, Math.random() * H, 2, 2); } g.globalAlpha = 0.16; g.fillStyle = '#b9b2a6'; for (const y of [0.24, 0.8]) for (let k = 0; k < 26; k++) { g.beginPath(); g.ellipse(W * (0.2 + Math.random() * 0.6), H * (y + (Math.random() - 0.5) * 0.14), 22, 9, Math.random() * 3, 0, 7); g.fill(); } g.globalAlpha = 1; g.fillStyle = c.deck[1]; g.fillRect(0, H * 0.335, W, 7); }));
}
const GEO = {};
export function buildBoard(c, mk) {
  const grp = new THREE.Group(), HL = 0.405, HW = 0.104;
  if (!GEO.deck) {
    // Deck: Umriss mit runden Enden, Concave, Nose und Tail hochgebogen
    const nu = 14, nv = 60, mkSide = (top) => {
      const P = [], UV = [], I = [];
      for (let j = 0; j <= nv; j++) { const z = -HL + 2 * HL * (j / nv), e = Math.max(0, Math.abs(z) - (HL - HW)) / HW, w = HW * Math.sqrt(Math.max(0.0004, 1 - e * e)); for (let i = 0; i <= nu; i++) { const s = i / nu * 2 - 1, x = s * w, k = Math.max(0, Math.abs(z) - 0.215); P.push(x, DECK - 0.0115 + (top ? 0.0115 : 0) + x * x * 0.75 * (1 - Math.min(1, k * 5)) + k * k * 1.15 + k * 0.07, z); UV.push(top ? s * 0.5 * w / HW + 0.5 : 0.5 - s * 0.5 * w / HW, 1 - j / nv); } }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, d = a + nu + 1, e = d + 1; I.push(...(top ? [a, d, b, b, d, e] : [a, b, d, b, e, d])); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setIndex(I); g.computeVertexNormals(); return g;
    };
    GEO.top = mkSide(true); GEO.deck = mkSide(false);
    const a = GEO.top.getAttribute('position'), b = GEO.deck.getAttribute('position'), P = [], UV = [], I = [], ring = []; for (let j = 0; j <= nv; j++) ring.push(j * (nu + 1) + nu); for (let j = nv; j >= 0; j--) ring.push(j * (nu + 1));
    ring.forEach((r, i) => { for (const q of [a, b]) P.push(q.getX(r), q.getY(r), q.getZ(r)); UV.push(i / 20, 1, i / 20, 0); }); for (let i = 0; i < ring.length; i++) { const n = (i + 1) % ring.length; I.push(i * 2, n * 2, i * 2 + 1, i * 2 + 1, n * 2, n * 2 + 1); }
    GEO.edge = new THREE.BufferGeometry(); GEO.edge.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); GEO.edge.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); GEO.edge.setIndex(I); GEO.edge.computeVertexNormals();
    GEO.wheel = new THREE.LatheGeometry([[0.010, -0.0165], [0.019, -0.0165], [0.0255, -0.012], [0.0265, -0.006], [0.0265, 0.006], [0.0255, 0.012], [0.019, 0.0165], [0.010, 0.0165]].map((p) => new THREE.Vector2(...p)), 20).rotateZ(Math.PI / 2);
    GEO.core = new THREE.CylinderGeometry(0.011, 0.011, 0.030, 12).rotateZ(Math.PI / 2); GEO.axle = new THREE.CylinderGeometry(0.0042, 0.0042, 0.205, 8).rotateZ(Math.PI / 2); GEO.hanger = new THREE.CylinderGeometry(0.0125, 0.0125, 0.125, 10).rotateZ(Math.PI / 2);
    GEO.base = new THREE.BoxGeometry(0.056, 0.010, 0.082); GEO.pin = new THREE.CylinderGeometry(0.014, 0.018, 0.036, 10); GEO.arm = new THREE.BoxGeometry(0.030, 0.026, 0.055); GEO.bolt = new THREE.CylinderGeometry(0.0042, 0.0042, 0.003, 8);
  }
  const wood = mk(0xd6b07a, { roughness: 0.6, side: THREE.DoubleSide }), metal = mk(0xb4bac4, { metalness: 0.95, roughness: 0.30 }), urethane = mk(c.wheels || 0xf3efe4, { roughness: 0.45 }), dark = mk(0x23252b, { roughness: 0.5, metalness: 0.5 });
  const add = (g, m, p = grp, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; p.add(o); return o; };
  add(GEO.top, mk(0xffffff, { map: gripTape(c), roughness: 0.96 })); add(GEO.deck, mk(0xffffff, { map: deckArt(c), roughness: 0.34, side: THREE.DoubleSide })); add(GEO.edge, wood);
  grp.userData.wheels = [];
  for (const s of [-1, 1]) {
    const t = new THREE.Group(); t.position.set(0, 0, s * 0.215); grp.add(t);
    add(GEO.base, metal, t, 0, DECK - 0.018, -s * 0.022); add(GEO.pin, urethane, t, 0, 0.074, -s * 0.014); add(GEO.arm, metal, t, 0, 0.054, -s * 0.014); add(GEO.hanger, metal, t, 0, 0.040, 0); add(GEO.axle, metal, t, 0, 0.0265, 0); t.children[3].position.y = 0.033;
    for (const d of [-1, 1]) { const w = add(GEO.wheel, urethane, t, d * 0.083, 0.0265, 0); add(GEO.core, dark, w); grp.userData.wheels.push(w); }
    for (const x of [-0.020, 0.020]) for (const z of [-0.027, 0.027]) add(GEO.bolt, metal, grp, x, DECK + 0.0008, s * 0.215 - s * 0.022 + z);
  }
  return grp;
}

export const LOOKS = {
  Nico:  { body: 'm', skin: 'm0', buzz: '#4a3120', hair: 'none', hairTex: 'hair_long', hairC: '#8a5a34', hat: 'cap', back: true, hatC: '#d8352c', hatB: '#f3efe6', top: 'tee', a: '#f1eee6', b: '#f1eee6', c: '#1d3e8f', print: '#1d3e8f', brand: ['BETON', 'KING'], logo: 'crown', pants: '#3c5273', pants2: '#c79a55', shoes: '#16181e', shoes2: '#f4f1ea', deck: ['#d8352c', '#1d3e8f', '#ffc21a'], css: '#ff5a1f', town: 'Kiel' },
  Malik: { body: 'm', skin: 'm1', buzz: '#0e0b0a', hair: 'none', hairTex: 'hair_long', hairC: '#1c1513', top: 'jacket', a: '#d9921a', b: '#b87912', c: '#f3efe6', print: '#1b1d24', brand: ['FLIP', 'KLUB'], logo: 'bolt', pants: '#25272e', pants2: '#3a3d46', shoes: '#f0ede4', shoes2: '#e0a01c', deck: ['#141722', '#17b3a6', '#f3efe6'], css: '#ffc21a', town: 'Hamburg' },
  Jule:  { body: 'f', skin: 'f0', hair: 'hairLongHat', hairTex: 'hair_long', hairC: '#d8a765', hat: 'beanie', hatC: '#17a89c', hatB: '#17a89c', top: 'tee', a: '#1b1e27', b: '#f2386f', c: '#f3efe6', print: '#f3efe6', brand: ['HAFEN', 'PLAZA'], logo: 'wave', pants: '#8b7a5e', pants2: '#5f5340', shoes: '#b0283f', shoes2: '#f4f1ea', deck: ['#f2386f', '#141722', '#17e0cf'], css: '#17e0cf', town: 'Rostock' },
  Yuki:  { body: 'f', skin: 'f1', hair: 'hairTail', hairTex: 'hair_tail', hairC: '#3a3034', top: 'jacket', a: '#5a3ab0', b: '#4b2f99', c: '#ffc21a', print: '#ffffff', brand: ['KANTE', '& CO'], logo: 'disc', pants: '#dad5c8', pants2: '#a7a08f', shoes: '#22242c', shoes2: '#ffffff', deck: ['#7a4be0', '#ffc21a', '#ffffff'], css: '#a97bff', town: 'Berlin' },
};

// Kurze Haare: Dichte aus der Vertexfarbe, Rand körnig ausgefranst
function buzzMat(m) {
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => { prev.call(m, sh, r); sh.uniforms.uFab = { value: fabricNormal() }; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uFab; varying vec3 vP;').replace('#include <color_fragment>', '{ float n = texture2D(uFab, vP.zy * 34.0 + vP.x * 21.0).a; if (vColor.r < 0.25 + n * 0.5) discard; diffuseColor.rgb *= 0.65 + n * 0.7; }'); };
  m.customProgramCacheKey = () => key() + 'buzz'; return m;
}

// ---------------------------------------------------------------------
export class Body {
  constructor(c) {
    const D = DATA.models[c.body], T = DATA.tex, J = this.J = D.J; this.c = c;
    this.root = new THREE.Group(); this.materials = []; this.light = { value: new THREE.Vector2(1, 1) }; this.wind = { value: new THREE.Vector4() };
    const mk = (color, o = {}, rim = 1) => finish(new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.6, metalness: 0, envMapIntensity: 0.95 }, o)), this.light, this.materials, rim), fab = { normalMap: fabricNormal(), normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.9 };
    const fin = (m) => finish(m, this.light, this.materials), skin = mk(0xffffff, { map: T['skin_' + c.skin], roughness: 0.52, envMapIntensity: 0.8 }, 0.9);
    const top = { bump: c.top === 'jacket' ? 0.75 : 1.2, rough: 0.88, a: c.a, b: c.b, c: c.c, print: shirtPrint(c), box: new THREE.Vector4(J.chest.y + 0.015, 0, 0.27, 0.27), hip: J.thighL.y, key: c.top };
    const shoe = mk(0xffffff, { vertexColors: true, roughness: 0.72 }), cS = [c.shoes, c.shoes2, '#f4f1ea'].map((v) => new THREE.Color(v)), pS = shoe.onBeforeCompile;
    shoe.onBeforeCompile = (sh, r) => { pS.call(shoe, sh, r); sh.uniforms.sA = { value: cS[0] }; sh.uniforms.sB = { value: cS[1] }; sh.uniforms.sC = { value: cS[2] }; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 sA, sB, sC;').replace('#include <color_fragment>', 'diffuseColor.rgb = (sA * vColor.r + sC * vColor.g + sB * vColor.b) / max(0.001, max(vColor.r + vColor.g + vColor.b, 1.0)) ;'); };
    const key0 = shoe.customProgramCacheKey; shoe.customProgramCacheKey = () => key0() + 'shoe';
    const tint = { m0: 0xf3dccb, m1: 0xffffff, f0: 0xf4dccd, f1: 0xf3dfcb }[c.skin]; skin.color.set(tint);
    const hairM = (col) => mk(col, { map: T[c.hairTex], alphaTest: 0.34, side: THREE.DoubleSide, roughness: 0.55 });
    const mats = {
      [c.top]: fin(cloth(T[c.top + '_' + c.body], T[c.top + '_' + c.body + '_n'], top, this.wind)), pants: fin(cloth(T['pants_' + c.body], T['pants_' + c.body + '_n'], { key: 'pants', a: c.pants, b: c.pants, c: c.pants2, bump: 1.25, rough: 0.9, fade: true, weave: '40.0' }, this.wind)),
      head: skin, arms: skin, hands: skin, eyes: mk(0xffffff, { map: T.eyes, roughness: 0.12, envMapIntensity: 1.2 }, 0), brows: mk(c.hairC, { map: T['brow_' + c.body], alphaTest: 0.2, side: THREE.DoubleSide, roughness: 0.8 }, 0), lashes: mk(0x1a1412, { map: T.lash, alphaTest: 0.25, side: THREE.DoubleSide }, 0), shoes: shoe, [c.hair]: hairM(c.hairC), buzz: c.buzz ? buzzMat(mk(c.buzz, { roughness: 0.95, vertexColors: true })) : null,
    };
    if (!c.buzz) delete mats.buzz; if (c.hair === 'none') delete mats.none;
    if (c.hat) { mats[c.hat] = mk(c.hatC, { ...fab, side: THREE.DoubleSide }); if (c.hat === 'cap') mats.visor = mk(c.hatB, { ...fab, side: THREE.DoubleSide }); }
    if (c.hat && D.geo[c.hair + 'Hat']) { mats[c.hair + 'Hat'] = mats[c.hair]; delete mats[c.hair]; }
    this.bone = {}; const bones = DATA.bones.map((n) => { const b = new THREE.Bone(); b.position.copy(J[n]); this.root.add(b); this.bone[n] = b; return b; }), skeleton = new THREE.Skeleton(bones, D.inv);
    // Cap verkehrt herum: um die Kopfmitte gedreht
    const bm = new THREE.Matrix4().copy(D.inv[DATA.bones.indexOf('head')]).invert(), ctr = V(...D.info.headC).sub(J.head), turn = new THREE.Matrix4().multiplyMatrices(bm, new THREE.Matrix4().makeTranslation(ctr.x - 0.006, 0, 0)).multiply(new THREE.Matrix4().makeRotationY(Math.PI)).multiply(new THREE.Matrix4().makeTranslation(-ctr.x, 0, 0)).multiply(new THREE.Matrix4().copy(bm).invert());
    this.meshes = {};
    for (const [part, mat] of Object.entries(mats)) {
      let g = D.geo[part]; if (!g) continue; if (c.top === 'jacket' && part === 'arms') continue;
      if (c.back && /cap|visor/.test(part)) { g = g.clone(); g.applyMatrix4(turn); }
      const m = new THREE.SkinnedMesh(g, mat); m.bind(skeleton, new THREE.Matrix4()); m.castShadow = true; m.frustumCulled = false; this.root.add(m); this.meshes[part] = m;
    }
    this.skeleton = skeleton; this.board = buildBoard(c, mk); this.root.add(this.board);
    this.len = { thigh: J.thighL.distanceTo(J.shinL), shin: J.shinL.distanceTo(J.footL), uarm: J.uarmL.distanceTo(J.farmL), farm: J.farmL.distanceTo(J.handL) };
    this.scale = (J.thighL.y - J.footL.y) / (DATA.models.m.J.thighL.y - DATA.models.m.J.footL.y); this.ankle = J.footL.y; this.grip = [{ w: 0, p: V() }, { w: 0, p: V() }]; this.freeHands = 0;
  }
  // Pose -> Knochen. Längen stammen vom männlichen Modell und werden skaliert
  solve(p) {
    const { J, bone } = this, k = this.scale, set = (n, pos, q) => { bone[n].position.copy(pos); bone[n].quaternion.copy(q); }, at = (a, c) => J[c].clone().sub(J[a]).applyQuaternion(bone[a].quaternion).add(bone[a].position), mix = (a, b, t) => a.clone().slerp(b, t), fy = this.ankle * (1 - k) * 0;
    this.board.position.copy(p.bp); this.board.quaternion.copy(p.bq);
    const hip = V(p.hip.x * k, DECK + (p.hip.y - DECK) * k + fy, p.hip.z * k); set('pelvis', hip, p.pel); set('spine1', at('pelvis', 'spine1'), mix(p.pel, p.ch, 0.35)); set('spine2', at('spine1', 'spine2'), mix(p.pel, p.ch, 0.7)); set('chest', at('spine2', 'chest'), p.ch); set('neck', at('chest', 'neck'), mix(p.ch, p.hd, 0.45)); set('head', at('neck', 'head'), p.hd);
    SIDES.forEach((s, i) => {
      const f = i ? 'B' : 'F', side = i ? 1 : -1, q = Q();
      const ank = V(p['a' + f].x, DECK + (p['a' + f].y - DECK) + (this.ankle - DATA.models.m.J.footL.y), p['a' + f].z), th = at('pelvis', 'thigh' + s), L = joint(th, ank, this.len.thigh, this.len.shin, p['k' + f]);
      set('thigh' + s, th, aim(q, tx.subVectors(J['shin' + s], J['thigh' + s]).clone(), X, L.k.clone().sub(th), L.pole)); set('shin' + s, L.k, aim(q, J['foot' + s].clone().sub(J['shin' + s]), X, L.e.clone().sub(L.k), L.pole)); set('foot' + s, L.e, p['f' + f]);
      // Arm; die Schulter geht bei erhobener Hand mit
      const target = V().copy(p['w' + f]).multiplyScalar(k).add(hip), gr = this.grip[i]; if (gr.w > 0.001) target.lerp(gr.p, gr.w);
      set('clav' + s, at('chest', 'clav' + s), p.ch); const sh0 = at('clav' + s, 'uarm' + s), up = V(0, 1, 0).applyQuaternion(p.ch), lift = clamp(target.clone().sub(sh0).dot(up) * 0.85 + 0.10, -0.10, 0.45);
      bone['clav' + s].quaternion.copy(p.ch).multiply(axis(X, side * -lift)); const sh = at('clav' + s, 'uarm' + s), e = joint(sh, target, this.len.uarm, this.len.farm, p['e' + f]);
      set('uarm' + s, sh, aim(q, J['farm' + s].clone().sub(J['uarm' + s]), V(-1, -0.35, 0), e.k.clone().sub(sh), e.pole)); set('farm' + s, e.k, aim(q, J['hand' + s].clone().sub(J['farm' + s]), V(-1, -0.35, 0), e.e.clone().sub(e.k), e.pole));
      // Hand: aufgenommene Drehung, aber höchstens 50 Grad gegen den Unterarm
      const hq = mix(p['h' + f], q, this.limp ? 1 : gr.w), an = hq.angleTo(q), lim = 50 * RAD; if (an > lim) hq.slerp(q, 1 - lim / an); set('hand' + s, e.e, hq);
    });
  }
}
