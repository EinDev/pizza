"use strict";
// Theke v8 (SPEC §16.12, KLAERUNGEN K-193 … K-198): Raster mit Teil-Updates, Dialog, Kürzel, Fenstergröße. Black-Box-Fälle mit
// vorgegebenen Renderer-Ereignissen und exakter Liste der ui-Nachrichten. Erwartungen aus SPEC/KLAERUNGEN.
const { P, F } = require("../lib/helfer");
const T = "§16.12 Theke v8 (K-193 … K-198)";

const fenster = (titel, breite = 480, hoehe = 360) => ({ v: 1, op: "fenster", titel, breite, hoehe });
const baum = (wurzel) => ({ v: 1, op: "baum", wurzel });
const aendere = (...aenderungen) => ({ v: 1, op: "aendere", aenderungen });
const schliesse = () => ({ v: 1, op: "schliesse" });

module.exports = [
  F(T, "K-193: Zellen zählen ab 1, die Nachricht ab 0; aendere nennt nur geänderte Zellen mit ihrem ganzen Zustand; gleicher Wert → keine Nachricht", P`
Theke t = neu Theke("R");
Raster r = neu Raster(2, 3, id: "r");
r.zelle(2, 1, zeichen: "a", gruppe: 2);
r.beiKlick((z, s) -> { r.zelle(z, s, farbe: "#00ff00").zelle(1, 1, zeichen: karton); });
t.zeige(r);
t.bediene();
`, {
    uiEreignisse: [{ typ: "klick", id: "r", z: 2, s: 1 }, { typ: "klick", id: "r", z: 2, s: 1 }, { typ: "klick", id: "r", z: 3, s: 1 }],
    out: [],
    ui: [
      fenster("R"),
      baum({ id: "r", art: "raster", zeilen: 2, spalten: 3, zellen: [[3, { z: "a", g: 2 }]], hoert: ["klick"] }),
      aendere({ id: "r", zellen: [[3, { z: "a", f: "#00ff00", g: 2 }]] }),
    ],
  }),
  F(T, "K-193: Ziehen meldet die Startzelle zuerst; gesperrt laufen nur beiUeber und beiFokus", P`
Theke t = neu Theke("Z");
Raster r = neu Raster(4, 4, id: "r");
r.beiZiehen((z, s, erste) -> Bote.sage(z + "," + s + " " + erste));
r.beiZiehEnde(() -> { Bote.sage("los"); r.aktiv(nein); });
r.beiUeber((z, s) -> Bote.sage("über " + z + "," + s));
r.beiFokus((z, s) -> Bote.sage("Fokus " + r.fokus()));
t.zeige(r);
t.bediene();
`, {
    uiEreignisse: [{ typ: "fokus", id: "r", z: 1, s: 1 }, { typ: "ziehen", id: "r", z: 1, s: 1, erste: true }, { typ: "ziehen", id: "r", z: 1, s: 2, erste: false }, { typ: "ziehende", id: "r" },
      { typ: "ziehen", id: "r", z: 1, s: 1, erste: true }, { typ: "ziehende", id: "r" }, { typ: "ueber", id: "r", z: 4, s: 4 }, { typ: "fokus", id: "r", z: 2, s: 3 }],
    out: ["Fokus [1, 1]", "1,1 ja", "1,2 nein", "los", "über 4,4", "Fokus [2, 3]"],
  }),
  F(T, "K-194: Der Gast schließt den Dialog → Zustand zuerst, dann beiSchliessen; schliesse() ruft es nicht", P`
Theke t = neu Theke("D");
Dialog d = neu Dialog("Frage", neu Schild("?", id: "s"), id: "d");
d.beiSchliessen(() -> Bote.sage("zu " + d.offen()));
Tastatur k = neu Tastatur(taste -> { falls (taste == "Strg+o") { d.oeffne(); } sonst { d.schliesse(); } }, kuerzel: ja, id: "k");
t.zeige(neu Stapel([d, k], id: "w"));
t.bediene();
t.schliesse();
`, {
    uiEreignisse: [{ typ: "taste", id: "k", taste: "Strg+o" }, { typ: "aenderung", id: "d", wert: false }, { typ: "aenderung", id: "d", wert: false }, { typ: "taste", id: "k", taste: "Strg+o" }, { typ: "taste", id: "k", taste: "x" }],
    out: ["zu nein"],
    ui: [
      fenster("D"),
      baum({ id: "w", art: "stapel", kinder: [{ id: "d", art: "dialog", titel: "Frage", kinder: [{ id: "s", art: "schild", text: "?" }] }, { id: "k", art: "tastatur", kuerzel: true }] }),
      aendere({ id: "d", offen: true }), aendere({ id: "d", offen: true }), aendere({ id: "d", offen: false }),
    ],
  }),
  F(T, "K-198: bis zur ersten Meldung gilt der Konstruktor, danach die Meldung; beiGroesse nur bei neuer Größe; vollbild ist eine Bitte", P`
Theke t = neu Theke("G", breite: 600, hoehe: 300);
Schild s = neu Schild(id: "s").binde("text", () -> t.fensterBreite() + " " + t.vollbild());
t.beiGroesse((b, h) -> { Bote.sage(b + "×" + h); t.vollbild(ja); });
Bote.sage(t.kannVollbild());
t.zeige(s);
t.bediene();
`, {
    uiEreignisse: [{ typ: "groesse", breite: 600, hoehe: 300, vollbild: false, kann: true }, { typ: "groesse", breite: 400, hoehe: 300, vollbild: false, kann: true }, { typ: "groesse", breite: 1920, hoehe: 1080, vollbild: true, kann: true }],
    out: ["nein", "400×300", "1920×1080"],
    ui: [
      fenster("G", 600, 300),
      baum({ id: "s", art: "schild", text: "600 nein" }),
      aendere({ id: "s", text: "400 nein" }),   // gepufferte Änderungen gehen vor der Bitte hinaus
      { v: 1, op: "vollbild", an: true },
      aendere({ id: "s", text: "1920 ja" }),
    ],
  }),
];
