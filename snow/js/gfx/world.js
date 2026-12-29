// Lädt alle Bilder und Netze der Landschaft (gebaut mit tools/world/)
import * as THREE from '../../vendor/three.min.js';
import { loadSky } from './sky.js';

export async function loadWorld(renderer, small) {
  const at = (f) => new URL('../../' + f, import.meta.url).href;
  const loader = new THREE.TextureLoader();
  const tex = async (f, { color = false, repeat = true } = {}) => {
    const t = await loader.loadAsync(at(f));
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  const rocks = async () => {
    const r = await fetch(at('models/rocks.bin'));
    if (!r.ok) throw new Error('rocks.bin ' + r.status);
    const buf = await r.arrayBuffer(), n = new DataView(buf).getUint32(0, true);
    let o = 4 + n;
    const take = (Type, len) => { const a = new Type(buf, o, len); o += a.byteLength; return a; };
    const out = [];
    for (const [nv, ni] of JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)))) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(take(Float32Array, nv * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(take(Float32Array, nv * 3), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(take(Float32Array, nv * 2), 2));
      g.setIndex(new THREE.BufferAttribute(take(Uint32Array, ni), 1));
      out.push(g);
    }
    return out;
  };
  const [sky, trees, snow, powder, geos, r0, n0, r1, n1, crowd] = await Promise.all([
    loadSky(renderer, small), tex(small ? 'world/trees_s.webp' : 'world/trees.webp', { color: true, repeat: false }), tex('models/snow.webp'), tex('models/powder.webp'),
    rocks(), tex('models/rock0.webp', { color: true }), tex('models/rock0_n.webp'), tex('models/rock1.webp', { color: true }), tex('models/rock1_n.webp'),
    tex('world/crowd.webp', { color: true, repeat: false }),
  ]);
  trees.anisotropy = 4;
  return { sky, crowd, trees, snow, powder, rocks: [{ geo: geos[0], map: r0, normalMap: n0 }, { geo: geos[1], map: r1, normalMap: n1 }] };
}
