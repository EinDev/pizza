//! Vorbacken in Scheiben (K-223): Der Kern dekodiert ein Bild erst beim Laden, auf Wunsch verteilt über viele Takte. Ergebnis Byte für
//! Byte wie [`crate::vorbacken`]. PNG entpackt am Stück (Inflate), danach geht es zeilenweise weiter; JPEG von Anfang an.

use alloc::vec;
use alloc::vec::Vec;

use crate::{jpeg, mip, png, stufen_anzahl, Fehler, FLAG_DURCHSICHTIG, FLAG_JPEG, MAX_QUELLE};

/// Fertiges Bild: Flags wie im Teigling-Kopf, Stufen ab 0
#[derive(Clone)]
pub struct Fertig {
    pub breite: u32,
    pub hoehe: u32,
    pub flags: u32,
    pub stufen: Vec<Vec<u8>>,
}

#[derive(Clone)]
enum Quelle {
    Png(Vec<u8>),
    Jpeg(jpeg::Lauf),
    Keine,
}

#[derive(Clone)]
pub struct Scheiben {
    quelle: Quelle,
    fertig: Fertig,
    /// nächste Zeile der letzten, noch unfertigen Stufe
    zeile: u32,
}

impl core::fmt::Debug for Scheiben {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        write!(f, "Scheiben({} × {}, {} Stufen)", self.fertig.breite, self.fertig.hoehe, self.fertig.stufen.len())
    }
}

impl Scheiben {
    /// Prüft den Kopf; Fehler wie [`crate::vorbacken`], soweit sie schon hier zu sehen sind (bei PNG die übrigen in `schritt`).
    pub fn neu(q: Vec<u8>) -> Result<Scheiben, Fehler> {
        if q.len() > MAX_QUELLE {
            return Err(Fehler::KeinBild);
        }
        let (quelle, (breite, hoehe), flags) = if png::ist_png(&q) {
            // den Fehler, den auch das ganze Dekodieren nennt (Prüfsumme vor Größe)
            let g = png::groesse(&q).map_err(|f| png::dekodiere(&q).err().unwrap_or(f))?;
            (Quelle::Png(q), g, 0)
        } else if jpeg::ist_jpeg(&q) {
            let l = jpeg::Lauf::neu(q)?;
            let g = l.groesse();
            (Quelle::Jpeg(l), g, FLAG_JPEG)
        } else {
            return Err(Fehler::KeinBild);
        };
        Ok(Scheiben { quelle, fertig: Fertig { breite, hoehe, flags, stufen: Vec::new() }, zeile: 0 })
    }

    pub fn groesse(&self) -> (u32, u32) {
        (self.fertig.breite, self.fertig.hoehe)
    }

    /// Mindestens `arbeit` Proben weiter (eine Probe = ein Bildpunkt in einem Arbeitsgang). `Ok(true)` = fertig.
    pub fn schritt(&mut self, arbeit: usize) -> Result<bool, Fehler> {
        let mut getan = 0;
        while getan < arbeit {
            match &mut self.quelle {
                Quelle::Png(q) => {
                    let b = png::dekodiere(q)?;
                    if b.rgba.chunks_exact(4).any(|p| p[3] != 255) {
                        self.fertig.flags |= FLAG_DURCHSICHTIG;
                    }
                    getan += b.rgba.len();
                    self.fertig.stufen.push(b.rgba);
                    self.quelle = Quelle::Keine;
                }
                Quelle::Jpeg(l) => match l.schritt() {
                    0 => {
                        let Quelle::Jpeg(l) = core::mem::replace(&mut self.quelle, Quelle::Keine) else { return Err(Fehler::KeinBild) };
                        self.fertig.stufen.push(l.bild().rgba);
                    }
                    n => getan += n,
                },
                Quelle::Keine => {
                    let (b, h) = (self.fertig.breite, self.fertig.hoehe);
                    let masse = |stufe: usize| ((b >> stufe).max(1), (h >> stufe).max(1));
                    let n = self.fertig.stufen.len();
                    if self.zeile == 0 {
                        if n == stufen_anzahl(b, h) as usize {
                            return Ok(true);
                        }
                        let (nb, nh) = masse(n);
                        self.fertig.stufen.push(vec![0; (nb * nh * 4) as usize]);
                    }
                    let ziel = self.fertig.stufen.len() - 1;
                    let ((vb, vh), (nb, nh)) = (masse(ziel - 1), masse(ziel));
                    let (vor, neu) = self.fertig.stufen.split_at_mut(ziel);
                    let zb = (nb * 4) as usize;
                    let y = self.zeile;
                    mip::zeile(&vor[ziel - 1], vb, vh, y, &mut neu[0][y as usize * zb..(y as usize + 1) * zb]);
                    self.zeile = if y + 1 == nh { 0 } else { y + 1 };
                    getan += (nb * 4) as usize;
                }
            }
        }
        Ok(false)
    }

    /// Das Bild, wenn `schritt` `Ok(true)` geliefert hat
    pub fn ergebnis(self) -> Fertig {
        self.fertig
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{lies_kopf, testbild, vorbacken};

    fn alles(q: &[u8], arbeit: usize) -> Result<(Fertig, usize), Fehler> {
        let mut s = Scheiben::neu(q.to_vec())?;
        let g = s.groesse();
        let mut n = 1;
        while !s.schritt(arbeit)? {
            n += 1;
        }
        let f = s.ergebnis();
        assert_eq!((f.breite, f.hoehe), g);
        Ok((f, n))
    }

    /// Jede goldene Quelle, dazu beschädigte: in Scheiben dasselbe wie am Stück, bei jeder Scheibengröße
    #[test]
    fn wie_am_stueck() {
        let mut bilder = 0;
        for (name, q) in testbild::faelle() {
            let mut quellen = vec![q.clone()];
            for k in 1..6 {
                quellen.push(q[..q.len() * k / 6].to_vec());
                let mut kaputt = q.clone();
                if !kaputt.is_empty() {
                    let i = (kaputt.len() * k / 6 + k * 37) % kaputt.len();
                    kaputt[i] ^= 0x55;
                }
                quellen.push(kaputt);
            }
            for q in quellen {
                let soll = vorbacken(&q);
                let kopf = lies_kopf(&soll).unwrap();
                for arbeit in [1, 5000, usize::MAX] {
                    match alles(&q, arbeit) {
                        Err(f) => assert_eq!(Some(f), kopf.fehler, "{name}"),
                        Ok((f, _)) => {
                            bilder += 1;
                            assert_eq!((kopf.fehler, f.breite, f.hoehe, f.flags), (None, kopf.breite, kopf.hoehe, kopf.flags), "{name}");
                            let mut p = crate::KOPF;
                            for s in &f.stufen {
                                assert!(soll[p + 4..p + 4 + s.len()] == s[..], "{name}");
                                p += 4 + s.len();
                            }
                            assert_eq!(p, soll.len(), "{name}");
                        }
                    }
                }
            }
        }
        assert!(bilder > 100, "{bilder}");
    }

}
