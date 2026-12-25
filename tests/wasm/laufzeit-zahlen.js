'use strict';
/* Laufzeit-Formatierung (Rust) gegen JS: String(x), Betrag (währung, K-127), runden(), Dauer-Text, alsZahl. */
const fs = require('fs');
const path = require('path');
const datei = process.env.PIZZA_LAUFZEIT || path.join(__dirname, '..', '..', 'site', 'js', 'pizzaiolo', 'laufzeit.wasm');

function laden() {
  const leer = () => 0;
  const modul = new WebAssembly.Module(fs.readFileSync(datei));
  const herd = {};   // Gruppe herd (Kern-Exporte): hier nie gerufen
  const klang = {};  // Gruppe klang (Erzeuger-Exporte, K-153): hier nie gerufen
  for (const im of WebAssembly.Module.imports(modul)) {
    if (im.module === 'herd') herd[im.name] = () => -1;
    else if (im.module === 'klang') klang[im.name] = () => -1;
  }
  const inst = new WebAssembly.Instance(modul, {
    pizza: { ausgabe: leer, fehlerausgabe: leer, warnung: leer, fehler: leer, panik: leer, schreibe: leer, leeren: leer, eingabe: () => -1, ui_senden: leer, ui_warte: () => -1, vorrat_lesen: () => -1, vorrat_schreiben: () => 0, echtzeit_ms: () => 0, zone_ms: () => 0, kueche_auftrag: () => -1, kueche_bericht: () => -2, zwischenablage_lege: () => 0, stammtisch_tu: () => 0, stammtisch_lies: () => 0, link_lies: () => 0, link_setze: () => 0,
      herd_kern: () => 0, herd_schreibe: leer, herd_lies: leer, herd_warte: () => -1, herd_senden: leer, herd_kehre: () => 0,
      klang_kern: () => 0, klang_schreibe: leer, klang_lies: leer, klang_senden: leer },
    herd,
    klang,
  });
  const e = inst.exports;
  const textVon = (w) => {
    const p = Number(BigInt.asUintN(32, w));
    const mem = new DataView(e.memory.buffer);
    const len = mem.getUint32(p + 4, true);
    return Buffer.from(new Uint8Array(e.memory.buffer, mem.getUint32(p + 12, true), len)).toString('utf8');
  };
  const zahlW = (x) => { const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, x, true); return b.getBigInt64(0, true); };
  const textW = (s) => {
    const b = Buffer.from(s, 'utf8');
    const p = e.arg_puffer(b.length + 16);
    const dv = new DataView(e.memory.buffer);
    dv.setUint32(p, 1, true); dv.setUint32(p + 4, b.length, true); dv.setUint32(p + 8, 0, true); dv.setUint32(p + 12, p + 16, true);
    new Uint8Array(e.memory.buffer).set(b, p + 16);
    return BigInt.asIntN(64, (0xFFFE0000n << 32n) | BigInt(p));
  };
  return { e, textVon, zahlW, textW };
}

// Referenz ist der Interpreter selbst (pizza.js intern.TEXTFORM); was er liefern muss, halten FESTE_WERTE fest
const { TEXTFORM, POTENZ } = require(path.join(__dirname, '..', '..', 'site', 'js', 'pizza.js')).intern;
const { rundeAuf, betragText, dauerText } = TEXTFORM;
function zahlText(v) { return Object.is(v, -0) ? '0' : String(v); }

const STELLEN = [-1e300, -400, -309, -308, -23, -22, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 20, 22, 23, 30, 308, 309, 400, 1e300];
// [x, n, runden(n)] – K-048: ganze Zahlen bleiben ganz, endliche endlich
const FESTE_WERTE = [
  [30000, -4, 30000], [123456, -4, 120000], [100000, -5, 100000], [500000, -5, 500000], [150, -2, 200], [-150, -2, -200], [49, -2, 0], [-49, -2, 0],
  [360292614311189, 2, 360292614311189], [2882546835947, 5, 2882546835947], [1804020003062716, 2, 1804020003062716],
  [2.675, 2, 2.68], [1.005, 2, 1.01], [0.125, 2, 0.13], [-2.675, 2, -2.68], [1.7e307, 2, 1.7e307], [0.5, 309, 0.5], [5.5, 400, 5.5], [0, 400, 0], [-0, 2, 0],
  [5, -400, 0], [-5, -309, 0], [1.7976931348623157e308, -308, 1.7976931348623157e308], [Infinity, 2, Infinity], [-Infinity, -2, -Infinity],
];

function zahlen() {
  const z = [0, -0, 1, -1, 0.1 + 0.2, 1 / 3, 2 / 3, 123456789.123, 5e-324, 1.7976931348623157e308, -1.5, 7.5, 8, 1e21, 1e-7, 123e-20,
    0.000001, 0.0000001, 999999999999999900000, 1e300, Infinity, -Infinity, NaN, 2 ** 53, 2 ** 53 + 2, 4.35, 0.5, 1.005, 100, 1234.5678];
  for (let e = -10; e <= 25; e++) { z.push(Math.pow(10, e)); z.push(-Math.pow(10, e)); z.push(1.5 * Math.pow(10, e)); z.push(1.23456789 * Math.pow(10, e)); }
  let s = 12345;
  for (let i = 0; i < 2000; i++) { s = (s * 1103515245 + 12345) % 2147483648; z.push((s / 2147483648 - 0.5) * Math.pow(10, (s % 40) - 15)); }
  for (let i = 0; i < 3000; i++) { s = (s * 1103515245 + 12345) % 2147483648; z.push((s % 1000003) / Math.pow(2, s % 30) * Math.pow(10, (s % 9) - 4)); }
  return z;
}

function pruefe() {
  const { e, textVon, zahlW, textW } = laden();
  const fehler = [];
  const gleich = (was, ist, soll) => { if (ist !== soll) fehler.push(was + ': ' + JSON.stringify(ist) + ' ≠ ' + JSON.stringify(soll)); };
  const zs = zahlen();
  for (const x of zs) gleich('String(' + x + ')', textVon(e.rt_text(zahlW(x))), zahlText(x));
  const betraege = [0, 0.005, 0.015, 0.025, 1.005, 1.015, 2.675, 8, 8.5, -0.004, -0.005, -1.235, 1234.565, 99.995, 0.1 + 0.2, 1e15 + 0.3, 1e20, 1e21, 123456789.125, -0,
    2.0844997640411506e21, -1.5e22, 999.999e21, 1e63, 1e66, -9.999e70, 9.7e70, 1e300, 1.7976931348623157e308, Infinity, -Infinity, NaN];
  for (let i = 0; i < 400; i++) betraege.push(Math.round(Math.random() * 1e6) / 1000 + 0.005);
  for (const x of betraege.concat(zs)) gleich('betrag(' + x + ')', textVon(e.rt_test_betrag(x)), betragText(x));
  for (const [x, n, soll] of FESTE_WERTE) if (!Object.is(rundeAuf(x, n), soll)) fehler.push('runden(' + x + ',' + n + ') im Interpreter: ' + rundeAuf(x, n) + ' ≠ ' + soll);
  for (const x of zs.concat([2.5, -2.5, 0.49999999999999994, 1.005, 1.255], FESTE_WERTE.map(f => f[0]))) for (const n of STELLEN) {
    const ist = e.rt_test_runden(x, n), soll = rundeAuf(x, n);
    if (isFinite(x) && !isFinite(soll)) fehler.push('runden(' + x + ',' + n + '): ' + soll + ' ist nicht endlich');
    if (!Object.is(ist, soll) && !(Number.isNaN(ist) && Number.isNaN(soll))) fehler.push('runden(' + x + ',' + n + '): ' + ist + ' ≠ ' + soll);
  }
  const dauern = [0, 1, 999, 1000, 1500, 60000, 90000, 3600000, 86400000, 90061001, -90000, 0.4, 0.5, -0.5, 1e22, 3 * 86400000 + 4 * 3600000, Infinity, -Infinity, NaN];
  for (const x of dauern) gleich('Dauer(' + x + ')', textVon(e.rt_test_dauer(x)), dauerText(x));
  gleich('Dauer nicht endlich', [Infinity, -Infinity, NaN].map(dauerText).join(' '), 'Infinity -Infinity NaN');
  const texte = ['3,5', '1_000,5', '1__0', '_1', '1_', '42', ' 7.5 ', '1_000', '0x1F', '0b101', '0o17', '1e3', '.5', '5.', '+5', '-5', 'abc', '', '  ', 'Infinity', '1e', '1e400', '-0', '٣'];
  for (const t of texte) {
    const tt = t.trim();
    const ok = /^[+-]?[0-9]+(?:_[0-9]+)*(?:[.,][0-9]+(?:_[0-9]+)*)?$/.test(tt);
    const soll = ok ? zahlText(Number(tt.replace(/_/g, '').replace(',', '.'))) : 'FEHLER';
    const w = e.rt_test_alszahl(textW(t));
    const ist = (BigInt.asUintN(64, w) >> 48n) === 0xFFFCn ? 'FEHLER' : textVon(e.rt_text(w));
    gleich('alsZahl(' + JSON.stringify(t) + ')', ist, soll);
  }
  // K-111: Mathe.log/log10/log2/exp bitgleich zu V8 (Vergleich per Bitmuster; NaN zählt als NaN – Vorzeichen/Payload
  // einer NaN sind in pizza nicht beobachtbar, ±0 dagegen schon)
  const mathe = [];
  const bits = (x) => { const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, x, true); return b.getBigUint64(0, true); };
  const mz = zs.slice();
  for (const x of zs) if (isFinite(x)) { mz.push(Math.abs(x)); mz.push((x % 1500) || 0); }  // Logs: positive Werte; exp: Bereich um [-745, 710]
  let m = 777;
  for (let i = 0; i < 2000; i++) { m = (m * 1103515245 + 12345) % 2147483648; mz.push((m / 2147483648 - 0.5) * 1500); mz.push(m / 2147483648 * 2 - 1); mz.push(1 + (m / 2147483648 - 0.5) * 1e-6); }
  // exp im subnormalen Ergebnisbereich (-745 … -708) und zufällige Bitmuster (endliche Doubles, jede Größenordnung)
  const bm = new DataView(new ArrayBuffer(8));
  for (let i = 0; i < 1000; i++) {
    m = (m * 1103515245 + 12345) % 2147483648; mz.push(-708 - m / 2147483648 * 37.2);
    m = (m * 1103515245 + 12345) % 2147483648; const hi = m; m = (m * 1103515245 + 12345) % 2147483648;
    bm.setUint32(0, hi >>> 0, true); bm.setUint32(4, (m >>> 0) & 0x7fefffff, true);
    const x = bm.getFloat64(0, true); if (isFinite(x)) { mz.push(x); mz.push(-x); }
  }
  mz.push(0, -0, 5e-324, -5e-324, 2.2250738585072014e-308, 1 - 1e-16, 1 + 1e-16, 1 - 2 ** -53, 1 + 2 ** -52, 0.5, 2, 10, 1000, 1024, 2 ** -1022, -1, -1e-300, Infinity, -Infinity, NaN,
    1e300, 1e-300, 709.78, 709.782712893384, 709.7827128933841, 710, -708.3964185322641, -745, -745.1332191019411, -745.1332191019412, -746, 1e-10, 2 ** 1023, 2 ** -1074);
  // U-72: zusätzlich der Interpreter-Port (pizza.js LOGEXP) – Wasm == Port == Math.* (Node 22 / V8 12.4)
  for (const x of winkelEingaben(40000)) mz.push(x);
  const L = require(path.join(__dirname, '..', '..', 'site', 'js', 'pizza.js')).intern.LOGEXP;
  const gl = (a, b) => bits(a) === bits(b) || (Number.isNaN(a) && Number.isNaN(b));
  const fns = [[0, 'log', Math.log], [1, 'log10', Math.log10], [2, 'log2', Math.log2], [3, 'exp', Math.exp]];
  for (const x of mz) for (const [op, name, fn] of fns) {
    const ist = e.rt_test_mathe(op, x), port = L[name](x), soll = fn(x);
    if (!gl(ist, port)) mathe.push(name + '(' + x + '): Wasm ' + ist + ' ≠ Interpreter ' + port);
    else if (!gl(port, soll)) mathe.push(name + '(' + x + '): ' + port + ' ≠ Math.' + name + ' ' + soll + ' (Bezug fdlibm/V8 12.x)');
  }
  for (const f of mathe) fehler.push(f);
  const pot = potenzen(e, gl);
  for (const f of pot.fehler) fehler.push(f);
  const w = winkel(e, bits);
  for (const f of w.fehler) fehler.push(f);
  return { anzahl: zs.length * 2 + betraege.length + texte.length + mz.length * 4 + w.anzahl + pot.anzahl, fehler, potenz: pot.anzahl, potenzFehler: pot.fehler.length, mathe: mz.length * 4, matheFehler: mathe.length,
    winkel: w.anzahl, winkelFehler: w.fehler.length };
}

/** Mathe.potenz: Wasm-Laufzeit == Interpreter-Port (pizza.js POTENZ), Bit für Bit; Math.pow nur als grobe Kontrolle (≤ 1e-15 daneben). */
function potenzen(e, gleich) {
  const fehler = [];
  const paare = [];
  const sp = [0, -0, 5e-324, -5e-324, 2.2250738585072014e-308, 1, -1, 0.5, -0.5, 2, -2, 3, -3, 10, 1 - 2 ** -53, 1 + 2 ** -52, -1 - 2 ** -52, 0.9999995, 1.0000005, 1e300, -1e300,
    1.7976931348623157e308, Infinity, -Infinity, NaN, 1.5, -1.5, 1074, -1074, -1075, 1023, 1024, 2 ** 31 + 1, 2 ** 32 + 0.5, 2 ** 40 + 1, 2 ** 53 - 1, -(2 ** 53) + 1, 2 ** 53, 2 ** 65, -(2 ** 65)];
  for (const x of sp) for (const y of sp) paare.push([x, y]);
  for (let i = 101; i <= 140; i++) for (let j = 1; j <= 40; j++) paare.push([i / 100, j]);
  for (let n = -330; n <= 310; n++) paare.push([10, n], [2, n * 3.5], [-3, n], [0.1, n], [7, n / 3]);
  const xs = winkelEingaben(40000);
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i], y = xs[xs.length - 1 - i];
    paare.push([x, y], [Math.abs(x), y], [Math.abs(x), y % 40], [Math.abs(x) % 50, y % 300], [x, Math.round(y % 30)]);
    if (Math.abs(x) > 1e-300 && Math.abs(x) < 1e300) paare.push([Math.abs(x), (-1022 - Math.abs(y % 53)) / Math.log2(Math.abs(x))]);   // Ergebnis subnormal
  }
  for (const [x, y] of paare) {
    const ist = e.rt_test_potenz(x, y), port = POTENZ(x, y), v8 = Math.pow(x, y);
    if (!gleich(ist, port)) fehler.push('potenz(' + x + ', ' + y + '): Wasm ' + ist + ' ≠ Interpreter ' + port);
    else if (!gleich(port, v8) && !(Math.abs(port - v8) <= Math.max(Math.abs(v8) * 1e-15, 5e-324))) fehler.push('potenz(' + x + ', ' + y + '): ' + port + ' weit weg von Math.pow ' + v8);
  }
  for (const [x, y, soll] of [[10, 26, 1e26], [1.21, 3, 1.7715609999999997], [10, -4, 0.0001], [2, 10, 1024], [-2, 3, -8], [2, -1074, 5e-324], [0, 0, 1]])
    if (POTENZ(x, y) !== soll) fehler.push('potenz(' + x + ', ' + y + '): ' + POTENZ(x, y) + ' ≠ ' + soll);
  return { anzahl: paare.length, fehler };
}

/** K-137: Eingaben für die Winkelfunktionen – Ränder, Vielfache von π, Subnormale, ±0, ±∞, NaN, Riesen bis 1.8e308 (deterministisch). */
function winkelEingaben(n) {
  let s = 0x9E3779B9;
  const r = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const b = new DataView(new ArrayBuffer(8));
  const xs = [0, -0, 5e-324, -5e-324, 2.2250738585072014e-308, 2.225073858507201e-308, 1e-300, 1e-200, 1e-20, 1e-8, 2 ** -26, 2 ** -27, 2 ** -28, 2 ** -57,
    Infinity, -Infinity, NaN, 1, -1, 0.5, -0.5, 1 + 2 ** -52, 1 - 2 ** -53, 0.975, 0.4375, 0.4374999999999999, 0.6743358, 0.6744, 0.78125, 1.1875, 2.4375, 3.0625,
    2, 3, 10, 100, 1e5, 1e10, 1e15, 2 ** 52, 2 ** 53, 2 ** 66, 1e20, 1e22, 1e100, 1e200, 1e300, 1.7976931348623157e308, 2 ** 19 * Math.PI / 2, 2 ** 20 * Math.PI / 2];
  for (let k = -100; k <= 100; k++) xs.push(k * Math.PI, k * Math.PI / 2, k * Math.PI / 4, k * Math.PI / 6, k * Math.PI / 3, k);
  for (let k = 0; k < 360; k++) xs.push(k * (Math.PI / 180));
  for (let i = 0; i < n; i++) {
    const art = i % 8;
    let x;
    if (art === 0) x = (r() - 0.5) * 20;
    else if (art === 1) x = (r() - 0.5) * 2;                                         // asin/acos
    else if (art === 2) x = (r() - 0.5) * 2e6;
    else if (art === 3) x = (r() < 0.5 ? -1 : 1) * Math.pow(10, r() * 600 - 300);  // 1e-300 … 1e300
    else if (art === 4) { b.setUint32(0, (r() * 4294967296) >>> 0); b.setUint32(4, (r() * 4294967296) >>> 0); x = b.getFloat64(0); }  // beliebige Bits
    else if (art === 5) x = (r() < 0.5 ? -1 : 1) * r() * 2.2250738585072014e-308;  // subnormal
    else if (art === 6) x = Math.round((r() - 0.5) * 2e4) * Math.PI / 2 + (r() - 0.5) * 1e-9;  // dicht an Vielfachen von π/2
    else x = (r() - 0.5) * 1e-6;
    xs.push(x);
  }
  return xs;
}

/** K-137: Wasm-Laufzeit == Interpreter-Port (pizza.js WINKEL) == V8-fdlibm (Math.* in Node 22 / V8 12.4), Bit für Bit. */
function winkel(e, bits) {
  const W = require(path.join(__dirname, '..', '..', 'site', 'js', 'pizza.js')).intern.WINKEL;
  const fehler = [];
  const gleich = (a, b) => bits(a) === bits(b) || (Number.isNaN(a) && Number.isNaN(b));
  const xs = winkelEingaben(40000);
  let anzahl = 0;
  const fns = [[4, 'sin'], [5, 'cos'], [6, 'tan'], [7, 'asin'], [8, 'acos'], [9, 'atan']];
  for (const x of xs) for (const [op, name] of fns) {
    const ist = e.rt_test_mathe(op, x), port = W[name](x), soll = Math[name](x);
    anzahl++;
    if (!gleich(ist, port)) fehler.push(name + '(' + x + '): Wasm ' + ist + ' ≠ Interpreter ' + port);
    else if (!gleich(port, soll)) fehler.push(name + '(' + x + '): ' + port + ' ≠ Math.' + name + ' ' + soll + ' (Bezug fdlibm/V8 12.x)');
  }
  // bogen/grad: fester Rechenweg x · (π/180) bzw. x · (180/π)
  for (const x of xs) for (const [op, name, fn] of [[10, 'bogen', (v) => v * (Math.PI / 180)], [11, 'grad', (v) => v * (180 / Math.PI)]]) {
    const ist = e.rt_test_mathe(op, x), port = W[name](x), soll = fn(x);
    anzahl++;
    if (!gleich(ist, port) || !gleich(port, soll)) fehler.push(name + '(' + x + '): Wasm ' + ist + ', Interpreter ' + port + ', Formel ' + soll);
  }
  // atan2: Paare aus der Liste, Sonderwerte kreuz und quer
  const paare = [];
  for (let i = 0; i < xs.length; i++) paare.push([xs[xs.length - 1 - i], xs[i]], [xs[i], 1], [xs[i], -xs[(i + 7) % xs.length]], [xs[i], xs[i] * 3], [xs[i], 0], [xs[i], -0]);
  const sp = [0, -0, 5e-324, -5e-324, 1, -1, 1e300, -1e300, Infinity, -Infinity, NaN];
  for (const y of sp) for (const x of sp) paare.push([y, x]);
  for (const [y, x] of paare) {
    const ist = e.rt_test_atan2(y, x), port = W.atan2(y, x), soll = Math.atan2(y, x);
    anzahl++;
    if (!gleich(ist, port)) fehler.push('atan2(' + y + ', ' + x + '): Wasm ' + ist + ' ≠ Interpreter ' + port);
    else if (!gleich(port, soll)) fehler.push('atan2(' + y + ', ' + x + '): ' + port + ' ≠ Math.atan2 ' + soll + ' (Bezug fdlibm/V8 12.x)');
  }
  return { anzahl, fehler };
}

module.exports = { pruefe };
if (require.main === module) {
  const r = pruefe();
  for (const f of r.fehler.slice(0, 40)) console.log('  ✗ ' + f);
  console.log(r.fehler.length ? r.fehler.length + ' Abweichungen' : 'Laufzeit-Formatierung: alles gleich (' + r.anzahl + ' Fälle)');
  console.log('Mathe log/log10/log2/exp (K-111): ' + r.mathe + ' Werte geprüft, ' + r.matheFehler + ' Abweichungen');
  console.log('Mathe Winkel sin … atan2, bogen/grad (K-137): ' + r.winkel + ' Werte geprüft, ' + r.winkelFehler + ' Abweichungen');
  console.log('Mathe potenz: ' + r.potenz + ' Werte geprüft, ' + r.potenzFehler + ' Abweichungen');
  process.exitCode = r.fehler.length ? 1 : 0;
}
