//! Vorratskammern der App: `files/vorrat`, gelesen und atomar geschrieben vom Host (`laufen::vorrat_datei_schreiben`, K-081).
//!
//! Android beendet Prozesse jederzeit – auch zwischen dem Schreiben der Temp-Datei und dem Umbenennen. Die Kammer ist dann die
//! alte, aber die Temp-Datei (`<name>.json.<pid>.tmp`) bliebe für immer liegen und käme in die Sicherung.

use std::path::Path;

/// Entfernt liegen gebliebene Temp-Dateien. Nur vor dem Lauf: Ein Prozess ist ein Lauf, danach gehören sie ihm.
pub fn raeume_auf(ordner: &Path) {
    let raeume = std::fs::read_dir(ordner).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_dir());
    for o in std::iter::once(ordner.to_path_buf()).chain(raeume) {
        for e in std::fs::read_dir(o).into_iter().flatten().flatten() {
            let name = e.file_name();
            if name.to_string_lossy().strip_suffix(".tmp").is_some_and(|n| n.contains(".json.") || n.starts_with(".probe.")) {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pizzahost::laufen::{vorrat_datei_lesen, vorrat_datei_schreiben};

    #[test]
    fn nur_temp_dateien_gehen() {
        let o = std::env::temp_dir().join(format!("pizza-vorrat-{}", std::process::id()));
        let kammer = br#"{"v":1,"name":"x","eintraege":[["a",1]]}"#;
        for k in ["spiel", "raum/spiel"] {
            vorrat_datei_schreiben(&o, k, kammer, false).unwrap();
        }
        let reste = [o.join("spiel.json.17.tmp"), o.join("raum/neu.json.4711.tmp"), o.join(".probe.12.tmp")];
        for r in &reste {
            std::fs::write(r, "{\"v\":1,\"na").unwrap();
        }
        raeume_auf(&o);
        assert!(reste.iter().all(|r| !r.exists()));
        for k in ["spiel", "raum/spiel"] {
            assert_eq!(vorrat_datei_lesen(&o, k).unwrap().as_deref(), Some(&br#"[["a",1]]"#[..]));
        }
        // noch keine Kammer: nichts zu tun
        std::fs::remove_dir_all(&o).unwrap();
        raeume_auf(&o);
        assert!(!o.exists());
    }
}
