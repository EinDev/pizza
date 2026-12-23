// pizza-Interpreter · Stammtisch: Räume für mehrere Gäste (SPEC §19, K-200 … K-204)
// Abschnitt von site/js/pizza.js (gemeinsamer Gültigkeitsbereich; Reihenfolge und Bau: scripts/baue-pizza.js).
//
// Hier liegt die ganze Raumlogik (bestätigter Stand, offene Schreibvorgänge, Rückkehr); der Host ist nur ein Rohr zum Dienst:
// Befehle hinaus (verbinde, sende, trenne), Ereignisse herein (verbunden, getrennt, fehlt, dienst). Die Wasm-Laufzeit macht
// Schritt für Schritt dasselbe (laufzeit/src/stammtisch.rs) – jede Änderung gehört in beide.

const TISCH_NACHRICHT_MAX = 16 * 1024, TISCH_ZUSTAND_MAX = 256 * 1024, TISCH_SCHLUESSEL_MAX = 2000, TISCH_PROFIL_MAX = 1024, TISCH_EBENEN = 100;
const TISCH_UNTERWEGS = 8;     // so viele Schreibvorgänge dürfen auf Quittung warten; weitere werden zusammengefasst
const TISCH_STAPEL = 256;      // Ereignisse je Abholung, dann ist die Oberfläche wieder dran

// Reihenfolge nach Codepunkten (= Bytes in UTF-8, wie die Wasm-Laufzeit); < vergleicht UTF-16
function nachCodepunkten(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    let x = a.charCodeAt(i), y = b.charCodeAt(i);
    if (x === y) continue;
    // Surrogate (ab U+10000) hinter U+E000 … U+FFFF einordnen
    if (x >= 0xD800 && y >= 0xD800) { x = x >= 0xE000 ? x - 0x800 : x + 0x2000; y = y >= 0xE000 ? y - 0x800 : y + 0x2000; }
    return x - y;
  }
  return a.length - b.length;
}

// Nach Schlüsseln sortierte Zuordnung (feste Reihenfolge in beiden Motoren)
class TischKarte {
  constructor() { this.k = []; this.w = []; }
  platz(s) {
    let a = 0, b = this.k.length;
    while (a < b) { const m = (a + b) >> 1; if (nachCodepunkten(this.k[m], s) < 0) a = m + 1; else b = m; }
    return a;
  }
  hole(s) { const i = this.platz(s); return i < this.k.length && this.k[i] === s ? this.w[i] : undefined; }
  setze(s, w) {
    const i = this.platz(s);
    if (i < this.k.length && this.k[i] === s) this.w[i] = w; else { this.k.splice(i, 0, s); this.w.splice(i, 0, w); }
  }
  weg(s) { const i = this.platz(s); if (i < this.k.length && this.k[i] === s) { this.k.splice(i, 1); this.w.splice(i, 1); } }
  kopie() { const r = new TischKarte(); r.k = this.k.slice(); r.w = this.w.slice(); return r; }
  text() { return '[' + this.k.map((s, i) => '[' + JSON.stringify(s) + ',' + this.w[i] + ']').join(',') + ']'; }
}
const tischGewicht = (s, w) => utf8Laenge(JSON.stringify(s)) + utf8Laenge(w);

class Tisch {
  constructor(bereich) {
    this.bereich = bereich;
    this.abh = null;               // Bindungen, die hier lesen: Felder „raum“ und „zustand“
    this.beiStatus = null; this.beiGaesten = null; this.beiNachricht = null; this.beiAenderung = null;
    this.verbindung = 0;           // zählt je betrete; Ereignisse älterer Verbindungen gelten nicht
    this.gemeldet = 'zu';          // zuletzt an beiStatus gemeldet
    this.node = null;              // Stelle des letzten betrete (für W0105)
    this.leere();
  }
  leere() {
    this.status = 'zu'; this.grund = null;
    this.code = null; this.ich = null; this.marke = null; this.neu = false; this.platz = 0;
    this.profil = 'null'; this.zuschauen = false;
    this.gaeste = [];              // { id, platz, profil (JSON-Text), zuschauen }
    this.gaesteNeu = false;
    this.stand = new TischKarte(); // vom Dienst bestätigt; Werte als JSON-Text
    this.offen = [];               // eigene Schreibvorgänge ohne Quittung: { nr, frei, paare, weg, ersetze, unterwegs }
    this.sicht = new TischKarte(); // bestätigt + offen = was das Programm sieht
    this.sichtBytes = 0;
    this.nr = 0;
    this.neues = new TischKarte(); // Schlüssel → { von, alt }: noch nicht gemeldete Änderungen (alt = zuletzt gemeldet)
  }
  drin() { return this.status === 'offen' || this.status === 'getrennt'; }
  // Wert eines Schlüssels aus bestätigtem Stand und offenen Schreibvorgängen (undefined = keiner)
  wertVon(s) {
    for (let i = this.offen.length - 1; i >= 0; i--) {
      const o = this.offen[i];
      if (o.frei) continue;
      const w = o.paare.hole(s);
      if (w !== undefined) return w;
      if (o.ersetze || o.weg.hole(s) !== undefined) return undefined;
    }
    return this.stand.hole(s);
  }
}

const TISCH_M = tabelle({
  'beiStatus': function (t, pos) { t.beiStatus = this.uiFunktion(pos[0], 'beiStatus'); return t; },
  'beiGaesten': function (t, pos) { t.beiGaesten = this.uiFunktion(pos[0], 'beiGaesten'); return t; },
  'beiNachricht': function (t, pos) { t.beiNachricht = this.uiFunktion(pos[0], 'beiNachricht'); return t; },
  'beiAenderung': function (t, pos) { t.beiAenderung = this.uiFunktion(pos[0], 'beiAenderung'); return t; },
  'betrete': function (t, pos, ben, node) {
    const c = arg(pos, ben, 0, 'code');
    const roh = c === undefined || c === null ? '' : this.text(c);
    const code = roh.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '').replace(/[a-z]/g, (x) => x.toUpperCase());
    if (!/^(?:[A-HJ-NP-Z2-9]{4})?$/.test(code)) throw this.ananas('LaufzeitAnanas', 'Ungültiger Raumcode \'' + roh + '\' (vier Zeichen: A–Z ohne I und O, 2–9).');
    const p = arg(pos, ben, 1, 'profil');
    const profil = this.tischWert(p === undefined ? null : p, TISCH_PROFIL_MAX, 'Das Profil ist zu groß (höchstens 1 KiB).');
    const z = arg(pos, ben, 2, 'zuschauen');
    const zuschauen = z === undefined ? false : this.bool(z);
    this.tischVerlasse(t);
    t.node = node;
    t.verbindung++;
    if (!this.tischTu('{"tu":"verbinde","nr":' + t.verbindung + '}')) { this.tischFehlt(t); return t; }
    if (code !== '') t.code = code;
    t.profil = profil; t.zuschauen = zuschauen;
    t.status = 'verbindet';
    this.uiSchmutzig(t, 'raum');
    return t;
  },
  'verlasse': function (t) { this.tischVerlasse(t); return t; },
  'status': function (t) { this.uiLies(t, 'raum'); return t.status; },
  'grund': function (t) { this.uiLies(t, 'raum'); return t.grund; },
  'code': function (t) { this.uiLies(t, 'raum'); return t.drin() ? t.code : null; },
  'ich': function (t) { this.uiLies(t, 'raum'); return t.ich; },
  'istNeu': function (t) { this.uiLies(t, 'raum'); return t.neu; },
  'gaeste': function (t) {
    this.uiLies(t, 'raum');
    return t.gaeste.map((g) => new Map([['id', g.id], ['platz', g.platz], ['profil', this.auslagern(JSON.parse(g.profil))], ['zuschauen', g.zuschauen]]));
  },
  'setzeProfil': function (t, pos) {
    const p = this.tischWert(pos.length ? pos[0] : null, TISCH_PROFIL_MAX, 'Das Profil ist zu groß (höchstens 1 KiB).');
    if (t.status === 'zu' || p === t.profil) return t;
    t.profil = p;
    this.tischIchNeu(t);
    if (t.status === 'offen') this.tischSende(t, '{"v":1,"typ":"profil","profil":' + p + '}');
    return t;
  },
  'setzeZuschauen': function (t, pos) {
    const z = this.bool(pos.length ? pos[0] : null);
    if (t.status === 'zu' || z === t.zuschauen) return t;
    this.tischSchicke(t, true);   // was vorher geschrieben wurde, zählt noch
    t.zuschauen = z;
    this.tischIchNeu(t);
    if (t.status === 'offen') this.tischSende(t, '{"v":1,"typ":"zuschauen","zuschauen":' + z + '}');
    return t;
  },
  'sende': function (t, pos) {
    const w = this.tischWert(pos.length ? pos[0] : null, TISCH_NACHRICHT_MAX, 'Die Nachricht ist zu groß (höchstens 16 KiB).');
    if (t.status !== 'offen') return t;
    this.tischSchicke(t, true);   // erst der Zustand, dann die Nachricht dazu
    this.tischSende(t, '{"v":1,"typ":"sende","wert":' + w + '}');
    return t;
  },
  'lege': function (t, pos) {
    const s = this.tischSchluessel(pos[0]), w = this.tischWert(pos.length > 1 ? pos[1] : null, TISCH_ZUSTAND_MAX, null);
    const paare = new TischKarte(), weg = new TischKarte();
    if (w === 'null') weg.setze(s, ''); else paare.setze(s, w);
    this.tischSchreibe(t, paare, weg, false);
    return t;
  },
  'legeAlle': function (t, pos, ben) {
    const m = pos[0];
    if (!(m instanceof Map)) throw this.ananas('TypAnanas', 'legeAlle() braucht eine Speisekarte, nicht ' + this.darstellung(m === undefined ? null : m) + '.');
    const e = arg(pos, ben, 1, 'ersetze'), ersetze = e === undefined ? false : this.bool(e);
    const paare = new TischKarte(), weg = new TischKarte();
    for (const [s, v] of m) {
      this.tischSchluessel(s);
      const w = this.tischWert(v, TISCH_ZUSTAND_MAX, null);
      if (w !== 'null') paare.setze(s, w); else if (!ersetze) weg.setze(s, '');
    }
    this.tischSchreibe(t, paare, weg, ersetze);
    return t;
  },
  'entferne': function (t, pos) {
    const weg = new TischKarte();
    weg.setze(this.tischSchluessel(pos[0]), '');
    this.tischSchreibe(t, new TischKarte(), weg, false);
    return t;
  },
  'legeWennFrei': function (t, pos) {
    const s = this.tischSchluessel(pos[0]), w = this.tischWert(pos.length > 1 ? pos[1] : null, TISCH_ZUSTAND_MAX, null);
    if (!t.drin() || t.zuschauen || w === 'null' || t.sicht.hole(s) !== undefined) return t;
    // schon gefragt, noch keine Antwort
    if (t.offen.some((o) => o.frei && o.paare.k[0] === s)) return t;
    const paare = new TischKarte();
    paare.setze(s, w);
    this.tischPlatz(t, t.sichtBytes + tischGewicht(s, w), t.sicht.k.length + 1);
    t.offen.push({ nr: ++t.nr, frei: true, paare, weg: new TischKarte(), ersetze: false, unterwegs: false });
    return t;
  },
  'hole': function (t, pos, ben) {
    const s = this.tischSchluessel(pos[0]);
    this.uiLies(t, 'zustand');
    const w = t.sicht.hole(s);
    if (w !== undefined) return this.auslagern(JSON.parse(w));
    const e = arg(pos, ben, 1, 'ersatz');
    return e === undefined ? null : e;
  },
  'schlüssel': function (t) { this.uiLies(t, 'zustand'); return t.sicht.k.slice(); },
  'alsText': function (t) { return this.text(t); }
});

// Laufzeit: Stammtisch
class LaufzeitStammtisch {
  neuerTisch(pos, ben) {
    const b = arg(pos, ben, 0, 'bereich');
    const bereich = b === undefined || b === null ? '' : this.text(b);
    if (!/^[a-z0-9-]{1,40}$/.test(bereich)) throw this.ananas('LaufzeitAnanas', 'Ungültiger Bereich \'' + bereich + '\' (erlaubt: a–z, 0–9, \'-\', 1–40 Zeichen).');
    if (this.tisch !== null) throw this.ananas('LaufzeitAnanas', 'Es gibt nur einen Stammtisch pro Programm.');
    return this.tisch = new Tisch(bereich);
  }
  tischSchluessel(s) {
    if (typeof s !== 'string') throw this.ananas('TypAnanas', 'Schlüssel am Stammtisch müssen Texte sein, nicht ' + this.darstellung(s === undefined ? null : s) + '.');
    return s;
  }
  // Pizza-Wert → JSON-Text (Wertform K-080), geprüft auf Größe und Tiefe; text === null: Grenze des Zustands (prüft tischPlatz)
  tischWert(v, max, text) {
    const j = this.einlagern(v);
    if (!this.tischFlach(j, TISCH_EBENEN)) throw this.ananas('LaufzeitAnanas', 'Der Wert ist zu tief geschachtelt (höchstens 100 Ebenen).');
    const t = JSON.stringify(j);
    if (text !== null && utf8Laenge(t) > max) throw this.ananas('LaufzeitAnanas', text);
    return t;
  }
  tischFlach(j, rest) {
    if (j === null || typeof j !== 'object') return true;
    if (rest === 0) return false;
    if (Array.isArray(j)) return j.every((x) => this.tischFlach(x, rest - 1));
    return j.speisekarte.every((p) => this.tischFlach(p[1], rest - 1));
  }
  tischPlatz(t, bytes, anzahl) {
    for (const o of t.offen) if (o.frei) { bytes += tischGewicht(o.paare.k[0], o.paare.w[0]); anzahl++; }
    if (bytes > TISCH_ZUSTAND_MAX || anzahl > TISCH_SCHLUESSEL_MAX) throw this.ananas('LaufzeitAnanas', 'Der Zustand am Stammtisch ist voll (höchstens 256 KiB und 2000 Schlüssel).');
  }

  // Befehl an den Host; false = kein Stammtisch da
  tischTu(befehl) {
    if (this.stammtischListe !== null) { this.emit({ typ: 'stammtisch', befehl: JSON.parse(befehl) }); return true; }
    if (this.onStammtisch === null) return false;
    try { return this.onStammtisch(befehl) !== false; } catch (e) { return false; }
  }
  tischSende(t, n) { this.tischTu('{"tu":"sende","nr":' + t.verbindung + ',"n":' + n + '}'); }
  // Nächstes Ereignis des Hosts (ohne Warten) oder null
  tischNaechstes() {
    let ev = null;
    if (this.stammtischListe !== null) ev = this.stammtischPos < this.stammtischListe.length ? this.stammtischListe[this.stammtischPos++] : null;
    else if (this.onStammtischLies !== null) { try { ev = this.onStammtischLies(); if (typeof ev === 'string') ev = JSON.parse(ev); } catch (e) { ev = {}; } }
    return ev === undefined || ev === null ? null : ev;
  }

  tischFehlt(t) {
    this.tischZu(t, 'nicht erreichbar');
    if (this.w0105) return;
    this.w0105 = true;
    this.warnung('W0105', 'Kein Stammtisch verfügbar – der Raum bleibt zu.', t.node);
  }
  tischVerlasse(t) {
    if (t.status !== 'zu') { this.tischSchicke(t, true); this.tischTu('{"tu":"trenne","nr":' + t.verbindung + '}'); }
    this.tischZu(t, null);
  }
  // Raum vergessen; meldet Status und Gäste, aber nicht jeden Schlüssel
  tischZu(t, grund) {
    const gaeste = t.gaeste.length > 0;
    t.leere();
    t.grund = grund; t.gaesteNeu = gaeste;
    this.uiSchmutzig(t, 'raum'); this.uiSchmutzig(t, 'zustand');
  }
  // Eigenes Profil oder Zuschauen geändert: in der Gästeliste sofort
  tischIchNeu(t) {
    const g = t.gaeste.find((x) => x.id === t.ich);
    if (g === undefined) return;
    g.profil = t.profil; g.zuschauen = t.zuschauen;
    t.gaesteNeu = true;
    this.uiSchmutzig(t, 'raum');
  }

  // Eigener Schreibvorgang (ein Schritt): gilt hier sofort, geht beim nächsten Abholen hinaus. Was nichts ändert, bleibt weg.
  tischSchreibe(t, paare, weg, ersetze) {
    if (!t.drin() || t.zuschauen) return;
    const sicht = t.sicht;
    if (ersetze) {
      if (paare.k.length === sicht.k.length && paare.k.every((s, i) => s === sicht.k[i] && paare.w[i] === sicht.w[i])) return;
    } else {
      const p = new TischKarte(), w = new TischKarte();
      paare.k.forEach((s, i) => { if (sicht.hole(s) !== paare.w[i]) p.setze(s, paare.w[i]); });
      weg.k.forEach((s) => { if (sicht.hole(s) !== undefined) w.setze(s, ''); });
      paare = p; weg = w;
      if (paare.k.length + weg.k.length === 0) return;
    }
    let bytes = ersetze ? 0 : t.sichtBytes, anzahl = ersetze ? 0 : sicht.k.length;
    paare.k.forEach((s, i) => {
      const alt = ersetze ? undefined : sicht.hole(s);
      bytes += tischGewicht(s, paare.w[i]) - (alt === undefined ? 0 : tischGewicht(s, alt));
      if (alt === undefined) anzahl++;
    });
    if (paare.k.length > 0) this.tischPlatz(t, bytes, anzahl);
    const betroffen = ersetze ? sicht.k.concat(paare.k) : paare.k.concat(weg.k);
    const l = t.offen.length > 0 ? t.offen[t.offen.length - 1] : null;
    if (l !== null && !l.frei && !l.unterwegs) {
      // noch nicht hinausgegangen: zusammenfassen
      if (ersetze) { l.paare = paare.kopie(); l.weg = new TischKarte(); l.ersetze = true; }
      else {
        paare.k.forEach((s, i) => { l.paare.setze(s, paare.w[i]); l.weg.weg(s); });
        weg.k.forEach((s) => { l.paare.weg(s); if (!l.ersetze) l.weg.setze(s, ''); });
      }
    } else t.offen.push({ nr: ++t.nr, frei: false, paare: paare.kopie(), weg, ersetze, unterwegs: false });
    this.tischRechne(t, betroffen, t.ich);
  }
  // Sicht für diese Schlüssel neu bestimmen; echte Änderungen vormerken
  tischRechne(t, schluessel, von) {
    let anders = false;
    for (const s of schluessel) {
      const alt = t.sicht.hole(s), w = t.wertVon(s);
      if (alt === w) continue;
      anders = true;
      if (alt !== undefined) t.sichtBytes -= tischGewicht(s, alt);
      if (w === undefined) t.sicht.weg(s); else { t.sicht.setze(s, w); t.sichtBytes += tischGewicht(s, w); }
      // gemeldet wird nur, was sich gegenüber der letzten Meldung geändert hat (hin und zurück ist keine Änderung)
      const n = t.neues.hole(s);
      if (n === undefined) t.neues.setze(s, { von, alt });
      else if (n.alt === w) t.neues.weg(s);
      else n.von = von;
    }
    if (anders) this.uiSchmutzig(t, 'zustand');
  }
  // Offene Schreibvorgänge hinausschicken; ohne `alle` nur, solange wenige unterwegs sind (der Rest fasst sich zusammen)
  tischSchicke(t, alle) {
    if (t.status !== 'offen') return;
    let n = 0;
    for (const o of t.offen) {
      if (o.unterwegs) { n++; continue; }
      if (!alle && n >= TISCH_UNTERWEGS) return;
      n++;
      o.unterwegs = true;
      this.tischSende(t, o.frei ? '{"v":1,"typ":"frei","nr":' + o.nr + ',"schluessel":' + JSON.stringify(o.paare.k[0]) + ',"wert":' + o.paare.w[0] + '}'
        : '{"v":1,"typ":"lege","nr":' + o.nr + ',"paare":' + o.paare.text() + (o.weg.k.length ? ',"weg":' + JSON.stringify(o.weg.k) : '') + (o.ersetze ? ',"ersetze":true' : '') + '}');
    }
  }

  // Ereignisse des Hosts abholen und melden (in bediene und vor jedem Herd-Takt). zu() = Fenster ist inzwischen geschlossen.
  // → true, wenn noch mehr warten kann
  tischAbholen(node, zu) {
    const t = this.tisch;
    for (let i = 0; ; i++) {
      this.tischMelde(t, node, zu);
      this.tischSchicke(t, false);
      if (zu()) return false;
      if (i === TISCH_STAPEL) return true;
      const ev = this.tischNaechstes();
      if (ev === null) return false;
      // K-087: jedes Ereignis von außen beginnt mit frischem Schrittbudget (eigene Schreibvorgänge nicht)
      this.limitBasis = this.schritte;
      this.neuGrenze();
      this.tischEreignis(t, ev, node);
    }
  }
  // Vorgemerkte Meldungen: erst der Status, dann die Gäste, dann die Schlüssel der Reihe nach
  tischMelde(t, node, zu) {
    while (!zu()) {
      if (t.status !== t.gemeldet) {
        t.gemeldet = t.status;
        if (t.beiStatus !== null) this.rufe(t.beiStatus, [t.status], null, node);
      } else if (t.gaesteNeu) {
        t.gaesteNeu = false;
        if (t.beiGaesten !== null) this.rufe(t.beiGaesten, [], null, node);
      } else if (t.neues.k.length > 0) {
        if (t.beiAenderung === null) { t.neues = new TischKarte(); continue; }
        const s = t.neues.k[0], von = t.neues.w[0].von, w = t.sicht.hole(s);
        t.neues.weg(s);
        this.rufe(t.beiAenderung, [s, w === undefined ? null : this.auslagern(JSON.parse(w)), von], null, node);
      } else return;
    }
  }
  tischEreignis(t, ev, node) {
    if (ev.nr !== t.verbindung || t.status === 'zu') return;
    switch (ev.typ) {
      case 'verbunden':
        return this.tischBetrete(t, false);
      case 'getrennt':
        if (t.status !== 'offen') return;
        t.status = 'getrennt';
        return this.uiSchmutzig(t, 'raum');
      case 'fehlt':
        if (t.marke === null) this.tischFehlt(t);
        return;
      case 'dienst':
        if (ev.n !== null && typeof ev.n === 'object') this.tischDienst(t, ev.n, node);
    }
  }
  tischBetrete(t, mitStand) {
    let n = '{"v":1,"typ":"betrete","bereich":' + JSON.stringify(t.bereich) + ',"code":' + JSON.stringify(t.code === null ? '' : t.code)
      + ',"profil":' + t.profil + ',"zuschauen":' + t.zuschauen;
    if (t.marke !== null) n += ',"marke":' + JSON.stringify(t.marke) + ',"platz":' + t.platz;
    if (mitStand) n += ',"stand":' + t.stand.text();
    this.tischSende(t, n + '}');
  }
  tischDienst(t, n, node) {
    switch (n.typ) {
      case 'raum': return this.tischRaum(t, n);
      case 'unbekannt':
        // Der Dienst hat neu begonnen: Raum aus dem bestätigten Stand wiederherstellen
        if (t.marke !== null && t.status === 'getrennt') this.tischBetrete(t, true);
        return;
      case 'abgelehnt':
        // Ein Rückkehrer versucht es bei Überlast weiter (der Host verbindet neu); sonst ist hier Schluss
        if (t.marke !== null && n.grund !== 'voll') return;
        this.tischTu('{"tu":"trenne","nr":' + t.verbindung + '}');
        return this.tischZu(t, n.grund === 'voll' ? 'voll' : 'überlastet');
    }
    if (t.status !== 'offen') return;
    switch (n.typ) {
      case 'gast': {
        const g = this.tischGast(n.gast), i = t.gaeste.findIndex((x) => x.id === g.id);
        if (i < 0) t.gaeste.push(g); else t.gaeste[i] = g;
        t.gaesteNeu = true;
        return this.uiSchmutzig(t, 'raum');
      }
      case 'ging':
        t.gaeste = t.gaeste.filter((x) => x.id !== n.id);
        t.gaesteNeu = true;
        return this.uiSchmutzig(t, 'raum');
      case 'nachricht':
        if (t.beiNachricht !== null) this.rufe(t.beiNachricht, [this.auslagern(n.wert), n.von], null, node);
        return;
      case 'zustand': {
        const o = { paare: this.tischPaare(n.paare), weg: new TischKarte(), ersetze: n.ersetze === true };
        for (const s of n.weg || []) o.weg.setze(s, '');
        return this.tischRechne(t, this.tischUebernimm(t, o), n.von);
      }
      case 'quittung': {
        const i = t.offen.findIndex((o) => o.nr === n.nr);
        if (i < 0) return;
        const o = t.offen.splice(i, 1)[0];
        const betroffen = n.ok === true ? this.tischUebernimm(t, o) : o.ersetze ? t.sicht.k.concat(t.stand.k) : o.paare.k.concat(o.weg.k);
        return this.tischRechne(t, betroffen, n.ok === true ? t.ich : null);
      }
    }
  }
  tischPaare(liste) {
    const r = new TischKarte();
    for (const p of liste) r.setze(p[0], JSON.stringify(p[1]));
    return r;
  }
  tischGast(g) { return { id: g.id, platz: g.platz, profil: JSON.stringify(g.profil), zuschauen: g.zuschauen === true }; }
  // Schreibvorgang in den bestätigten Stand übernehmen → betroffene Schlüssel
  tischUebernimm(t, o) {
    let r = o.paare.k.concat(o.weg.k);
    if (o.ersetze) { r = t.stand.k.concat(t.sicht.k, r); t.stand = o.paare.kopie(); }
    else {
      o.paare.k.forEach((s, i) => t.stand.setze(s, o.paare.w[i]));
      o.weg.k.forEach((s) => t.stand.weg(s));
    }
    return r;
  }
  // Antwort auf betrete: der ganze Raum. Beim ersten Mal gilt er einfach, nach einer Rückkehr wird nur der Unterschied gemeldet.
  tischRaum(t, n) {
    const zurueck = t.marke !== null, gaeste = n.gaeste.map((g) => this.tischGast(g));
    const gaesteText = (l) => JSON.stringify(l.map((g) => [g.id, g.platz, g.profil, g.zuschauen]));
    if (!zurueck || gaesteText(gaeste) !== gaesteText(t.gaeste)) t.gaesteNeu = true;
    t.gaeste = gaeste;
    t.status = 'offen'; t.code = n.code; t.ich = n.ich; t.marke = n.marke;
    const g = gaeste.find((x) => x.id === n.ich);
    if (g !== undefined) {
      t.platz = g.platz;
      // seit dem betrete geändert
      if (g.profil !== t.profil) { g.profil = t.profil; this.tischSende(t, '{"v":1,"typ":"profil","profil":' + t.profil + '}'); }
      if (g.zuschauen !== t.zuschauen) { g.zuschauen = t.zuschauen; this.tischSende(t, '{"v":1,"typ":"zuschauen","zuschauen":' + t.zuschauen + '}'); }
    }
    if (!zurueck) t.neu = n.neu === true;
    this.uiSchmutzig(t, 'raum');
    const alt = t.stand;
    t.stand = this.tischPaare(n.stand);
    // Was der Dienst schon hat, steckt im Stand; den Rest noch einmal schicken
    t.offen = t.offen.filter((o) => o.nr > n.bestaetigt);
    for (const o of t.offen) o.unterwegs = false;
    this.tischRechne(t, alt.k.concat(t.sicht.k, t.stand.k), null);
    if (!zurueck) t.neues = new TischKarte();
  }
}
laufzeitTeil(LaufzeitStammtisch);
