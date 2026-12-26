//! Gepackte Teiglinge und Modellteige (K-221): `TEIGPACK`, `u32` Rohlänge, ein LZ4-Block. Gepackt wird beim Kompilieren
//! (`herd-teigling::packung`), damit ein Programm seine Bilder nicht roh im Speicher trägt; entpackt wird erst beim Laden.

use alloc::vec::Vec;

pub const MAGIE: [u8; 8] = *b"TEIGPACK";
const KOPF: usize = 12;
/// Mehr als alle Bilder und Modelle zusammen haben dürfen (Teigmenge, SPEC §18.5) und etwas für Netze
const HOECHSTENS: usize = 256 << 20;

/// `None` = nicht gepackt (die Bytes gelten wie sie sind); `Some(Err)` = beschädigt.
pub fn entpacke(t: &[u8]) -> Option<Result<Vec<u8>, ()>> {
    if t.len() < KOPF || t[..8] != MAGIE {
        return None;
    }
    let roh = u32::from_le_bytes([t[8], t[9], t[10], t[11]]) as usize;
    // Ein LZ4-Byte ergibt höchstens 255 Bytes: Eine erfundene Länge holt keinen Speicher
    if roh > HOECHSTENS || roh / 255 > t.len() {
        return Some(Err(()));
    }
    Some(block(&t[KOPF..], roh).ok_or(()))
}

fn block(t: &[u8], roh: usize) -> Option<Vec<u8>> {
    let mut aus: Vec<u8> = Vec::new();
    aus.reserve_exact(roh);
    let mut p = 0;
    loop {
        let marke = *t.get(p)? as usize;
        p += 1;
        let l = laenge(t, &mut p, marke >> 4, roh)?;
        let literale = t.get(p..p.checked_add(l)?)?;
        if aus.len() + l > roh {
            return None;
        }
        aus.extend_from_slice(literale);
        p += l;
        if p == t.len() {
            return (aus.len() == roh && marke & 15 == 0).then_some(aus);
        }
        let abstand = u16::from_le_bytes([*t.get(p)?, *t.get(p + 1)?]) as usize;
        p += 2;
        let m = laenge(t, &mut p, marke & 15, roh)? + 4;
        if abstand == 0 || abstand > aus.len() || aus.len() + m > roh {
            return None;
        }
        // Überlappt die Wiederholung sich selbst, wächst das kopierbare Stück mit jedem Durchgang
        let start = aus.len() - abstand;
        let ende = aus.len() + m;
        while aus.len() < ende {
            let n = (ende - aus.len()).min(aus.len() - start);
            aus.extend_from_within(start..start + n);
        }
    }
}

fn laenge(t: &[u8], p: &mut usize, kurz: usize, roh: usize) -> Option<usize> {
    let mut n = kurz;
    if kurz == 15 {
        loop {
            let b = *t.get(*p)? as usize;
            *p += 1;
            n += b;
            if n > roh {
                return None;
            }
            if b != 255 {
                break;
            }
        }
    }
    Some(n)
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::vec;
    use herd_teigling::packung::packe;

    fn zufall(s: &mut u32) -> u32 {
        *s = s.wrapping_mul(1_103_515_245).wrapping_add(12345);
        *s >> 8
    }
    /// Läufe, Wiederholungen aus der Nähe und der Ferne, Rauschen – je Saat andere Mischung
    fn muster(saat: u32, n: usize) -> Vec<u8> {
        let mut s = saat;
        let mut t = Vec::new();
        while t.len() < n {
            let l = 1 + zufall(&mut s) as usize % 700;
            match zufall(&mut s) % 4 {
                0 => {
                    let b = zufall(&mut s) as u8;
                    t.resize(t.len() + l, b);
                }
                1 if t.len() > 8 => {
                    let von = zufall(&mut s) as usize % (t.len() - 4);
                    for i in 0..l {
                        t.push(t[von + i]);
                    }
                }
                2 => {
                    for i in 0..l {
                        t.push([10, 20, 30, 255][i % 4]);
                    }
                }
                _ => {
                    for _ in 0..l / 8 {
                        t.push(zufall(&mut s) as u8);
                    }
                }
            }
        }
        t.truncate(n);
        t
    }

    #[test]
    fn hin_und_zurueck() {
        let mut gepackt = 0;
        for saat in 0..400u32 {
            let n = [0, 1, 11, 12, 13, 40, 300, 5_000, 70_000, 200_000][saat as usize % 10] + saat as usize % 7;
            let t = muster(saat, n);
            let p = packe(&t);
            match entpacke(&p) {
                Some(r) => {
                    gepackt += 1;
                    assert!(r.unwrap() == t && p.len() < t.len(), "Saat {}", saat);
                }
                None => assert!(p == t, "Saat {}", saat),
            }
        }
        assert!(gepackt > 150, "nur {} gepackt", gepackt);
        let voll = vec![7u8; 3_000_000];
        assert!(packe(&voll).len() < 13_000);
    }

    /// Beschädigte Packungen enden als Fehler (oder mit anderen Bytes), nie in einer Panik oder mit zu viel Speicher
    #[test]
    fn beschaedigt() {
        let p = packe(&muster(3, 40_000));
        assert!(entpacke(&p).unwrap().is_ok());
        for i in (12..p.len()).step_by(7) {
            assert!(entpacke(&p[..i]).unwrap().is_err(), "gekürzt auf {}", i);
        }
        let mut s = 99;
        for _ in 0..20_000 {
            let mut q = p.clone();
            for _ in 0..1 + zufall(&mut s) % 4 {
                let i = 8 + zufall(&mut s) as usize % (q.len() - 8);
                q[i] = zufall(&mut s) as u8;
            }
            if let Some(Ok(t)) = entpacke(&q) {
                assert_eq!(t.len(), u32::from_le_bytes([q[8], q[9], q[10], q[11]]) as usize);
            }
        }
        let mut riesig = MAGIE.to_vec();
        riesig.extend_from_slice(&u32::MAX.to_le_bytes());
        riesig.push(0);
        assert_eq!(entpacke(&riesig), Some(Err(())));
    }

    /// Gepackt und roh ergeben dieselbe Welt
    #[test]
    fn kern_nimmt_beides() {
        let t = crate::teigling::tests::teigling(64, 64, 1);
        let p = packe(&t);
        assert!(p.len() < t.len());
        let hash = |t: &[u8]| {
            let mut k = crate::Kern::neu();
            k.welt_neu(320.0, 200.0, b"T");
            assert_eq!(k.bildchen_teigling(t), 1);
            k.bild(1);
            (k.hash_szene(), k.hash_paket())
        };
        assert_eq!(hash(&t), hash(&p));
        let mut k = crate::Kern::neu();
        k.welt_neu(320.0, 200.0, b"T");
        assert_eq!(k.bildchen_teigling(&p[..p.len() - 3]), -2);
        assert_eq!(k.fehler_code(), 61);
        k.fehler_neu();
        assert_eq!(k.modell_teig(&p[..p.len() - 3]), -2);
        assert_eq!(k.fehler_code(), 63);
    }
}
