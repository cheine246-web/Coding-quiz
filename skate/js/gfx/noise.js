// Gemeinsame Zufalls- und Rauschfunktionen (deterministisch)
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function mulberry(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(x, y) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Value-Noise 0..1; "period" macht es kachelbar
export function vnoise(x, y, period = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const w = (v) => (period ? ((v % period) + period) % period : v);
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return lerp(lerp(hash(w(xi), w(yi)), hash(w(xi + 1), w(yi)), u), lerp(hash(w(xi), w(yi + 1)), hash(w(xi + 1), w(yi + 1)), u), v);
}

export function fbm(x, y, oct = 4, period = 0) {
  let a = 0.5, s = 0;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x, y, period);
    x *= 2; y *= 2; period *= 2; a *= 0.5;
  }
  return s;
}

// scharfe Grate für Gebirge
export function ridged(x, y, oct = 6) {
  let a = 0.55, s = 0, prev = 1;
  for (let i = 0; i < oct; i++) {
    let n = 1 - Math.abs(vnoise(x, y) * 2 - 1);
    n *= n;
    s += a * n * prev;
    prev = clamp(n * 1.6, 0, 1);
    x = x * 2.07 + 13.1; y = y * 2.07 + 7.7; a *= 0.52;
  }
  return s;
}
