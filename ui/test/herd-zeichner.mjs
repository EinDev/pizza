// Herd-Zeichner (site/js/herd/zeichner.js) in einem vm-Kontext mit virtueller Uhr: rAF im Bildschirmtakt, setTimeout,
// ein nachgebildeter Programm-Worker (liest den Takt aus dem Herd-Puffer, antwortet nach L ms mit einem Bildpaket) und eine
// Glut-Attrappe. Prüft die Gleichmäßigkeit (je Bildschirmbild genau ein neuer Takt, auch wenn der Bildschirm nicht genau mit
// 60,000 Hz läuft) und das Bildfach (SharedArrayBuffer: Pakete als Länge, Freigabe nach g.bild, Rückfall auf Übertragung).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { erstelleFingerpaar, fuellendesFeld, knueppelTasten } from "../src/herd-touch.js";

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "site", "js");
const QUELLE = fs.readFileSync(path.join(JS, "herd", "zeichner.js"), "utf8");
const KOPF = 16, FACH_KOPF = 16;

/** Ein Lauf: hz = Bildschirmtakt, zittern = ± ms je rAF, latenz = Programm-Worker je Takt, fach = Bildfach benutzen,
 *  pause = [von, bis] ms verdeckte Seite. */
async function lauf({ hz, zittern = 0, latenz = 2, sekunden = 60, fach = true, saat = 7, gpuMs = 0, pause = null }) {
  let jetzt = 0, seq = 0, r = saat;
  const zufall = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  const warteschlange = [];   // {t, n, fn}
  const plane = (t, fn) => { const e = { t, n: seq++, fn }; warteschlange.push(e); return e; };
  const periode = 1000 / hz;
  let naechsterVsync = periode, rafWartend = [], bildschirm = 0;
  const gezeigt = [];          // je Bildschirmbild: Takte des neu gezeigten Bildes (0 = keins)
  let neuInDiesemBild = 0, letzteNr = 0, bildAufrufe = 0;
  const vsync = () => {
    const t = naechsterVsync + (zufall() - 0.5) * 2 * zittern;
    naechsterVsync += periode;
    plane(Math.max(t, jetzt), () => {
      const l = rafWartend, vorher = bildAufrufe;
      rafWartend = [];
      for (const f of l) f(jetzt);
      if (++bildschirm > 30) gezeigt.push(bildAufrufe !== vorher ? neuInDiesemBild : 0);   // Anlauf nicht mitzählen
      vsync();
    });
  };
  vsync();
  const glut = {
    bild(p) { bildAufrufe++; const nr = (p[8] | (p[9] << 8) | (p[10] << 16) | (p[11] << 24)) >>> 0; neuInDiesemBild = nr - letzteNr; letzteNr = nr; if (fachBelegt) belegtBeimZeichnen.push(Atomics.load(fachBelegt, 0)); },
    statistik: () => [0, 0, 0, 0, 0, 0], schnittstelle: () => (gpuMs ? "WebGL2" : "Test"), adapter: () => "Test", msaa: () => 1, groesse() {}, free() {},
  };
  const belegtBeimZeichnen = [];
  // Grafik, die je Bild gpuMs braucht und eins nach dem anderen abarbeitet; rAF läuft ungebremst weiter (Firefox im Worker)
  let gpuFrei = 0, maxUnfertig = 0;
  const offen = [];
  const gl = {
    SYNC_STATUS: 1, UNSIGNALED: 2, SIGNALED: 3, SYNC_GPU_COMMANDS_COMPLETE: 4, flush() {}, deleteSync() {},
    fenceSync() { gpuFrei = Math.max(gpuFrei, jetzt) + gpuMs; offen.push(gpuFrei); maxUnfertig = Math.max(maxUnfertig, offen.filter((t) => t > jetzt).length); return { t: gpuFrei }; },
    getSyncParameter: (z) => (z.t <= jetzt ? 3 : 2),
  };
  const port = { onmessage: null };
  const ctx = {
    console, Math, JSON, Object, Array, Set, Map, Uint8Array, Int32Array, ArrayBuffer, SharedArrayBuffer, Atomics, TextEncoder, Promise, Error, isFinite,
    performance: { now: () => jetzt },
    requestAnimationFrame: (fn) => { rafWartend.push(fn); return rafWartend.length; },
    cancelAnimationFrame: (id) => { rafWartend[id - 1] = () => {}; },
    setTimeout: (fn, ms) => plane(jetzt + Math.max(0, ms || 0), fn),
    clearTimeout: (e) => { if (e) e.fn = () => {}; },
    wasm_bindgen: Object.assign(() => Promise.resolve(), { GlutWeb: { erzeuge: () => Promise.resolve(glut) } }),
  };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(QUELLE, ctx, { filename: "zeichner.js" });
  const puffer = new SharedArrayBuffer(KOPF + 8192);
  const ctrl = new Int32Array(puffer, 0, 4);
  const zeichner = await ctx.HerdZeichner.starte({ canvas: { width: 0, height: 0, getContext: () => gl }, puffer, port, breite: 320, hoehe: 180, wasmUrl: "x", melde: () => {} });

  // Programm-Worker: Takt lesen, nach `latenz` ms ein Paket (Bildnummer an Byte 8) ins Fach oder übertragen
  let bildnr = 0, gelesen = 0, fachSab = null, fachBelegt = null, fachDaten = null, ueberFach = 0, uebertragen = 0;
  const programm = () => {
    if (Atomics.load(ctrl, 0) === gelesen) return;
    gelesen = Atomics.load(ctrl, 0);
    const text = new TextDecoder().decode(new Uint8Array(puffer, KOPF, Atomics.load(ctrl, 2)).slice());
    const takt = JSON.parse(text);
    plane(jetzt + latenz * (0.5 + zufall()), () => {
      bildnr += takt.anzahl;
      const p = new Uint8Array(64);
      p[8] = bildnr & 255; p[9] = (bildnr >> 8) & 255; p[10] = (bildnr >> 16) & 255; p[11] = (bildnr >>> 24) & 255;
      if (fach && (!fachSab || Atomics.load(fachBelegt, 0) === 0)) {
        if (!fachSab) { fachSab = new SharedArrayBuffer(FACH_KOPF + 1024); fachBelegt = new Int32Array(fachSab, 0, 1); fachDaten = new Uint8Array(fachSab, FACH_KOPF); port.onmessage({ data: fachSab }); }
        fachDaten.set(p); Atomics.store(fachBelegt, 0, 1); ueberFach++;
        port.onmessage({ data: p.length });
      } else { uebertragen++; port.onmessage({ data: p.buffer }); }
    });
  };
  const ende = sekunden * 1000;
  const nummern = [];   // Bildnummer zu Beginn und Ende der Pause und eine Sekunde danach
  if (pause) {
    plane(pause[0], () => { zeichner.pause(true); plane(jetzt + 100, () => nummern.push(letzteNr)); });
    plane(pause[1], () => { nummern.push(letzteNr); zeichner.pause(false); plane(jetzt + 1000, () => nummern.push(letzteNr)); });
  }
  while (warteschlange.length) {
    warteschlange.sort((a, b) => a.t - b.t || a.n - b.n);
    const e = warteschlange.shift();
    if (e.t > ende) break;
    jetzt = e.t;
    e.fn(jetzt);
    programm();
  }
  const h = {};
  for (const z of gezeigt) h[z] = (h[z] || 0) + 1;
  return { haeufigkeit: h, ueberFach, uebertragen, belegtBeimZeichnen, maxUnfertig, bildAufrufe, nummern };
}

// fuellen: ja (K-212) – die Angabe bleibt ganz, eine Seite wächst; gleiche Fälle in host/src/herd_fenster.rs
{
  const f = (b, h) => { const r = fuellendesFeld({ breite: 360, hoehe: 640 }, b, h); return [r.breite, r.hoehe]; };
  assert.deepEqual(f(1080, 1920), [360, 640]);
  assert.deepEqual(f(1080, 2340), [360, 780]);
  assert.deepEqual(f(2340, 1080), [1387, 640]);
  assert.deepEqual(f(4000, 100), [4096, 640]);
}
// 60,000 Hz mit Zittern: immer genau ein Takt je Bild
{
  const r = await lauf({ hz: 60, zittern: 1 });
  assert.deepEqual(Object.keys(r.haeufigkeit), ["1"], "60 Hz: jedes Bild ein Takt " + JSON.stringify(r.haeufigkeit));
}
// 59,94 Hz (viele Bildschirme/Notebooks): der rAF wandert über die Taktgrenzen – höchstens die unvermeidlichen Doppeltakte
// (3600 Takte auf 3596 Bilder ≈ 4 je Minute), keine ausgefallenen Bilder mehr (vorher je Minute ≈ 40 × „0 Takte“ + 40 × „2“)
{
  const r = await lauf({ hz: 59.94, zittern: 0.5 });
  const h = r.haeufigkeit;
  assert.ok(!h[0] || h[0] <= 1, "59,94 Hz: kein Bild ohne neuen Takt " + JSON.stringify(h));
  assert.ok((h[2] || 0) <= 6, "59,94 Hz: nur die unvermeidlichen Doppeltakte " + JSON.stringify(h));
}
// 60,05 Hz: der Bildschirm ist schneller – höchstens die unvermeidlichen Wiederholungen, keine Doppeltakte
{
  const r = await lauf({ hz: 60.05, zittern: 0.5 });
  const h = r.haeufigkeit;
  assert.ok(!h[2], "60,05 Hz: keine Doppeltakte " + JSON.stringify(h));
  assert.ok((h[0] || 0) <= 5, "60,05 Hz: nur die unvermeidlichen Wiederholungen " + JSON.stringify(h));
}
// Bildfach: alle Pakete über das Fach (Programm schreibt nur in ein freies Fach), beim Zeichnen ist es belegt, danach frei
{
  const r = await lauf({ hz: 60, zittern: 1, sekunden: 5 });
  assert.equal(r.uebertragen, 0, "kein Paket musste übertragen werden");
  assert.ok(r.ueberFach > 250, "Pakete über das Fach: " + r.ueberFach);
  assert.ok(r.belegtBeimZeichnen.every((b) => b === 1), "g.bild liest das Fach, solange es belegt ist");
}
// Rückstau: braucht die Grafik 80 ms je Bild, dürfen sich die Bilder nicht stauen (Firefox bremst rAF im Worker nicht)
{
  const r = await lauf({ hz: 60, sekunden: 10, gpuMs: 80 });
  assert.ok(r.maxUnfertig <= 2, "höchstens 2 unfertige Bilder: " + r.maxUnfertig);
  assert.ok(r.bildAufrufe >= 110 && r.bildAufrufe <= 130, "so viele Bilder, wie die Grafik schafft: " + r.bildAufrufe);
  const s = await lauf({ hz: 60, zittern: 1, gpuMs: 6 });
  assert.deepEqual(Object.keys(s.haeufigkeit), ["1"], "schnelle Grafik: weiter jedes Bild ein Takt " + JSON.stringify(s.haeufigkeit));
}
// Verdeckte Seite (Chrome ruft rAF im Worker trotzdem weiter auf): kein Takt, kein Bild; danach im selben Takt weiter, nichts nachgeholt
{
  const { nummern: [a, b, c] } = await lauf({ hz: 60, zittern: 1, sekunden: 8, pause: [2000, 5000] });
  assert.ok(a > 110 && a === b, "in der Pause steht das Spiel: " + [a, b]);
  assert.ok(c - b >= 58 && c - b <= 62, "danach 60 Takte je Sekunde: " + (c - b));
}
// ohne Fach (übertragene ArrayBuffer) unverändert gleichmäßig
{
  const r = await lauf({ hz: 60, zittern: 1, sekunden: 5, fach: false });
  assert.deepEqual(Object.keys(r.haeufigkeit), ["1"]);
  assert.equal(r.ueberFach, 0);
}
// Laufknüppel der Touch-Steuerung → Tasten
{
  const t = (x, y) => [...knueppelTasten(x, y)].sort().join("+");
  assert.equal(t(0.1, -0.1), "", "kleine Auslenkung: nichts");
  assert.equal(t(0, -0.6), "w");
  assert.equal(t(0, -1), "Umschalt+w", "ganz nach vorn: Sprint");
  assert.equal(t(0, 1), "s", "rückwärts kein Sprint");
  assert.equal(t(0.6, -0.6), "d+w");
  assert.equal(t(-0.7, 0), "a");
}
// Zwei Finger ohne Handy-Steuerung = Mausrad (K-210); dieselben Fälle wie in host/src/herd_fenster.rs
{
  const p = erstelleFingerpaar(), nichts = { art: "nichts" };
  const nah = (t, soll) => { assert.equal(t.art, "rad"); assert.ok(Math.abs(t.rad - soll) < 1e-9, t.rad + " statt " + soll); return [t.x, t.y]; };
  assert.deepEqual(p.finger("unten", 7, 100, 100), { art: "unten" });
  assert.ok(p.istMaus(7));
  assert.deepEqual(p.finger("bewegt", 7, 110, 95), { art: "bewegt", dx: 10, dy: -5 });
  assert.deepEqual(p.finger("unten", 9, 210, 95), { art: "paar", x: 160, y: 95 });
  assert.ok(!p.istMaus(7) && !p.istMaus(9));
  assert.deepEqual(nah(p.finger("bewegt", 9, 231, 95), -2), [170.5, 95], "auseinander = vom Nutzer weg: 100 → 121 sind zwei Rasten");
  assert.deepEqual(p.finger("bewegt", 9, 231, 95), nichts, "steht still");
  const a = p.finger("bewegt", 7, 110, 195), b = p.finger("bewegt", 9, 231, 195);
  assert.ok(Math.abs(a.rad + b.rad) < 1e-9 && b.x === 170.5 && b.y === 195, "beide wandern: nur der Zeiger");
  assert.deepEqual(p.finger("unten", 3, 0, 0), nichts, "ein dritter zählt nicht");
  assert.deepEqual(p.finger("hoch", 9, 231, 195), nichts);
  assert.ok(Math.abs(p.finger("bewegt", 3, 0, 0.5).rad) < 0.1, "Fingerwechsel: der neue Abstand ist keine Bewegung");
  assert.deepEqual(p.finger("abbruch", 3, 0, 0), nichts);
  assert.deepEqual(p.finger("bewegt", 7, 0, 0), nichts, "der letzte zieht und klickt nicht mehr");
  assert.deepEqual(p.finger("hoch", 7, 0, 0), nichts);
  assert.deepEqual(p.finger("unten", 7, 5, 5), { art: "unten" });
  assert.deepEqual(p.finger("abbruch", 7, 5, 5), { art: "abbruch" });
  p.finger("unten", 7, 5, 5);
  p.los();
  assert.deepEqual(p.finger("hoch", 7, 5, 5), nichts);
  p.finger("unten", 1, 0, 0);
  p.finger("unten", 2, 1, 0);
  assert.equal(Math.abs(p.finger("bewegt", 2, 15, 0).rad), 0, "fast übereinander: kein Sprung");
}
// Sparstufe (Handys): Regler der 3D-Auflösung – fps(pixel) beschreibt das Gerät
{
  const ctx = { performance: { now: () => 0 } };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(QUELLE, ctx, { filename: "zeichner.js" });
  const regle = (fps, sekunden = 120) => {
    const g = ctx.HerdZeichner.erstelleRegler(), verlauf = [g.pixel];
    let wechselSpaet = 0;
    for (let s = 0; s < sekunden; s++) if (g.sekunde(fps(g.pixel))) { verlauf.push(Math.round(g.pixel)); if (s > 60) wechselSpaet++; }
    return { pixel: g.pixel, verlauf, wechselSpaet };
  };
  const start = ctx.HerdZeichner.erstelleRegler().pixel;
  const schnell = regle(() => 60);
  assert.equal(schnell.pixel, 1000000, "schnelles Handy: größte Stufe");
  const langsam = regle((p) => Math.min(60, 60 * 110000 / p));
  assert.ok(langsam.pixel < 0.7 * start && 60 * 110000 / langsam.pixel >= 45, "langsames Handy: kleiner, bis es flüssig ist " + langsam.verlauf);
  assert.ok(langsam.wechselSpaet === 0, "kein Hin und Her " + langsam.verlauf);
  const mittel = regle((p) => Math.min(60, 60 * 600000 / p));
  assert.ok(60 * 600000 / mittel.pixel >= 45 && mittel.wechselSpaet === 0, "mittleres Handy pendelt nicht " + mittel.verlauf);
  const lahm = regle(() => 3, 4);
  assert.ok(lahm.verlauf[1] <= start / 2, "sehr langsames Handy: schon nach zwei Sekunden halbiert " + lahm.verlauf);
  const prozessor = regle(() => 30);
  const voll = ctx.HerdZeichner.erstelleRegler();
  voll.beginneVoll(1200000);
  assert.equal(voll.pixel, 1200000, "ohne Stimmung: volle Auflösung");
  for (let s = 0; s < 30; s++) assert.ok(!voll.sekunde(60), "flüssig: bleibt voll");
  for (let s = 0; s < 60; s++) voll.sekunde(Math.round(Math.min(60, 60 * 400000 / voll.pixel)));
  assert.ok(voll.pixel < 540000 && voll.pixel > 90000, "ohne Stimmung: kleiner, wenn es ruckelt " + voll.pixel);
  assert.equal(prozessor.pixel, start, "30 fps unabhängig von der Auflösung: zurück auf den Start " + prozessor.verlauf);
}
console.log("herd-zeichner: Takt je Bild, Bildfach und Sparstufe ok");
