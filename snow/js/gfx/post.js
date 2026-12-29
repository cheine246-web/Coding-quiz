// Kino-Nachbearbeitung: Glühen, Tonemapping, Farbstimmung, Tempo-Unschärfe, Vignette
import * as THREE from '../../vendor/three.min.js';
import { NIGHT } from './light.js';
import { EffectComposer, RenderPass, UnrealBloomPass, ShaderPass } from '../../vendor/three.min.js';

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, speed: { value: 0 }, flash: { value: 0 }, aspect: { value: 2 }, time: { value: 0 },
    focus: { value: 0 }, lines: { value: 0 }, rider: { value: new THREE.Vector3(0.5, 0.4, 0.2) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float speed, flash, aspect, time, focus, lines; uniform vec3 rider; varying vec2 vUv;
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - vec2(0.5, 0.52);
      float edge = smoothstep(0.06, 0.55, dot(c, c) * 1.6);
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      // Der Fahrer bleibt scharf: Ellipse um seine Position im Bild (rider = Mitte, halbe Höhe)
      float soft = smoothstep(0.95, 2.1, length((vUv - rider.xy) * vec2(aspect * 1.2, 1.0)) / rider.z);
      float grain = hash(vUv * vec2(aspect, 1.0) * 917.0 + time);
      float blur = speed * edge * soft * 0.075;
      if (blur > 0.002) {                          // Tempo-Unschärfe: strahlenförmig zum Rand
        for (int i = 0; i < 7; i++) col += texture2D(tDiffuse, vUv - c * blur * (float(i) + grain) / 7.0).rgb;
        col /= 8.0;
      }
      float r = focus * soft * 0.011;
      if (r > 0.0006) {                            // Tiefenunschärfe wie beim Teleobjektiv
        float a = grain * 6.2831853;
        vec3 sum = col; 
        for (int i = 1; i < 15; i++) { a += 2.39996; sum += min(texture2D(tDiffuse, vUv + vec2(cos(a) / aspect, sin(a)) * r * sqrt(float(i) / 14.0)).rgb, vec3(6.0)); }
        col = sum / 15.0;
      }
      if (lines > 0.01) {                          // Tempolinien beim Schub
        float an = atan(c.y, c.x * aspect) * 26.0, id = floor(an), n = hash(vec2(id, floor(time * 16.0)));
        float len = length(c * vec2(aspect * 0.62, 1.0)), w = abs(fract(an) - 0.5);
        col += vec3(0.75, 0.9, 1.0) * lines * step(0.78, n) * smoothstep(0.30 + n * 0.12, 0.75, len) * (1.0 - smoothstep(0.04, 0.04 + len * 0.2, w)) * 0.30;
      }
      col = aces(col * 0.98);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, 1.16);
      col += vec3(-0.004, 0.0, 0.010) * (1.0 - smoothstep(0.0, 0.5, l));
      col += vec3(0.010, 0.004, -0.006) * smoothstep(0.55, 1.0, l);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.42);
      col *= 1.0 - edge * 0.22;
      col += flash;
      col = pow(max(col, 0.0), vec3(1.0 / 2.2));
      col += (hash(vUv * vec2(aspect, 1.0) + time) - 0.5) / 160.0;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

const SafeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (isnan(c.r) || isnan(c.g) || isnan(c.b) || isinf(c.r) || isinf(c.g) || isinf(c.b)) c = vec3(0.6, 0.7, 0.85);
      gl_FragColor = vec4(clamp(c, 0.0, 24.0), 1.0);
    }`,
};

export function createPost(renderer, scene, camera) {
  let composer = null, bloom = null, grade = null, key = '';
  function build(w, h, dpr, q) {
    const k = [w, h, dpr, q.msaa, q.bloom].join();
    if (k === key) return;
    key = k;
    if (composer) { composer.dispose(); composer.renderTarget1.dispose(); composer.renderTarget2.dispose(); }
    const rt = new THREE.WebGLRenderTarget(Math.round(w * dpr), Math.round(h * dpr), { type: THREE.HalfFloatType, samples: q.msaa });
    composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    composer.addPass(new RenderPass(scene, camera));
    bloom = null;
    if (q.bloom) {
      composer.addPass(new ShaderPass(SafeShader));
      bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), NIGHT ? 0.2 : 0.12, NIGHT ? 0.6 : 0.4, NIGHT ? 1.1 : 2.4);
      composer.addPass(bloom);
    }
    grade = new ShaderPass(GradeShader);
    grade.uniforms.aspect.value = w / h;
    composer.addPass(grade);
  }
  return {
    build, bloom: () => bloom, grade: () => grade,
    render(speed, flash, time, { focus = 0, lines = 0, rider = null } = {}) {
      grade.uniforms.speed.value = speed;
      grade.uniforms.focus.value = focus;
      grade.uniforms.lines.value = lines;
      if (rider) grade.uniforms.rider.value.copy(rider);
      grade.uniforms.flash.value = flash;
      grade.uniforms.time.value = time % 10;
      composer.render();
    },
  };
}
