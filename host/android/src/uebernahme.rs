//! Einmalige Übernahme der Daten einer früheren App (K-190): `assets/uebernahme.json` nennt die Quellen, das Ziel ist eine
//! Vorratskammer. Läuft vor dem ersten Befehl des Programms.
//!
//! Gelesen wird in Java (`Uebernahme.java`: SharedPreferences, `localStorage` eines Ursprungs), geschrieben hier – in einem Zug und
//! atomar. Was in der Kammer schon steht, bleibt: Es kommen nur Schlüssel dazu, die sie nicht hat. Ging alles gut, sagt das der Merker
//! `files/uebernommen`; ließ sich eine Quelle nicht lesen, kommt der Rest beim nächsten Start. Die alten Daten bleiben immer liegen.

use std::path::Path;

use pizzahost::herd_fenster::json_feld_text;
use pizzahost::laufen::{vorrat_datei_lesen, vorrat_datei_schreiben};
use serde_json::value::{to_raw_value, RawValue};

/// Neben `files/vorrat`, kommt also nicht in die Sicherung: Ein neues Gerät hat keine alten Daten, dort findet sich einmal nichts.
const MERKER: &str = "uebernommen";

/// `lies(auftrag)` holt die Daten aus Java: erste Zeile Fehler (leer: keiner), danach die gelesenen Einträge als JSON `[["k","v"],…]`.
/// `Err`: Meldung für die Konsole; der nächste Start versucht es wieder.
pub fn uebernimm(auftrag: &str, vorrat: &Path, lies: impl FnOnce(&str) -> Option<String>) -> Result<(), String> {
    let Some(kammer) = json_feld_text(auftrag, "kammer") else { return Ok(()) };
    let kennung = match json_feld_text(auftrag, "namensraum") {
        Some(r) => format!("{}/{}", r, kammer),
        None => kammer,
    };
    let merker = vorrat.with_file_name(MERKER);
    if merker.exists() {
        return Ok(());
    }
    let antwort = lies(auftrag).ok_or("Android hat nicht geantwortet")?;
    let (fehler, neu) = antwort.split_once('\n').unwrap_or((&antwort, "[]"));
    let neu: Vec<(String, String)> = serde_json::from_str(neu).map_err(|e| e.to_string())?;
    if !neu.is_empty() {
        // Eine unlesbare Kammer bleibt wie sonst als `.kaputt` liegen
        let (alt, kaputt) = match vorrat_datei_lesen(vorrat, &kennung) {
            Ok(a) => (a.unwrap_or_else(|| b"[]".to_vec()), false),
            Err(_) => (b"[]".to_vec(), true),
        };
        let mut eintraege: Vec<(String, Box<RawValue>)> = serde_json::from_slice(&alt).map_err(|e| e.to_string())?;
        let vorher = eintraege.len();
        for (k, v) in neu {
            if !eintraege[..vorher].iter().any(|(a, _)| *a == k) {
                eintraege.push((k, to_raw_value(&v).map_err(|e| e.to_string())?));
            }
        }
        if eintraege.len() > vorher {
            let json = serde_json::to_string(&eintraege).map_err(|e| e.to_string())?;
            // Die Kennung besteht nur aus a–z, 0–9, `-` und `/`
            let json = format!("{{\"v\":1,\"name\":\"{}\",\"eintraege\":{}}}", kennung, json);
            vorrat_datei_schreiben(vorrat, &kennung, json.as_bytes(), kaputt).map_err(|e| e.to_string())?;
        }
    }
    if !fehler.is_empty() {
        return Err(fehler.into());
    }
    std::fs::write(&merker, "").map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const AUFTRAG: &str = r#"{"kammer":"altdaten","namensraum":"verzugsrechner","einstellungen":"fall"}"#;

    #[test]
    fn einmal_und_nie_ueber_neues() {
        let o = std::env::temp_dir().join(format!("pizza-uebernahme-{}", std::process::id()));
        let v = o.join("vorrat");
        std::fs::create_dir_all(&v).unwrap();
        let liegt = || vorrat_datei_lesen(&v, "verzugsrechner/altdaten").unwrap().map(|b| String::from_utf8(b).unwrap());
        assert!(uebernimm(AUFTRAG, &v, |_| None).is_err());
        assert!(uebernimm(AUFTRAG, &v, |_| Some("\n[kaputt".into())).is_err());
        assert_eq!(liegt(), None);
        // Eine Quelle fehlt noch: Was da ist, kommt schon. Werte bleiben roher Text, auch wenn sie JSON sind
        let web = "WebView fehlt\n[[\"fall-1\",\"{\\\"betrag\\\":\\\"320.000\\\"}\"],[\"leer\",\"\"]]";
        assert_eq!(uebernimm(AUFTRAG, &v, |_| Some(web.into())), Err("WebView fehlt".into()));
        assert_eq!(liegt().as_deref(), web.split_once('\n').map(|w| w.1));
        // Das Programm hat inzwischen selbst geschrieben (Zahl, bis aufs Zeichen erhalten); der nächste Start holt nur den Rest
        vorrat_datei_schreiben(&v, "verzugsrechner/altdaten", br#"{"v":1,"eintraege":[["fall-1",1.50]]}"#, false).unwrap();
        assert_eq!(uebernimm(AUFTRAG, &v, |_| Some("\n[[\"fall-1\",\"alt\"],[\"chat\",\"ä\"]]".into())), Ok(()));
        assert_eq!(liegt().unwrap(), "[[\"fall-1\",1.50],[\"chat\",\"ä\"]]");
        // danach nie wieder
        assert_eq!(uebernimm(AUFTRAG, &v, |_| panic!("fragt noch einmal")), Ok(()));
        // nichts gefunden: erledigt, und keine leere Kammer
        let v2 = o.join("neu/vorrat");
        std::fs::create_dir_all(&v2).unwrap();
        assert_eq!(uebernimm(AUFTRAG, &v2, |_| Some("\n[]".into())), Ok(()));
        assert!(o.join("neu").join(MERKER).exists() && !v2.join("verzugsrechner").exists());
        std::fs::remove_dir_all(&o).unwrap();
    }
}
