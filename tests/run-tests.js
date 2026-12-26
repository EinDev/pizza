#!/usr/bin/env node
/*
 * Test-Harness für pizza v3.1 – ohne Abhängigkeiten.
 *   node tests/run-tests.js              alle Gruppen
 *   node tests/run-tests.js beispiele    nur eine Gruppe (faelle | api | beispiele | doku | cli | durchreiche)
 *   node tests/run-tests.js <text>       nur Tests, deren Name <text> enthält
 *   -v                                   auch bestandene Tests einzeln zeigen
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const P = require(path.join(ROOT, 'site', 'js', 'pizza.js'));

const argv = process.argv.slice(2);
const ausfuehrlich = argv.includes('-v');
const filter = argv.filter(a => a !== '-v')[0] || null;
const GRUPPEN = ['faelle', 'api', 'beispiele', 'doku', 'cli', 'durchreiche', 'stammtisch'];
const nurGruppe = filter && GRUPPEN.includes(filter) ? filter : null;
const namensFilter = filter && !nurGruppe ? filter : null;

const farbig = process.stdout.isTTY && !process.env.NO_COLOR;
const f = (code, t) => farbig ? '\x1b[' + code + 'm' + t + '\x1b[0m' : t;
const gruen = t => f('32', t), rot = t => f('31', t), gelb = t => f('33', t), grau = t => f('90', t), fett = t => f('1', t);

const stat = {};
let gesamtFehl = 0;

// K-052: CRLF vereinheitlichen, höchstens EINEN Schluss-Zeilenumbruch entfernen
function norm(s) { return String(s).replace(/\r\n/g, '\n').replace(/\n$/, ''); }

// .erwartet-Regeln (ARCHITEKTUR §3, EINGABE §2): ausgabe/fehlerausgabe/panik je eine Zeile,
// ausgabe mit umbruch:false ohne Zeilenumbruch, leeren als Zeile «leeren», eingabe erscheint nicht.
function ausgabeText(ereignisse) {
  let t = '';
  for (const e of ereignisse) {
    if (e.typ === 'ausgabe') t += e.umbruch === false ? e.text : e.text + '\n';
    else if (e.typ === 'fehlerausgabe' || e.typ === 'panik') t += e.text + '\n';
    else if (e.typ === 'leeren') t += '«leeren»\n';
  }
  return t;
}

// Theke (THEKE.md §5): JSON-Lines – eine JSON-Zeile pro Ereignis bzw. ui-Nachricht, Leerzeilen ignoriert
function jsonZeilen(text, wo) {
  return String(text).replace(/\r\n/g, '\n').split('\n').filter(z => z.trim() !== '').map((z, i) => {
    try { return JSON.parse(z); } catch (e) { throw new Error(wo + ', Zeile ' + (i + 1) + ': ungültiges JSON: ' + e.message); }
  });
}

function kanonisch(v) {
  if (Array.isArray(v)) return '[' + v.map(kanonisch).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + kanonisch(v[k])).join(',') + '}';
  return JSON.stringify(v);
}

// Herd (SPEC §18.7, K-134): herd-Ereignisse ohne typ, kanonisch wie ui-Nachrichten
function herdVergleich(soll, ereignisse) {
  const ist = ereignisse.filter(e => e.typ === 'herd').map(e => { const o = Object.assign({}, e); delete o.typ; return o; });
  const a = soll.map(kanonisch).join('\n'), b = ist.map(kanonisch).join('\n');
  if (a === b) return null;
  return 'herd-Ereignisse weichen ab:\n' + diff(soll.map(x => JSON.stringify(x)).join('\n'), ist.map(x => JSON.stringify(x)).join('\n'));
}

// Klang (K-153): .klang-erwartet = JSON-Lines der klang-Ereignisse ohne typ, kanonisch (wie .herd-erwartet)
function klangVergleich(soll, ereignisse) {
  const ist = ereignisse.filter(e => e.typ === 'klang').map(e => { const o = Object.assign({}, e); delete o.typ; return o; });
  const a = soll.map(kanonisch).join('\n'), b = ist.map(kanonisch).join('\n');
  if (a === b) return null;
  return 'klang-Ereignisse weichen ab:\n' + diff(soll.map(x => JSON.stringify(x)).join('\n'), ist.map(x => JSON.stringify(x)).join('\n'));
}

function uiVergleich(soll, ereignisse) {
  const ist = ereignisse.filter(e => e.typ === 'ui').map(e => e.nachricht);
  const a = soll.map(kanonisch).join('\n'), b = ist.map(kanonisch).join('\n');
  if (a === b) return null;
  return 'ui-Nachrichten weichen ab:\n' + diff(soll.map(x => JSON.stringify(x)).join('\n'), ist.map(x => JSON.stringify(x)).join('\n'));
}

// Laufoptionen aus Doku-Blöcken / Manifest-Einträgen (wie tests/differenz/korpus.js, U-43):
// zufallsSaat, echtzeit, zone, schrittLimit, vorrat (Objekt { name: eintraege })
function laufFelder(x) {
  const o = {};
  if (x.zufallsSaat !== undefined) o.zufallsSaat = x.zufallsSaat;
  if (x.echtzeit !== undefined) o.echtzeit = x.echtzeit;
  if (x.zone !== undefined) o.zone = x.zone;   // K-154
  if (x.schrittLimit !== undefined) o.schrittLimit = x.schrittLimit;
  if (x.vorrat && typeof x.vorrat === 'object') o.vorrat = x.vorrat;
  return o;
}

function eingabeZeilen(text) {
  const z = String(text).replace(/\r\n/g, '\n').split('\n');
  if (z.length && z[z.length - 1] === '') z.pop();
  return z;
}

function diff(erwartet, ist) {
  const a = norm(erwartet).split('\n'), b = norm(ist).split('\n');
  const n = a.length, m = b.length;
  const zeilen = [];
  if (n * m > 400000) {
    for (let i = 0; i < Math.max(n, m); i++) {
      if (a[i] === b[i]) zeilen.push('    ' + a[i]);
      else { if (i < n) zeilen.push(rot('  - ' + a[i])); if (i < m) zeilen.push(gruen('  + ' + b[i])); }
    }
  } else {
    const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[i] === b[j]) { zeilen.push('    ' + a[i]); i++; j++; }
      else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { zeilen.push(gruen('  + ' + b[j])); j++; }
      else { zeilen.push(rot('  - ' + a[i])); i++; }
    }
  }
  return grau('  (- erwartet, + tatsächlich)') + '\n' + zeilen.join('\n');
}

function gruppe(name) {
  if (!stat[name]) stat[name] = { ok: 0, fehl: 0, skip: 0, notiz: [] };
  return stat[name];
}

function ergebnis(g, name, fehler) {
  const s = gruppe(g);
  if (fehler) {
    s.fehl++; gesamtFehl++;
    console.log(rot('  ✗ ') + name);
    console.log(fehler.split('\n').map(z => '    ' + z).join('\n'));
  } else {
    s.ok++;
    if (ausfuehrlich) console.log(gruen('  ✓ ') + name);
  }
}

function uebersprungen(g, name, grund) {
  gruppe(g).skip++;
  console.log(gelb('  ○ ') + name + grau(' – übersprungen: ' + grund));
}

function passt(name) { return !namensFilter || name.includes(namensFilter); }

function fehlerZusammenfassung(r) {
  const fe = r.ereignisse.filter(e => e.typ === 'fehler').map(e => e.text);
  return fe.length ? '\n' + grau('Fehler-Ereignis: ' + fe.join(' | ')) : '';
}

// ---------------------------------------------------------------------
// 1. Eigene Fälle: tests/faelle/*.pizza und Ordner-Fälle tests/faelle/<name>/ (Projekt + pruefung/, ARCHITEKTUR §6, K-144)
// ---------------------------------------------------------------------
// Projektordner → Dateisammlung (gemeinsamer Leser scripts/beispiele.js, wie bin/pizza.js: alles außer pruefung/, Texte streng
// UTF-8 mit \n, sonst Bytes)
const BSP = require(path.join(ROOT, 'scripts', 'beispiele.js'));
function projektAusOrdner(wurzel) { return { dateien: BSP.leseOrdner(wurzel) }; }

function faelle() {
  const dir = path.join(__dirname, 'faelle');
  console.log(fett('\n▶ Eigene Fälle (tests/faelle)'));
  gruppe('faelle');
  if (!fs.existsSync(dir)) { console.log(gelb('  Ordner fehlt.')); return; }
  const eintraege = fs.readdirSync(dir, { withFileTypes: true });
  const dateien = eintraege.filter(x => x.isFile() && x.name.endsWith('.pizza')).map(x => x.name)
    .concat(eintraege.filter(x => x.isDirectory()).map(x => x.name + '/')).sort();
  for (const d of dateien) {
    const ordner = d.endsWith('/');
    const basis = ordner ? d.slice(0, -1) : d.slice(0, -6);
    if (!passt(basis)) continue;
    // Begleitdateien: <name>.erwartet … bzw. im Ordner-Fall <name>/pruefung/erwartet …
    const lies = (endung) => {
      const p = ordner ? path.join(dir, basis, 'pruefung', endung.slice(1)) : path.join(dir, basis + endung);
      return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
    };
    let quelle;
    try { quelle = ordner ? projektAusOrdner(path.join(dir, basis)) : lies('.pizza'); }
    catch (e) { ergebnis('faelle', basis, 'Ordner nicht lesbar: ' + (e && e.message)); continue; }
    const erwartet = lies('.erwartet');
    const exitDatei = lies('.exitcode');
    const warnDatei = lies('.warnungen');
    const fehlerDatei = lies('.fehler');
    const optDatei = lies('.optionen.json');
    const opt = optDatei ? JSON.parse(optDatei) : {};
    const ereignisDatei = lies('.ereignisse');
    if (ereignisDatei !== null) opt.uiEreignisse = jsonZeilen(ereignisDatei, basis + '.ereignisse');
    // Stammtisch (SPEC §19): Ereignisse des Hosts als JSON-Lines (null = gerade nichts), erwartete Befehle ebenso
    const tischDatei = lies('.stammtisch');
    if (tischDatei !== null) opt.stammtischEreignisse = jsonZeilen(tischDatei, basis + '.stammtisch');
    const tischErwartet = lies('.stammtisch-erwartet');
    const uiErwartet = lies('.ui-erwartet');
    const herdErwartet = lies('.herd-erwartet');
    const klangErwartet = lies('.klang-erwartet');
    // Vorratskammer (K-080): Eingangszustand .vorrat.json = { name: eintraege }, erwartete vorrat-Ereignisse als JSON-Lines
    const vorratDatei = lies('.vorrat.json');
    if (vorratDatei !== null) opt.vorrat = JSON.parse(vorratDatei);
    const vorratErwartet = lies('.vorrat-erwartet');
    const eingabeDatei = lies('.eingabe');
    if (eingabeDatei !== null) opt.eingabe = eingabeZeilen(eingabeDatei);
    const t0 = Date.now();
    let r;
    try { r = P.run(quelle, opt); } catch (e) { ergebnis('faelle', basis, 'run() hat geworfen: ' + (e && e.stack)); continue; }
    const probleme = [];
    const exitSoll = exitDatei ? parseInt(exitDatei.trim(), 10) : 0;
    if (r.exitCode !== exitSoll) probleme.push('Exit-Code ' + r.exitCode + ', erwartet ' + exitSoll + fehlerZusammenfassung(r));
    if (erwartet !== null && norm(erwartet) !== norm(ausgabeText(r.ereignisse))) probleme.push('Ausgabe weicht ab:\n' + diff(erwartet, ausgabeText(r.ereignisse)));
    if (warnDatei !== null) {
      const soll = norm(warnDatei).split('\n').filter(Boolean);
      const ist = r.ereignisse.filter(e => e.typ === 'warnung').map(e => e.text);
      if (JSON.stringify(soll) !== JSON.stringify(ist)) probleme.push('Warnungen weichen ab:\n' + diff(soll.join('\n'), ist.join('\n')));
    }
    if (vorratErwartet !== null) {
      const soll = jsonZeilen(vorratErwartet, basis + '.vorrat-erwartet');
      const ist = r.ereignisse.filter(e => e.typ === 'vorrat').map(e => ({ name: e.name, schluessel: e.schluessel, wert: e.wert }));
      if (soll.map(kanonisch).join('\n') !== ist.map(kanonisch).join('\n')) {
        probleme.push('vorrat-Ereignisse weichen ab:\n' + diff(soll.map(x => JSON.stringify(x)).join('\n'), ist.map(x => JSON.stringify(x)).join('\n')));
      }
    }
    if (tischErwartet !== null) {
      const soll = jsonZeilen(tischErwartet, basis + '.stammtisch-erwartet').map(x => JSON.stringify(x)).join('\n');
      const ist = r.ereignisse.filter(e => e.typ === 'stammtisch').map(e => JSON.stringify(e.befehl)).join('\n');
      if (soll !== ist) probleme.push('Befehle an den Stammtisch weichen ab:\n' + diff(soll, ist));
    }
    if (uiErwartet !== null) {
      const u = uiVergleich(jsonZeilen(uiErwartet, basis + '.ui-erwartet'), r.ereignisse);
      if (u) probleme.push(u);
    }
    if (herdErwartet !== null) {
      const u = herdVergleich(jsonZeilen(herdErwartet, basis + '.herd-erwartet'), r.ereignisse);
      if (u) probleme.push(u);
    }
    if (klangErwartet !== null) {
      const u = klangVergleich(jsonZeilen(klangErwartet, basis + '.klang-erwartet'), r.ereignisse);
      if (u) probleme.push(u);
    }
    if (fehlerDatei !== null) {
      const ist = r.ereignisse.filter(e => e.typ === 'fehler').map(e => e.text).join('\n');
      if (norm(fehlerDatei) !== norm(ist)) probleme.push('Fehler-Ereignis weicht ab:\n' + diff(fehlerDatei, ist));
    }
    // pruefung/orte (K-144): je fehler/warnung { code, datei, zeile, spalte } als JSON-Lines, in Reihenfolge
    const orteDatei = ordner ? lies('.orte') : null;
    if (orteDatei !== null) {
      const soll = jsonZeilen(orteDatei, basis + '/pruefung/orte').map(o => JSON.stringify({ code: o.code, datei: o.datei, zeile: o.zeile, spalte: o.spalte }));
      const ist = r.ereignisse.filter(e => e.typ === 'fehler' || e.typ === 'warnung').map(e => JSON.stringify({ code: e.code, datei: e.datei, zeile: e.zeile, spalte: e.spalte }));
      if (soll.join('\n') !== ist.join('\n')) probleme.push('Orte weichen ab:\n' + diff(soll.join('\n'), ist.join('\n')));
    }
    if (r.ereignisse.some(e => (e.typ === 'fehler' || e.typ === 'warnung') && Object.keys(e).indexOf('datei') !== Object.keys(e).indexOf('zeile') - 1)) {
      probleme.push('Feld datei fehlt oder steht nicht direkt vor zeile (SPEC §2.6).');
    }
    const ende = r.ereignisse[r.ereignisse.length - 1];
    if (!ende || ende.typ !== 'ende' || ende.exitCode !== r.exitCode) probleme.push('Letztes Ereignis ist nicht "ende" mit passendem Exit-Code.');
    ergebnis('faelle', basis + grau(' (' + (Date.now() - t0) + ' ms)'), probleme.join('\n') || null);
  }
}

// ---------------------------------------------------------------------
// 2. API-Tests (inline)
// ---------------------------------------------------------------------
function api() {
  console.log(fett('\n▶ API-Tests'));
  gruppe('api');
  const tests = [];
  const test = (name, fn) => tests.push([name, fn]);
  const gleich = (ist, soll, was) => {
    if (JSON.stringify(ist) !== JSON.stringify(soll)) throw new Error((was || 'Wert') + ': erwartet ' + JSON.stringify(soll) + ', bekam ' + JSON.stringify(ist));
  };
  const ja = (b, was) => { if (!b) throw new Error(was || 'Bedingung nicht erfüllt'); };

  test('Projekte (PA1): projekt.lade/ausDateien/pruefePfad, Datei-Index di, Ein-Datei-Projekt = Text', () => {
    const q = 'salami pizza = 1;\nsalami Pizza = 2;\nwirf neu LaufzeitAnanas("aus");\n';
    gleich(P.run({ dateien: { 'hauptgang.pizza': q } }).ereignisse, P.run(q).ereignisse, 'Ein-Datei-Projekt wie Text (datei null)');
    gleich(P.run({ dateien: { 'spiel.pizza': q, 'pizza.json': '{"pizza":1}', 'daten/a.txt': 'x' } }).ereignisse, P.run(q).ereignisse, 'einzige .pizza ist Hauptdatei');
    const r = P.projekt.lade({ dateien: { 'hauptgang.pizza': 'bestellt "a.pizza";\nBote.sage((x));\n', 'a.pizza': 'salami x = 1;\n', 'pruefung/erwartet': '1\n' } });
    ja(r.ok, 'lade ok');
    gleich([r.ladeliste, r.dateien, Object.keys(r.kiste)], [['a.pizza', 'hauptgang.pizza'], ['hauptgang.pizza', 'a.pizza'], ['a.pizza', 'hauptgang.pizza']]);
    gleich(r.ast.body.map(n => [n.k, n.di]), [['Var', 1], ['AusdrAnw', 0]], 'Verkettung in Ladereihenfolge, ohne Bestellt, di je Datei');
    gleich(r.ast.body[0].decls[0].di, 1, 'auch Unterknoten tragen di');
    gleich(P.parse('salami x = 1;', { datei: 3 }).ast.body[0].di, 3, 'parse(q, { datei })');
    gleich([P.parse('x++;').ast.body[0].d, P.parse('{ salami a = 1; }').ast.body[0].d], [1, true], 'Felder d von Inc/Block bleiben unberührt');
    // Texte: CRLF → LF, Bytes für Textdateien streng als UTF-8; Grenzen in KB/MB aufgerundet
    gleich(P.projekt.lade({ dateien: { 'hauptgang.pizza': 'Bote.sage(("x"));\r\n', 'a.txt': 'a\r\nb\rc' } }).kiste['a.txt'], 'a\nb\rc', 'CRLF → LF');
    gleich(P.projekt.lade({ dateien: { 'hauptgang.pizza': new Uint8Array([0xEF, 0xBB, 0xBF, 0x78, 0x3B, 0x0D, 0x0A]) } }).kiste['hauptgang.pizza'], '﻿x;\n', 'Bytes → Text, BOM bleibt');
    gleich(P.projekt.lade({ dateien: { 'hauptgang.pizza': 'x', 'a.txt': new Uint8Array([0xC3, 0x28]) } }).fehler.text, 'PizzaFehler P0015: a.txt ist kein gültiger UTF-8-Text.');
    const gross = (n) => 'x'.repeat(n);
    gleich(P.projekt.lade({ dateien: { 'hauptgang.pizza': 'x;', 'a.txt': gross(2.5 * 1048576) } }).fehler.text, 'PizzaFehler P0020: Das Projekt ist zu groß für den Ofen (a.txt hat 2,5 MB, höchstens 2 MB).');
    const viel = { 'hauptgang.pizza': 'x;' };
    for (let i = 0; i < 12; i++) viel['d' + i + '.txt'] = gross(1.75 * 1048576);
    gleich(P.projekt.lade({ dateien: viel }).fehler.text, 'PizzaFehler P0020: Das Projekt ist zu groß für den Ofen (zusammen 21,1 MB, höchstens 20 MB).');
    gleich(P.projekt.lade({ dateien: { 'hauptgang.pizza': '// ' + 'ä'.repeat(300 * 1024) } }).fehler.text, 'PizzaFehler P0020: Das Projekt ist zu groß für den Ofen (hauptgang.pizza hat 601 KB, höchstens 512 KB).', 'UTF-8-Bytes zählen');
    // ausDateien: Hauptdatei-Regel, Name, args; Begleitfeld hauptdatei (CLI-Datei, PROJEKTE §1.5) hat Vorrang
    gleich(P.projekt.ausDateien({ 'welt/spiel.pizza': '' }).name, 'spiel');
    gleich(P.projekt.lade({ dateien: { 'pizza.json': '{"pizza":1,"hauptdatei":"a.pizza"}', 'a.pizza': 'Bote.sage(("a"));', 'b.pizza': 'Bote.sage(("b"));' }, hauptdatei: 'b.pizza' }).hauptdatei, 'b.pizza');
    gleich(P.projekt.ausDateien({ 'pizza.json': '{"pizza":1,"args":"x"}' }).fehler.text, 'PizzaFehler P0015: pizza.json ist ungültig: "args" muss ein Blech aus Texten sein.');
    gleich(P.projekt.ausDateien({ 'pizza.json': '{"pizza":1.5}' }).fehler.text, 'PizzaFehler P0015: pizza.json ist ungültig: "pizza" muss eine Ganzzahl sein.');
    gleich(P.projekt.ausDateien({ 'pizza.json': '{"pizza":1,"name":"' + 'n'.repeat(81) + '"}' }).fehler.text, 'PizzaFehler P0015: pizza.json ist ungültig: "name" ist zu lang.');
    gleich([P.projekt.pruefePfad('a/b.pizza'), typeof P.projekt.pruefePfad('A.pizza'), typeof P.projekt.pruefePfad(5)], [null, 'string', 'string']);
    // Fehler im Text-Programm ohne Datei, im Mehrdatei-Programm mit Datei; Warnungen einmal je Code + Datei + Zeile + Spalte
    const t = P.run('salami x = 1\n').ereignisse[0];
    gleich([t.art, t.datei, t.zeile], ['syntax', null, 1]);
    const m = P.run({ dateien: { 'hauptgang.pizza': 'bestellt "a.pizza";\nsalami y = 1\n', 'a.pizza': 'salami x = 1;' } }).ereignisse[0];
    gleich([m.art, m.datei, m.zeile], ['syntax', 'hauptgang.pizza', 2]);
    const pfad = P.run({ dateien: { 'hauptgang.pizza': 'bestellt "A.pizza";\n' } }).ereignisse[0];
    gleich([pfad.code, pfad.art, pfad.datei], ['P0015', 'syntax', 'hauptgang.pizza'], 'ungültiger Pfad im bestellt: schon beim Parsen');
  });

  test('Projekte (K-189): android in pizza.json – Angaben für den APK-Bau streng geprüft, zur Laufzeit ohne Wirkung', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), q = 'Bote.sage(("ja"));\n';
    const mit = (android) => ({ dateien: { 'hauptgang.pizza': q, 'pizza.json': JSON.stringify({ pizza: 1, android }), 'bilder/symbol.png': png, 'bilder/falsch.png': new Uint8Array(9) } });
    const voll = { paket: 'dev.ein.verzugsrechner', versionCode: 5, versionName: '2.0', symbol: 'bilder/symbol.png', name: 'Verzugsrechner',
      fehlerbericht: false, uebernahme: { kammer: 'altdaten', namensraum: 'verzugsrechner', einstellungen: 'fall', webspeicher: 'https://appassets.androidplatform.net' } };
    for (const a of [undefined, {}, voll, { paket: 'a.B_1', fremdes: 1 }, { versionCode: 2100000000 }, { uebernahme: { kammer: 'fall', einstellungen: 'a b.c' } }]) {
      gleich(P.run(mit(a)).ereignisse, P.run(q).ereignisse, JSON.stringify(a));
    }
    const paket = ' ist kein gültiger Paketname (z. B. dev.beispiel.app)', code = ' muss eine Ganzzahl von 1 bis 2100000000 sein', leer = ' darf nicht leer sein', text = ' muss ein Text sein', name40 = ' muss aus 1 bis 40 Zeichen a–z, 0–9 und - bestehen';
    const u = (x) => ({ uebernahme: Object.assign({ kammer: 'fall', einstellungen: 'fall' }, x) });
    for (const [a, feld, grund] of [[null, '', ' muss ein Objekt sein'], [[], '', ' muss ein Objekt sein'], ['x', '', ' muss ein Objekt sein'], [{ paket: 5 }, '.paket', text],
      ...['', 'eins', 'a..b', '.a.b', 'a.b.', 'a.1b', 'a._b', 'a.b-c', 'dev.käse', 'a.b\n', 'a.' + 'b'.repeat(99)].map(p => [{ paket: p }, '.paket', paket]),
      ...[0, -1, 1.5, 2100000001, '5', null, true].map(v => [{ versionCode: v }, '.versionCode', code]),
      [{ versionName: 2 }, '.versionName', text], [{ versionName: ' ' }, '.versionName', leer], [{ versionName: 'v'.repeat(51) }, '.versionName', ' ist zu lang'],
      [{ name: '' }, '.name', leer], [{ name: 'a\nb' }, '.name', ' enthält Steuerzeichen'], [{ name: 'n'.repeat(81) }, '.name', ' ist zu lang'],
      ...['../a.png', 'Bild.png', 'hauptgang.pizza', 'a.jpg'].map(s => [{ symbol: s }, '.symbol', ' muss der Pfad einer PNG-Datei des Projekts sein']),
      [{ symbol: 'fehlt.png' }, '.symbol', ' nennt eine Datei, die es im Projekt nicht gibt'], [{ symbol: 'bilder/falsch.png' }, '.symbol', ' nennt eine Datei, die kein PNG-Bild ist'],
      [{ fehlerbericht: 'nein' }, '.fehlerbericht', ' muss true oder false sein'],
      [{ uebernahme: 'x' }, '.uebernahme', ' muss ein Objekt sein'], [{ uebernahme: { kammer: 'fall' } }, '.uebernahme', ' braucht "einstellungen" oder "webspeicher"'],
      ...['Fall', 'raum/fall', '', 'x'.repeat(41), 'a\n', 5, undefined].map(k => [u({ kammer: k }), '.uebernahme.kammer', name40]),
      ...['Raum', 'a/b', '', 'x'.repeat(41), null].map(n => [u({ namensraum: n }), '.uebernahme.namensraum', name40]),
      [u({ einstellungen: '../x' }), '.uebernahme.einstellungen', ' muss ein Dateiname ohne Pfad sein'], [u({ einstellungen: 7 }), '.uebernahme.einstellungen', text],
      ...['http://a.b', 'https://a.b/', 'https://u@a.b', 'https://', 5].map(w => [u({ webspeicher: w }), '.uebernahme.webspeicher', ' muss eine Adresse wie https://appassets.androidplatform.net sein'])]) {
      const f = P.projekt.lade(mit(a)).fehler;
      gleich(f && [f.code, f.datei, f.text], ['P0015', 'pizza.json', 'PizzaFehler P0015: pizza.json ist ungültig: "android' + feld + '"' + grund + '.'], JSON.stringify(a));
    }
    const kb = require('../site/js/pizzaiolo.js').kompiliere(mit({ paket: 'x' }));
    ja(!kb.ok && kb.fehler && kb.fehler.code === 'P0015' && /android\.paket/.test(kb.fehler.text), 'der Compiler nutzt denselben Lader');
  });

  test('Projekte (PA2): Wasm-Motor kompiliert Projekte; bestellt im Text-Programm → Ladefehler P0015 wie der Interpreter', () => {
    let Z;
    try { Z = require(path.join(ROOT, 'site', 'js', 'pizzaiolo.js')); } catch (e) { return; }
    const proj = { dateien: { 'hauptgang.pizza': 'bestellt "a.pizza";\nBote.sage((x));\n', 'a.pizza': 'salami x = 7;\n' } };
    const k = Z.kompiliere(proj);
    ja(k.ok && Z.projekte === true, 'kompiliere(Projekt) → ok');
    const kb = Z.kompiliere('bestellt "a.pizza";\nBote.sage(("x"));\n');
    ja(!kb.ok && kb.fehler && kb.fehler.code === 'P0015', 'kompiliere(Text mit bestellt) → fehler P0015');
    const r = Z.run(proj, {});
    gleich([r.motor, r.exitCode, r.ereignisse.filter(e => e.typ === 'ausgabe').map(e => e.text)], ['wasm', 0, ['7']]);
  });

  test('Konstanten der API', () => {
    gleich(P.version, '3.1.0', 'version');
    for (const k of ['klasse', 'serviere', 'calzone', 'quattrostagioni', 'ofen', 'roh', 'karton', 'wähle', 'für']) ja(P.KEYWORDS.includes(k), 'KEYWORDS fehlt ' + k);
    ja(!P.KEYWORDS.includes('pizza'), "'pizza' darf kein Keyword sein");
    for (const t of ['salami', 'funghi', 'margherita', 'diavolo', 'Dauer', 'Blech', 'Speisekarte', 'hawaii']) ja(P.TYPEN.includes(t), 'TYPEN fehlt ' + t);
    for (const k of ['belag', 'auf']) ja(!P.KEYWORDS.includes(k), "'" + k + "' ist kein Keyword mehr (K-105)");
    // K-105: kein eingebauter Pizza-/Stück-/Belag-Typ mehr; `Belag` gibt es seit Herd H-K2 nur als Herd-Komponente (aus schema.json)
    for (const t of ['Pizza', 'Stück', 'Belag']) ja(!P.TYPEN.includes(t) || (t === 'Belag' && P.intern.HERD_TYPEN.includes(t)), 'TYPEN ohne ' + t + ' (K-105)');
    gleich(P.BUILTINS.slice().sort(), ['Bote', 'Bestellannahme', 'Uhr', 'Mathe', 'Zufall', 'Spiegel', 'teig', 'bestelle', 'schieb', 'zwischenstand', 'Kiste', 'Json', 'Zwischenablage', 'Link'].sort(), 'BUILTINS');
    ja(P.BELAEGE === undefined, 'BELAEGE entfällt (K-105)');
    // Reihenfolge verbindlich (SPEC §8, K-105) – die Wasm-Laufzeit spiegelt die Klassenindizes
    gleich(P.ANANAS, ['Ananas', 'GeprüfteAnanas', 'VerbranntAnanas', 'LieferAnanas', 'LaufzeitAnanas', 'StreitAnanas', 'RechenAnanas',
      'LeererKartonAnanas', 'RohlingAnanas', 'GebackenAnanas', 'TypAnanas', 'KeinStückAnanas', 'ZugriffsAnanas', 'ZugeklapptAnanas',
      'UnbekanntePizzaAnanas', 'KüchenAnanas'], 'ANANAS (16, Reihenfolge)');
  });

  test('parse: ok mit AST', () => {
    const r = P.parse('Bote.sage(("Hallo"));');
    ja(r.ok && r.ast && r.ast.k === 'Programm', 'AST');
  });

  // [Quelltext, Text des Fehler-Ereignisses, Zeile, Spalte] – Interpreter und (wenn gebaut) Wasm
  const fehlerorte = (liste) => {
    let Z = null;
    try { Z = require(path.join(ROOT, 'site', 'js', 'pizzaiolo.js')); } catch (e) { /* ohne Compiler */ }
    for (const [q, text, zeile, spalte] of liste) {
      for (const motor of Z ? [P, Z] : [P]) {
        const e = motor.run(q, {}).ereignisse.find(x => x.typ === 'fehler');
        gleich(e && [e.text, e.zeile, e.spalte], [text, zeile, spalte], JSON.stringify(q));
      }
    }
  };

  test('parse: fehlendes Semikolon nach paket/import/serviere verschluckt nichts', () => {
    fehlerorte([
      ['import pizza.ofen.*\nBote.sage(("eins"));\nBote.sage(("zwei"));', "PizzaFehler P0001: Erwartet ';' nach 'import', gefunden 'Bote'", 1, 20],
      ['paket de.luigi\nsalami x = 5;\nBote.sage((x));', "PizzaFehler P0001: Erwartet ';' nach 'paket', gefunden 'salami'", 1, 15],
      ['import a klasse b;', "PizzaFehler P0001: Erwartet ';' nach 'import', gefunden 'klasse'", 1, 10],
      ['import;', "PizzaFehler P0001: Erwartet einen Namen nach 'import', gefunden ';'", 1, 7],
      ['leer f() {\n    serviere\n}\nf();', "PizzaFehler P0001: Erwartet ';' nach 'serviere', gefunden '}'", 2, 13],
      ['leer f() { serviere', "PizzaFehler P0001: Erwartet ';' nach 'serviere', gefunden Dateiende", 1, 20],
      ['leer f() { serviere 3 * 2; }', 'PizzaFehler K0001: Klammerpflicht! serviere braucht Klammern: serviere (3 * 2);', 1, 12],
    ]);
    ja(P.parse('paket de.luigi.pizzeria; import pizza.ofen.*; import wähle;').ok, 'reservierte Wörter im Pfad');
  });

  test('Startprüfung: Klasse und danach Rezeptur/quattrostagioni gleichen Namens → P0016 mit Ort', () => {
    fehlerorte([
      ['klasse K { }\nrezeptur K { }\nBote.sage((1));', "PizzaFehler P0016: 'K' gibt es zweimal – als klasse (Zeile 1) und als rezeptur (Zeile 2).", 2, 1],
      ['klasse K { }\nquattrostagioni K { A, B, C, D }\nleer K() { }', "PizzaFehler P0016: 'K' gibt es zweimal – als klasse (Zeile 1) und als quattrostagioni (Zeile 2).", 2, 1],
      ['rezeptur K { }\nklasse K { }', "PizzaFehler P0016: 'K' gibt es zweimal – als rezeptur (Zeile 1) und als klasse (Zeile 2).", 2, 1],
    ]);
  });

  test('Startprüfung: doppelte Namen in einer Datei → P0016 an der späteren Stelle (K-177)', () => {
    const p = (t) => 'PizzaFehler P0016: ' + t;
    fehlerorte([
      ['klasse A { klasse K { } }\nklasse B {\n  rezeptur K { }\n}', p("'K' gibt es zweimal – als klasse (Zeile 1) und als rezeptur (Zeile 3)."), 3, 3],
      ['klasse B erbt K { }\nklasse K { }\nrezeptur K { }', p("'K' gibt es zweimal – als klasse (Zeile 2) und als rezeptur (Zeile 3)."), 3, 1],
      ['quattrostagioni Q { A, B,\n  A }', p("Wert 'A' gibt es in 'Q' zweimal (Zeile 1 und Zeile 2)."), 2, 3],
      ['klasse K { salami a = 1, a; }', p("Feld 'a' gibt es in 'K' zweimal (Zeile 1 und Zeile 1)."), 1, 26],
      ['klasse K {\n  tiefkühl salami a;\n  margherita a;\n}', p("Feld 'a' gibt es in 'K' zweimal (Zeile 2 und Zeile 3)."), 3, 14],
      ['klasse K {\n  leer m(salami x) { }\n  leer m(margherita y) { }\n}', p("Methode 'm' in 'K' mit 1 Parameter gibt es zweimal (Zeile 2 und Zeile 3)."), 3, 3],
      ['klasse K {\n  K() { }\n  K() { }\n}', p("Konstruktor von 'K' mit 0 Parametern gibt es zweimal (Zeile 2 und Zeile 3)."), 3, 3],
      ['leer f() { }\nleer f() { }', p("Funktion 'f' mit 0 Parametern gibt es zweimal (Zeile 1 und Zeile 2)."), 2, 1],
    ]);
    gleich(P.run('klasse K { Funktion m; K() { } K(salami x) { } leer m() { } leer m(salami x) { } } leer f() { } leer f(salami x) { } leer K() { } salami f = 1;').exitCode, 0, 'Überladungen und Feld neben Methode bleiben erlaubt');
  });

  test('parse: Rumpf ist Pflicht außer bei Rohlingen und in Rezepturen (K-177)', () => {
    const t = (was) => 'PizzaFehler P0001: ' + was + " hat keinen Rumpf { … } – nur Rohling-Methoden enden mit ';'";
    fehlerorte([
      ['leer f();', t("Funktion 'f'"), 1, 9],
      ['@Kühlschrank salami\n  f(salami x);', t("Funktion 'f'"), 2, 14],
      ['rohling leer f();', t("Funktion 'f'"), 1, 17],
      ['leer hauptgang();', t("Funktion 'hauptgang'"), 1, 17],
      ['klasse K { salami m(); }', t("Methode 'm'"), 1, 22],
    ]);
    ja(P.parse('klasse K { rohling leer m(); } rohling klasse L { leer m(); salami n(); } rezeptur R { leer m(); }').ok, 'Rohlinge');
  });

  test('Startprüfung: unten(…) auf jedem Weg genau einmal oder gar nicht → P0022 (K-178)', () => {
    const kopf = 'klasse A { A() { } A(salami x) { } } leer t() { }\nklasse B erbt A { B(diavolo b) {\n';
    const wege = 'muss auf jedem Weg oder gar nicht stehen.', lose = 'muss auf jedem Weg oder gar nicht stehen – nicht in einer Schleife, einem Lambda oder einem Ausdruck.', einmal = 'darf auf jedem Weg nur einmal stehen.';
    fehlerorte([
      ['falls (b) { unten(1); }', wege, 13],
      ['falls (b) { unten(1); wirf neu Ananas("x"); } t();', wege, 13],
      ['falls (b) { serviere; } unten(1);', wege, 25],
      ['für (x : [1]) { serviere; } unten(1);', wege, 29],
      ['wähle (b) { fall ja -> unten(1); }', wege, 24],
      ['wähle (b) { fall ja -> { falls (b) { abbrechen; } unten(1); } standard -> unten(2); }', wege, 51],
      ['probier { unten(1); } verbrannt (e) { t(); }', wege, 11],
      ['probier { serviere; } rand { t(); } unten(1);', wege, 37],
      ['solange (b) { unten(1); abbrechen; }', lose, 15],
      ['Funktion f = () -> unten(1);', lose, 20],
      ['ofen(zeit: 1s) { unten(1); } roh (r) { };', lose, 18],
      ['unten(1); unten(2);', einmal, 11],
      ['probier { unten(1); t(); } verbrannt (e) { unten(2); }', einmal, 44],
    ].map(([q, text, spalte]) => [kopf + q + '\n} }', "PizzaFehler P0022: Konstruktor von 'B': unten(…) " + text, 3, spalte]));
    for (const q of ['', 't();', 'falls (b) { unten(1); } sonst { unten(); }', 'falls (b) { wirf neu Ananas("x"); } unten(1);', 'falls (b) { unten(1); serviere; } unten(2);',
      'wähle (b) { fall ja -> { unten(1); abbrechen; } standard -> unten(2); }', 'probier { unten(1); } verbrannt (e) { unten(2); }',
      'probier { unten(1); t(); } verbrannt (e) { wirf e; }', 'probier { serviere; } rand { unten(1); }', 'unten(1); solange (b) { abbrechen; } probier { t(); } verbrannt (e) { t(); }']) {
      gleich(P.run(kopf + q + '\n} } neu B(nein);').exitCode, 0, q);
    }
    // verschachteltes rand rechnet jeden Zustand nur einmal
    let tief = 't();';
    for (let i = 0; i < 40; i++) tief = 'probier { t(); } rand { ' + tief + ' }';
    gleich(P.run(kopf + tief + ' unten(1);\n} }').exitCode, 0, 'tief verschachtelt');
  });

  test('Fehlerort: Bedingung nach dem ersten Durchlauf und Rest des Ausdrucks nach ofen/wähle (SPEC §14.7)', () => {
    const null_ = (z) => 'Ungefangene Ananas – RechenAnanas: Durch null teilen? Das ergibt keine Stücke. (Zeile ' + z + ')';
    fehlerorte([
      ['salami i = 0;\nsolange (10 / (2 - i) > 0) {\n  i++;\n}', null_(2), 2, 1],
      ['salami i = 0;\nsolange (1 / (3 - i) > 0) {\n  i++;\n  falls (i == 1) {\n    weiter; }\n}', null_(2), 2, 1],
      ['salami k = 0;\nfür (salami i = 0;\n  10 / (2 - i) > 0;\n  i++) {\n  k++;\n}', null_(2), 2, 1],
      ['für (salami x : [1, "a"]) {\n  Bote.sage((x));\n}', 'Ungefangene Ananas – TypAnanas: \'x\' ist salami, aber der Wert "a" ist keine Zahl. (Zeile 1)', 1, 1],
      ['salami n = 0;\nsalami x = ofen(zeit: 1s) {\n  serviere (3);\n} / n;', null_(2), 2, 1],
      ['salami n = 0;\nsalami x = ofen(zeit: 1s) {\n  wirf neu StreitAnanas("x");\n} verbrannt (e) {\n  serviere (1);\n} / n;', null_(2), 2, 1],
      ['salami n = 0;\nsalami x = ofen(zeit: 9ms) {\n  für (;;) { n = 0; }\n} roh (r) {\n  serviere (1);\n} / n;', null_(2), 2, 1],
      ['salami n = 0;\nsalami x = wähle (1) { fall 1 -> {\n  serviere (3);\n} } / n;', null_(2), 2, 1],
      // im Block selbst gilt weiter dessen Anweisung
      ['salami n = 0;\nsalami x = ofen(zeit: 1s) {\n  serviere (3 / n);\n};', null_(3), 3, 3],
    ]);
  });

  test('parse: fehlendes Semikolon mit Zeile/Spalte', () => {
    const r = P.parse('salami x = 5\nBote.sage((x));');
    ja(!r.ok, 'sollte fehlschlagen');
    gleich(r.fehler.code, 'P0001');
    gleich(r.fehler.text, "PizzaFehler P0001: Erwartet ';' nach Anweisung, gefunden 'Bote'");
    gleich([r.fehler.zeile, r.fehler.spalte], [1, 13], 'Position');
  });

  test('parse: K0001 Klammerpflicht', () => {
    const r = P.parse('salami f() { serviere x; }');
    gleich(r.fehler.code, 'K0001');
    gleich(r.fehler.text, 'PizzaFehler K0001: Klammerpflicht! serviere braucht Klammern: serviere (x);');
  });

  test('parse: Tier-3-Syntax (Generics, wirft) wird akzeptiert', () => {
    const r = P.parse('speisekarte rezeptur Backbar<T> { leer backe(salami grad) wirft VerbranntAnanas, LieferAnanas; }\n' +
      'klasse Kiste<T> { speisekarte <U> Blech<Speisekarte<margherita, Blech<U>>> mach(Blech<?> x) wirft LaufzeitAnanas { serviere ([]); } }');
    ja(r.ok, r.fehler && r.fehler.text);
  });

  test('parse: wirft nie (Zufallseingaben)', () => {
    const teile = ['klasse', 'X', '{', '}', '(', ')', '((', '))', ';', 'serviere', '"a', '"b"', '1.5s', '->', '@', 'Nach', 'falls', 'sonst', '[', ']', '..', ',', 'wähle', 'fall', 'ofen', '/*', '*/', '//', '\n', 'Tomate', '=', '+', 'ä', '#', '\\', 'neu', '<', '>'];
    let s = 7;
    const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s; };
    for (let i = 0; i < 2000; i++) {
      let q = '';
      const n = rnd() % 30;
      for (let j = 0; j < n; j++) q += teile[rnd() % teile.length] + (rnd() % 2 ? ' ' : '');
      const r = P.parse(q);
      ja(typeof r.ok === 'boolean', 'parse lieferte kein Ergebnis');
      if (!r.ok) ja(typeof r.fehler.text === 'string' && r.fehler.code, 'Fehlerobjekt unvollständig');
      const rr = P.run(q, { schrittLimit: 20000 });
      ja([0, 1, 2, 3, 39].includes(rr.exitCode), 'unerwarteter Exit-Code ' + rr.exitCode + ' für ' + JSON.stringify(q));
      ja(!rr.ereignisse.some(e => e.typ === 'fehler' && /Interner/.test(e.text)), 'Interner Fehler für ' + JSON.stringify(q) + ': ' + JSON.stringify(rr.ereignisse));
    }
    ja(!P.parse('('.repeat(20000)).ok, 'tiefe Verschachtelung');
  });

  test('Panik-Banner entspricht exakt SPEC §9', () => {
    const spec = fs.readFileSync(path.join(ROOT, 'SPEC.md'), 'utf8').replace(/\r\n/g, '\n');
    const i = spec.indexOf('╔');
    const ende = spec.indexOf('```', i);
    const soll = spec.slice(i, ende).replace(/\n+$/, '');
    const r = P.run('hawaii h = 1;');
    gleich(r.exitCode, 39, 'Exit-Code');
    const pe = r.ereignisse.find(e => e.typ === 'panik');
    gleich(pe && pe.text, soll, 'Banner');
    gleich(r.ereignisse[r.ereignisse.length - 1].typ, 'ende');
    gleich(r.ereignisse[r.ereignisse.length - 2].typ, 'panik');
  });

  test('Ereignisse: onEvent, Form, Ende', () => {
    const gesehen = [];
    const r = P.run('Bote.sage((1)); Bote.fehler(("x")); salami t = teig(() -> (1)).backen();', { onEvent: e => gesehen.push(e) });
    gleich(gesehen, r.ereignisse, 'onEvent = ereignisse');
    gleich(r.ereignisse[0], { typ: 'ausgabe', text: '1' });
    gleich(r.ereignisse[1], { typ: 'fehlerausgabe', text: 'x' });
    const w = r.ereignisse[2];
    gleich([w.typ, w.code, w.text, w.zeile], ['warnung', 'T0007', 'T0007: Teig wird gebacken, ohne gehen gelassen worden zu sein. Das schmeckt flach.', 1]);
    const e = r.ereignisse[3];
    gleich([e.typ, e.exitCode], ['ende', 0]);
    gleich(e.schritte, r.schritte); gleich(e.zeitMs, r.zeitMs);
    ja(r.schritte > 0 && r.zeitMs === r.schritte, 'Schritte/Zeit');
  });

  test('Fehler-Ereignis bei Syntaxfehler', () => {
    const r = P.run('falls (ja) Bote.sage((1));');
    gleich(r.exitCode, 2);
    const e = r.ereignisse[0];
    gleich([e.typ, e.art, e.code, e.zeile, e.spalte], ['fehler', 'syntax', 'P0001', 1, 12]);
  });

  test('Ungefangene Ananas: Text, Code, Zeile', () => {
    const r = P.run('Bote.sage(("a"));\nsalami i = 0;\nsolange (i < 9) {\n  falls (i >= 8) { wirf neu StreitAnanas("Pizza ist alle."); }\n  i++;\n}');
    gleich(r.exitCode, 1);
    const e = r.ereignisse.find(x => x.typ === 'fehler');
    gleich([e.code, e.art, e.text, e.zeile], ['StreitAnanas', 'ananas', 'Ungefangene Ananas – StreitAnanas: Pizza ist alle. (Zeile 4)', 4]);
  });

  test('Schrittlimit konfigurierbar (P0002, Exit 3)', () => {
    const r = P.run('solange (ja) { }', { schrittLimit: 1000 });
    gleich(r.exitCode, 3);
    const e = r.ereignisse.find(x => x.typ === 'fehler');
    gleich([e.code, e.art, e.text], ['P0002', 'limit', 'PizzaFehler P0002: Die Pizza ist noch im Ofen. (Schrittlimit erreicht – Endlosschleife?)']);
    ja(r.schritte <= 1001, 'Schritte ' + r.schritte);
  });

  test('Standard-Schrittlimit ist 5 000 000', () => {
    const r = P.run('solange (ja) { }');
    gleich(r.exitCode, 3);
    gleich(r.schritte, 5000001);
  });

  test('Args an hauptgang', () => {
    const r = P.run('klasse A { tiefkühl leer hauptgang(Blech<margherita> args) { Bote.sage((args)); Bote.sage((args.länge())); } }', { args: ['x', 'y'] });
    gleich(ausgabeText(r.ereignisse), '[x, y]\n2\n');
  });

  test('Performance: 1 Mio. Schleifendurchläufe', () => {
    const t0 = Date.now();
    const r = P.run('salami s = 0;\nfür (salami i = 0; i < 1_000_000; i++) { s += i; }\nBote.sage((s));', { schrittLimit: 100000000 });
    const ms = Date.now() - t0;
    gleich(ausgabeText(r.ereignisse), '499999500000\n');
    console.log(grau('    1 Mio. Iterationen: ' + ms + ' ms, ' + r.schritte + ' Schritte'));
    ja(ms < 8000, 'zu langsam: ' + ms + ' ms');
  });

  test('Tiefe Rekursion → Stapelüberlauf-Ananas (fangbar)', () => {
    const r = P.run('salami f(salami n) { serviere ((f(n + 1))); }\nprobier { f(1); } verbrannt (LaufzeitAnanas a) { Bote.sage((a)); }\nf(1);');
    gleich(ausgabeText(r.ereignisse), 'LaufzeitAnanas: Zu viele Pizzen übereinander (Stapelüberlauf).\n');
    gleich(r.exitCode, 1);
    const e = r.ereignisse.find(x => x.typ === 'fehler');
    ja(/Stapelüberlauf/.test(e.text), e.text);
  });

  test('Rekursion bis Tiefe 300 klappt', () => {
    const r = P.run('salami summe(salami n) { falls (n == 0) { serviere (0); } serviere ((n + summe(n - 1))); }\nBote.sage((summe(300)));');
    gleich(ausgabeText(r.ereignisse), '45150\n');
  });

  test('Stapeltiefe deterministisch (SPEC §14.4): exakte Grenze, jede Aufrufart', () => {
    const summe = m => 'salami summe(salami n) { falls (n == 0) { serviere (0); } serviere ((n + summe(n - 1))); }\nBote.sage((summe(' + m + ')));';
    gleich(P.run(summe(373)).exitCode, 0, 'summe(373)');
    gleich(P.run(summe(374)).exitCode, 1, 'summe(374)');
    const lam = m => 'Rezept lam = x -> x;\nlam = n -> n == 0 ? 0 : lam(n - 1) + 1;\nBote.sage((lam(' + m + ')));';
    gleich(P.run(lam(373)).exitCode, 0, 'lambda(373)');
    gleich(P.run(lam(374)).exitCode, 1, 'lambda(374)');
    const varianten = [
      'Rezept lam = x -> x;\nlam = n -> lam(n + 1);\nlam(0);',
      'salami f(salami n) { serviere ((1 + (1 + (1 + (1 + (1 + (1 + (1 + (1 + f(n + 1)))))))))); }\nf(0);',
      'klasse K { K(salami x) { neu K(x + 1); } }\nneu K(0);',
      'salami f(salami n) { serviere (([n].belege(x -> f(x + 1)).erstes())); }\nf(0);',
      'klasse K { @Kühlschrank salami f(salami n) { serviere ((dies.f.mikrowelle(n + 1).wert())); } }\nneu K().f(0);',
      'klasse K { margherita alsText() { serviere (("" + neu K())); } }\nBote.sage((neu K()));',
      'salami f(salami n) { serviere ((ofen(zeit: 1h) { probier { serviere ((f(n + 1))); } rand { } })); }\nf(0);',
      'salami f(salami n) { serviere ((teig(() -> f(n + 1)).backen() + bestelle(() -> 1).warte().wert())); }\nf(0);',
      'salami f(salami n) { serviere (([2, 1].sortiere((a, b) -> f(n + 1)).erstes())); }\nf(0);',
      'Rezept r = Bote.sage;\nsalami f(salami n) { r(n); serviere ((f(n + 1))); }\nf(0);'
    ];
    for (const q of varianten) {
      const s = [];
      for (let i = 0; i < 3; i++) {
        const r = P.run(q);
        const fe = r.ereignisse.find(e => e.typ === 'fehler');
        ja(fe && /Stapelüberlauf/.test(fe.text), 'kein Stapelüberlauf bei ' + JSON.stringify(q) + ': ' + (fe && fe.text));
        s.push(r.schritte);
      }
      ja(s[0] === s[1] && s[1] === s[2], 'nicht deterministisch (' + s.join('/') + ') bei ' + JSON.stringify(q));
    }
  });

  test('Herd: TYPEN, onHerd mit Bytes, Ereignisse ohne Bytes, onUiWarte, herdKern als Modul/Bytes', () => {
    for (const t of ['Herd', 'Teil', 'Form', 'Bildchen', 'Kreis', 'Bewegung', 'Partikel']) ja(P.TYPEN.includes(t), 'TYPEN fehlt ' + t);
    ja(P.intern.HERD_TYPEN.includes('Koerper'), 'intern.HERD_TYPEN');
    const q = 'Herd h = neu Herd("T", breite: 64, hoehe: 64);\nTeil k = h.kreis(10, 10, 5);\nh.backe(() -> { k.verschiebe(1, 0); });\nBote.sage((k.x()));';
    const an = [];
    const evs = [{ typ: 'takt' }, { typ: 'takt', anzahl: 2 }, null];
    const r = P.run(q, { onHerd: (art, d) => an.push([art, d]), onUiWarte: () => evs.shift() });
    gleich(ausgabeText(r.ereignisse), '13\n');
    gleich(an.map(x => x[0]), ['fenster', 'bild', 'bild'], 'onHerd-Arten');
    ja(an[1][1].bytes instanceof Uint8Array && an[1][1].bytes.length > 32, 'Bytes des Bildpakets');
    gleich(String.fromCharCode(...an[1][1].bytes.slice(0, 4)), 'HZP1', 'Paketkopf');
    gleich(an[2][1].bildnummer, 3, 'bildnummer');
    const herd = r.ereignisse.filter(e => e.typ === 'herd');
    gleich(herd.map(e => Object.keys(e).sort().join(',')), ['art,breite,hoehe,titel,typ', 'art,bildnummer,paket,szene,typ', 'art,bildnummer,paket,szene,typ'], 'Felder');
    gleich(herd[2].paket, an[2][1].paket, 'paket = onHerd');
    ja(/^[0-9a-f]{16}$/.test(herd[2].szene), 'szene-Hash');
    const fs2 = require('fs');
    const bytes = fs2.readFileSync(path.join(ROOT, 'site', 'js', 'herd', 'kern.wasm'));
    const opt = () => ({ uiEreignisse: [{ typ: 'takt' }, { typ: 'takt', anzahl: 2 }] });
    const a = P.run(q, opt());
    const b = P.run(q, Object.assign(opt(), { herdKern: new WebAssembly.Module(bytes) }));
    const c = P.run(q, Object.assign(opt(), { herdKern: new Uint8Array(bytes) }));
    gleich(b.ereignisse, a.ereignisse, 'herdKern als Modul');
    gleich(c.ereignisse, a.ereignisse, 'herdKern als Bytes');
  });

  test('Herd: Kern fehlt → fehler HOST (intern), Exit 2, vor dem Start', () => {
    const r = P.run('Bote.sage(("vorher"));\nHerd h = neu Herd();', { herdKern: new Uint8Array([0, 1, 2]) });
    gleich(r.exitCode, 2);
    gleich(r.ereignisse.filter(e => e.typ !== 'ende'), [{ typ: 'fehler', code: 'HOST', art: 'intern', text: 'PizzaFehler HOST: Der Herd-Kern fehlt (kern.wasm).', datei: null, zeile: null, spalte: null }]);
    const ohne = P.run('Bote.sage(("ok"));', { herdKern: new Uint8Array([0, 1, 2]) });
    gleich(ohne.exitCode, 0, 'Programme ohne Herd brauchen den Kern nicht');
  });

  test('Klang: TYPEN, onKlang mit PCM vor dem Ereignis, Ereignisse ohne Bytes, klangKern als Modul/Bytes, Erzeuger fehlt', () => {
    for (const t of ['Klang', 'Spur']) ja(P.TYPEN.includes(t), 'TYPEN fehlt ' + t);
    gleich(P.intern.KLANG_TYPEN, ['Klang', 'Spur'], 'intern.KLANG_TYPEN');
    const q = 'Klang k = Klang.ton(440, 0.1);\nSpur s = k.spiele(schleife: ja);\ns.setzeLautstaerke(0.5);\ns.stoppe();\nBote.sage((k + " " + s));';
    const an = [];
    const r = P.run(q, { onKlang: (art, d) => an.push([art, d]), onEvent: (e) => { if (e.typ === 'klang') an.push(['>', e.art]); } });
    gleich(ausgabeText(r.ereignisse), 'Klang(1) Spur(1)\n');
    gleich(an.map(x => x[0] === '>' ? '>' + x[1] : x[0]), ['spiele', '>spiele', 'setze', '>setze', 'stoppe', '>stoppe'], 'onKlang vor dem Ereignis');
    ja(an[0][1].bytes instanceof Uint8Array && an[0][1].bytes.length === 9600, 'PCM i16 (0.1 s bei 48 kHz)');
    ja(an[2][1].bytes === undefined, 'PCM nur bei spiele');
    const kl = r.ereignisse.filter(e => e.typ === 'klang');
    gleich(kl.map(e => Object.keys(e).join(',')), ['typ,art,spur,klang,lautstaerke,tonhoehe,panorama,schleife',
      'typ,art,spur,lautstaerke,tonhoehe,panorama,lage,reichweite', 'typ,art,spur'], 'Felder in fester Reihenfolge');
    ja(/^[0-9a-f]{16}$/.test(kl[0].klang) && kl[0].klang === an[0][1].klang, 'Hash');
    const bytes = require('fs').readFileSync(path.join(ROOT, 'site', 'js', 'herd', 'klang.wasm'));
    gleich(P.run(q, { klangKern: new WebAssembly.Module(bytes) }).ereignisse, P.run(q).ereignisse, 'klangKern als Modul');
    gleich(P.run(q, { klangKern: new Uint8Array(bytes) }).ereignisse, P.run(q).ereignisse, 'klangKern als Bytes');
    const f = P.run('Bote.sage(("vorher"));\nKlang.stille(1);', { klangKern: new Uint8Array([0, 1, 2]) });
    gleich(f.exitCode, 2);
    gleich(f.ereignisse.filter(e => e.typ !== 'ende'), [{ typ: 'fehler', code: 'HOST', art: 'intern', text: 'PizzaFehler HOST: Der Klang-Erzeuger fehlt (klang.wasm).', datei: null, zeile: null, spalte: null }]);
    gleich(P.run('Bote.sage(("ok"));', { klangKern: new Uint8Array([0, 1, 2]) }).exitCode, 0, 'ohne Klang kein Erzeuger nötig');
    gleich(P.run('klasse Klang { tiefkühl salami ton() { serviere (7); } }\nBote.sage((Klang.ton()));', { klangKern: new Uint8Array([0]) }).ereignisse[0].text, '7', 'eigene Klasse Klang hat Vorrang');
  });

  test('Theke: onUi/onUiWarte, Ereignis ui, null = geschlossen, Vorrang vor uiEreignisse', () => {
    const q = 'Theke t = neu Theke("T");\nKnopf k = neu Knopf("x", () -> { k.setzeText("y"); });\nt.zeige(k);\nt.bediene();\nBote.sage(("zu"));';
    const gesendet = [];
    const evs = [{ typ: 'klick', id: 'z1' }, null, { typ: 'klick', id: 'z1' }];
    let fragen = 0;
    const r = P.run(q, { onUi: m => gesendet.push(m), onUiWarte: () => { fragen++; return evs.shift(); }, uiEreignisse: [] });
    gleich(fragen, 2, 'Anzahl Warte-Aufrufe');
    gleich(gesendet.map(m => m.op), ['fenster', 'baum', 'aendere']);
    gleich(r.ereignisse.filter(e => e.typ === 'ui').map(e => e.nachricht), gesendet, 'ui-Ereignisse = onUi-Nachrichten');
    gleich(ausgabeText(r.ereignisse), 'zu\n');
    ja(!r.ereignisse.some(e => e.typ === 'warnung'), 'keine W0100 mit Renderer');
  });

  test('Theke: Warten kostet keine Schritte, Aufbau kostet normale Aufruf-Schritte', () => {
    const q = 'Theke t = neu Theke("T");\nKnopf k = neu Knopf("x", () -> { });\nt.zeige(k);\nt.bediene();';
    const a = P.run(q, { uiEreignisse: [] });
    const b = P.run(q, { uiEreignisse: [{ typ: 'klick', id: 'z1' }, { typ: 'klick', id: 'z1' }, { typ: 'aenderung', id: 'z1', wert: 'x' }] });
    gleich(b.schritte, a.schritte, 'Klicks mit leerem Rückruf kosten keine Schritte');
    gleich(a.schritte, 3 + 4 + 4 + 3, 'Schritte für Aufbau');
    gleich(a.zeitMs, a.schritte);
    const c = P.run('Theke t = neu Theke("T");\nKnopf k = neu Knopf("x", () -> { salami q = 1; });\nt.zeige(k);\nt.bediene();', { uiEreignisse: [{ typ: 'klick', id: 'z1' }] });
    gleich(c.schritte, a.schritte + 2, 'Rückruf zählt nur seinen Rumpf');
  });

  test('PizzaLang.intern: analysiere, pruefe, Tabellen', () => {
    const I = P.intern;
    const ast = P.parse('salami PiZZa = 1;\nsalami PizZa = 2;\nhawaii h;\nklasse K erbt Gibts { }').ast;
    gleich(I.analysiere(ast).map(w => [w.code, w.zeile]), [['W0666', 3], ['W0032', 2]]);
    const lauf = P.run('salami PiZZa = 1;\nsalami PizZa = 2;\nhawaii h;\nklasse K erbt Gibts { }');
    gleich(I.analysiere(ast).map(w => w.text), lauf.ereignisse.filter(e => e.typ === 'warnung').map(e => e.text), 'gleiche Warnungen wie run()');
    const f = I.pruefe(ast);
    const fe = lauf.ereignisse.find(e => e.typ === 'fehler');
    gleich([f.code, f.text, f.zeile, f.spalte], [fe.code, fe.text, fe.zeile, fe.spalte], 'pruefe = fehler-Ereignis');
    gleich(I.pruefe(P.parse('klasse A { }').ast), null);
    gleich(I.pruefe(P.parse('quattrostagioni J { A }').ast).code, 'Q0004');
    gleich(I.ANANAS_BAUM.length, 16);
    gleich(I.ANANAS_BAUM[15], ['KüchenAnanas', 'LaufzeitAnanas']);
    gleich(I.ANANAS_BAUM[0], ['Ananas', null]);
    gleich([I.MAX_STAPEL, I.STANDARD_LIMIT, I.GRUNDPREIS, I.BELAEGE], [1500, 5000000, undefined, undefined]);
    I.ANANAS_BAUM.push(['FremdAnanas', 'Ananas']);
    gleich(P.intern.ANANAS_BAUM.length === 17 ? 'geteilt' : 'kopie', 'geteilt', 'intern-Objekt ist einmalig erzeugt');
    gleich(P.run('neu FremdAnanas("x");').exitCode, 1, 'Interpreter unbeeinflusst');
    I.ANANAS_BAUM.pop();
  });

  test('Zwischenablage (K-187): onZwischenablage bekommt den Text, nur true ist ja, Wurf und fehlende Option nein, über 256 KiB kein Ruf – Wasm gleich', () => {
    const Z = require(path.join(ROOT, 'site', 'js', 'pizzaiolo.js'));
    const beide = (q, o) => {
      const gerufen = [];
      const lauf = (M, x) => {
        const f = o && ((t) => { gerufen.push(t); return o(t); });
        const r = M.run(q, Object.assign({}, x, f ? { onZwischenablage: f } : {}));
        return { exit: r.exitCode, schritte: r.schritte, ereignisse: r.ereignisse.filter(e => e.typ !== 'motor' && e.typ !== 'ende') };
      };
      const a = lauf(P, {}), n = gerufen.length;
      gleich(lauf(Z, { motor: 'wasm' }), a, 'Wasm wie Interpreter');
      gleich(gerufen.slice(n), gerufen.slice(0, n), 'gleiche Rufe');
      return { r: a, gerufen: gerufen.slice(0, n) };
    };
    const q = 'Bote.sage((Zwischenablage.lege("Grüße\\n\\t„2“ 🍕")));\nBote.sage((Zwischenablage.lege(text: 2.5)));';
    const texte = ['Grüße\n\t„2“ 🍕', '2.5'];
    const erwartet = (ok, wort) => texte.flatMap(t => [{ typ: 'zwischenablage', text: t, ok }, { typ: 'ausgabe', text: wort }]);
    for (const [f, ok] of [[() => true, true], [() => false, false], [() => 'ja', false], [() => { throw new Error('zu'); }, false]]) {
      const { r, gerufen } = beide(q, f);
      gleich([r.exit, r.ereignisse, gerufen], [0, erwartet(ok, ok ? 'ja' : 'nein'), texte]);
    }
    gleich(beide(q).r.ereignisse, erwartet(false, 'nein'), 'ohne Option');
    // Grenze in UTF-8-Bytes: „ä“ zählt zwei; 131072 × ä = 256 KiB
    const gross = (mehr) => beide('margherita t = "ä";\nfür (salami i : [1 .. 17]) { t = t + t; }\nBote.sage((Zwischenablage.lege((t + "' + mehr + '"))));', () => true);
    const passt = gross(''), zuGross = gross('x');
    gleich([passt.gerufen.length, passt.r.ereignisse[1].text], [1, 'ja']);
    gleich([zuGross.gerufen.length, zuGross.r.ereignisse[0].ok, zuGross.r.ereignisse[0].text.length, zuGross.r.ereignisse[1].text], [0, false, 131073, 'nein']);
  });

  test('Stammtisch (K-200): onStammtisch/onStammtischLies – Befehle und Ereignisse, false/Wurf/fehlende Option = kein Stammtisch, Ende schickt Offenes – Wasm gleich', () => {
    const Z = require(path.join(ROOT, 'site', 'js', 'pizzaiolo.js'));
    const q = 'Stammtisch s = neu Stammtisch("api");\nTheke t = neu Theke("t", 9, 9);\ns.beiNachricht((w, von) -> { s.lege("k", w); wirf neu LaufzeitAnanas("genug"); });\ns.betrete("AB2D");\nt.zeige(neu Schild("x"));\nt.bediene();';
    const beide = (opt) => [[P, {}], [Z, { motor: 'wasm' }]].map(([M, x]) => {
      const befehle = [];
      const r = M.run(q, Object.assign({}, x, opt(befehle)));
      return { befehle, exit: r.exitCode, schritte: r.schritte, warnungen: r.ereignisse.filter(e => e.typ === 'warnung' && e.code !== 'W0100').map(e => e.code) };
    });
    const raum = { v: 1, typ: 'raum', code: 'AB2D', ich: 'i', marke: 'm', neu: true, bestaetigt: 0, gaeste: [], stand: [] };
    const [a, b] = beide((befehle) => {
      const liste = [{ typ: 'verbunden', nr: 1 }, { typ: 'dienst', nr: 1, n: raum }, { typ: 'dienst', nr: 1, n: { v: 1, typ: 'nachricht', von: 'x', wert: 'Grüße 🍕' } }];
      return { onStammtisch: (t) => { befehle.push(JSON.parse(t)); return true; }, onStammtischLies: () => liste.shift() || null, onUiWarte: () => ({ typ: 'stammtisch' }) };
    });
    gleich(b, a, 'Wasm wie Interpreter');
    gleich([a.exit, a.befehle.map(x => x.tu), a.befehle[2].n], [1, ['verbinde', 'sende', 'sende'], { v: 1, typ: 'lege', nr: 1, paare: [['k', 'Grüße 🍕']] }]);
    for (const f of [() => false, () => { throw new Error('zu'); }]) {
      for (const r of beide((befehle) => ({ onStammtisch: (t) => { befehle.push(1); return f(t); }, onStammtischLies: () => null }))) gleich([r.exit, r.warnungen, r.befehle.length], [0, ['W0105'], 1]);
    }
    for (const r of beide(() => ({}))) gleich([r.exit, r.warnungen], [0, ['W0105']]);
  });
  test('Link (K-205 … K-207): Basis und Werte der Hülle, mit kodiert, setze ruft onLink nur bei Änderung – Wasm gleich', () => {
    const Z = require(path.join(ROOT, 'site', 'js', 'pizzaiolo.js'));
    const beide = (q, link, onLink) => {
      const lauf = (M, x) => {
        const gerufen = [];
        const r = M.run(q, Object.assign({}, x, { link }, onLink ? { onLink: (t) => { gerufen.push(t); return onLink(t); } } : {}));
        return { exit: r.exitCode, schritte: r.schritte, gerufen, ereignisse: r.ereignisse.filter(e => e.typ !== 'motor' && e.typ !== 'ende') };
      };
      const a = lauf(P, {});
      gleich(lauf(Z, { motor: 'wasm' }), a, 'Wasm wie Interpreter');
      return a;
    };
    const link = { basis: 'https://p.example/#app=Ab3dEf7hIj9k', werte: [['raum', 'ABCD'], ['name', 'Käse "\\ 🍕']] };
    const q = `
Speisekarte karte(belag k, belag v) { serviere (neu Speisekarte<belag, belag>().lege(k, v)); }
Bote.sage((Link.werte()));
Bote.sage((Link.wert("raum") + Link.wert("fehlt", "-")));
Link.werte().lege("raum", "nur die Kopie");
Bote.sage((Link.mit()));
Bote.sage((Link.mit(Link.werte())));
Bote.sage((Link.mit(karte("n", 2.5).lege("leer", "").lege("weg", karton).lege("z", "a-b_c.d~e!'()*+/?#%&= \\n"))));
Link.setze(Link.werte());
Link.setze(karte("raum", "WXYZ"));
Link.setze(karte("raum", "WXYZ"));
Bote.sage((Link.werte()));
Link.setze();
Bote.sage((Link.werte()));`;
    const texte = (r) => r.ereignisse.filter(e => e.typ === 'ausgabe').map(e => e.text);
    const vorne = [
      '{raum: ABCD, name: Käse "\\ 🍕}', 'ABCD-',
      'https://p.example/#app=Ab3dEf7hIj9k',
      'https://p.example/#app=Ab3dEf7hIj9k&raum=ABCD&name=K%C3%A4se%20%22%5C%20%F0%9F%8D%95',
      'https://p.example/#app=Ab3dEf7hIj9k&n=2.5&leer=&z=a-b_c.d~e%21%27%28%29%2A%2B%2F%3F%23%25%26%3D%20%0A',
    ];
    const app = beide(q, link, () => true);
    gleich([app.exit, app.gerufen], [0, ['raum=WXYZ', '']], 'dieselben Werte: kein Ruf');
    gleich(texte(app), vorne.concat(['{raum: WXYZ}', '{}']));
    gleich(app.ereignisse.filter(e => e.typ === 'link'), [{ typ: 'link', werte: 'raum=WXYZ', ok: true }, { typ: 'link', werte: '', ok: true }]);
    // ohne onLink (Playground), abgelehnt oder geworfen: die Werte bleiben
    for (const f of [undefined, () => false, () => 'ja', () => { throw new Error('zu'); }]) {
      const r = beide(q, link, f);
      gleich(texte(r).slice(5), [vorne[0], vorne[0]]);
      gleich(r.ereignisse.filter(e => e.typ === 'link').map(e => e.ok), [false, false, false]);
    }
    // großer Stand (Puffer der Laufzeit wächst) und unbrauchbare Angaben
    const viele = Array.from({ length: 30 }, (_, i) => ['k' + i, 'ä'.repeat(500)]);
    gleich(texte(beide('Bote.sage((Link.werte().länge() + "/" + Link.wert("k29").länge()));', { basis: '', werte: viele })), ['30/500']);
    for (const l of [undefined, null, 5, {}, { basis: 5, werte: 'x' }, { basis: null, werte: [['a'], [1, 'b'], ['c', 2], null] }]) {
      gleich(texte(beide('Bote.sage((Link.werte())); Bote.sage((Link.mit()));', l)), ['{}', 'karton']);
    }
  });

  test('Vorratskammer: onVorrat erhält die vollständige Kammer (Kopie), Fehlschlag → LaufzeitAnanas, kein W0101', () => {
    const aufrufe = [];
    const q = 'Vorratskammer v = neu Vorratskammer("s");\nv.lege("a", [1, 2]);\nv.lege("b", ja);\nv.entferne("a");\nv.leeren();';
    const r = P.run(q, { onVorrat: (name, e) => { aufrufe.push([name, e]); e.push(['manipuliert', 1]); } });
    gleich(r.exitCode, 0);
    gleich(aufrufe.map(a => a[1].filter(x => x[0] !== 'manipuliert')), [[['a', [1, 2]]], [['a', [1, 2]], ['b', true]], [['b', true]], []]);
    ja(aufrufe.every(a => a[0] === 's'), 'Name');
    ja(!r.ereignisse.some(e => e.typ === 'warnung'), 'kein W0101 mit onVorrat');
    gleich(r.ereignisse.filter(e => e.typ === 'vorrat').length, 4);
    const r2 = P.run('Vorratskammer v = neu Vorratskammer("s");\nv.lege("a", 1);', { onVorrat: () => false });
    gleich(r2.ereignisse.find(e => e.typ === 'fehler').text, "Ungefangene Ananas – LaufzeitAnanas: Die Vorratskammer 's' konnte nicht gespeichert werden. (Zeile 2)");
    const r3 = P.run('Vorratskammer v = neu Vorratskammer("s");\nBote.sage((v.hole("a")));', { vorrat: { s: { v: 1, name: 's', eintraege: [['a', 'aus Datei']] } } });
    gleich(ausgabeText(r3.ereignisse), 'aus Datei\n', 'Serialisierung v1 als Eingang');
  });

  test('K-015: P0012 ist ein Parse-Fehler', () => {
    const r = P.parse('leer f() {\n  abbrechen;\n}');
    gleich([r.ok, r.fehler.code, r.fehler.zeile, r.fehler.spalte], [false, 'P0012', 2, 3]);
    gleich(r.fehler.text, "PizzaFehler P0012: 'abbrechen' steht außerhalb einer Schleife.");
    const e = P.run('weiter;').ereignisse[0];
    gleich([e.typ, e.code, e.art], ['fehler', 'P0012', 'syntax']);
  });

  test('K-014: interner Fehler mit festem Text und Feld detail', () => {
    const boese = { toString() { throw new Error('kaputt'); } };
    const r = P.run('Bote.sage(("a"));\nBestellannahme.lies();', { onEingabe: () => boese });
    gleich(r.exitCode, 1);
    const e = r.ereignisse.find(x => x.typ === 'fehler');
    gleich([e.code, e.art, e.text, e.detail], ['LaufzeitAnanas', 'ananas', 'Ungefangene Ananas – LaufzeitAnanas: Interner Fehler im Ofen. (Zeile 2)', 'kaputt']);
  });

  test('pizza.js läuft ohne Node-Globale (Worker-Kontext: nur self)', () => {
    const code = fs.readFileSync(path.join(ROOT, 'site', 'js', 'pizza.js'), 'utf8');
    const sandbox = {};
    sandbox.self = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: 'pizza.js' });
    const L = sandbox.PizzaLang;
    ja(L && typeof L.run === 'function', 'self.PizzaLang fehlt');
    const r = L.run('salami f(salami n) { falls (n == 0) { serviere (0); } serviere ((n + f(n - 1))); }\nBote.sage((f(10)));\nf(100000);');
    gleich(r.ereignisse[0].text, '55');
    gleich(r.exitCode, 1, 'Stapelüberlauf im Worker-Kontext');
    ja(/Stapelüberlauf/.test(r.ereignisse.find(e => e.typ === 'fehler').text), 'Stapelüberlauf-Meldung');
    // K-128: einzige Ausnahme ist der Node-Lader für kern.wasm/schema.json (HERD-NODE-ANFANG … HERD-NODE-ENDE, per typeof geschützt)
    const ohneAusnahmen = code.replace(/typeof module[^;]*module\.exports/g, '').replace(/HERD-NODE-ANFANG[\s\S]*?HERD-NODE-ENDE/g, '');
    ja(!/\bprocess\b|\brequire\(/.test(ohneAusnahmen), 'pizza.js referenziert process/require');
    ja(L.TYPEN.includes('Herd') && L.TYPEN.includes('Kreis'), 'Herd-Typen auch ohne Node (v1-Liste)');
  });

  test('Determinismus: Zufall mit festem Seed', () => {
    const q = 'Blech<salami> b = []; für (salami i = 0; i < 20; i++) { b.hinzu(Zufall.zahl(1, 6)); } Bote.sage((b));';
    const a = ausgabeText(P.run(q).ereignisse), b = ausgabeText(P.run(q).ereignisse);
    gleich(a, b);
    ja(/^\[[1-6](, [1-6]){19}\]\n$/.test(a), a);
  });

  test('onEingabe: Anfrage, Ereignisse, EOF bei undefined/Fehler, Vorrang vor eingabe', () => {
    const anfragen = [];
    const antworten = ['erste\r\n', 7, undefined];
    const r = P.run('Bote.sage((Bestellannahme.frage(("A? "))));\nBote.sage((Bestellannahme.liesZahl() + 1));\nBote.sage((Bestellannahme.lies()));\nBote.sage((Bestellannahme.hatMehr()));',
      { eingabe: ['ignoriert'], onEingabe: (a) => { anfragen.push(a); return antworten.shift(); } });
    gleich(anfragen, [{ prompt: 'A? ', art: 'zeile' }, { prompt: null, art: 'zahl' }, { prompt: null, art: 'zeile' }], 'Anfragen');
    gleich(r.ereignisse.filter(e => e.typ === 'eingabe').map(e => e.text), ['erste', '7', null], 'eingabe-Ereignisse');
    gleich(ausgabeText(r.ereignisse), 'A? erste\n8\nkarton\nnein\n');
    gleich(r.ereignisse[0], { typ: 'ausgabe', text: 'A? ', umbruch: false });
    const r2 = P.run('Bote.sage((Bestellannahme.lies()));', { onEingabe: () => { throw new Error('Abbruch'); } });
    gleich(ausgabeText(r2.ereignisse), 'karton\n');
  });

  test('Warten auf Eingabe kostet keine Schritte/Zeit, Aufruf genau 1+1', () => {
    const q = 'salami x = 1;';
    const ohne = P.run(q).schritte;
    const mit = P.run('salami x = 1;\nBestellannahme.lies();', { onEingabe: () => 'langsam' }).schritte;
    gleich(mit - ohne, 3, 'Schritte für Anweisung + Aufruf + Name');
  });

  test('Schrittzählung exakt (Referenz für den Compiler)', () => {
    const faelle = [
      ['', 0],
      ['salami x = 1;', 2],
      ['salami x = 1 + 2 * 3;', 6],
      ['Bote.sage((1));', 4],
      ['falls (ja) { } sonst { }', 2],
      ['falls (nein) { } sonst falls (ja) { }', 4],
      ['für (salami i = 0; i < 3; i++) { }', 1 + 2 + 4 * 3 + 3 * 1],
      ['salami f(salami a) { serviere ((a)); }\nf(1);', 5],
      ['Dauer d = 1s + 500ms;', 4],
      ['Uhr.vorspulen(1h);', 4],
      ['klasse K { salami x = 5; }\nK k = neu K();', 3],
      ['solange (nein) { }', 2],
      ['Rezept r = x -> x + 1;\nr(1);', 2 + 3 + 3]
    ];
    for (const [q, n] of faelle) gleich(P.run(q).schritte, n, 'Schritte für ' + JSON.stringify(q));
    const r = P.run('Uhr.vorspulen(1h);');
    gleich(r.zeitMs, 3600000 + 4, 'zeitMs');
  });

  // Küchenbrigade (THREADS.md §3 D6/D7, Referenztabelle): schritte = Summe, Uhr = Anschnitt + längstes Stück
  test('Küchenbrigade: schritte/zeitMs (D6-Referenz) und Unabhängigkeit von Köchen/Chaos', () => {
    const faelle = [
      ['Blech<salami> r = [1, 2, 3, 4].belege(x -> x * x);', 20, 20, null],
      ['Blech<salami> r = [1, 2, 3, 4].brigade(x -> x * x);', 20, 11, null],
      ['Blech<salami> r = [1, 2, 3, 4].brigade(x -> x * x);\nBote.sage((Uhr.jetzt()));', 25, 16, '16ms'],
      ['Blech<salami> r = [1, 2, 3, 4].belege(x -> x * x);\nBote.sage((Uhr.jetzt()));', 25, 25, '25ms'],
      ['[1, 2, 3, 4].brigade(x -> { Uhr.vorspulen(x * 1s); serviere (x); });\nBote.sage((Uhr.jetzt()));', 45, 4021, '4s 21ms'],
      ['[1, 2, 3, 4].belege(x -> { Uhr.vorspulen(x * 1s); serviere (x); });\nBote.sage((Uhr.jetzt()));', 45, 10045, '10s 45ms'],
      ['Blech<salami> r = [].brigade(x -> x);\nBote.sage((Zufall.zahl(1, 1000)));', null, null, null]
    ];
    for (const [q, s, t, aus] of faelle) {
      const r = P.run(q);
      gleich(r.exitCode, 0, 'Exit für ' + JSON.stringify(q));
      if (s !== null) gleich([r.schritte, r.zeitMs], [s, t], 'schritte/zeitMs für ' + JSON.stringify(q));
      if (aus !== null) gleich(r.ereignisse[0].text, aus, 'Ausgabe für ' + JSON.stringify(q));
    }
    // leeres Blech: kein Anschnitt, keine Zufallsziehung
    gleich(P.run('Blech<salami> r = [].brigade(x -> x);\nBote.sage((Zufall.zahl(1, 1000)));').ereignisse[0].text,
      P.run('Bote.sage((Zufall.zahl(1, 1000)));').ereignisse[0].text, 'leeres Blech zieht keine Saat');
    // D7: Summen-P0002 am Aufruf, schritte = tatsächliche Summe (> Limit + 1)
    const lim = P.run('Blech<salami> r = [1, 2, 3, 4].brigade(x -> x * x * x);', { schrittLimit: 15 });
    gleich([lim.exitCode, lim.schritte, lim.zeitMs], [3, 28, 13], 'Summen-P0002');
    // optionen.koeche wird ignoriert, kuechenChaos (Permutation der Stücke) ändert nichts
    const prog = fs.readFileSync(path.join(__dirname, 'faelle', 'kueche-determinismus.pizza'), 'utf8');
    const ref = P.run(prog);
    for (const opt of [{ koeche: 4 }, { kuechenChaos: 1 }, { kuechenChaos: 7 }, { kuechenChaos: 12345, koeche: 1 }]) {
      const r = P.run(prog, opt);
      gleich(JSON.stringify(r.ereignisse), JSON.stringify(ref.ereignisse), 'Ereignisse mit ' + JSON.stringify(opt));
    }
    for (const d of fs.readdirSync(path.join(__dirname, 'faelle')).filter(x => /^kueche-.*\.pizza$/.test(x))) {
      const q = fs.readFileSync(path.join(__dirname, 'faelle', d), 'utf8');
      const a = P.run(q, { kuechenChaos: 3 }), b = P.run(q);
      gleich(JSON.stringify(a.ereignisse), JSON.stringify(b.ereignisse), 'kuechenChaos bei ' + d);
    }
  });

  test('run() wirft nie, auch bei Unsinn', () => {
    for (const q of [null, undefined, '', '   ', '﻿Bote.sage((1));', 42]) {
      const r = P.run(q);
      ja(typeof r.exitCode === 'number', 'exitCode');
    }
  });

  for (const [name, fn] of tests) {
    if (!passt(name)) continue;
    try { fn(); ergebnis('api', name, null); }
    catch (e) { ergebnis('api', name, String(e && e.message || e)); }
  }
}

// ---------------------------------------------------------------------
// 3. Beispiele aus site/beispiele
// ---------------------------------------------------------------------
/**
 * scripts/beispiele.js an einem Mini-Baum (PROJEKTE §7.3): ein Eintrag im alten Format (wie ein später gemergtes neues Beispiel)
 * zieht byte-gleich um, ein zweiter Lauf ändert nichts, --pruefe meldet Waisen/Dateiliste/Titel; der Leser kennt nur `ordner` (PB5).
 */
function werkzeugTest() {
  const os = require('os');
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'pizza-beispiele-'));
  const schreib = (rel, inhalt) => { const p = path.join(basis, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, inhalt); };
  const gleich = (ist, soll, was) => { if (JSON.stringify(ist) !== JSON.stringify(soll)) throw new Error(was + ': ' + JSON.stringify(ist) + ' ≠ ' + JSON.stringify(soll)); };
  try {
    schreib('index.json', JSON.stringify({ teile: ['herd.json'] }));
    schreib('herd.json', JSON.stringify({ kategorie: 'Herd', beispiele: [
      { id: 'neu', titel: 'Neu', beschreibung: 'b', datei: 'herd/neu.pizza', erwartet: 'herd/neu.erwartet', ereignisse: 'herd/neu.ereignisse', herdErwartet: 'herd/neu.herd-erwartet', exitCode: 1, tier: 1, schlagworte: ['Herd'], herd: true, echtzeit: 5 },
    ] }));
    schreib('herd/neu.pizza', 'Bote.sage(("a"));\r\n');
    schreib('herd/neu.erwartet', 'a\n');
    schreib('herd/neu.ereignisse', '{"typ":"takt"}\n');
    schreib('herd/neu.herd-erwartet', '{"art":"schliesse"}\n');
    const vorher = BSP.pruefe({ basis });
    if (!vorher.some((z) => /altes Format/.test(z))) throw new Error('altes Format nicht gemeldet');
    gleich(BSP.leseBeispiele({ basis }).length, 0, 'Leser kennt kein altes Format');
    const r = BSP.umziehen({ basis });
    BSP.schreibe({ basis });
    gleich(r, { umgezogen: ['neu'] }, 'umziehen');
    gleich(BSP.pruefe({ basis }), [], 'pruefe nach dem Umzug');
    const lies = (rel) => fs.readFileSync(path.join(basis, ...rel.split('/')), 'utf8');
    gleich(lies('herd/neu/hauptgang.pizza'), 'Bote.sage(("a"));\r\n', 'Hauptdatei byte-gleich');
    gleich(lies('herd/neu/pruefung/herd-erwartet'), '{"art":"schliesse"}\n', 'herd-erwartet byte-gleich');
    gleich(lies('herd/neu/pruefung/exitcode'), '1\n', 'exitcode');
    gleich(JSON.parse(lies('herd/neu/pizza.json')), { pizza: 1, name: 'Neu', hauptdatei: 'hauptgang.pizza', beschreibung: 'b' }, 'pizza.json');
    const e = JSON.parse(lies('herd.json')).beispiele[0];
    gleich(Object.keys(e), ['id', 'titel', 'beschreibung', 'ordner', 'dateien', 'exitCode', 'tier', 'schlagworte', 'herd', 'echtzeit'], 'Manifest-Felder');
    gleich(e.dateien, ['pizza.json', 'hauptgang.pizza'], 'dateien');
    const manifest = lies('herd.json');
    gleich(BSP.umziehen({ basis }), { umgezogen: [] }, 'zweiter Lauf');
    BSP.schreibe({ basis });
    gleich(lies('herd.json'), manifest, 'zweiter Lauf ändert nichts');
    const b = BSP.leseBeispiele({ basis }).find((x) => x.id === 'neu');
    gleich([b.exitCode, b.eingabe, b.ereignisse, b.optionen], [1, null, [{ typ: 'takt' }], { echtzeit: 5 }], 'Leser');
    gleich(P.run(b.programm).ereignisse.filter((x) => x.typ === 'ausgabe').map((x) => x.text), ['a'], 'Lauf als Projekt');
    // Abweichungen
    schreib('herd/neu/notiz.txt', 'x');
    schreib('herd/streuner.pizza', 'x');
    const f = BSP.pruefe({ basis }).join('\n');
    for (const re of [/nicht genannt: notiz\.txt/, /herd\/streuner\.pizza gehört zu keinem Beispiel/]) if (!re.test(f)) throw new Error('pruefe meldet nicht ' + re + ':\n' + f);
  } finally { fs.rmSync(basis, { recursive: true, force: true }); }
}

function beispiele() {
  console.log(fett('\n▶ Beispiele (site/beispiele)'));
  gruppe('beispiele');
  // Manifeste ↔ Platte (scripts/beispiele.js --pruefe, PROJEKTE §7.2): Ordner, Dateiliste, pizza.json, pruefung/, Waisen
  if (passt('beispiele/manifeste')) {
    const f = BSP.pruefe();
    ergebnis('beispiele', 'beispiele/manifeste (scripts/beispiele.js --pruefe)', f.length ? f.join('\n') : null);
  }
  if (passt('beispiele/werkzeug')) {
    let f = null;
    try { werkzeugTest(); } catch (e) { f = e.message; }
    ergebnis('beispiele', 'beispiele/werkzeug (--umziehen idempotent, --pruefe findet Abweichungen)', f);
  }
  if (passt('beispiele/neon-verkehr')) {
    let f = null;
    try { neonVerkehrTest(); } catch (e) { f = e.message; }
    ergebnis('beispiele', 'beispiele/neon-verkehr (Auto erwischt den Boten am Tunnelmund: bleibt in der Welt, Motor geht aus, höchstens dreimal hupen)', f);
  }
  for (const p of require('./spielproben.js')) {
    const name = 'beispiele/probe ' + p.name;
    if (!passt(name)) continue;
    let f = null;
    try { p.pruefe(); } catch (e) { f = e.message; }
    ergebnis('beispiele', name, f);
  }
  const { teile } = BSP.leseManifeste();
  for (const t of teile) console.log(grau('  ' + t.teil + ' – ' + (t.manifest.kategorie || '?') + ' (' + (t.manifest.beispiele || []).length + ')'));
  for (const b of BSP.leseBeispiele()) {
    const name = b.name;
    if (!passt(name)) continue;
    if (!fs.existsSync(b.hauptdateiPfad)) { uebersprungen('beispiele', name, 'Hauptdatei fehlt: ' + b.hauptdateiUrl); continue; }
    const t0 = Date.now();
    let r;
    try {
      // das Projekt (genau die Manifest-Dateiliste, wie die Galerie)
      r = P.run(b.programm, Object.assign(b.laufOptionen(), laufFelder(b.optionen)));
    } catch (e) { ergebnis('beispiele', name, 'Testdateien/Lauf: ' + e.message); continue; }
    const probleme = [];
    if (r.exitCode !== b.exitCode) probleme.push('Exit-Code ' + r.exitCode + ', erwartet ' + b.exitCode + fehlerZusammenfassung(r));
    const ui = b.uiErwartet, herd = b.herdErwartet, klang = b.klangErwartet;
    if (ui !== null) { const u = uiVergleich(ui, r.ereignisse); if (u) probleme.push(u); }
    if (herd !== null) { const u = herdVergleich(herd, r.ereignisse); if (u) probleme.push(u); }
    if (klang !== null) { const u = klangVergleich(klang, r.ereignisse); if (u) probleme.push(u); }
    const soll = b.erwartet;
    if (soll !== null) {
      const ist = ausgabeText(r.ereignisse);
      if (norm(soll) !== norm(ist)) probleme.push('Ausgabe weicht ab:\n' + diff(soll, ist));
    } else gruppe('beispiele').notiz.push(name + ': erwartet fehlt');
    ergebnis('beispiele', name + grau(' (' + (Date.now() - t0) + ' ms)'), probleme.join('\n') || null);
  }
}

// Neon-Napoli (welt/verkehr.pizza): Der Bote sprintet am Tunnelmund vor den Lieferwagen und bleibt dort stehen – dasselbe Projekt mit
// anderem Startplatz, der Lieferwagen fährt gleich los. Früher schob ihn das Auto durch die Tunnelmauer und er fiel endlos.
function neonVerkehrTest() {
  const b = BSP.leseBeispiele().find((x) => x.id === 'neon-napoli');
  const { dateien, hauptdatei } = b.programm;
  const ersetze = (pfad, alt, neu) => {
    if (!dateien[pfad].includes(alt)) throw new Error(pfad + ': Textstelle fehlt: ' + alt);
    dateien[pfad] = dateien[pfad].replace(alt, () => neu);
  };
  ersetze('hauptgang.pizza', 'neu Spieler(1.5, 10, 20)', 'neu Spieler(3.6, -117.6, -90)');
  ersetze('hauptgang.pizza', 'Bote.sage(("Neon-Napoli: "', 'Auto wagen = AUTOS.stück(2);\nBote.sage((spieler.x + " " + spieler.bote.y() + " " + spieler.z + " " + wagen.z + " " + wagen.tempo + " " + wagen.motor.spielt()));\nBote.sage(("Neon-Napoli: "');
  ersetze('welt/verkehr.pizza', '-1, 4.6, 0.33, 240', '-1, 4.6, 0.33, 1');
  const takte = (n, tasten) => Array(n / 4).fill({ typ: 'takt', anzahl: 4, tasten });
  const lauf = P.run({ dateien, hauptdatei }, Object.assign({}, b.optionen, { maxSchritte: 1e9,
    uiEreignisse: [...takte(540, []), ...takte(20, ['Umschalt', 'W']), ...takte(1000, []), { typ: 'geschlossen' }] }));
  if (lauf.exitCode !== 0) throw new Error('Exit-Code ' + lauf.exitCode + fehlerZusammenfassung(lauf));
  const zeile = ausgabeText(lauf.ereignisse).split('\n')[0];
  const [x, y, z, autoZ, tempo, motor] = zeile.split(' ');
  if (!(Math.abs(x - 2) < 1 && y > 0.9 && y < 1.1 && z > -117.8 && z < -110)) throw new Error('Der Bote steht nicht mehr am Tunnelmund: ' + zeile);
  if (!(autoZ > -117.6 && Math.abs(tempo) < 0.05 && motor === 'nein')) throw new Error('Der Lieferwagen wartet nicht mit Motor aus: ' + zeile);
  const hupen = lauf.ereignisse.filter((e) => e.typ === 'klang' && e.art === 'setze' && e.reichweite === 45).length;
  if (hupen < 1 || hupen > 6) throw new Error('Hupen: ' + hupen + ' (zwei Autos auf der Spur, je höchstens dreimal)');
}

// ---------------------------------------------------------------------
// 4. Doku-Codeblöcke aus site/js/doku/*.js
// ---------------------------------------------------------------------
function doku() {
  console.log(fett('\n▶ Doku-Codeblöcke (site/js/doku)'));
  gruppe('doku');
  const dir = path.join(ROOT, 'site', 'js', 'doku');
  if (!fs.existsSync(dir)) { uebersprungen('doku', 'site/js/doku', 'Ordner fehlt'); return; }
  const dateien = fs.readdirSync(dir).filter(x => x.endsWith('.js')).sort();
  if (!dateien.length) { uebersprungen('doku', 'site/js/doku', 'keine Dateien'); return; }
  const sandbox = { console };
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const d of dateien) {
    try { vm.runInContext(fs.readFileSync(path.join(dir, d), 'utf8'), sandbox, { filename: d }); }
    catch (e) { ergebnis('doku', d, 'Datei lädt nicht: ' + e.message); }
  }
  const abschnitte = sandbox.PIZZA_DOKU || [];
  console.log(grau('  ' + abschnitte.length + ' Abschnitte aus ' + dateien.length + ' Dateien'));
  const ARTEN = new Set(['text', 'code', 'tabelle', 'hinweis', 'ausgabe', 'kurz', 'bild', 'details']);
  const pruefeBlock = (a, liste, pfad) => {
    liste.forEach((item, i) => {
      const name = (a.id || '?') + '#' + pfad + i;
      if (!item || typeof item !== 'object' || !ARTEN.has(item.art)) {
        if (passt(name)) ergebnis('doku', name, 'Unbekannte Inhaltsart: ' + JSON.stringify(item && item.art));
        return;
      }
      if (item.art === 'details') {
        if (!Array.isArray(item.inhalt)) { if (passt(name)) ergebnis('doku', name, 'details ohne inhalt-Array'); return; }
        pruefeBlock(a, item.inhalt, pfad + i + '.');
        return;
      }
      if (item.art === 'bild') {
        if (item.src && !/^(https?:|data:)/.test(item.src) && !fs.existsSync(path.join(ROOT, 'site', item.src))) gruppe('doku').notiz.push(name + ': Bild fehlt: ' + item.src);
        return;
      }
      if (item.art !== 'code' || !passt(name)) return;
      if (BSP.FREMDE_SPRACHEN.has(item.sprache)) { gruppe('doku').skip++; return; }
      // `code` = Text, `dateien` = Projekt (ARCHITEKTUR §4) – gemeinsamer Leser scripts/beispiele.js
      const programm = BSP.dokuProgramm(item), code = BSP.dokuText(item);
      if (item.dateien && item.code !== undefined) { ergebnis('doku', name, 'code und dateien zugleich'); return; }
      if (item.ausfuehrbar || item.nurTest) {
        const opt = {};
        if (Array.isArray(item.eingabe)) opt.eingabe = item.eingabe;
        if (Array.isArray(item.uiEreignisse)) opt.uiEreignisse = item.uiEreignisse;
        if (Array.isArray(item.stammtischEreignisse)) opt.stammtischEreignisse = item.stammtischEreignisse;
        Object.assign(opt, laufFelder(item));
        const r = P.run(programm, opt);
        const soll = typeof item.exitCode === 'number' ? item.exitCode : 0;
        let fehler = null;
        if (r.exitCode !== soll) fehler = 'Exit-Code ' + r.exitCode + ', erwartet ' + soll + fehlerZusammenfassung(r) + '\n' + grau(code.split('\n').map(z => '| ' + z).join('\n'));
        if (!fehler && Array.isArray(item.uiErwartet)) fehler = uiVergleich(item.uiErwartet, r.ereignisse);
        if (!fehler && Array.isArray(item.herdErwartet)) fehler = herdVergleich(item.herdErwartet, r.ereignisse);
        const naechstes = liste[i + 1];
        if (!fehler && naechstes && naechstes.art === 'ausgabe' && typeof naechstes.text === 'string') {
          // Das Hawaii-Panik-Banner darf der ausgabe-Block weglassen (ARCHITEKTUR §4) – dann ohne Panik vergleichen.
          const ohnePanik = r.ereignisse.filter(e => e.typ !== 'panik');
          if (norm(naechstes.text) !== norm(ausgabeText(r.ereignisse)) && norm(naechstes.text) !== norm(ausgabeText(ohnePanik))) gruppe('doku').notiz.push(name + ': folgender ausgabe-Block weicht von der echten Ausgabe ab (nur Hinweis)');
        }
        ergebnis('doku', name, fehler);
      } else {
        // nur parsen – bei `dateien` jede .pizza-Datei für sich
        const texte = typeof programm === 'string' ? [['', programm]] : Object.entries(programm.dateien).filter(([p]) => /\.pizza$/.test(p));
        let fehler = null;
        for (const [p, t] of texte) {
          const r = P.parse(t);
          if (!r.ok) { fehler = (p ? p + ': ' : '') + r.fehler.text + ' (Zeile ' + r.fehler.zeile + ', Spalte ' + r.fehler.spalte + ')\n' + grau(t.split('\n').map(z => '| ' + z).join('\n')); break; }
        }
        ergebnis('doku', name + grau(' (nur parse)'), fehler);
      }
    });
  };
  for (const a of abschnitte) pruefeBlock(a, a.inhalt || [], '');
  if (passt('doku/nachschlagewerk')) {
    const f = dokuNachschlagen(abschnitte);
    ergebnis('doku', 'doku/nachschlagewerk (Komponentenfelder, Fehlercodes, Steuerzeichen, Motornamen)', f.length ? f.join('\n') : null);
  }
}

// Nachschlagetabellen der Doku ↔ Quellen: jedes Feld aus schema.json steht mit Namen in der Zeile seiner Komponente, jeder Fehler- und
// Warnungscode des Interpreters in „Fehler- & Warnungscodes“, jeder Motor aus index.html in „Motoren“.
function dokuNachschlagen(abschnitte) {
  const fehler = [];
  const text = JSON.stringify(abschnitte);
  if (/\\u00[01][0-9a-f]|\\[bfrv]/.test(text.replace(/\\\\/g, ''))) fehler.push('Steuerzeichen im Doku-Text (Rückstrich nicht verdoppelt?)');
  const suche = (id) => abschnitte.find(a => a.id === id) || { inhalt: [] };
  const tabellen = (liste) => liste.flatMap(i => i.art === 'tabelle' ? [i] : i.art === 'details' ? tabellen(i.inhalt) : []);
  // Komponenten: „`tempoX`/`Y`/`Z`“ steht für tempoX, tempoY, tempoZ
  const zeilen = tabellen(suche('herd-komponenten').inhalt).filter(t => t.kopf[0] === 'Komponente').flatMap(t => t.zeilen);
  for (const k of JSON.parse(fs.readFileSync(path.join(ROOT, 'site', 'js', 'herd', 'schema.json'), 'utf8')).komponenten) {
    const felder = zeilen.filter(z => z[0].startsWith('`' + k.name + '`')).map(z => z[2].replace(/`(\w+)X`((?:\/`[YZ]`)+)/g, (m, n, r) => m + r.replace(/`([YZ])`/g, '`' + n + '$1`'))).join(' ');
    if (!felder) { fehler.push('Komponente fehlt in der Doku: ' + k.name); continue; }
    for (const f of k.felder || []) if (!felder.includes('`' + f.name + '`')) fehler.push('Feld fehlt in der Doku: ' + k.name + '.' + f.name);
  }
  const codes = new Set(), quellen = path.join(ROOT, 'site', 'js', 'pizza');
  for (const d of fs.readdirSync(quellen, { recursive: true })) {
    if (String(d).endsWith('.js')) for (const m of fs.readFileSync(path.join(quellen, String(d)), 'utf8').matchAll(/'([A-Z]0\d{3})'/g)) codes.add(m[1]);
  }
  const tabelle = JSON.stringify(suche('ref-codes'));
  for (const c of [...codes].sort()) if (!tabelle.includes('`' + c + '`')) fehler.push('Code fehlt in der Doku: ' + c);
  const motoren = /<select id="motor-wahl"[^]*?<\/select>/.exec(fs.readFileSync(path.join(ROOT, 'site', 'index.html'), 'utf8'))[0];
  const genannt = tabellen(suche('ref-motoren').inhalt).filter(t => t.kopf[0] === 'Motor').flatMap(t => t.zeilen.map(z => z[0]));
  const soll = [...motoren.matchAll(/<option[^>]*>([^<]*)</g)].map(m => m[1]);
  if (soll.join() !== genannt.join()) fehler.push('Motoren in der Doku: ' + genannt.join() + ', in index.html: ' + soll.join());
  return fehler;
}

// ---------------------------------------------------------------------
// 5. CLI (bin/pizza.js) – als eigener Prozess, ohne TTY (keine Farben)
// ---------------------------------------------------------------------
function cli() {
  console.log(fett('\n▶ CLI (bin/pizza.js)'));
  gruppe('cli');
  const { spawnSync } = require('child_process');
  const os = require('os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pizza-cli-'));
  const datei = (name, inhalt) => { const p = path.join(tmp, name); fs.writeFileSync(p, inhalt); return p; };
  const lauf = (args, stdin) => {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'pizza.js'), ...args],
      { input: stdin === undefined ? '' : stdin, encoding: 'utf8', env: Object.assign({}, process.env, { NO_COLOR: '1' }) });
    return { code: r.status, out: r.stdout.replace(/\r\n/g, '\n'), err: r.stderr.replace(/\r\n/g, '\n') };
  };
  const tests = [];
  const test = (name, fn) => tests.push([name, fn]);
  const gleich = (ist, soll, was) => {
    if (JSON.stringify(ist) !== JSON.stringify(soll)) throw new Error((was || 'Wert') + ': erwartet ' + JSON.stringify(soll) + ', bekam ' + JSON.stringify(ist));
  };
  const wuerfel = datei('wuerfel.pizza', 'Bote.sage((Zufall.zahl(1, 1000000) + " " + Zufall.zahl(1, 1000000)));\n');

  test('K-077/U-46: ohne --saat genau eine Zeile "Saat: N" auf stderr, N ∈ [0, 2^32)', () => {
    const r = lauf(['--kein-vorrat', wuerfel]);
    gleich(r.code, 0, 'Exit-Code');
    const m = /^Saat: (\d+)\n$/.exec(r.err);
    if (!m) throw new Error('stderr ist nicht exakt "Saat: N\\n": ' + JSON.stringify(r.err));
    const n = Number(m[1]);
    if (!(n >= 0 && n < 4294967296)) throw new Error('Saat außerhalb des Bereichs: ' + n);
    const nochmal = lauf(['--kein-vorrat', '--saat=' + n, wuerfel]);
    gleich(nochmal.out, r.out, 'gleiche Saat → gleiche Würfe');
    gleich(nochmal.err, '', 'mit --saat keine Saat-Zeile');
  });

  test('K-077: --saat=7 wirkt wie optionen.zufallsSaat = 7 (identisch zur Bibliothek)', () => {
    const r = lauf(['--kein-vorrat', '--saat=7', wuerfel]);
    const ref = P.run(fs.readFileSync(wuerfel, 'utf8'), { zufallsSaat: 7 }).ereignisse.find(e => e.typ === 'ausgabe').text + '\n';
    gleich(r.out, ref);
    const r2 = lauf(['--kein-vorrat', '--saat=-1', wuerfel]);
    const ref2 = P.run(fs.readFileSync(wuerfel, 'utf8'), { zufallsSaat: -1 }).ereignisse.find(e => e.typ === 'ausgabe').text + '\n';
    gleich(r2.out, ref2, 'negative Saat normalisiert');
    gleich(lauf(['--saat=2.5', wuerfel]).code, 2, '--saat ohne Ganzzahl → Exit 2');
  });

  test('K-083/U-45: Warnungen und Fehler als <text> (Zeile Z, Spalte S), Ananas ohne doppelte Zeile', () => {
    const p = datei('fehler.pizza', 'salami PiZZa = 1;\nsalami PizZa = 2;\nBote.sage(("vorher"));\nsalami x = 1 / 0;\n');
    const r = lauf(['--kein-vorrat', '--saat=1', p]);
    gleich(r.code, 1);
    gleich(r.out, 'vorher\n');
    gleich(r.err, "W0032: 'PiZZa' und 'PizZa' sind im selben Scope definiert. Selbst der Pizzaiolo verwechselt die beiden. (Zeile 2, Spalte 8)\n" +
      'Ungefangene Ananas – RechenAnanas: Durch null teilen? Das ergibt keine Stücke. (Zeile 4, Spalte 1)\n');
    const s = lauf(['--saat=1', datei('syntax.pizza', 'salami x = 1\nBote.sage((x));\n')]);
    gleich([s.code, s.err], [2, "PizzaFehler P0001: Erwartet ';' nach Anweisung, gefunden 'Bote' (Zeile 1, Spalte 13)\n"]);
    const l = lauf(['--saat=1', '--schritte=50', datei('limit.pizza', 'solange (ja) { }\n')]);
    gleich([l.code, l.err], [3, 'PizzaFehler P0002: Die Pizza ist noch im Ofen. (Schrittlimit erreicht – Endlosschleife?) (Zeile 1, Spalte 1)\n']);
    // vertipptes Limit wird gemeldet statt still durch das Standardlimit ersetzt (Text und Exit-Code wie pizza-host)
    for (const o of ['--schritte=abc', '--schritte=1_000', '--schritte=']) {
      const f = lauf(['--saat=1', o, p]);
      gleich([f.code, f.out, f.err], [2, '', 'Ungültiges Schrittlimit: ' + o + '\n'], o);
    }
  });

  test('-- beendet die Optionen: Rest unverändert an hauptgang(args), nur das erste -- zählt', () => {
    const p = datei('args.pizza', 'speisekarte klasse A {\n  speisekarte tiefkühl leer hauptgang(Blech<margherita> args) {\n    für (margherita a : args) { Bote.sage(("[" + a + "]")); }\n  }\n}\n');
    const r = lauf(['--kein-vorrat', '--saat=1', p, '--', '--mein-arg']);
    gleich([r.code, r.out, r.err], [0, '[--mein-arg]\n', '']);
    gleich(lauf(['--kein-vorrat', '--saat=1', p, '--', '--hilfe']).out, '[--hilfe]\n', '-- --hilfe zeigt keine Hilfe');
    gleich(lauf(['--kein-vorrat', '--saat=1', p, '--', '--x', '--', 'y']).out, '[--x]\n[--]\n[y]\n', 'späteres -- bleibt');
    gleich(lauf(['--kein-vorrat', '--saat=1', p, 'a', '--', 'b']).out, '[a]\n[--]\n[b]\n', '-- nach Programmargument bleibt');
    gleich(lauf(['--kein-vorrat', '--saat=1', '--', p, '--', '--info']).out, '[--]\n[--info]\n', '-- vor der Datei');
    gleich(lauf(['--kein-vorrat', '--saat=1', p, '--info']).out, '[--info]\n', 'nach der Datei keine Optionen');
    const v = lauf(['--version']);
    gleich([v.code, v.out], [0, 'pizza ' + P.version + '\n'], '--version');
    const h = lauf(['--hilfe']);
    if (!/datei\.pizza \[--\] \[args…\]/.test(h.out) || !/\n {2}-- {3}Ende der Optionen/.test(h.out)) throw new Error('--hilfe dokumentiert -- nicht: ' + h.out);
  });

  test('Eingabe: stdin und --eingabe, Exit-Code, --ast', () => {
    const p = datei('ein.pizza', 'margherita n = Bestellannahme.frage(("Name? "));\nBote.sage(("Ciao " + n));\n');
    gleich(lauf(['--saat=1', p], 'Luigi\n').out, 'Name? Ciao Luigi\n');
    const e = datei('ein.eingabe', 'Mario\n');
    gleich(lauf(['--saat=1', '--eingabe', e, p]).out, 'Name? Ciao Mario\n');
    const a = lauf(['--ast', p]);
    gleich([a.code, JSON.parse(a.out).k], [0, 'Programm']);
  });

  test('Vorrat: --vorrat=ordner speichert atomar als JSON v1 und lädt beim nächsten Lauf; --kein-vorrat → W0101', () => {
    const ordner = path.join(tmp, 'vorrat');
    const p = datei('vorrat.pizza', 'Vorratskammer v = neu Vorratskammer("cli-test");\nsalami n = v.hole("n", 0) + 1;\nv.lege("n", n);\nBote.sage((n));\n');
    gleich(lauf(['--saat=1', '--vorrat=' + ordner, p]).out, '1\n');
    gleich(lauf(['--saat=1', '--vorrat=' + ordner, p]).out, '2\n');
    gleich(JSON.parse(fs.readFileSync(path.join(ordner, 'cli-test.json'), 'utf8')), { v: 1, name: 'cli-test', eintraege: [['n', 2]] });
    gleich(fs.readdirSync(ordner), ['cli-test.json'], 'keine Temp-Dateien');
    const k = lauf(['--saat=1', '--kein-vorrat', p]);
    gleich([k.out, k.err], ['1\n', 'W0101: Keine Vorratskammer verfügbar – Zustand wird nicht gespeichert. (Zeile 1, Spalte 19)\n']);
  });

  test('Vorrat löschen: --vorrat-loeschen <name> / --vorrat-loeschen-alle ohne Programm, feste Texte, ungültiger Name → Exit 2', () => {
    const ordner = path.join(tmp, 'loeschen');
    const p = datei('kammern.pizza', 'neu Vorratskammer("alle").lege("x", 0);\nneu Vorratskammer("eins").lege("a", 1);\nneu Vorratskammer("zwei").lege("b", 2);\n');
    gleich(lauf(['--saat=1', '--vorrat=' + ordner, p]).code, 0);
    fs.writeFileSync(path.join(ordner, 'notiz.txt'), 'bleibt');
    gleich(fs.readdirSync(ordner).sort(), ['alle.json', 'eins.json', 'notiz.txt', 'zwei.json']);
    const r1 = lauf(['--vorrat=' + ordner, '--vorrat-loeschen', 'eins']);
    gleich([r1.code, r1.out, r1.err], [0, "Vorrat 'eins' gelöscht.\n", '']);
    const r2 = lauf(['--vorrat=' + ordner, '--vorrat-loeschen=eins']);
    gleich([r2.code, r2.out], [0, "Vorrat 'eins' gibt es nicht.\n"]);
    const r3 = lauf(['--vorrat=' + ordner, '--vorrat-loeschen', 'Groß Name']);
    gleich([r3.code, r3.out, r3.err], [2, '', "Ungültiger Kammername 'Groß Name' (erlaubt: a–z, 0–9, '-', 1–40 Zeichen, mit Namensraum 'raum/name').\n"]);
    const ra = lauf(['--vorrat=' + ordner, '--vorrat-loeschen', 'alle']);
    gleich([ra.code, ra.out], [0, "Vorrat 'alle' gelöscht.\n"], 'Kammer namens alle einzeln');
    gleich(fs.readdirSync(ordner).sort(), ['notiz.txt', 'zwei.json']);
    const r4 = lauf(['--vorrat=' + ordner, '--vorrat-loeschen-alle']);
    gleich([r4.code, r4.out], [0, 'Alle Vorräte gelöscht.\n']);
    gleich(fs.readdirSync(ordner), ['notiz.txt'], 'nur Kammer-Dateien gelöscht');
    gleich(lauf(['--vorrat=' + path.join(tmp, 'gibtsnicht'), '--vorrat-loeschen-alle']).out, 'Alle Vorräte gelöscht.\n');
    gleich(lauf(['--vorrat-loeschen']).code, 2, 'ohne Namen');
  });

  test('Vorrat mit Namensraum (K-106): <ordner>/<raum>/<name>.json, Kennung im JSON, --vorrat-loeschen raum/name, -alle räumt Raum-Ordner, ungültige Kennung → Exit 2', () => {
    const ordner = path.join(tmp, 'raum');
    const p = datei('raum.pizza', 'Vorratskammer v = neu Vorratskammer("stand", namensraum: "spiel");\nsalami n = v.hole("n", 0) + 1;\nv.lege("n", n);\nneu Vorratskammer("stand").lege("n", 0);\nBote.sage((n + " " + v));\n');
    gleich(lauf(['--saat=1', '--vorrat=' + ordner, p]).out, '1 Vorratskammer(spiel/stand)\n');
    gleich(lauf(['--saat=1', '--vorrat=' + ordner, p]).out, '2 Vorratskammer(spiel/stand)\n');
    gleich(JSON.parse(fs.readFileSync(path.join(ordner, 'spiel', 'stand.json'), 'utf8')), { v: 1, name: 'spiel/stand', eintraege: [['n', 2]] });
    gleich(fs.readdirSync(ordner).sort(), ['spiel', 'stand.json']);
    gleich(fs.readdirSync(path.join(ordner, 'spiel')), ['stand.json'], 'keine Temp-Dateien im Raum-Ordner');
    const r1 = lauf(['--vorrat=' + ordner, '--vorrat-loeschen', 'spiel/stand']);
    gleich([r1.code, r1.out, r1.err], [0, "Vorrat 'spiel/stand' gelöscht.\n", '']);
    gleich(lauf(['--vorrat=' + ordner, '--vorrat-loeschen=spiel/stand']).out, "Vorrat 'spiel/stand' gibt es nicht.\n");
    fs.writeFileSync(path.join(tmp, 'x.json'), '{}');  // liegt eine Ebene über dem Vorratsordner – darf nie erreicht werden
    for (const k of ['../x', 'a/b/c', 'spiel/', '/stand', 'Groß/stand']) {
      const r = lauf(['--vorrat=' + ordner, '--vorrat-loeschen', k]);
      gleich([r.code, r.out, r.err], [2, '', "Ungültiger Kammername '" + k + "' (erlaubt: a–z, 0–9, '-', 1–40 Zeichen, mit Namensraum 'raum/name').\n"], k);
    }
    gleich(fs.existsSync(path.join(tmp, 'x.json')), true, 'kein Pfad aus ungeprüftem Text (../x bleibt unangetastet)');
    gleich(lauf(['--saat=1', '--vorrat=' + ordner, p]).out, '1 Vorratskammer(spiel/stand)\n', 'nach dem Löschen wieder bei 1');
    fs.mkdirSync(path.join(ordner, 'Fremd'));
    fs.writeFileSync(path.join(ordner, 'Fremd', 'a.json'), '{}');
    fs.writeFileSync(path.join(ordner, 'spiel', 'notiz.txt'), 'bleibt');
    fs.mkdirSync(path.join(ordner, 'anderes'));
    fs.writeFileSync(path.join(ordner, 'anderes', 'k.json'), '{}');
    const ra = lauf(['--vorrat=' + ordner, '--vorrat-loeschen-alle']);
    gleich([ra.code, ra.out], [0, 'Alle Vorräte gelöscht.\n']);
    gleich(fs.readdirSync(ordner).sort(), ['Fremd', 'spiel'], 'leerer Raum-Ordner entfernt, fremder Ordner und nicht leerer Raum bleiben');
    gleich(fs.readdirSync(path.join(ordner, 'spiel')), ['notiz.txt']);
    gleich(fs.readdirSync(path.join(ordner, 'Fremd')), ['a.json'], 'ungültiger Raumname wird nicht angefasst');
  });

  test('Vorrat lesen (HOST-ABI, tests/vorrat): lesbare Dateien bleiben erhalten, unlesbare → Hinweis, leer, beim Speichern nach <name>.json.kaputt', () => {
    const p = datei('stand.pizza', 'Vorratskammer v = neu Vorratskammer("stand");\nBote.sage((v.schlüssel()));\nv.lege("neu", 1);\nv.lege("neu", 2);\n');
    const nurLesen = datei('nurlesen.pizza', 'Bote.sage(((neu Vorratskammer("stand")).länge()));\n');
    const hinweis = "Hinweis: Vorratskammer 'stand' ist nicht lesbar und gilt als leer (beim Speichern bleibt die alte Datei als stand.json.kaputt erhalten).\n";
    for (const art of ['lesbar', 'unlesbar']) for (const f of fs.readdirSync(path.join(ROOT, 'tests', 'vorrat', art))) {
      const ordner = path.join(tmp, 'lesen-' + art + '-' + f), ziel = path.join(ordner, 'stand.json');
      const bytes = fs.readFileSync(path.join(ROOT, 'tests', 'vorrat', art, f));
      fs.mkdirSync(ordner);
      fs.writeFileSync(ziel, bytes);
      const l = lauf(['--saat=1', '--vorrat=' + ordner, nurLesen]);
      gleich([l.code, l.out, l.err], art === 'lesbar' ? [0, '1\n', ''] : [0, '0\n', hinweis], f + ' nur lesen');
      gleich([fs.readdirSync(ordner), fs.readFileSync(ziel).equals(bytes)], [['stand.json'], true], f + ': Lesen ändert nichts');
      const r = lauf(['--saat=1', '--vorrat=' + ordner, p]);
      gleich([r.code, r.out, r.err], art === 'lesbar' ? [0, '[alt]\n', ''] : [0, '[]\n', hinweis], f);
      gleich(JSON.parse(fs.readFileSync(ziel, 'utf8')).eintraege, art === 'lesbar' ? [['alt', 1], ['neu', 2]] : [['neu', 2]], f);
      gleich(fs.readdirSync(ordner), art === 'lesbar' ? ['stand.json'] : ['stand.json', 'stand.json.kaputt'], f);
      if (art === 'unlesbar') {
        gleich(fs.readFileSync(ziel + '.kaputt').equals(bytes), true, f + ': alter Stand gesichert');
        gleich(lauf(['--vorrat=' + ordner, '--vorrat-loeschen', 'stand']).code, 0);
        gleich(fs.readdirSync(ordner), [], f + ': Löschen nimmt die gesicherte Datei mit');
      }
    }
  });

  test('Vorrat: Speicherort nicht beschreibbar → W0101 und Weiterlaufen im Speicher (HOST-ABI); ohne Vorratskammer kein Ordner', () => {
    const p = datei('unbeschreibbar.pizza', 'Vorratskammer v = neu Vorratskammer("stand");\nv.lege("neu", 1);\nBote.sage((v.schlüssel()));\n');
    const r = lauf(['--saat=1', '--vorrat=' + path.join(datei('sperre', ''), 'x'), p]);
    gleich([r.code, r.out, r.err], [0, '[neu]\n', 'W0101: Keine Vorratskammer verfügbar – Zustand wird nicht gespeichert. (Zeile 1, Spalte 19)\n']);
    const ordner = path.join(tmp, 'unbenutzt');
    gleich(lauf(['--saat=1', '--vorrat=' + ordner, wuerfel]).code, 0);
    gleich(fs.existsSync(ordner), false, 'Programm ohne Vorratskammer legt keinen Ordner an');
  });

  test('Vorrat löschen: nicht löschbare Kammern werden gemeldet, Exit 1 (kein „Alle Vorräte gelöscht.“)', () => {
    const ordner = path.join(tmp, 'unloeschbar');
    fs.mkdirSync(path.join(ordner, 'raum', 'b.json'), { recursive: true });   // Ordner statt Datei: unlink scheitert überall
    fs.mkdirSync(path.join(ordner, 'a.json'));
    fs.writeFileSync(path.join(ordner, 'weg.json'), '{}');
    fs.writeFileSync(path.join(ordner, 'weg.json.kaputt'), '{');
    const r = lauf(['--vorrat=' + ordner, '--vorrat-loeschen-alle']);
    gleich([r.code, r.out, r.err], [1, '', "Vorrat 'a' konnte nicht gelöscht werden.\nVorrat 'raum/b' konnte nicht gelöscht werden.\n"]);
    gleich(fs.readdirSync(ordner).sort(), ['a.json', 'raum'], 'der Rest ist weg');
    const d = datei('kein-ordner', '');
    const k = lauf(['--vorrat=' + d, '--vorrat-loeschen-alle']);
    gleich([k.code, k.out, k.err], [1, '', "Vorratsordner '" + d + "' ist nicht lesbar.\n"]);
  });

  test('--koeche=N (K-100): angenommen und geprüft wie pizza-host; --info zeigt „Köche: 1“ nur bei Programmen mit brigade', () => {
    const mit = datei('mitbrigade.pizza', 'Bote.sage(([1, 2].brigade(x -> x)));\n');
    const ohne = datei('ohnebrigade.pizza', '// .brigade nur im Kommentar\nBote.sage(("brigade"));\n');
    for (const n of ['auto', '1', '4', '64']) gleich([lauf(['--saat=1', '--koeche=' + n, mit]).out], ['[1, 2]\n'], n);
    for (const n of ['0', '65', '', 'viele', '1.5', '-1']) {
      const r = lauf(['--koeche=' + n, mit]);
      gleich([r.code, r.out, r.err], [2, '', '--koeche braucht auto oder eine Zahl von 1 bis 64.\n'], n);
    }
    const i = lauf(['--saat=1', '--koeche=4', '--info', mit]);
    if (!/^— Exit-Code 0 · \d+ Schritte · Uhr \d+ ms · Köche: 1\n$/.test(i.err)) throw new Error('--info: ' + i.err);
    if (/Köche/.test(lauf(['--saat=1', '--info', ohne]).err)) throw new Error('--info ohne brigade nennt Köche');
    if (!/--koeche=N/.test(lauf(['--hilfe']).out)) throw new Error('--hilfe nennt --koeche nicht');
  });

  test('Geschlossene Ausgabe (| head) endet still mit dem Exit-Code des Programms; volle Platte → eine Zeile, Exit 1', () => {
    if (process.platform === 'win32') return;
    const p = datei('viel.pizza', 'für (stück i = 0; i < 20000; i++) { Bote.sage(("Zeile " + i)); }\nwirf neu LaufzeitAnanas("Ende");\n');
    const sh = (befehl) => spawnSync('bash', ['-c', befehl, 'bash', process.execPath, path.join(ROOT, 'bin', 'pizza.js'), p], { encoding: 'utf8', env: Object.assign({}, process.env, { NO_COLOR: '1' }) });
    if (sh('true').status !== 0) return;   // kein bash (Alpine-Image)
    const r = sh('"$1" "$2" --kein-vorrat --saat=1 "$3" | head -1; echo "Exit ${PIPESTATUS[0]}"');
    gleich([r.stdout, r.stderr], ['Zeile 0\nExit 1\n', 'Ungefangene Ananas – LaufzeitAnanas: Ende (Zeile 2, Spalte 1)\n']);
    if (!fs.existsSync('/dev/full')) return;
    const v = sh('"$1" "$2" --kein-vorrat --saat=1 --schritte=100 "$3" > /dev/full');
    gleich([v.status, /^Ausgabe nicht möglich \(ENOSPC\)\.$/m.test(v.stderr), /node:|at /.test(v.stderr)], [1, true, false], '/dev/full: ' + v.stderr);
  });

  test('Projekte: Verknüpfungen gelten wie ihr Ziel; ohne Ziel oder im Kreis → Hinweis', () => {
    const wurzel = path.join(tmp, 'links');
    fs.mkdirSync(path.join(wurzel, 'echt'), { recursive: true });
    const echt = path.join(tmp, 'echt-ausserhalb');
    fs.mkdirSync(echt);
    fs.writeFileSync(path.join(echt, 'karte.pizza'), 'salami ZAHL = 7;\n');
    fs.writeFileSync(path.join(echt, 'haupt.pizza'), 'bestellt "welt/karte.pizza";\nBote.sage((ZAHL));\n');
    try {
      fs.symlinkSync(echt, path.join(wurzel, 'welt'), 'junction');
      fs.symlinkSync(wurzel, path.join(wurzel, 'echt', 'kreis'), 'junction');
      fs.symlinkSync(path.join(echt, 'haupt.pizza'), path.join(wurzel, 'hauptgang.pizza'));
      fs.symlinkSync(path.join(tmp, 'gibtsnicht'), path.join(wurzel, 'leer.pizza'));
    } catch (e) { if (e.code === 'EPERM') return; throw e; }   // Windows ohne Entwicklermodus
    for (const mitJson of [false, true]) {
      if (mitJson) fs.writeFileSync(path.join(wurzel, 'pizza.json'), '\ufeff{"pizza":1}');   // BOM erlaubt (SPEC §2.1)
      const r = lauf(['--kein-vorrat', '--saat=1', path.join(wurzel, 'hauptgang.pizza')]);
      gleich([r.code, r.out, r.err], [0, '7\n', !mitJson ? '' : 'Hinweis: echt/kreis/ wird ignoriert (Verknüpfung im Kreis).\nHinweis: leer.pizza wird ignoriert (Verknüpfung ohne Ziel).\n']);
    }
  });

  test('Projekte (PA1): Ordner, pizza.json, Datei mit bestellt; Orte mit Datei (SPEC §2.6)', () => {
    const wurzel = path.join(tmp, 'teigball');
    const schreibe = (rel, text) => { const p = path.join(wurzel, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); return p; };
    schreibe('pizza.json', '{ "pizza": 1, "args": ["Gina"] }');
    const haupt = schreibe('hauptgang.pizza', 'bestellt "welt/ofen.pizza";\r\nspeisekarte klasse S {\r\n  speisekarte tiefkühl leer hauptgang(Blech<margherita> args) { Bote.sage(("Hallo " + args.verbinde(","))); heize(); }\r\n}\r\n');
    schreibe('welt/ofen.pizza', 'leer heize() {\n  salami q = 1; salami Q = 2;\n  wirf neu LaufzeitAnanas("heiß");\n}\n');
    schreibe('pruefung/erwartet', 'gehört nicht zum Programm');
    schreibe('notiz.docx', 'fremde Dateiart');
    schreibe('README.md', 'Großbuchstaben: kein Projektpfad');
    schreibe('.vscode/settings.json', '{}');
    const r = lauf(['--kein-vorrat', '--saat=1', wurzel]);
    gleich([r.code, r.out], [1, 'Hallo Gina\n']);
    gleich(r.err, 'Hinweis: README.md wird ignoriert (kein gültiger Projektpfad: nur a–z, 0–9, -, _, . und /).\n' +
      'Hinweis: notiz.docx wird ignoriert (Projektdateien: .pizza, .png, .jpg, .glb, .gltf, .bin, .wav, .flac, .ogg, .txt, .json, .csv, .md).\n' +
      "W0032: 'q' und 'Q' sind im selben Scope definiert. Selbst der Pizzaiolo verwechselt die beiden. (welt/ofen.pizza, Zeile 2, Spalte 24)\n" +
      'Ungefangene Ananas – LaufzeitAnanas: heiß (welt/ofen.pizza, Zeile 3, Spalte 3)\n');
    gleich(lauf(['--kein-vorrat', '--saat=1', path.join(wurzel, 'pizza.json'), 'Toni']).out, 'Hallo Toni\n', 'pizza.json als Ziel, übergebene Argumente haben Vorrang');
    gleich(lauf(['--kein-vorrat', '--saat=1', haupt]).out, 'Hallo Gina\n', 'Datei im Projekt → Wurzel mit pizza.json');
    const a = lauf(['--ast', wurzel]);
    gleich([a.code, JSON.parse(a.out).ladeliste], [0, ['welt/ofen.pizza', 'hauptgang.pizza']], '--ast mit Ladeliste');
    // ohne pizza.json: nur die Datei und die per bestellt erreichten Dateien
    const lose = path.join(tmp, 'lose');
    fs.mkdirSync(path.join(lose, 'teile'), { recursive: true });
    fs.writeFileSync(path.join(lose, 'start.pizza'), 'bestellt "teile/zahl.pizza";\nBote.sage((ZAHL));\nwirf neu LaufzeitAnanas("Ende");\n');
    fs.writeFileSync(path.join(lose, 'teile', 'zahl.pizza'), 'salami ZAHL = 42;\n');
    fs.writeFileSync(path.join(lose, 'kaputt.pizza'), 'das ist { kein Programm');
    const l = lauf(['--kein-vorrat', '--saat=1', path.join(lose, 'start.pizza')]);
    gleich([l.code, l.out, l.err], [1, '42\n', 'Ungefangene Ananas – LaufzeitAnanas: Ende (start.pizza, Zeile 3, Spalte 1)\n']);
    fs.writeFileSync(path.join(lose, 'pizza.json'), '{ pizza: 1');
    const j = lauf(['--kein-vorrat', '--saat=1', lose]);
    gleich([j.code, j.err], [2, 'PizzaFehler P0015: pizza.json ist ungültig: kein gültiges JSON. (pizza.json)\n']);
    fs.writeFileSync(path.join(lose, 'pizza.json'), '{ "pizza": 1, "hauptdatei": "start.pizza", "android": { "symbol": "symbol.png" } }');
    const s = lauf(['--kein-vorrat', '--saat=1', lose]);
    gleich([s.code, s.err], [2, 'PizzaFehler P0015: pizza.json ist ungültig: "android.symbol" nennt eine Datei, die es im Projekt nicht gibt. (pizza.json)\n']);
    fs.writeFileSync(path.join(lose, 'symbol.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
    gleich(lauf(['--kein-vorrat', '--saat=1', lose]).out, '42\n', 'mit Symbol');
  });

  test('Projekte (PD2): Ordner mit Bildern – Vorbacker im Prozess, Bildchen.laden und Kiste, Bildfehler mit Pfad', () => {
    const wurzel = path.join(tmp, 'bilder');
    fs.mkdirSync(path.join(wurzel, 'bilder'), { recursive: true });
    fs.mkdirSync(path.join(wurzel, 'daten'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'tests', 'faelle', 'projekt-bilder', 'bilder', 'kachel.png'), path.join(wurzel, 'bilder', 'a.png'));
    fs.writeFileSync(path.join(wurzel, 'bilder', 'kaputt.png'), 'kein Bild');
    fs.writeFileSync(path.join(wurzel, 'daten', 'gruss.txt'), 'Hallo\r\nWelt\r\n');
    fs.writeFileSync(path.join(wurzel, 'hauptgang.pizza'), 'Herd herd = neu Herd();\nBote.sage((Bildchen.laden("bilder/a.png") + " " + Kiste.liste()));\n' +
      'Bote.sage((Kiste.zeilen("daten/gruss.txt")));\nBildchen.laden("bilder/kaputt.png");\n');
    const r = lauf(['--kein-vorrat', '--saat=1', wurzel]);
    gleich([r.code, r.out, r.err], [1, 'Bildchen(5×3) [bilder/a.png, bilder/kaputt.png, daten/gruss.txt, hauptgang.pizza]\n[Hallo, Welt]\n',
      'Ungefangene Ananas – LaufzeitAnanas: bilder/kaputt.png ist kein lesbares Bild (PNG oder JPEG). (Zeile 4, Spalte 1)\n']);
  });

  // ---- Werkzeuge: Ein Testlauf, der nichts prüft oder zu viel löscht, darf nicht grün sein
  const node = (args, opt) => {
    const r = spawnSync(process.execPath, args, Object.assign({ encoding: 'utf8', env: Object.assign({}, process.env, { NO_COLOR: '1' }, opt && opt.env) }));
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  // Kleines Wegwerf-Projekt mit einem Skript aus scripts/ – ROOT der Skripte ist der Ordner darüber
  const probeProjekt = (name, skript, dateien) => {
    const wurzel = path.join(tmp, name);
    const inhalt = Object.assign({ ['scripts/' + skript]: fs.readFileSync(path.join(ROOT, 'scripts', skript)) }, dateien);
    for (const [rel, text] of Object.entries(inhalt)) {
      fs.mkdirSync(path.dirname(path.join(wurzel, rel)), { recursive: true });
      fs.writeFileSync(path.join(wurzel, rel), text);
    }
    return wurzel;
  };

  test('scripts/coverage.js: --aus löscht nie das Projekt oder fremde Dateien', () => {
    const wurzel = probeProjekt('coverage-probe', 'coverage.js', { 'package.json': '{}', 'tests/run-tests.js': 'console.log("lief");', 'site/notiz.txt': 'bleibt', 'site/lcov.info': 'alt' });
    for (const aus of ['', '.', './', '..', wurzel, path.dirname(wurzel), path.parse(wurzel).root]) {
      const r = node([path.join(wurzel, 'scripts', 'coverage.js'), '--aus=' + aus, 'interpreter']);
      gleich([r.code, /^--aus braucht einen eigenen Ordner/.test(r.err)], [2, true], '--aus=' + aus + ': ' + r.err);
      gleich(fs.readFileSync(path.join(wurzel, 'site', 'lcov.info'), 'utf8'), 'alt', '--aus=' + aus);
    }
    node([path.join(wurzel, 'scripts', 'coverage.js'), '--aus=site', 'interpreter']);
    gleich(fs.readFileSync(path.join(wurzel, 'site', 'notiz.txt'), 'utf8'), 'bleibt', 'fremde Datei im Ausgabeordner');
    gleich(fs.existsSync(path.join(wurzel, 'site', '.lauf')), false, 'Hilfsordner aufgeräumt');
  });

  test('scripts/test-alles.js: Theke und Herd laufen mit, Übersprungenes steht in der Schlusszeile', () => {
    const wurzel = probeProjekt('alles-probe', 'test-alles.js', {
      'package.json': '{ "scripts": { "test": "node -e 0" } }', 'tests/theke/node_modules/da': '',
      'tests/theke/package.json': '{ "scripts": { "test": "node -e \\"process.exit(+(process.env.PROBE_ROT || 0))\\"" } }',
    });
    const alles = (rot) => node([path.join(wurzel, 'scripts', 'test-alles.js')], { env: { PROBE_ROT: rot } });
    const g = alles('0');
    gleich([g.code, /^ {2}theke +ok/m.test(g.out), g.out.trim().split('\n').pop()], [0, true, '✓ Gegessen – ohne: pruefstand, wasm, differenz, fuzz, ui, herd, host, e2e.'], g.out);
    const r = alles('1');
    gleich([r.code, /^ {2}theke +FEHLGESCHLAGEN/m.test(r.out)], [1, true], r.out);
  });

  test('Prüfstand: Interpreter lädt nicht oder kein Fall passt → Exit 1; Köche-Gegenprobe auch für Projekte', () => {
    const lauf = (args, interpreter) => node([path.join(ROOT, 'pruefstand', 'run.js'), ...args], { env: interpreter ? { PRUEFSTAND_INTERPRETER: interpreter } : {} });
    for (const [name, code, grund] of [['wirft', 'throw new Error("kaputt");', 'Interpreter lädt nicht: kaputt'], ['leer', 'module.exports = {};', 'Interpreter exportiert keine run/parse-Funktion']]) {
      const r = lauf(['A'], datei('interpreter-' + name + '.js', code));
      gleich([r.code, r.out.includes('Teil A: nicht gelaufen – ' + grund)], [1, true], name + ': ' + r.out);
    }
    const r = lauf(['A', 'diesen-fall-gibt-es-nicht']);
    gleich([r.code, r.out.includes('Kein Fall passt zu')], [1, true], r.out);
    // Interpreter, dessen Schritte von koeche abhängen: Die Gegenprobe muss es im Projekt kuechenbrigade merken
    const falsch = datei('interpreter-koeche.js', 'const P = require(' + JSON.stringify(path.join(ROOT, 'site', 'js', 'pizza.js')) + ');\n' +
      'module.exports = Object.assign({}, P, { run(q, o) { const r = P.run(q, o); if (o && o.koeche === 4) r.schritte++; return r; } });\n');
    const k = lauf(['A', 'kuechenbrigade'], falsch);
    gleich([k.code, k.out.includes('Köche-Variante')], [1, true], k.out);
  });

  test('Differenztests: unbekannter oder fehlender Motor in PIZZA_MOTOREN und kaputtes pizzaiolo.js → Exit 1', () => {
    const run = path.join(ROOT, 'tests', 'differenz', 'run.js');
    const u = node([run, 'korpus', '--filter', 'gibtsnicht'], { env: { PIZZA_MOTOREN: 'interpreter-chaos,quatsch' } });
    gleich([u.code, /unbekannter Motor quatsch/.test(u.err)], [1, true], u.err);
    const h = node([run, 'korpus', '--filter', 'gibtsnicht'], { env: { PIZZA_MOTOREN: 'host', PIZZA_HOST: path.join(tmp, 'kein-host') } });
    gleich([h.code, /Motor host ist nicht verfügbar/.test(h.err)], [1, true], h.err);
    const wurzel = path.join(tmp, 'differenz-probe');
    for (const d of ['tests/differenz', 'scripts']) fs.cpSync(path.join(ROOT, d), path.join(wurzel, d), { recursive: true });
    fs.mkdirSync(path.join(wurzel, 'site', 'js'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'site', 'js', 'pizza.js'), path.join(wurzel, 'site', 'js', 'pizza.js'));
    const probe = () => node([path.join(wurzel, 'tests', 'differenz', 'run.js'), 'korpus', '--filter', 'gibtsnicht'], { env: { PIZZA_MOTOREN: '' } });
    gleich(probe().code, 0, 'fehlender Compiler wird weiter übersprungen');
    fs.writeFileSync(path.join(wurzel, 'site', 'js', 'pizzaiolo.js'), 'throw new Error("kaputt");');
    const p = probe();
    gleich([p.code, /pizzaiolo\.js lädt nicht: kaputt/.test(p.err)], [1, true], p.err);
  });

  for (const [name, fn] of tests) {
    if (!passt(name)) continue;
    try { fn(); ergebnis('cli', name, null); }
    catch (e) { ergebnis('cli', name, String(e && e.message || e)); }
  }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* egal */ }
}

// ---------------------------------------------------------------------
const t0 = Date.now();
if (!nurGruppe || nurGruppe === 'faelle') faelle();
if (!nurGruppe || nurGruppe === 'api') api();
if (!nurGruppe || nurGruppe === 'beispiele') beispiele();
if (!nurGruppe || nurGruppe === 'doku') doku();
if (!nurGruppe || nurGruppe === 'cli') cli();
if (!nurGruppe || nurGruppe === 'durchreiche') durchreiche();
if (!nurGruppe || nurGruppe === 'stammtisch') stammtischWuerfel();

console.log(fett('\n═══ Zusammenfassung ═══'));
for (const [g, s] of Object.entries(stat)) {
  const zeile = '  ' + g.padEnd(10) + gruen(String(s.ok).padStart(4) + ' ok') + '  ' + (s.fehl ? rot(String(s.fehl).padStart(3) + ' fehlgeschlagen') : grau('  0 fehlgeschlagen')) + '  ' + grau(s.skip + ' übersprungen');
  console.log(zeile);
  for (const n of s.notiz) console.log(gelb('    Hinweis: ') + n);
}
console.log(grau('  Dauer: ' + (Date.now() - t0) + ' ms'));
if (gesamtFehl) { console.log(rot(fett('\n✗ ' + gesamtFehl + ' Test(s) fehlgeschlagen.'))); process.exitCode = 1; }
else console.log(gruen(fett('\n✓ Alles gegessen.')));

// ---------------------------------------------------------------------
// Teilen-Dienst Durchreiche (PROJEKTE.md §4.9): `node --test durchreiche/test/*.test.mjs` als eigene Gruppe.
// Stammtisch-Würfeltest (SPEC §19): pizza-Programme am echten Dienst, mit Abbrüchen und Neustarts (tests/stammtisch/run.mjs).
function stammtischWuerfel() {
  const g = 'stammtisch';
  gruppe(g);
  if (namensFilter) return;
  const { spawnSync } = require('child_process');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tests', 'stammtisch', 'run.mjs'), '150'], { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 300000 });
  ergebnis(g, 'gewürfelte Runden', r.status === 0 ? null : String(r.stdout || '').slice(0, 4000) + String(r.stderr || '').slice(-2000));
}

function durchreiche() {
  const g = 'durchreiche';
  gruppe(g);
  const ordner = path.join(ROOT, 'durchreiche', 'test');
  if (!fs.existsSync(ordner)) return;
  if (Number(process.versions.node.split('.')[0]) < 22) {
    gruppe(g).skip++;
    gruppe(g).notiz.push('Node ' + process.versions.node + ' < 22 – Durchreiche-Tests übersprungen');
    return;
  }
  const dateien = fs.readdirSync(ordner).filter(f => f.endsWith('.test.mjs')).sort().map(f => path.join(ordner, f));
  const args = ['--test', '--test-reporter=tap'];
  if (namensFilter) args.push('--test-name-pattern=' + namensFilter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const { spawnSync } = require('child_process');
  const r = spawnSync(process.execPath, [...args, ...dateien], { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 300000, maxBuffer: 64 * 1024 * 1024 });
  const zeilen = String(r.stdout || '').split(/\r?\n/);
  let gefunden = 0;
  for (let i = 0; i < zeilen.length; i++) {
    const m = /^(not ok|ok) \d+ - (.*?)(?: # (SKIP|TODO)\b(.*))?$/.exec(zeilen[i]);
    if (!m) continue;
    gefunden++;
    const name = m[2].replace(/\\#/g, '#');
    if (m[3]) { if (!namensFilter) uebersprungen(g, name, (m[4] || '').trim() || m[3]); continue; }
    if (m[1] === 'ok') { ergebnis(g, name, null); continue; }
    const block = [];
    for (let j = i + 1; j < zeilen.length && /^\s/.test(zeilen[j]); j++) block.push(zeilen[j].trim());
    ergebnis(g, name, block.filter(z => /^(error|expected|actual|message|location)|Error/.test(z)).slice(0, 20).join('\n') || 'fehlgeschlagen');
  }
  if (r.status !== 0 && !stat[g].fehl) ergebnis(g, 'node --test durchreiche/test', ((r.error && r.error.message) || '') + String(r.stderr || '').slice(-2000) + (gefunden ? '' : String(r.stdout || '').slice(-2000)));
}
