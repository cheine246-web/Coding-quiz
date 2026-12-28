// Kino-Nachbearbeitung: Glühen, Tonemapping, Farbstimmung, Tempo-Unschärfe, Vignette
import * as THREE from '../../vendor/three.min.js';
import { EffectComposer, RenderPass, UnrealBloomPass, ShaderPass } from '../../vendor/three.min.js';

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, speed: { value: 0 }, flash: { value: 0 }, aspect: { value: 2 }, time: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float speed, flash, aspect, time; varying vec2 vUv;
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
    void main(){
      vec2 c = vUv - vec2(0.5, 0.52);
      float edge = smoothstep(0.06, 0.55, dot(c, c) * 1.6);
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      float blur = speed * edge * 0.085;
      if (blur > 0.002) {
        for (int i = 1; i < 6; i++) col += texture2D(tDiffuse, vUv - c * blur * float(i) / 5.0).rgb;
        col /= 6.0;
      }
      // Farbsäume ganz außen wie bei einem Objektiv
      vec2 ca = c * edge * (0.0022 + speed * 0.003);
      col.r = mix(col.r, texture2D(tDiffuse, vUv - ca).r, 0.7);
      col.b = mix(col.b, texture2D(tDiffuse, vUv + ca).b, 0.7);
      col = aces(col * 0.8);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, 1.14);
      col += vec3(-0.012, 0.0, 0.028) * (1.0 - smoothstep(0.0, 0.55, l));
      col += vec3(0.022, 0.008, -0.016) * smoothstep(0.55, 1.0, l);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);
      col *= 1.0 - edge * 0.34;
      col += flash;
      col = pow(max(col, 0.0), vec3(1.0 / 2.2));
      col += (fract(sin(dot(vUv * vec2(aspect, 1.0) + time, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 160.0;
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
      bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.3, 0.5, 1.3);
      composer.addPass(bloom);
    }
    grade = new ShaderPass(GradeShader);
    grade.uniforms.aspect.value = w / h;
    composer.addPass(grade);
  }
  return {
    build,
    render(speed, flash, time) {
      grade.uniforms.speed.value = speed;
      grade.uniforms.flash.value = flash;
      grade.uniforms.time.value = time % 10;
      composer.render();
    },
  };
}
