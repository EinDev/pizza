// Projektverwaltung des Playgrounds (PROJEKTE.md §3.1–§3.3, K-142, Nutzerentscheidungen F11/F12): genau EIN aktives Projekt je
// Fenster, dessen Dateien im Speicher liegen; alle Projekte in der Ablage (IndexedDB, sonst nur im Speicher). Ohne DOM – die
// Oberfläche (tabs.js, dateibaum.js, projektmenue.js) hört auf Ereignisse und ruft die Methoden unten.
//
// Ereignisse (an(art, fn)): "wechsel" (anderes Projekt aktiv), "dateien" (Dateiliste/Hauptdatei geändert), "liste" (Projektliste),
// "extern" ({ pfad }: Datei in einem anderen Fenster gespeichert und hier neu geladen), "felder" (Argumente in einem anderen Fenster
// geändert), "meldung" ({ text, art }).
import {
  HAUPTDATEI_STANDARD, PROJEKTDATEI, pruefePfad, dateiArt, istBinaerArt, sammlung as baueSammlung, projektNameAus, eindeutigerPfad,
  aendereProjektdatei, leseProjektdateiLokal, mitProjektdatei as ergaenzeProjektdatei, ersatzHauptdatei, pizzaPfadAusName, istPruefung,
} from "./projekt.js";
import { oeffneAblage, GEMEINSAME_FELDER } from "./ablage.js";
import { migriereTabs, leseAlteTabs, ALTE_TABS, MAX_PAPIERKORB } from "./migration.js";

const SCHLUESSEL = /^[A-Za-z0-9_-]{43}$/;   // Bearbeitungsschlüssel eines geteilten Links
export const AKTIV_SCHLUESSEL = "pizza.projekt";
const SPEICHER_VERZOEGERUNG = 400;
const SPEICHER_SPAETESTENS = 2000;   // auch bei ununterbrochenem Tippen
const SPEICHER_ERNEUT = 5000;        // nach einem Fehlschlag

let zaehler = 0;
export const neueProjektId = () => "p" + Date.now().toString(36) + (zaehler++).toString(36) + Math.floor(Math.random() * 1296).toString(36);

const sitzung = {
  hole(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
  setze(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* egal */ } },
};

/** Neuer Projekt-Datensatz (Felder wie PROJEKTE §3.2). */
export function neuerDatensatz({ id = neueProjektId(), name, hauptdatei, args = "", quelle = null, offen, jetzt = Date.now() }) {
  return {
    id, name: projektNameAus(name), hauptdatei, args, erstellt: jetzt, geaendert: jetzt,
    offen: offen || [hauptdatei], aktiv: hauptdatei, angeheftet: [], quelle, teilen: null, ordner: [],
  };
}

/**
 * @param {{ speicher: { hole, setze, entferne? }, willkommen: string, ablage?: object, kanal?: BroadcastChannel | null }} o
 */
export async function erstelleProjekte({ speicher, willkommen, ablage = null, kanal } = {}) {
  ablage = ablage || await oeffneAblage();
  const fensterId = neueProjektId();
  const hoerer = new Map();
  const melde = (art, daten) => {
    if (art === "meldung" && !hoerer.has(art)) { fruehe.push(daten); return; }
    for (const fn of hoerer.get(art) || []) { try { fn(daten); } catch (e) { console.error(e); } }
  };
  const fruehe = []; // Meldungen aus dem Start, bevor jemand zuhört

  if (kanal === undefined) { try { kanal = typeof BroadcastChannel === "function" ? new BroadcastChannel("pizza-projekte") : null; } catch (e) { kanal = null; } }

  /** id → Datensatz (auch gelöschte, mit Feld geloescht) */
  const datensaetze = new Map();
  for (const p of await ablage.ladeProjekte()) if (p && p.id) datensaetze.set(p.id, normalisiere(p));

  // ---------- Projektzustände ----------
  // Ein Zustand trägt alles, was noch nicht in der Ablage steht, selbst: So geht nichts verloren, wenn das Speichern fehlschlägt und
  // man inzwischen das Projekt wechselt (dann wartet er in `wartend` auf den nächsten Versuch).
  /** { rec, dateien: Map(pfad → { inhalt, basis, gespeichert }), schmutzig, weg, umbenannt, recSchmutzig, stand, migration? } */
  let aktiv = null;
  let timer = null, geplantSeit = 0;
  const wartend = new Map(); // id → Zustand, dessen Speichern aussteht
  let fehlschlagGemeldet = false;

  function normalisiere(p) {
    const r = { ...p };
    r.offen = Array.isArray(r.offen) ? r.offen.filter((x) => typeof x === "string") : [];
    r.angeheftet = Array.isArray(r.angeheftet) ? r.angeheftet.filter((x) => typeof x === "string") : [];
    r.ordner = Array.isArray(r.ordner) ? r.ordner.filter((x) => typeof x === "string") : [];
    r.args = typeof r.args === "string" ? r.args : "";
    r.name = projektNameAus(r.name);
    r.teilen = normalisiereTeilen(r.teilen);
    if (!SCHLUESSEL.test(String(r.teilenSchluessel))) delete r.teilenSchluessel;
    r.app = r.app && typeof r.app === "object" ? r.app : null;
    return r;
  }
  const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const standVon = (rec) => Object.fromEntries(GEMEINSAME_FELDER.map((f) => [f, structuredClone(rec[f])]));
  const geaenderteFelder = (z) => GEMEINSAME_FELDER.filter((f) => !gleich(z.rec[f], z.stand[f]));
  function neuerZustand(rec, dateien) {
    return {
      rec, dateien, stand: standVon(rec), recSchmutzig: false,
      schmutzig: new Set(),   // Pfade mit ungespeichertem Inhalt
      weg: new Set(),         // gelöschte Pfade, noch aus der Ablage zu entfernen
      umbenannt: {},          // alt → neu seit dem letzten Speichern (für andere Fenster)
      schreibvorgaenge: 0,
    };
  }
  /** Zustand eines neuen Projekts: noch nichts davon steht in der Ablage. liste: [{ pfad, inhalt, basis }]. */
  function ungespeicherterZustand(rec, liste) {
    const z = neuerZustand(rec, new Map(liste.map((d) => [d.pfad, { inhalt: d.inhalt, basis: d.basis, gespeichert: null }])));
    for (const d of liste) z.schmutzig.add(d.pfad);
    z.recSchmutzig = true;
    wartend.set(rec.id, z);
    return z;
  }
  const istOffen = (z) => z.recSchmutzig || z.schmutzig.size > 0 || z.weg.size > 0;
  const sichtbare = () => [...datensaetze.values()].filter((p) => !p.geloescht).sort((a, b) => b.geaendert - a.geaendert);

  /** Datensatz an die vorhandenen Dateien angleichen (z. B. nach Löschen, auch in einem anderen Fenster). */
  function gleicheAn({ rec, dateien }) {
    if (!dateien.has(rec.hauptdatei)) rec.hauptdatei = ersatzHauptdatei(dateien.keys()) || [...dateien.keys()].sort()[0];
    rec.offen = rec.offen.filter((p) => dateien.has(p));
    if (!rec.offen.length) rec.offen = [rec.hauptdatei];
    if (!rec.offen.includes(rec.aktiv)) rec.aktiv = rec.offen[0];
    rec.angeheftet = rec.angeheftet.filter((p) => rec.offen.includes(p));
  }

  async function lade(id) {
    if (wartend.has(id)) { const z = wartend.get(id); gleicheAn(z); return z; }
    const liste = await ablage.ladeDateien(id);
    const z = neuerZustand(datensaetze.get(id), new Map());
    for (const d of liste) z.dateien.set(d.pfad, { inhalt: d.inhalt, basis: d.basis === undefined ? d.inhalt : d.basis, gespeichert: d.inhalt });
    if (!z.dateien.size) {
      const pfad = z.rec.hauptdatei && dateiArt(z.rec.hauptdatei) === "pizza" ? z.rec.hauptdatei : HAUPTDATEI_STANDARD;
      z.dateien.set(pfad, { inhalt: "", basis: "", gespeichert: null });
      z.schmutzig.add(pfad);
    }
    gleicheAn(z);
    return z;
  }
  function aktiviere(z) {
    if (aktiv && aktiv !== z && istOffen(aktiv)) { wartend.set(aktiv.rec.id, aktiv); planeSpeichern(); }
    aktiv = z;
    datensaetze.set(z.rec.id, z.rec);
    merkeAktiv(z.rec.id);
  }

  function merkeAktiv(id) { sitzung.setze(AKTIV_SCHLUESSEL, id); speicher.setze(AKTIV_SCHLUESSEL, id); }

  // ---------- Speichern (entprellt wie früher die Tabs, zusätzlich sofort bei pagehide) ----------
  function planeSpeichern(warte = SPEICHER_VERZOEGERUNG) {
    clearTimeout(timer);
    const jetzt = Date.now();
    geplantSeit = geplantSeit || jetzt;
    timer = setTimeout(() => speichern(), Math.max(0, Math.min(warte, geplantSeit + SPEICHER_SPAETESTENS - jetzt)));
  }
  /** Nimmt die offenen Änderungen eines Zustands heraus (Eintrag für ablage.schreibeProjekte); zurueck() legt sie wieder hinein. */
  function nimm(z) {
    const { rec, dateien } = z;
    const pfade = [...z.schmutzig].filter((p) => dateien.has(p)), geloescht = [...z.weg], felder = geaenderteFelder(z);
    const { umbenannt, stand } = z;
    const inhalte = pfade.map((p) => ({ pfad: p, inhalt: dateien.get(p).inhalt, basis: dateien.get(p).basis }));
    z.schmutzig.clear(); z.weg.clear(); z.recSchmutzig = false; z.umbenannt = {}; z.stand = standVon(rec);
    z.schreibvorgaenge++;
    return {
      z,
      eintrag: { projekt: { ...rec }, dateien: inhalte, geloescht, felder },
      meldung: { fenster: fensterId, projekt: rec.id, pfade, geloescht, umbenannt },
      fertig() {
        for (const d of inhalte) { const x = dateien.get(d.pfad); if (x) x.gespeichert = d.inhalt; }
        if (wartend.get(rec.id) === z && !istOffen(z)) wartend.delete(rec.id);
      },
      zurueck() {
        for (const p of pfade) if (dateien.has(p)) z.schmutzig.add(p); else z.weg.add(p);
        for (const p of geloescht) if (!dateien.has(p)) z.weg.add(p);
        for (const f of felder) z.stand[f] = stand[f];
        z.umbenannt = verkette(umbenannt, z.umbenannt);
        z.recSchmutzig = true;
        if (datensaetze.has(rec.id)) wartend.set(rec.id, z);
      },
    };
  }
  /** Schreibt Pakete aus nimm() zusammen, alles oder nichts → Fehler | null. */
  async function schreibe(pakete, sofort) {
    try {
      await ablage.schreibeProjekte(pakete.map((p) => p.eintrag), { sofort });
    } catch (e) {
      for (const p of pakete) p.zurueck();
      return e || new Error("unbekannter Fehler");
    }
    for (const p of pakete) {
      p.fertig();
      if (kanal) { try { kanal.postMessage(p.meldung); } catch (e) { /* egal */ } }
    }
    // Alte Tabs erst nach erfolgreichem Schreiben entfernen – und nur, wenn die Projekte dauerhaft liegen
    if (pakete.some((p) => p.z.migration)) {
      for (const p of pakete) p.z.migration = false;
      if (ablage.dauerhaft && speicher.entferne) speicher.entferne(ALTE_TABS);
    }
    return null;
  }
  /**
   * Alles Offene speichern, je Projekt eine Transaktion (die Projekte einer Migration zusammen). Läuft bis zum Abschicken ohne
   * Warten – mit `sofort` übersteht es das Verlassen der Seite. Was fehlschlägt, bleibt offen und kommt später wieder dran.
   */
  async function speichern({ sofort = false } = {}) {
    clearTimeout(timer);
    timer = null; geplantSeit = 0;
    if (sofort) ablage.festschreiben().catch(() => {}); // Fehler meldet schon der erste Versuch
    const offen = [...new Set([aktiv, ...wartend.values()])].filter((z) => z && istOffen(z));
    if (!offen.length) return true;
    const migration = offen.filter((z) => z.migration);
    const gruppen = [...(migration.length ? [migration] : []), ...offen.filter((z) => !z.migration).map((z) => [z])];
    const fehler = (await Promise.all(gruppen.map((g) => schreibe(g.map(nimm), sofort)))).find(Boolean);
    if (!fehler) { fehlschlagGemeldet = false; return true; }
    if (!fehlschlagGemeldet) meldeFehlschlag(fehler);
    fehlschlagGemeldet = true;
    if (!timer) { timer = setTimeout(() => speichern(), SPEICHER_ERNEUT); if (timer.unref) timer.unref(); }
    return false;
  }
  function meldeFehlschlag(e) {
    melde("meldung", { text: "Speichern im Browser fehlgeschlagen (" + (e && e.message ? e.message : String(e)) + "). Sichere dein Projekt als ZIP.", art: "fehler" });
  }
  const aendereRec = (geaendert = true) => { aktiv.recSchmutzig = true; if (geaendert) aktiv.rec.geaendert = Date.now(); planeSpeichern(); };
  /** Datensatz eines beliebigen Projekts speichern; felder: was davon hier geändert wurde. */
  async function speichereRec(p, felder) {
    const z = aktiv && aktiv.rec.id === p.id ? aktiv : wartend.get(p.id);
    if (z) { z.recSchmutzig = true; return speichern(); }
    try { await ablage.schreibeProjekte([{ projekt: p, felder }]); return true; } catch (e) { meldeFehlschlag(e); return false; }
  }

  // ---------- erster Start: Migration der alten Tabs (F12) oder Willkommen ----------
  // pizza.tabs gibt es nur noch, solange die Migration nicht gelungen ist (oder ohne dauerhafte Ablage) → dann erneut versuchen
  let startId = null;
  {
    const alt = leseAlteTabs(speicher);
    const m = alt ? migriereTabs(alt, { neueId: neueProjektId }) : null;
    if (m && m.projekte.length) {
      for (const { projekt, dateien } of m.projekte) {
        const r = normalisiere(projekt);
        datensaetze.set(r.id, r);
        ungespeicherterZustand(r, dateien).migration = true;
      }
      startId = m.aktiv;
    } else if (!datensaetze.size) {
      const p = neuerDatensatz({ name: "willkommen", hauptdatei: "willkommen.pizza" });
      datensaetze.set(p.id, p);
      ungespeicherterZustand(p, [{ pfad: p.hauptdatei, inhalt: willkommen, basis: willkommen }]);
      startId = p.id;
    }
  }

  // ---------- aktives Projekt ----------
  const startKandidat = [startId, sitzung.hole(AKTIV_SCHLUESSEL), speicher.hole(AKTIV_SCHLUESSEL)].find((id) => id && datensaetze.has(id) && !datensaetze.get(id).geloescht);
  let erstes = startKandidat || (sichtbare()[0] && sichtbare()[0].id);
  if (!erstes) {
    const p = neuerDatensatz({ name: "unbenannt-1", hauptdatei: "unbenannt-1.pizza" });
    datensaetze.set(p.id, p);
    ungespeicherterZustand(p, [{ pfad: p.hauptdatei, inhalt: "", basis: "" }]);
    erstes = p.id;
  }
  await speichern();
  aktiviere(await lade(erstes));

  // ---------- mehrere Fenster (BroadcastChannel „pizza-projekte“) ----------
  if (kanal) {
    kanal.onmessage = async (m) => {
      const d = m && m.data;
      if (!d || d.fenster === fensterId || !d.projekt) return;
      const z = aktiv, nr = z.schreibvorgaenge;
      const hier = d.projekt === z.rec.id;
      const [alle, neu] = await Promise.all([ablage.ladeProjekte().catch(() => null), hier ? ablage.ladeDateien(d.projekt).catch(() => null) : null]);
      // Inzwischen selbst gespeichert: Das Gelesene kann älter sein als der eigene Stand → noch einmal lesen
      if (hier && z === aktiv && z.schreibvorgaenge !== nr) return kanal.onmessage(m);
      if (alle) {
        for (const p of alle) if (p.id !== aktiv.rec.id && !wartend.has(p.id)) datensaetze.set(p.id, normalisiere(p));
        for (const id of [...datensaetze.keys()]) if (!alle.some((p) => p.id === id) && id !== aktiv.rec.id && !wartend.has(id)) datensaetze.delete(id);
      }
      const p = alle && alle.find((x) => x.id === d.projekt);
      if (hier && neu && p && z === aktiv) uebernimm(z, normalisiere(p), neu, d);
      melde("liste");
    };
  }
  /** Stand eines anderen Fensters für das aktive Projekt übernehmen – außer, was hier selbst geändert und noch nicht gespeichert ist. */
  function uebernimm(z, gespeichert, neu, { pfade = [], geloescht = [], umbenannt = {} }) {
    const { rec: r, dateien } = z;
    const da = new Set(neu.map((n) => n.pfad));
    // Umbenannte Dateien samt Tab (und ungespeicherter Änderung) mitnehmen
    const abb = Object.fromEntries(Object.entries(umbenannt).filter(([alt, ziel]) => dateien.has(alt) && !da.has(alt) && da.has(ziel) && !dateien.has(ziel)));
    benenneUm(z, abb);
    let anders = Object.keys(abb).length > 0;
    const argsVorher = r.args;
    const extern = [];
    for (const n of neu) {
      if (!pfade.includes(n.pfad) || z.weg.has(n.pfad)) continue;
      const lokal = dateien.get(n.pfad);
      if (lokal && lokal.inhalt !== lokal.gespeichert) {
        melde("meldung", { text: "„" + n.pfad + "“ wurde in einem anderen Fenster geändert – zuletzt gespeichert gewinnt.", art: "info" });
        continue;
      }
      dateien.set(n.pfad, { inhalt: n.inhalt, basis: n.basis, gespeichert: n.inhalt });
      if (lokal && lokal.inhalt !== n.inhalt) extern.push(n.pfad); else anders = true;
    }
    for (const p of geloescht) {
      const lokal = dateien.get(p);
      if (lokal && !da.has(p) && lokal.inhalt === lokal.gespeichert && dateien.size > 1) { dateien.delete(p); anders = true; }
    }
    for (const f of GEMEINSAME_FELDER) {
      // Der Datensatz kann schon weiter sein als diese Nachricht: Die Hauptdatei folgt dann mit der Nachricht, die ihre Datei bringt
      if (f === "hauptdatei" && !dateien.has(gespeichert[f])) continue;
      if (gleich(r[f], z.stand[f]) && !gleich(r[f], gespeichert[f])) { r[f] = gespeichert[f]; if (f === "hauptdatei" || f === "ordner") anders = true; }
      z.stand[f] = structuredClone(gespeichert[f]);
    }
    r.geaendert = Math.max(r.geaendert, gespeichert.geaendert);
    gleicheAn(z);
    if (anders) melde("dateien", { umbenannt: abb });
    for (const pfad of extern) melde("extern", { pfad });
    if (r.args !== argsVorher) melde("felder");
  }

  // ---------- Hilfen ----------
  const rec = () => aktiv.rec;
  const datensatz = (id) => (aktiv && aktiv.rec.id === id ? rec() : datensaetze.get(id));
  const istProjektdateiGueltig = () => {
    const t = aktiv.dateien.get(PROJEKTDATEI);
    const r = t ? leseProjektdateiLokal(t.inhalt) : null;
    return r && !r.fehler ? r : null;
  };
  function eindeutigerName(name, ausser) {
    const belegt = new Set(sichtbare().filter((p) => p.id !== ausser).map((p) => p.name));
    if (!belegt.has(name)) return name;
    for (let i = 2; ; i++) { const n = name + "-" + i; if (!belegt.has(n)) return n; }
  }
  /** Umbenennungen a → b und dann b → c zu einer Abbildung alt → neu zusammenfassen. */
  function verkette(erst, dann) {
    const r = {}, ziele = new Set(Object.values(erst));
    for (const [alt, neu] of Object.entries(erst)) r[alt] = dann[neu] || neu;
    for (const [alt, neu] of Object.entries(dann)) if (!ziele.has(alt)) r[alt] = neu;
    return r;
  }
  /** Dateien nach { alt → neu } umbenennen, samt Tabs: erst alle herausnehmen, dann alle einsetzen – ein Ziel darf selbst wegziehen. */
  function benenneUm(z, abb) {
    const { rec: r, dateien } = z;
    const neu = (p) => (Object.hasOwn(abb, p) ? abb[p] : p);
    const eintraege = Object.keys(abb).map((p) => [neu(p), dateien.get(p), z.schmutzig.has(p)]);
    for (const p of Object.keys(abb)) { dateien.delete(p); z.schmutzig.delete(p); }
    for (const [p, d, offen] of eintraege) { dateien.set(p, d); if (offen) z.schmutzig.add(p); }
    r.offen = r.offen.map(neu);
    r.angeheftet = r.angeheftet.map(neu);
    r.aktiv = neu(r.aktiv);
  }
  /** Ein Projekt aus einer Quelle (Beispiel, Doku, Link) weicht dauerhaft von ihr ab – auch nach Strg+S (basis = inhalt). */
  const merkeAbwandlung = () => { if (rec().quelle) rec().abgewandelt = true; };
  function papierkorbAufraeumen() {
    const geloescht = [...datensaetze.values()].filter((p) => p.geloescht).sort((a, b) => b.geloescht - a.geloescht);
    for (const p of geloescht.slice(MAX_PAPIERKORB)) { datensaetze.delete(p.id); wartend.delete(p.id); ablage.loescheProjekt(p.id).catch(meldeFehlschlag); }
  }
  /** pizza.json mitziehen (name/hauptdatei), falls vorhanden und gültig (PROJEKTE §1.4). */
  function projektdateiNachziehen(felder) {
    const d = aktiv.dateien.get(PROJEKTDATEI);
    if (!d || typeof d.inhalt !== "string") return;
    const neu = aendereProjektdatei(d.inhalt, felder);
    if (neu != null && neu !== d.inhalt) { d.inhalt = neu; aktiv.schmutzig.add(PROJEKTDATEI); melde("extern", { pfad: PROJEKTDATEI }); }
  }

  /** Feld eines (auch nicht aktiven) Projekts ändern und sofort speichern; zählt nicht als Bearbeitung. */
  async function wechsle(id) {
    if (!datensaetze.has(id) || datensaetze.get(id).geloescht || (aktiv && aktiv.rec.id === id)) return false;
    await speichern();
    aktiviere(await lade(id));
    melde("wechsel");
    return true;
  }

  /** Neues Projekt anlegen und aktivieren. dateien: { pfad → inhalt }; unveraendert: basis = inhalt (kein „geändert“-Punkt). */
  async function neu({ name = null, dateien = null, hauptdatei = null, quelle = null, args = "", unveraendert = true, teilen = null } = {}) {
    let n = name;
    if (!n) { let i = 1; const namen = new Set(sichtbare().map((p) => p.name)); while (namen.has("unbenannt-" + i)) i++; n = "unbenannt-" + i; }
    n = eindeutigerName(projektNameAus(n));
    const ds = dateien && Object.keys(dateien).length ? dateien : { [hauptdatei || pizzaPfadAusName(n)]: "" };
    let hd = hauptdatei && ds[hauptdatei] != null ? hauptdatei : null;
    if (!hd) {
      const pj = leseProjektdateiLokal(ds[PROJEKTDATEI]);
      if (pj && !pj.fehler && pj.hauptdatei && ds[pj.hauptdatei] != null) hd = pj.hauptdatei;
    }
    if (!hd) hd = ersatzHauptdatei(Object.keys(ds)) || Object.keys(ds)[0];
    // Startwert des Felds „Argumente“ aus pizza.json (PROJEKTE §1.2) – danach lokal je Projekt
    let a = args;
    if (!a) {
      const pj = leseProjektdateiLokal(ds[PROJEKTDATEI]);
      if (pj && !pj.fehler && pj.args && pj.args.length) a = pj.args.map((x) => (/^[^\s"'\\]+$/.test(x) ? x : '"' + x.replace(/[\\"]/g, "\\$&") + '"')).join(" ");
    }
    const p = neuerDatensatz({ name: n, hauptdatei: hd, quelle, args: a });
    p.offen = [hd];
    p.teilen = normalisiereTeilen(teilen);
    datensaetze.set(p.id, p);
    const liste = Object.entries(ds).map(([pfad, inhalt]) => ({ pfad, inhalt, basis: unveraendert ? inhalt : (typeof inhalt === "string" ? "" : inhalt) }));
    const z = ungespeicherterZustand(p, liste);
    await speichern();
    aktiviere(z);
    melde("liste");
    melde("wechsel");
    return p;
  }
  async function loesche(id = aktiv.rec.id) {
    const p = datensaetze.get(id);
    if (!p || p.geloescht) return;
    if (aktiv && aktiv.rec.id === id) await speichern();
    p.geloescht = Date.now();
    await speichereRec(p, []);
    papierkorbAufraeumen();
    if (aktiv && aktiv.rec.id === id) {
      const naechstes = sichtbare()[0];
      if (naechstes) { aktiviere(await lade(naechstes.id)); melde("wechsel"); }
      else await neu({});
    }
    melde("liste");
  }

  async function wiederherstellen(id) {
    const p = datensaetze.get(id);
    if (!p || !p.geloescht) return false;
    delete p.geloescht;
    p.name = eindeutigerName(p.name, p.id);
    p.geaendert = Date.now();
    await speichereRec(p, ["name"]);
    melde("liste");
    await wechsle(id);
    return true;
  }

  return {
    get dauerhaft() { return ablage.dauerhaft; },
    get grund() { return ablage.grund; },
    ablage,
    an(art, fn) {
      if (!hoerer.has(art)) hoerer.set(art, []);
      hoerer.get(art).push(fn);
      if (art === "meldung") for (const m of fruehe.splice(0)) melde(art, m);
    },
    /** Steht das aktive Projekt vollständig in der Ablage? (false nach einem Fehlschlag, bis der nächste Versuch gelingt) */
    get gesichert() { return !istOffen(aktiv); },

    // ----- Projekte -----
    get aktiv() { return rec(); },
    liste: () => sichtbare().map((p) => ({ ...p })),
    papierkorb: () => [...datensaetze.values()].filter((p) => p.geloescht).sort((a, b) => b.geloescht - a.geloescht).map((p) => ({ ...p })),
    findeQuelle: (quelle) => sichtbare().find((p) => p.quelle === quelle) || null,
    wechsle,
    neu,
    loesche,
    wiederherstellen,
    async umbenennen(name) {
      const n = eindeutigerName(projektNameAus(name), rec().id);
      if (n === rec().name) return n;
      rec().name = n;
      projektdateiNachziehen({ name: n });
      aendereRec();
      melde("liste");
      return n;
    },
    async dupliziere() {
      await speichern();
      const ds = {};
      for (const [p, d] of aktiv.dateien) ds[p] = d.inhalt instanceof Uint8Array ? d.inhalt.slice() : d.inhalt;
      return neu({ name: rec().name + "-kopie", dateien: ds, hauptdatei: rec().hauptdatei, args: rec().args, unveraendert: false });
    },
    /** Ist das aktive Projekt unverändert gegenüber seiner Quelle (alle Dateien = basis)? */
    unveraendert: () => !rec().abgewandelt && [...aktiv.dateien.values()].every((d) => d.inhalt === d.basis || (d.inhalt instanceof Uint8Array && d.basis instanceof Uint8Array && d.inhalt.length === d.basis.length)),
    async istUnveraendert(id) {
      if (aktiv && aktiv.rec.id === id) return this.unveraendert();
      const wartet = wartend.get(id);
      if ((wartet ? wartet.rec : datensaetze.get(id) || {}).abgewandelt) return false;
      const liste = wartet ? [...wartet.dateien.values()] : await ablage.ladeDateien(id);
      return liste.every((d) => d.inhalt === d.basis || d.inhalt instanceof Uint8Array);
    },

    // ----- Dateien des aktiven Projekts -----
    pfade: () => [...aktiv.dateien.keys()].sort(),
    ordner: () => rec().ordner.slice(),
    hat: (pfad) => aktiv.dateien.has(pfad),
    inhalt: (pfad) => (aktiv.dateien.has(pfad) ? aktiv.dateien.get(pfad).inhalt : null),
    basis: (pfad) => (aktiv.dateien.has(pfad) ? aktiv.dateien.get(pfad).basis : null),
    istGeaendert(pfad) { const d = aktiv.dateien.get(pfad); return !!d && typeof d.inhalt === "string" && d.inhalt !== d.basis; },
    alleInhalte() { const r = {}; for (const [p, d] of aktiv.dateien) r[p] = d.inhalt; return r; },
    setzeInhalt(pfad, text) {
      const d = aktiv.dateien.get(pfad);
      if (!d || d.inhalt === text) return;
      d.inhalt = text;
      aktiv.schmutzig.add(pfad);
      aendereRec();
    },
    /** Strg+S: Datei als gespeichert markieren (basis = inhalt). */
    sichern(pfad) {
      const d = aktiv.dateien.get(pfad);
      if (!d) return;
      if (d.basis !== d.inhalt) merkeAbwandlung();
      d.basis = d.inhalt;
      aktiv.schmutzig.add(pfad);
      aendereRec(false);
      return speichern();
    },
    /** Datei anlegen → null | Fehlertext. */
    neueDatei(pfad, inhalt = "") {
      const f = pruefePfad(pfad);
      if (f) return f;
      if (aktiv.dateien.has(pfad)) return `„${pfad}“ gibt es schon.`;
      if ([...aktiv.dateien.keys()].some((p) => p.startsWith(pfad + "/")) || rec().ordner.includes(pfad)) return `„${pfad}“ ist schon ein Ordner.`;
      const teile = pfad.split("/");
      for (let i = 1; i < teile.length; i++) if (aktiv.dateien.has(teile.slice(0, i).join("/"))) return `„${teile.slice(0, i).join("/")}“ ist eine Datei, kein Ordner.`;
      aktiv.dateien.set(pfad, { inhalt, basis: inhalt, gespeichert: null });
      rec().ordner = rec().ordner.filter((o) => !pfad.startsWith(o + "/"));
      aktiv.schmutzig.add(pfad);
      merkeAbwandlung();
      aendereRec();
      melde("dateien");
      return null;
    },
    neuerOrdner(pfad) {
      const f = pruefePfadOrdner(pfad);
      if (f) return f;
      if (aktiv.dateien.has(pfad)) return `„${pfad}“ ist schon eine Datei.`;
      if (rec().ordner.includes(pfad) || [...aktiv.dateien.keys()].some((p) => p.startsWith(pfad + "/"))) return `Den Ordner „${pfad}“ gibt es schon.`;
      rec().ordner.push(pfad);
      aendereRec();
      melde("dateien");
      return null;
    },
    /** Datei oder Ordner umbenennen/verschieben → null | Fehlertext. */
    verschiebe(alt, neuPfad) {
      if (alt === neuPfad) return null;
      const istOrdner = !aktiv.dateien.has(alt);
      const betroffen = istOrdner ? [...aktiv.dateien.keys()].filter((p) => p.startsWith(alt + "/")) : [alt];
      if (istOrdner && !betroffen.length && !rec().ordner.includes(alt)) return `„${alt}“ gibt es nicht.`;
      if (istOrdner && (neuPfad + "/").startsWith(alt + "/")) return "Ein Ordner kann nicht in sich selbst liegen.";
      const ziel = (p) => (istOrdner ? neuPfad + p.slice(alt.length) : neuPfad);
      for (const p of betroffen) {
        const z = ziel(p);
        const f = pruefePfad(z);
        if (f) return f;
        if (aktiv.dateien.has(z) && !betroffen.includes(z)) return `„${z}“ gibt es schon.`;
      }
      if (istOrdner && !betroffen.length) { const f = pruefePfadOrdner(neuPfad); if (f) return f; }
      if (!istOrdner && dateiArt(alt) !== dateiArt(neuPfad) && (istBinaerArt(alt) || istBinaerArt(neuPfad))) return dateiArt(alt) === "bild" || dateiArt(neuPfad) === "bild" ? "Bild- und Textdateien lassen sich nicht ineinander umbenennen." : "Modelle, Klänge, Bilder und Textdateien lassen sich nicht ineinander umbenennen.";
      const r = rec();
      const abb = Object.fromEntries(betroffen.map((p) => [p, ziel(p)]));
      // Hauptdatei zieht mit – oder eine andere wird es, wenn der neue Pfad keine mehr sein kann (.txt, pruefung/)
      let haupt = null;
      if (betroffen.includes(r.hauptdatei)) {
        haupt = abb[r.hauptdatei];
        if (dateiArt(r.hauptdatei) === "pizza" && (dateiArt(haupt) !== "pizza" || istPruefung(haupt))) {
          haupt = ersatzHauptdatei([...aktiv.dateien.keys()].map((p) => abb[p] || p));
          if (!haupt) return `„${r.hauptdatei}“ ist die einzige mögliche Hauptdatei – ein Projekt braucht eine .pizza-Datei außerhalb von pruefung/.`;
        }
      }
      benenneUm(aktiv, abb);
      for (const p of betroffen) aktiv.weg.add(p);
      for (const z of Object.values(abb)) { aktiv.weg.delete(z); aktiv.schmutzig.add(z); aktiv.dateien.get(z).gespeichert = null; }
      aktiv.umbenannt = verkette(aktiv.umbenannt, abb);
      if (haupt) { r.hauptdatei = haupt; projektdateiNachziehen({ hauptdatei: haupt }); }
      merkeAbwandlung();
      r.ordner = r.ordner.map((o) => (o === alt || o.startsWith(alt + "/") ? (istOrdner ? neuPfad + o.slice(alt.length) : o) : o));
      aendereRec();
      melde("dateien", { umbenannt: abb });
      return null;
    },
    /** Datei oder Ordner löschen → null | Fehlertext. Die letzte Datei bleibt (ein Projekt braucht eine Datei). */
    loescheDatei(pfad) {
      const betroffen = aktiv.dateien.has(pfad) ? [pfad] : [...aktiv.dateien.keys()].filter((p) => p.startsWith(pfad + "/"));
      const r = rec();
      if (!betroffen.length) { r.ordner = r.ordner.filter((o) => o !== pfad && !o.startsWith(pfad + "/")); aendereRec(); melde("dateien"); return null; }
      if (betroffen.length >= aktiv.dateien.size) return "Ein Projekt braucht mindestens eine Datei.";
      for (const p of betroffen) { aktiv.dateien.delete(p); aktiv.weg.add(p); aktiv.schmutzig.delete(p); }
      r.ordner = r.ordner.filter((o) => o !== pfad && !o.startsWith(pfad + "/"));
      const hauptWeg = !aktiv.dateien.has(r.hauptdatei);
      gleicheAn(aktiv);
      if (hauptWeg) projektdateiNachziehen({ hauptdatei: r.hauptdatei });
      merkeAbwandlung();
      aendereRec();
      melde("dateien");
      return null;
    },
    setzeHauptdatei(pfad) {
      if (!aktiv.dateien.has(pfad) || dateiArt(pfad) !== "pizza") return "Hauptdatei kann nur eine .pizza-Datei sein.";
      if (istPruefung(pfad)) return "Dateien unter pruefung/ gehören nicht zum Programm und können nicht Hauptdatei sein.";
      rec().hauptdatei = pfad;
      projektdateiNachziehen({ hauptdatei: pfad });
      aendereRec();
      melde("dateien");
      return null;
    },
    /** Nach dem Bearbeiten von pizza.json: name/hauptdatei übernehmen (eine Quelle, PROJEKTE §1.4). */
    projektdateiUebernehmen() {
      const pj = istProjektdateiGueltig();
      if (!pj) return;
      let anders = false;
      if (pj.hauptdatei && aktiv.dateien.has(pj.hauptdatei) && dateiArt(pj.hauptdatei) === "pizza" && pj.hauptdatei !== rec().hauptdatei) { rec().hauptdatei = pj.hauptdatei; anders = true; }
      if (pj.name && projektNameAus(pj.name) !== rec().name) { rec().name = eindeutigerName(projektNameAus(pj.name), rec().id); anders = true; melde("liste"); }
      if (anders) { aendereRec(); melde("dateien"); }
    },
    eindeutigerPfad: (pfad) => eindeutigerPfad(pfad, new Set(aktiv.dateien.keys())),

    // ----- Tabs, Argumente -----
    setzeTabs({ offen, aktiv: a, angeheftet }) {
      const r = rec();
      if (offen) r.offen = offen.slice();
      if (a !== undefined) r.aktiv = a;
      if (angeheftet) r.angeheftet = angeheftet.slice();
      aendereRec(false);
    },
    setzeArgs(text) { rec().args = String(text || ""); aendereRec(false); },

    // ----- Teilen (PROJEKTE §3.2, §4.4): { id, version, schluessel? } | null; Quelle eines geöffneten Links -----
    setzeTeilen(teilen, id = rec().id) {
      const p = datensatz(id);
      if (!p) return;
      p.teilen = normalisiereTeilen(teilen);
      // Antwort ist da (undefined statt delete: auch die Ablage und andere Fenster sollen den Schlüssel vergessen)
      if (p.teilen && p.teilen.schluessel === p.teilenSchluessel) p.teilenSchluessel = undefined;
      return speichereRec(p, ["teilen", "teilenSchluessel"]);
    },
    /**
     * Schlüssel für einen neuen Link, VOR dem Senden gespeichert (`teilenSchluessel`): Geht die Antwort verloren, trifft der
     * nächste Versuch mit demselben Schlüssel denselben Link. Fällt weg, sobald `setzeTeilen` ihn übernimmt.
     */
    async schluesselFuerNeuenLink(erzeuge, id = rec().id) {
      const p = datensatz(id);
      if (!p) return erzeuge();
      if (!p.teilenSchluessel) { p.teilenSchluessel = erzeuge(); await speichereRec(p, ["teilenSchluessel"]); }
      return p.teilenSchluessel;
    },
    // ----- Android-App (android-dialog.js): { name?, symbol? (PNG), kennung?, schluessel? (Fingerabdruck) } – gehört zum Projekt hier, nicht zu ZIP oder Link -----
    setzeApp(felder, id = rec().id) {
      const p = datensatz(id);
      if (!p) return;
      p.app = { ...p.app, ...felder };
      return speichereRec(p, ["app"]);
    },
    /** Kennungen der Android-Apps aller anderen Projekte (ohne Papierkorb). */
    belegteKennungen: () => new Set(sichtbare().filter((p) => p.id !== rec().id).map((p) => (p.app && p.app.kennung) || p.id)),
    setzeQuelle(quelle) { rec().quelle = quelle || null; aendereRec(false); },
    /**
     * Alle Dateien des aktiven Projekts ersetzen (neuere Version eines eigenen geteilten Links laden, §3.5): basis = inhalt,
     * Tabs/Ordner werden angeglichen, ein „wechsel“-Ereignis lädt Editor, Tabs und Dateibaum neu.
     */
    async ersetzeDateien(dateien, { hauptdatei = null } = {}) {
      const r = rec();
      for (const p of aktiv.dateien.keys()) if (!(p in dateien)) { aktiv.weg.add(p); aktiv.schmutzig.delete(p); }
      aktiv.dateien = new Map(Object.entries(dateien).map(([p, i]) => [p, { inhalt: i, basis: i, gespeichert: null }]));
      for (const p of aktiv.dateien.keys()) { aktiv.schmutzig.add(p); aktiv.weg.delete(p); }
      if (hauptdatei && aktiv.dateien.has(hauptdatei)) r.hauptdatei = hauptdatei;
      gleicheAn(aktiv);
      r.abgewandelt = false;
      r.ordner = r.ordner.filter((o) => ![...aktiv.dateien.keys()].some((p) => p.startsWith(o + "/")));
      aendereRec();
      await speichern();
      melde("wechsel", { ersetzt: true });
    },

    // ----- Lauf -----
    /** Sammlung für Worker/Export (ohne pruefung/); mitProjektdatei: pizza.json erzeugen bzw. Hauptdatei ergänzen (ZIP/EXE/Teilen). */
    sammlung({ mitProjektdatei = false } = {}) {
      const ds = this.alleInhalte();
      return baueSammlung(rec(), mitProjektdatei ? ergaenzeProjektdatei(rec(), ds) : ds);
    },

    speichern: () => speichern(),
    sofortSpeichern() { speichern({ sofort: true }); },
  };
}

/** Teilen-Feld eines Projekts (PROJEKTE §3.2): { id, version, schluessel? } oder null. */
export function normalisiereTeilen(t) {
  if (!t || typeof t !== "object" || !/^[0-9A-Za-z]{12}$/.test(String(t.id))) return null;
  const r = { id: t.id, version: Number.isSafeInteger(t.version) && t.version > 0 ? t.version : null };
  if (typeof t.schluessel === "string" && SCHLUESSEL.test(t.schluessel)) r.schluessel = t.schluessel;
  return r;
}

/** Ordnerpfad prüfen (wie Dateipfade, aber ohne Dateiart). */
function pruefePfadOrdner(pfad) {
  const f = pruefePfad(pfad + "/x.txt");
  return f ? `„${pfad}“ ist kein gültiger Ordnername (nur a–z, 0–9, -, _, .).` : null;
}
