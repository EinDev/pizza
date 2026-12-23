// Künstliche Android-Vorlage für die Packer-Tests (ohne Android-SDK): Binär-Manifest, resources.arsc und ZIP so, wie aapt2 und
// zipalign sie schreiben (Aufbau: frameworks/base ResourceTypes.h). Nichts davon ist eine lauffähige App.
import crypto from "node:crypto";
import zlib from "node:zlib";

const u16 = (...n) => { const b = Buffer.alloc(2 * n.length); n.forEach((x, i) => b.writeUInt16LE(x, 2 * i)); return b; };
const u32 = (...n) => { const b = Buffer.alloc(4 * n.length); n.forEach((x, i) => b.writeUInt32LE(x >>> 0, 4 * i)); return b; };
const chunk = (art, kopf, ...rest) => { const r = Buffer.concat(rest); return Buffer.concat([u16(art, 8 + kopf.length), u32(8 + kopf.length + r.length), kopf, r]); };

export function textvorrat(texte, utf8) {
  const d = texte.map((t) => {
    const b = Buffer.from(t, utf8 ? "utf8" : "utf16le");
    return utf8 ? Buffer.concat([Buffer.from([t.length, b.length]), b, Buffer.alloc(1)]) : Buffer.concat([u16(t.length), b, u16(0)]);
  });
  let p = 0;
  const orte = d.map((x) => { const o = p; p += x.length; return o; });
  return chunk(1, u32(texte.length, 0, utf8 ? 0x100 : 0, 28 + 4 * texte.length, 0), u32(...orte), ...d, Buffer.alloc(-p & 3));
}

const ANDROID = "http://schemas.android.com/apk/res/android";
/** Manifest nach Vertrag; `ohne` lässt einen Platzhalter weg. */
export function manifest({ utf8 = false, ohne = "" } = {}) {
  const attr = { label: 0x01010001, icon: 0x01010002, versionCode: 0x0101021b, versionName: 0x0101021c };
  const t = [...Object.keys(attr), ANDROID, "package", "manifest", "application", "activity", "name", "pizza.vorlage", "PIZZA_NAME", "PIZZA_VERSION", "pizza.huelle.Huelle"];
  const i = (s) => t.indexOf(s), nichts = 0xffffffff;
  const text = (name, wert, ns = i(ANDROID)) => Buffer.concat([u32(ns, i(name), i(wert)), u16(8), Buffer.from([0, 3]), u32(i(wert))]);
  const zahl = (name, art, wert) => Buffer.concat([u32(i(ANDROID), i(name), nichts), u16(8), Buffer.from([0, art]), u32(wert)]);
  const auf = (name, ...a) => chunk(0x0102, u32(1, nichts), u32(nichts, i(name)), u16(20, 20, a.length, 0, 0, 0), ...a);
  const zu = (name) => chunk(0x0103, u32(1, nichts), u32(nichts, i(name)));
  return chunk(3, Buffer.alloc(0), textvorrat(t, utf8), chunk(0x0180, Buffer.alloc(0), u32(...Object.values(attr))),
    chunk(0x0100, u32(1, nichts), u32(i("name"), i(ANDROID))),
    auf("manifest", ...[["versionCode", () => zahl("versionCode", 0x10, 1)], ["versionName", () => text("versionName", "PIZZA_VERSION")], ["package", () => text("package", "pizza.vorlage", nichts)]].filter(([n]) => n !== ohne).map(([, f]) => f())),
    auf("application", ...(ohne === "label" ? [] : [text("label", "PIZZA_NAME")]), zahl("icon", 1, 0x7f020001)),
    auf("activity", ...(ohne === "label" ? [] : [text("label", "PIZZA_NAME")]), text("name", "pizza.huelle.Huelle")),
    zu("activity"), zu("application"), zu("manifest"), chunk(0x0101, u32(1, nichts), u32(i("name"), i(ANDROID))));
}

/** resources.arsc: Typ 2, Eintrag 0 = anderes Bild, Eintrag 1 = App-Symbol in zwei Dichten. */
export function ressourcen(pfade) {
  const eintrag = (n) => Buffer.concat([u16(8, 0), u32(0), u16(8), Buffer.from([0, 3]), u32(n)]);
  const typ = (...n) => {
    const da = n.filter((x) => x != null);
    return chunk(0x0201, Buffer.concat([Buffer.from([2, 0, 0, 0]), u32(n.length, 84 + 4 * n.length), u32(64), Buffer.alloc(60)]),
      u32(...n.map((x) => (x == null ? 0xffffffff : 16 * da.indexOf(x)))), ...da.map(eintrag));
  };
  const name = Buffer.alloc(256); name.write("pizza.vorlage", "utf16le");
  const paket = chunk(0x0200, Buffer.concat([u32(0x7f), name, u32(288, 0, 0, 0, 0)]), textvorrat(["attr", "mipmap"], false), textvorrat(["symbol"], true),
    chunk(0x0202, Buffer.concat([Buffer.from([2, 0, 0, 0]), u32(2)]), u32(0, 0)), typ(0, 1), typ(null, 2));
  return chunk(2, u32(1), textvorrat(pfade, true), paket);
}

export function crc32(b) { let c = -1; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return (c ^ -1) >>> 0; }

export function png(n, wert = 0) {
  const stueck = (art, d) => { const k = Buffer.concat([Buffer.from(art), d]), z = Buffer.alloc(4), l = Buffer.alloc(4); z.writeUInt32BE(crc32(k)); l.writeUInt32BE(d.length); return Buffer.concat([l, k, z]); };
  const kopf = Buffer.alloc(13); kopf.writeUInt32BE(n, 0); kopf.writeUInt32BE(n, 4); kopf[8] = 8;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), stueck("IHDR", kopf), stueck("IDAT", zlib.deflateSync(Buffer.alloc(n * (n + 1), wert))), stueck("IEND", Buffer.alloc(0))]);
}

/** ZIP mit Datendeskriptoren (Größen im lokalen Kopf 0) – der Packer muss sich auf das zentrale Verzeichnis verlassen. */
export function zip(eintraege) {
  const vorn = [], vz = [];
  let pos = 0;
  for (const [name, daten, packen] of eintraege) {
    const n = Buffer.from(name), d = packen ? zlib.deflateRawSync(daten) : Buffer.from(daten);
    const kopf = Buffer.concat([u32(0x04034b50), u16(20, 8, packen ? 8 : 0, 0x4d2c, 0x5a21), u32(0, 0, 0), u16(n.length, 3), n, Buffer.alloc(3)]);
    const hinten = u32(0x08074b50, crc32(daten), d.length, daten.length);
    vz.push(Buffer.concat([u32(0x02014b50), u16(20, 20, 8, packen ? 8 : 0, 0x4d2c, 0x5a21), u32(crc32(daten), d.length, daten.length), u16(n.length, 0, 0, 0, 0), u32(0, pos), n]));
    vorn.push(kopf, d, hinten);
    pos += kopf.length + d.length + hinten.length;
  }
  const v = Buffer.concat(vz);
  return Buffer.concat([...vorn, v, u32(0x06054b50), u16(0, 0, vz.length, vz.length), u32(v.length, pos), u16(0)]);
}

/** Adaptives Symbol: <adaptive-icon><foreground android:drawable="@…"/></adaptive-icon> */
export function adaptiv(id) {
  const t = ["drawable", ANDROID, "adaptive-icon", "foreground"], nichts = 0xffffffff;
  const auf = (n, ...a) => chunk(0x0102, u32(1, nichts), u32(nichts, n), u16(20, 20, a.length, 0, 0, 0), ...a), zu = (n) => chunk(0x0103, u32(1, nichts), u32(nichts, n));
  return chunk(3, Buffer.alloc(0), textvorrat(t, true), chunk(0x0180, Buffer.alloc(0), u32(0x01010199)), auf(2),
    auf(3, Buffer.concat([u32(1, 0, nichts), u16(8), Buffer.from([0, 1]), u32(id)])), zu(3), zu(2));
}

export const SYMBOLE = ["res/mipmap-mdpi-v4/symbol.png", "res/mipmap-xxhdpi-v4/symbol.png"];
/** `adaptiv`: Ressource, auf die das zweite Symbol als adaptives Symbol zeigt (sonst sind beide PNG). */
export function vorlage(o = {}) {
  const symbole = o.adaptiv == null ? SYMBOLE : [SYMBOLE[0], "res/mipmap-anydpi-v26/symbol.xml"];
  return zip([
    ["AndroidManifest.xml", o.manifest || manifest(o), true],
    ["resources.arsc", ressourcen(["res/anderes.png", ...symbole]), false],
    ["res/anderes.png", png(8), false],
    ...symbole.map((p, i) => (p.endsWith(".xml") ? [p, adaptiv(o.adaptiv), true] : [p, png(48 * (i + 1)), false])),
    ["classes.dex", Buffer.from("dex\n039\0" + "klassen ".repeat(50)), true],
    ["META-INF/ALT.SF", Buffer.from("alte Signatur"), true],
    ["META-INF/services/x", Buffer.from("bleibt"), false],
    ["lib/arm64-v8a/libpizza_host.so", crypto.createHash("sha512").update("a").digest(), false],
    ["lib/x86_64/libpizza_host.so", Buffer.alloc(o.soGroesse || 40001, 3), false],
  ]);
}

// ---------------------------------------------------------------- Unabhängige Prüfung einer fertigen APK (nur node:crypto)
export function liesZip(b) {
  const ende = b.length - 22, start = b.readUInt32LE(ende + 16), aus = {};
  for (let p = start; p < ende;) {
    const nl = b.readUInt16LE(p + 28), kopf = b.readUInt32LE(p + 42), name = b.toString("utf8", p + 46, p + 46 + nl), methode = b.readUInt16LE(p + 10);
    const ort = kopf + 30 + b.readUInt16LE(kopf + 26) + b.readUInt16LE(kopf + 28), roh = b.subarray(ort, ort + b.readUInt32LE(p + 20));
    if (b.readUInt16LE(kopf + 6) !== b.readUInt16LE(p + 8) || b.compare(b, p + 16, p + 28, kopf + 14, kopf + 26)) throw new Error(name + ": Kopf und Verzeichnis verschieden");
    const daten = methode ? zlib.inflateRawSync(roh) : roh;
    if (crc32(daten) !== b.readUInt32LE(p + 16)) throw new Error(name + ": CRC");
    aus[name] = { ort, methode, daten };
    p += 46 + nl + b.readUInt16LE(p + 30);
  }
  return aus;
}

/** Prüft v2 und v3 wie Android: Hash über den Inhalt, Unterschrift, Zertifikat. → { v2, v3: Zertifikat } */
export function pruefeSignatur(b) {
  const ende = b.length - 22, vz = b.readUInt32LE(ende + 16);
  if (b.toString("latin1", vz - 16, vz) !== "APK Sig Block 42") throw new Error("kein Signaturblock");
  const laenge = Number(b.readBigUInt64LE(vz - 24)), anfang = vz - laenge - 8;
  if (Number(b.readBigUInt64LE(anfang)) !== laenge) throw new Error("Blocklänge");
  const eocd = Buffer.from(b.subarray(ende)); eocd.writeUInt32LE(anfang, 16);
  const sha = (...t) => t.reduce((h, x) => h.update(x), crypto.createHash("sha256")).digest();
  const stuecke = [];
  for (const teil of [b.subarray(0, anfang), b.subarray(vz, ende), eocd]) for (let p = 0; p < teil.length; p += 1 << 20) { const s = teil.subarray(p, p + (1 << 20)); stuecke.push(sha(Buffer.from([0xa5]), u32(s.length), s)); }
  const inhalt = sha(Buffer.from([0x5a]), u32(stuecke.length), ...stuecke);
  const nimm = (o) => { const n = o.b.readUInt32LE(0), r = o.b.subarray(4, 4 + n); if (r.length !== n) throw new Error("Länge"); o.b = o.b.subarray(4 + n); return { b: r }; };
  const aus = {};
  for (let p = anfang + 8; p < vz - 24;) {
    const n = Number(b.readBigUInt64LE(p)), id = b.readUInt32LE(p + 8), art = { 0x7109871a: "v2", 0xf05368c0: "v3" }[id];
    const s = nimm(nimm({ b: b.subarray(p + 12, p + 8 + n) })), d = nimm(s), unterschrieben = d.b;
    const digest = nimm(nimm(d)), zert = new crypto.X509Certificate(nimm(nimm(d)).b);
    const alg = zert.publicKey.asymmetricKeyType === "rsa" ? 0x0103 : 0x0201; // RSA PKCS#1 v1.5 bzw. ECDSA, je SHA-256
    if (digest.b.readUInt32LE(0) !== alg || !digest.b.subarray(8).equals(inhalt)) throw new Error(art + ": Inhalt passt nicht");
    if (art === "v3") { if (!d.b.subarray(0, 8).equals(s.b.subarray(0, 8))) throw new Error("v3: SDK-Bereich"); s.b = s.b.subarray(8); } else {
      const a = nimm(nimm(d)).b;
      if (a.readUInt32LE(0) !== 0xbeeff00d || a.readUInt32LE(4) !== 3) throw new Error("v2: Hinweis auf v3 fehlt");
    }
    const sig = nimm(nimm(s)), spki = nimm(s).b;
    if (sig.b.readUInt32LE(0) !== alg) throw new Error(art + ": Verfahren");
    if (!zert.publicKey.export({ type: "spki", format: "der" }).equals(spki)) throw new Error(art + ": Schlüssel ≠ Zertifikat");
    if (!crypto.verify("sha256", unterschrieben, zert.publicKey, sig.b.subarray(8))) throw new Error(art + ": Unterschrift");
    aus[art] = zert;
    p += 8 + n;
  }
  return aus;
}
