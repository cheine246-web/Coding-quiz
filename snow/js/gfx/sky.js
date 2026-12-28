// Himmel, Wolken und Gebirgs-Panorama: einmal in eine Cubemap "gebacken",
// danach kostenlos als Hintergrund und Umgebungslicht.
import * as THREE from '../../vendor/three.min.js';
import { ridged, fbm, mulberry, clamp, smooth } from './noise.js';

export const SUN_DIR = new THREE.Vector3(0.66, 0.46, -0.6).normalize();
export const HORIZON = new THREE.Color(0.55, 0.68, 0.86);   // linear

const NOISE_GLSL = `
float h31(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float n3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x), mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x), mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y), f.z); }
float fbm3(vec3 p){ float a=0.5, s=0.0; for(int i=0;i<6;i++){ s+=a*n3(p); p=p*2.03+vec3(3.1,1.7,5.3); a*=0.5; } return s; }
`;

function skySphere() {
  return new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: { sunDir: { value: SUN_DIR }, horizon: { value: HORIZON } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 sunDir, horizon; varying vec3 vDir; ${NOISE_GLSL}
      void main(){
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(horizon, vec3(0.13,0.31,0.72), smoothstep(0.0, 0.28, h));
        col = mix(col, vec3(0.025,0.085,0.34), smoothstep(0.22, 0.95, h));
        float sd = max(dot(d, sunDir), 0.0);
        col += vec3(1.0,0.62,0.28) * pow(sd, 6.0) * 0.2 * (1.0 - h*0.6);
        col += vec3(1.0,0.82,0.55) * pow(sd, 120.0) * 0.45;
        col += vec3(8.0,6.0,4.0) * smoothstep(0.99955, 0.99985, sd);
        // Wolken auf einer gedachten Ebene über dem Berg
        if (d.y > 0.015) {
          vec3 p = vec3(d.x / (d.y + 0.16), 0.0, d.z / (d.y + 0.16));
          float big = fbm3(p * 1.15 + 11.0);
          float wisp = fbm3(p * vec3(1.2, 1.0, 4.2) + 27.0);
          float c = smoothstep(0.50, 0.80, big) * 0.95 + smoothstep(0.52, 0.86, wisp) * 0.45;
          float lit = clamp((big - fbm3(p * 1.15 + 11.0 + sunDir * 0.16)) * 3.2 + 0.55, 0.0, 1.0);
          vec3 cc = mix(vec3(0.42,0.52,0.74), vec3(1.0,0.91,0.84), lit) + vec3(1.0,0.6,0.25) * pow(sd, 8.0) * 0.4;
          col = mix(col, cc, clamp(c, 0.0, 1.0) * smoothstep(0.015, 0.16, d.y) * 0.92);
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  }));
}

function mountainMaterial() {
  return new THREE.ShaderMaterial({
    toneMapped: false, side: THREE.DoubleSide,
    uniforms: { sunDir: { value: SUN_DIR }, horizon: { value: HORIZON } },
    vertexShader: `varying vec3 vP, vN; void main(){ vP = position; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 sunDir, horizon; varying vec3 vP, vN; ${NOISE_GLSL}
      void main(){
        vec3 n = normalize(vN); if (n.y < 0.0) n = -n;
        float det = fbm3(vP * 0.035);
        float strata = fbm3(vec3(vP.x*0.012, vP.y*0.09, vP.z*0.012));
        // feine Rippen für die Beleuchtung
        vec3 bump = vec3(fbm3(vP*0.022+9.0)-0.5, 0.0, fbm3(vP*0.022+31.0)-0.5) * 1.5;
        vec3 nn = normalize(n + bump);
        vec3 rock = mix(vec3(0.045,0.05,0.072), vec3(0.17,0.145,0.135), strata) * (0.6 + det*0.8);
        float snow = smoothstep(0.50, 0.66, nn.y + (det-0.5)*0.7 + smoothstep(-60.0, 190.0, vP.y)*0.16);
        float forest = (1.0 - smoothstep(-170.0, -95.0, vP.y + (det-0.5)*140.0)) * smoothstep(0.45, 0.75, n.y);
        vec3 alb = mix(rock, vec3(0.83,0.87,0.95), snow);
        alb = mix(alb, mix(vec3(0.012,0.04,0.038), vec3(0.14,0.2,0.25), smoothstep(0.5,0.75,fbm3(vP*0.09))), forest);
        float sun = max(dot(nn, sunDir), 0.0);
        vec3 col = alb * (vec3(1.55,1.18,0.86) * sun + vec3(0.17,0.27,0.52) * (0.55 + 0.45*nn.y));
        // Luftperspektive
        float dist = length(vP.xz);
        float fog = clamp(1.0 - exp(-max(dist - 250.0, 0.0) * 0.00062), 0.0, 0.93);
        fog = max(fog, (1.0 - smoothstep(-270.0, -120.0, vP.y)) * 0.75);
        col = mix(col, horizon, fog);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

function mountains() {
  const NA = 900, NR = 150, R0 = 90, R1 = 1900;
  const pos = new Float32Array((NA + 1) * (NR + 1) * 3), idx = [];
  for (let j = 0; j <= NR; j++) {
    const t = j / NR, r = R0 + (R1 - R0) * Math.pow(t, 1.25);
    for (let i = 0; i <= NA; i++) {
      const a = (i / NA) * Math.PI * 2, x = Math.sin(a) * r, z = Math.cos(a) * r;
      const range = smooth(330, 820, r) * (1 - 0.55 * smooth(1300, 1900, r));
      const massif = 0.55 + 0.9 * fbm(x * 0.0017 + 5, z * 0.0017 + 9, 3);
      const peaks = Math.pow(clamp(ridged(x * 0.0031 + 40, z * 0.0031 + 17, 7), 0, 1.3), 1.35);
      const foot = fbm(x * 0.009, z * 0.009, 4) * 60 * smooth(140, 420, r);
      const y = -250 + foot + range * massif * peaks * 500;
      pos.set([x, y, z], (j * (NA + 1) + i) * 3);
      if (i < NA && j < NR) {
        const p = j * (NA + 1) + i, q = p + NA + 1;
        idx.push(p, q, p + 1, p + 1, q, q + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, mountainMaterial());
}

function distantForest() {
  const rnd = mulberry(99), N = 9000;
  const geo = new THREE.ConeGeometry(2.6, 11, 6); geo.translate(0, 5.5, 0);
  const im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ toneMapped: false }), N);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), p = new THREE.Vector3(), s = new THREE.Vector3();
  let n = 0;
  while (n < N) {
    const a = rnd() * Math.PI * 2, r = 110 + Math.pow(rnd(), 1.4) * 420, x = Math.sin(a) * r, z = Math.cos(a) * r;
    if (fbm(x * 0.012 + 3, z * 0.012 + 3, 3) < 0.47) continue;
    const y = -250 + fbm(x * 0.009, z * 0.009, 4) * 60 * smooth(140, 420, r);
    const k = 0.6 + rnd() * 0.8;
    m.compose(p.set(x, y, z), q, s.set(k, k, k));
    im.setMatrixAt(n, m);
    c.setRGB(0.014, 0.045, 0.05).lerp(HORIZON, clamp(0.55 + r / 1100, 0, 0.88));
    im.setColorAt(n, c);
    n++;
  }
  return im;
}

export function bakeSky(renderer, size) {
  const scene = new THREE.Scene();
  const sky = skySphere(), peaks = mountains(), forest = distantForest();
  scene.add(sky, peaks, forest);
  const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const cam = new THREE.CubeCamera(1, 5000, rt);
  cam.update(renderer, scene);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromCubemap(rt.texture).texture;
  pmrem.dispose();
  scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  // Eigene Himmelskugel statt scene.background: die läge genau auf der hinteren
  // Sichtgrenze, wo Rundungsfehler ganze Bildteile verschlucken können.
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { map: { value: rt.texture } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.0); }',
    fragmentShader: 'uniform samplerCube map; varying vec3 vDir; void main(){ gl_FragColor = vec4(textureCube(map, normalize(vDir)).rgb, 1.0); }',
  }));
  dome.frustumCulled = false; dome.renderOrder = -1000;
  return { dome, env };
}
