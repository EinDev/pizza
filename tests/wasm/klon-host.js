'use strict';
/*
 * Minimaler Host mit „Köchen“ für die Küchenbrigade (HOST-ABI §2 Gruppe `kueche`, §3 `kueche_stueck`; THREADS.md §4.4).
 * Prüft den Klon-Vertrag schon vor P3: `kueche_auftrag` kopiert den Speicher der Hauptinstanz in Klon-Instanzen desselben
 * Moduls und ruft dort `kueche_stueck(auftrag, i)`; die Hauptinstanz holt die Berichte über `kueche_bericht` (Retry K-013).
 * Alles sequentiell im selben Thread – die Planung ist frei (D2), deshalb mehrere Strategien:
 *   vor   – ein Klon für alle Stücke, 1 … n          rueck – ein Klon, n … 1 (Klon führt mehrere Stücke nacheinander aus)
 *   je    – je Stück ein frischer Klon                 Klone dürfen keine Ausgabe-/Ende-Imports rufen (sonst Fehler)
 */
const ARTEN = ['syntax', 'pizzafehler', 'ananas', 'limit'];

function fuehreMitKlonen(modul, optionen = {}, strategie = 'vor') {
  const ereignisse = [];
  const emit = (e) => ereignisse.push(e);
  const dek = new TextDecoder();
  let inst = null;
  const mem = () => new Uint8Array(inst.exports.memory.buffer);
  const t = (p, n) => dek.decode(mem().subarray(p, p + n));
  const pos = (x) => (x > 0 ? x : null);
  const eingabe = Array.isArray(optionen.eingabe) ? optionen.eingabe.slice() : [];
  let eof = false, ausstehend = null;
  const echtzeit = typeof optionen.echtzeit === 'number' ? Math.round(optionen.echtzeit) : 1700000000000;
  const zone = typeof optionen.zone === 'number' ? Math.round(optionen.zone) : 0;   // feste Wanduhr → 0 (K-154)
  let berichte = null;
  const stats = { auftraege: 0, stuecke: 0, klone: 0 };

  const klonImporte = () => {
    const verboten = (name) => () => { throw new Error('Klon rief pizza.' + name); };
    const pizza = {};
    for (const n of ['ausgabe', 'schreibe', 'fehlerausgabe', 'leeren', 'warnung', 'fehler', 'panik', 'ui_senden', 'vorrat_lesen', 'vorrat_schreiben', 'kueche_bericht', 'zwischenablage_lege', 'stammtisch_tu', 'stammtisch_lies', 'link_lies', 'link_setze']) pizza[n] = verboten(n);
    pizza.eingabe = () => -1;
    pizza.ui_warte = (p, kap) => (kap < 0 ? 0 : -1);
    pizza.echtzeit_ms = () => echtzeit;
    pizza.zone_ms = () => zone;
    pizza.kueche_auftrag = () => -1;
    // Gruppe herd: in Klonen immer Trap (HOST-ABI §2) – die Laufzeit wirft dort vorher die KüchenAnanas
    const herd = {};
    for (const im of WebAssembly.Module.imports(modul)) {
      if (im.module === 'herd') herd[im.name] = () => { throw new Error('Klon rief herd.' + im.name); };
      else if (im.module === 'pizza' && im.name.startsWith('herd_')) pizza[im.name] = verboten(im.name);
    }
    // Gruppe klang (K-153) ebenso
    const klang = {};
    for (const im of WebAssembly.Module.imports(modul)) {
      if (im.module === 'klang') klang[im.name] = () => { throw new Error('Klon rief klang.' + im.name); };
      else if (im.module === 'pizza' && im.name.startsWith('klang_')) pizza[im.name] = verboten(im.name);
    }
    return { pizza, herd, klang };
  };
  const neuerKlon = (schnapp) => {
    stats.klone++;
    const k = new WebAssembly.Instance(modul, klonImporte());
    const fehlt = schnapp.length / 65536 - k.exports.memory.buffer.byteLength / 65536;
    if (fehlt > 0) k.exports.memory.grow(fehlt);
    new Uint8Array(k.exports.memory.buffer).set(schnapp);
    return k;
  };
  const stueck = (k, auftrag, i) => {
    stats.stuecke++;
    const [p, n] = k.exports.kueche_stueck(auftrag, i);
    return new Uint8Array(k.exports.memory.buffer).slice(p, p + n);
  };

  const pizza = {
    ausgabe: (p, n) => emit({ typ: 'ausgabe', text: t(p, n) }),
    schreibe: (p, n) => emit({ typ: 'ausgabe', text: t(p, n), umbruch: false }),
    fehlerausgabe: (p, n) => emit({ typ: 'fehlerausgabe', text: t(p, n) }),
    leeren: () => emit({ typ: 'leeren' }),
    warnung: (cp, cn, tp, tn, dp, dn, z, s) => emit({ typ: 'warnung', code: t(cp, cn), text: t(tp, tn), datei: dn > 0 ? t(dp, dn) : null, zeile: pos(z), spalte: pos(s) }),
    fehler: (a, cp, cn, tp, tn, dp, dn, z, s) => emit({ typ: 'fehler', code: t(cp, cn), art: ARTEN[a], text: t(tp, tn), datei: dn > 0 ? t(dp, dn) : null, zeile: pos(z), spalte: pos(s) }),
    panik: (p, n) => emit({ typ: 'panik', text: t(p, n) }),
    eingabe: (art, pp, pn, bp, kap) => {
      if (art === 2) return !eof && eingabe.some(x => x !== null) ? 1 : 0;
      if (ausstehend === null) {
        let z = null;
        if (!eof && eingabe.length) z = eingabe.shift();
        if (z === null) eof = true;
        emit({ typ: 'eingabe', text: z });
        if (z === null) return -1;
        ausstehend = new TextEncoder().encode(z);
      }
      const b = ausstehend;
      if (b.length > kap) return b.length;
      mem().set(b, bp);
      ausstehend = null;
      return b.length;
    },
    ui_senden: (p, n) => emit({ typ: 'ui', nachricht: JSON.parse(t(p, n)) }),
    ui_warte: (p, kap) => (kap < 0 ? 0 : -1),
    vorrat_lesen: (np, nn, bp, kap) => (kap < 0 ? 0 : -1),
    vorrat_schreiben: (np, nn, jp, jn, ep, en) => { const ev = JSON.parse(t(ep, en)); emit({ typ: 'vorrat', name: t(np, nn), schluessel: ev.schluessel, wert: ev.wert }); return 0; },
    stammtisch_tu: () => 0, stammtisch_lies: () => 0,
    zwischenablage_lege: (p, n) => { emit({ typ: 'zwischenablage', text: t(p, n), ok: false }); return 0; },
    link_lies: () => 0,
    link_setze: (p, n) => { emit({ typ: 'link', werte: t(p, n), ok: false }); return 0; },
    echtzeit_ms: () => echtzeit,
    zone_ms: () => zone,
    kueche_auftrag: (auftrag, n) => {
      stats.auftraege++;
      const schnapp = mem().slice();
      berichte = new Array(n).fill(null);
      if (strategie === 'je') {
        for (let i = 1; i <= n; i++) berichte[i - 1] = stueck(neuerKlon(schnapp), auftrag, i);
      } else {
        const k = neuerKlon(schnapp);
        const reihe = [];
        for (let i = 1; i <= n; i++) reihe.push(i);
        if (strategie === 'rueck') reihe.reverse();
        for (const i of reihe) berichte[i - 1] = stueck(k, auftrag, i);
      }
      return 0;
    },
    kueche_bericht: (i, p, kap) => {
      const b = berichte && berichte[i - 1];
      if (!b) return -2;
      if (b.length > kap) return b.length;
      mem().set(b, p);
      return b.length;
    },
  };
  // Gruppe herd (nur Hauptinstanz): Kern-Exporte direkt, Kopierweg, kein Renderer
  let herd = {};
  if (WebAssembly.Module.imports(modul).some(i => i.module === 'herd')) {
    const kern = new WebAssembly.Instance(new WebAssembly.Module(require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'site', 'js', 'herd', 'kern.wasm'))), {}).exports;
    const km = () => new Uint8Array(kern.memory.buffer);
    herd = kern;
    pizza.herd_kern = () => 1;
    pizza.herd_schreibe = (kp, pp, n) => { km().set(mem().subarray(pp, pp + n), kp); };
    pizza.herd_lies = (pp, kp, n) => { mem().set(km().subarray(kp, kp + n), pp); };
    pizza.herd_kehre = () => 0;
    pizza.herd_warte = (p, kap) => (kap < 0 ? 0 : -1);
    pizza.herd_senden = (p, n) => { const d = JSON.parse(t(p, n)); const art = d.art; delete d.art; emit(Object.assign({ typ: 'herd', art }, d)); };
  }
  // Gruppe klang (nur Hauptinstanz): Erzeuger-Exporte direkt, Kopierweg, Ereignisse
  let klang = {};
  if (WebAssembly.Module.imports(modul).some(i => i.module === 'klang')) {
    const kk = new WebAssembly.Instance(new WebAssembly.Module(require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'site', 'js', 'herd', 'klang.wasm'))), {}).exports;
    const km = () => new Uint8Array(kk.memory.buffer);
    klang = kk;
    pizza.klang_kern = () => 1;
    pizza.klang_schreibe = (kp, pp, n) => { km().set(mem().subarray(pp, pp + n), kp); };
    pizza.klang_lies = (pp, kp, n) => { mem().set(km().subarray(kp, kp + n), pp); };
    pizza.klang_senden = (p, n) => { const d = JSON.parse(t(p, n)); const art = d.art; delete d.art; emit(Object.assign({ typ: 'klang', art }, d)); };
  }
  inst = new WebAssembly.Instance(modul, { pizza, herd, klang });
  const e = inst.exports;
  if (typeof optionen.schrittLimit === 'number' && optionen.schrittLimit > 0) e.limit_setzen(optionen.schrittLimit);
  if (typeof optionen.zufallsSaat === 'number' && Number.isInteger(optionen.zufallsSaat)) e.saat_setzen(optionen.zufallsSaat);
  for (const a of (Array.isArray(optionen.args) ? optionen.args.map(String) : [])) {
    const b = new TextEncoder().encode(a);
    const p = e.arg_puffer(b.length);
    mem().set(b, p);
    e.arg_fertig(b.length);
  }
  let exitCode;
  try { exitCode = e.start(); } catch (x) {
    emit({ typ: 'fehler', code: 'LaufzeitAnanas', art: 'ananas', text: 'Ungefangene Ananas – LaufzeitAnanas: Interner Fehler im Ofen.', datei: null, zeile: null, spalte: null, detail: String(x && x.message) });
    exitCode = 1;
  }
  emit({ typ: 'ende', exitCode, schritte: e.schritte(), zeitMs: e.zeitMs() });
  return { exitCode, ereignisse, schritte: e.schritte(), zeitMs: e.zeitMs(), stats };
}

module.exports = { fuehreMitKlonen };
