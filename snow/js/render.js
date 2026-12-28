// =====================================================================
// 3D-Darstellung. Welt: x = quer, y = Höhe, z = -s (bergab nach vorn).
// =====================================================================
import * as THREE from '../vendor/three.min.js';
import { FINISH, groundHeight } from './track.js';
import { bakeSky, SUN_DIR, HORIZON } from './gfx/sky.js';
import { buildTerrain, createTracks, shadeMap } from './gfx/terrain.js';
import { buildScenery, treeSpots } from './gfx/scenery.js';
import { RiderModel, COLORS } from './gfx/rider.js';
import { createFx } from './gfx/fx.js';
import { createPost } from './gfx/post.js';
import { lerp, clamp } from './gfx/noise.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export const QUALITY = {
  high: { label: 'Hoch', dpr: 2, msaa: 4, bloom: true, shadow: 2048, cube: 1536 },
  medium: { label: 'Mittel', dpr: 1.5, msaa: 4, bloom: true, shadow: 1024, cube: 1024, thin: 2 },
  low: { label: 'Niedrig', dpr: 1, msaa: 0, bloom: false, shadow: 1024, cube: 512, thin: 3 },
};

export function createView(canvas, qualityName = 'auto', onLost = () => {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const auto = !QUALITY[qualityName];
  let q = Object.assign({}, QUALITY[auto ? (touch ? 'medium' : 'high') : qualityName]);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;       // übernimmt die Nachbearbeitung
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  const sky = bakeSky(renderer, Math.min(q.cube, renderer.capabilities.maxCubemapSize));
  scene.add(sky.dome);
  scene.environment = sky.env;
  scene.environmentIntensity = 0.62;
  scene.fog = new THREE.Fog(HORIZON.clone(), 70, 340);

  const sun = new THREE.DirectionalLight(0xffe0b4, 3.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(q.shadow, q.shadow);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -17; sc.right = sc.top = 17; sc.near = 1; sc.far = 110;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035; sun.shadow.radius = 3;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0x9cc4ff, 0x55627f, 0.5));

  const camera = new THREE.PerspectiveCamera(60, 2, 0.25, 360);
  // auf schwächeren Geräten den hinteren Wald ausdünnen
  const spots = treeSpots().filter((t, i) => !q.thin || Math.abs(t.x) < 29 || i % q.thin === 0);
  const tracks = createTracks(renderer);
  buildTerrain(scene, tracks, shadeMap(spots.filter((t) => Math.abs(t.x) < 46), SUN_DIR));
  const scenery = buildScenery(scene, spots);
  const fx = createFx(scene);
  const post = createPost(renderer, scene, camera);
  tracks.clear();

  // Gibt das Handy den Grafikspeicher frei, laden wir einmal mit niedriger Qualität neu
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onLost(); });

  let models = [], last = [];
  const cam = V(0, 6, 14), look = V(), tmp = V();
  let W = 2, H = 1, fovBase = 60, dist = 1, shake = 0, roll = 0, flash = 0, cineT = 0;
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
      if (q.dpr > 1) q.dpr = Math.max(1, q.dpr - 0.35);
      else if (q.msaa) q.msaa = 0;
      else if (q.bloom) q.bloom = false;
      apply();
    }
    frames = 0; clock = 0; slow = 0;
  }

  return {
    scene, camera, renderer,
    info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, quality: q }),
    setRiders(riders) {
      for (const m of models) scene.remove(m.root);
      models = riders.map((R) => new RiderModel(R.isPlayer ? COLORS.player : COLORS[R.name], !R.isPlayer, R.isPlayer ? '' : R.name));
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
    shake(v) { shake = Math.max(shake, v); flash = Math.max(flash, v > 0.9 ? 0.16 : 0); },
    snap(R) {
      cam.set(R.x * 0.88, R.y + 2.0, -R.s + 4.6 * dist);
      look.set(R.x, R.y + 0.45, -R.s - 5);
    },
    // cine: false | 'finish' | 'menu'
    update(riders, dt, time, cheer, cine) {
      riders.forEach((R, i) => {
        const m = models[i];
        m.update(R, dt, time);
        if (!R.isPlayer) m.fade(Math.hypot(R.x - riders[0].x, R.y - riders[0].y, R.s - riders[0].s), m.root.position.distanceTo(camera.position));
        // Spur in den Schnee stempeln
        const l = last[i];
        const moved = Math.hypot(R.x - l.x, R.s - l.s);
        if (moved > 0.25) {
          const near = Math.abs(R.s - riders[0].s) < 90;
          if (R.mode === 'ground' && moved < 4 && near) {
            const carve = Math.abs(R.lean) + (R.brake ? 1.1 : 0);
            tracks.stamp(l.x, l.s, R.x, R.s, 0.2 + carve * 0.22, (R.isPlayer ? 0.62 : 0.4) + Math.min(0.35, carve * 0.3));
          }
          l.x = R.x; l.s = R.s;
        }
        // Schneefahne
        if (R.mode === 'ground' && R.v > 6 && dt > 0 && Math.abs(R.s - riders[0].s) < 45) {
          const power = clamp(Math.abs(R.lean) * 0.9 + (R.brake ? 0.9 : 0) + (R.v - 16) * 0.012, 0, 1);
          if (power > 0.12 || Math.random() < 0.25) {
            const vx = Math.sin(R.psi) * R.v, vz = -Math.cos(R.psi) * R.v;
            fx.spray(R.x, R.y, -R.s + 0.5, -Math.sign(R.lean || 0.001), R.isPlayer ? power : power * 0.6, vx * 0.55, vz * 0.55);
          }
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
        else if (shot === 0) tmp.set(R.x + 3.4, R.y + 1.2 + air * 0.4, -R.s - 4.2);
        else if (shot === 1) tmp.set(R.x - 5.2, R.y + 1.6, -R.s + 1.5);
        else tmp.set(R.x + 1.5, R.y + 4.5, -R.s + 8);
        cam.lerp(tmp, Math.min(1, dt * 2.6));
        look.lerp(tmp.set(R.x, R.y + 0.9, -R.s), Math.min(1, dt * 7));
      } else {
        const back = (4.5 + Math.min(air, 6) * 0.3) * dist;
        const cz = -R.s + back;
        const cy = Math.max(g + 1.95 + air * 0.76, groundHeight(R.x * 0.88, R.s - back) + 1.5);
        cam.x = lerp(cam.x, R.x * 0.9, Math.min(1, dt * 5));
        cam.y = lerp(cam.y, cy, Math.min(1, dt * 9));
        cam.z = lerp(cam.z, cz, Math.min(1, dt * 16));
        look.x = lerp(look.x, R.x + Math.sin(R.psi) * 2, Math.min(1, dt * 8));
        look.y = lerp(look.y, g + 0.45 + air * 0.86, Math.min(1, dt * 9));
        look.z = -R.s - 5;
      }
      camera.position.copy(cam);
      if (shake > 0.01) { camera.position.x += (Math.random() - 0.5) * shake * 0.35; camera.position.y += (Math.random() - 0.5) * shake * 0.35; }
      shake *= Math.max(0, 1 - dt * 6);
      flash = Math.max(0, flash - dt * 0.8);
      camera.lookAt(look);
      roll = lerp(roll, cine ? 0 : -R.lean * 0.045, Math.min(1, dt * 5));
      camera.rotateZ(roll);
      if (this.debug) { camera.position.set(R.x + this.debug[0], R.y + this.debug[1], -R.s + this.debug[2]); camera.lookAt(R.x, R.y + 0.9, -R.s); }
      const fov = fovBase + (cine ? -8 : clamp((R.v - 14) * 0.9, 0, 15));
      if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = lerp(camera.fov, fov, Math.min(1, dt * 3)); camera.updateProjectionMatrix(); }

      sun.position.set(R.x, g, -R.s - 6).addScaledVector(SUN_DIR, 55);
      sun.target.position.set(R.x, g, -R.s - 6);

      scenery(time, R.s, cheer);
      fx.update(dt, time, camera, H * renderer.getPixelRatio(), camera.fov);
      renderer.info.reset();
      post.render(cine ? 0 : clamp((R.v - 14) / 14, 0, 1), flash, time);
      adapt(dt);
    },
  };
}
