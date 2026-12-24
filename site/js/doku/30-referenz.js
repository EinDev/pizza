/* pizza v3.1 – Doku: Standardbibliothek (500–599, ohne 591–598 = Herd in 40-herd.js) & Referenz/Toolchain (600–699) – Doku v2 */
(function () {
  "use strict";
  const ziel = typeof self !== "undefined" ? self : globalThis;
  const z = (...zeilen) => zeilen.join("\n");
  const STD = "Standardbibliothek";
  const REF = "Referenz";
  const tab = (zeilen, kopf) => ({ art: "tabelle", kopf: kopf || ["Methode", "Was sie tut", "Beispiel"], zeilen });

  (ziel.PIZZA_DOKU = ziel.PIZZA_DOKU || []).push(
    // ------------------------------------------------------------------
    // Standardbibliothek
    // ------------------------------------------------------------------
    {
      id: "std-bote",
      gruppe: STD,
      ordnung: 500,
      titel: "Bote – Ausgabe",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "Der `Bote` bringt deine Werte an den Tisch – also in die Konsole. Er ist immer da, du musst nichts importieren." },
        { art: "bild", src: "img/doku/re-bote.svg", alt: "Zwei Lieferwege: Bote.sage bringt normale Ausgabe in die Konsole, Bote.fehler bringt rote Fehlerausgabe.", unterschrift: "Zwei Lieferwege: `sage` für normale Ausgabe, `fehler` für die rote Fehlerspur." },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 1,
          code: z(
            "Bote.sage((\"Bestellung Nr. \" + 42));",
            "Dauer backzeit = 90s;",
            "Bote.sage((backzeit));",
            "Bote.sage(([1, 2, 3]));",
            "Bote.fehler((\"Kein Basilikum mehr!\"));"
          )
        },
        { art: "ausgabe", text: z("Bestellung Nr. 42", "1min 30s", "[1, 2, 3]", "Kein Basilikum mehr!") },
        {
          art: "details",
          titel: "Alle Methoden des Boten",
          inhalt: [
            tab([
              ["`sage(x)`", "Gibt `x` als Text aus, danach kommt ein Zeilenumbruch. `Bote.sage()` ohne Argument gibt eine leere Zeile aus.", "`Bote.sage((\"Ciao!\"));`"],
              ["`schreibe(x)`", "Wie `sage`, aber **ohne** Zeilenumbruch – für Fragen an den Gast und Spielfelder.", "`Bote.schreibe((\"Tisch? \"));`"],
              ["`fehler(x)`", "Wie `sage`, aber auf die Fehlerausgabe (in der Konsole rot). Der Exit-Code bleibt gleich.", "`Bote.fehler((\"Kein Basilikum mehr!\"));`"],
              ["`leeren()`", "Wischt die Konsole sauber (im Terminal: Bildschirm löschen).", "`Bote.leeren();`"]
            ]),
            { art: "text", md: "Mehrere Argumente werden mit Leerzeichen verbunden: `Bote.sage(\"Tisch\", 4)` gibt `Tisch 4` aus. Wie man den Gast etwas **fragt**, steht unter *Ein- und Ausgabe: Bestellannahme*." },
            { art: "hinweis", ton: "info", md: "Die doppelten Klammern in `Bote.sage((x));` haben keine Bedeutung – sie sind nur stilistisch erwünscht." }
          ]
        },
        {
          art: "details",
          titel: "Wie Werte als Text aussehen",
          inhalt: [
            { art: "text", md: "So erscheinen Werte bei `Bote.sage`, bei `+` mit einem Text und bei `alsText()`:" },
            {
              art: "tabelle",
              kopf: ["Wert", "Text"],
              zeilen: [
                ["Ganzzahl / Kommazahl", "wie gewohnt: `8`, `7.5`, `0.1`; sehr groß/klein mit Exponent: `1e+21`; dazu `NaN`, `Infinity`"],
                ["`ja` / `nein`", "`ja` / `nein`"],
                ["`karton`", "`karton`"],
                ["Text", "roh, ohne Anführungszeichen"],
                ["Blech", "`[1, 2, 3]` – Texte darin ohne Anführungszeichen"],
                ["Speisekarte", "`{a: 1, b: 2}`"],
                ["Dauer", "`1min 30s`, `90ms`, `2h`, `3d 4h`; größte Einheit zuerst, Nullteile fallen weg; `0ms`; negativ mit `-`"],
                ["Objekt", "Ergebnis von `alsText()`, sonst `Klassenname@N` (N = laufende Nummer ab 1)"],
                ["Ananas", "`Typ: Nachricht`"],
                ["Funktion", "`<Funktion>`"]
              ]
            },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "klasse Gast { }",
                "Bote.sage((neu Gast()));",
                "Bote.sage((\"Blech: \" + [\"a\", \"b\"]));",
                "Bote.sage((90s + 250ms));",
                "Bote.sage((0.1 + 0.2));"
              )
            },
            { art: "ausgabe", text: z("Gast@1", "Blech: [a, b]", "1min 30s 250ms", "0.30000000000000004") },
            { art: "hinweis", ton: "pizza", md: "`0.30000000000000004` ist kein Rechenfehler von pizza, sondern ganz normales Kommazahl-Krümeln. Für Geld gibt es `währung(\"€\")` – zwei Stellen, Komma, Währungszeichen." }
          ]
        }
      ]
    },
    {
      id: "std-eingabe",
      gruppe: STD,
      ordnung: 505,
      titel: "Ein- und Ausgabe: Bestellannahme",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "Mit der `Bestellannahme` fragt dein Programm den Gast etwas und wartet auf seine Antwort – eine Zeile pro Bestellung. Der `Bote` bringt Frage und Antwort an den Tisch. So entstehen interaktive Programme und Spiele." },
        { art: "bild", src: "img/doku/re-bestellannahme.svg", alt: "Bestelltresen: Der Gast tippt 3 und Enter. Die Bestellannahme macht daraus einen Bon (lies oder liesZahl) und reicht ihn an dein Programm weiter. Auf dem Rückweg bringt der Bote mit schreibe die Frage und mit sage die Antwort. Geht der Gast (Strg+D), kommt ein leerer Karton an.", unterschrift: "Der Gast tippt, die Bestellannahme reicht eine Zeile weiter, der Bote antwortet. Ist der Gast weg, kommt `karton`." },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 1,
          eingabe: ["Luigi", "3"],
          code: z(
            "margherita name = Bestellannahme.frage(\"Wie heißt du? \");",
            "falls (name == karton) {",
            "    Bote.sage((\"Schade – der Gast ist schon weg.\"));",
            "} sonst {",
            "    funghi stücke = Bestellannahme.frageZahl(\"Wie viele Stücke? \", 1);",
            "    Bote.sage((\"Ciao \" + name + \", \" + stücke + \" Stück kommen!\"));",
            "}"
          )
        },
        { art: "ausgabe", text: "Wie heißt du? Wie viele Stücke? Ciao Luigi, 3 Stück kommen!" },
        { art: "text", md: "Hier hat der Gast `Luigi` und `3` getippt. Das Programm wiederholt die Eingaben nicht – in der Konsole siehst du sie trotzdem, weil die Konsole mitschreibt. Im Playground erscheint unter der Konsole ein Eingabefeld, sobald das Programm fragt." },
        {
          art: "details",
          titel: "Alle Methoden der Bestellannahme",
          inhalt: [
            tab([
              ["`lies()`", "Nächste Zeile als Text, genau so, wie getippt (nichts wird abgeschnitten). Ist der Gast weg: `karton`.", "`margherita z = Bestellannahme.lies();`"],
              ["`frage(text)`", "Schreibt `text` (ohne Zeilenumbruch) und liest dann eine Zeile – wie `Bote.schreibe(text)` + `lies()`.", "`Bestellannahme.frage(\"Name? \")`"],
              ["`liesZahl()` / `liesZahl(ersatz)`", "Nächste Zeile als Zahl. Keine Zahl → `TypAnanas` (die Zeile ist dann verbraucht). Gast weg → `karton` bzw. `ersatz`.", "`Bestellannahme.liesZahl(0)`"],
              ["`frageZahl(text)` / `frageZahl(text, ersatz)`", "Wie `frage`, aber als Zahl – mit denselben Regeln wie `liesZahl`.", "`Bestellannahme.frageZahl(\"Tisch? \", ersatz: 1)`"],
              ["`hatMehr()`", "Kommt noch eine Zeile? Bei vorgegebener Eingabe `nein`, sobald alles gelesen ist. Im Playground, wo der Gast live tippt, immer `ja` – bis er die Eingabe beendet.", "`solange (Bestellannahme.hatMehr()) { … }`"]
            ]),
            { art: "text", md: "Zur Ausgabe gehören `Bote.schreibe(x)` (ohne Zeilenumbruch), `Bote.sage(x)` (mit Zeilenumbruch) und `Bote.leeren()` (Konsole wischen):" },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Bote.schreibe((\"Ofen heizt\"));",
                "für (salami i : [1 .. 3]) { Bote.schreibe((\".\")); }",
                "Bote.sage((\" fertig!\"));"
              )
            },
            { art: "ausgabe", text: "Ofen heizt... fertig!" }
          ]
        },
        {
          art: "details",
          titel: "Wenn der Gast geht: karton und der Ersatzwert",
          inhalt: [
            { art: "text", md: "Das Ende der Eingabe heißt **EOF** (*end of file*). Im Playground beendest du die Eingabe mit **Strg+D** oder dem Knopf **Ende** neben dem Eingabefeld, im Terminal mit Strg+D (Windows: Strg+Z, dann Enter). Ab dann liefert jeder Leseversuch `karton`, und `hatMehr()` sagt `nein` – für immer, auch beim nächsten Aufruf." },
            { art: "hinweis", ton: "warnung", md: "`karton` passt nicht in `salami` oder `funghi`. `salami n = Bestellannahme.liesZahl();` endet am Eingabeende also mit einer `TypAnanas`. Prüfe vorher auf `karton` – oder gib einen **Ersatzwert** mit." },
            { art: "text", md: "Der Ersatzwert (`liesZahl(ersatz)`, `frageZahl(text, ersatz)`, auch benannt `ersatz: …`) wird **nur** am Eingabeende zurückgegeben. Tippt der Gast Unsinn, gibt es trotzdem eine `TypAnanas`. Hier ist die Eingabe schon zu Ende:" },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "salami tisch = Bestellannahme.frageZahl(\"Tisch? \", ersatz: 1);",
                "Bote.sage((\"→ Tisch \" + tisch));"
              )
            },
            { art: "ausgabe", text: "Tisch? → Tisch 1" },
            { art: "text", md: "Eine Rechnung, die Zahlen liest, bis nichts mehr kommt:" },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              eingabe: ["8", "9,5", "1.5"],
              code: z(
                "funghi summe = 0;",
                "solange (Bestellannahme.hatMehr()) {",
                "    summe += Bestellannahme.liesZahl(ersatz: 0);",
                "}",
                "Bote.sage((\"Rechnung: \" + summe.währung(\"€\")));"
              )
            },
            { art: "ausgabe", text: "Rechnung: 19,00 €" },
            { art: "hinweis", ton: "pizza", md: "Spiele **müssen** `karton` als „Der Gast ist gegangen“ behandeln und sauber enden. Wer einfach weiterfragt, redet mit einem leeren Tisch." }
          ]
        },
        {
          art: "details",
          titel: "Welche Texte sind Zahlen?",
          inhalt: [
            { art: "text", md: "`liesZahl`, `frageZahl` und `Text.alsZahl()` verstehen dieselben Zahlen. Leerraum am Anfang und Ende wird ignoriert, dann gilt:\n\n- optional `+` oder `-` vorne,\n- Ziffern, gern mit `_` gruppiert (`1_000`),\n- optional Nachkommastellen mit **Punkt oder Komma**: `2.5` und `2,5` sind gleich.\n\nNicht erlaubt: Hex (`0x1A`), Exponent (`1e3`), `.5` oder `5.` ohne Ziffer auf beiden Seiten, `Infinity`, `NaN`. Das gibt eine `TypAnanas` mit der Meldung `'<eingabe>' ist keine Zahl.`" },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              eingabe: [" 1_000 ", "2,5", "1e3"],
              code: z(
                "für (salami runde : [1 .. 3]) {",
                "    probier {",
                "        Bote.sage((Bestellannahme.liesZahl()));",
                "    } verbrannt (TypAnanas a) {",
                "        Bote.sage((a.nachricht()));",
                "    }",
                "}"
              )
            },
            { art: "ausgabe", text: z("1000", "2.5", "'1e3' ist keine Zahl.") }
          ]
        },
        { art: "hinweis", ton: "info", md: "Fertige interaktive Spiele findest du unter **Beispiele → Spiele**: Zahlenraten, Tic-Tac-Toe gegen Diavolo, Siebzehn und Pizza, Pizzen versenken, Vier Oliven, Snake und die Türme von Hanoi. Öffnen, backen, mitspielen." }
      ]
    },
    {
      id: "std-uhr",
      gruppe: STD,
      ordnung: 510,
      titel: "Uhr – simulierte Zeit",
      tier: 2,
      inhalt: [
        { art: "kurz", md: "Die `Uhr` tickt nicht echt: Jeder Programmschritt kostet genau **1 ms**. Darum kommt bei jedem Lauf exakt dasselbe heraus." },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 2,
          code: z(
            "Dauer start = Uhr.jetzt();",
            "Uhr.vorspulen(20min);          // Teig gehen lassen …",
            "Dauer gewartet = Uhr.jetzt() - start;",
            "Bote.sage((gewartet >= 20min));",
            "Bote.sage((gewartet < 21min));"
          )
        },
        { art: "ausgabe", text: z("ja", "ja") },
        {
          art: "details",
          titel: "Alle Methoden der Uhr",
          inhalt: [
            tab([
              ["`jetzt()`", "Dauer seit Programmstart.", "`Dauer t = Uhr.jetzt();`"],
              ["`vorspulen(d)`", "Die Uhr springt um die Dauer `d` vor (eine Zahl gilt als Millisekunden) – praktisch, um Haltbarkeiten (`@Kühlschrank`) zu testen. Rückwärts geht nicht, und über 2^53 Millisekunden (rund 285 000 Jahre) auch nicht: `RechenAnanas`.", "`Uhr.vorspulen((3d));`"],
              ["`echt()`", "Die **echte** Uhrzeit: Dauer seit dem 1. Januar 1970 (ganze ms). Ändert sich von Lauf zu Lauf – gut für Idle-Spiele („Wie lange war der Spieler weg?“), schlecht für Tests.", "`Dauer jetzt = Uhr.echt();`"],
              ["`zone()`", "Der **Versatz deiner Zeitzone** zur Weltzeit (UTC) als Dauer – mit Sommerzeit, also z. B. `2h` im deutschen Sommer, `1h` im Winter, `-5h` in New York. `Uhr.echt()` ist Weltzeit; erst `Uhr.echt() + Uhr.zone()` ist die Uhrzeit, die bei dir an der Wand hängt.", "`Dauer ort = Uhr.echt() + Uhr.zone();`"]
            ]),
            { art: "text", md: "`Uhr.jetzt()` und `Uhr.echt()` sind zwei verschiedene Uhren: `jetzt()` zählt Programmschritte und ist bei jedem Lauf gleich, `echt()` ist die Wanduhr deines Computers. Zusammen mit der *Vorratskammer* misst du so die Zeit zwischen zwei Spielrunden:" },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              echtzeit: 1767225600000,   // feste Wanduhr (2026-01-01) für Tests/Differenztest (K-087)
              code: z(
                "Vorratskammer v = neu Vorratskammer(\"idle\");",
                "funghi zuletzt = v.hole(\"zuletzt\", Uhr.echt().inMs());",
                "Dauer weg = Uhr.echt() - (zuletzt * 1ms);",
                "v.lege(\"zuletzt\", Uhr.echt().inMs());",
                "Bote.sage((\"Weg gewesen: mindestens 0 Sekunden? \" + (weg >= 0ms)));"
              )
            },
            { art: "ausgabe", text: "Weg gewesen: mindestens 0 Sekunden? ja" },
            { art: "text", md: "Für eine Uhr, die richtig geht, rechnest du die Weltzeit in deine **Ortszeit** um und nimmst nur den Teil seit Mitternacht (ein Tag hat 86 400 000 ms) – so stellt auch die *Pizza-Uhr* unter den Herd-Beispielen ihre Zeiger:" },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              echtzeit: 1767270600000,   // feste Wanduhr (2026-01-01, 12:30 UTC) …
              zone: 3600000,             // … und feste Zeitzone (Winterzeit Mitteleuropa, +1 h) für Tests (K-154)
              code: z(
                "Dauer ort = Uhr.echt() + Uhr.zone();",
                "salami tag = ort.inMs() % 86400000;",
                "Bote.sage((\"Es ist \" + Mathe.boden(tag / 3600000) + \" Uhr \" + Mathe.boden(tag % 3600000 / 60000) + \".\"));"
              )
            },
            { art: "ausgabe", text: "Es ist 13 Uhr 30." },
            { art: "text", md: "In Tests steht die Wanduhr still (`echtzeit`), und `Uhr.zone()` ist dort `0ms`, solange keine feste Zone (`zone`) angegeben ist – so liefert jeder Testlauf überall dasselbe." },
            { art: "text", md: "Die Uhr zählt **ganze Millisekunden**: `Uhr.vorspulen(0.5ms)` wird kaufmännisch auf 1 ms gerundet, `0.4ms` auf 0 ms. Dauer-Werte selbst dürfen Kommazahlen sein (`10s / 3`)." },
            { art: "hinweis", ton: "pizza", md: "Der genaue Wert von `Uhr.jetzt()` hängt von der Schrittzahl ab. Vergleiche lieber mit `<` oder `>=` statt mit `==` – auch ein Pizzaiolo misst die Backzeit nicht auf die Millisekunde." }
          ]
        }
      ]
    },
    {
      id: "std-mathe",
      gruppe: STD,
      ordnung: 520,
      titel: "Mathe",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "`Mathe` rechnet für dich: Wurzel, Potenz, Logarithmus, Runden, Kreiszahl – Pizzen sind rund. Fürs Würfeln gibt es `Zufall` (eigener Abschnitt)." },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 1,
          code: z(
            "salami radius = 16;   // 32er Pizza",
            "funghi fläche = Mathe.PI * radius * radius;",
            "Bote.sage((\"Fläche: \" + Mathe.runden(fläche) + \" cm²\"));",
            "Bote.sage((Mathe.wurzel(16)));",
            "Bote.sage((Mathe.max(3, 7) + Mathe.min(3, 7)));",
            "salami wurf = Zufall.zahl(1, 6);",
            "Bote.sage((wurf >= 1 && wurf <= 6));"
          )
        },
        { art: "ausgabe", text: z("Fläche: 804 cm²", "4", "10", "ja") },
        {
          art: "details",
          titel: "Alle Methoden von Mathe",
          inhalt: [
            tab([
              ["`wurzel(x)`", "Quadratwurzel", "`Mathe.wurzel(16)` → `4`"],
              ["`potenz(a, b)`", "`a` hoch `b`", "`Mathe.potenz(2, 10)` → `1024`"],
              ["`max(a, b, …)`", "Größter Wert – beliebig viele Zahlen; ganz ohne Zahl → `RechenAnanas`", "`Mathe.max(3, 9, 7)` → `9`"],
              ["`min(a, b, …)`", "Kleinster Wert – beliebig viele Zahlen", "`Mathe.min(4, 2, 8)` → `2`"],
              ["`abs(x)`", "Betrag (ohne Minus)", "`Mathe.abs(-12)` → `12`"],
              ["`runden(x)`", "Kaufmännisch auf Ganzzahl runden (.5 geht von der Null weg)", "`Mathe.runden(2.5)` → `3`, `Mathe.runden(-2.5)` → `-3`"],
              ["`runden(x, n)`", "Kaufmännisch auf `n` Nachkommastellen", "`Mathe.runden(2.675, 2)` → `2.68`"],
              ["`boden(x)`", "Abrunden", "`Mathe.boden(7.9)` → `7`"],
              ["`decke(x)`", "Aufrunden", "`Mathe.decke(7.1)` → `8`"],
              ["`log(x)`", "Natürlicher Logarithmus (Basis `E`)", "`Mathe.log(Mathe.E)` → `1`"],
              ["`log10(x)`", "Zehnerlogarithmus – wie viele Nullen?", "`Mathe.log10(1000)` → `3`"],
              ["`log2(x)`", "Zweierlogarithmus – wie oft verdoppelt?", "`Mathe.log2(8)` → `3`"],
              ["`exp(x)`", "`E` hoch `x` (Umkehrung von `log`)", "`Mathe.exp(0)` → `1`"],
              ["`sin(x)`, `cos(x)`, `tan(x)`", "Sinus, Kosinus, Tangens – Winkel im **Bogenmaß**", "`Mathe.cos(0)` → `1`"],
              ["`asin(x)`, `acos(x)`, `atan(x)`", "Umkehrfunktionen – Ergebnis im Bogenmaß; außerhalb von −1…1 liefern `asin`/`acos` `NaN`", "`Mathe.atan(1)` → `0.7853981633974483`"],
              ["`atan2(y, x)`", "Winkel des Punkts (`x` | `y`) – **erst `y`, dann `x`**; Ergebnis von −π bis π", "`Mathe.atan2(1, 0)` → `1.5707963267948966`"],
              ["`bogen(grad)`", "Grad → Bogenmaß: `grad · (PI / 180)`", "`Mathe.bogen(180)` → `3.141592653589793`"],
              ["`grad(bogen)`", "Bogenmaß → Grad: `bogen · (180 / PI)`", "`Mathe.grad(Mathe.PI)` → `180`"],
              ["`PI`", "Die Kreiszahl (Konstante, ohne `()`)", "`Mathe.PI`"],
              ["`E`", "Die Eulersche Zahl 2,718… (Konstante, ohne `()`)", "`Mathe.E`"]
            ]),
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Bote.sage((Mathe.boden(7.9) + \" / \" + Mathe.decke(7.1)));",
                "Bote.sage((Mathe.abs(-12)));",
                "Bote.sage((Mathe.potenz(2, 10)));",
                "Bote.sage((Mathe.max(3, 9, 7)));",
                "Bote.sage((Mathe.runden(2.675, 2)));"
              )
            },
            { art: "ausgabe", text: z("7 / 8", "12", "1024", "9", "2.68") },
            { art: "text", md: "**Kaufmännisch runden** heißt: Bei genau .5 geht es von der Null weg (`2.5` → `3`, `-0.5` → `-1`). Bei Nachkommastellen gleicht pizza das Kommazahl-Krümeln aus, deshalb wird `1.005` auf zwei Stellen zu `1.01` und `0.125` zu `0.13` – so wie man es auf dem Kassenbon erwartet." },
            { art: "text", md: "**Unmögliches und Riesiges:** `Mathe.wurzel(-1)` liefert `NaN` (*keine Zahl*), `Mathe.potenz(10, 400)` liefert `Infinity`. Beides sind gültige `funghi`-Werte; `NaN == NaN` ist allerdings `nein`. In ein `salami` passen sie nicht (`TypAnanas`). Teilen durch 0 bleibt eine `RechenAnanas`." },
            { art: "text", md: "**Logarithmen** beantworten „`E`/10/2 hoch was ergibt `x`?“ – praktisch, wenn ein Idle-Spiel ausrechnen soll, wie viele Öfen man sich auf einmal leisten kann, ohne eine Schleife zu drehen. Die Umkehrung ist `exp`: `Mathe.exp(Mathe.log(x))` ist (bis aufs Krümeln) wieder `x`." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Bote.sage((Mathe.log10(1000) + \" / \" + Mathe.log2(8)));",
                "Bote.sage((Mathe.log(Mathe.E) + \" / \" + Mathe.exp(0)));",
                "salami preis = 50;",
                "salami kasse = 5000;",
                "Bote.sage((\"Zehnerpotenzen im Budget: \" + Mathe.boden(Mathe.log10(kasse / preis))));"
              )
            },
            { art: "ausgabe", text: z("3 / 3", "1 / 1", "Zehnerpotenzen im Budget: 2") },
            { art: "text", md: "**Sonderfälle** wie in jeder Sprache: `Mathe.log(0)` ist `-Infinity`, `Mathe.log(-1)` ist `NaN`, `Mathe.exp(710)` ist `Infinity`; `NaN` wird durchgereicht. Ein `log(x, basis)` mit zwei Argumenten gibt es absichtlich **nicht**: `Mathe.log(1000) / Mathe.log(10)` ergibt `2.9999999999999996` – Kommazahl-Krümel. Nimm für Zehner- und Zweierpotenzen immer `log10` und `log2`, die liefern glatte `3`." },
            { art: "text", md: "**Winkel** rechnen `sin`, `cos` & Co. im Bogenmaß (ein Vollkreis ist `2 · PI`); `bogen` und `grad` rechnen um – Herd dreht in Grad. Für Kreisbahnen nimmst du `cos` für x und `sin` für y, zum Lenken liefert `atan2(dy, dx)` die Richtung zum Ziel. Krümel bleiben: `Mathe.sin(Mathe.PI)` ist `1.2246467991473532e-16`, nicht `0` – runde für die Anzeige. Die Ergebnisse sind in jedem Browser und in der App Bit für Bit gleich." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "// Vier Punkte auf einem Kreis mit Radius 10",
                "für (salami g = 0; g < 360; g = g + 90) {",
                "    funghi w = Mathe.bogen(g);",
                "    Bote.sage((g + \"°: \" + Mathe.runden(10 * Mathe.cos(w), 2) + \" | \" + Mathe.runden(10 * Mathe.sin(w), 2)));",
                "}",
                "// Lenken: In welcher Richtung liegt das Ziel (3 | 3)?",
                "Bote.sage((\"Richtung: \" + Mathe.grad(Mathe.atan2(3, 3)) + \"°\"));"
              )
            },
            { art: "ausgabe", text: z("0°: 10 | 0", "90°: 0 | 10", "180°: -10 | 0", "270°: 0 | -10", "Richtung: 45°") }
          ]
        }
      ]
    },
    {
      id: "std-zufall",
      gruppe: STD,
      ordnung: 525,
      titel: "Zufall – würfeln, mischen, auswählen",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "`Zufall` würfelt Zahlen, wirft Münzen, zieht aus einem Blech und mischt Karten. Jeder Lauf bekommt eine neue **Saat** (den Startwert des Würfels) – wer dieselbe Saat wieder einsetzt, bekommt exakt dieselben Würfe." },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 1,
          code: z(
            "Zufall.saat(7);   // feste Saat: jedes Mal dieselben Würfe",
            "Blech<margherita> sorten = [\"Margherita\", \"Funghi\", \"Diavolo\", \"Quattro Formaggi\"];",
            "Bote.sage((\"Würfel: \" + Zufall.zahl(1, 6)));",
            "Bote.sage((\"Kommazahl: \" + Zufall.kommazahl().runden(3)));",
            "Bote.sage((\"Münzwurf: \" + Zufall.wahr(0.5)));",
            "Bote.sage((\"Der Chef empfiehlt: \" + Zufall.wähle(sorten)));",
            "Bote.sage((\"Gemischt: \" + Zufall.mische([1, 2, 3, 4, 5])));"
          )
        },
        { art: "ausgabe", text: z("Würfel: 1", "Kommazahl: 0.062", "Münzwurf: nein", "Der Chef empfiehlt: Diavolo", "Gemischt: [5, 1, 4, 2, 3]") },
        {
          art: "details",
          titel: "Alle Methoden von Zufall",
          inhalt: [
            tab([
              ["`zahl(a, b)`", "Ganzzahl zwischen `a` und `b`, beide Grenzen **inklusive** (ist `a > b`, werden sie getauscht). Nur Ganzzahlen, sonst `TypAnanas`.", "`Zufall.zahl(1, 6)`"],
              ["`kommazahl()`", "Kommazahl von 0 (inklusive) bis 1 (exklusive)", "`Zufall.kommazahl()`"],
              ["`kommazahl(a, b)`", "Kommazahl zwischen `a` und `b`", "`Zufall.kommazahl(10, 20)`"],
              ["`wahr(p)`", "`ja` mit Wahrscheinlichkeit `p` (0 bis 1); `p ≤ 0` → immer `nein`, `p ≥ 1` → immer `ja`", "`Zufall.wahr(0.25)` – in einem von vier Fällen `ja`"],
              ["`wähle(blech)`", "Ein zufälliges Stück aus dem Blech; leeres Blech → `KeinStückAnanas`", "`Zufall.wähle(sorten)`"],
              ["`mische(blech)`", "Ein **neues**, gemischtes Blech – das Original bleibt, wie es ist", "`Zufall.mische(karten)`"],
              ["`saat(n)`", "Setzt die Saat: ab hier kommen immer dieselben Würfe", "`Zufall.saat(7);`"],
              ["`saat()`", "Liefert die aktuelle Saat", "`Bote.sage((Zufall.saat()));`"]
            ]),
            { art: "text", md: "Der Würfel ist ein bekannter, fester Rechenweg (*mulberry32*). Darum würfelt pizza im Playground, in der Kommandozeile, im heruntergeladenen Programm und mit beiden Motoren **bit-genau gleich** – gleiche Saat, gleiche Würfe." }
          ]
        },
        {
          art: "details",
          titel: "Die Saat: echter Zufall oder jedes Mal gleich?",
          inhalt: [
            { art: "text", md: "- **Normalfall:** Jeder Lauf bekommt eine **echte, neue** Saat. Damit du einen spannenden Lauf wiederholen kannst, wird sie angezeigt: `Saat: 3141592` – im Playground als erste Zeile oben in der Konsole, in der Kommandozeile und im heruntergeladenen Programm als Zeile im Terminal (auf der Fehlerausgabe, damit sie deine Ausgabe nicht stört).\n- **Feste Saat 42:** Im Playground setzt du dafür das Häkchen **„feste Saat 42“** in der Konsolenleiste; in der Kommandozeile und beim heruntergeladenen Programm gibt es `--saat=42` (oder jede andere Zahl, z. B. die angezeigte: `--saat=3141592`). Tests, die Beispiele und die Code-Blöcke dieser Doku laufen immer mit Saat 42 – darum stimmen die gezeigten Ausgaben.\n- **Im Programm:** `Zufall.saat(n)` legt die Saat selbst fest – praktisch zum Testen deines Spiels." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Zufall.saat(7);",
                "Bote.sage(([1 .. 6].belege(x -> Zufall.zahl(1, 6))));",
                "Zufall.saat(7);",
                "Bote.sage(([1 .. 6].belege(x -> Zufall.zahl(1, 6))));"
              )
            },
            { art: "ausgabe", text: z("[1, 1, 6, 5, 4, 3]", "[1, 1, 6, 5, 4, 3]") },
            { art: "hinweis", ton: "info", md: "Die Saat ist eine Ganzzahl; sie wird auf den Bereich 0 … 4 294 967 295 umgerechnet (`Zufall.saat(-1)` ergibt `4294967295`). Keine Ganzzahl → `TypAnanas`." }
          ]
        },
        {
          art: "details",
          titel: "Eigene Würfel: neu Zufall",
          inhalt: [
            { art: "text", md: "`neu Zufall(saat)` baut einen **eigenen** Würfel mit denselben Methoden. Er hat seine eigene Folge und bringt den gemeinsamen `Zufall` nicht durcheinander – nützlich, wenn z. B. die Karte eines Spiels immer gleich sein soll, die Würfe aber nicht. `neu Zufall()` ohne Saat holt sich seine Saat vom gemeinsamen `Zufall`." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Zufall karte = neu Zufall(7);   // Spielfeld: immer gleich",
                "Bote.sage(karte);",
                "Bote.sage((karte.mische([\"A\", \"B\", \"C\", \"D\"])));",
                "Bote.sage((karte.zahl(1, 6) + \" / \" + karte.wahr(0.5)));"
              )
            },
            { art: "ausgabe", text: z("Zufall(7)", "[C, B, D, A]", "5 / nein") }
          ]
        }
      ]
    },
    {
      id: "std-spiegel",
      gruppe: STD,
      ordnung: 540,
      titel: "Spiegel – in Objekte schauen",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "Mit dem `Spiegel` schaust du in ein Objekt hinein und siehst alle Felder – sogar die `geheimrezept`-Felder (private). Nur eine zugeklappte `calzone` bleibt blickdicht." },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 1,
          code: z(
            "klasse Koch {",
            "    margherita name = \"Luigi\";",
            "    geheimrezept salami geheimzutaten = 7;",
            "}",
            "Bote.sage((Spiegel.felder(neu Koch())));"
          )
        },
        { art: "ausgabe", text: "{name: Luigi, geheimzutaten: 7}" },
        {
          art: "details",
          titel: "Methode und die Calzone-Ausnahme",
          inhalt: [
            tab([
              ["`felder(obj)`", "`Speisekarte` aller Felder (Name → Wert), auch `geheimrezept`. Bei zugeklappter Calzone → `ZugeklapptAnanas`.", "`Spiegel.felder(neu Koch())`"]
            ]),
            { art: "text", md: "Eine `calzone` muss man erst `aufklappen()` – das kostet die Garantie (Warnung `W0013`):" },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "calzone klasse Tresor {",
                "    geheimrezept margherita code = \"1234\";",
                "}",
                "Tresor t = neu Tresor();",
                "probier {",
                "    Spiegel.felder(t);",
                "} verbrannt (ZugeklapptAnanas a) {",
                "    Bote.sage((a.nachricht()));",
                "}",
                "t.aufklappen();                 // Warnung W0013",
                "Bote.sage((Spiegel.felder(t)));"
              )
            },
            { art: "ausgabe", text: z("Die Calzone ist zu. Nutze aufklappen().", "{code: 1234}") }
          ]
        }
      ]
    },
    {
      id: "std-zahl",
      gruppe: STD,
      ordnung: 550,
      titel: "Werte-Methoden: Zahl, Text, Dauer",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "Zahlen, Texte und Zeitdauern bringen eigene Methoden mit. Du rufst sie mit einem Punkt auf: `preis.währung(\"€\")`, `text.groß()`, `backzeit.inSekunden()`." },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 1,
          code: z(
            "funghi preis = 5 + 1 + 1.5 + 0.5;   // Teig, Tomate, Mozzarella, Basilikum",
            "Bote.sage((preis.währung(\"€\")));",
            "funghi pi = 3.14159;",
            "Bote.sage((pi.runden(2)));",
            "margherita bestellung = \"  Pizza Margherita  \";",
            "margherita t = bestellung.trimme();",
            "Bote.sage((t.groß()));",
            "Bote.sage((t.zeichen(1)));",
            "Dauer backzeit = 1min + 30s;",
            "Bote.sage((backzeit));",
            "Bote.sage((backzeit.inSekunden()));"
          )
        },
        { art: "ausgabe", text: z("8,00 €", "3.14", "PIZZA MARGHERITA", "P", "1min 30s", "90") },
        {
          art: "details",
          titel: "Zahl-Methoden (salami, funghi)",
          inhalt: [
            tab([
              ["`währung(symbol)`", "Als Geldbetrag: kaufmännisch auf zwei Stellen gerundet, Komma, ohne Tausenderpunkte, nie `-0,00`; dahinter ein Leerzeichen und `symbol` (auch benannt: `symbol:`). Ohne Symbol (oder mit `karton`/leerem Text) nur der Betrag", "`8.währung(\"€\")` → `\"8,00 €\"`, `0.015.währung(\"€\")` → `\"0,02 €\"`, `2.5.währung(\"CHF\")` → `\"2,50 CHF\"`, `8.währung()` → `\"8,00\"`"],
              ["`runden()`", "Kaufmännisch auf Ganzzahl runden (.5 von der Null weg)", "`3.5` → `4`, `-2.5` → `-3`"],
              ["`runden(n)`", "Kaufmännisch auf `n` Nachkommastellen (auch benannt: `runden(stellen: 2)`)", "`3.14159.runden(2)` → `3.14`"],
              ["`abs()`", "Betrag (ohne Minus)", "`-7.9` → `7.9`"],
              ["`ganz()`", "Nachkommastellen abschneiden (nicht runden!)", "`-7.9` → `-7`"],
              ["`alsText()`", "Als Text", "`7.5` → `\"7.5\"`"],
              ["`tausender()` / `tausender(n)`", "Als Text mit Tausenderpunkten und Dezimalkomma, kaufmännisch auf `n` Stellen (Standard 0)", "`1234567.tausender(2)` → `\"1.234.567,00\"`"],
              ["`kompakt()` / `kompakt(n)`", "Kurz mit Stufe (`Tsd.`, `Mio.`, `Mrd.`, `Bio.`, `Brd.`, `Trio.`, `Trd.`, `Quadr.` … bis `Dezd.`, darüber `1,5 × 10⁷⁰`), höchstens `n` Nachkommastellen (Standard 2), ohne Nullen am Ende", "`1234567.kompakt()` → `\"1,23 Mio.\"`"],
              ["`währung(symbol, kompakt: ja)`", "Geldbetrag in Kurzform wie `kompakt(2)`", "`1234567.währung(\"€\", kompakt: ja)` → `\"1,23 Mio. €\"`"]
            ]),
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "funghi pi = 3.14159;",
                "Bote.sage((pi.runden()));",
                "funghi minus = -7.9;",
                "Bote.sage((minus.ganz()));",
                "Bote.sage((minus.abs()));",
                "Bote.sage((pi.alsText() + \"!\"));"
              )
            },
            { art: "ausgabe", text: z("3", "-7", "7.9", "3.14159!") },
            { art: "text", md: "**Große Zahlen lesbar machen** – praktisch für Spielstände und Kassen: `tausender` setzt Punkte, `kompakt` kürzt ab. Unter 1000 gibt es keine Stufe, nur das Komma; weiter geht es mit `Trd.`, `Quadr.`, `Quadrd.`, `Quint.` … bis `Dezd.` (10⁶³), darüber `1,5 × 10⁷⁰`. `tausender` und `währung()` wechseln ab 10²¹ in dieselbe Kurzform; Unendlich wird `∞`. Nur die rohe Textform (`Bote.sage((x))`) bleibt bei `2.5e+21`." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "salami umsatz = 1234567;",
                "Bote.sage((umsatz.tausender()));",
                "Bote.sage((umsatz.tausender(2)));",
                "Bote.sage((umsatz.kompakt() + \" / \" + umsatz.kompakt(1)));",
                "Bote.sage((1500.kompakt() + \" / \" + 2000000.kompakt() + \" / \" + 12.345.kompakt()));",
                "Bote.sage((umsatz.währung(\"€\", kompakt: ja)));"
              )
            },
            { art: "ausgabe", text: z("1.234.567", "1.234.567,00", "1,23 Mio. / 1,2 Mio.", "1,5 Tsd. / 2 Mio. / 12,35", "1,23 Mio. €") },
            { art: "text", md: "**Vorsicht mit dem Minus:** `-` bindet schwächer als der Methodenpunkt. `-2.5.abs()` heißt also `-(2.5.abs())` und ergibt `-2.5`. Für Methoden auf negativen Zahlen Klammern setzen:" },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Bote.sage((-2.5.abs()));",
                "Bote.sage(((-2.5).abs()));",
                "Bote.sage(((-0.5).runden()));"
              )
            },
            { art: "ausgabe", text: z("-2.5", "2.5", "-1") },
            { art: "hinweis", ton: "info", md: "Ganzzahlen (`salami`) sind exakt bis etwa 9 Billiarden (2^53) und laufen nicht über: `2147483647 + 1` ist `2147483648`. Der Rest `%` hat das Vorzeichen der linken Zahl: `-7.5 % 2` ist `-1.5`." }
          ]
        },
        {
          art: "details",
          titel: "Text-Methoden (margherita)",
          inhalt: [
            { art: "text", md: "Wie beim Blech wird ab **1** gezählt: Das erste Zeichen ist Zeichen 1, nicht Zeichen 0." },
            tab([
              ["`länge()`", "Anzahl Zeichen", "`\"Pizza\".länge()` → `5`"],
              ["`groß()` / `klein()`", "Groß- bzw. Kleinbuchstaben", "`\"pizza\".groß()` → `\"PIZZA\"`"],
              ["`enthält(s)`", "Kommt `s` vor?", "`\"Margherita\".enthält(\"her\")` → `ja`"],
              ["`zerlege(trenner)`", "Zerlegt in ein `Blech` von Texten", "`\"a,b\".zerlege(\",\")` → `[a, b]`"],
              ["`ersetze(a, b)`", "Ersetzt `a` durch `b`", "`\"Pizza Salami\".ersetze(\"Salami\", \"Funghi\")`"],
              ["`trimme()`", "Entfernt Leerraum am Anfang und Ende", "`\"  Teig  \".trimme()` → `\"Teig\"`"],
              ["`zeichen(i)`", "Zeichen an Position `i` (ab 1)", "`\"Pizza\".zeichen(1)` → `\"P\"`"],
              ["`wiederhole(n)`", "Text `n`-mal hintereinander", "`\"na\".wiederhole(3)` → `\"nanana\"`"],
              ["`beginntMit(s)`", "Beginnt der Text mit `s`?", "`\"Pizzeria\".beginntMit(\"Pizza\")` → `nein`"],
              ["`endetMit(s)`", "Endet der Text mit `s`?", "`\"Pizza\".endetMit(\"za\")` → `ja`"],
              ["`istLeer()`", "Ist der Text `\"\"`?", "`\"\".istLeer()` → `ja`"],
              ["`alsText()`", "Der Text selbst", "`\"Teig\".alsText()` → `\"Teig\"`"],
              ["`alsZahl()`", "Text als Zahl: Punkt **oder** Komma, `_` erlaubt, Leerraum außen egal; sonst `TypAnanas` (siehe *Ein- und Ausgabe*)", "`\"2,5\".alsZahl()` → `2.5`"]
            ]),
            { art: "text", md: "`länge()` und `zeichen(i)` zählen echte Zeichen, auch Emoji: `\"🍕\".länge()` ist `1`. `groß()` macht aus `ß` ein `SS`." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "margherita t = \"Pizza Margherita\";",
                "Bote.sage((t + \" (\" + t.länge() + \" Zeichen)\"));",
                "Bote.sage((t.enthält(\"Marg\")));",
                "Bote.sage((t.ersetze(\"Margherita\", \"Funghi\")));",
                "margherita zutaten = \"Tomate,Mozzarella,Basilikum\";",
                "Bote.sage((zutaten.zerlege(\",\")));",
                "margherita na = \"na\";",
                "Bote.sage((na.wiederhole(3)));",
                "Bote.sage((t.beginntMit(\"Pizza\")));",
                "margherita zahl = \"42\";",
                "Bote.sage((zahl.alsZahl() + 8));",
                "Bote.sage((\" 1_000,5 \".alsZahl()));",
                "Bote.sage((t.endetMit(\"rita\")));"
              )
            },
            { art: "ausgabe", text: z("Pizza Margherita (16 Zeichen)", "ja", "Pizza Funghi", "[Tomate, Mozzarella, Basilikum]", "nanana", "ja", "50", "1000.5", "ja") },
            { art: "hinweis", ton: "info", md: "`für (margherita c : text) { … }` läuft über die einzelnen Zeichen eines Textes." }
          ]
        },
        {
          art: "details",
          titel: "Dauer: Literale, Rechnen, Methoden",
          inhalt: [
            { art: "text", md: "Eine Dauer schreibst du als Zahl **direkt** gefolgt von der Einheit: `500ms`, `90s`, `30min`, `1h`, `3d`, auch `1.5s`. Intern zählt pizza in Millisekunden. Als Text erscheinen die größten Einheiten zuerst, Nullteile fallen weg (`1min 30s`), negative Dauern mit `-` (`-1min 30s`)." },
            tab([
              ["`+` / `-`", "Mit anderer Dauer", "`1min + 30s` → `1min 30s`"],
              ["`*` / `/`", "Mit einer Zahl (auch `2 * 30s`); durch 0 → `RechenAnanas`", "`2h / 4` → `30min`"],
              ["Dauer `/` Dauer", "Wie oft passt die eine in die andere? Ergibt eine Zahl.", "`90s / 30s` → `3`"],
              ["`== != < <= > >=`", "Vergleiche", "`90s == 1min + 30s` → `ja`"],
              ["`inMs()`", "Als Millisekunden", "`(90s).inMs()` → `90000`"],
              ["`inSekunden()`", "Als Sekunden", "`(90s).inSekunden()` → `90`"],
              ["`inMinuten()`", "Als Minuten", "`(90s).inMinuten()` → `1.5`"]
            ], ["Operation / Methode", "Was sie tut", "Beispiel"]),
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Dauer backzeit = 1min + 30s;",
                "Bote.sage((backzeit * 2));",
                "Bote.sage((2h / 4));",
                "Bote.sage((backzeit.inMs()));",
                "Bote.sage((90s == backzeit));",
                "Bote.sage((3d + 4h));",
                "Bote.sage((backzeit / 30s));",
                "Bote.sage((backzeit.inMinuten()));"
              )
            },
            { art: "ausgabe", text: z("3min", "30min", "90000", "ja", "3d 4h", "3", "1.5") }
          ]
        }
      ]
    },
    {
      id: "std-blech",
      gruppe: STD,
      ordnung: 570,
      titel: "Blech – Listen",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "Ein `Blech` ist eine Liste – ein Backblech mit nummerierten Stücken. **Gezählt wird ab 1:** Das erste Stück ist `stück(1)`." },
        { art: "bild", src: "img/doku/re-blech.svg", alt: "Ein Backblech mit fünf Stücken, nummeriert 1 bis 5, Werte 3, 1, 4, 1, 5. Darunter wie ein Fließband: belege verdoppelt jedes Stück, filtere behält nur Stücke größer 2, zusammenklappen fasst alles zu 14 zusammen.", unterschrift: "Die Nummern beginnen bei 1. `belege`, `filtere` und `zusammenklappen` arbeiten wie ein Fließband." },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 1,
          code: z(
            "Blech<salami> b = [3, 1, 4, 1, 5];",
            "Bote.sage((b.länge() + \" Stück, erstes: \" + b.stück(1)));",
            "Bote.sage((b.belege(x -> x * 2)));",
            "Bote.sage((b.filtere(x -> x > 2)));",
            "Bote.sage((b.zusammenklappen((a, c) -> a + c, 100)));",
            "Bote.sage((b.hinzu(9).sortiere()));"
          )
        },
        { art: "ausgabe", text: z("5 Stück, erstes: 3", "[6, 2, 8, 2, 10]", "[3, 4, 5]", "114", "[1, 1, 3, 4, 5, 9]") },
        {
          art: "details",
          titel: "Alle Methoden des Blechs",
          inhalt: [
            { art: "text", md: "Schreibweisen: `[a, b, c]` (ein Komma am Ende ist erlaubt), Bereiche `[1 .. 8]` (inklusive, rückwärts mit `[5 .. 1]`), leeres Blech: `neu Blech<salami>()`. Wer `stück(0)` verlangt, bekommt eine `KeinStückAnanas`." },
            { art: "text", md: "**Ändern oder neu?** Die Spalte *Blech* sagt, ob eine Methode **dein Blech verändert** oder ein **neues** liefert und deins in Ruhe lässt. Wer eine unabhängige Kopie braucht, nimmt `kopie()`." },
            tab([
              ["`länge()`", "–", "Anzahl Elemente", "`[3, 1, 4].länge()` → `3`"],
              ["`stück(i)`", "–", "Element an Position `i` (**ab 1**); außerhalb → `KeinStückAnanas`", "`b.stück(1)`"],
              ["`hinzu(x)`", "**ändert**", "Hängt `x` an, gibt **dasselbe** Blech zurück (verkettbar); `hinzu()` ohne Argument hängt `karton` an", "`b.hinzu(9).hinzu(2)`"],
              ["`entferne(i)`", "**ändert**", "Entfernt das Element an Position `i` und gibt **das Element** zurück", "`b.entferne(1)` → `3`"],
              ["`setze(i, x)`", "**ändert**", "Ersetzt das Element an Position `i`, gibt das Blech zurück", "`b.setze(2, 7)`"],
              ["`kopie()`", "neu", "Unabhängige Kopie", "`Blech<salami> k = b.kopie();`"],
              ["`enthält(x)`", "–", "Ist `x` drauf? Zahlen, Texte, Dauern nach Wert; Bleche und Objekte nach Identität", "`b.enthält(4)` → `ja`"],
              ["`belege(fn)`", "neu", "map: wendet `fn` auf jedes Element an", "`b.belege(x -> x * 2)`"],
              ["`brigade(fn)`", "neu", "wie `belege`, aber jedes Element in einer eigenen Küche – gleichzeitig, Hauptküche nur lesbar (siehe *Küchenbrigade*)", "`b.brigade(x -> x * 2)`"],
              ["`filtere(fn)`", "neu", "Behält nur Elemente, für die `fn` `ja` liefert", "`b.filtere(x -> x > 2)`"],
              ["`zusammenklappen(fn)` / `(fn, start)`", "–", "reduce: fasst alles zu einem Wert zusammen; `start` geht auch benannt (`start: 0`); leeres Blech ohne Start → `karton`", "`b.zusammenklappen((a, c) -> a + c, 0)`"],
              ["`summe()`", "–", "Summe aller Zahlen (bei Dauern eine Dauer); leer → `0`", "`[1, 2, 3].summe()` → `6`"],
              ["`erstes()` / `letztes()`", "–", "Erstes bzw. letztes Element; leeres Blech → `KeinStückAnanas`", "`b.letztes()`"],
              ["`umdrehen()`", "neu", "Reihenfolge umkehren", "`b.umdrehen()`"],
              ["`sortiere()` / `sortiere((a, b) -> …)`", "neu", "Sortieren (stabil). Ohne Funktion nur Zahlen, Texte, Dauern oder Werte eines `quattrostagioni`. Die Funktion liefert eine Zahl: negativ = `a` zuerst.", "`b.sortiere((a, c) -> c - a)`"],
              ["`verbinde(trenner)`", "–", "Elemente zu einem Text verbinden; ohne Trenner direkt aneinander", "`b.verbinde(\", \")`"],
              ["`istLeer()`", "–", "Ist das Blech leer?", "`neu Blech<salami>().istLeer()` → `ja`"],
              ["`schneide(n)`", "neu", "In `n` Teil-Bleche schneiden (siehe *Schneiden*); `n` ist Pflicht (Ganzzahl ≥ 1); mehr Stücke als Elemente → leere Teil-Bleche", "`[1 .. 8].schneide(4)`"]
            ], ["Methode", "Blech", "Was sie tut", "Beispiel"]),
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Blech<salami> b = [3, 1, 2];",
                "Blech<salami> sortiert = b.sortiere();   // neu – b bleibt",
                "Bote.sage((b + \" / \" + sortiert));",
                "Blech<salami> k = b.kopie();",
                "b.hinzu(9);                              // ändert b",
                "Bote.sage((b + \" / Kopie: \" + k));",
                "Bote.sage((\"entfernt: \" + b.entferne(1) + \", übrig: \" + b));"
              )
            },
            { art: "ausgabe", text: z("[3, 1, 2] / [1, 2, 3]", "[3, 1, 2, 9] / Kopie: [3, 1, 2]", "entfernt: 3, übrig: [1, 2, 9]") },
            { art: "hinweis", ton: "info", md: "`==` vergleicht Bleche (und Speisekarten) nach **Identität**: `[1, 2] == [1, 2]` ist `nein`, denn es sind zwei verschiedene Bleche. Nur dasselbe Blech ist gleich." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Blech<salami> b = [3, 1, 4, 1, 5];",
                "Bote.sage((b.summe()));",
                "Bote.sage((b.enthält(4)));",
                "Bote.sage((b.verbinde(\" - \")));",
                "Bote.sage(([1 .. 5]));",
                "Bote.sage((neu Blech<salami>().istLeer()));",
                "probier {",
                "    b.stück(99);",
                "} verbrannt (KeinStückAnanas a) {",
                "    Bote.sage((\"Stück 99? Das Blech ist doch kein Partyblech.\"));",
                "}"
              )
            },
            { art: "ausgabe", text: z("14", "ja", "3 - 1 - 4 - 1 - 5", "[1, 2, 3, 4, 5]", "ja", "Stück 99? Das Blech ist doch kein Partyblech.") }
          ]
        }
      ]
    },
    {
      id: "std-speisekarte",
      gruppe: STD,
      ordnung: 580,
      titel: "Speisekarte – Maps",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "Eine `Speisekarte` merkt sich Paare: zu jedem **Schlüssel** einen **Wert** – wie eine echte Karte zu jedem Gericht einen Preis." },
        { art: "bild", src: "img/doku/re-speisekarte.svg", alt: "Menütafel mit den Zeilen Margherita 8 und Salami 9.5. karte.hole(\"Salami\") liefert 9.5, karte.hole(\"Tonno\") liefert einen leeren Karton.", unterschrift: "Links der Schlüssel, rechts der Wert. Fehlt ein Eintrag, gibt `hole` einen leeren `karton` zurück." },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 1,
          code: z(
            "Speisekarte<margherita, funghi> karte = neu Speisekarte<margherita, funghi>();",
            "karte.lege(\"Margherita\", 8);",
            "karte.lege(\"Salami\", 9.5);",
            "Bote.sage((karte));",
            "Bote.sage((karte.hole(\"Tonno\")));",
            "Bote.sage((karte.hat(\"Salami\") + \", \" + karte.länge()));",
            "für (margherita name : karte) {",
            "    Bote.sage((name + \": \" + karte.hole(name).währung(\"€\")));",
            "}"
          )
        },
        { art: "ausgabe", text: z("{Margherita: 8, Salami: 9.5}", "karton", "ja, 2", "Margherita: 8,00 €", "Salami: 9,50 €") },
        {
          art: "details",
          titel: "Alle Methoden der Speisekarte",
          inhalt: [
            { art: "text", md: "Großgeschrieben (`Speisekarte<K, V>`) ist es der Typ. Kleingeschrieben (`speisekarte`) ist es der Modifikator für *public*. `für (K k : karte)` läuft über die **Schlüssel** – in der Reihenfolge, in der sie zuerst hineingelegt wurden." },
            tab([
              ["`lege(k, v)`", "Legt `v` unter Schlüssel `k` ab (überschreibt), gibt die Speisekarte zurück", "`karte.lege(\"Salami\", 9.5)`"],
              ["`hole(k)`", "Wert zu `k`; fehlt er → `karton`", "`karte.hole(\"Salami\")`"],
              ["`hole(k, ersatz)`", "Wie `hole`, aber fehlt der Schlüssel → `ersatz` statt `karton` (auch benannt: `ersatz: 0`)", "`karte.hole(\"Tonno\", 0)` → `0`"],
              ["`hat(k)`", "Gibt es den Schlüssel?", "`karte.hat(\"Tonno\")` → `nein`"],
              ["`entferne(k)`", "Entfernt den Eintrag und gibt den alten Wert zurück (fehlte er: `karton`)", "`karte.entferne(\"Salami\")` → `9.5`"],
              ["`schlüssel()`", "`Blech` aller Schlüssel", "`karte.schlüssel()`"],
              ["`werte()`", "`Blech` aller Werte", "`karte.werte()`"],
              ["`länge()`", "Anzahl Einträge", "`karte.länge()`"],
              ["`istLeer()`", "Gibt es gar keinen Eintrag?", "`karte.istLeer()`"]
            ]),
            { art: "text", md: "**Was taugt als Schlüssel?** Zahlen, Texte, `ja`/`nein` und `karton` zählen nach ihrem **Wert** (`1` und `1.0` sind derselbe Schlüssel, `\"1\"` ein anderer), `quattrostagioni`-Werte als solche. Auch Dauern zählen nach Wert: `5s` und `5000ms` sind derselbe Schlüssel, die Zahl `5000` ein anderer. Alles andere – Bleche, Objekte – zählt nach **Identität**: nur genau dasselbe Ding findet den Eintrag wieder." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Speisekarte<margherita, funghi> karte = neu Speisekarte<margherita, funghi>();",
                "karte.lege(\"Margherita\", 8);",
                "karte.lege(\"Salami\", 9.5);",
                "karte.entferne(\"Salami\");",
                "Bote.sage((karte.schlüssel()));",
                "Bote.sage((karte.werte()));"
              )
            },
            { art: "ausgabe", text: z("[Margherita]", "[8]") },
            { art: "text", md: "**Zählen mit Ersatzwert:** `hole(k, 0)` liefert beim ersten Mal `0` statt `karton` – so zählst du ohne `hat()`-Umweg: `k.lege(s, k.hole(s, 0) + 1)`. Der Ersatz gilt nur, wenn der Schlüssel ganz fehlt; ein absichtlich gespeicherter `karton` bleibt `karton`." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Speisekarte<margherita, salami> zähler = neu Speisekarte<margherita, salami>();",
                "für (margherita s : [\"Salami\", \"Tonno\", \"Salami\"]) {",
                "    zähler.lege(s, zähler.hole(s, 0) + 1);",
                "}",
                "Bote.sage((zähler));"
              )
            },
            { art: "ausgabe", text: "{Salami: 2, Tonno: 1}" }
          ]
        }
      ]
    },
    {
      id: "std-vorrat",
      gruppe: STD,
      ordnung: 585,
      titel: "Vorratskammer – Spielstand speichern",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "Normalerweise vergisst ein Programm alles, sobald es endet. Was du in eine `Vorratskammer` legst, ist beim **nächsten Lauf noch da** – für Spielstände, Highscores und Einstellungen." },
        { art: "bild", src: "img/doku/re-vorrat.svg", alt: "Lauf 1 legt punkte 120 in ein Regal namens Vorratskammer pizza-imperium, in dem auch name Luigi und ein Blech stehen. Lauf 2 holt punkte wieder heraus und bekommt 120. Darunter: im Playground wird im Browser gespeichert, im Programm oder Terminal als Datei.", unterschrift: "Was Lauf 1 ins Regal stellt, holt Lauf 2 wieder heraus." },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 1,
          code: z(
            "Vorratskammer v = neu Vorratskammer(\"pizzeria\");",
            "salami besuche = v.hole(\"besuche\", 0) + 1;",
            "v.lege(\"besuche\", besuche);",
            "Bote.sage((\"Besuch Nr. \" + besuche));"
          )
        },
        { art: "ausgabe", text: "Besuch Nr. 1" },
        { art: "text", md: "Beim nächsten Lauf steht dort `Besuch Nr. 2`, dann `3` … Die Zahl oben (`1`) ist die Ausgabe beim allerersten Lauf. Backst du das Beispiel im Playground (Knopf „Backen“ an diesem Block), läuft es in einem eigenen Tab mit echtem Speicher: Jedes weitere Backen zählt hoch (`2`, `3` …). Dieser Beispiel-Stand ist vom Stand deiner eigenen Programme getrennt (siehe unten). Nur die automatischen Tests der Doku laufen ganz ohne Speicher." },
        {
          art: "details",
          titel: "Alle Methoden der Vorratskammer",
          inhalt: [
            { art: "text", md: "`neu Vorratskammer(name)` öffnet die Kammer mit diesem Namen – gibt es sie noch nicht, ist sie leer. Der Name besteht aus Kleinbuchstaben `a–z`, Ziffern und `-` (1–40 Zeichen), z. B. `\"pizza-imperium\"`; sonst gibt es eine `LaufzeitAnanas`. Optional kommt ein **Namensraum** dazu – `neu Vorratskammer(\"spielstand\", namensraum: \"pizza-imperium\")` (auch ohne `namensraum:` als zweites Argument; `karton` heißt „ohne“). Für ihn gelten dieselben Zeichenregeln, sonst `LaufzeitAnanas: Ungültiger Namensraum '…' (erlaubt: a–z, 0–9, '-', 1–40 Zeichen).` Die **Kennung** der Kammer ist dann `raum/name` (`pizza-imperium/spielstand`) – so erscheint sie in der Textform `Vorratskammer(pizza-imperium/spielstand)` und in Fehlertexten. Zweimal `neu` mit derselben Kennung öffnet dieselbe Kammer; `neu Vorratskammer(\"a\")` und `neu Vorratskammer(\"a\", namensraum: \"x\")` sind zwei verschiedene. Wozu der Namensraum gut ist, steht unten unter *Ein Spielstand für alle Fassungen deines Spiels*." },
            tab([
              ["`lege(schlüssel, wert)`", "Legt `wert` ab (überschreibt) und speichert **sofort**; gibt die Kammer zurück (verkettbar)", "`v.lege(\"punkte\", 120)`"],
              ["`hole(schlüssel)`", "Gespeicherter Wert; fehlt er → `karton`", "`v.hole(\"punkte\")`"],
              ["`hole(schlüssel, ersatz)`", "Wie `hole`, aber `ersatz` statt `karton` – ideal für den allerersten Lauf", "`v.hole(\"leben\", 3)`"],
              ["`hat(schlüssel)`", "Gibt es den Eintrag?", "`v.hat(\"name\")`"],
              ["`entferne(schlüssel)`", "Entfernt den Eintrag, gibt den alten Wert zurück (oder `karton`)", "`v.entferne(\"punkte\")`"],
              ["`schlüssel()`", "Blech aller Schlüssel, in der Reihenfolge des ersten Ablegens", "`v.schlüssel()`"],
              ["`länge()`", "Anzahl Einträge", "`v.länge()`"],
              ["`leeren()`", "Räumt die ganze Kammer leer (z. B. für „Neues Spiel“)", "`v.leeren();`"],
              ["`name()`", "Name der Kammer (ohne Namensraum)", "`v.name()`"],
              ["`namensraum()`", "Namensraum der Kammer als Text – ohne Namensraum `karton`", "`v.namensraum()`"]
            ]),
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Vorratskammer v = neu Vorratskammer(\"spielstand\");",
                "v.lege(\"name\", \"Luigi\").lege(\"punkte\", 120).lege(\"pizzen\", [\"Margherita\", \"Funghi\"]);",
                "Bote.sage(v.schlüssel(), v.hole(\"leben\"), v.hole(\"leben\", 3));",
                "Blech<margherita> p = v.hole(\"pizzen\");",
                "p.hinzu(\"Diavolo\");             // ändert nur die Kopie",
                "Bote.sage(p, v.hole(\"pizzen\"));",
                "Bote.sage((v.entferne(\"punkte\") + \" Punkte entfernt, übrig: \" + v.länge()));"
              )
            },
            { art: "ausgabe", text: z("[name, punkte, pizzen] karton 3", "[Margherita, Funghi, Diavolo] [Margherita, Funghi]", "120 Punkte entfernt, übrig: 2") }
          ]
        },
        {
          art: "details",
          titel: "Ein Spielstand für alle Fassungen deines Spiels (Namensraum)",
          inhalt: [
            { art: "text", md: "Ohne Namensraum gehört eine Kammer dem **Tab**, in dem das Programm läuft: Ein Beispiel aus der Galerie hat einen anderen Stand als derselbe Code in deinem eigenen Tab. Das ist beim Ausprobieren genau richtig – aber nicht für ein Spiel, das du über Jahre weiterbaust: Du teilst Fassung 2 per App-Link, Fassung 3 öffnest du im Editor, und überall soll derselbe Spielstand weitergehen.\n\nDafür gibst du der Kammer einen **Namensraum**: `neu Vorratskammer(\"spielstand\", namensraum: \"pizza-imperium\")`. Damit erklärst du: „Das ist **ein** Spielstand, wo immer dieses Programm läuft.“ Im Playground teilen sich eigene Tabs, Beispiele, geteilte Tabs und App-Links jeder Fassung den Eintrag `pizza.vorrat.pizza-imperium/spielstand` im Browser; heruntergeladenes Programm und Kommandozeile teilen sich die Datei `…/pizza/vorrat/pizza-imperium/spielstand.json`. Browser und Programm bleiben weiterhin getrennt. Mehrere Kammern desselben Spiels (`spielstand`, `erfolge`, `einstellungen`) bekommen einfach denselben Namensraum." },
            { art: "text", md: "**Umzug eines alten Spielstands:** Hat dein Spiel bisher ohne Namensraum gespeichert, öffnest du beide Kammern, kopierst die Einträge einmalig in die neue und leerst die alte. Im Beispiel-Tab findet das Programm so den Beispiel-Stand, im App-Link den echten – beide landen im gemeinsamen Raum. Dieser Block hat bewusst keinen „Backen“-Knopf: Der Namensraum `spiel` würde sonst in deinem echten Vorrat (`pizza.vorrat.spiel/stand`) landen. Du kannst ihn mit „In neuem Editor-Tab öffnen“ ansehen und anpassen (eigener Namensraum!). Die Ausgabe unten stammt aus einem Lauf mit vorgefüllter alter Kammer (`punkte = 120`); ohne alten Stand gäbe es nichts umzuziehen und statt `120` stünde dort `karton`:" },
            {
              art: "code",
              nurTest: true, // Doku-Test führt aus, aber kein „Backen“-Knopf (Namensraum würde den echten Vorrat berühren)
              tier: 1,
              vorrat: { spiel: [["punkte", 120]] },
              vorratErwartet: [{ name: "spiel/stand", schluessel: "punkte", wert: 120 }, { name: "spiel", schluessel: null, wert: null }],
              code: z(
                "Vorratskammer alt = neu Vorratskammer(\"spiel\");                        // bisher",
                "Vorratskammer stand = neu Vorratskammer(\"stand\", namensraum: \"spiel\"); // ab jetzt",
                "falls (stand.länge() == 0 && alt.länge() > 0) {",
                "  für (margherita k : alt.schlüssel()) { stand.lege(k, alt.hole(k)); }",
                "  alt.leeren();",
                "}",
                "Bote.sage(stand, stand.namensraum(), stand.name(), stand.hole(\"punkte\"), alt.länge());"
              )
            },
            { art: "ausgabe", text: "Vorratskammer(spiel/stand) spiel stand 120 0" },
            { art: "text", md: "Beim zweiten Lauf ist die alte Kammer leer, die Bedingung greift nicht mehr – der Umzug passiert nur einmal. Die leere alte Kammer kannst du später mit **„Vorrat löschen“** ganz entfernen." }
          ]
        },
        {
          art: "details",
          titel: "Was passt hinein?",
          inhalt: [
            { art: "text", md: "- **Schlüssel** sind Texte.\n- **Werte:** Zahlen, Texte, `ja`/`nein`, `karton` sowie Bleche und Speisekarten daraus (auch verschachtelt, Speisekarten mit Text-Schlüsseln). Dauern, Objekte, Funktionen, `NaN` und `Infinity` lassen sich nicht einlagern → `TypAnanas: '…' lässt sich nicht einlagern (…).`\n- **Kopien:** `lege` und `hole` kopieren den Wert. Änderst du danach ein geholtes Blech, ändert sich die Kammer nicht – erst wieder mit `lege`.\n- **Platz:** höchstens 1 MiB je Kammer und 2 MiB für alle Kammern eines Programms. Ist es voll, gibt es `LaufzeitAnanas: Die Vorratskammer '…' ist voll (Limit 1 MiB).` bzw. `LaufzeitAnanas: Der Vorrat ist voll (Limit 2 MiB).` und die Änderung wird verworfen. Für Spielstände reicht das locker.\n- **Sofort gespeichert:** Jede Änderung (`lege`, `entferne`, `leeren`) wird sofort gesichert – auch wenn das Programm danach abstürzt oder abgebrochen wird." }
          ]
        },
        {
          art: "details",
          titel: "Wo liegt der Vorrat? Und wie wird man ihn los?",
          inhalt: [
            {
              art: "tabelle",
              kopf: ["Wo das Programm läuft", "Wo der Vorrat liegt"],
              zeilen: [
                ["Playground (ohne Namensraum)", "im Speicher deines Browsers (nur auf diesem Gerät, in diesem Browser). Die Kammer gehört dem **Tab**: Tabs, die du aus **Beispiele** oder dieser Doku öffnest, haben einen **eigenen** Spielstand – so verfälscht das Ausprobieren eines Beispiels nie den Stand deiner eigenen Programme."],
                ["Playground (mit Namensraum)", "ebenfalls im Speicher deines Browsers, als `pizza.vorrat.<raum>/<name>` – die Kammer gehört dem **Programm**: eigene Tabs, Beispiele, geteilte Tabs und App-Links jeder Fassung teilen sich diesen Stand."],
                ["Windows (`.exe`, Kommandozeile)", "als Datei `%APPDATA%\\pizza\\vorrat\\<name>.json`, mit Namensraum `%APPDATA%\\pizza\\vorrat\\<raum>\\<name>.json`"],
                ["Linux (Programm, Kommandozeile)", "als Datei `~/.local/share/pizza/vorrat/<name>.json` (bzw. unter `$XDG_DATA_HOME`), mit Namensraum `…/vorrat/<raum>/<name>.json`"],
                ["Android-App", "im privaten Speicher der App, für andere Apps unsichtbar. Ein Update behält ihn, Deinstallieren löscht ihn."]
              ]
            },
            { art: "text", md: "Playground und heruntergeladenes Programm verhalten sich gleich – nur der Speicherort ist ein anderer. Darum teilen sie sich auch **keinen** Spielstand (auch nicht mit Namensraum): Wer im Browser spielt und dann die `.exe` startet, fängt dort neu an. Heruntergeladenes Programm (Windows, Linux) und Kommandozeile (`node bin/pizza.js`) nutzen dagegen **denselben** Ordner und damit denselben Stand." },
            { art: "text", md: "**Vorrat löschen:** Im Programm selbst mit `v.leeren()` – etwa hinter einem Knopf „Neues Spiel“. Von außen gibt es dafür überall denselben Befehl **„Vorrat löschen“**: im Playground in der Befehlspalette (`F1` → „Vorrat löschen“; Kammern mit Namensraum stehen dort als `raum/name`), beim heruntergeladenen Programm und in der Kommandozeile als `--vorrat-loeschen <name>` bzw. `--vorrat-loeschen raum/name` (eine Kammer) oder `--vorrat-loeschen-alle` (alle – auch die Kammern in Namensraum-Ordnern). Bei einer Android-App erledigt das Android: App-Info → *Speicher* → *Daten löschen*. Die Rückmeldung lautet `Vorrat '<name>' gelöscht.`, `Vorrat '<name>' gibt es nicht.` bzw. `Alle Vorräte gelöscht.` – siehe *Kommandozeile & Programm-Optionen*. Einen Dialog zum Ansehen gibt es absichtlich nicht – der Vorrat gehört deinem Programm. In der Kommandozeile startet `--kein-vorrat` einen Lauf, der nichts liest und nichts speichert; `--vorrat=ordner` legt die Dateien in einen eigenen Ordner." },
            { art: "hinweis", ton: "info", md: "**W0101:** Kann nirgends gespeichert werden (z. B. in dieser Doku, in Tests, mit `--kein-vorrat` oder in einem schreibgeschützten Ordner), meldet pizza einmal `W0101: Keine Vorratskammer verfügbar – Zustand wird nicht gespeichert.` Die Kammer funktioniert dann trotzdem – nur eben bis zum Programmende." }
          ]
        }
      ]
    },
    {
      id: "std-json",
      gruppe: STD,
      ordnung: 587,
      titel: "Json – Daten austauschen",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "**JSON** ist das Textformat, in dem viele Programme Daten austauschen. `Json.lies` macht aus so einem Text Speisekarten und Bleche, `Json.schreibe` macht aus ihnen wieder Text." },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 1,
          code: z(
            "margherita text = \"{\\\"name\\\":\\\"Hawaii\\\",\\\"preis\\\":8.5,\\\"belag\\\":[\\\"Käse\\\",\\\"Ananas\\\"]}\";",
            "Speisekarte pizza = Json.lies(text);",
            "Bote.sage((pizza.hole(\"name\") + \" mit \" + pizza.hole(\"belag\").stück(2)));",
            "pizza.lege(\"preis\", 9);",
            "Bote.sage((Json.schreibe(pizza)));"
          )
        },
        { art: "ausgabe", text: z("Hawaii mit Ananas", "{\"name\":\"Hawaii\",\"preis\":9,\"belag\":[\"Käse\",\"Ananas\"]}") },
        {
          art: "details",
          titel: "Was wird woraus?",
          inhalt: [
            {
              art: "tabelle",
              kopf: ["JSON", "pizza"],
              zeilen: [
                ["Objekt `{ … }`", "`Speisekarte` mit Text-Schlüsseln, in der Reihenfolge des Texts (Schlüssel doppelt: der letzte Wert gilt)"],
                ["Array `[ … ]`", "`Blech`"],
                ["Text, Zahl", "`margherita`, `salami`/`funghi`"],
                ["`true` / `false`", "`ja` / `nein`"],
                ["`null`", "`karton`"]
              ]
            },
            { art: "text", md: "In die andere Richtung gilt dieselbe Tabelle. Mehr kennt JSON nicht: Dauern, eigene Objekte und Funktionen lehnt `Json.schreibe` ab und nennt die Stelle, z. B. `TypAnanas: Json.schreibe() kann Dauer nicht schreiben (bei faelle[2].datum).` Lege stattdessen eine Zahl oder einen Text ab (`d.inMs()`). Auch `NaN`, `Infinity`, Schlüssel, die keine Texte sind, und ein Blech, das sich selbst enthält, gehen nicht." },
            { art: "text", md: "`Json.schreibe(wert, einzug: 2)` schreibt den Text zum Lesen: jeder Eintrag in einer eigenen Zeile, je Ebene 2 Leerzeichen eingerückt (1 bis 8 sind möglich). Ohne `einzug` steht alles in einer Zeile." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Speisekarte bestellung = neu Speisekarte();",
                "bestellung.lege(\"tisch\", 7).lege(\"bezahlt\", nein).lege(\"pizzen\", [\"Margherita\", \"Tonno\"]);",
                "Bote.sage((Json.schreibe(bestellung, einzug: 2)));"
              )
            },
            { art: "ausgabe", text: z("{", "  \"tisch\": 7,", "  \"bezahlt\": false,", "  \"pizzen\": [", "    \"Margherita\",", "    \"Tonno\"", "  ]", "}") }
          ]
        },
        {
          art: "details",
          titel: "Fremde Daten vorsichtig lesen",
          inhalt: [
            { art: "text", md: "Ist der Text kein gültiges JSON, kommt eine `LaufzeitAnanas` mit der Stelle, gezählt wie bei `zeichen(i)`. Fang sie ab, dann hält ein kaputter Eintrag das Programm nicht auf. Ob ein Feld da ist, prüfst du mit `hat` oder gibst `hole` einen Ersatz mit." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "für (margherita text : [\"{\\\"punkte\\\":120}\", \"{}\", \"{\\\"punkte\\\":12,}\"]) {",
                "    probier {",
                "        Speisekarte stand = Json.lies(text);",
                "        Bote.sage((\"Punkte: \" + stand.hole(\"punkte\", 0)));",
                "    } verbrannt (LaufzeitAnanas a) {",
                "        Bote.sage((a.nachricht()));",
                "    }",
                "}"
              )
            },
            { art: "ausgabe", text: z("Punkte: 120", "Punkte: 0", "Das ist kein gültiges JSON (Zeichen 14).") },
            { art: "text", md: "In die **Vorratskammer** kannst du Bleche und Speisekarten direkt legen, dafür brauchst du kein JSON. `Json` ist für Daten, die von woanders kommen oder dorthin sollen: eine Datei aus der `Kiste` (`Json.lies(Kiste.text(\"daten/level.json\"))`), ein eingefügter Text oder der Stand einer älteren App." }
          ]
        }
      ]
    },
    {
      id: "std-zwischenablage",
      gruppe: STD,
      ordnung: 588,
      titel: "Zwischenablage – Text kopieren",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "`Zwischenablage.lege(text)` kopiert einen Text, damit der Nutzer ihn woanders einfügen kann. Zurück kommt `ja` (kopiert) oder `nein`." },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 1,
          code: z(
            "margherita rechnung = \"Margherita\\t8,50 €\\nTonno\\t9,00 €\";",
            "",
            "falls (Zwischenablage.lege(rechnung)) {",
            "    Bote.sage((\"Kopiert – jetzt woanders einfügen.\"));",
            "} sonst {",
            "    Bote.sage((\"Kopieren geht hier nicht:\"));",
            "    Bote.sage((rechnung));",
            "}"
          )
        },
        { art: "ausgabe", text: "Kopieren geht hier nicht:\nMargherita\t8,50 €\nTonno\t9,00 €" },
        { art: "text", md: "So sieht es ohne Zwischenablage aus, etwa im Terminal oder in den Tests dieser Doku. Im Playground, im App-Link und in der EXE steht dort `Kopiert – …`. Rechne immer mit `nein`: Der Browser kann ablehnen. Das Programm läuft dann einfach weiter." },
        { art: "text", md: "- **Zeilenumbrüche, Tabs und Umlaute** bleiben erhalten. Spalten mit `\\t` landen in einer Tabellenkalkulation in eigenen Zellen.\n- **Andere Werte** werden zu Text wie bei `Bote.sage`.\n- **Höchstens 256 KiB** je Aufruf, sonst `nein`.\n- **Lesen** kann ein Programm die Zwischenablage nicht.\n- In einer Küche (`brigade`) gibt es eine `KüchenAnanas`." },
        { art: "hinweis", ton: "pizza", md: "**Im Browser zählt der Klick:** Kopieren ist nur kurz nach einem Klick oder Tastendruck erlaubt (in Chrome 5 Sekunden, andere Browser können strenger sein). Leg den Text im Rückruf des Knopfs also zuerst ab und rechne danach. Beispiel: `neu Knopf(\"Kopieren\", () -> { Zwischenablage.lege(text); })`" },
        { art: "hinweis", ton: "info", md: "**EXE unter Linux:** Dort liefert dein Programm den Text selbst. Ist es beendet, ist er weg – außer die Arbeitsumgebung hebt ihn auf." }
      ]
    },
    {
      id: "std-stammtisch",
      gruppe: STD,
      ordnung: 595,
      titel: "Stammtisch – gemeinsam spielen",
      tier: 2,
      inhalt: [
        { art: "kurz", md: "Am `Stammtisch` sitzen mehrere Gäste im selben Raum, jeder an seinem Gerät: Sie teilen einen gemeinsamen Zustand, schicken sich Nachrichten und sehen, wer da ist. Ein vierstelliger Code führt alle zusammen." },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 2,
          uiEreignisse: [{ typ: "stammtisch" }, { typ: "klick", id: "mehr" }, { typ: "stammtisch" }],
          stammtischEreignisse: [
            { typ: "verbunden", nr: 1 },
            { typ: "dienst", nr: 1, n: { v: 1, typ: "raum", code: "AB2D", ich: "anna", marke: "0123456789012345678901", neu: false, bestaetigt: 0,
              gaeste: [{ id: "bert", platz: 1, profil: "Bert", zuschauen: false }, { id: "anna", platz: 2, profil: "Anna", zuschauen: false }], stand: [["pizzen", 4]] } },
            null, null,
            { typ: "dienst", nr: 1, n: { v: 1, typ: "quittung", nr: 1, ok: true } },
            { typ: "dienst", nr: 1, n: { v: 1, typ: "nachricht", von: "bert", wert: "Mehr Käse!" } }
          ],
          code: z(
            "Stammtisch tisch = neu Stammtisch(\"pizzazaehler\");   // Bereich: dein Programm, a–z, 0–9 und -",
            "Theke theke = neu Theke(\"Pizzazähler\", breite: 320, hoehe: 160);",
            "Schild stand = neu Schild(\"\");",
            "stand.binde(\"text\", () -> tisch.code() + \": \" + tisch.hole(\"pizzen\", 0) + \" Pizzen, \" + tisch.gaeste().länge() + \" Gäste\");",
            "",
            "tisch.beiStatus(s -> { Bote.sage((\"Status: \" + s)); });",
            "tisch.beiAenderung((schlüssel, wert, von) -> { Bote.sage((schlüssel + \" = \" + wert + \" von \" + von)); });",
            "tisch.beiNachricht((wert, von) -> { Bote.sage((von + \" sagt: \" + wert)); });",
            "",
            "theke.zeige(neu Stapel([stand,",
            "    neu Knopf(\"Noch eine\", () -> { tisch.lege(\"pizzen\", tisch.hole(\"pizzen\", 0) + 1); }, id: \"mehr\")]));",
            "tisch.betrete(\"AB2D\", \"Anna\");   // \"\" statt des Codes legt einen neuen Raum an",
            "theke.bediene();"
          )
        },
        { art: "ausgabe", text: "Status: verbindet\nStatus: offen\npizzen = 5 von anna\nbert sagt: Mehr Käse!" },
        { art: "text", md: "**Rückrufe** kommen wie Klicks in `theke.bediene()` an, am Herd vor jedem Takt von `herd.backe`. Beim Status `offen` ist der ganze Raum schon da: `code()`, `gaeste()` und alle Schlüssel. Danach melden `beiGaesten`, `beiNachricht` und `beiAenderung` nur noch, was sich ändert." },
        {
          art: "tabelle",
          kopf: ["Methode", "Wirkung"],
          zeilen: [
            ["`betrete(code, profil, zuschauen: nein)`", "Raum betreten; `\"\"` = neuer Raum mit frischem Code. `profil` ist ein beliebiger Wert (Name, Farbe …)"],
            ["`verlasse()`", "Raum verlassen; am Programmende geschieht das von selbst"],
            ["`status()`, `grund()`", "`zu`, `verbindet`, `offen` oder `getrennt` · nach einem Fehlschlag `voll`, `überlastet` oder `nicht erreichbar`"],
            ["`code()`, `ich()`, `istNeu()`", "Raumcode · eigene Gast-ID · `ja`, wenn du den Raum gerade angelegt hast und ihn füllen sollst"],
            ["`gaeste()`", "Blech aus Speisekarten `{id, platz, profil, zuschauen}` in Beitrittsreihenfolge"],
            ["`setzeProfil(p)`, `setzeZuschauen(d)`", "eigenes Profil ändern · nur zuschauen: Nachrichten ja, Zustand ändern nein"],
            ["`sende(wert)`", "Nachricht an alle anderen; wer nicht da ist, verpasst sie"],
            ["`lege(schlüssel, wert)`, `entferne(schlüssel)`", "gemeinsamen Zustand ändern"],
            ["`legeAlle(speisekarte, ersetze: nein)`", "mehrere Schlüssel in einem Schritt; `ersetze: ja` tauscht den ganzen Zustand aus"],
            ["`legeWennFrei(schlüssel, wert)`", "nur, wenn es den Schlüssel noch nicht gibt – für „Wer zuerst kommt …“"],
            ["`hole(schlüssel, ersatz)`, `schlüssel()`", "Zustand lesen"]
          ]
        },
        { art: "text", md: "**Alle sehen dasselbe.** Der Dienst bringt die Änderungen aller Gäste in eine Reihenfolge, die letzte gewinnt. Deine eigenen gelten bei dir sofort. Bricht die Verbindung ab, steht der Status auf `getrennt`, und dein Programm kehrt von selbst zurück; was du inzwischen geschrieben hast, wird nachgereicht. Nachrichten gehen in dieser Zeit verloren – was bleiben soll, gehört in den Zustand." },
        { art: "text", md: "**Grenzen:** 32 Gäste je Raum, Nachricht 16 KiB, Zustand 256 KiB und 2000 Schlüssel, Profil 1 KiB, sonst `LaufzeitAnanas`. Werte wie in der Vorratskammer: Zahlen, Texte, Wahrheitswerte, `karton`, Bleche und Speisekarten. Räume leben nur im Arbeitsspeicher; fünf Minuten nach dem letzten Gast sind sie weg." },
        { art: "hinweis", ton: "warnung", md: "**Der Code ist kein Passwort.** Wer ihn kennt oder errät, ist im Raum und kann alles lesen und ändern. Leg nichts Vertrauliches hinein und vertrau fremden Werten nicht blind." },
        { art: "hinweis", ton: "info", md: "Ohne Stammtisch (Kommandozeile, Dienst aus) bleibt der Status `zu`, und es gibt einmal `W0105`. Zum Ausprobieren: Beispiel „Einkaufsliste“ in zwei Fenstern öffnen." }
      ]
    },
    {
      id: "std-link",
      gruppe: STD,
      ordnung: 589,
      titel: "Link – App-Links mit Werten",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "Ein App-Link kann Werte tragen: `…/#app=<id>&raum=ABCD`. Mit `Link` liest dein Programm sie, bildet Links zum Einladen und ändert die eigene Adresse." },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 1,
          code: z(
            "margherita raum = Link.wert(\"raum\", \"NEU1\");",
            "Bote.sage((\"Raum \" + raum));",
            "",
            "Speisekarte<margherita, margherita> werte = neu Speisekarte<>();",
            "werte.lege(\"raum\", raum);",
            "Link.setze(werte);                       // Neuladen landet wieder in diesem Raum",
            "",
            "margherita einladung = Link.mit(werte);  // karton, wenn das Programm keinen Link hat",
            "Bote.sage((einladung == karton ? \"Teile das Projekt, dann gibt es einen Link.\" : einladung));"
          )
        },
        { art: "ausgabe", text: "Raum NEU1\nTeile das Projekt, dann gibt es einen Link." },
        {
          art: "tabelle",
          kopf: ["Aufruf", "Bedeutung"],
          zeilen: [
            ["`Link.wert(schlüssel, ersatz)`", "ein Wert aus der Adresse, sonst `ersatz` (ohne Angabe `karton`)"],
            ["`Link.werte()`", "alle Werte als Speisekarte Text → Text"],
            ["`Link.mit(werte)`", "Adresse dieses Programms mit genau diesen Werten, sonst `karton`"],
            ["`Link.setze(werte)`", "ersetzt die Werte in der Adresse, ohne neu zu laden (nur im App-Link)"]
          ]
        },
        { art: "text", md: "- **Schlüssel:** Kleinbuchstaben `a–z`, Ziffern und `-`, höchstens 32 Zeichen, vorn ein Buchstabe. `app` und `h` sind vergeben.\n- **Werte** werden zu Text und dürfen 500 Zeichen lang sein, alle zusammen 8192 (in der Adresse). `karton` lässt den Schlüssel weg. Passt etwas nicht, gibt es eine `LaufzeitAnanas`.\n- **Ohne Argument** bedeuten `mit()` und `setze()`: keine Werte.\n- **Eine Adresse** haben App-Links, geteilte Projekte und Beispiele im Playground. Im Terminal, in der EXE und in der Android-App gibt es keine.\n- In einer Küche (`brigade`) gibt es eine `KüchenAnanas`." },
        { art: "hinweis", ton: "warnung", md: "**Werte sind fremde Eingaben:** Jeder kann einen Link ändern. Prüfe sie wie eine Eingabe und schreib keine Geheimnisse hinein." }
      ]
    },
    {
      id: "std-theke",
      gruppe: STD,
      ordnung: 590,
      titel: "Theke – Fenster & Knöpfe",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "Mit der `Theke` bekommt dein Programm ein eigenes Fenster mit Schildern, Eingabefeldern und Knöpfen – wie eine Pizzatheke, an der der Gast zeigt und klickt. Im Playground erscheint es als Vorschaufenster, im heruntergeladenen Programm als echtes Fenster." },
                { art: "bild", src: "img/doku/re-theke.svg", alt: "Ein Fenster namens Pizzarechner mit grüner Markise. Darin ein Stapel aus Schild (Macht 16,00 €), Eingabe (2), Haken (extra Käse) und Knopf (Backen!). Ein Klick auf den Knopf geht an theke.bediene(), das den Rückruf aufruft; der Rückruf ändert mit setzeText das Schild.", unterschrift: "Zutaten in einem Stapel, Klick → `bediene()` ruft deinen Rückruf → der Rückruf ändert, was der Gast sieht." },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 1,
          uiEreignisse: [{ typ: "aenderung", id: "z2", wert: "2" }, { typ: "klick", id: "z3" }],
          code: z(
            "Theke theke = neu Theke(\"Pizzarechner\", breite: 420, hoehe: 320);",
            "Schild preis = neu Schild(\"Noch nichts bestellt.\");",
            "Eingabe anzahl = neu Eingabe(platzhalter: \"Wie viele Pizzen?\");",
            "Knopf backen = neu Knopf(\"Backen!\", () -> {",
            "    funghi n = anzahl.wert().alsZahl();",
            "    preis.setzeText((\"Macht \" + (n * 8).währung(\"€\")));",
            "});",
            "theke.zeige(neu Stapel([preis, anzahl, backen]));",
            "theke.bediene();"
          )
        },
        { art: "text", md: "Tippt der Gast `2` und klickt **Backen!**, steht auf dem Schild `Macht 16,00 €`. Das Programm endet, wenn der Gast das Fenster schließt. Die Theke läuft in beiden Motoren gleich – im Interpreter und im Wasm-Motor (auch im heruntergeladenen Programm). Soll das Schild der Eingabe schon beim Tippen folgen, ganz ohne Knopf, bindest du es: `preis.binde(\"text\", () -> …)` – siehe *Zettel & Bindungen*." },
        {
          art: "details",
          titel: "Alle Zutaten",
          inhalt: [
            { art: "text", md: "Jedes Bauteil heißt **Zutat**. Alle Zutaten können `id()`, `sichtbar(ja/nein)`, `stil(schlüssel, wert)`, `animiere(art)` und `uebergang(ja/nein)` (siehe *Animationen* unten), `marke(text)` (ein Abzeichen am Reiter, siehe *Reiter*), `zeigeDich()` (siehe *Formulare*) sowie `binde(eigenschaft, fn)` und `bindeStil(schlüssel, fn)` – eine Eigenschaft oder ein Stil folgt dann einem Ausdruck (siehe *Zettel & Bindungen*). Die verändernden Methoden (`setzeText`, `aktiv`, `stil`, `sichtbar`, `beiKlick` …) geben die Zutat selbst zurück – du kannst sie also **verketten**: `neu Knopf(\"OK\").aktiv(nein).stil(\"farbe\", \"basilikum\")`. Ein erneutes `beiKlick`/`beiAenderung`/`beiTaste` **ersetzt** den alten Rückruf, `karton` entfernt ihn." },
            {
              art: "tabelle",
              kopf: ["Zutat", "Wozu", "Erzeugen", "Methoden"],
              zeilen: [
                ["`Theke`", "das Fenster", "`neu Theke(titel, breite: 480, hoehe: 360)`", "`zeige(zutat)`, `bediene()`, `schliesse()`, `setzeTitel(t)`, `schwebe(text, bei)`"],
                ["`Schild`", "Text zum Anzeigen", "`neu Schild(text)`", "`text()`, `setzeText(t)`"],
                ["`Knopf`", "Knopf zum Klicken", "`neu Knopf(text)` oder `neu Knopf(text, () -> { … })`", "`text()`, `setzeText(t)`, `beiKlick(fn)`, `aktiv(ja/nein)`"],
                ["`Eingabe`", "einzeiliges Textfeld, auf Wunsch mit Kalender oder Zahlentastatur (siehe *Formulare*)", "`neu Eingabe(wert: \"\", platzhalter: \"\", art: \"text\")`, dazu `maxlaenge: 20`, `nurlesen: ja`", "`wert()`, `setzeWert(t)`, `beiAenderung(fn)` (bekommt den Text), `beiEnter(fn)`, `aktiv(ja/nein)`, `nurlesen(ja/nein)`"],
                ["`Verweis`", "Link, der den Browser öffnet", "`neu Verweis(text, \"https://…\")`", "`text()`, `setzeText(t)`, `url()`, `setzeUrl(t)` (siehe *Formulare*)"],
                ["`Haken`", "Ankreuzfeld", "`neu Haken(text, an: nein)`", "`an()`, `setzeAn(ja/nein)`, `beiAenderung(fn)` (bekommt `ja`/`nein`), `aktiv(ja/nein)`"],
                ["`Stapel`", "Zutaten untereinander", "`neu Stapel([a, b, c])`", "`hinzu(zutat)`, `leeren()`"],
                ["`Reihe`", "Zutaten nebeneinander", "`neu Reihe([a, b, c])`, `umbruch: ja` für schmale Fenster", "`hinzu(zutat)`, `leeren()`"],
                ["`Raster`", "Spielbrett aus Zellen", "`neu Raster(zeilen, spalten)`", "`zelle(z, s, zeichen: …)`, `beiKlick(fn)`, `beiZiehen(fn)` … (siehe *Spielbretter und Dialoge*)"],
                ["`Dialog`", "Fenster über der Theke", "`neu Dialog(titel, inhalt, art: \"mitte\")`", "`oeffne()`, `schliesse()`, `offen()`, `beiSchliessen(fn)`, `hinzu(zutat)`"],
                ["`Ueberzug`", "eine Zutat mittig über einer anderen", "`neu Ueberzug(unten, oben)`", "–"],
                ["`Abschnitt`", "Stapel mit Überschrift, auf Wunsch zuklappbar", "`neu Abschnitt(\"Karte\", [a, b])`", "wie `Stapel`, dazu `titel()`, `setzeTitel(t)`, `klappbar(ja)` (der Gast darf am Kopf zu- und aufklappen), `zu(ja)`/`zu()` (Inhalt eingeklappt – geht auch ohne `klappbar`), `beiAenderung(fn)` (bekommt `ja`, wenn zugeklappt wurde)"],
                ["`Reiter`", "mehrere Seiten mit Reitern oben, eine ist sichtbar", "`neu Reiter([\"Ofen\", \"Karte\"], [seite1, seite2])`", "`waehle(n)` (ab 1), `gewaehlt()`, `beiAenderung(fn)` (bekommt die Seitennummer), `setzeTitel(n, t)`, `titel(n)`. Eine Seite mit `sichtbar(nein)` verliert ihren Reiter"],
                ["`Auswahl`", "Umschalter: genau eine Option ist gewählt", "`neu Auswahl([\"1×\", \"10×\", \"100×\", \"Max\"], gewaehlt: 1)`, mit `art: \"liste\"` als Aufklappliste", "`waehle(n)` (ab 1), `gewaehlt()`, `optionen()`, `setzeOptionen(b)`, `beiAenderung(fn)` (bekommt die Nummer), `aktiv(ja/nein)`"],
                ["`Fortschritt`", "Fortschrittsbalken", "`neu Fortschritt(wert: 0, text: \"\")`", "`wert()`, `setzeWert(x)` (0 bis 1, wird begrenzt), `text()`, `setzeText(t)`"],
                ["`Tabelle`", "Tabelle zum Anzeigen", "`neu Tabelle(spalten, zeilen)`", "`spalten()`, `setzeSpalten(b)`, `zeilen()`, `setzeZeilen(b)` – Zellen erscheinen als Text"],
                ["`Takt`", "unsichtbarer Zeitgeber", "`neu Takt(1s, anzahl -> { … })`", "`aktiv(ja/nein)`, `intervall()`, `setzeIntervall(d)`, `beiTakt(fn)`"],
                ["`Tastatur`", "unsichtbar wie der Takt: meldet Tastendrücke im Fenster", "`neu Tastatur(taste -> { … })`, mit `kuerzel: ja` auch `Strg+z`, `Alt+x` …", "`beiTaste(fn)` (bekommt den Tastennamen als Text), `aktiv(ja/nein)` – muss im gezeigten Baum liegen (siehe *Tasten, Umschalter, Klappen*)"],
                ["`Zettel`", "**keine Zutat**: ein beobachtbarer Wert, an den Zutaten ihre Eigenschaften binden", "`neu Zettel(wert)`", "`wert()`, `setze(w)` – siehe *Zettel & Bindungen*"]
              ]
            },
            { art: "text", md: "Stapel, Reihen, Abschnitte und Reiter lassen sich ineinander schachteln – so baust du jedes Layout aus Kästen. Jede Zutat kann außerdem einen **Hinweis** tragen: `knopf.hinweis(\"Lässt den Teig gehen\")` zeigt den Text, wenn der Gast mit der Maus darüber fährt; `hinweis()` liest ihn." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              uiEreignisse: [{ typ: "klick", id: "z4" }, { typ: "klick", id: "z4" }, { typ: "aenderung", id: "z6", wert: 2 }],
              code: z(
                "Theke theke = neu Theke(\"Pizzeria\");",
                "Fortschritt teig = neu Fortschritt(wert: 0.25, text: \"Teig geht …\");",
                "Tabelle karte = neu Tabelle([\"Pizza\", \"Preis\"], [[\"Margherita\", 8.währung(\"€\")], [\"Funghi\", 9.währung(\"€\")]]);",
                "Abschnitt preise = neu Abschnitt(\"Karte\", [karte]);",
                "Knopf warten = neu Knopf(\"Warten\", () -> { teig.setzeWert(teig.wert() + 0.5); });",
                "warten.hinweis(\"Lässt den Teig weiter gehen\");",
                "Reiter reiter = neu Reiter([\"Ofen\", \"Karte\"], [neu Stapel([teig, warten]), preise]);",
                "reiter.beiAenderung(n -> { Bote.sage((\"Seite \" + n)); });",
                "theke.zeige(reiter);",
                "theke.bediene();",
                "Bote.sage((\"Teig: \" + teig.wert() + \", Seite \" + reiter.gewaehlt()));"
              )
            },
            { art: "ausgabe", text: z("Seite 2", "Teig: 1, Seite 2") },
            { art: "text", md: "Der Gast klickt zweimal auf **Warten** (der Balken bleibt bei 1 = voll stehen) und wechselt dann auf den Reiter **Karte**." }
          ]
        },
        {
          art: "details",
          titel: "Fehlt etwas oder ist es karton?",
          inhalt: [
            { art: "text", md: "Merksatz: **Was immer angezeigt wird, nimmt jeden Wert als Text – auch `karton`. Was man weglassen kann, lässt `karton` weg.** Der Text eines `Schild`s, `Knopf`s oder `Haken`s, der Wert einer `Eingabe` und der Titel von `Theke` und `Abschnitt` werden angezeigt: `karton` erscheint dort als Wort „karton“. Fehlt das Argument ganz, bleibt beim Erzeugen der Text leer. Der Text eines `Fortschritt`s (und `platzhalter` und `hinweis`) ist dagegen optional: `karton` heißt dort „nichts anzeigen“." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Schild a = neu Schild(karton);",
                "Schild b = neu Schild();",
                "Fortschritt f = neu Fortschritt(wert: 0.5, text: \"halb\");",
                "f.setzeText(karton);",
                "Bote.sage((\"[\" + a.text() + \"]\"));",
                "Bote.sage((\"[\" + b.text() + \"]\"));",
                "Bote.sage((\"[\" + f.text() + \"]\"));"
              )
            },
            { art: "ausgabe", text: z("[karton]", "[]", "[]") }
          ]
        },
        {
          art: "details",
          titel: "Zettel & Bindungen – die Theke folgt dem Zustand",
          inhalt: [
            { art: "text", md: "Ein gutes Theke-Programm ändert seinen Zustand **nur in Rückrufen** – und was der Gast sieht, folgt diesem Zustand **von selbst**. Dafür gibt es den `Zettel` (ein Wert, der weiß, wer ihn liest) und `binde` (eine Eigenschaft, die einem Ausdruck folgt). Der `Takt` ist dann nur noch für die Simulation da – nicht fürs Zeichnen." },
            { art: "text", md: "**Vorher – so sah es bis v4 aus:** Ein `zeichne()` setzt nach jedem Klick und jedem Takt alle Schilder und Knöpfe neu. Das funktioniert, aber jeder Rückruf muss daran denken, `zeichne()` zu rufen, und `zeichne()` muss alles kennen, was auf der Theke liegt." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              uiEreignisse: [{ typ: "takt", id: "backofen", anzahl: 1 }, { typ: "klick", id: "verkaufen" }, { typ: "klick", id: "verkaufen" }, { typ: "takt", id: "backofen", anzahl: 2 }, { typ: "klick", id: "verkaufen" }],
              uiErwartet: [
                { v: 1, op: "fenster", titel: "Pizzeria", breite: 480, hoehe: 360 },
                { v: 1, op: "baum", wurzel: { id: "z1", art: "stapel", kinder: [{ id: "lager", art: "schild", text: "Im Lager: 0" }, { id: "kasse", art: "schild", text: "0,00 €" }, { id: "verkaufen", art: "knopf", text: "Verkaufen", aktiv: false }, { id: "backofen", art: "takt", intervall: 1000 }] } },
                { v: 1, op: "aendere", aenderungen: [{ id: "lager", text: "Im Lager: 1" }, { id: "verkaufen", aktiv: true }] },
                { v: 1, op: "aendere", aenderungen: [{ id: "lager", text: "Im Lager: 0" }, { id: "kasse", text: "8,00 €" }, { id: "verkaufen", aktiv: false }] },
                { v: 1, op: "aendere", aenderungen: [{ id: "lager", text: "Im Lager: 2" }, { id: "verkaufen", aktiv: true }] },
                { v: 1, op: "aendere", aenderungen: [{ id: "lager", text: "Im Lager: 1" }, { id: "kasse", text: "16,00 €" }] }
              ],
              code: z(
                "Theke theke = neu Theke(\"Pizzeria\");",
                "salami pizzen = 0;",
                "salami geld = 0;",
                "Schild lager = neu Schild(id: \"lager\");",
                "Schild kasse = neu Schild(id: \"kasse\");",
                "Knopf verkaufen = neu Knopf(\"Verkaufen\", id: \"verkaufen\");",
                "Takt backofen = neu Takt(1s, id: \"backofen\");",
                "leer zeichne() {",
                "    lager.setzeText((\"Im Lager: \" + pizzen));",
                "    kasse.setzeText(geld.währung(\"€\"));",
                "    verkaufen.aktiv(pizzen > 0);",
                "}",
                "backofen.beiTakt(anzahl -> { pizzen += anzahl; zeichne(); });",
                "verkaufen.beiKlick(() -> { pizzen--; geld += 8; zeichne(); });",
                "zeichne();",
                "theke.zeige(neu Stapel([lager, kasse, verkaufen, backofen]));",
                "theke.bediene();",
                "Bote.sage((pizzen + \" Pizzen übrig, \" + geld.währung(\"€\") + \" in der Kasse\"));"
              )
            },
            { art: "ausgabe", text: "1 Pizzen übrig, 16,00 € in der Kasse" },
            { art: "text", md: "**Nachher – mit `Zettel` und `binde`:** Die beiden Zahlen liegen auf Zetteln. Jedes Schild und der Knopf **binden** ihre Eigenschaft einmal beim Aufbau an einen Ausdruck; die Rückrufe ändern nur noch die Zettel. Kein `zeichne()`, keine Merkvariable, kein Vergleich von Hand." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              uiEreignisse: [{ typ: "takt", id: "backofen", anzahl: 1 }, { typ: "klick", id: "verkaufen" }, { typ: "klick", id: "verkaufen" }, { typ: "takt", id: "backofen", anzahl: 2 }, { typ: "klick", id: "verkaufen" }],
              uiErwartet: [
                { v: 1, op: "fenster", titel: "Pizzeria", breite: 480, hoehe: 360 },
                { v: 1, op: "baum", wurzel: { id: "z1", art: "stapel", kinder: [{ id: "lager", art: "schild", text: "Im Lager: 0" }, { id: "kasse", art: "schild", text: "0,00 €" }, { id: "verkaufen", art: "knopf", text: "Verkaufen", aktiv: false }, { id: "backofen", art: "takt", intervall: 1000 }] } },
                { v: 1, op: "aendere", aenderungen: [{ id: "lager", text: "Im Lager: 1" }, { id: "verkaufen", aktiv: true }] },
                { v: 1, op: "aendere", aenderungen: [{ id: "lager", text: "Im Lager: 0" }, { id: "kasse", text: "8,00 €" }, { id: "verkaufen", aktiv: false }] },
                { v: 1, op: "aendere", aenderungen: [{ id: "lager", text: "Im Lager: 2" }, { id: "verkaufen", aktiv: true }] },
                { v: 1, op: "aendere", aenderungen: [{ id: "lager", text: "Im Lager: 1" }, { id: "kasse", text: "16,00 €" }] }
              ],
              code: z(
                "Theke theke = neu Theke(\"Pizzeria\");",
                "Zettel pizzen = neu Zettel(0);",
                "Zettel geld = neu Zettel(0);",
                "Schild lager = neu Schild(id: \"lager\");",
                "lager.binde(\"text\", () -> (\"Im Lager: \" + pizzen.wert()));",
                "Schild kasse = neu Schild(id: \"kasse\");",
                "kasse.binde(\"text\", () -> geld.wert().währung(\"€\"));",
                "Knopf verkaufen = neu Knopf(\"Verkaufen\", id: \"verkaufen\");",
                "verkaufen.binde(\"aktiv\", () -> pizzen.wert() > 0);",
                "verkaufen.beiKlick(() -> { pizzen.setze(pizzen.wert() - 1); geld.setze(geld.wert() + 8); });",
                "Takt backofen = neu Takt(1s, anzahl -> { pizzen.setze(pizzen.wert() + anzahl); }, id: \"backofen\");",
                "theke.zeige(neu Stapel([lager, kasse, verkaufen, backofen]));",
                "theke.bediene();",
                "Bote.sage((pizzen.wert() + \" Pizzen übrig, \" + geld.wert().währung(\"€\") + \" in der Kasse\"));"
              )
            },
            { art: "ausgabe", text: "1 Pizzen übrig, 16,00 € in der Kasse" },
            { art: "text", md: "Der Ofen tickt einmal (1 Pizza, der Knopf wird aktiv), der Gast verkauft (0 Pizzen, 8 €, Knopf aus), klickt noch einmal ins Leere (ein Klick auf einen inaktiven Knopf wird ignoriert), der Ofen holt zwei Schläge nach, ein letzter Verkauf. Beide Fassungen schicken **genau dieselben Nachrichten** ans Fenster – die Theke sendet nur, was sich wirklich ändert. Der Unterschied steckt im Programm: Die zweite Fassung weiß an einer Stelle, *wie* etwas angezeigt wird, und an einer anderen, *wann* sich etwas ändert." },
            { art: "text", md: "**Die Bausteine:**" },
            {
              art: "tabelle",
              kopf: ["Baustein", "Was er tut"],
              zeilen: [
                ["`neu Zettel(wert)`", "ein beobachtbarer Wert – keine Zutat, wird nicht gezeigt. Ohne Argument steht `karton` drauf. Textform `Zettel(5)`."],
                ["`zettel.wert()`", "liest den Wert. Innerhalb einer Bindung merkt sich die Theke: *Diese Bindung hängt an diesem Zettel.*"],
                ["`zettel.setze(w)`", "schreibt den Wert. Ist er **ungleich** dem alten (wie `==`), werden alle Bindungen, die den Zettel gelesen haben, neu gerechnet. Gibt den Zettel zurück."],
                ["`Zettel.aus(fn)`", "ein **abgeleiteter** Zettel: sein Wert ist das Ergebnis von `fn` (Funktion ohne Parameter) und wird nur neu gerechnet, wenn sich eine gelesene Quelle ändert – wie eine Bindung, nur ohne Zutat. `setze` ist verboten (er hat schon einen Schreiber). Siehe *Abgeleitete Zettel* unten."],
                ["`zutat.binde(eigenschaft, fn)`", "bindet eine Eigenschaft (`\"text\"`, `\"aktiv\"`, `\"wert\"`, `\"an\"`, `\"sichtbar\"`, `\"hinweis\"` …) an eine Funktion ohne Parameter. Wird sofort einmal ausgewertet; danach immer, wenn sich eine gelesene Quelle ändert. Gibt die Zutat zurück (verkettbar)."],
                ["`zutat.bindeStil(schlüssel, fn)`", "dasselbe für einen Stil (`\"farbe\"`, `\"breite\"`, `\"zeilen\"` …). Liefert `fn` `karton`, wird der Stil entfernt."],
                ["`binde(eigenschaft, karton)`, `bindeStil(schlüssel, karton)`", "löst die Bindung – danach darf die Eigenschaft wieder von Hand gesetzt werden. Ein erneutes `binde` derselben Eigenschaft ersetzt die alte Bindung."]
              ]
            },
            { art: "text", md: "**Bindbar sind:** `Schild` `text`; `Knopf` `text`, `aktiv`; `Eingabe` `wert`, `min`, `max`, `aktiv`, `nurlesen`; `Verweis` `text`, `url`; `Haken` `text`, `an`, `aktiv`; `Raster` `aktiv`; `Dialog` `titel`, `offen`; `Takt` `aktiv`, `intervall`; `Fortschritt` `wert`, `text`; `Abschnitt` `titel`, `klappbar`, `zu`; `Tabelle` `spalten`, `zeilen`; `Reiter` `gewaehlt`; `Auswahl` `optionen`, `gewaehlt`, `aktiv`; `Tastatur` `aktiv` – und bei **jeder** Zutat `sichtbar`, `hinweis` und `marke`. Alle Stile gehen über `bindeStil`. Die Kinder eines Stapels sind nicht bindbar: Listen bleiben bei `hinzu` und `leeren`. Etwas anderes ergibt `LaufzeitAnanas: 'farbe' lässt sich an Schild(z1) nicht binden. Bindbar: text, sichtbar, hinweis, marke.`; ohne Funktion `TypAnanas: binde() braucht eine Funktion, z. B. () -> { … }.`" },
            { art: "text", md: "**Quellen: Zettel *und* Zutaten.** Nicht nur `zettel.wert()` wird als Quelle gemerkt, sondern auch jeder **Getter einer Zutat**: `eingabe.wert()`, `haken.an()`, `knopf.aktiv()`, `reiter.gewaehlt()`, `abschnitt.zu()`, `schild.text()` … Tippt der Gast in eine Eingabe oder hakt er etwas an, rechnen alle Bindungen neu, die diesen Getter gelesen haben – ganz ohne `beiAenderung`. Der Pizzarechner braucht so keinen einzigen Rückruf mehr:" },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              uiEreignisse: [{ typ: "aenderung", id: "anzahl", wert: "3" }, { typ: "aenderung", id: "familie", wert: true }, { typ: "aenderung", id: "anzahl", wert: "3" }],
              uiErwartet: [
                { v: 1, op: "fenster", titel: "Preis", breite: 480, hoehe: 360 },
                { v: 1, op: "baum", wurzel: { id: "z1", art: "stapel", kinder: [{ id: "anzahl", art: "eingabe", wert: "1" }, { id: "familie", art: "haken", text: "Familienpizza (+4 €)", an: false }, { id: "preis", art: "schild", text: "8,00 €" }] } },
                { v: 1, op: "aendere", aenderungen: [{ id: "preis", text: "24,00 €" }] },
                { v: 1, op: "aendere", aenderungen: [{ id: "preis", text: "36,00 €" }] }
              ],
              code: z(
                "Theke theke = neu Theke(\"Preis\");",
                "Eingabe anzahl = neu Eingabe(wert: \"1\", id: \"anzahl\");",
                "Haken familie = neu Haken(\"Familienpizza (+4 €)\", id: \"familie\");",
                "Schild preis = neu Schild(id: \"preis\");",
                "preis.binde(\"text\", () -> {",
                "    salami stueck = familie.an() ? 12 : 8;",
                "    serviere ((anzahl.wert().alsZahl() * stueck).währung(\"€\"));",
                "});",
                "theke.zeige(neu Stapel([anzahl, familie, preis]));",
                "theke.bediene();",
                "Bote.sage((\"Zum Schluss: \" + preis.text()));"
              )
            },
            { art: "ausgabe", text: "Zum Schluss: 36,00 €" },
            { art: "text", md: "Der Gast tippt `3` (24 €), hakt die Familienpizza an (36 €) und tippt noch einmal `3` – derselbe Wert, also keine Nachricht. Die Quellen werden bei **jeder** Auswertung neu gesammelt: Liest ein Ausdruck eine Quelle nur in einem `falls`-Zweig, hängt die Bindung nur dann an ihr. Was außerhalb einer Bindung gelesen wird, merkt sich niemand." },
            { art: "text", md: "**Die Regeln – kurz und in Nutzersprache:**\n\n- **Wann wird gerechnet?** Einmal **sofort beim `binde`** (danach liefert `schild.text()` schon den gebundenen Wert) – und sonst nur an den **Synchronisationspunkten**: nach jedem Rückruf, bevor `bediene()` wieder wartet, vor `zeige`, vor `schliesse` und am Programmende. Genau dann, wenn die Theke sowieso ihre Nachricht baut. Zwischenzustände in einem Rückruf sieht niemand; eine Bindung, die eine andere liest, folgt ihr am nächsten Synchronisationspunkt.\n- **Nur echte Änderungen.** Setzt eine Bindung oder ein Setter eine Eigenschaft auf **denselben** Wert, passiert nichts: keine Nachricht, keine Folgeberechnung. Das gilt seit v5 auch für `setzeText`, `aktiv(…)`, `stil(…)` & Co. – der frühere Satz „ein identischer Wert wird trotzdem gesendet“ gilt **nicht mehr**. Hand-Vergleiche wie `falls (neu != gezeigt)` kannst du streichen.\n- **Eine Bindung rechnet nur.** Im Ausdruck ist alles verboten, was Zustand ändert oder sendet: Setter wie `setzeText`, `hinzu`, `leeren`, `animiere`, `zeige`, `schliesse` und `zettel.setze` → `LaufzeitAnanas: Eine Bindung rechnet nur – 'setzeText' ist darin nicht erlaubt.` Getter, Rechnen, `Bote.sage`, eigene Methoden und `neu …` sind erlaubt. Wirft der Ausdruck, kommt die Ananas aus `binde()` bzw. aus `bediene()` wie bei einem Rückruf – fangbar mit `probier`, die Theke bleibt offen; was vorher schon berechnet war, geht noch ans Fenster.\n- **Eine Eigenschaft hat einen Schreiber.** Ist `text` gebunden, wirft `setzeText` → `LaufzeitAnanas: 'text' von Schild(z1) ist gebunden – setze den Zettel, nicht die Zutat.` Nur der **Gast** darf trotzdem schreiben: Tippt er in eine gebundene `Eingabe`, gilt sein Text, bis sich eine Quelle der Bindung ändert.\n- **Kreise.** Lesen zwei Bindungen einander und werden nie stabil, gibt die Theke nach 100 Durchläufen auf: `LaufzeitAnanas: Die Bindungen kommen nicht zur Ruhe – 'text' von Schild(z1) hängt von sich selbst ab.` Danach gelten alle Bindungen als beruhigt; erst die nächste Quellenänderung rechnet wieder. Ketten (A liest B, B liest einen Zettel) sind harmlos – sie konvergieren, weil nur echte Änderungen weitergegeben werden.\n- **Blech oder Objekt auf einem Zettel.** `setze` vergleicht Zahlen, Texte, `ja`/`nein`, `karton` und Dauern nach Wert, alles andere nach **Identität**. Ein Blech, das du mit `hinzu` veränderst, ist dasselbe Blech – `liste.setze(liste.wert())` ändert nichts. Setze stattdessen eine Kopie: `liste.setze(liste.wert().kopie())` – oder nimm den Taktgeber-Trick unten." },
            { art: "hinweis", ton: "info", md: "**W0103 – die Bindung, die nur einmal rechnet:** Liest ein Ausdruck bei seiner ersten Auswertung **weder Zettel noch Zutat-Getter** (etwa nur eine gewöhnliche Variable oder ein Blech), kann die Theke nie merken, dass sich etwas geändert hat – die Bindung wird nie wieder berechnet, und du bekommst `W0103: Die Bindung 'text' von Schild(z1) liest weder Zettel noch Zutat – sie rechnet nur einmal.` (bei Stilen: `Die Bindung Stil 'farbe' von …`). Typischer Fehler: `anzeige.binde(\"text\", () -> bestellungen.länge() + \" Bestellungen\")` mit einem gewöhnlichen `Blech` – Dein Rückruf ruft `hinzu`, das Schild bleibt bei 0. Ausweg für objektlastige Zustände: ein Zettel `stand` als **Taktgeber**." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              uiEreignisse: [{ typ: "klick", id: "neue" }, { typ: "klick", id: "neue" }],
              uiErwartet: [
                { v: 1, op: "fenster", titel: "Bestellungen", breite: 480, hoehe: 360 },
                { v: 1, op: "baum", wurzel: { id: "z1", art: "stapel", kinder: [{ id: "anzeige", art: "schild", text: "Bestellt (0): " }, { id: "neue", art: "knopf", text: "Salami bestellen" }] } },
                { v: 1, op: "aendere", aenderungen: [{ id: "anzeige", text: "Bestellt (1): Salami" }] },
                { v: 1, op: "aendere", aenderungen: [{ id: "anzeige", text: "Bestellt (2): Salami, Salami" }] }
              ],
              code: z(
                "Theke theke = neu Theke(\"Bestellungen\");",
                "Blech<margherita> bestellungen = [];",
                "Zettel stand = neu Zettel(0);",
                "Schild anzeige = neu Schild(id: \"anzeige\");",
                "anzeige.binde(\"text\", () -> {",
                "    stand.wert();                                   // Taktgeber lesen – sonst W0103",
                "    serviere ((\"Bestellt (\" + bestellungen.länge() + \"): \" + bestellungen.verbinde(\", \")));",
                "});",
                "Knopf neue = neu Knopf(\"Salami bestellen\", () -> {",
                "    bestellungen.hinzu(\"Salami\");                   // das Blech ändert sich in sich – kein Zettel merkt es",
                "    stand.setze(stand.wert() + 1);                  // darum: Taktgeber weiterdrehen",
                "}, id: \"neue\");",
                "theke.zeige(neu Stapel([anzeige, neue]));",
                "theke.bediene();",
                "Bote.sage((anzeige.text()));"
              )
            },
            { art: "ausgabe", text: "Bestellt (2): Salami, Salami" },
            { art: "text", md: "**Abgeleitete Zettel – eine Rechnung, viele Leser.** Hängen Text, `aktiv` und Balken einer Zutat an derselben (womöglich teuren) Rechnung, legst du die Rechnung auf einen **abgeleiteten Zettel**: `Zettel preis = Zettel.aus(() -> …);`. Er rechnet sofort einmal und danach nur, wenn sich eine seiner Quellen ändert – an denselben Synchronisationspunkten und nach denselben Regeln wie eine Bindung. Beliebig viele Bindungen (und andere abgeleitete Zettel) lesen ihn mit `preis.wert()`; die Rechnung läuft trotzdem nur **einmal** je Änderung. Ein Memo von Hand (`falls (takt == schonGerechnet) …`) brauchst du nicht mehr." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              uiEreignisse: [{ typ: "klick", id: "backen" }, { typ: "klick", id: "backen" }, { typ: "klick", id: "kaufen" }, { typ: "klick", id: "backen" }],
              uiErwartet: [
                {"v":1,"op":"fenster","titel":"Ofen-Upgrade","breite":480,"hoehe":360},
                {"v":1,"op":"baum","wurzel":{"id":"z1","art":"stapel","kinder":[{"id":"info","art":"schild","text":"Ofen Stufe 1 – 0,00 € in der Kasse"},{"id":"kaufen","art":"knopf","text":"Ausbauen für 10,00 €","aktiv":false},{"id":"balken","art":"fortschritt","wert":0},{"id":"backen","art":"knopf","text":"Backen +8 €"}]}},
                {"v":1,"op":"aendere","aenderungen":[{"id":"info","text":"Ofen Stufe 1 – 8,00 € in der Kasse"},{"id":"balken","wert":0.8}]},
                {"v":1,"op":"aendere","aenderungen":[{"id":"info","text":"Ofen Stufe 1 – 16,00 € in der Kasse"},{"id":"kaufen","aktiv":true},{"id":"balken","wert":1}]},
                {"v":1,"op":"aendere","aenderungen":[{"id":"info","text":"Ofen Stufe 2 – 6,00 € in der Kasse"},{"id":"kaufen","text":"Ausbauen für 40,00 €","aktiv":false},{"id":"balken","wert":0.15}]},
                {"v":1,"op":"aendere","aenderungen":[{"id":"info","text":"Ofen Stufe 2 – 14,00 € in der Kasse"},{"id":"balken","wert":0.35}]}
              ],
              code: z(
                "Theke theke = neu Theke(\"Ofen-Upgrade\");",
                "Zettel geld = neu Zettel(0);",
                "Zettel stufe = neu Zettel(1);",
                "Zettel preis = Zettel.aus(() -> 10 * stufe.wert() * stufe.wert());   // eine Rechnung für alle drei",
                "Schild info = neu Schild(id: \"info\");",
                "info.binde(\"text\", () -> (\"Ofen Stufe \" + stufe.wert() + \" – \" + geld.wert().währung(\"€\") + \" in der Kasse\"));",
                "Knopf kaufen = neu Knopf(\"\", id: \"kaufen\");",
                "kaufen.binde(\"text\", () -> (\"Ausbauen für \" + preis.wert().währung(\"€\")));",
                "kaufen.binde(\"aktiv\", () -> geld.wert() >= preis.wert());",
                "kaufen.beiKlick(() -> { geld.setze(geld.wert() - preis.wert()); stufe.setze(stufe.wert() + 1); });",
                "Fortschritt balken = neu Fortschritt(id: \"balken\");",
                "balken.binde(\"wert\", () -> geld.wert() / preis.wert());",
                "Knopf backen = neu Knopf(\"Backen +8 €\", () -> { geld.setze(geld.wert() + 8); }, id: \"backen\");",
                "theke.zeige(neu Stapel([info, kaufen, balken, backen]));",
                "theke.bediene();",
                "Bote.sage((\"Stufe \" + stufe.wert() + \", nächster Ausbau \" + preis.wert().währung(\"€\")));"
              )
            },
            { art: "ausgabe", text: "Stufe 2, nächster Ausbau 40,00 €" },
            { art: "text", md: "Zweimal backen (16 €, der Ausbau für 10 € wird möglich), ausbauen (Stufe 2, 6 € übrig – der Preis springt auf 40 €, Knopftext und Balken folgen), noch einmal backen. `preis` rechnet dabei genau zweimal: beim Erzeugen und nach dem Ausbau.\n\n- **Wann?** Wie eine Bindung: sofort beim `Zettel.aus`, danach an den Synchronisationspunkten. **Im selben Rückruf** liefert `preis.wert()` nach `stufe.setze(…)` noch den alten Preis (wie `schild.text()` einer gebundenen Zutat) – rechne dort mit den Quellen selbst. Ohne `zeige`/`bediene` gibt es keine Synchronisationspunkte; dann rechnet er nur beim Erzeugen.\n- **Gleich bleibt gleich:** Liefert `fn` denselben Wert (wie `==`), merkt niemand etwas. Ein **neues Blech** je Rechnung ist aber immer „anders“ (Identität) – die Leser rechnen dann jedes Mal mit; die Theke sendet trotzdem nur echte Änderungen.\n- **Er rechnet nur:** `fn` darf nichts ändern (wie eine Bindung), `preis.setze(…)` wirft `LaufzeitAnanas: Der Zettel ist abgeleitet – setze seine Quellen, nicht ihn.`, `Zettel.aus` in einer Bindung wirft `Eine Bindung rechnet nur – 'aus' ist darin nicht erlaubt.` Liest `fn` keine Quelle, gibt es `W0103: Der abgeleitete Zettel liest weder Zettel noch Zutat – er rechnet nur einmal.`; kreisen abgeleitete Zettel ohne Ruhe, heißt es nach 100 Durchläufen `Die Bindungen kommen nicht zur Ruhe – ein abgeleiteter Zettel hängt von sich selbst ab.`" },
            { art: "text", md: "**So stellst du ein `zeichne()`-Programm um – in fünf Schritten:**\n\n1. Jede angezeigte Größe auf einen `Zettel` legen – oder sie direkt aus Zutat-Gettern ableiten (`anzahl.wert()`, `haken.an()`).\n2. Jeden `setzeText`-, `aktiv`- und `stil`-Aufruf in `zeichne()` durch ein `binde`/`bindeStil` beim Aufbau ersetzen – in derselben Reihenfolge.\n3. Rückrufe ändern nur noch Zettel und Zustand; der Aufruf `zeichne()` fliegt raus.\n4. „gezeigt“-Merkvariablen und Vergleiche von Hand streichen – die Theke sendet ohnehin nur echte Änderungen.\n5. Der `Takt` ruft nur noch die Simulation (`pizzen.setze(pizzen.wert() + anzahl)`), nie das Zeichnen.\n\nSo umgestellt sind in den Beispielen der **Ofen-Timer** (Zettel `timer`, Anzeige und Knöpfe gebunden) und der **Pizzarechner** (Text und Farbe des Preis-Schilds hängen direkt an der Eingabe und den Haken). Ein `Zettel` ohne Theke ist übrigens eine ganz gewöhnliche Schachtel – `wert()` und `setze()` funktionieren auch in einem Konsolenprogramm, nur beobachtet ihn dann niemand." }
          ]
        },
        {
          art: "details",
          titel: "Takt: die Theke tickt",
          inhalt: [
            { art: "text", md: "Ein `Takt` ist eine unsichtbare Zutat, die regelmäßig ihren Rückruf aufruft – für Uhren, Animationen und Idle-Spiele. Er läuft nur, solange er im **gezeigten** Baum liegt und `aktiv` ist; leg ihn einfach mit in einen Stapel. Der Takt treibt die **Simulation** an – was angezeigt wird, folgt dem Zustand über Bindungen (siehe *Zettel & Bindungen*).\n\n- Das Intervall ist eine Dauer von **mindestens 100 ms** (sonst `LaufzeitAnanas: Ein Takt braucht mindestens 100ms, nicht 50ms.`).\n- Der Rückruf bekommt `anzahl`: wie viele Takte seit dem letzten Aufruf vergangen sind. Normal ist das 1; war der Rechner kurz beschäftigt, holt der Takt verpasste Schläge auf einmal nach. Rechne darum immer mit `anzahl`.\n- Der Takt misst **echte** Zeit, nicht die simulierte Uhr – `Uhr.vorspulen` beschleunigt ihn nicht.\n- `aktiv(nein)` hält ihn an, `setzeIntervall(d)` ändert das Tempo." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              uiEreignisse: [{ typ: "takt", id: "z2", anzahl: 1 }, { typ: "takt", id: "z2", anzahl: 2 }],
              code: z(
                "Theke theke = neu Theke(\"Ofenuhr\");",
                "salami sekunden = 0;",
                "Schild anzeige = neu Schild(\"0 s\").stil(\"schrift\", \"riesig\");",
                "Takt takt = neu Takt(1s, anzahl -> {",
                "    sekunden += anzahl;",
                "    anzeige.setzeText((sekunden + \" s\"));",
                "    falls (sekunden >= 3) { theke.schliesse(); }",
                "});",
                "theke.zeige(neu Stapel([anzeige, takt]));",
                "theke.bediene();",
                "Bote.sage((\"Fertig nach \" + sekunden + \" s\"));"
              )
            },
            { art: "ausgabe", text: "Fertig nach 3 s" },
            { art: "text", md: "Hier kamen ein Schlag mit `anzahl` 1 und einer mit 2 – zusammen 3 Sekunden. `schrift: \"riesig\"` macht die Anzeige extra groß." },
            { art: "text", md: "**Meldungen der Reihe nach:** Eine eingebaute „Meldung“ mit Warteschlange gibt es absichtlich nicht – wie lange eine Nachricht steht und wie viele warten dürfen, entscheidet dein Spiel. Die Bausteine hast du schon: ein `Schild` als Anzeige, ein `Blech` als Schlange, ein `Takt`, der alle zwei Sekunden die nächste Zeile holt, und `animiere(\"einblenden\")` für den Auftritt." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              uiEreignisse: [{ typ: "takt", id: "melder", anzahl: 1 }, { typ: "takt", id: "melder", anzahl: 1 }, { typ: "klick", id: "stern" }, { typ: "takt", id: "melder", anzahl: 1 }, { typ: "takt", id: "melder", anzahl: 1 }],
              code: z(
                "Theke theke = neu Theke(\"Pizzeria\");",
                "Blech<margherita> schlange = [\"Neuer Ofen!\", \"Luigi ist da.\"];",
                "salami gezeigt = 0;",
                "Schild meldung = neu Schild(\"\", id: \"meldung\");",
                "Knopf stern = neu Knopf(\"Stern verdienen\", id: \"stern\").beiKlick(() -> { schlange.hinzu(\"+1 Stern\"); });",
                "Takt melder = neu Takt(2s, id: \"melder\").beiTakt(anzahl -> {",
                "    falls (schlange.istLeer()) { theke.schliesse(); }   // im Spiel eher: meldung.setzeText(\"\")",
                "    sonst {",
                "        meldung.setzeText(schlange.erstes()).animiere(\"einblenden\");",
                "        schlange.entferne(1);",
                "        gezeigt++;",
                "    }",
                "});",
                "theke.zeige(neu Stapel([meldung, stern, melder]));",
                "theke.bediene();",
                "Bote.sage((gezeigt + \" Meldungen gezeigt, \" + schlange.länge() + \" übrig\"));"
              )
            },
            { art: "ausgabe", text: "3 Meldungen gezeigt, 0 übrig" },
            { art: "text", md: "Zwei Schläge zeigen die beiden vorbereiteten Meldungen, dann klickt der Gast auf **Stern verdienen**, der dritte Schlag zeigt „+1 Stern“, der vierte findet die Schlange leer. Willst du Gleiches zusammenfassen („+3 Sterne“) oder nur die letzten fünf behalten, ist das eine Zeile mehr in deinem Rückruf – genau darum ist es keine fertige Zutat." }
          ]
        },
        {
          art: "details",
          titel: "Formulare: Datum, Zahlen, Verweis, Zurück-Taste",
          inhalt: [
            { art: "text", md: "Eine `Eingabe` nimmt mit `art:` mehr als Text an. Die Art steht beim Erzeugen fest, `art()` liest sie." },
            {
              art: "tabelle",
              kopf: ["`art:`", "Was der Gast bekommt", "Was `wert()` liefert"],
              zeilen: [
                ["`\"text\"`", "Textfeld (Standard)", "den Text"],
                ["`\"datum\"`", "Datumsfeld mit Kalender; `min:` und `max:` begrenzen ihn", "immer `JJJJ-MM-TT` oder `\"\"`, wenn das Feld leer ist"],
                ["`\"zahl\"`", "Textfeld, am Handy mit Ziffern, Punkt und Komma", "den Text, genau wie getippt: `320.000`, `1.234,56`"],
                ["`\"ganzzahl\"`", "Textfeld, am Handy mit Ziffern", "den Text, genau wie getippt"]
              ]
            },
            { art: "text", md: "**Datum:** Was kein Kalendertag ist, ergibt schon beim Erzeugen oder Setzen `LaufzeitAnanas: '30.02.2026' ist kein Datum (JJJJ-MM-TT).` Solange der Gast ein Datum erst halb getippt hat, hört dein Programm nichts. `min` und `max` gelten nur für den Kalender: Getippt werden kann auch ein anderer Tag, also prüfe ihn selbst. **Zahlen:** `alsZahl()` liest den Punkt als Komma (`320.000` ist 320) und kennt keine Tausenderpunkte; entscheide im Programm, was gemeint ist." },
            { art: "text", md: "Ein **`Verweis`** öffnet eine `https`-Adresse im Browser; dein Programm läuft weiter und erfährt nichts davon. Andere Adressen ergeben `LaufzeitAnanas: Ein Verweis braucht eine https-Adresse, nicht 'http://a.de'.` **`zutat.zeigeDich()`** rollt eine Zutat ins Bild und setzt bei einem Feld die Schreibmarke hinein, zum Beispiel beim ersten Fehler." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              uiEreignisse: [{ typ: "klick", id: "senden" }, { typ: "aenderung", id: "tag", wert: "2026-12-24" }, { typ: "aenderung", id: "preis", wert: "1.234,56" }, { typ: "klick", id: "senden" }],
              uiErwartet: [
                {"v":1,"op":"fenster","titel":"Lieferung","breite":480,"hoehe":360},
                {"v":1,"op":"baum","wurzel":{"id":"z1","art":"stapel","kinder":[{"id":"tag","art":"eingabe","wert":"","eingabeart":"datum","min":"2026-01-01"},{"id":"preis","art":"eingabe","wert":"","platzhalter":"Preis, z. B. 1.234,56","eingabeart":"zahl"},{"id":"fehler","art":"schild","text":"","stil":{"schrift":"fett"}},{"id":"senden","art":"knopf","text":"Senden"},{"id":"mehr","art":"verweis","text":"Mehr über pizza","url":"https://github.com/EinDev/pizza"}]}},
                {"v":1,"op":"aendere","aenderungen":[{"id":"fehler","text":"Bitte ein Datum wählen."}],"zeige":"tag"},
                {"v":1,"op":"schliesse"}
              ],
              code: z(
                "Theke theke = neu Theke(\"Lieferung\");",
                "Eingabe tag = neu Eingabe(art: \"datum\", min: \"2026-01-01\", id: \"tag\");",
                "Eingabe preis = neu Eingabe(art: \"zahl\", platzhalter: \"Preis, z. B. 1.234,56\", id: \"preis\");",
                "Schild fehler = neu Schild(\"\", id: \"fehler\").stil(\"schrift\", \"fett\");",
                "Verweis mehr = neu Verweis(\"Mehr über pizza\", \"https://github.com/EinDev/pizza\", id: \"mehr\");",
                "Knopf senden = neu Knopf(\"Senden\", id: \"senden\");",
                "senden.beiKlick(() -> {",
                "    falls (tag.wert().istLeer()) {",
                "        fehler.setzeText(\"Bitte ein Datum wählen.\");",
                "        tag.zeigeDich();",
                "    } sonst {",
                "        // hier gilt: Punkt = Tausender, Komma = Dezimalstelle",
                "        funghi p = preis.wert().ersetze(\".\", \"\").ersetze(\",\", \".\").alsZahl();",
                "        Bote.sage((\"Lieferung am \" + tag.wert() + \", Preis \" + p));",
                "        theke.schliesse();",
                "    }",
                "});",
                "theke.zeige(neu Stapel([tag, preis, fehler, senden, mehr]));",
                "theke.bediene();"
              )
            },
            { art: "ausgabe", text: "Lieferung am 2026-12-24, Preis 1234.56" },
            { art: "text", md: "**Zurück-Taste (Android):** `theke.beiZurueck(() -> { … })` ruft deine Funktion, wenn der Gast zurück will. `serviere (ja);` heißt: erledigt, die App bleibt offen. `serviere (nein);` schließt die Theke. Ohne `beiZurueck` schließt die Taste immer, `beiZurueck(karton)` entfernt den Rückruf. Im Browser und auf dem Desktop gibt es diese Taste nicht; dort wird die Funktion nie gerufen, bau also auch einen Knopf ein." }
          ]
        },
        {
          art: "details",
          titel: "Spielbretter und Dialoge: Raster, Dialog, Vollbild",
          inhalt: [
            { art: "text", md: "Ein **`Raster`** ist ein Brett aus quadratischen Zellen, bis 64 × 64. Zeilen und Spalten zählen ab 1. `raster.zelle(z, s, …)` setzt, was du nennst, der Rest bleibt; `karton` setzt zurück. Gezeichnet werden nur geänderte Zellen, darum bleibt auch ein großes Brett flüssig." },
            {
              art: "tabelle",
              kopf: ["Eigenschaft", "Was man sieht"],
              zeilen: [
                ["`zeichen`", "Text oder Emoji in der Mitte"],
                ["`farbe`, `schriftfarbe`", "Hintergrund und Schrift: Farbname wie bei `stil` oder `\"#rrggbb\"`"],
                ["`toenung`", "halb durchsichtige Farbe über dem Hintergrund"],
                ["`rahmen`, `rahmenart`", "ein Ring in dieser Farbe: `\"einfach\"`, `\"doppelt\"`, `\"gestrichelt\"`"],
                ["`ecke`, `eckfarbe`", "kleiner Text oben in der Ecke, auf Wunsch farbig hinterlegt"],
                ["`gruppe`", "ganze Zahl ≥ 0: zwischen verschiedenen Gruppen liegt eine dicke Linie"],
                ["`hinweis`", "was ein Vorleseprogramm statt des Zeichens sagt"],
                ["`zeichenart`", "`\"leise\"`: das Zeichen steht kleiner und blasser da, etwa für Notizen; sonst `\"normal\"`"]
              ]
            },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              uiEreignisse: [{"typ": "klick", "id": "blech", "z": 2, "s": 2}, {"typ": "ziehen", "id": "blech", "z": 1, "s": 1, "erste": true}, {"typ": "ziehen", "id": "blech", "z": 1, "s": 2, "erste": false}, {"typ": "ziehende", "id": "blech"}, {"typ": "klick", "id": "blech", "z": 2, "s": 2}],
              uiErwartet: [
                {"v": 1, "op": "fenster", "titel": "Bodenplan", "breite": 360, "hoehe": 480},
                {"v": 1, "op": "baum", "wurzel": {"id": "z2", "art": "stapel", "kinder": [{"id": "stand", "art": "schild", "text": "0 von 9 Stücken"}, {"id": "blech", "art": "raster", "zeilen": 3, "spalten": 3, "zellen": [], "name": "Backblech", "hoert": ["klick", "ziehen"]}, {"id": "fertig", "art": "dialog", "titel": "Alles belegt!", "dialogart": "klein", "kinder": [{"id": "z1", "art": "schild", "text": "Ab in den Ofen."}]}]}},
                {"v": 1, "op": "aendere", "aenderungen": [{"id": "blech", "zellen": [[4, {"z": "🍄", "f": "#ffe0b3"}]]}, {"id": "stand", "text": "1 von 9 Stücken"}], "animationen": [{"id": "blech", "art": "aufpoppen", "zelle": 4}]},
                {"v": 1, "op": "aendere", "aenderungen": [{"id": "blech", "zellen": [[0, {"t": "tomate"}]]}]},
                {"v": 1, "op": "aendere", "aenderungen": [{"id": "blech", "zellen": [[1, {"t": "tomate"}]]}]},
                {"v": 1, "op": "aendere", "aenderungen": [{"id": "blech", "zellen": [[4, {}]]}, {"id": "stand", "text": "0 von 9 Stücken"}]}
              ],
              code: z(
                "Theke theke = neu Theke(\"Bodenplan\", breite: 360, hoehe: 480);",
                "Raster boden = neu Raster(3, 3, name: \"Backblech\", id: \"blech\");",
                "Dialog fertig = neu Dialog(\"Alles belegt!\", neu Schild(\"Ab in den Ofen.\"), art: \"klein\", id: \"fertig\");",
                "Schild stand = neu Schild(id: \"stand\");",
                "Zettel belegt = neu Zettel(0);",
                "stand.binde(\"text\", () -> belegt.wert() + \" von 9 Stücken\");",
                "",
                "boden.beiKlick((z, s) -> {",
                "    diavolo leer_ = boden.liesZelle(z, s, \"zeichen\") == \"\";",
                "    boden.zelle(z, s, zeichen: leer_ ? \"🍄\" : \"\", farbe: leer_ ? \"#ffe0b3\" : karton);",
                "    belegt.setze(belegt.wert() + (leer_ ? 1 : -1));",
                "    falls (leer_) { boden.animiereZelle(z, s, \"aufpoppen\"); }",
                "    falls (belegt.wert() == 9) { fertig.oeffne(); }",
                "});",
                "boden.beiZiehen((z, s, erste) -> boden.zelle(z, s, toenung: \"tomate\"));",
                "boden.beiZiehEnde(() -> Bote.sage(\"Soße verstrichen.\"));",
                "",
                "theke.zeige(neu Stapel([stand, boden, fertig]));",
                "theke.bediene();"
              )
            },
            { art: "ausgabe", text: "Soße verstrichen." },
            { art: "text", md: "**Rückrufe am Raster:** `beiKlick((z, s) -> …)`, `beiZiehen((z, s, erste) -> …)` je Zelle eines Zugs, `beiZiehEnde(() -> …)`, `beiUeber((z, s) -> …)` beim Überfahren, `beiFokus((z, s) -> …)` und `beiTaste((taste, z, s) -> …)`. Die Pfeiltasten bewegen den Fokus von selbst; ohne `beiTaste` klicken Enter und Leertaste. Lesen: `liesZelle(z, s, \"zeichen\")`, `zeilen()`, `spalten()`, `fokus()`. Dazu `leereZellen()`, `setzeGroesse(z, s)`, `setzeFokus(z, s)`, `aktiv(nein)` und `animiereZelle(z, s, \"puls\", verzoegerung: 80ms)`. Eine Zelle, die es nicht gibt, ergibt `KeinStückAnanas: Zelle (9, 1) gibt es nicht – das Raster hat 8 Zeilen und 1 Spalte.`" },
            { art: "text", md: "Ein **`Dialog`** liegt über der Theke, egal wo er im Baum steht: `\"mitte\"` und `\"unten\"` sperren alles dahinter, `\"klein\"` klappt am Knopf auf. `oeffne()`, `schliesse()`, `offen()`. Der Gast schließt ihn mit X, Esc oder einem Klick daneben, dann läuft `beiSchliessen(() -> …)`. **`neu Ueberzug(unten, oben)`** legt eine Zutat mittig über eine andere, zum Beispiel „Gewonnen!“ über das Brett." },
            { art: "text", md: "**Fenster:** `theke.fensterBreite()` und `theke.fensterHoehe()` nennen den Platz in Pixeln und lassen sich binden, `theke.beiGroesse((b, h) -> …)` meldet jede Änderung. `theke.vollbild(ja)` bittet um Vollbild; der Browser erlaubt es nur gleich nach einem Klick oder Tastendruck. Zeig den Knopf nur, wenn `theke.kannVollbild()` gilt. `neu Reihe([…], umbruch: ja)` stellt ihre Zutaten in schmalen Fenstern untereinander." }
          ]
        },
        {
          art: "details",
          titel: "Tasten, Umschalter, Klappen",
          inhalt: [
            { art: "text", md: "Drei Zutaten für Spiele, die mehr sind als ein Knopf: Die **`Auswahl`** ist ein Umschalter, bei dem genau eine Option gewählt ist (`1× · 10× · 100×` statt drei Knöpfe); ein **klappbarer `Abschnitt`** räumt Erledigtes aus dem Blick; die **`Tastatur`** hört auf Tastendrücke im Fenster. Sie ist – wie der `Takt` – unsichtbar und muss trotzdem im gezeigten Baum liegen, also mit in den Stapel." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              uiEreignisse: [
                { typ: "taste", id: "tasten", taste: "Leertaste" },
                { typ: "aenderung", id: "menge", wert: 2 },
                { typ: "taste", id: "tasten", taste: "Leertaste" },
                { typ: "taste", id: "tasten", taste: "a" },
                { typ: "aenderung", id: "hilfe", wert: true },
                { typ: "taste", id: "tasten", taste: "Enter" }
              ],
              code: z(
                "Theke theke = neu Theke(\"Pizzabäcker\");",
                "Blech<salami> schritte = [1, 10, 100];",
                "salami pizzen = 0;",
                "salami schritt = 1;",
                "Schild anzeige = neu Schild(\"0 Pizzen\", id: \"anzeige\").stil(\"schrift\", \"riesig\").stil(\"zeilen\", 1);",
                "Auswahl menge = neu Auswahl([\"1×\", \"10×\", \"100×\"], id: \"menge\");",
                "menge.beiAenderung(n -> { schritt = schritte.stück(n); });",
                "Abschnitt hilfe = neu Abschnitt(\"Hilfe\", [neu Schild(\"Leertaste backt, Enter macht Feierabend.\")], id: \"hilfe\").klappbar(ja);",
                "hilfe.beiAenderung(zu -> { Bote.sage((\"Hilfe zugeklappt: \" + zu)); });",
                "Tastatur tasten = neu Tastatur(id: \"tasten\");",
                "tasten.beiTaste(taste -> {",
                "    falls (taste == \"Leertaste\") { pizzen += schritt; anzeige.setzeText((pizzen + \" Pizzen\")); }",
                "    sonst falls (taste == \"Enter\") { theke.schliesse(); }",
                "});",
                "theke.zeige(neu Stapel([anzeige, menge, hilfe, tasten]));",
                "theke.bediene();",
                "Bote.sage((pizzen + \" Pizzen, Schritt \" + schritt + \", Option \" + menge.gewaehlt() + \", Hilfe zu: \" + hilfe.zu()));"
              )
            },
            { art: "ausgabe", text: z("Hilfe zugeklappt: ja", "11 Pizzen, Schritt 10, Option 2, Hilfe zu: ja") },
            { art: "text", md: "Der Gast drückt die Leertaste (1 Pizza), schaltet auf **10×**, drückt wieder Leertaste (11 Pizzen), tippt ein `a` (interessiert den Rückruf nicht), klappt die Hilfe zu und beendet mit **Enter**. In den Testereignissen sieht das so aus: `{\"typ\":\"taste\",\"id\":\"tasten\",\"taste\":\"Leertaste\"}`, `{\"typ\":\"aenderung\",\"id\":\"menge\",\"wert\":2}` und `{\"typ\":\"aenderung\",\"id\":\"hilfe\",\"wert\":true}` – beim Abschnitt ist `wert` der neue `zu`-Zustand." },
            { art: "text", md: "**Auswahl:** `neu Auswahl(optionen, gewaehlt: 1)` – die Optionen sind ein Blech, jeder Eintrag wird als Text gezeigt. `waehle(n)` und `gewaehlt()` zählen ab 1 wie beim Reiter; eine Nummer außerhalb ergibt `KeinStückAnanas: Option 7 gibt es nicht – die Auswahl hat 4 Optionen.` `setzeOptionen(b)` tauscht die Liste aus, die gewählte Nummer bleibt. Mit `aktiv(nein)` ist der Umschalter ausgegraut und Ereignisse werden ignoriert. Wie beim Haken ist der Zustand schon umgeschaltet, wenn dein Rückruf läuft – `menge.gewaehlt()` liefert darin bereits die neue Nummer." },
            { art: "text", md: "**Klappbarer Abschnitt:** `klappbar(ja)` macht den Kopf zum Knopf (Pfeil ▸/▾); `zu(ja)` klappt den Inhalt zu, auch ohne `klappbar` – dann steuert nur dein Programm. Klappt der Gast, kommt `beiAenderung(fn)` mit `ja` (zu) oder `nein` (offen); setzt dein Programm `zu(…)`, kommt nichts. Die Kinder eines zugeklappten Abschnitts liegen weiter auf der Theke (kein `W0102`), nur zeigt das Fenster eine Animation dort nicht. Mit `uebergang(ja)` am Abschnitt gleitet der Inhalt weich auf und zu." },
            { art: "text", md: "**Reiter:** `setzeTitel(n, text)` ändert die Beschriftung einer Seite (`reiter.setzeTitel(2, \"Karte •\")` für „hier gibt es Neues“), `titel(n)` liest sie. Eine Seite verschwindet samt Reiter mit `seite.sichtbar(nein)` – kein eigenes Kommando, dasselbe `sichtbar` wie überall. `gewaehlt()` bleibt dabei Programmzustand: Versteckst du die gewählte Seite, zeigt der Gast-Bildschirm ersatzweise die nächste sichtbare Seite dahinter (sonst die letzte davor), ohne dass ein Ereignis kommt – erst der nächste Klick auf einen Reiter meldet wieder eine echte Seitennummer. **Marke:** `seite.marke(\"⭐ 3\")` hängt ein kleines Abzeichen über den Reiter dieser Seite – es schwebt über der Ecke und schiebt keinen Reiter zur Seite, egal wie lang es ist oder wann es kommt (der Platz darüber ist immer frei). `marke(\"\")` oder `marke(karton)` nimmt es weg, `marke()` liest es. Am schönsten mit einer Bindung: `seite.binde(\"marke\", () -> (sterne.wert() > 0 ? \"⭐ \" + sterne.wert() : \"\"))`." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Stapel lager = neu Stapel([neu Schild(\"Noch zu.\")]);",
                "Reiter reiter = neu Reiter([\"Ofen\", \"Karte\", \"Lager\"], [neu Schild(\"Heiß!\"), neu Schild(\"Margherita 8 €\"), lager]);",
                "lager.sichtbar(nein);            // der Reiter „Lager“ verschwindet aus der Leiste",
                "reiter.waehle(3);                // erlaubt – der Gast sieht ersatzweise „Karte“",
                "reiter.setzeTitel(3, \"Lager • neu\");",
                "lager.marke(\"3\");                // Abzeichen über dem Reiter „Lager“",
                "Bote.sage((reiter.titel(3) + \" / gewählt: \" + reiter.gewaehlt() + \" / Marke: \" + lager.marke()));"
              )
            },
            { art: "ausgabe", text: "Lager • neu / gewählt: 3 / Marke: 3" },
            { art: "text", md: "**Tastatur:** `neu Tastatur(taste -> { … })` oder `beiTaste(fn)` – der Rückruf bekommt den Namen der Taste als Text. Ein Druck ist ein Ereignis: Hält der Gast die Taste gedrückt, kommt **keine** Wiederholung. Mehrere aktive Tastaturen im Baum bekommen jede Taste. Tasten, die der Gast in eine fokussierte `Eingabe` tippt, gehören dem Feld und erreichen die Tastatur nicht; eine Taste hat genau einen Empfänger: Nach einem Mausklick liegt der Fokus wieder auf der Theke, die Leertaste geht also an die Tastatur und klickt den Knopf nicht noch einmal; wer einen Knopf mit Tab ansteuert, löst ihn mit Leertaste/Enter aus, und die Tastatur bekommt diese Taste dann nicht. Im Playground gehen Tasten an die Theke, sobald der Gast einmal ins Vorschaufenster geklickt hat; was du im Editor tippst, bleibt im Editor." },
            {
              art: "tabelle",
              kopf: ["Taste", "Name im Rückruf"],
              zeilen: [
                ["Leertaste", "`\"Leertaste\"`"],
                ["Pfeiltasten", "`\"Links\"`, `\"Rechts\"`, `\"Hoch\"`, `\"Runter\"`"],
                ["Rücktaste, Entf", "`\"Rücktaste\"`, `\"Entfernen\"`"],
                ["Pos1, Ende, Bild ↑/↓", "`\"Pos1\"`, `\"Ende\"`, `\"BildHoch\"`, `\"BildRunter\"`"],
                ["Enter, Escape, Tab", "`\"Enter\"`, `\"Escape\"`, `\"Tab\"`"],
                ["Funktionstasten", "`\"F1\"` … `\"F12\"`"],
                ["Zeichen", "so, wie sie getippt werden: `\"a\"`, `\"A\"`, `\"1\"`, `\"+\"`, `\"ä\"` – Umschalt + a kommt also als `\"A\"`"],
                ["Umschalt, Strg, Alt, AltGr, Windows-Taste, Feststelltaste …", "kommen **nicht** allein an (nur ihre Wirkung auf Zeichen)"]
              ]
            }
          ]
        },
        {
          art: "details",
          titel: "Animationen: hüpfen, funkeln, schweben",
          inhalt: [
            { art: "text", md: "Ein bisschen Bewegung macht ein Spiel lebendig: Der Knopf hüpft, die Kasse pulsiert, über dem Knopf steigt „+1“ auf. Animationen sind **rein visuell** – sie ändern nichts am Ablauf deines Programms: kein Ereignis, keine Wartezeit, kein Einfluss auf Variablen oder Uhr. Ein hüpfender Knopf bleibt klickbar, und dein Programm macht genau dasselbe wie ohne Animation." },
            { art: "bild", src: "img/doku/re-animationen.svg", alt: "Sechs Kacheln: puls (ein Schild wird kurz größer, 400 ms), huepfen (ein Knopf springt hoch, 350 ms), wackeln (ein Knopf wackelt seitlich, 400 ms), funkeln (ein Schild leuchtet golden mit Funken, 800 ms), einblenden (eine neue Zeile erscheint von unten, 300 ms), aufpoppen (ein Erfolg springt aus klein auf volle Größe, 450 ms). Rechts steigt ein grünes +12 über einem Knopf auf und verblasst (schwebe, 1 s). Unten: rein visuell, kein Ereignis, keine Wartezeit, der Knopf bleibt klickbar.", unterschrift: "Sechs Arten für `animiere` und der Schwebetext von `schwebe` – mit ihren Standarddauern." },
            {
              art: "tabelle",
              kopf: ["Methode", "an", "Was passiert"],
              zeilen: [
                ["`animiere(art, dauer)`", "jeder Zutat", "spielt die Animation einmal ab; `dauer` ist freiwillig. Gibt die Zutat zurück (verkettbar)."],
                ["`schwebe(text, bei, farbe, dauer)`", "der `Theke`", "lässt `text` über der Zutat `bei` aufsteigen und verblassen – ohne `bei` in der Fenstermitte. `farbe` wie beim Stil (`tomate`, `basilikum`, `mozzarella`, `kruste`, `normal`). Nur `text` ist nötig; gibt die Theke zurück."],
                ["`uebergang(ja)`", "jeder Zutat", "schaltet weiches Ein- und Ausblenden ein: `sichtbar(…)` blendet über, und in `Stapel`, `Reihe` und `Abschnitt` blenden **neu hinzugefügte** Zutaten ein. `uebergang()` liest den Wert (Standard `nein`)."]
              ]
            },
            {
              art: "tabelle",
              kopf: ["Animation", "Wirkung", "Standarddauer"],
              zeilen: [
                ["`puls`", "kurz etwas größer, dann zurück – z. B. die Kasse nach einem Verkauf", "400 ms"],
                ["`huepfen`", "springt ein Stück hoch und landet wieder", "350 ms"],
                ["`wackeln`", "wackelt seitlich – „das geht gerade nicht“", "400 ms"],
                ["`funkeln`", "leuchtet golden mit ein paar Funken – für Glückstreffer", "800 ms"],
                ["`einblenden`", "erscheint sanft von unten – für neue Zeilen", "300 ms"],
                ["`aufpoppen`", "springt aus klein auf volle Größe – für Erfolge", "450 ms"],
                ["`schwebe`", "Text steigt auf und verblasst", "1 s"],
                ["`uebergang`", "weiches Ein- und Ausblenden", "200 ms"]
              ]
            },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              uiEreignisse: [{ typ: "klick", id: "z2" }, { typ: "klick", id: "z2" }, { typ: "klick", id: "z2" }],
              code: z(
                "Theke theke = neu Theke(\"Pizzeria\");",
                "salami pizzen = 0;",
                "Schild kasse = neu Schild(\"0 Pizzen\").stil(\"schrift\", \"gross\");",
                "Knopf backen = neu Knopf(\"Backen!\", () -> {",
                "    pizzen++;",
                "    kasse.setzeText((pizzen + \" Pizzen\")).animiere(\"puls\");",
                "    backen.animiere(\"huepfen\");",
                "    theke.schwebe(\"+1\", bei: backen, farbe: \"basilikum\");",
                "    falls (pizzen == 3) { kasse.animiere(\"funkeln\", 1s); }",
                "});",
                "theke.zeige(neu Stapel([kasse, backen]));",
                "theke.bediene();",
                "Bote.sage((\"Gebacken: \" + pizzen));"
              )
            },
            { art: "ausgabe", text: "Gebacken: 3" },
            { art: "text", md: "Bei jedem Klick pulsiert die Kasse, der Knopf hüpft, und ein grünes „+1“ schwebt über ihm hoch. Beim dritten Klick funkelt die Kasse eine Sekunde lang. Die Ausgabe ist dieselbe wie ganz ohne Animationen." },
            { art: "text", md: "**Regeln im Überblick:**\n\n- Die Art ist genau einer der sechs Namen oben (Groß-/Kleinschreibung zählt). Sonst: `LaufzeitAnanas: Animation 'tanzen' gibt es nicht. Erlaubt: puls, huepfen, wackeln, funkeln, einblenden, aufpoppen.`\n- `dauer` ist eine Dauer von **50 ms bis 5 s**. Zu kurz oder zu lang: `LaufzeitAnanas: Eine Animation dauert 50ms bis 5s, nicht 10s.` Eine Zahl statt einer Dauer: `TypAnanas: animiere(dauer: …) braucht eine Dauer, nicht 300.` Ohne `dauer` gilt die Standarddauer der Art.\n- Alle Parameter gehen auch benannt: `knopf.animiere(\"wackeln\", dauer: 200ms)`, `theke.schwebe(\"+12\", bei: knopf, farbe: \"basilikum\")`.\n- `bei` muss eine Zutat sein (sonst `TypAnanas: schwebe(bei: …) braucht eine Zutat, nicht 5.`), `farbe` einer der Farbwerte vom Stil.\n- Eine neue Animation an derselben Zutat ersetzt die laufende; mehrere Schwebetexte dürfen gleichzeitig steigen. Die anderen Zutaten verrutschen dabei nie.\n- Ein `Fortschritt` gleitet immer weich zum neuen Wert – dafür brauchst du kein `uebergang`." },
            { art: "hinweis", ton: "info", md: "**W0102:** Ist die Theke gerade nicht offen (noch nichts gezeigt oder schon geschlossen) oder liegt die Zutat nicht auf der gezeigten Theke, fällt die Animation einfach aus – mit einer Warnung statt eines Fehlers: `W0102: Animation entfällt – die Theke ist nicht offen.` bzw. `W0102: Animation entfällt – 'z3' liegt nicht auf der Theke.` Dein Programm läuft weiter; ein Spiel kann so nach dem Schließen des Fensters noch in Ruhe speichern. Falsche Argumente (unbekannte Art, Dauer außerhalb von 50 ms bis 5 s) sind dagegen immer eine Ananas." },
            { art: "text", md: "**Weiche Übergänge:** Mit `uebergang(ja)` an einem Stapel blendet jede neu hinzugefügte Zeile sanft ein; an einer Zutat blendet `sichtbar(ja)`/`sichtbar(nein)` über, statt hart umzuschalten." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              uiEreignisse: [{ typ: "klick", id: "z3" }, { typ: "klick", id: "z3" }, { typ: "klick", id: "z3" }, { typ: "klick", id: "z3" }, { typ: "klick", id: "z3" }],
              code: z(
                "Theke theke = neu Theke(\"Bestellungen\");",
                "Stapel liste = neu Stapel([]).uebergang(ja);",
                "Schild lob = neu Schild(\"Fünf Bestellungen!\").sichtbar(nein);",
                "salami n = 0;",
                "Knopf neue = neu Knopf(\"Neue Bestellung\", () -> {",
                "    n++;",
                "    liste.hinzu(neu Schild((\"Bestellung \" + n)));",
                "    falls (n == 5) { lob.sichtbar(ja).animiere(\"aufpoppen\"); }",
                "});",
                "theke.zeige(neu Stapel([neue, liste, lob]));",
                "theke.bediene();",
                "Bote.sage((n + \" Bestellungen, Übergang: \" + liste.uebergang()));"
              )
            },
            { art: "ausgabe", text: "5 Bestellungen, Übergang: ja" },
            { art: "text", md: "Jede neue Bestellung gleitet in die Liste; bei der fünften erscheint das Lob und poppt auf." },
            { art: "text", md: "**Weniger Bewegung:** Hast du im Betriebssystem „Animationen reduzieren“ bzw. „Bewegung reduzieren“ eingeschaltet, bewegt sich nichts: `puls`, `huepfen`, `wackeln`, `einblenden`, `aufpoppen` und `uebergang` entfallen, `funkeln` leuchtet nur ruhig, ein Schwebetext steht für seine Dauer still da (die Information bleibt), und ein `Fortschritt` springt direkt zum neuen Wert. Das gilt im Playground und im heruntergeladenen Programm gleich." }
          ]
        },
        {
          art: "details",
          titel: "Die Ereignisschleife: bediene()",
          inhalt: [
            { art: "text", md: "`theke.bediene()` ist der Pizzaiolo hinter der Theke: Er **wartet**, bis der Gast etwas tut, ruft den passenden Rückruf auf (`beiKlick`, `beiAenderung`, `beiEnter`, `beiTakt`, `beiTaste`) und wartet weiter. Erst wenn das Fenster geschlossen wird oder dein Code `theke.schliesse()` ruft, geht es nach `bediene()` weiter.\n\n- Vorher muss etwas gezeigt werden: `bediene()` ohne `zeige(…)` → `LaufzeitAnanas: Die Theke ist leer.`\n- Ein zweites `bediene()` nach dem Schließen kehrt sofort zurück.\n- Pro Programm gibt es **eine** Theke: ein zweites `neu Theke(…)` → `LaufzeitAnanas: Es gibt nur eine Theke pro Programm.`\n- Ein Klick auf einen Knopf mit `aktiv(nein)` wird einfach ignoriert – kein Rückruf, kein Fehler. Dasselbe gilt für Ereignisse, für die kein Rückruf eingetragen ist.\n- Ändert ein Rückruf mehrere Zutaten, sieht der Gast alles auf einmal, sobald der Rückruf fertig ist.\n- Wirft ein Rückruf eine Ananas, fliegt sie aus `bediene()` heraus – fang sie mit `probier` um `bediene()`.\n- Warten auf den Gast kostet keine Schritte und keine Zeit auf der simulierten Uhr (wie bei der `Bestellannahme`).\n- Das **Schrittlimit** (5 000 000, `P0002`) gilt für das Programm bis zum `bediene()` und danach **für jeden Rückruf neu**. Ein Spiel darf also stundenlang laufen und Tausende Klicks oder Takte verarbeiten – nur ein einzelner Rückruf, der sich in einer Endlosschleife verfängt, wird gestoppt. `Uhr.jetzt()` zählt dabei einfach weiter." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              uiEreignisse: [{ typ: "klick", id: "z2" }, { typ: "klick", id: "z2" }, { typ: "klick", id: "z3" }],
              code: z(
                "Theke theke = neu Theke(\"Zähler\");",
                "salami klicks = 0;",
                "Schild anzeige = neu Schild(\"0 Pizzen\");",
                "Knopf mehr = neu Knopf(\"+1\", () -> {",
                "    klicks++;",
                "    anzeige.setzeText((klicks + \" Pizzen\"));",
                "});",
                "Knopf fertig = neu Knopf(\"Fertig\", () -> { theke.schliesse(); });",
                "theke.zeige(neu Stapel([anzeige, neu Reihe([mehr, fertig])]));",
                "theke.bediene();",
                "Bote.sage((\"Bestellt: \" + klicks));"
              )
            },
            { art: "text", md: "Klickt der Gast zweimal auf **+1** und dann auf **Fertig**, steht danach in der Konsole:" },
            { art: "ausgabe", text: "Bestellt: 2" }
          ]
        },
        {
          art: "details",
          titel: "IDs und Stil",
          inhalt: [
            { art: "text", md: "**IDs:** Jede Zutat bekommt automatisch eine ID – `z1`, `z2`, … in der Reihenfolge, in der du sie mit `neu` erzeugst. Bei jedem Lauf dieselben, darum sind Theke-Programme testbar. Eigene IDs gehen auch: `neu Knopf(\"OK\", id: \"ok\")`." },
            { art: "text", md: "**Stil:** `zutat.stil(schlüssel, wert)` kennt nur eine kleine, feste Liste – freies CSS gibt es absichtlich nicht (sicher und überall gleich):" },
            {
              art: "tabelle",
              kopf: ["Schlüssel", "Werte"],
              zeilen: [
                ["`breite`, `hoehe`", "Größe in Pixeln (Ganzzahl ≥ 0)"],
                ["`abstand`", "Luft um die Zutat in Pixeln (Ganzzahl ≥ 0)"],
                ["`ausrichtung`", "`\"links\"`, `\"mitte\"`, `\"rechts\"`"],
                ["`senkrecht`", "`\"oben\"`, `\"mitte\"`, `\"unten\"`, `\"strecken\"` – die Lage quer zu einer `Reihe`: an der Reihe für **alle** Kinder (ohne Stil stehen sie mittig), an einer Zutat direkt in einer Reihe nur für sie selbst. `\"oben\"` macht zwei verschieden hohe Spalten oben bündig, `\"strecken\"` gleich hoch. Andere Zutaten ignorieren den Schlüssel."],
                ["`schrift`", "`\"klein\"`, `\"normal\"`, `\"gross\"`, `\"riesig\"`, `\"mono\"`, `\"fett\"`"],
                ["`farbe`", "`\"tomate\"`, `\"basilikum\"`, `\"mozzarella\"`, `\"kruste\"`, `\"normal\"` oder eine eigene Farbe als `\"#rrggbb\"`"],
                ["`hintergrund`", "dieselben Farben wie `farbe`: ein getönter Kasten hinter der Zutat, die Schrift bleibt in hell und dunkel lesbar"],
                ["`zeilen`", "ganze Zahl ≥ 1: die Zutat ist **genau** so viele Textzeilen hoch – auch bei kürzerem Text; längerer Text wird mit „…“ abgeschnitten. Wirkt auf den Text von `Schild`, `Knopf` und `Haken`, auf den Titel eines `Abschnitt`s und auf **jede Zelle** einer `Tabelle` (dann teilen sich die Spalten die Breite gleichmäßig – kein Text schiebt eine Spalte); andere Zutaten ignorieren den Schlüssel. Achtung: `stil(\"zeilen\", 1)` sind Textzeilen **je Zelle**, `tabelle.zeilen()` die Datenzeilen."],
                ["`mindestbreite`", "Pixel (Zahl ≥ 0): die Zutat wird nie schmaler als das, darf aber wachsen – damit Knöpfe stehen bleiben, wenn ihr Text sich ändert"],
                ["`spalten`", "nur `Tabelle`: Blech aus Zahlen > 0 – die **Gewichte** der Spalten. `[1, 6, 3]` teilt die Breite 10 % · 60 % · 30 %; fehlende Gewichte zählen 1, überzählige entfallen. Die Spalten stehen dann fest: langer Text bricht in der Zelle um (mit `zeilen` wird er abgeschnitten) und schiebt keine Spalte. Achtung, Namensgleichheit: `stil(\"spalten\", …)` sind Breiten, `tabelle.spalten()` die Überschriften."],
                ["`hoechsthoehe`", "Pixel (Zahl ≥ 0): längerer Inhalt rollt in der Zutat"],
                ["`rollen`", "`\"ende\"`: ein rollender Kasten bleibt unten stehen, wenn etwas dazukommt – etwa ein Chat –, außer der Gast hat hochgerollt"],
                ["`anteil`", "Zahl > 0: Anteil an der Breite einer `Reihe`; mit 2 und 1 bekommt die erste Zutat doppelt so viel Platz"],
                ["`rundung`", "Pixel (Zahl ≥ 0): so rund sind die Ecken von Kästen, Knöpfen und Spielbrettern. Ein `Schild` mit `hintergrund` und `rundung` 99 wird zur Plakette"],
                ["`stimmung`", "`\"hell\"`, `\"dunkel\"` oder `\"nacht\"` (Violett mit Pink): Farben für das ganze Fenster, egal wie das Gerät eingestellt ist. Wirkt nur an der Zutat, die `theke.zeige` bekommt"]
              ]
            },
            { art: "text", md: "`zeilen` und `mindestbreite` sorgen für ein **ruhiges Layout**: Ein `Schild` mit `stil(\"zeilen\", 2)` wackelt nicht, wenn die Meldung mal eine Zeile länger ist, und ein Kaufknopf mit `stil(\"mindestbreite\", 120)` springt nicht, wenn aus `9 €` plötzlich `1.250 €` wird. `stil(schlüssel, karton)` entfernt einen Stil wieder. Für feste Raster: Der Inhalt des Fensters ist **immer `breite − 40` Pixel** breit – mit und ohne Rollbalken (bei `breite: 860` also 820: zwei Spalten à 404 mit `abstand` 12 passen genau nebeneinander)." },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              code: z(
                "Schild titel = neu Schild(\"Pizzeria Luigi\", id: \"titel\")",
                "    .stil(\"schrift\", \"gross\")",
                "    .stil(\"farbe\", \"tomate\")",
                "    .stil(\"ausrichtung\", \"mitte\");",
                "Bote.sage((titel.id() + \": \" + titel.text()));"
              )
            },
            { art: "ausgabe", text: "titel: Pizzeria Luigi" },
            {
              art: "code",
              ausfuehrbar: true,
              tier: 1,
              uiEreignisse: [],
              uiErwartet: [
                {"v":1,"op":"fenster","titel":"Erfolge","breite":480,"hoehe":360},
                {"v":1,"op":"baum","wurzel":{"id":"erfolge","art":"tabelle","spalten":["","Erfolg","Ziel"],"zeilen":[["🍕","Erste Pizza","1 Pizza"],["🔥","Heißer Ofen","250 °C"]],"stil":{"spalten":[1,6,3]}}},
                {"v":1,"op":"schliesse"}
              ],
              code: z(
                "Theke theke = neu Theke(\"Erfolge\");",
                "Tabelle erfolge = neu Tabelle([\"\", \"Erfolg\", \"Ziel\"], [[\"🍕\", \"Erste Pizza\", \"1 Pizza\"], [\"🔥\", \"Heißer Ofen\", \"250 °C\"]], id: \"erfolge\");",
                "erfolge.stil(\"spalten\", [1, 6, 3]);      // Symbol schmal, Name breit, Ziel mittel",
                "theke.zeige(erfolge);",
                "Bote.sage((erfolge.zeilen().länge() + \" Erfolge\"));"
              )
            },
            { art: "ausgabe", text: "2 Erfolge" },
            { art: "text", md: "Unbekannte Schlüssel ergeben `LaufzeitAnanas: Stil 'x' gibt es nicht. Erlaubt: breite, hoehe, abstand, ausrichtung, schrift, farbe, zeilen, mindestbreite, senkrecht, spalten, hintergrund, hoechsthoehe, rollen, anteil, rundung, stimmung.`; unpassende Werte eine `LaufzeitAnanas` mit der Liste der erlaubten Werte (`Wert 'lila' ist für Stil 'farbe' nicht erlaubt. Erlaubt: …`) bzw. eine `TypAnanas` (`Stil 'zeilen' braucht eine ganze Zahl ≥ 1, nicht 0.`)." }
          ]
        },
        {
          art: "details",
          titel: "Wo erscheint das Fenster? (Playground, EXE, Linux, Android, ohne Bildschirm, W0100)",
          inhalt: [
            {
              art: "tabelle",
              kopf: ["Wo", "Was der Gast sieht"],
              zeilen: [
                ["Playground", "ein schwebendes **Vorschaufenster** über dem Editor, bei jedem Lauf in der Größe `breite` × `hoehe` deines Programms (höchstens so groß wie das Browserfenster; ziehst du es während des Laufs größer, bleibt das bis zum Laufende); Schließen-Knopf = Fenster zu. Abbrechen (`Esc`) geht immer."],
                ["Windows (`.exe`)", "ein echtes Fenster, gezeichnet von der eingebauten WebView2 von Windows 10/11. Fehlt sie, bricht das Programm mit einer klaren Fehlermeldung ab (mit Link zum kostenlosen Download)."],
                ["Linux", "ein echtes Fenster; braucht die Bibliothek **WebKitGTK 4.1** auf dem Rechner (meist über den Paketmanager installierbar). Fehlt sie, gibt es eine klare Fehlermeldung."],
                ["Android-App", "der ganze Bildschirm, gezeichnet von der eingebauten WebView von Android. Die Zurück-Geste wirkt wie der Schließen-Knopf."],
                ["Linux ohne Bildschirm (z. B. per SSH)", "kein Fenster möglich – das Programm bricht sofort mit einer verständlichen Meldung ab und bittet, es in einer grafischen Sitzung zu starten."]
              ]
            },
            { art: "text", md: "Das Fenster erscheint erst beim ersten `zeige(…)`. Programme ohne Theke bleiben reine Konsolenprogramme. Unter Windows startet eine `.exe` mit Theke **ohne Terminal** – siehe *Motoren & Programm herunterladen*. Was eine Plattform braucht, zeigt auch der Dialog **„Als Programm herunterladen“**." },
            { art: "text", md: "**Hell oder dunkel:** Im Playground folgt das Programmfenster dem Thema der Seite – standardmäßig dem deines Betriebssystems; schaltest du die Seite um, wechselt das Fenster mit. Im heruntergeladenen Programm folgt es dem Thema des Betriebssystems. Inhalt, Farben und Standardgröße (480 × 360) sind überall gleich." },
            { art: "text", md: "**Kein Fenster möglich?** Kann ein heruntergeladenes Programm (oder `pizza-host`) mit Theke sein Fenster nicht öffnen – kein Bildschirm, WebView2 oder WebKitGTK fehlt –, läuft es **nicht** blind weiter: Es schreibt eine verständliche Meldung und endet mit **Exit-Code 2**, noch bevor dein Code startet. Programme ohne Theke betrifft das nicht; sie laufen auch ohne Bildschirm." },
            { art: "hinweis", ton: "info", md: "**W0100:** Wo es grundsätzlich nie ein Fenster gibt – in Tests, in dieser Doku, in der Kommandozeile `node bin/pizza.js` oder wenn das Fenster absichtlich abgeschaltet ist (JSON-Modus, `--ui-ereignisse`, `PIZZA_THEKE=0`) –, meldet pizza nur `W0100: Keine Theke verfügbar – Fenster wird nicht angezeigt.`. `bediene()` kehrt dann sofort zurück, und das Programm läuft ganz normal weiter – das ist eine Warnung, kein Fehler." }
          ]
        }
      ]
    },

    // ------------------------------------------------------------------
    // Referenz & Toolchain
    // ------------------------------------------------------------------
    {
      id: "ref-keywords",
      gruppe: REF,
      ordnung: 600,
      titel: "Keyword-Spickzettel",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "Alle 38 reservierten Wörter von pizza v3.1 auf einen Blick – mit dem passenden Java-Wort daneben." },
        { art: "hinweis", ton: "info", md: "**Groß-/Kleinschreibung zählt:** `speisekarte` ist ein Keyword, `Speisekarte` ein Typ. Und `pizza` ist seit v3.0 **kein** Keyword mehr – `pizza`, `Pizza` und `PiZZa` sind ganz normale Namen." },
        {
          art: "tabelle",
          kopf: ["pizza", "Java", "Bemerkung"],
          zeilen: [
            ["`paket`", "package", "optional, wird ignoriert"],
            ["`import`", "import", "optional, Standardbibliothek ist immer da"],
            ["`klasse`", "class", ""],
            ["`rezeptur`", "interface", "Fehlende Methode → `R0001`"],
            ["`rohling`", "abstract", "nicht essbar → `RohlingAnanas`"],
            ["`calzone`", "– (versiegelte Kapselung)", "`Spiegel` kommt nicht rein, `aufklappen()` → `W0013`"],
            ["`quattrostagioni`", "enum", "genau 4 Werte, sonst `Q0004`"],
            ["`erbt`", "extends", ""],
            ["`erfüllt`", "implements", ""],
            ["`speisekarte`", "public", "als Typ `Speisekarte<K, V>` = Map"],
            ["`familienrezept`", "protected", ""],
            ["`geheimrezept`", "private", "sonst `ZugriffsAnanas`"],
            ["`tiefkühl`", "static", ""],
            ["`gebacken`", "final", "Klasse erweitern → `P0011`"],
            ["`leer`", "void", ""],
            ["`neu`", "new", ""],
            ["`dies`", "this", ""],
            ["`unten`", "super", "die Eltern-Klasse – die Basis liegt unten"],
            ["`serviere`", "return", "**Klammerpflicht**: `serviere (x);`, sonst `K0001`"],
            ["`falls`", "if", "Klammern Pflicht"],
            ["`sonst`", "else", "`sonst falls` = else if"],
            ["`für`", "for", "klassisch und `für (T x : blech)`"],
            ["`solange`", "while", ""],
            ["`wähle`", "switch", "kein Durchfallen"],
            ["`fall`", "case", "`fall 1, 2 -> …`"],
            ["`standard`", "default", ""],
            ["`probier`", "try", ""],
            ["`verbrannt`", "catch", "auch im `ofen`-Ausdruck"],
            ["`rand`", "finally", "der Rand bleibt immer übrig"],
            ["`wirf`", "throw", ""],
            ["`wirft`", "throws", "wird nicht geprüft (Tier 3)"],
            ["`abbrechen`", "break", ""],
            ["`weiter`", "continue", ""],
            ["`ja`", "true", ""],
            ["`nein`", "false", ""],
            ["`karton`", "null", "der leere Karton"],
            ["`ofen`", "–", "Ausdruck mit Zeitbudget"],
            ["`roh`", "–", "Zweig bei überschrittenem `ofen`-Budget"]
          ]
        },
        { art: "text", md: "**Eingebaute Typen** – das sind Namen, keine Keywords:" },
        {
          art: "tabelle",
          kopf: ["pizza", "Java", "Bedeutung"],
          zeilen: [
            ["`salami`", "int / long", "Ganzzahl"],
            ["`funghi`", "double", "Kommazahl"],
            ["`margherita`", "String", "Text"],
            ["`diavolo`", "boolean", "Wahrheitswert"],
            ["`Dauer`", "Duration", "Zeitdauer"],
            ["`Blech<T>`", "List<T>", "Liste"],
            ["`Speisekarte<K, V>`", "Map<K, V>", "Map"],
            ["`hawaii`", "–", "kompiliert. Mehr sagen wir dazu nicht."]
          ]
        },
        { art: "text", md: "Dazu kommen die Typen der Pizza-Funktionen (`Teig<T>`, `Lieferung<T>`, `Zustellung<T>`, `Reste<T>`), die Theke-Zutaten und **deine eigenen Klassen** – jede Klasse ist auch ein Typ." },
        { art: "text", md: "**Eingebaute Funktionen und Objekte** – ebenfalls keine Keywords: `teig`, `bestelle`, `schieb`, `zwischenstand` sowie `Bote` (`sage`, `schreibe`, `fehler`, `leeren`), `Bestellannahme` (`lies`, `frage`, `liesZahl`, `frageZahl`, `hatMehr`), `Uhr`, `Mathe`, `Zufall` (auch `neu Zufall(saat)`), `Spiegel`, `Vorratskammer`, `Json` (`lies`, `schreibe`), `Zwischenablage` (`lege`), `Link` (`werte`, `wert`, `mit`, `setze`) – und für Fenster die Theke-Zutaten `Theke`, `Schild`, `Knopf`, `Eingabe`, `Haken`, `Stapel`, `Reihe`, `Abschnitt`, `Reiter`, `Fortschritt`, `Tabelle`, `Takt`, `Auswahl`, `Tastatur`. `auto` ist ein ganz gewöhnlicher Name." },
        { art: "text", md: "**Einstieg `hauptgang`:** Es zählt nur der Name. Gestartet wird der `hauptgang` der ersten Klasse im Quelltext, gibt es keinen, eine Top-Level-Funktion `hauptgang`. Er darf ohne Parameter auskommen; hat er einen, bekommt der das `Blech<margherita>` der Programm-Argumente. Mehr als ein Parameter ist ein Fehler, ein Rückgabewert wird ignoriert." }
      ]
    },
    {
      id: "ref-codes",
      gruppe: REF,
      ordnung: 610,
      titel: "Fehler- & Warnungscodes",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "Ein **PizzaFehler** stoppt das Programm sofort – er lässt sich nicht fangen. Eine **Warnung** ist nur ein Stirnrunzeln: Das Programm läuft weiter." },
        { art: "text", md: "**PizzaFehler** – fatal. Exit-Code 2, beim Schrittlimit 3. Anders als Ananas lassen sie sich **nicht** mit `probier` fangen." },
        {
          art: "tabelle",
          kopf: ["Code", "Bedeutung", "Exit"],
          zeilen: [
            ["`P0001`", "Syntaxfehler – der Parser erkennt im Rezept kein Rezept.", "2"],
            ["`P0002`", "„Die Pizza ist noch im Ofen.“ – Schrittlimit (Standard 5 000 000) erreicht, vermutlich eine Endlosschleife.", "3"],
            ["`P0010`", "Eine Klasse `erbt`/`erfüllt` etwas, das es nicht gibt; eine Klasse oder Rezeptur erbt im Kreis („ein Teigknoten“).", "2"],
            ["`P0011`", "Eine `gebacken`e (finale) Klasse soll mit `erbt` erweitert werden.", "2"],
            ["`P0012`", "`abbrechen` oder `weiter` steht außerhalb einer Schleife – zum Beispiel direkt in einer Methode.", "2"],
            ["`P0013`", "`Theke` und `Herd` in einem Programm – das gibt es noch nicht ([Der Herd](#herd)).", "2"],
            ["`P0014`", "Kreisbestellung: Dateien bestellen sich im Kreis ([Projekte](#projekte)).", "2"],
            ["`P0015`", "Datei gibt es im Projekt nicht, ungültiger Dateipfad, kein UTF-8-Text oder ungültige `pizza.json`.", "2"],
            ["`P0016`", "Ein Name ist doppelt: in zwei Dateien des Projekts – oder in einer Datei zwei Typen, zwei gleiche Felder, zwei gleiche `quattrostagioni`-Werte oder zwei Methoden mit gleich vielen Parametern.", "2"],
            ["`P0017`", "Eine Nebendatei enthält Anweisungen oder `hauptgang` – dort dürfen nur Rezepte stehen.", "2"],
            ["`P0018`", "Zugriff auf ein `geheimrezept` einer anderen Datei.", "2"],
            ["`P0019`", "Ein Name aus einer Datei, die du nicht bestellt hast.", "2"],
            ["`P0020`", "Zu groß für den Ofen: das Projekt (Dateien, Größe) oder seine Bilder und Modelle vorgebacken.", "2"],
            ["`P0021`", "Die Klänge sind vorgebacken zusammen größer als 64 MB.", "2"],
            ["`P0022`", "`unten(…)` steht im Konstruktor nur auf manchen Wegen, zweimal auf einem Weg oder in einer Schleife ([Vererbung](#vererbung)).", "2"],
            ["`K0001`", "„Klammerpflicht!“ – `serviere x;` statt `serviere (x);`.", "2"],
            ["`R0001`", "Eine Klasse `erfüllt` eine Rezeptur, aber eine Methode fehlt.", "2"],
            ["`Q0004`", "`quattrostagioni` hat nicht genau 4 Werte.", "2"],
            ["`A0001`", "`@PizzaÜberschreibt` an einer Methode, die es in Basisklasse/Rezeptur nicht gibt.", "2"]
          ]
        },
        { art: "text", md: "**Warnungen** – erscheinen einmal pro Code und Stelle und ändern den Exit-Code **nicht**." },
        {
          art: "tabelle",
          kopf: ["Code", "Auslöser", "Meldung (gekürzt)"],
          zeilen: [
            ["`W0003`", "Erster Aufruf einer `@PizzaVeraltet`-Methode (einmal pro Methode)", "Grund aus der Annotation"],
            ["`W0004`", "Eine Datei bestellt dieselbe Datei zweimal", "„\"rezepte/teig.pizza\" ist schon bestellt.“"],
            ["`W0013`", "`aufklappen()` auf einer Calzone", "„Garantie erloschen. Das ist jetzt eine ganz normale Pizza.“"],
            ["`W0032`", "Zwei Namen im selben Scope unterscheiden sich nur in Groß-/Kleinschreibung", "„Selbst der Pizzaiolo verwechselt die beiden.“"],
            ["`W0666`", "Typ `hawaii` im Quelltext (genau einmal pro Programm)", "„Der Pizzaiolo sagt nichts. Er schaut nur.“"],
            ["`T0007`", "`backen()` ohne vorheriges `gehenlassen()`", "„Das schmeckt flach.“"],
            ["`W0100`", "`theke.bediene()`, wo es nie ein Fenster gibt (Tests, Doku, `node bin/pizza.js`, `PIZZA_THEKE=0`) – ein heruntergeladenes Programm ohne möglichen Bildschirm bricht dagegen mit Exit 2 ab", "„Keine Theke verfügbar – Fenster wird nicht angezeigt.“"],
            ["`W0101`", "`neu Vorratskammer(…)`, aber es gibt keinen Speicher (einmal pro Programm)", "„Keine Vorratskammer verfügbar – Zustand wird nicht gespeichert.“"],
            ["`W0102`", "`animiere`/`schwebe`, aber die Theke ist nicht offen oder die Zutat liegt nicht auf ihr (je Aufrufstelle)", "„Animation entfällt – die Theke ist nicht offen.“"],
            ["`W0103`", "`binde`/`bindeStil` bzw. `Zettel.aus`, dessen Ausdruck bei der ersten Auswertung weder einen Zettel noch einen Zutat-Getter liest (je Aufrufstelle) – die Bindung bzw. der abgeleitete Zettel rechnet nie wieder", "„Die Bindung 'text' von Schild(z1) liest weder Zettel noch Zutat – sie rechnet nur einmal.“ bzw. „Der abgeleitete Zettel liest weder Zettel noch Zutat – er rechnet nur einmal.“"],
            ["`W0104`", "`herd.backe(…)`, wo es kein Fenster gibt, z. B. Kommandozeile ohne Grafik (je Aufrufstelle)", "„Kein Herd verfügbar – Fenster wird nicht angezeigt.“"],
            ["`W0105`", "`tisch.betrete(…)`, wo es keinen Stammtisch gibt, z. B. Kommandozeile oder Dienst nicht erreichbar (einmal je Lauf)", "„Kein Stammtisch verfügbar – der Raum bleibt zu.“"]
          ]
        },
        { art: "text", md: "Zwei Warnungen in Aktion – das Programm läuft trotzdem bis zum Ende:" },
        {
          art: "code",
          ausfuehrbar: true,
          tier: 1,
          code: z(
            "salami PiZZa = 1;",
            "salami PizZa = 2;              // W0032",
            "Teig<salami> t = teig(() -> (4));",
            "salami flach = t.backen();     // T0007",
            "Bote.sage((PiZZa + PizZa + \" / \" + flach));"
          )
        },
        { art: "ausgabe", text: "3 / 4" },
        {
          art: "details",
          titel: "Zum Nachkochen: zwei echte PizzaFehler",
          inhalt: [
            { art: "text", md: "Ein `K0001` – pizza lässt kein `serviere` ohne Klammern durch:" },
            {
              art: "code",
              ausfuehrbar: true,
              exitCode: 2,
              tier: 1,
              code: z(
                "klasse Kasse {",
                "    salami summe() {",
                "        serviere 42;",
                "    }",
                "}",
                "Bote.sage((neu Kasse().summe()));"
              )
            },
            { art: "text", md: "Und ein `Q0004` – drei Jahreszeiten sind keine Quattro Stagioni:" },
            {
              art: "code",
              ausfuehrbar: true,
              exitCode: 2,
              tier: 1,
              code: "quattrostagioni Jahreszeit { FRÜHLING, SOMMER, WINTER }"
            }
          ]
        },
        { art: "hinweis", ton: "info", md: "Ananas (Exceptions) haben keinen Nummerncode – ihr Code ist der Klassenname, z. B. `StreitAnanas`. Ungefangen enden sie mit `Ungefangene Ananas – Typ: Nachricht (Zeile N)` und Exit-Code 1." }
      ]
    },
    {
      id: "ref-exitcodes",
      gruppe: REF,
      ordnung: 620,
      titel: "Exit-Codes",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "Jeder Lauf endet mit einer Zahl, dem Exit-Code. Er sagt, wie es ausgegangen ist: 0 heißt „gegessen“, alles andere heißt „da ist was schiefgelaufen“. Die Konsole zeigt ihn als Badge." },
        { art: "bild", src: "img/doku/re-exitcodes.svg", alt: "Kassenbon mit den Exit-Codes: 0 gegessen, 1 ungefangene Ananas, 2 PizzaFehler, 3 noch im Ofen, 39 Hawaii. Warnungen ändern den Code nie.", unterschrift: "Der Kassenbon jedes Laufs." },
        {
          art: "tabelle",
          kopf: ["Code", "Bedeutung"],
          zeilen: [
            ["`0`", "gegessen – alles gut"],
            ["`1`", "ungefangene Ananas"],
            ["`2`", "PizzaFehler (Syntax, `R0001`, `Q0004`, `A0001`, `P0010`, `P0011`, `P0012`, `K0001` …) – das Programm startet gar nicht erst. Auch: ein `.pkarton`, das sich nicht laden lässt (`HOST`)."],
            ["`3`", "die Pizza ist noch im Ofen: Schrittlimit (`P0002`) erreicht"],
            ["`39`", "Hawaii. Der Pizzaiolo hat den Raum verlassen."]
          ]
        },
        { art: "text", md: "Exit-Code 1 zum Nachkochen – eine Ananas, die niemand fängt:" },
        {
          art: "code",
          ausfuehrbar: true,
          exitCode: 1,
          tier: 1,
          code: z(
            "Bote.sage((\"Wer hat das letzte Stück gegessen?\"));",
            "wirf neu StreitAnanas(\"Alle zeigen aufeinander.\");"
          )
        },
        { art: "ausgabe", text: "Wer hat das letzte Stück gegessen?" },
        { art: "hinweis", ton: "pizza", md: "Warum ausgerechnet 39? Weil es keine gute Antwort auf Ananas gibt. Warnungen verändern den Exit-Code übrigens nie. Andere Zahlen als 0, 1, 2, 3 und 39 gibt es nicht." }
      ]
    },
    {
      id: "ref-toolchain",
      gruppe: REF,
      ordnung: 630,
      titel: "Toolchain",
      tier: 3,
      inhalt: [
        { art: "kurz", md: "So würde eine „echte“ pizza-Küche arbeiten: Quelltext rein in den Ofen, fertige Pizza im Karton raus. Der Bote liefert fehlende Zutaten." },
        { art: "hinweis", ton: "warnung", md: "**Größtenteils Spezifikation.** `pizzaofen` mit `ofen.xml` und der `pizzabote` gibt es nur auf dem Papier. Der Compiler `pizzaiolo` (backt zu WebAssembly) und das `.pkarton` gibt es dagegen schon als Beta – siehe *Motoren & Programm herunterladen*. Die Befehle unten zeigen, wie die vollständige Küche einmal aussehen soll." },
        { art: "bild", src: "img/doku/re-toolchain.svg", alt: "Pipeline: Pizzeria.pizza geht in den Ofen (pizzaiolo backe, pizzaofen), heraus kommt ein .pkarton, daraus die fertige Pizza. Darunter bringt der pizzabote Zutaten wie extra-käse zum Ofen.", unterschrift: "Vom Quelltext zum Karton – und der Bote bringt die Zutaten." },
        {
          art: "tabelle",
          kopf: ["Werkzeug", "Java-Gegenstück", "Aufgabe"],
          zeilen: [
            ["`pizzaiolo backe`", "javac", "Compiler: backt Quelltext zu ausführbarem Code"],
            ["`pizzaofen` + `ofen.xml`", "Maven + pom.xml", "Build-Tool mit Projektbeschreibung"],
            ["`.pkarton`", ".jar", "Archiv – die fertige Pizza zum Mitnehmen"],
            ["`pizzabote`", "Paketmanager", "liefert Abhängigkeiten, z. B. `pizzabote hol extra-käse`"]
          ]
        },
        { art: "text", md: "**Compiler** – einzelne Dateien backen:" },
        {
          art: "code",
          sprache: "shell",
          ausfuehrbar: false,
          tier: 3,
          code: z(
            "$ pizzaiolo backe Pizzeria.pizza"
          )
        },
        {
          art: "details",
          titel: "Build-Tool, Paketmanager und Archiv",
          inhalt: [
            { art: "text", md: "**Build-Tool** – `pizzaofen` liest die `ofen.xml` im Projektverzeichnis. Die Version eines Projekts in Arbeit endet traditionell auf `-PIZZASHOT`:" },
            {
              art: "code",
              sprache: "xml",
              ausfuehrbar: false,
              tier: 3,
              code: z(
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
                "<ofen>",
                "  <paket>de.luigi.pizzeria</paket>",
                "  <name>pizzeria</name>",
                "  <version>1.0-PIZZASHOT</version>",
                "  <zutaten>",
                "    <zutat>extra-käse</zutat>",
                "  </zutaten>",
                "</ofen>"
              )
            },
            { art: "text", md: "**Paketmanager & Archiv** – Abhängigkeiten holt der `pizzabote`, das Ergebnis des Builds ist ein `.pkarton`:" },
            {
              art: "code",
              sprache: "shell",
              ausfuehrbar: false,
              tier: 3,
              code: z(
                "$ pizzabote hol extra-käse",
                "$ pizzaofen",
                "$ ls",
                "ofen.xml  pizzeria-1.0-PIZZASHOT.pkarton  src/"
              )
            }
          ]
        },
        { art: "hinweis", ton: "info", md: "Ebenfalls Tier 3: statische Prüfung von Generics und `wirft`-Klauseln sowie echte Parallelität bei `belege`, `teig` und `bestelle`. Der Interpreter parst all das, simuliert es aber nur. Für echte Parallelität gibt es die *Küchenbrigade* (`brigade`)." }
      ]
    },
    {
      id: "ref-motoren",
      gruppe: REF,
      ordnung: 635,
      titel: "Motoren & Programm herunterladen",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "pizza kann auf zwei Motoren laufen: dem **Interpreter** (liest dein Rezept Zeile für Zeile) und **WebAssembly** (backt es vorher fertig – schneller). Mit WebAssembly lässt sich dein Programm auch als eigenständiges Programm für Windows oder Linux herunterladen." },
        { art: "hinweis", ton: "info", md: "Standard ist **„Auto (Wasm)“**; in der Werkzeugleiste kannst du auch fest **„Wasm“** oder **„Interpreter“** wählen. Kann dein Browser kein Wasm, steht dort „Wasm (bald)“ bzw. der Grund – und alles läuft im Interpreter." },
        {
          art: "tabelle",
          kopf: ["Motor", "Was er macht", "Wann"],
          zeilen: [
            ["Auto (Wasm)", "nimmt Wasm, wenn möglich, sonst den Interpreter (der Grund steht am Motor-Abzeichen in der Konsole)", "Standard"],
            ["Wasm", "der Compiler `pizzaiolo` backt dein Programm zu WebAssembly, der Browser führt es aus", "auf Wunsch"],
            ["Interpreter", "führt den Quelltext direkt aus; kann die ganze Sprache", "auf Wunsch, immer verfügbar"]
          ]
        },
        { art: "text", md: "Beide Motoren liefern **dieselbe Ausgabe**, dieselben Fehler und denselben Exit-Code – inklusive Schrittzählung und simulierter Uhr. Wählst du ausdrücklich „Wasm“ und dein Programm nutzt etwas, das der Compiler noch nicht kann, sagt die Konsole das, statt heimlich umzuschalten." },
        {
          art: "details",
          titel: "Als Programm herunterladen (Windows/Linux/Android)",
          inhalt: [
            { art: "text", md: "Der Knopf **„Als Programm herunterladen“** backt das aktive Projekt zu WebAssembly und packt es mit einem kleinen Host-Programm zusammen – direkt in deinem Browser, ohne Server. Heraus kommt eine Datei für die gewählte Plattform: für Windows eine `.exe`, für Linux eine ausführbare Datei ohne Endung, für Android eine App (`.apk`, siehe *Als Android-App*). Windows- und Linux-Programme können ein **Theke-Fenster** öffnen: Windows nutzt dafür die eingebaute WebView2, Linux braucht **WebKitGTK 4.1** (fehlt es, sagt das Programm das deutlich). Programm-Argumente schreibst du beim Start hinter den Namen: `./programm Luigi 3`." },
            {
              art: "tabelle",
              kopf: ["System", "So startest du es"],
              zeilen: [
                ["Windows", "Doppelklick oder in der Eingabeaufforderung starten. Konsolenprogramme öffnen beim Doppelklick ein Terminal, Programme mit Theke nur ihr Fenster. Die `.exe` ist nicht signiert: Zeigt **SmartScreen** „Der Computer wurde durch Windows geschützt“, klick auf *Weitere Informationen → Trotzdem ausführen*."],
                ["Linux", "Erst ausführbar machen, dann starten: `chmod +x programm && ./programm`"],
                ["Android", "Die `.apk` auf dem Handy öffnen und *Installieren* antippen, danach startet sie wie jede App."]
              ]
            },
            { art: "text", md: "Unter Windows und Linux läuft das Programm im **Terminal**. `Bote.sage` schreibt dorthin, Fehler und – falls es so weit kommt – der Hawaii-Banner landen auf der Fehlerausgabe (*stderr*). Eingaben für die `Bestellannahme` tippst du direkt ein; **Strg+D** beendet die Eingabe (Windows: **Strg+Z**, dann Enter). Der Exit-Code des Programms ist derselbe wie im Playground. Der **Spielstand** (Vorratskammer) liegt in `%APPDATA%\\pizza\\vorrat` bzw. `$XDG_DATA_HOME/pizza/vorrat` (sonst `~/.local/share/pizza/vorrat`; Kammern mit Namensraum im Unterordner `<raum>/`) – derselbe Ordner wie bei `node bin/pizza.js`, Programm und Kommandozeile teilen sich also den Stand." },
            {
              art: "code",
              sprache: "shell",
              ausfuehrbar: false,
              tier: 1,
              code: z(
                "$ chmod +x zahlenraten",
                "$ ./zahlenraten",
                "$ echo $?",
                "0"
              )
            }
          ]
        },
        {
          art: "details",
          titel: "Als Android-App: Name, Symbol, Paket, Installation, Signaturschlüssel",
          inhalt: [
            { art: "text", md: "Wähl im Dialog **Android (APK)**; auf einem Android-Handy ist es schon gewählt. Die App braucht **Android 8.0 oder neuer** und keine Berechtigungen, auch keinen Internetzugriff. Konsolenprogramme bekommen eine Textansicht mit Eingabezeile, Spiele mit Herd den ganzen Bildschirm, Theke-Programme ihre gewohnte Oberfläche. Im Hintergrund halten Spiele und Klang an." },
            { art: "text", md: "**Name und Symbol:** Ohne Angabe heißt die App wie das Projekt und bekommt eine Pizza als Symbol. Als Symbol geht jedes PNG-, JPEG- oder WebP-Bild, am besten ein quadratisches. Handys beschneiden die Ecken. Beides merkt sich der Playground am Projekt." },
            { art: "text", md: "**Installieren:** Tipp auf dem Handy auf die Download-Mitteilung. Hast du die `.apk` am Rechner gebaut, schick sie dir per USB-Kabel, Cloud oder Messenger. Beim ersten Mal fragt Android, ob der Browser oder die Dateien-App *unbekannte Apps installieren* darf; Google Play Protect warnt eventuell, weil die App nicht aus dem Play Store kommt (*Weitere Details → Trotzdem installieren*)." },
            { art: "text", md: "**Update:** Lade dasselbe Projekt noch einmal herunter und installiere es über die alte App. Ihr Spielstand bleibt. Eine Kopie des Projekts ist dagegen eine eigene App und liegt neben der ersten." },
            { art: "hinweis", ton: "info", md: "**Signaturschlüssel sichern:** Android nimmt ein Update nur an, wenn es mit demselben geheimen Schlüssel unterschrieben ist wie die installierte App. Er entsteht beim ersten Download in deinem Browser und verlässt ihn nicht. Unter *Signaturschlüssel* im Dialog lädst du eine **Sicherungsdatei** herunter. Mit ihr machst du nach gelöschten Browserdaten oder auf einem anderen Gerät weiter: *Sicherung laden*, das Projekt öffnen und bei *Installierte App* die passende wählen. Ohne Schlüssel hilft nur Deinstallieren, und der Spielstand ist weg. Gib die Datei nicht weiter: Wer sie hat, kann Updates in deinem Namen bauen." },
            { art: "text", md: "**Paket und Version:** Ohne Angabe vergibt der Playground beides selbst. Willst du sie festlegen, trag sie im Dialog ein (gilt für diesen einen Bau) oder dauerhaft in die `pizza.json`:" },
            { art: "code", sprache: "json", code: z(
              "{",
              '  "pizza": 1,',
              '  "name": "Rechner",',
              '  "android": {',
              '    "paket": "dev.beispiel.rechner",',
              '    "versionCode": 5,',
              '    "versionName": "2.0",',
              '    "symbol": "bilder/symbol.png",',
              '    "name": "Mein Rechner"',
              "  }",
              "}"
            ) },
            { art: "text", md: "Alle Felder sind freiwillig. `versionCode` ist eine Ganzzahl und darf bei einem Update nicht kleiner werden; `versionName` ist nur Anzeige; `symbol` ist eine PNG-Datei des Projekts. Eine Kopie des Projekts mit demselben `paket` ist dieselbe App und ersetzt sie. Am Programm selbst ändern die Angaben nichts." },
            { art: "text", md: "**Eine App von woanders aktualisieren:** Hast du eine App schon mit eigenem Schlüssel gebaut, kann ein pizza-Programm sie ablösen. Nötig sind derselbe Paketname, ein höherer Versionscode und derselbe Schlüssel. Wähl unter *Signaturschlüssel* **Vorhandenen Schlüssel laden** und öffne die Datei (`.p12`, `.pfx` oder `.keystore`) mit ihrem Passwort. Es gehen RSA mit 2048 bis 4096 Bit und EC P-256. Eine alte JKS-Datei wandelst du vorher um: `keytool -importkeystore -srckeystore alt.jks -destkeystore neu.p12 -deststoretype PKCS12`." },
            { art: "text", md: "Der Dialog zeigt den **SHA-256-Fingerabdruck** des Zertifikats. Vergleich ihn mit der installierten App: `apksigner verify --print-certs app.apk` nennt denselben Wert, klein und ohne Doppelpunkte. Ob sie früher nur mit dem alten Verfahren v1 signiert war, ist egal. Kam sie aus dem Play Store, hat sie meist Google mit einem eigenen Schlüssel signiert; dann passt deiner nicht. Hat die App ihren Schlüssel einmal gewechselt, gilt je nach Android-Version der alte oder der neue, und das Update klappt nicht auf jedem Gerät." },
            { art: "hinweis", ton: "info", md: "Schlüssel und Passwort bleiben in deinem Browser. Das Passwort wird nicht gespeichert, der Schlüssel liegt so im Browser, dass ihn auch die Seite nicht mehr auslesen kann. Heb die Datei und das Passwort deshalb selbst auf, und leg sie nicht ins Projekt." },
            { art: "text", md: "Unterschreiben kann der Browser nur auf einer sicheren Seite: `https://…` oder `http://localhost`." }
          ]
        },
        {
          art: "details",
          titel: "Windows: Programme mit Theke starten ohne Terminal",
          inhalt: [
            {
              art: "tabelle",
              kopf: ["Programm", "Doppelklick", "Aus einem Terminal gestartet"],
              zeilen: [
                ["mit Theke", "nur das Fenster, kein Terminal (Ausgaben von `Bote.sage` sieht man dann nicht)", "Ausgaben und Eingaben erscheinen im Terminal; Umleitungen wie `> datei` oder Pipes funktionieren"],
                ["ohne Theke", "öffnet wie gewohnt ein Terminal", "wie jedes Konsolenprogramm"]
              ]
            },
            { art: "text", md: "Ein Theke-Programm ist für Windows ein Fenster-Programm: Eine interaktive Eingabeaufforderung oder PowerShell **wartet nicht** darauf – der Prompt kommt sofort zurück, und `%ERRORLEVEL%`/`$LASTEXITCODE` sind noch leer. Wer warten und den Exit-Code haben will, startet es aus einer Batch-Datei, mit `start \"\" /wait programm.exe` (cmd) bzw. `Start-Process -Wait programm.exe` (PowerShell). Fehlt beim Start ohne Terminal etwas Wichtiges (z. B. WebView2), zeigt das Programm die Meldung in einem kleinen Fenster. Linux ist davon nicht betroffen." }
          ]
        },
        {
          art: "details",
          titel: "Für Fortgeschrittene: .pkarton und pizza-host",
          inhalt: [
            { art: "text", md: "Im selben Dialog gibt es **„nur .pkarton“**: das reine WebAssembly-Paket ohne Host. Es läuft mit dem Kommandozeilen-Host `pizza-host` und lässt sich mit `pizzaofen exe` nachträglich zu einem Programm backen:" },
            {
              art: "code",
              sprache: "shell",
              ausfuehrbar: false,
              tier: 1,
              code: z(
                "$ pizza-host zahlenraten.pkarton",
                "$ pizzaofen exe zahlenraten.pkarton -o zahlenraten.exe"
              )
            },
            { art: "text", md: "Ein `.pkarton`, das sich nicht laden lässt (kaputt oder falsche Version), meldet `PizzaFehler HOST: …` und endet mit Exit-Code 2 – das Programm ist dann gar nicht erst gestartet." }
          ]
        }
      ]
    },
    {
      id: "ref-kommandozeile",
      gruppe: REF,
      ordnung: 637,
      titel: "Kommandozeile & Programm-Optionen",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "Außerhalb des Browsers startest du pizza im Terminal: mit `node bin/pizza.js datei.pizza` aus dem Projekt oder direkt als heruntergeladenes Programm. Beide verstehen **dieselben Optionen** und zeigen dasselbe an wie der Playground." },
        {
          art: "code",
          sprache: "shell",
          ausfuehrbar: false,
          tier: 1,
          code: z(
            "$ node bin/pizza.js zahlenraten.pizza",
            "Saat: 3141592",
            "Wie heißt du? …",
            "$ node bin/pizza.js --saat=3141592 zahlenraten.pizza   # genau derselbe Lauf",
            "$ ./zahlenraten --saat=42 Luigi 3                     # Programm mit Argumenten"
          )
        },
        { art: "text", md: "Optionen stehen **vor** dem Dateinamen bzw. direkt hinter dem Programmnamen; alles danach sind Argumente für `hauptgang(args)`. Soll ein Argument selbst mit `--` beginnen, setzt du `--` als **Ende der Optionen** davor." },
        {
          art: "tabelle",
          kopf: ["Option", "Wirkung"],
          zeilen: [
            ["`--eingabe datei`", "Liest die Eingaben für die `Bestellannahme` zeilenweise aus `datei` statt von der Tastatur"],
            ["`--schritte=N`", "Schrittlimit setzen (Standard 5 000 000, siehe `P0002`)"],
            ["`--saat=N`", "Feste Zufalls-Saat. Ohne Option gibt es eine echte Saat, angezeigt als `Saat: N`"],
            ["`--koeche=N`", "Köche der Küchenbrigade: `auto` (Standard) oder 1 bis 64. Das Ergebnis ist immer gleich; `node bin/pizza.js` kocht stets mit einem Koch"],
            ["`--vorrat=ordner`", "Vorratskammern in `ordner` statt im Standardordner ablegen"],
            ["`--kein-vorrat`", "Nichts lesen, nichts speichern – die Kammern leben nur im Speicher (Warnung `W0101`)"],
            ["`--vorrat-loeschen <kennung>`", "Löscht die Kammer `<name>` bzw. `raum/name` (mit Namensraum) und beendet sich (startet kein Programm)"],
            ["`--vorrat-loeschen-alle`", "Löscht alle Kammern – auch die in Namensraum-Ordnern – und beendet sich"],
            ["`--info`", "Am Ende Exit-Code, Schritte und Uhr ausgeben (bei Programmen mit `brigade` auch `Köche: N`)"],
            ["`--debug`", "Bei internen Fehlern zusätzlich technische Details zeigen (sonst nie)"],
            ["`--ast`", "Nur den Syntaxbaum ausgeben, nichts ausführen – für Neugierige"],
            ["`--hilfe`", "Kurze Übersicht aller Optionen"],
            ["`--version`", "Zeigt die Sprachversion (`pizza 3.1.0`; die EXE nennt sie hinter ihrem Namen)"],
            ["`--`", "Ende der Optionen: alles danach geht unverändert an `hauptgang(args)`"]
          ]
        },
        {
          art: "details",
          titel: "Ende der Optionen: --",
          inhalt: [
            {
              art: "code",
              sprache: "shell",
              ausfuehrbar: false,
              tier: 1,
              code: z(
                "$ node bin/pizza.js spiel.pizza -- --mein-arg      # args = [\"--mein-arg\"]",
                "$ ./spiel -- --saat=7 Luigi                        # args = [\"--saat=7\", \"Luigi\"]",
                "$ node bin/pizza.js --saat=42 -- --komisch.pizza   # Datei: --komisch.pizza"
              )
            },
            { art: "text", md: "Nur das **erste** `--` vor dem ersten Programmargument zählt und wird verbraucht; ein späteres `--` kommt als normales Argument bei `hauptgang` an. Steht `--` in der Kommandozeile **vor** dem Dateinamen, ist das nächste Argument die Datei – auch wenn es mit `--` beginnt. Das gilt für `node bin/pizza.js` und das heruntergeladene Programm gleichermaßen." }
          ]
        },
        {
          art: "details",
          titel: "Vorrat löschen: Meldungen",
          inhalt: [
            {
              art: "code",
              sprache: "shell",
              ausfuehrbar: false,
              tier: 1,
              code: z(
                "$ node bin/pizza.js --vorrat-loeschen pizza-imperium",
                "Vorrat 'pizza-imperium' gelöscht.",
                "$ node bin/pizza.js --vorrat-loeschen pizza-imperium",
                "Vorrat 'pizza-imperium' gibt es nicht.",
                "$ node bin/pizza.js --vorrat-loeschen pizza-imperium/spielstand   # Kammer mit Namensraum",
                "Vorrat 'pizza-imperium/spielstand' gelöscht.",
                "$ node bin/pizza.js --vorrat-loeschen-alle",
                "Alle Vorräte gelöscht."
              )
            },
            { art: "text", md: "Eine ungültige Kennung ergibt `Ungültiger Kammername '<kennung>' (erlaubt: a–z, 0–9, '-', 1–40 Zeichen, mit Namensraum 'raum/name').` mit Exit-Code 2. Lässt sich eine Kammer nicht löschen, steht dort `Vorrat '<kennung>' konnte nicht gelöscht werden.` (Exit-Code 1). `--vorrat=ordner` lässt sich mit beiden Löschbefehlen kombinieren." }
          ]
        },
        {
          art: "details",
          titel: "Was im Terminal wohin geht",
          inhalt: [
            { art: "text", md: "- `Bote.sage`/`Bote.schreibe` → normale Ausgabe (*stdout*).\n- `Bote.fehler`, Warnungen, Fehler, der Hawaii-Banner und die Zeile `Saat: N` → Fehlerausgabe (*stderr*).\n- Warnungen und Fehler sehen überall gleich aus: `<Text> (Zeile Z, Spalte S)`.\n- Der Exit-Code ist der des Programms (`echo $?` bzw. `echo %ERRORLEVEL%`)." }
          ]
        }
      ]
    },
    {
      id: "ref-playground",
      gruppe: REF,
      ordnung: 640,
      titel: "Playground-Kürzel",
      tier: 1,
      inhalt: [
        { art: "kurz", md: "Der Editor ist der Tresen – hier die Handgriffe für den schnellen Service." },
        {
          art: "tabelle",
          kopf: ["Kürzel", "Aktion"],
          zeilen: [
            ["`Strg+Enter`", "Programm ausführen – ab in den Ofen"],
            ["`Esc`", "Laufendes Programm abbrechen"],
            ["`Strg+S`", "Code lokal im Browser speichern"],
            ["`Strg+O`", "`.pizza`-Datei öffnen (oder Datei auf den Editor ziehen)"],
            ["`Alt+N`", "Neuer Tab"],
            ["`Alt+W`", "Tab schließen"],
            ["`Strg+B`", "Seitenpanel (Doku · Beispiele) ein-/ausklappen"],
            ["`F1` / `Strg+Shift+P`", "Befehlspalette – alle Aktionen durchsuchbar"],
            ["`Strg+D`", "im Eingabefeld der Konsole: Eingabe beenden (das Programm bekommt `karton`)"]
          ]
        },
        { art: "text", md: "Jeden Code-Block dieser Doku und jedes Beispiel übernimmst du mit **„Im Editor öffnen“**. Ein Lauf darf so lange dauern, wie er will – gestoppt wird nur durch das Schrittlimit (`P0002`, 5 000 000 Schritte, Exit-Code 3) oder durch dich: **Esc** bzw. **Abbrechen**." },
        { art: "text", md: "**Argumente:** Im Playground gibt es das Feld **„Argumente“**. Was du dort einträgst, bekommt `hauptgang(Blech<margherita> args)` als Blech von Texten – genau wie beim Aufruf in der Kommandozeile oder beim heruntergeladenen Programm (`./programm Luigi 3`). Ohne Eintrag ist das Blech leer." },
        { art: "text", md: "**Zufall & Vorrat:** Oben in der Konsole steht bei jedem Lauf `Saat: N`; mit dem Häkchen **„feste Saat 42“** würfelt jeder Lauf gleich (siehe *Zufall*). Vorratskammern liegen im Speicher deines Browsers; Beispiel- und Doku-Tabs haben einen eigenen Spielstand – außer die Kammer trägt einen Namensraum, dann teilen alle Tabs denselben. Aufräumen: Befehlspalette (`F1`) → **„Vorrat löschen“** (siehe *Vorratskammer*)." },
        {
          art: "details",
          titel: "Projekt teilen",
          inhalt: [
            { art: "text", md: "Der Knopf **„Teilen“** erstellt einen Link zu deinem **Projekt** – mit allen Dateien, auch Bildern. Dafür wird es **auf unserem Server gespeichert** – erst, wenn du im Dialog auf **„Link erstellen“** klickst. Der Link bleibt eine Weile nach der letzten Version gültig (das Datum steht im Dialog); jede neue Version verlängert ihn. Jeder mit dem Link kann den Code lesen – auch ältere Versionen." },
            { art: "text", md: "Du bekommst **zwei Links**, jeden mit eigenem Kopieren-Knopf; der App-Link landet gleich in der Zwischenablage. Der Projektname wird mitgespeichert.\n\n- **App starten** (`…/#app=<id>`) – zeigt nur einen Ladebalken, übersetzt das Programm im Browser (Motor *Auto*) und startet es sofort im Vollbild: Eine Theke füllt das ganze Fenster, ein Konsolenprogramm bekommt eine Vollbild-Konsole mit Eingabe. Seitentitel ist der Projektname (eine Theke nimmt ihren Fenstertitel). Das dezente **×** oben rechts beendet eine Theke-App wie das Schließen des Programmfensters. Am Ende stehen die Ausgabe und die Knöpfe **„Nochmal“** und **„Code ansehen“** da. Der Spielstand (Vorratskammer) ist derselbe wie bei geteilten Projekten im Playground.\n- **Code öffnen** (`…/#h=<id>`) – öffnet das Projekt im Playground als deine eigene Kopie.\n\nEin App-Link kann dem Programm Werte mitgeben, etwa `…/#app=<id>&raum=ABCD` (siehe *Link*). Auch jedes Beispiel hat eine feste Adresse: `…/#app=beispiel/<id>`. Du kopierst sie im Projektmenü mit **„App-Link kopieren“**." },
            { art: "text", md: "**Neue Versionen:** Teilst du dasselbe Projekt noch einmal, kannst du **„Neue Version teilen (Link bleibt gleich)“** wählen – beide Links zeigen dann die neueste Version, die App „aktualisiert sich“. Unter **„Diese Version fest verlinken“** stehen Links mit `@3` am Ende, die immer genau Version 3 zeigen. Dafür braucht es den **Bearbeitungsschlüssel**: Den bekommst nur du beim Erstellen, er liegt in deinem Browser. Willst du auf einem anderen Gerät weiterteilen, kopiere ihn dort hinein (**„Bearbeitungsschlüssel kopieren“** → Code-Link auf dem anderen Gerät öffnen → **„Teilen“** → **„Schlüssel eingeben“**). Mit dem Schlüssel kannst du den Link samt allen Versionen auch **löschen**." },
            { art: "hinweis", ton: "warnung", md: "Teile keine Passwörter oder anderen Geheimnisse – auch nicht als Kommentar im Code." }
          ]
        },
        { art: "hinweis", ton: "pizza", md: "Ausgeführt wird alles lokal in deinem Browser. Dein Code verlässt ihn nur, wenn du ihn selbst teilst – nicht einmal, wenn du `hawaii` schreibst." }
      ]
    }
  );
})();
