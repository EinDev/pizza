#!/usr/bin/env node
/*
 * Prüfung auf einem echten Android (Gerät oder Emulator, per adb verbunden, x86_64 oder arm):
 *   node host/android/test-geraet.js <ordner> [bilderordner]
 *     <ordner>        Ausgabe von host/baue-ziele.sh (ziele.json mit Ziel „android“)
 *     bilderordner    Bildschirmfotos und bei Fehlern das Geräteprotokoll
 * Wie der Download im Playground: Pizzaiolo kompiliert, PizzaExe/PizzaApk packen und signieren, dann installieren und bedienen.
 *   Konsole  Mitschrift (mit getippter Eingabe) = Ereignisse des Interpreters; ungefangene Ananas; Vorratskammern überleben den Neustart
 *            und liegen byte-gleich wie bei bin/pizza.js (braucht root per adb, also Emulator-Images ohne Play Store)
 *   Herd     zeichnet und bewegt sich, Zurück beendet; Mitschrift eines Spiels, das sein Fenster schließt und neu öffnet = Interpreter
 *   Theke    Fenster zeigt Schilder und reagiert auf den Knopf; Zurück beendet
 * Nur Theke-Programme dürfen eine WebView anlegen. Umgebung: ANDROID_HOME, ANDROID_SERIAL, PIZZA_ZEITFAKTOR (langsame Emulatoren),
 * PIZZA_NUR (z. B. herd,theke).
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const WURZEL = path.join(__dirname, '..', '..');
const js = (n) => require(path.join(WURZEL, 'site', 'js', n));
const PizzaLang = global.PizzaLang = js('pizza.js');
const Pizzaiolo = js('pizzaiolo.js');
const PizzaExe = js('exe.js');
const PizzaApk = js('apk.js');

const [zieleOrdner, bilder] = process.argv.slice(2);
if (!zieleOrdner) { console.error('Aufruf: test-geraet.js <ordner mit ziele.json> [bilderordner]'); process.exit(2); }
const adbPfad = process.env.ANDROID_HOME ? path.join(process.env.ANDROID_HOME, 'platform-tools', 'adb') : 'adb';
const FAKTOR = Number(process.env.PIZZA_ZEITFAKTOR) || 1;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pizza-geraet-'));
if (bilder) fs.mkdirSync(bilder, { recursive: true });

let fehler = 0;
const ok = (b, t) => { console.log((b ? '  ✓  ' : '  ✗  ') + t); if (!b) fehler++; return b; };
const schlafe = (ms) => new Promise((f) => setTimeout(f, ms));

// ---------------------------------------------------------------- Gerät

function adb(args, roh) {
  const r = spawnSync(adbPfad, args, { encoding: roh ? 'buffer' : 'utf8', maxBuffer: 1 << 28, timeout: 120000 * FAKTOR });
  if (r.error) throw r.error;
  return roh ? r.stdout : (r.stdout + r.stderr).replace(/\r\n/g, '\n');
}
const shell = (...a) => adb(['shell', ...a]);

/** Wartet, bis `was()` etwas Wahres liefert; sonst der letzte Wert. */
async function bis(was, sekunden = 30) {
  const ende = Date.now() + sekunden * 1000 * FAKTOR;
  for (;;) {
    const w = await was();
    if (w || Date.now() > ende) return w;
    await schlafe(300);
  }
}

const ZEICHEN = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const klartext = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (_, d, h, n) => n ? ZEICHEN[n] : String.fromCodePoint(d ? Number(d) : parseInt(h, 16)));
/** Alles, was die App gerade zeigt, wie es Bedienhilfen vorlesen: [{ klasse, text, beschreibung, x, y }] */
function schirm(paket) {
  const xml = adb(['exec-out', 'uiautomator', 'dump', '/dev/tty']);
  return [...xml.matchAll(/<node ([^>]*?)\/?>/g)].map((m) => {
    const a = Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((x) => [x[1], klartext(x[2])]));
    const [l, o, r, u] = (a.bounds || '').match(/-?\d+/g)?.map(Number) || [0, 0, 0, 0];
    return { paket: a.package, klasse: a.class, text: a.text, beschreibung: a['content-desc'], x: (l + r) >> 1, y: (o + u) >> 1 };
  }).filter((k) => k.paket === paket);
}
const tippe = (k) => shell('input', 'tap', String(k.x), String(k.y));
const zurueck = () => shell('input', 'keyevent', 'KEYCODE_BACK');
const prozess = (paket) => shell('pidof', paket).trim();

function foto(name) {
  if (bilder) fs.writeFileSync(path.join(bilder, name + '.png'), adb(['exec-out', 'screencap', '-p'], true));
}
/** Bildschirm als RGBA. */
function pixel() {
  const b = adb(['exec-out', 'screencap'], true);
  const breite = b.readUInt32LE(0), hoehe = b.readUInt32LE(4);
  return { breite, hoehe, rgba: b.subarray(b.length - breite * hoehe * 4) };
}

// ---------------------------------------------------------------- Apps

const ziel = JSON.parse(fs.readFileSync(path.join(zieleOrdner, 'ziele.json'), 'utf8')).ziele.find((z) => z.id === 'android');
const pakete = [];
let schluessel;

const kompiliere = (quelle) => {
  const k = Pizzaiolo.kompiliere(quelle);
  if (!k.ok) throw new Error('nicht kompilierbar: ' + JSON.stringify(k.fehler || k.nichtUnterstuetzt));
  return k.pkarton;
};
const fall = (name) => fs.readFileSync(path.join(WURZEL, 'tests', 'faelle', name + '.pizza'), 'utf8');
const beispiel = (id) => fs.readFileSync(path.join(WURZEL, 'site', 'beispiele', id, 'hauptgang.pizza'), 'utf8');

/** Packt wie der Download-Dialog, installiert und liefert den Paketnamen. */
async function installiere(name, quelle) {
  const projektId = 'test-geraet-' + name;
  const optionen = { basis: 'bin', projektId, name: 'Test ' + name, schluessel, fetch: async (url) => {
    const b = fs.readFileSync(path.join(zieleOrdner, path.basename(url)));
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(b).buffer };
  } };
  const apk = path.join(tmp, name + '.apk');
  fs.writeFileSync(apk, Buffer.from(await (await PizzaExe.baue(kompiliere(quelle), ziel, optionen)).arrayBuffer()));
  const paket = await PizzaApk.anwendungsId(projektId);
  shell('pm', 'uninstall', paket);
  pakete.push(paket);
  const r = adb(['install', apk]);
  if (!/Success/.test(r)) throw new Error('Installieren: ' + r);
  return paket;
}
function starte(paket) {
  shell('am', 'force-stop', paket);
  const r = shell('am', 'start', '-W', '-n', paket + '/pizza.huelle.Huelle');
  // „Status: timeout“ heißt nur: nach zehn Sekunden noch kein Bild
  if (!/Status: (ok|timeout)/.test(r)) throw new Error('Start: ' + r);
}

/** Mitschrift der Konsole: alles außer Eingabezeile, Knöpfen und der Zustandsmarke (nur sie hat eine Beschreibung), ohne die Zeile mit der zufälligen Saat. */
const mitschrift = (knoten) => knoten.filter((k) => k.klasse === 'android.widget.TextView' && !k.beschreibung).map((k) => k.text).join('\n').replace(/^Saat: \d+\n/, '');
const eingabefeld = (knoten) => knoten.find((k) => k.klasse === 'android.widget.EditText');
const BEENDET = /— Programm beendet \(Exit-Code \d+\)$/;

/** Dieselbe Mitschrift aus den Ereignissen des Interpreters (Regeln wie src/konsole.rs). */
function erwartet(quelle, optionen) {
  const r = PizzaLang.run(quelle, optionen);
  let t = '';
  const zeile = (s) => { t += (t && !t.endsWith('\n') ? '\n' : '') + s + '\n'; };
  for (const e of r.ereignisse) {
    if (e.typ === 'ausgabe') t += e.text + (e.umbruch === false ? '' : '\n');
    else if (e.typ === 'eingabe') t += (e.text === null ? '⏎ Eingabe beendet (EOF)' : e.text) + '\n';
    else if (['fehlerausgabe', 'warnung', 'panik'].includes(e.typ)) zeile(e.text);
    else if (e.typ === 'fehler') zeile(e.text.replace(/ \(Zeile \d+\)$/, '') + ' (Zeile ' + e.zeile + ', Spalte ' + e.spalte + ')');
  }
  zeile('— Programm beendet (Exit-Code ' + r.exitCode + ')');
  return t.trimEnd();
}

function vergleiche(ist, soll, was) {
  if (!ok(ist === soll, was)) console.log('      Gerät:    ' + JSON.stringify(ist) + '\n      erwartet: ' + JSON.stringify(soll));
}

/** Nur Theke-Programme dürfen eine WebView anlegen; sie hinterlässt immer ihren Datenordner. */
const webview = (paket) => shell('ls', '/data/data/' + paket).split(/\s+/).includes('app_webview');

// ---------------------------------------------------------------- Prüfungen

async function warteAufEnde(paket, sekunden) {
  let t = '';
  await bis(() => BEENDET.test(t = mitschrift(schirm(paket))), sekunden);
  return t;
}

async function konsole() {
  console.log('\nKonsole');
  const quelle = fall('eingabe-grundlagen');
  const eingabe = ['Luigi', '3,5', '2', ''];
  const paket = await installiere('konsole', quelle);
  starte(paket);
  for (const [i, z] of eingabe.entries()) {
    // Erst tippen, wenn die vorige Antwort in der Mitschrift steht und wieder gefragt wird
    const vorher = eingabe.slice(0, i).filter(Boolean).pop();
    const da = await bis(() => { const k = schirm(paket); return eingabefeld(k) && (!vorher || mitschrift(k).includes(vorher)) && k; });
    if (!ok(!!da, 'Eingabezeile ' + (i + 1))) return;
    if (i === 0) foto('konsole-frage');
    if (z) shell('input', 'text', z);
    shell('input', 'keyevent', 'KEYCODE_ENTER');
    await schlafe(500);
  }
  // Interaktiv ist hatMehr() immer ja (SPEC §11.1); das zweite steht erst nach der vierten Antwort da
  const antworten = eingabe.slice();
  const ende = await bis(() => { const k = schirm(paket); return eingabefeld(k) && mitschrift(k).split('\nja').length === 3 && k.find((x) => /^Eingabe beenden/.test(x.beschreibung)); });
  if (ok(!!ende, 'Knopf „Ende“')) tippe(ende);
  vergleiche(await warteAufEnde(paket), erwartet(quelle, { onEingabe: () => antworten.length ? antworten.shift() : null }), 'Mitschrift mit Eingabe = Interpreter');
  foto('konsole-ende');
  if (root) ok(!webview(paket), 'keine WebView');
  zurueck();
  ok(await bis(() => !prozess(paket)), 'Zurück beendet die App');

  const falsch = fall('eigene-ananas');
  const p2 = await installiere('ananas', falsch);
  starte(p2);
  vergleiche(await warteAufEnde(p2), erwartet(falsch, {}), 'ungefangene Ananas, Exit-Code 1');
  foto('konsole-ananas');
}

async function vorrat() {
  console.log('\nVorratskammern');
  const quelle = fall('k079-vorrat-grundlagen');
  const paket = await installiere('vorrat', quelle);
  const ordner = path.join(tmp, 'vorrat'), datei = path.join(tmp, 'vorrat.pizza');
  fs.writeFileSync(datei, quelle);
  for (const lauf of ['erster Lauf', 'zweiter Lauf (Neustart)']) {
    const r = spawnSync(process.execPath, [path.join(WURZEL, 'bin', 'pizza.js'), '--saat=1', '--vorrat=' + ordner, datei], { encoding: 'utf8' });
    starte(paket);
    vergleiche(await warteAufEnde(paket), r.stdout + '— Programm beendet (Exit-Code ' + r.status + ')', lauf + ': Mitschrift = bin/pizza.js');
    if (root) ok(shell('cat', '/data/data/' + paket + '/files/vorrat/spiel.json') === fs.readFileSync(path.join(ordner, 'spiel.json'), 'utf8'), lauf + ': spiel.json byte-gleich');
  }
}

async function herd() {
  console.log('\nHerd');
  const paket = await installiere('herd', beispiel('herd/hallo-herd'));
  starte(paket);
  // Tomate: rote Pixel, deren Schwerpunkt wandert. Auf dem Startbildschirm der App gibt es sie nicht (dort läge das Symbol).
  const tomate = () => {
    const { breite, hoehe, rgba } = pixel();
    let n = 0, sx = 0, sy = 0;
    const farben = new Set();
    for (let y = 0; y < hoehe; y += 2) for (let x = 0; x < breite; x += 2) {
      const i = (y * breite + x) * 4, r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      farben.add(r << 16 | g << 8 | b);
      if (r > 190 && g < 95 && b < 80) { n++; sx += x; sy += y; }
    }
    return { n, x: sx / n, y: sy / n, farben: farben.size };
  };
  const orte = [];
  await bis(async () => {
    const t = tomate();
    if (t.n > 60 && t.farben > 50) orte.push(t);
    return orte.length >= 4;
  }, 60);
  const weg = Math.max(0, ...orte.map((a) => Math.hypot(a.x - orte[0].x, a.y - orte[0].y)));
  ok(orte.length >= 4 && weg > 20, 'Tomate zu sehen und in Bewegung (' + orte.length + ' Bilder, ' + Math.round(weg) + ' Pixel Weg)');
  foto('herd');
  if (root) ok(!webview(paket), 'keine WebView');
  zurueck();
  ok(await bis(() => !prozess(paket)), 'Zurück schließt das Spiel und die App');

  // Zwei Fenster nacheinander; am Ende eine Ananas statt des dritten, sonst schlösse sich die App und mit ihr die Mitschrift
  const quelle = fall('herd-schliesse').replace(/herd\.backe\(\);\s*$/, 'wirf neu LaufzeitAnanas("Feierabend");\n');
  const p2 = await installiere('schliesse', quelle);
  starte(p2);
  const takte = Array(20).fill({ typ: 'takt', anzahl: 1 });
  vergleiche(await warteAufEnde(p2, 60), erwartet(quelle, { uiEreignisse: takte }), 'Mitschrift nach dem Spiel = Interpreter');
  foto('herd-ananas');

  // Ananas aus einem Kniff gefangen und weitergebacken: Der Takt ohne Bild darf das Spiel nicht anhalten
  const kniff = fall('herd-kniff-ananas');
  const p3 = await installiere('kniff', kniff);
  starte(p3);
  vergleiche(await warteAufEnde(p3, 60), erwartet(kniff, { uiEreignisse: takte }), 'nach gefangener Ananas geht das Spiel weiter');
}

async function theke() {
  console.log('\nTheke');
  const paket = await installiere('theke', beispiel('theke/hallo-theke'));
  starte(paket);
  // Endet das Programm vorzeitig (Meldung in der Konsole), nicht bis zum Ablauf warten
  let vorbei = '';
  const zeigt = async (text) => {
    let k;
    await bis(() => { k = schirm(paket); const m = mitschrift(k); if (BEENDET.test(m)) vorbei = m; return vorbei || k.some((x) => x.text === text || x.beschreibung === text); }, 60);
    return !vorbei && k.some((x) => x.text === text || x.beschreibung === text) && k;
  };
  const offen = await zeigt('0 Pizzen gebacken');
  if (!ok(!!offen && offen.some((k) => k.text === 'Ciao! Drück den Knopf.'), 'Fenster mit beiden Schildern' + (vorbei && ' – stattdessen: ' + JSON.stringify(vorbei)))) { foto('theke-fehler'); return; }
  const knopf = offen.find((k) => k.text === 'Pizza backen!');
  if (ok(!!knopf, 'Knopf „Pizza backen!“')) {
    tippe(knopf);
    ok(!!await zeigt('1 Pizza gebacken'), 'Antippen: Programm zählt mit');
    for (let i = 0; i < 2; i++) { tippe(knopf); await schlafe(300); }
    ok(!!await zeigt('Du hast den Dreh raus!'), 'dreimal getippt');
  }
  foto('theke');
  if (root) ok(webview(paket), 'WebView des Systems');
  zurueck();
  ok(await bis(() => !prozess(paket)), 'Zurück schließt das Fenster und die App');
}

// ---------------------------------------------------------------- Ablauf

let root = false;
(async () => {
  if (!ziel) throw new Error('kein Ziel „android“ in ' + zieleOrdner + '/ziele.json');
  adb(['wait-for-device']);
  adb(['root']);
  adb(['wait-for-device']);
  root = shell('id', '-u').trim() === '0';
  if (!root) console.log('  (kein root: Dateien der Apps bleiben ungeprüft)');
  console.log('Android ' + shell('getprop', 'ro.build.version.release').trim() + ', ' + shell('getprop', 'ro.product.cpu.abi').trim() + ', ' + ziel.datei);
  shell('input', 'keyevent', 'KEYCODE_WAKEUP');
  shell('wm', 'dismiss-keyguard');
  adb(['logcat', '-c']);
  schluessel = await PizzaApk.schluessel.holeOderErzeuge();

  const nur = (process.env.PIZZA_NUR || '').split(',').filter(Boolean);
  for (const p of [konsole, vorrat, herd, theke].filter((f) => !nur.length || nur.includes(f.name))) {
    try { await p(); } catch (e) { ok(false, p.name + ': ' + e.message); foto(p.name + '-fehler'); }
  }

  console.log('\nGeräteprotokoll');
  const log = adb(['logcat', '-d']);
  const meine = new RegExp(pakete.map((p) => p.replace(/\./g, '\\.')).join('|'));
  const boese = log.split('\n').filter((z) => /pizza\s*:.*Panik:|ANR in |Process: |>>> /.test(z) && (meine.test(z) || /Panik:/.test(z)));
  ok(!boese.length, 'keine Panik, kein Absturz, kein „reagiert nicht“' + (boese.length ? '\n      ' + boese.slice(0, 10).join('\n      ') : ''));
  if (bilder && fehler) fs.writeFileSync(path.join(bilder, 'logcat.txt'), log);
})().catch((e) => { console.error(e); fehler++; }).finally(() => {
  try { for (const p of pakete) shell('pm', 'uninstall', p); } catch (e) { /* Gerät weg: steht schon oben */ }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fehler ? '\n' + fehler + ' Fehler' : '\nAlles gut.');
  process.exit(fehler ? 1 : 0);
});
