// MeowQueens (Beispiel theke/meowqueens): allein, zu zweit im Raum und am Telefon – durchgespielt über Raster, Dialog, Link und
// Stammtisch. Jeder Gast hat ein eigenes Profil; die Theke-Uhr läuft hier weiter, damit gebacken und gegrübelt wird.
import assert from "node:assert/strict";
import { e2e, seite, schlafe, zeit, SCHMAL } from "../hilfen.mjs";

const APP = "#app=beispiel/meowqueens";
const Z = (id) => '[data-theke-id="' + id + '"]';

async function bis(was, fn, ms = 15_000) {
  const ende = Date.now() + zeit(ms);
  for (;;) {
    const r = await fn();
    if (r) return r;
    if (Date.now() > ende) assert.fail("Zeit abgelaufen: " + was);
    await schlafe(40);
  }
}
const text = (page, id) => page.evaluate((q) => {
  const e = document.querySelector(q);
  return e && e.getClientRects().length ? (e.matches("input") ? e.value : e.innerText) : null;
}, Z(id));
const zellen = (page) => page.$$eval(Z("brett") + " .theke-zelle", (l) => l.map((e) => ({
  zeichen: e.querySelector(".theke-zelle-inhalt")?.textContent || "",
  ecke: e.querySelector(".theke-zelle-ecke")?.textContent || "",
  farbe: getComputedStyle(e).backgroundColor,
})));
const zeichen = async (page) => (await zellen(page)).map((x) => x.zeichen || ".").join("");
const ort = (page, i) => page.$$eval(Z("brett") + " .theke-zelle", (l, i) => {
  const r = l[i].getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}, i);
const feld = async (page, i) => { const o = await ort(page, i); await page.mouse.click(o.x, o.y); };
const klick = async (page, id) => (await page.waitForSelector(Z(id), { visible: true, timeout: zeit(8000) })).click();
const strg = async (page, taste) => { await page.keyboard.down("Control"); await page.keyboard.press(taste); await page.keyboard.up("Control"); };

async function starte(page, adresse) {
  await page.goto(adresse, { waitUntil: "load" });
  await page.waitForSelector(Z("brett") + " .theke-zelle", { timeout: zeit(20_000) });
  await page.evaluate(() => { setInterval(() => window.__thekeUhr.vorspulen(100), 100); });
}

/** Löst das Brett allein aus seinen Farben – unabhängig vom Spiel; zählt dabei die Lösungen. */
async function loese(page) {
  const f = (await zellen(page)).map((x) => x.farbe), n = Math.sqrt(f.length), alle = [];
  const geh = (z, spalten, farben) => {
    if (z === n) { alle.push(spalten.map((s, i) => i * n + s)); return; }
    for (let s = 0; s < n; s++) {
      const farbe = f[z * n + s];
      if (spalten.includes(s) || farben.includes(farbe) || (z && Math.abs(spalten[z - 1] - s) < 2)) continue;
      geh(z + 1, [...spalten, s], [...farben, farbe]);
    }
  };
  geh(0, [], []);
  assert.equal(alle.length, 1, "genau eine Lösung");
  return alle[0];
}
async function setzeKatzen(page, felder) {
  for (const i of felder) {
    for (let k = 0; k < 2 && (await zellen(page))[i].zeichen !== "🐈"; k++) { await feld(page, i); await schlafe(60); }
    await bis("Katze auf Feld " + i, async () => (await zellen(page))[i].zeichen === "🐈");
  }
}

e2e("MeowQueens allein: Klick, Ziehen, Zurück, Hinweis, Lösen, Noch eins, Einstellungen bleiben", { timeout: 90_000 }, async ({ page, basis }) => {
  await starte(page, basis + APP);
  await feld(page, 0);
  await bis("Pfote", async () => (await zeichen(page)).startsWith("🐾."));
  await feld(page, 0);
  await bis("Katze", async () => (await zeichen(page)).startsWith("🐈."));
  const [a, b] = [await ort(page, 8), await ort(page, 15)];
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 16 }); await page.mouse.up();
  await bis("acht Pfoten", async () => (await zeichen(page)).startsWith("🐈.......🐾🐾🐾🐾🐾🐾🐾🐾."));
  await strg(page, "z");
  await bis("ein Zug zurück", async () => (await zeichen(page)).startsWith("🐈.......🐾🐾🐾🐾🐾🐾🐾.."));
  await klick(page, "leeren");
  await bis("leer", async () => /^\.+$/.test(await zeichen(page)));

  await klick(page, "hinweis");
  await bis("Hinweis", () => text(page, "hinweis-grund"));
  await klick(page, "hinweis-uebernehmen");
  await bis("Hinweis übernommen", async () => (await zeichen(page)).includes("🐈"));

  await klick(page, "einstellungen-auf");
  await klick(page, "auto-block");
  await klick(page, "einstellungen-auf");
  await setzeKatzen(page, await loese(page));
  await bis("gewonnen", () => text(page, "gewonnen"));
  const vorher = (await zellen(page)).map((x) => x.farbe).join();
  await klick(page, "noch-eins");
  await bis("neues Brett", async () => (await zellen(page)).map((x) => x.farbe).join() !== vorher);
  await loese(page);

  await starte(page, basis + "?neu=1" + APP);      // neu geladen: der Auto-Block ist noch an
  await feld(page, 0); await feld(page, 0);
  await bis("Auto-Block", async () => (await zeichen(page)).split("🐾").length > 8);
});

e2e("MeowQueens im Raum: Einladung, Koop, Zeiger, Chat, Zuschauen, neues Brett, gemeinsam gelöst", { timeout: 120_000 }, async ({ page: mia, basis }) => {
  await starte(mia, basis + APP);
  await klick(mia, "freunde");
  await mia.type(Z("name"), "Mia");
  await klick(mia, "eroeffnen");
  const link = await bis("Einladung", async () => (/#app=beispiel\/meowqueens&raum=[A-Z2-9]{4}$/.test(await text(mia, "einladung") || "") ? text(mia, "einladung") : null));
  await bis("Adresse folgt dem Raum", async () => (await mia.evaluate(() => location.href)) === link);

  const gast = await seite(), tom = gast.page;       // eigenes Profil, eigener Name
  try {
    await starte(tom, link);
    assert.equal(await bis("Beitrittsmenü", () => text(tom, "code")), link.slice(-4));
    await tom.type(Z("name"), "Tom");
    await klick(tom, "beitreten");
    await bis("Mia sieht Tom", async () => /Tom/.test(await text(mia, "mitglieder")));
    await bis("dasselbe Brett", async () => (await zellen(mia)).map((x) => x.farbe).join() === (await zellen(tom)).map((x) => x.farbe).join());

    await feld(mia, 0);
    await bis("Mias Pfote bei Tom", async () => (await zeichen(tom)).startsWith("🐾"));
    const o = await ort(tom, 20);
    await tom.mouse.move(o.x, o.y);
    await bis("Toms Zeiger bei Mia", async () => (await zellen(mia))[20].ecke !== "");
    await bis("Zeiger verblasst", async () => (await zellen(mia)).every((x) => x.ecke === ""));
    await tom.type(Z("chat-text"), "Miau <b>Mia</b>");
    await klick(tom, "chat-senden");
    await bis("Chat", async () => /Miau <b>Mia<\/b>/.test(await text(mia, "chat")));

    await klick(tom, "rolle");
    await bis("Tom schaut zu", async () => /Tom[^]*schaut zu/.test(await text(mia, "mitglieder")));
    const stand = await zeichen(tom);
    await feld(tom, 30); await schlafe(400);
    assert.equal(await zeichen(tom), stand, "Zuschauer ändern nichts");
    await klick(tom, "rolle");
    await bis("Tom spielt mit", async () => !/schaut zu/.test(await text(mia, "mitglieder")));

    const alt = (await zellen(tom)).map((x) => x.farbe).join();
    await klick(tom, "neu");
    await bis("neues Brett bei beiden", async () => {
      const [a, b] = [await zellen(mia), await zellen(tom)].map((l) => l.map((x) => x.farbe).join());
      return a === b && a !== alt && /^\.+$/.test(await zeichen(mia));
    });
    const loesung = await loese(mia);
    await setzeKatzen(mia, loesung.slice(0, 4));
    await bis("Mias Katzen bei Tom", async () => (await zeichen(tom)).split("🐈").length === 5);
    await setzeKatzen(tom, loesung.slice(4));
    await bis("Mia gewinnt mit", () => text(mia, "gewonnen"));
    await bis("Tom gewinnt mit", () => text(tom, "gewonnen"));

    await klick(tom, "verlassen");
    await bis("Mia ist allein", async () => !/Tom/.test(await text(mia, "mitglieder")));
    await bis("Adresse ohne Raum", async () => !(await tom.evaluate(() => location.hash)).includes("raum="));
    assert.deepEqual(gast.probleme, []);
  } finally { await gast.kontext.close(); }
});

e2e("MeowQueens am Telefon: Brett füllt die Breite, Tippen, Hinweis, Blatt von unten", { viewport: SCHMAL, timeout: 60_000 }, async ({ page, basis }) => {
  await starte(page, basis + APP);
  // Die Fenstergröße kennt das Programm erst nach dem ersten Bild, dann stellt es auf die Telefon-Ansicht um
  await bis("Brett füllt die Breite", async () => {
    const breite = await page.$eval(Z("brett") + " .theke-raster-brett", (e) => e.getBoundingClientRect().width);
    return breite > 330 && breite <= 390;
  });
  await page.tap(Z("leiste-hinweis"));
  await bis("Hinweis unter dem Brett", () => text(page, "hinweis-grund"));
  await page.tap(Z("hinweis-uebernehmen"));
  await bis("übernommen", async () => (await zeichen(page)).includes("🐈"));
  await page.tap(Z("blatt-auf"));
  await bis("Blatt offen", () => text(page, "blatt-leeren"));
  await schlafe(300);
  await page.tap(Z("blatt-leeren"));
  await bis("Blatt zu, Brett leer", async () => (await text(page, "blatt-leeren")) === null && /^\.+$/.test(await zeichen(page)));
});
