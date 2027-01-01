# Beton King – 3D Skateboard

Läuft im Browser (Three.js, liegt in `vendor/`, kein Build nötig). Auf GitHub Pages unter `/skate/`.
Lokal braucht es einen Webserver (ES-Module), z. B. `npx http-server .`

Gemacht für Handys im Querformat; hochkant erscheint ein Hinweis zum Drehen.

- **Contest**: drei Läufe à 60 Sekunden, drei Judges, die zwei besten Läufe zählen. Sieben Rivalen, drei Stufen (Amateur, Pro, Legende), Medaillen
- **Training**: ohne Zeitlimit
- Stick links: lenken, ↑ schneller, ↓ bremsen, in der Luft ← → drehen. Der Stick löst nie einen Sprung aus.
- OLLIE halten = Schwung holen, loslassen = springen
- FLIP / GRAB / GRIND + Richtung (Stick halten oder den Finger vom Knopf wegziehen) = anderer Trick
- FLIP in der Luft noch einmal antippen = Double Kickflip, 360 Flip …
- MANUAL kurz vor der Landung hält die Combo am Leben, SPECIAL bei voller Leiste in der Luft
- Tastatur: Pfeile/WASD, Leertaste, J Flip, L Grab, I Grind, K Manual, U Special, P Pause. Gamepads gehen auch.

## Aufbau

| Datei | Inhalt |
|---|---|
| `js/park.js` | Die Map „Hafen-Plaza“: Rampen, Bowl, Rails, Kanten (nur Zahlen) |
| `js/sim.js` | Physik, Tricks, Punkte, Bot – ohne Grafik, in Node testbar |
| `js/contest.js` | Wertung, Rivalen, Rangliste – ohne Grafik |
| `js/render.js` | Szene, Kamera, Qualitätsstufen |
| `js/gfx/` | Park, Himmel, Figur (`body.js`), Bewegung (`skater.js`), Stürze (`ragdoll.js`), Effekte |
| `js/main.js` | Ablauf, Bedienung, HUD |
| `js/audio.js` | Musik und Geräusche |
| `models/` | Skater und Bewegungen (`tools/wear.py`, `tools/build_skater.py`, `tools/moves.py`) |
| `world/` | Texturen, Panorama, gebackenes Licht (`tools/bake_light.py`), Zuschauer (`tools/crowd.html`), Auswahlbilder (`tools/portraits.html`) |
| `audio/` | Musik und Geräusche (`tools/sounds.py`) |

Wer `js/park.js` ändert, muss das Licht neu backen (`tools/export_park.mjs`, dann `tools/bake_light.py`).
Die Rohdaten (Scans, Bewegungs- und Tonaufnahmen) liegen nicht im Repo.
Nach Änderungen an Dateien, die offline gecacht werden, in `sw.js` die Cache-Version erhöhen.

## Herkunft

- Körper, Kleidung, Gesichter: [MakeHuman](http://www.makehumancommunity.org), CC0 (`models/LICENSE.txt`), umgebaut und umgefärbt
- Bewegungen: [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu), frei nutzbar
- Beton, Holz, Bäume und Himmel: 3D-Scans von [Poly Haven](https://polyhaven.com), CC0
- Musik: „Fast cheerful punk rock lo-fi“ von annandistance und „Funky Hip Hop Lofi Jam“ von omfgdude, [OpenGameArt](https://opengameart.org), CC0
- Geräusche: Aufnahmen von rubberduck, AntumDeluge, qubodup und anderen auf OpenGameArt, CC0, neu gemischt
- 3D-Bibliothek: Three.js, MIT (`vendor/three.LICENSE`)
- Schrift: Barlow Condensed, OFL (`fonts/LICENSE`)
