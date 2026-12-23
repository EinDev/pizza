//! Ausführung eines `.pkarton` gemäß HOST-ABI.md v1 mit wasmi.

use std::collections::VecDeque;
use std::io::BufRead;
use std::path::{Path, PathBuf};

use wasmi::{Caller, Config, Engine, Extern, Linker, Module, Store};

use crate::ereignis::{Ereignis, Senke};

/// Unterstützte ABI-Version (HOST-ABI.md §9).
pub const ABI_VERSION: i32 = 2;

#[derive(Debug, Default)]
pub struct Optionen {
    /// Schrittlimit (`limit_setzen`); `None` → Standard des Moduls (5 000 000).
    pub schritt_limit: Option<f64>,
    /// Heap-Obergrenze in MiB (`speicher_limit_setzen`); `None` → Standard des Moduls (64).
    pub speicher_mib: Option<i32>,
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
    /// `--herd-messung`: Zeiten je Sekunde (HERD.md §6).
    pub herd_messung: Option<std::sync::Arc<crate::herd::Messung>>,
}

/// Bekannte Importe `pizza.*` (HOST-ABI §2: Basis + Gruppen theke, vorrat, echtzeit, kueche).
const IMPORTE: [&str; 17] = [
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
];

/// Ist `modul.name` ein bekannter Import (Basis, Gruppen; Gruppe `herd` mit Modul `herd`, HOST-ABI §2)?
fn import_bekannt(m: &str, n: &str) -> bool {
    match m {
        "pizza" => IMPORTE.contains(&n) || crate::herd::IMPORTE_PIZZA.contains(&n) || crate::klang::IMPORTE_PIZZA.contains(&n),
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

/// Ende eines JSON-Strings; `i` zeigt auf das öffnende `"`, Ergebnis hinter das schließende.
fn json_string_ende(b: &[u8], mut i: usize) -> Option<usize> {
    i += 1;
    while i < b.len() {
        match b[i] {
            b'\\' => i += 2,
            b'"' => return Some(i + 1),
            _ => i += 1,
        }
    }
    None
}

/// Ende eines JSON-Werts ab `i` (Strings, Arrays/Objekte balanciert, sonst bis zum nächsten Trenner).
fn json_wert_ende(b: &[u8], i: usize) -> Option<usize> {
    match *b.get(i)? {
        b'"' => json_string_ende(b, i),
        b'[' | b'{' => {
            let mut tiefe = 0usize;
            let mut j = i;
            while j < b.len() {
                match b[j] {
                    b'"' => {
                        j = json_string_ende(b, j)?;
                        continue;
                    }
                    b'[' | b'{' => tiefe += 1,
                    b']' | b'}' => {
                        tiefe = tiefe.checked_sub(1)?;
                        if tiefe == 0 {
                            return Some(j + 1);
                        }
                    }
                    _ => {}
                }
                j += 1;
            }
            None
        }
        _ => {
            let mut j = i;
            while j < b.len() && !matches!(b[j], b',' | b'}' | b']' | b' ' | b'\t' | b'\n' | b'\r') {
                j += 1;
            }
            (j > i).then_some(j)
        }
    }
}

/// Liefert aus einer gespeicherten Kammer `{"v":1,"name":…,"eintraege":[…]}` (K-080) den Wert von `eintraege`
/// roh (unverändert), wenn er ein Array ist; ein reines Array wird selbst geliefert. Sonst `None` (= keine Kammer).
pub fn eintraege_roh(json: &str) -> Option<&str> {
    let b = json.as_bytes();
    let ws = |i: &mut usize| {
        while *i < b.len() && matches!(b[*i], b' ' | b'\t' | b'\n' | b'\r') {
            *i += 1;
        }
    };
    let mut i = 0;
    if b.starts_with(&[0xEF, 0xBB, 0xBF]) {
        i = 3;
    }
    ws(&mut i);
    if b.get(i) == Some(&b'[') {
        let e = json_wert_ende(b, i)?;
        return Some(&json[i..e]);
    }
    if b.get(i) != Some(&b'{') {
        return None;
    }
    i += 1;
    loop {
        ws(&mut i);
        if b.get(i)? != &b'"' {
            return None;
        }
        let ke = json_string_ende(b, i)?;
        let schluessel = &json[i + 1..ke - 1];
        i = ke;
        ws(&mut i);
        if b.get(i)? != &b':' {
            return None;
        }
        i += 1;
        ws(&mut i);
        let we = json_wert_ende(b, i)?;
        if schluessel == "eintraege" {
            return if b[i] == b'[' { Some(&json[i..we]) } else { None };
        }
        i = we;
        ws(&mut i);
        if b.get(i)? != &b',' {
            return None;
        }
        i += 1;
    }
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
/// keine Datei → `None`.
pub fn vorrat_datei_lesen(ordner: &Path, name: &str) -> Option<Vec<u8>> {
    let t = std::fs::read_to_string(vorrat_pfad(ordner, name)?).ok()?;
    eintraege_roh(&t).map(|s| s.as_bytes().to_vec())
}

/// Speichert eine Kammer atomar (Temp-Datei im Zielordner + Umbenennen, K-081) unter ihrer Kennung (K-106);
/// ungültige Kennung → `InvalidInput`.
pub fn vorrat_datei_schreiben(ordner: &Path, name: &str, json: &[u8]) -> std::io::Result<()> {
    let Some(ziel) = vorrat_pfad(ordner, name) else {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, format!("Ungültige Kennung '{}'", name)));
    };
    let zielordner = ziel.parent().unwrap_or(ordner);
    std::fs::create_dir_all(zielordner)?;
    let tmp = ziel.with_extension(format!("json.{}.tmp", std::process::id()));
    std::fs::write(&tmp, json)?;
    if let Err(e) = std::fs::rename(&tmp, &ziel) {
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
    /// (Kanal zu → wie `geschlossen`).
    Fenster { an: Box<dyn Fn(String) + Send>, von: std::sync::mpsc::Receiver<String> },
}

impl std::fmt::Debug for Ui {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Ui::Vorgabe(v) => write!(f, "Ui::Vorgabe({} Ereignisse)", v.len()),
            Ui::Fenster { .. } => f.write_str("Ui::Fenster"),
        }
    }
}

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
    fn naechstes(&mut self) -> Option<String> {
        if let Some(w) = self.wartend.take() {
            return Some(w);
        }
        if self.zu {
            return None;
        }
        let e = match &mut self.ui {
            None => None,
            Some(Ui::Vorgabe(v)) => Some(v.pop_front().unwrap_or_else(|| GESCHLOSSEN.to_string())),
            Some(Ui::Fenster { von, .. }) => {
                let e = match self.vorgemerkt.take() {
                    Some(v) => v,
                    None => von.recv().unwrap_or_else(|_| GESCHLOSSEN.to_string()),
                };
                // K-084: gestaute Schläge desselben Takts direkt dahinter zu einem Ereignis zusammenfassen
                // (Summe der `anzahl`, wie die Playground-Brücke); alles andere bleibt in Reihenfolge.
                let (e, rest) = takt_zusammenfassen(e, std::iter::from_fn(|| von.try_recv().ok()));
                self.vorgemerkt = rest;
                Some(e)
            }
        };
        match e {
            Some(e) => {
                if ist_geschlossen(&e) {
                    self.zu = true;
                }
                Some(e)
            }
            None => {
                self.zu = true;
                None
            }
        }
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

fn ist_geschlossen(e: &str) -> bool {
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
    /// Gesetzt, wenn `panik` gemeldet wurde und der Host abgebrochen hat.
    panik: bool,
    /// Ordner der Vorratskammern (`None` = keine Speicherung).
    vorrat: Option<PathBuf>,
    /// Gelesene Kammer, die nicht in den Puffer passte (Retry wie K-013).
    vorrat_wartend: Option<Vec<u8>>,
    /// Feste Werte für `echtzeit_ms`/`zone_ms` (K-087, K-154).
    uhr: crate::ortszeit::Wanduhr,
    /// Köche der Küchenbrigade (Gruppe `kueche`).
    kueche: crate::kueche::Kueche,
    /// Herd (Gruppe `herd`): nativer Kern, nachgebildeter Kern-Speicher, Renderer-Anbindung.
    pub(crate) herd: crate::herd::HerdZustand,
    /// Klang (Gruppe `klang`): nativer Erzeuger, nachgebildeter Speicher, Wiedergabe.
    pub(crate) klang: crate::klang::KlangZustand,
}

impl Zustand {
    /// Liefert das nächste Warten kein neues Ereignis – liegt noch eines da, das nicht in den Puffer passte (K-013), oder ist zu?
    pub(crate) fn theke_nachlesen(&self) -> bool {
        self.theke.wartend.is_some() || self.theke.zu
    }

    /// `herd_senden(fenster)` öffnet die Ereignisquelle nach einem `geschlossen` wieder (wie `ui_senden` mit `baum`/`fenster`).
    pub(crate) fn theke_wieder_offen(&mut self) {
        self.theke.zu = false;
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
    let Some(e) = c.data_mut().theke.naechstes() else {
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

fn interner_fehler(detail: String) -> Ereignis {
    Ereignis::Fehler {
        code: "LaufzeitAnanas".into(),
        art: "ananas".into(),
        text: INTERNER_FEHLER.into(),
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
    let zustand = Zustand { senke: std::mem::replace(senke, Senke::Sammeln(Vec::new())), quelle, wartend: None, theke: UiZustand { ui: opt.ui.take(), wartend: None, zu: false, vorgemerkt: None }, panik: false, vorrat: opt.vorrat.take(), vorrat_wartend: None, uhr, kueche, herd, klang };
    let mut store = Store::new(&engine, zustand);
    let code = lauf(&mut store, &module, args, &opt);
    *senke = std::mem::replace(&mut store.data_mut().senke, Senke::Sammeln(Vec::new()));
    code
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
        linker.func_wrap("pizza", "echtzeit_ms", |c: Caller<'_, Zustand>| -> f64 { c.data().uhr.echtzeit_ms() })?;
        // Ortszeit-Versatz für `Uhr.zone()` (K-154): `--zone=N` fest; mit `--echtzeit=N` ohne `--zone` 0; sonst Systemzeitzone.
        linker.func_wrap("pizza", "zone_ms", |c: Caller<'_, Zustand>| -> f64 { c.data().uhr.zone_ms() })?;
        // Vorratskammer (K-079–K-081): kap -1 = Abfrage; sonst Einträge als JSON-Array, -1 = keine Kammer,
        // Länge > kap → nichts schreiben, Daten behalten, erneuter Aufruf mit größerem Puffer (wie K-013).
        linker.func_wrap(
            "pizza",
            "vorrat_lesen",
            |mut c: Caller<'_, Zustand>, np: i32, nn: i32, puffer: i32, kap: i32| -> Result<i32, wasmi::Error> {
                if kap < 0 {
                    return Ok(c.data().vorrat.is_some() as i32);
                }
                let daten = match c.data_mut().vorrat_wartend.take() {
                    Some(d) => d,
                    None => {
                        let name = text(&c, np, nn);
                        let Some(ordner) = c.data().vorrat.clone() else {
                            return Ok(-1);
                        };
                        match vorrat_datei_lesen(&ordner, &name) {
                            Some(d) => d,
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
            |mut c: Caller<'_, Zustand>, np: i32, nn: i32, jp: i32, jn: i32, ep: i32, en: i32| -> i32 {
                let name = text(&c, np, nn);
                let json = text(&c, jp, jn);
                let aenderung = text(&c, ep, en);
                let d = c.data_mut();
                d.senke.sende(Ereignis::Vorrat { name: name.clone(), aenderung });
                match &d.vorrat {
                    Some(ordner) => match vorrat_datei_schreiben(ordner, &name, json.as_bytes()) {
                        Ok(()) => 0,
                        Err(_) => -1,
                    },
                    None => 0,
                }
            },
        )?;
        linker.func_wrap("pizza", "leeren", |mut c: Caller<'_, Zustand>| {
            c.data_mut().senke.sende(Ereignis::Leeren);
        })?;
        linker.func_wrap(
            "pizza",
            "eingabe",
            |mut c: Caller<'_, Zustand>, art: i32, pp: i32, pn: i32, puffer: i32, kap: i32| -> Result<i32, wasmi::Error> {
                // art 2 = Abfrage `hatMehr()`: nichts lesen, kein Ereignis (HOST-ABI §2).
                if art == 2 {
                    let d = c.data();
                    return Ok((d.wartend.is_some() || d.quelle.hat_mehr()) as i32);
                }
                // K-011: Der Prompt wurde vom Modul bereits per `schreibe` ausgegeben – hier nur Info.
                let aufforderung = if matches!(c.data().quelle, Quelle::Eigen(_)) { text(&c, pp, pn) } else { String::new() };
                let d = c.data_mut();
                let zeile = match d.wartend.take() {
                    Some(z) => Some(z),
                    None => d.quelle.naechste(art == 1, &aufforderung),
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
