// Unit-Tests der Theke-Render-Engine (site/js/theke/theke.js) mit jsdom.
//   cd tests/theke && npm install && node run.js
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const THEKE = path.resolve(__dirname, "..", "..", "site", "js", "theke", "theke.js");

/** Frische Umgebung: eigenes Modul (Registry!) + eigenes DOM, Warnungen werden gesammelt. */
function umgebung(optionen = {}) {
  delete require.cache[THEKE];
  const PizzaTheke = require(THEKE);
  const dom = new JSDOM("<!doctype html><div id=c></div>");
  const doc = dom.window.document;
  const container = doc.getElementById("c");
  const ereignisse = [];
  const warnungen = [];
  const warnAlt = console.warn;
  console.warn = (...a) => warnungen.push(a.map(String).join(" "));
  const t = PizzaTheke.erzeuge(container, { sende: (e) => ereignisse.push(e), ...optionen });
  const ende = () => { console.warn = warnAlt; };
  const $ = (id) => container.querySelector(`[data-theke-id="${id}"]`);
  return { PizzaTheke, dom, win: dom.window, doc, container, t, ereignisse, warnungen, ende, $ };
}
function mitUmgebung(fn, optionen) {
  return () => { const u = umgebung(optionen); try { return fn(u); } finally { u.ende(); } };
}
const BAUM = {
  v: 1, op: "baum",
  wurzel: { id: "z4", art: "stapel", kinder: [
    { id: "z1", art: "schild", text: "Noch nichts bestellt." },
    { id: "z2", art: "eingabe", platzhalter: "Wie viele Pizzen?" },
    { id: "z3", art: "knopf", text: "Backen!" },
    { id: "z5", art: "haken", text: "Extra Käse", an: false },
    { id: "z6", art: "reihe", kinder: [{ id: "z7", art: "schild", text: "a" }] },
  ] },
};
const klon = (x) => JSON.parse(JSON.stringify(x));

test("API-Oberfläche", mitUmgebung(({ PizzaTheke, t }) => {
  assert.equal(PizzaTheke.version, 1);
  for (const f of ["erzeuge", "registriere", "arten"]) assert.equal(typeof PizzaTheke[f], "function");
  for (const f of ["empfange", "zerstoere", "schliessen", "setzeThema"]) assert.equal(typeof t[f], "function");
  assert.deepEqual(PizzaTheke.arten().sort(), ["abschnitt", "auswahl", "dialog", "eingabe", "fortschritt", "haken", "knopf", "raster", "reihe", "reiter",
    "schild", "stapel", "tabelle", "takt", "tastatur", "ueberzug", "verweis"]);
}));

test("baum rendert alle v1-Zutaten mit echten Elementen", mitUmgebung(({ t, $ }) => {
  t.empfange(BAUM);
  assert.equal($("z4").className.includes("theke-stapel"), true);
  assert.equal($("z1").textContent, "Noch nichts bestellt.");
  assert.equal($("z2").tagName, "INPUT");
  assert.equal($("z2").placeholder, "Wie viele Pizzen?");
  assert.equal($("z2").getAttribute("aria-label"), "Wie viele Pizzen?");
  assert.equal($("z3").tagName, "BUTTON");
  assert.equal($("z3").type, "button");
  assert.equal($("z5").tagName, "LABEL");
  assert.equal($("z5").querySelector("input[type=checkbox]").checked, false);
  assert.equal($("z5").textContent, "Extra Käse");
  assert.equal($("z6").className.includes("theke-reihe"), true);
  assert.equal($("z7").parentNode, $("z6"));
}));

test("JSON-String wird ebenfalls angenommen", mitUmgebung(({ t, $ }) => {
  t.empfange(JSON.stringify(BAUM));
  assert.equal($("z3").textContent, "Backen!");
}));

test("aendere: text, aktiv, wert, an, sichtbar", mitUmgebung(({ t, $ }) => {
  t.empfange(BAUM);
  t.empfange({ v: 1, op: "aendere", aenderungen: [
    { id: "z1", text: "Macht 16,00 €" }, { id: "z3", aktiv: false }, { id: "z2", wert: "7" },
    { id: "z5", an: true }, { id: "z7", sichtbar: false },
  ] });
  assert.equal($("z1").textContent, "Macht 16,00 €");
  assert.equal($("z3").disabled, true);
  assert.equal($("z2").value, "7");
  assert.equal($("z5").querySelector("input").checked, true);
  assert.equal($("z7").hidden, true);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "z3", aktiv: true }, { id: "z7", sichtbar: true }] });
  assert.equal($("z3").disabled, false);
  assert.equal($("z7").hidden, false);
}));

test("aendere: gleicher wert lässt Eingabe (Cursor) unangetastet", mitUmgebung(({ t, $ }) => {
  t.empfange(BAUM);
  const el = $("z2");
  el.value = "123";
  let gesetzt = 0;
  const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value");
  Object.defineProperty(el, "value", { get() { return desc.get.call(this); }, set(v) { gesetzt++; desc.set.call(this, v); }, configurable: true });
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "z2", wert: "123" }] });
  assert.equal(gesetzt, 0);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "z2", wert: "1234" }] });
  assert.equal(gesetzt, 1);
}));

test("Ereignisse: klick, aenderung (Eingabe/Haken), enter", mitUmgebung(({ t, $, win, ereignisse }) => {
  t.empfange(BAUM);
  $("z3").click();
  const ein = $("z2");
  ein.value = "2";
  ein.dispatchEvent(new win.Event("input", { bubbles: true }));
  ein.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  ein.dispatchEvent(new win.KeyboardEvent("keydown", { key: "a", bubbles: true }));
  $("z5").querySelector("input").click();
  assert.deepEqual(ereignisse, [
    { typ: "klick", id: "z3" },
    { typ: "aenderung", id: "z2", wert: "2" },
    { typ: "enter", id: "z2", wert: "2" },
    { typ: "aenderung", id: "z5", wert: true },
  ]);
}));

test("deaktivierter Knopf sendet keinen klick", mitUmgebung(({ t, $, win, ereignisse }) => {
  t.empfange(BAUM);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "z3", aktiv: false }] });
  $("z3").click();
  $("z3").dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
  assert.deepEqual(ereignisse, []);
}));

test("unbekannte art → sichtbarer Platzhalter, Kinder werden trotzdem gezeigt", mitUmgebung(({ t, $, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "x", art: "leinwand", breite: 100, kinder: [{ id: "k", art: "knopf", text: "drin" }] },
    { art: "auchneu" },
  ] } });
  const p = $("x");
  assert.ok(p.classList.contains("theke-platzhalter"));
  assert.equal(p.hidden, false);
  assert.match(p.textContent, /Unbekannte Zutat „leinwand“/);
  assert.equal($("k").textContent, "drin");
  assert.ok(p.contains($("k")));
  assert.equal($("w").children.length, 2);
  assert.ok(warnungen.some((w) => /leinwand/.test(w)));
}));

test("kaputte Nachrichten werfen nie", mitUmgebung(({ t, $, warnungen }) => {
  const kaputt = [undefined, null, 42, "", "{kein json", "[]", [], {}, { op: 7 }, { op: "toString" }, { op: "__proto__" },
    { op: "explodiere" }, { op: "baum" }, { op: "baum", wurzel: 5 }, { op: "baum", wurzel: { art: "stapel", kinder: "x" } },
    { op: "aendere" }, { op: "aendere", aenderungen: [null, 5, { text: "ohne id" }, { id: "fehlt", text: "x" }] },
    { op: "fenster", titel: { a: 1 }, breite: "gross" },
    { op: "baum", wurzel: { id: "a", art: "stapel", kinder: [{ id: "a", art: "stapel" }] } },
    { op: "baum", wurzel: { id: "s", art: "schild", stil: "color:red" } },
    { op: "baum", wurzel: { id: "s", art: "schild", stil: { farbe: "lila", breite: "100px", hinterkopf: 1 } } }];
  for (const n of kaputt) assert.doesNotThrow(() => t.empfange(n));
  assert.ok(warnungen.some((w) => /Unbekannte Operation/.test(w)));
  assert.ok(warnungen.some((w) => /enthält sich selbst/.test(w)));
  // Danach funktioniert alles normal weiter
  t.empfange(BAUM);
  assert.equal($("z3").textContent, "Backen!");
}));

test("unbekannte Felder werden ignoriert (einmal gewarnt)", mitUmgebung(({ t, $, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "s", art: "schild", text: "a", glitzer: true } });
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "s", glitzer: false, text: "b" }] });
  assert.equal($("s").textContent, "b");
  assert.equal(warnungen.filter((w) => /schild\.glitzer/.test(w)).length, 1);
}));

test("höhere Protokollversion: Warnung, aber Verarbeitung", mitUmgebung(({ t, $, warnungen }) => {
  t.empfange({ v: 2, op: "baum", wurzel: { id: "s", art: "schild", text: "zukunft" } });
  assert.equal($("s").textContent, "zukunft");
  assert.ok(warnungen.some((w) => /Protokollversion 2/.test(w)));
}));

test("Stil-Whitelist → Klassen/Custom-Properties, nichts anderes", mitUmgebung(({ t, $ }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "s", art: "schild", text: "x",
    stil: { breite: 120, hoehe: "voll", abstand: 8, ausrichtung: "mitte", schrift: "gross", farbe: "basilikum", position: "fixed" } } });
  const el = $("s");
  assert.equal(el.style.getPropertyValue("--theke-breite"), "120px");
  assert.equal(el.style.getPropertyValue("--theke-hoehe"), "100%");
  assert.equal(el.style.getPropertyValue("--theke-abstand"), "8px");
  for (const k of ["theke-hat-breite", "theke-hat-hoehe", "theke-hat-abstand", "theke-ausrichtung-mitte", "theke-schrift-gross", "theke-farbe-basilikum"])
    assert.ok(el.classList.contains(k), k);
  assert.equal(el.style.getPropertyValue("position"), "");
  // Änderung ersetzt die Klasse, null setzt zurück, "normal" entfernt
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "s", stil: { farbe: "tomate", schrift: "normal", breite: null, ausrichtung: "rechts" } }] });
  assert.ok(el.classList.contains("theke-farbe-tomate"));
  assert.ok(!el.classList.contains("theke-farbe-basilikum"));
  assert.ok(!el.classList.contains("theke-schrift-gross"));
  assert.ok(!el.classList.contains("theke-hat-breite"));
  assert.ok(el.classList.contains("theke-ausrichtung-ende"));
  assert.equal(el.style.getPropertyValue("--theke-breite"), "");
  // ungültige Werte werden ignoriert, alter Zustand bleibt
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "s", stil: { farbe: "url(x)", breite: "1px;color:red", abstand: -5 } }] });
  assert.ok(el.classList.contains("theke-farbe-tomate"));
  assert.equal(el.style.getPropertyValue("--theke-abstand"), "0px");
}));

test("Behälter-kinder per aendere: Wiederverwendung nach id, alte werden entfernt", mitUmgebung(({ t, $, ereignisse }) => {
  t.empfange(BAUM);
  const knopf = $("z3");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "z4", kinder: [
    { id: "z3" }, { id: "z8", art: "schild", text: "neu" }, { id: "z1", art: "schild", text: "aktualisiert" },
  ] }] });
  assert.equal($("z3"), knopf, "Element bleibt erhalten (Fokus/Zustand)");
  assert.deepEqual([...$("z4").children].map((c) => c.getAttribute("data-theke-id")), ["z3", "z8", "z1"]);
  assert.equal($("z1").textContent, "aktualisiert");
  assert.equal($("z2"), null);
  // entfernte Zutaten sind abgemeldet: Änderungen an ihnen werden ignoriert
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "z2", wert: "x" }] });
  knopf.click();
  assert.deepEqual(ereignisse, [{ typ: "klick", id: "z3" }]);
  // leeren()
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "z4", kinder: [] }] });
  assert.equal($("z4").children.length, 0);
  assert.equal($("z3"), null);
}));

test("zweiter baum ersetzt den ersten vollständig", mitUmgebung(({ t, $ }) => {
  t.empfange(BAUM);
  t.empfange({ v: 1, op: "baum", wurzel: { id: "n1", art: "schild", text: "neu" } });
  assert.equal($("z1"), null);
  assert.equal($("n1").textContent, "neu");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "z1", text: "weg" }] });
  assert.equal($("z1"), null);
}));

test("fenster: Rückruf mit Titel/Größe, wiederholbar (setzeTitel)", () => {
  const infos = [];
  const u = umgebung({ fenster: (i) => infos.push(i) });
  try {
    u.t.empfange({ v: 1, op: "fenster", titel: "Pizzarechner", breite: 420, hoehe: 320 });
    u.t.empfange({ v: 1, op: "fenster", titel: "Neu" });
    assert.deepEqual(infos, [{ titel: "Pizzarechner", breite: 420, hoehe: 320 }, { titel: "Neu" }]);
    assert.equal(u.t.titel(), "Neu");
    assert.equal(u.t.element.getAttribute("aria-label"), "Neu");
  } finally { u.ende(); }
});

test("schliesse (vom Programm): leert, sendet nichts; schliessen() (Einbettung) sendet genau einmal", () => {
  let zu = 0;
  const u = umgebung({ geschlossen: () => zu++ });
  try {
    u.t.empfange(BAUM);
    u.t.empfange({ v: 1, op: "schliesse" });
    assert.equal(zu, 1);
    assert.equal(u.$("z3"), null);
    assert.deepEqual(u.ereignisse, []);
    u.t.schliessen();
    assert.deepEqual(u.ereignisse, [], "nach schliesse kein geschlossen mehr");

    u.t.empfange(BAUM);           // neu geöffnet
    const knopf = u.$("z3");
    u.t.schliessen();
    u.t.schliessen();
    assert.deepEqual(u.ereignisse, [{ typ: "geschlossen" }]);
    knopf.click();                 // altes Element: keine Ereignisse mehr
    assert.deepEqual(u.ereignisse, [{ typ: "geschlossen" }]);
  } finally { u.ende(); }
});

test("zerstoere räumt auf und macht empfange wirkungslos", mitUmgebung(({ t, container, ereignisse }) => {
  t.empfange(BAUM);
  const knopf = container.querySelector("button");
  t.zerstoere();
  assert.equal(container.children.length, 0);
  knopf.click();
  assert.doesNotThrow(() => t.empfange(BAUM));
  t.schliessen();
  assert.deepEqual(ereignisse, []);
  assert.equal(container.children.length, 0);
}));

test("Thema: hell/dunkel/auto über data-theme", () => {
  for (const [thema, erw] of [["hell", "light"], ["dunkel", "dark"], ["auto", null], [undefined, null]]) {
    const u = umgebung({ thema });
    try {
      assert.equal(u.t.element.getAttribute("data-theme"), erw, String(thema));
      u.t.setzeThema("dunkel");
      assert.equal(u.t.element.getAttribute("data-theme"), "dark");
    } finally { u.ende(); }
  }
});

test("sende-Fehler der Einbettung bricht nichts", () => {
  const u = umgebung({ sende: () => { throw new Error("kaputt"); } });
  try {
    u.t.empfange(BAUM);
    assert.doesNotThrow(() => u.$("z3").click());
    assert.ok(u.warnungen.some((w) => /sende\(\) hat geworfen/.test(w)));
  } finally { u.ende(); }
});

test("Registry: eigene Zutat über dieselbe API (erzeuge/aktualisiere/ctx)", mitUmgebung(({ PizzaTheke, t, $, ereignisse }) => {
  PizzaTheke.registriere("zaehler", {
    felder: ["wert"],
    erzeuge(knoten, ctx) {
      const el = ctx.dokument.createElement("button");
      el.type = "button";
      ctx.bei("click", () => ctx.sende("klick", { wert: Number(el.textContent) }));
      return el;
    },
    aktualisiere(el, felder) { if ("wert" in felder) el.textContent = String(felder.wert); },
  });
  t.empfange({ v: 1, op: "baum", wurzel: { id: "zz", art: "zaehler", wert: 3, stil: { farbe: "kruste" } } });
  assert.equal($("zz").textContent, "3");
  assert.ok($("zz").classList.contains("theke-farbe-kruste"), "Stil gilt auch für eigene Zutaten");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "zz", wert: 4 }] });
  $("zz").click();
  assert.deepEqual(ereignisse, [{ typ: "klick", id: "zz", wert: 4 }]);
  assert.ok(PizzaTheke.arten().includes("zaehler"));
  assert.throws(() => PizzaTheke.registriere("", {}), TypeError);
  assert.throws(() => PizzaTheke.registriere("x", {}), TypeError);
}));

test("Registry: eigener Behälter nutzt ctx.setzeKinder", mitUmgebung(({ PizzaTheke, t, $ }) => {
  PizzaTheke.registriere("raster", {
    felder: ["kinder", "spalten"],
    erzeuge(k, ctx) { const el = ctx.dokument.createElement("div"); el.className = "raster"; return el; },
    aktualisiere(el, f, ctx) { if (f.kinder) ctx.setzeKinder(el, f.kinder); },
  });
  t.empfange({ v: 1, op: "baum", wurzel: { id: "r", art: "raster", spalten: 2, kinder: [
    { id: "a", art: "knopf", text: "A" }, { id: "b", art: "schild", text: "B" }] } });
  assert.equal($("r").children.length, 2);
  assert.equal($("a").parentNode, $("r"));
}));

test("Registry: werfende Zutat → Platzhalter statt Absturz", mitUmgebung(({ PizzaTheke, t, $ }) => {
  PizzaTheke.registriere("bombe", { erzeuge() { throw new Error("bumm"); } });
  PizzaTheke.registriere("halb", { erzeuge(k, ctx) { return ctx.dokument.createElement("div"); }, aktualisiere() { throw new Error("au"); } });
  assert.doesNotThrow(() => t.empfange({ v: 1, op: "baum", wurzel: { id: "s", art: "stapel", kinder: [
    { id: "b", art: "bombe" }, { id: "h", art: "halb" }, { id: "ok", art: "schild", text: "ok" }] } }));
  assert.ok($("b").classList.contains("theke-platzhalter"));
  assert.ok($("h"));
  assert.equal($("ok").textContent, "ok");
}));

test("Text wird nie als HTML interpretiert", mitUmgebung(({ t, $ }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "s", art: "schild", text: "<img src=x onerror=alert(1)>" } });
  assert.equal($("s").children.length, 0);
  assert.equal($("s").textContent, "<img src=x onerror=alert(1)>");
}));

// ====================================================================== v2-Zutaten (THEKE-ERWEITERUNGEN.md)

/** Falsche Uhr: jetzt() steht, bis vor(ms) sie weiterdreht; vor() ruft danach alle laufenden Intervalle einmal auf. */
function fakeUhr() {
  const uhr = { t: 1000, naechste: 1, laufend: new Map(), geloescht: [] };
  uhr.zeitgeber = {
    jetzt: () => uhr.t,
    setzeIntervall: (fn, ms) => { const h = uhr.naechste++; uhr.laufend.set(h, { fn, ms }); return h; },
    loescheIntervall: (h) => { uhr.geloescht.push(h); uhr.laufend.delete(h); },
    nach: (fn, ms) => { const h = uhr.naechste++; uhr.spaeter.set(h, { fn, bis: uhr.t + ms }); return h; },
    loescheNach: (h) => { uhr.spaeter.delete(h); },
  };
  uhr.spaeter = new Map();
  uhr.vor = (ms) => {
    uhr.t += ms;
    for (const { fn } of [...uhr.laufend.values()]) fn();
    const faellig = [...uhr.spaeter.entries()].filter(([, s]) => s.bis <= uhr.t).sort((x, y) => x[1].bis - y[1].bis || x[0] - y[0]);
    for (const [h, { fn }] of faellig) if (uhr.spaeter.delete(h)) fn();
  };
  return uhr;
}
function mitUhr(fn) {
  return () => {
    const uhr = fakeUhr();
    const u = umgebung({ zeitgeber: uhr.zeitgeber });
    try { return fn({ ...u, uhr }); } finally { u.t.zerstoere(); u.ende(); }
  };
}
const TAKT_BAUM = (extra = {}) => ({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
  { id: "s", art: "schild", text: "0" }, { id: "t1", art: "takt", intervall: 1000, ...extra }] } });
const schlaege = (ereignisse) => ereignisse.filter((e) => e.typ === "takt");

test("takt: unsichtbar, ein Timer, Schlag pro Intervall", mitUhr(({ t, $, uhr, ereignisse, warnungen }) => {
  t.empfange(TAKT_BAUM());
  const el = $("t1");
  assert.equal(el.hidden, true);
  assert.equal(el.getAttribute("aria-hidden"), "true");
  assert.equal(uhr.laufend.size, 1);
  const { ms } = [...uhr.laufend.values()][0];
  assert.ok(ms > 0 && ms <= 1000, "Timer feuert höchstens im Intervall: " + ms);
  uhr.vor(400);
  assert.deepEqual(ereignisse, []);
  uhr.vor(600);
  assert.deepEqual(ereignisse, [{ typ: "takt", id: "t1", anzahl: 1 }]);
  uhr.vor(999);
  assert.equal(ereignisse.length, 1, "kein Schlag vor Ablauf");
  uhr.vor(1);
  assert.deepEqual(ereignisse[1], { typ: "takt", id: "t1", anzahl: 1 });
  assert.ok(!warnungen.some((w) => /takt/.test(w)), "keine Feldwarnungen: " + warnungen.join(" | "));
}));

test("takt: Nachholregel – gedrosselter Timer liefert einen Schlag mit anzahl > 1, ohne Verlust", mitUhr(({ t, uhr, ereignisse }) => {
  t.empfange(TAKT_BAUM());
  uhr.vor(3700);
  assert.deepEqual(ereignisse, [{ typ: "takt", id: "t1", anzahl: 3 }]);
  uhr.vor(300);                       // die angefangenen 700 ms zählen mit → genau bei 4000 der vierte Schlag
  assert.deepEqual(ereignisse[1], { typ: "takt", id: "t1", anzahl: 1 });
  uhr.vor(0);
  assert.equal(ereignisse.length, 2, "kein doppelter Schlag");
}));

test("takt: aktiv:false stoppt, aktiv:true startet die Zählung neu; gleiche Werte starten nichts neu", mitUhr(({ t, uhr, ereignisse }) => {
  t.empfange(TAKT_BAUM());
  uhr.vor(600);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "t1", intervall: 1000, aktiv: true }] });   // unverändert
  uhr.vor(400);
  assert.equal(schlaege(ereignisse).length, 1, "redundantes aendere setzt die Zählung nicht zurück");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "t1", aktiv: false }] });
  assert.equal(uhr.laufend.size, 0, "Timer gelöscht");
  uhr.vor(5000);
  assert.equal(schlaege(ereignisse).length, 1);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "t1", aktiv: true }] });
  assert.equal(uhr.laufend.size, 1);
  uhr.vor(999);
  assert.equal(schlaege(ereignisse).length, 1, "Zählung beginnt bei Reaktivierung neu");
  uhr.vor(1);
  assert.deepEqual(ereignisse.at(-1), { typ: "takt", id: "t1", anzahl: 1 });
}));

test("takt: aktiv:false schon im baum → kein Timer", mitUhr(({ t, uhr, ereignisse }) => {
  t.empfange(TAKT_BAUM({ aktiv: false }));
  assert.equal(uhr.laufend.size, 0);
  uhr.vor(10000);
  assert.deepEqual(ereignisse, []);
}));

test("takt: Intervalländerung startet die Zählung neu", mitUhr(({ t, uhr, ereignisse }) => {
  t.empfange(TAKT_BAUM());
  uhr.vor(900);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "t1", intervall: 500 }] });
  assert.equal(uhr.laufend.size, 1, "alter Timer weg, neuer da");
  uhr.vor(400);
  assert.deepEqual(ereignisse, []);
  uhr.vor(100);
  assert.deepEqual(ereignisse, [{ typ: "takt", id: "t1", anzahl: 1 }]);
}));

test("takt: Intervall-Klemmung (< 100 → 100, ungültig → 1000, jeweils mit Warnung)", mitUhr(({ t, uhr, ereignisse, warnungen }) => {
  t.empfange(TAKT_BAUM({ intervall: 50 }));
  assert.ok(warnungen.some((w) => /100 ms/.test(w)));
  uhr.vor(99);
  assert.deepEqual(ereignisse, []);
  uhr.vor(1);
  assert.deepEqual(ereignisse, [{ typ: "takt", id: "t1", anzahl: 1 }]);
  ereignisse.length = 0;
  for (const kaputt of ["x", null, NaN, Infinity]) {
    warnungen.length = 0;
    t.empfange(TAKT_BAUM({ intervall: kaputt }));
    assert.ok(warnungen.some((w) => /Ungültiges takt\.intervall/.test(w)), String(kaputt));
  }
  uhr.vor(999);
  assert.deepEqual(ereignisse, []);
  uhr.vor(1);
  assert.deepEqual(ereignisse, [{ typ: "takt", id: "t1", anzahl: 1 }]);
}));

test("takt: Entfernen per kinder, neuer baum, schliesse und zerstoere stoppen den Timer", () => {
  const faelle = {
    kinder: (t) => t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "w", kinder: [{ id: "s" }] }] }),
    baum: (t) => t.empfange({ v: 1, op: "baum", wurzel: { id: "x", art: "schild", text: "neu" } }),
    schliesse: (t) => t.empfange({ v: 1, op: "schliesse" }),
    schliessen: (t) => t.schliessen(),
    zerstoere: (t) => t.zerstoere(),
    artWechsel: (t) => t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "w", kinder: [{ id: "t1", art: "schild", text: "jetzt Schild" }] }] }),
  };
  for (const [name, aktion] of Object.entries(faelle)) {
    const uhr = fakeUhr();
    const u = umgebung({ zeitgeber: uhr.zeitgeber });
    try {
      u.t.empfange(TAKT_BAUM());
      assert.equal(uhr.laufend.size, 1, name);
      aktion(u.t);
      assert.equal(uhr.laufend.size, 0, name + ": Timer muss gelöscht sein");
      assert.deepEqual(uhr.geloescht, [1], name);
      uhr.vor(5000);
      assert.deepEqual(schlaege(u.ereignisse), [], name);
    } finally { u.t.zerstoere(); u.ende(); }
  }
});

test("takt: auch ohne id wird der Timer beim Entfernen gelöscht", mitUhr(({ t, uhr }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [{ art: "takt", intervall: 200 }] } });
  assert.equal(uhr.laufend.size, 1);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "w", kinder: [] }] });
  assert.equal(uhr.laufend.size, 0);
}));

test("takt: wandert per kinder in einen anderen Behälter → läuft weiter (gleiche id)", mitUhr(({ t, uhr, ereignisse }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "a", art: "stapel", kinder: [{ id: "t1", art: "takt", intervall: 1000 }] }, { id: "b", art: "stapel", kinder: [] }] } });
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "b", kinder: [{ id: "t1" }] }, { id: "a", kinder: [] }] });
  assert.equal(uhr.laufend.size, 1);
  uhr.vor(1000);
  assert.deepEqual(ereignisse, [{ typ: "takt", id: "t1", anzahl: 1 }]);
}));

test("takt: Standard-Zeitgeber nutzt das Fenster des Dokuments", mitUmgebung(({ t, $, win }) => {
  const alt = { set: win.setInterval, clear: win.clearInterval };
  const gesetzt = [], geloescht = [];
  win.setInterval = (fn, ms) => { gesetzt.push(ms); return 77; };
  win.clearInterval = (h) => geloescht.push(h);
  try {
    t.empfange(TAKT_BAUM({ sichtbar: true }));
    assert.equal(gesetzt.length, 1);
    assert.ok($("t1").classList.contains("theke-takt"));
    t.zerstoere();
    assert.deepEqual(geloescht, [77]);
  } finally { win.setInterval = alt.set; win.clearInterval = alt.clear; }
}));

test("beimEntfernen: Rückruf genau einmal, Fehler darin brechen nichts", mitUmgebung(({ PizzaTheke, t, warnungen }) => {
  let weg = 0;
  PizzaTheke.registriere("sonde", {
    erzeuge(k, ctx) {
      ctx.beimEntfernen(() => weg++);
      ctx.beimEntfernen(() => { throw new Error("au"); });
      assert.equal(typeof ctx.zeitgeber.jetzt(), "number");
      return ctx.dokument.createElement("div");
    },
  });
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [{ id: "p", art: "sonde" }] } });
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "w", kinder: [] }] });
  assert.equal(weg, 1);
  assert.ok(warnungen.some((w) => /beimEntfernen/.test(w)));
  t.empfange({ v: 1, op: "baum", wurzel: { id: "p", art: "sonde" } });
  t.empfange({ v: 1, op: "baum", wurzel: { id: "q", art: "schild" } });
  assert.equal(weg, 2);
  t.empfange({ v: 1, op: "baum", wurzel: { id: "p", art: "sonde" } });
  t.empfange({ v: 1, op: "schliesse" });
  t.zerstoere();
  assert.equal(weg, 3, "schliesse räumt auf, zerstoere danach nicht doppelt");
}));

test("hinweis: allgemeines Feld → title, leer/null entfernt, keine Feldwarnung", mitUmgebung(({ t, $, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "k", art: "knopf", text: "Ofen", hinweis: "Backt 1 Pizza pro Sekunde" },
    { id: "f", art: "fortschritt", wert: 0.5, hinweis: "Hälfte" }] } });
  assert.equal($("k").getAttribute("title"), "Backt 1 Pizza pro Sekunde");
  assert.equal($("f").getAttribute("title"), "Hälfte");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "k", hinweis: "" }, { id: "f", hinweis: null }] });
  assert.equal($("k").hasAttribute("title"), false);
  assert.equal($("f").hasAttribute("title"), false);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "k", hinweis: 42 }] });
  assert.equal($("k").getAttribute("title"), "42");
  assert.ok(!warnungen.some((w) => /hinweis/.test(w)));
}));

test("stil schrift: riesig ist erlaubt", mitUmgebung(({ t, $, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "s", art: "schild", text: "1,2 Mio.", stil: { schrift: "riesig" } } });
  assert.ok($("s").classList.contains("theke-schrift-riesig"));
  assert.deepEqual(warnungen, []);
}));

test("fortschritt: Klemmung, aria, Text, Farbe", mitUmgebung(({ t, $, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "f", art: "fortschritt", wert: 0.25 } });
  const el = $("f");
  assert.equal(el.getAttribute("role"), "progressbar");
  assert.equal(el.getAttribute("aria-valuemin"), "0");
  assert.equal(el.getAttribute("aria-valuemax"), "100");
  assert.equal(el.getAttribute("aria-valuenow"), "25");
  assert.equal(el.style.getPropertyValue("--theke-wert"), "25%");
  assert.equal(el.hasAttribute("aria-valuetext"), false);
  assert.ok(!el.classList.contains("theke-fortschritt-mit-text"));
  for (const [w, erw] of [[1.7, "100"], [-3, "0"], [NaN, "0"], ["0.5", "0"], [null, "0"], [0.375, "38"]]) {
    t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "f", wert: w }] });
    assert.equal(el.getAttribute("aria-valuenow"), erw, String(w));
  }
  assert.equal(el.style.getPropertyValue("--theke-wert"), "37.5%");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "f", text: "37 % bis zum Steinofen", stil: { farbe: "basilikum" } }] });
  assert.equal(el.getAttribute("aria-valuetext"), "37 % bis zum Steinofen");
  assert.ok(el.classList.contains("theke-fortschritt-mit-text"));
  assert.ok(el.classList.contains("theke-farbe-basilikum"));
  assert.match(el.textContent, /37 % bis zum Steinofen/);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "f", text: "" }] });
  assert.equal(el.hasAttribute("aria-valuetext"), false);
  assert.ok(!el.classList.contains("theke-fortschritt-mit-text"));
  t.empfange({ v: 1, op: "baum", wurzel: { id: "g", art: "fortschritt" } });
  assert.equal($("g").getAttribute("aria-valuenow"), "0", "ohne wert → 0");
  assert.deepEqual(warnungen, []);
}));

test("abschnitt: section mit Überschrift, Inhalt als Stapel, titel/kinder per aendere", mitUmgebung(({ t, $, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "a", art: "abschnitt", titel: "Upgrades", stil: { abstand: 4, farbe: "kruste" }, kinder: [
    { id: "k1", art: "knopf", text: "Ofen" }, { id: "k2", art: "knopf", text: "Lehrling" }] } });
  const el = $("a");
  assert.equal(el.tagName, "SECTION");
  const [kopf, inhalt] = el.children;
  assert.equal(kopf.tagName, "H3");
  assert.equal(kopf.textContent, "Upgrades");
  assert.equal(kopf.hidden, false);
  assert.ok(inhalt.classList.contains("theke-stapel"));
  assert.deepEqual([...inhalt.children].map((c) => c.getAttribute("data-theke-id")), ["k1", "k2"]);
  assert.equal(el.style.getPropertyValue("--theke-abstand"), "4px");
  assert.ok(el.classList.contains("theke-farbe-kruste"));
  const k1 = $("k1");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "a", titel: "Upgrades (3)", kinder: [{ id: "k1" }, { id: "k3", art: "schild", text: "neu" }] }] });
  assert.equal(kopf.textContent, "Upgrades (3)");
  assert.equal($("k1"), k1);
  assert.equal($("k2"), null);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "a", titel: "" }] });
  assert.equal(kopf.hidden, true);
  assert.deepEqual(warnungen, []);
}));

test("tabelle: thead/tbody, Zahlenspalten rechtsbündig (auch deutsche Formate)", mitUmgebung(({ t, $, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "tb", art: "tabelle",
    spalten: ["Gebäude", "Anzahl", "Pizzen/s", "Umsatz", "Kosten", "Notiz"],
    zeilen: [
      ["Lehrling", 3, 0.3, "1.234,5", "8,00 €", "flink"],
      ["Steinofen", "1.200", "1,2 Mio.", "–", "1,2 Mio. €", "12"],
      ["Holzofen", "-4", "1234567.8", "12 %", "0,5 €", ""],
    ] } });
  const tab = $("tb").querySelector("table");
  assert.ok(tab && tab.tHead && tab.tBodies.length === 1);
  const th = [...tab.tHead.rows[0].cells];
  assert.deepEqual(th.map((c) => c.textContent), ["Gebäude", "Anzahl", "Pizzen/s", "Umsatz", "Kosten", "Notiz"]);
  const rechts = th.map((c) => c.classList.contains("theke-tabelle-zahl"));
  assert.deepEqual(rechts, [false, true, true, true, true, false]);
  const z1 = [...tab.tBodies[0].rows[0].cells];
  assert.deepEqual(z1.map((c) => c.textContent), ["Lehrling", "3", "0.3", "1.234,5", "8,00 €", "flink"]);
  assert.deepEqual(z1.map((c) => c.classList.contains("theke-tabelle-zahl")), rechts);
  assert.deepEqual(warnungen, []);
}));

test("tabelle: Teil-Updates, ungleiche Zeilenlängen, leere Zeilen → „–“", mitUmgebung(({ t, $, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "tb", art: "tabelle", spalten: ["A", "B"], zeilen: [] } });
  const tab = $("tb").querySelector("table");
  const leer = tab.tBodies[0].rows;
  assert.equal(leer.length, 1);
  assert.equal(leer[0].cells[0].textContent, "–");
  assert.equal(leer[0].cells[0].colSpan, 2);
  assert.ok(leer[0].cells[0].classList.contains("theke-tabelle-leer"));
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "tb", zeilen: [["x", 1, "zu viel"], ["y"], [null, true]] }] });
  assert.equal(tab.tHead.rows[0].cells.length, 3, "Spaltenzahl = längste Zeile");
  assert.deepEqual([...tab.tBodies[0].rows].map((r) => [...r.cells].map((c) => c.textContent)),
    [["x", "1", "zu viel"], ["y", "", ""], ["", "true", ""]]);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "tb", spalten: ["Neu"] }] });
  assert.equal(tab.tHead.rows[0].cells[0].textContent, "Neu");
  assert.equal(tab.tBodies[0].rows.length, 3, "zeilen bleiben bei spalten-Update erhalten");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "tb", spalten: [] }] });
  assert.equal(tab.tHead.hidden, true);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "tb", zeilen: "kaputt" }] });
  assert.ok(warnungen.some((w) => /tabelle\.zeilen/.test(w)));
  assert.equal(tab.tBodies[0].rows[0].cells[0].textContent, "–");
}));

test("reiter: Leiste, nur gewählte Seite sichtbar, Klick zeigt sofort um und sendet aenderung", mitUmgebung(({ t, $, win, ereignisse, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "r", art: "reiter", titel: ["Backstube", "Erfolge"], gewaehlt: 1, kinder: [
    { id: "p1", art: "schild", text: "Öfen" }, { id: "p2", art: "schild", text: "Pokale" }, { id: "p3", art: "schild", text: "Extra" }] } });
  const el = $("r");
  const leiste = el.querySelector("[role=tablist]");
  const tabs = () => [...leiste.querySelectorAll("[role=tab]")];
  assert.deepEqual(tabs().map((b) => b.textContent), ["Backstube", "Erfolge", "Seite 3"]);
  assert.deepEqual(tabs().map((b) => b.getAttribute("aria-selected")), ["true", "false", "false"]);
  assert.deepEqual(tabs().map((b) => b.tabIndex), [0, -1, -1]);
  assert.equal(el.querySelector("[role=tabpanel]").getAttribute("aria-label"), "Backstube");
  const aus = () => ["p1", "p2", "p3"].map((id) => $(id).classList.contains("theke-reiter-aus"));
  assert.deepEqual(aus(), [false, true, true]);

  tabs()[1].click();
  assert.deepEqual(aus(), [true, false, true], "sofort lokal umgeschaltet");
  assert.deepEqual(ereignisse, [{ typ: "aenderung", id: "r", wert: 2 }]);
  tabs()[1].click();
  assert.equal(ereignisse.length, 1, "Klick auf den schon gewählten Reiter sendet nichts");

  // Tastatur: Pfeil rechts/links mit Umlauf, Home/End
  tabs()[1].dispatchEvent(new win.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  tabs()[2].dispatchEvent(new win.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  tabs()[0].dispatchEvent(new win.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  tabs()[2].dispatchEvent(new win.KeyboardEvent("keydown", { key: "Home", bubbles: true }));
  assert.deepEqual(ereignisse.slice(1).map((e) => e.wert), [3, 1, 3, 1]);

  // Programm wählt (Setter) → kein Ereignis; gewaehlt außerhalb wird geklemmt
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "r", gewaehlt: 9 }] });
  assert.deepEqual(aus(), [true, true, false]);
  assert.equal(ereignisse.length, 5);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "r", gewaehlt: 0 }] });
  assert.ok(warnungen.some((w) => /reiter\.gewaehlt/.test(w)));
  assert.deepEqual(aus(), [false, true, true]);
}));

test("reiter: kinder per aendere wiederverwenden, Seiten nehmen die Verstecken-Klasse nicht mit", mitUmgebung(({ t, $ }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "r", art: "reiter", titel: ["A", "B"], gewaehlt: 1, kinder: [
      { id: "e", art: "eingabe", wert: "x" }, { id: "p2", art: "schild", text: "zwei" }] },
    { id: "ab", art: "stapel", kinder: [] }] } });
  const e = $("e");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "r", titel: ["B", "A"], gewaehlt: 2, kinder: [{ id: "p2" }, { id: "e" }] }] });
  assert.equal($("e"), e, "Element (Eingabe) bleibt erhalten");
  assert.equal($("e").classList.contains("theke-reiter-aus"), false);
  assert.equal($("p2").classList.contains("theke-reiter-aus"), true);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "r", kinder: [{ id: "e" }] }, { id: "ab", kinder: [{ id: "p2" }] }] });
  assert.equal($("p2").parentNode, $("ab"));
  assert.equal($("p2").classList.contains("theke-reiter-aus"), false, "gewanderte Seite ist wieder sichtbar");
  assert.deepEqual([...$("r").querySelectorAll("[role=tab]")].map((b) => b.textContent), ["B", "A"]);
}));

test("v2-Zutaten: keine Feldwarnungen bei vollständigen Knoten, nach schliesse kein takt", mitUhr(({ t, uhr, ereignisse, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", hinweis: "Wurzel", kinder: [
    { id: "t1", art: "takt", intervall: 1000, aktiv: true, hinweis: "x" },
    { id: "f", art: "fortschritt", wert: 0.1, text: "10 %" },
    { id: "a", art: "abschnitt", titel: "T", kinder: [] },
    { id: "tb", art: "tabelle", spalten: [], zeilen: [] },
    { id: "r", art: "reiter", titel: [], gewaehlt: 1, kinder: [] }] } });
  assert.deepEqual(warnungen, []);
  t.empfange({ v: 1, op: "schliesse" });
  uhr.vor(10000);
  assert.deepEqual(ereignisse, []);
}));

// ====================================================================== v3: Animationen & uebergang (K-090 … K-092, SPEC §16.6)

const ANIM_BAUM = () => ({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
  { id: "zahl", art: "schild", text: "1.234" },
  { id: "k", art: "knopf", text: "Backen!" },
  { id: "weg", art: "schild", text: "versteckt", sichtbar: false },
  { id: "t1", art: "takt", intervall: 1000, aktiv: false },
  { id: "r", art: "reiter", titel: ["A", "B"], gewaehlt: 1, kinder: [
    { id: "p1", art: "schild", text: "eins" }, { id: "p2", art: "schild", text: "zwei" }] },
  { id: "liste", art: "stapel", kinder: [{ id: "l1", art: "schild", text: "a" }] },
] } });
const animiere = (t, animationen, aenderungen = []) => t.empfange({ v: 1, op: "aendere", aenderungen, animationen });
const animKlassen = (el) => [...el.classList].filter((k) => /^theke-(anim|ueb)-/.test(k));
const schwebe = (container) => [...container.querySelectorAll(".theke-ebene > .theke-schwebe")];

test("v3: API – registriereAnimation, eingebaute Arten über dieselbe Registry", mitUhr(({ PizzaTheke }) => {
  assert.equal(typeof PizzaTheke.registriereAnimation, "function");
  assert.deepEqual(PizzaTheke.animationsArten().sort(),
    ["aufpoppen", "einblenden", "funkeln", "huepfen", "puls", "schwebe", "wackeln"]);
  assert.throws(() => PizzaTheke.registriereAnimation("", { spiele() {} }), TypeError);
  assert.throws(() => PizzaTheke.registriereAnimation("x", {}), TypeError);
}));

test("v3: aendere.animationen – Klasse mit Standard-/eigener Dauer, Ende nach Ablauf, keine Warnungen", mitUhr(({ t, $, uhr, warnungen, ereignisse }) => {
  t.empfange(ANIM_BAUM());
  animiere(t, [{ id: "zahl", art: "puls" }, { id: "k", art: "huepfen", dauer: 300 }]);
  assert.deepEqual(animKlassen($("zahl")), ["theke-anim-puls"]);
  assert.equal($("zahl").style.getPropertyValue("--theke-anim-dauer"), "400ms");
  assert.deepEqual(animKlassen($("k")), ["theke-anim-huepfen"]);
  assert.equal($("k").style.getPropertyValue("--theke-anim-dauer"), "300ms");
  uhr.vor(340);
  assert.deepEqual(animKlassen($("k")), [], "huepfen (300 ms) ist vorbei");
  assert.deepEqual(animKlassen($("zahl")), ["theke-anim-puls"], "puls (400 ms) läuft noch");
  uhr.vor(100);
  assert.deepEqual(animKlassen($("zahl")), []);
  assert.equal($("zahl").style.getPropertyValue("--theke-anim-dauer"), "");
  // Dauer außerhalb 50 ms … 5 s wird geklemmt, Unsinn → Standard
  animiere(t, [{ id: "zahl", art: "puls", dauer: 10 }, { id: "k", art: "wackeln", dauer: 99999 }]);
  assert.equal($("zahl").style.getPropertyValue("--theke-anim-dauer"), "50ms");
  assert.equal($("k").style.getPropertyValue("--theke-anim-dauer"), "5000ms");
  animiere(t, [{ id: "zahl", art: "puls", dauer: "schnell" }]);
  assert.equal($("zahl").style.getPropertyValue("--theke-anim-dauer"), "400ms");
  // Animationen ändern nichts am Programm: keine Ereignisse, keine Warnungen; die Zutat bleibt bedienbar
  $("k").click();
  assert.deepEqual(ereignisse, [{ typ: "klick", id: "k" }]);
  assert.deepEqual(warnungen, []);
}));

test("v3: unbekannte id, versteckte Zutat, nicht gewählte Reiter-Seite, takt → still ignoriert", mitUhr(({ t, $, container, warnungen }) => {
  t.empfange(ANIM_BAUM());
  animiere(t, [
    { id: "gibtsnicht", art: "puls" }, { id: "weg", art: "puls" }, { id: "t1", art: "wackeln" }, { id: "p2", art: "funkeln" },
    { art: "puls" },                                                   // ohne id: nur Ebenen-Arten (schwebe) dürfen das
    { art: "schwebe", text: "+1", id: "weg" }, { art: "schwebe", text: "+1", id: "gibtsnicht" },
  ]);
  for (const id of ["weg", "t1", "p2"]) assert.deepEqual(animKlassen($(id)), [], id);
  assert.equal(schwebe(container).length, 0);
  assert.equal(container.querySelectorAll(".theke-funken").length, 0);
  assert.deepEqual(warnungen, []);
  // Seite 1 ist gewählt → gezeigt
  animiere(t, [{ id: "p1", art: "funkeln" }]);
  assert.deepEqual(animKlassen($("p1")), ["theke-anim-funkeln"]);
  assert.equal(container.querySelectorAll(".theke-funken > .theke-funke").length, 8);
}));

test("v3: unbekannte art → genau eine Warnung je Art, Rest der Liste läuft weiter", mitUhr(({ t, $, warnungen }) => {
  t.empfange(ANIM_BAUM());
  animiere(t, [{ id: "zahl", art: "tanzen" }, { id: "k", art: "puls" }]);
  animiere(t, [{ id: "zahl", art: "tanzen" }, { id: "zahl", art: "tanzen" }]);
  animiere(t, [{ id: "zahl", art: "ausblenden" }, 42, null]);
  assert.equal(warnungen.filter((w) => /Animation/.test(w) && /tanzen/.test(w)).length, 1);
  assert.equal(warnungen.filter((w) => /ausblenden/.test(w)).length, 1);
  assert.equal(warnungen.length, 2);
  assert.deepEqual(animKlassen($("k")), ["theke-anim-puls"]);
  assert.deepEqual(animKlassen($("zahl")), []);
}));

test("v3: Reihenfolge – erst aenderungen, dann animationen (einblenden auf ein neues Kind)", mitUhr(({ t, $, warnungen }) => {
  t.empfange(ANIM_BAUM());
  animiere(t, [{ id: "neu", art: "einblenden" }, { id: "zahl", art: "aufpoppen" }], [
    { id: "liste", kinder: [{ id: "l1" }, { id: "neu", art: "schild", text: "Erfolg!" }] },
    { id: "zahl", sichtbar: false },
  ]);
  assert.deepEqual(animKlassen($("neu")), ["theke-anim-einblenden"], "neues Kind wird animiert");
  assert.deepEqual(animKlassen($("zahl")), [], "im selben Bild versteckt → keine Animation");
  assert.deepEqual(warnungen, []);
}));

test("v3: gleiche Art startet neu, andere Art ersetzt", mitUhr(({ t, $, uhr }) => {
  t.empfange(ANIM_BAUM());
  animiere(t, [{ id: "k", art: "puls" }]);
  uhr.vor(300);
  animiere(t, [{ id: "k", art: "puls" }]);                // Neustart: läuft volle 400 ms ab jetzt
  uhr.vor(300);
  assert.deepEqual(animKlassen($("k")), ["theke-anim-puls"], "Neustart verlängert");
  uhr.vor(150);
  assert.deepEqual(animKlassen($("k")), []);
  animiere(t, [{ id: "k", art: "wackeln" }, { id: "k", art: "funkeln" }]);
  assert.deepEqual(animKlassen($("k")), ["theke-anim-funkeln"], "andere Art ersetzt die laufende");
  animiere(t, [{ id: "k", art: "huepfen" }]);
  assert.deepEqual(animKlassen($("k")), ["theke-anim-huepfen"]);
  assert.equal(t.element.querySelectorAll(".theke-funken").length, 0, "Funken der ersetzten Animation sind weg");
}));

test("v3: schwebe – Text, Farbe, Anker, feste Versätze reihum, Ende nach Ablauf", mitUhr(({ t, container, uhr, warnungen }) => {
  t.empfange(ANIM_BAUM());
  const liste = [];
  for (let i = 0; i < 6; i++) liste.push({ art: "schwebe", text: "+" + i, id: "k" });
  liste.push({ art: "schwebe", text: "mitte" }, { art: "schwebe", text: "grün", id: "zahl", farbe: "basilikum", dauer: 500 });
  liste.push({ art: "schwebe", text: "lila", farbe: "lila" }, { art: "schwebe", text: 12 });
  animiere(t, liste);
  const s = schwebe(container);
  assert.deepEqual(s.map((e) => e.textContent), ["+0", "+1", "+2", "+3", "+4", "+5", "mitte", "grün", "lila", "12"]);
  assert.deepEqual(s.slice(0, 6).map((e) => e.style.getPropertyValue("--theke-versatz")), ["0px", "-12px", "12px", "-6px", "6px", "0px"]);
  assert.deepEqual(s.slice(6).map((e) => e.style.getPropertyValue("--theke-versatz")), ["0px", "0px", "-12px", "12px"],
    "eigener Platz je Anker (Mitte: mitte, lila, 12)");
  // Gleichzeitige Texte am selben Anker stapeln sich je 20 px höher (Platz 0, 1, 2, …; K-092). jsdom hat kein Layout
  // (sicht() = 0×0) → keine Klemmung an den Ausschnitt, kein Kippen des Stapels nach unten.
  assert.deepEqual(s.slice(0, 6).map((e) => e.style.getPropertyValue("--theke-hoch")), ["0px", "20px", "40px", "60px", "80px", "100px"]);
  assert.deepEqual(s.slice(6).map((e) => e.style.getPropertyValue("--theke-hoch")), ["0px", "0px", "20px", "40px"]);
  assert.ok(s[7].classList.contains("theke-farbe-basilikum"));
  assert.ok(![...s[8].classList].some((k) => k.startsWith("theke-farbe-")), "unbekannte Farbe → normal");
  assert.equal(s[7].style.getPropertyValue("--theke-anim-dauer"), "500ms");
  assert.equal(s[0].style.getPropertyValue("--theke-anim-dauer"), "1000ms");
  for (const p of ["--theke-x", "--theke-y", "--theke-b", "--theke-h"]) assert.match(s[0].style.getPropertyValue(p), /^-?\d+(\.\d+)?px$/);
  assert.equal(container.querySelector(".theke-ebene").parentNode, container.querySelector(".theke-inhalt"));
  uhr.vor(600);
  assert.equal(schwebe(container).length, 9, "der 500-ms-Text ist weg");
  uhr.vor(500);
  assert.equal(schwebe(container).length, 0);
  assert.deepEqual(warnungen, []);
}));

test("v3: schwebe – Platz am Anker wird am Ende wieder frei (kleinster freier Platz, kein Hochzählen)", mitUhr(({ t, container, uhr }) => {
  t.empfange(ANIM_BAUM());
  const hoch = () => schwebe(container).map((e) => e.textContent + e.style.getPropertyValue("--theke-hoch"));
  animiere(t, [{ art: "schwebe", text: "a", id: "k" }, { art: "schwebe", text: "b", id: "k", dauer: 300 }, { art: "schwebe", text: "c", id: "k" }]);
  assert.deepEqual(hoch(), ["a0px", "b20px", "c40px"]);
  uhr.vor(400);                                   // b ist weg → Platz 1 frei
  animiere(t, [{ art: "schwebe", text: "d", id: "k" }, { art: "schwebe", text: "e", id: "k" }]);
  assert.deepEqual(hoch(), ["a0px", "c40px", "d20px", "e60px"], "d nimmt den freien Platz 1, e den nächsten");
  uhr.vor(1100);
  assert.deepEqual(hoch(), []);
  animiere(t, [{ art: "schwebe", text: "f", id: "k" }]);
  assert.deepEqual(hoch(), ["f0px"], "nach dem Ende aller: wieder Platz 0");
}));

test("v3: schwebe – leerer Text (auch nur Leerraum, fehlend): kein Element, zählt nicht zum Limit (K-093)", mitUhr(({ t, container, warnungen }) => {
  t.empfange(ANIM_BAUM());
  const liste = [{ art: "schwebe", text: "", id: "k" }, { art: "schwebe", text: "   " }, { art: "schwebe" }, { art: "schwebe", text: "", id: "gibtsnicht" }];
  for (let i = 1; i <= 20; i++) liste.push({ art: "schwebe", text: String(i), id: "k" });
  animiere(t, liste);
  const s = schwebe(container);
  assert.equal(s.length, 20, "20 echte Texte, keiner durch leere verdrängt");
  assert.equal(s[0].textContent, "1");
  assert.equal(s[0].style.getPropertyValue("--theke-hoch"), "0px", "leere Texte belegen keinen Platz");
  assert.deepEqual(warnungen, []);
}));

test("v3: schwebe – höchstens 20 gleichzeitig, der älteste weicht; ersetzt keine Zutat-Animation", mitUhr(({ t, $, container, uhr }) => {
  t.empfange(ANIM_BAUM());
  animiere(t, [{ id: "k", art: "puls" }]);
  const liste = [];
  for (let i = 1; i <= 25; i++) liste.push(i % 2 ? { art: "schwebe", text: String(i), id: "k" } : { art: "schwebe", text: String(i) });
  animiere(t, liste.slice(0, 10));
  uhr.vor(100);
  animiere(t, liste.slice(10));
  const texte = schwebe(container).map((e) => e.textContent);
  assert.equal(texte.length, 20);
  assert.deepEqual(texte, liste.slice(5).map((e) => e.text));
  assert.deepEqual(animKlassen($("k")), ["theke-anim-puls"], "schwebe am Knopf ersetzt dessen puls nicht");
}));

test("v3: neuer baum, schliesse und Entfernen beenden Animationen; nach schliesse entsteht nichts", mitUhr(({ t, $, container }) => {
  t.empfange(ANIM_BAUM());
  animiere(t, [{ id: "l1", art: "funkeln" }, { art: "schwebe", text: "+1" }]);
  assert.equal(container.querySelectorAll(".theke-funken").length, 1);
  const l1 = $("l1");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "liste", kinder: [] }] });
  assert.deepEqual(animKlassen(l1), []);
  assert.equal(container.querySelectorAll(".theke-funken").length, 0, "Funken der entfernten Zutat sind weg");
  assert.equal(schwebe(container).length, 1);
  t.empfange(ANIM_BAUM());
  assert.equal(schwebe(container).length, 0, "neuer baum räumt die Ebene");
  assert.equal(container.querySelectorAll(".theke-ebene").length, 1);
  t.empfange({ v: 1, op: "schliesse" });
  animiere(t, [{ art: "schwebe", text: "+1" }]);
  assert.equal(schwebe(container).length, 0);
}));

test("v3: eigene Animation über registriereAnimation – (el, eintrag, ctx), Aufräumfunktion, Ersetzen", mitUhr(({ PizzaTheke, t, $, uhr, warnungen }) => {
  const protokoll = [];
  PizzaTheke.registriereAnimation("blinken", {
    dauer: 250,
    spiele(el, eintrag, ctx) {
      protokoll.push(["start", el.getAttribute("data-theke-id"), eintrag.id, eintrag.art, ctx.dauer, ctx.reduziert, typeof ctx.klasse, typeof ctx.teil]);
      ctx.klasse(el, "mein-blinken");
      return () => protokoll.push(["ende", el.getAttribute("data-theke-id")]);
    },
  });
  t.empfange(ANIM_BAUM());
  animiere(t, [{ id: "zahl", art: "blinken" }]);
  assert.deepEqual(protokoll, [["start", "zahl", "zahl", "blinken", 250, false, "function", "function"]]);
  assert.ok($("zahl").classList.contains("mein-blinken"));
  uhr.vor(300);
  assert.deepEqual(protokoll.at(-1), ["ende", "zahl"]);
  assert.ok(!$("zahl").classList.contains("mein-blinken"));
  animiere(t, [{ id: "zahl", art: "blinken", dauer: 2000 }, { id: "zahl", art: "puls" }]);
  assert.deepEqual(protokoll.at(-1), ["ende", "zahl"], "puls ersetzt blinken → Aufräumen sofort");
  assert.deepEqual(animKlassen($("zahl")), ["theke-anim-puls"]);
  assert.deepEqual(warnungen, []);
}));

test("v3: uebergang – Ausblenden sofort unbedienbar, danach hidden; Einblenden; ohne uebergang sofort", mitUhr(({ t, $, uhr, ereignisse, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "k", art: "knopf", text: "Kaufen", uebergang: true },
    { id: "s", art: "schild", text: "hart" }] } });
  assert.deepEqual(animKlassen($("k")), [], "erster baum: kein Übergang");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "k", sichtbar: false }, { id: "s", sichtbar: false }] });
  assert.equal($("s").hidden, true, "ohne uebergang sofort weg");
  const k = $("k");
  assert.equal(k.hidden, false, "blendet noch aus");
  assert.ok(k.classList.contains("theke-ueb-aus"));
  assert.ok(k.hasAttribute("inert"));
  k.click();
  assert.deepEqual(ereignisse, [], "während des Ausblendens kein klick");
  animiere(t, [{ id: "k", art: "puls" }]);
  assert.deepEqual(animKlassen(k), ["theke-ueb-aus"], "ausblendende Zutat gilt als versteckt");
  uhr.vor(250);
  assert.equal(k.hidden, true);
  assert.deepEqual(animKlassen(k), []);
  assert.equal(k.hasAttribute("inert"), false);
  // wieder einblenden
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "k", sichtbar: true }] });
  assert.equal(k.hidden, false);
  assert.deepEqual(animKlassen(k), ["theke-ueb-ein"]);
  assert.equal(k.style.getPropertyValue("--theke-anim-dauer"), "200ms");
  uhr.vor(250);
  assert.deepEqual(animKlassen(k), []);
  k.click();
  assert.deepEqual(ereignisse, [{ typ: "klick", id: "k" }]);
  // sichtbar:true mitten im Ausblenden bricht ab
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "k", sichtbar: false }] });
  uhr.vor(100);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "k", sichtbar: true }] });
  uhr.vor(500);
  assert.equal(k.hidden, false, "Abbruch: bleibt sichtbar");
  assert.equal(k.hasAttribute("inert"), false);
  // uebergang(nein) per aendere → wieder hart
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "k", uebergang: false, sichtbar: false }] });
  assert.equal(k.hidden, true);
  assert.deepEqual(warnungen, [], "uebergang ist ein bekanntes Feld");
}));

test("v3: uebergang an Behältern – neu hinzugekommene Kinder blenden ein, bestehende nicht, entfernte sofort weg", mitUhr(({ t, $ }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "liste", art: "stapel", uebergang: true, kinder: [{ id: "a", art: "schild", text: "a" }, { id: "b", art: "schild", text: "b" }] },
    { id: "ab", art: "abschnitt", titel: "Erfolge", uebergang: true, kinder: [] },
    { id: "hart", art: "reihe", kinder: [] },
    { id: "r", art: "reiter", titel: ["A"], gewaehlt: 2, uebergang: true, kinder: [{ id: "p1", art: "schild", text: "eins" }] }] } });
  assert.deepEqual(animKlassen($("a")), [], "erster baum: nichts blendet ein");
  t.empfange({ v: 1, op: "aendere", aenderungen: [
    { id: "liste", kinder: [{ id: "a" }, { id: "c", art: "schild", text: "c" }, { id: "d", art: "schild", text: "d", sichtbar: false }] },
    { id: "ab", kinder: [{ id: "e1", art: "schild", text: "Erste Pizza" }] },
    { id: "hart", kinder: [{ id: "h1", art: "schild", text: "x" }] },
    { id: "r", titel: ["A", "B", "C"], gewaehlt: 2, kinder: [{ id: "p1" }, { id: "p2", art: "schild", text: "zwei" }, { id: "p3", art: "schild", text: "drei" }] }] });
  assert.deepEqual(animKlassen($("p2")), ["theke-ueb-ein"], "reiter ist ein Behälter: neue, gewählte Seite blendet ein (K-091)");
  assert.deepEqual(animKlassen($("p3")), [], "neue, nicht gewählte Seite: nicht gezeigt → nichts");
  assert.deepEqual(animKlassen($("p1")), [], "bestehende Seite nicht");
  assert.equal($("b"), null, "entferntes Kind sofort weg");
  assert.deepEqual(animKlassen($("a")), []);
  assert.deepEqual(animKlassen($("c")), ["theke-ueb-ein"]);
  assert.deepEqual(animKlassen($("d")), [], "verstecktes neues Kind: nichts");
  assert.deepEqual(animKlassen($("e1")), ["theke-ueb-ein"], "abschnitt (Inhalt) blendet ebenfalls ein");
  assert.deepEqual(animKlassen($("h1")), [], "ohne uebergang hart");
}));

test("v3: prefers-reduced-motion – keine Bewegung, funkeln ruhig, schwebe ruhig, uebergang sofort", mitUhr(({ t, $, win, container, uhr }) => {
  win.matchMedia = (q) => ({ matches: /prefers-reduced-motion:\s*reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", uebergang: true, kinder: [
    { id: "k", art: "knopf", text: "Kaufen", uebergang: true }, { id: "z", art: "schild", text: "1" }] } });
  animiere(t, [{ id: "k", art: "puls" }, { id: "k", art: "huepfen" }, { id: "z", art: "wackeln" }, { id: "z", art: "aufpoppen" },
    { id: "z", art: "einblenden" }]);
  assert.deepEqual(animKlassen($("k")), []);
  assert.deepEqual(animKlassen($("z")), []);
  animiere(t, [{ id: "z", art: "funkeln" }, { art: "schwebe", text: "+12", id: "k" }]);
  assert.deepEqual(animKlassen($("z")), ["theke-anim-funkeln-ruhig"]);
  assert.equal(container.querySelectorAll(".theke-funken").length, 0, "keine Funken");
  const s = schwebe(container);
  assert.equal(s.length, 1);
  assert.ok(s[0].classList.contains("theke-schwebe-ruhig"));
  uhr.vor(1100);
  assert.equal(schwebe(container).length, 0, "nach der Dauer weg");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "k", sichtbar: false }, { id: "w", kinder: [{ id: "k" }, { id: "z" }, { id: "n", art: "schild", text: "neu" }] }] });
  assert.equal($("k").hidden, true, "uebergang entfällt → sofort weg");
  assert.deepEqual(animKlassen($("n")), [], "neues Kind ohne Einblenden");
}));

test("v3: uebergang-Behälter + einblenden auf das neue Kind im selben aendere → einblenden ersetzt das Übergangs-Einblenden", mitUhr(({ t, $ }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "liste", art: "stapel", uebergang: true, kinder: [] } });
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "liste", kinder: [{ id: "n", art: "schild", text: "neu" }] }],
    animationen: [{ id: "n", art: "einblenden" }] });
  assert.deepEqual(animKlassen($("n")), ["theke-anim-einblenden"]);
}));

// ====================================================================== v4: Reiter-Seiten, klappbarer Abschnitt, Auswahl, Tastatur, Stile (K-107 … K-113, SPEC §16.7)

const taste = (win, ziel, key, extra = {}) => {
  const ev = new win.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...extra });
  ziel.dispatchEvent(ev);
  return ev;
};

test("v4 K-107 reiter: versteckte Seite → Tab hidden, Ersatzseite ohne Ereignis, Pfeiltasten überspringen", mitUmgebung(({ t, $, win, ereignisse, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "r", art: "reiter", titel: ["A", "B", "C", "D"], gewaehlt: 2, kinder: [
    { id: "p1", art: "schild", text: "1" }, { id: "p2", art: "schild", text: "2" }, { id: "p3", art: "schild", text: "3", sichtbar: false },
    { id: "p4", art: "schild", text: "4" }] } });
  const tabs = () => [...$("r").querySelectorAll("[role=tab]")];
  const gezeigt = () => ["p1", "p2", "p3", "p4"].map((id) => !$(id).classList.contains("theke-reiter-aus"));
  assert.deepEqual(tabs().map((b) => b.hidden), [false, false, true, false], "schon im baum versteckte Seite hat keinen Tab");
  assert.deepEqual(gezeigt(), [false, true, false, false]);
  // gewählte Seite 2 verstecken → nächste sichtbare danach (4, da 3 versteckt), kein Ereignis
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "p2", sichtbar: false }] });
  assert.deepEqual(tabs().map((b) => b.hidden), [false, true, true, false]);
  assert.deepEqual(gezeigt(), [false, false, false, true]);
  assert.deepEqual(tabs().map((b) => b.getAttribute("aria-selected")), ["false", "false", "false", "true"]);
  assert.deepEqual(tabs().map((b) => b.tabIndex), [-1, -1, -1, 0]);
  assert.equal($("r").querySelector("[role=tabpanel]").getAttribute("aria-label"), "D");
  assert.deepEqual(ereignisse, []);
  // auch Seite 4 weg → letzte sichtbare davor (1)
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "p4", sichtbar: false }] });
  assert.deepEqual(gezeigt(), [true, false, false, false]);
  assert.deepEqual(ereignisse, []);
  // alle versteckt → leere Leiste, leere Fläche
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "p1", sichtbar: false }] });
  assert.deepEqual(tabs().map((b) => b.hidden), [true, true, true, true]);
  assert.deepEqual(gezeigt(), [false, false, false, false]);
  assert.equal($("r").querySelector("[role=tabpanel]").hasAttribute("aria-label"), false);
  // zurück: 2 und 4 sichtbar → gewaehlt (2) gilt wieder
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "p2", sichtbar: true }, { id: "p4", sichtbar: true }] });
  assert.deepEqual(tabs().map((b) => b.hidden), [true, false, true, false]);
  assert.deepEqual(gezeigt(), [false, true, false, false]);
  // Pfeiltasten überspringen versteckte Seiten (mit Umlauf), Home/End auf die erste/letzte sichtbare
  taste(win, tabs()[1], "ArrowRight");
  assert.deepEqual(gezeigt(), [false, false, false, true]);
  taste(win, tabs()[3], "ArrowRight");
  assert.deepEqual(gezeigt(), [false, true, false, false], "Umlauf über die versteckten 1 und 3");
  taste(win, tabs()[1], "ArrowLeft");
  assert.deepEqual(gezeigt(), [false, false, false, true]);
  taste(win, tabs()[3], "Home");
  assert.deepEqual(gezeigt(), [false, true, false, false]);
  taste(win, tabs()[1], "End");
  assert.deepEqual(gezeigt(), [false, false, false, true]);
  assert.deepEqual(ereignisse.map((e) => e.wert), [4, 2, 4, 2, 4], "nur Gast-Wechsel senden die echte Seitennummer");
  // Klick auf die Ersatzseite, wenn gewaehlt versteckt ist: sendet die echte Nummer nur bei Wechsel der gezeigten Seite
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "r", gewaehlt: 3 }] });
  assert.deepEqual(gezeigt(), [false, false, false, true], "gewaehlt 3 ist versteckt → 4");
  assert.equal(ereignisse.length, 5);
  tabs()[3].click();
  assert.equal(ereignisse.length, 5, "Klick auf die schon gezeigte Ersatzseite sendet nichts");
  tabs()[1].click();
  assert.deepEqual(ereignisse.at(-1), { typ: "aenderung", id: "r", wert: 2 });
  assert.deepEqual(warnungen, []);
}));

test("v4 K-107 reiter: weich ausblendende Seite (uebergang) – Tab sofort weg, Ersatzseite sofort; gezeigt() stimmt", mitUhr(({ t, $, uhr, ereignisse }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "r", art: "reiter", titel: ["A", "B"], gewaehlt: 1, kinder: [
    { id: "p1", art: "stapel", uebergang: true, kinder: [{ id: "k", art: "knopf", text: "x" }] }, { id: "p2", art: "schild", text: "2" }] } });
  const tabs = () => [...$("r").querySelectorAll("[role=tab]")];
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "p1", sichtbar: false }] });
  assert.equal($("p1").hidden, false, "blendet noch aus");
  assert.ok($("p1").classList.contains("theke-ueb-aus"));
  assert.deepEqual(tabs().map((b) => b.hidden), [true, false], "Tab verschwindet sofort");
  assert.equal($("p2").classList.contains("theke-reiter-aus"), false, "Ersatzseite sofort gezeigt");
  animiere(t, [{ id: "k", art: "puls" }]);
  assert.deepEqual(animKlassen($("k")), [], "Kind der ausblendenden Seite gilt als nicht gezeigt");
  uhr.vor(250);
  assert.equal($("p1").hidden, true);
  assert.deepEqual(tabs().map((b) => b.hidden), [true, false]);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "p1", sichtbar: true }] });
  assert.deepEqual(tabs().map((b) => b.hidden), [false, false]);
  assert.equal($("p1").classList.contains("theke-reiter-aus"), false, "gewaehlt 1 gilt wieder");
  assert.deepEqual(ereignisse, []);
}));

test("v4 K-107 Registry-Hook kindSichtbar: eigener Behälter erfährt sichtbar-Wechsel seiner Kinder (auch in innerem Bereich)", mitUmgebung(({ PizzaTheke, t }) => {
  const protokoll = [];
  PizzaTheke.registriere("kiste", {
    felder: ["kinder"],
    erzeuge(k, ctx) { const el = ctx.dokument.createElement("div"); el.appendChild(ctx.dokument.createElement("div")); return el; },
    aktualisiere(el, f, ctx) { if (f.kinder) ctx.setzeKinder(el.firstChild, f.kinder); },
    kindSichtbar(el, kindEl, ctx) { protokoll.push([ctx.id, kindEl.getAttribute("data-theke-id"), kindEl.hidden]); },
  });
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "ki", art: "kiste", kinder: [{ id: "a", art: "schild", text: "a" }, { id: "b", art: "schild", text: "b", sichtbar: false }] },
    { id: "c", art: "schild", text: "c" }] } });
  assert.deepEqual(protokoll, [], "im Bau noch nicht angehängt → kein Hook (der Behälter zeichnet ohnehin)");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "a", sichtbar: false }, { id: "a", sichtbar: false }, { id: "b", sichtbar: true }, { id: "c", sichtbar: false }] });
  assert.deepEqual(protokoll, [["ki", "a", true], ["ki", "b", false]], "nur echte Wechsel; stapel hat keinen Hook");
}));

test("v4 K-108 abschnitt: klappbar → Kopf-Knopf mit aria-expanded, Klick klappt sofort und sendet aenderung; zu vom Programm sendet nie", mitUmgebung(({ t, $, ereignisse, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "a", art: "abschnitt", titel: "Erledigt", klappbar: true, kinder: [{ id: "k", art: "knopf", text: "x" }] },
    { id: "b", art: "abschnitt", titel: "Fest", kinder: [{ id: "s", art: "schild", text: "y" }] },
    { id: "c", art: "abschnitt", titel: "Zu", klappbar: true, zu: true, kinder: [] },
    { id: "d", art: "abschnitt", titel: "", klappbar: true, kinder: [] }] } });
  const kopf = (id) => $(id).querySelector(".theke-abschnitt-titel");
  const knopf = (id) => kopf(id).querySelector("button");
  const inhalt = (id) => $(id).querySelector(".theke-abschnitt-inhalt");
  assert.equal(kopf("a").tagName, "H3");
  assert.ok(knopf("a"), "klappbar: Knopf im Kopf");
  assert.equal(knopf("a").type, "button");
  assert.equal(knopf("a").textContent, "Erledigt");
  assert.equal(knopf("a").getAttribute("aria-expanded"), "true");
  assert.equal(inhalt("a").hidden, false);
  assert.equal(knopf("b"), null, "nicht klappbar: kein Knopf, Kopf wie bisher");
  assert.equal(kopf("b").textContent, "Fest");
  assert.equal(knopf("c").getAttribute("aria-expanded"), "false");
  assert.equal(inhalt("c").hidden, true, "zu im baum: Inhalt sofort hidden");
  assert.equal(kopf("d").hidden, false, "leerer Titel + klappbar: Kopf (nur Pfeil) bleibt sichtbar");
  assert.equal(knopf("d").textContent, "");

  knopf("a").click();
  assert.equal(inhalt("a").hidden, true, "sofort lokal zugeklappt");
  assert.equal(knopf("a").getAttribute("aria-expanded"), "false");
  assert.deepEqual(ereignisse, [{ typ: "aenderung", id: "a", wert: true }]);
  knopf("a").click();
  assert.equal(inhalt("a").hidden, false);
  assert.deepEqual(ereignisse.at(-1), { typ: "aenderung", id: "a", wert: false });
  // Programm setzt zu → kein Ereignis; nicht klappbar + zu → Inhalt weg, kein Knopf
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "a", zu: true }, { id: "b", zu: true }, { id: "c", zu: false }] });
  assert.equal(inhalt("a").hidden, true);
  assert.equal(knopf("a").getAttribute("aria-expanded"), "false");
  assert.equal(inhalt("b").hidden, true);
  assert.equal(knopf("b"), null);
  assert.equal(inhalt("c").hidden, false);
  assert.equal(ereignisse.length, 2);
  // klappbar nachträglich aus/an; Titel bleibt
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "a", klappbar: false }, { id: "b", klappbar: true, titel: "Jetzt klappbar" }] });
  assert.equal(knopf("a"), null);
  assert.equal(kopf("a").textContent, "Erledigt");
  assert.equal(knopf("b").textContent, "Jetzt klappbar");
  knopf("b").click();
  assert.equal(inhalt("b").hidden, false);
  assert.deepEqual(ereignisse.at(-1), { typ: "aenderung", id: "b", wert: false });
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "b", titel: "" }] });
  assert.equal(kopf("b").hidden, false);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "b", klappbar: false }] });
  assert.equal(kopf("b").hidden, true, "ohne klappbar versteckt der leere Titel den Kopf");
  assert.deepEqual(warnungen, [], "klappbar/zu sind bekannte Felder");
}));

test("v4 K-108 abschnitt: zu → Kinder gelten als nicht gezeigt; mit uebergang blendet der Inhalt weich; Aufräumen", mitUhr(({ t, $, uhr, ereignisse }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "a", art: "abschnitt", titel: "A", klappbar: true, uebergang: true, kinder: [{ id: "k", art: "knopf", text: "x" }] },
    { id: "b", art: "abschnitt", titel: "B", zu: true, kinder: [{ id: "s", art: "schild", text: "y" }] }] } });
  animiere(t, [{ id: "s", art: "puls" }]);
  assert.deepEqual(animKlassen($("s")), [], "Kind eines zugeklappten Abschnitts: nicht gezeigt");
  const inhalt = $("a").querySelector(".theke-abschnitt-inhalt");
  $("a").querySelector("button").click();
  assert.equal(inhalt.hidden, false, "blendet noch aus");
  assert.ok(inhalt.classList.contains("theke-ueb-aus"));
  assert.ok(inhalt.hasAttribute("inert"));
  $("k").click();
  assert.deepEqual(ereignisse, [{ typ: "aenderung", id: "a", wert: true }], "Kind des ausblendenden Inhalts sendet nicht mehr");
  animiere(t, [{ id: "k", art: "puls" }]);
  assert.deepEqual(animKlassen($("k")), []);
  uhr.vor(250);
  assert.equal(inhalt.hidden, true);
  assert.ok(!inhalt.classList.contains("theke-ueb-aus"));
  $("a").querySelector("button").click();
  assert.equal(inhalt.hidden, false);
  assert.deepEqual(animKlassen(inhalt), ["theke-ueb-ein"], "Inhalt blendet ein");
  uhr.vor(250);
  assert.deepEqual(animKlassen(inhalt), []);
  // Timer eines laufenden Ausblendens wird beim Entfernen gelöscht
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "a", zu: true }] });
  assert.ok(inhalt.classList.contains("theke-ueb-aus"));
  assert.equal(uhr.spaeter.size, 1);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "w", kinder: [] }] });
  assert.equal(uhr.spaeter.size, 0, "kein verwaister Timer");
  assert.equal(ereignisse.length, 2);
}));

test("v4 K-109 auswahl: radiogroup, Klick/Pfeile/Home/End senden nur bei Wechsel, Klemmen, aktiv:false", mitUmgebung(({ t, $, win, ereignisse, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "m", art: "auswahl", optionen: ["1×", "10×", "100×", "Max"], gewaehlt: 1, stil: { farbe: "basilikum" } }] } });
  const el = $("m");
  const opt = () => [...el.querySelectorAll("[role=radio]")];
  assert.equal(el.getAttribute("role"), "radiogroup");
  assert.ok(el.classList.contains("theke-farbe-basilikum"));
  assert.deepEqual(opt().map((o) => o.textContent), ["1×", "10×", "100×", "Max"]);
  assert.deepEqual(opt().map((o) => o.tagName + ":" + o.type), Array(4).fill("BUTTON:button"));
  assert.deepEqual(opt().map((o) => o.getAttribute("aria-checked")), ["true", "false", "false", "false"]);
  assert.deepEqual(opt().map((o) => o.tabIndex), [0, -1, -1, -1]);
  assert.deepEqual(opt().map((o) => o.classList.contains("theke-auswahl-option-an")), [true, false, false, false]);

  opt()[1].click();
  assert.deepEqual(opt().map((o) => o.getAttribute("aria-checked")), ["false", "true", "false", "false"], "sofort lokal");
  assert.deepEqual(ereignisse, [{ typ: "aenderung", id: "m", wert: 2 }]);
  opt()[1].click();
  assert.equal(ereignisse.length, 1, "gleiche Option: nichts");
  // Tastatur: Pfeile mit Umlauf, Home/End; Hoch/Runter bleiben unangetastet (gehören einer Tastatur)
  assert.equal(taste(win, opt()[1], "ArrowRight").defaultPrevented, true);
  assert.equal(taste(win, opt()[2], "ArrowRight").defaultPrevented, true);
  taste(win, opt()[3], "ArrowRight");
  taste(win, opt()[0], "ArrowLeft");
  taste(win, opt()[3], "Home");
  taste(win, opt()[0], "End");
  assert.equal(taste(win, opt()[3], "ArrowDown").defaultPrevented, false);
  assert.deepEqual(ereignisse.map((e) => e.wert), [2, 3, 4, 1, 4, 1, 4]);
  assert.equal(win.document.activeElement, opt()[3], "Tastenwahl fokussiert die neue Option");
  // Programm wählt → kein Ereignis; Klemmen auf 1…n; ungültig → 1 + Warnung
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "m", gewaehlt: 2 }] });
  assert.deepEqual(opt().map((o) => o.getAttribute("aria-checked")), ["false", "true", "false", "false"]);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "m", gewaehlt: 9 }] });
  assert.deepEqual(opt().map((o) => o.getAttribute("aria-checked")), ["false", "false", "false", "true"]);
  assert.deepEqual(warnungen, []);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "m", gewaehlt: 0 }] });
  assert.deepEqual(opt().map((o) => o.getAttribute("aria-checked")), ["true", "false", "false", "false"]);
  assert.ok(warnungen.some((w) => /auswahl\.gewaehlt/.test(w)));
  assert.equal(ereignisse.length, 7);
  // optionen als ganze Liste; gewaehlt bleibt roh und wird geklemmt
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "m", gewaehlt: 3, optionen: ["a", "b"] }] });
  assert.deepEqual(opt().map((o) => o.textContent), ["a", "b"]);
  assert.deepEqual(opt().map((o) => o.getAttribute("aria-checked")), ["false", "true"]);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "m", optionen: ["a", "b", "c", "d"] }] });
  assert.deepEqual(opt().map((o) => o.getAttribute("aria-checked")), ["false", "false", "true", "false"], "roh gespeichertes gewaehlt 3 gilt wieder");
  // aktiv:false → alle Knöpfe deaktiviert, kein Ereignis (auch nicht per Klick-Ereignis oder Taste)
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "m", aktiv: false }] });
  assert.deepEqual(opt().map((o) => o.disabled), [true, true, true, true]);
  assert.ok(el.classList.contains("theke-inaktiv"));
  opt()[0].dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
  taste(win, opt()[2], "ArrowRight");
  assert.equal(ereignisse.length, 7);
  assert.deepEqual(opt().map((o) => o.getAttribute("aria-checked")), ["false", "false", "true", "false"]);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "m", aktiv: true }] });
  assert.deepEqual(opt().map((o) => o.disabled), [false, false, false, false]);
  opt()[0].click();
  assert.deepEqual(ereignisse.at(-1), { typ: "aenderung", id: "m", wert: 1 });
  // leere Liste: nichts zu wählen, keine Ausnahme
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "m", optionen: [] }] });
  assert.equal(opt().length, 0);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "m", optionen: "x" }] });
  assert.ok(warnungen.some((w) => /auswahl\.optionen/.test(w)));
}));

test("v4 K-110 tastatur: unsichtbar; keydown auf der Wurzel → taste mit deutschen Sondertasten; Filter; mehrere in Baumreihenfolge", mitUmgebung(({ t, $, win, ereignisse, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "k", art: "knopf", text: "Fangen!" }, { id: "e", art: "eingabe", wert: "" },
    { id: "t1", art: "tastatur" }, { id: "t2", art: "tastatur", aktiv: false }] } });
  const wurzel = t.element;
  assert.equal(wurzel.getAttribute("tabindex"), "-1");
  assert.equal($("t1").hidden, true);
  assert.equal($("t1").getAttribute("aria-hidden"), "true");
  const paare = [[" ", "Leertaste"], ["ArrowLeft", "Links"], ["ArrowRight", "Rechts"], ["ArrowUp", "Hoch"], ["ArrowDown", "Runter"],
    ["Backspace", "Rücktaste"], ["Delete", "Entfernen"], ["Home", "Pos1"], ["End", "Ende"], ["PageUp", "BildHoch"], ["PageDown", "BildRunter"],
    ["Enter", "Enter"], ["Escape", "Escape"], ["Tab", "Tab"], ["F1", "F1"], ["F12", "F12"], ["a", "a"], ["A", "A"], ["1", "1"], ["+", "+"], ["ä", "ä"]];
  for (const [key] of paare) taste(win, wurzel, key);
  assert.deepEqual(ereignisse, paare.map(([, name]) => ({ typ: "taste", id: "t1", taste: name })), "nur die aktive Tastatur t1");
  ereignisse.length = 0;
  // nicht gesendet: Modifikatoren, Dead/Unidentified, Komposition, Wiederholung, Ziel in einer Eingabe
  for (const key of ["Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock", "NumLock", "ScrollLock", "Fn", "Dead", "Unidentified", ""]) taste(win, wurzel, key);
  taste(win, wurzel, "a", { repeat: true });
  taste(win, wurzel, "a", { isComposing: true });
  taste(win, wurzel, "Process", { keyCode: 229 });
  taste(win, $("e"), "a");
  taste(win, $("e"), " ");
  assert.deepEqual(ereignisse, []);
  // K-114: Leertaste/Enter auf einem fokussierten Knopf gehören dem Knopf (kein taste); andere Tasten erreichen die Tastatur
  taste(win, $("k"), " ");
  taste(win, $("k"), "Enter");
  assert.deepEqual(ereignisse, []);
  taste(win, $("k"), "a");
  assert.deepEqual(ereignisse, [{ typ: "taste", id: "t1", taste: "a" }]);
  ereignisse.length = 0;
  // mehrere aktive Tastaturen: Baumreihenfolge, auch nach Umsortieren per kinder
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "t2", aktiv: true }] });
  taste(win, wurzel, "x");
  assert.deepEqual(ereignisse.map((e) => e.id), ["t1", "t2"]);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "w", kinder: [{ id: "t2" }, { id: "k" }, { id: "t1" }] }] });
  ereignisse.length = 0;
  taste(win, wurzel, "x");
  assert.deepEqual(ereignisse.map((e) => e.id), ["t2", "t1"]);
  // inaktiv / entfernt → nichts; nach schliesse nichts
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "t1", aktiv: false }, { id: "w", kinder: [{ id: "k" }, { id: "t1" }] }] });
  ereignisse.length = 0;
  taste(win, wurzel, "x");
  assert.deepEqual(ereignisse, []);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "t1", aktiv: true }] });
  taste(win, wurzel, "y");
  assert.deepEqual(ereignisse, [{ typ: "taste", id: "t1", taste: "y" }]);
  t.empfange({ v: 1, op: "schliesse" });
  taste(win, wurzel, "y");
  assert.equal(ereignisse.length, 1);
  assert.deepEqual(warnungen, [], "aktiv ist ein bekanntes Feld");
}));

test("v4 K-110 tastatur: preventDefault für Leertaste/Pfeile/Pos1/Ende/Bild nur mit aktiver Tastatur und Ziel = Wurzel", mitUmgebung(({ t, $, win }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [{ id: "k", art: "knopf", text: "x" }, { id: "t1", art: "tastatur", aktiv: false }] } });
  const wurzel = t.element;
  assert.equal(taste(win, wurzel, " ").defaultPrevented, false, "keine aktive Tastatur");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "t1", aktiv: true }] });
  for (const key of [" ", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"])
    assert.equal(taste(win, wurzel, key).defaultPrevented, true, key);
  for (const key of ["a", "Enter", "Escape", "Tab", "F5", "Backspace"]) assert.equal(taste(win, wurzel, key).defaultPrevented, false, key);
  assert.equal(taste(win, $("k"), " ").defaultPrevented, false, "fokussierter Knopf behält Leertaste");
  assert.equal(taste(win, $("k"), "Enter").defaultPrevented, false);
  assert.equal(taste(win, $("k"), "ArrowDown").defaultPrevented, false);
}));

const zeigerKlick = (win, ziel, detail = 1) => {
  const ev = new win.MouseEvent("click", { bubbles: true, cancelable: true, detail });
  ziel.dispatchEvent(ev);
  return ev;
};

test("v4 K-114 eine Taste, ein Empfänger: Leertaste/Enter auf fokussierten Bedienelementen und Navigationstasten von Reiter/Auswahl erreichen keine Tastatur", mitUmgebung(({ t, $, win, ereignisse }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "k", art: "knopf", text: "Kaufen" }, { id: "h", art: "haken", text: "Extra", an: false },
    { id: "a", art: "abschnitt", titel: "Mehr", klappbar: true, kinder: [] },
    { id: "r", art: "reiter", titel: ["Eins", "Zwei"], kinder: [{ id: "s1", art: "stapel", kinder: [] }, { id: "s2", art: "stapel", kinder: [] }] },
    { id: "m", art: "auswahl", optionen: ["x1", "x10"], gewaehlt: 1 },
    { id: "t1", art: "tastatur" }] } });
  const box = $("h").querySelector(".theke-haken-box");
  const kopf = $("a").querySelector(".theke-abschnitt-knopf");
  const tab = $("r").querySelectorAll(".theke-reiter-tab")[0];
  const opt = $("m").querySelectorAll(".theke-auswahl-option")[0];
  for (const ziel of [$("k"), box, kopf, tab, opt]) { taste(win, ziel, " "); taste(win, ziel, "Enter"); }
  assert.deepEqual(ereignisse, [], "Leertaste/Enter gehören dem fokussierten Bedienelement");
  // Navigationstasten, die Reiter/Auswahl selbst verarbeiten, ebenso
  taste(win, tab, "ArrowRight");
  taste(win, opt, "ArrowRight");
  assert.deepEqual(ereignisse.filter((e) => e.typ === "taste"), []);
  assert.deepEqual(ereignisse.map((e) => e.id), ["r", "m"]);
  ereignisse.length = 0;
  // Was ein Bedienelement nicht verarbeitet, kommt an (auch auf dem Haken: er ist keine Eingabe)
  taste(win, box, "1");
  taste(win, $("k"), "ArrowDown");
  taste(win, $("m").querySelectorAll(".theke-auswahl-option")[1], "ArrowDown");
  assert.deepEqual(ereignisse, [{ typ: "taste", id: "t1", taste: "1" }, { typ: "taste", id: "t1", taste: "Runter" },
    { typ: "taste", id: "t1", taste: "Runter" }]);
}));

test("v4 K-114 Zeigerklick: Fokus geht vom Bedienelement an die Wurzel (Leertaste danach = nur taste); Tastatur-Klick (detail 0) lässt den Fokus", mitUmgebung(({ t, $, win, doc, ereignisse }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "k", art: "knopf", text: "Kaufen" }, { id: "h", art: "haken", text: "Extra", an: false },
    { id: "e", art: "eingabe", wert: "" }, { id: "s", art: "schild", text: "Text" }, { id: "t1", art: "tastatur" }] } });
  const wurzel = t.element;
  // Maus: Browser fokussiert den Knopf beim Drücken, der Klick gibt den Fokus an die Wurzel
  $("k").focus();
  zeigerKlick(win, $("k"));
  assert.equal(doc.activeElement, wurzel);
  assert.deepEqual(ereignisse, [{ typ: "klick", id: "k" }]);
  ereignisse.length = 0;
  const ev = taste(win, doc.activeElement, " ");
  assert.deepEqual(ereignisse, [{ typ: "taste", id: "t1", taste: "Leertaste" }], "nur taste, kein zweiter Klick");
  assert.equal(ev.defaultPrevented, true, "Wurzel fokussiert → Scrollen unterdrückt");
  ereignisse.length = 0;
  // Haken per Maus (Label-Klick fokussiert die Box, ihr Klick gibt den Fokus zurück)
  const box = $("h").querySelector(".theke-haken-box");
  box.focus();
  box.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
  assert.equal(doc.activeElement, wurzel);
  assert.equal(box.checked, true);
  ereignisse.length = 0;
  // Tastatur-Aktivierung (detail 0): Fokus bleibt auf dem Knopf (Tab + Leertaste bleibt bedienbar)
  $("k").focus();
  zeigerKlick(win, $("k"), 0);
  assert.equal(doc.activeElement, $("k"));
  // Klick auf Eingabe oder Schild: kein Fokuswechsel durch die Theke
  $("e").focus();
  zeigerKlick(win, $("e"));
  assert.equal(doc.activeElement, $("e"));
  zeigerKlick(win, $("s"));
  assert.equal(doc.activeElement, $("e"));
}));

test("v4 K-110 Fokus beim baum: Wurzel wird fokussiert, wenn nichts (oder body) fokussiert ist – sonst kein Fokusdiebstahl", mitUmgebung(({ t, $, doc }) => {
  assert.equal(doc.activeElement, doc.body);
  t.empfange(BAUM);
  assert.equal(doc.activeElement, t.element, "nichts fokussiert → Wurzel");
  $("z2").focus();
  assert.equal(doc.activeElement, $("z2"));
  t.empfange({ v: 1, op: "baum", wurzel: { id: "n", art: "schild", text: "neu" } });
  assert.equal(doc.activeElement, t.element, "neuer baum entfernt das fokussierte Feld → body → Wurzel");
  // etwas außerhalb der Theke (Editor) ist fokussiert → bleibt
  const editor = doc.createElement("textarea");
  doc.body.appendChild(editor);
  editor.focus();
  t.empfange(BAUM);
  assert.equal(doc.activeElement, editor, "kein Fokusdiebstahl");
  editor.remove();
}));

test("v4 K-110 Registry-Hook taste: eigene Zutat bekommt Tastennamen, Rückgabe true zählt als aktiv", mitUmgebung(({ PizzaTheke, t, win, ereignisse }) => {
  PizzaTheke.registriere("lauscher", {
    erzeuge(k, ctx) { return ctx.dokument.createElement("div"); },
    taste(el, name, ctx, e) { ctx.sende("taste", { taste: name, typ2: e.type }); return name === "Leertaste"; },
  });
  t.empfange({ v: 1, op: "baum", wurzel: { id: "l", art: "lauscher" } });
  assert.equal(taste(win, t.element, "ArrowUp").defaultPrevented, false, "Rückgabe false → nicht aktiv → kein preventDefault");
  assert.equal(taste(win, t.element, " ").defaultPrevented, true);
  assert.deepEqual(ereignisse, [{ typ: "taste", id: "l", taste: "Hoch", typ2: "keydown" }, { typ: "taste", id: "l", taste: "Leertaste", typ2: "keydown" }]);
}));

test("v4 K-113 Stile zeilen/mindestbreite: Custom-Properties + Klassen, null entfernt, ungültig ignoriert; knopf-Text im span", mitUmgebung(({ t, $, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "s", art: "schild", text: "lang", stil: { zeilen: 2, mindestbreite: 120 } },
    { id: "k", art: "knopf", text: "Kaufen", stil: { zeilen: 1, mindestbreite: 160.5 } },
    { id: "h", art: "haken", text: "Haken", stil: { zeilen: 3 } },
    { id: "f", art: "fortschritt", wert: 0.5, stil: { zeilen: 2, mindestbreite: "voll" } }] } });
  assert.equal($("s").style.getPropertyValue("--theke-zeilen"), "2");
  assert.ok($("s").classList.contains("theke-hat-zeilen"));
  assert.equal($("s").style.getPropertyValue("--theke-mindestbreite"), "120px");
  assert.ok($("s").classList.contains("theke-hat-mindestbreite"));
  assert.equal($("k").style.getPropertyValue("--theke-mindestbreite"), "160.5px");
  assert.equal($("k").style.getPropertyValue("--theke-zeilen"), "1");
  assert.equal($("k").querySelector(".theke-knopf-text").textContent, "Kaufen");
  assert.equal($("k").textContent, "Kaufen");
  assert.equal($("h").style.getPropertyValue("--theke-zeilen"), "3");
  assert.equal($("f").style.getPropertyValue("--theke-zeilen"), "2", "andere Arten tragen die Property, das CSS ignoriert sie");
  assert.equal($("f").style.getPropertyValue("--theke-mindestbreite"), "100%");
  assert.deepEqual(warnungen, []);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "s", stil: { zeilen: null, mindestbreite: null } }, { id: "k", text: "Teurer kaufen" }] });
  assert.equal($("s").style.getPropertyValue("--theke-zeilen"), "");
  assert.ok(!$("s").classList.contains("theke-hat-zeilen"));
  assert.equal($("s").style.getPropertyValue("--theke-mindestbreite"), "");
  assert.ok(!$("s").classList.contains("theke-hat-mindestbreite"));
  assert.equal($("k").textContent, "Teurer kaufen");
  assert.equal($("k").children.length, 1);
  for (const falsch of [0, -1, 1.5, "2", NaN, Infinity, true]) {
    warnungen.length = 0;
    t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "h", stil: { zeilen: falsch } }] });
    assert.ok(warnungen.some((w) => /stil\.zeilen/.test(w)), String(falsch));
    assert.equal($("h").style.getPropertyValue("--theke-zeilen"), "3", "alter Wert bleibt: " + String(falsch));
  }
  warnungen.length = 0;
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "h", stil: { mindestbreite: "breit" } }] });
  assert.ok(warnungen.some((w) => /stil\.mindestbreite/.test(w)));
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "h", stil: { mindestbreite: 99999 } }] });
  assert.equal($("h").style.getPropertyValue("--theke-mindestbreite"), "4000px", "wie breite geklemmt");
}));

test("v4: keine Feldwarnungen bei vollständigen v4-Knoten", mitUmgebung(({ t, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "a", art: "abschnitt", titel: "T", klappbar: true, zu: true, uebergang: true, kinder: [] },
    { id: "m", art: "auswahl", optionen: ["a"], gewaehlt: 1, aktiv: false, stil: { farbe: "kruste", zeilen: 1, mindestbreite: 10 } },
    { id: "t1", art: "tastatur", aktiv: false, hinweis: "x" },
    { id: "r", art: "reiter", titel: ["A"], gewaehlt: 1, kinder: [{ id: "p", art: "schild", text: "p", sichtbar: false }] }] } });
  assert.deepEqual(warnungen, []);
}));

test("K-115: vollständiger Knoten in kinder ist der ganze Zustand – wiederverwendetes Element fällt auf Standard zurück", mitUmgebung(({ t, $ }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "p", art: "stapel", kinder: [{ id: "c", art: "schild", text: "c", sichtbar: false, hinweis: "h", stil: { farbe: "tomate", breite: 10 } },
      { id: "k", art: "knopf", text: "k", aktiv: false }] },
    { id: "q", art: "abschnitt", titel: "leer", klappbar: true, zu: true, kinder: [] }] } });
  const c = $("c"), k = $("k");
  assert.equal(c.hidden, true);
  // Zutaten wandern von p nach q (q steht vorn in der Nachricht): das Programm sendet sie vollständig, ohne Standardfelder.
  t.empfange({ v: 1, op: "aendere", aenderungen: [
    { id: "q", titel: "voll", kinder: [{ id: "c", art: "schild", text: "c1", stil: { breite: 10 } }, { id: "k", art: "knopf", text: "k" }] },
    { id: "p", kinder: [] }] });
  assert.equal($("c"), c, "Element bleibt erhalten");
  assert.equal($("k"), k);
  assert.equal(c.hidden, false);
  assert.equal(c.textContent, "c1");
  assert.equal(c.getAttribute("title"), null);
  assert.equal(c.className.includes("theke-farbe-"), false);
  assert.equal(c.classList.contains("theke-hat-breite"), true);
  assert.equal(k.disabled, false);
  assert.equal($("q").parentNode !== null, true);
  // Verweis ohne art bleibt ein Teil-Update
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "c", sichtbar: false }] });
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "q", kinder: [{ id: "c" }, { id: "k" }] }] });
  assert.equal(c.hidden, true);
}));

test("K-115: Abschnitt als vollständiger Knoten ohne klappbar/zu → aufgeklappt, nicht klappbar", mitUmgebung(({ t, $ }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "a", art: "abschnitt", titel: "A", klappbar: true, zu: true, kinder: [{ id: "s", art: "schild", text: "x" }] }] } });
  const a = $("a");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "w", kinder: [{ id: "a", art: "abschnitt", titel: "A", kinder: [{ id: "s", art: "schild", text: "x" }] }] }] });
  assert.equal($("a"), a);
  assert.equal(a.querySelector(".theke-abschnitt-knopf"), null, "nicht mehr klappbar");
  assert.equal($("s").parentNode.hidden, false, "aufgeklappt");
}));

// ------------------------------------------------------------------ Theke v6 (K-120 … K-124)
test("v6 K-120 Stil senkrecht: Klasse theke-senkrecht-*, null entfernt, ungültig ignoriert", mitUmgebung(({ t, $, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "r", art: "reihe", stil: { senkrecht: "oben" }, kinder: [
    { id: "a", art: "stapel", stil: { senkrecht: "strecken" }, kinder: [] }, { id: "b", art: "knopf", text: "b" }] } });
  assert.ok($("r").classList.contains("theke-senkrecht-oben"));
  assert.ok($("a").classList.contains("theke-senkrecht-strecken"));
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "r", stil: { senkrecht: "unten" } }, { id: "a", stil: { senkrecht: null } }] });
  assert.ok($("r").classList.contains("theke-senkrecht-unten") && !$("r").classList.contains("theke-senkrecht-oben"));
  assert.equal([...$("a").classList].some((k) => k.startsWith("theke-senkrecht-")), false);
  assert.deepEqual(warnungen, []);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "r", stil: { senkrecht: "links" } }] });
  assert.ok(warnungen.some((w) => /stil\.senkrecht/.test(w)));
  assert.ok($("r").classList.contains("theke-senkrecht-unten"), "alter Wert bleibt");
  // K-115: ganzer Knoten ohne stil → senkrecht zurückgesetzt
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "r", kinder: [{ id: "a", art: "stapel", kinder: [] }, { id: "b" }] }] });
  t.empfange({ v: 1, op: "baum", wurzel: { id: "r", art: "reihe", kinder: [] } });
  assert.equal([...$("r").classList].some((k) => k.startsWith("theke-senkrecht-")), false);
}));

test("v6 K-121 zeilen: Abschnitt-Titel (auch klappbar) und Tabellenzellen tragen den Text in einem span", mitUmgebung(({ t, $ }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "a", art: "abschnitt", titel: "Titel A", stil: { zeilen: 1 }, kinder: [] },
    { id: "k", art: "abschnitt", titel: "Klapp", klappbar: true, stil: { zeilen: 2 }, kinder: [] },
    { id: "tb", art: "tabelle", spalten: ["Name", "€"], zeilen: [["Margherita", "8,00 €"], ["x"]], stil: { zeilen: 1 } }] } });
  assert.ok($("a").classList.contains("theke-hat-zeilen"));
  assert.equal($("a").querySelector(".theke-abschnitt-titel").textContent, "Titel A");
  assert.equal($("a").querySelector(".theke-abschnitt-titel").classList.contains("theke-abschnitt-titel-klappbar"), false);
  const kt = $("k").querySelector(".theke-abschnitt-titel");
  assert.ok(kt.classList.contains("theke-abschnitt-titel-klappbar"));
  assert.equal(kt.querySelector(".theke-abschnitt-knopf > .theke-abschnitt-knopf-text").textContent, "Klapp");
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "k", titel: "Neu", klappbar: false }] });
  assert.equal(kt.textContent, "Neu");
  assert.equal(kt.classList.contains("theke-abschnitt-titel-klappbar"), false);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "k", klappbar: true }] });
  assert.equal(kt.querySelector(".theke-abschnitt-knopf-text").textContent, "Neu");
  const zellen = [...$("tb").querySelectorAll("th, td")];
  assert.deepEqual(zellen.map((z) => z.textContent), ["Name", "€", "Margherita", "8,00 €", "x", ""]);
  assert.ok(zellen.every((z) => z.children.length === 1 && z.firstChild.className === "theke-tabelle-text"));
  assert.ok($("tb").classList.contains("theke-hat-zeilen"));
}));

test("v6 K-124 marke: Badge am Tab der Seite, folgt aendere der Seite, leer = kein Badge, außerhalb eines Reiters nur gemerkt", mitUmgebung(({ t, $, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "r", art: "reiter", titel: ["Backstube", "Imperium"], gewaehlt: 1, kinder: [
      { id: "p1", art: "stapel", marke: "neu", kinder: [] }, { id: "p2", art: "stapel", kinder: [] }] },
    { id: "k", art: "knopf", text: "k", marke: "!" }] } });
  const tabs = [...$("r").querySelectorAll(".theke-reiter-tab")];
  const marke = (i) => tabs[i].querySelector(".theke-reiter-marke");
  assert.equal(tabs[0].querySelector(".theke-reiter-tab-text").textContent, "Backstube");
  assert.equal(marke(0).textContent, "neu");
  assert.equal(marke(0).hidden, false);
  assert.equal(tabs[0].getAttribute("aria-label"), "Backstube (neu)");
  assert.equal(marke(1).hidden, true);
  assert.equal(tabs[1].getAttribute("aria-label"), null);
  assert.equal($("r").querySelector(".theke-reiter-seiten").getAttribute("aria-label"), "Backstube");
  assert.equal($("k").getAttribute("data-theke-marke"), "!", "außerhalb eines Reiters nur gemerkt");
  assert.equal($("k").querySelector(".theke-reiter-marke"), null);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "p2", marke: "⭐ 3" }, { id: "p1", marke: "" }] });
  assert.equal(marke(1).textContent, "⭐ 3");
  assert.equal(marke(1).hidden, false);
  assert.equal(marke(0).hidden, true);
  assert.equal(tabs[1].getAttribute("aria-label"), "Imperium (⭐ 3)");
  // Seite wandert hinaus → Tab ohne Marke; ganze Knoten ohne marke (K-115) → keine Marke
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "r", kinder: [{ id: "p1", art: "stapel", kinder: [] }, { id: "p2", art: "stapel", kinder: [] }] }] });
  const tabs2 = [...$("r").querySelectorAll(".theke-reiter-tab")];
  assert.ok(tabs2.every((x) => x.querySelector(".theke-reiter-marke").hidden));
  assert.deepEqual(warnungen, []);
}));

// ------------------------------------------------------------------ Theke v7 (K-126)
test("v7 K-126 Stil spalten: colgroup mit Prozent-Breiten nach Gewicht, fehlende Gewichte 1, überzählige entfallen, null entfernt, ungültig ignoriert", mitUmgebung(({ t, $, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "tb", art: "tabelle", spalten: ["", "Erfolg", "Ziel"], zeilen: [["🍕", "Erste Pizza", "1"]], stil: { spalten: [1, 6, 3] } },
    { id: "s", art: "schild", text: "x", stil: { spalten: [1, 2] } }] } });
  const tab = $("tb").querySelector("table");
  const breiten = () => [...tab.querySelectorAll(":scope > colgroup > col")].map((c) => c.style.width);
  assert.ok($("tb").classList.contains("theke-hat-spalten"));
  assert.equal(tab.firstChild.nodeName, "COLGROUP");
  assert.deepEqual(breiten(), ["10%", "60%", "30%"]);
  assert.equal($("s").querySelector("colgroup"), null, "andere Zutaten ignorieren den Stil");
  // mehr Spalten als Gewichte → 1; Text ändern lässt die Breiten stehen
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "tb", spalten: ["a", "b", "c", "d"], zeilen: [["sehr langer Text", "2", "3", "4"]] }] });
  assert.deepEqual(breiten(), ["9.0909%", "54.5455%", "27.2727%", "9.0909%"]);
  assert.equal(tab.querySelectorAll("colgroup").length, 1);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "tb", stil: { spalten: [1, 1, 1, 1, 9] } }] });
  assert.deepEqual(breiten(), ["25%", "25%", "25%", "25%"], "überzählige Gewichte entfallen");
  for (const falsch of [[], [1, 0], [1, "2"], 3, "1,2", [1, -1]]) {
    t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "tb", stil: { spalten: falsch } }] });
    assert.deepEqual(breiten(), ["25%", "25%", "25%", "25%"], "alter Wert bleibt: " + JSON.stringify(falsch));
  }
  assert.ok(warnungen.some((w) => /stil\.spalten/.test(w)));
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "tb", stil: { spalten: null } }] });
  assert.ok(!$("tb").classList.contains("theke-hat-spalten"));
  assert.equal(tab.querySelector("colgroup"), null);
  // K-115: ganzer Knoten ohne stil.spalten → keine Gewichte
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "tb", stil: { spalten: [2, 1] } }] });
  assert.deepEqual(breiten(), ["40%", "20%", "20%", "20%"]);
  t.empfange({ v: 1, op: "aendere", aenderungen: [{ id: "w", kinder: [{ id: "tb", art: "tabelle", spalten: ["a"], zeilen: [] }] }] });
  assert.equal($("tb").querySelector("colgroup"), null);
  assert.ok(!$("tb").classList.contains("theke-hat-spalten"));
}));

// ------------------------------------------------------------------ Hülle des nativen Hosts (fenster.html/fenster.js)
test("fenster.js: kein Browser-Kontextmenü („Neu laden“ leerte das Fenster) außer in Textfeldern", () => {
  const fs = require("node:fs");
  const dir = path.dirname(THEKE);
  const dom = new JSDOM('<!doctype html><div id="theke"></div>', { runScripts: "outside-only" });
  const post = [];
  dom.window.ipc = { postMessage: (t) => post.push(JSON.parse(t)) };
  for (const f of ["theke.js", "fenster.js"]) dom.window.eval(fs.readFileSync(path.join(dir, f), "utf8"));
  assert.deepEqual(post, [{ typ: "bereit" }]);
  dom.window.pizzaThekeEmpfange(JSON.stringify(BAUM));
  const doc = dom.window.document;
  const menue = (el) => el.dispatchEvent(new dom.window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  assert.equal(menue(doc.querySelector("input[type=text]")), true, "Textfeld: Kopieren/Einfügen bleibt");
  for (const el of [doc.body, doc.documentElement, doc.querySelector("button"), doc.querySelector("input[type=checkbox]")]) {
    assert.equal(menue(el), false, el.tagName);
  }
});

test("fenster.js: Ereignisse warten, bis das Programm wartet – Tippen und X während eines Rückrufs (K-182)", () => {
  const fs = require("node:fs");
  const dir = path.dirname(THEKE);
  const dom = new JSDOM('<!doctype html><div id="theke"></div>', { runScripts: "outside-only", pretendToBeVisual: true });
  const win = dom.window, post = [];
  win.ipc = { postMessage: (t) => post.push(JSON.parse(t)) };
  for (const f of ["theke.js", "fenster.js"]) win.eval(fs.readFileSync(path.join(dir, f), "utf8"));
  const an = (n) => win.pizzaThekeEmpfange(JSON.stringify(n));
  const hole = () => { post.length = 0; an({ op: "warte" }); return post.slice(); };
  const el = () => win.document.querySelector("input");
  const enter = () => el().dispatchEvent(new win.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  an({ v: 1, op: "baum", wurzel: { id: "e", art: "eingabe" } });
  assert.deepEqual(hole(), [], "noch nichts da");
  tippe({ win }, el(), "hallo");
  assert.deepEqual(post, [{ typ: "aenderung", id: "e", wert: "hallo" }], "das Programm wartet: sofort");
  enter();
  assert.equal(post.length, 1, "je Warten genau ein Ereignis");
  assert.deepEqual(hole(), [{ typ: "enter", id: "e", wert: "hallo" }]);
  // langsamer Rückruf: weitergetippt, danach leert das Programm das Feld
  tippe({ win }, el(), "hallox");
  an({ v: 1, op: "aendere", aenderungen: [{ id: "e", wert: "" }] });
  assert.equal(el().value, "x", "Taste geht nicht verloren");
  assert.equal(post.length, 1);
  // X während des Rückrufs: hinter den wartenden Ereignissen, einmal
  an({ op: "geschlossen" });
  an({ op: "geschlossen" });
  assert.deepEqual(hole(), [{ typ: "aenderung", id: "e", wert: "x" }], "nachgeführter Wert");
  assert.deepEqual(hole(), [{ typ: "geschlossen" }]);
  assert.deepEqual(hole(), []);
  win.close();
});

test("fenster.js: Zurück-Taste hinter die wartenden Ereignisse, ein Verweis sofort hinaus und nie ans Programm (K-184, K-186)", () => {
  const fs = require("node:fs");
  const dir = path.dirname(THEKE);
  const dom = new JSDOM('<!doctype html><div id="theke"></div>', { runScripts: "outside-only", pretendToBeVisual: true });
  const win = dom.window, post = [];
  win.ipc = { postMessage: (t) => post.push(JSON.parse(t)) };
  for (const f of ["theke.js", "fenster.js"]) win.eval(fs.readFileSync(path.join(dir, f), "utf8"));
  const an = (n) => win.pizzaThekeEmpfange(JSON.stringify(n));
  an({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [{ id: "k", art: "knopf", text: "k" }, { id: "v", art: "verweis", text: "v", url: "https://a.example/" }] } });
  post.length = 0;
  win.document.querySelector("button").click();
  an({ op: "zurueck" });
  win.document.querySelector("a").click();
  assert.deepEqual(post, [{ typ: "oeffne", url: "https://a.example/" }], "auch während das Programm rechnet");
  for (const soll of [{ typ: "klick", id: "k" }, { typ: "zurueck" }]) {
    post.length = 0;
    an({ op: "warte" });
    assert.deepEqual(post, [soll]);
  }
  win.close();
});

test("fenster.js: gestaute Schläge eines Takts werden ein Ereignis (K-084)", async () => {
  const fs = require("node:fs");
  const dir = path.dirname(THEKE);
  const dom = new JSDOM('<!doctype html><div id="theke"></div>', { runScripts: "outside-only", pretendToBeVisual: true });
  const win = dom.window, post = [];
  win.ipc = { postMessage: (t) => post.push(JSON.parse(t)) };
  for (const f of ["theke.js", "fenster.js"]) win.eval(fs.readFileSync(path.join(dir, f), "utf8"));
  const an = (n) => win.pizzaThekeEmpfange(JSON.stringify(n));
  an({ v: 1, op: "baum", wurzel: { id: "t", art: "takt", intervall: 100 } });
  await new Promise((ok) => setTimeout(ok, 450));
  post.length = 0;
  an({ op: "warte" });
  assert.equal(post.length, 1);
  assert.equal(post[0].typ, "takt");
  assert.ok(post[0].anzahl >= 2, "anzahl " + post[0].anzahl);
  const n = post.length;
  an({ op: "warte" });
  assert.equal(post.length, n, "nichts blieb liegen");
  win.close();
});

// ------------------------------------------------------------------ Bedienung im Browser: Umbau, Fokus, Eingabe
const umbau = (t, ...aenderungen) => t.empfange({ v: 1, op: "aendere", aenderungen });
const tippe = ({ win }, el, text, marke = text.length) => {
  el.value = text;
  el.setSelectionRange(marke, marke);
  el.dispatchEvent(new win.Event("input", { bubbles: true }));
};

test("Umbau: aus einer Gruppe herausgehobener Knopf bleibt bedienbar, auch wenn die Gruppe danach neu gebaut wird (K-115)", mitUmgebung(({ t, $, ereignisse, warnungen }) => {
  const kauf = { id: "kauf", art: "knopf", text: "Kaufen" }, um = { id: "um", art: "knopf", text: "Umbauen" };
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [um, { id: "g", art: "stapel", kinder: [kauf] }] } });
  const el = $("kauf");
  umbau(t, { id: "w", kinder: [um, kauf, { id: "g", art: "stapel", kinder: [] }] });
  assert.equal($("kauf"), el, "Element wiederverwendet");
  assert.equal(el.parentNode, $("w"));
  el.click();
  umbau(t, { id: "kauf", text: "Mehr" });
  assert.equal(el.textContent, "Mehr");
  assert.deepEqual(ereignisse, [{ typ: "klick", id: "kauf" }]);
  assert.deepEqual(warnungen, []);
}));

test("Umbau: vertauschte Schachtelung (a in b statt b in a) behält beide Anmeldungen", mitUmgebung(({ t, $, warnungen }) => {
  const s = (id, ...kinder) => ({ id, art: "stapel", kinder });
  const k = { id: "k", art: "knopf", text: "k" };
  t.empfange({ v: 1, op: "baum", wurzel: s("w", s("a", s("b", k))) });
  umbau(t, { id: "w", kinder: [s("b", s("a", k))] });
  assert.equal($("a").parentNode, $("b"));
  assert.equal($("k").parentNode, $("a"));
  umbau(t, { id: "a", hinweis: "A" }, { id: "b", hinweis: "B" }, { id: "k", text: "neu" });
  assert.deepEqual([$("a").title, $("b").title, $("k").textContent], ["A", "B", "neu"]);
  assert.deepEqual(warnungen, []);
}));

test("Umbau: fokussierte Eingabe verlässt das DOM nicht, wenn davor etwas wegfällt oder sich die Reihenfolge ändert", mitUmgebung(({ t, $, win, doc }) => {
  const s = (id) => ({ id, art: "schild", text: id }), e = { id: "e", art: "eingabe" };
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [s("a"), s("b"), e, s("c")] } });
  $("e").focus();
  let weg = 0;
  $("e").addEventListener("blur", () => weg++);
  const reihenfolge = () => [...$("w").children].map((x) => x.getAttribute("data-theke-id")).join("");
  for (const soll of ["be", "ceab", "eabc", "abce", "cbea"]) {
    umbau(t, { id: "w", kinder: [...soll].map((id) => (id === "e" ? e : s(id))) });
    assert.equal(reihenfolge(), soll);
    assert.equal(doc.activeElement, $("e"), soll);
  }
  assert.equal(weg, 0, "nie den Fokus verloren");
  // in einen anderen Behälter verschoben: Fokus kommt zurück
  umbau(t, { id: "w", kinder: [s("a"), { id: "g", art: "stapel", kinder: [e] }] });
  assert.equal(doc.activeElement, $("e"));
  assert.equal($("e").parentNode, $("g"));
}));

test("Fokus: wird das fokussierte Element inaktiv, versteckt oder entfernt, hört die Tastatur weiter (Fokus an die Wurzel)", mitUmgebung(({ t, $, win, doc, ereignisse }) => {
  const k = { id: "k", art: "knopf", text: "Start" }, ta = { id: "ta", art: "tastatur" };
  const faelle = {
    inaktiv: [{ id: "k", aktiv: false }],
    versteckt: [{ id: "k", sichtbar: false }],
    "Reihe versteckt": [{ id: "r", sichtbar: false }],
    "weich versteckt": [{ id: "r", uebergang: true }, { id: "r", sichtbar: false }],
    entfernt: [{ id: "r", kinder: [] }],
  };
  for (const [name, aenderungen] of Object.entries(faelle)) {
    t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [ta, { id: "r", art: "reihe", kinder: [k] }] } });
    $("k").focus();
    umbau(t, ...aenderungen);
    assert.equal(doc.activeElement, t.element, name);
    ereignisse.length = 0;
    doc.activeElement.dispatchEvent(new win.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    assert.deepEqual(ereignisse, [{ typ: "taste", id: "ta", taste: "Links" }], name);
  }
  // Element bleibt bedienbar → Fokus bleibt; Fokus außerhalb der Theke wird nie geholt
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [ta, k] } });
  $("k").focus();
  umbau(t, { id: "k", text: "Weiter" });
  assert.equal(doc.activeElement, $("k"));
  const editor = doc.body.appendChild(doc.createElement("textarea"));
  editor.focus();
  umbau(t, { id: "k", aktiv: false });
  assert.equal(doc.activeElement, editor);
  // ohne Tastatur im Baum braucht die Wurzel den Fokus nicht: Tab soll an der alten Stelle weitergehen, nicht von vorn
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [k] } });
  $("k").focus();
  umbau(t, { id: "k", sichtbar: false });
  assert.notEqual(doc.activeElement, t.element);
}));

test("Fokus: Auswahl mit kürzerer Optionenliste → die jetzt gewählte Option", mitUmgebung(({ t, $, doc }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "a", art: "auswahl", optionen: ["x", "y", "z"], gewaehlt: 3 } });
  $("a").children[2].focus();
  umbau(t, { id: "a", optionen: ["p", "q"], gewaehlt: 1 });
  assert.equal(doc.activeElement, $("a").children[0]);
}));

test("Eingabe: Schreibmarke bleibt an ihrer Stelle, wenn das Programm den Text umschreibt", mitUmgebung((u) => {
  const { t, $ } = u;
  t.empfange({ v: 1, op: "baum", wurzel: { id: "e", art: "eingabe" } });
  const el = $("e");
  el.focus();
  // [getippt, Marke, vom Programm, Marke danach]
  for (const [text, marke, neu, soll] of [
    ["xPIZZA", 1, "XPIZZA", 1],            // Großschreibung
    ["12a34", 3, "1234", 2],               // Zeichen herausgefiltert
    ["12345", 4, "12.345", 5],             // Tausenderpunkt davor
    ["1234", 4, "1.234", 5],               // am Ende bleibt am Ende
    ["ab", 0, "abc", 0],
    ["abcd", 3, "", 0],
  ]) {
    tippe(u, el, text, marke);
    umbau(t, { id: "e", wert: neu });
    assert.deepEqual([el.value, el.selectionStart, el.selectionEnd], [neu, soll, soll], `${text}@${marke} → ${neu}`);
  }
}));

/** Einbettung wie im Playground: das Programm holt Ereignisse einzeln ab, der Rest wartet in der Schlange. */
function mitSchlange(fn) {
  return () => {
    const schlange = [];
    const u = umbauUmgebung(schlange);
    try { fn(u, schlange); } finally { u.ende(); }
  };
}
const umbauUmgebung = (schlange) => umgebung({ sende: (e) => schlange.push(e), unterwegs: () => schlange });

test("Eingabe: Tasten während eines Rückrufs gehen nicht verloren, Feld und Programm stimmen überein", mitSchlange((u, schlange) => {
  const { t, $ } = u;
  t.empfange({ v: 1, op: "baum", wurzel: { id: "e", art: "eingabe" } });
  const el = $("e");
  // Chat: Enter mit „hallo“, während des Rückrufs x getippt, dann leert das Programm das Feld
  tippe(u, el, "hallo");
  schlange.shift();
  el.dispatchEvent(new u.win.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  assert.equal(JSON.stringify(schlange.shift()), '{"typ":"enter","id":"e","wert":"hallo"}');
  tippe(u, el, "hallox");
  tippe(u, el, "halloxy");
  umbau(t, { id: "e", wert: "" });
  assert.equal(el.value, "xy");
  assert.deepEqual(schlange.map((e) => e.wert), ["x", "xy"], "das Programm bekommt den Text, der im Feld steht");
  schlange.length = 0;
  // Großschreibung bei schnellem Tippen: jede Antwort kommt erst, wenn schon weitergetippt wurde
  umbau(t, { id: "e", wert: "" });
  let programm = "";
  for (const z of "margheritamitvielkaese") {
    tippe(u, el, el.value + z);
    if (schlange.length < 3) continue;
    programm = schlange.shift().wert.toUpperCase();
    umbau(t, { id: "e", wert: programm });
  }
  while (schlange.length) { programm = schlange.shift().wert.toUpperCase(); umbau(t, { id: "e", wert: programm }); }
  assert.equal(el.value, "MARGHERITAMITVIELKAESE");
  assert.equal(programm, el.value);
  // ganzer Knoten mit altem Wert (leeren/hinzu, K-115) überschreibt neueren Text nicht
  tippe(u, el, "a"); schlange.shift();
  tippe(u, el, "ab");
  umbau(t, { id: "e", art: "eingabe", wert: "a" });
  assert.equal(el.value, "ab");
  // Emoji werden beim Übertragen nie zerteilt (🍕/🍔 teilen sich die erste Hälfte)
  schlange.length = 0;
  tippe(u, el, "🍕"); schlange.shift();
  tippe(u, el, "🍔");
  umbau(t, { id: "e", wert: "" });
  assert.equal(el.value, "🍔");
}));

test("Eingabe: Komposition (IME, Handy-Tastatur) – das Programm schreibt erst danach ins Feld", mitUmgebung((u) => {
  const { t, $, win, ereignisse } = u;
  t.empfange({ v: 1, op: "baum", wurzel: { id: "e", art: "eingabe" } });
  const el = $("e");
  el.focus();
  el.dispatchEvent(new win.Event("compositionstart"));
  for (const text of ["k", "ka", "kafe"]) {
    tippe(u, el, text);
    umbau(t, { id: "e", wert: text.toUpperCase() });
    assert.equal(el.value, text, "während der Komposition unberührt");
  }
  el.dispatchEvent(new win.Event("compositionend"));
  assert.equal(el.value, "KAFE");
  assert.deepEqual(ereignisse.map((e) => e.wert), ["k", "ka", "kafe"], "aenderung kommt weiter bei jeder Eingabe");
  // überholte Antwort: nach ihr wurde weitergetippt → nicht mehr anwenden
  el.dispatchEvent(new win.Event("compositionstart"));
  tippe(u, el, "KAFEx");
  umbau(t, { id: "e", wert: "" });
  tippe(u, el, "KAFExy");
  el.dispatchEvent(new win.Event("compositionend"));
  assert.equal(el.value, "KAFExy");
}));

// ---- Kontrast: gerechnet aus den Farben der echten theke.css, je Farbwelt-Block (dunkel steht dort zweimal: data-theme und Systemwunsch)
const CSS = require("node:fs").readFileSync(path.join(path.dirname(THEKE), "theke.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const REGELN = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, wahl, inhalt]) => ({ wahl: wahl.trim(), werte: Object.fromEntries(
  inhalt.split(";").map((z) => z.trim()).filter(Boolean).map((z) => [z.slice(0, z.indexOf(":")).trim(), z.slice(z.indexOf(":") + 1).trim()])) }));
const FARBWELTEN = REGELN.filter((r) => r.werte["--theke-grund"]);
const NACHT = 2;   // K-208: steht hinter data-theme="dark"
const helligkeit = (hex) => {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const kontrast = (a, b) => { const [x, y] = [helligkeit(a), helligkeit(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test("Kontrast: Knopfschrift mindestens 4,5:1 in beiden Farbwelten – normal, beim Zeigen und gedrückt", () => {
  assert.deepEqual(FARBWELTEN.map((r) => r.werte["color-scheme"]), ["light", "dark", "dark", "dark"]);
  assert.match(FARBWELTEN[NACHT].wahl, /data-stimmung="nacht"/);
  assert.deepEqual(FARBWELTEN[3].werte, FARBWELTEN[1].werte, "beide dunklen Blöcke sind gleich");
  // Die Rechnung gilt nur, solange der Knopf genau diese Farben nimmt (gedrückt: keine eigene, also normal oder hover)
  const grund = REGELN.filter((r) => /\.theke-knopf(?![\w-])/.test(r.wahl) && !/:disabled$/.test(r.wahl))
    .flatMap((r) => ["background", "background-color", "color", "opacity", "filter"].filter((k) => r.werte[k]).map((k) => r.wahl + " " + k + " " + r.werte[k]));
  assert.deepEqual(grund, [".theke-knopf background var(--theke-ton)", ".theke-knopf color var(--theke-ton-text)",
    ".theke-knopf:hover:not(:disabled) background var(--theke-ton-hover)",
    '.theke .theke-knopf[class*="theke-hintergrund-"]:not(:disabled) color var(--theke-text)']);   // Fläche: siehe Test zu hintergrund
  for (const { werte } of FARBWELTEN) for (const ton of ["tomate", "basilikum", "kruste", "mozzarella"]) for (const zustand of ["", "-hover"]) {
    const k = kontrast(werte[`--theke-${ton}-text`], werte[`--theke-${ton}${zustand}`]);
    assert.ok(k >= 4.5, `${werte["color-scheme"]}: ${ton}${zustand} nur ${k.toFixed(2)}:1`);
  }
});

test("v9 K-208 Kontrast: Verlauf der Nacht-Knöpfe trägt die Knopfschrift an beiden Enden", () => {
  const schrift = FARBWELTEN[NACHT].werte["--theke-tomate-text"], verlauf = REGELN.filter((r) => /nacht/.test(r.wahl) && /knopf/.test(r.wahl) && r.werte["background-image"]);
  assert.equal(verlauf.length, 2);
  for (const r of verlauf) for (const f of r.werte["background-image"].match(/#[0-9a-f]{6}/g)) assert.ok(kontrast(schrift, f) >= 4.5, f);
});

test("v9 K-208 stimmung: gilt für die ganze Theke, geht dem Thema vor, endet mit karton und neuem Baum", mitUmgebung(({ t, $, warnungen }) => {
  const stand = () => [t.element.getAttribute("data-theme"), t.element.getAttribute("data-stimmung")];
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", stil: { stimmung: "nacht" }, kinder: [{ id: "k", art: "stapel", stil: { stimmung: "hell" }, kinder: [] }] } });
  assert.deepEqual(stand(), ["dark", "nacht"]);           // nur die gezeigte Zutat zählt
  umbau(t, { id: "w", stil: { stimmung: "hell" } });
  assert.deepEqual(stand(), ["light", "hell"]);
  t.setzeThema("dunkel");
  assert.deepEqual(stand(), ["light", "hell"]);
  umbau(t, { id: "w", stil: { stimmung: null } });
  assert.deepEqual(stand(), ["dark", null]);
  umbau(t, { id: "w", stil: { stimmung: "nacht" } });
  t.empfange({ v: 1, op: "baum", wurzel: { id: "x", art: "stapel", kinder: [] } });
  assert.deepEqual(stand(), ["dark", null]);
}));

test("v9 K-209 rundung und zeichenart", mitUmgebung(({ t, $ }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [{ id: "s", art: "schild", text: "a", stil: { rundung: 99 } },
    { id: "b", art: "raster", zeilen: 1, spalten: 2, zellen: [[0, { z: "x", l: "leise", r: "tomate" }], [1, { z: "y", l: "quatsch" }]] }] } });
  assert.equal($("s").style.getPropertyValue("--theke-rundung"), "99px");
  assert.ok($("s").classList.contains("theke-hat-rundung"));
  umbau(t, { id: "s", stil: { rundung: null } });
  assert.ok(!$("s").classList.contains("theke-hat-rundung"));
  assert.equal($("b").querySelectorAll(".theke-zelle-leise").length, 1);
  umbau(t, { id: "b", zellen: [[0, { z: "x" }]] });
  assert.equal($("b").querySelectorAll(".theke-zelle-leise").length, 0);
}));

test("Kontrast: Balken, Haken und Reiterstrich heben sich ab (3:1), Schrift in Tonfarbe bleibt lesbar (4,5:1)", () => {
  for (const { werte } of FARBWELTEN) for (const ton of ["tomate", "basilikum"]) for (const flaeche of ["grund", "flaeche", "flaeche-2"]) {
    const gegen = (name) => kontrast(werte["--theke-" + name], werte["--theke-" + flaeche]);
    assert.ok(gegen(ton) >= 3, `${werte["color-scheme"]}: ${ton} auf ${flaeche} nur ${gegen(ton).toFixed(2)}:1`);
    assert.ok(gegen(ton + "-schrift") >= 4.5, `${werte["color-scheme"]}: ${ton}-schrift auf ${flaeche} nur ${gegen(ton + "-schrift").toFixed(2)}:1`);
  }
});

test("Kontrast: jede Schrift auf stil hintergrund mindestens 4,5:1 (K-185)", () => {
  const regel = (wahl) => { const r = REGELN.filter((x) => x.wahl === wahl); assert.equal(r.length, 1, wahl); return r[0].werte; };
  // Auf der Fläche wird die Mozzarella-Schrift ersetzt; alle anderen Schriften kommen unverändert aus der Farbwelt
  const flaeche = regel('.theke .theke-zutat[class*="theke-hintergrund-"]');
  assert.equal(flaeche.background, "var(--theke-hg)");
  assert.equal(flaeche["--theke-mozzarella-schrift"], "var(--theke-mozzarella-auf-ton)");
  for (const { werte } of FARBWELTEN) for (const ton of ["tomate", "basilikum", "kruste", "mozzarella"]) {
    assert.equal(regel(".theke .theke-hintergrund-" + ton)["--theke-hg"], `var(--theke-${ton}-flaeche)`);
    for (const schrift of ["text", "text-2", "tomate-schrift", "basilikum-schrift", "kruste-schrift", "mozzarella-auf-ton"]) {
      const k = kontrast(werte["--theke-" + schrift], werte[`--theke-${ton}-flaeche`]);
      assert.ok(k >= 4.5, `${werte["color-scheme"]}: ${schrift} auf ${ton} nur ${k.toFixed(2)}:1`);
    }
  }
});

test("Stil: schrift fett und hintergrund (K-185), normal und null entfernen, Unbekanntes wird gewarnt", mitUmgebung(({ t, $, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "s", art: "schild", text: "x", stil: { schrift: "fett", hintergrund: "tomate", farbe: "kruste" } }] } });
  const klassen = () => [...$("s").classList].filter((k) => /schrift|hintergrund|farbe/.test(k)).sort();
  assert.deepEqual(klassen(), ["theke-farbe-kruste", "theke-hintergrund-tomate", "theke-schrift-fett"]);
  umbau(t, { id: "s", stil: { hintergrund: "basilikum" } });
  assert.deepEqual(klassen(), ["theke-farbe-kruste", "theke-hintergrund-basilikum", "theke-schrift-fett"]);
  umbau(t, { id: "s", stil: { hintergrund: "normal", schrift: null } });
  assert.deepEqual(klassen(), ["theke-farbe-kruste"]);
  umbau(t, { id: "s", stil: { hintergrund: "mozzarella" } });
  umbau(t, { id: "w", kinder: [{ id: "s", art: "schild", text: "x" }] });   // ganzer Knoten ohne Stil (K-115)
  assert.deepEqual(klassen(), []);
  assert.deepEqual(warnungen, []);
  umbau(t, { id: "s", stil: { hintergrund: "red; x" } });
  assert.deepEqual(klassen(), []);
  assert.equal(warnungen.length, 1);
}));

test("Eingabe zahl/ganzzahl: Textfeld mit Zifferntastatur, der Text bleibt unverändert (K-183)", mitUmgebung((u) => {
  const { t, $, ereignisse, warnungen } = u;
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "z", art: "eingabe", wert: "", eingabeart: "zahl" }, { id: "g", art: "eingabe", wert: "", eingabeart: "ganzzahl" }, { id: "n", art: "eingabe", wert: "" }] } });
  assert.deepEqual(["z", "g", "n"].map((id) => [$(id).type, $(id).getAttribute("inputmode"), $(id).getAttribute("autocomplete")]),
    [["text", "decimal", "off"], ["text", "numeric", "off"], ["text", null, "off"]]);
  for (const text of ["320.000", "1.234,56", "320,000"]) tippe(u, $("z"), text);
  assert.deepEqual(ereignisse.map((e) => e.wert), ["320.000", "1.234,56", "320,000"]);
  assert.deepEqual(warnungen, []);
}));

/** Datumsfeld bedienen: wert = fertiges Datum oder "", halb = halb getippt (der Browser meldet dann "" mit badInput). */
function datumTippen(u, el, wert, halb = false, typ = "input") {
  Object.defineProperty(el, "validity", { value: { badInput: halb }, configurable: true });
  el.value = wert;
  el.dispatchEvent(new u.win.Event(typ, { bubbles: true }));
}

test("Eingabe datum: meldet nur fertige Daten und das Leeren, jede Änderung einmal (K-183)", mitUmgebung((u) => {
  const { t, $, win, ereignisse, warnungen } = u;
  t.empfange({ v: 1, op: "baum", wurzel: { id: "d", art: "eingabe", wert: "2026-12-22", platzhalter: "Einzug", eingabeart: "datum", min: "2026-01-01" } });
  const el = $("d"), enter = () => el.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  const werte = () => ereignisse.splice(0).map((e) => e.typ + " " + e.wert);
  assert.deepEqual([el.type, el.value, el.min, el.max, el.getAttribute("aria-label")], ["date", "2026-12-22", "2026-01-01", "9999-12-31", "Einzug"]);
  datumTippen(u, el, "2026-12-24");
  datumTippen(u, el, "2026-12-24", false, "change");
  assert.deepEqual(werte(), ["aenderung 2026-12-24"]);
  // halb getippt: nichts, auch nicht bei Enter; beim Verlassen kommt das letzte Datum zurück
  datumTippen(u, el, "", true);
  enter();
  assert.deepEqual(werte(), []);
  el.dispatchEvent(new win.Event("blur"));
  assert.equal(el.value, "2026-12-24");
  assert.deepEqual(werte(), []);
  // ganz leer, zuletzt ohne input-Ereignis (Teil für Teil gelöscht)
  datumTippen(u, el, "", true);
  datumTippen(u, el, "", false, "keyup");
  assert.deepEqual(werte(), ["aenderung "]);
  el.dispatchEvent(new win.Event("blur"));
  assert.equal(el.value, "");
  datumTippen(u, el, "2028-02-29");
  enter();
  assert.deepEqual(werte(), ["aenderung 2028-02-29", "enter 2028-02-29"]);
  // vom Programm: Wert und Grenzen; der gesetzte Wert wird nicht zurückgemeldet
  umbau(t, { id: "d", wert: "2027-01-02", min: "", max: "2027-12-31" });
  assert.deepEqual([el.value, el.min, el.max], ["2027-01-02", "", "2027-12-31"]);
  el.dispatchEvent(new win.Event("blur"));
  umbau(t, { id: "d", max: "" });
  assert.equal(el.max, "9999-12-31");
  datumTippen(u, el, "", true);
  umbau(t, { id: "d", wert: "" });
  assert.deepEqual(werte(), []);
  assert.deepEqual(warnungen, []);
}));

test("Eingabe datum: ohne Datumsfeld im Browser zählt nur JJJJ-MM-TT", mitUmgebung((u) => {
  const { t, $, win, ereignisse } = u;
  t.empfange({ v: 1, op: "baum", wurzel: { id: "d", art: "eingabe", wert: "2024-02-29", eingabeart: "datum" } });
  $("d").type = "text";
  for (const text of ["2", "2026-02-29", "22.12.2026", "0000-01-01", "2026-13-01"]) datumTippen(u, $("d"), text);
  assert.deepEqual(ereignisse, []);
  $("d").dispatchEvent(new win.Event("blur"));
  assert.equal($("d").value, "2024-02-29");
  datumTippen(u, $("d"), "2026-03-01");
  assert.deepEqual(ereignisse.map((e) => e.wert), ["2026-03-01"]);
}));

test("Eingabe datum: eine neuere Wahl des Gastes gewinnt gegen eine Antwort auf die ältere", mitSchlange((u, schlange) => {
  const { t, $ } = u;
  t.empfange({ v: 1, op: "baum", wurzel: { id: "d", art: "eingabe", wert: "", eingabeart: "datum" } });
  datumTippen(u, $("d"), "2026-01-01");
  schlange.shift();
  datumTippen(u, $("d"), "2026-02-02");
  umbau(t, { id: "d", wert: "2026-01-05" });
  assert.equal($("d").value, "2026-02-02");
  schlange.shift();
  umbau(t, { id: "d", wert: "2026-02-05" });
  assert.equal($("d").value, "2026-02-05");
}));

const VERWEIS = { id: "v", art: "verweis", text: "BGB", url: "https://www.gesetze-im-internet.de/bgb/__288.html" };

test("Verweis: echter Link in ein neues Fenster, nur https (K-184)", mitUmgebung(({ t, $, win, ereignisse, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: VERWEIS });
  const el = $("v");
  assert.deepEqual([el.tagName, el.textContent, el.getAttribute("href"), el.target, el.rel], ["A", "BGB", VERWEIS.url, "_blank", "noopener noreferrer"]);
  const klick = new win.MouseEvent("click", { bubbles: true, cancelable: true });
  el.addEventListener("click", (e) => { assert.equal(e.defaultPrevented, false, "ohne oeffne macht es der Browser"); e.preventDefault(); });
  el.dispatchEvent(klick);
  assert.deepEqual(ereignisse, [], "das Programm erfährt nichts");
  umbau(t, { id: "v", text: "" });
  assert.equal(el.textContent, VERWEIS.url, "ohne Text steht die Adresse da");
  umbau(t, { id: "v", text: "neu", url: "HTTPS://a:8443?x#y" });
  assert.deepEqual([el.textContent, el.getAttribute("href")], ["neu", "HTTPS://a:8443?x#y"]);
  assert.deepEqual(warnungen, []);
  for (const url of ["javascript:alert(1)", "http://a", "https://u@a/", "https://a/ b", "https://a/\n", "https://", "file:///x", "", null, "https://a/" + "b".repeat(2039)]) {
    umbau(t, { id: "v", url });
    assert.equal(el.hasAttribute("href"), false, String(url).slice(0, 30));
  }
  assert.equal(warnungen.length, 10);
}));

test("Verweis: mit optionen.oeffne öffnet die Hülle; Enter gehört dem Link, die Leertaste der Tastatur", (() => {
  const auf = [];
  return mitUmgebung(({ t, $, win, doc, ereignisse }) => {
    t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [VERWEIS, { id: "ta", art: "tastatur" }] } });
    const klick = (typ, button) => { const e = new win.MouseEvent(typ, { bubbles: true, cancelable: true, button, detail: 1 }); $("v").dispatchEvent(e); return e.defaultPrevented; };
    $("v").focus();
    for (const key of ["Enter", " "]) $("v").dispatchEvent(new win.KeyboardEvent("keydown", { key, bubbles: true }));
    assert.deepEqual(ereignisse.map((e) => e.taste), ["Leertaste"]);
    assert.equal(klick("click", 0), true);
    assert.equal(doc.activeElement, t.element, "nach dem Zeigerklick hört wieder die Tastatur");
    assert.equal(klick("auxclick", 1), true);
    assert.equal(klick("auxclick", 2), false);
    assert.deepEqual(auf, [VERWEIS.url, VERWEIS.url]);
    umbau(t, { id: "v", url: "file:///x" });
    klick("click", 0);
    assert.equal(auf.length, 2);
  }, { oeffne: (url) => auf.push(url) });
})());

test("zeigeDich: rollt hin und fokussiert Bedienelemente, auch eben erst dazugekommene (K-185)", mitUmgebung(({ t, $, win, doc, warnungen }) => {
  const gerollt = [];
  let reduziert = false;
  win.Element.prototype.scrollIntoView = function (o) { gerollt.push([this.getAttribute("data-theke-id"), o.behavior, o.block]); };
  win.matchMedia = () => ({ matches: reduziert });
  const zeige = (id, ...aenderungen) => { gerollt.length = 0; t.empfange({ v: 1, op: "aendere", aenderungen, zeige: id }); return gerollt.slice(); };
  const kinder = [{ id: "e", art: "eingabe" }, { id: "h", art: "haken", text: "h" }, { id: "a", art: "auswahl", optionen: ["x", "y"], gewaehlt: 2 },
    { id: "k", art: "knopf", text: "k" }, { id: "s", art: "schild", text: "s" }, { id: "weg", art: "eingabe", sichtbar: false }];
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder } });
  assert.deepEqual(zeige("e"), [["e", "smooth", "nearest"]]);
  assert.equal(doc.activeElement, $("e"));
  zeige("h"); assert.equal(doc.activeElement, $("h").querySelector("input"));
  zeige("a"); assert.equal(doc.activeElement, $("a").children[1]);
  // kein Bedienelement zum Ausfüllen: nur rollen, der Fokus bleibt
  for (const id of ["k", "s"]) { assert.equal(zeige(id)[0][0], id); assert.equal(doc.activeElement, $("a").children[1]); }
  reduziert = true;
  assert.deepEqual(zeige("neu", { id: "w", kinder: [...kinder, { id: "neu", art: "eingabe", eingabeart: "datum" }] }), [["neu", "auto", "nearest"]]);
  assert.equal(doc.activeElement, $("neu"));
  for (const id of ["weg", "gibtsnicht", null]) assert.deepEqual(zeige(id), []);
  // der Gast schreibt gerade anderswo: nur rollen
  const editor = doc.body.appendChild(doc.createElement("textarea"));
  editor.focus();
  assert.equal(zeige("e").length, 1);
  assert.equal(doc.activeElement, editor);
  assert.deepEqual(warnungen, []);
}));

test("fenster: zurueck nur, wenn das Programm die Zurück-Taste will (K-186)", (() => {
  const infos = [];
  return mitUmgebung(({ t }) => {
    t.empfange({ v: 1, op: "fenster", titel: "a", breite: 1, hoehe: 2 });
    t.empfange({ v: 1, op: "fenster", titel: "a", breite: 1, hoehe: 2, zurueck: true });
    assert.deepEqual(infos, [{ titel: "a", breite: 1, hoehe: 2 }, { titel: "a", breite: 1, hoehe: 2, zurueck: true }]);
  }, { fenster: (i) => infos.push(i) });
})());

// ------------------------------------------------------------------ Theke v8: Raster, Dialog, Ueberzug, Fenster (K-193 … K-198)
const RASTER = (mehr) => ({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
  { id: "r", art: "raster", zeilen: 3, spalten: 4, zellen: [[0, { z: "D", g: 1, h: "Dame" }], [5, { f: "#112233", e: "3", k: "tomate", r: "basilikum", a: "doppelt" }]], name: "Brett", hoert: ["klick", "ziehen", "ueber", "taste"], ...mehr },
  { id: "t", art: "tastatur" },
] } });
const zellenVon = (el) => [...el.querySelectorAll(".theke-zelle")];
/** jsdom kennt keine Größen: das Brett ist hier 400 × 300 px, jede Zelle 100 × 100. */
function zeigerAuf({ win, $ }) {
  const brett = $("r").querySelector(".theke-raster-brett");
  brett.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300 });
  return (typ, x, y, id = 1) => {
    const e = new win.MouseEvent(typ, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
    Object.defineProperty(e, "pointerId", { value: id });
    brett.dispatchEvent(e);
  };
}
const druecke = (win, el, key, mehr = {}) => { const e = new win.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...mehr }); el.dispatchEvent(e); return e; };

test("Raster: Aufbau, Zellen, Gruppenlinien, Ansage (K-193)", mitUmgebung(({ t, $, warnungen }) => {
  t.empfange(RASTER());
  const el = $("r"), z = zellenVon(el);
  assert.deepEqual([el.getAttribute("role"), el.getAttribute("aria-label"), el.getAttribute("aria-rowcount"), el.getAttribute("aria-colcount"), z.length], ["grid", "Brett", "3", "4", 12]);
  assert.equal(z[0].querySelector(".theke-zelle-inhalt").textContent, "D");
  assert.equal(z[0].getAttribute("aria-label"), "Zeile 1, Spalte 1: Dame");
  assert.equal(z[5].getAttribute("aria-label"), "Zeile 2, Spalte 2: leer, 3");
  assert.equal(z[5].querySelector(".theke-zelle-ecke").textContent, "3");
  assert.ok(z[5].classList.contains("theke-zelle-rahmen-doppelt"));
  // Gruppe 1 allein in der Ecke: dick am Rand und zu beiden Nachbarn, deren Gegenseite auch
  const dick = (e) => ["oben", "unten", "links", "rechts"].filter((s) => e.classList.contains("theke-zelle-" + s));
  assert.deepEqual([dick(z[0]), dick(z[1]), dick(z[4]), dick(z[11])], [["oben", "unten", "links", "rechts"], ["links"], ["oben"], []]);
  umbau(t, { id: "r", zellen: [[1, { g: 1 }]] });
  assert.deepEqual([dick(z[0]), dick(z[1])], [["oben", "unten", "links"], ["oben", "unten", "rechts"]]);
  assert.deepEqual(warnungen, []);
}));

test("Raster: eine Änderung fasst nur die genannten Zellen an (Teil-Updates)", (() => {
  return async () => {
    const u = umgebung();
    try {
      const { t, $, win } = u;
      t.empfange(RASTER({ zeilen: 12, spalten: 12, zellen: [] }));
      const el = $("r"), vorher = zellenVon(el), beruehrt = new Set();
      const mo = new win.MutationObserver((l) => l.forEach((m) => { const c = (m.target.nodeType === 1 ? m.target : m.target.parentNode).closest(".theke-zelle"); beruehrt.add(c ? vorher.indexOf(c) : "außen"); }));
      mo.observe(el, { attributes: true, childList: true, characterData: true, subtree: true });
      umbau(t, { id: "r", zellen: [[30, { z: "x" }], [77, { f: "tomate" }], [78, {}]] });
      await new Promise((ok) => setTimeout(ok, 0));
      assert.deepEqual([...beruehrt], [30, 77]);
      assert.ok(zellenVon(el).every((c, i) => c === vorher[i]));
    } finally { u.ende(); }
  };
})());

test("Raster: neue Größe leert und baut neu, gleiche Größe leert nur", mitUmgebung(({ t, $ }) => {
  t.empfange(RASTER({ fokus: 11 }));
  const alt = zellenVon($("r"));
  assert.ok(alt[11].classList.contains("theke-zelle-fokus"));
  umbau(t, { id: "r", zeilen: 3, spalten: 4, zellen: [[2, { z: "x" }]] });
  assert.deepEqual(zellenVon($("r")).map((c) => c.textContent), ["", "", "x", "", "", "", "", "", "", "", "", ""]);
  assert.equal(zellenVon($("r"))[0], alt[0]);
  umbau(t, { id: "r", zeilen: 2, spalten: 2, fokus: 0, zellen: [[3, { z: "n" }]] });
  assert.deepEqual(zellenVon($("r")).map((c) => c.textContent), ["", "", "", "n"]);
  assert.equal($("r").getAttribute("aria-activedescendant"), zellenVon($("r"))[0].id);
}));

test("Raster: Klick, Ziehen ohne Lücken, Loslassen, Überfahren", mitUmgebung((u) => {
  const { t, ereignisse } = u;
  t.empfange(RASTER());
  const z = zeigerAuf(u);
  z("pointerdown", 150, 150); z("pointerup", 155, 150);
  assert.deepEqual(ereignisse.splice(0), [{ typ: "fokus", id: "r", z: 2, s: 2 }, { typ: "klick", id: "r", z: 2, s: 2 }]);
  // ein einziger großer Sprung: alle Zellen dazwischen kommen
  z("pointerdown", 50, 50); z("pointermove", 350, 50); z("pointermove", 350, 60); z("pointerup", 350, 60);
  const ohneUeber = (l) => l.filter((e) => e.typ !== "ueber");
  assert.deepEqual(ohneUeber(ereignisse.splice(0)), [{ typ: "fokus", id: "r", z: 1, s: 1 },
    { typ: "ziehen", id: "r", z: 1, s: 1, erste: true }, { typ: "ziehen", id: "r", z: 1, s: 2, erste: false },
    { typ: "ziehen", id: "r", z: 1, s: 3, erste: false }, { typ: "ziehen", id: "r", z: 1, s: 4, erste: false }, { typ: "ziehende", id: "r" }]);
  // zweiter Finger zählt nicht, Abbruch ist kein Klick
  z("pointerdown", 50, 50); z("pointerdown", 150, 50, 2); z("pointerup", 150, 50, 2); z("pointercancel", 50, 50);
  assert.deepEqual(ohneUeber(ereignisse.splice(0)), [{ typ: "fokus", id: "r", z: 1, s: 1 }].slice(1));
  // gesperrt: kein Klick, kein Ziehen
  umbau(t, { id: "r", aktiv: false });
  z("pointerdown", 50, 50); z("pointerup", 50, 50); z("pointerdown", 50, 50); z("pointermove", 250, 50); z("pointerup", 250, 50);
  assert.deepEqual(ohneUeber(ereignisse), []);
}));

test("Raster: ohne beiZiehen ist ein Zug weder Ziehen noch Klick", mitUmgebung((u) => {
  u.t.empfange(RASTER({ hoert: ["klick"] }));
  const z = zeigerAuf(u);
  z("pointerdown", 50, 50); z("pointermove", 250, 50); z("pointermove", 50, 50); z("pointerup", 50, 50);
  assert.deepEqual(u.ereignisse, []);
}));

test("Raster: Pfeile bewegen den Fokus, andere Tasten kommen mit der Zelle, Tastatur hört sie nicht doppelt", mitUmgebung(({ t, $, win, ereignisse }) => {
  t.empfange(RASTER());
  const el = $("r");
  el.focus();
  assert.equal(druecke(win, el, "ArrowRight").defaultPrevented, true);
  druecke(win, el, "ArrowDown");
  druecke(win, el, "ArrowLeft"); druecke(win, el, "ArrowLeft");      // am Rand bleibt er stehen
  druecke(win, el, "x"); druecke(win, el, " "); druecke(win, el, "Shift");
  assert.equal(druecke(win, el, "Tab").defaultPrevented, false);      // geht am Raster vorbei wie an jeder Zutat (K-110)
  assert.deepEqual(ereignisse.splice(0), [{ typ: "fokus", id: "r", z: 1, s: 2 }, { typ: "fokus", id: "r", z: 2, s: 2 }, { typ: "fokus", id: "r", z: 2, s: 1 },
    { typ: "taste", id: "r", z: 2, s: 1, taste: "x" }, { typ: "taste", id: "r", z: 2, s: 1, taste: "Leertaste" },
    { typ: "taste", id: "t", taste: "Tab" }]);
  // ohne beiTaste klicken Enter und Leertaste, der Rest geht an die Tastatur
  umbau(t, { id: "r", hoert: ["klick"] });
  druecke(win, el, "Enter"); druecke(win, el, "y");
  assert.deepEqual(ereignisse, [{ typ: "klick", id: "r", z: 2, s: 1 }, { typ: "taste", id: "t", taste: "y" }]);
}));

const DIALOGE = { v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
  { id: "k", art: "knopf", text: "Auf" }, { id: "t", art: "tastatur" },
  { id: "d", art: "dialog", titel: "Frage", kinder: [{ id: "e", art: "eingabe", wert: "" }, { id: "ja", art: "knopf", text: "Ja" }] },
  { id: "d2", art: "dialog", titel: "", dialogart: "klein", kinder: [{ id: "s", art: "schild", text: "Tipp" }] },
] } };
test("Dialog: Rolle, Fokus hinein und zurück, dahinter ruht, X und Esc melden einmal (K-194)", mitUmgebung(({ t, $, win, doc, container, ereignisse }) => {
  t.empfange(DIALOGE);
  const offen = () => [...container.querySelectorAll("[role=dialog]")].filter((d) => d.parentNode.closest(".theke-dialog-ort") === null);
  assert.equal(offen().length, 0);
  $("k").focus();
  umbau(t, { id: "d", offen: true });
  const d = offen()[0];
  assert.deepEqual([offen().length, d.getAttribute("aria-modal"), doc.getElementById(d.getAttribute("aria-labelledby")).textContent], [1, "true", "Frage"]);
  assert.ok(d.contains(doc.activeElement));
  assert.ok($("k").closest("[inert]"), "die übrige Theke ruht");
  druecke(win, doc.activeElement, "y");
  assert.deepEqual(ereignisse, [], "die Tastatur dahinter hört nichts");
  druecke(win, $("e"), "Escape");
  druecke(win, container.querySelector(".theke"), "Escape");
  assert.deepEqual(ereignisse.splice(0).filter((e) => e.typ === "aenderung"), [{ typ: "aenderung", id: "d", wert: false }]);
  assert.equal(offen().length, 0);
  assert.equal(doc.activeElement, $("k"));
  // Mausklick auf einen Knopf im Dialog: der Fokus bleibt im Dialog und kommt danach zurück
  umbau(t, { id: "d", offen: true });
  $("ja").focus();
  $("ja").dispatchEvent(new win.MouseEvent("click", { bubbles: true, detail: 1 }));
  assert.equal(doc.activeElement, offen()[0]);
  umbau(t, { id: "d", offen: false });
  assert.equal(doc.activeElement, $("k"));
  ereignisse.length = 0;
  // vom Programm geschlossen: keine Meldung; X meldet
  umbau(t, { id: "d", offen: true }); umbau(t, { id: "d", offen: false });
  assert.deepEqual(ereignisse, []);
  umbau(t, { id: "d", offen: true });
  offen()[0].querySelector(".theke-dialog-zu").click();
  assert.deepEqual(ereignisse, [{ typ: "aenderung", id: "d", wert: false }]);
}));

test("Dialog: mehrere übereinander, Esc und schliesseDialog() nehmen den obersten", mitUmgebung(({ t, win, container, ereignisse, $ }) => {
  t.empfange(DIALOGE);
  umbau(t, { id: "d", offen: true });
  umbau(t, { id: "d2", offen: true });
  druecke(win, $("ja"), "Escape");
  assert.equal(t.schliesseDialog(), true);
  assert.equal(t.schliesseDialog(), false);
  assert.deepEqual(ereignisse, [{ typ: "aenderung", id: "d2", wert: false }, { typ: "aenderung", id: "d", wert: false }]);
  assert.equal(container.querySelectorAll("[inert]").length, 0);
}));

test("Ueberzug, Reihe umbruch, Auswahl liste, maxlaenge/nurlesen/aktiv, neue Stile (K-194, K-195, K-197)", mitUmgebung(({ t, $, win, ereignisse, warnungen }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [
    { id: "u", art: "ueberzug", kinder: [{ id: "a", art: "schild", text: "unten" }, { id: "b", art: "schild", text: "oben" }] },
    { id: "r", art: "reihe", umbruch: true, stil: { hoechsthoehe: 200, rollen: "ende", hintergrund: "#112233" }, kinder: [{ id: "e", art: "eingabe", wert: "abc", maxlaenge: 5, nurlesen: true, aktiv: false, stil: { anteil: 2 } }] },
    { id: "l", art: "auswahl", optionen: ["leicht", "schwer"], gewaehlt: 2, auswahlart: "liste" },
    { id: "h", art: "haken", text: "ok", an: false, aktiv: false },
  ] } });
  assert.equal($("a").closest(".theke-ueberzug"), $("u"));
  assert.ok($("r").className.includes("umbruch"));
  assert.deepEqual([$("e").maxLength, $("e").readOnly, $("e").disabled], [5, true, true]);
  assert.equal($("h").querySelector("input").disabled, true);
  const s = $("l").tagName === "SELECT" ? $("l") : $("l").querySelector("select");
  assert.deepEqual([[...s.options].map((o) => o.textContent), s.selectedIndex], [["leicht", "schwer"], 1]);
  s.selectedIndex = 0;
  s.dispatchEvent(new win.Event("change", { bubbles: true }));
  assert.deepEqual(ereignisse, [{ typ: "aenderung", id: "l", wert: 1 }]);
  umbau(t, { id: "e", nurlesen: false, aktiv: true }, { id: "h", aktiv: true });
  assert.deepEqual([$("e").readOnly, $("e").disabled, $("h").querySelector("input").disabled], [false, false, false]);
  assert.deepEqual(warnungen, []);
}));

test("Tastatur kuerzel: Strg/⌘/Alt mit Namen, Browsergriffe bleiben beim Browser (K-196)", mitUmgebung(({ t, win, container, ereignisse }) => {
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [{ id: "t", art: "tastatur", kuerzel: true }] } });
  const el = container.querySelector(".theke");
  assert.equal(druecke(win, el, "z", { ctrlKey: true }).defaultPrevented, true);
  druecke(win, el, "Z", { metaKey: true, shiftKey: true });
  druecke(win, el, "x", { altKey: true });
  assert.equal(druecke(win, el, "c", { ctrlKey: true }).defaultPrevented, false, "Kopieren wirkt weiter");
  for (const k of ["w", "t", "n", "r", "l"]) assert.equal(druecke(win, el, k, { ctrlKey: true }).defaultPrevented, false);
  druecke(win, el, "a");
  assert.deepEqual(ereignisse.map((e) => e.taste), ["Strg+z", "Strg+Umschalt+z", "Alt+x", "Strg+c", "a"]);
  t.empfange({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [{ id: "t2", art: "tastatur" }] } });
  ereignisse.length = 0;
  druecke(win, el, "z", { ctrlKey: true });
  assert.deepEqual(ereignisse.map((e) => e.taste), ["z"], "ohne kuerzel wie bisher: nur der Buchstabe");
}));

test("Fenster: groesse nach dem Baum und bei Änderung, Vollbild über die Einbettung (K-198)", async () => {
  const stand = { an: false, gesetzt: [] };
  const u = umgebung({ vollbild: { kann: () => true, ist: () => stand.an, setze: (an) => { stand.gesetzt.push(an); stand.an = an; } } });
  try {
    const el = u.container.querySelector(".theke");
    let breite = 480;
    Object.defineProperty(el, "offsetWidth", { get: () => breite }); Object.defineProperty(el, "offsetHeight", { value: 360 });
    const warte = () => new Promise((ok) => setTimeout(ok, 60));
    u.t.empfange({ v: 1, op: "fenster", titel: "x", breite: 480, hoehe: 360 });
    u.t.empfange(BAUM);
    await warte();
    assert.deepEqual(u.ereignisse.splice(0), [{ typ: "groesse", breite: 480, hoehe: 360, vollbild: false, kann: true }]);
    u.t.empfange({ v: 1, op: "vollbild", an: true });
    breite = 1000; u.t.messe(); u.t.messe();
    await warte();
    assert.deepEqual(stand.gesetzt, [true]);
    assert.deepEqual(u.ereignisse.splice(0), [{ typ: "groesse", breite: 1000, hoehe: 360, vollbild: true, kann: true }]);
    u.t.messe();
    await warte();
    assert.deepEqual(u.ereignisse, [], "nichts Neues, keine Meldung");
  } finally { u.ende(); }
});

test("fenster.js: Zurück schließt zuerst einen Dialog; Vollbild meldet der Host, Esc verlässt es (K-194, K-198)", () => {
  const fs = require("node:fs");
  const dir = path.dirname(THEKE);
  const dom = new JSDOM('<!doctype html><div id="theke"></div>', { runScripts: "outside-only", pretendToBeVisual: true });
  const win = dom.window, post = [];
  win.ipc = { postMessage: (t) => post.push(JSON.parse(t)) };
  for (const f of ["theke.js", "fenster.js"]) win.eval(fs.readFileSync(path.join(dir, f), "utf8"));
  const an = (n) => win.pizzaThekeEmpfange(JSON.stringify(n));
  an({ v: 1, op: "baum", wurzel: { id: "w", art: "stapel", kinder: [{ id: "d", art: "dialog", titel: "D", offen: true, kinder: [] }] } });
  post.length = 0;
  an({ op: "zurueck" }); an({ op: "zurueck" });
  an({ op: "warte" }); an({ op: "warte" });
  assert.deepEqual(post.splice(0), [{ typ: "aenderung", id: "d", wert: false }, { typ: "zurueck" }]);
  druecke(win, win.document.body, "Escape");
  assert.deepEqual(post, [], "kein Vollbild, nichts zu verlassen");
  an({ op: "huelle", vollbild: true });
  druecke(win, win.document.body, "Escape");
  assert.deepEqual(post, [{ typ: "vollbild", an: false }]);
  win.close();
});
