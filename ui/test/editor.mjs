// Editor-Hilfe ohne DOM: Vervollständigung (Kommentare, Texte, Punkt), Bausteine, Falten, zerlegte Umlaute
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { EditorState } from "@codemirror/state";
import { CompletionContext } from "@codemirror/autocomplete";
import { foldable, StringStream } from "@codemirror/language";
import { pizzaVervollstaendigung, klammerFalten, SNIPPETS } from "../src/editor.js";
import { pizzaUnterstuetzung, pizzaSprache } from "../src/sprache.js";
import * as W from "../src/woerter.js";

const PL = createRequire(import.meta.url)("../../site/js/pizza.js");
const zustand = (doc) => EditorState.create({ doc, extensions: [pizzaUnterstuetzung(), klammerFalten] });

/** Vorschläge am Zeichen „|“ (sonst am Ende): { von: ersetzter Anfang, namen } oder null. */
function hilfe(quelle, explizit = false) {
  const pos = quelle.includes("|") ? quelle.indexOf("|") : quelle.length;
  const doc = quelle.replace("|", "");
  const r = pizzaVervollstaendigung(new CompletionContext(zustand(doc), pos, explizit));
  return r && { teil: doc.slice(r.from, pos), namen: r.options.map((o) => o.label) };
}
const bietet = (q, ...namen) => { const h = hilfe(q); assert.ok(h, "keine Vorschläge: " + q); for (const n of namen) assert.ok(h.namen.includes(n), q + " → " + n); return h; };

// Kommentare und gewöhnliche Texte: keine Vorschläge (Enter ist dort ein Zeilenumbruch)
for (const q of ["// das ist so", "x(); // fals", "/* wir backen heute fals", "/* eins\nzwei so", "/* eins\n so| drei */", 'salami x = "ich bin ne', '"ich bin ne|"',
  '"a \\" so', "// @Pizza", '// r.stil("sen', '/* t.schwebe("x", farbe: "to']) assert.equal(hilfe(q), null, q);
assert.equal(hilfe("// so", true), null);
bietet("/* Kommentar */ so", "solange");
bietet("// Kommentar\nso", "solange");
bietet('salami x = "a" + ne', "nein", "neu");
bietet('Bote.sage("// kein Kommentar"); so', "solange");
// … aber weiterhin die Text-Argumente
bietet('r.stil("sen', "senkrecht");
bietet('r.stil("sen|");', "senkrecht");
bietet('herd.kreis(1, 2, 3, farbe: "', "ananas");

// Nach einem Punkt stehen Methoden, nie Schlüsselwörter, Typen oder Bausteine
for (const q of ['Bote.sage(("abc".er', "Blech b = x\n    .so", "x.fi", "f(1).er", "b[1].so", '"abc".', "    .", "x."]) {
  const h = bietet(q, "ersetze", "sortiere", "filtere");
  for (const n of ["solange", "Figur", "erbt", "falls"]) assert.ok(!h.namen.includes(n), q + " → " + n);
}
assert.equal(hilfe('"abc".er').teil, "er");
bietet("Mathe.wu", "wurzel");
assert.ok(!hilfe("x.Mathe.wu").namen.includes("PI"));
bietet("x.constructor.er", "ersetze");
bietet("constructor.er", "ersetze");
bietet("für (salami i : 1..so", "solange");
assert.equal(hilfe("salami x = 1."), null);
assert.equal(hilfe("1.."), null);
bietet("x1.", "sortiere");
bietet("@Pizza", "PizzaVeraltet");

// Zufall-Objekt, funktion.rufe, frageZahl
bietet("Zufall z = neu Zufall(5);\nz.zahl", "zahl", "kommazahl", "wahr", "wähle", "mische", "saat");
bietet("Bestellannahme.frageZ", "frageZahl");
// Die Methodentabellen des Interpreters stehen vollständig in den Listen (alsText u. Ä. auf allem)
{
  W.herdSchemaErgaenzen(JSON.parse(fs.readFileSync(new URL("../../site/js/herd/schema.json", import.meta.url), "utf8")));
  const quelle = fs.readFileSync(new URL("../../site/js/pizza.js", import.meta.url), "utf8");
  const namen = [...quelle.matchAll(/^ {2}const ([A-Z_]+_M) = /gm)].map((m) => m[1]);
  const marke = "TYPEN: TYPEN.slice(),";
  assert.ok(namen.includes("ZUFALL_OBJ_M") && quelle.includes(marke));
  const modul = { exports: {} };
  new Function("module", "require", quelle.replace(marke, () => marke + " TABELLEN_TEST: { " + namen.join(", ") + ", ...UI_TABELLEN },"))(modul, createRequire(new URL("../../site/js/pizza.js", import.meta.url)));
  const module = { BOTE_M: "Bote", EINGABE_M: "Bestellannahme", UHR_M: "Uhr", MATHE_M: "Mathe", ZUFALL_M: "Zufall", SPIEGEL_M: "Spiegel",
    KISTE_M: "Kiste", JSON_M: "Json", ZWISCHENABLAGE_M: "Zwischenablage", LINK_M: "Link", ZETTEL_MOD_M: "Zettel", HERD_MOD_M: "Herd", HERD_FORM_MOD_M: "Form", HERD_BILDCHEN_MOD_M: "Bildchen", HERD_MODELL_MOD_M: "Modell", KLANG_MOD_M: "Klang" };
  const fehlt = [];
  for (const [t, tab] of Object.entries(modul.exports.TABELLEN_TEST)) {
    const liste = module[t] ? W.MITGLIEDER[module[t]] : W.ALLE_METHODEN;
    for (const m of Object.keys(tab)) if (!liste.includes(m) && !(module[t] && m === "alsText")) fehlt.push(t + "." + m);
  }
  assert.deepEqual(fehlt, [], "Methoden fehlen in woerter.js");
}

// schwebe(farbe: …): Stil-Farben der Theke; überall sonst die Palette des Herds
for (const q of ['t.schwebe(("+1"), farbe: "wa', 't.schwebe("(+" + x.kompakt(1), bei: k, farbe: "', 't.schwebe(("+1"), farbe: ("']) assert.deepEqual(bietet(q).namen, W.STIL_WERTE.farbe, q);
bietet('t.schwebe("+1", farbe: "tomate"); herd.kreis(1, 2, 3, farbe: "wa', "wasser");

// Bausteine: Vorgaben kommen an, das Ergebnis ist gültiges pizza
{
  const setze = (label) => {
    const b = SNIPPETS.find((s) => s.label === label);
    let doc = null;
    const state = zustand("");
    b.apply({ state, dispatch: (tr) => { doc = tr.state.doc.toString(); } }, b, 0, 0);
    return doc;
  };
  assert.match(setze("Herd"), /^Herd herd = neu Herd\("Mein Spiel", breite: 640, hoehe: 360\);\n\nherd\.backe\(/);
  assert.equal(setze("Zettel"), "Zettel name = neu Zettel(0);");
  for (const l of ["Herd", "Zettel", "Vorratskammer", "klasse", "falls", "solange", "für"]) assert.ok(PL.parse(setze(l)).ok, l + ": " + setze(l));
  for (const s of SNIPPETS) assert.ok(!/\$\{\d+\}\s*[,)]/.test(setze(s.label)));
}

// Falten: Klammern in Texten und Kommentaren zählen nicht
const falte = (doc, zeile = 1) => {
  const s = zustand(doc), z = s.doc.line(zeile), f = foldable(s, z.from, z.to);
  return f && [s.doc.lineAt(f.from).number, s.doc.lineAt(f.to).number, s.doc.sliceString(f.to, f.to + 1)];
};
assert.deepEqual(falte("falls (ja) {\n  a();\n}\n"), [1, 3, "}"]);
assert.deepEqual(falte('falls (url == "http://x") {\n  a();\n}\n'), [1, 3, "}"]);
assert.deepEqual(falte("falls (ja) {\n  /* } */\n  a();\n}\n"), [1, 4, "}"]);
assert.deepEqual(falte("falls (ja) { /* }\n } */\n  a(\"}\"); // }\n}\n"), [1, 4, "}"]);
assert.deepEqual(falte("/* it\"s */ falls (ja) { // {\n  a();\n}\n"), [1, 3, "}"]);
assert.deepEqual(falte("/* a\n\" */ falls (ja) {\n  a();\n}\n", 2), [2, 4, "}"]);
assert.deepEqual(falte("falls (ja) {\n  a();\n} sonst {\n  b();\n}\n", 3), [3, 5, "}"]);
assert.equal(falte("/* {\n } */\nx();"), null);
assert.equal(falte("/*\n {\n }\n*/\nx();", 2), null);
assert.equal(falte("// {\n}\n"), null);
assert.equal(falte("falls (ja) { a(); }\nb();"), null);
assert.equal(falte("falls (ja) {\n a();"), null);

// Zerlegte Umlaute (o + U+0308, wie aus macOS eingefügt): ein Name wie im Lexer
{
  const sp = pizzaSprache.streamParser, zeile = "gro\u0308ße = 5min\u0308;";
  const st = sp.startState(4), s = new StringStream(zeile, 4, 4), out = [];
  while (!s.eol()) { s.start = s.pos; const t = sp.token(s, st); out.push([zeile.slice(s.start, s.pos), t]); }
  assert.deepEqual(out[0], ["gro\u0308ße", "variable"]);
  assert.ok(!out.some(([, t]) => t === "dauer"));
  assert.equal(hilfe("gro\u0308").teil, "gro\u0308");
}
console.log("Editor-Hilfe ok");
