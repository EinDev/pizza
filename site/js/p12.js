/*
 * PizzaP12 – liest vorhandene Signaturschlüssel aus PKCS#12-Dateien (.p12, .pfx, .keystore von keytool; RFC 7292), UMD, ohne
 * Abhängigkeiten. Wird von js/apk.js erst geladen, wenn jemand eine solche Datei öffnet. Alles bleibt im Browser.
 *
 *   PizzaP12.lies(bytes, passwort) → Promise<[{ alias, art: 'RSA'|'EC', privat (CryptoKey, nicht
 *                                    auslesbar), zertifikat (DER, unverändert), spki }]>, je privatem Schlüssel ein Eintrag
 *
 * Fehler tragen `.code`: PASSWORT_FALSCH oder SCHLUESSEL_UNGUELTIG. Ihre Texte nennen nie Inhalte aus der Datei oder das Passwort.
 *
 * Verschlüsselung: PBES2 (PBKDF2, AES-128/256, 3DES) und die alten PBE-SHA1-Verfahren mit 3DES und RC2 (keytool bis Java 15 und
 * OpenSSL 1 verschlüsseln Zertifikate mit RC2-40); Prüfsumme HMAC mit SHA-1 oder SHA-256. WebCrypto kennt weder 3DES, RC2 noch die
 * Ableitung aus RFC 7292 Anhang B – die stehen hier. Die Datei ist fremd: Größe, Verschachtelung und Rechenschritte sind begrenzt,
 * lange Ableitungen geben zwischendurch die Seite frei.
 */
(function (wurzel, fabrik) {
  if (typeof module === 'object' && module.exports) module.exports = fabrik();
  else wurzel.PizzaP12 = fabrik();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_BYTES = 1 << 20, MAX_TIEFE = 16, MAX_BEUTEL = 200;
  const MAX_SCHRITTE = 4e6;   // Hash-Runden je Datei in JavaScript (altes keytool: rund 350 000)
  const MAX_PBKDF2 = 1e7;     // dasselbe für WebCrypto (keytool heute: 10 000 je Eintrag)

  function fehler(code, text) { const e = new Error(text); e.code = code; return e; }
  const ungueltig = (grund) => fehler('SCHLUESSEL_UNGUELTIG', 'Diese Schlüsseldatei lässt sich nicht verwenden: ' + grund + '.');
  const kaputt = () => ungueltig('sie ist beschädigt oder unvollständig');
  const falsch = () => fehler('PASSWORT_FALSCH', 'Das Passwort passt nicht zu dieser Schlüsseldatei (oder die Datei ist beschädigt).');

  const hex = (b) => Array.from(b, (x) => (x < 16 ? '0' : '') + x.toString(16)).join('');
  const vonHex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
  const gleich = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  function verbinde(teile) {
    const aus = new Uint8Array(teile.reduce((s, t) => s + t.length, 0));
    let p = 0;
    for (const t of teile) { aus.set(t, p); p += t.length; }
    return aus;
  }

  // ---------------------------------------------------------------- Hash (SHA-1, SHA-256), gleich im Faden: eine Ableitung braucht Hunderttausende
  const K256 = Uint32Array.from(('428a2f9871374491b5c0fbcfe9b5dba53956c25b59f111f1923f82a4ab1c5ed5d807aa9812835b01243185be550c7dc372be5d7480deb1fe9bdc06a7c19bf174' +
    'e49b69c1efbe47860fc19dc6240ca1cc2de92c6f4a7484aa5cb0a9dc76f988da983e5152a831c66db00327c8bf597fc7c6e00bf3d5a7914706ca635114292967' +
    '27b70a852e1b21384d2c6dfc53380d13650a7354766a0abb81c2c92e92722c85a2bfe8a1a81a664bc24b8b70c76c51a3d192e819d6990624f40e3585106aa070' +
    '19a4c1161e376c082748774c34b0bcb5391c0cb34ed8aa4a5b9cca4f682e6ff3748f82ee78a5636f84c878148cc7020890befffaa4506cebbef9a3f7c67178f2').match(/.{8}/g), (x) => parseInt(x, 16));
  const W = new Int32Array(80);
  function verdichte1(h, W) {
    for (let i = 16; i < 80; i++) { const x = W[i - 3] ^ W[i - 8] ^ W[i - 14] ^ W[i - 16]; W[i] = (x << 1) | (x >>> 31); }
    let [a, b, c, d, e] = h;
    for (let i = 0; i < 80; i++) {
      const f = i < 20 ? ((b & c) | (~b & d)) + 0x5a827999 : i < 40 ? (b ^ c ^ d) + 0x6ed9eba1 : i < 60 ? ((b & c) | (b & d) | (c & d)) - 0x70e44324 : (b ^ c ^ d) - 0x359d3e2a;
      const t = (((a << 5) | (a >>> 27)) + f + e + W[i]) | 0;
      e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = t;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e;
  }
  const dreh = (x, n) => (x >>> n) | (x << (32 - n));
  function verdichte256(h, W) {
    for (let i = 16; i < 64; i++) {
      const x = W[i - 15], y = W[i - 2];
      W[i] = W[i - 16] + (dreh(x, 7) ^ dreh(x, 18) ^ (x >>> 3)) + W[i - 7] + (dreh(y, 17) ^ dreh(y, 19) ^ (y >>> 10));
    }
    let [a, b, c, d, e, f, g, k] = h;
    for (let i = 0; i < 64; i++) {
      const t = (k + (dreh(e, 6) ^ dreh(e, 11) ^ dreh(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + W[i]) | 0;
      const u = ((dreh(a, 2) ^ dreh(a, 13) ^ dreh(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g; g = f; f = e; e = (d + t) | 0; d = c; c = b; b = a; a = (t + u) | 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += k;
  }
  /** Hash eines Bytefelds; ergebnis = Länge (20 = SHA-1, 32 = SHA-256). */
  function hash(laenge, b) {
    const h = laenge === 20 ? Int32Array.of(0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0)
      : Int32Array.of(0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19);
    const n = b.length, verdichte = laenge === 20 ? verdichte1 : verdichte256;
    const byte = (i) => (i < n ? b[i] : i === n ? 0x80 : 0);
    for (let p = 0; p < n + 9; p += 64) {
      for (let i = 0; i < 16; i++) { const q = p + 4 * i; W[i] = (byte(q) << 24) | (byte(q + 1) << 16) | (byte(q + 2) << 8) | byte(q + 3); }
      if (p + 64 >= n + 9) { W[14] = Math.floor(n / 0x20000000); W[15] = n << 3; }
      verdichte(h, W);
    }
    const aus = new Uint8Array(laenge);
    for (let i = 0; i < laenge; i++) aus[i] = h[i >> 2] >>> (24 - 8 * (i & 3));
    return aus;
  }
  function hmac(laenge, schluessel, daten) {
    const block = new Uint8Array(64);
    block.set(schluessel.length > 64 ? hash(laenge, schluessel) : schluessel);
    return hash(laenge, verbinde([block.map((x) => x ^ 0x5c), hash(laenge, verbinde([block.map((x) => x ^ 0x36), daten]))]));
  }

  /** Schlüsselableitung nach RFC 7292 Anhang B.2: zweck 1 = Schlüssel, 2 = IV, 3 = Prüfsumme; passwort schon als BMP-Text. */
  async function leiteAb(laenge, zweck, passwort, salz, runden, n) {
    const fuelle = (b) => { const aus = new Uint8Array(Math.ceil(b.length / 64) * 64); for (let i = 0; i < aus.length; i++) aus[i] = b[i % b.length]; return aus; };
    const I = verbinde([fuelle(salz), fuelle(passwort)]), D = new Uint8Array(64).fill(zweck), aus = new Uint8Array(n);
    for (let p = 0; p < n; p += laenge) {
      let A = hash(laenge, verbinde([D, I]));
      for (let r = 1; r < runden; r++) {
        A = hash(laenge, A);
        if (!(r & 0x3fff)) await new Promise((weiter) => setTimeout(weiter));
      }
      aus.set(A.subarray(0, n - p), p);
      for (let b = 0; b < I.length; b += 64) { // I_j = I_j + B + 1
        let u = 1;
        for (let i = 63; i >= 0; i--) { u += I[b + i] + A[i % laenge]; I[b + i] = u; u >>= 8; }
      }
    }
    return aus;
  }

  // ---------------------------------------------------------------- 3DES und RC2 (nur Entschlüsseln, CBC mit PKCS#7-Auffüllung)
  const zahlen = (s) => s.split(' ').map(Number);
  const S = ['e4d12fb83a6c59070f74e2d1a6cb953841e8d62bfc973a50fc8249175b3ea06d', 'f18e6b34972dc05a3d47f28ec01a69b50e7ba4d158c6932fd8a13f42b67c05e9',
    'a09e63f51dc7b428d709346a285ecbf1d6498f30b12c5ae71ad069874fe3b52c', '7de3069a1285bc4fd8b56f03472c1ae9a690cb7df13e52843f06a1d8945bc72e',
    '2c417ab6853fd0e9eb2c47d150fa3986421bad78f9c5630eb8c71e2d6f09a453', 'c1af92680d34e75baf427c9561de0b389ef528c3704a1db6432c95fabe17608d',
    '4b2ef08d3c975a61d0b7491ae35c2f8614bdc37eaf6805926bd814a7950fe23c', 'd2846fb1a93e50c71fd8a374c56b0e927b419ce206adf35821e74a8dfc90356b'];
  const P = zahlen('16 7 20 21 29 12 28 17 1 15 23 26 5 18 31 10 2 8 24 14 32 27 3 9 19 13 30 6 22 11 4 25');
  const PC1 = zahlen('57 49 41 33 25 17 9 1 58 50 42 34 26 18 10 2 59 51 43 35 27 19 11 3 60 52 44 36 63 55 47 39 31 23 15 7 62 54 46 38 30 22 14 6 61 53 45 37 29 21 13 5 28 20 12 4');
  const PC2 = zahlen('14 17 11 24 1 5 3 28 15 6 21 10 23 19 12 4 26 8 16 7 27 20 13 2 41 52 31 37 47 55 30 40 51 45 33 48 44 49 39 56 34 53 46 42 50 36 29 32');
  const bit = (b, k) => (b[(k - 1) >> 3] >> (7 - ((k - 1) & 7))) & 1; // Bits wie im Standard ab 1 gezählt
  let sp = null; // je S-Box und 6-Bit-Eingabe das Ergebnis, schon durch P vertauscht
  const desTafeln = () => S.map((box, i) => Int32Array.from({ length: 64 }, (_, x) => {
    const w = parseInt(box[(x & 32) | ((x & 1) << 4) | ((x >> 1) & 15)], 16) << (28 - 4 * i);
    return P.reduce((aus, von, j) => aus | (((w >>> (32 - von)) & 1) << (31 - j)), 0);
  }));
  /** 16 Rundenschlüssel zu je acht 6-Bit-Zahlen. */
  function desSchluessel(k) {
    const cd = PC1.map((i) => bit(k, i)), aus = [];
    let n = 0;
    for (const um of zahlen('1 1 2 2 2 2 2 2 1 2 2 2 2 2 2 1')) {
      n += um;
      const b = PC2.map((i) => (i <= 28 ? cd[(i - 1 + n) % 28] : cd[28 + (i - 29 + n) % 28]));
      aus.push(Array.from({ length: 8 }, (_, i) => b.slice(6 * i, 6 * i + 6).reduce((x, y) => 2 * x + y, 0)));
    }
    return aus;
  }
  /** Entschlüssler für einen Block: 3DES mit 24 Byte Schlüssel (D₁ E₂ D₃). */
  function des3(k) {
    sp = sp || desTafeln();
    const [a, b, c] = [0, 8, 16].map((i) => desSchluessel(k.subarray(i, i + 8)));
    const runden = [...c.slice().reverse(), ...b, ...a.slice().reverse()];
    return (ein) => {
      let L = 0, R = 0;
      for (let j = 0; j < 32; j++) { // Anfangsvertauschung IP
        const spalte = 8 * (7 - (j & 7)), zeile = 2 * (j >> 3) + 1;
        L = (L << 1) | bit(ein, spalte + zeile + 1); R = (R << 1) | bit(ein, spalte + zeile);
      }
      for (let r = 0; r < 48; r++) {
        const k6 = runden[r];
        let f = 0;
        for (let i = 0; i < 8; i++) { const n = (4 * i + 5) & 31; f |= sp[i][(((R << n) | (R >>> (32 - n))) & 63) ^ k6[i]]; }
        [L, R] = [R, L ^ f];
        if (r % 16 === 15) [L, R] = [R, L];
      }
      const aus = new Uint8Array(8);
      for (let j = 0; j < 32; j++) { // ihre Umkehrung
        const byte = 7 - (j & 7), zeile = 2 * (j >> 3);
        aus[byte] |= (((L >>> (31 - j)) & 1) << (6 - zeile)) | (((R >>> (31 - j)) & 1) << (7 - zeile));
      }
      return aus;
    };
  }

  const PI = vonHex('d978f9c419ddb5ed28e9fd794aa0d89dc67e37832b76538e624c6488448bfba2179a59f587b34f1361456d8d09817d32bd8f40eb86b77b0bf09521225c6b4e82' +
    '54d66593ce60b21c7356c014a78cf1dc1275ca1f3bbee4d1423dd430a33cb6266fbf0eda4669075727f21d9bbc944303f811c7f690ef3ee706c3d52fc8661ed7' +
    '08e8eade8052eef784aa72ac354d6a2a961ad2715a1549744b9fd05e0418a4ecc2e0416e0f51cbcc2491af50a1f47039997c3a8523b8b47afc02365b25559731' +
    '2d5dfa98e38a92ae05df2910676cbac9d300e6cfe19ea82c6316013f58e289a90d38341bab33ffb0bb480c5fb9b1cd2ec5f3db47e5a59c770aa62068fe7fc1ad');
  /** Entschlüssler für einen Block: RC2 (RFC 2268), wirksame Schlüssellänge = Schlüssellänge. */
  function rc2(k) {
    const n = k.length, l = new Uint8Array(128), K = [];
    l.set(k);
    for (let i = n; i < 128; i++) l[i] = PI[(l[i - 1] + l[i - n]) & 255];
    l[128 - n] = PI[l[128 - n]];
    for (let i = 127 - n; i >= 0; i--) l[i] = PI[l[i + 1] ^ l[i + n]];
    for (let i = 0; i < 64; i++) K.push(l[2 * i] | (l[2 * i + 1] << 8));
    return (ein) => {
      const R = [0, 1, 2, 3].map((i) => ein[2 * i] | (ein[2 * i + 1] << 8));
      for (let j = 63; j >= 0;) {
        for (let i = 3; i >= 0; i--) {
          const s = [1, 2, 3, 5][i], x = R[(i + 3) & 3];
          R[i] = (((R[i] >> s) | (R[i] << (16 - s))) - K[j--] - (x & R[(i + 2) & 3]) - (~x & R[(i + 1) & 3])) & 0xffff;
        }
        if (j === 43 || j === 19) for (let i = 3; i >= 0; i--) R[i] = (R[i] - K[R[(i + 3) & 3] & 63]) & 0xffff;
      }
      return Uint8Array.from({ length: 8 }, (_, i) => R[i >> 1] >> (8 * (i & 1)));
    };
  }
  /** CBC über einem Entschlüssler mit 8-Byte-Blöcken; null, wenn die Auffüllung nicht stimmt (falsches Passwort). */
  function cbc(block, iv, daten) {
    const aus = new Uint8Array(daten.length);
    for (let p = 0, vor = iv; p < daten.length; p += 8) {
      const c = daten.subarray(p, p + 8);
      block(c).forEach((x, i) => { aus[p + i] = x ^ vor[i]; });
      vor = c;
    }
    const n = aus[aus.length - 1];
    return n >= 1 && n <= 8 && aus.subarray(-n).every((x) => x === n) ? aus.subarray(0, -n) : null;
  }

  // ---------------------------------------------------------------- DER (und BER mit offener Länge, wie manche Werkzeuge schreiben)
  /** Element an Stelle p: { b, art, p, von, bis, ende }. */
  function element(b, p = 0, grenze = b.length, tiefe = 0) {
    const art = b[p], l = b[p + 1];
    if (p + 2 > grenze || (art & 31) === 31 || tiefe > MAX_TIEFE) throw kaputt();
    let von = p + 2, n = l;
    if (l === 0x80) {
      if (!(art & 0x20)) throw kaputt();
      for (let q = von; ;) {
        if (q + 2 > grenze) throw kaputt();
        if (!b[q] && !b[q + 1]) return { b, art, p, von, bis: q, ende: q + 2 };
        q = element(b, q, grenze, tiefe + 1).ende;
      }
    }
    if (l > 0x80) {
      n = 0;
      if (l > 0x84) throw kaputt();
      for (let k = l & 0x7f; k > 0; k--) n = n * 256 + (von < grenze ? b[von++] : NaN);
    }
    if (!(von + n <= grenze)) throw kaputt();
    return { b, art, p, von, bis: von + n, ende: von + n };
  }
  function kinder(e, art) {
    if (!e || (art != null && e.art !== art)) throw kaputt();
    const aus = [];
    for (let p = e.von; p < e.bis;) {
      const k = element(e.b, p, e.bis);
      if (aus.push(k) > 5000) throw kaputt();
      p = k.ende;
    }
    return aus;
  }
  const inhalt = (e) => e.b.subarray(e.von, e.bis);
  /** OCTET STRING (auch in Stücken oder implizit markiert). */
  function oktette(e, art = 4, tiefe = 0) {
    if (!e || (e.art & ~0x20) !== art || tiefe > 4) throw kaputt();
    return e.art & 0x20 ? verbinde(kinder(e).map((k) => oktette(k, 4, tiefe + 1))) : inhalt(e);
  }
  function oid(e) { if (!e || e.art !== 6 || e.bis - e.von > 20) throw kaputt(); return hex(inhalt(e)); }
  /** Vorzeichenlose Zahl ohne führende Nullen. */
  function ganzzahl(e) {
    if (!e || e.art !== 2 || e.bis === e.von || e.b[e.von] & 0x80) throw kaputt();
    let v = e.von;
    while (v < e.bis - 1 && !e.b[v]) v++;
    return e.b.subarray(v, e.bis);
  }
  const zahl = (e) => ganzzahl(e).reduce((s, x) => s * 256 + x, 0);

  // ---------------------------------------------------------------- Verschlüsselung
  const RSADSI = '2a864886f70d', NIST = '6086480165030401';
  const P7_DATEN = RSADSI + '010701', P7_GEHEIM = RSADSI + '010706';
  const PBES2 = RSADSI + '01050d', PBKDF2 = RSADSI + '01050c', DES3 = RSADSI + '0307';
  const PRF = { [RSADSI + '0207']: ['SHA-1', 20], [RSADSI + '0209']: ['SHA-256', 32], [RSADSI + '020a']: ['SHA-384', 48], [RSADSI + '020b']: ['SHA-512', 64] };
  const AES = { [NIST + '02']: 16, [NIST + '2a']: 32 };
  const PBE = { [RSADSI + '010c0103']: [des3, 24], [RSADSI + '010c0105']: [rc2, 16], [RSADSI + '010c0106']: [rc2, 5] };
  const HASHES = { '2b0e03021a': 20, '608648016503040201': 32 };
  const unbekannt = () => ungueltig('sie ist mit einem Verfahren verschlüsselt, das hier nicht geht. „keytool -importkeystore -srckeystore <Datei> -destkeystore neu.p12 -deststoretype PKCS12“ macht daraus eine brauchbare');

  const bmp = (s) => Uint8Array.from({ length: 2 * s.length + 2 }, (_, i) => (i & 1 ? s.charCodeAt(i >> 1) & 255 : s.charCodeAt(i >> 1) >> 8));
  /** Bucht die Rechenschritte einer Ableitung, bevor sie beginnt: Eine böse Datei verlangt Milliarden davon. */
  function buche(k, was, runden, bloecke) {
    if (runden < 1) throw kaputt();
    k[was] -= runden * bloecke;
    if (!(k[was] >= 0)) throw ungueltig('sie verlangt zu viele Rechenschritte beim Entschlüsseln');
  }
  function salzVon(e) { const s = oktette(e); if (s.length > 1024) throw kaputt(); return s; }

  /** → Klartext oder null (falsches Passwort). k: { passwort, bmp, schritte, pbkdf2 } */
  async function entschluessle(k, verfahren, daten) {
    const [name, par] = kinder(verfahren, 0x30), id = oid(name), alt = PBE[id];
    if (!alt && id !== PBES2) throw unbekannt();
    const vielfaches = (n) => { if (!daten.length || daten.length % n) throw kaputt(); };
    if (alt) {
      const [salz, r] = kinder(par, 0x30), s = salzVon(salz), runden = zahl(r);
      vielfaches(8);
      buche(k, 'schritte', runden, Math.ceil(alt[1] / 20) + 1);
      const schluessel = await leiteAb(20, 1, k.bmp, s, runden, alt[1]);
      return cbc(alt[0](schluessel), await leiteAb(20, 2, k.bmp, s, runden, 8), daten);
    }
    const [kdf, chiffre] = kinder(par, 0x30), [kdfName, kdfPar] = kinder(kdf, 0x30), [cName, cIv] = kinder(chiffre, 0x30);
    const n = AES[oid(cName)] || (oid(cName) === DES3 ? 24 : 0), iv = n && oktette(cIv);
    if (!n || oid(kdfName) !== PBKDF2) throw unbekannt();
    const [salz, r, ...rest] = kinder(kdfPar, 0x30), prf = rest.find((e) => e.art === 0x30);
    const h = PRF[prf ? oid(kinder(prf)[0]) : RSADSI + '0207'], block = n === 24 ? 8 : 16, runden = zahl(r), s = salzVon(salz);
    if (!h) throw unbekannt();
    if (iv.length !== block) throw kaputt();
    vielfaches(block);
    buche(k, 'pbkdf2', runden, Math.ceil(n / h[1]));
    const geheim = await crypto.subtle.importKey('raw', new TextEncoder().encode(k.passwort), 'PBKDF2', false, ['deriveBits']);
    const schluessel = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: h[0], salt: s, iterations: runden }, geheim, 8 * n));
    if (n === 24) return cbc(des3(schluessel), iv, daten);
    const aes = await crypto.subtle.importKey('raw', schluessel, 'AES-CBC', false, ['decrypt']);
    try { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, aes, daten)); } catch (e) { return null; }
  }

  /** Prüfsumme über den Inhalt: Hier zeigt sich ein falsches Passwort. */
  async function pruefeSumme(k, mac, daten) {
    const [info, salz, r] = kinder(mac, 0x30), [verfahren, summe] = kinder(info, 0x30);
    const laenge = HASHES[oid(kinder(verfahren, 0x30)[0])], s = salzVon(salz), runden = r ? zahl(r) : 1, soll = oktette(summe);
    if (!laenge) throw unbekannt();
    for (const p of k.passwort ? [bmp(k.passwort)] : [bmp(''), new Uint8Array(0)]) { // leeres Passwort: zwei Lesarten sind üblich
      buche(k, 'schritte', runden, 1);
      if (gleich(hmac(laenge, await leiteAb(laenge, 3, p, s, runden, laenge), daten), soll)) { k.bmp = p; return; }
    }
    throw falsch();
  }

  // ---------------------------------------------------------------- Inhalt
  const BEUTEL = RSADSI + '010c0a01', NAME = RSADSI + '010914', KENNUNG = RSADSI + '010915', X509 = RSADSI + '01091601';
  /** SafeContents → k.schluessel [{ alias, kennung, pkcs8 | null }], k.zertifikate [{ kennung, der }] */
  async function sammle(k, e, tiefe) {
    for (const beutel of kinder(e, 0x30)) {
      if (++k.beutel > MAX_BEUTEL || tiefe > 4) throw ungueltig('sie enthält zu viele Einträge');
      const [art, huelle, attribute] = kinder(beutel, 0x30), was = oid(art), [wert] = kinder(huelle, 0xa0);
      const eintrag = { alias: '', kennung: '' };
      for (const a of attribute ? kinder(attribute, 0x31) : []) {
        const [name, werte] = kinder(a, 0x30), [w] = kinder(werte, 0x31);
        if (w && oid(name) === KENNUNG) eintrag.kennung = hex(oktette(w));
        else if (w && oid(name) === NAME) eintrag.alias = new TextDecoder('utf-16be').decode(inhalt(w)).replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 80);
      }
      if (was === BEUTEL + '01') k.schluessel.push({ ...eintrag, pkcs8: wert.b.subarray(wert.p, wert.ende) });
      else if (was === BEUTEL + '02') {
        const [verfahren, daten] = kinder(wert, 0x30);
        k.schluessel.push({ ...eintrag, pkcs8: await entschluessle(k, verfahren, oktette(daten)) });
      } else if (was === BEUTEL + '03') {
        const [typ, z] = kinder(wert, 0x30);
        if (oid(typ) === X509) k.zertifikate.push({ ...eintrag, der: oktette(kinder(z, 0xa0)[0]).slice() });
      } else if (was === BEUTEL + '06') await sammle(k, wert, tiefe + 1);
    }
  }

  const RSA = RSADSI + '010101', EC = '2a8648ce3d0201', P256 = '2a8648ce3d030107';
  /** Art eines Schlüssels aus seinem AlgorithmIdentifier; wirft bei nicht unterstützten mit Grund. */
  function artVon(e) {
    const [name, par] = kinder(e, 0x30), id = oid(name);
    if (id === RSA) return 'RSA';
    if (id === EC && par && par.art === 6 && oid(par) === P256) return 'EC';
    throw ungueltig(id === EC ? 'der Schlüssel liegt auf einer anderen Kurve als P-256' : 'der Schlüssel ist weder RSA noch EC (P-256)');
  }
  /** Öffentlicher Schlüssel eines Zertifikats: { spki, jwk }. */
  function oeffentlich(der) {
    const [tbs] = kinder(element(der), 0x30), felder = kinder(tbs, 0x30), e = felder[felder[0].art === 0xa0 ? 6 : 5];
    const [verfahren, bits] = kinder(e, 0x30), art = artVon(verfahren), roh = inhalt(bits).subarray(1);
    if (bits.art !== 3 || der[bits.von]) throw kaputt();
    const spki = der.slice(e.p, e.ende);
    if (art === 'EC') {
      if (roh.length !== 65 || roh[0] !== 4) throw kaputt();
      return { spki, jwk: { kty: 'EC', crv: 'P-256', x: b64(roh.subarray(1, 33)), y: b64(roh.subarray(33)) } };
    }
    const [n, exp] = kinder(element(roh), 0x30).map((x) => b64(ganzzahl(x)));
    return { spki, jwk: { kty: 'RSA', n, e: exp } };
  }
  const b64 = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  /** PKCS#8 → JWK des privaten Schlüssels (bei EC ohne x und y: die stehen oft nur im Zertifikat). */
  function privat(pkcs8) {
    const [, verfahren, wert] = kinder(element(pkcs8), 0x30), art = artVon(verfahren), teile = kinder(element(oktette(wert)), 0x30);
    if (art === 'EC') {
      const d = oktette(teile[1]), ohne = d.subarray(Math.max(0, d.length - 32)), d32 = new Uint8Array(32);
      d32.set(ohne, 32 - ohne.length);
      return { kty: 'EC', crv: 'P-256', d: b64(d32) };
    }
    const [n, e, d, p, q, dp, dq, qi] = teile.slice(1, 9).map(ganzzahl), bits = 8 * n.length - Math.clz32(n[0]) + 24;
    if (!qi) throw kaputt();
    if (bits < 2048 || bits > 4096) throw ungueltig('der RSA-Schlüssel hat ' + bits + ' Bit, möglich sind 2048 bis 4096');
    if (e.length > 4) throw ungueltig('der RSA-Schlüssel hat einen ungewöhnlichen Exponenten');
    return { kty: 'RSA', n: b64(n), e: b64(e), d: b64(d), p: b64(p), q: b64(q), dp: b64(dp), dq: b64(dq), qi: b64(qi) };
  }

  const VERFAHREN = {
    EC: [{ name: 'ECDSA', namedCurve: 'P-256' }, { name: 'ECDSA', hash: 'SHA-256' }],
    RSA: [{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, { name: 'RSASSA-PKCS1-v1_5' }],
  };
  /** Privater Schlüssel als nicht auslesbarer CryptoKey, wenn er wirklich zum öffentlichen gehört; sonst null. */
  async function paar(geheim, offen) {
    if (geheim.kty !== offen.kty || (geheim.kty === 'RSA' && (geheim.n !== offen.n || geheim.e !== offen.e))) return null;
    const [einfuhr, signatur] = VERFAHREN[geheim.kty], probe = new Uint8Array(32);
    try {
      const k = await crypto.subtle.importKey('jwk', { ...geheim, ...offen }, einfuhr, false, ['sign']);
      const o = await crypto.subtle.importKey('jwk', offen, einfuhr, false, ['verify']);
      return await crypto.subtle.verify(signatur, o, await crypto.subtle.sign(signatur, k, probe), probe) ? k : null;
    } catch (e) { return null; }
  }

  async function lies(bytes, passwort) {
    try { return await liesIntern(bytes, String(passwort == null ? '' : passwort)); } catch (e) {
      if (e && (e.code === 'SCHLUESSEL_UNGUELTIG' || e.code === 'PASSWORT_FALSCH')) throw e;
      throw kaputt(); // nie Einzelheiten aus der Datei
    }
  }
  async function liesIntern(bytes, passwort) {
    if (bytes.length > MAX_BYTES) throw ungueltig('sie ist zu groß');
    if (passwort.length > 1024) throw falsch();
    const [version, huelle, mac] = kinder(element(bytes), 0x30);
    if (zahl(version) !== 3) throw ungueltig('sie ist keine PKCS#12-Datei');
    const k = { passwort, bmp: bmp(passwort), schritte: MAX_SCHRITTE, pbkdf2: MAX_PBKDF2, beutel: 0, schluessel: [], zertifikate: [] };
    const [typ, wert] = kinder(huelle, 0x30);
    if (oid(typ) !== P7_DATEN) throw unbekannt();
    const daten = oktette(kinder(wert, 0xa0)[0]);
    if (mac) await pruefeSumme(k, mac, daten);
    for (const teil of kinder(element(daten), 0x30)) {
      const [art, w] = kinder(teil, 0x30);
      let klar;
      if (oid(art) === P7_DATEN) klar = oktette(kinder(w, 0xa0)[0]);
      else if (oid(art) === P7_GEHEIM) {
        const [, info] = kinder(kinder(w, 0xa0)[0], 0x30), [, verfahren, geheim] = kinder(info, 0x30);
        klar = await entschluessle(k, verfahren, oktette(geheim, 0x80));
        if (!klar) throw falsch();
      } else throw unbekannt();
      await sammle(k, element(klar), 0);
    }
    if (!k.schluessel.length) throw ungueltig('sie enthält keinen privaten Schlüssel, nur Zertifikate');

    const offen = k.zertifikate.map((z) => { try { return { ...z, ...oeffentlich(z.der) }; } catch (e) { return null; } }).filter(Boolean);
    const aus = [];
    let grund = null;
    for (const s of k.schluessel) {
      try {
        // Prüfsumme richtig, dieser Schlüssel aber nicht lesbar: Java erlaubt je Eintrag ein eigenes Passwort.
        if (!s.pkcs8) throw mac ? ungueltig('der private Schlüssel darin hat ein eigenes Passwort. Mit „keytool -importkeystore“ in eine neue PKCS12-Datei übertragen, bekommt er dasselbe wie die Datei') : falsch();
        const geheim = privat(s.pkcs8);
        let da = null;
        for (const z of [...offen].sort((a, b) => (b.kennung === s.kennung) - (a.kennung === s.kennung))) {
          const schluessel = await paar(geheim, z.jwk);
          if (schluessel) { da = { alias: s.alias || z.alias || 'Schlüssel ' + (aus.length + 1), art: geheim.kty, privat: schluessel, zertifikat: z.der, spki: z.spki }; break; }
        }
        if (!da) throw ungueltig('zu ihrem privaten Schlüssel fehlt das passende Zertifikat');
        aus.push(da);
      } catch (e) { grund = grund || (e.code ? e : kaputt()); }
    }
    if (!aus.length) throw grund;
    return aus;
  }

  return { lies, _: { hash, hmac, leiteAb, des3, rc2, cbc, bmp } }; // _ nur für die Tests mit bekannten Werten
});
