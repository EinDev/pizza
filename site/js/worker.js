/* pizza v3.1 – Ausführungs-Worker. Protokoll: ARCHITEKTUR.md §2, erweitert für WASM.md §4.
 * UI → Worker:
 *   { typ: "start", projekt: { dateien, hauptdatei, name }, args?, teiglinge?, vorbacker?, motor?: "auto"|"wasm"|"interpreter", pizzaiolo?: boolean }
 *   { typ: "start", code, … }     Ein-Datei-Abkürzung (App-Link, Tests)
 *       pizzaiolo: Ergebnis des einmaligen Fähigkeiten-Checks der Seite. Nur bei true wird
 *       pizzaiolo.js geladen – so entsteht kein 404 pro Lauf, wenn der Compiler fehlt.
 *       Projekte (PROJEKTE.md §3.6): Binärdateien und Teiglinge kommen als übertragene ArrayBuffer, vorbacker als
 *       WebAssembly.Module von teigling.wasm. Was ein Motor davon bekommt, entscheidet allein quelleFuer() unten.
 *   { typ: "kompiliere", projekt | code, teiglinge?, vorbacker? }
 *                                 → { typ: "pkarton", ok, daten?, kompilierMs?, fehler?, nichtUnterstuetzt?, grund? }
 *   { typ: "pruefe" }             → { typ: "faehigkeiten", interpreter, wasm, version?, grund? }   (lädt pizzaiolo.js genau einmal)
 * Worker → UI: Ereignisse einzeln oder gebündelt als { typ: "batch", ereignisse: [...] }.
 *   Zusätzlich: { typ: "motor", motor, grund?, kompilierMs? }; "ende" trägt laufMs und motor.
 * Küchenbrigade (THREADS §4.8, K-104 Punkt 12): "start" trägt koeche: "auto" | 1 | 2 | 4 | 8. Nutzt das Programm
 *   brigade (Gruppe kueche), legt der Worker VOR dem Lauf einen Köche-Pool an (Kinder-Worker, Pizzaiolo.kuechenPool) und
 *   behält ihn für weitere Läufe mit derselben Anzahl; „Abbrechen“ = terminate() beendet ihn mit. "ende" trägt dann
 *   koeche (tatsächlich genutzt, 1 ohne Köche/Interpreter) und poolWarm: true, solange der Pool lebt (die Seite darf
 *   diesen Worker für den nächsten Lauf wiederverwenden).
 * Regel (WASM.md §4): motor "wasm" fällt NIE auf den Interpreter zurück – stattdessen Fehler (Exit-Code 2).
 * Herd (HERD.md §7.2, Paket H6): "start" trägt bei Herd-Programmen herdKern (WebAssembly.Module von kern.wasm, einmal auf
 *   der Seite kompiliert), herdPort (MessagePort zum Render-Worker, übertragen) und herdPuffer (SharedArrayBuffer, Takt-Weg).
 *   Für Interpreter und Wasm-Motor gleich: optionen.herdKern, onHerd(art, daten), herdAnsicht, onUiWarte. Bildpakete gehen über
 *   den Port direkt an den Render-Worker (Bildfach im SharedArrayBuffer, sonst ArrayBuffer übertragen – herdBruecke unten);
 *   an die Seite gehen nur die Ereignisse herd/fenster und
 *   herd/schliesse (herd/bild nicht – das spart je Bild eine Nachricht an den Hauptthread). Takte wartet der Worker am
 *   Herd-Puffer ab (Layout: js/herd/zeichner.js) – der Render-Worker schreibt sie selbst, ohne Umweg über die Seite.
 * Klang (SPEC §18.8, K-153): "start" trägt bei Klang-Programmen klangKern (WebAssembly.Module von klang.wasm). Die Seite
 *   bekommt neben den klang-Ereignissen die PCM je Klang einmal ({typ:"klang-pcm"}) und – sobald Klang gespielt wurde – je
 *   Herd-Bild den Hörer ({typ:"klang-hoerer"}, Kamera aus dem Bildpaket); die Wiedergabe macht ui/src/klang.js (WebAudio).
 */
"use strict";

var PL = null;
try { importScripts("pizza.js"); PL = self.PizzaLang || null; } catch (e) { PL = null; }

var PZ = null, pzGeladen = false, pzFehler = "Wasm-Compiler (pizzaiolo.js) ist noch nicht verfügbar";
var pzBereit = null;

/** Lädt pizzaiolo.js höchstens einmal pro Worker; liefert Promise<Pizzaiolo|null>. */
function ladePizzaiolo() {
  if (pzBereit) return pzBereit;
  pzGeladen = true;
  if (!PL) { pzFehler = "Interpreter fehlt"; pzBereit = Promise.resolve(null); return pzBereit; }
  try {
    importScripts("pizzaiolo.js");
    PZ = self.Pizzaiolo || null;
    if (!PZ) pzFehler = "pizzaiolo.js definiert kein Pizzaiolo-Objekt";
    else if (typeof PZ.unterstuetzt === "function" && !PZ.unterstuetzt()) { pzFehler = "WebAssembly wird in diesem Browser nicht unterstützt"; PZ = null; }
    else {
      // Darf hier überhaupt Wasm kompiliert werden? (CSP ohne 'wasm-unsafe-eval' blockiert WebAssembly.Module)
      try { new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); }
      catch (e) { pzFehler = "WebAssembly ist durch die Sicherheitsrichtlinie der Seite blockiert"; PZ = null; }
    }
  } catch (e) {
    PZ = null;
    pzFehler = "Wasm-Compiler (pizzaiolo.js) ist noch nicht verfügbar";
  }
  var init = Promise.resolve();
  if (PZ) {
    try {
      if (typeof PZ.init === "function") init = Promise.resolve(PZ.init());
      else if (PZ.bereit && typeof PZ.bereit.then === "function") init = PZ.bereit;
    } catch (e) { init = Promise.reject(e); }
  }
  pzBereit = init.then(function () { return PZ; }, function (e) {
    pzFehler = "Wasm-Laufzeit konnte nicht geladen werden: " + (e && e.message ? e.message : String(e));
    PZ = null;
    return null;
  });
  return pzBereit;
}

/* ---------- Projekte (ARCHITEKTUR §2, PROJEKTE.md §3.6) ----------
 * EINZIGE Stelle des Workers, die entscheidet, was ein Motor als Quelle bekommt:
 *   - Motor kann Projekte (Interpreter: PizzaLang.projekt.lade aus PA1; Wasm: Pizzaiolo.projekte === true aus PA2) → das Projekt,
 *     auch wenn es nur eine .pizza-Datei hat: args und name aus pizza.json und die Kiste gelten dann ebenso (SPEC §2.1, §11.2), und
 *     datei bleibt trotzdem null (der Lader entscheidet das, SPEC §2.6);
 *   - sonst Ein-Datei-Stub bis PA1/PA2: der Text der Hauptdatei (Nebendateien, Bilder und pizza.json bleiben dann unbeachtet). */
function einDatei(p) {
  // genau eine .pizza-Datei, daneben höchstens die (beim Export erzeugte) pizza.json – das kann auch ein Motor ohne Projekte
  var pfade = p && p.dateien ? Object.keys(p.dateien).filter(function (k) { return k !== "pizza.json"; }) : [];
  return pfade.length === 1 && pfade[0] === p.hauptdatei && /\.pizza$/.test(pfade[0]) && typeof p.dateien[pfade[0]] === "string";
}
function interpreterKannProjekte() { return !!(PL && PL.projekt && typeof PL.projekt.lade === "function"); }
function wasmKannProjekte() { return !!(PZ && PZ.projekte === true); }
function quelleFuer(d, motor) {
  if (!d.projekt || typeof d.projekt !== "object") return String(d.code || "");
  var p = d.projekt;
  var kann = motor === "wasm" ? wasmKannProjekte() : interpreterKannProjekte();
  if (kann) return { dateien: p.dateien, hauptdatei: p.hauptdatei, name: p.name };
  var t = p.dateien && p.dateien[p.hauptdatei];
  return typeof t === "string" ? t : "";
}
/** Mehrdatei-Projekt, das nur der Interpreter vollständig kann → „Auto“ nimmt den Interpreter, „Wasm“ meldet es. */
function nurInterpreter(d) { return !!(d.projekt && !einDatei(d.projekt) && interpreterKannProjekte() && !wasmKannProjekte()); }
/** Alle .pizza-Texte (für Erkennungen wie brigade). */
function programmText(d) {
  if (!d.projekt || !d.projekt.dateien) return String(d.code || "");
  var t = [];
  for (var k in d.projekt.dateien) if (/\.pizza$/.test(k) && typeof d.projekt.dateien[k] === "string") t.push(d.projekt.dateien[k]);
  return t.join("\n");
}
/** Teiglinge/Vorbacker unverändert an beide Motoren (PD1/PD2/PA2 werten sie aus). */
function projektOptionen(d, opt) {
  if (d.teiglinge && typeof d.teiglinge === "object") opt.teiglinge = d.teiglinge;
  if (typeof WebAssembly !== "undefined" && d.vorbacker instanceof WebAssembly.Module) opt.vorbacker = d.vorbacker;
  return opt;
}

var puffer = [];
var BATCH = 200;
// Einzelne Ereignisse gehen sofort hinaus: Während das Programm rechnet, kann kein Timer den Rest nachreichen, und „Abbrechen“
// verwirft, was hier noch liegt. Gebündelt wird erst eine Flut (mehr als DIREKT Sendungen je FENSTER_MS).
var DIREKT = 50, FENSTER_MS = 16, fensterStart = -Infinity, gesendet = 0;
function flush() {
  if (!puffer.length) return;
  if (puffer.length === 1) self.postMessage(puffer[0]);
  else self.postMessage({ typ: "batch", ereignisse: puffer });
  puffer = [];
}
function sende(ereignis) {
  puffer.push(ereignis);
  var t = jetzt();
  if (t - fensterStart >= FENSTER_MS) { fensterStart = t; gesendet = 0; }
  if (gesendet < DIREKT) { gesendet++; flush(); return; }
  if (ereignis.typ === "vorrat-speichern" || ereignis.typ === "ablage-lege" || ereignis.typ === "link" || ereignis.typ === "panik" || ereignis.typ === "ende" || ereignis.typ === "fehler" || ereignis.typ === "motor" || ereignis.typ === "leeren" || puffer.length >= BATCH) flush();
}
function jetzt() { return (self.performance && performance.now) ? performance.now() : Date.now(); }
function meldung(e) { return e && e.message ? e.message : String(e); }

/* ---------- Interaktive Eingabe (EINGABE.md §3) ----------
 * Geteilter Puffer: Int32 [0] = Status (0 wartet, 1 Daten, 2 EOF, 3 Abbruch, 4 passt nicht), [1] = Länge in Bytes, ab Byte 8
 * UTF-8-Daten. Status 4 (Retry wie K-013, keine Kürzung): [1] = nötige Länge; der Worker legt einen passenden Puffer an, schickt
 * ihn als { typ: "antwort-puffer", puffer } und wartet darauf – die Seite schreibt dieselbe Antwort vollständig hinein. */
/** Wartet auf die Antwort der Seite; liefert den Text oder null (EOF/Abbruch). */
function warteAntwort(sab, dekoder) {
  var ctrl = new Int32Array(sab, 0, 2);
  while (Atomics.load(ctrl, 0) === 0) Atomics.wait(ctrl, 0, 0);
  var status = Atomics.load(ctrl, 0), n = Atomics.load(ctrl, 1);
  if (status === 4) {
    var gross = new SharedArrayBuffer(8 + n);
    self.postMessage({ typ: "antwort-puffer", puffer: gross });
    return warteAntwort(gross, dekoder);
  }
  return status === 1 ? dekoder.decode(new Uint8Array(sab, 8, n).slice()) : null;
}
function eingabeRueckruf(sab) {
  var ctrl = new Int32Array(sab, 0, 2);
  var dekoder = new TextDecoder("utf-8", { ignoreBOM: true });
  return function (anfrage) {
    Atomics.store(ctrl, 0, 0);
    Atomics.store(ctrl, 1, 0);
    sende({ typ: "eingabe-anfrage", prompt: anfrage && anfrage.prompt != null ? String(anfrage.prompt) : null, art: anfrage && anfrage.art === "zahl" ? "zahl" : "zeile" });
    flush();
    return warteAntwort(sab, dekoder); // null = EOF oder Abbruch
  };
}

/* ---------- Theke (THEKE.md §4): blockierend auf das nächste UI-Ereignis warten ----------
 * Gleicher Puffer wie bei der Eingabe (die beiden Wartezustände schließen sich aus). Status 1 = JSON-Ereignis, 2/3 = kein Ereignis. */
function uiWarteRueckruf(sab) {
  var ctrl = new Int32Array(sab, 0, 2);
  var dekoder = new TextDecoder();
  return function () {
    Atomics.store(ctrl, 0, 0);
    Atomics.store(ctrl, 1, 0);
    sende({ typ: "ui-warte" });
    flush();
    var text = warteAntwort(sab, dekoder);
    return text === null ? null : JSON.parse(text);
  };
}

/* ---------- Vorratskammer (K-081): Speichern auf der Seite, synchron ----------
 * Gleicher Puffer wie bei der Eingabe: Status 1 = gespeichert, 2 = gescheitert (→ LaufzeitAnanas im Programm). Ohne
 * SharedArrayBuffer kann der Worker nicht warten – dann bleibt nur die Meldung der Seite. */
function vorratRueckruf(sab) {
  var ctrl = sab ? new Int32Array(sab, 0, 2) : null;
  return function (name, eintraege) {
    if (ctrl) Atomics.store(ctrl, 0, 0);
    sende({ typ: "vorrat-speichern", name: name, eintraege: eintraege, antwort: ctrl !== null });
    if (!ctrl) return true;
    flush();
    while (Atomics.load(ctrl, 0) === 0) Atomics.wait(ctrl, 0, 0);
    return Atomics.load(ctrl, 0) !== 2;
  };
}

/* ---------- Zwischenablage (K-187): die Seite kopiert, der Worker wartet ----------
 * Gleicher Puffer: Status 1 = kopiert, sonst nein. Ohne SharedArrayBuffer erfährt der Worker das Ergebnis nicht → keine Option (nein). */
function ablageRueckruf(sab) {
  var ctrl = new Int32Array(sab, 0, 2);
  return function (text) {
    Atomics.store(ctrl, 0, 0);
    sende({ typ: "ablage-lege", text: text });
    flush();
    while (Atomics.load(ctrl, 0) === 0) Atomics.wait(ctrl, 0, 0);
    return Atomics.load(ctrl, 0) === 1;
  };
}

/* ---------- Stammtisch (SPEC §19): Befehle als Nachricht an die Seite, Ereignisse aus einem Ringpuffer ----------
 * Den Puffer legt der Worker beim ersten Befehl an (Aufbau: ui/src/stammtisch.js): Int32 [0] geschrieben, [1] gelesen, [2] = 1 die
 * Seite wartet auf Platz; ab Byte 16 je Ereignis vier Bytes Länge + JSON. Lesen wartet nie; ein großes Ereignis kommt in Stücken,
 * und nach jedem Stück weckt die Seite eine wartende Theke. */
function tischBruecke() {
  var KOPF = 16, GROESSE = 256 * 1024;
  var kopf = null, daten = null, dekoder = new TextDecoder("utf-8", { ignoreBOM: true });
  var laenge = new Uint8Array(4), teil = laenge, voll = 0;   // teil: gerade gelesenes Stück (Länge oder JSON)
  function stueck() {
    while (voll < teil.length) {
      var g = Atomics.load(kopf, 1), da = (Atomics.load(kopf, 0) - g) >>> 0;
      if (da === 0) return false;
      var ab = (g >>> 0) % daten.length, n = Math.min(da, teil.length - voll, daten.length - ab);
      teil.set(daten.subarray(ab, ab + n), voll);
      voll += n;
      Atomics.store(kopf, 1, (g + n) | 0);
      if (Atomics.compareExchange(kopf, 2, 1, 0) === 1) { sende({ typ: "stammtisch-platz" }); flush(); }
    }
    voll = 0;
    return true;
  }
  return {
    tu: function (befehl) {
      var n = { typ: "stammtisch-tu", befehl: befehl };
      if (kopf === null) {
        n.puffer = new SharedArrayBuffer(KOPF + GROESSE);
        kopf = new Int32Array(n.puffer, 0, 3); daten = new Uint8Array(n.puffer, KOPF);
      }
      sende(n);
      flush();
      return true;
    },
    lies: function () {
      if (kopf === null) return null;
      if (teil === laenge) {
        if (!stueck()) return null;
        teil = new Uint8Array(new DataView(laenge.buffer).getUint32(0, true));
      }
      if (!stueck()) return null;
      var t = dekoder.decode(teil);
      teil = laenge;
      return JSON.parse(t);
    }
  };
}

/* ---------- Herd (HERD.md §7.2): Takt-Weg über den Herd-Puffer, Bildpakete über den Port ----------
 * Puffer (Int32): [0] Folgenummer (Render-Worker zählt hoch), [1] geschlossen, [2] Länge, ab Byte 16 JSON-Takt.
 * Port → Render-Worker: SharedArrayBuffer (Bildfach, einmal je Fenster) · Zahl n (Paket = n Bytes im Fach) · ArrayBuffer
 * (Paket übertragen: zu groß fürs Fach oder Fach noch belegt). */
var FACH_KOPF = 16, FACH_MIN = 256 * 1024, FACH_MAX = 8 * 1024 * 1024;
function herdBruecke(d, klang) {
  var port = d.herdPort && typeof d.herdPort.postMessage === "function" ? d.herdPort : null;
  var sab = (typeof SharedArrayBuffer !== "undefined" && d.herdPuffer instanceof SharedArrayBuffer) ? d.herdPuffer : null;
  var ctrl = sab ? new Int32Array(sab, 0, 4) : null;
  var daten = sab ? new Uint8Array(sab, 16) : null;
  var dekoder = new TextDecoder();
  var taktKopie = new Uint8Array(daten ? daten.length : 0);   // je Takt wiederverwendet (TextDecoder liest keine SAB-Ansicht)
  var b = { aktiv: false, gelesen: ctrl ? Atomics.load(ctrl, 0) : 0 };
  // Bildfach (gleichmäßige Bilder): ein SharedArrayBuffer, den Programm- und Render-Worker sich teilen – je Bild kopiert der
  // Programm-Worker das Paket einmal aus dem Kern hinein und schickt nur die Länge; kein neuer ArrayBuffer je Bild.
  // Layout: Int32 [0] belegt (1 = Zeichner hat das Paket noch nicht gelesen), Daten ab Byte FACH_KOPF. Belegt nur der
  // Programm-Worker, frei gibt nur der Zeichner (nach g.bild). Ist das Fach belegt oder das Paket zu groß (erstes Bild mit
  // allen Ressourcen), geht das Paket wie bisher als übertragener ArrayBuffer.
  var fach = null, fachBelegt = null, fachDaten = null, fachGesendet = false;
  function insFach(bytes) {
    var n = bytes.length;
    if (typeof SharedArrayBuffer === "undefined" || n > FACH_MAX) return false;
    if (!fach || n > fachDaten.length) {
      var groesse = Math.min(FACH_MAX, Math.max(FACH_MIN, Math.ceil(n * 1.5 / 65536) * 65536));
      if (fach && Atomics.load(fachBelegt, 0) !== 0) return false;
      fach = new SharedArrayBuffer(FACH_KOPF + groesse);
      fachBelegt = new Int32Array(fach, 0, 1);
      fachDaten = new Uint8Array(fach, FACH_KOPF);
      fachGesendet = false;
    }
    if (Atomics.load(fachBelegt, 0) !== 0) return false;
    if (!fachGesendet) { port.postMessage(fach); fachGesendet = true; }
    fachDaten.set(bytes);
    Atomics.store(fachBelegt, 0, 1);
    port.postMessage(n);
    return true;
  }
  b.onHerd = port || ctrl ? function (art, info) {
    if (art === "fenster") {
      if (!b.aktiv && ctrl) Atomics.store(ctrl, 1, 0);   // (wieder) geöffnet: altes „geschlossen“ gilt nicht mehr
      b.aktiv = true;
      // neues Fenster = neuer Zeichner: Fach neu bekanntgeben, ein ungelesenes Paket des alten gilt nicht mehr
      if (fach) { fachGesendet = false; Atomics.store(fachBelegt, 0, 0); }
    } else if (art === "schliesse") {
      b.aktiv = false;
    } else if (art === "bild" && port && info && info.bytes && info.bytes.buffer) {
      // Klang (K-153): Hörer = Kamera dieses Bildes (nur wenn das Programm schon Klang gespielt hat)
      if (klang && klang.aktiv) { var h = klangHoerer(info.bytes); if (h) sende({ typ: "klang-hoerer", h: h }); }
      // info.bytes: Ansicht in den Kern-Speicher (optionen.herdAnsicht), gültig nur während dieses Aufrufs
      if (!insFach(info.bytes)) { var k = info.bytes.slice(); port.postMessage(k.buffer, [k.buffer]); }
    }
  } : undefined;
  /** Blockierend auf den nächsten Takt warten (null = kein Herd-Weg → Theke-Weg). */
  b.warte = function () {
    if (!ctrl || !b.aktiv) return undefined;
    flush();
    for (;;) {
      if (Atomics.load(ctrl, 1) !== 0) { b.aktiv = false; return { typ: "geschlossen" }; }
      var s = Atomics.load(ctrl, 0);
      if (s !== b.gelesen) {
        b.gelesen = s;
        var n = Math.min(Atomics.load(ctrl, 2), daten.length);
        taktKopie.set(daten.subarray(0, n));
        try { return JSON.parse(dekoder.decode(taktKopie.subarray(0, n))); } catch (e) { continue; }
      }
      Atomics.wait(ctrl, 0, s);
    }
  };
  return b;
}

/* ---------- Klang (SPEC §18.8, K-153): PCM einmal je Klang und Hörer je Bild an die Seite (ui/src/klang.js) ----------
 * onKlang kommt vor dem Ereignis (Interpreter und JS-Host): so liegt die PCM bei der Seite, bevor „spiele“ sie braucht. */
function klangBruecke() {
  var gesehen = Object.create(null);
  var b = { aktiv: false };
  b.onKlang = function (art, daten) {
    b.aktiv = true;
    if (art === "spiele" && daten && daten.bytes && !gesehen[daten.klang]) {
      gesehen[daten.klang] = true;
      sende({ typ: "klang-pcm", klang: daten.klang, bytes: daten.bytes, rate: daten.rate, kanaele: daten.kanaele });
    }
  };
  return b;
}
/** Hörer aus einem Bildpaket (SZENE = 10: ansicht_proj spaltenweise, kamera ab Byte 128) – wie ui/src/klang.js hoererAusPaket. */
function klangHoerer(bytes) {
  if (!bytes || bytes.byteLength < 32) return null;
  var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x31505a48) return null;
  var n = dv.getUint32(20, true), i = 32;
  for (var k = 0; k < n && i + 8 <= dv.byteLength; k++) {
    var art = dv.getUint32(i, true), len = dv.getUint32(i + 4, true), d = i + 8;
    if (art === 10 && d + 140 <= dv.byteLength) {
      var rx = dv.getFloat32(d, true), ry = dv.getFloat32(d + 16, true), rz = dv.getFloat32(d + 32, true);
      var l = Math.sqrt(rx * rx + ry * ry + rz * rz);
      if (l > 1e-9) { rx /= l; ry /= l; rz /= l; } else { rx = 1; ry = 0; rz = 0; }
      return { x: dv.getFloat32(d + 128, true), y: dv.getFloat32(d + 132, true), z: dv.getFloat32(d + 136, true), rx: rx, ry: ry, rz: rz };
    }
    i = d + ((len + 3) & ~3);
  }
  return null;
}

/* ---------- Küchenbrigade: Gruppe kueche erkennen, Köche-Pool vor dem Lauf ---------- */
/** Nutzt das Programm brigade? Wie der Compiler (frontend.js): Methodenaufruf/Zugriff namens brigade im AST. */
function nutztBrigade(code) {
  if (!/\bbrigade\b/.test(code)) return false;
  var p;
  try { p = PL && typeof PL.parse === "function" ? PL.parse(code) : null; } catch (e) { p = null; }
  if (!p || !p.ok || !p.ast) return /\.\s*brigade\b/.test(code);
  var stapel = [p.ast], gesehen = 0;
  while (stapel.length) {
    var n = stapel.pop();
    if (!n || typeof n !== "object") continue;
    if (++gesehen > 2000000) return true;
    if ((n.k === "MCall" || n.k === "Mem") && n.name === "brigade") return true;
    if (Array.isArray(n)) { for (var i = 0; i < n.length; i++) if (n[i] && typeof n[i] === "object") stapel.push(n[i]); }
    else for (var key in n) { var v = n[key]; if (v && typeof v === "object") stapel.push(v); }
  }
  return false;
}

function koecheWahl(k) {
  if (k === "auto" || k === undefined || k === null || k === "") return "auto";
  var z = Math.floor(Number(k));
  return isFinite(z) && z >= 1 ? Math.min(z, 64) : "auto";
}

// Pool dieses Lauf-Workers: { k, pool } – auch ein null-Ergebnis wird gemerkt (keine Isolation, Köche laden nicht),
// damit nicht jeder Lauf erneut bis zur Frist von kuechenPool wartet.
var kuechenStand = null;
function holePool(k) {
  if (kuechenStand && kuechenStand.k === k) return kuechenStand.versprechen;
  // nur dieser Worker beendet seine Pools – danach gilt der alte Stand nicht mehr; „Köche: 1“ gibt den Pool frei
  // (K-104/14: sonst meldete ende weiter poolWarm und die Seite hielte die alten Köche am Leben)
  if (kuechenStand && kuechenStand.pool) { try { kuechenStand.pool.beenden(); } catch (e) { /* egal */ } kuechenStand.pool = null; }
  if (!PZ || typeof PZ.kuechenPool !== "function" || k === 1) { kuechenStand = null; return Promise.resolve(null); }
  var stand = { k: k, pool: null, versprechen: null };
  var url;
  try { url = new URL("pizzaiolo/koch.js", self.location.href).href; } catch (e) { url = undefined; }
  stand.versprechen = Promise.resolve()
    .then(function () { return PZ.kuechenPool(k, url ? { url: url } : undefined); })
    .then(function (p) { stand.pool = p || null; return stand.pool; }, function () { return null; });
  kuechenStand = stand;
  return stand.versprechen;
}
function poolLebt() { return !!(kuechenStand && kuechenStand.pool); }

function wasmFehler(text, zeile, spalte) {
  sende({ typ: "motor", motor: "wasm", grund: text });
  sende({ typ: "fehler", code: "W-WASM", art: "wasm", text: text, datei: null, zeile: zeile == null ? null : zeile, spalte: spalte == null ? null : spalte });
  sende({ typ: "ende", exitCode: 2, schritte: 0, zeitMs: 0, laufMs: 0, motor: "wasm" });
}

function starte(d, pool, brigade) {
  if (!PL || typeof PL.run !== "function") {
    sende({ typ: "fehler", code: "INTERN", art: "intern", text: "Der Interpreter (js/pizza.js) konnte nicht geladen werden. Der Ofen ist kalt.", datei: null, zeile: null, spalte: null });
    sende({ typ: "ende", exitCode: 2, schritte: 0, zeitMs: 0 });
    return;
  }
  var motor = d.motor === "wasm" || d.motor === "interpreter" ? d.motor : "auto";
  var code = quelleFuer(d, "wasm");
  var nurIp = nurInterpreter(d);
  if (nurIp && motor === "auto") pzFehler = "Mehrdatei-Projekte kann der Wasm-Motor noch nicht";

  // Explizit Wasm: niemals stillschweigend Interpreter
  if (motor === "wasm") {
    if (!PZ) { wasmFehler("Wasm-Motor nicht verfügbar: " + pzFehler + ". Wähle „Auto“ oder „Interpreter“."); return; }
    if (nurIp) { wasmFehler("Mehrdatei-Projekte kann der Wasm-Motor noch nicht backen. Mit „Auto“ läuft es im Interpreter."); return; }
    if (typeof PZ.kompiliere === "function") {
      var k;
      try { k = PZ.kompiliere(code, {}); } catch (e) { wasmFehler("Wasm-Compiler ist abgestürzt: " + meldung(e)); return; }
      if (k && !k.ok && Array.isArray(k.nichtUnterstuetzt) && k.nichtUnterstuetzt.length) {
        var n = k.nichtUnterstuetzt;
        var liste = n.slice(0, 5).map(function (x) { return (x.zeile ? "Zeile " + x.zeile + ": " : "") + x.grund; }).join("; ");
        wasmFehler("Dieses Programm lässt sich noch nicht als Wasm backen – " + liste + (n.length > 5 ? " (und " + (n.length - 5) + " weitere)" : "") +
          ". Mit „Auto“ läuft es im Interpreter.", n[0].zeile, n[0].spalte);
        return;
      }
      // Syntaxfehler (k.fehler) meldet der Lauf selbst
    }
  }

  var endeGesehen = false, motorGesehen = false, ergebnis = null, t0 = jetzt();
  var klang = klangBruecke();
  var herd = herdBruecke(d, klang);
  var thekeWarte = (typeof SharedArrayBuffer !== "undefined" && d.eingabePuffer instanceof SharedArrayBuffer) ? uiWarteRueckruf(d.eingabePuffer) : undefined;
  var uiWarte = thekeWarte || herd.onHerd ? function () {
    var t = herd.warte();
    if (t !== undefined) return t;
    return thekeWarte ? thekeWarte() : null;
  } : undefined;
  var genutzterMotor = function () { return ergebnis && ergebnis.motor ? ergebnis.motor : (PZ && motor !== "interpreter" && !nurIp ? "wasm" : "interpreter"); };
  var tisch = thekeWarte ? tischBruecke() : null;
  var opt = projektOptionen(d, {
    args: Array.isArray(d.args) ? d.args : [],
    eingabe: Array.isArray(d.eingabe) ? d.eingabe.map(String) : undefined,
    // K-077: Saat kommt von der Seite (echte Saat oder „feste Saat 42“)
    zufallsSaat: typeof d.zufallsSaat === "number" ? d.zufallsSaat : undefined,
    // K-087/K-154: feste Wanduhr/Zeitzone nur für Tests (E2E: window.__laufUhr); sonst Systemzeit und -zeitzone
    echtzeit: typeof d.echtzeit === "number" ? d.echtzeit : undefined,
    zone: typeof d.zone === "number" ? d.zone : undefined,
    // K-080/K-081: Vorrat aus localStorage (von der Seite gelesen) und Rückschreiben über die Seite
    vorrat: d.vorrat && typeof d.vorrat === "object" ? d.vorrat : undefined,
    onVorrat: d.vorratAktiv ? vorratRueckruf(typeof SharedArrayBuffer !== "undefined" && d.eingabePuffer instanceof SharedArrayBuffer ? d.eingabePuffer : null) : undefined,
    onEingabe: (typeof SharedArrayBuffer !== "undefined" && d.eingabePuffer instanceof SharedArrayBuffer) ? eingabeRueckruf(d.eingabePuffer) : undefined,
    onZwischenablage: (typeof SharedArrayBuffer !== "undefined" && d.eingabePuffer instanceof SharedArrayBuffer) ? ablageRueckruf(d.eingabePuffer) : undefined,
    // pruefung/stammtisch eines Beispiels (E2E: window.__laufUhr) ersetzt den Dienst
    stammtischEreignisse: Array.isArray(d.stammtischEreignisse) ? d.stammtischEreignisse : undefined,
    onStammtisch: tisch ? tisch.tu : undefined,
    onStammtischLies: tisch ? tisch.lies : undefined,
    // Link (K-205 … K-207): Basis und Werte von der Seite; Link.setze sagt nur im App-Link zu (linkSetzbar) – das Ereignis link
    // ({ werte, ok: true }) trägt die neuen Werte zur Seite, der Worker wartet nicht
    link: d.link && typeof d.link === "object" ? d.link : undefined,
    onLink: d.linkSetzbar === true ? function () { return true; } : undefined,
    koeche: pool || undefined,
    onUiWarte: uiWarte,
    herdKern: typeof WebAssembly !== "undefined" && d.herdKern instanceof WebAssembly.Module ? d.herdKern : undefined,
    onHerd: herd.onHerd,
    herdAnsicht: true,   // daten.bytes als Ansicht in den Kern (keine Kopie je Bild); onHerd kopiert ins Bildfach
    klangKern: typeof WebAssembly !== "undefined" && d.klangKern instanceof WebAssembly.Module ? d.klangKern : undefined,
    onKlang: klang.onKlang,
    onEvent: function (ev) {
      if (!ev) return;
      if (ev.typ === "herd" && ev.art === "bild" && herd.onHerd && d.herdBilderMelden !== true) return;   // Bilder nur an den Render-Worker (E2E: herdBilderMelden)
      if (ev.typ === "motor") {
        motorGesehen = true;
        if (motor === "wasm" && ev.motor !== "wasm") { // Sicherheitsnetz gegen Fallback
          wasmFehler("Wasm-Motor hat auf den Interpreter umgeschaltet" + (ev.grund ? " (" + ev.grund + ")" : "") + " – abgebrochen.");
          throw new Error("__pizza_wasm_abbruch__");
        }
      }
      if (ev.typ === "ende") {
        endeGesehen = true;
        var m = ev.motor || (motor === "wasm" ? "wasm" : genutzterMotor());
        if (!motorGesehen) { motorGesehen = true; sende({ typ: "motor", motor: m, kompilierMs: ev.kompilierMs }); }
        ev = Object.assign({}, ev, { laufMs: jetzt() - t0, motor: m });
        ev = mitKoechen(ev, brigade);
      }
      sende(ev);
    },
  });
  try {
    if (PZ && typeof PZ.run === "function" && motor !== "interpreter" && !nurIp) {
      opt.motor = motor;
      ergebnis = PZ.run(code, opt);
    } else {
      motorGesehen = true;
      sende({ typ: "motor", motor: "interpreter", grund: motor === "interpreter" ? null : pzFehler });
      ergebnis = PL.run(quelleFuer(d, "interpreter"), opt);
    }
    if (!motorGesehen && ergebnis && ergebnis.motor) {
      if (motor === "wasm" && ergebnis.motor !== "wasm") { wasmFehler("Wasm-Motor hat auf den Interpreter umgeschaltet – Ergebnis verworfen."); flush(); return; }
      sende({ typ: "motor", motor: ergebnis.motor, kompilierMs: ergebnis.kompilierMs });
    }
    if (!endeGesehen) {
      sende(mitKoechen({
        typ: "ende",
        exitCode: ergebnis && typeof ergebnis.exitCode === "number" ? ergebnis.exitCode : 0,
        schritte: ergebnis ? ergebnis.schritte : null,
        zeitMs: ergebnis ? ergebnis.zeitMs : null,
        laufMs: jetzt() - t0,
        motor: genutzterMotor(),
      }, brigade));
    }
  } catch (e) {
    if (meldung(e) === "__pizza_wasm_abbruch__") { flush(); return; }
    sende({ typ: "fehler", code: "INTERN", art: "intern", text: "Interner Fehler im Ofen: " + meldung(e), datei: null, zeile: null, spalte: null });
    if (!endeGesehen) sende({ typ: "ende", exitCode: 2, schritte: null, zeitMs: null, laufMs: jetzt() - t0 });
  }
  flush();
}

/** Hüllen-Anzeige „Köche: N“ (SPEC §17.7): nur bei Programmen mit brigade; 1, wenn keine Köche gekocht haben. */
function mitKoechen(ev, brigade) {
  var zusatz = {};
  if (brigade) zusatz.koeche = typeof ev.koeche === "number" && ev.koeche > 0 ? ev.koeche : 1;
  else if ("koeche" in ev) zusatz.koeche = undefined;
  if (poolLebt()) zusatz.poolWarm = true;
  var r = Object.assign({}, ev, zusatz);
  if (r.koeche === undefined) delete r.koeche;
  return r;
}

function kompiliere(d) {
  if (!PZ || typeof PZ.kompiliere !== "function") {
    self.postMessage({ typ: "pkarton", ok: false, grund: pzFehler });
    return;
  }
  try {
    if (nurInterpreter(d)) { self.postMessage({ typ: "pkarton", ok: false, grund: "Mehrdatei-Projekte kann der Wasm-Compiler noch nicht backen." }); return; }
    var r = PZ.kompiliere(quelleFuer(d, "wasm"), projektOptionen(d, {}));
    if (r && r.ok && r.pkarton) {
      var daten = r.pkarton instanceof Uint8Array ? r.pkarton : new Uint8Array(r.pkarton);
      self.postMessage({ typ: "pkarton", ok: true, daten: daten, kompilierMs: r.kompilierMs }, [daten.buffer]);
    } else {
      self.postMessage({ typ: "pkarton", ok: false, fehler: r && r.fehler, nichtUnterstuetzt: r && r.nichtUnterstuetzt });
    }
  } catch (e) {
    self.postMessage({ typ: "pkarton", ok: false, grund: "Interner Compilerfehler: " + meldung(e) });
  }
}

self.onmessage = function (msg) {
  var d = msg.data || {};
  if (d.typ === "start") {
    // Compiler nur laden, wenn die Seite ihn als vorhanden gemeldet hat
    var p = d.pizzaiolo === true ? ladePizzaiolo() : Promise.resolve(null);
    if (d.pizzaiolo !== true && !pzGeladen) pzFehler = d.pizzaioloGrund || pzFehler;
    p.then(function () {
      var code = programmText(d);
      var brigade = nutztBrigade(code);
      // Pool nur, wenn Wasm laufen kann (der Interpreter kocht sequentiell) – und VOR dem Lauf (THREADS §4.6)
      if (!brigade || !PZ || d.motor === "interpreter") return starte(d, null, brigade);
      return holePool(koecheWahl(d.koeche)).then(function (pool) { starte(d, pool, brigade); });
    });
  } else if (d.typ === "kompiliere") {
    ladePizzaiolo().then(function () { kompiliere(d); });
  } else if (d.typ === "pruefe") {
    ladePizzaiolo().then(function () {
      self.postMessage({ typ: "faehigkeiten", interpreter: !!PL, wasm: !!(PZ && typeof PZ.run === "function"), version: PZ && PZ.version, grund: PZ ? null : pzFehler });
    });
  }
};
