// Motor-Umschalter (WASM.md §4): auto / wasm / interpreter – gleiche Ausgabe in allen Modi.
import assert from "node:assert/strict";
import {
  e2e, setzeCode, warteLaufEnde, exitBadge, konsolenAusgabe, strg, bereit, schlafe,
  ereignisseLeeren, ausgabeAusEreignissen, beispieleAusManifesten, eingabeZeilen, backenInteraktiv, hawaiiOverlayOffen, backenTheke, thekeEreignisse,
  beispielZeitlimit, sammelZeitlimit, backenHerd, herdErwartet, herdEreignisse, herdKanonisch, klangErwartet, klangEreignisse, setzeLaufUhr,
  zeigePanelTab, warteAufTabMuster, thekeUiErwartet, uiNachrichten, PJ, S,
} from "../hilfen.mjs";

const WAHL = '[data-testid="motor-umschalter"], #motor-wahl';
// Mehrdatei: mehr als eine .pizza oder weitere Projektdateien (Bilder/Daten für Bildchen.laden/Kiste) – nicht als ein Editor-Text setzbar
const istMehrdatei = (b) => {
  const d = b.dateien || [];
  return d.filter((x) => x.endsWith(".pizza")).length > 1 || d.some((x) => x !== "pizza.json" && !x.endsWith(".pizza"));
};

const SNIPPETS = [
  { name: "Ausgabe", code: 'Bote.sage(("eins"));\nBote.fehler(("zwei"));\nsalami s = 0;\nfür (salami i : [1 .. 100]) { s += i; }\nBote.sage((s));', exit: 0 },
  { name: "Syntaxfehler", code: "Bote.sage((1 +));", exit: 2 },
  { name: "Ananas", code: 'Bote.sage(("a"));\nwirf neu StreitAnanas(("weg"));', exit: 1 },
  { name: "Schrittlimit", code: "salami n = 0;\nsolange (ja) { n += 1; }", exit: 3 },
  { name: "Hawaii", code: "hawaii h = 1;", exit: 39 },
  // SPEC §14.4: Rekursion unter T = 1500 läuft auch mit dem Stack eines Browser-Workers
  { name: "Rekursion über probier/rand", exit: 0, code: 'salami f(salami n) { probier { falls (n == 0) { serviere (0); } serviere (1 + f(n - 1)); } rand { n = 0; } }\nBote.sage((f(290)));' },
  { name: "Rekursion über Felder", exit: 0, code: 'salami tiefe = 200;\nklasse K { K k = naechster(); }\nhvar naechster() { tiefe--; serviere (tiefe > 0 ? neu K() : karton); }\nneu K();\nBote.sage((tiefe));' },
  { name: "Rekursion über Felder bis T = 1500", exit: 0, code: 'klasse K { hvar k = neu K(1); K(salami a) { } }\nklasse A { hvar a = neu C(); A() { } }\nklasse B erbt A { B() { } }\nklasse C erbt B { C() { } }\nprobier { neu K(1); } verbrannt (Ananas a) { Bote.sage(a, Uhr.jetzt()); }\nprobier { neu C(); } verbrannt (Ananas a) { Bote.sage(a, Uhr.jetzt()); }' },
];

async function motorVerfuegbar(page) {
  return page.evaluate((sel) => {
    const w = document.querySelector(sel);
    if (!w) return null;
    return Object.fromEntries([...w.options].map((o) => [o.value, !o.disabled]));
  }, WAHL);
}

async function setzeMotor(page, m) {
  await page.select(WAHL, m);
  assert.equal(await page.$eval(WAHL, (w) => w.value), m);
}

/** Backt und liefert Ausgabe, Exit-Text, gemeldeten Motor. */
async function lauf(page, zeilen = [], theke = null, herd = false) {
  await ereignisseLeeren(page);
  if (herd) await backenHerd(page, theke || [], { timeout: 30_000 });
  else if (theke) await backenTheke(page, theke, { timeout: 30_000 });
  else await backenInteraktiv(page, zeilen, { timeout: 30_000 });
  const r = {
    ausgabe: await ausgabeAusEreignissen(page),
    konsole: await konsolenAusgabe(page),
    exit: (await exitBadge(page)).text,
    motor: await page.evaluate(() => {
      const ev = (window.__ereignisse || []).filter((e) => e.typ === "motor" || e.typ === "ende");
      return ev.map((e) => e.motor).filter(Boolean).pop() || null;
    }),
    // Motor-Ereignis(se) mit grund (warum ggf. auf den Interpreter zurückgefallen wurde)
    motorInfo: await page.evaluate(() => JSON.stringify((window.__ereignisse || []).filter((e) => e.typ === "motor" || e.typ === "faehigkeiten"))),
  };
  r.overlay = await hawaiiOverlayOffen(page); // soll es nicht mehr geben
  return r;
}

e2e("Motor-Umschalter vorhanden, Auswahl wird gemerkt", async ({ page, oeffne }, t) => {
  await oeffne();
  const v = await motorVerfuegbar(page);
  if (!v) return t.skip("Motor-Umschalter noch nicht in der UI");
  assert.deepEqual(Object.keys(v).sort(), ["auto", "interpreter", "wasm"]);
  await setzeMotor(page, "interpreter");
  await page.reload({ waitUntil: "load" });
  await bereit(page);
  assert.equal(await page.$eval(WAHL, (w) => w.value), "interpreter", "Motor überlebt Reload");
  const badge = await page.$('[data-testid="motor-badge"]');
  assert.ok(badge, "Motor-Badge vorhanden");
});

e2e("Gleiche Ausgabe in allen Modi (Snippets: Ausgabe, Fehler, Ananas, Limit, Hawaii)", { timeout: 90_000 }, async ({ page, oeffne }, t) => {
  await oeffne();
  const v = await motorVerfuegbar(page);
  if (!v) return t.skip("Motor-Umschalter noch nicht in der UI");
  const modi = Object.entries(v).filter(([, an]) => an).map(([m]) => m);
  if (!v.wasm) t.diagnostic("Wasm-Motor nicht verfügbar (pizzaiolo.js fehlt?) – geprüft: " + modi.join(", "));
  for (const s of SNIPPETS) {
    await setzeCode(page, s.code);
    const ergebnisse = {};
    for (const m of modi) {
      await setzeMotor(page, m);
      ergebnisse[m] = await lauf(page);
    }
    const basis = ergebnisse.interpreter;
    assert.ok(basis, "Interpreter-Modus muss immer gehen");
    for (const m of modi) {
      assert.equal(ergebnisse[m].ausgabe, basis.ausgabe, `${s.name}: Ausgabe ${m} vs. interpreter`);
      assert.equal(ergebnisse[m].exit, basis.exit, `${s.name}: Exit ${m} vs. interpreter`);
      assert.equal(ergebnisse[m].overlay, false, `${s.name}: kein Hawaii-Overlay (${m})`);
    }
    if (ergebnisse.interpreter.motor) assert.equal(ergebnisse.interpreter.motor, "interpreter", "Interpreter-Modus meldet Motor interpreter");
    if (ergebnisse.wasm && ergebnisse.wasm.motor) assert.equal(ergebnisse.wasm.motor, "wasm", "Wasm-Modus fällt nie auf den Interpreter zurück");
  }
});

// Zeitlimit je Beispiel und Modus (beispielZeitlimit); der Sammeltest bekommt die Summe für beide Nicht-Interpreter-Modi.
const ALLE_BEISPIELE = beispieleAusManifesten().liste;
e2e("Gleiche Ausgabe in allen Modi für alle Beispiele (inkl. interaktiver Spiele)", { timeout: sammelZeitlimit(ALLE_BEISPIELE, 2) }, async ({ page, oeffne }, t) => {
  await oeffne();
  const v = await motorVerfuegbar(page);
  if (!v) return t.skip("Motor-Umschalter noch nicht in der UI");
  const modi = Object.entries(v).filter(([, an]) => an).map(([m]) => m).filter((m) => m !== "interpreter");
  if (!modi.length) return t.skip("nur Interpreter verfügbar");
  for (const b of ALLE_BEISPIELE) {
    // Mehrdatei-Projekte (bestellt) lassen sich nicht als ein Editor-Text setzen – die prüft der nächste Test über die Galerie
    if (istMehrdatei(b)) {
      await t.test(`${b.ordner} (Mehrdatei)`, { skip: "Mehrdatei-Projekt: alle Modi im Test „… für Mehrdatei-Beispiele (Galerie)“" }, () => {});
      continue;
    }
    const code = await page.evaluate(async (d) => (await fetch("beispiele/" + d)).text(), b.hauptdateiUrl);
    await setzeCode(page, code.replace(/\r\n?/g, "\n"));
    for (const m of modi) {
      await t.test(`${b.ordner || b.hauptdateiUrl} (${m})`, { timeout: beispielZeitlimit(b) }, async () => {
        await setzeMotor(page, m);
        const herd = herdErwartet(b);
        await setzeLaufUhr(page, b);   // feste Wanduhr/Zeitzone wie beim Erzeugen der .erwartet (K-087/K-154)
        const r = await lauf(page, eingabeZeilen(b) || [], thekeEreignisse(b), !!herd);
        assert.equal(r.ausgabe, b.erwartetText, `${m}: Ausgabe == ${b.erwartet}`);
        if (herd) assert.deepEqual(await herdEreignisse(page), herdKanonisch(herd), `${m}: herd-Ereignisse (Hashes) == .herd-erwartet`);
        const klang = klangErwartet(b);
        if (klang) assert.deepEqual(await klangEreignisse(page), herdKanonisch(klang), `${m}: klang-Ereignisse (PCM-Hashes) == klang-erwartet`);
        if (m === "wasm") assert.equal(r.motor, "wasm");
      });
    }
  }
  await schlafe(10);
});

// Mehrdatei-Beispiele (z. B. das Pizza-Imperium, PROJEKTE PB5): über die Galerie öffnen (eigene Kopie mit allen Dateien), dann in
// jedem Modus backen – Ausgabe, ui- bzw. herd-Ereignisse wie in den Testdateien (Browser = nativ, K-082).
const MEHRDATEI = ALLE_BEISPIELE.filter(istMehrdatei);
e2e("Gleiche Ausgabe in allen Modi für Mehrdatei-Beispiele (Galerie)", { timeout: sammelZeitlimit(MEHRDATEI, 3) }, async ({ page, oeffne }, t) => {
  if (!MEHRDATEI.length) return t.skip("kein Mehrdatei-Beispiel");
  await oeffne();
  const v = await motorVerfuegbar(page);
  if (!v) return t.skip("Motor-Umschalter noch nicht in der UI");
  const modi = Object.entries(v).filter(([, an]) => an).map(([m]) => m);
  await zeigePanelTab(page, "beispiele");
  await page.waitForSelector(S.beispielKarte);
  for (const b of MEHRDATEI) {
    const ok = await page.$$eval(S.beispielKarte, (karten, id) => {
      const k = karten.find((x) => x.dataset.id === id);
      if (!k) return false;
      k.scrollIntoView({ block: "center" });
      k.click();
      return true;
    }, b.id);
    assert.ok(ok, "Karte gefunden: " + b.titel);
    await warteAufTabMuster(page, b.hauptdatei);
    await page.waitForFunction((sel, n) => { const e = document.querySelector(sel); return e && (e.textContent === n || e.textContent.startsWith(n + "-")); },
      { timeout: 10_000 }, PJ.name, b.titel);
    for (const m of modi) {
      await t.test(`${b.ordner} (${m}, ${b.dateien.filter((d) => d.endsWith(".pizza")).length} Dateien)`, { timeout: beispielZeitlimit(b) }, async () => {
        await setzeMotor(page, m);
        const herd = herdErwartet(b);
        await setzeLaufUhr(page, b);
        const r = await lauf(page, eingabeZeilen(b) || [], thekeEreignisse(b), !!herd);
        assert.equal(r.ausgabe, b.erwartetText, `${m}: Ausgabe == ${b.erwartet}`);
        const uiSoll = !herd && thekeUiErwartet(b);
        if (uiSoll) assert.deepEqual(await uiNachrichten(page), uiSoll, `${m}: ui-Nachrichten == pruefung/ui-erwartet`);
        if (herd) assert.deepEqual(await herdEreignisse(page), herdKanonisch(herd), `${m}: herd-Ereignisse (Hashes) == .herd-erwartet`);
        if (m === "wasm") assert.equal(r.motor, "wasm", "Motor-Ereignisse: " + r.motorInfo);
      });
    }
  }
});

e2e("Motor-Standard ist „Auto“ (frischer Browser, nichts gemerkt)", async ({ page, oeffne }) => {
  await oeffne();
  assert.equal(await page.$eval(WAHL, (w) => w.value), "auto");
  const v = await motorVerfuegbar(page);
  assert.equal(v.auto, true);
});

/** Wartet, bis die einmalige Fähigkeiten-Prüfung der Seite (Worker {typ:"faehigkeiten"}) angekommen ist. */
const warteFaehigkeiten = (page) => page.waitForFunction(() => (window.__ereignisse || []).some((e) => e.typ === "faehigkeiten"), { timeout: 20_000 });

e2e("Wasm-Lauf zeigt Motor-Badge „Wasm“ (Auto und explizit Wasm), Interpreter-Lauf „Interpreter“", async ({ page, oeffne }) => {
  await oeffne();
  await warteFaehigkeiten(page); // Badge-Test unabhängig vom Start-Wettlauf (eigener Test unten)
  const v = await motorVerfuegbar(page);
  assert.ok(v && v.wasm, "Wasm-Motor verfügbar (motoren.json / pizzaiolo.js)");
  const badge = () => page.$eval('[data-testid="motor-badge"]', (b) => ({ text: b.textContent, klasse: b.className, hidden: b.hidden || !b.getClientRects().length }));
  await setzeCode(page, 'Bote.sage(("ofenfrisch"));');
  for (const m of ["auto", "wasm"]) {
    await setzeMotor(page, m);
    const r = await lauf(page);
    assert.equal(r.ausgabe, "ofenfrisch\n");
    assert.equal(r.motor, "wasm", m + ": Lauf meldet Motor wasm – Motor-Ereignisse: " + r.motorInfo);
    const b = await badge();
    assert.equal(b.hidden, false, m + ": Badge sichtbar");
    assert.match(b.text, /^Wasm\b/, m + ": Badge-Text „" + b.text + "“");
  }
  await setzeMotor(page, "interpreter");
  const r = await lauf(page);
  assert.equal(r.motor, "interpreter");
  assert.match((await badge()).text, /Interpreter/i);
});

// Regression: Wird direkt nach dem Laden gebacken, bevor die Fähigkeiten-Prüfung fertig ist, fiel „Auto“
// still auf den Interpreter zurück (grund „Wasm-Compiler (pizzaiolo.js) ist noch nicht verfügbar“), obwohl Wasm geht.
// Die Prüfung wird hier künstlich verzögert, damit der Wettlauf deterministisch eintritt.
e2e("Erster Lauf direkt nach dem Laden nutzt in „Auto“ Wasm (Fähigkeiten-Prüfung noch unterwegs)", {
  vorLaden: () => {
    const W = window.Worker;
    window.Worker = class extends W {
      constructor(...a) {
        super(...a);
        // Antwort {typ:"faehigkeiten"} 1,5 s zurückhalten (vor onmessage der UI abfangen, später erneut zustellen)
        this.addEventListener("message", (m) => {
          if (m.data && m.data.typ === "faehigkeiten" && !m.verzoegert) {
            m.stopImmediatePropagation();
            const kopie = new MessageEvent("message", { data: m.data });
            kopie.verzoegert = true;
            setTimeout(() => this.dispatchEvent(kopie), 1500);
          }
        });
      }
    };
  },
}, async ({ page, oeffne }) => {
  await oeffne();
  assert.equal(await page.$eval(WAHL, (w) => w.value), "auto");
  await setzeCode(page, 'Bote.sage(("sofort gebacken"));');
  const r = await lauf(page);
  assert.equal(r.ausgabe, "sofort gebacken\n");
  assert.equal(r.motor, "wasm", "Auto nutzt Wasm auch beim ersten Lauf – Motor-Ereignisse: " + r.motorInfo);
});
