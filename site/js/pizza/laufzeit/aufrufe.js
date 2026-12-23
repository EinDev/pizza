// pizza-Interpreter · Aufrufe und Objekte
// Abschnitt von site/js/pizza.js (gemeinsamer Gültigkeitsbereich; Reihenfolge und Bau: scripts/baue-pizza.js).

// Laufzeit: Aufrufe & Objekte
class LaufzeitAufrufe {
  // ---------- Aufrufe ----------
  posArgs(a, sc) {
    const p = a.pos;
    const r = new Array(p.length);
    for (let i = 0; i < p.length; i++) r[i] = this.ausw(p[i], sc);
    return r;
  }
  benArgs(a, sc) {
    if (a.ben === null) return null;
    const r = Object.create(null);
    for (const b of a.ben) r[b.name] = this.ausw(b.e, sc);
    return r;
  }

  rufeMethode(o, name, pos, ben, node, sc) {
    if (o === null || o === undefined) throw this.leer();
    let tab;
    switch (typeof o) {
      case 'string': tab = TEXT_M; break;
      case 'number': tab = ZAHL_M; break;
      case 'boolean': tab = BOOL_M; break;
      default:
        if (o instanceof Obj) return this.objMethode(o, name, pos, ben, node, sc);
        if (Array.isArray(o)) tab = BLECH_M;
        else if (o instanceof Map) tab = KARTE_M;
        else if (o instanceof Modul) {
          const f = o.methoden[name];
          if (f === undefined) throw this.ananas('LaufzeitAnanas', 'Methode \'' + name + '\' gibt es bei ' + o.name + ' nicht.');
          return f.call(this, o, pos, ben, node);
        } else if (o instanceof Klasse) return this.statischerAufruf(o, name, pos, ben, node, sc);
        else if (o instanceof EnumTyp) {
          if (name === 'werte') return o.werte.slice();
          throw this.ananas('LaufzeitAnanas', 'Methode \'' + name + '\' gibt es bei ' + o.name + ' nicht.');
        } else if (o instanceof Rezeptur) throw this.ananas('LaufzeitAnanas', 'Eine Rezeptur kann man nicht aufrufen – sie ist nur ein Rezept.');
        else if (o instanceof UiZutat) tab = UI_TABELLEN[o.art];
        else if (o instanceof HerdTeil || o instanceof HerdKomp) tab = o.tab;
        else tab = TABELLEN.get(o.constructor);
    }
    if (tab !== undefined) {
      const f = tab[name];
      if (f !== undefined) return f.call(this, o, pos, ben, node);
    }
    throw this.ananas('LaufzeitAnanas', 'Methode \'' + name + '\' gibt es auf ' + this.typName(o) + ' nicht.');
  }

  objMethode(o, name, pos, ben, node, sc) {
    const ck = sc ? sc.ctx.klasse : null;
    const m = this.findeMethode(o.klasse, name, this.anzahl(pos, ben), ck);
    if (m !== null) {
      if (m.sicht !== null && sc) this.pruefeMethodenZugriff(m, ck);
      return this.rufeDecl(m, o, pos, ben, node, 'normal');
    }
    const of = this.objFeld(o, name, ck), f = of !== null ? of : this.statischesFeld(o.klasse, name);
    if (f !== null && (f.w instanceof Funktion || f.w instanceof Gebunden || f.w instanceof NativFn)) {
      if (f.mod !== null && sc) this.pruefeZugriff(f, of !== null ? o : null, sc.ctx, name);
      return this.rufe(f.w, pos, ben, node);
    }
    return this.objNativ(o, name, pos, ben, node);
  }
  objNativ(o, name, pos, ben, node) {
    if (this.istAnanasKlasse(o.klasse)) {
      const a = ANANAS_M[name];
      if (a !== undefined) return a.call(this, o, pos, ben, node);
    }
    // Herd H-K13: eingebaute Methoden der Basisklasse Kniff (teil(), leere Rückrufe)
    if (KNIFF_NAMEN.has(name) && this.istKniffKlasse(o.klasse)) return KNIFF_M[name].call(this, o, pos, ben, node);
    const g = OBJ_M[name];
    if (g !== undefined) return g.call(this, o, pos, ben, node);
    throw this.ananas('LaufzeitAnanas', 'Methode \'' + name + '\' gibt es auf ' + o.klasse.name + ' nicht.');
  }

  statischerAufruf(k, name, pos, ben, node, sc) {
    const m = this.findeMethode(k, name, this.anzahl(pos, ben), null);
    if (m !== null) {
      if (m.sicht !== null && sc) this.pruefeMethodenZugriff(m, sc.ctx.klasse);
      let dies = null;
      if (!m.statisch && sc && sc.ctx.dies instanceof Obj && this.instanzVon(sc.ctx.dies, m.klasse)) dies = sc.ctx.dies;
      return this.rufeDecl(m, dies, pos, ben, node, 'normal');
    }
    const f = this.statischesFeld(k, name);
    if (f !== null && (f.w instanceof Funktion || f.w instanceof Gebunden || f.w instanceof NativFn)) {
      if (f.mod !== null && sc) this.pruefeZugriff(f, null, sc.ctx, name);
      return this.rufe(f.w, pos, ben, node);
    }
    throw this.ananas('LaufzeitAnanas', 'Methode \'' + name + '\' gibt es in Klasse ' + k.name + ' nicht.');
  }

  rufe(f, pos, ben, node) {
    if (f instanceof Funktion) return this.rufeLambda(f, pos, ben);
    if (f instanceof Gebunden) return this.rufeDecl(this.waehleGebunden(f, this.anzahl(pos, ben)), f.obj, pos, ben, node, 'normal');
    if (f instanceof NativFn) {
      if (++this.st > MAX_STAPEL) { this.st--; throw this.stapel(); }
      const v = f.fn.call(this, pos, ben, node);
      this.st--;
      return v;
    }
    if (f === null || f === undefined) throw this.leer();
    throw this.ananas('TypAnanas', this.darstellung(f) + ' ist keine Funktion – das kann man nicht aufrufen.');
  }

  rufeDecl(m, dies, pos, ben, node, modus) {
    if (m.veraltet !== null && !m.gewarnt) this.warneVeraltet(m, node);
    if (m.body === null) throw this.ananas('RohlingAnanas', 'Methode \'' + m.name + '\' ist ein Rohling – sie hat keinen Rumpf.');
    if (m.haltbar >= 0 || modus !== 'normal') return this.kuehlschrank(m, dies, pos, ben, node, modus);
    if (!m.statisch && dies === null && m.klasse !== null) throw this.brauchtInstanz(m);
    return this.fuehreAus(m, { dies: m.statisch ? null : dies, klasse: m.klasse, ktor: false }, pos, ben);
  }
  warneVeraltet(m, node) {
    const text = 'Methode \'' + m.name + '\' ist veraltet.' + (m.veraltet ? ' Grund: ' + m.veraltet : '');
    if (this.kueche === null) {
      m.gewarnt = true;
      this.warnung('W0003', text, node);
    } else if (!this.methodeGewarnt(m)) this.warnung('W0003', text, node, undefined, m);
  }
  brauchtInstanz(m) {
    return this.ananas('LaufzeitAnanas', 'Methode \'' + m.name + '\' braucht eine Pizza-Instanz (dies) – sie ist nicht tiefkühl.');
  }

  // Kennung eines Werts nach Identität (nur für Kühlschrank-Schlüssel; `Klasse@N` taugt nicht: Nummern wiederholen sich
  // nach einer Brigade, D10). null = 0
  kennung(v) {
    if (v === null) return 0;
    let nr = this.kennungen.get(v);
    if (nr === undefined) { nr = ++this.kennungNr; this.kennungen.set(v, nr); }
    return nr;
  }

  // Kühlschrank-Schlüssel der Argumente (K-018): Text, Zahl, Wahrheitswert, karton, Dauer nach Wert; Blech, Speisekarte und
  // die Hüllen Reste, Rohling, Zustellung, Zettel nach Inhalt; alles andere nach Identität. Jeder Teil hat eine Marke und
  // seine Länge bzw. ein Ende, ein schon besuchter Behälter wird zum Verweis (Zyklen). Ruft nie `alsText`, kostet 0 Schritte.
  // Gleiche Einteilung wie `cache_schluessel` in laufzeit/src/pf.rs.
  cacheSchluessel(werte) {
    let aus = '';
    const besucht = new Map(), stapel = [];
    const behaelter = (v, marke, kinder) => {
      const r = besucht.get(v);
      if (r !== undefined) { aus += 'r' + r + ';'; return; }
      besucht.set(v, besucht.size);
      aus += marke + ';';
      stapel.push({ kinder, i: 0 });
    };
    const teil = (v) => {
      if (v === null || v === undefined) { aus += 'k'; return; }
      switch (typeof v) {
        case 'string': aus += 't' + v.length + ':' + v; return;
        case 'number': aus += 'z' + v + ';'; return;
        case 'boolean': aus += v ? 'j' : 'n'; return;
      }
      if (v instanceof Dauer) aus += 'd' + v.ms + ';';
      else if (Array.isArray(v)) behaelter(v, 'b' + v.length, v);
      else if (v instanceof Map) behaelter(v, 'm' + v.size, Array.from(v).flat());
      else if (v instanceof Reste) behaelter(v, 'R' + (v.matschig ? 1 : 0), [v.wert]);
      else if (v instanceof OfenRoh) behaelter(v, 'H', [v.teil, v.zeit]);
      else if (v instanceof Zustellung) behaelter(v, 'Z' + (v.puenktlich ? 1 : 0) + (v.fehler !== null ? 1 : 0), [v.wert, v.fehler !== null ? v.fehler.obj : null]);
      else if (v instanceof Zettel) behaelter(v, 'S', [v.w]);
      // Methodenreferenzen entstehen bei jedem Zugriff neu: Objekt + Methode statt der Referenz selbst
      else if (v instanceof Gebunden) aus += 'g' + this.kennung(v.obj) + ',' + this.kennung(v.liste) + ';';
      else if (v instanceof NativFn) {
        aus += 'f' + v.name.length + ':' + v.name;
        if (v.ziel !== null && typeof v.ziel === 'object' && !(v.ziel instanceof Dauer)) aus += 'o' + this.kennung(v.ziel) + ';'; else teil(v.ziel);
      } else aus += 'o' + this.kennung(v) + ';';
    };
    for (const w of werte) {
      teil(w);
      while (stapel.length > 0) {
        const e = stapel[stapel.length - 1];
        if (e.i < e.kinder.length) teil(e.kinder[e.i++]); else stapel.pop();
      }
    }
    return aus;
  }

  kuehlschrank(m, dies, pos, ben, node, modus) {
    // statische Methoden kennen kein `dies` und teilen einen Cache pro Klasse (§14.10), egal worüber sie gerufen werden
    if (m.statisch) dies = null;
    const rechne = () => {
      if (!m.statisch && dies === null && m.klasse !== null) throw this.brauchtInstanz(m);
      return this.fuehreAus(m, { dies, klasse: m.klasse, ktor: false }, pos, ben);
    };
    if (m.haltbar < 0) {
      const v = rechne();
      return modus === 'mikrowelle' ? new Reste(v, false) : v;
    }
    const halter = dies !== null && typeof dies === 'object' ? dies : (m.klasse || this.globalCache);
    // passen die Argumente nicht, wirft der Aufruf auch bei einem Treffer (K-180)
    if (ben !== null && !this.argumentePassen(m.params, pos, ben)) return rechne();
    let key;
    if (ben === null) key = this.cacheSchluessel(pos);
    else {
      const geordnet = [];
      for (let i = 0; i < m.params.length; i++) geordnet.push(i < pos.length ? pos[i] : (m.params[i].name in ben ? ben[m.params[i].name] : null));
      key = this.cacheSchluessel(geordnet);
    }
    const e = this.cacheHole(halter, m, key);
    if (modus === 'frisch' || e === undefined) {
      const v = rechne();
      this.cacheSetze(halter, m, key, { w: v, t: this.schritte + this.offset });
      return modus === 'mikrowelle' ? new Reste(v, false) : v;
    }
    const frisch = (this.schritte + this.offset) - e.t <= m.haltbar;
    if (frisch) return modus === 'mikrowelle' ? new Reste(e.w, false) : e.w;
    const alt = e.w;
    const v = rechne();
    this.cacheSetze(halter, m, key, { w: v, t: this.schritte + this.offset });
    return modus === 'mikrowelle' ? new Reste(alt, true) : v;
  }

  // Kühlschrank-Tabelle eines Halters (Objekt, Klasse oder globaler Cache). In einer Küche wird aus einer
  // Küchen-Überlagerung und dann aus dem Schnappschuss gelesen, geschrieben nur in die Überlagerung (D12).
  cacheHole(halter, m, key) {
    for (let k = this.kueche; k !== null; k = k.eltern) {
      const h = k.kuehl.get(halter);
      const tab = h !== undefined ? h.get(m) : undefined;
      const e = tab !== undefined ? tab.get(key) : undefined;
      if (e !== undefined) return e;
    }
    if (halter.cache === null || halter.cache === undefined) return undefined;
    const tab = halter.cache.get(m);
    return tab === undefined ? undefined : tab.get(key);
  }
  cacheSetze(halter, m, key, e) {
    if (this.kueche !== null) {
      const ueber = this.kueche.kuehl;
      let h = ueber.get(halter);
      if (h === undefined) { h = new Map(); ueber.set(halter, h); }
      let tab = h.get(m);
      if (tab === undefined) { tab = new Map(); h.set(m, tab); }
      tab.set(key, e);
      return;
    }
    if (halter.cache === null || halter.cache === undefined) halter.cache = new Map();
    let tab = halter.cache.get(m);
    if (tab === undefined) { tab = new Map(); halter.cache.set(m, tab); }
    tab.set(key, e);
  }

  // Alle Namen bekannt, alle Parameter genau versorgt? Den Fehlertext liefert bindeParameter.
  argumentePassen(ps, pos, ben) {
    for (const k in ben) if (!ps.some(p => p.name === k)) return false;
    return pos.length <= ps.length && ps.every((p, i) => i < pos.length || p.name in ben);
  }

  bindeParameter(ps, sc, pos, ben, name, strikt) {
    if (ben !== null) {
      for (const k in ben) {
        let ok = false;
        for (const p of ps) if (p.name === k) { ok = true; break; }
        if (!ok) throw this.ananas('LaufzeitAnanas', name + ' hat keinen Parameter \'' + k + '\'.');
      }
    }
    if (strikt && pos.length > ps.length) {
      throw this.ananas('LaufzeitAnanas', name + ' erwartet ' + ps.length + ' Argument' + (ps.length === 1 ? '' : 'e') + ', bekam ' + this.anzahl(pos, ben) + '.');
    }
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      let v;
      if (i < pos.length) v = pos[i];
      else if (ben !== null && p.name in ben) v = ben[p.name];
      else if (strikt) throw this.ananas('LaufzeitAnanas', name + ' erwartet ' + ps.length + ' Argument' + (ps.length === 1 ? '' : 'e') + ', bekam ' + this.anzahl(pos, ben) + '.');
      else v = null;
      if (p.nieKarton && v === null) throw this.ananas('LeererKartonAnanas', 'Parameter \'' + p.name + '\' ist @NieKarton – aber es kam ein leerer Karton.');
      if (p.typ !== null) this.pruefeTyp(p.typ, v, p.name);
      sc.vars.set(p.name, new Var(v, p.typ, p.gebacken));
    }
  }

  methodenScope(m, ctx, pos, ben, wo) {
    const sc = new Scope(this.global, ctx, true);
    this.bindeParameter(m.params, sc, pos, ben, wo + ' \'' + m.name + '\'', true);
    return sc;
  }

  fuehreAus(m, ctx, pos, ben) {
    const sc = this.methodenScope(m, ctx, pos, ben, 'Methode');
    if (++this.st > MAX_STAPEL) { this.st--; throw this.stapel(); }
    const z = this.z, s = this.s, d = this.d;
    try {
      const body = m.body.body;
      for (let i = 0; i < body.length; i++) {
        const r = this.fuehre(body[i], sc);
        if (r !== undefined) {
          if (r === RET) { const v = this.rueck; this.rueck = null; return v; }
          break;
        }
      }
      return null;
    } finally {
      this.st--;
      this.z = z; this.s = s; this.d = d;
    }
  }

  lambdaScope(f, pos, ben) {
    const sc = new Scope(f.scope, null, false);
    this.bindeParameter(f.n.params, sc, pos, ben, 'Die Funktion', false);
    return sc;
  }

  rufeLambda(f, pos, ben) {
    const n = f.n;
    const sc = this.lambdaScope(f, pos, ben);
    if (++this.st > MAX_STAPEL) { this.st--; throw this.stapel(); }
    const z = this.z, s = this.s, d = this.d;
    try {
      if (n.ausdr) return this.ausw(n.body, sc);
      const body = n.body.body;
      for (let i = 0; i < body.length; i++) {
        const r = this.fuehre(body[i], sc);
        if (r !== undefined) {
          if (r === RET) { const v = this.rueck; this.rueck = null; return v; }
          break;
        }
      }
      return null;
    } finally {
      this.st--;
      this.z = z; this.s = s; this.d = d;
    }
  }

  namenAufruf(n, sc) {
    const v = this.lokaleVar(n.name, sc), ctx = sc.ctx;
    const k = v === null ? this.methodenKlasse(n.name, ctx) : null;
    if (k !== null) {
      const pos = this.posArgs(n.args, sc), ben = this.benArgs(n.args, sc);
      const m = this.findeMethode(k, n.name, this.anzahl(pos, ben), ctx.klasse);
      if (m.sicht !== null) this.pruefeMethodenZugriff(m, ctx.klasse);
      return this.rufeDecl(m, ctx.dies instanceof Obj ? ctx.dies : null, pos, ben, n, 'normal');
    }
    const f = v !== null ? v.w : this.aufrufZiel(n.name, sc);
    if (f === AUTO) return this.schieb(n, sc);
    const pos = this.posArgs(n.args, sc), ben = this.benArgs(n.args, sc);
    if (f instanceof Gebunden) return this.rufeDecl(this.waehleGebunden(f, this.anzahl(pos, ben)), f.obj, pos, ben, n, 'normal');   // wie rufe(), spart einen Rahmen
    return this.rufe(f, pos, ben, n);
  }

  // lokale Variable bis zur Methodengrenze, sonst null
  lokaleVar(name, sc) {
    for (let s = sc; s !== null; s = s.parent) {
      const v = s.vars.get(name);
      if (v !== undefined) {
        if (v.weg) throw this.weggeschoben(name);
        return v;
      }
      if (s.grenze) break;
    }
    return null;
  }

  // Klasse, ab der ein unqualifizierter Aufruf name() seine Methode sucht; null = der Kontext hat keine solche Methode
  methodenKlasse(name, ctx) {
    if (ctx.klasse === null) return null;
    if (ctx.dies instanceof Obj && this.findeMethodeListe(ctx.dies.klasse, name) !== null) return ctx.dies.klasse;
    return this.findeMethodeListe(ctx.klasse, name) !== null ? ctx.klasse : null;
  }

  aufrufZiel(name, sc) {
    const ctx = sc.ctx;
    if (ctx.klasse !== null) {
      const d = ctx.dies instanceof Obj ? ctx.dies : null;
      // Herd H-K13: `teil()` & Co. in einer Kniff-Klasse – nach den eigenen Methoden, vor globalen Namen
      if (d !== null && KNIFF_NAMEN.has(name) && this.istKniffKlasse(d.klasse)) return this.kniffNativ(d, name, sc);
    }
    if (name === 'schieb' && this.finde(sc, name) === null) return AUTO;
    return this.leseName({ n: name }, sc);
  }

  schieb(n, sc) {
    const a = n.args.pos[0];
    if (!a || a.k !== 'Name' || n.args.pos.length !== 1) throw this.ananas('LaufzeitAnanas', 'schieb braucht genau einen Variablennamen: schieb(p).');
    const v = this.finde(sc, a.n);
    if (v === null) throw this.ananas('LaufzeitAnanas', '\'' + a.n + '\' ist nicht definiert.');
    if (v.weg) throw this.weggeschoben(a.n);
    if (this.kueche !== null) this.kuecheVar(v, a.n);
    const w = v.w;
    v.weg = true;
    v.w = null;
    return w;
  }

  untenAufruf(n, sc) {
    const ctx = sc.ctx;
    const pos = this.posArgs(n.args, sc), ben = this.benArgs(n.args, sc);
    if (ctx.klasse === null || ctx.klasse.basis === null) throw this.ananas('LaufzeitAnanas', '\'unten\' gibt es hier nicht – keine Basisklasse.');
    const basis = ctx.klasse.basis;
    const m = this.findeMethode(basis, n.name, this.anzahl(pos, ben), null);
    if (m !== null) {
      if (m.sicht !== null) this.pruefeMethodenZugriff(m, ctx.klasse);
      return this.rufeDecl(m, m.statisch ? null : ctx.dies, pos, ben, n, 'normal');
    }
    if (ctx.dies instanceof Obj) {
      const f = this.untenNativ(basis, n.name);
      if (f !== null) return f.call(this, ctx.dies, pos, ben, n);
    }
    throw this.ananas('LaufzeitAnanas', 'Methode \'' + n.name + '\' gibt es in der Basisklasse \'' + basis.name + '\' nicht.');
  }

  // ---------- Objekte ----------
  // Objekt anlegen und Konstruktor laufen lassen sind getrennt, damit tiefe Rekursion über `neu` wenig JS-Stack braucht
  // (T = 1500 muss vor dem Stack des Wirts greifen, SPEC §14.4)
  // ck: Klasse, deren Code `neu` ruft (null = außerhalb) – für die Sichtbarkeit des Konstruktors
  instanziiere(k, pos, ben, ck) {
    return this.konstruiere(k, this.leeresObjekt(k), pos, ben, ck);
  }
  leeresObjekt(k) {
    if (k.rohling) throw this.ananas('RohlingAnanas', 'Ein Rohling ist nicht essbar.');
    const o = new Obj(k, ++this.instanzen);
    o.zugeklappt = this.istCalzone(k);
    const kette = [];
    for (let c = k; c; c = c.basis) kette.push(c);
    for (let i = kette.length - 1; i >= 0; i--) {
      const c = kette[i];
      for (const f of c.felder) {
        for (const d of f.decls) {
          const v = new Var(standardWert(f.typ), f.typ, f.gebacken);
          v.mod = f.sicht; v.klasse = c; v.besitzer = o;
          // ein Geheimrezept der Basisklasse bleibt für ihren eigenen Code bestehen (§14.9)
          const alt = o.felder.get(d.name);
          if (alt !== undefined && alt.mod === 'geheimrezept' && alt.klasse !== c) (o.verdeckt = o.verdeckt || []).push({ name: d.name, v: alt });
          o.felder.set(d.name, v);
        }
      }
    }
    return o;
  }

  konstruiere(k, o, pos, ben, ck) {
    this.baue(this.bauplan(k, o, pos, ben, ck));
    return o;
  }
  // Ruft ein Konstruktor die Basis nicht selbst (`unten(…)`), kommt sie vor seinem Rumpf ohne Argumente dran: hier als Kette von
  // Bau-Schritten (Basis zuerst) statt als Rekursion, damit lange Klassenketten den Stack des Wirts nicht füllen (§14.4).
  bauplan(k, o, pos, ben, ck) {
    let danach = null;
    for (;;) {
      // Klassen ohne eigenen Konstruktor reichen die Argumente an die Basis weiter; ihre Felder kommen nach der Basis dran.
      // Den Konstruktor ruft dann die Klasse direkt darunter.
      let c = k, m = null, sc = null;
      while (c !== null && c.nativKtor === null && c.ktoren.length === 0) { ck = c; c = c.basis; }
      if (c === null) { if (pos.length || ben !== null) this.keinKonstruktor(k); }
      else if (c.nativKtor !== null) c.nativKtor(o, pos);
      else { m = this.waehleKonstruktor(c, pos, ben, ck); sc = this.methodenScope(m, { dies: o, klasse: c, ktor: true }, pos, ben, 'Konstruktor von'); }
      danach = new Bau(o, k, c, m, sc, danach);
      if (m === null || m.hatUnten || c.basis === null) return danach;
      ck = c; k = c.basis; pos = []; ben = null;
    }
  }
  baue(b) {
    for (; b !== null; b = b.danach) {
      if (b.m !== null) {
        if (!b.m.hatUnten) this.feldInit(b.c, b.o);
        this.konstruktorRumpf(b.m, b.sc);
      }
      if (b.c !== b.k) this.feldInit(b.k, b.o);
    }
  }
  keinKonstruktor(k) {
    while (k.basis !== null) k = k.basis;
    throw this.ananas('LaufzeitAnanas', 'Klasse \'' + k.name + '\' hat keinen Konstruktor, bekam aber Argumente.');
  }

  waehleKonstruktor(k, pos, ben, ck) {
    const m = this.waehle(k.ktoren, this.anzahl(pos, ben));
    if (!this.darfRufen(m, ck)) {
      throw this.ananas('ZugriffsAnanas', 'Konstruktor von \'' + k.name + '\' ist ' + m.sicht + (m.sicht === 'geheimrezept' ? ' – Zugriff verweigert.' : ' – nur für die Familie.'));
    }
    return m;
  }

  konstruktorRumpf(m, sc) {
    if (++this.st > MAX_STAPEL) { this.st--; throw this.stapel(); }
    const z = this.z, s = this.s, d = this.d;
    try {
      const body = m.body.body;
      for (let i = 0; i < body.length; i++) {
        const r = this.fuehre(body[i], sc);
        if (r !== undefined) { this.rueck = null; break; }
      }
    } finally {
      this.st--;
      this.z = z; this.s = s; this.d = d;
    }
  }

  // Feld-Initialisierer von k; ohne eigenen Konstruktor auch die der Basisklassen bis zur nächsten mit einem (Basis zuerst)
  feldInit(k, o) {
    const liste = k.initListe !== null ? k.initListe : this.feldListe(k);
    if (liste.length === 0) return;
    // je Klasse mit Initialisierern eine Ebene, solange sie laufen (§14.4)
    if (++this.st > MAX_STAPEL) { this.st--; throw this.stapel(); }
    for (let i = 0; i < liste.length; i++) {
      this.setzeFeld(o, liste[i], this.ausw(liste[i].d.init, this.feldScope(liste[i].klasse, o)));
    }
    this.st--;
  }
  // Einmal je Klasse zusammengestellt
  feldListe(k) {
    const r = [];
    let c = k;
    do {
      const t = [];
      for (const f of c.felder) for (const d of f.decls) if (d.init !== null) t.push({ f, d, klasse: c });
      r.unshift(...t);
      c = c.basis;
    } while (k.ktoren.length === 0 && c !== null && c.nativKtor === null && c.ktoren.length === 0);
    return k.initListe = r;
  }
  feldScope(klasse, o) { return new Scope(this.global, { dies: o, klasse, ktor: true }, true); }
  setzeFeld(o, e, v) {
    this.pruefeTyp(e.f.typ, v, e.d.name);
    this.objFeld(o, e.d.name, e.klasse).w = v;
  }
}
laufzeitTeil(LaufzeitAufrufe);
