# Gipfel King – 3D Snowboard

Läuft im Browser (Three.js, liegt in `vendor/`, kein Build nötig). Auf GitHub Pages unter `/snow/`.
Lokal braucht es einen Webserver (ES-Module), z. B. `npx http-server .`

Gemacht für Handys im Querformat; hochkant erscheint ein Hinweis zum Drehen.

- Stick links: lenken, ↑ Tempohocke, ↓ bremsen. Der Stick löst nie einen Sprung aus.
- SPRUNG rechts: halten = Schwung laden, loslassen = springen (kurz vor der blauen Kante = Perfect Pop)
- In der Luft: Stick ← → drehen, Stick einmal zur Mitte und dann ↓ Backflip / ↑ Frontflip
- Grab-Knöpfe halten: Method, Tail, Melon, Indy, vor der Landung loslassen
- Tastatur: Pfeile/WASD, Leertaste halten und loslassen, I J K L, P
- Eine Map („Gipfel Park“), 3 Geister-Bots, Highscores und Medaillen im `localStorage`

## Aufbau

| Datei | Inhalt |
|---|---|
| `js/track.js` | Die Map: Gefälle, Kicker, Rails (nur Zahlen, leicht zu ändern) |
| `js/sim.js` | Physik, Tricks, Punkte, Bots – ohne Grafik, in Node testbar |
| `js/render.js` | Szene, Kamera, Qualitätsstufen |
| `js/gfx/` | Himmel und Berge, Schnee-Shader, Wald und Park, Fahrer, Effekte, Nachbearbeitung |
| `js/main.js` | Ablauf, Bedienung, HUD, Highscores |
| `js/audio.js` | Musik und Geräusche |
| `models/` | Fahrer (`tools/build_rider.py`), Felsen und Schnee (`tools/world/rocks_snow.py`) |
| `world/` | Panorama, Bäume und Zuschauer, vorgerendert mit Blender Cycles (`tools/world/`) |
| `audio/` | Musik und Geräusche (`tools/sounds.py`) |

Sonnenstand und Himmel stehen in `tools/world/common.py` und müssen zu `js/gfx/sky.js` passen.
Die Rohdaten (Scans, Tonaufnahmen) liegen nicht im Repo.

Grafikqualität: im Menü umschaltbar. „Auto“ spart bei Ruckeln erst Effekte und dann Auflösung.
Nach Änderungen an Dateien, die offline gecacht werden, in `sw.js` die Cache-Version erhöhen.

## Herkunft

- Körper, Kleidung, Gesichter: [MakeHuman](http://www.makehumancommunity.org), CC0 (`models/LICENSE.txt`), umgebaut und umgefärbt
- Fels, Schnee, Zweige und Himmel: 3D-Scans von [Poly Haven](https://polyhaven.com), CC0
- Musik: „Black Diamond“ von withthelove, [OpenGameArt](https://opengameart.org), CC0
- Geräusche: Aufnahmen von qubodup, corsica_s und anderen auf OpenGameArt, CC0, neu gemischt
- 3D-Bibliothek: Three.js, MIT (`vendor/three.LICENSE`)
- Schrift: Barlow Condensed, OFL (`fonts/LICENSE`)
