'use strict';
/*
 * Speicher und Aufwand der Laufzeit (gerufen von tests/wasm/run.js, einzeln: node tests/wasm/speicher.js):
 * Zwischenablagen der Laufzeit (Eingabezeilen, Theke-Ereignisse, Herd-Takte, Kammer-JSON) dürfen nicht liegen bleiben, und
 * Verketten, Zutaten, Bindungen, wennDa und zeichen(i) dürfen nicht quadratisch werden. Speicher wird über ein enges
 * `speicherMiB` geprüft (läuft es voll, endet der Lauf mit Exit 1), Aufwand über großzügige Zeitgrenzen: der frühere
 * quadratische Weg braucht ein Vielfaches davon.
 */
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
    const q = 'Herd h = neu Herd("x");\nauto f = karton;\nprobier { h.backe(() -> { f = () -> 1; }); } verbrannt (Ananas a) { Bote.sage(a.holeNachricht()); Bote.sage("weiter " + 1); }';
    wasm(q, 'Der Kühlschrank ist voll (Speicherlimit erreicht).|weiter 1', { speicherMiB: 2, onUiWarte: warte(200000, { typ: 'takt', anzahl: 1 }) });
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
