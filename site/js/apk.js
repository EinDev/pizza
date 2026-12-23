/*
 * PizzaApk – baut im Browser aus der Android-Vorlage und einem .pkarton eine signierte, installierbare APK (UMD, ohne
 * Abhängigkeiten). Wird von js/exe.js erst geladen, wenn das Ziel `art: "apk"` hat; der Server macht dabei nichts.
 *
 *   PizzaApk.baue(vorlage, pkarton, optionen)   → Promise<Uint8Array>  (optionen.alsTeile: Uint8Array[] für `new Blob(teile)`,
 *                                                 spart auf Handys die Kopie der ganzen Datei)
 *     optionen: { name, projektId, schluessel, paket? (fester Paketname statt projektId), versionCode?, versionName?, symbol? (PNG-Bytes),
 *                 uebernahme? (`android.uebernahme` aus pizza.json, wird zu assets/uebernahme.json; K-190),
 *                 fehlerbericht? (false: die App zeichnet nichts auf und bietet „Fehler melden“ nicht an; K-191) }
 *   PizzaApk.anwendungsId(projektId)            → Promise<"pizza.app.p<hash>"> (gleiches Projekt = gleiche App)
 *   PizzaApk.paketname({ paket?, projektId? })  → Promise<string>: der feste Paketname (geprüft) oder die Kennung aus der Projekt-ID
 *   PizzaApk.anzeigename(name)                  → Name unter dem App-Symbol (bereinigt, ≤ 80 Zeichen, nie leer)
 *   PizzaApk.versionCode(letzter?)              → Nummer für den nächsten Bau: Minuten seit 2020, aber immer höher als `letzter`
 *   PizzaApk.pruefeUmgebung()                   → wirft (code KEIN_WEBCRYPTO, BROWSER_ZU_ALT), wenn hier keine APK gebaut werden kann
 *   PizzaApk.schluessel.holeOderErzeuge()       → Promise<Schluessel>; Schluessel = { privat, oeffentlich, zertifikat,
 *                                                 fingerabdruck, erstellt, dauerhaft, neu }
 *   PizzaApk.schluessel.sichern()               → Promise<Blob> (Sicherungsdatei, Name: PizzaApk.schluessel.DATEINAME)
 *   PizzaApk.schluessel.laden(datei, { ersetzen }?) → Promise<Schluessel>; datei = Blob/File, Bytes oder Text. Liegt schon ein
 *                                                 anderer Schlüssel hier, Fehler SCHLUESSEL_VORHANDEN, außer bei ersetzen: true
 *   Vorhandene Schlüssel (K-189), zusätzlich zum eigenen des Browsers; Schluessel hat dann auch { fremd: true, alias, art }:
 *   PizzaApk.schluessel.erkenne(bytes)          → 'sicherung' | 'p12'; wirft bei anderen Formaten (JKS, PEM) mit dem Umwandlungsbefehl
 *   PizzaApk.schluessel.oeffne(bytes, passwort) → Promise<Schluessel[]> aus einer PKCS#12-Datei (js/p12.js), noch nicht gemerkt
 *   PizzaApk.schluessel.merke(schluessel)       → Promise<Schluessel> (dauerhaft: false, wenn IndexedDB gesperrt ist)
 *   PizzaApk.schluessel.fremde()                → Promise<Schluessel[]>; vergiss(fingerabdruck) → Promise
 *
 * Fehler tragen `.code`: KEIN_WEBCRYPTO, BROWSER_ZU_ALT, VORLAGE_UNGUELTIG, SCHLUESSEL_UNGUELTIG, SCHLUESSEL_VORHANDEN, PASSWORT_FALSCH,
 * SYMBOL_UNGUELTIG, PAKET_UNGUELTIG.
 *
 * Ablauf: ZIP lesen → AndroidManifest.xml (Binär-XML) umschreiben → ZIP neu schreiben (feste Zeiten, Ausrichtung 4 Byte,
 * gespeicherte .so 16 KiB) → APK Signature Scheme v2 und v3 (ECDSA P-256 oder RSA, SHA-256, WebCrypto) → Datei.
 * Bis auf die Signatur (ECDSA würfelt) sind gleiche Eingaben byte-gleich.
 *
 * Der Schlüssel entsteht im Browser und liegt nur in dessen IndexedDB (Datenbank „pizza-android“). Android ersetzt eine
 * installierte App nur durch eine mit DEMSELBEN Zertifikat – deshalb wird es mitgesichert und nie neu ausgestellt. Vorhandene
 * Schlüssel liegen daneben als nicht auslesbare CryptoKeys mit ihrem Original-Zertifikat; das Passwort wird nirgends behalten.
 */
(function (wurzel, fabrik) {
  if (typeof module === 'object' && module.exports) module.exports = fabrik();
  else wurzel.PizzaApk = fabrik();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PAKET = 'pizza.vorlage', NAME = 'PIZZA_NAME', VERSION = 'PIZZA_VERSION'; // Platzhalter im Manifest der Vorlage
  const PROGRAMM = 'assets/programm.pkarton', UEBERNAHME = 'assets/uebernahme.json', OHNE_BERICHT = 'assets/ohne_fehlerbericht';
  const utf8 = new TextEncoder();

  function fehler(code, text) { const e = new Error(text); e.code = code; return e; }
  const vorlageFehler = (grund) => fehler('VORLAGE_UNGUELTIG', 'Die Android-Vorlage ist beschädigt oder passt nicht zu dieser Seite: ' + grund + '.');

  /** Liest aus der Vorlage; ein Zugriff neben die Daten (RangeError) heißt: sie ist beschädigt. */
  function lies(was, f) {
    try { return f(); } catch (e) { throw e.code ? e : vorlageFehler(was + ' ist unlesbar'); }
  }

  function alsBytes(x, was) {
    if (x instanceof Uint8Array) return x;
    if (x instanceof ArrayBuffer) return new Uint8Array(x);
    if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
    throw new TypeError('PizzaApk: ' + was + ' fehlt (Uint8Array/ArrayBuffer erwartet).');
  }
  const sicht = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  function verbinde(teile) {
    const aus = new Uint8Array(teile.reduce((s, t) => s + t.length, 0));
    let p = 0;
    for (const t of teile) { aus.set(t, p); p += t.length; }
    return aus;
  }
  const gleich = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const hex = (b) => Array.from(b, (x) => (x < 16 ? '0' : '') + x.toString(16)).join('');
  function zuBase64(b) { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); }
  /** Base64 und Base64url (JWK) → Bytes; wirft bei fremden Zeichen. */
  const vonBase64 = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const u32 = (n) => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24]);
  const u64 = (n) => verbinde([u32(n % 4294967296), u32(Math.floor(n / 4294967296))]);

  // ---------------------------------------------------------------- WebCrypto
  function krypto() {
    const c = typeof crypto !== 'undefined' ? crypto : null;
    if (!c || !c.subtle) {
      throw fehler('KEIN_WEBCRYPTO', 'Android-Apps müssen signiert sein, und signieren kann der Browser nur auf einer sicheren Seite. ' +
        'Bitte den Playground über https:// oder auf demselben Rechner über http://localhost öffnen.');
    }
    return c;
  }
  const sha256 = async (b) => new Uint8Array(await krypto().subtle.digest('SHA-256', b));
  const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' };
  const SIGNATUR = { name: 'ECDSA', hash: 'SHA-256' };

  let crcTabelle = null;
  function crc32(b) {
    if (!crcTabelle) {
      crcTabelle = new Int32Array(256);
      for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; crcTabelle[i] = c; }
    }
    let c = -1;
    for (let i = 0; i < b.length; i++) c = crcTabelle[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  }

  // ---------------------------------------------------------------- ZIP
  /** Einträge aus dem zentralen Verzeichnis: { name, roh (Namensbytes), utf8, methode, crc, groesse, daten (wie gespeichert) }. */
  function leseZip(b) {
    const v = sicht(b);
    let ende = -1;
    for (let i = b.length - 22; i >= 0 && i >= b.length - 22 - 0xffff; i--) {
      if (v.getUint32(i, true) === 0x06054b50 && i + 22 + v.getUint16(i + 20, true) === b.length) { ende = i; break; }
    }
    if (ende < 0) throw vorlageFehler('kein vollständiges ZIP-Archiv');
    const anzahl = v.getUint16(ende + 10, true), vzLaenge = v.getUint32(ende + 12, true), vzStart = v.getUint32(ende + 16, true);
    if (anzahl === 0xffff || vzStart + vzLaenge > ende) throw vorlageFehler('das ZIP-Verzeichnis ist ungültig');
    const liste = [], namen = new Set();
    let p = vzStart;
    for (let i = 0; i < anzahl; i++) {
      if (p + 46 > vzStart + vzLaenge || v.getUint32(p, true) !== 0x02014b50) throw vorlageFehler('das ZIP-Verzeichnis ist ungültig');
      const flaggen = v.getUint16(p + 8, true), methode = v.getUint16(p + 10, true);
      const gepackt = v.getUint32(p + 20, true), groesse = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), kopf = v.getUint32(p + 42, true);
      const roh = b.subarray(p + 46, p + 46 + nl), name = new TextDecoder().decode(roh);
      if (flaggen & 1 || (methode !== 0 && methode !== 8) || (methode === 0 && gepackt !== groesse)) throw vorlageFehler('„' + name + '“ ist unlesbar gepackt');
      if (namen.has(name)) throw vorlageFehler('„' + name + '“ ist doppelt enthalten');
      if (kopf + 30 > vzStart || v.getUint32(kopf, true) !== 0x04034b50) throw vorlageFehler('„' + name + '“ fehlt');
      const start = kopf + 30 + v.getUint16(kopf + 26, true) + v.getUint16(kopf + 28, true);
      if (start + gepackt > vzStart) throw vorlageFehler('„' + name + '“ ist abgeschnitten');
      namen.add(name);
      liste.push({ name, roh, utf8: flaggen & 0x800, methode, crc: v.getUint32(p + 16, true), groesse, daten: b.subarray(start, start + gepackt) });
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return liste;
  }

  const gespeichert = (name, daten) => ({ name, roh: utf8.encode(name), utf8: 0, methode: 0, crc: crc32(daten), groesse: daten.length, daten });

  /** Früher Chromium kennt DecompressionStream, aber kein „deflate-raw“ (der Konstruktor wirft). */
  function entpacker() {
    try { return new DecompressionStream('deflate-raw'); } catch (e) {
      throw fehler('BROWSER_ZU_ALT', 'Dieser Browser ist zu alt, um Android-Apps zu bauen. Aktualisiere ihn oder nimm einen anderen.');
    }
  }

  async function entpacke(e) {
    let aus = e.daten;
    if (e.methode === 8) {
      if (e.groesse > 1 << 22) throw vorlageFehler('„' + e.name + '“ ist zu groß');
      const strom = entpacker();
      try {
        aus = new Uint8Array(await new Response(new Blob([e.daten]).stream().pipeThrough(strom)).arrayBuffer());
      } catch (x) { throw vorlageFehler('„' + e.name + '“ lässt sich nicht entpacken'); }
    }
    if (aus.length !== e.groesse || crc32(aus) !== e.crc) throw vorlageFehler('„' + e.name + '“ hat eine falsche Prüfsumme');
    return aus;
  }

  /** Schreibt die Einträge als ZIP: { inhalt: Teile bis zum Verzeichnis, laenge, verzeichnis, ende (Offset noch ohne Signatur) }. */
  function schreibeZip(liste) {
    const inhalt = [], verzeichnis = [];
    let pos = 0;
    for (const e of liste) {
      // Gespeicherte Bibliotheken lädt Android direkt aus der APK (mmap, bis 16-KiB-Seiten), alles andere Gespeicherte braucht 4 Byte.
      const raster = e.methode ? 1 : /\.so$/.test(e.name) ? 16384 : 4;
      const ohne = pos + 30 + e.roh.length;
      let extra = 0;
      if (ohne % raster) { extra = 6; while ((ohne + extra) % raster) extra++; } // Extrafeld 0xd935 wie bei apksigner: Raster, dann Nullen
      const kopf = new Uint8Array(30 + e.roh.length + extra), v = sicht(kopf);
      const gemeinsam = (z, p) => { // ab „benötigte Version“ gleich in Kopf und Verzeichnis
        z.setUint16(p, e.methode ? 20 : 10, true); z.setUint16(p + 2, e.utf8, true); z.setUint16(p + 4, e.methode, true);
        z.setUint16(p + 8, 0x0221, true); // 1. Januar 1981 wie bei aapt2/apksigner
        z.setUint32(p + 10, e.crc, true); z.setUint32(p + 14, e.daten.length, true); z.setUint32(p + 18, e.groesse, true);
        z.setUint16(p + 22, e.roh.length, true);
      };
      v.setUint32(0, 0x04034b50, true); gemeinsam(v, 4); v.setUint16(28, extra, true);
      kopf.set(e.roh, 30);
      if (extra) { const p = 30 + e.roh.length; v.setUint16(p, 0xd935, true); v.setUint16(p + 2, extra - 4, true); v.setUint16(p + 4, raster, true); }
      const vz = new Uint8Array(46 + e.roh.length), w = sicht(vz);
      w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); gemeinsam(w, 6); w.setUint32(42, pos, true);
      vz.set(e.roh, 46);
      verzeichnis.push(vz);
      inhalt.push(kopf, e.daten);
      pos += kopf.length + e.daten.length;
    }
    const vz = verbinde(verzeichnis);
    if (pos + vz.length > 0x7fffffff) throw new Error('Das Programm ist für eine Android-App zu groß (mehr als 2 GB).');
    const ende = new Uint8Array(22), v = sicht(ende);
    v.setUint32(0, 0x06054b50, true); v.setUint16(8, liste.length, true); v.setUint16(10, liste.length, true);
    v.setUint32(12, vz.length, true); v.setUint32(16, pos, true);
    return { inhalt, laenge: pos, verzeichnis: vz, ende };
  }

  // ---------------------------------------------------------------- Binäre Ressourcen (Manifest, resources.arsc)
  /** Chunk an Position p: { art, kopf, ende }; prüft die Grenzen. */
  function chunk(v, p, grenze) {
    if (p + 8 > grenze) throw vorlageFehler('die Ressourcen sind abgeschnitten');
    const art = v.getUint16(p, true), kopf = v.getUint16(p + 2, true), groesse = v.getUint32(p + 4, true);
    if (kopf < 8 || groesse < kopf || p + groesse > grenze) throw vorlageFehler('die Ressourcen sind abgeschnitten');
    return { art, kopf, ende: p + groesse };
  }

  /** Textvorrat ab p → { texte, ende, ersetze(Map index → text) → Uint8Array }. */
  function textvorrat(b, p, grenze) {
    const v = sicht(b), c = chunk(v, p, grenze);
    if (c.art !== 1 || c.kopf < 28) throw vorlageFehler('der Textvorrat fehlt');
    const anzahl = v.getUint32(p + 8, true), stile = v.getUint32(p + 12, true), flaggen = v.getUint32(p + 16, true);
    const start = p + v.getUint32(p + 20, true), istUtf8 = !!(flaggen & 0x100);
    const stuecke = [], texte = [];
    for (let i = 0; i < anzahl; i++) {
      const anfang = start + v.getUint32(p + c.kopf + 4 * i, true);
      let q = anfang;
      const laenge = istUtf8
        ? () => { const x = b[q++]; return x & 0x80 ? ((x & 0x7f) << 8) | b[q++] : x; }
        : () => { const x = v.getUint16(q, true); q += 2; if (!(x & 0x8000)) return x; q += 2; return (x & 0x7fff) * 65536 + v.getUint16(q - 2, true); };
      let n = laenge();
      if (istUtf8) n = laenge(); else n *= 2;
      if (!(q + n < c.ende)) throw vorlageFehler('der Textvorrat ist abgeschnitten');
      texte.push(new TextDecoder(istUtf8 ? 'utf-8' : 'utf-16le').decode(b.subarray(q, q + n)));
      stuecke.push(b.subarray(anfang, q + n + (istUtf8 ? 1 : 2)));
    }
    function kodiere(t) {
      const zahl8 = (n) => (n > 0x7f ? [0x80 | (n >> 8), n & 255] : [n]);
      if (istUtf8) { const d = utf8.encode(t); return new Uint8Array([...zahl8(t.length), ...zahl8(d.length), ...d, 0]); }
      const aus = new Uint8Array(2 * t.length + 4), w = sicht(aus);
      w.setUint16(0, t.length, true);
      for (let i = 0; i < t.length; i++) w.setUint16(2 + 2 * i, t.charCodeAt(i), true);
      return aus;
    }
    return {
      texte, ende: c.ende,
      ersetze(neu) {
        if (stile) throw vorlageFehler('das Manifest hat Textstile');
        const teile = stuecke.map((s, i) => (neu.has(i) ? kodiere(neu.get(i)) : s));
        const kopf = new Uint8Array(28 + 4 * anzahl), w = sicht(kopf);
        let laenge = 0;
        teile.forEach((t, i) => { w.setUint32(28 + 4 * i, laenge, true); laenge += t.length; });
        const luecke = -laenge & 3;
        w.setUint16(0, 1, true); w.setUint16(2, 28, true); w.setUint32(4, kopf.length + laenge + luecke, true);
        w.setUint32(8, anzahl, true); w.setUint32(16, flaggen & ~1, true); w.setUint32(20, kopf.length, true); // 1 = sortiert, gilt nicht mehr
        return verbinde([kopf, ...teile, new Uint8Array(luecke)]);
      },
    };
  }

  // Ressourcen-IDs der Attribute (android.R.attr)
  const A_LABEL = 0x01010001, A_ICON = 0x01010002, A_VERSIONCODE = 0x0101021b, A_VERSIONNAME = 0x0101021c, A_ROUNDICON = 0x0101052c, A_DRAWABLE = 0x01010199;

  /**
   * Geht alle Attribute eines Binär-XML durch: jedes({ element, name, id (android.R.attr oder 0), art, wert, v, p (Attribut in v) }).
   * → { kopf, vorrat, rest }: Wurzelkopf, Textvorrat und Kopie des Restes (`v` ist die Sicht darauf, also änderbar)
   */
  function durchlaufe(b, was, jedes) {
    const wurzel = chunk(sicht(b), 0, b.length);
    if (wurzel.art !== 3) throw vorlageFehler(was + ' ist kein Binär-XML');
    const vorrat = textvorrat(b, wurzel.kopf, wurzel.ende), t = vorrat.texte;
    const rest = b.slice(vorrat.ende, wurzel.ende), v = sicht(rest), ids = [];
    for (let p = 0; p < rest.length;) {
      const c = chunk(v, p, rest.length);
      if (c.art === 0x0180) for (let q = p + c.kopf; q + 4 <= c.ende; q += 4) ids.push(v.getUint32(q, true));
      if (c.art === 0x0102) { // Element-Anfang
        const e = p + c.kopf, element = t[v.getUint32(e + 4, true)];
        const start = e + v.getUint16(e + 8, true), groesse = v.getUint16(e + 10, true), anzahl = v.getUint16(e + 12, true);
        if (start + groesse * anzahl > c.ende || (anzahl && groesse < 20)) throw vorlageFehler(was + ' ist abgeschnitten');
        for (let i = 0; i < anzahl; i++) {
          const a = start + i * groesse, n = v.getUint32(a + 4, true);
          jedes({ element, name: t[n], id: ids[n] || 0, art: rest[a + 15], wert: v.getUint32(a + 16, true), v, p: a }, t);
        }
      }
      p = c.ende;
    }
    return { kopf: b.slice(0, wurzel.kopf), vorrat, rest };
  }

  /** Setzt Paket, Name und Version im Binär-XML. → { bytes, symbole: Ressourcen-IDs der App-Symbole } */
  function setzeManifest(b, { paket, name, versionCode, versionName }) {
    const neu = new Map(), symbole = new Set(), gesetzt = new Set();
    const { kopf, vorrat, rest } = durchlaufe(b, 'AndroidManifest.xml', (a, t) => {
      const text = a.art === 3 ? t[a.wert] : null, manifest = a.element === 'manifest';
      const setze = (was, neuerText) => { neu.set(a.wert, neuerText); gesetzt.add(was); };
      if (manifest && !a.id && a.name === 'package' && text === PAKET) setze('package', paket);
      else if (manifest && a.id === A_VERSIONNAME && text === VERSION) setze('versionName', versionName);
      else if (a.id === A_LABEL && text === NAME) setze('label', name);
      else if (manifest && a.id === A_VERSIONCODE && a.art >= 0x10 && a.art <= 0x1f) {
        a.v.setUint32(a.p + 8, 0xffffffff, true); a.v.setUint32(a.p + 16, versionCode, true); gesetzt.add('versionCode');
      } else if ((a.id === A_ICON || a.id === A_ROUNDICON) && a.art === 1) symbole.add(a.wert);
    });
    for (const was of ['package', 'label', 'versionCode', 'versionName']) if (!gesetzt.has(was)) throw vorlageFehler('im Manifest fehlt der Platzhalter für ' + was);
    const pool = vorrat.ersetze(neu);
    sicht(kopf).setUint32(4, kopf.length + pool.length + rest.length, true);
    return { bytes: verbinde([kopf, pool, rest]), symbole };
  }

  /** Dateipfade einer Datei-Ressource in allen Konfigurationen (resources.arsc). */
  function ressourcenPfade(b, id) {
    const v = sicht(b), tabelle = chunk(v, 0, b.length), pfade = new Set();
    if (tabelle.art !== 2) throw vorlageFehler('resources.arsc ist ungültig');
    const vorrat = textvorrat(b, tabelle.kopf, tabelle.ende);
    for (let p = vorrat.ende; p < tabelle.ende;) {
      const paket = chunk(v, p, tabelle.ende);
      if (paket.art === 0x0200 && v.getUint32(p + 8, true) === id >>> 24) {
        for (let q = p + paket.kopf; q < paket.ende;) {
          const typ = chunk(v, q, paket.ende), nr = id & 0xffff;
          if (typ.art === 0x0201 && b[q + 8] === ((id >>> 16) & 255)) {
            if (b[q + 9]) throw vorlageFehler('resources.arsc ist unbekannt gepackt'); // „sparse“/„offset16“ gibt es nur auf Wunsch
            const versatz = nr < v.getUint32(q + 12, true) ? v.getUint32(q + typ.kopf + 4 * nr, true) : 0xffffffff;
            if (versatz !== 0xffffffff) {
              const e = q + v.getUint32(q + 16, true) + versatz;
              if (e + 16 > typ.ende || v.getUint16(e + 2, true) & 9 || b[e + 11] !== 3) throw vorlageFehler('das App-Symbol ist keine Datei');
              pfade.add(vorrat.texte[v.getUint32(e + 12, true)]);
            }
          }
          q = typ.ende;
        }
      }
      p = paket.ende;
    }
    return pfade;
  }

  /** Vordergrund eines adaptiven Symbols (<adaptive-icon> als Binär-XML) → Ressourcen-IDs. */
  function vordergrund(b, datei) {
    const ids = [];
    durchlaufe(b, datei, (a) => { if (a.element === 'foreground' && a.id === A_DRAWABLE && a.art === 1) ids.push(a.wert); });
    return ids;
  }

  function pruefeSymbol(png) {
    const kaputt = (grund) => fehler('SYMBOL_UNGUELTIG', 'Das App-Symbol ist unbrauchbar: ' + grund + '.');
    const kopf = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], v = sicht(png);
    if (png.length < 57 || !kopf.every((x, i) => png[i] === x) || v.getUint32(12) !== 0x49484452) throw kaputt('es ist keine PNG-Datei');
    const breite = v.getUint32(16), hoehe = v.getUint32(20);
    if (!breite || breite !== hoehe || breite > 1024) throw kaputt('es muss quadratisch und höchstens 1024 × 1024 Punkte groß sein (hier ' + breite + ' × ' + hoehe + ')');
    for (let p = 8; ;) {
      const n = p + 12 <= png.length ? v.getUint32(p) : Infinity;
      if (p + 12 + n > png.length || crc32(png.subarray(p + 4, p + 8 + n)) !== v.getUint32(p + 8 + n)) throw kaputt('die PNG-Datei ist beschädigt');
      if (v.getUint32(p + 4) === 0x49454e44) return; // IEND
      p += 12 + n;
    }
  }

  // ---------------------------------------------------------------- DER und X.509
  function der(art, ...teile) {
    const d = verbinde(teile), n = d.length;
    const laenge = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255];
    return verbinde([new Uint8Array([art, ...laenge]), d]);
  }
  /** Vorzeichenlose Zahl als INTEGER (führende Nullen weg, Null davor bei gesetztem obersten Bit). */
  function derZahl(b) {
    let i = 0;
    while (i < b.length - 1 && !b[i]) i++;
    return der(2, new Uint8Array(b[i] & 0x80 ? 1 : 0), b.subarray(i));
  }
  const derText = (art, s) => der(art, utf8.encode(s));
  /** Inhalt des DER-Elements an p: { art, von, bis }. */
  function derLies(b, p) {
    let n = b[p + 1], von = p + 2;
    if (n & 0x80) { let k = n & 0x7f; if (k < 1 || k > 2) throw new Error('DER'); n = 0; while (k--) n = n * 256 + b[von++]; }
    if (!(von + n <= b.length)) throw new Error('DER');
    return { art: b[p], p, von, bis: von + n };
  }
  function derKinder(b, e) {
    const aus = [];
    for (let p = e.von; p < e.bis;) { const k = derLies(b, p); aus.push(k); p = k.bis; }
    return aus;
  }

  // SubjectPublicKeyInfo für P-256 bis vor die 64 Byte x‖y; AlgorithmIdentifier ecdsa-with-SHA256
  const SPKI_KOPF = new Uint8Array([0x30, 0x59, 0x30, 0x13, 6, 7, 0x2a, 0x86, 0x48, 0xce, 0x3d, 2, 1, 6, 8, 0x2a, 0x86, 0x48, 0xce, 0x3d, 3, 1, 7, 3, 0x42, 0, 4]);
  const ECDSA_SHA256 = new Uint8Array([0x30, 10, 6, 8, 0x2a, 0x86, 0x48, 0xce, 0x3d, 4, 3, 2]);

  const istRsa = (privat) => privat.algorithm.name === 'RSASSA-PKCS1-v1_5';
  /** WebCrypto liefert bei ECDSA r‖s, X.509 und APK wollen SEQUENCE { r, s }; RSA (PKCS#1 v1.5) passt so. */
  async function signiere(privat, daten) {
    if (istRsa(privat)) return new Uint8Array(await krypto().subtle.sign('RSASSA-PKCS1-v1_5', privat, daten));
    const s = new Uint8Array(await krypto().subtle.sign(SIGNATUR, privat, daten));
    return der(0x30, derZahl(s.subarray(0, 32)), derZahl(s.subarray(32)));
  }

  /** Selbst signiertes Zertifikat: keine persönlichen Angaben, läuft nicht ab (RFC 5280: 99991231235959Z). */
  async function stelleZertifikatAus(privat, spki) {
    const inhaber = der(0x30, der(0x31, der(0x30, new Uint8Array([6, 3, 0x55, 4, 3]), derText(0x0c, 'pizza-Programm')))); // CN
    const nummer = krypto().getRandomValues(new Uint8Array(16));
    nummer[0] = (nummer[0] & 0x7f) | 0x40;
    const tbs = der(0x30, new Uint8Array([0xa0, 3, 2, 1, 2]), derZahl(nummer), ECDSA_SHA256, inhaber,
      der(0x30, derText(0x17, '200101000000Z'), derText(0x18, '99991231235959Z')), inhaber, spki);
    return der(0x30, tbs, ECDSA_SHA256, der(3, new Uint8Array(1), await signiere(privat, tbs)));
  }

  /** Öffentlicher Schlüssel (SPKI) aus einem Zertifikat dieses Formats; prüft auch dessen Selbstsignatur. */
  async function pruefeZertifikat(z) {
    const [tbs, , sig] = derKinder(z, derLies(z, 0));
    const s = derKinder(z, tbs)[6], spki = z.slice(s.p, s.bis);
    if (derLies(z, 0).bis !== z.length || spki.length !== 91 || !gleich(spki.subarray(0, 27), SPKI_KOPF)) throw new Error('Zertifikat');
    const rs = new Uint8Array(64);
    derKinder(z, derLies(z, sig.von + 1)).forEach((k, i) => {
      const zahl = z.subarray(k.von, k.bis), ohne = zahl.subarray(Math.max(0, zahl.length - 32));
      rs.set(ohne, 32 * i + 32 - ohne.length);
    });
    const schluessel = await krypto().subtle.importKey('spki', spki, ECDSA, false, ['verify']);
    if (!await krypto().subtle.verify(SIGNATUR, schluessel, rs, z.slice(tbs.p, tbs.bis))) throw new Error('Zertifikat');
    return { spki, schluessel };
  }

  // ---------------------------------------------------------------- Schlüssel: erzeugen, merken, sichern, laden
  // Gemerkt und gesichert wird { jwk, zertifikat, erstellt }. JWK statt PKCS#8: das lesen und schreiben alle Browser gleich.
  const DB = 'pizza-android', LADEN = 'schluessel', EINTRAG = 'signatur';
  const DATEINAME = 'pizza-android-schluessel.json', ART = 'pizza-android-schluessel';
  let nurHier = null; // Schlüssel dieser Sitzung, wenn IndexedDB gesperrt ist (z. B. manche privaten Fenster)

  async function erzeuge() {
    const paar = await krypto().subtle.generateKey(ECDSA, true, ['sign', 'verify']);
    const { kty, crv, x, y, d } = await krypto().subtle.exportKey('jwk', paar.privateKey);
    const spki = verbinde([SPKI_KOPF, vonBase64(x), vonBase64(y)]);
    return { jwk: { kty, crv, x, y, d }, zertifikat: await stelleZertifikatAus(paar.privateKey, spki), erstellt: new Date().toISOString() };
  }

  /** Eintrag → Schluessel; prüft, dass privater Schlüssel, öffentlicher Schlüssel und Zertifikat zusammengehören. */
  async function oeffne(eintrag, dauerhaft, neu) {
    try {
      const { kty, crv, x, y, d } = eintrag.jwk;
      const zertifikat = new Uint8Array(eintrag.zertifikat);
      const { spki, schluessel } = await pruefeZertifikat(zertifikat);
      if (!gleich(spki, verbinde([SPKI_KOPF, vonBase64(x), vonBase64(y)]))) throw new Error('passt nicht');
      const privat = await krypto().subtle.importKey('jwk', { kty, crv, x, y, d }, ECDSA, true, ['sign']);
      const probe = utf8.encode('pizza');
      if (!await krypto().subtle.verify(SIGNATUR, schluessel, await krypto().subtle.sign(SIGNATUR, privat, probe), probe)) throw new Error('passt nicht');
      return { privat, oeffentlich: spki, zertifikat, fingerabdruck: hex(await sha256(zertifikat)), erstellt: eintrag.erstellt, dauerhaft, neu };
    } catch (e) {
      if (e.code === 'KEIN_WEBCRYPTO') throw e;
      throw fehler('SCHLUESSEL_UNGUELTIG', 'Der Signaturschlüssel ist beschädigt.'); // nie Einzelheiten: der Eintrag ist geheim
    }
  }

  function oeffneDb() {
    return new Promise((ok, nein) => {
      const r = indexedDB.open(DB, 1);
      setTimeout(() => nein(new Error('IndexedDB antwortet nicht')), 8000);
      r.onupgradeneeded = () => r.result.createObjectStore(LADEN, { keyPath: 'id' });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => nein(r.error);
    });
  }
  /**
   * Merkt sich `neu` und liefert den danach gültigen Eintrag. Ein schon vorhandener gewinnt, außer `ersetzen(alt)` – Lesen und
   * Schreiben in EINER Transaktion, damit zwei Tabs nie zwei Schlüssel anlegen. Ohne `neu`: nur nachsehen.
   */
  async function merke(neu, ersetzen) {
    const db = await oeffneDb();
    try {
      return await new Promise((ok, nein) => {
        const tx = db.transaction(LADEN, neu ? 'readwrite' : 'readonly'), s = tx.objectStore(LADEN), r = s.get(EINTRAG);
        let gilt = null;
        r.onsuccess = () => {
          gilt = r.result || null;
          if (neu && (!gilt || (ersetzen && ersetzen(gilt)))) { gilt = Object.assign({ id: EINTRAG }, neu); s.put(gilt); }
        };
        tx.oncomplete = () => ok(gilt);
        tx.onerror = tx.onabort = () => nein(tx.error || new Error('IndexedDB'));
      });
    } finally { db.close(); }
  }
  // Browser räumen Speicher weg, wenn er knapp wird (Safari auch nach Tagen ohne Besuch) – ein verlorener Schlüssel ist nicht ersetzbar.
  function bitteBehalten() {
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { /* nur eine Bitte */ }
  }

  /** Schlüssel dieser Sitzung → [Eintrag, neu?]; bei gleichzeitigen Aufrufen gewinnt der erste – sonst wäre womöglich der falsche gesichert. */
  async function fuerSitzung(vorschlag) {
    const k = nurHier || vorschlag || await erzeuge();
    const neu = !nurHier;
    if (neu) nurHier = k;
    return [nurHier, neu];
  }

  async function holeOderErzeuge() {
    krypto();
    let da, grund;
    try { da = await merke(null); } catch (e) { grund = e; }
    if (da) return oeffne(da, true, false);
    if (grund) {
      const [k, neu] = await fuerSitzung();
      return oeffne(k, false, neu);
    }
    const frisch = nurHier || await erzeuge();
    try { da = await merke(frisch); } catch (e) { const [k, neu] = await fuerSitzung(frisch); return oeffne(k, false, neu); }
    nurHier = null;
    bitteBehalten();
    return oeffne(da, true, da.zertifikat === frisch.zertifikat);
  }

  const pruefsumme = async (s, zertifikat, erstellt) => hex(await sha256(utf8.encode([ART, s.x, s.y, s.d, zertifikat, erstellt].join('\n'))));

  async function sichern() {
    const s = await holeOderErzeuge();
    const { kty, crv, x, y, d } = await krypto().subtle.exportKey('jwk', s.privat);
    const jwk = { kty, crv, x, y, d }, zertifikat = zuBase64(s.zertifikat);
    return new Blob([JSON.stringify({
      art: ART, version: 1,
      hinweis: 'GEHEIM – nicht weitergeben. Mit diesem Schlüssel sind deine Android-Apps aus dem pizza-Playground signiert. Nur mit ihm lassen sich installierte Apps aktualisieren.',
      erstellt: s.erstellt, fingerabdruck: s.fingerabdruck, schluessel: jwk, zertifikat, pruefsumme: await pruefsumme(jwk, zertifikat, s.erstellt),
    }, null, 2) + '\n'], { type: 'application/json' });
  }

  async function laden(datei, optionen) {
    krypto();
    const ungueltig = (grund) => fehler('SCHLUESSEL_UNGUELTIG', 'Diese Datei ist keine brauchbare Schlüssel-Sicherung: ' + grund + '.');
    let j;
    try {
      const text = typeof datei === 'string' ? datei : new TextDecoder().decode(datei instanceof Blob ? await datei.arrayBuffer() : alsBytes(datei, 'Sicherungsdatei'));
      j = JSON.parse(text.replace(/^\ufeff/, ''));
    } catch (e) { throw ungueltig('sie ist nicht lesbar'); }
    if (!j || j.art !== ART) throw ungueltig('sie enthält keinen Android-Schlüssel aus dem Playground');
    if (j.version !== 1) throw ungueltig('sie stammt aus einer neueren pizza-Version');
    if (!j.schluessel || j.pruefsumme !== await pruefsumme(j.schluessel, j.zertifikat, j.erstellt)) throw ungueltig('sie ist beschädigt oder verändert');
    let eintrag, s;
    try {
      eintrag = { jwk: j.schluessel, zertifikat: vonBase64(j.zertifikat), erstellt: j.erstellt };
      s = await oeffne(eintrag, true, false);
    } catch (e) { throw ungueltig('sie ist beschädigt oder verändert'); }

    const darf = (alt) => !!(optionen && optionen.ersetzen) || gleich(new Uint8Array(alt.zertifikat), s.zertifikat);
    const belegt = () => fehler('SCHLUESSEL_VORHANDEN', 'In diesem Browser liegt schon ein anderer Schlüssel. Wird er ersetzt, lassen sich die damit signierten Apps nicht mehr aktualisieren – ihn vorher sichern.');
    if (nurHier && !darf(nurHier)) throw belegt(); // auch der nur für diese Sitzung gemerkte kann schon Apps signiert haben
    let gilt;
    try { gilt = await merke(eintrag, darf); } catch (e) { s.dauerhaft = false; nurHier = eintrag; return s; }
    if (!darf(gilt)) throw belegt();
    nurHier = null;
    bitteBehalten();
    return s;
  }

  // ---------------------------------------------------------------- Vorhandene Schlüssel (PKCS#12 von keytool, Android Studio, OpenSSL)
  const FREMD = 'fremd:', fremdHier = new Map(); // Fingerabdruck → Eintrag, wenn IndexedDB gesperrt ist
  const p12Url = typeof document !== 'undefined' && document.currentScript && document.currentScript.src
    ? document.currentScript.src.replace(/apk\.js(?=([?#].*)?$)/, 'p12.js') : 'js/p12.js';
  let p12Laden = null;
  function ladeP12() {
    if (typeof module === 'object' && module.exports) return Promise.resolve(require('./p12.js'));
    p12Laden = p12Laden || new Promise((ok, nein) => {
      const s = document.createElement('script');
      s.src = p12Url;
      s.onload = () => (self.PizzaP12 ? ok(self.PizzaP12) : s.onerror());
      s.onerror = () => { p12Laden = null; s.remove(); nein(new Error('Der Leser für Schlüsseldateien (js/p12.js) ließ sich nicht laden. Prüf die Internetverbindung und versuch es noch einmal.')); };
      document.head.appendChild(s);
    });
    return p12Laden;
  }

  function erkenne(datei) {
    const b = alsBytes(datei, 'Schlüsseldatei'), magie = hex(b.subarray(0, 4)), text = new TextDecoder().decode(b.subarray(0, 64));
    const nein = (grund) => fehler('SCHLUESSEL_UNGUELTIG', grund);
    if (magie === 'feedfeed' || magie === 'cececece') {
      throw nein('Diese Datei hat das alte Format ' + (magie[0] === 'f' ? 'JKS' : 'JCEKS') + '. Wandle sie einmal um und lade dann neu.p12: ' +
        'keytool -importkeystore -srckeystore <deine Datei> -destkeystore neu.p12 -deststoretype PKCS12');
    }
    if (/^\s*-----BEGIN/.test(text)) throw nein('Diese Datei ist im PEM-Format. Schlüssel und Zertifikat zusammen ergeben eine .p12: openssl pkcs12 -export -inkey schluessel.pem -in zertifikat.pem -out neu.p12');
    if (/^(\ufeff)?\s*\{/.test(text)) return 'sicherung';
    if (b[0] === 0x30) return 'p12';
    throw nein('Diese Datei ist keine Schlüsseldatei. Möglich sind .p12, .pfx und .keystore (PKCS#12) oder die Sicherung aus dem Playground (.json).');
  }

  const alsSchluessel = ({ privat, zertifikat, oeffentlich, alias, fingerabdruck, erstellt }, dauerhaft) =>
    ({ privat, oeffentlich, zertifikat, fingerabdruck, erstellt, alias, art: istRsa(privat) ? 'RSA' : 'EC', fremd: true, dauerhaft, neu: false });

  async function oeffneFremd(datei, passwort) {
    krypto();
    const bytes = alsBytes(datei, 'Schlüsseldatei');
    if (erkenne(bytes) !== 'p12') throw fehler('SCHLUESSEL_UNGUELTIG', 'Diese Datei ist keine PKCS#12-Datei.');
    const aus = [], liste = await (await ladeP12()).lies(bytes, passwort);
    for (const { privat, zertifikat, spki, alias } of liste) {
      aus.push(alsSchluessel({ privat, zertifikat, oeffentlich: spki, alias, fingerabdruck: hex(await sha256(zertifikat)), erstellt: new Date().toISOString() }, false));
    }
    return aus;
  }

  /** Eine Anfrage an den Schlüsselspeicher → ihr Ergebnis, sobald die Transaktion abgeschlossen ist. */
  async function imLaden(modus, anfrage) {
    const db = await oeffneDb();
    try {
      return await new Promise((ok, nein) => {
        const tx = db.transaction(LADEN, modus), r = anfrage(tx.objectStore(LADEN));
        tx.oncomplete = () => ok(r.result);
        tx.onerror = tx.onabort = () => nein(tx.error || new Error('IndexedDB'));
      });
    } finally { db.close(); }
  }
  async function merkeFremd(s) {
    const { privat, zertifikat, oeffentlich, alias, fingerabdruck, erstellt } = s;
    const eintrag = { id: FREMD + fingerabdruck, privat, zertifikat, oeffentlich, alias, fingerabdruck, erstellt };
    try {
      await imLaden('readwrite', (l) => l.put(eintrag));
      fremdHier.delete(fingerabdruck);
      bitteBehalten();
      return alsSchluessel(eintrag, true);
    } catch (e) { fremdHier.set(fingerabdruck, eintrag); return alsSchluessel(eintrag, false); }
  }
  async function fremde() {
    let da = [];
    try { da = (await imLaden('readonly', (l) => l.getAll(IDBKeyRange.bound(FREMD, FREMD + '\uffff')))) || []; } catch (e) { /* nur die dieser Sitzung */ }
    return [...da.map((e) => alsSchluessel(e, true)), ...[...fremdHier.values()].map((e) => alsSchluessel(e, false))];
  }
  async function vergiss(fingerabdruck) {
    if (!fremdHier.delete(fingerabdruck)) await imLaden('readwrite', (l) => l.delete(FREMD + fingerabdruck));
  }

  // ---------------------------------------------------------------- APK Signature Scheme v2 und v3
  /** Wert mit u32-Länge davor. */
  const lp = (...teile) => { const d = verbinde(teile); return verbinde([u32(d.length), d]); };
  // ECDSA bzw. RSA (PKCS#1 v1.5) mit SHA-256, Inhalt in 1-MiB-Stücken gehasht. Android nimmt 0x0103 für jede RSA-Länge.
  const ALG_EC = 0x0201, ALG_RSA = 0x0103;
  const V2 = 0x7109871a, V3 = 0xf05368c0;

  /** Inhalts-Hash über die Abschnitte (je Liste von Teilen) – ohne die Datei je ganz zusammenzusetzen. */
  async function inhaltsHash(abschnitte) {
    const MIB = 1 << 20, puffer = new Uint8Array(MIB + 5), hashes = [];
    puffer[0] = 0xa5;
    let voll = 0;
    const abschliessen = async () => {
      if (!voll) return;
      puffer.set(u32(voll), 1);
      hashes.push(await sha256(puffer.subarray(0, 5 + voll)));
      voll = 0;
    };
    for (const teile of abschnitte) {
      for (const t of teile) {
        for (let p = 0; p < t.length;) {
          const n = Math.min(MIB - voll, t.length - p);
          puffer.set(t.subarray(p, p + n), 5 + voll);
          voll += n; p += n;
          if (voll === MIB) await abschliessen();
        }
      }
      await abschliessen();
    }
    return sha256(verbinde([new Uint8Array([0x5a]), u32(hashes.length), ...hashes]));
  }

  async function signaturBlock(hash, s) {
    const alg = u32(istRsa(s.privat) ? ALG_RSA : ALG_EC);
    const digests = lp(lp(alg, lp(hash))), zertifikate = lp(lp(s.zertifikat));
    const unterschrift = async (daten) => lp(lp(alg, lp(await signiere(s.privat, daten))));
    // v2 trägt den Hinweis 0xbeeff00d = 3: „auch mit v3 signiert“ – entfernt jemand v3, merkt Android es.
    const d2 = verbinde([digests, zertifikate, lp(lp(u32(0xbeeff00d), u32(3)))]);
    const v2 = lp(lp(lp(d2), await unterschrift(d2), lp(s.oeffentlich)));
    const sdks = verbinde([u32(28), u32(0x7fffffff)]); // v3 gibt es ab Android 9
    const d3 = verbinde([digests, zertifikate, sdks, lp()]);
    const v3 = lp(lp(lp(d3), sdks, await unterschrift(d3), lp(s.oeffentlich)));
    const paare = [[V2, v2], [V3, v3]].map(([id, w]) => verbinde([u64(w.length + 4), u32(id), w]));
    const groesse = u64(paare[0].length + paare[1].length + 24);
    return verbinde([groesse, ...paare, groesse, utf8.encode('APK Sig Block 42')]);
  }

  // ---------------------------------------------------------------- Bauen
  function anzeigename(name) {
    let n = String(name == null ? '' : name).replace(/\.(pizza|pkarton)$/i, '')
      .replace(/[\u0000-\u0020\u007f-\u00a0\u2028\u2029]+/g, ' ')
      .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u206f\ufeff]/g, '').trim(); // Schreibrichtungs-Tricks
    n = Array.from(n).filter((z) => z.length > 1 || !/[\ud800-\udfff]/.test(z)).slice(0, 80).join('').replace(/[\u200d\s]+$/, '');
    return /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\u2800]/u.test(n) ? n : 'pizza'; // nur Unsichtbares wäre eine App ohne Namen
  }

  async function anwendungsId(projektId) {
    if (projektId == null || projektId === '') throw new TypeError('PizzaApk: projektId fehlt – ohne sie wäre jede APK eine andere App.');
    return 'pizza.app.p' + hex(await sha256(utf8.encode('pizza-android:' + projektId))).slice(0, 20);
  }

  const HOECHSTE_VERSION = 2100000000; // Grenze von Android
  /**
   * Android lehnt ein Update mit kleinerem versionCode ab. Die Uhr allein genügt nicht: Ging sie beim letzten Bau vor, wäre der
   * nächste ein Rückschritt. An der Grenze bleibt die Nummer stehen (gleiche Nummern nimmt Android an).
   */
  function versionCode(letzter) {
    const uhr = Math.max(1, Math.floor((Date.now() - Date.UTC(2020, 0, 1)) / 60000));
    return Math.min(HOECHSTE_VERSION, istVersion(letzter) ? Math.max(uhr, letzter + 1) : uhr);
  }
  const istVersion = (v) => Number.isInteger(v) && v >= 1 && v <= HOECHSTE_VERSION;

  /** Paketname wie Android ihn verlangt (dieselbe Regel wie `android.paket` in pizza.json, SPEC §2.1). */
  async function paketname({ paket, projektId }) {
    if (paket == null) return anwendungsId(projektId);
    if (typeof paket !== 'string' || paket.length > 100 || !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(paket)) {
      throw fehler('PAKET_UNGUELTIG', '„' + String(paket).slice(0, 100) + '“ ist kein gültiger Paketname (z. B. dev.beispiel.app).');
    }
    return paket;
  }

  /** `android.uebernahme` als Datei für die Hülle: nur die bekannten Felder, feste Reihenfolge (geprüft hat sie der Lader). */
  function uebernahmeDatei(u) {
    const aus = {};
    for (const feld of ['kammer', 'namensraum', 'einstellungen', 'webspeicher']) {
      if (u[feld] === undefined) continue;
      if (typeof u[feld] !== 'string') throw new TypeError('PizzaApk: uebernahme.' + feld + ' muss ein Text sein.');
      aus[feld] = u[feld];
    }
    if (!aus.kammer || !(aus.einstellungen || aus.webspeicher)) throw new TypeError('PizzaApk: uebernahme braucht kammer und eine Quelle.');
    return utf8.encode(JSON.stringify(aus));
  }

  async function baue(vorlage, pkarton, optionen) {
    const o = optionen || {};
    krypto();
    vorlage = alsBytes(vorlage, 'Vorlage');
    pkarton = alsBytes(pkarton, '.pkarton');
    if (!o.schluessel || !o.schluessel.privat || !o.schluessel.zertifikat) throw new TypeError('PizzaApk: Signaturschlüssel fehlt.');
    const jetzt = new Date();
    const nummer = o.versionCode == null ? versionCode() : o.versionCode;
    if (!istVersion(nummer)) throw new TypeError('PizzaApk: versionCode muss eine ganze Zahl von 1 bis 2100000000 sein.');
    const versionName = o.versionName ? anzeigename(o.versionName) : jetzt.toISOString().slice(0, 16).replace('T', '.').replace(/-/g, '.').replace(':', '');
    const symbol = o.symbol == null ? null : alsBytes(o.symbol, 'Symbol');
    if (symbol) pruefeSymbol(symbol);
    const uebernahme = o.uebernahme == null ? null : uebernahmeDatei(o.uebernahme);

    // Fremde Signaturen (v1) gelten nach dem Umbau nicht mehr.
    const liste = lies('das ZIP-Archiv', () => leseZip(vorlage)).filter((e) => ![PROGRAMM, UEBERNAHME, OHNE_BERICHT].includes(e.name) && !/^META-INF\/(MANIFEST\.MF|[^/]+\.(SF|RSA|DSA|EC))$/i.test(e.name));
    const suche = (name) => liste.findIndex((e) => e.name === name);
    const manifest = suche('AndroidManifest.xml');
    if (manifest < 0 || suche('classes.dex') < 0) throw vorlageFehler('es ist keine Android-App');
    const roh = await entpacke(liste[manifest]), werte = { paket: await paketname(o), name: anzeigename(o.name), versionCode: nummer, versionName };
    const { bytes, symbole } = lies('AndroidManifest.xml', () => setzeManifest(roh, werte));
    liste[manifest] = gespeichert('AndroidManifest.xml', bytes);
    if (symbol) {
      const tabelle = suche('resources.arsc');
      if (tabelle < 0 || !symbole.size) throw vorlageFehler('sie hat kein App-Symbol');
      const arsc = await entpacke(liste[tabelle]), pngs = new Set();
      for (const id of symbole) { // `symbole` wächst dabei: ein adaptives Symbol verweist auf seinen Vordergrund
        for (const p of lies('resources.arsc', () => ressourcenPfade(arsc, id))) {
          const i = suche(p);
          if (i >= 0 && /\.png$/.test(p)) { pngs.add(i); continue; }
          const xml = i >= 0 && /\.xml$/.test(p) ? await entpacke(liste[i]) : null, ids = xml ? lies(p, () => vordergrund(xml, p)) : [];
          if (!ids.length) throw vorlageFehler('das App-Symbol „' + p + '“ ist keine PNG-Datei');
          ids.forEach((x) => symbole.add(x));
        }
      }
      if (!pngs.size) throw vorlageFehler('sie hat kein App-Symbol');
      for (const i of pngs) liste[i] = gespeichert(liste[i].name, symbol);
    }
    if (uebernahme) liste.push(gespeichert(UEBERNAHME, uebernahme));
    if (o.fehlerbericht === false) liste.push(gespeichert(OHNE_BERICHT, new Uint8Array(0)));
    liste.push(gespeichert(PROGRAMM, pkarton));

    const zip = schreibeZip(liste);
    // Gehasht wird das Ende so, als stünde das Verzeichnis noch direkt hinter dem Inhalt; danach rückt es um den Block weiter.
    const block = await signaturBlock(await inhaltsHash([zip.inhalt, [zip.verzeichnis], [zip.ende]]), o.schluessel);
    sicht(zip.ende).setUint32(16, zip.laenge + block.length, true);
    const teile = [...zip.inhalt, block, zip.verzeichnis, zip.ende];
    return o.alsTeile ? teile : verbinde(teile);
  }

  return {
    version: '1.0.0', baue, anwendungsId, paketname, versionCode, anzeigename, pruefeUmgebung: () => { krypto(); entpacker(); },
    schluessel: { DATEINAME, holeOderErzeuge, sichern, laden, erkenne, oeffne: oeffneFremd, merke: merkeFremd, fremde, vergiss },
  };
});
