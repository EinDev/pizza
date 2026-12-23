// Android-Teil von „Als Programm herunterladen“ (exe-dialog.js): Name und Symbol der App, welche installierte App aktualisiert
// wird, Signaturschlüssel sichern und laden. Gepackt und unterschrieben wird in site/js/apk.js (PizzaApk), alles im Browser.
//
// Android ersetzt eine installierte App nur, wenn BEIDES gleich ist: der Schlüssel (PizzaApk) und die Kennung, aus der der
// Paketname entsteht (projektId, sonst die ID des Projekts in diesem Browser). Nach „Browserdaten gelöscht“ oder auf einem anderen
// Gerät sind auch die Projekt-IDs neu – deshalb merkt sich der Playground die gebauten Apps ({ kennung, name, versionCode }), legt sie der
// Sicherungsdatei bei und bietet Apps ohne Projekt beim Bauen zum Aktualisieren an.
const $ = (id) => document.getElementById(id);

export const APPS = "pizza.androidApps";                 // [{ kennung, name, schluessel (Fingerabdruck), gesichert, versionCode? }]
export const SCHLUESSEL_STAND = "pizza.androidSchluessel"; // { fingerabdruck, gesichert: Zeit | null } – nie der Schlüssel selbst
const MAX_APPS = 300;
const SYMBOL_GROESSE = 432, SYMBOL_SICHTBAR = 288;       // adaptives Symbol: 108 dp, sichtbar bleiben die mittleren 72 dp
const SYMBOL_GRUND = "#fbf1dc";                          // wie icon_grund der Vorlage (host/android/res/values/farben.xml)

// ---------------------------------------------------------------- Gemerkte Apps (ohne DOM, Tests: ui/test/android.mjs)
const istApp = (a) => !!a && typeof a === "object" && typeof a.kennung === "string" && /^[\w-]{1,64}$/.test(a.kennung) && typeof a.name === "string";

function leseJson(speicher, k) { try { return JSON.parse(speicher.hole(k) || "null"); } catch (e) { return null; } }

export function leseApps(speicher) {
  const l = leseJson(speicher, APPS);
  return Array.isArray(l) ? l.filter(istApp) : [];
}

/** Apps merken (neueste zuerst); gleiche Kennung ersetzt den alten Eintrag. */
export function merkeApps(speicher, neu) {
  const weg = new Set(neu.map((a) => a.kennung));
  speicher.setze(APPS, JSON.stringify([...neu, ...leseApps(speicher).filter((a) => !weg.has(a.kennung))].slice(0, MAX_APPS)));
}

/** versionCode des letzten Baus als Feld; ohne (ältere Einträge) oder unbrauchbar: keins. Grenzen wie in site/js/apk.js. */
const mitVersion = (v) => (Number.isInteger(v) && v >= 1 && v <= 2100000000 ? { versionCode: v } : {});

/** Schlüssel-Sicherung (PizzaApk.schluessel.sichern) um die damit unterschriebenen Apps ergänzen → Text der Datei. */
export function ergaenzeSicherung(text, apps) {
  const j = JSON.parse(text);
  j.apps = apps.filter((a) => a.schluessel === j.fingerabdruck).map(({ kennung, name, versionCode }) => ({ kennung, name, ...mitVersion(versionCode) }));
  return JSON.stringify(j, null, 2) + "\n";
}

/**
 * Apps aus einer Sicherungsdatei (die Datei selbst hat PizzaApk.schluessel.laden schon geprüft). `da`: hier gemerkte Apps – der höhere
 * versionCode gilt, denn eine alte Sicherung weiß nichts von späteren Bauten.
 */
export function appsAusSicherung(text, fingerabdruck, da = []) {
  let j = null;
  try { j = JSON.parse(String(text).replace(/^\ufeff/, "")); } catch (e) { /* keine Apps */ }
  return (j && Array.isArray(j.apps) ? j.apps : []).filter(istApp).slice(0, MAX_APPS)
    .map((a) => {
      const hier = da.find((x) => x.kennung === a.kennung);
      const versionen = [a, hier].flatMap((x) => Object.values(mitVersion(x && x.versionCode)));
      return { kennung: a.kennung, name: a.name.slice(0, 80), schluessel: fingerabdruck, gesichert: true, ...mitVersion(Math.max(...versionen)) };
    });
}

/**
 * Welche App kann das Projekt werden? Die eigene (neu oder schon gebaut) und gemerkte Apps, zu denen es hier kein Projekt mehr
 * gibt. Vorgewählt: die zuletzt gebaute, sonst eine verwaiste gleichen Namens, sonst die eigene.
 * Die Vorgabenamen „willkommen“ und „unbenannt-1“ zählen nicht als gleich: So heißen auch ganz andere Projekte, und sie
 * überschrieben die installierte App. Bei fremden Projekten (`fremd`: aus einem geteilten Link) zählt der Name nie: Den hat ein
 * anderer gewählt, und sein Programm bekäme die App des Nutzers samt ihren Vorratskammern.
 * @returns {{ wahl: [{ kennung, name, neu }], vorwahl: string }}
 */
export function appWahl({ projektId, kennung, name, apps, fingerabdruck, belegt, fremd = false }) {
  const passend = apps.filter((a) => !fingerabdruck || a.schluessel === fingerabdruck);
  const eigene = passend.find((a) => a.kennung === projektId);
  const wahl = [{ kennung: projektId, name: eigene ? eigene.name : name, neu: !eigene }];
  for (const a of passend) if (a.kennung !== projektId && (a.kennung === kennung || !belegt.has(a.kennung))) wahl.push({ kennung: a.kennung, name: a.name, neu: false });
  const klein = (s) => String(s).trim().toLowerCase();
  const da = (k) => wahl.some((w) => w.kennung === k);
  const gleich = !fremd && !eigene && !/^(willkommen|unbenannt(-\d+)?)$/.test(klein(name)) && wahl.find((w) => !w.neu && klein(w.name) === klein(name));
  return { wahl, vorwahl: kennung && da(kennung) ? kennung : gleich ? gleich.kennung : projektId };
}

/**
 * fetch für PizzaExe.baue, das den Fortschritt meldet und die Vorlage direkt in EINEN Puffer der bekannten Größe liest
 * (Response.arrayBuffer hielte auf Handys zeitweise Stücke und Ganzes im Speicher).
 */
export function fetchMitFortschritt(groesse, melde, holen = (u) => fetch(u)) {
  const netz = (p) => p.catch(() => {
    throw Object.assign(new Error("Die Android-Vorlage ließ sich nicht laden. Prüf die Internetverbindung und versuch es noch einmal."), { code: "VORLAGE_LADEN" });
  });
  return async (url) => {
    const r = await netz(holen(url));
    if (!r.ok || !r.body || !(groesse > 0)) return r;
    return {
      ok: true, status: r.status,
      async arrayBuffer() {
        const puffer = new Uint8Array(groesse), leser = r.body.getReader();
        let n = 0;
        melde(0);
        for (;;) {
          const { done, value } = await netz(leser.read());
          if (done) break;
          if (n + value.length > groesse) { leser.cancel().catch(() => {}); throw new Error("Die Android-Vorlage auf dem Server hat die falsche Größe."); }
          puffer.set(value, n);
          n += value.length;
          melde(n / groesse);
        }
        return n === groesse ? puffer.buffer : puffer.buffer.slice(0, n); // zu kurz → exe.js meldet die falsche Größe
      },
    };
  };
}

/** Fehler beim Bauen einer APK → Text für den Dialog. */
export function androidFehlertext(e) {
  const text = e && e.message ? e.message : String(e);
  if (e && e.code) return text;
  if (e && e.name === "RangeError") return "Der Browser hat zu wenig freien Speicher für die App. Schließ andere Tabs und Apps und versuch es noch einmal.";
  return "Die App konnte nicht gebaut werden: " + text.replace(/^PizzaExe: /, "");
}

// ---------------------------------------------------------------- Symbol
/** Bilddatei → { png: Uint8Array } im Format des adaptiven Vordergrunds: seitentreu in den sichtbaren mittleren 72 von 108 dp. */
async function symbolAus(datei) {
  const bild = await createImageBitmap(datei);
  const c = document.createElement("canvas");
  c.width = c.height = SYMBOL_GROESSE;
  const g = c.getContext("2d"), f = SYMBOL_SICHTBAR / Math.max(bild.width, bild.height);
  const b = Math.max(1, bild.width * f), h = Math.max(1, bild.height * f);
  g.imageSmoothingQuality = "high";
  g.drawImage(bild, (SYMBOL_GROESSE - b) / 2, (SYMBOL_GROESSE - h) / 2, b, h);
  bild.close();
  const blob = await new Promise((ok) => c.toBlob(ok, "image/png"));
  if (!blob) throw new Error("PNG");
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * @param {{ speicher, frage, ladeDatei(blob, name): void, projekt: { aktiv(): object, setzeApp(felder, id), belegteKennungen(): Set<string> } }} o
 */
export function erstelleAndroidTeil({ speicher, frage, ladeDatei, projekt }) {
  const feld = $("exe-android"), nameFeld = $("android-name"), wahlFeld = $("android-kennung"), dateiFeld = $("android-symbol-datei");
  const bereich = $("android-schluessel");
  let packer = null;       // PizzaApk, sobald geladen
  let symbol = null;       // PNG-Bytes oder null (Symbol der Vorlage)
  let gewaehlt = null;     // von Hand gewählte Kennung, solange der Dialog dasselbe Projekt zeigt
  let fluechtig = null;    // Stand eines Schlüssels, den der Browser nicht dauerhaft behält

  // ---------- Schlüssel ----------
  const stand = () => fluechtig || leseJson(speicher, SCHLUESSEL_STAND);
  function merkeStand(s, gesichert) {
    const alt = stand();
    const neu = { fingerabdruck: s.fingerabdruck, gesichert: gesichert || (alt && alt.fingerabdruck === s.fingerabdruck ? alt.gesichert : null) || null };
    if (s.dauerhaft) { fluechtig = null; speicher.setze(SCHLUESSEL_STAND, JSON.stringify(neu)); } else fluechtig = neu;
  }
  /** Zeigt den Stand; → true, wenn der Nutzer jetzt sichern sollte. */
  function zeigeStand() {
    const s = stand();
    const offen = s ? leseApps(speicher).filter((a) => a.schluessel === s.fingerabdruck && !a.gesichert) : [];
    const datum = s && s.gesichert ? new Date(s.gesichert).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";
    let kurz = "", text = "Noch gibt es keinen. Er entsteht beim ersten Download in diesem Browser.", dringend = false;
    if (s && !s.gesichert) {
      kurz = "noch nicht gesichert"; dringend = true;
      text = fluechtig ? "Dieser Browser kann den Schlüssel nicht behalten (privates Fenster?). Sichere ihn jetzt, sonst ist er beim Schließen der Seite weg."
        : "Der Schlüssel liegt nur in diesem Browser. Sichere ihn, bevor du dich auf die App verlässt.";
    } else if (s && offen.length) {
      kurz = "Sicherung veraltet"; dringend = true;
      text = "Seit der Sicherung vom " + datum + " " + (offen.length === 1 ? "ist „" + offen[0].name + "“" : "sind " + offen.length + " Apps") +
        " dazugekommen. Sichere noch einmal, dann lassen sich nach einem Umzug auch diese Apps aktualisieren.";
    } else if (s) { kurz = "gesichert"; text = "Gesichert am " + datum + "."; }
    $("android-schluessel-kurz").textContent = kurz;
    $("android-schluessel-kurz").classList.toggle("dringend", dringend);
    $("android-schluessel-stand").textContent = text;
    return dringend;
  }
  function meldung(text, art) {
    const p = $("android-schluessel-meldung");
    p.hidden = !text;
    p.textContent = text || "";
    p.classList.toggle("fehler", art === "fehler");
  }
  async function sichern() {
    meldung(null);
    try {
      const PA = await holePacker(), s = await PA.schluessel.holeOderErzeuge();
      const text = await (await PA.schluessel.sichern()).text();
      const apps = leseApps(speicher);
      ladeDatei(new Blob([ergaenzeSicherung(text, apps)], { type: "application/json" }), PA.schluessel.DATEINAME);
      merkeStand(s, Date.now());
      merkeApps(speicher, apps.map((a) => (a.schluessel === s.fingerabdruck ? { ...a, gesichert: true } : a)));
      zeigeStand();
      meldung("„" + PA.schluessel.DATEINAME + "“ wird heruntergeladen. Bewahr die Datei außerhalb dieses Geräts auf und gib sie nicht weiter.");
    } catch (e) { meldung(e && e.message ? e.message : String(e), "fehler"); }
  }
  async function laden(datei) {
    meldung(null);
    try {
      const PA = await holePacker(), text = await datei.text();
      let s;
      try { s = await PA.schluessel.laden(text); } catch (e) {
        if (e.code !== "SCHLUESSEL_VORHANDEN") throw e;
        const ja = await frage("Schlüssel ersetzen?", "In diesem Browser liegt schon ein anderer Schlüssel. Ersetzt du ihn, lassen sich die damit gebauten Apps " +
          "nicht mehr aktualisieren. Wenn du sie noch brauchst, brich ab und sichere zuerst den jetzigen Schlüssel.", "Ersetzen", "Abbrechen");
        if (!ja) return;
        s = await PA.schluessel.laden(text, { ersetzen: true });
      }
      merkeStand(s, Date.now());
      const apps = appsAusSicherung(text, s.fingerabdruck, leseApps(speicher));
      merkeApps(speicher, apps);
      zeigeStand();
      zeigeWahl();
      meldung("Der Schlüssel ist geladen." + (apps.length ? " Apps in der Sicherung: " + apps.slice(0, 5).map((a) => "„" + a.name + "“").join(", ") +
        (apps.length > 5 ? " und " + (apps.length - 5) + " weitere" : "") + "." : ""));
    } catch (e) { meldung(e && e.message ? e.message : String(e), "fehler"); }
  }

  // ---------- Name, Symbol, Kennung ----------
  const name = () => nameFeld.value.trim() || projekt.aktiv().name || "pizza";
  function zeigeWahl() {
    const p = projekt.aktiv(), s = stand();
    const { wahl, vorwahl } = appWahl({
      projektId: p.id, kennung: p.app && p.app.kennung, name: name(), apps: leseApps(speicher), fingerabdruck: s && s.fingerabdruck, belegt: projekt.belegteKennungen(),
      fremd: /^teilen:/.test(p.quelle || ""),
    });
    wahlFeld.replaceChildren(...wahl.map((w) => {
      const o = document.createElement("option");
      o.value = w.kennung;
      o.textContent = w.neu ? "Neue App" : "„" + w.name + "“ aktualisieren";
      return o;
    }));
    wahlFeld.value = wahl.some((w) => w.kennung === gewaehlt) ? gewaehlt : vorwahl;
    $("android-kennung-zeile").hidden = wahl.length < 2;
  }
  async function zeigeSymbol() {
    const bytes = symbol, c = $("android-symbol-bild");
    $("android-symbol-standard").hidden = !bytes;
    let bild = null;
    if (bytes) { try { bild = await createImageBitmap(new Blob([bytes], { type: "image/png" })); } catch (e) { /* Standardbild */ } }
    if (bytes !== symbol) return; // inzwischen ein anderes
    c.hidden = !bild;
    $("android-symbol-vorgabe").hidden = !!bild;
    if (!bild) return;
    const g = c.getContext("2d"), rand = (SYMBOL_GROESSE - SYMBOL_SICHTBAR) / 2;
    g.fillStyle = SYMBOL_GRUND;
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bild, rand, rand, SYMBOL_SICHTBAR, SYMBOL_SICHTBAR, 0, 0, c.width, c.height);
    bild.close();
  }
  function symbolMeldung(text) { $("android-symbol-fehler").hidden = !text; $("android-symbol-fehler").textContent = text || ""; }

  wahlFeld.addEventListener("change", () => { gewaehlt = wahlFeld.value; });
  nameFeld.addEventListener("change", () => { projekt.setzeApp({ name: nameFeld.value.trim() }, projekt.aktiv().id); zeigeWahl(); });
  $("android-symbol-waehlen").addEventListener("click", () => dateiFeld.click());
  dateiFeld.addEventListener("change", async () => {
    const f = dateiFeld.files[0];
    dateiFeld.value = "";
    if (!f) return;
    symbolMeldung(null);
    const id = projekt.aktiv().id;
    let neu;
    try { neu = await symbolAus(f); } catch (e) { symbolMeldung("„" + f.name + "“ ist kein Bild, das der Browser lesen kann (PNG, JPEG oder WebP)."); return; }
    projekt.setzeApp({ symbol: neu }, id);
    if (projekt.aktiv().id !== id) return; // Dialog inzwischen geschlossen und Projekt gewechselt
    symbol = neu;
    zeigeSymbol();
  });
  $("android-symbol-standard").addEventListener("click", () => { symbol = null; symbolMeldung(null); projekt.setzeApp({ symbol: null }, projekt.aktiv().id); zeigeSymbol(); $("android-symbol-waehlen").focus(); });
  $("android-schluessel-sichern").addEventListener("click", sichern);
  $("android-schluessel-laden").addEventListener("click", () => $("android-schluessel-datei").click());
  $("android-schluessel-datei").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) laden(f); });

  async function holePacker() {
    if (packer) return packer;
    const PE = window.PizzaExe;
    if (!PE || typeof PE.ladeApk !== "function") throw new Error("Diese Seite ist veraltet. Lade sie neu, dann gehen auch Android-Apps.");
    try { packer = await PE.ladeApk(); } catch (e) { throw new Error("Der Android-Packer ließ sich nicht laden. Prüf die Internetverbindung und versuch es noch einmal."); }
    return packer;
  }

  return {
    /** Beim Öffnen des Dialogs: Felder aus dem aktiven Projekt. */
    fuelle() {
      const p = projekt.aktiv(), app = p.app || {};
      nameFeld.value = app.name || "";
      nameFeld.placeholder = p.name;
      symbol = app.symbol instanceof Uint8Array ? app.symbol : null;
      gewaehlt = null;
      bereich.open = false;
      symbolMeldung(null);
      meldung(null);
      zeigeSymbol();
      zeigeWahl();
      zeigeStand();
    },
    /** Android gewählt/abgewählt → Promise<Grund, warum es hier grundsätzlich nicht geht | null>. */
    async zeige(an) {
      feld.hidden = !an;
      if (!an) return null;
      try { (await holePacker()).pruefeUmgebung(); } catch (e) { return ["KEIN_WEBCRYPTO", "BROWSER_ZU_ALT"].includes(e.code) ? e.message : null; } // Ladefehler: beim Bauen noch einmal versuchen
      return null;
    },
    sperre(an) { feld.disabled = an; },
    /** Was gebaut wird, beim Klick festgehalten: Der Dialog lässt sich schließen und das Projekt wechseln, während gebaut wird. */
    plan() {
      const p = projekt.aktiv(), kennung = wahlFeld.value || p.id;
      return { id: p.id, name: name(), kennung, symbol, eigene: kennung === p.id || kennung === (p.app && p.app.kennung) };
    },
    /** Schlüssel holen und Optionen für PizzaExe.baue; null = der Nutzer hat abgebrochen. `melde(anteil 0…1)`: Vorlage laden. */
    async vorbereiten(plan, ziel, melde) {
      const PA = await holePacker(), { kennung } = plan;
      PA.pruefeUmgebung();
      const schluessel = await PA.schluessel.holeOderErzeuge();
      const alt = leseApps(speicher).find((a) => a.kennung === kennung);
      merkeStand(schluessel);
      if (alt && alt.schluessel !== schluessel.fingerabdruck) {
        const ja = await frage("Anderer Schlüssel", "„" + alt.name + "“ wurde zuletzt mit einem anderen Schlüssel gebaut. Android nimmt die neue Datei nicht als Update an: " +
          "Du müsstest die installierte App erst deinstallieren und verlierst dabei ihre Spielstände. Hast du eine Sicherung des alten Schlüssels, brich ab und lade sie.", "Trotzdem bauen", "Abbrechen");
        if (!ja) { bereich.open = true; zeigeStand(); return null; }
      } else if (alt && !plan.eigene) {
        // Nur beim ersten Mal; danach steht die Kennung am Projekt
        const ja = await frage("App ersetzen?", "Beim Installieren wird „" + alt.name + "“ durch dieses Projekt ersetzt. Es bekommt auch ihre Vorratskammern, also gespeicherte " +
          "Spielstände und Daten. Mach das nur, wenn es dieselbe App ist. Sonst brich ab und wähle bei „Installierte App“ etwas anderes.", "Aktualisieren", "Abbrechen");
        if (!ja) return null;
      }
      const versionCode = PA.versionCode(alt && alt.versionCode);
      return {
        app: { kennung, name: plan.name, schluessel: schluessel.fingerabdruck, gesichert: !!(alt && alt.gesichert && alt.schluessel === schluessel.fingerabdruck), versionCode }, projekt: plan.id,
        optionen: { name: plan.name, projektId: kennung, schluessel, versionCode, symbol: plan.symbol || undefined, fetch: fetchMitFortschritt(ziel.groesse, melde) },
      };
    },
    /** Nach dem Download: App merken, bei Bedarf an die Sicherung erinnern. */
    async gebaut({ app, projekt: id }) {
      merkeApps(speicher, [app]);
      await projekt.setzeApp({ kennung: app.kennung }, id);
      zeigeWahl();
      if (zeigeStand()) bereich.open = true;
    },
  };
}
