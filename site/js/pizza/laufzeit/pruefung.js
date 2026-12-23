// pizza-Interpreter · Deklarationen registrieren und Startprüfungen (SPEC §14.7)
// Abschnitt von site/js/pizza.js (gemeinsamer Gültigkeitsbereich; Reihenfolge und Bau: scripts/baue-pizza.js).

// Alle unten(…) in einem Konstruktorrumpf, auch in Ausdrücken und Lambdas, in Quelltextreihenfolge
function untenAufrufe(body) {
  const r = [], stapel = [body];
  while (stapel.length) {
    const n = stapel.pop();
    if (n.k === 'UntenCall') r.push(n);
    for (const key in n) { const x = n[key]; if (x !== null && typeof x === 'object') stapel.push(x); }
  }
  return r.sort((a, b) => a.z - b.z || a.s - b.s);
}
// Steht unten(…) im Rumpf, entfällt der Basiskonstruktor ohne Argumente (§14.9); dass es dann auf jedem Weg genau einmal steht,
// prüft untenFehler vor dem Start. Auch vom Compiler genutzt.
function hatUnten(body) { return untenAufrufe(body).length > 0; }

// Wege durch einen Konstruktorrumpf (P0022, K-178) → null | { text, n }. Ein Zustand ist eine Menge von Wegen als Bits:
// 1 = es gibt einen Weg hierher ohne unten(…), 2 = einen mit. Wege, die werfen, sind frei.
function untenFehler(body) {
  const alle = untenAufrufe(body);
  if (!alle.length) return null;
  const gesehen = new Set();
  let doppelt = null, schleifen = 0;
  // Wege aus dem gerade betrachteten Stück: serviere, abbrechen, weiter und Würfe (für die Fänge eines probier)
  let raus = { serviere: 0, abbrechen: 0, weiter: 0, wurf: 0 };
  const stueck = (fn) => {
    const alt = raus, r = raus = { serviere: 0, abbrechen: 0, weiter: 0, wurf: 0 };
    r.ende = fn();
    raus = alt;
    return r;
  };
  const dazu = (r, ...arten) => { for (const a of arten) raus[a] |= r[a]; };
  const folge = (body, w) => { for (const st of body) w = weg(st, w); return w; };
  // rand läuft hinter jeder Art, den Block zu verlassen; springt er selbst heraus, gilt das. Je Zustand einmal gerechnet (verschachtelt)
  const raender = new Map();
  const rand = (block, w) => {
    if (!raender.has(block)) raender.set(block, []);
    const je = raender.get(block);
    if (je[w] === undefined) je[w] = stueck(() => weg(block, w));
    dazu(je[w], 'serviere', 'abbrechen', 'weiter', 'wurf');
    return je[w].ende;
  };
  // Wege w vor der Anweisung → Wege dahinter
  const weg = (st, w) => {
    switch (st.k) {
      case 'Leer': return w;
      case 'Block': return folge(st.body, w);
      case 'Abbrechen': raus.abbrechen |= w; return 0;
      case 'Weiter': raus.weiter |= w; return 0;
      case 'Serviere': if (st.e !== null) raus.wurf |= w; raus.serviere |= w; return 0;
      case 'Probier': {
        const b = stueck(() => folge(st.block.body, w));
        const f = stueck(() => st.faenge.reduce((e, x) => e | weg(x.block, b.wurf), 0));
        f.ende |= b.ende;
        f.wurf |= b.wurf;   // kein Fang passt
        for (const a of ['serviere', 'abbrechen', 'weiter']) f[a] |= b[a];
        if (st.rand !== null) for (const a of ['ende', 'serviere', 'abbrechen', 'weiter', 'wurf']) f[a] = rand(st.rand, f[a]);
        dazu(f, 'serviere', 'abbrechen', 'weiter', 'wurf');
        return f.ende;
      }
    }
    raus.wurf |= w;   // jede andere Anweisung kann werfen – unten(…) selbst, bevor es zählt
    switch (st.k) {
      case 'Wirf': return 0;
      case 'AusdrAnw':
        if (st.e.k !== 'UntenCall') return w;
        if (schleifen === 0) gesehen.add(st.e);
        if ((w & 2) && doppelt === null) doppelt = st.e;
        return w ? 2 : 0;
      case 'Falls': return weg(st.dann, w) | (st.sonst !== null ? weg(st.sonst, w) : w);
      case 'Waehle': {
        const r = stueck(() => st.faelle.reduce((e, c) => e | weg(c.body, w), st.faelle.some(c => c.labels === null) ? 0 : w));
        dazu(r, 'serviere', 'weiter', 'wurf');
        return r.ende | r.abbrechen;
      }
      case 'Solange': case 'Fuer': case 'FuerJedes': {
        // null Durchläufe sind immer möglich; ein unten(…) darin ist ein Fehler (unten)
        schleifen++;
        const r = stueck(() => weg(st.body, w));
        schleifen--;
        dazu(r, 'serviere', 'wurf');
        return w;
      }
    }
    return w;
  };
  const ende = folge(body, 1) | raus.serviere;
  const lose = alle.find(u => !gesehen.has(u));
  if (lose) return { text: 'unten(…) muss auf jedem Weg oder gar nicht stehen – nicht in einer Schleife, einem Lambda oder einem Ausdruck.', n: lose };
  if (ende & 1) return { text: 'unten(…) muss auf jedem Weg oder gar nicht stehen.', n: alle[0] };
  if (doppelt !== null) return { text: 'unten(…) darf auf jedem Weg nur einmal stehen.', n: doppelt };
  return null;
}

// Laufzeit: Deklarationen und Startprüfung
class LaufzeitPruefung {
  registriere(d) {
    switch (d.k) {
      case 'Klasse': {
        const k = new Klasse(d.name, d);
        k.rohling = d.mods.indexOf('rohling') >= 0;
        k.gebacken = d.mods.indexOf('gebacken') >= 0;
        k.calzone = d.mods.indexOf('calzone') >= 0;
        for (const f of d.felder) {
          const info = { typ: f.typ, decls: f.decls, gebacken: f.mods.indexOf('gebacken') >= 0, sicht: sichtbarkeit(f.mods) };
          if (f.mods.indexOf('tiefkühl') >= 0) {
            k.statischeFelder.push(info);
            for (const dd of f.decls) {
              const v = new Var(standardWert(f.typ), f.typ, info.gebacken);
              v.mod = info.sicht; v.klasse = k;
              k.statisch.set(dd.name, v);
            }
          } else k.felder.push(info);
        }
        for (const md of d.methoden) {
          const m = new Methode(md, k);
          this.alleMethoden.push(m);
          const l = k.methoden.get(m.name);
          if (l) l.push(m); else k.methoden.set(m.name, [m]);
        }
        for (const kd of d.ktoren) {
          const m = new Methode(kd, k);
          m.statisch = false;
          m.hatUnten = hatUnten(kd.body.body);
          k.ktoren.push(m);
        }
        this.klassen.set(d.name, k);
        this.vonDekl.set(d, k);
        this.klassenListe.push(k);
        for (const inn of d.innere) this.registriere(inn);
        break;
      }
      case 'Rezeptur': {
        const r = new Rezeptur(d.name, d);
        r.methoden = d.methoden.map(m => m.name);
        this.klassen.set(d.name, r);
        this.vonDekl.set(d, r);
        break;
      }
      case 'Enum': {
        const e = new EnumTyp(d.name);
        d.werte.forEach((w, i) => { const ew = new EnumWert(e, w.n, i + 1); e.werte.push(ew); e.nachName.set(w.n, ew); });
        this.klassen.set(d.name, e);
        break;
      }
      case 'Methode': {
        const m = new Methode(d, null);
        m.statisch = true;
        this.alleMethoden.push(m);
        const v = this.global.vars.get(d.name);
        if (v && v.w instanceof Gebunden) v.w.liste.push(m);
        else this.global.vars.set(d.name, new Var(new Gebunden(null, [m], d.name, null, null), null, false));
        break;
      }
    }
  }

  pf(code, text, n) { return new PizzaFehlerSig(code, text, n ? n.z : null, n ? n.s : null, n ? n.di : 0); }

  pruefe() {
    const dekls = [];
    const sammle = (d) => { dekls.push(d); if (d.k === 'Klasse') for (const i of d.innere) sammle(i); };
    for (const d of this.ast.body) if (DEKL.has(d.k)) sammle(d);
    this.pruefeEinzeln(dekls);
    // Durchgang 1: Q0004, Basisklassen, P0011
    for (const d of dekls) {
      if (d.k === 'Enum') {
        if (d.werte.length !== 4) throw this.pf('Q0004', 'quattrostagioni braucht genau 4 Werte, nicht ' + d.werte.length + '.', d);
      } else if (d.k === 'Klasse') {
        const k = this.vonDekl.get(d);
        if (d.basis) {
          const b = this.klassen.get(d.basis.name);
          if (!(b instanceof Klasse)) throw this.pf('P0010', 'Klasse \'' + d.name + '\' erbt von \'' + d.basis.name + '\' – diese Klasse gibt es nicht.', d.basis);
          if (b.gebacken) throw this.pf('P0011', 'Klasse \'' + d.name + '\' kann nicht von \'' + b.name + '\' erben – \'' + b.name + '\' ist gebacken.', d.basis);
          k.basis = b;
        }
        for (const t of d.erfuellt) {
          const r = this.klassen.get(t.name);
          if (!(r instanceof Rezeptur)) throw this.pf('P0010', 'Klasse \'' + d.name + '\' erfüllt \'' + t.name + '\' – diese Rezeptur gibt es nicht.', t);
          k.erfuellt.push(r);
        }
      } else if (d.k === 'Rezeptur') {
        const r = this.vonDekl.get(d);
        for (const t of d.basen) {
          const b = this.klassen.get(t.name);
          if (!(b instanceof Rezeptur)) throw this.pf('P0010', 'Rezeptur \'' + d.name + '\' erbt von \'' + t.name + '\' – diese Rezeptur gibt es nicht.', t);
          r.basen.push(b);
        }
      }
    }
    // Zyklen
    for (const k of this.klassenListe) {
      const gesehen = new Set();
      for (let c = k; c; c = c.basis) {
        if (gesehen.has(c)) throw this.pf('P0010', 'Klasse \'' + k.name + '\' erbt im Kreis – das ist ein Teigknoten.', k.decl);
        gesehen.add(c);
      }
    }
    for (const d of dekls) {
      if (d.k !== 'Rezeptur') continue;
      const r = this.vonDekl.get(d);
      if (r.basen.some(b => this.rezepturErreicht(b, r, new Set()))) throw this.pf('P0010', 'Rezeptur \'' + r.name + '\' erbt im Kreis – das ist ein Teigknoten.', d);
    }
    // Durchgang 2: R0001, A0001
    for (const d of dekls) {
      if (d.k === 'Klasse') {
        const k = this.vonDekl.get(d);
        if (!k.rohling) {
          for (let c = k; c; c = c.basis) {
            for (const r of c.erfuellt) {
              for (const mn of this.rezepturMethoden(r, new Set())) {
                if (!this.hatImplementierung(k, mn)) throw this.pf('R0001', 'Klasse \'' + k.name + '\' erfüllt Rezeptur \'' + r.name + '\' nicht: Methode \'' + mn + '\' fehlt.', d);
              }
            }
          }
        }
        for (const md of d.methoden) {
          if (!md.annos.some(a => a.name === 'PizzaÜberschreibt')) continue;
          let ok = md.name === 'alsText' || (this.istAnanasKlasse(k) && md.name in ANANAS_M) || (this.istKniffKlasse(k) && KNIFF_NAMEN.has(md.name));
          if (!ok && k.basis && this.findeMethodeListe(k.basis, md.name)) ok = true;
          if (!ok) {
            for (let c = k; c && !ok; c = c.basis) {
              for (const r of c.erfuellt) if (this.rezepturMethoden(r, new Set()).indexOf(md.name) >= 0) ok = true;
            }
          }
          if (!ok) throw this.pf('A0001', 'Methode \'' + md.name + '\' in \'' + k.name + '\' ist mit @PizzaÜberschreibt markiert, überschreibt aber nichts.', md);
        }
      }
    }
    this.pruefeHerd();
    this.pruefeKlang();
  }

  // Was jede Deklaration für sich falsch macht: P0016 (Name zweimal in einer Datei, K-177), P0022 (unten(…) nur auf manchen Wegen, K-178)
  pruefeEinzeln(dekls) {
    const ART = { Klasse: 'klasse', Rezeptur: 'rezeptur', Enum: 'quattrostagioni' };
    const typen = new Map(), funktionen = new Map();
    const einmal = (m, key, n, z, s, text) => {
      const a = m.get(key);
      if (a !== undefined) throw this.pf('P0016', text(a), { z, s, di: n.di });
      m.set(key, n);
    };
    const zahl = (n) => n + (n === 1 ? ' Parameter' : ' Parametern');
    // Überladungen unterscheiden sich in der Parameterzahl – bei gleicher Zahl käme die zweite nie dran
    const rezept = (m, d, was) => einmal(m, d.name + ' ' + d.params.length, d, d.z, d.s,
      a => was + ' mit ' + zahl(d.params.length) + ' gibt es zweimal (Zeile ' + a.z + ' und Zeile ' + d.z + ').');
    const mitglied = (m, w, name, was, wo) => einmal(m, name, w, w.z, w.s, a => was + ' \'' + name + '\' gibt es in \'' + wo + '\' zweimal (Zeile ' + a.z + ' und Zeile ' + w.z + ').');
    for (const d of dekls) {
      if (d.k === 'Methode') { rezept(funktionen, d, 'Funktion \'' + d.name + '\''); continue; }
      einmal(typen, d.name, d, d.z, d.s, a => '\'' + d.name + '\' gibt es zweimal – als ' + ART[a.k] + ' (Zeile ' + a.z + ') und als ' + ART[d.k] + ' (Zeile ' + d.z + ').');
      if (d.k === 'Enum') {
        const werte = new Map();
        for (const w of d.werte) mitglied(werte, w, w.n, 'Wert', d.name);
      } else if (d.k === 'Klasse') {
        const felder = new Map(), methoden = new Map(), ktoren = new Map();
        for (const f of d.felder) for (const x of f.decls) mitglied(felder, x, x.name, 'Feld', d.name);
        for (const m of d.methoden) rezept(methoden, m, 'Methode \'' + m.name + '\' in \'' + d.name + '\'');
        for (const kd of d.ktoren) {
          rezept(ktoren, kd, 'Konstruktor von \'' + d.name + '\'');
          const u = untenFehler(kd.body.body);
          if (u !== null) throw this.pf('P0022', 'Konstruktor von \'' + d.name + '\': ' + u.text, u.n);
        }
      }
    }
  }

  rezepturMethoden(r, gesehen) {
    if (gesehen.has(r)) return [];
    gesehen.add(r);
    let l = r.methoden.slice();
    for (const b of r.basen) l = l.concat(this.rezepturMethoden(b, gesehen));
    return l;
  }

  // Weg von r nach ziel über die Basis-Rezepturen? (kreisfest – für die Suche nach Kreisen selbst; Rauten sind erlaubt)
  rezepturErreicht(r, ziel, gesehen) {
    if (r === ziel) return true;
    if (gesehen.has(r)) return false;
    gesehen.add(r);
    return r.basen.some(b => this.rezepturErreicht(b, ziel, gesehen));
  }

  hatImplementierung(k, name) {
    for (let c = k; c; c = c.basis) {
      const l = c.methoden.get(name);
      if (l && l.some(m => m.body !== null)) return true;
    }
    return false;
  }

  rezepturErbt(r, ziel) {
    if (r === ziel) return true;
    for (const b of r.basen) if (this.rezepturErbt(b, ziel)) return true;
    return false;
  }

  vorbereiten() {
    const spaeter = [];
    for (const m of this.alleMethoden) {
      for (const a of m.decl.annos) {
        if (liestKlassenfeld(a.args, n => { const k = this.klassen.get(n); return k instanceof Klasse && !k.eingebaut; })) spaeter.push([m, a]);
        else this.werteAnnotation(m, a);
      }
    }
    for (const k of this.klassenListe) {
      const ctx = { dies: null, klasse: k, ktor: false };
      for (const f of k.statischeFelder) {
        for (const d of f.decls) {
          if (d.init === null) continue;
          this.z = d.z; this.s = d.s; this.d = d.di;
          const sc = new Scope(this.global, ctx, true);
          const v = this.ausw(d.init, sc);
          this.pruefeTyp(f.typ, v, d.name);
          k.statisch.get(d.name).w = v;
        }
      }
    }
    for (const [m, a] of spaeter) this.werteAnnotation(m, a);
  }

  werteAnnotation(m, a) {
    if (a.name === 'Kühlschrank') {
      let e = null;
      if (a.args) {
        const b = a.args.ben.find(x => x.name === 'haltbar');
        e = b ? b.e : (a.args.pos[0] || null);
      }
      if (e === null) m.haltbar = Infinity;
      else {
        this.z = a.z; this.s = a.s; this.d = a.di;
        m.haltbar = this.dauerMs(this.ausw(e, this.global), '@Kühlschrank(haltbar: …)');
      }
    } else if (a.name === 'PizzaVeraltet') {
      let grund = '';
      if (a.args) {
        const b = a.args.ben.find(x => x.name === 'grund');
        const e = b ? b.e : (a.args.pos[0] || null);
        if (e) { this.z = a.z; this.s = a.s; this.d = a.di; grund = this.text(this.ausw(e, this.global)); }
      }
      m.veraltet = grund;
    }
  }
}
laufzeitTeil(LaufzeitPruefung);
