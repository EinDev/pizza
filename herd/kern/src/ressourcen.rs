//! Ressourcen (SPEC §18.5): Formen → Netze, Bildchen → RGBA in einem Atlas (Seiten 2048 × 2048, Regal-Packer).
//! IDs ab 1, gemeinsam für Formen und Bildchen, nie wiederverwendet.

use alloc::vec::Vec;

use herd_teigling::scheiben::{Fertig, Scheiben};

use crate::formen::Netz;

/// Kantenlänge einer Atlas-Seite in Pixeln.
pub const SEITE: u32 = 2048;
/// Größtes Bildchen (Pixel je Kante).
pub const MAX_BILDCHEN: u32 = 256;

#[derive(Clone, Debug)]
pub struct Bildchen {
    pub breite: u32,
    pub hoehe: u32,
    pub rgba: Vec<u8>,
    pub seite: u32,
    pub x: u32,
    pub y: u32,
    /// Hat durchsichtige oder halbdurchsichtige Pixel.
    pub durchsichtig: bool,
    /// Eigene Textur aus einem Teigling (`bildchen_teigling`, PROJEKTE PD1): nicht im Atlas, `seite` = `TEXTUR_MARKE | id`,
    /// `x = y = 0`, `rgba` = Stufe 0. `None` = Atlas-Bildchen.
    pub textur: Option<Textur>,
}

/// Mip-Kette einer eigenen Textur (ab Stufe 1; Stufe 0 steht in `Bildchen::rgba`).
#[derive(Clone, Debug)]
pub struct Textur {
    /// Pixelformat aus dem Teigling (0 = RGBA8)
    pub format: u8,
    pub weitere: Vec<Vec<u8>>,
}

/// Bytes einer Textur `b × h` RGBA8 mit allen Stufen
pub fn textur_bytes(b: u32, h: u32) -> usize {
    (0..crate::teigling::stufen_anzahl(b, h)).map(|i| ((b >> i).max(1) * (h >> i).max(1) * 4) as usize).sum()
}

impl Bildchen {
    /// Bytes aller Stufen
    pub fn bytes(&self) -> usize {
        self.stufen().map(|s| s.len()).sum()
    }
    /// Alle Stufen ab 0
    pub fn stufen(&self) -> impl Iterator<Item = &Vec<u8>> {
        core::iter::once(&self.rgba).chain(self.textur.iter().flat_map(|t| t.weitere.iter()))
    }
}

/// Markiert in `Bildchen::seite` eine eigene Textur (Bits 0–23 = Textur-ID = Ressourcen-ID). Die Komponenten reichen `seite`
/// unverändert weiter; das Bildpaket macht daraus `flach_art::TEXTURBILD` (2D) bzw. `INST3D.textur` Bit 17 (3D).
pub const TEXTUR_MARKE: u32 = 1 << 31;

#[derive(Clone, Debug)]
pub enum Ressource {
    Form(Netz),
    Bildchen(Bildchen),
    /// Freigegeben (`bildchen.entlade()`, `modell.entlade()`, K-219): nur noch die Größe eines Bildchens; die ID bleibt belegt und
    /// zeichnet nichts
    Entladen(Option<(u32, u32)>),
    /// Wird nebenbei gebacken (K-223): Größe steht fest, gezeichnet wird nichts
    Backt(u32, u32),
    /// Gebacken, aber noch nicht ganz auf dem Weg zur Glut: so viele Bytes (über alle Stufen) darf das Paket schon tragen
    Unterwegs(Bildchen, usize),
}

impl Ressource {
    /// Größe der Daten im Bildpaket (ohne Köpfe, für die Platzreservierung)
    pub fn bytes(&self) -> usize {
        match self {
            Ressource::Form(n) => n.ecken.len() + n.indizes.len(),
            Ressource::Bildchen(b) => b.rgba.len() + b.textur.as_ref().map_or(0, |t| t.weitere.iter().map(|s| s.len() + 4).sum()),
            Ressource::Entladen(_) | Ressource::Backt(..) | Ressource::Unterwegs(..) => 0,
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct Regal {
    seite: u32,
    y: u32,
    h: u32,
    x: u32,
}

#[derive(Clone, Debug, Default)]
pub struct Ressourcen {
    pub liste: Vec<Ressource>,
    regale: Vec<Regal>,
    /// nächste freie y-Zeile je Seite
    seiten_y: Vec<u32>,
    /// laufender Hash über alle Ressourcen-Definitionen (für den Szenen-Hash)
    pub hash: crate::hash::Fnv,
    /// Hüllen-Bäume der Netze für die 3D-Kollision (H-K17), nach ID, beim ersten Kontakt gebaut – nicht im Hash
    pub baeume: crate::kollision3d::Baeume,
    /// Modelle (H-K16): eigene IDs 1 … (getrennt von Formen und Bildchen; ihre Netze und Bilder stehen in `liste`)
    pub modelle: Vec<crate::modell::Modell>,
    /// Texturen aus Modellen: (SHA-256 der Bildquelle, Breite, Höhe) → Bildchen-ID – gleiche Bilder mehrerer Modelle einmal
    pub modell_bilder: Vec<(([u8; 32], u32, u32), u32)>,
    /// Netze mit Haut (H-K23b), aufsteigend nach Form-ID – leer, solange kein gehäutetes Modell geladen ist
    pub haut_netze: Vec<HautNetz>,
    /// Streu-Punkte (H-K27): eigene IDs 1 … (getrennt von Formen und Bildchen), je `Streu` eine; ein Neubau überschreibt seine
    /// eigene (nicht geteilte) Ressource mit höherem `stand`
    pub streu: Vec<StreuDaten>,
    /// Freigegebene Ressourcen in der Reihenfolge der Freigabe (Abschnitt `ENTLADEN`, K-219)
    pub entladen: Vec<u32>,
    /// Alle nebenbei geladenen Bildchen (K-223); sie reisen in Stücken und zählen nicht zu den Deltas der Reihe nach
    pub nebenbei: Vec<u32>,
    /// Was davon noch zu backen ist, in Ladereihenfolge
    pub ofen: Vec<(u32, Scheiben)>,
    /// Bildchen, die sich erst beim Backen als unlesbar zeigten
    pub misslungen: Vec<u32>,
}

/// Arbeit am Ofen je Takt (Proben, `herd_teigling::scheiben`): am PC rund eine Millisekunde
pub const ARBEIT_JE_TAKT: usize = 250_000;
/// Höchstens so viele Bytes eines nebenbei geladenen Bildchens gehen je Takt zur Glut
pub const BYTES_JE_TAKT: usize = 512 << 10;
/// So viel dürfen alle zugleich geladenen Bilder belegen, mit Mipmaps (SPEC §18.5)
pub const MAX_GELADEN: usize = 64 << 20;

/// Instanzen einer `Streu` (H-K27): `anzahl` Instanzen als INST3D (72 B), dahinter ZUSATZ3D (16 B) und KARTEN3D (16 B) je
/// Instanz – nach Zellen von 8 × 8 Einheiten geordnet (zeilenweise in der Fläche der Streu), in jeder Zelle in Ziehreihenfolge
/// (ein Anfangsstück einer Zelle ist eine zufällige Auswahl: Ausdünnung).
#[derive(Clone, Debug, Default)]
pub struct StreuDaten {
    /// Teil-ID der Streu, die die Ressource angelegt hat (nur sie überschreibt)
    pub besitzer: u32,
    /// Stand 1 … (je Neubau + 1; das Paket sendet bei neuem Stand erneut)
    pub stand: u32,
    pub anzahl: u32,
    /// Zug-Merkmale der Instanzen (`zug::EINSEITIG` bei Karten ohne `beidseitig`)
    pub merkmale: u32,
    pub daten: Vec<u8>,
    pub zellen: Vec<StreuZelle>,
}

/// Eine Zelle der Streu: Instanzen `erste … erste + anzahl`, Hülle in Welt (Lagen + Netz-Kasten × größter Maßstab).
#[derive(Clone, Copy, Debug, Default)]
pub struct StreuZelle {
    /// Nummer der Zelle (Zeile · Spalten + Spalte); leere Zellen fehlen
    pub nummer: u32,
    pub erste: u32,
    pub anzahl: u32,
    pub min: [f64; 3],
    pub max: [f64; 3],
}

/// Ein Netz mit Haut (H-K23b): Form-ID, Modell (Index), Netz im Modell, höchster benutzter Gelenk-Index + 1 (Gewicht > 0).
#[derive(Clone, Copy, Debug)]
pub struct HautNetz {
    pub form: u32,
    pub modell: u32,
    pub netz: u32,
    pub gelenke: u32,
}

impl Ressourcen {
    pub fn get(&self, id: u32) -> Option<&Ressource> {
        if id == 0 {
            None
        } else {
            self.liste.get(id as usize - 1)
        }
    }
    pub fn netz(&self, id: u32) -> Option<&Netz> {
        match self.get(id) {
            Some(Ressource::Form(n)) => Some(n),
            _ => None,
        }
    }
    pub fn bildchen(&self, id: u32) -> Option<&Bildchen> {
        match self.get(id) {
            Some(Ressource::Bildchen(b)) => Some(b),
            _ => None,
        }
    }
    /// Haut des Netzes `form` (H-K23b), wenn es eine hat.
    pub fn haut_netz(&self, form: u32) -> Option<&HautNetz> {
        if self.haut_netze.is_empty() {
            return None;
        }
        self.haut_netze.binary_search_by_key(&form, |h| h.form).ok().map(|i| &self.haut_netze[i])
    }
    pub fn seiten(&self) -> u32 {
        self.seiten_y.len() as u32
    }

    pub fn form(&mut self, n: Netz) -> u32 {
        self.hash.u8(1);
        self.hash.bytes(&n.ecken);
        self.hash.bytes(&n.indizes);
        self.liste.push(Ressource::Form(n));
        self.liste.len() as u32
    }

    /// Platz im Atlas suchen (Regale; 1 Pixel Abstand).
    fn platz(&mut self, b: u32, h: u32) -> (u32, u32, u32) {
        let (pb, ph) = (b + 1, h + 1);
        for r in self.regale.iter_mut() {
            if r.h >= ph && r.h <= ph + ph / 2 + 2 && r.x + pb <= SEITE {
                let x = r.x;
                r.x += pb;
                return (r.seite, x, r.y);
            }
        }
        let mut s = self.seiten_y.len() as u32;
        if s == 0 || self.seiten_y[s as usize - 1] + ph > SEITE {
            self.seiten_y.push(1);
            s += 1;
        }
        let seite = s - 1;
        let y = self.seiten_y[seite as usize];
        self.seiten_y[seite as usize] = y + ph;
        self.regale.push(Regal { seite, y, h: ph, x: 1 + pb });
        (seite, 1, y)
    }

    /// Daten einer Form oder eines Bildchens freigeben (K-219). Schon frei → nichts. Der Platz im Atlas bleibt belegt.
    pub fn entlade(&mut self, id: u32) {
        let Some(r) = (id as usize).checked_sub(1).and_then(|i| self.liste.get_mut(i)) else { return };
        *r = match r {
            Ressource::Form(_) => Ressource::Entladen(None),
            Ressource::Bildchen(b) | Ressource::Unterwegs(b, _) => Ressource::Entladen(Some((b.breite, b.hoehe))),
            Ressource::Backt(b, h) => Ressource::Entladen(Some((*b, *h))),
            Ressource::Entladen(_) => return,
        };
        self.entladen.push(id);
        self.ofen.retain(|x| x.0 != id);
        if let Some(b) = self.baeume.get_mut(id as usize - 1) {
            *b = None;
        }
        self.modell_bilder.retain(|x| x.1 != id);
        self.hash.u8(5);
        self.hash.u32(id);
    }

    /// Netze, Haut und Bilder des Modells mit Index `i` freigeben; Bilder, die ein anderes geladenes Modell noch braucht, bleiben.
    pub fn entlade_modell(&mut self, i: usize) {
        let m = &mut self.modelle[i];
        if core::mem::replace(&mut m.entladen, true) {
            return;
        }
        for h in m.netz_haut.iter_mut() {
            *h = None;
        }
        let netze = m.netze.clone();
        let bilder: Vec<u32> = m.bilder.iter().flatten().copied().collect();
        for id in netze {
            self.entlade(id);
        }
        for id in bilder {
            if !self.modelle.iter().any(|m| !m.entladen && m.bilder.contains(&Some(id))) {
                self.entlade(id);
            }
        }
    }

    /// Bytes aller zugleich geladenen eigenen Texturen, mit Mipmaps und denen, die noch backen
    pub fn geladen(&self) -> usize {
        self.liste
            .iter()
            .map(|r| match r {
                Ressource::Bildchen(b) | Ressource::Unterwegs(b, _) if b.textur.is_some() => b.bytes(),
                Ressource::Backt(b, h) => textur_bytes(*b, *h),
                _ => 0,
            })
            .sum()
    }

    /// Bildchen nebenbei backen: ID sofort, das Bild einige Takte später. Der Hash nimmt hier die Datei auf und nicht erst das
    /// Bild: Es folgt eindeutig aus ihr, und 10 MiB Bildpunkte in einem Takt zu hashen wäre selbst ein Ruckler.
    pub fn backe_nebenbei(&mut self, q: &[u8], s: Scheiben) -> u32 {
        let (b, h) = s.groesse();
        self.liste.push(Ressource::Backt(b, h));
        let id = self.liste.len() as u32;
        self.hash.u8(6);
        self.hash.u32(b);
        self.hash.u32(h);
        self.hash.bytes(q);
        self.nebenbei.push(id);
        self.ofen.push((id, s));
        id
    }

    /// Fertig gebackenes Bild als eigene Textur unter `id`
    fn textur(id: u32, f: Fertig) -> Bildchen {
        let Fertig { breite, hoehe, flags, stufen } = f;
        let mut stufen = stufen.into_iter();
        let rgba = stufen.next().unwrap_or_default();
        let durchsichtig = flags & crate::teigling::FLAG_DURCHSICHTIG != 0;
        let textur = Some(Textur { format: crate::teigling::FORMAT_RGBA8, weitere: stufen.collect() });
        Bildchen { breite, hoehe, rgba, seite: TEXTUR_MARKE | id, x: 0, y: 0, durchsichtig, textur }
    }

    fn fertig_gebacken(&mut self, id: u32) {
        self.hash.u8(7);
        self.hash.u32(id);
    }

    /// Am Stück gebackenes Bild; der Hash deckt alle Stufen ab, wie bei einem Teigling
    pub fn gebacken_neu(&mut self, f: Fertig) -> u32 {
        let id = self.liste.len() as u32 + 1;
        self.hash.u8(3);
        self.hash.u32(f.breite);
        self.hash.u32(f.hoehe);
        self.hash.u8(crate::teigling::FORMAT_RGBA8);
        self.hash.u32(f.stufen.len() as u32);
        for s in &f.stufen {
            self.hash.bytes(s);
        }
        let b = Self::textur(id, f);
        self.liste.push(Ressource::Bildchen(b));
        id
    }

    /// Ein nebenbei geladenes Bild sofort fertig machen; der Rest geht mit dem nächsten Bildpaket am Stück zur Glut
    pub fn backe_jetzt(&mut self, id: u32) {
        if let Some(i) = self.ofen.iter().position(|x| x.0 == id) {
            let (_, mut s) = self.ofen.remove(i);
            loop {
                match s.schritt(usize::MAX) {
                    Ok(false) => {}
                    Ok(true) => break,
                    Err(_) => {
                        self.misslungen.push(id);
                        self.entlade(id);
                        return;
                    }
                }
            }
            self.fertig_gebacken(id);
            let b = Self::textur(id, s.ergebnis());
            self.liste[id as usize - 1] = Ressource::Bildchen(b);
            return;
        }
        let Some(r) = (id as usize).checked_sub(1).and_then(|i| self.liste.get_mut(i)) else { return };
        if matches!(r, Ressource::Unterwegs(..)) {
            let Ressource::Unterwegs(b, _) = core::mem::replace(r, Ressource::Entladen(None)) else { return };
            *r = Ressource::Bildchen(b);
        }
    }

    /// Je Takt: ein Stück backen und ein Stück fertiger Bilder für das Bildpaket freigeben (K-223). Zählt nur Takte und Arbeit, keine
    /// Uhr – überall gleich.
    pub fn ofen_takt(&mut self) {
        let mut frei = BYTES_JE_TAKT;
        for i in 0..self.nebenbei.len() {
            let r = &mut self.liste[self.nebenbei[i] as usize - 1];
            let Ressource::Unterwegs(b, schon) = r else { continue };
            let n = (b.bytes() - *schon).min(frei);
            *schon += n;
            frei -= n;
            if *schon == b.bytes() {
                let Ressource::Unterwegs(b, _) = core::mem::replace(r, Ressource::Entladen(None)) else { continue };
                *r = Ressource::Bildchen(b);
            }
        }
        let Some((id, s)) = self.ofen.first_mut() else { return };
        let id = *id;
        match s.schritt(ARBEIT_JE_TAKT) {
            Ok(false) => {}
            Ok(true) => {
                let (_, s) = self.ofen.remove(0);
                self.fertig_gebacken(id);
                let b = Self::textur(id, s.ergebnis());
                self.liste[id as usize - 1] = Ressource::Unterwegs(b, 0);
            }
            Err(_) => {
                self.misslungen.push(id);
                self.entlade(id);
            }
        }
    }

    pub fn bildchen_neu(&mut self, breite: u32, hoehe: u32, rgba: Vec<u8>) -> u32 {
        let (seite, x, y) = self.platz(breite, hoehe);
        let durchsichtig = rgba.chunks_exact(4).any(|p| p[3] != 255);
        self.hash.u8(2);
        self.hash.u32(breite);
        self.hash.u32(hoehe);
        self.hash.bytes(&rgba);
        self.liste.push(Ressource::Bildchen(Bildchen { breite, hoehe, rgba, seite, x, y, durchsichtig, textur: None }));
        self.liste.len() as u32
    }

    /// Bildchen aus einem geprüften Teigling: eigene Textur mit Mip-Kette (nicht im Atlas). Der Hash deckt alle Stufen ab.
    pub fn teigling_neu(&mut self, t: crate::teigling::Geprueft) -> u32 {
        let id = self.liste.len() as u32 + 1;
        self.hash.u8(3);
        self.hash.u32(t.breite);
        self.hash.u32(t.hoehe);
        self.hash.u8(t.format);
        self.hash.u32(t.stufen.len() as u32);
        for s in &t.stufen {
            self.hash.bytes(s);
        }
        let mut stufen = t.stufen.into_iter();
        let rgba = stufen.next().unwrap_or_default();
        let durchsichtig = t.flags & crate::teigling::FLAG_DURCHSICHTIG != 0;
        let textur = Some(Textur { format: t.format, weitere: stufen.collect() });
        self.liste.push(Ressource::Bildchen(Bildchen { breite: t.breite, hoehe: t.hoehe, rgba, seite: TEXTUR_MARKE | id, x: 0, y: 0, durchsichtig, textur }));
        id
    }
}
