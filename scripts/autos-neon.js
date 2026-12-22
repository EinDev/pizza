#!/usr/bin/env node
'use strict';
/*
 * Autos für das Beispiel „Neon-Napoli“ (site/beispiele/herd/neon-napoli/modelle/auto-*.glb), reproduzierbar und ohne Abhängigkeiten:
 * eigene Netze aus wenigen Maßen (Spanten für die Karosserie, Kabine mit Glas und Holmen, Räder, Leuchten, ein einfacher Fahrer),
 * keine Texturen. Vorne = −z, Maße in Metern, Räder stehen auf y = 0.
 *
 * Knoten (das Programm greift sie mit `finde`): lack, dunkel, chrom, glas, leuchten (Streuscheiben, immer da), licht (strahlend,
 * nur bei fahrenden Autos), fahrer, achse-vorn, achse-hinten (drehen sich um x), beim Transporter dazu pizza.
 *
 *   node scripts/autos-neon.js            schreibt die Dateien
 *   node scripts/autos-neon.js --pruefe   nur prüfen (Exit 1, wenn eine Datei nicht dem Bau entspricht)
 */
const fs = require('fs');
const path = require('path');
const ZIEL = path.join(__dirname, '..', 'site', 'beispiele', 'herd', 'neon-napoli', 'modelle');

// ---------------------------------------------------------------- Netze: Liste von Dreiecken [a, b, c], gegen den Uhrzeigersinn von außen
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const kreuz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const punkt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.sqrt(punkt(a, a)) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const viereck = (a, b, c, d) => [[a, b, c], [a, c, d]];
const spiegel = (netz) => netz.map(([a, b, c]) => [a, c, b].map(([x, y, z]) => [-x, y, z]));
const beide = (netz) => netz.concat(spiegel(netz));
const schiebe = (netz, dx, dy, dz) => netz.map((t) => t.map(([x, y, z]) => [x + dx, y + dy, z + dz]));

/** Ringe gleicher Punktzahl verbinden (Ringe von vorn nach hinten, Punkte von vorn gesehen im Uhrzeigersinn), Enden schließen */
function spanten(ringe) {
  const n = ringe[0].length, aus = [];
  for (let i = 0; i + 1 < ringe.length; i++) for (let k = 0; k < n; k++) {
    const m = (k + 1) % n;
    aus.push(...viereck(ringe[i][k], ringe[i][m], ringe[i + 1][m], ringe[i + 1][k]));
  }
  const deckel = (r, um) => {
    const mitte = [0, 1, 2].map((a) => r.reduce((s, p) => s + p[a], 0) / n);
    for (let k = 0; k < n; k++) aus.push(um ? [mitte, r[(k + 1) % n], r[k]] : [mitte, r[k], r[(k + 1) % n]]);
  };
  deckel(ringe[0], true);
  deckel(ringe[ringe.length - 1], false);
  return aus;
}
/** Karosserie: je Spant [z, halbe Breite, unten, oben, Wölbung] */
function karosserie(liste) {
  return spanten(liste.map(([z, w, u, o, wo]) => {
    const h = o - u;
    const rechts = [[0.9 * w, u], [w, u + 0.3 * h], [0.985 * w, u + 0.68 * h], [0.93 * w, u + 0.9 * h], [0.82 * w, o], [0.4 * w, o + wo * 0.8]];
    const ring = [[0, u], ...rechts, [0, o + wo], ...rechts.slice().reverse().map(([x, y]) => [-x, y])];
    return ring.map(([x, y]) => [x, y, z]);
  }));
}
function quader(x0, y0, z0, x1, y1, z1) {
  return spanten([z0, z1].map((z) => [[x1, y0, z], [x1, y1, z], [x0, y1, z], [x0, y0, z]]));
}
/** Zylinder mit Achse x zwischen x0 und x1 um (y, z) */
function walze(x0, x1, y, z, r, teile) {
  const ring = (x) => Array.from({ length: teile }, (_, i) => { const w = i / teile * 2 * Math.PI; return [x, y + r * Math.sin(w), z + r * Math.cos(w)]; });
  return spanten([ring(x1), ring(x0)]);
}
/** Scheibe mit Achse z, Vorderseite nach −z (vorn) oder +z, von z0 bis z1 */
function scheibe(x, y, z0, z1, rx, ry, teile) {
  const ring = (z) => Array.from({ length: teile }, (_, i) => { const w = i / teile * 2 * Math.PI; return [x + rx * Math.cos(w), y + ry * Math.sin(w), z]; });
  return spanten([ring(z0), ring(z1)]);
}
/** Leiste zwischen zwei Punkten, quadratisch mit Dicke d */
function holm(a, b, d) {
  const r = norm(minus(b, a)), s = norm(kreuz(r, Math.abs(r[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0])), t = kreuz(r, s);
  const ring = (p) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([u, v]) => [0, 1, 2].map((k) => p[k] + (s[k] * u + t[k] * v) * d / 2));
  const o = spanten([ring(a), ring(b)]);
  // Umlaufsinn prüfen: von außen gegen den Uhrzeigersinn
  const m = [0, 1, 2].map((k) => (a[k] + b[k]) / 2);
  const [p, q, u] = o[0];
  return punkt(kreuz(minus(q, p), minus(u, p)), minus(p, m)) < 0 ? o.map(([x, y, z]) => [x, z, y]) : o;
}
function kugel(x, y, z, r, breit, hoch) {
  const aus = [], p = (i, k) => { const b = Math.PI * k / hoch, l = 2 * Math.PI * i / breit; return [x + r * Math.sin(b) * Math.cos(l), y + 1.15 * r * Math.cos(b), z + r * Math.sin(b) * Math.sin(l)]; };
  for (let k = 0; k < hoch; k++) for (let i = 0; i < breit; i++) {
    if (k > 0) aus.push([p(i, k), p(i + 1, k), p(i, k + 1)]);
    if (k < hoch - 1) aus.push([p(i + 1, k), p(i + 1, k + 1), p(i, k + 1)]);
  }
  return aus;
}

/** Kabine: Gürtel (vorn va, hinten ha, halbe Breite wg, Höhe yg), Dach (vd, hd, wd, yd) → { glas, lack, innen } */
function kabine({ va, ha, wg, yg, vd, hd, wd, yd, mitte, dach = true, hinten = true }) {
  const A = [wg, yg, va], B = [wd, yd, vd], C = [wd, yd, hd], D = [wg, yg, ha];
  const s = ([x, y, z]) => [-x, y, z];
  const glas = [...viereck(A, s(A), s(B), B), ...beide(viereck(A, B, C, D))];
  if (hinten) glas.push(...viereck(s(D), D, C, s(C)));
  const lack = beide([...holm(A, B, 0.07), ...holm(D, C, 0.09), ...holm(B, C, 0.08)]);
  for (const m of mitte) {
    const k = (m - va) / (ha - va);
    lack.push(...beide(holm([wg, yg, m], [wd, yd, vd + (hd - vd) * k], 0.07)));
  }
  lack.push(...holm(s(B), B, 0.07), ...holm(s(C), C, 0.08));
  if (dach) lack.push(...karosserie([[vd - 0.02, wd * 0.98, yd - 0.02, yd + 0.02, 0.01], [vd + 0.12, wd + 0.03, yd - 0.02, yd + 0.05, 0.03],
    [hd - 0.12, wd + 0.03, yd - 0.02, yd + 0.05, 0.03], [hd + 0.02, wd * 0.98, yd - 0.02, yd + 0.02, 0.01]]));
  return { glas, lack };
}
/** Fahrer links: Rumpf, Kopf, Arme zum Lenkrad (yg = Gürtelhöhe, z = Sitz) */
function fahrer(x, yg, z, frei) {
  const kopf = Math.min(0.115, frei * 0.26), yk = yg + frei - 1.15 * kopf - 0.06;
  return {
    jacke: [...spanten([[-0.02, 0.13, 0.9], [0.1, 0.2, 1], [0.2, 0.14, 0.9]].map(([dz, w, h]) => [[x + w, yg - 0.35, z + dz], [x + w * 0.95, yg + (yk - yg - kopf) * h, z + dz], [x - w * 0.95, yg + (yk - yg - kopf) * h, z + dz], [x - w, yg - 0.35, z + dz]])),
      ...holm([x + 0.17, yg + 0.05, z + 0.05], [x + 0.13, yg + 0.02, z - 0.4], 0.08), ...holm([x - 0.17, yg + 0.05, z + 0.05], [x - 0.13, yg + 0.02, z - 0.4], 0.08)],
    haut: kugel(x, yk, z + 0.06, kopf, 10, 7),
    haar: kugel(x, yk + 0.025, z + 0.085, kopf * 1.02, 10, 7),
  };
}
/** Achse mit zwei Rädern um den Ursprung: Reifen, Felge und fünf Speichen */
function achse(w, r, breit) {
  const reifen = beide(walze(w - breit, w, 0, 0, r, 20));
  const felge = beide([...walze(w - 0.02, w + 0.012, 0, 0, r * 0.62, 16)]);
  const speichen = [];
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * 2 * Math.PI, p = (l) => [w + 0.02, Math.sin(a) * l, Math.cos(a) * l];
    speichen.push(...holm(p(0.02), p(r * 0.56), 0.05));
  }
  return { reifen, felge, speichen: beide(speichen) };
}

// ---------------------------------------------------------------- Beläge
const BELAG = {
  dunkel: { f: [0.012, 0.012, 0.015, 1], m: 0, r: 0.7 },
  chrom: { f: [0.6, 0.62, 0.66, 1], m: 0.9, r: 0.25 },
  glas: { f: [0.02, 0.03, 0.04, 0.42], m: 0, r: 0.06, blend: true },
  scheinwerfer: { f: [0.55, 0.57, 0.6, 1], m: 0.3, r: 0.15 },
  ruecklicht: { f: [0.18, 0.006, 0.006, 1], m: 0, r: 0.2 },
  vorn: { f: [1, 1, 1, 1], m: 0, r: 0.5, e: [1, 0.86, 0.62], s: 9 },
  vornKalt: { f: [1, 1, 1, 1], m: 0, r: 0.5, e: [0.62, 0.86, 1], s: 9 },
  hinten: { f: [1, 0.05, 0.03, 1], m: 0, r: 0.5, e: [1, 0.02, 0.015], s: 6 },
  reifen: { f: [0.012, 0.012, 0.013, 1], m: 0, r: 0.85 },
  jacke: { f: [0.05, 0.07, 0.14, 1], m: 0, r: 0.8 },
  haut: { f: [0.5, 0.27, 0.17, 1], m: 0, r: 0.6 },
  haar: { f: [0.02, 0.013, 0.01, 1], m: 0, r: 0.7 },
  kruste: { f: [0.6, 0.32, 0.1, 1], m: 0, r: 0.7 },
  tomate: { f: [0.65, 0.05, 0.02, 1], m: 0, r: 0.5 },
  salami: { f: [0.3, 0.015, 0.015, 1], m: 0, r: 0.5 },
};
const lack = (r, g, b, m = 0.25) => ({ f: [r, g, b, 1], m, r: 0.22 });

// ---------------------------------------------------------------- die drei Autos
function auto(o) {
  const { w, rad, vorn, hinten, breit = 0.19 } = o;
  const arg = {};
  const lege = (knoten, belag, netz) => { (arg[knoten] = arg[knoten] || []).push([belag, netz]); };
  lege('lack', 'lack', [...karosserie(o.spanten), ...o.kabine.lack, ...(o.lackDazu || [])]);
  // Radkästen, Schweller, Innenraum
  lege('dunkel', 'dunkel', [...walze(-w - 0.035, w + 0.035, rad, vorn, rad + 0.055, 20), ...walze(-w - 0.035, w + 0.035, rad, hinten, rad + 0.055, 20), ...(o.dunkel || [])]);
  lege('chrom', 'chrom', o.chrom);
  lege('glas', 'glas', o.kabine.glas);
  lege('leuchten', 'scheinwerfer', beide(o.vornlicht(0)));
  lege('leuchten', 'ruecklicht', beide(o.hintenlicht(0)));
  lege('licht', o.kalt ? 'vornKalt' : 'vorn', beide(o.vornlicht(1)));
  lege('licht', 'hinten', beide(o.hintenlicht(1)));
  const f = fahrer(...o.fahrer);
  for (const k of ['jacke', 'haut', 'haar']) lege('fahrer', k, f[k]);
  const a = achse(w + 0.045, rad, breit);
  for (const k of ['achse-vorn', 'achse-hinten']) { lege(k, 'reifen', a.reifen); lege(k, 'chrom', a.felge); lege(k, 'dunkel', a.speichen); }
  for (const [k, b, n] of o.dazu || []) lege(k, b, n);
  return { knoten: arg, lage: { 'achse-vorn': [0, rad, vorn], 'achse-hinten': [0, rad, hinten] }, lack: o.lack };
}

const AUTOS = {
  // kleiner runder Stadtflitzer (3,5 m), Benziner
  'auto-flitzer': auto({
    w: 0.8, rad: 0.3, vorn: -1.12, hinten: 1.12, lack: lack(0.55, 0.02, 0.015),
    spanten: [[-1.75, 0.5, 0.36, 0.62, 0.02], [-1.7, 0.66, 0.28, 0.72, 0.03], [-1.52, 0.76, 0.22, 0.8, 0.05], [-1.15, 0.8, 0.2, 0.89, 0.06], [-0.75, 0.81, 0.2, 0.95, 0.04],
      [0.9, 0.81, 0.2, 0.96, 0.02], [1.35, 0.79, 0.22, 0.93, 0.03], [1.64, 0.71, 0.28, 0.82, 0.03], [1.75, 0.56, 0.36, 0.68, 0.02]],
    kabine: kabine({ va: -0.86, ha: 1.42, wg: 0.68, yg: 0.93, vd: -0.32, hd: 0.92, wd: 0.54, yd: 1.42, mitte: [0.3] }),
    dunkel: [...quader(-0.6, 0.93, -0.6, 0.6, 0.985, 1.2), ...beide(quader(0.13, 0.9, 0.12, 0.55, 1.18, 0.26))],
    chrom: [...quader(-0.62, 0.36, -1.79, 0.62, 0.43, -1.66), ...quader(-0.62, 0.38, 1.66, 0.62, 0.45, 1.79), ...beide(quader(0.74, 0.96, -0.58, 0.9, 1.07, -0.49)), ...beide(quader(0.8, 0.8, 0.05, 0.825, 0.83, 0.2))],
    vornlicht: (an) => scheibe(0.5, 0.63, -1.745 - an * 0.012, -1.5, 0.115 - an * 0.02, 0.115 - an * 0.02, 14),
    hintenlicht: (an) => scheibe(0.55, 0.64, 1.5, 1.735 + an * 0.012, 0.06 - an * 0.01, 0.1 - an * 0.015, 12),
    fahrer: [-0.33, 0.93, 0.02, 0.47],
  }),
  // lange flache Limousine (4,6 m), elektrisch, mit Lichtleisten
  'auto-strom': auto({
    w: 0.92, rad: 0.34, vorn: -1.42, hinten: 1.42, breit: 0.22, kalt: true, lack: lack(0.02, 0.09, 0.14, 0.6),
    spanten: [[-2.32, 0.7, 0.3, 0.54, 0.01], [-2.26, 0.84, 0.2, 0.62, 0.02], [-1.9, 0.92, 0.17, 0.72, 0.03], [-1.2, 0.94, 0.16, 0.82, 0.04], [-0.6, 0.94, 0.16, 0.87, 0.02],
      [1.2, 0.94, 0.16, 0.9, 0.01], [1.9, 0.92, 0.18, 0.89, 0.02], [2.22, 0.87, 0.24, 0.84, 0.01], [2.3, 0.78, 0.34, 0.74, 0.01]],
    kabine: kabine({ va: -1.05, ha: 1.75, wg: 0.8, yg: 0.86, vd: -0.2, hd: 0.8, wd: 0.6, yd: 1.32, mitte: [0.45] }),
    dunkel: [...quader(-0.7, 0.86, -0.7, 0.7, 0.915, 1.4), ...beide(quader(0.15, 0.85, 0.27, 0.6, 1.12, 0.42)), ...quader(-0.6, 0.24, -2.31, 0.6, 0.36, -2.1)],
    chrom: [...beide(quader(0.86, 0.88, -0.72, 1.03, 0.99, -0.62)), ...beide(quader(0.925, 0.2, -1.0, 0.95, 0.23, 1.0))],
    vornlicht: (an) => quader(0.0, 0.52 + an * 0.012, -2.335 - an * 0.01, 0.72, 0.57 - an * 0.012, -2.1),
    hintenlicht: (an) => quader(0.0, 0.7 + an * 0.01, 2.1, 0.78, 0.75 - an * 0.01, 2.315 + an * 0.01),
    fahrer: [-0.38, 0.86, 0.16, 0.45],
  }),
  // Lieferwagen (4,6 m) mit Kasten, Diesel, Pizza auf der Seite
  'auto-lieferwagen': auto({
    w: 0.9, rad: 0.33, vorn: -1.45, hinten: 1.45, breit: 0.21, lack: lack(0.62, 0.55, 0.4, 0.05),
    spanten: [[-2.25, 0.7, 0.36, 0.86, 0.02], [-2.2, 0.82, 0.28, 0.96, 0.03], [-1.95, 0.9, 0.25, 1.06, 0.04], [-1.5, 0.92, 0.24, 1.12, 0.02],
      [2.2, 0.92, 0.24, 1.12, 0], [2.28, 0.88, 0.3, 1.08, 0]],
    kabine: kabine({ va: -1.68, ha: -0.35, wg: 0.8, yg: 1.1, vd: -1.12, hd: -0.35, wd: 0.7, yd: 1.82, mitte: [], hinten: false }),
    lackDazu: karosserie([[-0.42, 0.86, 1.0, 2.0, 0.03], [-0.3, 0.92, 1.0, 2.08, 0.04], [2.12, 0.92, 1.0, 2.08, 0.04], [2.26, 0.87, 1.0, 2.0, 0.02]]),
    dunkel: [...quader(-0.7, 1.08, -1.45, 0.7, 1.14, -0.42), ...beide(quader(0.12, 1.1, -0.62, 0.6, 1.5, -0.47)), ...quader(-0.5, 0.6, -2.27, 0.5, 0.78, -2.1), ...quader(-0.012, 0.5, 2.2, 0.012, 1.95, 2.29)],
    chrom: [...quader(-0.78, 0.36, -2.31, 0.78, 0.47, -2.1), ...quader(-0.8, 0.34, 2.15, 0.8, 0.44, 2.33), ...beide(quader(0.82, 1.12, -1.42, 1.03, 1.38, -1.33))],
    vornlicht: (an) => quader(0.55 + an * 0.015, 0.66 + an * 0.015, -2.27 - an * 0.012, 0.76 - an * 0.015, 0.84 - an * 0.015, -2.05),
    hintenlicht: (an) => quader(0.7 + an * 0.01, 0.62 + an * 0.01, 2.1, 0.82 - an * 0.01, 0.92 - an * 0.01, 2.31 + an * 0.012),
    fahrer: [-0.38, 1.1, -0.72, 0.68],
    dazu: [['pizza', 'kruste', beide(walze(0.9, 0.945, 1.52, 0.9, 0.42, 24))], ['pizza', 'tomate', beide(walze(0.9, 0.955, 1.52, 0.9, 0.35, 24))],
      ['pizza', 'salami', beide([[0, 0.02], [0.2, 0.1], [-0.18, 0.13], [0.1, -0.2], [-0.15, -0.16]].flatMap(([dz, dy]) => walze(0.9, 0.963, 1.52 + dy, 0.9 + dz, 0.065, 10)))]],
  }),
};

// ---------------------------------------------------------------- glTF
/** Normalen: Dreiecke, die sich eine Ecke teilen und um höchstens 40° abknicken, werden weich verbunden */
function ecken(netz) {
  const s = (p) => p.map((x) => Math.round(x * 1e4)).join();
  const flach = netz.map(([a, b, c]) => kreuz(minus(b, a), minus(c, a)));
  const gut = netz.map((t, i) => [t, flach[i]]).filter(([, n]) => punkt(n, n) > 1e-14);
  const an = new Map();
  for (const [t, n] of gut) for (const p of t) { const k = s(p); if (!an.has(k)) an.set(k, []); an.get(k).push(n); }
  const pos = [], nor = [], idx = [], da = new Map(), grenze = Math.cos(40 * Math.PI / 180);
  for (const [t, n] of gut) for (const p of t) {
    const e = norm(n), summe = [0, 0, 0];
    for (const m of an.get(s(p))) if (punkt(norm(m), e) >= grenze) for (let k = 0; k < 3; k++) summe[k] += m[k];
    const q = norm(summe), k = s(p) + '|' + q.map((x) => Math.round(x * 500)).join();
    if (!da.has(k)) { da.set(k, pos.length / 3); pos.push(...p); nor.push(...q); }
    idx.push(da.get(k));
  }
  return { pos, nor, idx };
}
function glb(a) {
  const teile = [], j = { asset: { version: '2.0', generator: 'pizza scripts/autos-neon.js' }, extensionsUsed: ['KHR_materials_emissive_strength'],
    scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] };
  let laenge = 0;
  const daten = (b) => { const v = j.bufferViews.push({ buffer: 0, byteOffset: laenge, byteLength: b.length }) - 1; const f = Buffer.alloc((4 - b.length % 4) % 4); teile.push(b, f); laenge += b.length + f.length; return v; };
  const belaege = new Map();
  const belag = (name) => {
    if (!belaege.has(name)) {
      const b = name === 'lack' ? a.lack : BELAG[name];
      const m = { name, pbrMetallicRoughness: { baseColorFactor: b.f, metallicFactor: b.m, roughnessFactor: b.r } };
      if (b.blend) m.alphaMode = 'BLEND';
      if (b.e) { m.emissiveFactor = b.e; m.extensions = { KHR_materials_emissive_strength: { emissiveStrength: b.s } }; }
      belaege.set(name, j.materials.push(m) - 1);
    }
    return belaege.get(name);
  };
  let dreiecke = 0;
  for (const [name, liste] of Object.entries(a.knoten)) {
    const prim = liste.map(([bel, netz]) => {
      const e = ecken(netz), n = e.pos.length / 3;
      dreiecke += e.idx.length / 3;
      const p = Buffer.alloc(n * 12), q = Buffer.alloc(n * 4), i = Buffer.alloc(e.idx.length * 2);
      const mi = [Infinity, Infinity, Infinity], ma = [-Infinity, -Infinity, -Infinity];
      e.pos.forEach((x, k) => { p.writeFloatLE(x, k * 4); const f = Math.fround(x); mi[k % 3] = Math.min(mi[k % 3], f); ma[k % 3] = Math.max(ma[k % 3], f); });
      e.nor.forEach((x, k) => q.writeInt8(Math.round(x * 127), Math.floor(k / 3) * 4 + k % 3));
      e.idx.forEach((x, k) => i.writeUInt16LE(x, k * 2));
      const pa = j.accessors.push({ bufferView: daten(p), componentType: 5126, count: n, type: 'VEC3', min: mi, max: ma }) - 1;
      const v = daten(q); j.bufferViews[v].byteStride = 4;
      const na = j.accessors.push({ bufferView: v, componentType: 5120, normalized: true, count: n, type: 'VEC3' }) - 1;
      const ia = j.accessors.push({ bufferView: daten(i), componentType: 5123, count: e.idx.length, type: 'SCALAR' }) - 1;
      return { attributes: { POSITION: pa, NORMAL: na }, indices: ia, material: belag(bel) };
    });
    const k = { name, mesh: j.meshes.push({ name, primitives: prim }) - 1 };
    if (a.lage[name]) k.translation = a.lage[name];
    j.scenes[0].nodes.push(j.nodes.push(k) - 1);
  }
  j.extensionsUsed.push('KHR_mesh_quantization');
  j.extensionsRequired = ['KHR_mesh_quantization'];
  j.buffers.push({ byteLength: laenge });
  let t = Buffer.from(JSON.stringify(j), 'utf8');
  t = Buffer.concat([t, Buffer.alloc((4 - t.length % 4) % 4, 0x20)]);
  const kopf = (n, typ) => { const b = Buffer.alloc(8); b.writeUInt32LE(n, 0); b.writeUInt32LE(typ, 4); return b; };
  const k = Buffer.alloc(12); k.writeUInt32LE(0x46546c67, 0); k.writeUInt32LE(2, 4); k.writeUInt32LE(28 + t.length + laenge, 8);
  return { bytes: Buffer.concat([k, kopf(t.length, 0x4e4f534a), t, kopf(laenge, 0x004e4942), ...teile]), dreiecke };
}

let falsch = 0;
for (const [name, a] of Object.entries(AUTOS)) {
  const { bytes, dreiecke } = glb(a), ziel = path.join(ZIEL, name + '.glb');
  if (process.argv.includes('--pruefe')) {
    if (!fs.existsSync(ziel) || !fs.readFileSync(ziel).equals(bytes)) { console.error(name + '.glb entspricht nicht scripts/autos-neon.js'); falsch = 1; }
  } else { fs.writeFileSync(ziel, bytes); console.log(`${name}.glb: ${bytes.length} Bytes, ${dreiecke} Dreiecke`); }
}
process.exit(falsch);
