// Stammtisch-Würfeltest (SPEC §19): ein pizza-Programm am echten Dienst (durchreiche/stammtisch.mjs, im selben Prozess ohne Netz)
// neben zwei gewürfelten Gästen. Verbindungen reißen ab, der Dienst startet neu, Nachrichten kommen verzögert an. Am Ende müssen
//  - Programm, Gäste und Dienst denselben Zustand haben,
//  - die Meldungen von beiAenderung genau diesen Zustand ergeben (nichts verloren, nichts doppelt),
//  - der Wasm-Motor bei denselben Ereignissen dasselbe tun wie der Interpreter.
//   node tests/stammtisch/run.mjs [Läufe] [ab Saat]
import { createRequire } from "node:module";
import { Stammtisch } from "../../durchreiche/stammtisch.mjs";
import { leseKonfig } from "../../durchreiche/regeln.mjs";

const require = createRequire(import.meta.url);
const P = require("../../site/js/pizza.js");
const Z = require("../../site/js/pizzaiolo.js");

const PROGRAMM = `
Stammtisch tisch = neu Stammtisch("wuerfel");
Speisekarte<margherita, hawaii> spiegel = neu Speisekarte<margherita, hawaii>();
salami fehler = 0;
margherita vorher = "zu";
Zettel n = neu Zettel(0);
Theke theke = neu Theke("w", 200, 200);
Schild schild = neu Schild("");
schild.binde("text", () -> n.wert() + tisch.status() + tisch.schlüssel().länge());
leer pruefe() {
  // gemeldet wird vor dem nächsten Ereignis: Dann ist der Spiegel gleich dem Zustand
  Blech<margherita> s = tisch.schlüssel();
  falls (s.länge() != spiegel.länge()) { fehler += 1; }
  für (margherita k : s) { falls (spiegel.hole(k) != tisch.hole(k)) { fehler += 1; } }
}
tisch.beiStatus(s -> { Bote.sage((s + " " + tisch.code()));
  falls (s == "offen" && vorher == "verbindet") { für (margherita k : tisch.schlüssel()) { spiegel.lege(k, tisch.hole(k)); } }
  vorher = s; });
tisch.beiGaesten(() -> { Bote.sage((tisch.gaeste())); });
tisch.beiNachricht((w, von) -> { pruefe(); falls (w == "echo") { tisch.sende("da"); } });
tisch.beiAenderung((k, w, von) -> {
  falls (spiegel.hole(k) == w) { fehler += 1; Bote.sage(("doppelt " + k)); }
  falls (w != tisch.hole(k)) { fehler += 1; }
  falls (w == karton) { spiegel.entferne(k); } sonst { spiegel.lege(k, w); }
  falls (k == "b" && w == 3) { tisch.lege("c", "von b").entferne("b"); }
});
margherita name() { serviere (Zufall.wähle(["a", "b", "c", "d", "ä"])); }
Takt takt = neu Takt(100ms, m -> {
  salami x = Zufall.zahl(1, 12);
  falls (x <= 5) { tisch.lege(name(), Zufall.zahl(1, 5)); }
  falls (x == 6) { tisch.entferne(name()); }
  falls (x == 7) { tisch.legeWennFrei(name(), "frei " + Zufall.zahl(1, 9)); }
  falls (x == 8) { tisch.legeAlle(neu Speisekarte<margherita, hawaii>().lege("a", x * 10).lege(name(), Zufall.zahl(1, 5)), ersetze: Zufall.wahr(0.5)); }
  falls (x == 9) { tisch.lege("a", 1); tisch.lege("b", 2); tisch.entferne("a"); }
  falls (x == 10) { tisch.setzeProfil(Zufall.zahl(1, 3)); }
  falls (x == 11) { tisch.setzeZuschauen(Zufall.wahr(0.3)); }
  n.setze(x);
});
theke.zeige(neu Stapel([schild, takt], id: "s"));
tisch.betrete("AAAA", "p");
theke.bediene();
pruefe();
Bote.sage(("ENDE " + fehler));
Bote.sage((tisch.schlüssel().belege(k -> k + "=" + tisch.hole(k))));
`;

function wuerfel(saat) {
  let a = saat >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Leitung ohne Netz: hin und her je eine Schlange; geliefert wird, wenn der Würfel es will. */
class Leitung {
  constructor(dienst) {
    this.hin = []; this.her = []; this.zu = false; this.offen = true; this.maxBytes = 1e9; this.gehoert = 0;
    dienst.nimm(this, "x");
    clearTimeout(this.frist);
  }
  sende(t) { if (this.offen) this.her.push(t); }
  roh(b) { if (this.offen) { const n = b.length; let k = 2; if ((b[1] & 127) === 126) k = 4; else if ((b[1] & 127) === 127) k = 10; this.her.push(b.subarray(k, n).toString("utf8")); } }
  ping() {}
  schliesse() { this.trenne(); }
  trenne() { if (this.zu) return; this.zu = true; this.offen = false; this.hin = []; this.beiEnde(); }
  schritt() { if (this.hin.length && !this.zu) this.beiNachricht(this.hin.shift()); }
}

/** Gewürfelter Gast: schreibt ohne eigene Vorschau (Zustand = Folge des Dienstes). */
class Gast {
  constructor(welt) { this.w = welt; this.stand = null; this.marke = null; this.nr = 0; this.offen = new Map(); this.verbinde(); }
  verbinde() { this.l = new Leitung(this.w.dienst); this.betrete(); }
  betrete(stand) { this.schicke({ typ: "betrete", bereich: "wuerfel", code: "AAAA", profil: null, zuschauen: false, ...(this.marke ? { marke: this.marke } : {}), ...(stand ? { stand: [...this.stand] } : {}) }); }
  schicke(o) { this.l.hin.push(JSON.stringify({ v: 1, ...o })); }
  empfange() {
    if (!this.l.her.length) return;
    const n = JSON.parse(this.l.her.shift());
    if (n.typ === "raum") { this.stand = new Map(n.stand); this.marke = n.marke; this.nr = Math.max(this.nr, n.bestaetigt); this.offen.clear(); this.drin = true; }
    if (n.typ === "unbekannt") this.betrete(true);
    if (n.typ === "zustand") this.nimm(n);
    if (n.typ === "quittung") { const o = this.offen.get(n.nr); if (o && n.ok) this.nimm(o); this.offen.delete(n.nr); }
  }
  nimm(n) { if (n.ersetze) this.stand.clear(); for (const [k, v] of n.paare) this.stand.set(k, v); for (const k of n.weg || []) this.stand.delete(k); }
  tu(r) {
    if (this.l.zu) { this.drin = false; this.verbinde(); return; }
    if (!this.drin) return;
    const k = "abcdä"[Math.floor(r() * 5)], x = r(), nr = this.nr + 1, v = Math.floor(r() * 5) + 1;
    if (x < 0.5) { this.nr = nr; this.offen.set(nr, { paare: [[k, v]] }); this.schicke({ typ: "lege", nr, paare: [[k, v]] }); }
    else if (x < 0.6) { this.nr = nr; this.offen.set(nr, { paare: [], weg: [k] }); this.schicke({ typ: "entferne", nr, schluessel: k }); }
    else if (x < 0.7) { this.nr = nr; this.offen.set(nr, { paare: [[k, v]] }); this.schicke({ typ: "frei", nr, schluessel: k, wert: v }); }
    else if (x < 0.75) { this.nr = nr; this.offen.set(nr, { paare: [[k, v]], ersetze: true }); this.schicke({ typ: "lege", nr, paare: [[k, v]], ersetze: true }); }
    else if (x < 0.85) this.schicke({ typ: "sende", wert: "echo" });
    else if (x < 0.88) this.l.trenne();
  }
}

function lauf(saat) {
  const r = wuerfel(saat), uhr = { t: 0 };
  const neuerDienst = () => { const d = new Stammtisch({ ...leseKonfig({}), rateTischBetreten: 0 }, { jetzt: () => uhr.t }); clearInterval(d.uhr); return d; };
  const w = { dienst: neuerDienst() };
  const gaeste = [new Gast(w), new Gast(w)];
  let l = null, nr = 0, gemeldet = null, schritte = 0, ruhe = false;
  const ui = [], tisch = [];
  const alle = () => [...gaeste.map((g) => g.l), ...(l ? [l] : [])];
  const bewege = () => {
    for (const x of alle()) if (r() < 0.6) x.schritt();
    for (const g of gaeste) { if (r() < 0.6) g.empfange(); if (!ruhe ? r() < 0.3 : g.l.zu) g.tu(r); }
    if (ruhe) return;
    if (l && r() < 0.01) l.trenne();
    if (r() < 0.004) { const alt = w.dienst; w.dienst = neuerDienst(); for (const v of [...alt.verbindungen]) v.trenne(); }
  };
  const lies = () => {
    bewege();
    let ev = null;
    if (nr === 0) return null;
    if (l === null || (l.zu && !l.her.length)) {
      if (gemeldet === "verbunden") { gemeldet = "getrennt"; ev = { typ: "getrennt", nr }; }
      else if (r() < 0.5) { l = new Leitung(w.dienst); gemeldet = "verbunden"; ev = { typ: "verbunden", nr }; }
    } else if (l.her.length && r() < 0.7) ev = { typ: "dienst", nr, n: JSON.parse(l.her.shift()) };
    return ev;
  };
  const optionen = {
    zufallsSaat: saat, schrittLimit: 1e7,
    onStammtisch: (t) => { const b = JSON.parse(t); if (b.tu === "verbinde") nr = b.nr; else if (b.tu === "sende" && l && !l.zu) l.hin.push(JSON.stringify(b.n)); return true; },
    onStammtischLies: () => { const e = lies(); tisch.push(e); return e; },
    onUiWarte: () => {
      if (schritte++ > 260) ruhe = true;
      let e = r() < 0.4 && !ruhe ? { typ: "takt", id: "z2", anzahl: 1 } : { typ: "stammtisch" };
      if (schritte > 330) for (let i = 0; i < 2000 && (alle().some((x) => x.hin.length || (x !== l && x.her.length)) || gaeste.some((g) => g.l.zu || !g.drin)); i++) bewege();
      if (schritte > 420) e = null;
      ui.push(e);
      return e;
    },
  };
  const erst = P.run(PROGRAMM, optionen);
  const text = (x) => x.ereignisse.filter((e) => e.typ === "ausgabe").map((e) => e.text);
  const aus = text(erst), ende = aus.findIndex((x) => x.startsWith("ENDE"));
  const raum = w.dienst.raeume.get("wuerfel/AAAA");
  const probleme = [];
  if (ende < 0 || erst.exitCode !== 0) return { probleme: ["Lauf: " + JSON.stringify(erst.ereignisse.slice(-3))], erst, ui, tisch };
  if (aus[ende] !== "ENDE 0") probleme.push("Meldungen: " + aus[ende]);
  const soll = "[" + [...raum.stand].map(([k, v]) => k + "=" + v.replace(/"/g, "").replace(/,/g, ", ")).sort().join(", ") + "]";
  if (aus[ende + 1] !== soll) probleme.push("Zustand " + aus[ende + 1] + ", Dienst " + soll);
  for (const g of gaeste) {
    const s = JSON.stringify([...g.stand].sort()), d = JSON.stringify([...raum.stand].map(([k, v]) => [k, JSON.parse(v)]).sort());
    if (s !== d) probleme.push("Gast " + s + ", Dienst " + d);
  }
  // Dieselben Ereignisse noch einmal: Interpreter und Wasm gleich, auch in den Befehlen
  const wieder = { zufallsSaat: saat, schrittLimit: 1e7, uiEreignisse: ui.map((e) => e || { typ: "geschlossen" }), stammtischEreignisse: tisch };
  const a = P.run(PROGRAMM, wieder), b = Z.run(PROGRAMM, { ...wieder, motor: "wasm" });
  const f = (x) => x.ereignisse.filter((e) => e.typ !== "motor" && e.typ !== "ende").map((e) => JSON.stringify(e)).concat("Schritte " + x.schritte);
  const fa = f(a), fb = f(b), i = fa.findIndex((x, j) => x !== fb[j]);
  if (b.motor !== "wasm") probleme.push("nicht Wasm");
  if (i >= 0 || fa.length !== fb.length) probleme.push("Motoren ab " + i + ":\n  " + fa[i] + "\n  " + fb[i]);
  return { probleme, befehle: a.ereignisse.filter((e) => e.typ === "stammtisch").length };
}

const laeufe = Number(process.argv[2] || 60), ab = Number(process.argv[3] || 1);
let rot = 0, befehle = 0;
for (let s = ab; s < ab + laeufe; s++) {
  const e = lauf(s);
  befehle += e.befehle || 0;
  if (e.probleme.length) { rot++; console.log("✗ Saat " + s + ": " + e.probleme.join("\n  ")); if (rot >= 5) break; }
}
console.log((rot ? "✗ " + rot + " rot" : "✓ Stammtisch: " + laeufe + " gewürfelte Runden, " + befehle + " Befehle, überall derselbe Zustand, Interpreter = Wasm"));
process.exit(rot ? 1 : 0);
