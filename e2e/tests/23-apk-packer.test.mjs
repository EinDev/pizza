// Android-Packer im echten Browser (site/js/exe.js → js/apk.js, ohne Dialog): unter der CSP nachladen, mit WebCrypto signieren,
// Schlüssel in IndexedDB behalten (Neuladen, zwei Tabs zugleich), sichern und in einem fremden Browser wieder laden.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { e2e, seite } from "../hilfen.mjs";
import { liesZip, pruefeSignatur, vorlage } from "../../ui/test/apk-vorlage.mjs";

const V = vorlage();
const ZIEL = { id: "android", name: "Android (APK)", art: "apk", datei: "pizza-host-android-e2e.apk", endung: ".apk", groesse: V.length, sha256: crypto.createHash("sha256").update(V).digest("hex"), gruppen: [] };

async function bereite(page) {
  await page.setRequestInterception(true);
  page.on("request", (req) => (new URL(req.url()).pathname === "/bin/" + ZIEL.datei
    ? req.respond({ status: 200, contentType: "application/octet-stream", body: V }) : req.continue()));
}
const lade = (page) => page.evaluate(() => new Promise((ok, nein) => { const s = document.createElement("script"); s.src = "js/exe.js"; s.onload = () => ok(); s.onerror = nein; document.head.append(s); }));
async function baue(page) {
  const b64 = await page.evaluate(async (ziel) => {
    const blob = await window.PizzaExe.baue(new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]), ziel, { name: "Süße 🍕", projektId: "e2e" });
    let s = "";
    for (const x of new Uint8Array(await blob.arrayBuffer())) s += String.fromCharCode(x);
    return btoa(s);
  }, ZIEL);
  const apk = Buffer.from(b64, "base64"), sig = pruefeSignatur(apk);
  assert.equal(sig.v2.fingerprint256, sig.v3.fingerprint256);
  assert.ok(liesZip(apk)["assets/programm.pkarton"]);
  return sig.v2.fingerprint256.replaceAll(":", "").toLowerCase();
}

e2e("APK im Browser: signiert, gleicher Schlüssel nach Neuladen, Sicherung in fremdem Browser", { timeout: 60_000 }, async ({ page, oeffne }) => {
  await bereite(page);
  await oeffne();
  await lade(page);
  assert.equal(await page.evaluate(() => typeof window.PizzaApk), "undefined", "Packer wird erst bei Bedarf geladen");
  const erster = await baue(page);
  await page.reload();
  await lade(page);
  assert.equal(await baue(page), erster, "Schlüssel überlebt das Neuladen");
  const sicherung = await page.evaluate(async () => (await window.PizzaApk.schluessel.sichern()).text());

  const fremd = await seite();
  try {
    await bereite(fremd.page);
    await fremd.oeffne();
    await lade(fremd.page);
    // Viele gleichzeitige erste Aufrufe legen genau EINEN Schlüssel an (gleiche Transaktion wie bei zwei Tabs).
    const alle = await fremd.page.evaluate(async () => {
      const apk = await window.PizzaExe.ladeApk();
      return (await Promise.all(Array.from({ length: 8 }, () => apk.schluessel.holeOderErzeuge()))).map((s) => [s.fingerabdruck, s.dauerhaft, s.neu]);
    });
    assert.equal(new Set(alle.map((a) => a[0])).size, 1);
    assert.ok(alle.every((a) => a[1]), "dauerhaft gemerkt");
    assert.equal(alle.filter((a) => a[2]).length, 1, "nur einer ist neu");
    const r = await fremd.page.evaluate(async (text) => {
      const k = window.PizzaApk.schluessel;
      const ohne = await k.laden(text).then(() => "angenommen", (e) => e.code);
      const bleibt = (await k.holeOderErzeuge()).fingerabdruck;
      await k.laden(new Blob([text]), { ersetzen: true });
      return { ohne, bleibt, dann: (await k.holeOderErzeuge()).fingerabdruck };
    }, sicherung);
    assert.deepEqual(r, { ohne: "SCHLUESSEL_VORHANDEN", bleibt: alle[0][0], dann: erster });
    assert.equal(await baue(fremd.page), erster, "fremder Browser baut jetzt Updates derselben App");
    // IndexedDB fällt erst aus und geht dann wieder: ein nur für die Sitzung gemerkter Schlüssel wird nie stillschweigend ersetzt.
    const wackel = await fremd.page.evaluate(async (text) => {
      await new Promise((ok, nein) => { const r = indexedDB.deleteDatabase("pizza-android"); r.onsuccess = ok; r.onerror = r.onblocked = nein; });
      const k = window.PizzaApk.schluessel, echt = IDBFactory.prototype.open;
      IDBFactory.prototype.open = () => { throw new DOMException("gesperrt", "SecurityError"); };
      const a = await k.holeOderErzeuge();
      IDBFactory.prototype.open = echt;
      const laden = await k.laden(text).then(() => "angenommen", (e) => e.code);
      const b = await k.holeOderErzeuge();
      return { a: [a.dauerhaft, a.neu], laden, gleich: a.fingerabdruck === b.fingerabdruck, b: b.dauerhaft };
    }, sicherung);
    assert.deepEqual(wackel, { a: [false, true], laden: "SCHLUESSEL_VORHANDEN", gleich: true, b: true });
  } finally { await fremd.kontext.close(); }
});
