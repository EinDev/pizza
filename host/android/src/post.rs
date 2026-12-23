//! Postfach Rust → Java: jeder Faden darf senden, **nur der UI-Faden** holt ab (`Kern.leeren`).
//!
//! Beim Übergang leer → nicht leer ruft das Postfach `wecken` (Java: ein Auftrag an den Haupt-Looper). Ohne Activity bleibt
//! alles liegen; eine neue Activity bekommt ohnehin zuerst den vollen Stand (`Lauf::verbinde`). Deshalb hier nur Zustände und
//! „da ist etwas“, keine Mengen: Text der Konsole holt sich die Ansicht aus der Mitschrift.

use std::collections::VecDeque;
use std::ops::Range;
use std::sync::Mutex;

use crate::sperre;

/// Nachrichtenarten; gleiche Zahlen in `Nachricht.java`. Jeder Bereich hat seinen Hunderter.
pub mod art {
    /// `zahl` = [`crate::lauf::Ansicht`]: diese Ansicht zeigen
    pub const ANSICHT: i32 = 1;
    /// Programm zu Ende und nichts mehr zu zeigen: App schließen
    pub const SCHLIESSEN: i32 = 2;

    /// neue Stücke in der Mitschrift (`Konsole.holeStueck`)
    pub const KONSOLE: i32 = 100;
    /// Eingabezeile: `zahl` 0 = Text, 1 = Zahl, −1 = keine Anfrage (mehr); `text` = Aufforderung
    pub const EINGABE: i32 = 101;
    /// Programm zu Ende, `zahl` = Exit-Code (die Konsole bleibt lesbar)
    pub const ENDE: i32 = 102;

    /// Titel des Herd-Fensters
    pub const TITEL: i32 = 200;
    /// `herd.mausFangen`: `zahl` 0 = nicht gewünscht, 1 = gewünscht, 2 = gewünscht, Handy-Steuerung mit Sprungknopf
    pub const MAUSFANG: i32 = 201;
    /// Seitenverhältnis des Spielfelds (Breite / Höhe) als Text; kommt vor [`TITEL`]
    pub const FELD: i32 = 202;

    /// Nachrichten für die Theke-Seite (`Theke.hole`)
    pub const THEKE: i32 = 300;

    /// `text` = geprüfte https-Adresse: im Browser des Systems öffnen (K-184)
    pub const OEFFNE: i32 = 301;

    /// Tonfokus: `zahl` 1 = das Programm spielt Klänge, 0 = nicht mehr (`Klang.java`, keine Ansicht)
    pub const TON: i32 = 400;

    /// Fragen mit Antwort (`frage.rs`), `zahl` = Nummer. `text` in die Zwischenablage legen → `ja`/`nein` (K-187)
    pub const ABLAGE: i32 = 500;
    /// `text` = `assets/uebernahme.json` → Einträge (K-190, `Uebernahme.java`)
    pub const UEBERNAHME: i32 = 501;
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Nachricht {
    pub art: i32,
    pub zahl: i64,
    pub text: String,
}

pub type Wecken = Box<dyn Fn() + Send + Sync>;

pub struct Post {
    fach: Mutex<VecDeque<Nachricht>>,
    wecken: Wecken,
}

impl Post {
    pub fn neu(wecken: Wecken) -> Post {
        Post { fach: Mutex::new(VecDeque::new()), wecken }
    }

    pub fn sende(&self, art: i32, zahl: i64, text: impl Into<String>) {
        let war_leer = {
            let mut f = sperre(&self.fach);
            let war_leer = f.is_empty();
            f.push_back(Nachricht { art, zahl, text: text.into() });
            war_leer
        };
        if war_leer {
            (self.wecken)();
        }
    }

    /// Wie [`Post::sende`], aber nur der letzte Stand zählt: eine noch nicht abgeholte Nachricht dieser Art entfällt.
    pub fn sende_stand(&self, art: i32, zahl: i64, text: impl Into<String>) {
        sperre(&self.fach).retain(|n| n.art != art);
        self.sende(art, zahl, text);
    }

    /// Wie [`Post::sende_stand`], aber eine noch nicht abgeholte 0 („aus“) bleibt vor dem neuen Wert liegen: Aus und gleich wieder an
    /// ist für den Empfänger ein neuer Anfang und nicht dasselbe wie „war die ganze Zeit an“.
    pub fn sende_schalter(&self, art: i32, zahl: i64) {
        sperre(&self.fach).retain(|n| n.art != art || (zahl != 0 && n.zahl == 0));
        self.sende(art, zahl, "");
    }

    /// Vor alle anderen (Stand für eine neue Activity); weckt nicht.
    pub fn sende_vorn(&self, art: i32, zahl: i64) {
        sperre(&self.fach).push_front(Nachricht { art, zahl, text: String::new() });
    }

    pub fn nimm(&self) -> Option<Nachricht> {
        sperre(&self.fach).pop_front()
    }

    /// Nimmt eine Frage zurück; `false`: Java hat sie schon.
    pub fn zieh_zurueck(&self, art: i32, zahl: i64) -> bool {
        let mut f = sperre(&self.fach);
        let vorher = f.len();
        f.retain(|n| n.art != art || n.zahl != zahl);
        f.len() < vorher
    }

    /// Nicht abgeholte Nachrichten eines Bereichs verwerfen (neue Ansicht: gleich folgt der volle Stand).
    pub fn verwerfe(&self, bereich: Range<i32>) {
        sperre(&self.fach).retain(|n| !bereich.contains(&n.art));
    }

    /// Weckt auch ohne neue Nachricht (neue Activity).
    pub fn wecke(&self) {
        (self.wecken)();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    #[test]
    fn weckt_nur_beim_uebergang_von_leer() {
        let n = Arc::new(AtomicUsize::new(0));
        let z = n.clone();
        let p = Post::neu(Box::new(move || {
            z.fetch_add(1, Ordering::Relaxed);
        }));
        p.sende(art::KONSOLE, 0, "");
        p.sende(art::ENDE, 3, "");
        assert_eq!(n.load(Ordering::Relaxed), 1);
        assert_eq!(p.nimm().map(|n| n.art), Some(art::KONSOLE));
        assert_eq!(p.nimm().map(|n| n.zahl), Some(3));
        assert_eq!(p.nimm(), None);
        p.sende(art::KONSOLE, 0, "");
        assert_eq!(n.load(Ordering::Relaxed), 2);
    }

    #[test]
    fn schalter_behaelt_das_aus_vor_dem_an() {
        let p = Post::neu(Box::new(|| {}));
        let soll = |folge: &[i64], rest: &[i64]| {
            folge.iter().for_each(|z| p.sende_schalter(art::MAUSFANG, *z));
            assert_eq!(std::iter::from_fn(|| p.nimm()).map(|n| n.zahl).collect::<Vec<_>>(), rest, "{:?}", folge);
        };
        soll(&[1], &[1]);
        soll(&[0, 1], &[0, 1]);
        soll(&[0, 1, 0, 2, 0, 1, 1], &[0, 1]);
        soll(&[1, 0], &[0]);
    }

    #[test]
    fn stand_ersetzt_und_bereich_verwirft() {
        let p = Post::neu(Box::new(|| {}));
        p.sende_stand(art::TITEL, 0, "alt");
        p.sende(art::KONSOLE, 0, "");
        p.sende_stand(art::TITEL, 0, "neu");
        p.verwerfe(100..200);
        assert_eq!(p.nimm().map(|n| n.text), Some("neu".into()));
        assert_eq!(p.nimm(), None);
    }
}
