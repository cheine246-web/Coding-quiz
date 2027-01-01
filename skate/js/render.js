// =====================================================================
// 3D-Darstellung: Park, Skater, Kamera, Effekte
// =====================================================================
import * as THREE from '../vendor/three.min.js';
import { floorAt, ray, spots, SCREEN } from './park.js';
import { loadSky, SUN_DIR } from './gfx/sky.js';
import { buildWorld } from './gfx/world.js';
import { loadBodies, LOOKS } from './gfx/body.js';
import { Skater } from './gfx/skater.js';
import { createFx } from './gfx/fx.js';
import { createPost } from './gfx/post.js';
import { lerp, clamp } from './gfx/noise.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), { PI, sin, cos, abs, max, min, exp, hypot, atan2 } = Math;
export const QUALITY = {
  high: { label: 'Hoch', dpr: 2.5, msaa: 4, bloom: true, shadow: 2048 },
  medium: { label: 'Mittel', dpr: 2, msaa: 4, bloom: false, shadow: 1024 },
  low: { label: 'Niedrig', dpr: 1.3, msaa: 2, bloom: false, shadow: 1024, small: true },
};
export { LOOKS };

export async function createView(canvas, qualityName = 'auto', onLost = () => {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches, auto = !QUALITY[qualityName], q = Object.assign({}, QUALITY[auto ? (touch ? 'medium' : 'high') : qualityName]);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping; renderer.info.autoReset = false;
  const scene = new THREE.Scene(), [sky, world] = await Promise.all([loadSky(renderer, !!q.small), buildWorld(scene, renderer, !!q.small), loadBodies()]);
  scene.add(sky.dome); scene.environment = sky.env; scene.environmentIntensity = 1;
  const sun = world.sun, sc = sun.shadow.camera; sun.castShadow = true; sun.shadow.mapSize.set(q.shadow, q.shadow); sc.left = sc.bottom = -2.6; sc.right = sc.top = 2.6; sc.near = 1; sc.far = 60; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.012; sun.shadow.radius = 2.5;
  const camera = new THREE.PerspectiveCamera(60, 2, 0.12, 400), fx = createFx(scene), post = createPost(renderer, scene, camera);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onLost(); });

  let skater = null, trail = null, W = 2, H = 1, fovBase = 60, far = 1;
  const cam = V(0, 3, 8), look = V(), tmp = V(), tmp2 = V(), focal = V(0.5, 0.4, 0.3), tA = V(), tB = V();
  let copeY = 0, vertWas = false, riseK = 0, yaw = 0, pitch = 0.3, dist = 4.2, shake = 0, flash = 0, roll = 0, cineT = 0, vertK = 0, focusNow = 0, linesNow = 0, slow = 0, frames = 0, clock = 0, swing = 0, lookH = 1;
  function apply() { const d = min(window.devicePixelRatio || 1, q.dpr); renderer.setPixelRatio(d); renderer.setSize(W, H, false); post.build(W, H, d, q); }
  function adapt(dt) {          // bei Ruckeln automatisch sparsamer werden
    if (!auto || dt <= 0) return; frames++; clock += dt; if (dt > 1 / 40) slow++; if (clock < 4) return;
    if (frames > 20 && slow / frames > 0.6) { const now = min(window.devicePixelRatio || 1, q.dpr); if (now > 1.7) q.dpr = 1.7; else if (q.bloom) q.bloom = false; else if (q.msaa > 2) q.msaa = 2; else if (now > 1.3) q.dpr = 1.3; else if (now > 1) q.dpr = 1; apply(); }
    frames = 0; clock = 0; slow = 0;
  }
  const ang = (a) => a - 2 * PI * Math.round(a / (2 * PI));

  return {
    scene, camera, renderer, post, world, fx, get skater() { return skater; },
    info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, quality: q }),
    setSkater(name, S) { if (skater) { scene.remove(skater.root); trail.mesh.removeFromParent(); } skater = new Skater(name); scene.add(skater.root); trail = fx.trail(LOOKS[name].css); skater.reset(S); this.snap(S); },
    resize(w, h) { W = w; H = h; camera.aspect = w / h; const p = h > w; fovBase = p ? 72 : 56; far = p ? 1.25 : 1; camera.updateProjectionMatrix(); apply(); },
    snap(S) { yaw = atan2(S.f[0], -S.f[2]); const p = S.p; look.set(p[0], p[1] + 1, p[2]); cam.set(p[0] - sin(yaw) * 4, p[1] + 2, p[2] + cos(yaw) * 4); dist = 4.2; vertK = 0; cineT = 0; },
    shake(v) { shake = max(shake, v); }, flash(v) { flash = max(flash, v); },
    celebrate(big) { const p = skater.focus; for (const d of [-1, 1]) fx.confetti(p.x + d * 4, p.y, p.z - 2, -d * 0.5, 0.2, 110); for (let i = 0; i < (big ? 10 : 5); i++) fx.firework(SCREEN.x - 6 + Math.random() * 14, 15 + Math.random() * 9, -22 + Math.random() * 44, 0.2 + i * 0.4 + Math.random() * 0.2); },
    // cine: false | 'menu' | 'end'
    update(S, dt, time, { ev = [], cheer = 0, cine = false, focus = 0, real = dt } = {}) {
      skater.update(S, dt, time, ev);
      const P = skater.focus, air = S.mode === 'air', rag = skater.state !== 'ride', sp = S.mode === 'air' ? hypot(S.vel[0], S.vel[2]) : S.v;
      for (const e of ev) {
        if (e.type === 'land' && e.impact > 1.5) { fx.dust(...S.p, clamp(e.impact / 8, 0, 1)); if (e.impact > 4) shake = max(shake, clamp(e.impact / 16, 0, 0.6)); }
        if (e.type === 'bail') shake = max(shake, 0.5); if (e.type === 'special') flash = max(flash, 0.12);
        if (e.type === 'combo' && e.total > 3000) for (let i = 0; i < 6; i++) { const c = world.crowd[(Math.random() * world.crowd.length) | 0]; fx.blitz(c[0], c[1] + 1.6, c[2]); }
      }
      // ---------- Effekte am Skater ----------
      if (S.mode === 'grind' && dt > 0) { const d = S.grind, metal = d.rail.kind !== 'ledge' || Math.random() < 0.35; if (!d.T.slide || Math.random() < 0.5) fx.spark(S.p, S.f.map((v) => v * d.v), metal); }
      if (S.brake > 0.5 && S.v > 2 && Math.random() < dt * 30) fx.dust(...S.p, 0.1);
      if (rag && skater.rag.hit > 2.5 && dt > 0) { fx.dust(P.x, max(0, P.y - 0.15), P.z, 0.5); skater.hitNow = skater.rag.hit; skater.rag.hit = 0; }
      const h = floorAt(P.x, P.y, P.z, 0.3); if (h) fx.blob(h.p, h.n, tmp.set(0, 0, -1).applyQuaternion(skater.root.quaternion), max(0, (rag ? P.y - 0.2 : air || S.mode !== 'ground' ? S.p[1] : S.p[1]) - h.p[1]), rag ? 0.9 : 0.42, rag ? 0.9 : 1.15);
      const bd = skater.body.board; bd.localToWorld(tA.set(-0.09, 0.1, 0.1)); bd.localToWorld(tB.set(0.09, 0.1, 0.1)); trail.update(dt, tA, tB, rag ? 0 : max(S.slowT > 0 ? 1 : 0, air ? clamp((abs(S.spinW) - 4) / 4, 0, 0.8) : 0, S.special >= 1 ? 0.35 : 0));
      if (dt > 0 && Math.random() < dt * (0.8 + cheer * 14)) { const c = world.crowd[(Math.random() * world.crowd.length) | 0]; fx.blitz(c[0], c[1] + 1.6, c[2]); }

      // ---------- Kamera ----------
      const k = (s) => 1 - exp(-real * s), portrait = H > W;
      if (cine) {
        cineT += real; const f = tmp.set(0, 0, -1).applyQuaternion(skater.root.quaternion), ba = atan2(f.x, -f.z);
        if (cine === 'menu') { // Standbild schräg von vorn, der Skater steht rechts neben dem Text
          const a = ba - PI * 0.66 + sin(cineT * 0.25) * 0.20, d = (portrait ? 4.4 : 3.7), side = portrait ? 0 : 1.2; cam.lerp(tmp2.set(P.x - sin(a) * d, S.p[1] + 1.15, P.z + cos(a) * d), cineT < 0.8 ? 1 : k(6)); look.lerp(tmp2.set(P.x - cos(a) * side, S.p[1] + (portrait ? 0.35 : 0.92), P.z - sin(a) * side), cineT < 0.8 ? 1 : k(8));
        } else { const a = ba + cineT * 0.35 + 0.8; cam.lerp(tmp2.set(P.x - sin(a) * 4.2, P.y + 0.9, P.z + cos(a) * 4.2), k(2.5)); look.lerp(tmp2.set(P.x, P.y + 0.1, P.z), k(6)); }
      } else {
        cineT = 0; const vx = air ? S.vel[0] : S.f[0] * S.v, vz = air ? S.vel[2] : S.f[2] * S.v, hv = hypot(vx, vz);
        let vertAir = 0, to = yaw, rate = 3.4, wantD = 3.25 + clamp(sp - 7, 0, 7) * 0.09, wantP = 0.19, vert = 0;
        if (rag) { rate = 0.8; wantD = 4.6; wantP = 0.36; to = yaw + 0.25; }
        else if (S.vert || S.mode === 'lip') { const n = S.vert ? S.vert.nh : S.lip.nh, al = S.vert ? (S.vel[0] * -n[2] + S.vel[2] * n[0]) : 0; to = atan2(-n[0] + -n[2] * clamp(al * 0.07, -0.5, 0.5), n[2] - n[0] * clamp(al * 0.07, -0.5, 0.5)); rate = 4.2; vert = 1; if (S.vert && !vertWas) copeY = S.p[1]; vertAir = S.vert ? 1 : 0; wantD = 4.1 + (S.vert ? max(0, S.p[1] - copeY) * 0.45 : 0.6); wantP = 0.10; }
        else if (S.mode === 'ground' && S.n[1] < 0.7) { const n = tmp.set(S.n[0], 0, S.n[2]).normalize(); if (S.f[1] > 0.1) { to = atan2(-n.x + S.f[0] * 0.6, n.z - S.f[2] * 0.6); vert = 0.5; wantD = 4.2; } else if (hv > 1) { to = atan2(vx, -vz); rate = 2.6; } }
        else if (hv > 0.8) { to = atan2(vx, -vz); if (S.mode === 'grind') to += 0.28 * (S.grind.dir > 0 ? 1 : -1); if (S.groundT < 1.2 && S.mode === 'ground' && abs(ang(to - yaw)) > 1.4) rate = 3.0; }
        let d = ang(to - yaw); if (abs(d) > 2.6) { swing = swing || (d > 0 ? 1 : -1); d = abs(d) * swing; } else if (abs(d) < 0.6) swing = 0;
        yaw += clamp(d * k(rate), -4.4 * real, 4.4 * real); pitch = lerp(pitch, wantP, k(3)); dist = lerp(dist, wantD * far, k(2.6)); vertK = lerp(vertK, vert, k(4));
        vertWas = !!S.vert; riseK = lerp(riseK, vertAir, k(vertAir ? 5 : 3)); const up = max(0, S.p[1] - copeY) * riseK; const py = rag ? P.y + 0.35 : lerp(S.p[1] + 0.92, S.p[1] + 0.75, vertK); lookH = py - up * 0.34; look.x = lerp(look.x, P.x, k(16)); look.z = lerp(look.z, P.z, k(16)); look.y = lerp(look.y, lookH, k(air ? 12 : 9));
        const cp = cos(pitch), want = tmp.set(look.x - sin(yaw) * cp * dist, look.y + sin(pitch) * dist + 0.34 - up * 0.34, look.z + cos(yaw) * cp * dist);
        // nicht durch Wände und Boden
        const dir = tmp2.copy(want).sub(look), L = dir.length(); dir.divideScalar(L); const w = ray([look.x, look.y + 0.15, look.z], dir.toArray(), L + 0.3); if (w) want.copy(look).addScaledVector(dir, max(1.3, w.d - 0.3)); const fl = floorAt(want.x, want.y, want.z, 1.2); if (fl) want.y = max(want.y, fl.p[1] + 0.55);
        cam.lerp(want, k(18));
      }
      camera.position.copy(cam); if (shake > 0.01) { camera.position.x += (Math.random() - 0.5) * shake * 0.16; camera.position.y += (Math.random() - 0.5) * shake * 0.16; } shake *= exp(-real * 6); flash = max(0, flash - real * 0.7);
      camera.lookAt(look); roll = lerp(roll, cine || rag ? 0 : -S.lean * 0.035 * clamp(S.v / 8, 0, 1), k(5)); camera.rotateZ(roll);
      if (this.debug) { const g = this.debug; camera.position.set(P.x + g[0], P.y + g[1], P.z + g[2]); camera.lookAt(P); }
      const fov = fovBase + (cine ? (cine === 'menu' ? -22 : -14) : clamp((sp - 8) * 1.2, 0, 11) - (S.slowT > 0 ? 5 : 0)); if (abs(camera.fov - fov) > 0.05) { camera.fov = lerp(camera.fov, fov, this.debug ? 0 : cine === 'menu' && cineT < 0.8 ? 1 : k(cine ? 8 : 3)); if (this.debug) camera.fov = this.debug[3] || 30; camera.updateProjectionMatrix(); }
      camera.updateMatrixWorld(); tmp.copy(P); const dd = max(1, tmp.distanceTo(camera.position)); tmp.project(camera); focal.set(tmp.x * 0.5 + 0.5, tmp.y * 0.5 + 0.5, 1.2 / (2 * dd * Math.tan(camera.fov * PI / 360)));
      focusNow = lerp(focusNow, max(focus, S.slowT > 0 ? 0.6 : 0, riseK * 0.5), 0.14); linesNow = lerp(linesNow, !cine && S.slowT > 0 ? 0.8 : 0, 0.12);
      // Schattenkamera folgt dem Skater; in der Luft bis zum Aufschlagpunkt des Schattens
      sun.target.position.copy(P); sun.position.copy(P).addScaledVector(SUN_DIR, 24);
      world.update(time, cheer); fx.update(dt, H * renderer.getPixelRatio(), camera.fov); renderer.info.reset();
      post.render(cine ? 0 : clamp((sp - 9) / 8, 0, 0.8), flash, time, { focus: focusNow, lines: linesNow, rider: focal }); adapt(real);
    },
  };
}
