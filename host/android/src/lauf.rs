//! Der Lauf: ein Programm je Prozess, unabhängig von der Activity.
//!
//! Der Programm-Faden (`pizza-programm`, 16 MiB Stapel wie bei der EXE) führt `laufen::fuehre_aus` aus. Welche Ansicht die App
//! zeigt, entscheiden die Importgruppen des Moduls (HOST-ABI §2): Herd vor Theke vor Konsole, wie `main.rs`. Zwischendurch
//! wechselt sie: fragt ein Programm mit Fenster nach einer Eingabe oder hat es sein Fenster geschlossen, sieht man die Konsole.
//!
//! **Ende:** Konsolenprogramme bleiben mit Exit-Code lesbar. Programme mit Fenster schließen die App wie die EXE – außer sie
//! haben einen Fehler gemeldet, enden nicht mit 0 oder hatten nie ein Fenster; dann bleibt die Mitschrift stehen.
//!
//! **Paniken** wickeln ab (`panic = "unwind"`, Cargo.toml) und werden an der Wurzel jedes Fadens und an jedem JNI-Eingang
//! gefangen; sie landen als Text in der Konsole.

use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex, OnceLock};

use pizzahost::ereignis::Senke;
use pizzahost::herd_fenster::anbindung;
use pizzahost::laufen::{self, Gruppen, Optionen, Ui};
use pizzahost::wiedergabe::Wiedergabe;

use crate::konsole::{Konsole, KonsolenAnzeige, KonsolenQuelle};
use crate::post::{art, Post};
use crate::theke::Theke;
use crate::zeichner::{AnHerd, Grafik, Zeichner};
use crate::{klang, sperre};

/// Ansichten der App; gleiche Zahlen in `Huelle.java`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(i32)]
pub enum Ansicht {
    Konsole = 0,
    Herd = 1,
    Theke = 2,
}

/// Exit-Code, wenn die Hülle selbst scheitert (wie `anzeige::abbruch` der EXE).
pub const ABBRUCH: i32 = 2;
/// Exit-Code nach einer Panik (wie Rust-Programme sonst).
pub const PANIK: i32 = 101;

#[derive(Default)]
struct Zustand {
    /// Ansicht, die das Programm gerade braucht; `None` = noch nicht entschieden
    haupt: Option<Ansicht>,
    /// gezeigte Ansicht (während einer Eingabe die Konsole)
    gezeigt: Option<Ansicht>,
    /// hatte schon ein Herd- oder Theke-Fenster
    fenster: bool,
    ende: Option<i32>,
    schliessen: bool,
    klang: Option<Arc<Wiedergabe>>,
    /// App verdeckt
    verdeckt: bool,
}

pub struct Lauf {
    pub post: Arc<Post>,
    pub konsole: Konsole,
    pub theke: Theke,
    zustand: Mutex<Zustand>,
    herd: Mutex<Sender<AnHerd>>,
    herd_von: Mutex<Option<Receiver<AnHerd>>>,
}

impl Lauf {
    pub fn neu(post: Post) -> Arc<Lauf> {
        let post = Arc::new(post);
        let (herd, herd_von) = mpsc::channel();
        Arc::new(Lauf {
            konsole: Konsole::neu(post.clone()),
            theke: Theke::neu(post.clone()),
            post,
            zustand: Mutex::default(),
            herd: Mutex::new(herd),
            herd_von: Mutex::new(Some(herd_von)),
        })
    }

    /// Startet das Programm (einmal je Lauf); `grafik` legt der Herd-Faden bei Bedarf selbst an.
    pub fn starte<G: Grafik + 'static>(self: &Arc<Self>, pkarton: &'static [u8], vorrat: Option<PathBuf>, grafik: fn() -> G) {
        self.faden("pizza-programm", 16 * 1024 * 1024, move |l| l.programm(pkarton, vorrat, grafik));
    }

    /// Faden, dessen Panik als Meldung in der App landet.
    fn faden(self: &Arc<Self>, name: &str, stapel: usize, was: impl FnOnce(&Arc<Lauf>) + Send + 'static) {
        let l = self.clone();
        let r = std::thread::Builder::new().name(name.into()).stack_size(stapel).spawn(move || {
            if let Err(e) = catch_unwind(AssertUnwindSafe(|| was(&l))) {
                l.panik(&panik_text(&*e));
            }
        });
        if let Err(e) = r {
            self.abbruch(&format!("Das Programm konnte nicht starten: {}", e));
        }
    }

    fn programm<G: Grafik + 'static>(self: &Arc<Self>, pkarton: &[u8], vorrat: Option<PathBuf>, grafik: fn() -> G) {
        // ungültiges Karton-Modul: `fuehre_aus` meldet es selbst (Konsole)
        let gruppen = laufen::gruppen(pkarton).unwrap_or(Gruppen::default());
        let mut opt = Optionen {
            eingabequelle: Some(Box::new(KonsolenQuelle(self.clone()))),
            saat: Some(laufen::echte_saat()),
            saat_zeigen: true,
            vorrat,
            ..Default::default()
        };
        if gruppen.herd {
            self.haupt(Ansicht::Herd);
            let (tx, von) = mpsc::channel();
            opt.ui = Some(Ui::Fenster { an: Box::new(|_| {}), von });
            let l = self.clone();
            opt.herd = Some(anbindung(move |n| {
                l.an_herd(AnHerd::Programm(n));
            }));
            if let Some(rx) = sperre(&self.herd_von).take() {
                self.faden("pizza-herd", 8 * 1024 * 1024, move |l| Zeichner::neu(l.clone(), tx, grafik()).schleife(rx));
            }
        } else if gruppen.theke {
            self.haupt(Ansicht::Theke);
            let l = self.clone();
            let von = self.theke.quelle();
            opt.ui = Some(Ui::Fenster { an: Box::new(move |m| l.theke.nachricht(&l, m)), von });
        } else {
            self.haupt(Ansicht::Konsole);
        }
        if gruppen.klang {
            let w = klang::anlegen();
            let mut z = sperre(&self.zustand);
            w.pausiere(z.verdeckt);
            z.klang = Some(w.clone());
            opt.klang = Some(w);
        }
        let w = opt.klang.clone();
        let mut senke = Senke::Eigen(Box::new(KonsolenAnzeige(self.clone())));
        let code = laufen::fuehre_aus(pkarton, &[], opt, &mut senke);
        if let Some(w) = w {
            w.ende();
        }
        self.fertig(code);
    }

    // ------------------------------------------------------------ Ansichten

    /// Diese Ansicht braucht das Programm ab jetzt.
    pub fn haupt(&self, a: Ansicht) {
        sperre(&self.zustand).haupt = Some(a);
        self.zeige(a);
    }

    /// Fenster des Programms offen (`true`: Herd bzw. Theke zeigen) oder zu (Konsole zeigen).
    pub fn fenster(&self, a: Ansicht, offen: bool) {
        sperre(&self.zustand).fenster |= offen;
        self.haupt(if offen { a } else { Ansicht::Konsole });
    }

    /// Zeigt vorübergehend eine andere Ansicht; zurück mit [`Lauf::zeige_haupt`].
    pub fn zeige(&self, a: Ansicht) {
        let mut z = sperre(&self.zustand);
        // nach dem Ende wechselt nichts mehr
        if z.gezeigt != Some(a) && z.ende.is_none() {
            z.gezeigt = Some(a);
            self.post.sende_stand(art::ANSICHT, a as i64, "");
        }
    }

    pub fn zeige_haupt(&self) {
        let h = sperre(&self.zustand).haupt;
        if let Some(h) = h {
            self.zeige(h);
        }
    }

    // ------------------------------------------------------------ Ende

    /// Programm zu Ende (nur der erste Aufruf zählt).
    pub fn fertig(&self, code: i32) {
        let bleibt = {
            let z = sperre(&self.zustand);
            if z.ende.is_some() {
                return;
            }
            !z.fenster || code != 0 || self.konsole.fehler_gemeldet()
        };
        if bleibt {
            self.zeige(Ansicht::Konsole);
        }
        let mut z = sperre(&self.zustand);
        z.ende = Some(code);
        z.schliessen = !bleibt;
        drop(z);
        if bleibt {
            self.konsole.ende(code);
        } else {
            self.post.sende(art::SCHLIESSEN, 0, "");
        }
    }

    /// Die Hülle kann nicht weiter: Meldung zeigen, Lauf beendet (ein Programm-Faden kann noch auslaufen).
    pub fn abbruch(&self, meldung: &str) {
        self.konsole.fehlermeldung(meldung);
        self.fertig(ABBRUCH);
    }

    /// Eine Panik, an der Fadenwurzel oder am JNI-Eingang gefangen.
    pub fn panik(&self, text: &str) {
        self.konsole.fehlermeldung(&format!("Interner Fehler der App – bitte melden: {}", text));
        self.fertig(PANIK);
    }

    // ------------------------------------------------------------ von der Activity (UI-Faden)

    /// Neue Activity: Stand noch einmal schicken. Die Ansichten verbinden sich danach selbst.
    pub fn verbinde(&self) {
        let z = sperre(&self.zustand);
        self.post.verwerfe(0..100);
        if z.schliessen {
            self.post.sende(art::SCHLIESSEN, 0, "");
        } else if let Some(a) = z.gezeigt {
            self.post.sende(art::ANSICHT, a as i64, "");
        }
        self.post.wecke();
    }

    /// App sichtbar oder verdeckt: Herd und Klang halten an, Konsole und Theke laufen weiter.
    pub fn sichtbar(&self, an: bool) {
        self.an_herd(AnHerd::Sichtbar(an));
        let mut z = sperre(&self.zustand);
        z.verdeckt = !an;
        if let Some(w) = &z.klang {
            w.pausiere(!an);
        }
    }

    /// Nachricht an den Herd-Faden (jeder Faden). `false`: es gibt keinen (mehr).
    pub fn an_herd(&self, n: AnHerd) -> bool {
        sperre(&self.herd).send(n).is_ok()
    }
}

/// Text einer gefangenen Panik samt Fundstelle, soweit sie der Haken in `system.rs` gemerkt hat.
pub fn panik_text(e: &(dyn std::any::Any + Send)) -> String {
    if let Some(t) = LETZTE_PANIK.with(|p| p.take()) {
        return t;
    }
    e.downcast_ref::<&str>().map(|s| s.to_string()).or_else(|| e.downcast_ref::<String>().cloned()).unwrap_or_else(|| "unbekannte Panik".into())
}

thread_local! {
    /// Meldung mit Fundstelle der letzten Panik dieses Fadens (Haken in `system::protokolliere`).
    pub static LETZTE_PANIK: std::cell::Cell<Option<String>> = const { std::cell::Cell::new(None) };
}

static LAUF: OnceLock<Arc<Lauf>> = OnceLock::new();

/// Der Lauf dieses Prozesses; `None` vor `Kern.starte`.
pub fn lauf() -> Option<&'static Arc<Lauf>> {
    LAUF.get()
}

/// Legt den Lauf an; `true` nur beim ersten Mal.
pub fn lege_an(post: impl FnOnce() -> Post) -> (&'static Arc<Lauf>, bool) {
    let mut neu = false;
    let l = LAUF.get_or_init(|| {
        neu = true;
        Lauf::neu(post())
    });
    (l, neu)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::konsole::stueck;
    use crate::zeichner::pruef::Attrappe;
    use std::time::{Duration, Instant};

    fn neu() -> Arc<Lauf> {
        Lauf::neu(Post::neu(Box::new(|| {})))
    }
    fn warte(l: &Lauf, a: i32) -> crate::post::Nachricht {
        let bis = Instant::now() + Duration::from_secs(60);
        while Instant::now() < bis {
            match l.post.nimm() {
                Some(n) if n.art == a => return n,
                Some(_) => {}
                None => std::thread::sleep(Duration::from_millis(2)),
            }
        }
        panic!("Nachricht {} kam nicht", a);
    }
    fn text(l: &Lauf) -> String {
        l.konsole.verbinde();
        std::iter::from_fn(|| l.konsole.hole()).map(|s| s.1).collect()
    }

    #[test]
    fn konsolenprogramm_laeuft_und_bleibt_lesbar() {
        let l = neu();
        l.starte(include_bytes!("../../tests/demo.pkarton"), None, Attrappe::neu);
        assert_eq!(warte(&l, art::ANSICHT).zahl, Ansicht::Konsole as i64);
        let code = warte(&l, art::ENDE).zahl;
        let t = text(&l);
        assert_eq!((code, t.as_str()), (0, "Hallo aus der EXE\n— Programm beendet (Exit-Code 0)\n"));
        // eine neue Activity sieht dasselbe
        l.verbinde();
        assert_eq!(warte(&l, art::ANSICHT).zahl, Ansicht::Konsole as i64);
        assert_eq!(text(&l), t);
    }

    #[test]
    fn kein_karton_ist_eine_lesbare_meldung() {
        let l = neu();
        l.starte(b"kein wasm", None, Attrappe::neu);
        assert_ne!(warte(&l, art::ENDE).zahl, 0);
        l.konsole.verbinde();
        assert!(std::iter::from_fn(|| l.konsole.hole()).any(|s| s.0 == stueck::FEHLER));
    }

    #[test]
    fn fenster_mit_erfolg_schliesst_sonst_bleibt_die_mitschrift() {
        let l = neu();
        l.fenster(Ansicht::Herd, true);
        l.fertig(0);
        assert_eq!(warte(&l, art::SCHLIESSEN).art, art::SCHLIESSEN);
        // die neue Activity schließt auch gleich
        l.verbinde();
        assert_eq!(l.post.nimm().map(|n| n.art), Some(art::SCHLIESSEN));

        for (offen, code, fehler) in [(true, 3, false), (true, 0, true), (false, 0, false)] {
            let l = neu();
            l.haupt(Ansicht::Herd);
            if offen {
                l.fenster(Ansicht::Herd, true);
            }
            if fehler {
                l.konsole.fehlermeldung("x");
            }
            l.fertig(code);
            assert_eq!(warte(&l, art::ANSICHT).zahl, Ansicht::Konsole as i64);
            assert_eq!(warte(&l, art::ENDE).zahl, code as i64);
        }
    }

    #[test]
    fn panik_im_faden_wird_text() {
        let l = neu();
        l.faden("probe", 256 * 1024, |_| panic!("Ofen {}", "aus"));
        assert_eq!(warte(&l, art::ENDE).zahl, PANIK as i64);
        assert!(text(&l).contains("Interner Fehler der App – bitte melden: Ofen aus"));
        // danach zählt kein zweites Ende
        l.fertig(0);
        assert_eq!(sperre(&l.zustand).ende, Some(PANIK));
    }

    #[test]
    fn eingabe_zeigt_die_konsole_und_kehrt_zurueck() {
        use pizzahost::laufen::Zeilenquelle;
        let l = neu();
        l.fenster(Ansicht::Herd, true);
        let l2 = l.clone();
        let f = std::thread::spawn(move || KonsolenQuelle(l2).naechste(false, "Name?"));
        while sperre(&l.zustand).gezeigt != Some(Ansicht::Konsole) {
            std::thread::yield_now();
        }
        assert_eq!(warte(&l, art::EINGABE).text, "Name?");
        l.konsole.antworte(Some("Ada".into()));
        assert_eq!(f.join().unwrap().as_deref(), Some("Ada"));
        assert_eq!(sperre(&l.zustand).gezeigt, Some(Ansicht::Herd));
    }
}
