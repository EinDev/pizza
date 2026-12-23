/* pizza v3.1 – Theke-Hülle für den nativen Host (wry/WebView2/WebKitGTK). Siehe README.md in diesem Ordner.
 *   Host → Seite:  pizzaThekeEmpfange("<Protokoll-JSON als String>")   (per evaluate_script)
 *   Seite → Host:  window.ipc.postMessage("<Ereignis-JSON>")            (wry-IPC)
 * Beim Start schickt die Seite einmal {"typ":"bereit"} – das ist KEIN Programm-Ereignis; der Host
 * puffert bis dahin seine Nachrichten und reicht "bereit" nicht ans Programm weiter.
 * Neben dem Theke-Protokoll (v1) kennt die Hülle vier Brücken-Nachrichten des Hosts (K-182, K-186, K-204), die der Renderer nie sieht:
 *   {"op":"warte"}        das Programm wartet in bediene() → genau ein Ereignis schicken, sobald eines da ist
 *   {"op":"geschlossen"}  der Nutzer hat das Fenster geschlossen → {"typ":"geschlossen"} hinter die wartenden Ereignisse
 *   {"op":"wecke"}        vom Stammtisch kam etwas (SPEC §19) → {"typ":"stammtisch"} hinter die wartenden Ereignisse
 *   {"op":"zurueck"}      Zurück-Taste der Hülle → {"typ":"zurueck"} hinter die wartenden Ereignisse (K-186)
 * Umgekehrt ist {"typ":"oeffne","url":"https://…"} (Klick auf einen Verweis, K-184) eine Bitte an den Host, kein Programm-Ereignis;
 * sie geht sofort hinaus, auch wenn das Programm gerade rechnet.
 * Bis zum nächsten "warte" bleiben Ereignisse hier in der Schlange; der Renderer führt sie dort nach (optionen.unterwegs).
 */
(function () {
  "use strict";
  function posten(ereignis) {
    var json = JSON.stringify(ereignis);
    if (window.ipc && typeof window.ipc.postMessage === "function") window.ipc.postMessage(json);
    else if (window.console) console.log("[Theke → Host]", json);
  }
  var schlange = [], wartet = false;   // Ereignisse, die das Programm noch nicht abgeholt hat
  function anzahl(e) { return typeof e.anzahl === "number" && e.anzahl >= 1 && e.anzahl % 1 === 0 ? e.anzahl : 1; }
  function sende(ereignis) {
    if (wartet) { wartet = false; posten(ereignis); return; }
    var letztes = schlange[schlange.length - 1];
    // K-084: gestaute Schläge desselben Takts zu einem zusammenfassen (wie im Playground)
    if (letztes && ereignis.typ === "takt" && letztes.typ === "takt" && letztes.id === ereignis.id) {
      schlange[schlange.length - 1] = { typ: "takt", id: letztes.id, anzahl: anzahl(letztes) + anzahl(ereignis) };
    } else schlange.push(ereignis);
  }
  var theke = window.PizzaTheke.erzeuge(document.getElementById("theke"), {
    thema: "auto",
    sende: sende,
    unterwegs: function () { return schlange; },
    oeffne: function (url) { posten({ typ: "oeffne", url: url }); },
    fenster: function (info) { document.title = info.titel || "Theke"; }
  });
  window.pizzaThekeEmpfange = function (json) {
    if (json === '{"op":"warte"}') {
      if (schlange.length) posten(schlange.shift()); else wartet = true;
    } else if (json === '{"op":"geschlossen"}') theke.schliessen();
    else if (json === '{"op":"wecke"}') {
      if (!schlange.some(function (e) { return e.typ === "stammtisch"; })) sende({ typ: "stammtisch" });
    } else if (json === '{"op":"zurueck"}') sende({ typ: "zurueck" });
    else theke.empfange(json);
  };
  // Kein Browser-Kontextmenü („Neu laden“ leerte das Fenster für immer); in Textfeldern bleibt es für Kopieren/Einfügen.
  document.addEventListener("contextmenu", function (e) {
    var z = e.target;
    if (!(z && z.closest && z.closest("input:not([type=checkbox]), textarea"))) e.preventDefault();
  });
  posten({ typ: "bereit" });
})();
