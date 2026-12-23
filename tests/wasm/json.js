'use strict';
/*
 * Json.lies / Json.schreibe (SPEC §11.3, K-188; gerufen von tests/wasm/run.js, einzeln: node tests/wasm/json.js [saat] [anzahl]):
 * Interpreter und Wasm gegen eine feste Tabelle und gegen zufällige Texte und Werte. Orakel für „gültig?“ und die Werte ist
 * JSON.parse/JSON.stringify; die Fehlerstelle wird an ihrer Definition geprüft: bis davor lässt sich der Text noch fortsetzen.
 */
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const Z = require(path.join(ROOT, 'site', 'js', 'pizzaiolo.js'));
const P = require(path.join(ROOT, 'site', 'js', 'pizza.js'));

// je Argument eine Zeile: Text aus Json.schreibe(Json.lies(t)) oder die Ananas
const LESEN = 'leer hauptgang(Blech<margherita> a) { für (margherita t : a) { probier { Bote.sage((Json.schreibe(Json.lies(t)))); } '
  + 'verbrannt (Ananas x) { Bote.sage((x.typ() + ": " + x.nachricht())); } } }';
function beide(q, opt) {
  const o = Object.assign({ schrittLimit: 1e9 }, opt);
  const [a, b] = [P.run(q, o), Z.run(q, Object.assign({ motor: 'wasm' }, o))].map(r => ({ exit: r.exitCode, schritte: r.schritte, zeilen: r.ereignisse.filter(e => e.typ === 'ausgabe' || e.typ === 'fehler').map(e => e.text) }));
  if (a.exit !== 0 || b.exit !== 0 || a.schritte !== b.schritte) throw new Error('Exit/Schritte: ' + JSON.stringify([a.exit, a.schritte, a.zeilen.slice(-1), b.exit, b.schritte, b.zeilen.slice(-1)]));
  return [a.zeilen, b.zeilen];
}
function lesen(texte) {
  const [a, b] = beide(LESEN, { args: texte });
  if (a.length !== texte.length) throw new Error(a.length + ' Zeilen statt ' + texte.length);
  a.forEach((z, i) => { if (z !== b[i]) throw new Error(JSON.stringify(texte[i].slice(0, 200)) + '\n    Interpreter ' + z.slice(0, 300) + '\n    Wasm        ' + String(b[i]).slice(0, 300)); });
  return a;
}
const stelle = n => 'LaufzeitAnanas: Das ist kein gültiges JSON (Zeichen ' + n + ').';

// [Text, Zahl = Fehlerstelle | Text = Json.schreibe des Ergebnisses]
const B = '\\', NEUNEN = '9'.repeat(400);
const TABELLE = [
  // Aufbau
  ['', 1], [' ', 2], ['\ufeff', 2], ['\ufeff[1]', '[1]'], ['\ufeff\ufeff1', 2], [' \ufeff1', 2], ['1\ufeff', 2], ['null', 'null'], [' \t\r\n true \n', 'true'], ['false', 'false'],
  ['[]', '[]'], ['{}', '{}'], ['[ ]', '[]'], ['{ }', '{}'], ['[[],{}]', '[[],{}]'], ['[1,2 , 3]', '[1,2,3]'], [' { "a" : [ 1 , { "b" : null } ] } ', '{"a":[1,{"b":null}]}'],
  ['[', 2], ['{', 2], [']', 1], ['}', 1], [',', 1], ['[,1]', 2], ['[1,]', 4], ['[1,,2]', 4], ['[1 2]', 4], ['[1', 3], ['[1,', 4], ['[1}', 3], ['{"a":1]', 7], ['[1]]', 4], ['[1] x', 5], ['1 2', 3], ['[][]', 3],
  ['{"a"}', 5], ['{"a",1}', 5], ['{"a":}', 6], ['{"a":1,}', 8], ['{"a":1,,}', 8], ['{,}', 2], ['{a:1}', 2], ["{'a':1}", 2], ['{1:2}', 2], ['{null:1}', 2], ['{"a"::1}', 6], ['{"a" 1}', 6], ['{"a":1 "b":2}', 8], ['{"a', 4], ['{"a"', 5], ['{"a":', 6], ['{"a":1', 7],
  ['nul', 4], ['nulll', 5], ['nUll', 2], ['Null', 1], ['TRUE', 1], ['tru]', 4], ['fals', 5], ['falsch', 5], ['undefined', 1], ['NaN', 1], ['Infinity', 1], ['-Infinity', 2], ['ja', 1], ['\u00a01', 1], ['\u20281', 1], ['\v1', 1], ['\f1', 1], ['/**/1', 1], ['1//', 2], ['[1]#', 4], ['\0', 1], ['1\0', 2], ['[\0]', 2],
  // Zahlen
  ['0', '0'], ['-0', '0'], ['-0.0e5', '0'], ['-1e-999', '0'], ['12', '12'], ['-1', '-1'], ['1.50', '1.5'], ['1E+2', '100'], ['1e-2', '0.01'], ['1e00005', '100000'], ['1e21', '1e+21'], ['123456789012345678', '123456789012345680'], ['1e-7', '1e-7'],
  ['0.1', '0.1'], ['0.30000000000000004', '0.30000000000000004'], ['9007199254740993', '9007199254740992'], ['9007199254740993.0000000000000000000000000000000000000000000000000001', '9007199254740994'],
  ['2.2250738585072011e-308', '2.225073858507201e-308'], ['4.9e-324', '5e-324'], ['2.4703282292062327e-324', '0'], ['2.4703282292062328e-324', '5e-324'], ['1.7976931348623157e308', '1.7976931348623157e+308'],
  ['1e999', 'LaufzeitAnanas: JSON kennt kein Infinity.'], ['-1e999', 'LaufzeitAnanas: JSON kennt kein -Infinity.'], ['[1,{"x y":1.7976931348623159e308}]', 'LaufzeitAnanas: JSON kennt kein Infinity (bei [2]["x y"]).'], ['1e99999999999999999999999', 'LaufzeitAnanas: JSON kennt kein Infinity.'], ['1e-99999999999999999999999', '0'], ['0e99999999999999999999999', '0'],
  [NEUNEN, 'LaufzeitAnanas: JSON kennt kein Infinity.'], [NEUNEN + 'e-400', '1'], ['0.' + '0'.repeat(400) + '5e401', '5'], ['1' + '0'.repeat(200000) + 'e-200000', '1'], ['0.' + '0'.repeat(200000) + '1e200001', '1'], ['-' + '0.' + '0'.repeat(500), '0'],
  ['9007199254740993.' + '0'.repeat(900) + '1', '9007199254740994'], ['9007199254740993.' + '0'.repeat(900), '9007199254740992'], ['9007199254740993' + '0'.repeat(900) + '1e-901', '9007199254740994'],
  ['01', 2], ['-01', 3], ['00', 2], ['+1', 1], ['.5', 1], ['5.', 3], ['5.e1', 3], ['-', 2], ['-a', 2], ['--1', 2], ['1e', 3], ['1e+', 4], ['1ex', 3], ['1e1.5', 4], ['1.2.3', 4], ['1_000', 2], ['1,5', 2], ['0x10', 2], ['1a', 2], ['\u0661', 1], ['[-]', 3], ['[1.]', 4], ['[1e]', 4],
  // Texte
  ['""', '""'], ['"a"', '"a"'], ['"äß😀"', '"äß😀"'], ['"' + B + '"' + B + B + B + '/' + B + 'b' + B + 'f' + B + 'n' + B + 'r' + B + 't"', '"' + B + '"' + B + B + '/' + B + 'b' + B + 'f' + B + 'n' + B + 'r' + B + 't"'],
  ['"' + B + 'u0041' + B + 'u00e4' + B + 'u00E4"', '"Aää"'], ['"' + B + 'u0000' + B + 'u001F' + B + 'u007f' + B + 'u2028"', '"' + B + 'u0000' + B + 'u001f\u007f\u2028"'], ['"' + B + 'uFFFF' + B + 'uFEFF"', '"\uffff\ufeff"'],
  ['"' + B + 'ud83d' + B + 'uDE00"', '"😀"'], ['"' + B + 'ud83d"', '"\ufffd"'], ['"' + B + 'ude00"', '"\ufffd"'], ['"' + B + 'ude00' + B + 'ud83d"', '"\ufffd\ufffd"'], ['"' + B + 'ud83d' + B + 'ud83d' + B + 'ude00"', '"\ufffd😀"'], ['"' + B + 'ud83dx"', '"\ufffdx"'], ['"' + B + 'ud83d' + B + 'n"', '"\ufffd' + B + 'n"'], ['"' + B + 'ud83d' + B + 'u0041"', '"\ufffdA"'], ['"' + B + 'udbff' + B + 'udfff"', '"\u{10ffff}"'],
  ['"', 2], ['"abc', 5], ["'a'", 1], ['"a\nb"', 3], ['"a\tb"', 3], ['"\0"', 2], ['"\x1f"', 2], ['"\x7f"', '"\x7f"'], ['"' + B + '"', 4], ['"' + B, 3], ['"' + B + 'x"', 3], ['"' + B + 'U0041"', 3], ['"' + B + "'\"", 3], ['"' + B + '\n"', 3], ['"' + B + 'u12"', 6], ['"' + B + 'u12G4"', 6], ['"' + B + 'u 123"', 4], ['"' + B + 'u+123"', 4], ['"' + B + 'ud83d' + B + 'u12"', 12], ['"' + B + 'ud83d' + B + 'x"', 9], ['"' + B + 'u', 4], ['"' + B + 'ä"', 3],
  // Stelle in Zeichen (Codepoints), auch hinter Emoji und BOM
  ['["😀😀", x]', 8], ['\ufeff["ä", x]', 8], ['"😀', 3], ['["😀" 😀]', 6],
  // Speisekarten: Reihenfolge der Einfügung, doppelte Schlüssel, Namen aus JavaScript
  ['{"2":1,"1":2,"a":3,"0":4}', '{"2":1,"1":2,"a":3,"0":4}'], ['{"a":1,"b":2,"a":3}', '{"a":3,"b":2}'], ['{"a":1,"' + B + 'u0061":2}', '{"a":2}'], ['{"":1,"":2}', '{"":2}'], ['{"__proto__":{"x":1},"constructor":2,"toString":null,"length":3}', '{"__proto__":{"x":1},"constructor":2,"toString":null,"length":3}'],
  ['{' + Array.from({ length: 40 }, (_, i) => '"k' + i % 20 + '":' + i).join(',') + '}', '{' + Array.from({ length: 20 }, (_, i) => '"k' + i + '":' + (i + 20)).join(',') + '}'],
];

// ---------------------------------------------------------------- zufällige Texte
function zufall(saat) {
  let a = saat >>> 0;
  const r = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { r, n: k => Math.floor(r() * k), aus: l => l[Math.floor(r() * l.length)] };
}
const ZEICHEN = ['a', 'b', '"', B, '/', 'ä', '😀', '\n', '\0', '\x1f', '\x7f', '\u2028', '\ufffd', '\ufeff', ' ', '1', '.', '{'];
function zufallsText(z) { let t = ''; for (let i = z.n(6); i > 0; i--) t += z.aus(ZEICHEN); return t; }
function textJson(z, t) {   // gleicher Text, zufällig mit Escapes geschrieben
  return '"' + Array.from(t, c => {
    if (c === '/' && z.r() < 0.5) return B + '/';
    if (z.r() < 0.2) return Array.from({ length: c.length }, (_, i) => { const h = c.charCodeAt(i).toString(16).padStart(4, '0'); return B + 'u' + (z.r() < 0.5 ? h.toUpperCase() : h); }).join('');
    return JSON.stringify(c).slice(1, -1);
  }).join('') + '"';
}
function zahlJson(z) {
  switch (z.n(6)) {
    case 0: return String(z.n(100));
    case 1: { const d = new DataView(new ArrayBuffer(8)); do { d.setUint32(0, z.n(2 ** 32)); d.setUint32(4, z.n(2 ** 32)); } while (!isFinite(d.getFloat64(0))); return String(d.getFloat64(0)); }   // beliebiges Bitmuster
    case 2: { let s = String(1 + z.n(9)); for (let i = z.n(40); i > 0; i--) s += z.n(10); return (z.r() < 0.5 ? '-' : '') + s + (z.r() < 0.5 ? '.' + s : '') + 'e' + (z.n(660) - 350); }
    case 3: { const x = 2 ** 52 + z.n(2 ** 32) * z.n(2 ** 20); return BigInt(x).toString() + '.5' + (z.r() < 0.5 ? '0'.repeat(z.n(900)) + z.n(2) : ''); }   // genau oder knapp neben der Mitte
    case 4: return (z.n(1e6) / 100).toFixed(2);
    default: return '-' + z.r();
  }
}
function wertJson(z, tiefe) {
  const w = () => z.aus(['', '', '', ' ', '\n\t', '\r\n']), art = z.n(tiefe > 0 ? 8 : 5);
  if (art === 0) return z.aus(['true', 'false', 'null']);
  if (art < 3) return zahlJson(z);
  if (art < 5) return textJson(z, zufallsText(z));
  const teile = [];
  for (let i = z.n(art === 7 ? 14 : 5); i > 0; i--) teile.push(w() + (art === 5 ? '' : textJson(z, zufallsText(z)) + w() + ':' + w()) + wertJson(z, tiefe - 1) + w());
  return art === 5 ? '[' + (teile.join(',') || w()) + ']' : '{' + (teile.join(',') || w()) + '}';
}
function kaputt(z, t) {
  const c = Array.from(t);
  for (let i = 1 + z.n(2); i > 0; i--) {
    const p = z.n(c.length + 1), neu = z.aus(['"', B, ',', ':', '[', ']', '{', '}', '0', '-', '.', 'e', 'u', 'x', ' ', '\n', '\0', '😀', 'null', '\ufeff']);
    switch (z.n(4)) { case 0: c.splice(p, 1); break; case 1: c.splice(p, 0, neu); break; case 2: c.splice(p, 1, neu); break; default: c.length = p; }
  }
  return c.join('');
}
const UNENDLICH = /^LaufzeitAnanas: JSON kennt kein -?Infinity/;
function orakel(t) {
  if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1);
  try { return { w: JSON.parse(t) }; } catch (e) { return null; }
}
const wohl = t => t.replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, m => m.length === 2 ? m : '\ufffd');
/** gleicher Inhalt? JSON.parse sortiert Zahl-Schlüssel um, darum ohne Reihenfolge (die prüft die Tabelle) */
function gleich(a, b) {
  if (typeof a === 'string' && typeof b === 'string') return wohl(a) === wohl(b);
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => gleich(x, b[i]));
  const ka = new Map(Object.entries(a).map(([k, w]) => [wohl(k), w])), kb = Object.entries(b);
  return ka.size === kb.length && kb.every(([k, w]) => ka.has(k) && gleich(ka.get(k), w));
}

function zufallsTexte(saat, anzahl) {
  const z = zufall(saat), texte = [];
  for (let i = 0; i < anzahl; i++) { const t = wertJson(z, 4); texte.push(t, kaputt(z, t)); }
  const r = lesen(texte), vor = [];
  let gut = 0, schlecht = 0;
  r.forEach((zeile, i) => {
    const t = texte[i], o = orakel(t), m = /^LaufzeitAnanas: Das ist kein gültiges JSON \(Zeichen (\d+)\)\.$/.exec(zeile);
    const klage = was => { throw new Error('Saat ' + saat + ', ' + was + ': ' + JSON.stringify(t) + ' → ' + zeile); };
    if ((o === null) !== (m !== null)) klage('gültig?');
    if (o !== null) { gut++; if (!UNENDLICH.test(zeile) && !gleich(o.w, JSON.parse(zeile))) klage('Wert'); return; }
    schlecht++;
    vor.push([t, Number(m[1])]);
  });
  if (gut < anzahl || schlecht < anzahl / 3) throw new Error('zu einseitig: ' + gut + ' gültig, ' + schlecht + ' ungültig');
  // Fehlerstelle n: das Stück davor ist gültig oder hört nur zu früh auf, mit dem Zeichen n ist es an derselben Stelle falsch
  const stuecke = [], soll = [];
  for (const [t, n] of vor) {
    const c = Array.from(t);
    stuecke.push(c.slice(0, n - 1).join('')); soll.push(n);
    if (n <= c.length) { stuecke.push(c.slice(0, n).join('')); soll.push(-n); }
  }
  lesen(stuecke).forEach((zeile, i) => {
    const m = /Zeichen (\d+)/.exec(zeile), n = soll[i];
    if (n > 0 ? m !== null && Number(m[1]) !== n : m === null || Number(m[1]) !== -n) throw new Error('Saat ' + saat + ', Stelle ' + n + ': ' + JSON.stringify(stuecke[i]) + ' → ' + zeile);
  });
}

exports.pruefe = function (pruefe, saat = 188, anzahl = 1500) {
  console.log('▶ json');
  pruefe('Tabelle: ' + TABELLE.length + ' Texte (gültig, ungültig, Stellen)', () => {
    lesen(TABELLE.map(x => x[0])).forEach((z, i) => {
      const [t, s] = TABELLE[i], soll = typeof s === 'number' ? stelle(s) : s;
      if (z !== soll) throw new Error(JSON.stringify(t.slice(0, 100)) + ': ' + z.slice(0, 200) + ' statt ' + soll);
    });
  });
  pruefe('Schreiben: Aufbau wie JSON.stringify(wert, null, 0 … 8)', () => {
    const w = [1, [], {}, [[]], { a: { b: [1, 'x\n"'], c: {} }, 'ä b': [null, true] }, 'z'], alle = [];
    for (let e = 0; e <= 8; e++) alle.push(...JSON.stringify(w, null, e).split('\n'));
    const [a, b] = beide('leer hauptgang(Blech<margherita> a) { für (salami e : [0 .. 8]) { Bote.sage((Json.schreibe(Json.lies(a.stück(1)), einzug: e))); } }', { args: [JSON.stringify(w)] });
    if (a.join('\n') !== alle.join('\n') || b.join('\n') !== alle.join('\n')) throw new Error('anders als JSON.stringify');
  });
  pruefe('Zufall (Saat ' + saat + '): ' + anzahl + ' gültige Texte und ebenso viele veränderte gegen JSON.parse, Fehlerstellen', () => zufallsTexte(saat, anzahl));
  pruefe('Große Texte und schmaler Speicher: fangbare Kühlschrank-Ananas (K-089), kein Trap', () => {
    const t = JSON.stringify(Array.from({ length: 30000 }, (_, i) => ({ id: i, name: 'Fall "' + i, liste: [i, i * 1.17, null, true] })));
    const t0 = Date.now();
    const [a, b] = lesen([t, '"' + t.replace(/["\\]/g, B + '$&') + '"', t + ']']);
    if (a !== t || JSON.parse(b) !== t) throw new Error('Rundreise');
    if (Date.now() - t0 > 20000) throw new Error('zu langsam: ' + (Date.now() - t0) + ' ms');
    const q = 'leer hauptgang(Blech<margherita> a) { probier { Json.schreibe(Json.lies(a.stück(1))); Bote.sage(("ok")); } verbrannt (LaufzeitAnanas x) { Bote.sage((x.nachricht())); } Bote.sage(("weiter " + 1)); }';
    for (const text of [t, '"' + (B + 'n').repeat(4e6) + '"', '"' + B + 'n' + 'x'.repeat(3e7) + '"', '[' + '1,'.repeat(2e6) + '1]', '[' + '[],'.repeat(1e6) + '[]]', '{' + Array.from({ length: 2e5 }, (_, i) => '"' + i + '":' + i).join(',') + '}']) {
      const r = Z.run(q, { motor: 'wasm', speicherMiB: 4, args: [text] });
      const aus = r.ereignisse.filter(e => e.typ === 'ausgabe').map(e => e.text).join('|');
      if (r.exitCode !== 0 || aus !== 'Der Kühlschrank ist voll (Speicherlimit erreicht).|weiter 1') throw new Error(text.slice(0, 20) + ': ' + r.exitCode + ' ' + aus);
    }
  });
};

if (require.main === module) {
  exports.pruefe((name, fn) => { try { fn(); console.log('  ✓ ' + name); } catch (e) { console.log('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; } },
    process.argv[2] ? Number(process.argv[2]) : undefined, process.argv[3] ? Number(process.argv[3]) : undefined);
}
