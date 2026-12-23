// Android-Packer (site/js/apk.js) und seine Weiche in site/js/exe.js ohne Android-SDK: Manifest, ZIP-Aufbau und Ausrichtung,
// Signatur v2/v3 (unabhängig mit node:crypto nachgerechnet), Schlüssel erzeugen/sichern/laden, kaputte Eingaben.
// Mit den echten Werkzeugen (aapt2, apksigner, zipalign): host/test-apk-js.js.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import * as P12 from "./p12-daten.mjs";
import { SYMBOLE, liesZip, manifest, png, pruefeSignatur, vorlage, zip } from "./apk-vorlage.mjs";

const require = createRequire(import.meta.url);
const APK = "../../site/js/apk.js";
const PizzaExe = require("../../site/js/exe.js");
const PizzaApk = require(APK);
const { schluessel } = PizzaApk;

const pkarton = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
const V = vorlage();
const s = await schluessel.holeOderErzeuge();
const baue = async (o = {}, v = V, p = pkarton) => Buffer.from(await PizzaApk.baue(v, p, { name: "Test", projektId: "p1", schluessel: s, versionCode: 7, versionName: "1.0", ...o }));
const code = (c, m) => (e) => e.code === c && (!m || m.test(e.message));

// ---------- Fertige APK ----------
for (const utf8 of [false, true]) {
  const name = "Süße 🍕 „Käse“";
  const apk = await baue({ name }, vorlage({ utf8 }));
  const z = liesZip(apk), sig = pruefeSignatur(apk);
  assert.equal(sig.v2.fingerprint256, sig.v3.fingerprint256);
  assert.equal(sig.v2.fingerprint256.replaceAll(":", "").toLowerCase(), s.fingerabdruck);
  assert.ok(sig.v2.verify(sig.v2.publicKey), "selbst signiert");
  assert.equal(sig.v2.subject, "CN=pizza-Programm");
  assert.match(sig.v2.validTo, /9999/);
  assert.deepEqual([...z["assets/programm.pkarton"].daten], [...pkarton]);
  assert.deepEqual(Object.keys(z).filter((n) => /META-INF/.test(n)), ["META-INF/services/x"], "alte Signatur weg, anderes bleibt");
  for (const [n, e] of Object.entries(z)) if (!e.methode) assert.equal(e.ort % (n.endsWith(".so") ? 16384 : 4), 0, n + " ausgerichtet");
  assert.equal(z["classes.dex"].methode, 8, "Gepacktes bleibt gepackt");
  // Erwartetes Manifest = dasselbe Manifest mit eingesetzten Werten
  const m = z["AndroidManifest.xml"].daten, kode = utf8 ? "utf8" : "utf16le";
  for (const t of [name, await PizzaApk.anwendungsId("p1"), "1.0", "pizza.huelle.Huelle"]) assert.ok(m.includes(Buffer.from(t, kode)), "Manifest enthält " + t);
  for (const t of ["PIZZA_", "pizza.vorlage"]) assert.ok(!m.includes(Buffer.from(t, kode)), "Manifest ohne " + t);
  assert.equal(m.readUInt32LE(4), m.length);
}
{ // Deterministisch bis auf die Signatur; als Teile dieselben Bytes
  const ohne = (b) => { const vz = b.readUInt32LE(b.length - 6); return Buffer.concat([b.subarray(0, vz - Number(b.readBigUInt64LE(vz - 24)) - 8), b.subarray(vz, -6)]); };
  assert.ok(ohne(await baue()).equals(ohne(await baue())));
  const teile = await PizzaApk.baue(V, pkarton, { name: "Test", projektId: "p1", schluessel: s, versionCode: 7, versionName: "1.0", alsTeile: true });
  assert.ok(Array.isArray(teile));
  const b = Buffer.concat(teile);
  pruefeSignatur(b);
  assert.ok(ohne(b).equals(ohne(await baue())));
}
{ // Stückgrenzen des Inhalts-Hashs (1 MiB) und eine einzige geänderte Stelle
  for (const n of [1 << 20, (3 << 20) + 5]) pruefeSignatur(await baue({}, V, Buffer.concat([pkarton, Buffer.alloc(n, 1)])));
  const apk = await baue();
  apk[apk.indexOf("klassen") > 0 ? apk.indexOf("klassen") : 5000] ^= 1;
  assert.throws(() => pruefeSignatur(apk), /Inhalt passt nicht/);
}
{ // ECDSA-Werte mit führenden Nullen (r, s zufällig): viele Schlüssel und Unterschriften
  for (let i = 0; i < 150; i++) pruefeSignatur(await baue({ schluessel: i % 3 ? s : (await frisch()).s }));
}

// ---------- Name, Kennung, Version ----------
for (const [ein, aus] of [["", "pizza"], [null, "pizza"], ["  \n\t ", "pizza"], ["\u200d\ufe0f", "pizza"], ["Spiel.pizza", "Spiel"], ["a\ud800b\udc00\udc00", "ab"], ["\u202eexe.apk", "exe.apk"],
  // Unsichtbares allein ist kein Name; Schreibrichtungszeichen entfallen überall, Verbinder in Emojis bleiben
  ["\u3164", "pizza"], ["\u2800\u2800", "pizza"], ["\u00ad", "pizza"], ["\u2060", "pizza"], ["\u115f\u1160\uffa0", "pizza"], ["\u{e0041}", "pizza"], ["\u061c\u206a\u206f", "pizza"],
  ["\u061ca\u206ab\u206f", "ab"], ["👨‍🍳❤️", "👨‍🍳❤️"], ["\u3164x", "\u3164x"],
  ["Luigi's \"<&>\"\n x", "Luigi's \"<&>\" x"], ["x".repeat(500), "x".repeat(80)], ["🍕".repeat(100), "🍕".repeat(80)]]) assert.equal(PizzaApk.anzeigename(ein), aus);
const ida = await PizzaApk.anwendungsId("a");
assert.match(ida, /^pizza\.app\.p[0-9a-f]{20}$/);
assert.equal(ida, await PizzaApk.anwendungsId("a"));
assert.notEqual(ida, await PizzaApk.anwendungsId("b"));
// Diese Kennung steckt in installierten Apps: ändert sie sich, werden Updates zu fremden Apps.
assert.equal(await PizzaApk.anwendungsId("p1"), "pizza.app.p" + crypto.createHash("sha256").update("pizza-android:p1").digest("hex").slice(0, 20));
await assert.rejects(baue({ projektId: undefined }), /projektId fehlt/);
for (const v of [0, -1, 1.5, 2100000001, "7"]) await assert.rejects(baue({ versionCode: v }), /versionCode/);
await assert.rejects(baue({ schluessel: undefined }), /Signaturschlüssel fehlt/);
{ // Ohne Angabe: Minuten seit 2020
  const vorher = Math.floor((Date.now() - Date.UTC(2020, 0, 1)) / 60000);
  const m = liesZip(await baue({ versionCode: undefined }))["AndroidManifest.xml"].daten;
  assert.ok([0, 1, 2].some((i) => { const b = Buffer.alloc(5); b[0] = 0x10; b.writeUInt32LE(vorher + i, 1); return m.includes(b); }));
}

{ // Höher als beim letzten Mal, auch wenn die Uhr damals vorging
  const uhr = PizzaApk.versionCode();
  assert.ok(Math.abs(uhr - (Date.now() - Date.UTC(2020, 0, 1)) / 60000) <= 1);
  assert.equal(PizzaApk.versionCode(uhr + 60), uhr + 61);
  assert.ok(PizzaApk.versionCode(7) >= uhr);
  assert.equal(PizzaApk.versionCode(2100000000), 2100000000, "an der Grenze gleich: Android nimmt gleiche Nummern an");
  for (const v of [null, NaN, -5, 1.5, "9999999", 2100000001]) assert.ok(PizzaApk.versionCode(v) - uhr <= 1, String(v));
}

// ---------- Symbol ----------
{
  const bild = png(192, 9), z = liesZip(await baue({ symbol: bild }));
  for (const p of SYMBOLE) assert.ok(z[p].daten.equals(bild), p);
  assert.ok(!z["res/anderes.png"].daten.equals(bild), "nur das App-Symbol");
  // Adaptives Symbol: ersetzt wird das PNG, auf das sein Vordergrund zeigt; Verweise im Kreis oder ins Leere enden mit der Meldung
  const a = liesZip(await baue({ symbol: bild }, vorlage({ adaptiv: 0x7f020000 })));
  for (const p of ["res/anderes.png", SYMBOLE[0]]) assert.ok(a[p].daten.equals(bild), p);
  assert.ok(a["res/mipmap-anydpi-v26/symbol.xml"].daten.length > 100, "das XML bleibt");
  assert.ok(liesZip(await baue({ symbol: bild }, vorlage({ adaptiv: 0x7f020001 })))[SYMBOLE[0]].daten.equals(bild), "Verweis auf sich selbst");
  const krumm = Buffer.from(bild); krumm.writeUInt32BE(100, 20);
  const kaputt = Buffer.from(bild); kaputt[60] ^= 1;
  await assert.rejects(baue({ symbol: Buffer.from("GIF89a") }), code("SYMBOL_UNGUELTIG", /keine PNG-Datei/));
  await assert.rejects(baue({ symbol: krumm }), code("SYMBOL_UNGUELTIG", /quadratisch/));
  await assert.rejects(baue({ symbol: kaputt }), code("SYMBOL_UNGUELTIG", /beschädigt/));
  await assert.rejects(baue({ symbol: bild.subarray(0, -5) }), code("SYMBOL_UNGUELTIG", /beschädigt/));
}

// ---------- Falsche und kaputte Vorlagen ----------
const ungueltig = code("VORLAGE_UNGUELTIG", /^Die Android-Vorlage ist beschädigt/);
await assert.rejects(baue({}, new Uint8Array(0)), ungueltig);
await assert.rejects(baue({}, Buffer.from("<!doctype html>".repeat(100))), ungueltig);
await assert.rejects(baue({}, zip([["a.txt", Buffer.from("a"), false]])), code("VORLAGE_UNGUELTIG", /keine Android-App/));
await assert.rejects(baue({}, vorlage({ manifest: Buffer.from("<manifest/>") })), ungueltig);
for (const ohne of ["package", "label", "versionCode", "versionName"]) await assert.rejects(baue({}, vorlage({ ohne })), code("VORLAGE_UNGUELTIG", new RegExp("Platzhalter für " + ohne)));
for (const n of [1, 21, 22, 300, 5000, V.length - 100]) await assert.rejects(baue({}, V.subarray(0, V.length - n)), ungueltig, "abgeschnitten um " + n);
{ // Beliebig beschädigte Manifeste: immer die verständliche Meldung, nie ein Absturz mit RangeError oder eine Endlosschleife
  const m = manifest();
  for (let i = 0; i < 400; i++) {
    const k = Buffer.from(m);
    k.writeUInt32LE((i * 2654435761) >>> 0, (i * 4) % (m.length - 4));
    try { await baue({}, vorlage({ manifest: k })); } catch (e) { assert.equal(e.code, "VORLAGE_UNGUELTIG", "Stelle " + ((i * 4) % (m.length - 4)) + ": " + e.stack); }
  }
}

// ---------- Schlüssel: sichern und laden ----------
/** Eigenständige Kopie des Moduls (eigener Schlüssel dieser Sitzung). */
async function frisch(mitSchluessel = true) {
  const pfad = require.resolve(APK), alt = require.cache[pfad];
  delete require.cache[pfad];
  const m = require(APK);
  require.cache[pfad] = alt;
  return { m, s: mitSchluessel ? await m.schluessel.holeOderErzeuge() : null };
}
{
  assert.equal(s.dauerhaft, false, "node hat keine IndexedDB");
  assert.equal(s.neu, true);
  assert.equal((await schluessel.holeOderErzeuge()).fingerabdruck, s.fingerabdruck);
  { // Gleichzeitige erste Aufrufe ohne IndexedDB: EIN Schlüssel – der, den die Sicherung enthält
    const { m } = await frisch(false);
    const alle = await Promise.all(Array.from({ length: 6 }, () => m.schluessel.holeOderErzeuge()));
    assert.equal(new Set(alle.map((a) => a.fingerabdruck)).size, 1);
    assert.equal(alle.filter((a) => a.neu).length, 1);
    assert.equal(JSON.parse(await (await m.schluessel.sichern()).text()).fingerabdruck, alle[0].fingerabdruck);
  }
  const datei = await schluessel.sichern(), text = await datei.text();
  const anders = await frisch();
  assert.notEqual(anders.s.fingerabdruck, s.fingerabdruck);
  await assert.rejects(anders.m.schluessel.laden(datei), code("SCHLUESSEL_VORHANDEN"));
  assert.equal((await anders.m.schluessel.holeOderErzeuge()).fingerabdruck, anders.s.fingerabdruck, "nicht überschrieben");
  for (const form of [datei, text, "\ufeff" + text, new TextEncoder().encode(text)]) {
    const g = await anders.m.schluessel.laden(form, { ersetzen: true });
    assert.equal(g.fingerabdruck, s.fingerabdruck);
    assert.equal(pruefeSignatur(await baue({ schluessel: g })).v3.fingerprint256.replaceAll(":", "").toLowerCase(), s.fingerabdruck);
  }
  await anders.m.schluessel.laden(datei); // derselbe Schlüssel: kein Einwand

  const j = JSON.parse(text), kaputt = (o) => JSON.stringify({ ...j, ...o });
  const nein = async (x, m) => {
    await assert.rejects(anders.m.schluessel.laden(x, { ersetzen: true }), (e) => code("SCHLUESSEL_UNGUELTIG", m)(e) && !e.message.includes(j.schluessel.d));
    assert.equal((await anders.m.schluessel.holeOderErzeuge()).fingerabdruck, s.fingerabdruck, "Schlüssel bleibt");
  };
  await nein("", /nicht lesbar/);
  await nein(text.slice(0, -30), /nicht lesbar/);
  await nein("null", /keinen Android-Schlüssel/);
  await nein("{}", /keinen Android-Schlüssel/);
  await nein(kaputt({ version: 2 }), /neueren pizza-Version/);
  await nein(kaputt({ schluessel: null }), /beschädigt/);
  await nein(kaputt({ schluessel: { ...j.schluessel, d: j.schluessel.x } }), /beschädigt/);
  await nein(kaputt({ zertifikat: j.zertifikat.slice(0, -8) }), /beschädigt/);
  // Prüfsumme stimmt, aber das Zertifikat gehört zu einem anderen Schlüssel
  const fremd = JSON.parse(await (await (await frisch()).m.schluessel.sichern()).text());
  const k = j.schluessel, summe = crypto.createHash("sha256").update([j.art, k.x, k.y, k.d, fremd.zertifikat, j.erstellt].join("\n")).digest("hex");
  await nein(kaputt({ zertifikat: fremd.zertifikat, pruefsumme: summe }), /beschädigt/);
}

// ---------- Vorhandene Schlüssel und fester Paketname (K-189) ----------
{
  const { m, s: eigener } = await frisch(), abdruck = (z) => z.fingerprint256.replaceAll(":", "").toLowerCase(), k = m.schluessel;
  for (const [datei, art] of [[P12.ktEc, "EC"], [P12.ktRsa, "RSA"], [P12.ktAlt, "RSA"]]) {
    assert.equal(k.erkenne(datei), "p12");
    const [f] = await k.oeffne(datei, P12.PASSWORT);
    assert.deepEqual([f.art, f.fremd, f.dauerhaft], [art, true, false]);
    const apk = await baue({ schluessel: await k.merke(f), paket: "dev.ein.verzugsrechner", versionCode: 5, versionName: "2.0" }), sig = pruefeSignatur(apk);
    assert.deepEqual([abdruck(sig.v2), abdruck(sig.v3)], [f.fingerabdruck, f.fingerabdruck]);
    assert.deepEqual([...sig.v2.raw], [...f.zertifikat], "Zertifikat unverändert");
    const a = liesZip(apk)["AndroidManifest.xml"].daten;
    assert.ok(a.includes(Buffer.from("dev.ein.verzugsrechner", "utf16le")) && !a.includes(Buffer.from("pizza.app.p", "utf16le")));
    assert.ok(!Buffer.from(apk).includes(Buffer.from(P12.PASSWORT)));
    await assert.rejects(crypto.subtle.exportKey("pkcs8", f.privat), "nicht auslesbar");
  }
  const liste = await k.fremde();
  assert.deepEqual(liste.map((f) => f.alias), ["upload", "release", "release"]);
  await k.vergiss(liste[0].fingerabdruck);
  assert.equal((await k.fremde()).length, 2);
  assert.equal((await k.holeOderErzeuge()).fingerabdruck, eigener.fingerabdruck, "der eigene Schlüssel bleibt daneben");
  assert.ok(!(await (await k.sichern()).text()).includes(liste[1].fingerabdruck), "die Sicherung enthält nur den eigenen");

  await assert.rejects(k.oeffne(P12.ktEc, "falsch-geheim"), (e) => code("PASSWORT_FALSCH")(e) && !e.message.includes("falsch-geheim"));
  for (const [bytes, muster] of [[Buffer.from("feedfeed00000002", "hex"), /JKS.*keytool -importkeystore/], [Buffer.from("cececece00000002", "hex"), /JCEKS.*keytool/], [Buffer.from("-----BEGIN PRIVATE KEY-----"), /openssl pkcs12/],
    [Buffer.from("PK\x03\x04"), /keine Schlüsseldatei/], [Buffer.alloc(0), /keine Schlüsseldatei/]]) assert.throws(() => k.erkenne(bytes), code("SCHLUESSEL_UNGUELTIG", muster));
  assert.equal(k.erkenne(Buffer.from('\ufeff {"art":1}')), "sicherung");
  { // K-190: Angaben für die Übernahme alter Daten nur, wenn gesetzt
    const n = "assets/uebernahme.json", u = { kammer: "altdaten", namensraum: "verzugsrechner", einstellungen: "fall", webspeicher: "https://appassets.androidplatform.net" };
    assert.ok(!liesZip(await baue())[n]);
    const e = liesZip(await baue({ uebernahme: { fremdes: 1, ...Object.fromEntries(Object.entries(u).reverse()) } }))[n];
    assert.deepEqual([e.methode, e.daten.toString()], [0, JSON.stringify(u)]);
    assert.equal(liesZip(await baue({ uebernahme: { kammer: "a", webspeicher: "https://b.c" } }))[n].daten.toString(), '{"kammer":"a","webspeicher":"https://b.c"}');
    const ohne = "assets/ohne_fehlerbericht";
    assert.ok(!liesZip(await baue({}))[ohne] && !liesZip(await baue({ fehlerbericht: true }))[ohne] && liesZip(await baue({ fehlerbericht: false }))[ohne]);
    for (const falsch of [{}, { kammer: "a" }, { kammer: 5, einstellungen: "x" }]) await assert.rejects(baue({ uebernahme: falsch }), /uebernahme/);
  }
  for (const paket of ["", "eins", "a..b", ".a.b", "a.b.", "a.1b", "a.b-c", "ä.b", "a. b", "a.b\n", "a." + "b".repeat(99), 5]) await assert.rejects(baue({ paket }), code("PAKET_UNGUELTIG"), String(paket));
  assert.equal(await m.paketname({ paket: "a.B_1" }), "a.B_1");
  assert.equal(await m.paketname({ projektId: "p1" }), await m.anwendungsId("p1"));
}

// ---------- Weiche in PizzaExe ----------
const ziel = { id: "android", name: "Android (APK)", art: "apk", datei: "v.apk", endung: ".apk", groesse: V.length, sha256: crypto.createHash("sha256").update(V).digest("hex"), gruppen: ["vorrat"] };
let geholt = [];
const fetch = async (url) => { geholt.push(url); return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(V).buffer }; };
{
  const blob = await PizzaExe.baue(pkarton, ziel, { fetch, name: "Test", projektId: "p1" });
  assert.equal(blob.type, "application/vnd.android.package-archive");
  const apk = Buffer.from(await blob.arrayBuffer());
  assert.equal(pruefeSignatur(apk).v2.fingerprint256.replaceAll(":", "").toLowerCase(), s.fingerabdruck, "Schlüssel dieser Sitzung");
  assert.deepEqual(geholt, ["bin/v.apk"]);
  await assert.rejects(PizzaExe.baue(pkarton, ziel, { fetch, name: "Test" }), /projektId fehlt/);
  assert.deepEqual(geholt, ["bin/v.apk"], "fehlende Projekt-ID fällt vor dem Download auf");
  await assert.rejects(PizzaExe.baue(pkarton, ziel, { fetch, paket: "falsch" }), code("PAKET_UNGUELTIG"));
  assert.deepEqual(geholt, ["bin/v.apk"], "auch ein falscher Paketname");
  const fest = Buffer.from(await (await PizzaExe.baue(pkarton, ziel, { fetch, name: "T", paket: "dev.ein.test", versionCode: 5 })).arrayBuffer());
  assert.ok(liesZip(fest)["AndroidManifest.xml"].daten.includes(Buffer.from("dev.ein.test", "utf16le")));
  await assert.rejects(PizzaExe.baue(pkarton, { ...ziel, sha256: "0".repeat(64) }, { fetch, projektId: "p1" }), /Prüfsumme/);
  assert.equal(PizzaExe.dateiname("Süßes Spiel.pizza", ziel), "Süßes-Spiel.apk");
  assert.match(PizzaExe.hinweis(ziel), /aus dieser Quelle/);
  assert.match(PizzaExe.gruppenMeldung(["herd"], ziel), /„herd“.*Android-App/);
}
{ // Ohne WebCrypto (http, nicht localhost): Meldung, bevor die große Vorlage geladen wird
  const echt = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", { configurable: true, value: { getRandomValues() {} } });
  geholt = [];
  try {
    assert.throws(PizzaApk.pruefeUmgebung, code("KEIN_WEBCRYPTO", /https:\/\//));
    await assert.rejects(PizzaExe.baue(pkarton, ziel, { fetch, projektId: "p1" }), code("KEIN_WEBCRYPTO"));
    await assert.rejects(schluessel.laden("{}"), code("KEIN_WEBCRYPTO"));
  } finally { Object.defineProperty(globalThis, "crypto", echt); }
  assert.deepEqual(geholt, []);
}
{ // Chromium 80 bis 102 kennt DecompressionStream, aber kein „deflate-raw“; ältere kennen beides nicht: Meldung vor dem Download
  const echt = globalThis.DecompressionStream;
  const alt = code("BROWSER_ZU_ALT", /Browser ist zu alt/);
  for (const ersatz of [undefined, class { constructor(f) { if (f !== "gzip") throw new TypeError("Unsupported compression format"); } }]) {
    globalThis.DecompressionStream = ersatz;
    geholt = [];
    try {
      assert.throws(PizzaApk.pruefeUmgebung, alt);
      await assert.rejects(PizzaExe.baue(pkarton, ziel, { fetch, projektId: "p1" }), alt);
      await assert.rejects(baue(), alt, "auch ohne Vorprüfung nicht „Vorlage beschädigt“");
    } finally { globalThis.DecompressionStream = echt; }
    assert.deepEqual(geholt, []);
  }
  PizzaApk.pruefeUmgebung();
}

console.log("apk: ok");
