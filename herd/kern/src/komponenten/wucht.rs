//! `Wucht` (2D, H-K7): Physik wie Unity `Rigidbody2D` + `Collider2D` – Schwerkraft, Stöße, Abprall, Reibung, Stapeln. Die Form
//! kommt vom `Fuehler` am selben Teil (`braucht`); Kontakte gibt es nur zwischen Fühlern mit `ausloeser: nein`. Ein solcher Fühler
//! **ohne** `Wucht` ist ein fester Körper (Wand, Boden, Schüssel).
//!
//! Je Takt (Takt-System, nach `Bewegung`, `Gleiten`, `Ablauf`; vor dem Fühler-Nachlauf):
//! 1. **Kräfte** (semi-implizites Euler, je Wucht-Zeile): `dynamisch` – tempo += stoss / masse, tempoY += schwerkraft · dt,
//!    tempo ·= (1 − daempfung)^dt; `kinematisch` – tempo bleibt. `stoss` wird danach 0; `fest` bewegt sich nie.
//! 2. **Kontakte** an der Lage zu Beginn des Takts: feste Fühler sammeln ([`fuehler::sammle_wenn`], Formen in Weltlage
//!    achsenparallel), Breitphase [`fuehler::breitphase`] (Masken beidseitig, Paare nach (kleinere ID, größere ID)), je Paar mit
//!    mindestens einem dynamischen Körper Normale und Tiefe ([`kontakt`]: Kreis–Kreis, Kreis–Rechteck, Rechteck–Rechteck; an den
//!    Fugen bündiger fester Rechtecke und Kacheln keine Seitenkontakte, [`verdeckt`]).
//! 3. **Lösen** ([`loese`]): Warmstart mit den Impulsen desselben Paars aus dem letzten Takt (verborgene Spalte `kontakte`), feste
//!    **4 Iterationen Impuls** (sequenziell, aufsummierte Impulse ≥ 0; Abprall aus der Annäherung vor dem Lösen, erst ab
//!    [`ABPRALL_AB`], größerer Wert der beiden; Reibung Coulomb mit √(reibung_a · reibung_b)), dann Weg = tempo · dt, dann feste
//!    **4 Iterationen Positionskorrektur** (die Überlappung über [`SPIEL`] hinaus zu [`ANTEIL`], verteilt nach 1 / masse). Beide
//!    laufen abwechselnd vorwärts und rückwärts durch die sortierte Liste. Die Korrektur bremst danach je Achse höchstens das
//!    Tempo, gegen das sie schiebt (bis 0), beschleunigt aber nie – so ruhen Haufen ohne Resttempo und Überlappungen schleudern nicht.
//! 4. **Zurückschreiben**: tempo, Lage (Weltweg über die Eltern-Matrix zurückgerechnet), `amBoden` (ein Kontakt drückt den
//!    Körper nach oben – Normale mit y < −0,5, y zeigt nach unten), `kontakte`.
//!
//! v1-Grenzen (K-150): keine Drehung (Kreise gleiten, rollen nicht), kein Schlafen, kein Schutz gegen Durchtunneln (Tempo je Takt
//! kleiner als die halbe Ausdehnung halten, Wände dick), gedrehte Rechtecke achsenparallel umschlossen. Alles f64, Reihenfolgen
//! nur nach Teil-ID, nur `libm::sqrt`/`libm::pow` (K-129).

use alloc::vec;
use alloc::vec::Vec;

use super::fliesen;
use super::fuehler::{self, Kandidat};
use super::*;
use crate::schema::{Feld, Genus, Raum, Schema, Spalte};
use crate::welt::lage;

pub const ART_FELD: usize = 0;
pub const MASSE: usize = 1;
pub const TEMPO_X: usize = 2;
pub const TEMPO_Y: usize = 3;
pub const SCHWERKRAFT: usize = 4;
pub const DAEMPFUNG: usize = 5;
pub const ABPRALL: usize = 6;
pub const REIBUNG: usize = 7;
pub const STOSS_X: usize = 8;
pub const STOSS_Y: usize = 9;
/// Lesefeld: Kontakt mit Normale nach oben im letzten Takt
pub const AM_BODEN: usize = 10;
/// verborgen: Impulse des letzten Takts je Kontakt (Warmstart), flach `[Partner-Teil, normal, reib]` – je Paar beim dynamischen
/// Körper mit der kleineren Teil-ID (bzw. dem einzigen dynamischen)
pub const KONTAKTE: usize = 11;

/// Werte von `art`.
pub mod art {
    pub const DYNAMISCH: u32 = 0;
    pub const KINEMATISCH: u32 = 1;
    pub const FEST: u32 = 2;
}

/// Iterationen des Lösers (fest, K-150).
pub const ITERATIONEN: usize = 4;
/// Abprall erst ab dieser Annäherung (Pixel/s) – darunter ruht ein Körper, statt zu zittern (bei schwerkraft 1200 sind es zwei
/// Takte Fallen).
pub const ABPRALL_AB: f64 = 40.0;
/// Überlappung (Pixel), die die Positionskorrektur stehen lässt – so bleibt ein ruhender Kontakt von Takt zu Takt bestehen.
pub const SPIEL: f64 = 0.05;
/// Anteil der Überlappung, den eine Iteration korrigiert.
pub const ANTEIL: f64 = 0.5;
/// Werkstoff eines festen Fühlers ohne `Wucht`: abprall 0, reibung wie der Standard 0.2.
const REIBUNG_OHNE: f64 = 0.2;

pub static ART: Art = Art {
    schema: Schema {
        name: "Wucht",
        genus: Genus::F,
        raum: Raum::Zwei,
        braucht: &["Fuehler"],
        felder: &[
            Feld::wahl("art", &["dynamisch", "kinematisch", "fest"], 0),
            Feld::zahl("masse", 1.0).min(0.001),
            Feld::zahl("tempoX", 0.0),
            Feld::zahl("tempoY", 0.0),
            Feld::zahl("schwerkraft", 0.0),
            Feld::zahl("daempfung", 0.0).bereich(0.0, 1.0),
            Feld::zahl("abprall", 0.0).bereich(0.0, 1.0),
            Feld::zahl("reibung", 0.2).bereich(0.0, 1.0),
            Feld::zahl("stossX", 0.0),
            Feld::zahl("stossY", 0.0),
            Feld::diavolo("amBoden", false).lesen(),
            Feld::puffer("kontakte"),
        ],
    },
    takt: Some(takt),
    ..Art::LEER
};

/// Ein Körper im Löser (unabhängig vom Speicher; H-K10 hängt feste Kacheln als Körper mit `inv_masse` 0 an).
#[derive(Clone, Copy, Debug)]
pub struct Koerper {
    /// 1 / masse (0 = unendlich schwer: kinematisch, fest, Fühler ohne Wucht)
    pub inv_masse: f64,
    pub tempo: [f64; 2],
    /// Weg in diesem Takt (Welt): tempo · dt + Positionskorrektur; setzt [`loese`]
    pub weg: [f64; 2],
    pub abprall: f64,
    pub reibung: f64,
    /// bewegt sich mit tempo (dynamisch, kinematisch)
    pub beweglich: bool,
    pub am_boden: bool,
}

impl Koerper {
    /// Fester Körper ohne Wucht (Wand, Boden, später Kachel).
    pub const FEST: Koerper =
        Koerper { inv_masse: 0.0, tempo: [0.0; 2], weg: [0.0; 2], abprall: 0.0, reibung: REIBUNG_OHNE, beweglich: false, am_boden: false };
}

/// Ein Kontakt: Körper `a` und `b` (Indizes, `a` mit der kleineren Teil-ID), Normale von `a` nach `b`, Tiefe zu Beginn; der
/// Löser merkt sich Annäherung und aufsummierte Impulse.
#[derive(Clone, Copy, Debug)]
pub struct Kontakt {
    pub a: usize,
    pub b: usize,
    pub normale: [f64; 2],
    pub tiefe: f64,
    pub annaeherung: f64,
    pub impuls: f64,
    pub reibimpuls: f64,
}

impl Kontakt {
    pub fn neu(a: usize, b: usize, normale: [f64; 2], tiefe: f64) -> Kontakt {
        Kontakt { a, b, normale, tiefe, annaeherung: 0.0, impuls: 0.0, reibimpuls: 0.0 }
    }
}

#[inline]
fn wurzel(x: f64) -> f64 {
    libm::sqrt(x)
}

/// Normale (von `a` nach `b`, Länge 1) und Tiefe zweier 2D-Hüllen, wenn sie sich überlappen (Ränder zählen, Tiefe dann 0).
/// Kreis–Kreis über den Mittenabstand (deckungsgleich: Normale nach oben), Rechteck–Rechteck über die kleinere Überlappung
/// (gleich: senkrecht), Kreis–Rechteck über den nächsten Punkt (Mitte im Rechteck: zur nächsten Kante, gleich weit: oben, unten,
/// links, rechts). 3D-Hüllen → `None`.
pub fn kontakt(a: &Huelle, b: &Huelle) -> Option<([f64; 2], f64)> {
    match (*a, *b) {
        (Huelle::Kreis(ma, ra), Huelle::Kreis(mb, rb)) => {
            let (dx, dy) = (mb[0] - ma[0], mb[1] - ma[1]);
            let d2 = dx * dx + dy * dy;
            let r = ra + rb;
            if !(d2 <= r * r) {
                return None;
            }
            let d = wurzel(d2);
            if d > 0.0 {
                Some(([dx / d, dy / d], r - d))
            } else {
                Some(([0.0, -1.0], r))
            }
        }
        (Huelle::Kreis(m, r), Huelle::Rechteck(lo, hi)) => kreis_rechteck(m, r, lo, hi).map(|(n, t)| ([-n[0], -n[1]], t)),
        (Huelle::Rechteck(lo, hi), Huelle::Kreis(m, r)) => kreis_rechteck(m, r, lo, hi),
        (Huelle::Rechteck(a0, a1), Huelle::Rechteck(b0, b1)) => {
            let ox = (if a1[0] < b1[0] { a1[0] } else { b1[0] }) - (if a0[0] > b0[0] { a0[0] } else { b0[0] });
            let oy = (if a1[1] < b1[1] { a1[1] } else { b1[1] }) - (if a0[1] > b0[1] { a0[1] } else { b0[1] });
            if !(ox >= 0.0 && oy >= 0.0) {
                return None;
            }
            if oy <= ox {
                let unten = b0[1] + b1[1] >= a0[1] + a1[1];
                Some(([0.0, if unten { 1.0 } else { -1.0 }], oy))
            } else {
                let rechts = b0[0] + b1[0] >= a0[0] + a1[0];
                Some(([if rechts { 1.0 } else { -1.0 }, 0.0], ox))
            }
        }
        _ => None,
    }
}

/// Kreis gegen Rechteck: Normale vom Rechteck zum Kreis, Tiefe.
fn kreis_rechteck(m: [f64; 2], r: f64, lo: [f64; 2], hi: [f64; 2]) -> Option<([f64; 2], f64)> {
    let qx = if m[0] < lo[0] { lo[0] } else if m[0] > hi[0] { hi[0] } else { m[0] };
    let qy = if m[1] < lo[1] { lo[1] } else if m[1] > hi[1] { hi[1] } else { m[1] };
    let (dx, dy) = (m[0] - qx, m[1] - qy);
    let d2 = dx * dx + dy * dy;
    if !(d2 <= r * r) {
        return None;
    }
    if d2 > 0.0 {
        let d = wurzel(d2);
        return Some(([dx / d, dy / d], r - d));
    }
    // Mitte im Rechteck (oder auf dem Rand): zur nächsten Kante hinaus
    let kanten = [(m[1] - lo[1], [0.0, -1.0]), (hi[1] - m[1], [0.0, 1.0]), (m[0] - lo[0], [-1.0, 0.0]), (hi[0] - m[0], [1.0, 0.0])];
    let mut best = kanten[0];
    for k in &kanten[1..] {
        if k.0 < best.0 {
            best = *k;
        }
    }
    Some((best.1, r + best.0))
}

/// Auf welchen Seiten der Kachel `lo`–`hi` liegt die Mitte `m` (oben, unten, links, rechts; auf der Mittellinie beide)?
#[inline]
fn seiten(m: [f64; 2], lo: [f64; 2], hi: [f64; 2]) -> [bool; 4] {
    let (cx, cy) = ((lo[0] + hi[0]) * 0.5, (lo[1] + hi[1]) * 0.5);
    [m[1] <= cy, m[1] >= cy, m[0] <= cx, m[0] >= cx]
}

/// Normale (von der Kachel zum Körper) und Tiefe zwischen einer festen Kachel `lo`–`hi` und einer 2D-Hülle (H-K10). Nur die
/// **offenen** Seiten (`[oben, unten, links, rechts]`, siehe `fliesen::offene_seiten`) schieben, und nur die, auf deren Seite der
/// Kachelmitte die Mitte des Körpers liegt: Rechteck – davon die mit der kleinsten Überlappung (gleich: oben, unten, links,
/// rechts); Kreis – außerhalb über den nächsten Punkt, an einer Ecke mit geschlossener Nachbarseite gerade über die offene Seite,
/// Mitte in der Kachel zur nächsten passenden Seite. Keine solche Seite oder keine Überlappung → `None`. So entstehen an den
/// Fugen zwischen festen Kacheln keine Kontakte quer zur Fläche, und eine Kachel im Inneren schiebt nie quer durch die Wand.
pub fn kachel_kontakt(lo: [f64; 2], hi: [f64; 2], offen: [bool; 4], koerper: &Huelle) -> Option<([f64; 2], f64)> {
    const N: [[f64; 2]; 4] = [[0.0, -1.0], [0.0, 1.0], [-1.0, 0.0], [1.0, 0.0]];
    match *koerper {
        Huelle::Rechteck(b0, b1) => {
            if !(b1[0] >= lo[0] && hi[0] >= b0[0] && b1[1] >= lo[1] && hi[1] >= b0[1]) {
                return None;
            }
            let tiefe = [b1[1] - lo[1], hi[1] - b0[1], b1[0] - lo[0], hi[0] - b0[0]];
            let seite = seiten([(b0[0] + b1[0]) * 0.5, (b0[1] + b1[1]) * 0.5], lo, hi);
            let mut best: Option<usize> = None;
            for s in 0..4 {
                if offen[s] && seite[s] && best.map_or(true, |b| tiefe[s] < tiefe[b]) {
                    best = Some(s);
                }
            }
            best.map(|s| (N[s], tiefe[s]))
        }
        Huelle::Kreis(m, r) => {
            let (sx, qx) = if m[0] < lo[0] { (2, lo[0]) } else if m[0] > hi[0] { (3, hi[0]) } else { (4, m[0]) };
            let (sy, qy) = if m[1] < lo[1] { (0, lo[1]) } else if m[1] > hi[1] { (1, hi[1]) } else { (4, m[1]) };
            let (dx, dy) = (m[0] - qx, m[1] - qy);
            let d2 = dx * dx + dy * dy;
            if !(d2 <= r * r) {
                return None;
            }
            match (sx, sy) {
                (4, 4) => {
                    // Mitte in der Kachel: zur nächsten offenen Seite hinaus
                    let abstand = [m[1] - lo[1], hi[1] - m[1], m[0] - lo[0], hi[0] - m[0]];
                    let seite = seiten(m, lo, hi);
                    let mut best: Option<usize> = None;
                    for s in 0..4 {
                        if offen[s] && seite[s] && best.map_or(true, |b| abstand[s] < abstand[b]) {
                            best = Some(s);
                        }
                    }
                    best.map(|s| (N[s], r + abstand[s]))
                }
                (4, s) | (s, 4) => {
                    if !offen[s] {
                        return None;
                    }
                    let d = if s < 2 { betrag(dy) } else { betrag(dx) };
                    Some((N[s], r - d))
                }
                (x, y) => match (offen[x], offen[y]) {
                    (true, true) => {
                        let d = wurzel(d2);
                        if d > 0.0 {
                            Some(([dx / d, dy / d], r - d))
                        } else {
                            Some((N[y], r))
                        }
                    }
                    (false, true) => Some((N[y], r - betrag(dy))),
                    (true, false) => Some((N[x], r - betrag(dx))),
                    (false, false) => None,
                },
            }
        }
        _ => None,
    }
}

/// Ein festes Rechteck (Fühler, der sich nie bewegt, oder feste Kachel) unter einem dynamischen Rechteck; `teil` = Fühler- bzw.
/// Fliesen-Teil.
#[derive(Clone, Copy, Debug)]
struct Festes {
    teil: u32,
    lo: [f64; 2],
    hi: [f64; 2],
}

/// Welche Seiten von `f` (oben, unten, links, rechts) verdeckt für den Körper `b0`–`b1` ein bündig anschließendes festes
/// Rechteck eines anderen Teils? Verdeckt = der Nachbar schließt außen an die Seite an und reicht über die ganze Strecke, auf der
/// der Körper sie überlappt (je auf [`SPIEL`] genau). Eine verdeckte Seite liegt im Inneren von Boden oder Wand: an ihr hakte ein
/// Körper, der über die Fuge gleitet – sie schiebt nicht (dasselbe wie `fliesen::offene_seiten` im Raster).
fn verdeckt(f: &Festes, b0: [f64; 2], b1: [f64; 2], nachbarn: &[Festes]) -> [bool; 4] {
    let mut aus = [false; 4];
    for (s, v) in aus.iter_mut().enumerate() {
        // d: Achse der Normale, q: entlang der Seite
        let (d, q) = if s < 2 { (1, 0) } else { (0, 1) };
        let vorn = s % 2 == 0; // oben, links: außen ist die kleinere Koordinate
        let seite = if vorn { f.lo[d] } else { f.hi[d] };
        let von = if b0[q] > f.lo[q] { b0[q] } else { f.lo[q] };
        let bis = if b1[q] < f.hi[q] { b1[q] } else { f.hi[q] };
        *v = nachbarn.iter().any(|n| {
            let anschluss = if vorn { n.lo[d] < seite - SPIEL && n.hi[d] >= seite - SPIEL } else { n.hi[d] > seite + SPIEL && n.lo[d] <= seite + SPIEL };
            n.teil != f.teil && anschluss && n.lo[q] <= von + SPIEL && n.hi[q] >= bis - SPIEL
        });
    }
    aus
}

/// Kontakt eines dynamischen Rechtecks mit dem festen Rechteck `f`: wie [`kontakt`]; ist die Seite, über die er ginge, verdeckt,
/// gilt die nächste Seite der anderen Achse, ist auch die verdeckt, gibt es keinen. Normale von `f` zum Körper.
fn kontakt_fest(f: &Festes, b0: [f64; 2], b1: [f64; 2], nachbarn: &[Festes]) -> Option<([f64; 2], f64)> {
    let (n, tiefe) = kontakt(&Huelle::Rechteck(f.lo, f.hi), &Huelle::Rechteck(b0, b1))?;
    if nachbarn.len() < 2 {
        return Some((n, tiefe));
    }
    let zu = verdeckt(f, b0, b1, nachbarn);
    let seite = |n: [f64; 2]| if n[1] < 0.0 { 0 } else if n[1] > 0.0 { 1 } else if n[0] < 0.0 { 2 } else { 3 };
    if !zu[seite(n)] {
        return Some((n, tiefe));
    }
    let d = if n[1] != 0.0 { 0 } else { 1 };
    let mut n2 = [0.0; 2];
    n2[d] = if b0[d] + b1[d] >= f.lo[d] + f.hi[d] { 1.0 } else { -1.0 };
    if zu[seite(n2)] {
        return None;
    }
    let t = (if b1[d] < f.hi[d] { b1[d] } else { f.hi[d] }) - (if b0[d] > f.lo[d] { b0[d] } else { f.lo[d] });
    Some((n2, t))
}

/// Löst die Kontakte (sortiert nach Teil-IDs): [`ITERATIONEN`] Impuls-Durchgänge, `weg` = tempo · dt der beweglichen Körper,
/// [`ITERATIONEN`] Durchgänge Positionskorrektur auf `weg`. Gerade Durchgänge laufen vorwärts, ungerade rückwärts. Stehen in
/// `impuls`/`reibimpuls` schon Werte (Warmstart aus dem letzten Takt), wirken sie zuerst. Setzt `am_boden` der Körper, die ein
/// Kontakt nach oben drückt. Für H-K10 öffentlich (feste Kacheln als weitere Körper).
pub fn loese(koerper: &mut [Koerper], kontakte: &mut [Kontakt]) {
    let m = kontakte.len();
    for c in kontakte.iter_mut() {
        let n = c.normale;
        let (a, b) = (&koerper[c.a], &koerper[c.b]);
        c.annaeherung = (b.tempo[0] - a.tempo[0]) * n[0] + (b.tempo[1] - a.tempo[1]) * n[1];
        if b.inv_masse > 0.0 && n[1] < -0.5 {
            koerper[c.b].am_boden = true;
        }
        if koerper[c.a].inv_masse > 0.0 && n[1] > 0.5 {
            koerper[c.a].am_boden = true;
        }
    }
    // Warmstart: die Impulse des letzten Takts (vom Aufrufer in `impuls`/`reibimpuls` gelegt) gleich anwenden
    for c in kontakte.iter() {
        if c.impuls == 0.0 && c.reibimpuls == 0.0 {
            continue;
        }
        let (a, b) = (koerper[c.a], koerper[c.b]);
        let n = c.normale;
        let p = [c.impuls * n[0] - c.reibimpuls * n[1], c.impuls * n[1] + c.reibimpuls * n[0]];
        koerper[c.a].tempo = [a.tempo[0] - a.inv_masse * p[0], a.tempo[1] - a.inv_masse * p[1]];
        koerper[c.b].tempo = [b.tempo[0] + b.inv_masse * p[0], b.tempo[1] + b.inv_masse * p[1]];
    }
    // Impulse (aufsummiert, normal ≥ 0, Reibung ≤ μ · normal)
    for it in 0..ITERATIONEN {
        for nr in 0..m {
            let c = &mut kontakte[if it % 2 == 0 { nr } else { m - 1 - nr }];
            let (a, b) = (koerper[c.a], koerper[c.b]);
            let summe = a.inv_masse + b.inv_masse;
            let n = c.normale;
            let (mut va, mut vb) = (a.tempo, b.tempo);
            let vn = (vb[0] - va[0]) * n[0] + (vb[1] - va[1]) * n[1];
            let ziel = if -c.annaeherung > ABPRALL_AB { -(if a.abprall > b.abprall { a.abprall } else { b.abprall }) * c.annaeherung } else { 0.0 };
            let neu = c.impuls + (ziel - vn) / summe;
            let neu = if neu > 0.0 { neu } else { 0.0 };
            let j = neu - c.impuls;
            c.impuls = neu;
            va = [va[0] - a.inv_masse * j * n[0], va[1] - a.inv_masse * j * n[1]];
            vb = [vb[0] + b.inv_masse * j * n[0], vb[1] + b.inv_masse * j * n[1]];
            // Reibung entlang der Tangente (−n.y, n.x)
            let t = [-n[1], n[0]];
            let vt = (vb[0] - va[0]) * t[0] + (vb[1] - va[1]) * t[1];
            let grenze = wurzel(a.reibung * b.reibung) * c.impuls;
            let neu = c.reibimpuls - vt / summe;
            let neu = if neu > grenze { grenze } else if neu < -grenze { -grenze } else { neu };
            let jt = neu - c.reibimpuls;
            c.reibimpuls = neu;
            va = [va[0] - a.inv_masse * jt * t[0], va[1] - a.inv_masse * jt * t[1]];
            vb = [vb[0] + b.inv_masse * jt * t[0], vb[1] + b.inv_masse * jt * t[1]];
            koerper[c.a].tempo = va;
            koerper[c.b].tempo = vb;
        }
    }
    for kp in koerper.iter_mut() {
        kp.weg = if kp.beweglich { [kp.tempo[0] * DT, kp.tempo[1] * DT] } else { [0.0; 2] };
    }
    let vorher: Vec<[f64; 2]> = koerper.iter().map(|kp| kp.weg).collect();
    // Positionskorrektur: nur die Lage, das Tempo bleibt (keine Energie aus Überlappungen)
    for it in 0..ITERATIONEN {
        for nr in 0..m {
            let c = &kontakte[if it % 2 == 0 { nr } else { m - 1 - nr }];
            let (a, b) = (koerper[c.a], koerper[c.b]);
            let n = c.normale;
            let tiefe = c.tiefe - ((b.weg[0] - a.weg[0]) * n[0] + (b.weg[1] - a.weg[1]) * n[1]);
            if !(tiefe > SPIEL) {
                continue;
            }
            let k = (tiefe - SPIEL) * ANTEIL / (a.inv_masse + b.inv_masse);
            let (ka, kb) = (k * a.inv_masse, k * b.inv_masse);
            koerper[c.a].weg = [a.weg[0] - ka * n[0], a.weg[1] - ka * n[1]];
            koerper[c.b].weg = [b.weg[0] + kb * n[0], b.weg[1] + kb * n[1]];
        }
    }
    // Die Korrektur bremst je Achse das Tempo, das sie aufhebt (höchstens bis 0) – sie beschleunigt nie: ein Haufen, den die
    // Impulse nicht ganz halten, ruht so ohne Resttempo, und eine tiefe Überlappung schleudert nicht.
    for (kp, v0) in koerper.iter_mut().zip(&vorher) {
        if kp.inv_masse > 0.0 {
            for d in 0..2 {
                let k = (kp.weg[d] - v0[d]) / DT;
                let v = kp.tempo[d];
                if v > 0.0 && k < 0.0 {
                    kp.tempo[d] = if v + k > 0.0 { v + k } else { 0.0 };
                } else if v < 0.0 && k > 0.0 {
                    kp.tempo[d] = if v + k < 0.0 { v + k } else { 0.0 };
                }
            }
        }
    }
}

/// Verschiebt ein 2D-Teil um den Weltweg `(dx, dy)` (über die Eltern-Matrix in dessen Lage zurückgerechnet).
fn verschiebe(w: &mut Welt, r: usize, dx: f64, dy: f64) {
    if dx == 0.0 && dy == 0.0 {
        return;
    }
    let e = w.teile.eltern[r];
    let (lx, ly) = match w.zeile_opt(e).filter(|_| e != 0) {
        Some(pz) => {
            w.aktualisiere(pz);
            let p = w.teile.welt[pz];
            let det = p[0] * p[3] - p[2] * p[1];
            if det == 0.0 || !det.is_finite() {
                return;
            }
            ((p[3] * dx - p[2] * dy) / det, (p[0] * dy - p[1] * dx) / det)
        }
        None => (dx, dy),
    };
    let l = &mut w.teile.lage[r];
    l[lage::X] += lx;
    l[lage::Y] += ly;
    w.markiere(r);
}

/// Impulse desselben Paars aus dem letzten Takt (Liste `[Partner, normal, reib]…` des haltenden Körpers) in den Kontakt legen.
fn warmstart(liste: &[f64], partner: f64, c: &mut Kontakt) {
    let mut q = 0;
    while q + 3 <= liste.len() {
        if liste[q] == partner {
            c.impuls = liste[q + 1];
            c.reibimpuls = liste[q + 2];
            return;
        }
        q += 3;
    }
}

/// Eine feste Kachel unter der Hülle eines dynamischen Körpers.
struct Kachel {
    /// Index des Körpers
    koerper: usize,
    /// Schlüssel für den Warmstart
    schluessel: f64,
    r: Festes,
    offen: [bool; 4],
}

/// Feste Kacheln aller sichtbaren 2D-`Fliesen` (H-K10) unter den Hüllen der dynamischen Körper (Gruppe 1 in der Maske) in der
/// Reihenfolge (Körper-Teil-ID, Fliesen-Teil-ID, Zeile, Spalte). Warmstart-Schlüssel −(Fliesen-ID · 2²¹ + Kachelindex + 1) –
/// kollidiert nie mit einer Teil-ID. Ohne `Fliesen` (oder ohne feste Kacheln) leer.
fn feste_kacheln(w: &mut Welt, k: &[Kandidat], koerper: &[Koerper]) -> Vec<Kachel> {
    let mut aus = Vec::new();
    let Some(li) = w.art_index("Fliesen") else { return aus };
    if w.speicher[li].is_empty() {
        return aus;
    }
    let fl = core::mem::take(&mut w.speicher[li]);
    // Raster: (Teil, Welt-Matrix, kachel, spalten, zeilen, feste Nummern, Speicherzeile)
    let mut raster: Vec<(u32, [f64; 12], f64, i64, i64, Vec<u32>, usize)> = Vec::new();
    for z in 0..fl.len() {
        let teil = fl.teil[z];
        let Some(tz) = w.zeile_opt(teil).filter(|_| teil != 0) else { continue };
        w.aktualisiere(tz);
        if !w.teile.welt_sichtbar[tz] || w.teile.drei_d[tz] {
            continue;
        }
        let feste = fliesen::feste(&fl.puffer(fliesen::FEST)[z]);
        let kachel = fl.zahl(fliesen::KACHEL)[z];
        if feste.is_empty() || fl.puffer(fliesen::KARTE)[z].is_empty() || !(kachel > 0.0) {
            continue;
        }
        raster.push((teil, w.teile.welt[tz], kachel, fl.zahl(fliesen::SPALTEN)[z] as i64, fl.zahl(fliesen::ZEILEN)[z] as i64, feste, z));
    }
    raster.sort_unstable_by_key(|r| r.0);
    let mut reihe: Vec<(u32, usize)> = (0..k.len()).filter(|&i| koerper[i].inv_masse > 0.0 && k[i].maske & 1 != 0).map(|i| (k[i].teil, i)).collect();
    reihe.sort_unstable();
    for &(_, i) in &reihe {
        let (lo, hi) = match k[i].huelle {
            Huelle::Kreis(m, r) => ([m[0] - r, m[1] - r], [m[0] + r, m[1] + r]),
            Huelle::Rechteck(lo, hi) => (lo, hi),
            _ => continue,
        };
        for (teil, m, kachel, spalten, zeilen, feste, z) in &raster {
            let karte = &fl.puffer(fliesen::KARTE)[*z];
            let Some((c0, c1, r0, r1)) = fliesen::fenster(m, lo, hi, *kachel, *spalten, *zeilen) else { continue };
            for r in r0..=r1 {
                for c in c0..=c1 {
                    if !fliesen::ist_fest(karte, feste, *spalten, *zeilen, c, r) {
                        continue;
                    }
                    let Huelle::Rechteck(tlo, thi) = fliesen::kachel_huelle(m, *kachel, c, r) else { continue };
                    let offen = fliesen::offene_seiten(m, karte, feste, *spalten, *zeilen, c, r);
                    let schluessel = -(*teil as f64 * 2_097_152.0 + (r * *spalten + c) as f64 + 1.0);
                    aus.push(Kachel { koerper: i, schluessel, r: Festes { teil: *teil, lo: tlo, hi: thi }, offen });
                }
            }
        }
    }
    w.speicher[li] = fl;
    aus
}

fn takt(w: &mut Welt, s: &mut Speicher) {
    let n = s.len();
    if n == 0 {
        return;
    }
    // 1. Kräfte (die Lage bleibt noch)
    let mut dynamische = 0usize;
    {
        let (teile, [ar, ma, tx, ty, g, da, sx, sy, bo]) = s.zahlen_mut([ART_FELD, MASSE, TEMPO_X, TEMPO_Y, SCHWERKRAFT, DAEMPFUNG, STOSS_X, STOSS_Y, AM_BODEN]);
        for z in 0..n {
            // ruhendes Teil (H-K8): kein Kraftschritt, Stoß und amBoden bleiben stehen
            if ruht(w, teile[z]) {
                continue;
            }
            bo[z] = 0.0;
            let (stx, sty) = (sx[z], sy[z]);
            sx[z] = 0.0;
            sy[z] = 0.0;
            if teile[z] == 0 || ar[z] as u32 != art::DYNAMISCH {
                continue;
            }
            dynamische += 1;
            tx[z] += stx / ma[z];
            ty[z] += sty / ma[z] + g[z] * DT;
            if da[z] != 0.0 {
                let f = libm::pow(1.0 - da[z], DT);
                tx[z] *= f;
                ty[z] *= f;
            }
        }
    }
    // Warmstart-Speicher des letzten Takts herausnehmen (wird unten neu gefüllt)
    let mut alt = core::mem::replace(&mut s.spalten[KONTAKTE], Spalte::Puffer(Vec::new()));
    let Spalte::Puffer(cache) = &mut alt else { unreachable!("Wucht: Pufferspalte") };
    // 2. Kontakte: feste 2D-Fühler (Speicher des Fühlers kurz herausnehmen und immer zurücklegen)
    let mut koerper: Vec<Koerper> = Vec::new();
    let mut von_zeile: Vec<usize> = vec![usize::MAX; n];
    // je Körper: Wucht-Zeile (dynamisch) oder usize::MAX
    let mut zeile_von: Vec<usize> = Vec::new();
    // je Körper: Schlüssel für den Warmstart (Teil-ID des Fühlers; Kachel: negativ, siehe unten)
    let mut schluessel: Vec<f64> = Vec::new();
    if dynamische > 0 {
        if let (Some(fi), Some(wi)) = (w.art_index("Fuehler"), w.art_index("Wucht")) {
            let fs = core::mem::take(&mut w.speicher[fi]);
            let gesammelt = {
                let au = fs.zahl(fuehler::AUSLOESER);
                fuehler::sammle_wenn(w, &fs, |z| au[z] == 0.0)
            };
            w.speicher[fi] = fs;
            let mut k: Vec<Kandidat> = Vec::with_capacity(gesammelt.len());
            for &(_, c) in &gesammelt {
                if c.drei_d {
                    continue;
                }
                let tz = w.zeile_opt(c.teil).expect("Kandidat lebt");
                let kp = match w.komp_zeile(tz, wi) {
                    None => {
                        zeile_von.push(usize::MAX);
                        Koerper::FEST
                    }
                    Some(z) => {
                        let a = s.zahl(ART_FELD)[z] as u32;
                        von_zeile[z] = koerper.len();
                        zeile_von.push(if a == art::DYNAMISCH { z } else { usize::MAX });
                        Koerper {
                            inv_masse: if a == art::DYNAMISCH { 1.0 / s.zahl(MASSE)[z] } else { 0.0 },
                            tempo: if a == art::FEST { [0.0; 2] } else { [s.zahl(TEMPO_X)[z], s.zahl(TEMPO_Y)[z]] },
                            weg: [0.0; 2],
                            abprall: s.zahl(ABPRALL)[z],
                            reibung: s.zahl(REIBUNG)[z],
                            beweglich: a != art::FEST,
                            am_boden: false,
                        }
                    }
                };
                k.push(c);
                koerper.push(kp);
                schluessel.push(c.teil as f64);
            }
            let mut kontakte: Vec<Kontakt> = Vec::new();
            let paare = fuehler::breitphase(&k);
            let kacheln = feste_kacheln(w, &k, &koerper);
            // feste Rechtecke unter jedem dynamischen Rechteck: an den Fugen zwischen ihnen gibt es keine Seitenkontakte
            let mut feste: Vec<Vec<Festes>> = vec![Vec::new(); k.len()];
            let fest = |kp: &Koerper| kp.inv_masse == 0.0 && !kp.beweglich;
            for &(i, j) in &paare {
                for (d, f) in [(i, j), (j, i)] {
                    if let (true, true, Huelle::Rechteck(..), Huelle::Rechteck(lo, hi)) = (koerper[d].inv_masse > 0.0, fest(&koerper[f]), k[d].huelle, k[f].huelle) {
                        feste[d].push(Festes { teil: k[f].teil, lo, hi });
                    }
                }
            }
            for t in &kacheln {
                if let Huelle::Rechteck(..) = k[t.koerper].huelle {
                    feste[t.koerper].push(t.r);
                }
            }
            for (i, j) in paare {
                if koerper[i].inv_masse + koerper[j].inv_masse > 0.0 {
                    let treffer = match (k[i].huelle, k[j].huelle) {
                        (Huelle::Rechteck(b0, b1), Huelle::Rechteck(lo, hi)) if fest(&koerper[j]) => {
                            kontakt_fest(&Festes { teil: k[j].teil, lo, hi }, b0, b1, &feste[i]).map(|(n, t)| ([-n[0], -n[1]], t))
                        }
                        (Huelle::Rechteck(lo, hi), Huelle::Rechteck(b0, b1)) if fest(&koerper[i]) => kontakt_fest(&Festes { teil: k[i].teil, lo, hi }, b0, b1, &feste[j]),
                        (a, b) => kontakt(&a, &b),
                    };
                    if let Some((normale, tiefe)) = treffer {
                        let mut c = Kontakt::neu(i, j, normale, tiefe);
                        // Warmstart: beim dynamischen Körper mit der kleineren ID nach dem Partner suchen
                        let (halter, partner) = if zeile_von[i] != usize::MAX { (zeile_von[i], schluessel[j]) } else { (zeile_von[j], schluessel[i]) };
                        warmstart(&cache[halter], partner, &mut c);
                        kontakte.push(c);
                    }
                }
            }
            // feste Kacheln (H-K10): je Kontakt ein eigener fester Körper (Kachel = `a`, Körper = `b`), hinten angehängt
            for t in &kacheln {
                let i = t.koerper;
                let mut offen = t.offen;
                if let Huelle::Rechteck(b0, b1) = k[i].huelle {
                    let zu = verdeckt(&t.r, b0, b1, &feste[i]);
                    for s in 0..4 {
                        offen[s] = offen[s] && !zu[s];
                    }
                }
                let Some((normale, tiefe)) = kachel_kontakt(t.r.lo, t.r.hi, offen, &k[i].huelle) else { continue };
                let a = koerper.len();
                koerper.push(Koerper::FEST);
                zeile_von.push(usize::MAX);
                schluessel.push(t.schluessel);
                let mut c = Kontakt::neu(a, i, normale, tiefe);
                warmstart(&cache[zeile_von[i]], t.schluessel, &mut c);
                kontakte.push(c);
            }
            // 3. Lösen (ohne Kontakte bewegt Schritt 4 alle mit tempo · dt)
            for liste in cache.iter_mut() {
                liste.clear();
            }
            if kontakte.is_empty() {
                von_zeile.iter_mut().for_each(|v| *v = usize::MAX);
            } else {
                loese(&mut koerper, &mut kontakte);
                for c in &kontakte {
                    if c.impuls > 0.0 {
                        let (halter, partner) = if zeile_von[c.a] != usize::MAX { (zeile_von[c.a], schluessel[c.b]) } else { (zeile_von[c.b], schluessel[c.a]) };
                        cache[halter].extend_from_slice(&[partner, c.impuls, c.reibimpuls]);
                    }
                }
            }
        }
    }
    if dynamische == 0 {
        for liste in cache.iter_mut() {
            liste.clear();
        }
    }
    s.spalten[KONTAKTE] = alt;
    // 4. Zurückschreiben und bewegen (in Speicher-Reihenfolge)
    for z in 0..n {
        let teil = s.teil[z];
        if teil == 0 || s.zahl(ART_FELD)[z] as u32 == art::FEST {
            continue;
        }
        let Some(r) = wach(w, teil) else { continue };
        let (dx, dy) = match von_zeile[z] {
            usize::MAX => (s.zahl(TEMPO_X)[z] * DT, s.zahl(TEMPO_Y)[z] * DT),
            i => {
                let kp = koerper[i];
                if kp.inv_masse > 0.0 {
                    s.zahl_mut(TEMPO_X)[z] = kp.tempo[0];
                    s.zahl_mut(TEMPO_Y)[z] = kp.tempo[1];
                }
                if kp.am_boden {
                    s.zahl_mut(AM_BODEN)[z] = 1.0;
                }
                (kp.weg[0], kp.weg[1])
            }
        };
        verschiebe(w, r, dx, dy);
    }
}
