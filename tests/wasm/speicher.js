'use strict';
/*
 * Speicher und Aufwand der Laufzeit (gerufen von tests/wasm/run.js, einzeln: node tests/wasm/speicher.js):
 * Zwischenablagen der Laufzeit (Eingabezeilen, Theke-Ereignisse, Herd-Takte, Kammer-JSON) dürfen nicht liegen bleiben, und
 * Verketten, Zutaten, Bindungen, wennDa und zeichen(i) dürfen nicht quadratisch werden. Speicher wird über ein enges
 * `speicherMiB` geprüft (läuft es voll, endet der Lauf mit Exit 1), Aufwand über großzügige Zeitgrenzen: der frühere
 * quadratische Weg braucht ein Vielfaches davon.
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const Z = require(path.join(ROOT, 'site', 'js', 'pizzaiolo.js'));
const P = require(path.join(ROOT, 'site', 'js', 'pizza.js'));

/** Läuft im Wasm; Exit-Code und Ausgabe müssen stimmen. */
function wasm(quelle, soll, opt) {
  const r = Z.run(quelle, Object.assign({ motor: 'wasm', schrittLimit: 1e9 }, opt));
  const aus = r.ereignisse.filter(e => e.typ === 'ausgabe').map(e => e.text).join('|');
  if (r.exitCode !== 0 || aus !== soll) throw new Error('Exit ' + r.exitCode + ', Ausgabe ' + JSON.stringify(aus.slice(0, 200)) + ' ' + JSON.stringify(r.ereignisse.filter(e => e.typ === 'fehler')));
  return r;
}
function hoechstens(sek, fn) {
  const t0 = process.hrtime.bigint();
  fn();
  const s = Number(process.hrtime.bigint() - t0) / 1e9;
  if (s > sek) throw new Error(s.toFixed(1) + ' s statt höchstens ' + sek + ' s');
}
const warte = (n, ev) => { let i = 0; return () => (i++ < n ? ev : { typ: 'geschlossen' }); };

const MAGIE = Buffer.from('TEIGLING', 'latin1');

exports.pruefe = function (pruefe) {
  console.log('▶ speicher');
  // ---- Zwischenablagen
  for (const [name, lies] of [['lies', 'Bestellannahme.lies()'], ['frage', 'Bestellannahme.frage("")'], ['liesZahl', 'Bestellannahme.liesZahl()']]) {
    pruefe('5000 Eingabezeilen mit ' + name + ' in 4 MiB', () => {
      const q = 'salami n = 0;\nsolange (Bestellannahme.hatMehr()) { ' + lies + '; n++; }\nBote.schreibe("ok" + n);';
      const r = Z.run(q, { motor: 'wasm', speicherMiB: 4, eingabe: Array(5000).fill('7') });
      const aus = r.ereignisse.filter(e => e.typ === 'ausgabe').map(e => e.text).join('');
      if (r.exitCode !== 0 || aus !== 'ok5000') throw new Error(r.exitCode + ' ' + aus.slice(0, 80));
    });
  }
  pruefe('Eingabe: Zeile länger als der Lesepuffer, danach wieder kurze', () => {
    wasm('für (salami i : [1 .. 4]) { margherita z = Bestellannahme.lies(); Bote.sage(z.länge() + ":" + z.zeichen(1) + z.zeichen(z.länge())); }',
      '2:ab|200000:xö|1:cc|70000:yy', { eingabe: ['ab', 'x'.repeat(199999) + 'ö', 'c', 'y'.repeat(70000)] });
  });
  const theke = (rueckruf, vorher = '') => vorher + 'Theke t = neu Theke("x");\nTakt k = neu Takt(100ms, () -> { ' + rueckruf + ' });\nt.zeige(k);\nt.bediene();\n';
  pruefe('Theke: 100000 Takte mit leerem Rückruf in 4 MiB', () => { wasm(theke('') + 'Bote.sage("fertig");', 'fertig', { speicherMiB: 4, onUiWarte: warte(100000, { typ: 'takt', id: 'z1', anzahl: 1 }) }); });
  pruefe('Theke: 100000 Ereignisse für eine unbekannte ID in 4 MiB', () => { wasm(theke('') + 'Bote.sage("fertig");', 'fertig', { speicherMiB: 4, onUiWarte: warte(100000, { typ: 'klick', id: 'gibtEsNicht' }) }); });
  pruefe('Theke: 50000 Änderungen eines Schilds in 8 MiB', () => {
    const q = 'Theke t = neu Theke("x");\nSchild s = neu Schild("a");\ndiavolo an = nein;\nTakt k = neu Takt(100ms, () -> { an = !an; s.setzeText(an ? "eins" : "zwei").sichtbar(an); });\nt.zeige(neu Stapel([s, k]));\nt.bediene();\nBote.sage(s.text());';
    wasm(q, 'zwei', { speicherMiB: 8, onUiWarte: warte(50000, { typ: 'takt', id: 'z2', anzahl: 1 }) });
  });
  pruefe('Theke: voller Speicher in einem Rückruf ohne eigene Prüfung → fangbare Kühlschrank-Ananas (K-089)', () => {
    const q = 'Theke t = neu Theke("x");\nauto f = karton;\nTakt k = neu Takt(100ms, () -> { f = () -> 1; });\nt.zeige(k);\nprobier { t.bediene(); } verbrannt (Ananas a) { Bote.sage(a.holeNachricht()); Bote.sage("weiter " + 1); }';
    wasm(q, 'Der Kühlschrank ist voll (Speicherlimit erreicht).|weiter 1', { speicherMiB: 2, onUiWarte: warte(200000, { typ: 'takt', id: 'z1', anzahl: 1 }) });
  });
  pruefe('Herd: voller Speicher in einem Takt ohne eigene Prüfung → fangbare Kühlschrank-Ananas (K-089)', () => {
    const q = 'Herd h = neu Herd("x");\nBlech<Etwas> f = [];\nprobier { h.backe(() -> { f.hinzu(() -> 1); }); } verbrannt (Ananas a) { Bote.sage(a.holeNachricht()); Bote.sage("weiter " + 1); }';
    wasm(q, 'Der Kühlschrank ist voll (Speicherlimit erreicht).|weiter 1', { speicherMiB: 2, onUiWarte: warte(200000, { typ: 'takt', anzahl: 1 }) });
  });
  // ---- Aufräumen zwischen den Takten (K-218); aufraeumen: 1 = nach jedem Takt, Freies wird überschrieben
  const herd = (rueckruf, vorher, nachher) => vorher + '\nHerd h = neu Herd("x");\nh.backe(() -> { ' + rueckruf + ' });\n' + nachher;
  const abfall = herd('margherita t = "Takt " + h.bildnummer(); Etwas b = [t, neu Speisekarte<margherita, Etwas>().lege("x", [1, 2, 3])]; letzte = b;', 'Etwas letzte = [];', 'Bote.sage(letzte.stück(1) + " " + letzte.stück(2).hole("x"));');
  pruefe('Herd: 50000 Takte voller Abfall in 4 MiB', () => { wasm(abfall, 'Takt 50000 [1, 2, 3]', { speicherMiB: 4, onUiWarte: warte(50000, { typ: 'takt', anzahl: 1 }) }); });
  pruefe('Herd: abgeschaltet bleibt der Abfall liegen (Option und pizza.json)', () => {
    const voll = (r) => { if (!r.ereignisse.some((e) => e.typ === 'fehler' && /Kühlschrank ist voll/.test(e.text))) throw new Error('nicht voll: ' + JSON.stringify(r.ereignisse.slice(-2)).slice(0, 200)); };
    voll(Z.run(abfall, { motor: 'wasm', speicherMiB: 4, aufraeumen: 2, onUiWarte: warte(50000, { typ: 'takt', anzahl: 1 }) }));
    voll(Z.run({ dateien: { 'hauptgang.pizza': abfall, 'pizza.json': '{"pizza":1,"aufraeumen":false}' } }, { motor: 'wasm', speicherMiB: 4, onUiWarte: warte(50000, { typ: 'takt', anzahl: 1 }) }));
  });
  pruefe('Herd: Erreichtes überlebt jedes Aufräumen (Felder, Lambdas, Schlüssel, Texte, Kühlschrank)', () => {
    const vorher = 'klasse Kiste_ { Etwas inhalt; Kiste_(Etwas i) { dies.inhalt = i; } }\nklasse Rechner { salami n = 0; @kühlschrank speisekarte salami miss(Kiste_ k) { n++; serviere (n); } }\nBlech<Etwas> alle = []; Speisekarte<margherita, Etwas> karte = neu Speisekarte<margherita, Etwas>(); Blech<Etwas> fns = []; margherita lang = ""; Rechner r = neu Rechner(); salami falsch = 0;';
    const takt = 'salami nr = h.bildnummer(); Kiste_ k = neu Kiste_(["i" + nr]); falls (nr % 7 == 0) { alle.hinzu(k); karte.lege("k" + nr, k); fns.hinzu(() -> nr * 2); lang += "," + nr; } falls (r.miss(k) != nr) { falsch++; } falls (nr % 50 == 0) { alle.entferne(1); }';
    const nachher = 'margherita aus = ""; für (k : alle) { aus += k.inhalt.stück(1); } salami s = 0; für (f : fns) { s += f(); } Bote.sage(aus); Bote.sage(s + " " + lang + " " + karte.hole("k14").inhalt + " " + karte.länge() + " " + falsch);';
    const lauf = (motor, aufraeumen) => { const x = (motor === 'wasm' ? Z : P).run(herd(takt, vorher, nachher), { motor, aufraeumen, onUiWarte: warte(300, { typ: 'takt', anzahl: 1 }) }); return JSON.stringify([x.exitCode, x.ereignisse.filter((e) => e.typ !== 'herd')]); };
    const soll = lauf('interpreter');
    if (!/i21/.test(soll)) throw new Error(soll.slice(0, 300));
    for (const a of [0, 1, 2]) if (lauf('wasm', a) !== soll) throw new Error('Stufe ' + a + ': ' + lauf('wasm', a).slice(0, 300) + ' statt ' + soll.slice(0, 300));
  });
  pruefe('Herd: Werte in Lokalen überleben eine zweite Spielschleife und eine Schleife im Rückruf', () => {
    // `a`, `b` und `c` stehen nur in Lokalen (kein Lambda fängt sie ein); b entsteht zwischen den Schleifen, c in einer laufenden
    const q = 'Herd h = neu Herd("x"); Etwas muell = []; salami innen = 0;\n'
      + 'leer mach() { muell = ["Takt " + h.bildnummer(), [h.bildnummer(), 2]]; }\n'
      + 'leer mitLokal() { Etwas c = ["c" + h.bildnummer()]; innen = 0; h.backe(() -> { mach(); innen++; falls (innen > 20) { h.schliesse(); } }); mach(); Bote.sage(c + " " + muell); }\n'
      + 'leer spiel() { Etwas a = ["a" + 1]; salami n = 0; h.backe(() -> { mach(); n++; falls (n > 20) { h.schliesse(); } }); Etwas b = ["b" + n, a]; n = 0;'
      + ' h.backe(() -> { mach(); n++; falls (n == 5) { mitLokal(); } falls (n > 20) { h.schliesse(); } }); mach(); Bote.sage(a + " " + b + " " + muell); }\nspiel();';
    const lauf = (motor, aufraeumen) => { const x = (motor === 'wasm' ? Z : P).run(q, { motor, aufraeumen, onUiWarte: warte(300, { typ: 'takt', anzahl: 1 }) }); return JSON.stringify([x.exitCode, x.ereignisse.filter((e) => e.typ !== 'herd')]); };
    const soll = lauf('interpreter');
    if (!/\[b21, \[a1\]\]/.test(soll) || !/\[c\d+\]/.test(soll)) throw new Error(soll.slice(0, 400));
    for (const a of [0, 1, 2]) if (lauf('wasm', a) !== soll) throw new Error('Stufe ' + a + ': ' + lauf('wasm', a).slice(0, 300) + ' statt ' + soll.slice(0, 300));
  });
  pruefe('Vorratskammer: 3000 × 9 KB überschreiben in 8 MiB', () => {
    wasm('Vorratskammer v = neu Vorratskammer("spiel");\nBlech<salami> b = [1 .. 2000];\nfür (salami i = 0; i < 3000; i++) { v.lege("stand", b); }\nBote.sage((v.länge()));', '1', { speicherMiB: 8, vorrat: {} });
  });
  const takt = { typ: 'takt', anzahl: 1, tasten: ['a', 'Leertaste'], maus: [1, 20], knoepfe: 0 };
  pruefe('Herd: 20000 Takte mit bewegtem Teil in 6 MiB', () => {
    wasm('Herd h = neu Herd("x"); Teil t = h.rechteck(10, 10, 5, 5); h.backe(() -> { t.verschiebe(1, 0); }); Bote.sage((h.bildnummer()));', '20000', { speicherMiB: 6, onUiWarte: warte(20000, takt) });
  });
  pruefe('Herd: 4000 Takte mit 100 Kniffen (Fühler, Taster) in 6 MiB', () => {
    const q = 'klasse Stumm erbt Kniff { speisekarte leer takt() { } speisekarte leer beimBetreten(Teil t) { } }\nHerd h = neu Herd("A", breite: 320, hoehe: 180);\n' +
      'für (salami i : [1 .. 100]) { Teil t = h.kreis(i, 140, 8, farbe: "tomate"); t.mit(neu Fuehler()); t.mit(neu Stumm()); }\nh.backe(() -> { });\nBote.sage((h.bildnummer()));';
    wasm(q, '4000', { speicherMiB: 6, onUiWarte: warte(4000, takt) });
  });
  // ---- Verketten
  const bericht = 'margherita zeile(salami i) { serviere ("Zeile " + i + ": Bestellung Nummer " + i); }\nmargherita t = "";\nfür (salami i = 0; i < 8000; i = i + 1) { t = t + zeile(i) + "\\n"; }\nBote.sage((t.länge()));';
  pruefe('Bericht aus 8000 Zeilen einer Methode in 16 MiB', () => { wasm(bericht, '277780', { speicherMiB: 16 }); });
  pruefe('acht Texte abwechselnd verlängert in 24 MiB, Inhalt stimmt', () => {
    const v = 'abcdefgh'.split('');
    const q = v.map(x => 'margherita ' + x + ' = "";').join(' ') + '\nfür (salami i = 0; i < 20000; i++) { ' + v.map(x => x + ' = ' + x + ' + "' + x + '";').join(' ') + ' }\n' +
      'Bote.sage(' + v.map(x => '(' + x + ' == "' + x + '".wiederhole(20000))').join(' + "" + ') + ');';
    wasm(q, 'ja'.repeat(8), { speicherMiB: 24 });
  });
  pruefe('gemeinsames Präfix: Verlängern ändert keinen anderen Text, Kopien ohne Vorrat', () => {
    const q = 'margherita k = "";\nfür (salami i = 0; i < 1000; i++) { margherita x = "a" + i; k = k + "."; }\nBlech<margherita> b = [];\nfür (salami i = 0; i < 3000; i++) { b.hinzu(k + i); }\n' +
      'margherita l = b.stück(1) + "-links"; margherita r = b.stück(1) + "-rechts";\ndiavolo gut = ja;\nfür (salami i = 0; i < 3000; i++) { falls (b.stück(i + 1) != ".".wiederhole(1000) + i) { gut = nein; } }\n' +
      'Bote.sage(gut + " " + k.länge() + l.ersetze(".", "") + r.ersetze(".", ""));';
    wasm(q, 'ja 10000-links0-rechts', { speicherMiB: 16 });
  });
  // ---- Herd-Kern: große Bilder und viele kleine Stücke (K-220)
  const kernNeu = () => {
    const k = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(path.join(ROOT, 'site', 'js', 'herd', 'kern.wasm'))), {}).exports;
    k.welt_neu(320, 200, k.puffer(4), 0);
    return k;
  };
  const teigling = (kante, wert) => {
    const stufen = [];
    for (let k = kante; ; k >>= 1) { stufen.push(k * k * 4); if (k === 1) break; }
    const b = Buffer.alloc(52 + stufen.reduce((s, n) => s + 4 + n, 0), wert);
    MAGIE.copy(b); b.writeUInt16LE(1, 8); b[10] = 0; b[11] = stufen.length; b.writeUInt16LE(kante, 12); b.writeUInt16LE(kante, 14); b.writeUInt32LE(0, 16);
    let p = 52;
    for (const n of stufen) { b.writeUInt32LE(n, p); p += 4 + n; }
    return b;
  };
  const lade = (k, t) => {
    const p = k.puffer(t.length);
    new Uint8Array(k.memory.buffer).set(t, p);
    const id = k.bildchen_teigling(p, t.length);
    if (id < 1) throw new Error('Teigling: Code ' + k.fehler_code());
    return id;
  };
  const zufall = () => { let s = 12345; return (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; }; };
  pruefe('ein Bild von 2048² kostet beim Laden höchstens das 2,3-Fache, nach entlade() reicht der Platz für das nächste', () => {
    const k = kernNeu(), t = teigling(2048, 7), vor = k.memory.buffer.byteLength;
    let id = lade(k, t);
    k.bild(1);
    const spitze = k.memory.buffer.byteLength - vor;
    if (spitze > t.length * 2.3) throw new Error((spitze / 2 ** 20).toFixed(1) + ' MiB für einen Teigling von ' + (t.length / 2 ** 20).toFixed(1));
    for (let i = 0; i < 4; i++) { k.bild(2 + 3 * i); k.bildchen_entlade(id); k.bild(3 + 3 * i); id = lade(k, t); k.bild(4 + 3 * i); }
    if (k.memory.buffer.byteLength - vor > spitze + 2 ** 20) throw new Error('wächst weiter: ' + (k.memory.buffer.byteLength - vor) + ' statt ' + spitze);
  });
  pruefe('300-mal laden und entladen in wechselnden Größen, dazwischen kleine Stücke: Inhalt stimmt, Speicher bleibt', () => {
    const k = kernNeu(), z = zufall(), da = [];
    let nach100 = 0;
    for (let i = 0; i < 300; i++) {
      while (da.length > 5) k.bildchen_entlade(da.splice(z(da.length), 1)[0].id);
      const wert = 1 + z(250), kante = 16 << z(7);
      da.push({ id: lade(k, teigling(kante, wert)), wert, kante });
      for (let j = 0; j < 20; j++) k.teil_entferne(k.teil_neu(2));
      if (z(3) === 0) k.paket_voll();
      const n = k.bild(i + 1), p = Buffer.from(k.memory.buffer, k.bild_zeiger(), n);
      for (let o = 32; o < n;) {
        const l = p.readUInt32LE(o + 4), d = o + 8;
        if (p.readUInt32LE(o) === 5) {
          const x = da.find((y) => y.id === p.readUInt32LE(d));
          if (!p.subarray(d + 14, d + 14 + x.kante * x.kante * 4).every((v) => v === x.wert)) throw new Error('Bild ' + x.id + ' (' + x.kante + '²) ist beschädigt');
        }
        o = d + l + ((4 - (l % 4)) % 4);
      }
      if (i === 100) nach100 = k.memory.buffer.byteLength;
    }
    if (k.memory.buffer.byteLength > nach100 * 1.5) throw new Error('wächst: ' + nach100 + ' → ' + k.memory.buffer.byteLength);
  });
  pruefe('gepackte Teiglinge (K-221): im Modul klein, im Kern dasselbe Bild', () => {
    const vb = require(path.join(ROOT, 'site', 'js', 'herd', 'teigling.js')).node(), t = teigling(1024, 7), p = vb.packe(new Uint8Array(t));
    if (p.length > t.length / 50) throw new Error(p.length + ' Bytes gepackt');
    const bild = (b) => { const k = kernNeu(); lade(k, b); const n = k.bild(1); return Buffer.from(k.memory.buffer, k.bild_zeiger(), n).toString('latin1'); };
    if (bild(t) !== bild(p)) throw new Error('anderes Bildpaket');
    // Modul mit Bild gegen dasselbe Modul mit einer Datei ohne Teigling an seiner Stelle
    const png = fs.readFileSync(path.join(ROOT, 'site', 'beispiele', 'herd', 'teigball', 'bilder', 'tischdecke.png')), roh = vb.vorbacken(new Uint8Array(png)).length;
    const modul = (dateien) => {
      const g = Z.kompiliere({ dateien: { 'hauptgang.pizza': 'Herd h = neu Herd("x", breite: 160, hoehe: 90);\nh.bild(Bildchen.laden("a.png"), 80, 45);\nh.backe(() -> { });', ...dateien } });
      if (!g.ok) throw new Error(JSON.stringify(g.fehler));
      return g.pkarton.length;
    };
    const dazu = modul({ 'a.png': png }) - modul({ 'a.bin': new Uint8Array(4) });
    if (dazu > roh / 2) throw new Error(dazu + ' Bytes im Modul für einen Teigling von ' + roh);
  });
  pruefe('200000 kleine Belegungen zwischen großen: schnell und ohne Wachstum', () => hoechstens(8, () => {
    const k = kernNeu(), z = zufall(), teile = [];
    const gross = [lade(k, teigling(512, 1)), lade(k, teigling(1024, 2))];
    let mitte = 0;
    for (let i = 0; i < 200000; i++) {
      teile.push(k.teil_neu(2 + (i & 1)));
      if (teile.length > 500) k.teil_entferne(teile.splice(z(teile.length), 1)[0]);
      if (i % 20000 === 0) { k.bildchen_entlade(gross.shift()); gross.push(lade(k, teigling(512 << ((i / 20000) & 1), 3))); k.bild(i + 1); }
      if (i === 100000) mitte = k.memory.buffer.byteLength;
    }
    if (k.memory.buffer.byteLength > mitte + 2 ** 20) throw new Error('wächst: ' + mitte + ' → ' + k.memory.buffer.byteLength);
  }));
  // ---- Aufwand
  pruefe('60000 Zutaten anlegen', () => hoechstens(8, () => {
    wasm('Schild s = neu Schild("a", id: "z7");\nfür (salami i = 0; i < 60000; i++) { s = neu Schild("a"); }\nBote.sage(s.id());', 'z60001');
  }));
  pruefe('20000 Schilder an einem Zettel, 5 Klicks', () => hoechstens(12, () => {
    const q = 'Theke t = neu Theke("L");\nZettel z = neu Zettel(0);\nStapel l = neu Stapel([]);\nSchild s = neu Schild("");\nfür (salami i = 0; i < 20000; i++) { s = neu Schild(""); s.binde("text", () -> "n" + z.wert()); l.hinzu(s); }\n' +
      'salami n = 0;\nt.zeige(neu Stapel([neu Knopf("+", () -> { n++; z.setze(n); }, id: "k"), l]));\nt.bediene();\nBote.sage(s.text());';
    wasm(q, 'n5', { onUiWarte: warte(5, { typ: 'klick', id: 'k' }) });
  }));
  pruefe('ein Zettel, der sich nie ändert, sammelt keine überholten Leser', () => {
    const q = 'Theke t = neu Theke("L");\nZettel fest = neu Zettel("f");\nZettel z = neu Zettel(nein);\nSchild s = neu Schild("");\ns.binde("sichtbar", () -> z.wert() && fest.wert() == "f" || fest.wert() == "g");\n' +
      't.zeige(neu Stapel([s, neu Takt(100ms, () -> { z.setze(!z.wert()); }, id: "k")]));\nt.bediene();\nBote.sage((s.sichtbar()));';
    wasm(q, 'nein', { speicherMiB: 6, onUiWarte: warte(60000, { typ: 'takt', id: 'k', anzahl: 1 }) });
  });
  const liefern = 'salami s = 0;\nfür (salami i = 0; i < 60000; i++) { bestelle(() -> i).wennDa(x -> { s = (s * 31 + x) % 1000003; }); }\n';
  const lesen = 'margherita t = "abcdefghij".wiederhole(12000) + "ä🍕";\nsalami n = 0;\nfür (salami i = 1; i <= t.länge(); i++) { falls (t.zeichen(i) == "a" || t.zeichen(i) == "🍕") { n++; } }\nBote.sage((n));';
  for (const motor of ['wasm', 'interpreter']) {
    pruefe('60000 Lieferungen mit wennDa (' + motor + ')', () => hoechstens(10, () => {
      const r = (motor === 'wasm' ? Z : P).run(liefern, { motor, schrittLimit: 1e8 });
      if (r.exitCode !== 0) throw new Error('Exit ' + r.exitCode);
    }));
    pruefe('zeichen(i) über 120000 Zeichen (' + motor + ')', () => hoechstens(10, () => {
      const r = (motor === 'wasm' ? Z : P).run(lesen, { motor, schrittLimit: 1e8 });
      if (r.exitCode !== 0 || !r.ereignisse.some(e => e.typ === 'ausgabe' && e.text === '12001')) throw new Error(JSON.stringify(r.ereignisse));
    }));
  }
  pruefe('leerer Text sehr oft wiederholt ist sofort fertig', () => hoechstens(2, () => { wasm('Bote.sage(("".wiederhole(9007199254740991).länge()));', '0'); }));
};

if (require.main === module) {
  let fehl = 0;
  exports.pruefe((name, fn) => {
    const t0 = Date.now();
    try { fn(); console.log('  ✓ ' + name + ' (' + (Date.now() - t0) + ' ms)'); } catch (e) { fehl++; console.log('  ✗ ' + name + ': ' + (e && e.message)); }
  });
  process.exitCode = fehl ? 1 : 0;
}
