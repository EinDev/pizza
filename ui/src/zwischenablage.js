// Text in die Zwischenablage des Systems (Kopieren-Knöpfe der Seite und `Zwischenablage.lege`, K-187). Der Browser verlangt eine
// frische Nutzergeste und eine Seite mit Fokus; lehnt er ab, gibt es false – nie eine Ausnahme.

/** → Promise<boolean>: ja = kopiert. */
export async function kopiere(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { return kopiereAlt(text); }
}

/** Ersatzweg ohne navigator.clipboard (kein HTTPS, ältere Browser) oder wenn es ablehnt: verstecktes Textfeld + execCommand.
 *  Der Text geht unverändert über das copy-Ereignis (ein Textfeld macht aus \r\n ein \n); Fokus und Auswahl kommen zurück. */
function kopiereAlt(text) {
  const vorher = document.activeElement, wahl = document.getSelection();
  // Eingabefelder merken sich ihre Auswahl selbst; alles andere (markierter Seitentext) wird hier gemerkt
  const bereich = wahl && wahl.rangeCount && !(vorher && "selectionStart" in vorher) ? wahl.getRangeAt(0).cloneRange() : null;
  const feld = document.createElement("textarea");
  feld.value = text || " ";   // ohne Auswahl kein copy-Ereignis
  feld.readOnly = true;       // keine Bildschirmtastatur
  feld.tabIndex = -1;
  feld.setAttribute("aria-hidden", "true");
  feld.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0";
  let kopiert = false;
  feld.addEventListener("copy", (e) => {
    e.stopPropagation();
    e.preventDefault();
    e.clipboardData.setData("text/plain", text);
    kopiert = true;
  });
  // hinter einem offenen Dialog wäre das Feld inert und bekäme keinen Fokus
  ((vorher && vorher.closest && vorher.closest("dialog")) || document.body).appendChild(feld);
  try {
    feld.focus({ preventScroll: true });
    feld.select();
    return document.execCommand("copy") && kopiert;
  } catch (e) {
    return false;
  } finally {
    feld.remove();
    if (vorher && vorher !== document.body && vorher.focus) vorher.focus({ preventScroll: true });
    if (bereich) { wahl.removeAllRanges(); wahl.addRange(bereich); }
  }
}
