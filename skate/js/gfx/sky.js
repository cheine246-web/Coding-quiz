// Himmel: HDRI „shanghai_riverside“ (Poly Haven, CC0), aufbereitet von tools/sky.py. Dazu das passende Sonnenlicht.
import * as THREE from '../../vendor/three.min.js';

// muss zu tools/bake_light.py passen
const EL = 31 * Math.PI / 180, L = Math.hypot(0.75, 0.66);
export const SUN_DIR = new THREE.Vector3(-0.75 / L * Math.cos(EL), Math.sin(EL), 0.66 / L * Math.cos(EL));
export const SUN_COLOR = new THREE.Color(1, 0.82, 0.60), SUN_POWER = 3.7;
export const RANGE = 1.6, TURN = 0.4648;
const LO = -13.975, HI = 42.012;

export async function loadSky(renderer, small) {
  const loader = new THREE.TextureLoader(), url = (f) => new URL('../../world/' + f, import.meta.url).href;
  const big = !small && renderer.capabilities.maxTextureSize >= 8192;
  const [full, band] = await Promise.all([loader.loadAsync(url('sky.webp')), loader.loadAsync(url(big ? 'panorama.webp' : 'panorama_s.webp'))]);
  for (const t of [full, band]) { t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { full: { value: full }, band: { value: band }, sharp: { value: 0 } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.0); }',
    fragmentShader: `uniform sampler2D full, band; uniform float sharp; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float u = atan(d.x, -d.z) / 6.2831853 + 0.5 + ${TURN}, e = degrees(asin(clamp(d.y, -1.0, 1.0)));
        vec3 c = texture2D(full, vec2(u, e / 180.0 + 0.5)).rgb;
        float w = smoothstep(${LO}, ${LO + 2}, e) * (1.0 - smoothstep(${HI - 6}, ${HI}, e)) * sharp;
        if (w > 0.0) c = mix(c, texture2D(band, vec2(u, (e - (${LO})) / ${HI - LO})).rgb, w);
        gl_FragColor = vec4(c * ${RANGE.toFixed(2)}, 1.0);
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), mat);
  dome.frustumCulled = false; dome.renderOrder = -1000;
  const s = new THREE.Scene(); s.add(dome);
  const pmrem = new THREE.PMREMGenerator(renderer), env = pmrem.fromScene(s, 0, 1, 500).texture; pmrem.dispose();
  mat.uniforms.sharp.value = 1;
  return { dome, env };
}
