// pizza-Interpreter · Typprüfung, Textform, Vergleiche und Operatoren
// Abschnitt von site/js/pizza.js (gemeinsamer Gültigkeitsbereich; Reihenfolge und Bau: scripts/baue-pizza.js).

// Laufzeit: Typprüfung, Textform, Vergleiche & Operatoren
class LaufzeitTypen {
  // ---------- Typprüfung ----------
  pruefeTyp(typ, v, name) {
    if (typ === null || typ.feld) return;
    let was;
    switch (typ.name) {
      case 'salami':
        if (typeof v === 'number' && Number.isInteger(v)) return;
        was = typeof v === 'number' ? 'keine Ganzzahl' : 'keine Zahl';
        break;
      case 'funghi': if (typeof v === 'number') return; was = 'keine Zahl'; break;
      case 'margherita': if (typeof v === 'string' || v === null) return; was = 'kein Text'; break;
      case 'diavolo': if (typeof v === 'boolean') return; was = 'kein Wahrheitswert'; break;
      case 'hawaii': throw this.panik();
      case 'Dauer': if (v === null || v instanceof Dauer) return; was = 'keine Dauer'; break;
      case 'Vorratskammer':
        if (this.klassen.has(typ.name)) { const k = this.klassen.get(typ.name); if (v === null || this.instanzVon(v, k)) return; was = 'kein(e) ' + k.name; break; }
        if (v === null || v instanceof Kammer) return;
        was = 'keine Vorratskammer';
        break;
      case 'Stammtisch':
        if (this.klassen.has(typ.name)) { const k = this.klassen.get(typ.name); if (v === null || this.instanzVon(v, k)) return; was = 'kein(e) ' + k.name; break; }
        if (v === null || v instanceof Tisch) return;
        was = 'kein(e) Stammtisch';
        break;
      case 'Zufall':
        if (v === null || v instanceof ZufallGen || this.klassen.has('Zufall')) return;
        was = 'kein Zufall';
        break;
      case 'Theke': case 'Zutat': case 'Schild': case 'Knopf': case 'Eingabe': case 'Haken': case 'Stapel': case 'Reihe':
      case 'Takt': case 'Fortschritt': case 'Abschnitt': case 'Tabelle': case 'Reiter': case 'Auswahl': case 'Tastatur': case 'Verweis':
      case 'Raster': case 'Dialog': case 'Ueberzug': {
        if (this.klassen.has(typ.name) || v === null) {
          const k = this.klassen.get(typ.name);
          if (k === undefined || v === null || this.instanzVon(v, k)) return;
          was = 'kein(e) ' + k.name;
          break;
        }
        if (typ.name === 'Theke' ? v instanceof UiTheke : (v instanceof UiZutat && (typ.name === 'Zutat' || UI_ART_NAME[v.art] === typ.name))) return;
        was = 'kein(e) ' + typ.name;
        break;
      }
      case 'Herd': case 'Teil': case 'Form': case 'Bildchen': case 'Modell': {
        if (this.klassen.has(typ.name) || v === null) {
          const k = this.klassen.get(typ.name);
          if (k === undefined || v === null || this.instanzVon(v, k)) return;
          was = 'kein(e) ' + k.name;
          break;
        }
        if (herdKlasseVon(v) === typ.name && !(v instanceof HerdKomp)) return;
        was = 'kein(e) ' + typ.name;
        break;
      }
      case 'Klang': case 'Spur': {
        // Klang (K-153): eingebaute Typnamen; eine eigene Klasse gleichen Namens hat Vorrang
        if (this.klassen.has(typ.name) || v === null) {
          const k = this.klassen.get(typ.name);
          if (k === undefined || v === null || this.instanzVon(v, k)) return;
          was = 'kein(e) ' + k.name;
          break;
        }
        if (klangKlasseVon(v) === typ.name) return;
        was = 'kein(e) ' + typ.name;
        break;
      }
      case 'Zettel': {
        // Theke v5 (K-116): eingebauter Typname wie Zutat; eigene Klasse Zettel hat Vorrang
        if (this.klassen.has('Zettel') || v === null) {
          const k = this.klassen.get('Zettel');
          if (k === undefined || v === null || this.instanzVon(v, k)) return;
          was = 'kein(e) ' + k.name;
          break;
        }
        if (v instanceof Zettel) return;
        was = 'kein(e) Zettel';
        break;
      }
      default: {
        const k = this.klassen.get(typ.name);
        if (k === undefined) {
          // Herd-Komponente (Schema): nur Komponenten dieser Art passen
          if (v === null || !(HERD_KOMP_NAMEN.has(typ.name) || (this.hk !== null && this.hk.schema.nachName.has(typ.name)))) return;
          if (v instanceof HerdKomp && v.art.name === typ.name) return;
          was = 'kein(e) ' + typ.name;
          break;
        }
        if (v === null || this.instanzVon(v, k)) return;
        was = 'kein(e) ' + k.name;
      }
    }
    throw this.ananas('TypAnanas', '\'' + name + '\' ist ' + typ.name + ', aber der Wert ' + this.darstellung(v) + ' ist ' + was + '.');
  }

  instanzVon(v, k) {
    if (k instanceof Klasse) {
      if (!(v instanceof Obj)) return false;
      for (let c = v.klasse; c; c = c.basis) if (c === k) return true;
      return false;
    }
    if (k instanceof EnumTyp) return v instanceof EnumWert && v.typ === k;
    if (k instanceof Rezeptur) {
      if (!(v instanceof Obj)) return false;
      for (let c = v.klasse; c; c = c.basis) for (const r of c.erfuellt) if (this.rezepturErbt(r, k)) return true;
      return false;
    }
    return false;
  }

  // ---------- Textform ----------
  text(v) {
    if (v === null || v === undefined) return 'karton';
    switch (typeof v) {
      case 'string': return v;
      case 'number': return zahlText(v);
      case 'boolean': return v ? 'ja' : 'nein';
    }
    if (Array.isArray(v) || v instanceof Map || v instanceof Teig || v instanceof Zustellung || v instanceof Reste
      || v instanceof OfenRoh || v instanceof Zettel) {
      // geschachtelte Textform zählt je Ebene in T (SPEC §14.4) – hält auch Bleche auf, die sich selbst enthalten
      if (++this.st > MAX_STAPEL) { this.st--; throw this.stapel(); }
      const t = Array.isArray(v) ? '[' + this.textListe(v).join(', ') + ']' : this.behaelterText(v);
      this.st--;
      return t;
    }
    if (v instanceof Obj) return this.objText(v);
    return this.textSonst(v);
  }
  // Werte ohne geschachtelte Textform (eigene Methode: text() braucht so wenig JS-Stack je Ebene)
  textSonst(v) {
    if (v instanceof Dauer) return dauerText(v.ms);
    if (v instanceof EnumWert) return v.name;
    if (v instanceof Klasse || v instanceof EnumTyp || v instanceof Rezeptur || v instanceof Modul) return v.name;
    if (v instanceof Funktion || v instanceof Gebunden || v instanceof NativFn) return '<Funktion>';
    if (v instanceof Lieferung) return 'Lieferung #' + v.nr;
    if (v instanceof UiTheke) return 'Theke(' + v.titel + ')';
    if (v instanceof ZufallGen) return 'Zufall(' + v.saat + ')';
    if (v instanceof Kammer) return 'Vorratskammer(' + v.kennung + ')';
    if (v instanceof Tisch) return 'Stammtisch(' + v.bereich + ')';
    if (v instanceof UiZutat) return UI_ART_NAME[v.art] + '(' + v.id + ')';
    if (v instanceof HerdTeil) return 'Teil(' + v.id + ')';
    if (v instanceof HerdKomp) {
      // lose: <Name>(); zerstört: das Teil, an dem sie zuletzt hing
      const e = this.hk.e;
      let t = v.teil;
      if (e.komp_info(v.h, 3) !== 1) t = e.komp_info(v.h, 2);
      return v.art.name + '(' + (t > 0 ? t : '') + ')';
    }
    if (v instanceof HerdWelt) return 'Herd(' + v.titel + ')';
    if (v instanceof HerdForm) return 'Form(' + v.id + ')';
    if (v instanceof HerdBildchen) return 'Bildchen(' + v.breite + '×' + v.hoehe + ')';
    if (v instanceof HerdModell) return 'Modell(' + v.pfad + ')';
    if (v instanceof KlangObj) return 'Klang(' + v.id + ')';
    if (v instanceof KlangSpur) return 'Spur(' + v.nr + ')';
    if (v === AUTO) return 'auto';
    return String(v);
  }

  // Textform der Behälter, deren Inhalt wieder Textform braucht; alsText darf den Behälter dabei ändern (Schnappschuss)
  behaelterText(v) {
    if (v instanceof Map) {
      const r = Array.from(v);
      for (let i = 0; i < r.length; i++) r[i] = this.text(r[i][0]) + ': ' + this.text(r[i][1]);
      return '{' + r.join(', ') + '}';
    }
    if (v instanceof Teig) return v.fertig ? 'Teig(' + this.text(v.wert) + ')' : 'Teig(roh)';
    if (v instanceof Zustellung) return v.puenktlich ? 'Zustellung(' + (v.fehler ? 'Ananas' : this.text(v.wert)) + ')' : 'Zustellung(zu spät)';
    if (v instanceof Reste) return 'Reste(' + this.text(v.wert) + ')';
    if (v instanceof OfenRoh) return 'Roh(' + this.text(v.teil) + ')';
    return 'Zettel(' + this.text(v.w) + ')';
  }

  // Textformen aller Elemente (Stand beim Aufruf)
  textListe(b) {
    const r = b.slice();
    for (let i = 0; i < r.length; i++) r[i] = this.text(r[i]);
    return r;
  }

  objText(o) {
    const m = this.findeMethode(o.klasse, 'alsText', 0, null);
    if (m === null || m.body === null || m.params.length > 0) return this.objName(o);
    const r = this.rufeDecl(m, o, [], null, null, 'normal');
    // auch das Umwandeln des Ergebnisses zählt in T (alsText, das z. B. `dies` liefert)
    if (++this.st > MAX_STAPEL) { this.st--; throw this.stapel(); }
    const t = this.text(r);
    this.st--;
    return t;
  }
  objName(o) {
    if (this.istAnanasKlasse(o.klasse)) return o.klasse.name + ': ' + o.nachricht;
    return o.klasse.name + '@' + o.nr;
  }

  // ---------- Vergleiche & Operatoren ----------
  gleich(a, b) {
    if (a === b) return true;
    if (a === null || b === null || a === undefined || b === undefined) return false;
    if (typeof a !== 'object' || typeof b !== 'object') return false;
    if (a instanceof Dauer && b instanceof Dauer) return a.ms === b.ms;
    return false;
  }

  vergleiche(a, b) {
    if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : a > b ? 1 : 0;
    if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
    if (a instanceof Dauer && b instanceof Dauer) return a.ms < b.ms ? -1 : a.ms > b.ms ? 1 : 0;
    if (a instanceof EnumWert && b instanceof EnumWert && a.typ === b.typ) return a.pos - b.pos;
    throw this.ananas('TypAnanas', this.typName(a) + ' und ' + this.typName(b) + ' kann man nicht vergleichen.');
  }

  binaer(op, a, b, n) {
    const zz = typeof a === 'number' && typeof b === 'number';
    switch (op) {
      case '+':
        if (zz) return a + b;
        if (typeof a === 'string' || typeof b === 'string') return this.text(a) + this.text(b);
        if (a instanceof Dauer && b instanceof Dauer) return new Dauer(a.ms + b.ms);
        throw this.ananas('TypAnanas', this.typName(a) + ' und ' + this.typName(b) + ' kann man nicht addieren.');
      case '-':
        if (zz) return a - b;
        if (a instanceof Dauer && b instanceof Dauer) return new Dauer(a.ms - b.ms);
        throw this.ananas('TypAnanas', this.typName(b) + ' kann man nicht von ' + this.typName(a) + ' abziehen.');
      case '*':
        if (zz) return a * b;
        if (a instanceof Dauer && typeof b === 'number') return new Dauer(a.ms * b);
        if (typeof a === 'number' && b instanceof Dauer) return new Dauer(a * b.ms);
        throw this.ananas('TypAnanas', this.typName(a) + ' und ' + this.typName(b) + ' kann man nicht multiplizieren.');
      case '/':
        if (zz) {
          if (b === 0) throw this.ananas('RechenAnanas', 'Durch null teilen? Das ergibt keine Stücke.');
          return a / b;
        }
        if (a instanceof Dauer && typeof b === 'number') {
          if (b === 0) throw this.ananas('RechenAnanas', 'Durch null teilen? Das ergibt keine Stücke.');
          return new Dauer(a.ms / b);
        }
        if (a instanceof Dauer && b instanceof Dauer) {
          if (b.ms === 0) throw this.ananas('RechenAnanas', 'Durch null teilen? Das ergibt keine Stücke.');
          return a.ms / b.ms;
        }
        if (Array.isArray(a) && typeof b === 'number') {
          if (b === 0) throw this.ananas('RechenAnanas', 'Durch null teilen? Das ergibt keine Stücke.');
          const k = this.ganzzahl(b, 'Blech / n');
          if (k < 0) throw this.ananas('StreitAnanas', 'In ' + k + ' Stücke teilen? Das geht nicht.');
          if (a.length % k !== 0) throw this.ananas('StreitAnanas', a.length + ' Stücke lassen sich nicht fair durch ' + k + ' teilen.');
          return this.schneide(a, k);
        }
        throw this.ananas('TypAnanas', this.typName(a) + ' kann man nicht durch ' + this.typName(b) + ' teilen.');
      case '%':
        if (zz) {
          if (b === 0) throw this.ananas('RechenAnanas', 'Durch null teilen? Das ergibt keine Stücke.');
          return a % b;
        }
        throw this.ananas('TypAnanas', '% geht nur mit Zahlen.');
      case '==': return zz ? a === b : this.gleich(a, b);
      case '!=': return zz ? a !== b : !this.gleich(a, b);
      case '<': return zz ? a < b : this.vergleiche(a, b) < 0;
      case '<=': return zz ? a <= b : this.vergleiche(a, b) <= 0;
      case '>': return zz ? a > b : this.vergleiche(a, b) > 0;
      case '>=': return zz ? a >= b : this.vergleiche(a, b) >= 0;
    }
    throw this.ananas('LaufzeitAnanas', 'Unbekannter Operator \'' + op + '\'.');
  }
}
laufzeitTeil(LaufzeitTypen);
