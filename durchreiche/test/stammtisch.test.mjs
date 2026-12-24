// Tests des Stammtischs (SPEC §19): WebSocket nach RFC 6455, Räume, Reihenfolge, Zuschauer, Grenzen, Rückkehr und Wiederherstellung.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { starte } from "../server.mjs";
import { leseKonfig } from "../regeln.mjs";
import { CODE_ZEICHEN, GRENZEN, adresse, herkunftErlaubt, kennungAus, wert } from "../stammtisch.mjs";
import { annahme } from "../websocket.mjs";

const schlaf = (ms) => new Promise((r) => setTimeout(r, ms));

async function dienst(t, konfig = {}, { port = 0, uhr = null } = {}) {
  const daten = fs.mkdtempSync(path.join(os.tmpdir(), "stammtisch-test-"));
  const logs = [];
  const d = await starte({
    umgebung: {}, host: "127.0.0.1", port, log: (z) => logs.push(z), ...(uhr ? { jetzt: () => uhr.t } : {}),
    konfig: { daten, rateTischVerbinden: 0, rateTischBetreten: 0, rateTischRaum: 0, ...konfig },
  });
  let zu = false;
  const ende = async () => { if (zu) return; zu = true; await d.schliesse(); fs.rmSync(daten, { recursive: true, force: true }); };
  t.after(ende);
  return { ...d, logs, ende };
}

/** Client-Rahmen (maskiert), alles einstellbar. */
function rahmen(op, daten, { fin = true, maske = true, rsv = 0, laenge = null } = {}) {
  const b = Buffer.isBuffer(daten) ? daten : Buffer.from(daten, "utf8");
  const n = laenge === null ? b.length : laenge;
  let kopf;
  if (n < 126) kopf = Buffer.from([0, n]);
  else if (n < 65536) { kopf = Buffer.alloc(4); kopf[1] = 126; kopf.writeUInt16BE(n, 2); }
  else { kopf = Buffer.alloc(10); kopf[1] = 127; kopf.writeBigUInt64BE(BigInt(n), 2); }
  kopf[0] = (fin ? 0x80 : 0) | rsv | op;
  if (!maske) return Buffer.concat([kopf, b]);
  kopf[1] |= 0x80;
  const m = randomBytes(4), aus = Buffer.from(b);
  for (let i = 0; i < aus.length; i++) aus[i] ^= m[i & 3];
  return Buffer.concat([kopf, m, aus]);
}

/** Verbindung zum Dienst; ergebnis: { status, alle: [Rahmen], naechste(), … }. */
class Gast {
  static async verbinde(port, { kopf = {}, pfad = "/api/stammtisch", methode = "GET" } = {}) {
    const g = new Gast();
    g.s = net.connect(port, "127.0.0.1");
    g.s.on("error", () => {});
    g.puffer = Buffer.alloc(0); g.rahmen = []; g.warten = []; g.zu = false; g.pong = [];
    const h = { Host: "127.0.0.1:" + port, Upgrade: "websocket", Connection: "keep-alive, Upgrade", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==", ...kopf };
    g.s.write(methode + " " + pfad + " HTTP/1.1\r\n" + Object.entries(h).filter(([, v]) => v !== null).map(([k, v]) => k + ": " + v).join("\r\n") + "\r\n\r\n");
    await new Promise((ok) => {
      let da = false;
      g.s.on("data", (b) => {
        g.puffer = Buffer.concat([g.puffer, b]);
        if (!da) {
          const i = g.puffer.indexOf("\r\n\r\n");
          if (i < 0) return;
          da = true;
          g.antwort = g.puffer.subarray(0, i).toString("latin1");
          g.status = Number(g.antwort.split(" ")[1]);
          g.puffer = g.puffer.subarray(i + 4);
          ok();
          if (g.status !== 101) return;
        }
        if (g.status === 101) g.lies();
      });
      g.s.on("close", () => { g.zu = true; g.wecke(); ok(); });
    });
    return g;
  }
  lies() {
    for (;;) {
      const b = this.puffer;
      if (b.length < 2) return;
      assert.equal(b[1] & 0x80, 0, "Rahmen des Dienstes sind nicht maskiert");
      let n = b[1] & 127, k = 2;
      if (n === 126) { n = b.readUInt16BE(2); k = 4; } else if (n === 127) { n = Number(b.readBigUInt64BE(2)); k = 10; }
      if (b.length < k + n) return;
      const r = { op: b[0] & 15, daten: Buffer.from(b.subarray(k, k + n)) };
      this.puffer = b.subarray(k + n);
      if (r.op === 1) { r.n = JSON.parse(r.daten.toString("utf8")); if (r.n.typ === "puls") { this.pulse = (this.pulse || 0) + 1; continue; } }
      if (r.op === 8) { r.code = r.daten.length ? r.daten.readUInt16BE(0) : null; this.ende = r.code; }
      if (r.op === 9) { this.pings = (this.pings || 0) + 1; if (!this.stumm) this.s.write(rahmen(10, r.daten)); continue; }
      this.rahmen.push(r);
      this.wecke();
    }
  }
  wecke() { for (const w of this.warten.splice(0)) w(); }
  /** nächster Rahmen (Text, Pong, Close) oder null, wenn aufgelegt ist */
  async rahmenHer(ms = 3000) {
    const bis = Date.now() + ms;
    while (!this.rahmen.length) {
      if (this.zu) return null;
      if (Date.now() > bis) throw new Error("nichts gekommen");
      await new Promise((r) => { const z = setTimeout(r, bis - Date.now() + 1); this.warten.push(() => { clearTimeout(z); r(); }); });
    }
    return this.rahmen.shift();
  }
  async n(typ) { const r = await this.rahmenHer(); assert.ok(r && r.op === 1, "Nachricht erwartet, war " + (r && r.op + " " + r.code)); if (typ) assert.equal(r.n.typ, typ, JSON.stringify(r.n)); return r.n; }
  async schluss() { for (;;) { const r = await this.rahmenHer(); if (r === null) return this.ende; if (r.op === 8) return r.code; } }
  roh(b) { this.s.write(b); }
  sende(o) { this.roh(rahmen(1, JSON.stringify({ v: 1, ...o }))); }
  async betrete(o = {}) { this.sende({ typ: "betrete", bereich: "test", code: "", profil: null, zuschauen: false, ...o }); return this.n("raum"); }
  async still(ms = 60) { await schlaf(ms); assert.deepEqual(this.rahmen.map((r) => r.n || r.op), []); }
  weg() { this.s.destroy(); }
}
const gast = async (t, d, o) => { const g = await Gast.verbinde(d.port, o); t.after(() => g.weg()); return g; };

// ───────────── WebSocket ─────────────

test("Handschlag: Beispiel aus RFC 6455 und alle Ablehnungen", async (t) => {
  assert.equal(annahme("dGhlIHNhbXBsZSBub25jZQ=="), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
  const d = await dienst(t);
  const g = await gast(t, d);
  assert.equal(g.status, 101);
  assert.match(g.antwort, /Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=/);
  for (const [o, status] of [
    [{ kopf: { "Sec-WebSocket-Version": "8" } }, 426], [{ kopf: { "Sec-WebSocket-Key": null } }, 400], [{ kopf: { "Sec-WebSocket-Key": "kurz" } }, 400],
    [{ pfad: "/api/teilen" }, 404], [{ methode: "POST" }, 405], [{ kopf: { Upgrade: "h2c" } }, 426],
    [{ kopf: { Origin: "https://fremd.example" } }, 403], [{ kopf: { Origin: "null" } }, 403],
    [{ kopf: { Origin: "http://127.0.0.1:" + d.port } }, 101],
    [{ kopf: { Origin: "https://pizza.example.com", "X-Forwarded-Host": "pizza.example.com" } }, 101],
    [{ kopf: { Origin: "https://pizza.example.com.fremd.example", "X-Forwarded-Host": "pizza.example.com" } }, 403],
  ]) assert.equal((await gast(t, d, o)).status, status, JSON.stringify(o));
  const r = await fetch("http://127.0.0.1:" + d.port + "/api/stammtisch");
  assert.equal(r.status, 426);
});

test("Herkunft: nur die eigene Seite, Standard-Ports zählen nicht, weitere per Einstellung", () => {
  const ok = (origin, host, erlaubt) => herkunftErlaubt({ headers: { ...(origin === null ? {} : { origin }), "x-forwarded-host": host } }, erlaubt);
  assert.ok(ok(null, "a.de"));
  assert.ok(ok("https://a.de", "a.de"));
  assert.ok(ok("https://a.de", "A.de:443"));
  assert.ok(ok("http://a.de:8080", "a.de:8080"));
  assert.ok(!ok("https://a.de", "a.de:8443"));
  assert.ok(!ok("https://b.de", "a.de"));
  assert.ok(!ok("file://", "a.de"));
  assert.ok(!ok("https://a.de/pfad", "a.de"));
  assert.ok(!ok("https://a.de", "x@a.de"));
  assert.ok(!ok("https://a.de", ""));
  assert.ok(ok("https://b.de", "a.de", ["https://b.de"]));
  assert.deepEqual(leseKonfig({ STAMMTISCH_HERKUNFT: "https://b.de, unsinn,http://c.de:1" }).stammtischHerkunft, ["https://b.de", "http://c.de:1"]);
});

test("Regelverstöße enden mit dem richtigen Close-Code", async (t) => {
  const d = await dienst(t);
  const faelle = [
    ["ohne Maske", rahmen(1, "{}", { maske: false }), 1002],
    ["RSV-Bit", rahmen(1, "{}", { rsv: 0x40 }), 1002],
    ["binär", rahmen(2, "{}"), 1003],
    ["reservierter Rahmen", rahmen(3, "{}"), 1002],
    ["reservierter Steuerrahmen", rahmen(11, ""), 1002],
    ["Fortsetzung ohne Anfang", rahmen(0, "x"), 1002],
    ["neuer Text mitten in der Nachricht", Buffer.concat([rahmen(1, "{", { fin: false }), rahmen(1, "}")]), 1002],
    ["Ping zu lang", rahmen(9, Buffer.alloc(126)), 1002],
    ["Ping zerteilt", rahmen(9, "a", { fin: false }), 1002],
    ["ungültiges UTF-8", rahmen(1, Buffer.from([0x22, 0xc3, 0x28, 0x22])), 1007],
    ["Surrogat als UTF-8", rahmen(1, Buffer.from([0x22, 0xed, 0xa0, 0x80, 0x22])), 1007],
    ["kein JSON", rahmen(1, "hallo"), 1008],
    ["falsche Version", rahmen(1, '{"v":2,"typ":"betrete"}'), 1008],
    ["Close mit einem Byte", rahmen(8, Buffer.from([3])), 1002],
    ["Close mit verbotenem Code", rahmen(8, Buffer.from([0x03, 0xed])), 1002],
    ["Close mit kaputtem Text", rahmen(8, Buffer.from([0x03, 0xe8, 0xff])), 1007],
    ["ordentliches Close", rahmen(8, Buffer.from([0x03, 0xe9])), 1001],
    ["Close ohne Inhalt", rahmen(8, ""), 1000],
    ["zu groß, nur angekündigt", rahmen(1, "x", { laenge: 5000 }), 1009],
    ["riesig, nur angekündigt", rahmen(1, "x", { laenge: 2 ** 40 }), 1009],
    ["zu groß in Teilen", Buffer.concat([rahmen(1, "x".repeat(1500), { fin: false }), rahmen(0, "x".repeat(1500))]), 1009],
  ];
  for (const [name, b, code] of faelle) {
    const g = await gast(t, d);
    g.roh(b);
    assert.equal(await g.schluss(), code, name);
  }
  assert.deepEqual(d.logs.filter((z) => /fehler|error/i.test(z)), []);
  // wer auf unser Close nicht antwortet, fliegt nach 2 s
  for (let i = 0; i < 300 && d.tisch.verbindungen.size; i++) await schlaf(10);
  assert.equal(d.tisch.verbindungen.size, 0);
  assert.equal(d.tisch.konto.bytes, 0);
});

test("halbe Nachrichten: ein Puffer statt vieler Stücke, und jede Adresse hat nur ihren Anteil am Konto", async (t) => {
  const d = await dienst(t);
  const raum = JSON.stringify({ v: 1, typ: "betrete", bereich: "test", code: "", profil: null, zuschauen: false });
  const drin = async (ip) => {
    const g = await gast(t, d, { kopf: { "X-Real-IP": ip } });
    g.roh(rahmen(1, raum));
    for (let i = 0; i < 300 && !g.rahmen.length; i++) await schlaf(10);
    return g;
  };
  // byteweise: der belegte Speicher bleibt ein einziger, höchstens doppelt so großer Puffer
  const a = await drin("10.0.0.1");
  a.roh(rahmen(1, "", { laenge: 500_000 }));
  for (let i = 0; i < 3000; i++) { a.roh(Buffer.from([32])); if (i % 10 === 0) await schlaf(0); }
  const v = [...d.tisch.verbindungen][0];
  for (let i = 0; i < 300 && v.teilBytes < 3000; i++) await schlaf(10);
  assert.equal(v.teilBytes, 3000);
  assert.equal(v.halb.length, 4096);
  assert.equal(d.tisch.konto.bytes, 4096);

  // eine Adresse füllt nur ihren Anteil; wer von anderswo kommt, schreibt weiter
  for (let i = 0; i < 25; i++) (await drin("10.0.0.1")).roh(rahmen(1, "x".repeat(400_000), { laenge: 500_000 }));
  for (let i = 0; i < 300 && d.tisch.jeAdresse.get(v.wo).zahl === 26; i++) await schlaf(10);
  await schlaf(200);
  assert.ok(d.tisch.konto.bytes <= d.tisch.konto.max / 4 + 600_000, "belegt: " + d.tisch.konto.bytes);
  const b = await drin("10.0.0.2");
  b.rahmen.length = 0;
  const gross = rahmen(1, JSON.stringify({ v: 1, typ: "lege", nr: 1, paare: [["a", "y".repeat(200_000)]] }));
  b.roh(gross.subarray(0, 100_000)); await schlaf(50); b.roh(gross.subarray(100_000));
  for (let i = 0; i < 300 && !b.rahmen.length; i++) await schlaf(10);
  assert.equal(b.zu, false); assert.ok(b.rahmen.length);
});

test("Teile, Pings dazwischen und einzelne Bytes ergeben eine Nachricht", async (t) => {
  const d = await dienst(t);
  const g = await gast(t, d);
  const text = Buffer.from(JSON.stringify({ v: 1, typ: "betrete", bereich: "test", code: "", profil: "Käse 🧀", zuschauen: false }));
  const alles = Buffer.concat([rahmen(1, text.subarray(0, 70), { fin: false }), rahmen(9, "hallo"), rahmen(0, text.subarray(70, 95), { fin: false }), rahmen(0, text.subarray(95))]);
  for (const b of alles) { g.roh(Buffer.from([b])); if (b % 40 === 0) await schlaf(0); }
  const pong = await g.rahmenHer();
  assert.equal(pong.op, 10); assert.equal(pong.daten.toString(), "hallo");
  assert.equal((await g.n("raum")).gaeste[0].profil, "Käse 🧀");
});

test("Rate: der Schub geht sofort durch, danach bremst der Dienst – ohne etwas zu verlieren", async (t) => {
  const d = await dienst(t, { stammtischNachrichtenJeS: 60 });
  const a = await gast(t, d), b = await gast(t, d);
  const { code } = await a.betrete();
  await b.betrete({ code }); await a.n("gast");
  const start = Date.now();
  a.roh(Buffer.concat(Array.from({ length: 330 }, (_, i) => rahmen(1, JSON.stringify({ v: 1, typ: "sende", wert: i })))));
  for (let i = 0; i < 230; i++) assert.equal((await b.n("nachricht")).wert, i);
  assert.ok(Date.now() - start < 900, "Schub nicht sofort: " + (Date.now() - start));
  for (let i = 230; i < 330; i++) assert.equal((await b.n("nachricht")).wert, i);
  assert.ok(Date.now() - start > 1000, "keine Bremse: " + (Date.now() - start));
});

// ───────────── Räume ─────────────

test("Raum: Code, Gäste in Beitrittsreihenfolge, kleinster freier Platz, Profil, Zuschauen, Gehen", async (t) => {
  const d = await dienst(t);
  const a = await gast(t, d), b = await gast(t, d), c = await gast(t, d);
  const ra = await a.betrete({ profil: { speisekarte: [["name", "Anna"]] } });
  assert.match(ra.code, new RegExp("^[" + CODE_ZEICHEN + "]{4}$"));
  assert.equal(ra.neu, true);
  assert.equal(ra.ich, kennungAus(ra.marke));
  assert.deepEqual(ra.gaeste, [{ id: ra.ich, platz: 1, profil: { speisekarte: [["name", "Anna"]] }, zuschauen: false }]);
  const rb = await b.betrete({ code: ra.code, profil: 2 });
  assert.equal(rb.neu, false);
  assert.deepEqual(rb.gaeste.map((g) => [g.id, g.platz]), [[ra.ich, 1], [rb.ich, 2]]);
  assert.deepEqual((await a.n("gast")).gast, { id: rb.ich, platz: 2, profil: 2, zuschauen: false });
  const rc = await c.betrete({ code: ra.code, zuschauen: true });
  assert.equal(rc.gaeste[2].platz, 3);
  await a.n("gast"); await b.n("gast");
  b.sende({ typ: "profil", profil: "neu" });
  assert.equal((await a.n("gast")).gast.profil, "neu"); await c.n("gast");
  b.sende({ typ: "profil", profil: "neu" });   // nichts Neues → niemand hört etwas
  b.sende({ typ: "zuschauen", zuschauen: true });
  assert.equal((await a.n("gast")).gast.zuschauen, true); await c.n("gast");
  a.weg();
  assert.deepEqual(await b.n("ging"), { v: 1, typ: "ging", id: ra.ich });
  const e = await gast(t, d);
  assert.equal((await e.betrete({ code: ra.code })).gaeste.at(-1).platz, 1, "der freie Platz 1");
});

test("Bereiche sind getrennt; ein unbekannter Code öffnet einen Raum mit diesem Code", async (t) => {
  const d = await dienst(t);
  const a = await gast(t, d), b = await gast(t, d);
  const r = await a.betrete({ bereich: "eins", code: "ABCD" });
  assert.equal(r.code, "ABCD"); assert.equal(r.neu, true);
  a.sende({ typ: "lege", nr: 1, paare: [["x", 1]] }); await a.n("quittung");
  const s = await b.betrete({ bereich: "zwei", code: "ABCD" });
  assert.equal(s.neu, true); assert.equal(s.gaeste.length, 1); assert.deepEqual(s.stand, []);
  a.sende({ typ: "sende", wert: 1 });
  await b.still();
});

test("neu: Zuschauer nie, erster Mitspieler eines nie beschriebenen Raums schon", async (t) => {
  const d = await dienst(t);
  const z = await gast(t, d), a = await gast(t, d), b = await gast(t, d);
  const rz = await z.betrete({ zuschauen: true });
  assert.equal(rz.neu, false);
  assert.equal((await a.betrete({ code: rz.code })).neu, true);
  assert.equal((await b.betrete({ code: rz.code })).neu, false);
});

test("Reihenfolge: alle Mitspieler sehen dieselbe Folge, der Schreiber bekommt seine Quittung darin", async (t) => {
  const d = await dienst(t);
  const gs = [];
  let code = "";
  for (let i = 0; i < 4; i++) { const g = await gast(t, d); const r = await g.betrete({ code }); code = r.code; g.ich = r.ich; g.stand = new Map(r.stand); gs.push(g); }
  for (let i = 0; i < 4; i++) for (let k = i + 1; k < 4; k++) await gs[i].n("gast");
  for (let r = 1; r <= 40; r++) for (const g of gs) g.sende({ typ: "lege", nr: r, paare: [["s" + (r % 3), g.ich + r], ["t", g.ich + r]] });
  for (const g of gs) {
    let eigene = 0;
    for (let i = 0; i < 160; i++) {
      const n = await g.n();
      if (n.typ === "quittung") { assert.equal(n.nr, ++eigene); assert.equal(n.ok, true); g.stand.set("s" + (n.nr % 3), g.ich + n.nr); g.stand.set("t", g.ich + n.nr); }
      else { assert.equal(n.typ, "zustand"); for (const [k, v] of n.paare) g.stand.set(k, v); }
    }
  }
  const s = await gast(t, d), soll = new Map((await s.betrete({ code })).stand);
  for (const g of gs) assert.deepEqual(new Map([...g.stand].sort()), new Map([...soll].sort()));
});

test("Zustand: lege, entferne, ersetze und „wenn frei“ (genau einer gewinnt)", async (t) => {
  const d = await dienst(t);
  const a = await gast(t, d), b = await gast(t, d);
  const ra = await a.betrete(); const rb = await b.betrete({ code: ra.code }); await a.n("gast");
  a.sende({ typ: "lege", nr: 1, paare: [["a", 1], ["b", [null, true, "ß"]]] });
  assert.deepEqual(await a.n(), { v: 1, typ: "quittung", nr: 1, ok: true });
  assert.deepEqual(await b.n(), { v: 1, typ: "zustand", von: ra.ich, paare: [["a", 1], ["b", [null, true, "ß"]]] });
  b.sende({ typ: "entferne", nr: 1, schluessel: "a" });
  assert.deepEqual(await a.n(), { v: 1, typ: "zustand", von: rb.ich, paare: [], weg: ["a"] });
  await b.n("quittung");
  b.sende({ typ: "lege", nr: 2, paare: [["d", 1]], weg: ["b", "gibt es nicht"] });
  assert.deepEqual(await a.n(), { v: 1, typ: "zustand", von: rb.ich, paare: [["d", 1]], weg: ["b"] });
  await b.n("quittung");
  a.sende({ typ: "lege", nr: 2, paare: [["c", 3]], ersetze: true });
  assert.deepEqual(await b.n(), { v: 1, typ: "zustand", von: ra.ich, paare: [["c", 3]], ersetze: true });
  await a.n("quittung");
  a.sende({ typ: "frei", nr: 3, schluessel: "platz", wert: "a" });
  assert.equal((await a.n("quittung")).ok, true); await b.n("zustand");
  b.sende({ typ: "frei", nr: 3, schluessel: "platz", wert: "b" });
  assert.equal((await b.n("quittung")).ok, false);
  await a.still();
  const c = await gast(t, d);
  assert.deepEqual((await c.betrete({ code: ra.code })).stand, [["c", 3], ["platz", "a"]]);
});

test("Zuschauer: Nachrichten ja, Zustand nein – das setzt der Dienst durch", async (t) => {
  const d = await dienst(t);
  const a = await gast(t, d), z = await gast(t, d);
  const ra = await a.betrete(); const rz = await z.betrete({ code: ra.code, zuschauen: true }); await a.n("gast");
  z.sende({ typ: "lege", nr: 1, paare: [["x", 1]] }); assert.equal((await z.n("quittung")).ok, false);
  z.sende({ typ: "frei", nr: 2, schluessel: "x", wert: 1 }); assert.equal((await z.n("quittung")).ok, false);
  z.sende({ typ: "entferne", nr: 3, schluessel: "x" }); assert.equal((await z.n("quittung")).ok, false);
  z.sende({ typ: "lege", nr: 4, paare: [], ersetze: true }); assert.equal((await z.n("quittung")).ok, false);
  z.sende({ typ: "sende", wert: "Prost" });
  assert.deepEqual(await a.n(), { v: 1, typ: "nachricht", von: rz.ich, wert: "Prost" });
  z.sende({ typ: "lege", nr: 5, paare: [["x", "x".repeat(20000)]] });
  assert.equal(await z.schluss(), 1009, "Zuschauer dürfen auch nichts Großes schicken");
});

// ───────────── Grenzen und Missbrauch ─────────────

test("Werte: nur was die Vorratskammer kennt, in Normalform", () => {
  assert.deepEqual(wert([1, "a", null, true, { speisekarte: [["k", { speisekarte: [] }]] }]), [1, "a", null, true, { speisekarte: [["k", { speisekarte: [] }]] }]);
  assert.equal(wert("\ud800x"), "\ufffdx");
  for (const x of [{}, { a: 1 }, { speisekarte: 1 }, { speisekarte: [["a"]] }, { speisekarte: [[1, 2]] }, { speisekarte: [], mehr: 1 }, { sorte: "x" }, JSON.parse('{"__proto__":[]}'), JSON.parse("1e999"), undefined])
    assert.throws(() => wert(x), undefined, JSON.stringify(x));
  let tief = 1; for (let i = 0; i < 100; i++) tief = { speisekarte: [["a", tief]] };
  wert(tief);
  for (let i = 0; i < 400; i++) tief = [tief];
  assert.throws(() => wert(tief));
});

test("Unsinn fliegt heraus, der Dienst läuft weiter", async (t) => {
  const d = await dienst(t);
  const r0 = await gast(t, d), { code } = await r0.betrete();
  const vor = [
    { typ: "sende", wert: 1 }, { typ: "betrete" }, { typ: "betrete", bereich: "Groß", code: "", profil: null, zuschauen: false },
    { typ: "betrete", bereich: "test", code: "ABC0", profil: null, zuschauen: false }, { typ: "betrete", bereich: "test", code: "", profil: null, zuschauen: 1 },
    { typ: "betrete", bereich: "test", code: "", profil: "x".repeat(1100), zuschauen: false }, { typ: "betrete", bereich: "test", code, profil: null, zuschauen: false, marke: "kurz" },
  ];
  for (const n of vor) { const g = await gast(t, d); g.sende(n); assert.equal(await g.schluss(), 1008, JSON.stringify(n).slice(0, 90)); }
  const nach = [
    { typ: "betrete", bereich: "test", code: "", profil: null, zuschauen: false }, { typ: "quatsch" }, { typ: "sende" }, { typ: "sende", wert: { a: 1 } }, { typ: "sende", wert: "x".repeat(17000) },
    { typ: "lege", nr: 0, paare: [] }, { typ: "lege", nr: 1, paare: {} }, { typ: "lege", nr: 1, paare: [["a"]] }, { typ: "lege", nr: 1.5, paare: [] }, { typ: "lege", nr: 1, paare: [["a", 1]], weg: ["a"] }, { typ: "lege", nr: 1, paare: [], weg: [1] }, { typ: "entferne", nr: 1 },
    { typ: "frei", nr: 1, schluessel: 5, wert: 1 }, { typ: "zuschauen", zuschauen: "ja" }, { typ: "profil", profil: "x".repeat(2000) },
    { typ: "lege", nr: 1, paare: Array.from({ length: 2001 }, (_, i) => ["k" + i, 1]) },
  ];
  for (const n of nach) { const g = await gast(t, d); await g.betrete(); g.sende(n); assert.equal(await g.schluss(), 1008, JSON.stringify(n).slice(0, 90)); }
  const g = await gast(t, d); await g.betrete();
  g.roh(rahmen(1, '{"v":1,"typ":"sende","wert":' + "[".repeat(8000) + "]".repeat(8000) + "}"));
  assert.equal(await g.schluss(), 1008);
  r0.sende({ typ: "lege", nr: 1, paare: [["ok", 1]] });
  let q; do { q = await r0.n(); } while (q.typ !== "quittung");
  assert.equal(q.ok, true);
});

test("Zustand: 256 KiB passen genau, mehr nicht; 2000 Schlüssel; abgelehnt wird mit Quittung", async (t) => {
  const d = await dienst(t);
  const a = await gast(t, d); await a.betrete();
  const voll = "x".repeat(GRENZEN.zustandBytes - 2 - 3);   // "k" + Anführungszeichen
  a.sende({ typ: "lege", nr: 1, paare: [["k", voll]] }); assert.equal((await a.n("quittung")).ok, true);
  assert.equal(d.tisch.bytes, GRENZEN.zustandBytes);
  a.sende({ typ: "lege", nr: 2, paare: [["l", 1]] }); assert.equal((await a.n("quittung")).ok, false);
  a.sende({ typ: "entferne", nr: 3, schluessel: "k" }); assert.equal((await a.n("quittung")).ok, true);
  assert.equal(d.tisch.bytes, 0);
  a.sende({ typ: "lege", nr: 4, paare: Array.from({ length: 2000 }, (_, i) => ["k" + i, 1]) }); assert.equal((await a.n("quittung")).ok, true);
  a.sende({ typ: "lege", nr: 5, paare: [["mehr", 1]] }); assert.equal((await a.n("quittung")).ok, false);
  a.sende({ typ: "lege", nr: 6, paare: [["mehr", 1]], ersetze: true }); assert.equal((await a.n("quittung")).ok, true);
  a.sende({ typ: "lege", nr: 7, paare: [["__proto__", 1], ["constructor", 2]] }); assert.equal((await a.n("quittung")).ok, true);
});

test("32 Gäste, dann „voll“; Grenzen für Verbindungen, Räume, Raten und Speicher", async (t) => {
  const d = await dienst(t, { stammtischJeIp: 40 });
  const erster = await gast(t, d), { code } = await erster.betrete();
  for (let i = 0; i < 31; i++) { const g = await gast(t, d); await g.betrete({ code }); }
  const zuviel = await gast(t, d);
  zuviel.sende({ typ: "betrete", bereich: "test", code, profil: null, zuschauen: true });
  assert.deepEqual(await zuviel.n(), { v: 1, typ: "abgelehnt", grund: "voll" });
  assert.equal(await zuviel.schluss(), 1013);
  const andere = [];
  for (let i = 0; i < 12; i++) andere.push(await gast(t, d));
  assert.ok(andere.filter((g) => g.status === 429).length >= 4);
  assert.equal((await gast(t, d, { kopf: { "X-Real-IP": "9.9.9.9" } })).status, 101, "andere Adresse");

  const e = await dienst(t, { stammtischVerbindungen: 2, stammtischRaeume: 1 });
  const x = await gast(t, e), y = await gast(t, e);
  assert.equal((await gast(t, e)).status, 503);
  await x.betrete();
  y.sende({ typ: "betrete", bereich: "test", code: "", profil: null, zuschauen: false });
  assert.equal((await y.n("abgelehnt")).grund, "ueberlastet");

  const f = await dienst(t, { rateTischBetreten: 2, rateTischVerbinden: 4 });
  const gs = []; for (let i = 0; i < 4; i++) gs.push(await gast(t, f));
  await gs[0].betrete({ code: "AAAA" }); await gs[1].betrete({ code: "AAAB" });
  gs[2].sende({ typ: "betrete", bereich: "test", code: "AAAC", profil: null, zuschauen: false });
  assert.equal((await gs[2].n("abgelehnt")).grund, "ueberlastet");
  assert.equal((await gast(t, f)).status, 429);

  const s = await dienst(t, { stammtischJeIpBytes: 1000 });
  const p = await gast(t, s); await p.betrete();
  p.sende({ typ: "lege", nr: 1, paare: [["a", "x".repeat(900)]] }); assert.equal((await p.n("quittung")).ok, true);
  p.sende({ typ: "lege", nr: 2, paare: [["b", "x".repeat(900)]] }); assert.equal((await p.n("quittung")).ok, false);
});

test("Adressen: IPv6 zählt je /64", () => {
  assert.equal(adresse("1.2.3.4"), "1.2.3.4");
  assert.equal(adresse("::ffff:1.2.3.4"), "1.2.3.4");
  assert.equal(adresse("2001:db8:0:1::5"), adresse("2001:DB8::1:ffff:0:0:7"));
  assert.notEqual(adresse("2001:db8:0:1::5"), adresse("2001:db8:0:2::5"));
  assert.equal(adresse("::1"), "0:0:0:0::/64");
});

test("Wer nichts betritt, wer schweigt und wer nicht liest, wird getrennt", async (t) => {
  const d = await dienst(t, { stammtischFristMs: 80, stammtischPulsMs: 50 });
  const a = await gast(t, d);
  assert.equal(await a.schluss(), 1008);
  const b = await gast(t, d), { code } = await b.betrete();
  const c = await gast(t, d); c.stumm = true; await c.betrete({ code }); await b.n("gast");
  assert.equal((await b.n("ging")).typ, "ging");   // c antwortet auf kein Ping
  assert.ok(b.pulse > 0 && b.pings > 0);
  assert.equal(b.zu, false);
  const e = await dienst(t, { stammtischStauBytes: 100_000, stammtischBytesJeS: 100e6 });
  const s = await gast(t, e), l = await gast(t, e);
  const r = await s.betrete(); await l.betrete({ code: r.code }); await s.n("gast");
  l.s.pause();
  for (let i = 1; i <= 60; i++) s.sende({ typ: "lege", nr: i, paare: [["k", String(i % 10).repeat(200000)]] });
  let n; do { n = await s.rahmenHer(60000); } while (n.n.typ !== "ging");
});

// ───────────── Rückkehr ─────────────

test("Rückkehr: gleiche Kennung, gleicher Platz, bestätigte Schreibvorgänge zählen einmal", async (t) => {
  const d = await dienst(t);
  const a = await gast(t, d), b = await gast(t, d);
  const ra = await a.betrete(); const rb = await b.betrete({ code: ra.code }); await a.n("gast");
  a.sende({ typ: "lege", nr: 1, paare: [["x", 1]] }); await a.n("quittung"); await b.n("zustand");
  a.weg(); await b.n("ging");
  b.sende({ typ: "lege", nr: 1, paare: [["x", 2]] }); await b.n("quittung");
  const a2 = await gast(t, d);
  const r2 = await a2.betrete({ code: ra.code, marke: ra.marke, platz: 1 });
  assert.equal(r2.ich, ra.ich); assert.equal(r2.bestaetigt, 1); assert.equal(r2.neu, false);
  assert.deepEqual(r2.gaeste.map((g) => [g.id, g.platz]), [[rb.ich, 2], [ra.ich, 1]]);
  a2.sende({ typ: "lege", nr: 1, paare: [["x", 1]] });
  assert.equal((await a2.n("quittung")).ok, true);
  assert.equal((await b.n()).typ, "gast"); await b.still();
  assert.deepEqual((await (await gast(t, d)).betrete({ code: ra.code })).stand, [["x", 2]]);
});

test("Rückkehr, solange die alte Leitung noch steht: abgelöst statt doppelt", async (t) => {
  const d = await dienst(t);
  const a = await gast(t, d), b = await gast(t, d);
  const ra = await a.betrete(); await b.betrete({ code: ra.code }); await a.n("gast");
  const a2 = await gast(t, d);
  const r = await a2.betrete({ code: ra.code, marke: ra.marke, platz: 1, profil: "wieder da" });
  assert.equal(r.gaeste.length, 2);
  assert.equal(await a.schluss(), 4000);
  assert.equal((await b.n("gast")).gast.profil, "wieder da");
  await b.still();
});

test("Neustart des Dienstes: der erste Rückkehrer stellt den Raum wieder her, der zweite findet ihn vor", async (t) => {
  const d = await dienst(t);
  const a = await gast(t, d), b = await gast(t, d);
  const ra = await a.betrete(); const rb = await b.betrete({ code: ra.code }); await a.n("gast");
  a.sende({ typ: "lege", nr: 1, paare: [["x", { speisekarte: [["n", 1]] }]] }); await a.n("quittung"); await b.n("zustand");
  const port = d.port;
  await d.ende();
  assert.equal(await b.schluss(), 1001);
  const d2 = await dienst(t, {}, { port });
  const b2 = await gast(t, d2), a2 = await gast(t, d2);
  b2.sende({ typ: "betrete", bereich: "test", code: ra.code, profil: 1, zuschauen: false, marke: rb.marke, platz: 2 });
  a2.sende({ typ: "betrete", bereich: "test", code: ra.code, profil: 1, zuschauen: false, marke: ra.marke, platz: 1 });
  await b2.n("unbekannt"); await a2.n("unbekannt");
  const w = await b2.betrete({ code: ra.code, marke: rb.marke, platz: 2, stand: [["x", { speisekarte: [["n", 1]] }]] });
  assert.equal(w.ich, rb.ich); assert.equal(w.gaeste[0].platz, 2); assert.equal(w.neu, false); assert.equal(w.bestaetigt, 0);
  const v = await a2.betrete({ code: ra.code, marke: ra.marke, platz: 1, stand: [["x", "veraltet"]] });
  assert.deepEqual(v.stand, [["x", { speisekarte: [["n", 1]] }]]);
  assert.deepEqual(v.gaeste.map((g) => g.platz), [2, 1]);
});

test("Leere Räume leben fünf Minuten, dann sind sie weg", async (t) => {
  const uhr = { t: Date.parse("2026-10-23T12:00:00Z") };
  const d = await dienst(t, {}, { uhr });
  const a = await gast(t, d), ra = await a.betrete();
  a.sende({ typ: "lege", nr: 1, paare: [["x", 1]] }); await a.n("quittung");
  a.weg(); await schlaf(30);
  uhr.t += 4 * 60_000; d.tisch.puls();
  const b = await gast(t, d);
  assert.deepEqual((await b.betrete({ code: ra.code })).stand, [["x", 1]]);
  b.weg(); await schlaf(30);
  uhr.t += 5 * 60_000; d.tisch.puls();
  assert.equal(d.tisch.raeume.size, 0); assert.equal(d.tisch.bytes, 0);
});

test("Das Protokoll verrät weder Codes noch Inhalte", async (t) => {
  const d = await dienst(t);
  const a = await gast(t, d), r = await a.betrete({ profil: "geheim" });
  a.sende({ typ: "quatsch" }); await a.schluss();
  assert.ok(!d.logs.join("\n").includes(r.code) && !d.logs.join("\n").includes("geheim"));
});

const wurzel = path.join(import.meta.dirname, "..", "..");
test("nginx.conf und Dockerfile passen zum Dienst", { skip: !fs.existsSync(path.join(wurzel, "nginx.conf")) && "nginx.conf fehlt" }, () => {
  const ort = fs.readFileSync(path.join(wurzel, "nginx.conf"), "utf8").split("location = /api/stammtisch {")[1].split("\n        }\n")[0];
  for (const z of ["X-Forwarded-Host      $http_host", "Origin                $http_origin", "X-Real-IP             $remote_addr", "proxy_buffering         off", "limit_conn stammtisch_offen"]) assert.ok(ort.includes(z), z);
  const kopie = /^COPY (.+) \.\/$/m.exec(fs.readFileSync(path.join(wurzel, "durchreiche", "Dockerfile"), "utf8"))[1].split(" ");
  assert.deepEqual(kopie.sort(), fs.readdirSync(path.join(wurzel, "durchreiche")).filter((x) => x.endsWith(".mjs")).sort());
});
