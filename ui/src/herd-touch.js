// Touch-Steuerung für Herd-Programme mit Mausfang (Ich-Perspektive, herd.mausFangen): Auf dem Handy gibt es weder Tastatur noch
// Mausfang. Linke Hälfte = Laufknüppel (W A S D, ganz ausgelenkt nach vorn = Umschalt), rechte Hälfte = Umsehen durch Wischen
// (Rohbewegung wie bei gefangener Maus), kurzes Antippen = linker Mausklick, dazu bei Bedarf ein Sprungknopf (Leertaste).
// Das Programm merkt davon nichts: Es sieht dieselben Eingaben wie am Rechner.

const RADIUS = 60;          // CSS-Pixel bis zur vollen Auslenkung
const TOT = 0.25;           // Anteil des Radius ohne Wirkung
const SPRINT_AB = 0.95;     // volle Auslenkung nach vorn: Umschalt
const WISCHEN = 3;          // Mauspixel je CSS-Pixel (ein Daumenwisch dreht etwa um eine Vierteldrehung)
const TIPP_MS = 220, TIPP_WEG = 8;
const HILFE_MS = 6000;

/** Gehaltene Tasten zur Auslenkung (−1 … 1, y nach unten): acht Richtungen, ganz nach vorn dazu Umschalt. */
export function knueppelTasten(x, y) {
  const l = Math.hypot(x, y), tasten = new Set();
  if (l < TOT) return tasten;
  const nx = x / l, ny = y / l;
  if (ny < -0.38) tasten.add("w");
  if (ny > 0.38) tasten.add("s");
  if (nx < -0.38) tasten.add("a");
  if (nx > 0.38) tasten.add("d");
  if (l >= SPRINT_AB && ny < -0.7) tasten.add("Umschalt");
  return tasten;
}

/** Legt die Bedienfläche über den Inhalt des Herd-Fensters. sende(ereignis) = Eingaben wie von Tastatur und Maus. */
export function erstelleTouchSteuerung({ inhalt, sende, springen = false }) {
  const neu = (name, klasse, eltern) => {
    const e = document.createElement(name);
    e.className = klasse;
    eltern.appendChild(e);
    return e;
  };
  const flaeche = neu("div", "herd-touch", inhalt);
  flaeche.dataset.testid = "herd-touch";
  const knueppel = neu("div", "herd-knueppel", flaeche);
  const knauf = neu("div", "herd-knauf", knueppel);
  const hilfe = neu("div", "herd-touch-hilfe", flaeche);
  hilfe.textContent = "Links laufen · rechts wischen zum Umsehen";
  neu("span", "herd-touch-quer", hilfe).textContent = " · Quer halten für ein größeres Bild";
  const hilfeWeg = setTimeout(() => hilfe.remove(), HILFE_MS);

  let gehalten = new Set(), laufen = null, sehen = null, gefangen = false;

  function setzeTasten(soll) {
    for (const t of gehalten) if (!soll.has(t)) sende({ typ: "taste", name: t, unten: false });
    for (const t of soll) if (!gehalten.has(t)) sende({ typ: "taste", name: t, unten: true });
    gehalten = soll;
    knueppel.classList.toggle("sprint", soll.has("Umschalt"));
  }
  function lenke(e) {
    let x = (e.clientX - laufen.x) / RADIUS, y = (e.clientY - laufen.y) / RADIUS;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    knauf.style.transform = `translate(${x * RADIUS * 0.6}px, ${y * RADIUS * 0.6}px)`;
    setzeTasten(knueppelTasten(x, y));
  }
  function laufenEnde() {
    laufen = null;
    knauf.style.transform = "";
    knueppel.style.cssText = "";
    setzeTasten(new Set());
  }

  flaeche.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (!gefangen) { gefangen = true; sende({ typ: "gefangen", an: true }); }
    try { flaeche.setPointerCapture(e.pointerId); } catch (x) { /* egal */ }
    const b = flaeche.getBoundingClientRect();
    if (e.clientX - b.left < b.width / 2) {
      if (laufen) return;
      // der Knüppel springt unter den Daumen
      laufen = { id: e.pointerId, x: e.clientX, y: e.clientY };
      knueppel.style.cssText = `left:${e.clientX - b.left - RADIUS}px;top:${e.clientY - b.top - RADIUS}px;bottom:auto`;
    } else if (!sehen) sehen = { id: e.pointerId, x: e.clientX, y: e.clientY, weg: 0, t: e.timeStamp };
  });
  flaeche.addEventListener("pointermove", (e) => {
    if (laufen && e.pointerId === laufen.id) lenke(e);
    else if (sehen && e.pointerId === sehen.id) {
      const dx = e.clientX - sehen.x, dy = e.clientY - sehen.y;
      sehen.x = e.clientX; sehen.y = e.clientY; sehen.weg += Math.abs(dx) + Math.abs(dy);
      if (dx || dy) sende({ typ: "bewegung", dx: dx * WISCHEN, dy: dy * WISCHEN });
    }
  });
  const ende = (e) => {
    if (laufen && e.pointerId === laufen.id) laufenEnde();
    else if (sehen && e.pointerId === sehen.id) {
      if (e.type === "pointerup" && sehen.weg < TIPP_WEG && e.timeStamp - sehen.t < TIPP_MS) {
        sende({ typ: "knopf", bit: 1, unten: true });
        sende({ typ: "knopf", bit: 1, unten: false });
      }
      sehen = null;
    }
  };
  flaeche.addEventListener("pointerup", ende);
  flaeche.addEventListener("pointercancel", ende);
  flaeche.addEventListener("contextmenu", (e) => e.preventDefault());

  if (springen) {
    const k = neu("button", "herd-sprung", flaeche);
    k.type = "button";
    k.textContent = "Sprung";
    k.dataset.testid = "herd-sprung";
    const taste = (unten) => (e) => {
      e.preventDefault();
      e.stopPropagation();
      k.classList.toggle("unten", unten);
      sende({ typ: "taste", name: "Leertaste", unten });
    };
    k.addEventListener("pointerdown", taste(true));
    for (const t of ["pointerup", "pointercancel"]) k.addEventListener(t, taste(false));
  }

  return {
    entferne() {
      clearTimeout(hilfeWeg);
      setzeTasten(new Set());
      if (gefangen) sende({ typ: "gefangen", an: false });
      flaeche.remove();
    },
  };
}
