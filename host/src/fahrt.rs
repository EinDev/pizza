//! Fahrtenschreiber (K-191): schreibt mit, was von außen in ein Programm kommt – Ereignisse des Fensters, getippte Zeilen, Uhrzeit,
//! gelesene Vorratskammern –, und spielt es wieder ab. Alles andere rechnet ein Programm bei gleicher Saat gleich; ein Fehler lässt
//! sich so ohne das Gerät nachstellen, auf dem er auftrat (`pizza-host prog.pkarton --abspielen=datei`).
//!
//! **Format:** Zeilen `<ms seit Beginn>\t<art>\t<daten>` (UTF-8, `\\`, `\n`, `\r` in den Daten maskiert). Erst der Kopf
//! (`fassung`, `beginn`, `saat`, `arg` …) bis `los`, dann in der Reihenfolge des Programms jede Antwort des Hosts. `*` = die vorige Zeile
//! kam noch so oft. `aus` = so viele Ereignisse hat das Programm bis hier gesendet, mit Prüfsumme: Daran zeigt sich beim Abspielen die
//! erste Abweichung. Jede Zeile geht sofort an das Betriebssystem und übersteht damit das Ende des Prozesses; eine
//! angefangene letzte Zeile zählt nicht.

use std::collections::VecDeque;
use std::fs::File;
use std::io::Write;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use crate::ereignis::{js_zahl, Ereignis};
use crate::laufen::Optionen;

const FASSUNG: &str = "1";
/// Danach wird nicht weiter aufgezeichnet (ohne den Anfang ließe sich nichts abspielen). Reicht bei einem Spiel für Stunden.
const HOECHSTENS: usize = 24 << 20;
/// So oft höchstens eine Zeile `aus`.
const AUS_ALLE_MS: u128 = 1000;

/// Zahl und Prüfsumme (FNV-1a) der gesendeten Ereignisse.
#[derive(Debug)]
pub struct Zaehler(Mutex<(u64, u64)>);

impl Default for Zaehler {
    fn default() -> Self {
        Zaehler(Mutex::new((0, 0xcbf2_9ce4_8422_2325)))
    }
}

impl Zaehler {
    pub fn dazu(&self, e: &Ereignis) {
        // `ende` nennt Schritte und Uhr; der Exit-Code hat seine eigene Zeile
        if matches!(e, Ereignis::Ende { .. }) {
            return;
        }
        let mut z = self.0.lock().unwrap_or_else(|e| e.into_inner());
        z.0 += 1;
        for b in e.als_json().bytes() {
            z.1 = (z.1 ^ b as u64).wrapping_mul(0x0100_0000_01b3);
        }
    }

    fn stand(&self) -> (u64, u64) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

fn aus_text((n, summe): (u64, u64)) -> String {
    format!("{} {:016x}", n, summe)
}

/// Schreibt eine Fahrt mit.
#[derive(Debug)]
pub struct Schreiber {
    /// `None` nach einem Schreibfehler oder ab [`HOECHSTENS`]
    datei: Option<File>,
    start: Instant,
    bytes: usize,
    letzte: (String, String),
    wieder: u64,
    aus: (u128, u64),
    zaehler: Arc<Zaehler>,
}

impl Schreiber {
    pub fn neu(pfad: &Path) -> std::io::Result<Schreiber> {
        Ok(Schreiber { datei: Some(File::create(pfad)?), start: Instant::now(), bytes: 0, letzte: Default::default(), wieder: 0, aus: (0, 0), zaehler: Arc::default() })
    }

    fn kopf(&mut self, opt: &Optionen, args: &[String]) {
        self.zeile("fassung", FASSUNG);
        self.zeile("beginn", &js_zahl(crate::ortszeit::systemzeit_ms()));
        for (art, wert) in [("saat", opt.saat), ("schritte", opt.schritt_limit), ("speicher", opt.speicher_mib.map(f64::from))] {
            if let Some(w) = wert {
                self.zeile(art, &w.to_string());
            }
        }
        self.zeile("fenster", if opt.ui.is_some() { "1" } else { "0" });
        for a in args {
            self.zeile("arg", a);
        }
        self.zeile("los", "");
    }

    fn zeile(&mut self, art: &str, daten: &str) {
        let Some(d) = &mut self.datei else { return };
        let ms = self.start.elapsed().as_millis();
        let mut z = format!("{}\t{}\t", ms, art);
        for c in daten.chars() {
            match c {
                '\\' => z.push_str("\\\\"),
                '\n' => z.push_str("\\n"),
                '\r' => z.push_str("\\r"),
                c => z.push(c),
            }
        }
        z.push('\n');
        self.bytes += z.len();
        if self.bytes > HOECHSTENS {
            z = format!("{}\tgekuerzt\t\n", ms);
        }
        if d.write_all(z.as_bytes()).is_err() || self.bytes > HOECHSTENS {
            self.datei = None;
        }
    }

    fn satz(&mut self, art: &str, daten: &str) {
        if self.datei.is_none() {
            return;
        }
        let (n, summe) = self.zaehler.stand();
        let aus_faellig = n != self.aus.1 && self.start.elapsed().as_millis() >= self.aus.0;
        if !aus_faellig && self.letzte.0 == art && self.letzte.1 == daten {
            self.wieder += 1;
            return;
        }
        self.abschliessen();
        if aus_faellig {
            self.aus = (self.start.elapsed().as_millis() + AUS_ALLE_MS, n);
            self.zeile("aus", &aus_text((n, summe)));
        }
        self.zeile(art, daten);
        self.letzte = (art.into(), daten.into());
    }

    fn abschliessen(&mut self) {
        if self.wieder > 0 {
            let n = std::mem::take(&mut self.wieder);
            self.zeile("*", &n.to_string());
        }
    }

    fn ende(&mut self, code: i32) {
        self.abschliessen();
        self.zeile("aus", &aus_text(self.zaehler.stand()));
        self.zeile("ende", &code.to_string());
    }
}

/// Ein Satz einer Aufzeichnung: ms seit Beginn, Art, Daten, wie oft noch.
#[derive(Clone, Debug, PartialEq)]
struct Satz {
    ms: u64,
    art: String,
    daten: String,
    noch: u64,
}

/// Spielt eine Fahrt ab.
#[derive(Debug, Default)]
pub struct Abspieler {
    pub saat: Option<f64>,
    pub schritte: Option<f64>,
    pub speicher: Option<i32>,
    pub args: Vec<String>,
    /// gab es ein Fenster?
    pub fenster: bool,
    /// ms seit 1970
    pub beginn: f64,
    saetze: VecDeque<Satz>,
    gesamt: usize,
    ms: u64,
    zaehler: Arc<Zaehler>,
    /// Meldung zur ersten Abweichung
    abweichung: Option<String>,
    /// Aufzeichnung zu Ende, bevor das Programm es war
    leer: bool,
}

impl Abspieler {
    pub fn lies(pfad: &Path) -> Result<Abspieler, String> {
        let t = std::fs::read(pfad).map_err(|e| e.to_string())?;
        Abspieler::aus_text(&String::from_utf8_lossy(&t))
    }

    fn aus_text(t: &str) -> Result<Abspieler, String> {
        let mut a = Abspieler::default();
        let (mut fassung, mut los) = (String::new(), false);
        // ohne Zeilenende: beim Schreiben unterbrochen
        for z in t.split_inclusive('\n').filter_map(|z| z.strip_suffix('\n')) {
            let mut teile = z.splitn(3, '\t');
            let (Some(ms), Some(art), Some(roh)) = (teile.next().and_then(|m| m.parse().ok()), teile.next(), teile.next()) else {
                return Err(format!("keine Aufzeichnung: „{}“", z.chars().take(60).collect::<String>()));
            };
            let mut daten = String::with_capacity(roh.len());
            let mut c = roh.chars();
            while let Some(x) = c.next() {
                daten.push(match x {
                    '\\' => match c.next() {
                        Some('n') => '\n',
                        Some('r') => '\r',
                        Some(y) => y,
                        None => '\\',
                    },
                    x => x,
                });
            }
            match (los, art) {
                (false, "fassung") => fassung = daten,
                (false, "beginn") => a.beginn = daten.parse().unwrap_or(0.0),
                (false, "saat") => a.saat = daten.parse().ok(),
                (false, "schritte") => a.schritte = daten.parse().ok(),
                (false, "speicher") => a.speicher = daten.parse().ok(),
                (false, "fenster") => a.fenster = daten == "1",
                (false, "arg") => a.args.push(daten),
                (false, "los") => los = true,
                (false, _) => return Err(format!("unbekannte Angabe „{}“ im Kopf", art)),
                (true, "*") => {
                    if let Some(s) = a.saetze.back_mut() {
                        s.noch += daten.parse::<u64>().unwrap_or(0);
                    }
                }
                (true, _) => a.saetze.push_back(Satz { ms, art: art.into(), daten, noch: 0 }),
            }
        }
        if fassung != FASSUNG || !los {
            return Err(format!("keine Aufzeichnung der Fassung {}", FASSUNG));
        }
        a.gesamt = a.saetze.len();
        Ok(a)
    }

    fn weicht_ab(&mut self, was: String) {
        if self.abweichung.is_none() {
            let m = format!("Abweichung nach {} ms (Satz {} von {}): {}", self.ms, self.gesamt - self.saetze.len(), self.gesamt, was);
            eprintln!("{}", m);
            self.abweichung = Some(m);
        }
    }

    fn vergleiche_aus(&mut self) {
        while let Some(s) = self.saetze.pop_front_if(|s| s.art == "aus") {
            self.ms = s.ms;
            let hier = aus_text(self.zaehler.stand());
            if hier != s.daten {
                self.weicht_ab(format!("das Programm hat etwas anderes ausgegeben (Zahl und Prüfsumme {}, aufgezeichnet {})", hier, s.daten));
            }
        }
    }

    fn naechster(&mut self, art: &str) -> Result<String, wasmi::Error> {
        self.vergleiche_aus();
        let Some(s) = self.saetze.front_mut().filter(|s| !matches!(s.art.as_str(), "ende" | "gekuerzt")) else {
            self.leer = true;
            return Err(wasmi::Error::new("Aufzeichnung zu Ende"));
        };
        self.ms = s.ms;
        if s.art != art {
            let was = format!("das Programm fragt nach „{}“, aufgezeichnet ist „{}“", art, s.art);
            self.weicht_ab(was);
            self.leer = true;
            return Err(wasmi::Error::new("Aufzeichnung passt nicht"));
        }
        if s.noch > 0 {
            s.noch -= 1;
            return Ok(s.daten.clone());
        }
        Ok(self.saetze.pop_front().map(|s| s.daten).unwrap_or_default())
    }

    /// Meldung am Ende des Laufs und ihr Exit-Code: 0 = verlief wie aufgezeichnet.
    fn bericht(&mut self, code: i32) -> i32 {
        self.vergleiche_aus();
        let rest = self.saetze.front().map(|s| (s.art.clone(), s.daten.clone()));
        if !self.leer {
            match rest {
                Some((a, c)) if a == "ende" && c == code.to_string() => {}
                Some((a, c)) if a == "ende" => self.weicht_ab(format!("Exit-Code {}, aufgezeichnet {}", code, c)),
                Some((a, _)) => self.weicht_ab(format!("das Programm ist zu Ende (Exit-Code {}), aufgezeichnet ist noch „{}“", code, a)),
                None => eprintln!("Das Programm endete mit Exit-Code {}; aufgezeichnet ist kein Ende.", code),
            }
        } else if self.abweichung.is_none() {
            let wie = if rest.is_some_and(|r| r.0 == "gekuerzt") { "wurde bei voller Größe beendet" } else { "bricht hier ab" };
            eprintln!("Die Aufzeichnung {} (nach {} ms, {} Sätze). Bis dahin verlief alles gleich.", wie, self.ms, self.gesamt);
            return 0;
        }
        if self.abweichung.is_none() {
            eprintln!("Abgespielt: verlief wie aufgezeichnet ({} ms, Exit-Code {}).", self.ms, code);
        }
        self.abweichung.is_some() as i32
    }
}

/// `Optionen.fahrt`
#[derive(Debug, Default)]
pub enum Fahrt {
    #[default]
    Aus,
    Schreibt(Box<Schreiber>),
    Spielt(Box<Abspieler>),
}

impl Fahrt {
    pub fn schreibt(pfad: &Path) -> std::io::Result<Fahrt> {
        Schreiber::neu(pfad).map(|s| Fahrt::Schreibt(Box::new(s)))
    }

    /// Spielt `pfad` ab: stellt Saat, Grenzen und Fenster wie bei der Aufnahme ein und liefert die Programmargumente.
    pub fn spielt_ab(pfad: &Path, opt: &mut Optionen) -> Result<Vec<String>, String> {
        let mut a = Abspieler::lies(pfad)?;
        opt.saat = a.saat;
        opt.schritt_limit = a.schritte;
        opt.speicher_mib = a.speicher;
        // Die Ereignisse kommen aus der Aufzeichnung; hier zählt nur, ob es ein Fenster gab
        opt.ui = a.fenster.then(|| crate::laufen::Ui::Vorgabe(VecDeque::new()));
        opt.vorrat = Some(Default::default());
        let args = std::mem::take(&mut a.args);
        opt.fahrt = Fahrt::Spielt(Box::new(a));
        Ok(args)
    }

    pub fn spielt(&self) -> bool {
        matches!(self, Fahrt::Spielt(_))
    }

    pub(crate) fn zaehler(&self) -> Option<Arc<Zaehler>> {
        match self {
            Fahrt::Aus => None,
            Fahrt::Schreibt(s) => Some(s.zaehler.clone()),
            Fahrt::Spielt(a) => Some(a.zaehler.clone()),
        }
    }

    pub(crate) fn kopf(&mut self, opt: &Optionen, args: &[String]) {
        if let Fahrt::Schreibt(s) = self {
            s.kopf(opt, args);
        }
    }

    /// Eine Zahl von außen: beim Abspielen die aufgezeichnete, sonst `echt()`.
    pub(crate) fn zahl(&mut self, art: &str, echt: impl FnOnce() -> f64) -> Result<f64, wasmi::Error> {
        match self {
            Fahrt::Aus => Ok(echt()),
            Fahrt::Schreibt(s) => {
                let z = echt();
                s.satz(art, &z.to_string());
                Ok(z)
            }
            Fahrt::Spielt(a) => Ok(a.naechster(art)?.parse().unwrap_or(f64::NAN)),
        }
    }

    /// Ein Text von außen; `None` (Ende, nicht da) steht als `-`, sonst `+` und der Text.
    pub(crate) fn text(&mut self, art: &str, echt: impl FnOnce() -> Option<String>) -> Result<Option<String>, wasmi::Error> {
        match self {
            Fahrt::Aus => Ok(echt()),
            Fahrt::Schreibt(s) => {
                let t = echt();
                s.satz(art, &t.as_ref().map_or("-".into(), |t| format!("+{}", t)));
                Ok(t)
            }
            Fahrt::Spielt(a) => Ok(a.naechster(art)?.strip_prefix('+').map(str::to_string)),
        }
    }

    /// Ende des Laufs; liefert den Exit-Code des Hosts.
    pub(crate) fn ende(&mut self, code: i32) -> i32 {
        match self {
            Fahrt::Aus => code,
            Fahrt::Schreibt(s) => {
                s.ende(code);
                code
            }
            Fahrt::Spielt(a) => a.bericht(code),
        }
    }

    /// Endete das Programm nur, weil die Aufzeichnung zu Ende war?
    pub(crate) fn leer(&self) -> bool {
        matches!(self, Fahrt::Spielt(a) if a.leer)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hin_und_zurueck() {
        let pfad = std::env::temp_dir().join(format!("pizza-fahrt-{}", std::process::id()));
        let mut f = Fahrt::schreibt(&pfad).unwrap();
        f.kopf(&Optionen { saat: Some(4294967295.0), ..Default::default() }, &["a\tb\n\\n".into()]);
        let texte = [None, Some("".into()), Some("-".into()), Some("+ä\r\n\\r\t🍕".to_string())];
        for t in &texte {
            f.text("eingabe", || t.clone()).unwrap();
        }
        for z in [1.5, 1.5, 1.5, -0.0, f64::NAN] {
            f.zahl("zeit", || z).unwrap();
        }
        f.ende(3);
        drop(f);
        let roh = std::fs::read_to_string(&pfad).unwrap();
        assert!(roh.contains("\t*\t2\n"), "{}", roh);
        let mut a = Abspieler::lies(&pfad).unwrap();
        assert_eq!((a.saat, a.args[0].as_str()), (Some(4294967295.0), "a\tb\n\\n"));
        a.saetze.make_contiguous();
        let mut f = Fahrt::Spielt(Box::new(a));
        for t in &texte {
            assert_eq!(&f.text("eingabe", || unreachable!()).unwrap(), t);
        }
        for _ in 0..3 {
            assert_eq!(f.zahl("zeit", || unreachable!()).unwrap(), 1.5);
        }
        assert_eq!(f.zahl("zeit", || unreachable!()).unwrap().to_bits(), (-0.0f64).to_bits());
        assert!(f.zahl("zeit", || unreachable!()).unwrap().is_nan());
        assert_eq!(f.ende(3), 0);
        std::fs::remove_file(&pfad).unwrap();
        // mitten in der Zeile abgebrochen: die letzte zählt nicht; danach ist die Aufzeichnung leer
        let ab = &roh[..roh.find("\t*\t").unwrap()];
        let mut f = Fahrt::Spielt(Box::new(Abspieler::aus_text(ab).unwrap()));
        for _ in &texte {
            f.text("eingabe", || unreachable!()).unwrap();
        }
        f.zahl("zeit", || unreachable!()).unwrap();
        assert!(f.zahl("zeit", || unreachable!()).is_err() && f.leer());
        // andere Frage als aufgezeichnet
        let mut f = Fahrt::Spielt(Box::new(Abspieler::aus_text(&roh).unwrap()));
        assert!(f.zahl("zeit", || unreachable!()).is_err());
        assert_eq!(f.ende(0), 1);
        assert!(Abspieler::aus_text("irgendwas\n").is_err());
        assert!(Abspieler::aus_text("").is_err());
    }
}
