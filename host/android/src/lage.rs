//! Wo das Spielfeld auf dem Schirm liegt und wie fein es gezeichnet wird – reine Rechnung für `Fenster.java`.
//!
//! Wie die Handy-Ansicht des Playgrounds: Die Fläche ist nur so groß wie das seitentreu eingepasste Spielfeld (leere Ränder
//! kosteten sonst Speicher und Rechenzeit) und hat höchstens [`DICHTE`] Gerätepixel je logischem Pixel; vergrößert wird sie beim
//! Zusammensetzen des Bildschirms.

/// Feiner sieht man auf dem Handy nicht, es kostet aber doppelt (`SPAR_DICHTE` in `ui/src/herd.js`).
const DICHTE: f64 = 2.0;

/// Ausschnitt der Ansicht in Pixeln und Größe des Bildpuffers.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Lage {
    pub x: i32,
    pub y: i32,
    pub breite: i32,
    pub hoehe: i32,
    pub puffer: (i32, i32),
}

/// `rand` = links, oben, rechts, unten: Streifen, unter denen nichts liegen darf (Kamera-Ausschnitt, Titelleiste). Das Feld
/// steht in der Mitte der ganzen Ansicht und weicht den Streifen nur aus, wenn es sie sonst berührte. `seiten` = Breite / Höhe;
/// 0 = `fuellen: ja`, das Feld nimmt den ganzen freien Platz.
pub fn spielfeld(ansicht: (i32, i32), rand: [i32; 4], seiten: f64, dichte: f64) -> Lage {
    let fuellen = seiten == 0.0;
    let seiten = if seiten.is_finite() && seiten > 0.0 { seiten } else { 16.0 / 9.0 };
    let [l, o, r, u] = rand.map(|x| x.max(0));
    let (frei_b, frei_h) = ((ansicht.0 - l - r).max(1), (ansicht.1 - o - u).max(1));
    let b = (frei_b as f64).min(frei_h as f64 * seiten);
    let (breite, hoehe) = ((b.round() as i32).clamp(1, frei_b), ((b / seiten).round() as i32).clamp(1, frei_h));
    let (breite, hoehe) = if fuellen { (frei_b, frei_h) } else { (breite, hoehe) };
    let mitte = |ganz: i32, groesse: i32, vorn: i32, hinten: i32| ((ganz - groesse) / 2).min(ganz - hinten - groesse).max(vorn);
    let s = (DICHTE / dichte.max(0.1)).min(1.0);
    let puffer = |x: i32| ((x as f64 * s).round() as i32).max(1);
    Lage { x: mitte(ansicht.0, breite, l, r), y: mitte(ansicht.1, hoehe, o, u), breite, hoehe, puffer: (puffer(breite), puffer(hoehe)) }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HD: f64 = 1280.0 / 720.0;

    #[test]
    fn mitten_im_bild_hoch_und_quer() {
        // 1080 × 2340 bei 2,55-facher Dichte
        let hoch = spielfeld((1080, 2340), [0, 90, 0, 0], HD, 2.55);
        assert_eq!((hoch.x, hoch.y, hoch.breite, hoch.hoehe), (0, 866, 1080, 608));
        assert_eq!(hoch.puffer, (847, 477));
        // quer stört die Kamera links nicht: das Feld bleibt in der Mitte
        let quer = spielfeld((2340, 1080), [90, 0, 0, 0], HD, 2.55);
        assert_eq!((quer.x, quer.y, quer.breite, quer.hoehe), (210, 0, 1920, 1080));
    }

    #[test]
    fn fuellen_nimmt_den_freien_platz() {
        let l = spielfeld((1080, 2340), [0, 90, 0, 0], 0.0, 1.0);
        assert_eq!((l.x, l.y, l.breite, l.hoehe), (0, 90, 1080, 2250));
    }

    #[test]
    fn weicht_dem_kameraausschnitt_aus() {
        // Feld so breit wie der Schirm: rückt nach rechts und wird schmaler
        let l = spielfeld((2000, 1000), [100, 0, 0, 0], 2.0, 1.0);
        assert_eq!((l.x, l.y, l.breite, l.hoehe), (100, 25, 1900, 950));
        // nur verschieben genügt
        let l = spielfeld((2000, 1000), [100, 0, 0, 0], 1.85, 1.0);
        assert_eq!((l.x, l.breite), (100, 1850));
        let l = spielfeld((2000, 1000), [0, 0, 100, 0], 1.85, 1.0);
        assert_eq!((l.x, l.breite), (50, 1850));
    }

    #[test]
    fn grobe_schirme_in_voller_aufloesung_und_nie_leer() {
        assert_eq!(spielfeld((1280, 720), [0; 4], HD, 1.0).puffer, (1280, 720));
        for l in [spielfeld((0, 0), [0; 4], HD, 0.0), spielfeld((50, 50), [90; 4], f64::NAN, 3.0), spielfeld((3000, 100), [0; 4], 1e9, 1.0)] {
            assert!(l.breite > 0 && l.hoehe > 0 && l.puffer.0 > 0 && l.puffer.1 > 0, "{:?}", l);
        }
    }
}
