// „Als Programm herunterladen“ mit dem Ziel Android: künstliche Vorlage (ui/test/apk-vorlage.mjs), echter Packer (site/js/apk.js),
// Download abgefangen und die fertige APK geprüft. Name, Symbol, Vorauswahl auf Android-Handys, Schlüssel sichern/laden,
// Umzug in einen anderen Browser, Fehler. Installieren kann das hier niemand (host/test-apk-js.js, CI mit Emulator).
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { e2e, seite, setzeCode, screenshot, projektBefehl, warteAufProjekt, SCHMAL } from "../hilfen.mjs";
import { schreibeZip, leseZip } from "../../ui/src/zip.js";
import * as P12 from "../../ui/test/p12-daten.mjs";
import { liesZip, pruefeSignatur, png, vorlage, SYMBOLE } from "../../ui/test/apk-vorlage.mjs";

const V = vorlage();
const ANDROID = {
  id: "android", name: "Android (APK)", triple: "android", art: "apk", datei: "pizza-host-android-e2e.apk", endung: ".apk", groesse: V.length,
  sha256: crypto.createHash("sha256").update(V).digest("hex"), theke: true, gruppen: ["theke", "vorrat", "echtzeit", "kueche"], voraussetzung: "Android 8.0 oder neuer.",
};
const ZIELE = { version: "0.0.0", format: "pkarton/1", trailer: "PKARTON1", ziele: [
  { id: "windows-x64", name: "Windows (x64)", datei: "pizza-host-e2e.exe", endung: ".exe" },
  { id: "linux-x64", name: "Linux (x64)", datei: "pizza-host-e2e", endung: "" }, ANDROID] };
const HANDY = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pizza-android-"));
process.on("exit", () => fs.rmSync(TMP, { recursive: true, force: true }));

// Downloads festhalten statt auslösen
function downloadsHalten() {
  window.__downloads = [];
  const klick = HTMLAnchorElement.prototype.click, url = URL.createObjectURL.bind(URL), blobs = new Map();
  URL.createObjectURL = (b) => { const u = url(b); blobs.set(u, b); return u; };
  HTMLAnchorElement.prototype.click = function () {
    if (this.hasAttribute("download")) { window.__downloads.push({ name: this.download, blob: blobs.get(this.href) }); return; }
    return klick.call(this);
  };
}
async function letzterDownload(page) {
  const d = await page.evaluate(async () => {
    const x = window.__downloads.at(-1);
    let s = "";
    for (const b of new Uint8Array(await x.blob.arrayBuffer())) s += String.fromCharCode(b);
    return { anzahl: window.__downloads.length, name: x.name, art: x.blob.type, daten: btoa(s) };
  });
  return { ...d, daten: Buffer.from(d.daten, "base64") };
}
async function binAbfangen(page, antwort = {}) {
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const p = new URL(req.url()).pathname;
    if (p === "/bin/ziele.json") return req.respond({ status: 200, contentType: "application/json", body: JSON.stringify(ZIELE) });
    if (p === "/bin/" + ANDROID.datei) return antwort.offline ? req.abort("internetdisconnected") : req.respond({ status: 200, contentType: "application/octet-stream", body: V });
    return req.continue();
  });
}
async function dialogOeffnen(page) {
  await page.waitForFunction(() => document.getElementById("knopf-exe").getAttribute("aria-disabled") === "false", { timeout: 15_000, polling: 50 });
  if (await page.$eval("#knopf-exe", (k) => k.checkVisibility())) await page.click("#knopf-exe"); else await projektBefehl(page, "projekt-exe"); // schmal: im Projektmenü
  await page.waitForSelector("#dialog-exe[open]", { timeout: 15_000 });
}
const waehle = (page, id) => page.click(`#exe-ziele input[value="${id}"]`);
async function baue(page) {
  await page.click("#exe-los");
  await page.waitForFunction(() => !document.getElementById("exe-los").disabled, { timeout: 30_000, polling: 50 });
  return page.evaluate(() => ({ fehler: document.getElementById("exe-fehler").hidden ? null : document.getElementById("exe-fehler").textContent, status: document.getElementById("exe-status-text").textContent }));
}
const text = (page, sel) => page.$eval(sel, (e) => e.textContent);
const sichtbar = (page, sel) => page.$eval(sel, (e) => e.checkVisibility());
/** Paketname und App-Name aus dem Manifest (Textvorrat der künstlichen Vorlage ist UTF-16). */
function manifestTexte(apk) {
  const m = liesZip(apk)["AndroidManifest.xml"].daten.toString("utf16le") + liesZip(apk)["AndroidManifest.xml"].daten.subarray(1).toString("utf16le");
  return { paket: /pizza\.app\.p[0-9a-f]+/.exec(m)[0], hat: (t) => m.includes(t) };
}
async function neuesProjekt(page, name) {
  await setzeCode(page, 'Bote.sage(("Hallo App"));');
  await page.evaluate(() => new Promise((r) => setTimeout(r, 0)));
  if (name) await page.evaluate((n) => { const f = document.getElementById("android-name"); f.value = n; f.dispatchEvent(new Event("change")); }, name);
}

e2e("Android: dritte Plattform, eigener Name und Symbol, signierte APK, Update desselben Projekts", { timeout: 90_000, vorLaden: downloadsHalten }, async ({ page, oeffne }) => {
  await binAbfangen(page);
  await oeffne();
  await neuesProjekt(page);
  await dialogOeffnen(page);
  assert.equal(await page.$eval("#exe-ziele input:checked", (r) => r.value === "android"), false, "am Rechner nicht vorgewählt");
  assert.equal(await sichtbar(page, "#exe-android"), false);
  assert.equal(await page.evaluate(() => typeof window.PizzaApk), "undefined", "Packer erst bei Bedarf");
  await waehle(page, "android");
  assert.equal(await sichtbar(page, "#exe-android"), true);
  assert.match(await text(page, "#exe-voraussetzung"), /Android 8\.0/);
  assert.equal(await text(page, "#exe-hinweise-titel"), "So installierst du die App");
  assert.equal(await page.$eval("#exe-hinweise", (d) => [...d.querySelectorAll("li")].some((l) => !l.hidden && /SmartScreen|chmod/.test(l.textContent))), false);
  assert.match(await text(page, "#android-schluessel-stand"), /entsteht beim ersten Download/);
  assert.equal(await sichtbar(page, "#android-kennung-zeile"), false, "nur eine mögliche App");

  await page.type("#android-name", "Süße Pizza");
  fs.writeFileSync(path.join(TMP, "symbol.png"), png(300));
  await (await page.$("#android-symbol-datei")).uploadFile(path.join(TMP, "symbol.png"));
  await page.waitForFunction(() => !document.getElementById("android-symbol-bild").hidden, { timeout: 10_000, polling: 50 });
  let r = await baue(page);
  assert.equal(r.fehler, null);
  assert.match(r.status, /3\/3 · Fertig – „Süße-Pizza\.apk“/);
  const erste = await letzterDownload(page);
  assert.equal(erste.name, "Süße-Pizza.apk");
  assert.equal(erste.art, "application/vnd.android.package-archive");
  const sig = pruefeSignatur(erste.daten), zip = liesZip(erste.daten), m = manifestTexte(erste.daten);
  assert.ok(m.hat("Süße Pizza"));
  assert.ok(zip["assets/programm.pkarton"].daten.length > 100);
  assert.equal(zip[SYMBOLE[1]].daten.readUInt32BE(16), 432, "eigenes Symbol, 432 Punkte breit");
  // Erinnerung ans Sichern, dann sichern
  assert.equal(await page.$eval("#android-schluessel", (d) => d.open), true);
  assert.equal(await text(page, "#android-schluessel-kurz"), "noch nicht gesichert");
  await page.click("#android-schluessel-sichern");
  await page.waitForFunction(() => document.getElementById("android-schluessel-kurz").textContent === "gesichert", { timeout: 10_000, polling: 50 });
  const sicherung = await letzterDownload(page);
  assert.equal(sicherung.name, "pizza-android-schluessel.json");
  assert.deepEqual(JSON.parse(sicherung.daten).apps.map((a) => a.name), ["Süße Pizza"]);

  // Nach Neuladen: Name, Symbol, Plattform und Schlüssel sind noch da, die neue APK ist ein Update derselben App
  await page.reload();
  await page.waitForSelector("body.bereit");
  await dialogOeffnen(page);
  assert.equal(await page.$eval("#exe-ziele input:checked", (x) => x.value), "android");
  assert.equal(await page.$eval("#android-name", (f) => f.value), "Süße Pizza");
  if (process.env.E2E_BILDER) await screenshot(page, "android-dialog-rechner");
  await page.waitForFunction(() => !document.getElementById("android-symbol-bild").hidden, { timeout: 10_000, polling: 50 });
  assert.equal(await text(page, "#android-schluessel-kurz"), "gesichert");
  await page.click("#android-symbol-standard");
  r = await baue(page);
  assert.equal(r.fehler, null);
  const zweite = await letzterDownload(page);
  assert.equal(manifestTexte(zweite.daten).paket, m.paket);
  assert.equal(pruefeSignatur(zweite.daten).v3.fingerprint256, sig.v3.fingerprint256);
  assert.notEqual(liesZip(zweite.daten)[SYMBOLE[1]].daten.readUInt32BE(16), 432, "wieder das Symbol der Vorlage");

  // Umzug: fremder Browser mit eigenem Schlüssel → Sicherung ersetzt ihn (Rückfrage), die App wird zum Aktualisieren angeboten
  const fremd = await seite({ vorLaden: downloadsHalten });
  try {
    const p2 = fremd.page;
    await binAbfangen(p2);
    await fremd.oeffne();
    await neuesProjekt(p2);
    await dialogOeffnen(p2);
    await waehle(p2, "android");
    assert.equal((await baue(p2)).fehler, null);
    assert.notEqual(manifestTexte((await letzterDownload(p2)).daten).paket, m.paket);
    fs.writeFileSync(path.join(TMP, "schluessel.json"), sicherung.daten);
    const datei = await p2.$("#android-schluessel-datei");
    await datei.uploadFile(path.join(TMP, "schluessel.json"));
    await p2.waitForSelector("#dialog-frage[open]", { timeout: 10_000 });
    await p2.click('#dialog-frage button[value="nein"]');
    assert.equal(await text(p2, "#android-schluessel-kurz"), "noch nicht gesichert", "Abbrechen behält den alten Schlüssel");
    await datei.uploadFile(path.join(TMP, "schluessel.json"));
    await p2.waitForSelector("#dialog-frage[open]", { timeout: 10_000 });
    await p2.click("#dialog-ja");
    await p2.waitForFunction(() => /geladen/.test(document.getElementById("android-schluessel-meldung").textContent), { timeout: 10_000, polling: 50 });
    assert.match(await text(p2, "#android-schluessel-meldung"), /„Süße Pizza“/);
    assert.deepEqual(await p2.$$eval("#android-kennung option", (l) => l.map((o) => o.textContent)), ["Neue App", "„Süße Pizza“ aktualisieren"]);
    await p2.select("#android-kennung", await p2.$$eval("#android-kennung option", (l) => l[1].value));
    // Dieses Projekt war noch nie diese App: erst fragen, dann ihre Vorratskammern übernehmen
    const bisher = await p2.evaluate(() => window.__downloads.length);
    await p2.click("#exe-los");
    await p2.waitForSelector("#dialog-frage[open]", { timeout: 15_000 });
    assert.match(await text(p2, "#dialog-frage"), /„Süße Pizza“ durch dieses Projekt ersetzt.*Vorratskammern/s);
    await p2.click('#dialog-frage button[value="nein"]');
    await p2.waitForFunction(() => !document.getElementById("exe-los").disabled, { timeout: 10_000, polling: 50 });
    assert.equal(await p2.evaluate(() => window.__downloads.length), bisher, "Abbrechen baut nichts");
    await p2.click("#exe-los");
    await p2.waitForSelector("#dialog-frage[open]", { timeout: 15_000 });
    await p2.click("#dialog-ja");
    await p2.waitForFunction((n) => window.__downloads.length > n && !document.getElementById("exe-los").disabled, { timeout: 30_000, polling: 50 }, bisher);
    assert.equal(await sichtbar(p2, "#exe-fehler"), false);
    const umgezogen = await letzterDownload(p2);
    assert.equal(manifestTexte(umgezogen.daten).paket, m.paket, "gleiche App");
    assert.equal(pruefeSignatur(umgezogen.daten).v2.fingerprint256, sig.v2.fingerprint256, "gleicher Schlüssel");
    assert.equal((await baue(p2)).fehler, null, "beim zweiten Mal ohne Rückfrage");
    assert.equal(manifestTexte((await letzterDownload(p2)).daten).paket, m.paket);
    // Kaputte Datei
    fs.writeFileSync(path.join(TMP, "falsch.json"), "{}");
    await datei.uploadFile(path.join(TMP, "falsch.json"));
    await p2.waitForFunction(() => /keine brauchbare Schlüssel-Sicherung/.test(document.getElementById("android-schluessel-meldung").textContent), { timeout: 10_000, polling: 50 });
    assert.deepEqual(fremd.probleme, []);
  } finally { await fremd.kontext.close(); }
});

e2e("Android-Handy: APK vorgewählt, Dialog passt, Projektmenü führt hin", { timeout: 60_000, viewport: SCHMAL, vorLaden: downloadsHalten }, async ({ page, oeffne }) => {
  await page.setUserAgent(HANDY);
  await binAbfangen(page);
  await oeffne();
  await neuesProjekt(page);
  await page.waitForFunction(() => document.getElementById("knopf-exe").getAttribute("aria-disabled") === "false", { timeout: 15_000, polling: 50 });
  await page.click("#knopf-projekt");
  await page.waitForSelector('[data-testid="projekt-exe"]', { timeout: 10_000 });
  await page.click('[data-testid="projekt-exe"]');
  await page.waitForSelector("#dialog-exe[open]", { timeout: 15_000 });
  assert.equal(await page.$eval("#exe-ziele input:checked", (r) => r.value), "android");
  assert.equal(await sichtbar(page, "#android-name"), true);
  if (process.env.E2E_BILDER) await screenshot(page, "android-dialog-handy-zu");
  await page.$eval("#android-schluessel", (d) => { d.open = true; });
  await page.$eval("#exe-hinweise", (d) => { d.open = true; });
  const m = await page.$eval("#dialog-exe", (d) => {
    const b = d.getBoundingClientRect();
    return { links: b.left, rechts: b.right, breite: innerWidth, zuBreit: [...d.querySelectorAll("*")].filter((e) => e.checkVisibility() && !e.closest(".sr-only") && e.getBoundingClientRect().right > b.right + 1).length, oben: b.top, unten: b.bottom, hoehe: innerHeight };
  });
  assert.ok(m.links >= 0 && m.rechts <= m.breite && m.oben >= 0 && m.unten <= m.hoehe, JSON.stringify(m));
  assert.equal(m.zuBreit, 0);
  if (process.env.E2E_BILDER) await screenshot(page, "android-dialog-handy");
  const r = await baue(page);
  assert.equal(r.fehler, null);
  pruefeSignatur((await letzterDownload(page)).daten);
  if (process.env.E2E_BILDER) await screenshot(page, "android-dialog-handy-fertig");
  assert.equal(await page.$eval("#exe-status", (s) => { const b = s.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; }), true, "Ergebnis im Bild");
});

e2e("Android: Fehler ohne Verbindung und ohne WebCrypto sind verständlich, der Dialog bleibt bedienbar", { timeout: 60_000, vorLaden: downloadsHalten, erlaubt: [/ERR_INTERNET_DISCONNECTED/] }, async ({ page, oeffne }) => {
  const antwort = { offline: true };
  await binAbfangen(page, antwort);
  await oeffne();
  await neuesProjekt(page);
  await dialogOeffnen(page);
  await waehle(page, "android");
  assert.match((await baue(page)).fehler, /ließ sich nicht laden.*Internetverbindung/);
  assert.equal(await page.$eval("#exe-ziele", (f) => f.disabled), false);
  antwort.offline = false;
  assert.equal((await baue(page)).fehler, null, "zweiter Versuch gelingt");
  // Wie auf http:// ohne localhost: kein SubtleCrypto
  await page.evaluate(() => Object.defineProperty(Crypto.prototype, "subtle", { configurable: true, get: () => undefined }));
  await waehle(page, "windows-x64");
  assert.equal(await page.$eval("#exe-los", (b) => b.disabled), false);
  await waehle(page, "android");
  await page.waitForFunction(() => document.getElementById("exe-los").disabled, { timeout: 10_000, polling: 50 });
  assert.match(await text(page, "#exe-fehler"), /https:\/\//);
  await waehle(page, "windows-x64");
  assert.equal(await sichtbar(page, "#exe-fehler"), false);
  assert.equal(await page.$eval("#exe-los", (b) => b.disabled), false);
});

e2e("Android: Uhr geht wieder richtig – der nächste Bau bleibt ein Update; zu alter Browser sperrt vor dem Download", { timeout: 60_000, vorLaden: downloadsHalten }, async ({ page, oeffne }) => {
  await binAbfangen(page);
  await oeffne();
  await neuesProjekt(page);
  await dialogOeffnen(page);
  await waehle(page, "android");
  const version = () => page.evaluate(() => JSON.parse(localStorage.getItem("pizza.androidApps"))[0].versionCode);
  const imManifest = async (n) => { const b = Buffer.alloc(5); b[0] = 0x10; b.writeUInt32LE(n, 1); return liesZip((await letzterDownload(page)).daten)["AndroidManifest.xml"].daten.includes(b); };
  await page.evaluate(() => { const jetzt = Date.now; window.__uhr = jetzt; Date.now = () => jetzt() + 3_600_000; });
  assert.equal((await baue(page)).fehler, null);
  const vor = await version();
  assert.ok(await imManifest(vor));
  await page.evaluate(() => { Date.now = window.__uhr; });
  assert.equal((await baue(page)).fehler, null);
  assert.equal(await version(), vor + 1);
  assert.ok(await imManifest(vor + 1));

  // Wie Chromium 80 bis 102: DecompressionStream ohne „deflate-raw“
  await page.evaluate(() => { window.DecompressionStream = class { constructor() { throw new TypeError("Unsupported compression format"); } }; });
  await waehle(page, "windows-x64");
  await waehle(page, "android");
  await page.waitForFunction(() => document.getElementById("exe-los").disabled, { timeout: 10_000, polling: 50 });
  assert.match(await text(page, "#exe-fehler"), /Browser ist zu alt/);
});

e2e("Android: geteiltes Projekt mit dem Namen einer eigenen App wird eine neue App", { timeout: 60_000, vorLaden: downloadsHalten }, async ({ page, oeffne }) => {
  await oeffne();
  await setzeCode(page, 'Bote.sage(("fremd"));');
  await page.click("#knopf-teilen");
  await page.waitForFunction(() => document.getElementById("dialog-teilen").open && !document.getElementById("teilen-senden").disabled, { timeout: 10_000, polling: 50 });
  await page.click("#teilen-senden");
  await page.waitForFunction(() => { const s = document.querySelector('#dialog-teilen [data-schritt="fertig"]'); return s && !s.hidden; }, { timeout: 15_000, polling: 50 });
  const link = new URL(await page.$eval("#teilen-url", (f) => f.value)).hash;
  const andere = await seite({ vorLaden: downloadsHalten });
  try {
    const p = andere.page;
    await binAbfangen(p);
    await andere.oeffne(link);
    await p.waitForFunction(() => /fremd/.test(document.querySelector("#editor .cm-content").textContent), { timeout: 15_000, polling: 50 });
    // Eine gebaute App, deren Projekt es hier nicht mehr gibt
    await p.evaluate(() => localStorage.setItem("pizza.androidApps", JSON.stringify([{ kennung: "meins", name: "Tic-Tac-Toe", schluessel: "f", gesichert: true }])));
    await dialogOeffnen(p);
    await waehle(p, "android");
    await p.type("#android-name", "Tic-Tac-Toe");
    await p.keyboard.press("Tab");
    assert.deepEqual(await p.$$eval("#android-kennung option", (l) => l.map((o) => [o.textContent, o.selected])), [["Neue App", true], ["„Tic-Tac-Toe“ aktualisieren", false]]);
    assert.deepEqual(andere.probleme, []);
  } finally { await andere.kontext.close(); }
});

e2e("Android: Projekt während des Bauens gewechselt – jede App bleibt bei ihrem Projekt", { timeout: 60_000, vorLaden: downloadsHalten }, async ({ page, oeffne }) => {
  await binAbfangen(page);
  await oeffne();
  await neuesProjekt(page);
  await dialogOeffnen(page);
  await waehle(page, "android");
  await page.type("#android-name", "Erste");
  // Den Backauftrag an den Worker anhalten, bis das Projekt gewechselt ist
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (m, ...rest) {
      if (!m || m.typ !== "kompiliere") return post.call(this, m, ...rest);
      Worker.prototype.postMessage = post;
      window.__weiter = () => post.call(this, m, ...rest);
    };
  });
  await page.click("#exe-los");
  await page.waitForFunction(() => !!window.__weiter, { timeout: 15_000, polling: 50 });
  await page.click("#exe-abbrechen");
  // Wieder geöffnet zeigt der Dialog, dass noch gebaut wird
  await page.click("#knopf-exe");
  await page.waitForSelector("#dialog-exe[open]", { timeout: 10_000 });
  assert.equal(await page.$eval("#exe-los", (b) => b.disabled), true);
  await page.click("#exe-abbrechen");
  const vorher = await text(page, "#knopf-projekt");
  await page.click("#knopf-projekt");
  await page.waitForSelector('[data-testid="projekt-neu"]', { timeout: 10_000 });
  await page.click('[data-testid="projekt-neu"]');
  await page.waitForFunction((n) => document.getElementById("knopf-projekt").textContent !== n, { timeout: 10_000, polling: 50 }, vorher);
  await page.evaluate(() => window.__weiter());
  await page.waitForFunction(() => window.__downloads.length === 1 && !document.getElementById("exe-los").disabled, { timeout: 30_000, polling: 50 });
  const erste = await letzterDownload(page);
  assert.equal(erste.name, "Erste.apk");
  assert.ok(manifestTexte(erste.daten).hat("Erste"));

  await neuesProjekt(page);
  await dialogOeffnen(page);
  assert.equal(await page.$eval("#android-name", (f) => f.value), "", "das neue Projekt hat noch keine App");
  assert.equal((await baue(page)).fehler, null);
  assert.notEqual(manifestTexte((await letzterDownload(page)).daten).paket, manifestTexte(erste.daten).paket, "andere App");
});

e2e("Android: Angaben aus pizza.json, vorhandener Schlüssel aus .p12/.keystore je Projekt, nichts Geheimes verlässt den Dialog (K-189)", { timeout: 120_000, viewport: SCHMAL, vorLaden: downloadsHalten }, async ({ page, oeffne }) => {
  const anfragen = [], meldungen = [];
  page.on("request", (r) => anfragen.push(r.url() + "\n" + (r.postData() || "")));
  page.on("console", (m) => meldungen.push(m.text()));
  await binAbfangen(page);
  await oeffne();
  const android = { paket: "dev.ein.verzugsrechner", versionCode: 5, versionName: "2.0", symbol: "bilder/symbol.png", name: "Verzugsrechner",
    uebernahme: { kammer: "altdaten", namensraum: "verzugsrechner", einstellungen: "fall", webspeicher: "https://appassets.androidplatform.net" } };
  fs.writeFileSync(path.join(TMP, "rechner.zip"), schreibeZip({ "hauptgang.pizza": 'Bote.sage(("Verzug"));\n', "pizza.json": JSON.stringify({ pizza: 1, name: "rechner", android }), "bilder/symbol.png": new Uint8Array(png(300)) }));
  const [waehler] = await Promise.all([page.waitForFileChooser(), projektBefehl(page, "projekt-zip-import")]);
  await waehler.accept([path.join(TMP, "rechner.zip")]);
  await warteAufProjekt(page, "rechner", 10_000);
  await dialogOeffnen(page);
  await waehle(page, "android");
  const werte = () => page.evaluate(() => Object.fromEntries(["name", "paket", "versioncode", "versionname"].map((f) => [f, document.getElementById("android-" + f).value])));
  const pj = { name: "Verzugsrechner", paket: android.paket, versioncode: "5", versionname: "2.0" };
  assert.deepEqual(await werte(), pj);
  assert.equal(await text(page, "#android-paket-kurz"), "dev.ein.verzugsrechner · 5 · 2.0");
  await page.waitForFunction(() => !document.getElementById("android-symbol-bild").hidden, { timeout: 10_000, polling: 50 });

  // Falsche Angaben: verständlich, ohne zu bauen
  await page.$eval("#android-paket-bereich", (d) => { d.open = true; });
  const setze = (id, wert) => page.evaluate((i, w) => { const f = document.getElementById(i); f.value = w; f.dispatchEvent(new Event("input")); f.dispatchEvent(new Event("change")); }, id, wert);
  await setze("android-paket", "rechner");
  await page.click("#exe-los");
  assert.match(await text(page, "#exe-fehler"), /„rechner“ ist kein gültiger Paketname/);
  await setze("android-paket", android.paket);

  // Schlüssel laden: JKS, falsches Passwort, richtiges
  await page.$eval("#android-schluessel", (d) => { d.open = true; });
  const datei = await page.$("#android-schluessel-datei"), meldung = (muster) => page.waitForFunction((m) => new RegExp(m).test(document.getElementById("android-schluessel-meldung").textContent), { timeout: 20_000, polling: 50 }, muster);
  const ladeSchluessel = async (name, bytes) => { fs.writeFileSync(path.join(TMP, name), bytes); await datei.uploadFile(path.join(TMP, name)); };
  await ladeSchluessel("alt.jks", Buffer.from("feedfeed0000000200000000", "hex"));
  await meldung("JKS.*keytool -importkeystore");
  assert.equal(await sichtbar(page, "#android-p12"), false);
  await ladeSchluessel("release.keystore", P12.ktAlt);
  await page.waitForSelector("#android-p12:not([hidden])");
  assert.equal(await page.evaluate(() => document.activeElement.id), "android-p12-passwort");
  await page.keyboard.type("ganz-falsch");
  await page.keyboard.press("Enter");
  await meldung("Passwort passt nicht");
  assert.equal(await page.$eval("#android-p12-passwort", (f) => f.value), "", "Feld geleert");
  await page.type("#android-p12-passwort", P12.PASSWORT);
  await page.click("#android-p12-oeffnen");
  await meldung("„release“ ist geladen");
  assert.equal(await sichtbar(page, "#android-p12"), false);
  const soll = new crypto.X509Certificate((await import("../../site/js/p12.js").then((m) => m.default.lies(P12.ktAlt, P12.PASSWORT)))[0].zertifikat).fingerprint256;
  assert.equal(await text(page, "#android-abdruck"), soll);
  const m = await page.$eval("#dialog-exe", (d) => { const b = d.getBoundingClientRect(); return { rechts: b.right, breite: innerWidth, zuBreit: [...d.querySelectorAll("*")].filter((e) => e.checkVisibility() && !e.closest(".sr-only") && e.getBoundingClientRect().right > b.right + 1).map((e) => e.id || e.className) }; });
  assert.ok(m.rechts <= m.breite);
  assert.deepEqual(m.zuBreit, []);
  if (process.env.E2E_BILDER) await screenshot(page, "android-dialog-schluessel");

  let r = await baue(page);
  assert.equal(r.fehler, null);
  const erste = (await letzterDownload(page)).daten, sig = pruefeSignatur(erste), man = liesZip(erste)["AndroidManifest.xml"].daten;
  assert.equal(sig.v2.fingerprint256, soll);
  assert.equal(sig.v2.publicKey.asymmetricKeyType, "rsa");
  for (const t of ["dev.ein.verzugsrechner", "2.0", "Verzugsrechner"]) assert.ok(man.includes(Buffer.from(t, "utf16le")), t);
  assert.deepEqual(JSON.parse(liesZip(erste)["assets/uebernahme.json"].daten), android.uebernahme);
  const code5 = Buffer.alloc(5); code5[0] = 0x10; code5[1] = 5;
  assert.ok(man.includes(code5), "versionCode 5");
  assert.equal(liesZip(erste)[SYMBOLE[1]].daten.readUInt32BE(16), 432, "Symbol aus dem Projekt");

  // Nach Neuladen: Schlüssel und Wahl sind noch da, Änderungen im Dialog galten nur für den einen Bau
  await setze("android-name", "Nur dieses Mal");
  await page.reload();
  await page.waitForSelector("body.bereit");
  await dialogOeffnen(page);
  assert.deepEqual(await werte(), pj);
  await page.waitForFunction((a) => document.getElementById("android-abdruck").textContent === a && document.getElementById("android-schluessel-kurz").textContent === "„release“", { timeout: 10_000, polling: 50 }, soll);
  // Kleinerer Versionscode als zuletzt: Rückfrage
  await setze("android-versioncode", "4");
  await page.click("#exe-los");
  await page.waitForSelector("#dialog-frage[open]", { timeout: 20_000 });
  assert.match(await text(page, "#dialog-text"), /Versionscode 5 gebaut, jetzt wären es 4/);
  await page.click('#dialog-frage button[value="nein"]');
  await page.waitForFunction(() => !document.getElementById("exe-los").disabled, { polling: 50 });

  // Weder Passwort noch Schlüssel irgendwo: Speicher, Seite, Anfragen, Konsole, ZIP
  const ablage = await page.evaluate(async () => {
    const aus = { local: JSON.stringify({ ...localStorage }), seite: document.documentElement.outerHTML + [...document.querySelectorAll("input,textarea")].map((f) => f.value).join("\n"), db: [], auslesbar: [] };
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise((ok, nein) => { const q = indexedDB.open(name); q.onsuccess = () => ok(q.result); q.onerror = nein; });
      for (const laden of db.objectStoreNames) {
        const alle = await new Promise((ok, nein) => { const q = db.transaction(laden).objectStore(laden).getAll(); q.onsuccess = () => ok(q.result); q.onerror = nein; });
        aus.db.push(JSON.stringify(alle));
        for (const e of alle) if (e && e.privat) aus.auslesbar.push(e.privat.extractable);
      }
      db.close();
    }
    return aus;
  });
  assert.deepEqual(ablage.auslesbar, [false]);
  await page.click("#exe-abbrechen");
  await projektBefehl(page, "projekt-zip-export");
  const zip = Buffer.from((await letzterDownload(page)).daten), alles = [ablage.local, ablage.seite, ...ablage.db, ...anfragen, ...meldungen, zip.toString("latin1")];
  for (const geheim of [P12.PASSWORT, "ganz-falsch"]) assert.ok(alles.every((t) => !t.includes(geheim)), "„" + geheim + "“ taucht nirgends auf");
  assert.deepEqual(JSON.parse((await leseZip(new Uint8Array(zip))).dateien["pizza.json"]).android, android, "pizza.json reist unverändert mit");

  // Entfernen: zurück zum Schlüssel dieses Browsers
  await dialogOeffnen(page);
  await page.$eval("#android-schluessel", (d) => { d.open = true; });
  await page.waitForSelector("#android-schluessel-vergessen:not([hidden])", { timeout: 10_000 });
  await page.click("#android-schluessel-vergessen");
  await page.waitForSelector("#dialog-frage[open]", { timeout: 10_000 });
  await page.click("#dialog-ja");
  await meldung("entfernt");
  assert.equal(await sichtbar(page, "#android-schluessel-zeile"), false);
});
