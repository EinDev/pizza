// Herd im Playground und als App-Link (Paket H6, HERD.md §7.2): ein kleines Herd-Programm startet, das Vorschaufenster
// erscheint mit Canvas (Render-Worker, WebGL2/SwiftShader – headless, nie die echte GPU), ein Tastendruck bewegt etwas,
// Schließen beendet den Lauf. App-Link: Spielfeld bildschirmfüllend, X schließt.
import assert from "node:assert/strict";
import { e2e, setzeCode, strg, warteLaufEnde, konsolenAusgabe, VORSCHAU, VORSCHAU_ZU, schlafe, screenshot } from "../hilfen.mjs";

const PROG = [
  'Herd herd = neu Herd("E2E-Herd", breite: 320, hoehe: 180);',
  'herd.hintergrund("ofen");',
  'Teil ball = herd.kreis(160, 90, 10, farbe: "tomate");',
  "herd.backe(() -> {",
  '    falls (herd.taste("Rechts")) { ball.verschiebe(4, 0); }',
  '    falls (herd.gedrueckt("Rechts")) { Bote.sage(("druck")); }',
  '    falls (herd.losgelassen("Rechts")) { Bote.sage(("los x=" + ball.x())); }',
  '    falls (herd.klick()) { Bote.sage(("klick " + herd.mausX() + "," + herd.mausY())); }',
  "});",
  'Bote.sage(("Ende"));',
].join("\n");

const CANVAS = '#vorschau [data-testid="herd-canvas"]';

async function warteBereit(page, timeout = 30_000) {
  await page.waitForSelector(CANVAS + '[data-bereit="1"]', { timeout });
}

async function warteAusgabe(page, re, timeout = 10_000) {
  await page.waitForFunction((q) => new RegExp(q).test(document.getElementById("konsole-inhalt").textContent), { timeout, polling: 50 }, re.source);
}

e2e("Herd: Programm öffnet das Vorschaufenster, Taste bewegt, Klick in Spielfeld-Koordinaten, Schließen beendet den Lauf", { timeout: 90_000 }, async ({ page, oeffne }) => {
  await oeffne();
  await setzeCode(page, PROG);
  await strg(page, "Enter");
  await warteBereit(page);
  const info = await page.evaluate((sel) => {
    const v = document.querySelector("#vorschau");
    const c = document.querySelector(sel);
    const r = v.getBoundingClientRect(), cr = c.getBoundingClientRect();
    const st = document.querySelector('#vorschau [data-testid="herd-status"]');
    return {
      titel: document.getElementById("vorschau-titel").textContent, w: r.width, h: r.height, cw: cr.width, ch: cr.height,
      schnittstelle: c.dataset.schnittstelle, status: st && st.dataset.schnittstelle, fokus: document.activeElement === c,
      gehoertWorker: !c.getContext,   // nach transferControlToOffscreen gibt es keinen Kontext mehr im Hauptthread
      ereignisse: (window.__ereignisse || []).filter((e) => e.typ === "herd").map((e) => e.art),
    };
  }, CANVAS);
  assert.equal(info.titel, "E2E-Herd");
  assert.equal(info.schnittstelle, "WebGL2", "headless ohne GPU: WebGL2 (SwiftShader)");
  assert.equal(info.status, "WebGL2");
  // K-123: Fenstergröße = Programmgröße (+ Rahmen/Titelleiste)
  assert.ok(Math.abs(info.cw - 320) <= 2 && Math.abs(info.ch - 180) <= 2, "Canvas 320 × 180: " + JSON.stringify(info));
  assert.ok(info.fokus, "Canvas hat den Fokus");
  assert.deepEqual(info.ereignisse, ["fenster"], "an die Seite gehen nur fenster/schliesse, keine Bilder");
  // Bilder laufen (Statistik meldet die Bildnummer)
  await page.waitForFunction((sel) => Number(document.querySelector(sel).dataset.bild || 0) > 10, { timeout: 15_000 }, CANVAS);
  if (process.env.HERD_BILDER) await screenshot(page, "herd-playground");

  // Taste: gehalten bewegt, gedrueckt/losgelassen einmal
  await page.focus(CANVAS);
  await page.keyboard.down("ArrowRight");
  await warteAusgabe(page, /druck/);
  await schlafe(300);
  await page.keyboard.up("ArrowRight");
  await warteAusgabe(page, /los x=\d+/);
  const x = await page.evaluate(() => Number(/los x=(\d+(?:\.\d+)?)/.exec(document.getElementById("konsole-inhalt").textContent)[1]));
  assert.ok(x > 160, "Ball nach rechts bewegt: x = " + x);

  // Klick in Spielfeld-Koordinaten (Mitte des Canvas = Mitte des Spielfelds)
  const m = await page.$eval(CANVAS, (c) => { const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(m.x, m.y);
  await warteAusgabe(page, /klick \d+/);
  const k = await page.evaluate(() => /klick (-?[\d.]+),(-?[\d.]+)/.exec(document.getElementById("konsole-inhalt").textContent).slice(1).map(Number));
  assert.ok(Math.abs(k[0] - 160) <= 2 && Math.abs(k[1] - 90) <= 2, "Klick bei (160, 90): " + k);

  // Schließen = geschlossen → backe kehrt zurück, Programm läuft zu Ende
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
  assert.match(await konsolenAusgabe(page), /Ende\n$/);
  assert.equal(await page.$eval(VORSCHAU, (v) => v.hidden), true, "Fenster zu");
  // welcher Motor lief (Auto: Wasm, sobald Paket H4 Herd-Programme übersetzt – sonst Interpreter-Rückfall)
  const motor = await page.evaluate(() => (window.__ereignisse || []).filter((e) => e.typ === "motor").map((e) => e.motor).pop());
  console.log("  Motor (Auto): " + motor);
});

// H-K12 (K-151): Maus aus dem Vorschaufenster (Pointer-Ereignisse → Render-Worker → takt-Ereignis) erreicht den Herd-Kern
// (`eingabe` je Takt) – ein Taster wird geklickt, ein Regler gezogen, wie im nativen Fenster.
const UI_PROG = [
  'Herd herd = neu Herd("E2E-UI", breite: 320, hoehe: 180);',
  'herd.hintergrund("ofen");',
  'Taster t = herd.gruppe(160, 60).mit(neu Taster(inhalt: "Klick"));',
  'Regler r = herd.gruppe(160, 130).mit(neu Regler(breite: 200));',
  'herd.backe(() -> {',
  '    falls (t.geklickt()) { Bote.sage(("geklickt")); }',
  '    falls (r.geaendert() && r.wert() == 1) { Bote.sage(("regler voll")); }',
  '});',
  'Bote.sage(("Ende " + r.wert()));',
].join("\n");

e2e("Herd-UI: Taster und Regler mit der Maus im Vorschaufenster (Render-Worker → Kern)", { timeout: 90_000 }, async ({ page, oeffne }) => {
  await oeffne();
  await setzeCode(page, UI_PROG);
  await strg(page, "Enter");
  await warteBereit(page);
  await page.waitForFunction((sel) => Number(document.querySelector(sel).dataset.bild || 0) > 5, { timeout: 15_000 }, CANVAS);
  // Spielfeld-Punkt → Seitenkoordinaten (Canvas = Spielfeld 320 × 180)
  const r = await page.$eval(CANVAS, (c) => { const b = c.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
  const punkt = (x, y) => [r.x + (x / 320) * r.w, r.y + (y / 180) * r.h];
  await page.mouse.move(...punkt(160, 60));
  await schlafe(100);
  await page.mouse.down();
  await schlafe(100);
  await page.mouse.up();
  await warteAusgabe(page, /geklickt/);
  // Regler: auf den Knauf drücken, über das rechte Ende hinaus ziehen (geklemmt auf 1), loslassen
  await page.mouse.move(...punkt(160, 130));
  await page.mouse.down();
  for (const x of [200, 240, 300]) { await page.mouse.move(...punkt(x, 132)); await schlafe(60); }
  await page.mouse.up();
  await warteAusgabe(page, /regler voll/);
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
  assert.match(await konsolenAusgabe(page), /geklickt\n(.*\n)*regler voll\n(.*\n)*Ende 1\n$/);
});

// Pointer Lock sperrt auch im headless Chrome unter Windows den echten Mauszeiger des Rechners (und zählt dessen
// Bewegungen mit) – diese Tests laufen deshalb nur auf ausdrücklichen Wunsch: E2E_MAUSFANG=1 (Maus dabei nicht benutzen).
const OHNE_MAUSFANG = process.env.E2E_MAUSFANG ? false : "greift den echten Mauszeiger – nur mit E2E_MAUSFANG=1";

// K-155: Mausfang (Pointer Lock) und Rohbewegung – der Wunsch kommt vom Programm, gefangen wird mit dem Klick ins Bild (der Klick
// kommt an, mausGefangen() ist dort noch nein), movementX/Y kommen als bewegung im takt an; mausFangen(nein) gibt frei. Dazu Umschalt als eigene Taste
// und Loslassen nach physischer Taste (Umschalt vor „w“ los lässt kein „W“ hängen).
const FANG_PROG = [
  'Herd herd = neu Herd("E2E-Fang", breite: 320, hoehe: 180);',
  'herd.hintergrund("ofen");',
  'funghi summe = 0;',
  'diavolo war = nein;',
  'herd.mausFangen();',
  'herd.backe(() -> {',
  '    summe = summe + herd.mausDX();',
  '    falls (herd.mausGefangen() != war) { war = herd.mausGefangen(); Bote.sage(("gefangen " + war)); }',
  '    falls (herd.klick()) { Bote.sage(("klick " + herd.mausGefangen())); }',
  '    falls (herd.gedrueckt("Umschalt")) { Bote.sage(("umschalt")); }',
  '    falls (herd.gedrueckt("x")) { Bote.sage(("dx " + summe)); herd.mausFangen(nein); }',
  '    falls (herd.gedrueckt("p")) { Bote.sage(("tasten " + herd.taste("w") + " " + herd.taste("W") + " " + herd.taste("Umschalt"))); }',
  '});',
].join("\n");

e2e("Herd: Mausfang per Klick ins Bild (Pointer Lock), Rohbewegung, mausFangen(nein) gibt frei, Umschalt als Taste", { timeout: 90_000 , skip: OHNE_MAUSFANG }, async ({ page, oeffne }) => {
  await oeffne();
  await setzeCode(page, FANG_PROG);
  await strg(page, "Enter");
  await warteBereit(page);
  await page.waitForFunction((sel) => Number(document.querySelector(sel).dataset.bild || 0) > 5, { timeout: 15_000 }, CANVAS);
  const r = await page.$eval(CANVAS, (c) => { const b = c.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
  await page.mouse.move(r.x, r.y);
  await page.mouse.click(r.x, r.y);
  await page.waitForFunction((sel) => document.pointerLockElement === document.querySelector(sel), { timeout: 10_000 }, CANVAS);
  await warteAusgabe(page, /gefangen ja/);
  // gefangen: Rohbewegung (movementX) summiert, die Lage des Zeigers spielt keine Rolle
  for (let i = 1; i <= 6; i++) { await page.mouse.move(r.x + 20 * i, r.y); await schlafe(30); }
  await schlafe(200);
  await page.keyboard.press("Shift");
  await warteAusgabe(page, /umschalt/);
  // Umschalt + w, Umschalt zuerst loslassen: weder „w“ noch „W“ bleibt gehalten
  await page.keyboard.down("w");
  await page.keyboard.down("Shift");
  await page.keyboard.up("Shift");
  await page.keyboard.up("w");
  await schlafe(150);
  await page.keyboard.press("p");
  await warteAusgabe(page, /tasten /);
  await page.keyboard.press("x");
  await warteAusgabe(page, /gefangen nein/);
  const aus = await konsolenAusgabe(page);
  const dx = Number(/dx (-?[\d.]+)/.exec(aus)[1]);
  assert.ok(dx >= 60, "Rohbewegung nach rechts summiert: dx = " + dx + "\n" + aus);
  assert.match(aus, /^klick nein\ngefangen ja$/m, "der fangende Klick kommt an, gefangen erst danach");
  assert.match(aus, /tasten nein nein nein/);
  assert.equal(await page.evaluate(() => document.pointerLockElement), null, "mausFangen(nein) löst den Pointer Lock");
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
});

// Nutzerbefund „Neon-Napoli: Umschauen per Maus wackelt“: pointermove kommt im echten Browser einmal je Bild
// (rAF-ausgerichtet) und traf im Zeichner-Worker mal vor, mal nach der Takt-Anforderung desselben Bildschirmtakts ein – die
// Takte bekamen abwechselnd 0, 2, 1 Bilder Bewegung. Die Rohbewegung kommt daher aus pointerrawupdate (sofort, je
// Mausbewegung), pointermove zählt dann nicht mehr mit. Headless richtet Chrome eingespielte Ereignisse nicht an rAF aus –
// geprüft wird die Quelle (keine Doppelzählung, pointermove-Bewegung zählt nicht, pointerrawupdate zählt) und dass eine
// gleichmäßige Folge vieler kleiner Bewegungen genau einmal und ohne Vorzeichenwechsel je Takt ankommt.
const BLICK_PROG = [
  'Herd herd = neu Herd("E2E-Blick", breite: 320, hoehe: 180);',
  'herd.hintergrund("ofen");',
  'funghi summe = 0;',
  'ganz takte = 0;',
  'ganz gegen = 0;',
  'herd.mausFangen();',
  'herd.backe(() -> {',
  '    summe = summe + herd.mausDX();',
  '    falls (herd.mausDX() != 0) { takte = takte + 1; }',
  '    falls (herd.mausDX() < 0) { gegen = gegen + 1; }',
  '    falls (herd.gedrueckt("x")) { Bote.sage(("blick " + summe + " " + takte + " " + gegen)); summe = 0; takte = 0; gegen = 0; }',
  '});',
].join("\n");

e2e("Herd: Mausblick – Rohbewegung aus pointerrawupdate, je Takt gleichmäßig und genau einmal gezählt", { timeout: 90_000 , skip: OHNE_MAUSFANG }, async ({ page, oeffne }) => {
  await oeffne();
  await setzeCode(page, BLICK_PROG);
  await strg(page, "Enter");
  await warteBereit(page);
  await page.waitForFunction((sel) => Number(document.querySelector(sel).dataset.bild || 0) > 5, { timeout: 15_000 }, CANVAS);
  const roh = await page.$eval(CANVAS, (c) => "onpointerrawupdate" in c);
  assert.ok(roh, "Chrome kennt pointerrawupdate (sicherer Kontext)");
  const r = await page.$eval(CANVAS, (c) => { const b = c.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
  await page.mouse.move(r.x, r.y);
  await page.mouse.click(r.x, r.y);
  await page.waitForFunction((sel) => document.pointerLockElement === document.querySelector(sel), { timeout: 10_000 }, CANVAS);
  await schlafe(300);
  // 300 Bewegungen zu je 1 Pixel im Abstand von 2 ms (wie eine 500-Hz-Maus), ohne auf jedes Ereignis zu warten
  const cdp = await page.createCDPSession();
  const offen = [];
  const t0 = performance.now();
  for (let k = 1; k <= 300; k++) {
    while (performance.now() < t0 + 2 * k) { /* warten */ }
    offen.push(cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: r.x + k, y: r.y }));
    if (k % 25 === 0) await new Promise((fertig) => setImmediate(fertig));
  }
  await Promise.all(offen);
  await schlafe(300);
  await page.keyboard.press("x");
  await warteAusgabe(page, /blick /);
  let [summe, takte, gegen] = /blick (-?[\d.]+) (\d+) (\d+)/.exec(await konsolenAusgabe(page)).slice(1).map(Number);
  assert.equal(summe, 300, "jede Bewegung genau einmal (nicht pointermove und pointerrawupdate zugleich)");
  assert.equal(gegen, 0, "kein Takt mit Bewegung in Gegenrichtung");
  assert.ok(takte >= 20, "die Bewegung verteilt sich über die Takte (" + takte + ")");
  // Quelle: Bewegung an pointermove zählt nicht (sie steckt schon in pointerrawupdate), an pointerrawupdate zählt sie
  await page.$eval(CANVAS, (c) => {
    c.dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", movementX: 1000, bubbles: true }));
    c.dispatchEvent(new PointerEvent("pointerrawupdate", { pointerType: "mouse", movementX: 7, bubbles: true }));
  });
  await schlafe(200);
  await page.keyboard.press("x");
  await page.waitForFunction(() => (document.getElementById("konsole-inhalt").textContent.match(/blick /g) || []).length >= 2, { timeout: 10_000, polling: 50 });
  [summe] = [...(await konsolenAusgabe(page)).matchAll(/blick (-?[\d.]+)/g)].map((m) => Number(m[1])).slice(-1);
  assert.equal(summe, 7, "nur pointerrawupdate zählt");
  await page.evaluate(() => document.exitPointerLock());   // gefangen gingen Klicks ans Canvas, nicht an „Schließen“
  await page.waitForFunction(() => document.pointerLockElement === null, { timeout: 10_000 });
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
});

e2e("Herd: App-Link füllt den Bildschirm mit dem Spielfeld, X beendet", { timeout: 90_000 }, async ({ page, basis, server }) => {
  const { id } = await server.teilen.lege({ name: "herd.pizza", code: PROG });
  await page.goto(basis + "#app=" + id, { waitUntil: "load" });
  await warteBereit(page);
  const box = await page.$eval(CANVAS, (c) => { const r = c.getBoundingClientRect(); return { w: r.width, h: r.height, vw: innerWidth, vh: innerHeight }; });
  assert.ok(Math.abs(box.w - box.vw) <= 1 && Math.abs(box.h - box.vh) <= 1, "Canvas bildschirmfüllend: " + JSON.stringify(box));
  assert.equal(await page.evaluate(() => document.title), "E2E-Herd");
  await page.waitForFunction((sel) => Number(document.querySelector(sel).dataset.bild || 0) > 5, { timeout: 15_000 }, CANVAS);
  if (process.env.HERD_BILDER) await screenshot(page, "herd-app");
  await page.click("#vorschau-schliessen");
  await page.waitForFunction(() => { const e = document.getElementById("app-ende"); return e && !e.hidden; }, { timeout: 15_000 });
  assert.match(await page.$eval("#app-ende-text", (e) => e.textContent), /Programm beendet\./);
});

e2e("Herd: Editor vervollständigt Komponenten, Felder und Farben aus schema.json – auch eine neue Komponente", { timeout: 60_000 }, async ({ page, oeffne }) => {
  // Eine Komponente „Pendel“, die es nur im (untergeschobenen) Schema gibt: sie muss ohne UI-Änderung erscheinen
  const fs = await import("node:fs");
  const schema = JSON.parse(fs.readFileSync(new URL("../../site/js/herd/schema.json", import.meta.url), "utf8"));
  schema.komponenten.push({ name: "Pendel", nummer: 99, genus: "n", raum: "beide", braucht: [], system: true,
    felder: [{ nummer: 1, name: "weite", typ: "zahl", standard: 30, min: 0, max: null }] });
  await page.setRequestInterception(true);
  page.on("request", (r) => {
    if (/\/js\/herd\/schema\.json$/.test(r.url())) r.respond({ status: 200, contentType: "application/json", body: JSON.stringify(schema) });
    else r.continue();
  });
  await oeffne();
  await page.waitForFunction(() => performance.getEntriesByType("resource").some((e) => /herd\/schema\.json/.test(e.name)));
  const vorschlaege = async (code) => {
    await setzeCode(page, code);
    await page.keyboard.down("Control"); await page.keyboard.press("End"); await page.keyboard.up("Control");
    await page.keyboard.down("Control"); await page.keyboard.press("Space"); await page.keyboard.up("Control");
    await page.waitForSelector(".cm-tooltip-autocomplete li", { timeout: 5000 });
    const l = await page.$$eval(".cm-tooltip-autocomplete li", (li) => li.map((e) => (e.querySelector(".cm-completionLabel") || e).textContent));
    await page.keyboard.press("Escape");
    return l;
  };
  assert.ok((await vorschlaege("Pen")).includes("Pendel"), "neue Komponente als Typ");
  assert.ok((await vorschlaege("Pendel p = neu Pendel();\np.setzeWe")).includes("setzeWeite"), "Setter aus dem Schema");
  assert.ok((await vorschlaege("Bewegung b = neu Bewegung();\nb.setzeTem")).includes("setzeTempoX"));
  assert.ok((await vorschlaege('Herd herd = neu Herd("x");\nherd.kreis(1, 2, 3, farbe: "tom')).includes("tomate"), "Palette");
  assert.ok((await vorschlaege("Form.ku")).includes("kugel"), "Grundformen");
  // Hervorhebung: Pendel ist ein Typ (wie Bewegung)
  await setzeCode(page, "Pendel p = neu Pendel();");
  const typ = await page.$$eval("#editor .cm-line span", (s) => s.filter((e) => e.textContent === "Pendel").map((e) => e.className));
  const bew = await (async () => { await setzeCode(page, "Bewegung b = neu Bewegung();"); return page.$$eval("#editor .cm-line span", (s) => s.filter((e) => e.textContent === "Bewegung").map((e) => e.className)); })();
  assert.ok(typ.length && typ[0] === bew[0], "Pendel wie Bewegung hervorgehoben: " + typ + " / " + bew);
});

e2e("Herd: ohne OffscreenCanvas zeichnet dieselbe Glut im Hauptthread (Rückfall)", {
  timeout: 90_000,
  vorLaden: () => { delete HTMLCanvasElement.prototype.transferControlToOffscreen; },
}, async ({ page, oeffne }) => {
  await oeffne();
  await setzeCode(page, PROG);
  await strg(page, "Enter");
  await warteBereit(page);
  assert.equal(await page.$eval(CANVAS, (c) => c.dataset.schnittstelle), "WebGL2");
  assert.equal(await page.evaluate(() => typeof window.HerdZeichner), "object", "Zeichner im Hauptthread geladen");
  await page.waitForFunction((sel) => Number(document.querySelector(sel).dataset.bild || 0) > 10, { timeout: 15_000 }, CANVAS);
  await page.focus(CANVAS);
  await page.keyboard.down("ArrowRight");
  await warteAusgabe(page, /druck/);
  await page.keyboard.up("ArrowRight");
  await warteAusgabe(page, /los x=\d+/);
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
  assert.match(await konsolenAusgabe(page), /Ende\n$/);
});

e2e("Herd: ohne WebGPU und WebGL2 – Meldung, das Programm bekommt „geschlossen“", {
  timeout: 90_000,
  vorLaden: () => {
    delete HTMLCanvasElement.prototype.transferControlToOffscreen;
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (art, ...rest) { return /webgl|webgpu/.test(art) ? null : orig.call(this, art, ...rest); };
    try { Object.defineProperty(Navigator.prototype, "gpu", { configurable: true, get: () => undefined }); } catch (e) { /* egal */ }
  },
}, async ({ page, oeffne }) => {
  await oeffne();
  await setzeCode(page, PROG);
  await strg(page, "Enter");
  await warteLaufEnde(page, 30_000);
  const hinweis = await page.evaluate(() => document.getElementById("konsole-inhalt").textContent);
  assert.match(hinweis, /Dieser Browser kann weder WebGPU noch WebGL2 – der Herd braucht eines davon\./);
  assert.match(await konsolenAusgabe(page), /Ende\n$/, "backe kehrt mit „geschlossen“ zurück, das Programm läuft zu Ende");
});

e2e("Herd: dieselbe Anbindung mit dem Interpreter (Motor „Interpreter“)", { timeout: 90_000 }, async ({ page, oeffne }) => {
  await oeffne();
  await page.select('[data-testid="motor-umschalter"], #motor-wahl', "interpreter");
  await setzeCode(page, PROG);
  await strg(page, "Enter");
  await warteBereit(page);
  await page.waitForFunction((sel) => Number(document.querySelector(sel).dataset.bild || 0) > 5, { timeout: 15_000 }, CANVAS);
  await page.focus(CANVAS);
  await page.keyboard.down("ArrowRight");
  await warteAusgabe(page, /druck/);
  await page.keyboard.up("ArrowRight");
  await warteAusgabe(page, /los x=\d+/);
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
  const motor = await page.evaluate(() => (window.__ereignisse || []).filter((e) => e.typ === "motor").map((e) => e.motor).pop());
  assert.equal(motor, "interpreter");
  assert.match(await konsolenAusgabe(page), /Ende\n$/);
});

e2e("Herd: Render-Worker scheitert beim Anlegen → Port zurück, dieselbe Glut im Hauptthread", { timeout: 90_000 }, async ({ page, oeffne }) => {
  // Stub-Worker meldet „kein-raf“ und gibt den Port zurück (wie ein Browser ohne requestAnimationFrame im Worker)
  await page.setRequestInterception(true);
  page.on("request", (r) => {
    if (/\/js\/herd\/render-worker\.js$/.test(r.url())) {
      r.respond({ status: 200, contentType: "text/javascript",
        headers: { "Cross-Origin-Embedder-Policy": "require-corp", "Cross-Origin-Resource-Policy": "same-origin" },   // Worker unter COEP
        body: 'self.onmessage=(m)=>{if(m.data.typ==="start"){self.postMessage({typ:"fehler",art:"kein-raf",text:"stub",port:m.data.port},[m.data.port]);self.close();}};' });
    } else r.continue();
  });
  await oeffne();
  await setzeCode(page, PROG);
  await strg(page, "Enter");
  await warteBereit(page);
  assert.equal(await page.$eval(CANVAS, (c) => c.dataset.schnittstelle), "WebGL2");
  assert.equal(await page.evaluate(() => typeof window.HerdZeichner), "object", "Zeichner im Hauptthread");
  await page.focus(CANVAS);
  await page.keyboard.down("ArrowRight");
  await warteAusgabe(page, /druck/);
  await page.keyboard.up("ArrowRight");
  await warteAusgabe(page, /los x=\d+/);
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
  assert.match(await konsolenAusgabe(page), /Ende\n$/);
});

// Zwei Finger ohne Mausfang: Mausrad mit dem Zeiger in der Mitte, der erste Finger lässt los (K-210)
const PAAR_PROG = [
  'Herd herd = neu Herd("Paar", breite: 640, hoehe: 360);',
  'Teil ball = herd.kreis(320, 180, 20, farbe: "tomate");',
  'funghi rad = 0;',
  'herd.backe(() -> {',
  '    falls (herd.klick()) { Bote.sage("klick " + Mathe.runden(herd.mausX())); }',
  '    falls (herd.maus() && herd.mausDX() != 0) { Bote.sage("zieht"); }',
  '    rad += herd.mausrad();',
  '    falls (herd.mausrad() != 0) { Bote.sage("rad " + Mathe.runden(rad * 10) + " maus " + Mathe.runden(herd.mausX()) + " " + herd.maus()); }',
  '});',
].join("\n");
e2e("Herd: zwei Finger sind das Mausrad", { timeout: 90_000 }, async ({ page, oeffne }) => {
  await page.setViewport({ width: 915, height: 412, isMobile: true, hasTouch: true, deviceScaleFactor: 2, isLandscape: true });
  await oeffne();
  await setzeCode(page, PAAR_PROG);
  await strg(page, "Enter");
  await page.waitForFunction((sel) => Number(document.querySelector(sel)?.dataset.bild || 0) > 5, { timeout: 20_000, polling: 100 }, CANVAS);
  const m = await page.$eval(CANVAS, (c) => { const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, s: r.width / 640 }; });
  const p = (x, y) => [m.x + x * m.s, m.y + y * m.s];
  const a = await page.touchscreen.touchStart(...p(220, 180));
  await warteAusgabe(page, /klick 220/);
  const b = await page.touchscreen.touchStart(...p(320, 180));
  await b.move(...p(441, 180));
  await a.move(...p(199, 180));
  await warteAusgabe(page, /rad -9\d maus 320 nein/);   // 100 → 242: ln 2,42 / ln 1,1 = 9,27 Rasten
  await b.end();
  await a.move(...p(100, 100));
  await a.end();
  const c = await page.touchscreen.touchStart(...p(50, 50));
  await warteAusgabe(page, /klick 50/);
  await c.end();
  const text = await konsolenAusgabe(page);
  assert.equal(text.match(/klick/g).length, 2, text);
  assert.ok(!text.includes("zieht"), "während und nach der Geste zieht kein Finger: " + text);
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
});

// fuellen: ja (K-212): das Canvas füllt die Vorschau, das Programm kennt die neue Größe, auch nach dem Drehen; Tippen trifft
const FUELL_PROG = [
  'Herd herd = neu Herd("Füllen", breite: 360, hoehe: 640, fuellen: ja);',
  'salami b = 0;',
  'herd.backe(() -> {',
  '    falls (herd.breite() + herd.hoehe() != b) { b = herd.breite() + herd.hoehe(); Bote.sage("feld " + herd.breite() + " " + herd.hoehe() + " ende"); }',
  '    falls (herd.klick()) { Bote.sage("klick " + Mathe.runden(herd.mausX() - herd.breite()) + " " + Mathe.runden(herd.mausY() - herd.hoehe()) + " ende"); }',
  '});',
].join("\n");
e2e("Herd: fuellen – Spielfeld ohne Ränder", { timeout: 90_000 }, async ({ page, oeffne }) => {
  await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await oeffne();
  await setzeCode(page, FUELL_PROG);
  await strg(page, "Enter");
  await page.waitForFunction((sel) => Number(document.querySelector(sel)?.dataset.bild || 0) > 5, { timeout: 20_000, polling: 100 }, CANVAS);
  const pruefe = async () => {
    const m = await page.$eval(CANVAS, (c) => { const r = c.getBoundingClientRect(), i = c.parentElement.getBoundingClientRect(); return { x: r.right, y: r.bottom, b: r.width, h: r.height, ib: i.width, ih: i.height }; });
    assert.ok(Math.abs(m.b - m.ib) < 1.5 && Math.abs(m.h - m.ih) < 1.5, "Canvas füllt die Vorschau: " + JSON.stringify(m));
    const s = Math.min(m.b / 360, m.h / 640);
    await warteAusgabe(page, new RegExp(`feld (${[-1, 0, 1].map((d) => Math.round(m.b / s) + d).join("|")}) (${[-1, 0, 1].map((d) => Math.round(m.h / s) + d).join("|")}) ende`));
    const f = await page.touchscreen.touchStart(m.x - 20 * s, m.y - 30 * s);
    await warteAusgabe(page, /klick -(19|20|21) -(29|30|31) ende/);
    await f.end();
  };
  await pruefe();
  await page.setViewport({ width: 915, height: 412, isMobile: true, hasTouch: true, deviceScaleFactor: 2, isLandscape: true });
  await page.waitForFunction((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return r.width > r.height; }, { timeout: 10_000 }, CANVAS);
  await pruefe();
  await page.click(VORSCHAU_ZU);
  await warteLaufEnde(page);
});

// Handy: Sparstufe, Canvas nur so groß wie das Spielfeld, Laufknüppel und Umsehen per Wischen (Programme mit Mausfang)
const TOUCH_PROG = [
  'Herd herd = neu Herd("Touch", breite: 640, hoehe: 360);',
  'Teil ball = herd.kreis(320, 180, 20, farbe: "tomate");',
  'herd.mausFangen();',
  'herd.backe(() -> {',
  '    falls (herd.gedrueckt("w")) { Bote.sage("vor"); }',
  '    falls (herd.gedrueckt("Umschalt")) { Bote.sage("sprint"); }',
  '    falls (herd.gedrueckt("Leertaste")) { Bote.sage("sprung"); }',
  '    falls (herd.mausGefangen() && herd.mausDX() != 0) { Bote.sage("blick " + herd.mausDX()); }',
  '});',
].join("\n");
for (const [name, b, h] of [["hoch", 412, 915], ["quer", 915, 412]]) {
  e2e(`Herd: Touch-Steuerung und Sparstufe auf dem Handy (${name})`, { timeout: 90_000 }, async ({ page, oeffne }) => {
    await page.setViewport({ width: b, height: h, isMobile: true, hasTouch: true, deviceScaleFactor: 3, isLandscape: b > h });
    await oeffne();
    await setzeCode(page, TOUCH_PROG);
    await strg(page, "Enter");
    await page.waitForSelector('[data-testid="herd-touch"]', { timeout: 20_000 });
    await page.waitForFunction((sel) => Number(document.querySelector(sel).dataset.bild || 0) > 5, { timeout: 20_000, polling: 100 }, CANVAS);
    const m = await page.$eval(CANVAS, (c) => {
      const r = c.getBoundingClientRect(), i = c.parentElement.getBoundingClientRect();
      return { b: r.width, h: r.height, ib: i.width, ih: i.height, vw: innerWidth, links: i.left, oben: i.top };
    });
    assert.ok(Math.abs(m.b / m.h - 640 / 360) < 0.02, "Canvas im Seitenverhältnis des Spielfelds: " + JSON.stringify(m));
    assert.ok(Math.abs(m.b - m.ib) < 1.5 || Math.abs(m.h - m.ih) < 1.5, "so groß wie möglich: " + JSON.stringify(m));
    assert.ok(Math.abs(m.ib - m.vw) < 1.5, "Fenster füllt die Breite: " + JSON.stringify(m));
    const konsole = (muster) => page.waitForFunction((q) => new RegExp(q).test(document.getElementById("konsole-inhalt").textContent), { timeout: 15_000, polling: 50 }, muster);
    const y = m.oben + m.ih * 0.7;
    const links = await page.touchscreen.touchStart(m.links + 90, y);
    await links.move(m.links + 90, y - 80);
    await konsole("vor");
    await konsole("sprint");
    // zweiter Finger: umsehen, während der erste weiterläuft
    const rechts = await page.touchscreen.touchStart(m.links + m.ib * 0.6, m.oben + 60);
    await rechts.move(m.links + m.ib * 0.6 + 20, m.oben + 60);
    await konsole("blick \\d");
    await rechts.end();
    await links.end();
    const s = await page.$eval('[data-testid="herd-sprung"]', (k) => { const r = k.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    const t = await page.touchscreen.touchStart(...s);
    await konsole("sprung");
    await t.end();
    await page.click(VORSCHAU_ZU);
    await warteLaufEnde(page);
  });
}
