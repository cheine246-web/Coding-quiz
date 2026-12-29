// Himmel und Gebirge: in Blender vorberechnetes Panorama (tools/world/), dazu das passende Licht.
import * as THREE from '../../vendor/three.min.js';
import { NIGHT } from './light.js';

// Tag: muss zu tools/world/common.py passen (Sonne rechts hinten, 33° hoch). Nacht: Flutlicht von oben.
const AZ = (NIGHT ? 128 : 113) * Math.PI / 180, EL = (NIGHT ? 52 : 33) * Math.PI / 180;
export const SUN_DIR = new THREE.Vector3(Math.sin(AZ) * Math.cos(EL), Math.sin(EL), -Math.cos(AZ) * Math.cos(EL));
export const SUN_COLOR = NIGHT ? new THREE.Color(1, 0.95, 0.86) : new THREE.Color(1, 0.93, 0.82);
export const SUN_POWER = NIGHT ? 3.3 : 3.4;
export const RANGE = 1.6;                                      // Weiß im Bild = Strahldichte 1.6
export const HAZE = NIGHT ? new THREE.Color(0.045, 0.075, 0.135) : new THREE.Color(0.50, 0.62, 0.80);         // linear, Luftdunst über dem Tal
const LO = -20, HI = 28;                                       // Höhenwinkel des scharfen Bandes

export async function loadSky(renderer, small) {
  const loader = new THREE.TextureLoader();
  const url = (f) => new URL('../../world/' + f, import.meta.url).href;
  const big = !small && renderer.capabilities.maxTextureSize >= 8192;
  const pre = NIGHT ? 'night_' : '';
  const [full, band] = await Promise.all([loader.loadAsync(url(pre + 'sky.webp')), loader.loadAsync(url(pre + (big ? 'panorama.webp' : 'panorama_s.webp')))]);
  for (const t of [full, band]) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  }
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { full: { value: full }, band: { value: band } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.0); }',
    fragmentShader: `uniform sampler2D full, band; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float u = atan(d.x, -d.z) / 6.2831853 + 0.5, e = degrees(asin(clamp(d.y, -1.0, 1.0)));
        vec3 c = texture2D(full, vec2(u, e / 180.0 + 0.5)).rgb;
        float w = smoothstep(${LO}.0, ${LO + 2}.0, e) * (1.0 - smoothstep(${HI - 5}.0, ${HI}.0, e));
        if (w > 0.0) c = mix(c, texture2D(band, vec2(u, (e - (${LO}.0)) / ${HI - LO}.0)).rgb, w);
        gl_FragColor = vec4(c * ${RANGE.toFixed(2)}, 1.0);
      }`,
  }));
  dome.frustumCulled = false; dome.renderOrder = -1000;
  // Umgebungslicht aus demselben Bild, damit Fahrer und Schnee zur Landschaft passen
  const s = new THREE.Scene();
  s.add(dome);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(s, 0, 1, 500).texture;
  pmrem.dispose();
  return { dome, env };
}
