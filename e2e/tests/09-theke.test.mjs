// Theke-Vorschaufenster (THEKE.md §4/§8): schwebt über allem, verschiebbar, Schließen beendet bediene(),
// Abbrechen und Programmende schließen das Fenster (Nutzerentscheidung K-061).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  e2e, setzeCode, strg, schlafe, warteLaufEnde, konsolenAusgabe, exitBadge, EXIT_TEXT, SITE, SCHMAL,
  ereignisseLeeren, ausgabeAusEreignissen, VORSCHAU_ZU, warteAufBediene, thekeEreignis, warteEingabeOderEnde, sendeEingabe,
} from "../hilfen.mjs";

const FENSTER = "#vorschau";
const HALLO = fs.readFileSync(path.join(SITE, "beispiele", "theke", "hallo-theke", "hauptgang.pizza"), "utf8").replace(/\r\n?/g, "\n");

async function starteTheke(page, code) {
  await setzeCode(page, code);
  await ereignisseLeeren(page);
  await page.focus("#editor .cm-content");
  await strg(page, "Enter");
  await page.waitForSelector(`${FENSTER}:not([hidden]) [data-theke-id]`, { timeout: 10_000 });
  await warteAufBediene(page, 0);
}

const fensterBox = (page) => page.$eval(FENSTER, (f) => { const r = f.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, hidden: f.hidden }; });
const fensterZu = (page) => page.$eval(FENSTER, (f) => f.hidden);

e2e("Vorschaufenster öffnet über allem, zeigt den Fenstertitel; Editor bleibt bedienbar", async ({ page, oeffne }) => {
  await oeffne();
  assert.equal(await fensterZu(page), true, "vor dem Lauf kein Fenster");
  await starteTheke(page, HALLO);
  assert.equal(await page.$eval('[data-testid="vorschau-titel"], #vorschau-titel', (t) => t.textContent), "Hallo Theke");
  // Über allem: an mehreren Punkten im Fenster liegt das Fenster oben (nichts aus Kopfzeile/Panel/Konsole darüber)
  const verdeckt = await page.$eval(FENSTER, (f) => {
    const r = f.getBoundingClientRect();
    const punkte = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]];
    return punkte.map(([a, b]) => document.elementFromPoint(r.left + r.width * a, r.top + r.height * b))
      .filter((e) => e && !f.contains(e)).map((e) => e.id || String(e.className));
  });
  assert.deepEqual(verdeckt, [], "nichts liegt über dem Vorschaufenster");
  const z = await page.$eval(FENSTER, (f) => getComputedStyle(f).position);
  assert.match(z, /fixed|absolute/);
  // Fenster in den Viewport passend
  const b = await fensterBox(page);
  assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1280 && b.y + b.h <= 800, "im Viewport: " + JSON.stringify(b));
  // Kein Abdunkeln: Editor außerhalb des Fensters ist klickbar, Tippen ändert den Code, während bediene() wartet
  await page.mouse.click(b.x > 200 ? 100 : b.x + b.w + 50, 130);
  await page.keyboard.press("End");
  await page.keyboard.type(" // tippen geht");
  assert.match(await page.evaluate(() => document.querySelector("#editor .cm-content").textContent), /tippen geht/);
  assert.equal(await fensterZu(page), false, "Fenster bleibt offen");
  // Bedienung im Fenster wirkt
  const vorher = await page.evaluate(() => (window.__ereignisse || []).filter((e) => e.typ === "ui-warte").length);
  await thekeEreignis(page, { typ: "klick", id: "backen" });
  await warteAufBediene(page, vorher);
  assert.equal(await page.$eval('#vorschau [data-theke-id="zaehler"]', (e) => e.textContent), "1 Pizza gebacken");
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
});

e2e("Vorschaufenster ist an der Titelleiste verschiebbar und merkt sich die Position (Sitzung)", async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, HALLO);
  const a = await fensterBox(page);
  const kopf = await page.$eval('#vorschau-kopf', (k) => { const r = k.getBoundingClientRect(); return { x: r.left + 40, y: r.top + r.height / 2 }; });
  await page.mouse.move(kopf.x, kopf.y);
  await page.mouse.down();
  await page.mouse.move(kopf.x - 150, kopf.y + 60, { steps: 8 });
  await page.mouse.up();
  const b = await fensterBox(page);
  assert.ok(Math.abs(b.x - (a.x - 150)) <= 2 && Math.abs(b.y - (a.y + 60)) <= 2, `verschoben: ${JSON.stringify(a)} → ${JSON.stringify(b)}`);
  assert.ok(Math.abs(b.w - a.w) <= 1 && Math.abs(b.h - a.h) <= 1, "Größe bleibt");
  const gemerkt = await page.evaluate(() => JSON.parse(sessionStorage.getItem("pizza.vorschau") || "null"));
  assert.ok(gemerkt && Math.abs(gemerkt.x - b.x) <= 2, "Position in sessionStorage: " + JSON.stringify(gemerkt));
  // Klick auf den Schließen-Knopf in der Titelleiste verschiebt nicht
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
  // nächster Lauf öffnet an derselben Stelle
  await starteTheke(page, HALLO);
  const c = await fensterBox(page);
  assert.ok(Math.abs(c.x - b.x) <= 2 && Math.abs(c.y - b.y) <= 2, `gleiche Stelle beim nächsten Lauf: ${JSON.stringify(c)}`);
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
});

e2e("Jeder Lauf übernimmt breite/hoehe des Programms; Größe von Hand gilt bis zum Laufende (K-123)", async ({ page, oeffne }) => {
  await oeffne();
  const prog = (titel, b, h) => [
    `Theke theke = neu Theke("${titel}", breite: ${b}, hoehe: ${h});`,
    'Knopf k = neu Knopf("Titel", () -> { theke.setzeTitel("Neu"); }, id: "k");',
    "theke.zeige(neu Stapel([k]));",
    "theke.bediene();",
  ].join("\n");
  await starteTheke(page, prog("Klein", 300, 160));
  const a = await fensterBox(page);
  assert.ok(Math.abs(a.w - 302) <= 1, "Breite aus dem Programm: " + JSON.stringify(a));
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
  // zweiter Lauf, anderes Programm → neue Größe (früher: gemerkte Größe der Sitzung)
  await starteTheke(page, prog("Groß", 520, 300));
  const b = await fensterBox(page);
  assert.ok(Math.abs(b.w - 522) <= 1 && b.h > a.h + 100, "zweiter Lauf übernimmt die Programmgröße: " + JSON.stringify(b));
  // Nutzer zieht das Fenster in diesem Lauf größer → setzeTitel (sendet fenster erneut) ändert die Größe nicht
  await page.$eval(FENSTER, (f) => { f.style.width = "600px"; });
  await page.waitForFunction(() => { const g = JSON.parse(sessionStorage.getItem("pizza.vorschau") || "null"); return g && Math.abs(g.w - 600) <= 1; }, { timeout: 3000 });
  const vorher = await page.evaluate(() => (window.__ereignisse || []).filter((e) => e.typ === "ui-warte").length);
  await thekeEreignis(page, { typ: "klick", id: "k" });
  await warteAufBediene(page, vorher);
  assert.equal(await page.$eval("#vorschau-titel", (t) => t.textContent), "Neu");
  assert.ok(Math.abs((await fensterBox(page)).w - 600) <= 1, "Größe von Hand bleibt im selben Lauf");
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
  // nächster Lauf: wieder die Programmgröße
  await starteTheke(page, prog("Groß", 520, 300));
  assert.ok(Math.abs((await fensterBox(page)).w - 522) <= 1, "neuer Lauf → wieder Programmgröße");
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
});

e2e("Toast-Meldung schluckt keine Klicks auf Knöpfe der Vorschau darunter", async ({ page, oeffne }) => {
  // Regression E2E 05 „Pizza-Imperium“: seit K-123 (Programmgröße 860×800 je Lauf) lag „kauf-betrieb-1“ unten mittig im
  // Fenster – genau unter dem Toast „… in neuem Tab geöffnet“ (fixed, z-index über der Vorschau). Ein echter Mausklick
  // traf ~3 s lang den Toast statt den Knopf, das Programm bekam kein klick-Ereignis.
  await oeffne();
  await starteTheke(page, HALLO);
  // Toast über einen echten Weg auslösen (Strg+S im Editor: „… lokal gespeichert.“), während bediene() wartet
  await page.focus("#editor .cm-content");
  await strg(page, "s");
  await page.waitForSelector("#toast.sichtbar");
  // Fenster so schieben, dass die Mitte des Knopfs auf der Mitte des Toasts liegt
  await page.evaluate(() => {
    const t = document.getElementById("toast").getBoundingClientRect();
    const f = document.getElementById("vorschau");
    const k = f.querySelector('[data-theke-id="backen"]');
    const kb = k.getBoundingClientRect();
    const fb = f.getBoundingClientRect();
    f.style.left = fb.left + (t.left + t.width / 2) - (kb.left + kb.width / 2) + "px";
    f.style.top = fb.top + (t.top + t.height / 2) - (kb.top + kb.height / 2) + "px";
  });
  const lage = await page.evaluate(() => {
    const t = document.getElementById("toast"), k = document.querySelector('#vorschau [data-theke-id="backen"]');
    const tb = t.getBoundingClientRect(), kb = k.getBoundingClientRect();
    const x = kb.left + kb.width / 2, y = kb.top + kb.height / 2;
    return { sichtbar: t.classList.contains("sichtbar") && !t.hidden, ueberlappt: x >= tb.left && x <= tb.right && y >= tb.top && y <= tb.bottom, oben: k.contains(document.elementFromPoint(x, y)) };
  });
  assert.deepEqual(lage, { sichtbar: true, ueberlappt: true, oben: true }, "Toast liegt über dem Knopf, der Klick geht trotzdem an den Knopf");
  const vorher = await page.evaluate(() => (window.__ereignisse || []).filter((e) => e.typ === "ui-warte").length);
  await thekeEreignis(page, { typ: "klick", id: "backen" });
  await warteAufBediene(page, vorher, 3000);
  assert.equal(await page.$eval("#toast", (t) => t.classList.contains("sichtbar")), true, "Toast war beim Klick noch da");
  assert.equal(await page.$eval('#vorschau [data-theke-id="zaehler"]', (e) => e.textContent), "1 Pizza gebacken");
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
});

e2e("Schließen des Fensters beendet bediene() – Programm läuft zu Ende", async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, HALLO);
  assert.match((await exitBadge(page)).text, /im Ofen|wartet/);
  const vorher = await page.evaluate(() => (window.__ereignisse || []).filter((e) => e.typ === "ui-warte").length);
  await thekeEreignis(page, { typ: "klick", id: "backen" });
  await warteAufBediene(page, vorher);
  await page.click(VORSCHAU_ZU);
  assert.equal(await fensterZu(page), true, "Fenster sofort zu");
  await warteLaufEnde(page);
  assert.equal(await ausgabeAusEreignissen(page), "Theke zu. Gebacken: 1 Pizza.\n");
  assert.equal(await konsolenAusgabe(page), "Theke zu. Gebacken: 1 Pizza.\n");
  assert.equal((await exitBadge(page)).text, EXIT_TEXT[0]);
});

e2e("Abbrechen während bediene() schließt das Fenster; nächster Lauf öffnet frisch", async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, HALLO);
  const vorher = await page.evaluate(() => (window.__ereignisse || []).filter((e) => e.typ === "ui-warte").length);
  await thekeEreignis(page, { typ: "klick", id: "backen" });
  await warteAufBediene(page, vorher);
  await page.click("#knopf-abbrechen");
  await warteLaufEnde(page, 5000);
  assert.equal((await exitBadge(page)).text, "abgebrochen");
  assert.equal(await fensterZu(page), true, "Abbrechen schließt das Fenster");
  assert.doesNotMatch(await konsolenAusgabe(page), /Theke zu/);
  // frischer Lauf: Zähler wieder bei 0
  await starteTheke(page, HALLO);
  assert.equal(await page.$eval('#vorschau [data-theke-id="zaehler"]', (e) => e.textContent), "0 Pizzen gebacken");
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
});

e2e("Programmende schließt das Fenster: theke.schliesse() im Rückruf", async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, [
    'Theke theke = neu Theke("Selbst zu", breite: 300, hoehe: 160);',
    'Knopf k = neu Knopf("Fertig", () -> { theke.schliesse(); }, id: "fertig");',
    "theke.zeige(neu Stapel([k]));",
    "theke.bediene();",
    'Bote.sage(("nach bediene"));',
  ].join("\n"));
  await thekeEreignis(page, { typ: "klick", id: "fertig" });
  await warteLaufEnde(page);
  assert.equal(await fensterZu(page), true);
  assert.equal(await konsolenAusgabe(page), "nach bediene\n");
  assert.equal((await exitBadge(page)).text, EXIT_TEXT[0]);
});

e2e("Programmende schließt das Fenster: ungefangene Ananas im Rückruf (Exit 1)", async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, [
    'Theke theke = neu Theke("Kaputt", breite: 300, hoehe: 160);',
    'Knopf k = neu Knopf("Kaputt machen", () -> { wirf neu StreitAnanas(("Knopf kaputt")); }, id: "kaputt");',
    "theke.zeige(neu Stapel([k]));",
    "theke.bediene();",
    'Bote.sage(("nie"));',
  ].join("\n"));
  await thekeEreignis(page, { typ: "klick", id: "kaputt" });
  await warteLaufEnde(page);
  assert.equal(await fensterZu(page), true, "Fenster zu nach Ananas");
  assert.equal((await exitBadge(page)).text, EXIT_TEXT[1]);
  assert.doesNotMatch(await konsolenAusgabe(page), /nie/);
});

e2e("Programmende schließt das Fenster: zeige() ohne bediene()", async ({ page, oeffne }) => {
  await oeffne();
  await setzeCode(page, [
    'Theke theke = neu Theke("Kurz", breite: 300, hoehe: 160);',
    'theke.zeige(neu Stapel([neu Schild("Gleich wieder weg")]));',
    'Bote.sage(("Programm endet"));',
  ].join("\n"));
  await ereignisseLeeren(page);
  await strg(page, "Enter");
  await warteLaufEnde(page);
  await schlafe(300);
  assert.equal(await fensterZu(page), true, "kein Fenster bleibt nach Programmende offen");
  assert.equal(await konsolenAusgabe(page), "Programm endet\n");
  assert.equal((await exitBadge(page)).text, EXIT_TEXT[0]);
});

e2e("Schmaler Viewport: Vorschau als Vollbild, Schließen funktioniert", { viewport: SCHMAL }, async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, HALLO);
  const b = await fensterBox(page);
  assert.ok(b.w >= 380 && b.x <= 5, "Vollbild-Sheet auf dem Handy: " + JSON.stringify(b));
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
  assert.equal(await fensterZu(page), true);
  assert.equal(await konsolenAusgabe(page), "Theke zu. Gebacken: 0 Pizzen.\n");
});

e2e("Takt: Schläge mit Nachholregel (anzahl) über die gesteuerte Test-Uhr; echte Wartezeit erzeugt keine Schläge", async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, [
    'Theke theke = neu Theke("Takt", breite: 300, hoehe: 160);',
    "salami summe = 0;",
    'Schild s = neu Schild("0", id: "s");',
    'Takt t = neu Takt(1s, (salami n) -> { summe += n; Bote.sage(("Schlag " + n)); s.setzeText(("" + summe)); falls (summe >= 4) { theke.schliesse(); } }, id: "takt");',
    "theke.zeige(neu Stapel([s, t]));",
    "theke.bediene();",
    'Bote.sage(("Summe " + summe));',
  ].join("\n"));
  // Takt ist unsichtbar
  assert.equal(await page.$eval('#vorschau [data-theke-id="takt"]', (e) => e.hidden || !e.getClientRects().length), true, "Takt unsichtbar");
  // Uhr ist eingefroren: echte Zeit (> 1 Intervall) erzeugt keinen Schlag
  await schlafe(1200);
  assert.equal(await page.evaluate(() => window.__thekeUhr.taktGesendet), 0, "kein Schlag ohne Vorspulen");
  const zahl = () => page.evaluate(() => (window.__ereignisse || []).filter((e) => e.typ === "ui-warte").length);
  let vorher = await zahl();
  await thekeEreignis(page, { typ: "takt", id: "takt", anzahl: 1 });
  await warteAufBediene(page, vorher);
  assert.equal(await page.$eval('#vorschau [data-theke-id="s"]', (e) => e.textContent), "1");
  vorher = await zahl();
  await thekeEreignis(page, { typ: "takt", id: "takt", anzahl: 3 }); // Nachholregel: ein Schlag mit anzahl 3
  await warteLaufEnde(page);
  assert.equal(await ausgabeAusEreignissen(page), "Schlag 1\nSchlag 3\nSumme 4\n");
  assert.equal(await fensterZu(page), true, "theke.schliesse() im Takt schließt das Fenster");
  assert.equal(await page.evaluate(() => window.__thekeUhr.timer.size), 0, "Takt-Timer nach dem Schließen gestoppt");
  assert.ok(vorher > 0);
});

// K-114: eine Taste, ein Empfänger. Nach einem Mausklick bleibt der Fokus nicht auf dem Knopf (sonst klickte die Leertaste
// ihn erneut UND die Tastatur bekäme sie); Tab + Leertaste bedient den Knopf weiter, ohne zusätzliches taste.
e2e("Tastatur (K-114): Mausklick auf Kauf-Knopf, dann Leertaste → nur taste; Tab-Fokus + Leertaste → nur Klick", async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, [
    'Theke theke = neu Theke("Tasten", breite: 300, hoehe: 200);',
    "salami kaeufe = 0;",
    "salami tasten = 0;",
    'Schild s = neu Schild("0/0", id: "s");',
    'Knopf kauf = neu Knopf("Kaufen", () -> { kaeufe += 1; Bote.sage(("kauf")); s.setzeText(("" + kaeufe + "/" + tasten)); }, id: "kauf");',
    'Haken h = neu Haken("Extra", id: "haken");',
    'h.beiAenderung((an) -> { Bote.sage(("haken")); });',
    'Tastatur t = neu Tastatur((taste) -> { tasten += 1; Bote.sage(("taste " + taste)); s.setzeText(("" + kaeufe + "/" + tasten)); falls (taste == "Escape") { theke.schliesse(); } }, id: "tasten");',
    "theke.zeige(neu Stapel([s, kauf, h, t]));",
    "theke.bediene();",
  ].join("\n"));
  const zahl = () => page.evaluate(() => (window.__ereignisse || []).filter((e) => e.typ === "ui-warte").length);
  const schild = () => page.$eval('#vorschau [data-theke-id="s"]', (e) => e.textContent);
  const aktiv = () => page.evaluate(() => { const a = document.activeElement; return a ? (a.className || a.tagName) : null; });
  // Echter Mausklick auf den Kauf-Knopf
  let vorher = await zahl();
  await page.click('#vorschau [data-theke-id="kauf"]');
  await warteAufBediene(page, vorher);
  assert.equal(await schild(), "1/0");
  assert.match(await aktiv(), /^theke( |$)/, "Fokus liegt nach dem Mausklick auf der Theke-Wurzel");
  // Leertaste: nur taste, kein zweiter Kauf
  vorher = await zahl();
  await page.keyboard.press("Space");
  await warteAufBediene(page, vorher);
  await schlafe(150);
  assert.equal(await schild(), "1/1", "Leertaste nach Mausklick: kein zweiter Klick");
  // Enter ebenso
  vorher = await zahl();
  await page.keyboard.press("Enter");
  await warteAufBediene(page, vorher);
  await schlafe(150);
  assert.equal(await schild(), "1/2");
  // Haken per Mausklick auf den Text (Label fokussiert die Box) → Fokus zurück an die Wurzel
  vorher = await zahl();
  await page.click('#vorschau [data-theke-id="haken"] .theke-haken-text');
  await warteAufBediene(page, vorher);
  assert.match(await aktiv(), /^theke( |$)/, "Fokus nach Haken-Klick auf der Wurzel");
  // Barrierefreiheit: Tab auf den Knopf, Leertaste klickt ihn – und nur ihn
  await page.$eval('#vorschau .theke', (w) => w.focus());
  vorher = await zahl();
  await page.keyboard.press("Tab");          // Tab selbst ist eine Taste (K-110) und kommt als taste an
  await warteAufBediene(page, vorher);
  assert.match(await aktiv(), /theke-knopf/, "Tab erreicht den Knopf");
  vorher = await zahl();
  await page.keyboard.press("Space");
  await warteAufBediene(page, vorher);
  await schlafe(150);
  assert.equal(await schild(), "2/3", "Tab + Leertaste: genau ein Klick, kein taste");
  assert.match(await aktiv(), /theke-knopf/, "Tastatur-Klick lässt den Fokus auf dem Knopf");
  await page.keyboard.press("Escape");
  await warteLaufEnde(page);
  assert.equal(await konsolenAusgabe(page), "kauf\ntaste Leertaste\ntaste Enter\nhaken\ntaste Tab\nkauf\ntaste Escape\n");
});

const warteText = (page, id, text) => page.waitForFunction((i, t) => document.querySelector(`#vorschau [data-theke-id="${i}"]`)?.textContent === t, { timeout: 8000 }, id, text);
const feldWert = (page) => page.$eval('#vorschau [data-theke-id="e"]', (e) => e.value);
const warteFeld = (page, text) => page.waitForFunction((t) => document.querySelector('#vorschau [data-theke-id="e"]')?.value === t, { timeout: 8000 }, text);
const schliesseUndWarte = async (page) => { await page.click(VORSCHAU_ZU); await warteLaufEnde(page); };

e2e("zeige() nach schliesse() oder X öffnet das Fenster wieder (K-058)", async ({ page, oeffne }) => {
  await oeffne();
  for (const [weg, waehler] of [["schliesse()", '#vorschau [data-theke-id="weiter"]'], ["X", VORSCHAU_ZU]]) {
    await starteTheke(page, [
      'Theke t = neu Theke("Eins", breite: 300, hoehe: 160);',
      't.zeige(neu Knopf("Weiter", () -> { t.schliesse(); }, id: "weiter"));',
      "t.bediene();",
      'Bote.sage("Fenster zu");',
      'Schild s = neu Schild("-", id: "s");',
      't.zeige(neu Stapel([s, neu Tastatur(x -> { falls (x == "f") { t.schliesse(); } sonst { s.setzeText(x); } })]));',
      "t.bediene();",
      'Bote.sage("Ende");',
    ].join("\n"));
    await page.click(waehler);
    await page.waitForSelector(`${FENSTER}:not([hidden]) [data-theke-id="s"]`, { visible: true, timeout: 8000 });
    // Fokus liegt wieder in der Theke: die Tastatur hört ohne Klick
    await page.keyboard.press("ArrowLeft");
    await warteText(page, "s", "Links");
    await page.keyboard.press("f");
    await warteLaufEnde(page);
    assert.equal(await fensterZu(page), true, weg);
    assert.equal(await ausgabeAusEreignissen(page), "Fenster zu\nEnde\n", weg);
  }
});

e2e("X während eines Rückrufs, der danach zeige() ruft: das Fenster bleibt zu; erst ein zeige() nach bediene() öffnet es wieder", async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, [
    'Theke t = neu Theke("Seiten", breite: 300, hoehe: 160);',
    'Knopf k = neu Knopf("Weiter", () -> { t.zeige(neu Schild("Seite 2", id: "s2")); Bote.sage("Seite 2"); }, id: "weiter");',
    "t.zeige(k);",
    "t.bediene();",
    'Bote.sage("zu");',
    'margherita a = Bestellannahme.lies();',
    't.zeige(neu Schild("Seite 3", id: "s3"));',
    "t.bediene();",
  ].join("\n"));
  await page.evaluate((zu) => {
    window.__auf = 0;
    new MutationObserver(() => { if (!document.getElementById("vorschau").hidden) window.__auf++; }).observe(document.getElementById("vorschau"), { attributes: true, attributeFilter: ["hidden"] });
    // beides in einem Zug: das X liegt schon in der Schlange, wenn der Rückruf seine neue Seite schickt
    document.querySelector('#vorschau [data-theke-id="weiter"]').click();
    document.querySelector(zu).click();
  }, VORSCHAU_ZU);
  assert.equal(await warteEingabeOderEnde(page), "eingabe");
  assert.equal(await ausgabeAusEreignissen(page), "Seite 2\nzu\n");
  assert.deepEqual([await fensterZu(page), await page.evaluate(() => window.__auf)], [true, 0], "geht nicht wieder auf");
  await sendeEingabe(page, "ja");
  await page.waitForSelector(`${FENSTER}:not([hidden]) [data-theke-id="s3"]`, { visible: true, timeout: 8000 });
  await schliesseUndWarte(page);
});

e2e("Tastatur hört sofort und bleibt am Leben: ohne Knopf, inaktiver/versteckter Knopf, Knopf im Rückruf abgeschaltet (K-110)", async ({ page, oeffne }) => {
  await oeffne();
  const prog = (extra, kinder) => [
    'Theke t = neu Theke("Spiel", breite: 300, hoehe: 200);',
    'Schild s = neu Schild("-", id: "s");',
    "Tastatur k = neu Tastatur(x -> { s.setzeText(x); });",
    'Knopf start = neu Knopf("Start", id: "start");',
    extra,
    `t.zeige(neu Stapel([k, s${kinder}]));`,
    "t.bediene();",
  ].join("\n");
  for (const [extra, kinder] of [["", ""], ["start.aktiv(nein);", ", start"], ["start.sichtbar(nein);", ", start"]]) {
    await starteTheke(page, prog(extra, kinder));
    await page.waitForFunction(() => document.activeElement?.classList.contains("theke"), { timeout: 5000 });
    await page.keyboard.press("ArrowLeft");
    await warteText(page, "s", "Links");
    await schliesseUndWarte(page);
  }
  for (const danach of ["start.aktiv(nein);", "start.sichtbar(nein);"]) {
    await starteTheke(page, prog(`start.beiKlick(() -> { ${danach} s.setzeText("los"); });`, ", start"));
    await page.waitForFunction(() => document.activeElement?.dataset.thekeId === "start", { timeout: 5000 });
    await page.keyboard.press("Enter");
    await warteText(page, "s", "los");
    await page.keyboard.press("ArrowRight");
    await warteText(page, "s", "Rechts");
    await schliesseUndWarte(page);
  }
});

e2e("Eingabe: Tippen bei langsamem Rückruf, Schreibmarke in der Mitte und Komposition", async ({ page, oeffne }) => {
  await oeffne();
  // Chat: x kommt, während der Rückruf noch rechnet – es bleibt im Feld, und wert() liefert genau das Gezeigte
  await starteTheke(page, [
    'Theke t = neu Theke("Chat", breite: 300, hoehe: 200);',
    'Eingabe e = neu Eingabe("", id: "e"); Schild s = neu Schild("-", id: "s");',
    'Knopf k = neu Knopf("Zeig", () -> { s.setzeText("[" + e.wert() + "]"); }, id: "k");',
    'e.beiEnter(w -> { für (salami i = 0; i < 900000; i++) { } e.setzeWert(""); s.setzeText("leer"); });',
    "t.zeige(neu Stapel([e, s, k])); t.bediene();",
  ].join("\n"));
  await page.focus('#vorschau [data-theke-id="e"]');
  await page.keyboard.type("hallo");
  await page.keyboard.press("Enter");
  await page.keyboard.type("x");
  await warteText(page, "s", "leer");
  assert.equal(await feldWert(page), "x");
  await page.click('#vorschau [data-theke-id="k"]');
  await warteText(page, "s", "[x]");
  await schliesseUndWarte(page);

  await starteTheke(page, [
    'Theke t = neu Theke("Groß", breite: 300, hoehe: 200);',
    'Eingabe e = neu Eingabe("", id: "e");',
    "e.beiAenderung(w -> { e.setzeWert(w.groß()); });",
    "t.zeige(neu Stapel([e])); t.bediene();",
  ].join("\n"));
  await page.focus('#vorschau [data-theke-id="e"]');
  await page.keyboard.type("pizza");
  await warteFeld(page, "PIZZA");
  await page.keyboard.press("Home");
  for (const [taste, soll] of [["x", "XPIZZA"], ["y", "XYPIZZA"], ["z", "XYZPIZZA"]]) {
    await page.keyboard.type(taste);
    await warteFeld(page, soll);
  }
  // IME: der Text wird während der Komposition nicht umgeschrieben (sonst „KKAKAF…“), danach schon
  await page.$eval('#vorschau [data-theke-id="e"]', (e) => { e.select(); });
  await page.keyboard.press("Backspace");
  await warteFeld(page, "");
  const cdp = await page.createCDPSession();
  for (const text of ["k", "ka", "kaf", "kafe"]) {
    await cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
    await schlafe(80);
  }
  assert.equal(await feldWert(page), "kafe");
  await cdp.send("Input.insertText", { text: "kafe" });
  await warteFeld(page, "KAFE");
  await schliesseUndWarte(page);
});

e2e("Eingabe behält den Fokus beim Umbau mit leeren()/hinzu(), auch wenn davor etwas wegfällt", async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, [
    'Theke t = neu Theke("Formular", breite: 300, hoehe: 200);',
    'Eingabe e = neu Eingabe("", id: "e"); Schild s = neu Schild("Bitte ausfüllen", id: "s"); Stapel st = neu Stapel([s, e]);',
    'e.beiAenderung(w -> { st.leeren(); falls (w == "") { st.hinzu(s); } st.hinzu(e); });',
    "t.zeige(st); t.bediene();",
  ].join("\n"));
  await page.focus('#vorschau [data-theke-id="e"]');
  await page.keyboard.type("hallo", { delay: 60 });
  await warteFeld(page, "hallo");
  await page.waitForFunction(() => !document.querySelector('#vorschau [data-theke-id="s"]'), { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.activeElement.dataset.thekeId), "e");
  await schliesseUndWarte(page);
});

e2e("stil hoehe: Stapel und Abschnitt rollen, ihre Kinder behalten ihre Höhe (K-122); gewählte Option bleibt unter dem Zeiger lesbar", async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, [
    'Theke t = neu Theke("Lager", breite: 420, hoehe: 700);',
    'Blech<Zutat> b = [neu Tabelle(["Sorte"], [["Margherita"], ["Salami"]], id: "tab"), neu Auswahl(["klein", "groß"], id: "a").stil("farbe", "mozzarella"),',
    '  neu Fortschritt(0.5, id: "f"), neu Schild("zwei Zeilen", id: "z").stil("zeilen", 2), neu Stapel([neu Schild("innen")], id: "i").stil("hoehe", 60)];',
    "Blech<Zutat> c = [];",
    'für (salami i : [1 .. 12]) { b.hinzu(neu Schild("Bestellung " + i)); c.hinzu(neu Schild("Offen " + i)); }',
    't.zeige(neu Stapel([neu Stapel(b, id: "st").stil("hoehe", 200), neu Abschnitt("Offen", c, id: "ab").stil("hoehe", 120)]));',
    "t.bediene();",
  ].join("\n"));
  const m = await page.evaluate(() => {
    const q = (id) => document.querySelector(`#vorschau [data-theke-id="${id}"]`);
    const h = (id) => q(id).offsetHeight;
    const inhalt = q("ab").querySelector(".theke-abschnitt-inhalt");
    return { st: h("st"), rollt: q("st").scrollHeight > 200, tab: h("tab") >= q("tab").firstChild.offsetHeight, a: h("a") >= 36, f: h("f") >= 8, z: h("z") >= 30, i: h("i"),
      ab: h("ab"), abRollt: inhalt.scrollHeight > inhalt.clientHeight, abDicht: q("ab").scrollHeight <= q("ab").offsetHeight };
  });
  assert.deepEqual(m, { st: 200, rollt: true, tab: true, a: true, f: true, z: true, i: 60, ab: 120, abRollt: true, abDicht: true });
  const farbe = () => page.$eval('#vorschau .theke-auswahl-option-an', (o) => getComputedStyle(o).color);
  await page.click('#vorschau [data-theke-id="a"] button:nth-child(2)');
  await schlafe(300);   // Farbübergang
  const unterZeiger = await farbe();
  await page.mouse.move(1, 1);
  await schlafe(300);
  assert.equal(unterZeiger, await farbe());
  await schliesseUndWarte(page);
});

// ---------------------------------------------------------------- Formular: Datum, Zahlen, Verweis, zeigeDich (K-183 … K-186)
const FORMULAR = [
  'Theke t = neu Theke("Formular", breite: 360, hoehe: 300);',
  'Eingabe d = neu Eingabe("2026-03-29", "Einzug", art: "datum", id: "d");',
  'Eingabe z = neu Eingabe(art: "zahl", id: "z");',
  'Schild s = neu Schild("", id: "s");',
  'Schild luecke = neu Schild("");',
  'luecke.stil("hoehe", 600);',
  'Eingabe unten_ = neu Eingabe(id: "u");',
  'salami n = 0;',
  'leer zeig(margherita was, margherita w) { n++; s.setzeText((n + " " + was + " [" + w + "]")); }',
  'd.beiAenderung(w -> zeig("datum", w));',
  'd.beiEnter(w -> { zeig("enter", w); d.setzeWert("2024-02-29"); });',
  'z.beiAenderung(w -> zeig("zahl", w));',
  'z.beiEnter(w -> { unten_.zeigeDich(); });',
  't.zeige(neu Stapel([s, d, z, neu Verweis("BGB", "https://www.gesetze-im-internet.de/bgb/__288.html", id: "v"), luecke, unten_]));',
  't.bediene();',
].join("\n");

for (const zone of ["America/Los_Angeles", "Pacific/Auckland", "Europe/Berlin"]) {
  e2e("Datumsfeld in " + zone + ": wählen, ändern, leeren – kein Tag verschoben (K-183)", async ({ page, oeffne }) => {
    await page.emulateTimezone(zone);
    await oeffne();
    await starteTheke(page, FORMULAR);
    const D = '#vorschau [data-theke-id="d"]';
    const wert = () => page.$eval(D, (e) => e.value);
    assert.deepEqual(await page.$eval(D, (e) => [e.type, e.value]), ["date", "2026-03-29"]);
    // Tag, Monat, Jahr stehen in der Reihenfolge der Browser-Sprache (je nach Rechner de oder en-US)
    const folge = await page.evaluate(() => new Intl.DateTimeFormat().formatToParts(new Date()).map((t) => t.type).filter((t) => t !== "literal"));
    const auf = async (teil) => { await page.click(D, { offset: { x: 16, y: 18 } }); for (let i = folge.indexOf(teil); i > 0; i--) await page.keyboard.press("ArrowRight"); };
    const tippe = async (teile) => { for (const [teil, ziffern] of Object.entries(teile)) { await auf(teil); await page.keyboard.type(ziffern); } };
    await tippe({ month: "12", day: "31" });
    await page.waitForFunction(() => /datum \[2026-12-31\]$/.test(document.querySelector('#vorschau [data-theke-id="s"]').textContent));
    assert.equal(await wert(), "2026-12-31");
    // Pfeil im Tag: einen Tag zurück
    await auf("day");
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(() => /datum \[2026-12-30\]$/.test(document.querySelector('#vorschau [data-theke-id="s"]').textContent));
    // halb gelöscht: das Programm hört nichts, beim Verlassen steht das alte Datum wieder da
    const vorher = await page.$eval('#vorschau [data-theke-id="s"]', (e) => e.textContent);
    await page.keyboard.press("Backspace");
    assert.equal(await page.$eval(D, (e) => e.validity.badInput), true);
    await page.focus('#vorschau [data-theke-id="z"]');
    assert.equal(await wert(), "2026-12-30");
    assert.equal(await page.$eval(D, (e) => e.validity.badInput), false);
    assert.equal(await page.$eval('#vorschau [data-theke-id="s"]', (e) => e.textContent), vorher);
    // Teil für Teil geleert → genau einmal ""
    for (const teil of folge) { await auf(teil); await page.keyboard.press("Backspace"); }
    await page.waitForFunction(() => /datum \[\]$/.test(document.querySelector('#vorschau [data-theke-id="s"]').textContent));
    // Enter meldet das Datum, das Programm setzt ein anderes
    await tippe({ day: "02", month: "01", year: "2027" });
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => /enter \[2027-01-02\]$/.test(document.querySelector('#vorschau [data-theke-id="s"]').textContent));
    await page.waitForFunction((sel) => document.querySelector(sel).value === "2024-02-29", {}, D);
    await schliesseUndWarte(page);
  });
}

e2e("Zahlenfeld: 320.000, 1.234,56 und 320,000 kommen unverändert an (K-183)", async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, FORMULAR);
  const Z = '#vorschau [data-theke-id="z"]';
  assert.deepEqual(await page.$eval(Z, (e) => [e.type, e.inputMode]), ["text", "decimal"]);
  for (const text of ["320.000", "1.234,56", "320,000"]) {
    await page.click(Z, { count: 3 });
    await page.keyboard.type(text);
    await page.waitForFunction((t) => document.querySelector('#vorschau [data-theke-id="s"]').textContent.endsWith(" zahl [" + t + "]"), {}, text);
    assert.equal(await page.$eval(Z, (e) => e.value), text);
  }
  await schliesseUndWarte(page);
});

e2e("Verweis öffnet eine eigene Seite, das Programm bleibt, wo es war; zeigeDich rollt und fokussiert (K-184, K-185)", async ({ page, kontext, oeffne }) => {
  await oeffne();
  await starteTheke(page, FORMULAR);
  await page.click('#vorschau [data-theke-id="z"]');
  await page.keyboard.type("7");
  await warteText(page, "s", "1 zahl [7]");
  const adresse = page.url();
  for (const oeffnen of [() => page.click('#vorschau [data-theke-id="v"]'), async () => { await page.focus('#vorschau [data-theke-id="v"]'); await page.keyboard.press("Enter"); }]) {
    const neu = new Promise((ok) => kontext.once("targetcreated", ok));
    const anfrage = kontext.waitForTarget((t) => t.url().startsWith("https://www.gesetze-im-internet.de/bgb/__288.html"), { timeout: 8000 });
    await oeffnen();
    const ziel = await neu;
    await anfrage;
    const seite2 = await ziel.page();
    assert.notEqual(seite2, page);
    assert.equal(await seite2.evaluate(() => window.opener).catch(() => null), null);
    await seite2.close();
    await page.bringToFront();
  }
  assert.equal(page.url(), adresse);
  await warteText(page, "s", "1 zahl [7]");
  await page.click('#vorschau [data-theke-id="z"]');
  await page.keyboard.type("8");
  await warteText(page, "s", "2 zahl [78]");
  // zeigeDich: das Feld weit unten kommt ins Bild und hat die Schreibmarke
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => {
    const e = document.querySelector('#vorschau [data-theke-id="u"]'), r = e.getBoundingClientRect(), f = e.closest(".theke").getBoundingClientRect();
    return document.activeElement === e && r.top >= f.top && r.bottom <= f.bottom + 1;
  }, { timeout: 8000 });
  await schliesseUndWarte(page);
});

// ---------------------------------------------------------------- v8: Raster, Dialog, Fenster (K-193 … K-198)
const BRETT = [
  'Theke t = neu Theke("Brett", breite: 420, hoehe: 640);',
  'Raster r = neu Raster(12, 12, name: "Feld", id: "r");',
  'Schild s = neu Schild("", id: "s");',
  'Schild g = neu Schild("", id: "g").binde("text", () -> t.fensterBreite() + " " + t.vollbild() + " " + t.kannVollbild());',
  'salami n = 0;',
  'leer zeig(margherita was) { n++; s.setzeText(n + " " + was); }',
  'margherita zug = "";',
  'r.beiKlick((z, sp) -> { r.zelle(z, sp, zeichen: r.liesZelle(z, sp, "zeichen") == "" ? "x" : ""); zeig("klick " + z + "," + sp); });',
  'r.beiZiehen((z, sp, erste) -> { falls (erste) { zug = ""; } zug = zug + z + "," + sp + ";"; r.zelle(z, sp, farbe: "tomate"); });',
  'r.beiZiehEnde(() -> zeig("zug " + zug));',
  'r.beiTaste((taste, z, sp) -> { r.zelle(z, sp, zeichen: taste); zeig("taste " + taste + " " + z + "," + sp); });',
  'Eingabe e = neu Eingabe("", id: "e");',
  'Dialog d = neu Dialog("Frage", neu Stapel([e, neu Knopf("Ja", () -> { zeig("ja " + e.wert()); }, id: "ja")]), id: "d");',
  'd.beiSchliessen(() -> zeig("zu"));',
  't.zeige(neu Stapel([neu Reihe([neu Knopf("Auf", () -> d.oeffne(), id: "auf"), neu Knopf("Voll", () -> t.vollbild(!t.vollbild()), id: "voll")]), s, g, r, d]));',
  't.bediene();',
].join("\n");
const zelle = (z, s) => `#vorschau [data-theke-id="r"] [data-theke-zelle="${(z - 1) * 12 + s - 1}"]`;
const mitte = (page, sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
const inhalt = (page, z, s) => page.$eval(zelle(z, s), (e) => e.querySelector(".theke-zelle-inhalt").textContent);

e2e("Raster: klicken, schnell ziehen ohne Lücken, Pfeile und Tasten (K-193)", async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, BRETT);
  // Zellen sind quadratisch und das ganze Brett ist breit
  const box = await page.$eval(zelle(1, 1), (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
  assert.ok(Math.abs(box[0] - box[1]) < 1 && box[0] > 20, "Zelle " + box);
  await page.click(zelle(3, 4));
  await warteText(page, "s", "1 klick 3,4");
  assert.equal(await inhalt(page, 3, 4), "x");
  // Zug über zehn Zellen in nur zwei Mausschritten
  const a = await mitte(page, zelle(5, 2)), b = await mitte(page, zelle(5, 11));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 2 });
  await page.mouse.up();
  const soll = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((s) => "5," + s + ";").join("");
  await warteText(page, "s", "2 zug " + soll);
  assert.equal(await page.$$eval('#vorschau [data-theke-zelle]', (l) => new Set(l.filter((e) => e.style.cssText.includes("tomate")).map((e) => e.dataset.thekeZelle)).size), 10);
  // Der Zug hat Zelle 5,2 gewählt; das Raster hat den Fokus
  for (const k of ["ArrowDown", "ArrowRight", "7"]) await page.keyboard.press(k);
  await warteText(page, "s", "3 taste 7 6,3");
  assert.equal(await inhalt(page, 6, 3), "7");
  await schliesseUndWarte(page);
});

e2e("Dialog: öffnen, tippen, Esc und X schließen, Fokus kommt zurück (K-194)", async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, BRETT);
  const offen = () => page.$$eval('#vorschau [role="dialog"]', (l) => l.some((e) => e.getClientRects().length > 0));
  assert.equal(await offen(), false);
  const warteOffen = (soll) => page.waitForFunction((x) => [...document.querySelectorAll('#vorschau [role="dialog"]')].some((e) => e.getClientRects().length > 0) === x, {}, soll);
  await page.focus('#vorschau [data-theke-id="auf"]');
  await page.keyboard.press("Enter");
  await warteOffen(true);
  await page.click('#vorschau [data-theke-id="e"]');
  await page.keyboard.type("Mia");
  await page.click('#vorschau [data-theke-id="ja"]');
  await warteText(page, "s", "1 ja Mia");
  // Das Brett dahinter ist verdeckt: ein Klick dorthin trifft nicht das Raster
  const p = await mitte(page, zelle(12, 1));
  assert.equal(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y).closest(".theke-raster"), p), false);
  await page.keyboard.press("Escape");
  await warteText(page, "s", "2 zu");
  await warteOffen(false);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.thekeId), "auf");
  await page.click('#vorschau [data-theke-id="auf"]');
  await warteOffen(true);
  await page.click("#vorschau .theke-dialog-zu");
  await warteText(page, "s", "3 zu");
  await schliesseUndWarte(page);
});

e2e("Fenstergröße und Vollbild kommen beim Programm an (K-198)", async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, BRETT);
  const warteStand = (fn) => page.waitForFunction(fn, { timeout: 8000 });
  await warteStand(() => / nein ja$/.test(document.querySelector('#vorschau [data-theke-id="g"]').textContent));
  await page.click('#vorschau [data-theke-id="voll"]');
  await warteStand(() => document.querySelector('#vorschau [data-theke-id="g"]').textContent === innerWidth + " ja ja" && document.fullscreenElement);
  await page.click('#vorschau [data-theke-id="voll"]');
  await warteStand(() => / nein ja$/.test(document.querySelector('#vorschau [data-theke-id="g"]').textContent) && !document.fullscreenElement);
  await schliesseUndWarte(page);
});

e2e("Raster auf dem Handy: antippen und mit dem Finger ziehen, die Seite rollt dabei nicht (K-193)", { viewport: SCHMAL }, async ({ page, oeffne }) => {
  await oeffne();
  await starteTheke(page, BRETT);
  const p = await mitte(page, zelle(2, 3));
  await page.touchscreen.tap(p.x, p.y);
  await warteText(page, "s", "1 klick 2,3");
  const a = await mitte(page, zelle(2, 3)), b = await mitte(page, zelle(8, 3));   // erst jetzt: das Schild darüber war leer
  const vorher = await page.$eval("#vorschau .theke", (e) => e.scrollTop);
  await page.touchscreen.touchStart(a.x, a.y);
  for (let i = 1; i <= 4; i++) await page.touchscreen.touchMove(a.x, a.y + (b.y - a.y) * i / 4);
  await page.touchscreen.touchEnd();
  await warteText(page, "s", "2 zug " + [2, 3, 4, 5, 6, 7, 8].map((z) => z + ",3;").join(""));
  assert.equal(await page.$eval("#vorschau .theke", (e) => e.scrollTop), vorher);
  await schliesseUndWarte(page);
});
