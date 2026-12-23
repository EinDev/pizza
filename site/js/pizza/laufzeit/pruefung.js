// pizza-Interpreter · Deklarationen registrieren und Startprüfungen (SPEC §14.7)
// Abschnitt von site/js/pizza.js (gemeinsamer Gültigkeitsbereich; Reihenfolge und Bau: scripts/baue-pizza.js).

// Ruft jeder Weg durch den Konstruktorrumpf unten(…)? Dann entfällt der Basiskonstruktor ohne Argumente (§14.9). Auch vom Compiler
// genutzt. Ein unten(…) direkt im Rumpf gilt immer, auch hinter einem vorzeitigen serviere.
function untenSicher(body) { return body.some(st => st.k === 'AusdrAnw' && st.e.k === 'UntenCall') || untenWege(body) === 2; }

// 2 = jeder Weg ruft unten(…) oder wirft, 1 = jeder Weg wirft (ohne unten), 0 = es gibt einen Weg ohne beides
function untenWege(body) {
  const arm = (b) => untenWege(b.k === 'Block' ? b.body : [b]);
  const alle = (arme) => arme.includes(0) ? 0 : Math.max(...arme);
  const weg = (st) => {
    switch (st.k) {
      case 'AusdrAnw': return st.e.k === 'UntenCall' ? 2 : 0;
      case 'Wirf': return 1;
      case 'Block': return untenWege(st.body);
      case 'Falls': return st.sonst !== null ? alle([arm(st.dann), arm(st.sonst)]) : 0;
      case 'Waehle': return st.faelle.some(c => c.labels === null) ? alle(st.faelle.map(c => arm(c.body))) : 0;
      case 'Probier': {
        const r = st.rand !== null ? arm(st.rand) : 0;
        if (r === 0 && springtRaus(st.rand)) return 0;
        return Math.max(r, alle([arm(st.block), ...st.faenge.map(f => arm(f.block))]));
      }
    }
    return 0;
  };
  for (const st of body) {
    const w = weg(st);
    if (w > 0) return w;
    if (springtRaus(st)) return 0;   // vor dem unten(…) kann der Weg schon enden
  }
  return 0;
}

// Enthält die Anweisung serviere, abbrechen oder weiter? (Lambdas sind Ausdrücke und zählen nicht)
function springtRaus(st) {
  if (Array.isArray(st)) return st.some(springtRaus);
  if (st === null || st === undefined) return false;
  if (st.k === 'Serviere' || st.k === 'Abbrechen' || st.k === 'Weiter') return true;
  return [st.body, st.dann, st.sonst, st.block, st.rand, st.faelle, st.faenge].some(springtRaus);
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
          m.hatUnten = untenSicher(kd.body.body);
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
        d.werte.forEach((w, i) => { const ew = new EnumWert(e, w.n, i + 1); e.werte.push(ew); if (!e.nachName.has(w.n)) e.nachName.set(w.n, ew); });   // doppelter Name: der erste gilt (wie in der Wasm-Laufzeit)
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
    // Durchgang 1: Q0004, Basisklassen, P0011
    for (const d of dekls) {
      if (d.k === 'Enum') {
        if (d.werte.length !== 4) throw this.pf('Q0004', 'quattrostagioni braucht genau 4 Werte, nicht ' + d.werte.length + '.', d);
      } else if (d.k === 'Klasse') {
        // Gleicher Name in einer Datei: der spätere gilt (SPEC §2.4), geprüft wird jede Deklaration für sich. Nur eine Klasse, deren
        // Name danach an etwas anderes geht, kann es nicht geben.
        if (!(this.klassen.get(d.name) instanceof Klasse)) {
          const x = dekls.filter(e => e.k !== 'Methode' && e.name === d.name).pop();
          throw this.pf('P0016', '\'' + d.name + '\' gibt es zweimal – als klasse (Zeile ' + d.z + ') und als ' + (x.k === 'Enum' ? 'quattrostagioni' : 'rezeptur') + ' (Zeile ' + x.z + ').', x);
        }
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
