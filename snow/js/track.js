// =====================================================================
// Die Strecken. Jede Map ist fest, damit Ergebnisse vergleichbar sind.
// Einheiten: Meter. s = Strecke bergab, x = quer (rechts positiv), y = Höhe.
// Gewählt wird die Map beim Laden (?map=… oder zuletzt gespielte).
// =====================================================================
// Kicker: s = Absprungkante, h = Höhe der Kante, len = Anfahrt, table = Plateau, land = Landehang
// Rails: von s0 bis s1, Oberkante `up` Meter über dem Schnee, `arc` = zusätzlicher Bogen in der Mitte
// Wellen: Bodenwellen von s0 bis s1, Höhe h, Abstand len
export const LEVELS = {
  park: {
    id: 'park', name: 'GIPFEL PARK', sub: 'Tag · 8 Kicker', night: false, slope: 0.24, finish: 1100, medals: [15000, 30000, 50000],
    kickers: [
      { s: 90,  x: 0,  w: 12, h: 2.0, len: 10, table: 7,  land: 16 },
      { s: 190, x: -5, w: 8,  h: 2.5, len: 12, table: 8,  land: 18 },
      { s: 330, x: 4,  w: 9,  h: 3.0, len: 13, table: 9,  land: 20 },
      { s: 485, x: 0,  w: 10, h: 3.4, len: 14, table: 11, land: 22 },
      { s: 610, x: -7, w: 7,  h: 2.4, len: 11, table: 8,  land: 16 },
      { s: 610, x: 6,  w: 7,  h: 4.0, len: 15, table: 12, land: 24 },
      { s: 790, x: 3,  w: 10, h: 3.8, len: 16, table: 13, land: 25 },
      { s: 960, x: 0,  w: 14, h: 4.8, len: 20, table: 16, land: 32 },
    ],
    rails: [
      { x: 5,  s0: 252, s1: 278, up: 0.7 },
      { x: -4, s0: 408, s1: 442, up: 0.7 },
      { x: 0,  s0: 690, s1: 730, up: 0.8 },
      { x: -5, s0: 870, s1: 900, up: 0.7 },
    ],
    waves: [],
  },
  night: {
    id: 'night', name: 'NORDLICHT', sub: 'Nacht · Mega-Kicker', night: true, slope: 0.25, finish: 1270, medals: [20000, 42000, 70000],
    kickers: [
      { s: 95,   x: 0,  w: 13, h: 2.4, len: 12, table: 8,  land: 18 },
      { s: 270,  x: -6, w: 8,  h: 3.2, len: 13, table: 10, land: 21 },
      { s: 270,  x: 6,  w: 8,  h: 3.9, len: 15, table: 12, land: 24 },
      { s: 440,  x: 0,  w: 11, h: 4.0, len: 16, table: 13, land: 26 },
      { s: 535,  x: 5,  w: 10, h: 3.0, len: 13, table: 9,  land: 20 },
      { s: 815,  x: 0,  w: 12, h: 4.6, len: 19, table: 16, land: 31 },
      { s: 1000, x: -6, w: 8,  h: 3.4, len: 14, table: 11, land: 22 },
      { s: 1000, x: 6,  w: 8,  h: 4.2, len: 16, table: 13, land: 26 },
      { s: 1140, x: 0,  w: 16, h: 6.6, len: 27, table: 24, land: 46 },
    ],
    rails: [
      { x: 0,  s0: 340, s1: 380, up: 0.6, arc: 1.3 },
      { x: -5, s0: 605, s1: 645, up: 0.7 },
      { x: 5,  s0: 605, s1: 640, up: 0.7, arc: 0.9 },
      { x: 3,  s0: 890, s1: 935, up: 0.6, arc: 1.5 },
    ],
    waves: [{ s0: 144, s1: 208, h: 0.8, len: 16 }, { s0: 690, s1: 754, h: 1.0, len: 16 }],
  },
};

function pick() {
  const ask = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('map') : globalThis.GK_MAP;
  if (ask && Object.hasOwn(LEVELS, ask)) return ask;
  try { const last = localStorage.getItem('gipfelking.map'); if (last && Object.hasOwn(LEVELS, last)) return last; } catch (e) { /* ohne Speicher */ }
  return 'park';
}
export const LEVEL = LEVELS[pick()];
export const SLOPE = LEVEL.slope;       // Gefälle (Höhenmeter pro Meter)
export const HALF_WIDTH = 15;           // befahrbare Halbbreite
export const FINISH = LEVEL.finish;
export const END = FINISH + 160;        // Auslauf
export const START = -30;
export const KICKERS = LEVEL.kickers;
export const RAILS = LEVEL.rails;
export const WAVES = LEVEL.waves;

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
  for (const w of WAVES) {
    if (s <= w.s0 || s >= w.s1) continue;
    const side = clamp01((HALF_WIDTH - 2 - Math.abs(x)) / 3);
    f = Math.max(f, side * w.h * (0.5 - 0.5 * Math.cos((s - w.s0) / w.len * Math.PI * 2)));
  }
  const out = Math.abs(x) - HALF_WIDTH;
  const bank = out > 0 ? Math.min(6, out * out * 0.14) : 0;
  return baseHeight(s) + f + bank;
}

export function railHeight(r, s) {
  const u = clamp01((s - r.s0) / (r.s1 - r.s0));
  return groundHeight(r.x, s) + r.up + (r.arc || 0) * Math.sin(Math.PI * u);
}
