//! Vorratskammer (K-079–K-081), Saat (K-077), Echtzeit (K-087) und Importprüfung (HOST-ABI §2) –
//! mit handgeschriebenen Modulen (WAT) und als End-to-End-Test der EXE (Spielstand überlebt zwei Läufe).

use std::path::{Path, PathBuf};
use std::process::Stdio;

mod gemeinsam;
use gemeinsam::befehl;

use pizzahost::ereignis::{Ereignis, Senke};
use pizzahost::laufen::{eintraege_roh, fuehre_aus, Optionen};

fn lauf(wat_src: &str, opt: Optionen) -> (i32, Vec<Ereignis>) {
    let wasm = wat::parse_str(wat_src).expect("WAT");
    let mut s = Senke::Sammeln(Vec::new());
    let code = fuehre_aus(&wasm, &[], opt, &mut s);
    match s {
        Senke::Sammeln(v) => (code, v),
        _ => unreachable!(),
    }
}

fn tmp(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("pizza-host-{}-{}", name, std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    d
}

/// Modul mit Vorrat-Importen: `start` fragt die Verfügbarkeit ab (Ausgabe "1"/"0"), liest Kammer „k“ erst mit
/// Puffer 4 (Retry), dann mit 4096, gibt den Inhalt aus und schreibt danach `{"v":1,"name":"k","eintraege":[["a",7]]}`.
const VORRAT_WAT: &str = r#"(module
  (import "pizza" "ausgabe" (func $ausgabe (param i32 i32)))
  (import "pizza" "vorrat_lesen" (func $lesen (param i32 i32 i32 i32) (result i32)))
  (import "pizza" "vorrat_schreiben" (func $schreiben (param i32 i32 i32 i32 i32 i32) (result i32)))
  (memory (export "memory") 1)
  (data (i32.const 0) "k10-")
  (data (i32.const 16) "{\"v\":1,\"name\":\"k\",\"eintraege\":[[\"a\",7]]}")
  (data (i32.const 64) "{\"schluessel\":\"a\",\"wert\":7}")
  (func (export "start") (result i32) (local $n i32)
    ;; Abfrage
    (if (i32.gt_s (call $lesen (i32.const 0) (i32.const 1) (i32.const 0) (i32.const -1)) (i32.const 0))
      (then (call $ausgabe (i32.const 1) (i32.const 1)))
      (else (call $ausgabe (i32.const 2) (i32.const 1))))
    ;; Lesen mit zu kleinem Puffer → benötigte Länge, dann richtig
    (local.set $n (call $lesen (i32.const 0) (i32.const 1) (i32.const 1024) (i32.const 4)))
    (if (i32.lt_s (local.get $n) (i32.const 0))
      (then (call $ausgabe (i32.const 3) (i32.const 1)))
      (else
        (local.set $n (call $lesen (i32.const 0) (i32.const 1) (i32.const 1024) (i32.const 4096)))
        (call $ausgabe (i32.const 1024) (local.get $n))))
    ;; Schreiben: 0 = ok, sonst "-"
    (if (i32.ne (call $schreiben (i32.const 0) (i32.const 1) (i32.const 16) (i32.const 40) (i32.const 64) (i32.const 27)) (i32.const 0))
      (then (call $ausgabe (i32.const 3) (i32.const 1))))
    i32.const 0))"#;

fn ausgaben(e: &[Ereignis]) -> Vec<String> {
    e.iter()
        .filter_map(|x| match x {
            Ereignis::Ausgabe { text, .. } => Some(text.clone()),
            _ => None,
        })
        .collect()
}

#[test]
fn eintraege_aus_gespeicherter_kammer() {
    assert_eq!(eintraege_roh(r#"{"v":1,"name":"x","eintraege":[["a",1e+21],["b","]\"["]]}"#), Some(r#"[["a",1e+21],["b","]\"["]]"#));
    assert_eq!(eintraege_roh(r#" { "name" : "x" , "eintraege" : [ ] } "#), Some("[ ]"));
    assert_eq!(eintraege_roh(r#"{"eintraege":{"a":1}}"#), None);
    assert_eq!(eintraege_roh(r#"{"v":1}"#), None);
    assert_eq!(eintraege_roh("kaputt"), None);
    assert_eq!(eintraege_roh(r#"[["a",1]]"#), Some(r#"[["a",1]]"#));
}

/// Gemeinsame Leseregel (HOST-ABI): dieselben Dateien prüfen bin/pizza.js (tests/run-tests.js) und Playground (ui/test/vorrat.mjs).
#[test]
fn gespeicherte_kammern_lesen_wie_die_cli() {
    let quelle = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/vorrat");
    for art in ["lesbar", "unlesbar"] {
        let mut n = 0;
        for f in std::fs::read_dir(quelle.join(art)).unwrap() {
            let bytes = std::fs::read(f.as_ref().unwrap().path()).unwrap();
            let name = format!("{art}/{}", f.unwrap().file_name().to_string_lossy());
            let ordner = tmp("vorrat-lesen");
            std::fs::create_dir_all(&ordner).unwrap();
            let datei = ordner.join("stand.json");
            std::fs::write(&datei, &bytes).unwrap();
            let (code, e) = lauf(&kennung_wat("stand"), Optionen { vorrat: Some(ordner.clone()), ..Default::default() });
            assert_eq!(code, 0, "{name}");
            assert_eq!(ausgaben(&e)[0] == "-", art == "unlesbar", "{name}: {:?}", ausgaben(&e));
            assert_eq!(std::fs::read_to_string(&datei).unwrap(), r#"{"v":1,"name":"stand","eintraege":[["a",7]]}"#, "{name}");
            // Unlesbares liegt vor dem Überschreiben gesichert daneben.
            let kaputt = ordner.join("stand.json.kaputt");
            assert_eq!(std::fs::read(&kaputt).ok(), (art == "unlesbar").then_some(bytes), "{name}");
            let _ = std::fs::remove_dir_all(&ordner);
            n += 1;
        }
        assert!(n >= 4, "{art}: nur {n} Dateien");
    }
    // Beliebig tief geschachtelt wie JSON.parse (kein Stapelüberlauf).
    let tief = format!(r#"{{"eintraege":[["a",{}{}]]}}"#, "[".repeat(200_000), "]".repeat(200_000));
    assert!(eintraege_roh(&tief).is_some());
}

/// Hinweis zu unlesbaren Kammern, gescheitertes Löschen (Exit 1) und geschlossene/volle Ausgabe – Texte wie bin/pizza.js.
#[test]
fn unlesbar_unloeschbar_und_volle_ausgabe() {
    let dir = tmp("vorrat-hinweise");
    let vorrat = dir.join("vorrat");
    std::fs::create_dir_all(vorrat.join("raum").join("b.json")).unwrap(); // Ordner statt Datei: Löschen scheitert überall
    std::fs::create_dir_all(vorrat.join("a.json")).unwrap();
    std::fs::write(vorrat.join("spielstand.json"), "{").unwrap();
    let karton = dir.join("zaehler.pkarton");
    std::fs::write(&karton, wat::parse_str(ZAEHLER_WAT).unwrap()).unwrap();
    let vorrat_opt = format!("--vorrat={}", vorrat.display());
    let host = |args: &[&str]| {
        let out = befehl(env!("CARGO_BIN_EXE_pizza-host")).args(args).stdin(Stdio::null()).output().unwrap();
        let text = |b: &[u8]| String::from_utf8_lossy(b).replace("\r\n", "\n");
        (out.status.code(), text(&out.stdout), text(&out.stderr))
    };
    assert_eq!(
        host(&[&vorrat_opt, "--saat=1", karton.to_str().unwrap()]),
        (Some(0), "neu\n".into(), "Hinweis: Vorratskammer 'spielstand' ist nicht lesbar und gilt als leer (beim Speichern bleibt die alte Datei als spielstand.json.kaputt erhalten).\n".into())
    );
    assert_eq!(std::fs::read_to_string(vorrat.join("spielstand.json.kaputt")).unwrap(), "{");
    assert_eq!(
        host(&[&vorrat_opt, "--vorrat-loeschen-alle"]),
        (Some(1), String::new(), "Vorrat 'a' konnte nicht gelöscht werden.\nVorrat 'raum/b' konnte nicht gelöscht werden.\n".into())
    );
    assert!(!vorrat.join("spielstand.json").exists() && !vorrat.join("spielstand.json.kaputt").exists());
    #[cfg(target_os = "linux")]
    for opt in ["--hilfe", "--version"] {
        let voll = std::fs::OpenOptions::new().write(true).open("/dev/full").unwrap();
        let st = befehl(env!("CARGO_BIN_EXE_pizza-host")).arg(opt).stdout(voll).status().unwrap();
        assert_eq!(st.code(), Some(0), "{opt} bei nicht beschreibbarer Ausgabe");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn vorrat_ohne_speicher_nur_ereignis() {
    let (code, e) = lauf(VORRAT_WAT, Optionen::default());
    assert_eq!(code, 0);
    assert_eq!(ausgaben(&e), vec!["0", "-"]);
    let json: Vec<String> = e.iter().map(|x| x.als_json()).collect();
    assert!(json.contains(&r#"{"typ":"vorrat","name":"k","schluessel":"a","wert":7}"#.to_string()), "{:?}", json);
}

#[test]
fn vorrat_lesen_retry_und_atomar_schreiben() {
    let ordner = tmp("vorrat-abi");
    // Erster Lauf: keine Kammer → -1; danach gespeichert.
    let (code, e) = lauf(VORRAT_WAT, Optionen { vorrat: Some(ordner.clone()), ..Default::default() });
    assert_eq!(code, 0);
    assert_eq!(ausgaben(&e), vec!["1", "-"]);
    let datei = ordner.join("k.json");
    assert_eq!(std::fs::read_to_string(&datei).unwrap(), r#"{"v":1,"name":"k","eintraege":[["a",7]]}"#);
    // Keine Temp-Dateien übrig.
    assert_eq!(std::fs::read_dir(&ordner).unwrap().count(), 1);
    // Zweiter Lauf: Einträge kommen roh zurück (Retry über zu kleinen Puffer).
    let (_, e) = lauf(VORRAT_WAT, Optionen { vorrat: Some(ordner.clone()), ..Default::default() });
    assert_eq!(ausgaben(&e), vec!["1", r#"[["a",7]]"#]);
    // Speicherort nicht beschreibbar (Ordner ist eine Datei) → Abfrage 0, danach wie ohne Speicherung (HOST-ABI): nur Ereignis, 0.
    let (_, e) = lauf(VORRAT_WAT, Optionen { vorrat: Some(datei.clone()), ..Default::default() });
    assert_eq!(ausgaben(&e), vec!["0", "-"]);
    // Speichern schlägt erst später fehl (Raum-Ordner ist eine Datei) → lesen -1, schreiben < 0.
    std::fs::write(ordner.join("raum"), "").unwrap();
    let (_, e) = lauf(&kennung_wat("raum/k"), Optionen { vorrat: Some(ordner.clone()), ..Default::default() });
    assert_eq!(ausgaben(&e), vec!["-", "-"]);
    let _ = std::fs::remove_dir_all(&ordner);
}

const SAAT_ECHTZEIT_WAT: &str = r#"(module
  (import "pizza" "ausgabe" (func $ausgabe (param i32 i32)))
  (import "pizza" "echtzeit_ms" (func $echt (result f64)))
  (memory (export "memory") 1)
  (global $saat (mut f64) (f64.const 42))
  (data (i32.const 0) "ja")
  (func (export "saat_setzen") (param f64) local.get 0 global.set $saat)
  (func (export "start") (result i32)
    (if (f64.eq (global.get $saat) (f64.const 7)) (then (call $ausgabe (i32.const 0) (i32.const 2))))
    (if (f64.eq (call $echt) (f64.const 1235)) (then (call $ausgabe (i32.const 0) (i32.const 2))))
    i32.const 0))"#;

#[test]
fn saat_und_echtzeit() {
    let (code, e) = lauf(SAAT_ECHTZEIT_WAT, Optionen { saat: Some(7.0), echtzeit: Some(1234.5), ..Default::default() });
    assert_eq!(code, 0);
    assert_eq!(ausgaben(&e), vec!["ja", "ja"]);
    // Ohne Optionen: Modul-Standard 42, Systemzeit.
    let (_, e) = lauf(SAAT_ECHTZEIT_WAT, Optionen::default());
    assert!(ausgaben(&e).is_empty());
}

const ZONE_WAT: &str = r#"(module
  (import "pizza" "ausgabe" (func $ausgabe (param i32 i32)))
  (import "pizza" "zone_ms" (func $zone (result f64)))
  (memory (export "memory") 1)
  (data (i32.const 0) "fest" "null" "minuten")
  (func (export "start") (result i32)
    (if (f64.eq (call $zone) (f64.const -18000000)) (then (call $ausgabe (i32.const 0) (i32.const 4))))
    (if (f64.eq (call $zone) (f64.const 0)) (then (call $ausgabe (i32.const 4) (i32.const 4))))
    ;; ganze Minuten (auch bei der Systemzeitzone)
    (if (f64.eq (f64.nearest (f64.div (call $zone) (f64.const 60000))) (f64.div (call $zone) (f64.const 60000)))
      (then (call $ausgabe (i32.const 8) (i32.const 7))))
    i32.const 0))"#;

#[test]
fn zone_fest_null_und_system() {
    // K-154: --zone fest (gerundet) · feste Wanduhr ohne --zone → 0 · sonst Systemzeitzone (ganze Minuten)
    let (code, e) = lauf(ZONE_WAT, Optionen { zone: Some(-18000000.4), echtzeit: Some(1.0), ..Default::default() });
    assert_eq!(code, 0);
    assert_eq!(ausgaben(&e), vec!["fest", "minuten"]);
    let (_, e) = lauf(ZONE_WAT, Optionen { echtzeit: Some(1.0), ..Default::default() });
    assert_eq!(ausgaben(&e), vec!["null", "minuten"]);
    let (_, e) = lauf(ZONE_WAT, Optionen::default());
    assert!(ausgaben(&e).contains(&"minuten".to_string()));
    let m = pizzahost::ortszeit::ortsversatz_minuten();
    assert!((-14 * 60..=14 * 60).contains(&m), "Versatz {m} min außerhalb von ±14 h");
}

#[test]
fn unbekannter_import_ist_ladefehler() {
    let wat = r#"(module
  (import "pizza" "ausgabe" (func (param i32 i32)))
  (import "pizza" "zauber_wirken" (func))
  (memory (export "memory") 1)
  (func (export "start") (result i32) i32.const 0))"#;
    let (code, e) = lauf(wat, Optionen::default());
    assert_eq!(code, 2);
    assert_eq!(
        e,
        vec![
            Ereignis::Fehler {
                code: "HOST".into(),
                art: "intern".into(),
                text: "PizzaFehler HOST: Dieses Programm braucht die Funktion 'pizza.zauber_wirken' (Gruppe zauber), die dieser Host nicht kennt – bitte pizza-host aktualisieren.".into(),
                datei: None,
                zeile: None,
                spalte: None,
                detail: None,
            },
            Ereignis::Ende { exit_code: 2, schritte: 0.0, zeit_ms: 0.0 },
        ]
    );
}

/// Zähler-Programm: liest Kammer „spielstand“ (Inhalt wird ausgegeben, sonst "neu") und speichert einen festen Stand.
const ZAEHLER_WAT: &str = r#"(module
  (import "pizza" "ausgabe" (func $ausgabe (param i32 i32)))
  (import "pizza" "vorrat_lesen" (func $lesen (param i32 i32 i32 i32) (result i32)))
  (import "pizza" "vorrat_schreiben" (func $schreiben (param i32 i32 i32 i32 i32 i32) (result i32)))
  (memory (export "memory") 1)
  (data (i32.const 0) "spielstandneu")
  (data (i32.const 16) "{\"v\":1,\"name\":\"spielstand\",\"eintraege\":[[\"pizzen\",42]]}")
  (data (i32.const 128) "{\"schluessel\":\"pizzen\",\"wert\":42}")
  (func (export "abi_version") (result i32) i32.const 2)
  (func (export "saat_setzen") (param f64))
  (func (export "start") (result i32) (local $n i32)
    (drop (call $lesen (i32.const 0) (i32.const 10) (i32.const 0) (i32.const -1)))
    (local.set $n (call $lesen (i32.const 0) (i32.const 10) (i32.const 1024) (i32.const 4096)))
    (if (i32.lt_s (local.get $n) (i32.const 0))
      (then (call $ausgabe (i32.const 10) (i32.const 3)))
      (else (call $ausgabe (i32.const 1024) (local.get $n))))
    (drop (call $schreiben (i32.const 0) (i32.const 10) (i32.const 16) (i32.const 55) (i32.const 128) (i32.const 33)))
    i32.const 0))"#;

#[test]
fn spielstand_ueberlebt_zwei_exe_laeufe() {
    let dir = tmp("vorrat-exe");
    std::fs::create_dir_all(&dir).unwrap();
    let karton = dir.join("zaehler.pkarton");
    std::fs::write(&karton, wat::parse_str(ZAEHLER_WAT).unwrap()).unwrap();
    let exe = dir.join(format!("zaehler{}", std::env::consts::EXE_SUFFIX));
    let st = befehl(env!("CARGO_BIN_EXE_pizza-host")).arg("exe").arg(&karton).arg("-o").arg(&exe).status().unwrap();
    assert!(st.success());
    let vorrat = dir.join("vorrat");
    let vorrat_opt = format!("--vorrat={}", vorrat.display());
    let lauf = |args: &[&str]| {
        let out = befehl(&exe).args(args).stdin(Stdio::null()).output().unwrap();
        (
            out.status.code(),
            String::from_utf8_lossy(&out.stdout).replace("\r\n", "\n"),
            String::from_utf8_lossy(&out.stderr).replace("\r\n", "\n"),
        )
    };

    // 1. Lauf: kein Stand; ohne --saat erscheint „Saat: N“ (echte Saat) auf stderr.
    let (code, out, err) = lauf(&[&vorrat_opt]);
    assert_eq!((code, out.as_str()), (Some(0), "neu\n"));
    assert!(err.starts_with("Saat: ") && err.trim_end()["Saat: ".len()..].parse::<u32>().is_ok(), "{:?}", err);
    assert_eq!(
        std::fs::read_to_string(vorrat.join("spielstand.json")).unwrap(),
        r#"{"v":1,"name":"spielstand","eintraege":[["pizzen",42]]}"#
    );
    // 2. Lauf: der Stand ist wieder da; mit --saat keine Saat-Zeile.
    let (code, out, err) = lauf(&[&vorrat_opt, "--saat=7"]);
    assert_eq!(code, Some(0));
    assert_eq!(out, "[[\"pizzen\",42]]
");
    assert_eq!(err, "");
    // Löschen mit den CLI-Texten (K-088), danach fängt das Programm neu an.
    let (code, out, _) = lauf(&[&vorrat_opt, "--vorrat-loeschen", "spielstand"]);
    assert_eq!((code, out.as_str()), (Some(0), "Vorrat 'spielstand' gelöscht.
"));
    let (code, out, _) = lauf(&[&vorrat_opt, "--vorrat-loeschen", "spielstand"]);
    assert_eq!((code, out.as_str()), (Some(0), "Vorrat 'spielstand' gibt es nicht.
"));
    let (code, _, err) = lauf(&[&vorrat_opt, "--vorrat-loeschen=Spielstand"]);
    assert_eq!(code, Some(2));
    assert_eq!(err, "Ungültiger Kammername 'Spielstand' (erlaubt: a–z, 0–9, '-', 1–40 Zeichen, mit Namensraum 'raum/name').
");
    let (code, _, err) = lauf(&[&vorrat_opt, "--vorrat-loeschen", "../x"]);
    assert_eq!(code, Some(2));
    assert_eq!(err, "Ungültiger Kammername '../x' (erlaubt: a–z, 0–9, '-', 1–40 Zeichen, mit Namensraum 'raum/name').
");
    let (code, out, _) = lauf(&[&vorrat_opt, "--kein-vorrat", "--saat=1"]);
    assert_eq!((code, out.as_str()), (Some(0), "neu
"));
    assert!(!vorrat.join("spielstand.json").exists());
    let (code, out, _) = lauf(&[&vorrat_opt, "--saat=1"]);
    assert_eq!((code, out.as_str()), (Some(0), "neu
"));
    // K-106: Kammern mit Namensraum liegen in `<ordner>/<raum>/<name>.json`; Löschen mit Kennung `raum/name`.
    let raum = vorrat.join("spiel");
    std::fs::create_dir_all(&raum).unwrap();
    std::fs::write(raum.join("stand.json"), r#"{"v":1,"name":"spiel/stand","eintraege":[]}"#).unwrap();
    std::fs::write(raum.join("zweiter.json"), r#"{"v":1,"name":"spiel/zweiter","eintraege":[]}"#).unwrap();
    let (code, out, _) = lauf(&[&vorrat_opt, "--vorrat-loeschen", "spiel/stand"]);
    assert_eq!((code, out.as_str()), (Some(0), "Vorrat 'spiel/stand' gelöscht.
"));
    assert!(!raum.join("stand.json").exists() && raum.join("zweiter.json").exists());
    let (code, out, _) = lauf(&[&vorrat_opt, "--vorrat-loeschen=spiel/stand"]);
    assert_eq!((code, out.as_str()), (Some(0), "Vorrat 'spiel/stand' gibt es nicht.
"));
    // -alle: auch Raum-Ordner (eine Ebene tief), leer gewordene Raum-Ordner verschwinden; Fremdes bleibt.
    let fremd = vorrat.join("Fremd");
    std::fs::create_dir_all(&fremd).unwrap();
    std::fs::write(fremd.join("x.json"), "{}").unwrap();
    std::fs::write(vorrat.join("notiz.txt"), "bleibt").unwrap();
    let (code, out, _) = lauf(&[&vorrat_opt, "--vorrat-loeschen-alle"]);
    assert_eq!((code, out.as_str()), (Some(0), "Alle Vorräte gelöscht.
"));
    assert!(!vorrat.join("spielstand.json").exists());
    assert!(!raum.exists(), "Raum-Ordner spiel/ sollte entfernt sein");
    assert!(fremd.join("x.json").exists() && vorrat.join("notiz.txt").exists());
    let _ = std::fs::remove_dir_all(&dir);
}

/// K-106: Kennung `name` / `raum/name`, beide Teile `[a-z0-9-]{1,40}` – alles andere ist ungültig (kein Pfad-Traversal).
#[test]
fn kennung_pruefen() {
    use pizzahost::laufen::{vorrat_kennung, vorrat_pfad};
    let lang = "a".repeat(40);
    let zu_lang = "a".repeat(41);
    assert_eq!(vorrat_kennung("a"), Some((None, "a")));
    assert_eq!(vorrat_kennung("pizza-imperium/spielstand"), Some((Some("pizza-imperium"), "spielstand")));
    assert_eq!(vorrat_kennung("a-1/b2"), Some((Some("a-1"), "b2")));
    assert_eq!(vorrat_kennung(&lang), Some((None, lang.as_str())));
    assert_eq!(vorrat_kennung(&format!("{lang}/{lang}")), Some((Some(lang.as_str()), lang.as_str())));
    for k in [
        "", "/", "../x", "a/../b", "a//b", "/a", "a/", "a/b/c", "A", "Spielstand", "a/B", "a.json", "a\\b", "a b", "ä",
        "a/..", "..", ".", "a/.", zu_lang.as_str(), &format!("{zu_lang}/a"), &format!("a/{zu_lang}"),
    ] {
        assert_eq!(vorrat_kennung(k), None, "{:?} müsste ungültig sein", k);
        assert_eq!(vorrat_pfad(Path::new("v"), k), None, "{:?} darf keinen Pfad ergeben", k);
    }
    assert_eq!(vorrat_pfad(Path::new("v"), "k"), Some(PathBuf::from("v").join("k.json")));
    assert_eq!(vorrat_pfad(Path::new("v"), "spiel/stand"), Some(PathBuf::from("v").join("spiel").join("stand.json")));
}

/// Wie `VORRAT_WAT`, aber mit der Kennung an Offset 0 / Länge `$nn` (Daten ab 256), damit verschiedene Kennungen
/// durchgespielt werden können.
fn kennung_wat(kennung: &str) -> String {
    let json = format!(r#"{{"v":1,"name":"{kennung}","eintraege":[["a",7]]}}"#);
    let json_wat = json.replace('"', "\\\"");
    format!(
        r#"(module
  (import "pizza" "ausgabe" (func $ausgabe (param i32 i32)))
  (import "pizza" "vorrat_lesen" (func $lesen (param i32 i32 i32 i32) (result i32)))
  (import "pizza" "vorrat_schreiben" (func $schreiben (param i32 i32 i32 i32 i32 i32) (result i32)))
  (memory (export "memory") 1)
  (data (i32.const 0) "{kennung}")
  (data (i32.const 128) "-")
  (data (i32.const 256) "{json_wat}")
  (data (i32.const 1024) "{{\"schluessel\":\"a\",\"wert\":7}}")
  (func (export "start") (result i32) (local $n i32)
    (local.set $n (call $lesen (i32.const 0) (i32.const {nn}) (i32.const 2048) (i32.const 4096)))
    (if (i32.lt_s (local.get $n) (i32.const 0))
      (then (call $ausgabe (i32.const 128) (i32.const 1)))
      (else (call $ausgabe (i32.const 2048) (local.get $n))))
    (if (i32.ne (call $schreiben (i32.const 0) (i32.const {nn}) (i32.const 256) (i32.const {jn}) (i32.const 1024) (i32.const 27)) (i32.const 0))
      (then (call $ausgabe (i32.const 128) (i32.const 1))))
    i32.const 0))"#,
        nn = kennung.len(),
        jn = json.len(),
    )
}

#[test]
fn vorrat_mit_namensraum_liegt_im_raum_ordner() {
    let ordner = tmp("vorrat-raum");
    let wat = kennung_wat("spiel/stand");
    let (code, e) = lauf(&wat, Optionen { vorrat: Some(ordner.clone()), ..Default::default() });
    assert_eq!(code, 0);
    assert_eq!(ausgaben(&e), vec!["-"]);
    let json: Vec<String> = e.iter().map(|x| x.als_json()).collect();
    assert!(json.contains(&r#"{"typ":"vorrat","name":"spiel/stand","schluessel":"a","wert":7}"#.to_string()), "{:?}", json);
    let raum = ordner.join("spiel");
    assert_eq!(std::fs::read_to_string(raum.join("stand.json")).unwrap(), r#"{"v":1,"name":"spiel/stand","eintraege":[["a",7]]}"#);
    // Temp-Datei lag im Raum-Ordner und ist weg; im Wurzelordner nur der Raum-Ordner.
    assert_eq!(std::fs::read_dir(&raum).unwrap().count(), 1);
    assert_eq!(std::fs::read_dir(&ordner).unwrap().count(), 1);
    // Zweiter Lauf liest den Stand zurück.
    let (_, e) = lauf(&wat, Optionen { vorrat: Some(ordner.clone()), ..Default::default() });
    assert_eq!(ausgaben(&e), vec![r#"[["a",7]]"#]);
    // Gleicher Name ohne Namensraum ist eine andere Kammer (leer).
    let (_, e) = lauf(&kennung_wat("stand"), Optionen { vorrat: Some(ordner.clone()), ..Default::default() });
    assert_eq!(ausgaben(&e), vec!["-"]);
    assert!(ordner.join("stand.json").exists());
    let _ = std::fs::remove_dir_all(&ordner);
}

#[test]
fn ungueltige_kennung_kein_traversal() {
    let wurzel = tmp("vorrat-traversal");
    let ordner = wurzel.join("vorrat");
    std::fs::create_dir_all(&ordner).unwrap();
    for k in ["../x", "a/../b", "a//b", "/a", "a/", "Stand", "a/b/c"] {
        let (code, e) = lauf(&kennung_wat(k), Optionen { vorrat: Some(ordner.clone()), ..Default::default() });
        assert_eq!(code, 0, "{k}");
        // lesen -1 → "-", schreiben -1 → "-"; Ereignis `vorrat` wird trotzdem emittiert.
        assert_eq!(ausgaben(&e), vec!["-", "-"], "{k}");
        let json: Vec<String> = e.iter().map(|x| x.als_json()).collect();
        assert!(json.iter().any(|z| z.starts_with(r#"{"typ":"vorrat","name":"#)), "{k}: {:?}", json);
    }
    // Nichts geschrieben – weder im Vorratsordner noch darüber.
    assert_eq!(std::fs::read_dir(&ordner).unwrap().count(), 0);
    assert_eq!(std::fs::read_dir(&wurzel).unwrap().count(), 1);
    // Ohne Speicherort (--kein-vorrat) bleibt eine ungültige Kennung folgenlos: lesen -1, schreiben 0 (W0101-Verhalten).
    let (_, e) = lauf(&kennung_wat("../x"), Optionen::default());
    assert_eq!(ausgaben(&e), vec!["-"]);
    let _ = std::fs::remove_dir_all(&wurzel);
}
