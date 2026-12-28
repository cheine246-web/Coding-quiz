// Schneegelände mit eigenem Shader: Pistenrillen, Glitzern, Markierungen,
// gebackene Baumschatten und echte Spuren der Fahrer.
import * as THREE from '../../vendor/three.min.js';
import { KICKERS, HALF_WIDTH, FINISH, END, START, groundHeight } from '../track.js';
import { fbm, smooth, clamp } from './noise.js';
import { noiseNormal, canvas, texture } from './textures.js';

// Sichtbare Höhe: auf der Piste exakt die Physik, außen Schneewehen und Geländekanten
export function visHeight(x, s) {
  let y = groundHeight(x, s);
  const out = Math.abs(x) - (HALF_WIDTH + 1.5);
  if (out > 0) {
    y += (fbm(x * 0.09 + 20, s * 0.09, 4) - 0.42) * 4.2 * smooth(0, 9, out);
    y += (fbm(x * 0.45, s * 0.45, 2) - 0.4) * 0.35 * smooth(0, 3, out);
  }
  const far = Math.abs(x) - 44;
  if (far > 0) y -= far * far * 0.016;
  return y;
}

export const MAP = { x0: -48, x1: 48, s0: START - 20, s1: END + 20 };

// statische Schatten der Bäume (und Mulden) als Textur
export function shadeMap(trees, sunDir) {
  const W = 1024, H = 4096;
  const c = canvas(W, H, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const px = W / (MAP.x1 - MAP.x0), py = H / (MAP.s1 - MAP.s0);
    const dx = -sunDir.x / sunDir.y, ds = sunDir.z / sunDir.y;    // Schattenrichtung pro Meter Höhe
    g.globalCompositeOperation = 'lighter';
    for (const t of trees) {
      const h = 6 * t.k;
      for (let i = 0; i < 7; i++) {
        const u = i / 7, x = t.x + dx * h * u * 0.75, s = t.s + ds * h * u * 0.75, r = (1.9 - u * 1.5) * t.k;
        const cx = (x - MAP.x0) * px, cy = (s - MAP.s0) * py;
        g.save(); g.translate(cx, cy); g.scale(px * r, py * r);
        const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        gr.addColorStop(0, 'rgba(255,255,255,.34)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore();
      }
    }
  });
  const t = texture(c, { color: false });
  t.flipY = false;
  return t;
}

// Spuren: Die Fahrer "stempeln" in eine Textur, die der Schnee-Shader als Vertiefung liest
export function createTracks(renderer) {
  const rt = new THREE.WebGLRenderTarget(512, 4096, { depthBuffer: false, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const cam = new THREE.OrthographicCamera(-20, 20, MAP.s1, MAP.s0, -1, 1);
  const scene = new THREE.Scene();
  const pos = new Float32Array(12 * 3), alpha = new Float32Array(12);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('a', new THREE.BufferAttribute(alpha, 1));
  geo.setIndex([0, 1, 4, 1, 5, 4, 1, 2, 5, 2, 6, 5, 2, 3, 6, 3, 7, 6]);
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthTest: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: 'attribute float a; varying float va; void main(){ va = a; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying float va; void main(){ gl_FragColor = vec4(va, va, va, 1.0); }',
  }));
  mesh.frustumCulled = false;
  scene.add(mesh);
  const color = new THREE.Color();
  return {
    texture: rt.texture,
    clear() {
      renderer.getClearColor(color);
      const a = renderer.getClearAlpha();
      renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.setRenderTarget(null);
      renderer.setClearColor(color, a);
    },
    // Segment von (x0,s0) nach (x1,s1) mit halber Breite w und Tiefe d
    stamp(x0, s0, x1, s1, w, d) {
      let nx = -(s1 - s0), ny = x1 - x0;
      const l = Math.hypot(nx, ny) || 1;
      nx /= l; ny /= l;
      const offs = [-w, -w * 0.45, w * 0.45, w], al = [0, d, d, 0];
      for (let i = 0; i < 4; i++) {
        pos.set([x0 + nx * offs[i], s0 + ny * offs[i], 0], i * 3);
        pos.set([x1 + nx * offs[i], s1 + ny * offs[i], 0], (i + 4) * 3);
        alpha[i] = alpha[i + 4] = al[i];
      }
      geo.attributes.position.needsUpdate = true; geo.attributes.a.needsUpdate = true;
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(null);
      renderer.autoClear = auto;
    },
  };
}

function snowMaterial(tracks, shade) {
  const detail = noiseNormal(512, 24, 7);
  const uniforms = {
    uDetail: { value: detail }, uTracks: { value: tracks.texture }, uShade: { value: shade },
    uKick: { value: KICKERS.map((k) => new THREE.Vector4(k.x, k.s, k.w / 2, k.len)) },
    uKick2: { value: KICKERS.map((k) => k.table) },
  };
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0, envMapIntensity: 0.5 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vW;
        uniform sampler2D uDetail, uTracks, uShade;
        uniform vec4 uKick[${KICKERS.length}];
        uniform float uKick2[${KICKERS.length}];
        float hsh(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float line(float d, float w){ float f = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - f, w + f, abs(d)); }
        vec2 trackUV(vec2 xs){ return vec2((xs.x + 20.0) / 40.0, (xs.y - (${MAP.s0.toFixed(1)})) / ${(MAP.s1 - MAP.s0).toFixed(1)}); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 xs = vec2(vW.x, -vW.z);
        float inRun = 1.0 - smoothstep(${(HALF_WIDTH - 0.3).toFixed(1)}, ${(HALF_WIDTH + 1.5).toFixed(1)}, abs(vW.x));
        float patchy = texture2D(uDetail, xs * 0.021).a;
        diffuseColor.rgb = mix(vec3(0.80, 0.83, 0.89), vec3(0.90, 0.92, 0.95), smoothstep(0.3, 0.72, patchy));
        float inTrack = step(abs(vW.x), 19.9);
        float tr = texture2D(uTracks, trackUV(xs)).r * inTrack;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.72, 0.80, 0.93), tr);
        // Park-Markierungen (Farbe im Schnee)
        float wob = (texture2D(uDetail, xs * 0.31).a - 0.5) * 0.12;
        for (int i = 0; i < ${KICKERS.length}; i++) {
          vec4 k = uKick[i];
          float dx = abs(xs.x - k.x), ds = xs.y - k.y;
          if (dx > k.z + 0.6 || ds < -k.w - 2.0 || ds > uKick2[i] + 2.0) continue;
          float across = 1.0 - smoothstep(k.z - 0.08, k.z + 0.02, dx + wob);
          float blue = line(ds + 0.28 + wob, 0.2) * across;
          blue = max(blue, line(dx - k.z + 0.2 + wob, 0.09) * step(-k.w, ds) * step(ds, 0.0));
          float dash = line(ds + k.w + 0.5, 0.12) * across * step(0.5, fract(xs.x * 1.4));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.16, 0.72), max(blue, dash) * 0.92);
          float red = line(ds - uKick2[i] + wob, 0.22) * across;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.03, 0.06), red * 0.9);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.90, 0.94, 1.0), across * step(-k.w, ds) * step(ds, 0.0));
        }
        // Zielbereich: kariertes Band
        float fin = line(vW.z + ${FINISH.toFixed(1)}, 0.7) * inRun;
        float chk = step(0.5, fract((floor(xs.x * 1.6) + floor(xs.y * 1.6)) * 0.5));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02 + chk * 0.8), fin);
        // gebackene Schatten der Bäume: kühles Blau
        float sm = texture2D(uShade, vec2((vW.x - (${MAP.x0.toFixed(1)})) / ${(MAP.x1 - MAP.x0).toFixed(1)}, (xs.y - (${MAP.s0.toFixed(1)})) / ${(MAP.s1 - MAP.s0).toFixed(1)})).r;
        float treeShade = clamp(sm * 1.25, 0.0, 1.0);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.30, 0.42, 0.68), treeShade);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float dist = length(vViewPosition);
          vec3 d1 = texture2D(uDetail, xs * 0.11).xyz * 2.0 - 1.0;
          vec3 d2 = texture2D(uDetail, xs * 0.73).xyz * 2.0 - 1.0;
          vec3 pert = vec3(d1.x, 0.0, -d1.y) * (0.10 + (1.0 - inRun) * 0.28) + vec3(d2.x, 0.0, -d2.y) * 0.13 * (1.0 - smoothstep(20.0, 70.0, dist));
          // Pistenraupen-Rillen
          float groove = xs.x * 6.2831853 / 0.19;
          float aa = 1.0 - smoothstep(0.8, 2.6, fwidth(groove));
          pert.x += cos(groove) * 0.20 * aa * inRun * (1.0 - tr);
          // Spur als Rinne
          float e = 0.09;
          float tx = texture2D(uTracks, trackUV(xs + vec2(e, 0.0))).r - texture2D(uTracks, trackUV(xs - vec2(e, 0.0))).r;
          float ts = texture2D(uTracks, trackUV(xs + vec2(0.0, 0.35))).r - texture2D(uTracks, trackUV(xs - vec2(0.0, 0.35))).r;
          pert += vec3(tx, 0.0, -ts * 0.4) * 0.85 * inTrack + vec3(d2.x, 0.0, d2.y) * tr * 0.45;
          normal = normalize(normal + (viewMatrix * vec4(pert, 0.0)).xyz);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          // Eiskristalle: winzige Spiegel, die je nach Blickwinkel aufblitzen
          float dist = length(vViewPosition);
          if (dist < 45.0) {
            vec3 cell = floor(vW * 38.0);
            float g = hsh(cell);
            vec3 vd = normalize(cameraPosition - vW);
            float tw = fract(g * 57.0 + dot(vd, vec3(11.0, 7.0, 13.0)));
            float spark = step(0.965, g) * pow(max(0.0, 1.0 - abs(tw - 0.5) * 9.0), 2.0);
            totalEmissiveRadiance += vec3(2.6, 2.3, 2.0) * spark * (1.0 - dist / 45.0) * (1.0 - treeShade);
          }
          totalEmissiveRadiance += vec3(0.016, 0.028, 0.055);
        }`);
  };
  return m;
}

export function buildTerrain(scene, tracks, shade) {
  const xs = new Set(), ss = new Set();
  for (let x = -19; x <= 19; x += 0.8) xs.add(Math.round(x * 100) / 100);
  for (let x = 20; x <= 48; x += 1.6) { xs.add(x); xs.add(-x); }
  for (const x of [52, 58, 66, 76, 90]) { xs.add(x); xs.add(-x); }
  for (let s = START - 20; s <= END + 20; s += 1.15) ss.add(Math.round(s * 100) / 100);
  for (const k of KICKERS) {
    for (let s = k.s - k.len - 1; s <= k.s + k.table + 2; s += 0.4) ss.add(Math.round(s * 100) / 100);
    ss.add(k.s); ss.add(k.s + 0.03);
    for (const d of [k.w / 2, k.w / 2 + 0.4, k.w / 2 + 0.8, k.w / 2 + 1.2]) { xs.add(k.x + d); xs.add(k.x - d); }
  }
  const X = [...xs].sort((a, b) => a - b), S = [...ss].sort((a, b) => a - b);
  const nx = X.length, ns = S.length;
  const pos = new Float32Array(nx * ns * 3);
  for (let j = 0; j < ns; j++) for (let i = 0; i < nx; i++) pos.set([X[i], visHeight(X[i], S[j]), -S[j]], (j * nx + i) * 3);
  const posA = new THREE.BufferAttribute(pos, 3);
  const full = new THREE.BufferGeometry();
  full.setAttribute('position', posA);
  const all = [];
  for (let j = 0; j < ns - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, d = a + nx, e = d + 1;
      all.push(a, b, d, b, e, d);
    }
  }
  full.setIndex(all);
  full.computeVertexNormals();
  const norA = full.getAttribute('normal');
  const material = snowMaterial(tracks, shade);
  const perRow = (nx - 1) * 6;
  for (let j = 0; j < ns - 1;) {
    let j1 = j + 1;
    while (j1 < ns - 1 && S[j1] - S[j] < 70) j1++;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', posA); g.setAttribute('normal', norA);
    g.setIndex(all.slice(j * perRow, j1 * perRow));
    const mid = (S[j] + S[j1]) / 2;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, groundHeight(0, mid) - 10, -mid), 110);
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    scene.add(mesh);
    j = j1;
  }
}
