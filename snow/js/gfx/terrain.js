// Schneegelände mit eigenem Shader: Pistenrillen, Glitzern, Markierungen,
// gebackene Baumschatten und echte Spuren der Fahrer.
import * as THREE from '../../vendor/three.min.js';
import { KICKERS, WAVES, PIPE, LIP, LIP_ANGLE, HALF_WIDTH, FINISH, END, START, groundHeight, wallHeight, wallX, arcX } from '../track.js';
import { fbm, smooth } from './noise.js';
import { canvas, texture } from './textures.js';
import { SUN_DIR } from './sky.js';
import { NIGHT, FLOOD_GLSL, kickerNeon, NEON } from './light.js';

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

// statische Baumschatten: der Umriss der Fichte, entlang der Sonnenrichtung auf den Schnee gelegt
export function shadeMap(trees, sunDir, atlas, small) {
  const W = small ? 512 : 1024, H = small ? 4096 : 8192;
  const img = atlas.image, cw = img.width / 16, ch = img.height / 3;
  // Umrisse einmal ausschneiden (Blick aus Sonnenrichtung = breiteste Ansicht quer zum Schatten)
  const shape = [0, 1, 2].map((v) => canvas(96, 240, (g, w, h) => {
    g.drawImage(img, 5 * cw, v * ch, cw, ch, 0, 0, w, h);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  }));
  const c = canvas(W, H, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const px = W / (MAP.x1 - MAP.x0), py = H / (MAP.s1 - MAP.s0);
    const ux = -sunDir.x / sunDir.y, us = sunDir.z / sunDir.y;       // Schattenlänge pro Meter Höhe
    const l = Math.hypot(ux, us), nx = -us / l, ns = ux / l;
    for (const t of trees) {
      // die Piste fällt ab: Schatten bergab werden etwas länger
      const h = t.h * 1.04, w = h * 0.4, k = 1 / (1 - 0.24 * us);
      const ax = ux * h * k, as = us * h * k;
      g.setTransform(nx * w * px / 96, ns * w * py / 96, -ax * px / 240, -as * py / 240,
        (t.x - MAP.x0 + ax - nx * w / 2) * px, (t.s - MAP.s0 + as - ns * w / 2) * py);
      g.globalAlpha = 0.95;
      if (!NIGHT) g.drawImage(shape[t.v], 0, 0);
      // Umgebungsschatten am Stamm
      g.setTransform(px * w * 0.55, 0, 0, py * w * 0.55, (t.x - MAP.x0) * px, (t.s - MAP.s0) * py);
      g.globalAlpha = 0.55;
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      gr.addColorStop(0, '#fff'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill();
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

// Kicker, deren Markierung gerade gezeichnet wird (die nächsten vier)
const kickA = Array.from({ length: 4 }, () => new THREE.Vector4(0, -9999, 0, 0));
const kickB = [0, 0, 0, 0];
const kickC = Array.from({ length: 4 }, () => new THREE.Vector3());
export function focusTerrain(sNow) {
  const near = KICKERS.filter((k) => k.s + k.table > sNow - 12).slice(0, 4);
  for (let i = 0; i < 4; i++) {
    const k = near[i];
    if (k) { kickA[i].set(k.x, k.s, k.w / 2, k.len); kickB[i] = k.table; kickC[i].set(...kickerNeon(k)); } else kickA[i].set(0, -9999, 0, 0);
  }
}

function snowMaterial(tracks, shade, tex) {
  const uniforms = {
    uSnow: { value: tex.snow }, uPowder: { value: tex.powder }, uTracks: { value: tracks.texture }, uShade: { value: shade },
    uKick: { value: kickA }, uKick2: { value: kickB }, uKick3: { value: kickC }, uSunV: { value: SUN_DIR },
  };
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0, envMapIntensity: 1 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aPipe; varying vec3 vW, vPipe;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPipe = aPipe; vW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vW, vPipe;
        uniform sampler2D uSnow, uPowder, uTracks, uShade;
        uniform vec4 uKick[4]; uniform float uKick2[4]; uniform vec3 uKick3[4]; uniform vec3 uSunV;
        float gShade, gFlood; vec3 gGlow;
        ${FLOOD_GLSL}
        float hsh(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float line(float d, float w){ float f = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - f, w + f, abs(d)); }
        vec2 trackUV(vec2 xs){ return vec2((xs.x + 20.0) / 40.0, (xs.y - (${MAP.s0.toFixed(1)})) / ${(MAP.s1 - MAP.s0).toFixed(1)}); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 xs = vec2(vPipe.x, -vW.z);                    // quer über die Fläche gemessen, damit steile Wände nicht verzerren
        float camD = length(vViewPosition);
        float edge = abs(vW.x) + sin(xs.y * 0.21) * 0.35 + sin(xs.y * 0.83) * 0.16;
        float inRun = 1.0 - smoothstep(${(HALF_WIDTH - 0.1).toFixed(1)}, ${(HALF_WIDTH + 0.8).toFixed(1)}, edge);
        // zwei gescannte Schneeoberflächen: feine auf der Piste, Pulver daneben
        vec3 s1 = texture2D(uSnow, xs * 0.40).xyz, s2 = texture2D(uPowder, xs * 0.17).xyz, s3 = texture2D(uSnow, xs.yx * 0.057).xyz;
        float det = mix(s2.z, s1.z, inRun) - 0.5, big = s3.z - 0.5;
        diffuseColor.rgb = vec3(0.90, 0.915, 0.94) * (1.0 + det * mix(0.30, 0.16, inRun) + big * 0.10);
        float inTrack = step(abs(vPipe.x), 19.9);
        float tr = texture2D(uTracks, trackUV(xs)).r * inTrack;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.80, 0.86, 0.95), tr);
        // Park-Markierungen (Farbe im Schnee)
        gFlood = flood(vec2(vW.x, xs.y)); gGlow = vec3(0.0);
        float wob = det * 0.10;
        for (int i = 0; i < 4; i++) {
          vec4 k = uKick[i];
          float dx = abs(xs.x - k.x), ds = xs.y - k.y;
          if (dx > k.z + 0.6 || ds < -k.w - 2.0 || ds > uKick2[i] + 2.0) continue;
          float across = 1.0 - smoothstep(k.z - 0.08, k.z + 0.02, dx + wob);
          float blue = line(ds + 0.28 + wob, 0.2) * across;
          blue = max(blue, line(dx - k.z + 0.2 + wob, 0.07) * step(-k.w, ds) * step(ds, 0.0));
          float dash = line(ds + k.w + 0.5, 0.10) * across * step(0.5, fract(xs.x * 1.4));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02, 0.15, 0.62) * (0.9 + det), max(blue, dash) * 0.88);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.03, 0.05), line(ds - uKick2[i] + wob, 0.16) * across * 0.8);${NIGHT ? `
          // Neonkante, die in den Schnee hineinleuchtet
          float rim = max(dx - k.z, 0.0);
          float side = exp(-abs(dx - k.z + 0.1) * 2.6) * smoothstep(-k.w - 1.0, -k.w + 1.0, ds) * step(ds, 0.1);
          gGlow += uKick3[i] * (max(blue, dash * 0.7) * 1.9 + exp(-abs(ds) * 1.5 - rim * 2.0) * 0.30 + side * 0.22);` : ''}
        }
        if (vPipe.z > 0.01) {
          // Halfpipe: blau gefärbte Kante, glatt gefräste und leicht eisige Wand
          float d = vPipe.y + wob, k = vPipe.z;
          float icy = smoothstep(-8.0, -2.0, vPipe.y) * step(vPipe.y, 0.05) * k;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.86, 0.94, 1.03), icy);
          float cope = line(d + 0.30, 0.17), low = line(d + 2.1, 0.045) * step(0.25, fract(xs.y * 0.25));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02, 0.15, 0.62), max(cope, low * 0.7) * k * 0.9);${NIGHT ? `
          vec3 neon = vW.x > 0.0 ? vec3(${NEON[1].join()}) : vec3(${NEON[0].join()});
          float beat = 0.75 + 0.25 * sin(xs.y * 0.35);
          gGlow += neon * k * beat * (cope * 1.5 + exp(-abs(d) * 0.95) * 0.34);` : ''}
        }
        float fin = line(vW.z + ${FINISH.toFixed(1)}, 0.7) * inRun;
        float chk = step(0.5, fract((floor(xs.x * 1.6) + floor(xs.y * 1.6)) * 0.5));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02 + chk * 0.8), fin);
        vec2 shUv = vec2((vW.x - (${MAP.x0.toFixed(1)})) / ${(MAP.x1 - MAP.x0).toFixed(1)}, (xs.y - (${MAP.s0.toFixed(1)})) / ${(MAP.s1 - MAP.s0).toFixed(1)});
        gShade = clamp(texture2D(uShade, shUv).r * 1.06, 0.0, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float near = 1.0 - smoothstep(18.0, 80.0, camD);
          vec2 p = (s1.xy * 2.0 - 1.0) * mix(0.25, 0.34, inRun) * near + (s2.xy * 2.0 - 1.0) * mix(0.55, 0.10, inRun) + (s3.xy * 2.0 - 1.0) * 0.34;
          vec3 pert = vec3(p.x, 0.0, -p.y);
          // Pistenraupe: feine Rillen und alle 4,6 m eine Naht
          float g = xs.x * 6.2831853 / 0.075, aa = (1.0 - smoothstep(0.3, 1.0, fwidth(g))) * (1.0 - smoothstep(9.0, 26.0, camD));
          float lane = abs(fract(xs.x / 4.6 + 0.5) - 0.5) * 4.6;
          pert.x += (cos(g) * 0.17 * aa + sin(lane * 22.0) * exp(-lane * 9.0) * 0.5) * inRun * (1.0 - tr) * (0.7 + det);
          float e = 0.08;
          float tx = texture2D(uTracks, trackUV(xs + vec2(e, 0.0))).r - texture2D(uTracks, trackUV(xs - vec2(e, 0.0))).r;
          float ts = texture2D(uTracks, trackUV(xs + vec2(0.0, 0.35))).r - texture2D(uTracks, trackUV(xs - vec2(0.0, 0.35))).r;
          pert += vec3(tx, 0.0, -ts * 0.4) * 1.1 * inTrack + vec3(p.x, 0.0, -p.y) * tr * 0.8;
          normal = normalize(normal + (viewMatrix * vec4(pert, 0.0)).xyz);
        }`)
      // Baumschatten nehmen nur das Sonnenlicht weg, das Himmelsblau bleibt
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse *= (1.0 - gShade * 0.94) * gFlood;
        reflectedLight.directSpecular *= (1.0 - gShade) * gFlood;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += gGlow;
        if (camD < 34.0) {
          // Eiskristalle: winzige Spiegel, die je nach Blickwinkel aufblitzen
          vec3 vd = normalize(cameraPosition - vW);
          // Kristallgröße wächst stufenweise mit der Entfernung, damit kein Moiré entsteht
          float g = hsh(floor(vW * 60.0 / exp2(max(0.0, ceil(log2(camD / 3.0))))));
          float tw = fract(g * 57.0 + dot(vd, vec3(11.0, 7.0, 13.0)));
          float spark = step(0.972, g) * pow(max(0.0, 1.0 - abs(tw - 0.5) * 9.0), 2.0);
          totalEmissiveRadiance += vec3(1.9, 1.8, 1.65) * spark * (1.0 - camD / 34.0) * (1.0 - gShade) * gFlood;
        }`);
  };
  return m;
}

export function buildTerrain(scene, tracks, shade, tex) {
  const xs = new Set(), ss = new Set();
  for (let x = -19; x <= 19; x += 0.8) xs.add(Math.round(x * 100) / 100);
  for (let x = 20; x <= 48; x += 1.6) { xs.add(x); xs.add(-x); }
  for (const x of [52, 58, 66, 76, 90]) { xs.add(x); xs.add(-x); }
  for (let s = START - 20; s <= END + 20; s += 1.15) ss.add(Math.round(s * 100) / 100);
  for (const w of WAVES) for (let s = w.s0; s <= w.s1; s += 0.6) ss.add(Math.round(s * 100) / 100);
  for (const k of KICKERS) {
    for (let s = k.s - k.len - 1; s <= k.s + k.table + 2; s += 0.4) ss.add(Math.round(s * 100) / 100);
    ss.add(k.s); ss.add(k.s + 0.03);
    for (const d of [k.w / 2, k.w / 2 + 0.4, k.w / 2 + 0.8, k.w / 2 + 1.2]) { xs.add(k.x + d); xs.add(k.x - d); }
  }
  // Halfpipe-Wände: feine Spalten entlang des Bogens
  const lips = [LIP, LIP + 0.05];
  if (PIPE.runs.length) {
    for (const x of [...xs]) if (Math.abs(x) > PIPE.flat - 0.1 && Math.abs(x) < LIP + 0.3) xs.delete(x);
    for (let i = 0; i <= 13; i++) { const x = wallX(LIP_ANGLE * i / 13); xs.add(x); xs.add(-x); }
    for (const x of [...lips, LIP + 0.6]) { xs.add(x); xs.add(-x); }
    for (const p of PIPE.runs) for (const e of [p.s0, p.s1 - 14]) for (let s = e; s <= e + 14; s += 0.7) ss.add(Math.round(s * 100) / 100);
  }
  const X = [...xs].sort((a, b) => a - b), S = [...ss].sort((a, b) => a - b);
  const nx = X.length, ns = S.length;
  const pos = new Float32Array(nx * ns * 3);
  for (let j = 0; j < ns; j++) for (let i = 0; i < nx; i++) pos.set([X[i], visHeight(X[i], S[j]), -S[j]], (j * nx + i) * 3);
  const pipe = new Float32Array(nx * ns * 3);
  for (let j = 0; j < ns; j++) {
    const h = wallHeight(S[j]), k = Math.min(1, h / 2.5), edge = arcX(LIP, S[j]);
    for (let i = 0; i < nx; i++) { const u = arcX(X[i], S[j]); pipe.set([u, Math.abs(u) - edge, k], (j * nx + i) * 3); }
  }
  const pipeA = new THREE.BufferAttribute(pipe, 3);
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
  const material = snowMaterial(tracks, shade, tex);
  const perRow = (nx - 1) * 6;
  const keepX = X.map((x, i) => i).filter((i) => i === 0 || i === nx - 1 || i % 4 === 0 || lips.includes(Math.abs(X[i])) || Math.abs(X[i]) === PIPE.flat);
  const chunks = [];
  for (let j = 0; j < ns - 1;) {
    let j1 = j + 1;
    while (j1 < ns - 1 && S[j1] - S[j] < 70) j1++;
    const coarse = [];
    const rows = [];
    for (let k = j; k < j1; k += 3) rows.push(k);
    rows.push(j1);
    for (let r = 0; r < rows.length - 1; r++) {
      for (let i = 0; i < keepX.length - 1; i++) {
        const a = rows[r] * nx + keepX[i], b = rows[r] * nx + keepX[i + 1], d = rows[r + 1] * nx + keepX[i], e = rows[r + 1] * nx + keepX[i + 1];
        coarse.push(a, b, d, b, e, d);
      }
    }
    const mid = (S[j] + S[j1]) / 2;
    const sphere = new THREE.Sphere(new THREE.Vector3(0, groundHeight(0, mid) - 10, -mid), 110);
    const make = (index) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', posA); g.setAttribute('normal', norA); g.setAttribute('aPipe', pipeA);
      g.setIndex(index); g.boundingSphere = sphere;
      const mesh = new THREE.Mesh(g, material);
      mesh.receiveShadow = true;
      scene.add(mesh);
      return mesh;
    };
    chunks.push({ s0: S[j], s1: S[j1], fine: make(all.slice(j * perRow, j1 * perRow)), coarse: make(coarse) });
    j = j1;
  }
  return (sNow) => {
    focusTerrain(sNow);
    for (const c of chunks) {
      const near = c.s0 < sNow + 170 && c.s1 > sNow - 90;
      c.fine.visible = near; c.coarse.visible = !near;
    }
  };
}
