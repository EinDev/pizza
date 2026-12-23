// „Als Programm herunterladen“ (EXE/Linux/Android) und „.pkarton herunterladen“ – aus main.js herausgelöst (PB1-Refactor).
// Ablauf: Worker kompiliert das PROJEKT (Nachricht „kompiliere“ mit projekt, ARCHITEKTUR §2) → .pkarton →
// PizzaExe.baue(pkarton, ziel, optionen) → Blob → Download. Ziele mit art "apk": Name, Symbol und Schlüssel in android-dialog.js.
// js/exe.js wird erst bei Bedarf geladen; solange Compiler oder Host-Programme
// fehlen, ist der Knopf deaktiviert (mit Grund). Browser = nativ: Ein-Datei-Projekte ergeben dieselbe EXE wie früher ein Tab.
import { workerAuftrag } from "./ausfuehrung.js";
import { downloadBasis } from "./projekt.js";
import { stammtischAdresse } from "./stammtisch.js";
import { erstelleAndroidTeil, androidFehlertext } from "./android-dialog.js";

const $ = (id) => document.getElementById(id);

/**
 * @param {{ toast, speicher, motor: { faehigkeiten: object|null, warte(): Promise }, holeMotoren(): Promise<{wasm, exe}>,
 *           auftrag(): { nachricht, transfer } | Promise<…>, anzeigeName(): string, frage, projekt (siehe android-dialog.js) }} o
 */
export function erstelleExeDialog({ toast, speicher, motor, holeMotoren, auftrag, anzeigeName, frage, projekt }) {
  const knopfExe = $("knopf-exe");
  const knopfPkarton = $("knopf-pkarton");
  const exeDlg = $("dialog-exe");
  let exeLaden = null, exeZiele = null, exeGrund = "Wird geprüft …", exeBeschaeftigt = false, exeMoeglich = false;
  const IST_WINDOWS = /Windows|Win32|Win64/i.test(navigator.userAgent || "") || /^Win/i.test(navigator.platform || "");
  const IST_ANDROID = /Android/i.test(navigator.userAgent || "");
  const istApk = (z) => !!z && z.art === "apk";
  const android = erstelleAndroidTeil({ speicher, frage, projekt, ladeDatei: (blob, name) => ladeDatei(blob, name, 30_000) });
  const zielId = (z) => String(typeof z === "string" ? z : z && (z.id || z.name || z.ziel) || "");
  const zielName = (z) => String(typeof z === "string" ? z : z && (z.titel || z.name || z.label || z.id) || "?");
  const zielEndung = (z) => {
    const e = z && typeof z === "object" && (z.endung || z.erweiterung || z.suffix);
    if (typeof e === "string") return e && !e.startsWith(".") ? "." + e : e;
    return /win/i.test(zielId(z)) ? ".exe" : "";
  };
  const dateibasis = () => downloadBasis(anzeigeName());

  function ladeDatei(blob, name, haltbar) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), haltbar);
  }
  async function kompiliere(zeitlimit) {
    const { nachricht, transfer } = await auftrag();
    return workerAuftrag(nachricht, "pkarton", zeitlimit, transfer);
  }
  function kompilierGrund(r, lang) {
    let grund = (r && r.grund) || "Kompilieren nicht möglich.";
    if (r && r.fehler) grund = "Syntaxfehler" + (r.fehler.datei ? " in " + r.fehler.datei : "") + (r.fehler.zeile ? " in Zeile " + r.fehler.zeile : "") + ": " + r.fehler.text;
    else if (r && Array.isArray(r.nichtUnterstuetzt) && r.nichtUnterstuetzt.length) {
      if (lang) {
        grund = "Dieses Programm lässt sich noch nicht als Programm backen – " +
          r.nichtUnterstuetzt.slice(0, 3).map((n) => (n.zeile ? "Zeile " + n.zeile + ": " : "") + n.grund).join("; ") + ".";
      } else {
        const n = r.nichtUnterstuetzt[0];
        grund = "Noch nicht als Wasm kompilierbar" + (n.zeile ? " (Zeile " + n.zeile + ")" : "") + ": " + n.grund;
      }
    }
    return grund;
  }

  // ---------- .pkarton (WebAssembly) herunterladen ----------
  knopfPkarton.addEventListener("click", async () => {
    const name = dateibasis() + ".pkarton";
    knopfPkarton.disabled = true;
    const r = await kompiliere(20_000);
    knopfPkarton.disabled = false;
    if (!r || !r.ok) { toast(kompilierGrund(r, false), "fehler"); return; }
    const blob = new Blob([r.daten], { type: "application/wasm" });
    ladeDatei(blob, name, 10_000);
    $("pkarton-text").textContent = "„" + name + "“ wurde heruntergeladen (" + new Intl.NumberFormat("de-DE").format(r.daten.byteLength) + " Bytes" +
      (typeof r.kompilierMs === "number" ? ", in " + (Math.round(r.kompilierMs * 10) / 10).toLocaleString("de-DE") + " ms kompiliert" : "") + ").";
    $("pkarton-cmd-run").textContent = "pizza-host " + name;
    $("pkarton-cmd-exe").textContent = "pizzaofen exe " + name + " -o " + name.replace(/\.pkarton$/, "") + ".exe";
    const dlg = $("dialog-pkarton");
    if (typeof dlg.showModal === "function") dlg.showModal(); else toast("„" + name + "“ heruntergeladen.", "ok");
  });

  function ladeExeSkript() {
    if (exeLaden) return exeLaden;
    exeLaden = new Promise((resolve) => {
      if (window.PizzaExe) { resolve(window.PizzaExe); return; }
      const s = document.createElement("script");
      s.src = "js/exe.js";
      s.onload = () => resolve(window.PizzaExe || null);
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    }).then(async (PE) => {
      if (!PE || typeof PE.baue !== "function") { exeGrund = "Der Programm-Bauer (js/exe.js) ist noch nicht verfügbar."; return null; }
      try {
        const z = await (typeof PE.ziele === "function" ? PE.ziele() : []);
        const liste = Array.isArray(z) ? z : (z && Array.isArray(z.ziele) ? z.ziele : []);
        exeZiele = liste.filter((x) => x && zielId(x) && x.verfuegbar !== false);
      } catch (e) { exeZiele = []; }
      if (!exeZiele.length) { exeGrund = "Die Host-Programme fehlen noch auf dem Server."; return null; }
      return PE;
    });
    return exeLaden;
  }
  function wendeAn() {
    const f = motor.faehigkeiten;
    const compiler = !!(f && f.wasm);
    let grund = null;
    if (!f) grund = "Wird geprüft …";
    else if (!compiler) grund = "Der Wasm-Compiler ist noch nicht verfügbar" + (f.grund ? " (" + f.grund + ")" : "") + ".";
    else if (!exeMoeglich) grund = exeGrund;
    else if (exeZiele && !exeZiele.length) grund = exeGrund; // Ziele schon geladen, aber leer
    knopfExe.setAttribute("aria-disabled", String(!!grund));
    knopfExe.classList.toggle("deaktiviert", !!grund);
    knopfExe.title = grund ? "Als Programm herunterladen – noch nicht möglich: " + grund : "Als Programm (Windows, Linux) oder Android-App herunterladen";
    knopfExe.dataset.grund = grund || "";
    return grund;
  }
  // js/exe.js und bin/ziele.json werden erst beim Öffnen des Dialogs geladen (keine Anfragen beim Seitenstart).
  async function pruefe() {
    await motor.warte();
    const mo = await holeMotoren();
    exeMoeglich = mo.exe;
    if (!mo.exe) exeGrund = "Die Host-Programme für Windows, Linux und Android werden noch gebaut.";
    return wendeAn();
  }
  wendeAn();
  pruefe();

  function exeStatus(schritt, text) {
    $("exe-status").hidden = schritt == null;
    $("exe-fortschritt").value = schritt || 0;
    $("exe-status-text").textContent = text || "";
  }
  function exeFehler(text) {
    $("exe-fehler").hidden = !text;
    $("exe-fehler").textContent = text || "";
  }
  // Voraussetzung der gewählten Plattform sichtbar unter der Auswahl; Installationsbefehle als <code>.
  function voraussetzungZeigen(ziel) {
    const p = $("exe-voraussetzung");
    const text = ziel && ziel.voraussetzung ? String(ziel.voraussetzung) : "";
    p.replaceChildren();
    p.hidden = !text;
    if (!text) return;
    const b = document.createElement("strong");
    b.textContent = "Voraussetzung: ";
    p.appendChild(b);
    text.split(/((?:sudo )?(?:apt|apt-get|dnf|pacman|zypper) [^,;)]+)/).forEach((teil, i) => {
      if (!teil) return;
      if (i % 2) { const k = document.createElement("code"); k.textContent = teil.trim(); p.appendChild(k); }
      else p.appendChild(document.createTextNode(teil));
    });
  }
  const gewaehltesZiel = () => {
    const r = exeDlg.querySelector('input[name="exe-ziel"]:checked');
    return exeZiele.find((z) => zielId(z) === (r && r.value)) || exeZiele[0];
  };
  /** Alles, was von der Plattform abhängt: Voraussetzung, Hinweise, Android-Felder. */
  async function zielZeigen(z) {
    const apk = istApk(z);
    voraussetzungZeigen(z);
    exeStatus(null); exeFehler(null);
    $("exe-los").disabled = false;
    $("exe-hinweise-titel").textContent = apk ? "So installierst du die App" : "So startest du das Programm";
    for (const li of $("exe-hinweise").querySelectorAll("li[data-art]")) li.hidden = (li.dataset.art === "apk") !== apk;
    const grund = await android.zeige(apk);
    if (grund && gewaehltesZiel() === z && !exeBeschaeftigt) { exeFehler(grund); $("exe-los").disabled = true; }
  }
  function zeigeDialog() { if (typeof exeDlg.showModal === "function") exeDlg.showModal(); else exeDlg.setAttribute("open", ""); }
  async function oeffnen() {
    if (exeBeschaeftigt) { if (!exeDlg.open) zeigeDialog(); return; } // geschlossen, aber es wird noch gebaut: Fortschritt zeigen
    let grund = wendeAn();
    if (grund && motor.faehigkeiten) { grund = await pruefe(); } // vielleicht inzwischen verfügbar
    if (grund) { toast("Als Programm herunterladen geht noch nicht: " + grund, "fehler"); return; }
    if (!exeZiele || !exeZiele.length) {
      knopfExe.classList.add("laedt");
      const PE = await ladeExeSkript();
      knopfExe.classList.remove("laedt");
      if (!PE) { exeLaden = null; wendeAn(); toast("Als Programm herunterladen geht gerade nicht: " + exeGrund, "fehler"); return; }
    }
    $("exe-tabname").textContent = "„" + (anzeigeName() || "unbenannt") + "“";
    const feld = $("exe-ziele");
    feld.querySelectorAll("label").forEach((l) => l.remove());
    const gemerkt = speicher.hole("pizza.exeZiel");
    const vorwahl = exeZiele.find((z) => zielId(z) === gemerkt) ||
      (IST_ANDROID && exeZiele.find(istApk)) ||
      exeZiele.find((z) => (IST_WINDOWS ? /win/i : /linux/i).test(zielId(z) + " " + zielName(z))) || exeZiele[0];
    for (const z of exeZiele) {
      const l = document.createElement("label");
      l.className = "exe-ziel";
      const r = document.createElement("input");
      r.type = "radio";
      r.name = "exe-ziel";
      r.value = zielId(z);
      r.checked = z === vorwahl;
      r.dataset.testid = "exe-ziel";
      r.addEventListener("change", () => { if (r.checked) zielZeigen(z); });
      l.appendChild(r);
      const n = document.createElement("span");
      n.textContent = zielName(z);
      l.appendChild(n);
      const e = zielEndung(z);
      if (e) { const k = document.createElement("code"); k.textContent = e; l.appendChild(k); }
      feld.appendChild(l);
    }
    android.fuelle();
    zielZeigen(vorwahl);
    $("exe-hinweise").open = false;
    zeigeDialog();
    $("exe-los").focus();
  }
  /** Meldet das Laden der Vorlage; den Text nur in Zehnerschritten (role=status liest jede Änderung vor). */
  function vorlageFortschritt(ziel) {
    const mb = (ziel.groesse / 1e6).toLocaleString("de-DE", { maximumFractionDigits: 1 });
    let zuletzt = -1;
    return (anteil) => {
      $("exe-fortschritt").value = 2 + 0.9 * anteil;
      const zehner = Math.floor(anteil * 10);
      if (zehner === zuletzt) return;
      zuletzt = zehner;
      exeStatus(2 + 0.9 * anteil, zehner < 10 ? "2/3 · Android-Vorlage wird geladen (" + zehner * 10 + " % von " + mb + " MB) …" : "2/3 · App wird gepackt und unterschrieben …");
    };
  }
  async function bauen() {
    if (exeBeschaeftigt) return;
    const ziel = gewaehltesZiel(), apk = istApk(ziel);
    let plan = null;
    try { if (apk) plan = android.plan(); } catch (e) { exeStatus(null); exeFehler(e.message); return; }
    speicher.setze("pizza.exeZiel", zielId(ziel));
    const PEvorab = window.PizzaExe, dateiName = (apk ? plan.name : anzeigeName()) || "programm";
    const dateiname = PEvorab && typeof PEvorab.dateiname === "function" ? PEvorab.dateiname(dateiName, ziel) : dateibasis() + zielEndung(ziel);
    exeBeschaeftigt = true;
    $("exe-los").disabled = true;
    $("exe-ziele").disabled = true;
    android.sperre(true);
    exeFehler(null);
    try {
      exeStatus(1, "1/3 · Code wird zu WebAssembly gebacken …");
      const r = await kompiliere(30_000);
      if (!r || !r.ok) throw new Error(kompilierGrund(r, true));
      exeStatus(2, apk ? "2/3 · Android-App wird vorbereitet …" : "2/3 · Programm für " + zielName(ziel) + " wird verpackt …");
      const PE = await ladeExeSkript();
      if (!PE) throw new Error(exeGrund);
      // Importgruppen, die der Host des Ziels (noch) nicht kennt (z. B. `herd` vor H5) → kein Download einer EXE,
      // die beim Start nur K-043 meldet. Ziele mit `gruppen` in ziele.json bestimmen selbst, was geht.
      if (typeof PE.fehlendeGruppen === "function") {
        let fehlend = [];
        try { fehlend = PE.fehlendeGruppen(r.daten, ziel); } catch (e) { /* Prüfung nicht möglich → baue() entscheidet */ }
        if (fehlend.length) throw new Error(PE.gruppenMeldung(fehlend, ziel));
      }
      let blob, vorbereitet = null;
      if (apk) {
        try {
          vorbereitet = await android.vorbereiten(plan, ziel, vorlageFortschritt(ziel));
          if (!vorbereitet) { exeStatus(null); return; }
          blob = await PE.baue(r.daten, ziel, vorbereitet.optionen);
        } catch (e) { throw new Error(androidFehlertext(e)); }
      } else try { blob = await PE.baue(r.daten, ziel, { stammtisch: stammtischAdresse() }); }
      catch (e) { if (e && e.code === "GRUPPE_FEHLT") throw e; throw new Error("Das Programm konnte nicht verpackt werden: " + (e && e.message ? e.message : String(e)) + " (fehlen die Host-Programme unter bin/?)"); }
      if (!(blob instanceof Blob)) blob = new Blob([blob], { type: "application/octet-stream" });
      exeStatus(3, "3/3 · Fertig – „" + dateiname + "“ (" + new Intl.NumberFormat("de-DE").format(Math.round(blob.size / 1024)) + " KB) wird heruntergeladen.");
      ladeDatei(blob, dateiname, apk ? 120_000 : 30_000); // Handys fragen vor einer APK erst nach
      if (vorbereitet) await android.gebaut(vorbereitet);
      $("exe-chmod").textContent = "chmod +x " + dateiname + " && ./" + dateiname;
      $("exe-hinweise").open = true;
      if (apk) $("exe-status").scrollIntoView({ block: "center" }); // die aufgeklappten Hinweise schieben es auf Handys weg
    } catch (e) {
      exeStatus(null);
      exeFehler(e && e.message ? e.message : String(e));
      if (!exeDlg.open) toast($("exe-fehler").textContent, "fehler");
    } finally {
      exeBeschaeftigt = false;
      $("exe-los").disabled = false;
      $("exe-ziele").disabled = false;
      android.sperre(false);
    }
  }
  knopfExe.addEventListener("click", oeffnen);
  $("exe-los").addEventListener("click", bauen);
  $("exe-abbrechen").addEventListener("click", () => exeDlg.close());
  exeDlg.addEventListener("cancel", (e) => { if (exeBeschaeftigt) e.preventDefault(); });
  knopfPkarton.addEventListener("click", () => { if (exeDlg.open) exeDlg.close(); }, true);

  return { oeffnen, wendeAn, pruefe };
}
