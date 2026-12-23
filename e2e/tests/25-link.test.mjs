// Link (SPEC §11.5, K-205 … K-207): App-Links mit Werten (#app=<id>&raum=ABCD), Link.setze ändert die Adresse ohne Neuladen und
// übersteht F5, neue Werte von außen starten die App neu; Beispiele laufen unter ihrer festen Adresse #app=beispiel/<id>.
// Teilen-API = echte Durchreiche im Prozess (e2e/server.mjs).
import assert from "node:assert/strict";
import {
  e2e, bereit, setzeCode, backen, konsolenAusgabe, warteLaufEnde, aktivesProjekt, projektBefehl, editorText, thekeEreignis, warteAufBediene, VORSCHAU,
} from "../hilfen.mjs";

const ZWISCHENABLAGE = () => {
  window.__kopiert = [];
  try {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { window.__kopiert.push(String(t)); } } });
  } catch (e) { /* egal */ }
};
const warteEnde = (page) => page.waitForSelector("#app-ende:not([hidden])", { timeout: 20_000 });
const konsole = (page) => page.$eval("#konsole-inhalt", (k) => k.innerText);

const KARTE = "Speisekarte karte(belag k, belag v) { serviere (neu Speisekarte<belag, belag>().lege(k, v)); }\n";
const SETZE = KARTE + [
  'Bote.sage(("Werte: " + Link.werte()));',
  'Bote.sage(("Einladung: " + Link.mit(karte("raum", "Käse & Co"))));',
  'salami n = Link.wert("runde", "0").alsZahl() + 1;',
  // zwei Änderungen kurz hintereinander: die letzte gilt
  'Link.setze(karte("runde", 99));',
  'Link.setze(karte("runde", n).lege("name", "Mario <b>"));',
  'Bote.sage(("Jetzt: " + Link.werte()));',
].join("\n");

e2e("App-Link mit Werten: lesen, einladen, setze ändert die Adresse ohne Neuladen und ohne Verlaufseintrag, F5 behält sie", async ({ page, server, basis }) => {
  const { id } = await server.teilen.lege({ name: "linkapp", code: SETZE });
  await page.goto(basis + "#app=" + id + "&raum=ABCD&Kaputt=1&name=%3Cimg%20src=x%3E", { waitUntil: "load" });
  const verlauf = await page.evaluate(() => { window.__marke = 1; return history.length; });
  await warteEnde(page);
  const t = await konsole(page);
  assert.match(t, /Werte: \{raum: ABCD, name: <img src=x>\}/, "ungültiger Schlüssel fehlt, HTML bleibt Text");
  assert.equal(await page.$$eval("img[src=x]", (l) => l.length), 0);
  assert.ok(t.includes("Einladung: " + basis + "#app=" + id + "&raum=K%C3%A4se%20%26%20Co"), t);
  assert.match(t, /Jetzt: \{runde: 1, name: Mario <b>\}/);
  const erwartet = (n) => basis + "#app=" + id + "&runde=" + n + "&name=Mario%20%3Cb%3E";
  await page.waitForFunction((u) => location.href === u, { timeout: 5000 }, erwartet(1));
  assert.deepEqual(await page.evaluate(() => [window.__marke, history.length]), [1, verlauf], "nicht neu geladen, kein neuer Eintrag");

  // „Nochmal“ und F5 lesen die neue Adresse
  await page.click("#app-nochmal");
  await page.waitForFunction((u) => location.href === u, { timeout: 20_000 }, erwartet(2));
  await warteEnde(page);
  assert.match(await konsole(page), /Werte: \{runde: 1, name: Mario <b>\}/);
  await page.reload({ waitUntil: "load" });
  await warteEnde(page);
  assert.match(await konsole(page), /Werte: \{runde: 2, name: Mario <b>\}/);
});

e2e("App-Link: andere Werte in der Adresse (z. B. eine Einladung im selben Tab) starten die App neu", async ({ page, server, basis }) => {
  const { id } = await server.teilen.lege({ name: "raum", code: 'Bote.sage(("Raum " + Link.wert("raum", "neu")));' });
  await page.goto(basis + "#app=" + id, { waitUntil: "load" });
  await warteEnde(page);
  assert.match(await konsole(page), /Raum neu/);
  await Promise.all([page.waitForNavigation({ waitUntil: "load" }), page.evaluate(() => { location.hash += "&raum=WXYZ"; })]);
  await warteEnde(page);
  assert.match(await konsole(page), /Raum WXYZ/);
});

e2e("Beispiel als App: #app=beispiel/<id> startet im Vollbild, „App bearbeiten“ öffnet seinen Tab", async ({ page, basis }) => {
  await page.goto(basis + "#app=beispiel/hallo-theke&raum=ABCD", { waitUntil: "load" });
  await page.waitForSelector(`${VORSCHAU}:not([hidden]) [data-theke-id="backen"]`, { timeout: 20_000 });
  await warteAufBediene(page, 0);
  await thekeEreignis(page, { typ: "klick", id: "backen" });
  await page.waitForFunction(() => /1 Pizza gebacken/.test(document.getElementById("vorschau-inhalt").textContent), { timeout: 5000 });
  assert.equal(await page.title(), "Hallo Theke");
  assert.equal(await page.$(".cm-editor"), null, "kein Editor");
  assert.equal(await page.$eval('[data-testid="app-bearbeiten-theke"]', (a) => a.href), basis + "#h=beispiel/hallo-theke");
  await Promise.all([page.waitForNavigation({ waitUntil: "load" }), page.click('[data-testid="app-bearbeiten-theke"]')]);
  await bereit(page);
  await page.waitForFunction(() => /Hallo Theke: dein erstes Fenster/.test(document.querySelector("#editor .cm-content").textContent), { timeout: 5000 });
  assert.match(await aktivesProjekt(page), /Hallo Theke/i);
});

e2e("Beispiel als App: unbekannte und ungültige IDs", async ({ page, neueSeite, basis }) => {
  await page.goto(basis + "#app=beispiel/gibt-es-nicht", { waitUntil: "load" });
  await warteEnde(page);
  assert.match(await page.$eval("#app-ende-text", (e) => e.textContent), /gibt es nicht/);
  const p2 = await neueSeite();
  const anfragen = [];
  p2.on("request", (r) => anfragen.push(r.url()));
  await p2.goto(basis + "#app=beispiel%2FHallo-Welt@2", { waitUntil: "load" });
  await warteEnde(p2);
  assert.match(await p2.$eval("#app-ende-text", (e) => e.textContent), /ungültig/);
  assert.ok(!anfragen.some((u) => /beispiele\//.test(u)), "nichts geladen");
});

e2e("Beispiel-Tab: Link.mit nennt die feste Adresse, setze ändert nichts, Projektmenü kopiert den App-Link; eigenes Projekt → karton", { vorLaden: ZWISCHENABLAGE }, async ({ page, oeffne, basis }) => {
  await oeffne();
  const code = KARTE + 'Bote.sage(("" + Link.mit(karte("raum", "ABCD"))));\nLink.setze(karte("raum", "ABCD"));\nBote.sage((Link.werte()));';
  await setzeCode(page, code);
  await backen(page);
  await warteLaufEnde(page);
  assert.equal(await konsolenAusgabe(page), "karton\n{}\n");

  await page.goto(basis + "#h=beispiel/hallo-welt", { waitUntil: "load" });
  await page.reload({ waitUntil: "load" });
  await bereit(page);
  await page.waitForFunction(() => /Hallo/.test(document.querySelector("#editor .cm-content").textContent) && !/karte/.test(document.querySelector("#editor .cm-content").textContent), { timeout: 5000 });
  await projektBefehl(page, "projekt-app-link");
  await page.waitForFunction(() => window.__kopiert.length === 1, { timeout: 5000 });
  assert.deepEqual(await page.evaluate(() => window.__kopiert), [basis + "#app=beispiel/hallo-welt"]);
  await setzeCode(page, code);
  await backen(page);
  await warteLaufEnde(page);
  assert.equal(await konsolenAusgabe(page), basis + "#app=beispiel/hallo-welt&raum=ABCD\n{}\n");
  assert.equal(await page.evaluate(() => location.href), basis + "#h=beispiel/hallo-welt", "Adresse unverändert");
});

e2e("Beispiel als App: Kammern ohne Namensraum liegen bei denen der Beispiel-Tabs, nicht bei eigenen Projekten", async ({ page, basis }) => {
  await page.setRequestInterception(true);
  page.on("request", (r) => (/hallo-welt\/hauptgang\.pizza/.test(r.url())
    ? r.respond({ status: 200, contentType: "text/plain; charset=utf-8", body: 'neu Vorratskammer("probe").lege("a", 1);\nBote.sage(("gelegt"));' })
    : r.continue()));
  await page.goto(basis + "#app=beispiel/hallo-welt", { waitUntil: "load" });
  await warteEnde(page);
  assert.match(await konsole(page), /gelegt/);
  const kammern = await page.evaluate(() => Object.keys(localStorage).filter((k) => /probe/.test(k)));
  assert.deepEqual(kammern, ["pizza.vorrat-beispiel.probe"]);
});
