//! Gruppe `zwischenablage` (HOST-ABI §2, SPEC §11.3, K-187): Rückruf der Hülle, Ablehnung, Größenlimit und Ereignis.
//! **Nie die Zwischenablage des Nutzers:** die Läufe hier haben einen eigenen Rückruf oder keinen.

use std::sync::{Arc, Mutex};

use pizzahost::ereignis::{Ereignis, Senke};
use pizzahost::laufen::{fuehre_aus, Optionen};
use pizzahost::zwischenablage::{Ablage, MAX};

/// Legt `laenge` Bytes ab Adresse 0 ab und endet mit dem Ergebnis (1 = kopiert).
fn modul(laenge: usize) -> Vec<u8> {
    wat::parse_str(format!(
        r#"(module
  (import "pizza" "zwischenablage_lege" (func $lege (param i32 i32) (result i32)))
  (memory (export "memory") 8)
  (data (i32.const 0) "Gr\c3\bc\c3\9fe\n\"2\"\00")
  (func (export "start") (result i32) (call $lege (i32.const 0) (i32.const {laenge}))))"#
    ))
    .unwrap()
}

fn lauf(laenge: usize, zwischenablage: Option<Ablage>) -> (i32, String, bool) {
    let mut s = Senke::Sammeln(vec![]);
    let code = fuehre_aus(&modul(laenge), &[], Optionen { zwischenablage, ..Default::default() }, &mut s);
    let Senke::Sammeln(v) = s else { unreachable!() };
    let [Ereignis::Zwischenablage { text, ok }, Ereignis::Ende { .. }] = &v[..] else { panic!("{} Ereignisse", v.len()) };
    (code, text.clone(), *ok)
}

#[test]
fn rueckruf_bekommt_den_text_und_entscheidet() {
    let gelegt = Arc::new(Mutex::new(Vec::new()));
    for antwort in [true, false] {
        let g = gelegt.clone();
        let ablage = Ablage::neu(move |t| {
            g.lock().unwrap().push(t.to_string());
            antwort
        });
        assert_eq!(lauf(11, Some(ablage)), (antwort as i32, "Grüße\n\"2\"".into(), antwort));
    }
    assert_eq!(*gelegt.lock().unwrap(), ["Grüße\n\"2\"", "Grüße\n\"2\""]);
    assert_eq!(lauf(11, None), (0, "Grüße\n\"2\"".into(), false), "ohne Rückruf");
}

#[test]
fn ueber_256_kib_wird_der_rueckruf_nicht_gerufen() {
    let rufe = Arc::new(Mutex::new(0));
    for (laenge, ok) in [(MAX, true), (MAX + 1, false)] {
        let r = rufe.clone();
        let (code, text, war) = lauf(laenge, Some(Ablage::neu(move |_| { *r.lock().unwrap() += 1; true })));
        assert_eq!((code, text.len(), war), (ok as i32, laenge, ok));
    }
    assert_eq!(*rufe.lock().unwrap(), 1);
}

#[test]
fn ereignis_als_json() {
    let e = Ereignis::Zwischenablage { text: "ä\n\"".into(), ok: true };
    assert_eq!(e.als_json(), r#"{"typ":"zwischenablage","text":"ä\n\"","ok":true}"#);
}
