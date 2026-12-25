//! pizzaiolo-Laufzeit: Werte, Texte, Standardbibliothek, Objektmodell, Ofen/Teig/Lieferung, Theke, Vorrat.
//! Wird vom Compiler mit dem Programmcode zu EINEM Wasm-Modul gelinkt (HOST-ABI.md).
#![no_std]
#![allow(static_mut_refs, clippy::missing_safety_doc, dead_code)]
extern crate alloc;

pub mod zahl;
pub mod namen;
pub mod wert;
pub mod text;
pub mod ops;
pub mod klassen;
pub mod std_m;
pub mod pf;
pub mod sort;
pub mod start;
pub mod programm;
pub mod karte;
pub mod theke;
pub mod vorrat;
pub mod kehren;
pub mod muell;
pub mod kueche;
pub mod herd;
pub mod klang;
pub mod kiste;
pub mod json;
pub mod stammtisch;
pub mod zwischenablage;
pub mod link;

use core::panic::PanicInfo;
use wert::*;

#[panic_handler]
fn panik_handler(_: &PanicInfo) -> ! { core::arch::wasm32::unreachable() }

// ---------------------------------------------------------------- Host-Imports
#[link(wasm_import_module = "pizza")]
extern "C" {
    fn ausgabe(p: *const u8, n: usize);
    fn fehlerausgabe(p: *const u8, n: usize);
    // HOST-ABI v2 (K-141): datei_ptr/datei_len vor zeile; datei_len 0 = null
    fn warnung(cp: *const u8, cn: usize, tp: *const u8, tn: usize, dp: *const u8, dn: usize, z: i32, s: i32);
    fn fehler(art: i32, cp: *const u8, cn: usize, tp: *const u8, tn: usize, dp: *const u8, dn: usize, z: i32, s: i32);
    fn panik(p: *const u8, n: usize);
    fn schreibe(p: *const u8, n: usize);
    fn leeren();
    fn eingabe(art: i32, pp: *const u8, pn: i32, bp: *mut u8, kap: i32) -> i32;
}

#[link(wasm_import_module = "pizza")]
extern "C" { fn echtzeit_ms() -> f64; fn zone_ms() -> f64; }
pub fn host_echtzeit() -> f64 { unsafe { echtzeit_ms() } }
/// K-154: Versatz Ortszeit − UTC in ms (Host: optionen.zone, bei fester Wanduhr 0, sonst System).
pub fn host_zone() -> f64 { unsafe { zone_ms() } }
// In einer Küche (Küchenbrigade, SPEC §17.6 D4) gehen Ereignisse in den Küchenpuffer statt an den Host.
pub fn host_ausgabe(b: &[u8]) { if in_kueche() { kueche::ereignis(kueche::EV_AUSGABE, b); return; } unsafe { ausgabe(b.as_ptr(), b.len()) } }
pub fn host_fehlerausgabe(b: &[u8]) { if in_kueche() { kueche::ereignis(kueche::EV_FEHLERAUSGABE, b); return; } unsafe { fehlerausgabe(b.as_ptr(), b.len()) } }
pub fn host_schreibe(b: &[u8]) { if in_kueche() { kueche::ereignis(kueche::EV_SCHREIBE, b); return; } unsafe { schreibe(b.as_ptr(), b.len()) } }
pub fn host_leeren() { if in_kueche() { kueche::ereignis(kueche::EV_LEEREN, &[]); return; } unsafe { leeren() } }
/// Warnung an den Host; `d` = Datei-Index der Position (SPEC §2.6: `datei` = Pfad bei Mehrdatei-Programmen, sonst null).
/// Fehler nennen die Datei nur mit bekannter Zeile (wie der Interpreter), Warnungen immer.
pub fn host_warnung(code: &[u8], t: &[u8], d: i32, z: i32, s: i32) {
    if in_kueche() { kueche::ereignis_warnung(code, t, d, z, s); return; }
    let dt = start::datei_immer(d);
    unsafe { warnung(code.as_ptr(), code.len(), t.as_ptr(), t.len(), dt.as_ptr(), dt.len(), z, s) }
}
pub fn host_fehler(art: i32, code: &[u8], t: &[u8], d: i32, z: i32, s: i32) {
    let dt = start::datei_pfad(d, z);
    unsafe { fehler(art, code.as_ptr(), code.len(), t.as_ptr(), t.len(), dt.as_ptr(), dt.len(), z, s) }
}
pub fn host_panik(t: &[u8]) { unsafe { panik(t.as_ptr(), t.len()) } }
pub fn host_eingabe(art: i32, prompt: Option<&[u8]>, puf: &mut [u8]) -> i32 {
    unsafe {
        match prompt {
            Some(p) => eingabe(art, p.as_ptr(), p.len() as i32, puf.as_mut_ptr(), puf.len() as i32),
            None => eingabe(art, core::ptr::null(), -1, puf.as_mut_ptr(), puf.len() as i32),
        }
    }
}

// ---------------------------------------------------------------- Zustand (vom Programmcode direkt adressiert)
#[repr(C)]
pub struct Zustand {
    pub schritte: f64,  // 0
    pub grenze: f64,    // 8
    pub offset: f64,    // 16
    pub rueck: u64,     // 24
    pub sig: i32,       // 32  0 keins, 1 Ananas, 2 Budget, 3 reserviert (ehemals PizzaFehler, K-105), 4 Limit, 5 Panik
    pub pos: i32,       // 36  aktuelle Position (Index in Positionstabelle)
    pub tiefe: i32,     // 40
    pub argtop: u32,    // 44  Argumentstapel-Spitze
    pub limit: f64,     // 48
    pub gefroren: u32,  // 56  Küchenbrigade: Obergrenze des Hauptküchen-Heaps (frozen_top); 0 = Hauptküche
    pub _r: u32,        // 60
}

#[no_mangle]
pub static mut ZUSTAND: Zustand = Zustand { schritte: 0.0, grenze: 5e6, offset: 0.0, rueck: KARTON, sig: 0, pos: 0, tiefe: 0, argtop: 0, limit: 5e6, gefroren: 0, _r: 0 };

#[inline(always)]
pub fn z() -> &'static mut Zustand { unsafe { &mut ZUSTAND } }
#[inline(always)]
pub fn sig() -> bool { unsafe { ZUSTAND.sig != 0 } }
/// Läuft gerade ein Stück einer Küchenbrigade (SPEC §17)?
#[inline(always)]
pub fn in_kueche() -> bool { unsafe { ZUSTAND.gefroren != 0 } }
/// Gehört das Heap-Objekt an `adr` der Hauptküche (beim Anschnitt schon vorhanden, SPEC §17.3 S1)? Außerhalb einer Küche nie.
#[inline(always)]
pub fn gefroren(adr: u32) -> bool { unsafe { adr < ZUSTAND.gefroren } }
#[inline(always)]
pub fn gefroren_w(w: W) -> bool { ist_ptr(w) && gefroren(p(w)) }

// ---------------------------------------------------------------- Speicher (Bump-Allocator mit Obergrenze)
extern "C" { static __heap_base: u8; }

/// Vom Linker per Datensegment gesetzt: Beginn des Heaps (nach den Programmdaten).
#[no_mangle]
pub static mut HEAP_START: u32 = 0;
pub(crate) static mut HEAP_TOP: u32 = 0;
pub(crate) static mut HEAP_ENDE: u32 = 0;
pub(crate) static mut SPEICHER_LIMIT: u32 = 1024 << 20;
pub(crate) static mut VOLL_MELDEN: bool = false;
/// Ab so vielen belegten Bytes wird „voll“ gemeldet: anfangs das Limit, nach jeder Meldung eine Stufe höher – sonst käme
/// die gefangene Ananas bei der nächsten Allokation gleich wieder (es wird nie Speicher frei, K-089).
pub(crate) static mut MELDE_AB: u32 = 1024 << 20;
/// Beginn der veränderlichen statischen Daten der Laufzeit (.data/.bss bis `__heap_base`); vom Linker per Datensegment
/// gesetzt (laufzeit/baue.js ermittelt ihn). Küchenbrigade: dieser Bereich wird beim Anschnitt gesichert und vor jedem Stück
/// zurückgeschrieben (THREADS.md §4.4 Punkt 6).
#[no_mangle]
pub static mut STATISCH_START: u32 = 0;
const RESERVE: u32 = 64 << 20;
const MELDE_STUFE: u32 = 16 << 20;
/// Letztes Stück der Reserve: große Allokationen (`speicher_passt`) dürfen es nicht antasten, damit für die Ananas selbst
/// und kleine Folgearbeiten immer Platz bleibt.
const NOTRESERVE: u32 = 8 << 20;

fn heap_init() {
    unsafe {
        if HEAP_TOP == 0 {
            let basis = core::ptr::addr_of!(__heap_base) as u32;
            let s = if HEAP_START > basis { HEAP_START } else { basis };
            HEAP_START = (s + 15) & !15;
            HEAP_TOP = HEAP_START;
            HEAP_ENDE = (core::arch::wasm32::memory_size(0) as u32) << 16;
        }
    }
}

/// Ende des Schattenstapels: Er liegt unter den statischen Daten (wasm-ld legt ihn zuerst, Größe in .cargo/config.toml)
pub(crate) const STAPEL_ENDE: u32 = 1 << 20;
pub(crate) fn halde_basis() -> u32 { core::ptr::addr_of!(__heap_base) as u32 }
pub(crate) fn freilisten_leeren() { unsafe { FREILISTE = [0; KLASSEN_N]; } }
/// Nach dem Aufräumen: Die Meldung „voll“ gilt wieder ab dem Limit, wenn darunter Platz geworden ist
pub(crate) fn wieder_platz() { unsafe { if HEAP_TOP - HEAP_START < SPEICHER_LIMIT { VOLL_MELDEN = false; MELDE_AB = SPEICHER_LIMIT; } } }
/// Block an der Spitze der Halde (für `muell`)
pub(crate) unsafe fn halde_oben(g: u32) -> u32 { alloc_oben(g, 8) as u32 }

pub fn alloc_roh(groesse: u32, ausr: u32) -> *mut u8 { alloc_art(groesse, ausr, false) }
/// wie `alloc_roh`, für Blöcke ohne Zeiger (Textbytes)
pub fn alloc_blatt(groesse: u32) -> *mut u8 { alloc_art(groesse, 8, true) }
#[inline]
fn alloc_art(groesse: u32, ausr: u32, blatt: bool) -> *mut u8 {
    unsafe {
        if muell::AB != 0 && !in_kueche() {
            // Größere Ausrichtung kommt praktisch nicht vor (nur der Argumentstapel vor dem Start): innerhalb des Blocks ausrichten
            if ausr > 8 { return ((muell::hole(groesse.saturating_add(ausr), blatt) as u32 + ausr - 1) & !(ausr - 1)) as *mut u8; }
            return muell::hole(groesse, blatt);
        }
        alloc_oben(groesse, ausr)
    }
}
fn alloc_oben(groesse: u32, ausr: u32) -> *mut u8 {
    unsafe {
        heap_init();
        let a = if ausr < 8 { 8 } else { ausr };
        let p = (HEAP_TOP + a - 1) & !(a - 1);
        let neu = p.checked_add(groesse).unwrap_or(u32::MAX);
        let benutzt = neu - HEAP_START;
        if benutzt > SPEICHER_LIMIT.saturating_add(RESERVE) { core::arch::wasm32::unreachable(); }
        if benutzt > MELDE_AB { VOLL_MELDEN = true; }
        if neu > HEAP_ENDE {
            let fehlt = neu - HEAP_ENDE;
            let seiten = (fehlt + 0xFFFF) >> 16;
            let seiten = if seiten < 16 { 16 } else { seiten };
            if core::arch::wasm32::memory_grow(0, seiten as usize) == usize::MAX { core::arch::wasm32::unreachable(); }
            HEAP_ENDE += seiten << 16;
        }
        HEAP_TOP = neu;
        p as *mut u8
    }
}

/// Passt eine Allokation von `groesse` Bytes noch unter die harte Grenze (Limit + Reserve)? Große Einzelallokationen
/// (z. B. Textverkettung) prüfen das vorher und werfen sonst die Kühlschrank-Ananas, statt in `alloc_roh` zu trappen.
/// Gibt der Host den Speicher nicht her (`memory.grow` scheitert, z. B. unter Speicherdruck vieler paralleler Läufe),
/// ist der Kühlschrank ebenfalls voll: der Speicher wird hier schon beschafft, damit `alloc_roh` danach nicht trappt
/// („Interner Fehler im Ofen“ statt fangbarer Kühlschrank-Ananas, wackliger Fall `kuehlschrank-voll-text` unter Last).
pub fn speicher_passt(groesse: u32) -> bool {
    unsafe {
        heap_init();
        let benutzt = (HEAP_TOP - HEAP_START) as u64 + groesse as u64 + 16;
        if benutzt > SPEICHER_LIMIT as u64 + (RESERVE - NOTRESERVE) as u64 { return false; }
        let neu = HEAP_TOP as u64 + groesse as u64 + 16;
        if neu > HEAP_ENDE as u64 {
            let seiten = ((neu - HEAP_ENDE as u64 + 0xFFFF) >> 16).max(16) as u32;
            if core::arch::wasm32::memory_grow(0, seiten as usize) == usize::MAX { return false; }
            HEAP_ENDE += seiten << 16;
        }
        true
    }
}

/// Vor großen Einzelallokationen (`groesse` in Bytes, u64 gegen Überlauf): passt sie nicht, wird die Kühlschrank-Ananas
/// geworfen und `false` geliefert (K-089). Kleine Allokationen trägt die Reserve.
pub fn platz(groesse: u64) -> bool {
    if groesse < 1 << 20 { return true; }
    if groesse <= i32::MAX as u64 && speicher_passt(groesse as u32) { return true; }
    kuehlschrank_voll();
    false
}
pub fn kuehlschrank_voll() {
    ops::wirf_ananas(namen::K_LAUFZEIT, "Der Kühlschrank ist voll (Speicherlimit erreicht).");
    // erst danach: auch das Anlegen der Ananas selbst kann über der Schwelle liegen
    unsafe {
        if VOLL_MELDEN {
            VOLL_MELDEN = false;
            MELDE_AB = (HEAP_TOP - HEAP_START).max(MELDE_AB).saturating_add(MELDE_STUFE)
                .min(SPEICHER_LIMIT.saturating_add(RESERVE - NOTRESERVE));
        }
    }
}

/// Prüft, ob das Speicherlimit überschritten wurde, und wirft dann die Kühlschrank-Ananas.
pub fn speicher_pruefen() {
    unsafe {
        if VOLL_MELDEN && ZUSTAND.sig == 0 { kuehlschrank_voll(); }
    }
}

// ---------------------------------------------------------------- Freilisten für Zwischenablagen der Laufzeit
// Programmwerte gibt niemand frei (kein GC, WASM.md §2). Die Laufzeit selbst legt aber je Ereignis, Takt oder Speichern
// Vektoren und Texte an, die danach niemand mehr braucht (Ereignis-JSON, Bildnachricht, Kniff-Plan, Kammer-JSON …). In
// Abschnitten mit `freigeben()` wandern solche Blöcke beim Drop in Freilisten nach Größenklasse und werden wiederverwendet.
// Außerhalb bleibt `dealloc` wirkungslos: dort kann noch ein `'static`-Verweis auf den alten Block zeigen (z. B. auf ein Blech,
// das ein Rückruf vergrößert). Programmcode läuft deshalb immer ohne Freigabe (`ohne_freigabe`, klassen.rs).
// Küchenbrigade: Stücke benutzen die Listen nie – ihre Blöcke gehören der Hauptküche und lägen unter der Grenze.
const KLASSEN_N: usize = 8 + 25 * 8;
static mut FREILISTE: [u32; KLASSEN_N] = [0; KLASSEN_N];
static mut FREIGABE: bool = false;

/// Größenklasse: (Index, aufgerundete Größe). Bis 64 Bytes in Achterschritten, darüber acht Stufen je Zweierpotenz.
fn groessenklasse(n: u32) -> (usize, u32) {
    if n <= 64 { let k = if n == 0 { 1 } else { (n + 7) >> 3 }; return (k as usize - 1, k << 3); }
    let stufe = 28 - (n - 1).leading_zeros(); // 2^(stufe+3) < n ≤ 2^(stufe+4), Schrittweite 2^stufe
    let r = ((n - 1) >> stufe) + 1;           // 9 … 16
    match r.checked_shl(stufe) { Some(g) if stufe < 28 => (8 + (stufe as usize - 3) * 8 + r as usize - 9, g), _ => (KLASSEN_N, n) }
}

/// Freigabe bis zum Drop an- bzw. abgeschaltet (verschachtelbar)
pub struct Freigabe(bool);
impl Drop for Freigabe { fn drop(&mut self) { unsafe { FREIGABE = self.0; } } }
/// Ab hier gehören freigegebene Blöcke der Laufzeit in die Freilisten. Als erste Variable des Abschnitts anlegen (fällt zuletzt).
#[must_use]
pub fn freigeben() -> Freigabe { unsafe { let f = Freigabe(FREIGABE); FREIGABE = true; f } }
/// Für die Dauer eines Rückrufs in Programmcode
#[must_use]
#[inline(always)]
pub fn ohne_freigabe() -> Freigabe { unsafe { let f = Freigabe(FREIGABE); FREIGABE = false; f } }

struct Zuteiler;
unsafe impl core::alloc::GlobalAlloc for Zuteiler {
    unsafe fn alloc(&self, l: core::alloc::Layout) -> *mut u8 {
        let (k, g) = groessenklasse(l.size() as u32);
        if k < KLASSEN_N && l.align() <= 8 && !in_kueche() {
            let p = FREILISTE[k];
            if p != 0 { FREILISTE[k] = *(p as *const u32); muell::umwidmen(p, l.align() == 1); return p as *mut u8; }
        }
        alloc_art(g, l.align() as u32, l.align() == 1)
    }
    unsafe fn dealloc(&self, p: *mut u8, l: core::alloc::Layout) {
        if in_kueche() || l.align() > 8 { return; }
        let (k, g) = groessenklasse(l.size() as u32);
        let in_liste = FREIGABE && k < KLASSEN_N;
        if muell::gib_ab(p as u32, g, in_liste) && in_liste { *(p as *mut u32) = FREILISTE[k]; FREILISTE[k] = p as u32; }
    }
    unsafe fn realloc(&self, p: *mut u8, l: core::alloc::Layout, neu: usize) -> *mut u8 {
        // gleiche Klasse: der Block ist schon groß genug
        if groessenklasse(neu as u32).1 == groessenklasse(l.size() as u32).1 { return p; }
        let q = self.alloc(core::alloc::Layout::from_size_align_unchecked(neu, l.align()));
        core::ptr::copy_nonoverlapping(p, q, if neu < l.size() { neu } else { l.size() });
        self.dealloc(p, l);
        q
    }
}
#[global_allocator]
static ALLOC: Zuteiler = Zuteiler;

// ---------------------------------------------------------------- Argumentstapel
pub const ARGSTAPEL_GROESSE: u32 = 1 << 20;
static mut ARGSTAPEL: u32 = 0;
static mut ARGSTAPEL_ENDE: u32 = 0;

pub fn argstapel_init() {
    unsafe {
        if ARGSTAPEL == 0 {
            ARGSTAPEL = alloc_roh(ARGSTAPEL_GROESSE, 16) as u32;
            ARGSTAPEL_ENDE = ARGSTAPEL + ARGSTAPEL_GROESSE;
            ZUSTAND.argtop = ARGSTAPEL;
        }
    }
}

/// Reserviert n Werte auf dem Argumentstapel (vom Programmcode für Aufrufe genutzt).
#[no_mangle]
pub extern "C" fn rt_args(n: u32) -> u32 {
    unsafe {
        let p = ZUSTAND.argtop;
        let neu = p + n * 8;
        if neu > ARGSTAPEL_ENDE { core::arch::wasm32::unreachable(); }
        ZUSTAND.argtop = neu;
        p
    }
}

pub fn args_von(p: u32, n: u32) -> &'static [W] {
    unsafe { core::slice::from_raw_parts(p as *const W, n as usize) }
}

/// Unbenutzter Teil des Argumentstapels: (Spitze, Ende)
pub(crate) fn argstapel_frei() -> (u32, u32) { unsafe { (ZUSTAND.argtop, ARGSTAPEL_ENDE) } }

/// Legt Werte auf den Argumentstapel (für Rückrufe aus der Laufzeit).
pub fn args_push(w: &[W]) -> u32 {
    let p = rt_args(w.len() as u32);
    unsafe { core::ptr::copy_nonoverlapping(w.as_ptr(), p as *mut W, w.len()); }
    p
}
pub fn args_pop(p: u32) { unsafe { ZUSTAND.argtop = p; } }

// ---------------------------------------------------------------- ABI-Exports
#[no_mangle]
pub extern "C" fn abi_version() -> i32 { 2 }

#[no_mangle]
pub extern "C" fn limit_setzen(n: f64) {
    let l = if n > 0.0 { n } else { 5e6 };
    z().limit = l;
    z().grenze = l;
}

#[no_mangle]
pub extern "C" fn speicher_limit_setzen(mib: i32) {
    unsafe { if mib > 0 && mib <= 3072 { SPEICHER_LIMIT = (mib as u32) << 20; MELDE_AB = SPEICHER_LIMIT; } }
}

static mut ARG_PUF: u32 = 0;
pub static mut ARGS: alloc::vec::Vec<W> = alloc::vec::Vec::new();

#[no_mangle]
pub extern "C" fn arg_puffer(len: i32) -> i32 {
    let p = alloc_roh(if len > 0 { len as u32 } else { 0 }, 8) as u32;
    unsafe { ARG_PUF = p; }
    p as i32
}

#[no_mangle]
pub extern "C" fn arg_fertig(len: i32) {
    unsafe {
        let b = core::slice::from_raw_parts(ARG_PUF as *const u8, if len > 0 { len as usize } else { 0 });
        let t = text::neu_text(b);
        ARGS.push(t);
    }
}

#[no_mangle]
pub extern "C" fn schritte() -> f64 { z().schritte }

#[no_mangle]
pub extern "C" fn zeitMs() -> f64 { z().schritte + z().offset }

/// Adressen für den Linker/Compiler (zur Build-Zeit ausgelesen).
#[no_mangle]
pub extern "C" fn rt_info(i: i32) -> i32 {
    unsafe {
        match i {
            0 => core::ptr::addr_of!(ZUSTAND) as i32,
            1 => core::ptr::addr_of!(HEAP_START) as i32,
            2 => core::ptr::addr_of!(__heap_base) as i32,
            3 => core::ptr::addr_of!(start::POS_TABELLE) as i32,
            4 => core::ptr::addr_of!(STATISCH_START) as i32,
            _ => 0,
        }
    }
}

pub fn start_init() { text::namen_init(); klassen::eingebaute_klassen(); argstapel_init(); }
