# pizza v3.1 – Playground

[![CI](https://github.com/EinDev/pizza/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/EinDev/pizza/actions/workflows/ci.yml)

**pizza** ist eine Programmiersprache, die aussieht wie Java, aber riecht wie eine Holzofen-Pizzeria:
Klassen heißen `klasse`, Exceptions heißen `Ananas`, Listen sind Bleche, Maps Speisekarten, und wer eine
Endlosschleife baut, hört: „Die Pizza ist noch im Ofen.“ Der Playground ist eine statische Web-App mit Editor – der Interpreter
läuft komplett im Browser (Web Worker), der Server liefert nur Teig, äh, Dateien aus.

Was sich seit pizza 3.0 geändert hat (und wie man umsteigt): [`CHANGELOG.md`](CHANGELOG.md).

## Schnellstart

```bash
docker compose -f compose.yaml -f compose.lokal.yaml up --build
```

Dann im Browser öffnen: <http://localhost:8080>. Stoppen mit
`docker compose -f compose.yaml -f compose.lokal.yaml down` (geteilte Projekte bleiben im Volume
`durchreiche-daten`; `down -v` löscht sie).

`compose.yaml` selbst veröffentlicht **keine** Ports (und setzt keinen `container_name`), weil das
Coolifys Proxy-Routing bricht. `compose.lokal.yaml` ergänzt für lokal nur den Playground-Port
(`127.0.0.1:8080`, änderbar über `PIZZA_PORT`).

### Build-Optionen

| Build-Arg       | Standard | Wirkung |
|-----------------|----------|---------|
| `SKIP_TESTS`    | `1`      | `0` = `npm test` läuft im Build; ein roter Test verhindert das Image. |
| `STRICT_BUILD`  | `0`      | `1` = ein fehlschlagender UI-Build (`ui/`) bricht das Image ab, statt auf das eingecheckte `site/js/app.bundle.js` zurückzufallen. |
| `SKIP_EXE`      | `0`      | `1` = keine nativen `pizza-host`-Binaries bauen (Stage `exe`: Rust + xwin (Windows-MSVC) + WebKitGTK 4.1 (Linux) + Android-NDK/-SDK (APK-Vorlage), führt `host/baue-ziele.sh /out` aus; Ergebnis unter `/bin/` inkl. `ziele.json`). |

```bash
SKIP_TESTS=0 docker compose build pizza               # über compose.yaml
docker build --build-arg SKIP_TESTS=0 --build-arg STRICT_BUILD=1 -t pizza-playground .
```

Das pizza-Image basiert auf `nginxinc/nginx-unprivileged` (läuft nicht als root, Port 8080) und hat
einen Healthcheck unter `/healthz`. Die Seite ist cross-origin-isoliert (COOP/COEP/CORP).

## Programme herunterladen

„Als Programm herunterladen“ baut aus dem aktiven Projekt eine Windows-EXE, ein Linux-Programm oder eine **Android-App** (`.apk`) – ganz im
Browser, der Server liefert nur die vorgebauten Host-Programme unter `/bin/`. Android-Apps signiert der Browser selbst und braucht dafür
WebCrypto, also `https://` oder `http://localhost`. Der Signaturschlüssel bleibt im Browser; Nutzer sichern ihn im Dialog, denn nur mit
ihm lassen sich installierte Apps aktualisieren. Einzelheiten: [`host/README.md`](host/README.md), App-Hülle:
[`host/android/README.md`](host/android/README.md).

## Teilen (Betrieb)

Geteilt wird über den eigenen, **internen** Dienst **Durchreiche** (`durchreiche/`, Node ohne Abhängigkeiten; Konzept
[`PROJEKTE.md`](PROJEKTE.md) §4, Vertrag K-143). Der Browser spricht nur mit dem pizza-nginx (`connect-src 'self'`); nginx reicht
`/api/…` unverändert an den Dienst weiter, der weder Domain noch Port hat. Ein geteilter Link enthält ein ganzes Projekt
(Dateien inhaltsadressiert per SHA-256, je Version ein Manifest) und kann **neue Versionen** bekommen: `#h=<id>`/`#app=<id>` zeigen
immer die neueste, `#h=<id>@<n>`/`#app=<id>@<n>` eine feste Version (`<id>` = 12 Zeichen Base62). Wer den Link erstellt, bekommt
einmalig einen **Bearbeitungsschlüssel** (256 bit; gespeichert wird nur sein Hash) für neue Versionen und zum Löschen. Alte
Hastebin-Links (`#h=` mit 10 Kleinbuchstaben) verfallen: `GET /api/teilen/<alt>` → `404` mit Hinweis auf den alten Dienst.

Im Playground (Paket PB2, `ui/src/teilen.js`): „Teilen“ lädt nur fehlende Dateien hoch (gleiche Bilder nie zweimal), bietet bei
eigenen Links „Neue Version teilen (Link bleibt gleich)“ oder „Neuer Link“, zeigt die festen Links `@n`, kopiert den
Bearbeitungsschlüssel für ein anderes Gerät („Schlüssel eingeben“) und löscht Links. Der Schlüssel liegt nur im Browser
(IndexedDB, am Projekt). Ein Code-Link öffnet das Projekt als eigene Kopie; ist es dein eigener Link, wird dein Projekt geöffnet
und – falls es auf dem Server eine neuere Version gibt – ihr Laden angeboten (ungeteilte Änderungen bleiben als Kopie erhalten).

| Endpunkt (pizza-nginx → Dienst) | Zweck / Antwort |
|---|---|
| `GET /api/konfig` | `{"teilen":true,"aufbewahrungTage":90,"aufbewahrungAb":"letzte-version","grenzen":{…}}`; Dienst aus oder `TEILEN_URL` leer → `{"teilen":false}` |
| `POST /api/blob/fehlend` (`{"sha256":[…]}`) | `{"fehlend":[…]}` – welche Dateien noch hochgeladen werden müssen |
| `PUT /api/blob/<sha256>` (Rohbytes, ≤ 2 MiB) | `201` neu / `200` vorhanden; Hash wird geprüft (`422`) |
| `GET /api/blob/<sha256>` | Inhalt als `application/octet-stream`, `attachment`, `private, max-age=31536000, immutable` |
| `POST /api/teilen` (Manifest, ≤ 64 KiB) | `201 {"id","version":1,"schluessel"}`; fehlende Dateien → `409 {"fehlend":[…]}`. Mit selbst erzeugtem Schlüssel (`Authorization: Bearer …`) ohne `schluessel` in der Antwort; eine Wiederholung trifft denselben Link |
| `POST /api/teilen/<id>[?bekannt=<n>]` + `Authorization: Bearer <schluessel>` | `201 {"id","version":n}`; gleiches Manifest → `200 {…,"unveraendert":true}`; gibt es eine neuere Version als `bekannt` → `409 {"fehler","version"}` |
| `GET /api/teilen/<id>` / `GET /api/teilen/<id>@<n>` | `{"id","version","versionen","geaendert","ablauf","projekt"}` (neueste `no-store`, feste Version `immutable`) |
| `DELETE /api/teilen/<id>` + Schlüssel | `204` – Link samt allen Versionen gelöscht |

Fehler kommen als JSON `{"fehler":"…"}`: 403 (Schlüssel passt nicht), 404 (unbekannt/abgelaufen), 405, 409 (Dateien fehlen,
neuere Version vorhanden, 200 Versionen erreicht), 413 (zu groß), 415 (Body ohne `application/json` bzw. `application/octet-stream` – kein Teilen über fremde
Formulare), 422 (Manifest/Inhalt ungültig), 429 (Rate-Limit), 502 (Dienst nicht erreichbar), 503 (Teilen nicht eingerichtet),
507 (Speicher voll). **Rate-Limits** (nginx, je IP; der Dienst zählt dahinter noch einmal): Erstellen/Version/Löschen 10/min
(Burst 3), Manifest lesen und `fehlend` 60/min (Burst 20), Blob-PUT 240/min (Burst 240), Blob-GET 1200/min (Burst 600).

**Ablage:** Volume `durchreiche-daten` (`/daten`): `blobs/<ab>/<sha256>`, `links/<Xy>/<id>.json`, `tmp/` (Schreiben über
tmp → fsync → rename). Ein stündlicher Aufräumlauf löscht abgelaufene Links und Dateien, die kein Link mehr nutzt (frisch
hochgeladene erst nach 1 h). Kein Datenbankserver.

| Variable | Dienst | Standard | Bedeutung |
|---|---|---|---|
| `TEILEN_URL` | pizza | `http://durchreiche:8291` | interner Upstream; leer gesetzt = Teilen aus (`{"teilen":false}`, sonst 503) |
| `TEILEN_ABLAUF_TAGE` | durchreiche | `90` | Aufbewahrung **ab der letzten Version** (jede neue Version verlängert); `0` = unbegrenzt (`null`), höchstens `36500` (größere Werte werden gekappt) |
| `TEILEN_SPEICHER_MAX_MB` | durchreiche | `2048` | Speicherdeckel; darüber `507` (Lesen geht weiter) |
| `TEILEN_MAX_DATEIEN` | durchreiche | `200` | Dateien je Projekt |
| `TEILEN_MAX_DATEI_BYTES` | durchreiche | `2097152` | Bytes je Datei (nginx deckelt fest auf 2 MiB) |
| `TEILEN_MAX_PROJEKT_BYTES` | durchreiche | `20971520` | Bytes je Projekt |
| `TEILEN_MAX_PIZZA_BYTES` | durchreiche | `524288` | Bytes je `.pizza`-Datei |
| `TEILEN_MAX_MANIFEST_BYTES` | durchreiche | `65536` | Bytes je Manifest (nginx deckelt fest auf 64 KiB) |
| `TEILEN_MAX_VERSIONEN` | durchreiche | `200` | Versionen je Link |
| `TEILEN_LOSE_JE_IP_MB`, `TEILEN_LOSE_ANTEIL_PROZENT`, `TEILEN_NEU_JE_IP_MB` | durchreiche | `32`, `10`, `64` | noch keinem Link zugeordnete Uploads je IP und Stunde · Anteil solcher Uploads am Speicherdeckel · neue Bytes in Links je IP und Stunde |
| `TEILEN_RATE_SCHREIBEN`, `TEILEN_RATE_LESEN`, `TEILEN_RATE_FEHLEND`, `TEILEN_RATE_BLOB` | durchreiche | `13`, `80`, `80`, `480` | Anfragen je Minute und IP im Dienst (= nginx-Rate + Burst; `0` = aus) |

Die letzten drei Zeilen stehen nicht in `compose.yaml`; wer sie ändern will, ergänzt sie dort beim Dienst `durchreiche`.

**Datenschutz:** Gespeichert werden nur Dateiinhalte, Manifeste, Erstellungs-/Änderungsdatum (tagesgenau) und der Hash des
Schlüssels – keine IP-Adressen, kein User-Agent, keine Zugriffszeiten (IPs leben nur im Arbeitsspeicher der Zähler, ≤ 1 h).
Geteilte Projekte sind für **jeden mit dem Link** abrufbar, ältere Versionen auch. nginx schreibt für `/api/` kein Zugriffsprotokoll
und nur kritische Fehler (IDs sind Zugriffsrechte); der Dienst protokolliert weder Inhalte noch IDs oder Schlüssel. Der Proxy reicht
keine Cookies, keinen Referer und keinen User-Agent weiter; die Client-IP geht als `X-Real-IP` (von nginx gesetzt, nicht fälschbar)
an den Dienst, `Authorization` nur bei `POST /api/teilen` und `POST`/`DELETE /api/teilen/<id>`.

## Stammtisch (Mehrspieler-Räume)

Programme mit `neu Stammtisch(…)` treffen sich über den WebSocket `/api/stammtisch` am Dienst `durchreiche` (SPEC §19). Es ist nichts einzurichten;
der Dienst läuft auch, wenn Teilen aus ist, solange `TEILEN_URL` auf ihn zeigt.

- **Nur im Arbeitsspeicher:** Räume stehen nie auf der Platte und verfallen 5 Minuten nach dem letzten Gast. Nach einem Neustart oder Redeploy
  verbinden sich die Gäste von selbst neu, der erste stellt den Raum mit seinem Stand wieder her.
- **Genau eine Instanz:** Räume werden nicht zwischen Instanzen geteilt. `durchreiche` nicht skalieren.
- **Proxy davor:** Er muss WebSockets durchreichen (Traefik/Coolify tun das von selbst) und den `Host` der Seite unverändert lassen – der Dienst vergleicht ihn
  mit dem `Origin` des Browsers. Ändert der Proxy ihn, die Adresse der Seite in `STAMMTISCH_HERKUNFT` eintragen. Verbindungen ohne `Origin` (heruntergeladene
  Programme) sind erlaubt. Der Dienst schickt alle 20 s einen Puls, übliche Leerlauf-Fristen greifen nicht.
- **Datenschutz:** Der Dienst protokolliert keine Codes, Profile, Inhalte oder IP-Adressen. Ein Raumcode ist kein Passwort.

| Variable (`durchreiche`) | Standard | Bedeutung |
|---|---|---|
| `STAMMTISCH_MAX_VERBINDUNGEN`, `STAMMTISCH_JE_IP` | `1000`, `64` | gleichzeitige Verbindungen insgesamt · je IP |
| `STAMMTISCH_MAX_RAEUME`, `STAMMTISCH_SPEICHER_MB` | `2000`, `64` | Räume · Zustand aller Räume zusammen (`mem_limit` in `compose.yaml` mitziehen) |
| `STAMMTISCH_SPEICHER_JE_IP_MB` | `8` | Zustand der Räume, die eine IP angelegt hat |
| `STAMMTISCH_NACHRICHTEN_JE_S` | `120` | Nachrichten je Verbindung und Sekunde, im Schub das Vierfache; darüber wird getrennt |
| `STAMMTISCH_RATE_VERBINDEN`, `STAMMTISCH_RATE_BETRETEN`, `STAMMTISCH_RATE_RAEUME` | `120`, `120`, `30` | je Minute und IP: Verbindungen · Beitritte · neue Räume (`0` = aus) |
| `STAMMTISCH_HERKUNFT` | leer | weitere erlaubte Seiten, z. B. `https://spiele.example.com`, durch Komma getrennt |

Fest sind 32 Gäste je Raum, 16 KiB je Nachricht, 256 KiB und 2000 Schlüssel je Raum. nginx begrenzt zusätzlich fest auf 64 offene Verbindungen und 120 neue je Minute
(im Schub 30) je IP – höhere Werte brauchen eine angepasste `nginx.conf`. Die letzten vier Zeilen stehen nicht in `compose.yaml`; wer sie ändern will,
ergänzt sie dort beim Dienst `durchreiche`.

## Deployment in Coolify

Eine Domain, z. B. `pizza.example.com` (die echte Domain steht nur in Coolify, nicht im Repo).

1. **Ressource anlegen:** *New Resource* → Git-Repository → **Build Pack: Docker Compose**,
   Compose-Datei `compose.yaml` (Base Directory `/`). `compose.lokal.yaml` **nicht** angeben.
2. **Domain** (Abschnitt *Domains*/*Services* der Ressource): nur beim Service
   `pizza` → `https://pizza.example.com:8080`. `durchreiche` bekommt **keine** Domain.

   Der Port-Suffix ist der **interne** Container-Port (Coolify routet darauf); öffentlich bleibt es
   443. Ohne Suffix landet der Proxy auf Port 80 → „No Available Server“/503.
3. **Umgebungsvariablen** (*Environment Variables*): `SERVICE_URL_PIZZA_8080` füllt Coolify aus der
   Domain. Optional: `TEILEN_ABLAUF_TAGE`, `TEILEN_SPEICHER_MAX_MB` und die übrigen `TEILEN_MAX_*` (Tabelle oben).
4. **Persistent Storage:** Das Volume `durchreiche-daten` (`/daten` im Dienst `durchreiche`) legt Coolify aus der
   Compose-Datei an – nichts weiter zu tun; es übersteht Redeploys.
5. **Deploy** und prüfen:
   - beide Services *healthy*;
   - `https://pizza.example.com/healthz` → `ok`;
   - `https://pizza.example.com/api/konfig` → `{"teilen":true,"aufbewahrungTage":90,"aufbewahrungAb":"letzte-version",…}`;
   - Beispiel „Einkaufsliste“ in zwei Fenstern öffnen, mit dem Code beitreten: Beide sehen dieselbe Liste (WebSocket kommt durch);
   - im Playground teilen → Links `https://pizza.example.com/#h=<id>` (Code) und `…/#app=<id>` (App im Vollbild) in einem anderen Browser öffnen.

**Umzug von hastebin (einmalig):** Die Variablen `HASTEBIN_URL`, `HASTEBIN_ABLAUF_SEKUNDEN`, `HASTEBIN_RATE_LIMIT` und
`SERVICE_PASSWORD_REDIS` in Coolify löschen; nach dem ersten erfolgreichen Deploy die alten Container `hastebin`/`redis` (falls
Coolify sie nicht selbst entfernt) und das alte Volume `hastebin-daten` von Hand löschen. Alte Links werden nicht übernommen.

### Build-Cache

Das `Dockerfile` ist auf Layer-Cache geschnitten: Änderungen nur an `site/` bauen weder Rust noch
npm neu, nur an `ui/src` nur das Bundle, nur an `host/src` nur das `pizza-host`-Crate (Crates,
xwin-SDK und apt-Pakete liegen in stabilen Layern davor). Coolify baut mit
`docker compose build --pull` über den Docker-Daemon des Servers und nutzt diesen Cache –
**aber** die Server-Einstellung *Docker Cleanup* führt standardmäßig (Stand Coolify v4.x, Okt. 2026 – in den Server-Einstellungen prüfen) jede Nacht
`docker builder prune -af` aus (*Force Docker Cleanup* an, Frequenz `0 0 * * *`). Danach ist der
erste Deploy wieder ein kalter Build (mehrere Minuten). Abhilfen: *Force Docker Cleanup*
abschalten (Cleanup nur über dem Platten-Schwellwert) oder einen Registry-Cache
(`cache_from`/`cache_to` mit `type=registry,mode=max`) einrichten – Cache-Mounts
(`--mount=type=cache`) werden dabei nicht mitgesichert, Layer schon.

### Automatische Updates und Sicherheit

Grundsatz: **Aktualität vor Stabilität.** Updates landen ohne Handarbeit auf `master`, solange alle Tests grün sind.

- **Dependabot** ([`.github/dependabot.yml`](.github/dependabot.yml)) prüft täglich npm, Cargo, GitHub Actions und die
  Basis-Images. Neue Versionen werden nach 3 Tagen übernommen (Schutz vor gekaperten Paketen), Sicherheits-Updates und
  Basis-Images sofort.
- **Automerge** ([`dependabot-automerge.yml`](.github/workflows/dependabot-automerge.yml)) merged einen Dependabot-PR, sobald die
  CI grün ist – auch Major-Updates. Scheitert die CI, werden die fehlgeschlagenen Jobs einmal wiederholt; bleibt sie rot, bleibt
  der PR offen und braucht einen Menschen.
- **Sicherheit** ([`sicherheit.yml`](.github/workflows/sicherheit.yml)) sucht täglich nach bekannten Lücken: `npm audit`,
  `cargo audit`, Trivy über beide Images, CodeQL. Rot heißt: Es gibt eine Lücke, für die ein Update existiert.
- **Basis-Images** sind auf Tag **und** Digest gepinnt; Dependabot hebt auch den Digest an, wenn ein Tag neu gebaut wurde.
  Zusätzlich holt `apk upgrade` in den Laufzeit-Images Alpine-Updates, die noch in keinem Basis-Image stecken. Das wirkt erst
  beim nächsten Image-Bau ohne Cache (Coolify: Redeploy).
- **Von Hand** bleiben: `wasm-bindgen` (muss zum eingecheckten `glut_bg.wasm` passen, `herd/baue-web.js`) und `xwin` im
  `Dockerfile`.

Im Betrieb laufen beide Container ohne Root, ohne Linux-Capabilities, mit schreibgeschütztem Dateisystem und mit Grenzen für
Speicher und Prozesse (`compose.yaml`). Das Durchreiche-Image enthält kein npm. Ob das alles zusammen funktioniert, prüft
`scripts/ci/rauchtest.sh` in der CI (lokal: `docker compose build && sh scripts/ci/rauchtest.sh`).

## Lokale Entwicklung

Voraussetzung: Node.js ≥ 22.12 (CI und Docker: aktuelle Node-LTS, derzeit 26).

```bash
# UI bauen (CodeMirror 6 + esbuild) -> site/js/app.bundle.js
cd ui && npm install && npm run build

# Tests (Interpreter, Beispiele, Doku-Codeblöcke) – im Repo-Root
npm test

# pizza-Programm auf der Kommandozeile ausführen
node bin/pizza.js site/beispiele/grundlagen/hallo-welt
```

`site/` ist der Web-Root und kann auch mit jedem anderen statischen Server ausgeliefert werden
(z. B. `npx serve site`). `site/js/app.bundle.js` ist ein Build-Ergebnis, wird aber eingecheckt.

## Tests & CI

Jeder Push und jeder Pull Request auf `master` startet [`.github/workflows/ci.yml`](.github/workflows/ci.yml).
Die CI ist das **Sicherheitssignal** – sie blockiert das automatische Deployment von `master` nicht.
Alle Jobs laufen parallel; Jobs für Suiten, die es noch nicht gibt, überspringen sich (Hinweis im Lauf)
und werden automatisch aktiv, sobald Skript bzw. Ordner existieren.

| Job | Was | lokal |
|---|---|---|
| Interpreter | Erzeugte Dateien aktuell (`pretest`: `pizza.js`, Herd-Schema, Klang- und Testmodelle), Interpreter, Beispiele, Doku-Codeblöcke, CLI, Teilen-Dienst Durchreiche (`node --test`) | `npm test` |
| Coverage | Zeilen-/Zweig-Coverage von `site/js/pizza.js` (+ `pizzaiolo*`), Bericht als Artefakt `coverage` und im Job-Summary | `npm run coverage` |
| Prüfstand | unabhängige Konformitätsprüfung gegen `SPEC.md` | `npm run test:pruefstand` |
| Compiler | pizza → Wasm | `npm run test:wasm` |
| Differenz & Fuzz | Interpreter vs. Wasm (vs. nativer Host); Fuzz mit `FUZZ_SEED=42`, `FUZZ_ANZAHL=500` | `npm run test:differenz`, `npm run test:fuzz` |
| UI | `ui/`: `npm test` + `npm run build`, Theke-Tests (jsdom); warnt, wenn das eingecheckte `site/js/app.bundle.js` vom Build abweicht | `cd ui && npm test && npm run build` |
| Browser-E2E | Playground in Chrome (`CHROME_PFAD`), Artefakte aus `e2e/artefakte/` | `npm run test:e2e` |
| Herd | `herd/`: `cargo test` | `cd herd && cargo test` |
| Rust → Wasm | `laufzeit/` bauen, Wasm-Teile von `herd/` prüfen (die eingecheckten `.wasm` bleiben unberührt) | `cd laufzeit && cargo build --release` |
| Nativer Host | `host/`: `cargo test` + Release-Build (Linux & Windows), Artefakte `pizza-host-linux`/`-windows` | `cd host && cargo test` |
| Docker | Image strikt bauen (`SKIP_TESTS=0`, `STRICT_BUILD=1`) + Rauchtest beider Dienste im gehärteten Betrieb | `sh scripts/ci/rauchtest.sh` |

Alles Vorhandene auf einmal (wie die CI, ohne Browser): `npm run test:alles` (mit `-- --mit-e2e` inkl. E2E).

**Coverage** nutzt die in Node eingebaute Test-Coverage (Node ≥ 22.5, keine Abhängigkeiten). Ergebnis in
`coverage/`: `lcov.info`, `zusammenfassung.md` (Tabelle + größte ungetestete Funktionen/Blöcke) und
`zusammenfassung.json`. Nur bestimmte Suiten messen: `npm run coverage -- interpreter`.

## Projektstruktur

```
pizza/
├── SPEC.md              Sprachspezifikation (verbindlich)
├── ARCHITEKTUR.md       Architektur, Schnittstellen, Zuständigkeiten
├── package.json         Root: npm test
├── tests/               Test-Harness
├── bin/pizza.js         CLI
├── ui/                  Editor-Quellen (CodeMirror 6, esbuild)
├── site/                Web-Root (von nginx ausgeliefert)
│   ├── index.html, css/, favicon.svg
│   ├── js/pizza.js      Interpreter (UMD, Browser + Node), generiert aus js/pizza/ (npm run baue:pizza)
│   ├── js/worker.js     Web Worker für Programmläufe
│   ├── js/app.bundle.js gebaute UI
│   ├── js/doku/         Doku-Inhalte
│   └── beispiele/       Beispielprogramme (*.pizza, *.erwartet, Manifeste)
├── Dockerfile, compose.yaml, nginx.conf
├── compose.lokal.yaml   lokale Ports (nicht für Coolify)
├── nginx-proxy.conf, nginx-teilen.conf.template, docker-entrypoint-pizza.envsh   Teilen-Proxy
├── durchreiche/        interner Teilen-Dienst (Node ohne Abhängigkeiten, Tests in durchreiche/test)
└── README.md
```

Details zur Sprache: [`SPEC.md`](SPEC.md). Details zum Aufbau: [`ARCHITEKTUR.md`](ARCHITEKTUR.md).

## Hawaii

`hawaii` ist ein gültiger Typ. Der Parser akzeptiert ihn. Der Compiler warnt nur ganz leise.

Probieren Sie es lieber nicht aus. Und wenn doch: Wir haben Sie gewarnt. Der Pizzaiolo sagt nichts.
Er schaut nur.
