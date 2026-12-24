//! Herd-Fenster und Offscreen-Bilder (Feature `herd`, HERD.md §7.1, K-130).
//!
//! **Fenster:** Programm-Thread = wasmi + Kern, Hauptthread = winit-Ereignisschleife + Glut (`Ziel::Fenster`, wgpu).
//! Je Bild wandert das Bildpaket über die Ereignisschleife (`EventLoopProxy`) zum Hauptthread; dort wird es gezeichnet
//! und präsentiert (vsync), **danach** fordert der Hauptthread den nächsten Takt an (`{"typ":"takt","anzahl":n,…}`,
//! Nachholregel ≤ 4 wie `site/js/herd/zeichner.js`). Das Fenster entsteht erst beim ersten `fenster`, Größe = Spielfeld
//! (passend zum Bildschirm verkleinert), frei veränderbar; die Glut passt das Spielfeld seitentreu ein (Ränder = Hintergrund).
//! Eingabe: Tasten (Namen wie `Tastatur`, K-110, dazu `Umschalt`/`Strg`/`Alt`), Maus/Touch in Spielfeld-Koordinaten,
//! Rohbewegung und Rad je Takt, Fokusverlust = alles losgelassen. **Mausfang** (`herd.mausFangen`, SPEC §18.3) wie im Browser:
//! das Programm äußert den Wunsch, der nächste Klick ins Fenster fängt die Maus (und kommt wie jeder Klick an), Esc oder Fokusverlust geben
//! sie frei; gefangen ist der Zeiger unsichtbar und festgehalten (`CursorGrabMode::Locked`, wo das nicht geht `Confined`), die
//! Bewegung kommt dann roh aus `DeviceEvent::MouseMotion`.
//! Schließen = `{"typ":"geschlossen"}`, Programmende = Fenster zu (Prozess endet mit dem Exit-Code).
//! Adapter: echte GPU (Standard nur hier), ohne passenden Adapter Software (WARP/lavapipe); `HERD_SOFTWARE=1` und
//! `PIZZA_KEIN_DIALOG` (Tests) erzwingen Software, `PIZZA_KEIN_DIALOG` hält das Fenster zudem unsichtbar.
//!
//! **Offscreen** (`--herd-bilder=ordner [--herd-nur=n,m]`): ohne Fenster, Glut im Programm-Thread auf dem
//! Software-Adapter, PNG je gesendetem Bild (`bild-<nr>.png`, Spielfeldgröße).
//!
//! Die reinen Teile (Tastennamen, Takt-Planung, Koordinaten, Takt-JSON) sind fensterfrei und werden ohne Fenster getestet.
//! Sie gibt es auch ohne winit (Feature `herd-teile`): die Android-Hülle (`host/android`) nutzt dieselbe Takt-Planung, Eingabe
//! und Anbindung mit eigener Fläche. Alles mit winit steht hinter `#[cfg(feature = "herd")]`.

#[cfg(feature = "herd")]
use std::{
    collections::{HashMap, HashSet},
    io::Write,
    path::PathBuf,
    sync::mpsc::{self, Sender},
    sync::Arc,
    thread,
};
use std::time::{Duration, Instant};

#[cfg(feature = "herd")]
use herd_glut::{Adapter, Glut, Optionen as GlutOptionen, Ziel};
#[cfg(feature = "herd")]
use winit::application::ApplicationHandler;
#[cfg(feature = "herd")]
use winit::dpi::{LogicalSize, PhysicalPosition, PhysicalSize};
#[cfg(feature = "herd")]
use winit::event::{DeviceEvent, DeviceId, ElementState, MouseButton, MouseScrollDelta, TouchPhase, WindowEvent};
#[cfg(feature = "herd")]
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
#[cfg(feature = "herd")]
use winit::keyboard::{Key, NamedKey, PhysicalKey};
#[cfg(feature = "herd")]
use winit::window::{CursorGrabMode, Window, WindowId};

use crate::ereignis::{json_text, json_zahl};
use crate::herd::HerdAnbindung;
#[cfg(feature = "herd")]
use crate::{herd::Messung, laufen::Ui};

/// Ein Takt = 1/60 s (SPEC §18.2).
pub const SCHRITT: Duration = Duration::from_nanos(16_666_667);
/// Höchstens so viele Takte holt ein Bild nach (K-132).
pub const MAX_NACHHOLEN: u64 = 4;

pub const GESCHLOSSEN: &str = "{\"typ\":\"geschlossen\"}";

// ================================================================ reine Teile (ohne Fenster testbar)

/// Tastenname nach K-110 aus dem logischen Schlüssel (wie `herdTastenName` in ui/src/herd.js); `None` = nicht senden
/// (übrige Modifikatoren, tote Tasten, Unbekanntes). Umschalt, Strg und Alt meldet der Herd als eigene Tasten.
#[cfg(feature = "herd")]
pub fn tastenname(key: &Key) -> Option<String> {
    match key {
        Key::Character(s) if !s.is_empty() => Some(if s.as_str() == " " { "Leertaste".into() } else { s.to_string() }),
        // `Debug` von winit liefert den W3C-Namen (`ArrowLeft`, `F5` …)
        Key::Named(n) => w3c_tastenname(&format!("{:?}", n)),
        _ => None,
    }
}

/// Deutscher Name einer **benannten** Taste (W3C-Name wie `e.key` im Browser, K-110); `None` = nicht senden.
pub fn w3c_tastenname(name: &str) -> Option<String> {
    Some(
        match name {
            "Space" => "Leertaste",
            "ArrowLeft" => "Links",
            "ArrowRight" => "Rechts",
            "ArrowUp" => "Hoch",
            "ArrowDown" => "Runter",
            "Backspace" => "Rücktaste",
            "Delete" => "Entfernen",
            "Home" => "Pos1",
            "End" => "Ende",
            "PageUp" => "BildHoch",
            "PageDown" => "BildRunter",
            "Shift" => "Umschalt",
            "Control" => "Strg",
            "Alt" => "Alt",
            "AltGraph" | "Meta" | "Super" | "Hyper" | "CapsLock" | "NumLock" | "ScrollLock" | "Fn" | "FnLock" | "Symbol" | "SymbolLock" => {
                return None
            }
            // Übrige benannte Tasten behalten den W3C-Namen (Enter, Escape, Tab, F1 …, Insert …).
            andere => andere,
        }
        .into(),
    )
}

/// Takt-Planung wie `taktAnfordern` in `site/js/herd/zeichner.js`: 60 Takte je Sekunde, ein Bild holt höchstens
/// [`MAX_NACHHOLEN`] Takte nach (der Rest verfällt), schneller als 60 Hz → warten. **Anlauf:** die Uhr beginnt erst, wenn
/// das erste Bild gezeigt ist ([`Taktgeber::erstes_bild`]) – das erste Bild (Programmstart, alle Ressourcen hochladen)
/// holt nichts nach, Bild 2 folgt einen Schritt später.
#[derive(Debug, Default)]
pub struct Taktgeber {
    t0: Option<Instant>,
    gesendet: u64,
    angesetzt: bool,
}

impl Taktgeber {
    /// Anzahl Takte für das nächste Bild oder `None` (noch zu früh – dann bis [`Taktgeber::faellig`] warten).
    pub fn anfordern(&mut self, jetzt: Instant) -> Option<u32> {
        let Some(t0) = self.t0 else {
            self.t0 = Some(jetzt);
            self.gesendet = 1;
            return Some(1);
        };
        let soll = (jetzt.saturating_duration_since(t0).as_nanos() / SCHRITT.as_nanos()) as u64 + 1;
        if soll.saturating_sub(self.gesendet) > MAX_NACHHOLEN {
            self.gesendet = soll - MAX_NACHHOLEN;
        }
        let anzahl = soll.saturating_sub(self.gesendet);
        if anzahl < 1 {
            return None;
        }
        self.gesendet = soll;
        Some(anzahl as u32)
    }

    /// Ab wann der nächste Takt fällig ist.
    pub fn faellig(&self) -> Option<Instant> {
        self.t0.map(|t0| t0 + SCHRITT * self.gesendet as u32)
    }

    /// Das erste Bild ist gezeigt: die Uhr beginnt jetzt (nur einmal je Fenster), um einen halben Schritt versetzt – die
    /// folgenden Anforderungen (nach dem Präsentieren, also im Takt der Bildwiederholung) liegen dann mitten zwischen zwei
    /// Takten statt auf der Grenze (sonst wechseln 0 und 2 Takte je Bild beim kleinsten Zittern).
    pub fn erstes_bild(&mut self, jetzt: Instant) {
        if !self.angesetzt && self.t0.is_some() {
            self.t0 = Some(jetzt.checked_sub(SCHRITT / 2).unwrap_or(jetzt));
            self.angesetzt = true;
        }
    }

    pub fn zuruecksetzen(&mut self) {
        *self = Taktgeber::default();
    }

    /// Nach einer Pause (App verdeckt): weiter, ohne die Zwischenzeit nachzuholen – der nächste Takt ist sofort fällig, die
    /// folgenden liegen wieder mitten zwischen zwei Takten (wie `pause` in `zeichner.js`).
    pub fn weiter(&mut self, jetzt: Instant) {
        if self.angesetzt {
            self.t0 = Some(jetzt.checked_sub(SCHRITT * 3 / 2).unwrap_or(jetzt));
            self.gesendet = 1;
        }
    }
}

/// Eingabezustand zwischen zwei Takten (wie `zeichner.js`): gehaltene Tasten, kurz gedrückte (auch wieder losgelassene)
/// Tasten, Maus in Spielfeld-Koordinaten, Knöpfe (1 links, 2 rechts, 4 Mitte; Touch = 1), Rohbewegung und Rad (Summe bis
/// zum nächsten Takt), Mausfang (gemeldet nur bei Wechsel).
#[derive(Debug, Default)]
pub struct Eingabe {
    gehalten: Vec<String>,
    kurz: Vec<String>,
    pub maus: (f64, f64),
    /// Neue Spielfeldgröße für den nächsten Takt (`fuellen: ja`).
    pub feld: Option<(f64, f64)>,
    knoepfe: u32,
    knoepfe_kurz: u32,
    bewegung: (f64, f64),
    rad: f64,
    pub gefangen: bool,
    gefangen_gemeldet: bool,
    /// Gerade erst gefangen: der nächste Takt trägt den Klick, `gefangen` meldet erst der danach (SPEC §18.3).
    fang_neu: bool,
    /// Rad-Knopf eben losgelassen: die nächste Raste ist sein Nachhall ([`Eingabe::rad_knopf`]).
    rad_nachhall: bool,
    /// Tasten, die schon unten waren, als das Fenster den Fokus bekam ([`Eingabe::vor_fokus`]).
    #[cfg(feature = "herd")]
    vor_fokus: HashSet<PhysicalKey>,
}

impl Eingabe {
    pub fn taste(&mut self, name: &str, unten: bool) {
        if unten {
            if !self.gehalten.iter().any(|t| t == name) {
                self.gehalten.push(name.to_string());
            }
            if !self.kurz.iter().any(|t| t == name) {
                self.kurz.push(name.to_string());
            }
        } else {
            self.gehalten.retain(|t| t != name);
        }
    }

    pub fn knopf(&mut self, bit: u32, unten: bool) {
        if unten {
            self.knoepfe |= bit;
            self.knoepfe_kurz |= bit;
        } else {
            self.knoepfe &= !bit;
        }
    }

    /// Knopf loslassen; ein Druck, den noch kein Takt gemeldet hat, gilt nicht (K-210).
    pub fn knopf_zurueck(&mut self, bit: u32) {
        self.knoepfe &= !bit;
        self.knoepfe_kurz &= !bit;
    }

    /// Rohbewegung (Pixel) seit dem letzten Takt aufsummieren.
    pub fn bewegung(&mut self, dx: f64, dy: f64) {
        if dx.is_finite() && dy.is_finite() {
            self.bewegung.0 += dx;
            self.bewegung.1 += dy;
        }
    }

    /// Mausrad in Rasten (positiv = zum Nutzer hin, wie `deltaY` im Browser).
    pub fn rad(&mut self, r: f64) {
        if r.is_finite() {
            self.rad += r;
        }
    }

    /// Eine Raste vom Fenstersystem (Vorzeichen wie [`Eingabe::rad`]).
    pub fn raste(&mut self, r: f64) {
        if !std::mem::take(&mut self.rad_nachhall) {
            self.rad(r);
        }
    }

    /// X11-Geräte ohne feines Rollen (XTEST, Fernsteuerung) melden das Rad als Knöpfe 4 … 7, und winit 0.30 macht daraus
    /// je Raste zwei `MouseWheel`: beim Drücken und beim Loslassen. Der rohe Knopf kommt jeweils davor – die Raste nach dem
    /// Loslassen entfällt. Mäuse mit Rollachse melden hier nichts.
    pub fn rad_knopf(&mut self, unten: bool) {
        self.rad_nachhall = !unten;
    }

    /// Der Klick hat die Maus gefangen.
    pub fn fang(&mut self) {
        self.gefangen = true;
        self.fang_neu = true;
    }

    /// Gehört ein Drücken zu einer Taste, die schon vor dem Fokus unten war? winit meldet sie bei Fokusgewinn künstlich als
    /// gedrückt und danach auch ihre erste Wiederholung ohne `repeat`. Wie im Browser gilt sie als losgelassen, bis sie
    /// wirklich neu gedrückt wird.
    #[cfg(feature = "herd")]
    pub fn vor_fokus(&mut self, taste: PhysicalKey, unten: bool, kuenstlich: bool) -> bool {
        if !unten {
            self.vor_fokus.remove(&taste);
            return false;
        }
        if kuenstlich {
            self.vor_fokus.insert(taste);
        }
        self.vor_fokus.contains(&taste)
    }

    /// Fokusverlust: alles losgelassen.
    pub fn loslassen(&mut self) {
        #[cfg(feature = "herd")]
        self.vor_fokus.clear();
        self.gehalten.clear();
        self.knoepfe = 0;
    }

    /// `{"typ":"takt","anzahl":n,"tasten":[…],"maus":[x,y],"knoepfe":k}`, dazu nur bei Bedarf `"bewegung":[dx,dy]`, `"feld":[b,h]` (neue Größe bei `fuellen`),
    /// `"rad":r` (≠ 0) und `"gefangen":…` (bei Wechsel, frühestens im Takt nach dem fangenden Klick) – wie `zeichner.js`; setzt die „kurz“-Mengen und Summen zurück.
    pub fn takt_json(&mut self, anzahl: u32) -> String {
        let mut tasten: Vec<&String> = self.gehalten.iter().collect();
        tasten.extend(self.kurz.iter().filter(|k| !self.gehalten.contains(k)));
        let liste: Vec<String> = tasten.iter().map(|t| json_text(t)).collect();
        let mut s = format!(
            "{{\"typ\":\"takt\",\"anzahl\":{},\"tasten\":[{}],\"maus\":[{},{}],\"knoepfe\":{}",
            anzahl,
            liste.join(","),
            json_zahl(self.maus.0),
            json_zahl(self.maus.1),
            self.knoepfe | self.knoepfe_kurz
        );
        if self.bewegung != (0.0, 0.0) {
            s.push_str(&format!(",\"bewegung\":[{},{}]", json_zahl(self.bewegung.0), json_zahl(self.bewegung.1)));
        }
        if self.rad != 0.0 {
            s.push_str(&format!(",\"rad\":{}", json_zahl(self.rad)));
        }
        if !std::mem::take(&mut self.fang_neu) && self.gefangen != self.gefangen_gemeldet {
            s.push_str(if self.gefangen { ",\"gefangen\":true" } else { ",\"gefangen\":false" });
            self.gefangen_gemeldet = self.gefangen;
        }
        if let Some((b, h)) = self.feld.take() {
            s.push_str(&format!(",\"feld\":[{},{}]", json_zahl(b), json_zahl(h)));
        }
        s.push('}');
        self.kurz.clear();
        self.knoepfe_kurz = 0;
        self.bewegung = (0.0, 0.0);
        self.rad = 0.0;
        s
    }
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

/// Was daraus für das Programm folgt ([`Fingerpaar`]); Längen und Punkte in der Einheit der Aufrufe.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Fingertat {
    Nichts,
    /// Der Finger ist die linke Maustaste: gedrückt, um so viel bewegt, losgelassen, abgebrochen
    Unten,
    Bewegt(f64, f64),
    Hoch,
    Abbruch,
    /// Ein zweiter Finger: Der erste lässt los, der Zeiger steht in der Mitte
    Paar((f64, f64)),
    /// Mitte der beiden und Rasten am Mausrad
    Rad((f64, f64), f64),
}

/// Finger auf dem Bild ohne Handy-Steuerung (K-210). Der erste ist die linke Maustaste. Kommt ein zweiter dazu, lässt der erste
/// los, und beide zusammen sind das Mausrad mit dem Zeiger in ihrer Mitte: 10 % weiter auseinander = eine Raste vom Nutzer weg.
/// Erst wenn alle Finger weg sind, zählt der nächste wieder als Maustaste. Gleiche Regeln und Fälle wie `erstelleFingerpaar` in
/// `ui/src/herd-touch.js`.
#[derive(Debug, Default)]
pub struct Fingerpaar {
    /// Kennung und Lage in der Reihenfolge des Aufsetzens; es zählen die ersten beiden
    finger: Vec<(u64, f64, f64)>,
    paar: bool,
}

/// Enger liegen zwei Finger nicht: ein Ausreißer springt sonst um viele Rasten.
const FINGERABSTAND_MIN: f64 = 20.0;

impl Fingerpaar {
    pub fn finger(&mut self, was: Finger, id: u64, x: f64, y: f64) -> Fingertat {
        if was == Finger::Unten {
            self.finger.retain(|f| f.0 != id);
            if self.finger.is_empty() {
                self.paar = false;
            }
            self.finger.push((id, x, y));
            return match self.lage() {
                _ if self.paar => Fingertat::Nichts,
                None => Fingertat::Unten,
                Some((mitte, _)) => {
                    self.paar = true;
                    Fingertat::Paar(mitte)
                }
            };
        }
        let Some(i) = self.finger.iter().position(|f| f.0 == id) else { return Fingertat::Nichts };
        if was != Finger::Bewegt {
            self.finger.remove(i);
            return match was {
                _ if self.paar => Fingertat::Nichts,
                Finger::Hoch => Fingertat::Hoch,
                _ => Fingertat::Abbruch,
            };
        }
        let vorher = self.lage();
        let (_, x0, y0) = std::mem::replace(&mut self.finger[i], (id, x, y));
        if (x, y) == (x0, y0) {
            return Fingertat::Nichts;
        }
        match (vorher, self.lage()) {
            _ if !self.paar => Fingertat::Bewegt(x - x0, y - y0),
            (Some((_, alt)), Some((mitte, neu))) => Fingertat::Rad(mitte, (alt / neu).ln() / 1.1f64.ln()),
            _ => Fingertat::Nichts,
        }
    }

    /// Alle Finger vergessen (Fokus weg); lag einer als Maustaste auf?
    pub fn los(&mut self) -> bool {
        let maus = !self.finger.is_empty() && !self.paar;
        *self = Fingerpaar::default();
        maus
    }

    /// Mitte und Abstand der ersten beiden Finger
    fn lage(&self) -> Option<((f64, f64), f64)> {
        let [(_, ax, ay), (_, bx, by), ..] = self.finger[..] else { return None };
        Some((((ax + bx) / 2.0, (ay + by) / 2.0), (ax - bx).hypot(ay - by).max(FINGERABSTAND_MIN)))
    }
}

/// Gerätepixel im Fenster → Spielfeld-Koordinaten (seitentreu eingepasst wie die Glut, `spielfeld()` in ui/src/herd.js).
pub fn spielfeld_punkt(px: f64, py: f64, ziel: (u32, u32), feld: (f64, f64)) -> (f64, f64) {
    let (b, h) = (ziel.0.max(1) as f64, ziel.1.max(1) as f64);
    let s = (b / feld.0).min(h / feld.1);
    let s = if s.is_finite() && s > 0.0 { s } else { 1.0 };
    let ox = (b - feld.0 * s) / 2.0;
    let oy = (h - feld.1 * s) / 2.0;
    ((px - ox) / s, (py - oy) / s)
}

/// `neu Herd(fuellen: ja)`: Das angegebene Spielfeld bleibt ganz sichtbar, eine Seite wächst, bis es das Ziel (Gerätepixel)
/// füllt – höchstens 4096, dann bleiben Ränder (gleich in ui/src/herd-touch.js).
pub fn fuellendes_feld(basis: (f64, f64), ziel: (u32, u32)) -> (f64, f64) {
    let (b, h) = (ziel.0.max(1) as f64, ziel.1.max(1) as f64);
    let s = (b / basis.0).min(h / basis.1);
    ((b / s).round().clamp(basis.0, 4096.0), (h / s).round().clamp(basis.1, 4096.0))
}

/// Anfangsgröße des Fensters (logische Pixel): das Spielfeld, bei Bedarf seitentreu auf 90 % des Bildschirms verkleinert.
pub fn fenstergroesse(feld: (f64, f64), bildschirm: Option<(f64, f64)>) -> (f64, f64) {
    let (b, h) = (feld.0.max(64.0), feld.1.max(64.0));
    match bildschirm {
        Some((mb, mh)) if mb > 0.0 && mh > 0.0 => {
            let s = (mb * 0.9 / b).min(mh * 0.9 / h).min(1.0);
            ((b * s).floor().max(64.0), (h * s).floor().max(64.0))
        }
        _ => (b, h),
    }
}

/// Zahl aus dem Ereignis-JSON des Moduls (`"breite":640`).
fn json_feld_zahl(json: &str, feld: &str) -> Option<f64> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    v.get(feld)?.as_f64()
}

pub fn json_feld_text(json: &str, feld: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    Some(v.get(feld)?.as_str()?.to_string())
}

/// Software-Adapter erzwungen? (`HERD_SOFTWARE=1`; `PIZZA_KEIN_DIALOG` = Tests/Agenten: nie die echte GPU.)
#[cfg(feature = "herd")]
fn nur_software() -> bool {
    std::env::var("HERD_SOFTWARE").map(|v| v == "1").unwrap_or(false) || crate::konsole::dialoge_unterdrueckt()
}

// ================================================================ Offscreen (`--herd-bilder`)

/// Bildnummer aus dem `bild`-Ereignis.
#[cfg(feature = "herd")]
fn bildnummer(json: &str) -> Option<u64> {
    json_feld_zahl(json, "bildnummer").filter(|n| *n >= 0.0 && n.fract() == 0.0).map(|n| n as u64)
}

/// RGBA8 (Zeilen von oben) als PNG.
#[cfg(feature = "herd")]
pub fn schreibe_png(pfad: &std::path::Path, breite: u32, hoehe: u32, rgba: &[u8]) -> std::io::Result<()> {
    let datei = std::fs::File::create(pfad)?;
    let mut enc = png::Encoder::new(std::io::BufWriter::new(datei), breite, hoehe);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    let mut w = enc.write_header().map_err(std::io::Error::other)?;
    w.write_image_data(rgba).map_err(std::io::Error::other)?;
    w.finish().map_err(std::io::Error::other)?;
    Ok(())
}

/// Offscreen-Renderer im Programm-Thread: zeichnet **jedes** Bild (Ressourcen kommen als Deltas) auf dem
/// Software-Adapter und speichert die gewählten (`nur`, sonst alle) als `<ordner>/bild-<nr>.png`.
#[cfg(feature = "herd")]
pub fn offscreen(ordner: PathBuf, nur: Option<Vec<u64>>, messung: Option<Arc<Messung>>) -> HerdAnbindung {
    let mut glut: Option<(Glut, u32, u32)> = None;
    let mut gescheitert = false;
    HerdAnbindung(Box::new(move |art, json, paket| match art {
        "fenster" => {
            glut = None;
            if gescheitert {
                return;
            }
            let b = json_feld_zahl(json, "breite").unwrap_or(640.0).clamp(1.0, 8192.0) as u32;
            let h = json_feld_zahl(json, "hoehe").unwrap_or(360.0).clamp(1.0, 8192.0) as u32;
            let opt = GlutOptionen { adapter: Adapter::Software, ..Default::default() };
            if let Some(m) = &messung {
                m.fenster();
            }
            let t = Instant::now();
            match Glut::neu(Ziel::Offscreen { breite: b, hoehe: h }, &opt) {
                Ok(g) => {
                    if let Some(m) = &messung {
                        m.glut_bereit(t.elapsed());
                    }
                    glut = Some((g, b, h))
                }
                Err(e) => {
                    gescheitert = true;
                    eprintln!("Herd-Bilder: keine Glut ({}) – es werden keine Bilder gespeichert.", e);
                }
            }
        }
        "bild" => {
            let (Some((g, b, h)), Some(p)) = (glut.as_mut(), paket) else { return };
            let t = Instant::now();
            let stat = match g.bild(p) {
                Ok(s) => s,
                Err(e) => {
                    eprintln!("Herd-Bilder: Bild nicht gezeichnet ({}).", e);
                    return;
                }
            };
            let nr = bildnummer(json).unwrap_or(0);
            if nur.as_ref().is_none_or(|n| n.contains(&nr)) {
                match g.lies_pixel() {
                    Ok(px) => {
                        let _ = std::fs::create_dir_all(&ordner);
                        let pfad = ordner.join(format!("bild-{}.png", nr));
                        if let Err(e) = schreibe_png(&pfad, *b, *h, &px) {
                            eprintln!("Herd-Bilder: {} nicht geschrieben ({}).", pfad.display(), e);
                        }
                    }
                    Err(e) => eprintln!("Herd-Bilder: Pixel nicht lesbar ({}).", e),
                }
            } else if messung.is_some() {
                let _ = g.warte();
            }
            if let Some(m) = &messung {
                m.glut(t.elapsed(), stat.draw_calls, stat.instanzen_2d, stat.instanzen_3d);
            }
        }
        "schliesse" => glut = None,
        _ => {}
    }))
}

/// Takte für `--herd-bilder` ohne `--ui-ereignisse`: `{"typ":"takt","anzahl":1}` bis Bild `bis`, danach `geschlossen`.
pub fn offscreen_takte(bis: u64) -> std::collections::VecDeque<String> {
    (0..bis.max(1)).map(|_| "{\"typ\":\"takt\",\"anzahl\":1}".to_string()).collect()
}

// ================================================================ Fenster

/// Vom Programm-Thread an den Hauptthread.
#[derive(Debug)]
pub enum AnFenster {
    /// `fuellen`: das Spielfeld wächst mit dem Fenster (`fuellendes_feld`, SPEC §18.1).
    Fenster { titel: String, breite: f64, hoehe: f64, fuellen: bool },
    /// `setzeTitel` am offenen Fenster.
    Titel(String),
    Bild(Vec<u8>),
    Schliesse,
    /// `herd.mausFangen(an)`: Wunsch des Programms (der nächste Klick fängt die Maus, `nein` gibt sie frei).
    Mausfang(bool),
    Fertig(i32),
}

/// Anbindung für `herd_senden`: übersetzt die Ereignisse des Moduls und gibt sie an `sende` (läuft im Programm-Thread).
pub fn anbindung(sende: impl Fn(AnFenster) + Send + 'static) -> HerdAnbindung {
    HerdAnbindung(Box::new(move |art, json, paket| {
        sende(match art {
            "fenster" => AnFenster::Fenster {
                titel: json_feld_text(json, "titel").unwrap_or_default(),
                breite: json_feld_zahl(json, "breite").unwrap_or(640.0),
                hoehe: json_feld_zahl(json, "hoehe").unwrap_or(360.0),
                fuellen: json.contains("\"fuellen\":true"),
            },
            "titel" => AnFenster::Titel(json_feld_text(json, "titel").unwrap_or_default()),
            "bild" => match paket {
                Some(b) => AnFenster::Bild(b.to_vec()),
                None => return,
            },
            "schliesse" => AnFenster::Schliesse,
            "mausfang" => AnFenster::Mausfang(json.contains("\"an\":true")),
            _ => return,
        });
    }))
}

/// Vorprüfung vor dem ersten Wasm-Befehl (K-130 wie K-096): Anzeige da, Tastaturbibliotheken da (Linux), Ereignisschleife
/// erzeugbar, Grafikadapter da.
/// `Err((meldung, detail))` → Abbruch mit Exit 2. Testhilfen: `PIZZA_TEST_OHNE_ANZEIGE=1`, `PIZZA_TEST_OHNE_GRAFIK=1`,
/// `PIZZA_TEST_OHNE_XKB=1` (vor jedem Zugriff auf Anzeige/GPU).
#[cfg(feature = "herd")]
pub fn vorpruefung() -> Result<EventLoop<AnFenster>, (&'static str, Option<String>)> {
    if std::env::var_os("PIZZA_TEST_OHNE_ANZEIGE").is_some() {
        return Err((crate::anzeige::HERD_KEINE_ANZEIGE, Some("PIZZA_TEST_OHNE_ANZEIGE".into())));
    }
    if std::env::var_os("PIZZA_TEST_OHNE_GRAFIK").is_some() {
        return Err((crate::anzeige::HERD_KEINE_GRAFIK, Some("PIZZA_TEST_OHNE_GRAFIK".into())));
    }
    if std::env::var_os("PIZZA_TEST_OHNE_XKB").is_some() {
        return Err((crate::anzeige::HERD_KEIN_XKB, Some("PIZZA_TEST_OHNE_XKB".into())));
    }
    if !crate::anzeige::anzeige_vorhanden() {
        return Err((crate::anzeige::HERD_KEINE_ANZEIGE, None));
    }
    #[cfg(target_os = "linux")]
    xkb_da().map_err(|d| (crate::anzeige::HERD_KEIN_XKB, Some(d)))?;
    let el = EventLoop::<AnFenster>::with_user_event().build().map_err(|e| (crate::anzeige::HERD_KEINE_ANZEIGE, Some(e.to_string())))?;
    adapter_da().map_err(|d| (crate::anzeige::HERD_KEINE_GRAFIK, Some(d)))?;
    Ok(el)
}

/// Lassen sich die Tastaturbibliotheken laden, die winit per `dlopen` holt? Fehlt eine, bricht winit mit einer Panik ab statt
/// mit einem Fehler – deshalb vorher nachsehen. libxkbcommon-x11 nur unter X11 (winit nimmt Wayland, sobald es da ist).
#[cfg(all(feature = "herd", target_os = "linux"))]
fn xkb_da() -> Result<(), String> {
    use std::ffi::{c_char, c_int, c_void, CStr};
    extern "C" {
        fn dlopen(datei: *const c_char, flags: c_int) -> *mut c_void;
    }
    const RTLD_NOW: c_int = 2;
    let laedt = |n: &CStr| !unsafe { dlopen(n.as_ptr(), RTLD_NOW) }.is_null();
    let gesetzt = |n: &str| std::env::var_os(n).is_some_and(|v| !v.is_empty());
    let x11 = !gesetzt("WAYLAND_DISPLAY") && !gesetzt("WAYLAND_SOCKET");
    if !laedt(c"libxkbcommon.so.0") && !laedt(c"libxkbcommon.so") {
        return Err("libxkbcommon.so.0 lässt sich nicht laden".into());
    }
    if x11 && !laedt(c"libxkbcommon-x11.so.0") && !laedt(c"libxkbcommon-x11.so") {
        return Err("libxkbcommon-x11.so.0 lässt sich nicht laden".into());
    }
    Ok(())
}

/// Gibt es irgendeinen Grafikadapter (GPU oder Software)? Wegwerf-Instanz, ohne Fläche, ohne Zeichnen.
#[cfg(feature = "herd")]
fn adapter_da() -> Result<(), String> {
    use herd_glut::wgpu;
    let mut d = wgpu::InstanceDescriptor::new_without_display_handle();
    let standard = if cfg!(windows) {
        wgpu::Backends::DX12
    } else if cfg!(target_os = "linux") {
        wgpu::Backends::VULKAN | wgpu::Backends::GL
    } else {
        wgpu::Backends::PRIMARY
    };
    d.backends = wgpu::Backends::from_env().unwrap_or(standard);
    let inst = wgpu::Instance::new(d);
    let mut fehler = Vec::new();
    for software in [nur_software(), true] {
        let r = pollster::block_on(inst.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: if software { wgpu::PowerPreference::LowPower } else { wgpu::PowerPreference::HighPerformance },
            force_fallback_adapter: software,
            compatible_surface: None,
            ..Default::default()
        }));
        match r {
            Ok(_) => return Ok(()),
            Err(e) => fehler.push(e.to_string()),
        }
    }
    Err(fehler.join("; "))
}

/// Führt `lauf` im Programm-Thread aus und betreibt das Herd-Fenster im Hauptthread (kehrt bei Erfolg nie zurück:
/// Programmende beendet den Prozess mit seinem Exit-Code). `lauf` bekommt die Ereignisquelle und die Anbindung.
#[cfg(feature = "herd")]
pub fn starte<F>(el: EventLoop<AnFenster>, debug: bool, messung: Option<Arc<Messung>>, lauf: F) -> i32
where
    F: FnOnce(Ui, HerdAnbindung) -> i32 + Send + 'static,
{
    let proxy = el.create_proxy();
    let (von_tx, von_rx) = mpsc::channel::<String>();
    let ui = Ui::Fenster { an: Box::new(|_| {}), von: von_rx };
    let p = proxy.clone();
    let anbindung = anbindung(move |n| {
        let _ = p.send_event(n);
    });
    let fertig = proxy.clone();
    let _programm = thread::Builder::new()
        .name("pizza-programm".into())
        .stack_size(16 * 1024 * 1024)
        .spawn(move || {
            let code = lauf(ui, anbindung);
            let _ = fertig.send_event(AnFenster::Fertig(code));
        })
        .expect("Programm-Thread");
    let mut app = App {
        von: von_tx,
        debug,
        messung,
        unsichtbar: std::env::var_os("PIZZA_HERD_UNSICHTBAR").is_some() || crate::konsole::dialoge_unterdrueckt(),
        fenster: None,
        glut: None,
        feld: (640.0, 360.0),
        basis: None,
        takt: Taktgeber::default(),
        eingabe: Eingabe::default(),
        tasten: HashMap::new(),
        paket: None,
        ausstehend: false,
        zu: false,
        gezeigt: false,
        fang_wunsch: false,
        finger: Fingerpaar::default(),
        zeiger: None,
    };
    if let Err(e) = el.run_app(&mut app) {
        return crate::anzeige::abbruch(crate::anzeige::HERD_FENSTER_FEHLGESCHLAGEN, Some(&e.to_string()), debug);
    }
    1
}

#[cfg(feature = "herd")]
struct App {
    /// Ereignisse an das Programm (`herd_warte`).
    von: Sender<String>,
    debug: bool,
    messung: Option<Arc<Messung>>,
    unsichtbar: bool,
    fenster: Option<Arc<Window>>,
    glut: Option<Glut>,
    feld: (f64, f64),
    /// Angegebenes Spielfeld bei `fuellen: ja`.
    basis: Option<(f64, f64)>,
    takt: Taktgeber,
    eingabe: Eingabe,
    /// Gedrückte Tasten nach physischer Taste → Name beim Drücken (Loslassen trifft dieselbe Taste, auch wenn sich
    /// der logische Name inzwischen geändert hat, z. B. Umschalt losgelassen).
    tasten: HashMap<PhysicalKey, String>,
    /// Empfangenes, noch nicht gezeichnetes Bildpaket.
    paket: Option<Vec<u8>>,
    /// Takt angefordert, Bild noch nicht da.
    ausstehend: bool,
    /// `geschlossen` schon gesendet.
    zu: bool,
    /// Erstes Bild des Fensters gezeichnet (Fenster sichtbar, Takt-Uhr läuft).
    gezeigt: bool,
    /// Das Programm will die Maus fangen (`herd.mausFangen`).
    fang_wunsch: bool,
    finger: Fingerpaar,
    /// Letzte Zeigerlage (Gerätepixel) für die Bewegung ohne Mausfang.
    zeiger: Option<PhysicalPosition<f64>>,
}

/// Abbruch: Meldung (ohne Terminal als Meldungsfenster, außer `PIZZA_KEIN_DIALOG`), Exit 2 – sofort, damit der
/// Programm-Thread nicht ohne Fenster weiterläuft (K-130/K-096).
#[cfg(feature = "herd")]
fn abbruch_sofort(meldung: &str, detail: &str, debug: bool) -> ! {
    let code = crate::anzeige::abbruch(meldung, Some(detail), debug);
    let _ = std::io::stdout().flush();
    let _ = std::io::stderr().flush();
    std::process::exit(code);
}

#[cfg(feature = "herd")]
impl App {
    fn oeffne(&mut self, el: &ActiveEventLoop, titel: &str, breite: f64, hoehe: f64, fuellen: bool) {
        self.schliesse();
        self.feld = (breite.max(1.0), hoehe.max(1.0));
        self.basis = fuellen.then_some(self.feld);
        let bildschirm = el.primary_monitor().map(|m| {
            let s = m.scale_factor().max(0.1);
            (m.size().width as f64 / s, m.size().height as f64 / s)
        });
        let (b, h) = fenstergroesse(self.feld, bildschirm);
        let attr = Window::default_attributes().with_title(titel).with_inner_size(LogicalSize::new(b, h)).with_visible(false);
        let fenster = match el.create_window(attr) {
            Ok(f) => Arc::new(f),
            Err(e) => abbruch_sofort(crate::anzeige::HERD_FENSTER_FEHLGESCHLAGEN, &e.to_string(), self.debug),
        };
        let groesse = fenster.inner_size();
        let ziel = |f: &Arc<Window>| Ziel::Fenster { fenster: f.clone(), breite: groesse.width.max(1), hoehe: groesse.height.max(1) };
        let mut opt = GlutOptionen { adapter: Adapter::Gpu, vsync: true, ..Default::default() };
        if nur_software() {
            opt.adapter = Adapter::Software;
        }
        if let Some(m) = &self.messung {
            m.fenster();
        }
        let t_glut = Instant::now();
        let glut = match Glut::neu(ziel(&fenster), &opt) {
            Ok(g) => g,
            // Keine (passende) GPU → Software-Rückfall (WARP/lavapipe), sonst Meldung + Exit 2.
            Err(e1) => {
                opt.adapter = Adapter::Software;
                match Glut::neu(ziel(&fenster), &opt) {
                    Ok(g) => g,
                    Err(e2) => abbruch_sofort(crate::anzeige::HERD_KEINE_GRAFIK, &format!("{}; {}", e1, e2), self.debug),
                }
            }
        };
        if let Some(m) = &self.messung {
            m.glut_bereit(t_glut.elapsed());
        }
        // sichtbar erst mit dem ersten Bild (`zeige`) – kein leeres Fenster, während Programm und Ressourcen anlaufen
        self.gezeigt = false;
        self.glut = Some(glut);
        self.fenster = Some(fenster);
        self.takt.zuruecksetzen();
        self.eingabe = Eingabe::default();
        self.fuelle(groesse);
        self.finger.los();
        self.zeiger = None;
        self.tasten.clear();
        self.paket = None;
        self.ausstehend = false;
        self.zu = false;
        self.takt_anfordern(el);
    }

    /// Nach dem ersten gezeichneten Bild: Fenster zeigen, die Takt-Uhr beginnt (Anlauf).
    fn zeige(&mut self) {
        if self.gezeigt {
            return;
        }
        self.gezeigt = true;
        self.takt.erstes_bild(Instant::now());
        if let Some(f) = self.fenster.as_ref().filter(|_| !self.unsichtbar) {
            f.set_visible(true);
            f.focus_window();
        }
    }

    /// Maus fangen: Zeiger festhalten (Locked, sonst Confined) und ausblenden. Scheitert beides, bleibt sie frei.
    fn fange_maus(&mut self) {
        let Some(f) = self.fenster.as_ref() else { return };
        let ok = f.set_cursor_grab(CursorGrabMode::Locked).or_else(|_| f.set_cursor_grab(CursorGrabMode::Confined)).is_ok();
        if ok {
            f.set_cursor_visible(false);
            self.eingabe.fang();
        }
    }

    /// Mausfang lösen (Esc, Fokusverlust, `mausFangen(nein)`, Fenster zu).
    fn gib_maus_frei(&mut self) {
        if !self.eingabe.gefangen {
            return;
        }
        self.eingabe.gefangen = false;
        self.zeiger = None;
        if let Some(f) = self.fenster.as_ref() {
            let _ = f.set_cursor_grab(CursorGrabMode::None);
            f.set_cursor_visible(true);
        }
    }

    fn schliesse(&mut self) {
        self.gib_maus_frei();
        self.glut = None;
        if let Some(f) = self.fenster.take() {
            f.set_visible(false);
        }
        self.paket = None;
    }

    /// Nächsten Takt anfordern, sobald er fällig ist (sonst Weckzeit setzen).
    fn takt_anfordern(&mut self, el: &ActiveEventLoop) {
        if self.ausstehend || self.zu || self.glut.is_none() {
            return;
        }
        match self.takt.anfordern(Instant::now()) {
            Some(n) => {
                let json = self.eingabe.takt_json(n);
                if self.von.send(json).is_ok() {
                    self.ausstehend = true;
                }
                el.set_control_flow(ControlFlow::Wait);
            }
            None => {
                if let Some(t) = self.takt.faellig() {
                    el.set_control_flow(ControlFlow::WaitUntil(t));
                }
            }
        }
    }

    fn zeichne(&mut self) {
        let (Some(g), Some(p)) = (self.glut.as_mut(), self.paket.take()) else { return };
        let t = Instant::now();
        match g.bild(&p) {
            Ok(stat) => {
                if let Some(m) = &self.messung {
                    m.glut(t.elapsed(), stat.draw_calls, stat.instanzen_2d, stat.instanzen_3d);
                }
            }
            Err(e) => {
                // wie im Browser: Meldung, Fenster zu, das Programm bekommt `geschlossen`
                eprintln!("Der Herd konnte nicht zeichnen: {}", e);
                self.schliesse();
                self.geschlossen();
            }
        }
    }

    fn geschlossen(&mut self) {
        if !self.zu {
            self.zu = true;
            let _ = self.von.send(GESCHLOSSEN.to_string());
        }
    }

    /// `fuellen: ja`: Spielfeld an die Fenstergröße anpassen und dem Programm mit dem nächsten Takt melden.
    fn fuelle(&mut self, g: PhysicalSize<u32>) {
        if let (Some(basis), true) = (self.basis, g.width > 0 && g.height > 0) {
            self.feld = fuellendes_feld(basis, (g.width, g.height));
            self.eingabe.feld = Some(self.feld);
        }
    }

    fn punkt(&self, p: PhysicalPosition<f64>) -> (f64, f64) {
        let groesse = self.fenster.as_ref().map(|f| f.inner_size()).unwrap_or(PhysicalSize::new(1, 1));
        spielfeld_punkt(p.x, p.y, (groesse.width, groesse.height), self.feld)
    }
}

#[cfg(feature = "herd")]
impl ApplicationHandler<AnFenster> for App {
    fn resumed(&mut self, _el: &ActiveEventLoop) {}

    fn user_event(&mut self, el: &ActiveEventLoop, e: AnFenster) {
        match e {
            AnFenster::Fenster { titel, breite, hoehe, fuellen } => self.oeffne(el, &titel, breite, hoehe, fuellen),
            AnFenster::Titel(t) => {
                // Hat der Nutzer das Fenster eben geschlossen (`geschlossen` ist unterwegs), bleibt es zu.
                if let Some(f) = self.fenster.as_ref() {
                    f.set_title(&t);
                }
            }
            AnFenster::Bild(p) => {
                // Zeichnen und präsentieren (vsync), danach den nächsten Takt anfordern (HERD.md §7.1).
                self.ausstehend = false;
                if self.fenster.is_some() {
                    self.paket = Some(p);
                    self.zeichne();
                    if self.glut.is_some() {
                        self.zeige();
                    }
                    self.takt_anfordern(el);
                }
            }
            AnFenster::Schliesse => {
                self.schliesse();
                self.ausstehend = false;
            }
            AnFenster::Mausfang(an) => {
                self.fang_wunsch = an;
                if !an {
                    self.gib_maus_frei();
                }
            }
            AnFenster::Fertig(code) => {
                // Programmende = Fenster zu, Prozess endet mit dem Exit-Code des Programms.
                self.schliesse();
                let _ = std::io::stdout().flush();
                let _ = std::io::stderr().flush();
                std::process::exit(code & 0xff);
            }
        }
    }

    fn window_event(&mut self, _el: &ActiveEventLoop, _id: WindowId, e: WindowEvent) {
        match e {
            WindowEvent::Resized(g) => {
                if let Some(glut) = self.glut.as_mut() {
                    glut.groesse(g.width.max(1), g.height.max(1));
                }
                self.fuelle(g);
            }
            WindowEvent::CloseRequested => {
                self.schliesse();
                self.geschlossen();
            }
            WindowEvent::Focused(false) => {
                self.gib_maus_frei();
                self.finger.los();
                self.eingabe.loslassen();
            }
            WindowEvent::KeyboardInput { event, is_synthetic, .. } => {
                if event.repeat || self.eingabe.vor_fokus(event.physical_key, event.state == ElementState::Pressed, is_synthetic) {
                    return;
                }
                // Esc gibt die gefangene Maus frei und geht nicht ans Programm (wie der Browser)
                if self.eingabe.gefangen && event.state == ElementState::Pressed && event.logical_key == Key::Named(NamedKey::Escape) {
                    self.gib_maus_frei();
                    return;
                }
                match event.state {
                    ElementState::Pressed => {
                        if let Some(n) = tastenname(&event.logical_key) {
                            self.eingabe.taste(&n, true);
                            self.tasten.insert(event.physical_key, n);
                        }
                    }
                    ElementState::Released => {
                        if let Some(n) = self.tasten.remove(&event.physical_key).or_else(|| tastenname(&event.logical_key)) {
                            self.eingabe.taste(&n, false);
                        }
                    }
                }
            }
            WindowEvent::CursorMoved { position, .. } => {
                // gefangen: Lage bleibt stehen, die Bewegung kommt roh aus `device_event`
                if self.eingabe.gefangen {
                    return;
                }
                if let (Some(alt), Some(f)) = (self.zeiger, self.fenster.as_ref()) {
                    let s = f.scale_factor().max(0.1);   // Gerätepixel → logische Pixel (wie movementX im Browser)
                    self.eingabe.bewegung((position.x - alt.x) / s, (position.y - alt.y) / s);
                }
                self.zeiger = Some(position);
                self.eingabe.maus = self.punkt(position);
            }
            WindowEvent::CursorLeft { .. } => self.zeiger = None,
            WindowEvent::MouseWheel { delta, .. } => {
                let s = self.fenster.as_ref().map(|f| f.scale_factor()).unwrap_or(1.0).max(0.1);
                match delta {
                    MouseScrollDelta::LineDelta(_, y) => self.eingabe.raste(-y as f64),
                    MouseScrollDelta::PixelDelta(p) => self.eingabe.rad(-p.y / s / 100.0),
                }
            }
            WindowEvent::MouseInput { state, button, .. } => {
                let bit = match button {
                    MouseButton::Left => 1,
                    MouseButton::Right => 2,
                    MouseButton::Middle => 4,
                    _ => 0,
                };
                if bit == 0 {
                    return;
                }
                // der Klick ins Bild fängt die Maus (wie im Browser); er kommt wie jeder Klick an – `gefangen` erst im nächsten Takt
                if state == ElementState::Pressed && self.fang_wunsch && !self.eingabe.gefangen {
                    self.fange_maus();
                }
                self.eingabe.knopf(bit, state == ElementState::Pressed);
            }
            WindowEvent::Touch(t) => {
                let was = match t.phase {
                    TouchPhase::Started => Finger::Unten,
                    TouchPhase::Moved => Finger::Bewegt,
                    TouchPhase::Ended => Finger::Hoch,
                    TouchPhase::Cancelled => Finger::Abbruch,
                };
                let tat = self.finger.finger(was, t.id, t.location.x, t.location.y);
                let stelle = match tat {
                    Fingertat::Nichts => return,
                    Fingertat::Paar((x, y)) | Fingertat::Rad((x, y), _) => PhysicalPosition::new(x, y),
                    _ => t.location,
                };
                self.eingabe.maus = self.punkt(stelle);
                match tat {
                    Fingertat::Unten => self.eingabe.knopf(1, true),
                    Fingertat::Hoch => self.eingabe.knopf(1, false),
                    Fingertat::Abbruch => self.eingabe.loslassen(),
                    Fingertat::Paar(_) => self.eingabe.knopf_zurueck(1),
                    Fingertat::Rad(_, r) => self.eingabe.rad(r),
                    Fingertat::Nichts | Fingertat::Bewegt(..) => {}
                }
            }
            _ => {}
        }
    }

    fn device_event(&mut self, _el: &ActiveEventLoop, _id: DeviceId, e: DeviceEvent) {
        // Rohbewegung der Maus nur, solange sie gefangen ist (sonst zählt die Zeigerbewegung im Fenster)
        match e {
            DeviceEvent::MouseMotion { delta } if self.eingabe.gefangen => self.eingabe.bewegung(delta.0, delta.1),
            // Knopfnummern sind je System verschieden, 4 … 7 = Rad gilt nur unter X11
            DeviceEvent::Button { button: 4..=7, state } if cfg!(target_os = "linux") => {
                self.eingabe.rad_knopf(state == ElementState::Pressed);
            }
            _ => {}
        }
    }

    fn about_to_wait(&mut self, el: &ActiveEventLoop) {
        // Wartezeit auf den nächsten Takt abgelaufen (schneller als 60 Hz) → jetzt anfordern.
        if !self.ausstehend && self.paket.is_none() {
            if let Some(t) = self.takt.faellig() {
                if Instant::now() >= t {
                    self.takt_anfordern(el);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takt_nach_pause_holt_nichts_nach() {
        let mut t = Taktgeber::default();
        let t0 = Instant::now();
        assert_eq!(t.anfordern(t0), Some(1));
        t.erstes_bild(t0);
        assert_eq!(t.anfordern(t0 + SCHRITT), Some(1));
        let spaeter = t0 + Duration::from_secs(60);
        t.weiter(spaeter);
        assert_eq!(t.anfordern(spaeter), Some(1));
        assert_eq!(t.anfordern(spaeter), None);
        assert_eq!(t.anfordern(spaeter + SCHRITT), Some(1));
    }

    #[cfg(feature = "herd")]
    #[test]
    fn tastennamen_wie_k110() {
        assert_eq!(tastenname(&Key::Named(NamedKey::Space)).as_deref(), Some("Leertaste"));
        assert_eq!(tastenname(&Key::Named(NamedKey::ArrowLeft)).as_deref(), Some("Links"));
        assert_eq!(tastenname(&Key::Named(NamedKey::ArrowDown)).as_deref(), Some("Runter"));
        assert_eq!(tastenname(&Key::Named(NamedKey::Backspace)).as_deref(), Some("Rücktaste"));
        assert_eq!(tastenname(&Key::Named(NamedKey::PageDown)).as_deref(), Some("BildRunter"));
        assert_eq!(tastenname(&Key::Named(NamedKey::Enter)).as_deref(), Some("Enter"));
        assert_eq!(tastenname(&Key::Named(NamedKey::Escape)).as_deref(), Some("Escape"));
        assert_eq!(tastenname(&Key::Named(NamedKey::F5)).as_deref(), Some("F5"));
        assert_eq!(tastenname(&Key::Character("a".into())).as_deref(), Some("a"));
        assert_eq!(tastenname(&Key::Character("Ä".into())).as_deref(), Some("Ä"));
        assert_eq!(tastenname(&Key::Character(" ".into())).as_deref(), Some("Leertaste"));
        assert_eq!(tastenname(&Key::Named(NamedKey::Shift)).as_deref(), Some("Umschalt"));
        assert_eq!(tastenname(&Key::Named(NamedKey::Control)).as_deref(), Some("Strg"));
        assert_eq!(tastenname(&Key::Named(NamedKey::Alt)).as_deref(), Some("Alt"));
        assert_eq!(tastenname(&Key::Named(NamedKey::Super)), None);
        assert_eq!(tastenname(&Key::Named(NamedKey::CapsLock)), None);
        assert_eq!(tastenname(&Key::Dead(Some('^'))), None);
    }

    #[test]
    fn takt_nachholen_hoechstens_vier() {
        let mut t = Taktgeber::default();
        let t0 = Instant::now();
        assert_eq!(t.anfordern(t0), Some(1));
        // zu früh
        assert_eq!(t.anfordern(t0 + Duration::from_millis(5)), None);
        assert_eq!(t.faellig(), Some(t0 + SCHRITT));
        // genau ein Takt später
        assert_eq!(t.anfordern(t0 + SCHRITT), Some(1));
        // 2 Takte Rückstand
        assert_eq!(t.anfordern(t0 + SCHRITT * 3), Some(2));
        // weit zurück: höchstens 4, Rest verfällt
        assert_eq!(t.anfordern(t0 + SCHRITT * 30), Some(4));
        assert_eq!(t.anfordern(t0 + SCHRITT * 31), Some(1));
    }

    #[test]
    fn takt_anlauf_holt_nichts_nach() {
        let mut t = Taktgeber::default();
        let t0 = Instant::now();
        assert_eq!(t.anfordern(t0), Some(1));
        // das erste Bild braucht lange (Programmstart, Hochladen) – erst danach beginnt die Uhr
        let gezeigt = t0 + Duration::from_millis(300);
        t.erstes_bild(gezeigt);
        assert_eq!(t.anfordern(gezeigt), None);
        assert_eq!(t.faellig(), Some(gezeigt - SCHRITT / 2 + SCHRITT));
        assert_eq!(t.anfordern(gezeigt + SCHRITT), Some(1));
        // nur einmal je Fenster: später gilt die Nachholregel wieder
        t.erstes_bild(gezeigt + SCHRITT * 10);
        assert_eq!(t.anfordern(gezeigt + SCHRITT * 4), Some(3));
        t.zuruecksetzen();
        t.erstes_bild(t0); // ohne angeforderten Takt: nichts
        assert_eq!(t.anfordern(t0 + SCHRITT), Some(1));
    }

    #[test]
    fn takt_json_mit_kurz_gedrueckt() {
        let mut e = Eingabe::default();
        assert_eq!(e.takt_json(1), "{\"typ\":\"takt\",\"anzahl\":1,\"tasten\":[],\"maus\":[0,0],\"knoepfe\":0}");
        e.taste("Rechts", true);
        e.taste("Leertaste", true);
        e.taste("Leertaste", false); // kurz gedrückt: kommt einmal mit
        e.knopf(1, true);
        e.knopf(1, false);
        e.maus = (12.5, 3.0);
        assert_eq!(
            e.takt_json(2),
            "{\"typ\":\"takt\",\"anzahl\":2,\"tasten\":[\"Rechts\",\"Leertaste\"],\"maus\":[12.5,3],\"knoepfe\":1}"
        );
        assert_eq!(e.takt_json(1), "{\"typ\":\"takt\",\"anzahl\":1,\"tasten\":[\"Rechts\"],\"maus\":[12.5,3],\"knoepfe\":0}");
        e.knopf(2, true);
        e.loslassen();
        assert_eq!(e.takt_json(1), "{\"typ\":\"takt\",\"anzahl\":1,\"tasten\":[],\"maus\":[12.5,3],\"knoepfe\":2}");
        assert_eq!(e.takt_json(1), "{\"typ\":\"takt\",\"anzahl\":1,\"tasten\":[],\"maus\":[12.5,3],\"knoepfe\":0}");
    }

    #[test]
    fn takt_json_mit_bewegung_rad_und_fang() {
        let mut e = Eingabe::default();
        e.bewegung(3.0, -2.0);
        e.bewegung(1.5, 0.0);
        e.bewegung(f64::NAN, 1.0); // ungültig: verworfen
        e.rad(1.0);
        e.gefangen = true;
        assert_eq!(
            e.takt_json(2),
            "{\"typ\":\"takt\",\"anzahl\":2,\"tasten\":[],\"maus\":[0,0],\"knoepfe\":0,\"bewegung\":[4.5,-2],\"rad\":1,\"gefangen\":true}"
        );
        // Summen zurückgesetzt, gefangen nur bei Wechsel
        assert_eq!(e.takt_json(1), "{\"typ\":\"takt\",\"anzahl\":1,\"tasten\":[],\"maus\":[0,0],\"knoepfe\":0}");
        e.gefangen = false;
        assert_eq!(e.takt_json(1), "{\"typ\":\"takt\",\"anzahl\":1,\"tasten\":[],\"maus\":[0,0],\"knoepfe\":0,\"gefangen\":false}");
    }

    #[test]
    fn fang_meldet_erst_der_takt_nach_dem_klick() {
        // SPEC §18.3: `mausGefangen()` ist im Takt des fangenden Klicks noch nein
        let mut e = Eingabe::default();
        e.fang();
        e.knopf(1, true);
        assert_eq!(e.takt_json(1), "{\"typ\":\"takt\",\"anzahl\":1,\"tasten\":[],\"maus\":[0,0],\"knoepfe\":1}");
        assert_eq!(e.takt_json(1), "{\"typ\":\"takt\",\"anzahl\":1,\"tasten\":[],\"maus\":[0,0],\"knoepfe\":1,\"gefangen\":true}");
        e.gefangen = false;
        assert!(e.takt_json(1).ends_with(",\"gefangen\":false}"));
        // gleich wieder frei: es gibt nichts zu melden
        e.fang();
        e.gefangen = false;
        assert!(!e.takt_json(1).contains("gefangen"));
        assert!(!e.takt_json(1).contains("gefangen"));
    }

    #[test]
    fn vor_dem_fokus_gehaltene_taste_gilt_erst_neu_gedrueckt() {
        use winit::keyboard::KeyCode;
        let mut e = Eingabe::default();
        let a = PhysicalKey::Code(KeyCode::KeyA);
        assert!(!e.vor_fokus(a, true, false)); // wirklich gedrückt
        e.loslassen();
        assert!(e.vor_fokus(a, true, true)); // Fokus zurück: künstlich gedrückt …
        assert!(e.vor_fokus(a, true, false)); // … und die Wiederholung der gehaltenen Taste
        assert!(!e.vor_fokus(PhysicalKey::Code(KeyCode::KeyB), true, false));
        assert!(!e.vor_fokus(a, false, false));
        assert!(!e.vor_fokus(a, true, false)); // neu gedrückt
        // Fokus wieder weg, dort losgelassen: das nächste Drücken zählt
        assert!(e.vor_fokus(a, true, true));
        e.loslassen();
        assert!(!e.vor_fokus(a, true, false));
    }

    #[test]
    fn rad_als_knopf_zaehlt_je_raste_einmal() {
        let mut e = Eingabe::default();
        // XTEST: roh gedrückt, Raste, roh losgelassen, Raste (Nachhall)
        for _ in 0..2 {
            e.rad_knopf(true);
            e.raste(-1.0);
            e.rad_knopf(false);
            e.raste(-1.0);
        }
        assert!(e.takt_json(1).contains("\"rad\":-2"));
        // Maus mit Rollachse: nur Rasten
        e.raste(1.0);
        e.raste(1.0);
        assert!(e.takt_json(1).contains("\"rad\":2"));
    }

    #[test]
    fn fuellendes_feld_laesst_die_angabe_ganz_und_waechst() {
        let f = |ziel| fuellendes_feld((360.0, 640.0), ziel);
        assert_eq!(f((1080, 1920)), (360.0, 640.0));
        assert_eq!(f((1080, 2340)), (360.0, 780.0));
        assert_eq!(f((2340, 1080)), (1387.0, 640.0));
        assert_eq!(f((4000, 100)), (4096.0, 640.0));
        let mut e = Eingabe { feld: Some(f((1080, 2340))), ..Default::default() };
        assert!(e.takt_json(1).contains(",\"feld\":[360,780]"));
        assert!(!e.takt_json(1).contains("feld"));
    }

    #[test]
    fn zwei_finger_sind_das_mausrad() {
        use Finger::*;
        // dieselben Fälle wie in ui/test/herd-zeichner.mjs
        let mut p = Fingerpaar::default();
        assert_eq!(p.finger(Unten, 7, 100.0, 100.0), Fingertat::Unten);
        assert_eq!(p.finger(Bewegt, 7, 110.0, 95.0), Fingertat::Bewegt(10.0, -5.0));
        assert_eq!(p.finger(Unten, 9, 210.0, 95.0), Fingertat::Paar((160.0, 95.0)));
        // auseinander = vom Nutzer weg: 100 → 121 sind zwei Rasten
        let Fingertat::Rad(mitte, r) = p.finger(Bewegt, 9, 231.0, 95.0) else { panic!() };
        assert!(mitte == (170.5, 95.0) && (r + 2.0).abs() < 1e-9, "{:?} {}", mitte, r);
        assert_eq!(p.finger(Bewegt, 9, 231.0, 95.0), Fingertat::Nichts, "steht still");
        // beide wandern: nur der Zeiger; ein dritter zählt nicht
        let (a, b) = (p.finger(Bewegt, 7, 110.0, 195.0), p.finger(Bewegt, 9, 231.0, 195.0));
        let (Fingertat::Rad(_, r1), Fingertat::Rad(m, r2)) = (a, b) else { panic!() };
        assert!((r1 + r2).abs() < 1e-9 && m == (170.5, 195.0));
        assert_eq!(p.finger(Unten, 3, 0.0, 0.0), Fingertat::Nichts);
        // Fingerwechsel: der neue Abstand ist keine Bewegung
        assert_eq!(p.finger(Hoch, 9, 231.0, 195.0), Fingertat::Nichts);
        let Fingertat::Rad(_, r) = p.finger(Bewegt, 3, 0.0, 0.5) else { panic!() };
        assert!(r.abs() < 0.1, "{}", r);
        // der letzte zieht und klickt nicht mehr
        assert_eq!(p.finger(Abbruch, 3, 0.0, 0.0), Fingertat::Nichts);
        assert_eq!(p.finger(Bewegt, 7, 0.0, 0.0), Fingertat::Nichts);
        assert_eq!(p.finger(Hoch, 7, 0.0, 0.0), Fingertat::Nichts);
        assert_eq!(p.finger(Unten, 7, 5.0, 5.0), Fingertat::Unten);
        assert!(p.los() && !p.los());
        assert_eq!(p.finger(Hoch, 7, 5.0, 5.0), Fingertat::Nichts);
        // fast übereinander: kein Sprung
        p.finger(Unten, 1, 0.0, 0.0);
        p.finger(Unten, 2, 1.0, 0.0);
        assert_eq!(p.finger(Bewegt, 2, 15.0, 0.0), Fingertat::Rad((7.5, 0.0), 0.0));
        assert!(!p.los());
    }

    #[test]
    fn zurueckgenommener_knopf_ist_kein_klick() {
        let mut e = Eingabe::default();
        e.knopf(1, true);
        e.knopf(2, true);
        e.knopf_zurueck(1);
        assert!(e.takt_json(1).contains("\"knoepfe\":2"));
        e.knopf(1, true);
        assert!(e.takt_json(1).contains("\"knoepfe\":3"));
        e.knopf_zurueck(1);
        assert!(e.takt_json(1).contains("\"knoepfe\":2"));
    }

    #[test]
    fn spielfeld_seitentreu_mit_raendern() {
        // Fenster 1000 × 400 für Spielfeld 640 × 360: Skalierung 400/360, Rand links/rechts
        let s = 400.0 / 360.0;
        let ox = (1000.0 - 640.0 * s) / 2.0;
        let (x, y) = spielfeld_punkt(ox, 0.0, (1000, 400), (640.0, 360.0));
        assert!(x.abs() < 1e-9 && y.abs() < 1e-9);
        let (x, y) = spielfeld_punkt(500.0, 200.0, (1000, 400), (640.0, 360.0));
        assert!((x - 320.0).abs() < 1e-9 && (y - 180.0).abs() < 1e-9);
        // HiDPI: doppelte Gerätepixel → gleiche Spielfeld-Koordinaten
        let (x, y) = spielfeld_punkt(640.0, 360.0, (1280, 720), (640.0, 360.0));
        assert!((x - 320.0).abs() < 1e-9 && (y - 180.0).abs() < 1e-9);
    }

    #[test]
    fn fenstergroesse_passt_auf_den_bildschirm() {
        assert_eq!(fenstergroesse((640.0, 360.0), Some((1920.0, 1080.0))), (640.0, 360.0));
        assert_eq!(fenstergroesse((4000.0, 1000.0), Some((2000.0, 1000.0))), (1800.0, 450.0));
        assert_eq!(fenstergroesse((640.0, 360.0), None), (640.0, 360.0));
    }

    #[test]
    fn offscreen_takte_bis_bild() {
        let t = offscreen_takte(3);
        assert_eq!(t.len(), 3);
        assert_eq!(t[0], "{\"typ\":\"takt\",\"anzahl\":1}");
    }
}
