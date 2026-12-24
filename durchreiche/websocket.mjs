// Durchreiche – WebSocket nach RFC 6455, Serverseite, ohne Abhängigkeiten (für den Stammtisch, SPEC §19).
// Nur Textnachrichten, keine Erweiterungen (kein permessage-deflate). Jede Länge wird geprüft, bevor etwas gepuffert wird;
// wer zu schnell sendet, wird gebremst (Socket pausiert), nicht verworfen – so geht nichts verloren und nichts läuft voll.

import { createHash } from "node:crypto";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const LEER = Buffer.alloc(0);
/** Mehr Teile hat keine vernünftige Nachricht (Schutz vor endlosen Miniteilen). */
const MAX_TEILE = 1024;

/** Sec-WebSocket-Accept zu einem Schlüssel. */
export function annahme(schluessel) {
  return createHash("sha1").update(schluessel + GUID).digest("base64");
}

/** Prüft die Anfrage. → null = in Ordnung, sonst { status, text, kopf? } */
export function pruefeAnfrage(req) {
  const h = req.headers;
  if (req.method !== "GET") return { status: 405, text: "Nur GET erlaubt.", kopf: { Allow: "GET" } };
  if (String(h.upgrade || "").toLowerCase() !== "websocket"
    || !String(h.connection || "").toLowerCase().split(",").some((x) => x.trim() === "upgrade"))
    return { status: 426, text: "Hier geht es nur mit WebSocket weiter.", kopf: { Upgrade: "websocket", Connection: "Upgrade" } };
  if (h["sec-websocket-version"] !== "13") return { status: 426, text: "Erwartet wird WebSocket-Version 13.", kopf: { "Sec-WebSocket-Version": "13" } };
  // 16 Bytes in Base64: 22 Zeichen und zwei Füllzeichen
  if (!/^[A-Za-z0-9+/]{21}[AQgw]==$/.test(String(h["sec-websocket-key"] || ""))) return { status: 400, text: "Sec-WebSocket-Key fehlt oder ist ungültig." };
  return null;
}

/** Ein ungemaskter Rahmen (FIN gesetzt). */
export function rahmen(opcode, daten) {
  const n = daten.length;
  const kopf = n < 126 ? Buffer.alloc(2) : n < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
  kopf[0] = 0x80 | opcode;
  if (n < 126) kopf[1] = n;
  else if (n < 65536) { kopf[1] = 126; kopf.writeUInt16BE(n, 2); }
  else { kopf[1] = 127; kopf.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([kopf, daten], kopf.length + n);
}
export const textRahmen = (text) => rahmen(1, Buffer.from(text, "utf8"));

/** Darf dieser Code in einem Close-Rahmen stehen (RFC 6455 §7.4)? */
const codeErlaubt = (c) => (c >= 1000 && c <= 1014 && c !== 1004 && c !== 1005 && c !== 1006) || (c >= 3000 && c <= 4999);

/** Tokeneimer: `je` Einheiten je Sekunde, höchstens `schub` auf Vorrat; darf ins Minus, dann ist zu warten. */
class Eimer {
  constructor(je, schub, jetzt) { this.je = je; this.schub = schub; this.jetzt = jetzt; this.stand = schub; this.t = jetzt(); }
  nimm(n) {
    const t = this.jetzt();
    this.stand = Math.min(this.schub, this.stand + Math.max(0, t - this.t) * this.je / 1000) - n;
    this.t = t;
  }
  /** ms, bis der Eimer nicht mehr im Minus ist */
  get warte() { return this.stand >= 0 ? 0 : Math.ceil(-this.stand * 1000 / this.je); }
}

/**
 * Eine angenommene Verbindung. Felder für den Besitzer: `maxBytes` (größte Nachricht, jederzeit änderbar),
 * `beiNachricht(text)`, `beiEnde()` (genau einmal, wenn die Verbindung weg ist).
 */
export class Verbindung {
  constructor(socket, { maxBytes, maxStau, konto = { bytes: 0, max: Infinity }, anteil = { bytes: 0, max: Infinity }, nachrichtenJeS, nachrichtenSchub, bytesJeS, bytesSchub, jetzt = Date.now }) {
    this.socket = socket;
    this.maxBytes = maxBytes;
    this.maxStau = maxStau;
    this.konto = konto;                // belegter Speicher halber Nachrichten, alle Verbindungen zusammen
    this.anteil = anteil;              // … und nur die derselben Adresse
    this.beiNachricht = null;
    this.beiEnde = null;
    this.jetzt = jetzt;
    this.gehoert = jetzt();            // zuletzt etwas empfangen
    this.offen = true;                 // es darf noch gesendet werden
    this.zu = false;                   // Socket weg
    this.puffer = LEER;                // ungelesene Bytes (höchstens ein Stück vom Socket plus ein halber Kopf)
    this.kopf = null;                  // { fin, op, laenge, maske, gelesen }
    this.halb = LEER; this.teilBytes = 0; this.teilZahl = 0; this.inNachricht = false;
    this.steuer = [];
    this.anzahl = new Eimer(nachrichtenJeS, nachrichtenSchub, jetzt);
    this.menge = new Eimer(bytesJeS, bytesSchub, jetzt);
    this.uhr = null;
    socket.setNoDelay(true);
    socket.setTimeout(0);
    socket.on("data", (b) => {
      this.gehoert = this.jetzt();
      if (this.zu || !this.offen && !this.abschied) return;
      this.puffer = this.puffer.length ? Buffer.concat([this.puffer, b]) : b;
      if (this.uhr === null) this.lies();
    });
    socket.on("error", () => this.weg());
    socket.on("close", () => this.weg());
    socket.on("end", () => this.trenne());
  }

  /** Angefangene Nachricht vergessen. */
  leere() { this.belege(LEER); this.teilBytes = 0; this.inNachricht = false; }
  /** Puffer der halben Nachricht tauschen; gezählt wird, was er wirklich belegt. */
  belege(neu) {
    const mehr = neu.length - this.halb.length;
    this.konto.bytes += mehr; this.anteil.bytes += mehr;
    this.halb = neu;
  }
  /**
   * Stück anhängen. Ein einziger, sich verdoppelnder Puffer: Wer seine Nachricht byteweise schickt, bekommt nicht je Byte
   * ein Objekt; und angekündigte, nie geschickte Bytes kosten nichts.
   */
  haengeAn(stueck) {
    const n = this.teilBytes + stueck.length;
    if (n > this.halb.length) {
      const neu = Buffer.allocUnsafeSlow(Math.max(n, Math.min(this.maxBytes, Math.max(2 * this.halb.length, 1024))));
      this.halb.copy(neu, 0, 0, this.teilBytes);
      this.belege(neu);
    }
    stueck.copy(this.halb, this.teilBytes);
    this.teilBytes = n;
  }

  weg() {
    if (this.zu) return;
    this.zu = true; this.offen = false;
    clearTimeout(this.uhr); clearTimeout(this.abschied);
    this.puffer = LEER; this.steuer = []; this.leere();
    if (this.beiEnde) this.beiEnde();
  }
  /** Sofort weg, ohne Abschied. */
  trenne() { this.socket.destroy(); this.weg(); }

  roh(b) {
    if (!this.offen) return;
    this.socket.write(b);
    // Wer nicht liest, bekommt keinen endlosen Stau: Verbindung weg, der Gast kommt wieder und erhält den ganzen Raum
    if (this.socket.writableLength > this.maxStau) this.trenne();
  }
  sende(text) { this.roh(textRahmen(text)); }
  ping() { this.roh(rahmen(9, LEER)); }

  /** Close-Rahmen senden und höchstens 2 s auf die Antwort warten. */
  schliesse(code = 1000, grund = "") {
    if (!this.offen) return;
    const t = Buffer.from(grund, "utf8").subarray(0, 123);
    const b = Buffer.alloc(2 + t.length);
    b.writeUInt16BE(code, 0); t.copy(b, 2);
    this.roh(rahmen(8, b));
    if (this.zu) return;
    this.offen = false;
    clearTimeout(this.uhr); this.uhr = null;
    this.socket.resume();
    this.leere();
    this.abschied = setTimeout(() => this.trenne(), 2000);
    this.abschied.unref();
  }

  /** Alles verarbeiten, was da ist; pausiert den Socket, wenn ein Eimer leer ist. */
  lies() {
    while (!this.zu && this.uhr === null) {
      if (this.kopf === null && !this.liesKopf()) return;
      if (this.zu || !this.kopf) return;
      const k = this.kopf, n = Math.min(this.puffer.length, k.laenge - k.gelesen);
      if (n > 0) {
        const stueck = Buffer.from(this.puffer.subarray(0, n));   // eigene Kopie: hier wird demaskiert
        this.puffer = n < this.puffer.length ? this.puffer.subarray(n) : LEER;
        for (let i = 0; i < n; i++) stueck[i] ^= k.maske[(k.gelesen + i) & 3];
        k.gelesen += n;
        if (k.op >= 8) this.steuer.push(stueck); else if (this.offen) this.haengeAn(stueck);
      }
      if (k.gelesen < k.laenge) { if (this.offen && (this.konto.bytes > this.konto.max || this.anteil.bytes > this.anteil.max)) this.falsch(1013, "Überlastet"); return; }
      this.kopf = null;
      this.rahmenFertig(k);
      this.bremse(k.laenge);
    }
  }
  bremse(bytes) {
    if (this.zu || !this.offen) return;
    this.anzahl.nimm(1); this.menge.nimm(bytes);
    const ms = Math.max(this.anzahl.warte, this.menge.warte);
    if (ms <= 0) return;
    this.socket.pause();
    this.uhr = setTimeout(() => { this.uhr = null; this.gehoert = this.jetzt(); this.lies(); if (this.uhr === null && !this.zu) this.socket.resume(); }, ms);
    this.uhr.unref();
  }

  /** Kopf lesen und prüfen; false = es fehlen noch Bytes oder die Verbindung endet. */
  liesKopf() {
    const b = this.puffer;
    if (b.length < 2) return false;
    const fin = (b[0] & 0x80) !== 0, op = b[0] & 15, l7 = b[1] & 127;
    if (b[0] & 0x70) return this.falsch(1002, "Unbekannte Erweiterung");
    if (!(b[1] & 0x80)) return this.falsch(1002, "Maskierung fehlt");
    if (op >= 8) {
      if (op > 10) return this.falsch(1002, "Unbekannter Rahmen");
      if (!fin || l7 > 125) return this.falsch(1002, "Ungültiger Steuerrahmen");
    } else {
      if (op === 2) return this.falsch(1003, "Nur Text");
      if (op > 2) return this.falsch(1002, "Unbekannter Rahmen");
      if ((op === 0) !== this.inNachricht) return this.falsch(1002, "Falsche Reihenfolge der Teile");
    }
    const kopf = l7 < 126 ? 2 : l7 === 126 ? 4 : 10;
    if (b.length < kopf + 4) {
      // die Länge schon prüfen, sobald sie da ist
      if (b.length < kopf) return false;
    }
    let laenge = l7;
    if (l7 === 126) { laenge = b.readUInt16BE(2); if (laenge < 126) return this.falsch(1002, "Länge nicht kürzest"); }
    if (l7 === 127) {
      const g = b.readBigUInt64BE(2);
      if (g < 65536n || g >= 1n << 63n) return this.falsch(1002, "Ungültige Länge");
      if (g > BigInt(this.maxBytes)) return this.falsch(1009, "Nachricht zu groß");
      laenge = Number(g);
    }
    if (op < 8 && this.offen && this.teilBytes + laenge > this.maxBytes) return this.falsch(1009, "Nachricht zu groß");
    if (b.length < kopf + 4) return false;
    if (op < 8) {
      if (op === 1) this.teilZahl = 0;
      if (++this.teilZahl > MAX_TEILE) return this.falsch(1008, "Zu viele Teile");
      this.inNachricht = true;
    }
    this.kopf = { fin, op, laenge, maske: Buffer.from(b.subarray(kopf, kopf + 4)), gelesen: 0 };
    this.puffer = b.subarray(kopf + 4);
    return true;
  }
  /** Regel verletzt: nichts mehr lesen, sagen warum, auflegen. */
  falsch(code, grund) {
    this.schliesse(code, grund);
    this.puffer = LEER;
    this.socket.end();
    return false;
  }

  rahmenFertig(k) {
    if (k.op >= 8) {
      const d = Buffer.concat(this.steuer); this.steuer = [];
      if (k.op === 9) { this.roh(rahmen(10, d)); return; }
      if (k.op === 10) return;
      // Close: Antwort (falls wir nicht angefangen haben) und Ende
      let code = 1000;
      if (d.length === 1) code = 1002;
      else if (d.length > 1) {
        code = d.readUInt16BE(0);
        if (!codeErlaubt(code)) code = 1002;
        else { try { new TextDecoder("utf-8", { fatal: true }).decode(d.subarray(2)); } catch { code = 1007; } }
      }
      this.schliesse(code);
      this.puffer = LEER;
      this.socket.end();
      return;
    }
    if (!k.fin) return;
    const b = this.halb.subarray(0, this.teilBytes);     // bleibt nach leere() gültig
    this.leere();
    if (!this.offen) return;
    let text;
    try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b); } catch { this.falsch(1007, "Kein gültiges UTF-8"); return; }
    if (this.beiNachricht) this.beiNachricht(text);
  }
}

/** Handschlag beantworten (Anfrage vorher mit pruefeAnfrage geprüft) → Verbindung. `kopfRest`: schon gelesene Bytes. */
export function nimmAn(req, socket, kopfRest, grenzen) {
  socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "
    + annahme(req.headers["sec-websocket-key"]) + "\r\n\r\n");
  const v = new Verbindung(socket, grenzen);
  if (kopfRest && kopfRest.length) socket.unshift(kopfRest);
  return v;
}

/** Handschlag ablehnen: kurze HTTP-Antwort und auflegen. */
export function lehneAb(socket, { status, text, kopf = {} }) {
  const NAMEN = { 400: "Bad Request", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed", 426: "Upgrade Required", 429: "Too Many Requests", 503: "Service Unavailable" };
  const koerper = JSON.stringify({ fehler: text }) + "\n";
  let z = "HTTP/1.1 " + status + " " + (NAMEN[status] || "Error") + "\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: "
    + Buffer.byteLength(koerper) + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n";
  if (!kopf.Connection) z += "Connection: close\r\n";
  for (const n of Object.keys(kopf)) z += n + ": " + kopf[n] + "\r\n";
  socket.on("error", () => {});
  socket.end(z + "\r\n" + koerper);
  setTimeout(() => socket.destroy(), 2000).unref();
}
