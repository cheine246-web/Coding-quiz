// Funken, Staub, Konfetti, Feuerwerk, Blitzlichter, Leuchtband und Kontaktschatten
import * as THREE from '../../vendor/three.min.js';
import { softDot, canvas, texture } from './textures.js';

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
    const c = new THREE.Color(color).multiplyScalar(1.3);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending,
      uniforms: { color: { value: c } },
      vertexShader: 'attribute float al; varying float a; void main(){ a = al; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 color; varying float a; void main(){ gl_FragColor = vec4(mix(color, vec3(1.6), a * a * 0.18), a * 0.5); }`,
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
      const p = P[i] || P[P.length - 1], k = P[i] ? p.k * Math.max(0, 1 - p.t / 0.5) * (1 - i / this.n) : 0;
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
  const dot = softDot(), dust = new Pool(scene, 260, dot, false), sparks = new Pool(scene, 320, dot, true), glow = new Pool(scene, 620, dot, true);
  const paper = new Pool(scene, 320, texture(canvas(32, 32, (g) => { g.fillStyle = '#fff'; g.fillRect(9, 5, 14, 22); })), false);
  const PARTY = [[1, 0.12, 0.35], [0.05, 0.6, 1], [1, 0.62, 0.05], [0.3, 0.95, 0.15], [0.75, 0.2, 1]], queue = [], rnd = (a) => (Math.random() - 0.5) * a;
  // Kontaktschatten direkt unter dem Board
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: texture(canvas(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 4, 64, 64, 62); r.addColorStop(0, 'rgba(0,0,0,1)'); r.addColorStop(0.45, 'rgba(0,0,0,.62)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); })), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  blob.renderOrder = 2; scene.add(blob); const up = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3(), q = new THREE.Quaternion();
  return {
    trail: (color) => new Trail(scene, color),
    blob(p, nor, fwd, h, w = 0.42, l = 1.15) { const k = Math.max(0, 1 - h / 1.6); blob.visible = k > 0.02; n.set(...nor); blob.quaternion.setFromUnitVectors(up, n); const f = new THREE.Vector3(0, 0, -1).applyQuaternion(blob.quaternion), a = Math.atan2(new THREE.Vector3().crossVectors(f, fwd).dot(n), f.dot(fwd)); blob.quaternion.premultiply(q.setFromAxisAngle(n, a)); blob.position.set(...p).addScaledVector(n, 0.006); blob.scale.set(w * (1 + h * 0.7), 1, l * (1 + h * 0.4)); blob.material.opacity = 0.62 * k * k; },
    blitz(x, y, z) { glow.spawn(x, y, z, { color: [2.6, 2.8, 3.2], life: 0.13, vx: 0, vy: 0, vz: 0, s0: 0.8, s1: 0.3, a: 1, g: 0, drag: 0 }); },
    dust(x, y, z, k, vx = 0, vz = 0) { for (let i = 0; i < 3 + k * 9; i++) dust.spawn(x + rnd(0.5), y + 0.04, z + rnd(0.5), { color: [0.52, 0.49, 0.44], life: 0.35 + Math.random() * 0.5, vx: vx * 0.25 + rnd(1.6), vy: 0.2 + Math.random() * 0.7 * k, vz: vz * 0.25 + rnd(1.6), s0: 0.12, s1: 0.45 + k * 0.35, a: 0.10 + 0.10 * k, g: 0.4, drag: 2.5 }); },
    spark(p, v, metal) { for (let k = 0; k < (metal ? 6 : 2); k++) sparks.spawn(p[0] + rnd(0.12), p[1] + 0.02, p[2] + rnd(0.12), { color: [5.5, 1.9, 0.25], life: 0.12 + Math.random() * 0.4, vx: v[0] * 0.55 + rnd(2.4), vy: Math.random() * 2.2, vz: v[2] * 0.55 + rnd(2.4), s0: 0.034, s1: 0.008, a: 1, g: 9, drag: 0.6 }); },
    firework(x, y, z, delay = 0) { queue.push({ t: -delay, fn: () => { const c = PARTY[(Math.random() * PARTY.length) | 0]; glow.spawn(x, y, z, { color: [9, 9, 9], life: 0.2, vx: 0, vy: 0, vz: 0, s0: 7, s1: 1, a: 0.8, g: 0, drag: 0 }); for (let k = 0; k < 58; k++) { const u = Math.random() * 2 - 1, a = Math.random() * 6.283, s = Math.sqrt(1 - u * u), v = 8.5 + Math.random() * 2; glow.spawn(x, y, z, { color: c.map((e) => e * 6 + 0.4), life: 0.9 + Math.random() * 0.7, vx: Math.cos(a) * s * v, vy: u * v, vz: Math.sin(a) * s * v, s0: 0.55, s1: 0.16, a: 1, g: 3.4, drag: 1.1 }); } } }); },
    confetti(x, y, z, dx, dz, n = 90) { for (let k = 0; k < n; k++) paper.spawn(x, y, z, { color: PARTY[(Math.random() * PARTY.length) | 0].map((e) => e * 0.6), life: 2.4 + Math.random() * 1.8, vx: dx * (3 + Math.random() * 8) + rnd(6), vy: 5 + Math.random() * 7, vz: dz * (3 + Math.random() * 8) + rnd(6), s0: 0.16, s1: 0.13, a: 1, g: 4.4, drag: 1.1 }); },
    update(dt, pixelHeight, fov) {
      const scale = pixelHeight / (2 * Math.tan((fov * Math.PI) / 360));
      for (let i = queue.length - 1; i >= 0; i--) { const e = queue[i]; e.t += dt; if (e.t >= 0) { e.fn(); queue.splice(i, 1); } }
      for (const p of [dust, sparks, glow, paper]) { p.mat.uniforms.scale.value = scale; p.update(dt); }
    },
  };
}
