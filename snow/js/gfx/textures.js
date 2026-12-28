// Alle Texturen werden beim Start selbst gemalt (keine Bilddateien nötig).
import * as THREE from '../../vendor/three.min.js';
import { fbm, mulberry, clamp } from './noise.js';

export function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
}
export function texture(c, { color = true, repeat = false, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

// kachelbare Normalmap aus Rauschen
export function noiseNormal(size, cells, strength, oct = 5) {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = fbm((x / size) * cells, (y / size) * cells, oct, cells);
  const c = canvas(size, size, (g) => {
    const img = g.createImageData(size, size), d = img.data;
    const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y - 1) - at(x, y + 1)) * strength;
        const l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
        d[i] = (dx / l * 0.5 + 0.5) * 255; d[i + 1] = (dy / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255;
        d[i + 3] = clamp(at(x, y) * 255, 0, 255);           // Alpha = Höhe
      }
    }
    g.putImageData(img, 0, 0);
  });
  const t = new THREE.DataTexture(c.getContext('2d').getImageData(0, 0, size, size).data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.premultiplyAlpha = false; t.needsUpdate = true;
  return t;
}

// Ein Tannenzweig (Draufsicht): Ansatz unten in der Mitte, Spitze oben, mit Schnee belegt
export function branchTexture(seed, snowAmount) {
  const r = mulberry(seed);
  return canvas(256, 256, (g, W, H) => {
    g.lineCap = 'round';
    const needles = (x0, y0, ang, len, wid) => {
      const n = Math.floor(len / 2.2);
      for (let i = 0; i < n; i++) {
        const t = i / n, x = x0 + Math.cos(ang) * len * t, y = y0 + Math.sin(ang) * len * t;
        const s = wid * (1 - t * 0.65);
        for (const side of [-1, 1]) {
          const a = ang + side * (0.75 + r() * 0.5);
          const L = 26 + r() * 30;
          g.strokeStyle = `hsl(${145 + r() * 22}, ${30 + r() * 20}%, ${L * 0.55}%)`;
          g.lineWidth = 2 + r() * 1.6;
          g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s); g.stroke();
        }
      }
      g.strokeStyle = '#2c1d12'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + Math.cos(ang) * len * 0.9, y0 + Math.sin(ang) * len * 0.9); g.stroke();
    };
    needles(W / 2, H - 6, -Math.PI / 2, H * 0.9, 30);
    for (let i = 0; i < 9; i++) {
      const t = 0.06 + i * 0.095, side = i % 2 ? 1 : -1, y = H - 6 - H * 0.9 * t;
      needles(W / 2, y, -Math.PI / 2 + side * (0.85 + r() * 0.3), (1 - t) * W * 0.46 + 14, 19);
    }
    // Schneepolster
    for (let i = 0; i < 260 * snowAmount; i++) {
      const t = r(), x = W / 2 + (r() - 0.5) * W * 0.62 * (1 - t * 0.8), y = H - 20 - H * 0.86 * t;
      const rad = 3 + r() * 8 * (1 - t * 0.5);
      const gr = g.createRadialGradient(x, y - rad * 0.3, 1, x, y, rad);
      gr.addColorStop(0, 'rgba(250,253,255,0.98)'); gr.addColorStop(0.7, 'rgba(222,234,250,0.9)'); gr.addColorStop(1, 'rgba(210,225,245,0)');
      g.fillStyle = gr;
      g.beginPath(); g.ellipse(x, y, rad * 1.25, rad * 0.75, r() * 0.6 - 0.3, 0, 7); g.fill();
    }
  });
}

const FONT = '"Barlow Condensed", "Arial Black", sans-serif';
export function banner(text, c1, c2, fg = '#fff', sub = '') {
  return texture(canvas(1024, 160, (g, W, H) => {
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, c1); gr.addColorStop(1, c2);
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,.14)';
    for (let x = -100; x < W; x += 130) { g.beginPath(); g.moveTo(x, H); g.lineTo(x + 60, H); g.lineTo(x + 130, 0); g.lineTo(x + 70, 0); g.fill(); }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `italic 900 ${sub ? 96 : 112}px ${FONT}`;
    g.fillText(text, W / 2, sub ? H * 0.42 : H * 0.54);
    if (sub) { g.font = `italic 600 36px ${FONT}`; g.fillText(sub, W / 2, H * 0.82); }
  }));
}

export function boardTexture(base, accent, name) {
  return texture(canvas(128, 768, (g, W, H) => {
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, base); gr.addColorStop(0.5, '#10142c'); gr.addColorStop(1, base);
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = accent;
    for (const [y, k] of [[150, 1], [560, -1]]) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(W, y - 70 * k); g.lineTo(W, y - 30 * k); g.lineTo(0, y + 40 * k); g.fill();
      g.beginPath(); g.moveTo(0, y + 60 * k); g.lineTo(W, y - 10 * k); g.lineTo(W, y + 4 * k); g.lineTo(0, y + 74 * k); g.fill();
    }
    g.save(); g.translate(W / 2, H / 2); g.rotate(-Math.PI / 2);
    g.fillStyle = '#fff'; g.font = `italic 900 70px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(name, 0, 4); g.restore();
  }));
}

export function softDot() {
  return texture(canvas(128, 128, (g) => {
    const r = mulberry(5);
    for (let i = 0; i < 46; i++) {
      const a = r() * 7, d = r() * 30, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, rad = 12 + r() * 26;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(255,255,255,.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
    }
  }));
}

// Zuschauer als Ausschneidefiguren
export function fanTexture(jacket, hat, arms) {
  return texture(canvas(128, 256, (g) => {
    const rr = (x, y, w, h, rad, col) => { g.fillStyle = col; g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, rad) : g.rect(x, y, w, h); g.fill(); };
    rr(42, 172, 19, 76, 8, '#1d2238'); rr(68, 172, 19, 76, 8, '#1d2238');
    rr(38, 236, 26, 18, 7, '#0d0d12'); rr(66, 236, 26, 18, 7, '#0d0d12');
    g.strokeStyle = jacket; g.lineWidth = 18; g.lineCap = 'round';
    g.beginPath(); g.moveTo(40, 104); g.lineTo(arms ? 16 : 24, arms ? 46 : 166); g.moveTo(88, 104); g.lineTo(arms ? 112 : 104, arms ? 46 : 166); g.stroke();
    rr(32, 88, 64, 94, 22, jacket); rr(62, 92, 4, 86, 2, 'rgba(0,0,0,.35)');
    g.fillStyle = '#e9bd96'; g.beginPath(); g.arc(64, 62, 24, 0, 7); g.fill();
    rr(40, 32, 48, 26, 13, hat); g.fillStyle = hat; g.beginPath(); g.arc(64, 30, 8, 0, 7); g.fill();
    rr(45, 58, 38, 10, 5, '#1b2a4a');
  }));
}
