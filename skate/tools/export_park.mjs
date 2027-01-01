// Schreibt die Parkgeometrie aus js/park.js für Blender: node export_park.mjs park.json
import fs from 'fs';
const P = await import('../js/park.js');
const r = (a, k) => a.map((v) => +v.toFixed(k));
const patches = P.patches.filter((p) => p.mat !== 'none').map((p) => ({ pos: r(p.pos, 4), idx: p.idx, uv2: r(p.uv2, 6), mat: p.mat, col: p.col }));
fs.writeFileSync(process.argv[2], JSON.stringify({ atlas: P.ATLAS, patches, trees: P.spots.trees }));
