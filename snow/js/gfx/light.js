// Flutlicht der Nachtstrecke: Masten abwechselnd links und rechts, jeder leuchtet eine Fläche aus.
// Dieselbe Formel steckt im Schnee-Shader, damit Fahrer und Schnee gleich hell sind.
import { LEVEL, HALF_WIDTH, FINISH, KICKERS } from '../track.js';

export const NIGHT = LEVEL.night;
export const LAMP = { gap: 46, first: 14, x: HALF_WIDTH + 3.4, h: 10.5 };
export const NEON = [[0.05, 0.75, 1.0], [1.0, 0.10, 0.55], [0.45, 1.0, 0.10], [1.0, 0.42, 0.04]];
export const neon = (i) => NEON[i % NEON.length];
export const kickerNeon = (k) => neon(KICKERS.indexOf(k));
export const lamps = [];
if (NIGHT) for (let i = 0; LAMP.first + i * LAMP.gap < FINISH + 120; i++) lamps.push({ s: LAMP.first + i * LAMP.gap, side: i % 2 ? 1 : -1 });

// Helligkeit 0..1 an einer Stelle der Piste
export function flood(x, s) {
  if (!NIGHT) return 1;
  let sum = 0;
  const i0 = Math.round((s - LAMP.first) / LAMP.gap);
  for (let i = i0 - 1; i <= i0 + 1; i++) {
    const side = Math.abs(i) % 2 ? 1 : -1, dx = (x - side * 3) / 15, ds = (s - LAMP.first - i * LAMP.gap) / 17;
    sum += Math.exp(-dx * dx - ds * ds);
  }
  return Math.min(1, 0.10 + sum * 0.95);
}
export const FLOOD_GLSL = NIGHT ? `
  float flood(vec2 xs){
    float i0 = floor((xs.y - ${LAMP.first.toFixed(1)}) / ${LAMP.gap.toFixed(1)} + 0.5), sum = 0.0;
    for (int k = -1; k <= 1; k++) {
      float i = i0 + float(k), side = mod(abs(i), 2.0) > 0.5 ? 1.0 : -1.0;
      float dx = (xs.x - side * 3.0) / 15.0, ds = (xs.y - ${LAMP.first.toFixed(1)} - i * ${LAMP.gap.toFixed(1)}) / 17.0;
      sum += exp(-dx * dx - ds * ds);
    }
    return min(1.0, 0.10 + sum * 0.95);
  }` : 'float flood(vec2 xs){ return 1.0; }';
