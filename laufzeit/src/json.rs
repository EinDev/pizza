//! Json – JSON lesen und schreiben (SPEC §11.3, K-188). Referenz: site/js/pizza/std/json.js – gleiche Werte, Fehlerstellen und
//! Texte. Beide Richtungen ohne Rekursion: offene Behälter liegen in einem Stapel und zählen in T (SPEC §14.4), der Stack des
//! Wirts spielt keine Rolle. Hier läuft kein Programmcode, darum dürfen Zwischenablagen freigegeben werden.

use crate::karte::{karte, lege, neu_karte};
use crate::klassen::{Ben, MAX_STAPEL};
use crate::namen::*;
use crate::ops::*;
use crate::std_m::arg;
use crate::text::*;
use crate::wert::*;
use crate::{platz, sig, speicher_pruefen, z};
use alloc::vec::Vec;

fn ist_json(m: u32) -> bool { bytes(name_text(m)) == b"Json" }
/// globaler Name `Json` (eigene Klassen gleichen Namens haben Vorrang, der Aufrufer prüft die Reihenfolge)
pub fn modul_wert(id: u32) -> Option<W> {
    static mut W_JSON: W = KARTON;
    if !ist_json(id) { return None; }
    unsafe {
        if W_JSON == KARTON { W_JSON = neu_w(Ref { art: A_MODUL, id }); }
        Some(W_JSON)
    }
}
pub fn modul_hat(m: u32, id: u32) -> bool { matches!(id, N_LIES | N_SCHREIBE) && ist_json(m) }

pub fn modul_methode(id: u32, pos: &[W], ben: &Ben) -> W {
    if id == N_LIES {
        let t = arg(pos, ben, 0, N_TEXT);
        if art(t) == A_TEXT { return lies(t).unwrap_or(KARTON); }
        let mut f = Tb::neu();
        f.s("Json.lies() braucht einen Text für 'text', nicht ");
        darstellung(if t == UNDEF { KARTON } else { t }, &mut f);
        if sig() { return KARTON; }
        f.s(".");
        wirf_tb(K_TYP, &f);
        return KARTON;
    }
    let w = arg_n(pos, ben, 0, "wert");
    let e = arg_n(pos, ben, 1, "einzug");
    if e != UNDEF && !(ist_zahl(e) && crate::zahl::ist_ganz(f(e)) && (0.0..=8.0).contains(&f(e))) {
        let mut t = Tb::neu();
        t.s("Der Einzug von Json.schreibe() ist eine ganze Zahl von 0 bis 8, nicht ");
        darstellung(e, &mut t);
        if sig() { return KARTON; }
        t.s(".");
        wirf_tb(K_LAUFZEIT, &t);
        return KARTON;
    }
    schreibe(w, if e == UNDEF { 0 } else { f(e) as usize }).unwrap_or(KARTON)
}
fn arg_n(pos: &[W], ben: &Ben, i: usize, name: &str) -> W {
    if i < pos.len() { return pos[i]; }
    ben.iter().find(|&&(n, _)| bytes(name_text(n)) == name.as_bytes()).map_or(UNDEF, |&(_, w)| w)
}

/// Passt ein weiterer Behälter in T? Sonst Stapelüberlauf-Ananas.
fn tief_genug(offen: usize) -> Option<()> {
    if z().tiefe as usize + offen + 1 > MAX_STAPEL as usize { crate::programm::rt_stapel(); return None; }
    Some(())
}

// ================================================================ lesen
struct Leser { b: &'static [u8], i: usize, puf: Tb }
/// offener Behälter: seine Werte (Speisekarte: Schlüssel, Wert, …) beginnen in `werte` bei `ab`
struct Offen { liste: bool, ab: usize }

impl Leser {
    #[inline(always)]
    fn c(&self) -> u8 { if self.i < self.b.len() { self.b[self.i] } else { 0 } }   // Ende wie NUL: beides nirgends erlaubt
    /// Stelle = erstes Zeichen, mit dem der Text kein JSON mehr werden kann (ab 1, wie `zeichen(i)`); zu kurz: Länge + 1
    #[cold]
    fn falsch<T>(&self) -> Option<T> {
        let n = self.b[..self.i].iter().filter(|&&c| c & 0xC0 != 0x80).count() + 1;
        let mut t = Tb::neu();
        t.s("Das ist kein gültiges JSON (Zeichen ").n(n as f64).s(").");
        wirf_tb(K_LAUFZEIT, &t);
        None
    }
    fn leer(&mut self) { while matches!(self.c(), b' ' | b'\n' | b'\r' | b'\t') { self.i += 1; } }
    fn wort(&mut self, s: &str, w: W) -> Option<W> {
        for &x in s.as_bytes() { if self.c() != x { return self.falsch(); } self.i += 1; }
        Some(w)
    }
    fn ziffern(&mut self) -> Option<()> {
        let ab = self.i;
        while self.c().is_ascii_digit() { self.i += 1; }
        if self.i == ab { self.falsch() } else { Some(()) }
    }
    fn zahl(&mut self) -> Option<W> {
        let ab = self.i;
        if self.c() == b'-' { self.i += 1; }
        if self.c() == b'0' { self.i += 1; } else { self.ziffern()?; }
        if self.c() == b'.' { self.i += 1; self.ziffern()?; }
        if matches!(self.c(), b'e' | b'E') {
            self.i += 1;
            if matches!(self.c(), b'+' | b'-') { self.i += 1; }
            self.ziffern()?;
        }
        let v = zahl_wert(&self.b[ab..self.i]);
        Some(zahl(if v == 0.0 { 0.0 } else { v }))   // -0 → 0 wie alsZahl()
    }
    fn hex4(&mut self) -> Option<u32> {
        let mut v = 0;
        for _ in 0..4 {
            let Some(d) = (self.c() as char).to_digit(16) else { return self.falsch() };
            v = v * 16 + d;
            self.i += 1;
        }
        Some(v)
    }
    /// `\uDC00` … `\uDFFF` an der Lesestelle?
    fn tiefes_surrogat(&self) -> Option<u32> {
        let h = self.b.get(self.i..self.i + 6)?;
        if h[0] != b'\\' || h[1] != b'u' { return None; }
        let mut v = 0;
        for &x in &h[2..] { v = v * 16 + (x as char).to_digit(16)?; }
        if (0xDC00..0xE000).contains(&v) { Some(v) } else { None }
    }
    fn text(&mut self) -> Option<W> {
        self.i += 1;
        let mut ab = self.i;
        self.puf.0.clear();
        loop {
            let c = self.c();
            if c == b'"' {
                let ende = &self.b[ab..self.i];
                self.i += 1;
                // ohne Escapes direkt aus dem Quelltext
                let w = if self.puf.0.is_empty() { neu_text(ende) } else { neu_text(&self.puf.b(ende).0) };
                return if sig() { None } else { Some(w) };
            }
            if c < 0x20 { return self.falsch(); }   // Steuerzeichen oder Ende
            self.i += 1;
            if c != b'\\' { continue; }
            self.puf.b(&self.b[ab..self.i - 1]);
            let e = self.c();
            if e != b'u' {
                let x = match e { b'"' | b'\\' | b'/' => e, b'b' => 8, b'f' => 12, b'n' => b'\n', b'r' => b'\r', b't' => b'\t', _ => return self.falsch() };
                self.puf.b(&[x]);
                self.i += 1;
            } else {
                self.i += 1;
                let mut v = self.hex4()?;
                // nur ein echtes Paar ergibt ein Zeichen; ein einzelnes Surrogat ist keins → U+FFFD
                if (0xD800..0xDC00).contains(&v) {
                    if let Some(t) = self.tiefes_surrogat() { v = 0x10000 + ((v - 0xD800) << 10) + (t - 0xDC00); self.i += 6; }
                }
                let mut p = [0u8; 4];
                self.puf.s(char::from_u32(v).unwrap_or('\u{fffd}').encode_utf8(&mut p));
            }
            ab = self.i;
        }
    }
    fn schluessel(&mut self) -> Option<W> {
        self.leer();
        if self.c() != b'"' { return self.falsch(); }
        let k = self.text()?;
        self.leer();
        if self.c() != b':' { return self.falsch(); }
        self.i += 1;
        Some(k)
    }
}

/// Zahltext (Grammatik geprüft) → nächstes f64. `parse` begrenzt den Exponenten; bei langen Texten (`1000…0e-1000000`) werden
/// darum erst Ziffern und Exponent verrechnet. Mehr als 800 Ziffern entscheiden nur noch über „genau in der Mitte“.
fn zahl_wert(b: &[u8]) -> f64 {
    let p = |b: &[u8]| -> f64 { unsafe { core::str::from_utf8_unchecked(b) }.parse().unwrap_or(f64::NAN) };
    if b.len() <= 64 { return p(b); }
    let mut z: Vec<u8> = Vec::with_capacity(832);
    let (mut i, mut e10, mut komma, mut rest) = (0, 0i64, false, false);
    if b[0] == b'-' { z.push(b'-'); i = 1; }
    let vor = z.len();
    while i < b.len() && !matches!(b[i], b'e' | b'E') {
        let c = b[i];
        i += 1;
        if c == b'.' { komma = true; continue; }
        if z.len() == vor && c == b'0' { if komma { e10 -= 1; } continue; }
        if z.len() < vor + 800 { z.push(c); if komma { e10 -= 1; } continue; }
        rest |= c != b'0';
        if !komma { e10 += 1; }
    }
    if z.len() == vor { return 0.0; }
    if rest { z.push(b'1'); e10 -= 1; }
    if i < b.len() {
        i += 1;
        let neg = b[i] == b'-';
        if matches!(b[i], b'+' | b'-') { i += 1; }
        let mut e = 0i64;
        for &c in &b[i..] { e = (e * 10 + (c - b'0') as i64).min(1 << 50); }
        e10 += if neg { -e } else { e };
    }
    let mut t = Tb(z);
    t.s("e").n(e10.clamp(-60000, 60000) as f64);
    p(&t.0)
}

pub fn lies(t: W) -> Option<W> {
    let _frei = crate::freigeben();
    let mut l = Leser { b: bytes(t), i: 0, puf: Tb::neu() };
    if l.b.starts_with(b"\xEF\xBB\xBF") { l.i = 3; }   // ein BOM am Anfang ist erlaubt, zählt aber als Zeichen
    let mut offen: Vec<Offen> = Vec::new();
    let mut werte: Vec<W> = Vec::new();
    fn dazu(werte: &mut Vec<W>, w: W) -> Option<()> {
        if werte.len() == werte.capacity() && !platz(werte.len() as u64 * 18) { return None; }
        werte.push(w);
        Some(())
    }
    loop {
        l.leer();
        let mut w = match l.c() {
            c @ (b'[' | b'{') => {
                tief_genug(offen.len())?;
                l.i += 1;
                l.leer();
                let liste = c == b'[';
                if l.c() != c + 2 {   // ']' und '}' liegen zwei hinter ihrer Klammer
                    offen.push(Offen { liste, ab: werte.len() });
                    if !liste { let k = l.schluessel()?; dazu(&mut werte, k)?; }
                    continue;
                }
                l.i += 1;
                if liste { blech(Vec::new()) } else { neu_karte() }
            }
            b'"' => l.text()?,
            b't' => l.wort("true", JA)?,
            b'f' => l.wort("false", NEIN)?,
            b'n' => l.wort("null", KARTON)?,
            _ => l.zahl()?,
        };
        // w einsortieren und alles schließen, was jetzt endet
        loop {
            speicher_pruefen();
            if sig() { return None; }
            l.leer();
            let Some(o) = offen.last() else { return if l.i < l.b.len() { l.falsch() } else { Some(w) } };
            let (liste, ab) = (o.liste, o.ab);
            dazu(&mut werte, w)?;
            if l.c() == b',' {
                l.i += 1;
                if !liste { let k = l.schluessel()?; dazu(&mut werte, k)?; }
                break;
            }
            if l.c() != if liste { b']' } else { b'}' } { return l.falsch(); }
            l.i += 1;
            let v = &werte[ab..];
            if !platz(v.len() as u64 * if liste { 9 } else { 32 }) { return None; }
            w = if liste { blech(v.to_vec()) } else {
                let k = neu_karte();
                let m = karte(k);
                m.k.reserve_exact(v.len() / 2);
                m.v.reserve_exact(v.len() / 2);
                for p in v.chunks_exact(2) { lege(m, p[0], p[1]); }
                k
            };
            werte.truncate(ab);
            offen.pop();
        }
    }
}

// ================================================================ schreiben
fn text_json(s: &[u8], t: &mut Tb) {
    t.s("\"");
    let mut ab = 0;
    for (i, &c) in s.iter().enumerate() {
        if c >= 0x20 && c != b'"' && c != b'\\' { continue; }
        t.b(&s[ab..i]);
        ab = i + 1;
        match c {
            b'"' => t.s("\\\""), b'\\' => t.s("\\\\"), 8 => t.s("\\b"), 9 => t.s("\\t"), 10 => t.s("\\n"), 12 => t.s("\\f"), 13 => t.s("\\r"),
            _ => { let h = b"0123456789abcdef"; t.s("\\u00").b(&[h[c as usize >> 4], h[c as usize & 15]]) }
        };
    }
    t.b(&s[ab..]).s("\"");
}

/// offener Behälter: `i` = nächster Platz, `n` = geschriebene Werte
struct Schreib { w: W, i: usize, n: usize }

/// Ort in der Struktur, z. B. „ (bei faelle[2].datum)“; Stellen ab 1, ungewöhnliche Schlüssel als ["…"],
/// ab elf Ebenen nur die ersten und letzten fünf
fn ort(offen: &[Schreib], t: &mut Tb) {
    if offen.is_empty() { t.s("."); return; }
    t.s(" (bei ");
    let n = offen.len();
    for (j, o) in offen.iter().enumerate() {
        if n > 10 && (5..n - 5).contains(&j) { if j == 5 { t.s("…"); } continue; }
        if art(o.w) == A_BLECH { t.s("[").n(o.n as f64).s("]"); continue; }
        let k = bytes(karte(o.w).k[o.i - 1]);
        if !k.is_empty() && !k[0].is_ascii_digit() && k.iter().all(|&c| c >= 0x80 || c.is_ascii_alphanumeric() || c == b'_') {
            if j > 0 { t.s("."); }
            t.b(k);
        } else { t.s("["); text_json(k, t); t.s("]"); }
    }
    t.s(").");
}
#[cold]
fn geht_nicht<T>(klasse: u32, vor: &str, mitte: Option<W>, nach: &str, offen: &[Schreib]) -> Option<T> {
    let mut t = Tb::neu();
    t.s(vor);
    if let Some(w) = mitte { if ist_zahl(w) && klasse == K_LAUFZEIT { t.n(f(w)); } else { typ_name(w, &mut t); } }
    t.s(nach);
    ort(offen, &mut t);
    if !sig() { wirf_tb(klasse, &t); }
    None
}

/// Aufbau wie `JSON.stringify(wert, null, einzug)`
pub fn schreibe(mut v: W, einzug: usize) -> Option<W> {
    let _frei = crate::freigeben();
    let mut t = Tb::neu();
    let mut offen: Vec<Schreib> = Vec::new();
    let zeile = |t: &mut Tb, tiefe: usize| {
        if einzug == 0 { return; }
        t.s("\n");
        for _ in 0..tiefe { t.b(&b"        "[..einzug]); }
    };
    loop {
        if v == KARTON || v == UNDEF || v == WEG { t.s("null"); }
        else if ist_bool(v) { t.s(if v == JA { "true" } else { "false" }); }
        else if ist_zahl(v) {
            if !f(v).is_finite() { return geht_nicht(K_LAUFZEIT, "JSON kennt kein ", Some(v), "", &offen); }
            t.n(f(v));
        } else {
            match art(v) {
                A_TEXT => text_json(bytes(v), &mut t),
                A_BLECH | A_KARTE => {
                    if offen.iter().any(|o| o.w == v) { return geht_nicht(K_LAUFZEIT, "Json.schreibe() kann nichts schreiben, das sich selbst enthält", None, "", &offen); }
                    tief_genug(offen.len())?;
                    offen.push(Schreib { w: v, i: 0, n: 0 });
                    t.s(if art(v) == A_BLECH { "[" } else { "{" });
                }
                _ => return geht_nicht(K_TYP, "Json.schreibe() kann ", Some(v), " nicht schreiben", &offen),
            }
        }
        // nächster Wert; Behälter ohne weitere Werte schließen
        loop {
            if sig() { return None; }
            let tiefe = offen.len();
            let Some(o) = offen.last_mut() else { let w = t.fertig(); return if sig() { None } else { Some(w) } };
            let liste = art(o.w) == A_BLECH;
            let ende = if liste { blech_v(o.w).len() } else {
                let m = karte(o.w);
                while o.i < m.k.len() && m.k[o.i] == UNDEF { o.i += 1; }   // gelöschte Plätze
                m.k.len()
            };
            if o.i < ende {
                if o.n > 0 { t.s(","); }
                zeile(&mut t, tiefe);
                o.i += 1;
                o.n += 1;
                if liste { v = blech_v(o.w)[o.i - 1]; break; }
                let m = karte(o.w);
                let k = m.k[o.i - 1];
                v = m.v[o.i - 1];
                if art(k) != A_TEXT { return geht_nicht(K_TYP, "Schlüssel sind in JSON Texte, nicht ", Some(k), "", &offen[..tiefe - 1]); }
                text_json(bytes(k), &mut t);
                t.s(if einzug > 0 { ": " } else { ":" });
                break;
            }
            if o.n > 0 { zeile(&mut t, tiefe - 1); }
            t.s(if liste { "]" } else { "}" });
            offen.pop();
        }
    }
}
