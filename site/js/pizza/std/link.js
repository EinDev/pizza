// pizza-Interpreter · Standardbibliothek: Link (App-Links mit Werten, SPEC §11.5, K-205 … K-207)
// Abschnitt von site/js/pizza.js (gemeinsamer Gültigkeitsbereich; Reihenfolge und Bau: scripts/baue-pizza.js).
//
// Die Hülle gibt Basis (Adresse des App-Links ohne Werte, null = keine) und die geprüften Werte vor (optionen.link); geändert wird
// die Adresse nur über onLink. Prüfung und Kodierung stehen genauso in laufzeit/src/link.rs, der Leser der Seite in ui/src/teilen.js.

const LINK_WERT_MAX = 500;    // Zeichen je Wert
const LINK_WERTE_MAX = 8192;  // Zeichen aller Werte in der Adresse (raum=ABCD&…)

const LINK_M = tabelle({
  'werte': function () { return new Map(this.linkStand()); },
  'wert': function (m, pos, ben) {
    const k = this.linkSchluessel(arg(pos, ben, 0, 'schlüssel'));
    const w = this.linkStand().get(k);
    if (w !== undefined) return w;
    const e = arg(pos, ben, 1, 'ersatz');
    return e === undefined ? null : e;
  },
  'mit': function (m, pos, ben) {
    const t = this.linkText(this.linkWerte(arg(pos, ben, 0, 'werte'), 'mit'));
    this.linkStand();
    return this.linkBasis === null ? null : this.linkBasis + (t === '' ? '' : '&' + t);
  },
  // wirkt nur im App-Link; dieselben Werte noch einmal: nichts
  'setze': function (m, pos, ben) {
    const neu = this.linkWerte(arg(pos, ben, 0, 'werte'), 'setze');
    const t = this.linkText(neu);
    if (t === this.linkText(this.linkStand())) return null;
    let ok = false;
    if (this.onLink !== null) { try { ok = this.onLink(t) === true; } catch (e) { ok = false; } }
    if (ok) this.linkAktuell = neu;
    this.emit({ typ: 'link', werte: t, ok });
    return null;
  }
});

class LinkLaufzeit {
  /** Werte der Adresse (Map Text → Text), beim ersten Zugriff aus optionen.link */
  linkStand() {
    if (this.linkAktuell === null) {
      const o = this.linkOpt, m = new Map();
      this.linkBasis = o !== null && typeof o.basis === 'string' && o.basis !== '' ? o.basis : null;
      if (o !== null && Array.isArray(o.werte)) {
        for (const p of o.werte) if (Array.isArray(p) && typeof p[0] === 'string' && typeof p[1] === 'string') m.set(p[0], p[1]);
      }
      this.linkAktuell = m;
    }
    return this.linkAktuell;
  }
  linkSchluessel(k) {
    if (typeof k !== 'string') throw this.ananas('TypAnanas', 'Schlüssel eines Links müssen Texte sein, nicht ' + this.darstellung(k === undefined ? null : k) + '.');
    return k;
  }
  /** Speisekarte → geprüfte Werte; karton lässt den Schlüssel weg, alles andere wird Text wie bei Bote.sage */
  linkWerte(s, wo) {
    const r = new Map();
    if (s === undefined) return r;
    if (!(s instanceof Map)) throw this.ananas('TypAnanas', 'Link.' + wo + '() braucht eine Speisekarte, nicht ' + this.darstellung(s) + '.');
    for (const [k, w] of Array.from(s)) {
      this.linkSchluessel(k);
      if (!/^[a-z][a-z0-9-]{0,31}$/.test(k)) throw this.ananas('LaufzeitAnanas', 'Ungültiger Link-Schlüssel \'' + k + '\' (erlaubt: a–z, 0–9, \'-\', 1–32 Zeichen, am Anfang a–z).');
      if (k === 'app' || k === 'h') throw this.ananas('LaufzeitAnanas', 'Der Link-Schlüssel \'' + k + '\' ist vergeben.');
      if (w === null || w === undefined) continue;
      const t = this.text(w);
      let n = 0;
      if (t.length > LINK_WERT_MAX) for (const _ of t) if (++n > LINK_WERT_MAX) throw this.ananas('LaufzeitAnanas', 'Der Link-Wert für \'' + k + '\' ist zu lang (höchstens 500 Zeichen).');
      r.set(k, t);
    }
    if (this.linkText(r).length > LINK_WERTE_MAX) throw this.ananas('LaufzeitAnanas', 'Der Link ist zu lang (höchstens 8192 Zeichen für alle Werte).');
    return r;
  }
  /** raum=ABCD&name=K%C3%A4se – kodiert ist alles außer A–Z a–z 0–9 - _ . ~ */
  linkText(m) {
    const teile = [];
    for (const [k, w] of m) {
      let t = k + '=';
      for (const b of new TextEncoder().encode(w)) {
        t += b >= 97 && b <= 122 || b >= 65 && b <= 90 || b >= 48 && b <= 57 || b === 45 || b === 95 || b === 46 || b === 126
          ? String.fromCharCode(b) : '%' + (b < 16 ? '0' : '') + b.toString(16).toUpperCase();
      }
      teile.push(t);
    }
    return teile.join('&');
  }
}
laufzeitTeil(LinkLaufzeit);
