#!/usr/bin/env node
/*
 * Prüfung auf einem echten Android (Gerät oder Emulator, per adb verbunden, x86_64 oder arm):
 *   node host/android/test-geraet.js <ordner> [bilderordner]
 *     <ordner>        Ausgabe von host/baue-ziele.sh (ziele.json mit Ziel „android“)
 *     bilderordner    Bildschirmfotos und bei Fehlern das Geräteprotokoll
 * Wie der Download im Playground: Pizzaiolo kompiliert, PizzaExe/PizzaApk packen und signieren, dann installieren und bedienen.
 *   Konsole  Mitschrift (mit getippter Eingabe) = Ereignisse des Interpreters; ungefangene Ananas; Vorratskammern überleben den Neustart
 *            und liegen byte-gleich wie bei bin/pizza.js (braucht root per adb, also Emulator-Images ohne Play Store);
 *            eine Ausgabeflut baut hinter dem Startbildschirm keine Ansichten auf
 *   Herd     zeichnet und bewegt sich, Zurück beendet; Mitschrift eines Spiels, das sein Fenster schließt und neu öffnet = Interpreter;
 *            Finger mit und ohne Mausfang, zweite Frage mit Fokus in der Eingabezeile, gleich nach Zurück wieder öffnen
 *   Theke    Fenster zeigt Schilder und reagiert auf den Knopf; Zurück beendet
 *            Bestellformular: Kalender, Kopieren, Verweis in den Browser, Zurück ans Programm
 *   Altdaten Update über eine frühere App mit demselben Schlüssel: ihre Daten liegen vor dem ersten Befehl in der Vorratskammer (K-190)
 *   Bericht  Fehler im Programm und Absturz der App: Der Fehlerbericht vom Gerät lässt sich hier allein nachstellen (K-191)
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
  // Texte mit " stehen in '…'; > ist in beiden erlaubt
  return [...xml.matchAll(/<node ((?:[\w-]+=(?:"[^"]*"|'[^']*')\s*)*)\/?>/g)].map((m) => {
    const a = Object.fromEntries([...m[1].matchAll(/([\w-]+)=(?:"([^"]*)"|'([^']*)')/g)].map((x) => [x[1], klartext(x[2] === undefined ? x[3] : x[2])]));
    const [l, o, r, u] = (a.bounds || '').match(/-?\d+/g)?.map(Number) || [0, 0, 0, 0];
    return { paket: a.package, klasse: a.class, text: a.text, beschreibung: a['content-desc'], fokus: a.focused === 'true', x: (l + r) >> 1, y: (o + u) >> 1 };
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

/** Packt wie der Download-Dialog, installiert und liefert den Paketnamen. `mehr`: Angaben wie aus pizza.json; dann bleibt eine vorhandene App liegen. */
async function installiere(name, quelle, mehr) {
  const projektId = 'test-geraet-' + name;
  const optionen = { basis: 'bin', projektId, name: 'Test ' + name, schluessel, ...mehr, fetch: async (url) => {
    const b = fs.readFileSync(path.join(zieleOrdner, path.basename(url)));
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(b).buffer };
  } };
  const apk = path.join(tmp, name + '.apk');
  fs.writeFileSync(apk, Buffer.from(await (await PizzaExe.baue(kompiliere(quelle), ziel, optionen)).arrayBuffer()));
  const paket = await PizzaApk.paketname({ projektId, paket: mehr && mehr.paket });
  if (!mehr) shell('pm', 'uninstall', paket);
  pakete.push(paket);
  const r = adb(['install', '-r', apk]);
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

/** Für Leute, die pizza nicht kennen (K-216): vor der ersten Fehlermeldung und im Dialog nach einem Absturz. */
const UNERWARTET = 'Es ist ein unerwarteter Fehler aufgetreten';

/** Dieselbe Mitschrift aus den Ereignissen des Interpreters (Regeln wie src/konsole.rs). */
function erwartet(quelle, optionen) {
  const r = PizzaLang.run(quelle, optionen);
  let t = '', gemeldet = false;
  const zeile = (s) => { t += (t && !t.endsWith('\n') ? '\n' : '') + s + '\n'; };
  for (const e of r.ereignisse) {
    if (!gemeldet && (e.typ === 'fehler' || e.typ === 'panik')) { gemeldet = true; zeile(UNERWARTET + '. Technische Angaben:'); }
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
    if (!ok(!!da, 'Eingabezeile ' + (i + 1))) { foto('konsole-fehler'); console.log(JSON.stringify(schirm(paket).map((k) => k.text))); return; }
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
  ok(schirm(p2).some((k) => k.text === 'Fehler · 1'), 'Marke „Fehler · 1“');
  foto('konsole-ananas');

  // Ausgabeflut hinter dem Startbildschirm bis zum Schrittlimit: Verdeckt setzt die Konsole nichts, denn Android misst
  // verdeckte Ansichten erst beim Zurückkommen, alle in einem Bild
  const p3 = await installiere('flut', 'salami n = 0;\nsolange (ja) { n = n + 1; Bote.sage(("Zeile " + n)); }\n');
  const ansichten = () => Number((/Views:\s+(\d+)/.exec(shell('dumpsys', 'meminfo', p3)) || [])[1]);
  const rechenzeit = () => shell('cat', '/proc/' + prozess(p3) + '/stat').split(' ').slice(13, 15).join(' ');
  const ruht = async () => { const a = rechenzeit(); await schlafe(3000); return a !== '' && a === rechenzeit(); };
  starte(p3);
  ok(await bis(() => ansichten() > 12, 60), 'Flut läuft');
  shell('input', 'keyevent', 'KEYCODE_HOME');
  await schlafe(1000 * FAKTOR);
  const vorher = ansichten();
  ok(await bis(ruht, 180), 'verdeckt zu Ende gelaufen');
  const nachher = ansichten();
  ok(vorher > 0 && nachher <= vorher, 'verdeckt kommen keine Ansichten dazu (' + vorher + ' → ' + nachher + ')');
  shell('am', 'start', '-W', '-n', p3 + '/pizza.huelle.Huelle');
  ok(/Zeile \d+\n[^]*Schrittlimit[^]*Exit-Code 3/.test(await warteAufEnde(p3)), 'wieder vorn steht das Neueste da');
  zurueck();
  ok(await bis(() => !prozess(p3)), 'Zurück beendet auch die Flut');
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

  // Gleich nach „Zurück“ wieder geöffnet: ein neuer Lauf, auch wenn der alte Prozess noch da ist
  starte(paket);
  await bis(() => tomate().n > 60, 60);
  shell('input keyevent KEYCODE_BACK; sleep 1; am start -n ' + paket + '/pizza.huelle.Huelle');
  await schlafe(10000 * FAKTOR);
  ok(await bis(() => prozess(paket) && tomate().n > 60, 60), 'gleich wieder geöffnet: das Spiel läuft');
  shell('am', 'force-stop', paket);

  // Zwei Fragen aus dem Spiel: Die Konsole kommt jedes Mal erst nach vorn, getippt wird ohne die Zeile anzutippen
  const fragen = 'Herd herd = neu Herd("Fragen", breite: 160, hoehe: 90);\nherd.kreis(80, 45, 20);\nherd.backe(() -> {\n'
    + '    falls (herd.bildnummer() == 5 || herd.bildnummer() == 60) { Bote.sage(("Ciao " + Bestellannahme.frage(("Name? ")))); }\n'
    + '    falls (herd.bildnummer() == 70) { wirf neu LaufzeitAnanas("Feierabend"); }\n});\n';
  const p4 = await installiere('fragen', fragen), namen = ['Ada', 'Bo'];
  starte(p4);
  for (const [i, n] of namen.entries()) {
    const da = await bis(() => { const k = schirm(p4), f = eingabefeld(k); return f && mitschrift(k).split('Name? ').length === i + 2 && f; }, 60);
    if (!ok(!!da && da.fokus, 'Frage ' + (i + 1) + ' aus dem Spiel: die Eingabezeile hat den Fokus')) foto('herd-frage-' + (i + 1));
    shell('input', 'text', n);
    shell('input', 'keyevent', 'KEYCODE_ENTER');
  }
  const antworten = namen.slice();
  vergleiche(await warteAufEnde(p4, 60), erwartet(fragen, { uiEreignisse: Array(80).fill(takte[0]), onEingabe: () => antworten.shift() }), 'beide Antworten kommen an');

  // Finger: Rohbewegung ohne Mausfang; Mausfang aus und im selben Takt wieder an – die Steuerung fängt danach neu
  const finger = 'Herd herd = neu Herd("Finger", breite: 640, hoehe: 360);\nherd.kreis(320, 180, 40);\nsalami schritt = 0;\nherd.backe(() -> {\n'
    + '    falls (schritt == 0 && herd.maus() && herd.mausDX() < -2) { schritt = 1; Bote.sage(("gezogen")); herd.mausFangen(ja); }\n'
    + '    sonst falls (schritt == 1 && herd.mausGefangen()) { schritt = 2; Bote.sage(("gefangen")); herd.mausFangen(nein); herd.mausFangen(ja); }\n'
    + '    sonst falls (schritt == 2 && !herd.mausGefangen()) { schritt = 3; Bote.sage(("frei")); }\n'
    + '    sonst falls (schritt == 3 && herd.mausGefangen()) { schritt = 4; Bote.sage(("wieder gefangen")); }\n'
    + '    sonst falls (schritt == 4 && herd.mausDX() < -2) { Bote.sage(("umgesehen")); wirf neu LaufzeitAnanas("Feierabend"); }\n});\n';
  const p5 = await installiere('finger', finger);
  starte(p5);
  const { breite: b, hoehe: h } = pixel();
  let t = '';
  await bis(() => {
    // rechte Hälfte, nach links: Umsehen
    shell('input', 'swipe', String(Math.round(b * 0.85)), String(h >> 1), String(Math.round(b * 0.6)), String(h >> 1), '400');
    return BEENDET.test(t = mitschrift(schirm(p5)));
  }, 90);
  ok(t.startsWith('gezogen\ngefangen\nfrei\nwieder gefangen\numgesehen\n'), 'Wischen dreht den Blick mit und ohne Mausfang, auch nach nein und ja in einem Takt: ' + JSON.stringify(t));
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

/** Das Beispiel mit allen Bausteinen der Hülle: Kalender (K-183), Verweis (K-184), Zurück (K-186), Zwischenablage (K-187). */
async function formular() {
  console.log('\nBestellformular');
  const paket = await installiere('formular', beispiel('theke/bestellformular'));
  starte(paket);
  const finde = (muster, wo = 40) => bis(() => schirm(paket).find((k) => muster.test(k.text) || muster.test(k.beschreibung)), wo);
  // Platzhalter einer Webseite kommen in `uiautomator dump` nicht vor: Felder von oben gezählt
  const feld = async (nummer, text) => {
    const k = await bis(() => schirm(paket).filter((x) => x.klasse === 'android.widget.EditText').sort((a, b) => a.y - b.y)[nummer], 40);
    if (!ok(!!k, 'Feld ' + (nummer + 1))) return;
    tippe(k);
    await schlafe(700 * FAKTOR);
    shell('input', 'text', text);
    shell('input', 'keyevent', 'KEYCODE_ESCAPE');
    await schlafe(300);
  };
  await feld(0, 'Ada');
  await feld(1, 'Ofenweg%s1');
  await feld(2, '12345');
  foto('formular');
  // Kalender: Das Feld öffnet den Dialog des Systems; „OK“/„Set“ nimmt den heutigen Tag
  const datum = await bis(() => schirm(paket).find((k) => /DatePicker|Spinner/.test(k.klasse) || /Wunschdatum/.test(k.text + k.beschreibung)));
  if (!ok(!!datum, 'Datumsfeld')) { foto('formular-datum'); return; }
  tippe(datum);
  const setzen = await bis(() => schirm(paket).concat(schirm('android')).find((k) => k.klasse === 'android.widget.Button' && /^(set|ok|festlegen)$/i.test(k.text)));
  foto('formular-kalender');
  if (!ok(!!setzen, 'der Kalender öffnet sich')) return;
  tippe(setzen);
  await schlafe(700 * FAKTOR);
  const bestellen = await finde(/^Bestellen$/);
  if (!ok(!!bestellen, 'Knopf „Bestellen“')) { foto('formular-fehler'); return; }
  tippe(bestellen);
  const jahr = shell('date', '+%Y').trim();
  ok(!!await finde(new RegExp('Danke, Ada! Deine Margherita\\s+kommt am ' + jahr + '-\\d\\d-\\d\\d nach Ofenweg 1, 12345')), 'Bestellung samt Datum angekommen');
  foto('formular-fertig');
  const kopieren = await finde(/^Kopieren$/);
  if (ok(!!kopieren, 'Knopf „Kopieren“')) { tippe(kopieren); ok(!!await finde(/^Kopiert$/), 'in die Zwischenablage kopiert'); }
  // Verweis: Android soll die Adresse einem Browser geben; ohne Browser im Emulator steht wenigstens der Versuch im Protokoll
  adb(['logcat', '-c']);
  const verweis = await finde(/^Dieses Programm auf GitHub$/);
  if (ok(!!verweis, 'Verweis')) {
    tippe(verweis);
    ok(await bis(() => /act=android.intent.action.VIEW[^\n]*dat=https:\/\/github\.com/.test(adb(['logcat', '-d']))), 'der Verweis geht an den Browser');
    await schlafe(1500 * FAKTOR);
    foto('formular-browser');
    shell('am', 'start', '-W', '-n', paket + '/pizza.huelle.Huelle');
  }
  if (ok(!!await finde(/^Neue Bestellung$/), 'zurück in der App: alles noch da')) {
    zurueck();
    ok(!!await finde(/^Bestellen$/), 'Zurück gehört dem Programm: wieder im Formular');
    zurueck();
    ok(await bis(() => !prozess(paket)), 'noch einmal Zurück schließt die App');
  }
  if (fehler) foto('formular-ende');
}

/** Baut `altapp/` mit den Werkzeugen des SDK und signiert sie mit einem Schlüssel aus openssl – wie die App, die der Nutzer schon hat. */
function baueAltapp(paket) {
  const neueste = (o) => path.join(o, fs.readdirSync(o).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop());
  const werkzeug = neueste(path.join(process.env.ANDROID_HOME, 'build-tools')), jar = path.join(neueste(path.join(process.env.ANDROID_HOME, 'platforms')), 'android.jar');
  const o = path.join(tmp, 'altapp'), p12 = path.join(o, 'alt.p12'), apk = path.join(o, 'alt.apk');
  fs.mkdirSync(o);
  const tu = (was, ...a) => { const r = spawnSync(was, a, { encoding: 'utf8', cwd: o }); if (r.status !== 0) throw new Error(path.basename(was) + ': ' + (r.error || r.stderr)); };
  tu('openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '9000', '-subj', '/CN=Altapp', '-keyout', 'k.pem', '-out', 'z.pem');
  tu('openssl', 'pkcs12', '-export', '-name', 'app', '-inkey', 'k.pem', '-in', 'z.pem', '-passout', 'pass:geheim', '-out', p12);
  tu('javac', '-nowarn', '-encoding', 'UTF-8', '-source', '8', '-target', '8', '-bootclasspath', jar, '-d', o, path.join(__dirname, 'altapp', 'Alt.java'));
  tu(path.join(werkzeug, 'aapt2'), 'link', '-I', jar, '--manifest', path.join(__dirname, 'altapp', 'AndroidManifest.xml'), '--rename-manifest-package', paket, '-o', 'roh.apk');
  tu(path.join(werkzeug, 'd8'), '--min-api', '26', '--lib', jar, '--output', o, ...fs.readdirSync(path.join(o, 'pizza', 'altapp')).map((n) => path.join('pizza', 'altapp', n)));
  tu('zip', '-q', 'roh.apk', 'classes.dex');
  tu(path.join(werkzeug, 'zipalign'), '-f', '4', 'roh.apk', apk);
  tu(path.join(werkzeug, 'apksigner'), 'sign', '--ks', p12, '--ks-pass', 'pass:geheim', '--ks-key-alias', 'app', apk);
  return { apk, p12: new Uint8Array(fs.readFileSync(p12)) };
}

async function altdaten() {
  console.log('\nAltdaten');
  const paket = 'dev.ein.pizza.altapp';
  shell('pm', 'uninstall', paket);
  const alt = baueAltapp(paket);
  if (!/Success/.test(adb(['install', alt.apk]))) throw new Error('Altapp lässt sich nicht installieren');
  pakete.push(paket);
  shell('am', 'start', '-W', '-n', paket + '/pizza.altapp.Alt');
  // ohne funktionierende WebView (Emulator ohne KVM) bleibt es bei den Einstellungen
  const web = !!await bis(() => schirm(paket).some((k) => /gespeichert/.test(k.text)), 20);
  ok(web, 'die frühere App hat ihre Daten abgelegt');
  // Chromium schreibt localStorage verzögert; beim Verlassen sofort
  shell('input', 'keyevent', 'KEYCODE_HOME');
  await schlafe(6000);
  const [eigener] = await PizzaApk.schluessel.oeffne(alt.p12, 'geheim');
  const quelle = 'Vorratskammer v = neu Vorratskammer("altdaten", "pruefung");\nfür (k : v.schlüssel()) { falls (k != "starts") { Bote.sage((k + " = " + v.hole(k))); } }\nBote.sage(("Starts: " + v.hole("starts", 0)));\nv.lege("starts", v.hole("starts", 0) + 1);\n';
  const mehr = { paket, versionCode: 5, versionName: '2.0', schluessel: eigener, uebernahme: { kammer: 'altdaten', namensraum: 'pruefung', einstellungen: 'fall', webspeicher: 'https://appassets.androidplatform.net' } };
  await installiere('altdaten', quelle, mehr);
  starte(paket);
  const soll = 'chat-1 = ["Hallo",{"n":1}]\ndoppelt = aus den Einstellungen\nfall-1 = {"betrag":"320.000,00","text":"ä\\n🍕"}\nleer = \nStarts: 0\n— Programm beendet (Exit-Code 0)';
  vergleiche(await warteAufEnde(paket, 60), soll, 'Update über die alte App: alle Texte sind da, unverändert, die Einstellungen gehen vor');
  foto('altdaten');
  starte(paket);
  vergleiche(await warteAufEnde(paket, 60), soll.replace('Starts: 0', 'Starts: 1'), 'zweiter Start: nichts wird noch einmal übernommen');
  if (root) ok(/320\.000/.test(shell('cat', '/data/data/' + paket + '/shared_prefs/fall.xml')), 'die alten Daten liegen noch da');
}

/** Bedient „Fehler melden“, holt die Datei vom Gerät und stellt sie mit nachstellen.js nach → { text, ausgaben je Lauf }. */
async function holeBericht(paket, name) {
  const speichern = await bis(() => schirm(paket).find((k) => /Downloads“ speichern/i.test(k.text)));
  if (!ok(!!speichern, 'Seite „Fehler melden“')) { foto(name); return null; }
  foto(name);
  tippe(speichern);
  const fertig = await bis(() => schirm(paket).map((k) => /Gespeichert in „Downloads“: (.+\.zip)/.exec(k.text || '')).find(Boolean));
  if (!ok(!!fertig, 'Bericht gespeichert')) { foto(name + '-fehler'); return null; }
  const datei = path.join(tmp, name + '.zip');
  adb(['pull', '/sdcard/Download/' + fertig[1], datei]);
  shell('rm', '/sdcard/Download/' + fertig[1]);
  if (bilder) fs.copyFileSync(datei, path.join(bilder, name + '.zip'));
  const r = spawnSync(process.execPath, [path.join(__dirname, 'nachstellen.js'), datei], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (!ok(r.status === 0, 'alle Läufe ließen sich abspielen')) console.log(r.stdout + r.stderr);
  const o = path.join(tmp, name + '-bericht');
  return { text: r.stdout, ausgaben: fs.readdirSync(o).filter((n) => /^\d+$/.test(n)).sort().map((n) => fs.readFileSync(path.join(o, n, 'ausgabe'), 'utf8')) };
}
async function wieGeraet(paket, name, mitschrift, muster, was) {
  const soll = (muster.exec(mitschrift) || [])[0];
  if (!ok(!!soll, was + ': der eingebaute Fehler tritt auf') || !root) { foto(name); return; }
  shell('am', 'start', '-W', '-n', paket + '/pizza.huelle.Melden'); // sonst über das App-Symbol; von außen darf das nur root
  const b = await holeBericht(paket, name);
  if (b && !ok(b.ausgaben.at(-1).includes(soll), was + ': derselbe Fehler hier, nur aus dem Bericht: ' + soll)) console.log(b.text);
}

/** Fehler, der nur bei bestimmter Eingabe, Saat, Uhrzeit und gespeichertem Stand auftritt – nachgestellt nur aus der Datei vom Gerät. */
async function bericht() {
  console.log('\nFehlerbericht');
  const quelle = 'Vorratskammer k = neu Vorratskammer("zahlen");\nsalami z = Bestellannahme.frageZahl(("Zahl? "));\nsalami n = k.hole("n", 0) + z;\nk.lege("n", n);\n'
    + 'salami w = Zufall.zahl(1, 1000000);\nBote.sage(("Stand " + n + ", Würfel " + w + ", Uhr " + Uhr.echt()));\nfalls (n > 9) { wirf neu LaufzeitAnanas(("Würfel " + w)); }\n';
  const paket = await installiere('bericht', quelle);
  const mitschriften = [];
  for (const z of ['4', '7']) {
    starte(paket);
    const da = await bis(() => eingabefeld(schirm(paket)));
    if (!ok(!!da, 'Eingabezeile')) return;
    shell('input', 'text', z);
    shell('input', 'keyevent', 'KEYCODE_ENTER');
    mitschriften.push(await warteAufEnde(paket));
  }
  ok(/Stand 11,[^]*Würfel \d+[^]*Exit-Code 1/.test(mitschriften[1]), 'der eingebaute Fehler tritt auf');
  // Absturz der App selbst: Der nächste Start bietet den Bericht an
  shell('am', 'crash', paket);
  await bis(() => !prozess(paket));
  await schlafe(1000);
  starte(paket);
  const dialog = await bis(() => schirm(paket).find((k) => /^Fehler melden$/i.test(k.text)));
  if (!ok(!!dialog, 'nach dem Absturz bietet die App den Bericht an')) { foto('bericht-dialog'); return; }
  ok(schirm(paket).some((k) => k.text === UNERWARTET), 'der Dialog nennt einen unerwarteten Fehler');
  foto('bericht-dialog');
  tippe(dialog);
  const eins = await holeBericht(paket, 'bericht');
  if (!eins) return;
  const hier = eins.ausgaben;
  for (const [i, m] of mitschriften.entries()) {
    const zeile = /Stand .*/.exec(m)[0];
    ok(hier[i].includes(zeile), 'Lauf ' + (i + 1) + ' hier wie auf dem Gerät: ' + zeile);
  }
  ok(/Würfel \d+ \(Zeile/.test(hier[1]) || /LaufzeitAnanas: Würfel \d+/.test(hier[1]), 'der Fehler tritt auch hier auf');
  ok(/✗ ABSTURZ[^]*shell-induced crash/.test(eins.text), 'der Absturz der App steht mit Ursache darin');

  // Dasselbe für Spiel und Theke: Der Fehler hängt an Fingern, Zufall und Uhr
  const spiel = 'Herd herd = neu Herd("Zufallsfehler", breite: 640, hoehe: 360);\nherd.kreis(320, 180, 60);\nsalami n = 0;\nherd.backe(() -> {\n    falls (herd.maus()) { n = n + Zufall.zahl(1, 9); }\n'
    + '    falls (n > 40) { wirf neu LaufzeitAnanas(("Bild " + herd.bildnummer() + ", n " + n + ", bei " + herd.mausX() + " " + herd.mausY() + " um " + Uhr.echt())); }\n});\n';
  const p2 = await installiere('spielfehler', spiel);
  starte(p2);
  const { breite: b, hoehe: h } = pixel();
  let t = '';
  await bis(() => {
    shell('input', 'swipe', String(b >> 2), String(h >> 1), String(b >> 1), String((h >> 1) + 50), '500');
    return BEENDET.test(t = mitschrift(schirm(p2)));
  }, 90);
  await wieGeraet(p2, 'spielfehler', t, /Bild \d+, n \d+, bei .* um .*(?= \(Zeile)/, 'Spiel');

  const theke = 'Theke theke = neu Theke("Zufallsfehler");\nsalami n = 0;\nEingabe feld = neu Eingabe(platzhalter: "Wort");\nKnopf k = neu Knopf("Los");\nk.beiKlick(() -> {\n    n = n + Zufall.zahl(1, 1000);\n'
    + '    falls (n > 1000) { wirf neu LaufzeitAnanas((feld.wert() + " " + n + " um " + Uhr.echt())); }\n});\ntheke.zeige(neu Stapel([feld, k]));\ntheke.bediene();\n';
  const p3 = await installiere('thekenfehler', theke);
  starte(p3);
  const feld = await bis(() => schirm(p3).find((k) => k.klasse === 'android.widget.EditText'), 60);
  if (!ok(!!feld, 'Theke mit Feld')) return;
  tippe(feld);
  await schlafe(700 * FAKTOR);
  shell('input', 'text', 'Oregano');
  shell('input', 'keyevent', 'KEYCODE_ESCAPE');
  await bis(() => {
    const k = schirm(p3), los = k.find((x) => x.text === 'Los');
    if (los) tippe(los);
    return BEENDET.test(t = mitschrift(k));
  }, 60);
  await wieGeraet(p3, 'thekenfehler', t, /Oregano \d+ um .*(?= \(Zeile)/, 'Theke');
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
  for (const p of [konsole, vorrat, herd, theke, formular, altdaten, bericht].filter((f) => !nur.length || nur.includes(f.name))) {
    try { await p(); } catch (e) { ok(false, p.name + ': ' + e.message); foto(p.name + '-fehler'); }
  }

  console.log('\nGeräteprotokoll');
  const log = adb(['logcat', '-d']);
  // `bericht` bringt seine App selbst zum Absturz
  const gewollt = await PizzaApk.anwendungsId('test-geraet-bericht');
  const meine = new RegExp(pakete.map((p) => p.replace(/\./g, '\\.')).join('|'));
  const boese = log.split('\n').filter((z) => /pizza\s*:.*Panik:|ANR in |Process: |>>> /.test(z) && (meine.test(z) || /Panik:/.test(z)) && !z.includes(gewollt));
  ok(!boese.length, 'keine Panik, kein Absturz, kein „reagiert nicht“' + (boese.length ? '\n      ' + boese.slice(0, 10).join('\n      ') : ''));
  if (bilder && fehler) fs.writeFileSync(path.join(bilder, 'logcat.txt'), log);
})().catch((e) => { console.error(e); fehler++; }).finally(() => {
  try { for (const p of pakete) shell('pm', 'uninstall', p); } catch (e) { /* Gerät weg: steht schon oben */ }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fehler ? '\n' + fehler + ' Fehler' : '\nAlles gut.');
  process.exit(fehler ? 1 : 0);
});
