// Verschneite Fichten: aus 3D-Scans in Blender gerendert, je Baum aus 16 Richtungen
// mit echter Beleuchtung. Im Spiel nur zwei Dreiecke pro Baum.
import * as THREE from '../../vendor/three.min.js';
import { mulberry } from './noise.js';
import { HALF_WIDTH, END, START } from '../track.js';
import { RANGE } from './sky.js';
import { visHeight } from './terrain.js';
import { NIGHT, flood } from './light.js';

export const VIEWS = 16, KINDS = 3;
const REAL = [9.6, 8.0, 10.6];                                 // Höhe der Vorlagen in Metern
export const FRAME = 1.04, ASPECT = 0.4, SINK = 0.015;         // Bildausschnitt wie in tools/world/spruces.py

export function treeSpots(thin = 1) {
  const rnd = mulberry(11), out = [];
  const add = (side, d, s, h) => {
    const v = (rnd() * KINDS) | 0;
    out.push({ x: side * (HALF_WIDTH + d), s, h, v, k: h / 6, r: rnd() });
  };
  for (let s = START - 45; s < END + 60; s += 2.1) {
    const grove = 0.55 + 0.45 * Math.sin(s * 0.031 + 2) * Math.sin(s * 0.0127);      // Lichtungen
    for (const side of [-1, 1]) {
      if (rnd() < 0.62 * grove) add(side, 6 + rnd() * 6, s + rnd() * 2, 4 + rnd() * rnd() * 6);
      if (rnd() < 0.95 * grove) add(side, 11 + rnd() * 11, s + rnd() * 2, 7 + rnd() * 7);
      for (let i = 0; i < 3; i++) if (rnd() < 0.85 / thin) add(side, 21 + rnd() * 26, s + rnd() * 2, 8.5 + rnd() * 7.5);
      if (rnd() < 0.8 / thin) add(side, 45 + rnd() * 24, s + rnd() * 2, 9 + rnd() * 7);
    }
  }
  return out;
}

export function buildTrees(scene, spots, atlas) {
  const list = spots.slice().sort((a, b) => a.s - b.s);
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, toneMapped: false, fog: true, alphaToCoverage: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { atlas: { value: null } }]),
    vertexShader: `attribute vec4 tree; attribute vec3 kind; varying vec2 vUv; varying vec3 vCell; varying vec3 vTone;
      #include <fog_pars_vertex>
      void main(){
        vec2 d = normalize(tree.xz - cameraPosition.xz);
        vec3 right = vec3(-d.y, 0.0, d.x);
        vec3 p = tree.xyz + right * position.x * tree.w * ${ASPECT.toFixed(3)} + vec3(0.0, position.y * tree.w, 0.0);
        float a = fract(atan(d.x, -d.y) / 6.2831853) * ${VIEWS}.0;
        vUv = uv; vCell = vec3(floor(a), fract(a), kind.x); ${NIGHT ? 'vTone = kind.y * (vec3(0.055, 0.085, 0.15) + vec3(0.62, 0.58, 0.50) * kind.z * (1.0 - 0.55 * uv.y));' : 'vTone = vec3(kind.y);'}
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform sampler2D atlas; varying vec2 vUv; varying vec3 vCell; varying vec3 vTone;
      #include <fog_pars_fragment>
      vec4 cell(float i){ vec2 o = vec2(mod(i, ${VIEWS}.0), ${KINDS - 1}.0 - floor(vCell.z + 0.5));
        return texture2D(atlas, (o + clamp(vUv, vec2(0.012, 0.004), vec2(0.988, 0.996))) / vec2(${VIEWS}.0, ${KINDS}.0)); }
      void main(){
        float i = floor(vCell.x + 0.5), t = smoothstep(0.3, 0.7, vCell.y);
        vec4 a = cell(i), b = cell(i + 1.0);
        float al = mix(a.a, b.a, t);
        vec3 col = (a.rgb * a.a * (1.0 - t) + b.rgb * b.a * t) / max(al, 0.001);
        al = clamp((al - 0.42) / max(fwidth(al), 0.02) + 0.5, 0.0, 1.0);
        if (al < 0.25) discard;
        gl_FragColor = vec4(col * ${RANGE.toFixed(2)} * vTone, al);
        #include <fog_fragment>
      }`,
  });
  mat.uniforms.atlas.value = atlas;
  // in Abschnitte teilen, damit Bäume hinter der Kamera wegfallen
  for (let from = 0; from < list.length;) {
    let to = from;
    while (to < list.length && list[to].s < list[from].s + 90) to++;
    const part = list.slice(from, to).reverse();
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const tree = new Float32Array(part.length * 4), kind = new Float32Array(part.length * 3);
    part.forEach((t, i) => {
      const size = t.h * FRAME;
      tree.set([t.x, visHeight(t.x, t.s) - t.h * SINK - 0.18, -t.s, size], i * 4);
      // nachts fällt etwas Flutlicht auf die Bäume am Pistenrand
      kind.set([t.v, 0.86 + t.r * 0.2, NIGHT ? flood(0, t.s) * Math.exp(-Math.max(0, Math.abs(t.x) - 20) / 9) : 0], i * 3);
    });
    g.setAttribute('tree', new THREE.InstancedBufferAttribute(tree, 4));
    g.setAttribute('kind', new THREE.InstancedBufferAttribute(kind, 3));
    g.instanceCount = part.length;
    const mid = (list[from].s + list[to - 1].s) / 2;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, visHeight(0, mid), -mid), 105);
    scene.add(new THREE.Mesh(g, mat));
    from = to;
  }
}
