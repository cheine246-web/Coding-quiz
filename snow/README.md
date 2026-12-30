# Gipfel King – 3D Snowboard

Läuft im Browser (Three.js, liegt in `vendor/`, kein Build nötig). Auf GitHub Pages unter `/snow/`.
Lokal braucht es einen Webserver (ES-Module), z. B. `npx http-server .`

Gemacht für Handys im Querformat; hochkant erscheint ein Hinweis zum Drehen.

- Stick links: lenken, ↑ Tempohocke, ↓ bremsen. Der Stick löst nie einen Sprung aus.
- SPRUNG rechts: halten = Schwung laden, loslassen = springen (kurz vor der blauen Kante = Perfect Pop)
- In der Luft: Stick ← → drehen; großer Knopf oder Stick kurz ↓ = Backflip, Stick kurz ↑ = Frontflip (dreht von allein zu Ende)
- Grab-Knöpfe halten: Method, Tail, Melon, Indy, vor der Landung loslassen
- Tastatur: Pfeile/WASD, Leertaste halten und loslassen (in der Luft: Backflip), I J K L, P
- Verdreht? Stick in die Gegenrichtung dreht in der Luft zurück; am Boden dreht der Knopf ZURÜCKDREHEN (Taste R) aus der Rückwärtsfahrt nach vorn
- Halfpipe: schräg die Wand hochfahren, an der blauen Kante springen, wieder in der Wand landen. Höhe gibt Punkte.
- Drei Maps: „Gipfel Park“ (Tag), „Nordlicht“ (Nacht, Mega-Kicker), beide mit Seitenwänden, und „Superpipe“ (Nacht, drei Halfpipes), wählbar im Menü oder mit `?map=park` / `night` / `pipe`
- 3 Geister-Bots, Highscores und Medaillen je Map im `localStorage`
- Mehrspieler: bis zu 4 Handys live, Raumcode oder Einladungslink

## Aufbau

| Datei | Inhalt |
|---|---|
| `js/track.js` | Die Maps: Gefälle, Kicker, Rails, Wellen, Halfpipe-Wände (nur Zahlen, leicht zu ändern) |
| `js/sim.js` | Physik, Tricks, Punkte, Bots – ohne Grafik, in Node testbar |
| `js/render.js` | Szene, Kamera, Qualitätsstufen |
| `js/gfx/` | Himmel und Berge, Schnee-Shader, Wald und Park, Fahrer, Effekte, Nachbearbeitung |
| `js/main.js` | Ablauf, Bedienung, HUD, Highscores |
| `js/audio.js` | Musik und Geräusche |
| `js/net.js` | Mehrspieler: Raum, Senden und Glätten der Positionen |
| `models/` | Fahrer (`tools/wear.py` simuliert Jacke und Hose als Stoff, `tools/bake.py` backt Falten, `tools/build_rider.py` setzt zusammen), Felsen und Schnee (`tools/world/rocks_snow.py`) |
| `world/` | Panorama, Bäume und Zuschauer, vorgerendert mit Blender Cycles (`tools/world/`) |
| `audio/` | Musik und Geräusche (`tools/sounds.py`) |

Sonnenstand und Himmel stehen in `tools/world/common.py` und müssen zu `js/gfx/sky.js` passen.
Das Nachtpanorama entsteht mit `GK_NIGHT=1 python3 pano.py …` und danach `night.py`; das Flutlicht steht in `js/gfx/light.js`.
Die Rohdaten (Scans, Tonaufnahmen) liegen nicht im Repo.

## Mehrspieler

Die Handys sprechen direkt miteinander (WebRTC). Zum Verbinden vermittelt der kostenlose öffentliche Dienst von
[PeerJS](https://peerjs.com); gelingt keine Direktverbindung, leitet dessen TURN-Server die Daten weiter.
Übertragen werden nur der eingegebene Name, die Position und die Punkte. Wer den Raum öffnet, ist Gastgeber;
verlässt er ihn, endet der Raum. Für Tests lässt sich mit `window.GK_PEER` ein eigener PeerJS-Server eintragen.

Grafikqualität: im Menü umschaltbar. „Auto“ spart bei Ruckeln erst Effekte und dann Auflösung.
Nach Änderungen an Dateien, die offline gecacht werden, in `sw.js` die Cache-Version erhöhen.

## Herkunft

- Körper, Kleidung, Gesichter: [MakeHuman](http://www.makehumancommunity.org), CC0 (`models/LICENSE.txt`), umgebaut und umgefärbt
- Fels, Schnee, Zweige und Himmel: 3D-Scans von [Poly Haven](https://polyhaven.com), CC0
- Musik: „Black Diamond“ von withthelove, [OpenGameArt](https://opengameart.org), CC0
- Geräusche: Aufnahmen von qubodup, corsica_s und anderen auf OpenGameArt, CC0, neu gemischt
- 3D-Bibliothek: Three.js, MIT (`vendor/three.LICENSE`)
- Direktverbindungen: PeerJS, MIT (`vendor/peerjs.LICENSE`)
- Schrift: Barlow Condensed, OFL (`fonts/LICENSE`)
