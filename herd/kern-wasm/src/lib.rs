//! Wasm-Hülle des Herd-Kerns: die Exporte des Herd-ABI (herd/README.md), keine Importe, eigener kleiner Allocator.
//! Jeder Export ruft genau die gleichnamige Methode von `herd_kern::Kern`.
//! Wird nur für `wasm32v1-none` gebaut (`node herd/baue.js`); nativ ist die Crate leer.

#![cfg_attr(target_arch = "wasm32", no_std)]

#[cfg(target_arch = "wasm32")]
mod wasm {
    extern crate alloc;

    use alloc::vec::Vec;
    use core::alloc::{GlobalAlloc, Layout};
    use core::cell::UnsafeCell;
    use herd_kern::Kern;

    // ---------------- Allocator: Nachschub per memory.grow ----------------
    // Klein (bis 64 KiB): Größenklassen 2^k mit Freilisten. Groß: ganze Speicherseiten, freie Stücke nach Adresse geordnet und mit
    // ihren Nachbarn verschmolzen (K-220) – ein Bild von 37 MiB belegt 37 und nicht 64, und sein Platz taugt danach für anderes.

    const KLASSEN: usize = 32;
    const SEITE: usize = 65536;

    struct Halde {
        frei: [usize; KLASSEN],
        zeiger: usize,
        ende: usize,
        /// erstes freies großes Stück (0 = keins), siehe `Stueck`
        gross: usize,
    }

    /// Kopf eines freien großen Stücks, steht in ihm selbst
    struct Stueck {
        groesse: usize,
        naechstes: usize,
    }

    struct Alloc(UnsafeCell<Halde>);
    unsafe impl Sync for Alloc {}

    #[global_allocator]
    static ALLOC: Alloc = Alloc(UnsafeCell::new(Halde { frei: [0; KLASSEN], zeiger: 0, ende: 0, gross: 0 }));

    fn klasse(l: &Layout) -> usize {
        let g = if l.size() > l.align() { l.size() } else { l.align() };
        let g = if g < 16 { 16 } else { g };
        (usize::BITS - (g - 1).leading_zeros()) as usize
    }

    /// Größe in Seiten (Bytes), wenn der Block zu den großen gehört, sonst `None`
    fn seiten_groesse(l: &Layout) -> Option<usize> {
        (l.size() > SEITE && l.align() <= SEITE).then(|| l.size().div_ceil(SEITE) * SEITE)
    }

    impl Halde {
        unsafe fn stueck(p: usize) -> &'static mut Stueck {
            &mut *(p as *mut Stueck)
        }

        /// Das knappste freie Stück nehmen (Rest bleibt frei), sonst Speicher holen – so viel, wie dem letzten freien Stück fehlt.
        unsafe fn gross_neu(&mut self, g: usize) -> usize {
            let (mut vor, mut p) = (0, self.gross);
            let (mut beste, mut beste_vor, mut beste_groesse) = (0, 0, usize::MAX);
            let (mut letztes, mut letztes_vor) = (0, 0);
            while p != 0 {
                let s = Self::stueck(p);
                if s.groesse >= g && s.groesse < beste_groesse {
                    (beste, beste_vor, beste_groesse) = (p, vor, s.groesse);
                }
                (letztes, letztes_vor) = (p, vor);
                (vor, p) = (p, s.naechstes);
            }
            if beste == 0 {
                let ende = core::arch::wasm32::memory_size(0) * SEITE;
                let schon = if letztes != 0 && letztes + Self::stueck(letztes).groesse == ende { Self::stueck(letztes).groesse } else { 0 };
                if core::arch::wasm32::memory_grow(0, (g - schon) / SEITE) == usize::MAX {
                    return 0;
                }
                if schon == 0 {
                    return ende;
                }
                self.verkette(letztes_vor, 0);
                return letztes;
            }
            let danach = Self::stueck(beste).naechstes;
            if beste_groesse > g {
                let rest = beste + g;
                *Self::stueck(rest) = Stueck { groesse: beste_groesse - g, naechstes: danach };
                self.verkette(beste_vor, rest);
            } else {
                self.verkette(beste_vor, danach);
            }
            beste
        }

        unsafe fn verkette(&mut self, vor: usize, p: usize) {
            if vor == 0 {
                self.gross = p;
            } else {
                Self::stueck(vor).naechstes = p;
            }
        }

        unsafe fn gross_frei(&mut self, p: usize, g: usize) {
            let (mut vor, mut nach) = (0, self.gross);
            while nach != 0 && nach < p {
                (vor, nach) = (nach, Self::stueck(nach).naechstes);
            }
            let mut neu = Stueck { groesse: g, naechstes: nach };
            if nach != 0 && p + g == nach {
                let s = Self::stueck(nach);
                neu = Stueck { groesse: g + s.groesse, naechstes: s.naechstes };
            }
            if vor != 0 && vor + Self::stueck(vor).groesse == p {
                let s = Self::stueck(vor);
                s.groesse += neu.groesse;
                s.naechstes = neu.naechstes;
            } else {
                *Self::stueck(p) = neu;
                self.verkette(vor, p);
            }
        }
    }

    unsafe impl GlobalAlloc for Alloc {
        unsafe fn alloc(&self, l: Layout) -> *mut u8 {
            let h = &mut *self.0.get();
            if let Some(g) = seiten_groesse(&l) {
                return h.gross_neu(g) as *mut u8;
            }
            let k = klasse(&l);
            if k >= KLASSEN {
                return core::ptr::null_mut();
            }
            if h.frei[k] != 0 {
                let p = h.frei[k];
                h.frei[k] = *(p as *const usize);
                return p as *mut u8;
            }
            let groesse = 1usize << k;
            let ausr = if groesse < 4096 { groesse } else { 4096 };
            let mut p = (h.zeiger + ausr - 1) & !(ausr - 1);
            if p + groesse > h.ende || h.ende == 0 {
                let noetig = groesse + ausr;
                let seiten = noetig.div_ceil(SEITE);
                let alt = core::arch::wasm32::memory_grow(0, seiten);
                if alt == usize::MAX {
                    return core::ptr::null_mut();
                }
                let basis = alt * SEITE;
                if basis != h.ende {
                    h.zeiger = basis;
                }
                h.ende = basis + seiten * SEITE;
                p = (h.zeiger + ausr - 1) & !(ausr - 1);
                if p + groesse > h.ende {
                    return core::ptr::null_mut();
                }
            }
            h.zeiger = p + groesse;
            p as *mut u8
        }
        unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
            let h = &mut *self.0.get();
            if let Some(g) = seiten_groesse(&l) {
                h.gross_frei(p as usize, g);
                return;
            }
            let k = klasse(&l);
            *(p as *mut usize) = h.frei[k];
            h.frei[k] = p as usize;
        }
        unsafe fn realloc(&self, p: *mut u8, l: Layout, neu: usize) -> *mut u8 {
            let nl = Layout::from_size_align_unchecked(neu, l.align());
            let (alt_g, neu_g) = (seiten_groesse(&l), seiten_groesse(&nl));
            if alt_g == neu_g && (alt_g.is_some() || klasse(&nl) == klasse(&l)) {
                return p;
            }
            let q = self.alloc(nl);
            if !q.is_null() {
                let n = if l.size() < neu { l.size() } else { neu };
                core::ptr::copy_nonoverlapping(p, q, n);
                self.dealloc(p, l);
            }
            q
        }
    }

    #[panic_handler]
    fn panik(_: &core::panic::PanicInfo) -> ! {
        core::arch::wasm32::unreachable()
    }

    // ---------------- Zustand ----------------

    struct Zustand {
        kern: Option<Kern>,
        /// Austauschpuffer für Texte/Listen (8-Byte-ausgerichtet)
        puffer: Vec<u64>,
    }
    struct Global(UnsafeCell<Zustand>);
    unsafe impl Sync for Global {}
    static Z: Global = Global(UnsafeCell::new(Zustand { kern: None, puffer: Vec::new() }));

    fn z() -> &'static mut Zustand {
        unsafe { &mut *Z.0.get() }
    }
    fn k() -> &'static mut Kern {
        z().kern.get_or_insert_with(Kern::neu)
    }
    fn b<'a>(p: i32, l: i32) -> &'a [u8] {
        if l <= 0 || p == 0 {
            &[]
        } else {
            unsafe { core::slice::from_raw_parts(p as usize as *const u8, l as usize) }
        }
    }
    fn bm<'a>(p: i32, l: i32) -> &'a mut [u8] {
        if l <= 0 || p == 0 {
            &mut []
        } else {
            unsafe { core::slice::from_raw_parts_mut(p as usize as *mut u8, l as usize) }
        }
    }
    fn zahlen(p: i32, n: i32) -> Vec<f64> {
        b(p, n.max(0) * 8).chunks_exact(8).map(|c| f64::from_le_bytes([c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7]])).collect()
    }
    fn ids(p: i32, n: i32) -> Vec<u32> {
        b(p, n.max(0) * 4).chunks_exact(4).map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect()
    }
    /// Text-Ausgabe mit Retry (K-013): passt er nicht, wird nichts geschrieben.
    fn text_aus(t: &[u8], p: i32, kap: i32) -> i32 {
        if t.len() as i64 <= kap as i64 {
            bm(p, t.len() as i32).copy_from_slice(t);
        }
        t.len() as i32
    }
    fn ids_aus(v: &[u32], p: i32) {
        let ziel = bm(p, v.len() as i32 * 4);
        for (i, x) in v.iter().enumerate() {
            ziel[i * 4..i * 4 + 4].copy_from_slice(&x.to_le_bytes());
        }
    }

    fn zahlen_aus(v: &[f64], p: i32) {
        let ziel = bm(p, v.len() as i32 * 8);
        for (i, x) in v.iter().enumerate() {
            ziel[i * 8..i * 8 + 8].copy_from_slice(&x.to_le_bytes());
        }
    }

    /// Ab dieser Länge ist ein Teig groß (Bytes)
    const TEIG_GROSS: i32 = 1 << 20;
    /// Nach einem großen Teig den Austauschpuffer hergeben: Sein Platz reicht dann für das Bildpaket mit denselben Bildern (K-220)
    fn mit_teig(l: i32, f: impl FnOnce() -> i32) -> i32 {
        let r = f();
        if l > TEIG_GROSS {
            z().puffer = Vec::new();
        }
        r
    }

    macro_rules! export {
        ($(fn $name:ident($($a:ident: $t:ty),*) -> $r:ty $body:block)*) => {
            $(
                #[no_mangle]
                pub extern "C" fn $name($($a: $t),*) -> $r $body
            )*
        };
    }

    export! {
        fn abi_version() -> i32 { 1 }
        fn puffer(laenge: i32) -> i32 {
            let p = &mut z().puffer;
            let n = (laenge.max(0) as usize).div_ceil(8).max(1);
            if p.len() < n {
                if laenge > TEIG_GROSS {
                    // Neu statt vergrößert: sonst lägen alter und neuer Puffer zugleich im Speicher. Mit Zugabe, damit nach
                    // mit_teig das Bildpaket (dieselben Bilder und die Szene) in genau diese Lücke passt
                    *p = Vec::new();
                    p.reserve_exact(n + (2 << 20) / 8);
                }
                p.resize(n, 0);
            }
            p.as_mut_ptr() as usize as i32
        }

        fn fehler_art() -> i32 { k().fehler_art() }
        fn fehler_code() -> i32 { k().fehler_code() }
        fn fehler_neu() -> i32 { k().fehler_neu() }
        fn fehler_text(p: i32, kap: i32) -> i32 { text_aus(k().fehler_text().as_bytes(), p, kap) }
        fn melde_typfehler(typ: i32, feld: i32, p: i32, l: i32) -> i32 { k().melde_typfehler(typ, feld, b(p, l)) }

        fn welt_neu(breite: f64, hoehe: f64, p: i32, l: i32) -> i32 { k().welt_neu(breite, hoehe, b(p, l)) }
        fn welt_groesse(breite: f64, hoehe: f64) -> i32 { k().welt_groesse(breite, hoehe) }
        fn welt_titel(p: i32, l: i32) -> i32 { k().welt_titel(b(p, l)) }
        fn welt_hintergrund(p: i32, l: i32) -> i32 { k().welt_hintergrund(b(p, l)) }
        fn welt_himmel(op: i32, ol: i32, up: i32, ul: i32) -> i32 { k().welt_himmel(b(op, ol), b(up, ul)) }
        fn welt_umgebung(p: i32, l: i32, staerke: f64) -> i32 { k().welt_umgebung(b(p, l), staerke) }
        fn welt_nebel(p: i32, l: i32, von: f64, bis: f64) -> i32 { k().welt_nebel(b(p, l), von, bis) }
        fn welt_hole(was: i32) -> f64 { k().welt_hole(was) }

        fn teil_neu(raum: i32) -> i32 { k().teil_neu(raum) }
        fn teil_entferne(teil: i32) -> i32 { k().teil_entferne(teil) }
        fn teil_kopie(teil: i32) -> i32 { k().teil_kopie(teil) }
        fn teil_haenge(teil: i32, an: i32) -> i32 { k().teil_haenge(teil, an) }
        fn teil_kinder(teil: i32, p: i32, kap: i32) -> i32 {
            let mut v = alloc::vec![0u32; kap.max(0) as usize];
            let n = k().teil_kinder(teil, &mut v);
            if n >= 0 && n <= kap { ids_aus(&v[..n as usize], p); }
            n
        }
        fn teil_setze(teil: i32, feld: i32, wert: f64) -> i32 { k().teil_setze(teil, feld, wert) }
        fn teil_hole(teil: i32, feld: i32) -> f64 { k().teil_hole(teil, feld) }
        fn teil_lage(teil: i32, x: f64, y: f64, zz: f64) -> i32 { k().teil_lage(teil, x, y, zz) }
        fn teil_verschiebe(teil: i32, x: f64, y: f64, zz: f64) -> i32 { k().teil_verschiebe(teil, x, y, zz) }
        fn teil_groesse(teil: i32, x: f64, y: f64, zz: f64) -> i32 { k().teil_groesse(teil, x, y, zz) }
        fn teil_schaue(teil: i32, x: f64, y: f64, zz: f64) -> i32 { k().teil_schaue(teil, x, y, zz) }
        fn teil_trifft(a: i32, bb: i32) -> i32 { k().teil_trifft(a, bb) }

        fn komp_neu(typ: i32) -> i32 { k().komp_neu(typ) }
        fn komp_haenge(komp: i32, teil: i32) -> i32 { k().komp_haenge(komp, teil) }
        fn komp_loese(komp: i32) -> i32 { k().komp_loese(komp) }
        fn komp_von(teil: i32, typ: i32) -> i32 { k().komp_von(teil, typ) }
        fn komp_info(komp: i32, was: i32) -> i32 { k().komp_info(komp, was) }
        fn typ_nummer(p: i32, l: i32) -> i32 { k().typ_nummer(b(p, l)) }
        fn feld_nummer(typ: i32, p: i32, l: i32) -> i32 { k().feld_nummer(typ, b(p, l)) }

        fn setze_zahl(komp: i32, feld: i32, wert: f64) -> i32 { k().setze_zahl(komp, feld, wert) }
        fn hole_zahl(komp: i32, feld: i32) -> f64 { k().hole_zahl(komp, feld) }
        fn setze_text(komp: i32, feld: i32, p: i32, l: i32) -> i32 { k().setze_text(komp, feld, b(p, l)) }
        fn hole_text(komp: i32, feld: i32, p: i32, kap: i32) -> i32 { k().hole_text(komp, feld, bm(p, kap)) }
        fn setze_liste(komp: i32, feld: i32, p: i32, n: i32) -> i32 { k().setze_liste(komp, feld, &ids(p, n)) }
        fn hole_liste(komp: i32, feld: i32, p: i32, kap: i32) -> i32 {
            let mut v = alloc::vec![0u32; kap.max(0) as usize];
            let n = k().hole_liste(komp, feld, &mut v);
            if n >= 0 && n <= kap { ids_aus(&v[..n as usize], p); }
            n
        }

        fn setze_zahlen(komp: i32, feld: i32, p: i32, n: i32) -> i32 { k().setze_zahlen(komp, feld, &zahlen(p, n)) }
        fn hole_zahlen(komp: i32, feld: i32, p: i32, kap: i32) -> i32 {
            let mut v = alloc::vec![0f64; kap.max(0) as usize];
            let n = k().hole_zahlen(komp, feld, &mut v);
            if n >= 0 && n <= kap { zahlen_aus(&v[..n as usize], p); }
            n
        }

        fn form_grund(art: i32, teile: f64, dicke: f64) -> i32 { k().form_grund(art, teile, dicke) }
        fn form_eigene(pp: i32, pn: i32, dp: i32, dn: i32, glatt: i32) -> i32 { k().form_eigene(&zahlen(pp, pn), &zahlen(dp, dn), glatt) }
        fn bildchen_neu(zp: i32, zl: i32, fp: i32, fl: i32) -> i32 { k().bildchen_neu(b(zp, zl), b(fp, fl)) }
        fn bildchen_rgba(breite: i32, hoehe: i32, p: i32) -> i32 { k().bildchen_rgba(breite, hoehe, b(p, breite.max(0).saturating_mul(hoehe.max(0)).saturating_mul(4))) }
        fn bildchen_quelle(p: i32, l: i32, nebenbei: i32) -> i32 { mit_teig(l, || k().bildchen_quelle(b(p, l), nebenbei)) }
        fn bildchen_fertig(id: i32, jetzt: i32) -> i32 { k().bildchen_fertig(id, jetzt) }
        fn bildchen_teigling(p: i32, l: i32) -> i32 { mit_teig(l, || k().bildchen_teigling(b(p, l))) }
        fn ressource_hole(id: i32, was: i32) -> f64 { k().ressource_hole(id, was) }
        // Modelle (H-K16)
        fn bildchen_entlade(id: i32) -> i32 { k().bildchen_entlade(id) }
        fn modell_entlade(id: i32) -> i32 { k().modell_entlade(id) }
        fn modell_teig(p: i32, l: i32) -> i32 { mit_teig(l, || k().modell_teig(b(p, l))) }
        fn modell_teil(id: i32, x: f64, y: f64, zz: f64) -> i32 { k().modell_teil(id, x, y, zz) }
        fn modell_info(id: i32, was: i32) -> f64 { k().modell_info(id, was) }
        fn modell_text(id: i32, was: i32, i: i32, p: i32, kap: i32) -> i32 { k().modell_text(id, was, i, bm(p, kap)) }
        fn teil_finde(teil: i32, p: i32, l: i32) -> i32 { k().teil_finde(teil, b(p, l)) }

        fn eingabe(maus_x: f64, maus_y: f64, knoepfe: i32) -> i32 { k().eingabe(maus_x, maus_y, knoepfe) }
        fn takt() -> i32 { k().takt() }
        fn bild(bildnummer: i32) -> i32 { k().bild(bildnummer) }
        fn bild_zeiger() -> i32 { k().paket().as_ptr() as usize as i32 }
        fn klangbild(p: i32, kap: i32) -> i32 {
            let mut v = alloc::vec![0f64; kap.max(0) as usize];
            let n = k().klangbild(&mut v);
            if n <= kap { zahlen_aus(&v[..n as usize], p); }
            n
        }
        fn paket_voll() -> i32 { k().paket_voll() }
        fn hash_szene(p: i32) -> i32 { let h = k().hash_szene(); text_aus(&herd_kern::hash::hex(h), p, 16) }
        fn hash_paket(p: i32) -> i32 { let h = k().hash_paket(); text_aus(&herd_kern::hash::hex(h), p, 16) }
        fn schema_json(p: i32, kap: i32) -> i32 { text_aus(k().schema_json().as_bytes(), p, kap) }
    }
}
