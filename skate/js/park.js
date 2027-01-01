// =====================================================================
// Skatepark „Hafen-Plaza“: Flächen, Kollision und Grind-Kanten aus einer Quelle.
// Ohne Grafik-Bibliothek, läuft auch in Node (Tests, tools/bake_light.py).
// x = Osten, z = Süden, y = hoch, alles in Metern.
// =====================================================================
const { sin, cos, PI, hypot, abs, min, max, floor, ceil } = Math;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export const BOUNDS = { x0: -34.4, x1: 34.6, z0: -22.9, z1: 22.9 };
export const patches = [];
export const rails = [];          // { pts:[[x,y,z]…], kind:'rail'|'ledge'|'coping', closed, len:[…], total }
export const spots = { crowd: [], flags: [], trees: [], start: [-10.5, 0, 3.5] };

// Ein Flächenstück: fn(u, v) -> Punkt, u und v laufen von 0 bis 1. side = Seite, auf die die Normale zeigt
function patch(fn, nu, nv, o = {}) {
  const pos = [], nor = [], uv = [], uvn = [], idx = [], e = 1e-3;
  const su = o.size ? o.size[0] : 0, sv = o.size ? o.size[1] : 0;
  let lu = su, lv = sv;
  if (!o.size) {
    for (let i = 0; i < 8; i++) { lu += hypot(...sub(fn((i + 1) / 8, 0.5), fn(i / 8, 0.5))); lv += hypot(...sub(fn(0.5, (i + 1) / 8), fn(0.5, i / 8))); }
  }
  const f = o.flip ? -1 : 1;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv;
    pos.push(...fn(u, v));
    const du = sub(fn(min(1, u + e), v), fn(max(0, u - e), v)), dv = sub(fn(u, min(1, v + e)), fn(u, max(0, v - e)));
    const n = norm(cross(dv, du)); nor.push(n[0] * f, n[1] * f, n[2] * f);
    uvn.push(u, v);
    uv.push(o.uv ? o.uv(u, v)[0] : u * lu, o.uv ? o.uv(u, v)[1] : v * lv);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    idx.push(...(o.flip ? [a, b, c, b, d, c] : [a, c, b, b, c, d]));
  }
  const p = { pos, nor, uv, uvn, idx, mat: o.mat || 'ramp', solid: o.solid !== false, col: o.col || [1, 1, 1], lu, lv, d: o.d || 1, wall: !!o.wall, nolm: !!o.nolm };
  // Begehbare Flächen zeigen immer nach oben
  if (!o.wall && o.solid !== false) { let m = 0; for (let i = 1; i < nor.length; i += 3) m += nor[i]; if (m < 0) turn(p); }
  patches.push(p);
  return p;
}
const turn = (p) => { for (let i = 0; i < p.nor.length; i++) p.nor[i] *= -1; for (let i = 0; i < p.idx.length; i += 3) [p.idx[i], p.idx[i + 1]] = [p.idx[i + 1], p.idx[i]]; };
// Viereck a-b-c-d (gegen den Uhrzeigersinn von der sichtbaren Seite aus)
const quad = (a, b, c, d, o = {}) => patch((u, v) => lerp3(lerp3(a, b, u), lerp3(d, c, u), v), o.nu || 1, o.nv || 1, Object.assign({ flip: true }, o));
function box(x0, x1, y0, y1, z0, z1, o = {}) {
  const f = o.faces || 'tnsew', w = Object.assign({}, o, { wall: true, mat: o.side || o.mat }), t = Object.assign({}, o, { mat: o.mat });
  if (f.includes('t')) quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], t);
  if (f.includes('b')) quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], t);
  if (f.includes('s')) quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], w);
  if (f.includes('n')) quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], w);
  if (f.includes('e')) quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], w);
  if (f.includes('w')) quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], w);
}
// Rohr entlang eines Linienzugs
function tube(pts, r, o = {}) {
  const n = pts.length - 1, L = [0];
  for (let i = 0; i < n; i++) L.push(L[i] + hypot(...sub(pts[i + 1], pts[i])));
  const at = (u) => { const i = min(n - 1, floor(u * n + 1e-9)); return lerp3(pts[i], pts[i + 1], u * n - i); };
  const dir = (u) => { const i = min(n - 1, floor(u * n + 1e-9)); const a = norm(sub(pts[i + 1], pts[i])), j = max(0, min(n - 1, Math.round(u * n) - 1)), b = norm(sub(pts[j + 1], pts[j])); return norm([a[0] + b[0], a[1] + b[1], a[2] + b[2]]); };
  patch((u, v) => {
    const c = at(u), d = dir(u), ref = abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], s = norm(cross(d, ref)), t = cross(s, d), a = v * 2 * PI;
    return [c[0] + (s[0] * cos(a) + t[0] * sin(a)) * r, c[1] + (s[1] * cos(a) + t[1] * sin(a)) * r, c[2] + (s[2] * cos(a) + t[2] * sin(a)) * r];
  }, n, o.seg || 8, Object.assign({ mat: 'metal', solid: false, size: [L[n], 2 * PI * r], d: 0.9, flip: true }, o));
}
function rail(pts, kind, closed = false) {
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + hypot(...sub(pts[i], pts[i - 1])));
  const r = { pts, kind, closed, len, total: len[len.length - 1], id: rails.length };
  rails.push(r);
  return r;
}

// Quarterpipe: Kante (Coping) läuft von a nach b [x, z]; `up` = Richtung, in die man hochfährt
function quarter(a, b, up, h, r, o = {}) {
  const y0 = o.y0 || 0, th = Math.acos(1 - h / r), run = r * sin(th), L = hypot(b[0] - a[0], b[1] - a[1]), deck = o.deck ?? 2.4, seg = o.seg || 14;
  const pt = (u, t) => { const ang = t * th, k = run - r * sin(ang); return [a[0] + (b[0] - a[0]) * u - up[0] * k, y0 + r * (1 - cos(ang)), a[1] + (b[1] - a[1]) * u - up[1] * k]; };
  const flip = ((b[0] - a[0]) * up[1] - (b[1] - a[1]) * up[0]) < 0;
  patch((u, v) => pt(u, v), max(1, ceil(L / 6)), seg, { mat: o.mat || 'ramp', size: [L, r * th], flip, col: o.col });
  const back = (u, k, y) => [a[0] + (b[0] - a[0]) * u + up[0] * k, y, a[1] + (b[1] - a[1]) * u + up[1] * k];
  if (deck) {
    patch((u, v) => back(u, v * deck, y0 + h), max(1, ceil(L / 8)), 1, { mat: 'deck', size: [L, deck], flip });
    if (o.back !== false) patch((u, v) => back(u, deck, y0 + h - v * (h + y0)), 1, 1, { mat: 'wall', size: [L, h + y0], flip, wall: true });
  }
  // Seitenwangen
  for (const [u, on] of [[0, o.capA !== false], [1, o.capB !== false]]) if (on) {
    patch((s, v) => { const p = pt(u, s); return [p[0], y0 + (p[1] - y0) * v, p[2]]; }, seg, 1, { mat: 'wall', size: [run, h], flip: (u === 0) !== flip, wall: true });
    if (deck) patch((s, v) => { const p = back(u, s * deck, 0); return [p[0], y0 * 0 + (y0 + h) * v, p[2]]; }, 1, 1, { mat: 'wall', size: [deck, h], flip: (u === 0) !== flip, wall: true });
  }
  const c = [back(0, 0.012, y0 + h + 0.012), back(1, 0.012, y0 + h + 0.012)];
  tube(c, 0.032); rail([back(0, 0, y0 + h + 0.04), back(1, 0, y0 + h + 0.04)], 'coping');
}
// Schräge von Kante a-b (unten) nach c-d (oben)
const bank = (a, b, c, d, o = {}) => quad(a, b, c, d, Object.assign({ mat: 'ramp' }, o));
// Handlauf mit Pfosten
function handrail(pts, o = {}) {
  const r = o.r || 0.028;
  tube(pts, r, { mat: o.mat || 'metal', col: o.col, seg: 10 });
  for (const p of o.posts || []) tube([[p[0], p[1], p[2]], [p[0], p[3], p[2]]], 0.022, { mat: o.mat || 'metal', col: o.col, seg: 8 });
  rail(pts.map((p) => [p[0], p[1] + r, p[2]]), 'rail');
}
// Ledge: Kasten mit Stahlkante, beide Längskanten grindbar
function ledge(x0, x1, y0, y1, z0, z1, o = {}) {
  box(x0, x1, y0, y1, z0, z1, Object.assign({ mat: 'ledge' }, o));
  const along = o.along || (x1 - x0 > z1 - z0 ? 'x' : 'z'), e = 0.012;
  const lines = along === 'x' ? [[[x0, y1, z0], [x1, y1, z0]], [[x0, y1, z1], [x1, y1, z1]]] : [[[x0, y1, z0], [x0, y1, z1]], [[x1, y1, z0], [x1, y1, z1]]];
  for (const l of lines) { tube(l.map((p) => [p[0], p[1] - e * 0.3, p[2]]), e, { seg: 6 }); rail(l.map((p) => [p[0], p[1] + 0.01, p[2]]), 'ledge'); }
}

// ---------------------------------------------------------------------
// Aufbau
// ---------------------------------------------------------------------
const ORANGE = [1, 0.36, 0.10], TEAL = [0.08, 0.62, 0.62], PINK = [0.95, 0.20, 0.42], YEL = [1, 0.74, 0.12];

// Boden der Plaza, mit Aussparungen für das Bowl-Deck und das Podest im Osten
const G = (x0, x1, z0, z1) => patch((u, v) => [x0 + (x1 - x0) * u, 0, z0 + (z1 - z0) * v], ceil((x1 - x0) / 8), ceil((z1 - z0) / 8), { mat: 'ground', size: [x1 - x0, z1 - z0], uv: (u, v) => [x0 + (x1 - x0) * u, z0 + (z1 - z0) * v] });
G(-16, 22, -20, 20); G(-32, -16, 6, 20); G(22, 32, -20, -12); G(22, 32, 12, 20);

// Norden: lange Quarterpipe mit erhöhtem Mittelteil
quarter([-10, -20], [6, -20], [0, -1], 2.8, 2.95, { capA: true, capB: false });
quarter([6, -20], [14, -20], [0, -1], 3.7, 3.85);
quarter([14, -20], [32, -20], [0, -1], 2.8, 2.95, { capA: false });
// Süden
quarter([20, 20], [-6, 20], [0, 1], 2.6, 2.75);
// Südwesten
quarter([-32, 20], [-32, 6], [-1, 0], 2.2, 2.4, { capB: false });
box(-34.4, -6, 0, 1.1, 20, 20.5, { mat: 'deck', side: 'mural', faces: 'tns' });
box(20, 32, 0, 1.1, 20, 20.5, { mat: 'deck', side: 'mural', faces: 'tns' });
box(-16, -10, 0, 1.1, -20.5, -20, { mat: 'deck', side: 'mural', faces: 'tns' });

// Westen: Podest mit Bowl (Rand auf 2,4 m, Boden auf 0)
const BH = 2.4, BR = 2.55, BC = [-24.4, -7.2], BA = [6.1, 9.6], BK = 4.6, bt = Math.acos(1 - BH / BR), brun = BR * sin(bt);
// Umriss eines abgerundeten Rechtecks, um d nach innen versetzt; u = Anteil am Umfang des Randes
function outline(u, d) {
  const a = BA[0] - BK, b = BA[1] - BK, arc = PI / 2 * BK, per = 4 * (a + b) + 4 * arc, R = BK - d;
  let s = ((u % 1) + 1) % 1 * per;
  const parts = [[2 * b, 0], [arc, 0], [2 * a, 1], [arc, 1], [2 * b, 2], [arc, 2], [2 * a, 3], [arc, 3]];
  for (let i = 0; i < 8; i++) {
    const [len, q] = parts[i];
    if (s > len && i < 7) { s -= len; continue; }
    const n = [[1, 0], [0, 1], [-1, 0], [0, -1]][q], t = [-n[1], n[0]];      // Außennormale, Laufrichtung
    const hn = q % 2 ? b : a, ht = q % 2 ? a : b;
    if (i % 2 === 0) { const k = s - ht; return [BC[0] + n[0] * (hn + R) + t[0] * k, BC[1] + n[1] * (hn + R) + t[1] * k]; }
    const g = s / BK, cx = n[0] * hn + t[0] * ht, cz = n[1] * hn + t[1] * ht;
    return [BC[0] + cx + R * (n[0] * cos(g) + t[0] * sin(g)), BC[1] + cz + R * (n[1] * cos(g) + t[1] * sin(g))];
  }
  return BC;
}
const bper = 4 * (BA[0] - BK + BA[1] - BK) + 2 * PI * BK;
patch((u, v) => { const g = v * bt, p = outline(u, brun - BR * sin(g)); return [p[0], BR * (1 - cos(g)), p[1]]; }, 96, 14, { mat: 'bowl', size: [bper, BR * bt], flip: false });
patch((u, v) => { const p = outline(u, brun); return [BC[0] + (p[0] - BC[0]) * v, 0, BC[1] + (p[1] - BC[1]) * v]; }, 96, 3, { mat: 'bowl', size: [bper * 0.7, 5], uv: (u, v) => { const p = outline(u, brun); return [BC[0] + (p[0] - BC[0]) * v, BC[1] + (p[1] - BC[1]) * v]; } });
// Deck rund um den Bowl bis zum Außenrechteck
const DX = [-32, -16], DZ = [-20, 6];
patch((u, v) => {
  const p = outline(u, 0), dx = p[0] - BC[0], dz = p[1] - BC[1];
  const k = min(dx > 0 ? (DX[1] - BC[0]) / dx : dx < 0 ? (DX[0] - BC[0]) / dx : 1e9, dz > 0 ? (DZ[1] - BC[1]) / dz : dz < 0 ? (DZ[0] - BC[1]) / dz : 1e9);
  const q = [BC[0] + dx * k, BC[1] + dz * k];
  // Ecken des Rechtecks treffen: nahe Ecken auf die Ecke ziehen
  for (const cx of DX) for (const cz of DZ) if (hypot(q[0] - cx, q[1] - cz) < 0.55) { q[0] = cx; q[1] = cz; }
  return [p[0] + (q[0] - p[0]) * v, BH, p[1] + (q[1] - p[1]) * v];
}, 96, 1, { mat: 'deck', size: [bper * 1.15, 3.2], uv: (u, v) => { const p = outline(u, -2.5 * v); return p; } });
{
  const c = []; for (let i = 0; i <= 96; i++) { const p = outline(i / 96, -0.012); c.push([p[0], BH + 0.012, p[1]]); }
  tube(c, 0.032); rail(c.map((p) => [p[0], p[1] + 0.03, p[2]]), 'coping', true);
}
// Auffahrt zum Bowl von der Plaza, daneben Graffiti-Wände
bank([-10.6, 0, 1], [-10.6, 0, -14], [-16, BH, -14], [-16, BH, 1], { nu: 3, nv: 2 });
quad([-16, 0, 1], [-10.6, 0, 1], [-10.6, 0, 1], [-16, BH, 1], { mat: 'wall', wall: true });
quad([-10.6, 0, -14], [-16, 0, -14], [-16, BH, -14], [-10.6, 0, -14], { mat: 'wall', wall: true });
quad([-16, 0, 6], [-16, 0, 1], [-16, BH, 1], [-16, BH, 6], { mat: 'mural', wall: true });
quad([-16, 0, -14], [-16, 0, -20], [-16, BH, -20], [-16, BH, -14], { mat: 'mural', wall: true });
quad([-32, 0, 6], [-16, 0, 6], [-16, BH, 6], [-32, BH, 6], { mat: 'mural', wall: true, nu: 2 });
quad([-32, 0, -20], [-32, 0, 6], [-32, BH, 6], [-32, BH, -20], { mat: 'mural', wall: true, nu: 2 });
quad([-16, 0, -20], [-32, 0, -20], [-32, BH, -20], [-16, BH, -20], { mat: 'mural', wall: true, nu: 2 });
for (const z of [-20.5, 12]) box(32, 32.5, 0, 1.1, z, z + 8.5, { mat: 'deck', side: 'mural', faces: 'twe' });
// Hubba neben der Auffahrt
{
  const z0 = 1, z1 = 1.5, hi = 0.42, a = [-16, BH + hi], b = [-10.3, 0.02 + hi];
  quad([b[0], b[1], z1], [b[0], b[1], z0], [a[0], a[1], z0], [a[0], a[1], z1], { mat: 'ledge' });
  quad([b[0], 0, z1], [b[0], 0, z0], [b[0], b[1], z0], [b[0], b[1], z1], { mat: 'ledge', wall: true });
  for (const [z, fl] of [[z1, true], [z0, false]]) quad([a[0], 0, z], [b[0], 0, z], [b[0], b[1], z], [a[0], a[1], z], { mat: 'ledge', wall: true, flip: fl });
  quad([a[0], BH, z0], [a[0], BH, z1], [a[0], a[1], z1], [a[0], a[1], z0], { mat: 'ledge', wall: true });
  
  for (const z of [z0, z1]) { const l = [[a[0], a[1], z], [b[0], b[1], z]]; tube(l, 0.012, { seg: 6 }); rail(l.map((p) => [p[0], p[1] + 0.01, p[2]]), 'ledge'); }
}

// Osten: Podest mit Treppe, Handlauf, Hubbas, Schräge und Quarter
const PH = 1.4, ST = 8, SR = PH / ST, SX = 0.36;
patch((u, v) => [22 + 10 * u, PH, -12 + 24 * v], 2, 4, { mat: 'deck', size: [10, 24], uv: (u, v) => [22 + 10 * u, -12 + 24 * v] });
quad([22, 0, -12], [32, 0, -12], [32, PH, -12], [22, PH, -12], { mat: 'mural', wall: true, flip: false });
quad([22, 0, 12], [32, 0, 12], [32, PH, 12], [22, PH, 12], { mat: 'mural', wall: true });
for (let i = 0; i < ST - 1; i++) {
  const x1 = 22 - i * SX, x0 = x1 - SX, y = PH - (i + 1) * SR;
  quad([x0, y, 3.4], [x1, y, 3.4], [x1, y, -3.4], [x0, y, -3.4], { mat: 'stairs', solid: false });
}
for (let i = 0; i < ST; i++) { const x = 22 - i * SX, y = PH - i * SR; quad([x, y - SR, -3.4], [x, y - SR, 3.4], [x, y, 3.4], [x, y, -3.4], { mat: 'stairs', solid: false, d: 1 }); }
// unsichtbare Rampe als Kollision für die Treppe (raue Fläche: bremst)
const STX = 22 - (ST - 1) * SX - 0.25;
export const STAIRS = { x0: STX, x1: 22, z0: -3.4, z1: 3.4 };
quad([STX, 0, 3.4], [22, PH, 3.4], [22, PH, -3.4], [STX, 0, -3.4], { mat: 'none' });
for (const s of [-1, 1]) {
  const z0 = s < 0 ? -3.9 : 3.4, z1 = z0 + 0.5, hi = 0.45, top = [23.2, PH + hi], a = [22, PH + hi], b = [19.0, hi], e = [18.4, hi];
  const prof = [top, a, b, e];
  for (let i = 0; i < 3; i++) quad([prof[i + 1][0], prof[i + 1][1], z1], [prof[i][0], prof[i][1], z1], [prof[i][0], prof[i][1], z0], [prof[i + 1][0], prof[i + 1][1], z0], { mat: 'ledge' });
  for (const [z, fl] of [[z1, true], [z0, false]]) for (let i = 0; i < 3; i++) quad([prof[i + 1][0], 0, z], [prof[i][0], 0, z], [prof[i][0], prof[i][1], z], [prof[i + 1][0], prof[i + 1][1], z], { mat: 'ledge', wall: true, flip: fl });
  quad([e[0], 0, z0], [e[0], 0, z1], [e[0], e[1], z1], [e[0], e[1], z0], { mat: 'ledge', wall: true });
  quad([top[0], PH, z1], [top[0], PH, z0], [top[0], top[1], z0], [top[0], top[1], z1], { mat: 'ledge', wall: true });
  for (const z of [z0, z1]) { const l = prof.map((p) => [p[0], p[1], z]); tube(l, 0.012, { seg: 6 }); rail(l.map((p) => [p[0], p[1] + 0.01, p[2]]), 'ledge'); }
}
handrail([[22.9, PH + 0.62, 0], [22.1, PH + 0.62, 0], [19.1, 0.62, 0], [18.3, 0.62, 0]], { col: YEL, mat: 'paint', r: 0.03, posts: [[22.5, PH, 0, PH + 0.6], [20.6, 0.72, 0, 1.3], [18.7, 0, 0, 0.6]] });
bank([18.9, 0, -3.9], [18.9, 0, -12], [22, PH, -12], [22, PH, -3.9], { nu: 2 });
quad([22, 0, -12], [18.9, 0, -12], [18.9, 0, -12], [22, PH, -12], { mat: 'wall', wall: true });
quarter([22, 12], [22, 3.9], [1, 0], PH, 2.2, { deck: 0, capB: false });
quarter([32, -12], [32, 12], [1, 0], 2.3, 2.45, { y0: PH });

// Mitte: Funbox mit Kante, Rail und zwei Schrägen
const FH = 1.05, F = { x0: 0, x1: 6, z0: -2.6, z1: 2.6, run: 2.9 };
quad([F.x0, FH, F.z1], [F.x1, FH, F.z1], [F.x1, FH, F.z0], [F.x0, FH, F.z0], { mat: 'ramp', nu: 2 });
bank([F.x0 - F.run, 0, F.z0], [F.x0 - F.run, 0, F.z1], [F.x0, FH, F.z1], [F.x0, FH, F.z0], { mat: 'accent', col: ORANGE });
bank([F.x1 + F.run, 0, F.z1], [F.x1 + F.run, 0, F.z0], [F.x1, FH, F.z0], [F.x1, FH, F.z1], { mat: 'accent', col: ORANGE });
for (const [z, fl] of [[F.z1, true], [F.z0, false]]) {
  quad([F.x0, 0, z], [F.x1, 0, z], [F.x1, FH, z], [F.x0, FH, z], { mat: 'mural', wall: true, flip: fl });
  quad([F.x0 - F.run, 0, z], [F.x0, 0, z], [F.x0, FH, z], [F.x0 - F.run, 0, z], { mat: 'wall', wall: true, flip: fl });
  quad([F.x1, 0, z], [F.x1 + F.run, 0, z], [F.x1 + F.run, 0, z], [F.x1, FH, z], { mat: 'wall', wall: true, flip: fl });
}
ledge(F.x0 + 0.3, F.x1 - 0.3, FH, FH + 0.38, F.z0 + 0.05, F.z0 + 0.6);
handrail([[-3.2, 0.5, 1.6], [-0.1, FH + 0.5, 1.6], [6.1, FH + 0.5, 1.6], [9.2, 0.5, 1.6]], { col: PINK, mat: 'paint', posts: [[-2.9, 0, 1.6, 0.58], [0.2, FH, 1.6, FH + 0.48], [3, FH, 1.6, FH + 0.48], [5.8, FH, 1.6, FH + 0.48], [8.9, 0, 1.6, 0.58]] });

// Spine im Süden
quarter([13, 11], [5, 11], [0, 1], 1.7, 2.3, { deck: 0.34, back: false, capA: true, capB: true });
quarter([5, 11.34], [13, 11.34], [0, -1], 1.7, 2.3, { deck: 0 });

// Street: Flatrail, lange Ledge, Manual-Pad, runde Baumkante, Barriere, Picknicktisch
handrail([[-6, 0.46, -9.5], [3.5, 0.46, -9.5]], { col: TEAL, mat: 'paint', posts: [[-5.5, 0, -9.5, 0.45], [-1.2, 0, -9.5, 0.45], [3, 0, -9.5, 0.45]] });
ledge(-3.5, 4.5, 0, 0.42, 7.2, 7.9);
box(-9.5, -4.5, 0, 0.24, 10.6, 13.2, { mat: 'deck', side: 'accent', col: [1, 1, 1] });
for (const z of [10.6, 13.2]) rail([[-9.5, 0.25, z], [-4.5, 0.25, z]], 'ledge');
{
  const c = [13.6, -9.4], R = 2.0, hi = 0.48, n = 32, P = (u, r, y) => [c[0] + cos(u * 2 * PI) * r, y, c[1] + sin(u * 2 * PI) * r];
  patch((u, v) => P(u, R, hi * v), n, 1, { mat: 'ledge', wall: true, size: [2 * PI * R, hi], flip: false });
  patch((u, v) => P(u, R - 0.42 * v, hi), n, 1, { mat: 'ledge', size: [2 * PI * R, 0.42], flip: false });
  patch((u, v) => P(u, R - 0.42, hi - 0.12 * v), n, 1, { mat: 'ledge', wall: true, size: [10, 0.12], flip: false });
  patch((u, v) => P(u, (R - 0.42) * (1 - v) + 1e-3, hi - 0.12), n, 1, { mat: 'soil', size: [9, 1.5], flip: false, uv: (u, v) => { const p = P(u, (R - 0.42) * (1 - v), 0); return [p[0], p[2]]; } });
  const l = []; for (let i = 0; i <= n; i++) l.push(P(i / n, R, hi)); tube(l, 0.012, { seg: 6 }); rail(l.map((p) => [p[0], p[1] + 0.01, p[2]]), 'ledge', true);
  spots.trees.push([c[0], hi - 0.12, c[1], 1]);
}
{ // Betonbarriere
  const x0 = -25, x1 = -19, z = 16.4, prof = [[0.30, 0], [0.30, 0.10], [0.14, 0.34], [0.085, 0.82]];
  for (const s of [1, -1]) for (let i = 0; i < 3; i++) quad([x0, prof[i][1], z + s * prof[i][0]], [x1, prof[i][1], z + s * prof[i][0]], [x1, prof[i + 1][1], z + s * prof[i + 1][0]], [x0, prof[i + 1][1], z + s * prof[i + 1][0]], { mat: 'accent', col: [0.9, 0.9, 0.88], wall: true, flip: s > 0 });
  quad([x0, 0.82, z + 0.085], [x1, 0.82, z + 0.085], [x1, 0.82, z - 0.085], [x0, 0.82, z - 0.085], { mat: 'accent', col: [0.9, 0.9, 0.88] });
  for (const x of [x0, x1]) for (let i = 0; i < 3; i++) quad([x, prof[i][1], z - prof[i][0]], [x, prof[i][1], z + prof[i][0]], [x, prof[i + 1][1], z + prof[i + 1][0]], [x, prof[i + 1][1], z - prof[i + 1][0]], { mat: 'accent', col: [0.9, 0.9, 0.88], wall: true, flip: x === x0 });
  rail([[x0, 0.83, z], [x1, 0.83, z]], 'ledge');
}
ledge(-26, -18, 0, 0.36, 10.2, 11.0);
// Kicker vor der langen Ledge und vor der Auffahrt im Norden
bank([-9.4, 0, 8.6], [-9.4, 0, 6.6], [-7.4, 0.62, 6.6], [-7.4, 0.62, 8.6], { mat: 'accent', col: TEAL, flip: false });
for (const [z, fl] of [[8.6, true], [6.6, false]]) quad([-9.4, 0, z], [-7.4, 0, z], [-7.4, 0.62, z], [-9.4, 0, z], { mat: 'wall', wall: true, flip: fl });
quad([-7.4, 0, 8.6], [-7.4, 0, 6.6], [-7.4, 0.62, 6.6], [-7.4, 0.62, 8.6], { mat: 'wall', wall: true });

// ---------------------------------------------------------------------
// Umgebung (ohne Kollision): Geländer, Tribünen, Container, Torbogen
// ---------------------------------------------------------------------
const deco = { solid: false, d: 0.35 };
function fence(a, b, y, h = 1.1) {
  const L = hypot(b[0] - a[0], b[1] - a[1]), n = ceil(L / 2), at = (t, yy) => [a[0] + (b[0] - a[0]) * t, yy, a[1] + (b[1] - a[1]) * t];
  for (const k of [1, 0.52]) tube([at(0, y + h * k), at(1, y + h * k)], 0.022, { d: 0.4, seg: 6 });
  for (let i = 0; i <= n; i++) tube([at(i / n, y), at(i / n, y + h)], 0.02, { d: 0.3, seg: 6 });
}
fence([-10, -22.3], [6, -22.3], 2.8); fence([6, -22.3], [14, -22.3], 3.7); fence([14, -22.3], [32, -22.3], 2.8);
fence([20, 22.3], [-6, 22.3], 2.6); fence([-34.3, 20], [-34.3, 6], 2.2); fence([34.3, -12], [34.3, 12], 3.7); fence([-31.9, 5.8], [-31.9, -19.8], BH); fence([-31.8, -19.8], [-16.1, -19.8], BH);
// Tribünen: Stufen aus Holz, darauf das Publikum
function stand(x0, x1, z, s, rows, y0 = 0) {
  for (let i = 0; i < rows; i++) {
    const za = z + s * i * 0.85, y = y0 + 0.45 + i * 0.42, [p, q] = s > 0 ? [za, za + 0.85] : [za - 0.85, za];
    box(x0, x1, y - 0.42, y, p, q, { ...deco, mat: 'wood', side: 'wood', faces: 'tnsew' });
    for (let x = x0 + 0.35; x < x1 - 0.2; x += 0.62) spots.crowd.push([x, y, za + s * 0.45, s > 0 ? 0 : PI]);
  }
}
stand(-4, 18, 24.2, 1, 7, 1.2); stand(-8, 30, -24.0, -1, 7, 1.4);
box(-4, 18, 0, 1.25, 24.2, 24.3, { ...deco, mat: 'banner', side: 'banner', faces: 'n' }); box(-8, 30, 0, 1.45, -24.1, -24.0, { ...deco, mat: 'banner', side: 'banner', faces: 's' });
// Container als Kulisse
const CC = [[0.75, 0.16, 0.10], [0.06, 0.30, 0.52], [0.90, 0.48, 0.06], [0.10, 0.42, 0.34], [0.72, 0.72, 0.70], [0.55, 0.10, 0.22]];
function container(x, z, lvl, turn, c) {
  const l = 12.19 / 2, w = 1.22, h = 2.59, [a, b] = turn ? [w, l] : [l, w];
  box(x - a, x + a, lvl * h, (lvl + 1) * h - 0.02, z - b, z + b, { ...deco, mat: 'container', col: CC[c], faces: 'tnsew' });
}
[[-41.5, -12, 0, 1, 0], [-41.5, -12, 1, 1, 1], [-41.5, 0.6, 0, 1, 2], [-44.2, 0.4, 0, 1, 4], [-41.6, 1.4, 1, 1, 3], [-41.5, 13.2, 0, 1, 1], [-44.2, -12.3, 0, 1, 5], [-44.2, -12, 1, 1, 2], [-44.1, -12, 2, 1, 0], [-41.5, 13.4, 1, 1, 5],
  [-25, -28.6, 0, 0, 3], [-25.4, -28.6, 1, 0, 0], [-25, -31.3, 0, 0, 1], [-25.3, -31.3, 1, 0, 4], [-25, -31.3, 2, 0, 2], [41.5, 15, 0, 1, 2], [41.6, 15, 1, 1, 1], [41.5, -15, 0, 1, 1], [44.1, -15, 0, 1, 0], [44.1, -15, 1, 1, 3], [-19, 29, 0, 0, 4], [-19.4, 29, 1, 0, 2], [-32, 29.5, 0, 0, 0]].forEach((c) => container(...c));
// Torbogen mit Anzeigetafel über dem östlichen Podest
export const SCREEN = { x: 36.6, y: 7.9, z: 0, w: 9.6, h: 4.4 };
{
  const tr = (p, q) => tube([p, q], 0.045, { d: 0.25, seg: 6 }), X = 36.9;
  for (const z of [-7.2, 7.2]) for (const [dx, dz] of [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]]) tr([X + dx, 0, z + dz - 0.25], [X + dx, 11, z + dz - 0.25]);
  for (const z of [-7.2, 7.2]) for (let y = 0; y < 11; y += 1) { tr([X, y, z - 0.25], [X, y + 1, z + 0.25]); tr([X + 0.5, y, z + 0.25], [X + 0.5, y + 1, z - 0.25]); }
  for (const [dx, y] of [[0, 10.5], [0.5, 10.5], [0, 11], [0.5, 11]]) tr([X + dx, y, -7.4], [X + dx, y, 7.4]);
  for (let z = -7; z < 7; z += 1) { tr([X, 10.5, z], [X, 11, z + 0.5]); tr([X, 11, z + 0.5], [X, 10.5, z + 1]); }
  box(X - 0.25, X + 0.1, SCREEN.y - SCREEN.h / 2 - 0.15, SCREEN.y + SCREEN.h / 2 + 0.15, -SCREEN.w / 2 - 0.15, SCREEN.w / 2 + 0.15, { ...deco, mat: 'dark', faces: 'tnswb' });
}
// Flutlichtmasten und Fahnen an den Ecken
export const LAMPS = [[-35.6, -24.5], [35.8, -24.5], [35.8, 24.6], [-35.6, 24.6]];
for (const [x, z] of LAMPS) { tube([[x, 0, z], [x, 13, z]], 0.13, { d: 0.25, seg: 8 }); box(x - 1.3, x + 1.3, 12.6, 14.2, z - 0.12, z + 0.12, { ...deco, mat: 'dark', faces: 'tnsewb' }); }
for (let i = 0; i < 5; i++) spots.flags.push([-31 + i * 3.7, -23.4, 1]);
for (const x of [22, 25, 28, 31]) spots.flags.push([x, 23.6, 1]);
for (const [x, z, k] of [[-10, 26.5, 1.1], [-29, 26, 0.95], [24, 27, 1.15], [33, 27.5, 1], [39, 6, 1], [39.5, -5.5, 1.1], [-38, 21, 1.05], [-37.8, 7, 0.9]]) spots.trees.push([x, 0, z, k]);
// Boden außerhalb des Parks (läuft ins Panorama aus)
patch((u, v) => { const a = u * 2 * PI, k = v * v, r = 100, ex = [cos(a), sin(a)], m = 1 / max(abs(ex[0]) / 32, abs(ex[1]) / 20); return [ex[0] * (m + (r - m) * k), -0.012, ex[1] * (m + (r - m) * k)]; }, 72, 12, { mat: 'outer', solid: false, flip: true, size: [180, 90], d: 0.28, uv: (u, v) => { const a = u * 2 * PI, k = v * v, m = 1 / max(abs(cos(a)) / 32, abs(sin(a)) / 20); return [cos(a) * (m + (100 - m) * k), sin(a) * (m + (100 - m) * k)]; } });

// ---------------------------------------------------------------------
// Lichtkarte: jedes Flächenstück bekommt ein Rechteck im gemeinsamen Atlas
// ---------------------------------------------------------------------
export const ATLAS = 2048;
export const TEXEL = (() => {
  const list = patches.filter((p) => p.mat !== 'none');
  const tryPack = (ppm) => {
    const r = list.map((p) => { const d = p.d * (p.wall ? 0.75 : 1) * ppm; let w = max(2, ceil(p.lu * d)), h = max(2, ceil(p.lv * d)), rot = h > w; if (rot) [w, h] = [h, w]; return { p, w: w + 1, h: h + 1, rot }; });
    r.sort((a, b) => b.h - a.h || b.w - a.w);
    // Regale mit Resthöhe
    const shelves = []; let y = 1;
    for (const q of r) {
      if (q.w + 4 > ATLAS) { q.w = ATLAS - 6; }
      let best = null;
      for (const s of shelves) if (s.h >= q.h && s.x + q.w + 2 <= ATLAS - 1 && (!best || s.h < best.h)) best = s;
      if (!best || best.h > q.h * 1.6 + 6 && y + q.h + 2 < ATLAS) { if (y + q.h + 2 > ATLAS) { if (!best) return null; } else { best = { x: 1, y, h: q.h }; shelves.push(best); y += q.h + 2; } }
      q.x = best.x; q.y = best.y; best.x += q.w + 2;
    }
    return r;
  };
  let lo = 2, hi = 60, ok = null;
  for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2, r = tryPack(m); if (r) { lo = m; ok = r; } else hi = m; }
  for (const q of ok) {
    // Texelmitten der Randpixel liegen genau auf der Kante
    const n = q.p.pos.length / 3; q.p.uv2 = new Array(n * 2);
    const su = q.p.uvn;
    for (let i = 0; i < n; i++) { const [u, v] = [su[i * 2], su[i * 2 + 1]], [a, b] = q.rot ? [v, u] : [u, v]; q.p.uv2[i * 2] = (q.x + 0.5 + a * (q.w - 1)) / ATLAS; q.p.uv2[i * 2 + 1] = (q.y + 0.5 + b * (q.h - 1)) / ATLAS; }
  }
  return lo;
})();

// ---------------------------------------------------------------------
// Kollision: Dreiecke in einem Raster, Strahltest
// ---------------------------------------------------------------------
const CELL = 1.5, GX = 50, GZ = 34, OX = -37, OZ = -25;
const T = [];               // je Dreieck: a, ab, ac, Normalen, Flächennormale, Material
const grid = Array.from({ length: GX * GZ }, () => []);
for (const p of patches) {
  if (!p.solid) continue;
  const at = (arr, i) => [arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]];
  for (let k = 0; k < p.idx.length; k += 3) {
    const [i, j, l] = [p.idx[k], p.idx[k + 1], p.idx[k + 2]], a = at(p.pos, i), b = at(p.pos, j), c = at(p.pos, l), n = cross(sub(b, a), sub(c, a));
    if (hypot(...n) < 1e-7) continue;
    const t = { a, e1: sub(b, a), e2: sub(c, a), na: at(p.nor, i), nb: at(p.nor, j), nc: at(p.nor, l), n: norm(n), wall: p.wall, mat: p.mat, id: T.length, seen: 0 };
    T.push(t);
    const X = [a[0], b[0], c[0]], Z = [a[2], b[2], c[2]];
    for (let gx = max(0, floor((min(...X) - OX - 0.02) / CELL)); gx <= min(GX - 1, floor((max(...X) - OX + 0.02) / CELL)); gx++)
      for (let gz = max(0, floor((min(...Z) - OZ - 0.02) / CELL)); gz <= min(GZ - 1, floor((max(...Z) - OZ + 0.02) / CELL)); gz++) grid[gz * GX + gx].push(t);
  }
}
export const TRIS = T.length;
let stamp = 0;
// Nächster Treffer von Punkt o in Richtung d (normiert) bis Länge len; nur Vorderseiten
export function ray(o, d, len, opt = {}) {
  stamp++;
  let best = null, bt = len;
  const x0 = min(o[0], o[0] + d[0] * len), x1 = max(o[0], o[0] + d[0] * len), z0 = min(o[2], o[2] + d[2] * len), z1 = max(o[2], o[2] + d[2] * len);
  for (let gz = max(0, floor((z0 - OZ) / CELL)); gz <= min(GZ - 1, floor((z1 - OZ) / CELL)); gz++)
    for (let gx = max(0, floor((x0 - OX) / CELL)); gx <= min(GX - 1, floor((x1 - OX) / CELL)); gx++)
      for (const t of grid[gz * GX + gx]) {
        if (t.seen === stamp) continue;
        t.seen = stamp;
        if (opt.ground && t.wall) continue;
        const e1 = t.e1, e2 = t.e2, px = d[1] * e2[2] - d[2] * e2[1], py = d[2] * e2[0] - d[0] * e2[2], pz = d[0] * e2[1] - d[1] * e2[0];
        const det = e1[0] * px + e1[1] * py + e1[2] * pz;
        if (opt.both ? abs(det) < 1e-9 : det < 1e-9) continue;
        const sx = o[0] - t.a[0], sy = o[1] - t.a[1], sz = o[2] - t.a[2], u = (sx * px + sy * py + sz * pz) / det;
        if (u < -1e-5 || u > 1.00001) continue;
        const qx = sy * e1[2] - sz * e1[1], qy = sz * e1[0] - sx * e1[2], qz = sx * e1[1] - sy * e1[0], v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
        if (v < -1e-5 || u + v > 1.00001) continue;
        const k = (e2[0] * qx + e2[1] * qy + e2[2] * qz) / det;
        if (k >= 0 && k < bt) { bt = k; best = { t, u, v }; }
      }
  if (!best) return null;
  const { t, u, v } = best, w = 1 - u - v;
  return { d: bt, p: [o[0] + d[0] * bt, o[1] + d[1] * bt, o[2] + d[2] * bt], n: norm([t.na[0] * w + t.nb[0] * u + t.nc[0] * v, t.na[1] * w + t.nb[1] * u + t.nc[1] * v, t.na[2] * w + t.nb[2] * u + t.nc[2] * v]), face: t.n, wall: t.wall, mat: t.mat };
}
export const floorAt = (x, y, z, up = 0.6) => ray([x, y + up, z], [0, -1, 0], 30, { ground: true });
// Punkt auf einer Kante bei Weglänge s: { p, d }
export function railAt(r, s) {
  const L = r.total; let q = r.closed ? ((s % L) + L) % L : clamp(s, 0, L), i = 0;
  while (i < r.len.length - 2 && r.len[i + 1] < q) i++;
  const a = r.pts[i], b = r.pts[i + 1], l = r.len[i + 1] - r.len[i], t = (q - r.len[i]) / l;
  return { p: lerp3(a, b, t), d: [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l] };
}
export const V3 = { sub, cross, dot, norm, lerp3, clamp };
