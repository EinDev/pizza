// Durchreiche – Stammtisch: Räume für mehrere Gäste über WebSocket (SPEC §19, Protokoll MEHRSPIELER.md §2.1, K-200 … K-204).
// Alles nur im Speicher: Der Dienst kennt den Zustand eines Raums, ordnet die Schreibvorgänge und reicht Nachrichten weiter.
// Er versteht die Werte nicht, prüft aber ihre Form – kein Gast kann den anderen etwas Unlesbares schicken.
// Keine Raumcodes, Kennungen oder Inhalte ins Protokoll: Wer den Code kennt, darf hinein.

import { createHash, randomBytes, randomInt } from "node:crypto";
import { lehneAb, nimmAn, pruefeAnfrage, textRahmen } from "./websocket.mjs";

export const PFAD = "/api/stammtisch";
/** Ohne leicht verwechselbare Zeichen (0/O, 1/I). */
export const CODE_ZEICHEN = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE = /^[A-HJ-NP-Z2-9]{4}$/;
const BEREICH = /^[a-z0-9-]{1,40}$/;
const MARKE = /^[A-Za-z0-9_-]{22}$/;

/** Grenzen des Vertrags – gleich in Interpreter und Laufzeit (site/js/pizza/std/stammtisch.js, laufzeit/src/stammtisch.rs). */
export const GRENZEN = Object.freeze({
  gaeste: 32,
  nachrichtBytes: 16 * 1024,
  zustandBytes: 256 * 1024,
  schluessel: 2000,
  profilBytes: 1024,
});
/** Geschachteltes JSON je Wert: 100 pizza-Ebenen, eine Speisekarte sind drei JSON-Ebenen. */
const EBENEN = 302;
/** Größte Nachricht auf der Leitung: vor dem Betreten, als Zuschauer, als Mitspieler (neuer Zustand, entfernte
 * Schlüssel des alten, Klammern und Profil). */
const DRAHT_VORHER = 2048, DRAHT_ZUSCHAUER = 17 * 1024, DRAHT_VOLL = 2 * GRENZEN.zustandBytes + 16 * 1024;

const bytes = (t) => Buffer.byteLength(t, "utf8");
const istObjekt = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
class Verstoss extends Error {}
const pruefe = (ok) => { if (!ok) throw new Verstoss(); };

/** Text ohne einzelne Surrogate (die gibt es in UTF-8 nicht; im JSON kämen sie als \ud800 an). */
const wohl = (t) => (t.isWellFormed() ? t : t.toWellFormed());

/** Wert wie in der Vorratskammer (K-080)? → JSON-Wert in Normalform, sonst Verstoss. */
export function wert(v, tief = EBENEN) {
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "string") return wohl(v);
  if (typeof v === "number") { pruefe(Number.isFinite(v)); return v; }
  pruefe(v !== undefined && tief > 0);
  if (Array.isArray(v)) return v.map((x) => wert(x, tief - 1));
  const k = Object.keys(v);
  pruefe(k.length === 1 && k[0] === "speisekarte" && Array.isArray(v.speisekarte));
  return { speisekarte: v.speisekarte.map((p) => { pruefe(Array.isArray(p) && p.length === 2 && typeof p[0] === "string"); return [wohl(p[0]), wert(p[1], tief - 3)]; }) };
}
/** Geprüfter Wert als JSON-Text (so liegt er im Raum und geht an die Gäste). */
const wertText = (v) => JSON.stringify(wert(v));
/** Einträge [[schlüssel, wert], …] → Map schlüssel → JSON-Text (der letzte gewinnt, Reihenfolge des ersten Auftretens). */
function eintraege(liste) {
  pruefe(Array.isArray(liste) && liste.length <= GRENZEN.schluessel);
  const m = new Map();
  for (const p of liste) { pruefe(Array.isArray(p) && p.length === 2 && typeof p[0] === "string"); m.set(wohl(p[0]), wertText(p[1])); }
  return m;
}
/** Gewicht eines Eintrags: JSON des Schlüssels + JSON des Werts (so rechnen auch Interpreter und Laufzeit). */
const gewicht = (schluessel, text) => bytes(JSON.stringify(schluessel)) + bytes(text);
const paareText = (m) => "[" + Array.from(m, ([k, t]) => "[" + JSON.stringify(k) + "," + t + "]").join(",") + "]";

/** Öffentliche Kennung eines Gasts aus seiner geheimen Marke: gleiche Marke = gleiche Kennung, auch nach einem Neustart. */
export function kennungAus(marke) {
  const h = createHash("sha256").update("pizza-stammtisch:" + marke).digest();
  let r = "";
  for (let i = 0; i < 12; i++) r += "abcdefghijkmnpqrstuvwxyz23456789"[h[i] & 31];
  return r;
}

/** Schlüssel für die Grenzen je Adresse: IPv4 ganz, IPv6 je /64 (so viel bekommt ein Anschluss). */
export function adresse(ip) {
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4) return v4[1];
  if (!ip.includes(":")) return ip;
  const [vorn, hinten] = ip.toLowerCase().split("%")[0].split("::");
  const a = vorn ? vorn.split(":") : [], b = hinten ? hinten.split(":") : [];
  const alle = hinten === undefined ? a : a.concat(Array(Math.max(0, 8 - a.length - b.length)).fill("0"), b);
  return alle.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

/** Darf diese Herkunft herein? Browser schicken immer Origin und kommen nur von der eigenen Seite; ohne Origin = natives Programm. */
export function herkunftErlaubt(req, erlaubt = []) {
  const o = req.headers.origin;
  if (o === undefined) return true;
  let u;
  try { u = new URL(o); } catch { return false; }
  if (u.origin !== o || (u.protocol !== "https:" && u.protocol !== "http:")) return false;
  if (erlaubt.includes(o)) return true;
  // nginx gibt den Host der Seite als X-Forwarded-Host weiter (die Adresse des Dienstes selbst kennt der Browser nicht)
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").toLowerCase();
  if (!host || /[^a-z0-9.\-:[\]]/.test(host)) return false;
  try { return new URL(u.protocol + "//" + host).host === u.host; } catch { return false; }
}

const PULS = textRahmen('{"v":1,"typ":"puls"}');

export class Stammtisch {
  /** k: Einstellungen aus regeln.mjs (stammtisch…), jetzt: Uhr in ms */
  constructor(k, { jetzt = Date.now, erlaubeAnfrage = () => true } = {}) {
    this.k = k;
    this.jetzt = jetzt;
    this.erlaubeAnfrage = erlaubeAnfrage;   // (adresse, art) → boolean, gleitendes Fenster des Dienstes
    this.raeume = new Map();                // "bereich/CODE" → Raum
    this.verbindungen = new Set();
    this.jeAdresse = new Map();             // Adresse → { zahl, bytes (halbe Nachrichten), max }
    this.konto = { bytes: 0, max: 32 * 1024 * 1024 };
    this.bytes = 0;                         // Zustand aller Räume
    this.uhr = setInterval(() => this.puls(), k.stammtischPulsMs);
    this.uhr.unref();
  }

  // ───────────── Verbindungen ─────────────

  /** HTTP-Upgrade für PFAD. `ip` = Adresse des Gasts (X-Real-IP). */
  upgrade(req, socket, kopf, ip) {
    const nein = pruefeAnfrage(req);
    if (nein) return lehneAb(socket, nein);
    if (!herkunftErlaubt(req, this.k.stammtischHerkunft)) return lehneAb(socket, { status: 403, text: "Diese Seite darf hier nicht mitspielen." });
    const wo = adresse(ip), da = this.jeAdresse.get(wo), n = da ? da.zahl : 0;
    if (n >= this.k.stammtischJeIp || !this.erlaubeAnfrage(wo, "tisch-verbinden"))
      return lehneAb(socket, { status: 429, text: "Zu viele Verbindungen – bitte kurz warten.", kopf: { "Retry-After": "10" } });
    if (this.verbindungen.size >= this.k.stammtischVerbindungen) return lehneAb(socket, { status: 503, text: "Der Stammtisch ist gerade voll besetzt." });
    // Anteil je Adresse: Wer viele Nachrichten halb liegen lässt, füllt nur seinen, nicht das Konto aller
    const anteil = da || { zahl: 0, bytes: 0, max: this.konto.max / 4 };
    this.jeAdresse.set(wo, anteil);
    const v = nimmAn(req, socket, kopf, {
      maxBytes: DRAHT_VORHER, maxStau: this.k.stammtischStauBytes, konto: this.konto, anteil, jetzt: this.jetzt,
      nachrichtenJeS: this.k.stammtischNachrichtenJeS, nachrichtenSchub: 4 * this.k.stammtischNachrichtenJeS,
      bytesJeS: this.k.stammtischBytesJeS, bytesSchub: 1024 * 1024,
    });
    this.nimm(v, wo);
  }

  /** Angenommene Verbindung (websocket.mjs) übernehmen. */
  nimm(v, wo) {
    v.wo = wo; v.gast = null; v.wiederholt = false;
    this.verbindungen.add(v);
    const anteil = this.jeAdresse.get(wo) || { zahl: 0, bytes: 0, max: Infinity };
    anteil.zahl++;
    this.jeAdresse.set(wo, anteil);
    // wer nicht gleich einen Raum betritt, belegt keinen Platz
    v.frist = setTimeout(() => v.schliesse(1008, "Kein Raum betreten"), this.k.stammtischFristMs);
    v.frist.unref();
    v.beiNachricht = (text) => {
      try { this.nachricht(v, text); } catch (e) {
        if (!(e instanceof Verstoss) && !(e instanceof RangeError) && !(e instanceof SyntaxError)) throw e;
        v.schliesse(1008, "Ungültige Nachricht");
      }
    };
    v.beiEnde = () => {
      clearTimeout(v.frist);
      this.verbindungen.delete(v);
      if (--anteil.zahl === 0) this.jeAdresse.delete(wo);
      if (v.gast) this.geht(v.gast);
    };
  }

  /** Alle paar Sekunden: Lebenszeichen an alle, Schweigende trennen, leere Räume wegräumen. */
  puls() {
    const t = this.jetzt();
    for (const v of [...this.verbindungen]) {
      if (t - v.gehoert > 2.5 * this.k.stammtischPulsMs) { v.trenne(); continue; }
      v.roh(PULS);   // hört das Programm (der Browser zeigt ihm kein Ping)
      v.ping();      // beantwortet die Gegenseite von selbst
    }
    for (const r of [...this.raeume.values()]) if (r.gaeste.size === 0 && t - r.leerSeit >= this.k.stammtischLeerMs) this.vergiss(r);
  }

  schliesse() {
    clearInterval(this.uhr);
    for (const v of [...this.verbindungen]) { v.schliesse(1001, "Neustart"); v.trenne(); }
  }

  // ───────────── Räume ─────────────

  vergiss(r) { this.raeume.delete(r.name); this.bytes -= r.bytes; }

  /** Platz für n weitere Bytes Zustand? Räumt dafür notfalls die ältesten leeren Räume weg. `ip` = wem der Raum angerechnet wird. */
  platz(n, ip) {
    if (n <= 0) return true;
    let seine = 0;
    for (const r of this.raeume.values()) if (r.wo === ip) seine += r.bytes;
    if (seine + n > this.k.stammtischJeIpBytes) return false;
    if (this.bytes + n <= this.k.stammtischBytes) return true;
    const leere = [...this.raeume.values()].filter((r) => r.gaeste.size === 0).sort((a, b) => a.leerSeit - b.leerSeit);
    for (const r of leere) { this.vergiss(r); if (this.bytes + n <= this.k.stammtischBytes) return true; }
    return false;
  }

  neuerRaum(bereich, code, stand, wo) {
    if (this.raeume.size >= this.k.stammtischRaeume || !this.erlaubeAnfrage(wo, "tisch-raum")) return null;
    let n = 0;
    for (const [k, t] of stand) n += gewicht(k, t);
    pruefe(n <= GRENZEN.zustandBytes);
    if (!this.platz(n, wo)) return null;
    if (code === "") {
      for (let i = 0; ; i++) {
        if (i === 200) return null;
        code = Array.from({ length: 4 }, () => CODE_ZEICHEN[randomInt(CODE_ZEICHEN.length)]).join("");
        if (!this.raeume.has(bereich + "/" + code)) break;
      }
    }
    const r = { name: bereich + "/" + code, code, wo, gaeste: new Map(), stand, bytes: n, beschrieben: stand.size > 0, leerSeit: this.jetzt(), weg: new Map() };
    this.raeume.set(r.name, r);
    this.bytes += n;
    return r;
  }

  gastText(g) { return '{"id":"' + g.id + '","platz":' + g.platz + ',"profil":' + g.profil + ',"zuschauen":' + g.zuschauen + "}"; }
  /** An alle im Raum außer `ohne`. */
  anAlle(r, text, ohne = null) {
    const b = textRahmen(text);
    // Kopie: Wer nicht mitkommt, fliegt dabei heraus und ändert die Liste
    for (const g of [...r.gaeste.values()]) if (g !== ohne) g.v.roh(b);
  }

  betrete(v, n) {
    pruefe(typeof n.bereich === "string" && BEREICH.test(n.bereich));
    pruefe(n.code === "" || typeof n.code === "string" && CODE.test(n.code));
    pruefe(typeof n.zuschauen === "boolean");
    pruefe(n.marke === undefined || typeof n.marke === "string" && MARKE.test(n.marke) && n.code !== "");
    pruefe(n.platz === undefined || Number.isInteger(n.platz));
    const profil = wertText(n.profil === undefined ? null : n.profil);
    pruefe(bytes(profil) <= GRENZEN.profilBytes);
    const absage = (grund) => {
      v.sende('{"v":1,"typ":"abgelehnt","grund":"' + grund + '"}');
      v.schliesse(1013, "Abgelehnt");
    };
    if (!this.erlaubeAnfrage(v.wo, "tisch-betreten")) return absage("ueberlastet");
    const marke = n.marke || randomBytes(16).toString("base64url");
    let r = n.code === "" ? undefined : this.raeume.get(n.bereich + "/" + n.code), neu = false;
    if (r === undefined) {
      let stand = new Map();
      if (n.marke !== undefined) {
        // Ein Rückkehrer kennt den Raum noch, der Dienst nicht mehr (Neustart): einmal nach seinem Stand fragen
        if (n.stand === undefined) {
          pruefe(!v.wiederholt);
          v.wiederholt = true;
          v.maxBytes = DRAHT_VOLL;
          v.sende('{"v":1,"typ":"unbekannt"}');
          return;
        }
        stand = eintraege(n.stand);
      }
      r = this.neuerRaum(n.bereich, n.code, stand, v.wo);
      if (r === null) return absage("ueberlastet");
      neu = n.marke === undefined;
    }
    const id = kennungAus(marke);
    const alt = r.gaeste.get(id), frueher = r.weg.get(marke);
    if (alt === undefined && r.gaeste.size >= GRENZEN.gaeste) return absage("voll");
    // Füllen soll, wer in einen Raum kommt, in dem noch nie etwas lag und niemand sonst mitspielt
    if (!r.beschrieben && ![...r.gaeste.values()].some((g) => !g.zuschauen)) neu = n.marke === undefined;
    clearTimeout(v.frist);
    let g;
    if (alt !== undefined) {
      // dieselbe Marke ist noch da: Die alte Leitung ist tot, der Dienst hat es nur noch nicht gemerkt
      g = alt;
      const alteLeitung = g.v;
      alteLeitung.gast = null;
      g.v = v;
      alteLeitung.schliesse(4000, "Abgelöst");
      g.profil = profil; g.zuschauen = n.zuschauen;
    } else {
      const belegt = new Set([...r.gaeste.values()].map((x) => x.platz));
      let platz = frueher ? frueher.platz : n.platz;
      if (!(platz >= 1 && platz <= GRENZEN.gaeste) || belegt.has(platz)) for (platz = 1; belegt.has(platz); platz++);
      g = { id, marke, v, raum: r, platz, profil, zuschauen: n.zuschauen, nr: frueher ? frueher.nr : 0 };
      r.weg.delete(marke);
      r.gaeste.set(id, g);
    }
    v.gast = g;
    v.maxBytes = g.zuschauen ? DRAHT_ZUSCHAUER : DRAHT_VOLL;
    v.sende('{"v":1,"typ":"raum","code":"' + r.code + '","ich":"' + id + '","marke":"' + marke + '","neu":' + (neu && !g.zuschauen) + ',"bestaetigt":' + g.nr
      + ',"gaeste":[' + [...r.gaeste.values()].map((x) => this.gastText(x)).join(",") + '],"stand":' + paareText(r.stand) + "}");
    if (v.zu) return;   // schon wieder weg – dann hat geht() ihn abgemeldet
    this.anAlle(r, '{"v":1,"typ":"gast","gast":' + this.gastText(g) + "}", g);
  }

  geht(g) {
    const r = g.raum;
    r.gaeste.delete(g.id);
    // Platz und Nummer merken, bis der Raum vergeht (höchstens die letzten 64)
    r.weg.set(g.marke, { platz: g.platz, nr: g.nr });
    if (r.weg.size > 64) r.weg.delete(r.weg.keys().next().value);
    if (r.gaeste.size === 0) r.leerSeit = this.jetzt();
    this.anAlle(r, '{"v":1,"typ":"ging","id":"' + g.id + '"}');
  }

  // ───────────── Nachrichten ─────────────

  nachricht(v, text) {
    const n = JSON.parse(text);
    pruefe(istObjekt(n) && n.v === 1);
    const g = v.gast;
    if (g === null) { pruefe(n.typ === "betrete"); return this.betrete(v, n); }
    const r = g.raum;
    switch (n.typ) {
      case "sende": {
        const w = wertText(n.wert);
        pruefe(bytes(w) <= GRENZEN.nachrichtBytes);
        return this.anAlle(r, '{"v":1,"typ":"nachricht","von":"' + g.id + '","wert":' + w + "}", g);
      }
      case "profil": {
        const p = wertText(n.profil);
        pruefe(bytes(p) <= GRENZEN.profilBytes);
        if (p === g.profil) return;
        g.profil = p;
        return this.anAlle(r, '{"v":1,"typ":"gast","gast":' + this.gastText(g) + "}", g);
      }
      case "zuschauen":
        pruefe(typeof n.zuschauen === "boolean");
        if (n.zuschauen === g.zuschauen) return;
        g.zuschauen = n.zuschauen;
        v.maxBytes = g.zuschauen ? DRAHT_ZUSCHAUER : DRAHT_VOLL;
        return this.anAlle(r, '{"v":1,"typ":"gast","gast":' + this.gastText(g) + "}", g);
      case "lege": case "frei": case "entferne": return this.schreibe(g, n);
      default: pruefe(false);
    }
  }

  /** Zustand ändern: Hier entsteht die eine Reihenfolge für alle. Der Schreiber bekommt eine Quittung, die anderen die Änderung. */
  schreibe(g, n) {
    pruefe(Number.isSafeInteger(n.nr) && n.nr > 0);
    const r = g.raum;
    const quittung = (ok) => g.v.sende('{"v":1,"typ":"quittung","nr":' + n.nr + ',"ok":' + ok + "}");
    if (n.nr <= g.nr) return quittung(true);   // schon verarbeitet (nach einem Abbruch noch einmal geschickt)
    let paare = new Map(), weg = [];
    const ersetze = n.typ === "lege" && n.ersetze === true;
    if (n.typ === "lege") {
      // ein Schritt: legen und entfernen zusammen (was das Programm in einem Rückruf schreibt, kommt so auch bei allen an)
      paare = eintraege(n.paare);
      if (n.weg !== undefined) {
        pruefe(Array.isArray(n.weg) && n.weg.length <= GRENZEN.schluessel && n.weg.every((s) => typeof s === "string"));
        weg = [...new Set(n.weg.map(wohl))];
        pruefe(!weg.some((s) => paare.has(s)));
      }
    } else {
      pruefe(typeof n.schluessel === "string");
      const s = wohl(n.schluessel);
      if (n.typ === "entferne") weg = [s]; else paare.set(s, wertText(n.wert));
    }
    g.nr = n.nr;
    if (g.zuschauen) return quittung(false);
    if (n.typ === "frei" && r.stand.has(paare.keys().next().value)) return quittung(false);
    weg = ersetze ? [] : weg.filter((s) => r.stand.has(s));
    if (!ersetze && paare.size + weg.length === 0) return quittung(true);
    let b = ersetze ? 0 : r.bytes, anzahl = ersetze ? 0 : r.stand.size;
    for (const [k, t] of paare) {
      const alt = ersetze ? undefined : r.stand.get(k);
      b += gewicht(k, t) - (alt === undefined ? 0 : gewicht(k, alt));
      if (alt === undefined) anzahl++;
    }
    for (const k of weg) b -= gewicht(k, r.stand.get(k));
    // Einzeln passt jede Änderung (das Programm prüft vorher); zwei gleichzeitige können zusammen zu viel sein
    if (b > GRENZEN.zustandBytes || anzahl > GRENZEN.schluessel || !this.platz(b - r.bytes, r.wo)) return quittung(false);
    if (ersetze) r.stand = paare; else for (const [k, t] of paare) r.stand.set(k, t);
    for (const k of weg) r.stand.delete(k);
    this.bytes += b - r.bytes;
    r.bytes = b;
    r.beschrieben = true;
    quittung(true);
    this.anAlle(r, '{"v":1,"typ":"zustand","von":"' + g.id + '","paare":' + paareText(paare)
      + (weg.length ? ',"weg":' + JSON.stringify(weg) : "") + (ersetze ? ',"ersetze":true' : "") + "}", g);
  }
}
