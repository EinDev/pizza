//! Packung für Teiglinge und Modellteige im Modul (K-221): `TEIGPACK`, `u32` Rohlänge, dann ein Block im Format LZ4 (Blockformat, ohne
//! Rahmen). Der Kern entpackt (`herd-kern::packung`). Nur Ganzzahlen und feste Tabellen: gleiche Eingabe → gleiche Bytes.

use alloc::vec;
use alloc::vec::Vec;

pub const MAGIE: [u8; 8] = *b"TEIGPACK";
const KOPF: usize = 12;
const BITS: u32 = 16;
/// LZ4: die letzten 5 Bytes sind Literale, die letzte Wiederholung beginnt mindestens 12 Bytes vor dem Ende
const ENDE: usize = 5;
const LETZTER_TREFFER: usize = 12;

fn wort(t: &[u8], i: usize) -> u32 {
    u32::from_le_bytes([t[i], t[i + 1], t[i + 2], t[i + 3]])
}

fn laenge(aus: &mut Vec<u8>, mut n: usize) {
    while n >= 255 {
        aus.push(255);
        n -= 255;
    }
    aus.push(n as u8);
}

/// Literale und danach (außer am Ende) eine Wiederholung (Abstand, Länge ≥ 4)
fn folge(aus: &mut Vec<u8>, literale: &[u8], treffer: Option<(usize, usize)>) {
    let l = literale.len();
    let m = treffer.map_or(0, |t| t.1 - 4);
    aus.push((l.min(15) << 4 | m.min(15)) as u8);
    if l >= 15 {
        laenge(aus, l - 15);
    }
    aus.extend_from_slice(literale);
    if let Some((abstand, _)) = treffer {
        aus.extend_from_slice(&(abstand as u16).to_le_bytes());
        if m >= 15 {
            laenge(aus, m - 15);
        }
    }
}

/// Packt `t`; lohnt es sich nicht (weniger als ein Achtel gespart), kommt `t` unverändert zurück.
pub fn packe(t: &[u8]) -> Vec<u8> {
    let mut aus = Vec::with_capacity(t.len() / 4 + 64);
    aus.extend_from_slice(&MAGIE);
    aus.extend_from_slice(&(t.len() as u32).to_le_bytes());
    let mut tabelle = vec![0u32; 1 << BITS];
    let (mut i, mut anker) = (0, 0);
    while i + LETZTER_TREFFER < t.len() {
        let w = wort(t, i);
        let h = (w.wrapping_mul(2_654_435_761) >> (32 - BITS)) as usize;
        let k = tabelle[h] as usize;
        tabelle[h] = i as u32 + 1;
        if k == 0 || i + 1 - k > 65_535 || wort(t, k - 1) != w {
            // je länger nichts passt, desto größere Schritte
            i += 1 + ((i - anker) >> 6);
            continue;
        }
        let (mut a, mut b) = (k - 1, i);
        while b > anker && a > 0 && t[a - 1] == t[b - 1] {
            a -= 1;
            b -= 1;
        }
        let grenze = t.len() - ENDE;
        let mut e = i + 4;
        let abstand = b - a;
        while e < grenze && t[e] == t[e - abstand] {
            e += 1;
        }
        folge(&mut aus, &t[anker..b], Some((abstand, e - b)));
        i = e;
        anker = e;
    }
    folge(&mut aus, &t[anker..], None);
    if t.len() > u32::MAX as usize || t.len() < KOPF || aus.len() > t.len() - t.len() / 8 {
        return t.to_vec();
    }
    aus
}
