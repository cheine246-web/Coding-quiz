// =====================================================================
// Mehrspieler: bis zu vier Handys fahren live gegeneinander.
// Verbindung direkt von Gerät zu Gerät (WebRTC über PeerJS). Der Vermittlungs-
// dienst von PeerJS bringt die Geräte nur zusammen. Wer den Raum öffnet, ist
// Gastgeber und reicht die Positionen an die anderen weiter.
// =====================================================================
import { RAILS, groundHeight } from './track.js';

const PREFIX = 'gipfelking-';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';           // ohne I und O, die sehen aus wie 1 und 0
export const MAX_PLAYERS = 4;
const VERSION = 2, SILENT = 12000, DELAY = 0.14;
const MODES = ['ground', 'air', 'rail', 'crash'];
const GRAB = [null, 'indy', 'melon', 'tail', 'method'];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const cleanName = (v) => String(v ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 12) || 'Fahrer';
export const cleanCode = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(5)), (n) => LETTERS[n % LETTERS.length]).join('');

let library = null;
function loadPeer() {
  if (window.Peer) return Promise.resolve();
  library = library || new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/peerjs.min.js', import.meta.url).href;
    s.onload = ok; s.onerror = () => { library = null; s.remove(); no(new Error('laden')); };
    document.head.appendChild(s);
  });
  return library;
}

// ---------- Fahrerzustand als kurze Zahlenliste ----------
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
export function packRider(R, I, t) {
  return [r3(t), r2(R.s), r2(R.x), r2(R.y), r3(R.psi), r2(R.v), r2(R.vy), MODES.indexOf(R.mode), r3(R.spin), r3(R.flip), r2(R.board), R.stance, r2(R.lean),
    Math.max(0, GRAB.indexOf(R.mode === 'air' ? I.grab : null)), (R.tuck ? 1 : 0) | (R.held ? 2 : 0) | (R.brake ? 4 : 0) | (R.done ? 8 : 0) | (R.boost > 0 ? 16 : 0),
    Math.round(R.score), r2(R.crashT), r2(R.spinW), r2(R.flipW), R.streak];
}
const LIMITS = [[0, 1e6], [-50, 3000], [-20, 20], [-1500, 200], [-2, 2], [0, 60], [-60, 60], [0, 3], [-80, 80], [-80, 80], [-3, 3], [0, 1], [-2, 2], [0, 4], [0, 31], [0, 1e7], [0, 10], [-30, 30], [-30, 30], [0, 999]];
export function readState(d) {
  if (!Array.isArray(d) || d.length !== LIMITS.length || !d.every(Number.isFinite)) return null;
  return d.map((v, i) => clamp(v, LIMITS[i][0], LIMITS[i][1]));
}

// Zeichnet fremde Fahrer leicht verzögert und dafür flüssig: zwischen zwei Meldungen wird überblendet
export class Remote {
  constructor(R) { this.R = R; this.buf = []; this.offset = null; }
  push(d, now) {
    const last = this.buf[this.buf.length - 1];
    if (last && d[0] <= last[0]) return;
    this.buf.push(d); if (this.buf.length > 30) this.buf.shift();
    const o = now - d[0];                              // kleinster Abstand = schnellste Übertragung
    this.offset = this.offset === null || o < this.offset ? o : this.offset + (o - this.offset) * 0.01;
    Object.assign(this.R, { score: d[15], done: !!(d[14] & 8), streak: d[19] });
  }
  update(now, dt) {
    const B = this.buf, R = this.R;
    if (!B.length) return;
    const t = now - this.offset - DELAY;
    while (B.length > 2 && B[1][0] <= t) B.shift();
    const a = B[0], b = B[1] || a, span = b[0] - a[0];
    const k = span > 0 ? clamp((t - a[0]) / span, 0, 1) : 0;
    const mix = (i) => a[i] + (b[i] - a[i]) * k, near = k > 0.5 ? b : a;
    // nach der letzten Meldung noch kurz weiterrollen
    const extra = clamp(t - b[0], 0, 0.3) * (b[7] === 3 || b[14] & 8 ? 0 : 1);
    // bei der Landung springt die Drehung auf null zurück, das darf nicht überblendet werden
    const turn = (i) => (Math.abs(b[i] - a[i]) > 2.4 ? near[i] : mix(i) + (near[7] === 1 ? near[i + 9] * extra : 0));
    R.psi = mix(4); R.v = mix(5); R.vy = mix(6);
    R.s = mix(1) + R.v * Math.cos(R.psi) * extra; R.x = mix(2); R.y = mix(3) + (near[7] === 1 ? R.vy * extra : 0);
    if (near[7] === 0) R.y = groundHeight(R.x, R.s);
    R.mode = MODES[Math.round(near[7])]; R.spin = turn(8); R.flip = turn(9);
    if (R.mode === 'rail') {
      R.rail = RAILS.find((r) => R.s > r.s0 - 3 && R.s < r.s1 + 3 && Math.abs(R.x - r.x) < 1.5) || null;
      if (!R.rail) R.mode = 'air';
    } else R.rail = null;
    R.board = mix(10); R.stance = Math.round(near[11]); R.lean = mix(12);
    R.crashT = mix(16); R.spinW = near[17]; R.flipW = near[18];
    const f = near[14];
    R.tuck = !!(f & 1); R.held = !!(f & 2); R.brake = !!(f & 4); R.boost = f & 16 ? 1 : 0;
    const g = GRAB[Math.round(near[13])];
    for (const n of Object.keys(R.grabW)) R.grabW[n] += ((n === g ? 1 : 0) - R.grabW[n]) * Math.min(1, dt * 12);
  }
}

// ---------- Raum ----------
// on: lobby(raum), go(spieler), state(platz, werte), left(platz, name), closed(text)
export function createNet(on) {
  let peer = null, up = null, timer = 0, dead = true, lastUp = 0;
  const guests = new Map();                             // nur beim Gastgeber: Platz -> { conn, name, ready, seen }
  const room = { code: '', host: false, me: 0, map: '', racing: false, players: [] };

  const TEXT = {
    'peer-unavailable': 'Diesen Raum gibt es nicht (mehr). Stimmt der Code?',
    network: 'Keine Verbindung zum Vermittlungsdienst. Bist du online?',
    'server-error': 'Der Vermittlungsdienst antwortet gerade nicht. Versuch es gleich noch einmal.',
    'browser-incompatible': 'Dein Browser kann keine Direktverbindungen aufbauen.',
    laden: 'Der Mehrspieler-Teil konnte nicht geladen werden. Bist du online?',
    zeit: 'Die Geräte finden nicht zueinander. Am besten klappt es im selben WLAN oder über einen Hotspot.',
  };
  const text = (e) => TEXT[e && (e.type || e.message)] || 'Verbindung fehlgeschlagen. Versuch es noch einmal.';
  const send = (c, m) => { try { if (c && c.open) c.send(m); } catch (e) { /* Verbindung geht gerade zu */ } };

  function open(id) {
    return new Promise((ok, no) => {
      const p = id ? new window.Peer(id, window.GK_PEER || {}) : new window.Peer(window.GK_PEER || {});
      const t = setTimeout(() => { p.destroy(); no(new Error('server-error')); }, 12000);
      p.once('open', () => { clearTimeout(t); ok(p); });
      p.once('error', (e) => { clearTimeout(t); p.destroy(); no(e); });
    });
  }
  function close(reason) {
    if (dead) return;
    dead = true; clearInterval(timer);
    if (peer) peer.destroy();
    peer = null; up = null; guests.clear();
    room.players = []; room.racing = false; room.code = '';
    if (reason) on.closed(reason);
  }
  // Bricht nur die Vermittlung ab, laufen bestehende Direktverbindungen weiter
  function keep(p) { p.on('disconnected', () => { if (!dead && p === peer && !p.destroyed) setTimeout(() => { if (!dead && p === peer && p.disconnected && !p.destroyed) p.reconnect(); }, 1500); }); }

  // ----- Gastgeber -----
  function share() {
    room.players = [{ slot: 0, name: room.name, ready: true, playing: room.playing }, ...[...guests].sort((a, b) => a[0] - b[0]).map(([slot, g]) => ({ slot, name: g.name, ready: g.ready, playing: g.playing }))];
    for (const [slot, g] of guests) send(g.conn, { t: 'lobby', you: slot, map: room.map, racing: room.racing, players: room.players });
    on.lobby(room);
  }
  // Das Rennen ist vorbei, wenn alle Mitfahrer im Ziel oder weg sind
  function checkOver() {
    if (!room.racing || !room.done || [...guests.values()].some((g) => g.playing && !g.done)) return;
    room.racing = false; share();
  }
  function drop(slot) {
    const g = guests.get(slot);
    if (!g) return;
    guests.delete(slot);
    try { g.conn.close(); } catch (e) { /* schon zu */ }
    for (const o of guests.values()) send(o.conn, { t: 'left', slot });
    on.left(slot, g.name); share(); checkOver();
  }
  function accept(conn) {
    let slot = 0;
    conn.on('data', (m) => {
      if (dead || !m || typeof m !== 'object') return;
      if (!slot) {
        if (m.t !== 'hi') return;
        const reject = (why) => { send(conn, { t: 'no', why }); setTimeout(() => conn.close(), 500); };
        if (m.v !== VERSION) return reject('alt');
        for (let i = 1; i < MAX_PLAYERS && !slot; i++) if (!guests.has(i)) slot = i;
        if (!slot) return reject('voll');
        guests.set(slot, { conn, name: cleanName(m.name), ready: false, playing: false, seen: performance.now() });
        return share();
      }
      const g = guests.get(slot);
      if (!g || g.conn !== conn) return;
      g.seen = performance.now();
      if (m.t === 'ready') { g.ready = !!m.on; share(); } else if (m.t === 'st') {
        const d = readState(m.d);
        if (!d || !g.playing) return;
        on.state(slot, d);
        for (const [i, o] of guests) if (i !== slot) send(o.conn, { t: 'st', slot, d });
        if (d[14] & 8 && !g.done) { g.done = true; checkOver(); }
      } else if (m.t === 'bye') drop(slot);
    });
    const gone = () => { if (!dead && slot && guests.get(slot) && guests.get(slot).conn === conn) drop(slot); };
    conn.on('close', gone); conn.on('error', gone);
  }

  // ----- Gast -----
  function fromHost(m) {
    if (dead || !m || typeof m !== 'object') return;
    lastUp = performance.now();
    if (m.t === 'lobby' && Array.isArray(m.players)) {
      room.me = clamp(m.you | 0, 1, MAX_PLAYERS - 1); room.map = String(m.map); room.racing = !!m.racing;
      room.players = m.players.slice(0, MAX_PLAYERS).map((p) => ({ slot: clamp(p.slot | 0, 0, MAX_PLAYERS - 1), name: cleanName(p.name), ready: !!p.ready, playing: !!p.playing }));
      on.lobby(room);
    } else if (m.t === 'go') { room.racing = true; on.go(room.players); } else if (m.t === 'st') {
      const d = readState(m.d), slot = m.slot | 0;
      if (d && slot >= 0 && slot < MAX_PLAYERS && slot !== room.me) on.state(slot, d);
    } else if (m.t === 'left') { const p = room.players.find((q) => q.slot === (m.slot | 0)); if (p) on.left(p.slot, p.name); } else if (m.t === 'no') close(m.why === 'voll' ? 'Der Raum ist voll (höchstens ' + MAX_PLAYERS + ' Fahrer).' : 'Eure Spielversionen passen nicht zusammen. Bitte beide die Seite neu laden.');
    else if (m.t === 'bye') close('Der Gastgeber hat den Raum geschlossen.');
  }

  function tick() {
    const now = performance.now();
    if (room.host) {
      for (const g of guests.values()) send(g.conn, { t: 'hb' });
      for (const [slot, g] of [...guests]) if (now - g.seen > SILENT) drop(slot);
    } else {
      send(up, { t: 'hb' });
      if (now - lastUp > SILENT) close('Verbindung zum Gastgeber verloren.');
    }
  }
  function begin(p, host, name, map) {
    dead = false; peer = p; keep(p);
    Object.assign(room, { host, name: cleanName(name), map, racing: false, playing: false, me: 0 });
    let slept = performance.now();
    timer = setInterval(() => {
      const now = performance.now();
      // war dieses Gerät selbst eingeschlafen, erst einmal alle wieder zu Wort kommen lassen
      if (now - slept > 5000) { lastUp = now; for (const g of guests.values()) g.seen = now; }
      slept = now; tick();
    }, 2000);
  }

  return {
    room,
    get active() { return !dead; },
    async host(name, map, wish) {
      close();
      try {
        await loadPeer();
        for (let n = 0; ; n++) {
          const code = (n === 0 && cleanCode(wish)) || newCode();
          try {
            const p = await open(PREFIX + code);
            begin(p, true, name, map); room.code = code;
            p.on('connection', accept); p.on('error', () => { /* einzelne Fehlversuche von Gästen */ });
            return share();
          } catch (e) { if (e.type !== 'unavailable-id' || n > 4) throw e; }
        }
      } catch (e) { throw new Error(text(e)); }
    },
    async join(code, name) {
      close();
      try {
        await loadPeer();
        const p = await open();
        begin(p, false, name, ''); room.code = cleanCode(code); lastUp = performance.now();
        await new Promise((ok, no) => {
          const t = setTimeout(() => no(new Error('zeit')), 15000);
          up = p.connect(PREFIX + room.code, { reliable: true, serialization: 'json' });
          up.on('open', () => { clearTimeout(t); send(up, { t: 'hi', v: VERSION, name: room.name }); ok(); });
          up.on('data', fromHost);
          up.on('close', () => close('Verbindung zum Gastgeber verloren.'));
          p.on('error', (e) => { clearTimeout(t); no(e); });
        });
      } catch (e) { close(); throw new Error(text(e)); }
    },
    ready(v) { send(up, { t: 'ready', on: v }); },
    // Gastgeber startet für alle
    start() {
      if (!room.host || dead) return;
      room.racing = true; room.playing = true; room.done = false;
      for (const g of guests.values()) { g.playing = true; g.ready = false; g.done = false; }
      share();
      for (const g of guests.values()) send(g.conn, { t: 'go' });
      on.go(room.players);
    },
    state(d) {
      if (dead) return;
      if (!room.host) return send(up, { t: 'st', d });
      for (const g of guests.values()) send(g.conn, { t: 'st', slot: 0, d });
      if (d[14] & 8 && !room.done) { room.done = true; checkOver(); }
    },
    leave() {
      if (dead) return;
      if (room.host) for (const g of guests.values()) send(g.conn, { t: 'bye' }); else send(up, { t: 'bye' });
      // die Abmeldung noch hinauslassen, dann schließen
      const p = peer; peer = null; close(); setTimeout(() => p && p.destroy(), 400);
    },
  };
}
