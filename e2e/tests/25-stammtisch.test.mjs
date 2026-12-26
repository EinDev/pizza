// Stammtisch (SPEC §19): zwei Seiten in einem Raum über die echte Durchreiche – Playground und App-Link, Theke und Herd.
import assert from "node:assert/strict";
import { e2e, bereit, setzeCode, schlafe, zeit } from "../hilfen.mjs";

const PROGRAMM = (name, code = "E2E2") => `
Stammtisch tisch = neu Stammtisch("e2e");
Theke theke = neu Theke("${name}", breite: 420, hoehe: 400);
Schild status = neu Schild("", id: "status");
status.binde("text", () -> tisch.status() + " " + tisch.code());
Schild gaeste = neu Schild("", id: "gaeste");
gaeste.binde("text", () -> tisch.gaeste().belege(g -> g.hole("platz") + ":" + g.hole("profil") + (g.hole("zuschauen") ? "*" : "")).verbinde(" "));
Schild stand = neu Schild("", id: "stand");
stand.binde("text", () -> tisch.schlüssel().belege(k -> k + "=" + tisch.hole(k)).verbinde(" "));
Schild post = neu Schild("", id: "post");
salami n = 0;
tisch.beiNachricht((wert, von) -> { post.setzeText((wert)); });
theke.zeige(neu Stapel([status, gaeste, stand, post,
  neu Knopf("Lege", () -> { n += 1; tisch.lege("${name}", n); }, id: "lege"),
  neu Knopf("Streit", () -> { tisch.lege("streit", "${name}"); }, id: "streit"),
  neu Knopf("Sende", () -> { tisch.sende("Grüße von ${name} 🍕"); }, id: "sende"),
  neu Knopf("Gross", () -> { margherita t = "ä"; für (salami i : [1 .. 16]) { t = t + t; } tisch.lege("gross", t.länge()); tisch.lege("riese", t); tisch.entferne("riese"); tisch.sende("fertig"); }, id: "gross"),
  neu Knopf("Zu", () -> { tisch.setzeZuschauen(ja); }, id: "zuschauen"),
  neu Knopf("Fertig", () -> { theke.schliesse(); }, id: "fertig")]));
tisch.betrete("${code}", "${name}");
theke.bediene();
`;
const HERD = `
Stammtisch tisch = neu Stammtisch("e2e");
Herd herd = neu Herd("H", breite: 160, hoehe: 90);
tisch.betrete("HERD", "Herd");
tisch.beiAenderung((k, w, von) -> { falls (k == "Anna") { tisch.lege("echo", w); } falls (k == "ende") { herd.schliesse(); } });
herd.backe(() -> { falls (herd.bildnummer() % 10 == 0) { tisch.lege("bild", ja); } });
Bote.sage(("aus"));
`;

const text = (page, id) => page.evaluate((id) => { const e = document.querySelector('#vorschau [data-theke-id="' + id + '"]'); return e ? e.textContent : null; }, id);
async function warte(page, id, soll, was = id) {
  const ende = Date.now() + zeit(15_000);
  let ist;
  while (Date.now() < ende) { ist = await text(page, id); if (soll instanceof RegExp ? soll.test(ist) : ist === soll) return; await schlafe(30); }
  assert.fail(was + ": erwartet " + soll + ", zu sehen: " + ist);
}
const klick = (page, id) => page.evaluate((id) => { const e = document.querySelector('#vorschau [data-theke-id="' + id + '"]'); (e.matches("button") ? e : e.querySelector("button")).click(); }, id);
const backe = (page) => page.click("#knopf-backen");

e2e("Stammtisch: Playground und App-Link in einem Raum – Zustand, Nachricht, Gäste, Abbruch, Neustart, Zuschauen, Ende", { timeout: 90_000 }, async ({ page: anna, oeffne, neueSeite, server, basis }) => {
  await oeffne(); await bereit(anna);
  await setzeCode(anna, PROGRAMM("Anna"));
  await backe(anna);
  await warte(anna, "status", "offen E2E2");
  await warte(anna, "gaeste", "1:Anna");
  const { id } = await server.teilen.lege({ name: "Bert", code: PROGRAMM("Bert") });
  const bert = await neueSeite();
  await bert.goto(basis + "#app=" + id);
  await warte(bert, "gaeste", "1:Anna 2:Bert");
  await warte(anna, "gaeste", "1:Anna 2:Bert");
  await klick(anna, "lege");
  await warte(anna, "stand", "Anna=1"); await warte(bert, "stand", "Anna=1");
  await klick(bert, "sende");
  await warte(anna, "post", "Grüße von Bert 🍕");
  // großer Zustand geht in Stücken durch den Puffer; danach die Nachricht
  await klick(bert, "gross");
  await warte(anna, "post", "fertig"); await warte(anna, "stand", "Anna=1 gross=65536");
  // beide zugleich: überall dasselbe Ergebnis
  await Promise.all([klick(anna, "streit"), klick(bert, "streit")]);
  await warte(anna, "stand", /streit=/); await schlafe(300);
  assert.equal(await text(anna, "stand"), await text(bert, "stand"));

  // Netz weg: getrennt, weiter schreiben, Rückkehr mit demselben Platz
  server.tisch.zu = true; server.tisch.trenne();
  await warte(anna, "status", "getrennt E2E2"); await warte(bert, "status", "getrennt E2E2");
  await klick(anna, "lege");
  await warte(anna, "stand", /^Anna=2 /);
  server.tisch.zu = false;
  await warte(anna, "status", "offen E2E2"); await warte(bert, "status", "offen E2E2");
  await warte(bert, "stand", /^Anna=2 /);
  // Plätze bleiben; die Reihenfolge ist die der Rückkehr (SPEC §19.1), aber bei beiden dieselbe
  await warte(bert, "gaeste", /^(1:Anna 2:Bert|2:Bert 1:Anna)$/); await warte(anna, "gaeste", await text(bert, "gaeste"));

  // Dienst vergisst alles (Neustart): Raum entsteht aus dem Stand der Gäste neu
  server.tisch.dienst.raeume.clear();
  server.tisch.trenne();
  await warte(anna, "status", "getrennt E2E2");
  await warte(anna, "status", "offen E2E2"); await warte(bert, "status", "offen E2E2");
  await warte(anna, "gaeste", /1:Anna.*2:Bert|2:Bert.*1:Anna/); await warte(bert, "stand", /^Anna=2 gross=65536 streit=/);

  // Zuschauer schreiben nicht
  await klick(bert, "zuschauen");
  await warte(anna, "gaeste", /2:Bert\*/);
  await klick(bert, "lege"); await klick(bert, "sende");
  await warte(anna, "post", "Grüße von Bert 🍕");
  assert.doesNotMatch(await text(anna, "stand"), /Bert=/);

  // Ende des Laufs verlässt den Raum
  await klick(bert, "fertig");
  await bert.waitForSelector("#app-ende:not([hidden])");
  await warte(anna, "gaeste", "1:Anna");
  await klick(anna, "fertig");
  const bis = Date.now() + zeit(5000);
  while (server.tisch.offen && Date.now() < bis) await schlafe(30);
  assert.equal(server.tisch.offen, 0, "keine Verbindung übrig");
});

e2e("Stammtisch: ein laufender Herd holt Ereignisse je Takt ab, „Abbrechen“ verlässt den Raum", { timeout: 60_000 }, async ({ page: anna, oeffne, neueSeite, server, basis }) => {
  await oeffne(); await bereit(anna);
  await setzeCode(anna, PROGRAMM("Anna", "HERD")); await backe(anna);
  await warte(anna, "status", "offen HERD");
  const herd = await neueSeite();
  await herd.goto(basis); await bereit(herd);
  await setzeCode(herd, HERD); await backe(herd);
  await warte(anna, "gaeste", "1:Anna 2:Herd");
  await warte(anna, "stand", "bild=ja");
  await klick(anna, "lege"); await klick(anna, "lege");
  await warte(anna, "stand", "Anna=2 bild=ja echo=2");
  await herd.click("#knopf-abbrechen");
  await warte(anna, "gaeste", "1:Anna");
});

e2e("Stammtisch: Dienst nicht da – W0105, Status zu, das Programm läuft weiter", { erlaubt: [/WebSocket/], timeout: 40_000 }, async ({ page, oeffne, server }) => {
  server.tisch.zu = true;
  await oeffne(); await bereit(page);
  await setzeCode(page, PROGRAMM("Anna")); await backe(page);
  await warte(page, "status", "verbindet karton");
  await warte(page, "status", "zu karton");
  // Den Status malt die Seite sofort, die Konsole erst mit dem nächsten Bild
  await page.waitForFunction(() => /W0105: Kein Stammtisch verfügbar/.test(document.getElementById("konsole-inhalt").innerText), { timeout: zeit(5000) });
});
