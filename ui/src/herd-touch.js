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

const ABSTAND_MIN = 20;     // enger liegen zwei Finger nicht: ein Ausreißer springt sonst um viele Rasten

/**
 * Finger auf dem Bild ohne Handy-Steuerung (K-210). Der erste ist die linke Maustaste. Kommt ein zweiter dazu, lässt der erste
 * los, und beide zusammen sind das Mausrad mit dem Zeiger in ihrer Mitte: 10 % weiter auseinander = eine Raste vom Nutzer weg.
 * Erst wenn alle Finger weg sind, zählt der nächste wieder als Maustaste. Gleiche Regeln und Fälle wie `Fingerpaar` in
 * host/src/herd_fenster.rs. `was`: unten | bewegt | hoch | abbruch → { art, … }:
 *   nichts · unten · bewegt { dx, dy } · hoch · abbruch · paar { x, y } (erster lässt los) · rad { x, y, rad }
 */
export function erstelleFingerpaar() {
  const finger = new Map();   // Kennung → [x, y], in der Reihenfolge des Aufsetzens; es zählen die ersten beiden
  let paar = false;
  const NICHTS = { art: "nichts" };
  const lage = () => {
    const [[ax, ay], [bx, by]] = finger.values();
    return { x: (ax + bx) / 2, y: (ay + by) / 2, abstand: Math.max(Math.hypot(ax - bx, ay - by), ABSTAND_MIN) };
  };
  return {
    finger(was, id, x, y) {
      if (was === "unten") {
        finger.delete(id);
        if (!finger.size) paar = false;
        finger.set(id, [x, y]);
        if (paar) return NICHTS;
        if (finger.size < 2) return { art: "unten" };
        paar = true;
        const m = lage();
        return { art: "paar", x: m.x, y: m.y };
      }
      const alt = finger.get(id);
      if (!alt) return NICHTS;
      if (was !== "bewegt") {
        finger.delete(id);
        return paar ? NICHTS : { art: was };
      }
      if (alt[0] === x && alt[1] === y) return NICHTS;
      if (!paar) { finger.set(id, [x, y]); return { art: "bewegt", dx: x - alt[0], dy: y - alt[1] }; }
      const vorher = finger.size > 1 ? lage() : null;
      finger.set(id, [x, y]);
      if (!vorher) return NICHTS;
      const m = lage();
      return { art: "rad", x: m.x, y: m.y, rad: Math.log(vorher.abstand / m.abstand) / Math.log(1.1) };
    },
    /** Liegt genau dieser Finger als Maustaste auf? */
    istMaus(id) { return !paar && finger.has(id); },
    /** Alle Finger vergessen (Fokus weg). */
    los() { finger.clear(); paar = false; },
  };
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

/** neu Herd(fuellen: ja): Das angegebene Spielfeld bleibt ganz sichtbar, eine Seite wächst, bis es das Ziel (Gerätepixel) füllt –
 *  höchstens 4096, dann bleiben Ränder (gleich in host/src/herd_fenster.rs). */
export function fuellendesFeld(basis, b, h) {
  const s = Math.min(b / basis.breite, h / basis.hoehe);
  const seite = (x, min) => Math.min(4096, Math.max(min, Math.round(x / s)));
  return { breite: seite(b, basis.breite), hoehe: seite(h, basis.hoehe) };
}
