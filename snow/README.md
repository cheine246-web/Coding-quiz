# Gipfel King – 3D Snowboard

Läuft im Browser (Three.js, liegt in `vendor/`, kein Build nötig). Auf GitHub Pages unter `/snow/`.
Lokal braucht es einen Webserver (ES-Module), z. B. `npx http-server .`

- Linker Stick: lenken, ↓ bremsen, ↑ springen (kurz vor der blauen Kante = Perfect Pop)
- In der Luft: ← → drehen, Stick loslassen und dann ↓ Backflip / ↑ Frontflip
- Rechter Stick halten: ↑ Method · ↓ Tail · ← Melon · → Indy, vor der Landung loslassen
- Tastatur: Pfeile/WASD, Leertaste, I J K L, P
- Eine Map („Gipfel Park“), 3 Geister-Bots, Highscores und Medaillen im `localStorage`

## Aufbau

| Datei | Inhalt |
|---|---|
| `js/track.js` | Die Map: Gefälle, Kicker, Rails (nur Zahlen, leicht zu ändern) |
| `js/sim.js` | Physik, Tricks, Punkte, Bots – ohne Grafik, in Node testbar |
| `js/render.js` | Szene, Kamera, Qualitätsstufen |
| `js/gfx/` | Himmel und Berge, Schnee-Shader, Wald und Park, Fahrer, Effekte, Nachbearbeitung |
| `js/main.js` | Ablauf, Sticks, HUD, Sound, Highscores |
| `models/` | Fahrer-Modell, erzeugt von `tools/build_rider.py` |

Grafikqualität: im Menü umschaltbar. „Auto“ senkt bei Ruckeln selbst die Auflösung.
Nach Änderungen an Dateien, die offline gecacht werden, in `sw.js` die Cache-Version erhöhen.

## Herkunft

- Körper, Kleidung, Gesichter: [MakeHuman](http://www.makehumancommunity.org), CC0 (`models/LICENSE.txt`), umgebaut und umgefärbt
- 3D-Bibliothek: Three.js, MIT (`vendor/three.LICENSE`)
- Schrift: Barlow Condensed, OFL (`fonts/LICENSE`)
