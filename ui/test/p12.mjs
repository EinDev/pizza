// Vorhandene Signaturschlüssel (site/js/p12.js, K-189): Bausteine gegen bekannte Werte, Dateien von keytool und OpenSSL,
// falsche Passwörter, beschädigte und bösartige Dateien. Unterschriebene APKs damit: ui/test/apk.mjs, host/test-apk-js.js.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import * as D from "./p12-daten.mjs";

const P12 = createRequire(import.meta.url)("../../site/js/p12.js");
const { hash, hmac, leiteAb, des3, rc2, bmp } = P12._;
const hex = (b) => Buffer.from(b).toString("hex"), von = (s) => new Uint8Array(Buffer.from(s, "hex"));

// ---------- Bausteine ----------
for (let n = 0; n < 200; n++) {
  const b = crypto.randomBytes(n);
  for (const [l, name] of [[20, "sha1"], [32, "sha256"]]) {
    assert.equal(hex(hash(l, b)), crypto.createHash(name).update(b).digest("hex"), name + " " + n);
    assert.equal(hex(hmac(l, b, b)), crypto.createHmac(name, b).update(b).digest("hex"), "HMAC " + name + " " + n);
  }
}
const k = "0123456789abcdef";
assert.equal(hex(des3(von(k + k + k))(von("3fa40e8a984d4815"))), "4e6f772069732074", "DES „Now is t“");
for (let i = 0; i < 200; i++) {
  const s = crypto.randomBytes(24), b = crypto.randomBytes(8), c = crypto.createCipheriv("des-ede3-cbc", s, Buffer.alloc(8)).setAutoPadding(false);
  assert.equal(hex(des3(s)(c.update(b))), hex(b), "3DES");
}
// RFC 2268, Abschnitt 5 (wirksame Länge = Schlüssellänge)
assert.equal(hex(rc2(von("ffffffffffffffff"))(von("278b27e42e2f0d49"))), "ffffffffffffffff");
assert.equal(hex(rc2(von("3000000000000000"))(von("30649edf9be7d2c2"))), "1000000000000001");
assert.equal(hex(rc2(von("88bca90e90875a7f0f79c384627bafb2"))(von("2269552ab0f85ca6"))), "0000000000000000");
// Ableitung nach RFC 7292 Anhang B: die üblichen Prüfwerte (OpenSSL, Bouncy Castle)
for (const [pw, salz, runden, zweck, soll] of [
  ["smeg", "0a58cf64530d823f", 1, 1, "8aaae6297b6cb04642ab5b077851284eb7128f1a2a7fbca3"], ["smeg", "0a58cf64530d823f", 1, 2, "79993dfe048d3b76"],
  ["queeg", "05dec959acff72f7", 1000, 1, "ed2034e36328830ff09df1e1a07dd357185dac0d4f9eb3d4"], ["queeg", "05dec959acff72f7", 1000, 2, "11dedad7758d4860"],
]) assert.equal(hex(await leiteAb(20, zweck, bmp(pw), von(salz), runden, soll.length / 2)), soll, pw + " " + zweck);

// ---------- Dateien von keytool und OpenSSL ----------
const lies = (b, pw = D.PASSWORT) => P12.lies(b, pw);
const code = (c, m) => (e) => e.code === c && (!m || m.test(e.message)) && !e.message.includes(D.PASSWORT);
const fremd = {};
for (const [name, pw, alias, art] of [["ktEc", , "upload", "EC"], ["ktRsa", , "release", "RSA"], ["ktAlt", , "release", "RSA"], ["osUmlaut", "pä ss€🍕", "Süß", "EC"],
  ["osAltUmlaut", "pä ss€", "Süß", "EC"], ["osRc2", , "Schlüssel 1", "EC"], ["osDes3", , "Schlüssel 1", "EC"], ["osAes128", , "Schlüssel 1", "EC"], ["osKlar", , "Schlüssel 1", "EC"],
  ["osOhneSumme", , "Schlüssel 1", "EC"], ["osLeer", "", "Schlüssel 1", "EC"]]) {
  const r = await lies(D[name], pw), zert = new crypto.X509Certificate(r[0].zertifikat), daten = Buffer.from("probe " + name);
  assert.deepEqual([r.length, r[0].alias, r[0].art, r[0].privat.extractable], [1, alias, art, false], name);
  assert.ok(zert.publicKey.export({ type: "spki", format: "der" }).equals(Buffer.from(r[0].spki)), name + ": SPKI");
  const sig = Buffer.from(await crypto.subtle.sign(art === "EC" ? { name: "ECDSA", hash: "SHA-256" } : "RSASSA-PKCS1-v1_5", r[0].privat, daten));
  assert.ok(crypto.verify("sha256", daten, { key: zert.publicKey, dsaEncoding: "ieee-p1363" }, sig), name + ": Schlüssel gehört zum Zertifikat");
  fremd[name] = zert.fingerprint256;
  for (const f of ["falsch", D.PASSWORT + "x", pw === "" ? " " : ""]) await assert.rejects(lies(D[name], f), code("PASSWORT_FALSCH"), name + " mit falschem Passwort");
}
assert.equal(new Set(Object.values(fremd)).size, 4, "dasselbe OpenSSL-Zertifikat in jeder Verpackung");
assert.deepEqual((await lies(D.ktZwei)).map((s) => [s.alias, s.art]), [["upload", "EC"], ["zweiter", "RSA"]]);
await assert.rejects(lies(D.ktNurZertifikat), code("SCHLUESSEL_UNGUELTIG", /keinen privaten Schlüssel/));
await assert.rejects(lies(D.ktP384), code("SCHLUESSEL_UNGUELTIG", /P-256/));
await assert.rejects(lies(D.ktRsa1024), code("SCHLUESSEL_UNGUELTIG", /1024 Bit/));

// ---------- Beschädigt und bösartig: immer eine der beiden Meldungen, nie lange ----------
const der = (art, ...t) => { const d = Buffer.concat(t.map((x) => Buffer.from(x))), n = d.length; return Buffer.concat([Buffer.from(n < 128 ? [art, n] : [art, 0x83, n >> 16, (n >> 8) & 255, n & 255]), d]); };
const oid = (h) => der(6, von(h)), P7 = "2a864886f70d0107", folge = (...t) => der(0x30, ...t), int = (h) => der(2, von(h));
const RSADSI = "2a864886f70d01";
/** PKCS#12 mit genau diesem Inhalt; mac: Runden als Hex. */
const datei = (inhalt, mac) => folge(int("03"), folge(oid(P7 + "01"), der(0xa0, der(4, inhalt))), ...(mac ? [folge(folge(folge(oid("2b0e03021a")), der(4, Buffer.alloc(20))), der(4, Buffer.alloc(8)), int(mac))] : []));
const geheim = (verfahren) => folge(folge(oid(P7 + "06"), der(0xa0, folge(int("00"), folge(oid(P7 + "01"), verfahren, der(0x80, Buffer.alloc(48)))))));
const pbkdf2 = (runden) => folge(oid(RSADSI + "050d"), folge(folge(oid(RSADSI + "050c"), folge(der(4, Buffer.alloc(8)), int(runden))), folge(oid("60864801650304012a"), der(4, Buffer.alloc(16)))));
const pbe = (runden) => folge(oid(RSADSI + "0c0103"), folge(der(4, Buffer.alloc(8)), int(runden)));
const schnell = async (b, m, was, pw) => {
  const t = Date.now();
  await assert.rejects(lies(new Uint8Array(b), pw), (e) => ["SCHLUESSEL_UNGUELTIG", "PASSWORT_FALSCH"].includes(e.code) && m.test(e.message), was);
  assert.ok(Date.now() - t < 4000, was + " dauert " + (Date.now() - t) + " ms");
};
for (const runden of ["7fffffff", "7fffffffffffffffffffffffffffffff"]) {
  await schnell(datei(folge(), runden), /Rechenschritte/, "Prüfsumme mit " + runden);
  await schnell(datei(geheim(pbkdf2(runden))), /Rechenschritte/, "PBKDF2 mit " + runden);
  await schnell(datei(geheim(pbe(runden))), /Rechenschritte/, "PBE mit " + runden);
}
for (const runden of ["00", "80", "ffffffff"]) for (const v of [pbkdf2, pbe]) await schnell(datei(geheim(v(runden))), /beschädigt/, "Runden " + runden);
await schnell(datei(folge(...Array(9).fill(geheim(pbe("0c3500")).subarray(4)))), /Rechenschritte|passt nicht|beschädigt/, "viele teure Einträge");
await schnell(datei(geheim(folge(oid("2a03")))), /keytool -importkeystore/, "unbekanntes Verfahren");
const tief = (n, ende) => Buffer.concat([...Array(n).fill(Buffer.from([0x30, 0x80])), ...(ende ? [Buffer.alloc(2 * n)] : [])]);
for (const n of [20, 1000, 200000]) for (const ende of [false, true]) await schnell(tief(n, ende), /beschädigt/, "Tiefe " + n);
{ // tief geschachtelte Beutel mit gültigen Längen
  let b = folge();
  for (let i = 0; i < 300; i++) b = folge(folge(oid(RSADSI + "0c0a0106"), der(0xa0, b)));
  await schnell(datei(folge(folge(oid(P7 + "01"), der(0xa0, der(4, b))))), /zu viele Einträge/, "Beutel in Beuteln");
}
await schnell(Buffer.alloc((1 << 20) + 1, 0x30), /zu groß/, "zu groß");
for (const b of ["", "30", "3080", "3084ffffffff", "3085ffffffffff", "30ff", "3003020103", "300302010430", "1f8101", "0000"]) await schnell(von(b), /beschädigt|PKCS#12-Datei/, b);
await schnell(D.ktEc, /passt nicht/, "langes Passwort", "x".repeat(1e6));
for (let i = 1; i < D.osKlar.length; i += 3) await schnell(D.osKlar.subarray(0, i), /./, "abgeschnitten bei " + i);
{ // Beliebige Bytes geändert: Die Prüfsumme fängt es ab, und ohne sie die einzelnen Prüfungen
  const klar = Buffer.from(D.osKlar), i = klar.indexOf(von(P7 + "01")) + 9; // [0] 82 nn nn, OCTET STRING 82 nn nn
  const ohneSumme = datei(klar.subarray(i + 8, i + 8 + klar.readUInt16BE(i + 6)));
  assert.equal((await lies(new Uint8Array(ohneSumme)))[0].art, "EC");
  for (const vorlage of [klar, ohneSumme]) {
    let ging = 0;
    for (let i = 0; i < 1500; i++) {
      const b = Buffer.from(vorlage);
      b[(i * 2654435761 >>> 0) % b.length] ^= 1 << (i % 8);
      try { await lies(new Uint8Array(b)); ging++; } catch (e) { assert.ok(["SCHLUESSEL_UNGUELTIG", "PASSWORT_FALSCH"].includes(e.code), e.stack); }
    }
    assert.ok(ging < 1500);
  }
}
{ // Gerade noch erlaubt: rechnet, gibt aber zwischendurch die Seite frei
  let takte = 0;
  const uhr = setInterval(() => takte++, 20);
  await assert.rejects(lies(new Uint8Array(datei(folge(), "0f4240"))), code("PASSWORT_FALSCH"));
  clearInterval(uhr);
  assert.ok(takte > 5, "nur " + takte + " Unterbrechungen");
}
console.log("p12: ok");
