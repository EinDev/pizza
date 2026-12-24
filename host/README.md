# pizza-host – nativer Host für `.pkarton`

Führt kompilierte pizza-Programme (`.pkarton` = ein WebAssembly-Modul, siehe `../HOST-ABI.md`) nativ aus
und baut daraus eigenständige **EXE**-Dateien. Engine: [`wasmi`](https://crates.io/crates/wasmi) (reines Rust,
Interpreter, keine JIT, deterministisch). Erlaubte Wasm-Features genau wie in `WASM.md` §1.4.

## Bauen

```sh
cd host
cargo build --release        # → target/release/pizza-host(.exe)
cargo test                   # ABI-Tests mit handgeschriebenen Wasm-Modulen
node test.js                 # Differenztest aller Beispiele gegen den Interpreter (braucht site/js/pizzaiolo.js)
node smoke-koeche.js         # Küchenbrigade: --koeche=4 (auch Chaos) = --koeche=1, --info „Köche: N“
```

## Ausführen

```sh
pizza-host [--info] [--schritte=N] [--saat=N] [--koeche=N] [--vorrat=ordner | --kein-vorrat] [--eingabe datei] programm.pkarton [args…]
pizza-host [--herd-bilder=ordner [--herd-nur=n,m]] [--herd-messung] spiel.pkarton
pizza-host [--aufzeichnung=datei | --abspielen=datei] programm.pkarton   # Lauf mitschreiben, genau wiederholen (K-191)
pizza-host [--vorrat=ordner] --vorrat-loeschen <kennung>
pizza-host [--vorrat=ordner] --vorrat-loeschen-alle
```

Optionen und Texte wie `bin/pizza.js` (K-082/K-088); `--hilfe` listet alle (der Differenz-Runner erkennt daran die Host-Fähigkeiten). `--version` zeigt `pizza-host 3.1.0 (pizza 3.1.0)` – die Paketversion aus `Cargo.toml` ist die Sprachversion.

| Ereignis | Ausgabe (Konsole) |
|---|---|
| `ausgabe` | stdout, mit Zeilenumbruch; `Bote.schreibe` (`umbruch: false`) ohne Umbruch |
| `fehlerausgabe` | stderr (rot bei TTY) |
| `warnung` | stderr: `⚠ text (Zeile z, Spalte s)` (gelb bei TTY) |
| `fehler` | stderr: `text` (+ Position bei `syntax`/`pizzafehler`) |
| `panik` | Hawaii-Banner nach stderr (rot/gelb bei TTY), Exit-Code 39 |
| `leeren` | ANSI-Clear, nur wenn stdout ein Terminal ist |
| `eingabe` | kein Echo (das macht das Terminal) |

- Farbe nur bei TTY und ohne `NO_COLOR` (wie `bin/pizza.js`).
- Exit-Code = Exit-Code des Programms (SPEC §12: 0, 1, 2, 3, 39). Liefert ein Modul einen anderen Code oder trappt es,
  meldet der Host `LaufzeitAnanas` mit dem festen Text `Ungefangene Ananas – LaufzeitAnanas: Interner Fehler im Ofen.`
  und der wasmi-Meldung im Feld `detail` (K-014/K-046), Exit 1. Läuft der Wirt-Stapel über, lautet der Text wie an der
  Stapelgrenze der Sprache `… Zu viele Pizzen übereinander (Stapelüberlauf).` (SPEC §14.4).
- Ladefehler (kein gültiges `.pkarton`, falsche ABI-Version): `{typ:"fehler", code:"HOST", art:"intern", text:"PizzaFehler HOST: …"}`, Exit 2 (K-043).
- Eingabe (`Bestellannahme.lies()` …): zeilenweise von **stdin**, EOF → `karton` (endgültig). Den Prompt gibt das Modul
  selbst per `schreibe` aus (K-011). Lange Zeilen werden nie gekürzt: passt eine Zeile nicht in `puffer_kap`, liefert
  `eingabe` die benötigte Länge, schreibt nichts und hält die Zeile für den nächsten Aufruf bereit (K-013). Mit `--eingabe datei`
  kommen die Zeilen aus der Datei (danach EOF) – für Tests.
- `--ereignisse-json`: jedes Ereignis als JSON-Zeile auf stdout, gleiches Schema wie `PizzaLang.run`
  (ARCHITEKTUR §1, EINGABE.md §2), zuletzt `{"typ":"ende","exitCode":…,"schritte":…,"zeitMs":…}`.
- Geht Ausgabe auf stdout verloren (Platte voll …), endet der Host mit `Ausgabe konnte nicht geschrieben werden: …` auf stderr und
  Exit 1 statt 0; eine geschlossene Pipe (`… | head`) ist kein Fehler.
- `--schritte=N` → Export `limit_setzen(N)` (keine Zahl → `Ungültiges Schrittlimit: …`, Exit 2); `--info` → Exit-Code/Schritte/Uhr am Ende nach stderr; `--debug` → zeigt bei
  internen Fehlern zusätzlich `detail: …`.
- **Zufall (K-077):** `--saat=N` → Export `saat_setzen(N)` vor `start` (keine Ganzzahl → `--saat braucht eine Ganzzahl.`, Exit 2).
  Ohne Option eine echte Saat und die Zeile `Saat: N` auf stderr (grau bei TTY) – nur wenn das Modul `saat_setzen` exportiert.
  Im JSON-Modus (`--ereignisse-json`, `PIZZA_EREIGNISSE_JSON`) gilt ohne `--saat` die feste Saat 42 ohne Anzeige (wie `optionen.zufallsSaat` fehlt).
- **Vorratskammer (K-079–K-081, K-106):** Importe `vorrat_lesen`/`vorrat_schreiben`; eine Datei je Kammer `<ordner>/<name>.json`
  bzw. mit Namensraum `<ordner>/<raum>/<name>.json` (Kennung `raum/name`) im Format `{"v":1,"name":…,"eintraege":[…]}`, atomar
  geschrieben (`<name>.json.<pid>.tmp` im selben Ordner + Umbenennen). Der Host prüft die Kennung selbst (höchstens ein `/`, Teile
  einzeln `[a-z0-9-]{1,40}`) und baut den Pfad nur aus den geprüften Teilen; ungültige Kennung → `vorrat_lesen` -1, `vorrat_schreiben` -1. Standardordner
  `%APPDATA%\pizza\vorrat` bzw. `$XDG_DATA_HOME/pizza/vorrat` (sonst `~/.local/share/pizza/vorrat`) – derselbe wie bei `bin/pizza.js`,
  CLI und EXE teilen sich also den Spielstand. `--vorrat=ordner` → anderer Ordner, `--kein-vorrat` → nur im Speicher (W0101).
  Jede Änderung erzeugt das Ereignis `vorrat` (JSON-Modus), die Konsole zeigt nichts an. Speichern fehlgeschlagen →
  `LaufzeitAnanas: Die Vorratskammer 'x' konnte nicht gespeichert werden.` (macht das Modul). Ordner nicht beschreibbar (Probedatei beim
  ersten `neu Vorratskammer`) → W0101, nur im Speicher. Vorhandene, aber unlesbare Datei → Hinweis auf stderr, die Kammer gilt als leer,
  vor dem ersten Speichern wird die alte Datei zu `<name>.json.kaputt` (Leseregel: HOST-ABI, wie `bin/pizza.js`).
- **Link (K-205):** Eine EXE hat keine Adresse: `link_lies` und `link_setze` liefern immer `0`.
- **Zwischenablage (K-187, `src/zwischenablage.rs`):** Import `zwischenablage_lege` ruft `Optionen.zwischenablage` (`Ablage`: Text → kopiert?)
  im Programm-Thread. `pizza-host`/EXE nehmen `zwischenablage::system()` (`arboard`: Windows, macOS, Linux mit X11 oder Wayland), geöffnet
  beim ersten `lege` und offen bis zum Ende – unter Linux liefert der Prozess den Inhalt selbst. Mit `--ereignisse-json`, `--ui-ereignisse`
  oder `--herd-bilder` bleibt die Zwischenablage unberührt (`nein`). Eine andere Hülle setzt `Ablage::neu(|text| …)`.
- **Stammtisch (SPEC §19, `src/stammtisch.rs`, Feature `stammtisch`):** Importe `stammtisch_tu`/`stammtisch_lies` gehen an `Optionen.stammtisch`. Ein
  eigener Faden hält den WebSocket zum Dienst (`tungstenite`; TLS unter Linux mit `rustls`, sonst die des Systems) und stellt ihn nach einem
  Abbruch wieder her – Fristen und Grenzen wie `ui/src/stammtisch.js`. Adresse: `--stammtisch=<adresse>` vor `PIZZA_STAMMTISCH` vor dem
  Wasm-Abschnitt `pizza-stammtisch`, den der Export im Playground schreibt; keine → W0105. Mit `--ereignisse-json`, `--ui-ereignisse`, `--herd-bilder`
  oder `--abspielen` geht der Host nie ins Netz; `--stammtisch-ereignisse datei` gibt Ereignisse vor. Eine wartende Theke weckt die Brücken-Nachricht
  `{"op":"wecke"}`. Am Programmende wartet der Host höchstens 2 s, bis das Letzte draußen ist. HTTP-Proxys kennt er nicht. Ohne Feature (Android) lehnt
  er Programme mit der Gruppe `stammtisch` ab, der Export schon vorher (`gruppen` in `ziele.json`).
- **Vorrat löschen (K-088/K-106), ohne Programmlauf:** `--vorrat-loeschen <kennung>` (auch `=<kennung>`, Kennung `name` oder
  `raum/name`) → `Vorrat '<kennung>' gelöscht.` bzw. `Vorrat '<kennung>' gibt es nicht.` (Exit 0), ungültige Kennung →
  `Ungültiger Kammername '<kennung>' (erlaubt: a–z, 0–9, '-', 1–40 Zeichen, mit Namensraum 'raum/name').` (Exit 2);
  `--vorrat-loeschen-alle` → `Alle Vorräte gelöscht.` (auch `<raum>/<name>.json` gültiger Kennung, leer gewordene Raum-Ordner werden entfernt);
  nicht Löschbares → je Kammer `Vorrat '<kennung>' konnte nicht gelöscht werden.` auf stderr, Exit 1.
- **Wanduhr (K-087):** Import `echtzeit_ms` = Systemzeit in ganzen ms; Testoption `--echtzeit=N` (fest, gerundet, wächst nicht).
- **Zeitzone (K-154, `src/ortszeit.rs`):** Import `zone_ms` = Ortszeit − UTC (ganze Minuten, Sommerzeit; Windows
  `SystemTimeToTzSpecificLocalTime`, Linux `localtime_r`/`tm_gmtoff`); Testoption `--zone=N` (ms, fest); mit `--echtzeit` ohne `--zone` 0.
- **Küchenbrigade (SPEC §17, HOST-ABI §2 Gruppe `kueche`, `src/kueche.rs`):** `kueche_auftrag` kopiert den Speicher der
  Hauptinstanz und verteilt die Stücke auf Koch-Threads (`std::thread::scope`, Stapel 16 MiB wie der Programm-Thread); jeder
  Koch hat eine eigene Klon-Instanz (eigener `Store`, gleiches `Module`), die innerhalb eines Laufs wiederverwendet wird, und
  ruft dort `kueche_stueck(auftrag, i)`. Bricht ein Stück ab, beginnen spätere Stücke nicht mehr (D3). Klone dürfen keine
  Ausgabe-/Ende-Imports rufen (Trap, nie Lauf-Abbruch); ein Trap im Klon als frühester Abbruch → interner Fehler (K-014).
  `--koeche=N`: `auto` (Standard: logische Kerne, höchstens 16) oder 1 … 64, `1` = keine Köche (das Modul arbeitet selbst).
  Klone × Speichergröße ≤ 50 % RAM. Lohnt sich die Speicherkopie nicht (feine Stücke, großer Speicher), arbeitet der Host bei
  Brigaden derselben Stückzahl ohne Köche und probiert es später wieder (K-104). Die Anzahl ist nie beobachtbar: gleiche
  Ereignisse, Exit-Codes, `schritte`, `zeitMs`. `--info` hängt bei Programmen mit Gruppe `kueche` ` · Köche: N` an (höchste
  tatsächlich genutzte Anzahl, K-100). Testoption `--kuechen-chaos=N`: zufällige Reihenfolge, Verzögerungen, frische Klone –
  Ergebnis muss gleich bleiben. Smoke-Test: `node smoke-koeche.js` (auch in CI). Messung (Windows, 24 logische Kerne,
  8 Stücke à 3,2·10⁶ Schritte): 1 / 2 / 4 / 8 Köche = 7,2 / 3,6 / 1,9 / 1,0 s (Speedup 7,0× bei 8).
- **Importprüfung (HOST-ABI §2):** vor dem Instanziieren; eine unbekannte Funktion →
  `PizzaFehler HOST: Dieses Programm braucht die Funktion 'pizza.x' (Gruppe g), die dieser Host nicht kennt – bitte pizza-host aktualisieren.`
  (Exit 2; Gruppe aus dem Namenspräfix, z. B. `ui_` → theke).

## EXE erzeugen

```sh
pizza-host exe programm.pkarton -o programm.exe
./programm.exe arg1 arg2
```

Ohne `-o` heißt die Ausgabe wie die Eingabe mit der EXE-Endung des Systems (Linux: ohne Endung). Wäre das die Eingabedatei selbst,
bricht der Befehl ab (Exit 2).

Die EXE ist eine Kopie des `pizza-host`-Binaries mit angehängtem `.pkarton`:

```
[pizza-host-Binary][pkarton-Bytes][u64 LE: Länge][8 Byte Magie "PKARTON1"]
```

Beim Start liest der Host sein eigenes Binary (`current_exe`), findet die Magie am Dateiende und führt das
eingebettete Programm aus. Die EXE versteht **dieselben Optionen** wie `pizza-host` direkt hinter dem Programmnamen
(`./programm --saat=42 Luigi 3`, `./programm --vorrat-loeschen spielstand`); ab dem ersten Argument, das nicht mit `--` beginnt,
gehen alle Argumente an `hauptgang`. Betriebssysteme ignorieren
angehängte Daten (PE-Overlay/ELF-Anhang), die EXE bleibt normal startbar und braucht keine weiteren Dateien.
`PIZZA_EREIGNISSE_JSON=1` schaltet auch in einer EXE die JSON-Ereignisausgabe ein.
Hinweis: eine angehängte Signatur (Authenticode) müsste nach dem Einbetten erfolgen.

**Terminal (Windows, Nutzerentscheidung):** Beim Einbetten wird das PE-Subsystem gesetzt (`karton::baue_exe`, gleich in
`site/js/exe.js`). Entscheidend ist die Importgruppe `theke` des `.pkarton` (Import `pizza.ui_*`, HOST-ABI §2):

| Programm | Subsystem | Doppelklick | aus einem Terminal gestartet |
|---|---|---|---|
| mit Theke | WINDOWS (2) | nur das Fenster, kein Terminal; Konsolen-Ausgaben gehen verloren | `AttachConsole(ATTACH_PARENT_PROCESS)` → Ausgaben/Eingabe im Terminal; umgeleitete Handles (`> datei`, Pipes) bleiben erhalten |
| ohne Theke | CONSOLE (3) | eigenes Terminal (für `Bote.sage`/`Bestellannahme`) | wie jedes Konsolenprogramm |

`pizza-host` selbst bleibt CONSOLE (CLI unverändert). Eine Theke-EXE ist ein Windows-Programm: eine interaktive
`cmd`/PowerShell **wartet nicht** auf sie (Prompt kommt sofort, `%ERRORLEVEL%`/`$LASTEXITCODE` bleiben leer). Exit-Code
und Warten: in Batch-Dateien, mit `start "" /wait programm.exe`, `Start-Process -Wait` oder aus Git-Bash/Node. Ohne
Terminal wird eine Meldung wie „WebView2 fehlt“ zusätzlich als Meldungsfenster gezeigt (`konsole::wichtige_meldung`).
Andere Systeme (ELF): nichts geändert.

Die EXE läuft nur auf dem Betriebssystem/der Architektur des verwendeten `pizza-host` – für andere Ziele
`pizza-host` dort (oder per `cargo build --target …`) bauen und damit einbetten.

## EXE-Download im Browser

Die Website baut die EXE **clientseitig** (`site/js/exe.js`, `PizzaExe`): Programm mit Pizzaiolo zu `.pkarton`
kompilieren → vorgebautes Host-Binary der gewählten Plattform aus `/bin/` laden → sha256 prüfen (SubtleCrypto;
in nicht sicheren Kontexten nur die Größe) → `.pkarton` + Trailer anhängen → Blob-Download. Ergebnis byte-gleich
mit `pizza-host exe` (geprüft von `node host/test-exe-js.js`).

Die Binaries baut `host/baue-ziele.sh <ausgabeverzeichnis>` (POSIX-sh, Linux/Docker-Stage `exe`):

| Ziel-ID | Rust-Target | Linker | Datei |
|---|---|---|---|
| `windows-x64` | `x86_64-pc-windows-msvc` (mit Theke, CRT statisch) | xwin (MSVC-CRT + Windows-SDK) + rust-lld | `pizza-host-windows-x64-<sha12>.exe` |
| `linux-x64` | `x86_64-unknown-linux-gnu` (glibc ≥ 2.34, gebaut auf Debian bookworm, Starter + eingebetteter Theke-Teil) | gcc + libwebkit2gtk-4.1-dev | `pizza-host-linux-x64-<sha12>` |
| `android` | `aarch64-linux-android`, `armv7-linux-androideabi`, `x86_64-linux-android` (Vorlage für den APK-Packer, unten) | Clang aus dem NDK + Android-SDK (`android/sdk.sh`, `android/baue.sh`) | `pizza-host-android-<sha12>.apk` |

Angeboten werden nur Varianten **mit** Theke-Fenster (Browser und nativ verhalten sich gleich); statische
Varianten ohne Fenster (früher `linux-x64` musl, `linux-arm64` musl) sind gestrichen.

Dazu `ziele.json` (`version`, `ziele: [{ id, name, triple, datei, endung, groesse, sha256, art, theke, voraussetzung }]`;
`art` nur bei Android: `"apk"`; `theke` = Fenster möglich (immer `true`), `voraussetzung` = Text für den EXE-Dialog). Die Dateinamen
enthalten den Inhalts-Hash → `immutable` cachebar. Auswahl per `PIZZA_ZIELE="windows-x64"` (Standard: alle);
scheitern `linux-x64` oder `android` (oder fehlt das Android-SDK), werden sie übersprungen (außer `STRICT_BUILD=1`), `windows-x64` muss gelingen.

**macOS** wird nicht gebaut: Cross-Linken braucht das Apple-SDK (oder zig/cargo-zigbuild), Apple-Silicon-Binaries
müssen signiert sein und heruntergeladene Dateien landen in der Gatekeeper-Quarantäne. Auf einem Mac selbst:
`cargo build --release` und `pizza-host exe …` funktionieren (ungetestet).

### Android: APK im Browser packen und signieren

Ziele mit `"art": "apk"` in `ziele.json` baut `PizzaExe.baue` mit `site/js/apk.js` (`PizzaApk`, erst bei Bedarf geladen, ohne
Abhängigkeiten): Vorlage laden und prüfen → Platzhalter im Binär-Manifest ersetzen → ZIP neu schreiben → signieren.

- **Manifest:** `package` `pizza.vorlage` → `pizza.app.p<20 Hex-Zeichen>` (SHA-256 der Projekt-ID; gleiches Projekt = gleiche App, ein
  neuer Export aktualisiert sie), `PIZZA_NAME` → Projektname, versionCode → Minuten seit 2020, `PIZZA_VERSION` → Datum und Uhrzeit
  (UTC). Fehlt ein Platzhalter, bricht der Packer ab. Ein eigenes App-Symbol (PNG, quadratisch, ≤ 1024 Punkte, Option `symbol`)
  ersetzt alle PNG-Dateien, auf die `android:icon` zeigt, bei einem adaptiven Symbol dessen Vordergrund (Startprogramme beschneiden
  ihn: Wichtiges gehört in die mittleren zwei Drittel); sonst bleibt das der Vorlage.
- **ZIP:** Reihenfolge der Vorlage, feste Zeiten, `assets/programm.pkarton` ungepackt am Ende; Ungepacktes auf 4 Byte, `.so` auf
  16 KiB ausgerichtet. Gleiche Eingaben ergeben bis auf die Signatur gleiche Bytes. Die APK wird nie als Ganzes kopiert (Handys).
- **Signatur:** APK Signature Scheme v2 und v3, ECDSA P-256 mit SHA-256 (WebCrypto – also nur über https oder localhost).
- **Schlüssel:** entsteht beim ersten Export im Browser und bleibt in dessen IndexedDB (`pizza-android`), samt selbst signiertem
  Zertifikat ohne persönliche Angaben. Android nimmt Updates nur mit demselben Zertifikat an; deshalb gibt es eine Sicherungsdatei
  (`PizzaApk.schluessel.sichern`/`laden`). Sie ist **nicht verschlüsselt** und geheim zu halten.

- **Vorhandene Schlüssel und fester Paketname (K-189):** `PizzaApk.schluessel.oeffne(bytes, passwort)` liest PKCS#12-Dateien (`site/js/p12.js`,
  erst dann geladen; RSA 2048 … 4096, EC P-256) samt Original-Zertifikat, `merke`/`fremde`/`vergiss` verwalten sie als nicht auslesbare
  CryptoKeys. Die Option `paket` ersetzt die Kennung aus der `projektId`. Der Dialog füllt `paket`, `versionCode`, `versionName`,
  Name und Symbol aus `android` in `pizza.json` vor.
- **`assets/uebernahme.json`** (nur mit `android.uebernahme`, für K-190): UTF-8-JSON ohne BOM, ungepackt, z. B.
  `{"kammer":"altdaten","namensraum":"verzugsrechner","einstellungen":"fall","webspeicher":"https://appassets.androidplatform.net"}`.
  `kammer` immer, `namensraum` optional, von den beiden Quellen mindestens eine; nur diese Felder, alles Texte.

Tests: `node ui/test/apk.mjs` (Format, ohne SDK), `node ui/test/p12.mjs` (Schlüsseldateien), `node host/test-apk-js.js` (aapt2, apksigner, zipalign; mit `PIZZA_APK_GERAET=1`
auch Installation und Update auf dem verbundenen Gerät).

**Dialog** (`ui/src/exe-dialog.js`, `ui/src/android-dialog.js`): Android ist auf Android-Handys vorgewählt. Name und Symbol (jedes Bild,
verkleinert auf 432 × 432 mit dem Inhalt in den sichtbaren mittleren zwei Dritteln) stehen als Feld `app` am Projekt. Ein Update braucht
Schlüssel UND `projektId`; Projekt-IDs gelten aber nur in einem Browser. Der Playground merkt sich deshalb die gebauten Apps
(`localStorage["pizza.androidApps"]`), legt sie der Sicherungsdatei als `apps: [{ kennung, name }]` bei (`PizzaApk.schluessel.laden`
überliest das Feld) und bietet nach dem Laden Apps ohne Projekt unter „Installierte App“ zum Aktualisieren an. Weder Schlüssel noch
Kennung stehen in Projekt-ZIPs oder geteilten Links. Die Vorlage wird mit Fortschritt direkt in einen Puffer bekannter Größe gelesen.
Tests: `ui/test/android.mjs`, `e2e/tests/24-android-dialog.test.mjs` (künstliche Vorlage, echter Packer).

### Hinweise für Nutzer

- **Windows:** Die EXE ist **nicht signiert**. SmartScreen warnt evtl. („Der Computer wurde durch Windows geschützt“
  → „Weitere Informationen“ → „Trotzdem ausführen“); manche Virenscanner melden unbekannte, unsignierte EXEs
  (heuristisch). Konsolenprogramme öffnen beim Doppelklick ein Terminal; Programme mit Theke starten ohne Terminal
  (aus der Eingabeaufforderung gestartet, erscheinen ihre Ausgaben dort).
- **Linux:** Browser-Downloads sind nicht ausführbar: `chmod +x programm-linux-x64 && ./programm-linux-x64`.
  Braucht glibc ≥ 2.34; Programme mit Theke-Fenster zusätzlich WebKitGTK 4.1 (Debian/Ubuntu: `sudo apt install libwebkit2gtk-4.1-0`,
  Fedora: `sudo dnf install webkit2gtk4.1`). Fehlt es, meldet ein Theke-Programm genau das beim Start (Exit 2);
  Programme ohne Theke laufen auch ohne WebKitGTK.
- **Android:** ab 8.0. Die APK kommt nicht aus dem Play Store: Der Browser bzw. die Dateien-App braucht einmal die Erlaubnis „unbekannte
  Apps installieren“, Google Play Protect warnt eventuell („Weitere Details“ → „Trotzdem installieren“). Ein neuer Download desselben
  Projekts aktualisiert die App, Vorratskammern bleiben; mit einem anderen Schlüssel lehnt Android ab („Konflikt mit einem vorhandenen
  Paket“) – dann die Sicherung laden oder die App deinstallieren. Google weitet 2027 die Prüfung registrierter Entwickler auf alle Apps
  aus ([Android developer verification](https://developer.android.com/developer-verification/guides)): Apps ohne Registrierung lassen sich
  dann laut Google nur noch per `adb` oder über den erweiterten Ablauf auf dem Gerät installieren.

## Theke (Fenster, THEKE.md §4)

- Feature `theke` (Standard): Fenster über die System-WebView mit **wry + tao** (Windows: WebView2, Linux: WebKitGTK 4.1).
  `--no-default-features` baut ohne Fenster (`ui_warte` → -1, Abfrage → 0, das Modul meldet W0100).
- Renderer = **unverändert** `site/js/theke/` (fenster.html/js/css, theke.js/css) – dieselbe Engine wie im Browser.
  `build.rs` bettet die Dateien per `include_bytes!` ein; ausgeliefert über das Custom-Protocol `theke://lokal/`
  (WebView2: `http://theke.localhost/`), passend zur CSP `script-src 'self'`. Kein Server, kein Netzwerk.
- Ablauf: Programm im eigenen Thread, Hauptthread wartet; erst die erste `ui_senden`-Nachricht öffnet Event-Loop,
  Fenster (unsichtbar) und WebView; sichtbar beim ersten `baum`. Nachrichten werden bis `{"typ":"bereit"}` der Seite
  gepuffert und als JS-String an `pizzaThekeEmpfange` übergeben. Nutzer schließt das Fenster → `{"typ":"geschlossen"}`.
  **Ereignisse (K-182)** warten in der Seite (`fenster.js`), bis `bediene()` wartet: Der Host schickt dann die Brücken-Nachricht
  `{"op":"warte"}` (`laufen::WARTE`, über `Ui::Fenster.an`), die Seite antwortet mit genau einem Ereignis. So führt der Renderer
  Getipptes nach, das ein langsamer Rückruf sonst überschriebe. Das X meldet der Host der Seite mit `{"op":"geschlossen"}`; bis das
  Programm es abgeholt hat, bleibt das Fenster zu, auch wenn der laufende Rückruf `zeige()` ruft.
  **Verweis (K-184):** `{"typ":"oeffne","url":…}` geht nicht ans Programm. `src/verweis.rs` prüft die Adresse und startet ohne Shell
  `xdg-open` (Linux), `open` (macOS) bzw. `ShellExecuteW` (Windows). Die Seite selbst darf nicht wegnavigieren und keine Fenster öffnen.
  **Vollbild (K-199):** `op: "vollbild"` schaltet das Fenster um (randlos auf dem aktuellen Bildschirm); den Stand bekommt die Seite mit
  `{"op":"huelle","vollbild":…}`, Esc kommt von ihr als `{"typ":"vollbild","an":false}`.
  Ein erneutes `fenster` durch `setzeTitel` ändert die vom Nutzer gezogene Größe nicht. Kein Neuladen der Seite: Kontextmenü nur in
  Textfeldern (`fenster.js`), Browser-Tasten wie F5 aus (WebView2).
  `op: "schliesse"` → Fenster zu. **Programmende = Fenster zu**, Prozess endet mit dem Exit-Code.
- **Kein Fenster möglich (K-096, Nutzerentscheidung):** Ein Programm mit Theke bricht vor dem ersten Wasm-Befehl ab
  (Meldung auf stderr, Exit 2, `--debug` zeigt Details) statt mit W0100 weiterzulaufen:
  - Linux ohne `DISPLAY`/`WAYLAND_DISPLAY` (z. B. SSH): `Dieses Programm braucht einen Bildschirm für sein Theke-Fenster. Es wurde keiner gefunden (…) – bitte in einer grafischen Sitzung starten.`
  - Windows ohne WebView2-Runtime (Vorprüfung per `wry::webview_version()`): `Dieses Programm braucht die Microsoft Edge WebView2 Runtime für sein Theke-Fenster. Bitte „Microsoft Edge WebView2 Runtime“ installieren (…).`
  - Scheitert das Fenster erst beim Öffnen (WebView lässt sich nicht erzeugen), endet der Prozess mit derselben Meldung
    (Linux: „… konnte nicht geöffnet werden (die WebView WebKitGTK 4.1 ließ sich nicht starten).“) und Exit 2.
  Theke-EXE ohne Terminal (Doppelklick): Meldung zusätzlich als Meldungsfenster; aus einem Terminal per `AttachConsole` dort.
  Programme ohne Theke laufen immer, auch ohne Anzeige. Test: `PIZZA_TEST_OHNE_WEBVIEW2=1` (Windows) simuliert die fehlende Runtime.
  **`PIZZA_KEIN_DIALOG=1` (Tests/CI/Agenten):** nie ein sichtbarer Dialog – kein Meldungsfenster (Meldung nur auf stderr),
  Windows-Fehlerdialoge aus (`SetErrorMode`, WER ohne UI), Theke-Fenster bleibt unsichtbar. Alle Test-Skripte
  (`host/test*.js`, `smoke-koeche.js`, `tests/differenz`, `cargo test` über `tests/gemeinsam`) setzen es.
  `PIZZA_TEST_KEIN_STDERR=1` simuliert (nur zusammen damit) den Doppelklick-Fall ohne stderr.
- **Ausnahmen (fensterlos, W0100 wie bisher):** `PIZZA_THEKE=0` (Tests/CI), JSON-Modus (`--ereignisse-json`,
  `PIZZA_EREIGNISSE_JSON`, außer `PIZZA_THEKE=1`) und `--ui-ereignisse`.
- **Linux: WebKitGTK fehlt (K-083)** → ein Programm mit Theke startet gar nicht erst, sondern meldet auf stderr
  `Dieses Programm braucht WebKitGTK 4.1 für sein Theke-Fenster. Installieren mit: sudo apt install libwebkit2gtk-4.1-0 (Debian/Ubuntu) bzw. sudo dnf install webkit2gtk4.1 (Fedora).`
  und endet mit Exit 2 (`--debug` zeigt die Meldung des Laders). Programme ohne Theke laufen normal.
  Möglich macht das der **Starter** (`src/starter.rs`, Feature `starter`): Ein gegen WebKitGTK gelinktes ELF startet
  ohne die Bibliothek überhaupt nicht („error while loading shared libraries …“). Ausgeliefert wird deshalb ein
  Binary ohne wry/tao (nur glibc), das das vollständige `pizza-host` mit Theke („Theke-Teil“) als Bytes enthält.
  Braucht das Programm die Importgruppe `theke` (gleiches Kriterium wie das PE-Subsystem), prüft der Starter per
  `dlopen("libwebkit2gtk-4.1.so.0")` und danach die Anzeige (K-096), schreibt den Theke-Teil (bei einer EXE samt `.pkarton`) in eine `memfd`-Datei
  und startet ihn per `exec` mit denselben Argumenten – Fenster, Ausgaben und Exit-Code wie bisher, nichts auf der
  Platte. Alles andere führt der Starter selbst aus. Gebaut von `baue-ziele.sh` in zwei Schritten (erst Theke-Teil,
  dann `--no-default-features --features starter,herd,stammtisch` mit `PIZZA_THEKE_EXE=<theke-teil>`); ohne `PIZZA_THEKE_EXE`
  meldet ein Starter bei Theke-Programmen „ohne Theke-Teil gebaut“. Test: `PIZZA_TEST_OHNE_WEBKIT=1` simuliert das Fehlen.
- Tests ohne Fenster: `--ui-ereignisse datei` (JSON-Lines, erschöpft → `{"typ":"geschlossen"}`).
- Smoke-Test mit (unsichtbarem) Fenster: `PIZZA_THEKE_SMOKE=1 cargo test --test theke -- --ignored fenster`
  (Linux/CI: `xvfb-run -a` davor). `PIZZA_THEKE_UNSICHTBAR=1` hält das Fenster unsichtbar.
- WebView-Daten: `%LOCALAPPDATA%\pizza\theke` bzw. `$XDG_DATA_HOME/pizza/theke` (nie neben der EXE).
- **Windows-Build:** MSVC-Ziel im Linux-Docker per `xwin --accept-license splat` (Lizenz vom Nutzer freigegeben;
  Cache-Mount `/opt/xwin`, ~630 MB) und `rust-lld`, `+crt-static` → eine EXE, die nur System-DLLs importiert
  (kein `vcruntime`, kein `WebView2Loader.dll` – der Loader ist statisch gelinkt). mingw/gnu geht nicht: dessen
  Loader-Anbindung bräuchte `WebView2Loader.dll` neben der EXE. Erster Build ~4 min (xwin-Installation + SDK-Download),
  danach mit Cache wenige Sekunden bis ~1 min.

## Herd (Spielfenster, HERD.md §7.1, K-130)

Programme mit Importgruppe `herd` (Modul `herd` = Kern-Exporte, `pizza.herd_*`, HOST-ABI §2) laufen auf dem **nativen Kern**
(`herd/kern`, Pfad-Abhängigkeit) und zeichnen mit der **Glut** (`herd/glut`, wgpu) in ein **winit-Fenster** – ohne HTML.

- **Anbindung (`src/herd.rs`, immer gebaut):** je Kern-Export eine wasmi-Hostfunktion, die die gleichnamige Methode von
  `herd_kern::Kern` ruft (alle 51 Exporte, die Laufzeit importiert 46). Der Kern-Speicher ist ein Host-`Vec<u8>`: `puffer(len)` liefert
  Versatz 8 (nie 0 – 0 heißt „leer“ wie in kern-wasm), Zeiger-Argumente werden zu Slices darin (wächst bei Bedarf); das Bildpaket
  liegt virtuell ab `0x40000000` (`bild_zeiger`). `herd_schreibe`/`herd_lies` kopieren zwischen Programm- und Kern-Speicher,
  `herd_warte` = `ui_warte` (gleiche Quelle), `herd_senden` → Ereignis `{"typ":"herd","art":…}` (JSON des Moduls unverändert, `art`
  zuerst – bitgleich mit Interpreter/Wasm) und Bildpaket (`Kern::paket()`) an den Renderer; `herd_senden(fenster)` öffnet eine
  geschlossene Quelle wieder; ist das Fenster schon offen (`setzeTitel`), bekommt der Renderer stattdessen `titel` und ändert nur
  die Titelzeile. `herd_kern(1)` → 1. Der Kern entsteht beim ersten Aufruf (eine Welt je Lauf).
  Klone (Küchenbrigade): alle `herd.*`/`pizza.herd_*` sind Trap (`Klon rief herd.x`). Unbekannter Import `herd.x` → K-043 mit
  `(Gruppe herd)`. Testhilfe `PIZZA_TEST_OHNE_HERD_KERN=1`: `herd_kern(1)` meldet `PizzaFehler HOST: Der Herd-Kern fehlt (kern.wasm).`
  (Exit 2), `herd.*` trappen.
- **Fenster (`src/herd_fenster.rs`, Feature `herd`, Standard):** Programm-Thread (wasmi + Kern, 16 MiB Stapel) ↔ Hauptthread
  (winit-Ereignisschleife + Glut `Ziel::Fenster`). Das Bildpaket geht als Nutzerereignis (`EventLoopProxy`) zum Hauptthread, wird
  gezeichnet und präsentiert (VSync, `PresentMode::Fifo`), **danach** fordert der Hauptthread den nächsten Takt an – wie
  `site/js/herd/zeichner.js`: `{"typ":"takt","anzahl":n,"tasten":[…],"maus":[x,y],"knoepfe":k}`, 60 Takte/s, höchstens 4 nachgeholt
  (Rest verfällt), schneller als 60 Hz → warten (`ControlFlow::WaitUntil`). **Anlauf:** sichtbar wird das Fenster erst mit dem ersten
  gezeichneten Bild, und erst dann beginnt die Takt-Uhr (halber Schritt versetzt, HERD.md §5) – das erste Bild holt nichts nach.
  Fenster erst beim ersten `fenster`-Ereignis; Größe = Spielfeld
  (logische Pixel, bei Bedarf seitentreu auf 90 % des Bildschirms verkleinert), frei veränderbar, HiDPI über Gerätepixel; die Glut
  passt das Spielfeld seitentreu ein (Ränder = Hintergrund). Eingabe: Tastennamen wie `Tastatur` (K-110: `Leertaste`, `Links`, …,
  Zeichen wie getippt, dazu `Umschalt`/`Strg`/`Alt`, keine weiteren Modifikatoren, keine Wiederholungen; Loslassen über die physische
  Taste), kurz gedrückte Tasten/Knöpfe kommen einmal mit, Maus/Touch in Spielfeld-Koordinaten (links 1, rechts 2, Mitte 4, Touch 1, zwei Finger = Rad),
  Fokusverlust = alles losgelassen. **Mausfang (K-155):** `{"art":"mausfang","an":…}` vom Programm setzt den Wunsch; der nächste
  Klick ins Fenster (kommt wie jeder Klick an) fängt die Maus: `set_cursor_grab(Locked)`, sonst `Confined` (Windows), Zeiger aus; Bewegung dann aus
  `DeviceEvent::MouseMotion`, sonst aus dem Zeigerweg (logische Pixel). Esc (verschluckt), Fokusverlust, `an:false` und Fenster zu
  geben frei. Takt-Felder `bewegung`/`rad` nur ≠ 0, `gefangen` nur bei Wechsel, frühestens im Takt nach dem
  fangenden Klick. Tasten, die schon vor dem Fokus gehalten waren, zählen erst neu gedrückt.
  Schließen → `{"typ":"geschlossen"}`; `schliesse` des Programms → Fenster zu (ein späteres `fenster` öffnet ein neues);
  **Programmende = Fenster zu**, Prozess endet mit dem Exit-Code. Adapter: im Fensterbetrieb die **echte GPU** (`Adapter::Gpu`),
  ohne passenden Adapter Software-Rückfall (WARP/lavapipe); `HERD_SOFTWARE=1` und `PIZZA_KEIN_DIALOG` erzwingen Software,
  `PIZZA_KEIN_DIALOG`/`PIZZA_HERD_UNSICHTBAR` halten das Fenster unsichtbar. Zeichenfehler → Meldung, Fenster zu, `geschlossen`.
- **Kein Fenster/keine GPU (K-130 wie K-096):** Vorprüfung **vor dem ersten Wasm-Befehl** (Anzeige, winit-Ereignisschleife,
  irgendein Grafikadapter per Wegwerf-Instanz) → Meldung auf stderr (ohne Terminal als Meldungsfenster, nie mit `PIZZA_KEIN_DIALOG`),
  Exit 2, `--debug` zeigt `detail`:
  - `Dieses Programm braucht einen Bildschirm für sein Herd-Fenster. Es wurde keiner gefunden (weder DISPLAY noch WAYLAND_DISPLAY nutzbar, z. B. in einer SSH-Sitzung) – bitte in einer grafischen Sitzung starten.`
  - `Dieses Programm braucht für sein Herd-Fenster einen Grafiktreiber (Windows: DirectX 12, Linux: Vulkan oder OpenGL). Es wurde keiner gefunden – bitte den Grafiktreiber installieren bzw. aktualisieren (Linux ohne Grafikkarte: Mesa, z. B. sudo apt install mesa-vulkan-drivers bzw. sudo dnf install mesa-vulkan-drivers).`
  - Linux ohne libxkbcommon bzw. (unter X11) libxkbcommon-x11, die winit per `dlopen` lädt: `Dieses Programm braucht für sein Herd-Fenster die Tastaturbibliotheken …`
    (Debian/Ubuntu: `sudo apt install libxkbcommon0 libxkbcommon-x11-0`, Fedora: `sudo dnf install libxkbcommon libxkbcommon-x11`).
  - scheitert erst das Öffnen: `Das Herd-Fenster dieses Programms konnte nicht geöffnet werden.` (Glut ohne jeden Adapter: Grafiktreiber-Meldung).
  Testhilfen: `PIZZA_TEST_OHNE_ANZEIGE=1`, `PIZZA_TEST_OHNE_GRAFIK=1`, `PIZZA_TEST_OHNE_XKB=1` (wirken vor jedem Zugriff auf Anzeige/GPU).
- **Fensterlos mit W0104:** JSON-Modus (außer `PIZZA_HERD=1`), `--ui-ereignisse datei` (takt-Zeilen, erschöpft → `geschlossen`),
  `PIZZA_HERD=0`, Build ohne Feature `herd`. Theke + Herd in einem Programm ist P0013 (kommt nie bis zum Host); käme eins an, gilt der Herd.
- **Offscreen `--herd-bilder=ordner [--herd-nur=n,m]`:** ohne Fenster, Glut im Programm-Thread auf dem Software-Adapter; jedes Bild
  wird gezeichnet (Ressourcen kommen als Deltas), gespeichert werden die gewählten (sonst alle) als `<ordner>/bild-<nr>.png` in
  Spielfeldgröße. Takte aus `--ui-ereignisse`, sonst erzeugt der Host `{"typ":"takt","anzahl":1}` bis Bild 60 bzw. bis zur höchsten
  Nummer aus `--herd-nur`, danach `geschlossen`. Mit `--ereignisse-json` kombinierbar.
- **`--herd-messung`:** je Sekunde eine Zeile auf stderr, z. B.
  `Herd: 60 Bilder/s (60 Takte) · Bildzeit 16,67 ms · Programm 1,20 ms (7 %) · Kern 0,85 ms (5 %) · Glut 2,10 ms (13 %) · 4 Draw-Calls · 10000 Instanzen (2D 10000, 3D 0)`
  – Programm = Zeit vom angenommenen Takt bis zum gesendeten Bild ohne Kern und ohne die Anbindung (offscreen zeichnet sie im
  Programm-Thread); Kern = `takt`, `bild`, Hashes; Glut = `glut.bild` (Hauptthread bzw. offscreen); Draw-Calls/Instanzen des letzten
  Bildes. Dazu je Fenster der **Anlauf**: `Herd-Anlauf: Glut angelegt in … ms` und für die ersten 30 Bilder je eine Zeile
  `Herd-Anlauf: Bild 2 · 602,76 ms nach Fenster · Abstand 17,69 ms · 1 Takt · Programm 0,04 ms · Kern 0,04 ms · Glut 0,41 ms`.
  Gemessen wird mit VSync (die Takt-Uhr begrenzt ohnehin auf 60 Bilder/s).
- **EXE:** PE-Subsystem WINDOWS bei Gruppe `herd` (wie Theke; `karton.rs`, `site/js/exe.js`). **Linux:** der glibc-Starter führt
  Herd-Programme **selbst** aus (Features `starter,herd`; winit lädt X11/Wayland/xkbcommon, wgpu Vulkan/EGL/GL per `dlopen`); der
  Theke-Teil wird nur mit `theke` gebaut. `baue-ziele.sh` prüft per `readelf -d`, dass der Starter keine Fenster-/Grafikbibliothek
  als NEEDED hat, und schreibt die NEEDED-Liste ins Build-Log; `ziele.json` nennt je Ziel `gruppen` (inkl. `herd`) – danach gibt
  `site/js/exe.js` den EXE-Download für Herd-Programme frei.

### Vom Nutzer auszuführen (echtes Fenster, echte GPU)

Agenten öffnen nie ein Fenster und nutzen nie die GPU. Bitte nur starten, wenn kein Spiel läuft:

```sh
cd host && cargo build --release
# Herd-Beispiel kompilieren (oder im Playground als EXE herunterladen und diese mit denselben Optionen starten):
node -e "global.PizzaLang=require('../site/js/pizza.js');const P=require('../site/js/pizzaiolo.js');const fs=require('fs');fs.writeFileSync('teigball.pkarton',P.kompiliere(fs.readFileSync('../site/beispiele/herd/teigball/hauptgang.pizza','utf8')).pkarton)"
target/release/pizza-host teigball.pkarton                     # Fensterlauf (Pfeiltasten, Leertaste; Schließen beendet)
target/release/pizza-host --herd-messung teigball.pkarton      # GPU-Messung: eine Zeile je Sekunde auf stderr
HERD_SOFTWARE=1 target/release/pizza-host --herd-messung teigball.pkarton   # Vergleich auf WARP
```

## Größe & Geschwindigkeit

Release-Profil: `opt-level = "z"`, LTO, `codegen-units = 1`, `strip`, `panic = "abort"`; nur die wasmi-Crates
mit `opt-level = 3` (reines `"z"` macht die Engine ~25 % langsamer, so ist sie gleich schnell wie `3`).
wasmi ohne `wat`/`memory64`. Größen ohne Theke (nur Tests/CLI): Windows-msvc 1,1 MB, Windows-gnu 1,3 MB.
Mit Theke (wry/tao): Windows-msvc 1,56 MB, Windows-gnu 1,74 MB, Linux-glibc 1,99 MB (+ dynamisch WebKitGTK/GTK).
Linux-Download = Starter (~1 MB) + eingebetteter Theke-Teil (~2 MB).

**Mit Herd (H5, Kern + Glut/wgpu-DX12 + winit + png; Kern mit `opt-level = 3`):** Windows-msvc (lokal, `cargo build --release`)
vorher 1 698 816 Bytes (1,62 MiB) → nachher **4 411 904 Bytes (4,21 MiB)** – Ziel ≤ 6 MB (K-130) erfüllt.
Docker-Bau (`baue-ziele.sh`): Windows-msvc **4 632 064 Bytes (4,42 MiB)**; Linux-Starter (Herd + eingebetteter Theke-Teil) **9 288 216 Bytes (8,86 MiB)**, `readelf -d` NEEDED nur `libgcc_s.so.1`, `libm.so.6`, `libc.so.6` – keine X11-/Wayland-/xkbcommon-/Vulkan-/GL-Bibliothek (K-130).

## Aufbau

| Datei | Inhalt |
|---|---|
| `src/laufen.rs` | HOST-ABI: Imports `pizza.*`, Argumentprotokoll, `start`, Trap → `LaufzeitAnanas`, Panik-Abbruch |
| `src/ereignis.rs` | Ereignisse, Konsolen- und JSON-Ausgabe |
| `src/karton.rs` | Einbetten/Finden des `.pkarton` in der EXE, PE-Subsystem (Theke → WINDOWS) |
| `src/konsole.rs` | Windows: an das Eltern-Terminal anhängen, Meldungsfenster ohne Terminal |
| `src/main.rs` | Kommandozeile |
| `src/theke.rs` | Theke-Fenster (wry/tao), Custom-Protocol, Brücke |
| `src/herd.rs` | Gruppe herd: Kern-Exporte als Hostfunktionen, Kern-Puffer, `herd_*`, Messung |
| `src/herd_fenster.rs` | Herd-Fenster (winit + Glut), Takt-Planung, Eingabe, Vorprüfung, Offscreen-PNG |
| `src/stammtisch.rs` | Stammtisch: WebSocket zum Dienst, Wiederkehr, Wecken der Theke, vorgegebene Ereignisse |
| `src/starter.rs` | Linux-Starter: WebKitGTK-Probe, Meldung, Theke-Teil per memfd + `exec` |
| `build.rs` | bettet `site/js/theke/` ein (Starter: zusätzlich den Theke-Teil aus `PIZZA_THEKE_EXE`) |
| `tests/theke.rs` | `ui_senden`/`ui_warte`, `--ui-ereignisse`, Fenster-Smoke-Test |
| `tests/herd.rs` | Herd: Importe/Kopierweg gegen den Kern, Kern fehlt, Klone, Vorprüfung, `--ui-ereignisse`, Beispiele bitgleich mit `.herd-erwartet`, Offscreen-PNG gegen `tests/herd/wuerfel-30.png` (K-129) – fensterlos, Software-Adapter |
| `tests/abi.rs` | ABI-Tests (WAT) |
| `tests/kommandozeile.rs` | Optionswerte wie `bin/pizza.js`, Argumente ohne gültiges UTF-8, verlorene Ausgabe, `exe` nie über die Eingabe |
| `test.js` | Differenztest gegen den Interpreter |
| `smoke-stammtisch.mjs` | zwei Programme mit Theke-Fenster am echten Dienst (`xvfb-run -a node host/smoke-stammtisch.mjs`): Wecken, `wss://`, Neustart, Abschied |
| `test-exe-js.js` | Test für `site/js/exe.js` (byte-gleich mit `pizza-host exe`, EXE läuft) |
| `test-apk-js.js` | Test für `site/js/apk.js` mit den Android-Werkzeugen (überspringt sich ohne SDK) |
| `baue-ziele.sh` | Cross-Builds + `ziele.json` für den Browser-Download |
| `tests/demo.pkarton` | kleines Test-Modul (aus `tests/exe.rs`, `--ignored fixture`) |

wasmi-Konfiguration nach HOST-ABI §6: Rekursionstiefe 65 536 Wasm-Aufrufe, Wert-Stapel bis 64 MiB.
Imports, die ein Modul nicht nutzt, schaden nicht. JSON-Zahlen werden wie JS `String(x)` formatiert (`1e+21`, `1e-7`).
