// Playground-Projekte (PROJEKTE.md §1, §3; K-142): Pfadregeln, pizza.json, Grenzen, Migration der Tabs, Projektverwaltung über
// die Speicher-Ablage (gleiche Schnittstelle wie IndexedDB), Bildprüfung. ZIP: test/zip.mjs.
import assert from "node:assert/strict";
import {
  pruefePfad, pruefePfadLokal, dateiArt, pizzaPfadAusName, projektNameAus, normalisiereText, dekodiereText, pruefeGrenzen,
  leseProjektdateiLokal, ausDateien, erzeugeProjektdatei, aendereProjektdatei, sammlung, programmText, tabTitel, eindeutigerPfad,
  erreichbarePizzas, bestimmeHauptdatei, formatGroesse, MIB, KIB, pruefeProjektdatei, mitProjektdatei, kurzeMeldungen,
} from "../src/projekt.js";
import { migriereTabs, quelleAusSchluessel } from "../src/migration.js";
import { speicherAblage, TEIGLING_GRENZE } from "../src/ablage.js";
import { erstelleProjekte } from "../src/projekte.js";
import { bildInfo, pruefeBild, dataUrl, erstelleVorbacker, modellInfo, pruefeModell, modellFehlerText, klangInfo, pruefeKlang, klangFehlerText } from "../src/bilder.js";

// ---------- Pfade (SPEC §2.1) ----------
for (const p of ["hauptgang.pizza", "welt/tisch.pizza", "bilder/tischdecke.png", "a_b-c.d.txt", "a/b/c/d/e/f/g/h.pizza", "pizza.json"]) assert.equal(pruefePfad(p), null, p);
for (const p of ["", "/a.pizza", "a//b.pizza", "../a.pizza", "a/../b.pizza", ".a.pizza", "a/.b/c.pizza", "Groß.pizza", "beläge.pizza",
  "a b.pizza", "a\\b.pizza", "a/b/c/d/e/f/g/h/i.pizza", "x".repeat(115) + ".pizza"]) assert.match(pruefePfadLokal(p) || "", /kein gültiger Dateipfad/, "ungültig: " + p);
assert.match(pruefePfad("a.exe"), /Dateiart/);
assert.equal(dateiArt("a.PIZZA"), "pizza");
assert.equal(dateiArt("x/y.jpeg"), "bild");
assert.equal(dateiArt("modelle/tisch.glb"), "modell");   // H-K16
assert.equal(dateiArt("modelle/tisch.gltf"), "modell");
assert.equal(dateiArt("modelle/tisch.bin"), "daten");
assert.equal(pruefePfad("modelle/tisch.gltf"), null);
assert.equal(dateiArt("klaenge/regen.flac"), "klang");   // H-K19a
assert.equal(dateiArt("klaenge/tuer.WAV"), "klang");
assert.equal(dateiArt("klaenge/glocke.ogg"), "klang");   // H-K19b
assert.equal(pruefePfad("klaenge/regen.wav"), null);
assert.match(pruefePfad("klaenge/regen.mp3"), /Dateiart.*\.wav, \.flac/);
assert.equal(dateiArt("notiz.md"), "text");
assert.equal(dateiArt("ohne"), null);
assert.equal(pizzaPfadAusName("Hallo Welt.pizza"), "hallo-welt.pizza");
assert.equal(pizzaPfadAusName("Geteilt AbC_1.pizza"), "geteilt-abc_1.pizza");
assert.equal(pizzaPfadAusName("Größe & Maß.pizza"), "groesse-mass.pizza");
assert.equal(pizzaPfadAusName("…"), "hauptgang.pizza");
assert.equal(pizzaPfadAusName(".versteckt.pizza"), "versteckt.pizza");
assert.equal(pruefePfad(pizzaPfadAusName("Ä.Ö.ü---ß  .pizza")), null);
assert.equal(projektNameAus("willkommen.pizza"), "willkommen");
assert.equal(projektNameAus("  \u0007 "), "unbenannt");
// auf 80 gekürzt, aber nie mitten in einem Emoji
assert.equal(projektNameAus("a".repeat(79) + "🍕 Spiel"), "a".repeat(79));
assert.equal(projektNameAus("a".repeat(78) + "🍕 Spiel"), "a".repeat(78) + "🍕");
assert.equal(JSON.parse(erzeugeProjektdatei({ name: "a".repeat(79) + "🍕", hauptdatei: "a.pizza" })).name, "a".repeat(79));

// ---------- Text (PROJEKTE §1.3) ----------
assert.equal(normalisiereText("a\r\nb\rc\n"), "a\nb\rc\n");
const bom = new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a]);
assert.equal(dekodiereText(bom, "a.txt").text, "﻿a\n", "BOM bleibt, CRLF → LF");
assert.deepEqual(dekodiereText(new Uint8Array([0xff, 0xfe]), "x.txt"), { ok: false, fehler: "x.txt ist kein gültiger UTF-8-Text." });

// ---------- Grenzen (P0020-Gründe) ----------
assert.equal(pruefeGrenzen({ "a.pizza": "x" }), null);
const viele = {}; for (let i = 0; i < 201; i++) viele["d" + i + ".txt"] = "";
assert.equal(pruefeGrenzen(viele), "201 Dateien, höchstens 200");
viele["pruefung/x.txt"] = "x"; delete viele["d200.txt"];
assert.equal(pruefeGrenzen(viele), null, "pruefung/ zählt nicht");
assert.equal(pruefeGrenzen({ "a.pizza": "x".repeat(601 * KIB - 5) }), "a.pizza hat 601 KB, höchstens 512 KB");
assert.equal(pruefeGrenzen({ "b.png": new Uint8Array(2.5 * MIB) }), "b.png hat 2,5 MB, höchstens 2 MB");
const gross = {}; for (let i = 0; i < 12; i++) gross["b" + i + ".png"] = new Uint8Array(1.7 * MIB);
assert.equal(pruefeGrenzen(gross), "zusammen 20,4 MB, höchstens 20 MB");
assert.equal(formatGroesse(312 * 1024), "312 KB");
assert.equal(formatGroesse(5.3 * MIB), "5,3 MB");

// ---------- pizza.json ----------
assert.equal(leseProjektdateiLokal(undefined), null);
assert.match(leseProjektdateiLokal("{").fehler, /kein gültiges JSON/);
// SPEC §2.1: ein führendes BOM (Windows-Editoren) stört beim Auswerten nicht
assert.deepEqual(leseProjektdateiLokal('\ufeff{"pizza":1,"name":"A"}'), { name: "A" });
assert.deepEqual(JSON.parse(aendereProjektdatei('\ufeff{"pizza":1,"name":"A"}', { name: "B" })), { pizza: 1, name: "B" });
assert.match(leseProjektdateiLokal("[]").fehler, /kein Objekt/);
assert.match(leseProjektdateiLokal("{}").fehler, /"pizza" fehlt/);
assert.match(leseProjektdateiLokal('{"pizza":1,"name":3}').fehler, /"name" muss ein Text sein/);
assert.match(leseProjektdateiLokal('{"pizza":1,"args":[1]}').fehler, /"args" muss ein Blech aus Texten sein/);
assert.match(leseProjektdateiLokal('{"pizza":2}').fehler, /neuere pizza-Version/);
// Live-Prüfung im Editor wie der Lader (SPEC §2.1): Werte unter 1 und ungültige Pfade in hauptdatei
for (const v of [0, -1]) assert.equal(pruefeProjektdatei(`{"pizza":${v}}`), 'PizzaFehler P0015: pizza.json ist ungültig: "pizza" muss eine Ganzzahl sein.');
for (const h of ["Groß.pizza", ""]) assert.equal(pruefeProjektdatei(JSON.stringify({ pizza: 1, hauptdatei: h })), `PizzaFehler P0015: "${h}" ist kein gültiger Dateipfad (nur a–z, 0–9, -, _, . und /).`);
assert.deepEqual(leseProjektdateiLokal('{"pizza":1,"name":"Teigball","hauptdatei":"spiel.pizza","args":["a"],"x":1}'), { name: "Teigball", hauptdatei: "spiel.pizza", args: ["a"] });
assert.deepEqual(ausDateien({ "x.pizza": "" }), { name: "x", hauptdatei: "x.pizza", args: [] });
assert.equal(ausDateien({ "a.pizza": "", "hauptgang.pizza": "" }).hauptdatei, "hauptgang.pizza");
assert.equal(ausDateien({ "a.pizza": "", "pizza.json": '{"pizza":1,"hauptdatei":"a.pizza","name":"N"}' }).name, "N");
assert.equal(bestimmeHauptdatei({ "a.pizza": "", "b.pizza": "" }, "b.pizza"), "b.pizza");
assert.deepEqual(JSON.parse(erzeugeProjektdatei({ name: "Teigball", hauptdatei: "spiel.pizza" })), { pizza: 1, name: "Teigball", hauptdatei: "spiel.pizza" });
assert.deepEqual(JSON.parse(aendereProjektdatei('{"pizza":1,"x":2}', { name: "Neu" })), { pizza: 1, x: 2, name: "Neu" });
assert.equal(aendereProjektdatei("kaputt", { name: "x" }), null);

// Hauptdatei des Projekts geht mit, wenn der Empfänger aus pizza.json eine andere ableiten würde (§1.4)
{
  const ds = { "start.pizza": "S", "a.pizza": "A", "pizza.json": '{"pizza":1,"name":"g"}' };
  assert.deepEqual(JSON.parse(mitProjektdatei({ name: "g", hauptdatei: "start.pizza" }, ds)["pizza.json"]), { pizza: 1, name: "g", hauptdatei: "start.pizza" });
  assert.equal(ds["pizza.json"], '{"pizza":1,"name":"g"}', "die Sammlung selbst bleibt");
  assert.equal(mitProjektdatei({ hauptdatei: "start.pizza" }, { ...ds, "pizza.json": "{" })["pizza.json"], "{", "ungültig bleibt");
}
assert.equal(kurzeMeldungen(["a.", "b."], 2), "a. b.");
assert.equal(kurzeMeldungen(["a.", "b.", "c.", "d."], 2), "a. b. … und 2 weitere Meldungen.");

// ---------- Sammlung, Tab-Titel, Erreichbarkeit ----------
const bild = new Uint8Array([1, 2, 3]);
const s = sammlung({ name: "T", hauptdatei: "h.pizza" }, { "h.pizza": "a\r\nb", "b/x.png": bild, "pruefung/erwartet.txt": "x" });
assert.deepEqual(Object.keys(s.projekt.dateien).sort(), ["b/x.png", "h.pizza"]);
assert.equal(s.projekt.dateien["h.pizza"], "a\nb");
assert.notEqual(s.projekt.dateien["b/x.png"], bild, "Kopie (der Puffer wird übertragen)");
assert.equal(s.uebertragbar.length, 1);
assert.equal(programmText({ "a.pizza": "A", "t.txt": "T", "b.pizza": "B" }), "A\nB");
assert.deepEqual(tabTitel(["a/tisch.pizza", "b/tisch.pizza", "haupt.pizza"]), { "a/tisch.pizza": "a/tisch.pizza", "b/tisch.pizza": "b/tisch.pizza", "haupt.pizza": "haupt.pizza" });
assert.equal(eindeutigerPfad("a.pizza", new Set(["a.pizza", "a-2.pizza"])), "a-3.pizza");
assert.deepEqual([...erreichbarePizzas({ "h.pizza": 'bestellt "a.pizza";\n// bestellt "c.pizza";', "a.pizza": 'bestellt "b.pizza";', "b.pizza": "", "c.pizza": "" }, "h.pizza")].sort(), ["a.pizza", "b.pizza", "h.pizza"]);

// ---------- Migration der Tabs (F12) ----------
assert.equal(quelleAusSchluessel("bsp:grundlagen/hallo-welt.pizza"), "beispiel:grundlagen/hallo-welt.pizza");
assert.equal(quelleAusSchluessel("doku:schleifen:2"), "doku:schleifen:2");
for (const k of ["geteilt:abc", "datei:x:1:2", "willkommen", null]) assert.equal(quelleAusSchluessel(k), null);
let n = 0;
const neueId = () => "id" + n++;
const alt = {
  aktiv: "t2",
  tabs: [
    { id: "t1", name: "willkommen.pizza", schluessel: "willkommen", text: "W", basis: "W" },
    { id: "t2", name: "Mein Code.pizza", schluessel: null, text: "neu", basis: "alt", args: "a b", angeheftet: true },
    { id: "t3", name: "hallo-welt.pizza", schluessel: "bsp:grundlagen/hallo-welt.pizza", text: "H" },
    { kaputt: true },
  ],
  geschlossen: [{ name: "weg.pizza", text: "X", schluessel: "doku:a:1" }],
};
const m = migriereTabs(alt, { neueId, jetzt: 1_000_000 });
assert.equal(m.projekte.length, 4);
assert.equal(m.aktiv, "id1");
const [w, mc, hw, pk] = m.projekte;
assert.deepEqual([w.projekt.name, w.projekt.hauptdatei, w.projekt.quelle], ["willkommen", "willkommen.pizza", null]);
assert.deepEqual([mc.projekt.name, mc.projekt.hauptdatei, mc.projekt.args, mc.projekt.angeheftet], ["Mein Code", "mein-code.pizza", "a b", ["mein-code.pizza"]]);
assert.deepEqual(mc.dateien, [{ pfad: "mein-code.pizza", inhalt: "neu", basis: "alt" }], "ungespeicherte Änderung bleibt sichtbar");
assert.equal(hw.projekt.quelle, "beispiel:grundlagen/hallo-welt.pizza");
assert.equal(hw.dateien[0].basis, "H");
assert.ok(pk.projekt.geloescht, "geschlossener Tab → Papierkorb");
assert.equal(pk.projekt.quelle, "doku:a:1");
assert.ok(mc.projekt.geaendert > w.projekt.geaendert, "Reihenfolge bleibt");
assert.equal(migriereTabs(null), null);
assert.equal(migriereTabs({ tabs: [] }), null);

// ---------- Projektverwaltung (Speicher-Ablage) ----------
function lsAttrappe(start = {}) {
  const daten = new Map(Object.entries(start));
  return { hole: (k) => (daten.has(k) ? daten.get(k) : null), setze: (k, v) => daten.set(k, String(v)), entferne: (k) => daten.delete(k), daten };
}
{
  // Erster Start ohne Altdaten → Willkommen-Projekt
  const ablage = speicherAblage();
  const P = await erstelleProjekte({ speicher: lsAttrappe(), willkommen: "// hallo", ablage, kanal: null });
  assert.equal(P.aktiv.name, "willkommen");
  assert.deepEqual(P.pfade(), ["willkommen.pizza"]);
  assert.equal(P.inhalt("willkommen.pizza"), "// hallo");
  assert.equal(P.istGeaendert("willkommen.pizza"), false);
  P.setzeInhalt("willkommen.pizza", "// geändert");
  assert.equal(P.istGeaendert("willkommen.pizza"), true);
  await P.speichern();
  assert.equal((await ablage.ladeDateien(P.aktiv.id))[0].inhalt, "// geändert");
  await P.sichern("willkommen.pizza");
  assert.equal(P.istGeaendert("willkommen.pizza"), false);

  // Neues Projekt (Tab „+“): unbenannt-1 mit gleichnamiger Datei
  const p1 = await P.neu({});
  assert.equal(p1.name, "unbenannt-1");
  assert.deepEqual(P.pfade(), ["unbenannt-1.pizza"]);
  assert.equal((await P.neu({})).name, "unbenannt-2");
  // Dateien: anlegen, Ordner, verschieben, Hauptdatei, löschen
  assert.equal(P.neueDatei("welt/tisch.pizza", "klasse Tisch {}"), null);
  assert.match(P.neueDatei("welt/tisch.pizza"), /gibt es schon/);
  assert.match(P.neueDatei("Welt.pizza"), /kein gültiger Dateipfad/);
  assert.match(P.neueDatei("welt"), /Dateiart|Ordner/);
  assert.equal(P.neuerOrdner("bilder"), null);
  assert.deepEqual(P.ordner(), ["bilder"]);
  assert.equal(P.neueDatei("bilder/a.png", new Uint8Array([1])), null);
  assert.deepEqual(P.ordner(), [], "Ordner hat jetzt eine Datei");
  P.setzeTabs({ offen: ["unbenannt-2.pizza", "welt/tisch.pizza"], aktiv: "welt/tisch.pizza" });
  assert.equal(P.verschiebe("welt", "raum"), null);
  assert.deepEqual(P.pfade(), ["bilder/a.png", "raum/tisch.pizza", "unbenannt-2.pizza"]);
  assert.deepEqual(P.aktiv.offen, ["unbenannt-2.pizza", "raum/tisch.pizza"], "offene Tabs ziehen mit");
  assert.equal(P.aktiv.aktiv, "raum/tisch.pizza");
  assert.match(P.verschiebe("bilder/a.png", "bilder/a.txt"), /Bild/);
  assert.match(P.setzeHauptdatei("bilder/a.png"), /\.pizza/);
  assert.equal(P.setzeHauptdatei("raum/tisch.pizza"), null);
  assert.equal(P.aktiv.hauptdatei, "raum/tisch.pizza");
  assert.equal(P.verschiebe("raum/tisch.pizza", "spiel.pizza"), null);
  assert.equal(P.aktiv.hauptdatei, "spiel.pizza", "Hauptdatei zieht beim Umbenennen mit");
  assert.equal(P.loescheDatei("spiel.pizza"), null);
  assert.equal(P.aktiv.hauptdatei, "unbenannt-2.pizza", "neue Hauptdatei nach Löschen");
  assert.equal(P.loescheDatei("bilder"), null);
  assert.match(P.loescheDatei("unbenannt-2.pizza"), /mindestens eine Datei/);
  // pizza.json zieht mit
  P.neueDatei("pizza.json", '{"pizza":1,"name":"x"}');
  await P.umbenennen("Teigball");
  assert.equal(JSON.parse(P.inhalt("pizza.json")).name, "Teigball");
  P.setzeInhalt("pizza.json", '{"pizza":1,"name":"Kugel"}');
  P.projektdateiUebernehmen();
  assert.equal(P.aktiv.name, "Kugel");
  // Sammlung mit erzeugter pizza.json
  P.loescheDatei("pizza.json");
  const sm = P.sammlung({ mitProjektdatei: true });
  assert.deepEqual(JSON.parse(sm.projekt.dateien["pizza.json"]), { pizza: 1, name: "Kugel", hauptdatei: "unbenannt-2.pizza" });
  assert.equal(P.sammlung().projekt.dateien["pizza.json"], undefined);
  // Wechseln, Duplizieren, Löschen, Papierkorb
  const kugel = P.aktiv.id;
  P.setzeInhalt("unbenannt-2.pizza", "Bote.sage((1));");
  const dup = await P.dupliziere();
  assert.equal(dup.name, "Kugel-kopie");
  assert.equal(P.istGeaendert("unbenannt-2.pizza"), true, "Kopie ist eine eigene, geänderte Fassung");
  await P.wechsle(kugel);
  assert.equal(P.aktiv.name, "Kugel");
  await P.loesche();
  assert.notEqual(P.aktiv.id, kugel);
  assert.equal(P.papierkorb()[0].id, kugel);
  assert.ok(!P.liste().some((p) => p.id === kugel));
  await P.wiederherstellen(kugel);
  assert.equal(P.aktiv.id, kugel);
  assert.equal(P.papierkorb().length, 0);
  // Reload: gleiche Ablage → letztes aktives Projekt, Dateien und Tabs
  await P.speichern();
  const speicher2 = lsAttrappe({ "pizza.projekt": kugel });
  const P2 = await erstelleProjekte({ speicher: speicher2, willkommen: "", ablage, kanal: null });
  assert.equal(P2.aktiv.id, kugel);
  assert.deepEqual(P2.pfade(), ["unbenannt-2.pizza"]);
  // Schlüssel für einen neuen Link: vor dem Senden gespeichert, bis setzeTeilen ihn übernimmt (auch für ein nicht aktives Projekt)
  {
    const S = "s".repeat(43), offen = async () => (await ablage.ladeProjekte()).find((p) => p.id === kugel).teilenSchluessel;
    assert.equal(await P2.schluesselFuerNeuenLink(() => S), S);
    assert.equal(await offen(), S, "liegt schon in der Ablage");
    assert.equal(await P2.schluesselFuerNeuenLink(() => "t".repeat(43)), S, "zweiter Versuch: derselbe");
    await P2.setzeTeilen({ id: "Ab3dEf7hIj9k", version: 3, schluessel: "u".repeat(43) });
    assert.equal(await offen(), S, "neue Version eines anderen Links lässt ihn stehen");
    await P2.wechsle(P2.liste().find((p) => p.id !== kugel).id);
    await P2.setzeTeilen({ id: "Ab3dEf7hIj9k", version: 1, schluessel: S }, kugel);
    assert.equal(await offen(), undefined);
    await P2.setzeTeilen(null, kugel);
    await P2.wechsle(kugel);
  }
  // Löschen des letzten sichtbaren Projekts legt ein neues an
  for (const p of P2.liste()) { if (p.id !== P2.aktiv.id) await P2.wechsle(p.id); await P2.loesche(); }
  assert.equal(P2.liste().length, 1);
  assert.match(P2.aktiv.name, /^unbenannt/);
  // Quelle finden (Beispiel-Kopie)
  await P2.neu({ name: "hallo-welt", dateien: { "hallo-welt.pizza": "H" }, quelle: "beispiel:hallo-welt.pizza" });
  assert.equal(P2.findeQuelle("beispiel:hallo-welt.pizza").name, "hallo-welt");
  assert.equal(P2.unveraendert(), true);
  P2.setzeInhalt("hallo-welt.pizza", "H2");
  assert.equal(P2.unveraendert(), false);
}
{
  // Migration beim ersten Start: pizza.tabs wird erst nach dem Schreiben entfernt – bei Speicher-Ablage gar nicht
  const ls = lsAttrappe({ "pizza.tabs": JSON.stringify(alt) });
  const P = await erstelleProjekte({ speicher: ls, willkommen: "", ablage: speicherAblage(), kanal: null });
  assert.equal(P.aktiv.name, "Mein Code");
  assert.equal(P.liste().length, 3);
  assert.equal(P.papierkorb().length, 1);
  assert.ok(ls.daten.has("pizza.tabs"), "ohne dauerhafte Ablage bleibt pizza.tabs");
  const dauer = speicherAblage(); dauer.dauerhaft = true;
  const ls2 = lsAttrappe({ "pizza.tabs": JSON.stringify(alt) });
  await erstelleProjekte({ speicher: ls2, willkommen: "", ablage: dauer, kanal: null });
  assert.ok(!ls2.daten.has("pizza.tabs"), "nach erfolgreichem Schreiben entfernt");
  // Schreibfehler → pizza.tabs bleibt
  const kaputt = speicherAblage(); kaputt.dauerhaft = true; kaputt.schreibeProjekte = async () => { throw new Error("voll"); };
  const ls3 = lsAttrappe({ "pizza.tabs": JSON.stringify(alt) });
  const P3 = await erstelleProjekte({ speicher: ls3, willkommen: "", ablage: kaputt, kanal: null });
  assert.ok(ls3.daten.has("pizza.tabs"));
  assert.equal(P3.aktiv.name, "Mein Code", "trotzdem nutzbar (im Speicher)");
}
/** Projektverwaltung mit einem frischen Projekt aus `dateien`. */
async function mitDateien(dateien, extra = {}) {
  const ablage = speicherAblage();
  const P = await erstelleProjekte({ speicher: lsAttrappe(), willkommen: "", ablage, kanal: null });
  await P.neu({ name: "x", dateien, ...extra });
  return { P, ablage, gespeichert: async () => Object.fromEntries((await ablage.ladeDateien(P.aktiv.id)).map((d) => [d.pfad, d.inhalt])) };
}
{
  // Ordner in seinen Elternordner umbenennen: Ziele, die selbst noch wegziehen, werden nicht überschrieben (beide Reihenfolgen)
  const innen = ["a/b/b/x.pizza", "INNEN"], aussen = ["a/b/x.pizza", "AUSSEN"];
  for (const reihenfolge of [[innen, aussen], [aussen, innen]]) {
    const { P, gespeichert } = await mitDateien({ "hauptgang.pizza": "H", ...Object.fromEntries(reihenfolge) });
    P.setzeTabs({ offen: ["a/b/b/x.pizza", "a/b/x.pizza"], aktiv: "a/b/x.pizza", angeheftet: ["a/b/b/x.pizza"] });
    P.setzeHauptdatei("a/b/b/x.pizza");
    assert.equal(P.verschiebe("a/b", "a"), null);
    const soll = { "hauptgang.pizza": "H", "a/b/x.pizza": "INNEN", "a/x.pizza": "AUSSEN" };
    assert.deepEqual(P.alleInhalte(), soll);
    assert.deepEqual([P.aktiv.offen, P.aktiv.aktiv, P.aktiv.angeheftet, P.aktiv.hauptdatei], [["a/b/x.pizza", "a/x.pizza"], "a/x.pizza", ["a/b/x.pizza"], "a/b/x.pizza"]);
    await P.speichern();
    assert.deepEqual(await gespeichert(), soll);
  }
}
{
  // Ersatz für die Hauptdatei: hauptgang.pizza zuerst, nie aus pruefung/
  let { P } = await mitDateien({ "hauptgang.pizza": "", "pruefung/t.pizza": "", "spiel.pizza": "" });
  assert.equal(P.loescheDatei("hauptgang.pizza"), null);
  assert.equal(P.aktiv.hauptdatei, "spiel.pizza");
  assert.match(P.setzeHauptdatei("pruefung/t.pizza"), /pruefung\//);
  ({ P } = await mitDateien({ "start.pizza": "", "a.pizza": "", "hauptgang.pizza": "", "pizza.json": '{"pizza":1,"hauptdatei":"start.pizza"}' }));
  assert.equal(P.aktiv.hauptdatei, "start.pizza");
  P.loescheDatei("start.pizza");
  assert.equal(P.aktiv.hauptdatei, "hauptgang.pizza");
  assert.equal(JSON.parse(P.inhalt("pizza.json")).hauptdatei, "hauptgang.pizza");
  assert.equal((await mitDateien({ "pruefung/a.pizza": "", "z.pizza": "" })).P.aktiv.hauptdatei, "z.pizza");
  // Hauptdatei in .txt umbenennen: eine andere übernimmt – ohne eine andere bleibt alles, wie es war
  ({ P } = await mitDateien({ "w.pizza": "W", "a.pizza": "A" }, { hauptdatei: "w.pizza" }));
  assert.equal(P.verschiebe("w.pizza", "notiz.txt"), null);
  assert.equal(P.aktiv.hauptdatei, "a.pizza");
  assert.match(P.verschiebe("a.pizza", "b.txt"), /einzige mögliche Hauptdatei/);
  assert.deepEqual(P.pfade(), ["a.pizza", "notiz.txt"]);
}
{
  // Unverändert gegenüber der Quelle: Strg+S (basis = inhalt) oder eine weitere Datei ändern daran nichts (§3.3)
  const { P } = await mitDateien({ "h.pizza": "H" }, { quelle: "beispiel:h" });
  const id = P.aktiv.id;
  P.setzeInhalt("h.pizza", "// kaputt");
  P.setzeInhalt("h.pizza", "H");
  assert.equal(P.unveraendert(), true, "zurückgetippt = unverändert");
  P.setzeInhalt("h.pizza", "// kaputt");
  await P.sichern("h.pizza");
  assert.equal(P.istGeaendert("h.pizza"), false, "kein „geändert“-Punkt");
  assert.equal(P.unveraendert(), false);
  await P.neu({ name: "y", dateien: { "h.pizza": "H" }, quelle: "beispiel:y" });
  assert.equal(await P.istUnveraendert(id), false, "auch für ein nicht aktives Projekt");
  P.neueDatei("b.pizza");
  assert.equal(P.unveraendert(), false, "weitere Datei");
  await P.ersetzeDateien({ "h.pizza": "V2" });
  assert.equal(P.unveraendert(), true, "neue Version der Quelle geladen");
}
{
  // ZIP: alle Dateien samt pruefung/, Hauptdatei bleibt nach Export und Import dieselbe
  const { zipDateien, importiereZip } = await import("../src/projektmenue.js");
  const { schreibeZip } = await import("../src/zip.js");
  const { P } = await mitDateien({ "start.pizza": "S", "pizza.json": '{"pizza":1,"name":"g"}' });
  P.neueDatei("a.pizza", "A");
  P.neueDatei("pruefung/fall.txt", "wichtig\r\n");
  const z = zipDateien(P);
  assert.equal(z.hinweis, null);
  assert.equal(z.dateien["pruefung/fall.txt"], "wichtig\n");
  assert.equal(P.sammlung({ mitProjektdatei: true }).projekt.dateien["pruefung/fall.txt"], undefined, "Lauf und Teilen ohne pruefung/");
  const r = await importiereZip(schreibeZip(z.dateien, { ordner: "g" }), "g.zip");
  assert.equal(r.hauptdatei, "start.pizza");
  assert.deepEqual(Object.keys(r.dateien).sort(), ["a.pizza", "pizza.json", "pruefung/fall.txt", "start.pizza"]);
  // Genau 200 Dateien: die erzeugte pizza.json wäre die 201. – sie entfällt, das ZIP bleibt importierbar
  const hundert = { "hauptgang.pizza": "" };
  for (let i = 0; i < 199; i++) hundert["t" + i + ".txt"] = "x";
  const voll = zipDateien((await mitDateien(hundert)).P);
  assert.equal(Object.keys(voll.dateien).length, 200);
  assert.equal(voll.hinweis, null);
  assert.equal(Object.keys((await importiereZip(schreibeZip(voll.dateien, { ordner: "v" }), "v.zip")).dateien).length, 200);
  const { "hauptgang.pizza": h, ...rest } = hundert;
  assert.match(zipDateien((await mitDateien({ ...rest, "b.pizza": h, "a.pizza": "" }, { hauptdatei: "b.pizza" })).P).hinweis || "", /„b\.pizza“/);
}

// ---------- Schreibfehler: nichts geht verloren, alles wird nachgeholt ----------
/** Speicher-Ablage, deren Schreiben sich abschalten lässt (voller Browser-Speicher). */
function brechbar() {
  const a = speicherAblage(); a.dauerhaft = true;
  const o = a.schreibeProjekte.bind(a);
  a.voll = false;
  a.schreibeProjekte = async (...x) => { if (a.voll) throw new Error("Quota"); return o(...x); };
  a.inhalte = async (id) => Object.fromEntries((await a.ladeDateien(id)).map((d) => [d.pfad, d.inhalt]));
  return a;
}
{
  // Migration bei vollem Speicher: Inhalte bleiben nutzbar, der nächste Start migriert erneut
  const a = brechbar(); a.voll = true;
  const ls = lsAttrappe({ "pizza.tabs": JSON.stringify({ aktiv: 2, tabs: [{ id: 1, name: "a.pizza", text: "A" }, { id: 2, name: "b.pizza", text: "WICHTIG" }] }) });
  const P = await erstelleProjekte({ speicher: ls, willkommen: "W", ablage: a, kanal: null });
  assert.deepEqual(P.alleInhalte(), { "b.pizza": "WICHTIG" });
  const meldungen = [];
  P.an("meldung", (m) => meldungen.push(m.text));
  assert.equal(meldungen.length, 1, "Meldung aus dem Start kommt an, sobald jemand zuhört");
  assert.match(meldungen[0], /fehlgeschlagen \(Quota\)/);
  assert.equal(P.gesichert, false);
  await P.wechsle(P.liste().find((p) => p.name === "a").id);
  assert.deepEqual(P.alleInhalte(), { "a.pizza": "A" }, "auch die anderen migrierten Projekte sind da");
  assert.equal(meldungen.length, 1, "nicht bei jedem Versuch eine Meldung");
  assert.equal((await a.ladeProjekte()).length, 0, "kein Datensatz ohne Dateien");
  a.voll = false;
  const P2 = await erstelleProjekte({ speicher: ls, willkommen: "W", ablage: a, kanal: null });
  assert.deepEqual(P2.liste().map((p) => p.name).sort(), ["a", "b"]);
  assert.deepEqual(P2.alleInhalte(), { "b.pizza": "WICHTIG" });
  assert.ok(!ls.daten.has("pizza.tabs"));
}
{
  // Dieselbe Sitzung holt die Migration nach; ein neues Projekt behält seine Dateien
  const a = brechbar(); a.voll = true;
  const ls = lsAttrappe({ "pizza.tabs": JSON.stringify({ aktiv: 1, tabs: [{ id: 1, name: "a.pizza", text: "A" }] }) });
  const P = await erstelleProjekte({ speicher: ls, willkommen: "", ablage: a, kanal: null });
  await P.neu({ name: "zip", dateien: { "hauptgang.pizza": "Code", "a.txt": "A" } });
  assert.deepEqual(P.alleInhalte(), { "hauptgang.pizza": "Code", "a.txt": "A" });
  assert.equal(P.gesichert, false, "der Import darf keinen Erfolg melden");
  a.voll = false;
  await P.speichern();
  assert.equal(P.gesichert, true);
  assert.deepEqual((await a.ladeProjekte()).map((p) => p.name).sort(), ["a", "zip"]);
  assert.deepEqual(await a.inhalte(P.aktiv.id), { "hauptgang.pizza": "Code", "a.txt": "A" });
  assert.ok(!ls.daten.has("pizza.tabs"));
}
{
  // Eine nicht gespeicherte Änderung kommt mit dem nächsten Speichern nach; ein Umbenennen geschieht ganz oder gar nicht
  const a = brechbar();
  const P = await erstelleProjekte({ speicher: lsAttrappe(), willkommen: "", ablage: a, kanal: null });
  await P.neu({ name: "x", dateien: { "a.pizza": "alt a", "b.pizza": "alt b" } });
  const id = P.aktiv.id;
  P.setzeInhalt("a.pizza", "NEU a");
  a.voll = true; await P.speichern(); a.voll = false;
  P.setzeInhalt("b.pizza", "NEU b"); await P.speichern();
  assert.deepEqual(await a.inhalte(id), { "a.pizza": "NEU a", "b.pizza": "NEU b" });
  a.voll = true;
  P.verschiebe("a.pizza", "c.pizza"); await P.speichern();
  assert.equal((await a.inhalte(id))["a.pizza"], "NEU a", "der alte Name bleibt, bis der neue steht");
  await P.neu({ name: "y" });   // Projekt wechseln, solange es nicht gespeichert ist
  a.voll = false;
  await P.wechsle(id);
  assert.deepEqual(P.pfade(), ["b.pizza", "c.pizza"]);
  assert.deepEqual(await a.inhalte(id), { "b.pizza": "NEU b", "c.pizza": "NEU a" });
}
{
  // Ununterbrochenes Tippen schiebt das Speichern nicht beliebig hinaus
  const echt = globalThis.setTimeout, jetzt = Date.now;
  const fristen = [];
  let uhr = 1_000_000;
  const { P } = await mitDateien({ "a.pizza": "" });
  try {
    globalThis.setTimeout = (fn, ms) => { fristen.push(ms); return 0; };
    Date.now = () => uhr;
    for (let i = 0; i < 8; i++) { P.setzeInhalt("a.pizza", "x" + i); uhr += 300; }
  } finally { globalThis.setTimeout = echt; Date.now = jetzt; }
  assert.deepEqual(fristen, [400, 400, 400, 400, 400, 400, 200, 0]);
  await P.speichern();
}

// ---------- Zwei Fenster (BroadcastChannel) ----------
{
  const zweiFenster = async (dateien) => {
    const ablage = speicherAblage();
    const kanaele = [];
    const neuerKanal = () => { const k = { postMessage(d) { for (const x of kanaele) if (x !== k && x.onmessage) laeuft.push(x.onmessage({ data: structuredClone(d) })); } }; kanaele.push(k); return k; };
    const laeuft = [];
    const ruhe = async () => { while (laeuft.length) await laeuft.shift(); };
    const A = await erstelleProjekte({ speicher: lsAttrappe(), willkommen: "", ablage, kanal: neuerKanal() });
    await A.neu({ name: "x", dateien });
    const B = await erstelleProjekte({ speicher: lsAttrappe({ "pizza.projekt": A.aktiv.id }), willkommen: "", ablage, kanal: neuerKanal() });
    await B.wechsle(A.aktiv.id);
    return { A, B, ablage, ruhe, rec: async () => (await ablage.ladeProjekte()).find((p) => p.id === A.aktiv.id) };
  };
  const teilen = { id: "Ab3dEf7hIj9k", version: 1, schluessel: "A".repeat(43) };
  {
    // Der Bearbeitungsschlüssel und die Argumente aus A überleben das Tippen in B – auch ohne Nachricht (Wettlauf)
    for (const mitNachricht of [true, false]) {
      const { A, B, ruhe, rec } = await zweiFenster({ "w.pizza": "W" });
      const felder = [];
      B.an("felder", () => felder.push(B.aktiv.args));
      A.setzeArgs("fuenf");
      const s = A.setzeTeilen(teilen);
      if (mitNachricht) { await s; await ruhe(); assert.deepEqual(B.aktiv.teilen, teilen); assert.deepEqual(felder, ["fuenf"]); }
      B.setzeInhalt("w.pizza", "neu"); await B.speichern(); await s;
      assert.deepEqual((await rec()).teilen, teilen, "mitNachricht: " + mitNachricht);
      assert.equal((await rec()).args, "fuenf");
      // Was B selbst ändert, gilt
      B.setzeArgs("sechs"); await B.speichern(); await ruhe();
      assert.equal((await rec()).args, "sechs");
      assert.equal(A.aktiv.args, "sechs");
    }
  }
  {
    // B speichert, während es wegen einer Nachricht aus A liest: Der eigene neue Text wird nicht durch den gelesenen alten ersetzt
    const { A, B, ablage, ruhe } = await zweiFenster({ "w.pizza": "alt" });
    const lade = ablage.ladeDateien.bind(ablage);
    let einmal = true;
    ablage.ladeDateien = async (id) => {
      const r = await lade(id);
      if (einmal) { einmal = false; B.setzeInhalt("w.pizza", "B"); B.setzeArgs("b"); await B.speichern(); }
      return r;
    };
    await A.sichern("w.pizza"); await ruhe();
    assert.deepEqual([B.inhalt("w.pizza"), B.aktiv.args], ["B", "b"]);
  }
  {
    // A speichert zweimal, bevor B die erste Nachricht liest: Die neue Hauptdatei kommt an, B schreibt keine alte zurück
    const { A, B, ablage, ruhe, rec } = await zweiFenster({ "w.pizza": "alt" });
    let los;
    const tor = new Promise((ok) => { los = ok; });
    const { ladeProjekte, ladeDateien } = ablage;
    ablage.ladeProjekte = async () => { await tor; return ladeProjekte(); };
    ablage.ladeDateien = async (id) => { await tor; return ladeDateien(id); };
    A.setzeInhalt("w.pizza", "A"); await A.speichern();
    A.neueDatei("n.pizza", "N"); A.setzeHauptdatei("n.pizza"); await A.speichern();
    los(); await ruhe();
    assert.deepEqual([B.pfade(), B.inhalt("w.pizza"), B.aktiv.hauptdatei], [["n.pizza", "w.pizza"], "A", "n.pizza"]);
    B.setzeInhalt("w.pizza", "B"); await B.speichern();
    assert.equal((await rec()).hauptdatei, "n.pizza");
  }
  {
    // A benennt die in B offene Hauptdatei um: B nimmt Tab, Hauptdatei und ungespeicherten Text mit
    const { A, B, ablage, ruhe } = await zweiFenster({ "w.pizza": "orig", "zwei.pizza": "" });
    let um = null;
    B.an("dateien", (d) => { um = d && d.umbenannt; });
    assert.equal(A.setzeHauptdatei("w.pizza"), null);
    A.verschiebe("w.pizza", "s.pizza"); A.verschiebe("s.pizza", "start.pizza");
    B.setzeTabs({ offen: ["w.pizza"], aktiv: "w.pizza" });
    B.setzeInhalt("w.pizza", "in B getippt");
    await A.speichern(); await ruhe();
    assert.deepEqual(um, { "w.pizza": "start.pizza" });
    assert.deepEqual([B.pfade(), B.aktiv.hauptdatei, B.aktiv.offen, B.aktiv.aktiv], [["start.pizza", "zwei.pizza"], "start.pizza", ["start.pizza"], "start.pizza"]);
    await B.speichern(); await ruhe();
    assert.deepEqual(Object.fromEntries((await ablage.ladeDateien(B.aktiv.id)).map((d) => [d.pfad, d.inhalt])), { "start.pizza": "in B getippt", "zwei.pizza": "" });
    assert.equal(A.inhalt("start.pizza"), "in B getippt");
    // Löschen in A: kein Geister-Tab in B
    B.setzeTabs({ offen: ["zwei.pizza", "start.pizza"], aktiv: "zwei.pizza" }); await B.speichern(); await ruhe();
    A.loescheDatei("zwei.pizza"); await A.speichern(); await ruhe();
    assert.deepEqual([B.pfade(), B.aktiv.offen, B.aktiv.aktiv], [["start.pizza"], ["start.pizza"], "start.pizza"]);
  }
}
{
  // Teigling-Cache: LRU bis 128 MiB
  const a = speicherAblage();
  const mb40 = new Uint8Array(40 * MIB);
  for (const k of ["a", "b", "c"]) await a.teiglingLege(k, mb40);
  assert.ok(await a.teiglingHole("a"), "a frisch benutzt");
  await a.teiglingLege("d", mb40);
  assert.equal(await a.teiglingHole("b"), null, "ältester (b) verdrängt");
  assert.ok(await a.teiglingHole("d"));
  assert.ok(TEIGLING_GRENZE === 128 * MIB);
}

// ---------- Bilder ----------
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 4, 0, 0, 0, 2, 0, 8, 6, 0, 0, 0]);
assert.deepEqual(bildInfo(png), { art: "png", breite: 1024, hoehe: 512 });
const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 30, 0, 40, 3, 1, 0x22, 0]);
assert.deepEqual(bildInfo(jpg), { art: "jpeg", breite: 40, hoehe: 30 });
assert.equal(bildInfo(new Uint8Array([1, 2, 3])), null);
assert.equal(pruefeBild("a.png", png).ok, true);
assert.equal(pruefeBild("a.jpg", png).fehler, "a.jpg ist kein lesbares Bild (PNG oder JPEG).");
const riesig = png.slice(); riesig[18] = 0x09; riesig[19] = 0x60; // 2400
assert.equal(pruefeBild("r.png", riesig).fehler, "r.png ist zu groß (2400 × 512) – höchstens 2048 × 2048 Pixel.");
assert.match(dataUrl(png), /^data:image\/png;base64,iVBORw0KGgo/);
// Vorbacker (PD1) mit der echten Hülle und teigling.wasm aus site/js/herd/
{
  const { createRequire } = await import("node:module");
  const fs = await import("node:fs");
  const zlib = await import("node:zlib");
  const require = createRequire(import.meta.url);
  const PV = require("../../site/js/herd/teigling.js");
  const wasm = fs.readFileSync(new URL("../../site/js/herd/teigling.wasm", import.meta.url));
  const ablage = speicherAblage();
  const vb = erstelleVorbacker({ ablage, huelle: PV, wasm });
  assert.equal(vb.verfuegbar, true);
  assert.ok((await vb.modul()) instanceof WebAssembly.Module);
  const echt = pngBauen(3, 2, zlib);
  const r = await vb.vorbacke("bilder/a.png", echt);
  assert.equal(r.ok, true, r.fehler || r.grund);
  assert.equal(r.kopf.breite, 3);
  assert.equal(r.kopf.stufen, 2);
  assert.match(r.schluessel, /^[0-9a-f]{64}\/teigling\/1$/);
  assert.deepEqual(await ablage.teiglingHole(r.schluessel), r.teigling, "im Cache");
  const r2 = await vb.vorbacke("b.png", echt);
  assert.deepEqual(r2.teigling, r.teigling, "aus dem Cache (gleiche Bytes)");
  // Kopf ok, Inhalt kaputt → Fehler-Teigling → Meldung wie zur Laufzeit
  assert.equal((await vb.vorbacke("k.png", png)).fehler, "k.png ist kein lesbares Bild (PNG oder JPEG).");
  assert.match((await vb.vorbacke("a.png", new Uint8Array([0]))).fehler, /kein lesbares Bild/);
  // Für den Lauf braucht ein Bild keinen Teigling mehr (K-223): Der Kern dekodiert die Datei selbst
  assert.deepEqual(await vb.teiglingeFuer({ "a.png": echt, "k.png": png }), {});
  assert.ok(await vb.teigmenge({ "a.png": r.teigling }) > 0);
  // ohne Hülle/Wasm (Node ohne DOM): klare Absage statt Absturz
  assert.match((await erstelleVorbacker({ url: null }).vorbacke("a.png", echt)).grund, /Vorbacker/);
  // Modelle (H-K16): Signatur, Vorbacken mit Nachbardateien (.gltf), Cache-Schlüssel modell/1.2, Meldungen wie zur Laufzeit
  const tm = (n) => new Uint8Array(fs.readFileSync(new URL("../../herd/teigling/testmodelle/" + n, import.meta.url)));
  const wuerfel = tm("wuerfel.glb"), gltf = tm("textur.gltf");
  assert.deepEqual(modellInfo(wuerfel), { art: "glb" });
  assert.deepEqual(modellInfo(gltf), { art: "gltf" });
  assert.equal(modellInfo(png), null);
  assert.equal(pruefeModell("m/a.glb", wuerfel).ok, true);
  assert.equal(pruefeModell("m/a.gltf", wuerfel).fehler, "m/a.gltf ist kein lesbares Modell (glTF 2.0).");
  assert.equal(modellFehlerText("x.glb", null), "x.glb ist kein lesbares Modell (glTF 2.0).");
  const m1 = await vb.vorbackeModell("m/w.glb", { "m/w.glb": wuerfel });
  assert.equal(m1.ok, true, m1.fehler || m1.grund);
  assert.deepEqual([m1.kopf.ecken, m1.kopf.dreiecke, m1.kopf.knoten, m1.kopf.bilder], [24, 12, 1, 0]);
  assert.match(m1.schluessel, /^[0-9a-f]{64}\/modell\/1\.2$/);
  assert.deepEqual(await ablage.teiglingHole(m1.schluessel), m1.teig, "Modellteig im Cache");
  const sammlungT = { "m/textur.gltf": gltf, "m/textur.bin": tm("textur.bin") };
  for (const b of ["farbe", "normale", "mr", "oc", "leucht"]) sammlungT["m/bilder/" + b + ".png"] = tm("bilder/" + b + ".png");
  const m2 = await vb.vorbackeModell("m/textur.gltf", sammlungT);
  assert.equal(m2.ok, true, m2.fehler || m2.grund);
  assert.equal(m2.kopf.bilder, 4);
  const ohneBin = { ...sammlungT };
  delete ohneBin["m/textur.bin"];
  const m3 = await vb.vorbackeModell("m/textur.gltf", ohneBin);
  assert.deepEqual([m3.ok, m3.code, m3.fehler], [false, 5, "m/textur.gltf braucht die Datei textur.bin – die liegt nicht in der Kiste."]);
  // Export aus einem 3D-Programm: Der Import schreibt „Szene.gltf“, „Szene_Daten.bin“ klein und sagt es; das Modell findet sie trotzdem
  {
    const { bereiteDateienVor } = await import("../src/dateibaum.js");
    const text = Buffer.from(gltf).toString("utf8");
    const gross = new TextEncoder().encode(text.replace('"textur.bin"', '"Textur_Daten.bin"').replaceAll('"bilder/', '"Bilder/'));
    assert.notEqual(gross.length, gltf.length, "Testannahme: URI ersetzt");
    const r = await bereiteDateienVor([new File([gross], "Szene.gltf"), new File([tm("textur.bin")], "Textur_Daten.bin"), new File(["x"], "klein.txt")], { ordner: "m" });
    assert.deepEqual(r.neu.map((x) => x.pfad), ["m/szene.gltf", "m/textur_daten.bin", "m/klein.txt"]);
    assert.deepEqual([r.meldungen, r.umbenannt], [[], ["„Szene.gltf“ heißt jetzt „m/szene.gltf“.", "„Textur_Daten.bin“ heißt jetzt „m/textur_daten.bin“."]]);
    const s = { ...ohneBin, ...Object.fromEntries(r.neu.map((x) => [x.pfad, x.inhalt])) };
    const mg = await vb.vorbackeModell("m/szene.gltf", s);
    assert.equal(mg.ok, true, mg.fehler || mg.grund);
  }
  const m4 = await vb.vorbackeModell("m/d.glb", { "m/d.glb": tm("fehler-draco.glb") });
  assert.equal(m4.fehler, "m/d.glb braucht die Erweiterung KHR_draco_mesh_compression – die kann der Herd nicht.");
  const tt = await vb.teiglingeFuer({ "a.png": echt, "m/textur.gltf": gltf }, sammlungT);
  assert.deepEqual(Object.keys(tt).sort(), ["a.png", "m/textur.gltf"]);
  assert.deepEqual(tt["m/textur.gltf"], m2.teig);
  // Modellteig ohne die 4 Längenfelder seiner eingebetteten Bilder (sie zählen je Quelle einzeln, PROJEKTE §5.10)
  assert.equal(await vb.teigmenge(tt), tt["a.png"].length + m2.teig.length - 4 * 4);
  // Klänge (H-K19a): Signatur, Vorbacken zum Klangteig, Cache-Schlüssel klang/1, Meldungen wie zur Laufzeit, Klangmenge
  const tk = (n) => new Uint8Array(fs.readFileSync(new URL("../../herd/teigling/testklaenge/" + n, import.meta.url)));
  const wav = tk("ton-mono.wav"), flac = tk("akkord-stereo.flac");
  assert.deepEqual(klangInfo(wav), { art: "wav" });
  assert.deepEqual(klangInfo(flac), { art: "flac" });
  assert.equal(klangInfo(png), null);
  assert.equal(pruefeKlang("k/a.flac", flac).ok, true);
  assert.equal(pruefeKlang("k/a.flac", wav).fehler, "k/a.flac ist kein lesbarer Klang (WAV, FLAC oder OGG).");
  assert.equal(klangFehlerText("x.wav", null), "x.wav ist kein lesbarer Klang (WAV, FLAC oder OGG).");
  // OGG Vorbis (H-K19b): Signatur „OggS“, vorgebacken mit Flag Vorbis; Opus im OGG → Fehler-Klangteig mit Text
  const ogg = tk("vorbis-stereo-44100.ogg");
  assert.deepEqual(klangInfo(ogg), { art: "ogg" });
  assert.equal(pruefeKlang("k/a.ogg", ogg).ok, true);
  assert.equal(pruefeKlang("k/a.ogg", flac).ok, false);
  const ko = await vb.vorbackeKlang("k/a.ogg", ogg);
  assert.equal(ko.ok, true, ko.fehler || ko.grund);
  assert.deepEqual([ko.kopf.rate, ko.kopf.kanaele, ko.kopf.frames, ko.kopf.vorbis], [44100, 2, 17640, true]);
  assert.equal((await vb.vorbackeKlang("k/o.ogg", tk("fehler-opus.ogg"))).fehler,
    "k/o.ogg ist ein OGG in einem Format, das der Herd nicht kann (nur Vorbis I mit Floor 1, kein Opus).");
  const k1 = await vb.vorbackeKlang("k/a.flac", flac);
  assert.equal(k1.ok, true, k1.fehler || k1.grund);
  assert.deepEqual([k1.kopf.rate, k1.kopf.kanaele, k1.kopf.frames], [44100, 2, 11025]);
  assert.match(k1.schluessel, /^[0-9a-f]{64}\/klang\/1$/);
  assert.deepEqual(await ablage.teiglingHole(k1.schluessel), k1.teig, "Klangteig im Cache");
  assert.deepEqual((await vb.vorbackeKlang("k/a.flac", flac)).teig, k1.teig, "aus dem Cache");
  const k2 = await vb.vorbackeKlang("k/c.wav", tk("fehler-kanaele.wav"));
  assert.equal(k2.fehler, "k/c.wav hat 6 Kanäle – höchstens 2 (Mono oder Stereo).");
  const tkl = await vb.teiglingeFuer({ "k/a.flac": flac, "k/b.wav": wav, "a.png": echt });
  assert.deepEqual(Object.keys(tkl).sort(), ["a.png", "k/a.flac", "k/b.wav"]);
  assert.equal(await vb.klangmenge([tkl["k/a.flac"], tkl["k/b.wav"]]), tkl["k/a.flac"].length + tkl["k/b.wav"].length);
}

// Lader-Anbindung (PA1): mit dem echten Interpreter als globalThis.PizzaLang nehmen pruefePfad/ausDateien/ladePruefung den Lader
{
  const { createRequire } = await import("node:module");
  globalThis.PizzaLang = createRequire(import.meta.url)("../../site/js/pizza.js");
  const { laderVorhanden, ladePruefung } = await import("../src/projekt.js");
  assert.equal(laderVorhanden(), true);
  assert.equal(pruefePfad("welt/tisch.pizza"), null);
  assert.match(pruefePfad("Groß.pizza"), /^"Groß\.pizza" ist kein gültiger Dateipfad \(nur a–z, 0–9, -, _, \. und \/\): Erlaubt sind nur/);
  assert.match(pruefePfad("a//b.pizza"), /kein gültiger Dateipfad.*leeres Stück/);
  assert.match(pruefePfad("a.exe"), /Dateiart/);
  assert.deepEqual(ausDateien({ "x.pizza": "" }), { name: "x", hauptdatei: "x.pizza", args: [] });
  // Mit dem Lader ist die abweichende Hauptdatei ein Fehler (hauptgang.pizza fehlt) – pizza.json bekommt sie trotzdem
  assert.equal(JSON.parse(mitProjektdatei({ name: "g", hauptdatei: "start.pizza" }, { "start.pizza": "S", "a.pizza": "A", "pizza.json": '{"pizza":1}' })["pizza.json"]).hauptdatei, "start.pizza");
  assert.match(ausDateien({ "pizza.json": "{" }).fehler, /pizza\.json ist ungültig: kein gültiges JSON/);
  const f = ladePruefung({ dateien: { "h.pizza": 'bestellt "fehlt.pizza";\nBote.sage((1));', "b.pizza": "" }, hauptdatei: "h.pizza" });
  assert.equal(f.code, "P0015");
  assert.equal(f.datei, "h.pizza");
  assert.equal(f.zeile, 1);
  assert.equal(ladePruefung({ dateien: { "h.pizza": 'bestellt "b.pizza";', "b.pizza": "" }, hauptdatei: "h.pizza" }), null);
  delete globalThis.PizzaLang;
}
console.log("projekte ok");

/** Gültiges RGBA-PNG b×h (zlib aus Node) – keine Binärdateien im Repo. */
function pngBauen(b, h, zlib) {
  const crc = (buf) => { let c = ~0; for (const x of buf) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return ~c >>> 0; };
  const block = (typ, daten) => {
    const t = Buffer.from(typ, "ascii");
    const l = Buffer.alloc(4); l.writeUInt32BE(daten.length);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, daten])));
    return Buffer.concat([l, t, daten, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(b, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const roh = Buffer.alloc(h * (1 + 4 * b));
  for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) roh.set([200, 50 * x, 30 * y, 255], y * (1 + 4 * b) + 1 + 4 * x);
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), block("IHDR", ihdr), block("IDAT", zlib.deflateSync(roh)), block("IEND", Buffer.alloc(0))]));
}


