//! Gruppe `link` (HOST-ABI §2, SPEC §11.5, K-205 … K-207): Nativ gibt es keine Adresse – keine Werte, `Link.setze` ändert nichts.

use pizzahost::ereignis::{Ereignis, Senke};
use pizzahost::laufen::{fuehre_aus, Optionen};

#[test]
fn keine_adresse_nichts_wird_gesetzt() {
    // 3 = beide liefern 0
    let m = wat::parse_str(
        r#"(module
  (import "pizza" "link_lies" (func $lies (param i32 i32) (result i32)))
  (import "pizza" "link_setze" (func $setze (param i32 i32) (result i32)))
  (memory (export "memory") 1)
  (data (i32.const 0) "raum=K%C3%A4se")
  (func (export "start") (result i32)
    (select (i32.const 2) (i32.const 3)
      (i32.or (call $lies (i32.const 64) (i32.const 4096)) (call $setze (i32.const 0) (i32.const 14))))))"#,
    )
    .unwrap();
    let mut s = Senke::Sammeln(vec![]);
    assert_eq!(fuehre_aus(&m, &[], Optionen::default(), &mut s), 3);
    let Senke::Sammeln(v) = s else { unreachable!() };
    let [link, Ereignis::Ende { .. }] = &v[..] else { panic!("{} Ereignisse", v.len()) };
    assert_eq!(link.als_json(), r#"{"typ":"link","werte":"raum=K%C3%A4se","ok":false}"#);
}
