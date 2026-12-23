// Stammtisch (SPEC §19, K-200 … K-204): Die Seite hält die WebSocket-Verbindung zum Dienst (/api/stammtisch der eigenen Herkunft)
// und stellt sie nach einem Abbruch wieder her. Die Raumlogik (Zustand, Quittungen, Rückkehr) steckt im Programm; hier ist nur das
// Rohr: Befehle des Programms kommen als Nachricht vom Worker, Ereignisse gehen durch einen geteilten Ringpuffer zu ihm – so holt
// sie ein laufendes Programm (Herd: je Takt) ohne Warten ab. Eine wartende Theke weckt `wecke`.

/** Kopf des Ringpuffers in Int32: [0] geschriebene, [1] gelesene Bytes (beide laufen über), [2] = 1: die Seite wartet auf Platz.
 *  Danach die Daten: je Ereignis vier Bytes Länge (little-endian) und JSON in UTF-8. Gegenstück: tischBruecke in js/worker.js. */
export const KOPF = 16;

export const ZEITEN = { ersterVersuch: 500, laengstePause: 8000, versuche: 4, oeffnen: 10_000, stille: 50_000, stabil: 10_000 };
const STAU_HIN = 8 * 1024 * 1024, STAU_HER = 16 * 1024 * 1024;

export function stammtischAdresse(ort = location) {
  const u = new URL("api/stammtisch", ort.href.split("#")[0]);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  u.search = "";
  return u.href;
}

/** Schreibende Seite des Ringpuffers. Was nicht hineinpasst, wartet in einer Schlange; nichts geht verloren. */
export function erstelleRing(puffer, wecke) {
  const kopf = new Int32Array(puffer, 0, 3), daten = new Uint8Array(puffer, KOPF);
  const kodierer = new TextEncoder();
  let schlange = [], stelle = 0, bytes = 0;   // stelle: schon geschriebene Bytes des ersten Eintrags
  function schreibe() {
    let etwas = false;
    while (schlange.length) {
      const g = Atomics.load(kopf, 0), frei = daten.length - ((g - Atomics.load(kopf, 1)) >>> 0);
      if (frei === 0) {
        // erst anmelden, dann noch einmal nachsehen: Der Worker könnte dazwischen gelesen haben
        Atomics.store(kopf, 2, 1);
        if (((g - Atomics.load(kopf, 1)) >>> 0) === daten.length) break;
        continue;
      }
      const b = schlange[0].b, ab = (g >>> 0) % daten.length;
      const n = Math.min(frei, b.length - stelle, daten.length - ab);
      daten.set(b.subarray(stelle, stelle + n), ab);
      Atomics.store(kopf, 0, (g + n) | 0);
      etwas = true;
      stelle += n;
      if (stelle === b.length) { bytes -= b.length; schlange.shift(); stelle = 0; }
    }
    if (etwas) wecke();
  }
  return {
    /** art: „dienst“ darf verworfen werden (nach einem Abbruch kommt der ganze Raum neu) */
    schicke(art, text) {
      const t = kodierer.encode(text), b = new Uint8Array(4 + t.length);
      new DataView(b.buffer).setUint32(0, t.length, true);
      b.set(t, 4);
      schlange.push({ art, b });
      bytes += b.length;
      schreibe();
    },
    platz: schreibe,
    verwerfeDienst() {
      schlange = schlange.filter((e, i) => (i === 0 && stelle > 0) || e.art !== "dienst");
      bytes = schlange.reduce((n, e) => n + e.b.length, 0);
    },
    get bytes() { return bytes; },
  };
}

/**
 * Rohr eines Laufs. `puffer`: SharedArrayBuffer vom Worker, `wecke()`: das Programm soll nachsehen.
 * Zustände je Verbindung: Das Programm hört „verbunden“, „getrennt“ (danach versucht es die Seite weiter, bis es „trenne“ sagt) und
 * „fehlt“ (schon die ersten Versuche scheiterten).
 */
export function erstelleStammtisch({ puffer, wecke, adresse = stammtischAdresse(), WebSocket: WS = globalThis.WebSocket, zeiten = ZEITEN }) {
  const ring = erstelleRing(puffer, wecke);
  let v = null;   // aktuelle Verbindung { nr, ws, offen, je, versuche, pause, … }

  const melde = (typ) => ring.schicke(typ, JSON.stringify({ typ, nr: v.nr }));

  function loese(ws) {
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    try { ws.close(1000); } catch (e) { /* egal */ }
  }
  function halteUhren(x) { clearTimeout(x.uhr); clearTimeout(x.stille); clearTimeout(x.stabil); }

  function oeffne(x) {
    if (x !== v) return;
    clearTimeout(x.uhr);
    let ws;
    try { ws = new WS(adresse); } catch (e) { verloren(x); return; }
    x.ws = ws;
    x.uhr = setTimeout(() => verloren(x), zeiten.oeffnen);
    ws.onopen = () => {
      clearTimeout(x.uhr);
      x.offen = true; x.je = true;
      x.stabil = setTimeout(() => { x.pause = zeiten.ersterVersuch; }, zeiten.stabil);
      lebt(x);
      melde("verbunden");
    };
    ws.onmessage = (m) => {
      lebt(x);
      let n = null;
      try { n = typeof m.data === "string" ? JSON.parse(m.data) : null; } catch (e) { /* unten */ }
      if (!n || typeof n !== "object" || n.typ === "puls") return;
      ring.schicke("dienst", '{"typ":"dienst","nr":' + x.nr + ',"n":' + m.data + "}");
      // Das Programm kommt nicht nach: neu anfangen, dann bekommt es den Raum in einem Stück
      if (ring.bytes > STAU_HER) { ring.verwerfeDienst(); verloren(x); }
    };
    ws.onclose = ws.onerror = () => verloren(x);
  }
  /** Der Dienst meldet sich spätestens alle 20 s; bleibt es still, ist die Leitung tot (auch wenn der Browser es nicht merkt). */
  function lebt(x) {
    clearTimeout(x.stille);
    x.stille = setTimeout(() => verloren(x), zeiten.stille);
  }
  function verloren(x) {
    if (x !== v) return;
    halteUhren(x);
    if (x.ws) loese(x.ws);
    x.ws = null;
    if (x.offen) { x.offen = false; melde("getrennt"); }
    x.versuche++;
    if (!x.je && x.versuche >= zeiten.versuche) { melde("fehlt"); v = null; return; }
    // etwas gestreut: Nach einem Neustart des Dienstes kommen nicht alle im selben Augenblick
    x.uhr = setTimeout(() => oeffne(x), x.pause * (0.8 + 0.4 * Math.random()));
    x.pause = Math.min(x.pause * 2, zeiten.laengstePause);
  }
  function trenne() {
    const x = v;
    v = null;
    if (!x) return;
    halteUhren(x);
    if (x.ws) loese(x.ws);   // schon Geschicktes geht noch hinaus
  }
  // Netz wieder da: nicht erst die Pause abwarten
  const wiederDa = () => { if (v && !v.ws) oeffne(v); };
  if (typeof addEventListener === "function") addEventListener("online", wiederDa);

  return {
    /** Befehl des Programms (SPEC §19, HOST-ABI §2): verbinde, sende, trenne. */
    befehl(text) {
      let b;
      try { b = JSON.parse(text); } catch (e) { return; }
      if (b.tu === "verbinde") {
        trenne();
        v = { nr: b.nr, ws: null, offen: false, je: false, versuche: 0, pause: zeiten.ersterVersuch };
        oeffne(v);
      } else if (!v || b.nr !== v.nr) return;
      else if (b.tu === "trenne") trenne();
      else if (b.tu === "sende" && v.offen) {   // sonst weiß es das Programm gleich („getrennt“) und schickt nach der Rückkehr
        v.ws.send(JSON.stringify(b.n));
        if (v.ws.bufferedAmount > STAU_HIN) verloren(v);
      }
    },
    platz: () => ring.platz(),
    /** Ende des Laufs: den Raum verlassen. */
    ende() {
      trenne();
      if (typeof removeEventListener === "function") removeEventListener("online", wiederDa);
    },
  };
}
