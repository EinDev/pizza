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
host/android/sdk.sh ~/android ndk build-tools platform  # feste Fassungen mit Prüfsumme (rund 900 MB Download); gibt die Pfade aus:
export ANDROID_HOME=~/android ANDROID_NDK_HOME=~/android/ndk/…
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
host/android/baue.sh /tmp/aus                         # → /tmp/aus/pizza-host-android-<sha12>.apk (Vorlage)
host/android/pruefe.sh /tmp/aus/pizza-host-android-*.apk        # Platzhalter, Ausrichtung, Abhängigkeiten, Größe
host/android/probe.sh /tmp/aus/pizza-host-android-*.apk programm.pkarton /tmp/probe.apk   # Test-App, Wegwerf-Schlüssel
adb uninstall pizza.probe; adb install /tmp/probe.apk && adb logcat -s pizza   # jede Probe hat einen neuen Schlüssel
```

Entwicklung am Emulator: `PIZZA_ANDROID_ABIS=x86_64 PIZZA_ANDROID_PROFIL=schnell`. Tests ohne Gerät: `cargo test` in diesem Ordner
(alles außer `jni.rs`, `kern.rs`, `system.rs`, `fenster.rs` ist frei von Android; `tests/grenze.rs` vergleicht die Java- mit der Rust-Seite).

**Im Image** baut `host/baue-ziele.sh` die Vorlage als Ziel `android` (Dockerfile-Stage `exe`; NDK und SDK je ein eigener Layer). Die
Bibliotheken liegen unkomprimiert darin, damit Android sie direkt aus der APK lädt; über die Leitung geht die daneben gepackte `.apk.gz`
(nginx `gzip_static`, 8 statt 18 MB). `pruefe.sh` begrenzt beide Größen.

**Auf dem Gerät** (CI-Job „Android-App (Emulator)“, sonst jedes per adb verbundene Gerät):

```sh
host/android/sdk.sh ~/android emulator && host/android/emulator.sh /tmp/avd   # nur ohne Gerät; braucht /dev/kvm, ohne sehr langsam
PIZZA_ZIELE=android sh host/baue-ziele.sh host/ziele
node host/android/test-geraet.js host/ziele /tmp/bilder   # packt wie der Download, bedient Konsole, Herd und Theke, vergleicht mit dem Interpreter
```

Ohne KVM bricht im Emulator-Abbild von Android 14 die System-WebView (113) schon bei einer leeren Seite ab: Konsole und Herd
(`PIZZA_NUR=konsole,vorrat,herd`) lassen sich dort prüfen, die Theke nicht.

**Neue NDK-/SDK-Fassung:** Datei und Prüfsumme in `sdk.sh`, `ANDROID_NDK_HOME` im `Dockerfile`.

## Aufbau

| Rust (`src/`) | Java (`java/pizza/huelle/`) | Aufgabe |
|---|---|---|
| `lauf.rs` | `Huelle` | der Lauf und die Activity: Wahl der Ansicht, Sichtbarkeit, Ränder, Zurück, Ende |
| `post.rs`, `kern.rs`, `jni.rs` | `Kern`, `Nachricht` | Postfach, Laden, JNI-Hilfen |
| `konsole.rs` | `Konsole`, `Textblock` | Mitschrift, Eingabezeile, Zustand, Menü (kopieren, leeren) |
| `vorrat.rs` | – | Reste abgebrochener Schreibvorgänge in `files/vorrat` entfernen |
| – | `Neustart` | „Nochmal“: beendet den Prozess und öffnet die App von vorn |
| `zeichner.rs`, `fenster.rs` | `Fenster` | Herd-Faden, Fläche, Eingaben |
| `regler.rs`, `lage.rs` | – | Auflösung der 3D-Szene nach der Bildrate; Lage und Größe der Fläche |
| `steuerung.rs` | `Steuerung` | Handy-Steuerung: Verhalten in Rust, Bild in Java |
| `theke.rs` | `Theke` | Brücke zur Theke-Seite |
| `klang.rs` | `Klang` | Wiedergabe anlegen, Tonfokus; Mischer und AAudio in `host/src/wiedergabe.rs`, `wiedergabe/` |
| `frage.rs` | `Huelle`, `Uebernahme` | Fragen des Programm-Fadens an den UI-Faden mit Antwort und Frist (`Kern.antwort`) |
| `uebernahme.rs` | `Uebernahme` | einmalig: Daten einer früheren App in eine Vorratskammer (K-190) |
| `system.rs` | `Protokoll`, `Melden` | NDK: `ANativeWindow`, `AAssetManager`; Protokoll und Fehlerbericht (K-191) |

Jede Ansicht hat ihre eigene Rust- und Java-Datei; `Huelle` kennt sie nur über die Schnittstelle `Ansicht`.

## Lebenslauf

**Ein Prozess = ein Lauf**, wie bei der EXE. Der Lauf (`lauf::lauf()`) entsteht mit der ersten Activity und gehört dem Prozess:

- **Activity neu** (hell/dunkel, Sprache): `Kern.verbinde` → `Lauf::verbinde` nennt die aktuelle Ansicht; die Ansicht holt beim Anlegen mit
  ihrem `verbinde()` den vollen Stand. Deshalb sind Nachrichten nie die einzige Quelle eines Zustands.
- **Verdeckt** (`onStop`): `Lauf::sichtbar(false)`. Der Herd fordert keine Takte mehr an, das Programm wartet in `herd_warte`; der Klang
  blendet aus, gibt das Ausgabegerät frei und den Tonfokus ab. Beim Zurückkommen geht es ohne Nachholen weiter (`Taktgeber::weiter`).
  Konsole und Theke laufen weiter; die Ansicht der Konsole setzt aber nichts, solange man sie nicht sieht (`Huelle.zeigt`): Android mäße
  das Gesammelte beim Zurückkommen in einem einzigen Bild, und die App stünde.
- **Fläche weg** (verdeckt, andere Ansicht vorn): `surfaceDestroyed` wartet, bis der Herd-Faden sie losgelassen hat. Gerät und Ressourcen
  der Glut bleiben (`Glut::flaeche_loesen`/`flaeche_setzen`); Bildpakete, die dann noch kommen, werden mit der neuen Fläche gezeichnet.
  Länger als 4 s hält das den UI-Faden nicht auf; was der Herd-Faden danach auf der alten Fläche nicht mehr zeichnen kann, ist kein Fehler
  (`Zeichner::flaeche_fort`) – sonst wäre die App zu Ende, wenn man sie beim Übersetzen einer großen Szene verlässt.
- **Fenster zu** (`schliesse`, Zurück): Die Konsole erscheint erst nach 200 ms (`Huelle.zurKonsole`) – meist ist das Programm da schon zu Ende.
- **Zurück**: Herd und Theke bekommen `geschlossen` wie beim Schließen des Fensters; mit `theke.beiZurueck` (K-186) bekommt das Programm die Taste und entscheidet selbst, solange es innerhalb von 2 s reagiert. Reagiert es nicht, verlässt ein zweites Zurück
  die App. In der Konsole verlässt Zurück die App.
- **Ende**: Konsolenprogramme bleiben mit Exit-Code lesbar. Programme mit Fenster schließen die App, außer sie enden mit Fehler, mit
  Exit-Code ≠ 0 oder hatten nie ein Fenster – dann steht dort die Mitschrift. Vor der ersten Fehlermeldung des Programms steht
  „Es ist ein unerwarteter Fehler aufgetreten. Technische Angaben:“ (K-216).
- **Nochmal** (Konsole nach dem Ende, `Neustart.starte`): neuer Lauf = neuer Prozess. Die Activity `Neustart` läuft im Prozess `:neustart`,
  beendet den alten und öffnet `Huelle` neu.
- **Activity beendet** (`isFinishing`): Der Prozess endet. Der nächste Start beginnt von vorn. Android meldet das Ende verzögert: Öffnet der
  Nutzer die App vorher schon wieder, übernimmt die neue Activity das laufende Programm (`Kern.trenne`), und späte Meldungen der alten
  (`onStop`, `surfaceDestroyed`) zählen nicht mehr. Ist der Lauf da schon zu Ende (Spiel mit Zurück verlassen), beginnt über `Neustart` ein neuer.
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
- **Takt ohne Bild:** Holt das Programm schon das nächste Ereignis, ohne gezeichnet zu haben (etwa weil es eine Ananas aus einem Kniff
  gefangen und wieder `backe` gerufen hat), meldet der Host `warte` (`pizzahost::herd::WARTE`), und der `Zeichner` gibt den nächsten
  Takt frei. Windows und Linux kennen die Art nicht und übergehen sie.
- **Finger:** ohne Mausfang ist der erste Finger die linke Maustaste, zwei zusammen sind das Mausrad (K-210); dazu kommt seine Rohbewegung (`mausDX`), wie im Playground (`Fingermaus`). Will das Programm die Maus fangen und gibt es einen Touchscreen, erscheint
  die Handy-Steuerung des Playgrounds; der Sprungknopf, wenn `"Leertaste"` als ganzer Text in den Daten des Programms steht (der Playground
  sieht im Quelltext nach). Solange sie da ist, gehört auch der Bildschirmrand dem Spiel: „Zurück“ erst wischen, wenn die Systemleisten zu sehen sind.
- **Maus:** Der Klick ins Bild fängt sie (`requestPointerCapture`, Rohbewegung), Esc oder Fokusverlust gibt sie frei; dabei verschwindet die
  Handy-Steuerung, eine Berührung holt sie zurück. **Tastatur** wie im Fenster der EXE. **Gamepads** kennt der Herd nirgends: Steuerkreuz und
  Knüppel kommen vom System als Pfeiltasten an, die Knöpfe werden geschluckt (B wäre sonst „Zurück“).

## Fäden

| Faden | macht | darf |
|---|---|---|
| UI-Faden | Java, alle `Java_…`-Eingänge (Ausnahme: `Theke.vonSeite`) | nie auf das Programm warten; einzige Ausnahme `flaecheWeg` (höchstens 4 s) |
| `pizza-programm` | `laufen::fuehre_aus`, 16 MiB Stapel | in `Konsole::frage` und `herd_warte`/`ui_warte` blockieren |
| `pizza-herd` | `Zeichner`: Glut, Takte, Eingabezustand | besitzt all das allein; andere schicken `AnHerd` |
| `klang` | AAudio-Strom öffnen und schließen, schläft sonst | darf warten; mischt nur, solange kein Gerät da ist |
| Echtzeit-Faden von AAudio | `Wiedergabe::block_echtzeit` | **nie** warten, sperren, Speicher anfordern oder freigeben, protokollieren |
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
  bekommt Vortritt). Die Ansicht setzt je Bild nur so viel Text, wie das Gerät schafft. Ist sie weit zurück (`RUECKSTAND`), springt sie ans Ende
  (`Konsole::vorspulen`) und setzt das Übersprungene blockweise davor, sobald nichts Neues kommt (`hole_aelter`). Mitschrift und
  Ansicht behalten die letzten 5000 Zeilen (höchstens 256 KB). `Kern.leere` gibt den UI-Faden nach 8 ms wieder frei.

## Klang

Das Programm rechnet nichts im Echtzeit-Faden: Es liest Ereignisse, legt PCM ab und besorgt Platz; fertige Aufträge gehen über einen
sperrfreien Stapel zum Mischer (`host/src/wiedergabe/zulauf.rs`), der im Rückruf von AAudio direkt in dessen Puffer mischt (`aaudio.rs`).

- **Rate** des Geräts, der Mischer rechnet um. **Puffer:** zwei Stöße, nach jedem Aussetzer einer mehr.
- **Blenden:** Stopp, Pause, Tonfokus und neues Ausgabegerät in 30 ms; Pegel und Tonhöhe (Doppler) gleiten in 20 ms, unabhängig von der
  Blocklänge. Nur der allererste Klang setzt ohne Blende ein.
- **Verdeckt:** Der Strom ist geschlossen, die Spuren stehen. Einzelne Klänge, die ein Konsolen- oder Theke-Programm dann startet, entfallen
  (wie im Browser), Schleifen setzen beim Zurückkommen ein.
- **Kopfhörer oder Bluetooth weg:** sofort neuer Strom auf dem nächsten Gerät. **Gar kein Gerät:** einmal „Kein Ton: …“ im Protokoll, die Spuren
  laufen still nach der Uhr weiter, neuer Versuch alle 0,25 bis 4 s.
- **Tonfokus** (`Klang.java`) vom ersten Klang bis zum Programmende, solange die App zu sehen ist. Verloren: still, bei „leiser“ ein Fünftel; das
  Programm läuft weiter. Dauerhaft verloren (der Nutzer hat andere Musik gestartet): zurück erst, wenn die App wieder nach vorn kommt.

## Erweiterungsstellen

- **Fenster:** Eingaben als `zeichner::Tun` (Tasten, Zeiger, Knöpfe, Rohbewegung, Rad, Mausfang) – `Fenster.java` hat dafür native Methoden;
  `Nachricht.MAUSFANG` sagt, ob das Programm die Maus fangen will. Zeichnen hinter dem Trait `Grafik` (`GlutGrafik`, in Tests eine Attrappe).
- **Konsole:** Stücke in `konsole::stueck` (gleiche Namen und Zahlen in `Textblock.java`/`Konsole.java`), Farben in `Textblock.dazu`; eigene Anzeige/Eingabe des Hosts über `ereignis::Anzeige` und `laufen::Zeilenquelle`.
- **Theke:** neue Zutaten und Nachrichten brauchen hier nichts; Fenster-Befehle erkennt `theke::operation`.

## Theke

Die Seite `site/js/theke/` läuft unverändert in der WebView des Systems (in ihrem eigenen Prozess); alles andere ist Rust und Java.

- **Start:** Das Programm beginnt erst, wenn die WebView angelegt ist (`Theke::warte_auf_seite`). Gibt es keine, läuft kein Befehl: Meldung,
  Exit 2 (K-096). Stürzt ihr Prozess später ab oder beendet Android ihn, steht das ebenso in der Konsole; der Stand der Seite ist verloren,
  das Programm bekommt `geschlossen` und läuft aus. War da kein Fenster offen, kommt die Meldung erst, wenn das Programm wieder eines zeigt.
- **Programm → Seite:** höchstens ein Stück JavaScript (rund 128 KB) zugleich, das nächste erst nach der Quittung von
  `evaluateJavascript`; lange Nachrichten in Teilen. Ein neuer `baum` ersetzt, was noch wartet. Ab 4 MB wartet `ui_senden` auf die Seite.
- **Seite → Programm:** `window.ipc.postMessage`; ist das Fenster zu, zählt nichts mehr. Die geschlossene Seite räumt erst auf (Takte), wenn
  man sie nicht mehr sieht.
- **Zurück:** Meldet der Host `{"op":"warte"}`, bleiben die Ereignisse in der Seite, bis das Programm wartet (K-182, wie in `host/src/theke.rs`).
  Dann reiht die Seite auch `geschlossen` hinter ihnen ein, und bis das Programm es abgeholt hat, zählt keine seiner Nachrichten. Antwortet
  die Seite dem wartenden Programm 2 s nicht, geht `geschlossen` direkt hin. Meldet der Host nichts, geht es immer sofort direkt.
- **Abgeschottet:** nur die Dateien aus `assets/theke` (`shouldInterceptRequest`, sonst 404), jede Navigation wird abgewiesen, dazu die CSP der
  Seite; kein Netz, keine Dateien, kein Ausfüllen durch Passwortdienste, keine Nutzungsstatistik und keine Adressprüfung (Manifest).
- **Aussehen:** hell/dunkel und Schriftgröße setzt die Ansicht bei jeder neuen Activity ausdrücklich (`data-theme`, `textZoom`); mit zwei Fingern
  vergrößert man wie im Browser. Ränder und Tastatur hält `Huelle` frei, die WebView erfährt davon nichts; ein Feld mit Eingabe rückt ins Bild.
- **Alte WebView** (Geräte ohne Aktualisierungen, vor Chrome 87): bedienbar, aber Abstände (`gap`) fehlen und Beschriftungen auf Fortschrittsbalken sitzen falsch (`inset`).

- **Verweise** (K-184): Die Seite meldet `{"typ":"oeffne"}`; Rust prüft die Adresse (`pizzahost::verweis`), `Theke.java` gibt sie dem Browser.

## Fehlerbericht (K-191)

Jeder Lauf hat einen Ordner `files/diagnose/<Beginn in ms>` (die letzten vier bleiben): `protokoll` (Rust und Java hängen an dieselbe Datei an), `fahrt`
(`host/src/fahrt.rs`), `umgebung`, `absturz` (Merker mit Ursache), `ende` und `spur` (Androids Auskunft, ab Android 11), `bild.jpg` und `seite.json` (letztes
Verlassen der App). `Melden` läuft im eigenen Prozess `:melden` und packt alles samt Programm in eine ZIP-Datei. Hier nachstellen:

```sh
cd host && cargo build --release && cd ..
node host/android/nachstellen.js Meine-App-Fehler-2026-12-23-181500.zip
```

Das spielt jede Aufzeichnung mit dem Programm aus dem Bericht ab und nennt die erste Abweichung. Bilder eines Spiels:
`pizza-host --abspielen=<lauf>/fahrt --herd-bilder=bilder --herd-nur=120 programm.pkarton`.

## Was der Packer ersetzt

`AndroidManifest.xml`: `package` = `pizza.vorlage`, `android:label` = `PIZZA_NAME`, `versionCode` = `1`, `versionName` = `PIZZA_VERSION`. Klassen stehen dort mit vollem
Namen (`pizza.huelle.Huelle`), nichts leitet sich vom Paketnamen ab. Icon: `res/drawable-nodpi-v4/icon_vordergrund.png` (unkomprimiert, beliebige
quadratische PNG; das Motiv gehört in die mittleren zwei Drittel, weil Android rundum abschneidet). Programm: `assets/programm.pkarton`, am besten
unkomprimiert – dann wird es eingeblendet statt kopiert. Dazu bei Bedarf `assets/uebernahme.json` (K-190) und `assets/ohne_fehlerbericht` (K-191).
