# Was kommt neu aus dem Ofen – Release-Notizen

Alle Änderungen der Sprache pizza, neueste zuerst. Verbindlich bleiben `SPEC.md` und `KLAERUNGEN.md`; die K-Nummern verweisen
dorthin.

> **Versionsnummern:** „pizza 3.x“ ist die Sprache samt Werkzeugen (Interpreter, Compiler pizzaiolo, Laufzeit, `pizza-host`,
> Playground). Unabhängig davon zählen weiter: „Theke v3 … v8“ (Ausbaustufen des UI-Frameworks), HOST-ABI (seit 3.2 **v2**),
> Theke-Protokoll `v: 1`, Kartonformat `pkarton/1`, Projektdatei `"pizza": 1`, Teigling-Format v1, Bildpaket v1 (mit Abschnitten)
> und das Vorrats-Format `{"v":1,…}`.

---

## pizza 3.2 (Vorschau, Stand 2026-10-25)

> Aus einer Datei wird eine ganze Küche: Rezepte bestellen einander, Bilder, Modelle und Klänge kommen vorgebacken aus der Kiste,
> und der Herd wird eine kleine Unity – mit Physik, Figuren, Schatten, Wasser, Gras im Wind und Raumklang.

**Versionsnummer:** 3.2 nach dem bisherigen Schema (neue Sprachmittel, inkompatible Änderungen nur an Formaten und Hosts → kleine
Versionsstufe). Die Kennungen im Code (`--version`, `PizzaLang.version`, Crates, Logos) stehen noch auf 3.1.0 und werden bei der
Veröffentlichung in einem Schritt umgestellt (wie beim Wechsel auf 3.1).

### Neu – Beispiel „MeowQueens“

- Katzenrätsel für dich allein oder ein ganzes Rudel (`#app=beispiel/meowqueens`): Bretter von 6 × 6 bis 12 × 12 in vier Stufen mit
  eindeutiger Lösung, Hinweise mit Begründung, Klänge, Räume zum Mitspielen, Zuschauen und Plaudern, eigene Telefon-Ansicht.

### Neu – Herd: Große Bilder nebenbei laden (K-223)

- `Bildchen.laden("bild.jpg", nebenbei: ja)` hält das Spiel nicht an; `fertig()` sagt, wann das Bild da ist.
- Die 64 MB gelten jetzt für zugleich geladene Bilder, nicht mehr für das ganze Projekt. Mit `entlade()` ist Platz für das nächste.
- Projekte dürfen 200 Dateien und 20 MB groß sein (bisher 100 und 8).

### Besser – Bilder und Modelle liegen klein im Programm (K-221, K-223)

- Bilder liegen als PNG oder JPEG im Programm, Modelle gepackt. EXE, APK und Modul werden kleiner und brauchen im Betrieb weniger Speicher. Neu gebaute Programme brauchen den passenden Host.

### Neu – Herd: Bilder weich vergrößern, ausschneiden und malen lassen (K-222)

- `Bild` kennt `glatt`, `ausschnitt`, `maske` mit `stand` und `saum` sowie `tusche`. Damit zeichnet sich ein Bild Strich für Strich, Farbe läuft ein, eine Blende wischt weich.

### Besser – Herd: Große Bilder und Modelle brauchen beim Laden viel weniger Speicher (K-220)

- Bisher lag alles bis zu viermal zugleich im Speicher. Ein Modell mit 37 MiB Bildern kostet beim Laden jetzt rund 76 statt 238 MiB.

### Neu – Herd: Bilder und Modelle freigeben (K-219)

- `bildchen.entlade()` und `modell.entlade()` geben den Speicher wieder her, etwa nach einem Vorspann. Mit `laden()` kommen sie zurück.

### Behoben – Android: Knacken nach sehr kurzer Pause

- Kam eine App genau in dem Augenblick zurück, in dem ihr Tonausgang zuging, war ein Knacken zu hören.

### Neu – Herd: Zoomen mit zwei Fingern (K-210)

- Zwei Finger auf- und zuziehen kommt im Playground, in der Android-App und im Fenster unter Windows und Linux als `herd.mausrad()` an, mit der Maus in der Mitte der Finger.
  Dabei klickt und zieht kein Finger. Bisher zählte jeder weitere Finger als Maustaste.

### Neu – Herd: Spielfeld ohne Ränder (K-212)

- **`neu Herd(…, fuellen: ja)`**: Das Spielfeld wächst mit dem Fenster, die angegebene Fläche bleibt ganz sichtbar. `breite()`/`hoehe()` liefern die aktuelle Größe.

### Neu – Herd: Schilder über 3D-Teilen (K-211)

- **`Peilung`** an einem 3D-Teil sagt, wo es im Spielfeld liegt (`bildX`, `bildY`), wie weit weg (`tiefe`) und ob es im Bild ist (`imBild`). Damit folgen Schilder,
  Sprechblasen und Lebensbalken einem 3D-Teil.

### Neu – Herd: flache Flächen und flüssigere Handys (K-213, K-214)

- **`Belag(modell: "flach")`** zeichnet Farbe oder Bild nur mit Umgebung und Sonne, ohne Schatten, Glanz und Punktlichter. Für Zeichenstile und große Flächen; auf Handys
  viel schneller als volles Licht.
- **Handys:** Ruckelt es, sinkt die Auflösung der 3D-Szene jetzt auch ohne `Stimmung`; Text und 2D bleiben scharf. Solche Szenen beginnen in voller Auflösung. Szenen ohne
  Schatten tasten keine Schattenkarte mehr ab, und ohne Punktlichter nehmen matte Flächen (`glanz: 0`) den schnellen Weg von selbst.

### Neu – Die Spielschleife räumt auf (K-218)

- Spiele mit `backe` geben im Wasm-Motor, in heruntergeladenen Programmen und Apps unbenutzte Werte wieder frei. Der Kühlschrank wird nur noch voll, wenn das Programm so viel
  wirklich festhält. Abschalten: `"aufraeumen": false` in `pizza.json`.

### Behoben – Spiele laufen länger (K-215)

- `für (x : liste)` und `Mathe.max`/`min` belegen im Wasm-Motor und in heruntergeladenen Programmen keinen bleibenden Speicher mehr. Ein Spiel mit 60 Takten je Sekunde
  füllte damit in Stunden seinen Speicher.

### Neu – Theke v9: Stimmung und Feinschliff (K-208, K-209)

- **`stil("stimmung", "nacht")`** gibt dem ganzen Fenster eine eigene Farbwelt (auch `"hell"` und `"dunkel"`), egal wie das Gerät eingestellt ist.
- **`stil("rundung", px)`** rundet Kästen, Knöpfe und Spielbretter; **`zeichenart: "leise"`** zeichnet ein Zeichen im `Raster` kleiner und blasser.
- **MeowQueens** trägt damit sein Nachtkleid: ruhigere Pfoten, rundes Brett, Plaketten für Zeit und Katzen, gleich breite Knöpfe am Telefon.
- Beim Öffnen eines Fensters liegt kein Fokusring mehr auf dem ersten Knopf; er erscheint mit der ersten Taste.

### Neu – Theke v8: Bretter, Dialoge, Vollbild (K-193 … K-199)

- **`Raster`:** Spielbretter bis 64 × 64 mit Zeichen, Farben, Gruppenlinien, Rahmen und Ecken je Zelle. Klick, Ziehen, Überfahren und Pfeiltasten kommen als
  Zeile und Spalte an; gezeichnet werden nur geänderte Zellen. Mit Maus, Stift, Finger und Tastatur spielbar, vorlesbar für Screenreader.
- **`Dialog`** in der Mitte, als Blatt von unten oder als kleines Aufklappfeld; **`Ueberzug`** legt eine Zutat mittig über eine andere.
- **Felder:** `Auswahl` als Aufklappliste, `Eingabe` mit `maxlaenge` und `nurlesen`, `aktiv` auch an `Eingabe` und `Haken`.
- **Tastenkürzel:** `neu Tastatur(fn, kuerzel: ja)` meldet `Strg+z`, `Strg+Umschalt+z`, `Alt+x`.
- **Stile:** Farben als `#rrggbb`, `hoechsthoehe`, `rollen` (bleibt am Ende stehen) und `anteil`; `Reihe(…, umbruch: ja)` für schmale Fenster.
- **Fenster:** `theke.fensterBreite()`, `fensterHoehe()`, `beiGroesse(fn)`, `vollbild(ja)`, `kannVollbild()` – im Browser und unter Windows und Linux.
- **Beispiel „Lichter aus“** zeigt Raster, Dialog und Kürzel. Fehlertexte zu Stilen und Farben nennen die neuen Namen.

### Neu – Stammtisch: Räume für mehrere Gäste (K-200 … K-204)

- **`neu Stammtisch(bereich)`** bringt mehrere Geräte in einen Raum mit vierstelligem Code: gemeinsamer Zustand (`lege`, `legeAlle`, `legeWennFrei`, `entferne`, `hole`),
  Nachrichten (`sende`), Gästeliste mit Profilen und Zuschauern. Der Dienst ordnet alle Änderungen, eigene wirken sofort (SPEC §19).
- **Verbindungsabbrüche** übersteht das Programm von selbst: gleicher Platz, inzwischen Geschriebenes wird nachgereicht, auch nach einem Neustart des Dienstes.
- Geht im Playground, im App-Link und im heruntergeladenen Programm (Windows, Linux; Android noch nicht). Getter sind bindbar, am Herd laufen die Rückrufe vor jedem Takt.
- Beispiel „Einkaufsliste“. Betrieb: WebSocket `/api/stammtisch` am Dienst `durchreiche`, neue Variablen `STAMMTISCH_*` (README). Neue Importgruppe `stammtisch`,
  neue Warnung `W0105`.

### Neu – App-Links mit Werten (K-205 … K-207)

- **`Link`:** Ein App-Link kann Werte tragen, etwa `#app=<id>&raum=ABCD`. `Link.wert("raum")` und `Link.werte()` lesen sie, `Link.mit(speisekarte)` liefert die Adresse zum Einladen, `Link.setze(speisekarte)` ändert die Adresse ohne Neuladen.
- **Feste Adressen für Beispiele:** `#app=beispiel/<id>` startet ein mitgeliefertes Programm im Vollbild, `#h=beispiel/<id>` öffnet es im Playground. „App-Link kopieren“ steht im Projektmenü und in der Befehlspalette.
- **HOST-ABI:** neue Importgruppe `link` (`link_lies`, `link_setze`); EXE und Android haben keine Adresse.

### Neu – Android-Apps (K-189 … K-192)

- **Android-App herunterladen:** „Als Programm herunterladen“ baut neben Windows und Linux jetzt auch eine Android-App (`.apk`, ab Android 8.0) – ganz im Browser, auf Android-Handys vorgewählt. Name und Symbol sind frei wählbar und bleiben am Projekt gespeichert. Ein neuer Download desselben Projekts aktualisiert die installierte App, ihre Vorratskammern bleiben – auch wenn die Uhr des Rechners inzwischen zurückgestellt wurde.
- **Schutz vor Verwechslung:** Ein geteiltes Projekt wird immer eine eigene App, auch wenn es so heißt wie eine von dir. Soll ein Projekt eine andere App ersetzen, fragt der Dialog vorher nach.
- **Signaturschlüssel:** Der Browser erzeugt den Schlüssel selbst und unterschreibt die App damit (APK Signature Scheme v2 und v3); der Schlüssel verlässt ihn nicht. Der Dialog sichert ihn in eine Datei und lädt ihn wieder, damit sich Apps auch aus einem anderen Browser aktualisieren lassen. Ist der Browser zu alt, sagt es der Dialog vor dem Download.
- **Konsole:** Konsolenprogramme laufen in echten Android-Bedienelementen, mit Farben wie im Playground, Zustandsanzeige, „Nochmal“, „Alles kopieren“, „Leeren“, Eingabezeile mit Verlauf und „Ende“ für das Ende der Eingabe. Aufgehoben werden die letzten 5000 Zeilen (höchstens 256 KB). Drehen, Schriftgröße und Hell/Dunkel übersteht ein laufendes Programm.
- **Herd-Spiele laufen nativ:** gezeichnet mit Vulkan, sonst mit OpenGL ES 3. Die Auflösung der 3D-Szene passt sich der Bildrate an, 2D und Text bleiben scharf. Programme mit `herd.mausFangen()` bekommen die Handy-Steuerung des Playgrounds; ohne sie zählen alle Finger als Maus, auch für `mausDX()` und `mausDY()`. Maus und Tastatur funktionieren wie am Rechner.
- **Ton:** `Klang` spielt über AAudio, gemischt im Echtzeit-Faden des Geräts. Ist die App verdeckt, hält der Ton an und läuft danach weiter; ein Wechsel des Ausgabegeräts oder ein Anruf stört das Programm nicht.
- **Theke:** Programme mit `theke` laufen in der WebView des Systems, ohne Netz- und Dateizugriff. Die Zurück-Geste schließt das Fenster oder gehört mit `theke.beiZurueck` dem Programm; Verweise öffnen den Browser, `Zwischenablage.lege` kopiert; fehlt die WebView oder stürzt sie ab, steht eine verständliche Meldung in der Konsole (Exit-Code 2).
- **Bau und Prüfung:** `host/baue-ziele.sh` und das Docker-Image bauen die Vorlage für arm64-v8a, armeabi-v7a und x86_64 mit; ohne Android-SDK entfällt nur dieses Ziel. nginx schickt die 18,8 MB große Vorlage vorgepackt mit rund 8,6 MB. Ein neuer CI-Job installiert und bedient Konsole, Herd und Theke auf einem Emulator. `cargo audit`, CodeQL und Dependabot erfassen auch `host/android`.
- **Vorhandene App weiterführen:** `pizza.json` kennt unter `android` Paketname, Version, Symbol und Name; der Dialog nimmt vorhandene Schlüssel (`.p12`) an, und Daten der früheren App landen beim ersten Start in einer Vorratskammer (K-189, K-190).
- **Fehler melden:** Langer Druck auf das App-Symbol → „Fehler melden“ packt eine Datei, mit der sich der Lauf woanders genau wiederholen lässt. Verschickt wird nichts von selbst; `"fehlerbericht": false` schaltet es ab (K-191).
- **`pizza-host --aufzeichnung=datei` und `--abspielen=datei`:** einen Lauf mitschreiben und exakt wiederholen (K-191).

### Neu – Projekte und Mehrdatei-Programme (PROJEKTE.md, K-138 … K-147)

- **Projekte als Ordner:** Ein Programm ist ein Ordner mit einer Hauptdatei (`hauptgang.pizza` oder `"hauptdatei"` in der
  optionalen Projektdatei `pizza.json` mit `name`, `beschreibung` und Standard-`args`). Überall – API, CLI, Playground, ZIP,
  Teilen, `.pkarton`, EXE – reist dieselbe Dateisammlung `{ pfad → Inhalt }` (K-138).
- **`bestellt "rezepte/teig.pizza";`** holt weitere Rezepte ins Programm: alle erreichbaren Dateien in fester Ladereihenfolge,
  ein gemeinsamer Namensraum, `geheimrezept` bleibt in seiner Datei. Kreise, doppelte Namen, fehlende Dateien und `hauptgang`
  außerhalb der Hauptdatei sind klare Ladefehler (P0014 … P0019), bevor etwas läuft; Laden kostet keine Schritte (K-139, K-140).
- **Fehlerorte mit Datei:** Fehler, Warnungen und Ananas nennen `datei: zeile:spalte`; der Playground springt in die richtige
  Datei (K-141).
- **`Kiste`:** lesender Zugriff auf die Dateien des eigenen Projekts – `Kiste.text(pfad)`, `zeilen`, `gibts`, `liste` (K-146).
- **`Bildchen.laden("bilder/kachel.png")`:** PNG und JPEG aus dem Projekt als Herd-Texturen. Der **Vorbacker** (`herd/teigling`,
  nativ und als `teigling.wasm` bitgleich) macht daraus beim Packen einen **Teigling** mit fertiger Mip-Kette; Ergebnisse werden
  zwischengespeichert, die Teigmenge ist auf 64 MB begrenzt (P0020, K-145, K-147). Glut zeichnet sie beim Vergrößern scharf und
  beim Verkleinern weich – nativ und im Browser.
- **Wasm und nativer Host** übersetzen und packen ganze Projekte; Kiste-Daten und Teiglinge liegen im Datensegment des `.pkarton`,
  eine EXE enthält damit das ganze Projekt. **HOST-ABI v2** in allen Hosts (Ortsangaben mit Datei, Küchenbericht, Standard-Argumente
  im Modul).
- **Playground-Projekte (K-142):** Projekte liegen in IndexedDB (ohne IndexedDB nur im Speicher, mit Hinweis-Banner), ein Projekt je
  Fenster, Dateibaum mit Ordnern, Tabs je Datei, wählbare Hauptdatei, Bildvorschau, Projektmenü (umbenennen, duplizieren, löschen,
  Papierkorb), ZIP-Export und -Import. Alte Tabs werden beim ersten Start zu Ein-Datei-Projekten.
- **Teilen mit Versionen – die „Durchreiche“ (K-143):** eigener kleiner Teilen-Dienst statt Hastebin und Redis. Ein Link kann neue
  Versionen bekommen (ohne Zusatz die neueste, mit `@n` eine feste), ändern darf nur, wer den Bearbeitungsschlüssel hat; Dateien
  liegen einmal je Inhalt (SHA-256). App-Links mit `@n`, EXE direkt aus dem Projekt. Grenzen und Aufbewahrung sind per Umgebung
  einstellbar (`/api/konfig`).
- **Beispiele als Ordner (K-144):** alle Beispiele sind Projektordner mit `pruefung/` (erwartete Ausgabe, Eingaben, Ereignisse);
  die Doku zeigt Mehrdatei-Blöcke und hat das Kapitel „Projekte und Dateien“. Teigball, Teigfänger und Steuerung laden ihre Bilder
  jetzt aus PNG-/JPEG-Dateien, das Pizza-Imperium ist auf mehrere Dateien verteilt (`zustand.pizza`, `theke/…`, `modell/…`).

### Neu – Herd (Spiele-Engine, Importgruppe `herd`, HERD.md)

- **Der Herd:** Teile mit Komponenten, fester Takt, Eingabe als Zustand, 2D und 3D in einem Programm; nativ (winit + wgpu) und
  im Browser (WebGPU, Rückfall WebGL2), Kern bitgleich, in den Tests mit `.herd-erwartet` (K-130 … K-136).
- **Ausbau H-K0 … H-K13:** Feldtypen `teil-liste`/`zahl-liste`, Lesefelder und Nachlauf (K-149); `Linie`, `Rahmen` (9-Slice),
  `Vieleck`, `Funken` (3D-Teilchen), `Belag` (geteiltes Material), `Gleiten` und `Ablauf` (Tweens, Keyframes), `Blick` und `Leine`
  (Kameras), `Fuehler` (Kollider mit betreten/verlassen, K-150), `Wucht` (2D-Physik), `Vorlage` (Prefab), `Kulisse` (Szenenwechsel),
  `Gelaende` (Höhenkarte), `Fliesen` (Kachelkarten), `Himmelszelt` (Skybox), die UI-Bausteine `Taster`, `Leiste`, `Regler` und
  `Tafel` mit Maus im Kern (K-151) sowie `Kniff`: eigene pizza-Klassen als Komponente mit `start`, `takt`, `beimBetreten` … (K-152).
- **Grafik:** viele Lichter (Clustered Forward) und Spot-Licht, `Stimmung` (HDR, Bloom, ACES, Höhennebel, `strahlen`), Material
  (Relief, Kachelung, PBR, Nässe), Spiegelung nasser Böden, Regen (gestreckte Tropfen, Aufschläge, Pfützenringe) und ein
  Bindungswächter für die Shader (H-K15).
- **Engine fertig – Stufenplan H-K15 … H-K28 (HERD.md §13):** alles Folgende läuft im Browser und in der EXE gleich, der Kern
  bitgleich, die Vorbacker nativ = Wasm bitgleich.
- **Modelle aus glTF (H-K16, K-161):** `Modell.laden("modelle/x.glb")` liest GLB und glTF samt Bildern, `herd.modell(…)` baut daraus
  die Teile-Hierarchie, `Etikett` und `finde` holen benannte Knoten. Der Vorbacker backt beim Packen einen Modellteig; Modelle zählen
  zur Teigmenge. Beispiel „Pizzeria“.
- **3D-Physik `Schwung` (H-K17, K-162):** starre Körper mit gedrehten Kästen, Kugeln, Kapseln, Netzen und Gelände, Reibung,
  Abprall und Schlafen; Beispiel „Kistenturm“.
- **Schatten für alle Lichter (H-K18, K-160):** Würfelschatten für Punktlichter, Spot-Schatten, Sonnen-Kaskaden bis weit in die Tiefe,
  weiche Filter und ein Schatten-Budget (`schattenGuete`, `schattenWeich`, `kaskaden`); Beispiel „Laternengasse“.
- **`Figur` und `Strahl` (H-K20, K-165):** Figur-Steuerung mit aufrechter Kapsel (Stufen, Hänge, Wände und Decken) sowie Strahl- und
  Höhenabfrage als sofort gültige Lesefelder.
- **Volles Spiegelbild (H-K21):** `spiegelGuete: "voll"` zeigt alle Lichter, Schatten, Glas und Funken auch im Spiegel.
- **Bildschirmraum (H-K24):** Verdeckung (SSAO) und Bildraum-Spiegelung (SSR) an der `Stimmung`.
- **Funken-Aufprall (H-K25, K-167):** `kollision` (Boden oder Welt), `aufprall` (vergehen, abprallen, liegen) und Spritzer – Regen
  endet auf Dächern und Gehwegen statt im Boden.
- **Belag-Karten (H-K26):** Normal-, Stoff- (Verdeckung, Rauheit, Metall) und Leucht-Karte, Ausschnitt, Alpha-Schwelle und
  `beidseitig`; Beispiel „Werkstatt“ (Poly Haven, CC0).
- **Animationen und Haut (H-K23a, H-K23b):** `Puppe` spielt die Animationen eines Modells ab und blendet zwischen ihnen über, die
  Gelenke sind gewöhnliche Teile. Modelle mit Skelett und Haut (glTF `skins`) verformen sich nach ihren Gelenk-Teilen – auf der
  Grafikkarte, auch in Schatten, Spiegelung und Bildschirmraum; Beispiel „Tanzfiguren“ (Kenney Mini Characters, CC0).
- **`Wind` und `Streu` (H-K27, K-168):** Gras, Blumen und Steine als Streu-Instanzen, die sich im Vertex-Shader im Wind wiegen;
  je Bild nur die sichtbaren Zellen. Beispiel „Wiese“ mit 50 000 Halmen.
- **Wasser (H-K28, K-169):** `Wasser`-Flächen mit Gerstner-Wellen (Richtung aus dem `Wind`), Brechung und Tiefenfärbung, Schaum an
  Ufern und Kämmen und Spiegelung (planar bzw. Himmel) – in Browser und EXE gleich; `Schwung.auftrieb` lässt Kisten und Boote
  schwimmen und schaukeln, `messHoehe` liest die Wellenhöhe. Beispiel „Hafen“.
- **Klang (H-K14, K-153):** eigene Importgruppe `klang` mit `Klang.ton`, `rauschen`, `stille`, `noten`, Hüllkurve, Filtern, Mischen
  und Schleifen; `k.spiele()` liefert eine Spur mit Lautstärke, Tonhöhe, Panorama und Lage im Raum (Hörer = Kamera). Die Erzeugung
  ist nativ und in Wasm bitgleich. Abgespielt wird über WebAudio bzw. waveOut/ALSA, ohne Gerät bleibt es stumm; getestet wird mit
  `.klang-erwartet`.
- **Klänge aus Dateien (H-K19a, H-K19b, K-163):** `Klang.laden("klaenge/x.ogg")` für WAV, FLAC und OGG Vorbis – eigene Dekoder im
  Vorbacker (bitgleich nativ = `teigling.wasm`), die Klangmenge ist auf 64 MB begrenzt (P0021). Beispiel „Geräuschkiste“.
- **Raumklang `Schall` (H-K22, K-164):** ein Klang am Teil (neuer Feldtyp `klang`) folgt dessen Lage von selbst; gehört wird an der
  aktiven Kamera bzw. am Blick, Pegel und Panorama rechnet der Herd (gerastet, in allen Motoren gleich) und meldet sie als
  Klang-Ereignis `raum`. Beispiel Brunnenplatz.
- **Doppler-Effekt (`Schall.doppler`, K-170):** heranfahrend höher, wegfahrend tiefer – gerechnet aus der Bewegung von Teil und Kamera, nicht
  aus der Aufnahme. 0 = aus (Standard), 1 = wie in echt, mehr übertreibt. In Neon-Napoli fahren damit Autos vorbei.
  Eine mitfahrende Kamera hört den eigenen Motor unverändert, ein Kamerawechsel verstellt keine Tonhöhe.
- **Eingabe:** Mausfang (Pointer Lock) mit relativer Bewegung, Mausrad und Modifikatortasten (K-155) – Steuerung wie in einem
  Ego-Shooter. Im Browser kommt die Mausbewegung aus `pointerrawupdate`, der Mausblick wackelt nicht mehr.
- **Gleichmäßige Bilder:** VSync (Fifo), Pipelines vorab, Takt-Uhr ab dem ersten gezeigten Bild; im Browser kommt der Takt zum
  fälligen Zeitpunkt, statt zu ruckeln.
- **Neue Beispiele**, u. a. Neon-Napoli (begehbares 3D-Spiel im Regen, mit Klangkulisse), Klavier, Lichterfest, Neonschild, Hügel,
  Weite Welt, Kulissen, Kniffe, Pizzeria, Kistenturm, Laternengasse, Werkstatt, Tanzfiguren, Geräuschkiste, Brunnenplatz, Wiese
  und Hafen (Hafenbecken am Abend mit schwimmenden Booten und Kisten).
- **Neon-Napoli aufgerüstet:** Schatten aller Laternen, volles Spiegelbild, der Bote läuft als `Figur` gegen echte Mauern, Modelle,
  Regen trifft Gehweg und Dächer, Verdeckung und Bildraum-Spiegelung, Geräusche aus Dateien und Raumklang an Schildern und Drohnen.

### Neu – Sprache und Bibliothek

- **`Uhr.zone()`:** Versatz der Ortszeit zu UTC als Dauer, Sommerzeit inklusive; im Test fest über `optionen.zone` bzw.
  `--zone=N`. Die Pizza-Uhr läuft synchron zur echten Uhrzeit (K-154).
- **Pizza-Imperium, Pakete 5 und 6:** Nonnas Katze, Pizza-Wettbewerb, Sammelalbum, Banca di Napoli und Erfolge der Bereiche.

### Geändert

- **Programm-Dialog:** Wer ihn während des Bauens schließt und wieder öffnet, sieht den laufenden Fortschritt; ein Fehler erscheint auch bei geschlossenem Dialog.
- **Glut:** Die Ecken flacher Formen und Teilchen werden gerechnet statt aus einem Feld gelesen, damit sie auch mit dem OpenGL-ES-Übersetzer des Android-Emulators erscheinen. Die Bilder bleiben gleich.
- **HOST-ABI v1 → v2** (K-141): Ein v2-Host lehnt v1-Module mit klarer Meldung ab – `.pkarton` und EXEs bitte neu bauen.
- **Beispiel-Manifeste** listen Ordner und Dateien statt einzelner `.pizza`-Dateien; der Übergangsleser für das alte Format ist
  entfernt (keine Rückwärtskompatibilität, ARCHITEKTUR §3).
- **Alte Teilen-Links** (Hastebin) werden ignoriert; Hastebin und Redis sind aus `compose.yaml` entfernt, an ihre Stelle tritt die
  Durchreiche.
- **Interpreter-Quellen** liegen jetzt als Module unter `site/js/pizza/`; `site/js/pizza.js` wird daraus gebaut
  (`node scripts/baue-pizza.js`).
- **Teigmenge 64 MB statt 32 MB** (Nutzerentscheidung, K-145); Modelle zählen mit, Klänge haben eine eigene Klangmenge.
- **Compiler (Wasm/EXE):** Eine Neudeklaration mit anderem Typ im selben Scope (z. B. ein Parameter `Modell boot` und darin
  `Teil boot = herd.modell(boot, …)`) ist wie im Interpreter eine neue Bindung, statt mit „wird im selben Scope mit anderem Typ neu
  deklariert“ abgelehnt zu werden.
- **Kühlschrank bei Speicherdruck:** Gibt der Rechner für einen großen Text keinen Speicher mehr her, wirft die Wasm-Laufzeit die
  fangbare `LaufzeitAnanas` „Der Kühlschrank ist voll“ statt „Interner Fehler im Ofen“ (K-014, Abnahme PZ).

### Neu – Formulare, JSON und Zwischenablage (2026-12-23)
- **`Json.lies(text)`** macht aus JSON Speisekarten, Bleche, Texte, Zahlen, `ja`/`nein` und `karton`. Ungültiger Text →
  `LaufzeitAnanas: Das ist kein gültiges JSON (Zeichen n).` (K-188)
- **`Json.schreibe(wert, einzug: 0)`** macht daraus wieder JSON, mit `einzug` 1 bis 8 lesbar eingerückt. Was JSON nicht kennt, wird
  mit Ort abgelehnt, z. B. `(bei faelle[2].datum)`. Beides gleich in Browser, Kommandozeile und nativem Programm.
- **Datumsfeld:** `neu Eingabe(art: "datum", min: …, max: …)` zeigt den Kalender der Plattform; `wert()` ist immer `JJJJ-MM-TT` oder
  leer, ohne Verschiebung durch Zeitzonen (K-183).
- **Zahlentastatur:** `art: "zahl"` und `"ganzzahl"` holen am Handy die passende Tastatur; der Text kommt unverändert an (K-183).
- **`Verweis(text, url)`** öffnet eine https-Adresse im Browser, das Programm läuft weiter (K-184).
- **`zeigeDich()`** rollt eine Zutat ins Bild und setzt die Schreibmarke ins Feld; neue Stile `stil("schrift", "fett")` und
  `stil("hintergrund", …)` (K-185).
- **`theke.beiZurueck(fn)`** für die Zurück-Taste unter Android (K-186).
- Beispiel „Bestellformular“ zeigt Datum, Zahlenfeld, Kopieren, Verweis und `zeigeDich`.
- **`Zwischenablage.lege(text)`** kopiert Text in die Zwischenablage (`ja` = kopiert, sonst `nein`) – im Playground, im App-Link
  und in der EXE. Lesen kann ein Programm sie nicht. Neue Importgruppe `zwischenablage` für `pizza-host` (K-187).
- Kopieren-Knöpfe des Playgrounds funktionieren auch in Browsern ohne `navigator.clipboard`.

### Geändert – Regeln und Kleinigkeiten nach der Fehlersuche (2026-12-23)

- **Doppelte Namen sind ein klarer Fehler (P0016, K-177):** Zwei Klassen, Rezepturen oder `quattrostagioni` gleichen Namens in
  einer Datei, doppelte Felder, doppelte `quattrostagioni`-Werte und zwei Methoden, Konstruktoren oder Funktionen mit gleich vielen
  Parametern werden vor dem Start gemeldet. Bisher galt still eine davon.
- **Funktionen brauchen einen Rumpf (K-177):** `leer f();` ist ein Syntaxfehler; `;` statt Rumpf gibt es nur für Rohling- und
  Rezeptur-Methoden.
- **`unten(…)` auf jedem Weg oder gar nicht (P0022, K-178):** Ruft ein Konstruktor `unten(…)` nur in manchen Zweigen, in einer
  Schleife oder zweimal auf, meldet pizza das vor dem Start, statt die Basisklasse mehrfach oder gar nicht zu backen.
- **Dauer als Schlüssel (K-179):** Gleiche Dauern sind derselbe Schlüssel einer Speisekarte: `m.lege(5s, 1); m.hole(5000ms)`
  findet den Eintrag. Die Zahl `5000` bleibt ein anderer Schlüssel.
- **`@Kühlschrank` (K-180):** Ein unbekannter Parametername oder ein fehlendes Argument wirft jetzt auch dann, wenn das Ergebnis
  schon im Kühlschrank liegt.
- **`wennDa` ohne Funktion (K-180)** wirft sofort eine `TypAnanas`, egal ob schon geliefert wurde; `wennDa(karton)` meldet keinen
  Rückruf mehr ab.
- **`Uhr.vorspulen` (K-180)** über 2^53 ms hinaus wirft `RechenAnanas: So weit lässt sich die Uhr nicht vorspulen.`
- **Endlose Rekursion über Felder und Konstruktoren (K-180)** endet auch im Browser mit der fangbaren Stapelüberlauf-Ananas;
  Feld-Initialisierer zählen dafür je Klasse eine Ebene.
- **Klang ohne Herd-Fenster (K-181):** Nach `herd.schliesse()` (oder dem X) läuft die Klangzeit mit der Uhr des Programms weiter.
  Ein danach gespielter Klang endet jetzt, statt für immer `laeuft()` = ja zu melden; das nächste `backe` zählt ohne Sprung weiter.
- **Theke im eigenen Fenster (EXE/Linux, K-182):** Was während eines langsamen Rückrufs getippt wird, geht nicht mehr verloren, auch
  wenn das Programm das Feld inzwischen ändert. Nach dem X bleibt das Fenster zu, auch wenn der laufende Rückruf `zeige()` ruft.
- **Stapelüberlauf im nativen Host:** Läuft der Stapel des Hosts über, steht dort jetzt „Zu viele Pizzen übereinander
  (Stapelüberlauf).“ statt „Interner Fehler im Ofen.“
- **Wasm-Motor:** Speisekarten mit vielen Zahlen als Schlüssel sind deutlich schneller.
- **Theke, dunkle Farbwelt:** Die Schrift auf roten (`tomate`) und grünen (`basilikum`) Knöpfen ist besser lesbar: Beide Farben
  sind etwas dunkler, der Kontrast liegt überall bei mindestens 4,5:1, auch beim Zeigen und Drücken.
- **Pizza-Imperium:** In „Nonna im Urlaub“ wirkt wirklich kein Geheimrezept, auch nicht beim Start: Sparstrumpf, Erbstück und
  Gedächtnis setzen aus und helfen ab der nächsten Neueröffnung wieder.

### Behoben – große Fehlersuche (2026-12-23)

Rund 260 Grenzfälle, gefunden durch gezieltes Suchen in allen Teilen und einzeln nachgestellt (K-171 … K-176, Nachträge an K-005 … K-162).

#### Sprache

- **`rand` verliert keinen Rückgabewert mehr:** Ruft ein `rand`-Block eine Funktion mit eigenem `serviere (…)` auf (z. B. zum Aufräumen), kam statt des Werts aus `probier`/`verbrannt` still `karton` zurück.
- **Fehlendes `;` nach `paket`/`import`** ist jetzt P0001 am Zeilenende; vorher verschwand die nächste Anweisung ohne Meldung. Nach `paket`/`import` steht nur noch ein Pfad (`a.b.c`, bei `import` auch `a.b.*`). `serviere` direkt vor `}` meldet ebenfalls das fehlende `;`.
- **Interpreter, Wasm und Host wieder gleich:** Felder, die mit anderem Typ neu deklariert sind; oberste Funktionen ohne Rumpf (`RohlingAnanas` beim Aufruf); doppelte Wertnamen in `quattrostagioni` (der erste gilt); zwei Klassen gleichen Namens in einer Datei (die letzte gilt, geprüft wird jede für sich).
- **Fehlerzeilen:** Scheitert eine Schleifenbedingung nach dem ersten Durchlauf oder der Rest eines Ausdrucks hinter einem `ofen`-/`wähle`-Block, nennt die Meldung die Schleife bzw. die umgebende Anweisung statt der letzten Zeile im Block.
- **Klare Startfehler statt interner Fehler:** Rezepturen, die im Kreis erben (P0010); eine Klasse und danach eine Rezeptur oder `quattrostagioni` mit demselben Namen (P0016).
- `gebacken`: Eine an der Typprüfung gescheiterte Zuweisung verbraucht die eine erlaubte nicht mehr.
- Zerlegte Umlaute (z. B. aus einer PDF kopiert) werden in Namen und Schlüsselwörtern erkannt.
- W0032 nennt bei Klassenmitgliedern immer die spätere Deklaration; `neu constructor()` und `stil("constructor", …)` melden im Interpreter die üblichen Ananas.

#### Klassen

- **Klassen – Zugriffsregeln lückenlos (Interpreter, Wasm und Host gleich):** Ein `geheimrezept`-Mitglied der Basisklasse bleibt für ihren eigenen Code bestehen, auch wenn eine Unterklasse denselben Namen neu vergibt (bisher `ZugriffsAnanas` oder still das falsche Mitglied). Geprüft wird jetzt auch bei Methodenreferenzen (`(p.geheim)()`), bei `unten.m()`, beim Aufruf von Funktionen in Feldern (`obj.f()`, `Klasse.f()`) und bei **Konstruktoren** (`ZugriffsAnanas: Konstruktor von 'K' ist geheimrezept – Zugriff verweigert.`). Eine Referenz, die eine Klasse selbst herausgibt, darf jeder aufrufen.
- **`unten`:** `unten.m` ohne `()` ist die Methode der Basisklasse (bisher die überschreibende, oft Stapelüberlauf). `unten(…)` in `falls`/`sonst`, `wähle` mit `standard` und `probier` baut die Basis nur noch einmal, wenn jeder Weg `unten(…)` ruft oder wirft.
- **Überladung und Vererbung:** Überschreibt eine Unterklasse nur eine Überladung, bleiben die geerbten mit anderer Argumentzahl erreichbar.
- Ein statisches Feld mit einer Funktion ist auch über Objekte aufrufbar (`obj.g(1)`).
- Wasm: Ein Feld-Initialisierer der Basisklasse wird gegen den Typ der eigenen Deklaration geprüft, auch wenn eine Unterklasse das Feld mit anderem Typ neu deklariert.

#### Zahlen und Texte

- **Zahlen:** `runden(n)` mit negativem n liefert ganze Zahlen (`(30000).runden(-4)` war im Interpreter `30000.000000000004`), große ganze Zahlen bekommen keine falschen Nachkommastellen mehr (`(360292614311189).währung("€")` → `360292614311189,00 €`, auch `tausender(n)`), und endliche Zahlen bleiben beim Runden endlich (K-048).
- **`Mathe.potenz`** liefert in jedem Motor und jedem Browser dieselben Bits (fdlibm-Port wie bei `log`/`exp`, K-111).
- **Dauer:** Nicht endliche Dauern zeigen sich überall als `Infinity`, `-Infinity` bzw. `NaN`; `Uhr.vorspulen` und `Takt` lehnen sie mit einer Ananas ab.
- **Bereiche:** `[a .. b]` ab 2^53 oder mit unendlichen Grenzen füllt nicht mehr den Speicher, sondern endet richtig oder mit einer fangbaren `RechenAnanas`. NaN als Grenze ist jetzt ein Fehler statt eines leeren Blechs. Im kompilierten Programm wird `a` geprüft, bevor `b` ausgewertet wird (K-021).
- **Bleche:** `summe()` über Dauern und andere Werte gemischt wirft eine `TypAnanas` statt still Unsinn zu liefern; `belege`, `filtere` und `verbinde` liefern in allen Motoren dasselbe, auch wenn die Funktion bzw. `alsText()` das Blech selbst verändert; `sortiere` behandelt NaN aus der Sortierfunktion überall wie 0 (K-022).
- **Texte:** `klein()` setzt im Wasm das griechische Schluss-Sigma wie JavaScript; `ersetze("", x)` rührt `x` nicht mehr an; ein BOM am Anfang einer Ausgabe oder Eingabe bleibt auch in Browser und Node erhalten.
- **Speisekarte und Lieferung:** Dauer-Schlüssel überstehen eine Brigade, `-0` wird als Schlüssel zu `0`, `wennDa()` ohne Funktion ist in allen Motoren „kein Rückruf“.

#### Kühlschrank

- **`@Kühlschrank` verwechselt keine Argumente mehr (K-018):** Der Schlüssel entsteht aus den Werten selbst statt aus ihrer Textform. Objekte aus einer `brigade` (gleiche Nummer `Klasse@N`), verschiedene Funktionen und Teige, gebrochene Dauern (`0.4ms`/`0.1ms`), gleichnamige Werte zweier `quattrostagioni` sowie Bleche wie `[1]`/`["1"]` oder `["a, b"]`/`["a", "b"]` bekamen bisher still das Ergebnis des jeweils anderen Aufrufs. `alsText` wird für den Schlüssel nicht mehr gerufen. Ein Lambda, das direkt im Aufruf steht, ist jedes Mal eine neue Funktion und trifft nie.
- **Statische `@Kühlschrank`-Methoden** kühlen einmal pro Klasse, auch wenn sie über ein Objekt oder aus einer Instanzmethode gerufen werden (SPEC §14.10); `dies` gibt es in ihnen wie in jeder statischen Methode nicht.
- **Kühlschrank mit vielen Einträgen:** Wasm und nativer Host suchen über einen Index statt der Reihe nach – 40 000 gemerkte Werte brauchen Millisekunden statt Sekunden.
- **`@Kühlschrank(haltbar: K.H)` und `@PizzaVeraltet(grund: K.G)`** dürfen Klassenfelder lesen: solche Argumente werden nach den statischen Initialisierern ausgewertet (SPEC §14.1).

#### Tiefe Schachtelung und Ananas

- **Behälter, die sich selbst enthalten:** Die Textform von Blech, Speisekarte, Teig, Zustellung und Zettel sowie ein `alsText`, das wieder ein Objekt liefert, enden nicht mehr in „Interner Fehler im Ofen“, sondern in der fangbaren `LaufzeitAnanas` „Zu viele Pizzen übereinander (Stapelüberlauf).“ Dasselbe gilt für das Einlagern in der Vorratskammer und für sehr tiefe Zutatenbäume der Theke. Jede Ebene zählt jetzt in der Stapeltiefe T (SPEC §14.4); Bleche mit rund 1500 und mehr Ebenen werfen deshalb die Ananas.
- **Kühlschrank voll ist wirklich fangbar:** Zu große Ergebnisse von `schneide`, `ersetze`, `verbinde` und der Textform werfen die Kühlschrank-Ananas, statt das Programm abzubrechen, und nach dem Fangen läuft ein kompiliertes Programm weiter.
- **Tiefe Rekursion:** Rekursion über Felder, Konstruktoren, `probier`/`rand`, `f.rufe(…)` und lange Blech-Literale braucht weniger Stack des Wirts; mehrere gültige Programme, die im Browser scheiterten, laufen jetzt. Läuft der Stack des Wirts trotzdem über, meldet der JS-Host den Text des Stapelüberlaufs.
- **Lange Blech-Literale** (Tabellen mit Zehntausenden Einträgen) belegen im Kompilat nur noch ein Lokal statt eines je Element.
- Ändert `alsText` das Blech, das gerade ausgegeben wird, zeigen Interpreter und Wasm den Inhalt vom Beginn der Ausgabe.

#### Speicher

- **Speicher der kompilierten Laufzeit:** Was die Laufzeit nur kurz braucht (Ereignisse und Nachrichten der Theke, Takte, Bilder und
  Kniff-Plan des Herds, Serialisierung der Vorratskammer, Eingabezeilen), wird wiederverwendet statt bis zum Programmende liegen zu
  bleiben. Programmwerte bleiben wie bisher liegen (kein GC).
- **Kühlschrank-Ananas auch ohne Prüfstelle:** Läuft der Speicher in Rückrufen von `bediene()` oder `backe()` voll, kommt die
  fangbare Ananas (K-089) statt „Interner Fehler im Ofen“; ihr `verbrannt`-Block kann danach noch weiterarbeiten.
- **Kein quadratischer Aufwand mehr:** abwechselnd verlängerte Texte, viele Zutaten, viele Bindungen, viele Lieferungen mit `wennDa`
  sowie `länge()`/`zeichen(i)` über lange Texte (die letzten beiden auch im Interpreter). `"".wiederhole(n)` ist sofort fertig.
- **`wennDa` mit Priorität `NaN`:** läuft in allen Motoren zuletzt; vorher war die Reihenfolge je Motor verschieden (K-127).

#### Küchenbrigade

- **Küchenbrigade:** Ergebnisse und geworfene Werte dürfen beliebig tief sein – lange verkettete Listen und tief geschachtelte Bleche enden nicht mehr mit einem falschen Stapelüberlauf (Interpreter) oder „Interner Fehler im Ofen“ (Wasm, nativ).
- **Küchenbrigade:** Große Ergebnisse brauchen viel weniger Hilfsspeicher (z. B. 8 Millionen Zahlen je Stück). Reicht der Speicher wirklich nicht, kommt die fangbare Ananas „Der Kühlschrank ist voll“ statt eines internen Fehlers – mit jeder Anzahl Köche gleich.
- **Köche im Playground:** Viele winzige Brigaden bremsen nicht mehr. Der Köche-Pool prüft wie der native Host, ob sich Köche lohnen (1000 Brigaden à 2 Stücke: etwa 0,05 s statt 2,5 s).

#### Herd: Physik und Ablauf

- **Herd, 2D-Physik:** Kisten bleiben nicht mehr an der Fuge zwischen zwei bündigen Böden oder Wänden hängen, egal ob aus Rechtecken, mehreren `Fliesen`-Rastern oder gemischt (K-150).
- **Herd, 3D-Physik:** Verdrehte Kistenstapel sinken nicht mehr ein und wandern nicht mehr: Kasten auf Kasten behält bis zu 8 Kontaktpunkte. Ein kinematischer Lift nimmt Kisten auch dann mit, wenn ihn `Gleiten`, `Ablauf`, das Programm oder sein Eltern-Teil bewegt. Schläfer wachen auf, wenn sich `schwerkraft` ändert oder ihr Kontaktpartner nicht mehr da ist. Körper drehen mit ihrem Eltern-Teil mit, gespiegelte Teile (negative Größe) springen nicht mehr um 180° (K-162).
- **`Figur` und `Schwung`** stoßen nicht mehr an feste Fühler ihrer eigenen Kinder – ein Schild am Arm schiebt den Helden nicht mehr davon (K-162, K-165).
- **`Strahl`** fällt auf Gelände nicht mehr genau auf den Rasterlinien hindurch.
- **`teil.kopie()`** trägt Verweise zwischen mitkopierten Teilen um (`Leine.ziel`, `Koerper.belag`, `Streu.belag` …); Verweise nach außen bleiben.
- **Sehr tiefe Teil-Hierarchien** lassen sich in allen Motoren kopieren, ruhen lassen und entfernen (vorher Stapelüberlauf ab etwa 4000 Ebenen).
- **`Taster`/`Regler`:** `geklickt`, `drueber`, `gedrueckt` und `geaendert` bleiben nicht mehr stehen, wenn ein Klick die eigene `Kulisse` ausschaltet; der `Regler` liefert am Anschlag genau `bis`.
- **Kniffe:** `beimBetreten`/`beimVerlassen` bekommen keine Teile mehr, die ein früherer Rückruf desselben Takts entfernt hat; eine Ananas in `beimEntfernen` hält die übrigen nicht mehr auf, die erste fliegt am Ende (K-152).
- **Lange Spiele** werden nicht mehr mit jedem erzeugten und wieder entfernten Teil langsamer.

#### Herd: Modelle und Grafik

- **Kleine Texturen kacheln ohne Löcher:** Bilder und Karten unter 128 × 128 Pixeln machten gekachelte Flächen (`kachel`, `relief`, Karten aus Modellen) stellenweise unsichtbar. Sie werden jetzt lückenlos wiederholt. Karten und wiederholte Bilder aus Modellen, die keine quadratischen Zweierpotenzen sind, passt der Vorbacker an.
- **Glanzpunkte bleiben weiß:** Auf fast spiegelnden Flächen mit `Stimmung` standen mitten im Glanz von Sonne und Lampen schwarze Punkte.
- **Spiegelung am Bildrand:** Dinge am linken Rand tauchen im Spiegelbild nicht mehr als Streifen am rechten Rand auf; dasselbe gilt für die Szene hinter dem Wasser.
- **Eckfarben in Modellen (`COLOR_0`):** Verläufe zeigen keine fremden Farben mehr (Rot nach Blau lief durch Grün). Wo die Palette keinen sauberen Verlauf hergibt, bekommt das Dreieck seine mittlere Farbe. Stoff- und Leucht-Bild neben bunten Eckfarben wirken mit ihrem Mittelwert, das Normal-Bild entfällt dort; rein weiße Eckfarben ändern nichts.
- **P0020 auch bei sehr großen Bildmengen:** Der Compiler meldet die zu große Teigmenge, statt mit einem internen Compilerfehler abzubrechen.

#### Klang

- **Klang als Wert:** `belag k = Klang; k.ton(440, 0.1).spiele();` läuft jetzt auch kompiliert, nativ und im Browser (vorher „Interner Fehler im Klang“), auch `laden` über einen anderen Namen.
- **Klang vor dem Herd:** Eine Spur, die vor `neu Herd` startet, läuft über den Wechsel der Uhr glatt weiter – Ausgelaufenes bleibt aus, `beimEnde` kommt pünktlich statt Sekunden zu spät oder nie.
- **Raumklang und Fenster:** Geht das Herd-Fenster zu, stoppen `Schall`e in Schleife (Ereignis `stoppe` vor `schliesse`); ein neues Fenster startet die, die noch spielen, von vorn. Klänge ohne Schleife klingen aus und spielen nicht noch einmal.
- **`beimEnde(karton)`** in einem Rückruf nimmt auch einer im selben Takt auslaufenden Spur den Rückruf (vorher `LeererKartonAnanas`).
- **Klare Fehler:** `setzeLage` lehnt unendliche Zahlen in allen Motoren gleich ab (`LaufzeitAnanas`); `wiederhole` meldet zu lange Klänge auch bei 32-Bit-Überlauf fangbar; `nahtlos(k.dauer() / 2)` geht auch bei ungerader Sample-Zahl.
- **Nativer Host:** ohne Audiogerät endet ein Programm sofort statt nach 10 Sekunden; winzige Klänge in Schleife mit hoher Tonhöhe stürzen nicht mehr ab.

#### Theke

- **Theke im Playground, Fenster und Tastatur:** `zeige()` nach `schliesse()` oder dem X öffnet das Fenster wieder (K-058; bisher lief das Programm unsichtbar weiter). Ein X während eines laufenden Rückrufs gilt: Das Fenster bleibt zu, auch wenn dieser Rückruf noch `zeige()` ruft. Eine `Tastatur` hört sofort, auch ohne Knopf oder mit inaktivem/verstecktem ersten Knopf.
- **Theke, Umbau:** Eine Zutat, die im selben Rückruf aus ihrer Gruppe in einen anderen Behälter wandert, bleibt bedienbar (K-115). Eine Eingabe behält beim Umbau mit `leeren()`/`hinzu()` den Fokus. Wird das fokussierte Element inaktiv, versteckt oder entfernt, hört die `Tastatur` weiter (K-110).
- **Theke, `Eingabe`:** Schreibt das Programm den Text beim Tippen um (z. B. `setzeWert(w.groß())`), bleibt die Schreibmarke an ihrer Stelle, und Kompositionen (IME, Handy-Tastatur) werden nicht mehr verdoppelt. Im Playground gehen Tasten, die während eines Rückrufs getippt werden, nicht mehr verloren; Feld und `wert()` stimmen überein.
- **Theke, `stil("hoehe", …)`:** Ein Stapel mit fester Höhe rollt, statt Tabelle, Auswahl, Fortschritt und mehrzeilige Schilder zusammenzudrücken; auch ein `Abschnitt` mit fester Höhe rollt seinen Inhalt (K-122). Die gewählte Option einer `Auswahl` bleibt unter dem Zeiger lesbar.

#### EXE und nativer Host

- **Herd nativ:** `setzeTitel()` ändert nur noch die Titelzeile. Bisher baute die EXE dabei Fenster und Grafik neu auf, Texte und andere hochgeladene Dinge fehlten danach für immer (auch mit `--herd-bilder`).
- **Herd nativ:** Der Klick, der die Maus fängt, meldet `mausGefangen()` in seinem Takt noch `nein` (SPEC §18.3). Eine Taste, die beim Zurückkehren in das Fenster noch gehalten ist, zählt nicht als neu gedrückt. Unter X11 zählt eine Raste des Mausrads auch bei Geräten ohne feines Rollen nur einmal.
- **Herd:** Nach dem Fensterende ist `mausGefangen()` überall `nein`, direkt nach `backe` und auch im nächsten `backe` (bisher blieb der letzte Wert stehen). Die Doku-Seite zur Eingabe zeigt das jetzt so.
- **Herd nativ (Linux):** Fehlt libxkbcommon bzw. libxkbcommon-x11, nennt eine Meldung die Pakete (Exit 2) statt eines Absturzes.
- **Theke nativ:** Kein Browser-Kontextmenü außerhalb von Textfeldern („Neu laden“ leerte das Fenster für immer), unter Windows auch kein F5/Strg+R. `setzeTitel()` setzt die vom Nutzer gezogene Fenstergröße nicht mehr zurück.
- **`pizza-host exe`** überschreibt nie mehr die Eingabedatei (unter Linux ohne `-o` und ohne Dateiendung möglich) und lässt ein vorhandenes Ziel heil, wenn das Schreiben scheitert.
- **`pizza-host`:** Geht Ausgabe verloren (z. B. Platte voll), gibt es eine Meldung und Exit 1 statt 0. Dateinamen und Argumente ohne gültiges UTF-8 führen nicht mehr zum Absturz.
- **CLI und `pizza-host`:** Ein ungültiges `--schritte=…` wird überall mit `Ungültiges Schrittlimit: …` (Exit 2) gemeldet. Ein leeres `--vorrat=` bedeutet auch im Host den Standardordner, `--eingabe` liest dort auch Dateien ohne gültiges UTF-8.

#### Kommandozeile und Vorratskammer

- **Vorratskammer – 2 MiB für alle Kammern:** Das dokumentierte Gesamtlimit (K-079) gilt jetzt wirklich, in Interpreter und Wasm gleich:
  `lege()` wirft `LaufzeitAnanas: Der Vorrat ist voll (Limit 2 MiB).`; `entferne`/`leeren` scheitern nie an der Größe. Verweigert der
  Browser das Speichern, bekommt das Programm die Ananas (K-081) – im Playground und im App-Link –, statt dass der Stand still verloren geht.
- **Gespeicherte Stände gehen nicht mehr still verloren:** CLI, `pizza-host` und Playground lesen Kammern nach derselben Regel (auch mit
  UTF-8-BOM). Unlesbares wird gemeldet und vor dem Überschreiben gesichert (`<name>.json.kaputt`, im Browser `pizza.vorrat-kaputt.…`).
- **Nicht beschreibbarer Vorratsordner:** W0101 und Weiterlaufen im Speicher statt Abbruch beim ersten `lege()` (CLI und `pizza-host`).
- **Vorrat löschen:** `--vorrat-loeschen-alle` nennt nicht löschbare Kammern und endet mit Exit 1; im Playground wird ein laufendes
  Programm, das die Kammern benutzen kann, vor dem Löschen beendet (die Rückfrage sagt es).
- **CLI:** `--koeche=N` wird wie zugesagt angenommen (K-100), Verknüpfungen im Projektordner werden verfolgt (ohne Ziel oder im Kreis: Hinweis),
  `pizza.json` darf ein BOM haben, `| head` führt nicht mehr zum Absturz.
- **KüchenAnanas** nennt auch in Wasm die volle Kennung `raum/name`.
- **Werkzeuge:** Prüfstand und Differenztests werden rot, wenn ein Interpreter oder Motor nicht lädt, ein in `PIZZA_MOTOREN` genannter Motor
  fehlt oder (Prüfstand) kein Fall passt; `scripts/coverage.js` löscht nur eigene Dateien; `test-alles.js` nimmt Theke und Herd mit; `npm test`
  prüft vorab die erzeugten Dateien; die CI baut die Laufzeit und prüft die Wasm-Teile des Herds.

#### Playground: Projekte und Speichern

- **Playground, kein Datenverlust mehr:** Der letzte Tastendruck und ein Umbenennen überstehen auch ein sofortiges Neuladen (eine Transaktion, bei `pagehide` festgeschrieben; ein gerade laufendes Speichern wird dabei gerettet). Schlägt das Speichern fehl, bleibt alles offen und wird wiederholt; die Übernahme alter Tabs wird beim nächsten Start erneut versucht. Ordner in ihren Elternordner zu verschieben überschreibt keine gleichnamigen Dateien mehr.
- **Playground in zwei Fenstern:** Tippen im einen Fenster löscht den Bearbeitungsschlüssel und die Argumente aus dem anderen nicht mehr; umbenannte Dateien nimmt das andere Fenster samt Tab und ungespeichertem Text mit.
- **Playground, Projekte:** Ordner lassen sich im Dateibaum umbenennen. Fehlt die Hauptdatei, folgt `hauptgang.pizza`, sonst die erste `.pizza`-Datei außerhalb von `pruefung/`. Ein geändertes Beispiel gilt auch nach Strg+S als geändert. `pizza.json` wird beim Tippen so streng geprüft wie vom Lader.
- **ZIP und Teilen:** Das ZIP enthält auch `pruefung/` und behält die Hauptdatei; Projekte mit genau 100 Dateien lassen sich teilen und wieder importieren; viele übersprungene Dateien werden zusammengefasst.
- **Projekte mit nur einer `.pizza`-Datei:** `args`, `name` und die Kiste aus `pizza.json` gelten jetzt auch im Playground, im `.pkarton` und in der EXE.
- **Modelle:** Großbuchstaben in den Datei-URIs eines `.gltf`/`.glb` finden die beim Import kleingeschriebene Datei (`Textures/colormap.png` → `textures/colormap.png`).

#### Teilen

- **Teilen verliert keine Schlüssel und Links mehr:** Antwortet nicht der Teilen-Dienst selbst, sondern ein Proxy (Deploy) oder eine Firewall mit 404/403, bleiben Link und Bearbeitungsschlüssel erhalten. Geht die Antwort beim Erstellen verloren, trifft „Erneut versuchen“ denselben Link statt einen zweiten anzulegen; je Projekt läuft höchstens ein Teilen.
- **Geteilt wird genau das Projekt, für das geklickt wurde** – auch wenn man den Dialog schließt und das Projekt wechselt, während es läuft. Dasselbe gilt für „Link löschen“.
- **Neuere Version auf dem Server:** „Neue Version teilen“ überholt eine Version von einem anderen Gerät nicht mehr still, sondern fragt („Neuere Version laden“ / „Trotzdem teilen“). Beim Laden bleiben ungeteilte Änderungen als eigenes Projekt erhalten.
- **Adresse und Neuladen:** `#h=<id>` steht nur noch da, solange ein Projekt dieses Links offen ist; F5 springt nicht mehr ins geteilte Projekt zurück und fragt bei einer geänderten Kopie nicht jedes Mal nach. Nach einem kurzen Ausfall des Dienstes geht Teilen ohne Neuladen weiter.
- **Betrieb:** `TEILEN_URL=` (leer) schaltet das Teilen mit `compose.yaml` jetzt wirklich aus. `TEILEN_ABLAUF_TAGE` wird auf 36500 gekappt – riesige Werte ließen bisher alle Links sofort ablaufen. Neu in der Schnittstelle: `POST /api/teilen/<id>?bekannt=<n>` (409 mit `version`) und ein selbst erzeugter Schlüssel bei `POST /api/teilen`; nginx reicht dort nun `Authorization` weiter.
- **Playground:** Der `.pkarton`-Dialog zeigt nur noch gefahrlos kopierbare Befehle (Name ohne Leer- und Shell-Zeichen), und lange Projektnamen werden nicht mehr mitten in einem Emoji abgeschnitten (das geteilte Projekt hieß dann „unbenannt“).

#### Playground: Oberfläche

- **Playground, Kopfzeile:** Die Knöpfe verdecken sich auf keiner Breite mehr und ragen nicht aus dem Bild; zwischen 900 und 1199 px stehen die Werkzeuge nur als Symbole da, unter 620 px auch der Motor, und ein langer Projektname gibt nach.
- **Playground auf dem Handy:** Die Schublade des Dateibaums schließt per ×, Esc, Tippen daneben und nach dem Anlegen einer Datei. Konsolenleiste und Eingabezeile passen ab 320 px ins Bild, im Querformat bleibt die Kerbe frei. Fragt ein Programm über die Konsole, während sein Fenster den Bildschirm füllt (auch im App-Link), liegt die Konsole so lange darüber.
- **Esc** schließt erst Menü, Lauf-Einstellungen, Suche, Doku-Sheet oder Schublade; erst wenn nichts davon offen ist, bricht es den Lauf ab.
- **Konsole:** Nach 5000 Zeilen fällt das Älteste weg, nicht mehr das Neueste. Fehler, Warnungen und die letzte Eingabefrage sind immer zu sehen; gezählt werden Zeilen, nicht Ausgabe-Aufrufe.
- **Ausgabe und Vorrat sofort:** Was vor einer langen Rechnung ausgegeben oder in eine Vorratskammer gelegt wurde, ist gleich da und geht bei „Abbrechen“ nicht mehr verloren.
- **Lange Eingaben im Browser:** Konsolenzeilen und Theke-Felder über 64 KB kommen ungekürzt an (K-013); bisher wurde die Zeile abgeschnitten bzw. das Theke-Fenster stillschweigend geschlossen.
- **Barrierefreiheit:** Hinter dem Doku-Sheet und einem bildschirmfüllenden Programmfenster bekommt nichts mehr den Fokus, der Konsolen-Umschalter hat einen Namen, Nebentexte und Kommentare haben in beiden Themen mindestens 4,5:1 Kontrast.

#### Beispiele, Doku und Editor

- **Pizza-Imperium:** Die Neueröffnung aus „Nonna im Urlaub“ behält Rezeptbuch und Startgebäude; „Neu anfangen“ beendet auch ein
  laufendes Minispiel; die Weinkeller-Zeilen rechnen den Sommelier mit, der Garten nennt mit Gewächshaus die richtige Grenze; die
  Abkühlzeit der Sonderschicht steht im Spielstand und läuft offline weiter.
- **Herd-Beispiele:** Der Kistenturm steht, bis ihn etwas trifft; in der Hüpfwelt sind alle acht Pizzen erreichbar; Figuren, Tafel
  und Kamerafahrten bleiben in der Szene; Kisten, Kugeln und heruntergefallene Pizzen sammeln sich nicht mehr an; Buchstabentasten
  wirken auch mit Umschalt- und Feststelltaste. Kleine Ablauffehler in Konfigurator, Kulissen, Teigball, Wiese, Pizzeria, Werkstatt
  und Steuerung.
- **Tic-Tac-Toe** macht nach zehn Partien Feierabend, statt mitten im Spiel am Schrittlimit zu scheitern. Lieferweg nennt die
  wirkliche Saat; Kiste, Kühlschrank, Zahlenraten, Pizzarechner und Hallo Theke: Texte und Kleinigkeiten.
- **Doku:** Motorauswahl, Küchenbrigade im Wasm, Ton, Animationen und feste Fühler im Herd, fehlende Felder und Fehlercodes
  (P0013 bis P0021, W0004, W0104), Windows-Pfad des Spielstands; SPEC §2.1 nennt Klangdateien.
- **Editor:** Keine Vervollständigung mehr in Kommentaren und Texten; Methoden nach jedem Punkt; Bausteine behalten ihre
  Vorgabewerte; Falten überliest Klammern in Texten und Blockkommentaren; zerlegte Umlaute gehören zum Namen.
- **Tests:** `tests/spielproben.js` spielt die Beispiele mit anderen Eingaben durch, `ui/test/editor.mjs` prüft die Editor-Hilfe,
  `doku/nachschlagewerk` vergleicht die Referenztabellen mit Schema und Interpreter.

---

## pizza 3.1 (2026-10-22)

> Die Pizza ist aus der Sprache ausgezogen. Dafür stehen jetzt mehrere Köche in der Küche, und die Theke folgt dem Zettel von selbst.

Seit 3.0 gab es einige inkompatible Änderungen – vor allem den Auszug der eingebauten Pizza (K-105). Programme ohne Pizza-Literale, Beläge und
`teile` laufen meist unverändert weiter. Was beim Umstieg zu tun ist, steht unter [Umstieg von 3.0](#umstieg-von-30).

### Neu

- **Küchenbrigade:** echte Parallelität mit `blech.brigade(fn)` (SPEC §17, K-097 … K-101, K-104). Die Stücke laufen auf mehreren
  Köchen und liefern trotzdem dasselbe Ergebnis wie ein einzelner Koch: gleiche Ausgabe, gleiche Uhr, gleiche Schritte. Wer aus einem
  Stück in die Hauptküche schreibt, bekommt eine `KüchenAnanas`. Die Zahl der Köche stellt der Host ein (`--koeche=N`, Playground
  „Köche: auto | 1 | 2 | 4 | 8“), das Programm selbst sieht sie nie.
- **Theke v3 – Animationen:** `zutat.animiere("puls" | "huepfen" | "wackeln" | "funkeln" | "einblenden" | "aufpoppen", dauer?)`,
  `theke.schwebe(text, bei?, farbe?, dauer?)` für „+12“-Zahlen, `zutat.uebergang(ja)` für weiches Ein- und Ausblenden
  (K-090 … K-094). Sie sind rein visuell und ändern keinen Programmzustand.
- **Theke v4:** `Reiter.setzeTitel(n, t)`/`titel(n)` und ausblendbare Seiten, `Abschnitt` mit `klappbar`/`zu`, neue Zutaten
  `Auswahl` (Segment-Umschalter) und `Tastatur` (Tastenereignisse), Stile `zeilen` und `mindestbreite` (K-107 … K-110, K-113, K-114).
- **Theke v5 – reaktiv:** `neu Zettel(wert)` als beobachtbarer Wert, dazu `zutat.binde(eigenschaft, () -> …)` und
  `bindeStil(schlüssel, () -> …)`. Abhängigkeiten werden automatisch erfasst, und gesendet wird nur, was sich wirklich geändert hat.
  Eine Bindung rechnet nur: Setter darin werfen eine `LaufzeitAnanas`. Liest sie weder Zettel noch Zutat, warnt `W0103`
  (K-116 … K-119).
- **Theke v6:** Stil `senkrecht` (`oben | mitte | unten | strecken`), `marke` als Badge am Reiter-Tab, `zeilen` auch für
  Abschnitt-Titel und Tabellenzellen, feste Innenbreite unabhängig vom Rollbalken (K-120 … K-122, K-124).
- **Theke v7:** abgeleiteter Zettel `Zettel.aus(() -> …)` und Spaltengewichte `stil("spalten", [2, 1, 1])` (K-125, K-126).
- **Mathe:** `Mathe.log`, `log10`, `log2`, `exp` und die Konstante `Mathe.E`, in allen Motoren bitgleich (K-111).
- **Mathe – Winkel:** `Mathe.sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2(y, x)` im Bogenmaß und die Umrechnung
  `Mathe.bogen(grad)` / `Mathe.grad(bogen)` – in jedem Browser, in der App und in Wasm Bit für Bit gleich (fdlibm, K-137).
- **Speisekarte:** `hole(k, ersatz)` mit Ersatzwert, so wie bei der Vorratskammer (K-095).
- **Vorratskammer mit Namensraum:** `neu Vorratskammer("spielstand", namensraum: "mein-spiel")`. Alle Fassungen eines Programms
  teilen sich dann einen Spielstand, egal ob als Beispiel, Teilen-Link, App-Link oder EXE. Löschen geht mit
  `--vorrat-loeschen raum/name` (K-106).
- **Kommandozeile:** `node bin/pizza.js --version` und `pizza-host --version` (eine EXE versteht die Option auch) nennen die Version.

### Geändert

- **Zahlformat für große Zahlen (K-103):** `kompakt()`, `tausender()` und `währung("€")` (vormals `euro()`) liefern statt `2,08e+21 €` jetzt `2,08 Trd. €`.
  Die Stufen reichen bis Dezilliarde, danach folgt `1,5 × 10⁶⁶`. ∞ und NaN erscheinen als `∞`/`NaN`. Die Textform (`text(x)`) bleibt
  unverändert.
- **Theke sendet nur echte Änderungen (K-117):** Ein Setter auf den gleichen Wert erzeugt keine Nachricht mehr. Das ersetzt K-073.
- **Theke `kinder` in `aendere`** zeigt den Zustand beim Senden, nicht den beim `hinzu` (K-115).
- **Text-Parameter bei `karton` (K-102):** `neu Theke(karton)`, `neu Eingabe(karton)` und `neu Abschnitt(karton)` ergeben jetzt den
  Text `"karton"`. `Fortschritt.setzeText(karton)` leert den Text.
- **Theke ohne Fenster bricht nativ ab (K-096):** Bekommt eine EXE oder `pizza-host` kein Fenster (kein Bildschirm, keine WebView2),
  endet das Programm mit einer klaren Meldung und **Exit 2**. Bisher lief es mit `W0100` weiter. Die CLI und der Browser verhalten
  sich wie bisher.
- **Playground-Vorschau** übernimmt `breite`/`hoehe` des Programms bei jedem Lauf (K-123).

### Entfernt (K-105)

Rezepte, Preise und Beläge sind Fachlogik und gehören ins Programm, nicht in die Sprache:

- der Typ `Pizza`, Pizza-Literale `((Tomate, Käse))` und `(())`, `neu Pizza()` ohne eigene Klasse
- Belag-Werte samt eingebautem Zutatenkatalog und Grundpreis, `preis()`, `beläge()`, `hat()`, `p + Belag`, `für (b : pizza)`
- `belag X auf Pizza { … }`, `@Nach(…)`, die Keywords `belag` und `auf` (sind jetzt freie Namen), `PizzaFehler B0012`
- `teile(p)`, `Stück<T>`, `essen()`, `BesitzAnanas`, `UnbekannterBelagAnanas`
- der Hawaii-Auslöser „Pizza mit Belag Ananas“. `hawaii` als Typ und `neu Hawaii(…)` gibt es weiterhin.

Weiterhin da sind alle allgemeinen Konzepte mit Pizza-Namen: `schieb`, `teig`, `ofen`, `schneide`, `bestelle`, `calzone`,
`@Kühlschrank` und `quattrostagioni`.

### Entfernt und verallgemeinert (K-127)

Eine zweite Durchsicht hat die Pizza-Regeln entfernt, die noch in der Semantik steckten. Pizza-Namen und Floskeln bleiben.
Eingebaute Enums, Listen oder Fachkonstanten gibt es keine mehr (nur `Mathe.PI` und `Mathe.E`).

- **Ofen nur mit Zeitbudget:** `ofen(zeit: 90s)` oder kurz `ofen(90s)`. Das Budget ist genau die Zeit. Die Ofentemperatur ist weg,
  ebenso ihre Grenze von 485 °C (`„Zu heiß! Selbst Neapel hat Grenzen.“`) und die Regel „heißer = mehr Schritte“.
- **`priorität` statt `trinkgeld`:** `lieferung.priorität(n)` legt fest, in welcher Reihenfolge die `wennDa`-Rückrufe nach
  Programmende laufen (höchste zuerst). Der letzte Aufruf gilt. Aufs Budget wirkt die Priorität nicht mehr: `warte(max: 30min)`
  bedeutet genau 30 Minuten.
- **`währung(symbol)` statt `euro()`:** `8.währung("€")` → `8,00 €`, `2.5.währung("CHF")` → `2,50 CHF`, `x.währung("€", kompakt: ja)`
  → `1,23 Mio. €`. Ohne Symbol bleibt nur der Betrag (`8,00`). Gerundet wird wie bisher.
- **`schneide(n)` braucht immer eine Stückzahl:** `schneide(auto)` (= 8 Stücke) und `schneide()` gibt es nicht mehr. `auto` ist ein
  gewöhnlicher Name. Die Warnung `S0007` bei 7 Stücken ist ebenfalls weg.

### Umstieg von 3.0

1. **Pizza-Literale durch eine eigene Klasse ersetzen.** Dieselbe Pizza, jetzt aus eigener Küche:
   ```pizza
   klasse Pizza {
     gebacken Blech<margherita> beläge = [];
     speisekarte Pizza drauf(margherita b) { beläge.hinzu(b); serviere ((dies)); }
     speisekarte funghi preis() { serviere ((5 + beläge.länge())); }
   }
   Pizza p = neu Pizza().drauf("Tomate").drauf("Mozzarella");   // statt ((Tomate, Mozzarella))
   ```
   Beispiele dafür: `site/beispiele/pizzafunktionen/pizza-klasse.pizza` und `theke/belag-baukasten.pizza`.
   Wer Altes stehen lässt, sieht die üblichen Meldungen: `LaufzeitAnanas: 'Tomate' ist nicht definiert.`,
   `UnbekanntePizzaAnanas: Klasse 'Pizza' steht nicht auf der Speisekarte.`, für `((A, B))` und `belag … auf` einen Syntaxfehler `P0001`.
2. **`teile(p)`/`Stück` entfernen.** Für „ein Wert, ein Tisch“ gibt es `schieb(x)`, für Stückzahlen ein eigenes Feld.
3. **`zeichne()`-/`aktualisiere()`-Schleifen auf Zettel umstellen.** Den Zustand in `Zettel` legen, die Anzeige einmal mit `binde`
   anschließen, und in den Rückrufen nur noch `setze` aufrufen:
   ```pizza
   Zettel kasse = neu Zettel(0);
   Schild anzeige = neu Schild("").binde("text", () -> "Kasse: " + kasse.wert().währung("€"));
   Knopf backen = neu Knopf("Backen", () -> kasse.setze(kasse.wert() + 8));
   ```
   Werte, die sich aus anderen Werten berechnen, werden mit `Zettel.aus(() -> …)` zum abgeleiteten Zettel. Ein vollständiges Beispiel
   ist das Pizza-Imperium (Commit `1d400fc`) bzw. `site/beispiele/idle/erste-pizzeria.pizza`.
4. **Spielstände zusammenführen (optional):** `namensraum:` an die Vorratskammer hängen. Für die Migration einmal die alte Kammer
   ohne Namensraum öffnen, die Einträge kopieren und die alte Kammer leeren (K-106).
5. **Große Zahlen:** Wächter wie `summe < 1e21 ? summe.euro() : "unbezahlbar"` werden überflüssig. Sie schaden aber auch nicht.
6. **Native Theke-Programme in CI/SSH:** wer bisher still fensterlos lief, setzt `PIZZA_THEKE=0` oder nutzt `--ereignisse-json`,
   sonst endet das Programm mit Exit 2.
7. **Pizza-Regeln aus K-127 ersetzen:**
   - `x.euro()` → `x.währung("€")`, `x.euro(kompakt: ja)` → `x.währung("€", kompakt: ja)`.
   - `ofen(temperatur: t, zeit: z)` → `ofen(zeit: z * t / 250)` ergibt dasselbe Budget, `ofen(t, z)` → `ofen(z * t / 250)`.
     Die 485-Grenze baut man bei Bedarf selbst nach: `falls (t > 485) { wirf neu VerbranntAnanas("Zu heiß!"); }`.
   - `l.trinkgeld(n)` → `l.priorität(summe)` für die Reihenfolge. Wer das alte Zusatzbudget braucht, rechnet es aus:
     `l.warte(max: d * (1 + summe / 10))`.
   - `schneide(auto)` → `schneide(8)`. Wer die Warnung bei 7 Stücken vermisst, schreibt sich einen eigenen Hinweis.
