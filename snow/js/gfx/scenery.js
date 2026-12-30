// Tannenwald, Kicker-Fahnen, Rails, Zielbögen, Netze, Publikum, Sessellift
import * as THREE from '../../vendor/three.min.js';
import { mergeGeometries, RoundedBoxGeometry } from '../../vendor/three.min.js';
import { LEVEL, PIPE, LIP, wallHeight, KICKERS, RAILS, HALF_WIDTH, FINISH, END, START, groundHeight, railHeight } from '../track.js';
import { mulberry, clamp } from './noise.js';
import { texture, banner } from './textures.js';
import { buildTrees } from './trees.js';
import { visHeight } from './terrain.js';
import { NIGHT, LAMP, lamps, flood, neon, kickerNeon } from './light.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
// selbstleuchtend in der Nacht: Farbe wird heller als Weiß, damit sie glüht
const glow = (rgb, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(rgb[0] * k, rgb[1] * k, rgb[2] * k), toneMapped: false });
const std = (color, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.7, metalness: 0 }, o));

// ---------- Felsen (3D-Scans) mit Schneehaube ----------
function buildRocks(scene, rocks) {
  const rnd = mulberry(23);
  rocks.forEach(({ geo, map, normalMap }, kind) => {
    const mat = std(0xffffff, { map, normalMap, roughness: 0.95 });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vUpN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvUpN = normalize(mat3(instanceMatrix) * normal);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vUpN; float gSnow;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          gSnow = smoothstep(0.42, 0.62, vUpN.y + (diffuseColor.g - 0.3) * 0.5);
          diffuseColor.rgb = mix(diffuseColor.rgb * 0.8, vec3(0.88, 0.90, 0.94), gSnow);`)
        .replace('#include <normal_fragment_maps>', 'vec3 n0 = normal;\n#include <normal_fragment_maps>\nnormal = normalize(mix(normal, n0, gSnow * 0.75));');
    };
    const n = 70, im = new THREE.InstancedMesh(geo, mat, n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (let i = 0; i < n; i++) {
      const x = (rnd() < 0.5 ? -1 : 1) * (HALF_WIDTH + 3.5 + rnd() * 22), s = START + rnd() * (END - START), k = 0.9 + Math.pow(rnd(), 2.5) * (kind ? 3.2 : 5);
      m.compose(V(x, visHeight(x, s) - 0.17 * k, -s), q.setFromAxisAngle(V(0, 1, 0), rnd() * 7), V(k, k, k));
      im.setMatrixAt(i, m);
    }
    im.receiveShadow = true;
    scene.add(im);
  });
}

// ---------- Aufblasbarer Bogen ----------
function arch(scene, s, text, sub, c1, c2, color, fg) {
  const w = HALF_WIDTH - 2.5, y = groundHeight(0, s), h = 6.4;
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const a = Math.PI * (i / 24);
    pts.push(V(-Math.cos(a) * w, Math.pow(Math.sin(a), 0.38) * h - 0.3, 0));
  }
  const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.62, 16, false), std(color, { roughness: 0.42, envMapIntensity: 1, emissive: NIGHT ? color : 0x000000, emissiveIntensity: 0.42 }));
  tube.position.set(0, y, -s);
  tube.castShadow = true;
  const tex = banner(text, c1, c2, fg, sub);
  const front = new THREE.Mesh(new THREE.PlaneGeometry(12, 1.9), new THREE.MeshBasicMaterial({ map: tex, color: NIGHT ? 0xffffff : 0xdddddd }));
  front.position.set(0, y + h - 0.6, -s + 0.66);
  const back = front.clone(); back.rotation.y = Math.PI; back.position.z = -s - 0.66;
  scene.add(tube, front, back);
}

function buildRails(scene) {
  const steel = std(0xc8d2e0, { metalness: 0.9, roughness: 0.22, envMapIntensity: 1.2 });
  const coping = NIGHT ? [1, 0, 2, 3].map((i) => glow(neon(i), 1.9)) : [std(0xff2e74, { roughness: 0.35 }), std(0x10c6f0, { roughness: 0.35 })];
  const body = std(0x161a2c, { roughness: 0.5 });
  RAILS.forEach((r, ri) => {
    const pts = [];
    const n = Math.ceil((r.s1 - r.s0) / 2);
    for (let i = 0; i <= n; i++) {
      const s = r.s0 + (r.s1 - r.s0) * i / n;
      pts.push(V(r.x, railHeight(r, s), -s));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const add = (geo, mat, dx, dy) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(dx, dy, 0); mesh.castShadow = true; mesh.receiveShadow = true;
      scene.add(mesh);
    };
    // Gleitfläche mit zwei Stahlkanten
    for (const dx of [-0.3, 0.3]) add(new THREE.TubeGeometry(curve, n * 2, 0.055, 10, false), steel, dx, -0.05);
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[i + 1], len = a.distanceTo(b) + 0.03;
      const mid = a.clone().add(b).multiplyScalar(0.5);
      for (const [wdt, hgt, dy, mat] of [[0.6, 0.06, -0.09, body], [0.66, 0.1, -0.17, coping[ri % coping.length]]]) {
        const box = new THREE.Mesh(new THREE.BoxGeometry(wdt, hgt, len), mat);
        box.position.copy(mid); box.position.y += dy;
        box.lookAt(box.position.clone().add(b).sub(a));
        box.castShadow = true;
        scene.add(box);
      }
      if (i % 3 === 1 || i === 0) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, r.up, 8), steel);
        leg.position.set(a.x, a.y - r.up / 2 - 0.1, a.z);
        scene.add(leg);
      }
    }
  });
}

function buildFlags(scene) {
  const pole = std(0x20242e, { metalness: 0.6, roughness: 0.35 });
  const cloth = [std(0xff6a00, { side: THREE.DoubleSide }), std(0x0c5cff, { side: THREE.DoubleSide })];
  const flags = [];
  const tube = NIGHT && KICKERS.map((k) => glow(kickerNeon(k), 2.4));
  const flagGeo = new THREE.PlaneGeometry(1.1, 0.62, 10, 4); flagGeo.translate(0.55, 0, 0);
  for (const k of KICKERS) {
    for (const side of [-1, 1]) {
      const x = k.x + side * (k.w / 2 + 0.55), y = groundHeight(x, k.s - 0.5);
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.7, 6), pole);
      p.position.set(x, y + 1.3, -k.s); p.castShadow = true;
      const f = new THREE.Mesh(flagGeo.clone(), cloth[side < 0 ? 0 : 1]);
      f.position.set(x, y + 2.32, -k.s);
      f.userData.base = f.geometry.getAttribute('position').array.slice();
      f.userData.s = k.s;
      scene.add(p, f);
      if (tube) {                                // Leuchtstab an jeder Kante
        const l = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.7, 8), tube[KICKERS.indexOf(k)]);
        l.position.set(x, y + 0.95, -k.s + 0.12);
        scene.add(l);
      }
      flags.push(f);
    }
  }
  // Slalomstangen am Pistenrand
  const stick = new THREE.CylinderGeometry(0.045, 0.045, 1.5, 6);
  const mats = NIGHT ? [glow([1, 0.16, 0.05], 1.5), glow([0.06, 0.35, 1], 1.7)] : [std(0xff3d1f, { emissive: 0x400800 }), std(0x1565ff, { emissive: 0x001040 })];
  [-1, 1].forEach((side, i) => {
    const n = Math.floor((FINISH + 40) / 12);
    const im = new THREE.InstancedMesh(stick, mats[i], n);
    const m = new THREE.Matrix4();
    for (let j = 0; j < n; j++) {
      const s = j * 12, x = side * (HALF_WIDTH + 0.4);
      im.setMatrixAt(j, m.makeTranslation(x, groundHeight(x, s) + 0.7, -s));
    }
    scene.add(im);
  });
  return (time, sNow) => {
    for (const f of flags) {
      if (Math.abs(f.userData.s - sNow) > 90) continue;
      const a = f.geometry.getAttribute('position'), b = f.userData.base;
      for (let i = 0; i < a.count; i++) {
        const u = b[i * 3];
        a.setZ(i, Math.sin(u * 6 - time * 9 + f.position.x) * 0.11 * u);
        a.setY(i, b[i * 3 + 1] * (1 - u * 0.25) - u * u * 0.08);
      }
      a.needsUpdate = true;
      f.geometry.computeVertexNormals();
    }
  };
}

// ---------- Halfpipe: Leuchtband an der Kante, Fahnen, Zuschauer auf dem Rand ----------
function buildPipe(scene, atlas) {
  if (!PIPE.runs.length) return () => {};
  const mats = NIGHT ? [glow(neon(0), 2.3), glow(neon(1), 2.3)] : [std(0x10a8f0, { roughness: 0.35 }), std(0xff2e74, { roughness: 0.35 })];
  for (const p of PIPE.runs) {
    [-1, 1].forEach((side, i) => {
      const x = side * (LIP + 0.34), pts = [];
      for (let s = p.s0 + 9; s <= p.s1 - 9; s += 3) pts.push(V(x, groundHeight(x, s) + 0.05, -s));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.055, 6), mats[i]);
      scene.add(tube);
      // Höhenstangen: an ihnen sieht man, wie hoch der Sprung war
      const pole = std(0x20242e, { metalness: 0.6, roughness: 0.35 });
      for (let s = p.s0 + 26; s < p.s1 - 16; s += 36) {
        const px = side * (LIP + 1.0), y = groundHeight(px, s);
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 5.2, 8), pole); m.position.set(px, y + 2.6, -s); m.castShadow = true; scene.add(m);
        for (let h = 1; h <= 5; h++) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.13, 10), mats[h % 2 ? i : 1 - i]); r.position.set(px, y + h, -s); scene.add(r); }
      }
    });
  }
  // Zuschauer stehen in Gruppen auf dem Rand, nur in der eigentlichen Halfpipe-Strecke
  if (!PIPE.swing) return () => {};
  const rnd = mulberry(31), groups = PIPE.runs.map((p) => {
    const list = [];
    for (let s = p.s0 + 18; s < p.s1 - 14; s += 0.75) {
      if (Math.sin(s * 0.11) + Math.sin(s * 0.047 + 1) < -0.35) continue;
      const side = rnd() < 0.5 ? -1 : 1, x = side * (LIP + 1.7 + rnd() * 2.6), at = s + rnd();
      list.push({ x, y: groundHeight(x, at) - 0.1, s: at, side, ph: rnd() * 7, k: 0.92 + rnd() * 0.14, n: ((rnd() * 8) | 0) + (rnd() < 0.42 ? 8 : 0) });
    }
    return { p, update: people(scene, atlas, list) };
  });
  return (t, sNow, cheer) => { for (const g of groups) if (sNow > g.p.s0 - 90 && sNow < g.p.s1 + 10) g.update(t, 0.05 + cheer * 0.3); };
}

function buildNets(scene) {
  const net = texture((() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.strokeStyle = '#ff5a00'; g.lineWidth = 7;
    for (let i = -64; i < 128; i += 21) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.moveTo(i + 64, 0); g.lineTo(i, 64); g.stroke(); }
    g.fillStyle = '#ff5a00'; g.fillRect(0, 0, 64, 6);
    return c;
  })(), { repeat: true });
  const mat = std(0xffffff, { map: net, side: THREE.DoubleSide, alphaTest: 0.35, emissive: NIGHT ? 0x140600 : 0x3a1200 });
  for (const side of [-1, 1]) {
    const x = side * (HALF_WIDTH + 1.7), s0 = FINISH - 70, s1 = FINISH + 90, n = 80;
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const s = s0 + (s1 - s0) * i / n, y = groundHeight(x, s);
      pos.push(x, y, -s, x, y + 1.15, -s); uv.push((s - s0) / 1.1, 0, (s - s0) / 1.1, 1);
      if (i < n) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, mat));
  }
}

function buildAds(scene) {
  const ads = [['POWDER CO', '#e8272f', '#7a0d16'], ['NORTHPEAK', '#1a6dff', '#0a2a7a'], ['SEND IT', '#ffc21a', '#ff7a00', '#141414'], ['FROSTBITE', '#12b8a6', '#065a63'], ['BIG AIR', '#b43cff', '#4a0f8a'], ['SUMMIT', '#20242e', '#05060a']];
  const mats = ads.map(([t, a, b, fg]) => new THREE.MeshBasicMaterial({ map: banner(t, a, b, fg || '#fff'), color: NIGHT ? 0xf0f0f0 : 0xd8d8d8 }));
  const geo = new RoundedBoxGeometry(6.4, 1.05, 0.22, 3, 0.1);
  const frame = std(0x1b1f2e);
  const place = (s, side, i) => {
    const x = side * (HALF_WIDTH + 1.3), y = groundHeight(x, s);
    const b = new THREE.Mesh(geo, [frame, frame, frame, frame, mats[i % mats.length], mats[i % mats.length]]);
    b.position.set(x, y + 0.6, -s);
    b.rotation.order = 'YXZ';
    b.rotation.y = -side * Math.PI / 2;
    b.rotation.z = side * Math.atan(0.24);
    b.castShadow = true;
    scene.add(b);
  };
  for (let i = 0; i < 14; i++) place(FINISH - 48 + (i % 7) * 6.8, i < 7 ? -1 : 1, i);
  for (let i = 0; i < 8; i++) place(135 + i * 118, i % 2 ? 1 : -1, i + 2);
}

function buildCrowd(scene, atlas) {
  // Zuschauer: vorgerenderte Figuren (Fahrermodell ohne Board), 8 Typen, unten jubelnd
  const rnd = mulberry(77), all = [];
  for (let i = 0; i < 520; i++) {
    const side = i % 2 ? 1 : -1, row = rnd() * 3.6, s = FINISH - 52 + rnd() * 78;
    const x = side * (HALF_WIDTH + 2.6 + row);
    const n = ((rnd() * 8) | 0) + (rnd() < 0.42 ? 8 : 0);
    all.push({ n, x, y: groundHeight(x, s) - 0.1 + row * 0.22, s, side, ph: rnd() * 7, k: 0.92 + rnd() * 0.14 });
  }
  return people(scene, atlas, all);
}
function people(scene, atlas, all) {
  const lists = Array.from({ length: 16 }, (_, n) => all.filter((f) => f.n === n));
  const mat = new THREE.MeshBasicMaterial({ map: atlas, alphaTest: 0.5, side: THREE.DoubleSide, toneMapped: false });
  mat.alphaToCoverage = true;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0), col = new THREE.Color();
  const meshes = lists.map((list, n) => ({ list, n })).filter((e) => e.list.length).map(({ list, n }) => {
    const geo = new THREE.PlaneGeometry(1.1, 2.2); geo.translate(0, 1.1, 0);
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < 4; i++) uv.setXY(i, ((n % 8) + uv.getX(i)) / 8, ((n < 8 ? 1 : 0) + uv.getY(i)) / 2);
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    // links scheint ihnen die Sonne ins Gesicht, rechts stehen sie im Gegenlicht
    list.forEach((f, i) => {
      if (NIGHT) { const k = 0.25 + 0.8 * flood(f.side * 12, f.s); im.setColorAt(i, col.setRGB(0.95 * k, 0.9 * k, 0.85 * k)); } else im.setColorAt(i, f.side < 0 ? col.setRGB(1.55, 1.5, 1.45) : col.setRGB(0.62, 0.72, 0.9));
    });
    im.userData.list = list;
    scene.add(im);
    return im;
  });
  const update = (t, amp) => {
    for (const im of meshes) {
      im.userData.list.forEach((f, i) => {
        const bob = Math.max(0, Math.sin(t * 7 + f.ph)) * amp;
        q.setFromAxisAngle(up, -f.side * (Math.PI / 2 - 0.55));
        m.compose(V(f.x, f.y + bob, -f.s), q, V(f.k, f.k * (1 + bob * 0.06), f.k));
        im.setMatrixAt(i, m);
      });
      im.instanceMatrix.needsUpdate = true;
    }
  };
  update(0, 0);
  for (const im of meshes) im.computeBoundingSphere();
  return update;
}

// ---------- Flutlichtmasten mit Lichtkegel ----------
function buildLamps(scene, target) {
  if (!lamps.length) return;
  const steel = std(0x4a5264, { metalness: 0.7, roughness: 0.45 }), hot = glow([1, 0.94, 0.82], 7);
  const pole = new THREE.CylinderGeometry(0.13, 0.2, LAMP.h + 1.5, 8), head = new RoundedBoxGeometry(2.3, 1.0, 0.22, 2, 0.06), bulb = new THREE.CircleGeometry(0.19, 14);
  const spots = [], beam = new THREE.ConeGeometry(6.2, 13.5, 28, 1, true); beam.translate(0, -6.75, 0);
  const beams = new THREE.InstancedMesh(beam, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: `varying float vL, vF, vD; void main(){ vL = uv.y; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vec3 n = normalize(mat3(instanceMatrix) * normal), v = normalize(cameraPosition - w.xyz); vF = abs(dot(n, v)); vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: 'varying float vL, vF, vD; void main(){ float a = vL * vL * vF * vF * smoothstep(2.0, 14.0, vD) * exp(-vD * 0.006) * 0.17; gl_FragColor = vec4(vec3(1.0, 0.93, 0.80) * a, 1.0); }',
  }), lamps.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), down = V(0, -1, 0);
  lamps.forEach(({ s, side }, i) => {
    const x = side * LAMP.x, y0 = groundHeight(x, s), top = y0 + LAMP.h, aim = V(side * 3, groundHeight(side * 3, s), -s), at = V(x - side * 0.4, top, -s);
    const p = new THREE.Mesh(pole, steel); p.position.set(x, y0 + (LAMP.h - 1.5) / 2, -s); p.castShadow = true;
    const h = new THREE.Mesh(head, steel); h.position.copy(at); h.lookAt(aim);
    scene.add(p, h);
    for (let k = 0; k < 8; k++) {
      const b = new THREE.Mesh(bulb, hot);
      b.position.copy(V((k % 4 - 1.5) * 0.52, k < 4 ? 0.24 : -0.24, 0.13).applyQuaternion(h.quaternion).add(at)); b.quaternion.copy(h.quaternion);
      scene.add(b);
    }
    beams.setMatrixAt(i, m.compose(at, q.setFromUnitVectors(down, aim.sub(at).normalize()), V(1, 1, 1)));
    spots.push(at.x - side * 0.25, at.y - 0.15, at.z);
  });
  beams.frustumCulled = false; beams.renderOrder = 4;
  // Lichthof mit waagerechtem Strich wie bei einer Filmkamera
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(255,248,232,1)'); gr.addColorStop(0.06, 'rgba(255,240,214,.62)'); gr.addColorStop(0.22, 'rgba(255,226,190,.16)'); gr.addColorStop(0.6, 'rgba(190,205,255,.035)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  for (const [w, h, a] of [[128, 1.6, 0.5], [90, 4, 0.18]]) {
    g.save(); g.translate(128, 128); g.scale(w, h);
    const l = g.createRadialGradient(0, 0, 0, 0, 0, 1); l.addColorStop(0, `rgba(205,222,255,${a})`); l.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = l; g.fillRect(-1, -1, 2, 2); g.restore();
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
  const halo = new THREE.Points(geo, new THREE.PointsMaterial({ map: texture(c), color: new THREE.Color(1.5, 1.42, 1.3), size: 9, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  halo.frustumCulled = false; halo.renderOrder = 4;
  target.add(beams, halo);
}

function buildLift(scene) {
  const x = -(HALF_WIDTH + 11.5);
  const steel = std(0x5c6577, { metalness: 0.8, roughness: 0.4 });
  const seat = std(0xd12a32, { roughness: 0.5 });
  const towers = [];
  for (let s = 20; s < END; s += 95) {
    const base = visHeight(x, s), top = groundHeight(x, s) + 11;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, top - base, 10), steel);
    mast.position.set(x, (top + base) / 2, -s);
    const arm = new THREE.Mesh(new RoundedBoxGeometry(3.6, 0.28, 0.36, 2, 0.08), steel);
    arm.position.set(x, top, -s);
    scene.add(mast, arm);
    towers.push({ s, y: top - 0.2 });
  }
  const at = (s) => {
    let i = 0;
    while (i < towers.length - 2 && towers[i + 1].s < s) i++;
    const a = towers[i], b = towers[i + 1], u = clamp((s - a.s) / (b.s - a.s), 0, 1);
    return a.y + (b.y - a.y) * u - Math.sin(u * Math.PI) * 0.7;
  };
  const span = towers[towers.length - 1].s - towers[0].s;
  for (const dx of [-1.6, 1.6]) {
    const pts = [];
    for (let i = 0; i <= 260; i++) { const s = towers[0].s + span * i / 260; pts.push(V(x + dx, at(s), -s)); }
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 520, 0.035, 4), steel));
  }
  const hang = new THREE.CylinderGeometry(0.035, 0.035, 2.2, 5); hang.translate(0, -1.1, 0);
  const bench = new RoundedBoxGeometry(1.7, 0.14, 0.55, 2, 0.05); bench.translate(0, -2.2, 0);
  const back = new RoundedBoxGeometry(1.7, 0.6, 0.1, 2, 0.04); back.translate(0, -1.9, -0.28);
  const chairGeo = mergeGeometries([bench, back]);
  const chairs = [];
  for (let i = 0; i < 40; i++) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(hang, steel), new THREE.Mesh(chairGeo, seat));
    scene.add(g);
    chairs.push({ g, side: i % 2 ? 1 : -1, off: (i / 40) * span });
  }
  return (time) => {
    for (const c of chairs) {
      const s = towers[0].s + (((c.off - c.side * time * 2.4) % span) + span) % span;
      c.g.position.set(x + c.side * 1.6, at(s), -s);
    }
  };
}

// Viele kleine feste Teile zu wenigen Netzen verschmelzen (schont das Handy)
function mergeStatic(from, to) {
  const groups = new Map();
  for (const m of from.children.slice()) {
    if (!m.isMesh || m.isInstancedMesh || Array.isArray(m.material) || m.userData.base) { to.add(m); continue; }
    m.updateMatrixWorld(true);
    let g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    if (g.index) g = g.toNonIndexed();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    const key = m.material.uuid + '|' + Math.floor(-m.getWorldPosition(V()).z / 260) + '|' + m.castShadow;
    if (!groups.has(key)) groups.set(key, { mat: m.material, cast: m.castShadow, list: [] });
    groups.get(key).list.push(g);
  }
  for (const { mat, cast, list } of groups.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(list), mat);
    mesh.castShadow = cast; mesh.receiveShadow = true;
    to.add(mesh);
  }
}

export function buildScenery(target, spots, world) {
  const scene = new THREE.Group();
  buildTrees(target, spots, world.trees);
  buildRocks(scene, world.rocks);
  buildRails(scene);
  const flags = buildFlags(scene);
  buildNets(scene);
  buildAds(scene);
  buildLamps(scene, target);
  const crowd = buildCrowd(scene, world.crowd), pipe = buildPipe(scene, world.crowd);
  const lift = buildLift(scene);
  arch(scene, 7, 'GIPFEL KING', 'START', '#0b2b78', '#1a6dff', 0x1456e0, '#fff');
  arch(scene, FINISH, 'FINISH', LEVEL.name + ' OPEN', '#ff7a00', '#ff2e5b', 0xf0332b, '#fff');
  mergeStatic(scene, target);
  return (time, sNow, cheer) => {
    flags(time, sNow);
    lift(time);
    pipe(time, sNow, cheer);
    if (Math.abs(sNow - FINISH) < 120) crowd(time, 0.06 + cheer * 0.3);
  };
}
