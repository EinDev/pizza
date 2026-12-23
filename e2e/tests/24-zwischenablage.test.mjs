// Zwischenablage.lege (SPEC §11.3, K-187): Rückruf eines Theke-Knopfs im Worker, kopiert wird auf der Seite – mit echtem Klick,
// zurückgelesen durch echtes Einfügen (Strg+V). Dazu Ablehnung, Ersatzweg ohne navigator.clipboard, App-Link und Dauer der Geste.
import assert from "node:assert/strict";
import { e2e, setzeCode, strg, ereignisseLeeren, warteAufBediene, warteLaufEnde, konsolenAusgabe, thekeEreignis, VORSCHAU_ZU } from "../hilfen.mjs";

const AUFSTELLUNG = Array.from({ length: 30 }, (_, i) => `${i + 1}. Säumniszuschlag für Grundstück „Nr. ${i + 1}“\t${(i + 1) * 1234},56 € – fällig, größer als ½ 🍕`).join("\n");
const programm = (text, vorher = "") => [
  'Theke theke = neu Theke("Kopie", breite: 320, hoehe: 220);',
  "margherita t = " + JSON.stringify(text) + ";",
  'Eingabe feld = neu Eingabe(wert: "", id: "feld").beiEnter(() -> { lege(); });',
  "leer lege() {" + vorher + ' Bote.sage(("kopiert: " + Zwischenablage.lege(t))); }',
  'theke.zeige(neu Stapel([feld, neu Knopf("Kopieren", () -> { lege(); }, id: "kopieren")]));',
  'theke.bediene();',
  'Bote.sage(("weiter"));',
].join("\n");
const F = "#vorschau";

async function starte(page, code) {
  await setzeCode(page, code);
  await ereignisseLeeren(page);
  await page.focus("#editor .cm-content");
  await strg(page, "Enter");
  await page.waitForSelector(`${F}:not([hidden]) [data-theke-id]`, { timeout: 10_000 });
  await warteAufBediene(page, 0);
}
const gelegt = (page) => page.evaluate(() => window.__ereignisse.filter((e) => e.typ === "zwischenablage").map((e) => ({ text: e.text, ok: e.ok })));
/** Löst `lege` aus und liefert dessen Ereignis – nicht nach ui-warte gezählt: getippte Änderungen warten auch. */
async function bisGelegt(page, tun, timeout = 8000) {
  const vorher = (await gelegt(page)).length;
  await tun();
  await page.waitForFunction((n) => window.__ereignisse.filter((e) => e.typ === "zwischenablage").length > n, { timeout, polling: 20 }, vorher);
  return (await gelegt(page))[vorher];
}
/** Echter Klick auf „Kopieren“. */
const kopiere = (page, timeout) => bisGelegt(page, () => thekeEreignis(page, { typ: "klick", id: "kopieren" }), timeout);
/** Inhalt der Zwischenablage über echtes Einfügen in ein eigenes Textfeld (die Seite selbst darf nicht lesen). */
async function eingefuegt(page) {
  await page.evaluate(() => {
    const f = document.createElement("textarea");
    f.id = "einfuegen";
    document.body.appendChild(f);
    f.focus();
  });
  await page.keyboard.down("Control");
  await page.keyboard.press("v", { commands: ["Paste"] });
  await page.keyboard.up("Control");
  return page.$eval("#einfuegen", (f) => { const t = f.value; f.remove(); return t; });
}
/** Rechnen im Rückruf vor dem Kopieren: `dauer` Wanduhr mit wenigen Schritten. */
const rechne = (dauer) => ` Dauer a = Uhr.echt(); solange (Uhr.echt() - a < ${dauer}) { gross.summe(); }`;
/** navigator.clipboard fehlt (kein HTTPS, ältere Browser) → verstecktes Textfeld + execCommand. */
const OHNE_API = () => { Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined }); };

for (const [motor, vorLaden] of [["wasm", null], ["interpreter", null], ["wasm", OHNE_API]]) {
  e2e(`Klick auf einen Theke-Knopf kopiert 30 Zeilen mit Umlauten unverändert (${motor}${vorLaden ? ", ohne navigator.clipboard" : ""})`, { vorLaden }, async ({ page, oeffne }) => {
    await oeffne();
    await page.select("#motor-wahl", motor);
    await starte(page, programm(AUFSTELLUNG));
    assert.deepEqual(await kopiere(page), { text: AUFSTELLUNG, ok: true });
    assert.equal(await page.evaluate(() => document.activeElement.className), "theke", "Fokus wie nach jedem Mausklick in der Theke");
    assert.equal(await eingefuegt(page), AUFSTELLUNG);
    await page.click(VORSCHAU_ZU);
    await warteLaufEnde(page);
    assert.equal(await konsolenAusgabe(page), "kopiert: ja\nweiter\n");
  });
}

for (const vorLaden of [null, OHNE_API]) {
  e2e("Enter in einer Eingabe kopiert, Fokus und Auswahl bleiben in der Eingabe" + (vorLaden ? " (ohne navigator.clipboard)" : ""), { vorLaden }, async ({ page, oeffne }) => {
    await oeffne();
    await starte(page, programm("a\r\nä"));
    await page.focus(`${F} [data-theke-id="feld"]`);
    await page.keyboard.type("Pizza");
    await page.$eval(`${F} [data-theke-id="feld"]`, (f) => f.setSelectionRange(1, 3));
    assert.equal((await bisGelegt(page, () => page.keyboard.press("Enter"))).ok, true);
    assert.deepEqual(await page.evaluate(() => { const e = document.activeElement; return [e.dataset.thekeId, e.selectionStart, e.selectionEnd, document.querySelectorAll("body > textarea").length]; }), ["feld", 1, 3, 0]);
    await page.keyboard.type("X");
    assert.equal(await page.$eval(`${F} [data-theke-id="feld"]`, (f) => f.value), "PXza", "Tippen ersetzt die alte Auswahl");
    assert.equal(await eingefuegt(page), "a\nä");   // das Einfügefeld macht aus \r\n ein \n
    await page.click(VORSCHAU_ZU);
    await warteLaufEnde(page);
  });
}

// Echte Ablehnung: Die Nutzergeste gilt in Chromium 5 s; danach lehnt der Browser beide Wege ab. Darunter hält sie auch, wenn der
// Rückruf vorher rechnet (der Worker blockiert, die Seite nicht).
e2e("Abgelaufene Nutzergeste → nein, das Programm läuft weiter; ein neuer Klick kopiert wieder", async ({ page, oeffne }) => {
  await oeffne();
  const gross = "Blech<salami> gross = [1 .. 200000];\nBlech<Dauer> pausen = [2s, 6s, 0s];\n";
  await starte(page, gross + programm("spät", rechne("pausen.stück(1)") + " pausen.entferne(1);"));
  assert.deepEqual(await kopiere(page, 20_000), { text: "spät", ok: true }, "2 s Rechnen");
  assert.deepEqual(await kopiere(page, 20_000), { text: "spät", ok: false }, "6 s Rechnen");
  assert.deepEqual(await kopiere(page), { text: "spät", ok: true }, "neuer Klick");
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
  assert.equal(await konsolenAusgabe(page), "kopiert: ja\nkopiert: nein\nkopiert: ja\nweiter\n");
});

e2e("App-Link: kopiert ebenso", async ({ page, server, basis }) => {
  const { id } = await server.teilen.lege({ name: "kopie", code: programm(AUFSTELLUNG) });
  await page.goto(basis + "#app=" + id, { waitUntil: "load" });
  await page.waitForSelector(`${F}:not([hidden]) [data-theke-id="kopieren"]`, { timeout: 15_000 });
  assert.deepEqual(await kopiere(page), { text: AUFSTELLUNG, ok: true });
  assert.equal(await eingefuegt(page), AUFSTELLUNG);
});
