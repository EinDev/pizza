//! Texte (UTF-8) und interne Namen.

use crate::namen::NAMEN;
use crate::wert::*;
use alloc::vec::Vec;

pub fn neu_text(b: &[u8]) -> W { neu_text_mal(b, 1) }
/// Neuer Text aus `mal` Wiederholungen von `b`; ist der Kühlschrank voll, leerer Text und geworfene Ananas.
pub fn neu_text_mal(b: &[u8], mal: usize) -> W {
    let mal = if crate::platz(16 + b.len() as u64 * mal as u64) { mal } else { 0 };
    let len = b.len() * mal;
    let q = crate::alloc_blatt(16 + len as u32);   // `daten` zeigt in denselben Block
    unsafe {
        let t = q as *mut Text;
        (*t).art = A_TEXT;
        (*t).len = len as u32;
        (*t).info = 0;
        (*t).daten = q as u32 + 16;
        let ziel = q.add(16);
        if len > 0 { core::ptr::copy_nonoverlapping(b.as_ptr(), ziel, b.len()); }
        // Wiederholungen: das schon Geschriebene jeweils verdoppeln
        let mut da = b.len();
        while da < len { let n = da.min(len - da); core::ptr::copy_nonoverlapping(ziel, ziel.add(da), n); da += n; }
    }
    ptr_w(q as u32)
}
pub fn neu_str(s: &str) -> W { neu_text(s.as_bytes()) }

// ---------------------------------------------------------------- Verkettung mit Anhänge-Arena
// Ergebnisse von a + b liegen in einer Arena; endet a genau an deren Spitze, wird b nur angehängt
// (Texte bleiben unveränderlich: a behält seine Länge, das Ergebnis teilt sich das Präfix).
// Muss ein schon verketteter, nicht mehr kleiner Text trotzdem umziehen (dazwischen wurde etwas anderes verkettet), bekommt er
// einen eigenen Puffer mit doppelter Kapazität: vor den Daten stehen `u32 spitze, u32 ende`, der Text trägt EIGEN in `info`.
// So bleibt abwechselndes Anhängen an beliebig viele Texte linear.
/// `info` eines Texts: 0 = nichts bekannt, 1 … = Namens-ID, sonst Merker (überschrieben, sobald der Text ein Name wird)
const VERKETTET: u32 = 1 << 31;
const EIGEN: u32 = 1 << 30;
/// aus diesem Text ist schon ein eigener Puffer entstanden (`kopf + i` in einer Schleife): weitere Kopien ohne Vorrat
const GETEILT: u32 = 1 << 29;
/// ab dieser Länge lohnt ein eigener Puffer
const EIGEN_AB: usize = 256;
static mut ARENA_TOP: u32 = 0;
static mut ARENA_ENDE: u32 = 0;

pub fn verkette(a: &[u8], b: &[u8], a_w: W) -> W {
    unsafe {
        let n = a.len() + b.len();
        let (a_ende, a_info) = if art(a_w) == A_TEXT { let t = &*(p(a_w) as *const Text); (t.daten + t.len, t.info) } else { (0, 0) };
        let eigen = a_info & (VERKETTET | EIGEN) == VERKETTET | EIGEN;
        let kopf = if eigen { (*(p(a_w) as *const Text)).daten - 8 } else { 0 } as *mut u32;
        // Ist a nicht mehr das Ende seines Puffers, wurde schon an ihm angehängt (gemeinsames Präfix): dann nicht auf Vorrat kopieren
        let ganz = !eigen || *kopf == a_ende;
        let vorrat = a_info & (VERKETTET | GETEILT) == VERKETTET && ganz && n >= EIGEN_AB && 2 * n as u64 + 24 < 1 << 31;
        let start;
        let mut info = VERKETTET;
        if eigen && ganz && a_ende as usize + b.len() <= *kopf.add(1) as usize && !crate::gefroren(kopf as u32) {
            core::ptr::copy_nonoverlapping(b.as_ptr(), a_ende as *mut u8, b.len());
            start = a_ende - a.len() as u32;
            *kopf += b.len() as u32;
            info |= EIGEN;
        } else if !eigen && a_ende != 0 && a_ende == ARENA_TOP && ARENA_TOP as usize + b.len() <= ARENA_ENDE as usize {
            core::ptr::copy_nonoverlapping(b.as_ptr(), ARENA_TOP as *mut u8, b.len());
            start = a_ende - a.len() as u32;
            ARENA_TOP += b.len() as u32;
        } else if vorrat && crate::speicher_passt(2 * n as u32 + 24) {
            let q = crate::alloc_blatt(2 * n as u32 + 8) as u32;
            start = q + 8;
            *(q as *mut u32) = start + n as u32;
            *((q + 4) as *mut u32) = start + 2 * n as u32;
            core::ptr::copy_nonoverlapping(a.as_ptr(), start as *mut u8, a.len());
            core::ptr::copy_nonoverlapping(b.as_ptr(), (start as usize + a.len()) as *mut u8, b.len());
            info |= EIGEN;
            if !crate::gefroren(p(a_w)) { (*(p(a_w) as *mut Text)).info |= GETEILT; }
        } else {
            if ARENA_TOP as usize + n > ARENA_ENDE as usize {
                // Riesentexte (z. B. `t += t` in einer Schleife): erst ohne Anhänge-Reserve versuchen, sonst
                // fangbare Kühlschrank-Ananas statt Trap in alloc_roh (Fuzz-Fund gueltig-s42-266).
                let mut groesse = core::cmp::max(1u64 << 16, 2 * n as u64);
                if groesse > u32::MAX as u64 || !crate::speicher_passt(groesse as u32 + 16) { groesse = n as u64; }
                if groesse > u32::MAX as u64 || !crate::speicher_passt(groesse as u32 + 16) {
                    crate::kuehlschrank_voll();
                    return KARTON;
                }
                let groesse = groesse as u32;
                ARENA_TOP = crate::alloc_blatt(groesse) as u32;
                ARENA_ENDE = ARENA_TOP + groesse;
            }
            start = ARENA_TOP;
            core::ptr::copy_nonoverlapping(a.as_ptr(), start as *mut u8, a.len());
            core::ptr::copy_nonoverlapping(b.as_ptr(), (start as usize + a.len()) as *mut u8, b.len());
            ARENA_TOP += n as u32;
        }
        let q = crate::alloc_roh(16, 8);
        let t = q as *mut Text;
        (*t).art = A_TEXT; (*t).len = n as u32; (*t).info = info; (*t).daten = start;
        ptr_w(q as u32)
    }
}

#[inline]
pub fn bytes(w: W) -> &'static [u8] {
    unsafe {
        let t = p(w) as *const Text;
        core::slice::from_raw_parts((*t).daten as *const u8, (*t).len as usize)
    }
}
pub fn s(w: W) -> &'static str { unsafe { core::str::from_utf8_unchecked(bytes(w)) } }
pub fn ist_text(w: W) -> bool { art(w) == A_TEXT }

// ---------------------------------------------------------------- Namen
/// Name-ID → Text-Zeiger (Wert)
pub static mut NAMENS_TEXT: Vec<W> = Vec::new();

pub fn namen_init() {
    unsafe {
        if NAMENS_TEXT.is_empty() {
            for n in NAMEN.iter() { NAMENS_TEXT.push(neu_str(n)); }
            for i in 1..NAMENS_TEXT.len() { (*(p(NAMENS_TEXT[i]) as *mut Text)).info = i as u32; }
        }
    }
}

/// Liefert die Namens-ID eines (Programm-)Textes; vergibt bei Bedarf eine neue.
#[inline(always)]
pub fn name_id(w: W) -> u32 {
    let i = unsafe { (*(p(w) as *const Text)).info };
    if i != 0 && i & VERKETTET == 0 { return i; }
    name_id_suchen(w)
}
#[inline(never)]
#[cold]
fn name_id_suchen(w: W) -> u32 {
    unsafe {
        let t = p(w) as *mut Text;
        namen_init();
        // Küchenbrigade: in einer Küche nie in Texte der Hauptküche schreiben (die Namenstabelle wird je Stück zurückgesetzt)
        let merken = !crate::gefroren(p(w));
        let b = bytes(w);
        for i in 1..NAMENS_TEXT.len() {
            if bytes(NAMENS_TEXT[i]) == b { if merken || i < crate::kueche::NAMEN_BASIS as usize { (*t).info = i as u32; } return i as u32; }
        }
        NAMENS_TEXT.push(w);
        let id = (NAMENS_TEXT.len() - 1) as u32;
        if merken { (*t).info = id; }
        id
    }
}
pub fn name_text(id: u32) -> W { unsafe { NAMENS_TEXT[id as usize] } }

// ---------------------------------------------------------------- Bauen
pub struct Tb(pub Vec<u8>);
impl Tb {
    pub fn neu() -> Tb { Tb(Vec::new()) }
    /// Schafft Platz für n weitere Bytes. Passt der größere Puffer nicht mehr in den Kühlschrank, wird die Ananas geworfen
    /// (danach wird nichts mehr angehängt; Schleifen brechen über `sig()` ab) – K-089, kein Trap in `alloc_roh`.
    pub fn platz(&mut self, n: usize) -> bool {
        let (len, kap) = (self.0.len(), self.0.capacity());
        if kap - len >= n { return true; }
        let mindestens = len as u64 + n as u64;
        let mut neu = mindestens.max(kap as u64 * 2).max(32);
        if neu >= 1 << 20 && (neu > i32::MAX as u64 || !crate::speicher_passt(neu as u32)) { neu = mindestens; }
        if !crate::platz(neu) { return false; }
        self.0.reserve_exact(neu as usize - len);
        true
    }
    pub fn s(&mut self, x: &str) -> &mut Tb { self.b(x.as_bytes()) }
    pub fn b(&mut self, x: &[u8]) -> &mut Tb { if self.platz(x.len()) { self.0.extend_from_slice(x); } self }
    pub fn t(&mut self, w: W) -> &mut Tb { self.b(bytes(w)) }
    pub fn n(&mut self, x: f64) -> &mut Tb { if self.platz(32) { crate::zahl::js_text(x, &mut self.0); } self }
    pub fn name(&mut self, id: u32) -> &mut Tb { self.b(bytes(name_text(id))) }
    pub fn fertig(&self) -> W { neu_text(&self.0) }
}

fn zeichen_zaehlen(b: &[u8]) -> usize { b.iter().filter(|&&c| (c & 0xC0) != 0x80).count() }

/// Lesemarke in einem längeren Text: `n` Zeichen insgesamt, Zeichen `i` (ab 0) beginnt bei Byte `ab`. Texte sind
/// unveränderlich, Adresse und Länge benennen den Inhalt also eindeutig.
struct Marke { daten: u32, len: u32, n: u32, i: u32, ab: u32 }
const MARKE_LEER: Marke = Marke { daten: 0, len: 0, n: 0, i: 0, ab: 0 };
/// die zuletzt gelesenen Texte (reihum ersetzt): `länge()`/`zeichen(i)` in einer Schleife zählen nicht jedes Mal von vorn
static mut MARKEN: [Marke; 4] = [MARKE_LEER; 4];
static mut MARKE_NR: usize = 0;
const MARKE_AB: usize = 32;

fn marke(w: W) -> &'static mut Marke {
    unsafe {
        let t = &*(p(w) as *const Text);
        let i = match MARKEN.iter().position(|m| m.daten == t.daten && m.len == t.len) {
            Some(i) => i,
            None => {
                MARKE_NR = (MARKE_NR + 1) % MARKEN.len();
                MARKEN[MARKE_NR] = Marke { daten: t.daten, len: t.len, n: zeichen_zaehlen(bytes(w)) as u32, i: 0, ab: 0 };
                MARKE_NR
            }
        };
        &mut MARKEN[i]
    }
}
pub fn zeichen_anzahl(w: W) -> usize {
    let b = bytes(w);
    if b.len() < MARKE_AB { zeichen_zaehlen(b) } else { marke(w).n as usize }
}
/// Zeichen `i` (ab 0, muss es geben)
pub fn zeichen_an(w: W, i: usize) -> char {
    let b = bytes(w);
    if b.len() < MARKE_AB { return s(w).chars().nth(i).unwrap(); }
    let m = marke(w);
    if m.n == m.len { return b[i] as char; } // nur ASCII
    if i < m.i as usize { m.i = 0; m.ab = 0; }
    let rest = &s(w)[m.ab as usize..];
    let (ab, c) = rest.char_indices().nth(i - m.i as usize).unwrap();
    m.i = i as u32;
    m.ab += ab as u32;
    c
}

/// JS-Stringvergleich (UTF-16-Codeeinheiten-Reihenfolge)
pub fn vergleich(a: &str, b: &str) -> core::cmp::Ordering {
    let mut x = a.chars();
    let mut y = b.chars();
    loop {
        match (x.next(), y.next()) {
            (None, None) => return core::cmp::Ordering::Equal,
            (None, Some(_)) => return core::cmp::Ordering::Less,
            (Some(_), None) => return core::cmp::Ordering::Greater,
            (Some(c), Some(d)) => {
                if c != d {
                    let mut ca = [0u16; 2];
                    let mut da = [0u16; 2];
                    let e1 = c.encode_utf16(&mut ca);
                    let e2 = d.encode_utf16(&mut da);
                    return (&*e1).cmp(&*e2);
                }
            }
        }
    }
}
