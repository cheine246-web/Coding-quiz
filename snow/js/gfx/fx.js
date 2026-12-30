// Pulverschnee, Funken und Schneefall
import * as THREE from '../../vendor/three.min.js';
import { softDot, canvas, texture } from './textures.js';
import { NIGHT } from './light.js';

// Pulverschnee ist unbeleuchtet: nachts entsprechend dunkler zeichnen
const SNOW = NIGHT ? 0.5 : 1;

function particleMaterial(map, additive) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { map: { value: map }, scale: { value: 400 } },
    vertexShader: `attribute float size, alpha, rot; attribute vec3 tint; uniform float scale;
      varying float vA, vR; varying vec3 vC;
      void main(){ vA = alpha; vC = tint; vR = rot;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = min(size * scale / -mv.z, 512.0);
        vA *= smoothstep(0.6, 2.2, -mv.z);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D map; varying float vA, vR; varying vec3 vC;
      void main(){ vec2 p = gl_PointCoord - 0.5; float c = cos(vR), s = sin(vR);
        float a = texture2D(map, mat2(c, -s, s, c) * p + 0.5).a * vA;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vC, a); }`,
  });
}

class Pool {
  constructor(scene, n, map, additive) {
    this.n = n; this.i = 0;
    const g = new THREE.BufferGeometry();
    const attr = (name, k) => { const a = new THREE.BufferAttribute(new Float32Array(n * k), k); g.setAttribute(name, a); return a; };
    this.pos = attr('position', 3); this.size = attr('size', 1); this.alpha = attr('alpha', 1); this.rot = attr('rot', 1); this.tint = attr('tint', 3);
    this.p = Array.from({ length: n }, () => ({ life: 0, max: 1, vx: 0, vy: 0, vz: 0, s0: 0, s1: 0, a: 0, g: 0, drag: 0 }));
    this.mat = particleMaterial(map, additive);
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }
  spawn(x, y, z, o) {
    const i = this.i++ % this.n, p = this.p[i];
    this.pos.array.set([x, y, z], i * 3);
    this.tint.array.set(o.color, i * 3);
    this.rot.array[i] = Math.random() * 6.28;
    Object.assign(p, { life: o.life, max: o.life, vx: o.vx, vy: o.vy, vz: o.vz, s0: o.s0, s1: o.s1, a: o.a, g: o.g, drag: o.drag });
  }
  update(dt) {
    const pos = this.pos.array;
    for (let i = 0; i < this.n; i++) {
      const p = this.p[i];
      if (p.life <= 0) { this.alpha.array[i] = 0; continue; }
      p.life -= dt;
      const k = Math.max(0, p.life / p.max), d = Math.max(0, 1 - p.drag * dt);
      p.vx *= d; p.vz *= d; p.vy = p.vy * d - p.g * dt;
      pos[i * 3] += p.vx * dt; pos[i * 3 + 1] += p.vy * dt; pos[i * 3 + 2] += p.vz * dt;
      this.size.array[i] = p.s1 + (p.s0 - p.s1) * k;
      this.alpha.array[i] = p.a * Math.min(1, k * 1.8) * Math.min(1, (1 - k) * 8 + 0.3);
      this.rot.array[i] += dt * 0.7;
    }
    for (const a of [this.pos, this.size, this.alpha, this.rot, this.tint]) a.needsUpdate = true;
  }
}

// Leuchtband hinter dem Board (Schub, Drehungen)
class Trail {
  constructor(scene, color) {
    this.n = 40; this.pts = [];
    const g = new THREE.BufferGeometry(), idx = [];
    this.pos = new THREE.BufferAttribute(new Float32Array(this.n * 6), 3);
    this.al = new THREE.BufferAttribute(new Float32Array(this.n * 2), 1);
    g.setAttribute('position', this.pos); g.setAttribute('al', this.al);
    for (let i = 0; i < this.n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    const c = new THREE.Color(color).multiplyScalar(NIGHT ? 1.5 : 1.25);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: NIGHT ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { color: { value: c } },
      vertexShader: 'attribute float al; varying float a; void main(){ a = al; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 color; varying float a; void main(){ gl_FragColor = vec4(mix(color, vec3(1.6), a * a * 0.18), a * ${NIGHT ? '0.5' : '0.45'}); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
    scene.add(this.mesh);
  }
  update(dt, a, b, power) {
    const P = this.pts, head = P[0];
    for (const p of P) p.t += dt;
    if (!head || (head.x - a.x) ** 2 + (head.y - a.y) ** 2 + (head.z - a.z) ** 2 > 0.09) P.unshift({ t: 0, k: power, x: a.x, y: a.y, z: a.z, X: b.x, Y: b.y, Z: b.z });
    if (P.length > this.n) P.length = this.n;
    let live = false;
    for (let i = 0; i < this.n; i++) {
      const p = P[i] || P[P.length - 1], k = P[i] ? p.k * Math.max(0, 1 - p.t / 0.75) * (1 - i / this.n) : 0;
      this.pos.array.set([p.x, p.y, p.z, p.X, p.Y, p.Z], i * 6);
      this.al.array[i * 2] = this.al.array[i * 2 + 1] = k;
      if (k > 0.01) live = true;
    }
    this.mesh.visible = live;
    this.pos.needsUpdate = true; this.al.needsUpdate = true;
  }
  dispose(scene) { scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

export function createFx(scene) {
  const dot = softDot();
  const powder = new Pool(scene, 900, dot, false);
  const grains = new Pool(scene, 700, dot, false);
  const sparks = new Pool(scene, 160, dot, true);
  const glow = new Pool(scene, 620, dot, true);
  const paper = new Pool(scene, 260, texture(canvas(32, 32, (g) => { g.fillStyle = '#fff'; g.fillRect(9, 5, 14, 22); })), false);
  const PARTY = [[1, 0.12, 0.35], [0.05, 0.6, 1], [1, 0.62, 0.05], [0.3, 0.95, 0.15], [0.75, 0.2, 1]];
  const queue = [];                          // zeitversetzte Effekte { t, dur, fn }
  // Druckwelle auf dem Schnee
  const rings = Array.from({ length: 3 }, () => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.72, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    m.visible = false; m.renderOrder = 3; m.userData.t = 9; scene.add(m);
    return m;
  });
  let ringI = 0;
  const rnd = (a) => (Math.random() - 0.5) * a;

  // Schneefall in einem Würfel, der mit der Kamera wandert
  const N = 700, base = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) base.set([Math.random() * 36, Math.random() * 18, Math.random() * 36], i * 3);
  const sg = new THREE.BufferGeometry();
  const sp = new THREE.BufferAttribute(new Float32Array(N * 3), 3);
  sg.setAttribute('position', sp);
  const flakes = new THREE.Points(sg, new THREE.PointsMaterial({ map: dot, color: NIGHT ? 0xaab4c8 : 0xffffff, size: 0.1, transparent: true, opacity: 0.85, depthWrite: false }));
  // Flocken direkt vor der Linse würden das ganze Bild verschleiern: Größe begrenzen, ganz nahe ausblenden
  flakes.material.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\ngl_PointSize = min(gl_PointSize, 22.0);\nif (-mvPosition.z < 1.2) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
  };
  flakes.frustumCulled = false;
  scene.add(flakes);
  const wrap = (v, m) => ((v % m) + m) % m;

  const fx = {
    trail: (color) => new Trail(scene, color),
    ring(x, y, z, size, tilt, bank = 0) {
      const m = rings[ringI++ % rings.length];
      m.position.set(x - Math.sin(bank) * 0.12, y + 0.12 * Math.cos(bank), z); m.rotation.order = 'ZXY'; m.rotation.x = -tilt; m.rotation.z = bank; m.userData.t = 0; m.userData.size = size; m.visible = true;
    },
    // Blitzlicht im Publikum
    blitz(x, y, z) { glow.spawn(x, y, z, { color: [7, 7.4, 8], life: 0.16, vx: 0, vy: 0, vz: 0, s0: 2.6, s1: 0.4, a: 1, g: 0, drag: 0 }); },
    // Flammen neben dem Kicker
    flame(x, y, z) {
      queue.push({ t: 0, dur: 0.5, fn: (dt) => {
        for (let k = Math.ceil(dt * 170); k > 0; k--) glow.spawn(x + rnd(0.3), y + 0.2, z + rnd(0.3), { color: [2.6, 0.75 + Math.random() * 0.6, 0.12], life: 0.3 + Math.random() * 0.35, vx: rnd(1.3), vy: 8 + Math.random() * 5, vz: rnd(1.3), s0: 0.7, s1: 0.2, a: 0.4, g: -2, drag: 1.5 });
      } });
    },
    firework(x, y, z, delay = 0) {
      queue.push({ t: -delay, dur: 0, fn: () => {
        const c = PARTY[(Math.random() * PARTY.length) | 0], n = 58;
        glow.spawn(x, y, z, { color: [9, 9, 9], life: 0.2, vx: 0, vy: 0, vz: 0, s0: 7, s1: 1, a: 0.8, g: 0, drag: 0 });
        for (let k = 0; k < n; k++) {
          const u = Math.random() * 2 - 1, a = Math.random() * 6.283, q = Math.sqrt(1 - u * u), v = 8.5 + Math.random() * 2;
          glow.spawn(x, y, z, { color: c.map((e) => e * 6 + 0.4), life: 0.9 + Math.random() * 0.7, vx: Math.cos(a) * q * v, vy: u * v, vz: Math.sin(a) * q * v, s0: 0.55, s1: 0.16, a: 1, g: 3.4, drag: 1.1 });
        }
      } });
    },
    confetti(x, y, z, side) {
      for (let k = 0; k < 100; k++) {
        const c = PARTY[(Math.random() * PARTY.length) | 0].map((e) => e * (NIGHT ? 0.8 : 1));
        paper.spawn(x, y, z, { color: c, life: 2.4 + Math.random() * 1.6, vx: -side * (2 + Math.random() * 9), vy: 6 + Math.random() * 8, vz: rnd(9), s0: 0.24, s1: 0.2, a: 1, g: 4.6, drag: 1.1 });
      }
    },
    // große Wolke (Landung, Sturz)
    burst(x, y, z, n, speed) {
      for (let k = 0; k < n * 0.6; k++) {
        powder.spawn(x + rnd(1), y + Math.random() * 0.2, z + rnd(1), { color: [0.92 * SNOW, 0.95 * SNOW, SNOW], life: 0.6 + Math.random() * 0.7, vx: rnd(speed), vy: Math.random() * speed * 0.34, vz: rnd(speed) - 2, s0: 0.25, s1: 1.2 + Math.random() * 0.9, a: 0.30, g: 1.6, drag: 2.2 });
      }
      for (let k = 0; k < n; k++) {
        grains.spawn(x + rnd(0.8), y + 0.05, z + rnd(0.8), { color: [SNOW, SNOW, SNOW], life: 0.4 + Math.random() * 0.6, vx: rnd(speed * 1.6), vy: Math.random() * speed * 0.8, vz: rnd(speed * 1.6) - 3, s0: 0.11, s1: 0.04, a: 1, g: 9, drag: 0.4 });
      }
    },
    // Schneefahne hinter der Kante
    spray(x, y, z, side, power, vx, vz, vy = 0) {
      const n = 1 + Math.round(power * 3);
      for (let k = 0; k < n; k++) {
        powder.spawn(x + rnd(0.4), y + 0.05, z + rnd(0.5), { color: [0.93 * SNOW, 0.96 * SNOW, SNOW], life: 0.35 + Math.random() * 0.45, vx: vx * 0.6 + side * power * 3 + rnd(1.2), vy: vy * 0.6 + 0.4 + Math.random() * power * 2.4, vz: vz * 0.6 + rnd(1.2), s0: 0.14, s1: 0.45 + power * 0.8, a: 0.16 + power * 0.26, g: 3.5, drag: 1.6 });
        if (power > 0.3) grains.spawn(x + rnd(0.3), y + 0.05, z + rnd(0.3), { color: [SNOW, SNOW, SNOW], life: 0.3 + Math.random() * 0.3, vx: vx * 0.7 + side * power * 5 + rnd(2), vy: vy * 0.7 + 1 + Math.random() * 3, vz: vz * 0.7 + rnd(2), s0: 0.07, s1: 0.03, a: 0.95, g: 10, drag: 0.5 });
      }
    },
    spark(x, y, z, vz) {
      for (let k = 0; k < 3; k++) sparks.spawn(x + rnd(0.5), y, z + rnd(0.4), { color: [9, 4.2, 1], life: 0.15 + Math.random() * 0.3, vx: rnd(3.5), vy: Math.random() * 2.5, vz: vz * 0.5 + rnd(2), s0: 0.1, s1: 0.02, a: 1, g: 9, drag: 0.5 });
    },
    update(dt, time, cam, pixelHeight, fov) {
      const scale = pixelHeight / (2 * Math.tan((fov * Math.PI) / 360));
      for (let i = queue.length - 1; i >= 0; i--) {
        const q = queue[i];
        q.t += dt;
        if (q.t < 0) continue;
        q.fn(dt);
        if (q.t >= q.dur) queue.splice(i, 1);
      }
      for (const m of rings) {
        if (!m.visible) continue;
        const k = (m.userData.t += dt) / 0.45;
        m.scale.setScalar(m.userData.size * (0.25 + 0.75 * Math.sqrt(k)));
        m.material.opacity = 0.75 * (1 - k); m.visible = k < 1;
      }
      for (const p of [powder, grains, sparks, glow, paper]) { p.mat.uniforms.scale.value = scale; p.update(dt); }
      const c = cam.position;
      for (let i = 0; i < N; i++) {
        const x = base[i * 3] + Math.sin(time * 0.7 + i) * 0.5, y = base[i * 3 + 1] - time * 1.3, z = base[i * 3 + 2] + Math.cos(time * 0.5 + i) * 0.4;
        sp.array[i * 3] = c.x - 18 + wrap(x - c.x, 36);
        sp.array[i * 3 + 1] = c.y - 9 + wrap(y - c.y, 18);
        sp.array[i * 3 + 2] = c.z - 30 + wrap(z - c.z, 36);
      }
      sp.needsUpdate = true;
    },
  };
  return fx;
}
