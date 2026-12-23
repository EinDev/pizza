// pizza-Interpreter · Standardbibliothek: Zwischenablage (nur schreiben, SPEC §11.4, K-187)
// Abschnitt von site/js/pizza.js (gemeinsamer Gültigkeitsbereich; Reihenfolge und Bau: scripts/baue-pizza.js).

const ZWISCHENABLAGE_MAX = 262144;   // 256 KiB UTF-8 je Text (wie HOST-ABI §2, Gruppe zwischenablage)

const ZWISCHENABLAGE_M = tabelle({
  // ja = kopiert; ohne Hülle, bei Ablehnung, Fehler oder zu langem Text nein – nie eine Ananas
  'lege': function (m, pos, ben) {
    const t = arg(pos, ben, 0, 'text');
    const text = t === undefined ? '' : this.text(t);
    let ok = false;
    if (this.onZwischenablage !== null && utf8Laenge(text) <= ZWISCHENABLAGE_MAX) {
      try { ok = this.onZwischenablage(text) === true; } catch (e) { ok = false; }
    }
    this.emit({ typ: 'zwischenablage', text, ok });
    return ok;
  }
});
