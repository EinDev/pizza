// pizza-Interpreter · Namen und Felder
// Abschnitt von site/js/pizza.js (gemeinsamer Gültigkeitsbereich; Reihenfolge und Bau: scripts/baue-pizza.js).

// Laufzeit: Namen & Felder
class LaufzeitNamen {
  // ---------- Namen & Felder ----------
  feldImKontext(ctx, name) {
    const d = ctx.dies;
    if (d instanceof Obj) {
      const f = this.objFeld(d, name, ctx.klasse);
      if (f !== null) {
        if (f.mod === 'geheimrezept' && f.klasse !== ctx.klasse) this.pruefeZugriff(f, d, ctx, name);
        return f;
      }
    }
    for (let k = ctx.klasse; k; k = k.basis) {
      const f = k.statisch.get(name);
      if (f !== undefined) {
        if (f.mod === 'geheimrezept' && f.klasse !== ctx.klasse) this.pruefeZugriff(f, null, ctx, name);
        return f;
      }
    }
    return null;
  }

  finde(sc, name) {
    for (let s = sc; s !== null; s = s.parent) {
      const v = s.vars.get(name);
      if (v !== undefined) return v;
      if (s.grenze && s.ctx.dies !== null || s.grenze && s.ctx.klasse !== null) {
        const f = this.feldImKontext(s.ctx, name);
        if (f !== null) return f;
      }
    }
    return null;
  }

  leseName(n, sc) {
    const name = n.n;
    for (let s = sc; s !== null; s = s.parent) {
      const v = s.vars.get(name);
      if (v !== undefined) {
        if (v.weg) throw this.weggeschoben(name);
        return v.w;
      }
      if (s.grenze && (s.ctx.dies !== null || s.ctx.klasse !== null)) {
        const f = this.feldImKontext(s.ctx, name);
        if (f !== null) {
          if (f.weg) throw this.weggeschoben(name);
          return f.w;
        }
      }
    }
    return this.globalerName(name);
  }

  globalerName(name) {
    const g = this.globals.get(name);
    // K-125: eine eigene Klasse Zettel hat Vorrang vor dem eingebauten Zettel (K-116)
    if (g !== undefined && !((name === 'Zettel' || name === 'Herd' || name === 'Form' || name === 'Bildchen' || name === 'Modell' || name === 'Kiste' || name === 'Json' || name === 'Klang' || name === 'Zwischenablage' || name === 'Link') && this.klassen.has(name))) return g;
    const k = this.klassen.get(name);
    if (k !== undefined) return k;
    throw this.ananas('LaufzeitAnanas', '\'' + name + '\' ist nicht definiert.');
  }

  pruefeZugriff(v, o, ctx, name) {
    if (v.mod === null) return;
    const ck = ctx.klasse;
    if (v.mod === 'geheimrezept') {
      if (ck === v.klasse) return;
      if (o instanceof Obj && !o.zugeklappt && this.istCalzone(o.klasse)) return;
      throw this.ananas('ZugriffsAnanas', '\'' + name + '\' ist geheimrezept in \'' + v.klasse.name + '\' – Zugriff verweigert.');
    }
    if (v.mod === 'familienrezept') {
      for (let k = ck; k; k = k.basis) if (k === v.klasse) return;
      if (o instanceof Obj && !o.zugeklappt && this.istCalzone(o.klasse)) return;
      throw this.ananas('ZugriffsAnanas', '\'' + name + '\' ist familienrezept in \'' + v.klasse.name + '\' – nur für die Familie.');
    }
  }

  // Darf Code der Klasse ck (null = außerhalb jeder Klasse) die Methode m rufen?
  darfRufen(m, ck) {
    if (m.sicht === null || m.klasse === null || ck === m.klasse) return true;
    return m.sicht === 'familienrezept' && this.erbtVon(ck, m.klasse);
  }

  pruefeMethodenZugriff(m, ck) {
    if (this.darfRufen(m, ck)) return;
    if (m.sicht === 'geheimrezept') {
      throw this.ananas('ZugriffsAnanas', 'Methode \'' + m.name + '\' ist geheimrezept in \'' + m.klasse.name + '\' – Zugriff verweigert.');
    }
    throw this.ananas('ZugriffsAnanas', 'Methode \'' + m.name + '\' ist familienrezept in \'' + m.klasse.name + '\' – nur für die Familie.');
  }

  erbtVon(k, basis) {
    for (let c = k; c; c = c.basis) if (c === basis) return true;
    return false;
  }

  // Feld eines Objekts, wie Code der Klasse ck es sieht (sonst null). Hat ck ein eigenes Geheimrezept dieses Namens, gilt es
  // auch dann, wenn eine Unterklasse den Namen neu vergibt (§14.9).
  objFeld(o, name, ck) {
    const f = o.felder.get(name);
    if (ck !== null && o.klasse !== ck && (f === undefined || f.klasse !== ck)) {
      if (o.verdeckt !== null) for (const h of o.verdeckt) if (h.name === name && h.v.klasse === ck) return h.v;
      const s = ck.statisch.get(name);
      if (s !== undefined && s.mod === 'geheimrezept' && this.erbtVon(f === undefined ? o.klasse : f.klasse, ck)) return s;
    }
    return f === undefined ? null : f;
  }

  statischesFeld(k, name) {
    for (let c = k; c; c = c.basis) {
      const f = c.statisch.get(name);
      if (f !== undefined) return f;
    }
    return null;
  }

  findeMethodeListe(k, name) {
    for (let c = k; c; c = c.basis) {
      const l = c.methoden.get(name);
      if (l !== undefined) return l;
    }
    return null;
  }

  // Methode nach Name und Argumentzahl n, gerufen aus der Klasse ck (null = von außen bzw. ohne Aufrufer): zuerst ein passendes
  // Geheimrezept von ck selbst, dann von k aufwärts die erste passende Überladung (auch geerbte); passt keine Anzahl, gilt
  // die erste Deklaration der untersten Klasse mit diesem Namen (→ Aritätsfehler, §14.5).
  findeMethode(k, name, n, ck) {
    if (ck !== null && ck !== k) {
      const l = ck.methoden.get(name);
      if (l !== undefined) for (const m of l) if (m.sicht === 'geheimrezept' && m.params.length === n && this.erbtVon(k, ck)) return m;
    }
    let erste = null;
    for (let c = k; c; c = c.basis) {
      const l = c.methoden.get(name);
      if (l === undefined) continue;
      for (const m of l) if (m.params.length === n) return m;
      if (erste === null) erste = l[0];
    }
    return erste;
  }

  // Methodenreferenz, erzeugt in Klasse ck: Zugriffsregeln gelten beim Erzeugen (mindestens eine Überladung muss erlaubt sein);
  // aufrufen darf sie danach jeder, mit den Rechten von ck.
  bindeMethode(o, k, liste, name, ck) {
    let frei = false;
    for (let c = k; c && !frei; c = c.basis) {
      const l = c.methoden.get(name);
      if (l !== undefined) for (const m of l) if (this.darfRufen(m, ck)) { frei = true; break; }
    }
    if (!frei) this.pruefeMethodenZugriff(liste[0], ck);
    return new Gebunden(o, liste, name, k, ck);
  }

  waehleGebunden(f, n) {
    if (f.klasse === null) return this.waehle(f.liste, n);
    const m = this.findeMethode(f.klasse, f.name, n, f.ck);
    if (m.sicht !== null) this.pruefeMethodenZugriff(m, f.ck);
    return m;
  }

  waehle(liste, n) {
    if (liste.length === 1) return liste[0];
    for (const m of liste) if (m.params.length === n) return m;
    return liste[0];
  }

  mitglied(o, name, n, sc) {
    if (o === null || o === undefined) throw this.leer();
    if (o instanceof Obj) {
      const f = this.objFeld(o, name, sc.ctx.klasse);
      if (f !== null) {
        if (f.mod !== null) this.pruefeZugriff(f, o, sc.ctx, name);
        if (f.weg) throw this.weggeschoben(name);
        return f.w;
      }
      const st = this.statischesFeld(o.klasse, name);
      if (st !== null) { if (st.mod !== null) this.pruefeZugriff(st, null, sc.ctx, name); return st.w; }
      const l = this.findeMethodeListe(o.klasse, name);
      if (l !== null) return this.bindeMethode(o, o.klasse, l, name, sc.ctx.klasse);
      if ((this.istAnanasKlasse(o.klasse) && ANANAS_M[name]) || (KNIFF_NAMEN.has(name) && this.istKniffKlasse(o.klasse)) || OBJ_M[name]) {
        return new NativFn(name, (pos, ben, node) => this.objMethode(o, name, pos, ben, node, sc), o);
      }
      throw this.ananas('LaufzeitAnanas', 'Feld \'' + name + '\' gibt es auf ' + o.klasse.name + ' nicht.');
    }
    if (o instanceof Klasse) {
      const f = this.statischesFeld(o, name);
      if (f !== null) { if (f.mod !== null) this.pruefeZugriff(f, null, sc.ctx, name); return f.w; }
      const l = this.findeMethodeListe(o, name);
      if (l !== null) return this.bindeMethode(null, o, l, name, sc.ctx.klasse);
      throw this.ananas('LaufzeitAnanas', 'Feld \'' + name + '\' gibt es in Klasse ' + o.name + ' nicht.');
    }
    if (o instanceof EnumTyp) {
      const w = o.nachName.get(name);
      if (w !== undefined) return w;
      if (name === 'werte') return new NativFn('werte', () => o.werte.slice(), o);
      throw this.ananas('LaufzeitAnanas', '\'' + name + '\' gibt es in ' + o.name + ' nicht.');
    }
    if (o instanceof Modul) {
      if (o.felder !== null && Object.prototype.hasOwnProperty.call(o.felder, name)) return o.felder[name];
      if (o.methoden[name]) return new NativFn(o.name + '.' + name, (pos, ben, node) => o.methoden[name].call(this, o, pos, ben, node));
      throw this.ananas('LaufzeitAnanas', '\'' + name + '\' gibt es bei ' + o.name + ' nicht.');
    }
    const tab = this.tabelleVon(o);
    if (tab !== null && tab[name] !== undefined) {
      return new NativFn(name, (pos, ben, node) => tab[name].call(this, o, pos, ben, node), o);
    }
    throw this.ananas('LaufzeitAnanas', 'Feld \'' + name + '\' gibt es auf ' + this.typName(o) + ' nicht.');
  }

  // unten.name als Wert: Felder wie bei dies, Methoden ab der Basisklasse (wie unten.name(…))
  untenMitglied(o, name, n, sc) {
    const ctx = sc.ctx, basis = ctx.klasse.basis;
    if (this.objFeld(o, name, ctx.klasse) !== null || this.statischesFeld(o.klasse, name) !== null) return this.mitglied(o, name, n, sc);
    if (basis === null) throw this.ananas('LaufzeitAnanas', '\'unten\' gibt es hier nicht – keine Basisklasse.');
    const l = this.findeMethodeListe(basis, name);
    if (l !== null) return this.bindeMethode(o, basis, l, name, ctx.klasse);
    const f = this.untenNativ(basis, name);
    if (f !== null) return new NativFn(name, (pos, ben, node) => f.call(this, o, pos, ben, node), o);
    throw this.ananas('LaufzeitAnanas', 'Feld \'' + name + '\' gibt es in der Basisklasse \'' + basis.name + '\' nicht.');
  }

  // eingebaute Methode, die `unten` ohne eigene Methode der Basisklasse erreicht (Ananas, Kniff, jedes Objekt), sonst null
  untenNativ(basis, name) {
    if (this.istAnanasKlasse(basis) && ANANAS_M[name]) return ANANAS_M[name];
    if (KNIFF_NAMEN.has(name) && this.istKniffKlasse(basis)) return KNIFF_M[name];
    return OBJ_M[name] || null;
  }

  tabelleVon(o) {
    switch (typeof o) {
      case 'string': return TEXT_M;
      case 'number': return ZAHL_M;
      case 'boolean': return BOOL_M;
    }
    if (Array.isArray(o)) return BLECH_M;
    if (o instanceof Map) return KARTE_M;
    if (o instanceof UiZutat) return UI_TABELLEN[o.art];
    if (o instanceof HerdTeil || o instanceof HerdKomp) return o.tab;
    return TABELLEN.get(o.constructor) || null;
  }
}
laufzeitTeil(LaufzeitNamen);
