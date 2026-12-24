//! Konsole: Mitschrift aller Ausgaben und die Eingabezeile. Anzeige in `Konsole.java`.
//!
//! Die Mitschrift liegt hier und nicht in der Ansicht: eine neu erzeugte Activity zeigt sie von vorn, und auch Herd- und
//! Theke-Programme schreiben mit (bricht eines mit einem Fehler ab, wird sie gezeigt). Texte wie im Terminal der EXE
//! (`ereignis::meldung_text`); jedes Stück ist fertig umbrochen, die Ansicht hängt nur an.
//!
//! **Flut:** Ist die Ansicht weit zurück, springt sie ans Ende ([`Konsole::vorspulen`]) und holt das Übersprungene blockweise
//! von hinten nach vorn nach, sobald nichts Neues mehr kommt ([`Konsole::hole_aelter`]) – man sieht immer das Neueste.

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
    /// ungefangene Ananas und Schrittlimit: im Playground andere Farben als ein PizzaFehler
    pub const ANANAS: i32 = 9;
    pub const LIMIT: i32 = 10;
    /// Ende der Eingabe, steht wie [`ECHO`] hinter der Aufforderung
    pub const ECHO_ENDE: i32 = 11;
    /// vor allem Gezeigten sind Ausgaben entfallen (ohne Text; nur aus `hole_aelter`)
    pub const GEKUERZT: i32 = 12;
}

/// Steht vor der ersten Fehlermeldung des Programms: Wer die App nur benutzt, kennt weder Ananas noch PizzaFehler (K-216).
const UNERWARTET: &str = "Es ist ein unerwarteter Fehler aufgetreten. Technische Angaben:";

/// So viele Bytes Text hebt die Mitschrift höchstens auf, danach entfallen die ältesten Stücke.
const HOECHSTENS: usize = 256 * 1024;
/// So viele Zeilen höchstens (wie die Konsole des Playgrounds, `MAX_EINTRAEGE` in `ui/src/konsole.js`; dort bleiben die ersten
/// stehen, hier wie im Terminal die letzten – sonst sähe man Fehler und Ende nicht).
const HOECHSTENS_ZEILEN: usize = 5000;
/// Größe, bis zu der sich Ausgaben desselben Typs zu einem Stück sammeln (die Ansicht setzt je Bild nur wenige); längere Texte
/// werden so geteilt.
const STUECK: usize = 512;
/// Ab diesem Rückstand ([`aufwand`], sonst liefen kurze Zeilen immer hinterher) lohnt sich das Vorspulen.
const RUECKSTAND: usize = 32 * 1024;
/// Höchster Aufwand ([`aufwand`]) eines Sprungs ans Ende und eines Blocks, in dem Übersprungenes nachkommt.
const HOECHSTENS_AUFWAND: usize = 8 * 1024;

#[derive(Default)]
struct Innen {
    stuecke: VecDeque<(i32, String)>,
    bytes: usize,
    /// Zeilenumbrüche in `stuecke`
    zeilen: usize,
    /// so viele Stücke (von vorn) hat die Ansicht schon oder hat sie übersprungen
    geholt: usize,
    /// davon übersprungen und noch nicht nachgeholt
    aelter: usize,
    /// Block, den [`Konsole::hole_aelter`] gerade ausgibt
    block: Option<VecDeque<(i32, String)>>,
    /// alte Stücke sind entfallen
    gekuerzt: bool,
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

fn umbrueche(s: &str) -> usize {
    s.bytes().filter(|b| *b == b'\n').count()
}

/// Was ein Stück die Ansicht kostet: Jede Zeile ist ein Absatz und beim Umbruch weit teurer als ihre Zeichen (auch in
/// `Konsole.java`).
fn aufwand(s: &str) -> usize {
    s.len() + 15 * umbrueche(s)
}

impl Innen {
    /// Hängt ein Stück an (oder ans letzte dran) und lässt die ältesten entfallen.
    fn stueck(&mut self, typ: i32, text: &str) {
        self.bytes += text.len();
        self.zeilen += umbrueche(text);
        // schon Abgeholtes nicht mehr ändern
        let offen = self.geholt < self.stuecke.len();
        match self.stuecke.back_mut() {
            Some((t, s)) if offen && *t == typ && s.len() < STUECK => s.push_str(text),
            _ => self.stuecke.push_back((typ, text.to_string())),
        }
        let mut luecke = false;
        while (self.bytes > HOECHSTENS || self.zeilen > HOECHSTENS_ZEILEN) && self.stuecke.len() > 1 {
            if let Some((_, s)) = self.stuecke.pop_front() {
                self.bytes -= s.len();
                self.zeilen -= umbrueche(&s);
                self.gekuerzt = true;
                luecke |= self.geholt == 0;
                self.geholt = self.geholt.saturating_sub(1);
                self.aelter = self.aelter.saturating_sub(1);
            }
        }
        // Die Ansicht kam nicht nach: von vorn, statt Zeilen über der Lücke zusammenzukleben
        if luecke {
            self.stuecke.push_front((stueck::LEEREN, String::new()));
        }
    }

    /// Erstes Stück eines Endes vor `bis`, das etwa `menge` Aufwand macht, möglichst an einem Zeilenanfang.
    fn anfang(&self, von: usize, bis: usize, menge: usize) -> usize {
        let menge = menge.min(HOECHSTENS_AUFWAND);
        let (mut ab, mut n) = (bis, 0);
        while ab > von && (n < menge || (n < 2 * menge && !self.stuecke[ab - 1].1.ends_with('\n'))) {
            ab -= 1;
            n += aufwand(&self.stuecke[ab].1);
        }
        ab
    }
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
        // ein einziger riesiger Text hielte die Ansicht sonst lange auf
        let mut rest = text;
        while rest.len() > STUECK {
            let mut bis = STUECK;
            while !rest.is_char_boundary(bis) {
                bis -= 1;
            }
            let (teil, danach) = rest.split_at(bis);
            i.stueck(typ, teil);
            rest = danach;
        }
        i.stueck(typ, rest);
        if !std::mem::replace(&mut i.gemeldet, true) {
            self.post.sende_stand(art::KONSOLE, 0, "");
        }
    }

    fn leere_innen(&self, i: &mut Innen) {
        i.stuecke.clear();
        (i.bytes, i.zeilen, i.geholt, i.aelter) = (0, 0, 0, 0);
        i.block = None;
        i.gekuerzt = false;
        self.dazu(i, stueck::LEEREN, "");
        i.offene_zeile = false;
    }

    /// Eigene Zeile(n), auch wenn die Ausgabe gerade mitten in einer Zeile steht.
    fn zeile(&self, typ: i32, text: &str) {
        let mut i = self.innen();
        let vorn = if i.offene_zeile { "\n" } else { "" };
        i.fehler |= matches!(typ, stueck::FEHLER | stueck::ANANAS | stueck::LIMIT | stueck::PANIK);
        self.dazu(&mut i, typ, &format!("{}{}\n", vorn, text));
    }

    /// Fehler, mit dem das Programm endet: erst ein Satz für jeden ([`UNERWARTET`], einmal je Lauf), dann die Meldung der Sprache.
    fn programmfehler(&self, typ: i32, text: &str) {
        if self.fehler_gemeldet() {
            self.zeile(typ, text);
        } else {
            self.zeile(typ, &format!("{}\n{}", UNERWARTET, text));
        }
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
            // Text wie im Playground; in einem Terminal steht dort das `^D`
            Ereignis::Eingabe { text: None } => self.dazu(&mut self.innen(), stueck::ECHO_ENDE, "⏎ Eingabe beendet (EOF)\n"),
            Ereignis::Leeren => {
                let mut i = self.innen();
                self.leere_innen(&mut i);
            }
            Ereignis::Fehlerausgabe { text } => self.zeile(stueck::FEHLERAUSGABE, text),
            Ereignis::Warnung { text, datei, zeile, spalte, .. } => self.zeile(stueck::WARNUNG, &meldung_text(text, datei.as_deref(), *zeile, *spalte)),
            Ereignis::Fehler { art, text, datei, zeile, spalte, detail, .. } => {
                if let Some(d) = detail {
                    // wie `--debug` der EXE, aber nur ins Protokoll (logcat): in der App gibt es keine Optionen
                    eprintln!("detail: {}", d);
                }
                let typ = match art.as_str() {
                    "ananas" => stueck::ANANAS,
                    "limit" => stueck::LIMIT,
                    _ => stueck::FEHLER,
                };
                self.programmfehler(typ, &meldung_text(text, datei.as_deref(), *zeile, *spalte));
            }
            Ereignis::Panik { text } => self.programmfehler(stueck::PANIK, text),
            // `ende` meldet der Lauf ([`Konsole::ende`]); alles andere geht an Fenster, Klang, Vorratskammer und Zwischenablage
            Ereignis::Ende { .. } | Ereignis::Ui { .. } | Ereignis::Vorrat { .. } | Ereignis::Herd { .. } | Ereignis::Klang { .. } | Ereignis::Zwischenablage { .. } | Ereignis::Stammtisch { .. } | Ereignis::Link { .. } => {}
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
        {
            // Nach einem Abbruch der Hülle läuft der Programm-Faden noch aus: Seine Fragen bekommen „Ende der Eingabe“, auch eine offene
            let mut i = self.innen();
            i.ende = Some(exit_code);
            i.eof = true;
            if i.anfrage.take().is_some() {
                i.antwort = Some(None);
                self.geantwortet.notify_all();
            }
        }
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

    /// Springt ans Ende (die letzten rund `menge` [`aufwand`]), wenn die Ansicht weit zurück ist. `true`: Sie muss sich leeren und
    /// mit [`Konsole::hole`] neu beginnen; das Übersprungene liefert danach [`Konsole::hole_aelter`].
    pub fn vorspulen(&self, menge: usize) -> bool {
        let mut i = self.innen_ui();
        let offen: usize = i.stuecke.range(i.geholt..).map(|s| aufwand(&s.1)).sum();
        if offen <= RUECKSTAND {
            return false;
        }
        let ab = i.anfang(i.geholt, i.stuecke.len(), menge);
        if ab == i.geholt {
            return false;
        }
        (i.geholt, i.aelter, i.block) = (ab, ab, None);
        true
    }

    /// Übersprungenes, von hinten nach vorn: Stücke **eines** Blocks in Lesereihenfolge, dann `None`; der nächste Aufruf beginnt
    /// den Block davor (etwa `menge` [`aufwand`]). `None` gleich beim ersten Aufruf: Es gibt nichts Älteres mehr.
    pub fn hole_aelter(&self, menge: usize) -> Option<(i32, String)> {
        let mut i = self.innen_ui();
        if i.block.is_none() {
            let bis = i.aelter;
            let ab = i.anfang(0, bis, menge);
            let mut b: VecDeque<_> = i.stuecke.range(ab..bis).filter(|s| s.0 != stueck::LEEREN).cloned().collect();
            i.aelter = ab;
            if b.is_empty() && i.gekuerzt {
                b.push_back((stueck::GEKUERZT, String::new()));
            }
            i.block = Some(b);
        }
        let s = i.block.as_mut().and_then(|b| b.pop_front());
        if s.is_none() {
            i.block = None;
        }
        s
    }

    /// Alles, was die Mitschrift noch hat (zum Kopieren).
    pub fn text(&self) -> String {
        self.innen_ui().stuecke.iter().map(|s| s.1.as_str()).collect()
    }

    /// „Leeren“ im Menü: wie `Bote.leeren()`, eine offene Anfrage bleibt.
    pub fn leere(&self) {
        let mut i = self.innen_ui();
        self.leere_innen(&mut i);
    }

    /// Eine neue Ansicht ist da: alles von vorn, dazu offene Anfrage und Ende.
    pub fn verbinde(&self) {
        let mut i = self.innen_ui();
        (i.geholt, i.aelter, i.block) = (0, 0, None);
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
        i.eof |= antwort.is_none();
        if i.ende.is_none() {
            self.post.sende_stand(art::EINGABE, -1, "");
        }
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
        if let Ereignis::Fehler { code, text, detail, .. } = &e {
            eprintln!("{}: {} {}", code, text, detail.as_deref().unwrap_or(""));
        }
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
        !self.0.konsole.innen().eof
    }
}

#[cfg(target_os = "android")]
mod eingang {
    //! JNI-Eingänge von `Konsole.java` (UI-Faden).
    use jni_sys::{jboolean, jclass, jint, jstring, JNIEnv};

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

    /// `static native boolean vorspulen(int menge)`: `true` = Ansicht leeren, es geht kurz vor dem Ende weiter.
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Konsole_vorspulen(_env: *mut JNIEnv, _k: jclass, menge: jint) -> jboolean {
        grenze(|| lauf().is_some_and(|l| l.konsole.vorspulen(menge.max(1) as usize)))
    }

    /// `static native int holeAelter(int menge)`: wie `holeStueck`, aber Übersprungenes; 0 = Block zu Ende.
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Konsole_holeAelter(_env: *mut JNIEnv, _k: jclass, menge: jint) -> jint {
        grenze(|| match lauf().and_then(|l| l.konsole.hole_aelter(menge.max(1) as usize)) {
            Some((art, text)) => {
                merke_text(text);
                art
            }
            None => 0,
        })
    }

    /// `static native void merkeAlles()`: die ganze Mitschrift; der Text folgt mit `Kern.text()`.
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Konsole_merkeAlles(_env: *mut JNIEnv, _k: jclass) {
        grenze(|| merke_text(lauf().map(|l| l.konsole.text()).unwrap_or_default()))
    }

    /// `static native void leereAlles()`
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Konsole_leereAlles(_env: *mut JNIEnv, _k: jclass) {
        grenze(|| {
            if let Some(l) = lauf() {
                l.konsole.leere();
            }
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

    /// Was eine Ansicht zeigt, die nach jedem Vorspulen das Übersprungene davorsetzt.
    fn gezeigt(k: &Konsole, menge: usize) -> (String, String, bool) {
        assert!(k.vorspulen(menge));
        let hinten: String = alles(k).into_iter().map(|s| s.1).collect();
        let (mut vorn, mut gekuerzt) = (String::new(), false);
        loop {
            let b: Vec<_> = std::iter::from_fn(|| k.hole_aelter(4000)).collect();
            if b.is_empty() || std::mem::replace(&mut gekuerzt, b[0].0 == stueck::GEKUERZT) {
                return (vorn, hinten, gekuerzt);
            }
            vorn.insert_str(0, &b.into_iter().map(|s| s.1).collect::<String>());
        }
    }

    #[test]
    fn vorspulen_zeigt_das_ende_und_holt_den_rest_nach() {
        let k = konsole();
        let zeilen: Vec<String> = (0..4000).map(|n| format!("Zeile {:04} äöü", n)).collect();
        zeilen.iter().for_each(|z| k.ereignis(&aus(z, true)));
        let (vorn, hinten, gekuerzt) = gezeigt(&k, 2000);
        assert!(hinten.starts_with("Zeile ") && hinten.ends_with("Zeile 3999 äöü\n") && hinten.len() < 4096, "{}", hinten.len());
        assert!(!gekuerzt);
        assert_eq!(format!("{}{}", vorn, hinten), zeilen.join("\n") + "\n");
        // nichts Neues: kein Sprung, und Neues wird einfach angehängt
        assert!(!k.vorspulen(2000));
        k.ereignis(&aus("noch eine", true));
        assert!(!k.vorspulen(2000));
        assert_eq!(alles(&k), vec![(stueck::AUSGABE, "noch eine\n".into())]);
    }

    /// 5000 Zeilen mit einer Ziffer sind nur 10 KB, kosten die Ansicht aber so viel wie 80 KB Text.
    #[test]
    fn auch_kurze_zeilen_werden_vorgespult() {
        let k = konsole();
        let soll: String = (0..4000).map(|n| format!("{}\n", n % 10)).collect();
        (0..4000).for_each(|n| k.ereignis(&aus(&(n % 10).to_string(), true)));
        let (vorn, hinten, _) = gezeigt(&k, 2000);
        assert!(hinten.len() < 2000, "{}", hinten.len());
        assert_eq!(vorn + &hinten, soll);
        // ein kleiner Rückstand wird einfach gezeigt
        (0..500).for_each(|_| k.ereignis(&aus("1", true)));
        assert!(!k.vorspulen(2000));
    }

    #[test]
    fn nachholen_waehrend_neues_kommt_und_altes_entfaellt() {
        let k = konsole();
        let schreibe = |von: usize, bis: usize| (von..bis).for_each(|n| k.ereignis(&aus(&format!("{:0>50}", n), true)));
        schreibe(0, 4000);
        assert!(k.vorspulen(1000));
        let erstes = alles(&k)[0].1[..50].parse::<usize>().unwrap();
        // ein angefangener Block bleibt ganz, danach geht es lückenlos davor weiter
        let mut block = vec![k.hole_aelter(4000).unwrap()];
        schreibe(4000, 6000);
        block.extend(std::iter::from_fn(|| k.hole_aelter(4000)));
        let mut vorn = String::new();
        while !block.is_empty() && block[0].0 != stueck::GEKUERZT {
            vorn.insert_str(0, &block.iter().map(|s| s.1.as_str()).collect::<String>());
            block = std::iter::from_fn(|| k.hole_aelter(4000)).collect();
        }
        let nummern: Vec<usize> = vorn.lines().map(|z| z.parse().unwrap()).collect();
        assert_eq!(nummern, (nummern[0]..erstes).collect::<Vec<_>>());
        // die ersten 1000 der höchstens 5000 Zeilen sind inzwischen entfallen
        assert!((1000..1100).contains(&nummern[0]), "{}", nummern[0]);
        assert_eq!(block, [(stueck::GEKUERZT, String::new())]);
    }

    #[test]
    fn hoechstens_5000_zeilen() {
        let k = konsole();
        (0..12_345).for_each(|n| k.ereignis(&aus(&n.to_string(), true)));
        let t = k.text();
        let n = t.lines().count();
        assert!(n <= HOECHSTENS_ZEILEN && n > HOECHSTENS_ZEILEN - 600, "{}", n);
        assert!(t.ends_with("\n12344\n"));
        // auch ohne Sprung erfährt die Ansicht, dass vorn etwas fehlt
        alles(&k);
        assert_eq!(k.hole_aelter(4000).map(|s| s.0), Some(stueck::GEKUERZT));
        assert_eq!(k.hole_aelter(4000), None);
        k.leere();
        assert_eq!((k.hole_aelter(4000), k.text().as_str()), (None, ""));
    }

    #[test]
    fn ein_riesiger_text_kommt_in_kleinen_stuecken() {
        let k = konsole();
        let text = "ä🍕b".repeat(20_000);
        k.ereignis(&aus(&text, true));
        assert_eq!(k.text(), text.clone() + "\n");
        let s = alles(&k);
        assert!(s.iter().all(|s| s.1.len() <= 2 * STUECK));
        // auch ganz ohne Zeilenumbruch springt die Ansicht ans Ende
        k.verbinde();
        let (vorn, hinten, _) = gezeigt(&k, 4000);
        assert!(hinten.len() <= 10_000);
        assert_eq!(vorn + &hinten, text + "\n");
    }

    #[test]
    fn fehlerarten_wie_im_playground() {
        let k = konsole();
        for (art, soll) in [("pizzafehler", stueck::FEHLER), ("ananas", stueck::ANANAS), ("limit", stueck::LIMIT), ("intern", stueck::FEHLER)] {
            k.ereignis(&Ereignis::Fehler { code: "X".into(), art: art.into(), text: "x".into(), datei: None, zeile: None, spalte: None, detail: None });
            let s = alles(&k);
            assert_eq!((s.len(), s[0].0), (1, soll));
            assert!(s[0].1.ends_with("x\n"));
        }
        assert!(k.fehler_gemeldet());
    }

    #[test]
    fn vor_dem_ersten_fehler_steht_ein_satz_fuer_jeden() {
        let fehler = |t: &str| Ereignis::Fehler { code: "X".into(), art: "ananas".into(), text: t.into(), datei: None, zeile: Some(1), spalte: Some(2), detail: None };
        let k = konsole();
        k.ereignis(&aus("offen", false));
        k.ereignis(&fehler("Ungefangene Ananas – A: b."));
        k.ereignis(&fehler("noch einer"));
        assert_eq!(k.text(), format!("offen\n{}\nUngefangene Ananas – A: b. (Zeile 1, Spalte 2)\nnoch einer (Zeile 1, Spalte 2)\n", UNERWARTET));
        let k = konsole();
        k.ereignis(&Ereignis::Panik { text: "PIZZA-PANIK".into() });
        assert_eq!(alles(&k), vec![(stueck::PANIK, format!("{}\nPIZZA-PANIK\n", UNERWARTET))]);
        // Meldungen der Hülle sind schon für jeden verständlich
        let k = konsole();
        k.fehlermeldung("keine Grafik");
        assert_eq!(k.text(), "keine Grafik\n");
    }

    #[test]
    fn nach_dem_ende_fragt_niemand_mehr() {
        // eine offene Frage: der Abbruch weckt sie
        let k = Arc::new(konsole());
        let k2 = k.clone();
        let f = std::thread::spawn(move || k2.frage(false, "Name? "));
        while sperre(&k.innen).anfrage.is_none() {
            std::thread::yield_now();
        }
        k.ende(2);
        assert_eq!(f.join().unwrap(), None);
        // eine spätere: gleich „Ende der Eingabe“, und die Ansicht erfährt nichts davon
        assert_eq!(k.frage(true, "Alter? "), None);
        k.verbinde();
        let arten: Vec<i32> = std::iter::from_fn(|| k.post.nimm()).map(|n| n.art).collect();
        assert_eq!(arten, [art::KONSOLE, art::ENDE]);
        assert_eq!(k.text(), "— Programm beendet (Exit-Code 2)\n");
    }

    #[test]
    fn leeren_im_menue_laesst_die_anfrage_offen() {
        let k = Arc::new(konsole());
        let k2 = k.clone();
        let f = std::thread::spawn(move || {
            k2.ereignis(&aus("Name? ", false));
            let a = k2.frage(false, "Name? ");
            k2.ereignis(&Ereignis::Eingabe { text: a.clone() });
            a
        });
        while sperre(&k.innen).anfrage.is_none() {
            std::thread::yield_now();
        }
        k.leere();
        k.antworte(None);
        assert_eq!(f.join().unwrap(), None);
        assert_eq!(k.text(), "⏎ Eingabe beendet (EOF)\n");
    }
}
