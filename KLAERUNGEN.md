# Klärungsprotokoll pizza v3.1 (K-001 …)

> **Versionen:** Die Sprache heißt **pizza 3.1** – mit K-090 ff. kamen inkompatible Änderungen, allen voran K-105 (Release-Notizen:
> `CHANGELOG.md`; Klärungen bis K-089 entstanden unter 3.0). „Theke v3 … v7“ in den Überschriften sind **Ausbaustufen der Theke**, keine Sprachversionen – sie bleiben als
> Querverweis (Commits, Tests, Prüfstand) stehen. Ebenfalls unabhängig: HOST-ABI v1, Theke-Protokoll `v: 1`, `pkarton/1`,
> Vorrats-Format `{"v":1,…}`, Spielstand-Fassungen von Beispielen.

Entscheidungsprotokoll des Klärungs-Agenten. Jede Klärung ist verbindlich und in `SPEC.md` §15 (bzw. §11.1)
als Vertragstext eingearbeitet; Regressionstests liegen in `pruefstand/faelle/a10-klaerungen.js` (grün) und
`pruefstand/faelle/a11-klaerungen-offen.js` (Fälle mit ausstehender Umsetzung; zählen nicht als Fehlschlag, derzeit leer) bzw. den
themenbezogenen `*-offen.js` (derzeit keine; die Projekt-Fälle K-138 … K-147 stehen seit PA1/PD2 in `a19-projekte.js`).

Leitlinien (in dieser Reihenfolge): (a) bestehendes, sinnvolles Interpreter-Verhalten bevorzugen, (b) Konsistenz
mit Java-artigen Erwartungen und der Pizzeria-Metapher, (c) Portabilität für den Wasm-/EXE-Pfad, (d) Einfachheit.

Die 21 „Klarstellungen“ (Kl. 1–21) des Koordinators, auf die der Prüfstand verweist, sind inzwischen in SPEC §14
eingearbeitet (Interpreter-Agent). Dieses Protokoll ergänzt §14, wiederholt es nicht; wo eine Klärung §14 bestätigt
oder präzisiert, steht das dabei.

Status: **fest** = Interpreter entspricht, Test grün (a10) · **offen** = Interpreter-/Doku-/Host-Änderung nötig
(Auftrag unten, Test in a11 oder nicht automatisierbar).

---

## Entscheidungen

### K-001 Pizza-Literal und Aufrufklammern *(abgelöst durch K-105 – es gibt kein Pizza-Literal mehr)*
- **Frage:** Zählt die Klammer eines Aufrufs zum Pizza-Literal? Ist `Bote.sage((Salami, Tomate))` gültig?
- **Entscheidung:** Nein. Nur zwei Klammern in **Ausdrucksposition** bilden ein Literal. `Bote.sage((Salami))` übergibt
  den Belag-Wert `Salami`; `Bote.sage((Salami, Tomate))` ist ein Syntaxfehler P0001 (Argumentausdruck `(Salami, Tomate)`
  hat ein Komma); das Literal im Aufruf braucht drei Klammern: `Bote.sage(((Salami, Tomate)))`. Bei `((X))` mit genau
  einem Namen gewinnt ein bekannter Belagname gegen eine gleichnamige Variable.
- **Begründung:** Stabil, bereits so im Interpreter und im Prüfstand (a05) kodiert; eine kontextabhängige Zählung der
  Aufrufklammer wäre für Parser (Wasm-Frontend nutzt denselben Parser) und Leser überraschender.
- **Betroffen:** SPEC §5, §14.5 (bestätigt), §15.1. Optionaler Auftrag: Parser-Hinweis im Fehlertext (siehe unten, U-01).
- **Status:** fest.

### K-002 W0032 bei drei und mehr Schreibweisen
- **Frage:** §10 „Einmal pro Paar“ (→ 3 Warnungen bei `pizza`/`Pizza`/`PIZZA`) vs. „einmal pro Code+Stelle“ (→ 2).
- **Entscheidung:** Eine Warnung **pro später deklariertem Namen** an dessen Stelle, Text nennt den frühesten
  kollidierenden Namen. n Schreibweisen → n−1 Warnungen. §10 wird entsprechend präzisiert; §14.8 bestätigt.
- **Begründung:** Die allgemeine Regel „einmal pro Code+Stelle“ ist die stärkere Invariante (gilt für alle Warnungen),
  Interpreterverhalten bleibt.
- **Status:** fest.

### K-003 Zahlliterale und unäres Minus
- **Entscheidung:** Zahlliteral = `Ziffern[_Ziffern]*[.Ziffern[_Ziffern]*]`. Kein Exponent (`1e3`), kein führender
  (`.5`) oder abschließender Punkt (`5.`) – jeweils Syntaxfehler P0001. `-` ist ein Operator mit geringerer Bindung
  als Postfix: `-2.5.runden()` = `-(2.5.runden())`; nur ein nacktes `-Zahl`/`-Dauer` wird zu einem negativen Literal
  gefaltet. Für Methodenaufrufe auf negativen Zahlen Klammern setzen: `(-2.5).runden()`.
- **Begründung:** Entspricht §1/§5 und Java; portabler Lexer.
- **Status:** fest.

### K-004 Wertebereich von `salami`
- **Frage:** WASM.md will `salami` als `i32` – der Interpreter rechnet mit IEEE-754-Doubles ohne Überlauf.
- **Entscheidung:** `salami` ist eine **ganzzahlige IEEE-754-Double**: exakt bis ±2^53, darüber IEEE-Rundung
  (`9007199254740992 + 1 == 9007199254740992`), kein Zweierkomplement-Überlauf (`2147483647 + 1 = 2147483648`),
  Textform wie `String(x)` (`1e+21`). Ein Backend darf `i32`/`i64` nur mit Überlaufprüfung und Rückfall auf `f64`
  verwenden; beobachtbares Verhalten muss identisch sein.
- **Begründung:** Stabilität und Einfachheit; Schülerprogramme erwarten „große Zahlen funktionieren einfach“.
- **Betroffen:** WASM.md §1 Punkt 2 (Auftrag U-10: Formulierung „ungeboxt als i32“ relativieren).
- **Status:** fest (Interpreter), offen (WASM.md-Text).

### K-005 NaN und Infinity
- **Frage:** `Mathe.wurzel(-1)` liefert `NaN`, `Mathe.potenz(10, 400)` liefert `Infinity` – Fehler oder Wert?
- **Entscheidung:** IEEE-Semantik bleibt: `NaN`, `Infinity`, `-Infinity` sind gültige `funghi`-Werte mit genau
  diesen Textformen; `NaN == NaN` → `nein`; `salami` kann sie nicht halten (TypAnanas „keine Ganzzahl“).
  Division durch 0 (auch `0.0`) bleibt RechenAnanas (§5).
- **Begründung:** Kein Nachprüfen jeder Rechenoperation nötig (Wasm-Geschwindigkeit), Formatierung ist in der
  Laufzeit ohnehin JS-identisch; Java-Doubles verhalten sich gleich.
- **Status:** fest.
- **Nachtrag:** Eine nicht endliche Dauer hat dieselbe Textform wie die Zahl: `Infinity`, `-Infinity`, `NaN`. `Uhr.vorspulen`
  lehnt sie ab (`RechenAnanas: Die Uhr braucht eine endliche Dauer, nicht NaN.`), ein `Takt` ebenso (`LaufzeitAnanas: Ein Takt
  braucht eine endliche Dauer, nicht Infinity.`).

### K-006 Restoperator `%`
- **Entscheidung:** Rest mit dem Vorzeichen des Dividenden, auch für Kommazahlen (`-7.5 % 2 = -1.5`), `% 0` →
  RechenAnanas. Entspricht Java und Wasm `f64`-Semantik (`fmod`).
- **Status:** fest.

### K-007 Einheitliche Zahltext-Grammatik (`alsZahl`, `liesZahl`, `frageZahl`)
- **Frage:** `alsZahl()` akzeptiert JS-`Number()`-Formen (`0x1A`, `1e2`, `.5`, `_`), kein Komma; `liesZahl()` akzeptiert
  Komma, aber kein `_`, dafür Hex/Exponent. Nicht portabel und inkonsistent.
- **Entscheidung:** Eine Grammatik für alle drei: Leerraum außen entfernen, dann
  `[+-]? Ziffern[_Ziffern]* ( (.|,) Ziffern[_Ziffern]* )?` – Punkt **oder** Komma als Dezimaltrenner, Unterstriche wie
  in Literalen. Alles andere (Hex, Exponent, `.5`, `5.`, `Infinity`, Unicode-Ziffern) → TypAnanas. Fehlertexte bleiben:
  `alsZahl`: `"<text>" ist keine Zahl.`, `liesZahl`/`frageZahl`: `'<eingabe>' ist keine Zahl.`
- **Begründung:** Portabilität (Rust-Laufzeit muss keine JS-`Number()`-Grammatik nachbauen), Konsistenz mit §1 und
  deutschem Dezimalkomma; Spiele lesen Zahlen auf einem Weg.
- **Betroffen:** SPEC §11.1, §14.11, §15; U-02 (Interpreter, umgesetzt in 0d34810), U-07 (Doku).
- **Status:** fest (Tests a10).

### K-008 `liesZahl`/`frageZahl` am Eingabeende
- **Frage:** `funghi x = Bestellannahme.frageZahl(…)` wirft bei EOF TypAnanas, weil `karton` nicht in `funghi` passt.
- **Entscheidung:** EOF liefert weiterhin `karton` (konsistent mit `lies()`; `hatMehr()` existiert). Neu: optionaler
  **Ersatzwert** `liesZahl(ersatz)` / `frageZahl(text, ersatz)` (auch benannt `ersatz: …`), der **nur bei EOF**
  zurückgegeben wird; ungültige Eingabe bleibt TypAnanas. Keine neue Ananas-Klasse.
- **Begründung:** Java-artig (`getOrDefault`), eine Zeile für Spiele-Autoren, keine Sonderregel im Typsystem,
  keine zusätzliche Fehlerart im HOST-ABI. (`standard` ist ein Schlüsselwort, daher `ersatz`.)
- **Betroffen:** SPEC §11.1; U-03 (Interpreter, umgesetzt in 0d34810), U-07 (Doku/Beispiele).
- **Status:** fest (Tests a10).

### K-009 Zeilen lesen: Trimmen, Umbruch, EOF, Prompt
- **Entscheidung:** `lies()` liefert die Zeile unverändert (kein Trimmen), nur **ein** abschließendes `\n` bzw. `\r\n`
  wird entfernt; leere Zeile → `""`; Unicode bleibt (Länge = Codepoints). `liesZahl` trimmt. Eine ungültige Zahlzeile
  ist **verbraucht**. Der Prompt von `frage`/`frageZahl` wird **vor** dem Lesen ausgegeben – auch wenn danach EOF folgt.
  Nach EOF liefert jeder weitere Aufruf `karton`, `hatMehr()` → `nein`; das `eingabe`-Ereignis trägt dann `text: null`.
- **Status:** fest.

### K-010 Eingabe, Schritte, Budgets, Phasen
- **Entscheidung:** Ein Lesevorgang kostet nur seine Ausdrucksknoten (`Bestellannahme.lies();` = 3 Schritte), Warten
  kostet nichts – also auch kein Ofen-/Lieferbudget. Eingabe ist in **allen** Phasen verfügbar (statische
  Initialisierer, Top-Level, `hauptgang`, `wennDa`-Phase nach Programmende). Ein `@Kühlschrank`-Treffer liest nicht
  erneut. Mit `onEingabe` ist `hatMehr()` immer `ja`.
- **Status:** fest.

### K-011 Wer gibt den Prompt aus? (HOST-ABI)
- **Frage:** Modul (als `schreibe`) oder Host aus `prompt_ptr/len`?
- **Entscheidung:** Das **Programm** (Interpreter bzw. Wasm-Modul über `ausgabe` mit Umbruch-Flag 0) gibt den Prompt
  aus; `prompt` in `onEingabe`-Anfrage und HOST-ABI ist **informativ** (z. B. Platzhalter des Eingabefelds) und darf
  vom Host nie zusätzlich ausgegeben werden.
- **Begründung:** Genau eine Quelle für den Ereignisstrom; so verhält sich der Interpreter, so prüfen `.erwartet`-Dateien.
- **Betroffen:** EINGABE.md §2/§4 (Präzisierung), HOST-ABI.md (Auftrag U-11), Host (U-12).
- **Status:** fest (Interpreter), Host-Annahme bestätigt.

### K-012 Kanal des Panik-Banners; Hawaii in der Web-UI (Nutzerentscheidung)
- **Entscheidung (vom Nutzer getroffen):** (1) Der Panik-Banner geht bei CLI, nativem Host und EXE nach **stderr**
  (wie `fehler`-Ereignisse); `ausgabe`/`fehlerausgabe` wie bisher (stdout/stderr). Exit-Code 39. In `.erwartet`-Dateien
  bleibt der Banner enthalten (ARCHITEKTUR §3 – Ereignisstrom, nicht Kanal). (2) Die **Web-UI behandelt Hawaii nicht
  besonders**: kein Crash-Overlay, kein Sofort-Terminate; der Banner erscheint als normale Fehlerausgabe in der Konsole,
  der Exit-Code 39 wird wie jeder andere angezeigt.
- **Betroffen:** `bin/pizza.js` (bereits stderr), `pizza-host` (Auftrag U-12: stdout → stderr), HOST-ABI §7 (bestätigt),
  ARCHITEKTUR §2/§5 (hier angepasst), SPEC §9 (Satz ergänzt), UI/E2E (U-22: Overlay entfernen; README und Doku
  beschreiben kein Overlay – nichts zu ändern).
- **Status:** fest (Vertrag), offen (Host, UI, Doku).

### K-013 Lange Eingabezeilen (HOST-ABI)
- **Entscheidung:** **Keine Kürzung** in keinem Motor (Interpreter kürzt nicht). HOST-ABI: `eingabe(...)` liefert die
  benötigte Bytelänge; passt sie nicht in `puffer_kap`, schreibt der Host **nichts**, behält die Zeile und das Modul
  ruft mit größerem Puffer erneut. `-1` bleibt EOF.
- **Begründung:** Einziges Verhalten, das in allen drei Motoren identische Ereignisse liefert, ohne dem Interpreter
  ein künstliches Limit aufzuerlegen.
- **Betroffen:** HOST-ABI.md + Laufzeit (U-11), Host (U-12).
- **Status:** offen.

### K-014 Interne Fehler (Wasm-Trap, JS-Exception, Host-Fehler)
- **Entscheidung:** Ereignis `fehler` mit `code: "LaufzeitAnanas"`, `art: "ananas"`, Text **exakt**
  `Ungefangene Ananas – LaufzeitAnanas: Interner Fehler im Ofen.` (plus ` (Zeile N)`, wenn bekannt), Exit 1.
  Motorspezifische Details kommen in ein **optionales Feld `detail`** (nicht in `.erwartet`, von Differenztests ignoriert).
- **Begründung:** Vergleichbare Ereignisse über Motoren; Details bleiben für die Fehlersuche erhalten.
- **Betroffen:** Interpreter (U-04, umgesetzt in 0d34810), Host (U-12), Compiler/Laufzeit (U-11), Differenztests (U-14), ARCHITEKTUR §1 (Hinweis).
- **Status:** fest (Interpreter), offen (Host, Compiler, Differenztests).

### K-015 `abbrechen`/`weiter` außerhalb einer Schleife
- **Frage:** Heute beendet `abbrechen` in Methode/Lambda/Ofen still den Block (Wert `karton`); §4 schweigt.
- **Entscheidung:** **Parse-Fehler** `PizzaFehler P0012: 'abbrechen' steht außerhalb einer Schleife.` bzw.
  `… 'weiter' …` (art `syntax`, Exit 2, auch von `PizzaLang.parse` gemeldet). Erlaubte Kontexte: `abbrechen` im Rumpf
  von `solange`/`für` oder im Arm einer `wähle`-**Anweisung**; `weiter` nur im Schleifenrumpf. Methoden-, Konstruktor-,
  Lambda- und Ofen-Rümpfe beginnen einen neuen Kontext (eine umgebende Schleife zählt nicht).
- **Begründung:** Java-Verhalten, statisch prüfbar (gut für den Compiler), stilles Verschlucken ist eine Fehlerquelle.
- **Betroffen:** Interpreter-Parser (U-05, umgesetzt in 0d34810), `tests/differenz/korpus/kontrolle-ausserhalb-schleife.pizza` (U-15), Doku (U-07). Ergänzung für `wähle`-Ausdrücke: K-055.
- **Status:** fest (Tests a10).

### K-016 Besitzprüfung ist syntaktisch; `schieb` für alle Typen *(Besitzprüfung abgelöst durch K-105; `schieb`-Teil gilt weiter)*
- **Entscheidung:** BesitzAnanas nur, wenn die rechte Seite einer Deklaration/Zuweisung ein **Name oder Feldzugriff**
  ist (Klammern darum ändern nichts) und zu einer Pizza auswertet. `?:`, Blech-Literale, Methodenrückgaben
  (`m.hole(k)`, `s.pizza()`) lösen sie nicht aus. `schieb(x)` funktioniert für Variablen **jeden** Typs (danach
  weggeschoben), nicht für Felder (`schieb(k.p)` → LaufzeitAnanas „schieb braucht genau einen Variablennamen“).
- **Begründung:** Laufzeit-Referenzzählung wäre teuer und schwer portabel; die syntaktische Regel ist stabil und lehrbar.
- **Status:** fest.

### K-017 Identität von Pizzen, Gleichheit und Schlüssel *(Pizza-/Belag-Teil abgelöst durch K-105; Dauer als Schlüssel abgelöst durch K-179)*
- **Entscheidung:** Der `teile`-Zähler (`übrig`) hängt am Pizza-Objekt; `p + Belag`/`p - Belag` erzeugen eine neue
  Pizza mit `übrig() == 8`. `==` und `Blech.enthält` vergleichen Pizzen nach Belägen. **Speisekarten-Schlüssel**:
  Zahlen, Texte, Wahrheitswerte, `karton` nach Wert (`1` und `1.0` gleich), Beläge nach Name, quattrostagioni-Werte als
  solche, alles andere (Pizza, Dauer, Blech, Objekte) nach **Identität**.
- **Begründung:** Stabilität; strukturelles Hashing wäre für den Wasm-Pfad unnötig komplex.
- **Status:** fest.

### K-018 Kühlschrank-Schlüssel und gecachte Werte *(Schlüssel präzisiert: Werte statt Textform)*
- **Entscheidung (präzisiert §14.10):** Schlüssel = die **Werte** der Argumente, nie ihre Textform; `alsText` wird dafür nicht
  gerufen, der Schlüssel kostet keine Schritte.
  - **Nach Wert:** Zahl (`1` = `1.0`, `-0` = `0`, jedes `NaN` ist derselbe Schlüssel, obwohl `NaN == NaN` `nein` ergibt), Text
    (`"1"` ≠ `1`), Wahrheitswert, `karton`, Dauer (ungerundet).
  - **Nach Inhalt:** Blech und Speisekarte (in Einfügereihenfolge), ebenso die Hüllen Reste, Rohling, Zustellung und Zettel – die
    Teile darin nach denselben Regeln. Kommt derselbe Behälter in den Argumenten eines Aufrufs mehrfach vor (auch in sich selbst),
    zählt das als Verweis: `f([r, r])` und `f([[0], [0]])` sind verschiedene Schlüssel.
  - **Nach Identität:** alles andere, auch innerhalb von Behältern: Objekte eigener Klassen (nicht über `Klasse@N`, die Nummer
    kann sich nach einer Brigade wiederholen, D10), quattrostagioni-Werte, Funktionen, Teig, Lieferung, Theke-, Herd- und
    Klang-Werte. Eine Methodenreferenz zählt als Objekt + Methode. Ein Lambda, das im Aufruf steht, ist jedes Mal eine neue
    Funktion und trifft nie.
  - Statische Methoden haben einen Cache pro Klasse, egal ob sie über die Klasse, ein Objekt oder aus einer Instanzmethode gerufen
    werden.
  - Geworfene Ananas werden nicht gecacht (nächster Aufruf rechnet erneut). Gecachte Werte werden **per Referenz** zurückgegeben
    (dieselbe Pizza, dasselbe Blech).
- **Grund:** Die Textform ist nicht eindeutig (jede Funktion heißt `<Funktion>`, Dauern sind gerundet, `[1]` und `["1"]` sehen
  gleich aus) und lieferte still Ergebnisse anderer Aufrufe.
- **Status:** fest.

### K-019 Lieferung: Rückruf, Trinkgeld, Endgültigkeit *(Trinkgeld-Teil abgelöst durch K-127: `priorität(n)`, letzter Wert gilt, kein Budgetfaktor)*
- **Entscheidung:** `wennDa` **ersetzt** einen früheren Rückruf. `trinkgeld(n)` akzeptiert jede Zahl (auch negativ oder
  gebrochen), Faktor `1 + Summe/10` kann ≤ 0 werden → sofort zu spät. Eine Zustellung ist endgültig: weiteres `warte`
  oder `trinkgeld` ändert sie nicht.
- **Status:** fest.

### K-020 Ofen-Randwerte *(Temperatur-Teil abgelöst durch K-127: kein `temperatur` mehr; `zeit = 0` → Budget 0 gilt weiter)*
- **Entscheidung:** `temperatur ≤ 0` oder `zeit = 0` → Budget 0 → der erste Schritt überschreitet (roh-Zweig bzw.
  VerbranntAnanas). `temperatur` muss eine Zahl sein (nicht notwendig ganzzahlig); Grenze exakt `> 485` (485 erlaubt,
  485.5 Verbrannt). Positionsargumente `ofen(250, 1s)` erlaubt (§14.2).
- **Status:** fest.

### K-021 Bereich `[a .. b]`
- **Entscheidung:** a, b beliebige Zahlen (sonst TypAnanas); Schritt 1 ab `a` (auch nicht-ganz: `[0.5 .. 2.5]` =
  `[0.5, 1.5, 2.5]`), inklusive bis `b`, absteigend bei `a > b`; mehr als 10 000 001 Elemente →
  `RechenAnanas: Der Bereich ist zu groß für ein Blech.`
- **Status:** fest.
- **Nachtrag:** NaN oder zwei gleiche unendliche Grenzen → `RechenAnanas: Bereich [a .. b] braucht endliche Zahlen.` (`[NaN .. 3]`
  war bisher ein leeres Blech); ist nur eine Grenze unendlich, bleibt es bei „zu groß für ein Blech“. Ergibt `x ± 1` wieder `x`
  (ab 2^53), bevor `b` erreicht ist → `RechenAnanas: Bereich [a .. b]: So große Zahlen lassen sich nicht mehr einzeln abzählen.`;
  `[2^53 .. 2^53]` hat ein Stück. Die Werte aller übrigen Bereiche (auch nicht-ganze) bleiben unverändert. `a` wird geprüft, bevor
  `b` ausgewertet wird.

### K-022 `sortiere`
- **Entscheidung:** stabil; Vergleichsfunktion muss eine Zahl liefern (sonst TypAnanas), nur das **Vorzeichen** zählt
  (inkonsistente Funktionen → Reihenfolge unspezifiziert). Ohne Funktion nur Zahlen, Texte (UTF-16-Codeeinheiten,
  §14.6), Dauern, Werte eines quattrostagioni; `diavolo`, Pizzen, Objekte → TypAnanas.
  Die Folge der Vergleiche ist fest (eigener TimSort in Interpreter und Laufzeit), unabhängig von der JS-Engine.
- **Status:** fest.
- **Nachtrag:** Liefert die Sortierfunktion NaN, zählt das als 0 – in Interpreter und Laufzeit.

### K-023 Preisrundung und Sonderpreise *(abgelöst durch K-105)*
- **Entscheidung:** Für Standardbeläge wird je Schicht `runde2(preis_unten + Standardpreis)` gebildet (vermeidet
  `0.30000000000000004`); eigene `preis()`-Methoden liefern ungerundet. `Ananas.preis()` = 0; eigene Beläge ohne
  Tabellenpreis 1.00 (auch als `Belag.preis()`).
- **Status:** fest.

### K-024 Nachgestellte Kommas
- **Entscheidung:** erlaubt im Blech-Literal (`[1, 2,]`) und in `quattrostagioni { A, B, C, D, }`; Syntaxfehler im
  Pizza-Literal, in Argument- und Parameterlisten, Deklarationen.
- **Status:** fest.

### K-025 Text-Escapes
- **Entscheidung:** genau `\n \t \r \" \\ \'`; jede andere Sequenz (auch `\u…`) →
  `P0001: Unbekannte Escape-Sequenz '\x' im Text.`; Zeilenumbruch im Text → Syntaxfehler. §1 ergänzt um `\r`, `\'`.
- **Status:** fest.

### K-026 Hawaii-Auslöser präzisiert *(Belag-Teil abgelöst durch K-105: nur noch Typ `hawaii` und `neu Hawaii(…)`)*
- **Entscheidung:** Panik bei **jeder** Zuweisung an eine `hawaii`-Variable/-Feld/-Parameter – auch `karton`
  (`hawaii x = karton;`); Deklaration ohne Initialisierer → keine Panik. `Blech<hawaii>` → nur W0666. Der Belag-Wert
  `Ananas` allein (`Bote.sage((Ananas))`, `p.hat(Ananas)`, `p - Ananas`, `Ananas.preis()`) → keine Panik.
  W0666 löst aus: Typ `hawaii`, bloßer Name `Ananas` als Wert, `Ananas` im Pizza-Literal – nicht Mitgliedsnamen
  (`Q.Ananas`, `k.Ananas()`) oder Deklarationsnamen. Panik gilt in allen Phasen (auch Lieferungen, `wennDa`-Phase).
  `neu Hawaii(...)` paniert auch ohne Klasse `Hawaii`.
- **Status:** fest.

### K-027 Textform-Mehrdeutigkeiten
- **Entscheidung:** Texte in Blech/Speisekarte erscheinen ohne Anführungszeichen; `[""]` wird `[]`, `{1: a, 1: b}`
  (Zahl 1 und Text "1") ist möglich. Bewusst beibehalten (Lesbarkeit für Anfänger); wer unterscheiden muss, nutzt `länge()`.
- **Status:** fest.

### K-028 Benannte Argumente bei eingebauten Funktionen
- **Entscheidung:** Builtins kennen nur die dokumentierten Namen (`stellen`, `start`, `max`, `temperatur`, `zeit`,
  `haltbar`, `grund`, `ersatz`); unbekannte benannte Argumente werden **ignoriert** (`Mathe.max(a: 1, b: 2)` →
  „max() ohne Zahlen?“). Bei eigenen Methoden gilt bei Doppelbelegung Position + Name der Positionswert. Beibehalten.
- **Begründung:** Stabilität; ein Fehler wäre schöner, lohnt aber den Eingriff derzeit nicht (Kandidat für später).
- **Status:** fest.

### K-029 `Spiegel.felder` und Calzone
- **Entscheidung:** nur Instanzfelder (keine `tiefkühl`-Felder), Basisklassen zuerst; `karton` → LeererKartonAnanas,
  Nicht-Objekt → TypAnanas. Unterklassen einer Calzone sind zugeklappt. `aufklappen()` auf Nicht-Calzone →
  LaufzeitAnanas; mehrfach → W0013 je Stelle. `speisekarte`-Felder einer Calzone sind von außen lesbar.
- **Status:** fest.

### K-030 Panik-Banner in Doku-`ausgabe`-Blöcken
- **Entscheidung (bestätigt ARCHITEKTUR §4, Interpreter-Agent):** In Doku-`ausgabe`-Blöcken ist der Banner optional
  (Prüfstand `ohnePanik`); in Beispiel-`.erwartet`-Dateien steht er immer (ARCHITEKTUR §3).
- **Status:** fest.

### K-031 Ein-/Ausgabe als SPEC §11.1
- **Entscheidung:** EINGABE.md wird als §11.1 Vertragstext übernommen, mit diesen Präzisierungen: Einträge von
  `optionen.eingabe` sind Texte; `onEingabe`, das `undefined` liefert oder wirft, gilt als EOF, andere Nicht-Texte werden
  zu Text; Prompt-Ereignis `{typ:"ausgabe", umbruch:false}`; `eingabe`-Ereignis nach **jedem** Leseversuch (bei EOF
  `text: null`); `.erwartet`: Prompt ohne Umbruch, Eingabe-Echo nie, `leeren` als `«leeren»`.
- **Status:** fest.

### K-032 Rekursionstiefe (Info)
- Lambdas zählen in die Aufruftiefe 900 (§14.4) – Umsetzung durch den Interpreter-Agent angekündigt; keine eigene Klärung.

### K-033 `hauptgang`-Signatur
- **Entscheidung:** Es zählt der Name `hauptgang` (erste Klasse in Quelltextreihenfolge, sonst Top-Level-Funktion);
  Signatur ungeprüft: ohne Parameter erlaubt, der erste Parameter erhält das Args-Blech (Typprüfung wie üblich),
  mehr als ein Parameter → Aritätsfehler; Rückgabewert wird ignoriert.
- **Status:** fest.

### K-034 `karton` in `margherita`
- **Entscheidung (bestätigt §14.6):** `margherita` darf `karton` halten (Text ist ein Referenztyp); §8 „für alle
  Nicht-Primitive“ wird zu „für alle Typen außer `salami`, `funghi`, `diavolo`“. Doku 10:typen widerspricht → U-07.
- **Status:** fest.

### K-035 `istAufgegangen()`
- **Entscheidung:** `ja` genau dann, wenn `gehenlassen()` aufgerufen wurde – nicht schon, wenn der Wert (durch `backen()`)
  berechnet ist. Doku 20:pf-teig korrigieren (U-07).
- **Status:** fest.

### K-036 `serviere` und Rückgabetyp
- **Entscheidung:** Der Rückgabetyp wird nicht geprüft: `serviere;` in einer Nicht-`leer`-Methode liefert `karton`,
  `serviere (x);` in einer `leer`-Methode liefert `x` (Aufrufer darf ihn benutzen), Methodenende ohne `serviere` → `karton`.
  Doku „Nur in leer-Methoden…“ abschwächen (U-07).
- **Status:** fest.

### K-037 Basiskonstruktor ohne `unten(…)`
- **Entscheidung:** Fehlt `unten(…)`, wird der Basiskonstruktor **ohne Argumente** aufgerufen; gibt es nur
  Basiskonstruktoren mit Parametern → `LaufzeitAnanas: Konstruktor von 'Basis' erwartet N Argument(e), bekam 0.`
  (kein stilles Überspringen). Klassen ohne eigenen Konstruktor reichen Argumente an die Basis durch (§14.9). §3 präzisiert.
- **Status:** fest.

### K-038 `auto` außerhalb von `schneide` *(abgelöst durch K-127: `auto` ist überall ein gewöhnlicher Name)*
- **Frage:** `Bote.sage((auto))` gibt `auto` aus (globaler Sentinel), `blech / auto` → TypAnanas „Unbekanntes“.
- **Entscheidung:** `auto` ist nur als Argument von `schneide(auto)` gültig; jede andere Verwendung des undeklarierten
  Namens → `LaufzeitAnanas: 'auto' ist nicht definiert.` Eine eigene Variable `auto` ist erlaubt und gewinnt.
- **Begründung:** Kein Sentinel-Wert im Typsystem (Wasm-Laufzeit braucht keinen „Unbekanntes“-Typ).
- **Betroffen:** Interpreter (U-21, umgesetzt in 0d34810). **Status:** fest (Test a10).

### K-039 Pizza-Methoden mit Text *(abgelöst durch K-105)*
- **Entscheidung:** `p.hat("Tomate")` akzeptiert einen Belagnamen als Text (gleich `p.hat(Tomate)`); `p + "x"` ist
  Textverkettung (§5: `+` mit Text). Beibehalten und dokumentieren (U-07).
- **Status:** fest.

### K-040 Textordnung (Compiler-Hinweis)
- **Entscheidung (bestätigt §14.6):** `<`/`sortiere` ordnen nach **UTF-16-Codeeinheiten** (`"😀" < "￿"` → `ja`), während
  `länge()`/`zeichen()`/`zerlege("")`/`für` Codepoints zählen. Die Rust-Laufzeit muss `encode_utf16`-Vergleich nutzen.
- **Betroffen:** WASM.md §2 (U-10), Differenz-Korpus (U-15: Fall mit U+1F355 vs. U+FF5E).
- **Status:** fest (Sprache), offen (Vertragstext WASM.md).

### K-041 HOST-ABI: Umbruch-Flag vs. `schreibe`
- **Entscheidung:** Separater Import `schreibe(ptr, len)`; `ausgabe(ptr, len)` bleibt zweistellig. Die undokumentierte
  Dreier-Form im Host entfällt.
- **Betroffen:** EINGABE.md §4 (U-09), Host (U-12), HOST-ABI.md (U-11). **Status:** offen.

### K-042 EOF ist endgültig
- **Entscheidung:** Hat ein Leseversuch EOF geliefert, liefern alle weiteren EOF – in jedem Motor. Ein `null`-Eintrag in
  `optionen.eingabe` bedeutet EOF ab dieser Stelle (spätere Einträge werden ignoriert). `hatMehr()` nach EOF → `nein`.
- **Begründung:** EINGABE.md §1 („nach EOF erneut → wieder karton“), Host-stdin verhält sich so.
- **Betroffen:** Interpreter (U-16, umgesetzt in 0d34810). **Status:** fest (Test a10).

### K-043 Host-Ladefehler
- **Entscheidung:** Kann ein Host ein `.pkarton` nicht laden (ungültig, falsche ABI-Version), sendet er
  `{typ:"fehler", code:"HOST", art:"intern", text:"PizzaFehler HOST: <Grund>"}` und `ende` mit **Exit 2** (wie
  PizzaFehler – das Programm wurde nie gestartet), nicht `art:"ananas"`.
- **Betroffen:** HOST-ABI.md §4/§9 (U-11), Host (U-12), ARCHITEKTUR §1 (`art` erweitert). **Status:** offen.

### K-044 `art`-Werte und Wand-Zeitlimit der UI
- **Entscheidung:** `art` ∈ {`syntax`, `pizzafehler`, `ananas`, `limit`, `intern`}. `intern` = Fehler von Host/Worker **vor**
  dem Programmstart (K-043 Ladefehler, Worker-/WASM-Instanziierungsfehler); interne Fehler eines **laufenden** Motors
  bleiben `art: "ananas"` (K-014). Das 10-s-Wand-Zeitlimit der UI/CLI meldet
  ~~`P0003`~~ – **ersetzt durch K-083/3 (Nutzerentscheidung): das Wand-Zeitlimit entfällt ganz**, es gilt überall nur das Schrittlimit P0002;
  der Playground bietet „Abbrechen“. `W-WASM`/`wasm` im Worker → `art:"intern"`, Code `WASM`.
- **Betroffen:** ARCHITEKTUR §1/§2, SPEC §12, UI (U-17: P0003 entfernen), Doku 30:ref-playground. **Status:** fest (Vertrag), offen (UI).

### K-045 WASM.md vs. HOST-ABI.md
- **Entscheidung:** Bei Widersprüchen gilt **HOST-ABI.md** (`panik` darf zurückkehren, Modul wickelt ab; `schritte()`/`zeitMs()`
  als Exportfunktionen). WASM.md wird angeglichen (U-10).
- **Status:** offen (Vertragstext).

### K-046 Kanonische Ereignisform und Exit-Codes
- **Entscheidung:** `umbruch` wird bei `Bote.sage` **weggelassen** (kanonisch); Vergleicher behandeln `umbruch:true` wie
  fehlend. Exit-Codes sind genau {0, 1, 2, 3, 39}; liefert ein Modul etwas anderes, behandelt der Host das als internen
  Fehler (K-014, Exit 1).
- **Betroffen:** Differenztests (U-14), HOST-ABI §5 (U-11), Host (U-12). **Status:** offen.

### K-047 Ganzzahlige Uhr
- **Frage:** `Uhr.vorspulen(0.5ms)` macht `zeitMs` = 10.5; Budgets mit Bruch-Millisekunden.
- **Entscheidung:** Die simulierte Uhr zählt **ganze Millisekunden**: `Uhr.vorspulen(d)` rundet `d` kaufmännisch auf
  ganze ms (`0.5ms` → 1, `0.4ms` → 0); `schritte` und `zeitMs` sind stets Ganzzahlen; Budgets sind `floor(...)`
  (Ofen bereits, Lieferung: `floor(max_ms × Faktor)`). Dauer-Werte selbst bleiben Kommazahlen (`10s / 3`).
- **Begründung:** Portabel (i64-Zähler), vergleichbar, §14.2 spricht von „Uhr-Millisekunden“.
- **Betroffen:** Interpreter (U-18, umgesetzt in 0d34810), Host-JSON (U-12). **Status:** fest (Test a10), offen (Host).

### K-048 Rundungsformel
- **Entscheidung (präzisiert §14.11):** `x.runden()`/`Mathe.runden(x)` = `sign(x) · round(|x|)` (half away from zero, keine
  Epsilon-Korrektur); `x.runden(n)`/`Mathe.runden(x, n)` mit n > 0 = `sign(x) · round(|x| · 10^n + 1e-9) / 10^n`;
  `euro()` = `round(|x| · 100 + 1e-9) / 100`, Vorzeichen davor, Komma, zwei Stellen, `-0,00 €` nie (→ `0,00 €`).
  Referenzwerte: `2.675.runden(2)` = 2.68, `1.005.runden(2)` = 1.01, `0.125.runden(2)` = 0.13, `(-0.5).runden()` = −1,
  `0.015.euro()` = `0,02 €`, `(-0.001).euro()` = `0,00 €`.
- **Status:** fest.
- **Nachtrag:** Für n < 0 gilt `sign(x) · round(|x| / 10^|n|) · 10^|n|` (ohne 1e-9; ist 10^|n| nicht mehr darstellbar, ist das
  Ergebnis 0). Für n > 0 bleibt eine ganze Zahl unverändert (auch in `währung` und `tausender`), ebenso jede Zahl, bei der `|x| ·
  10^n` überläuft: Endliches bleibt endlich. 10^n ist stets der nächste Double. Folge für K-103:
  `999999999999999900000.0.tausender(7)` zeigt alle Ziffern statt „1 Trd.“ (die Zahl liegt unter 10²¹).

### K-049 Zufall verbindlich
- **Entscheidung:** §11 „z. B. mulberry32“ → verbindlich mulberry32, Seed 42, `a + floor(r · (b − a + 1))`;
  Nicht-Ganzzahl → `TypAnanas: Zufall.zahl braucht eine Ganzzahl, nicht 2.5.`; erste Werte von `zahl(1, 6)`: 4, 3, 6, 5, 2, 4, 2, 4, 6, 3.
- **Status:** fest.

### K-050 `eingabe` für Doku-Codeblöcke
- **Entscheidung:** Ein Doku-Codeblock darf `eingabe: string[]` tragen (ARCHITEKTUR §4); alle Harnische (Interpreter-Tests,
  Prüfstand, Differenz, E2E) übergeben es als `optionen.eingabe`. Ohne Feld → EOF.
- **Betroffen:** tests/run-tests.js (U-06), pruefstand/run.js (U-19). **Status:** offen.

### K-051 `.eingabe`-Fallback
- **Entscheidung:** Vertraglich ist das Manifestfeld `eingabe`; eine gleichnamige `.eingabe`-Datei neben der `.pizza`
  ist als Fallback erlaubt und muss von allen Harnischen gleich behandelt werden; Prüfstand Teil B prüft, dass jede
  `.eingabe`-Datei referenziert wird und `interaktiv: true` eine `eingabe` hat.
- **Betroffen:** Prüfstand (U-19). **Status:** offen.

### K-052 Schluss-Zeilenumbruch von `.erwartet`
- **Entscheidung:** `.erwartet` endet mit genau einem `\n` (ARCHITEKTUR §3); Harnische normalisieren beidseitig höchstens
  **einen** Schluss-Umbruch, damit `Bote.sage((""))` am Programmende prüfbar bleibt.
- **Betroffen:** tests/run-tests.js (U-06), Prüfstand (U-19). **Status:** offen.

### K-053 `schrittLimit`-Sonderwerte
- **Entscheidung (fest, entspricht HOST-ABI §3):** `schrittLimit` ≤ 0, fehlend oder NaN → Standard 5 000 000;
  nicht-ganzzahlig → Abbruch beim Schritt `floor(limit) + 1` (`10.5` → Schritt 11).
- **Status:** fest.

### K-054 `leeren` im Terminal
- **Entscheidung:** CLI und Host senden bei TTY `\x1b[2J\x1b[3J\x1b[H` (löscht auch den Scrollback); ohne TTY nichts.
- **Betroffen:** bin/pizza.js (U-13, umgesetzt in 0d34810), Host (U-12). **Status:** fest (CLI), offen (Host).

### K-055 `abbrechen`/`weiter` im Block-Arm eines `wähle`-Ausdrucks
- **Frage:** K-015 erlaubt `abbrechen` im Arm einer `wähle`-**Anweisung** (verlässt das `wähle`). Gilt das auch für
  Block-Arme eines `wähle`-**Ausdrucks**, der innerhalb einer Schleife steht?
- **Entscheidung (Vorschlag Interpreter-Agent, bestätigt):** Nein. Block-Arme eines `wähle`-Ausdrucks beginnen – wie
  Lambda- und Ofen-Rümpfe – einen **neuen Kontext**: `abbrechen`/`weiter` dort → P0012, auch wenn der Ausdruck in einer
  Schleife steht. Den Wert liefert `serviere (x);` (§14.5).
- **Begründung:** Ein Ausdruck muss einen Wert liefern; ein stilles `karton` durch `abbrechen` wäre genau das, was K-015
  abschafft. Die Anweisungsform bleibt wie bei Java-`switch` (break verlässt das switch). Konsistent mit K-015, da dort
  „Kontextgrenze = alles, was einen Wert produziert“ gilt (Lambda, Ofen, wähle-Ausdruck).
- **Betroffen:** SPEC §15.3 (K-015 ergänzt), Doku (U-07). **Status:** fest (Test a10).

### K-056 Theke: Rückruf-Signaturen
- **Entscheidung:** `beiKlick(fn)` → `fn()`; `beiAenderung(fn)` → `fn(wert)` (Eingabe: Text, Haken: diavolo); `beiEnter(fn)` →
  `fn(text)`. Erneute Registrierung ersetzt, `karton` entfernt. Der Zustand (`wert()`, `an()`) ist **vor** dem Rückruf aktualisiert.
- **Begründung:** Beispiel in THEKE §2 (`() -> {…}`), Lambda-Toleranz erlaubt trotzdem `x -> …`; Java-Listener-Muster. Interpreter (da07b46) entspricht.
- **Status:** fest (a13).

### K-057 Theke: Bündelung, Synchronisationspunkte, Reihenfolge
- **Entscheidung (Interpreter-Auslegung bestätigt):** Änderungen an gezeigten Zutaten werden gepuffert; Synchronisationspunkte:
  vor jedem Warten in `bediene()`, nach jedem Rückruf (auch bei Ananas, vor dem Verlassen), vor `schliesse`, vor dem erneuten
  `fenster` bei `setzeTitel`, am Programmende (Theke noch offen). Eine `aendere`-Nachricht, ein Eintrag je Zutat (Reihenfolge der
  ersten Änderung), letzter Wert gewinnt; `stil` als ganzes Objekt; `hinzu`/`leeren` als vollständige `kinder`-Liste. Nicht gezeigte
  Zutaten erzeugen keine Nachricht; vom Renderer gemeldete Werte werden nicht zurückgesendet. `ausgabe` des Rückrufs steht vor der `aendere`.
- **Status:** fest (a13).

### K-058 Theke: `zeige()`, `setzeTitel`, Wiederöffnen
- **Entscheidung:** erstes `zeige` → `fenster` + `baum`; erneutes `zeige` → neuer `baum`, offene Änderungen verfallen, IDs bleiben;
  `zeige` nach Schließen öffnet wieder (`fenster` + `baum`); `setzeTitel` an gezeigter Theke sendet `fenster` erneut (kein eigenes
  `aendere`-Format); `zeige(karton)`/Nicht-Zutat → `TypAnanas: zeige() braucht eine Zutat, nicht karton.`; `zeige` liefert die Theke.
- **Begründung:** Interpreter-Verhalten; `fenster` als Titel-Transport spart ein Protokollfeld.
- **Status:** fest (a13).

### K-059 Theke: ein Elternteil
- **Entscheidung:** höchstens ein Container, keine Doppelnennung, keine Zyklen, gezeigte Wurzel gilt als belegt →
  `LaufzeitAnanas: Die Zutat 'z1' liegt schon woanders auf der Theke.` / `Die Zutat 'z1' kann nicht in sich selbst liegen.`;
  `leeren()` löst Kinder; `hinzu` liefert den Container.
- **Status:** fest (a13).

### K-060 Theke: IDs
- **Entscheidung:** Auto-IDs `z1, z2, …` nur für unbenannte Zutaten, belegte Nummern werden übersprungen (`id: "z2"` erlaubt);
  `id:` an jeder Zutat; `Theke` verbraucht keine Nummer; doppelt → `LaufzeitAnanas: Die ID 'ok' gibt es schon.`, leer → LaufzeitAnanas.
- **Status:** fest (a13).

### K-061 Theke ohne `bediene()` / Programmende (Nutzerentscheidung)
- **Frage:** Sendet das Programmende `schliesse`? (Interpreter da07b46: nein; mein erster Vorschlag: ja.)
- **Entscheidung (vom Nutzer getroffen, überschreibt die Interpreter-Auslegung):** **Ja.** Am Programmende wird ein noch offenes
  Fenster geschlossen wie bei normalen Programmen: nach dem letzten Puffer-Flush sendet die Laufzeit `{"v":1,"op":"schliesse"}` –
  nur wenn das Fenster offen ist (gezeigt und nicht `geschlossen`/`schliesse()`), auch bei Ende durch ungefangene Ananas oder
  P0002 – die `ui`-Nachrichten (Flush, `schliesse`) stehen dann **vor** dem `fehler`-Ereignis („Fenster zu, dann Fehlermeldung“;
  Interpreter c0bb852, Compiler hat Parität geprüft). Bei Hawaii-Panik gibt es keine Nachricht
  (harter Abbruch); Host und UI schließen das Fenster selbst. Host: Fenster zu → Prozess endet mit dem Exit-Code des Programms.
  Eine nie gezeigte Theke sendet nichts.
- **Betroffen:** Interpreter (U-34, umgesetzt in c0bb852), Beispiel-`.ui-erwartet` (U-35), UI-Vorschaufenster (U-36), Host (U-28), Compiler/Laufzeit (U-27).
- **Status:** fest (a13).

### K-062 Theke: eine pro Programm, eingebaute Klassen
- **Entscheidung:** zweites `neu Theke` → `LaufzeitAnanas: Es gibt nur eine Theke pro Programm.`; `bediene()` ohne `zeige` →
  `Die Theke ist leer.`; `bediene()` nach Schließen kehrt sofort zurück. `neu Zutat()` → RohlingAnanas; `erbt Knopf` → P0010;
  eine eigene Klasse `Knopf` hat Vorrang vor der eingebauten.
- **Status:** fest (a13).

### K-063 Theke ohne Renderer / Testfolge
- **Entscheidung:** Fehlen `onUiWarte` und `uiEreignisse`: W0100 **je Aufrufstelle** (allgemeine Warnregel §10), sofortige Rückkehr;
  `ui`-Ereignisse werden trotzdem emittiert (auch im CLI ohne GUI prüfbar). `uiEreignisse` erschöpft → `geschlossen`; `onUiWarte`
  liefert `null` oder wirft → `geschlossen`. `schliesse()` im Rückruf: Rückruf läuft zu Ende, danach kehrt `bediene()` zurück.
- **Status:** fest (a13).

### K-064 Theke: Ereignisse mit unpassendem Ziel
- **Entscheidung:** Ereignisse für unbekannte IDs, falsche Zutatenart, fehlende Rückrufe, falschen `wert`-Typ, inaktive Knöpfe,
  unbekannten `typ` → ignoriert; `aenderung` ohne Rückruf setzt den Zustand still; Haken akzeptiert `true`/`false` und `"true"`/`"false"`.
  `{"typ":"bereit"}` (native Hülle) ist intern.
- **Status:** fest (a13).

### K-065 Theke × Ananas, Panik, Eingabe, Ofen, Lieferung
- **Entscheidung:** Ananas aus Rückrufen verlassen `bediene()` (fangbar), Theke bleibt offen (am Programmende dann `schliesse`, K-061);
  Panik beendet sofort (Exit 39, keine `schliesse`-Nachricht – Host/UI schließen das Fenster selbst); `Bestellannahme`/`Bote` in
  Rückrufen wie überall; Warten verbraucht kein Budget; `bediene()` in `wennDa` erlaubt.
- **Status:** fest (a13).

### K-066 Theke: Werte und Typen
- **Entscheidung:** Texte speichern die Textform jedes Werts (`neu Knopf(5)` → `"5"`); `aktiv`/`setzeAn`/`sichtbar`/`an:` verlangen
  diavolo; `breite`/`hoehe` Ganzzahl (TypAnanas sonst), Standard 480×360, Werte ≤ 0 überlässt der Renderer seinem Standard;
  `titel` optional, Standard `""` (Renderer zeigt „Theke“). Fehlendes Argument und `karton` je Parameter: K-102.
- **Status:** fest (a13).

### K-067 Theke: Protokoll-Zahlformat und Testvergleich
- **Entscheidung:** JSON-Zahlen (Ganzzahlen für `breite`/`hoehe`; Stilwerte dürfen Kommazahlen sein), `true`/`false`, Strings.
  Zustandsfelder immer (`text`; `wert`; `text`+`an`; `kinder`), optionale Felder (`platzhalter` nicht leer, `aktiv: false`,
  `sichtbar: false`, `stil`) nur bei Abweichung. Harnische vergleichen `ui`-Nachrichten kanonisch (Schlüssel sortiert, Reihenfolge
  der Nachrichten zählt); `.ui-erwartet`/`.ereignisse` sind JSON-Lines; `ui` steht nicht in `.erwartet`.
- **Betroffen:** Prüfstand (umgesetzt), tests/run-tests.js (U-25), Differenz (U-26). **Status:** fest (Vertrag).

### K-068 Theke: Stile
- **Entscheidung:** `breite`/`hoehe`/`abstand`: Zahl ≥ 0 in Pixeln, Kommazahlen erlaubt (Renderer rundet), keine Einheiten-Strings;
  `ausrichtung` `links|mitte|rechts`; `schrift`, `farbe` wie THEKE §2. Unbekannter Schlüssel → `LaufzeitAnanas: Stil 'x' gibt es
  nicht. Erlaubt: …`; ungültiger Wert → `LaufzeitAnanas: Wert 'lila' ist für Stil 'farbe' nicht erlaubt. Erlaubt: …`;
  negative Zahl → LaufzeitAnanas, Nicht-Zahl → TypAnanas. Nachricht trägt das **ganze** Stil-Objekt. Der Renderer kennt zusätzlich
  Synonyme (`start|oben|zentriert|ende|unten|strecken`) – kein Widerspruch, aus pizza nicht erreichbar.
- **Status:** fest (a13).

### K-069 Theke: Schritte
- **Entscheidung:** Aufrufknoten wie überall; `t.bediene();` ohne Rückruf = 3 Schritte; Warten und Zustellung kosten 0.
- **Status:** fest (a13).

### K-070 W0100
- **Entscheidung:** `W0100: Keine Theke verfügbar – Fenster wird nicht angezeigt.`, einmal je Aufrufstelle, beeinflusst den Exit-Code nicht.
- **Status:** fest (a13).

### K-071 Theke: Textformen
- **Entscheidung (Interpreter-Form übernommen, statt `Knopf#z3`):** Zutaten `Knopf(z3)`, Theke `Theke(<titel>)` bzw. `Theke()`.
- **Status:** fest (a13).

### K-072 Theke: Compiler/Host
- **Entscheidung:** Compiler meldet `nichtUnterstuetzt` für Theke, bis `ui_senden`/`ui_warte` da sind (Fallback Interpreter);
  `ui_warte` mit Retry-Muster (K-013); Host schließt das Fenster bei `schliesse` bzw. am Laufende und beendet den Prozess mit dem Exit-Code (K-061).
- **Status:** offen (U-27, U-28).

### K-073 Theke: Setter lösen keine Rückrufe aus; identische Werte
- **Frage (Beispiel-Agent):** Lösen `setzeAn`/`setzeWert` `beiAenderung` aus? Zählt `setzeText` mit identischem Wert?
- **Entscheidung:** Programmatische Setter lösen **keine** Rückrufe aus (verhindert Rückkopplungsschleifen; Rückrufe = Nutzerhandlung).
  Ein Setzen auf den identischen Wert zählt als Änderung (einfach, deterministisch; Renderer-Update ist idempotent).
- **Status:** fest (a13).

### K-074 Doku-Codeblöcke mit Theke
- **Entscheidung:** Doku-Codeblöcke dürfen `uiEreignisse: object[]` und `uiErwartet: object[]` tragen (analog K-050); alle Harnische
  übergeben/prüfen sie. Prüfstand umgesetzt.
- **Betroffen:** tests/run-tests.js (U-31, umgesetzt in d35d412), ARCHITEKTUR §6. **Status:** fest.

### K-075 Theke: Stil entfernen
- **Frage (Renderer):** Renderer behandelt `stil` als Teil-Update (`null` setzt zurück), Interpreter sendet das ganze Objekt – ein
  entfernter Schlüssel bliebe im Renderer stehen. Heute: `stil("breite", karton)` → TypAnanas.
- **Entscheidung:** `stil(schlüssel, karton)` entfernt den Stil; die nächste Nachricht trägt im Stil-Objekt `null` für entfernte
  Schlüssel (kompatibel mit beiden Lesarten). Renderer bleibt unverändert.
- **Betroffen:** Interpreter (U-32, umgesetzt in d35d412). **Status:** fest (a13).

### K-076 Text-Methoden und Codepoints (Fuzz-Fund W2)
- **Frage:** `"🍕".ersetze("", "-")` zerschneidet im Interpreter das Surrogatpaar (`split("")`), der Wasm-Pfad lässt den Text unverändert.
- **Entscheidung:** Ein **leerer Suchtext ersetzt nichts** – `t.ersetze("", x)` liefert `t` unverändert (auch für ASCII: nicht mehr
  `"a-b"`). Allgemein arbeiten alle Text-Methoden auf **Codepoints** (`länge`, `zeichen`, `zerlege("")`, `für`), nur `<`/`sortiere`
  vergleichen bewusst nach UTF-16-Codeeinheiten (K-040). Weitere UTF-16-Abhängigkeiten gibt es nicht (`enthält`, `beginntMit`,
  `endetMit`, `ersetze` mit nicht-leerem Suchtext, `trimme`, `wiederhole`, `groß`/`klein` sind codepoint-sicher; Text hat kein `umdrehen`).
- **Begründung:** Einfach und portabel; Java-`replace("", "-")` (`-a-b-`) und JS-`split/join` (`a-b`) widersprechen sich ohnehin.
- **Betroffen:** Interpreter (U-33, umgesetzt in d35d412), Fuzz-Repro `tests/fuzz/funde/text-ersetze-leer-surrogat.pizza`. **Status:** fest (a10).

### K-077 Zufall: Saat als Laufoption (Nutzerwunsch „RNG“)
- **Frage:** Spiele laufen mit fester Saat 42 (K-049) immer gleich.
- **Entscheidung:** Neue Option `optionen.zufallsSaat` (Ganzzahl; wird wie `Zufall.saat(n)` auf `n mod 2^32` normalisiert; fehlt
  oder ist keine Ganzzahl → **42**). Damit bleiben Tests, Beispiele, Doku und Differenztests deterministisch. **Playground, CLI und
  EXE/Host** verwenden standardmäßig eine **echte** Saat (z. B. aus Zeit/`crypto`) und zeigen **denselben Text** `Saat: N` an
  (Playground: Infozeile in der Konsole + Option „feste Saat 42“; CLI/EXE: `--saat=N`, ohne Option Zeile `Saat: N` im Terminal).
  Kein neues Ereignis – wer die Saat erzeugt, zeigt sie an (K-082: gleicher Inhalt, Hülle verschieden).
- **Begründung:** Reproduzierbarkeit bleibt (Saat ablesen → `--saat`), Determinismus der Harnische bleibt, keine Protokolländerung.
- **Betroffen:** Interpreter (U-37), CLI (U-38), UI (U-39), Host/Compiler (U-40: HOST-ABI Export `saat_setzen(i32)` vor `start`,
  optional – fehlt der Export, bleibt 42), Doku (U-41). **Status:** fest (Interpreter ce303cb, a10); offen: CLI, UI, Host/Compiler.

### K-078 Zufall: API und exakte Algorithmen
- **Entscheidung:** Generator **mulberry32** (32-Bit-Zustand), Ziehung `r ∈ [0, 1)` mit Auflösung 2⁻³², jede Methode zieht genau so oft
  wie angegeben:
  - `Zufall.saat(n)` setzt den globalen Strom neu (n Ganzzahl, sonst TypAnanas; normalisiert `n mod 2^32`, also `-1` → 4294967295);
    `Zufall.saat()` liefert die normalisierte Saat des aktuellen Stroms (Standard 42).
  - `Zufall.zahl(a, b)` = `a + floor(r · (b − a + 1))` (Ganzzahlen, a > b wird getauscht; bewusst wie bisher, K-049) – 1 Ziehung.
  - `Zufall.kommazahl()` = `r`; `Zufall.kommazahl(a, b)` = `a + r · (b − a)` (Zahlen, a > b getauscht) – 1 Ziehung.
  - `Zufall.wahr(p)` = `r < p` (p Zahl, sonst TypAnanas; p ≤ 0 → immer `nein`, p ≥ 1 → immer `ja`) – immer 1 Ziehung.
  - `Zufall.wähle(blech)` = `blech.stück(1 + floor(r · n))`; leeres Blech → `KeinStückAnanas: Das Blech ist leer – kein Stück da.` – 1 Ziehung.
  - `Zufall.mische(blech)` → **neues** Blech, Fisher-Yates von hinten: für `i = n−1 … 1`: `j = floor(r · (i + 1))`, tausche `i`/`j`
    (n−1 Ziehungen; n ≤ 1 → Kopie ohne Ziehung).
  - Unabhängige Generatoren: `neu Zufall(saat)` mit denselben Methoden (eigener Strom, beeinflusst den globalen nicht);
    `neu Zufall()` zieht seine Saat aus dem globalen Strom: `floor(r · 2^32)` (1 Ziehung). Textform `Zufall(<saat>)`.
  - Referenzwerte (Saat 7): `zahl(1, 6)` → 1 1 6 5 4 3; `kommazahl()` → 0.011704753153026104, 0.06195825757458806, 0.97690763277933;
    `mische([1, 2, 3, 4, 5])` → `[4, 2, 3, 5, 1]`; `neu Zufall()` nach `saat(7)` → Saat 50271532. Saat 42: 4 3 6 (K-049).
- **Begründung:** Bit-identisch in Interpreter, Wasm und Host (nur Ganzzahl-Arithmetik und IEEE-Multiplikation); Schrittkosten wie
  normale Aufrufe.
- **Status:** fest (Interpreter ce303cb, a10); Compiler/Host offen (U-40).

### K-079 Vorratskammer: persistenter Zustand (Nutzerwunsch „State“)
- **Entscheidung – Sprache:** `Vorratskammer v = neu Vorratskammer("pizza-imperium");` – Name = Namensraum `[a-z0-9-]{1,40}`, sonst
  `LaufzeitAnanas: Ungültiger Kammername 'X' (erlaubt: a–z, 0–9, '-', 1–40 Zeichen).`; mehrfaches `neu` mit gleichem Namen → dieselbe
  Kammer. Methoden: `lege(schlüssel, wert)` → Kammer, `hole(schlüssel)` (fehlt → `karton`), `hole(schlüssel, ersatz)`, `hat(schlüssel)`,
  `entferne(schlüssel)` → alter Wert/`karton`, `schlüssel()` → Blech (Einfügereihenfolge), `länge()`, `leeren()`, `name()`.
  Schlüssel sind Texte (sonst TypAnanas). Erlaubte Werte: `salami`, `funghi` (endlich), `margherita`, `diavolo`, `karton`, Blech und
  Speisekarte daraus (verschachtelt; Speisekarten-Schlüssel Texte) – sonst
  `TypAnanas: 'X' lässt sich nicht einlagern (erlaubt: Zahlen, Texte, Wahrheitswerte, karton, Bleche und Speisekarten daraus).`
  **Wertsemantik:** `lege` und `hole` kopieren tief (spätere Änderungen am Blech wirken nicht in die Kammer und umgekehrt).
  Limit **1 MiB** serialisiert pro Kammer und **2 MiB** für alle Kammern eines Programms (passt in jeden localStorage, K-082) →
  `LaufzeitAnanas: Die Vorratskammer 'x' ist voll (Limit 1 MiB).` bzw. `… Der Vorrat ist voll (Limit 2 MiB).` (Änderung wird verworfen).
  Textform `Vorratskammer(<name>)`.
- **Schreibzeitpunkt:** **sofort bei jeder Änderung** (`lege`, `entferne`, `leeren`) – einfach, robust bei Abbruch/Panik, kein zusätzlicher
  Synchronisationspunkt nötig.
- **Status:** fest (Interpreter ce303cb, a10).

### K-080 Vorratskammer: API, Ereignisse, Serialisierung
- **Entscheidung:** `optionen.vorrat?: { [name]: Eintrag[] }` mit `Eintrag = [schlüssel, wert]` (Eingangszustand, JSON-Werte wie unten);
  Ereignis bei jeder Änderung: `{ typ: "vorrat", name, schluessel, wert }` – `wert: null` bei `entferne`, `schluessel: null` bei `leeren`
  (nicht in `.erwartet`). `optionen.onVorrat?(name, eintraege)` erhält nach jeder Änderung die **vollständige** Kammer (Persistenz-Hook);
  fehlen `vorrat` **und** `onVorrat`, warnt das erste `neu Vorratskammer` einmal pro Programm
  `W0101: Keine Vorratskammer verfügbar – Zustand wird nicht gespeichert.` (Kammer arbeitet im Speicher weiter).
  **Serialisierung (JSON, Version 1):** `{"v":1,"name":"x","eintraege":[["schlüssel",wert],…]}` – Zahlen als JSON-Zahlen (Textform
  `String(x)`, `-0` → `0`, `NaN`/`Infinity` nicht einlagerbar), Texte als Strings, `ja`/`nein` → `true`/`false`, `karton` → `null`,
  Blech → Array, Speisekarte → `{"speisekarte":[["k",v],…]}` (Paarliste erhält Reihenfolge und Schlüsseltyp). Harnische vergleichen
  `vorrat`-Ereignisse kanonisch; Testdateien `<name>.vorrat.json` (Eingangszustand im Format `{ name: eintraege }`).
- **Begründung:** Paarlisten statt Objekten, weil JS-Objekte ganzzahlähnliche Schlüssel umsortieren; vollständige Kammer im Hook hält
  Backends trivial (eine Datei/ein localStorage-Eintrag je Kammer).
- **Status:** fest (Interpreter ce303cb, a10); Harnische außer Prüfstand/run-tests offen (U-43).

### K-081 Vorratskammer: Backends (Playground, EXE/Host, Wasm)
- **Entscheidung:** Playground: `localStorage["pizza.vorrat.<name>"]` = Serialisierung aus K-080; **kein** Ansichts-Dialog – nur der Befehl
  „Vorrat löschen“ (Kammer wählen/alle), gleichlautend auch in der EXE (`--vorrat-loeschen <name|alle>`, K-083/5); Worker-Brücke synchron (wie Eingabe). EXE/Host: Datei `%APPDATA%\pizza\vorrat\<name>.json` bzw.
  `$XDG_DATA_HOME/pizza/vorrat/<name>.json` (Fallback `~/.local/share`), **atomar** (Temp-Datei + Umbenennen). HOST-ABI (optionale
  Imports, ABI-kompatibel: Modul deklariert sie nur bei Nutzung, Host ohne Unterstützung → W0101-Verhalten): `vorrat_lesen(name_ptr,
  name_len, puffer_ptr, puffer_kap) -> i32` (Länge des JSON, `-1` = keine Kammer, `> kap` → Retry wie K-013) und
  `vorrat_schreiben(name_ptr, name_len, json_ptr, json_len) -> i32` (0 = ok, < 0 → `LaufzeitAnanas: Die Vorratskammer 'x' konnte nicht
  gespeichert werden.`). Lesen beim ersten `neu Vorratskammer(name)`, Schreiben bei jeder Änderung.
- **Betroffen:** UI (U-39), Host (U-42), Compiler/HOST-ABI (U-40), Doku (U-41), Harnische (U-43), Beispiel Idle-Game (U-44).
- **Status:** offen.

### K-082 Grundsatz „Browser = nativ“ (Nutzerentscheidung)
- **Entscheidung:** Sprache, Standardbibliothek, Eingabe, Zufall, Vorratskammer und Theke verhalten sich im Playground und nativ
  (EXE/Linux) **gleich**, und es wird **das Gleiche angezeigt** (Texte, Codes, Zeilenangaben, Banner, Zahl-/Dauer-Format,
  Theke-Inhalt mit gleicher Engine/CSS/Thema/Standardgröße). Zulässig sind nur Hüllen-Unterschiede (OS-Fensterrahmen vs.
  schwebendes Fenster, Terminal vs. Konsolen-Panel, Dateispeicherort vs. localStorage). Was nur nativ Sinn ergibt, wird nicht gebaut.
- **Festgehalten:** SPEC.md und ARCHITEKTUR.md (Kopf). Jede künftige Klärung wird daran geprüft.
- **Status:** fest.

### K-083 Prüfung aller Verträge gegen K-082 – Befunde
Technische Angleichungen (vom Klärungs-Agenten entschieden, Aufträge unten):
- **Anzeigeform von Warnungen/Fehlern (U-45):** überall exakt `<text>` + ` (Zeile Z, Spalte S)` wenn vorhanden – Playground-Konsole
  (statt „Z. 30:7“-Präfix), CLI, EXE. Das Ereignis selbst bleibt unverändert.
- **`detail` (K-014) wird nirgends angezeigt** – nur Ereignisdatum für Entwickler (CLI/Host: nur mit `--debug`).
- **`leeren` ohne Terminal** (Pipe/Datei): keine Steuersequenz – zulässige Hülle (eine Pipe ist keine Anzeige); auf jeder Anzeige wird geleert.
- **Hawaii-Banner:** gleicher Text; stderr (Terminal) vs. Fehlerausgabe (Konsole) ist Hülle – ok.
- **Eingabe-EOF:** Strg+D (Terminal) vs. Knopf (Konsole) ist Hülle; Echo der Eingabezeile erscheint überall genau einmal – ok.
- **Zufallssaat-Anzeige:** derselbe Text `Saat: N` (K-077 angepasst).
- **Vorratskammer-Grenzen:** 1 MiB je Kammer + 2 MiB gesamt, identische Fehlertexte (K-079 angepasst); Speicherort ist Hülle.
- **Theke-Standardgröße 480×360, Schließen → `geschlossen`, gleiche Engine/CSS** – bereits gleich (K-066, THEKE §1).
- **Exit-Code-Anzeige:** UI-Badge vs. Shell-`$?` – Hülle; CLI zeigt `Exit-Code: N` nur mit `--info` (bestehend).

Verstöße mit Nutzerwirkung – **Entscheidung des Nutzers nötig** (an den Koordinator gemeldet, Empfehlung in Klammern):
1. **Linux-Variante ohne Theke** (`linux-x64` statisch, W0100) – im Browser gibt es die Theke immer. (Empfehlung: streichen; nur
   Varianten mit Theke; fehlt WebKitGTK/WebView2 → klare Fehlermeldung statt stiller W0100-Betrieb.)
2. **Programm-Argumente** (`hauptgang(Blech<margherita> args)`): CLI/EXE können sie übergeben, der Playground nicht.
   (Empfehlung: Eingabefeld „Argumente“ im Playground; Alternative: Args aus der Sprache streichen.)
3. **Wand-Zeitlimit 10 s (P0003)** gibt es nur im Playground; nativ läuft dasselbe Programm weiter. (Empfehlung: P0003 abschaffen –
   das Schrittlimit P0002 gilt überall gleich, der Playground behält nur „Abbrechen“.)
4. **Theke-Thema:** Playground folgt dem Seiten-Thema (hell/dunkel per Umschalter), nativ dem System. (Empfehlung: beide folgen dem
   Systemthema; der Playground-Umschalter wirkt nicht auf die Theke. Alternative: Umschalter auch im nativen Fenster.)
5. **Vorrat-Verwaltung:** Playground-Dialog „Vorrat“ (ansehen/löschen) hätte nativ kein Gegenstück. (Empfehlung: Dialog weglassen;
   Verwaltung über die Sprache (`leeren`) und einen gleichen Befehl/Knopf „Vorrat löschen“ in beiden Hüllen.)
6. **Eingabe-Fallback „Eingaben vorab eintragen“** ohne Cross-Origin-Isolation (EINGABE §3) ist ein anderer Modus als nativ.
   (Empfehlung: streichen – ohne Isolation klare Fehlermeldung; die Auslieferung setzt die Header ohnehin.)
7. **Saat-Standard:** echte Saat in Playground, CLI und EXE – gleich (keine Frage); nur Tests/Beispiele mit 42 – ok.
**Nutzerentscheidungen (alle sechs Punkte, über den Koordinator):**
1. Linux-Variante ohne Theke **gestrichen** (auch arm64-musl ohne Fenster); nur Varianten mit Fenster; fehlende WebView → klare Meldung.
   Host-Build: Windows per cargo-xwin (MSVC, eine EXE mit Fenster), Linux-Fenster-Variante auf bookworm.
2. **Argumente-Feld** im Playground für `hauptgang(args)`.
3. **Wand-Zeitlimit P0003 abgeschafft** – nur Schrittlimit + Abbrechen (K-044 angepasst).
4. **Thema:** Browser folgt dem OS-Thema und damit auch das Programmfenster; schaltet der Nutzer die Seite um, gilt das auch für das
   Programmfenster; nativ: OS-Thema.
5. **Nur „Vorrat löschen“** als gleicher Befehl in beiden Hüllen, kein Ansichts-Dialog.
6. Eingabe-Fallback „Eingaben vorab“ **gestrichen** – ohne Cross-Origin-Isolation klare Fehlermeldung.
- **Festgehalten:** THEKE.md §4, EINGABE.md §3, ARCHITEKTUR §2, SPEC §2/§12/§15.3 (K-044)/§15.4/§16.2.
- **Status:** fest (Vertrag); Umsetzung U-17, U-39, U-42, U-53 … U-55.

### K-084 Theke v2: `Takt` – Zeitgeber (Nutzerentscheidung: Takt hat Vorrang)
- **Entscheidung (Vorschlag THEKE-ERWEITERUNGEN §1 übernommen):** `Takt` ist eine **unsichtbare Zutat**: `neu Takt(intervall, beiTakt?)`
  (auch `intervall:`/`beiTakt:`/`id:`), Methoden `aktiv(diavolo)`/`aktiv()`, `setzeIntervall(d)`, `intervall()`, `beiTakt(fn)`
  (ersetzt; `karton` entfernt). Er läuft nur, wenn er im **gezeigten Baum** liegt; mehrere Takte = mehrere Zutaten; Start/Stopp über
  die normale `aendere`-Bündelung (`aktiv`), neuer `baum`/`schliesse` beenden ihn. `intervall`: Dauer (sonst TypAnanas), auf ganze
  ms gerundet (K-047), **≥ 100 ms** sonst `LaufzeitAnanas: Ein Takt braucht mindestens 100ms, nicht 50ms.`; `Uhr.vorspulen`/die
  simulierte Uhr haben keinen Einfluss. Rückruf `fn(anzahl)` mit `anzahl` (salami ≥ 1) = seit dem letzten Schlag verstrichene
  Intervalle (Nachholregel); fehlendes/ungültiges `anzahl` → 1. Ereignis für unbekannte ID, Nicht-Takt oder inaktiven Takt → ignoriert
  (K-064). Textform `Takt(t1)`; `erbt Takt` → P0010.
- **Protokoll:** Knoten `{"id","art":"takt","intervall":1000}` (+ `aktiv:false` bei Abweichung); Renderer → Programm
  `{"typ":"takt","id","anzahl"}`. **Nachholregel des Renderers** (Engine `theke.js`, läuft identisch im Playground und in der nativen
  WebView – K-082): `anzahl = floor((jetzt − letzter) / intervall)` (≥ 1), `letzter += anzahl·intervall`; Intervallwechsel startet die
  Zählung neu; `aktiv:false`, Entfernen aus dem Baum, neuer `baum`, `schliesse` stoppen den Timer. Die Brücken (Playground-Warteschlange,
  Host-Kanal) **fassen** aufeinanderfolgende `takt`-Ereignisse derselben `id` zusammen (Summe der `anzahl`) – in beiden Hüllen gleich.
- **Determinismus:** Schläge sind gewöhnliche Ereignisse (`uiEreignisse`/`.ereignisse` im Test, echte Zeit im Renderer). Warten kostet
  weder Schritte noch simulierte Zeit; der Rückruf zählt seine Anweisungen (K-069).
- **Begründung:** Kein neues `op`, keine Protokollversion, kein Host-Code (Timer in der Engine) → Browser = nativ automatisch.
- **Betroffen:** Interpreter (U-48, umgesetzt in 4b7a2af), Compiler (U-49), UI/Host-Brücken (U-50), Doku (U-51), Idle-Beispiel (U-52).
- **Status:** fest (a13).

### K-085 Zahlformat `tausender(n?)`, `kompakt(n?)`, `euro(kompakt: ja)`
- **Entscheidung:** `x.tausender(n = 0)`: Rundung nach K-048 auf n Stellen, Tausendergruppen mit Punkt, Dezimalkomma, genau n
  Nachkommastellen (`1234567.tausender()` → `1.234.567`, `.tausender(2)` → `1.234.567,00`, `(-1234.5).tausender()` → `-1.235`).
  `x.kompakt(n = 2)`: größte Stufe mit `|x| ≥ 10^k`: `Tsd.` 10³, `Mio.` 10⁶, `Mrd.` 10⁹, `Bio.` 10¹², `Brd.` 10¹⁵, `Trio.` 10¹⁸;
  Ergebnis = `runden(x / Stufe, n)` als Dezimaltext mit Komma **ohne** nachgestellte Nullen + Leerzeichen + Stufe
  (`1234567.kompakt()` → `1,23 Mio.`, `.kompakt(1)` → `1,2 Mio.`, `2000000.kompakt()` → `2 Mio.`, `1500.kompakt()` → `1,5 Tsd.`);
  `|x| < 1000` → `runden(x, n)` mit Komma (`999.5.kompakt()` → `999,5`, `12.345.kompakt()` → `12,35`); `|x| ≥ 10²¹` → ~~JS-Textform mit
  Komma (`1,5e+22`)~~ **ersetzt durch K-103** (weitere Stufen bis `Dezd.`, darüber `m × 10ⁿ`). `x.euro(kompakt: ja)` = `kompakt(2) + " €"`. Reine Textoperationen → identisch in allen Motoren.
- **Betroffen:** Interpreter (U-48, umgesetzt in 4b7a2af), Compiler/Laufzeit (U-49), Doku (U-51). **Status:** fest (a10).

### K-086 Theke v2: `Fortschritt`, `Abschnitt`, `Tabelle`, `Reiter`, `hinweis`, `schrift: "riesig"`
- **Entscheidung (Vorschläge §3–§7 übernommen):**
  - `Fortschritt(wert: 0, text: "")`: `wert()`/`setzeWert(x)` (Zahl, auf 0…1 geklemmt, NaN → 0 – auch in der Sprache), `text()`/`setzeText`;
    Knoten `{"art":"fortschritt","wert":0.25}` + `text` nur wenn nicht leer. Keine Ereignisse.
  - `Abschnitt(titel, Blech<Zutat>)`: Container wie Stapel plus `titel()`/`setzeTitel`; Knoten `{"art":"abschnitt","titel","kinder"}`.
  - `Tabelle(spalten, zeilen)`: `spalten()`/`setzeSpalten(blech)`, `zeilen()`/`setzeZeilen(blech)`; Zellen werden als **Textform**
    gespeichert (K-066); Knoten `{"art":"tabelle","spalten":[…],"zeilen":[[…]]}`; `setzeZeilen` sendet die ganze Liste. Keine Ereignisse.
  - `hinweis(text)`/`hinweis()` an **jeder** Zutat (Tooltip); Feld `hinweis` nur wenn nicht leer; gilt in `baum` und `aendere`.
  - `Reiter(titel, seiten)`: `waehle(n)` (1-basiert, außerhalb → KeinStückAnanas), `gewaehlt()`, `beiAenderung(fn)` → `fn(n)`;
    Knoten `{"art":"reiter","titel":[…],"gewaehlt":1,"kinder":[…]}`; Ereignis `{"typ":"aenderung","id","wert":n}` (Zustand vor dem
    Rückruf aktualisiert; `wert` keine Ganzzahl in 1…k → ignoriert). Fehlende Titel → „Seite n“ (Renderer).
  - Stil `schrift` zusätzlich `"riesig"` (Whitelist und Fehlertext-Liste K-068 erweitern).
  - `Meldung` (P3-Idee) **nicht** in v2.
- **Betroffen:** Interpreter (U-48, umgesetzt in 4b7a2af), Compiler (U-49), Doku (U-51); Renderer bereits umgesetzt. **Status:** fest (a13).

### K-087 Lange laufende Theke-Programme: Schrittlimit je Rückruf, `Uhr.echt()`
- **Entscheidung:** (1) Das Schrittlimit (P0002) gilt für die Top-Level-Ausführung (inkl. `hauptgang`, `wennDa`-Phase) und **für jeden
  Theke-Rückruf jeweils neu**: beim Zustellen eines Ereignisses wird die Zählbasis gesetzt; `schritte`, `Uhr.jetzt()` und Budgets zählen
  unverändert weiter (nur die P0002-Prüfung bezieht sich auf `schritte − Basis`). Die Basis wird **nur** beim Zustellen eines
  Ereignisses gesetzt und sonst nie zurückgesetzt – nach `bediene()` gilt die Basis des letzten Rückrufs also auch für den folgenden
  Top-Level-Code (Interpreter 4b7a2af; bestätigt: einfachste Regel, deterministisch). Deterministisch und in allen Motoren gleich.
  (2) `Uhr.echt()` → Dauer seit 1970-01-01 (Wanduhr, ganze ms); Test: `optionen.echtzeit` (Startwert in ms, wächst nicht);
  HOST-ABI-Import `echtzeit_ms() -> f64` (Compiler/Host). Browser = nativ: beide liefern die Systemzeit.
- **Begründung:** Idle-Spiele laufen stundenlang; Endlosschleifen in einem Rückruf werden weiterhin erkannt.
- **Betroffen:** Interpreter (U-48, umgesetzt in 4b7a2af), Compiler/HOST-ABI (U-49), Host (U-50), Doku (U-51). **Status:** fest (a13).

### K-088 Vorratskammer: Namensräume im Playground, CLI-Löschbefehle, Doku-Blöcke (Nutzerentscheidungen)
- **Entscheidung:** (a) **Beispiel-Tabs** im Playground nutzen einen eigenen Vorrat-Namensraum `localStorage["pizza.vorrat-beispiel.<name>"]`,
  **eigene Tabs** die echten Kammern `pizza.vorrat.<name>` – Beispiele können den Spielstand des Nutzers nicht überschreiben; der Befehl
  „Vorrat löschen“ wirkt auf den Namensraum des aktiven Tabs. (b) **CLI/EXE:** `--vorrat-loeschen <name>` löscht genau eine Kammer
  (auch eine Kammer namens `alle`), `--vorrat-loeschen-alle` löscht alle; beide ohne Programmlauf, Texte `Vorrat '<name>' gelöscht.`
  und `Alle Vorräte gelöscht.` auf stdout, ungültiger Name → Exit 2 mit Hinweis (Interpreter-CLI fc38340). Host/EXE übernehmen
  dieselben Optionen und Texte (K-082). (c) Doku-Codeblöcke dürfen `zufallsSaat`, `vorrat`, `vorratErwartet` und `echtzeit`
  tragen (wie die Optionen; Prüfstand umgesetzt, ARCHITEKTUR §6).
- **Begründung:** Beispiele sind Lehrmaterial, kein Spielstand; „alle“ als Wert wäre mit einer Kammer dieses Namens mehrdeutig.
- **Betroffen:** UI (U-53 ergänzt), Host (U-54 ergänzt), tests/run-tests.js (U-43 ergänzt). **Status:** fest (Vertrag); CLI umgesetzt.

### K-089 Speicher-/Textgrenze: einheitlich fangbare Kühlschrank-Ananas in allen Motoren (Nutzerentscheidung)
- **Frage:** Fuzz-Fund gueltig-s42-266 – `t = t + t` in einer Schleife sprengt die Text-/Speichergrenze. Der Interpreter
  meldete den V8-`RangeError` („Invalid string length“) als internen Fehler (K-014), die Wasm-Laufzeit trappte in `alloc_roh`.
- **Entscheidung:** Erreicht ein Programm die Speicher-/Textgrenze eines Motors, melden **alle Motoren** einheitlich die
  fangbare `LaufzeitAnanas: Der Kühlschrank ist voll (Speicherlimit erreicht).` – Interpreter: Engine-Grenzen der JS-Engine
  (`RangeError` „Invalid string/array length“, Allokationsfehler) werden in `normalisiere` darauf abgebildet; Wasm/Host:
  die Laufzeit prüft die Allokation vorab (`verkette`) und wirft die Ananas, statt zu trappen. Die **genaue Grenze** (und damit
  die Schrittzahl/Ausgabe bis zum Wurf) darf je Motor verschieden sein; Differenztests werten solche Abweichungen als
  „speicherlimit“ (dokumentierte Grenze, kein Fehler). K-014 (interner Fehler) bleibt echten Motorfehlern vorbehalten.
- **Begründung:** Gleicher, fangbarer Text in allen Motoren; ein Speicherüberlauf ist ein Programmzustand, kein Ofendefekt.
- **Betroffen:** Interpreter (`site/js/pizza.js` `normalisiere`), Wasm-Laufzeit (`laufzeit/src/text.rs` `verkette`),
  `tests/differenz/motoren.js`, Regressionsfall `tests/faelle/kuehlschrank-voll-text`; Prüfstand a10 K-089.
  **Status:** fest; umgesetzt in f88cb62.

### K-090 Theke v3: Animationen – Sprache, Protokoll, Determinismus (Nutzerwunsch „ein paar Animationen“ im Idle-Game)
- **Frage:** Wie bekommt das Pizza-Imperium hüpfende Knöpfe, schwebende „+12“, Funkeln bei Glückstreffern, einblendende Zeilen,
  aufpoppende Erfolge und eine pulsierende Kasse – einfach, erweiterbar, deterministisch, in Browser und EXE gleich (K-082)?
- **Entscheidung:**
  - **Sprache:** `zutat.animiere(art, dauer?)` (auch benannt `art:`, `dauer:`, K-094) an jeder Zutat → die Zutat (verkettbar);
    `theke.schwebe(text, bei?, farbe?, dauer?)` (positional in dieser Reihenfolge oder benannt) → die Theke; `bei: karton`/fehlend = Fenstermitte.
  - **Vokabular:** genau `puls`, `huepfen`, `wackeln`, `funkeln`, `einblenden`, `aufpoppen` (ASCII wie `waehle`/`hoehe`; Vergleich der
    Textform, K-066). `ausblenden` gibt es **nicht** (eine einmalige Animation endet im Normalzustand; Verschwinden = `sichtbar(nein)` mit
    `uebergang`, K-091; kurzlebige Meldungen = `schwebe`). Erweiterung wie bei Zutaten: Laufzeit-Liste + Renderer-Registry.
  - **Fehler (Ananas, unabhängig vom Fensterzustand):** `LaufzeitAnanas: Animation 'tanzen' gibt es nicht. Erlaubt: puls, huepfen, wackeln, funkeln, einblenden, aufpoppen.` ·
    `TypAnanas: animiere(dauer: …) braucht eine Dauer, nicht 300.` (bzw. `schwebe(dauer: …)`) · Dauer auf ganze ms (K-047), dann
    50 ms … 5 s, sonst `LaufzeitAnanas: Eine Animation dauert 50ms bis 5s, nicht 10s.` · `TypAnanas: schwebe(bei: …) braucht eine Zutat, nicht 5.` ·
    `farbe` wie Stil `farbe` mit dem Text aus K-068.
  - **Nicht gezeigt (keine Ananas – rein visuell):** Theke nicht offen → `W0102: Animation entfällt – die Theke ist nicht offen.`;
    Zutat (bzw. `bei`) nicht im gezeigten Baum → `W0102: Animation entfällt – 'z3' liegt nicht auf der Theke.`; je Aufrufstelle (§10),
    kein Eintrag. „Gezeigt“ wie K-057 (auch `sichtbar(nein)`, nicht gewählte Reiter-Seite, `Takt`).
  - **Protokoll:** neues Feld `animationen` der `aendere`-Nachricht (kein neues `op`, `v` bleibt 1):
    `{"v":1,"op":"aendere","aenderungen":[…],"animationen":[{"id":"z2","art":"huepfen"},{"id":"z1","art":"puls","dauer":300},{"art":"schwebe","text":"+12","id":"z2","farbe":"basilikum"}]}`.
    Optionale Felder (`dauer`, `id`, `farbe`) genau dann, wenn angegeben und nicht `karton`. `animationen` nur wenn nicht leer;
    `aendere` wird auch für reine Animationen gesendet (`aenderungen: []`).
  - **Bündelung (zu K-057):** Aufrufreihenfolge, **keine** Zusammenfassung, höchstens 32 Einträge je Nachricht (die ersten 32 bleiben,
    weitere entfallen still); gleiche Synchronisationspunkte wie Änderungen; Renderer wendet erst `aenderungen`, dann `animationen` an.
    `zeige` verwirft gepufferte Animationen (K-058); am Programmende Flush vor `schliesse` (K-061); nach `geschlossen` entsteht nichts (W0102).
  - **Determinismus:** keine Ereignisse zurück, keine Wartezeit, kein Einfluss auf Zustand/Rückrufe/Uhr/Budgets; Schritte = normale
    Aufrufknoten (K-069: `k.animiere("puls");` = `k.hinweis("puls");`). Test über `ui`-Nachrichten (`.ui-erwartet`, `uiErwartet`).
- **Begründung:** Feld in `aendere` statt eigenem `op`: eine Nachricht = ein Bild – in der nativen WebView ist jedes `evaluate_script`
  eine eigene Aufgabe, zwischen zwei Nachrichten könnte gezeichnet werden (eine neue Zeile würde vor ihrem `einblenden` kurz aufblitzen);
  alte Renderer ignorieren das unbekannte Feld still. Animationen sind Ereignisse, kein Zustand – daher eine Liste neben `aenderungen`
  statt Felder je Zutat („letzter Wert gewinnt“ würde zwei Pulse verschlucken, ein neuer `baum` würde sie wiederholen).
  W0102 statt Ananas: eine Animation darf den Programmablauf nicht ändern (z. B. Speichern nach dem Schließen des Fensters).
- **Betroffen:** Interpreter (U-56), Compiler/Laufzeit (U-57), Renderer (U-58), Doku/Beispiel (U-59). **Status:** Interpreter
  umgesetzt (U-56, aed3450; Fälle in a13); Renderer umgesetzt (U-58, c2b1bd3, bbf5092; Nachträge K-092/K-093 siehe dort);
  offen: Wasm-Laufzeit (U-57; pizzaiolo meldet bis dahin `nichtUnterstuetzt`, abaf357), Doku/Beispiel (U-59). Ergänzungen: K-093, K-094.

### K-091 Theke v3: `uebergang` – weiche Zustandswechsel
- **Entscheidung:** `zutat.uebergang(diavolo)` / `uebergang()` an jeder Zutat (Setter → Zutat, Getter → diavolo; Nicht-diavolo →
  `TypAnanas: Erwartet diavolo (ja/nein), bekam 1.`, K-066), Standard `nein`; Feld `uebergang: true` im `baum` nur bei `ja`, in `aendere`
  der neue Wert (wie `aktiv`). Wirkung im Renderer: `sichtbar`-Wechsel blendet ein/aus (Ausblenden: sofort nicht bedienbar, Element
  erst nach dem Ausblenden versteckt); Behälter (`stapel`, `reihe`, `abschnitt`, `reiter`) blenden per `kinder`-Änderung **neu hinzugekommene**
  Kinder ein (nicht beim ersten `baum`; entfernte verschwinden sofort; bei `reiter` nur eine neue Seite, die zugleich gewählt ist – eine
  nicht gewählte Seite ist nicht gezeigt und blendet erst gar nicht). `Fortschritt` gleitet **immer** (bestehendes Renderer-Verhalten,
  jetzt verbindlich). Kein Hochzählen/Überblenden von Texten (der Zustand ist formatierter Text).
- **Begründung:** Methode wie `sichtbar`/`aktiv` statt Stil-Schlüssel: kein neuer Werttyp in `stil`, und der Fehlertext von K-068
  (Whitelist, in a13 und `tests/faelle` geprüft) bleibt unverändert.
- **Betroffen:** U-56, U-57, U-58. **Status:** Interpreter umgesetzt (U-56, aed3450; a13); Renderer umgesetzt (U-58, c2b1bd3; `reiter`
  als Behälter nachgetragen, Test in `tests/theke/run.js`); offen: U-57 (Wasm).

### K-092 Theke v3: Darstellung, Barrierefreiheit, Registry (Renderer)
- **Entscheidung:** Standarddauern `puls` 400 ms (Skalierung 1 → 1,12 → 1), `huepfen` 350 ms (6 px hoch und zurück), `wackeln` 400 ms
  (±6/±4 px seitlich), `funkeln` 800 ms (Leuchten in Thema-Gold + einige Funken an festen Positionen), `einblenden` 300 ms (Deckkraft
  0 → 1, 4 px von unten), `aufpoppen` 450 ms (Skalierung 0,6 → 1,08 → 1 mit Einblenden), `schwebe` 1000 ms (Text fett, startet oben
  mittig über `bei` bzw. in der Fenstermitte, steigt 40 px und blendet aus), `uebergang` 200 ms. **Gleichzeitige Schwebetexte am selben
  Anker** (dieselbe `bei`-Zutat bzw. die Fenstermitte) stapeln sich: jeder Text bekommt den kleinsten freien Platz 0, 1, 2, … unter den
  dort noch laufenden Texten (der Platz wird mit dem Ende wieder frei – kein Hochzählen); Platz n startet n × 20 px (eine Zeile) höher
  und seitlich reihum 0, −12, +12, −6, +6 px versetzt – kein Zufall, mit gesteuerter Uhr reproduzierbar. **Sichtbar halten** (Lage, nie
  Layout): reicht der Platz nach oben für Text + Steigen nicht (Zähler ganz oben), startet der Text tiefer; am Rand rückt er nach innen;
  ein Stapel-Platz, für den der Platz nach oben (Text + Steigen) nicht reicht, stapelt stattdessen nach unten über die Zutat (lesbar
  dank Textschatten – besser als abgeschnitten). Nur `transform`/`opacity`/Leuchten, eigene Ebene für Schwebetexte – das Layout
  ändert sich nie. Gleiche Zutat: neue Animation ersetzt die laufende (Neustart bei gleicher Art); Schwebetexte addieren sich (höchstens
  20 gleichzeitig, der älteste weicht). Unbekannte `id`, versteckte Zutat (auch `bei` eines `schwebe`), `takt` → still ignoriert – **kein**
  Ersatz in der Fenstermitte: ein Text ohne seinen Ursprung verwirrt, und den echten Fehlfall (nicht auf der Theke) meldet schon der
  Interpreter als W0102; unbekannte `art` → einmalige Konsolenwarnung.
  Farben über die Thema-Variablen (hell/dunkel). **`prefers-reduced-motion: reduce`:** keine Bewegung, keine Übergänge – `puls`,
  `huepfen`, `wackeln`, `aufpoppen`, `einblenden`, `uebergang` entfallen; `funkeln` = ruhiges Leuchten; `schwebe` = Text ruhig für die
  Dauer, dann weg (Information bleibt); `Fortschritt` springt. Registry: `PizzaTheke.registriereAnimation(art, { dauer, spiele(el, eintrag, ctx) })`,
  die eingebauten Arten über dieselbe API. Keine Inline-Styles (strikte CSP der nativen Hülle): `@keyframes`-Klassen oder `Element.animate()`.
- **Begründung:** Eine Engine + ein CSS in Playground und WebView (WebView2/WebKitGTK melden die OS-Einstellung „Animationen“ als
  `prefers-reduced-motion`) → gleiches Bild (K-082); feste Versätze statt Zufall → reproduzierbare Screenshots.
- **Betroffen:** Renderer (U-58). **Status:** umgesetzt (c2b1bd3, bbf5092; Stapel/Sichtbar-halten/kein Fenstermitte-Ersatz vom Klärungs-Agenten
  nachgezogen – `tests/theke/run.js`, Screenshots `tests/theke/visuell.mjs` hell/dunkel/reduziert).

### K-093 Theke v3: `animiere` ohne Art, `schwebe` ohne Text (Lücke aus der Interpreter-Umsetzung U-56)
- **Frage:** `k.animiere()` meldet im Interpreter `Animation 'karton' gibt es nicht. …` (die Textform des fehlenden Arguments wird
  gegen die Liste geprüft); `t.schwebe()` ist erlaubt und lässt „karton“ schweben. K-090 regelte beides nicht.
- **Entscheidung:**
  - **`animiere()` / `animiere(karton)` / `animiere(5)`:** Die Art ist ein **Vokabular-Schlüssel**, kein Typ-Pflichtargument. Ein
    fehlendes Argument gilt wie überall bei eingebauten Methoden als `karton`, seine Textform (K-066) wird gegen die Liste geprüft →
    `LaufzeitAnanas: Animation 'karton' gibt es nicht. Erlaubt: puls, huepfen, wackeln, funkeln, einblenden, aufpoppen.` (bzw. `'5'`).
    Das ist genau das `stil()`-Muster (`LaufzeitAnanas: Stil 'karton' gibt es nicht. Erlaubt: …`, K-068); **keine** eigene Ananas
    „animiere() braucht eine Art“. Der Zusatz `nicht karton` bleibt den **Typ**-Pflichtargumenten vorbehalten (`zeige() braucht eine
    Zutat, nicht karton.`, `Ein Takt braucht eine Dauer, nicht karton.`, `animiere(dauer: …) braucht eine Dauer, nicht …`).
  - **`schwebe()` / `schwebe(karton)`:** `text` ist Inhalt, kein Attribut – fehlend oder `karton` ergibt die Textform `karton`
    (K-066: `neu Knopf(5)` → `"5"`, `karton` → `"karton"`), also einen Schwebetext „karton“: Eintrag `{"art":"schwebe","text":"karton"}`,
    keine Ananas, keine Warnung. Ein leerer Text (`schwebe("")`) bleibt erlaubt (Eintrag mit `"text":""`); der Renderer zeigt dafür
    nichts – **kein Element**, zählt nicht zum Limit 20 und belegt keinen Stapel-Platz; dasselbe gilt für Text nur aus Leerraum.
- **Begründung:** Leitlinie (a): der Interpreter verhält sich so, der eigene Regressionsfall `tests/faelle/theke-animationen-fehler`
  kodiert den Text bereits; (b) ein Fehlertext je Vokabular-Methode (`stil`, `animiere`) statt zweier; ein schwebendes „karton“ ist
  harmlos, deterministisch und pizza-typisch (der leere Karton fliegt).
- **Betroffen:** SPEC §16.6 (Arten, `schwebe`); Wasm-Laufzeit (U-57) übernimmt dieselben Texte/Einträge; Renderer (leerer Text).
  **Status:** fest (a13; Renderer umgesetzt, `tests/theke/run.js`).

### K-094 Theke v3: benannte Parameter bei `animiere` und `schwebe`
- **Frage:** K-090 nannte für `animiere` nur `dauer:` als benannten Parameter; der Interpreter nimmt auch `art:` benannt an
  (`k.animiere(dauer: 300ms, art: "wackeln")`), bei `schwebe` alle vier (`text:`, `bei:`, `farbe:`, `dauer:`).
- **Entscheidung:** **Alle** Parameter beider Methoden sind positional (in der Reihenfolge der Signatur) **oder** benannt mit den
  Namen aus der Signatur: `animiere(art, dauer)` → `art:`, `dauer:`; `schwebe(text, bei, farbe, dauer)` → `text:`, `bei:`, `farbe:`,
  `dauer:`. Es gilt die allgemeine Bindungsregel (wie bei Pizza-Methoden, §14.9; die Vorrangregel steht ausdrücklich in §16.6): Positionsargumente belegen die Parameter von vorn,
  benannte füllen die restlichen; ist ein Parameter positional belegt **und** benannt angegeben, gilt der **positionale** Wert
  (`k.animiere("puls", art: "huepfen")` → `puls`); unbekannte benannte Argumente werden ignoriert (K-028). Fehlertexte nennen den
  Parameter stets in der benannten Form (`animiere(dauer: …) braucht …`, `schwebe(bei: …) braucht …`), egal wie er übergeben wurde.
- **Begründung:** Konsistenz mit `Theke(breite:, hoehe:)`, `Eingabe(platzhalter:)`, `frageZahl(text, ersatz:)`: eingebaute Methoden mit
  mehreren Parametern kennen alle Namen ihrer Signatur; eine Sonderliste „nur `dauer:`“ wäre im Interpreter zusätzlicher Code
  und für Lernende überraschend.
- **Betroffen:** SPEC §16.6, THEKE.md §8; Wasm-Laufzeit (U-57). **Status:** fest (a13).

### K-095 `Speisekarte.hole(k, ersatz)` – Ersatzwert wie bei der Vorratskammer (Befund aus dem Pizza-Imperium)
- **Frage:** `karte.hole(k, 0)` lieferte bei fehlendem Schlüssel `karton`, nicht `0`. SPEC §11 kannte nur `hole(k)`; eingebaute
  Methoden ignorieren überzählige Argumente stillschweigend, alle drei Motoren verhielten sich gleich – also kein Vertragsbruch,
  aber eine Lücke: `Vorratskammer.hole(k[, ersatz])` (K-079), `liesZahl([ersatz])`/`frageZahl(text[, ersatz])` (K-008) und die
  K-028-Liste benannter Argumente kennen `ersatz` längst, die Doku lehrt `v.hole("besuche", 0) + 1` als Idiom. Das
  Pizza-Imperium wich auf `hat()` aus.
- **Entscheidung:** `Speisekarte.hole(k[, ersatz])` mit genau der Semantik von K-079: `ersatz` positional oder benannt `ersatz:`;
  er gilt **nur**, wenn `hat(k)` `nein` ist – ein gespeicherter `karton` (`lege(k, karton)` ist erlaubt) bleibt `karton`; `ersatz` kommt
  **unverändert** zurück (keine Kopie – anders als die Vorratskammer, die alle Werte tief kopiert, weil die Speisekarte
  Referenzen hält); `hole(k)` und `hole(k, karton)` bleiben wie bisher `karton`. Positional vor benannt (`hole(k, 5, ersatz: 7)` → `5`),
  unbekannte benannte Argumente werden ignoriert (K-028).
- **Begründung:** Leitlinie (b)/(d): dieselbe Signatur für die beiden Schlüssel-Wert-Typen der Sprache; das Zähler-Idiom
  `k.lege(s, k.hole(s, 0) + 1)` ist in Spielen und Simulationen allgegenwärtig. Die Umsetzung ist in Interpreter und Wasm-Laufzeit
  je eine Zeile; der native Host führt die Laufzeit im `.pkarton` aus und braucht keine Änderung. Keine bestehende Ausgabe ändert
  sich (kein Beispiel, kein Testfall, kein Doku-Block ruft `hole` mit zwei Argumenten auf).
- **Betroffen:** SPEC §11, §14.11 (Speisekarte), §15.2; `site/js/pizza.js` (`KARTE_M.hole`), `laufzeit/src/std_m.rs`
  (`karte_methode`, neu gebaute `laufzeit.wasm`/`laufzeit-daten.js`); Doku-Tabelle (U-60 ✅). **Status:** fest (a10, 2 Fälle;
  `tests/faelle/k095-speisekarte-hole-ersatz`; Differenztests Interpreter = Wasm = Host).

### K-096 Theke-Programm ohne Fenster: nativ Abbruch statt W0100 (Nutzerentscheidung)
- **Frage:** K-083/1 verlangt für fehlendes WebKitGTK/WebView2 eine klare Fehlermeldung statt stillem W0100-Betrieb; der Linux-Starter
  (0d42e56) setzt das für fehlendes WebKitGTK um. Offen waren: Linux mit WebKitGTK, aber ohne Anzeige (SSH), und Windows ohne
  WebView2-Runtime bzw. eine WebView, die sich nicht erzeugen lässt – dort lief das Programm bisher mit W0100 fensterlos weiter.
- **Entscheidung (Nutzer):** Ein Programm mit Theke (Importgruppe `theke`, `pizza.ui_*`) als EXE oder `pizza-host`-Aufruf, das kein
  Fenster bekommen kann, **bricht ab**: verständliche Meldung auf stderr, **Exit 2**, vor dem ersten Wasm-Befehl (Vorprüfung) bzw.
  sofort, falls das Fenster erst beim Öffnen scheitert. Meldungen:
  - keine Anzeige (Linux ohne `DISPLAY`/`WAYLAND_DISPLAY`): `Dieses Programm braucht einen Bildschirm für sein Theke-Fenster. Es wurde
    keiner gefunden (weder DISPLAY noch WAYLAND_DISPLAY gesetzt, z. B. in einer SSH-Sitzung) – bitte in einer grafischen Sitzung starten.`
  - Windows ohne WebView2-Runtime (Vorprüfung `webview_version`) oder WebView nicht erzeugbar: `Dieses Programm braucht die Microsoft
    Edge WebView2 Runtime für sein Theke-Fenster. Bitte „Microsoft Edge WebView2 Runtime“ installieren (kostenlos von Microsoft:
    https://developer.microsoft.com/microsoft-edge/webview2/).`
  - Linux, WebKitGTK fehlt: unverändert die Starter-Meldung (K-083); WebKitGTK startet nicht: `Das Theke-Fenster dieses Programms
    konnte nicht geöffnet werden (die WebView WebKitGTK 4.1 ließ sich nicht starten).`
  Technische Details nur mit `--debug` (`detail: …`). Unter Windows-Subsystem-EXEs ohne Terminal: `AttachConsole` beim Eltern-Terminal,
  sonst zusätzlich ein Meldungsfenster (wie bisher `konsole::wichtige_meldung`).
- **Ausnahmen (unverändert, W0100):** JSON-Modus (`--ereignisse-json`/`PIZZA_EREIGNISSE_JSON`, außer `PIZZA_THEKE=1`), `--ui-ereignisse`,
  `PIZZA_THEKE=0` (Tests/CI), Entwickler-Build ohne Feature `theke`/`starter`. Programme ohne Theke laufen immer, auch ohne Anzeige.
  Interpreter-CLI `bin/pizza.js` und Library (`optionen` ohne `onUiWarte`/`uiEreignisse`) behalten W0100 (K-063/K-070) – sie haben nie
  ein Fenster. Im Browser gibt es immer ein Fenster (K-082: nur nativ betroffen).
- **Betroffen:** THEKE.md §4, SPEC §16 (Ohne Renderer), HOST-ABI §1 (Gruppen), `host/` (`src/anzeige.rs`, `theke.rs`, `main.rs`,
  `starter.rs`, README, Tests), Doku-Referenz. **Status:** fest, umgesetzt (U-61, U-62 ✅).

### K-097 Küchenbrigade – Produktentscheidungen F1–F10 (Nutzerentscheidung, alle wie empfohlen)
- **Frage:** Wie bekommt pizza echte Parallelität, ohne Determinismus und „Browser = nativ“ (K-082) aufzugeben? (THREADS.md §7)
- **Entscheidung:** F1 (a) neue, ausdrückliche Blech-Methode; alles Bestehende (`belege`, `zusammenklappen`, `teig`, `bestelle`)
  bleibt sequentiell und unverändert · F2 (a) Name `brigade(fn)`, Fehlerklasse `KüchenAnanas` · F3 (a) Stücke dürfen ausgeben –
  gepuffert, in Stückreihenfolge · F4 (a) kein gemeinsamer veränderlicher Zustand, keine Sperren; nur Rückgabewerte (und Ausgaben)
  verlassen die Küche · F5 (a) Uhr = kritischer Pfad (Anschnitt + längstes Stück), `schritte` = Summe · F6 (a) Anzahl der Köche
  nur als Host-Einstellung (`auto` = logische Kerne, höchstens 16; Playground-Popover, `--koeche=N`), nie beobachtbar ·
  F7 (a) Stücke sehen die Hauptküche lesend (Schnappschuss), Schreiben → `KüchenAnanas` · F8 (a) der Interpreter bleibt die
  sequentielle Referenz; echte Köche im Wasm-Motor (Browser, Node, nativ), Interpreter-Köche (P8) nur bei Bedarf ·
  F9 (a) Hintergrund-Köche später als eigenes Konstrukt (`koch(fn)`/`abholen()`), `teig`/`bestelle` bleiben · F10 (a) Objekte
  eigener Klassen verlassen die Küche als tiefe Kopie mit gleicher Nummer.
- **Begründung:** Kein bestehendes Programm ändert sich (z. B. `raetsel/pizzaiolos.pizza` schreibt aus `belege` in ein statisches
  Feld); jede Planungsabhängigkeit (Sperren, ungeordnete Ausgaben, Wanduhr) widerspräche dem Grundsatz „sequentielle Referenz
  definiert die Semantik“.
- **Festgehalten:** SPEC §17 (neu), §7.4, §8, §13, §14.1, §15.3; ARCHITEKTUR §1/§2; IR.md §1; HOST-ABI §2/§3/§6/§7 (Entwurf).
- **Status:** fest (Vertrag); Umsetzung U-63 … U-70.

### K-098 Küchenbrigade: Schnappschuss, `KüchenAnanas`, Kartonfähigkeit – Texte und Präzisierungen
- **Entscheidung:** Regeln S1–S5 und Kartonfähigkeit wörtlich aus THREADS.md §2.3/§2.4 übernommen (SPEC §17.3/§17.5, alle
  Meldungstexte exakt). Präzisierungen des Klärungs-Agenten (aus dem Grundsatz „sequentielle Referenz“ abgeleitet):
  1. Die Wache prüft **vor jeder Wirkung** der Operation: kein Teilzustand, keine Warnung (T0007 bei `backen`, W0013 bei
     `aufklappen`), kein zusätzlicher Schritt; sie greift auch auf indirekten Wegen (Methoden, unqualifizierte Felder, Lambdas).
  2. „Teig noch nicht gebacken“ = Wert noch nicht berechnet (weder durch `gehenlassen` noch durch `backen`); sonst ist `backen()` ein
     Lesezugriff. Ziehen aus einem vorhandenen `Zufall`-Objekt schließt `saat(n)` ein; `saat()` liest.
  3. **Werfen** einer vorhandenen Ananas ist erlaubt (verändert nichts); sie verlässt die Küche als Kopie.
  4. S4 gilt auch für Getter (`s.text()` einer vorhandenen Zutat); ein Leseversuch der Bestellannahme verbraucht keine Eingabe
     und erzeugt kein `eingabe`-Ereignis.
  5. `<Art>` bei nicht kartonfähigen Werten = erster nicht kartonfähiger Teilwert in Tiefensuche (Elemente in Reihenfolge,
     Speisekarten Schlüssel vor Wert, Felder in Deklarationsreihenfolge, Basisklassen zuerst); Methodenreferenzen wie `Bote.sage`
     sind `Eine Funktion`, Theke **und** Zutaten `Eine Theke-Zutat`.
  6. `KüchenAnanas` ist eine eingebaute Ananas wie die übrigen (§8): `neu KüchenAnanas("…")` ist erlaubt; eine **eigene** Klasse
     gleichen Namens überschattet sie wie bei allen eingebauten Ananas (bestehende Programme bleiben gültig, vgl. 37c88f2) –
     auch für die von den Wachen geworfene Ananas (wie heute z. B. eine eigene `StreitAnanas` die interne `b / 2`-Ananas fängt).
  7. Verschachtelte Brigade: Variablen und Objekte des äußeren Stücks sind für die innere Brigade Hauptküchen-Eigentum.
- **Begründung:** Gleiche Stelle, gleicher Schritt, gleicher Text in jedem Motor; keine Teilwirkungen, die eine parallele
  Ausführung anders sähe.
- **Betroffen:** Interpreter (U-63 ✅), Compiler/Laufzeit (U-66), Doku (U-65). Prüfstand: `a14-kueche.js`.
- **Status:** fest (Vertrag); Interpreter entspricht (72cb857 ff., Lücken in K-101).

### K-099 Küchenbrigade: Determinismus D1–D15, Uhr und Schritte
- **Entscheidung:** D1–D15 wörtlich aus THREADS.md §3 (SPEC §17.6). §14.1 wird ergänzt: Uhr/`zeitMs` = Schritte + vorgespulte
  Zeit **+ Brigade-Ersparnis (≤ 0)**; die Summenprüfung D7 (P0002 am `brigade`-Aufruf mit tatsächlicher Schrittsumme) ist die
  einzige Ausnahme von „Abbruch beim Schritt Limit + 1“. Präzisierungen: `Zufall.saat()` im Stück liefert die Küchensaat `sᵢ`;
  ein leeres Blech zieht keine Saaten; nach D5 gilt eine in einem Stück ausgegebene Warnung auch für die Hauptküche als ausgegeben;
  der Kühlschrank-Cache eines Hauptküchen-Objekts ist kein Feld (D12 statt S3).
- **Referenzwerte** (Prüfstand a14, aus der sequentiellen Referenz abgeleitet): `[1, 2, 3, 4].brigade(x -> x * x)` → schritte 20,
  zeitMs 11; + `Bote.sage((Uhr.jetzt()))` → `16ms`; vorspulen-Beispiel → `4s 21ms` (schritte 45, zeitMs 4021); D7 Limit 30 mit
  `x * x * x * x` → P0002 Zeile 1, schritte 36, zeitMs 15; D9 Saat 42 → `[248, 359, 896]`, danach `670`, Saaten
  `2581720956, 1925393290, 3661312704`; D8 Ofen 27ms reicht für vier Stücke à `{ Uhr.vorspulen(10ms); serviere (x); }`, 26ms nicht.
- **Begründung:** Jedes Stück ist eine reine Funktion von (Schnappschuss, Element, Stücknummer, Anschnitt-Zählern); das
  Zusammenführen ist eine feste Faltung → unabhängig von Köche-Anzahl und Planung.
- **Betroffen:** Interpreter (U-63 ✅), Compiler/Laufzeit (U-66), Harnische (U-70). **Status:** fest (Vertrag); Interpreter
  entspricht (72cb857 ff.; Stück-P0002 präzisiert in K-101/2).

### K-100 Küchenbrigade: Köche-Einstellung, Optionen, HOST-ABI-Gruppe `kueche`, Klassenindex
- **Entscheidung:** (1) Köche nur im Host: Interpreter-/JS-Option `koeche` (Interpreter: akzeptiert und ignoriert),
  Testoption `kuechenChaos: saat` (Stücke in pseudozufälliger Reihenfolge, Ergebnis muss gleich sein), optionales `ende`-Feld
  `koeche` (nicht in `.erwartet`, von Differenztests ignoriert); Playground-Popover „Köche: auto | 1 | 2 | 4 | 8“
  (localStorage) neben „feste Saat“; Statusleiste und `--info` zeigen denselben Text `Köche: N` (K-082) – **Nutzerentscheidung: nur bei Programmen mit
  `brigade` (Gruppe `kueche`)**, das Popover bleibt immer sichtbar; CLI/EXE `--koeche=N`
  (`auto` = Standard, `1` = aus); `bin/pizza.js` akzeptiert `--koeche=N` ebenfalls (Interpreter: immer `Köche: 1`).
  (2) HOST-ABI: neue optionale Importgruppe `kueche` (`kueche_auftrag`, `kueche_bericht`) und Export `kueche_stueck` –
  **Entwurf**, abwärtskompatibel, `abi_version` bleibt 1; endgültig mit Paket P2. (3) IR: `KüchenAnanas` wird mit P2
  Laufzeitklasse 17, eigene Klassen beginnen bei 18 (seit K-105: Klasse 15, eigene ab 16; intern; jedes `.pkarton` bringt seine Laufzeit mit). Bis dahin meldet das
  Frontend `brigade`/`KüchenAnanas` als `nichtUnterstuetzt` (P1b, 37c88f2) → Playground „Auto“ nutzt den Interpreter.
- **Begründung:** Die Anzahl der Köche ist eine Leistungsentscheidung des Hosts; die Sprache sieht sie nie.
- **Festgehalten:** ARCHITEKTUR §1/§2/§6, IR.md §1, HOST-ABI §2/§3/§6/§7. **Status:** fest (Vertrag); Umsetzung U-64 … U-70.

### K-101 Küchenbrigade: Vertragslücken aus der Interpreter-Umsetzung (P1, 72cb857/f29baa7/8f922fd)
- **Frage:** Der Interpreter-Agent meldete vier Stellen, an denen SPEC §17 schwieg oder sich widersprach. Entscheidung jeweils
  **wie umgesetzt** (die Umsetzung folgt an allen vier Stellen der sequentiellen Referenz, K-097/F8):
  1. **Kartonfähigkeit von `Rohling<T>` (roh-Info) und Pizza-Sicht** (`unten` als Wert in einer Belag-Methode; Pizza-Sicht seit K-105 gegenstandslos) – beide fehlten in
     der Tabelle (THREADS §2.4 = SPEC §17.5). Entscheidung: **kartonfähig**, da beide auch aus `belege` als Werte zurückkommen
     (`roh (info) { serviere (info); }`, `serviere (unten)`) und keine Küchenmaschinerie tragen. Kopie: `Roh(…)` mit kopiertem
     Teilergebnis und gleicher `verbrauchteZeit()`; Sicht mit gleicher Schichtenzahl auf eine Pizza-Kopie. Die Tiefensuche
     (K-098/5) reicht in das Teilergebnis bzw. die Pizza hinein (`Roh(Teig)` → `Ein Teig`). Die `<Art>`-Liste bleibt
     abschließend – kein neuer Text.
  2. **Stück-P0002 (D7):** `schritte` = `S₀ + s₁ + … + s_{k−1} + (R + 1)` – die Arbeit der berücksichtigten Stücke nach D3/D6
     (Limit + 1 nur bei k = 1); die **Küchenuhr** des abbrechenden Stücks steht bei Limit + 1 (`zeitMs` = Limit + 1 ohne
     Vorspulen). D7 sagte „Limit + 1 wie gewohnt“, §14.1 nannte die Summenprüfung die „einzige Ausnahme“ – beides stimmte nur
     für k = 1 und widersprach D3 („Stücke > k: keine Schritte“ – also zählen Stücke ≤ k). Jetzt: beide Brigade-Fälle sind die
     Ausnahme; `schritte` ist immer Arbeit, die Uhr Zeit (D6). Referenz: Limit 100, `[1, 2].brigade(x -> { falls (x == 2)
     { solange (ja) { } } serviere (x); });` → schritte 107, zeitMs 101 (S₀ = 6, s₁ = 6, R = 94). Position des Stück-P0002 wie
     bei `belege` (dasselbe Programm mit `belege` meldet dieselbe Zeile – die der Anweisung mit dem Aufruf, nicht die der
     Schleife in der Küche; D3 entsprechend präzisiert, Prüfstand prüft `zeile: 1`).
  3. **`neu Zutat()` in der Küche** → `RohlingAnanas: Ein Rohling ist nicht essbar.` (nicht der S4-Text). S4 betrifft nur
     Operationen, die in der Hauptküche gelingen würden; eine abstrakte Klasse ist nirgends instanziierbar, der Fehler ist
     ortsunabhängig (sequentiell identisch).
  4. **Reihenfolge der Wache** (SPEC §17.3, Absatz „Reihenfolge der Wache“): (a) Operanden/Argumente auswerten (Schritte und
     Wirkungen zählen), (b) Ziel auflösen (unbekannte Variable/Feld → gewohnte `LaufzeitAnanas`), (c) Küchenwache (0 Schritte),
     (d) operationseigene Prüfungen (Index, Schlüssel, Typ, `gebacken`, Einlagerungstyp, Budget). Folge: `setze(99, …)`
     auf einem Hauptküchen-Blech → `KüchenAnanas` statt `KeinStückAnanas`; `z = "text"` → `KüchenAnanas` statt `TypAnanas`;
     `g = 2` (gebacken) → `KüchenAnanas` statt `GebackenAnanas`; `o.q = 1` (kein Feld) → `LaufzeitAnanas`. Für Zuweisungen heißt
     das „nach der rechten Seite“, für Blech-/Speisekarten-/Kammer-Methoden „vor der Indexprüfung“ – ein Prinzip, zwei Sichten.
     P2 (Wasm, U-66) baut genau diese Folge nach (`frozen_top`-Wache als erste Prüfung in jeder `rt_*`-Schreiboperation).
- **Begründung:** Gleiche Stelle, gleicher Schritt, gleicher Text in jedem Motor; die Umsetzung war an allen vier Stellen die
  natürliche Lesart der sequentiellen Referenz – ein Auftrag an den Interpreter ist nicht nötig.
- **Festgehalten:** SPEC §14.1 (P0002), §17.3 (Reihenfolge der Wache, S4-Hinweis), §17.5 (zwei Tabellenzeilen, Tiefensuche),
  §17.6 D7. Prüfstand: `a14-kueche.js` (umbenannt aus `a14-kueche-offen.js`, Abnahme P1; sieben neue Fälle K-101/1–4, 61 gesamt).
- **Betroffen:** Compiler/Laufzeit (U-66: Kartonkopie von Rohling/Sicht, Wachen-Reihenfolge, Stück-P0002-Summe), Doku (U-65,
  Hinweis). **Status:** fest; Interpreter entspricht (72cb857, f29baa7, 8f922fd).

### K-102 Theke: Text-Parameter bei fehlendem Argument und `karton` (Befund: Konstruktor ≠ Setter)
- **Frage:** `neu Schild()` → `""`, aber `neu Schild(karton)` → `"karton"`; `setzeText()`/`setzeText(karton)` → `"karton"`;
  `hinweis(karton)` → `""`; `neu Theke(karton)`, `neu Abschnitt(karton)`, `neu Eingabe(karton)`, `neu Fortschritt(0, karton)` → `""`.
  K-066 („Textform jedes Werts“) und K-093 (`schwebe(karton)` → „karton“) sagen nichts über optionale Konstruktor-Parameter;
  Interpreter und Wasm waren bitgleich, aber uneinheitlich.
- **Entscheidung:** Die Regel folgt der Einteilung des Protokolls (K-067):
  - **Zustandsfelder** (immer im Knoten: `text` von Schild/Knopf/Haken, `wert` der Eingabe, `titel` von Theke und Abschnitt,
    Spalten/Zellen der Tabelle, Reiter-Titel, Schwebetext): **Textform jedes Werts**, auch `karton` → `"karton"` (K-066, K-093).
    Fehlt das Argument im **Konstruktor**, gilt der Standard der Signatur (`""`, Listen `[]`); fehlt es in einer **Methode**
    (`setzeText()`, `setzeTitel()`, `setzeWert()`, `schwebe()`), gilt es wie überall als `karton` → `"karton"`.
  - **Optionale Felder** (nur bei Abweichung im Knoten: `platzhalter`, `hinweis`, `text` des Fortschritts – wie `stil`, K-075, und
    Rückrufe, K-056): `karton` heißt **weglassen** → `""` (bzw. entfernt), fehlend ebenso – im Konstruktor **und** im Setter:
    `Fortschritt.setzeText(karton)`/`setzeText()` → `""`, `hinweis(karton)` → `""`.
  - **Typisierte Parameter** (`breite:`, `hoehe:`, `an:`, `wert` des Fortschritts, `intervall`, `dauer`, `bei`, `farbe`, Bleche):
    fehlend oder `karton` → Standard; unverändert.
  Merksatz: „Was immer angezeigt wird, nimmt jeden Wert als Text – auch karton. Was man weglassen kann, lässt karton weg.“
- **Änderungen:** `neu Theke(karton)` → Titel `"karton"` (Textform `Theke(karton)`), `neu Eingabe(karton)` → `wert` `"karton"`,
  `neu Abschnitt(karton)` → `titel` `"karton"`, `Fortschritt.setzeText(karton)`/`setzeText()` → `""`. Alles andere bleibt:
  `Schild/Knopf/Haken(karton)` → `"karton"`, `platzhalter: karton` → `""`, `Reiter(karton)` → `[]`, Zellen `[1, karton]` →
  `["1", "karton"]`, `schwebe()` → „karton“ (K-093), `hinweis(karton)` → `""`.
- **Begründung:** (a) K-066, K-067, K-075 und K-093 bleiben unangetastet; (b) nur vier Stellen je Laufzeit ändern sich;
  (c) es ist dieselbe Unterscheidung, die das Protokoll ohnehin trifft, und für Lernende in einem Satz erklärbar.
- **Betroffen:** SPEC §16.2 (Werte), §16.6 (`schwebe`); THEKE.md §1; Interpreter (`uiNeu`, Fortschritt-`setzeText`), Wasm-Laufzeit
  (`laufzeit/src/theke.rs`); Regressionsfall `tests/faelle/theke-texte-karton`, Prüfstand a13 (K-102); Doku-Referenz (Theke-Abschnitt,
  Agent site/js/doku). **Status:** fest, umgesetzt (Interpreter + Wasm bitgleich, `test:differenz` grün).

### K-103 Zahlformat für beliebig große Zahlen (Befund aus dem Pizza-Imperium: Kasse „2,0844997640411506e+21 €“)
- **Frage:** `kompakt`, `euro()` und `tausender` fielen ab 10²¹ auf die JS-Exponentform (`1,5e+22`, `2,0844997640411506e+21 €`,
  `2,08e+21`) zurück; ∞ ergab `Infinity,undefined €`. Idle-Spiele erreichen solche Zahlen in Minuten.
- **Entscheidung (ersetzt die 10²¹-Regel aus K-085):**
  - `x.kompakt(n)`: Stufen der deutschen langen Skala, größte mit `|x| ≥ 10^k`: `Tsd.` 10³, `Mio.` 10⁶, `Mrd.` 10⁹, `Bio.` 10¹²,
    `Brd.` 10¹⁵, `Trio.` 10¹⁸, `Trd.` 10²¹, `Quadr.` 10²⁴, `Quadrd.` 10²⁷, `Quint.` 10³⁰, `Quintd.` 10³³, `Sext.` 10³⁶, `Sextd.` 10³⁹,
    `Sept.` 10⁴², `Septd.` 10⁴⁵, `Okt.` 10⁴⁸, `Oktd.` 10⁵¹, `Non.` 10⁵⁴, `Nond.` 10⁵⁷, `Dez.` 10⁶⁰, `Dezd.` 10⁶³ (Regel wie K-085:
    `runden(x / Stufe, n)`, Komma, ohne nachgestellte Nullen; Übertrag innerhalb der Stufe bleibt wie bisher: `999999.kompakt(0)` →
    `1000 Tsd.`). Ab `|x| ≥ 10⁶⁶`: **`m × 10ᵉ`** mit hochgestelltem Exponenten (U+2070 ff., `×` U+00D7): Mantisse und Exponent aus
    der kürzesten Ziffernfolge (= `x.toExponential()`, dieselben Ziffern wie die Textform), `m = runden(Mantisse, n)` mit Komma ohne
    nachgestellte Nullen; ergibt die Rundung 10, wird daraus `1 × 10ᵉ⁺¹` (`9,999·10⁷⁰.kompakt()` → `1 × 10⁷¹`, `.kompakt(4)` →
    `9,999 × 10⁷⁰`). Beispiele: `1,5 Trd.`, `15 Trd.` (1,5·10²²), `1,5 × 10⁶⁶`, `1 × 10³⁰⁰`, `-1 × 10³⁰⁰`.
    Nie über `log10`/`pow` – nur Literal-Vergleiche, IEEE-Division und Ziffernfolge → bitgleich in allen Motoren.
  - Unendlich/NaN in allen drei Formaten: `∞`, `-∞`, `NaN` (`euro`: `∞ €`).
  - `x.tausender(n)` und `x.euro()` (ohne kompakt): unverändert bis `|x| < 10²¹`; ab `|x| ≥ 10²¹` sowie für ∞/NaN **wie
    `kompakt(2)`** (`euro` mit ` €`): `2,08 Trd. €`, `2,08 Trd.`. Volle Ziffernreihen jenseits von 21 Stellen sind weder lesbar noch
    exakt (nur 17 signifikante Stellen); die Grenze 10²¹ ist dieselbe, ab der JS selbst in die Exponentform wechselt.
  - **Textform bleibt** (§14.11, K-005): `text(x)`, `"" + x`, `Bote.sage(x)`, `serviere` zeigen weiterhin `String(x)`
    (`2.5e+21`, `Infinity`). Sie ist die rundreisefähige Rohform; lesbare Ausgabe ist Sache von `tausender`/`kompakt`/`euro`.
- **Begründung:** Stufen bis Dezilliarde decken jedes realistische Spiel ab und lesen sich wie Zeitungssprache; darüber ist
  `× 10ⁿ` kürzer und verständlicher als erfundene Kürzel. Textform zu ändern hätte hunderte Testausgaben und die Rundreise
  `alsZahl(text(x))` berührt.
- **Betroffen:** SPEC §14.11/Zahlformat, Interpreter (`kompaktText`/`tausenderText`/`euroText`), Wasm-Laufzeit (`laufzeit/src/zahl.rs`),
  Regressionsfall `tests/faelle/k103-grosse-zahlen`, Prüfstand a10 (K-085 angepasst, K-103 neu), `tests/wasm/laufzeit-zahlen.js`,
  Doku-Referenz. Idle-Beispiel: Wächter `summe < 10²¹ ? … : "unbezahlbar"` wird überflüssig; Sterne/Zähler mit `tausender()` formatieren.
  **Status:** fest, umgesetzt (Interpreter + Wasm bitgleich, `test:differenz` grün).

### K-104 Küchenbrigade im Wasm: Umsetzungsentscheidungen und Vertragslücken aus P2 (U-66)
- **Frage:** THREADS.md §4.3–§4.5 ließ beim Wasm-Motor einige Punkte offen bzw. als Entwurf. Entscheidung des Compiler-Agenten
  (Ergebnis bitgleich zum Interpreter auf allen `kueche-*`, a14 und dem Korpus; Interpreter-Referenz unverändert):
  1. **Inline-Pfad** (`kueche_auftrag` → `-1`): Stücke laufen nacheinander mit demselben Code und demselben Zustands-Reset wie
     in einem Klon (`kueche_stueck`); jeder Bericht wird hinter die Heap-Grenze gerettet, **zusammengeführt wird erst nach dem
     letzten (bzw. ersten abbrechenden) Stück** – nicht nach jedem Bericht (THREADS §4.4 Punkt 4), weil der Reset sonst das
     Warnungsgedächtnis des Zusammenführens (D5) zurückdrehen würde. Beobachtbar ist das nicht (D4: Ereignisse vor der Rückkehr).
  2. **Innere Brigaden** (in einem Stück) laufen immer im Modul; `kueche_auftrag` kommt nur aus der Hauptküche, nie
     verschachtelt (erlaubt nach SPEC §17.1 „Hosts dürfen innere Brigaden sequentiell ausführen“).
  3. Stücknummern in `kueche_stueck`/`kueche_bericht` sind **1 … n**. `kueche_stueck` erzeugt der Compiler (multi-value-Hülle um
     `rt_kueche_stueck`/`rt_kueche_laenge`; der C-ABI von Rust kennt keine Mehrfachrückgabe) und exportiert es nur mit Gruppe
     `kueche`. Die Gruppe wird syntaktisch erkannt (`….brigade(…)`/`….brigade`); eine eigene Methode `brigade` importiert sie
     ebenfalls (harmlos). Ohne Gruppe liefern die Linker-Stubs `-1` → Inline-Pfad.
  4. **Zustand der Hauptküche** (THREADS §4.4 Punkt 6, Variante (c) verallgemeinert): beim Anschnitt wird der ganze veränderliche
     statische Bereich der Laufzeit `[STATISCH_START, __heap_base)` (.data/.bss, mit den Freilisten rund 2,2 KB; der Linker setzt
     `STATISCH_START` per Datensegment, `laufzeit/baue.js` ermittelt ihn) in den Auftrag kopiert und vor jedem Stück
     zurückgeschrieben (dazu `HEAP_TOP := Grenze`, Klassenzähler, `tot`-Flags der Rahmen, W0003-Flags). Wachsende Laufzeitstrukturen
     (Lieferungen, Warnungen, Namen, Rahmen, Kühlschrank …) fallen damit automatisch auf ihren Stand beim Anschnitt zurück.
     Wo die Laufzeit sonst *lesend* in Hauptküchen-Objekte schriebe, tut sie es in einer Küche nicht: Kühlschrank copy-on-write
     (D12), kein nachträglicher Hashindex einer Speisekarte, keine Namens-ID-Merker in Texten der Hauptküche.
  5. **Kartonformat:** `PKF1` (HOST-ABI Anhang A) enthält ein Tag „fest“ (Bits eines unveränderlichen Werts, der beim Anschnitt
     schon existierte) – gültig nur zwischen Instanzen mit demselben Schnappschuss. Das Format ist daher laufzeitintern und
     **nicht** das zwischen Interpreter und Laufzeit geteilte Format aus THREADS §4.3; P8 (Interpreter-Köche) braucht ein
     eigenes, namensbasiertes Format. Berichte (Status, sᵢ, dᵢ, cᵢ, Lieferungen, Ananas-Zähler, Ereignisse, Nutzlast) ebenda.
  6. **D13:** Jedes Stück darf `min(Restspeicher beim Anschnitt, 256 MiB)` neu belegen, gemessen ab der Heap-Spitze beim
     Stückbeginn (Inline-Pfad: hinter den geretteten Berichten) – in beiden Pfaden derselbe Betrag.
  7. **Trap** in einem Stück auf dem Inline-Pfad beendet den Lauf wie jeder Trap (K-014, interner Fehler, Exit 1); „Trap im
     Klon → Abbruch dieses Stücks“ (THREADS §4.5) gilt nur für Klone (P3/P4).
  8. Die „Schnappschuss-Invarianz im Debug-Build“ (THREADS §5 Punkt 6) entfällt vorerst: Freie Kapazität von Vektoren, die
     Text-Anhänge-Arena und der Argumentstapel liegen unterhalb der Grenze und werden von Stücken legitim beschrieben (nur
     ungenutzte Bytes). Ersatz: `tests/wasm/klon-host.js` führt jedes Brigade-Programm des Korpus zusätzlich mit echten
     Klon-Instanzen (Speicherkopie) in drei Planungen aus (vor, rückwärts mit wiederverwendetem Klon, je Stück ein Klon) –
     identisch zum Interpreter.
  9. Nebenbei: Zuweisungen an „Feld oder globale Variable“ gleichen Namens (unqualifiziert in einer Methode) kompilieren jetzt
     (bisher Fallback „mehrdeutig“; nötig für `beispiele/pizzafunktionen/kuechenbrigade.pizza` im reinen Wasm-Modus).
  10. **JS-Köche (P3, U-67)** – Entscheidungen des Compiler-Agenten (`site/js/pizzaiolo/koch.js`, `host-js.js`):
     (a) `Pizzaiolo.kuechenPool(k)` → `Promise<Pool | null>`, `k` = `"auto"` (logische Kerne, höchstens 16) oder Zahl; der Pool
     hat **k − 1 Worker, der aufrufende Thread ist der k-te Koch** (er wartet ohnehin). `null` bei k ≤ 1, ohne
     `SharedArrayBuffer`/Cross-Origin-Isolation, im Browser-Hauptthread (`Atomics.wait` verboten) oder ohne Worker. Nur ein
     Pool-Objekt in `optionen.koeche` bringt Köche; Zahlen/`"auto"` → `-1` (THREADS §4.6). Node-Harnische: `kuechenPoolSync(k)`
     (Node-Worker starten auch, während der Erzeuger in `Atomics.wait` steht). `pool.beenden()` beendet alle Köche.
     (b) Hinweg per `postMessage` (Modul einmal je Worker, je Brigade Schnappschuss-SAB + Steuer-SAB); Rückweg nur über einen
     festen Fach-SAB je Koch (1 MiB, Berichte blockweise). Weil der aufrufende Thread mitkocht, kann ein Koch, der die Nachricht
     nie erhält, den Lauf nicht festhalten. Planung: dynamische Warteschlange (`Atomics.add`); Stücke hinter dem kleinsten
     bekannten Abbruch werden übersprungen (D3, nie gelesen).
     (c) Köche je Brigade: `min(k − 1, n − 1, Budget / Speichergröße − 3)` Worker (Budget Browser 2 GiB, Node 50 % RAM); ein
     Stück oder kein Platz → `-1`. Klone werden über Stücke und Brigaden wiederverwendet (Speicher hinter dem Schnappschuss wird
     genullt); ein Klon, der den Schnappschuss um > 64 MiB übersteigt, wird neu angelegt.
     (d) **Trap in einem Klon** → der Host wirft in `kueche_bericht(i)` für dieses Stück; die Hauptinstanz endet damit wie bei
     einem Trap auf dem Inline-Pfad (Punkt 7, K-014, `detail` = „Trap in einem Koch (Stück i): …“). Ein früherer Abbruch gewinnt
     nach D3 von selbst (die Laufzeit fragt Berichte nur bis zum ersten Abbruch ab). Kein neuer Berichtsstatus.
     (e) `ende.koeche` / Rückgabe `koeche` nur, wenn wirklich Köche gekocht haben (sonst bleibt `ende` unverändert; Anzeige 1).
     Differenztests ignorieren das Feld.
     (f) Testoption `kuechenChaos: saat` (nur mit Pool): Saat 0 = Stücke strikt rückwärts, sonst gemischt; dazu kurze
     Verzögerungen je Koch (0–2 ms, insgesamt ≈ 32 je Brigade). Differenz-Varianten `wasm-koeche4`, `wasm-chaos` (Saat 7),
     `wasm-rueck` (Saat 0) – nur Programme mit `brigade`.
     (g) CSP: Koch-Worker laden `js/pizzaiolo/koch.js` per URL (`worker-src 'self'`), keine Blob-Worker; Browser-URL relativ
     zum Lauf-Worker wie `importScripts`, Option `url`. Geprüft in Chrome (headless) mit den Headern aus `nginx.conf`.
     (h) **Koch stirbt** (Worker beendet/abgestürzt, OOM – kein Wasm-Trap): Während einer Brigade blockiert der aufrufende
     Thread und sieht `error`/`exit`/`messageerror` nicht. Ist alles vergeben und seit `max(1 s, 3 × längstes bekanntes
     Stück)` kein Fortschritt, kocht er das kleinste offene Stück (≤ kleinster Abbruch) selbst nach – bitgleich, weil jedes
     Stück beim Schnappschuss beginnt; kommt es doch noch vom (nur langsamen) Koch, zählt es nicht doppelt. Fertig ist die
     Brigade, sobald die Stücke 1 … min(n, kleinster Abbruch) da sind. Ein Koch, dessen Fach-Wort `F_AKTUELL` beim Beginn
     einer Brigade noch steht (gestorben oder noch an Alt-Arbeit), bekommt keine Stücke; nach den Ereignissen fliegt er ganz
     aus dem Pool (`pool.lebend`). Test: `tests/wasm/koch-ausfall.js` (eigener Prozess mit Zeitgrenze, `terminate()` mitten
     im Stück). Echter Wasm-Trap (`unreachable`) in einem Klon: handgebautes Modul in `tests/wasm/run.js`.
  11. **Nativer Host (P4, U-68)** – Entscheidungen des Native-Host-Agenten (`host/src/kueche.rs`, `laufen.rs`, `main.rs`):
     (a) Köche = `std::thread::scope`-Threads je Brigade (Stapel 16 MiB wie der Programm-Thread, HOST-ABI §6), je Koch eine
     Klon-Instanz (eigener wasmi-`Store`, gleiches `Module`/`Engine`); Klone werden über Stücke und Brigaden eines Laufs
     wiederverwendet (Speicher hinter dem Schnappschuss wird genullt), nach einem Trap verworfen. Der Schnappschuss wird nicht
     kopiert, sondern während der Brigade aus dem Speicher der Hauptinstanz gelesen (`data_and_store_mut`); je Koch eine Kopie.
     (b) Planung: dynamische Warteschlange (`AtomicUsize`), Stücke hinter dem kleinsten Abbruch werden nicht begonnen (D3);
     Berichte nur bis zum ersten Abbruch. Köche je Brigade `min(koeche, n, 50 % RAM / Speichergröße)`; ≤ 1 → `-1`.
     (c) **Trap in einem Klon** als frühester Abbruch → `kueche_auftrag` trappt in der Hauptinstanz (interner Fehler, K-014,
     `detail` = wasmi-Meldung), gleiche Wirkung wie Punkt 7 und wie P3 (10 d); ein früherer echter Abbruch gewinnt (D3).
     (d) **Lohnt-sich-Schätzung:** Die Speicherkopie kostet O(Speichergröße) je Brigade, und der Speicher wächst ohne GC mit
     jeder Brigade (u. a. 64 KiB Berichtspuffer je Brigade auf dem Köche-Pfad, `laufzeit/src/kueche.rs`). Gemessen: 2000
     Brigaden à 8 winzige Stücke mit 2 Köchen 10,4 s statt 0,06 s inline. Deshalb misst der Host je Stückzahl n Arbeit (Summe
     der Stückzeiten) gegen Wandzeit; ohne ≥ 10 % Gewinn antwortet er für Brigaden mit derselben Stückzahl `-1` und probiert
     Köche erst nach 1, 2, 4 … 64 Brigaden wieder (danach: 0,08–0,13 s). Unbeobachtbar (Planung frei); unter Chaos immer Köche.
     (e) CLI/EXE `--koeche=auto|1…64` (sonst `--koeche braucht auto oder eine Zahl von 1 bis 64.`, Exit 2). `--info` hängt bei
     Programmen mit Gruppe `kueche` ` · Köche: N` an die Endzeile (`— Exit-Code … · Uhr … ms · Köche: N`); N = höchste
     tatsächlich genutzte Anzahl im Lauf (1, wenn keine Brigade Köche bekam). Das JSON-`ende` bleibt ohne `koeche`.
     (f) Testoption `--kuechen-chaos=N`: Permutation (jede vierte Brigade strikt rückwärts), 0–3 ms Verzögerung je Stück,
     gelegentlich frischer Klon. Differenz-Varianten: `host` läuft mit `--koeche=1`, `host-koeche4` mit `--koeche=4` (nur
     Programme mit `brigade`; `PIZZA_KUECHEN_CHAOS=N` schaltet Chaos zu). Smoke `host/smoke-koeche.js` in CI.
     (g) Speedup (Windows, 24 logische Kerne, 8 Stücke à 3,2·10⁶ Schritte): 1 / 2 / 4 / 8 Köche = 7,2 / 3,6 / 1,9 / 1,0 s
     (7,0×); 200 Brigaden à 8 Stücke à 4·10⁴ Schritte: 20,4 / 10,3 / 5,5 / 3,5 s (5,9×).
     (h) **Robustheit:** Der Host wartet nur per `join` der Scope-Threads (kein Condvar/Park → kein Weckrennen wie bei
     `Atomics.wait` in P3). Lücke behoben: fiel ein Koch aus, nachdem er den kleinsten Abbruch gesetzt hatte, fehlte dessen
     Bericht und `kueche_auftrag` antwortete `0` mit gekürzten Berichten. Jetzt kocht der aufrufende Thread jedes fehlende
     Stück ≤ kleinster Abbruch in einem Klon nach (sonst `-1`); ein nicht anlegbarer Klon ist ein Ausfall, kein Trap.
     Chaos lässt gelegentlich einen Koch ausfallen (Berichte verworfen); Stresstest `host/tests/kueche.rs` (80 Brigaden ×
     Köche 2–8 × Saaten). Echter Trap im Klon: `trap_im_klon_ist_interner_fehler` (`unreachable`).
  12. **Speicher je Brigade (Laufzeit, ohne GC):** Der Auftrag der Hauptküche (`gefroren == 0`) wird über alle Brigaden eines
     Laufs wiederverwendet (statische Zelle `HAUPT_AUFTRAG`, `laufzeit/src/kueche.rs`; Felder neu gesetzt, Vektoren geleert, Kapazität bleibt). Er trägt
     auch die Arbeitsfläche: Berichtsliste (Kapazität ≥ n vor der Grenze), **ein** Berichtspuffer (Köche-Pfad: alle Berichte
     hintereinander per `kueche_bericht` direkt hinein, anfangs 64 KiB, wächst bei Bedarf auf ≥ das Doppelte; Inline-Pfad: die
     hinter die Grenze geretteten Berichte ziehen nach dem letzten Stück hierher um und die Heap-Spitze springt auf die Grenze
     zurück), Memo der Kartonleser und Zählermaxima. Wachsen kostet nur beim neuen Höchststand (alter Puffer bleibt liegen).
     Innere Brigaden (in einem Stück) legen wie bisher einen eigenen Auftrag an – er verschwindet mit dem Stück; ihr Puffer
     wächst nie zusätzlich (D13 unverändert). Reentranz ausgeschlossen: der Köche-Pfad kommt nur aus der Hauptküche, Klone und
     Stücke rufen ihn nie, beim Zusammenführen läuft kein Programmcode. Liegen bleiben je Brigade nur noch die Ergebnisse
     (Blech + Werte) und ≤ 15 Bytes Ausrichtung. Gemessen (2000 Brigaden à 4 winzige Stücke, JS-Host): Speicher der
     Hauptinstanz inline 7,13 → 3,13 MiB, mit 4 Köchen 132,13 → 3,13 MiB und 49,5 → 3,1 s; inline 20 000 Brigaden 44,13 → 6,13 MiB.
     Unbeobachtbar (Differenz inkl. `wasm-koeche4`/`wasm-chaos`/`wasm-rueck`/`host-koeche4` ohne Abweichung). Die
     Lohnt-sich-Schätzung des nativen Hosts (11 d) bleibt; ihr Anlass „Speicher wächst je Brigade“ ist damit entfallen.
  13. **Playground (P5, U-69)** – Entscheidungen des UI-Agenten (`site/js/worker.js`, `ui/src/ausfuehrung.js`, `koeche.js`):
     (a) Der Lauf-Worker erkennt die Gruppe `kueche` wie der Compiler am AST (`MCall`/`Mem` namens `brigade`, nach
     `PizzaLang.parse`; ein Wort `brigade` im Kommentar zählt nicht) und legt nur dann – und nur, wenn Wasm laufen kann
     (nicht bei Motor „Interpreter“) – **vor** `run` per `Pizzaiolo.kuechenPool(k, { url: js/pizzaiolo/koch.js })` einen
     Pool an (Kinder-Worker des Lauf-Workers). Der Pool wird je Anzahl gemerkt, auch ein `null`-Ergebnis (keine Isolation,
     Köche laden nicht) – so wartet nicht jeder Lauf erneut auf die Frist von `kuechenPool`. Andere Anzahl → alter Pool
     `beenden()`, neuer Pool; `Köche: 1` → kein Pool, ein vorhandener wird beendet (geändert mit P6, Punkt 14 e).
     (b) **Wiederverwendung zwischen Läufen:** Solange ein Pool lebt, meldet `ende` (Worker → Seite) zusätzlich
     `poolWarm: true`; die Seite beendet diesen Lauf-Worker dann nicht, sondern nimmt ihn für den nächsten Lauf (auch
     ohne `brigade`). „Abbrechen“ und Worker-Fehler beenden ihn per `terminate()` – damit alle Köche (Kinder-Worker);
     der nächste Lauf startet einen neuen Lauf-Worker und legt einen neuen Pool an. Ohne Pool bleibt es beim frischen
     Worker je Lauf.
     (c) `ende` (Worker → Seite) trägt `koeche` nur bei Programmen mit `brigade`: die tatsächlich genutzte Anzahl aus dem
     JS-Host (Punkt 10 e), sonst 1 (Interpreter, Rückfall, keine Isolation, `Köche: 1`). Die Statusleiste hängt dann
     ` · Köche: N` an (Text wie `--info`, K-082; auch im Tooltip), sonst nichts.
     (d) Einstellung „Köche: auto | 1 | 2 | 4 | 8“ als Segmentwahl im Lauf-Popover unter „Feste Saat 42“, gespeichert in
     `localStorage` `pizza.koeche` (Standard `auto`; Abweichung zeigt wie Argumente/Saat den Punkt am Knopf „Lauf“);
     der App-Modus (`#app=`) liest denselben Schlüssel. Ohne Cross-Origin-Isolation steht im Popover dezent „Ohne
     Cross-Origin-Isolation kocht hier nur ein Koch – gleiches Ergebnis, nur langsamer.“ CSP unverändert (`worker-src
     'self'`, Koch-Worker per URL).
  14. **Harnische (P6, U-70)** – Entscheidungen des Harnisch-Agenten:
     (a) **Fuzz** (`tests/fuzz/generator.js`, Option `brigade`, `run.js --brigade-anteil` Standard 0,3 bzw. `FUZZ_BRIGADE_ANTEIL`):
     `quelle.brigade(k -> { … serviere ((…)); })` als Anweisung (oft in `probier`) und als Ausdruck, verschachtelt bis Tiefe 2,
     Quellen auch `schneide(n)`/leer; Rümpfe mit Ausgaben, `Bote.fehler`, Würfen in Stück k, Uhr (`vorspulen`/`jetzt`),
     Zufall (global, `saat`, `neu Zufall()`), `neu FuzzBon` (Klasse ohne statischen Zähler, Ergebnis als Kopie mit Nummer),
     Endlosschleife in einem Stück (P0002), Kammer lesen/schreiben, Ofen/Teig/Lieferung in der Küche und Brigade im Ofen (D8).
     Schreibzugriffe zielen in der Küche zu 90 % auf eigene Variablen, sonst bewusst auf Hauptküchen-Eigentum (Wache);
     selten nicht kartonfähige Ergebnisse; mit Brigade zu 15 % ein kleines Schrittlimit (300–20 000, D7). Mutator kennt
     `brigade`/`KüchenAnanas`. Abnahme: Seed 2026, 10⁴ gültige (2959 mit Brigade) + 10⁴ kaputte Programme, alle Motoren
     und Varianten **ohne Abweichung** (≈ 17 min lokal).
     (b) **Differenz:** neue Motoren `interpreter-chaos` (`koeche: 4`, `kuechenChaos` = Saat aus dem Quelltext-Hash, je
     Programm verschieden) und `host-chaos` (`--koeche=4 --kuechen-chaos=N`, gleiche Saat); `host-koeche4` ohne Chaos.
     `PIZZA_KUECHEN_CHAOS=N` fixiert die Saat. Das Feld `koeche` wird in **jedem** Ereignis ignoriert (Host-Metadatum).
     (c) **Prüfstand:** Fälle dürfen `koeche`/`kuechenChaos` tragen (durchgereicht); jeder Fall mit `brigade` läuft
     zusätzlich mit `{koeche: 4, kuechenChaos: 7}`, `{koeche: 1, kuechenChaos: 0}`, `{koeche: "auto"}` und muss dieselbe
     Folge (ohne `koeche`), denselben Exit-Code und dieselben schritte/zeitMs liefern (Köche-Gegenprobe); neuer a14-Fall.
     (d) **CI:** Job „Differenz & Fuzz“ 1000 gültige + 500 kaputte Programme (mit Brigade, Wasm-Köche-Varianten, lokal
     ≈ 50 s); Job „host“ zusätzlich Köche-Differenz (`--filter kueche`, host/host-koeche4/host-chaos/interpreter-chaos)
     und unter Linux 150 Brigade-Fuzzprogramme gegen den nativen Host.
     (e) **Playground:** Wechsel der Köche-Einstellung (auch per `storage`-Ereignis) beendet einen ruhenden, warm
     gehaltenen Lauf-Worker samt Köche-Pool sofort (`ausfuehrung.verwerfeWarm()`); der Lauf-Worker beendet bei `k = 1`
     einen vorhandenen Pool (meldet danach kein `poolWarm`). Ersetzt den Halbsatz in 13 (a). E2E in `12-koeche`.
     (f) Bereits abgedeckt und nicht doppelt gebaut: reiner Wasm-Modus mit `kuechenbrigade.pizza` (E2E 07 „alle Beispiele
     in allen Modi“), Popover/Statusleiste/Abbrechen/ohne Isolation/App-Modus (E2E 12). Schnappschuss-Invarianz siehe
     Punkt 8; Stress/Leistung (§5 Punkt 7/8) sind nicht Teil der P6-Abnahme.
- **Festgehalten:** HOST-ABI §2/§3/§6 + Anhang A (Gruppe `kueche` endgültig, `abi_version` bleibt 1), IR.md §1/§6a/§7.
- **Betroffen:** P3 (U-67, JS-Köche) und P4 (U-68, nativ) setzen auf Punkt 1–3/5 auf; der native Host beantwortet die Gruppe
  bis P4 mit `-1`/`-2` (minimal in `host/src/laufen.rs`); P4 siehe Punkt 11 (U-68 ✅). **Status:** fest; Compiler/Laufzeit entspricht (U-66 ✅), JS-Köche Punkt 10 (U-67 ✅), Playground Punkt 13 (U-69 ✅), Harnische Punkt 14 (U-70 ✅).
  15. **Tiefe und große Kartons, voller Kühlschrank (ergänzt Punkte 6, 10 und 12):**
     (a) Kartons werden mit eigenem Stapel statt Rekursion gepackt und ausgepackt (Interpreter und Laufzeit); die Tiefe eines
     Werts ist nicht begrenzt (SPEC §17.5, §14.4). Reihenfolge und `PKF1`-Format bleiben unverändert.
     (b) Der Bericht eines Stücks ist Hilfsspeicher und zählt nicht zum Verbrauch des Stücks (D13). Er wird erst gemessen, dann
     einmal belegt, und darf noch einmal so viel belegen wie das Stück selbst; sonst endet das Stück mit der Kühlschrank-Ananas an
     der Position des `brigade`-Aufrufs. Passt eine Ausgabe nicht mehr in den Ereignispuffer einer Küche, entfällt sie, und
     dieselbe Ananas folgt.
     (c) Die Berichte liegen auf dem Köche- und dem Inline-Pfad gleich hintereinander hinter der Heap-Grenze und ziehen danach in
     den wiederverwendeten Berichtspuffer um. Dieser wächst auf mindestens das Doppelte (Punkt 12), solange das höchstens ein
     Viertel des Restspeichers kostet, sonst auf die genaue Länge. Passen die Berichte oder die ausgepackten Ergebnisse nicht
     unter das Speicherlimit der Hauptküche, wirft diese am `brigade`-Aufruf die Kühlschrank-Ananas. Ereignisse, Schritte und Uhr
     zählen bis zum letzten Stück, dessen Bericht passte. Der Speicher der verworfenen Ergebnisse wird zurückgegeben. Das
     Verhalten hängt nicht von der Anzahl der Köche ab.
     (d) Der JS-Pool hat dieselbe Lohnt-sich-Schätzung wie der native Host (11 d): je Lauf und Stückzahl Arbeit gegen Wandzeit,
     ohne ≥ 10 % Gewinn Inline-Pfad und Probe nach 1, 2, 4 … 64 Brigaden. Unter `kuechenChaos` immer Köche. Tests und Bench
     erzwingen Köche mit `kuechenPoolSync(k, { immer: true })`.

### K-105 Sprach-Bereinigung: das eingebaute Objekt `Pizza`, Beläge und alle Pizza-Fachlogik werden entfernt (Nutzerentscheidung)
- **Anlass (Nutzer, wörtlich):** „Entferne Konstanten, sowas wie das Objekt ‚Pizza‘ – das ist Fachlogik und gehört auch nicht in eine
  Spaß-Sprache wie die hier. Hier sollen nur Dinge, die in einer ordentlichen, sehr high-level Programmiersprache auch wären. Nur lustig
  benannt und vielleicht ein paar merkwürdige Konzepte, das ist okay.“
- **Leitlinie:** Ein eingebautes Ding **bleibt**, wenn es ein allgemeines Sprachkonzept ist, das eine gute High-Level-Sprache auch hätte
  (nur pizza-lustig benannt), oder ein kleines, aber allgemeines „merkwürdiges Konzept“. Es geht **raus**, wenn es Domänendaten oder
  Fachlogik einer Pizzeria ist (Rezepte, Preise, Zutatenkatalog, Schichtregeln, Stückzählung einer Pizza). Halb-Allgemeines wird
  entfernt, wenn es nur über das Pizza-Objekt existiert – Beispiele definieren so etwas künftig selbst (eigene Klasse `Pizza`).
- **Bestandsaufnahme (AST-gestützt, nicht per Textsuche):** 181 von 1071 Programmen/Codeblöcken nutzten Pizza-Fachlogik – 22 Beispiele
  (davon 2 Idle), 54 `tests/faelle`, 14 Differenzkorpus, 1 `tests/wasm/faelle`, 22 Doku-Codeblöcke (und 3 ganze Doku-Abschnitte),
  72 Prüfstand-Fälle (a06 komplett, dazu a03/a04/a05/a07/a08/a10/a13/a14). Alle eingebauten Objekte, Klassen, Konstanten und
  Methoden wurden eingeordnet:

  **RAUS (Fachlogik):**

  | Was | Begründung |
  |---|---|
  | Typ `Pizza`, Pizza-Literal `((A, B))` / `(())`, `neu Pizza()` | das Domänenobjekt selbst (bisher SPEC §6) |
  | Belag-Werte (großgeschriebener Name → Belag), die eingebaute **Zutatenliste** (24 Beläge mit Preisen und `@Nach`), **Grundpreis 5.00** | Katalogdaten einer Pizzeria |
  | Pizza-Methoden `preis()`, `beläge()`, `hat()`, `anzahlBeläge()`, `übrig()`, `beschreibung()`; Belag-Methoden `name()`, `preis()`; `p + Belag`, `p - Belag`, `p += Belag`; `für (b : pizza)`; Beläge als Speisekarten-/Kühlschrank-Schlüssel; Pizza-Gleichheit nach Belägen | Rezept- und Preislogik |
  | `belag X auf Pizza { … }` (Decorator-Dispatch mit `unten`-Sicht), Keywords `belag` und `auf` (nicht mehr reserviert), `@Nach(…)`, **PizzaFehler B0012** („Auflauf“) | Schichtregeln einer Pizza; damit gibt es keinen PizzaFehler mehr, der erst zur Laufzeit entsteht |
  | `UnbekannterBelagAnanas` | nur für Beläge |
  | `teile(p)`, Typ `Stück<T>`, `essen()`, `istGegessen()`, `pizza()`, `übrig()`, `BesitzAnanas`, Meldungen „Pizza ist alle.“ / „Dieses Stück ist schon gegessen.“ | Referenzzählung „8 Stücke je Pizza“ und die Besitzprüfung griffen ausschließlich auf Pizza-Werte (K-016/K-017). Abweichung von der Beispiel-Liste des Nutzers („Ownership schieb/teile“): `schieb` bleibt (unten); ein allgemeines `teile` für beliebige Objekte wäre ein neues Sprachkonzept (jede Zuweisung `Foo b = a;` würde zur BesitzAnanas) – falls gewünscht, als eigene Klärung neu entwerfen |
  | Hawaii-Auslöser (b) „Pizza mit Belag `Ananas` entsteht“; W0666 für den bloßen Namen `Ananas` und für `Ananas` im Pizza-Literal | hingen am Belag; `Ananas` ist jetzt nur noch die Basisklasse der Ausnahmen (bloßer Name = Klassenwert, Textform `Ananas`, keine Warnung) |
  | API `PizzaLang.BELAEGE`, `intern.BELAEGE`, `intern.GRUNDPREIS`; `TYPEN` ohne `Pizza`/`Stück`, `BUILTINS` ohne `teile`, `ANANAS` ohne `BesitzAnanas`/`UnbekannterBelagAnanas`, `KEYWORDS` ohne `belag`/`auf`; Editor-Highlighting und Autovervollständigung der Beläge | folgen der Sprache (ARCHITEKTUR §1, §5) |
  | §17.5 Kartonfähigkeit: Zeilen Pizza, Pizza-Sicht, Belag, Stück; „Ein Stück“ in der Aufzählung nicht kartonfähiger Arten; K-101/3 „Pizza-Sicht kartonfähig“ | gegenstandslos |

  **BLEIBT (allgemeine Konzepte, lustig benannt; *teilweise abgelöst durch K-127:* `trinkgeld` → `priorität`, `euro()` → `währung()`, `schneide(auto)` und die S0007-Floskel entfallen):** Typen `salami`/`funghi`/`margherita`/`diavolo`/`Dauer`/`Blech`/`Speisekarte`;
  Modifikatoren, `rezeptur`, `quattrostagioni` (Enum mit genau 4 Werten – merkwürdig, aber allgemein), `calzone`/`aufklappen` (Kapselung),
  Annotationen `@PizzaÜberschreibt`/`@PizzaVeraltet`/`@NieKarton`/`@Pizzaiolo`/`@Kühlschrank`; `Bote`, `Bestellannahme` (I/O), `Uhr`
  (simulierte Zeit), `Mathe` (inkl. `PI`), `Zufall`, `Spiegel` (Reflection), `Vorratskammer` (Persistenz); `teig`/`backen` (Lazy),
  `ofen`/`zwischenstand`/`roh` (Zeitbudget), `bestelle`/`Lieferung`/`trinkgeld`/`wennDa` (Async), `schneide`/`belege`/`zusammenklappen`/
  `brigade` (Parallelität), `@Kühlschrank`/`mikrowelle`/`frisch` (Caching), **`schieb(x)`** (Move-Semantik für jede Variable, danach
  `LeererKartonAnanas: 'p' wurde weggeschoben – der Karton ist leer.`); alle Werte-Methoden inkl. `euro()`/`tausender()`/`kompakt()`
  (Zahlformat); Ananas-Hierarchie samt `StreitAnanas` (faires Schneiden), `KeinStückAnanas` (Index), `UnbekanntePizzaAnanas` (= unbekannte
  Klasse bei `neu`, Text „steht nicht auf der Speisekarte“ – genau die gewünschte „unbekannt“-Meldung); Hawaii-Easter-Egg mit Typ `hawaii`
  (W0666, Panik bei Zuweisung) und `neu Hawaii(…)`; Theke mit Farbnamen `tomate|basilikum|…` (Themenfarben); alle Floskeln in Meldungen
  („7 Stücke? Wer schneidet eine Pizza in 7 Stücke?“, „Zu spät – die Pizza ist kalt.“, „Das ist jetzt eine ganz normale Pizza.“, „Zu viele
  Pizzen übereinander“) – Humor, keine Fachlogik. Doppelte Klammern `Bote.sage(("Hallo"))` bleiben stilistisch erwünscht und bedeutungslos
  (§5); der Parser braucht keine Literal-Heuristik mehr.
- **Verhalten bei Nutzung entfernter Dinge** (wie bei jedem unbekannten Namen, keine Sonderbehandlung):
  `Bote.sage((Tomate));` → `LaufzeitAnanas: 'Tomate' ist nicht definiert.` · `teile(x)` → `LaufzeitAnanas: 'teile' ist nicht definiert.` ·
  `neu Pizza()` ohne eigene Klasse → `UnbekanntePizzaAnanas: Klasse 'Pizza' steht nicht auf der Speisekarte.` · `((Tomate, Käse))`, `(())`,
  `belag X auf Pizza { }` → Syntaxfehler P0001 · Typen `Pizza`, `Belag`, `Stück<…>` sind ungeprüfte unbekannte Typen (§14.6) · eine **eigene**
  Klasse `Pizza` und eigene Variablen `Tomate` usw. funktionieren wie jede andere Klasse/Variable. *Nachtrag Herd H-K2:* `Belag` ist
  seither wieder ein bekannter Typ – als Herd-Komponente (geteiltes Material, SPEC §18.6), nicht als Pizza-Belag; eine eigene Klasse
  `Belag` schattet sie wie jede Herd-Komponente.
- **Betroffen:** SPEC §1 (Keywords, Typen), §5 (Pizza-Literal, Textform), **§6 entfällt**, §7.5 (nur noch `schieb`), §8, §9, §11, §12, §14.5/§14.6/
  §14.9/§14.11, §15.1/§15.2 (K-001, K-016, K-017, K-023, K-026, K-039 abgelöst), §17.3/§17.5; ARCHITEKTUR §1/§5; WASM.md §2; IR.md; README;
  THEKE unverändert (nur Floskeln). Interpreter `site/js/pizza.js`, Compiler `site/js/pizzaiolo/{frontend,backend-wasm}.js`, Laufzeit
  `laufzeit/src/{wert,namen,ops,pf,start,std_m,klassen}.rs` (Neubau `laufzeit.wasm`), UI `ui/src/{woerter,sprache,editor}.js` (Neubau
  `app.bundle.js`), Host unverändert (die Laufzeit steckt im `.pkarton`). Beispiele, Doku, `tests/faelle`, Differenzkorpus, `tests/wasm/faelle`,
  E2E `02-ausfuehrung` (Hawaii-Auslöser), Prüfstand (a06 ersetzt durch K-105-Fälle, Anpassungen in a03/a04/a05/a07/a08/a10/a13/a14).
- **Idle (`site/beispiele/idle/**`, anderer Agent; Nutzerentscheidung: entfernt wird erst nach „Idle angepasst“):** zu ersetzen sind
  `erste-pizzeria.pizza` Z. 8–9 (`Pizza margherita = ((Tomate, Mozzarella, Basilikum)); … margherita.preis()` → feste Zahl 8 oder eigene
  Klasse) und `pizza-imperium.pizza` (Stand master 5e6bf55) Z. 372 (`Pizza rezept = ((…))`), Z. 374 (`Blech<Belag> SEITEN = [Salami, …]` →
  `Blech<margherita>`), Z. 422 (`rezept.preis()`), Z. 447 (`rezept.beläge()`), Z. 684–685 (`Belag b = SEITEN.stück(seite); rezept = rezept + b;`),
  Z. 815, 903, 1033 (`rezept = ((Tomate, Mozzarella, Basilikum))`), Z. 1036 (`rezept = rezept + SEITEN.stück(seite)`), Z. 2140 (Belag-Textform im
  Knopf) – z. B. eigene Klasse `Rezept` mit `Blech<margherita>` Beläge und `Speisekarte` Preise (Grundpreis 5, Tomate 1, Mozzarella 1,5, Basilikum 0,5,
  Salami 1,5, Pilze 1, Oliven 1, Parmesan 1,2, Rucola 1, Gorgonzola 1,5, Artischocken 1,5, Knoblauch 0,3 – dann bleiben alle Zahlen des Spiels gleich).
- **Multithreading-Branch (`D:\Projekte\pizza-threads`, Merge-Hinweise – im Merge von master in `multithreading` erledigt: PKF1 ohne Tags 11/22/23, Stück-Status 3 frei, Name `brigade` = 190, Fuzz-Generator vereint):** `laufzeit/src/kueche.rs` kopiert `A_PIZZA`/`A_SICHT`/`A_STUECK`/
  `A_BELAG` für PKF1 (Z. 188, 213, 226, 251–258, 342–348) – diese Zweige entfallen; `namen.rs` verliert `UnbekannterBelagAnanas`,
  `BesitzAnanas` und die Belag-Namen (Indizes der Namen und der eingebauten Ananas verschieben sich – `frontend.js` „Klassenindex 18 + n“
  und IR.md §1 werden zu „16 + n“); `laufzeit.wasm` ist ein Binärkonflikt (nach dem Merge neu bauen); `a14-kueche.js`, `kueche-*`-Fälle
  und SPEC §17.5 verweisen auf Pizza-Sicht/Stück; Beispiel-/Test-/Doku-Dateien des Branches enthalten noch Pizza-Literale, falls dort
  geändert (`besitz.pizza`, `schneiden.pizza`, `freitagabend-ansturm.pizza`, `hanoi.pizza`, Doku, `std-besitz.pizza` – auf diesem Branch zu `std-schieb.pizza` –, `teile-rand.pizza` – hier gelöscht –, `hawaii-pizza` – hier `hawaii-nicht-fangbar`).
- **Status:** fest (Entscheidung). Umsetzung vollständig auf dem lokalen Branch `bereinigung-pizza-objekt` (Worktree `D:\Projekte\pizza-bereinigung`);
  Merge nach master erst nach „Idle angepasst“. Prüfstand: K-105-Fälle in `a10-klaerungen.js` (vor dem Merge in `a11-klaerungen-offen.js`).
### K-106 Vorratskammer: Namensraum – ein Spielstand für alle Fassungen eines Programms (Nutzerwunsch)
- **Frage/Befund:** Nutzerwunsch „Namespaces im Savegame, sodass ein Spiel in mehreren Versionen dasselbe Storage verwendet.“
  Befund im Code: Der Kammername ist **bereits** der geräteweite Schlüssel – im Playground teilen eigene Tabs, Datei-Tabs,
  geteilte Tabs (`#h=`) und App-Links (`#app=`, jeder Teilen-Schlüssel) `localStorage["pizza.vorrat.<name>"]`, EXE und CLI
  `<ordner>/<name>.json`. Getrennt ist nur der Beispiel-/Doku-Namensraum `pizza.vorrat-beispiel.<name>` (K-088 a) – und das
  Idle-Spiel läuft als Beispiel: Galerie-Tab und App-Link haben verschiedene Stände. Zusätzlich fehlte eine Gruppierung mehrerer
  Kammern eines Spiels und ein Weg, diese Zuordnung im Programm auszusprechen.
- **Entscheidung – Sprache:** `neu Vorratskammer(name, namensraum)` – zweiter Parameter, positional oder benannt
  (`neu Vorratskammer("spielstand", namensraum: "pizza-imperium")`, K-094/K-095). `namensraum` fehlend oder `karton` → **ohne**
  Namensraum (alles wie bisher; typisierter Parameter nach K-102); sonst Textform des Werts, erlaubt `[a-z0-9-]{1,40}`, sonst
  `LaufzeitAnanas: Ungültiger Namensraum 'X' (erlaubt: a–z, 0–9, '-', 1–40 Zeichen).` (geprüft **nach** dem Kammernamen).
  **Kennung** einer Kammer = `name` ohne bzw. `namensraum + "/" + name` mit Namensraum (`pizza-imperium/spielstand`). Die Kennung
  ist der Schlüssel in `optionen.vorrat`, das erste Argument von `onVorrat(kennung, eintraege)`, das Feld `name` im Ereignis
  `{ typ: "vorrat", name, schluessel, wert }` und in der Serialisierung (`{"v":1,"name":"<kennung>","eintraege":[…]}`), der Name
  im HOST-ABI (`vorrat_lesen`/`vorrat_schreiben`, Signaturen unverändert), der Name in den Ananas-Texten (`Die Vorratskammer
  'pizza-imperium/spielstand' ist voll (Limit 1 MiB).`, `… konnte nicht gespeichert werden.`, KüchenAnanas aus K-099) und die
  Textform `Vorratskammer(pizza-imperium/spielstand)`. **Gleiche Kennung = gleiche Kammer** (ersetzt „gleicher Name“ aus K-079):
  `neu Vorratskammer("a")` und `neu Vorratskammer("a", namensraum: "x")` sind zwei Kammern. Neue Methode `namensraum()` → Text
  oder `karton`; `name()` bleibt der Kammername ohne Raum. Limits (1 MiB je Kammer, 2 MiB je Programm) unverändert. Bitgleich in
  Interpreter und Wasm-Laufzeit.
- **Entscheidung – Ablage (ergänzt K-088 a):** Ohne Namensraum gehört die Kammer dem **Tab**: Beispiel-/Doku-Tabs →
  `pizza.vorrat-beispiel.<name>`, alle anderen → `pizza.vorrat.<name>` (K-088 bleibt). Mit Namensraum gehört die Kammer dem
  **Programm**: im Browser immer `localStorage["pizza.vorrat.<raum>/<name>"]` – auch im Beispiel-/Doku-Tab, in geteilten Tabs und
  App-Links jeder Fassung; nativ `<ordner>/<raum>/<name>.json` (EXE und `node bin/pizza.js` im selben Datenordner; `--vorrat=ordner`
  und `--kein-vorrat` wirken wie bisher auf alle Kammern). Browser und native Ablage bleiben getrennt (verschiedene Speicher), das
  Verhalten ist gleich. Begründung für die Beispiele: Der Namensraum ist die ausdrückliche Erklärung des Autors „dies ist **ein**
  Spielstand, wo immer das Programm läuft“ – genau der Fall des Idle-Spiels; Lehrbeispiele ohne Namensraum bleiben isoliert und
  können weiterhin nichts verfälschen. Tests fassen den echten Vorrat nie an: Prüfstand/run-tests/Doku-Blöcke arbeiten mit
  `optionen.vorrat` im Speicher (bzw. W0101), `host/test.js` mit `--kein-vorrat`, E2E in frischen Browser-Kontexten.
- **Verwaltung:** Playground „Vorrat löschen“ bietet die Kammern des aktiven Tab-Namensraums **und** alle Kammern mit Namensraum
  (Anzeige mit Kennung `raum/name`); „Alle Vorräte löschen“ löscht genau diese Liste. CLI/EXE: `--vorrat-loeschen <kennung>`
  (auch `raum/name`), `--vorrat-loeschen-alle` löscht zusätzlich alle `<raum>/<name>.json` gültiger Kennung (leer gewordene
  Raum-Ordner werden entfernt); Texte `Vorrat 'raum/name' gelöscht.`, `Vorrat 'raum/name' gibt es nicht.`; ungültige Kennung →
  Exit 2 `Ungültiger Kammername 'X' (erlaubt: a–z, 0–9, '-', 1–40 Zeichen, mit Namensraum 'raum/name').` (CLI und Host gleich).
- **Sicherheit:** Host (Rust), CLI und Browser prüfen die Kennung **selbst** (höchstens ein `/`, beide Teile einzeln gegen
  `[a-z0-9-]{1,40}`) und bauen Pfade nur aus den geprüften Teilen (`ordner.join(raum).join(name + ".json")`), nie aus dem Rohtext;
  ungültige Kennung → `vorrat_lesen` liefert `-1`, `vorrat_schreiben` `-1` (Speicher-Ananas) – kein Pfad-Traversal, auch bei einem
  manipulierten `.pkarton`.
- **Kompatibilität:** Ohne Namensraum ändert sich nichts (Schlüssel, Dateien, Ereignisse, Texte, `.vorrat.json`). Die Migration
  alter Stände ist Sache des Programms: alte Kammer (ohne Namensraum) öffnen, Einträge kopieren, alte Kammer leeren – im
  Beispiel-Tab findet sie den Beispiel-Stand, im App-Link den echten, beide landen im gemeinsamen Raum.
- **Betroffen:** SPEC §15.4 + Tabelle §15; Interpreter (`neueKammer`, Kammer-Identität, Textform, `namensraum()`); Wasm-Laufzeit
  (`laufzeit/src/vorrat.rs`, Name `namensraum`); HOST-ABI (Kennungsform); Host (`laufen.rs` Validierung/Pfadbau, `main.rs` Löschen);
  CLI (`bin/pizza.js`); UI (`ui/src/vorrat.js`, `main.js`, `app.js`); Doku-Referenz; Regressionsfälle `tests/faelle/k106-*`,
  Prüfstand a10, `tests/differenz`, `host/test.js`, E2E (zwei App-Links mit gleichem Namensraum teilen den Stand; Beispiel-Tab mit
  Namensraum schreibt nach `pizza.vorrat.`). Idle-Spiel (eigener Agent): `neu Vorratskammer("spielstand", namensraum: "pizza-imperium")`
  + Migration. **Status:** fest, umgesetzt (Interpreter + Wasm bitgleich, Host, CLI, UI, Doku; `test:differenz`, E2E grün).

### Theke v4 – Wünsche W1 … W7 des Idle-Agenten (THEKE-ERWEITERUNGEN.md §11.5): K-107 … K-113

Gemeinsame Leitlinie (Nutzer: „keep it simple, but extendable“; nur, was eine ordentliche High-Level-Sprache/UI-Bibliothek auch
hätte – keine Fachlogik; Browser = nativ, K-082): **Protokoll bleibt v1** – neue `art`, neue Felder, neue Ereignis-`typ`; alte
Renderer zeigen für neue Zutaten den Platzhalter und ignorieren neue Felder/Ereignisse (K-064/K-067). Alle neuen Namen gehen in
beiden Laufzeiten gleich (bitgleiche `ui`-Nachrichten, `test:differenz`). Zustands-/Optional-Regel K-102 gilt unverändert.
Nicht übernommen wird nur W6 (K-112). K-104 ist im Multithreading-Branch vergeben.

### K-107 Theke v4: `Reiter` – Titel ändern, Seiten ausblenden (W1)
- **Frage:** Reiter erst zeigen, wenn eine Spielebene offen ist; Kennzeichen „•“ für Neues im Reitertitel.
- **Entscheidung – Titel:** `reiter.setzeTitel(n, text)` → Reiter (verkettbar) und `reiter.titel(n)` → Text. `n` ist eine ganze Zahl
  `1 … Seitenzahl` (Zahl der Kinder, wie `waehle`), sonst dieselbe Ananas wie `waehle`:
  `KeinStückAnanas: Seite 7 gibt es nicht – der Reiter hat 2 Seiten.` (Textform von `n`, „1 Seite“ im Singular). `text` ist ein
  **Zustandsfeld** (K-102): Textform jedes Werts, `karton`/fehlend → `"karton"`. Ist die Titelliste kürzer als `n`, wird sie mit `""`
  aufgefüllt (der Renderer zeigt dort weiter „Seite k“). `titel(n)` liefert `""` für einen fehlenden Titel. Nachricht: Feld `titel`
  als **ganze Liste** (wie `kinder`, K-057; ein Eintrag je Zutat, letzter Wert gewinnt).
- **Entscheidung – Seiten ausblenden:** **kein neues Feld, keine neue Methode.** Eine Reiter-Seite ist eine Zutat; `seite.sichtbar(nein)`
  blendet beim Renderer **den Reiter und die Seite** aus (Tab verschwindet aus der Leiste; Pfeiltasten/Home/End überspringen ihn),
  `sichtbar(ja)` bringt beide zurück. `gewaehlt` bleibt Programmzustand: zeigt es auf eine unsichtbare Seite, zeigt der Renderer die
  **nächste sichtbare Seite danach**, sonst die letzte sichtbare davor, und sendet **nichts** (Setter lösen keine Rückrufe aus,
  K-073; der nächste Klick sendet die echte Seitennummer). Alle Seiten unsichtbar → leere Leiste, leere Fläche. `waehle(n)` auf eine
  unsichtbare Seite ist erlaubt (Zustand), der Renderer zeigt die Ersatzseite. Mit `uebergang(ja)` an der Seite blendet die Seite weich
  aus; der Tab verschwindet sofort. Begründung: Ein Konzept (`sichtbar`) statt drei; kein bestehendes Programm versteckt heute eine
  Reiter-Seite direkt (Idle-Spiel und Beispiele geprüft), die Änderung bricht nichts.
- **Betroffen:** SPEC §16.5-Tabelle (Reiter) + §16.7; THEKE.md §8; Interpreter (`UI_TABELLEN.reiter`), Wasm (`theke.rs` zart 10);
  Renderer (`zeichneReiter`, `gezeigt`), `tests/theke`, Prüfstand a13, `tests/faelle/theke-v4-*`, Differenzkorpus, Doku-Referenz.
  **Status:** fest.

### K-108 Theke v4: einklappbarer `Abschnitt` (W2)
- **Frage:** „Erledigt“- und Kleinbetriebe-Zeilen sollen sich zu- und aufklappen lassen (bisher Knopf „▸ zeigen“ + `sichtbar`).
- **Entscheidung:** Zwei Wahrheitswerte am `Abschnitt`, beide Getter/Setter-Überladungen wie `aktiv`/`sichtbar`:
  - `klappbar(diavolo)` / `klappbar()` – der Gast darf den Abschnitt am Kopf zu- und aufklappen (Standard `nein`).
  - `zu(diavolo)` / `zu()` – Inhalt eingeklappt (Standard `nein`). Auch ohne `klappbar` setzbar (Programm steuert allein).
  - `beiAenderung(fn)` → `fn(zu)` (diavolo, `ja` = zugeklappt); wie bei Haken ist der Zustand **vor** dem Rückruf aktualisiert;
    `karton` entfernt den Rückruf. Nicht-diavolo → `TypAnanas: Erwartet diavolo (ja/nein), bekam 1.` (K-066).
  - Konstruktor bleibt `(titel, kinder)`; Verkettung: `neu Abschnitt("Erledigt", zeilen).klappbar(ja).zu(ja)`.
- **Protokoll:** Felder `klappbar:true` und `zu:true` nur bei Abweichung im `baum`, in `aendere` der neue Wert (`true`/`false`).
  Ereignis Renderer → Programm: `{"typ":"aenderung","id":"z5","wert":true}` (`wert` = neuer `zu`-Zustand, `true`/`false`, auch
  `"true"`/`"false"` wie beim Haken). Das Programm nimmt es nur an, wenn die Zutat ein Abschnitt mit `klappbar == ja` im gezeigten
  Baum ist; sonst ignoriert (K-064). Auch ohne Rückruf wird `zu` übernommen.
- **Renderer:** Mit `klappbar` wird der Kopf ein Knopf (`<button aria-expanded>`, Pfeil ▸/▾ vor dem Titel; leerer Titel → nur der
  Pfeil), Klick/Enter/Leertaste schaltet **sofort lokal** um und sendet `aenderung` nur bei echtem Wechsel; `zu` vom Programm sendet
  nie. `zu` versteckt den Inhalt (`hidden` am Inhaltsbereich – Kinder eines zugeklappten Abschnitts gelten für Animationen als nicht
  gezeigt, K-090/K-092); mit `uebergang(ja)` am Abschnitt blendet der Inhalt weich ein/aus. Ohne `klappbar` und ohne `zu` sieht
  der Abschnitt aus wie bisher. Alte Renderer: immer offen.
- **Betroffen:** SPEC §16.5-Tabelle (Abschnitt) + §16.7; THEKE.md §8; Interpreter, Wasm (`theke.rs` zart 8, `verteile`), Renderer
  (`abschnitt`, `gezeigt`), `tests/theke`, a13, `tests/faelle`, Differenzkorpus, Doku. **Status:** fest.

### K-109 Theke v4: `Auswahl` – Umschalter / Segment-Auswahl (W3)
- **Frage:** Kaufmenge 1× · 10× · 100× · Max als ein Steuerelement statt vier eingefärbter Knöpfe.
- **Entscheidung:** Neue Zutat **`Auswahl`** – genau eine Option ist gewählt (ein Reiter ohne Seiten, Bedienung wie Radioknöpfe):
  - `neu Auswahl(optionen, gewaehlt: 1)` (auch benannt `optionen:`, `gewaehlt:`; `id:` wie überall). `optionen` ist ein Blech, die
    Einträge werden als **Textform** gespeichert (Zustandsfeld, K-066/K-102: `karton` → `"karton"`); fehlend/`karton` → `[]`;
    kein Blech → `TypAnanas: Auswahl braucht ein Blech mit Optionen, nicht 5.` `gewaehlt` fehlend/`karton` → `1` (auch bei leerer
    Liste – wie `Reiter`), sonst ganze Zahl `1 … Anzahl`, sonst `KeinStückAnanas: Option 7 gibt es nicht – die Auswahl hat 4
    Optionen.` („1 Option“ im Singular).
  - Methoden: `optionen()` → Kopie des Blechs, `setzeOptionen(blech)` (gleiche Prüfung/Ananas wie der Konstruktor; `gewaehlt`
    bleibt unverändert, der Renderer klemmt auf `1 … n`), `waehle(n)` (Prüfung wie oben, verkettbar), `gewaehlt()`,
    `beiAenderung(fn)` → `fn(n)`, `aktiv(diavolo)` / `aktiv()`. Textform `Auswahl(z3)`, `erbt Auswahl` → P0010, Typname `Auswahl`.
- **Protokoll:** `{"id":"z3","art":"auswahl","optionen":["1×","10×","100×","Max"],"gewaehlt":1}` (+ `aktiv:false` bei Abweichung);
  in `aendere`: `optionen` als ganze Liste, `gewaehlt`, `aktiv`. Ereignis `{"typ":"aenderung","id":"z3","wert":2}` – angenommen
  nur für eine aktive `Auswahl` im gezeigten Baum mit ganzem `wert` in `1 … Anzahl` (sonst ignoriert, K-064); Zustand vor dem
  Rückruf aktualisiert (K-056), auch ohne Rückruf.
- **Renderer:** Segment-Leiste (`role="radiogroup"`, Optionen als `<button role="radio" aria-checked>`), gewählte Option in der
  Themenfarbe (`stil.farbe`), Pfeil links/rechts (mit Umlauf), Home/End; Klick/Taste schaltet sofort lokal um und sendet nur bei
  echtem Wechsel; `gewaehlt` vom Programm sendet nie; ungültiges/zu großes `gewaehlt` wird wie beim Reiter auf `1 … n` geklemmt;
  `aktiv:false` deaktiviert alle Knöpfe. Alte Renderer: Platzhalter.
- **Betroffen:** SPEC §11-Typliste (Namen), §16.5-Tabelle + §16.7; THEKE.md §2/§8; Interpreter (`TYPEN`, `UI_KLASSEN`, `uiNeu`,
  `uiBaum`, `uiVerteile`, `pruefeTyp`), Wasm (`namen.rs`: `Auswahl`, `optionen`, `setzeOptionen`; `theke.rs` zart 11), Compiler
  (`frontend.js` THEKE/UNTERSTUETZTE_TYPEN), Renderer (`registriere("auswahl")`), `tests/theke`, a13, `tests/faelle`, Differenzkorpus,
  Doku. **Status:** fest.

### K-110 Theke v4: `Tastatur` – Tastenereignisse (W4)
- **Frage:** Minispiele („Fangen!“) ohne Maus bedienen; Tasten müssen deterministisch testbar sein (`.ereignisse`).
- **Entscheidung:** Tastatur ist – wie `Takt` – eine **unsichtbare Zutat**, keine Methode der `Theke`: `neu Tastatur(beiTaste?)`
  (auch benannt `beiTaste:`; `id:`), `beiTaste(fn)` → `fn(taste)` (Text), `aktiv(diavolo)` / `aktiv()`. Sie muss im gezeigten Baum
  liegen (K-057) und nutzt den vorhandenen Zustellungsweg über `id`; kein neues `op`, keine Theke-Methode, keine Änderung an Brücken/
  Host. Mehrere aktive Tastaturen im Baum bekommen jede Taste (Baumreihenfolge). Textform `Tastatur(z1)`, `erbt Tastatur` → P0010.
  `animiere` an einer Tastatur ist erlaubt und bleibt unsichtbar (wie Takt).
- **Protokoll:** Knoten `{"id":"z1","art":"tastatur"}` (+ `aktiv:false`); Ereignis `{"typ":"taste","id":"z1","taste":"Leertaste"}`.
  Das Programm nimmt es an für eine aktive `Tastatur` im gezeigten Baum mit Rückruf und nicht-leerem Text in `taste`; sonst ignoriert.
  Zustellung kostet 0 Schritte, der Rückruf zählt (K-069). `.ereignisse` darf `taste`-Zeilen enthalten.
- **Tastennamen (Renderer, verbindliches Vokabular):** `e.key` des Browsers, deutsch für die Sondertasten:
  `" "` → `Leertaste`, `ArrowLeft/Right/Up/Down` → `Links`/`Rechts`/`Hoch`/`Runter`, `Backspace` → `Rücktaste`, `Delete` → `Entfernen`,
  `Home` → `Pos1`, `End` → `Ende`, `PageUp`/`PageDown` → `BildHoch`/`BildRunter`; unverändert `Enter`, `Escape`, `Tab`, `F1` … `F12`;
  Zeichen so, wie sie getippt werden (`a`, `A`, `1`, `+`, `ä`). **Nicht gesendet:** reine Modifikatoren (`Shift`, `Control`, `Alt`,
  `AltGraph`, `Meta`, `CapsLock`, `NumLock`, `ScrollLock`, `Fn`), `Dead`/`Unidentified`, Eingaben während einer Komposition
  (`isComposing`/keyCode 229), **Wiederholungen bei gedrückter Taste** (`e.repeat` – ein Druck = ein Ereignis) und Tasten in einer
  fokussierten `Eingabe` (die gehören dem Feld). ~~Tasten erreichen die Tastatur **zusätzlich** zu dem, was ein fokussierter Knopf/Reiter
  damit tut (Leertaste klickt den fokussierten Knopf und kommt als `Leertaste` an).~~ **Ersetzt durch K-114:** eine Taste, ein Empfänger.
- **Fokus (Browser = nativ):** Das Theke-Wurzelelement ist fokussierbar (`tabindex="-1"`); der Tastatur-Listener hängt dort – Tasten
  im Playground-Editor erreichen die Theke nie. Ein Klick ins Fenster gibt ihm den Fokus; beim `baum` fokussiert der Renderer die Wurzel,
  wenn nichts anderes fokussiert ist (nativ: sofort; Playground: ohne Fokusdiebstahl). Liegt eine aktive Tastatur im Baum, unterdrückt der
  Renderer die Standardwirkung (Scrollen) von Leertaste/Pfeilen/Pos1/Ende/Bild **nur**, wenn kein Element im Fenster fokussiert ist.
- **Betroffen:** SPEC §11-Typliste, §16.5-Tabelle + §16.7; THEKE.md §2/§6 (Ausblick „Tastaturereignisse“ erledigt); Interpreter,
  Wasm (`namen.rs`: `Tastatur`, `beiTaste`; `theke.rs` zart 12, `verteile` `"taste"`), Compiler-Listen, Renderer
  (`registriere("tastatur")`, Wurzel-`tabindex`, Fokus bei `baum`), `fenster.html` unverändert, `tests/theke` (jsdom `KeyboardEvent`),
  `visuell.mjs` (`page.keyboard.press`), a13, `tests/faelle`, Differenzkorpus, E2E 09 (Editor-Tippen bleibt Editor), Doku. **Status:** fest.

### K-111 Standardbibliothek: `Mathe.log`, `log10`, `log2`, `exp`, `E` (W5)
- **Frage:** Max-Kauf in geschlossener Form statt Schleife – `Mathe.log` fehlt.
- **Entscheidung:** `Mathe.log(x)` (natürlicher Logarithmus), `Mathe.log10(x)`, `Mathe.log2(x)`, `Mathe.exp(x)` und die Konstante
  `Mathe.E` (ohne Klammern, wie `PI`). Verhalten exakt wie `Math.log/log10/log2/exp/E` in JavaScript inklusive Sonderfälle
  (`log(0)` → `-Infinity`, `log(-1)` → `NaN`, `log(Infinity)` → `Infinity`, `exp(-Infinity)` → `0`, `exp(710)` → `Infinity`, `NaN`
  durchgereicht; K-005). Kein zweistelliges `log(x, basis)` – `log(1000)/log(10)` wäre `2.9999999999999996`, dafür gibt es `log10`/`log2`.
  Nicht-Zahl → TypAnanas wie bei `wurzel`. Schritte: normaler Aufruf.
- **Bitgleichheit (Pflicht):** Die Wasm-Laufzeit muss für jeden Eingabewert dasselbe Bitmuster liefern wie V8 (`Math.*`,
  `src/base/ieee754.cc`: Sun-fdlibm `e_log.c`, `e_log10.c` in der Form `ivln10 · log(x)`, FreeBSD `e_log2.c` mit `k_log1p`, `e_exp.c`
  mit Sonderfall `exp(1) = E`). **Befund der Umsetzung:** `libm` 0.2 (musl) weicht ab – 1515 von 86 200 Stichproben (log 36, log10 1470,
  exp(1) 9) –, deshalb sind die vier Routinen als fdlibm-Port in `laufzeit/src/zahl.rs` (nur Double-Operationen); Nachweis
  `tests/wasm/laufzeit-zahlen.js`: 24 550 Eingaben × 4 Funktionen = 98 200 Bitvergleiche, 0 Abweichungen (Pseudozufall, exp-Bereich
  [−745, 710], subnormal, Ränder 0/−0/5e-324/1±1e-16/±∞/NaN/1e±300). Begründung: K-103 meidet `log10`/`pow` wegen genau dieser Gefahr;
  `Mathe.log` ist aber ein erwartbarer Standardbaustein jeder Sprache.
- **Betroffen:** SPEC §11-Tabelle (`Mathe`) + §14.11; Interpreter (`MATHE_M`, Modul-Konstante `E`), Wasm (`namen.rs`: `log`, `log10`,
  `log2`, `exp`, `E`; `std_m.rs`, `klassen.rs` Konstante, `zahl.rs`), `tests/wasm/laufzeit-zahlen.js`, Prüfstand a10/a08, `tests/faelle`,
  Differenzkorpus, Doku-Referenz (Mathe-Tabelle). **Status:** fest.
- **Nachtrag:** `Mathe.potenz` ist wie `log`/`exp` festgelegt: fdlibm `e_pow.c` (Laufzeit: `libm::pow`, Interpreter: Port
  `POTENZ`) mit den Sonderfällen von JavaScript (`(±1)^±∞` = NaN). `Math.pow` ist kein Bezug: V8 liefert für `potenz(1.21, 3)` und
  `potenz(10, 26)` andere Bits.

### K-112 `Meldung`/Toast mit Warteschlange – **abgelehnt** (W6)
- **Frage:** Mehrere Neuigkeiten kurz hintereinander anzeigen (Warteschlange statt „letzte gewinnt“).
- **Entscheidung:** Keine Zutat. Wie lange eine Meldung steht, wie viele warten dürfen, ob Gleiches zusammengefasst wird – das ist
  Anwendungslogik, und die Bausteine sind da: ein `Schild` (oder `Abschnitt`), ein `Blech` als Schlange, ein `Takt`, der alle 2 s die
  nächste Zeile zeigt, dazu `animiere("einblenden")`/`schwebe` für Flüchtiges. Ein UI-Baukasten dieser Größe braucht keine Toast-Politik;
  eine fertige `Meldung` müsste Dauer, Stapelung, Position und Verdrängung festlegen und würde doch nie allen Spielen passen. Die
  Doku-Referenz bekommt das Muster als Beispiel („Meldungen der Reihe nach“); THEKE-ERWEITERUNGEN.md streicht die Idee.
- **Status:** fest (abgelehnt).

### K-113 Theke v4: Stile `zeilen` und `mindestbreite` – ruhiges Layout (W7)
- **Frage:** Texte wachsen, Knöpfe sollen stehen bleiben: feste Zeilenzahl mit Auslassung für `Schild` bzw. Mindestbreite für Knöpfe.
- **Entscheidung:** Zwei neue Schlüssel in der Stil-Whitelist (K-068), angehängt – die erlaubte Liste lautet jetzt
  `breite, hoehe, abstand, ausrichtung, schrift, farbe, zeilen, mindestbreite` (Fehlertexte entsprechend, in beiden Laufzeiten gleiche Reihenfolge):
  - `zeilen`: ganze Zahl ≥ 1 – die Zutat ist **genau** so viele Textzeilen hoch (auch bei kürzerem Text), längerer Text wird mit „…“
    abgeschnitten; sonst `TypAnanas: Stil 'zeilen' braucht eine ganze Zahl ≥ 1, nicht 0.` Wirkt beim Renderer auf den Text von `Schild`,
    `Knopf` und `Haken`; andere Zutaten ignorieren ihn (Vorwärtskompatibilität, kein Fehler).
  - `mindestbreite`: Zahl ≥ 0 in Pixeln (wie `breite`; Fehlertext `Stil 'mindestbreite' braucht eine Zahl ≥ 0, nicht -1.`) – die Zutat
    wird nie schmaler, darf aber wachsen (`min-width`); für jede Zutat.
  - `stil(k, karton)` entfernt den Stil (K-075, Nachricht `null`). Protokoll unverändert (`stil`-Objekt); alte Renderer warnen in der
    Konsole und ignorieren die Schlüssel.
- **Betroffen:** SPEC §16.2 (Stile), THEKE.md §2; Interpreter (`UI_STIL`), Wasm (`theke.rs` `STIL_NAMEN`, Zahl-Prüfung je Art statt
  `ki <= 2`, hartkodierte Erlaubt-Liste), Renderer (`wendeStilAn`, CSS `--theke-zeilen`/`--theke-mindestbreite`), `tests/theke`,
  `visuell.mjs`, a13 (zwei Erlaubt-Texte Z. 346/701), `tests/faelle/theke-fehlerfaelle.erwartet`, Doku. **Status:** fest.

### K-114 Nachtrag zu K-110: eine Taste, ein Empfänger – Fokus nach Mausklick (Renderer)
- **Befund:** Nach einem Mausklick bleibt der Knopf fokussiert (Chromium/WebView2; Safari/WebKitGTK nicht – also schon heute
  plattformabhängig). Die nächste Leertaste klickte ihn nativ **und** kam als `taste` an: im Pizza-Imperium backte die Leertaste und kaufte
  zugleich den zuletzt geklickten Kauf-Knopf. Das „zusätzlich“ aus K-110 ist in der Praxis ein Fehler.
- **Entscheidung (Renderer, Browser = nativ, kein Protokoll-/Sprachwechsel):**
  1. **Zeigerklick gibt den Fokus an die Wurzel.** Ein Klick mit `e.detail > 0` (Maus/Touch) auf ein Bedienelement – Knopf,
     Klapp-Knopf eines Abschnitts, Haken (auch über seinen Text), Reiter-Tab, Auswahl-Option – lässt den Fokus nicht dort: der Renderer
     fokussiert danach die Theke-Wurzel (`preventScroll`). Klicks per Tastatur (`detail 0`) und Klicks in eine `Eingabe` ändern den Fokus
     nicht. So geht die Leertaste nach einem Mausklick an die Tastatur – und nur dorthin.
  2. **Eine Taste gehört genau einem Empfänger.** Hat der Nutzer ein Bedienelement per Tab fokussiert, gehören ihm die Tasten, die es selbst
     verarbeitet: Leertaste/Enter auf Knopf, Klapp-Knopf, Haken, Reiter-Tab und Auswahl-Option; Pfeile links/rechts und Pos1/Ende auf
     Reiter/Auswahl (deren Handler rufen `preventDefault`). Diese Tasten erreichen **keine** Tastatur. Alle anderen Tasten (Buchstaben,
     Ziffern, `Escape`, `Tab`, Hoch/Runter …) kommen weiter an. Ein Haken ist dabei keine `Eingabe` (bisher schluckte ein fokussierter Haken
     jede Taste); Textfelder behalten alle Tasten.
- **Barrierefreiheit:** Tab + Leertaste/Enter bedient jeden Knopf wie bisher – mit oder ohne Tastatur im Baum –, der Fokus bleibt dabei
  auf dem Knopf. Nur Mausnutzer verlieren den (für sie unsichtbaren, `:focus-visible` greift nicht) Fokus auf dem Knopf; Tab von der Wurzel
  aus beginnt beim ersten Bedienelement der Theke.
- **Verworfen:** Leertaste/Enter auf fokussierten Knöpfen immer per `preventDefault` schlucken, sobald eine Tastatur zuhört – dann könnten
  Tastaturnutzer in Spielen mit Tastatur keinen Knopf mehr auslösen. Zeitfenster („Mitklick schlucken“) im Programm – nicht deterministisch
  und Sache des Renderers.
- **Folge:** Der 300-ms-Workaround im Pizza-Imperium ist überflüssig (es gibt keinen Mitklick mehr) und entfällt (Testdateien aus echtem
  Lauf neu: nur die vier verschluckten `klick backen` fehlen, Ausgabe und UI-Nachrichten unverändert).
- **Betroffen:** SPEC §16.7 (Tastatur), `site/js/theke/theke.js` (`zeigerKlick`, `tastenDruck`, `inEingabe`), `site/js/theke/README.md`,
  Doku-Referenz (Tastatur), `tests/theke/run.js`, E2E 09, Host neu gebaut (Renderer eingebettet), `site/beispiele/idle/pizza-imperium.pizza`.
  **Status:** fest.

### K-115 Theke: `kinder` in `aendere` zeigt den Zustand beim Senden – ganzer Knoten = ganzer Zustand
- **Befund (Pizza-Imperium):** Die `kinder`-Liste eines `aendere`-Eintrags wurde beim `hinzu`/`leeren` als Schnappschuss gebaut. Stand in
  derselben Nachricht **vor** dem Elternteil schon ein Eintrag eines Kindes (Reihenfolge = erste Änderung, K-057) und änderte das Programm
  das Kind **nach** dem `hinzu` (z. B. `sichtbar(ja)`), überschrieb der Renderer den neuen Einzelwert mit dem veralteten Schnappschuss
  (`sichtbar:false`). Ebenso ging ein vorher gepuffertes `stil`-`null` verloren, weil der Schnappschuss die ausstehenden Stil-Löschungen
  des Kindes als gesendet markierte. Zweiter Fall (Renderer): eine Zutat wandert in **einer** Nachricht von Behälter p nach q und wird
  unterwegs (nicht gezeigt, also ohne eigenen Eintrag) geändert – der Renderer verwendet das Element nach `id` wieder und behandelte den
  vollständigen Knoten als Teil-Update; nur bei Abweichung gesendete Felder (`sichtbar:false`, `aktiv:false`, `stil`, …) blieben stehen.
- **Grundsatz (verbindlich):** Was der Renderer nach einer Nachricht zeigt, entspricht dem Programmzustand am Synchronisationspunkt.
- **Entscheidung:**
  1. `hinzu`/`leeren` merken `kinder` nur vor; die Liste (vollständige Teilbäume wie im `baum`) entsteht **beim Senden** aus dem
     aktuellen Zustand. Position des Eintrags bleibt „erste Änderung“, alle Werte einer Nachricht stammen damit vom selben Zeitpunkt –
     die Reihenfolge der Einträge kann keinen veralteten Wert mehr nach vorn holen. Das Serialisieren eines Teilbaums gilt wie im `baum`
     als Senden der ausstehenden Stil-Löschungen seiner Zutaten (K-075) – jetzt am Synchronisationspunkt statt beim `hinzu`.
  2. Renderer: Ein **vollständiger Knoten** (mit `art`) in einer `kinder`-Liste ist der ganze Zustand der Zutat, auch wenn das Element
     wiederverwendet wird: fehlende Standardfelder gelten als Standard (`sichtbar:true`, `hinweis:""`, `uebergang:false`, `aktiv:true`
     bei Knopf/Takt/Auswahl/Tastatur, `platzhalter:""`, Fortschritt-`text:""`, Abschnitt `klappbar`/`zu:false`), `stil` ersetzt den
     ganzen Stil. Ein Verweis `{"id"}` ohne `art` bleibt Teil-Update (Element unverändert).
  - Protokoll bleibt `v:1` (gleiche Felder, gleiche Form); geändert hat sich nur, **wann** der Inhalt von `kinder` entsteht. Kein
    `.ui-erwartet` der Beispiele/Fälle ändert sich (Pizza-Imperium umgeht den Fall bereits; Workaround darf bleiben).
- **Betroffen:** SPEC §16.2 (Bündelung), §16.3; THEKE.md; Interpreter (`uiAendere`/`uiFlush`), Wasm (`theke.rs` `aendere_kinder`/
  `ui_flush`), Renderer (`baueIntern`, `mitStandard`), Host neu gebaut (Renderer eingebettet). Tests: `tests/faelle/k115-kinder-schnappschuss`,
  a13 (K-115), `tests/theke` (zwei Fälle). **Status:** fest.

### Theke v5 – ereignisgetriebenes, reaktives Programmiermodell (Nutzerwunsch): K-116 … K-118
Nutzer: „Mach bitte ein Redesign vom UI, ich will event-driven UI, nicht sowas mit repaint bei jedem Frame.“ Präzisierung: Rückwärts-
kompatibilität ist nicht gefordert, die Beispiele müssen laufen. **Befund:** Theke-Programme (Pizza-Imperium, Ofen-Timer) schreiben eine
`zeichne()`-Funktion, die in jedem Takt (10/s) und nach jedem Klick **alle** Zutaten neu setzt – mit Hand-Vergleichen (`falls (k.text() != t)`)
gegen K-073, weil jeder Setter sonst eine Nachricht erzeugt. Der Zustand liegt doppelt vor (Spiel und „gezeigt“-Variablen), und die Takt-Schleife
ist zugleich Simulation und Neuzeichnen. **Ziel:** Zustandsänderungen nur in Rückrufen; was der Gast sieht, folgt dem Zustand von selbst;
der Takt bleibt nur für die Simulation. Protokoll bleibt v1, der Renderer bleibt unverändert – Bindungen werden in der Laufzeit aufgelöst.

### K-116 Theke v5: `Zettel` (beobachtbarer Wert) und `binde` (Bindung einer Eigenschaft an einen Ausdruck)
- **Modell (verbindlich, SPEC §16.8):** Ein **`Zettel`** ist ein beobachtbarer Wert („der Zettel an der Theke – die Küche schreibt, die Theke
  liest“): `neu Zettel(wert = karton)`, `wert()`, `setze(w)` → Zettel. Jede Zutat **bindet** eine Eigenschaft an einen Ausdruck:
  `zutat.binde(eigenschaft, () -> …)` → Zutat, `zutat.bindeStil(schlüssel, () -> …)` → Zutat; `binde(eigenschaft, karton)` /
  `bindeStil(schlüssel, karton)` löst die Bindung (wie `stil(k, karton)`, K-075). Der Ausdruck ist eine Funktion ohne Parameter.
- **Abhängigkeiten werden automatisch erfasst:** Während der Ausdruck einer Bindung läuft, merkt sich die Laufzeit jeden gelesenen `Zettel`
  (`wert()`) **und jeden gelesenen Zutat-Getter** (`text()`, `wert()`, `an()`, `aktiv()`, `sichtbar()`, `hinweis()`, `uebergang()`,
  `intervall()`, `titel()` (Abschnitt; `titel(n)` des Reiters zählt als `titel`), `klappbar()`, `zu()`, `gewaehlt()`, `optionen()`, `spalten()`,
  `zeilen()`) als Quelle `(Objekt, Feld)`. Die Quellen werden bei **jeder** Auswertung neu erfasst (bedingte Lesezugriffe). Ändert sich eine
  Quelle – `Zettel.setze` mit **ungleichem** Wert (Gleichheit wie `==`, K-017: Zahl/Text/diavolo/karton nach Wert, `Dauer` nach ms, sonst
  Identität), ein Zutat-Setter, ein Renderer-Ereignis (`aenderung`/`enter` setzt `wert`/`an`/`gewaehlt`/`zu`) oder eine andere Bindung –, wird
  jede Bindung, die diese Quelle gelesen hat, **schmutzig**. Zutat-Getter sind damit selbst beobachtbar: `preis.binde("text", () -> …
  anzahl.wert() …)` folgt dem Tippen des Gastes ohne `beiAenderung`.
- **Auswertung nur an Synchronisationspunkten (K-057):** vor jedem Warten in `bediene()`, nach jedem Rückruf, vor `schliesse`, vor dem
  erneuten `fenster` bei `setzeTitel`, vor dem `baum` bei `zeige` und am Programmende (`uiEnde`) – **vor** dem Bau der `aendere`-Nachricht
  bzw. des `baum`s, so dass Nachricht und Programmzustand übereinstimmen (K-115). Dazu einmal **sofort beim `binde`** (die Eigenschaft steht
  danach schon; `z.text()` liefert den gebundenen Wert). Algorithmus (beide Laufzeiten gleich): höchstens 100 Durchläufe; je Durchlauf alle
  Bindungen in **Registrierungsreihenfolge** (ein erneutes `binde` derselben Eigenschaft ersetzt die alte Bindung und zählt als neue
  Registrierung), jede schmutzige wird **vor** ihrer Auswertung sauber markiert (eine werfende Bindung läuft erst wieder, wenn sich eine Quelle
  ändert) und ausgewertet; ihr Ergebnis wird wie der gleichnamige Setter geprüft/umgewandelt (Textform, diavolo-Pflicht, Fortschritt-Klemmen,
  Takt-Intervall, Listen, Bereichsprüfung von `gewaehlt`, Stil-Whitelist; `karton` bei `bindeStil` entfernt den Stil) und **nur bei echter
  Änderung** (K-117) gesetzt – das macht wieder Bindungen schmutzig, die diese Eigenschaft lesen. Sind nach 100 Durchläufen noch Bindungen
  schmutzig → `LaufzeitAnanas: Die Bindungen kommen nicht zur Ruhe – 'text' von Schild(z1) hängt von sich selbst ab.` (genannt wird die
  erste schmutzige Bindung in Registrierungsreihenfolge; Stil-Bindung: `Stil 'farbe' von Schild(z1)`). Bindungen werden an **allen**
  Zutaten ausgewertet, auch an nicht gezeigten (ihr Zustand stimmt dann beim `hinzu`/`zeige`); Nachrichten entstehen wie immer nur für gezeigte.
- **Bindbare Eigenschaften** (Name = Protokollfeld; Reihenfolge = Text „Bindbar: …“): Schild `text`; Knopf `text, aktiv`; Eingabe `wert`;
  Haken `text, an`; Takt `aktiv, intervall`; Fortschritt `wert, text`; Abschnitt `titel, klappbar, zu`; Tabelle `spalten, zeilen`; Reiter
  `gewaehlt`; Auswahl `optionen, gewaehlt, aktiv`; Tastatur `aktiv`; **jede** Zutat zusätzlich `sichtbar, hinweis` (am Ende der Liste); Stile
  nur über `bindeStil` (die Tabelle hat `zeilen` als Eigenschaft **und** als Stil). Sonst `LaufzeitAnanas: 'farbe' lässt sich an Schild(z1)
  nicht binden. Bindbar: text, sichtbar, hinweis.` Kein Blech-/`kinder`-Binden (Listen bleiben imperativ: `hinzu`/`leeren`; Ausblick).
  `binde()`/`bindeStil()` ohne Funktion → `TypAnanas: binde() braucht eine Funktion, z. B. () -> { … }.` (bzw. `bindeStil()`); unbekannter
  Stil wie `stil` (`Stil 'x' gibt es nicht. Erlaubt: …`). Eigenschaftsname und Stilschlüssel als Textform (K-066).
- **Eine Eigenschaft hat einen Schreiber:** Der Setter einer gebundenen Eigenschaft (`setzeText`, `aktiv(d)`, `stil(k, …)` bei gebundenem
  Stil, `waehle`, `setzeOptionen`, …) → `LaufzeitAnanas: 'text' von Schild(z1) ist gebunden – setze den Zettel, nicht die Zutat.` (Stil:
  `Stil 'farbe' von Schild(z1) ist gebunden – …`). Renderer-Ereignisse dürfen eine gebundene Eigenschaft setzen (der Gast tippt in eine
  gebundene `Eingabe`, wählt in einer gebundenen `Auswahl`): der Zustand folgt dem Gast, bis sich eine Quelle der Bindung ändert.
- **Steps (K-069/K-087):** `neu Zettel`, `wert()`, `setze()`, `binde()` kosten die normalen Aufrufknoten; die Auswertung einer Bindung zählt
  die Schritte ihres Ausdrucks (wie ein Rückruf) – an Synchronisationspunkten innerhalb des gerade laufenden Rückruf-Budgets (K-087), beim
  `binde` sofort. Warten kostet weiterhin 0. Ein `Zettel` ohne Theke ist eine gewöhnliche Schachtel (keine Nachricht, keine Warnung).
- **Küchenbrigade (S4):** `Zettel`, `binde`, `bindeStil` gibt es nur in der Hauptküche: `neu Zettel` und jede Zettel-Methode in einer Küche →
  `KüchenAnanas: Zettel gibt es nur in der Hauptküche.`; `binde`/`bindeStil` werfen wie alle Zutat-Methoden `Die Theke gibt es nur in der Hauptküche.`
  Ein Zettel ist nicht kartonfähig („Ein Zettel“ in der Kartonfehler-Meldung wie „Eine Theke-Zutat“).
- **Typ, Textform, Namen:** `Zettel` ist eingebauter Typname (wie `Zutat`; eigene Klasse `Zettel` hat Vorrang, `erbt Zettel` → P0010);
  Textform `Zettel(<Textform des Werts>)` (`Zettel(5)`, `Zettel(karton)`); Typname in Fehlertexten `Zettel`. `Zettel` zählt zur Importgruppe
  `theke` des Compilers (kein eigener Import). Keine abgeleiteten Zettel in v5 (`Zettel.aus(fn)` – Ausblick; jede Bindung **ist** bereits ein
  abgeleiteter Ausdruck). **Seit v7: `Zettel.aus(fn)` (K-125).**
- **Begründung:** Signale mit automatischer Abhängigkeitserfassung sind das Modell moderner UI-Bibliotheken (Solid, Vue, Svelte 5), passen zur
  synchronen Sprache (keine Zeitpunkte außer K-057) und brauchen weder Protokoll- noch Renderer-Änderung. Zutat-Getter als Quellen ersparen
  die meisten `beiAenderung`-Rückrufe. Die Auswertung an Synchronisationspunkten (statt sofort beim `setze`) bündelt wie bisher und macht
  Zwischenzustände unsichtbar. Verworfen: Dirty-Checking aller Bindungen je Synchronisationspunkt (das wäre wieder „neu zeichnen je Takt“,
  nur versteckt), typisierte `bindeText`/`bindeAktiv`-Methoden (mehr API, nicht erweiterbar), Setter-Vorrang statt Ananas (zwei Schreiber).
- **Betroffen:** SPEC §16.1 (Zettel-Zeile), §16.2 (Setter), §16.8 (neu); THEKE.md §2/§8; Interpreter `site/js/pizza.js`; Wasm `laufzeit/src/theke.rs`,
  `namen.rs`, `klassen.rs`, Compiler `frontend.js` (Typ `Zettel`); Doku `30-referenz.js` (Abschnitt „Zettel & Bindungen“, vorher/nachher);
  Beispiele `site/beispiele/theke/` (Umstellung); Prüfstand `a15-theke-zettel.js`; `tests/faelle/theke-zettel-*`; `tests/wasm/faelle`.
  Renderer und Host unverändert. **Status:** fest (Umsetzung in diesem Block).

### K-117 Theke v5: nur echte Änderungen werden gesendet (ersetzt den zweiten Satz von K-073)
- **Entscheidung:** Ein Setter (oder eine Bindung), der eine Eigenschaft auf den **gleichen** Wert setzt, ändert nichts: keine Nachricht, keine
  schmutzige Bindung. Gleichheit je Feld: Texte (`text`, `wert` der Eingabe, `titel`, `hinweis`, `platzhalter`) zeichengleich; `aktiv`,
  `sichtbar`, `an`, `klappbar`, `zu`, `uebergang` als diavolo; Zahlen (`wert` des Fortschritts **nach** dem Klemmen, `intervall` nach der Rundung,
  `gewaehlt`) nach Wert; Listen (`spalten`, `optionen`, `titel` des Reiters) elementweise zeichengleich, `zeilen` zeilen- und elementweise;
  `stil` als ganzes Objekt (Schlüsselmenge und Werte; `stil(k, karton)` für einen nicht gesetzten Schlüssel ändert nichts und sendet kein `null`);
  `kinder`: `hinzu` ändert immer, `leeren()` eines leeren Behälters nicht. Ein Renderer-Ereignis mit unverändertem Wert (gleicher Text,
  gleiche Seite) ändert ebenfalls nichts (Rückruf läuft trotzdem, K-056). Die Position eines Eintrags in `aendere` ist weiterhin die **erste
  echte** Änderung der Zutat (K-057); „a → b → a“ innerhalb eines Rückrufs sendet `a` (Vergleich gegen den aktuellen Zustand, nicht gegen den
  zuletzt gesendeten – einfacher und in beiden Laufzeiten gleich).
- **Begründung:** Mit Bindungen ist „nur echte Änderungen“ Voraussetzung (sonst würde jede Auswertung senden); dieselbe Regel für Setter macht
  die Hand-Vergleiche des Pizza-Imperiums überflüssig und das Modell einheitlich: *Die Theke sendet, was sich ändert.* Protokoll bleibt v1
  (gleiche Felder), es entfallen nur Einträge. Testdateien (`.ui-erwartet`), die identische Setzvorgänge enthielten, wurden neu erzeugt; a13-Fälle
  zu K-073 umgeschrieben.
- **Betroffen:** SPEC §16.2 (Setter, Bündelung), THEKE.md §2/§8; Interpreter + Wasm (`uiSetze`/`setze` als zentrale Schreibstelle); Beispiele
  und Fälle mit `.ui-erwartet`. **Status:** fest.

### K-118 Theke v5: Eine Bindung rechnet nur – Verbote, Zyklen, Warnung W0103
- **Nur Rechnen:** Innerhalb eines Bindungs-Ausdrucks ist jede Methode, die Zustand ändert oder sendet, verboten: alle Setter von Zutaten
  (`setzeText`, `setzeWert`, `setzeAn`, `aktiv(d)`, `sichtbar(d)`, `hinweis(t)`, `uebergang(d)`, `stil(k, w)`, `setzeIntervall`,
  `setzeTitel`, `klappbar(d)`, `zu(d)`, `waehle`, `setzeOptionen`, `setzeSpalten`, `setzeZeilen`), `hinzu`, `leeren`, `binde`, `bindeStil`,
  `animiere`, `Theke.schwebe`/`zeige`/`bediene`/`schliesse`/`setzeTitel` und `Zettel.setze` →
  `LaufzeitAnanas: Eine Bindung rechnet nur – 'setzeText' ist darin nicht erlaubt.` (Methodenname wie gerufen; überladene Getter/Setter
  `aktiv()`, `sichtbar()`, `hinweis()`, `uebergang()`, `klappbar()`, `zu()` sind **ohne** Argument erlaubt). Getter, Konstruktoren
  (`neu Schild(…)`, `neu Zettel(…)`), `Bote.sage`, Rechnen, eigene Methoden sind erlaubt. Ein werfender Ausdruck lässt die Bindung sauber
  (K-116) und wirft aus `binde()` bzw. aus `bediene()` wie ein Rückruf (fangbar mit `probier`); die Theke bleibt offen.
- **Zyklen:** Durch das Schreibverbot können nur Bindungen untereinander kreisen (A liest B, B liest A mit wechselnden Werten) – erkannt durch
  die 100-Durchläufe-Grenze (K-116). Ketten (A liest B, B liest einen Zettel) konvergieren in ≤ Kettenlänge Durchläufen, weil nur echte
  Änderungen weitergeben (K-117); Kreise mit stabilen Werten sind harmlos.
- **W0103 (je Aufrufstelle, §10):** Liest eine Bindung bei ihrer **ersten** Auswertung (beim `binde`) weder Zettel noch Zutat-Getter, wird sie nie
  wieder berechnet: `W0103: Die Bindung 'text' von Schild(z1) liest weder Zettel noch Zutat – sie rechnet nur einmal.` (Stil: `Die Bindung
  Stil 'farbe' von …`). Typischer Fehler: ein gewöhnliches Feld statt eines Zettels lesen. Ausweg für objektlastige Zustände: ein Zettel
  `stand` als Taktgeber (`stand.setze(stand.wert() + 1)` im Rückruf, `stand.wert();` am Anfang des Ausdrucks).
- **Betroffen:** SPEC §16.8, THEKE.md §8, Doku-Referenz (Fehlertexte-Tabelle W0103), Interpreter, Wasm. **Status:** fest.

### K-119 Theke v5: Vertragslücken aus der Umsetzung (Interpreter a07c1f1, Wasm 75b2b0e/67c446f) – entschieden wie umgesetzt
- **Erlaubt in Bindungen:** `bei*`-Registrierungen (`beiKlick`, `beiAenderung`, `beiEnter`, `beiTakt`, `beiTaste`), `id()`, `alsText()`,
  `Theke.titel()` – sie ändern keinen Zustand, den der Renderer sieht, und stehen nicht auf der Verbotsliste von K-118.
- **`binde` wertet nur die neue Bindung sofort aus;** Bindungen, die deren Eigenschaft lesen, folgen erst am nächsten Synchronisationspunkt
  (`a.text()` zeigt bis dahin den alten Wert).
- **Prüfreihenfolge:** Argument-Umwandlung vor der Gebunden-Prüfung (gebundene Eigenschaft + falscher Typ → TypAnanas, nicht „ist gebunden“);
  `stil(k, w)`: Schlüssel-Whitelist → Wert → Gebunden; `binde(e, fn)`: Eigenschaftsname vor Funktionsprüfung, auch bei `binde(e, karton)`
  (ungültiger Name → LaufzeitAnanas). `titel(n)` eines Reiters mit ungültigem `n` wirft KeinStückAnanas **ohne** Quellenregistrierung.
- **Werfende Erstauswertung** beim `binde`: die Bindung bleibt registriert (sauber, ohne Quellen – rechnet nie wieder, bis sie ersetzt oder
  gelöst wird); W0103 wird nach dem Ausdruck und **vor** der Setter-Prüfung des Ergebnisses ausgegeben (wirft der Ausdruck selbst → keine Warnung).
- **Bindungs-Ananas im Flush** (Lücke zu K-057): die bereits gepufferten `aendere`-Einträge (inkl. Werte vorher ausgewerteter Bindungen) und
  Animationen gehen **vor** dem Weiterwerfen hinaus – wie bei einer Rückruf-Ananas; an allen Synchronisationspunkten, auch `uiEnde` vor `schliesse`.
- **Nach der Zyklus-Ananas** („kommen nicht zur Ruhe“) gelten **alle** Bindungen als sauber; sie rechnen erst wieder, wenn sich eine Quelle
  ändert (dann ggf. erneute Ananas). Das Programm läuft weiter, `uiEnde` wirft nicht erneut. Zähler: höchstens 100 Durchläufe; innerhalb eines
  Durchlaufs werden Bindungen, die durch eine frühere Bindung desselben Durchlaufs schmutzig wurden und noch nicht an der Reihe waren, im selben
  Durchlauf ausgewertet (beide Laufzeiten gleich).
- **`setze()` ohne Argument** → `karton`. `Theke.setzeTitel` mit gleichem Titel sendet `fenster` erneut (die Theke ist keine Zutat, K-117 gilt
  für Zutaten-Eigenschaften); `Zettel.setze` auf einen Wert mit anderem Typ, aber gleicher Textform ist eine Änderung (`gleich`, nicht Textform).
- **Betroffen:** SPEC §16.8 (nachgetragen). **Status:** fest.

### Theke v6 – Wünsche aus dem Idle-Redesign (THEKE-ERWEITERUNGEN.md §12, „Knöpfe dürfen nie wandern“): K-120 … K-124

Fünf Wünsche des Idle-Agenten (statisches Raster 860 × 800, zwei Spalten, acht feste Reiter). Rückwärtskompatibilität war ausdrücklich
nicht nötig; alle Beispiele, Doku-Blöcke und Tests laufen umgestellt. Protokoll bleibt v1 (neuer Stil-Schlüssel, neues optionales Feld
`marke`); Interpreter und Wasm-Laufzeit senden bitgleiche `ui`-Nachrichten. Umgesetzt: Laufzeiten a732d3e, Renderer b6d4177, UI 03d6c1e.

### K-120 Theke v6: Stil `senkrecht` – Lage quer zur Reihe (Wunsch 1: „Reihe mit ausrichtung oben/strecken“) – anders gelöst
- **Problem:** Eine `Reihe` zentriert ungleich hohe Kinder senkrecht (`align-items: center`); zwei Spalten-Stapel verschiedener Höhe stehen
  dann nicht oben bündig, und ihre Inhalte wandern, wenn eine Spalte wächst.
- **Entscheidung:** **eigener Stil-Schlüssel `senkrecht`** mit `oben | mitte | unten | strecken` statt neuer Werte für `ausrichtung`.
  Begründung: `ausrichtung` ist an der Reihe die **Hauptachse** (`links|mitte|rechts` = waagrecht); dieselbe Taste für die Querachse wäre
  mehrdeutig (`mitte`), schlösse „rechts **und** oben“ aus, und die vorhandenen Renderer-Synonyme (`oben` = `start`) wirken an der Reihe
  waagrecht – sie wären stillschweigend falsch. `ausrichtung` bleibt unverändert `links|mitte|rechts`.
- **Wirkung (Renderer):** an einer `Reihe` die Lage **aller Kinder** quer zur Reihe (`align-items`; ohne Stil bleibt es `mitte`);
  an einer Zutat, die **direkt in einer Reihe** liegt, ihre **eigene** Lage (`align-self`, schlägt `ausrichtung`); sonst ohne Wirkung (wie
  `zeilen` an einer Eingabe). `strecken` = alle Kinder so hoch wie das höchste (gleich hohe Spalten). Die Reihe bricht weiter um
  (`flex-wrap`), jede Zeile für sich.
- **Laufzeit:** Whitelist endet auf `…, zeilen, mindestbreite, senkrecht` (Fehlertext `Stil 'x' gibt es nicht. Erlaubt: breite, hoehe,
  abstand, ausrichtung, schrift, farbe, zeilen, mindestbreite, senkrecht.`); Wert-Prüfung wie `ausrichtung` (Textform, sonst
  `LaufzeitAnanas: Wert 'links' ist für Stil 'senkrecht' nicht erlaubt. Erlaubt: oben, mitte, unten, strecken.`); `karton` entfernt
  (K-075); bindbar per `bindeStil("senkrecht", …)`.
- **Betroffen:** SPEC §16.2/§16.9, THEKE.md §2/§8, Referenz `std-theke`. **Status:** fest.

### K-121 Theke v6: Stil `zeilen` auch für den Abschnitt-Titel und jede Tabellenzelle (Wunsch 2) – umgesetzt (nur Renderer)
- `zeilen` war schon an jeder Zutat erlaubt (K-113: „andere Zutaten ignorieren ihn“); keine Laufzeit- und keine Protokolländerung.
- **Abschnitt:** der Titel ist **genau n Zeilen** hoch, längerer Text endet mit „…“ – auch klappbar (der Pfeil bleibt, geklemmt wird der
  Text daneben). Ein leerer Titel eines nicht klappbaren Abschnitts zeigt wie bisher keinen Kopf.
- **Tabelle:** **jede Zelle** (auch die Kopfzeile) ist genau n Zeilen hoch, Rest „…“; die Tabelle bekommt dabei **feste Spalten**
  (`table-layout: fixed`, die Spalten teilen sich die Breite gleichmäßig) – sonst würde ein längerer Text die Spalten verschieben. Zahlen-
  Spalten bleiben rechtsbündig. Namensgleichheit beachten: `stil("zeilen", n)` = Textzeilen **je Zelle**, `Tabelle.zeilen()` = Datenzeilen.
- **Betroffen:** SPEC §16.2/§16.9, Referenz `std-theke` (Stil-Tabelle). **Status:** fest.

### K-122 Theke v6: feste Innenbreite unabhängig vom Rollbalken (Wunsch 3) – umgesetzt (Renderer, gleiches CSS in Browser und EXE)
- **Vorher:** Innenbreite 820 px ohne / 805 px mit Rollbalken (Fenster 860) – erscheint der Rollbalken, bricht eine knapp passende Reihe um.
- **Jetzt:** Die Theke rollt senkrecht **immer** (`overflow-y: scroll`) mit einem gestalteten **8-px-Rollbalken** (Spur durchsichtig, ohne
  Überlauf unsichtbar, Daumen in Themenfarben hell/dunkel); der Inhalt hat links 20 px, rechts 12 px + 8 px Rinne. **Innenbreite =
  `breite − 40` px, mit und ohne Rollbalken** (860 → 820). Gemessen (`tests/theke/visuell.mjs`, echte Rollbalken): 440 → 400 mit und ohne.
  Gilt für Chromium/Edge (Playground), WebView2 (EXE Windows) und WebKitGTK (EXE Linux) – alle kennen `::-webkit-scrollbar`. Firefox:
  `scrollbar-gutter: stable` + schmaler Standard-Rollbalken (Innenbreite kann dort um wenige px abweichen).
- Waagrecht schneidet der Inhaltsbereich ab (`overflow-x: clip`): eine Animation am Rand (`puls`, `aufpoppen`) lässt keinen waagrechten
  Rollbalken aufblitzen. Behälter mit `stil("hoehe", …)` rollen unverändert (`overflow: auto`, keine reservierte Rinne).
- **Faustregel fürs Raster:** zwei Spalten der Breite b mit `abstand` a passen nebeneinander, wenn `2·b + a ≤ breite − 40` (860: 2 · 404 + 12).
- **Betroffen:** SPEC §16.9, THEKE.md §4/§8, `site/js/theke/README.md`. **Status:** fest.

### K-123 Playground-Vorschau: jeder Lauf übernimmt `breite`/`hoehe` (Wunsch 4) – umgesetzt (UI)
- **Vorher:** nur der erste Lauf einer Sitzung übernahm die Programmgröße, danach galt die gemerkte Größe – ein Programm mit 860 × 800
  erschien nach einem 480 × 360-Programm zu klein (und umgekehrt).
- **Jetzt:** **jeder Lauf** nimmt `breite`/`hoehe` des Programms (nie größer als der Viewport), einmal je Lauf beim ersten `fenster`.
  Hat der Nutzer das Fenster **in diesem Lauf** schon verschoben oder an der Ecke gezogen, bleibt seine Größe bis zum Laufende (ein
  erneutes `fenster` durch `setzeTitel` ändert nichts). Position: zentriert, bis der Nutzer das Fenster einmal verschiebt – danach öffnet
  es an der gemerkten Stelle (Sitzung, `sessionStorage`). App-Link (Vollbild) unverändert; die EXE übernimmt die Größe ohnehin.
- **Betroffen:** THEKE.md §4 (Browser), `ui/src/vorschau.js`, E2E `09-theke`. **Status:** fest.

### K-124 Theke v6: `marke` – Badge am Reiter-Tab, der nichts verschiebt (Wunsch 5: „feste Tab-Breite oder Badge“) – Badge umgesetzt
- **Entscheidung:** **Badge**, keine feste Tab-Breite. Acht Reiter mit Emoji-Titeln füllen 860 px schon fast (gemessen 793 px); gleich
  breite Tabs gewinnen nichts, und ein Zähler im Titel verschiebt die Nachbarn weiterhin. Die Marke liegt **über** der rechten oberen
  Tab-Ecke, absolut positioniert in einem Rand, den die Reiter-Leiste **immer** hat (7 px oben) – Tab und Nachbarn bewegen sich nie,
  egal ob, wie lang oder wann eine Marke erscheint (lang → „…“).
- **Sprache:** `zutat.marke(t)` → Zutat / `marke()` → Text an **jeder Zutat** (wie `hinweis`): der `Reiter` zeigt die Marke einer
  **Seite** an deren Tab – wie K-107 (die Seite steuert ihren Tab per `sichtbar`), ohne Seitennummer. Optionales Feld wie `hinweis`:
  `karton` → `""` (= keine Marke), sonst Textform; ohne Argument Getter (Quelle einer Bindung). **Bindbar** für jede Zutat:
  `Bindbar: …, sichtbar, hinweis, marke.`; Setter einer gebundenen Marke → `'marke' von Stapel(imp) ist gebunden – …`; `marke(t)` in einer
  Bindung → `Eine Bindung rechnet nur – 'marke' ist darin nicht erlaubt.` Außerhalb eines Reiters wird die Marke gesendet, aber nicht angezeigt.
- **Protokoll:** Feld `marke` (Text) im Knoten **nur wenn nicht leer**, in `aendere` der neue Wert; K-115/K-117 gelten (ganzer Knoten ohne
  `marke` = keine Marke; gleicher Wert sendet nichts). Wasm: Name `marke` = 206, Feld 16.
- **Renderer:** Tab = `span.theke-reiter-tab-text` + `span.theke-reiter-marke` (`aria-hidden`; der Tab bekommt `aria-label` „Titel (Marke)“);
  Farbe aus `farbe` des Reiters (Ton), hell/dunkel.
- **Betroffen:** SPEC §16.1/§16.3/§16.8/§16.9, THEKE.md §2/§8, Referenz `std-theke`. **Status:** fest.

### Theke v7 – zwei Wünsche aus dem Idle-Redesign: K-125, K-126

Rückwärtskompatibilität war nicht nötig; alle Beispiele, Doku-Blöcke und Tests laufen. Protokoll bleibt v1 (neuer Stil-Schlüssel mit
Listenwert); Interpreter und Wasm-Laufzeit senden bitgleiche `ui`-Nachrichten; Renderer mit `colgroup`.

### K-125 Theke v7: abgeleiteter Zettel `Zettel.aus(fn)` (Wunsch: „eine Rechnung für Text, aktiv und Balken, ohne Memo von Hand“)
- **Befund:** Das Pizza-Imperium memoisiert in `UpgradeSlot.rechne()` nach `zTakt`/`zMenge` von Hand, damit die drei Bindungen
  (Knopftext, Knopf aktiv, Balken) eine Rechnung je Takt teilen.
- **Entscheidung:** `Zettel.aus(fn)` → Zettel – ein Zettel, dessen Wert eine **Bindung ohne Zutat** ist (Ziel = sein Wert). Keine zweite
  Maschinerie: dieselbe Liste, derselbe Algorithmus (K-116), dieselben Verbote (K-118), dieselbe Fehlerbehandlung (K-119). Sofort beim
  Erzeugen ausgewertet, sonst nur an den Synchronisationspunkten, wenn eine Quelle sich änderte; Ergebnis wie `Zettel.setze` (Gleichheit
  `==`, K-017). Mehrere Leser teilen eine Rechnung. Verbindlicher Text: SPEC §16.10.
- **Lesen zwischen Synchronisationspunkten = letzter Wert** (kein Nachrechnen beim Lesen): einfach, in beiden Laufzeiten gleich und wie
  der Getter einer gebundenen Zutat (K-119). Verworfen: „frisch beim Lesen“ (Pull) – gäbe zweierlei Zeitpunkte und Zyklenerkennung
  per Rekursion; im Rückruf rechnet man mit den Quellen selbst.
- **Form `Zettel.aus(fn)`** statt `neu Zettel(aus: fn)`: `neu Zettel(fn)` speichert schon heute eine Funktion als Wert; ein Modul
  `Zettel` folgt `Zufall` (Klasse **und** Modul). Eigene Klasse `Zettel` hat Vorrang (K-116) – dann ist `Zettel` die Klasse.
- **Texte:** `Der Zettel ist abgeleitet – setze seine Quellen, nicht ihn.` (setze, LaufzeitAnanas); `Zettel.aus() braucht eine Funktion,
  z. B. () -> { … }.` (TypAnanas); `Eine Bindung rechnet nur – 'aus' ist darin nicht erlaubt.`; `W0103: Der abgeleitete Zettel liest weder
  Zettel noch Zutat – er rechnet nur einmal.`; Zyklus `… – ein abgeleiteter Zettel hängt von sich selbst ab.` (Zettel haben keine ID).
- **Wasm:** Name `aus` = 207 (NAMEN 208); `Bindung { zutat: zettel, feld: F_ZETTEL }`, Zettel-Feld `abgeleitet` (vorher `_r`);
  Modul `N_G_ZETTEL` in `globaler_wert`/`modul_hat`/`modul_methode`. Merge-Hinweis Multithreading-Branch: `aus` nach `marke` anhängen.
- **Betroffen:** SPEC §16.1/§16.10, THEKE.md §2/§8, Referenz „Zettel & Bindungen“, Interpreter, Wasm, Prüfstand `a17-theke-v7.js`,
  `tests/faelle/theke-zettel-abgeleitet*`, `tests/wasm/faelle/theke-zettel-abgeleitet-kueche`, `theke-zettel-eigene-klasse`. **Status:** fest.

### K-126 Theke v7: Stil `spalten` – Spaltengewichte einer Tabelle (Wunsch: „Breiten oder Gewichte je Spalte“)
- **Befund:** Mit `zeilen` sind die Spalten fest, aber gleich breit (K-121) – eine Symbolspalte nimmt so viel Platz wie der Erfolgsname.
- **Entscheidung:** **Gewichte**, keine Pixel: Stil `spalten` mit nicht leerem Blech aus Zahlen > 0, Breite je Spalte = Gewicht / Summe.
  Gewichte passen zur festen Innenbreite (K-122) und zur Tabellenbreite per `stil("breite")`, ohne dass Pixelsummen aufgehen müssen;
  absolute Breiten bleiben Sache von `breite`. Fehlende Gewichte zählen 1, überzählige entfallen (Spaltenzahl kann per Bindung wechseln).
  Mit `spalten` hat die Tabelle immer feste Spalten (`table-layout: fixed`), auch ohne `zeilen`; langer Text bricht dann in der Zelle um.
  Name `spalten` trotz `Tabelle.spalten()` (Überschriften) – wie `zeilen` (K-121), kurz und naheliegend; der Stil-Schlüssel und die
  Eigenschaft leben in getrennten Namensräumen (`bindeStil` vs. `binde`).
- **Laufzeit:** Whitelist endet auf `…, senkrecht, spalten`; Wertprüfung `TypAnanas: Stil 'spalten' braucht ein Blech aus Zahlen > 0,
  nicht <Darstellung>.`; gespeichert wird eine Kopie; Gleichheit elementweise (K-117); `karton` entfernt (K-075).
- **Protokoll:** Liste von Zahlen im `stil`-Objekt; ein Renderer ohne v7 warnt „Unbekannter Stil-Schlüssel“ und ignoriert ihn.
- **Renderer:** `colgroup` mit `col`-Breiten in % (auf 4 Nachkommastellen), Klasse `theke-hat-spalten`; `visuell.mjs` misst 1 : 6 : 3
  und unveränderte Spalten bei wechselndem Text.
- **Betroffen:** SPEC §16.2/§16.10, THEKE.md §2/§8, Referenz „IDs und Stil“, `site/js/theke/**`, `tests/theke`, Prüfstand a13/a15/a16
  (Erlaubt-Text), a17. **Status:** fest.

### K-127 Zweite Sprach-Bereinigung: Fachregeln in der Semantik raus, allgemeine Form bleibt (Nutzerfrage)
- **Anlass (Nutzer, wörtlich):** „Hast du alle unnötigen Aspekte von Pizza entfernt? Also alles, was in einer regulären Programmiersprache
  keine Relevanz hätte, wie Pizza-Enums oder so.“ Leitlinie weiter wie K-105 („nur Dinge, die in einer ordentlichen, sehr high-level
  Programmiersprache auch wären – lustig benannt, ein paar merkwürdige Konzepte sind okay“).
- **Entscheidungsregel (schärft K-105):** Steckt eine **Pizza-Tatsache** (feste Zahl, Einheit, Währung, Fachregel) **in der Semantik**, geht sie
  raus oder wird auf die allgemeine Form zurückgeführt. Steckt sie **nur im Namen oder im Wortlaut einer Meldung**, bleibt sie (Humor).
- **Audit (SPEC §1–§17, Interpreter, Wasm-Laufzeit, Compiler):**

  | Was | Urteil | Begründung |
  |---|---|---|
  | „Pizza-Enums“: vordefinierte `quattrostagioni`, Konstanten, Listen | – | gibt es nicht (seit K-105): weder im Interpreter noch in der Wasm-Laufzeit existiert ein eingebautes `quattrostagioni`, eine Zutaten-/Preisliste oder eine Fach-Konstante; einzige Konstanten sind `Mathe.PI`/`Mathe.E` |
  | `ofen(temperatur: …)`: Standard 250, Grenze `> 485` → `VerbranntAnanas("Zu heiß! Selbst Neapel hat Grenzen.")`, Budget `zeit × temperatur / 250` („heißer = schneller“) | **raus** | Ofenphysik ist Fachregel mit Magie-Zahlen; ein allgemeines Zeitbudget (Timeout mit Teilergebnis) braucht nur die Zeit |
  | `ofen(zeit: …)` mit `zwischenstand`/`roh`/`verbrannt` | bleibt | Timeout mit Teilergebnis – allgemein |
  | `lieferung.trinkgeld(n)`: Euro, summiert, Budget `max × (1 + Summe/10)`, Reihenfolge der `wennDa`-Phase | **umgebaut** zu `priorität(n)` | eine Priorität für Aufgaben ist allgemein; „jeder Euro +10 % Zeit“ ist Fachregel. `priorität` ordnet nur noch die `wennDa`-Phase, das Budget ist genau `max` |
  | `x.euro()` / `x.euro(kompakt: ja)` | **umgebaut** zu `x.währung(symbol, kompakt: …)` | Geldformat ist allgemein, eine fest verdrahtete Währung nicht |
  | `schneide(auto)` = 8 Stücke, Sonderbezeichner `auto` nur als Argument von `schneide`, `schneide()` = 8 | **raus** | feste Pizza-Zahl („eine Pizza hat 8 Stücke“) plus Sonderregel im Namensraum; `schneide(n)` reicht |
  | Warnung `S0007` („7 Stücke? Wer schneidet eine Pizza in 7 Stücke?“) bei `schneide(7)` / `blech / 7` | **raus** | Warnauslöser ist eine Pizza-Tatsache (Zahl 7), kein allgemeiner Hinweis |
  | `blech.schneide(n)`, `blech / n` mit `StreitAnanas` (nicht fair teilbar), `belege`, `zusammenklappen`, `brigade` | bleibt | Chunking, strikte Teilung, map/reduce, Parallelität |
  | `teig`/`gehenlassen`/`backen` und Warnung `T0007` | bleibt | Lazy-Wert; T0007 ist ein allgemeiner Lint („erzwungen, ohne vorher angestoßen zu sein“), nur pizza-formuliert |
  | `bestelle`/`warte(max:)`/`Zustellung`/`oderGratis`/`wennDa`, `LieferAnanas` | bleibt | Future mit Timeout, getOrElse, Callback |
  | `@Kühlschrank`/`mikrowelle`/`frisch`/`Reste.istMatschig` | bleibt | Memoisierung, stale-while-revalidate |
  | `calzone`/`aufklappen`/`Spiegel.felder`, `W0013` | bleibt | Kapselung, Reflection, Warnung beim Aufbrechen |
  | `schieb(x)` | bleibt | Move-Semantik |
  | Typnamen, Modifikatoren, `quattrostagioni` (genau 4 Werte), Annotationen inkl. `@Pizzaiolo(autor:)` (Metadaten) | bleibt | allgemeine Konzepte, lustig benannt; die 4 ist ein „merkwürdiges Konzept“ ohne Fachbezug |
  | Ananas-Hierarchie (alle 16, Reihenfolge unverändert), `UnbekanntePizzaAnanas`, `KeinStückAnanas`, `VerbranntAnanas` (jetzt nur „Zu lange im Ofen“) | bleibt | allgemeine Fehlerarten |
  | `W0032`, Hawaii (`hawaii`, `W0666`, Panik, Exit 39) | bleibt | Lint bzw. ausdrücklich gewünschtes Easter Egg |
  | Bibliothek `Bote`, `Bestellannahme`, `Uhr`, `Mathe`, `Zufall`, `Vorratskammer`, Zahlformate `tausender`/`kompakt` | bleibt | allgemein |
  | Theke samt Farbnamen `tomate|basilikum|mozzarella|kruste|normal`, Animationsarten, Zettel | bleibt | Themenfarben bzw. UI-Konzepte, nur benannt |
  | Floskeln in Meldungen („Zu spät – die Pizza ist kalt.“, „Zu viele Pizzen übereinander“, Panik-Banner …) | bleibt | Humor ohne Semantik |
  | Tier 3 (§13): Flag `--temperatur=485` | **raus** | hing an der Ofentemperatur; entfällt ersatzlos (Tier 3 bleibt sonst unverändert) |

- **Neuer Vertrag:**
  1. **Ofen:** `ofen(zeit: d) { … }` bzw. `ofen(d)` (Positionsargument 0 = `zeit`); Standard 60 s; `zeit` ist Dauer oder Zahl (ms), sonst
     `TypAnanas: ofen(zeit: …) braucht eine Dauer, nicht "x".`; Budget N = `floor(zeit_ms)` (`zeit ≤ 0` → Budget ≤ 0 → der erste Schritt
     überschreitet). Ein benanntes `temperatur:` ist ein unbekanntes benanntes Argument und wird ignoriert (K-028); weitere
     Positionsargumente werden ausgewertet (Schritte, §14.1) und ignoriert. Der Text „Zu heiß! …“ entfällt.
  2. **Lieferung:** `l.priorität(n)` setzt die Priorität (jede Zahl, Standard 0; **der letzte Aufruf gilt**, keine Summe) und liefert die
     Lieferung; Nicht-Zahl → `TypAnanas: Priorität muss eine Zahl sein, nicht <Darstellung>.`; in einer Küche wie bisher `trinkgeld`
     (Schreiben auf eine Lieferung der Hauptküche → KüchenAnanas). Wirkung **nur** auf die `wennDa`-Phase nach Programmende: höchste
     Priorität zuerst, Gleichstand in Bestellreihenfolge (§14.3). `warte(max: d)` hat das Budget `floor(d_ms)`.
  3. **Zahlformat:** `x.währung(symbol, kompakt: diavolo)` – `symbol` Positionsargument 0 oder `symbol:`, `kompakt` Positionsargument 1 oder
     `kompakt:`. Betrag wie bisher `euro()` (K-048: zwei Nachkommastellen, Komma, ohne Tausendertrennung, nie `-0,00`; ab `|x| ≥ 10²¹`, ∞,
     NaN wie `kompakt(2)`, K-103); mit `kompakt: ja` → `kompakt(2)`. Danach `" " + Textform(symbol)`, wenn `symbol` angegeben, nicht
     `karton` und seine Textform nicht leer ist (K-102: „was man weglassen kann, lässt karton weg“). `8.währung("€")` → `8,00 €`,
     `8.währung()` → `8,00`, `1234567.währung("€", kompakt: ja)` → `1,23 Mio. €`, `2.5.währung("CHF")` → `2,50 CHF`.
  4. **Schneiden:** `schneide(n)` braucht eine Ganzzahl ≥ 1 (`schneide()` → `TypAnanas: schneide braucht eine Ganzzahl, nicht karton.`);
     `auto` ist überall ein gewöhnlicher Name (`schneide(auto)` → `LaufzeitAnanas: 'auto' ist nicht definiert.`, eine eigene Variable
     `auto` funktioniert). Keine Warnung S0007 mehr.
- **Entfernt (ohne Ersatz):** `ofen(temperatur:)`, `trinkgeld`, `euro`, `schneide(auto)`, `schneide()` ohne Argument, `S0007`. Aufrufe
  entfernter Methoden ergeben wie jede unbekannte Methode `LaufzeitAnanas: Methode 'euro' gibt es auf Zahl nicht.` usw.
- **Abgelöst:** K-019 (Trinkgeld-Teil → Priorität), K-020 (Temperatur-Teil; `zeit = 0` → Budget 0 bleibt), K-038 (kein Sonderbezeichner
  `auto` mehr), K-048 und K-085/K-103 (`euro()` → `währung()`, gleiche Rundung), K-105-Tabelle „BLEIBT“ (`trinkgeld`, `euro()`, S0007-Floskel).
- **Betroffen:** SPEC §1, §7.3/§7.4/§7.7, §11, §13, §14.1/§14.2/§14.3/§14.11, §15, §16.5, §17; KLAERUNGEN K-019/K-020/K-038; THREADS.md;
  THEKE.md/THEKE-ERWEITERUNGEN.md (`euro`); ARCHITEKTUR (Warnungsliste); IR.md; CHANGELOG 3.1. Interpreter, Compiler `pizzaiolo`
  (frontend/backend-wasm), Wasm-Laufzeit (`laufzeit/src/{ops,pf,std_m,zahl,namen,wert}.rs`), Prüfstand a07/a08/a10/a14, `tests/faelle`,
  `tests/wasm`, Differenzkorpus, Fuzz-Generator, Beispiele (ohne Pizza-Imperium: eigener Agent), Doku, Editor-Wortlisten. **Status:** fest.
- **Nachtrag (Priorität `NaN`):** `priorität(n)` nimmt weiterhin jede Zahl an. `NaN` ist keine Rangfolge und zählt in der
  wennDa-Phase wie −∞, also als kleinste Priorität; bei Gleichstand gilt die Bestellreihenfolge. Vorher war die Reihenfolge im
  Interpreter und in der Wasm-Laufzeit verschieden.

### K-128 Herd: Spiel-Engine für 2D und 3D in drei Schichten (Nutzerwünsche; ersetzt Fassung 1dbf259)
- **Anlass (Nutzer, wörtlich):** „Kannst du eine simple Game-Engine hinzufügen? Die sollte auf Desktop nativ rendern, nicht mit HTML (wenn
  möglich) und im Browser soweit möglich, sonst als Browser-Engine.“ – „Ziel ist, dass wir 3D- und 2D-Games programmieren können. Fokus liegt
  auf Grafik.“ – „Mache die Engine mit genug Abstraktion, sodass wir mehr High-Level-Elemente hinzufügen können.“ – „Ich brauche aber alle
  Performance, die ich bekommen kann. Effizienz ist ein großes Thema.“ – „Ziel ist wirklich eine Game-Engine wie Unity zu haben. Natürlich
  weniger Funktionen am Anfang, aber zunehmend mehr Funktionen.“
- **Entscheidung:** Engine **`Herd`** (SPEC §18, `HERD.md`) in drei Schichten: **Glut** (Render-Backend, Rust + **wgpu** überall: nativ
  DX12/Vulkan/GL im winit-Fenster ohne HTML, im Browser dieselbe Crate per wasm-bindgen auf WebGPU mit WebGL2-Rückfall; schmale
  Schnittstelle `neu`/`bild`/`lies_pixel`) → **Kern** (Rust `no_std`, nativ Bibliothek, im Browser `kern.wasm` ohne Importe; Welt mit
  Teilen, Lage-Hierarchie, Ressourcen, Systemen, Culling, Batching → Bildpaket) → **Komponenten-Registry** (je Komponente ein Rust-Modul
  mit Schema, Speicher als Struktur von Arrays, System, Bildbeitrag; eine Registry-Zeile). Die Szene lebt **retained in der Engine**; pizza
  hält Handles und ändert Deltas über numerische Direktaufrufe (kein JSON im Bildpfad).
- **Ausnahme zu ARCHITEKTUR §1 („pizza.js ohne Abhängigkeiten“):** Herd-Programme brauchen im Interpreter `kern.wasm` (Node-Harnische laden
  `site/js/herd/kern.wasm`, der Worker bekommt das Modul von der Seite). Fehlt es → `fehler` `art: "intern"`, `PizzaFehler HOST: Der
  Herd-Kern fehlt (kern.wasm).`, Exit 2. Begründung: eine Simulation an einer Stelle statt zweier Nachbauten – bitgleich durch Konstruktion.
- **Verworfen:** Immediate Mode mit Zeichenbefehlen je Takt (Fassung 1dbf259: jeder Ball jedes Bild über die Grenze – zu teuer bei
  10 000 Objekten), Software-Rasterizer (3D/HiDPI zu langsam), Canvas2D + nativer Vektor-Renderer, eigene JS-WebGL-Schicht (zweites
  Backend neben wgpu; nach der Performance-Vorgabe ist wgpu-Wasm im Browser die eine Codebasis), Theke-Zutat „Leinwand“ (HTML nativ).
- **Betroffen:** `HERD.md`, SPEC §18, neue Verzeichnisse `herd/`, `site/js/herd/`; Interpreter, Laufzeit, Compiler, Host, UI. **Status:** fest.

### K-129 Herd: Szene und Bildpaket bitgleich, Pixel visuell gleich (Lockerung von K-082; ersetzt Fassung 1dbf259)
- **Entscheidung (Nutzerpräzisierung über den Koordinator):** Spiellogik, **Szenenzustand und Bildpaket** sind in Interpreter, Wasm und
  nativem Host bitgleich (Hashes je Bild, vom Kern berechnet); Kern nativ = `kern.wasm` bitgleich. **Pixel** sind „visuell gleich“ (gleiche
  Shader, gleiche Geometrie; Toleranz: mittlere Abweichung ≤ 1,5 %, ≥ 98 % der Pixel innerhalb 10/255). Einzige Lockerung von K-082.
- **Determinismus-Regeln im Kern:** nur `libm`, `f64` für den Zustand (f32 erst im Bildpaket), keine `HashMap`/zufälligen Hashes, Reihenfolgen
  nur nach stabilen Schlüsseln (Teil-ID, Registry), keine FMA-Kontraktion; Test „Hash nativ = Hash Wasm“ über alle Benchmark-Szenen blockiert.
  **Status:** fest.

### K-130 Herd nativ: winit + wgpu, kein neuer Link-Zwang, Meldung statt W0104 (ersetzt Fassung 1dbf259)
- **Entscheidung:** Fenster per **winit** (Linux X11/Wayland per `dlopen`), wgpu lädt Vulkan/EGL/GL zur Laufzeit → keine neue
  Systembibliothek beim Linken; der Herd wohnt im glibc-only **Linux-Starter** selbst (tao wäre gegen GTK gelinkt). Windows DX12 mit
  WARP-Rückfall, Linux Vulkan, sonst GL. PE-Subsystem WINDOWS bei Importgruppe `herd`. Programm-Thread = wasmi + Kern, Hauptthread =
  winit + Glut, Bildpaket über einen Kanal.
- **Kein Fenster/keine GPU möglich** → wie K-096: Meldung, Exit 2 vor dem ersten Wasm-Befehl; W0104 nur im JSON-/Testmodus
  (`--ereignisse-json`, `--ui-ereignisse`, `PIZZA_HERD=0`). Offscreen-Modus `--herd-bilder=ordner` (PNG, Software-Adapter bevorzugt),
  Messung `--herd-messung`. Größe gemessen in `host/README.md`; Ziel Windows-EXE ≤ 6 MB. **Status:** fest.

### K-131 Herd im Browser und Leistung (ersetzt Fassung 1dbf259)
- **Browser:** Programm-Worker = Interpreter bzw. Programm-Wasm **plus `kern.wasm`** (Importe des Programm-Wasm direkt an Kern-Exporte
  gebunden, ohne JS dazwischen). Dieser Worker blockiert zwischen Takten (SAB/Atomics) und **rendert nie**. Render-Worker mit
  `OffscreenCanvas` + Glut (wgpu-Wasm, WebGPU bevorzugt, sonst WebGL2); Bildpakete per `MessageChannel` (übertragen); der Render-Worker
  zeichnet im `requestAnimationFrame` und fordert den nächsten Takt mit Eingabezustand an. Rückfall ohne OffscreenCanvas/Worker-rAF:
  dieselbe Glut im Hauptthread. Glut-Wasm nur für Herd-Programme laden, komprimiert ausliefern; wasm-bindgen-Crate und -CLI gleiche Version.
  CSP unverändert. Kein WebGPU/WebGL2 → Meldung, Lauf endet mit `geschlossen`.
- **Leistungsziele** (HERD.md §6, gemessen im Wasm-Pfad in Chrome und in der EXE; Interpreter = Referenz, kein Leistungsziel): 10 000
  Sprites mit Bewegung+Animation bei 60 fps (Kern ≤ 2 ms EXE / ≤ 4 ms Chrome, ≤ 4 Draw-Calls), 10 000 vom Programm bewegte Kreise bei
  60 fps (Setter ≤ 150 ns wasmi / ≤ 80 ns Chrome), 1 000 Körper mit Schatten und 8 Lichtern bei 60 fps (≤ 30 Draw-Calls), 20 000 Partikel.
  Vorher/nachher: erste Glut ohne Instancing/Atlas als Grundlinie, Ergebnisse in `bench/herd/ERGEBNISSE.md`. Setter-Batching nur, wenn B2
  die Ziele verfehlt (ABI-additiv). **Status:** fest.

### K-132 Herd: Programmiermodell – Teile + Komponenten (generisch), fester Takt, Eingabe als Zustand (ersetzt Fassung 1dbf259)
- **Entscheidung:** Unity-Grundmodell: **`Teil`** (2D oder 3D, Lage, Hierarchie) + **Komponenten**. Die Sprache bildet jede Komponente
  **generisch aus dem Schema** ab (`neu Name(feld: …)`, Getter `feld()`, Setter `setzeFeld(w)`, `hole`/`setze`, Zugriff `teil.name()`),
  Fehlertexte nach Feldtyp vom Kern – eine neue Komponente braucht keine Änderung an Interpreter, Laufzeit, Compiler, ABI oder Host.
  Fabriken (`herd.kreis(…)`) sind Abkürzungen. Kamera- und Sonnen-Teil existieren immer (IDs 1, 2).
- **Schleife:** `herd.backe(fn = karton)`, 60 Takte je simulierter Sekunde; je Takt `fn` (Spiellogik), dann Systeme in Rust; ein Bild je
  `takt`-Ereignis (`anzahl` ≤ 4 zum Aufholen, nächster Takt erst nach dem Zeichnen) → gleiche Ereignisse ⇒ bitgleiches Spiel. Eingabe als
  **Zustand je Takt** (`tasten`, `maus`, `knoepfe`). P0002 je Takt (K-087). Ein Herd pro Programm.
- **Verworfen:** Immediate Mode (Fassung 1dbf259), eigene Methoden je Komponente in jeder Laufzeit (jede Erweiterung wäre ein Umbau),
  Ereignis-Rückrufe für Eingabe, Wanduhr-Delta. **Status:** fest.

### K-133 Herd und Theke getrennt; beides zugleich erst später (P0013)
- **Entscheidung:** Der Herd ist **keine** Theke-Zutat (nativ läge das Spiel sonst in der WebView). Ein Programm mit `neu Herd` **und**
  `neu Theke` → `PizzaFehler P0013: Theke und Herd in einem Programm gibt es noch nicht.` vor dem Start: nativ laufen tao (Theke) und
  winit (Herd) nicht in einer Ereignisschleife, und der Linux-Starter müsste den WebKitGTK-Teil auch für Spiele starten. HUD und Menüs
  zeichnet der Herd selbst (`Text`, `Rechteck`; später Herd-UI-Komponenten). Die Grenze ist ein Startfehler, damit sie ohne Bruch fallen
  kann. **Status:** fest.

### K-134 Herd-Tests: `.herd-erwartet` mit Szenen- und Paket-Hash, Erweiterungsprobe, Pixel mit Toleranz (ersetzt Fassung 1dbf259)
- **Entscheidung:** `.ereignisse` wie bei der Theke (JSON-Lines, `takt`-Zeilen); `.herd-erwartet` = je `herd`-Ereignis eine JSON-Zeile
  (`fenster` mit Titel/Größe, `bild` mit `bildnummer`, `szene`, `paket` = FNV-1a 64, 16 Hex-Ziffern, vom Kern berechnet; `schliesse`),
  kanonisch verglichen von allen Harnischen; Doku-Codeblöcke `herdErwartet`. Bytes der Bildpakete nie in der Ereignisliste (Speicher).
  Kern: `herd/test-kern.js` (nativ = Wasm), Schema-Datei aktuell, Test-Komponente `Probe` beweist „eine Datei + eine Registry-Zeile“.
  Pixel: Referenz-PNGs, Toleranz nach K-129; keine sichtbaren Fenster. **Status:** fest.

### K-135 Herd v1 ohne Ton
- **Entscheidung:** Kein Ton in v1: Browser (WebAudio, Autoplay erst nach Geste) und nativ (Linux ALSA/PulseAudio/PipeWire = neue
  Systembibliotheken für Starter und Prüfung; Windows WASAPI) bräuchten zwei getrennte Wege, Ton ist nicht deterministisch prüfbar und
  lenkt vom Grafik-Fokus ab. Später additiv als eigene Importgruppe (`klang`, Roadmap H-K14). **Status:** fest; ergänzt durch K-153 (Ton
  seit H-K14 – deterministisch über die Synthese, nicht über das Gerät).

### K-136 Herd: Ressourcen, Farben, Komponenten v1 (ersetzt Fassung 1dbf259)
- **Entscheidung:** Farben als Text: 17 Palettennamen (Pizzeria-Farben der Doku-Bilder) oder Hex – aufgelöst im Kern. Pixel-**Bildchen** aus
  Text (Zeichen → Palettenfarbe, eigene Zuordnung per Speisekarte) statt Bilddateien – Dateien hätten im Browser keinen Ort; im Kern zu
  einem Atlas gepackt. **Formen:** Grundformen (Würfel, Kugel, Zylinder, Kegel, Ebene, Ring) aus Parametern, eigene aus Punkt-/Dreieck-
  Blechen. **Komponenten v1:** `Rechteck`, `Kreis`, `Text`, `Bild`, `Koerper`, `Licht`, `Kamera`, `Bewegung`, `Animation`, `Partikel`
  (SPEC §18.6) – genug für ein 2D- und ein 3D-Spiel; alles Weitere über die Roadmap (HERD.md §10). Umriss-Parameter heißt `umriss`, weil
  `rand` ein reserviertes Wort ist. Kein Material-Objekt in v1 (Felder am `Koerper`; geteiltes `Material` = H-K2). **Status:** fest.

### K-137 Standardbibliothek: Winkelfunktionen `Mathe.sin` … `atan2`, `bogen`, `grad` (Herd)
- **Frage:** Spiele mit Herd brauchen Lenkung, Kreisbahnen und Orbit-Kamera – ohne `sin`/`cos`/`atan2` geht das nicht. Herd dreht in Grad.
- **Entscheidung:** `Mathe.sin(x)`, `cos(x)`, `tan(x)`, `asin(x)`, `acos(x)`, `atan(x)`, `atan2(y, x)` (Bogenmaß, Ergebnis `funghi`) und die
  Umrechnung `Mathe.bogen(grad)` = `grad · (π / 180)`, `Mathe.grad(bogen)` = `bogen · (180 / π)` – je **eine** Multiplikation mit dem korrekt
  gerundeten Quotienten (JS `Math.PI / 180`, Rust `PI / 180.0` als Konstante), damit beide Motoren gleich runden. Keine Umrechnung in den
  Winkelfunktionen selbst (kein `sinGrad`): ein Weg, wie in JS. Nicht-Zahl → TypAnanas wie `wurzel` (`atan2` prüft `y`, dann `x`);
  Methodenreferenzen (`Rezept s = Mathe.sin;`) gehen; Schritte: normaler Aufruf.
- **Bezug der Bits:** Sun fdlibm 5.3 in der Fassung von V8 `src/base/ieee754.cc` (`sin`/`cos`/`tan` über `__ieee754_rem_pio2` und
  `__kernel_rem_pio2` mit 396 Hex-Ziffern von 2/π, `k_sin`/`k_cos`/`k_tan`, `e_asin`, `e_acos`, `s_atan`, `e_atan2`) – das ist `Math.*` in
  Node 22 (V8 12.4). **Befund:** `Math.*` ist kein fester Bezug: headless Chrome 156 weicht in 41 613 Stichproben bei **jeder**
  transzendenten Funktion von Node 22 ab (sin 708, cos 745, tan 849, asin 349, acos 452, atan 587, atan2 3964; auch log 464, log10 1189,
  log2 49, exp 1077 – nur `sqrt` gleich). Der Interpreter rechnet deshalb **nicht** mit `Math.sin` & Co., sondern mit einem JS-Port
  desselben fdlibm-Codes (`pizza.js` `WINKEL`, nur Double-Operationen, Wörter über `DataView`) – so liefern Interpreter (in jedem Browser,
  Node, App) und Wasm-Laufzeit dieselben Bits. Gegenprobe: der Port gibt in Chrome 156 und Node 22 für 101 613 Eingaben × 9 Funktionen
  dieselben Bits.
- **Wasm-Laufzeit:** `libm` 0.2 gemessen gegen Node 22 (301 613 Eingaben, atan2 904 839 Paare): `asin`, `acos`, `atan` bitgleich → bleiben
  `libm`; `sin` (1291 Abweichungen), `cos` (1576), `tan` (9), `atan2` (151) nicht → Port nach fdlibm in `laufzeit/src/zahl.rs` (wie K-111).
  Lizenz fdlibm: Sun-Vermerk „Permission to use, copy, modify, and distribute this software is freely granted, provided that this notice is
  preserved“ (in `zahl.rs` und `pizza.js` mitgeführt); V8 selbst BSD-3. Nicht übernommen: V8s glibc-Variante (`V8_USE_LIBM_TRIG_FUNCTIONS`,
  LGPL) – Node 22 baut ohne sie.
- **Nachweis:** `tests/wasm/laufzeit-zahlen.js` – 40 000 Pseudozufallswerte + Ränder (±0, Subnormale, 2^-27/2^-28, 0.4375/0.6744/0.975,
  Vielfache von π/6, π/4, π/2 bis ±100π, Grad 0…359, nahe k·π/2, 1e±300, 1.8e308, ±∞, NaN, beliebige Bitmuster): 582 745 Bitvergleiche
  Wasm == Interpreter-Port == `Math.*` (Node 22), 0 Abweichungen; `tests/faelle/k137-mathe-winkel`, Prüfstand a10, Doku-Block.
- **Folge für K-111:** Der Interpreter nutzt für `log`/`log10`/`log2`/`exp` weiter `Math.*` – in Chrome 156 also andere Bits als die
  Wasm-Laufzeit (die bleibt fdlibm). Offene Umsetzung U-72: denselben JS-Port wie hier auch für diese vier. **Erledigt (U-72):** `pizza.js` `LOGEXP`
  (fdlibm-Port wie `WINKEL`), Bitgleichheit Wasm == Interpreter in Node und Chrome.
- **Betroffen:** SPEC §11-Tabelle (`Mathe`) + §14.11; Interpreter (`MATHE_M`, `WINKEL`, `intern.WINKEL` für Tests), Wasm (`namen.rs`
  `sin` … `grad` = 211–219, `std_m.rs`, `zahl.rs`, Testhaken `rt_test_mathe` 4–11 und `rt_test_atan2`), Editor-Wörter, Doku-Referenz
  (Mathe). **Status:** fest.

### K-138 Projekte: Ordner, `pizza.json`, Hauptdatei, Pfadregeln, Textnormalisierung, Lader-Grenzen, Dateisammlung
- **Frage (Nutzerwunsch):** Die Codebasis wird groß – Programme sollen aus mehreren Dateien in Ordnern bestehen, mit Texturen und
  Datendateien, und weiter überall gleich laufen (K-082).
- **Entscheidung (Nutzer F2, F5, F8; Konzept PROJEKTE.md §1):** Ein **Projekt** ist ein Ordner; überall (API, Worker, CLI, ZIP, Teilen,
  pkarton) dieselbe **Dateisammlung** `{ pfad → Inhalt }` (Texte als String, sonst Bytes). Projektdatei **`pizza.json`** optional
  (`pizza: 1` Pflicht, `name`, `hauptdatei`, `beschreibung`, `args` = Standard-Argumente; unbekannte Felder ignoriert; höhere Version →
  `HOST`-Ladefehler, sonst ungültig → P0015 mit Grund). Hauptdatei: `hauptdatei` → `hauptgang.pizza` → die einzige `.pizza`-Datei.
  **Pfade** nur `a-z 0-9 - _ .` und `/`, keine Punkt-Segmente, ≤ 120 Zeichen, ≤ 8 Ebenen (Windows/ZIP/URL ohne Sonderfälle, kein
  Ausbruch); `pruefung/` gehört nicht zum Programm. **Textdateien** UTF-8, der Lader ersetzt `\r\n` durch `\n` (Windows-Checkout mit
  `core.autocrlf` ≠ Browser – sonst wären `Kiste`, Hashes und Dedup nicht bitgleich). **Grenzen** im Lader, in allen Motoren gleich
  (lokal Lauffähiges ist auch teil- und exportierbar): 100 Dateien, 2 MiB je Datei, `.pizza` 512 KiB, 8 MiB gesamt → P0020. Ein Text
  ist ein Ein-Datei-Projekt (`hauptgang.pizza`); Einzeldatei-Programme bleiben überall gültig.
- **Verworfen:** `rezept.json` (Kollision mit Typ `Rezept`), Pflicht-Projektdatei, Unicode-/Großbuchstaben-Pfade, Grenzen nur beim Teilen.
- **Betroffen:** SPEC §2.1, §14.7; ARCHITEKTUR §1, §6; Interpreter (`projekt.*`), CLI, Playground, Durchreiche. **Status:** fest;
  Interpreter und CLI umgesetzt (PROJEKTE.md PA1, U-73 ✅; Fälle `a19-projekte.js`); Playground (PB1) und Durchreiche (PC1) ebenso; Abnahme PZ (2026-10-25) – **umgesetzt**.

### K-139 `bestellt`: Syntax, erreichbare Dateien, Ladereihenfolge, Kreise, Nebendateien, Reihenfolge der Ladeprüfungen
- **Entscheidung (Nutzer F1, F4; PROJEKTE.md §2.1–§2.3):** `bestellt "<pfad>";` – kontextuelles Schlüsselwort nur auf oberster Ebene
  vor einem Textliteral (bricht keinen Bezeichner; `KEYWORDS` unverändert), Pfad relativ zur Projektwurzel, nur `.pizza`. Programm =
  von der Hauptdatei **erreichbare** Dateien; **Tiefensuche**, `bestellt` in Textreihenfolge, Abhängigkeiten zuerst, Hauptdatei zuletzt;
  Programm = Verkettung in Ladereihenfolge, darauf der Snack-Modus unverändert; Laden kostet keine Schritte. **Kreis → P0014** (auch
  die Hauptdatei zu bestellen ist ein Kreis – gemeinsamer Zustand gehört in eine Nebendatei). Fehlende Datei/ungültiger Pfad/keine
  `.pizza` → P0015. Doppelt bestellt → **W0004** (W00xx = statisch; W01xx gehört der Laufzeitumgebung). **Nebendateien** nur Deklarationen,
  Top-Level-Variablen, `bestellt`/`paket`/`import`; andere Anweisungen und `hauptgang` → **P0017**. Alle Ladeprüfungen (P0014 … P0020,
  W0004) liegen im **gemeinsamen Lader** `PizzaLang.projekt.lade`, den auch der Compiler ruft (seine Startprüfung ist ein eigener Port –
  dort wäre es doppelt). Reihenfolge SPEC §2.5; der erste Fehler bricht ab, ohne vorherige Warnungen.
- **Verworfen:** `import "…"` umwidmen, reserviertes Wort, Pfade relativ zur Datei, alphabetische Reihenfolge, Zyklen erlauben,
  Anweisungen in jeder Datei.
- **Betroffen:** SPEC §2.2, §2.3, §2.5, §14.5, §14.7; Interpreter (Parser `Bestellt`, Lader), Compiler-Frontend. **Status:** fest;
  Interpreter umgesetzt (PA1, U-73 ✅); Compiler auf dem Lader (PA2, U-75 ✅).

### K-140 Ein Projekt-Namensraum, Sichtbarkeit, `geheimrezept` auf oberster Ebene, konservative Ladeprüfung
- **Entscheidung (Nutzer F3; PROJEKTE.md §2.4–§2.5):** Alle obersten Namen (auch verschachtelte Klassen) in **einem** Namensraum –
  gleicher Name in zwei Dateien (auch Überladung über Dateigrenzen, auch `geheimrezept`) → **P0016**; so bleiben Textformen und
  Namensauflösung beider Motoren unverändert. **Streng sichtbar** ist nur, was eine Datei **direkt** bestellt (P0019 mit Vorschlag);
  `geheimrezept` auf oberster Ebene = nur die eigene Datei (P0018). Die Prüfung läuft auf den Tokens jeder Datei und ist
  **konservativ**: lokale Deklarationen, Parameter, Generik-Parameter, Mitgliedsnamen, quattrostagioni-Wertnamen, Tokens nach `.`/`@`
  und benannte Argumente werden übersprungen – sie meldet nie Gültiges. W0032: Programm-Scope über alle Dateien; die
  Doppelmeldungs-Sperre aller Warnungen bekommt die Datei in den Schlüssel (`code:datei:zeile:spalte`), in Interpreter, Compiler-Port
  und Laufzeit.
- **Verworfen:** Namensraum je Datei mit qualifizierten Namen (`als` später additiv möglich), transitive Sichtbarkeit, gar keine Prüfung.
- **Betroffen:** SPEC §2.4, §14.8; Interpreter, Compiler (nutzt seit PA2 `intern.analysiere` des Interpreters, kein Port mehr), Laufzeit
  (`warnSet`). **Status:** fest; umgesetzt in Interpreter (PA1) und Wasm-Laufzeit (PA2, Sperre Code + Datei + Zeile + Spalte).

### K-141 Fehlerorte mit Datei, Host-ABI v2 (inkl. Küchenbericht), Standard-Argumente im Modul
- **Entscheidung (PROJEKTE.md §2.6, §2.8):** `fehler`/`warnung` tragen **immer** `datei` (direkt vor `zeile`), `null` bei Programmen aus
  genau einer `.pizza`-Datei – alle bestehenden `.erwartet`/`.fehler`/`.warnungen` bleiben gültig. Ort im `text` nur bei der
  ungefangenen Ananas, in Nebendateien `(<pfad>, Zeile N)`. **Hüllen-Regel:** Pfad nennen, sobald `datei ≠ null` (kein Host muss die
  Hauptdatei kennen). **HOST-ABI v2:** `warnung`/`fehler` mit `datei_ptr, datei_len` (0 = `null`), Küchenbericht-Ereignis `warnung`
  mit `bytes datei`, `abi_version()` = 2 (Hosts lehnen 1 ab; keine Rückwärtskompatibilität nötig, alle `.pkarton` entstehen neu);
  pkarton bleibt **ein** Modul (Dateitabelle und Kiste im Datensegment). Standard-Argumente aus `pizza.json` bettet der Compiler ein;
  die Laufzeit nimmt sie bei 0 Host-Argumenten (sonst wüsste die EXE sie nicht – Browser = nativ).
- **Verworfen:** Datei immer im Text (alle Testdateien neu), Dateiindex + Tabelle in einer Custom Section (jeder Host bräuchte einen Leser).
- **Betroffen:** SPEC §2.6; ARCHITEKTUR §1; HOST-ABI §1–§4, §7–§9, Anhang A; WASM §4; alle Hosts. **Status:** fest; Feld `datei`,
  Ananas-Ortstext und Hüllen-Regel in Interpreter und CLI umgesetzt (PA1, U-73 ✅; Datei-Index am Knoten heißt `di`); HOST-ABI v2 in
  allen Hosts, Küchenbericht (`bytes datei`) und Standard-Argumente im Modul umgesetzt (PA2, U-75 ✅).

### K-142 Playground-Projekte: IndexedDB, ein Projekt je Fenster, Migration der Tabs, ZIP
- **Entscheidung (Nutzer F11, F12; PROJEKTE.md §3):** Projekte (Dateien inkl. Binärdaten, Teigling-Cache) in **IndexedDB** `pizza`;
  `localStorage` nur für kleine Einstellungen und Vorratskammern. **Ein aktives Projekt je Fenster**, Tabs = offene Dateien, „Ausführen“
  startet immer die Hauptdatei. Ohne IndexedDB: nur im Speicher + Seitenbanner. Migration: jeder alte Tab wird ein Ein-Datei-Projekt.
  Vorratskammer-Präfix nach `projekt.quelle` (K-088 bleibt). **ZIP** Import/Export ohne Bibliothek (Export „stored“, Import „stored“ +
  Deflate über `DecompressionStream`, zentrales Verzeichnis, CRC, Pfadprüfung, Entpack-Grenzen). Keine Browser-Popups.
- **Verworfen:** localStorage + Base64 (5-MB-Grenze), gemischte Tabs mehrerer Projekte, JSZip.
- **Umsetzung (PB1):** Projekte gehen über den Lader (PA1) an den Interpreter, Wasm erst mit PA2 (Worker `quelleFuer`, Flag
  `Pizzaiolo.projekte === true`; bis dahin „Auto“ = Interpreter für Mehrdatei-Projekte); Bilder werden beim Hinzufügen mit
  `teigling.wasm` (PD1) vorgebacken und gecacht; Datei eines Ein-Datei-Projekts behält den Tab-/Beispielnamen (statt
  `hauptgang.pizza`); Teilen bis PB2 nur die Hauptdatei (PROJEKTE.md §11, „Präzisierungen aus PB1“).
- **Betroffen:** `ui/**`, `site/js/worker.js` (ARCHITEKTUR §2), E2E. **Status:** umgesetzt (PB1, U-76); Vervollständigung über alle Projektdateien und
  Schnellkorrektur „bestellt … ergänzen“ offen.

### K-143 Teilen-Dienst „Durchreiche“: Blobs + Manifeste, Versionen, Schlüssel, Links `@n`, Ablauf ab letzter Version
- **Entscheidung (Nutzer F6, F7, F9, F10, F13; PROJEKTE.md §4, §8):** eigener Dienst **Durchreiche** (Node ohne Abhängigkeiten) ersetzt
  hastebin + redis; inhaltsadressierte Blobs (SHA-256) + kanonisches Manifest je Version (`pizza-projekt/1`); Link-ID 12 Zeichen
  Base62, **Bearbeitungsschlüssel** 256 bit (nur einmal ausgeliefert, serverseitig nur als Hash, übertragbar ohne Konten); `#h=`/`#app=`
  zeigen die neueste Version, `@n` eine feste; alte Versionen für alle mit dem Link abrufbar; **90 Tage ab letzter Version**
  (`TEILEN_ABLAUF_TAGE`, 0 = unbegrenzt); Grenzen §4.6; keine Logs von Inhalten/IDs; alte Hastebin-Links verfallen mit Meldung.
- **Verworfen:** Hastebin/anderes Pastebin (nicht nutzbar), Rust-Dienst, SQLite/Redis, Konten, ein großer Base64-Body.
- **Betroffen:** neues `durchreiche/`, compose, nginx, Dockerfile, `ui/src/teilen.js`/`app.js`, README (Betrieb). **Status:**
  umgesetzt – Dienst (PC1, U-74 ✅) und Teilen-UI mit Versionen, Schlüssel und App-Link `@n` (PB2, U-78 ✅); Präzisierungen
  PROJEKTE.md §11 „Präzisierungen aus PC1“ und „… aus PB2“ (EXE aus Mehrdatei-Projekten über PA2).

### K-144 Beispiele als Ordner, Manifest mit Dateiliste, `pruefung/`, Testformate für Ordner-Fälle
- **Entscheidung (PROJEKTE.md §6.1, §7):** Jedes Beispiel ist ein Projektordner `site/beispiele/<kategorie>/<projekt>/` mit `pizza.json`
  und Testordner `pruefung/`; das Manifest nennt `ordner` und `dateien` (statisches Hosting kann keine Ordner auflisten). Testfälle dürfen
  Ordner sein (`tests/faelle/<name>/` + `pruefung/`), neu optional `pruefung/orte` (JSON-Lines `{code, datei, zeile, spalte}`); bestehende
  Ein-Datei-Fälle bleiben. Prüfstand: `code` darf ein Projekt sein. Pizza-Imperium zieht erst nach „Idle frei“ um (bis dahin liest die
  Galerie `datei` **oder** `ordner`).
- **Betroffen:** ARCHITEKTUR §3, §4, §6; Harnische; `scripts/beispiele.js` (neu). **Status:** fest; Ordner-Fälle in `tests/run-tests.js`
  und Projekt-Fälle im Prüfstand umgesetzt (PA1, U-73 ✅); Beispiele als Ordner mit Werkzeug/gemeinsamem Leser `scripts/beispiele.js`,
  Galerie, Harnischen und Mehrdatei-Doku-Blöcken umgesetzt (PB3, Präzisierungen PROJEKTE.md §11); Mehrdatei-/Bild-Beispiele umgesetzt
  (PB4: Teigball, Teigfänger, Steuerung, `grundlagen/rezeptbuch`, `grundlagen/kiste`); Pizza-Imperium als Projektordner mit
  `zustand.pizza`, Übergangsleser (`datei`) entfernt (PB5, Präzisierungen PROJEKTE.md §11).

### K-145 Bilddateien: `Bildchen.laden`, PNG/JPEG nur als Eingabe, Vorbacken beim Packen, Caching, Datensegment (ergänzt K-136)
- **Entscheidung (Nutzer F15; PROJEKTE.md §5):** `Bildchen.laden("bilder/x.png")` lädt PNG/JPEG aus der Kiste als eigene Textur mit
  Mipmaps (nicht im Atlas). PNG/JPEG sind nur **Eingabe**: ein eigener Rust-Vorbacker (`herd/teigling`, als `teigling.wasm` überall
  derselbe Code) backt sie beim Packen (Playground-Erstladen, EXE-Export, Teilen) zu **Teiglingen** vor, per Quell-Hash gecacht; der
  Lader prüft jeden Teigling gegen die Quelle (ein veralteter Cache ändert nie ein Ergebnis). Ins pkarton kommen Teiglinge statt
  Quellbildern (passives Datensegment, je Quell-Hash einmal), der Kern übernimmt sie über `bildchen_teigling`. Grenzen: ≤ 2048 × 2048
  je Bild, **Teigmenge** ≤ 64 MiB je Projekt (P0020 vor dem Start; zuerst 32 MiB, siehe Nachtrag). Gleicher Pfad → dasselbe Bildchen. K-136 bleibt für Text-Bildchen;
  seine Begründung „Dateien hätten im Browser keinen Ort“ ist mit Projekten aufgehoben.
- **Verworfen:** `createImageBitmap`/Canvas (Farbprofil/Gamma je Browser – nicht bitgleich), Dekodieren bei jedem Lauf (Ladezeit, keine
  Mipmaps), sofort KTX2/Basis (Encoder-Determinismus offen), Host-Import `datei_lesen`.
- **Folge:** Beispiele, die bewusst Text-Bildchen durch Bilddateien ersetzen (PB4), bekommen neue `.herd-erwartet` – gewollt, keine
  Regression im Sinne von HERD.md §12.1 Regel 2.
- **Betroffen:** SPEC §18.5, §14.7; HOST-ABI §2 (Gruppe `herd`); HERD.md §12.1; `herd/README.md` §3/§4 (PD1). **Status:** umgesetzt
  (Abnahme PZ, 2026-10-25) – PD1 ✅ (Vorbacker `herd/teigling` + `teigling.wasm` + JS-Hülle `site/js/herd/teigling.js` mit Cache-Prüfung `passt`/
  `besorge`, Teigmenge und P0020-Text; Kern-Export `bildchen_teigling`), PD2 ✅ (Interpreter: `Bildchen.laden`, Vorbacken vor dem
  Start mit Cache-Prüfung, P0020 Teigmenge, Herd-Erkennung, CLI; U-80), PA2 ✅ (Laufzeit/Host: Teiglinge im passiven Datensegment,
  `bildchen_teigling` im nativen Host, U-75), PD3 ✅ (Glut nativ + Web: eigene Texturen mit Mip-Kette,
  vergrößern nächster Nachbar, verkleinern trilinear; Referenzbilder `2d-textur`, `2d-rahmen-textur`, `3d-textur`; U-77), PB4 ✅ (Beispiele
  mit Bilddateien, U-79).
- **Nachtrag 2026-10-25 (Nutzerentscheidung, PROJEKTE.md F8):** Teigmenge von 32 MiB auf **64 MiB** (67 108 864 Bytes) angehoben,
  damit größere Spiele (Neon-Napoli: Bodenmaterialien in 1024²) Platz haben. Rechnung und Text von P0020 bleiben gleich, nur die Zahl
  ändert sich („… höchstens 64 MB“); Grafikspeicher schlimmstenfalls 256 MiB statt 128 MiB (`bench/herd/ERGEBNISSE.md`).
- **Nachtrag PB4 (2026-10-25, die angekündigte Folge):** `herd/teigball`, `herd/teigfaenger` und `herd/steuerung` laden ihre Bilder jetzt
  aus PNG-/JPEG-Dateien (gemalt von `scripts/texturen-herd.js`) und sind teils auf mehrere Dateien verteilt; ihre `pruefung/herd-erwartet`
  sind deshalb **gewollt neu** (neue Teiglinge, `TEXTUR`-Abschnitte, andere Ressourcen-Reihenfolge) – keine Regression im Sinne von
  HERD.md §12.1 Regel 2. `pruefung/erwartet` blieb byte-gleich (Sprites mit `groesse: 0.5` in doppelter Auflösung = gleiche Hüllen).
  Alle anderen `herd-erwartet`, Fälle und Doku-Blöcke unverändert (PROJEKTE.md §11 „Präzisierungen aus PB4“).

### K-146 `Kiste`: lesender Zugriff auf Projektdateien
- **Entscheidung (PROJEKTE.md §5.2):** eingebautes Modul **`Kiste`** (Lieferkiste des Projekts) mit `text`, `zeilen`, `gibts`, `liste` –
  nur lesend (Schreiben bleibt Vorratskammer), Inhalt = alle Dateien außer `pruefung/` (auch `.pizza`, `pizza.json`, Bilder), Texte wie
  in der Sammlung (normalisiert), „kein Text“ nach Endung, `liste` nach Bytefolge sortiert. In der `brigade` erlaubt. Im pkarton als
  Datensegment – ein EXE enthält damit die Quelltexte lesbar (Hinweis im EXE-Dialog und in der Doku).
- **Verworfen:** Dateisystem-API (nativ-only, widerspricht K-082).
- **Betroffen:** SPEC §11, §11.2; `PizzaLang.BUILTINS` + `Kiste`; Interpreter, Laufzeit, Editor-Wörter, Doku. **Status:** umgesetzt
  (Abnahme PZ, 2026-10-25) – Interpreter PD2 ✅ (`std/kiste.js`, a19, Ordner-Fall `projekt-kiste`; U-80), Laufzeit/Host PA2 ✅ (`laufzeit/src/kiste.rs`,
  passives Datensegment; U-75), Doku ✅ (PB3: Kapitel „Projekte und Dateien“ in `10-sprache.js` mit Mehrdatei-Block).

### K-147 Teigling-Format v1: Decoder-Rechenwege, Ganzzahl-Mipmaps, Kopf, Bildpaket-Nummern, Abtastung
- **Entscheidung (PROJEKTE.md §5.3, §5.5):** Format „Teigling“ v1 (Magie `TEIGLING`, Version 1, Pixelformat 0 = RGBA8 unkomprimiert,
  255 = Fehler mit Code 1 kein Bild / 2 zu groß und `u32`-Größen, Stufen 1 … 12, SHA-256 der Quelle im Kopf). Decoder deterministisch,
  **nur Ganzzahlen**, keine Farbverwaltung: PNG (alle Farbtypen, 1–16 bit, alle Filter, `tRNS`; kein Adam7/APNG, CRC geprüft), JPEG
  (Baseline + progressiv, islow-IDCT nach libjpeg, Chroma durch Wiederholen, YCbCr-Festkommatabellen nach libjpeg, Restart-Marker; kein
  arithmetisch/12 bit/CMYK; EXIF-Drehung ignoriert). Mipmaps bis 1 × 1, 2 × 2-Block **alpha-gewichtet** in Ganzzahlen, in sRGB-Werten.
  Kern: Export `bildchen_teigling(ptr, len)` prüft nur den Kopf; Kern-Fehlercodes **61** (kein lesbares Bild) / **62** (zu groß);
  Bildpaket additiv: Abschnitt **`TEXTUR = 5`**, 2D `flach_art` **`TEXTURBILD = 6`**, 3D `INST3D.textur` **Bit 17** = eigene Textur
  (Bits 0–15 = Textur-ID). Glut: vergrößern nächster Nachbar, verkleinern trilinear. GPU-Kompression (BC7/ASTC/ETC2) später als neues
  Pixelformat, ohne Sprachänderung.
- **Betroffen:** neues `herd/teigling`, `herd/kern`, `herd/glut*`, HERD.md §12.1 (Nummern reserviert), `herd/README.md` (PD1).
  **Status:** umgesetzt – PD1 ✅ (Decoder, Mipmaps, Format, goldene Teiglinge nativ = Wasm, Kern-Export mit Kopfprüfung,
  Codes 61/62, `TEXTUR`/`TEXTURBILD`/Bit 17; Rechenwege und Festlegungen in `herd/README.md` §11), PD3 ✅ (Glut-Abtastung:
  Größenklassen-Arrays mit den Teigling-Stufen als Mip-Ebenen, vormultipliziert hochgeladen, λ aus den Ableitungen, ≤ 1/16 nächster
  Nachbar, sonst trilinear je Stufe auf das Bildrechteck geklemmt; `herd/README.md` §9, PROJEKTE §11 „Präzisierungen aus PD3“).
- **Festlegungen der Umsetzung (PD1, wo das Konzept offen war):** JPEG-Ergebnis = libjpeg-turbo `JDCT_ISLOW` +
  `do_fancy_upsampling = FALSE` (gegen Pillow/libjpeg-turbo geprüft: 4:4:4 und Grau bitgleich); beschädigte JPEG-Daten wie libjpeg
  (fehlende Bits = 0, abgeschnittene Datei wird zu Ende dekodiert); Farbraum wie `default_decompress_parms` (ohne JFIF: Adobe-
  Transform 0 oder Kennungen `R G B` = RGB-JPEG → nicht unterstützt); PNG: `IEND` Pflicht, unbekannter kritischer Abschnitt,
  Palettenindex außerhalb und APNG (`acTL`) → kein lesbares Bild; Quelle > 2 MiB → Code 1; ungültiger Teigling-Kopf im Kern →
  Code 61; Kern-Fehlertexte 61/62 ohne Pfad (die Anbindung setzt `<pfad> ` davor); Mipmaps bei ungerader Größe ohne die letzte
  Spalte/Zeile, bei Größe 1 wiederholt; `TEXTURBILD` gilt auch für `Rahmen` (Neuntel in Pixeln der Textur).

### K-148 Herd-Ausbau: Stufenplan und Verträglichkeit (HERD.md §12)
- **Frage:** Wie wachsen Kern und Komponenten über v1 hinaus (H-K0 … H-K14), ohne bestehende Programme, Tests und Bilder zu brechen?
- **Entscheidung:** Registry nur hinten anhängen (vor der Testzeile `Probe`), Typnummern in Merge-Reihenfolge (nächste freie Position
  beim Rebase; HERD.md §12.2 nur Reihenfolge-Vorschlag, vergebene Nummern in §11.1; Position = Typnummer = Systemreihenfolge, für immer); der Szenen-Hash enthält die Zahl der Arten nicht. Neue Felder an bestehenden Komponenten nur als
  **Nachtragsfeld** (K-149). Bildpaket nur additiv (`VERSION` bleibt 1, neue Abschnitte/Arten nur, wenn die neue Komponente benutzt wird).
  Eine geänderte `.herd-erwartet`, ein geänderter `herdErwartet`-Block oder ein geändertes Referenzbild eines bestehenden Falls ist eine
  Regression. Komponenten-Literale schreiben `..Art::LEER`, damit neue Eigenschaften von `Art` keine Komponenten-Datei ändern.
  **Status:** fest (eingeführt mit H-K0).

### K-149 Herd: Feldtypen `teil-liste`/`zahl-liste`, Lesefelder, Nachtragsfelder, Nachlauf (H-K0)
- **Frage:** Kollider-Ereignisse, Keyframes, Vielecke, Kachelkarten und UI brauchen Listen von Teilen bzw. Zahlen, Felder, die nur das
  System schreibt, und Systeme, die nach Physik und Folgekamera laufen – ohne für jede Komponente die Sprache anzufassen.
- **Entscheidung:** Zwei Feldtypen hinten an `FELDTYPEN`: `teil-liste` (Nummer 11, Blech aus Teilen, `TypAnanas: <Name>.<feld> braucht ein Blech
  aus Teilen, nicht …`) und `zahl-liste` (12, Blech aus Zahlen, `… braucht ein Blech aus Zahlen, nicht …`); Standard leer, Einfügereihenfolge,
  höchstens 65 536 Einträge (`LaufzeitAnanas: <Name>.<feld> darf höchstens 65536 Einträge haben, nicht <n>.`, Code 33). `teil-liste`: jedes
  Teil muss beim Setzen leben (sonst `Teil 7 ist schon entfernt.` bzw. `Teil 7 gibt es nicht.`), Doppelte erlaubt; **entfernte Teile fallen
  beim Lesen heraus** (nur in der Ausgabe – der gespeicherte Zustand und der Szenen-Hash ändern sich beim Lesen nicht; die Anzahl über
  `hole_zahl` zählt nur lebende). `zahl-liste`: f64, NaN erlaubt (im Hash kanonisch), `min`/`max` des Felds gelten je Eintrag. ABI:
  `teil-liste` über `setze_liste`/`hole_liste`, neu `setze_zahlen(komp, feld, ptr, n)` und `hole_zahlen(komp, feld, ptr, kap)` (f64 LE,
  Retry K-013). **Lesefeld** (Schema `"lesen": true`): Getter wie immer; Setter `setze<Feld>`, `setze("feld", …)` und Konstruktor-Argument →
  `LaufzeitAnanas: <Name>.<feld> kann man nur lesen.` (Code 32, Text im Kern) – auch vor einem Typfehler (`melde_typfehler` meldet an einem
  Lesefeld diesen Fehler), damit alle Motoren gleich melden; die Editor-Vervollständigung bietet keinen Setter an. **Nachtragsfeld**
  (`"nachtrag": true`): für die Sprache ein normales Feld; der Szenen-Hash überspringt es, solange sein Wert **bitgleich** dem Standard ist
  (Zahl: Bits, also −0 ≠ 0; Text; Farbe: RGBA und Text wie gesetzt; Listen: leer), sonst Marke + Feldname + Wert. **Nachlauf**
  (`Art.nachlauf`, wie Unity `LateUpdate`): je Takt nach **allen** Takt-Systemen, in Typnummer-Reihenfolge; `system` im Schema ist wahr bei
  Takt oder Nachlauf. Die Schlüssel `lesen`/`nachtrag` stehen im Schema nur, wenn gesetzt (v1-Felder unverändert).
- **Nachweis:** `cargo test` (Kern: `tests::hk0`, Skript: `tests/probe.herd` mit Feature `probe`), `tests/herd/szenen/listen.herd` in
  `node herd/test-kern.js` (nativ = `kern.wasm`); Sprachtests folgen mit den ersten Nutzern (`herd-zahl-liste.*` in H-K4, `herd-teil-liste.*`
  und Lesefeld-Fehler in H-K6), weil `Probe` nicht in `kern.wasm` steckt. **Status:** fest.
### K-150 Herd: `Fuehler` – Kollider mit Ereignissen als Zustand je Takt (H-K6; Nachtrag `Wucht` mit H-K7)
- **Frage:** Wie meldet Herd Berührungen (Unity `OnTriggerEnter/Exit`), ohne Rückrufe aus Systemen in die Laufzeit (die kommen erst mit
  H-K13) und bitgleich in allen Motoren?
- **Entscheidung:** Komponente `Fuehler` (beide Räume), System im **Nachlauf** (K-149): nach allen Takt-Systemen des Takts schreibt sie die
  Lesefelder `beruehrt` (alle überlappenden Fühler-Teile, nach ID), `betreten` (neu gegenüber dem Vortakt), `verlassen` (weggefallen),
  `anzahl`; das Programm liest sie im nächsten Takt wie die Eingabe. Paar = beide Teile mit angehängtem Fühler, gleicher Raum, sichtbar,
  mit Form, Masken **beidseitig** (`maske` 32 Bit, `gruppe` 1 … 32 = Bit `gruppe − 1`). Vortakt = die gespeicherte `beruehrt`-Liste selbst
  (kein eigener Puffer); entfernte Teile fallen daraus heraus und erscheinen daher nicht in `verlassen`; eine verborgene Zahl `fuer` merkt das
  Teil der Listen – nach `kopie()` oder Umhängen gilt der Vortakt als leer (alles Berührte ist `betreten`). Formen `auto` (Hülle wie
  `trifft`), `kreis`/`kugel`, `rechteck`/`kasten`, Maße 0 = aus der Hülle, Versatz im Raum des Teils; **v1-Grenze:** alles in Weltlage
  achsenparallel (gedrehte Rechtecke/Kästen umschlossen), Ränder zählen. Der Fühler selbst hat keine Hülle für `trifft` (dessen Ergebnis
  bleibt für alle Programme gleich). Gemeinsame Kollisionssuche (für `Wucht`): Kandidaten, Breitphase Sweep-and-Prune nach
  `ordnungs_bits(min x)` + Teil-ID (in bis zu 64 waagerechten Streifen, je Paar genau einmal im Streifen des größeren min-y; NaN-Kästen nie), Engphase `komponenten::trifft` (aus `abi.rs` dorthin verschoben, neu `Huelle::Kugel`); nur
  f64-Vergleiche, Abstände ohne Wurzel, Ausgabe nach (kleinere ID, größere ID). `ausloeser: nein` = fest für H-K7, in H-K6 ohne Wirkung.
  Typnummer: nächste freie Registry-Position beim Merge (Koordinator-Entscheidung statt der Tabelle HERD.md §12.2).
- **Nachweis:** `cargo test` (`tests::hk6`: drei Takte betreten/verlassen, Masken, Raum, unsichtbar, entfernt, Kopie, Formen 2D/3D, Breitphase
  = Brute Force), `tests/herd/szenen/fuehler.herd` in `node herd/test-kern.js` (N = 200/1 000/10 000, nativ = `kern.wasm`), Fälle
  `herd-fuehler.*`, `herd-teil-liste.*` (Sprachtest für `teil-liste` und Lesefelder aus K-149), Beispiel `muenzen.pizza`. **Status:** fest.
- **Nachtrag H-K7 (`Wucht`, 2D-Physik):** Typnummer 20 (nach `Blick`/`Leine` aus H-K1), Takt-System (vor dem Fühler-Nachlauf: Fühler sehen die Lage nach
  der Physik), `braucht: Fuehler`. Felder `art` dynamisch|kinematisch|fest, `masse` 1 (≥ 0.001 – „> 0“ ist mit dem inklusiven Schema-`min`
  so ausgedrückt), `tempoX`/`tempoY`, `schwerkraft` **0** (Standard wie `Partikel`; Doku empfiehlt 1200), `daempfung` 0, `abprall` 0,
  `reibung` 0.2, Einmal-Stoß `stossX`/`stossY` (Δtempo = stoss / masse im nächsten Takt, danach 0; ohne Wirkung bei kinematisch/fest),
  Lesefeld `amBoden` (Kontakt im letzten Takt, dessen Normale den Körper nach oben drückt: y-Anteil < −0,5, y zeigt nach unten).
  Kontakte nur zwischen Fühlern mit `ausloeser: nein`; ein solcher Fühler **ohne** Wucht ist ein fester Körper (abprall 0, reibung 0.2);
  Auslöser-Fühler stoßen nicht (melden aber weiter). Formen: Kreis und achsenparalleles Rechteck aus dem Fühler (gedrehte umschlossen),
  **keine Drehdynamik**, kein Schlafen, **kein Durchtunnel-Schutz** (Doku: Tempo je Takt < halbe Ausdehnung, Wände dick).
  Ablauf je Takt: Kräfte (semi-implizites Euler) → Kontakte an der Lage zu Beginn des Takts (`fuehler::sammle_wenn` + `breitphase`,
  Engphase `wucht::kontakt` mit Normale und Tiefe) → Warmstart mit den Impulsen desselben Paars aus dem Vortakt (verborgene
  Puffer-Spalte `kontakte` beim dynamischen Körper mit der kleineren ID) → **feste 4 Iterationen Impuls** (aufsummiert, ≥ 0; Abprall
  = größerer Wert beider, erst ab 40 Pixel/s Annäherung; Reibung Coulomb mit √(reibung_a · reibung_b)) → Weg = tempo · dt → **feste 4
  Iterationen Positionskorrektur** (50 % der Überlappung über 0,05 px je Iteration, nach 1 / masse; die Korrektur bremst je Achse höchstens
  das Tempo, gegen das sie schiebt, bis 0 – beschleunigt nie, so ruhen Haufen und tiefe Überlappungen schleudern nicht). Beide
  Durchgänge laufen abwechselnd vorwärts und rückwärts durch die nach (kleinere ID, größere ID) sortierte Liste (Druck wandert in beide
  Richtungen, egal in welcher Reihenfolge die Teile entstanden sind). Lage über die Eltern-Matrix zurückgerechnet (Kinder dürfen
  Wucht haben). Nur f64, `libm::sqrt`/`libm::pow`, keine HashMap. Erprobte Alternativen (verworfen): Impulse ohne Positionskorrektur
  sacken im Stapel durch; rein positionsbasiert (tempo = Weg / dt) brodelt ein großer Haufen.
  **Nachweis:** `tests::hk7` (8: Schema/Fehler, Fallhöhe = geschlossene Form, Stapel aus 10 Kisten ruht, Abprall/Reibung, Stoß,
  Auslöser/fest/kinematisch, 500 Kugeln in einer Schüssel kommen zur Ruhe, Normalen), `tests/herd/szenen/wucht.herd` in
  `node herd/test-kern.js` (N = 120/500/2 000, nativ = `kern.wasm`), Fall `herd-wucht.*`, Beispiel `teigkugeln.pizza`.
- **Nachtrag H-K10 (`Fliesen`, feste Kacheln):** Kacheln, deren Nummer in `Fliesen.fest` steht, hängt `wucht.rs` je Takt als weitere feste
  Körper (`Koerper::FEST`, inv_masse 0, abprall 0, reibung 0.2) in den Löser – nur für **dynamische** Körper (kinematische fahren durch),
  nur unter deren Hülle (`fliesen::fenster`: Hülle über die Inverse der Raster-Matrix ins Raster, `libm::floor`), Kacheln als **Gruppe 1**
  mit voller Maske (ein Körper ohne Bit 0 in `maske` fällt durch). Kontakte in `wucht::kachel_kontakt`: nur die **offenen** Seiten
  einer Kachel (keine feste Nachbarkachel in dieser Weltrichtung) und nur die, auf deren Seite der Kachelmitte die Körpermitte liegt,
  dürfen schieben – an Fugen zwischen Kacheln entstehen so keine Kontakte quer zur Fläche (keine „Geisterkanten“ beim Gleiten über den
  Boden oder Fallen an einer Wand), und eine innere Kachel drückt nie quer durch eine Wand. Gedrehte Raster: Kacheln achsenparallel
  umschlossen, alle Seiten offen (v1-Grenze wie oben). Reihenfolge: nach den Fühler-Kontakten, sortiert nach (Körper-ID, Fliesen-ID,
  Zeile, Spalte); Warmstart-Schlüssel −(Fliesen-ID · 2²¹ + Kachelindex + 1), kollidiert nie mit einer Teil-ID. Kacheln erscheinen nicht in
  `Fuehler.beruehrt`. Ohne feste Kacheln bleibt der Löser bitgleich. **Nachweis:** `tests::hk10` (Gleiten über Fugen mit tempoY = 0
  und amBoden in jedem Takt, Fall an einer Kachelwand ohne Haken, Stapel ruht, Maske ohne Gruppe 1, ohne feste Kacheln bitgleich),
  `fliesen.herd` in `node herd/test-kern.js`, Fall `herd-fliesen.*`, Beispiel `huepfwelt.pizza`.
- **Nachtrag (`Wucht`, bündige feste Teile):** Für Rechteck-Körper gilt die Seite eines festen Rechtecks oder einer festen Kachel
  als verdeckt, wenn ein festes Rechteck eines anderen Teils außen bündig anschließt und die ganze berührte Strecke überdeckt (auf
  0.05 genau). Eine verdeckte Seite schiebt nicht; es gilt die nächste Seite der anderen Achse, ist auch die verdeckt, gibt es
  keinen Kontakt. Das ist dieselbe Regel wie innerhalb eines Rasters, jetzt über Teile hinweg. Ohne solche Nachbarn rechnet der
  Takt bitgleich wie vorher; echte Stufen halten weiter auf.

### K-151 Herd: Maus im Kern und UI-Bausteine `Taster`, `Leiste`, `Regler`, `Tafel` (H-K12)
- **Frage:** Wie kommen Schaltflächen, Füllbalken, Schieberegler und Tafeln (Unity uGUI mit EventSystem) in den Herd, bitgleich in
  Interpreter, Wasm und nativem Host und gleich im Playground-Vorschaufenster wie im nativen Fenster – ohne bestehende Hashes zu ändern?
- **Entscheidung:** Neuer Kern-Export **`eingabe(maus_x f64, maus_y f64, knoepfe i32) → i32`** (HOST-ABI §2, additiv in v2; keine Welt →
  Fehler Code 3; nicht endliche Maus bzw. Knöpfe außerhalb 0 … 7 lassen den alten Wert stehen). Alle drei Motoren rufen ihn in **jedem** Takt
  vor `fn()` mit dem Eingabezustand aus §18.3 (dieselbe Quelle wie `herd.mausX()`); die Fenster (winit, Render-Worker/`zeichner.js`)
  liefern Maus und Knöpfe schon gleich (inkl. kurzer Klicks innerhalb eines Bilds) – keine Fenster- oder UI-Änderung. Der Kern hält den
  Eingabezustand in `Welt::eingabe` (Maus, Knöpfe, Knöpfe des Vortakts – übernommen am Ende von `Welt::takt`, damit mehrere Takte
  eines Ereignisses nur im ersten eine Kante sehen –, oberstes Ziel, gefangenes Ziel, losgelassenes Ziel, Griff); er ist **nicht im
  Szenen-Hash** und wirkt nur über Lesefelder. **Trefferregel:** oberstes Ziel = höchste `ebene`, dann höchste Teil-ID (wie gezeichnet);
  Ziele: sichtbare `Taster` (nur `aktiv`), `Regler`, `Tafel` (die `Leiste` ist nur Anzeige); `ebene ≥ festAb` des aktiven Blicks prüft in
  Spielfeld-, sonst in Weltkoordinaten (Umkehrung der Sicht-Matrix); geprüft im lokalen Rechteck (Umkehrung der Welt-Matrix, also
  gedreht/skaliert), Ränder zählen, nur f64-Grundrechenarten. **Fangen:** Drücken der linken Taste fängt das getroffene Ziel, Loslassen
  gibt es frei (rechte/mittlere Taste zählen nicht). Ablauf im **Nachlauf** (K-149): `Taster` (kleinste Typnummer der vier) macht den
  gemeinsamen Durchgang (Treffer, Fangen, Freigeben) und schreibt `drueber` (oberstes Ziel, kein anderes gefangen), `gedrueckt`
  (gefangen, gehalten – auch außerhalb), `geklickt` (über dem gefangenen Taster losgelassen, ein Takt); `Regler` setzt, solange gefangen,
  `wert` aus der waagerechten Mauslage (Anteil geklemmt, `bis < von` rückwärts) und `geaendert`; `Tafel` mit `ziehbar` folgt der Maus
  (Verschiebung im Raum der Eltern), ihr Inhalt sind die Kinder. `Blick` bekommt die Lesefelder `mausX`/`mausY` (Nachtragsfelder) = Maus
  unter **seiner** Sicht; sie werden **beim Lesen** berechnet (neuer `Art`-Haken `lies`) und nie in die Spalte geschrieben – sonst wären
  sie ab dem ersten Takt ungleich dem Standard und änderten die Hashes bestehender Blick-Programme. Bildbeiträge nur aus vorhandenen
  2D-Arten (`RECHTECK`, `KREIS`, `GLYPHE`): kein Bildpaket-, keine Glut-Änderung. **Name `Taster` statt `Knopf`** (Plan §12.4): `Knopf`
  ist eine Theke-Klasse (THEKE.md); beide Namen in einem Sprachraum hätten Typprüfung, `neu`, Importgruppen und Editor je nach Programm
  umdeuten müssen. Typnummern in Merge-Reihenfolge: 27 `Taster`, 28 `Leiste`, 29 `Regler`, 30 `Tafel` (nach Himmelszelt 26).
- **Nachweis:** `cargo test` (`tests::hk12`: Schema/Typnummern/Lesefelder, Maus nicht im Hash, Blick-Maus in Weltkoordinaten,
  Klick-Ablauf mit Wegziehen und rechter Taste, Trefferregel Ebene/ID/Tafel/Leiste, gedreht/skaliert/HUD, Regler, Tafel mit skalierten
  Eltern, Bildbeiträge), `tests/herd/szenen/ui.herd` in `node herd/test-kern.js` (klein und N = 2 000, nativ = `kern.wasm`), Fälle
  `herd-taster.*`, `herd-regler.*` (Maus aus `.ereignisse`), Differenz-Korpus `herd-ui-maus` (Interpreter = Wasm = Host), Beispiel
  `konfigurator.pizza`, E2E `14-herd-playground` (Klick im Vorschaufenster über den Render-Worker). **Status:** fest.

### K-152 Herd: `Kniff` – erbbare Basisklasse, Ablauf je Takt, keine Kopie (H-K13)
- **Frage:** Wie bekommen eigene pizza-Klassen Spiellogik an Teile (Unity MonoBehaviour: `Start`, `Update`, `OnTriggerEnter/Exit`,
  `onClick`, `OnDestroy`), bitgleich in Interpreter, Wasm und nativem Host, ohne den Kern um pizza-Objekte zu erweitern?
- **Entscheidung:** Eingebaute Klasse **`Kniff`** – Ausnahme zu P0010 (alle anderen Herd-Klassen bleiben unerbbar), Rohling (`neu Kniff()`
  → RohlingAnanas), eine eigene Klasse `Kniff` hat Vorrang; Laufzeitklasse 16 im Wasm (eigene Klassen ab 17, IR.md §1). Methoden: `teil()`
  und die leeren, überschreibbaren Rückrufe `start`, `takt`, `beimBetreten(Teil)`, `beimVerlassen(Teil)`, `beimKlick`, `beimEntfernen`;
  unqualifiziert in der Klasse nach den eigenen Methoden und vor globalen Namen (Compiler: dafür nie `direkt`). Anhängen mit `teil.mit(k)`,
  Lösen mit `teil.ohne(k)`, Liste `teil.kniffe()` (Teil-Methode `kniffe` steht in `TEIL_METHODEN` des Kerns, damit keine Komponente so
  heißen kann). Der **Kern kennt keine Kniffe**: Registrierung und Rückrufe leben in den Laufzeiten (`site/js/pizza/herd/kniff.js`,
  `laufzeit/src/herd.rs` Abschnitt Kniff, Zustand im Füllplatz `Obj.kniff` – die Objektgröße bleibt 48 Bytes); einzige Kern-Änderung ist
  das Lesefeld `teil_hole(teil, 19)` = ruht (abgeleitet, nicht im Hash). **Ablauf** nach Systemen und Nachlauf jedes Takts: Teile nach
  aufsteigender ID, ruhende ausgelassen, Schnappschuss zu Beginn der Phase; je Kniff in Anhängereihenfolge `start` (einmal je Kniff) →
  `beimBetreten`/`beimVerlassen` je Eintrag aus `Fuehler.betreten`/`verlassen` desselben Teils → `beimKlick` bei `Taster.geklickt` →
  `takt`; vor jedem Rückruf „hängt noch an diesem Teil“. Ereignisse kommen aus den Lesefeldern von H-K6/H-K12 (der Plan nannte `Knopf`, seit
  K-151 heißt er `Taster`). Nur überschriebene Rückrufe werden gerufen (keine Schritte für leere). **Ruhe (H-K8/H-K9):** ruhende Teile
  bekommen **keine** Rückrufe (auch kein `start`) – ihre Fühler-Listen sind eingefroren und würden sonst dieselben Ereignisse wieder melden.
  `gedrueckt`/`losgelassen`/`klick` des Herds gelten in der Kniff-Phase wie in `fn`; `herd.schliesse()` in einem Kniff beendet die Phase
  ohne Bild; Ananas verlassen `backe` wie aus `fn`. **`beimEntfernen`** läuft nach dem Lösen (in `ohne(k)` bzw. nach `entferne()` des Teils
  oder eines Vorfahren, betroffene Kniffe nach Teil-ID), `teil()` ist dann `karton` – so gibt es keine Wiedereintritte in ein halb
  entferntes Teil. **`kopie()` kopiert keine Kniffe** (Muster: Fabrikfunktion). In `brigade`-Stücken wie alle Herd-Methoden KüchenAnanas.
- **Nachweis:** Kern `tests::hk13` (Lesefeld RUHT), Fälle `herd-kniff`, `herd-kniff-ereignisse` (Fühler + Taster mit Maus),
  `herd-kniff-ananas`, Differenz-Korpus `herd-kniff-kueche` (auch Köche/Chaos), Prüfstand a18, Beispiel `herd/kniffe`. **Status:** fest.
- **Nachtrag (entfernte Teile):** Vor `beimBetreten`/`beimVerlassen` fällt ein inzwischen entferntes Teil aus der Liste. Eine
  Ananas in `beimEntfernen` hält die übrigen `beimEntfernen` desselben `entferne()` nicht auf; die erste fliegt danach. Panik,
  Schrittlimit und Budget brechen sofort ab.

### K-153 Importgruppe `klang`: Synthese bitgleich, `.klang-erwartet`, Wiedergabewege, Stumm-Rückfall (H-K14, ergänzt K-135)
- **Frage:** Wie bekommt pizza Ton (Unity AudioSource/AudioClip) – für Spiele mit Regen, Schritten, Neonsummen und räumlichem Klang –, ohne
  die Bitgleichheit Interpreter = Wasm = nativ aufzugeben, ohne neue Systembibliotheken als Link-Zwang (K-130) und ohne Ton in Tests?
- **Entscheidung:** Klänge werden **erzeugt**, nicht geladen (Dateien `Klang.laden` erst mit PROJEKTE – später): eingebaute Klasse
  **`Klang`** (unveränderliche Ressource; `Klang.ton/rauschen/stille/noten`, Formen `huelle/tiefpass/hochpass/verstaerke/mische/dann/
  wiederhole/nahtlos` liefern je einen neuen Klang) und **`Spur`** (`k.spiele(…)`: `stoppe`, `laeuft`, Lautstärke/Tonhöhe/Panorama,
  `setzeLage`/`setzeReichweite` für Raum, `beimEnde`) – Sprache SPEC §18.8. Die Synthese macht die neue Crate **`herd/klang`** (`no_std`
  + `libm`, f64, keine FMA): **PCM 48 kHz, mono, i16 LE**; dieselbe Crate nativ im Host und als `site/js/herd/klang.wasm` (Interpreter,
  Wasm-Programme über Modul `klang`, Browser) – Golden-Datei `herd/klang/golden.txt` (cargo test) = `node herd/test-klang.js` (Wasm).
  **Bitgleich** sind die PCM-Bytes (FNV-1a-64, im Ereignis als `klang`) und die Ereignisfolge `{ typ: "klang", art: "spiele"|"setze"|
  "stoppe", … }` (feste Schlüsselreihenfolge); **nicht** das Hörbare (Mischen, Raum, Gerät, Latenz). Zeit nur simuliert: mit Herd
  Bildzeit, sonst `Uhr.jetzt()`; `laeuft()` und `beimEnde` (nur in `backe`, nach den Kniffen, Rückruf-Rahmen aus H-K13) daraus. Bei offenem
  Herd-Fenster sammeln sich die Ereignisse bis zum nächsten Bild (ein Klang startet mit dem Bild seines Takts). Neuer Testdateityp
  **`.klang-erwartet`** bzw. `pruefung/klang-erwartet` (JSON-Lines ohne `typ`, kanonisch wie `.herd-erwartet`), in run-tests, test:wasm,
  Differenz (alle Ereignisse), Host und E2E. Der Hörer ist die Kamera: die Wiedergaben lesen sie aus dem SZENE-Block jedes Bildpakets
  (kein Ereignis, kein Kern-Umbau); Raumformel `herd_klang::raum` (Browser-Spiegel in `ui/src/klang.js`).
- **Wiedergabewege:** Browser WebAudio (AudioBufferSource → Tiefpass → Gain → StereoPanner), AudioContext erst mit der ersten Nutzeraktion
  (Autoplay; vorher Gespieltes entfällt still, laufende Schleifen setzen ein), Stummschalter im Kopf des Vorschaufensters (gemerkt),
  automatisierte Browser (`navigator.webdriver`) immer stumm. Nativ Windows `waveOut` (winmm.dll zur Laufzeit geladen – einfacher als
  WASAPI-COM ohne Crates, gleiche Wirkung), Linux ALSA `libasound.so.2` per `dlopen` (keine NEEDED-Bibliothek); fehlt das Gerät:
  „Kein Ton: … – das Programm läuft stumm weiter.“, kein Abbruch. Nie ein Gerät im JSON-Modus, mit `--ui-ereignisse`, `--herd-bilder`
  oder `PIZZA_KLANG=0`; `--klang-datei=x.wav` mischt in eine Datei (mit Herd im Takt der Bilder: je Takt 800 Frames). Am Programmende
  klingen Spuren ohne Schleife aus (höchstens 10 s, auch im Browser), Schleifen enden; „Abbrechen“ im Playground ist sofort still.
  Gestoppte Spuren blenden kurz aus (kein Knacken). Ist die Seite verdeckt (anderer Reiter, andere App, Bildschirm aus), hält ein
  Herd-Programm im Browser an – keine Takte, kein Ton – und läuft danach an derselben Stelle weiter, ohne nachzuholen.
- **Erzeuger fehlt:** `PizzaFehler HOST: Der Klang-Erzeuger fehlt (klang.wasm).`, Exit 2 vor dem Start (wie K-128). Gruppe `klang`:
  Modul `klang` (= Exporte von `klang.wasm`) und `pizza.klang_kern/klang_schreibe/klang_lies/klang_senden` (HOST-ABI §2, additiv in v2);
  in Klonen der Küchenbrigade Trap, die Laufzeit wirft vorher `KüchenAnanas: Den Klang gibt es nur in der Hauptküche.`.
- **Nachweis:** `cargo test -p herd-klang` (Golden, Texte, Noten, Grenzen, Raum), `node herd/test-klang.js` (nativ = Wasm),
  `node herd/baue.js --pruefe`, Fälle `klang-ton`, `klang-spur`, `klang-herd`, `klang-ananas`, `tests/wasm/klang.js`, Host
  `tests/klang.rs` + Mischer-Tests, E2E (Ereignisse = `klang-erwartet`, Wiedergabe über `OfflineAudioContext`), Beispiele
  `herd/klavier` und die Klangkulisse von `herd/neon-napoli`. **Status:** fest.

### K-154 Ortszeit: `Uhr.zone()` (Versatz der Zeitzone zu UTC)
- **Frage:** `Uhr.echt()` ist Weltzeit (UTC). Eine Uhr, die richtig geht (Herd-Beispiel Pizza-Uhr), braucht die Ortszeit des Nutzers
  samt Sommerzeit – in allen Motoren gleich und in Tests deterministisch. (K-138 … K-147 sind für PROJEKTE, K-148 … K-153 für HERD-Stufen
  reserviert.)
- **Entscheidung:** `Uhr.zone()` → `Dauer` = Ortszeit − UTC zum aktuellen Zeitpunkt (`Uhr.echt()`), positiv östlich von Greenwich,
  negativ westlich (SPEC §14.11: Dauer darf negativ sein, Textform `-5h`) – keine Zahl in Minuten, damit `Uhr.echt() + Uhr.zone()`
  direkt die Ortszeit ist. Auflösung **ganze Minuten** (alle heutigen Zeitzonen; nativ liefert Windows Minuten, Linux Sekunden → gerundet).
  Werte: `optionen.zone` gesetzt → dieser Wert (ms, gerundet wie `echtzeit`) · sonst `optionen.echtzeit` gesetzt → `0ms` (alle
  bestehenden Testläufe mit fester Wanduhr bleiben deterministisch) · sonst die Zeitzone des Systems.
- **Motoren (Browser = nativ):** Interpreter `UHR_M.zone` (`-new Date(t).getTimezoneOffset()`); Wasm: Name `zone` = 220, Import
  `zone_ms() -> f64` in Gruppe `echtzeit` (Compiler fordert die Gruppe bei `echt` **oder** `zone` an); JS-Host und Klone (koch.js)
  `zoneMs(zone, echtzeit)`; nativer Host `src/ortszeit.rs` (Windows `GetSystemTime` + `SystemTimeToTzSpecificLocalTime` über kernel32,
  Unix `localtime_r` → `tm_gmtoff`, keine Crates), Testoption `--zone=N`. Klon-Instanzen der Küchenbrigade wie die Hauptinstanz.
- **Tests/Werkzeuge:** Manifest-/Doku-/Prüfstand-Feld `zone` neben `echtzeit` (run-tests `laufFelder`, Differenz-Korpus, `host/test.js`,
  `tests/herd/erwartet.js` → `tests/herd/bild.js --echtzeit/--zone`); E2E 05/07 reichen `echtzeit`/`zone` über `window.__laufUhr` an den
  Worker. Fälle `tests/faelle/k154-uhr-zone*`, Prüfstand a13, Doku-Block (Referenz Uhr). Pizza-Uhr: Manifest `echtzeit`
  1782893310250 (2026-07-01 08:08:30.250 UTC) + `zone` 7200000 → 10:08:30 Ortszeit wie zuvor. **Status:** fest.

### K-155 Herd: Mausfang (Pointer Lock), relative Mausbewegung, Mausrad, Modifikatortasten
- **Frage:** Ego-Steuerung (Neon-Napoli) geht mit `mausX`/`mausY` nur durch Ziehen und endet am Fensterrand; Rennen ließ sich nur an
  Großbuchstaben erkennen (Umschalt wurde nicht gemeldet, und im Browser blieb `W` nach „Umschalt vor `w` loslassen“ hängen).
- **Entscheidung (neue Eingabeart, HERD.md §9-Ausnahme; Kern unverändert):** `takt` trägt zusätzlich `bewegung` `[dx, dy]` und `rad`
  (Summen seit dem vorigen Ereignis, fehlt/ungültig → 0) und `gefangen` (Zustand, fehlt → unverändert). Sprache: `mausFangen(an = ja)`
  → Herd, `mausGefangen()`, `mausDX()`, `mausDY()`, `mausrad()` (nur im ersten Takt eines Ereignisses ≠ 0). `mausFangen` ist ein
  **Wunsch**: Ereignis `herd`/`mausfang` (`an`) bei Wechsel; der Renderer fängt beim nächsten Klick ins Bild, weil der Browser
  Pointer Lock nur aus einer Nutzergeste erlaubt – nativ gleich (Browser = nativ). Der fangende Klick kommt wie jeder Klick an
  (`mausGefangen()` ist dort noch `nein` – Spiele schießen also nur gefangen; scheitert der Fang, bleibt Ziehen möglich); Esc gibt
  frei und geht nicht ans Programm. Herd-Tastennamen ergänzt um `Umschalt`, `Strg`, `Alt` (die Theke-`Tastatur` bleibt bei K-110); Loslassen nach
  physischer Taste auch im Browser. Einheit der Bewegung: Pixel des Zeigers (Browser `movementX/Y`, mit `unadjustedMovement`, wo
  möglich; nativ gefangen `DeviceEvent::MouseMotion`, sonst Zeigerweg in logischen Pixeln). Rad in Rasten (Browser `deltaY` / 100 bei
  Pixeln, / 3 bei Zeilen; nativ Zeilen bzw. Pixel / 100), positiv = zum Nutzer hin.
- **Nicht im Kern:** UI-Bausteine und `Blick.mausX` brauchen nur die absolute Maus; `eingabe(maus_x, maus_y, knoepfe)` und alle
  Szenen-Hashes bleiben, ohne Mausfang ändert sich an keinem bestehenden Ereignis etwas (Felder fehlen dann).
- **Betroffen:** SPEC §18.3, HERD.md §4/§5/§7, Interpreter (`site/js/pizza/herd/`), Laufzeit (`laufzeit/src/herd.rs`, 35 Herd-Namen),
  Seite (`ui/src/herd.js`: Pointer Lock, `pointerlockchange`, Rad, `e.code`-Zuordnung), Zeichner (`site/js/herd/zeichner.js`), Host
  (`host/src/herd_fenster.rs`: `CursorGrabMode::Locked`, sonst `Confined`, Zeiger aus, `device_event`), Editor-Wörter, Fälle
  `tests/faelle/herd-mausfang`, Korpus `herd-mausfang-blick`, Prüfstand a18, Doku `herd-eingabe`, E2E 14. **Status:** fest.

### K-162 Herd: 3D-Physik `Schwung`, Fühler-Formen `kapsel`/`netz`, gemeinsame 3D-Kollision (H-K17)
- **Frage:** Wie bekommt 3D eine Physik wie Unity `Rigidbody` mit Box-, Sphere-, Capsule-, Mesh- und Terrain-Collider, deterministisch
  (nativ = Wasm = Interpreter), ohne neue Sprache und ohne Bildpaket-Änderung?
- **Entscheidung (Kern-only, HERD.md §13.3 H-K17):** eigene Komponente **`Schwung`** (3D, braucht `Fuehler`, Typnummer 32 in
  Merge-Reihenfolge) neben `Wucht` statt einer gemeinsamen; Felder wie im Plan, **Schwerkraft-Standard 0** (wie `Wucht`; Doku empfiehlt
  9.81), `reibung` 0.5, `drehdaempfung` 0.05, Lesefelder `amBoden`, `ruht`. Kollider bleiben `Fuehler`: neue Wahl-Werte **`kapsel`**
  (y-Achse des Teils, `radius`, `hoehe` gesamt) und **`netz`** (nur fest: Dreiecke der `Koerper`-Form, einseitig mit der Vorderseite,
  bzw. das Höhenraster des `Gelaende`; an einem beweglichen Körper der Quader um das Netz) – hinten angehängt, Hash-neutral; der
  Fehlertext für unbekannte Formen nennt sie mit (`herd-fuehler.erwartet` und `tests::hk6` angepasst). Für die Physik sind Kasten und
  Kapsel **gedreht**, fehlende Maße kommen aus der lokalen Hülle des `Koerper`/`Gelaende`; Auslöser-Meldungen bleiben achsenparallel
  (K-150). Gemeinsame Kollision in **`kollision3d.rs`** (Formen, Engphase, Hüllen-Baum je Netz-Ressource – einmal gebaut, Cache
  `Ressourcen::baeume` nach ID, nicht im Hash –, Gelände analytisch über das Dreieck unter jedem Probepunkt, genau wie das gezeichnete
  Netz; öffentliche Höhenabfrage `gelaende::hoehe`); H-K20/H-K25/H-K28 erweitern es nur additiv.
- **Löser:** Breitphase `fuehler::breitphase` auf den um den Kontaktrand (0.01) vergrößerten Kästen; Engphase Kugel/Kapsel
  geschlossen, Kasten–Kasten über 15 Trennachsen (Flächen vor Kanten mit Toleranz wie Box2D) und bis zu 4 Punkten aus der geschnittenen
  Gegenfläche; **spekulative Kontakte** bis 0.01 vor der Berührung (Annäherung bis zur Berührung frei) – ruhende Kontakte flackern nicht.
  Kontakte nach (kleinere ID, größere ID, Merkmal); **Warmstart nach Ort** (nächster Punkt desselben Paars im Körperrahmen des Halters,
  ≤ 0.05) statt nach Merkmal, weil Merkmale bei kleinsten Drehungen wechseln (Ecke → Schnittpunkt) und ein einseitiger Warmstart Türme
  umwirft. Feste **8 Impuls-Iterationen** je Kontaktfläche (Normale ≥ 0, zwei Reibungsrichtungen Coulomb √(μa · μb), dann die
  **Drehung der Fläche**: Kippen um die Tangenten bis Ausdehnung × Normalimpuls, Bohren mit μ – ein Einzelpunkt dreht frei, Kugeln
  rollen ohne Rollwiderstand), **4 Iterationen Positionskorrektur** (über 0.005 Spiel zu 20 %, linearisiert mit denselben Hebeln, Weg
  vor dem Bremsen festgelegt; sie bremst das Tempo nur, beschleunigt nie), abwechselnd vorwärts/rückwärts; semi-implizites Euler,
  Trägheit analytisch (Kugel, Quader, Kapsel aus Zylinder + Halbkugeln), Drehung intern als Quaternion f64 (verborgene Spalten),
  geschrieben als `drehung`/`neigung`/`rollen`; setzt das Programm Lage oder Drehung (Vergleich mit den zuletzt geschriebenen Bits),
  übernimmt Schwung sie. **Schlafen:** Inseln (dynamische Körper mit überlappenden Kästen) ruhen nach 30 Takten unter 0.05 Einheiten/s
  und 2°/s ganz oder gar nicht; Wecken durch einen wachen Inselnachbarn, Stoß, gesetztes Tempo, gesetzte Lage, bewegten kinematischen
  Nachbarn oder einen fehlenden Kontaktpartner. Nur `libm` (`sqrt`, `atan2`, `asin`, `pow`), keine `HashMap`, Reihenfolgen nach ID/Index.
- **Grenzen (Doku):** kein Durchtunnel-Schutz, keine Gelenke/Federn, keine Kreiselkräfte, Netz-Kollider einseitig und nur fest, Box
  gegen Netz-Kanten nur über Ecken, Drehung unter gedrehten Eltern mit ungleichem Maßstab angenähert; Verschiebt das Programm einen
  festen Körper unter Schläfern, wecken sie erst bei einem Stoß.
- **Messung (B12; B11 hat Regen in Merge-Reihenfolge):** siehe `bench/herd/ERGEBNISSE.md` (500 Kisten in Türmen, Ziel Takt ≤ 2 ms nativ).
- **Betroffen:** neu `herd/kern/src/kollision3d.rs`, `komponenten/schwung.rs`; `fuehler.rs` (Formen), `gelaende.rs` (`punkt`, `hoehe`),
  `formen.rs` (`dreiecke`), `ressourcen.rs` (Cache-Feld), `mod.rs`/`lib.rs` (Anhängestellen), `kern.wasm`/`schema.json`; Szene
  `schwung.herd`, Fall `herd-schwung`, Beispiel `kistenturm`, SPEC §18.6, Doku `herd-ausbau`, `herd/README.md` §2/§7, B12. Kein Bildpaket, keine
  Glut, kein Interpreter/Laufzeit/Host. Nachtrag Auftrieb (H-K28) unten. **Status:** fest.
- **Nachtrag Auftrieb (H-K28, K-169):** `Schwung.auftrieb` (Nachtragsfeld 0 … 2, **vor** den verborgenen Spalten eingefügt – öffentliche
  Felder müssen vor ihnen stehen; ihre Indizes rücken um eins, gehasht werden sie wie bisher) = Anteil der Gewichtskraft (`masse` ·
  `schwerkraft`) bei voller Eintauchung. Nach dem Bau der Formen misst der Takt an **5 Punkten** (`kollision3d::auftrieb_punkte`: Mitte
  und vier in der waagerechten Ebene der Form, mit ihr gedreht; Netz/Gelände nie) die Eintauchtiefe d = clamp((h − (y − e)) / 2e, 0, 1)
  gegen den Wasserspiegel `wasser::hoehe` (Gerstner, f64, `libm`); je Punkt ein Kraftstoß auftrieb · schwerkraft · d / 5 · dt am Punkt
  (Drehimpuls über die Welt-Trägheit), danach Strömungsdämpfung Tempo und Drehtempo · e^(−3 · Anteil · dt). Ein Körper über Wasser
  mit Auftrieb schläft nicht (sonst bliebe er mitten im Pendeln stehen). Ohne `Wasser` oder ohne Auftrieb rechnet der Takt bitgleich
  wie vorher (`tests::hk28::ohne_wasser_bitgleich`).
- **Nachtrag (`Schwung`, Stapel, bewegte Körper, Schläfer):**
  - Kasten–Kasten behält alle Punkte der geschnittenen Gegenfläche (bis zu 8 statt 4); Punkte näher als 0.05 (bei kleinen Kästen
    ein Viertel der kleinsten halben Seite) fallen zusammen. Die Auswahl von 4 Punkten ließ verdrehte Stapel einsinken. Die
    Bild-Prüfsummen von `kistenturm` und `hafen` sind deshalb neu.
  - Einen kinematischen Körper, den etwas anderes als sein `tempo` bewegt (Programm, `Gleiten`, `Ablauf`, Eltern-Teil), rechnet
    der Löser vom alten Ort aus mit dem Tempo dieses Wegs, bis 0.5 Einheiten bzw. 0.25 Bogenmaß je Takt; darüber ist es ein Sprung
    ohne Tempo, der nur weckt. Die Felder `tempo*` bleiben unberührt. Ohne eigenes Tempo schreibt Schwung die Lage eines
    kinematischen Körpers nicht mehr zurück.
  - Hat ein Eltern-Teil den dynamischen Körper im selben Takt schon mitgenommen (Kiste am Lift selbst oder mit ihm im selben
    fahrenden Raum), zählt gegen ihn nur, was der kinematische Körper ihm voraus hat. Sonst führe die Kiste doppelt so schnell wie
    der Lift und rutschte herunter; so bleibt sie liegen und schläft weiter.
  - Schläfer wachen zusätzlich bei geänderter `schwerkraft` auf und wenn das Paar mit einem Kontaktpartner nicht mehr besteht
    (entfernt, weggesetzt, durch Masken ausgeschlossen). Die Grenze „fester Körper unter Schläfern verschoben“ gilt nur noch,
    solange sie sich weiter berühren.
  - Die Drehung eines Körpers folgt aus seinen Winkeln und den Achsen der Eltern, als Umkehrung des Zurückschreibens: er dreht mit
    dem Eltern-Teil mit, `haenge` lässt seine Winkel stehen, negative Größen spiegeln nur das Bild.
  - Was ein Körper starr trägt, stößt nicht an ihn: Träger eines Fühlers ist das nächste Teil (es selbst oder ein Vorfahre) mit
    dynamischem `Schwung` oder `Figur`. Dasselbe gilt für `Figur` (K-165). Nicht jedes Vorfahren-Paar entfällt: eine dynamische
    Kiste an einem festen Podest liegt weiter auf ihm.

### K-160 Herd: Schatten für Punkt- und Spotlichter, Sonnen-Kaskaden, Schatten-Budget (H-K18)
- **Frage:** Wie werfen Punktlichter und Spots Schatten, ohne Cube-Maps (WebGL2), ohne neue Textureinheit im knappen Haupt-Layout
  (wgpu-GL: 16 je Pipeline-Layout über alle Stufen) und ohne bestehende Pakete, Hashes oder Referenzbilder zu ändern?
- **Entscheidung:** Opt-in je Licht über Nachtragsfelder `schattenGuete` (aus/grob/mittel/fein = 256/512/1024 Texel je Würfelseite
  bzw. Kegel), `schattenWeich` (0 … 4, Zeltfilter-Schritt; 1 = v1-Filter, auch Sonne), `kaskaden` (1 … 4, Sonne; 1 = v1) und
  `schattenWeite` (Sonne; 0 = wie v1). **Budget:** höchstens 8 Werfer je Bild, Auswahl im Kern: `schatten` an, Stärke/Reichweite > 0,
  Kugel im Sichtkörper, Reihenfolge (Abstand Kamera – Lichtrand, Teil-ID). Punktlicht = 6 Kacheln (Würfelseite nach der größten Achse,
  keine Cube-Map), Spot ≤ 60° = 1 Kachel. **Eine** Schatten-Tiefentextur (Array aus Schichten 2048²) an der bisherigen Bindung 2:
  Sonne bzw. Kaskaden in den ersten Schichten, dahinter 4 Atlas-Seiten (= 4096² Texel); Packen im Kern in Morton-Reihenfolge nach (Güte
  absteigend, Auswahl), was nicht passt, wirft still keinen Schatten. Matrizen und Plätze im Uniform-Block SCHATTENLICHTER (Abschnitt 20,
  Bindung 18), Platz eines Lichts in Bits 16 … 19 seines LICHTER-Zelleneintrags, Werfer je Ansicht als Instanz-Kopien (`zug` 4 `ANSICHT`).
  Kaskaden: praktische Teilung λ = 0,75, Kugel um die Scheibe (Radius auf 1/16), Mitte texelweise gerastet. Kein Schatten-Cache für
  ruhende Lichter (später). Kein Schatten von Punktlichtern im Spiegeldurchgang (Nachtrag mit H-K21).
- **Bindungs-Planung (berichtigt H-K15):** Haupt-Layout heute 11/16 Texturen, 6/12 Uniform-Blöcke; danach H-K24 +1 (Verdeckung),
  H-K23b +1 (Gelenk-Palette, gleicher Pool für Vertex und Fragment), H-K28 im eigenen Layout `wasser`, H-K21/H-K26/H-K27 ohne Einheit
  → 13/16 am Ende des Plans; Konsolidierungen für den Notfall in `herd/README.md` §9.
- **Determinismus:** Auswahl, Packen, Matrizen in f64 mit `libm` (`tan`, `pow`, `sqrt`, `ceil`, `floor`), Reihenfolgen nach
  `ordnungs_bits` + ID; nativ = `kern.wasm` (`schatten.herd`). Pixel K-129.
- **Betroffen:** `herd/kern/src/komponenten/licht.rs`, `lichter.rs`, `paket.rs`, `tests.rs` (`hk18`); Glut `licht.wgsl`, `schatten.wgsl`,
  `funken.wgsl` (Index-Maske), `herd/glut/src/lib.rs`, `glut-web`; SPEC §18.6, HERD.md §11.1/§13, `herd/README.md` §2/§4/§9, Doku
  `herd-ausbau`, Referenzbilder `3d-punktschatten`/`3d-kaskaden`, Beispiel `laternengasse`, B13. **Status:** fest.
- **Nachtrag H-K21 (Spiegelbild vollständig):** `Stimmung.spiegelGuete` (`einfach|voll`, Nachtragsfeld; STIMMUNG `spiegel.w`).
  `einfach` bleibt wie bisher (Paket, Hash, `3d-spiegel` und alle Bilder gleich). `voll`: der Kern schreibt hinter LICHTER den Abschnitt
  **LICHTER_SPIEGEL (21)** – eine zweite Zellen-Tabelle für die Ansicht × Spiegelmatrix über dieselbe Lichterliste (Versätze absolut
  hinter der ersten Tabelle, Kopf `frei.x` = Basiswort; passt sie nicht in 1024 × 2048 Wörter, Anzahl 0 → 8 Lichter aus SZENE); Körper,
  Teilchen, Lichter und die Schattenwahl (≤ 8 Werfer wie oben) nehmen das gespiegelte Frustum dazu. Die Glut legt die Wörter in
  `zellen_t` hinter die von LICHTER und bindet den Kopf in der Spiegel-Bindegruppe an Bindung 14 – **keine** Textureinheit, kein
  Layout-Eintrag (Haupt-Layout bleibt 11/16). Spiegelbild in voller Größe (ohne MSAA) mit `DURCH` (Umlaufsinn gedreht) und
  3D-Teilchen, Schatten wie im Hauptdurchgang. Im Spiegeldurchgang zählt bei voll die echte Vorderseite (`front_facing` gedreht:
  der einfache Spiegel beleuchtete die Rückseiten – bleibt dort unverändert, damit seine Bilder gleich bleiben). **Eine Spiegelebene**
  für alles (**Entscheidung**): mehrere Höhen kosteten je Höhe einen vollen Durchgang; stattdessen spiegeln bei voll Flächen bis ±0,2
  voll (aus ab 0,45; einfach 0,05/0,3), und Oberseiten (Normale y > 0,5) unter h + 0,5 werden von unten gesehen verworfen – Pfützen auf
  Gehwegen (0,15) zeigen so die Szene dahinter statt das Innere der Platte; Restfehler: Versatz 2 · Höhenunterschied im Spiegelbild.
  Tests `tests::hk21`, Szene `spiegel.herd`, Referenzbild `3d-spiegel-voll`, Beispiel `regenplatz`; Neon-Napoli spiegelt voll.
- **Nachtrag H-K24 (Bildschirmraum: Verdeckung und Bildraum-Spiegelung):** `Stimmung` Nachtragsfelder `verdeckung` 0 (0 … 2),
  `verdeckungWeite` 0.5 (0.01 … 10), `bildspiegel` 0 (0 … 1); Abschnitt **BILDRAUM (22)**, 32 B, nur wenn `verdeckung` oder
  `bildspiegel` > 0 (STIMMUNG bleibt 80 B; ohne Nutzung Paket, Hash und alle Bilder gleich). **Ein Weg für alle Schnittstellen**
  (**Entscheidung**): eigener **Vorlauf** ohne MSAA über `FEST` (WebGL2 kann MSAA-Tiefe nicht abtasten) in Depth32Float, Normale
  oktaedrisch + Rauheit (Rgb10a2) und Glanz-Gewicht (Rgba8: Fresnel × Glätte² mit Metall-Albedo, SSR-Anteil) – im Haupt-Layout, ohne
  neuen Eintrag. **Verdeckung:** halbe Größe, 12 Abtastungen, Drehung aus dem Ganzzahl-Hash der Pixelstelle, zweimal 1D bilateral;
  wirkt nur auf das Umgebungslicht deckender Fragmente (Bindung 21, **+1 Einheit → Haupt-Layout 12/16**, mit dem vorhandenen
  Sampler 6; Block an 22). **Bildraum-Spiegelung:** HDR-Durchgang geteilt (Himmel + FEST → Farbstufen 5 → Strahlmarsch additiv → DURCH
  + Teilchen), 48 Schritte + 6 Halbierungen, Stufe nach Rauheit; der Beitrag ersetzt den Umgebungsglanz der Halbkugel, ein
  Fehltreffer (auch Bildrand, Rückseite) lässt Umgebung bzw. planare Spiegelung stehen. **Vorrang (Entscheidung):** auf der
  Spiegelebene von `spiegelung` (Höhenfenster wie dort) gilt nur die planare Spiegelung (kennt auch, was außerhalb des Bildes liegt;
  dort kein Strahlmarsch), SSR für senkrechte/schräge Flächen und glänzende Böden ohne planare Spiegelung; nur pbr-Beläge. Ohne
  Rgba16Float-HDR (WebGL2 ohne `EXT_color_buffer_float`) fällt nur SSR still aus. Eigenes Layout `bildraum` (9/16); Tiefe dort über einen
  Sampler „nächster Nachbar“ (unter WebGL2 hinge an der Einheit sonst der Vergleichs-Sampler der Schatten). Pipelines beim Anlegen
  vorab. Tests `tests::hk24`, Szene `bildraum.herd`, Referenzbilder `3d-verdeckung`/`3d-bildspiegel`, Beispiel `pizzakeller`, B16
  (WARP indikativ; die Entwickler-GPU misst der Nutzer).

### K-165 Herd: `Figur` (Figur-Steuerung) und `Strahl` (Strahl- und Höhenabfrage) (H-K20)
- **Frage:** Wie bekommt 3D eine Spielfigur wie Unity `CharacterController` und eine Abfrage wie `Physics.Raycast`, deterministisch
  (nativ = Wasm = Interpreter), ohne neue Sprache (Methoden mit Argumenten) und auf der Kollision aus H-K17?
- **Entscheidung (Kern-only, HERD.md §13.3 H-K20):** zwei Komponenten, Typnummern **33 `Figur`** (Takt nach `Schwung`) und **34 `Strahl`**
  (kein System) in Merge-Reihenfolge. **`Figur`:** Felder wie im Plan, **Schwerkraft-Standard 9.81** (anders als `Wucht`/`Schwung`: eine
  Figur ohne Schwerkraft ist kein sinnvoller Standard), `stufe` 0.3, `hang` 45°, `haut` 0.02, `schieben` 0, `mitfahren` ja; Lesefelder
  `amBoden`, `boden` (Teil; beim Lesen entfernt → `karton`), `bodenHoehe`, `bodenNormale*`, `tempo*` (tatsächlich, ohne Mitfahren),
  `anWand`, `anDecke`. Die Kapsel steht immer **aufrecht** (Achse Welt-y, wie Unity) – die Drehung des Teils bleibt frei für Blick und
  Körper. Das Programm gibt nur das **Wunschtempo**; Anfahren, Bremsen und Sprinten bleiben im Programm (Steuergefühl), die Figur macht
  daraus Bewegung mit Kollision. **Hindernisse:** alle 3D-Fühler mit `ausloeser: nein` einschließlich **dynamischer** `Schwung`-Körper
  (wie Unity; sonst liefe die Figur durch Kisten) – angeschoben werden diese nur mit `schieben` (Stoß je Sekunde Berührung, waagerecht);
  für `Schwung` ist die Figur ein fester Körper. **`Strahl`:** Lesefelder `getroffen`, `abstand`, `punkt*`, `normale*` **beim Lesen
  berechnet** (Haken `lies` aus H-K12, Spalten bleiben 0 → Szenen-Hash unverändert; HERD.md §13.1 Regel 6); Ziele nur Fühler-Formen
  (wie die Physik), nie das eigene Teil, Auslöser nur mit `ausloeser: ja`, Netz/Gelände einseitig, nur der Eintritt zählt; kein Treffer →
  `karton` und 0. Höhenabfrage = Strahl nach unten gegen ein Gelände mit `form: "netz"` (genau das gezeichnete Netz).
- **Verfahren `Figur`:** kein geschlossenes Kapsel-Wischen, sondern **Teilschritte** (≤ halber Radius, höchstens 16) mit je bis zu
  **4 Durchgängen Herausschieben** aus den Kontakten (`kollision3d::kontakte_genau`; was frühere Kontakte desselben Durchgangs schon
  behoben haben, zählt ab – zwei Bodenplatten an einer Fuge schieben nicht doppelt): Boden senkrecht (Normale ≤ `hang`), Decke entlang
  der Normale, Wand waagerecht (gleiten). **Kanten-Regel:** ein Kontakt bis `stufe` über dem Fuß mit Normale nach oben, hinter dem ein
  kurzer Strahl nach unten begehbare Fläche desselben Hindernisses findet, ist Boden – niedrige Stufen und Bordsteine nimmt die Kapsel
  wie eine Rampe, steile Hänge bleiben Wand. **Stufe** höher als der Radius: Hoch–Vor–Runter-Versuch, nur wenn eine Wand bis `stufe` über
  dem Fuß aufhielt; **Kleben** und das Runter der Stufe als senkrechtes Wischen durch Halbieren (bis 0.005 genau) – Treppe und Hang hinab
  ohne Abheben. Das Gelände zählt für die Figur **als Dreiecke** (nächster Punkt je Dreieck der Zellen unter der Kapsel), nicht nur über
  die Ebene unter dem Probepunkt wie bei `Schwung` (dort am Hangfuß plötzlich tiefe Überlappung → Ruckeln); `Schwung` bleibt unverändert.
  Mitfahren: Punkt im Raum des Bodens merken, im nächsten Takt durch dessen Welt-Matrix rechnen – jede Bewegung des Bodens zählt
  (kinematischer Schwung, Ablauf, Gleiten, Programm).
- **Zwischenergebnis `Strahl`:** neues Feld `Welt::stand` (Änderungszähler, nicht im Hash): jeder **schreibende** Kern-Aufruf zählt hoch
  (`Kern::w`), lesende nicht (`Kern::wl` für `hole_*`, `teil_hole`, `welt_hole`, `komp_von`/`komp_info`, `teil_kinder`/`teil_trifft`,
  `ressource_hole`); `Welt::abfragen` hält für einen Stand die Ziele (alle Fühler-Formen, einmal gebaut) und je `Strahl` das Ergebnis –
  mehrere Lesefelder eines Strahls kosten eine Abfrage, 1 000 Strahlen je Takt bauen die Ziele einmal. Die Ziele werden nicht nach Raum
  sortiert (linear mit Kasten-Vortest); erst bei vielen tausend Fühlern lohnte ein Baum.
- **Grenzen (Doku):** Tempo je Takt ≤ 8 Radien (Teilschritte), Drehung des Bodens dreht die Figur nicht mit, keine Kräfte von
  dynamischen Körpern auf die Figur, Fühler-Maße wachsen mit der Größe des Teils (ein auf 1.8 gestreckter Körper streckt auch die Kapsel).
- **Messung (B14):** siehe `bench/herd/ERGEBNISSE.md` (Ziele 100 Figuren ≤ 0,5 ms, 1 000 Strahlen ≤ 1 ms je Takt nativ).
- **Betroffen:** neu `komponenten/figur.rs`, `komponenten/strahl.rs`; `kollision3d.rs` additiv (Strahl gegen Kugel/Kapsel/Kasten/Netz/
  Gelände, `Raster::dreiecke_in`, `kontakte_genau`, `Ziel`/`ziele`/`aufrecht`/`strahl_ziele`); `welt.rs` (`stand`, `abfragen`), `abi.rs`
  (`w`/`wl`), `mod.rs` (Anhängestellen), `kern.wasm`/`schema.json`; Szene `figur.herd`, Fälle `herd-figur`/`herd-strahl`, Beispiel
  `parkour`, SPEC §18.6, Doku `herd-ausbau`, `herd/README.md` §2/§7, B14 (`bench/herd/mess-kern.js`, `herd/skript/tests/strahlen.rs`).
  Kein Bildpaket, keine Glut, kein Interpreter/Laufzeit/Host (Teil-Lesefelder laufen schon über `hole_zahl`). **Status:** fest.
### K-161 Herd: Modelle aus glTF – `Modell.laden`, `herd.modell`, `Etikett`/`finde`, Modellteig, Teigmenge (H-K16)
- **Frage:** Wie kommen fertige 3D-Modelle (Möbel, Lebensmittel, Figuren aus Blender oder CC0-Paketen) in den Herd, ohne das
  Bildpaket zu brechen, bitgleich in allen Motoren und sicher gegenüber fremden Dateien?
- **Entscheidung (HERD.md §13.3 H-K16):** nur **glTF 2.0** (`.glb`, `.gltf` mit Puffern `.bin` und Bildern als
  Projektdateien oder `data:`-URIs); FBX/OBJ über Umwandeln (Blender, `gltf-transform`). Untermenge: Dreiecke (Streifen/Fächer → Liste),
  Lage/Normale/UV0/Eckfarben, Häute und Animationen (für H-K23a/b mitgenommen), `KHR_mesh_quantization`, Sparse, `KHR_lights_punctual`,
  `KHR_materials_emissive_strength`; Draco/meshopt/KTX2 als Pflicht → Fehler, Morph-Ziele/`TEXCOORD_1`/Kameras/weitere Szenen entfallen.
  1 glTF-Meter = 1 Einheit, +y oben, Vorderseite +z.
- **Vorbacker statt Laufzeit-Parser:** `herd/teigling` liest das Modell einmal (eigener JSON-Leser, harte Grenzen vor jedem Anlegen,
  geprüfte Arithmetik, Fuzz-Tests) und schreibt einen **Modellteig** (`TEIGMODL` v1): Netze in `NETZ`-Ecken, Materialien als Faktoren,
  Bilder als eingebettete Teiglinge, Knoten mit TRS/Matrix als f32-Bits, Lichter, Häute, Folgen. Fehler-Modellteige tragen ihren Text
  (eine Stelle für alle Motoren). Rechnen nur mit + − × ÷ in f32 (Eckfarben über eine feste sRGB-Tabelle); Drehungen (Quaternion →
  `drehung`/`neigung`/`rollen`), Farben linear → sRGB und Lichter rechnet der Kern in f64 mit `libm`. Quellpaket für `.gltf`:
  `modell_braucht` nennt die Nachbardateien, deren Bytes kommen mit ins Paket; seine SHA-256 ist Kopf und Cache-Schlüssel (`modell/1`).
- **Sprache:** `Modell.laden(pfad)` (wie `Bildchen.laden`: gleicher Pfad = dasselbe Modell, Texte mit Pfad davor), `herd.modell(m, x, y, z)`
  → Wurzel mit einem Teil je Knoten (Tiefensuche → feste IDs), `Koerper` je Primitive, `Licht` aus Punkt/Spot; Beläge je Material
  **geteilt** unter einer ruhenden `Vorlage`; Komponente **`Etikett`** (`name`, verborgen Knotennummer) und Teil-Methode **`finde(name)`**;
  `m.namen()`, `m.folgen()`, `m.belaege()`, `m.breite()`/`hoehe()`/`tiefe()`. Kern-Codes 63 … 67, Modelle mit eigener ID (Bildpaket
  und `paket.rs` unverändert: Netze und Bilder sind normale `NETZ`-/`TEXTUR`-Ressourcen).
- **Teigmenge:** Modelle zählen mit (ein Budget für alles in Kern und GPU); eingebettete Bilder je Quelle einmal, auch gegenüber der
  gleichen Bilddatei – der Kern legt gleiche Modellbilder ebenso nur einmal an. Text mit Modellen: „Die Bilder und Modelle sind
  zusammen zu groß …“.
- **Dateien:** `.glb`, `.gltf`, `.bin` sind erlaubte Projektdateien (PROJEKTE §1.3, §5.10), alle binär (auch `.gltf`); Durchreiche prüft die
  Signatur (`glTF`-Magie bzw. JSON-Objekt), nginx/E2E-Server liefern `model/gltf-binary` bzw. `model/gltf+json`.
- **Nachtrag H-K26 (Belag-Karten):** `Belag` bekommt die Nachtragsfelder `normalKarte`, `normalStaerke` (1, 0 … 3.98),
  `stoffKarte` (R Verdeckung, G Rauheit, B Metall), `leuchtKarte`, `leuchtFarbe` (weiss), `schwelle` (0) und `beidseitig` (nein);
  Bildpaket-Abschnitt **KARTEN3D = 23** (16 B je Instanz, nur bei Nutzung), Zug-Merkmale `EINSEITIG` (Bit 16) und `GEDREHT`
  (Bit 17) an `FEST`/`DURCH`; keine neue Textureinheit (PD3-Klassen), Vertex-Attribut 13. **Entscheidungen:** (1) Karten nur am
  `Belag`, nicht am `Koerper`. (2) **Relief bleibt** die kompakte Karte (Normale x, y + Rauheit); `normalKarte` (x, y, z) hat Vorrang
  vor seiner Normale, die Rauheit der `stoffKarte` vor seiner Rauheit, `normalStaerke` wirkt auf beide. Modelle behalten das Relief
  aus dem Vorbacker (Normal- + Metall/Rauheit-Bild, Vorbacker unverändert) und bekommen zusätzlich `stoffKarte` (Verdeckung und
  Metall) und `leuchtKarte`. (3) Tangenten aus Ableitungen wie beim Relief (kein Format-Bruch, kein MikkTSpace). (4) `schwelle`
  macht den Körper deckend: der Kern teilt die Schwelle durch die Deckkraft der Farbe (glTF MASK: Farbe.a · Bild.a ≥ Schwelle) und
  schreibt Deckkraft 1; Farbe.a < Schwelle → nicht gezeichnet; im Schatten gilt dieselbe Schwelle. (5) **beidseitig:** Herd zeichnet
  3D seit v1 ohne Rückseiten-Culling (Rückseiten mit gedrehter Normale, Schatten beider Seiten). Ein Culling für alle hätte jedes
  Referenzbild geändert; darum sind nur **Beläge mit Karten** (ein Karten-Feld nicht Standard) einseitig wie glTF – sie kommen in
  eigene Züge mit Culling (`fest_ohne_hinten`/`fest_ohne_vorn`, auch im Vorlauf; gespiegelte Teile und der Spiegeldurchgang tauschen
  die Seite), `beidseitig` ja hebt das auf; Schatten werfen immer beide Seiten. (6) Modell-Abbildung: `emissiveTexture` →
  `leuchtKarte`, `leuchtFarbe` = `emissiveFactor`, `leuchten` 1, `strahlen` = Stärke (ohne Bild wie H-K16); MASK → `schwelle` =
  `alphaCutoff`; `doubleSided` → `beidseitig` nur an Belägen mit Karten (sonst ohne Wirkung – so bleiben Modelle ohne Karten,
  etwa die Kenney-Modelle der `pizzeria`, hash-gleich); Felder mit Standardwert werden nicht gesetzt. Der Fall `herd-modell`
  (`textur.gltf` mit allen Karten) ändert darum bewusst seine Hashes. Beispiel `werkstatt` (Poly Haven, CC0, 3,3 MB).
- **Betroffen:** HERD.md §4/§10/§11.1/§13.3, SPEC §2.1/§18.1/§18.4/§18.5/§18.6, PROJEKTE §1.3/§5.10, HOST-ABI §2, `herd/README.md`
  §2/§3/§7.1/§11.5, ARCHITEKTUR §1, Vorbacker, Kern, `kern-wasm`, Skript-Spieler, Interpreter, Laufzeit, Compiler, Host, Playground,
  Durchreiche, nginx, E2E-Server, Doku `herd-ausbau`, Beispiel `pizzeria`. **Status:** fest.
- **Nachtrag H-K23a (`Puppe`):** Animationen aus Modellen spielt die Komponente **`Puppe`** (36, 3D, Takt) an der Wurzel aus `herd.modell`: `folge`, `tempo`, `schleife`, `zeit` (setzen = springen), `laeuft`, `blende` 0.2, Lesefelder `dauer`/`fertig` (Ereignis im Takt des Endes). **Gelenke sind Teile** – die Puppe schreibt nur animierte Größen, Kanäle treffen ihr Teil über die Knotennummer am `Etikett` entlang der Modell-Hierarchie (Namen sind oft leer oder doppelt); das Modell erkennt sie an der Form eines `Koerper`. `STEP`/`LINEAR`, Drehung per Slerp mit `libm`, `CUBICSPLINE` linear über die Stützwerte; Überblenden linear, Größen nur einer Folge gegen die Ruhelage. Gehäutete Netze bleiben bis H-K23b starr. Ebenen/Masken, Clip-Ereignisse, Root Motion, IK später. Modellteig und `herd.modell` unverändert.
- **Nachtrag H-K23b (Haut):** keine neue Sprachfläche – ein `Koerper` mit Haut-Netz verformt sich nach seinen Gelenk-Teilen, **mit oder ohne Puppe** (**Entscheidung**: die Haut gilt, sobald das Netz eine hat; die Puppe ist nur ein Weg, Gelenke zu bewegen, das Programm darf sie auch selbst drehen). Gelenk-Teile findet derselbe Gang wie bei der Puppe (Knoten-Teil des Körpers → Modell-Wurzel → Hierarchie); fehlt eines (entfernt) oder wären es mehr als 65 536 Gelenke im Bild, bleibt der Körper starr. Der Kern rechnet je Bild `Welt(Körper)⁻¹ · Welt(Gelenk) · inverse Bindematrix` in f64 (nur + − × ÷, Inverse über Kofaktoren), im Paket f32. **Kein Format-Bruch:** Ressourcen-Abschnitt `HAUT` (24, je Netz einmal, Gelenke/Gewichte u16) und je Bild `GELENKE` (25, Palette), Zug-Merkmal `HAUT` (Bit 18), erste Palettenzeile in `ZUSATZ3D.merkmale` Bits 16–31 (frei; `vs_haut` nutzt alle 16 Vertex-Attribute); ohne Haut byte-gleich. Hülle fürs Culling konservativ aus den Gelenken, `trifft`/Fühler behalten die Ruhelage (**Entscheidung**). Glut: Palette RGBA32F an Bindung 23 im Haupt- und Schatten-Layout (Haupt 13/16, Schatten 7/16), Haut-Varianten aller Licht-, Vorlauf- und Schatten-Pipelines vorab; Vorbacker unverändert (las Häute schon seit H-K16).
- **Eckfarben mit Verlauf (`COLOR_0` ohne Grundfarb-Bild, SPEC §18.5):** Das Paletten-Bild ist für eine Farbe je Fläche gedacht.
  Ein Dreieck mit verschiedenen Eckfarben zeigt nur dann einen Verlauf, wenn in der Palette nichts Fremdes zwischen seinen Farben
  liegt; sonst bekommt es eigene Ecken in seiner linear gemittelten Farbe (bis 500 000 Ecken je Modell, danach bleibt es beim
  Verlauf). Neben bunten Eckfarben entfallen Normal-, Stoff- und Leucht-Bild, weil die UV der Palette gehören; der Mittelwert des
  Stoff-Bilds geht in Rauheit und Metall, der des Leucht-Bilds bleibt als 1 × 1-Bild (sonst leuchtete die Fläche in ihrer
  Grundfarbe). Rein weiße Eckfarben zählen als keine.
- **Karten und wiederholte Bilder aus Modellen**, die keine quadratischen Zweierpotenzen sind (bis 128 Pixel auch Rechtecke),
  bringt der Vorbacker auf passende Kanten (nächster Nachbar, höchstens ein Viertel mehr Bildpunkte). Für eigene Bilder am `Belag`
  bleibt es bei der dokumentierten Vorgabe.
- **Cache-Schlüssel der Modelle** ist jetzt `modell/1.2` (bisher `modell/1`): Die 2 ist der Stand des Vorbackers und steigt, wenn
  dieselbe Quelle bei gleichem Format einen anderen Teig ergibt.

### K-167 Herd: Funken-Aufprall – `kollision`, `aufprall`, `abprall` (H-K25)
- **Frage:** Wie treffen `Funken`-Teilchen eine Ebene oder die Welt (Unity: Collision-Modul, Sub-Emitter), ohne den Regen (`aufschlag`,
  `boden`, `spritzer` 0 … 16 als Zahl, Spritzer mit negativem `leben`) doppelt zu bauen, ohne Hashes bestehender Szenen zu ändern und bei
  20 000 Tropfen bezahlbar?
- **Entscheidung (Kern-only, HERD.md §13.3 H-K25):** drei **Nachtragsfelder** an `Funken` statt der Plan-Namen: **`kollision`** `keine`
  (Standard) | `boden` | `welt`, **`aufprall`** `vergehen` (Standard) | `abprallen` | `liegen`, **`abprall`** 0.3 (0 … 1). Die Ebene ist
  das vorhandene **`boden`** (kein `aufprallHoehe`), die Spritzer bleiben die vorhandenen **`spritzer`** (Anzahl je Aufprall, eingebaute
  kurze Teilchen; kein `spritzerAnzahl`, kein Spritzer-Emitter als Teil – ein eigener Sub-Emitter ist „später“). Standard `vergehen`
  (Plan: `abprallen`), weil Regen der Hauptfall ist und `kollision: "welt"` allein dann genügt; `aufschlag: ja` bleibt die alte,
  bitgleiche Kurzform für eine Ebene mit `vergehen` und gilt nur bei `kollision` keine.
- **Verfahren:** `kollision` keine → der alte Code läuft unverändert (Hashes, Regen-Referenzbild, Neon-Napoli bleiben gleich).
  `boden`: Ebene y = `boden` in Teilchen-Koordinaten, Treffpunkt auf der Ebene. `welt`: jedes Teilchen als **Strecke** von der Lage vor zur
  Lage nach seinem Schritt gegen die Ziele aus H-K20 (`kollision3d::ziele`, einmal je Takt, erst wenn ein Emitter sie braucht; Stand nach
  dem vorigen Takt, `Funken` 13 läuft vor `Schwung`/`Figur`), nur feste Formen: nicht Auslöser, nicht `Figur`, nicht dynamischer
  `Schwung`, nicht das eigene Teil; Netz/Gelände einseitig, Eintritt zählt (`kollision3d::strahl`). Bei `weltlage` nein Strecke in Welt,
  Normale über Mᵀ zurück. **Breitphase** `kollision3d::Gitter`: Kasten aller Wege des Emitters (Lagen ± (Tempo + g·DT)·DT), Ziele, die
  ihn berühren, in einem waagerechten Gitter (≤ 64 × 64, Zelle ≥ 2) mit größter Oberkante je Zelle – eine Strecke über der Oberkante
  kostet zwei Vergleiche; Gleichstand → kleinerer Ziel-Index (= kleinere Teil-ID), unabhängig von der Zelle.
- **Nach dem Aufprall:** `vergehen`; `abprallen` = Normalanteil × −`abprall` (unter 0,1 → 0, gleitet), Tangentialanteil bleibt, Lage 2 mm
  über dem Treffpunkt; `liegen` = 2 mm über dem Treffpunkt, Tempo 0, **negatives `alter`** im selben 8er-Satz (kein neues Feld, Format der
  Teilchen-Puffer bleibt), altert weiter, läuft nicht mit dem Volumen um; wird `kollision` wieder keine, fällt es weiter. Spritzer: je
  Aufprall mit Normaltempo ≥ 1 Einheit/s `spritzer` Stück im Kegel 50° um die Normale, Tempo 16 % des ganzen Aufpralltempos; höchstens
  **1 000 neue je Takt und Emitter**; Spritzer prallen nicht (vergehen beim Treffen).
- **Determinismus:** f64, `libm::sqrt`/`floor`, Teilchen in Index-Reihenfolge, Kern-Zufall des Emitters; nativ = `kern.wasm` = Interpreter
  (`aufprall.herd`, `herd-funken-aufprall`).
- **Messung (B15):** siehe `bench/herd/ERGEBNISSE.md` (Plan-Ziele B16: 20 000 gegen Ebene ≤ 0,5 ms, 10 000 gegen Gelände ≤ 2 ms je Takt
  nativ – beide erreicht).
- **Berichtigung (H-K20):** `strahl_kasten` bestimmt die Eintrittsseite jetzt nach der Strahlrichtung – bei einem Kasten der Dicke 0
  (Fühler an `Form.ebene()`) zeigte die Normale zuvor in die falsche Richtung (Strahl: `normaleY` −1 statt 1; Funken wären durch die
  Ebene geprallt). Für Kästen mit Dicke unverändert; keine bestehende Erwartung ändert sich.
- **Betroffen:** `komponenten/funken.rs`, `kollision3d.rs` additiv (`Gitter`) und die Berichtigung, `kern.wasm`/`schema.json`; Szene `aufprall.herd`, Fall
  `herd-funken-aufprall`, Beispiel `funkenschlag`, SPEC §18.6, Doku `herd-ausbau`, `herd/README.md` §7, B15. Kein Bildpaket
  (`TEILCHEN3D` unverändert), keine Glut, kein Interpreter/Laufzeit/Host. **Status:** fest.

### K-163 Klang: Klänge aus Dateien – `Klang.laden` (WAV, FLAC, OGG Vorbis), Klangteig, Klangmenge P0021 (H-K19a, H-K19b)
- **Frage:** Wie kommen Geräusche aus Dateien (Regen, Schritte, Stadt) in `Klang`, bitgleich in allen Motoren, sicher gegenüber fremden
  Dateien und ohne Kern oder GPU zu belasten?
- **Entscheidung (HERD.md §13.3 H-K19a):** zuerst **WAV** (RIFF/WAVE inkl. `WAVE_FORMAT_EXTENSIBLE`; PCM 8/16/24/32 Bit, Float 32 Bit)
  und **FLAC** (alle Teilrahmenarten, 4 … 24 Bit, Kanal-Dekorrelation, CRC-8/CRC-16 geprüft) – beide ganzzahlig dekodierbar; OGG Vorbis
  folgt mit H-K19b, Opus/MP3 später. 1 … 2 Kanäle, 8 000 … 96 000 Hz; **kein Umrechnen im Vorbacker** – die Rate bleibt, die
  Wiedergabe rechnet auf die Geräterate um (Hörbares ist nicht Teil der Bitgleichheit). Ergebnis i16; >16 Bit gerundet, Float mit
  fester Rundung (nur + − × ÷, keine FMA).
- **Vorbacker:** eigener WAV-/FLAC-Dekoder in `herd/teigling` (`no_std`, harte Grenzen vor jedem Anlegen: Quelle ≤ 16 MiB, Dauer ≤ 10
  Minuten, Klangteig ≤ 64 MiB, FLAC-Blöcke ≤ 65 535; geprüfte Arithmetik; Fuzz-Tests), Format **Klangteig** `TEIGKLNG` v1 (Kopf 64 B:
  Rate, Kanäle, Bits der Quelle, Frames, SHA-256 der Quelle; PCM i16 LE verschachtelt; Fehler-Klangteig mit fertigem Text), Cache-
  Schlüssel `klang/1`. FNV-1a-64 der PCM ist die `klang`-Kennung der Ereignisse wie bei der Synthese.
- **Sprache:** `Klang.laden(pfad)` (statisch, auch ohne Herd, gleicher Pfad → derselbe Klang) → `Klang` mit `spiele`/`dauer`. **Geladene
  Klänge formt der Erzeuger nicht** (`huelle` … `nahtlos` → LaufzeitAnanas „… geht nur mit erzeugten Klängen …“) – andere Rate und
  Kanäle; Lautstärke, Tonhöhe, Panorama und Raum macht die Spur, gemischt wird durch gleichzeitige Spuren. Geladene Klänge zählen nicht
  zu den 5 Minuten erzeugter Klänge.
- **Klangmenge:** eigene Grenze neben der Teigmenge (Klänge liegen weder im Kern noch auf der GPU): Summe der Klangteige verschiedener
  Quellen ≤ 64 MiB, sonst `PizzaFehler P0021: Die Klänge sind zusammen zu groß für den Ofen (… MB vorgebacken, höchstens 64 MB).` vor dem
  Start (Interpreter und Compiler, nach P0020).
- **ABI:** Erzeuger-Exporte `laden(pfad, teig)`, `rate(id)`, `kanaele(id)` (HOST-ABI §2, additiv); Kiste-Art 4 = Klangteig im
  Datensegment; Ereignisse unverändert – Rate und Kanäle gehen nur mit der PCM an die Wiedergabe.
- **Dateien:** `.wav`, `.flac` sind erlaubte Projektdateien (PROJEKTE §1.3, §5.11), binär; Durchreiche prüft die Signatur, nginx/E2E-Server
  liefern `audio/wav`/`audio/flac`. Playground: Vorschau mit Kennzahlen und Abspielknopf (Ton erst nach dem Klick).
- **Betroffen:** HERD.md §11.1/§13.1/§13.3/§13.4, SPEC §18.8, PROJEKTE §1.3/§5.11, HOST-ABI §2, `herd/README.md`, Vorbacker, Erzeuger,
  Interpreter, Laufzeit, Compiler, JS-Host, nativer Host (Mischer mit Ratenumrechnung, Stereo), Worker, Playground, CLI, Durchreiche,
  nginx, E2E-Server, Doku `herd-ausbau`, Beispiel `geraeuschkiste`. **Status:** fest.
- **Nachtrag H-K19b (OGG Vorbis):** `.ogg` ist erlaubte Projektdatei (Signatur `OggS`, binär, MIME `audio/ogg`). Eigener
  **Vorbis-I-Dekoder** im Vorbacker (`ogg.rs`, `vorbis.rs`, `mdct.rs`; Vorbild libvorbis 1.3/stb_vorbis, kein Fremd-Crate): erster
  logischer Ogg-Strom mit CRC, Codebücher, Floor 1, Residue 0/1/2, Kopplung, inverse MDCT über FFT, Fenster, Überlappung,
  Granulpositionen wie `vorbis_synthesis_blockin`. **Floor 0 und fremde Ogg-Inhalte** (Opus, FLAC-in-Ogg …) → Fehler-Klangteig Code 6
  „ist ein OGG in einem Format, das der Herd nicht kann (nur Vorbis I mit Floor 1, kein Opus).“; Code 1 heißt jetzt „ist kein lesbarer
  Klang (WAV, FLAC oder OGG).“ (Text im Teig; der Erzeuger-Rückfall `KEIN_KLANG` für Ungültiges ohne Teig sagte bis H-K22 noch
  „(WAV oder FLAC)“, mit H-K22 angeglichen – keine Laufzeit-Änderung in H-K19b). **Determinismus:** f32 nur mit + − × in fester Reihenfolge,
  keine FMA, Tabellen (Fenster, MDCT-Drehfaktoren) einmal je Datei aus `libm`, Floor-dB-Tafel als Bitmuster – bitgleich nativ =
  `teigling.wasm`; gegen libvorbis höchstens 1 LSB (≈ 0,1 % der Werte). Klangteig unverändert v1: Flag-Bit 2 = Quelle Vorbis (immer mit
  Bit 1 Float, Bits 32), Abtastwerte → i16 wie Float-WAV. **Grenzen:** Blockgrößen 64 … 8192, Codebücher zusammen ≤ 2²⁰ Einträge und
  ≤ 2²² VQ-Werte, Dimension ≤ 64, Floor 1 ≤ 65 Stützstellen (Code 6 bzw. 1); die Länge kennt Ogg erst am Ende – Dauer und 64 MB laufen
  mit wie beim FLAC mit unbekannter Länge. Keine neue Sprache, kein neuer Fehlercode, keine Laufzeit-Änderung (nur die Endungslisten in
  Interpreter, Compiler, CLI, Playground, Durchreiche, nginx).

### K-164 Herd: Raumklang `Schall`, Feldtyp `klang` (H-K22)
- **Frage:** Wie spielt ein Klang räumlich an einem Teil (Unity AudioSource), bitgleich in allen Motoren, ohne dass jedes Programm
  `setzeLage` je Bild nachführt – und wer hört?
- **Entscheidung (HERD.md §13.3 H-K22):** Komponente `Schall` (beide, Typ 37, Nachlauf) mit neuem Feldtyp **`klang`** (Nummer 13; im
  Kern die Klang-ID des Erzeugers, geprüft nur „ganz ≥ 0“, den Sprachtyp prüft die Laufzeit): `klang` karton, `lautstaerke` 1 (0 … 2),
  `schleife` ja, `spielt` ja, `nah` 1, `weite` 30, `tonhoehe` 1 (0.25 … 4); Lesefelder `pegel`, `panorama` (beim Lesen berechnet).
  **Hörer** = aktive Kamera mit der kleinsten Teil-ID (sonst die Standardsicht) bzw. in 2D die Mitte des aktiven Blicks oder des
  Spielfelds – kein Hörer-Baustein, kein Hall; Doppler: K-170.
- **Formel:** Abfall bis `nah` 1, ab `weite` 0, dazwischen `((weite − d) / (weite − nah))²`; Pegel = `lautstaerke` × Abfall; Panorama
  = `rechts · (q − h) / max(d, nah)` (innerhalb von `nah` weich zur Mitte), beide auf 1/1024 gerastet (`libm::floor`). In 2D zählen
  Spielfeld-Einheiten (Pixel), `weite` also passend größer wählen.
- **Klangbild:** neuer Kern-Export `klangbild(ptr, kap)` neben dem Bildpaket (nicht darin): `bild` vergleicht die laufenden Schalle
  (wach, `klang` ≠ 0, `spielt`) mit dem zuletzt gemeldeten Stand und legt je Schall `start`/`raum`/`stopp` ab (7 f64: Art,
  Komponente, Klang-ID, Pegel, Panorama, Tonhöhe, Schleife; nach Handle). Der gemeldete Stand liegt im Kern, **nicht** in der Welt –
  kein Einfluss auf Szenen-Hash und Bildpaket. `spielt` nein → ja (auch über mehrere Takte zwischen zwei Bildern) startet von vorn;
  anderer Klang = stopp + start; entferntes/gelöstes/ruhendes Teil = stopp; `schleife` gilt ab dem nächsten Start.
- **Laufzeiten** (Interpreter, Wasm-Laufzeit, gleiche Folge): nach `bild` und den Hashes, vor dem Senden der Klang-Ereignisse; je
  Start eine eigene Spur (gleiche Nummernfolge wie `spiele`) → `spiele`, je Änderung `{ art: "raum", spur, lautstaerke, tonhoehe,
  panorama }` (nur solange die Spur läuft – ein Klang ohne Schleife endet von selbst; **Entscheidung:** mit Tonhöhe, damit
  `setzeTonhoehe` am Schall wirkt), je Stopp `stoppe`. Die Wiedergaben (WebAudio, nativer Mischer) setzen nur Pegel, Tonhöhe und
  Panorama – Raum rechnet schon der Kern. Hörbares bleibt außerhalb der Bitgleichheit (K-153).
- **Betroffen:** HERD.md §11.1/§12.2/§13.1/§13.3/§13.4, SPEC §18.4/§18.6/§18.8, HOST-ABI §2, `herd/README.md` §2/§3, Kern (`schema.rs`,
  `abi.rs`, `komponenten/schall.rs`), `kern-wasm`, Szenen-Skript, Interpreter, Laufzeit, nativer Host (Bindung, Mischer), Playground-
  Wiedergabe, Doku `herd-ausbau`, Beispiel `brunnenplatz`. **Status:** fest.

### K-170 Herd: Doppler-Effekt – `Schall.doppler`

**Frage:** Ein Auto, das vorbeifährt, soll heran höher und hinweg tiefer klingen – aus der Bewegung, nicht aus der Aufnahme.

**Entscheidung:**
- Neues Feld `doppler` am `Schall` (Zahl 0 … 5, **Standard 0 = aus**): bestehende Programme klingen wie zuvor, und wer ihn nicht braucht, zahlt
  nichts. 1 ist die echte Formel mit 343 Einheiten/s, größere Werte übertreiben (wie `dopplerLevel` in Unity).
- Tonhöhe = `tonhoehe · (c + D·vh) / (c − D·vq)`; vq, vh sind die Anteile der Tempi von Quelle und Hörer auf der Verbindungslinie. Die Tempi
  kommen aus den Weltlagen zweier aufeinanderfolgender **Bilder** und den **Takten** dazwischen: es ist egal, was das Teil bewegt (`setzeLage`,
  `Ablauf`, `Schwung`, `Figur`, ein Elternteil), und Pausen oder verschieden viele Takte je Bild verfälschen nichts.
- Die Verbindungslinie gilt in der **Mitte des Wegs** zwischen den Bildern: bleibt der Abstand gleich (Verfolgerkamera am lenkenden Wagen, Kreis um
  den Hörer), ist die Verschiebung genau 0, nicht nur ungefähr. Ein **Kamerawechsel** ist kein Weg des Hörers (der letzte Faktor bleibt ein Bild lang
  stehen), ein an ein anderes Teil gehängter Schall fängt neu an, ein Bild ohne Takt verschiebt den Messpunkt nicht. Hinter `weite` (stumm) meldet
  der Doppler wie das Panorama nichts; übergelaufene Lagen sind stumm mit Faktor 1.
- Begrenzt: `D·v` auf ±c/2 (der Nenner bleibt positiv), das Ergebnis auf 0.25 … 4, gerastet auf 1/1024. Im ersten Bild und bei einem Sprung
  (über 170 Einheiten/s, z. B. `setzeLage` ans andere Ende) gibt es keine Verschiebung.
- Nur in 3D; in 2D sind die Einheiten Pixel, das Feld wirkt dort nicht.
- Die Lagen des letzten Bilds stehen im Klangbild des Kerns (nicht in der Welt): kein Einfluss auf Szenen-Hash oder Takt. Kein neues Ereignis und
  keine ABI-Änderung – die Tonhöhe steht schon im `raum`-Eintrag, alle Laufzeiten gleiten sie bereits an.

**Belege:** `tests::hk22::doppler_*`, Fälle `herd-doppler` und `herd-doppler-hoerer`, Szene `schall.herd`, Beispiel Neon-Napoli (`welt/verkehr.pizza`).

### K-168 Herd: `Wind` und `Streu` – Wiegen im Vertex-Shader, Streu-Instanzen als Ressource (H-K27)
- **Frage:** Wie bekommt Herd Gras im Wind und viel Kleinzeug (Unity Terrain-Details, WindZone, Instancing großer Mengen), ohne
  bestehende Pakete und Bilder zu ändern, ohne neue Textureinheit im vollen Haupt-Layout (13/16) und ohne neue Vertex-Attribute in den
  Haut-Shadern (16/16)?
- **Entscheidung (HERD.md §13.3 H-K27):** **`Wind`** (38; es gilt der wache mit der kleinsten Teil-ID) und **`Belag.wiegen`**
  (Nachtragsfeld 0 … 1) – rein sichtbar, Kollision und Hüllen unverändert. **`Streu`** (39) mit den Plan-Feldern, rein sichtbar (keine
  Hülle, kein `trifft`, kein Fühler), immer deckend (Ausschnitt über `schwelle`), Schatten nur von der Sonne (v1 bzw. Kaskaden, nicht in
  Punkt-/Spot-Kacheln), Material des Belags beim Bau eingebacken.
- **Abweichung vom Plan (Format der Streu-Instanzen):** Statt 32 B je Instanz und eines eigenen Streu-Shaders trägt die Ressource
  **`STREU`** (Abschnitt 26) fertige Instanzen im Paketformat INST3D + ZUSATZ3D + KARTEN3D (104 B, aufrechte Welt-Matrix). Damit laufen
  sie durch die vorhandenen Pipelines (`vs_licht`/`fs_licht`, Vorlauf, Spiegel, `vs_schatten`) – keine neue Pipeline, kein neues
  Vertex-Attribut, keine neue Bindung außer dem Block WIND; die Kosten (100 000 × 104 B ≈ 10 MB) fallen **einmal** je Stand an, je Bild
  nur die Läufe (Abschnitt **`STREU3D`** 27). Ein Neubau (Felder, Lage des Teils, Belag, Gelände) überschreibt die eigene Ressource
  (gleiche ID, neuer Stand; geteilte Ressourcen einer Kopie bleiben stehen) – v1-Ressourcen wachsen so nicht mit jedem Neubau.
- **Wind:** Block **`WIND`** (Abschnitt 28, 32 B, Bindung 24 im Haupt- und Schatten-Layout, nur Vertex): Richtung, Stärke, Böen,
  Phase der Welle und Böen-Versatz aus der Bildnummer (vom Kern in f64 auf 0 … 2π bzw. 0 … 256 gebracht – keine großen Zeiten im
  f32-Shader). `wiegen` reist in **ZUSATZ3D.merkmale Bits 2–7** (· 63) – das lesen `vs_licht`, `vs_haut` und `vs_schatten_haut` schon;
  `vs_schatten` bekommt ZUSATZ3D an Slot 3. Ausschlag in Windrichtung ∝ `wiegen` · `staerke` · h² (h = Höhe der Ecke über dem
  Netz-Ursprung in Welt-Maß, aus der Lage – kein Attribut), Welle aus der Weltlage der Instanz, Böen aus Wertrauschen (Ganzzahl-Hash,
  Zellen in Windrichtung mod 256 → nahtlos), Normalen bleiben. Gehäutete Netze wiegen mit (nach der Verformung).
- **Zellen, Läufe, Ausdünnung:** Zellen 8 × 8 Einheiten in der Fläche der Streu (zeilenweise), in jeder Zelle Ziehreihenfolge; je Bild
  Sichtkörper je Zelle (Hülle aus Lagen und Netz-Kasten × Größe) und Abstand der Zellmitte: ab ½ `sichtweite` das Anfangsstück
  round(n · (2 − 2d/`sichtweite`)), darüber nichts; aufeinanderfolgende Zellen werden ein Lauf = ein Draw-Call (Pufferversatz statt
  `base_instance`). Ausgedünnte Zellen sind je ein eigener Lauf.
- **Determinismus:** Punkte nur aus `partikel::zufall` (Saat `saat`, 0 = Teil-ID; immer fünf Zahlen je Punkt), Höhe und Hang über
  `gelaende::ebene` (Dreiecksebene wie `hoehe`, f64, `libm`), Instanz-Bytes im Ressourcen-Hash → nativ = `kern.wasm` = Interpreter
  (`streu.herd`, `herd-streu`). Der Wind ist reine Glut.
- **Messung (B20):** `streu.herd` N = 100 000 Halme: Kern je Bild 0,010 ms nativ / 0,028 ms Wasm (Median; Ziel ≤ 0,2 ms), Neubau
  ≈ 20 ms einmalig; Glut (WARP, 640 × 360) 46 Draw-Calls im ganzen Bild mit Sichtweite 60 (Ausdünnungsring), 12 ohne Sichtweite –
  `bench/herd/ERGEBNISSE.md`.
- **Betroffen:** neu `komponenten/wind.rs`, `streu.rs`; `belag.rs` (`wiegen`, `material`), `gelaende.rs` (`ebene`), `ressourcen.rs`
  (`streu`), `paket.rs` (STREU, STREU3D, WIND); Glut `lib.rs`, `licht.wgsl`, `schatten.wgsl`, `gemeinsam.wgsl`, `waechter.rs`,
  `glut-web`; Referenzbild `3d-streu`, Szene `streu.herd`, Fall `herd-streu`, `tests::hk27`, Beispiel `wiese`; SPEC §18.6,
  `herd/README.md` §2/§4/§9, Doku `herd-ausbau`, B20. Kein Interpreter/Laufzeit/Host. **Status:** fest.

### K-169 Herd: `Wasser` – Gerstner-Wellen, Brechung, Tiefe, Schaum, Spiegelung, Auftrieb (H-K28)
- **Frage:** Wie bekommt Herd Wasserflächen (Unity/HDRP Water) mit Wellen, Brechung, Tiefenfärbung, Schaum und Spiegelung, die im
  Browser (WebGPU und WebGL2) wie nativ aussehen, und Auftrieb in der deterministischen Physik – ohne das volle Haupt-Layout
  (13/16 Texturen) anzufassen und ohne bestehende Pakete und Bilder zu ändern?
- **Entscheidung (HERD.md §13.3 H-K28):** Komponente **`Wasser`** (40; kein System, keine Hülle; `Figur`/`Strahl` sehen es nicht,
  Schwimmen später; kein Pfützen-Objekt). Waagerechtes Rechteck um die **Weltlage** des Teils, Drehung und Maßstab zählen nicht.
  **Vier Gerstner-Wellen** mit fest gestreuten Richtungen (um die Richtung des geltenden `Wind`, sonst +x), Längen und Höhen als feste
  Anteile von `wellenLaenge`/`wellen`, Tiefwasser-Tempo √(g k) · `wellenTempo`, Querweite min(a, 0,15/k). **Dieselbe Formel** im Kern
  (f64, `libm`; Auftrieb über `Schwung.auftrieb` – Nachtrag K-162 – und Lesefeld `messHoehe` an `messX`/`messZ`, beim Lesen gerechnet,
  §13.1 Regel 6) und im Shader (f32). Die Phasen rechnet nur der Kern aus den Takten und rastet sie auf 1/65 536 Umdrehung – Kern
  und Glut rechnen aus denselben Zahlen, und f32 verliert auch nach Stunden nichts.
- **Bildpaket (additiv):** Abschnitt **`WASSER`** (29; Kopf 16 B mit nah/fern/Zeit, je Fläche 64 B, höchstens 8 sichtbare nach Teil-ID)
  und ein Zug **`zug::WASSER`** (5) zwischen FEST und DURCH – ohne Instanzen: das Raster (128 × 128 Zellen je Fläche) entsteht in der
  Glut aus `vertex_index`, je Fläche eine Instanz (ein Draw-Call für alle Flächen). Ohne `Wasser` byte-gleich.
- **Glut:** eigenes Layout **`wasser`** (3/16 Texturen, 2 Sampler, 4 Blöcke; Haupt-Layout unverändert 13/16): SZENE, HIMMELSZELT
  (Verlaufsfarben), STIMMUNG, Spiegelbild, Wasser-Block, Kopie der Szenenfarbe, Tiefe des Vorlaufs. Mit Stimmung teilt sich der
  HDR-Durchgang wie bei SSR: Himmel + FEST → Kopie des aufgelösten HDR-Bilds → Wasser → DURCH + Teilchen; die Tiefe liefert der
  Bildraum-Vorlauf (H-K24, läuft mit Wasser auch ohne BILDRAUM). **Spiegelung planar** (**Entscheidung**): eine Wasserfläche ist die
  Ebene, für die H-K21 gebaut ist (kennt auch, was außerhalb des Bildes liegt, kostet keinen Strahlmarsch, Laternen und Himmel
  spiegeln sich mit der Wellen-Normale verzerrt); SSR liefe vor dem Wasser und sähe es nicht. Ohne `Stimmung.spiegelung` (auf Höhe
  des Wassers) spiegelt der Himmel (Verlauf von Himmelszelt bzw. `herd.himmel`). Keine Lichter, keine Schatten im Wasser-Layout.
- **Rückfälle:** ohne Stimmung (sRGB-Ziel, keine kopierbare Szenenfarbe auf jeder Fläche) zeichnet das Wasser deckend im selben
  Durchgang (Farbe, Tiefenfarbe, Himmel, Glanz, Kamm-Schaum); WebGL2 ohne `EXT_color_buffer_float`: HDR-Ziel und Kopie in Rgba8 –
  Brechung, Tiefe, Schaum und Spiegelung bleiben.
- **Messung (B21):** `wasser.herd` N = 300 schwimmende Körper, 120 Takte: Takt 0,95 ms nativ / 1,08 ms Wasm (Schwung samt Auftrieb),
  Bild 0,05 / 0,09 ms – `bench/herd/ERGEBNISSE.md`; Glut nur auf WARP gemessen (keine echte GPU in dieser Stufe).
- **Betroffen:** neu `komponenten/wasser.rs`, Glut `shader/wasser.wgsl`; `schwung.rs` (`auftrieb`), `kollision3d.rs`
  (`auftrieb_punkte`), `wind.rs` (`richtung`), `paket.rs` (WASSER, Zug 5); Glut `lib.rs`, `waechter.rs`, `glut-web`; Referenzbild
  `3d-wasser`, Szene `wasser.herd`, Fall `herd-wasser`, `tests::hk28`, Beispiel `hafen`; SPEC §18.6, `herd/README.md` §2/§4/§9, Doku
  `herd-ausbau`, B21. Kein Interpreter/Laufzeit/Host. **Status:** fest.

### K-171 Klassen: Namensgleiche Geheimrezepte, Konstruktor-Sichtbarkeit, geerbte Überladungen, `unten` in Zweigen
- **Frage:** §3 sagt „`geheimrezept` = nur eigene Klasse“, ließ aber offen, was bei Namensgleichheit mit einer Unterklasse, bei
  Konstruktoren, bei Methodenreferenzen und bei geerbten Überladungen gilt.
- **Entscheidung:**
  1. Vergibt eine Unterklasse den Namen eines `geheimrezept`-Mitglieds der Basisklasse neu, sind das zwei Mitglieder. Code der
     Basisklasse erreicht auf ihren Objekten immer ihr eigenes (`m()`, `dies.m()`, `obj.m()`, Referenzen, Felder), jeder andere
     Code das der Unterklasse. `Klasse.m()` meint immer die genannte Klasse. `Spiegel.felder` zeigt das Feld der Unterklasse.
  2. Sichtbarkeit gilt auch für Konstruktoren. Bei `unten(…)` und beim Basiskonstruktor ohne Aufruf zählt die Unterklasse als
     rufende Klasse: `familienrezept` ist erlaubt, `geheimrezept` nicht. Das automatische `hauptgang`-Objekt ist ausgenommen.
  3. Methodenreferenzen werden beim Erzeugen geprüft und behalten die Rechte der erzeugenden Klasse; aufrufen darf sie jeder. Sind
     nur manche Überladungen erlaubt, entscheidet die Argumentzahl beim Aufruf.
  4. Überladungen werden die Klassenkette aufwärts gesucht: Eine geerbte Überladung, deren Anzahl die Unterklasse nicht
     deklariert, bleibt erreichbar. Passt keine Anzahl, gilt weiter die erste Deklaration der untersten Klasse.
  5. `unten(…)` in Zweigen ersetzt den Basiskonstruktor ohne Argumente, wenn jeder Weg `unten(…)` ruft oder wirft. Ein nur
     möglicher Aufruf (`falls` ohne `sonst`, Schleifen, ein Zweig, der vorher mit `serviere` oder `abbrechen` enden kann) ist
     seit K-178 ein Startfehler (P0022).
  6. `unten.m` als Wert ist die gebundene Methode der Basisklasse; Felder über `unten` sind die des Objekts.
- **Betroffen:** SPEC §3, §14.5, §14.9.
- **Status:** fest; Punkt 5 für nur mögliche Aufrufe in K-178 entschieden.

### K-172 Klang: Uhrwechsel bei `neu Herd`, Schall und Fensterende (ergänzt K-153, K-164)
- **Frage:** Welche Zeit gilt für eine Spur, die vor `neu Herd` startet – und was wird aus einem `Schall` in Schleife, wenn das
  Fenster zugeht und kein Bild mehr kommt?
- **Entscheidung:** Eine Spur behält ihre Zeitbasis: Für Spuren von vor `neu Herd` läuft die Zeit ab dem Stand von `Uhr.jetzt()`
  bei `neu Herd` in Bildzeit weiter (`uhrBasis + bildnummer / 60`), alle anderen rechnen wie bisher in reiner Bildzeit. So springt
  nichts, und Programme ohne Spuren von vor dem Herd ändern sich nicht.
- **Fensterende:** `schliesse`, „vom Nutzer geschlossen“ und das Programmende stoppen Schalle in Schleife (Ereignis `stoppe` je
  Spur, vor `herd/schliesse`), denn Stopps meldet der Kern sonst nur mit einem Bild. Klänge ohne Schleife klingen aus. Nach
  `paket_voll` (neues Fenster) meldet der Kern die in Schleife gestarteten Schalle im nächsten Klangbild als stopp + start, wenn
  sie noch spielen, sonst nur als stopp. Den Stopp übergeht die heutige Laufzeit (die Spur ist schon aus); früher gebackene
  `.pkarton`, die beim Schließen nicht selbst stoppen, spielen die Schleife so nicht doppelt. Ein Klang ohne Schleife spielt nicht
  noch einmal.
- **`spielt` nein und ja im selben Takt** bleibt kein Neustart (der Nachlauf sieht den Stand am Ende des Takts); so steht es jetzt
  in SPEC §18.4.
- **Betroffen:** SPEC §18.4/§18.8, HERD.md H-K22, HOST-ABI §2, `herd/README.md`, Interpreter, Laufzeit, Kern (`schall.rs`,
  `abi.rs`). **Status:** fest.

### K-173 Verlorene Ausgabe ist kein Erfolg (pizza-host und EXE)
- **Entscheidung:** Kann der native Host stdout nicht schreiben (Platte voll, Dateigröße begrenzt …), meldet er am Ende `Ausgabe
  konnte nicht geschrieben werden: …` auf stderr. Aus Exit-Code 0 wird 1, andere Codes bleiben. Das gilt auch für
  `--ereignisse-json` (das Ereignis `ende` bleibt unverändert) und für Auskünfte wie `--hilfe`. Eine geschlossene Pipe (`… |
  head`) ist kein Fehler und endet still.
- **Grund:** Abgeschnittene Ausgabe galt bisher als Erfolg. `bin/pizza.js` endet auf voller Platte ebenfalls mit 1.
- **Status:** umgesetzt (`host/src/ereignis.rs`), Test `host/tests/kommandozeile.rs`.

### K-174 Stapeltiefe der Textform (SPEC §14.4)
- **Frage:** Was geschieht, wenn ein Behälter sich selbst enthält oder sehr tief geschachtelt ist und seine Textform gebraucht
  wird?
- **Entscheidung:** T erhöht sich auch um 1 je Ebene der Textform von Blech, Speisekarte, Teig, Zustellung, Reste, Ofen-Rohling
  und Zettel, beim Umwandeln dessen, was ein `alsText` geliefert hat, je Ebene beim Ein- und Auslagern in der Vorratskammer und je
  Behälter im Zutatenbaum der Theke. Über 1500 kommt die gewohnte fangbare Stapelüberlauf-Ananas.
- **Folgen:** Bleche mit etwa 1497 und mehr Ebenen werfen jetzt überall (bisher je nach Motor verschieden). `alsText`-Ketten über
  geschachtelte Bleche reichen weniger tief (`[neu K(n + 1)]`: 374, `[[neu K(n + 1)]]`: 299 statt rund 498 Ebenen). Ein Blech wird
  mit dem Inhalt ausgegeben, den es zu Beginn seiner Textform hatte, auch wenn ein `alsText` es unterwegs ändert.
- **Status:** fest.

### K-175 Vorratskammer: Limits, Lesen, Sichern, Löschen in allen Hüllen (ergänzt K-079 … K-081, K-088)
1. **Gesamtlimit (K-079):** Gezählt werden die Serialisierungen aller in diesem Lauf geöffneten Kammern. Geprüft wird nur bei
   `lege`, erst 1 MiB je Kammer, dann 2 MiB zusammen (Text: „Der Vorrat ist voll (Limit 2 MiB).“). `entferne` und `leeren`
   scheitern nie an der Größe.
2. **Leseregel (K-080):** Eine gespeicherte Kammer ist lesbar, wenn sie nach einem erlaubten führenden BOM gültiges UTF-8 und
   vollständiges, gültiges JSON ist: ein Objekt mit dem Array `eintraege` (`v` fehlt oder ist 1; bei doppelten Feldern gilt das
   letzte) oder nur das Array. Alles andere gilt als unlesbar. CLI, `pizza-host` und Playground prüfen dieselben Dateien aus
   `tests/vorrat/`.
3. **Unlesbare Kammer:** gilt als leer, wird einmal je Lauf gemeldet und vor dem ersten Überschreiben beiseitegelegt
   (`<name>.json.kaputt`; im Browser `pizza.vorrat-kaputt.<kennung>` bzw. `pizza.vorrat-beispiel-kaputt.<name>`). „Vorrat löschen“
   entfernt die Sicherung mit.
4. **Speicherort (K-081):** CLI und `pizza-host` prüfen einmal je Lauf mit einer Probedatei, ob der Ordner beschreibbar ist
   (`pizza-host` beim ersten Öffnen, die CLI vor dem Lauf, wenn der Quelltext `Vorratskammer` nennt). Wenn nicht: W0101, der Lauf
   arbeitet nur im Speicher. Im Browser (Playground und App-Link) wartet der Worker beim Speichern synchron auf die Seite; ohne
   `SharedArrayBuffer` bleibt es bei der Meldung der Seite.
5. **Löschen (K-088):** Nicht löschbare Kammern werden einzeln genannt („Vorrat '<kennung>' konnte nicht gelöscht werden.“), Exit
   1. Im Playground wird ein laufendes Programm vor dem Löschen beendet, wenn es die Kammern benutzen kann.
- **Status:** fest.

### K-176 Herd: `kopie()` und Verweise (SPEC §18.4)
- **Entscheidung:** Setzbare Teil-Felder, deren Ziel im kopierten Teilbaum liegt, zeigen in der Kopie auf die Kopie dieses Teils
  (wie Unitys `Instantiate`), allgemein aus dem Schema; Verweise nach außen und Lesefelder bleiben.
- **Status:** fest.

### K-177 Doppelte Namen in einer Datei und Funktionen ohne Rumpf sind Fehler (ergänzt K-140)
- **Frage:** In einer Datei galt bei zwei Klassen gleichen Namens still die letzte, bei zwei quattrostagioni-Werten der erste, bei zwei
  Feldern der spätere Wert, bei zwei Methoden mit gleicher Parameterzahl die erste. `leer f();` war oben erlaubt und warf erst beim Aufruf.
- **Entscheidung (Nutzer):** Alles Startfehler, gemeldet an der späteren Stelle.
  1. **P0016** für Typnamen (auch verschachtelt), Felder einer Klasse (`tiefkühl` oder nicht), quattrostagioni-Werte sowie Methoden,
     Konstruktoren und oberste Funktionen mit gleichem Namen **und** gleicher Parameterzahl – die zweite wäre nie erreichbar.
  2. Erlaubt bleiben: Überladungen mit anderer Parameterzahl, Feld und Methode gleichen Namens, Funktion oder Variable neben einer
     Klasse gleichen Namens, neu deklarierte Variablen, mehrfach genannte Methoden in einer Rezeptur (ohne Wirkung).
  3. Ohne Rumpf (`;`) stehen nur `rohling`-Methoden, Methoden in `rohling`-Klassen und Rezeptur-Methoden; sonst **P0001** am `;`.
  4. P0016/P0022 kommen vor Q0004/P0010/P0011: Erst wenn jeder Name eindeutig ist, sagt „diese Klasse gibt es nicht“ die Wahrheit.
- **Betroffen:** SPEC §2.4, §3, §14.5, §14.7; Parser und Startprüfung des Interpreters, die auch der Compiler nutzt.
- **Status:** fest; umgesetzt.

### K-178 `unten(…)` auf jedem Weg genau einmal oder gar nicht: P0022 (löst K-171 Punkt 5 ab)
- **Frage:** Ein nur manchmal erreichtes `unten(…)` ließ den Basiskonstruktor je nach Weg ein- oder zweimal laufen.
- **Entscheidung (Nutzer):** Startfehler **P0022**. Steht `unten(…)` im Konstruktor, ruft es jeder Weg genau einmal; Wege, die werfen,
  sind frei. Bedingungen werden nicht ausgerechnet (`falls (ja)` hat zwei Wege), Schleifen gelten als verlassbar.
  1. `falls` ohne `sonst`, `wähle` ohne `standard` (auch wenn alle vier Werte da stehen) und ein vorheriges `serviere`/`abbrechen` sind
     Wege ohne Aufruf → Fehler. Das trifft auch `falls (x) { serviere; } unten(1);`: Bisher lief dort die Basis gar nicht.
  2. In Schleifen, Lambdas, `ofen`-Blöcken und als Teil eines Ausdrucks ist `unten(…)` immer ein Fehler.
  3. Zwei Aufrufe auf einem Weg sind ein Fehler (die Basis entstünde zweimal).
  4. `probier`: Der Fang kann vor jeder Anweisung des Blocks beginnen. `probier { unten(a); } verbrannt (e) { unten(b); }` ist also
     richtig, ein Fang ohne Aufruf und ohne `wirf` nicht, und steht hinter `unten(a)` noch etwas, das werfen kann, wäre es doppelt.
     `rand` läuft auf jedem Weg.
  5. Ein Zweig, der `unten(…)` ruft und dann wirft, während der Rest es nicht ruft, ist auch ein Fehler: Der Basiskonstruktor ohne
     Argumente liefe vor dem Zweig trotzdem.
- **Folge:** Der Basiskonstruktor ohne Argumente entfällt genau dann, wenn `unten(…)` im Rumpf steht (`intern.hatUnten`).
- **Betroffen:** SPEC §3, §14.7, §14.9; Startprüfung des Interpreters, die auch der Compiler nutzt.
- **Status:** fest; umgesetzt.

### K-179 Dauer als Schlüssel einer Speisekarte zählt nach Wert (ändert K-017)
- **Frage:** `m.lege(5s, 1); m.hole(5s)` fand nichts, weil jede Dauer ein eigenes Objekt ist. Sollen gleiche Dauern derselbe
  Schlüssel sein?
- **Entscheidung (Nutzer):** Ja. Es zählen die Millisekunden, mit denselben Regeln wie bei Zahlen: `5s` = `5000ms`, `-0` wird `0`,
  jede NaN-Dauer ist derselbe Schlüssel. Eine Dauer ist nie der Schlüssel der Zahl mit demselben Wert. Verglichen wird ungerundet
  (`10s / 3` ≠ `3333ms`, obwohl beide fast gleich aussehen).
- **Folgen:** Im Karton einer Brigade (`PKF1`) muss die Teilung von Dauern nicht mehr erhalten bleiben; Verweise auf Dauern
  entfallen. Schlüssel der Vorratskammer bleiben Texte.
- **Betroffen:** SPEC §15.2, HOST-ABI (`PKF1`), Interpreter, Laufzeit. **Status:** fest.

### K-180 Fehler, die still oder zu spät kamen
1. **Kühlschrank:** Passen benannte Argumente nicht zu den Parametern (unbekannter Name, fehlendes Argument), kommt die gewohnte
   LaufzeitAnanas auch dann, wenn ein passendes Ergebnis schon im Kühlschrank liegt.
2. **`wennDa`:** Ohne Funktion (fehlend, `karton`, anderer Wert) wirft der Aufruf `TypAnanas: wennDa() braucht eine Funktion, z. B.
   x -> { … }.` – egal, ob schon geliefert ist. `wennDa(karton)` meldet also keinen Rückruf mehr ab. In einer Küche gilt zuerst die
   Wache der Lieferung (K-101).
3. **`Uhr.vorspulen`:** Käme die Uhr über 2^53 ms hinaus, wo einzelne Schritte nicht mehr zählen, wirft es `RechenAnanas: So weit
   lässt sich die Uhr nicht vorspulen.`; die Uhr bleibt stehen, wo sie war.
4. **Stapeltiefe (§14.4):** T erhöht sich um 1 je Klasse, solange ihre Feld-Initialisierer laufen. Rekursion über Felder reicht
   damit weniger tief (`klasse K { K k = neu K(); }`: 750 statt 1500 Objekte), endet aber auch im Browser-Worker mit der fangbaren
   Stapelüberlauf-Ananas statt am Stack des Wirts. Ketten von Basiskonstruktoren ohne `unten(…)` laufen dafür in beiden Motoren
   ohne Rekursion; an Reihenfolge und T ändert das nichts.
   **Offen:** Läuft die Rekursion über einen Rückruf der Bibliothek (`Blech k = [1].belege(x -> neu K());`, ebenso `sortiere`), kann
   der kleine Stack eines Browser-Workers (rund 500 KB) weiter vor T = 1500 voll sein; in Node reicht er.
- **Betroffen:** SPEC §14.3, §14.4, §14.10, §14.11. **Status:** fest.

### K-181 Klangzeit ohne Fenster (ergänzt K-172)
- **Frage:** Welche Zeit gilt für Spuren, wenn das Herd-Fenster wieder zu ist? Die Bildzeit steht dann, ein danach gespielter Klang
  meldete für immer `laeuft()` = ja.
- **Entscheidung:** Ab dem Schließen (`schliesse`, vom Nutzer geschlossen) kommt zur Bildzeit die seither vergangene `Uhr`-Zeit dazu.
  Das nächste `backe` behält diese Summe und zählt von dort in Bildern weiter: Die Klangzeit springt nie, auch nicht zurück. Das gilt
  für jede Spur, ihre Zeitbasis nach K-172 bleibt (`uhrBasis` nur für Spuren von vor `neu Herd`).
- **Unverändert:** `herd.zeit()` und `bildnummer()` (reine Bildzeit), `beimEnde` (nur in `backe`; ohne Fenster Ausgelaufenes meldet sich
  im ersten Takt danach) und die Zeit zwischen `neu Herd` und dem ersten `backe` (Bildzeit 0, K-172) – Programme, die ihr Fenster nur
  einmal öffnen und danach keine Spur mehr fragen, ändern sich nicht.
- **Betroffen:** SPEC §18.8, Interpreter, Laufzeit; Fall `klang-fenster-zu`. **Status:** umgesetzt.

### K-182 Ereignisse des nativen Theke-Fensters warten in der Seite
- **Frage:** Im nativen Fenster verließ jedes Ereignis die Seite sofort. Was während eines langsamen Rückrufs getippt wurde, überschrieb
  der neue `wert` des Programms, und nach dem X öffnete ein `zeige()` im laufenden Rückruf das Fenster wieder.
- **Entscheidung:** Wie im Playground: `fenster.js` hält die Ereignisse in einer Schlange und gibt sie dem Renderer als
  `optionen.unterwegs`. Wartet `bediene()`, meldet der Host das mit `{"op":"warte"}`, und genau ein Ereignis geht hinaus (gestaute
  Schläge desselben Takts als eines, K-084). Das X meldet der Host mit `{"op":"geschlossen"}`; es reiht sich hinten ein. Bis das
  Programm es abgeholt hat, gelten seine Nachrichten dem alten Fenster und werden übergangen. Ist die Seite noch nicht bereit, beendet
  der Host das Warten selbst.
- **Protokoll:** Theke v1 bleibt; beide Nachrichten sind Brücke zwischen Host und Hülle (wie `bereit`), keine `ui`-Ereignisse.
- **Dabei:** Ein Überlauf des Wirt-Stapels meldet auch im nativen Host den Stapelüberlauf-Text (SPEC §14.4) statt „Interner Fehler im
  Ofen“, auch aus einem Koch.
- **Hängt oder stirbt die Seite** und das Programm wartet, geht `geschlossen` 2 s nach dem X direkt ans Programm; eine nachzügelnde
  Meldung der Seite zählt dann nicht noch einmal.
- **Betroffen:** `site/js/theke/fenster.js`, `host/src/theke.rs`, `host/src/laufen.rs`, HOST-ABI §2/§4, THEKE.md §4, `host/README.md`.
  **Status:** umgesetzt.

### K-183 Datums- und Zahlenfelder
- **Frage:** `Eingabe` war immer ein Textfeld: kein Kalender, auf dem Handy die Buchstabentastatur.
- **Entscheidung:** `Eingabe(wert, platzhalter, art: "text", min: "", max: "")` mit `art` ∈ `text|datum|zahl|ganzzahl`, fest ab dem Anlegen.
  `datum` liefert `JJJJ-MM-TT` oder `""`, reine Kalenderrechnung ohne Zeitzone; alles andere wirft beim Anlegen, Setzen und Binden eine
  fangbare LaufzeitAnanas, ohne Nachricht und ohne belegte ID (Programme erkennen daran, ob es das Datumsfeld gibt). `zahl`/`ganzzahl` ändern nur die
  Tastatur, nie den Text – `type="number"` würde `320.000` umdeuten; `alsZahl()` bleibt (K-007). Halb getippte Daten meldet der Renderer
  nicht. `min`/`max` begrenzen den Kalender; prüfen muss das Programm.
- **Betroffen:** Interpreter, `laufzeit/src/theke.rs`, `site/js/theke/`, SPEC §16.11. **Status:** umgesetzt.

### K-184 Links nach außen: `Verweis`
- **Frage:** Wie öffnet ein Programm eine Webseite, ohne dass die Theke wegnavigiert?
- **Entscheidung:** Zutat `Verweis(text, url)`, ein echter Link. Nur `https://` mit einer engen Zeichenliste, höchstens 2048 Zeichen; dieselbe
  Regel prüfen beide Motoren, der Renderer und der native Host. Kein Ereignis fürs Programm. Im Browser ein neues Fenster ohne `opener`; im
  nativen Fenster bittet die Seite den Host mit `{"typ":"oeffne","url"}`, der ohne Shell den Browser des Systems startet.
- **Betroffen:** wie K-183, dazu `host/src/verweis.rs`, `host/src/theke.rs`, THEKE.md §4. **Status:** umgesetzt; die Android-Hülle folgt dort.

### K-185 `zeigeDich`, fette Schrift, Hintergrund
- **Frage:** In langen Formularen und Chats liegt die neue Frage oft außerhalb des Bildes; Hervorheben ging nur über `farbe`.
- **Entscheidung:** `zutat.zeigeDich()` ist einmalig wie `animiere`, Feld `zeige` an `aendere`, der letzte Aufruf gewinnt. Bedienelemente bekommen den
  Fokus, außer der Gast tippt gerade außerhalb der Theke. `stil("schrift", "fett")` und `stil("hintergrund", farbe)` mit den vorhandenen
  Farbnamen, Kontrast ≥ 4,5 : 1 in beiden Themen. Weiter kein freies CSS.
- **Betroffen:** wie K-183. **Status:** umgesetzt.

### K-186 Zurück-Taste: `theke.beiZurueck(fn)`
- **Frage:** Unter Android schließt die Zurück-Taste die App. Wie fängt ein Programm sie ab?
- **Entscheidung:** `fn()` liefert `ja` (erledigt) oder `nein` (schließen wie `schliesse()`), anderes ist eine TypAnanas, `karton` entfernt den Rückruf.
  `fenster` trägt `"zurueck":true`, solange es einen Rückruf gibt; nur dann schickt die Hülle `{"typ":"zurueck"}`, sonst `geschlossen`.
  Playground, App-Link und Desktop senden es nie: Die Zurück-Taste des Browsers gehört dem Browser.
- **Betroffen:** wie K-183, HOST-ABI §2, `site/js/theke/fenster.js`. **Status:** umgesetzt; die Android-Hülle folgt dort.

### K-187 `Zwischenablage.lege(text)` – kopieren, nie lesen
- **Frage:** Programme sollen Text kopieren können (Aufstellungen, Ergebnisse). Im Browser braucht das eine Nutzergeste, der Rückruf läuft
  aber im Worker. Gilt die Geste dann noch?
- **Entscheidung:** SPEC §11.4. `ja` = kopiert, sonst `nein`, nie eine Ananas; Lesen gibt es nicht. Der Worker meldet `ablage-lege` und
  wartet wie beim Speichern des Vorrats (K-081); die Seite kopiert mit `navigator.clipboard.writeText`, ersatzweise mit verstecktem
  Textfeld und `execCommand("copy")` (Fokus und Auswahl kommen zurück). Eine Knopf-Eigenschaft „kopiert“ ist nicht nötig.
- **Gemessen (Chromium, headless, echter Klick):** Rechnet der Rückruf 0, 3 oder 4,5 s vor dem Kopieren, klappen beide Wege; nach 6 und
  8 s lehnen beide ab → `nein`. Das ist die Frist der Geste (5 s). Firefox und Safari sind nicht gemessen; Safari gilt als strenger.
- **Ohne `SharedArrayBuffer`** erführe das Programm das Ergebnis nicht → immer `nein`, es wird auch nichts kopiert.
- **Größe:** höchstens 256 KiB UTF-8 je Aufruf, geprüft vor dem Kopieren in jedem Host.
- **Gruppe `zwischenablage`** (HOST-ABI §2): Hosts ohne sie lehnen das Programm mit der Meldung aus K-043 ab, der EXE-Export über
  `ziele.json` schon vorher. Hosts, die sie kennen, aber nicht kopieren können, antworten `nein`.
- **Native Hosts:** `arboard` ohne Bilder. Mit `wayland-data-control`: KWin reicht den X11-Inhalt eines Programms ohne X11-Fenster nicht
  weiter, `lege` meldete sonst `ja`, ohne dass etwas ankommt. Unter Linux endet der Inhalt mit dem Programm, wenn keine
  Zwischenablage-Verwaltung läuft. Tests und JSON-Modus fassen die Zwischenablage des Nutzers nicht an.
- **CLI:** immer `nein`. Der Webserver erlaubt `clipboard-write` nur der eigenen Seite und `clipboard-read` niemandem.
- **Betroffen:** SPEC §11.4/§17.3, HOST-ABI §2, Interpreter, Compiler, Laufzeit, `site/js/worker.js`, `ui/src/zwischenablage.js`,
  `host/src/zwischenablage.rs`, `nginx.conf`; Fälle `k187-*`, `e2e/tests/24-zwischenablage`. **Status:** umgesetzt (Android-Hülle offen).

### K-188 `Json`: JSON lesen und schreiben (SPEC §11.3)
- **Frage:** Eine portierte App findet ihre alten Fälle als JSON-Text vor und will Daten auch so weitergeben. Welche Werte, welche Fehler?
- **Entscheidung:** Modul `Json` mit `lies(text)` und `schreibe(wert, einzug: 0)`. Genau RFC 8259, dazu ein BOM am Anfang.
  1. **Eigener Leser in beiden Motoren** statt `JSON.parse`: dessen Fehlertexte hängen vom JS-Motor ab, und JS-Objekte sortieren
     Schlüssel wie `"1"` um. Die Fehlerstelle ist als „erstes Zeichen, mit dem es kein JSON mehr werden kann“ festgelegt.
  2. **Zahlen** wie überall in pizza: nächstes Double, Überlauf → `Infinity` (K-005, wie `alsZahl()` bei sehr langen Zahlen), `-0` → 0
     (K-007). Der Text ist gültiges JSON, also keine Ananas. Beim Schreiben gibt es `NaN`/`Infinity` nicht → LaufzeitAnanas.
     Geschrieben wird die Textform (§14.11), auch `1e+21`: gültiges JSON und in allen Motoren gleich.
  3. **Einzelne Surrogate** (`\ud83d` allein) werden U+FFFD, denn Texte sind Folgen von Codepoints (K-076, in Wasm UTF-8).
  4. **Tiefe** zählt in T (K-174). Beide Richtungen arbeiten ohne Rekursion, der Stapel des Wirts spielt keine Rolle. Ein Behälter, der
     sich selbst enthält, bekommt beim Schreiben eine eigene Ananas mit Ort, sobald er wieder auftaucht.
  5. **Keine stille Umwandlung:** Schlüssel müssen Texte sein, Dauern, Objekte und Funktionen werden abgelehnt (auch solche mit
     `alsText`). Der Ort (`faelle[2].datum`) zählt Stellen ab 1 wie `stück(i)`.
- **Betroffen:** SPEC §11, §11.3, §14.4; `site/js/pizza/std/json.js`, `laufzeit/src/json.rs`, `ui/src/woerter.js`, Doku `std-json`;
  Tests `tests/faelle/json-*`, `tests/wasm/json.js`. Hosts und HOST-ABI unverändert. **Status:** umgesetzt.

### K-189 Android-Angaben in `pizza.json`, vorhandene Signaturschlüssel (PKCS#12)

**Frage:** Eine App, die schon anderswo gebaut und installiert ist, soll als pizza-Programm weiterleben und als Update angenommen werden.
Android verlangt dafür denselben Paketnamen, dasselbe Zertifikat und einen Versionscode, der nicht kleiner ist.

**Entscheidung:**
- `pizza.json` bekommt das freiwillige Objekt **`android`** (Felder, Regeln und Texte: SPEC §2.1). Eine Regel im Lader (`pruefeAndroid`), die auch
  Editor und Dialog benutzen; Interpreter, Compiler und CLI melden P0015 gleich. Zur Laufzeit liest es niemand. Beim Paketnamen gilt, was
  Android prüft: Java-Schlüsselwörter als Stück sind erlaubt (es gibt solche Apps), `_` am Anfang nicht.
- Der Dialog füllt seine Felder aus `android` vor. Änderungen daran gelten für diesen Bau; Name und Symbol merkt sich der Playground wie bisher nur
  dann am Projekt, wenn `pizza.json` sie nicht nennt. Ein fester Paketname ist zugleich die Kennung der App. Baut man mit kleinerem
  Versionscode oder anderem Schlüssel als zuletzt, fragt der Dialog nach.
- **Vorhandener Schlüssel:** PKCS#12 (`.p12`, `.pfx`, `.keystore` von keytool) mit Passwort, RSA 2048 … 4096 und EC P-256. Unterschrieben wird
  mit dem **Original-Zertifikat** aus der Datei, byte-gleich, v2 und v3 (ECDSA bzw. RSA PKCS#1 v1.5, je SHA-256). JKS, JCEKS und PEM: Meldung mit dem
  Umwandlungsbefehl. Je Projekt wählbar; der Dialog zeigt den SHA-256-Fingerabdruck des Zertifikats wie keytool.
- **Lesen** in `js/p12.js` ohne Abhängigkeiten, geladen erst beim Öffnen einer solchen Datei: PBES2 (PBKDF2; AES-128/256, 3DES) über WebCrypto; die
  Ableitung aus RFC 7292, SHA-1/SHA-256, 3DES und RC2 selbst geschrieben. RC2 braucht es, weil keytool bis Java 15 und OpenSSL 1 die Zertifikate
  mit RC2-40 verschlüsseln. AES-192 fehlt (Chrome kann es nicht), ebenso HMAC-SHA-384/512 und PBMAC1 als Prüfsumme.
- **Geheimnisse:** Das Passwort lebt nur im Feld und im Aufruf; das Feld ist danach leer. Der private Schlüssel liegt als **nicht auslesbarer
  CryptoKey** in der IndexedDB, eine Sicherung davon gibt es deshalb nicht (die Datei hat der Nutzer). Fehlertexte nennen nie Inhalte. Am Projekt steht
  nur der Fingerabdruck, und der reist nicht mit ZIP oder Link. Fehlt der gewählte Schlüssel, wird nicht still mit einem anderen unterschrieben.
- **Fremde Dateien:** höchstens 1 MiB, 200 Einträge, begrenzte Verschachtelung; Rechenschritte werden gebucht, bevor sie beginnen (4 Mio. in
  JavaScript, 10 Mio. PBKDF2 je Datei), und lange Ableitungen geben zwischendurch die Seite frei.
- **Bisherige Unterschrift der installierten App:** War sie nur mit v1 (JAR) signiert, geht das Update trotzdem: Android vergleicht die
  Zertifikate, nicht das Verfahren. **Schlüsselwechsel** (v3 mit Herkunftsnachweis) schreibt der Packer nicht. Bei so einer App gilt je nach
  Android-Version der alte oder der neue Schlüssel als ihrer (Android 8 kennt nur den alten); ein Update klappt nur, wo der geladene der dort
  geltende ist. Apps mit mehreren Unterzeichnern gehen nicht. Aus dem Play Store installierte Apps sind meist mit Googles Schlüssel signiert
  (Play App Signing); der eigene Upload-Schlüssel passt dann nicht.
- `uebernahme` wird hier nur geprüft und mitgegeben: Der Packer legt **`assets/uebernahme.json`** neben das Programm, nur wenn das Objekt gesetzt ist
  (UTF-8, ungepackt, genau die bekannten Felder in der Reihenfolge `kammer`, `namensraum`, `einstellungen`, `webspeicher`, fehlende weggelassen). Die
  Übernahme selbst: K-190.

**Belege:** `ui/test/p12.mjs`, `ui/test/apk.mjs`, `ui/test/android.mjs`, API-Test „Projekte (K-189)“, `pruefstand/faelle/a19-projekte.js`,
`e2e/tests/24-android-dialog.test.mjs`, mit den echten Werkzeugen `host/test-apk-js.js`. Nicht geprüft: das Update auf einem Gerät.

### K-190 Android: Daten einer früheren App übernehmen

**Frage:** Ersetzt eine pizza-App eine ältere App gleichen Namens (K-189), liegen deren Daten noch da: in SharedPreferences oder im `localStorage` ihrer
WebView. Wie kommen sie ins Programm?

**Entscheidung:**
- `android.uebernahme` in `pizza.json` nennt Quelle und Ziel. Beim ersten Start liest die Hülle, **bevor das Programm seinen ersten Befehl ausführt**,
  alle Texte der genannten SharedPreferences und das ganze `localStorage` des genannten Ursprungs und schreibt sie unverändert als Texte in die Vorratskammer;
  Schlüssel bleiben Schlüssel. Steht derselbe in beiden Quellen, gelten die SharedPreferences. Andere Typen als Text werden übergangen.
- Für das `localStorage` öffnet eine unsichtbare WebView eine eigene leere Seite unter der alten Adresse; das Netz bleibt gesperrt.
- Was in der Kammer schon steht, bleibt. Der Merker `files/uebernommen` beendet die Übernahme für immer. Ließ sich eine Quelle nicht lesen (WebView
  fehlt, stürzt ab, 10 s keine Antwort), kommt, was da ist, die Konsole nennt den Grund, und der nächste Start holt den Rest.
- Die alten Daten werden nie geändert oder gelöscht.

**Belege:** `host/android/src/uebernahme.rs`; `test-geraet.js` „Altdaten“: Update über eine frühere App mit demselben Schlüssel (`host/android/altapp`).

### K-191 Fahrtenschreiber und Fehlerbericht

**Frage:** Ein Fehler tritt nur auf einem Gerät auf. Wie lässt er sich woanders nachstellen, ohne Rückfragen und ohne Zugriff auf das Gerät?

**Entscheidung:**
- **Fahrt:** Bei gleicher Saat rechnet ein Programm alles gleich, was nicht von außen kommt. Der Host zeichnet genau das auf: Saat und Grenzen,
  Programmargumente, Ereignisse von Theke und Herd, getippte Zeilen, `Uhr.echt()` und `Uhr.zone()`, gelesene Kammern, ob Speichern und Kopieren klappte.
  Dazu höchstens jede Sekunde Zahl und Prüfsumme der gesendeten Ereignisse. Format: `host/src/fahrt.rs`. Höchstens 24 MiB, dann endet die Aufzeichnung;
  ihr Anfang bleibt, denn ohne ihn ließe sich nichts abspielen.
- `pizza-host --aufzeichnung=datei` zeichnet auf, `--abspielen=datei` wiederholt den Lauf nur aus der Datei, ohne Fenster, Speicherung und Zwischenablage,
  und meldet die erste Abweichung (Exit 0 = verlief gleich). Mit `--herd-bilder` entstehen die Bilder des Spiels noch einmal.
- **Android-Apps** zeichnen jeden Lauf auf (die letzten vier bleiben), dazu ein Protokoll (Lebenslauf, Tipps, Ränder, Meldungen der Theke-Seite, Paniken, Java-Ausnahmen,
  hängender UI-Faden), Angaben zum Gerät, Androids Auskunft über das letzte Ende (ab Android 11) und beim Verlassen ein Bild.
  Alles liegt im privaten Speicher der App, nicht in der Sicherung.
- **„Fehler melden“** (langer Druck auf das App-Symbol, Menü der Konsole, nach einem Absturz von selbst angeboten) packt das samt Programm in eine ZIP-Datei zum Teilen
  oder Speichern. Der Nutzer entscheidet, ob Eingaben, gespeicherte Daten und Bild dabei sind. Die App verschickt nie etwas von sich aus.
- `"fehlerbericht": false` in `android` (K-189) baut die App ohne all das.
- **Grenzen:** Fehler in Grafiktreiber, WebView oder Ton des Geräts lassen sich so nicht abspielen; dafür sind Protokoll, Bild und Seitenaufbau da.

**Belege:** `host/src/fahrt.rs`; Differenztests mit dem Motor `host-fahrt` (jedes Testprogramm wird aufgezeichnet und nur aus der Aufzeichnung wiederholt);
`test-geraet.js` „Fehlerbericht“ mit `host/android/nachstellen.js`.

### K-192 Android-Apps

**Frage:** Wie werden aus Pizza-Programmen Android-Apps, möglichst nativ und ohne Server?

**Packen, Kennung, Schlüssel**
- `site/js/apk.js` ersetzt die Platzhalter im Binär-Manifest der Vorlage, schreibt das ZIP neu und signiert mit APK Signature Scheme v2 und v3 (ECDSA P-256, WebCrypto).
- Kennung: `pizza.app.p` + die ersten 20 Hex-Zeichen von SHA-256(`pizza-android:` + Projekt-ID). Die Regel darf sich nie ändern, sonst werden Updates zu fremden Apps. Kopien und übernommene Projekte sind eigene Apps.
- versionCode = Minuten seit 1.1.2020 (UTC), mindestens aber der letzte dieser App + 1, höchstens 2 100 000 000. Der letzte Wert steht je App im Browser und in der Schlüsselsicherung; beim Laden gilt der höhere. Sonst lehnt Android ein Update nach einer zurückgestellten Uhr ab. versionName = Datum und Uhrzeit (UTC).
- Der Name ist ohne Angabe der Projektname (höchstens 80 Zeichen). Steuerzeichen und Zeichen für die Schreibrichtung fallen weg; bleibt nichts Sichtbares übrig, heißt die App „pizza“.
- Geteilte Projekte (`quelle` beginnt mit `teilen:`) wählen nie von selbst eine vorhandene App gleichen Namens. Ist die gewählte App weder die eigene des Projekts noch die zuletzt für das Projekt gebaute, fragt der Dialog vor dem Bauen: Sie würde ersetzt, und das Projekt bekäme ihre Vorratskammern.
- App-Symbol: quadratisches PNG bis 1024 Punkte; bei adaptiven Symbolen ersetzt es den Vordergrund, Wichtiges gehört in die mittleren zwei Drittel.
- Ein Schlüssel je Browser in IndexedDB `pizza-android`, samt Zertifikat. Die Sicherungsdatei ist unverschlüsselt und als geheim gekennzeichnet. Ein vorhandener anderer Schlüssel wird nur nach Rückfrage ersetzt.
- Name, Symbol und Kennung stehen im Feld `app` des Projekt-Datensatzes, nie in ZIP, `pizza.json` oder geteilten Links. Gebaute Apps merkt sich `localStorage["pizza.androidApps"]`; sie liegen auch der Sicherung bei, weil ein Update Schlüssel, Kennung und Versionsnummer braucht.
- Android ist auf Android-Handys vorgewählt, außer zuletzt wurde ein anderes Ziel gebaut. Es gilt der Stand beim Klick auf „Herunterladen“. Ohne WebCrypto (http, nicht localhost) oder ohne `deflate-raw` (zu alter Browser) ist der Knopf mit Begründung gesperrt, vor jedem Download.

**Konsole**
- Höchstens 5000 Zeilen und 256 KB; anders als im Playground bleiben die letzten Zeilen stehen, damit Fehler und Exit-Code sichtbar sind. „Nochmal“ startet einen neuen Prozess, weil ein Prozess genau ein Lauf ist. `Saat: N` erscheint wie in der EXE, „⏎ Eingabe beendet (EOF)“ wie im Playground.
- Verdeckt (andere App, Herd oder Theke davor) setzt die Konsole keine Zeilen; beim Zurückkommen steht das Neueste da, Älteres folgt nach und nach. Fragt ein Spiel nach einer Eingabe, bekommt die Eingabezeile Fokus und Tastatur.
- Endet der Lauf, endet auch eine offene Eingabe; danach fragt niemand mehr.
- Wer die App verlässt und sofort wieder öffnet, bekommt einen neuen Lauf in einem neuen Prozess. Nur beim Neuaufbau durch Android (etwa Drehen) gehört das Fenster zum alten Lauf.

**Herd**
- Vulkan zuerst, dann OpenGL ES 3. Die Ausrichtung bleibt frei. Handy-Steuerung erscheint, wenn das Programm die Maus fangen will und das Gerät einen Touchscreen hat, der Sprungknopf, wenn das Programm genau den Text `"Leertaste"` enthält (wie im Playground).
- Ohne Handy-Steuerung zählt ein Finger als linke Maustaste (zwei als Mausrad, K-210) und liefert rohe Bewegung (`mausDX`, `mausDY`), wie im Playground. Das Fenster unter Windows und Linux liefert beim Berühren weiterhin keine rohe Bewegung.
- `mausFangen(nein)` und `mausFangen(ja)` im selben Takt kommen beide an: Die Steuerung beginnt neu.
- Nimmt Android die Zeichenfläche weg, läuft das Programm auf der nächsten weiter. Gamepads werden wie am Rechner nicht unterstützt.
- Holt das Programm das nächste Ereignis, ohne gezeichnet zu haben (etwa nach einer gefangenen Ananas aus einem Kniff), meldet der Host `warte`, und der Zeichner gibt den nächsten Takt frei. Windows und Linux übergehen diese Meldung.
- Shader der Glut enthalten keine Felder als lokale Variablen.

**Klang (Ergänzung zu K-153)**
- AAudio per `dlopen`, Rate des Geräts, kurze Verzögerung, wo möglich exklusiv. Im Echtzeit-Faden wird nie gewartet und kein Speicher angefordert. Stopp, Pause und Gerätewechsel blenden 30 ms, Pegel und Tonhöhe gleiten 20 ms.
- Verdeckt: ausblenden, Strom schließen, Spuren stehen. Kein Gerät: Meldung im Protokoll, Spuren rücken stumm vor. Tonfokus vom ersten Klang bis zum Programmende, solange die App zu sehen ist; dauerhaft verlorener Fokus kommt erst nach Verlassen und Öffnen der App zurück.

**Theke**
- WebView des Systems mit derselben eingebetteten Seite wie auf dem Desktop, bildschirmfüllend; `breite` und `hoehe` wirken nicht. Netz, Dateien, Navigation und neue Fenster sind gesperrt.
- Zurück bedeutet ohne `theke.beiZurueck` (K-186) „geschlossen“: erst die wartenden Ereignisse, dann das Schließen (wie K-182). Antwortet die Seite 2 s nicht, geht `geschlossen` direkt ans Programm. Ein zweites Zurück davor verlässt die App.
- Fehlt die WebView oder stürzt sie ab, endet das Programm mit Meldung und Exit-Code 2. War kein Fenster offen, scheitert erst das nächste `zeige`.

**Vorlage und Bau**
- Immer alle drei ABIs, Bibliotheken unkomprimiert und auf 16 KB ausgerichtet; klein wird erst die Übertragung (`gzip_static`). `groesse` und `sha256` in `ziele.json` meinen die ungepackte Datei.
- Fehlen SDK, NDK oder Rust-Ziele, entfällt nur Android mit Warnung; mit `STRICT_BUILD=1` ist das ein Fehler. Grenzen: 22 MB roh, 10 MB gepackt (`host/android/pruefe.sh`). SDK, NDK und Emulator stehen mit Prüfsumme in `host/android/sdk.sh`.

**Belege:** `host/android` (`cargo test`), `ui/test/apk.mjs`, `ui/test/android.mjs`, `host/test-apk-js.js`, auf dem Emulator `host/android/test-geraet.js` (CI, mit KVM).

### K-193 Spielbretter: `Raster`
- **Frage:** Ein Brett aus 144 `Knopf`-Zutaten ist träge, kennt kein Ziehen und schickt bei jeder Änderung ganze Knoten. Wie zeichnet und bedient ein Programm ein Brett?
- **Entscheidung:** eine Zutat `Raster(zeilen, spalten, name)` mit quadratischen Zellen. `zelle(z, s, …)` setzt benannte Eigenschaften, `aendere` nennt nur geänderte
  Zellen mit kurzen Schlüsseln, und der Renderer fasst nur diese an. Klick, Ziehen, Überfahren, Fokus und Tasten kommen als `(z, s)`; gemeldet wird
  nur, worauf das Programm hört (`hoert`). Schnelle Züge rechnet der Renderer Zelle für Zelle nach. Dicke Linien entstehen aus `gruppe` statt aus einzelnen
  Rändern. Höchstens 64 × 64, weil jede Zelle ein Element mit Vorlesetext bleibt; größere Welten gehören in den Herd. Die Zell-Animationen haben ihr eigenes
  Limit (4096 je Nachricht), sonst verlöre eine Welle über das Brett ihr Ende.
- **Betroffen:** Interpreter (`site/js/pizza/theke/`), `laufzeit/src/theke.rs`, `site/js/theke/`, SPEC §16.12. **Status:** umgesetzt.

### K-194 `Dialog` und `Ueberzug`
- **Frage:** Wie fragt ein Programm nach, ohne die ganze Theke umzubauen?
- **Entscheidung:** `Dialog` ist ein Behälter irgendwo im Baum, der offen über der Theke liegt. `mitte` und `unten` sperren alles dahinter (`inert`, auch die `Tastatur`), `klein`
  nicht. Der Gast schließt ihn immer selbst (X, Esc, daneben): Der Zustand wechselt vor dem Rückruf, `beiSchliessen` kommt nur dann, nicht bei `schliesse()`.
  Unter Android geht mit `theke.beiZurueck` zuerst ein offener Dialog zu; ohne diesen Rückruf schließt Zurück weiter die Theke (K-186, K-192).
  `Ueberzug(unten, oben)` legt genau zwei Zutaten übereinander, freie Koordinaten gibt es nicht.
- **Betroffen:** wie K-193, dazu `site/js/theke/fenster.js`. **Status:** umgesetzt.

### K-195 Aufklappliste, `maxlaenge`, `nurlesen`, `aktiv` an Feldern
- **Frage:** Eine `Auswahl` mit zwanzig Einträgen sprengt jede Zeile, und Codes zum Weitergeben soll man kopieren, aber nicht ändern.
- **Entscheidung:** `Auswahl(…, art: "liste")` nutzt die Aufklappliste des Systems, `leiste` bleibt Standard. `maxlaenge` begrenzt nur das Tippen: `setzeWert` kürzt nicht, das
  Programm weiß, was es setzt. Meldungen eines gesperrten Felds zählen nicht, auch wenn sie noch unterwegs waren.
- **Betroffen:** wie K-193. **Status:** umgesetzt.

### K-196 Tastenkürzel: `Tastatur(fn, kuerzel: ja)`
- **Frage:** `Strg+Z` kam bisher als `z` an, und der Browser tat daneben sein Eigenes.
- **Entscheidung:** Nur mit `kuerzel: ja` trägt der Name die Umschalter, damit vorhandene Programme gleich bleiben. ⌘ zählt als `Strg`, AltGr tippt weiter Zeichen. Griffe, die Tab,
  Fenster oder Zoom steuern, bleiben beim Browser; Kopieren und Einfügen wirken weiter. Die Griffe des Playgrounds gehen dort vor.
- **Betroffen:** wie K-193. **Status:** umgesetzt.

### K-197 Eigene Farben, rollende Behälter, Anteile, `umbruch`
- **Frage:** Vier Themenfarben reichen für Brett- und Spielerfarben nicht; ein Chat soll unten bleiben, eine Seitenspalte auf dem Handy nach unten rutschen.
- **Entscheidung:** Alle Farben nehmen auch `#rrggbb`, sonst nichts – keine CSS-Namen, keine Durchsichtigkeit. Auf eigenem `hintergrund` wählt der Renderer Schwarz oder Weiß als
  Schrift. `hoechsthoehe`, `rollen: "ende"` und `anteil` sind Stile, `umbruch` gehört zur `Reihe` und greift unter 600 px. Die Fehlertexte nennen die neuen Namen am
  Ende der Liste.
- **Betroffen:** wie K-193, `ui/src/woerter.js`. **Status:** umgesetzt.

### K-198 Fenstergröße und Vollbild
- **Frage:** Programme sollen sich an schmale Fenster anpassen und das Vollbild anbieten können.
- **Entscheidung:** Der Renderer meldet `groesse` von selbst nach jedem `baum` und bei jeder Änderung, sofern das Programm den Stand noch nicht kennt. Jedes Programm wacht dafür einmal in
  `bediene()` auf; ohne Bindung oder Rückruf läuft dabei nichts, und es kostet keine Schritte. Bis dahin gelten die Werte des Konstruktors. `vollbild(d)` ist eine Bitte, die der Browser ablehnen darf;
  deshalb folgt `vollbild()` der Meldung und nicht dem Aufruf.
- **Betroffen:** wie K-193, HOST-ABI §2, `e2e/hilfen.mjs`. **Status:** umgesetzt.

### K-199 Vollbild in nativen Fenstern
- **Frage:** Im nativen Fenster gibt es keinen Browser, der das Vollbild schaltet.
- **Entscheidung:** Der Host liest `op: "vollbild"` mit und schaltet das Fenster um. Der Seite sagt er mit `{"op":"huelle","vollbild":…}`, dass er es kann und wie es steht. Ohne diese
  Nachricht ist `kannVollbild()` nein (Android: Die App füllt den Bildschirm ohnehin). Esc verlässt das Vollbild wie im Browser, wenn weder ein Dialog noch die `Tastatur`
  die Taste nimmt.
- **Betroffen:** `host/src/theke.rs`, `site/js/theke/fenster.js`, THEKE.md §4. **Status:** umgesetzt.

### K-200 `Stammtisch`: ein Raum je Programm, Code ist kein Schloss (SPEC §19)
- **Frage:** Wer darf hinein, was passiert mit unbekannten Codes?
- **Entscheidung:** Ein vierstelliger Code je Bereich, aus 32 Zeichen ohne I, O, 0, 1. Ein unbekannter Code wird angelegt statt abgelehnt: Einladungen
  funktionieren auch, wenn der Raum inzwischen verfallen ist. `istNeu()` sagt, wer ihn füllen soll. Zugangsschutz gibt es nicht; Durchprobieren
  bremst die Rate je IP. Zusätzlich zum Vertrag gibt es `grund()`, damit ein Programm „voll“ von „Dienst aus“ unterscheiden kann.
- Falscher Bereich oder Code sind Programm- bzw. Eingabefehler → `LaufzeitAnanas`, fangbar.

### K-201 Gemeinsamer Zustand: der Dienst ordnet, eigene Änderungen gelten sofort
- **Entscheidung:** Sicht = bestätigter Stand + eigene unquittierte Schreibvorgänge, in dieser Reihenfolge. Kein CRDT, keine Zusammenführung von Werten: Der
  letzte Schreiber gewinnt je Schlüssel. Wer feiner teilen will, nimmt mehr Schlüssel.
- `lege(k, karton)` entfernt (ein Schlüssel mit Wert `karton` wäre von „fehlt“ nicht zu unterscheiden).
- Schreibvorgänge eines Rückrufs gehen gebündelt hinaus, höchstens 8 unterwegs; darüber wird zusammengefasst. So überholt ein schnelles Ziehen
  das Ratenlimit nicht, und der letzte Wert kommt immer an.
- Zuschauer: lokal wirkungslos **und** vom Dienst abgewiesen – der Dienst traut keinem Programm.

### K-202 Zustellung: Zustand als Unterschied, Nachrichten vollzählig
- **Entscheidung:** `beiAenderung` meldet den aktuellen Wert, nur wenn er vom zuletzt gemeldeten abweicht (hin und zurück = keine Meldung, passend zu K-117).
  Nachrichten werden nie zusammengefasst. Beim ersten Betreten kommt kein Schwall von Einzelmeldungen; `beiStatus("offen")` genügt.
- Rückrufe laufen nur in `bediene()`/`backe`. Ein Programm ohne beides bekommt keine.

### K-203 Abbruch, Rückkehr, Neustart des Dienstes
- **Entscheidung:** Rückkehr mit geheimer `marke`: gleiche ID, gleicher Platz. `bestaetigt` verhindert doppelte Ausführung. Nach einem Neustart
  legt der erste Rückkehrer seinen Stand wieder hinein; das darf auch ein Zuschauer, denn der Dienst weiß nach dem Neustart nicht
  mehr, wer einer war. Schreibvorgänge, die nur ein anderer Gast schon gesehen hatte, können dabei verloren gehen.
- Ohne Dienst wird nach vier vergeblichen Versuchen aufgegeben, nach der ersten geglückten Verbindung nie mehr.

### K-204 Host-Schnittstelle und Tests
- **Entscheidung:** Der Host ist nur ein Rohr (drei Befehle, vier Ereignisse); die Raumlogik liegt einmal im Interpreter und einmal in der Laufzeit und wird mit
  Zufallsabläufen am echten Dienst verglichen (`tests/stammtisch/run.mjs`).
- **EXE:** Der Export aus dem Playground hängt die Adresse seines Dienstes als Wasm-Abschnitt `pizza-stammtisch` an das Programm; `--stammtisch=<adresse>` und
  `PIZZA_STAMMTISCH` überschreiben sie. Ohne Adresse gibt es keinen Stammtisch (W0105).
- **Android:** noch nicht. Die Hülle hat bewusst keine Netzberechtigung; `INTERNET` dürfte nur in Apps stehen, die einen Stammtisch haben, das
  Manifest der Vorlage ist aber für alle gleich. Der Export lehnt mit Hinweis auf Playground und App-Link ab.
- **Betroffen:** SPEC §17.3/§19, HOST-ABI §2, Interpreter, Compiler, Laufzeit, `durchreiche/`, `site/js/worker.js`, `ui/src/stammtisch.js`, `site/js/exe.js`,
  `host/src/stammtisch.rs`, `nginx.conf`; Fälle `k200-*`, `e2e/tests/25-stammtisch`, `host/smoke-stammtisch.mjs`. **Status:** umgesetzt (Android offen).

### K-205 `Link`: Werte hinter dem App-Link (SPEC §11.5)
- **Frage:** Eine geteilte App soll Einladungen verschicken können („komm in Raum ABCD“). Wie kommen Werte in ein Programm, das jemand über
  einen Link öffnet, und wie bekommt es die Adresse zum Weitergeben?
- **Entscheidung:** Werte stehen im Fragment hinter `#app=<id>`, nie im Query-Teil: Der Webserver sieht sie nicht. `Link.werte()`,
  `Link.wert(schlüssel, ersatz)`, `Link.mit(speisekarte)`. Grenzen: Schlüssel `[a-z][a-z0-9-]{0,31}` außer `app`/`h`, Wert ≤ 500 Zeichen, alle
  zusammen ≤ 8192 Zeichen kodiert (Chat-Programme kürzen lange Links).
- **Schreiben streng, Lesen nachsichtig:** Fehler des Programms sind Ananas, und zwar überall gleich, auch ohne Adresse – sonst fielen sie erst
  beim Teilen auf. Fehler in einer fremden Adresse sind keine: Was nicht passt, fehlt.
- **Kodiert** wird mehr als bei `encodeURIComponent` (auch `!'()*`), damit Chat-Programme das Ende des Links richtig erkennen und beide
  Motoren bytegleich bleiben.
- **`karton` statt Ananas** bei `mit` ohne Adresse: Ein Programm zeigt den Einladen-Knopf nur, wenn es einen Link gibt.
- **Gruppe `link`** (HOST-ABI §2): `link_lies`, `link_setze`; native Hosts kennen sie und liefern `0`.
- **Betroffen:** SPEC §11.5/§17.3, HOST-ABI §2, Interpreter (`std/link.js`), Compiler, Laufzeit (`link.rs`), Hosts, `site/js/worker.js`,
  `ui/src/teilen.js`, `ui/src/app.js`; Fälle `k205-*`, `e2e/tests/25-link`. **Status:** umgesetzt.

### K-206 `Link.setze`: die Adresse folgt dem Programm
- **Frage:** Wer einem Raum beitritt und neu lädt, soll wieder dort landen. Darf ein Programm dafür die Adresse ändern?
- **Entscheidung:** Nur die Werte hinter dem eigenen App-Link, nie Kennung oder Pfad, ohne Neuladen und ohne Verlaufseintrag (die Zurück-Taste
  verlässt die App wie vorher). Im Playground gehört die Adresse dem Playground: `setze` tut dort nichts.
- **Kein Warten:** Der Worker nimmt `setze` sofort an, die Seite zieht nach. Browser drosseln `replaceState` (Safari: 100 je 30 s), darum
  schreibt die Seite höchstens alle 350 ms; der letzte Stand kommt immer an, auch beim Verlassen der Seite.
- **Neue Werte von außen** (Einladung im selben Tab geöffnet) laden die App neu. Ein eigener Rückruf dafür lohnt nicht.
- **Status:** umgesetzt.

### K-207 Mitgelieferte Apps: `#app=beispiel/<id>`
- **Frage:** Ein mitgeliefertes Programm soll eine feste, kurze Adresse haben, ohne dass es jemand teilt.
- **Entscheidung:** `beispiel/` + die id aus dem Manifest (Kleinbuchstaben, Ziffern, `-`, höchstens 40 Zeichen). Geladen wird nur, was im
  Manifest steht; aus der Adresse entsteht nie ein Pfad. Die Adresse zeigt immer den Stand der Seite, darum gibt es kein `@n`.
- **Spielstand:** Kammern ohne Namensraum liegen bei denen des Beispiel-Tabs (K-088).
- **Link zum Weitergeben:** im Projektmenü und in der Befehlspalette „App-Link kopieren“; `Link.mit` liefert dieselbe Adresse. Wurde das
  Projekt selbst geteilt, gilt der geteilte Link. Ist der Tab geändert, zeigt der Link trotzdem das Original (die Oberfläche sagt es).
- **Status:** umgesetzt.

### K-208 Stil `stimmung`
- **Frage:** Ein Spiel will seine eigene Farbwelt, unabhängig davon, ob das Gerät hell oder dunkel eingestellt ist.
- **Entscheidung:** `stimmung` mit `hell`, `dunkel`, `nacht` an der gezeigten Zutat; sie gilt für die ganze Theke, weil Dialoge außerhalb der Zutat liegen. An anderen
  Zutaten bleibt sie ohne Wirkung. Feste Farbwelten statt freier Farben: Der Renderer hält so überall 4,5:1 ein (geprüft in `tests/theke`).
- **App-Link:** Der Streifen über der App nimmt die Farbe der Nacht an. **Status:** umgesetzt.

### K-209 Stil `rundung`, Zelleneigenschaft `zeichenart`
- **Entscheidung:** `rundung` in Pixeln ≥ 0, für Kästen, Knöpfe und das Brett eines Rasters. `zeichenart: "leise"` zeichnet nur das Zeichen kleiner und blasser, Rahmen
  und Tönung bleiben kräftig. Beide Namen stehen am Ende ihrer Listen, auch in den Fehlertexten; im Protokoll heißt `zeichenart` `l`.
- **Betroffen:** wie K-197. **Status:** umgesetzt.

### K-210 Herd: zwei Finger sind das Mausrad
- **Frage:** Karten und Kameras zoomen Programme mit `mausrad()`; auf dem Handy gibt es kein Rad, und jeder weitere Finger zählte als linke Maustaste.
- **Entscheidung:** Kein neues Sprachmittel, kein neues Feld im `takt`. Ohne Handy-Steuerung ist der erste Finger die linke Maustaste. Kommt ein zweiter dazu, lässt der
  erste los, und beide zusammen sind das Rad mit dem Zeiger in ihrer Mitte: Rasten = −ln(Abstand neu / alt) / ln 1,1, also auseinander = vom Nutzer weg = näher heran.
  Wer mit 1,1 hoch −`mausrad()` vergrößert, folgt den Fingern genau. Rohbewegung gibt es dabei keine. Bis alle Finger weg sind, klickt und zieht keiner.
- **Kein Klick aus Versehen:** Hat noch kein Takt den Druck des ersten Fingers gemeldet, entfällt er ganz. Sonst kommt er als Loslassen an, mit dem Zeiger schon in der Mitte,
  damit ein `Taster` unter dem ersten Finger nicht als geklickt gilt. `klick()` war dann schon `ja`; wer beim Loslassen handelt, ist besser dran.
- Handy-Steuerung (Mausfang) unverändert. Ersetzt den Satz „jeder Finger“ in K-192.
- **Betroffen:** SPEC §18.3, `ui/src/herd-touch.js` (`erstelleFingerpaar`), `ui/src/herd.js`, `site/js/herd/zeichner.js` (`zurueck`), `host/src/herd_fenster.rs`
  (`Fingerpaar`, auch für `host/android`). **Status:** umgesetzt.

### K-211 Herd: `Peilung` – Weltpunkt im Spielfeld (H-K29)
- **Frage:** Schilder und Sprechblasen über 3D-Teilen sind 2D-Teile, aber von der Weltlage zum Spielfeld führte kein Weg; `Strahl.ausMaus` kann nur die Gegenrichtung.
- **Entscheidung:** Komponente `Peilung` mit den Lesefeldern `bildX`, `bildY`, `tiefe`, `imBild` am gepeilten Teil, beim Lesen gerechnet (HERD.md §13.1 Regel 6): keine neue
  Sprache, kein System, nicht im Hash. Für eine Stelle neben dem Teil hängt man ein Kind-Teil daran, deshalb kein Versatz. Dieselbe Kamera-Ansicht wie `Strahl.ausMaus`.
- Hinter der Kamera sind `bildX`/`bildY` 0 statt gespiegelter Punkte. Verdeckung zählt nicht; wer sie braucht, nimmt einen `Strahl`.
- In `backe` gelesen gilt die Lage vor den Systemen dieses Takts: Bewegt eine `Leine` die Kamera, hinkt das Schild einen Takt nach. In `Kniff.takt()` geschrieben, passt es genau.
- **Betroffen:** SPEC §18.6, HERD.md §11.1/§13, `herd/kern/src/komponenten/peilung.rs`, `strahl.rs`, `kern.wasm`, `schema.json`. **Status:** umgesetzt.

### K-212 Herd: Spielfeld füllt das Fenster (`fuellen: ja`)
- **Frage:** Handys haben jedes Seitenverhältnis; das feste Spielfeld lässt Ränder. K-198/K-199 gelten nur für die Theke.
- **Entscheidung:** `neu Herd(…, fuellen: ja)`. Die angegebene Fläche bleibt ganz sichtbar, eine Seite wächst (wie Unitys Canvas Scaler „Expand“), höchstens bis 4096. Dreht
  man das Handy, bleibt also die Höhe stehen und die Breite wächst; so fällt nie etwas Angegebenes aus dem Bild.
- Die Größe ist Eingabe: `"feld":[b,h]` im `takt`, nur bei Änderung. Damit bleibt jeder Lauf aus seinen Ereignissen wiederholbar. Ohne `fuellen` ändert sich kein Ereignis und kein Hash.
- `sicht` der Kamera bleibt der senkrechte Winkel: Wird das Feld höher, zeigt 3D seitlich weniger. Wer das nicht will, rechnet `sicht` in `backe` aus `breite()/hoehe()`.
- Android spart Kamera-Ausschnitt und Titelleiste weiter aus. `--bilder` (Offscreen) zeichnet in der angegebenen Größe.
- **Betroffen:** SPEC §18.1/§18.7, HOST-ABI §2 (Import `welt_groesse`), Kern, Interpreter, Laufzeit, `zeichner.js`, `ui/src/herd.js`, `host/src/herd_fenster.rs`, `host/android`. **Status:** umgesetzt.

### K-213 Herd: `Belag.modell` flach
- **Frage:** `leuchten: 1` sieht unbeleuchtet aus, rechnet je Pixel aber das volle Licht samt neun Schattenabtastungen. Auf Handys kostet ein gezeichneter Stil damit so viel
  wie eine Nachtszene.
- **Entscheidung:** dritter Wert `flach` am vorhandenen Feld `modell`, kein neues Feld. Farbe (· Bild) × (Umgebung + Sonne · N·L), dazu `leuchten`, Nebel, Kachelung, Ausschnitt,
  `wiegen`, Haut und `Streu`. Kein empfangener Schatten, kein Glanz, keine Punktlichter, keine Verdeckung, keine Karten, keine Nässe. Geworfene Schatten bleiben Sache des Körpers.
  Ohne Schatten und Punktlichter gleich einem klassischen Belag mit `glanz: 0`.
- Der Kern meldet es als Merkmal am Zug (`zug::FLACH`, Bit 19) und in `STREU3D`; der Shader muss also nicht je Pixel fragen. Gleiche Netze mit und ohne `flach` sind zwei Züge.
  Die Glut hat dafür eigene Einstiege (`vs_flach`, `fs_flach`) mit 7 statt 12 Zwischenwerten; hat kein Körper des Zugs Bild oder Ausschnitt, einen ohne `discard`. Der
  Tiefen-Vorlauf der Sparstufe entfällt für flache Züge. Alle flachen Pipelines entstehen erst beim ersten Gebrauch.
- **Von selbst:** In der Sparstufe nimmt die Glut den schlanken Weg auch für klassische Züge, wenn das Bild dasselbe bleibt: kein Schatten an, keine Punktlichter, `glanz: 0`, kein
  Relief, keine Nässe, keine Karten. Das gilt ebenso für Körper ohne Belag. Das Paket ändert sich dadurch nicht.
- Programme ohne `flach` schicken byte-gleiche Pakete, ihre Hashes bleiben.
- **Betroffen:** SPEC §18.6, herd/README.md §4/§6, `herd/kern` (`belag.rs`, `paket.rs`, `streu.rs`), `herd/glut`, `kern.wasm`, `schema.json`. **Status:** umgesetzt.

### K-214 Herd: Sparstufe regelt die Auflösung auch ohne `Stimmung`
- **Frage:** `setze_skala3d` wirkte nur im HDR-Weg. Szenen ohne `Stimmung` zeichneten Handys immer in voller Auflösung; der Regler probierte einmal, sah keine Wirkung und gab
  auf. Gemessen auf einem Handy (App): 21 Bilder/s, mit einer leeren `Stimmung` 40.
- **Entscheidung:** In der Sparstufe zeichnet die Glut die 3D-Szene bei `skala3d` < 1 auch ohne `Stimmung` in ein kleineres Bild (Format des Ziels, eigene Tiefe) und vergrößert
  es bilinear; 2D kommt in voller Auflösung darüber. Bei voller Auflösung bleibt der direkte Weg ohne Zwischenbild.
- Ohne `Stimmung` beginnt der Regler voll und wird erst kleiner, wenn es ruckelt (`beginneVoll`/`beginne_voll`, nach dem ersten Bild); harte Kanten vertragen das Vergrößern
  schlechter als ein Bild mit Bloom. Mit `Stimmung` bleibt der Start bei 230 000 Pixeln.
- Ist kein Schatten an, tastet der Licht-Shader keine Schattenkarte mehr ab (vorher neunmal je Pixel, das Ergebnis fiel weg). Das Bild bleibt gleich.
- **Betroffen:** herd/README.md §9, `herd/glut`, `herd/glut-web` (`hat_stimmung`), `site/js/herd/zeichner.js`, `host/android` (`regler.rs`, `zeichner.rs`). **Status:** umgesetzt.

### K-215 Laufzeit: Schleifen und `Mathe.max`/`min` belegen keinen bleibenden Speicher
- **Frage:** Programmwerte gibt die Wasm-Laufzeit nicht frei (WASM.md §2). `für (x : blech)` legte je Durchlauf eine Kopie an, `Mathe.max`/`min` eine Liste der Argumente –
  bei 60 Takten je Sekunde über 100 MiB je Stunde, bis der Kühlschrank voll ist (1 GiB).
- **Entscheidung:** Die Kopie der Schleife kennt kein Programmcode; `rt_fuer_ende` gibt sie nach der Schleife in die Freilisten zurück, auch nach `abbrechen` und `serviere`.
  Verlässt eine Ananas die Schleife, bleibt sie liegen. `max`/`min` rechnen ohne Liste, mit denselben Prüfungen in derselben Reihenfolge. Kein beobachtbarer Unterschied.
- Zeichen aus `für (c : text)` und Schlüssel aus `schlüssel()` sind Programmwerte und bleiben liegen (in der Spielschleife bis zum Aufräumen, K-218).
- **Betroffen:** WASM.md §2, `laufzeit/src/programm.rs`, `std_m.rs`, `site/js/pizzaiolo/backend-wasm.js`, `laufzeit.wasm`. **Status:** umgesetzt.

## Offene Umsetzungen (Aufträge für andere Agents)

| Nr. | Datei(en) | Was | Testfall |
|---|---|---|---|
| U-01 (gegenstandslos seit K-105) | `site/js/pizza.js` (Parser) | Fehlertext bei `f((A, B))` ergänzen: „Hinweis: Pizza-Literal im Aufruf braucht drei Klammern: f(((A, B)))“ – entfällt, es gibt kein Pizza-Literal mehr | a10 K-001 (Code bleibt P0001) |
| U-02 | `site/js/pizza.js` (`alsZahl`, `alsEingabeZahl`) | K-007: gemeinsame Grammatik `[+-]?Ziffern[_Ziffern]*((.|,)Ziffern[_Ziffern]*)?` nach trim; Hex/Exponent/`.5`/`5.`/`Infinity` → TypAnanas; Fehlertexte unverändert | a11 K-007 (3 Fälle) |
| U-03 | `site/js/pizza.js` (`Bestellannahme`) | K-008: `liesZahl(ersatz)`, `frageZahl(text, ersatz)`, auch benannt `ersatz:`; nur bei EOF; `onEingabe`-Anfrage unverändert | a11 K-008 (2 Fälle) |
| U-04 | `site/js/pizza.js` (`behandleEnde`, `run`) | K-014: Text interner Fehler exakt `Ungefangene Ananas – LaufzeitAnanas: Interner Fehler im Ofen.` (+ ` (Zeile N)`), Details in Feld `detail` | nicht automatisierbar (Code-Review) |
| U-05 | `site/js/pizza.js` (Parser) | K-015: P0012 für `abbrechen`/`weiter` außerhalb Schleife (bzw. `wähle`-Anweisung für `abbrechen`); Kontext-Reset an Methoden-/Konstruktor-/Lambda-/Ofen-Rümpfen; `parse()` meldet ihn | a11 K-015 (5 Fälle) |
| U-06 | `tests/faelle/`, `tests/run-tests.js` | Eigene Interpreter-Tests für U-02/U-03/U-05 | – |
| U-07 | `site/js/doku/*.js` | K-007 (Zahltext-Grammatik, Dezimalkomma), K-008 (`ersatz`), K-015 (P0012), K-003 (`(-2.5).runden()`), K-005 (NaN/Infinity), K-026 (Hawaii-Auslöser) dokumentieren; Spiele-Beispiele dürfen `frageZahl(text, ersatz)` nutzen | Doku-Harness |
| U-08 | `site/beispiele/spiele/*.pizza` (optional) | Workarounds „Text lesen + alsZahl“ durch `frageZahl(text, ersatz)` ersetzen, sobald U-03 da ist | Beispiel-Tests |
| U-09 ✅ | `EINGABE.md` | erledigt (Klärungs-Agent): Kopfhinweis „abgelöst durch SPEC §11.1“, K-007/K-008/K-011/K-012/K-013/K-041/K-042 nachgezogen | – |
| U-10 | `WASM.md` §1 Punkt 2 | K-004: „ungeboxt als i32“ → „als f64 bzw. i32/i64 mit Überlaufprüfung; beobachtbar wie ganzzahlige Doubles“ | Differenztests |
| U-11 | `HOST-ABI.md`, `laufzeit/`, `site/js/pizzaiolo*` (Compiler-Agent) | K-011 (prompt informativ, Modul gibt Prompt aus), K-013 (Retry-Protokoll statt Kürzung: Rückgabe = benötigte Länge, Host schreibt nichts, wenn `puffer_kap` zu klein), K-014 (`detail`-Feld, fester Text), K-012 (Banner → stdout-Pfad des Hosts) | tests/differenz |
| U-12 | `host/src/*.rs` (Native-Host-Agent) | K-011 (Prompt nicht ausgeben), K-013 (Zeile puffern, Retry), K-014 (fester Text + `detail`), K-012 (Banner → **stderr**, derzeit stdout), K-041 (Dreier-Form von `ausgabe` entfernen), K-043 (Ladefehler `code:"HOST"`, `art:"intern"`, Exit 2), K-046 (unbekannte Exit-Codes → interner Fehler), K-047/§14.11 (JSON-Zahlen wie `String(x)`) | ABI-Tests |
| U-13 | `bin/pizza.js` | K-054: `leeren` → `\x1b[2J\x1b[3J\x1b[H` bei TTY (K-012 ist in der CLI bereits erfüllt: Banner auf stderr) | manuell |
| U-22 | `ui/**`, `e2e/**` (UI-/E2E-Agent) | K-012: Crash-Overlay und Sofort-Terminate bei `panik` entfernen; Banner als Fehlerausgabe in der Konsole, Exit 39 normal; E2E-Erwartung „Overlay bei Exit 39“ anpassen (README und Doku enthalten keine Overlay-Beschreibung) | e2e |
| U-23 ✅ (da07b46) | `site/js/pizza.js`, `tests/faelle/` | Theke umgesetzt; SPEC §16 / K-056 … K-073 an die Interpreter-Auslegungen angeglichen | a13 (23 Fälle) |
| U-24 ✅ (c279044, d9c9090) | `site/js/theke/**` | Renderer entspricht §16.3 (`kinder`-Listen, Platzhalter, `ausrichtung` links/mitte/rechts + Synonyme); keine Abweichung offen | tests/theke |
| U-25 | `tests/run-tests.js` (Interpreter-Agent) | `.ereignisse` → `uiEreignisse`, `.ui-erwartet` kanonisch vergleichen (K-067); `ui` nicht in `.erwartet` | – |
| U-26 | `tests/differenz/` (Differenz-Agent) | `ui`-Ereignisse vergleichen (`nachricht` kanonisch), `uiEreignisse` aus `.ereignisse` | – |
| U-27 | `HOST-ABI.md`, `laufzeit/`, `site/js/pizzaiolo*` (Compiler-Agent) | `ui_senden`/`ui_warte` (Retry wie K-013), bis dahin `nichtUnterstuetzt` für Theke (K-072) | tests/differenz |
| U-28 | `host/**` (Native-Host-Agent) | Theke-Fenster (wry/tao), `ui_warte` blockierend, Fenster zu bei `schliesse`/Laufende/Panik → Prozessende mit Exit-Code (K-061), W0100-Variante ohne Theke (K-063, K-072) | Smoke-Test |
| U-30 | `site/beispiele/theke.json` (Beispiel-Agent) | Prüfstand B1: ids `tictactoe` und `belag-baukasten` sind doppelt (auch in spiele.json/simulationen.json) – ids müssen programmweit eindeutig sein (ARCHITEKTUR §3) | Prüfstand B1 |
| U-31 | `tests/run-tests.js` (Interpreter-Agent) | K-074: Doku-Codeblöcke `uiEreignisse`/`uiErwartet` auswerten; `.ereignisse`/`.ui-erwartet` wie Prüfstand (kanonisch) | Doku-Harness |
| U-32 | `site/js/pizza.js` (Interpreter-Agent) | K-075: `stil(schlüssel, karton)` entfernt den Stil, Nachricht trägt `null` für entfernte Schlüssel | a12-theke-offen.js |
| U-34 | `site/js/pizza.js` (Interpreter-Agent) | K-061: nach dem letzten Puffer-Flush `schliesse` senden, wenn das Fenster offen ist – bei normalem Ende, ungefangener Ananas und P0002 (nach dem `fehler`-Ereignis, vor `ende`); nicht nach `geschlossen`/`schliesse()`, nicht bei Panik, nicht ohne `zeige` | a12-theke-offen.js (5 Fälle) |
| U-35 | `site/beispiele/theke/*.ui-erwartet` (Beispiel-Agent) | K-061: nach U-34 neu erzeugen (abschließendes `schliesse`) | Prüfstand Beispiele |
| U-36 | `ui/**` (UI-Agent) | K-061: Vorschaufenster schließt bei `schliesse` und am Laufende (auch Panik) | e2e |
| U-33 | `site/js/pizza.js` (Interpreter-Agent) | K-076: `ersetze("", x)` lässt den Text unverändert (kein `split("")`); Fuzz-Repro grün machen | a11 K-076 |
| U-37 ✅ (ce303cb) | `site/js/pizza.js`, `tests/faelle/` | K-077 … K-080: Option `zufallsSaat`; `Zufall.saat/kommazahl/wahr/wähle/mische`, `neu Zufall(saat)`; Klasse `Vorratskammer` mit Option `vorrat`, Hook `onVorrat`, Ereignis `vorrat`, W0101, Serialisierung v1, Limit 1 MiB | a11 (10 Fälle) |
| U-38 | `bin/pizza.js` | K-077: `--saat=N`; ohne Option echte Saat + `Saat: N` auf stderr; K-081: Vorrat als JSON-Datei im Nutzer-Datenverzeichnis (wie Host) | manuell |
| U-39 | `ui/**`, `site/js/worker.js` (UI-Agent) | K-077: echte Saat je Lauf, Badge „Saat N“, Option „feste Saat 42“; K-081: Vorrat in localStorage `pizza.vorrat.<name>`, Dialog „Vorrat“, synchrone Worker-Brücke | e2e |
| U-40 | `HOST-ABI.md`, `laufzeit/`, `site/js/pizzaiolo*` (Compiler-Agent) | K-077: optionaler Export `saat_setzen(i32)` vor `start`; K-078: identische Algorithmen; K-081: optionale Imports `vorrat_lesen`/`vorrat_schreiben` (Retry wie K-013), ABI-kompatibel | tests/differenz |
| U-41 | `site/js/doku/*.js` (Doku-Agent) | Zufall-API (K-078), Saat/Reproduzierbarkeit (K-077), Vorratskammer (K-079 … K-081) | Doku-Harness |
| U-42 | `host/**` (Native-Host-Agent) | K-077: `--saat=N`/echte Saat + Anzeige; K-081: Datei `%APPDATA%pizzaorrat<name>.json` bzw. `$XDG_DATA_HOME/pizza/vorrat/<name>.json`, atomar; ohne Unterstützung W0101-Verhalten | Smoke-Test |
| U-43 | `tests/run-tests.js`, `tests/differenz/` | K-077/080: `zufallsSaat` und `<name>.vorrat.json` durchreichen, `vorrat`-Ereignisse kanonisch vergleichen (Prüfstand bereits umgesetzt) | – |
| U-44 | `site/beispiele/` (Beispiel-Agent) | Idle-Game mit `Vorratskammer` und `.vorrat.json`; Spiele mit echter Saat prüfen (Tests bleiben bei 42) | Prüfstand Beispiele |
| U-45 | `ui/**`, `bin/pizza.js`, `host/**` | K-083: einheitliche Anzeigeform von Warnungen/Fehlern `<text> (Zeile Z, Spalte S)`; `detail` nie anzeigen (nur `--debug`) | e2e / manuell |
| U-46 | `ui/**` | K-083: Saat-Infozeile `Saat: N` in der Konsole statt Badge; Option „feste Saat 42“ | e2e |
| U-47 ✅ | Klärungs-Agent | K-083: Nutzerentscheidungen 1–6 in THEKE.md §4, EINGABE.md §3, ARCHITEKTUR §2, SPEC §2/§12/§15.3/§15.4/§16.2 eingearbeitet | – |
| U-53 | `ui/**` (UI-Agent) | K-083: Feld „Argumente“ (→ `optionen.args`), P0003/Wand-Zeitlimit entfernen (nur „Abbrechen“), Theke-Thema folgt dem Seiten-Thema (Standard OS), Befehl „Vorrat löschen“ (K-088: Beispiel-Tabs → `pizza.vorrat-beispiel.<name>`, eigene Tabs → `pizza.vorrat.<name>`), „Eingaben vorab“-Fallback entfernen → klare Fehlermeldung ohne Isolation | e2e |
| U-54 | `host/**`, `ziele.json`, `host/baue-ziele.sh`, Dockerfile-Stage exe (Host-/Infra-Agent) | K-083/1: nur Fenster-Varianten (Windows x64 via cargo-xwin/MSVC, Linux x64 bookworm/WebKitGTK 4.1), statische/arm64-Varianten ohne Fenster entfernen; fehlende WebView → klare Fehlermeldung; `--vorrat-loeschen <name>` und `--vorrat-loeschen-alle` mit den CLI-Texten (K-088); OS-Thema | Smoke |
| U-55 | `site/js/doku/30-referenz.js` (Doku-Agent), `e2e/**` (E2E-Agent) | Zeitlimit-Texte entfernen (P0003), Argumente-Feld, „Vorrat löschen“ dokumentieren; E2E-Zeitlimit-Test entfernen | – |
| U-48 ✅ (4b7a2af) | `site/js/pizza.js`, `tests/faelle/` | K-084 `Takt`; K-085 `tausender`/`kompakt`/`euro(kompakt:)`; K-086 `Fortschritt`/`Abschnitt`/`Tabelle`/`Reiter`/`hinweis`/`schrift: riesig`; K-087 Schrittlimit je Rückruf, `Uhr.echt()` + Option `echtzeit` | a12 (8 Fälle), a11 (2 Fälle) |
| U-49 | `laufzeit/`, `site/js/pizzaiolo*`, `HOST-ABI.md` (Compiler-Agent) | dieselben Klassen/Methoden; Import `echtzeit_ms() -> f64`; Schrittlimit je Rückruf | tests/differenz |
| U-50 ✅ | `ui/src/ausfuehrung.js`, `host/**` (UI-/Host-Agent) | K-084: aufeinanderfolgende `takt`-Ereignisse derselben id zusammenfassen (Summe `anzahl`); K-087: `echtzeit_ms` im Host | e2e / Smoke |
| U-51 | `site/js/doku/*.js` (Doku-Agent) | Theke v2 (Takt, Zutaten, hinweis), Zahlformat, `Uhr.echt()`, Schrittlimit je Rückruf | Doku-Harness |
| U-52 | `site/beispiele/idle/` (Idle-Agent) | nach U-48: Takt statt „Minute warten“, `.ereignisse`/`.ui-erwartet` neu erzeugen, eigene `Format`-Klasse durch `kompakt()` ersetzen | Prüfstand Beispiele |
| U-29 | `site/js/doku/*.js`, `site/beispiele/theke*` (Doku-/Beispiel-Agent) | Abschnitt „Theke“ mit Rückruf-Signaturen (K-056), Bündelung (K-057), IDs (K-060), W0100 (K-070); Beispiele mit `.ereignisse`/`.ui-erwartet` | Prüfstand Beispiele |
| U-56 ✅ (aed3450) | `site/js/pizza.js`, `tests/faelle/` (Interpreter-Agent) | K-090/091: `animiere`, `Theke.schwebe`, `uebergang`; Puffer `animationen` (Reihenfolge, max. 32) an den K-057-Synchronisationspunkten, Verwerfen bei `zeige`, W0102 je Aufrufstelle, Fehlertexte; entspricht auch K-093/K-094 | a13 (11 Fälle) |
| U-57 ✅ | `site/js/pizzaiolo/`, `laufzeit/` (Compiler-Agent) | dasselbe in der Wasm-Laufzeit (K-090 … K-091, K-093, K-094), byte-gleiche `ui`-Nachrichten; HOST-ABI unverändert (`ui_senden`); setzt Theke im Compiler voraus (U-27/U-49) | tests/differenz |
| U-58 ✅ (c2b1bd3, bbf5092; Nachträge Klärungs-Agent) | `site/js/theke/**`, `tests/theke/` (Renderer-Agent) | K-090 … K-093: `aendere.animationen`, `uebergang` (auch `reiter`), Animations-Registry (`leer`-Hook), Schwebetext-Stapel je Anker, `prefers-reduced-motion`, Thema; Host nur neu bauen (eingebettete Engine) | tests/theke + visuell |
| U-59 | `site/js/doku/*.js`, `site/beispiele/idle/` (Doku-/Idle-Agent) | nach U-56: Abschnitt „Animationen“ (Doku-Teil erledigt (4827f14); Idle-Teil offen); Pizza-Imperium mit `huepfen`/`schwebe`/`funkeln`/`aufpoppen`/`puls`, `.ui-erwartet` neu erzeugen | Doku-Harness, Prüfstand Beispiele |
| U-60 ✅ | `site/js/doku/30-referenz.js` (Doku-Agent; Datei ist gerade in Bearbeitung) | K-095: Tabellenzeile `hole(k)` → `hole(k[, ersatz])` („fehlt er → `ersatz`, sonst `karton`“), Beispiel `karte.hole("Tonno", 0)`; Idiom `k.lege(s, k.hole(s, 0) + 1)` erwähnen; Pizza-Imperium darf `hat()`-Umweg durch `hole(k, 0)` ersetzen (Idle-Agent, U-59) | Doku-Harness |
| U-61 ✅ | `host/**`, THEKE.md, SPEC, HOST-ABI (Host-Agent) | K-096: Theke-Programm ohne Fenster (keine Anzeige, WebView2 fehlt, WebView scheitert) → Meldung + Exit 2 statt W0100; Ausnahmen JSON-Modus/`--ui-ereignisse`/`PIZZA_THEKE=0` | cargo test (`theke_ohne_fenster_bricht_ab` u. a.), test-exe-js |
| U-62 ✅ | `site/js/doku/30-referenz.js` (Doku-Agent) | K-096: Abschnitt „Wo erscheint das Fenster?“ und W0100-Tabelle: W0100 nur noch Tests/Doku/`node bin/pizza.js`; EXE/`pizza-host` ohne Fenster (SSH, WebView2 fehlt) → Meldung + Exit 2 | Doku-Harness |
| U-14 | `tests/differenz/vergleich.js` | K-014: Feld `detail` beim Vergleich ignorieren | – |
| U-15 | `tests/differenz/korpus/` | K-015: `kontrolle-ausserhalb-schleife.pizza` auf P0012 (Exit 2) umstellen; K-040: Korpusfall Textordnung U+1F355 vs. U+FF5E | tests/differenz |
| U-16 | `site/js/pizza.js` (`liesZeile`) | K-042: EOF endgültig (Flag setzen; `null`-Eintrag in `eingabe` = EOF ab dort) | a11 K-042 |
| U-17 | `ui/src/ausfuehrung.js`, `site/js/worker.js` (UI-Agent) | K-044 (neu): Wand-Zeitlimit **entfernen** (kein P0003, nur „Abbrechen“); Worker-Fehler → `art:"intern"`, Code `WASM`/`INTERN` | e2e |
| U-18 | `site/js/pizza.js` (`Uhr.vorspulen`, `warte`) | K-047: `vorspulen` rundet auf ganze ms; Lieferbudget `floor(max_ms × Faktor)`; `zeitMs` ganzzahlig | a11 K-047 |
| U-19 ✅ | `pruefstand/run.js`, `pruefstand/teil-b.js` | erledigt (Klärungs-Agent): Doku-`eingabe`, Manifestfeld `eingabe` + `.eingabe`-Fallback, B1 prüft `interaktiv`/verwaiste `.eingabe`, nur ein Schluss-Umbruch, Banner beidseitig entfernt; `*-offen.js`-Fälle zählen nicht als Fehlschlag und melden grüne Fälle als „nach a10 verschieben“ | Prüfstand selbst |
| U-20 ✅ | `ARCHITEKTUR.md` §6 | erledigt (Klärungs-Agent): Testfall-Dateiformate dokumentiert | – |
| U-21 | `site/js/pizza.js` (`globalerName`, `aufrufZiel`) | K-038: `auto` nur als `schneide`-Argument; sonst `LaufzeitAnanas: 'auto' ist nicht definiert.` | a11 K-038 |
| U-63 ✅ (72cb857, f29baa7, 8f922fd) | `site/js/pizza.js`, `tests/faelle/kueche-*`, `tests/run-tests.js` (Interpreter-Agent, THREADS P1) | K-097 … K-099: `brigade`, `KüchenAnanas` (am Ende von `ANANAS_BAUM`), Einfrieren + Wachen, Kartonkopie, Zusammenführen D1–D15, Optionen `koeche` (ignoriert) und `kuechenChaos`; Abnahme durch den Klärungs-Agenten: Lücken in K-101 festgeschrieben, `a14-kueche-offen.js` → `a14-kueche.js` | a14 (alle Fälle grün) |
| U-64 ✅ (37c88f2) | `site/js/pizzaiolo/frontend.js` (Compiler-Agent, P1b) | K-100: `brigade`/`KüchenAnanas` → `nichtUnterstuetzt` (Auto fällt auf den Interpreter zurück) | tests/wasm |
| U-65 | `site/js/doku/20-pizzafunktionen.js`, `site/beispiele/pizzafunktionen/kuechenbrigade.pizza` (Doku-/Beispiel-Agent, P1c) | SPEC §17 erklären (Teilsummen, Uhr `belege` vs. `brigade`, gefangene KüchenAnanas); Doku-Blöcke laufen im Prüfstand | Prüfstand Doku/Beispiele |
| U-66 ✅ (70f05a8 ff.) | `laufzeit/**`, `site/js/pizzaiolo/**`, `IR.md`, `HOST-ABI.md` (Compiler-Agent, P2) | K-098 … K-101: `rt_brigade`, `frozen_top`-Wachen, Küchenbericht/PKF, Inline-Pfad (Import `kueche_auftrag` → `-1`), Klassenindex 18 + n; HOST-ABI-Entwurf `kueche` endgültig machen – Umsetzungsentscheidungen in K-104 | tests/differenz `kueche-*`, tests/wasm (Klon-Host) |
| U-67 ✅ | `site/js/pizzaiolo/host-js.js`, `pizzaiolo.js`, `koch.js` (Compiler-Agent, P3) | K-100: `kuechenPool`, Klon-Instanzen, SAB-Protokoll, Option `koeche`, `kuechenChaos` | Differenz `wasm` vs. `wasm-koeche4` |
| U-68 ✅ | `host/**` (Native-Host-Agent, P4) | K-100: Gruppe `kueche`, `--koeche=N`, `--info` `Köche: N`, Koch-Stapel wie Hauptthread | Differenz `host-koeche4`, CI-Smoke |
| U-69 ✅ | `site/js/worker.js`, `ui/**` (UI-Agent, P5; Entscheidungen K-104 Punkt 13) | K-100: Pool vor dem Lauf, Popover „Köche: auto \| 1 \| 2 \| 4 \| 8“, Statusleiste `Köche: N`, Abbrechen beendet alle Köche | e2e |
| U-70 ✅ | `tests/differenz/**`, `tests/fuzz/**`, `e2e/**`, `pruefstand/run.js` (Harnisch-Agents, P6) | K-099/K-100: Köche-Varianten, Chaos-Planung, Fuzz-Produktionen `brigade`, Feld `koeche` ignorieren; Prüfstand optional Feld `koeche` durchreichen – erledigt, Entscheidungen K-104 Punkt 14 | tests/fuzz, tests/differenz, e2e |
| U-71 ✅ | `site/beispiele/idle/erste-pizzeria.ui-erwartet` (Idle-Agent) | erledigt: Beispiel auf `Zettel`/`binde` umgestellt (Kasse, Pizzen pro Klick, Teigschaber als Zettel; Texte und `kaufen:aktiv` gebunden; Rückrufe setzen nur Zettel, kein `zeige()` mehr); `.ui-erwartet` aus echtem Lauf neu erzeugt (18/18 Nachrichten, `fenster`/`baum` gleich, in `aendere` entfallen nur Einträge mit unverändertem Wert), `.erwartet`/`.ereignisse` unverändert | Prüfstand Beispiele, E2E „Alle Beispiele“ |
| U-72 ✅ | `site/js/pizza.js` (`MATHE_M`), `tests/wasm/laufzeit-zahlen.js` | K-137 Folge für K-111: `log`/`log10`/`log2`/`exp` im Interpreter von `Math.*` auf einen fdlibm-Port wie `WINKEL` umstellen (Vorlage `laufzeit/src/zahl.rs`), weil Chrome 156 andere Bits liefert als Node 22 und die Wasm-Laufzeit – erledigt: Port `LOGEXP` in `pizza.js` (`intern.LOGEXP`), `laufzeit-zahlen.js` 264 664 Bitvergleiche Wasm == Port == `Math.*` (Node 22), 0 Abweichungen; Gegenprobe headless Chrome 155 vs. Node 22 über 100 022 Eingaben × 4: Port 0 Abweichungen (`Math.*` dort: log 207, log10 5086, log2 13, exp 4071) | `laufzeit-zahlen.js`: Wasm == Port == `Math.*` (Node 22) |
| U-73 ✅ | `site/js/pizza.js`, `bin/pizza.js`, `tests/run-tests.js`, `tests/faelle/*/` (PROJEKTE.md **PA1**; erledigt, Präzisierungen PROJEKTE §11) | K-138 … K-141, K-144: `projekt.lade/ausDateien/pruefePfad`, `bestellt`, Ladereihenfolge, P0014 … P0019, P0020 (Grenzen), W0004, Textnormalisierung, Feld `datei`, `warnSet` mit Datei, Ananas-Ortstext, CLI mit Ordnern, Ordner-Fälle; danach die grünen Fälle aus `a19-projekte-offen.js` nach `a19-projekte.js` **verschieben** (Kiste/Bild-Fälle bleiben bis PD2 offen) | a19 (Lader-Fälle) |
| U-74 ✅ (PC1) | `durchreiche/**`, compose, nginx, Dockerfile, README (PROJEKTE.md **PC1**) | K-143: Dienst, Unit-Tests in `npm test`, hastebin/redis entfernen – erledigt: `durchreiche/` (Node ohne Abhängigkeiten), Gruppe `durchreiche` in `tests/run-tests.js`, compose/nginx/proxy/envsh/Template umgestellt, `hastebin/` entfernt | `node tests/run-tests.js durchreiche` |
| U-75 ✅ | `site/js/pizzaiolo*`, `laufzeit/**`, `host/**`, Test-Hosts (PROJEKTE.md **PA2**; erledigt, Präzisierungen PROJEKTE §11) | K-139 … K-141, K-145, K-146: Compiler auf `projekt.lade`, HOST-ABI v2 in allen Hosts, Küchenbericht, Kiste-Datensegment, Standard-Argumente, `Kiste`/`Bildchen.laden` in der Laufzeit, Differenzkorpus als Ordner | tests/differenz, tests/wasm, `cargo test` (host) |
| U-76 ✅ (PB1) | `ui/**`, `site/js/worker.js` (PROJEKTE.md **PB1**) | K-142: IndexedDB, Migration, Dateibaum, Tabs je Datei, ZIP, Worker-Protokoll – erledigt auf PA1/PD1/PD2 (Worker `quelleFuer`; Wasm-Projekte über das Flag `Pizzaiolo.projekte` mit PA2) | `npm --prefix ui test`, e2e |
| U-77 ✅ | `herd/teigling/**`, `herd/kern/**`, `herd/README.md`, `herd/glut*` (PROJEKTE.md **PD1**, **PD3**) | K-145, K-147: Vorbacker, goldene Teiglinge nativ = Wasm, Kern-Export `bildchen_teigling`, Codes 61/62, `TEXTUR`/`TEXTURBILD`/Bit 17 – erledigt (PD1, Commit „PROJEKTE PD1: …“); Glut-Texturen mit Mip-Kette nativ + Web, Referenzbilder, Messung – erledigt (PD3, Commit „PROJEKTE PD3: …“) | `cargo test` (herd), `node herd/test-kern.js`, `node herd/test-teigling.js`, E2E 13 |
| U-78 ✅ (PB2) | `ui/src/teilen.js`, `ui/src/app.js`, e2e (PROJEKTE.md **PB2**) | K-143: Teilen-UI mit Versionen und Schlüssel, App-Link `@n`, EXE aus Projekt – erledigt: Client gegen die Durchreiche (`ui/test/teilen.mjs`), Dialog mit Neue Version/Neuer Link/Schlüssel/Löschen, Code-/App-Link mit `@n` und F6, E2E gegen den echten Dienst; EXE aus Mehrdatei-Projekten (auf PA2) | e2e 06, 11, 18 |
| U-79 ✅ | `scripts/beispiele.js`, `site/beispiele/**`, `site/js/doku/**` (PROJEKTE.md **PB3** ✅, **PB4** ✅, **PB5** ✅) | K-144, K-145: Beispiele als Ordner und Doku-Kapitel „Projekte und Dateien“ erledigt (PB3); Imperium als Projektordner (14 Dateien, `zustand.pizza`, Rezepturen gegen den Kreis Panels ↔ Ablauf), Übergangsleser entfernt – erledigt (PB5, Commit „PROJEKTE PB5: …“); offen Herd-Beispiele mit Bilddateien + `rezeptbuch`/`kiste` (PB4) | Prüfstand Beispiele/Doku, `node scripts/beispiele.js --pruefe` |
| U-80 ✅ | `site/js/pizza/` (`std/kiste.js`, `herd/`), `bin/pizza.js`, `tests/faelle/projekt-{kiste,bilder}/`, `pruefstand/faelle/a19-*` (PROJEKTE.md **PD2**; erledigt, Präzisierungen PROJEKTE §11) | K-145, K-146: `Kiste.text/zeilen/gibts/liste`, `Bildchen.laden` (gleicher Pfad = dasselbe Bildchen, Kern-Codes 3/61/62), Vorbacken aller Bilder vor dem Start mit Cache-Prüfung (`optionen.teiglinge`/`vorbacker`), P0020 Teigmenge, HOST „Vorbacker fehlt“, Herd-Erkennung `Bildchen.…`, CLI; die 19 Fälle aus `a19-projekte-offen.js` nach `a19-projekte.js` verschoben (Datei entfällt) | a19, tests/faelle `projekt-kiste`/`projekt-bilder`, CLI |

Doku-Aufträge (U-07) im Detail – aus der Doku-Prüfung des Klärungs-Agenten (Abweichungen Doku ↔ Interpreter/SPEC):
10:typen (karton in margherita, K-034) · 20:pf-teig (`istAufgegangen`, K-035) · 20:pf-lieferung (`wennDa` + `warte`
klingelt sofort, §14.3; `istGeliefert`, `warte()` ohne max, Trinkgeld kumuliert, Ananas erst bei `wert()`) ·
10:operatoren/10:methoden-lambdas („Nur in leer-Methoden“, K-036; Blech/Speisekarte `==` nach Identität; Enum `<`) ·
10:vererbung (Basiskonstruktor-Pflicht, K-037) · 10:programmaufbau/30:ref-keywords (`hauptgang`-Signatur K-033;
`Bestellannahme`, `Bote.schreibe/leeren` im Spickzettel) · 30:std-* (fehlende Methoden `endetMit`, `istLeer`, `alsText`,
`potenz`, `runden(x, n)`, variadische `max/min`, `kopie`, `Speisekarte.istLeer`, `inMinuten`, `Dauer / Dauer`, `summe` auf
Dauern, `rufe`, benannte `start:`/`stellen:`; Rückgabewerte von `entferne`/`setze`/`hinzu`; Leer-Fälle; Mutation vs. Kopie
kennzeichnen; Speisekarten-Reihenfolge und Schlüsseltypen K-017; Rundung „kaufmännisch“ K-048; `alsZahl`-Grammatik K-007;
Textform-Tabelle aus SPEC §5 übernehmen – der Querverweis „Kapitel Ausdrücke“ ist tot; Tipp „Methoden lieber auf Variablen“
streichen) · 20:stuecke-ownership (heute `pf-schieb`; Besitz-/Stück-Teil mit K-105 entfallen) · 20:pf-ofen („über 485“, positional) ·
20:pf-schneiden (`auto` K-038, `/ 0` RechenAnanas, n > Länge) · 20:pizza-literale (Abschnitt mit K-105 entfernt) · 30:ref-codes (W0003 pro
Methode, W0666 pro Programm) · 30:ref-playground (Zeitlimit-Text an UI angleichen, K-044) · 10:kontrollfluss (Bereich rückwärts, K-021).

## Hinweise an den Koordinator
- Projekte (PROJEKTE.md, Paket P0 „Vertrag“): K-138 … K-147 festgehalten (Status offen), Vertragstext in SPEC §2.1 … §2.6, §11.2,
  §14.5, §14.7, §14.8, §18.5, ARCHITEKTUR §1–§3/§6, HOST-ABI v2, WASM §4, HERD.md §12.1 (Bildpaket-Nummern und Kern-Codes reserviert);
  76 Fälle in `a19-projekte-offen.js` (rot bis PA1/PD2; seit PA1/PD2 alle grün in `a19-projekte.js`). Aufträge U-73 … U-79 = Pakete PA1 … PB5, U-80 = PD2. HOST-ABI v2 ist **Vertrag**;
  seit PA2 in Compiler, Laufzeit und allen Hosts umgesetzt.
- Theke v7 (Wünsche des Idle-Redesigns): K-125 (`Zettel.aus(fn)`, abgeleiteter Zettel = Bindung ohne Zutat) und K-126 (Stil `spalten`,
  Spaltengewichte der Tabelle) festgehalten, SPEC §16.10; umgesetzt in Interpreter + Wasm (bitgleich), Renderer (`colgroup`), Host neu gebaut.
  Protokollsichtbar: Erlaubt-Text der Stile endet auf `…, senkrecht, spalten` (Fälle/Prüfstand angepasst; neu a17-theke-v7).
  Merge-Hinweis Multithreading-Branch: `laufzeit/src/namen.rs` hängt `aus` als 207 an (NAMEN 208).
- Theke v6 (Wünsche des Idle-Redesigns, THEKE-ERWEITERUNGEN §12): K-120 … K-124 festgehalten, SPEC §16.9; umgesetzt in Interpreter + Wasm
  (a732d3e – `senkrecht`, `marke`; bitgleich), Renderer (b6d4177 – `senkrecht`, `zeilen` an Abschnitt/Tabelle, feste Innenbreite `breite − 40`,
  Marke über dem Tab), UI (03d6c1e – Vorschau nimmt die Programmgröße je Lauf), Host neu gebaut (Renderer eingebettet). Protokollsichtbar:
  Erlaubt-Text der Stile endet auf `…, senkrecht`, Bindbar-Liste auf `…, hinweis, marke` (Fälle/Prüfstand angepasst; neu a16-theke-v6).
  Merge-Hinweis Multithreading-Branch: `laufzeit/src/namen.rs` hängt `marke` als 206 an (NAMEN 207).
- Theke v5 (Nutzerwunsch „event-driven UI, kein Repaint je Frame“): K-116 … K-119 festgehalten, SPEC §16.8, THEKE.md §2/§8; umgesetzt
  und bitgleich in Interpreter (a07c1f1, ce98d85), Wasm-Laufzeit (75b2b0e, 67c446f, 1b431e7 – Art 24, Namen 203–205), Doku/Beispiele (6feefdc);
  Renderer und Host unverändert. `test:differenz` 1040 Fälle ohne Abweichung, Host 55/55. **K-117 ist protokollsichtbar** (identische Setzvorgänge
  senden nichts mehr): alle `.ui-erwartet` der Theke-Beispiele neu erzeugt; offen nur `idle/erste-pizzeria` (U-71, rot bis zur Neuerzeugung).
  Messung `node bench/theke-zettel.js --alt tmp/pizza-alt.js` (600 Takte): `aendere`-Einträge −77 %, Felder −86 %, Schritte −48 %.
- Theke v4 (Wünsche W1–W7 des Idle-Agenten): K-107 … K-113 festgehalten, SPEC §16.7, THEKE.md §8; umgesetzt und abgenommen in Interpreter
  (6cfa564), Wasm-Laufzeit (793acac, fdlibm-Port für `Mathe.log/log10/log2/exp`), Renderer (07fd5b3) und Doku-Referenz (845611c … 7724990);
  `test:differenz` 1006 Fälle ohne Abweichung, Host nur neu gebaut. Das Idle-Spiel darf jetzt selbst umstellen (Reiter `setzeTitel`/`sichtbar`,
  klappbare Abschnitte, `Auswahl` für die Kaufmenge, `Tastatur` in den Minispielen, `Mathe.log` für Max-Kauf, `stil("zeilen", n)`).
  Merge-Hinweis Multithreading-Branch: `laufzeit/src/namen.rs` hängt 12 Namen 190–201 an (`Auswahl`, `Tastatur`, `optionen`, `setzeOptionen`,
  `klappbar`, `zu`, `beiTaste`, `log`, `log10`, `log2`, `exp`, `E`) – der Branch endet nach `farbe` (188) mit `brigade`, `KüchenAnanas`
  und kennt `namensraum` (189) nicht: beide Enden anhängen, Konstanten neu nummerieren, `laufzeit.wasm` neu bauen (`ANANAS_BAUM` bleibt).
- Küchenbrigade (THREADS.md, Nutzerentscheidungen F1–F10 wie empfohlen): K-097 … K-100, SPEC §17 (THREADS §2/§3 damit
  abgelöst; THREADS bleibt Plan für §4–§6); HOST-ABI-Gruppe `kueche` als Entwurf; Aufträge U-63 … U-70 (U-63 erledigt in
  72cb857 ff., U-64 in 37c88f2). P1 abgenommen: `a14-kueche.js` (62 Fälle, nach dem master-Merge +1 für Theke v3 in S4) grün; die vier Vertragslücken des Interpreter-Agenten
  sind in K-101 wie umgesetzt entschieden (Rohling/Pizza-Sicht kartonfähig, Stück-P0002 = Arbeit der Stücke 1 … k, `neu Zutat()`
  → RohlingAnanas, Wachen-Reihenfolge Operanden → Ziel → Wache → eigene Prüfungen) – P2 (U-66) muss sie nachbauen.
- K-095 (Befund Pizza-Imperium): `Speisekarte.hole(k[, ersatz])` wie `Vorratskammer.hole` – Interpreter und Wasm-Laufzeit umgesetzt
  (Klärungs-Agent), Host unverändert (Laufzeit steckt im `.pkarton`); Doku-Tabelle nachgetragen (U-60 ✅).
- Theke (THEKE.md): als SPEC §16 übernommen, K-056 … K-075 festgehalten (K-061 per Nutzerentscheidung: `schliesse` am Programmende, offen bis U-34) und an die Interpreter-Auslegungen (da07b46) und den Renderer (c279044, d9c9090) angeglichen; `a13-theke.js` grün; offen nur noch K-061 (`a12-theke-offen.js`, Interpreter-Umsetzung U-34 läuft). Der Prüfstand unterstützt `uiEreignisse`, `ui`, `.ereignisse`, `.ui-erwartet` und Doku-`uiEreignisse`/`uiErwartet`.
- Theke v3 Animationen (Nutzerwunsch): K-090 … K-092 festgehalten, SPEC §16.6, THEKE.md §8; Interpreter umgesetzt (U-56, aed3450),
  Fälle in a13 (a12 leer); Lücken aus der Umsetzung als K-093 (`animiere()`/`schwebe()` ohne Argument) und K-094 (alle Parameter
  auch benannt) festgehalten – Interpreter entspricht, kein neuer Auftrag. Renderer umgesetzt (U-58, c2b1bd3, bbf5092); Rückfragen des
  Renderer-Agenten entschieden: Schwebetexte am selben Anker stapeln sich senkrecht (kleinster freier Platz, 20 px je Zeile), Sichtbar-
  halten festgehalten, `reiter` ist Behälter für `uebergang`, leerer Schwebetext erzeugt kein Element, kein Fenstermitte-Ersatz für
  versteckte `bei`-Zutaten (K-091 … K-093 ergänzt). Offen: U-57 (Wasm; pizzaiolo-Fallback auf den Interpreter, abaf357), U-59 (Doku/Idle).
- K-088: Vorrat-Namensräume (Beispiel-Tabs vs. eigene Tabs), CLI `--vorrat-loeschen <name>`/`--vorrat-loeschen-alle`, Doku-Block-Felder `zufallsSaat`/`vorrat`/`vorratErwartet`/`echtzeit` (Prüfstand umgesetzt).
- Zufall/Vorratskammer (Nutzerwünsche „RNG“, „State“): K-077 … K-081 festgehalten, SPEC §15.4 und §11; Interpreter ce303cb entspricht (10 Fälle in a10 grün); offen: CLI/UI/Host/Compiler (U-38 … U-44).
- Theke v2 (Takt zuerst, Nutzerentscheidung): K-084 … K-087 aus THEKE-ERWEITERUNGEN.md übernommen, SPEC §16.5; 8 offene Fälle in a12, 2 in a11 (Zahlformat); Aufträge U-48 … U-52.
- Interpreter-Commit 0d34810 setzt U-01…06, 13, 16, 18, 21 um; die 13 a11-Fälle wurden nach a10 verschoben, a11 ist leer (Konvention bleibt).
- Von den im Auftrag genannten Beispielen waren Pizza-Literal, W0032, Panik-Banner, Schrittzählung, Zahlformatierung,
  Blech-Mutation und `karton` je Typ bereits in SPEC §14 (Interpreter-Agent) geklärt; dieses Protokoll bestätigt und
  ergänzt sie (K-001, K-002, K-005, K-010, K-017, K-030) und fügt die neuen Punkte aus EINGABE/HOST-ABI hinzu.

### K-218 Laufzeit: Die Spielschleife räumt auf
- **Frage:** Programmwerte gab die Wasm-Laufzeit nie frei. Ein Spiel legt je Takt und je Menü Texte, Listen und Objekte an; nach einer langen Sitzung war der Kühlschrank voll
  (PizzaFactory: 374 geöffnete Karten = 563 MiB).
- **Entscheidung:** Mark & Sweep ohne Verschieben, nur an einer Stelle: in `backe`, nachdem ein Bild fertig ist und kein Rückruf läuft. Kein beobachtbarer Unterschied.
- **Was frei werden kann:** nur Blöcke, die seit dem Eintritt in diese Spielschleife entstanden sind. Funktionen darunter auf dem Stapel (das Hauptprogramm, das `backe` gerufen
  hat) stehen seitdem still; ihre Lokale im Wasm-Stapel, die niemand lesen kann, können solche Blöcke also nicht kennen.
- **Die Laufzeit selbst:** Zeiger in Rust-Lokalen können in Wasm-Lokalen liegen, wo die Suche sie nicht sieht. Deshalb lebt alles, was ein Bild anlegt, in einer eigenen, nie
  eingebetteten Funktion (`ein_bild`); beim Aufräumen hält `backe` nur Zahlen und die Funktion von vor der Schleife. Eine zweite Schleife oder eine im Rückruf (auch aus Kniff, Klang,
  Stammtisch) beginnt oberhalb von allem, was ihre Aufrufer halten können.
- **Wächter:** Jedes `dealloc` prüft, ob der Block noch lebt (`gib_ab`). In der Probe endet das Programm sonst sofort; im Betrieb bleibt der Block liegen, statt doppelt vergeben zu werden.
- **Wurzeln** – jedes 4-Byte-Wort, das in einen neuen Block zeigt (auch mitten hinein), hält ihn:
  - Schattenstapel der Laufzeit und belegter Teil des Argumentstapels,
  - Programmdaten: globale Variablen, Konstanten,
  - die ganze Halde von vor der Schleife: alte Objekte, Lambdas samt eingefangener Variablen (`Zelle`), das Hauptprogramm,
  - statische Daten der Laufzeit, also alles, was sie selbst hält: Klassen, statische Felder und Namen (`klassen.rs`, `text.rs`), Öfen, Lieferungen, Zeitschlange und Kühlschrank-Cache
    (`pf.rs`: `OEFEN`, `LIEFERUNGEN`, `SCHLANGE`, `CACHE`), Herd-Welt, Kniffe, geladene Modelle und Bildchen (`herd.rs`), Klänge, Schalle und Ende-Rückrufe (`klang.rs`), Vorratskammern
    (`vorrat.rs`), Stammtisch-Rückrufe (`stammtisch.rs`), Theke, Zwischenablage, Link, die schwebende Ananas.
  - Herd-Kern, Klang-Erzeuger und Hosts bekommen nie Zeiger auf Programmwerte, nur Nummern und Kopien.
- **Adresse als Kennung:** Der Kühlschrank-Cache kennt Objekte im Schlüssel nur nach Adresse; der Eintrag hält sie jetzt (`halten`). Sobald es Zettel-Bindungen der Theke gibt
  (`QUELLEN`, `ZIELE`) oder eine `brigade` lief (Köche rechnen mit der Haldenspitze), räumt das Programm nicht mehr auf.
- **Wann:** ab 8 MiB Neuem in einem Bild, das ohnehin stockte (≥ 3 Takte nachgeholt, etwa nach der Rückkehr aus dem Hintergrund); ab 32 MiB ohne Finger und Taste; ab 64 MiB immer. Lebt
  mehr als 32 MiB, wachsen die Grenzen mit; bei kleinem Kühlschrank sinken sie.
- **Nativer Host:** Markieren und Kehren führt er über `herd_kehre` selbst aus (derselbe Quelltext `laufzeit/src/kehren.rs`, geprüfte Zugriffe); gedeutet dauerte es ein Vielfaches.
- **Abschalten:** `"aufraeumen": false` in `pizza.json`, JS-Option `aufraeumen: 2`, nativer Host `PIZZA_AUFRAEUMEN=2`. Stufe 1 räumt nach jedem Bild auf und überschreibt Freies (Probe für Tests).
- **Betroffen:** WASM.md §2, HOST-ABI.md §2/§3, PROJEKTE.md §1.2, IR.md, `laufzeit/src/{muell,kehren}.rs`, `host/src/kehren.rs`. **Status:** umgesetzt.

### K-219 Herd: Bilder und Modelle wieder freigeben
- **Frage:** Geladene Bilder und Modelle blieben bis zum Programmende im Kern und auf der Grafikkarte. Ein Vorspann mit großen Bildern belegt so im ganzen Spiel Speicher.
- **Entscheidung:** `bildchen.entlade()` und `modell.entlade()`, von Hand. Kein Zählen von Verweisen: Teile, Beläge und Kopien halten nur IDs, und wann ein Bild wirklich nicht mehr
  gebraucht wird, weiß das Programm.
- **IDs** bleiben vergeben und werden nie neu benutzt (sonst zeigte ein altes Teil plötzlich ein fremdes Bild). Eine freigegebene ID zeichnet nichts und ist kein Fehler; nur neu setzen
  oder `herd.modell` damit wirft (Kern-Code 68).
- **Bildpaket:** Abschnitt `ENTLADEN = 6`, nur wenn etwas frei wurde; Programme ohne `entlade()` senden dieselben Bytes wie zuvor. Der Szenen-Hash enthält die Freigabe.
- **Glut:** Eine Schicht behält ihre Nummer, weil `STREU`-Instanzen sie fest tragen. Deshalb schrumpft ein Array nur am Ende; Lücken füllt das nächste Bild derselben Größenklasse.
- **Streu:** Der Kern baut Streu, deren Belag ein freigegebenes Bild benutzte, sofort beim `entlade()` neu und sendet sie im nächsten Bildpaket – nicht erst im nächsten Takt. Sonst
  zeigte sie das Bild, das ihre alte Schicht übernimmt.

### K-220 Herd: Große Bilder laden ohne Vielfaches im Speicher
- **Frage:** Ein Modell mit 37 MiB Bildern (vier Blätter samt Mipmaps) ließ den Speicher von `kern.wasm` beim Laden von 12 auf 250 MiB wachsen, und Wasm-Speicher schrumpft nie.
- **Ursachen:** Austauschpuffer, eine zweite Kopie jedes Modellbilds (`weitere_bilder`, nie gelesen), die Bilder selbst und das erste Bildpaket lagen zugleich im Speicher. Das Paket wuchs
  dabei in Verdopplungen, und der Allocator des Kerns rundete jedes Stück auf eine Zweierpotenz auf (37 → 64 MiB).
- **Entscheidung:** Vom Teig bleibt nur eine Kopie. Der Austauschpuffer gibt nach einem Teig über 1 MiB seinen Platz her, das Bildpaket holt ihn sich auf einmal und behält ihn nicht länger
  als ein Bild. Im Wasm belegen Stücke über 64 KiB ganze Seiten und verschmelzen beim Freigeben mit ihren Nachbarn; kleine Stücke gehen wie bisher über Größenklassen.
- Szene, Bildpaket und ABI bleiben Byte für Byte gleich. Gleiches Beispiel jetzt: 7 → 83 MiB.

### K-221 Teiglinge und Modellteige liegen gepackt im Modul
- **Frage:** Ein Spiel mit gezeichnetem Vorspann hatte 103 MiB Modul, davon 61 MiB rohe Bildpunkte. Der native Host hält das passive Segment für die ganze Laufzeit im Speicher, die APK trägt es ungepackt.
- **Nachtrag:** Bilder liegen seit K-223 als Datei im Modul; gepackt werden nur noch Modellteige.
- **Entscheidung:** Der Compiler packt Bilder und Modelle (`TEIGPACK`, Rohlänge, ein LZ4-Block; `herd/teigling/src/packung.rs`), der Kern entpackt sie beim Laden (`herd/kern/src/packung.rs`). Spart es
  weniger als ein Achtel, bleibt der Teig roh; rohe Teige nimmt der Kern weiter an.
- **Warum LZ4:** Der Kern entpackt nativ und ohne neue Abhängigkeit, 40 Zeilen; gleiche Eingabe ergibt gleiche Bytes. Klänge bleiben roh, sie gewinnen kaum etwas.
- **Unverändert:** Teigmenge (P0020 zählt weiter roh), Zwischenspeicher, Interpreter, Szene, Bildpaket. Ein Host vor diesem Stand kennt die Packung nicht und meldet das Bild als unlesbar.

### K-222 Herd: `Bild` mit Ausschnitt, Maske, Saum und Tusche
- **Frage:** Ein gemalter Vorspann soll Strich für Strich und mit laufenden Farbrändern erscheinen, in voller Auflösung. Über Flächen im Raum mit `Belag.schwelle` ging das nur mit harten
  Kanten, und die Farbkurve der 3D-Darstellung verschob die Töne.
- **Entscheidung:** Alles am 2D-Teil `Bild`; 2D wird nach der 3D-Darstellung unverändert in sRGB gezeichnet. Die Maske ist ein zweites Bildchen, je Takt ändert sich nur eine Zahl (`stand`).
- **Weiche Stufe** statt gerader: Bei schmalem Saum wirkt der Rand sonst wie eine Linie. `stand` · (1 + `saum`), damit bei 1 auch Weiß ganz deckt; ab 1 entfällt die Maske ganz.
- **`tusche`** erspart ein zweites Bild: dasselbe geladene Bildchen einmal als Linien, einmal in Farbe.
- **Kosten:** Der längere Shader läuft nur in Bildern, in denen ihn ein `Bild` braucht (eigene Pipeline). Programme ohne die neuen Felder senden dieselben Bytes wie zuvor.

### K-223 Bilder dekodiert der Kern beim Laden; 200 Dateien, 20 MiB
- **Frage:** Ein Vorspann mit vielen großen Gemälden lag als Bildpunkte im Modul und scheiterte an der Teigmenge, obwohl nie mehr als zwei Bilder zugleich geladen sind. Und ein Bild dieser Größe am Stück
  zu dekodieren, hält das Spiel an.
- **Entscheidung:** Im Modul liegt die PNG- oder JPEG-Datei. Der Kern dekodiert sie mit demselben Code wie der Vorbacker (`herd/teigling`, nur Ganzzahlen): ein Dekoder für alle Motoren, also bitgleich.
- **Grenze am richtigen Ort:** 64 MiB gelten für **zugleich geladene** Texturen und melden sich beim Laden. Die Teigmenge (P0020) zählt nur noch Modelle. Programme, die bisher starteten, laden weiter alles.
- **`nebenbei: ja`** verteilt Dekodieren, Mipmaps und den Weg zur Grafikkarte auf Takte. Gezählt wird Arbeit, nie Zeit: Sonst wäre `fertig()` je Gerät in einem anderen Takt wahr und Wiederholungen liefen auseinander.
- **Projektgrenzen:** 200 Dateien und 20 MiB statt 100 und 8. Je Datei bleiben es 2 MiB. Die Anfragegrenzen des Teilen-Dienstes für Blobs wachsen mit (Burst 240 und 600).
- **Unverändert:** Szenen- und Paket-Hashes beim Laden am Stück. `bildchen_teigling` bleibt für ältere Module; neue Module brauchen einen Host ab diesem Stand.
