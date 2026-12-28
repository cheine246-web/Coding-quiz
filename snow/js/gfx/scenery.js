// Tannenwald, Kicker-Fahnen, Rails, Zielbögen, Netze, Publikum, Sessellift
import * as THREE from '../../vendor/three.min.js';
import { mergeGeometries, RoundedBoxGeometry } from '../../vendor/three.min.js';
import { KICKERS, RAILS, HALF_WIDTH, FINISH, END, START, groundHeight, railHeight } from '../track.js';
import { mulberry, clamp } from './noise.js';
import { branchTexture, texture, banner, fanTexture } from './textures.js';
import { visHeight } from './terrain.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const std = (color, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.7, metalness: 0 }, o));

// ---------- Bäume ----------
export function treeSpots() {
  const rnd = mulberry(11), out = [];
  for (let s = START - 25; s < END + 30; s += 2.3) {
    for (const side of [-1, 1]) {
      if (rnd() < 0.62) out.push({ x: side * (HALF_WIDTH + 5.5 + rnd() * 8), s: s + rnd() * 2, k: 0.7 + rnd() * 0.75, v: (rnd() * 3) | 0, r: rnd() * 7 });
      if (rnd() < 0.8) out.push({ x: side * (HALF_WIDTH + 13 + rnd() * 18), s: s + rnd() * 2, k: 0.9 + rnd() * 0.9, v: (rnd() * 3) | 0, r: rnd() * 7 });
      if (rnd() < 0.5) out.push({ x: side * (HALF_WIDTH + 30 + rnd() * 30), s: s + rnd() * 2, k: 1 + rnd(), v: (rnd() * 3) | 0, r: rnd() * 7 });
    }
  }
  return out;
}

// eine Tanne aus Zweig-Karten: Etagen nach oben kleiner, Zweige hängen nach unten
function firGeometry(seed, tiers, per) {
  const rnd = mulberry(seed);
  const pos = [], uv = [], nor = [], col = [], idx = [];
  const H = 6.2;
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1), y = 0.75 + f * (H - 1.2), len = 2.15 * Math.pow(1 - f, 0.82) + 0.42;
    for (let b = 0; b < per; b++) {
      const a = (b / per) * Math.PI * 2 + t * 2.4 + rnd() * 0.5, L = len * (0.82 + rnd() * 0.36);
      const dir = V(Math.cos(a), 0, Math.sin(a)), side = V(-dir.z, 0, dir.x);
      const droop = 0.28 + rnd() * 0.22 + (1 - f) * 0.12, wid = L * 0.46;
      const pts = [
        [dir.clone().multiplyScalar(0.05).setY(y + 0.12), 0.0],
        [dir.clone().multiplyScalar(L * 0.55).setY(y - L * droop * 0.42), 0.55],
        [dir.clone().multiplyScalar(L).setY(y - L * droop * 0.62), 1.0],
      ];
      const base = pos.length / 3;
      const shade = 0.62 + f * 0.38 + rnd() * 0.1;
      pts.forEach(([p, v], i) => {
        for (const s of [-1, 1]) {
          const q = p.clone().addScaledVector(side, s * wid);
          if (i === 1) q.y -= 0.1;
          pos.push(q.x, q.y, q.z); uv.push(s < 0 ? 0 : 1, v);
          const n = V(dir.x, 0.85, dir.z).addScaledVector(side, s * 0.35).normalize();
          nor.push(n.x, n.y, n.z);
          const c = shade * (i === 0 ? 0.55 : 1);
          col.push(c, c, c);
        }
      });
      for (let i = 0; i < 2; i++) {
        const k = base + i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
  }
  // Wipfel: zwei gekreuzte Karten
  for (const a of [0, Math.PI / 2]) {
    const side = V(Math.cos(a), 0, Math.sin(a)), base = pos.length / 3;
    for (const [y, v] of [[H - 1.0, 0], [H + 0.35, 1]]) {
      for (const s of [-1, 1]) {
        pos.push(side.x * s * 0.34, y, side.z * s * 0.34); uv.push(s < 0 ? 0 : 1, v);
        nor.push(side.x * s * 0.5, 0.8, side.z * s * 0.5); col.push(1, 1, 1);
      }
    }
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

function buildTrees(scene, spots) {
  const tex = texture(branchTexture(3, 0.85), { aniso: 4 });
  const leaf = std(0xffffff, { map: tex, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.42, roughness: 0.95, envMapIntensity: 0.45, emissive: 0x071413 });
  leaf.alphaToCoverage = true;
  // Normalen auf der Rückseite nicht umdrehen, sonst werden Zweige von unten schwarz
  leaf.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  const trunkGeo = new THREE.CylinderGeometry(0.06, 0.24, 5.2, 7); trunkGeo.translate(0, 2.5, 0);
  const trunk = std(0x3b281c, { roughness: 1 });
  const variants = [firGeometry(1, 13, 7), firGeometry(2, 11, 6), firGeometry(3, 15, 7)];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0);
  for (let a = START - 25; a < END + 30; a += 110) {
    for (let v = 0; v < 3; v++) {
      const part = spots.filter((t) => t.v === v && t.s >= a && t.s < a + 110);
      if (!part.length) continue;
      for (const [geo, mat] of [[variants[v], leaf], [trunkGeo, trunk]]) {
        const im = new THREE.InstancedMesh(geo, mat, part.length);
        part.forEach((t, i) => {
          m.compose(V(t.x, visHeight(t.x, t.s) - 0.25, -t.s), q.setFromAxisAngle(up, t.r), V(t.k, t.k * (0.9 + (t.r % 1) * 0.25), t.k));
          im.setMatrixAt(i, m);
        });
        im.computeBoundingSphere();
        scene.add(im);
      }
    }
  }
}

function buildRocks(scene) {
  const rnd = mulberry(23), geo = new THREE.IcosahedronGeometry(1, 3);
  const p = geo.getAttribute('position'), col = new Float32Array(p.count * 3), v = V();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = 1 + 0.32 * Math.sin(v.x * 3.1 + v.y * 5.3) * Math.sin(v.z * 4.2) + 0.16 * Math.sin(v.x * 9 + v.z * 7 + v.y * 8);
    v.multiplyScalar(n); v.y *= 0.62;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  const no = geo.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    const snow = no.getY(i) > 0.55;
    col.set(snow ? [0.82, 0.86, 0.94] : [0.09, 0.095, 0.11], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const im = new THREE.InstancedMesh(geo, std(0xffffff, { vertexColors: true, roughness: 0.92, flatShading: true }), 130);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  for (let i = 0; i < 130; i++) {
    const x = (rnd() < 0.5 ? -1 : 1) * (HALF_WIDTH + 4 + rnd() * 24), s = START + rnd() * (END - START), k = 0.4 + Math.pow(rnd(), 3) * 2.6;
    m.compose(V(x, visHeight(x, s) - 0.1, -s), q.setFromAxisAngle(V(0, 1, 0), rnd() * 7), V(k, k, k));
    im.setMatrixAt(i, m);
  }
  im.receiveShadow = true;
  scene.add(im);
}

// ---------- Aufblasbarer Bogen ----------
function arch(scene, s, text, sub, c1, c2, color, fg) {
  const w = HALF_WIDTH - 2.5, y = groundHeight(0, s), h = 6.4;
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const a = Math.PI * (i / 24);
    pts.push(V(-Math.cos(a) * w, Math.pow(Math.sin(a), 0.38) * h - 0.3, 0));
  }
  const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.62, 16, false), std(color, { roughness: 0.42, envMapIntensity: 1 }));
  tube.position.set(0, y, -s);
  tube.castShadow = true;
  const tex = banner(text, c1, c2, fg, sub);
  const front = new THREE.Mesh(new THREE.PlaneGeometry(12, 1.9), new THREE.MeshBasicMaterial({ map: tex, color: 0xdddddd }));
  front.position.set(0, y + h - 0.6, -s + 0.66);
  const back = front.clone(); back.rotation.y = Math.PI; back.position.z = -s - 0.66;
  scene.add(tube, front, back);
}

function buildRails(scene) {
  const steel = std(0xc8d2e0, { metalness: 0.9, roughness: 0.22, envMapIntensity: 1.2 });
  const coping = [std(0xff2e74, { roughness: 0.35 }), std(0x10c6f0, { roughness: 0.35 })];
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
      for (const [wdt, hgt, dy, mat] of [[0.6, 0.06, -0.09, body], [0.66, 0.1, -0.17, coping[ri % 2]]]) {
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
      flags.push(f);
    }
  }
  // Slalomstangen am Pistenrand
  const stick = new THREE.CylinderGeometry(0.045, 0.045, 1.5, 6);
  const mats = [std(0xff3d1f, { emissive: 0x400800 }), std(0x1565ff, { emissive: 0x001040 })];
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

function buildNets(scene) {
  const net = texture((() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.strokeStyle = '#ff5a00'; g.lineWidth = 7;
    for (let i = -64; i < 128; i += 21) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.moveTo(i + 64, 0); g.lineTo(i, 64); g.stroke(); }
    g.fillStyle = '#ff5a00'; g.fillRect(0, 0, 64, 6);
    return c;
  })(), { repeat: true });
  const mat = std(0xffffff, { map: net, side: THREE.DoubleSide, alphaTest: 0.35, emissive: 0x3a1200 });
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
  const mats = ads.map(([t, a, b, fg]) => new THREE.MeshBasicMaterial({ map: banner(t, a, b, fg || '#fff'), color: 0xd8d8d8 }));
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

function buildCrowd(scene) {
  const rnd = mulberry(77);
  const looks = [['#e8272f', '#111'], ['#ffc21a', '#1a6dff'], ['#1a6dff', '#fff'], ['#12b86a', '#111'], ['#ff6a00', '#20242e'], ['#b43cff', '#ffc21a'], ['#e9eef8', '#e8272f'], ['#20242e', '#12d8ff']];
  const geo = new THREE.PlaneGeometry(0.95, 1.9); geo.translate(0, 0.95, 0);
  const groups = looks.map(([j, h], i) => {
    const mat = std(0xffffff, { map: fanTexture(j, h, i % 3 === 0), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1, emissive: 0x151a28 });
    mat.alphaToCoverage = true;
    return { mat, list: [] };
  });
  for (let i = 0; i < 620; i++) {
    const side = i % 2 ? 1 : -1, row = rnd() * 3.6;
    const x = side * (HALF_WIDTH + 2.6 + row), s = FINISH - 52 + rnd() * 78;
    groups[(rnd() * groups.length) | 0].list.push({ x, y: groundHeight(x, s) - 0.1 + row * 0.22, s, side, ph: rnd() * 7, k: 0.85 + rnd() * 0.3 });
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0);
  const meshes = groups.map((g) => {
    const im = new THREE.InstancedMesh(geo, g.mat, Math.max(1, g.list.length));
    im.userData.list = g.list;
    scene.add(im);
    return im;
  });
  const update = (t, amp) => {
    for (const im of meshes) {
      im.userData.list.forEach((f, i) => {
        const bob = Math.max(0, Math.sin(t * 8 + f.ph)) * amp;
        q.setFromAxisAngle(up, -f.side * (Math.PI / 2 - 0.55));
        m.compose(V(f.x, f.y + bob, -f.s), q, V(f.k, f.k, f.k));
        im.setMatrixAt(i, m);
      });
      im.instanceMatrix.needsUpdate = true;
    }
  };
  update(0, 0);
  for (const im of meshes) im.computeBoundingSphere();
  return update;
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

export function buildScenery(scene, spots) {
  buildTrees(scene, spots);
  buildRocks(scene);
  buildRails(scene);
  const flags = buildFlags(scene);
  buildNets(scene);
  buildAds(scene);
  const crowd = buildCrowd(scene);
  const lift = buildLift(scene);
  arch(scene, 7, 'GIPFEL KING', 'START', '#0b2b78', '#1a6dff', 0x1456e0, '#fff');
  arch(scene, FINISH, 'FINISH', 'GIPFEL PARK OPEN', '#ff7a00', '#ff2e5b', 0xf0332b, '#fff');
  return (time, sNow, cheer) => {
    flags(time, sNow);
    lift(time);
    if (Math.abs(sNow - FINISH) < 120) crowd(time, 0.06 + cheer * 0.3);
  };
}
