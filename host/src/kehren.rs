//! Aufräumen (K-218): Quelltext der Laufzeit (laufzeit/src/kehren.rs) über dem Speicher des Programms, jeder Zugriff geprüft.

#[path = "../../laufzeit/src/kehren.rs"]
#[allow(dead_code)] // `hole` und Köpfe braucht nur die Laufzeit
mod gemeinsam;
pub use gemeinsam::kehre;

/// Zugriffe daneben lesen 0 bzw. schreiben nichts und werden gemerkt; das Programm endet dann mit einem Fehler.
pub struct Geprueft<'a> {
    m: &'a mut [u8],
    daneben: std::cell::Cell<bool>,
}
impl<'a> Geprueft<'a> {
    pub fn neu(m: &'a mut [u8]) -> Self {
        Geprueft { m, daneben: false.into() }
    }
    pub fn daneben(&self) -> bool {
        self.daneben.get()
    }
}
impl gemeinsam::Speicher for Geprueft<'_> {
    #[inline(always)]
    fn w(&self, a: u32) -> u32 {
        match self.m.get(a as usize..a as usize + 4) {
            Some(b) => u32::from_le_bytes([b[0], b[1], b[2], b[3]]),
            None => {
                self.daneben.set(true);
                0
            }
        }
    }
    #[inline(always)]
    fn setze(&mut self, a: u32, x: u32) {
        match self.m.get_mut(a as usize..a as usize + 4) {
            Some(b) => b.copy_from_slice(&x.to_le_bytes()),
            None => self.daneben.set(true),
        }
    }
    fn fuelle(&mut self, a: u32, n: u32, b: u8) {
        match self.m.get_mut(a as usize..a as usize + n as usize) {
            Some(s) => s.fill(b),
            None => self.daneben.set(true),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::gemeinsam::Speicher;
    use super::*;

    /// Halde aus Blöcken [(Merker, Inhalt)] ab 64, Wurzel bei 0, Auftrag hinter der Karte
    fn halde(bloecke: &[(u32, Vec<u32>)], wurzeln: &[u32]) -> (Vec<u8>, Vec<u32>, u32) {
        let mut w: Vec<u32> = wurzeln.to_vec();
        w.resize(16, 0);
        let mut wo = Vec::new();
        for (merker, inhalt) in bloecke {
            wo.push(w.len() as u32 * 4 + 8);
            w.extend([(inhalt.len() as u32 * 4 + 8) | merker, 0]);
            w.extend(inhalt);
        }
        let ende = w.len() as u32 * 4;
        w.resize(w.len() + 64, 0);
        let auftrag = w.len() as u32 * 4;
        w.extend([64, ende, ende, 0, 1, 0, 64]);
        (w.iter().flat_map(|x| x.to_le_bytes()).collect(), wo, auftrag)
    }

    #[test]
    fn haelt_nur_erreichte_bloecke() {
        // 0 → 2 (mitten hinein); 1 niemand; 3 nur aus einem Blatt; 4 ↔ 5 Ring ohne Wurzel
        let bloecke = |z: &[u32]| vec![(0, vec![z[2] + 8, 0]), (0, vec![7; 6]), (1, vec![z[3], 0, 0, 0]), (0, vec![1, 2]), (0, vec![z[5], 0]), (0, vec![z[4], 0])];
        let (_, wo, _) = halde(&bloecke(&[0; 6]), &[]);
        let (mut m, _, a) = halde(&bloecke(&wo), &[wo[0]]);
        let mut s = Geprueft::neu(&mut m);
        assert!(kehre(&mut s, a) && !s.daneben());
        assert_eq!((s.w(a), s.w(a + 4), s.w(a + 8)), (wo[1] - 8, wo[3] - 8, 16 + 24), "Lücke = Block 1, Spitze nach Block 2, zwei überleben");
        assert_eq!((s.w(wo[1] - 8), s.w(wo[1] - 4)), (32, 2));
        assert_eq!((s.w(wo[2]), s.w(wo[2] - 4)), (wo[3], 0), "Inhalt bleibt, Zustand zurückgesetzt");
    }

    #[test]
    fn beschaedigter_speicher_ist_ein_fehler() {
        let (mut m, _, a) = halde(&[(0, vec![0, 0])], &[]);
        m[64] = 0;
        assert!(!kehre(&mut Geprueft::neu(&mut m), a), "Block der Größe 0");
        let mut s = Geprueft::neu(&mut m);
        kehre(&mut s, 1 << 30);
        assert!(s.daneben());
    }
}
