// Stammtisch (SPEC §19): Ringpuffer Seite → Worker (js/worker.js, tischBruecke) und die Verbindung mit Wiederholung, Stille, Rückstau.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { erstelleRing, erstelleStammtisch, stammtischAdresse, KOPF } from "../src/stammtisch.js";

const schlaf = (ms) => new Promise((r) => setTimeout(r, ms));
const WORKER = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../site/js/worker.js"), "utf8");
/** Lesende Seite aus worker.js, mit eigener Puffergröße. */
function leser(groesse) {
  const gesendet = [];
  const quelle = WORKER.slice(WORKER.indexOf("function tischBruecke()"), WORKER.indexOf("/* ---------- Herd"));
  const ctx = { SharedArrayBuffer, Atomics, Int32Array, Uint8Array, DataView, TextDecoder, JSON, sende: (n) => gesendet.push(n), flush() {} };
  vm.runInNewContext(quelle.replace("256 * 1024", String(groesse)) + "\nself_ = tischBruecke();", ctx);
  return { ...ctx.self_, gesendet };
}

assert.equal(stammtischAdresse(new URL("https://pizza.example/a/?x=1#app=abc")), "wss://pizza.example/a/api/stammtisch");
assert.equal(stammtischAdresse(new URL("http://localhost:8080/")), "ws://localhost:8080/api/stammtisch");

// Ring: gewürfelte Längen (auch weit über der Puffergröße), beide Seiten in beliebiger Folge – nichts verloren, Reihenfolge gleich
{
  const l = leser(64);
  assert.equal(l.lies(), null);
  assert.equal(l.tu("x"), true);
  const puffer = l.gesendet.shift().puffer;
  let geweckt = 0;
  const ring = erstelleRing(puffer, () => { geweckt++; });
  // kurz vor dem Überlauf der Zähler beginnen
  new Int32Array(puffer)[0] = new Int32Array(puffer)[1] = -128;
  const soll = [], ist = [];
  let a = 7;
  const zufall = (n) => { a = (a * 1103515245 + 12345) & 0x7fffffff; return a % n; };
  for (let i = 0; i < 600; i++) {
    if (zufall(2)) { const e = { i, t: "ä🍕x".repeat(zufall(4) ? zufall(6) : zufall(60)) }; soll.push(e); ring.schicke("dienst", JSON.stringify(e)); }
    else { const e = l.lies(); if (e) ist.push(e); }
    while (l.gesendet.length) { assert.equal(l.gesendet.shift().typ, "stammtisch-platz"); const vorher = geweckt; ring.platz(); assert.ok(geweckt > vorher, "nach neuem Platz wecken"); }
  }
  for (let still = 0; still < 3;) { const e = l.lies(); if (e) { ist.push(e); still = 0; } else still++; while (l.gesendet.length) { l.gesendet.shift(); ring.platz(); } }
  assert.deepEqual(JSON.parse(JSON.stringify(ist)), soll);
  assert.equal(ring.bytes, 0);
}

// Verbindung
class Falsch {
  static alle = [];
  constructor(adresse) { this.adresse = adresse; this.raus = []; this.bufferedAmount = 0; Falsch.alle.push(this); }
  send(t) { this.raus.push(JSON.parse(t)); }
  close(c) { this.zu = c; }
}
const zeiten = { ersterVersuch: 10, laengstePause: 40, versuche: 3, oeffnen: 500, stille: 120, stabil: 1000 };
function neu(extra = {}) {
  Falsch.alle = [];
  const l = leser(4096);
  l.tu("");
  const s = erstelleStammtisch({ puffer: l.gesendet.shift().puffer, wecke() {}, adresse: "ws://x/", WebSocket: Falsch, zeiten: { ...zeiten, ...extra } });
  const her = () => { const r = []; for (let e; (e = l.lies());) r.push(e.typ === "dienst" ? e.n : e.typ + e.nr); return JSON.parse(JSON.stringify(r)); };
  return { s, her, b: (o) => s.befehl(JSON.stringify(o)), ws: () => Falsch.alle[Falsch.alle.length - 1] };
}
{
  const { s, her, b, ws } = neu();
  b({ tu: "sende", nr: 1, n: { zu: "früh" } });
  b({ tu: "verbinde", nr: 1 });
  const w = ws();
  w.onopen();
  w.onmessage({ data: '{"typ":"puls"}' }); w.onmessage({ data: "kein json" }); w.onmessage({ data: '{"typ":"raum","code":"ABCD"}' });
  assert.deepEqual(her(), ["verbunden1", { typ: "raum", code: "ABCD" }]);
  b({ tu: "sende", nr: 1, n: { a: 1 } }); b({ tu: "sende", nr: 2, n: { a: 2 } });
  assert.deepEqual(w.raus, [{ a: 1 }]);
  w.onclose();
  b({ tu: "sende", nr: 1, n: { a: 3 } });
  assert.deepEqual(her(), ["getrennt1"]);
  await schlaf(25);
  assert.equal(Falsch.alle.length, 2, "neuer Versuch");
  // nach der ersten Verbindung wird nie aufgegeben
  for (let i = 0; i < 5; i++) { ws().onerror(); await schlaf(60); }
  assert.deepEqual(her(), []);
  ws().onopen();
  assert.deepEqual(her(), ["verbunden1"]);
  await schlaf(170);   // Stille
  assert.deepEqual(her()[0], "getrennt1");
  const n = Falsch.alle.length;
  b({ tu: "verbinde", nr: 2 });
  assert.equal(Falsch.alle.length, n + 1);
  ws().onopen();
  b({ tu: "trenne", nr: 1 });
  assert.equal(ws().zu, undefined, "alte Nummer gilt nicht");
  b({ tu: "sende", nr: 2, n: { letzte: 1 } });
  s.ende();
  assert.equal(ws().zu, 1000); assert.equal(ws().onclose, null);
  await schlaf(60);
  assert.equal(Falsch.alle.length, n + 1, "nach dem Ende kein Versuch mehr");
}
{
  const { her, b, ws } = neu();
  b({ tu: "verbinde", nr: 1 });
  for (let i = 0; i < 3; i++) { ws().onclose(); await schlaf(60); }
  assert.deepEqual(her(), ["fehlt1"]);
  assert.equal(Falsch.alle.length, 3);
}
// Hinaus gestaut → neu verbinden; das Programm liest nicht → Rest verwerfen, danach kommt der Raum neu
{
  const { s, her, b, ws } = neu();
  b({ tu: "verbinde", nr: 1 }); ws().onopen();
  ws().bufferedAmount = 9 * 1024 * 1024;
  b({ tu: "sende", nr: 1, n: {} });
  assert.deepEqual(her(), ["verbunden1", "getrennt1"]);
  await schlaf(25);
  ws().onopen();
  const gross = JSON.stringify({ typ: "zustand", t: "x".repeat(1024 * 1024) }), w = ws();
  for (let i = 0; i < 20 && w.onmessage; i++) w.onmessage({ data: gross });
  assert.equal(w.onmessage, null, "getrennt");
  const r = [];
  for (let i = 0; i < 3000 && r[r.length - 1] !== "getrennt1"; i++) { r.push(...her()); s.platz(); }
  assert.deepEqual(r.map((e) => e.typ || e), ["verbunden1", "zustand", "getrennt1"]);
  s.ende();
}
console.log("✓ Stammtisch: Ringpuffer, Verbindung, Wiederholung, Rückstau");
process.exit(0);
