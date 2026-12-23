// pizza-Interpreter · Standardbibliothek: Json (JSON lesen und schreiben, SPEC §11.3, K-188)
// Abschnitt von site/js/pizza.js (gemeinsamer Gültigkeitsbereich; Reihenfolge und Bau: scripts/baue-pizza.js).
//
// Eigener Leser statt JSON.parse: Fehlerstelle, Reihenfolge der Schlüssel ("2" vor "1", "__proto__") und Tiefe sind festgelegt
// und in laufzeit/src/json.rs genauso. Beide Richtungen ohne Rekursion – offene Behälter liegen in einem Stapel und zählen in T
// (SPEC §14.4). Hier läuft kein Programmcode.

const JSON_M = tabelle({
  'lies': function (m, pos, ben) {
    const t = arg(pos, ben, 0, 'text');
    if (typeof t !== 'string') throw this.ananas('TypAnanas', 'Json.lies() braucht einen Text für \'text\', nicht ' + this.darstellung(t === undefined ? null : t) + '.');
    return this.jsonLies(t);
  },
  'schreibe': function (m, pos, ben) {
    const w = arg(pos, ben, 0, 'wert'), e = arg(pos, ben, 1, 'einzug');
    if (e !== undefined && !(Number.isInteger(e) && e >= 0 && e <= 8)) {
      throw this.ananas('LaufzeitAnanas', 'Der Einzug von Json.schreibe() ist eine ganze Zahl von 0 bis 8, nicht ' + this.darstellung(e) + '.');
    }
    return this.jsonSchreibe(w === undefined ? null : w, e === undefined ? 0 : e);
  }
});

class JsonLaufzeit {
  jsonLies(t) {
    const n = t.length, offen = [];
    let i = t.charCodeAt(0) === 0xFEFF ? 1 : 0;   // ein BOM am Anfang ist erlaubt, zählt aber als Zeichen
    // Stelle = erstes Zeichen, mit dem der Text kein JSON mehr werden kann (ab 1, wie zeichen(i)); zu kurz: Länge + 1
    const falsch = () => {
      let z = 1;
      for (let j = 0; j < i; j++, z++) if (t.codePointAt(j) > 0xFFFF) j++;
      return this.ananas('LaufzeitAnanas', 'Das ist kein gültiges JSON (Zeichen ' + z + ').');
    };
    const leer = () => { for (let c; (c = t.charCodeAt(i)) === 32 || c === 10 || c === 13 || c === 9;) i++; };
    const tiefer = () => { if (this.st + offen.length + 1 > MAX_STAPEL) throw this.stapel(); };
    const wort = (s, w) => {
      for (let j = 0; j < s.length; j++, i++) if (t[i] !== s[j]) throw falsch();
      return w;
    };
    const ziffern = () => {
      const ab = i;
      for (let c; (c = t.charCodeAt(i)) >= 48 && c <= 57;) i++;
      if (i === ab) throw falsch();
    };
    const zahl = () => {
      const ab = i;
      if (t[i] === '-') i++;
      if (t[i] === '0') i++; else ziffern();
      if (t[i] === '.') { i++; ziffern(); }
      if (t[i] === 'e' || t[i] === 'E') { i++; if (t[i] === '+' || t[i] === '-') i++; ziffern(); }
      const v = Number(t.slice(ab, i));
      return v === 0 ? 0 : v;   // -0 → 0 wie alsZahl()
    };
    const hex4 = () => {
      let v = 0;
      for (let j = 0; j < 4; j++, i++) {
        const c = t.charCodeAt(i), d = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1;
        if (d < 0) throw falsch();
        v = v * 16 + d;
      }
      return v;
    };
    const text = () => {
      let r = '', ab = ++i;
      for (;;) {
        const c = t.charCodeAt(i);
        if (c === 34) { r += t.slice(ab, i++); return r; }
        if (!(c >= 32)) throw falsch();   // Steuerzeichen oder Ende
        if (c !== 92) { i++; continue; }
        r += t.slice(ab, i++);
        const e = i < n ? 'bfnrt"\\/'.indexOf(t[i]) : -1;
        if (e >= 0) { r += '\b\f\n\r\t"\\/'[e]; i++; }
        else if (t[i] === 'u') {
          i++;
          let v = hex4();
          // nur ein echtes Paar ergibt ein Zeichen; ein einzelnes Surrogat ist keins → U+FFFD
          if (v >= 0xD800 && v < 0xE000) {
            const tief = v < 0xDC00 && /^\\u[dD][c-fC-F][0-9a-fA-F]{2}$/.test(t.slice(i, i + 6)) ? parseInt(t.slice(i + 2, i + 6), 16) : 0;
            if (tief) { v = 0x10000 + ((v - 0xD800) << 10) + (tief - 0xDC00); i += 6; } else v = 0xFFFD;
          }
          r += String.fromCodePoint(v);
        } else throw falsch();
        ab = i;
      }
    };
    const schluessel = () => {
      leer();
      if (t[i] !== '"') throw falsch();
      const k = text();
      leer();
      if (t[i] !== ':') throw falsch();
      i++;
      return k;
    };

    let b = null, k = null;   // offener Behälter (Blech oder Speisekarte) und sein Schlüssel
    for (;;) {
      leer();
      let w;
      switch (t[i]) {
        case '[':
          tiefer(); i++; leer();
          w = [];
          if (t[i] !== ']') { offen.push([b, k]); b = w; continue; }
          i++;
          break;
        case '{':
          tiefer(); i++; leer();
          w = new Map();
          if (t[i] !== '}') { offen.push([b, k]); b = w; k = schluessel(); continue; }
          i++;
          break;
        case '"': w = text(); break;
        case 't': w = wort('true', true); break;
        case 'f': w = wort('false', false); break;
        case 'n': w = wort('null', null); break;
        default: w = zahl();
      }
      // w einsortieren und alles schließen, was jetzt endet
      for (;;) {
        leer();
        if (b === null) { if (i < n) throw falsch(); return w; }
        const liste = Array.isArray(b);
        if (liste) b.push(w); else b.set(k, w);
        if (t[i] === ',') { i++; if (!liste) k = schluessel(); break; }
        if (t[i] !== (liste ? ']' : '}')) throw falsch();
        i++;
        w = b;
        [b, k] = offen.pop();
      }
    }
  }

  // Aufbau wie JSON.stringify(wert, null, einzug)
  jsonSchreibe(v, einzug) {
    // Die Stücke werden blockweise verbunden: eine Verkettung je Stück hielte ein Vielfaches des Texts im Speicher
    let aus = '', teile = [];
    const dazu = (s) => { if (teile.push(s) >= 8192) { aus += teile.join(''); teile = []; } };
    const offen = [], drin = new Set();   // offene Behälter: { b, it, k, n } – k = laufender Schlüssel, n = laufende Stelle
    const zeile = () => { if (einzug > 0) dazu('\n' + ' '.repeat(einzug * offen.length)); };
    // Ort in der Struktur, z. B. „ (bei faelle[2].datum)“; Stellen ab 1, ungewöhnliche Schlüssel als ["…"],
    // ab elf Ebenen nur die ersten und letzten fünf
    const ort = (tiefe) => {
      let p = '';
      for (let i = 0; i < tiefe; i++) {
        if (i === 5 && tiefe > 10) { p += '…'; i = tiefe - 5; }
        const o = offen[i];
        if (o.k === null) p += '[' + o.n + ']';
        else if (/^[a-zA-Z_\u0080-\uffff][a-zA-Z0-9_\u0080-\uffff]*$/.test(o.k)) p += (p === '' ? '' : '.') + o.k;
        else p += '[' + JSON.stringify(o.k) + ']';
      }
      return p === '' ? '.' : ' (bei ' + p + ').';
    };
    for (;;) {
      if (v === null || v === undefined) dazu('null');
      else if (typeof v === 'string') dazu(JSON.stringify(v));
      else if (typeof v === 'boolean') dazu(v ? 'true' : 'false');
      else if (typeof v === 'number') {
        if (!isFinite(v)) throw this.ananas('LaufzeitAnanas', 'JSON kennt kein ' + this.text(v) + ort(offen.length));
        dazu(this.text(v));
      } else if (Array.isArray(v) || v instanceof Map) {
        if (drin.has(v)) throw this.ananas('LaufzeitAnanas', 'Json.schreibe() kann nichts schreiben, das sich selbst enthält' + ort(offen.length));
        if (this.st + offen.length + 1 > MAX_STAPEL) throw this.stapel();
        drin.add(v);
        offen.push({ b: v, it: v[Symbol.iterator](), k: null, n: 0 });
        dazu(Array.isArray(v) ? '[' : '{');
      } else throw this.ananas('TypAnanas', 'Json.schreibe() kann ' + this.typName(v) + ' nicht schreiben' + ort(offen.length));
      // nächster Wert; Behälter ohne weitere Werte schließen
      for (;;) {
        if (offen.length === 0) return aus + teile.join('');
        const o = offen[offen.length - 1], liste = Array.isArray(o.b), x = o.it.next();
        if (!x.done) {
          if (o.n++ > 0) dazu(',');
          zeile();
          if (liste) { v = x.value; break; }
          const k = x.value[0];
          if (typeof k !== 'string') throw this.ananas('TypAnanas', 'Schlüssel sind in JSON Texte, nicht ' + this.typName(k) + ort(offen.length - 1));
          o.k = k;
          dazu(JSON.stringify(k) + (einzug > 0 ? ': ' : ':'));
          v = x.value[1];
          break;
        }
        offen.pop();
        drin.delete(o.b);
        if (o.n > 0) zeile();
        dazu(liste ? ']' : '}');
      }
    }
  }
}
laufzeitTeil(JsonLaufzeit);
