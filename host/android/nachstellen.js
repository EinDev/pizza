#!/usr/bin/env node
/*
 * Stellt einen Fehler aus einem Fehlerbericht der Android-App nach (K-191), ohne das Gerät:
 *   node host/android/nachstellen.js <bericht.zip> [ordner]
 *     ordner    hierhin entpackt (Standard: neben dem Bericht, ohne .zip)
 * Zeigt je Lauf Umgebung, Absturz und Protokoll, spielt die Aufzeichnung mit genau dem Programm aus dem Bericht ab (pizza-host
 * --abspielen) und meldet die erste Abweichung. Ausgaben: <lauf>/ausgabe (Text) und <lauf>/ereignisse.jsonl (alle Ereignisse, auch die Nachrichten
 * an die Theke). Exit 0: Jede Aufzeichnung ließ sich abspielen. Der Bericht kommt von außen: Das Programm läuft hier nur im Wasm-Gehege des Hosts,
 * Dateien und Zwischenablage erreicht es beim Abspielen nicht.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const [bericht, wohin] = process.argv.slice(2);
if (!bericht) { console.error('Aufruf: nachstellen.js <bericht.zip> [ordner]'); process.exit(2); }
const ordner = path.resolve(wohin || bericht.replace(/\.zip$/i, '') + '-bericht');
const host = process.env.PIZZA_HOST || ['release', 'debug'].map((p) => path.join(__dirname, '..', 'target', p, 'pizza-host' + (process.platform === 'win32' ? '.exe' : ''))).find((p) => fs.existsSync(p));
if (!host) { console.error('pizza-host fehlt: cd host && cargo build --release'); process.exit(2); }
if (fs.existsSync(ordner)) { console.error(ordner + ' gibt es schon.'); process.exit(2); }

fs.mkdirSync(ordner, { recursive: true });
const u = spawnSync('unzip', ['-q', path.resolve(bericht), '-d', ordner], { encoding: 'utf8' });
if (u.status !== 0) { console.error('Entpacken: ' + (u.error ? u.error.message : u.stderr)); process.exit(2); }

const programm = path.join(ordner, 'programm.pkarton');
const zeit = (ms) => new Date(Number(ms)).toISOString().replace('T', ' ').replace('Z', '');
console.log(fs.readFileSync(path.join(ordner, 'bericht.txt'), 'utf8').trim() + '\n');

let schlecht = 0;
for (const lauf of fs.readdirSync(ordner).filter((n) => /^\d{13}$/.test(n)).sort()) {
  const da = (n) => fs.existsSync(path.join(ordner, lauf, n));
  const lies = (n) => fs.readFileSync(path.join(ordner, lauf, n), 'utf8').trimEnd();
  console.log('━━ Lauf ' + zeit(lauf) + ' UTC  (' + lauf + ')' + (da('absturz') ? '  ✗ ABSTURZ' : ''));
  for (const n of ['umgebung', 'absturz', 'ende']) if (da(n)) console.log('── ' + n + '\n' + lies(n));
  if (da('protokoll')) console.log('── protokoll\n' + lies('protokoll').split('\n').map((z) => z.replace(/^\d{13}/, (m) => zeit(m).slice(11))).join('\n'));
  for (const n of ['bild.jpg', 'seite.json', 'spur']) if (da(n)) console.log('── ' + n + ': ' + path.join(ordner, lauf, n));
  if (!da('fahrt')) { console.log('── keine Aufzeichnung\n'); continue; }
  const spiele = (...a) => spawnSync(host, [...a, '--debug', '--abspielen=' + path.join(ordner, lauf, 'fahrt'), programm], { encoding: 'utf8', input: '', maxBuffer: 1 << 30 });
  const text = spiele(), ev = spiele('--ereignisse-json');
  fs.writeFileSync(path.join(ordner, lauf, 'ausgabe'), text.stdout + text.stderr);
  fs.writeFileSync(path.join(ordner, lauf, 'ereignisse.jsonl'), ev.stdout);
  const zeilen = (text.stdout + text.stderr).trimEnd().split('\n');
  console.log('── abgespielt (Exit ' + (text.signal || text.status) + ', ' + ev.stdout.split('\n').length + ' Ereignisse)\n' + (zeilen.length > 60 ? '…\n' : '') + zeilen.slice(-60).join('\n') + '\n');
  if (text.status !== 0) schlecht++;
}
console.log(schlecht ? schlecht + ' Läufe wichen ab oder ließen sich nicht abspielen.' : 'Alle Aufzeichnungen verliefen wie auf dem Gerät.');
process.exit(schlecht ? 1 : 0);
