//! Zwischenablage – nur schreiben (SPEC §11.4, K-187): `Zwischenablage.lege(text)`. Grenze (256 KiB), Ereignis und Kopieren macht
//! der Host (HOST-ABI §2, Gruppe `zwischenablage`); hier nur Textform, Hauptküchen-Regel (S4) und Aufruf.

use crate::klassen::Ben;
use crate::namen::*;
use crate::ops::*;
use crate::text::*;
use crate::wert::*;
use crate::sig;
use crate::std_m::arg;

#[link(wasm_import_module = "pizza")]
extern "C" { fn zwischenablage_lege(p: *const u8, n: usize) -> i32; }

pub const T_ZWISCHENABLAGE: &str = "Die Zwischenablage gibt es nur in der Hauptküche.";

/// globaler Name `Zwischenablage` (der Aufrufer prüft eigene Klassen vorher – sie haben Vorrang)
pub fn modul_wert(id: u32) -> Option<W> {
    static mut WERT: W = KARTON;
    if !ist_modul(id) { return None; }
    unsafe {
        if WERT == KARTON { WERT = neu_w(Ref { art: A_MODUL, id }); }
        Some(WERT)
    }
}
fn ist_modul(m: u32) -> bool { bytes(name_text(m)) == b"Zwischenablage" }
pub fn modul_hat(m: u32, id: u32) -> bool { id == N_LEGE && ist_modul(m) }

pub fn lege(pos: &[W], ben: &Ben) -> W {
    if crate::kueche::nur_hauptkueche(T_ZWISCHENABLAGE) { return KARTON; }
    let t = arg(pos, ben, 0, N_TEXT);
    let t = if t == UNDEF { neu_str("") } else { text(t) };
    if sig() { return KARTON; }
    let b = bytes(t);
    bool_w(unsafe { zwischenablage_lege(b.as_ptr(), b.len()) } == 1)
}
