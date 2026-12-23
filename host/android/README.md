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
- **Fenster zu** (`schliesse`, Zurück): Die Konsole erscheint erst nach 200 ms (`Huelle.zurKonsole`) – meist ist das Programm da schon zu Ende.
- **Zurück**: Herd und Theke bekommen `geschlossen` wie beim Schließen des Fensters; reagiert das Programm nicht, verlässt ein zweites Zurück
  die App. In der Konsole verlässt Zurück die App.
- **Ende**: Konsolenprogramme bleiben mit Exit-Code lesbar. Programme mit Fenster schließen die App, außer sie enden mit Fehler, mit
  Exit-Code ≠ 0 oder hatten nie ein Fenster – dann steht dort die Mitschrift.
- **Activity beendet** (`isFinishing`): Der Prozess endet. Der nächste Start beginnt von vorn. Android meldet das Ende verzögert: Öffnet der
  Nutzer die App vorher schon wieder, übernimmt die neue Activity das laufende Programm (`Kern.trenne`), und späte Meldungen der alten
  (`onStop`, `surfaceDestroyed`) zählen nicht mehr.
- Nimmt Android der verdeckten App den Prozess weg, ist der Lauf verloren – wie bei einem Neustart des Rechners. Vorratskammern sind da längst
  geschrieben (atomar, `files/vorrat`).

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

- **Fenster:** Eingaben als `zeichner::Tun` (Tasten, Zeiger, Knöpfe, Rohbewegung, Rad, Mausfang) – `Fenster.java` hat dafür native Methoden, auch
  `bewegung` und `gefangen` für die Handy-Steuerung; `Nachricht.MAUSFANG` sagt, ob das Programm sie will. Zeichnen hinter dem Trait `Grafik`
  (`GlutGrafik`, in Tests eine Attrappe).
- **Klang:** `mod geraet` in `host/src/wiedergabe.rs` für `target_os = "android"`; bis dahin meldet der Host „Kein Ton“ ins Protokoll und das Programm läuft
  stumm. `Wiedergabe::pausiere` hält die Spuren an, das Gerät bekommt so lange Stille.
- **Konsole:** Stücke in `konsole::stueck`; eigene Anzeige/Eingabe des Hosts über `ereignis::Anzeige` und `laufen::Zeilenquelle`.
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

## Was der Packer ersetzt

`AndroidManifest.xml`: `package` = `pizza.vorlage`, `android:label` = `PIZZA_NAME`, `versionCode` = `1`, `versionName` = `PIZZA_VERSION`. Klassen stehen dort mit vollem
Namen (`pizza.huelle.Huelle`), nichts leitet sich vom Paketnamen ab. Icon: `res/drawable-nodpi-v4/icon_vordergrund.png` (unkomprimiert, beliebige
quadratische PNG; das Motiv gehört in die mittleren zwei Drittel, weil Android rundum abschneidet). Programm: `assets/programm.pkarton`, am besten
unkomprimiert – dann wird es eingeblendet statt kopiert.
