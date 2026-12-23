//! Konsole: Mitschrift aller Ausgaben und die Eingabezeile. Anzeige in `Konsole.java`.
//!
//! Die Mitschrift liegt hier und nicht in der Ansicht: eine neu erzeugte Activity zeigt sie von vorn, und auch Herd- und
//! Theke-Programme schreiben mit (bricht eines mit einem Fehler ab, wird sie gezeigt). Texte wie im Terminal der EXE
//! (`ereignis::meldung_text`); jedes Stück ist fertig umbrochen, die Ansicht hängt nur an.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};

use pizzahost::ereignis::{meldung_text, Anzeige, Ereignis};
use pizzahost::laufen::Zeilenquelle;

use crate::lauf::{Ansicht, Lauf};
use crate::post::{art, Post};
use crate::sperre;

/// Arten der Stücke; gleiche Zahlen in `Konsole.java`.
pub mod stueck {
    pub const AUSGABE: i32 = 1;
    pub const FEHLERAUSGABE: i32 = 2;
    pub const WARNUNG: i32 = 3;
    pub const FEHLER: i32 = 4;
    pub const PANIK: i32 = 5;
    /// Antwort des Nutzers, steht hinter der Aufforderung
    pub const ECHO: i32 = 6;
    /// Hinweis der Hülle (Saat, Programmende)
    pub const HINWEIS: i32 = 7;
    /// `Bote.leeren` bzw. alte Zeilen entfallen: alles bisher Gezeigte weg (ohne Text)
    pub const LEEREN: i32 = 8;
}

/// So viele Bytes Text hebt die Mitschrift höchstens auf, danach entfallen die ältesten Stücke.
const HOECHSTENS: usize = 256 * 1024;
/// Größe, bis zu der sich Ausgaben desselben Typs zu einem Stück sammeln (die Ansicht setzt je Bild nur wenige).
const STUECK: usize = 1024;

#[derive(Default)]
struct Innen {
    stuecke: VecDeque<(i32, String)>,
    bytes: usize,
    /// so viele Stücke (von vorn) hat die Ansicht schon
    geholt: usize,
    /// die Ansicht weiß, dass es Neues gibt, und hat noch nicht alles geholt
    gemeldet: bool,
    /// die Ausgabe steht mitten in einer Zeile (`Bote.schreibe`)
    offene_zeile: bool,
    fehler: bool,
    ende: Option<i32>,
    /// offene Anfrage: Zahl gewünscht, Aufforderung
    anfrage: Option<(bool, String)>,
    /// Antwort des Nutzers; inneres `None` = Ende der Eingabe
    antwort: Option<Option<String>>,
    eof: bool,
}

pub struct Konsole {
    innen: Mutex<Innen>,
    /// Der UI-Faden wartet auf `innen` ([`Konsole::innen_ui`])
    ui_wartet: AtomicBool,
    geantwortet: Condvar,
    post: Arc<Post>,
}

impl Konsole {
    pub fn neu(post: Arc<Post>) -> Konsole {
        Konsole { innen: Mutex::default(), ui_wartet: AtomicBool::new(false), geantwortet: Condvar::new(), post }
    }

    /// Sperre für den Programm-Faden: lässt dem UI-Faden den Vortritt.
    fn innen(&self) -> MutexGuard<'_, Innen> {
        while self.ui_wartet.load(Ordering::Acquire) {
            std::thread::yield_now();
        }
        sperre(&self.innen)
    }

    /// Sperre für den UI-Faden. `Mutex` ist nicht gerecht: Ein Programm, das ununterbrochen schreibt, nähme sie sich immer
    /// wieder zuerst, und die App stünde („reagiert nicht“).
    fn innen_ui(&self) -> MutexGuard<'_, Innen> {
        self.ui_wartet.store(true, Ordering::Release);
        let i = sperre(&self.innen);
        self.ui_wartet.store(false, Ordering::Release);
        i
    }

    fn dazu(&self, i: &mut Innen, typ: i32, text: &str) {
        i.offene_zeile = !text.ends_with('\n');
        i.bytes += text.len();
        // schon Abgeholtes nicht mehr ändern
        let offen = i.geholt < i.stuecke.len();
        match i.stuecke.back_mut() {
            Some((t, s)) if offen && *t == typ && s.len() < STUECK => s.push_str(text),
            _ => i.stuecke.push_back((typ, text.to_string())),
        }
        let mut luecke = false;
        while i.bytes > HOECHSTENS && i.stuecke.len() > 1 {
            if let Some((_, s)) = i.stuecke.pop_front() {
                i.bytes -= s.len();
                luecke |= i.geholt == 0;
                i.geholt = i.geholt.saturating_sub(1);
            }
        }
        // Die Ansicht kam nicht nach: von vorn, statt Zeilen über der Lücke zusammenzukleben
        if luecke {
            i.stuecke.push_front((stueck::LEEREN, String::new()));
        }
        if !std::mem::replace(&mut i.gemeldet, true) {
            self.post.sende_stand(art::KONSOLE, 0, "");
        }
    }

    /// Eigene Zeile(n), auch wenn die Ausgabe gerade mitten in einer Zeile steht.
    fn zeile(&self, typ: i32, text: &str) {
        let mut i = self.innen();
        let vorn = if i.offene_zeile { "\n" } else { "" };
        i.fehler |= matches!(typ, stueck::FEHLER | stueck::PANIK);
        self.dazu(&mut i, typ, &format!("{}{}\n", vorn, text));
    }

    pub fn ereignis(&self, e: &Ereignis) {
        // nach einem Abbruch der Hülle läuft das Programm vielleicht noch aus – unter „beendet“ steht nichts mehr
        if self.innen().ende.is_some() {
            return;
        }
        match e {
            Ereignis::Ausgabe { text, umbruch } => {
                let mut i = self.innen();
                if *umbruch {
                    self.dazu(&mut i, stueck::AUSGABE, &format!("{}\n", text));
                } else if !text.is_empty() {
                    self.dazu(&mut i, stueck::AUSGABE, text);
                }
            }
            Ereignis::Eingabe { text: Some(t) } => self.dazu(&mut self.innen(), stueck::ECHO, &format!("{}\n", t)),
            Ereignis::Leeren => {
                let mut i = self.innen();
                i.stuecke.clear();
                (i.bytes, i.geholt) = (0, 0);
                self.dazu(&mut i, stueck::LEEREN, "");
                i.offene_zeile = false;
            }
            Ereignis::Fehlerausgabe { text } => self.zeile(stueck::FEHLERAUSGABE, text),
            Ereignis::Warnung { text, datei, zeile, spalte, .. } => self.zeile(stueck::WARNUNG, &meldung_text(text, datei.as_deref(), *zeile, *spalte)),
            Ereignis::Fehler { text, datei, zeile, spalte, detail, .. } => {
                if let Some(d) = detail {
                    // wie `--debug` der EXE, aber nur ins Protokoll (logcat): in der App gibt es keine Optionen
                    eprintln!("detail: {}", d);
                }
                self.zeile(stueck::FEHLER, &meldung_text(text, datei.as_deref(), *zeile, *spalte));
            }
            Ereignis::Panik { text } => self.zeile(stueck::PANIK, text),
            // `ende` meldet der Lauf ([`Konsole::ende`]); alles andere geht an Fenster, Klang und Vorratskammer
            Ereignis::Eingabe { text: None } | Ereignis::Ende { .. } | Ereignis::Ui { .. } | Ereignis::Vorrat { .. } | Ereignis::Herd { .. } | Ereignis::Klang { .. } => {}
        }
    }

    /// Fehler der Hülle selbst (kein Programm, keine Grafik, Panik).
    pub fn fehlermeldung(&self, text: &str) {
        self.zeile(stueck::FEHLER, text);
    }

    pub fn hinweis(&self, text: &str) {
        self.zeile(stueck::HINWEIS, text);
    }

    /// Hat das Programm oder die Hülle einen Fehler gemeldet?
    pub fn fehler_gemeldet(&self) -> bool {
        self.innen().fehler
    }

    pub fn ende(&self, exit_code: i32) {
        self.innen().ende = Some(exit_code);
        self.hinweis(&format!("— Programm beendet (Exit-Code {})", exit_code));
        self.post.sende_stand(art::ENDE, exit_code as i64, "");
    }

    /// Nächstes Stück für die Ansicht (UI-Faden).
    pub fn hole(&self) -> Option<(i32, String)> {
        let mut i = self.innen_ui();
        let s = i.stuecke.get(i.geholt).cloned();
        i.geholt += s.is_some() as usize;
        i.gemeldet = s.is_some();
        s
    }

    /// Eine neue Ansicht ist da: alles von vorn, dazu offene Anfrage und Ende.
    pub fn verbinde(&self) {
        let mut i = self.innen_ui();
        i.geholt = 0;
        i.gemeldet = true;
        self.post.verwerfe(100..200);
        self.post.sende(art::KONSOLE, 0, "");
        if let Some((zahl, text)) = &i.anfrage {
            self.post.sende(art::EINGABE, *zahl as i64, text.clone());
        }
        if let Some(c) = i.ende {
            self.post.sende(art::ENDE, c as i64, "");
        }
    }

    /// Fragt den Nutzer und wartet auf die Antwort (Programm-Faden).
    fn frage(&self, zahl: bool, aufforderung: &str) -> Option<String> {
        let mut i = self.innen();
        if i.eof {
            return None;
        }
        i.anfrage = Some((zahl, aufforderung.to_string()));
        i.antwort = None;
        self.post.sende_stand(art::EINGABE, zahl as i64, aufforderung);
        let antwort = loop {
            if let Some(a) = i.antwort.take() {
                break a;
            }
            i = self.geantwortet.wait(i).unwrap_or_else(|e| e.into_inner());
        };
        i.anfrage = None;
        i.eof = antwort.is_none();
        self.post.sende_stand(art::EINGABE, -1, "");
        antwort
    }

    /// Antwort des Nutzers (UI-Faden); `None` = Ende der Eingabe. Ohne offene Anfrage wirkungslos.
    pub fn antworte(&self, text: Option<String>) {
        let mut i = self.innen_ui();
        if i.anfrage.is_some() && i.antwort.is_none() {
            i.antwort = Some(text);
            self.geantwortet.notify_all();
        }
    }
}

/// Senke des Laufs: alles in die Mitschrift.
pub struct KonsolenAnzeige(pub Arc<Lauf>);

impl Anzeige for KonsolenAnzeige {
    fn ereignis(&mut self, e: Ereignis) {
        self.0.konsole.ereignis(&e);
    }
    fn hinweis(&mut self, text: &str) {
        self.0.konsole.hinweis(text);
    }
}

/// `Bestellannahme`: die Eingabezeile der App. Fragt ein Herd- oder Theke-Programm, zeigt die App so lange die Konsole.
pub struct KonsolenQuelle(pub Arc<Lauf>);

impl Zeilenquelle for KonsolenQuelle {
    fn naechste(&mut self, zahl: bool, aufforderung: &str) -> Option<String> {
        self.0.zeige(Ansicht::Konsole);
        let a = self.0.konsole.frage(zahl, aufforderung);
        self.0.zeige_haupt();
        a
    }
    /// wie ein Terminal: bis zum Ende der Eingabe kann immer noch etwas kommen
    fn hat_mehr(&self) -> bool {
        !sperre(&self.0.konsole.innen).eof
    }
}

#[cfg(target_os = "android")]
mod eingang {
    //! JNI-Eingänge von `Konsole.java` (UI-Faden).
    use jni_sys::{jclass, jint, jstring, JNIEnv};

    use crate::jni::{grenze, merke_text, rust_text};
    use crate::lauf::lauf;

    /// `static native void verbinde()`: neue Ansicht, alles von vorn.
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Konsole_verbinde(_env: *mut JNIEnv, _k: jclass) {
        grenze(|| {
            if let Some(l) = lauf() {
                l.konsole.verbinde();
            }
        })
    }

    /// `static native int holeStueck()`: Art des nächsten Stücks oder 0; der Text folgt mit `Kern.text()`.
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Konsole_holeStueck(_env: *mut JNIEnv, _k: jclass) -> jint {
        grenze(|| match lauf().and_then(|l| l.konsole.hole()) {
            Some((art, text)) => {
                merke_text(text);
                art
            }
            None => 0,
        })
    }

    /// `static native void antworte(String text)`; `null` = Ende der Eingabe.
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Konsole_antworte(env: *mut JNIEnv, _k: jclass, text: jstring) {
        grenze(|| {
            if let Some(l) = lauf() {
                l.konsole.antworte(if text.is_null() { None } else { Some(rust_text(env, text)) });
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn konsole() -> Konsole {
        Konsole::neu(Arc::new(Post::neu(Box::new(|| {}))))
    }
    fn alles(k: &Konsole) -> Vec<(i32, String)> {
        std::iter::from_fn(|| k.hole()).collect()
    }
    fn aus(text: &str, umbruch: bool) -> Ereignis {
        Ereignis::Ausgabe { text: text.into(), umbruch }
    }

    #[test]
    fn stuecke_sammeln_und_von_vorn() {
        let k = konsole();
        k.ereignis(&aus("eins", true));
        k.ereignis(&aus("zwei", true));
        assert_eq!(alles(&k), vec![(stueck::AUSGABE, "eins\nzwei\n".into())]);
        // Abgeholtes ändert sich nicht mehr
        k.ereignis(&aus("drei", true));
        assert_eq!(alles(&k), vec![(stueck::AUSGABE, "drei\n".into())]);
        k.verbinde();
        assert_eq!(alles(&k).iter().map(|s| s.1.as_str()).collect::<String>(), "eins\nzwei\ndrei\n");
    }

    #[test]
    fn meldungen_beginnen_auf_eigener_zeile() {
        let k = konsole();
        k.ereignis(&aus("Name? ", false));
        k.ereignis(&Ereignis::Warnung { code: "W0001".into(), text: "W0001: x".into(), datei: None, zeile: Some(2), spalte: Some(3) });
        k.hinweis("fertig");
        assert_eq!(
            alles(&k),
            vec![(stueck::AUSGABE, "Name? ".into()), (stueck::WARNUNG, "\nW0001: x (Zeile 2, Spalte 3)\n".into()), (stueck::HINWEIS, "fertig\n".into())]
        );
        assert!(!k.fehler_gemeldet());
        k.fehlermeldung("kaputt");
        assert!(k.fehler_gemeldet());
        k.ende(2);
        k.ereignis(&aus("zu spät", true));
        assert!(alles(&k).last().is_some_and(|s| s.1.ends_with("— Programm beendet (Exit-Code 2)\n")));
    }

    #[test]
    fn leeren_verwirft_auch_nicht_geholtes() {
        let k = konsole();
        k.ereignis(&aus("weg", true));
        k.ereignis(&Ereignis::Leeren);
        k.ereignis(&aus("da", true));
        assert_eq!(alles(&k), vec![(stueck::LEEREN, "".into()), (stueck::AUSGABE, "da\n".into())]);
    }

    #[test]
    fn mitschrift_bleibt_begrenzt() {
        let k = konsole();
        let zeile = "x".repeat(999);
        for _ in 0..2000 {
            k.ereignis(&aus(&zeile, true));
        }
        k.ereignis(&aus("letzte", true));
        let s = alles(&k);
        assert_eq!(s.iter().filter(|s| s.0 == stueck::LEEREN).count(), 1);
        assert_eq!(s[0].0, stueck::LEEREN, "die Ansicht fängt über der Lücke neu an");
        let t: String = s.into_iter().map(|s| s.1).collect();
        assert!(t.len() <= HOECHSTENS && t.len() > HOECHSTENS / 2, "{}", t.len());
        assert!(t.ends_with("letzte\n"));
    }

    #[test]
    fn ausgabeflut_haelt_die_ansicht_nicht_auf() {
        let k = Arc::new(konsole());
        let ende = Arc::new(AtomicBool::new(false));
        let (k2, e2) = (k.clone(), ende.clone());
        let f = std::thread::spawn(move || {
            while !e2.load(Ordering::Relaxed) {
                k2.ereignis(&aus("x", true));
            }
        });
        let t0 = std::time::Instant::now();
        for _ in 0..200 {
            k.hole();
        }
        let dauer = t0.elapsed();
        ende.store(true, Ordering::Relaxed);
        f.join().unwrap();
        assert!(dauer.as_secs() < 5, "{:?}", dauer);
    }

    #[test]
    fn neues_wird_gemeldet_bis_alles_geholt_ist() {
        let k = konsole();
        let gemeldet = || std::iter::from_fn(|| k.post.nimm()).filter(|n| n.art == art::KONSOLE).count();
        k.ereignis(&aus("a", true));
        assert_eq!(gemeldet(), 1);
        k.ereignis(&aus("b", true));
        assert_eq!(gemeldet(), 0, "die Ansicht holt noch");
        assert_eq!(alles(&k).len(), 1);
        k.ereignis(&aus("c", true));
        assert_eq!(gemeldet(), 1);
    }

    #[test]
    fn frage_und_antwort_bis_zum_ende() {
        let k = Arc::new(konsole());
        let k2 = k.clone();
        let f = std::thread::spawn(move || (k2.frage(true, "Zahl?"), k2.frage(false, ""), k2.frage(false, "")));
        let antworte = |t: Option<&str>, zahl: i64| {
            // auf die Anfrage warten, dann antworten
            while k.post.nimm().map(|n| (n.art, n.zahl)) != Some((art::EINGABE, zahl)) {
                std::thread::yield_now();
            }
            k.antworte(t.map(String::from));
        };
        antworte(Some("7"), 1);
        antworte(None, 0);
        // nach dem Ende der Eingabe fragt niemand mehr
        assert_eq!(f.join().unwrap(), (Some("7".into()), None, None));
        k.antworte(Some("zu spät".into()));
        assert!(sperre(&k.innen).antwort.is_none());
    }
}
