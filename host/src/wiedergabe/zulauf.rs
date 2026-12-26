//! Zulauf zum Mischer für Geräte, die den Ton in einem **Echtzeit-Faden** abholen (Android, [`super::aaudio`]).
//!
//! Dort darf nichts warten und kein Speicher angefordert oder freigegeben werden – sonst reißt der Ton ab. Deshalb bereitet das
//! Programm alles vor: JSON lesen, PCM ablegen, Platz für die Spuren besorgen. Die fertigen [`Auftrag`]e gehen über einen
//! sperrfreien Stapel hinüber; der Echtzeit-Faden nimmt ihn in einem Zug ganz ab, dreht ihn um und legt die verbrauchten
//! Glieder zurück, freigegeben werden sie im Programm-Faden.

use std::ptr::null_mut;
use std::sync::atomic::{AtomicBool, AtomicPtr, AtomicU32, AtomicUsize, Ordering};
use std::sync::Mutex;

use herd_klang::Hoerer;

use super::{Auftrag, Klangspeicher, Mischer, Pcm};

struct Glied {
    was: Auftrag,
    naechstes: *mut Glied,
}

/// Programm-Seite: gehört dem, der die Sperre hält (nie der Echtzeit-Faden).
#[derive(Default)]
struct Vorbereitung {
    klaenge: Klangspeicher,
    /// Platz für so viele Spuren hat der Mischer (sobald er alle Aufträge gelesen hat)
    platz: usize,
}

#[derive(Default)]
pub(super) struct Zulauf {
    vorbereitung: Mutex<Vorbereitung>,
    /// neue Aufträge, der jüngste zuerst
    neu: AtomicPtr<Glied>,
    /// verbrauchte Glieder
    leer: AtomicPtr<Glied>,
    /// jüngster Hörer, noch nicht gelesen. Nicht im Stapel: er kommt mit jedem Bild, auch lange bevor etwas klingt
    hoerer: AtomicPtr<Glied>,
    /// Spuren, die laufen oder gleich anfangen; davon ohne Schleife
    laufend: AtomicUsize,
    einzelne: AtomicUsize,
    /// 1 − Pegel des Tonfokus (Bits eines `f32`; 0 = volle Lautstärke)
    gedaempft: AtomicU32,
    /// ausgeblendet: angehalten und kein Ton mehr im Puffer
    pub still: AtomicBool,
    /// der Geräte-Faden schließt gerade den Strom: der Echtzeit-Faden blendet nicht wieder ein, auch wenn es inzwischen weitergeht
    pub schliesst: AtomicBool,
}

impl Zulauf {
    /// Ereignis des Moduls (Programm-Faden). `verdeckt`: einzelne Klänge entfallen wie im Browser – sonst spielten nach der
    /// Rückkehr alle zugleich; Schleifen setzen dann ein.
    pub fn ereignis(&self, json: &str, pcm: Option<Pcm<'_>>, verdeckt: bool) {
        let mut v = self.vorbereitung.lock().unwrap_or_else(|e| e.into_inner());
        let Some(a) = v.klaenge.auftrag(json, pcm) else { return };
        if let Auftrag::Spiele(s) = &a {
            if verdeckt && !s.schleife {
                return;
            }
            let n = self.laufend.fetch_add(1, Ordering::AcqRel) + 1;
            if !s.schleife {
                self.einzelne.fetch_add(1, Ordering::AcqRel);
            }
            if n > v.platz {
                v.platz = (2 * n).max(64);
                self.gib(Auftrag::Platz(Vec::with_capacity(v.platz)));
            }
        }
        self.gib(a);
    }

    pub fn hoerer(&self, h: Hoerer) {
        // der vorige, falls ihn niemand gelesen hat
        frei(self.hoerer.swap(self.glied(Auftrag::Hoerer(h)), Ordering::AcqRel));
    }

    pub fn setze_fokus(&self, pegel: f32) {
        self.gedaempft.store((1.0 - pegel).to_bits(), Ordering::Relaxed);
    }

    pub fn fokus(&self) -> f32 {
        1.0 - f32::from_bits(self.gedaempft.load(Ordering::Relaxed))
    }

    /// Läuft noch etwas, das von selbst aufhört?
    pub fn klingt(&self) -> bool {
        self.einzelne.load(Ordering::Acquire) > 0
    }

    /// Es klingt nichts mehr (Programmende, keine Tonausgabe): PCM freigeben, auf nichts mehr warten.
    pub fn vergiss(&self) {
        *self.vorbereitung.lock().unwrap_or_else(|e| e.into_inner()) = Vorbereitung::default();
        self.einzelne.store(0, Ordering::Release);
    }

    fn gib(&self, was: Auftrag) {
        let g = self.glied(was);
        haenge_vor(&self.neu, g, g);
    }

    fn glied(&self, was: Auftrag) -> *mut Glied {
        // Verbrauchtes hier freigeben, nicht im Echtzeit-Faden
        frei(self.leer.swap(null_mut(), Ordering::Acquire));
        Box::into_raw(Box::new(Glied { was, naechstes: null_mut() }))
    }

    /// Alle Aufträge ausführen (Echtzeit-Faden; wartet nicht, fordert nichts an, gibt nichts frei).
    pub fn leere_in(&self, m: &mut Mischer) {
        self.fuehre_aus(m, &self.hoerer);
        self.fuehre_aus(m, &self.neu);
    }

    fn fuehre_aus(&self, m: &mut Mischer, stapel: &AtomicPtr<Glied>) {
        let mut g = stapel.swap(null_mut(), Ordering::Acquire);
        if g.is_null() {
            return;
        }
        let letztes = g;
        let mut erstes: *mut Glied = null_mut();
        // SAFETY: Die Kette gehört seit dem `swap` nur diesem Faden; jedes Glied stammt aus `Box::into_raw`.
        unsafe {
            while !g.is_null() {
                let n = (*g).naechstes;
                (*g).naechstes = erstes;
                erstes = g;
                g = n;
            }
            let mut g = erstes;
            while !g.is_null() {
                m.tue(&mut (*g).was);
                g = (*g).naechstes;
            }
        }
        haenge_vor(&self.leer, erstes, letztes);
    }

    /// Verdeckt (kein Strom offen): Aufträge ausführen, damit sie sich nicht sammeln; Gestopptes ist ohne Blende weg.
    #[cfg(any(target_os = "android", test))]
    pub fn ziehe_nach(&self, m: &mut Mischer) {
        self.leere_in(m);
        m.entferne(|s| s.aus);
        self.verbuche(m);
    }

    /// Verbucht, was im Mischer inzwischen zu Ende ist.
    pub fn verbuche(&self, m: &mut Mischer) {
        let (alle, einzelne) = std::mem::take(&mut m.beendet);
        if alle > 0 {
            self.laufend.fetch_sub(alle, Ordering::AcqRel);
            self.einzelne.fetch_sub(einzelne, Ordering::AcqRel);
        }
    }
}

impl Drop for Zulauf {
    fn drop(&mut self) {
        frei(*self.neu.get_mut());
        frei(*self.leer.get_mut());
        frei(*self.hoerer.get_mut());
    }
}

// Die rohen Zeiger sind Boxen, die immer genau einer Seite gehören.
unsafe impl Send for Zulauf {}
unsafe impl Sync for Zulauf {}

/// Kette `erstes … letztes` vor einen Stapel hängen. Kein ABA: abgenommen wird immer der ganze Stapel.
fn haenge_vor(stapel: &AtomicPtr<Glied>, erstes: *mut Glied, letztes: *mut Glied) {
    let mut kopf = stapel.load(Ordering::Relaxed);
    loop {
        // SAFETY: `letztes` ist noch nicht veröffentlicht.
        unsafe { (*letztes).naechstes = kopf };
        match stapel.compare_exchange_weak(kopf, erstes, Ordering::Release, Ordering::Relaxed) {
            Ok(_) => return,
            Err(k) => kopf = k,
        }
    }
}

fn frei(mut g: *mut Glied) {
    while !g.is_null() {
        // SAFETY: abgenommene Kette, jedes Glied aus `Box::into_raw`, hier zum einzigen Mal zurückverwandelt.
        g = unsafe { Box::from_raw(g) }.naechstes;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::wiedergabe::pruef;
    use std::sync::Arc;

    fn spiele(spur: usize, klang: &str, schleife: bool) -> String {
        format!("{{\"art\":\"spiele\",\"spur\":{spur},\"klang\":\"{klang}\",\"lautstaerke\":0.01,\"tonhoehe\":1,\"panorama\":0,\"schleife\":{schleife}}}")
    }

    #[test]
    fn reihenfolge_und_zaehlung() {
        let z = Zulauf::default();
        let mut m = Mischer::fein();
        let p = vec![1000i16; 480];
        z.ereignis(&spiele(1, "a", false), Some((&p, 48_000, 1)), false);
        z.ereignis("{\"art\":\"setze\",\"spur\":1,\"lautstaerke\":0.5,\"tonhoehe\":1,\"panorama\":0}", None, false);
        z.ereignis(&spiele(2, "a", true), None, false);
        z.ereignis("{\"art\":\"stoppe\",\"spur\":2}", None, false);
        assert!(z.klingt());
        z.leere_in(&mut m);
        assert_eq!((m.stimmen[0].spur, m.stimmen[0].laut, m.stimmen[1].spur, m.stimmen[1].aus), (1, 0.5, 2, true));
        let mut puf = vec![0f32; 2 * 4800];
        m.mische(&mut puf);
        z.verbuche(&mut m);
        assert!(!z.klingt());
        assert_eq!(z.laufend.load(Ordering::Relaxed), 0);
    }

    #[test]
    fn verdeckt_entfallen_nur_einzelne_klaenge() {
        let z = Zulauf::default();
        let p = vec![1000i16; 480];
        z.ereignis(&spiele(1, "a", false), Some((&p, 48_000, 1)), true);
        z.ereignis(&spiele(2, "a", true), None, true);
        z.ereignis(&spiele(3, "a", false), None, false);
        let mut m = Mischer::fein();
        z.leere_in(&mut m);
        assert_eq!(m.stimmen.iter().map(|s| s.spur).collect::<Vec<_>>(), [2, 3], "die PCM ist trotzdem abgelegt");
    }

    /// Ein Herd-Programm schickt den Hörer mit jedem Bild – auch wenn stundenlang nichts klingt und niemand abholt
    #[test]
    fn nur_der_juengste_hoerer_wartet() {
        let z = Zulauf::default();
        for i in 0..1000 {
            z.hoerer(Hoerer { x: i as f64, ..Hoerer::default() });
        }
        assert!(z.neu.load(Ordering::Relaxed).is_null(), "nichts sammelt sich");
        let mut m = Mischer::fein();
        z.leere_in(&mut m);
        assert_eq!(m.hoerer.x, 999.0);
        assert!(z.hoerer.load(Ordering::Relaxed).is_null());
    }

    /// Viele Spuren auf einmal, laufende Änderungen, Enden: der Echtzeit-Faden rührt den Speicher nie an.
    #[test]
    fn echtzeit_ohne_speicherverwaltung() {
        let z = Arc::new(Zulauf::default());
        let fertig = Arc::new(AtomicBool::new(false));
        let (z2, f2) = (z.clone(), fertig.clone());
        let programm = std::thread::spawn(move || {
            let p = vec![1000i16; 4800];
            for i in 0..3000 {
                // jeder zehnte Klang ist neu: seine PCM entsteht hier und geht hier
                z2.ereignis(&spiele(i, &format!("k{}", i / 10), i % 100 == 0), Some((&p, 48_000, 1)), false);
                if i >= 100 {
                    z2.ereignis(&format!("{{\"art\":\"stoppe\",\"spur\":{}}}", i - 100), None, false);
                }
                z2.hoerer(Hoerer::default());
            }
            f2.store(true, Ordering::Release);
        });
        let mut m = Mischer::fein();
        let mut puf = vec![0f32; 2 * 96];
        let mut meiste = 0;
        let vorher = pruef::speicher();
        loop {
            let ende = fertig.load(Ordering::Acquire);
            z.leere_in(&mut m);
            meiste = meiste.max(m.anzahl());
            m.mische(&mut puf);
            z.verbuche(&mut m);
            if ende && !z.klingt() {
                break;
            }
        }
        assert_eq!(pruef::speicher(), vorher, "Anforderungen und Freigaben im Echtzeit-Faden");
        programm.join().unwrap();
        assert!(meiste > 64, "{meiste} Spuren zugleich, mehr als der erste Platz");
        assert_eq!(z.laufend.load(Ordering::Relaxed), m.anzahl());
    }
}
