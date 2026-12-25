//! Aufräumen zwischen zwei Takten (K-218): gibt Programmwerte frei, die niemand mehr erreicht. Mark & Sweep, ohne Verschieben, konservativ.
//!
//! **Warum das ohne Hilfe des Compilers sicher ist:** Aufgeräumt wird nur an EINER Stelle, in der Spielschleife (`herd.rs` `backe`), nachdem ein Bild
//! fertig ist und kein Rückruf läuft. Alle Funktionen darunter auf dem Wasm-Stapel stehen seit dem Aufruf von `backe` still; ihre Lokale (die niemand
//! lesen kann) kennen also nur Blöcke, die es beim Eintritt in die Schleife schon gab. Freigegeben wird deshalb nur, was seitdem
//! entstanden ist: ab `AB`. Alles davor bleibt liegen und gilt als Wurzel.
//! `backe` selbst hält beim Aufräumen nur Zahlen und die Funktion von vor der Schleife: Alles, was ein Bild anlegt (Ereignis-JSON …), lebt in
//! `ein_bild` und ist mit dessen Ende weg. Wer dort etwas ändert: Ein Zeiger in einem Rust-Lokal kann im Wasm-Lokal liegen, dann sieht ihn die Suche nicht.
//! Eine Schleife in einem Rückruf einer anderen oder nach ihr beginnt mit neuem `AB` oberhalb von allem, was die Aufrufer halten können. `gib_ab` prüft jedes
//! `dealloc`: In der Probe fällt ein zu früh freigegebener Block sofort auf.
//!
//! **Wurzeln** (wortweise gelesen, jedes Wort, das in einen neuen Block zeigt, hält ihn – auch mitten hinein): statische Daten der
//! Laufzeit, Programmdaten samt globaler Variablen, die alte Halde, der Schattenstapel. Werte (`W`, NaN-Boxing) tragen den Zeiger in den unteren 32 Bit,
//! rohe Zeiger sind `u32`: Ein Durchgang über alle 4-Byte-Wörter findet beide. Ein Zufallstreffer hält höchstens etwas zu lange.
//!
//! **Wann:** siehe `vielleicht`. **Wie:** kehren.rs – wo der Host es kann, führt er denselben Quelltext nativ aus.
//!
//! **Blöcke** ab `AB` haben einen Kopf von 8 Bytes: `u32 größe | merker`, `u32 zustand`. Freie Nachbarn wachsen zu Lücken zusammen, aus denen
//! `hole` der Reihe nach bedient. Die Halde bleibt dabei von vorn bis hinten begehbar.
//!
//! **Wer nicht aufräumt:** Küchenbrigade – Köche schreiben hinter die Halde und rechnen mit ihrer Spitze; ab der ersten `brigade` bleibt alles
//! liegen. Zettel-Bindungen der Theke – ihre Tabellen kennen Objekte nur nach Adresse; sobald es eine gibt, ebenso.

use crate::kehren::{karte_bytes, kehre, Speicher, AUFTRAG, FREI, IN_LISTE, KOPF, LUECKE_MIN, MERKER, WEISS};
use crate::{HEAP_ENDE, HEAP_TOP};

/// So viel Neues darf sich ansammeln: ab `KLEIN` räumt ein ohnehin stockendes Bild auf (der Host holt Takte nach, etwa nach der Rückkehr aus dem
/// Hintergrund), ab `MITTEL` ein Bild ohne Finger, Maus- oder Tastendruck, ab dem Doppelten jedes. Lebt mehr als `MITTEL`, wächst die Grenze mit.
const KLEIN: u32 = 8 << 20;
const MITTEL: u32 = 32 << 20;
const STOCKT: u32 = 3;

/// Beginn der aufgeräumten Halde (0 = noch keine Spielschleife, nichts hat einen Kopf)
pub static mut AB: u32 = 0;
/// angefangene Lücke
static mut VON: u32 = 0;
static mut BIS: u32 = 0;
/// übrige Lücken (Blockanfang; Nachfolger im ersten Wort des Inhalts)
static mut LUECKEN: u32 = 0;
static mut SEIT: u32 = 0;
/// Schalter (`aufraeumen`): 1 = vor jedem Takt aufräumen und Freies überschreiben, 2 = nie
static mut PROBE: i32 = 0;
/// Läufe; überlebende Bytes des letzten
static mut LAEUFE: u32 = 0;
static mut LEBEND: u32 = 0;

#[inline(always)]
unsafe fn w(a: u32) -> u32 { *(a as *const u32) }
#[inline(always)]
unsafe fn setze(a: u32, x: u32) { *(a as *mut u32) = x; }

/// Block mit `groesse` Bytes Inhalt (auf 8 ausgerichtet)
pub unsafe fn hole(groesse: u32, blatt: bool) -> *mut u8 {
    let g = match groesse.checked_add(7 + KOPF) { Some(g) => g & !7, None => core::arch::wasm32::unreachable() };
    SEIT = SEIT.saturating_add(g);
    let mut b = 0;
    if BIS - VON >= g {
        b = VON;
        VON += g;
    } else if LUECKEN != 0 {
        if g <= 512 {
            // kleine Blöcke: die angefangene Lücke schließen, die nächste nehmen
            while LUECKEN != 0 {
                rest_schliessen();
                VON = LUECKEN;
                BIS = VON + (w(VON) & !MERKER);
                LUECKEN = w(VON + KOPF);
                if BIS - VON >= g { b = VON; VON += g; break; }
            }
        } else {
            // große: die erste passende von wenigen, der Rest bleibt Lücke
            let (mut vor, mut l) = (0, LUECKEN);
            for _ in 0..64 {
                if l == 0 { break; }
                let (n, nach) = (w(l) & !MERKER, w(l + KOPF));
                if n >= g {
                    let mut ersatz = nach;
                    if n - g >= LUECKE_MIN {
                        ersatz = l + g;
                        setze(ersatz, n - g);
                        setze(ersatz + 4, FREI);
                        setze(ersatz + KOPF, nach);
                    } else if n > g {
                        setze(l + g, n - g);
                        setze(l + g + 4, FREI);
                    }
                    if vor == 0 { LUECKEN = ersatz; } else { setze(vor + KOPF, ersatz); }
                    b = l;
                    break;
                }
                vor = l;
                l = nach;
            }
        }
    }
    if b == 0 { b = crate::halde_oben(g); }
    setze(b, g | blatt as u32);
    setze(b + 4, WEISS);
    (b + KOPF) as *mut u8
}

/// Ein Block aus den Freilisten der Laufzeit (`lib.rs`) wechselt den Besitzer
#[inline(always)]
pub unsafe fn umwidmen(p: u32, blatt: bool) {
    if AB != 0 && p >= AB { let k = p - KOPF; setze(k, w(k) & !MERKER | blatt as u32); setze(k + 4, WEISS); }
}

/// `dealloc` eines Blocks mit `groesse` Bytes: Lebt er noch? Wenn nicht, hat ein Aufräumen ihn freigegeben, obwohl ihn noch jemand hielt (oder er
/// wird zweimal freigegeben). In der Probe endet das Programm dann sofort; sonst bleibt der Block, wo er ist, statt doppelt vergeben zu werden.
/// `in_liste`: Er kommt jetzt in eine Freiliste.
#[inline(always)]
pub unsafe fn gib_ab(p: u32, groesse: u32, in_liste: bool) -> bool {
    if AB == 0 || p < AB { return true; }
    let k = p - KOPF;
    if w(k + 4) != WEISS || w(k) & !MERKER < groesse + KOPF {
        if PROBE == 1 { core::arch::wasm32::unreachable(); }
        return false;
    }
    if in_liste { setze(k + 4, IN_LISTE); }
    true
}

unsafe fn rest_schliessen() {
    if BIS > VON { setze(VON, BIS - VON); setze(VON + 4, FREI); }
    VON = 0;
    BIS = 0;
}

/// Beginn einer Spielschleife: ab hier bekommt jeder Block einen Kopf. Nur beim ersten Mal – was eine frühere Schleife angelegt hat,
/// können Funktionen zwischen beiden halten, deshalb beginnt jede weitere Schleife oberhalb.
pub fn beginne() {
    unsafe {
        if crate::kueche::benutzt() || crate::theke::nach_adresse() { return; }
        if AB != 0 { rest_schliessen(); LUECKEN = 0; crate::freilisten_leeren(); }
        // Freilisten verweisen auf Blöcke darunter; die bleiben, wo sie sind
        AB = (HEAP_TOP + 7) & !7;
        HEAP_TOP = AB;
        SEIT = 0;
    }
}

/// Zwischen zwei Bildern. `ruhig`: kein Finger, keine Taste unten; `takte`: so viele Takte hatte das Bild.
pub fn vielleicht(ruhig: bool, takte: u32) {
    unsafe {
        if AB == 0 || PROBE == 2 { return; }
        if PROBE != 1 {
            // bei kleinem Kühlschrank früher, damit er nie nur voller Abfall ist
            let enge = crate::SPEICHER_LIMIT / 8;
            let mittel = MITTEL.max(LEBEND).min(enge);
            let grenze = if takte >= STOCKT { KLEIN.min(mittel) } else if ruhig { mittel } else { mittel * 2 };
            if SEIT < grenze && !crate::VOLL_MELDEN { return; }
        }
        if crate::theke::nach_adresse() { abschalten(); return; }
        raeume_auf();
    }
}

/// Ab jetzt nichts mehr freigeben; neue Blöcke kommen ohne Kopf an die Spitze der Halde
pub fn abschalten() {
    unsafe {
        if AB == 0 { return; }
        rest_schliessen();
        AB = 0;
        LUECKEN = 0;
    }
}

/// Platz für die Karte der Blockanfänge hinter der Halde; `None`, wenn der Host ihn nicht hergibt
unsafe fn karte_platz(ende: u32) -> Option<u32> {
    let bis = ende as u64 + karte_bytes(ende - AB) as u64;
    if bis > HEAP_ENDE as u64 {
        let seiten = ((bis - HEAP_ENDE as u64 + 0xFFFF) >> 16) as u32;
        if core::arch::wasm32::memory_grow(0, seiten as usize) == usize::MAX { return None; }
        HEAP_ENDE += seiten << 16;
    }
    Some(ende)
}

/// Programmspeicher ungeprüft: Die Laufzeit kennt ihre Adressen
struct Roh;
impl Speicher for Roh {
    #[inline(always)]
    fn w(&self, a: u32) -> u32 { unsafe { w(a) } }
    #[inline(always)]
    fn setze(&mut self, a: u32, x: u32) { unsafe { setze(a, x) } }
    fn fuelle(&mut self, a: u32, n: u32, b: u8) { unsafe { core::ptr::write_bytes(a as *mut u8, b, n as usize) } }
}

#[inline(never)]
unsafe fn raeume_auf() {
    rest_schliessen();
    let ende = HEAP_TOP;
    let Some(karte) = karte_platz(ende) else { SEIT = 0; return; };
    // Freilisten: neue Blöcke darin sind unerreicht und werden gleich zu Lücken; die alten verfallen
    crate::freilisten_leeren();
    let mut auftrag = [0u32; AUFTRAG];
    let p = auftrag.as_mut_ptr() as u32;
    let basis = crate::halde_basis();
    // Vom Argumentstapel (in der alten Halde) zählt nur der belegte Teil
    let (arg_oben, arg_ende) = crate::argstapel_frei();
    // Schattenstapel ab hier; statische Daten der Laufzeit; Programmdaten mit globalen Variablen und alte Halde
    let bereiche = [(p + 4 * AUFTRAG as u32, crate::STAPEL_ENDE), (crate::STATISCH_START, basis), (basis, arg_oben), (arg_ende, AB)];
    for (i, x) in [AB, ende, karte, (PROBE == 1) as u32, bereiche.len() as u32].into_iter().chain(bereiche.into_iter().flat_map(|(a, b)| [a, b])).enumerate() {
        setze(p + 4 * i as u32, x);
    }
    if !crate::herd::host_kehrt(p) && !kehre(&mut Roh, p) { core::arch::wasm32::unreachable(); }
    LUECKEN = w(p);
    HEAP_TOP = w(p + 4);
    LEBEND = w(p + 8);
    LAEUFE += 1;
    SEIT = 0;
    crate::wieder_platz();
}

/// Für Tests und Werkzeuge: 0 = von selbst, 1 = vor jedem Takt und Freies überschreiben (findet zu früh Freigegebenes), 2 = nie.
/// Negativ ändert nichts. Ergebnis: Zahl der bisherigen Läufe.
#[no_mangle]
pub extern "C" fn aufraeumen(stufe: i32) -> i32 { unsafe { if stufe >= 0 { PROBE = stufe; } LAEUFE as i32 } }
/// `"aufraeumen": false` in pizza.json: Dieses Programm gibt nichts frei
#[no_mangle]
pub extern "C" fn rt_aufraeumen_aus() { unsafe { PROBE = 2; } }
