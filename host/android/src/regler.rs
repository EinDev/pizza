//! Sparstufe: regelt die Auflösung der 3D-Szene nach der Bildrate – dieselben Regeln und Zahlen wie `erstelleRegler` in
//! `site/js/herd/zeichner.js` (Handy-Ansicht des Playgrounds). Text und 2D bleiben in voller Auflösung.

/// Pixel der 3D-Szene: Start, kleinste und größte Stufe.
pub const START: f64 = 230_000.0;
const MIN: f64 = 90_000.0;
const MAX: f64 = 1_000_000.0;

/// Einmal je Sekunde: unter 45 Bildern je Sekunde kleiner, nach 5 Sekunden mit mindestens 57 wieder größer. Bringt eine
/// Verkleinerung nichts (dann bremst nicht die Grafik, sondern z. B. der Prozessor), nimmt er sie zurück und lässt es dabei.
/// Nach einer Vergrößerung, die sofort wieder ruckelte, bleibt es bei der kleineren Stufe.
#[derive(Debug)]
pub struct Regler {
    pixel: f64,
    deckel: f64,
    /// Pixel und Bildrate vor der letzten Verkleinerung
    vorher: Option<(f64, f64)>,
    gut: u32,
    /// So viele Sekunden nicht werten (Anlauf bzw. nach jedem Wechsel)
    ruhe: u32,
    fest: bool,
    hoch: bool,
}

impl Default for Regler {
    fn default() -> Self {
        Regler { pixel: START, deckel: MAX, vorher: None, gut: 0, ruhe: 1, fest: false, hoch: false }
    }
}

impl Regler {
    pub fn pixel(&self) -> f64 {
        self.pixel
    }

    /// Neu beginnen, in voller Auflösung (`pixel` der Fläche): Szenen ohne `Stimmung` zeichnen so ohne Zwischenbild, und auf harten
    /// Kanten sieht man jede Vergrößerung. Kleiner wird es erst, wenn es ruckelt.
    pub fn beginne_voll(&mut self, pixel: f64) {
        let pixel = pixel.max(MIN);
        *self = Regler { pixel, deckel: pixel, ..Regler::default() };
    }

    /// Bilder in der letzten Sekunde → `true`, wenn sich die Pixelzahl geändert hat.
    pub fn sekunde(&mut self, fps: f64) -> bool {
        if self.ruhe > 0 {
            self.ruhe -= 1;
            return false;
        }
        if let Some((alt, alt_fps)) = self.vorher.take() {
            if fps < 45.0 && fps < alt_fps * 1.08 {
                self.fest = true;
                return self.setze(alt);
            }
        }
        if self.fest {
            return false;
        }
        if fps < 45.0 {
            self.gut = 0;
            if std::mem::take(&mut self.hoch) {
                self.deckel = self.pixel * 0.7;
            }
            if self.pixel <= MIN {
                return false;
            }
            self.vorher = Some((self.pixel, fps));
            return self.setze((self.pixel * if fps < 25.0 { 0.5 } else { 0.7 }).max(MIN));
        }
        self.gut = if fps >= 57.0 { self.gut + 1 } else { 0 };
        if self.gut >= 5 {
            self.gut = 0;
            let neu = (self.pixel * 1.3).min(self.deckel);
            self.hoch = neu > self.pixel * 1.05;
            return self.hoch && self.setze(neu);
        }
        false
    }

    fn setze(&mut self, pixel: f64) -> bool {
        self.pixel = pixel;
        self.ruhe = 1;
        true
    }
}

#[cfg(test)]
mod tests {
    //! Dieselben Fälle wie in `ui/test/herd-zeichner.mjs`.
    use super::*;

    #[test]
    fn ohne_stimmung_erst_voll_dann_kleiner() {
        let mut r = Regler::default();
        r.beginne_voll(1_200_000.0);
        assert_eq!(r.pixel(), 1_200_000.0);
        for _ in 0..30 {
            assert!(!r.sekunde(60.0), "flüssig: bleibt voll");
        }
        for _ in 0..60 {
            let fps = (60.0f64).min(60.0 * 400_000.0 / r.pixel()).round();
            r.sekunde(fps);
        }
        assert!(r.pixel() < 540_000.0 && r.pixel() > 90_000.0, "{}", r.pixel());
    }

    /// `fps(pixel)` beschreibt das Gerät → (Pixel am Ende, Verlauf, Wechsel nach der ersten Minute).
    fn regle(fps: impl Fn(f64) -> f64, sekunden: u32) -> (f64, Vec<f64>, u32) {
        let mut r = Regler::default();
        let (mut verlauf, mut spaet) = (vec![r.pixel()], 0);
        for s in 0..sekunden {
            if r.sekunde(fps(r.pixel()).round()) {
                verlauf.push(r.pixel());
                spaet += (s > 60) as u32;
            }
        }
        (r.pixel(), verlauf, spaet)
    }

    #[test]
    fn schnelles_handy_bekommt_die_groesste_stufe() {
        assert_eq!(regle(|_| 60.0, 120).0, MAX);
    }

    #[test]
    fn langsame_handys_werden_fluessig_und_pendeln_nicht() {
        for schafft in [110_000.0, 600_000.0] {
            let fps = |p: f64| (60.0 * schafft / p).min(60.0);
            let (pixel, verlauf, spaet) = regle(fps, 120);
            assert!(fps(pixel) >= 45.0 && spaet == 0, "{:?}", verlauf);
        }
        assert!(regle(|_| 3.0, 4).1[1] <= START / 2.0, "sehr langsam: schon nach zwei Sekunden halbiert");
    }

    #[test]
    fn bremst_der_prozessor_bleibt_die_startstufe() {
        assert_eq!(regle(|_| 30.0, 120).0, START);
    }
}
