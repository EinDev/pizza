//! Küchenbrigade (SPEC §17, THREADS.md §4.3–§4.5): `blech.brigade(fn)`.
//!
//! Ablauf: **Anschnitt** (Zähler merken, n Saaten ziehen, Auftrag anlegen, statische Laufzeitdaten sichern,
//! `ZUSTAND.gefroren := HEAP_TOP`) → **Stücke** (je `kueche_stueck`: Küchenzustand aus dem Auftrag herstellen,
//! `fn(bᵢ)` rufen, Ergebnis/Abbruch + gepufferte Ereignisse als **Bericht** schreiben) → **Zusammenführen** (D2–D15).
//!
//! Stücke laufen entweder in Klon-Instanzen des Hosts (Import `kueche_auftrag` liefert 0, Berichte über `kueche_bericht`)
//! oder – ohne Köche (`-1`) – nacheinander in dieser Instanz („Inline-Pfad“, gleicher Code, gleicher Zustands-Reset).
//!
//! Einfrieren per Adresse: alles unterhalb `ZUSTAND.gefroren` gehört der Hauptküche (S1); jede verändernde Operation
//! prüft das als **erste** eigene Prüfung (K-101/4) und wirft sonst die `KüchenAnanas`.

use crate::klassen::*;
use crate::namen::*;
use crate::ops::*;
use crate::text::*;
use crate::wert::*;
use crate::z;
use alloc::vec::Vec;

// ---------------------------------------------------------------- Host-Importe (Gruppe `kueche`, HOST-ABI §2)
#[link(wasm_import_module = "pizza")]
extern "C" {
    fn kueche_auftrag(auftrag: u32, n: i32) -> i32;
    fn kueche_bericht(i: i32, puffer: *mut u8, kap: i32) -> i32;
}

// ---------------------------------------------------------------- Wachen (SPEC §17.3)
pub const T_BLECH: &str = "Dieses Blech gehört der Hauptküche – nimm eine kopie().";
pub const T_KARTE: &str = "Diese Speisekarte gehört der Hauptküche – ein Koch darf sie nur lesen.";
pub const T_TEIG: &str = "Dieser Teig gehört der Hauptküche – ein Koch darf ihn nur ansehen.";
pub const T_LIEF: &str = "Diese Lieferung gehört der Hauptküche – ein Koch darf sie nur ansehen.";
pub const T_ZUFALL: &str = "Dieser Zufall gehört der Hauptküche – nimm Zufall direkt oder neu Zufall().";
pub const T_CALZONE: &str = "Diese Calzone gehört der Hauptküche – ein Koch darf sie nicht aufklappen.";
pub const T_EINGABE: &str = "Bestellannahme gibt es nur in der Hauptküche.";
pub const T_THEKE: &str = "Die Theke gibt es nur in der Hauptküche.";
pub const T_ZETTEL: &str = "Zettel gibt es nur in der Hauptküche.";
pub const T_KAMMER_NEU: &str = "Neue Vorratskammern gibt es nur in der Hauptküche.";

/// Wirft die KüchenAnanas, wenn `w` ein Objekt der Hauptküche ist (true = geworfen).
#[inline]
pub fn wache(w: W, t: &str) -> bool {
    if crate::gefroren_w(w) { wirf_ananas(K_KUECHE, t); return true; }
    false
}
/// S4: nur in der Hauptküche (true = geworfen).
#[inline]
pub fn nur_hauptkueche(t: &str) -> bool {
    if crate::in_kueche() { wirf_ananas(K_KUECHE, t); return true; }
    false
}
/// `'<n>' gehört der Hauptküche – ein Koch darf es nur lesen.` (Variable, Feld, statisches Feld)
pub fn wirf_variable(name: u32) {
    let mut t = Tb::neu();
    t.s("'").name(name).s("' gehört der Hauptküche – ein Koch darf es nur lesen.");
    wirf_tb(K_KUECHE, &t);
}
/// Für den Programmcode: Zuweisung/schieb an eine Variable der Hauptküche (globale Variable, gefangene Zelle).
#[no_mangle]
pub extern "C" fn rt_kueche_var(name: u32) { wirf_variable(name_id(ptr_w(name))); }
/// `Die Vorratskammer 'x' gehört der Hauptküche – ein Koch darf nur nachsehen.` – Kammern entstehen nur in der Hauptküche.
pub fn wache_kammer(name: &[u8]) -> bool {
    if !crate::in_kueche() { return false; }
    let mut t = Tb::neu();
    t.s("Die Vorratskammer '").b(name).s("' gehört der Hauptküche – ein Koch darf nur nachsehen.");
    wirf_tb(K_KUECHE, &t);
    true
}

// ---------------------------------------------------------------- Ereignispuffer der Küche (D4/D5)
pub const EV_AUSGABE: u8 = 1;
pub const EV_SCHREIBE: u8 = 2;
pub const EV_FEHLERAUSGABE: u8 = 3;
pub const EV_LEEREN: u8 = 4;
pub const EV_WARNUNG: u8 = 5;

/// Gepufferte Ereignisse der laufenden Küche (liegt im statischen Bereich → wird je Stück zurückgesetzt).
static mut EREIGNISSE: Vec<u8> = Vec::new();
/// Methode einer W0003-Warnung (D5: „einmal pro Methode“), sonst -1; gesetzt von `rufe_decl`.
pub static mut WARN_METH: i32 = -1;
/// Basis der Rahmen (Ofen/Lieferung) der laufenden Küche: `zwischenstand` wirkt nur auf Öfen ab hier (SPEC §17.2).
pub static mut FRAME_BASIS: u32 = 0;
/// Länge der Namenstabelle beim Anschnitt: IDs darunter gelten auch in der Hauptküche (dürfen in Texte geschrieben werden).
pub static mut NAMEN_BASIS: u32 = 0;

fn pu32(b: &mut Vec<u8>, x: u32) { b.extend_from_slice(&x.to_le_bytes()); }
fn pi32(b: &mut Vec<u8>, x: i32) { b.extend_from_slice(&x.to_le_bytes()); }
fn pf64(b: &mut Vec<u8>, x: f64) { b.extend_from_slice(&x.to_bits().to_le_bytes()); }
fn pbytes(b: &mut Vec<u8>, x: &[u8]) { pu32(b, x.len() as u32); b.extend_from_slice(x); }

/// Platz für ein Ereignis mit `n` Bytes Text? Sonst ist der Kühlschrank dieser Küche voll: das Ereignis entfällt, die
/// nächste Prüfung (spätestens am Stückende) wirft die fangbare Kühlschrank-Ananas – kein Trap in `alloc_roh`.
fn ereignis_platz(n: usize) -> bool {
    unsafe {
        let (len, kap) = (EREIGNISSE.len() as u64 + n as u64 + 64, EREIGNISSE.capacity() as u64);
        if len <= kap || passt(core::cmp::max(len, kap * 2)) { return true; }
        crate::VOLL_MELDEN = true;
        false
    }
}
pub fn ereignis(art: u8, text: &[u8]) {
    if !ereignis_platz(text.len()) { return; }
    unsafe {
        EREIGNISSE.push(art);
        if art != EV_LEEREN { pbytes(&mut EREIGNISSE, text); }
    }
}
/// Warnung eines Stücks (HOST-ABI Anhang A, v2): `i32 methode, i32 zeile, i32 spalte, bytes datei (leer = null), bytes code, bytes text`
pub fn ereignis_warnung(code: &[u8], text: &[u8], dd: i32, zz: i32, ss: i32) {
    if !ereignis_platz(code.len() + text.len() + crate::start::datei_immer(dd).len()) { return; }
    unsafe {
        EREIGNISSE.push(EV_WARNUNG);
        pi32(&mut EREIGNISSE, WARN_METH);
        pi32(&mut EREIGNISSE, zz);
        pi32(&mut EREIGNISSE, ss);
        pbytes(&mut EREIGNISSE, crate::start::datei_immer(dd));
        pbytes(&mut EREIGNISSE, code);
        pbytes(&mut EREIGNISSE, text);
    }
}

// ---------------------------------------------------------------- Leser
struct Leser<'a> { b: &'a [u8], i: usize }
impl<'a> Leser<'a> {
    fn u8(&mut self) -> u8 { let x = self.b[self.i]; self.i += 1; x }
    fn u32(&mut self) -> u32 { let mut a = [0u8; 4]; a.copy_from_slice(&self.b[self.i..self.i + 4]); self.i += 4; u32::from_le_bytes(a) }
    fn i32(&mut self) -> i32 { self.u32() as i32 }
    fn u64(&mut self) -> u64 { let mut a = [0u8; 8]; a.copy_from_slice(&self.b[self.i..self.i + 8]); self.i += 8; u64::from_le_bytes(a) }
    fn f64(&mut self) -> f64 { f64::from_bits(self.u64()) }
    fn bytes(&mut self) -> &'a [u8] { let n = self.u32() as usize; let r = &self.b[self.i..self.i + n]; self.i += n; r }
}

// ---------------------------------------------------------------- Kartonformat PKF1 (HOST-ABI Anhang A)
const P_KARTON: u8 = 0;
const P_NEIN: u8 = 1;
const P_JA: u8 = 2;
const P_ZAHL: u8 = 3;
const P_AUTO: u8 = 4;
const P_TEXT: u8 = 5;
const P_DAUER: u8 = 6;
const P_FEST: u8 = 7;
const P_MODUL: u8 = 8;
const P_TYP: u8 = 9;
const P_ENUMW: u8 = 10;
const P_WEG: u8 = 12;
const P_UNDEF: u8 = 13;
const P_BLECH: u8 = 20;
const P_KARTE: u8 = 21;
const P_OBJ: u8 = 24;
const P_ROH: u8 = 25;
const P_REF: u8 = 30;

/// Passt eine Allokation von `n` Bytes? (Sonst Kühlschrank-Ananas statt Trap in `alloc_roh`, K-089.)
fn passt(n: u64) -> bool { n < u32::MAX as u64 - 64 && crate::speicher_passt(n as u32 + 32) }
/// Platz für ein weiteres Element (Vektoren verdoppeln sich beim Wachsen)?
fn platz<T>(v: &Vec<T>) -> bool { v.len() < v.capacity() || passt(core::cmp::max(4, v.capacity() as u64 * 2) * core::mem::size_of::<T>() as u64) }

/// Adresse → Index der bereits geschriebenen Objekte (offene Hashtabelle; Teilung/Zyklen bleiben erhalten).
pub struct Memo { k: Vec<u32>, v: Vec<u32>, n: u32 }
impl Memo {
    pub fn neu() -> Memo { Memo { k: alloc::vec![0; 64], v: alloc::vec![0; 64], n: 0 } }
    fn h(a: u32, m: usize) -> usize { ((a >> 3).wrapping_mul(0x9E37_79B1) as usize) & (m - 1) }
    pub fn finde(&self, a: u32) -> Option<u32> {
        let m = self.k.len();
        let mut i = Memo::h(a, m);
        loop {
            let x = self.k[i];
            if x == 0 { return None; }
            if x == a { return Some(self.v[i]); }
            i = (i + 1) & (m - 1);
        }
    }
    /// Trägt `a` mit der nächsten Nummer ein (false = Kühlschrank voll).
    pub fn setze(&mut self, a: u32) -> bool {
        if (self.n as usize + 1) * 2 > self.k.len() {
            if !passt(self.k.len() as u64 * 16) { return false; }
            let alt_k = core::mem::take(&mut self.k);
            let alt_v = core::mem::take(&mut self.v);
            let m = alt_k.len() * 2;
            self.k = alloc::vec![0; m];
            self.v = alloc::vec![0; m];
            for j in 0..alt_k.len() { if alt_k[j] != 0 { self.einfuegen(alt_k[j], alt_v[j]); } }
        }
        let idx = self.n;
        self.einfuegen(a, idx);
        self.n += 1;
        true
    }
    fn einfuegen(&mut self, a: u32, idx: u32) {
        let m = self.k.len();
        let mut i = Memo::h(a, m);
        while self.k[i] != 0 { i = (i + 1) & (m - 1); }
        self.k[i] = a; self.v[i] = idx;
    }
}

/// `<Art>` eines nicht kartonfähigen Werts (SPEC §17.5, abschließende Liste K-101/1).
fn karton_art(w: W) -> Option<&'static str> {
    match art(w) {
        A_FUNKTION | A_GEBUNDEN | A_NATIV => Some("Eine Funktion"),
        A_TEIG => Some("Ein Teig"),
        A_LIEF => Some("Eine Lieferung"),
        A_ZUST => Some("Eine Zustellung"),
        A_RESTE => Some("Reste"),
        crate::vorrat::A_ZUFALL => Some("Ein Zufall"),
        crate::vorrat::A_KAMMER => Some("Eine Vorratskammer"),
        crate::theke::A_THEKE | crate::theke::A_ZUTAT => Some("Eine Theke-Zutat"),
        crate::theke::A_ZETTEL => Some("Ein Zettel"),
        crate::herd::A_HERD..=crate::herd::A_BILDCHEN | crate::herd::A_MODELL => Some(crate::herd::karton_art(w)),
        crate::klang::A_KLANG | crate::klang::A_SPUR => Some(crate::klang::karton_art(w)),
        _ => None,
    }
}

/// Warum ein Wert nicht in den Karton kam: erster nicht kartonfähiger Teilwert (`<Art>`) oder kein Platz mehr.
enum Nein { Art(W), Voll }

/// Offener Behälter beim Packen/Auspacken: der eigene Stapel statt Rekursion – die Tiefe eines Werts (verkettete Liste,
/// geschachtelte Bleche) ist nicht begrenzt (SPEC §17.5), der Wasm-/Wirt-Stapel dagegen schon.
#[derive(Clone, Copy)]
pub struct Offen { w: W, i: u32, phase: u32, k: W }

/// Schreibt einen Wert tief kopierbar (Tiefensuche in Kartonreihenfolge) in zwei gleichen Durchgängen: `messen` ermittelt
/// die Länge und nummeriert die Behälter, `schreibe` füllt damit einen genau passenden Puffer. So wächst nichts Großes
/// stückweise im Heap, der nie etwas freigibt.
struct Schreiber { ziel: *mut u8, n: u64, memo: Memo, nummer: u32, stapel: Vec<Offen>, grenze: u32 }
impl Schreiber {
    fn neu(grenze: u32) -> Schreiber { Schreiber { ziel: core::ptr::null_mut(), n: 0, memo: Memo::neu(), nummer: 0, stapel: Vec::new(), grenze } }
    fn messen(&mut self, w: W) -> Result<u64, Nein> { self.durchgang(w)?; Ok(self.n) }
    /// Nur nach `messen(w)`; `ziel` hat Platz für die gemessene Länge.
    fn schreibe(&mut self, w: W, ziel: *mut u8) {
        self.ziel = ziel;
        let _ = self.durchgang(w);   // was `messen` bestand, gelingt: gleicher Weg, Memo und Stapel haben schon ihren Platz
    }
    fn roh(&mut self, b: &[u8]) {
        if !self.ziel.is_null() { unsafe { core::ptr::copy_nonoverlapping(b.as_ptr(), self.ziel.add(self.n as usize), b.len()); } }
        self.n += b.len() as u64;
    }
    fn u8(&mut self, x: u8) { self.roh(&[x]); }
    fn u32(&mut self, x: u32) { self.roh(&x.to_le_bytes()); }
    fn f64(&mut self, x: f64) { self.roh(&x.to_bits().to_le_bytes()); }
    fn fest(&self, w: W) -> bool { p(w) < self.grenze }

    /// Schreibt einen Verweis, wenn `w` schon geschrieben ist (true), sonst bekommt es die nächste Nummer. Beim Schreiben kennt
    /// das Memo alle Nummern, geschrieben sind die unter `nummer`.
    fn verweis(&mut self, w: W) -> Result<bool, Nein> {
        match self.memo.finde(p(w)) {
            Some(i) if i < self.nummer => { self.u8(P_REF); self.u32(i); return Ok(true); }
            Some(_) => {}
            None => if !self.memo.setze(p(w)) { return Err(Nein::Voll); },
        }
        self.nummer += 1;
        Ok(false)
    }

    /// Schreibt ein Blatt ganz, von einem Behälter den Kopf; sein Inhalt kommt über den Stapel als Nächstes dran.
    fn kopf(&mut self, w: W) -> Result<(), Nein> {
        if w == KARTON { self.u8(P_KARTON); return Ok(()); }
        if w == UNDEF { self.u8(P_UNDEF); return Ok(()); }
        if w == WEG { self.u8(P_WEG); return Ok(()); }
        if w == AUTO { self.u8(P_AUTO); return Ok(()); }
        if ist_zahl(w) { self.u8(P_ZAHL); self.f64(f(w)); return Ok(()); }
        if ist_bool(w) { self.u8(if w == JA { P_JA } else { P_NEIN }); return Ok(()); }
        if !ist_ptr(w) { self.u8(P_KARTON); return Ok(()); }
        let a = art(w);
        match a {
            A_TEXT | A_DAUER | A_KLASSE | A_ENUMT | A_ENUMW | A_REZEPTUR | A_MODUL => {
                if self.fest(w) { self.u8(P_FEST); self.roh(&w.to_le_bytes()); return Ok(()); }
                // Eine Dauer ist als Schlüssel einer Speisekarte dieselbe, nicht die gleiche (K-017) – Teilung bleibt erhalten
                if a == A_DAUER && self.verweis(w)? { return Ok(()); }
                match a {
                    A_TEXT => { let t = bytes(w); self.u8(P_TEXT); self.u32(t.len() as u32); self.roh(t); }
                    A_DAUER => { self.u8(P_DAUER); self.f64(dauer_ms(w)); }
                    A_MODUL => { self.u8(P_MODUL); self.u32(obj::<Ref>(w).id); }
                    A_KLASSE | A_ENUMT | A_REZEPTUR => { self.u8(P_TYP); self.u32(a); self.u32(obj::<Ref>(w).id); }
                    _ => { let e = obj::<EnumW>(w); self.u8(P_ENUMW); self.u32(e.e); self.f64(e.pos); }
                }
                return Ok(());
            }
            A_BLECH | A_KARTE | A_OBJ | A_ROH => {}
            _ => return Err(Nein::Art(match karton_art(w) { Some(t) => neu_str(t), None => typ_name_w(w) })),
        }
        if self.verweis(w)? { return Ok(()); }
        match a {
            A_BLECH => { self.u8(P_BLECH); self.u32(blech_v(w).len() as u32); }
            A_KARTE => { self.u8(P_KARTE); self.u32(crate::karte::karte(w).n); }
            A_ROH => self.u8(P_ROH),
            _ => {
                let o = obj::<Obj>(w);
                self.u8(P_OBJ);
                self.u32(o.klasse);
                self.f64(o.nr);
                self.u32(o.zugeklappt);
            }
        }
        if !platz(&self.stapel) { return Err(Nein::Voll); }
        self.stapel.push(Offen { w, i: 0, phase: 0, k: KARTON });
        Ok(())
    }

    fn durchgang(&mut self, w: W) -> Result<(), Nein> {
        self.n = 0;
        self.nummer = 0;
        self.stapel.clear();
        self.roh(b"PKF1");
        self.kopf(w)?;
        while let Some(&Offen { w, .. }) = self.stapel.last() {
            let t = self.stapel.len() - 1;
            let mut fertig = false;
            // weiter, bis der Behälter fertig ist oder ein innerer Behälter zuerst dran ist
            while !fertig && self.stapel.len() == t + 1 {
                let i = self.stapel[t].i as usize;
                match art(w) {
                    A_BLECH => {
                        let v = blech_v(w);
                        if i < v.len() { self.stapel[t].i += 1; self.kopf(v[i])?; } else { fertig = true; }
                    }
                    A_KARTE => {
                        let m = crate::karte::karte(w);
                        if i >= m.k.len() { fertig = true; }
                        else if m.k[i] == UNDEF { self.stapel[t].i += 1; }
                        else if self.stapel[t].phase == 0 { self.stapel[t].phase = 1; self.kopf(m.k[i])?; }
                        else { self.stapel[t].phase = 0; self.stapel[t].i += 1; self.kopf(m.v[i])?; }
                    }
                    A_ROH => {
                        let r = obj::<Roh>(w);
                        self.stapel[t].i += 1;
                        match i { 0 => self.kopf(r.teil)?, 1 => self.kopf(r.zeit)?, _ => fertig = true }
                    }
                    _ => {
                        // erst die Nachricht, dann Anzahl und Felder
                        let o = obj::<Obj>(w);
                        self.stapel[t].i += 1;
                        if i == 0 { self.kopf(o.nachricht)?; continue; }
                        if i == 1 { self.u32(o.felder.len() as u32); }
                        if i > o.felder.len() { fertig = true; continue; }
                        let fe = &o.felder[i - 1];
                        self.u32(fe.info);
                        self.u8((fe.besitzer == p(w)) as u8);
                        self.kopf(fe.w)?;
                    }
                }
            }
            if fertig { self.stapel.pop(); }
        }
        Ok(())
    }
}

/// Liest einen PKF-Wert in die aktuelle Küche (neue Objekte; feste Werte unverändert). `memo`/`stapel`: Arbeitsfläche.
/// None = Kühlschrank voll.
fn lies_wert(l: &mut Leser, memo: &mut Vec<W>, stapel: &mut Vec<Offen>) -> Option<W> {
    memo.clear();
    stapel.clear();
    let wurzel = lies_kopf(l, memo, stapel)?;
    while let Some(&Offen { w, .. }) = stapel.last() {
        let t = stapel.len() - 1;
        // `i`: noch zu lesende Elemente/Paare/Felder; weiter, bis der Behälter fertig ist oder ein innerer zuerst dran ist
        let mut fertig = false;
        while !fertig && stapel.len() == t + 1 {
            let o = stapel[t];
            match art(w) {
                A_BLECH => {
                    if o.i == 0 { fertig = true; continue; }
                    stapel[t].i -= 1;
                    let x = lies_kopf(l, memo, stapel)?;
                    blech_v(w).push(x);
                }
                A_KARTE => {
                    if o.i == 0 { fertig = true; continue; }
                    if o.phase == 0 {
                        stapel[t].phase = 1;
                        let k = lies_kopf(l, memo, stapel)?;
                        stapel[t].k = k;
                    } else {
                        stapel[t].phase = 0;
                        stapel[t].i -= 1;
                        let x = lies_kopf(l, memo, stapel)?;
                        let m = crate::karte::karte(w);
                        if !passt(m.k.len() as u64 * 16 + 128) { return None; }   // Index der Karte wächst mit
                        crate::karte::lege(m, o.k, x);
                    }
                }
                A_ROH => {
                    stapel[t].phase += 1;
                    match o.phase {
                        0 => { let x = lies_kopf(l, memo, stapel)?; obj::<Roh>(w).teil = x; }
                        1 => { let x = lies_kopf(l, memo, stapel)?; obj::<Roh>(w).zeit = x; }
                        _ => fertig = true,
                    }
                }
                _ => match o.phase {
                    0 => {
                        stapel[t].phase = 1;
                        let x = lies_kopf(l, memo, stapel)?;
                        obj::<Obj>(w).nachricht = x;
                    }
                    1 => {
                        let n = l.u32();
                        stapel[t].phase = 2;
                        stapel[t].i = n;
                        if !passt(n as u64 * core::mem::size_of::<Feld>() as u64) { return None; }
                        obj::<Obj>(w).felder = Vec::with_capacity(n as usize);
                    }
                    _ => {
                        if o.i == 0 { fertig = true; continue; }
                        stapel[t].i -= 1;
                        let info = l.u32();
                        let selbst = l.u8() != 0;
                        let x = lies_kopf(l, memo, stapel)?;
                        obj::<Obj>(w).felder.push(Feld { w: x, info, besitzer: if selbst { p(w) } else { 0 } });
                    }
                },
            }
        }
        if fertig { stapel.pop(); }
    }
    Some(wurzel)
}

/// Liest ein Blatt ganz, von einem Behälter den Kopf; sein Inhalt kommt über den Stapel als Nächstes dran.
fn lies_kopf(l: &mut Leser, memo: &mut Vec<W>, stapel: &mut Vec<Offen>) -> Option<W> {
    let tag = l.u8();
    let (w, i) = match tag {
        P_KARTON => return Some(KARTON),
        P_NEIN => return Some(NEIN),
        P_JA => return Some(JA),
        P_ZAHL => return Some(zahl(l.f64())),
        P_AUTO => return Some(AUTO),
        P_UNDEF => return Some(UNDEF),
        P_WEG => return Some(WEG),
        P_TEXT => { let t = l.bytes(); return if passt(t.len() as u64) { Some(neu_text(t)) } else { None }; }
        P_FEST => return Some(l.u64()),
        P_REF => return Some(memo[l.u32() as usize]),
        P_TYP => {
            let a = l.u32();
            let id = l.u32();
            return Some(match a { A_KLASSE => kl(id).wert, A_ENUMT => enm(id).wert, _ => rez(id).wert });
        }
        P_ENUMW => { let e = l.u32(); let pos = l.f64(); return Some(enm(e).werte[pos as usize - 1]); }
        _ if !passt(core::mem::size_of::<Obj>() as u64) => return None,
        P_DAUER => { let d = dauer(l.f64()); if !platz(memo) { return None; } memo.push(d); return Some(d); }
        P_MODUL => return Some(neu_w(Ref { art: A_MODUL, id: l.u32() })),
        P_BLECH => {
            let n = l.u32();
            if !passt(n as u64 * 8 + 32) { return None; }
            (blech(Vec::with_capacity(n as usize)), n)
        }
        P_KARTE => {
            let n = l.u32();
            if !passt(n as u64 * 16 + 64) { return None; }
            let w = crate::karte::neu_karte();
            let m = crate::karte::karte(w);
            m.k.reserve_exact(n as usize);
            m.v.reserve_exact(n as usize);
            (w, n)
        }
        P_ROH => (neu_w(Roh { art: A_ROH, _r: 0, teil: KARTON, zeit: KARTON }), 0),
        P_OBJ => {
            let klasse = l.u32();
            let nr = l.f64();
            let zugeklappt = l.u32();
            (neu_w(Obj { art: A_OBJ, klasse, nr, felder: Vec::new(), zugeklappt, nachricht: KARTON, cache: 0, kniff: 0 }), 0)
        }
        _ => core::arch::wasm32::unreachable(),
    };
    if !platz(memo) || !platz(stapel) { return None; }
    memo.push(w);
    stapel.push(Offen { w, i, phase: 0, k: KARTON });
    Some(w)
}

// ---------------------------------------------------------------- Auftrag
/// Alles, was ein Stück braucht (liegt unterhalb von `gefroren`, wird von Stücken nie verändert).
pub struct Auftrag {
    pub n: u32,
    pub blech: W,
    pub f: W,
    pub knoten: i32,
    pub s0: f64,
    pub off0: f64,
    pub t0: f64,
    pub n0: f64,
    pub l0: f64,
    /// Heap-Spitze, auf die jedes Stück zurückgesetzt wird (Inline-Pfad: wächst um die gesicherten Berichte)
    pub frozen: u32,
    /// Grenze beim Anschnitt (Kartonformat: Werte darunter sind „fest“)
    pub frozen0: u32,
    /// `gefroren` der umgebenden Küche (0 = Hauptküche)
    pub frozen_alt: u32,
    /// Länge des Ereignispuffers beim Anschnitt (verschachtelte Brigade)
    pub ev0: u32,
    /// D13: so viel darf jedes Stück neu belegen
    pub speicher_neu: u32,
    pub saaten: Vec<f64>,
    pub zaehler: Vec<f64>,
    pub tot: Vec<bool>,
    pub gewarnt: Vec<bool>,
    pub frame_basis: u32,
    /// Kopie der veränderlichen statischen Laufzeitdaten [STATISCH_START, __heap_base)
    pub statisch: Vec<u8>,
    // ---- Arbeitsfläche der Brigade (nicht für Stücke; Kapazität wird in der Hauptküche über Brigaden hinweg wiederverwendet)
    /// Berichte als (Adresse, Länge); Kapazität ≥ n vor dem Anschnitt (der Inline-Pfad schiebt während der Stücke)
    pub berichte: Vec<(u32, u32)>,
    /// Berichtspuffer: hierher ziehen die Berichte nach den Stücken um
    pub puffer: Vec<u8>,
    /// Zusammenführen: Memo und Stapel der Kartonleser, Maxima der Ananas-Zähler
    pub memo: Vec<W>,
    pub stapel: Vec<Offen>,
    pub max_z: Vec<f64>,
}

/// Der Auftrag der Hauptküche wird über alle Brigaden hinweg wiederverwendet: die Laufzeit gibt keinen Speicher frei, je
/// Brigade neu angelegte Aufträge und Berichtspuffer blieben sonst liegen und würden bei jedem Anschnitt mit an die Köche
/// kopiert. Nur in der Hauptküche (`gefroren == 0`) – Stücke und innere Brigaden fassen ihn nie an (K-104/12).
static mut HAUPT_AUFTRAG: u32 = 0;

extern "C" { static __heap_base: u8; }
fn statisch_bereich() -> (u32, u32) {
    let ende = unsafe { core::ptr::addr_of!(__heap_base) as u32 };
    let start = unsafe { crate::STATISCH_START };
    // ohne Linker-Angabe (Laufzeit allein, z. B. baue.js): ab ZUSTAND – liegt am Anfang von .data
    let start = if start == 0 || start > ende { core::ptr::addr_of!(crate::ZUSTAND) as u32 } else { start };
    (start, ende)
}

/// Stellt den Zustand der Hauptküche beim Anschnitt wieder her (vor jedem Stück und nach den Stücken im Inline-Pfad).
fn wiederherstellen(a: &Auftrag) {
    unsafe {
        let ende_alt = crate::HEAP_ENDE;
        let (s, _) = statisch_bereich();
        core::ptr::copy_nonoverlapping(a.statisch.as_ptr(), s as *mut u8, a.statisch.len());
        crate::HEAP_ENDE = ende_alt;
        crate::HEAP_TOP = a.frozen;
        z().gefroren = a.frozen;
        for (i, &x) in a.zaehler.iter().enumerate() { KLASSEN[i].zaehler = x; }
        for (i, &x) in a.tot.iter().enumerate() { crate::pf::FRAMES[i].tot = x; }
        for (i, &x) in a.gewarnt.iter().enumerate() { METH[i].gewarnt = x; }
    }
}

// ---------------------------------------------------------------- Stück (D1)
const ST_OK: u32 = 0;
const ST_ANANAS: u32 = 1;
const ST_BUDGET: u32 = 2;
// Status 3 (früher PizzaFehler aus einem Stück) ist seit K-105 frei – es gibt keinen PizzaFehler zur Laufzeit mehr.
const ST_LIMIT: u32 = 4;
const ST_PANIK: u32 = 5;
const ST_WURF_KARTON: u32 = 6;

static mut BERICHT_LEN: u32 = 0;

/// Führt Stück i (1 … n) aus und liefert den Bericht (Zeiger; Länge über `rt_kueche_laenge`).
/// Export `kueche_stueck` (vom Compiler als multi-value-Hülle erzeugt) – für Klon-Instanzen des Hosts.
#[no_mangle]
pub extern "C" fn rt_kueche_stueck(auftrag: u32, i: i32) -> u32 {
    let a = unsafe { &*(auftrag as *const Auftrag) };
    let b = stueck(a, (i - 1) as usize);
    let len = b.len() as u32;
    let ptr = b.as_ptr() as u32;
    core::mem::forget(b);
    unsafe { BERICHT_LEN = len; }
    ptr
}
#[no_mangle]
pub extern "C" fn rt_kueche_laenge() -> u32 { unsafe { BERICHT_LEN } }

fn stueck(a: &Auftrag, i: usize) -> Vec<u8> {
    wiederherstellen(a);
    unsafe {
        crate::vorrat::saat_global(a.saaten[i]);
        crate::SPEICHER_LIMIT = (crate::HEAP_TOP - crate::HEAP_START).saturating_add(a.speicher_neu);
        crate::MELDE_AB = crate::SPEICHER_LIMIT;
        crate::VOLL_MELDEN = false;
        FRAME_BASIS = a.frame_basis;
        crate::pf::cache_kueche();
        NAMEN_BASIS = NAMENS_TEXT.len() as u32;
        WARN_METH = -1;
    }
    let x = blech_v(a.blech)[i];
    let v = crate::klassen::rufe(a.f, &[x], &[], a.knoten);
    crate::speicher_pruefen();
    // ---- Ergebnis bzw. Abbruch in den Karton. Der Bericht ist Hilfsspeicher, kein Verbrauch des Stücks (D13): er darf noch
    // einmal so viel belegen wie das Stück selbst; reicht auch das nicht (z. B. tausendmal derselbe Riesentext), ist der
    // Kühlschrank dieses Stücks voll.
    let marke = unsafe {
        crate::VOLL_MELDEN = false;
        crate::SPEICHER_LIMIT = (crate::HEAP_TOP - crate::HEAP_START).saturating_add(a.speicher_neu);
        crate::HEAP_TOP
    };
    if z().sig == 0 {
        match packe(a, ST_OK, v) {
            Ok(b) => return b,
            Err(Nein::Art(art_t)) => {
                // §17.5: die Ananas entsteht in der Küche, an der Position des brigade-Aufrufs, ohne Schritte
                z().pos = a.knoten;
                let mut t = Tb::neu();
                t.t(art_t).s(" passt in keinen Karton – nur Werte können die Küche verlassen.");
                wirf_tb(K_KUECHE, &t);
            }
            Err(Nein::Voll) => { unsafe { crate::HEAP_TOP = marke; } wirf_voll(a); }
        }
    }
    if z().sig == SIG_ANANAS {
        match packe(a, ST_ANANAS, unsafe { WURF_OBJ }) {
            Ok(b) => return b,
            Err(Nein::Art(_)) => return bericht_kopf(a, ST_WURF_KARTON, 0),
            Err(Nein::Voll) => {
                unsafe { crate::HEAP_TOP = marke; }
                wirf_voll(a);
                if let Ok(b) = packe(a, ST_ANANAS, unsafe { WURF_OBJ }) { return b; }
                core::arch::wasm32::unreachable()
            }
        }
    }
    let (status, nutz) = match z().sig {
        SIG_BUDGET => (ST_BUDGET, Some(unsafe { BUDGET_FRAME })),
        SIG_LIMIT => (ST_LIMIT, Some(z().pos as u32)),
        _ => (ST_PANIK, None),
    };
    let mut b = bericht_kopf(a, status, 4);
    if let Some(x) = nutz { pu32(&mut b, x); }
    b
}

/// Kühlschrank-Ananas an der Position des brigade-Aufrufs, ohne Schritte (ersetzt eine noch fliegende Ananas).
fn wirf_voll(a: &Auftrag) {
    z().sig = 0;
    z().pos = a.knoten;
    wirf_ananas(K_LAUFZEIT, "Der Kühlschrank ist voll (Speicherlimit erreicht).");
}

/// Bericht mit einem Wert als Nutzlast (ST_OK, ST_ANANAS): erst messen, dann einmal belegen.
fn packe(a: &Auftrag, status: u32, w: W) -> Result<Vec<u8>, Nein> {
    let mut sch = Schreiber::neu(a.frozen0);
    let n = sch.messen(w)?;
    if !passt(n + bericht_kopf_laenge(a) as u64 + 4) { return Err(Nein::Voll); }
    let mut b = bericht_kopf(a, status, n as usize + 4);
    if status == ST_ANANAS { pi32(&mut b, unsafe { WURF_POS }); }
    let len = b.len();
    sch.schreibe(w, unsafe { b.as_mut_ptr().add(len) });
    unsafe { b.set_len(len + n as usize); }
    Ok(b)
}

/// Ereignisse dieses Stücks (hinter denen der umgebenden Küche)
fn eigene_ereignisse(a: &Auftrag) -> &'static [u8] { unsafe { &EREIGNISSE[(a.ev0 as usize).min(EREIGNISSE.len())..] } }
fn bericht_kopf_laenge(a: &Auftrag) -> usize { 44 + a.zaehler.len() * 8 + eigene_ereignisse(a).len() }

/// Status, Zähler und Ereignisse eines Berichts; Kapazität für `nutz` Bytes Nutzlast dahinter.
fn bericht_kopf(a: &Auftrag, status: u32, nutz: usize) -> Vec<u8> {
    let mut b: Vec<u8> = Vec::with_capacity(bericht_kopf_laenge(a) + nutz);
    pu32(&mut b, status);
    pf64(&mut b, z().schritte - a.s0);
    pf64(&mut b, z().schritte + z().offset - a.t0);
    pf64(&mut b, unsafe { INSTANZEN } - a.n0);
    pf64(&mut b, unsafe { crate::pf::LIEFER_NR } as f64 - a.l0);
    pu32(&mut b, a.zaehler.len() as u32);
    for (j, &z0) in a.zaehler.iter().enumerate() { pf64(&mut b, kl(j as u32).zaehler - z0); }
    pbytes(&mut b, eigene_ereignisse(a));
    b
}

// ---------------------------------------------------------------- brigade (Anschnitt → Stücke → Zusammenführen)
pub fn brigade(o: W, f: W, knoten: i32) -> W {
    let n = blech_v(o).len();
    if n == 0 { return blech(Vec::new()); }
    // keine Funktion → derselbe Fehler wie bei belege (vor dem Anschnitt, ohne Zufallsziehung)
    if !ist_funktion(f) { let x = blech_v(o)[0]; rufe(f, &[x], &[], knoten); return KARTON; }
    // ---- Anschnitt
    let zz = z();
    let haupt = zz.gefroren == 0;
    let (s, e) = statisch_bereich();
    let benutzt = unsafe { crate::HEAP_TOP.saturating_sub(crate::HEAP_START) };
    let rest = unsafe { crate::SPEICHER_LIMIT.saturating_sub(benutzt) };
    // Auftrag auf den Heap (Klone lesen ihn aus ihrer Speicherkopie); in der Hauptküche derselbe wie bei der letzten Brigade
    let auftrag: &mut Auftrag = unsafe {
        if haupt && HAUPT_AUFTRAG != 0 { &mut *(HAUPT_AUFTRAG as *mut Auftrag) } else {
            let a = neu(Auftrag {
                n: 0, blech: KARTON, f: KARTON, knoten: 0, s0: 0.0, off0: 0.0, t0: 0.0, n0: 0.0, l0: 0.0,
                frozen: 0, frozen0: 0, frozen_alt: 0, ev0: 0, speicher_neu: 0,
                saaten: Vec::new(), zaehler: Vec::new(), tot: Vec::new(), gewarnt: Vec::new(),
                frame_basis: 0, statisch: Vec::new(),
                berichte: Vec::new(), puffer: Vec::new(), memo: Vec::new(), stapel: Vec::new(), max_z: Vec::new(),
            });
            if haupt { HAUPT_AUFTRAG = a as *mut Auftrag as u32; }
            a
        }
    };
    auftrag.n = n as u32;
    auftrag.blech = o;
    auftrag.f = f;
    auftrag.knoten = knoten;
    auftrag.s0 = zz.schritte;
    auftrag.off0 = zz.offset;
    auftrag.t0 = zz.schritte + zz.offset;
    auftrag.n0 = unsafe { INSTANZEN };
    auftrag.l0 = unsafe { crate::pf::LIEFER_NR } as f64;
    auftrag.frozen = 0;
    auftrag.frozen0 = 0;
    auftrag.frozen_alt = zz.gefroren;
    auftrag.ev0 = unsafe { EREIGNISSE.len() as u32 };
    auftrag.speicher_neu = if rest < (256 << 20) { rest } else { 256 << 20 };
    auftrag.saaten.clear();
    for _ in 0..n { auftrag.saaten.push(crate::zahl::floor(crate::vorrat::global_r() * 4294967296.0)); }
    unsafe {
        auftrag.zaehler.clear();
        auftrag.zaehler.extend(KLASSEN.iter().map(|k| k.zaehler));
        auftrag.tot.clear();
        auftrag.tot.extend(crate::pf::FRAMES.iter().map(|f| f.tot));
        auftrag.gewarnt.clear();
        auftrag.gewarnt.extend(METH.iter().map(|m| m.gewarnt));
        auftrag.frame_basis = crate::pf::FRAMES.len() as u32;
    }
    auftrag.statisch.resize((e - s) as usize, 0);
    auftrag.berichte.clear();
    auftrag.berichte.reserve(n); // vor der Grenze: während der Stücke wird geschoben, ohne neu zu belegen
    auftrag.max_z.clear();
    auftrag.max_z.reserve(auftrag.zaehler.len());
    let top = unsafe { (crate::HEAP_TOP + 15) & !15 };
    unsafe { crate::HEAP_TOP = top; }
    auftrag.frozen = top;
    auftrag.frozen0 = top;
    zz.gefroren = top;
    unsafe { core::ptr::copy_nonoverlapping(s as *const u8, auftrag.statisch.as_mut_ptr(), (e - s) as usize); }
    let ap = auftrag as *mut Auftrag as u32;
    // ---- Stücke: Köche des Hosts (nur in der Hauptküche gefragt; innere Brigaden laufen immer inline)
    let koeche = if auftrag.frozen_alt == 0 { unsafe { kueche_auftrag(ap, n as i32) } } else { -1 };
    // Berichte hintereinander hinter die Grenze legen: vom Host geholt oder – Inline-Pfad – nach jedem Stück gerettet. Sie
    // müssen in den Restspeicher der Küche passen, sonst ist deren Kühlschrank voll – auf beiden Pfaden am selben Stück.
    let limit = unsafe { crate::HEAP_START.saturating_add(crate::SPEICHER_LIMIT) };
    let mut voll = false;
    for i in 0..n {
        let ziel = auftrag.frozen;
        let len = if koeche == 0 {
            let mut kap = unsafe { crate::HEAP_ENDE - ziel }.min(i32::MAX as u32);
            let mut len = unsafe { kueche_bericht(i as i32 + 1, ziel as *mut u8, kap as i32) };
            if len > 0 && len as u32 > kap {
                kap = len as u32;
                voll = kap > limit.saturating_sub(ziel) || !crate::speicher_passt(ziel - unsafe { crate::HEAP_TOP } + kap);
                if voll { break; }
                len = unsafe { kueche_bericht(i as i32 + 1, ziel as *mut u8, kap as i32) };
            }
            if len < 0 { break; }
            len as u32
        } else {
            let b = stueck(auftrag, i);
            let len = b.len() as u32;
            if len <= limit.saturating_sub(ziel) { unsafe { core::ptr::copy(b.as_ptr(), ziel as *mut u8, len as usize); } }
            core::mem::forget(b);
            len
        };
        if len > limit.saturating_sub(ziel) { voll = true; break; }
        auftrag.berichte.push((ziel, len));
        auftrag.frozen = (ziel + len + 15) & !15;
        if bericht_status(unsafe { core::slice::from_raw_parts(ziel as *const u8, len as usize) }) != ST_OK { break; }
    }
    // Hauptküche wie beim Anschnitt (die Köche haben sie nicht verändert); Heap-Spitze hinter den Berichten
    if koeche == 0 { unsafe { crate::HEAP_TOP = auftrag.frozen; } } else { wiederherstellen(auftrag); }
    zz.gefroren = auftrag.frozen_alt;
    // Berichte in den Puffer umziehen und die Heap-Spitze auf die Grenze zurücksetzen. Reicht der Puffer nicht, entsteht in
    // der Hauptküche genau an der Grenze ein neuer (die Berichte rücken darin nur zusammen); innere Brigaden belegen dafür
    // nichts zusätzlich.
    let gesamt: usize = auftrag.berichte.iter().map(|&(_, l)| l as usize).sum();
    let reicht = auftrag.puffer.capacity() >= gesamt;
    if reicht || haupt {
        unsafe { crate::HEAP_TOP = auftrag.frozen0; }
        if !reicht {
            // mindestens verdoppeln (K-104/12: alte Puffer bleiben liegen), solange das
            // höchstens ein Viertel des Restspeichers kostet
            let doppelt = auftrag.puffer.capacity().saturating_mul(2).max(1 << 16);
            let kap = if doppelt <= limit.saturating_sub(auftrag.frozen0) as usize / 4 { doppelt.max(gesamt) } else { gesamt };
            auftrag.puffer = Vec::with_capacity(kap);
        }
        let basis = auftrag.puffer.as_mut_ptr();
        let mut off = 0usize;
        for b in auftrag.berichte.iter_mut() {
            unsafe { core::ptr::copy(b.0 as *const u8, basis.add(off), b.1 as usize); }
            b.0 = basis as u32 + off as u32;
            off += b.1 as usize;
        }
    }
    zusammenfuehren_auftrag(auftrag, voll)
}

/// Zusammenführen mit der Arbeitsfläche des Auftrags (Memo, Stapel, Zählermaxima, Berichte werden danach wiederverwendet).
fn zusammenfuehren_auftrag(a: &mut Auftrag, voll: bool) -> W {
    let berichte = core::mem::take(&mut a.berichte);
    let mut memo = core::mem::take(&mut a.memo);
    let mut stapel = core::mem::take(&mut a.stapel);
    let mut max_z = core::mem::take(&mut a.max_z);
    max_z.clear();
    max_z.resize(a.zaehler.len(), 0.0);
    let start = unsafe { crate::HEAP_TOP };
    let r = zusammenfuehren(a, &berichte, voll, &mut memo, &mut stapel, &mut max_z);
    a.berichte = berichte;
    a.max_z = max_z;
    let marke = match r {
        Ok(w) => { a.memo = memo; a.stapel = stapel; return w; }
        Err(marke) => marke,
    };
    // Kein Platz für die Ergebnisse: alles seit `marke` Belegte ist Müll. Wurde davor nichts belegt (Warnungsgedächtnis),
    // gehen auch die Berichte – sonst bliebe nach dem Fangen kaum Speicher übrig.
    unsafe {
        crate::HEAP_TOP = marke;
        if marke == start && start > a.frozen0 {
            a.puffer = Vec::new();
            crate::HEAP_TOP = a.frozen0;
        }
    }
    wirf_voll(a);
    KARTON
}

fn bericht_status(b: &[u8]) -> u32 { u32::from_le_bytes([b[0], b[1], b[2], b[3]]) }

/// D5: Warnung eines Stücks nur, wenn sie in der Hauptküche bzw. einem früheren Stück noch nicht erschien.
fn warnung_weiter(meth: i32, code: &[u8], text: &[u8], dd: i32, zz: i32, ss: i32) {
    if meth >= 0 {
        let me = crate::klassen::meth(meth as u32);
        if me.gewarnt { return; }
        me.gewarnt = true;
    }
    if !crate::start::warn_neu_bytes(code, dd, zz, ss) { return; }
    unsafe {
        let alt = WARN_METH;
        WARN_METH = meth;
        crate::host_warnung(code, text, dd, zz, ss);
        WARN_METH = alt;
    }
}

/// Zusammenführen in Stückreihenfolge (D2–D15).
/// `berichte`: (Adresse, Länge); `voll`: der nächste Bericht passte nicht mehr in diese Küche; `memo`/`stapel`/`max_z`:
/// Arbeitsfläche (max_z mit Nullen vorbelegt, Länge = Zähler). Err(Heap-Spitze vor den Ergebnissen) = Kühlschrank voll.
fn zusammenfuehren(a: &Auftrag, berichte: &[(u32, u32)], voll: bool, memo: &mut Vec<W>, stapel: &mut Vec<Offen>, max_z: &mut Vec<f64>) -> Result<W, u32> {
    let zz = z();
    let mut summe = 0.0;
    let mut max_d = 0.0;
    let mut max_c = 0.0;
    let mut max_l = 0.0;
    let mut abbruch: Option<(u32, usize, usize)> = None; // (status, bericht, offset der Nutzlast)
    let bericht = |bi: usize| -> &[u8] { let (p, l) = berichte[bi]; unsafe { core::slice::from_raw_parts(p as *const u8, l as usize) } };
    for bi in 0..berichte.len() {
        let mut l = Leser { b: bericht(bi), i: 0 };
        let status = l.u32();
        let s = l.f64(); let d = l.f64(); let c = l.f64(); let li = l.f64();
        let nz = l.u32() as usize;
        for j in 0..nz { let x = l.f64(); if j < max_z.len() && x > max_z[j] { max_z[j] = x; } }
        let ev = l.bytes();
        // Ereignisse in Auftretensreihenfolge (D4) – in der Hauptküche an den Host, in einer Küche in deren Puffer
        let mut e = Leser { b: ev, i: 0 };
        while e.i < ev.len() {
            match e.u8() {
                EV_AUSGABE => crate::host_ausgabe(e.bytes()),
                EV_SCHREIBE => crate::host_schreibe(e.bytes()),
                EV_FEHLERAUSGABE => crate::host_fehlerausgabe(e.bytes()),
                EV_LEEREN => crate::host_leeren(),
                _ => {
                    let m = e.i32(); let z1 = e.i32(); let s1 = e.i32();
                    let d1 = crate::start::datei_index(e.bytes());
                    let code = e.bytes(); let text = e.bytes();
                    warnung_weiter(m, code, text, d1, z1, s1);
                }
            }
        }
        summe += s;
        if d > max_d { max_d = d; }
        if c > max_c { max_c = c; }
        if li > max_l { max_l = li; }
        if status != ST_OK { abbruch = Some((status, bi, l.i)); break; }
    }
    // ---- Zähler, Uhr (D6, D10)
    zz.schritte = a.s0 + summe;
    zz.offset = a.t0 + max_d - zz.schritte;
    unsafe {
        INSTANZEN = a.n0 + max_c;
        crate::pf::LIEFER_NR = (a.l0 + max_l) as u32;
        for (j, &z0) in a.zaehler.iter().enumerate() { KLASSEN[j].zaehler = z0 + max_z[j]; }
    }
    crate::pf::neu_grenze();
    let marke = unsafe { crate::HEAP_TOP };
    if let Some((status, bi, off)) = abbruch {
        let mut l = Leser { b: bericht(bi), i: off };
        match status {
            ST_ANANAS => {
                let pos = l.i32();
                l.i += 4; // PKF1
                match lies_wert(&mut l, memo, stapel) {
                    Some(o) => wirf_obj(o, pos),
                    None => return Err(marke),
                }
            }
            ST_WURF_KARTON => {
                zz.pos = a.knoten;
                wirf_ananas(K_KUECHE, "Was der Koch geworfen hat, passt in keinen Karton.");
            }
            ST_BUDGET => {
                let id = l.u32();
                unsafe {
                    if let Some(i) = crate::pf::FRAMES.iter().position(|f| f.id == id) {
                        for j in i..crate::pf::FRAMES.len() { crate::pf::FRAMES[j].tot = true; }
                    }
                    crate::pf::neu_grenze();
                    BUDGET_FRAME = id;
                }
                setze_sig(SIG_BUDGET);
            }
            ST_LIMIT => { setze_sig(SIG_LIMIT); }
            _ => { wirf_panik(); }
        }
        return Ok(KARTON);
    }
    if voll { return Err(marke); }
    // D7: Summe aller Stücke über dem Limit → P0002 am brigade-Aufruf
    if zz.schritte > unsafe { crate::pf::LIMIT_BASIS } + zz.limit {
        zz.pos = a.knoten;
        setze_sig(SIG_LIMIT);
        return Ok(KARTON);
    }
    // ---- Ergebnisse auspacken; sie müssen unter das Speicherlimit der Küche passen
    let voll_alt = unsafe { crate::VOLL_MELDEN };
    if !passt(a.n as u64 * 8 + 32) { return Err(marke); }
    let mut r: Vec<W> = Vec::with_capacity(a.n as usize);
    for bi in 0..berichte.len() {
        let mut l = Leser { b: bericht(bi), i: 36 };
        l.i += l.u32() as usize * 8;
        l.bytes();
        if l.b.len() < l.i + 4 || &l.b[l.i..l.i + 4] != b"PKF1" { core::arch::wasm32::unreachable(); }
        l.i += 4;
        match lies_wert(&mut l, memo, stapel) { Some(w) => r.push(w), None => break }
    }
    if r.len() < berichte.len() || unsafe { crate::HEAP_TOP - crate::HEAP_START > crate::SPEICHER_LIMIT } {
        unsafe { crate::VOLL_MELDEN = voll_alt; }
        return Err(marke);
    }
    while r.len() < a.n as usize { r.push(KARTON); }
    Ok(blech(r))
}
