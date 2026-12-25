//! Schritte/Budgets, Ofen, Teig, Lieferung, Zustellung, Kühlschrank, Eingabe, Zufall.

use crate::klassen::*;
use crate::namen::*;
use crate::ops::*;
use crate::std_m::{a, arg};
use crate::text::*;
use crate::wert::*;
use crate::{sig, z};
use alloc::vec::Vec;

// ---------------------------------------------------------------- Schritte & Budgets
pub struct Frame { pub id: u32, pub ofen: bool, pub ende: f64, pub zwischen: W, pub tot: bool }
pub static mut FRAMES: Vec<Frame> = Vec::new();
static mut FRAME_NR: u32 = 0;

/// K-087: P0002 bezieht sich auf schritte − LIMIT_BASIS (neu gesetzt bei jedem Theke-Rückruf)
pub static mut LIMIT_BASIS: f64 = 0.0;

pub fn neu_grenze() {
    let mut g = unsafe { LIMIT_BASIS } + z().limit;
    unsafe {
        for fr in FRAMES.iter() { if !fr.tot { let x = fr.ende - z().offset; if x < g { g = x; } } }
    }
    z().grenze = g;
}

pub fn grenze_erreicht() {
    if z().schritte > unsafe { LIMIT_BASIS } + z().limit { setze_sig(SIG_LIMIT); return; }
    let uhr = z().schritte + z().offset;
    unsafe {
        for i in 0..FRAMES.len() {
            if !FRAMES[i].tot && uhr > FRAMES[i].ende {
                for j in i..FRAMES.len() { FRAMES[j].tot = true; }
                neu_grenze();
                BUDGET_FRAME = FRAMES[i].id;
                setze_sig(SIG_BUDGET);
                return;
            }
        }
    }
    neu_grenze();
}

/// Langsamer Pfad der Schrittprüfung: das Programm hat `schritte += k` gerechnet und `schritte > grenze` gesehen.
/// flags & 1: das Bündel beginnt mit einer Anweisung (deren Position `pos_neu` erst nach dem ersten Schritt gilt).
#[no_mangle]
pub extern "C" fn rt_grenze(k: i32, flags: i32, pos_neu: i32) {
    let zz = z();
    let s0 = zz.schritte - k as f64;
    let g = crate::zahl::floor(zz.grenze);
    let mut s = g + 1.0;
    if s < s0 + 1.0 { s = s0 + 1.0; }
    if s > zz.schritte { s = zz.schritte; }
    if flags & 1 != 0 && s > s0 + 1.0 { zz.pos = pos_neu; }
    zz.schritte = s;
    grenze_erreicht();
    // nicht überschritten (veraltete Grenze): restliche Schritte nachtragen
    if zz.sig == 0 {
        let rest = (s0 + k as f64) - s;
        if rest > 0.0 {
            zz.schritte = s0 + k as f64;
            if zz.schritte > zz.grenze { rt_grenze(rest as i32, 0, pos_neu); }
        }
        if flags & 1 != 0 && zz.sig == 0 { zz.pos = pos_neu; }
    }
}

pub fn push_frame(ofen: bool, budget: f64) -> u32 {
    unsafe {
        FRAME_NR += 1;
        let id = FRAME_NR;
        FRAMES.push(Frame { id, ofen, ende: z().schritte + z().offset + budget, zwischen: KARTON, tot: false });
        neu_grenze();
        id
    }
}
pub fn pop_frame(id: u32) {
    unsafe {
        if let Some(i) = FRAMES.iter().rposition(|f| f.id == id) { FRAMES.remove(i); }
    }
    neu_grenze();
}
fn frame(id: u32) -> Option<&'static mut Frame> { unsafe { FRAMES.iter_mut().find(|f| f.id == id) } }

pub fn zwischenstand(w: W) {
    // in einer Küche zählen nur Öfen, die in der Küche geöffnet wurden (SPEC §17.2)
    unsafe {
        let basis = crate::kueche::FRAME_BASIS as usize;
        let mut i = FRAMES.len();
        while i > basis { i -= 1; if FRAMES[i].ofen { FRAMES[i].zwischen = w; break; } }
    }
}

// ---------------------------------------------------------------- Ofen
// K-127: nur ein Zeitbudget, Budget = floor(zeit_ms)
struct OfenRec { zeit_ms: f64, start_uhr: f64, z0: i32, frame: u32, budget: f64 }
static mut OEFEN: Vec<OfenRec> = Vec::new();

/// Vor dem Ofen: Argumente prüfen (Würfe hier sind NICHT vom eigenen verbrannt fangbar). Liefert Ofen-ID.
/// K-127: `zeit` = Positionsargument 0 bzw. `zeit:`.
#[no_mangle]
pub extern "C" fn rt_ofen_vor(zeit: W) -> i32 {
    let zeit = if zeit == UNDEF || zeit == KARTON { dauer(60000.0) } else { zeit };
    let zeit_ms = match dauer_ms_pruefen(zeit, "ofen(zeit: …)") { Some(x) => x, None => return -1 };
    unsafe {
        OEFEN.push(OfenRec { zeit_ms, start_uhr: z().schritte + z().offset, z0: z().pos, frame: 0, budget: 0.0 });
        (OEFEN.len() - 1) as i32
    }
}
/// Im äußeren try: Frame anlegen
#[no_mangle]
pub extern "C" fn rt_ofen_an(id: i32) {
    let o = unsafe { &mut OEFEN[id as usize] };
    o.budget = crate::zahl::floor(o.zeit_ms);
    o.frame = push_frame(true, o.budget);
}
/// Nach dem Block (auch bei Signal). Rückgabe 1 = roh-Zweig ausführen.
#[no_mangle]
pub extern "C" fn rt_ofen_aus(id: i32, hat_roh: i32) -> i32 {
    let o = unsafe { &mut OEFEN[id as usize] };
    if o.frame == 0 { return 0; } // kein Frame angelegt
    let mut r = 0;
    let fr_id = o.frame;
    unsafe {
        if crate::ZUSTAND.sig == SIG_BUDGET && BUDGET_FRAME == fr_id {
            z().pos = o.z0;
            crate::ZUSTAND.sig = 0;
            if hat_roh != 0 {
                let zw = frame(fr_id).map(|f| f.zwischen).unwrap_or(KARTON);
                let d = dauer(z().schritte + z().offset - o.start_uhr);
                OFEN_ROH = neu_w(Roh { art: A_ROH, _r: 0, teil: zw, zeit: d });
                r = 1;
            } else {
                let mut t = Tb::neu();
                t.s("Zu lange im Ofen: Budget von ").n(o.budget).s(" Schritten überschritten.");
                wirf_tb(K_VERBRANNT, &t);
            }
        }
    }
    pop_frame(fr_id);
    r
}
pub static mut OFEN_ROH: W = KARTON;
#[no_mangle]
pub extern "C" fn rt_ofen_roh() -> W { unsafe { OFEN_ROH } }
#[no_mangle]
pub extern "C" fn rt_ofen_ende(id: i32) { unsafe { OEFEN.truncate(id as usize); } }

// ---------------------------------------------------------------- Teig, Lieferung, Zustellung, …
pub static mut LIEFERUNGEN: Vec<W> = Vec::new();
pub static mut LIEFER_NR: u32 = 0;

pub fn bestelle(f: W) -> W {
    unsafe {
        LIEFER_NR += 1;
        let l = neu_w(Lief { art: A_LIEF, nr: LIEFER_NR, fnw: f, prio: 0.0, zust: KARTON, rueckruf: KARTON });
        LIEFERUNGEN.push(l);
        l
    }
}

fn zustellung(p: bool, w: W, fehler: W, fpos: i32) -> W {
    neu_w(Zust { art: A_ZUST, puenktlich: p as u32, wert: w, fehler, fzeile: 0, fpos })
}

fn liefere(l: W, budget: f64, knoten: i32) -> W {
    let fr = push_frame(false, budget);
    let fnw = obj::<Lief>(l).fnw;
    let v = rufe(fnw, &[], &[], knoten);
    let zs;
    unsafe {
        let s = crate::ZUSTAND.sig;
        if s == 0 { zs = zustellung(true, v, KARTON, 0); }
        else if s == SIG_BUDGET && BUDGET_FRAME == fr { crate::ZUSTAND.sig = 0; zs = zustellung(false, KARTON, KARTON, 0); }
        else if s == SIG_ANANAS { crate::ZUSTAND.sig = 0; zs = zustellung(true, KARTON, WURF_OBJ, WURF_POS); }
        else { pop_frame(fr); return KARTON; }
    }
    pop_frame(fr);
    obj::<Lief>(l).zust = zs;
    zs
}

/// Eintrag der Warteschlange für die wennDa-Phase. K-127: höchste Priorität zuerst, Gleichstand in Bestellreihenfolge.
struct Wartend { prio: f64, nr: u32, l: W }
impl Ord for Wartend {
    fn cmp(&self, b: &Self) -> core::cmp::Ordering { self.prio.partial_cmp(&b.prio).unwrap_or(core::cmp::Ordering::Equal).then(b.nr.cmp(&self.nr)) }
}
impl PartialOrd for Wartend { fn partial_cmp(&self, b: &Self) -> Option<core::cmp::Ordering> { Some(self.cmp(b)) } }
impl PartialEq for Wartend { fn eq(&self, b: &Self) -> bool { self.cmp(b).is_eq() } }
impl Eq for Wartend {}
/// None = die Phase läuft noch nicht
static mut SCHLANGE: Option<alloc::collections::BinaryHeap<Wartend>> = None;

/// `NaN` ist keine Rangfolge: zählt wie −∞ (Interpreter ebenso)
fn rang(prio: f64) -> f64 { if prio != prio { f64::NEG_INFINITY } else { prio } }
/// In der wennDa-Phase: Lieferung (neu) einreihen, wenn sie einen Rückruf hat und offen ist. Überholte Einträge verwirft die
/// Phase beim Entnehmen. (In einer Küche nie: deren Lieferungen verfallen, die Schlange gehört der Hauptküche.)
fn einreihen(l: W) {
    let li = obj::<Lief>(l);
    if li.rueckruf == KARTON || li.zust != KARTON || crate::in_kueche() { return; }
    if let Some(q) = unsafe { SCHLANGE.as_mut() } { q.push(Wartend { prio: rang(li.prio), nr: li.nr, l }); }
}

pub fn lieferungen_nach_ende() {
    if sig() { return; }
    unsafe {
        SCHLANGE = Some(alloc::collections::BinaryHeap::new());
        for &l in LIEFERUNGEN.iter() { einreihen(l); }
    }
    loop {
        if sig() { return; }
        let w = match unsafe { SCHLANGE.as_mut().and_then(|q| q.pop()) } { None => return, Some(w) => w };
        let l = w.l;
        let li = obj::<Lief>(l);
        if li.rueckruf == KARTON || li.zust != KARTON || rang(li.prio) != w.prio { continue; }
        let v = rufe(obj::<Lief>(l).fnw, &[], &[], 0);
        if sig() { return; }
        obj::<Lief>(l).zust = zustellung(true, v, KARTON, 0);
        rufe(obj::<Lief>(l).rueckruf, &[v], &[], 0);
    }
}

fn wirf_zust_fehler(zs: &Zust) { wirf_obj(zs.fehler, zs.fpos); }

pub fn pf_methode(o: W, id: u32, pos: &[W], ben: &Ben, knoten: i32) -> W {
    match art(o) {
        A_TEIG => {
            let t = obj::<Teig>(o);
            match id {
                N_GEHENLASSEN => {
                    if crate::kueche::wache(o, crate::kueche::T_TEIG) { return KARTON; }
                    if t.fertig == 0 { let w = rufe(t.fnw, &[], &[], knoten); if sig() { return KARTON; } let t = obj::<Teig>(o); t.wert = w; t.fertig = 1; }
                    obj::<Teig>(o).auf = 1;
                    o
                }
                N_BACKEN => {
                    if t.fertig == 0 && crate::kueche::wache(o, crate::kueche::T_TEIG) { return KARTON; }
                    if t.auf == 0 { crate::start::warnung("T0007", "Teig wird gebacken, ohne gehen gelassen worden zu sein. Das schmeckt flach.", knoten); }
                    if obj::<Teig>(o).fertig == 0 { let w = rufe(obj::<Teig>(o).fnw, &[], &[], knoten); if sig() { return KARTON; } let t = obj::<Teig>(o); t.wert = w; t.fertig = 1; }
                    obj::<Teig>(o).wert
                }
                N_ISTAUFGEGANGEN => bool_w(t.auf != 0),
                N_ALSTEXT => text(o),
                _ => crate::std_m::nicht_gefunden(o, id),
            }
        }
        A_LIEF => {
            let l = obj::<Lief>(o);
            match id {
                // K-127: Priorität ordnet nur die wennDa-Phase; der letzte Wert gilt
                N_PRIORITAET => {
                    if crate::kueche::wache(o, crate::kueche::T_LIEF) { return KARTON; }
                    let n = a(pos, 0);
                    if !ist_zahl(n) {
                        let mut t = Tb::neu(); t.s("Priorität muss eine Zahl sein, nicht "); darstellung(n, &mut t); t.s(".");
                        wirf_tb(K_TYP, &t); return KARTON;
                    }
                    l.prio = f(n);
                    einreihen(o);
                    o
                }
                N_WARTE => {
                    if l.zust != KARTON { return l.zust; }
                    if crate::kueche::wache(o, crate::kueche::T_LIEF) { return KARTON; }
                    let max = arg(pos, ben, 0, N_MAX);
                    let mut budget = f64::INFINITY;
                    if max != UNDEF && max != KARTON {
                        match dauer_ms_pruefen(max, "warte(max: …)") { Some(ms) => budget = crate::zahl::floor(ms), None => return KARTON }
                    }
                    let zs = liefere(o, budget, knoten);
                    if sig() { return KARTON; }
                    let l = obj::<Lief>(o);
                    let zz = obj::<Zust>(zs);
                    if l.rueckruf != KARTON && zz.puenktlich != 0 && zz.fehler == KARTON { rufe(l.rueckruf, &[zz.wert], &[], knoten); }
                    zs
                }
                N_WENNDA => {
                    if crate::kueche::wache(o, crate::kueche::T_LIEF) { return KARTON; }
                    // K-180: gleich hier prüfen, nicht erst beim Klingeln
                    if !ist_funktion(a(pos, 0)) { wirf_ananas(K_TYP, "wennDa() braucht eine Funktion, z. B. x -> { … }."); return KARTON; }
                    l.rueckruf = pos[0];
                    einreihen(o);
                    if l.zust != KARTON {
                        let zz = obj::<Zust>(l.zust);
                        if zz.puenktlich != 0 && zz.fehler == KARTON { rufe(l.rueckruf, &[zz.wert], &[], knoten); }
                    }
                    o
                }
                N_ISTGELIEFERT => bool_w(l.zust != KARTON),
                N_ALSTEXT => text(o),
                _ => crate::std_m::nicht_gefunden(o, id),
            }
        }
        A_ZUST => {
            let zs = obj::<Zust>(o);
            match id {
                N_PUENKTLICH => bool_w(zs.puenktlich != 0),
                N_WERT => {
                    if zs.fehler != KARTON { wirf_zust_fehler(zs); return KARTON; }
                    if zs.puenktlich == 0 { wirf_ananas(K_LIEFER, "Zu spät – die Pizza ist kalt."); return KARTON; }
                    zs.wert
                }
                N_ODERGRATIS => {
                    if zs.fehler != KARTON { wirf_zust_fehler(zs); return KARTON; }
                    if zs.puenktlich == 0 { return if pos.is_empty() { KARTON } else { pos[0] }; }
                    zs.wert
                }
                N_ALSTEXT => text(o),
                _ => crate::std_m::nicht_gefunden(o, id),
            }
        }
        A_RESTE => {
            let r = obj::<Reste>(o);
            match id { N_WERT => r.wert, N_ISTMATSCHIG => bool_w(r.matschig != 0), N_ALSTEXT => text(o), _ => crate::std_m::nicht_gefunden(o, id) }
        }
        A_ROH => {
            let r = obj::<Roh>(o);
            match id { N_TEILERGEBNIS => r.teil, N_VERBRAUCHTEZEIT => r.zeit, N_ALSTEXT => text(o), _ => crate::std_m::nicht_gefunden(o, id) }
        }
        _ => crate::std_m::nicht_gefunden(o, id),
    }
}

// ---------------------------------------------------------------- Kühlschrank
/// `halten`: Objekte, die im Schlüssel nur als Adresse stehen – solange es den Eintrag gibt, darf keine davon neu vergeben werden (muell.rs)
struct CacheEintrag { halter: u64, m: u32, h: u32, key: Vec<u8>, w: W, t: f64, halten: Vec<W> }
static mut CACHE: Vec<CacheEintrag> = Vec::new();
pub fn cache_laenge() -> u32 { unsafe { CACHE.len() as u32 } }

/// Hashindex über die CACHE-Einträge ab `basis` (offene Hashtabelle, 0 = frei, sonst Position + 1). Die Hauptküche und jede
/// Küche haben eine eigene Ebene (D12): gesucht wird von der eigenen Ebene nach außen, geschrieben nur in die eigene.
struct CacheIndex { tab: Vec<u32>, basis: u32, eltern: u32 }
static mut CACHE_INDEX: CacheIndex = CacheIndex { tab: Vec::new(), basis: 0, eltern: 0 };

/// Beginn eines Stücks: neue leere Ebene über der des Anschnitts. Der alte Kopf kommt auf den Heap der Küche; am Stückende
/// verfällt beides mit den statischen Daten (`wiederherstellen` in kueche.rs).
pub fn cache_kueche() {
    unsafe {
        let alt = core::mem::replace(&mut *core::ptr::addr_of_mut!(CACHE_INDEX), CacheIndex { tab: Vec::new(), basis: cache_laenge(), eltern: 0 });
        CACHE_INDEX.eltern = neu(alt) as *mut CacheIndex as u32;
    }
}

fn cache_hash(halter: u64, m: u32, key: &[u8]) -> u32 {
    let mut h: u64 = 0xcbf29ce484222325;
    for x in [halter, m as u64] { h = (h ^ x).wrapping_mul(0x100000001b3); }
    for &b in key { h = (h ^ b as u64).wrapping_mul(0x100000001b3); }
    (h ^ (h >> 32)) as u32
}

fn cache_in_ebene(ix: &CacheIndex, halter: u64, m: u32, h: u32, key: &[u8]) -> Option<usize> {
    if ix.tab.is_empty() { return None; }
    let maske = ix.tab.len() - 1;
    let mut p = h as usize & maske;
    while ix.tab[p] != 0 {
        let i = ix.tab[p] as usize - 1;
        let e = unsafe { &CACHE[i] };
        if e.h == h && e.halter == halter && e.m == m && e.key == key { return Some(i); }
        p = (p + 1) & maske;
    }
    None
}

fn cache_hole(halter: u64, m: u32, h: u32, key: &[u8]) -> Option<(W, f64)> {
    let mut ix = unsafe { &*core::ptr::addr_of!(CACHE_INDEX) };
    loop {
        if let Some(i) = cache_in_ebene(ix, halter, m, h, key) { return unsafe { Some((CACHE[i].w, CACHE[i].t)) }; }
        if ix.eltern == 0 { return None; }
        ix = unsafe { &*(ix.eltern as *const CacheIndex) };
    }
}

fn cache_setze(halter: u64, m: u32, h: u32, key: Vec<u8>, halten: Vec<W>, w: W) {
    let t = z().schritte + z().offset;
    let ix = unsafe { &mut *core::ptr::addr_of_mut!(CACHE_INDEX) };
    unsafe {
        if let Some(i) = cache_in_ebene(ix, halter, m, h, &key) { CACHE[i].w = w; CACHE[i].t = t; return; }
        CACHE.push(CacheEintrag { halter, m, h, key, w, t, halten });
    }
    let n = unsafe { CACHE.len() };
    let mut ab = n - 1;
    if (n - ix.basis as usize) * 2 > ix.tab.len() {
        ix.tab = alloc::vec![0; if ix.tab.is_empty() { 16 } else { ix.tab.len() * 2 }];
        ab = ix.basis as usize;
    }
    let maske = ix.tab.len() - 1;
    for i in ab..n {
        let mut p = unsafe { CACHE[i].h } as usize & maske;
        while ix.tab[p] != 0 { p = (p + 1) & maske; }
        ix.tab[p] = i as u32 + 1;
    }
}

/// Kühlschrank-Schlüssel (K-018): Text, Zahl, Wahrheitswert, karton, Dauer nach Wert; Blech, Speisekarte und die Hüllen Reste,
/// Rohling, Zustellung, Zettel nach Inhalt; alles andere nach Identität (Adresse: der Eintrag hält diese Objekte, `halten`; Einträge
/// einer Küche verfallen mit ihr). Jeder Teil hat eine Marke und feste Länge oder Längenangabe, ein schon besuchter Behälter
/// wird zum Verweis (Zyklen). Ruft nie `alsText`, kostet 0 Schritte. Gleiche Einteilung wie `cacheSchluessel` im Interpreter.
struct Schluessel { aus: Vec<u8>, halten: Vec<W>, erster: u32, besucht: Option<crate::kueche::Memo>, stapel: Vec<(W, usize)> }
impl Schluessel {
    fn marke(&mut self, c: u8, x: u32) { self.aus.push(c); self.aus.extend_from_slice(&x.to_le_bytes()); }
    // -0 = 0; NaN hat je nach Rechenweg verschiedene Bits (Vorzeichen), zählt aber als ein Wert
    fn zahl(&mut self, c: u8, x: f64) {
        let x = if x == 0.0 { 0.0 } else if x.is_nan() { f64::NAN } else { x };
        self.aus.push(c);
        self.aus.extend_from_slice(&x.to_bits().to_le_bytes());
    }
    fn identitaet(&mut self, v: W) { if ist_ptr(v) { self.halten.push(v); self.marke(b'o', p(v)); } else { self.teil(v); } }

    fn behaelter(&mut self, v: W, c: u8, x: u32) {
        // Der erste Behälter braucht noch keine Tabelle (ein flaches Blech ist der Normalfall)
        if self.erster == 0 { self.erster = p(v); } else {
            if self.erster == p(v) { self.marke(b'r', 0); return; }
            let erster = self.erster;
            let memo = self.besucht.get_or_insert_with(|| { let mut m = crate::kueche::Memo::neu(); m.setze(erster); m });
            if let Some(i) = memo.finde(p(v)) { self.marke(b'r', i); return; }
            // Kühlschrank voll: Ananas statt endloser Zyklen (der Behälter ließe sich nicht mehr merken)
            if !memo.setze(p(v)) { crate::kuehlschrank_voll(); self.stapel.clear(); return; }
        }
        self.marke(c, x);
        self.stapel.push((v, 0));
    }

    fn teil(&mut self, v: W) {
        if v == KARTON || v == UNDEF { self.aus.push(b'k'); return; }
        if ist_zahl(v) { self.zahl(b'z', f(v)); return; }
        if ist_bool(v) { self.aus.push(if v == JA { b'j' } else { b'n' }); return; }
        match art(v) {
            A_TEXT => { let b = bytes(v); self.marke(b't', b.len() as u32); self.aus.extend_from_slice(b); }
            A_DAUER => self.zahl(b'd', dauer_ms(v)),
            A_BLECH => self.behaelter(v, b'b', blech_v(v).len() as u32),
            A_KARTE => self.behaelter(v, b'm', crate::karte::karte(v).n),
            A_RESTE => self.behaelter(v, b'R', obj::<Reste>(v).matschig),
            A_ROH => self.behaelter(v, b'H', 0),
            A_ZUST => { let zs = obj::<Zust>(v); self.behaelter(v, b'Z', zs.puenktlich * 2 + (zs.fehler != KARTON) as u32) }
            crate::theke::A_ZETTEL => self.behaelter(v, b'S', 0),
            // Methodenreferenzen entstehen bei jedem Zugriff neu: Objekt + Methode statt der Referenz selbst
            A_GEBUNDEN => { let g = obj::<Gebunden>(v); self.marke(b'g', g.klasse as u32); self.marke(b'.', g.name); self.identitaet(g.obj); }
            A_NATIV => {
                let g = obj::<Nativ>(v);
                self.marke(b'f', g.name);
                if matches!(art(g.empf), A_TEXT | A_DAUER) { self.teil(g.empf); } else { self.identitaet(g.empf); }
            }
            A_KLASSE | A_ENUMT | A_REZEPTUR | A_MODUL => { self.marke(b'T', art(v)); self.marke(b'.', obj::<Ref>(v).id); }
            _ => { if ist_ptr(v) { self.halten.push(v); } self.aus.push(b'o'); self.aus.extend_from_slice(&v.to_le_bytes()); }
        }
    }

    /// i-tes Kind eines Behälters (UNDEF = gelöschter Platz einer Speisekarte), None = zu Ende
    fn kind(v: W, i: usize) -> Option<W> {
        let aus = |k: &[W]| k.get(i).copied();
        match art(v) {
            A_BLECH => aus(blech_v(v)),
            A_KARTE => { let m = crate::karte::karte(v); m.k.get(i / 2).map(|&k| if k == UNDEF || i % 2 == 0 { k } else { m.v[i / 2] }) }
            A_RESTE => aus(&[obj::<Reste>(v).wert]),
            A_ROH => { let r = obj::<Roh>(v); aus(&[r.teil, r.zeit]) }
            A_ZUST => { let zs = obj::<Zust>(v); aus(&[zs.wert, zs.fehler]) }
            _ => aus(&[obj::<crate::theke::Zettel>(v).wert]),
        }
    }
}

fn cache_schluessel(werte: &[W]) -> (Vec<u8>, Vec<W>) {
    let mut s = Schluessel { aus: Vec::new(), halten: Vec::new(), erster: 0, besucht: None, stapel: Vec::new() };
    for &w in werte {
        s.teil(w);
        while let Some(&(v, i)) = s.stapel.last() {
            match Schluessel::kind(v, i) {
                None => { s.stapel.pop(); }
                Some(k) => {
                    let oben = s.stapel.len() - 1;
                    s.stapel[oben].1 += 1;
                    if k != UNDEF || art(v) != A_KARTE { s.teil(k); }
                }
            }
        }
    }
    (s.aus, s.halten)
}

#[inline(never)]
pub fn kuehlschrank(m: u32, dies: W, pos: &[W], ben: &Ben, _knoten: i32, modus: u32) -> W {
    let me = meth(m);
    // statische Methoden kennen kein `dies` und teilen einen Cache pro Klasse (§14.10), egal worüber sie gerufen werden
    let dies = if me.statisch { KARTON } else { dies };
    let rechne = |p: &[W], b: &Ben| -> W {
        let me = meth(m);
        if !me.statisch && dies == KARTON && me.klasse >= 0 { braucht_instanz(m); return KARTON; }
        fuehre_aus(m, dies, KARTON, p, b)
    };
    let reste = |w: W, matschig: bool| -> W { neu_w(Reste { art: A_RESTE, matschig: matschig as u32, wert: w }) };
    if me.haltbar < 0.0 {
        let v = rechne(pos, ben);
        if sig() { return KARTON; }
        return if modus == 1 { reste(v, false) } else { v };
    }
    let halter: u64 = if dies != KARTON && ist_ptr(dies) { dies } else if me.klasse >= 0 { 0x1_0000_0000 | me.klasse as u64 } else { 0x2_0000_0000 };
    let geordnet: Vec<W>;
    let teile: &[W] = if ben.is_empty() { pos } else {
        let ps = &fnx(me.fnid as u32).params;
        // passen die Argumente nicht, wirft der Aufruf auch bei einem Treffer (K-180)
        let passt = ben.iter().all(|(n, _)| ps.iter().any(|p| p.name == *n)) && pos.len() <= ps.len()
            && ps.iter().skip(pos.len()).all(|p| ben.iter().any(|(n, _)| *n == p.name));
        if !passt { return rechne(pos, ben); }
        geordnet = ps.iter().enumerate().map(|(i, p)| if i < pos.len() { pos[i] } else { ben.iter().find(|(n, _)| *n == p.name).map(|x| x.1).unwrap_or(KARTON) }).collect();
        &geordnet
    };
    let (key, halten) = cache_schluessel(teile);
    if sig() { return KARTON; }
    let h = cache_hash(halter, m, &key);
    // Küchenbrigade D12: neueste Einträge zuerst; Einträge der Hauptküche werden nicht verändert (cache_setze)
    let alt = if modus == 2 { None } else { cache_hole(halter, m, h, &key) };
    if let Some((w, t)) = alt {
        if z().schritte + z().offset - t <= me.haltbar { return if modus == 1 { reste(w, false) } else { w }; }
    }
    let v = rechne(pos, ben);
    if sig() { return KARTON; }
    cache_setze(halter, m, h, key, halten, v);
    if modus == 1 { match alt { Some((w, _)) => reste(w, true), None => reste(v, false) } } else { v }
}

// ---------------------------------------------------------------- Eingabe
/// Lesepuffer für alle Zeilen; wächst nur, wenn eine Zeile nicht hineinpasst (K-013)
static mut ZEILE: Vec<u8> = Vec::new();
pub fn lies_zeile(prompt: Option<W>, art: i32) -> W {
    if let Some(p) = prompt { crate::host_schreibe(bytes(p)); }
    let puf = unsafe { &mut ZEILE };
    if puf.is_empty() { *puf = alloc::vec![0u8; 65536]; }
    loop {
        let n = crate::host_eingabe(art, prompt.map(bytes), puf);
        if n < 0 { return KARTON; }
        let n = n as usize;
        if n > puf.len() { *puf = alloc::vec![0u8; n.max(2 * puf.len())]; continue; }
        return neu_text(&puf[..n]);
    }
}
pub fn hat_mehr() -> bool { let mut leer: [u8; 0] = []; crate::host_eingabe(2, None, &mut leer) > 0 }
pub fn eingabe_zahl(zeile: W, ersatz: W) -> W {
    if sig() { return KARTON; }
    if zeile == KARTON { return if ersatz == UNDEF { KARTON } else { ersatz }; }
    match crate::zahl::zahl_aus_text(s(zeile)) {
        Some(v) => zahl(v),
        None => { let mut m = Tb::neu(); m.s("'").t(zeile).s("' ist keine Zahl."); wirf_tb(K_TYP, &m); KARTON }
    }
}

// ---------------------------------------------------------------- Zufall
static mut ZUFALL: u32 = 42;
pub fn zufall() -> f64 { crate::vorrat::global_r() }
