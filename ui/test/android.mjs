// Android-Teil des EXE-Dialogs (ui/src/android-dialog.js, ohne DOM): gemerkte Apps, Sicherung mit Apps, Wahl der zu
// aktualisierenden App, Laden der Vorlage mit Fortschritt, Fehlertexte; dazu das Feld `app` am Projekt (projekte.js).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { leseApps, merkeApps, ergaenzeSicherung, appsAusSicherung, appWahl, fetchMitFortschritt, androidFehlertext, androidAngaben, zeigeAbdruck, APPS } from "../src/android-dialog.js";
import { erstelleProjekte } from "../src/projekte.js";
import { speicherAblage } from "../src/ablage.js";

const require = createRequire(import.meta.url);
const PizzaApk = require("../../site/js/apk.js");
const neuerSpeicher = () => { const m = new Map(); return { hole: (k) => (m.has(k) ? m.get(k) : null), setze: (k, v) => m.set(k, String(v)), entferne: (k) => m.delete(k) }; };
const app = (kennung, name, schluessel = "F1", gesichert = false) => ({ kennung, name, schluessel, gesichert });

// ---------- gemerkte Apps ----------
{
  const s = neuerSpeicher();
  assert.deepEqual(leseApps(s), []);
  merkeApps(s, [app("p1", "Eins")]);
  merkeApps(s, [app("p2", "Zwei")]);
  merkeApps(s, [app("p1", "Eins neu", "F1", true)]);
  assert.deepEqual(leseApps(s).map((a) => [a.kennung, a.name, a.gesichert]), [["p1", "Eins neu", true], ["p2", "Zwei", false]]);
  s.setze(APPS, "kaputt");
  assert.deepEqual(leseApps(s), []);
  s.setze(APPS, JSON.stringify([app("p1", "Eins"), null, { kennung: "a/b", name: "x" }, { kennung: "p9" }]));
  assert.deepEqual(leseApps(s).map((a) => a.kennung), ["p1"]);
}

// ---------- Sicherung: PizzaApk liest die ergänzte Datei weiterhin, die Apps kommen mit ----------
{
  const schluessel = await PizzaApk.schluessel.holeOderErzeuge(), f = schluessel.fingerabdruck;
  const text = ergaenzeSicherung(await (await PizzaApk.schluessel.sichern()).text(), [app("p1", "Eins", f), app("p2", "Fremd", "F2")]);
  assert.equal((await PizzaApk.schluessel.laden(text)).fingerabdruck, f);
  assert.deepEqual(appsAusSicherung(text, f), [app("p1", "Eins", f, true)]);
  assert.deepEqual(appsAusSicherung(await (await PizzaApk.schluessel.sichern()).text(), f), [], "Sicherung ohne Apps");
  assert.deepEqual(appsAusSicherung('{"apps":[{"kennung":"../x","name":"böse"},{"kennung":"p3","name":7}]}', f), []);

  // versionCode zieht mit um; der höhere gewinnt, unbrauchbare zählen nicht
  const mit = ergaenzeSicherung(text, [{ ...app("p1", "Eins", f), versionCode: 500 }, { ...app("p2", "Zwei", f), versionCode: "x" }]);
  assert.equal((await PizzaApk.schluessel.laden(mit)).fingerabdruck, f);
  assert.deepEqual(appsAusSicherung(mit, f), [{ ...app("p1", "Eins", f, true), versionCode: 500 }, app("p2", "Zwei", f, true)]);
  const nummer = (da) => appsAusSicherung(mit, f, da)[0].versionCode;
  assert.equal(nummer([{ ...app("p1", "Eins", f), versionCode: 900 }]), 900, "hier schon weiter");
  assert.equal(nummer([{ ...app("p1", "Eins", f), versionCode: 100 }]), 500);
  assert.equal(nummer([app("p1", "Eins", f)]), 500);
  for (const v of [0, -1, 1.5, 2100000001, null]) assert.ok(!("versionCode" in appsAusSicherung(JSON.stringify({ apps: [{ kennung: "p1", name: "Eins", versionCode: v }] }), f)[0]), String(v));
}

// ---------- Welche App wird aktualisiert? ----------
{
  const grund = { projektId: "p1", kennung: undefined, name: "Ofen", apps: [], fingerabdruck: "F1", belegt: new Set() };
  assert.deepEqual(appWahl(grund), { wahl: [{ kennung: "p1", name: "Ofen", neu: true }], vorwahl: "p1" });
  const apps = [app("p7", "ofen "), app("p8", "Käse"), app("p9", "Fremd", "F2")];
  const w = appWahl({ ...grund, apps });
  assert.deepEqual(w.wahl.map((x) => [x.kennung, x.neu]), [["p1", true], ["p7", false], ["p8", false]], "fremder Schlüssel fehlt");
  assert.equal(w.vorwahl, "p7", "verwaiste App gleichen Namens");
  assert.deepEqual(appWahl({ ...grund, apps, belegt: new Set(["p7", "p8"]) }).wahl.map((x) => x.kennung), ["p1"], "Apps anderer Projekte werden nicht angeboten");
  const namenlos = appWahl({ ...grund, name: "unbenannt-1", apps: [app("p7", "unbenannt-1")] });
  assert.equal(namenlos.vorwahl, "p1", "ein neues Projekt mit Vorgabenamen überschreibt nicht die App eines gelöschten");
  assert.equal(namenlos.wahl.length, 2, "wählbar bleibt sie");
  assert.equal(appWahl({ ...grund, name: "willkommen", apps: [app("p7", "willkommen")] }).vorwahl, "p1");
  const fremd = appWahl({ ...grund, apps, fremd: true });
  assert.equal(fremd.vorwahl, "p1", "geteiltes Projekt gleichen Namens: neue App, nicht die des Nutzers");
  assert.deepEqual(fremd.wahl, w.wahl, "von Hand wählbar");
  assert.equal(appWahl({ ...grund, kennung: "p8", apps, fremd: true }).vorwahl, "p8", "schon einmal so gebaut");
  const eigen = appWahl({ ...grund, apps: [app("p1", "Ofen"), ...apps] });
  assert.equal(eigen.vorwahl, "p1", "schon gebautes Projekt bleibt bei seiner App");
  assert.equal(eigen.wahl[0].neu, false);
  assert.equal(appWahl({ ...grund, kennung: "p8", apps }).vorwahl, "p8", "zuletzt gebaute");
  assert.equal(appWahl({ ...grund, kennung: "p9", apps }).vorwahl, "p7", "Kennung mit fremdem Schlüssel geht nicht als Update");
}

// ---------- Sprungknopf: So findet die App „Leertaste“ (host/android/src/steuerung.rs, braucht_sprung) ----------
{
  globalThis.PizzaLang = require("../../site/js/pizza.js");
  const Pizzaiolo = require("../../site/js/pizzaiolo.js");
  const springt = (zeile) => {
    const quelle = 'Herd herd = neu Herd("X");\nherd.mausFangen(ja);\n' + zeile + "\nherd.schliesse();\n", k = Pizzaiolo.kompiliere(quelle);
    assert.ok(k.ok, JSON.stringify(k.fehler));
    // Kopf eines Textes: 1, Länge, 0, Adresse, je 4 Byte; danach UTF-8
    const app = Buffer.from(k.pkarton).toString("latin1").match(/\x01\0\0\0\x09\0\0\0\0\0\0\0[^]{4}Leertaste/) !== null;
    assert.equal(app, /"Leertaste"/.test(quelle), "App wie Playground (ui/src/herd.js): " + zeile);
    return app;
  };
  assert.equal(springt('falls (herd.taste("Leertaste")) { Bote.sage("hopp"); }'), true);
  assert.equal(springt('Bote.sage("Schiessen mit Leertaste, E = Tuer");'), false);
  assert.equal(springt('Bote.sage("Leertaste, dann Enter");'), false);
}

// ---------- Vorlage laden ----------
{
  const strom = (...stuecke) => async () => new Response(new ReadableStream({ start(c) { for (const n of stuecke) c.enqueue(new Uint8Array(n).fill(n)); c.close(); } }));
  const lade = async (groesse, holen, melde = () => {}) => new Uint8Array(await (await fetchMitFortschritt(groesse, melde, holen)("bin/x.apk")).arrayBuffer());
  const anteile = [];
  const b = await lade(10, strom(4, 6), (a) => anteile.push(a));
  assert.deepEqual([...b], [4, 4, 4, 4, 6, 6, 6, 6, 6, 6]);
  assert.deepEqual(anteile, [0, 0.4, 1]);
  assert.equal((await lade(10, strom(4))).length, 4, "zu kurz bleibt zu kurz (exe.js prüft Größe und Prüfsumme)");
  await assert.rejects(lade(10, strom(4, 7)), /falsche Größe/);
  assert.equal((await fetchMitFortschritt(10, () => {}, async () => new Response("", { status: 404 }))("x")).status, 404);
  const offline = async () => { throw new TypeError("Failed to fetch"); };
  await assert.rejects(lade(10, offline), (e) => e.code === "VORLAGE_LADEN" && /Internetverbindung/.test(androidFehlertext(e)));
  const abriss = async () => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(3)); }, pull(c) { c.error(new TypeError("network error")); } }));
  await assert.rejects(lade(10, abriss), (e) => e.code === "VORLAGE_LADEN");
}

// ---------- Fester Paketname, Version, android in pizza.json (K-189) ----------
{
  globalThis.PizzaLang = require("../../site/js/pizza.js");
  const { leseProjektdateiLokal, pruefeProjektdatei, aendereProjektdatei } = await import("../src/projekt.js");
  const leer = { paket: "", versionCode: "", versionName: "", name: "X" };
  assert.deepEqual(androidAngaben(leer), { name: "X" });
  assert.deepEqual(androidAngaben({ ...leer, paket: " dev.ein.x ", versionCode: " 5", versionName: "2.0" }), { paket: "dev.ein.x", versionCode: 5, versionName: "2.0", name: "X" });
  assert.throws(() => androidAngaben({ ...leer, paket: "nur" }), /^Error: „nur“ ist kein gültiger Paketname/);
  for (const v of ["0", "5.5", "abc", "-1", "2100000001", "99999999999"]) assert.throws(() => androidAngaben({ ...leer, versionCode: v }), /Der Versionscode muss eine Ganzzahl/, v);
  const text = '{"pizza":1,"android":{"paket":"dev.ein.x","versionCode":5}}';
  assert.deepEqual(leseProjektdateiLokal(text).android, { paket: "dev.ein.x", versionCode: 5 });
  assert.equal(pruefeProjektdatei('{"pizza":1,"android":{"paket":"x"}}'), 'PizzaFehler P0015: pizza.json ist ungültig: "android.paket" ist kein gültiger Paketname (z. B. dev.beispiel.app).');
  assert.equal(pruefeProjektdatei('{"pizza":1,"android":{"symbol":"fehlt.png"}}'), null, "ob die Datei da ist, prüft der Lader");
  assert.deepEqual(JSON.parse(aendereProjektdatei(text, { name: "Neu" })).android, { paket: "dev.ein.x", versionCode: 5 }, "Umbenennen behält android");
  const s = neuerSpeicher();
  merkeApps(s, [app("dev.ein.x", "Fest"), app("p1", "Eins")]);
  assert.deepEqual(leseApps(s).map((a) => a.kennung), ["dev.ein.x", "p1"]);
  assert.equal(appWahl({ projektId: "p2", kennung: "dev.ein.x", name: "Y", apps: leseApps(s), fingerabdruck: "F1", belegt: new Set() }).vorwahl, "dev.ein.x");
  assert.equal(zeigeAbdruck("0aff12"), "0A:FF:12");
}

// ---------- Fehlertexte ----------
assert.match(androidFehlertext(new RangeError("Array buffer allocation failed")), /zu wenig freien Speicher/);
assert.equal(androidFehlertext(Object.assign(new Error("Nur über https."), { code: "KEIN_WEBCRYPTO" })), "Nur über https.");
assert.equal(androidFehlertext(new Error("PizzaExe: x nicht ladbar (HTTP 404).")), "Die App konnte nicht gebaut werden: x nicht ladbar (HTTP 404).");

// ---------- Projekt merkt sich Name, Symbol und Kennung; Kopien sind eigene Apps ----------
{
  const ablage = speicherAblage(), speicher = neuerSpeicher();
  const P = await erstelleProjekte({ speicher, willkommen: "", ablage, kanal: null });
  const id = P.aktiv.id, geaendert = P.aktiv.geaendert;
  assert.equal(P.aktiv.app ?? null, null);
  await P.setzeApp({ name: "Süße", symbol: new Uint8Array([1, 2]) });
  await P.setzeApp({ kennung: "p7" }, id);
  assert.deepEqual(P.aktiv.app, { name: "Süße", symbol: new Uint8Array([1, 2]), kennung: "p7" });
  assert.equal(P.aktiv.geaendert, geaendert, "zählt nicht als Bearbeitung");
  assert.deepEqual((await ablage.ladeProjekte()).find((p) => p.id === id).app, P.aktiv.app, "gespeichert");
  assert.equal(P.belegteKennungen().size, 0);
  const kopie = await P.dupliziere();
  assert.equal(kopie.app ?? null, null, "die Kopie ist eine andere App");
  assert.deepEqual([...P.belegteKennungen()], ["p7"]);
}
console.log("android: ok");
