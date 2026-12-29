// Pulverschnee, Funken und Schneefall
import * as THREE from '../../vendor/three.min.js';
import { softDot } from './textures.js';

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

export function createFx(scene) {
  const dot = softDot();
  const powder = new Pool(scene, 900, dot, false);
  const grains = new Pool(scene, 700, dot, false);
  const sparks = new Pool(scene, 160, dot, true);
  const rnd = (a) => (Math.random() - 0.5) * a;

  // Schneefall in einem Würfel, der mit der Kamera wandert
  const N = 700, base = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) base.set([Math.random() * 36, Math.random() * 18, Math.random() * 36], i * 3);
  const sg = new THREE.BufferGeometry();
  const sp = new THREE.BufferAttribute(new Float32Array(N * 3), 3);
  sg.setAttribute('position', sp);
  const flakes = new THREE.Points(sg, new THREE.PointsMaterial({ map: dot, color: 0xffffff, size: 0.1, transparent: true, opacity: 0.85, depthWrite: false }));
  // Flocken direkt vor der Linse würden das ganze Bild verschleiern: Größe begrenzen, ganz nahe ausblenden
  flakes.material.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\ngl_PointSize = min(gl_PointSize, 22.0);\nif (-mvPosition.z < 1.2) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
  };
  flakes.frustumCulled = false;
  scene.add(flakes);
  const wrap = (v, m) => ((v % m) + m) % m;

  return {
    // große Wolke (Landung, Sturz)
    burst(x, y, z, n, speed) {
      for (let k = 0; k < n * 0.6; k++) {
        powder.spawn(x + rnd(1), y + Math.random() * 0.2, z + rnd(1), { color: [0.92, 0.95, 1.0], life: 0.6 + Math.random() * 0.7, vx: rnd(speed), vy: Math.random() * speed * 0.34, vz: rnd(speed) - 2, s0: 0.25, s1: 1.2 + Math.random() * 0.9, a: 0.30, g: 1.6, drag: 2.2 });
      }
      for (let k = 0; k < n; k++) {
        grains.spawn(x + rnd(0.8), y + 0.05, z + rnd(0.8), { color: [1, 1, 1], life: 0.4 + Math.random() * 0.6, vx: rnd(speed * 1.6), vy: Math.random() * speed * 0.8, vz: rnd(speed * 1.6) - 3, s0: 0.11, s1: 0.04, a: 1, g: 9, drag: 0.4 });
      }
    },
    // Schneefahne hinter der Kante
    spray(x, y, z, side, power, vx, vz) {
      const n = 1 + Math.round(power * 3);
      for (let k = 0; k < n; k++) {
        powder.spawn(x + rnd(0.4), y + 0.05, z + rnd(0.5), { color: [0.93, 0.96, 1.0], life: 0.35 + Math.random() * 0.45, vx: vx * 0.6 + side * power * 3 + rnd(1.2), vy: 0.4 + Math.random() * power * 2.4, vz: vz * 0.6 + rnd(1.2), s0: 0.14, s1: 0.45 + power * 0.8, a: 0.16 + power * 0.26, g: 3.5, drag: 1.6 });
        if (power > 0.3) grains.spawn(x + rnd(0.3), y + 0.05, z + rnd(0.3), { color: [1, 1, 1], life: 0.3 + Math.random() * 0.3, vx: vx * 0.7 + side * power * 5 + rnd(2), vy: 1 + Math.random() * 3, vz: vz * 0.7 + rnd(2), s0: 0.07, s1: 0.03, a: 0.95, g: 10, drag: 0.5 });
      }
    },
    spark(x, y, z, vz) {
      for (let k = 0; k < 3; k++) sparks.spawn(x + rnd(0.5), y, z + rnd(0.4), { color: [9, 4.2, 1], life: 0.15 + Math.random() * 0.3, vx: rnd(3.5), vy: Math.random() * 2.5, vz: vz * 0.5 + rnd(2), s0: 0.1, s1: 0.02, a: 1, g: 9, drag: 0.5 });
    },
    update(dt, time, cam, pixelHeight, fov) {
      const scale = pixelHeight / (2 * Math.tan((fov * Math.PI) / 360));
      for (const p of [powder, grains, sparks]) { p.mat.uniforms.scale.value = scale; p.update(dt); }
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
}
