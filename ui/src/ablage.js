// Ablage der Playground-Projekte (PROJEKTE.md §3.2, K-142): IndexedDB „pizza“ Version 1 mit den Speichern
//   projekte  (Schlüssel id)                 { id, name, hauptdatei, args, erstellt, geaendert, offen, aktiv, angeheftet, quelle, teilen, app?, geloescht? }
//   dateien   (Schlüssel [projekt, pfad])    { projekt, pfad, inhalt: string | Uint8Array, basis }
//   teiglinge (Schlüssel schluessel)         { schluessel, bytes, groesse, zuletzt }   – vorgebackene Bilder, LRU bis 128 MiB
// Ohne IndexedDB (blockiert, privat, Fehler beim Öffnen) dieselbe Schnittstelle nur im Speicher (`dauerhaft: false`) – der
// Playground bleibt voll nutzbar und zeigt ein Banner. localStorage bleibt kleinen Einstellungen und den Vorratskammern vorbehalten.

export const DB_NAME = "pizza";
export const DB_VERSION = 1;
export const TEIGLING_GRENZE = 128 * 1024 * 1024;

/**
 * Felder eines Projekts, die alle Fenster teilen (offene Tabs dagegen hat jedes Fenster für sich). Ein Eintrag für
 * `schreibeProjekte` nennt mit `felder` die, die dieses Fenster geändert hat; alle anderen bleiben, wie sie gespeichert sind – so
 * überschreibt ein Fenster nicht mit altem Stand, was ein anderes gesetzt hat (vor allem den Bearbeitungsschlüssel in `teilen`).
 */
export const GEMEINSAME_FELDER = ["name", "hauptdatei", "args", "quelle", "teilen", "teilenSchluessel", "ordner", "abgewandelt", "app"];
function mische(projekt, gespeichert, felder) {
  const r = { ...projekt };
  if (gespeichert && felder) for (const f of GEMEINSAME_FELDER) if (!felder.includes(f) && f in gespeichert) r[f] = gespeichert[f];
  return r;
}

const kopie = (v) => (v instanceof Uint8Array ? v.slice() : v);

/** Speicher-Ablage (Rückfall und Tests). */
export function speicherAblage(grund = null) {
  const projekte = new Map();
  const dateien = new Map(); // id → Map(pfad → { inhalt, basis })
  const teiglinge = new Map();
  let uhr = 0;
  const dateienVon = (id) => { if (!dateien.has(id)) dateien.set(id, new Map()); return dateien.get(id); };
  return {
    dauerhaft: false,
    grund,
    async ladeProjekte() { return [...projekte.values()].map((p) => structuredClone(p)); },
    async loescheProjekt(id) { projekte.delete(id); dateien.delete(id); },
    async ladeDateien(id) {
      return [...dateienVon(id).entries()].map(([pfad, d]) => ({ pfad, inhalt: kopie(d.inhalt), basis: kopie(d.basis) }));
    },
    async schreibeProjekte(liste) {
      for (const { projekt, dateien: ds = [], geloescht = [], felder = null } of liste) {
        projekte.set(projekt.id, structuredClone(mische(projekt, projekte.get(projekt.id), felder)));
        const m = dateienVon(projekt.id);
        for (const p of geloescht) m.delete(p);
        for (const d of ds) m.set(d.pfad, { inhalt: kopie(d.inhalt), basis: kopie(d.basis) });
      }
    },
    async teiglingHole(schluessel) {
      const t = teiglinge.get(schluessel);
      if (!t) return null;
      t.zuletzt = ++uhr;
      return t.bytes.slice();
    },
    async teiglingLege(schluessel, bytes) {
      teiglinge.set(schluessel, { schluessel, bytes: bytes.slice(), groesse: bytes.byteLength, zuletzt: ++uhr });
      let summe = 0;
      for (const t of teiglinge.values()) summe += t.groesse;
      const alt = [...teiglinge.values()].sort((a, b) => a.zuletzt - b.zuletzt);
      while (summe > TEIGLING_GRENZE && alt.length > 1) { const t = alt.shift(); teiglinge.delete(t.schluessel); summe -= t.groesse; }
    },
    async festschreiben() {},
    schliessen() {},
  };
}

const anfrage = (r) => new Promise((ok, nein) => { r.onsuccess = () => ok(r.result); r.onerror = () => nein(r.error); });
const fertig = (tx) => new Promise((ok, nein) => {
  tx.oncomplete = () => ok();
  tx.onerror = (e) => nein((e && e.target && e.target.error) || tx.error);
  tx.onabort = () => nein(tx.error || new Error("Transaktion abgebrochen"));
});

/** Öffnet IndexedDB; bei Fehler (oder ohne IndexedDB) die Speicher-Ablage mit Grund. */
export async function oeffneAblage({ idb = typeof indexedDB !== "undefined" ? indexedDB : null, zeitlimit = 4000 } = {}) {
  if (!idb) return speicherAblage("IndexedDB ist in diesem Browser nicht verfügbar.");
  let db;
  try {
    db = await new Promise((ok, nein) => {
      let r;
      try { r = idb.open(DB_NAME, DB_VERSION); } catch (e) { nein(e); return; }
      const t = setTimeout(() => nein(new Error("IndexedDB antwortet nicht")), zeitlimit);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains("projekte")) d.createObjectStore("projekte", { keyPath: "id" });
        if (!d.objectStoreNames.contains("dateien")) d.createObjectStore("dateien", { keyPath: ["projekt", "pfad"] });
        if (!d.objectStoreNames.contains("teiglinge")) d.createObjectStore("teiglinge", { keyPath: "schluessel" }).createIndex("zuletzt", "zuletzt");
      };
      r.onsuccess = () => { clearTimeout(t); ok(r.result); };
      r.onerror = () => { clearTimeout(t); nein(r.error); };
      r.onblocked = () => { /* anderes Fenster mit alter Version – wartet auf dessen Schließen */ };
    });
  } catch (e) {
    return speicherAblage("IndexedDB lässt sich nicht öffnen (" + (e && e.message ? e.message : String(e)) + ").");
  }
  return idbAblage(db);
}

function idbAblage(db) {
  const KeyRange = typeof IDBKeyRange !== "undefined" ? IDBKeyRange : null;
  const bereich = (id) => KeyRange.bound([id, ""], [id, "￿"]);
  const tx = (speicher, art = "readonly") => db.transaction(speicher, art);
  const offen = new Map(); // laufende Transaktionen von schreibeProjekte → ihre Einträge
  db.onversionchange = () => { try { db.close(); } catch (e) { /* egal */ } };
  return {
    dauerhaft: true,
    grund: null,
    async ladeProjekte() { return anfrage(tx("projekte").objectStore("projekte").getAll()); },
    async loescheProjekt(id) {
      const t = tx(["projekte", "dateien"], "readwrite");
      t.objectStore("projekte").delete(id);
      t.objectStore("dateien").delete(bereich(id));
      await fertig(t);
    },
    async ladeDateien(id) {
      const liste = await anfrage(tx("dateien").objectStore("dateien").getAll(bereich(id)));
      return liste.map((d) => ({ pfad: d.pfad, inhalt: d.inhalt, basis: d.basis }));
    },
    /**
     * Projekte [{ projekt, dateien, geloescht?, felder? }] samt geänderten und gelöschten Dateien in EINER Transaktion: alles oder
     * nichts (Umbenennen, Migration). Alle Anfragen gehen ohne Warten hinaus; `sofort` (die Seite wird verlassen) schreibt sie auch
     * gleich fest – sonst bräche der Browser die offene Transaktion mit der Seite ab. Für das Mischen mit dem gespeicherten Stand
     * (`felder`) ist dann keine Zeit mehr.
     */
    async schreibeProjekte(liste, { sofort = false } = {}) {
      const t = tx(["projekte", "dateien"], "readwrite");
      const ps = t.objectStore("projekte"), ds = t.objectStore("dateien");
      offen.set(t, liste);
      try {
        for (const { projekt, dateien = [], geloescht = [], felder = null } of liste) {
          const alt = felder && !sofort ? ps.get(projekt.id) : null;
          ps.put(projekt);
          if (alt) alt.onsuccess = () => { if (alt.result) ps.put(mische(projekt, alt.result, felder)); };
          for (const p of geloescht) ds.delete([projekt.id, p]);
          for (const d of dateien) ds.put({ projekt: projekt.id, pfad: d.pfad, inhalt: d.inhalt, basis: d.basis });
        }
        if (sofort && typeof t.commit === "function") t.commit();
        await fertig(t);
      } finally { offen.delete(t); }
    },
    /**
     * Laufende Schreibvorgänge retten (die Seite wird verlassen): commit() geht nur, solange eine Transaktion gerade aktiv ist, darum
     * gehen ihre Einträge noch einmal in eine neue, sofort festgeschriebene. Bricht der Browser die alte ab, steht trotzdem alles da.
     */
    async festschreiben() {
      const liste = [...offen.values()].flat();
      if (liste.length) await this.schreibeProjekte(liste, { sofort: true });
    },
    async teiglingHole(schluessel) {
      const t = tx("teiglinge", "readwrite");
      const s = t.objectStore("teiglinge");
      const v = await anfrage(s.get(schluessel));
      if (v) { v.zuletzt = Date.now(); s.put(v); }
      await fertig(t);
      return v ? v.bytes : null;
    },
    async teiglingLege(schluessel, bytes) {
      const t = tx("teiglinge", "readwrite");
      const s = t.objectStore("teiglinge");
      s.put({ schluessel, bytes, groesse: bytes.byteLength, zuletzt: Date.now() });
      await fertig(t);
      // LRU: älteste Einträge entfernen, bis die Summe passt (der neueste bleibt immer)
      const t2 = tx("teiglinge", "readwrite");
      const s2 = t2.objectStore("teiglinge");
      const eintraege = [];
      await new Promise((ok, nein) => {
        const c = s2.index("zuletzt").openCursor();
        c.onsuccess = () => { const cur = c.result; if (!cur) { ok(); return; } eintraege.push([cur.value.schluessel, cur.value.groesse]); cur.continue(); };
        c.onerror = () => nein(c.error);
      });
      let summe = eintraege.reduce((a, [, g]) => a + g, 0);
      for (const [k, g] of eintraege) {
        if (summe <= TEIGLING_GRENZE || k === schluessel) break;
        s2.delete(k);
        summe -= g;
      }
      await fertig(t2);
    },
    schliessen() { try { db.close(); } catch (e) { /* egal */ } },
  };
}
