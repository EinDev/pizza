# Raster, Stammtisch, Link – Bausteine für Brett- und Mehrspieler-Apps (Vertrag)

Anlass: MeowQueens (Rätselspiel mit Koop, Zuschauen, Chat) soll in pizza ohne Abstriche laufen. Alles hier ist **allgemein nutzbar**;
nichts darf MeowQueens kennen. Verbindlich ist nach der Umsetzung `SPEC.md`; dieses Dokument legt Namen, Verhalten und Zuständigkeit fest.
Prinzipien: abwärtsverträglich (Theke-Protokoll `v: 1`), Interpreter = Wasm (gleiche Ereignisse, Schritte, Texte), Fehlertexte deutsch
im vorhandenen Stil, benannte Argumente, Setter liefern das Objekt, nur echte Änderungen senden (K-117), alles bindbar (K-116).

## 1. Theke v8 (K-193 … K-199)

### 1.1 `Raster(zeilen, spalten, name: "")` – Spielbrett aus Zellen (K-193)
Quadratische Zellen, füllt die verfügbare Breite, bleibt ganz sichtbar (auch in der Höhe des Fensters). Zeilen/Spalten 1 … 64, zählen ab 1.
- `zeilen()`, `spalten()`, `setzeGroesse(z, s)` (leert alle Zellen).
- `zelle(z, s, …)` setzt benannte Eigenschaften einer Zelle, nicht genannte bleiben:
  `zeichen` (Text/Emoji, "" = leer), `farbe` (Hintergrund, `#rrggbb` oder Theke-Farbname, `karton` = Standard),
  `schriftfarbe`, `gruppe` (Ganzzahl ≥ 0; zwischen Zellen verschiedener Gruppen und am Brettrand liegt eine dicke Linie, 0 überall = keine),
  `rahmen` (Farbe eines Rings oder `karton`), `rahmenart` (`"einfach"|"doppelt"|"gestrichelt"`), `toenung` (Farbe, halb durchsichtig über dem
  Hintergrund), `ecke` (kleiner Text/Emoji in der Ecke, z. B. fremde Zeiger), `eckfarbe`, `hinweis` (Vorlesetext).
  `liesZelle(z, s, "zeichen")` liest. `leereZellen()`.
- `animiereZelle(z, s, art, dauer?, verzoegerung: 0)` mit den Arten von K-090.
- Rückrufe (je `fn(z, s)`): `beiKlick` (gedrückt und auf derselben Zelle losgelassen, ohne Ziehen; auch Enter/Leertaste, wenn `beiTaste` nicht
  gesetzt ist), `beiZiehen` (`fn(z, s, erste)`: je neu betretener Zelle bei gedrücktem Zeiger; beim ersten Verlassen kommt zuerst die Startzelle
  mit `erste = ja`), `beiZiehEnde` (`fn()`), `beiUeber` (Zeiger betritt eine Zelle, auch ohne Knopf; höchstens eine Meldung je Zelle und Bild).
  Maus, Stift und Finger; Ziehen auf dem Brett rollt die Seite nicht.
- Fokus: `fokus()` → `[z, s]`, `setzeFokus(z, s)`; Pfeiltasten bewegen die Fokuszelle, `beiFokus(fn(z, s))`;
  `beiTaste(fn(taste, z, s))` bekommt alle anderen Tasten, solange das Raster den Fokus hat. Fokusrahmen nur bei Tastaturbedienung.
- `aktiv(d)`: gesperrt = keine Klick-/Zieh-/Tastenrückrufe, `beiUeber` bleibt.
- Protokoll: Zellen kompakt und als Teil-Update (nur geänderte Zellen); `role=grid`, je Zelle Vorlesetext.

- **Umgesetzt** (SPEC §16.12): `zelle`, `leereZellen`, `setzeGroesse`, `animiereZelle` und `setzeFokus` liefern das Raster. Falsche Zelle → `KeinStückAnanas`, falsche Größe,
  Eigenschaft oder Farbe → `LaufzeitAnanas`; dann bleibt die Zelle, wie sie ist. Ein Druck auf eine Zelle setzt auch den Fokus. `beiFokus` läuft auch gesperrt.
  Kürzel mit Strg/Alt, Tab und F-Tasten gehen nie an `beiTaste`, sondern an eine `Tastatur`.

### 1.2 `Dialog(titel, inhalt, art: "mitte")` (K-194)
Zutat über der übrigen Theke. `art`: `"mitte"` (Abdunklung), `"unten"` (Blatt von unten, für Telefone), `"klein"` (Aufklappfeld ohne
Abdunklung). `oeffne()`, `schliesse()`, `offen()`, `beiSchliessen(fn())` (X, Esc, Klick daneben), `setzeTitel`. Fokus wandert hinein und
zurück, `role=dialog`. Liegt irgendwo im Baum und nimmt dort keinen Platz ein. Mehrere übereinander möglich. Langer Inhalt rollt.
Zusätzlich `Ueberzug(unten, oben)`: zwei Zutaten übereinander, `oben` zentriert (z. B. „Gelöst!“ über dem Brett); `oben` unsichtbar = weg.
- **Umgesetzt:** `Dialog` ist ein Behälter (`hinzu`, `leeren`), `titel` und `offen` sind bindbar, `beiSchliessen` läuft nicht bei `schliesse()`. `klein` hängt am Knopf, der es öffnet.

### 1.3 Kleinere Ergänzungen (K-195 … K-198)
- `Auswahl(optionen, gewaehlt: 1, art: "leiste")`: `art: "liste"` = Aufklappliste (natives select); dazu `aktiv(d)`.
- `Eingabe(…, maxlaenge: 0, nurlesen: nein)`; Fokus auf ein `nurlesen`-Feld markiert alles. `aktiv(d)` auch für `Eingabe` und `Haken`.
- `Tastatur(fn, kuerzel: nein)`: mit `kuerzel: ja` kommen auch `Strg+z`, `Strg+Umschalt+z` … (⌘ zählt als Strg; Reihenfolge
  `Strg+Alt+Umschalt+`, Buchstabe klein). Browsergriffe wie Strg+W/T/N/R/L bleiben beim Browser.
- Stil `farbe`/`hintergrund` nehmen auch `#rrggbb` (Schrift bleibt bei `hintergrund` lesbar); Stil `hoechsthoehe` (px, Inhalt rollt) und
  `rollen: "ende"` (bleibt beim Wachsen am Ende stehen, solange der Nutzer nicht hochgerollt hat); Stil `anteil` (Zahl > 0: Breitenanteil in
  einer Reihe) ; `Reihe(…, umbruch: ja)` bricht auf schmalen Fenstern um.
- `theke.fensterBreite()`, `theke.fensterHoehe()` (px, bindbar; vor dem ersten Ereignis `breite`/`hoehe` des Konstruktors),
  `theke.beiGroesse(fn(b, h))`; `theke.vollbild(d)`, `theke.vollbild()`, `theke.kannVollbild()`.
- **Umgesetzt:** Der Renderer meldet die Größe von selbst nach dem ersten Bild. `vollbild(ja)` ist eine Bitte, die nur kurz nach einem Klick oder Tastendruck gelingt.
  Umbruch unter 600 px. Native Fenster: K-199.


## 2. `Stammtisch` – Räume für mehrere Gäste (K-200 … K-204, Importgruppe `stammtisch`)

```pizza
Stammtisch tisch = neu Stammtisch("mein-spiel");          // Bereich: [a-z0-9-]{1,40}
tisch.beiStatus(s -> …);                                   // "zu" | "verbindet" | "offen" | "getrennt"
tisch.beiGaesten(() -> …);                                 // jemand kam, ging oder änderte sein Profil
tisch.beiNachricht((wert, von) -> …);                      // von = Gast-ID
tisch.beiAenderung((schlüssel, wert, von) -> …);           // gemeinsamer Zustand, auch eigene; karton = entfernt
tisch.betrete("", profil, zuschauen: nein);                // "" = neuer Raum mit Code; sonst Code (unbekannt → wird angelegt)
```
- `betrete(code, profil, zuschauen: nein)`, `verlasse()`, `status()`, `code()` (4 Zeichen aus `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, karton ohne Raum),
  `ich()` (eigene ID), `istNeu()` (ja: dieser Gast hat den Raum gerade angelegt und soll ihn füllen),
  `gaeste()` → Blech aus Speisekarten `{id, platz, profil, zuschauen}` in Beitrittsreihenfolge (`platz` = kleinste freie Nummer ab 1),
  `setzeProfil(p)`, `setzeZuschauen(d)`.
- `sende(wert)`: flüchtig an alle anderen. `lege(schlüssel, wert)`, `legeAlle(speisekarte)` (ein Schritt, eine Reihenfolge),
  `entferne(schlüssel)`, `hole(schlüssel, ersatz)`, `schlüssel()`: gemeinsamer Zustand. **Der Dienst ordnet**: alle sehen dieselbe Folge, letzter gewinnt.
  Eigene Schreibvorgänge wirken lokal sofort und werden durch die Folge des Dienstes bestätigt (kein Flackern, am Ende überall gleich).
  `legeWennFrei(schlüssel, wert)`: nur wenn es den Schlüssel noch nicht gibt (der Dienst entscheidet). Mit `legeAlle(…, ersetze: ja)` wird der ganze Zustand
  in einem Schritt ausgetauscht. Zuschauer dürfen `sende`, aber keinen Zustand ändern (erzwingt der Dienst; lokal → nichts, kein Fehler).
- Werte wie in der Vorratskammer (JSON-fähig). Grenzen: Nachricht ≤ 16 KiB, Zustand ≤ 256 KiB und 2000 Schlüssel, Profil ≤ 1 KiB, 32 Gäste je
  Raum, Ratenlimit je Verbindung (≥ 60/s im Schub, damit Ziehen auf einem 12×12-Brett geht). Zu groß → `LaufzeitAnanas`.
- **Verbindung:** bricht sie ab, Status `"getrennt"`, neuer Versuch nach 0,5 s, verdoppelt bis 8 s, mit demselben Code, Profil und Zuschauen. Kennt der
  Dienst den Raum nicht mehr (Neustart), stellt ihn der erste Rückkehrer mit seinem Stand wieder her. Leere Räume leben noch 5 Minuten.
- **Zustellung:** Rückrufe laufen wie Theke-Ereignisse in `bediene()`; in `herd.backe` vor `fn` des nächsten Takts. Nach `betrete` kommt zuerst der Raum
  (`beiStatus("offen")`, dann `code()`, Gäste und Zustand vollständig lesbar), danach nur Änderungen. Statusgetter sind bindbar (K-116).
- **Transport:** WebSocket `/api/stammtisch` am Dienst `durchreiche` (Node ohne Abhängigkeiten, Räume nur im Speicher), nginx reicht durch.
  Im Browser hält die Seite die Verbindung, der Programm-Worker bekommt Ereignisse. Protokoll-JSON mit `v: 1`. Browser-Origin muss die eigene Seite sein.
- **Kein Netz** (CLI, Tests ohne Vorgabe, Dienst aus): Status bleibt `"zu"`, einmal `W0105: Kein Stammtisch verfügbar …`. Tests: vorgegebene Ereignisfolge.
- HOST-ABI: `stammtisch_tu(ptr, len) -> i32` (Befehl als JSON), `stammtisch_lies(puffer, kap) -> i32` (nächstes Ereignis ohne Warten, 0 = keins, `> kap` =
  nötige Größe). Damit eine wartende Theke aufwacht, legt der Host ein `{"typ":"stammtisch"}` in die Theke-Schlange.
- Nativ (Windows/Linux): gleicher Dienst; die Adresse schreibt der Export aus dem Playground (eigene Herkunft) in das Programm.

**Präzisierungen aus der Umsetzung** (verbindlich: SPEC §19): Alle ändernden Methoden liefern den Stammtisch. `lege(k, karton)` entfernt, auch in `legeAlle`.
Zusätzlich `grund()` (`karton`, `"voll"`, `"überlastet"`, `"nicht erreichbar"`): warum es nach `betrete` wieder `"zu"` ist. `beiAenderung` meldet je Schlüssel den
aktuellen Wert, nur wenn er sich vom zuletzt gemeldeten unterscheidet; `von` ist `karton` bei Rückkehr oder Ablehnung. Was ein Rückruf schreibt, geht als
ein Schritt hinaus. `sende` nur bei `"offen"`; Zustand, der bei `"getrennt"` geschrieben wird, wird nachgereicht. `legeWennFrei` wirkt erst mit der Antwort des
Dienstes. Nach einem Abbruch behält ein Gast ID und `platz`, steht in
`gaeste()` aber hinten. Bindungen dürfen lesen, nicht ändern. Android-Apps haben noch keinen Stammtisch.

## 3. `Link` – App-Links mit Werten (K-205 … K-207, Importgruppe `link`)
- `#app=<id>[@n]&raum=ABCD&…`: beliebige zusätzliche Werte (Schlüssel `[a-z][a-z0-9-]{0,31}`, Wert ≤ 500 Zeichen, URL-kodiert).
- `Link.werte()` → Speisekarte Text → Text; `Link.wert(schlüssel, ersatz)`; `Link.mit(speisekarte)` → vollständige Adresse dieses Programms mit genau diesen
  Werten oder `karton` (nicht geteilt, CLI, nativ); `Link.setze(speisekarte)` ändert die Adresse ohne Neuladen (App-Link; sonst nichts).
- **Mitgelieferte Apps:** `#app=beispiel/<id>` startet ein Beispiel wie einen App-Link: feste, kurze Adresse. In Beispiel-Tabs und deren Lauf liefert
  `Link.mit` diese Adresse.
- **Präzisierungen der Umsetzung** (verbindlich: SPEC §11.5, K-205 … K-207): Schlüssel `app` und `h` sind vergeben; alle Werte zusammen ≤ 8192 Zeichen
  in der Adresse; Wert `karton` lässt den Schlüssel weg; Verstöße sind Ananas, auch ohne Adresse. Was in einer Adresse nicht passt, fehlt beim Lesen
  still. `mit()`/`setze()` ohne Argument = keine Werte. `setze` ohne Verlaufseintrag, danach liefert `werte()` die neuen; Neuladen und „Nochmal“ behalten
  sie. Eine Änderung der Adresse von außen startet die App neu. Im Playground ist `werte()` leer; geteilte Projekte liefern bei `mit` `#app=<id>`
  ohne Version. `#h=beispiel/<id>` öffnet das Beispiel im Playground; `@n` gibt es für Beispiele nicht. Nur in der Hauptküche.

## 4. Die App: `site/beispiele/theke/meowqueens/`
Mehrdatei-Projekt nur mit den Bausteinen oben. Start: `#app=beispiel/meowqueens`, Einladung: `…&raum=ABCD`.
