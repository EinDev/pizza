# Bild-, Modell- und Klangquellen – Neon-Napoli

**Klänge:** erzeugt mit **ElevenLabs** (https://elevenlabs.io, kostenpflichtiger Tarif, Dezember 2026) – Musik mit Eleven Music v2.5, alles
andere mit Sound Effects v3. **Nicht CC0:** Es gelten die Nutzungsbedingungen von ElevenLabs (Musik: https://elevenlabs.io/music-terms).
Die Dateien gehören zu diesem Spiel; wer sie einzeln oder in eigenen, vor allem verkauften Projekten verwenden will, prüft diese Bedingungen vorher.
Nachbearbeitung (numpy, ffmpeg): Schleifen mit gleicher Leistung in den Anfang geblendet, kurze Klänge am Einsatz geschnitten und ausgeblendet,
Lautstärke angeglichen, Metadaten entfernt, **OGG Vorbis** (libvorbis, Qualität 2 … 4).

| Datei | Anweisung an das Modell (gekürzt) | Fassung |
|---|---|---|
| `klaenge/musik.ogg` | Slow, dark ambient synthwave, instrumental, 80 BPM, A minor, analog pads, electric piano, muted trumpet, mandolin | 60 s, stereo, 44,1 kHz, −20 LUFS, Tiefbass −7 dB |
| `klaenge/regen.ogg` | Steady medium rain falling on wet asphalt street, soft detailed patter | 19,5 s, stereo, 44,1 kHz, −18 LUFS |
| `klaenge/stadt.ogg` | Distant big city ambience at night, low rumble of far away traffic | 23,5 s, stereo, 32 kHz, −20 LUFS |
| `klaenge/donner.ogg` | Very distant soft thunder rolling, deep low rumble slowly fading | 8 s, stereo, 32 kHz |
| `klaenge/neon.ogg` | Neon tube electrical hum, steady low buzz with faint crackle | 5,7 s, mono, 32 kHz, −26 LUFS |
| `klaenge/drohne.ogg` | Delivery drone hovering, steady smooth electric rotor whir | 5,7 s, mono, 44,1 kHz, −21 LUFS |
| `klaenge/gully.ogg` | Rainwater gurgling and trickling down a street storm drain | 7,6 s, mono, 44,1 kHz, −21 LUFS |
| `klaenge/motor-benzin.ogg` | Small petrol car driving at speed under load, engine revving at 3500 rpm (dazu die Reifen, s. u.) | 2,8 s, mono, 32 kHz, −19 LUFS |
| `klaenge/motor-diesel.ogg` | Delivery van diesel engine driving at speed under load, gritty turbo whine (dazu die Reifen) | 2,7 s, mono, 32 kHz, −19 LUFS |
| `klaenge/motor-strom.ogg` | Futuristic electric car motor whine with soft tire noise (dazu die Reifen) | 2,8 s, mono, 32 kHz, −19 LUFS |
| `klaenge/hupe.ogg` | Small Italian car horn, two short friendly honks | 0,6 s, mono, 32 kHz |
| `klaenge/schritt-1.ogg` … `schritt-4.ogg` | One single footstep, boot on wet pavement, soft thud with a small water splash | je 0,42 s, mono |
| `klaenge/tropfen-1.ogg` … `tropfen-3.ogg` | One single water drop falling into a shallow puddle, crisp plip | je 0,2 s, mono |
| `klaenge/theke.ogg` | Restaurant counter service bell, one single bright ding | 1,7 s, mono |
| `klaenge/tuer.ogg` | Old wooden shop door opening with latch click and a small brass door bell jingling | 2,2 s, mono |
| `klaenge/fanfare.ogg` | Short happy success jingle, mandolin and warm analog synth, rising notes | 3 s, stereo |

In jede Motorschleife ist ein gleichmäßiges Stück „Car tires rolling fast on wet asphalt, continuous hissing water spray“ gemischt. Die Dateien
enthalten **keine** Vorbeifahrt: Lautstärke, Richtung, Drehzahl und Doppler-Effekt entstehen im Spiel (`welt/verkehr.pizza`).

Alle Fototexturen stammen von **Poly Haven** (https://polyhaven.com) und stehen unter **CC0** (gemeinfrei, keine Namensnennung
nötig – wir nennen sie trotzdem). Geladen wurden je Material die 1k-JPEGs „Diffuse“, „nor_gl“ (Normalen im OpenGL-Sinn) und „arm“
(Umgebungsverdeckung, Rauheit, Metall). Bearbeitet mit `scripts/texturen-neon.js` (eigener Code, keine Abhängigkeiten):

- `<name>-farbe.jpg` = Diffuse × Umgebungsverdeckung (Anteil 0,7 … 0,8), bei Kante 512 per 2 × 2-Mittel verkleinert (bleibt
  kachelbar), Baseline-JPEG Qualität 88.
- `<name>-relief.jpg` = R, G aus nor_gl (Normale x, y), B = Rauheit aus arm (G-Kanal), 4:4:4-JPEG Qualität 92.

| Datei | Poly-Haven-Asset | Quelle (1k) | Lizenz | Kante Farbe / Relief |
|---|---|---|---|---|
| `asphalt-farbe.jpg`, `asphalt-relief.jpg` | Asphalt 02 (`asphalt_02`) | https://polyhaven.com/a/asphalt_02 | CC0 | 1024 / 1024 |
| `beton-farbe.jpg`, `beton-relief.jpg` | Concrete Wall 008 (`concrete_wall_008`) | https://polyhaven.com/a/concrete_wall_008 | CC0 | 1024 / 1024 |
| `ziegel-farbe.jpg`, `ziegel-relief.jpg` | Dark Brick Wall (`dark_brick_wall`) | https://polyhaven.com/a/dark_brick_wall | CC0 | 1024 / 1024 |
| `fliesen-farbe.jpg`, `fliesen-relief.jpg` | Rectangular Facade Tiles (`rectangular_facade_tiles`) | https://polyhaven.com/a/rectangular_facade_tiles | CC0 | 512 / 512 |
| `wellblech-farbe.jpg`, `wellblech-relief.jpg` | Rusty Corrugated Iron (`rusty_corrugated_iron`) | https://polyhaven.com/a/rusty_corrugated_iron | CC0 | 512 / 512 |
| `rolltor-farbe.jpg`, `rolltor-relief.jpg` | Rusty Metal Shutter (`rusty_metal_shutter`) | https://polyhaven.com/a/rusty_metal_shutter | CC0 | 512 / 512 |
| `gehweg-farbe.jpg`, `gehweg-relief.jpg` | Concrete Pavement (`concrete_pavement`) | https://polyhaven.com/a/concrete_pavement | CC0 | 1024 / 1024 |

Direkte Download-Adressen: `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/<asset>/<asset>_<diff|nor_gl|arm>_1k.jpg`.

**Selbst erzeugt** (prozedural, `scripts/texturen-neon.js`, ohne Fotos): `neon-*.png` (Neonröhren aus einer eigenen Strichschrift),
`holo-pizza.png` (Hologramm), `ziel.png` (Lieferziel), `fenster.png` (erleuchtete Fenster der Hochhäuser).

**3D-Modelle** (`modelle/`, `welt/kram.pizza`): aus dem **Furniture Kit 2.0** (2018) von **Kenney** (www.kenney.nl),
https://kenney.nl/assets/furniture-kit, Lizenz **CC0 1.0** (http://creativecommons.org/publicdomain/zero/1.0/, laut `License.txt`
im Paket; Nennung nicht nötig, wir nennen ihn trotzdem). Aus dem Paketordner `Models/GLTF format/`; Bearbeitung: nur umbenannt
(Kleinbuchstaben, PROJEKTE.md §1.3), Inhalt byte-gleich. Größe und Nässe stellt das Programm ein (`setzeGroesse`, `setzeNass`).

| Datei | Original im Paket | Quelle | Lizenz | Bearbeitung |
|---|---|---|---|---|
| `modelle/auto-flitzer.glb`, `auto-strom.glb`, `auto-lieferwagen.glb` | – | selbst gebaut: `scripts/autos-neon.js` (eigener Code, keine Vorlagen) | wie dieses Projekt | – |
| `modelle/muelltonne.glb` | `trashcan.glb` | https://kenney.nl/assets/furniture-kit | CC0 | umbenannt |
| `modelle/schachtel-zu.glb` | `cardboardBoxClosed.glb` | https://kenney.nl/assets/furniture-kit | CC0 | umbenannt |
| `modelle/schachtel-auf.glb` | `cardboardBoxOpen.glb` | https://kenney.nl/assets/furniture-kit | CC0 | umbenannt |
