//! Kommandozeile von `pizza-host`: Optionswerte und Dateien wie `bin/pizza.js` (K-082), Argumente ohne gültiges UTF-8,
//! verlorene Ausgabe, `exe` mit gleicher Ein- und Ausgabe.

use std::path::{Path, PathBuf};
use std::process::{Output, Stdio};

mod gemeinsam;
use gemeinsam::befehl;

/// Gibt die Argumente und danach eine Eingabezeile aus.
const WAT: &str = r#"(module
  (import "pizza" "ausgabe" (func $ausgabe (param i32 i32)))
  (import "pizza" "eingabe" (func $eingabe (param i32 i32 i32 i32 i32) (result i32)))
  (memory (export "memory") 1)
  (func (export "abi_version") (result i32) i32.const 2)
  (func (export "arg_puffer") (param i32) (result i32) i32.const 1024)
  (func (export "arg_fertig") (param i32) (call $ausgabe (i32.const 1024) (local.get 0)))
  (func (export "start") (result i32) (local $n i32)
    (local.set $n (call $eingabe (i32.const 0) (i32.const 0) (i32.const 0) (i32.const 2048) (i32.const 512)))
    (if (i32.ge_s (local.get $n) (i32.const 0)) (then (call $ausgabe (i32.const 2048) (local.get $n))))
    (i32.const 0)))"#;

fn ordner(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("pizza-host-kz-{}-{}", name, std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

fn karton(dir: &Path, name: &str) -> PathBuf {
    let p = dir.join(name);
    std::fs::write(&p, wat::parse_str(WAT).unwrap()).unwrap();
    p
}

fn text(b: &[u8]) -> String {
    String::from_utf8_lossy(b).replace("\r\n", "\n")
}

fn host(args: &[&str]) -> Output {
    befehl(env!("CARGO_BIN_EXE_pizza-host")).args(["--saat=1", "--kein-vorrat"]).args(args).stdin(Stdio::null()).output().unwrap()
}

#[test]
fn exe_ueberschreibt_nie_die_eingabe() {
    let dir = ordner("exe");
    let k = karton(&dir, "spiel");
    let vorher = std::fs::read(&k).unwrap();
    let exe = |args: &[&Path]| {
        let mut c = befehl(env!("CARGO_BIN_EXE_pizza-host"));
        c.arg("exe").arg(&k);
        for a in args {
            c.arg("-o").arg(a);
        }
        c.output().unwrap()
    };
    let mut laeufe = vec![exe(&[&k]), exe(&[&dir.join(".").join("spiel")])];
    if !cfg!(windows) {
        laeufe.push(exe(&[])); // ohne Endung: Ausgabe = Eingabe
    }
    for out in laeufe {
        assert_eq!(out.status.code(), Some(2));
        assert!(text(&out.stderr).starts_with("Ausgabe und Eingabe sind dieselbe Datei: "), "{}", text(&out.stderr));
        assert_eq!(std::fs::read(&k).unwrap(), vorher);
    }
    // Ein vorhandenes anderes Ziel wird ersetzt, ohne Reste daneben.
    let ziel = dir.join(format!("fertig{}", std::env::consts::EXE_SUFFIX));
    std::fs::write(&ziel, "alt").unwrap();
    assert!(exe(&[&ziel]).status.success());
    assert_eq!(text(&befehl(&ziel).args(["--saat=1", "--kein-vorrat", "x"]).stdin(Stdio::null()).output().unwrap().stdout), "x\n");
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 2, "Temp-Datei übrig");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn optionswerte_wie_die_cli() {
    let dir = ordner("werte");
    let k = karton(&dir, "a.pkarton");
    let k = k.to_str().unwrap();
    for falsch in ["--schritte=abc", "--schritte=1_000", "--schritte=", "--schritte=NaN", "--schritte=inf"] {
        let out = host(&[falsch, k]);
        assert_eq!((out.status.code(), text(&out.stderr)), (Some(2), format!("Ungültiges Schrittlimit: {}\n", falsch)));
    }
    for gut in ["--schritte=1e3", "--schritte=0x10", "--schritte=Infinity"] {
        assert_eq!(host(&[gut, k]).status.code(), Some(0), "{}", gut);
    }
    // --eingabe mit Latin-1: Ersatzzeichen wie bei stdin und in der CLI
    let lat = dir.join("lat.txt");
    std::fs::write(&lat, b"gr\xfcn\nb\n").unwrap();
    let out = host(&["--eingabe", lat.to_str().unwrap(), k]);
    assert_eq!((out.status.code(), text(&out.stdout)), (Some(0), "gr\u{fffd}n\n".to_string()));
    // leeres --vorrat= → Standardordner, nicht der aktuelle Ordner
    let kammer = dir.join("pizza").join("vorrat").join("stand.json");
    std::fs::create_dir_all(kammer.parent().unwrap()).unwrap();
    std::fs::write(&kammer, "{}").unwrap();
    let out = befehl(env!("CARGO_BIN_EXE_pizza-host"))
        .args(["--vorrat=", "--vorrat-loeschen", "stand"])
        .env("XDG_DATA_HOME", &dir)
        .env("APPDATA", &dir)
        .current_dir(&dir)
        .output()
        .unwrap();
    assert_eq!(text(&out.stdout), "Vorrat 'stand' gelöscht.\n");
    assert!(!kammer.exists());
    let _ = std::fs::remove_dir_all(&dir);
}

#[cfg(target_os = "linux")]
#[test]
fn argumente_ohne_gueltiges_utf8() {
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;
    let dir = ordner("latin1");
    let ue = OsStr::from_bytes(b"f\xfc");
    let k = dir.join(ue);
    std::fs::write(&k, wat::parse_str(WAT).unwrap()).unwrap();
    let out = befehl(env!("CARGO_BIN_EXE_pizza-host")).args(["--saat=1", "--kein-vorrat"]).arg(&k).arg(ue).stdin(Stdio::null()).output().unwrap();
    assert_eq!((out.status.code(), text(&out.stdout)), (Some(0), "f\u{fffd}\n".to_string()), "{}", text(&out.stderr));
    // Pfad in einer Option und Einbetten: die Bytes des Namens bleiben unverändert
    let mut option = std::ffi::OsString::from("--eingabe=");
    option.push(dir.join(OsStr::from_bytes(b"\xe4.txt")));
    std::fs::write(dir.join(OsStr::from_bytes(b"\xe4.txt")), "zeile\n").unwrap();
    let exe = dir.join(OsStr::from_bytes(b"spiel\xdf"));
    assert!(befehl(env!("CARGO_BIN_EXE_pizza-host")).arg("exe").arg(&k).arg("-o").arg(&exe).status().unwrap().success());
    let out = befehl(&exe).args(["--saat=1", "--kein-vorrat"]).arg(&option).arg(ue).stdin(Stdio::null()).output().unwrap();
    assert_eq!((out.status.code(), text(&out.stdout)), (Some(0), "f\u{fffd}\nzeile\n".to_string()), "{}", text(&out.stderr));
    let _ = std::fs::remove_dir_all(&dir);
}

#[cfg(target_os = "linux")]
#[test]
fn verlorene_ausgabe_ist_kein_erfolg() {
    let dir = ordner("voll");
    let k = karton(&dir, "a.pkarton");
    for args in [vec![k.to_str().unwrap(), "x"], vec!["--ereignisse-json", k.to_str().unwrap()], vec!["--version"]] {
        let voll = std::fs::OpenOptions::new().write(true).open("/dev/full").unwrap();
        let out = befehl(env!("CARGO_BIN_EXE_pizza-host"))
            .args(["--saat=1", "--kein-vorrat"])
            .args(&args)
            .stdin(Stdio::null())
            .stdout(voll)
            .stderr(Stdio::piped())
            .spawn()
            .unwrap()
            .wait_with_output()
            .unwrap();
        let err = text(&out.stderr);
        assert_eq!(out.status.code(), Some(1), "{:?}: {}", args, err);
        assert!(err.starts_with("Ausgabe konnte nicht geschrieben werden: ") && err.lines().count() == 1, "{}", err);
    }
    // geschlossene Pipe (`… | head`): stilles Ende wie bisher
    for args in [vec![k.to_str().unwrap(), "x"], vec!["--hilfe"]] {
        let (lesen, schreiben) = std::io::pipe().unwrap();
        drop(lesen);
        let out = befehl(env!("CARGO_BIN_EXE_pizza-host"))
            .args(["--saat=1", "--kein-vorrat"])
            .args(&args)
            .stdin(Stdio::null())
            .stdout(schreiben)
            .stderr(Stdio::piped())
            .spawn()
            .unwrap()
            .wait_with_output()
            .unwrap();
        assert_eq!((out.status.code(), text(&out.stderr)), (Some(0), String::new()), "{:?}", args);
    }
    let _ = std::fs::remove_dir_all(&dir);
}

/// K-191: Der aufgezeichnete Lauf wiederholt sich ohne Eingabe und ohne Argumente; eine Abweichung fällt auf.
#[test]
fn aufzeichnen_und_abspielen() {
    use std::io::Write;
    let dir = ordner("fahrt");
    let k = karton(&dir, "p.pkarton");
    let fahrt = dir.join("fahrt");
    let mit = |option: &str| format!("--{}={}", option, fahrt.display());
    let mut kind = befehl(env!("CARGO_BIN_EXE_pizza-host"))
        .args(["--saat=7", "--kein-vorrat", &mit("aufzeichnung")])
        .arg(&k)
        .arg("Öl")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    kind.stdin.take().unwrap().write_all("käse\n".as_bytes()).unwrap();
    let echt = kind.wait_with_output().unwrap();
    assert_eq!((echt.status.code(), text(&echt.stdout).as_str()), (Some(0), "Öl\nkäse\n"), "{}", text(&echt.stderr));

    let spiele = || befehl(env!("CARGO_BIN_EXE_pizza-host")).args(["--kein-vorrat", &mit("abspielen")]).arg(&k).stdin(Stdio::null()).output().unwrap();
    let noch = spiele();
    assert_eq!((noch.status.code(), text(&noch.stdout).as_str()), (Some(0), "Öl\nkäse\n"), "{}", text(&noch.stderr));

    let stand = std::fs::read_to_string(&fahrt).unwrap();
    std::fs::write(&fahrt, stand.replace("käse", "kohl")).unwrap();
    let anders = spiele();
    assert_ne!(anders.status.code(), Some(0), "{}", text(&anders.stderr));

    std::fs::write(&fahrt, "Unsinn").unwrap();
    let kaputt = spiele();
    assert_eq!(kaputt.status.code(), Some(2));
    assert!(text(&kaputt.stderr).starts_with("Aufzeichnung nicht lesbar: "), "{}", text(&kaputt.stderr));
    let _ = std::fs::remove_dir_all(&dir);
}
