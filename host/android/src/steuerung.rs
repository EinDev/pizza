//! Handy-Steuerung für Programme mit Mausfang (`herd.mausFangen`, Ich-Perspektive): dieselbe wie im Playground
//! (`ui/src/herd-touch.js`). Linke Hälfte = Laufknüppel (W A S D, ganz nach vorn dazu Umschalt), rechte Hälfte = Umsehen durch
//! Wischen, kurzes Antippen = linker Mausklick, dazu bei Bedarf ein Sprungknopf (Leertaste). Das Programm merkt davon nichts.
//!
//! Hier steht nur das Verhalten; gezeichnet wird in `Steuerung.java`. Alle Längen in logischen Pixeln (dp ≙ CSS-Pixel).

use crate::lage::Lage;
use crate::zeichner::Tun;

/// Bis zur vollen Auslenkung.
pub const RADIUS: f64 = 60.0;
/// Anteil des Radius ohne Wirkung.
const TOT: f64 = 0.25;
/// Volle Auslenkung nach vorn: Umschalt.
const SPRINT_AB: f64 = 0.95;
/// Mauspixel je Pixel (ein Daumenwisch dreht etwa um eine Vierteldrehung).
const WISCHEN: f64 = 3.0;
const TIPP_MS: i64 = 220;
const TIPP_WEG: f64 = 8.0;
/// Abstand des ruhenden Knüppels vom Rand (links, unten), des Sprungknopfs (rechts, unten) und dessen Durchmesser (site/css/app.css).
const KNUEPPEL_RAND: (f64, f64) = (20.0, 24.0);
const SPRUNG_RAND: (f64, f64) = (24.0, 40.0);
const SPRUNG_GROESSE: f64 = 76.0;

/// Gehaltene Tasten zur Auslenkung (−1 … 1, y nach unten): acht Richtungen, ganz nach vorn dazu Umschalt.
pub fn knueppel_tasten(x: f64, y: f64) -> Vec<&'static str> {
    let l = x.hypot(y);
    if l < TOT {
        return Vec::new();
    }
    let (nx, ny) = (x / l, y / l);
    [(ny < -0.38, "w"), (ny > 0.38, "s"), (nx < -0.38, "a"), (nx > 0.38, "d"), (l >= SPRINT_AB && ny < -0.7, "Umschalt")]
        .into_iter()
        .filter_map(|(an, t)| an.then_some(t))
        .collect()
}

/// Was ein Finger tut; gleiche Zahlen in `Fenster.java`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Finger {
    Unten,
    Bewegt,
    Hoch,
    /// vom System abgebrochen (Handballen, Geste)
    Abbruch,
}

struct Blick {
    finger: i32,
    x: f64,
    y: f64,
    weg: f64,
    seit: i64,
}

/// Was `Steuerung.java` zeichnet.
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Bild {
    /// Mitte des Knüppels
    pub knueppel: (f64, f64),
    /// Versatz des Knaufs dazu
    pub knauf: (f64, f64),
    pub sprint: bool,
    /// Mitte des Sprungknopfs
    pub sprung: Option<(f64, f64)>,
    pub sprung_unten: bool,
}

#[derive(Default)]
pub struct Steuerung {
    /// Größe der Ansicht und freizuhaltender Rand (links, oben, rechts, unten)
    groesse: (f64, f64),
    rand: [f64; 4],
    /// Mit Sprungknopf?
    springen: bool,
    /// Finger und Ausgangspunkt
    laufen: Option<(i32, f64, f64)>,
    knauf: (f64, f64),
    sehen: Option<Blick>,
    sprung: Option<i32>,
    gehalten: Vec<&'static str>,
    /// Seit der ersten Berührung zählt die Maus als gefangen
    gefangen: bool,
}

impl Steuerung {
    pub fn neu(springen: bool) -> Steuerung {
        Steuerung { springen, ..Default::default() }
    }

    pub fn lege(&mut self, groesse: (f64, f64), rand: [f64; 4]) {
        (self.groesse, self.rand) = (groesse, rand);
    }

    pub fn gefangen(&self) -> bool {
        self.gefangen
    }

    pub fn bild(&self) -> Bild {
        let [l, _, _, u] = self.rand;
        let ruhe = (l + KNUEPPEL_RAND.0 + RADIUS, self.groesse.1 - u - KNUEPPEL_RAND.1 - RADIUS);
        Bild {
            // der Knüppel springt unter den Daumen
            knueppel: self.laufen.map_or(ruhe, |(_, x, y)| (x, y)),
            knauf: (self.knauf.0 * RADIUS * 0.6, self.knauf.1 * RADIUS * 0.6),
            sprint: self.gehalten.contains(&"Umschalt"),
            sprung: self.sprungknopf(),
            sprung_unten: self.sprung.is_some(),
        }
    }

    fn sprungknopf(&self) -> Option<(f64, f64)> {
        let [_, _, r, u] = self.rand;
        let halb = SPRUNG_GROESSE / 2.0;
        self.springen.then_some((self.groesse.0 - r - SPRUNG_RAND.0 - halb, self.groesse.1 - u - SPRUNG_RAND.1 - halb))
    }

    /// Ein Finger, `zeit` in Millisekunden → Eingaben für das Programm.
    pub fn finger(&mut self, was: Finger, id: i32, x: f64, y: f64, zeit: i64) -> Vec<Tun> {
        let mut t = Vec::new();
        match was {
            Finger::Unten => {
                if self.sprungknopf().is_some_and(|(sx, sy)| (x - sx).hypot(y - sy) <= SPRUNG_GROESSE / 2.0) {
                    if self.sprung.is_none() {
                        self.sprung = Some(id);
                        t.push(Tun::Taste("Leertaste".into(), true));
                    }
                    return t;
                }
                if !std::mem::replace(&mut self.gefangen, true) {
                    t.push(Tun::Gefangen(true));
                }
                if x < self.groesse.0 / 2.0 {
                    if self.laufen.is_none() {
                        self.laufen = Some((id, x, y));
                    }
                } else if self.sehen.is_none() {
                    self.sehen = Some(Blick { finger: id, x, y, weg: 0.0, seit: zeit });
                }
            }
            Finger::Bewegt => {
                if let Some((_, x0, y0)) = self.laufen.filter(|l| l.0 == id) {
                    let (dx, dy) = ((x - x0) / RADIUS, (y - y0) / RADIUS);
                    let l = dx.hypot(dy).max(1.0);
                    self.knauf = (dx / l, dy / l);
                    self.halte(knueppel_tasten(self.knauf.0, self.knauf.1), &mut t);
                } else if let Some(b) = self.sehen.as_mut().filter(|b| b.finger == id) {
                    let (dx, dy) = (x - b.x, y - b.y);
                    (b.x, b.y) = (x, y);
                    b.weg += dx.abs() + dy.abs();
                    if (dx, dy) != (0.0, 0.0) {
                        t.push(Tun::Bewegung(dx * WISCHEN, dy * WISCHEN));
                    }
                }
            }
            Finger::Hoch | Finger::Abbruch => {
                if self.sprung == Some(id) {
                    self.sprung = None;
                    t.push(Tun::Taste("Leertaste".into(), false));
                } else if self.laufen.is_some_and(|l| l.0 == id) {
                    self.laufen_ende(&mut t);
                } else if let Some(b) = self.sehen.take_if(|b| b.finger == id) {
                    if was == Finger::Hoch && b.weg < TIPP_WEG && zeit - b.seit < TIPP_MS {
                        t.push(Tun::Knopf(1, true));
                        t.push(Tun::Knopf(1, false));
                    }
                }
            }
        }
        t
    }

    /// Alles loslassen (Fokus weg, Steuerung verschwindet); `gefangen` bleibt stehen.
    pub fn los(&mut self) -> Vec<Tun> {
        let mut t = Vec::new();
        self.laufen_ende(&mut t);
        self.sehen = None;
        if self.sprung.take().is_some() {
            t.push(Tun::Taste("Leertaste".into(), false));
        }
        t
    }

    fn laufen_ende(&mut self, t: &mut Vec<Tun>) {
        self.laufen = None;
        self.knauf = (0.0, 0.0);
        self.halte(Vec::new(), t);
    }

    fn halte(&mut self, soll: Vec<&'static str>, t: &mut Vec<Tun>) {
        t.extend(self.gehalten.iter().filter(|n| !soll.contains(n)).map(|n| Tun::Taste(n.to_string(), false)));
        t.extend(soll.iter().filter(|n| !self.gehalten.contains(n)).map(|n| Tun::Taste(n.to_string(), true)));
        self.gehalten = soll;
    }
}

/// Finger ohne Handy-Steuerung: Jeder ist die linke Maustaste, auch ein zweiter, wie im Playground (`pointerdown` … in `ui/src/herd.js`)
/// und im Fenster der EXE. Dazu die Rohbewegung, denn der Playground meldet sie auch ohne Mausfang.
#[derive(Default)]
pub struct Fingermaus {
    /// Finger auf dem Schirm mit letzter Lage (logische Pixel)
    finger: Vec<(i32, f64, f64)>,
    /// Lage des Spielfelds und Gerätepixel je logischem Pixel
    lage: Option<(Lage, f64)>,
}

impl Fingermaus {
    pub fn lege(&mut self, lage: Lage, dichte: f64) {
        self.lage = Some((lage, dichte));
    }

    /// Lage in der Ansicht (Gerätepixel) → Pixel des Bildpuffers; auch neben dem Spielfeld (wie der Rand im Fenster der EXE).
    pub fn zeiger(&self, x: f64, y: f64) -> Option<Tun> {
        let (l, _) = self.lage.filter(|(l, _)| l.breite > 0 && l.hoehe > 0)?;
        Some(Tun::Zeiger(
            (x - l.x as f64) * l.puffer.0 as f64 / l.breite as f64,
            (y - l.y as f64) * l.puffer.1 as f64 / l.hoehe as f64,
        ))
    }

    /// Ein Finger (logische Pixel) → Eingaben für das Programm.
    pub fn finger(&mut self, was: Finger, id: i32, x: f64, y: f64) -> Vec<Tun> {
        let d = self.lage.map_or(1.0, |l| l.1);
        let zeiger = self.zeiger(x * d, y * d);
        let stelle = self.finger.iter().position(|f| f.0 == id);
        match (was, stelle) {
            (Finger::Unten, _) => {
                self.finger.retain(|f| f.0 != id);
                self.finger.push((id, x, y));
                zeiger.into_iter().chain([Tun::Knopf(1, true)]).collect()
            }
            // Finger der eben entfernten Handy-Steuerung zählen nicht
            (_, None) => Vec::new(),
            (Finger::Bewegt, Some(i)) => {
                let (_, x0, y0) = std::mem::replace(&mut self.finger[i], (id, x, y));
                if (x, y) == (x0, y0) {
                    return Vec::new();
                }
                [Tun::Bewegung(x - x0, y - y0)].into_iter().chain(zeiger).collect()
            }
            (Finger::Hoch, Some(i)) => {
                self.finger.remove(i);
                zeiger.into_iter().chain([Tun::Knopf(1, false)]).collect()
            }
            (Finger::Abbruch, Some(i)) => {
                self.finger.remove(i);
                vec![Tun::Loslassen]
            }
        }
    }

    /// Alle Finger vergessen (Fokus weg, die Handy-Steuerung übernimmt).
    pub fn los(&mut self) -> Vec<Tun> {
        if self.finger.is_empty() {
            return Vec::new();
        }
        self.finger.clear();
        vec![Tun::Knopf(1, false)]
    }
}

/// Bekommt die Steuerung einen Sprungknopf? Der Playground sieht nach, ob `"Leertaste"` im Quelltext steht. Im Karton liegt jeder Text
/// des Programms unverändert (UTF-8) hinter seinem Kopf: 1, Länge, 0, Adresse, je 4 Byte (`text` in
/// `site/js/pizzaiolo/backend-wasm.js`). Der Kopf gehört zum Vergleich, sonst zählte auch „Springen mit Leertaste“.
/// Dass der Pizzaiolo ihn noch so schreibt, prüft `ui/test/android.mjs`.
pub fn braucht_sprung(pkarton: &[u8]) -> bool {
    const KOPF: &[u8] = &[1, 0, 0, 0, 9, 0, 0, 0, 0, 0, 0, 0];
    const NAME: &[u8] = b"Leertaste";
    pkarton.windows(16 + NAME.len()).any(|f| f.ends_with(NAME) && f.starts_with(KOPF))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn neu(springen: bool) -> Steuerung {
        let mut s = Steuerung::neu(springen);
        s.lege((900.0, 400.0), [0.0; 4]);
        s
    }
    fn unten(t: &str) -> Tun {
        Tun::Taste(t.into(), true)
    }
    fn hoch(t: &str) -> Tun {
        Tun::Taste(t.into(), false)
    }

    #[test]
    fn knueppel_wie_im_playground() {
        // dieselben Fälle wie in ui/test/herd-zeichner.mjs
        for (x, y, soll) in [
            (0.1, -0.1, &[][..]),
            (0.0, -0.6, &["w"]),
            (0.0, -1.0, &["w", "Umschalt"]),
            (0.0, 1.0, &["s"]),
            (0.6, -0.6, &["w", "d"]),
            (-0.7, 0.0, &["a"]),
        ] {
            assert_eq!(knueppel_tasten(x, y), soll, "{} {}", x, y);
        }
    }

    #[test]
    fn laufen_und_umsehen_mit_zwei_fingern() {
        let mut s = neu(false);
        assert_eq!(s.finger(Finger::Unten, 0, 100.0, 300.0, 0), [Tun::Gefangen(true)]);
        assert_eq!(s.bild().knueppel, (100.0, 300.0));
        assert_eq!(s.finger(Finger::Bewegt, 0, 100.0, 220.0, 10), [unten("w"), unten("Umschalt")]);
        assert_eq!((s.bild().knauf, s.bild().sprint), ((0.0, -36.0), true));
        // zweiter Finger rechts: umsehen, während der erste weiterläuft
        assert_eq!(s.finger(Finger::Unten, 1, 600.0, 100.0, 20), []);
        assert_eq!(s.finger(Finger::Bewegt, 1, 610.0, 95.0, 30), [Tun::Bewegung(30.0, -15.0)]);
        assert_eq!(s.finger(Finger::Bewegt, 1, 610.0, 95.0, 31), []);
        assert_eq!(s.finger(Finger::Bewegt, 0, 160.0, 300.0, 40), [hoch("w"), hoch("Umschalt"), unten("d")]);
        assert_eq!(s.finger(Finger::Hoch, 0, 160.0, 300.0, 50), [hoch("d")]);
        // gewischt ist nicht getippt
        assert_eq!(s.finger(Finger::Hoch, 1, 610.0, 95.0, 60), []);
        assert_eq!((s.bild().knueppel, s.bild().knauf), ((80.0, 316.0), (0.0, 0.0)));
    }

    #[test]
    fn kurzes_tippen_rechts_ist_ein_klick() {
        let tippe = |dauer: i64, weg: f64, ende: Finger| {
            let mut s = neu(false);
            s.finger(Finger::Unten, 3, 600.0, 100.0, 1000);
            s.finger(Finger::Bewegt, 3, 600.0 + weg, 100.0, 1010);
            s.finger(ende, 3, 600.0 + weg, 100.0, 1000 + dauer)
        };
        assert_eq!(tippe(100, 2.0, Finger::Hoch), [Tun::Knopf(1, true), Tun::Knopf(1, false)]);
        assert_eq!(tippe(300, 2.0, Finger::Hoch), []);
        assert_eq!(tippe(100, 20.0, Finger::Hoch), []);
        assert_eq!(tippe(100, 2.0, Finger::Abbruch), []);
    }

    #[test]
    fn sprungknopf_nur_wenn_noetig_und_ausserhalb_der_ausschnitte() {
        assert_eq!(neu(false).bild().sprung, None);
        let mut s = neu(true);
        s.lege((900.0, 400.0), [30.0, 0.0, 50.0, 10.0]);
        assert_eq!(s.bild().sprung, Some((788.0, 312.0)));
        assert_eq!(s.bild().knueppel, (110.0, 306.0));
        // der Knopf fängt die Maus nicht und lenkt den Blick nicht
        assert_eq!(s.finger(Finger::Unten, 5, 790.0, 310.0, 0), [unten("Leertaste")]);
        assert!(s.bild().sprung_unten && !s.gefangen());
        assert_eq!(s.finger(Finger::Bewegt, 5, 600.0, 100.0, 5), []);
        assert_eq!(s.finger(Finger::Hoch, 5, 600.0, 100.0, 9), [hoch("Leertaste")]);
        assert!(!s.bild().sprung_unten);
    }

    #[test]
    fn loslassen_vergisst_die_finger() {
        let mut s = neu(true);
        s.finger(Finger::Unten, 0, 100.0, 300.0, 0);
        s.finger(Finger::Bewegt, 0, 40.0, 300.0, 1);
        s.finger(Finger::Unten, 1, 838.0, 322.0, 2);
        assert_eq!(s.los(), [hoch("a"), hoch("Leertaste")]);
        assert_eq!(s.finger(Finger::Bewegt, 0, 100.0, 200.0, 3), []);
        assert!(s.los().is_empty() && s.gefangen());
    }

    #[test]
    fn sprung_steht_im_karton() {
        let text = |t: &str| [&[1, 0, 0, 0, t.len() as u8, 0, 0, 0, 0, 0, 0, 0, 0x10, 0xb2, 0x10, 0], t.as_bytes()].concat();
        assert!(braucht_sprung(&text("Leertaste")));
        assert!(braucht_sprung(&[text("Leer"), text("Mit Leertaste"), text("Leertaste"), text("x")].concat()));
        assert!(!braucht_sprung(&text("Leertast")));
        assert!(!braucht_sprung(b""));
        // nur erwähnt: kein Knopf, wie im Playground
        for nur in ["Schiessen mit Leertaste, E = Tuer", "Leertaste, dann Enter", "Mit Leertaste"] {
            assert!(!braucht_sprung(&text(nur)), "{}", nur);
        }
    }

    fn fingermaus() -> Fingermaus {
        // 2 Gerätepixel je logischem; Spielfeld 1600 × 900 ab (100, 50), Puffer halb so fein
        let mut f = Fingermaus::default();
        f.lege(Lage { x: 100, y: 50, breite: 1600, hoehe: 900, puffer: (800, 450) }, 2.0);
        f
    }

    #[test]
    fn finger_ohne_mausfang_melden_lage_und_rohbewegung() {
        let mut f = fingermaus();
        assert_eq!(f.finger(Finger::Unten, 0, 100.0, 50.0), [Tun::Zeiger(50.0, 25.0), Tun::Knopf(1, true)]);
        assert_eq!(f.finger(Finger::Bewegt, 0, 125.0, 58.0), [Tun::Bewegung(25.0, 8.0), Tun::Zeiger(75.0, 33.0)]);
        assert_eq!(f.finger(Finger::Bewegt, 0, 125.0, 58.0), [], "steht still");
        assert_eq!(f.finger(Finger::Hoch, 0, 125.0, 58.0), [Tun::Zeiger(75.0, 33.0), Tun::Knopf(1, false)]);
        assert_eq!(f.finger(Finger::Bewegt, 0, 1.0, 1.0), []);
        // neu aufgesetzt: der Sprung dahin ist keine Bewegung
        assert_eq!(f.finger(Finger::Unten, 0, 50.0, 25.0), [Tun::Zeiger(0.0, 0.0), Tun::Knopf(1, true)]);
    }

    #[test]
    fn ein_zweiter_finger_zaehlt_wie_im_playground() {
        let mut f = fingermaus();
        f.finger(Finger::Unten, 0, 50.0, 25.0);
        assert_eq!(f.finger(Finger::Unten, 3, 150.0, 25.0), [Tun::Zeiger(100.0, 0.0), Tun::Knopf(1, true)]);
        assert_eq!(f.finger(Finger::Hoch, 3, 150.0, 25.0), [Tun::Zeiger(100.0, 0.0), Tun::Knopf(1, false)]);
        // der erste liegt noch
        assert_eq!(f.finger(Finger::Bewegt, 0, 51.0, 25.0), [Tun::Bewegung(1.0, 0.0), Tun::Zeiger(1.0, 0.0)]);
        assert_eq!(f.finger(Finger::Abbruch, 0, 51.0, 25.0), [Tun::Loslassen]);
        f.finger(Finger::Unten, 1, 50.0, 25.0);
        assert_eq!(f.los(), [Tun::Knopf(1, false)]);
        assert_eq!(f.finger(Finger::Hoch, 1, 50.0, 25.0), [], "die Steuerung hat übernommen");
        assert_eq!(f.los(), []);
        // Fläche noch nicht ausgelegt: Knopf ja, Lage unbekannt
        assert_eq!(Fingermaus::default().finger(Finger::Unten, 0, 1.0, 1.0), [Tun::Knopf(1, true)]);
    }
}
