//! `Bild` (2D): ein Bildchen, pixelscharf oder `glatt`, mit Tönung und Spiegelung. Mitte = Lage des Teils.
//! `ausschnitt` zeigt nur ein Rechteck des Bildchens. Mit `maske` (K-222) ist sichtbar, wo ihre Helligkeit unter `stand` liegt, über
//! die Breite `saum` weich: Deckkraft · weiche Stufe von (stand · (1 + saum) − Helligkeit) / saum. `stand` 0 zeigt nichts, 1 alles.
//! `tusche` zeichnet nur, was dunkler ist als dieser Wert, entfärbt und zum Hellen hin durchsichtig.

use super::*;
use crate::paket::{flach_art, Zusatz2};
use crate::ressourcen::Bildchen;
use crate::schema::{Genus, Feld, Raum, Schema};

pub const BILDCHEN: usize = 0;
pub const GROESSE: usize = 1;
pub const FARBE: usize = 2;
pub const SPIEGELN: usize = 3;
pub const AUSSCHNITT: usize = 4;
pub const GLATT: usize = 5;
pub const MASKE: usize = 6;
pub const MASKE_AUSSCHNITT: usize = 7;
pub const STAND: usize = 8;
pub const SAUM: usize = 9;
pub const TUSCHE: usize = 10;

pub static ART: Art = Art {
    schema: Schema {
        name: "Bild", genus: Genus::N,
        raum: Raum::Zwei,
        braucht: &[],
        felder: &[
            Feld::bildchen("bildchen"),
            Feld::zahl("groesse", 1.0).min(0.0),
            Feld::farbe("farbe", "weiss"),
            Feld::diavolo("spiegeln", false),
            // K-222
            Feld::zahl_liste("ausschnitt").min(0.0).nachtrag(),
            Feld::diavolo("glatt", false).nachtrag(),
            Feld::bildchen("maske").nachtrag(),
            Feld::zahl_liste("maskeAusschnitt").min(0.0).nachtrag(),
            Feld::zahl("stand", 1.0).bereich(0.0, 1.0).nachtrag(),
            Feld::zahl("saum", 0.0).bereich(0.0, 1.0).nachtrag(),
            Feld::zahl("tusche", 0.0).bereich(0.0, 1.0).nachtrag(),
        ],
    },
    bild: Some(bild),
    huelle: Some(huelle),
    ..Art::LEER
};

/// `[x, y, breite, hoehe]` in Pixeln des Bildchens (auf 1/256 genau), auf das Bildchen begrenzt → Kanten links, oben, rechts, unten in
/// 1/256 Pixeln; leer = ganzes Bildchen. `None` = nichts zu sehen (andere Länge als 4, leere oder ganz außerhalb liegende Fläche).
fn kanten(a: &[f64], bi: &Bildchen) -> Option<[u32; 4]> {
    let (b, h) = (bi.breite * 256, bi.hoehe * 256);
    if a.is_empty() {
        return Some([0, 0, b, h]);
    }
    let &[x, y, br, ho] = a else { return None };
    let fest = |v: f64, max: u32| if v * 256.0 >= max as f64 { max } else { (v * 256.0 + 0.5) as u32 };
    let k = [fest(x, b), fest(y, h), fest(x + br, b), fest(y + ho, h)];
    (k[2] > k[0] && k[3] > k[1]).then_some(k)
}

/// Kanten in der Seite: ganze Pixel und Bruchteile
fn uv(bi: &Bildchen, k: [u32; 4]) -> ([u16; 4], [u8; 4]) {
    let o = [bi.x, bi.y, bi.x, bi.y];
    let mut r = ([0u16; 4], [0u8; 4]);
    for i in 0..4 {
        r.0[i] = (o[i] + (k[i] >> 8)) as u16;
        r.1[i] = k[i] as u8;
    }
    r
}

/// Halbe Größe im Spielfeld
fn halb(k: [u32; 4], groesse: f64) -> [f64; 2] {
    [(k[2] - k[0]) as f64 / 512.0 * groesse, (k[3] - k[1]) as f64 / 512.0 * groesse]
}

fn bild(w: &Welt, s: &Speicher, b: &mut Bildbau) {
    let (bc, gr, fa, sp) = (s.zahl(BILDCHEN), s.zahl(GROESSE), s.farbe(FARBE), s.zahl(SPIEGELN));
    let (gl, ma, st, sa, tu) = (s.zahl(GLATT), s.zahl(MASKE), s.zahl(STAND), s.zahl(SAUM), s.zahl(TUSCHE));
    for z in 0..s.len() {
        let Some(tz) = sichtbar(w, s.teil[z]) else { continue };
        let Some(bi) = w.ressourcen.bildchen(bc[z] as u32) else { continue };
        let Some(k) = kanten(&s.puffer(AUSSCHNITT)[z], bi) else { continue };
        let (ecken, rest) = uv(bi, k);
        let mut zusatz = Zusatz2 { glatt: gl[z] != 0.0, tusche: tu[z], maske: None, rest };
        let mut p = [0.0, 0.0];
        // ab `stand` 1 ist alles zu sehen: ohne Maske zeichnen
        if let Some(mb) = w.ressourcen.bildchen(ma[z] as u32).filter(|_| st[z] < 1.0) {
            let Some(mk) = kanten(&s.puffer(MASKE_AUSSCHNITT)[z], mb).filter(|_| st[z] > 0.0) else { continue };
            let (e, r) = uv(mb, mk);
            zusatz.maske = Some((mb.seite, e, r));
            p = [st[z], sa[z]];
        }
        let mut m = w.teile.welt[tz];
        if sp[z] != 0.0 {
            m[0] = -m[0];
            m[1] = -m[1];
        }
        let vorher = b.flach_anzahl();
        b.flach(w.teile.ebene[tz], s.teil[z], &m, [0.0, 0.0], halb(k, gr[z]), flach_art::BILD, fa[z], p, ecken, bi.seite);
        b.flach_zusatz(vorher, &zusatz);
    }
}

fn huelle(w: &Welt, s: &Speicher, kz: usize, tz: usize) -> Option<Huelle> {
    let bi = w.ressourcen.bildchen(s.zahl(BILDCHEN)[kz] as u32)?;
    let k = kanten(&s.puffer(AUSSCHNITT)[kz], bi)?;
    Some(rechteck_huelle(&w.teile.welt[tz], [0.0, 0.0], halb(k, s.zahl(GROESSE)[kz])))
}
