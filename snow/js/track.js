// =====================================================================
// Die Map "Gipfel Park" – fest, damit Ergebnisse vergleichbar sind.
// Einheiten: Meter. s = Strecke bergab, x = quer (rechts positiv), y = Höhe.
// =====================================================================
export const SLOPE = 0.24;          // Gefälle (Höhenmeter pro Meter)
export const HALF_WIDTH = 15;       // befahrbare Halbbreite
export const FINISH = 1100;
export const END = FINISH + 160;    // Auslauf
export const START = -30;

// s = Absprungkante, h = Höhe der Kante, len = Anfahrt, table = Plateau, land = Landehang
export const KICKERS = [
  { s: 90,  x: 0,  w: 12, h: 2.0, len: 10, table: 7,  land: 16 },
  { s: 190, x: -5, w: 8,  h: 2.5, len: 12, table: 8,  land: 18 },
  { s: 330, x: 4,  w: 9,  h: 3.0, len: 13, table: 9,  land: 20 },
  { s: 485, x: 0,  w: 10, h: 3.4, len: 14, table: 11, land: 22 },
  { s: 610, x: -7, w: 7,  h: 2.4, len: 11, table: 8,  land: 16 },
  { s: 610, x: 6,  w: 7,  h: 4.0, len: 15, table: 12, land: 24 },
  { s: 790, x: 3,  w: 10, h: 3.8, len: 16, table: 13, land: 25 },
  { s: 960, x: 0,  w: 14, h: 4.8, len: 20, table: 16, land: 32 },
];

// Rails / Boxen: von s0 bis s1, Oberkante `up` Meter über dem Schnee
export const RAILS = [
  { x: 5,  s0: 252, s1: 278, up: 0.7 },
  { x: -4, s0: 408, s1: 442, up: 0.7 },
  { x: 0,  s0: 690, s1: 730, up: 0.8 },
  { x: -5, s0: 870, s1: 900, up: 0.7 },
];

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function kickerProfile(k, s) {
  const d = s - k.s;
  if (d < -k.len) return 0;
  if (d <= 0) { const t = 1 + d / k.len; return k.h * t * t; }
  const top = k.h * 0.45;              // Stufe hinter der Kante
  if (d <= k.table) return top;
  const u = (d - k.table) / k.land;
  return u >= 1 ? 0 : top * (0.5 + 0.5 * Math.cos(Math.PI * u));
}

export function baseHeight(s) {
  return -SLOPE * s + 0.25 * Math.sin(s * 0.045);
}

export function groundHeight(x, s) {
  let f = 0;
  for (const k of KICKERS) {
    if (s < k.s - k.len || s > k.s + k.table + k.land) continue;
    const side = clamp01(1 - (Math.abs(x - k.x) - k.w / 2) / 1.2);
    if (side > 0) f = Math.max(f, side * kickerProfile(k, s));
  }
  const out = Math.abs(x) - HALF_WIDTH;
  const bank = out > 0 ? Math.min(6, out * out * 0.14) : 0;
  return baseHeight(s) + f + bank;
}

export function railHeight(r, s) {
  return groundHeight(r.x, s) + r.up;
}
