//! Java- und Rust-Seite der Grenze passen zusammen. Beides fiele sonst erst auf dem Gerät auf (`UnsatisfiedLinkError`,
//! Nachrichten an die falsche Stelle).

use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

fn dateien(ordner: &str, endung: &str) -> Vec<(String, String)> {
    fs::read_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join(ordner))
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|e| e == endung))
        .map(|p| (p.file_stem().unwrap().to_string_lossy().into_owned(), fs::read_to_string(&p).unwrap()))
        .collect()
}

#[test]
fn jede_native_methode_hat_ihren_eingang() {
    let mut java = BTreeSet::new();
    for (klasse, text) in dateien("java/pizza/huelle", "java") {
        for zeile in text.lines().filter(|z| z.contains(" native ") && z.contains('(')) {
            let name = zeile.split('(').next().unwrap().rsplit(' ').next().unwrap();
            assert!(java.insert(format!("Java_pizza_huelle_{}_{}", klasse, name)), "{} doppelt: JNI bräuchte lange Namen", name);
        }
    }
    let mut rust = BTreeSet::new();
    for (_, text) in dateien("src", "rs") {
        for zeile in text.lines().filter(|z| z.contains("extern \"system\" fn Java_")) {
            rust.insert(zeile.split("fn ").nth(1).unwrap().split('(').next().unwrap().to_string());
        }
    }
    assert!(java.len() > 10);
    assert_eq!(java, rust);
}

#[test]
fn nachrichtenarten_haben_dieselben_zahlen() {
    use pizza_host::post::art;
    let java = dateien("java/pizza/huelle", "java").into_iter().find(|(n, _)| n == "Nachricht").unwrap().1;
    let zahlen: Vec<(String, i32)> = java
        .lines()
        .filter_map(|z| z.trim().strip_prefix("static final int ")?.strip_suffix(';')?.split_once(" = "))
        .map(|(n, z)| (n.to_string(), z.parse().unwrap()))
        .collect();
    let rust = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/post.rs")).unwrap();
    let soll: Vec<(String, i32)> = rust
        .lines()
        .filter_map(|z| z.trim().strip_prefix("pub const ")?.strip_suffix(';')?.split_once(": i32 = "))
        .map(|(n, z)| (n.to_string(), z.parse().unwrap()))
        .collect();
    assert!(soll.contains(&("THEKE".into(), art::THEKE)));
    assert_eq!(zahlen, soll);
}

/// `konsole::stueck` in Rust, dieselben Namen und Zahlen in `Textblock.java` und `Konsole.java`.
#[test]
fn stuecke_der_konsole_haben_dieselben_zahlen() {
    let rust = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/konsole.rs")).unwrap();
    let modul = rust.split("pub mod stueck {").nth(1).unwrap().split("\n}").next().unwrap();
    let soll: BTreeSet<(String, i32)> = modul
        .lines()
        .filter_map(|z| z.trim().strip_prefix("pub const ")?.strip_suffix(';')?.split_once(": i32 = "))
        .map(|(n, z)| (n.to_string(), z.parse().unwrap()))
        .collect();
    let mut ist = BTreeSet::new();
    for (_, text) in dateien("java/pizza/huelle", "java").into_iter().filter(|(n, _)| n == "Textblock" || n == "Konsole") {
        for zeile in text.lines().filter_map(|z| z.trim().trim_start_matches("private ").strip_prefix("static final int ")?.strip_suffix(';')) {
            for (name, zahl) in zeile.split(", ").filter_map(|t| t.split_once(" = ")) {
                if soll.iter().any(|(n, _)| n == name) {
                    ist.insert((name.to_string(), zahl.parse().unwrap()));
                }
            }
        }
    }
    assert!(soll.len() > 10);
    assert_eq!(ist, soll);
}

#[test]
fn theke_farbe_hinter_den_leisten_ist_die_der_seite() {
    let hier = Path::new(env!("CARGO_MANIFEST_DIR"));
    let css = fs::read_to_string(hier.join("../../site/js/theke/theke.css")).unwrap();
    // Die Nacht-Stimmung (K-208) wählt das Programm, nicht das System – sie steht zwischen den dunklen Blöcken und zählt hier nicht
    let (vor, rest) = css.split_once(".theke[data-stimmung=\"nacht\"] {").unwrap();
    let css = [vor, rest.split_once('}').unwrap().1].concat();
    let grund: Vec<&str> = css.lines().filter_map(|z| z.trim().strip_prefix("--theke-grund: ")).map(|z| z.trim_end_matches(';')).collect();
    let xml = |ordner: &str| fs::read_to_string(hier.join("res").join(ordner).join("farben.xml")).unwrap();
    // hell; dunkel ausdrücklich; dunkel nach dem System
    for (farbe, ordner) in grund.iter().zip(["values", "values-night", "values-night"]) {
        assert!(xml(ordner).contains(&format!("<color name=\"theke\">{}</color>", farbe)), "{} {}", ordner, farbe);
    }
    assert_eq!(grund.len(), 3);
}
