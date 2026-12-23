//! Klang: Wiedergabe anlegen und anhalten.
//!
//! Der Mischer ist der des Hosts (`host/src/wiedergabe.rs`); die Geräteausgabe gehört dort in `mod geraet` für
//! `target_os = "android"` (`pub fn spiele(w: &Wiedergabe, halt: &AtomicBool) -> Result<(), String>`: Blöcke mit
//! `w.block(&mut puf)` holen, 48 kHz stereo `f32`). Angehalten wird über [`Wiedergabe::pausiere`] aus `Lauf::sichtbar`.

use std::sync::Arc;

use pizzahost::wiedergabe::Wiedergabe;

/// Wiedergabe für ein Programm mit Importgruppe `klang`.
pub fn anlegen() -> Arc<Wiedergabe> {
    Wiedergabe::geraet()
}
