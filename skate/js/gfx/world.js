// Der Skatepark als Bild: Oberflächen, vorberechnetes Licht, Wandbilder, Publikum, Bäume, Fahnen, Anzeigetafel.
import * as THREE from '../../vendor/three.min.js';
import { patches, spots, SCREEN, LAMPS } from '../park.js';
import { SUN_DIR, SUN_COLOR, SUN_POWER } from './sky.js';
import { canvas, texture } from './textures.js';
import { mulberry, clamp } from './noise.js';

const FONT = '"Barlow Condensed", "Arial Black", sans-serif';
const INK = ['#ff5a1f', '#ffc21a', '#17b3a6', '#f2386f', '#1d3e8f', '#f3efe6', '#141722', '#7a4be0'];

// ---------- gemalte Flächen ----------
function outlined(g, text, x, y, size, fill, line, w, tilt = -0.06) {
  g.save(); g.translate(x, y); g.rotate(tilt); g.font = `italic 900 ${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.strokeStyle = '#10121b'; g.lineWidth = w * 2.1; g.strokeText(text, size * 0.035, size * 0.05);
  g.strokeStyle = line; g.lineWidth = w; g.strokeText(text, 0, 0);
  const gr = g.createLinearGradient(0, -size * 0.45, 0, size * 0.45); gr.addColorStop(0, fill[0]); gr.addColorStop(1, fill[1]); g.fillStyle = gr; g.fillText(text, 0, 0);
  g.restore();
}
// Wandbild: 28 m breit, zwei Reihen mit je vier Motiven
function mural() {
  return texture(canvas(4096, 512, (g, W, H) => {
    const r = mulberry(11), N = 7, w = W / N, pick = (not) => { let c; do c = INK[(r() * INK.length) | 0]; while (c === not); return c; };
    const base = ['#1d3e8f', '#ff5a1f', '#141722', '#17b3a6', '#f2386f', '#1d3e8f', '#ffc21a'];
    for (let i = 0; i < N; i++) {
      const x = i * w; g.save(); g.beginPath(); g.rect(x, 0, w, H); g.clip(); g.fillStyle = base[i]; g.fillRect(x, 0, w, H);
      // große Formen
      for (let k = 0; k < 7; k++) {
        g.fillStyle = pick(base[i]); g.globalAlpha = 0.92; const cx = x + r() * w, cy = r() * H, q = 60 + r() * 170; g.beginPath();
        if (k % 3 === 0) g.arc(cx, cy, q, r() * 6, r() * 6 + 3.4); else if (k % 3 === 1) { g.moveTo(cx - q, cy + q * 0.6); g.lineTo(cx + q, cy + q * 0.2); g.lineTo(cx + q * 0.4, cy - q); } else { g.ellipse(cx, cy, q * 1.3, q * 0.34, r() * 3, 0, 7); }
        g.fill();
      }
      g.globalAlpha = 1; g.lineWidth = 9; g.strokeStyle = pick(base[i]);
      for (let k = 0; k < 3; k++) { const y = r() * H, a = 20 + r() * 60; g.beginPath(); for (let t = 0; t <= 40; t++) g.lineTo(x + t / 40 * w, y + Math.sin(t / 40 * 9 + k) * a); g.stroke(); }
      g.fillStyle = 'rgba(255,255,255,.85)'; for (let k = 0; k < 26; k++) { g.beginPath(); g.arc(x + r() * w, r() * H, 2 + r() * 6, 0, 7); g.fill(); }
      g.restore();
    }
    // Schriftzüge im Graffiti-Stil
    outlined(g, 'BETON KING', w * 1.0, H * 0.5, 330, ['#ffe08a', '#ff7a1f'], '#f3efe6', 26); outlined(g, 'OLLIE', w * 2.55, H * 0.52, 330, ['#9ff5e6', '#17b3a6'], '#141722', 26, 0.05);
    outlined(g, 'HAFEN PLAZA', w * 4.2, H * 0.5, 290, ['#ffffff', '#ffc0d2'], '#f2386f', 24); outlined(g, 'SK8', w * 5.55, H * 0.5, 400, ['#ffc21a', '#ff5a1f'], '#141722', 28, 0.07); outlined(g, '360°', w * 6.5, H * 0.52, 330, ['#f3efe6', '#9fc0ff'], '#1d3e8f', 26);
    // Sprühnebel und Alterung
    for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(20,20,26,${r() * 0.05})`; g.fillRect(r() * W, r() * H, 1 + r() * 3, 20 + r() * 160); }
    const gr = g.createLinearGradient(0, H * 0.72, 0, H); gr.addColorStop(0, 'rgba(40,34,26,0)'); gr.addColorStop(1, 'rgba(40,34,26,.5)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  }), { repeat: true });
}
// Bemalung des Plaza-Bodens (64 x 40 m) – Alpha = Farbauftrag
function floorPaint() {
  return texture(canvas(2048, 1280, (g, W, H) => {
    g.clearRect(0, 0, W, H); const M = W / 64, X = (x) => (x + 32) * M, Z = (z) => (z + 20) * M;
    const disc = (x, z, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(X(x), Z(z), r * M, 0, 7); g.fill(); };
    const band = (pts, w, c) => { g.strokeStyle = c; g.lineWidth = w * M; g.lineJoin = 'round'; g.lineCap = 'butt'; g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](X(p[0]), Z(p[1]))); g.stroke(); };
    // geschwungenes Band quer durch den Park
    for (const [o, c] of [[0, '#17a89c'], [1.15, '#f0ead9'], [2.3, '#ff6a24']]) { g.strokeStyle = c; g.lineWidth = 1.15 * M; g.beginPath(); g.moveTo(X(-16), Z(13 + o)); g.bezierCurveTo(X(-6), Z(17 + o), X(4), Z(12 + o), X(12), Z(4.6 + o)); g.bezierCurveTo(X(16), Z(1 + o), X(17), Z(-4 + o), X(22), Z(-9 + o)); g.stroke(); }
    disc(-9.6, -16.4, 2.6, '#f0ead9'); disc(-9.6, -16.4, 2.0, '#f2386f'); disc(-9.6, -16.4, 1.0, '#f0ead9');
    disc(13.6, -9.4, 3.7, '#ffc21a'); disc(13.6, -9.4, 3.0, '#1d3e8f');
    for (let i = 0; i < 9; i++) band([[-8 + i * 1.3, -6.9], [-7.3 + i * 1.3, -5.6]], 0.5, i % 2 ? '#f0ead9' : '#17a89c');
    // großes Logo vor der Treppe
    g.save(); g.translate(X(12.3), Z(-0.6)); g.rotate(Math.PI / 2); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `italic 900 ${2.6 * M}px ${FONT}`; g.fillStyle = '#f0ead9'; g.fillText('BETON', 0, -1.0 * M); g.fillStyle = '#ff6a24'; g.fillText('KING', 0, 1.15 * M); g.restore();
    band([[23.5, -9.5], [31, -9.5]], 0.35, '#ffc21a'); band([[23.5, 9.5], [31, 9.5]], 0.35, '#ffc21a'); disc(-24, 15, 3.1, '#f2386f'); disc(-24, 15, 2.5, '#f0ead9'); disc(-24, 15, 1.9, '#17a89c');
  }), { aniso: 16 });
}
function bannerArt() {
  return texture(canvas(4096, 192, (g, W, H) => {
    const T = ['BETON KING', 'HAFEN PLAZA', 'ROLLWERK', 'KANTE & CO', 'BETON KING', 'FLIP KLUB', 'NORDPARK', 'SK8 CONTEST'], C = [['#141722', '#ffc21a'], ['#ff5a1f', '#fff'], ['#f3efe6', '#1d3e8f'], ['#17b3a6', '#0d1420'], ['#1d3e8f', '#fff'], ['#f2386f', '#fff'], ['#ffc21a', '#141722'], ['#141722', '#17e0cf']], w = W / 8;
    T.forEach((t, i) => { g.fillStyle = C[i][0]; g.fillRect(i * w, 0, w, H); g.fillStyle = 'rgba(255,255,255,.07)'; g.beginPath(); g.moveTo(i * w + 40, H); g.lineTo(i * w + 190, 0); g.lineTo(i * w + 300, 0); g.lineTo(i * w + 150, H); g.fill(); g.fillStyle = C[i][1]; g.font = `italic 900 118px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, (i + 0.5) * w, H * 0.54, w - 60); });
  }), { repeat: true });
}

// ---------- Material mit Lichtkarte ----------
const U = {};
function surface(o) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, map: o.map || null, normalMap: o.nor || null, roughness: o.rough ?? 0.85, metalness: o.metal || 0, envMapIntensity: 1, side: o.side || THREE.FrontSide, transparent: !!o.fade });
  if (o.nor) m.normalScale.set(o.bump ?? 1, o.bump ?? 1);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uLight: U.light, uSun: U.sun, uPaint: U.paint, uNoise: U.noise, uMural: U.mural });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 uvL, uvM; varying vec2 vL, vM; varying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = uvL; vM = uvM; vW = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uLight, uSun, uPaint, uNoise, uMural; varying vec2 vL, vM; varying vec3 vW; vec3 gSky; float gSun, gRough = 0.0;`)
      .replace('#include <map_fragment>', `
        gSky = texture2D(uLight, vL).rgb; gSky = gSky * gSky * 2.5 * vec3(1.06, 1.0, 0.88); gSun = texture2D(uSun, vL).r;
        ${o.map ? 'vec4 tx = texture2D(map, vMapUv); float lum = dot(tx.rgb, vec3(0.333)); diffuseColor.rgb *= tx.rgb;' : 'float lum = 0.5;'}
        vec3 nz = texture2D(uNoise, vM * 0.043).rgb, nf = texture2D(uNoise, vM * 0.41).rgb;
        ${o.frag || ''}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + gRough, 0.05, 1.0);')
      // Sonne nur dort, wo sie laut Lichtkarte ankommt; Himmelslicht kommt ganz aus der Karte
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse *= gSun; reflectedLight.directSpecular *= gSun;
        reflectedLight.indirectDiffuse = gSky * BRDF_Lambert(material.diffuseColor);
        reflectedLight.indirectSpecular *= clamp(dot(gSky, vec3(0.30)) * 0.9, 0.0, 1.0);`);
  };
  m.customProgramCacheKey = () => 'park' + o.key;
  m.userData.shared = true;
  return m;
}
const WORN = (amt) => `{ float w = smoothstep(${(0.62 - amt).toFixed(2)}, ${(0.80 - amt).toFixed(2)}, nz.g * 0.55 + nf.r * 0.45 + (lum - 0.5) * 0.25); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.385, 0.36) * (0.7 + lum * 0.6), w * 0.85); gRough += w * 0.2; }`;
const JOINT = (v, w) => `smoothstep(${w}, ${w} * 0.35, abs(fract(${v}) - 0.5) - 0.5 + ${w}) `;
// Rollspuren: dunkle Streifen in Fahrtrichtung
const SCUFF = (a) => `{ float s = texture2D(uNoise, vec2(vM.x * 1.3, vM.y * 0.06) * 0.5).g, t = texture2D(uNoise, vec2(vM.x * 0.09, vM.y * 1.1) * 0.5).r; diffuseColor.rgb *= 1.0 - ${a} * smoothstep(0.54, 0.74, s) - ${a} * 0.7 * smoothstep(0.58, 0.78, t); }`;

export async function buildWorld(scene, renderer, small) {
  const loader = new THREE.TextureLoader(), url = (f) => new URL('../../world/' + f + '.webp', import.meta.url).href;
  const names = ['light', 'sun', 'ground', 'ground_n', 'ramp', 'ramp_n', 'wall', 'wall_n', 'deck', 'deck_n', 'sheet', 'sheet_n', 'wood', 'wood_n', 'trees', 'crowd'], T = {};
  (await Promise.all(names.map((n) => loader.loadAsync(url(n))))).forEach((t, i) => { T[names[i]] = t; });
  const aniso = Math.min(small ? 4 : 16, renderer.capabilities.getMaxAnisotropy());
  for (const n of names) {
    const t = T[n]; if (!/_n$|light|sun/.test(n)) t.colorSpace = THREE.SRGBColorSpace;
    if (/light|sun/.test(n)) { t.flipY = false; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; } else if (!/trees|crowd/.test(n)) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; }
  }
  U.light = { value: T.light }; U.sun = { value: T.sun }; U.paint = { value: floorPaint() }; U.mural = { value: mural() }; U.mural.value.anisotropy = aniso;
  U.noise = { value: loader.load(url('noise')) }; U.noise.value.wrapS = U.noise.value.wrapT = THREE.RepeatWrapping;
  const bt = bannerArt();
  const M = {
    ground: surface({ key: 'ground', map: T.ground, nor: T.ground_n, rough: 0.78, bump: 0.55, frag: `
      vec2 sl = vW.xz / 4.0; vec2 id = floor(sl); float h = fract(sin(dot(id, vec2(12.9, 78.2))) * 43758.5);
      diffuseColor.rgb *= 0.86 + 0.20 * h; diffuseColor.rgb *= 0.78 + 0.5 * nz.r;
      vec4 pt = texture2D(uPaint, vec2(vW.x + 32.0, 20.0 - vW.z) / vec2(64.0, 40.0)); float pw = smoothstep(0.45, 0.55, pt.a - 0.55 * smoothstep(0.58, 0.72, nf.g * 0.5 + nz.b * 0.5) );
      diffuseColor.rgb = mix(diffuseColor.rgb, pt.rgb / max(pt.a, 0.01) * (0.55 + lum * 0.7), pw * 0.88); gRough -= pw * 0.12;
      { float s = texture2D(uNoise, vW.xz * vec2(0.9, 0.05)).g, t = texture2D(uNoise, vW.zx * vec2(0.9, 0.05) + 0.3).g; diffuseColor.rgb *= 1.0 - 0.16 * smoothstep(0.58, 0.76, s) - 0.12 * smoothstep(0.60, 0.78, t); }
      float jx = smoothstep(0.0045, 0.0015, abs(fract(sl.x + 0.5) - 0.5)) , jz = smoothstep(0.0045, 0.0015, abs(fract(sl.y + 0.5) - 0.5)); diffuseColor.rgb *= 1.0 - 0.62 * max(jx, jz);
      float stn = smoothstep(0.60, 0.72, nz.b); diffuseColor.rgb *= 1.0 - 0.22 * stn; gRough -= 0.22 * stn;` }),
    ramp: surface({ key: 'ramp', map: T.ramp, nor: T.ramp_n, rough: 0.62, bump: 0.5, frag: `diffuseColor.rgb *= 0.58 + 0.5 * nz.r; ${SCUFF('0.42')} diffuseColor.rgb *= 1.0 - 0.55 * smoothstep(0.006, 0.002, abs(fract(vM.x / 2.4 + 0.5) - 0.5));` }),
    bowl: surface({ key: 'bowl', map: T.ramp, nor: T.ramp_n, rough: 0.42, bump: 0.45, frag: `
      vec3 blue = vec3(0.10, 0.42, 0.56) * (0.55 + lum * 1.0); float band = smoothstep(2.02, 2.05, vW.y) ; blue = mix(blue, vec3(0.93, 0.90, 0.82) * (0.5 + lum), band);
      float tl = band * max(smoothstep(0.03, 0.012, abs(fract(vM.x / 0.18) - 0.5) - 0.47 + 0.03), step(abs(vW.y - 2.22), 0.006)); blue *= 1.0 - 0.0 * tl;
      diffuseColor.rgb = blue; ${SCUFF('0.46')} { float w = smoothstep(0.56, 0.70, nz.g * 0.5 + nf.r * 0.5); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.42, 0.40) * (0.5 + lum), w * 0.55); }` }),
    deck: surface({ key: 'deck', map: T.deck, nor: T.deck_n, rough: 0.85, bump: 0.8, frag: 'diffuseColor.rgb *= 0.78 + 0.5 * nz.r;' }),
    wall: surface({ key: 'wall', map: T.wall, nor: T.wall_n, rough: 0.85, frag: 'diffuseColor.rgb *= 0.80 + 0.42 * nz.r; diffuseColor.rgb *= 1.0 - 0.35 * smoothstep(0.5, 0.0, vW.y) * nf.g;' }),
    mural: surface({ key: 'mural', map: T.wall, nor: T.wall_n, rough: 0.7, frag: `vec3 art = texture2D(uMural, vL2()).rgb; float w = smoothstep(0.66, 0.78, nf.r * 0.5 + nz.g * 0.5); diffuseColor.rgb = mix(art * (0.62 + lum * 0.9), diffuseColor.rgb, w * 0.8);`.replace('vL2()', 'vM') }),
    ledge: surface({ key: 'ledge', map: T.ramp, nor: T.ramp_n, rough: 0.30, bump: 0.25, frag: `diffuseColor.rgb = vec3(0.17, 0.175, 0.19) * (0.5 + lum * 1.0) * (0.8 + 0.5 * nz.r); { float k = smoothstep(0.55, 0.75, texture2D(uNoise, vec2(vM.x * 0.12, vM.y * 2.3)).g); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42), k * 0.45); gRough += k * 0.25; }` }),
    metal: surface({ key: 'metal', rough: 0.34, metal: 0.9, frag: 'diffuseColor.rgb *= vec3(0.60, 0.61, 0.63) * (0.8 + 0.4 * nf.r); gRough += nz.g * 0.2 - 0.05;' }),
    paint: surface({ key: 'paint', rough: 0.34, frag: '{ float w = smoothstep(0.62, 0.72, nf.r * 0.6 + nz.g * 0.4); diffuseColor.rgb = mix(diffuseColor.rgb * 0.85, vec3(0.45, 0.46, 0.48), w); }' }),
    accent: surface({ key: 'accent', map: T.ramp, nor: T.ramp_n, rough: 0.55, bump: 0.5, frag: `diffuseColor.rgb = vColor.rgb * (0.45 + lum * 1.0) * 0.85; ${SCUFF('0.40')} ${WORN(0.02)}` }),
    stairs: surface({ key: 'stairs', map: T.ramp, nor: T.ramp_n, rough: 0.75, frag: 'diffuseColor.rgb *= 0.85 + 0.3 * nz.r;' }),
    soil: surface({ key: 'soil', map: T.ground, nor: T.ground_n, rough: 1, bump: 2, frag: 'diffuseColor.rgb = vec3(0.10, 0.068, 0.042) * (0.4 + lum * 1.4);' }),
    wood: surface({ key: 'wood', map: T.wood, nor: T.wood_n, rough: 0.7, frag: 'diffuseColor.rgb *= (0.75 + 0.5 * nz.r) * (1.0 - 0.7 * smoothstep(0.03, 0.012, abs(fract(vM.y / 0.21) - 0.5) * 0.21));' }),
    banner: surface({ key: 'banner', map: bt, rough: 0.6 }),
    container: surface({ key: 'container', map: T.sheet, nor: T.sheet_n, rough: 0.5, bump: 1.6, frag: 'diffuseColor.rgb = vColor.rgb * (0.35 + lum * 1.15) * (0.75 + 0.5 * nz.r); { float w = smoothstep(0.66, 0.74, nf.g * 0.5 + nz.b * 0.5); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.10, 0.06), w * 0.7); gRough += w * 0.3; }' }),
    dark: surface({ key: 'dark', rough: 0.5, frag: 'diffuseColor.rgb = vec3(0.035, 0.036, 0.042);' }),
    outer: surface({ key: 'outer', map: T.ground, nor: T.ground_n, rough: 0.9, bump: 0.5, fade: true, frag: `diffuseColor.rgb *= vec3(1.0, 0.97, 0.90) * (0.82 + 0.4 * nz.r); { vec2 sl = vW.xz / 6.0; diffuseColor.rgb *= 1.0 - 0.3 * max(smoothstep(0.004, 0.001, abs(fract(sl.x) - 0.5)), smoothstep(0.004, 0.001, abs(fract(sl.y) - 0.5))); } diffuseColor.a = 1.0 - smoothstep(48.0, 74.0, length(vW.xz));` }),
  };
  const SCALE = { ground: 3, ramp: 2.4, bowl: 2.4, deck: 2, wall: 3, mural: 3, ledge: 2, stairs: 2.4, soil: 1, wood: 1.5, accent: 2.4, container: 2.4, outer: 3 };
  // ---------- Flächen gleichen Materials zusammenfassen ----------
  const groups = {}; let muralX = 0, bannerX = 0;
  for (const p of patches) { if (p.mat !== 'none') (groups[p.mat] ||= []).push(p); }
  const meshes = [];
  for (const [mat, list] of Object.entries(groups)) {
    const P = [], N = [], uv = [], L = [], Q = [], C = [], I = [];
    for (const p of list) {
      const o = P.length / 3, n = p.pos.length / 3, k = SCALE[mat] || 1;
      for (const v of p.pos) P.push(v); for (const v of p.nor) N.push(v); for (const v of p.uv2) L.push(v); for (const v of p.idx) I.push(v + o);
      // Schrift muss von außen lesbar sein: läuft u nach links, wird gespiegelt
      let mir = 0; if (mat === 'mural' || mat === 'banner') { let d = 0; for (let i = 1; i < n; i++) { const du = p.uvn[i * 2] - p.uvn[0]; d += du * ((p.pos[i * 3] - p.pos[0]) * p.nor[2] - (p.pos[i * 3 + 2] - p.pos[2]) * p.nor[0]); } mir = d < 0 ? 1 : 0; }
      for (let i = 0; i < n; i++) {
        const un = mir ? 1 - p.uvn[i * 2] : p.uvn[i * 2]; const u = p.uv[i * 2], v = p.uv[i * 2 + 1]; C.push(...p.col);
        if (mat === 'banner') uv.push((bannerX + un * p.lu) / 40, p.uvn[i * 2 + 1]); else uv.push(u / k, v / k);
        if (mat === 'mural') Q.push((muralX + un * p.lu) / 28, p.uvn[i * 2 + 1]); else Q.push(u, v);
      }
      if (mat === 'mural') muralX += p.lu + 1; if (mat === 'banner') bannerX += 7;
    }
    const g = new THREE.BufferGeometry(), F = (a, s) => new THREE.BufferAttribute(new Float32Array(a), s);
    g.setAttribute('position', F(P, 3)); g.setAttribute('normal', F(N, 3)); g.setAttribute('uv', F(uv, 2)); g.setAttribute('uvL', F(L, 2)); g.setAttribute('uvM', F(Q, 2)); g.setAttribute('color', F(C, 3)); g.setIndex(I);
    const m = new THREE.Mesh(g, M[mat]); m.receiveShadow = !/outer|container|banner|dark/.test(mat); m.matrixAutoUpdate = false; if (mat === 'outer') m.renderOrder = -10; scene.add(m); meshes.push(m);
  }

  // ---------- Bäume: vier Ansichten, immer zur Kamera gedreht ----------
  const time = { value: 0 }, cheer = { value: 0 };
  const quads = (list, mat) => { const g = new THREE.InstancedBufferGeometry(), b = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0); g.index = b.index; g.setAttribute('position', b.getAttribute('position')); g.setAttribute('uv', b.getAttribute('uv')); g.setAttribute('inst', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((l) => l.slice(0, 4))), 4)); g.setAttribute('extra', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((l) => l.slice(4, 8))), 4)); g.instanceCount = list.length; const m = new THREE.Mesh(g, mat); m.frustumCulled = false; scene.add(m); return m; };
  quads(spots.trees.map(([x, y, z, k], i) => [x, y, z, k, i, 0, 0, 0]), new THREE.ShaderMaterial({
    uniforms: { map: { value: T.trees }, time }, side: THREE.DoubleSide, alphaToCoverage: true,
    vertexShader: `attribute vec4 inst, extra; uniform float time; varying vec2 vUv; varying float vH; void main(){ vec3 c = inst.xyz; vec2 d = normalize(cameraPosition.xz - c.xz); vec3 r = vec3(d.y, 0.0, -d.x);
      float a = atan(d.x, -d.y) / 1.5707963 + extra.x * 0.0, f = mod(floor(a + 0.5) + 4.0, 4.0); vUv = vec2((uv.x + f) / 4.0, uv.y); vH = uv.y; float s = 4.95 * inst.w; vec3 p = c + r * position.x * s * 0.875 + vec3(0.0, position.y * s, 0.0);
      p += r * sin(time * 1.3 + extra.x * 2.0 + position.y * 2.0) * 0.05 * position.y * position.y; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying float vH; void main(){ vec4 c = texture2D(map, vUv); float a = clamp((c.a - 0.42) / max(fwidth(c.a), 0.0001) + 0.5, 0.0, 1.0); if (a < 0.02) discard; gl_FragColor = vec4(c.rgb * 1.6 * 1.35, a); }`,
  }));
  // ---------- Publikum ----------
  const rc = mulberry(5), crowd = spots.crowd.filter(() => rc() < 0.86).map(([x, y, z, f]) => [x + (rc() - 0.5) * 0.18, y, z, 0.94 + rc() * 0.12, Math.floor(rc() * 8), rc(), f, 0.75 + rc() * 0.4]);
  quads(crowd, new THREE.ShaderMaterial({
    uniforms: { map: { value: T.crowd }, time, cheer }, side: THREE.DoubleSide, alphaToCoverage: true,
    vertexShader: `attribute vec4 inst, extra; uniform float time, cheer; varying vec2 vUv; varying float vK; void main(){ vec3 c = inst.xyz; vec2 d = normalize(cameraPosition.xz - c.xz); vec3 r = vec3(d.y, 0.0, -d.x);
      float ph = extra.y * 6.283, on = smoothstep(extra.y * 0.75, extra.y * 0.75 + 0.15, cheer), hop = on * abs(sin(time * (6.5 + extra.y * 2.5) + ph)) * 0.16; float arms = step(0.5, on) + step(0.93, fract(extra.y * 7.0 + time * 0.05)) * (1.0 - step(0.5, on));
      vUv = vec2((uv.x + extra.x) / 8.0, (uv.y + 1.0 - min(arms, 1.0)) / 2.0); vK = extra.w; float h = 2.2 * inst.w; vec3 p = c + r * position.x * h * 0.5 + vec3(0.0, position.y * h + hop, 0.0) + r * sin(time * 1.1 + ph) * 0.03 * position.y; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: 'uniform sampler2D map; varying vec2 vUv; varying float vK; void main(){ vec4 c = texture2D(map, vUv); float a = clamp((c.a - 0.45) / max(fwidth(c.a), 0.0001) + 0.5, 0.0, 1.0); if (a < 0.02) discard; gl_FragColor = vec4(c.rgb * 1.6 * vK, a); }',
  }));
  // ---------- Fahnen ----------
  const fg = new THREE.PlaneGeometry(0.85, 2.9, 6, 14).translate(0.46, 0, 0), colors = [[0xff5a1f, 0xffffff], [0x17b3a6, 0x10141f], [0xf2386f, 0xffffff], [0xffc21a, 0x141722], [0x1d3e8f, 0xffffff]];
  spots.flags.forEach(([x, z, k], i) => {
    const c = colors[i % 5], tex = texture(canvas(128, 448, (g, W, H) => { g.fillStyle = '#' + c[0].toString(16).padStart(6, '0'); g.fillRect(0, 0, W, H); g.save(); g.translate(W / 2, H / 2); g.rotate(-Math.PI / 2); g.fillStyle = '#' + c[1].toString(16).padStart(6, '0'); g.font = `italic 900 92px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('BETON KING', 0, 6, H - 50); g.restore(); }));
    const m = new THREE.Mesh(fg, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { map: { value: tex }, time, ph: { value: i * 1.7 } },
      vertexShader: 'uniform float time, ph; varying vec2 vUv; varying float vS; void main(){ vUv = uv; vec3 p = position; float w = sin(p.x * 4.0 - time * 5.0 + ph + p.y * 0.8) * 0.13 * p.x; vS = cos(p.x * 4.0 - time * 5.0 + ph + p.y * 0.8); p.z += w; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
      fragmentShader: 'uniform sampler2D map; varying vec2 vUv; varying float vS; void main(){ vec3 c = texture2D(map, vUv).rgb; gl_FragColor = vec4(c * (0.62 + 0.24 * vS), 1.0); }' }));
    m.position.set(x, 3.6, z); m.rotation.y = -0.35; scene.add(m);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 5.2, 8), new THREE.MeshStandardMaterial({ color: 0xc8ccd4, metalness: 0.8, roughness: 0.35 })); pole.position.set(x, 2.6, z); scene.add(pole);
  });
  // ---------- Anzeigetafel ----------
  const sc = document.createElement('canvas'); sc.width = 768; sc.height = 352; const sctx = sc.getContext('2d'), stex = new THREE.CanvasTexture(sc); stex.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN.w, SCREEN.h), new THREE.MeshBasicMaterial({ map: stex, color: new THREE.Color(1.25, 1.25, 1.25) })); board.position.set(SCREEN.x, SCREEN.y, SCREEN.z); board.rotation.y = -Math.PI / 2; scene.add(board);
  let last = '';
  function screen(title, big, sub) {
    const k = title + big + sub; if (k === last) return; last = k; const g = sctx, W = 768, H = 352;
    const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#0d1226'); gr.addColorStop(1, '#1b2a5c'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = '#ff5a1f'; g.beginPath(); g.moveTo(0, 0); g.lineTo(W * 0.62, 0); g.lineTo(W * 0.56, 74); g.lineTo(0, 74); g.fill();
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = `italic 900 54px ${FONT}`; g.fillText(title, 28, 41, W * 0.5);
    g.textAlign = 'center'; g.font = `italic 900 170px ${FONT}`; g.fillText(big, W / 2, 196, W - 60); g.fillStyle = '#ffc21a'; g.font = `italic 800 48px ${FONT}`; g.fillText(sub, W / 2, 312, W - 60);
    g.fillStyle = 'rgba(0,0,0,.16)'; for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1); stex.needsUpdate = true;
  }
  screen('BETON KING', 'HAFEN PLAZA', 'SKATE CONTEST');
  const sun = new THREE.DirectionalLight(SUN_COLOR, SUN_POWER); sun.position.copy(SUN_DIR).multiplyScalar(40); scene.add(sun, sun.target);
  return { sun, screen, update(t, ch) { time.value = t % 1000; cheer.value = ch; }, crowd };
}
