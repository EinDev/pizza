//! Link – App-Links mit Werten (SPEC §11.5, K-205 … K-207): `Link.werte()`, `Link.wert(schlüssel, ersatz)`, `Link.mit(werte)`,
//! `Link.setze(werte)`. Basis und Werte liest die Laufzeit einmal vom Host (HOST-ABI §2, Gruppe `link`); Prüfung und Kodierung wie
//! in site/js/pizza/std/link.js.

use crate::karte::{karte, neu_karte};
use crate::klassen::Ben;
use crate::namen::*;
use crate::ops::*;
use crate::sig;
use crate::std_m::arg;
use crate::text::*;
use crate::vorrat::{j_lies, J};
use crate::wert::*;
use alloc::vec::Vec;

#[link(wasm_import_module = "pizza")]
extern "C" {
    fn link_lies(p: *mut u8, kap: i32) -> i32;
    fn link_setze(p: *const u8, n: usize) -> i32;
}

const T_LINK: &str = "Link gibt es nur in der Hauptküche.";
const WERT_MAX: usize = 500;
const WERTE_MAX: usize = 8192;

/// Werte der Adresse (Speisekarte Text → Text, nie herausgegeben), UNDEF = noch nicht gelesen; Basis = Text oder KARTON
static mut STAND: W = UNDEF;
static mut BASIS: W = KARTON;

/// globaler Name `Link` (der Aufrufer prüft eigene Klassen vorher – sie haben Vorrang)
pub fn modul_wert(id: u32) -> Option<W> {
    static mut WERT: W = KARTON;
    if !ist_modul(id) { return None; }
    unsafe {
        if WERT == KARTON { WERT = neu_w(Ref { art: A_MODUL, id }); }
        Some(WERT)
    }
}
fn ist_modul(m: u32) -> bool { bytes(name_text(m)) == b"Link" }
fn ist_mit(id: u32) -> bool { bytes(name_text(id)) == b"mit" }
pub fn modul_hat(m: u32, id: u32) -> bool { ist_modul(m) && (matches!(id, N_WERTE | N_WERT | N_SETZE) || ist_mit(id)) }

fn stand() -> W {
    unsafe {
        if STAND == UNDEF {
            STAND = neu_karte();
            let _frei = crate::freigeben();
            let mut puf: Vec<u8> = alloc::vec![0u8; 4096];
            loop {
                let n = link_lies(puf.as_mut_ptr(), puf.len() as i32);
                if n <= 0 { break; }
                let n = n as usize;
                if n > puf.len() { puf = alloc::vec![0u8; n]; continue; }
                if let Some(J::Obj(o)) = j_lies(&puf[..n]) {
                    for (k, x) in o {
                        match x {
                            J::Str(b) if k == "basis" && !b.is_empty() => BASIS = neu_str(&b),
                            J::Arr(paare) if k == "werte" => for p in paare {
                                if let J::Arr(p) = p {
                                    if let (Some(J::Str(k)), Some(J::Str(w))) = (p.get(0), p.get(1)) { crate::karte::lege(karte(STAND), neu_str(k), neu_str(w)); }
                                }
                            },
                            _ => {}
                        }
                    }
                }
                break;
            }
        }
        STAND
    }
}

fn schluessel_pruefen(k: W) -> bool {
    if ist_text(k) { return true; }
    let mut t = Tb::neu();
    t.s("Schlüssel eines Links müssen Texte sein, nicht ");
    darstellung(if k == UNDEF { KARTON } else { k }, &mut t);
    if sig() { return false; }
    t.s(".");
    wirf_tb(K_TYP, &t);
    false
}
fn schluessel_ok(b: &[u8]) -> bool {
    !b.is_empty() && b.len() <= 32 && b[0].is_ascii_lowercase() && b.iter().all(|&c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
}

/// Speisekarte → geprüfte Werte in einer eigenen Karte; karton lässt den Schlüssel weg. None = geworfen
fn werte_aus(v: W, wo: &str) -> Option<W> {
    let r = neu_karte();
    if v == UNDEF { return Some(r); }
    if art(v) != A_KARTE {
        let mut t = Tb::neu();
        t.s("Link.").s(wo).s("() braucht eine Speisekarte, nicht ");
        darstellung(v, &mut t);
        if sig() { return None; }
        t.s(".");
        wirf_tb(K_TYP, &t);
        return None;
    }
    let (schl, werte) = (crate::karte::schluessel(karte(v)), crate::karte::werte(karte(v)));
    for (&k, &w) in schl.iter().zip(werte.iter()) {
        if !schluessel_pruefen(k) { return None; }
        let b = bytes(k);
        if !schluessel_ok(b) {
            let mut t = Tb::neu();
            t.s("Ungültiger Link-Schlüssel '").t(k).s("' (erlaubt: a–z, 0–9, '-', 1–32 Zeichen, am Anfang a–z).");
            wirf_tb(K_LAUFZEIT, &t);
            return None;
        }
        if b == b"app" || b == b"h" {
            let mut t = Tb::neu();
            t.s("Der Link-Schlüssel '").t(k).s("' ist vergeben.");
            wirf_tb(K_LAUFZEIT, &t);
            return None;
        }
        if w == KARTON || w == UNDEF { continue; }
        let x = text(w);
        if sig() { return None; }
        if zeichen_anzahl(x) > WERT_MAX {
            let mut t = Tb::neu();
            t.s("Der Link-Wert für '").t(k).s("' ist zu lang (höchstens 500 Zeichen).");
            wirf_tb(K_LAUFZEIT, &t);
            return None;
        }
        crate::karte::lege(karte(r), k, x);
    }
    let _frei = crate::freigeben();
    if link_text(r).0.len() > WERTE_MAX {
        wirf_ananas(K_LAUFZEIT, "Der Link ist zu lang (höchstens 8192 Zeichen für alle Werte).");
        return None;
    }
    Some(r)
}

/// `raum=ABCD&name=K%C3%A4se` – kodiert ist alles außer A–Z a–z 0–9 - _ . ~
fn link_text(m: W) -> Tb {
    let hex = b"0123456789ABCDEF";
    let mut t = Tb::neu();
    let m = karte(m);
    for i in 0..m.k.len() {
        if i > 0 { t.s("&"); }
        t.t(m.k[i]).s("=");
        for &b in bytes(m.v[i]) {
            if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') { t.b(&[b]); }
            else { t.b(&[b'%', hex[(b >> 4) as usize], hex[(b & 15) as usize]]); }
        }
    }
    t
}

pub fn modul_methode(id: u32, pos: &[W], ben: &Ben) -> W {
    if crate::kueche::nur_hauptkueche(T_LINK) { return KARTON; }
    match id {
        N_WERTE => {
            let (r, m) = (neu_karte(), karte(stand()));
            for i in 0..m.k.len() { crate::karte::lege(karte(r), m.k[i], m.v[i]); }
            r
        }
        N_WERT => {
            let k = arg(pos, ben, 0, N_SCHLUESSEL);
            if !schluessel_pruefen(k) { return KARTON; }
            if let Some(w) = crate::karte::hole_text(karte(stand()), bytes(k)) { return w; }
            let e = arg(pos, ben, 1, N_ERSATZ);
            if e == UNDEF { KARTON } else { e }
        }
        N_SETZE => {
            let Some(neu) = werte_aus(arg(pos, ben, 0, N_WERTE), "setze") else { return KARTON };
            let _frei = crate::freigeben();
            let t = link_text(neu);
            // dieselben Werte noch einmal: nichts
            if t.0 != link_text(stand()).0 && unsafe { link_setze(t.0.as_ptr(), t.0.len()) } == 1 { unsafe { STAND = neu; } }
            KARTON
        }
        _ => {
            let Some(neu) = werte_aus(arg(pos, ben, 0, N_WERTE), "mit") else { return KARTON };
            stand();
            let basis = unsafe { BASIS };
            if basis == KARTON { return KARTON; }
            let _frei = crate::freigeben();
            let t = link_text(neu);
            let mut a = Tb::neu();
            a.t(basis);
            if !t.0.is_empty() { a.s("&").b(&t.0); }
            a.fertig()
        }
    }
}
