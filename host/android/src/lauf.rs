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
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicU32;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use pizzahost::ereignis::Senke;
use pizzahost::fahrt::Fahrt;
use pizzahost::herd::{HerdAnbindung, WARTE};
use pizzahost::herd_fenster::{anbindung, AnFenster};
use pizzahost::laufen::{self, Gruppen, Optionen, Ui};
use pizzahost::wiedergabe::Wiedergabe;
use pizzahost::zwischenablage::Ablage;

use crate::frage::Fragen;
use crate::konsole::{Konsole, KonsolenAnzeige, KonsolenQuelle};
use crate::post::{art, Post};
use crate::steuerung::braucht_sprung;
use crate::theke::Theke;
use crate::zeichner::{AnHerd, Grafik, Zeichner};
use crate::{klang, sperre, uebernahme, vorrat as kammern};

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
    /// geht so lange vor (Konsole während einer Eingabe). Eigener Merker, weil der Herd-Faden das Öffnen seines Fensters erst
    /// melden kann, wenn der Programm-Faden schon fragt
    vorueber: Option<Ansicht>,
    /// zuletzt gemeldete Ansicht
    gezeigt: Option<Ansicht>,
    /// hatte schon ein Herd- oder Theke-Fenster
    fenster: bool,
    ende: Option<i32>,
    schliessen: bool,
    klang: Option<Arc<Wiedergabe>>,
    /// hat Klänge gespielt (Tonfokus angefordert)
    ton: bool,
    /// App verdeckt
    verdeckt: bool,
}

pub struct Lauf {
    pub post: Arc<Post>,
    pub konsole: Konsole,
    pub theke: Theke,
    pub fragen: Fragen,
    zustand: Mutex<Zustand>,
    herd: Mutex<Sender<AnHerd>>,
    herd_von: Mutex<Option<Receiver<AnHerd>>>,
    /// So oft hat der UI-Faden die Herd-Fläche abgemeldet; der Herd-Faden sieht daran, dass seine nichts mehr taugt
    pub abgemeldet: AtomicU32,
    /// Ordner dieses Laufs für den Fehlerbericht (K-191, `Protokoll.java`); fehlt, wenn er aus ist
    pub diagnose: OnceLock<PathBuf>,
}

impl Lauf {
    pub fn neu(post: Post) -> Arc<Lauf> {
        let post = Arc::new(post);
        let (herd, herd_von) = mpsc::channel();
        Arc::new(Lauf {
            konsole: Konsole::neu(post.clone()),
            theke: Theke::neu(post.clone()),
            fragen: Fragen::default(),
            post,
            zustand: Mutex::default(),
            herd: Mutex::new(herd),
            herd_von: Mutex::new(Some(herd_von)),
            abgemeldet: AtomicU32::new(0),
            diagnose: OnceLock::new(),
        })
    }

    /// Startet das Programm (einmal je Lauf); `uebernahme`: Inhalt von `assets/uebernahme.json`; `grafik` legt der Herd-Faden bei Bedarf selbst an.
    pub fn starte<G: Grafik + 'static>(self: &Arc<Self>, pkarton: &'static [u8], vorrat: Option<PathBuf>, uebernahme: Option<String>, grafik: fn() -> G) {
        self.faden("pizza-programm", 16 * 1024 * 1024, move |l| {
            if let (Some(a), Some(v)) = (uebernahme, &vorrat) {
                l.uebernimm(&a, v);
            }
            l.programm(pkarton, vorrat, grafik)
        });
    }

    /// Daten der früheren App holen (K-190), bevor das Programm seinen ersten Befehl ausführt.
    fn uebernimm(&self, auftrag: &str, vorrat: &Path) {
        let lies = |a: &str| self.fragen.stelle(&self.post, art::UEBERNAHME, a.to_string(), Duration::from_secs(15));
        if let Err(grund) = uebernahme::uebernimm(auftrag, vorrat, lies) {
            self.konsole.hinweis(&format!("Die Daten der früheren App ließen sich noch nicht ganz übernehmen ({}). Sie sind noch da; der nächste Start versucht es wieder.", grund));
        }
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

    fn programm<G: Grafik + 'static>(self: &Arc<Self>, pkarton: &'static [u8], vorrat: Option<PathBuf>, grafik: fn() -> G) {
        #[cfg(target_os = "android")]
        crate::system::gewoehnlicher_vorrang();
        if let Some(o) = &vorrat {
            kammern::raeume_auf(o);
        }
        // ungültiges Karton-Modul: `fuehre_aus` meldet es selbst (Konsole)
        let gruppen = laufen::gruppen(pkarton).unwrap_or(Gruppen::default());
        let mut opt = Optionen {
            eingabequelle: Some(Box::new(KonsolenQuelle(self.clone()))),
            saat: Some(laufen::echte_saat()),
            saat_zeigen: true,
            vorrat,
            zwischenablage: Some(self.ablage()),
            ..Default::default()
        };
        if let Some(o) = self.diagnose.get() {
            opt.fahrt = Fahrt::schreibt(&o.join("fahrt")).unwrap_or_else(|e| {
                eprintln!("keine Aufzeichnung: {}", e);
                Fahrt::Aus
            });
        }
        if gruppen.herd {
            self.haupt(Ansicht::Herd);
            let (tx, von) = mpsc::channel();
            opt.ui = Some(Ui::Fenster { an: Box::new(|_| {}), von });
            let l = self.clone();
            let l2 = self.clone();
            let mut ereignis = anbindung(move |n| {
                // schon hier und nicht erst im Herd-Faden: ein kurzes Programm ist sonst vorher zu Ende (`fertig`)
                if matches!(n, AnFenster::Fenster { .. }) {
                    sperre(&l.zustand).fenster = true;
                }
                l.an_herd(AnHerd::Programm(n));
            });
            opt.herd = Some(HerdAnbindung(Box::new(move |art, json, paket| {
                if art == WARTE {
                    l2.an_herd(AnHerd::Wartet);
                } else {
                    (ereignis.0)(art, json, paket);
                }
            })));
            if let Some(rx) = sperre(&self.herd_von).take() {
                self.faden("pizza-herd", 8 * 1024 * 1024, move |l| {
                    Zeichner::neu(l.clone(), tx, grafik()).mit_sprung(braucht_sprung(pkarton)).schleife(rx)
                });
            }
        } else if gruppen.theke {
            self.haupt(Ansicht::Theke);
            let l = self.clone();
            let von = self.theke.quelle();
            opt.ui = Some(Ui::Fenster { an: Box::new(move |m| l.theke.nachricht(&l, m)), von });
            // K-096: ohne WebView läuft kein Befehl des Programms (die Meldung kam mit `Theke::verloren`)
            if !self.theke.warte_auf_seite() {
                return;
            }
        } else {
            self.haupt(Ansicht::Konsole);
        }
        if gruppen.klang {
            let w = klang::anlegen(self);
            let mut z = sperre(&self.zustand);
            w.pausiere(z.verdeckt);
            z.klang = Some(w.clone());
            opt.klang = Some(w);
        }
        let w = opt.klang.clone();
        let mut senke = Senke::Eigen(Box::new(KonsolenAnzeige(self.clone())));
        let code = laufen::fuehre_aus(pkarton, &[], opt, &mut senke);
        println!("Programm zu Ende: Exit-Code {}", code);
        if let Some(w) = w {
            w.ende();
        }
        self.theke.ende();
        self.fertig(code);
    }

    /// `Zwischenablage.lege` (K-187): Der UI-Faden kopiert, das Programm wartet auf ihn.
    fn ablage(self: &Arc<Self>) -> Ablage {
        let l = self.clone();
        Ablage::neu(move |t| l.fragen.stelle(&l.post, art::ABLAGE, t.to_string(), Duration::from_secs(2)).as_deref() == Some("ja"))
    }

    // ------------------------------------------------------------ Ansichten

    /// Diese Ansicht braucht das Programm ab jetzt.
    pub fn haupt(&self, a: Ansicht) {
        self.wechsle(|z| z.haupt = Some(a));
    }

    /// Fenster des Programms offen (`true`: Herd bzw. Theke zeigen) oder zu (Konsole zeigen).
    pub fn fenster(&self, a: Ansicht, offen: bool) {
        self.fenster_nach(a, offen, || offen);
    }

    /// Wie [`Lauf::fenster`], wenn mehrere Fäden öffnen und schließen: `offen` wird erst unter der Sperre gefragt, so zählt der letzte
    /// Stand. `gab_es`: das Programm hatte ein Fenster.
    pub fn fenster_nach(&self, a: Ansicht, gab_es: bool, offen: impl FnOnce() -> bool) {
        self.wechsle(|z| {
            z.fenster |= gab_es;
            z.haupt = Some(if offen() { a } else { Ansicht::Konsole });
        });
    }

    /// Zeigt vorübergehend eine andere Ansicht; zurück mit [`Lauf::zeige_haupt`].
    pub fn zeige(&self, a: Ansicht) {
        self.wechsle(|z| z.vorueber = Some(a));
    }

    pub fn zeige_haupt(&self) {
        self.wechsle(|z| z.vorueber = None);
    }

    /// Ändert den Zustand und meldet die Ansicht, wenn sie dadurch eine andere ist. Nach dem Ende wechselt nichts mehr.
    fn wechsle(&self, was: impl FnOnce(&mut Zustand)) {
        let mut z = sperre(&self.zustand);
        if z.ende.is_some() {
            return;
        }
        was(&mut z);
        if let Some(a) = z.vorueber.or(z.haupt).filter(|a| z.gezeigt != Some(*a)) {
            z.gezeigt = Some(a);
            self.post.sende_stand(art::ANSICHT, a as i64, "");
        }
    }

    // ------------------------------------------------------------ Ende

    /// Programm zu Ende (nur der erste Aufruf zählt).
    pub fn fertig(&self, code: i32) {
        let mut bleibt = None;
        self.wechsle(|z| {
            let b = !z.fenster || code != 0 || self.konsole.fehler_gemeldet();
            bleibt = Some(b);
            if b {
                z.vorueber = Some(Ansicht::Konsole);
            }
            z.ende = Some(code);
            z.schliessen = !b;
            // nach einem Abbruch der Hülle spielten Schleifen sonst weiter
            if let Some(w) = &z.klang {
                w.pausiere(true);
            }
            if std::mem::take(&mut z.ton) {
                self.post.sende_stand(art::TON, 0, "");
            }
        });
        match bleibt {
            Some(true) => self.konsole.ende(code),
            Some(false) => self.post.sende(art::SCHLIESSEN, 0, ""),
            None => {}
        }
    }

    /// Die Hülle kann nicht weiter: Meldung zeigen, Lauf beendet (ein Programm-Faden kann noch auslaufen).
    pub fn abbruch(&self, meldung: &str) {
        self.konsole.fehlermeldung(meldung);
        self.merke_absturz(meldung);
        self.fertig(ABBRUCH);
    }

    /// Eine Panik, an der Fadenwurzel oder am JNI-Eingang gefangen.
    pub fn panik(&self, text: &str) {
        let wo = if self.diagnose.get().is_some() { " (⋮ → Fehler melden)" } else { "" };
        self.konsole.fehlermeldung(&format!("Interner Fehler der App – bitte melden{}: {}", wo, text));
        self.merke_absturz(text);
        self.fertig(PANIK);
    }

    /// Der nächste Start bietet an, den Fehler zu melden (`Protokoll.pruefeEnde`).
    fn merke_absturz(&self, text: &str) {
        if let Some(o) = self.diagnose.get() {
            let _ = std::fs::write(o.join("absturz"), text);
        }
    }

    // ------------------------------------------------------------ von der Activity (UI-Faden)

    /// Neue Activity: Stand noch einmal schicken. Die Ansichten verbinden sich danach selbst.
    ///
    /// `geoeffnet`: Der Nutzer hat die App gerade geöffnet (nicht: Android baut die Activity neu auf). Ist der Lauf dann schon zu Ende
    /// und die App nur noch nicht ganz weg, schlösse sie sich vor seinen Augen → `true`: Sie braucht einen neuen Lauf (`Neustart.java`).
    #[must_use]
    pub fn verbinde(&self, geoeffnet: bool) -> bool {
        let z = sperre(&self.zustand);
        if z.schliessen && geoeffnet {
            return true;
        }
        self.post.verwerfe(0..100);
        // ganz nach vorn: was für eine Ansicht noch im Fach liegt, verfiele sonst, weil es sie noch nicht gibt
        if z.schliessen {
            self.post.sende_vorn(art::SCHLIESSEN, 0);
        } else if let Some(a) = z.gezeigt {
            self.post.sende_vorn(art::ANSICHT, a as i64);
        }
        self.post.wecke();
        false
    }

    /// App sichtbar oder verdeckt: Herd und Klang halten an, Konsole und Theke laufen weiter.
    pub fn sichtbar(&self, an: bool) {
        self.an_herd(AnHerd::Sichtbar(an));
        let mut z = sperre(&self.zustand);
        z.verdeckt = !an;
        if let Some(w) = &z.klang {
            w.pausiere(!an || z.ende.is_some());
        }
    }

    /// Das Programm spielt seinen ersten Klang: Tonfokus anfordern (bis [`Lauf::fertig`]).
    pub fn ton(&self) {
        self.wechsle(|z| {
            z.ton = true;
            self.post.sende_stand(art::TON, 1, "");
        });
    }

    /// Pegel, den der Tonfokus erlaubt (0 … 1).
    pub fn fokus(&self, pegel: f32) {
        if let Some(w) = &sperre(&self.zustand).klang {
            w.fokus(pegel);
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
        l.starte(include_bytes!("../../tests/demo.pkarton"), None, None, Attrappe::neu);
        assert_eq!(warte(&l, art::ANSICHT).zahl, Ansicht::Konsole as i64);
        let code = warte(&l, art::ENDE).zahl;
        let t = text(&l);
        assert_eq!((code, t.as_str()), (0, "Hallo aus der EXE\n— Programm beendet (Exit-Code 0)\n"));
        // eine neue Activity sieht dasselbe, auch wenn der Nutzer die App neu öffnet
        assert!(!l.verbinde(true));
        assert_eq!(warte(&l, art::ANSICHT).zahl, Ansicht::Konsole as i64);
        assert_eq!(text(&l), t);
    }

    #[test]
    fn kein_karton_ist_eine_lesbare_meldung() {
        let l = neu();
        l.starte(b"kein wasm", None, None, Attrappe::neu);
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
        // die neu aufgebaute Activity schließt auch gleich
        assert!(!l.verbinde(false));
        assert_eq!(l.post.nimm().map(|n| n.art), Some(art::SCHLIESSEN));
        // wer die App gleich wieder öffnet, bekommt einen neuen Lauf statt eines Fensters, das zugeht
        assert!(l.verbinde(true));
        assert_eq!(l.post.nimm(), None);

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
    fn nur_ein_ende_auch_aus_zwei_faeden() {
        for _ in 0..200 {
            let l = neu();
            std::thread::scope(|s| {
                s.spawn(|| l.fertig(0));
                s.spawn(|| l.fertig(3));
            });
            let enden: Vec<i64> = std::iter::from_fn(|| l.post.nimm()).filter(|n| n.art == art::ENDE).map(|n| n.zahl).collect();
            assert_eq!(enden, [sperre(&l.zustand).ende.unwrap() as i64]);
            assert_eq!(text(&l).matches("Programm beendet").count(), 1);
        }
    }

    #[test]
    fn spaet_gemeldetes_fenster_verdeckt_die_eingabe_nicht() {
        let l = neu();
        l.haupt(Ansicht::Herd);
        l.zeige(Ansicht::Konsole);
        // der Herd-Faden meldet das Fenster erst jetzt
        l.fenster(Ansicht::Herd, true);
        assert_eq!(sperre(&l.zustand).gezeigt, Some(Ansicht::Konsole));
        l.zeige_haupt();
        assert_eq!(sperre(&l.zustand).gezeigt, Some(Ansicht::Herd));
    }

    #[test]
    fn neue_activity_erst_die_ansicht_dann_ihre_nachrichten() {
        let l = neu();
        l.fenster(Ansicht::Theke, true);
        l.post.sende(art::THEKE, 0, "a();");
        assert!(!l.verbinde(true));
        let arten: Vec<i32> = std::iter::from_fn(|| l.post.nimm()).map(|n| n.art).collect();
        assert_eq!(arten, [art::ANSICHT, art::THEKE]);
    }

    #[test]
    fn tonfokus_vom_ersten_klang_bis_zum_ende() {
        let ton = |l: &Lauf| std::iter::from_fn(|| l.post.nimm()).filter(|n| n.art == art::TON).map(|n| n.zahl).collect::<Vec<_>>();
        let l = neu();
        l.ton();
        assert_eq!(ton(&l), [1]);
        l.fertig(0);
        assert_eq!(ton(&l), [0]);
        // ein auslaufender Programm-Faden holt ihn nicht zurück
        l.ton();
        assert!(ton(&l).is_empty());
        let ohne = neu();
        ohne.fertig(0);
        assert!(ton(&ohne).is_empty(), "Programm ohne Klang");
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
