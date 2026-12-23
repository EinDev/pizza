# pizza-host-android – kompilierte Programme als Android-App

Der native Host (`host/`, lib `pizzahost`) als `libpizza_host.so` mit einer kleinen Java-Schale. Ausgeliefert wird eine **Vorlage**
(APK ohne Programm, ohne Signatur); der Packer im Playground bzw. `bin/pizza.js` macht daraus die fertige App: Er ersetzt Paketname,
Name, Version und Icon, legt `assets/programm.pkarton` dazu und signiert.

Nativ heißt hier: wasmi im eigenen Faden, Herd über Vulkan bzw. OpenGL ES auf einer `SurfaceView`, Klang aus dem Mischer des Hosts,
Konsole aus echten Bedienelementen. Nur die Theke braucht die WebView des Systems (wie unter Windows und Linux); andere Programme
legen nie eine an. Kein Gradle, kein Kotlin, kein AndroidX, keine Berechtigungen (auch kein `INTERNET`).

Android 8.0 (API 26) oder neuer · `arm64-v8a`, `armeabi-v7a`, `x86_64` · Bibliotheken auf 16-KB-Seiten ausgerichtet.

## Bauen

```sh
export ANDROID_HOME=… ANDROID_NDK_HOME=…             # platforms, build-tools; NDK
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
host/android/baue.sh /tmp/aus                         # → /tmp/aus/pizza-host-android-<sha12>.apk (Vorlage)
host/android/probe.sh /tmp/aus/pizza-host-android-*.apk programm.pkarton /tmp/probe.apk   # Test-App, Wegwerf-Schlüssel
adb uninstall pizza.probe; adb install /tmp/probe.apk && adb logcat -s pizza   # jede Probe hat einen neuen Schlüssel
```

Entwicklung am Emulator: `PIZZA_ANDROID_ABIS=x86_64 PIZZA_ANDROID_PROFIL=schnell`. Tests ohne Gerät: `cargo test` in diesem Ordner
(alles außer `jni.rs`, `kern.rs`, `system.rs`, `fenster.rs` ist frei von Android; `tests/grenze.rs` vergleicht die Java- mit der Rust-Seite).

## Aufbau

| Rust (`src/`) | Java (`java/pizza/huelle/`) | Aufgabe |
|---|---|---|
| `lauf.rs` | `Huelle` | der Lauf und die Activity: Wahl der Ansicht, Sichtbarkeit, Ränder, Zurück, Ende |
| `post.rs`, `kern.rs`, `jni.rs` | `Kern`, `Nachricht` | Postfach, Laden, JNI-Hilfen |
| `konsole.rs` | `Konsole` | Mitschrift, Eingabezeile |
| `zeichner.rs`, `fenster.rs` | `Fenster` | Herd-Faden, Fläche, Eingaben |
| `regler.rs`, `lage.rs` | – | Auflösung der 3D-Szene nach der Bildrate; Lage und Größe der Fläche |
| `steuerung.rs` | `Steuerung` | Handy-Steuerung: Verhalten in Rust, Bild in Java |
| `theke.rs` | `Theke` | Brücke zur Theke-Seite |
| `klang.rs` | – | Wiedergabe anlegen; Ausgabegerät in `host/src/wiedergabe.rs` |
| `system.rs` | – | NDK: `ANativeWindow`, `AAssetManager`, Protokoll |

Jede Ansicht hat ihre eigene Rust- und Java-Datei; `Huelle` kennt sie nur über die Schnittstelle `Ansicht`.

## Lebenslauf

**Ein Prozess = ein Lauf**, wie bei der EXE. Der Lauf (`lauf::lauf()`) entsteht mit der ersten Activity und gehört dem Prozess:

- **Activity neu** (hell/dunkel, Sprache): `Kern.verbinde` → `Lauf::verbinde` nennt die aktuelle Ansicht; die Ansicht holt beim Anlegen mit
  ihrem `verbinde()` den vollen Stand. Deshalb sind Nachrichten nie die einzige Quelle eines Zustands.
- **Verdeckt** (`onStop`): `Lauf::sichtbar(false)`. Der Herd fordert keine Takte mehr an, das Programm wartet in `herd_warte`; der Klang
  hält an. Beim Zurückkommen geht es ohne Nachholen weiter (`Taktgeber::weiter`). Konsole und Theke laufen weiter.
- **Fläche weg** (verdeckt, andere Ansicht vorn): `surfaceDestroyed` wartet, bis der Herd-Faden sie losgelassen hat. Gerät und Ressourcen
  der Glut bleiben (`Glut::flaeche_loesen`/`flaeche_setzen`); Bildpakete, die dann noch kommen, werden mit der neuen Fläche gezeichnet.
  Länger als 4 s hält das den UI-Faden nicht auf; was der Herd-Faden danach auf der alten Fläche nicht mehr zeichnen kann, ist kein Fehler
  (`Zeichner::flaeche_fort`) – sonst wäre die App zu Ende, wenn man sie beim Übersetzen einer großen Szene verlässt.
- **Zurück**: Herd und Theke bekommen `geschlossen` wie beim Schließen des Fensters; reagiert das Programm nicht, verlässt ein zweites Zurück
  die App. In der Konsole verlässt Zurück die App.
- **Ende**: Konsolenprogramme bleiben mit Exit-Code lesbar. Programme mit Fenster schließen die App, außer sie enden mit Fehler, mit
  Exit-Code ≠ 0 oder hatten nie ein Fenster – dann steht dort die Mitschrift.
- **Activity beendet** (`isFinishing`): Der Prozess endet. Der nächste Start beginnt von vorn. Android meldet das Ende verzögert: Öffnet der
  Nutzer die App vorher schon wieder, übernimmt die neue Activity das laufende Programm (`Kern.trenne`), und späte Meldungen der alten
  (`onStop`, `surfaceDestroyed`) zählen nicht mehr.
- Nimmt Android der verdeckten App den Prozess weg, ist der Lauf verloren – wie bei einem Neustart des Rechners. Vorratskammern sind da längst
  geschrieben (atomar, `files/vorrat`).

## Herd-Fenster

- **Fläche:** so groß wie das seitentreu eingepasste Spielfeld, mitten im schwarzen Bildschirm; sie weicht dem Kamera-Ausschnitt nur aus,
  wenn sie ihn sonst berührte. Der Bildpuffer hat höchstens 2 Pixel je dp, vergrößert wird beim Zusammensetzen (wie der Playground).
- **Grafik:** Vulkan, sonst OpenGL ES 3 (auch wenn der Vulkan-Treiber beim Anlegen aussteigt oder nur der Prozessor dahintersteckt), sonst die
  Meldung `zeichner::KEINE_GRAFIK`. Zum Probieren: `adb shell setprop wrap.pizza.probe WGPU_BACKEND=gl` (Test-App aus
  `probe.sh`). Der GLES-Übersetzer des Emulators kann kein Feld in einer Funktion mit veränderlichem Index lesen – deshalb hat kein Shader eins
  (`keine_felder_in_funktionen` in `herd/glut/src/waechter.rs`); große 3D-Szenen übersetzt er minutenlang.
- **Tempo:** Takte plant der `Taktgeber` des Hosts. Bildschirme mit mehr als 60 Hz bekommen über `Surface.setFrameRate` 60 gemeldet. Sparstufe
  der Glut; `Regler` (dieselben Zahlen wie `erstelleRegler` in `zeichner.js`) stellt je Sekunde die Auflösung der 3D-Szene ein, 2D und Text
  bleiben scharf. Kommt ein Bild so spät, dass der nächste Takt schon fällig ist, geht der vor dem Zeichnen hinaus – Programm und Glut
  rechnen dann auf zwei Kernen. Ändert der Regler etwas, steht es im Protokoll (`adb logcat -s pizza`).
- **Finger:** ohne Mausfang ist der erste Finger die linke Maustaste. Will das Programm die Maus fangen und gibt es einen Touchscreen, erscheint
  die Handy-Steuerung des Playgrounds; der Sprungknopf, wenn `Leertaste` in den Daten des Programms steht (der Playground sieht im Quelltext
  nach). Solange sie da ist, gehört auch der Bildschirmrand dem Spiel: „Zurück“ erst wischen, wenn die Systemleisten zu sehen sind.
- **Maus:** Der Klick ins Bild fängt sie (`requestPointerCapture`, Rohbewegung), Esc oder Fokusverlust gibt sie frei; dabei verschwindet die
  Handy-Steuerung, eine Berührung holt sie zurück. **Tastatur** wie im Fenster der EXE. **Gamepads** kennt der Herd nirgends: Steuerkreuz und
  Knüppel kommen vom System als Pfeiltasten an, die Knöpfe werden geschluckt (B wäre sonst „Zurück“).

## Fäden

| Faden | macht | darf |
|---|---|---|
| UI-Faden | Java, alle `Java_…`-Eingänge (Ausnahme: `Theke.vonSeite`) | nie auf das Programm warten; einzige Ausnahme `flaecheWeg` (höchstens 4 s) |
| `pizza-programm` | `laufen::fuehre_aus`, 16 MiB Stapel | in `Konsole::frage` und `herd_warte`/`ui_warte` blockieren |
| `pizza-herd` | `Zeichner`: Glut, Takte, Eingabezustand | besitzt all das allein; andere schicken `AnHerd` |
| `klang` | Ausgabegerät | nur `Wiedergabe::block` |
| `pizza-protokoll` | stdout/stderr → logcat | – |

- **Rust → Java** geht nur über das Postfach: `post.sende(art, zahl, text)` aus jedem Faden; beim ersten Eintrag ruft Rust `Kern.wecke()`, der
  UI-Faden holt alles ab. Sonst ruft Rust kein Java. Arten in `post::art` und `Nachricht.java`: allgemein 1–99, Konsole 100, Herd 200, Theke 300,
  Klang 400 (je Hunderter). `sende_stand` ersetzt noch nicht Abgeholtes derselben Art.
- **Java → Rust**: statische native Methoden der jeweiligen Klasse, in Rust `Java_pizza_huelle_<Klasse>_<name>`. Jeder Eingang besteht aus genau einem
  `jni::grenze(|| …)`. Texte: `rust_text`/`java_text` (UTF-16); gibt ein Eingang Zahl **und** Text zurück, `merke_text` + `Kern.text()`.
- **Paniken**: Diese Bibliothek baut mit `panic = "unwind"` (der Host mit `abort`), sonst verschwände die App wortlos. Gefangen wird an der Wurzel
  jedes Fadens (`Lauf::faden`) und in `grenze`; der Nutzer sieht „Interner Fehler der App …“, Exit-Code 101. Neue Fäden nur über `Lauf::faden`.
- Sperren kurz halten und nie zwei fremde zugleich; Reihenfolge: Zustand des Laufs, dann der eines Bereichs, dann Postfach.
- **Ausgabeflut:** `Mutex` ist nicht gerecht – ein Programm, das ununterbrochen schreibt, sperrte den UI-Faden sonst aus (`Konsole::innen_ui`
  bekommt Vortritt). Die Ansicht setzt je Bild nur so viel Text, wie das Gerät schafft; kommt sie nicht nach, beginnt sie mit den letzten
  256 KB neu. `Kern.leere` gibt den UI-Faden nach 8 ms wieder frei.

## Erweiterungsstellen

- **Fenster:** Eingaben als `zeichner::Tun` (Tasten, Zeiger, Knöpfe, Rohbewegung, Rad, Mausfang) – `Fenster.java` hat dafür native Methoden;
  `Nachricht.MAUSFANG` sagt, ob das Programm die Maus fangen will. Zeichnen hinter dem Trait `Grafik` (`GlutGrafik`, in Tests eine Attrappe).
- **Klang:** `mod geraet` in `host/src/wiedergabe.rs` für `target_os = "android"`; bis dahin meldet der Host „Kein Ton“ ins Protokoll und das Programm läuft
  stumm. `Wiedergabe::pausiere` hält die Spuren an, das Gerät bekommt so lange Stille.
- **Konsole:** Stücke in `konsole::stueck`; eigene Anzeige/Eingabe des Hosts über `ereignis::Anzeige` und `laufen::Zeilenquelle`.
- **Theke:** Nachrichten in `theke.rs`, Seite unverändert aus `site/js/theke` (`assets/theke/`, ausgeliefert über `shouldInterceptRequest`).

## Was der Packer ersetzt

`AndroidManifest.xml`: `package` = `pizza.vorlage`, `android:label` = `PIZZA_NAME`, `versionCode` = `1`, `versionName` = `PIZZA_VERSION`. Klassen stehen dort mit vollem
Namen (`pizza.huelle.Huelle`), nichts leitet sich vom Paketnamen ab. Icon: `res/drawable-nodpi-v4/icon_vordergrund.png` (unkomprimiert, beliebige
quadratische PNG; das Motiv gehört in die mittleren zwei Drittel, weil Android rundum abschneidet). Programm: `assets/programm.pkarton`, am besten
unkomprimiert – dann wird es eingeblendet statt kopiert.
