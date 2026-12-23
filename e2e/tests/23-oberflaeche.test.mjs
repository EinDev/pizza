// Oberfläche und Laufzyklus: Kopf auf allen Breiten, Schublade, Esc, Fokus hinter Sheet/Vollbildfenster, Eingabe über dem Fenster,
// Ausgabe sofort (auch vor „Abbrechen“), Konsole behält das Ende, lange Antworten ungekürzt (K-013).
import assert from "node:assert/strict";
import {
  e2e, SCHMAL, S, setzeCode, strg, backen, warteLaufEnde, exitBadge, konsolenAusgabe, konsolenMeldungen, warteEingabeOderEnde,
  sendeEingabe, ereignisseLeeren, schlafe,
} from "../hilfen.mjs";

const FELD = "#konsole-eingabe-feld";
const NAME = 'margherita n = Bestellannahme.frage("Name? ");\nBote.sage("Hallo " + n);';
const THEKE_FRAGE = [
  'Theke t = neu Theke("T", breite: 400, hoehe: 200);',
  't.zeige(neu Stapel([neu Knopf("Name", () -> { zutat n = Bestellannahme.frage("Name? "); Bote.sage("Ciao " + n); }, id: "name")]));',
  "t.bediene();",
  'Bote.sage("Ende");',
].join("\n");

/** Knöpfe, die an einer von 9 Stellen über ihre Breite nicht zu treffen sind. */
const verdeckte = (page, sel) => page.$$eval(sel, (alle) => alle.filter((e) => e.getClientRects().length).flatMap((e) => {
  const r = e.getBoundingClientRect();
  let frei = 0;
  for (let i = 0; i < 9; i++) {
    const t = document.elementFromPoint(r.left + r.width * (i + 0.5) / 9, r.top + r.height / 2);
    if (t && (e.contains(t) || t.contains(e) && t.tagName === "LABEL")) frei++;
  }
  return frei === 9 ? [] : [(e.id || e.className) + " " + frei + "/9"];
}));
const trifft = (page, sel) => page.$eval(sel, (e) => {
  const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return !!t && (e === t || e.contains(t));
});

async function starteBisEingabe(page) {
  await ereignisseLeeren(page);
  await strg(page, "Enter");
  assert.equal(await warteEingabeOderEnde(page), "eingabe");
}

e2e("Kopf: kein Knopf verdeckt einen anderen (320 … 1280 px, mit langem Projektnamen, auch im Lauf)", async ({ page, oeffne }) => {
  await oeffne();
  await page.$eval("#projekt-name", (e) => { e.textContent = "ein-projekt-mit-einem-wirklich-langen-namen"; });
  for (const schrift of ["", '"DejaVu Sans", Verdana, sans-serif']) {   // auch eine breite Systemschrift muss passen
    await page.evaluate((f) => { for (const e of document.querySelectorAll(".kopf button, .kopf select")) e.style.fontFamily = f; }, schrift);
    for (const breite of [320, 340, 341, 360, 374, 375, 390, 408, 409, 430, 480, 481, 520, 521, 560, 620, 699, 700, 899, 900, 1000, 1024, 1100, 1150, 1199, 1200, 1280]) {
      await page.setViewport({ width: breite, height: 740 });
      for (const laeuft of [false, true]) {
        await page.evaluate((an) => {
          document.body.classList.toggle("laeuft", an);
          document.getElementById("knopf-backen").hidden = an;
          document.getElementById("knopf-abbrechen").hidden = !an;
        }, laeuft);
        assert.deepEqual(await verdeckte(page, ".kopf button, .kopf a, .kopf select"), [], `${breite} px${laeuft ? ", Lauf" : ""}${schrift && ", breite Schrift"}`);
      }
    }
  }
});

e2e("Handy: Schublade des Dateibaums schließt per ×, Esc, Tippen daneben und nach „Neue Datei“", { viewport: SCHMAL }, async ({ page, oeffne }) => {
  await oeffne();
  const offen = () => page.$eval("#dateibaum", (b) => !b.hidden);
  const auf = async () => { await page.tap("#knopf-dateibaum"); assert.equal(await offen(), true, "offen"); };
  await auf();
  await page.tap('[data-testid="baum-schliessen"]');
  assert.equal(await offen(), false, "× schließt");
  await auf();
  await page.keyboard.press("Escape");
  assert.equal(await offen(), false, "Esc schließt");
  assert.equal(await page.evaluate(() => document.activeElement.id), "knopf-dateibaum", "Fokus zurück auf den Umschalter");
  await auf();
  await page.touchscreen.tap(365, 300);
  assert.equal(await offen(), false, "Tippen daneben schließt");
  // Esc im Namensfeld verwirft nur die Eingabe, Enter legt an und gibt den Editor frei
  await auf();
  await page.tap('[data-testid="baum-neue-datei"]');
  await page.waitForFunction(() => document.activeElement && document.activeElement.dataset.testid === "baum-eingabe");
  await page.keyboard.press("Escape");
  assert.equal(await offen(), true, "Esc im Namensfeld lässt die Schublade offen");
  await page.tap('[data-testid="baum-neue-datei"]');
  await page.waitForFunction(() => document.activeElement && document.activeElement.dataset.testid === "baum-eingabe");
  await page.keyboard.type("a.pizza");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.getElementById("dateibaum").hidden, { timeout: 3000 });
  assert.equal(await trifft(page, "#editor .cm-content"), true, "Editor frei");
});

e2e("Esc schließt erst Menü, Lauf-Einstellungen und Suche, bricht dann den Lauf ab", async ({ page, oeffne }) => {
  await oeffne();
  await setzeCode(page, NAME);
  await starteBisEingabe(page);
  const wartet = async (was) => assert.equal((await exitBadge(page)).text, "wartet auf Eingabe", was);
  await page.click("#knopf-projekt");
  await page.waitForSelector(".menue");
  await page.keyboard.press("Escape");
  assert.equal(await page.$(".menue"), null, "Menü zu");
  await wartet("Menü");
  await page.click("#knopf-lauf-optionen");
  await page.keyboard.press("Escape");
  assert.equal(await page.$eval("#lauf-popover", (p) => p.hidden), true, "Lauf-Einstellungen zu");
  await wartet("Lauf-Einstellungen");
  await page.type("#doku-panel input", "ofen");
  await page.keyboard.press("Escape");
  assert.equal(await page.$eval("#doku-panel input", (i) => i.value), "", "Suche geleert");
  await wartet("Suche");
  await page.focus("#editor .cm-content");
  await strg(page, "f");
  await page.waitForSelector("#editor .cm-search");
  await page.focus("#editor .cm-content");
  await page.keyboard.press("Escape");
  assert.equal(await page.$("#editor .cm-search"), null, "Suchleiste des Editors zu");
  await wartet("Suchleiste");
  await page.keyboard.press("Escape");
  await warteLaufEnde(page);
  assert.equal((await exitBadge(page)).text, "abgebrochen");
});

e2e("Handy 320 … 390: Konsolenleiste und Eingabezeile passen ins Bild, Umschalter hat einen Namen", { viewport: SCHMAL }, async ({ page, oeffne }) => {
  await oeffne();
  await setzeCode(page, NAME);
  await starteBisEingabe(page);
  for (const breite of [320, 360, 375, 390]) {
    await page.setViewport({ ...SCHMAL, width: breite });
    const raus = await page.$$eval("#konsole button, #konsole input", (k, b) => k.filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > b).map((e) => e.id || e.textContent), breite);
    assert.deepEqual(raus, [], breite + " px");
    assert.deepEqual(await verdeckte(page, "#konsole button"), [], breite + " px");
  }
  const baum = await page.accessibility.snapshot({ interestingOnly: false });
  const ohne = [];
  (function lauf(k) { if (k.role === "button" && !k.name) ohne.push(k); (k.children || []).forEach(lauf); })(baum);
  assert.deepEqual(ohne, [], "kein Knopf ohne Namen");
  await sendeEingabe(page, "Bo");
  await warteLaufEnde(page);
});

e2e("Handy quer mit Kerbe: Bedienelemente liegen innerhalb der sicheren Fläche", { viewport: { ...SCHMAL, width: 844, height: 390, isLandscape: true } }, async ({ page, oeffne }) => {
  await oeffne();
  const cdp = await page.createCDPSession();
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { left: 59, right: 59, top: 0, bottom: 21 } });
  await schlafe(100);
  const raus = () => page.$$eval("button, select, a.knopf", (k) => k.filter((e) => e.getClientRects().length && getComputedStyle(e).visibility === "visible" && !e.closest("[inert]"))
    .map((e) => [e.id || e.className, e.getBoundingClientRect()]).filter(([, r]) => r.left < 59 || r.right > 785).map(([n]) => n));
  assert.deepEqual(await raus(), [], "Playground");
  await page.tap("#knopf-dateibaum");
  assert.deepEqual(await raus(), [], "Schublade");
  await page.keyboard.press("Escape");
  await setzeCode(page, THEKE_FRAGE);
  await strg(page, "Enter");
  await page.waitForSelector('#vorschau [data-theke-id="name"]');
  assert.deepEqual(await raus(), [], "Vollbildfenster");
  await page.tap("#vorschau-schliessen");
  await warteLaufEnde(page);
});

e2e("Handy: Fokus bleibt im Doku-Sheet und im Vollbildfenster", { viewport: SCHMAL }, async ({ page, oeffne }) => {
  await oeffne();
  const drin = (sel) => page.evaluate((s) => document.activeElement === document.body || !!document.activeElement.closest(s), sel);
  await page.tap("#knopf-panel");
  await page.waitForFunction(() => document.activeElement.id === "tab-doku");
  await page.keyboard.down("Shift");
  for (let i = 0; i < 4; i++) { await page.keyboard.press("Tab"); assert.equal(await drin("#panel"), true, "Sheet, Schritt " + i); }
  await page.keyboard.up("Shift");
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.querySelectorAll(".kopf[inert], .werkbank[inert]").length), 0, "danach wieder bedienbar");
  await setzeCode(page, THEKE_FRAGE);
  await strg(page, "Enter");
  await page.waitForSelector('#vorschau [data-theke-id="name"]');
  assert.equal(await page.$eval("#vorschau", (v) => v.getAttribute("aria-modal")), "true");
  for (let i = 0; i < 6; i++) { await page.keyboard.press("Tab"); assert.equal(await drin("#vorschau"), true, "Fenster, Schritt " + i); }
  await page.tap("#vorschau-schliessen");
  await warteLaufEnde(page);
  assert.equal(await page.evaluate(() => document.querySelectorAll("[inert]:not(#panel)").length), 0, "danach wieder bedienbar");
  // auf dem Desktop schwebt das Fenster nur: nichts ist gesperrt
  await page.setViewport({ ...SCHMAL, width: 1280, height: 800 });
  await strg(page, "Enter");
  await page.waitForSelector('#vorschau [data-theke-id="name"]');
  assert.deepEqual(await page.evaluate(() => [document.getElementById("vorschau").getAttribute("aria-modal"), document.querySelectorAll("[inert]").length]), ["false", 0]);
  await page.click("#vorschau-schliessen");
  await warteLaufEnde(page);
});

async function frageUeberFenster(page) {
  await page.waitForSelector('#vorschau [data-theke-id="name"]');
  await schlafe(100);
  await ereignisseLeeren(page);
  await page.click('#vorschau [data-theke-id="name"]');
  assert.equal(await warteEingabeOderEnde(page), "eingabe");
  await page.waitForFunction((f) => document.activeElement === document.querySelector(f), {}, FELD);
  assert.equal(await trifft(page, FELD), true, "Eingabezeile liegt über dem Fenster");
  assert.match(await page.$eval("#konsole-inhalt", (e) => e.innerText), /Name\?/);
  await page.keyboard.type("Bo");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => /Ciao Bo/.test(document.getElementById("konsole-inhalt").textContent));
  assert.equal(await trifft(page, '#vorschau [data-theke-id="name"]'), true, "danach wieder das Fenster");
  assert.equal(await page.evaluate(() => document.body.classList.contains("eingabe-ueber-fenster")), false);
  await page.click("#vorschau-schliessen");
}
e2e("Handy: Konsolenfrage bei offenem Theke-Fenster ist zu sehen", { viewport: SCHMAL }, async ({ page, oeffne }) => {
  await oeffne();
  await setzeCode(page, THEKE_FRAGE);
  await strg(page, "Enter");
  await frageUeberFenster(page);
  await warteLaufEnde(page);
});
e2e("Handy: Konsolenfrage über dem Theke-Fenster ist auch bei offenem Doku-Sheet bedienbar", { viewport: SCHMAL }, async ({ page, oeffne }) => {
  await oeffne();
  await setzeCode(page, THEKE_FRAGE);
  await page.tap("#knopf-panel");
  await page.waitForFunction(() => document.activeElement.id === "tab-doku");
  await strg(page, "Enter");
  await frageUeberFenster(page);
  await page.waitForFunction(() => !document.body.classList.contains("laeuft"));
  assert.equal(await page.$eval(".werkbank", (w) => w.inert), true, "danach verdeckt das Sheet wieder die Werkbank");
});
e2e("App-Link: Konsolenfrage bei offenem Theke-Fenster ist zu sehen", async ({ page, server, basis }) => {
  const { id } = await server.teilen.lege({ name: "frage", code: THEKE_FRAGE });
  await page.goto(basis + "#app=" + id, { waitUntil: "load" });
  await frageUeberFenster(page);
  await page.waitForSelector("#app-ende:not([hidden])");
  assert.equal(await page.$eval("#konsole", (k) => k.inert), false);
});

for (const motor of ["auto", "interpreter"]) {
  e2e(`Lange Antworten kommen ungekürzt an (Motor ${motor}, K-013)`, async ({ page, oeffne }) => {
    await oeffne();
    await page.select("#motor-wahl", motor);
    await setzeCode(page, 'margherita t = Bestellannahme.lies();\nBote.sage(t.länge());\nBote.sage(t.endetMit("ENDE"));\nBote.sage(t.zeichen(t.länge()));\nBote.sage(Bestellannahme.lies());');
    await starteBisEingabe(page);
    await ereignisseLeeren(page);
    await sendeEingabe(page, "x" + "ä".repeat(50_000) + "ENDE");
    assert.equal(await warteEingabeOderEnde(page), "eingabe");
    await sendeEingabe(page, "kurz");
    await warteLaufEnde(page);
    assert.equal(await konsolenAusgabe(page), "50005\nja\nE\nkurz\n");
    // Theke: ein langes Feld ist kein „geschlossen“
    await setzeCode(page, 'Theke t = neu Theke("Notiz", breite: 400, hoehe: 200);\nEingabe e = neu Eingabe("", id: "feld");\nt.zeige(e);\nt.bediene();\nBote.sage("Länge " + e.wert().länge());');
    await strg(page, "Enter");
    await page.waitForSelector("#vorschau input");
    await page.$eval("#vorschau input", (i) => { i.focus(); i.value = "ä".repeat(40_000); i.dispatchEvent(new InputEvent("input", { bubbles: true })); });
    await schlafe(500);
    assert.equal(await page.$eval("#vorschau", (v) => v.hidden), false, "Fenster bleibt offen");
    await page.click("#vorschau-schliessen");
    await warteLaufEnde(page);
    assert.equal(await konsolenAusgabe(page), "Länge 40000\n");
  });

  e2e(`Ausgabe und Vorrat sind sofort da und überleben „Abbrechen“ (Motor ${motor})`, async ({ page, oeffne }) => {
    await oeffne();
    await page.select("#motor-wahl", motor);
    await setzeCode(page, [
      'Vorratskammer v = neu Vorratskammer("test");', 'v.lege("stand", 42);', 'Bote.sage("gespeichert: " + v.hole("stand"));',
      'margherita t = "abc".wiederhole(300000);', "salami n = 0;", 'für (salami i = 0; i < 100000; i++) { falls (t.enthält("bb")) { n++; } }',
    ].join("\n"));
    await strg(page, "Enter");
    await page.waitForFunction(() => /gespeichert: 42/.test(document.getElementById("konsole-inhalt").textContent), { timeout: 10_000 });
    assert.equal(await page.evaluate(() => document.body.classList.contains("laeuft")), true, "das Programm rechnet noch");
    await page.click("#knopf-abbrechen");
    await warteLaufEnde(page);
    assert.match(await konsolenAusgabe(page), /gespeichert: 42/);
    assert.match(await page.evaluate(() => localStorage.getItem("pizza.vorrat.test")), /42/);
  });
}

e2e("Konsole behält nach 5000 Zeilen das Ende: letzte Ausgabe, Fehler mit Sprung, Eingabefrage", async ({ page, oeffne }) => {
  await oeffne();
  await setzeCode(page, 'für (salami i = 1; i <= 6000; i++) { Bote.sage("Zeile " + i); }\nBote.sage("Ergebnis: 42");\nwirf neu Ananas("Wichtiger Grund");');
  await backen(page);
  const zeilen = (await konsolenAusgabe(page)).trimEnd().split("\n");
  assert.equal(zeilen.length, 5000);
  assert.equal(zeilen[0], "Zeile 1002");
  assert.equal(zeilen.at(-1), "Ergebnis: 42");
  const m = await konsolenMeldungen(page);
  assert.match(m.at(-1).text, /Wichtiger Grund/);
  assert.equal(m.at(-1).knopf, true, "mit Sprung zur Zeile");
  assert.match(await page.$eval("#konsole-inhalt .k-system", (e) => e.textContent), /ältere Ausgaben/);
  // ein einziger Text mit vielen Zeilen: nur sein Anfang fällt weg
  await setzeCode(page, 'Bote.schreibe("x\\n".wiederhole(7000) + "Schluss");');
  await backen(page);
  assert.equal(await konsolenAusgabe(page), "x\n".repeat(5000) + "Schluss");
  // gezählt werden Zeilen, nicht Ereignisse
  await setzeCode(page, 'für (salami i = 1; i <= 5500; i++) { Bote.schreibe("."); }\nBote.sage("");\n' + NAME);
  await starteBisEingabe(page);
  await sendeEingabe(page, "Bo");
  await warteLaufEnde(page);
  assert.equal(await konsolenAusgabe(page), ".".repeat(5500) + "\nName? Hallo Bo\n");
  assert.equal(await page.$(S.echo) !== null, true, "Echo zu sehen");
});

e2e("Endlosschleife mit Ausgabe: Schrittlimit-Meldung und letzte Zeilen sind zu sehen", async ({ page, oeffne }) => {
  await oeffne();
  await setzeCode(page, 'solange (ja) { Bote.sage("noch eine"); }');
  await backen(page);
  assert.equal((await exitBadge(page)).text, "noch im Ofen · 3");
  assert.match((await konsolenMeldungen(page)).at(-1).text, /P0002/);
  assert.equal(await konsolenAusgabe(page), "noch eine\n".repeat(5000));
});

for (const farbschema of ["light", "dark"]) {
  e2e(`Kontrast ≥ 4,5 für Nebentexte, Kommentare und aktive Einträge (${farbschema})`, { farbschema }, async ({ page, oeffne }) => {
    await oeffne();
    const schlecht = await page.evaluate(() => {
      const css = getComputedStyle(document.documentElement);
      const farbe = (n) => css.getPropertyValue(n).trim().replace(/^var\((.*)\)$/, (_, v) => css.getPropertyValue(v).trim());
      const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      const leucht = (...schichten) => {
        for (const f of schichten) { cv.fillStyle = f; cv.fillRect(0, 0, 1, 1); }
        const [r, g, b] = [...cv.getImageData(0, 0, 1, 1).data].map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const paare = [];
      for (const t of ["--text-3", "--tk-kommentar"]) for (const g of [["--flaeche"], ["--flaeche-2"], ["--flaeche", "--editor-zeile"]]) paare.push([t, g]);
      paare.push(["--akzent", ["--akzent-weich"]]);
      return paare.map(([t, g]) => {
        const [a, b] = [leucht(farbe(t)), leucht(...g.map(farbe))].sort((x, y) => y - x);
        return [t + " auf " + g.join("+"), (a + 0.05) / (b + 0.05)];
      }).filter(([, k]) => !(k >= 4.5));
    });
    assert.deepEqual(schlecht, []);
  });
}
