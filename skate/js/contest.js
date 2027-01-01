// Contest: drei Läufe, drei Judges, die zwei besten Läufe zählen. Ohne Grafik, in Node testbar.
export const HEATS = 3, HEAT_TIME = 60;
export const TIERS = {
  am: { name: 'Amateur', sub: 'Hafen-Jam', ref: 9000, lo: 42, hi: 70 },
  pro: { name: 'Pro', sub: 'City Open', ref: 21000, lo: 52, hi: 76 },
  leg: { name: 'Legende', sub: 'Beton Masters', ref: 48000, lo: 60, hi: 81 },
};
export const JUDGES = ['Rosa K.', 'Big Tom', 'Ayla'];
const RIVALS = [['Kjell', 'Oslo', 1], ['Nina', 'Wien', 0.86], ['Tariq', 'Köln', 0.72], ['Bo', 'Malmö', 0.58], ['Pilar', 'Bilbao', 0.42], ['Sven', 'Bremen', 0.26], ['Mika', 'Turku', 0.1]];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), r1 = (v) => Math.round(v * 10) / 10;

export function createContest(tier, me, rnd = Math.random) {
  const T = TIERS[tier], gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
  const rivals = RIVALS.map(([name, town, k]) => ({ name, town, k: k + gauss() * 0.16 })).map((r) => ({ name: r.name, town: r.town, all: Array.from({ length: HEATS }, () => r1(clamp((rnd() < 0.2 ? 0.62 : 1) * (T.lo + (T.hi - T.lo) * clamp(r.k, 0, 1.05) + gauss() * 5), 18, 98.5))) }));
  const C = { tier, T, heat: 0, runs: [], rivals, me: { name: me, me: true, all: [] },
    // Punkte eines Laufs -> drei Wertungen. Stürze und Wiederholungen kosten, viele verschiedene Tricks helfen
    judge(run) {
      const base = 100 * (1 - Math.exp(-((run.score / T.ref) ** 0.72))), variety = Math.min(5, (run.kinds || 0) * 0.45), fall = Math.min(14, run.bails * 2.5), v = run.score > 0 ? base + variety - fall : 0;
      const marks = JUDGES.map((n, i) => r1(clamp(run.score > 0 ? v + [1.2, -1.0, 0.2][i] * 1.2 + gauss() * 1.6 : 0, 0, 100))), mean = r1(marks.reduce((a, b) => a + b, 0) / marks.length);
      C.me.all.push(mean); C.runs.push({ ...run, marks, mean }); C.heat++; return { marks, mean };
    },
    total: (r, n = C.heat) => r1(r.all.slice(0, n).sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0)),
    table: () => [C.me, ...rivals].map((r) => ({ name: r.name, town: r.town, me: !!r.me, all: r.all.slice(0, C.heat), total: C.total(r) })).sort((a, b) => b.total - a.total),
    place: () => C.table().findIndex((r) => r.me) + 1,
    done: () => C.heat >= HEATS,
    // Ziel für den nächsten Lauf: Die Rivalen sind schon gefahren. Liefert { place, score } in Spielpunkten (ungefähr)
    target() {
      const t = rivals.map((r) => C.total(r, C.heat + 1)).sort((a, b) => b - a), mine = Math.max(0, ...C.me.all), two = [...C.me.all].sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0);
      for (let i = 0; i < t.length; i++) { const x = two > t[i] && C.heat > 1 ? 0 : t[i] - mine; if (x < 92) return { place: i + 1, score: Math.ceil(T.ref * (-Math.log(1 - clamp(x + 0.5, 0, 99) / 100)) ** (1 / 0.72) / 100) * 100 }; }
      return null;
    },
  };
  return C;
}
