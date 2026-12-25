//! Ausführung eines `.pkarton` gemäß HOST-ABI.md v1 mit wasmi.

use std::collections::VecDeque;
use std::io::BufRead;
use std::path::{Path, PathBuf};

use wasmi::{Caller, Config, Engine, Extern, Linker, Module, Store};

use crate::ereignis::{Ereignis, Senke};
use crate::fahrt::Fahrt;
use crate::stammtisch::Stammtisch;

/// Unterstützte ABI-Version (HOST-ABI.md §9).
pub const ABI_VERSION: i32 = 2;

#[derive(Debug, Default)]
pub struct Optionen {
    /// Schrittlimit (`limit_setzen`); `None` → Standard des Moduls (5 000 000).
    pub schritt_limit: Option<f64>,
    /// Heap-Obergrenze in MiB (`speicher_limit_setzen`); `None` → Standard des Moduls (64).
    pub speicher_mib: Option<i32>,
    /// Aufräumen zwischen den Takten (`aufraeumen`, K-218): 0 = von selbst, 1 = nach jedem Takt (Probe), 2 = nie; `None` → Standard (0).
    pub aufraeumen: Option<i32>,
    /// Vorgegebene Eingabezeilen (`--eingabe datei`); `None` → zeilenweise von stdin.
    pub eingabe: Option<Vec<String>>,
    /// Eigene Eingabequelle statt stdin (Android-Hülle: Eingabezeile der App); `eingabe` hat Vorrang.
    pub eingabequelle: Option<Box<dyn Zeilenquelle>>,
    /// Theke-Anbindung (THEKE.md §4); `None` → kein Renderer (W0100-Verhalten).
    pub ui: Option<Ui>,
    /// Zufallssaat (`saat_setzen`, K-077); `None` → Export nicht aufrufen (Modul-Standard 42).
    pub saat: Option<f64>,
    /// `Saat: N` vor dem Lauf auf stderr zeigen (echte Saat ohne `--saat`, K-077) – nur wenn das Modul `saat_setzen` exportiert.
    pub saat_zeigen: bool,
    /// Fester Wert für `echtzeit_ms` (`--echtzeit=N`, gerundet, wächst nicht); `None` → Systemzeit (K-087).
    pub echtzeit: Option<f64>,
    /// Fester Wert für `zone_ms` (`--zone=N`, ms, gerundet); `None` → bei fester Wanduhr 0, sonst Zeitzone des Systems (K-154).
    pub zone: Option<f64>,
    /// Ordner der Vorratskammern (K-081); `None` → keine Speicherung (`--kein-vorrat`, W0101-Verhalten).
    pub vorrat: Option<PathBuf>,
    /// Köche der Küchenbrigade (`--koeche=N`, SPEC §17.7); `None` → `auto` (logische Kerne, höchstens 16), `1` = keine.
    pub koeche: Option<usize>,
    /// Testoption `--kuechen-chaos=SAAT`: Stücke in zufälliger Reihenfolge, mit Verzögerungen und wechselnden Klonen.
    pub kuechen_chaos: Option<u64>,
    /// Herd: wohin `herd_senden` Fenster-Ereignisse und Bildpakete gibt (Fenster, Offscreen-PNGs); `None` → nur Ereignis.
    pub herd: Option<crate::herd::HerdAnbindung>,
    /// Klang (K-153): Wiedergabe (Gerät oder `--klang-datei`); `None` → stumm (Tests, JSON-Modus, fensterlos).
    pub klang: Option<std::sync::Arc<crate::wiedergabe::Wiedergabe>>,
    /// Zwischenablage (K-187): `lege(text)` → kopiert?; `None` → `nein` (Tests, JSON-Modus, Hüllen ohne Zwischenablage).
    pub zwischenablage: Option<crate::zwischenablage::Ablage>,
    /// Stammtisch (SPEC §19): echter Dienst oder vorgegebene Ereignisse; `None` → W0105.
    pub stammtisch: Option<Stammtisch>,
    /// `--herd-messung`: Zeiten je Sekunde (HERD.md §6).
    pub herd_messung: Option<std::sync::Arc<crate::herd::Messung>>,
    /// Lauf aufzeichnen oder abspielen (K-191).
    pub fahrt: Fahrt,
}

/// Bekannte Importe `pizza.*` (HOST-ABI §2: Basis + Gruppen theke, vorrat, echtzeit, kueche, zwischenablage, link; stammtisch getrennt).
const IMPORTE: [&str; 20] = [
    "ausgabe",
    "schreibe",
    "fehlerausgabe",
    "leeren",
    "warnung",
    "fehler",
    "panik",
    "eingabe",
    "ui_senden",
    "ui_warte",
    "ui_verfuegbar",
    "vorrat_lesen",
    "vorrat_schreiben",
    "echtzeit_ms",
    "zone_ms",
    "kueche_auftrag",
    "kueche_bericht",
    "zwischenablage_lege",
    "link_lies",
    "link_setze",
];

/// Gruppe `stammtisch` (SPEC §19): nur mit Netz-Teil (Feature `stammtisch`) – ohne ihn lehnt der Host das Programm ab.
const IMPORTE_STAMMTISCH: &[&str] = if cfg!(feature = "stammtisch") { &["stammtisch_tu", "stammtisch_lies"] } else { &[] };

/// Ist `modul.name` ein bekannter Import (Basis, Gruppen; Gruppe `herd` mit Modul `herd`, HOST-ABI §2)?
fn import_bekannt(m: &str, n: &str) -> bool {
    match m {
        "pizza" => IMPORTE.contains(&n) || IMPORTE_STAMMTISCH.contains(&n) || crate::herd::IMPORTE_PIZZA.contains(&n) || crate::klang::IMPORTE_PIZZA.contains(&n),
        "herd" => crate::herd::IMPORTE_HERD.contains(&n),
        "klang" => crate::klang::IMPORTE_KLANG.contains(&n),
        _ => false,
    }
}

/// Gruppe einer unbekannten Import-Funktion, abgeleitet aus dem Namen (`ui_…` → theke, `vorrat_…` → vorrat,
/// `xyz_…` → xyz); ohne Präfix `unbekannt`.
fn gruppe_von(name: &str) -> String {
    match name.split_once('_') {
        Some(("ui", _)) => "theke".into(),
        Some((p, _)) if !p.is_empty() => p.to_string(),
        _ => "unbekannt".into(),
    }
}

/// Prüft die Importliste vor dem Instanziieren (HOST-ABI §2): die erste unbekannte Funktion → Grund für den Ladefehler.
/// Ladefehler-Grund für eine fremde ABI-Version (HOST-ABI §4).
pub fn abi_grund(v: i32) -> String {
    format!("Dieses Programm wurde für eine andere pizza-Version gebaut (ABI {}, dieser Host kennt {}).", v, ABI_VERSION)
}

/// ABI-Version aus der Signatur von `pizza.warnung` (v1: 6 Parameter, v2: 8); `None` ohne diesen Import.
fn abi_aus_importen(module: &Module) -> Option<i32> {
    for i in module.imports() {
        if i.module() == "pizza" && i.name() == "warnung" {
            if let wasmi::ExternType::Func(ty) = i.ty() {
                return Some(if ty.params().len() == 6 { 1 } else { ABI_VERSION });
            }
        }
    }
    None
}

pub fn pruefe_importe(module: &Module) -> Result<(), String> {
    for i in module.imports() {
        let (m, n) = (i.module(), i.name());
        if import_bekannt(m, n) {
            continue;
        }
        let gruppe = match m {
            "pizza" => gruppe_von(n),
            "herd" => "herd".to_string(),
            "klang" => "klang".to_string(),
            _ => "unbekannt".to_string(),
        };
        return Err(format!(
            "Dieses Programm braucht die Funktion '{}.{}' (Gruppe {}), die dieser Host nicht kennt – bitte pizza-host aktualisieren.",
            m, n, gruppe
        ));
    }
    Ok(())
}

/// Überspringt JSON-Leerraum ab `i`.
fn json_leer(b: &[u8], mut i: usize) -> usize {
    while matches!(b.get(i), Some(b' ' | b'\t' | b'\n' | b'\r')) {
        i += 1;
    }
    i
}

/// Ende eines JSON-Strings (streng wie `JSON.parse`); `i` zeigt auf das öffnende `"`, Ergebnis hinter das schließende.
fn json_string_ende(b: &[u8], mut i: usize) -> Option<usize> {
    if *b.get(i)? != b'"' {
        return None;
    }
    i += 1;
    loop {
        match *b.get(i)? {
            b'"' => return Some(i + 1),
            b'\\' => match *b.get(i + 1)? {
                b'u' if b.get(i + 2..i + 6)?.iter().all(|c| c.is_ascii_hexdigit()) => i += 6,
                b'"' | b'\\' | b'/' | b'b' | b'f' | b'n' | b'r' | b't' => i += 2,
                _ => return None,
            },
            0..=0x1f => return None,
            _ => i += 1,
        }
    }
}

/// Ende einer JSON-Zahl oder von `true`/`false`/`null` ab `i`.
fn json_einfach_ende(b: &[u8], i: usize) -> Option<usize> {
    for w in [&b"true"[..], b"false", b"null"] {
        if b[i..].starts_with(w) {
            return Some(i + w.len());
        }
    }
    let ziffern = |mut j: usize| {
        let von = j;
        while b.get(j).is_some_and(|c| c.is_ascii_digit()) {
            j += 1;
        }
        (j > von).then_some(j)
    };
    let von = if b.get(i) == Some(&b'-') { i + 1 } else { i };
    let mut j = ziffern(von)?;
    if b[von] == b'0' && j > von + 1 {
        return None;
    }
    if b.get(j) == Some(&b'.') {
        j = ziffern(j + 1)?;
    }
    if matches!(b.get(j), Some(b'e' | b'E')) {
        j += if matches!(b.get(j + 1), Some(b'+' | b'-')) { 2 } else { 1 };
        j = ziffern(j)?;
    }
    Some(j)
}

/// Schlüssel und `:` in einem JSON-Objekt; liefert (Ende des Schlüssels, Beginn des Werts).
fn json_schluessel(b: &[u8], i: usize) -> Option<(usize, usize)> {
    let e = json_string_ende(b, i)?;
    let j = json_leer(b, e);
    (*b.get(j)? == b':').then(|| (e, json_leer(b, j + 1)))
}

/// Ende eines vollständigen, gültigen JSON-Werts ab `i` (ohne Rekursion – beliebig tief wie `JSON.parse`).
fn json_wert_ende(b: &[u8], mut i: usize) -> Option<usize> {
    let mut offen: Vec<u8> = Vec::new();
    loop {
        match *b.get(i)? {
            auf @ (b'[' | b'{') => {
                i = json_leer(b, i + 1);
                if *b.get(i)? == auf + 2 {
                    i += 1; // leer: `]` = `[` + 2, `}` = `{` + 2
                } else {
                    offen.push(auf);
                    if auf == b'{' {
                        i = json_schluessel(b, i)?.1;
                    }
                    continue;
                }
            }
            b'"' => i = json_string_ende(b, i)?,
            _ => i = json_einfach_ende(b, i)?,
        }
        loop {
            let Some(&auf) = offen.last() else { return Some(i) };
            i = json_leer(b, i);
            let c = *b.get(i)?;
            if c == b',' {
                i = json_leer(b, i + 1);
                if auf == b'{' {
                    i = json_schluessel(b, i)?.1;
                }
                break;
            }
            if c != auf + 2 {
                return None;
            }
            offen.pop();
            i += 1;
        }
    }
}

/// Liefert aus einer gespeicherten Kammer `{"v":1,"name":…,"eintraege":[…]}` (K-080) den Wert von `eintraege`
/// roh (unverändert); ein reines Array wird selbst geliefert. Leseregel wie bin/pizza.js und Playground (HOST-ABI):
/// führendes BOM erlaubt, vollständiges gültiges JSON, `v` fehlt oder ist 1, doppelte Felder: das letzte gilt.
/// Sonst `None` (= unlesbar).
pub fn eintraege_roh(json: &str) -> Option<&str> {
    let json = json.strip_prefix('\u{feff}').unwrap_or(json);
    let b = json.as_bytes();
    let mut i = json_leer(b, 0);
    let ende = json_wert_ende(b, i)?;
    if json_leer(b, ende) != b.len() {
        return None;
    }
    if b[i] == b'[' {
        return Some(&json[i..ende]);
    }
    if b[i] != b'{' {
        return None;
    }
    // Ab hier ist das Objekt geprüft: Feld für Feld bis zur schließenden Klammer.
    let (mut fassung, mut eintraege) = (None, None);
    i = json_leer(b, i + 1);
    while b[i] != b'}' {
        let (ke, von) = json_schluessel(b, i)?;
        let bis = json_wert_ende(b, von)?;
        match &json[i..ke] {
            "\"v\"" => fassung = Some(&json[von..bis]),
            "\"eintraege\"" => eintraege = Some(&json[von..bis]),
            _ => {}
        }
        i = json_leer(b, bis);
        if b[i] == b',' {
            i = json_leer(b, i + 1);
        }
    }
    let v1 = fassung.is_none_or(|v| v.parse::<f64>() == Ok(1.0));
    eintraege.filter(|e| v1 && e.starts_with('['))
}

/// Wert eines Feldes auf der obersten Ebene eines JSON-Objekts, roh (unverändert); `None`, wenn das Feld fehlt oder der Text kein
/// gültiges Objekt ist.
#[cfg(feature = "stammtisch")]
pub(crate) fn json_feld<'a>(json: &'a str, name: &str) -> Option<&'a str> {
    let b = json.as_bytes();
    let anfang = json_leer(b, 0);
    let ende = json_wert_ende(b, anfang)?;
    if b[anfang] != b'{' || json_leer(b, ende) != b.len() {
        return None;
    }
    let mut i = json_leer(b, anfang + 1);
    while b[i] != b'}' {
        let (ke, von) = json_schluessel(b, i)?;
        let bis = json_wert_ende(b, von)?;
        if json[i..ke].trim_matches('"') == name {
            return Some(&json[von..bis]);
        }
        i = json_leer(b, bis);
        if b[i] == b',' {
            i = json_leer(b, i + 1);
        }
    }
    None
}

/// Ein Teil einer Kennung (Raum- oder Kammername, K-088/K-106): `[a-z0-9-]{1,40}`.
pub fn vorrat_teil_gueltig(teil: &str) -> bool {
    (1..=40).contains(&teil.len()) && teil.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// Zerlegt die Kennung einer Kammer (K-106): `name` → `(None, name)`, `raum/name` → `(Some(raum), name)`;
/// beide Teile einzeln `[a-z0-9-]{1,40}`, höchstens ein `/`. Alles andere (`../x`, `a//b`, `/a`, `a/`, Großbuchstaben,
/// 41 Zeichen, …) → `None` – der Host prüft selbst, auch bei einem manipulierten Modul.
pub fn vorrat_kennung(kennung: &str) -> Option<(Option<&str>, &str)> {
    match kennung.split_once('/') {
        Some((raum, name)) => (vorrat_teil_gueltig(raum) && vorrat_teil_gueltig(name)).then_some((Some(raum), name)),
        None => vorrat_teil_gueltig(kennung).then_some((None, kennung)),
    }
}

/// Datei einer Kammer: `<ordner>/<name>.json` bzw. `<ordner>/<raum>/<name>.json` (K-081/K-106) – nur aus den
/// geprüften Teilen gebaut, nie aus dem Rohtext; ungültige Kennung → `None`.
pub fn vorrat_pfad(ordner: &Path, kennung: &str) -> Option<PathBuf> {
    let (raum, name) = vorrat_kennung(kennung)?;
    let datei = format!("{}.json", name);
    Some(match raum {
        Some(r) => ordner.join(r).join(datei),
        None => ordner.join(datei),
    })
}

/// Liest die gespeicherten Einträge der Kammer mit der Kennung `name` (K-080/K-081/K-106); ungültige Kennung oder
/// keine Datei → `Ok(None)`, vorhanden, aber unlesbar → `Err`.
pub fn vorrat_datei_lesen(ordner: &Path, name: &str) -> std::io::Result<Option<Vec<u8>>> {
    use std::io::ErrorKind;
    let Some(pfad) = vorrat_pfad(ordner, name) else { return Ok(None) };
    match std::fs::read_to_string(pfad) {
        Ok(t) => match eintraege_roh(&t) {
            Some(s) => Ok(Some(s.as_bytes().to_vec())),
            None => Err(ErrorKind::InvalidData.into()),
        },
        Err(e) if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => Ok(None),
        Err(e) => Err(e),
    }
}

/// Wohin eine unlesbare Kammerdatei vor dem ersten Speichern kommt: `<name>.json.kaputt` (HOST-ABI).
pub fn vorrat_pfad_kaputt(pfad: &Path) -> PathBuf {
    pfad.with_extension("json.kaputt")
}

/// Speicherort beschreibbar (HOST-ABI, Abfrage)? Legt den Ordner an und probiert es mit einer Datei aus.
fn vorrat_beschreibbar(ordner: &Path) -> bool {
    let probe = ordner.join(format!(".probe.{}.tmp", std::process::id()));
    std::fs::create_dir_all(ordner).and_then(|()| std::fs::write(&probe, "")).and_then(|()| std::fs::remove_file(&probe)).is_ok()
}

/// Speichert eine Kammer atomar (Temp-Datei im Zielordner + Umbenennen, K-081) unter ihrer Kennung (K-106);
/// ungültige Kennung → `InvalidInput`. `sichern`: die alte, unlesbare Datei vorher nach `<name>.json.kaputt` umbenennen.
pub fn vorrat_datei_schreiben(ordner: &Path, name: &str, json: &[u8], sichern: bool) -> std::io::Result<()> {
    let Some(ziel) = vorrat_pfad(ordner, name) else {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, format!("Ungültige Kennung '{}'", name)));
    };
    let zielordner = ziel.parent().unwrap_or(ordner);
    std::fs::create_dir_all(zielordner)?;
    let tmp = ziel.with_extension(format!("json.{}.tmp", std::process::id()));
    std::fs::write(&tmp, json)?;
    let beiseite = if sichern { std::fs::rename(&ziel, vorrat_pfad_kaputt(&ziel)) } else { Ok(()) };
    if let Err(e) = beiseite.and_then(|()| std::fs::rename(&tmp, &ziel)) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    Ok(())
}

/// Woher `ui_warte` Ereignisse bekommt und wohin `ui_senden` geht (THEKE.md §4).
pub enum Ui {
    /// Vorgegebene Ereignisse (`--ui-ereignisse`, JSON-Lines); erschöpft → `{"typ":"geschlossen"}`, danach -1.
    Vorgabe(VecDeque<String>),
    /// Echtes Fenster: `an` reicht Nachrichten an den Fenster-Thread, `von` liefert Renderer-Ereignisse
    /// (Kanal zu → wie `geschlossen`). Wartet das Programm und liegt nichts im Kanal, bekommt `an` einmal [`WARTE`] – danach ist
    /// genau ein Ereignis zu liefern (K-182; die Hülle `site/js/theke/fenster.js` versteht die Nachricht direkt).
    Fenster { an: Box<dyn Fn(String) + Send + Sync>, von: std::sync::mpsc::Receiver<String> },
}

impl std::fmt::Debug for Ui {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Ui::Vorgabe(v) => write!(f, "Ui::Vorgabe({} Ereignisse)", v.len()),
            Ui::Fenster { .. } => f.write_str("Ui::Fenster"),
        }
    }
}

/// Brücken-Nachricht an das Fenster: `bediene()` wartet auf das nächste Ereignis (K-182, nicht Teil des Theke-Protokolls).
pub const WARTE: &str = "{\"op\":\"warte\"}";

/// Brücken-Nachricht an das Fenster: Vom Stammtisch kam etwas – `{"typ":"stammtisch"}` hinter die wartenden Ereignisse legen (SPEC §19).
/// Kommt nur, während das Programm wartet.
pub const WECKE: &str = "{\"op\":\"wecke\"}";

const GESCHLOSSEN: &str = "{\"typ\":\"geschlossen\"}";

/// Laufzeit-Zustand der Theke-Anbindung.
struct UiZustand {
    ui: Option<Ui>,
    /// Ereignis, das nicht in den Puffer passte (Retry wie K-013).
    wartend: Option<String>,
    /// `geschlossen` wurde geliefert → ab jetzt -1.
    zu: bool,
    /// Beim Zusammenfassen von Takt-Schlägen schon aus dem Kanal geholtes, nicht passendes Ereignis (K-084).
    vorgemerkt: Option<String>,
}

impl UiZustand {
    fn naechstes(&mut self, tisch: Option<&Stammtisch>) -> Option<String> {
        let e = match &mut self.ui {
            None => None,
            Some(Ui::Vorgabe(v)) => Some(v.pop_front().unwrap_or_else(|| GESCHLOSSEN.to_string())),
            Some(Ui::Fenster { an, von }) => {
                let e = match self.vorgemerkt.take() {
                    Some(v) => v,
                    None => von.try_recv().unwrap_or_else(|_| {
                        // vor WARTE: Unter Android kehrt `an` erst zurück, wenn ein Ereignis da ist
                        if let Some(t) = tisch {
                            t.wartet(true);
                        }
                        an(WARTE.to_string());
                        let e = von.recv().unwrap_or_else(|_| GESCHLOSSEN.to_string());
                        if let Some(t) = tisch {
                            t.wartet(false);
                        }
                        e
                    }),
                };
                // K-084: gestaute Schläge desselben Takts direkt dahinter zu einem Ereignis zusammenfassen
                // (Summe der `anzahl`, wie die Playground-Brücke); alles andere bleibt in Reihenfolge.
                let (e, rest) = takt_zusammenfassen(e, std::iter::from_fn(|| von.try_recv().ok()));
                self.vorgemerkt = rest;
                Some(e)
            }
        };
        e
    }
}

/// Fasst `erstes` mit den unmittelbar folgenden `takt`-Ereignissen derselben `id` zusammen (K-084): `anzahl` wird
/// summiert (ungültig/fehlend → 1, wie im Interpreter). Liefert das (ggf. zusammengefasste) Ereignis und das erste nicht
/// passende Ereignis, das schon gelesen wurde. Ohne Feature `theke-takt` (kein Fenster, kein JSON) unverändert.
#[cfg(feature = "theke-takt")]
pub fn takt_zusammenfassen(erstes: String, mut weitere: impl Iterator<Item = String>) -> (String, Option<String>) {
    use serde_json::Value;
    fn takt(e: &str) -> Option<(Value, Value, u64)> {
        let v: Value = serde_json::from_str(e).ok()?;
        if v.get("typ")?.as_str()? != "takt" {
            return None;
        }
        let id = v.get("id")?.clone();
        let anzahl = match v.get("anzahl") {
            Some(Value::Number(n)) => match (n.as_u64(), n.as_f64()) {
                (Some(a), _) if a >= 1 => a,
                (None, Some(f)) if f >= 1.0 && f.fract() == 0.0 && f <= 9_007_199_254_740_991.0 => f as u64,
                _ => 1,
            },
            _ => 1,
        };
        Some((v, id, anzahl))
    }
    let Some((mut v, id, mut summe)) = takt(&erstes) else {
        return (erstes, None);
    };
    let mut zusammen = false;
    let mut rest = None;
    for e in weitere.by_ref() {
        match takt(&e) {
            Some((_, id2, a)) if id2 == id => {
                summe = summe.saturating_add(a);
                zusammen = true;
            }
            _ => {
                rest = Some(e);
                break;
            }
        }
    }
    if !zusammen {
        return (erstes, rest);
    }
    v["anzahl"] = Value::from(summe);
    (v.to_string(), rest)
}

#[cfg(not(feature = "theke-takt"))]
pub fn takt_zusammenfassen(erstes: String, _weitere: impl Iterator<Item = String>) -> (String, Option<String>) {
    (erstes, None)
}

pub(crate) fn ist_geschlossen(e: &str) -> bool {
    let kompakt: String = e.chars().filter(|c| !c.is_whitespace()).collect();
    kompakt.contains("\"typ\":\"geschlossen\"")
}

/// Quelle für `pizza.eingabe` (EINGABE.md §4).
enum Quelle {
    Stdin { eof: bool },
    Zeilen(VecDeque<String>),
    Eigen(Box<dyn Zeilenquelle>),
}

/// Eingabequelle einer Hülle ohne stdin (läuft im Programm-Thread).
pub trait Zeilenquelle: Send {
    /// Wartet auf die nächste Zeile (ohne Zeilenumbruch); `None` = Ende der Eingabe, auch bei jedem weiteren Aufruf.
    /// `zahl`: das Programm will eine Zahl; `aufforderung` steht schon in der Ausgabe (K-011) und ist nur Hinweis.
    fn naechste(&mut self, zahl: bool, aufforderung: &str) -> Option<String>;
    /// `hatMehr()`: ohne zu warten und ohne Verbrauch.
    fn hat_mehr(&self) -> bool;
}

impl std::fmt::Debug for dyn Zeilenquelle {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Zeilenquelle")
    }
}

impl Quelle {
    /// `hatMehr()` (art 2): liest nichts. stdin: bis zum ersten EOF immer ja; Datei: noch Zeilen übrig.
    fn hat_mehr(&self) -> bool {
        match self {
            Quelle::Stdin { eof } => {
                if *eof {
                    return false;
                }
                // Interaktiv (Terminal): immer ja. Umgeleitet (Pipe/Datei): ohne Verbrauch nachsehen,
                // ob noch Bytes kommen – wie vorgegebene Zeilen im Interpreter.
                use std::io::IsTerminal;
                let stdin = std::io::stdin();
                if stdin.is_terminal() {
                    return true;
                }
                let mut lock = stdin.lock();
                matches!(lock.fill_buf(), Ok(b) if !b.is_empty())
            }
            Quelle::Zeilen(z) => !z.is_empty(),
            Quelle::Eigen(q) => q.hat_mehr(),
        }
    }

    fn naechste(&mut self, zahl: bool, aufforderung: &str) -> Option<String> {
        match self {
            Quelle::Zeilen(z) => z.pop_front(),
            Quelle::Eigen(q) => q.naechste(zahl, aufforderung),
            Quelle::Stdin { eof } => {
                if *eof {
                    return None;
                }
                let mut roh = Vec::new();
                match std::io::stdin().lock().read_until(b'\n', &mut roh) {
                    Ok(0) | Err(_) => {
                        *eof = true;
                        None
                    }
                    Ok(_) => {
                        if roh.last() == Some(&b'\n') {
                            roh.pop();
                        }
                        if roh.last() == Some(&b'\r') {
                            roh.pop();
                        }
                        Some(String::from_utf8_lossy(&roh).into_owned())
                    }
                }
            }
        }
    }
}

/// Zerlegt den Inhalt einer Eingabedatei in Zeilen (wie `split(/\r?\n/)`, ohne leere Schlusszeile).
pub fn zeilen(inhalt: &str) -> Vec<String> {
    let mut v: Vec<String> = inhalt.split('\n').map(|z| z.strip_suffix('\r').unwrap_or(z).to_string()).collect();
    if v.last().map(|z| z.is_empty()) == Some(true) {
        v.pop();
    }
    v
}

pub(crate) struct Zustand {
    pub(crate) senke: Senke,
    quelle: Quelle,
    /// Gelesene, aber noch nicht abgeholte Zeile (Puffer war zu klein, K-013).
    wartend: Option<String>,
    theke: UiZustand,
    /// Fahrtenschreiber (K-191): alles, was von außen kommt, geht durch ihn.
    fahrt: Fahrt,
    /// Gesetzt, wenn `panik` gemeldet wurde und der Host abgebrochen hat.
    panik: bool,
    /// Ordner der Vorratskammern (`None` = keine Speicherung).
    vorrat: Option<PathBuf>,
    /// Speicherort schon mit einer Probedatei geprüft (einmal je Lauf)?
    vorrat_geprueft: bool,
    /// Vorhandene, aber unlesbare Kammern – beim ersten Speichern wird die alte Datei beiseitegelegt.
    vorrat_kaputt: Vec<String>,
    /// Gelesene Kammer, die nicht in den Puffer passte (Retry wie K-013).
    vorrat_wartend: Option<Vec<u8>>,
    /// Feste Werte für `echtzeit_ms`/`zone_ms` (K-087, K-154).
    uhr: crate::ortszeit::Wanduhr,
    /// Köche der Küchenbrigade (Gruppe `kueche`).
    kueche: crate::kueche::Kueche,
    /// Herd (Gruppe `herd`): nativer Kern, nachgebildeter Kern-Speicher, Renderer-Anbindung.
    pub(crate) herd: crate::herd::HerdZustand,
    /// Zwischenablage (Gruppe `zwischenablage`): Rückruf der Hülle (`None` = keine).
    zwischenablage: Option<crate::zwischenablage::Ablage>,
    /// Stammtisch (Gruppe `stammtisch`): Rohr zum Dienst (`None` = keiner, W0105).
    stammtisch: Option<Stammtisch>,
    /// Ereignis des Stammtischs, das nicht in den Puffer passte (Retry wie K-013).
    stammtisch_wartend: Option<String>,
    /// Klang (Gruppe `klang`): nativer Erzeuger, nachgebildeter Speicher, Wiedergabe.
    pub(crate) klang: crate::klang::KlangZustand,
}

impl Zustand {
    /// Liefert das nächste Warten kein neues Ereignis – liegt noch eines da, das nicht in den Puffer passte (K-013), oder ist zu?
    pub(crate) fn theke_nachlesen(&self) -> bool {
        self.theke.wartend.is_some() || self.theke.zu
    }

    /// `herd_senden(fenster)` öffnet die Ereignisquelle nach einem `geschlossen` wieder (wie `ui_senden` mit `baum`/`fenster`).
    /// Liefert, ob sie zu war.
    pub(crate) fn theke_wieder_offen(&mut self) -> bool {
        std::mem::replace(&mut self.theke.zu, false)
    }
}

/// Marker-Fehler, mit dem der Host nach `panik` den Lauf abbricht.
#[derive(Debug)]
struct PanikAbbruch;
impl std::fmt::Display for PanikAbbruch {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Hawaii-Panik")
    }
}
impl wasmi::errors::HostError for PanikAbbruch {}

fn engine() -> Engine {
    let mut c = Config::default();
    // Erlaubte Features laut WASM.md §1.4 / HOST-ABI.md §1 – alles andere aus.
    c.wasm_mutable_global(true)
        .wasm_sign_extension(true)
        .wasm_saturating_float_to_int(true)
        .wasm_multi_value(true)
        .wasm_bulk_memory(true)
        .wasm_reference_types(false)
        .wasm_multi_memory(false)
        .wasm_tail_call(false)
        .wasm_extended_const(false)
        .wasm_wide_arithmetic(false)
        .wasm_custom_page_sizes(false)
        .ignore_custom_sections(true);
    // HOST-ABI §6: ≥ 16 384 verschachtelte Aufrufe, ≥ 4 MiB Wert-Stapel.
    c.set_max_recursion_depth(65_536);
    c.set_max_stack_height(64 * 1024 * 1024);
    Engine::new(&c)
}

/// Prüft, ob die Bytes ein für diesen Host gültiges Modul sind.
pub fn pruefe(pkarton: &[u8]) -> Result<(), String> {
    if pkarton.len() < 8 || &pkarton[..4] != b"\0asm" {
        return Err("keine WebAssembly-Magie (\\0asm)".into());
    }
    Module::new(&engine(), pkarton).map(|_| ()).map_err(|e| e.to_string())
}

/// Importiert das Modul die Gruppe `theke` (`pizza.ui_*`, HOST-ABI §2)?
/// Entscheidet u. a., ob eine Windows-EXE ohne Terminal startet (Subsystem WINDOWS).
pub fn braucht_theke(pkarton: &[u8]) -> bool {
    Module::new(&engine(), pkarton)
        .map(|m| m.imports().any(|i| i.module() == "pizza" && i.name().starts_with("ui_")))
        .unwrap_or(false)
}

/// Importiert das Modul die Gruppe `herd` (Modul `herd` oder `pizza.herd_*`, HOST-ABI §2)?
pub fn braucht_herd(pkarton: &[u8]) -> bool {
    Module::new(&engine(), pkarton).map(|m| crate::herd::importiert_herd(&m)).unwrap_or(false)
}

/// Importiert das Programm die Gruppe `klang` (K-153)? Nur dann gibt es eine Wiedergabe.
pub fn braucht_klang(pkarton: &[u8]) -> bool {
    Module::new(&engine(), pkarton).map(|m| crate::klang::importiert_klang(&m)).unwrap_or(false)
}

/// Importgruppen, nach denen eine Hülle vor dem Start entscheidet (Fenster, Klang).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Gruppen {
    pub theke: bool,
    pub herd: bool,
    pub klang: bool,
}

/// Alle Gruppen in einem Durchgang (`braucht_*` lesen das Modul je einmal ganz); `Err` = kein gültiges `.pkarton`.
pub fn gruppen(pkarton: &[u8]) -> Result<Gruppen, String> {
    let m = Module::new(&engine(), pkarton).map_err(|e| e.to_string())?;
    Ok(Gruppen {
        theke: m.imports().any(|i| i.module() == "pizza" && i.name().starts_with("ui_")),
        herd: crate::herd::importiert_herd(&m),
        klang: crate::klang::importiert_klang(&m),
    })
}

/// Zufällige Saat (K-077): 32 Bit aus dem zufällig verschlüsselten Hasher der Standardbibliothek und der Uhrzeit.
pub fn echte_saat() -> f64 {
    use std::hash::{BuildHasher, Hasher};
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    if let Ok(d) = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH) {
        h.write_u128(d.as_nanos());
    }
    h.write_u32(std::process::id());
    let x = h.finish();
    ((x ^ (x >> 32)) as u32) as f64
}

/// Braucht das Programm ein Fenster (Theke oder Herd)? → PE-Subsystem WINDOWS (karton.rs, site/js/exe.js).
pub fn braucht_fenster(pkarton: &[u8]) -> bool {
    Module::new(&engine(), pkarton)
        .map(|m| crate::herd::importiert_herd(&m) || m.imports().any(|i| i.module() == "pizza" && i.name().starts_with("ui_")))
        .unwrap_or(false)
}

/// `ui_warte`/`herd_warte` (gleiche Quelle, HOST-ABI §2): Länge, -1 = kein Renderer/geschlossen, > kap = Retry (K-013),
/// `kap = -1` = Abfrage „Renderer da?“. Liefert zusätzlich das zugestellte Ereignis.
pub(crate) fn ui_warte(c: &mut Caller<'_, Zustand>, puffer: i32, kap: i32) -> Result<(i32, Option<String>), wasmi::Error> {
    if kap == -1 {
        let t = &c.data().theke;
        return Ok(((t.ui.is_some() && !t.zu) as i32, None));
    }
    let Zustand { theke, fahrt, stammtisch, .. } = c.data_mut();
    let e = match theke.wartend.take() {
        Some(w) => Some(w),
        None if theke.zu => None,
        None => {
            let e = fahrt.text("ereignis", || theke.naechstes(stammtisch.as_ref()))?;
            theke.zu = e.as_deref().is_none_or(ist_geschlossen);
            e
        }
    };
    let Some(e) = e else {
        return Ok((-1, None));
    };
    let n = e.len();
    if n > kap.max(0) as usize {
        c.data_mut().theke.wartend = Some(e);
        return Ok((n as i32, None));
    }
    let Some(Extern::Memory(mem)) = c.get_export("memory") else {
        return Err(wasmi::Error::new("Export 'memory' fehlt"));
    };
    mem.write(&mut *c, puffer as u32 as usize, e.as_bytes())?;
    Ok((n as i32, Some(e)))
}

fn text(caller: &Caller<'_, Zustand>, ptr: i32, len: i32) -> String {
    let Some(Extern::Memory(mem)) = caller.get_export("memory") else {
        return String::new();
    };
    let daten = mem.data(caller);
    let (p, n) = (ptr as u32 as usize, len as u32 as usize);
    match daten.get(p..p.saturating_add(n)) {
        Some(b) => String::from_utf8_lossy(b).into_owned(),
        None => String::new(),
    }
}

fn pos(x: i32) -> Option<i32> {
    if x > 0 {
        Some(x)
    } else {
        None
    }
}

const ARTEN: [&str; 4] = ["syntax", "pizzafehler", "ananas", "limit"];

/// Fester Text interner Fehler eines laufenden Programms (K-014).
pub const INTERNER_FEHLER: &str = "Ungefangene Ananas – LaufzeitAnanas: Interner Fehler im Ofen.";

/// Gültige Exit-Codes (SPEC §12, K-046).
const EXIT_CODES: [i32; 5] = [0, 1, 2, 3, 39];

/// Überlauf des Wirt-Stapels (wasmi `StackOverflow`, auch in einem Koch): derselbe Text wie bei T > 1500 (SPEC §14.4).
pub const STAPELUEBERLAUF: &str = "Ungefangene Ananas – LaufzeitAnanas: Zu viele Pizzen übereinander (Stapelüberlauf).";

fn interner_fehler(detail: String) -> Ereignis {
    Ereignis::Fehler {
        code: "LaufzeitAnanas".into(),
        art: "ananas".into(),
        text: if detail.contains("call stack exhausted") { STAPELUEBERLAUF } else { INTERNER_FEHLER }.into(),
        datei: None,
        zeile: None,
        spalte: None,
        detail: Some(detail),
    }
}

/// Ladefehler vor dem Start (Modul ungültig, falsche ABI-Version …): K-043 – `code HOST`, `art intern`, Exit 2.
fn ladefehler(senke: &mut Senke, grund: String) -> i32 {
    senke.sende(Ereignis::Fehler {
        code: "HOST".into(),
        art: "intern".into(),
        text: format!("PizzaFehler HOST: {}", grund),
        datei: None,
        zeile: None,
        spalte: None,
        detail: None,
    });
    senke.sende(Ereignis::Ende { exit_code: 2, schritte: 0.0, zeit_ms: 0.0 });
    2
}

/// Führt ein `.pkarton` aus, sendet alle Ereignisse (inkl. `ende`) an `senke` und liefert den Exit-Code.
pub fn fuehre_aus(pkarton: &[u8], args: &[String], mut opt: Optionen, senke: &mut Senke) -> i32 {
    let engine = engine();
    let module = match Module::new(&engine, pkarton) {
        Ok(m) => m,
        Err(e) => return ladefehler(senke, format!("kein gültiges .pkarton: {}", e)),
    };
    // HOST-ABI §4: ein v2-Host lehnt andere ABI-Versionen ab – ein v1-Modul erkennt man schon an der Signatur von
    // `pizza.warnung` (ohne `datei_ptr, datei_len`), bevor das Instanziieren an ihr scheitert.
    if let Some(v) = abi_aus_importen(&module) {
        if v != ABI_VERSION {
            return ladefehler(senke, abi_grund(v));
        }
    }
    // HOST-ABI §2: Importliste vor dem Instanziieren prüfen.
    if let Err(grund) = pruefe_importe(&module) {
        return ladefehler(senke, grund);
    }
    let mut fahrt = std::mem::take(&mut opt.fahrt);
    fahrt.kopf(&opt, args);
    let quelle = match (&opt.eingabe, opt.eingabequelle.take()) {
        (Some(z), _) => Quelle::Zeilen(z.iter().cloned().collect()),
        (None, Some(q)) => Quelle::Eigen(q),
        (None, None) => Quelle::Stdin { eof: false },
    };
    let koeche = opt.koeche.unwrap_or_else(crate::kueche::auto);
    let uhr = crate::ortszeit::Wanduhr { echtzeit: opt.echtzeit, zone: opt.zone };
    let kueche = crate::kueche::Kueche::neu(module.clone(), koeche, opt.kuechen_chaos, uhr);
    let herd = crate::herd::HerdZustand::neu(opt.herd.take(), opt.herd_messung.clone());
    let klang = crate::klang::KlangZustand::neu(opt.klang.clone());
    let mut innen = std::mem::replace(senke, Senke::Sammeln(Vec::new()));
    if let Some(z) = fahrt.zaehler() {
        innen = Senke::Gezaehlt(z, Box::new(innen));
    }
    let stammtisch = opt.stammtisch.take();
    if stammtisch.is_some() && matches!(opt.ui, Some(Ui::Fenster { .. })) {
        let (Some(t), Some(Ui::Fenster { an, von })) = (&stammtisch, opt.ui.take()) else { unreachable!() };
        // Fenster und Netz-Faden teilen sich den Weg zur Seite
        let an: std::sync::Arc<dyn Fn(String) + Send + Sync> = an.into();
        let an2 = an.clone();
        t.wecker(Box::new(move || an2(WECKE.to_string())));
        opt.ui = Some(Ui::Fenster { an: Box::new(move |m| an(m)), von });
    }
    let zustand = Zustand { senke: innen, quelle, wartend: None, theke: UiZustand { ui: opt.ui.take(), wartend: None, zu: false, vorgemerkt: None }, fahrt, panik: false, vorrat: opt.vorrat.take(), vorrat_geprueft: false, vorrat_kaputt: Vec::new(), vorrat_wartend: None, uhr, kueche, herd, klang, zwischenablage: opt.zwischenablage.take(), stammtisch, stammtisch_wartend: None };
    let mut store = Store::new(&engine, zustand);
    let code = lauf(&mut store, &module, args, &opt);
    let d = store.data_mut();
    if let Some(t) = d.stammtisch.take() {
        t.ende();
    }
    *senke = match std::mem::replace(&mut d.senke, Senke::Sammeln(Vec::new())) {
        Senke::Gezaehlt(_, s) => *s,
        s => s,
    };
    d.fahrt.ende(code)
}

fn lauf(store: &mut Store<Zustand>, module: &Module, args: &[String], opt: &Optionen) -> i32 {
    let mut linker = <Linker<Zustand>>::new(store.engine());
    // Nicht importierte Host-Funktionen stören nicht; fehlende Imports melden wir klar.
    linker.allow_shadowing(true);
    let r = (|| -> Result<(), wasmi::errors::LinkerError> {
        linker.func_wrap("pizza", "ausgabe", |mut c: Caller<'_, Zustand>, p: i32, n: i32| {
            let t = text(&c, p, n);
            c.data_mut().senke.sende(Ereignis::Ausgabe { text: t, umbruch: true });
        })?;
        linker.func_wrap("pizza", "schreibe", |mut c: Caller<'_, Zustand>, p: i32, n: i32| {
            let t = text(&c, p, n);
            c.data_mut().senke.sende(Ereignis::Ausgabe { text: t, umbruch: false });
        })?;
        // Theke (THEKE.md §4): Nachricht an den Renderer (UTF-8-JSON).
        linker.func_wrap("pizza", "ui_senden", |mut c: Caller<'_, Zustand>, p: i32, n: i32| {
            let t = text(&c, p, n);
            let d = c.data_mut();
            // `zeige` nach dem Schließen öffnet die Theke wieder (K-061).
            let kompakt: String = t.chars().filter(|c| !c.is_whitespace()).collect();
            if kompakt.contains("\"op\":\"baum\"") || kompakt.contains("\"op\":\"fenster\"") {
                d.theke.zu = false;
            }
            if let Some(Ui::Fenster { an, .. }) = &d.theke.ui {
                an(t.clone());
            }
            d.senke.sende(Ereignis::Ui { nachricht: t });
        })?;
        // Nächstes Renderer-Ereignis: Länge, -1 = kein Renderer/geschlossen, > kap = Retry mit größerem Puffer.
        linker.func_wrap(
            "pizza",
            "ui_warte",
            // HOST-ABI: `ui_warte(_, -1)` = Abfrage ohne Warten: 1 = Renderer verfügbar, 0 = keiner (→ W0100).
            |mut c: Caller<'_, Zustand>, puffer: i32, kap: i32| -> Result<i32, wasmi::Error> { ui_warte(&mut c, puffer, kap).map(|r| r.0) },
        )?;
        // Optional: ist überhaupt ein Renderer da? (1/0) – für W0100 vor dem ersten Warten.
        linker.func_wrap("pizza", "ui_verfuegbar", |c: Caller<'_, Zustand>| -> i32 {
            c.data().theke.ui.is_some() as i32
        })?;
        // Küchenbrigade (Gruppe `kueche`, SPEC §17, src/kueche.rs): Stücke in Klon-Instanzen auf Koch-Threads; `-1` = keine
        // Köche (`--koeche=1`, ein Stück, …) → das Modul führt die Stücke selbst aus (gleiches Ergebnis).
        linker.func_wrap(
            "pizza",
            "kueche_auftrag",
            |mut c: Caller<'_, Zustand>, auftrag: i32, n: i32| -> Result<i32, wasmi::Error> {
                let Some(Extern::Memory(mem)) = c.get_export("memory") else {
                    return Err(wasmi::Error::new("Export 'memory' fehlt"));
                };
                let (daten, zustand) = mem.data_and_store_mut(&mut c);
                zustand.kueche.auftrag(daten, auftrag, n).map_err(wasmi::Error::new)
            },
        )?;
        // Bericht von Stück i: Länge, `> kap` → nichts geschrieben (K-013), -2 = nicht ausgeführt.
        linker.func_wrap(
            "pizza",
            "kueche_bericht",
            |mut c: Caller<'_, Zustand>, i: i32, puffer: i32, kap: i32| -> Result<i32, wasmi::Error> {
                let Some(Extern::Memory(mem)) = c.get_export("memory") else {
                    return Err(wasmi::Error::new("Export 'memory' fehlt"));
                };
                let (daten, zustand) = mem.data_and_store_mut(&mut c);
                let Some(b) = zustand.kueche.bericht(i) else {
                    return Ok(-2);
                };
                if b.len() > kap.max(0) as usize {
                    return Ok(b.len() as i32);
                }
                let p = puffer as u32 as usize;
                let Some(ziel) = daten.get_mut(p..p + b.len()) else {
                    return Err(wasmi::Error::new("kueche_bericht: Puffer außerhalb des Speichers"));
                };
                ziel.copy_from_slice(b);
                Ok(b.len() as i32)
            },
        )?;
        // Wanduhr für `Uhr.echt()` (K-087): ganze ms seit 1970; `--echtzeit=N` → fester Wert (gerundet, wie Math.round).
        linker.func_wrap("pizza", "echtzeit_ms", |mut c: Caller<'_, Zustand>| -> Result<f64, wasmi::Error> {
            let Zustand { uhr, fahrt, .. } = c.data_mut();
            fahrt.zahl("zeit", || uhr.echtzeit_ms())
        })?;
        // Ortszeit-Versatz für `Uhr.zone()` (K-154): `--zone=N` fest; mit `--echtzeit=N` ohne `--zone` 0; sonst Systemzeitzone.
        linker.func_wrap("pizza", "zone_ms", |mut c: Caller<'_, Zustand>| -> Result<f64, wasmi::Error> {
            let Zustand { uhr, fahrt, .. } = c.data_mut();
            fahrt.zahl("zone", || uhr.zone_ms())
        })?;
        // Vorratskammer (K-079–K-081): kap -1 = Abfrage (nicht beschreibbar → 0, Rest des Laufs ohne Speicherung); sonst Einträge als JSON-Array, -1 = keine Kammer,
        // Länge > kap → nichts schreiben, Daten behalten, erneuter Aufruf mit größerem Puffer (wie K-013).
        linker.func_wrap(
            "pizza",
            "vorrat_lesen",
            |mut c: Caller<'_, Zustand>, np: i32, nn: i32, puffer: i32, kap: i32| -> Result<i32, wasmi::Error> {
                if kap < 0 {
                    let d = c.data_mut();
                    if !std::mem::replace(&mut d.vorrat_geprueft, true) {
                        let ordner = d.vorrat.take().filter(|o| d.fahrt.spielt() || vorrat_beschreibbar(o));
                        let da = d.fahrt.zahl("kammern", || ordner.is_some() as i32 as f64)? == 1.0;
                        // beim Abspielen zählt nur, dass es ihn gibt
                        d.vorrat = da.then(|| ordner.unwrap_or_default());
                    }
                    return Ok(d.vorrat.is_some() as i32);
                }
                let daten = match c.data_mut().vorrat_wartend.take() {
                    Some(d) => d,
                    None => {
                        let name = text(&c, np, nn);
                        let Zustand { vorrat, vorrat_kaputt, senke, fahrt, .. } = c.data_mut();
                        let Some(ordner) = vorrat else {
                            return Ok(-1);
                        };
                        let gelesen = fahrt.text("kammer", || match vorrat_datei_lesen(ordner, &name) {
                            Ok(d) => d.map(|d| String::from_utf8_lossy(&d).into_owned()),
                            Err(_) => {
                                let datei = name.rsplit('/').next().unwrap_or(&name);
                                senke.hinweis(&format!("Hinweis: Vorratskammer '{name}' ist nicht lesbar und gilt als leer (beim Speichern bleibt die alte Datei als {datei}.json.kaputt erhalten)."));
                                vorrat_kaputt.push(name.clone());
                                None
                            }
                        })?;
                        match gelesen {
                            Some(d) => d.into_bytes(),
                            None => return Ok(-1),
                        }
                    }
                };
                let n = daten.len();
                if n > kap as usize {
                    c.data_mut().vorrat_wartend = Some(daten);
                    return Ok(n as i32);
                }
                let Some(Extern::Memory(mem)) = c.get_export("memory") else {
                    return Err(wasmi::Error::new("Export 'memory' fehlt"));
                };
                mem.write(&mut c, puffer as u32 as usize, &daten)?;
                Ok(n as i32)
            },
        )?;
        // Änderung: zuerst Ereignis `vorrat`, dann atomar speichern; 0 = ok, -1 = Speichern fehlgeschlagen.
        linker.func_wrap(
            "pizza",
            "vorrat_schreiben",
            |mut c: Caller<'_, Zustand>, np: i32, nn: i32, jp: i32, jn: i32, ep: i32, en: i32| -> Result<i32, wasmi::Error> {
                let name = text(&c, np, nn);
                let json = text(&c, jp, jn);
                let aenderung = text(&c, ep, en);
                let Zustand { vorrat, vorrat_kaputt, senke, fahrt, .. } = c.data_mut();
                senke.sende(Ereignis::Vorrat { name: name.clone(), aenderung });
                let Some(ordner) = vorrat else { return Ok(0) };
                let r = fahrt.zahl("gespeichert", || {
                    let kaputt = vorrat_kaputt.iter().position(|k| *k == name);
                    match vorrat_datei_schreiben(ordner, &name, json.as_bytes(), kaputt.is_some()) {
                        Ok(()) => {
                            if let Some(i) = kaputt {
                                vorrat_kaputt.swap_remove(i);
                            }
                            0.0
                        }
                        Err(_) => -1.0,
                    }
                })?;
                Ok(r as i32)
            },
        )?;
        // Zwischenablage (K-187): 1 = kopiert; ohne Rückruf oder über 256 KiB → 0. Danach das Ereignis `zwischenablage`.
        linker.func_wrap("pizza", "zwischenablage_lege", |mut c: Caller<'_, Zustand>, p: i32, n: i32| -> Result<i32, wasmi::Error> {
            let t = text(&c, p, n);
            let Zustand { zwischenablage, senke, fahrt, .. } = c.data_mut();
            let ok = fahrt.zahl("kopiert", || zwischenablage.as_mut().is_some_and(|a| a.lege(&t)) as i32 as f64)? == 1.0;
            senke.sende(Ereignis::Zwischenablage { text: t, ok });
            Ok(ok as i32)
        })?;
        // Link (K-205 … K-207): nativ gibt es keine Adresse – keine Werte, keine Basis (0), `Link.setze` ändert nichts (0).
        linker.func_wrap("pizza", "link_lies", |_c: Caller<'_, Zustand>, _: i32, _: i32| -> i32 { 0 })?;
        linker.func_wrap("pizza", "link_setze", |mut c: Caller<'_, Zustand>, p: i32, n: i32| -> i32 {
            let werte = text(&c, p, n);
            c.data_mut().senke.sende(Ereignis::Link { werte, ok: false });
            0
        })?;
        // Stammtisch (SPEC §19, K-204): Befehl als JSON, 0 = kein Stammtisch. Vorgegebene Ereignisse (Tests) machen Befehle sichtbar.
        linker.func_wrap("pizza", "stammtisch_tu", |mut c: Caller<'_, Zustand>, p: i32, n: i32| -> Result<i32, wasmi::Error> {
            let befehl = text(&c, p, n);
            let Zustand { stammtisch, senke, fahrt, .. } = c.data_mut();
            // 2 = vorgegeben, damit das Ereignis auch beim Abspielen einer Aufzeichnung entsteht
            let art = fahrt.zahl("tisch", || stammtisch.as_mut().map_or(0.0, |t| {
                t.befehl(&befehl);
                1.0 + t.vorgegeben() as i32 as f64
            }))?;
            if art == 2.0 {
                senke.sende(Ereignis::Stammtisch { befehl });
            }
            Ok((art >= 1.0) as i32)
        })?;
        // Nächstes Ereignis ohne Warten: Länge, 0 = keins, > kap = Retry mit größerem Puffer (K-013).
        linker.func_wrap("pizza", "stammtisch_lies", |mut c: Caller<'_, Zustand>, puffer: i32, kap: i32| -> Result<i32, wasmi::Error> {
            let Zustand { stammtisch, stammtisch_wartend, fahrt, .. } = c.data_mut();
            let e = match stammtisch_wartend.take() {
                Some(e) => Some(e),
                None => fahrt.text("vom-tisch", || stammtisch.as_mut().and_then(|t| t.naechstes()))?,
            };
            let Some(e) = e else { return Ok(0) };
            let n = e.len();
            if n > kap.max(0) as usize {
                c.data_mut().stammtisch_wartend = Some(e);
                return Ok(n as i32);
            }
            let Some(Extern::Memory(mem)) = c.get_export("memory") else {
                return Err(wasmi::Error::new("Export 'memory' fehlt"));
            };
            mem.write(&mut c, puffer as u32 as usize, e.as_bytes())?;
            Ok(n as i32)
        })?;
        linker.func_wrap("pizza", "leeren", |mut c: Caller<'_, Zustand>| {
            c.data_mut().senke.sende(Ereignis::Leeren);
        })?;
        linker.func_wrap(
            "pizza",
            "eingabe",
            |mut c: Caller<'_, Zustand>, art: i32, pp: i32, pn: i32, puffer: i32, kap: i32| -> Result<i32, wasmi::Error> {
                // art 2 = Abfrage `hatMehr()`: nichts lesen, kein Ereignis (HOST-ABI §2).
                if art == 2 {
                    let Zustand { wartend, quelle, fahrt, .. } = c.data_mut();
                    return Ok((wartend.is_some() || fahrt.zahl("mehr", || quelle.hat_mehr() as i32 as f64)? == 1.0) as i32);
                }
                // K-011: Der Prompt wurde vom Modul bereits per `schreibe` ausgegeben – hier nur Info.
                let aufforderung = if matches!(c.data().quelle, Quelle::Eigen(_)) { text(&c, pp, pn) } else { String::new() };
                let Zustand { wartend, quelle, fahrt, .. } = c.data_mut();
                let zeile = match wartend.take() {
                    Some(z) => Some(z),
                    None => fahrt.text("eingabe", || quelle.naechste(art == 1, &aufforderung))?,
                };
                let Some(zeile) = zeile else {
                    c.data_mut().senke.sende(Ereignis::Eingabe { text: None });
                    return Ok(-1);
                };
                // K-013: Passt die Zeile nicht in den Puffer, nichts schreiben, Zeile behalten und die
                // benötigte Länge melden – das Modul ruft mit größerem Puffer erneut.
                let n = zeile.len();
                if n > kap.max(0) as usize {
                    c.data_mut().wartend = Some(zeile);
                    return Ok(n as i32);
                }
                let Some(Extern::Memory(mem)) = c.get_export("memory") else {
                    return Err(wasmi::Error::new("Export 'memory' fehlt"));
                };
                mem.write(&mut c, puffer as u32 as usize, zeile.as_bytes())?;
                c.data_mut().senke.sende(Ereignis::Eingabe { text: Some(zeile) });
                Ok(n as i32)
            },
        )?;
        linker.func_wrap("pizza", "fehlerausgabe", |mut c: Caller<'_, Zustand>, p: i32, n: i32| {
            let t = text(&c, p, n);
            c.data_mut().senke.sende(Ereignis::Fehlerausgabe { text: t });
        })?;
        linker.func_wrap(
            "pizza",
            "warnung",
            |mut c: Caller<'_, Zustand>, cp: i32, cn: i32, tp: i32, tn: i32, dp: i32, dn: i32, z: i32, s: i32| {
                let code = text(&c, cp, cn);
                let t = text(&c, tp, tn);
                let datei = if dn > 0 { Some(text(&c, dp, dn)) } else { None };
                c.data_mut().senke.sende(Ereignis::Warnung { code, text: t, datei, zeile: pos(z), spalte: pos(s) });
            },
        )?;
        linker.func_wrap(
            "pizza",
            "fehler",
            |mut c: Caller<'_, Zustand>, art: i32, cp: i32, cn: i32, tp: i32, tn: i32, dp: i32, dn: i32, z: i32, s: i32| {
                let code = text(&c, cp, cn);
                let t = text(&c, tp, tn);
                let datei = if dn > 0 { Some(text(&c, dp, dn)) } else { None };
                let art = ARTEN.get(art as usize).copied().unwrap_or("ananas").to_string();
                c.data_mut().senke.sende(Ereignis::Fehler { code, art, text: t, datei, zeile: pos(z), spalte: pos(s), detail: None });
            },
        )?;
        linker.func_wrap("pizza", "panik", |mut c: Caller<'_, Zustand>, p: i32, n: i32| -> Result<(), wasmi::Error> {
            let t = text(&c, p, n);
            let d = c.data_mut();
            d.senke.sende(Ereignis::Panik { text: t });
            d.panik = true;
            // HOST-ABI §2: Host darf sofort abbrechen → Exit 39.
            Err(wasmi::Error::host(PanikAbbruch))
        })?;
        // Gruppe herd (SPEC §18, HOST-ABI §2): Kern-Exporte als Modul `herd`, dazu `pizza.herd_*` (src/herd.rs).
        crate::herd::binde(&mut linker)?;
        // Gruppe klang (SPEC §18.8, K-153): Erzeuger-Exporte als Modul `klang`, dazu `pizza.klang_*` (src/klang.rs).
        crate::klang::binde(&mut linker)?;
        Ok(())
    })();
    if let Err(e) = r {
        return ladefehler(&mut store.data_mut().senke, format!("Linker: {}", e));
    }

    let inst = match linker.instantiate_and_start(&mut *store, module) {
        Ok(i) => i,
        Err(e) => return ladefehler(&mut store.data_mut().senke, format!("Instanziierung fehlgeschlagen: {}", e)),
    };

    // ABI-Version prüfen (falls exportiert).
    if let Ok(f) = inst.get_typed_func::<(), i32>(&*store, "abi_version") {
        match f.call(&mut *store, ()) {
            Ok(ABI_VERSION) => {}
            Ok(v) => {
                return ladefehler(&mut store.data_mut().senke, abi_grund(v))
            }
            Err(e) => return ladefehler(&mut store.data_mut().senke, format!("abi_version: {}", e)),
        }
    }

    // Pflicht-Exports.
    let start = match inst.get_typed_func::<(), i32>(&*store, "start") {
        Ok(f) => f,
        Err(e) => return ladefehler(&mut store.data_mut().senke, format!("Export 'start' fehlt: {}", e)),
    };
    let memory = match inst.get_memory(&*store, "memory") {
        Some(m) => m,
        None => return ladefehler(&mut store.data_mut().senke, "Export 'memory' fehlt".into()),
    };
    let schritte_f = inst.get_typed_func::<(), f64>(&*store, "schritte").ok();
    let zeit_f = inst.get_typed_func::<(), f64>(&*store, "zeitMs").ok();

    let mut vorbereitung = || -> Result<(), wasmi::Error> {
        // K-077: Saat vor `start` (Export optional – fehlt er, bleibt 42 und es wird nichts angezeigt).
        if let Some(saat) = opt.saat {
            if let Ok(f) = inst.get_typed_func::<f64, ()>(&*store, "saat_setzen") {
                if opt.saat_zeigen {
                    store.data_mut().senke.hinweis(&format!("Saat: {}", crate::ereignis::js_zahl(saat)));
                }
                f.call(&mut *store, saat)?;
            }
        }
        if let Some(n) = opt.schritt_limit {
            if let Ok(f) = inst.get_typed_func::<f64, ()>(&*store, "limit_setzen") {
                f.call(&mut *store, n)?;
            }
        }
        if let Some(m) = opt.speicher_mib {
            if let Ok(f) = inst.get_typed_func::<i32, ()>(&*store, "speicher_limit_setzen") {
                f.call(&mut *store, m)?;
            }
        }
        if let Some(n) = opt.aufraeumen {
            if let Ok(f) = inst.get_typed_func::<i32, i32>(&*store, "aufraeumen") {
                f.call(&mut *store, n)?;
            }
        }
        if !args.is_empty() {
            let puffer = inst.get_typed_func::<i32, i32>(&*store, "arg_puffer")?;
            let fertig = inst.get_typed_func::<i32, ()>(&*store, "arg_fertig")?;
            for a in args {
                let b = a.as_bytes();
                let p = puffer.call(&mut *store, b.len() as i32)?;
                // Speicher-Ansicht NACH dem Aufruf holen (memory kann gewachsen sein).
                memory.write(&mut *store, p as u32 as usize, b)?;
                fertig.call(&mut *store, b.len() as i32)?;
            }
        }
        Ok(())
    };
    let ergebnis = vorbereitung().and_then(|_| start.call(&mut *store, ()));

    let exit_code = match ergebnis {
        Ok(c) => c,
        Err(_) if store.data().panik => 39,
        // kein Fehler des Programms: `Fahrt::ende` sagt, wie weit es kam
        Err(_) if store.data().fahrt.leer() => 1,
        Err(e) => {
            store.data_mut().senke.sende(interner_fehler(trap_text(&e)));
            1
        }
    };
    // K-046: nur 0, 1, 2, 3, 39 sind gültig – alles andere ist ein interner Fehler.
    let exit_code = if EXIT_CODES.contains(&exit_code) {
        exit_code
    } else {
        store.data_mut().senke.sende(interner_fehler(format!("ungültiger Exit-Code {} vom Modul", exit_code)));
        1
    };
    let schritte = schritte_f.and_then(|f| f.call(&mut *store, ()).ok()).unwrap_or(0.0);
    let zeit_ms = zeit_f.and_then(|f| f.call(&mut *store, ()).ok()).unwrap_or(0.0);
    // `Köche: N` (tatsächlich genutzt) nur bei Programmen mit Gruppe `kueche` (SPEC §17.7, K-100) – nur in der `--info`-Zeile.
    let koeche = module.imports().any(|i| i.module() == "pizza" && i.name().starts_with("kueche_")).then(|| store.data().kueche.genutzt);
    store.data_mut().senke.ende(exit_code, schritte, zeit_ms, koeche);
    exit_code
}

fn trap_text(e: &wasmi::Error) -> String {
    e.to_string()
}
