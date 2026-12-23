//! Klang: Wiedergabe anlegen, Tonfokus.
//!
//! Mischer und Ausgabegerät (AAudio) sind Teile des Hosts (`host/src/wiedergabe.rs`, `wiedergabe/aaudio.rs`). Angehalten wird
//! über [`Wiedergabe::pausiere`] aus `Lauf::sichtbar` und `Lauf::fertig`.
//!
//! **Tonfokus:** Ab dem ersten Klang bis zum Programmende ([`Lauf::ton`]) bittet `Klang.java` Android darum, solange die App zu
//! sehen ist – andere Musik hält dann an und geht danach weiter. Nimmt ihn eine andere App (Anruf, Musik), wird der Ton still
//! oder leise; das Programm und seine Spuren laufen weiter.

use std::sync::Arc;

use pizzahost::wiedergabe::Wiedergabe;

use crate::lauf::Lauf;

/// Wiedergabe für ein Programm mit Importgruppe `klang`.
pub fn anlegen(l: &Arc<Lauf>) -> Arc<Wiedergabe> {
    let w = Wiedergabe::geraet();
    // schwach: der Lauf hält die Wiedergabe
    let l = Arc::downgrade(l);
    w.bei_start(move || {
        if let Some(l) = l.upgrade() {
            l.ton();
        }
    });
    w
}

/// Pegel zur Stufe des Tonfokus (`Klang.java`: STUMM, LEISE, VOLL).
pub fn pegel(stufe: i32) -> f32 {
    match stufe {
        0 => 0.0,
        1 => 0.2,
        _ => 1.0,
    }
}

#[cfg(target_os = "android")]
mod eingaenge {
    use jni_sys::{jclass, jint, JNIEnv};

    use crate::jni::grenze;
    use crate::lauf::lauf;

    /// `static native void fokus(int stufe)`
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Klang_fokus(_env: *mut JNIEnv, _k: jclass, stufe: jint) {
        grenze(|| {
            if let Some(l) = lauf() {
                l.fokus(super::pegel(stufe));
            }
        })
    }
}
