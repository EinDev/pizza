//! `Peilung` (3D, H-K29): Wo im Spielfeld liegt dieses Teil? Wie Unity `Camera.WorldToScreenPoint`, als **berechnete Lesefelder**
//! (HERD.md §13.1 Regel 6, wie [`strahl`]): die Weltlage des Teils durch die aktive Kamera ([`strahl::ansicht`]) auf das Spielfeld,
//! für Schilder und Sprechblasen aus 2D-Teilen über 3D-Teilen. Umkehrung von `Strahl.ausMaus`; nie in den Spalten, also nicht im
//! Szenen-Hash.
//!
//! `bildX`/`bildY` in Spielfeld-Koordinaten (auch außerhalb des Bildes), `tiefe` = Abstand von der Kamera entlang ihrer
//! Blickrichtung, `imBild` = vor der Kamera und im Spielfeld (verdeckt zählt mit, `nah`/`fern` nicht). Hinter der Kamera sind
//! `bildX`/`bildY` 0; lose oder ruhende Peilung: alles 0 bzw. nein.

use super::*;
use crate::kollision3d;
use crate::schema::{Feld, Genus, Raum, Schema};

pub const BILD_X: usize = 0;
pub const BILD_Y: usize = 1;
pub const TIEFE: usize = 2;
pub const IM_BILD: usize = 3;

pub static ART: Art = Art {
    schema: Schema {
        name: "Peilung",
        genus: Genus::F,
        raum: Raum::Drei,
        braucht: &[],
        felder: &[
            Feld::zahl("bildX", 0.0).lesen(),
            Feld::zahl("bildY", 0.0).lesen(),
            Feld::zahl("tiefe", 0.0).lesen(),
            Feld::diavolo("imBild", false).lesen(),
        ],
    },
    lies: Some(lies),
    ..Art::LEER
};

fn lies(w: &mut Welt, a: usize, z: usize, feld: usize) -> Option<f64> {
    if feld > IM_BILD {
        return None;
    }
    let (x, y, tiefe) = peile(w, a, z).unwrap_or_default();
    Some(match feld {
        BILD_X => x,
        BILD_Y => y,
        TIEFE => tiefe,
        _ => (tiefe > 0.0 && x >= 0.0 && y >= 0.0 && x <= w.breite as f64 && y <= w.hoehe as f64) as u32 as f64,
    })
}

/// Punkt im Spielfeld und Tiefe des Teils der Speicherzeile `z`.
fn peile(w: &mut Welt, a: usize, z: usize) -> Option<(f64, f64, f64)> {
    let tz = wach(w, w.speicher[a].teil[z])?;
    w.aktualisiere(tz);
    let m = w.teile.welt[tz];
    let s = strahl::ansicht(w)?;
    let d = [m[3] - s.auge[0], m[7] - s.auge[1], m[11] - s.auge[2]];
    let tiefe = kollision3d::punkt(d, s.vorn);
    let (b, h) = (w.breite as f64, w.hoehe as f64);
    let x = (kollision3d::punkt(d, s.rechts) / (tiefe * s.weite_x) + 1.0) * 0.5 * b;
    let y = (1.0 - kollision3d::punkt(d, s.hoch) / (tiefe * s.weite_y)) * 0.5 * h;
    match tiefe > 0.0 && x.is_finite() && y.is_finite() {
        true => Some((x, y, tiefe)),
        false if tiefe.is_finite() => Some((0.0, 0.0, tiefe)),
        false => None,
    }
}
