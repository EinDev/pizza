//! pizza-host – nativer Host für kompilierte pizza-Programme (`.pkarton`).
//!
//! ```text
//! pizza-host [optionen] programm.pkarton [args…]
//! pizza-host [--vorrat=ordner] --vorrat-loeschen <kennung> | --vorrat-loeschen-alle
//! pizza-host exe programm.pkarton -o programm.exe
//! ```
//! Optionen, Texte und Exit-Codes wie `bin/pizza.js` (K-082/K-088); eine EXE (eingebettetes Programm) versteht
//! dieselben Optionen direkt hinter dem Programmnamen, alles ab dem ersten Nicht-Options-Argument geht an `hauptgang`;
//! `--` beendet die Optionen (z. B. `programm.exe -- --x`), alles danach geht unverändert an `hauptgang`.

use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use pizzahost::ereignis::{self, Senke};
use pizzahost::stammtisch::{self, Stammtisch};
use pizzahost::{karton, konsole, laufen};

const OPTIONEN: &str = "Optionen:
  --saat=N             feste Zufallssaat (ohne Option: echte Saat, Anzeige \"Saat: N\" auf stderr)
  --vorrat=ordner      Vorratskammern in diesem Ordner (Standard: %APPDATA%\\pizza\\vorrat bzw. $XDG_DATA_HOME/pizza/vorrat)
  --kein-vorrat        nichts lesen, nichts speichern (W0101)
  --vorrat-loeschen <kennung>  Vorratskammer löschen (ohne Programmlauf); Kennung name oder raum/name (K-106)
  --vorrat-loeschen-alle    alle Vorratskammern löschen, auch die mit Namensraum (ohne Programmlauf)
  --eingabe datei      Eingabezeilen aus Datei statt stdin (danach EOF)
  --schritte=N         Schrittlimit (Standard: 5000000)
  --koeche=N           Köche der Küchenbrigade: auto (Standard, logische Kerne, höchstens 16) oder 1 … 64 (1 = aus)
  --echtzeit=N         Test: Uhr.echt() liefert fest N ms (sonst Systemzeit)
  --zone=N             Test: Uhr.zone() liefert fest N ms (sonst Zeitzone des Systems; mit --echtzeit 0)
  --kuechen-chaos=N    Test: Stücke der Küchenbrigade in zufälliger Reihenfolge (Saat N) – Ergebnis muss gleich sein
  --info               am Ende Exit-Code, Schritte und Uhr nach stderr (bei Küchenbrigade auch Köche: N)
  --debug              technische Details interner Fehler zeigen
  --ereignisse-json    alle Ereignisse als JSON-Zeilen auf stdout (inkl. ende; ohne --saat feste Saat 42)
  --ui-ereignisse d    Theke/Herd ohne Fenster: Renderer-Ereignisse aus Datei d (JSON-Lines, z. B. takt-Zeilen)
  --herd-bilder=ordner Herd ohne Fenster: gesendete Bilder als PNG (bild-<nr>.png, Software-Adapter); ohne
                       --ui-ereignisse Takte bis Bild 60 bzw. bis zur höchsten Nummer aus --herd-nur
  --herd-nur=n,m       mit --herd-bilder: nur diese Bildnummern speichern
  --herd-messung       Herd: je Sekunde Bildzeit, Anteil Programm/Kern/Glut, Draw-Calls, Instanzen auf stderr
  --aufzeichnung=datei Lauf mitschreiben: Eingaben, Ereignisse, Uhrzeit, gelesene Vorräte (K-191)
  --abspielen=datei    aufgezeichneten Lauf wiederholen und die erste Abweichung melden; Exit 0 = verlief gleich
  --klang-datei=x.wav  Klang: statt über das Gerät in eine WAV-Datei (48 kHz, stereo; mit Herd im Takt der Bilder)
  --stammtisch=adresse Stammtisch: Dienst (ws://… oder wss://…) statt der Adresse im Programm; leer = keiner (W0105).
                       Umgebungsvariable: PIZZA_STAMMTISCH
  --stammtisch-ereignisse d  Test: Ereignisse des Dienstes aus Datei d (JSON-Lines, null = gerade keins)
  --hilfe              diese Hilfe
  --version            Version anzeigen
  --                   Ende der Optionen: alles danach geht unverändert an hauptgang(args)
                       (nur das erste -- zählt, ein späteres bleibt Argument)";

fn hilfe(eingebettet: bool) -> String {
    if eingebettet {
        let name = std::env::current_exe()
            .ok()
            .and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
            .unwrap_or_else(|| "programm".into());
        format!(
            "{n} – pizza-Programm\n\nAufruf:\n  {n} [optionen] [--] [args…]\n  {n} [--vorrat=ordner] --vorrat-loeschen <name>\n  {n} [--vorrat=ordner] --vorrat-loeschen-alle\n\n{o}",
            n = name,
            o = OPTIONEN
        )
    } else {
        format!(
            "pizza-host – führt kompilierte pizza-Programme (.pkarton) aus\n\nAufruf:\n  pizza-host [--info] [--schritte=N] [--saat=N] [--koeche=N] [--vorrat=ordner | --kein-vorrat] [--eingabe datei] programm.pkarton [--] [args…]\n  pizza-host [--vorrat=ordner] --vorrat-loeschen <name>\n  pizza-host [--vorrat=ordner] --vorrat-loeschen-alle\n  pizza-host exe programm.pkarton -o programm.exe\n\n{}",
            OPTIONEN
        )
    }
}

/// `--version`: Sprach-/Host-Version (= Paketversion, gleich `PizzaLang.version`).
fn version(eingebettet: bool) -> String {
    let v = env!("CARGO_PKG_VERSION");
    if eingebettet {
        let name = std::env::current_exe()
            .ok()
            .and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
            .unwrap_or_else(|| "programm".into());
        format!("{} – pizza-Programm (pizza {})", name, v)
    } else {
        format!("pizza-host {} (pizza {})", v, v)
    }
}

fn beende(code: i32) -> ExitCode {
    ExitCode::from((code & 0xff) as u8)
}

/// Auskunft der Hülle auf stdout, danach Ende (`println!` bräche bei geschlossener Pipe oder voller Platte mit einer Panik ab).
fn auskunft(text: &str) -> ExitCode {
    use std::io::Write;
    ereignis::merke_ausgabefehler(writeln!(std::io::stdout(), "{}", text));
    beende(ereignis::ausgabe_abschliessen(0))
}

/// Führt das Programm aus; ging Ausgabe verloren, wird das gemeldet und aus Exit 0 wird 1.
fn fuehre_aus(pkarton: &[u8], args: &[String], opt: laufen::Optionen, senke: &mut Senke) -> i32 {
    ereignis::ausgabe_abschliessen(laufen::fuehre_aus(pkarton, args, opt, senke))
}

/// Rest eines Arguments hinter `anfang` Bytes ASCII (`--vorrat=`) – für Pfade, die kein gültiges UTF-8 sein müssen.
fn os_rest(x: &OsStr, anfang: usize) -> OsString {
    // SAFETY: geteilt wird direkt hinter einem geprüften ASCII-Text, der Rest ist damit selbst gültig kodiert.
    unsafe { OsStr::from_encoded_bytes_unchecked(&x.as_encoded_bytes()[anfang..]) }.to_os_string()
}

/// Was `--vorrat-loeschen…` löschen soll (K-088).
enum Loeschen {
    Eine(String),
    Alle,
}

/// Ergebnis der Kommandozeile.
#[derive(Default)]
struct Aufruf {
    json: bool,
    info: bool,
    debug: bool,
    opt: laufen::Optionen,
    vorrat_ordner: Option<PathBuf>,
    kein_vorrat: bool,
    loeschen: Option<Loeschen>,
    datei: Option<OsString>,
    args: Vec<String>,
    /// `--herd-bilder=ordner`: Offscreen-PNGs statt Fenster.
    herd_bilder: Option<PathBuf>,
    /// `--herd-nur=n,m`: nur diese Bildnummern speichern.
    herd_nur: Option<Vec<u64>>,
    /// `--herd-messung`.
    herd_messung: bool,
    /// `--klang-datei=x.wav`: Klang in eine Datei statt über das Gerät.
    klang_datei: Option<PathBuf>,
    /// `--aufzeichnung=datei`, `--abspielen=datei` (K-191)
    aufzeichnung: Option<PathBuf>,
    abspielen: Option<PathBuf>,
    /// `--stammtisch=<adresse>` (SPEC §19), leer = keiner
    stammtisch: Option<String>,
}

/// Zahl wie JS `Number(text)` (für `--saat`/`--echtzeit`, wie bin/pizza.js): leer → 0, ungültig → NaN.
fn js_number(t: &str) -> f64 {
    let t = t.trim();
    if t.is_empty() {
        return 0.0;
    }
    for (p, basis) in [("0x", 16), ("0X", 16), ("0o", 8), ("0O", 8), ("0b", 2), ("0B", 2)] {
        if let Some(z) = t.strip_prefix(p) {
            return u128::from_str_radix(z, basis).map(|n| n as f64).unwrap_or(f64::NAN);
        }
    }
    let (vz, rumpf) = match t.strip_prefix('-') {
        Some(r) => (-1.0, r),
        None => (1.0, t.strip_prefix('+').unwrap_or(t)),
    };
    if rumpf == "Infinity" {
        return vz * f64::INFINITY;
    }
    // Rust akzeptiert zusätzlich „inf“/„nan“ – JS nicht.
    if !rumpf.bytes().all(|b| b.is_ascii_digit() || matches!(b, b'.' | b'e' | b'E' | b'+' | b'-')) {
        return f64::NAN;
    }
    rumpf.parse::<f64>().map(|x| vz * x).unwrap_or(f64::NAN)
}

/// Standardordner der Vorratskammern (K-081, wie bin/pizza.js).
fn vorrat_standard_ordner() -> Option<PathBuf> {
    let env = |k: &str| std::env::var_os(k).filter(|v| !v.is_empty()).map(PathBuf::from);
    let basis = if cfg!(windows) {
        env("APPDATA").or_else(|| env("USERPROFILE").map(|h| h.join("AppData").join("Roaming")))?
    } else {
        env("XDG_DATA_HOME").or_else(|| env("HOME").map(|h| h.join(".local").join("share")))?
    };
    Some(basis.join("pizza").join("vorrat"))
}

/// Liest die Optionen (bis zum ersten Nicht-Options-Argument, wie bin/pizza.js). `eingebettet`: kein Dateiname,
/// alle weiteren Argumente gehören dem Programm. Pfade bleiben, wie das System sie liefert; Optionen und Programmargumente
/// mit ungültigem UTF-8 bekommen Ersatzzeichen (wie Node). `Err` = sofort mit diesem Code beenden (Hilfe/Fehler ausgegeben).
fn lies_aufruf(argv: Vec<OsString>, eingebettet: bool) -> Result<Aufruf, ExitCode> {
    let mut a = Aufruf::default();
    let mut optionen_zu = false;
    let mut strich = false;
    let mut argv = argv.into_iter();
    let fehler = |t: &str| {
        eprintln!("{}", t);
        Err(beende(2))
    };
    while let Some(roh) = argv.next() {
        let x = roh.to_string_lossy().into_owned();
        // `--` beendet die Optionen (wie bin/pizza.js): das erste `--` vor dem ersten Programmargument wird verbraucht,
        // alles danach geht unverändert an `hauptgang(args)`; ein späteres `--` bleibt Argument.
        if x == "--" && !strich && a.args.is_empty() {
            strich = true;
            optionen_zu = true;
            continue;
        }
        if !optionen_zu && x.starts_with("--") {
            match x.as_str() {
                "--ui-ereignisse" => {
                    let Some(pfad) = argv.next() else {
                        return fehler("--ui-ereignisse braucht eine Datei.");
                    };
                    match std::fs::read_to_string(&pfad) {
                        Ok(t) => {
                            let z = laufen::zeilen(&t).into_iter().filter(|l| !l.trim().is_empty()).collect();
                            a.opt.ui = Some(laufen::Ui::Vorgabe(z));
                        }
                        Err(e) => return fehler(&format!("UI-Ereignisdatei nicht lesbar: {} ({})", pfad.display(), e)),
                    }
                }
                "--stammtisch-ereignisse" => {
                    let Some(pfad) = argv.next() else {
                        return fehler("--stammtisch-ereignisse braucht eine Datei.");
                    };
                    match std::fs::read_to_string(&pfad) {
                        Ok(t) => {
                            let z = laufen::zeilen(&t).into_iter().map(|l| l.trim().to_string()).filter(|l| !l.is_empty());
                            a.opt.stammtisch = Some(Stammtisch::vorgabe(z.map(|l| (l != "null").then_some(l))));
                        }
                        Err(e) => return fehler(&format!("Stammtisch-Ereignisdatei nicht lesbar: {} ({})", pfad.display(), e)),
                    }
                }
                s if s.starts_with("--stammtisch=") => {
                    let adresse = &s[13..];
                    if !adresse.is_empty() && !stammtisch::adresse_gueltig(adresse) {
                        return fehler("--stammtisch braucht eine Adresse, z. B. wss://pizza.example.com/api/stammtisch.");
                    }
                    a.stammtisch = Some(adresse.to_string());
                }
                s if s == "--eingabe" || s.starts_with("--eingabe=") => {
                    let pfad = if s == "--eingabe" { argv.next().unwrap_or_default() } else { os_rest(&roh, 10) };
                    if pfad.is_empty() {
                        return fehler("--eingabe braucht eine Datei.");
                    }
                    // ungültiges UTF-8 → Ersatzzeichen (wie stdin und bin/pizza.js)
                    match std::fs::read(&pfad) {
                        Ok(b) => a.opt.eingabe = Some(laufen::zeilen(&String::from_utf8_lossy(&b))),
                        Err(e) => return fehler(&format!("Eingabedatei nicht lesbar: {} ({})", pfad.display(), e)),
                    }
                }
                "--ereignisse-json" => a.json = true,
                "--herd-messung" => a.herd_messung = true,
                s if s.starts_with("--klang-datei=") => {
                    if s.len() == 14 {
                        return fehler("--klang-datei braucht einen Dateinamen.");
                    }
                    a.klang_datei = Some(PathBuf::from(os_rest(&roh, 14)));
                }
                s if s.starts_with("--herd-bilder=") => {
                    if s.len() == 14 {
                        return fehler("--herd-bilder braucht einen Ordner.");
                    }
                    a.herd_bilder = Some(PathBuf::from(os_rest(&roh, 14)));
                }
                s if s.starts_with("--aufzeichnung=") => a.aufzeichnung = Some(os_rest(&roh, 15).into()),
                s if s.starts_with("--abspielen=") => a.abspielen = Some(os_rest(&roh, 12).into()),
                s if s.starts_with("--herd-nur=") => {
                    let nr: Result<Vec<u64>, _> = s[11..].split(',').map(|n| n.trim().parse::<u64>()).collect();
                    match nr {
                        Ok(v) if !v.is_empty() => a.herd_nur = Some(v),
                        _ => return fehler("--herd-nur braucht Bildnummern, z. B. --herd-nur=1,60."),
                    }
                }
                "--info" => a.info = true,
                "--debug" => a.debug = true,
                "--kein-vorrat" => a.kein_vorrat = true,
                "--vorrat-loeschen-alle" => a.loeschen = Some(Loeschen::Alle),
                s if s == "--vorrat-loeschen" || s.starts_with("--vorrat-loeschen=") => {
                    let n = if s == "--vorrat-loeschen" { argv.next().map(|n| n.to_string_lossy().into_owned()) } else { Some(s[18..].to_string()) };
                    let Some(n) = n else {
                        return fehler("--vorrat-loeschen braucht einen Kammernamen (alle Kammern: --vorrat-loeschen-alle).");
                    };
                    a.loeschen = Some(Loeschen::Eine(n));
                }
                s if s.starts_with("--vorrat=") => {
                    // leer (z. B. aus einer nicht gesetzten Shell-Variable) = nicht angegeben, wie bin/pizza.js
                    a.vorrat_ordner = Some(PathBuf::from(os_rest(&roh, 9))).filter(|p| !p.as_os_str().is_empty());
                }
                s if s.starts_with("--saat=") => {
                    let n = js_number(&s[7..]);
                    if !n.is_finite() || n.fract() != 0.0 {
                        return fehler("--saat braucht eine Ganzzahl.");
                    }
                    a.opt.saat = Some(if n == 0.0 { 0.0 } else { n });
                }
                s if s.starts_with("--echtzeit=") => {
                    let n = js_number(&s[11..]);
                    if !n.is_finite() {
                        return fehler("--echtzeit braucht eine Zahl (ms seit 1970).");
                    }
                    a.opt.echtzeit = Some(n);
                }
                s if s.starts_with("--zone=") => {
                    let n = js_number(&s[7..]);
                    if !n.is_finite() {
                        return fehler("--zone braucht eine Zahl (ms Versatz zu UTC).");
                    }
                    a.opt.zone = Some(n);
                }
                s if s.starts_with("--koeche=") => match &s[9..] {
                    "auto" => a.opt.koeche = None,
                    n => match n.parse::<usize>() {
                        Ok(k) if (1..=64).contains(&k) => a.opt.koeche = Some(k),
                        _ => return fehler("--koeche braucht auto oder eine Zahl von 1 bis 64."),
                    },
                },
                s if s.starts_with("--kuechen-chaos=") => match s[16..].parse::<u64>() {
                    Ok(n) => a.opt.kuechen_chaos = Some(n),
                    Err(_) => return fehler("--kuechen-chaos braucht eine Ganzzahl ≥ 0."),
                },
                s if s.starts_with("--schritte=") => {
                    let n = js_number(&s[11..]);
                    if n.is_nan() || s[11..].trim().is_empty() {
                        return fehler(&format!("Ungültiges Schrittlimit: {}", s));
                    }
                    a.opt.schritt_limit = Some(n);
                }
                "--hilfe" | "--help" => {
                    return Err(auskunft(&hilfe(eingebettet)));
                }
                "--version" => {
                    return Err(auskunft(&version(eingebettet)));
                }
                _ => return fehler(&format!("Unbekannte Option: {}\n\n{}", x, hilfe(eingebettet))),
            }
        } else if !eingebettet && a.datei.is_none() {
            optionen_zu = true;
            a.datei = Some(roh);
        } else {
            optionen_zu = true;
            a.args.push(x);
        }
    }
    Ok(a)
}

/// Einträge eines Vorratsordners, sortiert; ein fehlender Ordner ist leer, ein unlesbarer kommt nach `fehler`.
fn vorrat_eintraege(ordner: &Path, fehler: &mut Vec<String>) -> Vec<(String, std::fs::DirEntry)> {
    let mut v: Vec<_> = match std::fs::read_dir(ordner) {
        Ok(e) => e.flatten().map(|e| (e.file_name().to_string_lossy().into_owned(), e)).collect(),
        Err(e) => {
            if e.kind() != std::io::ErrorKind::NotFound {
                fehler.push(format!("Vorratsordner '{}' ist nicht lesbar.", ordner.display()));
            }
            Vec::new()
        }
    };
    v.sort_by(|a, b| a.0.cmp(&b.0));
    v
}

/// Löscht in `ordner` alle `<name>.json` mit gültigem Kammernamen (K-088), samt beiseitegelegter `<name>.json.kaputt`;
/// nicht Löschbares kommt als Meldung nach `fehler`.
fn vorrat_kammern_loeschen(ordner: &Path, raum: &str, fehler: &mut Vec<String>) {
    for (name, e) in vorrat_eintraege(ordner, fehler) {
        let Some(k) = name.strip_suffix(".kaputt").unwrap_or(&name).strip_suffix(".json") else { continue };
        if laufen::vorrat_teil_gueltig(k) && std::fs::remove_file(e.path()).is_err() {
            fehler.push(format!("Vorrat '{raum}{k}' konnte nicht gelöscht werden."));
        }
    }
}

/// `--vorrat-loeschen <kennung>` / `--vorrat-loeschen-alle` (K-088/K-106): gleiche Texte und Exit-Codes wie bin/pizza.js.
/// Kennung `name` oder `raum/name` (geprüft über `laufen::vorrat_kennung`, Pfad nur aus den geprüften Teilen);
/// `-alle` erfasst zusätzlich `<ordner>/<raum>/<name>.json` (eine Ebene tief) und entfernt leer gewordene Raum-Ordner.
fn vorrat_loeschen(ordner: Option<PathBuf>, was: Loeschen) -> ExitCode {
    let ordner = ordner.unwrap_or_default();
    match was {
        Loeschen::Alle => {
            let mut fehler = Vec::new();
            vorrat_kammern_loeschen(&ordner, "", &mut fehler);
            for (raum, e) in vorrat_eintraege(&ordner, &mut Vec::new()) {
                // Nur echte Ordner (keine Verknüpfungen) mit gültigem Raumnamen, nur eine Ebene tief.
                if laufen::vorrat_teil_gueltig(&raum) && e.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                    vorrat_kammern_loeschen(&e.path(), &format!("{raum}/"), &mut fehler);
                    // Nur leer gewordene Raum-Ordner verschwinden (remove_dir scheitert sonst – ignoriert).
                    let _ = std::fs::remove_dir(e.path());
                }
            }
            if !fehler.is_empty() {
                eprintln!("{}", fehler.join("\n"));
                return beende(1);
            }
            auskunft("Alle Vorräte gelöscht.")
        }
        Loeschen::Eine(n) => {
            let Some(datei) = laufen::vorrat_pfad(&ordner, &n) else {
                eprintln!("Ungültiger Kammername '{}' (erlaubt: a–z, 0–9, '-', 1–40 Zeichen, mit Namensraum 'raum/name').", n);
                return beende(2);
            };
            if !datei.exists() {
                return auskunft(&format!("Vorrat '{}' gibt es nicht.", n));
            }
            if std::fs::remove_file(&datei).is_err() {
                eprintln!("Vorrat '{}' konnte nicht gelöscht werden.", n);
                return beende(1);
            }
            let _ = std::fs::remove_file(laufen::vorrat_pfad_kaputt(&datei));
            auskunft(&format!("Vorrat '{}' gelöscht.", n))
        }
    }
}

fn main() -> ExitCode {
    // PIZZA_KEIN_DIALOG (Tests/CI): Windows-Fehlerdialoge aus, bevor irgendetwas schiefgehen kann.
    konsole::dialoge_abschalten_falls_gewuenscht();
    // Theke-EXE (Subsystem WINDOWS) aus einem Terminal gestartet → Ausgaben dorthin (vor jeder Ausgabe).
    konsole::anhaengen();
    let argv: Vec<OsString> = std::env::args_os().skip(1).collect();

    // Eigenständige EXE: angehängtes .pkarton gefunden → gleiche Optionen wie die CLI, der Rest gehört dem Programm.
    let eingebettet = karton::eingebettet();
    if eingebettet.is_none() && argv.first().is_some_and(|s| s == "exe") {
        return exe_befehl(&argv[1..]);
    }
    let mut a = match lies_aufruf(argv, eingebettet.is_some()) {
        Ok(a) => a,
        Err(code) => return code,
    };
    let ordner = a.vorrat_ordner.take().or_else(vorrat_standard_ordner);
    if let Some(was) = a.loeschen.take() {
        return vorrat_loeschen(ordner, was);
    }
    let ist_exe = eingebettet.is_some();
    let debug = a.debug;
    let (pkarton, json) = match eingebettet {
        Some(p) => (p, a.json || std::env::var_os("PIZZA_EREIGNISSE_JSON").is_some()),
        None => {
            let Some(datei) = a.datei.take() else {
                eprintln!("{}", hilfe(false));
                return beende(2);
            };
            match std::fs::read(&datei) {
                Ok(b) => (b, a.json),
                Err(e) => {
                    eprintln!("Datei nicht lesbar: {} ({})", datei.display(), e);
                    return beende(2);
                }
            }
        }
    };
    let mut opt = a.opt;
    // K-081: eine Datei je Kammer im Nutzer-Datenordner; --kein-vorrat → nur im Speicher (W0101).
    opt.vorrat = if a.kein_vorrat { None } else { ordner };
    // K-077: ohne --saat echte Saat + „Saat: N“; im JSON-Modus (Maschinen/Tests) wie fehlendes optionen.zufallsSaat → 42.
    if opt.saat.is_none() && !json {
        opt.saat = Some(laufen::echte_saat());
        opt.saat_zeigen = true;
    }
    if let Some(p) = &a.abspielen {
        match pizzahost::fahrt::Fahrt::spielt_ab(p, &mut opt) {
            Ok(args) => a.args = args,
            Err(e) => {
                eprintln!("Aufzeichnung nicht lesbar: {} ({})", p.display(), e);
                return beende(2);
            }
        }
    } else if let Some(p) = &a.aufzeichnung {
        match pizzahost::fahrt::Fahrt::schreibt(p) {
            Ok(f) => opt.fahrt = f,
            Err(e) => {
                eprintln!("Aufzeichnung nicht möglich: {} ({})", p.display(), e);
                return beende(2);
            }
        }
    }
    let senke = if json {
        Senke::Json
    } else {
        match Senke::konsole(a.info) {
            Senke::Konsole { farbe, info, .. } => Senke::Konsole { farbe, info, debug: a.debug },
            s => s,
        }
    };
    let herd = HerdAufruf { bilder: a.herd_bilder.take(), nur: a.herd_nur.take(), messung: a.herd_messung };
    // Klang (K-153): Datei (`--klang-datei`) oder Gerät – nie in Tests (JSON-Modus, `--ui-ereignisse`, `--herd-bilder`,
    // `PIZZA_KLANG=0`); ein fehlendes Gerät meldet die Wiedergabe einmal und das Programm läuft stumm weiter.
    let klang = if !laufen::braucht_klang(&pkarton) {
        None
    } else if let Some(p) = a.klang_datei.take() {
        Some(pizzahost::wiedergabe::Wiedergabe::datei(p))
    } else if json || opt.fahrt.spielt() || opt.ui.is_some() || herd.bilder.is_some() || std::env::var("PIZZA_KLANG").map(|v| v == "0").unwrap_or(false) {
        None
    } else {
        Some(pizzahost::wiedergabe::Wiedergabe::geraet())
    };
    opt.klang = klang.clone();
    // Aufräumen zwischen den Takten (K-218): 0 = von selbst, 1 = nach jedem Takt (Probe), 2 = nie
    opt.aufraeumen = std::env::var("PIZZA_AUFRAEUMEN").ok().and_then(|v| v.parse().ok());
    // Zwischenablage (K-187): in Tests (JSON-Modus, `--ui-ereignisse`, `--herd-bilder`) bleibt die des Nutzers unberührt → `nein`
    if !json && !opt.fahrt.spielt() && opt.ui.is_none() && herd.bilder.is_none() {
        opt.zwischenablage = pizzahost::zwischenablage::system();
        // Stammtisch (SPEC §19): Schalter vor Umgebungsvariable vor Adresse im Programm; Tests gehen nie ins Netz
        #[cfg(feature = "stammtisch")]
        if opt.stammtisch.is_none() {
            let adresse = a.stammtisch.or_else(|| std::env::var("PIZZA_STAMMTISCH").ok()).or_else(|| stammtisch::adresse_aus(&pkarton));
            opt.stammtisch = adresse.and_then(|a| Stammtisch::netz(&a, stammtisch::Zeiten::default()));
        }
    }
    let code = ausfuehren(pkarton, ist_exe, debug, a.args, opt, senke, herd);
    if let Some(w) = klang {
        w.ende();
    }
    beende(code)
}

/// Herd-Optionen der Kommandozeile.
struct HerdAufruf {
    bilder: Option<PathBuf>,
    /// nur mit Feature `herd` gelesen (Theke-Teil des Linux-Starters ohne Herd)
    #[cfg_attr(not(feature = "herd"), allow(dead_code))]
    nur: Option<Vec<u64>>,
    messung: bool,
}

/// Programm mit Gruppe herd (SPEC §18, HERD.md §7.1, K-130):
/// - `--herd-bilder=ordner`: fensterlos, Offscreen-PNGs (Takte aus `--ui-ereignisse`, sonst bis Bild 60 / höchstes `--herd-nur`);
/// - Fensterbetrieb (Standard): Vorprüfung vor dem ersten Wasm-Befehl (Anzeige, Grafikadapter) → Meldung + Exit 2, sonst
///   Programm-Thread + winit-Fenster im Hauptthread;
/// - fensterlos mit W0104: JSON-Modus (außer `PIZZA_HERD=1`), `--ui-ereignisse`, `PIZZA_HERD=0`, Build ohne Feature `herd`.
#[allow(unused_variables, unused_mut)]
fn ausfuehren_herd(pkarton: Vec<u8>, debug: bool, args: Vec<String>, mut opt: laufen::Optionen, mut senke: Senke, herd: HerdAufruf) -> i32 {
    let messung = herd.messung.then(|| std::sync::Arc::new(pizzahost::herd::Messung::default()));
    opt.herd_messung = messung.clone();
    #[cfg(feature = "herd")]
    {
        if let Some(ordner) = herd.bilder {
            if opt.ui.is_none() {
                let bis = herd.nur.as_ref().and_then(|n| n.iter().max().copied()).unwrap_or(60);
                opt.ui = Some(laufen::Ui::Vorgabe(pizzahost::herd_fenster::offscreen_takte(bis)));
            }
            opt.herd = Some(pizzahost::herd_fenster::offscreen(ordner, herd.nur, messung));
            return fuehre_aus(&pkarton, &args, opt, &mut senke);
        }
        let fenster_erlaubt = !opt.fahrt.spielt() && !matches!(senke, Senke::Json) || std::env::var("PIZZA_HERD").is_ok_and(|v| v == "1") && !opt.fahrt.spielt();
        if opt.ui.is_none() && fenster_erlaubt && !pizzahost::anzeige::herd_abgeschaltet() {
            let el = match pizzahost::herd_fenster::vorpruefung() {
                Ok(el) => el,
                Err((meldung, detail)) => return pizzahost::anzeige::abbruch(meldung, detail.as_deref(), debug),
            };
            return pizzahost::herd_fenster::starte(el, debug, messung, move |ui, anbindung| {
                let mut opt = opt;
                let mut senke = senke;
                opt.ui = Some(ui);
                opt.herd = Some(anbindung);
                fuehre_aus(&pkarton, &args, opt, &mut senke)
            });
        }
    }
    #[cfg(not(feature = "herd"))]
    if herd.bilder.is_some() {
        eprintln!("Dieser pizza-host wurde ohne Herd-Fenster gebaut (Feature herd) – --herd-bilder geht damit nicht.");
        return 2;
    }
    fuehre_aus(&pkarton, &args, opt, &mut senke)
}

/// Führt das Programm aus – mit Theke-Fenster (eigener Programm-Thread, Fenster im Hauptthread),
/// sofern das Feature aktiv ist und keine vorgegebenen UI-Ereignisse genutzt werden.
/// Linux-Starter (Feature `starter`): Programme mit Theke übernimmt der eingebettete Theke-Teil (src/starter.rs).
#[allow(unused_variables)]
fn ausfuehren(pkarton: Vec<u8>, ist_exe: bool, debug: bool, args: Vec<String>, opt: laufen::Optionen, senke: Senke, herd: HerdAufruf) -> i32 {
    // Herd zuerst: auch der Linux-Starter führt Herd-Programme selbst aus (winit/wgpu laden alles per dlopen, K-130),
    // nie über den Theke-Teil. Theke + Herd in einem Programm ist P0013 (kommt nie bis hierher) – dann gilt der Herd.
    if laufen::braucht_herd(&pkarton) {
        return ausfuehren_herd(pkarton, debug, args, opt, senke, herd);
    }
    // Maschinenlesbarer Modus (--ereignisse-json, Differenztests) öffnet kein Fenster, außer PIZZA_THEKE=1:
    // ohne --ui-ereignisse gilt dann „kein Renderer“ (W0100) – wie im Interpreter ohne uiEreignisse.
    // Ohne Feature `theke`/`starter` (Entwickler-Build `--no-default-features`) ebenfalls W0100.
    #[cfg(any(feature = "theke", feature = "starter"))]
    let fenster_erlaubt = !opt.fahrt.spielt() && !matches!(senke, Senke::Json) || std::env::var("PIZZA_THEKE").is_ok_and(|v| v == "1") && !opt.fahrt.spielt();
    // Starter: vor dem ersten Wasm-Befehl entscheiden (gleiches Kriterium wie das PE-Subsystem: Importgruppe theke).
    // Fehlt WebKitGTK oder die Anzeige → Meldung + Exit 2 (K-083/K-096); sonst ersetzt der Theke-Teil diesen Prozess
    // (gleiche Argumente).
    #[cfg(all(feature = "starter", not(feature = "theke"), target_os = "linux"))]
    if opt.ui.is_none() && fenster_erlaubt && !pizzahost::anzeige::theke_abgeschaltet() && laufen::braucht_theke(&pkarton) {
        return pizzahost::starter::theke_starten(ist_exe.then_some(&pkarton[..]), debug);
    }
    #[cfg(feature = "theke")]
    if opt.ui.is_none() && fenster_erlaubt {
        // K-096 (Nutzerentscheidung): Programm mit Theke, aber kein Fenster möglich (keine Anzeige, WebView2 fehlt)
        // → Abbruch vor dem ersten Wasm-Befehl statt W0100. `PIZZA_THEKE=0` (Tests/CI) bleibt fensterlos (W0100).
        // Programme ohne Theke laufen immer, auch ohne Anzeige.
        if !pizzahost::anzeige::theke_abgeschaltet() && laufen::braucht_theke(&pkarton) {
            if let Err((meldung, detail)) = pizzahost::theke::fenster_moeglich() {
                return pizzahost::anzeige::abbruch(meldung, detail.as_deref(), debug);
            }
        }
        return pizzahost::theke::starte(debug, move |ui| {
            let mut opt = opt;
            let mut senke = senke;
            opt.ui = ui;
            fuehre_aus(&pkarton, &args, opt, &mut senke)
        });
    }
    let mut senke = senke;
    fuehre_aus(&pkarton, &args, opt, &mut senke)
}

fn exe_befehl(args: &[OsString]) -> ExitCode {
    let mut eingabe: Option<&Path> = None;
    let mut ausgabe: Option<PathBuf> = None;
    let mut i = 0;
    while i < args.len() {
        match args[i].to_string_lossy().as_ref() {
            "-o" if i + 1 < args.len() => {
                ausgabe = Some(PathBuf::from(&args[i + 1]));
                i += 1;
            }
            s if eingabe.is_none() && !s.starts_with('-') => eingabe = Some(Path::new(&args[i])),
            s => {
                eprintln!("Unerwartetes Argument: {}\nAufruf: pizza-host exe programm.pkarton -o programm.exe", s);
                return beende(2);
            }
        }
        i += 1;
    }
    let Some(eingabe) = eingabe else {
        eprintln!("Aufruf: pizza-host exe programm.pkarton -o programm.exe");
        return beende(2);
    };
    let ausgabe = ausgabe.unwrap_or_else(|| {
        let mut p = PathBuf::from(eingabe);
        p.set_extension(std::env::consts::EXE_EXTENSION);
        p
    });
    // Unter Linux haben EXEs keine Endung: ohne -o wäre bei `exe spiel` die Ausgabe die Eingabe selbst.
    if karton::dieselbe_datei(eingabe, &ausgabe) {
        eprintln!("Ausgabe und Eingabe sind dieselbe Datei: {} – bitte mit -o einen anderen Namen angeben.", ausgabe.display());
        return beende(2);
    }
    let pkarton = match std::fs::read(eingabe) {
        Ok(b) => b,
        Err(e) => {
            eprintln!("Datei nicht lesbar: {} ({})", eingabe.display(), e);
            return beende(2);
        }
    };
    if let Err(e) = laufen::pruefe(&pkarton) {
        eprintln!("Kein gültiges .pkarton: {}", e);
        return beende(2);
    }
    // PE-Subsystem WINDOWS für Programme mit Fenster (Theke oder Herd).
    match karton::schreibe_exe(&pkarton, laufen::braucht_fenster(&pkarton), &ausgabe) {
        Ok(()) => {
            eprintln!("EXE geschrieben: {}", ausgabe.display());
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("EXE konnte nicht geschrieben werden: {} ({})", ausgabe.display(), e);
            beende(2)
        }
    }
}
