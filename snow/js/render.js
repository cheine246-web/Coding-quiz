// =====================================================================
// 3D-Darstellung. Welt: x = quer, y = Höhe, z = -s (bergab nach vorn).
// =====================================================================
import * as THREE from '../vendor/three.min.js';
import { FINISH, HALF_WIDTH, KICKERS, PIPE, LIP, SLOPE, groundHeight, wallHeight, wallTilt, pipeRun, arcX } from './track.js';
import { NIGHT } from './gfx/light.js';
import { SUN_DIR, SUN_COLOR, SUN_POWER, HAZE } from './gfx/sky.js';
import { loadWorld } from './gfx/world.js';
import { buildTerrain, createTracks, shadeMap } from './gfx/terrain.js';
import { buildScenery } from './gfx/scenery.js';
import { treeSpots } from './gfx/trees.js';
import { RiderModel, COLORS } from './gfx/rider.js';
import { createFx } from './gfx/fx.js';
import { createPost } from './gfx/post.js';
import { lerp, clamp } from './gfx/noise.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export const QUALITY = {
  high: { label: 'Hoch', dpr: 2.5, msaa: 4, bloom: true, shadow: 2048, thin: 1 },
  medium: { label: 'Mittel', dpr: 2, msaa: 4, bloom: false, shadow: 1024, thin: 1 },
  low: { label: 'Niedrig', dpr: 1.4, msaa: 2, bloom: false, shadow: 1024, thin: 2, small: true },
};

export async function createView(canvas, qualityName = 'auto', onLost = () => {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const auto = !QUALITY[qualityName];
  let q = Object.assign({}, QUALITY[auto ? (touch ? 'medium' : 'high') : qualityName]);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;       // übernimmt die Nachbearbeitung
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  const world = await loadWorld(renderer, !!q.small), sky = world.sky;
  scene.add(sky.dome);
  scene.environment = sky.env;
  scene.environmentIntensity = NIGHT ? 1.05 : 0.68;
  scene.fog = new THREE.FogExp2(HAZE.clone(), NIGHT ? 0.0011 : 0.00048);

  const sun = new THREE.DirectionalLight(SUN_COLOR, SUN_POWER);
  sun.castShadow = true;
  sun.shadow.mapSize.set(q.shadow, q.shadow);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -17; sc.right = sc.top = 17; sc.near = 1; sc.far = 110;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035; sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  const camera = new THREE.PerspectiveCamera(60, 2, 0.25, 1500);
  const spots = treeSpots(q.thin);
  const tracks = createTracks(renderer);
  const terrain = buildTerrain(scene, tracks, shadeMap(spots.filter((t) => Math.abs(t.x) < 60), SUN_DIR, world.trees, !!q.small), world);
  const scenery = buildScenery(scene, spots, world);
  const fx = createFx(scene);
  const post = createPost(renderer, scene, camera);
  tracks.clear();

  // Gibt das Handy den Grafikspeicher frei, laden wir einmal mit niedriger Qualität neu
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onLost(); });

  let models = [], last = [], trails = [];
  const focal = V(0.5, 0.4, 0.2), tA = V(), tB = V();
  const cam = V(0, 6, 14), look = V(), tmp = V();
  let W = 2, H = 1, fovBase = 60, dist = 1, shake = 0, roll = 0, flash = 0, cineT = 0, focusNow = 0, linesNow = 0, inPipe = 0;
  let slow = 0, frames = 0, clock = 0;

  function apply() {
    const dpr = Math.min(window.devicePixelRatio || 1, q.dpr);
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    post.build(W, H, dpr, q);
  }

  // Bei Ruckeln automatisch die Auflösung senken
  function adapt(dt) {
    if (!auto || dt <= 0) return;
    frames++; clock += dt; if (dt > 1 / 40) slow++;
    if (clock < 4) return;
    if (frames > 20 && slow / frames > 0.6) {
      // erst Nachbearbeitung sparen, die Schärfe bleibt so lange wie möglich
      const now = Math.min(window.devicePixelRatio || 1, q.dpr);
      if (now > 1.7) q.dpr = 1.7;
      else if (q.bloom) q.bloom = false;
      else if (q.msaa > 2) q.msaa = 2;
      else if (now > 1.3) q.dpr = 1.3;
      else if (now > 1) q.dpr = 1;
      apply();
    }
    frames = 0; clock = 0; slow = 0;
  }

  return {
    scene, camera, renderer, post,
    info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, quality: q }),
    setRiders(riders) {
      for (const m of models) scene.remove(m.root);
      for (const t of trails) t.dispose(scene);
      const look = (R) => (R.isPlayer ? COLORS.player : R.look ? { ...COLORS[R.look], brand: R.name.toUpperCase().slice(0, 8) } : COLORS[R.name]);
      models = riders.map((R) => new RiderModel(look(R), !R.isPlayer, R.isPlayer ? '' : R.name));
      riders.forEach((R, i) => { models[i].solid = !!R.look; });
      trails = riders.map((R) => fx.trail(look(R).css));
      for (const m of models) scene.add(m.root);
      last = riders.map((R) => ({ x: R.x, s: R.s }));
      tracks.clear();
    },
    resize(w, h) {
      W = w; H = h;
      camera.aspect = w / h;
      const portrait = h > w;
      fovBase = portrait ? 74 : 56; dist = portrait ? 1.12 : 1;
      camera.updateProjectionMatrix();
      apply();
    },
    burst(x, y, z, n, speed) { fx.burst(x, y, z, n, speed); },
    ring(x, y, z, size) { fx.ring(x, y, z, size, Math.atan(SLOPE), Math.sign(x) * wallTilt(x, wallHeight(-z))); },
    flames(s, x) {
      if (Math.abs(x) > LIP - 0.5 && wallHeight(s) > 1) { for (const d of [-3, 3]) { const fx0 = Math.sign(x) * (LIP + 0.7); fx.flame(fx0, groundHeight(fx0, s + d + 3), -(s + d + 3)); } return; }
      const k = KICKERS.find((q) => Math.abs(q.s - s) < 6 && Math.abs(q.x - x) < q.w / 2 + 1);
      if (k) for (const d of [-1, 1]) { const fx0 = k.x + d * (k.w / 2 + 1.5), fs = k.s + 3; fx.flame(fx0, groundHeight(fx0, fs), -fs); }
    },
    celebrate(big) {
      for (const d of [-1, 1]) fx.confetti(d * (HALF_WIDTH - 3), groundHeight(0, FINISH) + 1, -FINISH - 5, d);
      for (let i = 0; i < (big ? 9 : 5); i++) { const s = FINISH + 34 + Math.random() * 30; fx.firework((Math.random() - 0.5) * 34, groundHeight(0, s) + 13 + Math.random() * 9, -s, 0.2 + i * 0.42 + Math.random() * 0.2); }
    },
    shake(v) { shake = Math.max(shake, v); flash = Math.max(flash, v > 0.9 ? 0.07 : 0); },
    snap(R) {
      cam.set(R.x * 0.88, R.y + 1.85, -R.s + 4.15 * dist);
      look.set(R.x, R.y + 0.45, -R.s - 5);
    },
    // cine: false | 'finish' | 'menu'; focus: 0..1 Hintergrund unscharf
    update(riders, dt, time, cheer, cine, focus = 0) {
      riders.forEach((R, i) => {
        const m = models[i];
        m.update(R, dt, time);
        if (!R.isPlayer) m.fade(Math.hypot(R.x - riders[0].x, R.y - riders[0].y, R.s - riders[0].s), m.root.position.distanceTo(camera.position));
        if (R.left) m.root.visible = false;
        // Spur in den Schnee stempeln
        const l = last[i];
        const moved = Math.hypot(R.x - l.x, R.s - l.s);
        if (moved > 0.25) {
          const near = Math.abs(R.s - riders[0].s) < 90;
          if (R.mode === 'ground' && moved < 4 && near) {
            const carve = Math.abs(R.lean) + (R.brake ? 1.1 : 0);
            tracks.stamp(arcX(l.x, l.s), l.s, arcX(R.x, R.s), R.s, 0.2 + carve * 0.22, (R.isPlayer ? 0.62 : 0.4) + Math.min(0.35, carve * 0.3));
          }
          l.x = R.x; l.s = R.s;
        }
        // Schneefahne
        if (R.mode === 'ground' && R.v > 6 && dt > 0 && Math.abs(R.s - riders[0].s) < 45) {
          const power = clamp(Math.abs(R.lean) * 0.9 + (R.brake ? 0.9 : 0) + (R.v - 16) * 0.012, 0, 1);
          if (power > 0.12 || Math.random() < 0.25) {
            const vx = Math.sin(R.psi) * R.v, vz = -Math.cos(R.psi) * R.v;
            const st = m.lean || 0; fx.spray(R.x, R.y, -R.s + 0.5, -Math.sign(R.lean || 0.001), R.isPlayer ? power : power * 0.6, vx * 0.55 * Math.cos(st), vz * 0.55, vx * 0.55 * Math.sin(st));
          }
        }
        // Leuchtband: bei Schub am Boden, bei Drehungen in der Luft
        if (dt > 0) {
          const spinning = R.mode === 'air' ? clamp((Math.abs(R.flipW) + Math.abs(R.spinW) - 1.5) / 4, 0, 1) * 0.8 : 0;
          m.board.updateWorldMatrix(true, false);
          m.board.localToWorld(tA.copy(m.edgeA)); m.board.localToWorld(tB.copy(m.edgeB));
          trails[i].update(dt, tA, tB, Math.max(spinning, clamp(R.boost * 2, 0, 1)));
        }
        if (R.mode === 'rail' && dt > 0) fx.spark(R.x, R.y, -R.s + 0.2, -R.v);
      });

      const R = riders[0];
      const g = groundHeight(R.x, R.s);
      const air = Math.max(0, R.y - g);
      if (cine) {
        cineT += dt;
        const shot = cine === 'menu' ? Math.floor(cineT / 6) % 3 : 0;
        const a = cineT * 0.22;
        if (cine === 'finish') tmp.set(R.x + Math.sin(a * 1.6) * 5, R.y + 1.9, -R.s + Math.cos(a * 1.6) * 5);
        // Menü: Fahrer schräg von vorn, rechts neben dem Text
        else if (shot === 0) tmp.set(R.x + 2.7, R.y + 0.75, -R.s + 1.5);
        else if (shot === 1) tmp.set(R.x + 2.4, R.y + 1.15, -R.s + 2.5);
        else tmp.set(R.x + 3.5, R.y + 1.5, -R.s + 1.0);
        cam.lerp(tmp, Math.min(1, dt * (cine === 'menu' ? 9 : 2.6)));
        const side = cine === 'menu' && W > H ? 0.42 * Math.hypot(cam.x - R.x, cam.z + R.s) : 0;
        const dx = R.x - cam.x, dz = -R.s - cam.z, dl = Math.hypot(dx, dz) || 1;       // seitlich versetzt, quer zur Blickrichtung
        look.lerp(tmp.set(R.x + dz / dl * side, R.y + (cine === 'menu' ? 0.98 : 0.9), -R.s - dx / dl * side), Math.min(1, dt * 7));
      } else {
        // Halfpipe: die Kamera fährt in der Mitte mit und schaut zur Wand, so sieht man Kante und Sprunghöhe
        const wallNow = wallHeight(R.s), sd = Math.sign(R.x), lift = clamp((Math.abs(R.x) - PIPE.flat + 2) / 4, 0, 1) * clamp(wallNow / 2.5, 0, 1);
        const pipeAir = R.mode === 'air' && lift > 0.5 ? Math.max(0, R.y - groundHeight(sd * (LIP + 0.1), R.s)) : 0;
        inPipe = lerp(inPipe, PIPE.swing ? clamp(wallNow / 2.5, 0, 1) * Math.max(0.35, lift) : lift, Math.min(1, dt * 3.5));
        const back = (4.05 + (inPipe > 0.4 ? Math.min(pipeAir, 8) * 0.10 : Math.min(air, 6) * 0.2) + inPipe * 0.75) * dist;
        const cz = -R.s + back;
        const cy = Math.max(g + 1.82 + air * 0.76, groundHeight(R.x * 0.88, R.s - back) + 1.5);
        const floor = groundHeight(0, R.s), pipeY = floor + (R.y - floor) * 0.86 + 1.5;
        cam.x = lerp(cam.x, R.x * lerp(0.9, 0.70, inPipe), Math.min(1, dt * lerp(5, 4.5, inPipe)));
        cam.y = lerp(cam.y, Math.max(lerp(cy, pipeY, inPipe), groundHeight(cam.x, -cam.z) + 1.0), Math.min(1, dt * 9));
        cam.z = lerp(cam.z, cz, Math.min(1, dt * 16));
        look.x = lerp(look.x, R.x + Math.sin(R.psi) * 2, Math.min(1, dt * 8));
        look.y = lerp(look.y, lerp(g + 0.45 + air * 0.86, R.y + 0.2, inPipe), Math.min(1, dt * 9));
        look.x = lerp(look.x, R.x, inPipe * Math.min(1, dt * 6));
        look.z = -R.s - lerp(5, 3.2, inPipe);
      }
      camera.position.copy(cam);
      if (shake > 0.01) { camera.position.x += (Math.random() - 0.5) * shake * 0.35; camera.position.y += (Math.random() - 0.5) * shake * 0.35; }
      shake *= Math.max(0, 1 - dt * 6);
      flash = Math.max(0, flash - dt * 0.8);
      camera.lookAt(look);
      roll = lerp(roll, cine ? 0 : -R.lean * 0.045 + inPipe * Math.sign(R.x) * clamp(Math.abs(R.x) - PIPE.flat, 0, 4) * 0.028, Math.min(1, dt * 5));
      camera.rotateZ(roll);
      if (this.debug) { camera.position.set(R.x + this.debug[0], R.y + this.debug[1], -R.s + this.debug[2]); camera.lookAt(R.x, R.y + 0.9, -R.s); }
      const fov = fovBase + (cine ? -8 : clamp((R.v - 14) * 0.9, 0, 15));
      if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = lerp(camera.fov, fov, Math.min(1, dt * 3)); camera.updateProjectionMatrix(); }

      // Blitzlichter der Zuschauer
      if (dt > 0 && Math.abs(R.s - FINISH) < 110 && Math.random() < dt * (NIGHT ? 9 : 5)) {
        const d = Math.random() < 0.5 ? -1 : 1, bs = FINISH - 52 + Math.random() * 78, bx = d * (HALF_WIDTH + 3 + Math.random() * 3);
        fx.blitz(bx, groundHeight(bx, bs) + 1.9, -bs);
      }
      const run = PIPE.swing && pipeRun(R.s);
      if (dt > 0 && run && Math.random() < dt * (2 + (R.mode === 'air' ? 12 : 0) + cheer * 10)) {
        const bs = R.s + 4 + Math.random() * 40, bx = (Math.random() < 0.5 ? -1 : 1) * (LIP + 1.8 + Math.random() * 2.4);
        if (bs < run.s1 - 14 && bs > run.s0 + 16) fx.blitz(bx, groundHeight(bx, bs) + 1.6, -bs);
      }
      // Wo der Fahrer im Bild steht: dort bleibt es scharf
      camera.updateMatrixWorld();
      tmp.set(R.x, R.y + 0.9, -R.s);
      const far = Math.max(1.5, tmp.distanceTo(camera.position));
      tmp.project(camera);
      focal.set(tmp.x * 0.5 + 0.5, tmp.y * 0.5 + 0.5, 1.15 / (2 * far * Math.tan(camera.fov * Math.PI / 360)));
      focusNow = lerp(focusNow, focus, 0.14);
      linesNow = lerp(linesNow, !cine && R.boost > 0 ? 1 : 0, 0.12);

      sun.position.set(R.x, g, -R.s - 6).addScaledVector(SUN_DIR, 55);
      sun.target.position.set(R.x, g, -R.s - 6);

      terrain(R.s);
      scenery(time, R.s, cheer);
      fx.update(dt, time, camera, H * renderer.getPixelRatio(), camera.fov);
      renderer.info.reset();
      post.render(cine ? 0 : clamp((R.v - 13) / 13, 0, 1) + (R.boost > 0 ? 0.35 : 0), flash, time, { focus: focusNow, lines: linesNow, rider: focal });
      adapt(dt);
    },
  };
}
