// Spielproben: Beispiele, wie ein Mensch sie spielt – dasselbe Projekt, andere Eingaben als in pruefung/. Eine Probe darf
// Textstellen ersetzen (anderer Startwert) und Zeilen anhängen, die den Zustand nach dem Schließen ausgeben.
// Aufgerufen von run-tests.js (Gruppe beispiele): [{ name, pruefe() }], pruefe wirft bei einem Fehler.
'use strict';
const P = require('../site/js/pizza.js');
const BSP = require('../scripts/beispiele.js');

const BEISPIELE = new Map(BSP.leseBeispiele().map((b) => [b.name, b]));
const soll = (gut, text) => { if (!gut) throw new Error(text); };

function spiele(name, { ersetze = [], ende = '', dateien: extra = {}, ereignisse = [], eingabe, vorrat, echtzeit, saat } = {}) {
  const b = BEISPIELE.get(name);
  const { hauptdatei } = b.programm;
  const dateien = Object.assign({}, b.programm.dateien, extra);
  for (const [pfad, alt, neu] of ersetze) {
    soll(dateien[pfad].includes(alt), pfad + ': Textstelle fehlt: ' + alt);
    dateien[pfad] = dateien[pfad].replace(alt, () => neu);
  }
  dateien[hauptdatei] += '\n' + ende + '\n';
  const o = Object.assign({}, b.optionen, { maxSchritte: 2e9, uiEreignisse: [...ereignisse, { typ: 'geschlossen' }] });
  if (eingabe !== undefined) o.eingabe = eingabe;
  if (vorrat) o.vorrat = vorrat;
  if (echtzeit) o.echtzeit = echtzeit;
  if (saat !== undefined) o.zufallsSaat = saat;
  const r = P.run({ dateien, hauptdatei }, o);
  soll(r.exitCode === 0, 'Exit-Code ' + r.exitCode + ': ' + r.ereignisse.filter((e) => e.typ === 'fehler' || e.typ === 'panik').map((e) => e.text || e.meldung).join(' '));
  const zeilen = r.ereignisse.filter((e) => e.typ === 'ausgabe').map((e) => e.text);
  return { r, zeilen, letzte: zeilen[zeilen.length - 1], text: zeilen.join('\n') };
}

// Theke: alle Bauteile nach dem Lauf (id → Bauteil)
function theke(r) {
  const teile = new Map();
  const ein = (k) => { teile.set(k.id, k); (k.kinder || []).forEach(ein); };
  for (const { nachricht: m } of r.ereignisse.filter((e) => e.typ === 'ui')) {
    if (m.op === 'baum') ein(m.wurzel);
    for (const a of m.aenderungen || []) { (a.kinder || []).forEach(ein); Object.assign(teile.get(a.id) || {}, a); }
  }
  return teile;
}

const takte = (n, mehr = {}) => Array(Math.ceil(n / 4)).fill(Object.assign({ typ: 'takt', anzahl: 4 }, mehr));
// Eingaben bleiben gehalten, bis das nächste Ereignis sie nennt – darum räumen druck und mausKlick selbst auf
const druck = (...tasten) => [{ typ: 'takt', anzahl: 1, tasten }, { typ: 'takt', anzahl: 1, tasten: [] }];
const mausKlick = (x, y) => [0, 1, 0].map((knoepfe) => ({ typ: 'takt', anzahl: 1, maus: [x, y], knoepfe }));
const klick = (id) => ({ typ: 'klick', id });
const tick = (anzahl) => ({ typ: 'takt', id: 'takt', anzahl });
const reiter = (wert) => ({ typ: 'aenderung', id: 'reiter', wert });
const IMPERIUM = 'idle/idle-pizza-imperium';
const SPIELSTART = ['hauptgang.pizza', 'theke.bediene();', null];
const imperium = (davor, ereignisse, ende) => spiele(IMPERIUM, {
  ersetze: [[SPIELSTART[0], SPIELSTART[1], davor + '\n' + SPIELSTART[1]]], ereignisse, ende,
});

const PROBEN = {
  'theke: Neueröffnung aus Nonnas Urlaub behält Rezeptbuch und Lehrlinge': () => {
    const { letzte } = imperium('spiel.talente = ["sparstrumpf", "gedächtnis"]; spiel.seite = 8; spiel.modus = "urlaub"; spiel.setzeRundeZurück("");',
      [], 'Bote.sage((spiel.modus + "|" + spiel.seite + "|" + spiel.finde("lehrling").anzahl));');
    soll(/^\|8\|10$/.test(letzte), 'Runde nach dem Urlaub: ' + letzte);
  },
  'theke: Nonna im Urlaub, schon beim Start wirkt kein Geheimrezept': () => {
    // Stand: Modus|Rezeptbuch|Lehrling|Steinofen|Roller|Wuppertal
    const stand = `Bote.sage((spiel.modus + "|" + spiel.seite + "|" + ["lehrling", "steinofen", "roller", "wuppertal"].belege((k) -> (spiel.finde(k).anzahl)).verbinde("|")));`;
    const alle = 'spiel.talente = ["sparstrumpf", "erbstück", "gedächtnis"]; spiel.filialen = 1; spiel.sterne = 3; spiel.sterneAllzeit = 3; spiel.sterneVergeben = 3; spiel.seite = 8;\n';
    const nach = (weiter) => imperium(alle + weiter, [], stand).letzte;
    const start = (h) => `spiel.geschafft = spiel.HERAUSFORDERUNGEN.filtere((h) -> (h.schlüssel != "${h}")).belege((h) -> (h.schlüssel)); spiel.starte(spiel.herausforderung("${h}"));\n`;
    const urlaub = start('urlaub');
    soll(nach(urlaub) === 'urlaub|0|0|0|0|0', 'Start im Urlaub: ' + nach(urlaub));
    soll(nach(start('inflation')) === 'inflation|8|10|5|10|1', 'andere Herausforderung: ' + nach(start('inflation')));
    // Aufgeben: Die Runde geht weiter, wie sie ist; ab der nächsten wirkt wieder alles
    const danach = nach(urlaub + 'spiel.gibAuf(); spiel.seite = 8; spiel.umsatzKette = 1_000_000_000; spiel.neueröffnung();');
    soll(danach === '|8|10|5|10|1', 'Neueröffnung nach dem Aufgeben: ' + danach);
    const mittendrin = nach(urlaub + 'spiel.seite = 8; spiel.umsatzKette = 1_000_000_000; spiel.neueröffnung();');
    soll(mittendrin === '|8|10|5|10|1', 'Neueröffnung aus dem Urlaub: ' + mittendrin);
    // Ein alter Stand mitten im Urlaub (mit den Startgebäuden von früher) lädt unverändert
    const alt = nach('spiel.modus = "urlaub"; spiel.finde("lehrling").setzeAnzahl(10); spiel.ladeAus(spiel.alsSpeisekarte());');
    soll(alt === 'urlaub|8|10|0|0|0', 'alter Spielstand: ' + alt);
  },
  'theke: Neu anfangen beendet ein laufendes Minispiel': () => {
    const { letzte } = imperium('', [reiter(3), klick('mini-teig'), tick(1), reiter(5), klick('neu-anfangen'), klick('neu-anfangen'), reiter(3), ...Array(90).fill(tick(1))],
      'Bote.sage((ecke.läuft + "|" + spiel.minispieleGespielt + "|" + spiel.geld));');
    soll(letzte === '|0|0', 'nach dem Neuanfang: ' + letzte);
  },
  'theke: Weinkeller und Garten zeigen, was sie wirklich bringen': () => {
    const { letzte } = imperium('', [], `spiel.forschung = ["sommelier", "gewächshaus"];
Bote.sage((spiel.getränkeBonus() + "|" + spiel.gartenHöchstens()));`);
    soll(letzte === '1.25|62.5', 'Bonus|Grenze: ' + letzte);
  },
  'theke: Sonderschicht kühlt nach dem Neuladen weiter ab': () => {
    const a = spiele(IMPERIUM, { ereignisse: [klick('sonderschicht'), tick(10)], echtzeit: 1.8e12 });
    const lager = {};
    for (const e of a.r.ereignisse.filter((x) => x.typ === 'vorrat')) {
      const l = lager[e.name] = lager[e.name] || new Map();
      if (e.schluessel === null) l.clear(); else if (e.wert === null) l.delete(e.schluessel); else l.set(e.schluessel, e.wert);
    }
    const vorrat = Object.fromEntries(Object.entries(lager).map(([k, v]) => [k, [...v]]));
    const knopf = (nach) => theke(spiele(IMPERIUM, { vorrat, echtzeit: 1.8e12 + nach }).r).get('sonderschicht');
    soll(knopf(2000).aktiv === false, 'nach 2 s: ' + JSON.stringify(knopf(2000)));
    soll(knopf(300000).aktiv !== false, 'nach 5 min: ' + JSON.stringify(knopf(300000)));
  },
  'theke: Kettengründung, Einzahl bei einer neuen Filiale': () => {
    for (const [filialen, text] of [[5, '1 neue Filiale – jetzt 6'], [4, '2 neue Filialen – jetzt 6']]) {
      const { letzte } = imperium(`spiel.sterne = 100; spiel.sterneVergeben = 100; spiel.sterneAllzeit = 100; spiel.filialen = ${filialen};
spiel.franchise(); margherita kunde = spiel.nachricht;`, [], 'Bote.sage((kunde));');
      soll(letzte.includes('gegründet! ' + text + ','), letzte);
    }
  },
  'theke: Hallo Theke, von vorn ist nicht mehr rot': () => {
    const { r } = spiele('theke/hallo-theke', { ereignisse: [...Array(10).fill(klick('backen')), klick('zurueck')] });
    soll(theke(r).get('gruss').stil.farbe === 'normal', JSON.stringify(theke(r).get('gruss')));
  },
  'theke: Pizzarechner bestellt nur Gültiges': () => {
    for (const wert of ['abc', '', '0', '2,5']) {
      const { text } = spiele('theke/pizzarechner', { ereignisse: [{ typ: 'aenderung', id: 'anzahl', wert }] });
      soll(text.includes('Nichts bestellt.') && !text.includes('Bestellt:'), wert + ' → ' + text);
    }
  },
  'herd: Kistenturm steht, bis ihn etwas trifft': () => {
    soll(/ 0 von 16 /.test(spiele('herd/kistenturm', { ereignisse: takte(900) }).letzte), 'der Turm fällt von allein');
    soll(/ 0 von 16 /.test(spiele('herd/kistenturm', { ereignisse: [...takte(60), ...druck('Leertaste'), ...takte(600)] }).letzte), 'der neue Turm fällt von allein');
    const wurf = spiele('herd/kistenturm', { ereignisse: [...takte(60), ...mausKlick(480, 270), ...takte(300)] }).letzte;
    soll(/^.*1 W/.test(wurf) && !/ 0 von 16 /.test(wurf), 'ein Treffer muss Kartons werfen: ' + wurf);
  },
  'herd: Hüpfwelt, alle Pizzen erreichbar': () => {
    // der ganze Weg von Hand: [Taste, Anlauf, Sprung, weiter in der Luft] in Takten, danach auslaufen bis zur Ruhe
    const lauf = (taste, n) => takte(n, { tasten: taste });
    const WEG = [['', 0, 0, 0], ['R', 0, 1, 20], ['R', 8, 1, 32], ['R', 0, 1, 48], ['R', 52, 0, 0], ['R', 0, 1, 48], ['R', 8, 1, 48], ['R', 8, 1, 48], ['R', 0, 1, 48],
      ['R', 8, 1, 48], ['R', 0, 1, 48], ['R', 20, 0, 0], ['R', 52, 0, 0], ['L', 36, 0, 0], ['R', 60, 0, 0]];
    const ereignisse = WEG.flatMap(([t, anlauf, sprung, weiter]) => {
      const seite = t === 'R' ? ['Rechts'] : t === 'L' ? ['Links'] : [];
      return [...lauf([], 4), ...lauf(seite, anlauf), ...(sprung ? [{ typ: 'takt', anzahl: 2, tasten: ['Hoch', ...seite] }] : []), ...lauf(seite, weiter), ...lauf([], sprung ? 64 : 24)];
    });
    const { letzte } = spiele('herd/huepfwelt', { ereignisse });
    soll(letzte.startsWith('Pizzen: 8 von 8, geliefert: ja'), letzte);
  },
  'herd: Konfigurator, Tafel bleibt im Bild, neuer Belag muss noch einmal backen': () => {
    const TAFEL = ['hauptgang.pizza', 'herd.backe(() -> {', 'tafel.setzeLage(900, -400);\nherd.backe(() -> {'];
    const weg = spiele('herd/konfigurator', { ersetze: [TAFEL], ereignisse: takte(4) }).letzte;
    soll(weg.endsWith('Tafel bei 440/150'), weg);
    const ende = 'Bote.sage((status.text().inhalt() + "|" + backofen.wert()));';
    const eins = [...mausKlick(303, 198), ...mausKlick(407, 238), ...takte(100)];
    soll(spiele('herd/konfigurator', { ereignisse: eins, ende }).letzte === 'Fertig: 1 Belag, 90 mm|1', 'gebacken');
    soll(spiele('herd/konfigurator', { ereignisse: [...eins, ...mausKlick(303, 198), ...takte(4)], ende }).letzte === 'Bereit für den Ofen|0', 'nachbelegt');
  },
  'herd: Buchstabentasten auch mit Umschalt- oder Feststelltaste': () => {
    // jede Taste klein und groß: Beide Anschläge müssen den Wert ändern
    const faelle = { klavier: { a: 'gespielt' }, hafen: { w: 'wasser.wellen()' }, werkstatt: { n: 'holz.normalStaerke()', f: 'blatt.beidseitig()', l: 'deckelZiel' },
      puppenbuehne: { l: 'puppe.tempo()' }, tanzfiguren: { l: 'puppen.stück(2).tempo()' }, pizzeria: { o: 'ofenZiel', k: 'kuehlZiel', t: 'farbe' },
      teigball: { a: 'altX', d: 'altX', w: 'altZ', s: 'altZ' }, teigfaenger: { a: 'richtung', d: 'richtung' } };
    for (const [spiel, tasten] of Object.entries(faelle)) {
      const namen = Object.keys(tasten).flatMap((t) => [t, t.toUpperCase()]);
      // der Zustand am Anfang jedes Takts: vor dem Anschlag und im Takt danach
      const { zeilen } = spiele('herd/' + spiel, { ersetze: [['hauptgang.pizza', 'herd.backe(() -> {', `herd.backe(() -> {\n    Bote.sage(("Takt:" + [${Object.values(tasten)}].verbinde("|")));`]],
        ereignisse: namen.flatMap((t) => druck(t)) });
      const stand = zeilen.filter((z) => z.startsWith('Takt:')).map((z) => z.slice(5).split('|'));
      namen.forEach((t, i) => {
        const spalte = i >> 1;
        soll(stand[2 * i][spalte] !== stand[2 * i + 1][spalte], `${spiel}: Taste ${t} wirkt nicht`);
      });
    }
  },
  'herd: Kulissen, Pause im Fangmoment verschluckt nichts': () => {
    // zu jedem Takt einmal pausieren und weiterspielen: Der Fang zählt immer
    const lauf = (wann) => spiele('herd/kulissen', { ereignisse: [...druck('Leertaste'), ...Array(wann).fill({ typ: 'takt', anzahl: 1 }), ...(wann < 260 ? druck('Leertaste') : []), ...(wann < 260 ? druck('Leertaste') : []),
      ...Array(260 - wann).fill({ typ: 'takt', anzahl: 1 })], ende: 'Bote.sage(("" + gefangen));' });
    const ohne = lauf(260).letzte;
    soll(Number(ohne) > 0, 'ohne Pause nichts gefangen');
    for (let w = 130; w < 250; w++) { const g = lauf(w).letzte; soll(g === ohne, 'Pause nach Takt ' + w + ': ' + g + ' statt ' + ohne); }
  },
  'herd: Brunnenplatz, der Bote bleibt auf dem Platz': () => {
    for (const [taste, seite] of [['Links', -1], ['Rechts', 1]]) {
      const x = Number(spiele('herd/brunnenplatz', { ereignisse: takte(600, { tasten: [taste] }), ende: 'Bote.sage(("" + bote.x()));' }).letzte);
      soll(x * seite > 17 && x * seite <= 18, taste + ': x = ' + x);
    }
  },
  'herd: Hafen, höchstens 30 geworfene Kisten': () => {
    const { letzte } = spiele('herd/hafen', { ereignisse: Array(35).fill(druck('Leertaste')).flat(), ende: 'Bote.sage((wurf + "|" + geworfen.länge() + "|" + geworfen.filtere((k) -> k.entfernt()).länge()));' });
    soll(letzte === '35|30|0', letzte);
  },
  'herd: Teigball, das Ergebnis bleibt nach dem Sieg stehen': () => {
    const { letzte } = spiele('herd/teigball', { ersetze: [['hauptgang.pizza', 'herd.backe(() -> {', 'fertig = ja; melde("Buon appetito!", 100000); ball.setzeLage(8.95, 0.5, 0); lauf.setzeTempoX(5);\nherd.backe(() -> {']],
      ereignisse: takte(120), ende: 'Bote.sage((meldungText.text().inhalt() + "|" + takte + "|" + (ball.x().abs() < 8)));' });
    soll(letzte === 'Buon appetito!|0|ja', letzte);
  },
  'herd: Kamerafahrten kehren um, bevor die Szene zu Ende ist': () => {
    for (const [spiel, ende] of [['laternengasse', -20], ['lichterfest', -14.1], ['pizzakeller', -7.1], ['regenplatz', -2.1]]) {
      const { zeilen } = spiele('herd/' + spiel, { ersetze: [['hauptgang.pizza', 'funghi t = herd.zeit();', 'funghi t = herd.bildnummer() * 2;\n    Bote.sage(("z " + herd.kamera().z()));']], ereignisse: takte(120) });
      const z = zeilen.filter((x) => x.startsWith('z ')).map((x) => Number(x.slice(2))).slice(1);
      soll(z.length > 100 && Math.min(...z) >= ende && Math.min(...z) < ende + 3 && Math.max(...z) > 4, spiel + ': z von ' + Math.max(...z) + ' bis ' + Math.min(...z));
    }
  },
  'herd: Pizzaofen backt weiter, auch wenn Pizzen neben die Kiste fallen': () => {
    const { letzte } = spiele('herd/pizzaofen', { ereignisse: [...takte(120), ...Array(30).fill([...mausKlick(300, 100), { typ: 'takt', anzahl: 4 }]).flat(), ...takte(900)],
      ende: 'Bote.sage((geliefert + "|" + pizzen.länge() + "|" + pizzen.filtere((p) -> p.y() > 400).länge()));' });
    const [geliefert, unterwegs, unten] = letzte.split('|').map(Number);
    soll(unten === 0 && unterwegs < 12 && geliefert > 10, [geliefert, unterwegs, unten].join('|'));
  },
  'herd: Wiese, Q und E drehen auch im Spaziergang': () => {
    const blick = (tasten) => Number(spiele('herd/wiese', { ersetze: [['hauptgang.pizza', 'streu(halm, gras, 38000', 'streu(halm, gras, 100']], ereignisse: takte(40, { tasten }), ende: 'Bote.sage(("" + blick));' }).letzte);
    const [frei, q, e] = [blick([]), blick(['q']), blick(['e'])];
    soll(Math.abs(frei - 14) < 1e-6 && q === -100 && e === 100, [frei, q, e].join('|'));
  },
  'herd: Teigkugeln, Klicks wirken auch nach der vierzigsten Kugel': () => {
    const { letzte } = spiele('herd/teigkugeln', { ereignisse: Array(50).fill(mausKlick(320, 60)).flat(), ende: 'Bote.sage((geworfen + "|" + (kugeln.länge() <= 40)));' });
    soll(letzte === '53|ja', letzte);
  },
  'herd: Pizzeria und Werkstatt, Ziehen bis an den linken Rand': () => {
    for (const spiel of ['pizzeria', 'werkstatt']) {
      const zug = (xs) => Number(spiele('herd/' + spiel, { ereignisse: xs.map((x) => ({ typ: 'takt', anzahl: 1, maus: [x, 200], knoepfe: 1 })), ende: 'Bote.sage(("" + winkel));' }).letzte);
      const d = zug([100, 0, -20, -60]) - zug([100]);
      soll(Math.abs(d + 48) < 1e-6, spiel + ': ' + d + '° statt -48°');
    }
  },
  'herd: Münzen und Steuerung, die Figur bleibt im Bild': () => {
    const ort = (spiel, taste) => spiele('herd/' + spiel, { ereignisse: takte(400, { tasten: [taste] }), ende: 'Bote.sage((bote.x() + "|" + bote.y()));' }).letzte.split('|').map(Number);
    soll(ort('muenzen', 'Links')[0] === 16 && ort('muenzen', 'Rechts')[0] === 624, 'Münzen quer');
    soll(ort('muenzen', 'Hoch')[1] === 76 && ort('muenzen', 'Runter')[1] === 344, 'Münzen hoch');
    soll(ort('steuerung', 'Links')[0] === 20 && ort('steuerung', 'Rechts')[0] === 620, 'Steuerung');
  },
  'herd: Steuerung zeigt ganze Mauspunkte und ein Blatt': () => {
    const { text } = spiele('herd/steuerung', { ereignisse: [{ typ: 'takt', anzahl: 1, maus: [100.37, 50.81], knoepfe: 1 }], ende: 'Bote.sage((info.text().inhalt()));' });
    soll(text.endsWith('1 Basilikumblatt liegt herum.\nMaus: 100, 51 – 1 Blatt'), text);
  },
  'spiele: Tic-Tac-Toe macht nach zehn Partien Feierabend, bevor der Ofen ausgeht': () => {
    // mit dem normalen Schrittlimit; der Spieler tippt die Felder der Reihe nach und will immer weiterspielen
    let n = 0;
    const r = P.run(BEISPIELE.get('spiele/tictactoe').programm, { onEingabe: ({ prompt }) => (/Noch eine/.test(prompt) ? 'j' : String(n++ % 9 + 1)) });
    const text = r.ereignisse.filter((e) => e.typ === 'ausgabe').map((e) => e.text);
    soll(r.exitCode === 0 && /^Feierabend nach 10 Partien/.test(text[text.length - 1]), 'Exit-Code ' + r.exitCode + ', zuletzt: ' + text[text.length - 1]);
  },
  'raetsel: Lieferweg nennt die wirkliche Saat': () => {
    soll(spiele('raetsel/lieferweg', { saat: 7 }).zeilen[0] === '=== Die Altstadt (Saat 7) ===', 'Überschrift');
  },
  'grundlagen: Kiste verträgt Leerzeilen und andere Karten': () => {
    const { text } = spiele('grundlagen/kiste', { dateien: { 'daten/speisekarte.csv': 'Margherita;7.50\n\nFunghi;8.90\n\n' } });
    soll(text.includes('Alle zusammen (2 Sorten): 16,40 €'), text);
  },
  'spiele: Zahlenraten, eine Runde, ein Versuch': () => {
    let geheim = 0;
    for (let z = 1; z <= 100 && !geheim; z++) if (spiele('spiele/zahlenraten', { eingabe: [String(z), 'n'] }).text.includes('Richtig!')) geheim = z;
    const { letzte } = spiele('spiele/zahlenraten', { eingabe: [String(geheim), 'n'] });
    soll(letzte === 'Feierabend! 1 Runde, im Schnitt 1 Versuch pro Runde. Grazie!', letzte);
  },
};

module.exports = Object.entries(PROBEN).map(([name, pruefe]) => ({ name, pruefe }));
