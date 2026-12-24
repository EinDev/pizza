// Herd im Browser (Paket H6, HERD.md §7.2): Kern laden, Lauf vorbereiten, Vorschaufenster mit Canvas, Render-Worker.
//
// Threads: Programm-Worker (js/worker.js: Interpreter oder Wasm-Programm + kern.wasm) ──Bildpakete (MessagePort,
// übertragene ArrayBuffer)──▶ Render-Worker (js/herd/render-worker.js: Glut-Wasm, OffscreenCanvas, requestAnimationFrame)
// ──nächster Takt samt Eingabe (Herd-Puffer, SAB/Atomics)──▶ Programm-Worker. Die Seite vermittelt nur beim Aufbau: Sie
// kompiliert kern.wasm einmal (WebAssembly.Module für jeden Lauf), legt Port und Puffer an, öffnet das Fenster bei
// herd/fenster, überträgt das Canvas und reicht Eingaben weiter. Rückfall ohne OffscreenCanvas/rAF im Worker: dieselbe Glut
// (js/herd/zeichner.js) im Hauptthread. Kein WebGPU und kein WebGL2 → Meldung, das Programm bekommt „geschlossen“.

import { erstelleFingerpaar, erstelleTouchSteuerung, fuellendesFeld } from "./herd-touch.js";

const KEIN_KONTEXT = "Dieser Browser kann weder WebGPU noch WebGL2 – der Herd braucht eines davon.";
const PUFFER_BYTES = 16 + 8192;
const HERD_KLASSEN = ["Herd", "Teil", "Form", "Bildchen", "Modell"];
const V1_KOMPONENTEN = ["Rechteck", "Kreis", "Text", "Bild", "Koerper", "Licht", "Kamera", "Bewegung", "Animation", "Partikel"];

let kernVersprechen = null, schemaVersprechen = null, skriptVersprechen = null, schemaGeladen = null;

/** site/js/herd/schema.json (einmal; null, wenn nicht ladbar). Quelle für Editor und Herd-Erkennung (HERD.md §3.3). */
export function ladeHerdSchema() {
  if (!schemaVersprechen) {
    schemaVersprechen = fetch("js/herd/schema.json")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((s) => { if (!s) schemaVersprechen = null; else schemaGeladen = s; return s; });
  }
  return schemaVersprechen;
}

/** Nutzt das Programm den Herd? Wie der Interpreter (pruefeHerd): `neu Herd/Form/Bildchen/<Komponente>(…)` oder ein statischer
 *  Zugriff `Form.…`/`Herd.…` – per AST, damit Wörter in Texten/Kommentaren (z. B. „Text“) nicht zählen. Ohne Interpreter:
 *  ein strenger regulärer Ausdruck. Ein Fehlalarm kostet nur das Laden von kern.wasm (und einen asynchronen Start). */
export function nutztHerd(code, schema = schemaGeladen) {
  const src = String(code || "");
  const namen = new Set(HERD_KLASSEN.concat(schema && Array.isArray(schema.komponenten) ? schema.komponenten.map((k) => k.name) : V1_KOMPONENTEN));
  if (!/\b(?:Herd|Form|Bildchen|Modell)\s*\.|\bneu\s+[A-ZÄÖÜ]/.test(src)) return false;
  const PL = typeof window !== "undefined" ? window.PizzaLang : null;
  if (PL && typeof PL.parse === "function") {
    let p = null;
    try { p = PL.parse(src); } catch (e) { p = null; }
    if (p && !p.ok) return false;                    // Syntaxfehler: der Lauf endet vor dem ersten Herd-Aufruf
    if (p && p.ast) {
      const stapel = [p.ast];
      let n = 0;
      while (stapel.length) {
        const x = stapel.pop();
        if (!x || typeof x !== "object") continue;
        if (++n > 2000000) return true;
        if (Array.isArray(x)) { for (const y of x) if (y && typeof y === "object") stapel.push(y); continue; }
        if (x.k === "Neu" && x.typ && namen.has(x.typ.name)) return true;
        if ((x.k === "MCall" || x.k === "Mem") && x.obj && x.obj.k === "Name" && (x.obj.n === "Form" || x.obj.n === "Herd" || x.obj.n === "Bildchen" || x.obj.n === "Modell")) return true;
        for (const k in x) { const v = x[k]; if (v && typeof v === "object") stapel.push(v); }
      }
      return false;
    }
  }
  return new RegExp("\\bneu\\s+(?:" + [...namen].join("|") + ")\\s*\\(|\\b(?:Form|Herd|Bildchen|Modell)\\s*\\.").test(src);
}

/** kern.wasm einmal je Seite kompilieren (WebAssembly.Module geht an jeden Lauf-Worker). */
export function ladeHerdKern() {
  if (!kernVersprechen) {
    kernVersprechen = (async () => {
      const r = await fetch("js/herd/kern.wasm");
      if (!r.ok) throw new Error("kern.wasm: HTTP " + r.status);
      if (typeof WebAssembly.compileStreaming === "function" && /application\/wasm/.test(r.headers.get("content-type") || "")) {
        return WebAssembly.compileStreaming(r);
      }
      return WebAssembly.compile(await r.arrayBuffer());
    })().catch((e) => { kernVersprechen = null; throw e; });
  }
  return kernVersprechen;
}

/** Bereitet einen Herd-Lauf vor: { extra: {herdKern, herdPort, herdPuffer} (für ausfuehrung.starte), kontext } oder null. */
export async function herdLaufVorbereiten(code) {
  const schema = await ladeHerdSchema();
  if (!nutztHerd(code, schema)) return null;
  let kern = null;
  try { kern = await ladeHerdKern(); } catch (e) { kern = null; }   // fehlt er, meldet der Lauf HOST (wie nativ)
  if (!kern) return { extra: {}, kontext: null };
  const kanal = new MessageChannel();
  const puffer = new SharedArrayBuffer(PUFFER_BYTES);
  // E2E (window.__herdManuell): Takte kommen aus .ereignisse statt vom Zeichner, herd/bild-Ereignisse gehen an die Seite (Hashes)
  const manuell = typeof window !== "undefined" && window.__herdManuell === true;
  // Messlauf (window.__herdMessung, e2e 15 / Nutzer in der Konsole): der Zeichner meldet je rAF Bildabstand, Takte, Wartezeit
  const messung = typeof window !== "undefined" && window.__herdMessung === true;
  const springen = /"Leertaste"/.test(code);   // Touch-Steuerung mit Sprungknopf
  const extra = { herdKern: kern, herdPort: kanal.port1, herdPuffer: puffer };
  if (manuell) extra.herdBilderMelden = true;
  return { extra, kontext: { port: kanal.port2, puffer, manuell, messung, springen } };
}

/** Schreibt einen Takt in den Herd-Puffer (nur E2E im Modus __herdManuell; sonst ist der Zeichner der einzige Schreiber). */
function schreibeTakt(puffer, ereignis) {
  const c = new Int32Array(puffer, 0, 4);
  const bytes = new TextEncoder().encode(JSON.stringify(ereignis));
  new Uint8Array(puffer, 16).set(bytes);
  Atomics.store(c, 2, bytes.length);
  Atomics.add(c, 0, 1);
  Atomics.notify(c, 0);
}

function setzeGeschlossen(puffer) {
  if (!puffer) return;
  const c = new Int32Array(puffer, 0, 4);
  Atomics.store(c, 1, 1);
  Atomics.notify(c, 0);
}

function ladeSkript(src) {
  return new Promise((ok, fehler) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => ok();
    s.onerror = () => fehler(new Error(src + " lädt nicht"));
    document.head.appendChild(s);
  });
}
function ladeZeichnerSkripte() {
  if (!skriptVersprechen) {
    skriptVersprechen = ladeSkript("js/herd/glut.js").then(() => ladeSkript("js/herd/zeichner.js")).catch((e) => { skriptVersprechen = null; throw e; });
  }
  return skriptVersprechen;
}

/** Kann der Browser überhaupt WebGPU oder WebGL2? (nur für die Meldung nach einem Fehlschlag) */
async function grafikDa() {
  try { if (navigator.gpu && (await navigator.gpu.requestAdapter())) return true; } catch (e) { /* weiter */ }
  try { return !!document.createElement("canvas").getContext("webgl2"); } catch (e) { return false; }
}

/** Handy oder Tablet (Finger statt Maus): Sparstufe der Glut, Canvas nur so groß wie das Spielfeld, Touch-Steuerung. */
export function istTouchGeraet() {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches;
}
const SPAR_DICHTE = 2;   // höchstens 2 Gerätepixel je CSS-Pixel (feiner sieht man auf dem Handy nicht, kostet aber doppelt)

/** Tastenname nach K-110 (wie js/theke/theke.js tastenName); null = nicht senden. Anders als die Theke meldet der Herd die
 *  Modifikatoren Umschalt, Strg und Alt als eigene Tasten (SPEC §18.3: Spiele rennen mit Umschalt). */
const TASTEN_DEUTSCH = { " ": "Leertaste", Spacebar: "Leertaste", ArrowLeft: "Links", ArrowRight: "Rechts", ArrowUp: "Hoch",
  ArrowDown: "Runter", Backspace: "Rücktaste", Delete: "Entfernen", Home: "Pos1", End: "Ende", PageUp: "BildHoch", PageDown: "BildRunter",
  Shift: "Umschalt", Control: "Strg", Alt: "Alt" };
const MODIFIKATOREN = new Set(["AltGraph", "Meta", "CapsLock", "NumLock", "ScrollLock", "Fn", "FnLock",
  "Hyper", "Super", "Symbol", "SymbolLock", "OS", "Dead", "Unidentified"]);
export function herdTastenName(e) {
  if (!e || typeof e.key !== "string" || e.key === "" || e.isComposing || e.keyCode === 229 || MODIFIKATOREN.has(e.key)) return null;
  return Object.prototype.hasOwnProperty.call(TASTEN_DEUTSCH, e.key) ? TASTEN_DEUTSCH[e.key] : e.key;
}

/**
 * Herd-Anzeige im Vorschaufenster.
 * @param {{ vorschau, vollbild?: boolean, beiMeldung?: (text: string) => void, status?: boolean }} o
 */
export function erstelleHerdAnzeige({ vorschau, vollbild = false, beiMeldung = null, status = true }) {
  let kontext = null;          // { port, puffer } des laufenden Laufs
  let r = null;                // aktueller Renderer
  let portDa = null;           // Promise<MessagePort>: Port ist (wieder) bei der Seite
  let feld = { breite: 640, hoehe: 360 };
  let basis = null;          // angegebenes Spielfeld bei fuellen: ja, sonst null
  let nr = 0;
  let fangWunsch = false;      // Programm will die Maus fangen (herd.mausFangen) – der nächste Klick ins Bild fängt sie

  function holePort(port) { portDa = Promise.resolve(port); }

  function stoppeRenderer() {
    const alt = r;
    r = null;
    if (!alt) return;
    alt.aus = true;
    gibMausFrei(alt.canvas);
    if (alt.beobachter) alt.beobachter.disconnect();
    if (alt.touch) alt.touch.entferne();
    for (const [el, typ, fn] of alt.hoerer) el.removeEventListener(typ, fn);
    if (alt.worker) {
      // Port kommt mit „gestoppt“ zurück; bis dahin wartet ein neues Fenster
      let fertig;
      portDa = new Promise((ok) => { fertig = ok; });
      const w = alt.worker;
      const t = setTimeout(() => { w.terminate(); fertig(null); }, 2000);
      w.onmessage = (m) => {
        if (m.data && (m.data.typ === "gestoppt" || m.data.port)) { clearTimeout(t); w.terminate(); fertig(m.data.port || null); }
      };
      w.postMessage({ typ: "stopp" });
    } else if (alt.zeichner) {
      alt.zeichner.stopp();
    }
  }

  /** Mausfang lösen, falls dieses Canvas ihn hält. */
  function gibMausFrei(canvas) {
    try { if (canvas && document.pointerLockElement === canvas) document.exitPointerLock(); } catch (e) { /* egal */ }
  }

  /** Mausfang anfordern (nur aus einer Nutzergeste): Rohbewegung ohne Beschleunigung, wo der Browser das kann. */
  function fangeMaus(canvas) {
    const einfach = () => { try { const q = canvas.requestPointerLock(); if (q && typeof q.catch === "function") q.catch(() => {}); } catch (e) { /* nächster Klick */ } };
    try {
      const p = canvas.requestPointerLock({ unadjustedMovement: true });
      if (p && typeof p.catch === "function") p.catch((e) => { if (!e || e.name !== "SecurityError") einfach(); });
    } catch (e) { einfach(); }
  }

  function zeigeHinweis(inhalt, text) {
    inhalt.textContent = "";
    const p = document.createElement("p");
    p.className = "vorschau-hinweis";
    p.dataset.testid = "herd-hinweis";
    p.textContent = text;
    inhalt.appendChild(p);
  }

  function melde(rr, n) {
    if (!n || rr.aus) return;
    if (n.typ === "bereit") {
      rr.schnittstelle = n.schnittstelle;
      if (rr.statusEl) { rr.statusEl.dataset.schnittstelle = n.schnittstelle; rr.statusEl.textContent = n.schnittstelle; }
      rr.canvas.dataset.bereit = "1";
      rr.canvas.dataset.schnittstelle = n.schnittstelle;
    } else if (n.typ === "statistik") {
      if (rr.statusEl) {
        rr.statusEl.textContent = n.schnittstelle + " · " + n.fps + " fps · " + n.drawCalls + " Draw-Call" + (n.drawCalls === 1 ? "" : "s") + " · " +
          n.instanzen.toLocaleString("de-DE") + " Instanzen" + (n.texturen === undefined ? "" : " · " + n.texturen + " Texturen");
      }
      rr.canvas.dataset.bild = String(n.bild);
    } else if (n.typ === "fehler") {
      fehlschlag(rr, n);
    }
  }

  async function fehlschlag(rr, n) {
    if (rr.aus) return;
    // Anlegen im Worker gescheitert → derselbe Lauf im Hauptthread (frisches Canvas: das alte gehört dem Worker)
    if (rr.worker && (n.art === "kein-raf" || n.art === "kein-kontext") && n.port) {
      rr.worker.terminate();
      rr.worker = null;
      holePort(n.port);
      const inhalt = rr.inhalt;
      r = null;
      rr.aus = true;
      for (const [el, typ, fn] of rr.hoerer) el.removeEventListener(typ, fn);
      if (rr.beobachter) rr.beobachter.disconnect();
      if (rr.touch) rr.touch.entferne();
      starteRenderer(inhalt, { hauptthread: true });
      return;
    }
    const text = n.art === "kein-kontext" && !(await grafikDa()) ? KEIN_KONTEXT : (n.art === "kein-kontext" ? "Der Herd konnte nicht starten: " + n.text : n.text);
    stoppeRenderer();
    if (kontext) setzeGeschlossen(kontext.puffer);
    zeigeHinweis(rr.inhalt, text);
    if (beiMeldung) beiMeldung(text);
  }

  /** Gerätepixel des Canvas (HiDPI scharf). */
  function geraetePixel(canvas, eintrag, sparsam) {
    if (sparsam) {
      const d = Math.min(window.devicePixelRatio || 1, SPAR_DICHTE);
      return [Math.round(canvas.clientWidth * d), Math.round(canvas.clientHeight * d)];
    }
    if (eintrag && eintrag.devicePixelContentBoxSize && eintrag.devicePixelContentBoxSize[0]) {
      const s = eintrag.devicePixelContentBoxSize[0];
      return [s.inlineSize, s.blockSize];
    }
    const d = window.devicePixelRatio || 1;
    return [Math.round(canvas.clientWidth * d), Math.round(canvas.clientHeight * d)];
  }

  /** Spielfeld-Koordinaten (seitentreu eingepasst wie die Glut). */
  function spielfeld(canvas, e) {
    const b = canvas.getBoundingClientRect();
    const s = Math.min(b.width / feld.breite, b.height / feld.hoehe) || 1;
    const ox = (b.width - feld.breite * s) / 2, oy = (b.height - feld.hoehe * s) / 2;
    return [(e.clientX - b.left - ox) / s, (e.clientY - b.top - oy) / s];
  }

  async function starteRenderer(inhalt, { hauptthread = false } = {}) {
    const meinNr = nr;
    const port = await portDa;
    if (meinNr !== nr || !kontext) return;
    if (!port) { zeigeHinweis(inhalt, "Der Herd ist ausgefallen (Bildkanal verloren)."); setzeGeschlossen(kontext.puffer); return; }
    inhalt.textContent = "";
    const canvas = document.createElement("canvas");
    canvas.className = "herd-canvas";
    canvas.dataset.testid = "herd-canvas";
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", "Herd-Spielfeld");
    // Handy: das Canvas ist nur so groß wie das eingepasste Spielfeld (leere Ränder kosten sonst Speicher und Rechenzeit)
    const sparsam = istTouchGeraet() && !kontext.manuell;
    inhalt.classList.toggle("herd-spar", sparsam && !basis);
    canvas.style.setProperty("--herd-seiten", String(feld.breite / feld.hoehe));
    inhalt.appendChild(canvas);
    let statusEl = null;
    if (status && !vollbild) {
      statusEl = document.createElement("div");
      statusEl.className = "herd-status";
      statusEl.dataset.testid = "herd-status";
      inhalt.appendChild(statusEl);
    }
    const rr = { canvas, inhalt, statusEl, hoerer: [], aus: false, worker: null, zeichner: null, beobachter: null, schnittstelle: null, touch: null, sende: null };
    r = rr;
    const [b, h] = geraetePixel(canvas, null, sparsam);
    const sende = (ereignis) => {
      if (rr.aus) return;
      if (rr.worker) rr.worker.postMessage({ typ: "eingabe", ereignis });
      else if (rr.zeichner) rr.zeichner.eingabe(ereignis);
    };
    rr.sende = sende;
    zeigeTouch();
    // fuellen: ja – das Spielfeld wächst mit dem Canvas; das Programm erfährt es im nächsten Takt
    const fuelle = (pb, ph) => {
      if (!basis || !(pb > 0 && ph > 0)) return;
      feld = fuellendesFeld(basis, pb, ph);
      sende({ typ: "feld", breite: feld.breite, hoehe: feld.hoehe });
    };
    const hoere = (el, typ, fn, opt) => { el.addEventListener(typ, fn, opt); rr.hoerer.push([el, typ, fn]); };

    // Eingabe nur bei Fokus (Canvas fokussierbar); ohne Wiederholungen; Fokusverlust = alles losgelassen. Losgelassen wird
    // nach physischer Taste (e.code → Name beim Drücken, wie nativ): Umschalt los vor „W“ lässt sonst „W“ hängen.
    const gedrueckt = new Map();
    const gefangen = () => document.pointerLockElement === canvas;
    let freiSeit = -1;         // Zeitpunkt, zu dem der Mausfang zuletzt endete (Esc, das ihn löst, geht nicht ans Programm)
    hoere(canvas, "keydown", (e) => {
      const n = herdTastenName(e);
      if (n === null) return;
      if (n === "Escape" && (gefangen() || (freiSeit >= 0 && performance.now() - freiSeit < 250))) return;   // Esc gibt die Maus frei
      if (n !== "Tab" && n !== "Escape") e.preventDefault();   // Seite nicht scrollen; Tab/Esc bleiben für die Bedienung
      if (e.repeat) return;
      if (e.code) gedrueckt.set(e.code, n);
      sende({ typ: "taste", name: n, unten: true });
    });
    hoere(canvas, "keyup", (e) => {
      const n = (e.code && gedrueckt.get(e.code)) || herdTastenName(e);
      if (e.code) gedrueckt.delete(e.code);
      if (n !== null && n !== undefined) sende({ typ: "taste", name: n, unten: false });
    });
    hoere(canvas, "blur", () => { gedrueckt.clear(); finger.los(); gibMausFrei(canvas); sende({ typ: "loslassen" }); });
    // Finger: der erste ist die linke Maustaste, zwei zusammen das Mausrad (K-210)
    const finger = erstelleFingerpaar();
    const beruehrt = (was, e) => {
      const t = finger.finger(was, e.pointerId, e.clientX, e.clientY);
      if (t.art === "nichts") return;
      if (t.art === "abbruch") { sende({ typ: "loslassen" }); return; }
      const [x, y] = gefangen() ? [] : spielfeld(canvas, t.x === undefined ? e : { clientX: t.x, clientY: t.y });   // gefangen: Mauslage bleibt stehen
      if (t.art === "unten" || t.art === "hoch") sende({ typ: "knopf", bit: 1, unten: t.art === "unten", x, y });
      else if (t.art === "paar") sende({ typ: "knopf", bit: 1, unten: false, zurueck: true, x, y });
      else if (x !== undefined) sende({ typ: "maus", x, y });
      if (t.rad) sende({ typ: "rad", wert: t.rad });
    };
    const BIT = [1, 4, 2];   // PointerEvent.button 0 links, 1 Mitte, 2 rechts → 1, 4, 2 (SPEC §18.3)
    hoere(canvas, "pointerdown", (e) => {
      canvas.focus({ preventScroll: true });
      const bit = BIT[e.button] || 0;
      e.preventDefault();
      if (e.pointerType === "touch") {
        try { canvas.setPointerCapture(e.pointerId); } catch (x) { /* egal */ }
        beruehrt("unten", e);
        return;
      }
      if (gefangen()) { sende({ typ: "knopf", bit, unten: true }); return; }   // gefangen: Mauslage bleibt stehen
      // Mausfang (herd.mausFangen): nur aus einer Nutzergeste möglich – der Klick ins Bild fängt die Maus. Er kommt wie jeder
      // Klick an (mausGefangen() ist in diesem Takt noch nein); scheitert der Fang, bleibt Ziehen mit der Maus möglich.
      if (fangWunsch && e.pointerType === "mouse") fangeMaus(canvas);
      try { canvas.setPointerCapture(e.pointerId); } catch (x) { /* egal */ }
      const [x, y] = spielfeld(canvas, e);
      sende({ typ: "knopf", bit, unten: true, x, y });
    });
    hoere(canvas, "pointerup", (e) => {
      if (e.pointerType === "touch") { beruehrt("hoch", e); return; }
      const bit = BIT[e.button] || 0;
      if (gefangen()) { sende({ typ: "knopf", bit, unten: false }); return; }
      const [x, y] = spielfeld(canvas, e);
      sende({ typ: "knopf", bit, unten: false, x, y });
    });
    hoere(canvas, "pointercancel", (e) => { if (e.pointerType === "touch") beruehrt("abbruch", e); else sende({ typ: "loslassen" }); });
    // Rohbewegung (movementX/Y, CSS-Pixel) immer – aus pointerrawupdate, wo es das gibt (Chrome, Edge): pointermove kommt
    // im Browser nur einmal je Bild (an requestAnimationFrame ausgerichtet, die Bewegung des ganzen Bildes in einem Ereignis)
    // und landet damit genau dann im Zeichner-Worker, wenn der dort zum selben Bildschirmtakt den nächsten Takt anfordert –
    // mal davor, mal danach. Die Takte bekamen so abwechselnd 0, 2 und 1 Bilder Bewegung: der Mausblick stockte und sprang
    // („wackelt hin und her“). pointerrawupdate kommt sofort mit jeder Bewegung der Maus (wie nativ DeviceEvent::MouseMotion),
    // die Summe je Takt ist gleichmäßig. Ohne pointerrawupdate bleibt pointermove; gezählt wird immer nur eine der beiden.
    const roh = "onpointerrawupdate" in canvas;
    const bewegt = (e) => { if (e.pointerType === "touch" && !finger.istMaus(e.pointerId)) return; if (e.movementX || e.movementY) sende({ typ: "bewegung", dx: e.movementX || 0, dy: e.movementY || 0 }); };
    if (roh) hoere(canvas, "pointerrawupdate", bewegt);
    hoere(canvas, "pointermove", (e) => {
      if (!roh) bewegt(e);
      if (e.pointerType === "touch") { beruehrt("bewegt", e); return; }
      if (gefangen()) return;   // die Mauslage nur ohne Fang (gefangen steht der Zeiger still)
      const [x, y] = spielfeld(canvas, e);
      sende({ typ: "maus", x, y });
    });
    hoere(canvas, "wheel", (e) => {
      // Rad in Rasten (positiv = zum Nutzer hin/nach unten): Pixel ≈ 100 je Raste, Zeilen 3, Seiten 1
      const r = e.deltaMode === 1 ? e.deltaY / 3 : e.deltaMode === 2 ? e.deltaY : e.deltaY / 100;
      if (r) sende({ typ: "rad", wert: r });
      e.preventDefault();
    }, { passive: false });
    hoere(canvas, "contextmenu", (e) => e.preventDefault());
    hoere(document, "pointerlockchange", () => {
      const an = gefangen();
      if (!an) freiSeit = performance.now();
      sende({ typ: "gefangen", an });
    });

    // Seite verdeckt (anderer Reiter, andere App, Bildschirm aus): das Spiel hält an, der Ton mit ihm (klang.js)
    const pausiere = () => {
      const an = document.visibilityState === "hidden";
      if (rr.worker) rr.worker.postMessage({ typ: "pause", an });
      else if (rr.zeichner) rr.zeichner.pause(an);
    };
    hoere(document, "visibilitychange", pausiere);

    if (typeof ResizeObserver === "function") {
      rr.beobachter = new ResizeObserver((eintraege) => {
        if (rr.aus) return;
        const [nb, nh] = geraetePixel(canvas, eintraege[0], sparsam);
        if (rr.worker) rr.worker.postMessage({ typ: "groesse", breite: nb, hoehe: nh });
        else if (rr.zeichner) rr.zeichner.groesse(nb, nh);
        fuelle(nb, nh);
      });
      try { rr.beobachter.observe(canvas, { box: "device-pixel-content-box" }); } catch (e) { rr.beobachter.observe(canvas); }
    }

    const offscreen = !hauptthread && typeof canvas.transferControlToOffscreen === "function" && typeof Worker === "function";
    if (offscreen) {
      let w;
      try { w = new Worker("js/herd/render-worker.js"); } catch (e) { w = null; }
      if (w) {
        rr.worker = w;
        w.onmessage = (m) => melde(rr, m.data);
        w.onerror = (e) => { e.preventDefault && e.preventDefault(); melde(rr, { typ: "fehler", art: "zeichnen", text: "Der Herd ist ausgefallen: " + (e.message || "Fehler im Render-Worker") }); };
        const off = canvas.transferControlToOffscreen();
        portDa = null;
        w.postMessage({ typ: "start", canvas: off, puffer: kontext.puffer, port, breite: Math.max(1, b), hoehe: Math.max(1, h), manuell: !!kontext.manuell, messung: !!kontext.messung, sparsam }, [off, port]);
        fuelle(b, h);
        if (document.visibilityState === "hidden") pausiere();   // schon beim Öffnen verdeckt
        return;
      }
    }
    try { await ladeZeichnerSkripte(); } catch (e) { melde(rr, { typ: "fehler", art: "kein-kontext", text: e.message }); return; }
    if (rr.aus) return;
    rr.zeichner = await window.HerdZeichner.starte({
      canvas, puffer: kontext.puffer, port, breite: Math.max(1, b), hoehe: Math.max(1, h), wasmUrl: "js/herd/glut_bg.wasm", manuell: !!kontext.manuell, messung: !!kontext.messung, sparsam,
      melde: (n) => melde(rr, n),
    });
    if (rr.aus) { rr.zeichner.stopp(); return; }
    fuelle(b, h);
    if (document.visibilityState === "hidden") pausiere();
  }

  /** Programme mit Mausfang (Ich-Perspektive) bekommen auf Touch-Geräten Laufknüppel und Umsehen per Wischen. */
  function zeigeTouch() {
    if (!r || r.aus || r.touch || !fangWunsch || !r.sende || !istTouchGeraet()) return;
    r.touch = erstelleTouchSteuerung({ inhalt: r.inhalt, sende: r.sende, springen: !!(kontext && kontext.springen) });
  }

  function oeffne(info) {
    const titel = info.titel ? String(info.titel) : "Herd";
    const warOffen = vorschau.offen && r;
    const angabe = { breite: Number(info.breite) || 640, hoehe: Number(info.hoehe) || 360 };
    basis = info.fuellen === true ? angabe : null;
    if (!basis || !warOffen) feld = angabe;
    const inhalt = vorschau.herd({ titel, breite: feld.breite, hoehe: feld.hoehe });
    if (warOffen) return;
    nr++;
    starteRenderer(inhalt).then(() => {
      if (r && r.canvas && !vollbild) r.canvas.focus({ preventScroll: true });
      else if (r && r.canvas && vollbild) r.canvas.focus({ preventScroll: true });
    });
  }

  return {
    /** Neuer Lauf (oder null: kein Herd). Räumt einen alten Lauf auf. */
    lauf(k) {
      this.beenden();
      kontext = k;
      fangWunsch = false;
      if (k) holePort(k.port);
      if (k && k.manuell) window.__herdTakt = (ev) => { if (kontext === k) schreibeTakt(k.puffer, ev); };
    },
    /** Ereignis typ "herd" vom Programm-Worker (fenster | schliesse | mausfang). */
    ereignis(ev) {
      if (!ev || !kontext) return;
      if (ev.art === "mausfang") {
        fangWunsch = ev.an === true;
        if (fangWunsch) zeigeTouch();
        else if (r) {
          gibMausFrei(r.canvas);
          if (r.touch) { r.touch.entferne(); r.touch = null; }
        }
      } else if (ev.art === "fenster") oeffne(ev);
      else if (ev.art === "schliesse") { nr++; stoppeRenderer(); vorschau.beenden(); }
    },
    /** Nutzer schließt das Fenster (X): Programm bekommt „geschlossen“. */
    nutzerSchliesst() {
      if (!kontext) return;
      setzeGeschlossen(kontext.puffer);
      nr++;
      stoppeRenderer();
    },
    /** Lauf vorbei/abgebrochen. */
    beenden() {
      nr++;
      stoppeRenderer();
      if (kontext) { try { kontext.port.close(); } catch (e) { /* egal */ } }
      kontext = null;
      portDa = null;
    },
    get aktiv() { return !!kontext; },
    get renderer() { return r; },
  };
}
