//! Aufräumen (K-218), der rechnende Teil: erreichte Blöcke markieren, den Rest zu Lücken verbinden. Warum und wann: muell.rs.
//!
//! Diese Datei wird zweimal übersetzt – in die Laufzeit und in den nativen Host (host/src/herd.rs, Import `herd_kehre`), der sie um ein
//! Vielfaches schneller ausführt als die gedeutete Laufzeit. Beide rechnen dadurch gleich. Nur `core`, keine Annahme über den Aufrufer: Der Host
//! prüft jeden Zugriff, denn das Programm im Speicher kann beliebig sein.

/// Zugriff auf den Programmspeicher (Adressen durch 4 teilbar)
pub trait Speicher {
    fn w(&self, a: u32) -> u32;
    fn setze(&mut self, a: u32, x: u32);
    fn fuelle(&mut self, a: u32, n: u32, b: u8);
}

// Kopf eines Blocks: `u32 größe | merker`, `u32 zustand`; Größe durch 8 teilbar, samt Kopf
pub const KOPF: u32 = 8;
pub const MERKER: u32 = 7;
/// Merker: enthält keine Zeiger (Textbytes) – wird nicht durchsucht
pub const BLATT: u32 = 1;
/// Zustände: unberührt · erreicht · Lücke · in einer Freiliste der Laufzeit; dazwischen (≥ 8) Verkettung der noch zu durchsuchenden Blöcke
pub const WEISS: u32 = 0;
pub const SCHWARZ: u32 = 1;
pub const FREI: u32 = 2;
pub const IN_LISTE: u32 = 3;
/// Ende der Verkettung
const LETZTER: u32 = 4;
/// kleinste Lücke, die wieder vergeben wird (kleinere warten auf Nachbarn)
pub const LUECKE_MIN: u32 = 32;

/// Auftrag im Programmspeicher, in Wörtern: ab, ende, karte, probe, n, n × (von, bis); Ergebnis an den Stellen 0 … 2:
/// erste Lücke, neue Spitze der Halde, überlebende Bytes
pub const BEREICHE_MAX: usize = 6;
pub const AUFTRAG: usize = 5 + 2 * BEREICHE_MAX;

/// Ein Bit je 8 Bytes: so viele Bytes braucht die Karte der Blockanfänge
pub const fn karte_bytes(halde: u32) -> u32 { (halde >> 6) + 8 }

struct Suche<'a, S: Speicher> { s: &'a mut S, ab: u32, karte: u32, laenge: u32, offen: u32 }
impl<S: Speicher> Suche<'_, S> {
    /// Zeigt `x` in einen lebenden Block, gilt der als erreicht
    #[inline(always)]
    fn wort(&mut self, x: u32) {
        let d = x.wrapping_sub(self.ab);
        if d < self.laenge { self.treffer(d); }
    }
    fn treffer(&mut self, d: u32) {
        let i = d >> 3;
        let mut k = self.karte + (i >> 5) * 4;
        // Anfang des Blocks: höchstes gesetztes Bit bis zu dieser Stelle
        let mut bits = self.s.w(k) & (u32::MAX >> (31 - (i & 31)));
        while bits == 0 {
            if k <= self.karte { return; }
            k -= 4;
            bits = self.s.w(k);
        }
        let b = self.ab + ((((k - self.karte) << 3) + 31 - bits.leading_zeros()) << 3);
        if self.s.w(b + 4) != WEISS { return; }
        if self.s.w(b) & BLATT != 0 { self.s.setze(b + 4, SCHWARZ); return; }
        self.s.setze(b + 4, if self.offen == 0 { LETZTER } else { self.offen });
        self.offen = b;
    }
    fn bereich(&mut self, von: u32, bis: u32) {
        let mut a = von.saturating_add(3) & !3;
        let bis = bis & !3;
        while a < bis { let x = self.s.w(a); self.wort(x); a += 4; }
    }
    fn abarbeiten(&mut self) {
        while self.offen != 0 {
            let b = self.offen;
            let nach = self.s.w(b + 4);
            self.offen = if nach == LETZTER { 0 } else { nach };
            self.s.setze(b + 4, SCHWARZ);
            let n = self.s.w(b) & !MERKER;
            self.bereich(b + KOPF, b + n);
        }
    }
}

/// `auftrag`: Adresse des Auftrags. `false` = Halde nicht begehbar (ein Block der Größe 0), nichts verändert.
pub fn kehre<S: Speicher>(s: &mut S, auftrag: u32) -> bool {
    let feld = |s: &S, i: usize| s.w(auftrag + i as u32 * 4);
    let (ab, ende, karte, probe) = (feld(s, 0), feld(s, 1), feld(s, 2), feld(s, 3) != 0);
    s.fuelle(karte, karte_bytes(ende - ab), 0);
    let mut b = ab;
    while b < ende {
        let i = (b - ab) >> 3;
        let k = karte + (i >> 5) * 4;
        let x = s.w(k) | 1 << (i & 31);
        s.setze(k, x);
        let n = s.w(b) & !MERKER;
        if n == 0 { return false; }
        b += n;
    }
    for i in 0..(feld(s, 4) as usize).min(BEREICHE_MAX) {
        let (von, bis) = (feld(s, 5 + 2 * i), feld(s, 6 + 2 * i));
        let mut suche = Suche { s: &mut *s, ab, karte, laenge: ende - ab, offen: 0 };
        suche.bereich(von, bis);
        suche.abarbeiten();
    }
    // Kehren: Unerreichtes und Freies zu Lücken verbinden, nach Adresse verkettet
    let (mut erste, mut letzte, mut luecke, mut lebend) = (0u32, 0u32, 0u32, 0u32);
    b = ab;
    while b < ende {
        let n = s.w(b) & !MERKER;
        if s.w(b + 4) == SCHWARZ {
            s.setze(b + 4, WEISS);
            lebend += n;
            if luecke != 0 {
                let g = b - luecke;
                if probe { s.fuelle(luecke, g, 0xDD); }
                s.setze(luecke, g);
                s.setze(luecke + 4, FREI);
                if g >= LUECKE_MIN {
                    s.setze(luecke + KOPF, 0);
                    if letzte == 0 { erste = luecke; } else { s.setze(letzte + KOPF, luecke); }
                    letzte = luecke;
                }
                luecke = 0;
            }
        } else if luecke == 0 {
            luecke = b;
        }
        b += n;
    }
    let spitze = if luecke != 0 { if probe { s.fuelle(luecke, ende - luecke, 0xDD); } luecke } else { ende };
    s.setze(auftrag, erste);
    s.setze(auftrag + 4, spitze);
    s.setze(auftrag + 8, lebend);
    true
}
