//! Stammtisch – Räume für mehrere Gäste (SPEC §19, K-200 … K-204). Spiegel von `site/js/pizza/std/stammtisch.js`: dieselbe
//! Raumlogik (bestätigter Stand, offene Schreibvorgänge, Rückkehr) mit denselben Befehlen in derselben Reihenfolge. Der Host ist
//! nur das Rohr zum Dienst (HOST-ABI §2, Gruppe `stammtisch`): Befehle hinaus, Ereignisse herein, beides als JSON.

use crate::klassen::*;
use crate::namen::*;
use crate::ops::*;
use crate::std_m::a;
use crate::text::*;
use crate::theke::{schmutzig, ui_funktion};
use crate::vorrat::{auslagern, einlagern, j_lies, j_schreibe, j_text, J};
use crate::wert::*;
use crate::{sig, z};
use alloc::string::String;
use alloc::vec::Vec;

pub const A_TISCH: u32 = 25;
pub const T_TISCH: &str = "Den Stammtisch gibt es nur in der Hauptküche.";

const NACHRICHT_MAX: usize = 16 * 1024;
const ZUSTAND_MAX: usize = 256 * 1024;
const SCHLUESSEL_MAX: usize = 2000;
const PROFIL_MAX: usize = 1024;
const EBENEN: u32 = 100;
/// so viele Schreibvorgänge dürfen auf Quittung warten; weitere werden zusammengefasst
const UNTERWEGS: usize = 8;
/// Ereignisse je Abholung, dann ist die Oberfläche wieder dran
const STAPEL: u32 = 256;
/// Quellen für Bindungen: Raum (Status, Gäste …) und Zustand
const F_RAUM: u32 = 0;
const F_ZUSTAND: u32 = 1;

#[link(wasm_import_module = "pizza")]
extern "C" {
    /// Befehl als JSON; 0 = kein Stammtisch da
    fn stammtisch_tu(p: *const u8, n: usize) -> i32;
    /// nächstes Ereignis ohne Warten: 0 = keins, > kap = nötige Größe
    fn stammtisch_lies(p: *mut u8, kap: i32) -> i32;
}

/// Nach Schlüsseln (Bytes = Codepunkte) sortierte Zuordnung
#[derive(Clone, Default)]
struct Karte { e: Vec<(String, String)> }
impl Karte {
    fn platz(&self, s: &str) -> Result<usize, usize> { self.e.binary_search_by(|x| x.0.as_bytes().cmp(s.as_bytes())) }
    fn hole(&self, s: &str) -> Option<&String> { self.platz(s).ok().map(|i| &self.e[i].1) }
    fn setze(&mut self, s: &str, w: &str) {
        match self.platz(s) { Ok(i) => self.e[i].1 = String::from(w), Err(i) => self.e.insert(i, (String::from(s), String::from(w))) }
    }
    fn weg(&mut self, s: &str) { if let Ok(i) = self.platz(s) { self.e.remove(i); } }
    fn len(&self) -> usize { self.e.len() }
    fn namen(&self) -> impl Iterator<Item = String> + '_ { self.e.iter().map(|x| x.0.clone()) }
    fn text(&self, o: &mut String) {
        o.push('[');
        for (i, (s, w)) in self.e.iter().enumerate() {
            if i > 0 { o.push(','); }
            o.push('['); j_text(s, o); o.push(','); o.push_str(w); o.push(']');
        }
        o.push(']');
    }
}

fn jt(s: &str) -> String { let mut o = String::new(); j_text(s, &mut o); o }
fn js(j: &J) -> String { let mut o = String::new(); j_schreibe(j, &mut o); o }
fn gewicht(s: &str, w: &str) -> usize { jt(s).len() + w.len() }
fn zahl_text(x: f64) -> String { js(&J::Num(x)) }

#[derive(Clone, PartialEq)]
struct Gast { id: String, platz: f64, profil: String, zuschauen: bool }

struct Vorgang { nr: f64, frei: bool, paare: Karte, weg: Karte, ersetze: bool, unterwegs: bool }

#[derive(Clone, Copy, PartialEq)]
enum Status { Zu, Verbindet, Offen, Getrennt }
impl Status { fn text(self) -> &'static str { match self { Status::Zu => "zu", Status::Verbindet => "verbindet", Status::Offen => "offen", Status::Getrennt => "getrennt" } } }

/// von leer = niemand Bestimmtes; alt = zuletzt gemeldeter Wert
struct Neues { s: String, von: String, alt: Option<String> }

/// Alles, was mit dem Verlassen des Raums vergessen wird
struct Raum {
    status: Status, grund: Option<&'static str>,
    code: Option<String>, ich: Option<String>, marke: Option<String>, neu: bool, platz: f64,
    profil: String, zuschauen: bool,
    gaeste: Vec<Gast>, gaeste_neu: bool,
    /// vom Dienst bestätigt; Werte als JSON-Text
    stand: Karte,
    /// eigene Schreibvorgänge ohne Quittung
    offen: Vec<Vorgang>,
    /// bestätigt + offen = was das Programm sieht
    sicht: Karte, sicht_bytes: usize,
    nr: f64,
    /// noch nicht gemeldete Änderungen, nach Schlüsseln sortiert
    neues: Vec<Neues>,
}
impl Raum {
    fn leer() -> Raum {
        Raum { status: Status::Zu, grund: None, code: None, ich: None, marke: None, neu: false, platz: 0.0, profil: String::from("null"), zuschauen: false,
            gaeste: Vec::new(), gaeste_neu: false, stand: Karte::default(), offen: Vec::new(), sicht: Karte::default(), sicht_bytes: 0, nr: 0.0, neues: Vec::new() }
    }
    fn drin(&self) -> bool { matches!(self.status, Status::Offen | Status::Getrennt) }
    /// Wert eines Schlüssels aus bestätigtem Stand und offenen Schreibvorgängen
    fn wert_von(&self, s: &str) -> Option<&String> {
        for o in self.offen.iter().rev() {
            if o.frei { continue; }
            if let Some(w) = o.paare.hole(s) { return Some(w); }
            if o.ersetze || o.weg.hole(s).is_some() { return None; }
        }
        self.stand.hole(s)
    }
}

#[repr(C)]
struct TischObj { art: u32, _r: u32, bereich: W }
struct Tisch {
    w: W,
    bei_status: W, bei_gaesten: W, bei_nachricht: W, bei_aenderung: W,
    /// zählt je betrete; Ereignisse älterer Verbindungen gelten nicht
    verbindung: f64,
    gemeldet: Status,
    /// Stelle des letzten betrete (für W0105)
    knoten: i32,
    w0105: bool,
    r: Raum,
}
static mut TISCH: Option<Tisch> = None;
#[allow(static_mut_refs)]
fn t() -> &'static mut Tisch { unsafe { TISCH.as_mut().unwrap_unchecked() } }
#[allow(static_mut_refs)]
pub fn da() -> bool { unsafe { TISCH.is_some() } }

pub fn typ_passt(typ: u32, v: W) -> Option<bool> { if bytes(name_text(typ)) == b"Stammtisch" { Some(art(v) == A_TISCH) } else { None } }
pub fn ist_klasse(id: u32) -> bool { bytes(name_text(id)) == b"Stammtisch" }
pub fn text_in(v: W, tb: &mut Tb) { tb.s("Stammtisch(").t(obj::<TischObj>(v).bereich).s(")"); }

fn ben_arg(pos: &[W], ben: &Ben, i: usize, name: &str) -> W {
    if i < pos.len() { return pos[i]; }
    for &(n, w) in ben.iter() { if bytes(name_text(n)) == name.as_bytes() { return w; } }
    UNDEF
}
/// Lesen in einer Bindung merken (deren Listen gehören der Theke: ohne Freigabe)
fn quelle(o: W, feld: u32) { let _ohne = crate::ohne_freigabe(); crate::theke::quelle(o, feld); }
fn oder_karton(w: W) -> W { if w == UNDEF { KARTON } else { w } }

/// `neu Stammtisch(bereich)`
pub fn neu(pos: &[W], ben: &Ben) -> W {
    if crate::kueche::nur_hauptkueche(T_TISCH) { return KARTON; }
    let b = ben_arg(pos, ben, 0, "bereich");
    let bereich = if b == UNDEF || b == KARTON { neu_str("") } else { text(b) };
    if sig() { return KARTON; }
    let r = bytes(bereich);
    if r.is_empty() || r.len() > 40 || !r.iter().all(|&c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-') {
        let mut tb = Tb::neu(); tb.s("Ungültiger Bereich '").t(bereich).s("' (erlaubt: a–z, 0–9, '-', 1–40 Zeichen).");
        wirf_tb(K_LAUFZEIT, &tb);
        return KARTON;
    }
    if da() { wirf_ananas(K_LAUFZEIT, "Es gibt nur einen Stammtisch pro Programm."); return KARTON; }
    let w = neu_w(TischObj { art: A_TISCH, _r: 0, bereich });
    unsafe {
        TISCH = Some(Tisch { w, bei_status: KARTON, bei_gaesten: KARTON, bei_nachricht: KARTON, bei_aenderung: KARTON,
            verbindung: 0.0, gemeldet: Status::Zu, knoten: 0, w0105: false, r: Raum::leer() });
    }
    w
}

// ---------------------------------------------------------------- Prüfungen
fn schluessel(w: W) -> Option<String> {
    let w = oder_karton(w);
    if art(w) == A_TEXT { return Some(String::from(s(w))); }
    let mut tb = Tb::neu();
    tb.s("Schlüssel am Stammtisch müssen Texte sein, nicht "); darstellung(w, &mut tb); tb.s(".");
    wirf_tb(K_TYP, &tb);
    None
}
fn flach(j: &J, rest: u32) -> bool {
    match j {
        J::Arr(v) => rest > 0 && v.iter().all(|x| flach(x, rest - 1)),
        J::Obj(o) => rest > 0 && o.iter().all(|(_, p)| match p {
            J::Arr(paare) => paare.iter().all(|x| if let J::Arr(q) = x { q.get(1).map(|w| flach(w, rest - 1)).unwrap_or(true) } else { true }),
            _ => true,
        }),
        _ => true,
    }
}
/// Pizza-Wert → JSON-Text (Wertform K-080), geprüft auf Tiefe und – mit Text – auf Größe; None = geworfen
fn wert_text(v: W, grenze: Option<(usize, &str)>) -> Option<String> {
    let j = einlagern(v)?;
    if !flach(&j, EBENEN) { wirf_ananas(K_LAUFZEIT, "Der Wert ist zu tief geschachtelt (höchstens 100 Ebenen)."); return None; }
    let o = js(&j);
    if let Some((max, text)) = grenze { if o.len() > max { wirf_ananas(K_LAUFZEIT, text); return None; } }
    Some(o)
}
fn profil_text(v: W) -> Option<String> { wert_text(v, Some((PROFIL_MAX, "Das Profil ist zu groß (höchstens 1 KiB)."))) }
/// passt der Zustand noch? false = geworfen
fn platz(mut b: usize, mut n: usize) -> bool {
    for o in t().r.offen.iter() { if o.frei { b += gewicht(&o.paare.e[0].0, &o.paare.e[0].1); n += 1; } }
    if b > ZUSTAND_MAX || n > SCHLUESSEL_MAX { wirf_ananas(K_LAUFZEIT, "Der Zustand am Stammtisch ist voll (höchstens 256 KiB und 2000 Schlüssel)."); return false; }
    true
}

// ---------------------------------------------------------------- Host
fn tu(befehl: &str) -> bool { unsafe { stammtisch_tu(befehl.as_ptr(), befehl.len()) == 1 } }
fn sende_n(n: &str) {
    let mut o = String::from("{\"tu\":\"sende\",\"nr\":");
    o.push_str(&zahl_text(t().verbindung)); o.push_str(",\"n\":"); o.push_str(n); o.push('}');
    tu(&o);
}
fn tu_nr(was: &str) -> bool {
    let mut o = String::from("{\"tu\":\""); o.push_str(was); o.push_str("\",\"nr\":"); o.push_str(&zahl_text(t().verbindung)); o.push('}');
    tu(&o)
}
fn naechstes() -> Option<J> {
    let mut puf: Vec<u8> = alloc::vec![0u8; 4096];
    loop {
        let n = unsafe { stammtisch_lies(puf.as_mut_ptr(), puf.len() as i32) };
        if n <= 0 { return None; }
        let n = n as usize;
        if n > puf.len() { puf = alloc::vec![0u8; n]; continue; }
        return Some(j_lies(&puf[..n]).unwrap_or(J::Null));
    }
}

// ---------------------------------------------------------------- Raum
fn fehlt() {
    zu(Some("nicht erreichbar"));
    if t().w0105 { return; }
    t().w0105 = true;
    crate::start::warnung("W0105", "Kein Stammtisch verfügbar – der Raum bleibt zu.", t().knoten);
}
fn verlasse() {
    if t().r.status != Status::Zu { schicke(true); tu_nr("trenne"); }
    zu(None);
}
/// Raum vergessen; meldet Status und Gäste, aber nicht jeden Schlüssel
fn zu(grund: Option<&'static str>) {
    let gaeste = !t().r.gaeste.is_empty();
    t().r = Raum::leer();
    t().r.grund = grund; t().r.gaeste_neu = gaeste;
    schmutzig(t().w, F_RAUM); schmutzig(t().w, F_ZUSTAND);
}
/// Eigenes Profil oder Zuschauen geändert: in der Gästeliste sofort
fn ich_neu() {
    let r = &mut t().r;
    let Some(ich) = r.ich.as_ref() else { return };
    let Some(g) = r.gaeste.iter_mut().find(|g| g.id == *ich) else { return };
    g.profil = r.profil.clone(); g.zuschauen = r.zuschauen;
    r.gaeste_neu = true;
    schmutzig(t().w, F_RAUM);
}
fn sende_profil() {
    let mut n = String::from("{\"v\":1,\"typ\":\"profil\",\"profil\":"); n.push_str(&t().r.profil); n.push('}');
    sende_n(&n);
}
fn sende_zuschauen() { sende_n(if t().r.zuschauen { "{\"v\":1,\"typ\":\"zuschauen\",\"zuschauen\":true}" } else { "{\"v\":1,\"typ\":\"zuschauen\",\"zuschauen\":false}" }); }

/// Eigener Schreibvorgang (ein Schritt): gilt hier sofort, geht beim nächsten Abholen hinaus. Was nichts ändert, bleibt weg.
fn schreibe(mut paare: Karte, mut weg: Karte, ersetze: bool) {
    let r = &mut t().r;
    if !r.drin() || r.zuschauen { return; }
    if ersetze {
        if paare.e == r.sicht.e { return; }
    } else {
        paare.e.retain(|(s, w)| r.sicht.hole(s) != Some(w));
        weg.e.retain(|(s, _)| r.sicht.hole(s).is_some());
        if paare.len() + weg.len() == 0 { return; }
    }
    let (mut b, mut n) = if ersetze { (0, 0) } else { (r.sicht_bytes, r.sicht.len()) };
    for (s, w) in paare.e.iter() {
        b += gewicht(s, w);
        match if ersetze { None } else { r.sicht.hole(s) } { Some(alt) => b -= gewicht(s, alt), None => n += 1 }
    }
    if paare.len() > 0 && !platz(b, n) { return; }
    let betroffen: Vec<String> = if ersetze { r.sicht.namen().chain(paare.namen()).collect() } else { paare.namen().chain(weg.namen()).collect() };
    match r.offen.last_mut() {
        // noch nicht hinausgegangen: zusammenfassen
        Some(l) if !l.frei && !l.unterwegs => {
            if ersetze { l.paare = paare; l.weg = Karte::default(); l.ersetze = true; }
            else {
                for (s, w) in paare.e.iter() { l.paare.setze(s, w); l.weg.weg(s); }
                for (s, _) in weg.e.iter() { l.paare.weg(s); if !l.ersetze { l.weg.setze(s, ""); } }
            }
        }
        _ => {
            r.nr += 1.0;
            r.offen.push(Vorgang { nr: r.nr, frei: false, paare, weg, ersetze, unterwegs: false });
        }
    }
    let ich = r.ich.clone().unwrap_or_default();
    rechne(&betroffen, &ich);
}
/// Sicht für diese Schlüssel neu bestimmen; echte Änderungen vormerken (von leer = karton)
fn rechne(schluessel: &[String], von: &str) {
    let r = &mut t().r;
    let mut anders = false;
    for s in schluessel {
        let w = r.wert_von(s).cloned();
        let alt = r.sicht.hole(s).cloned();
        if alt == w { continue; }
        anders = true;
        if let Some(alt) = alt.as_ref() { r.sicht_bytes -= gewicht(s, alt); }
        // gemeldet wird nur, was sich gegenüber der letzten Meldung geändert hat (hin und zurück ist keine Änderung)
        match r.neues.binary_search_by(|x| x.s.as_bytes().cmp(s.as_bytes())) {
            Err(i) => r.neues.insert(i, Neues { s: s.clone(), von: String::from(von), alt }),
            Ok(i) if r.neues[i].alt == w => { r.neues.remove(i); }
            Ok(i) => r.neues[i].von = String::from(von),
        }
        match w { None => r.sicht.weg(s), Some(w) => { r.sicht_bytes += gewicht(s, &w); r.sicht.setze(s, &w); } }
    }
    if anders { schmutzig(t().w, F_ZUSTAND); }
}
/// Offene Schreibvorgänge hinausschicken; ohne `alle` nur, solange wenige unterwegs sind (der Rest fasst sich zusammen)
fn schicke(alle: bool) {
    if t().r.status != Status::Offen { return; }
    let mut n = 0;
    for i in 0..t().r.offen.len() {
        let o = &mut t().r.offen[i];
        if o.unterwegs { n += 1; continue; }
        if !alle && n >= UNTERWEGS { return; }
        n += 1;
        o.unterwegs = true;
        let mut m = String::from(if o.frei { "{\"v\":1,\"typ\":\"frei\",\"nr\":" } else { "{\"v\":1,\"typ\":\"lege\",\"nr\":" });
        m.push_str(&zahl_text(o.nr));
        if o.frei {
            m.push_str(",\"schluessel\":"); j_text(&o.paare.e[0].0, &mut m);
            m.push_str(",\"wert\":"); m.push_str(&o.paare.e[0].1);
        } else {
            m.push_str(",\"paare\":"); o.paare.text(&mut m);
            if o.weg.len() > 0 {
                m.push_str(",\"weg\":[");
                for (i, (s, _)) in o.weg.e.iter().enumerate() { if i > 0 { m.push(','); } j_text(s, &mut m); }
                m.push(']');
            }
            if o.ersetze { m.push_str(",\"ersetze\":true"); }
        }
        m.push('}');
        sende_n(&m);
    }
}
/// Programmende: letzte Schreibvorgänge hinaus; den Raum verlässt der Host
pub fn ende() { if da() { let _frei = crate::freigeben(); schicke(true); } }
/// nach jedem Herd-Bild: was fn geschrieben hat, geht gleich hinaus
pub fn nach_bild() { if da() { let _frei = crate::freigeben(); schicke(false); } }

// ---------------------------------------------------------------- Abholen und melden
/// theke = Theke-Objekt oder KARTON (Herd): ist das Fenster inzwischen geschlossen?
fn fenster_zu(theke: W) -> bool {
    if theke != KARTON { crate::theke::ist_geschlossen(theke) } else { crate::herd::schliessen_angefordert() || !crate::herd::fenster_offen() }
}
fn rufe_frei(f: W, pos: &[W], knoten: i32) { let _ohne = crate::ohne_freigabe(); rufe(f, pos, &[], knoten); }

/// Ereignisse des Hosts abholen und melden (in bediene und vor jedem Herd-Takt). true = mehr kann warten; bei Signal false
pub fn abholen(theke: W, knoten: i32) -> bool {
    let _frei = crate::freigeben();
    let mut i = 0;
    loop {
        melde(theke, knoten);
        if sig() { return false; }
        schicke(false);
        if fenster_zu(theke) { return false; }
        if i == STAPEL { return true; }
        i += 1;
        let Some(ev) = naechstes() else { return false };
        // K-087: jedes Ereignis von außen beginnt mit frischem Schrittbudget (eigene Schreibvorgänge nicht)
        unsafe { crate::pf::LIMIT_BASIS = z().schritte; }
        crate::pf::neu_grenze();
        ereignis(&ev, knoten);
        // K-089: viele Nachrichten ohne eigene Prüfstelle
        if !sig() { crate::speicher_pruefen(); }
        if sig() { return false; }
    }
}
/// Vorgemerkte Meldungen: erst der Status, dann die Gäste, dann die Schlüssel der Reihe nach
fn melde(theke: W, knoten: i32) {
    while !sig() && !fenster_zu(theke) {
        let t = t();
        if t.r.status != t.gemeldet {
            t.gemeldet = t.r.status;
            if t.bei_status != KARTON { rufe_frei(t.bei_status, &[neu_str(t.r.status.text())], knoten); }
        } else if t.r.gaeste_neu {
            t.r.gaeste_neu = false;
            if t.bei_gaesten != KARTON { rufe_frei(t.bei_gaesten, &[], knoten); }
        } else if t.r.neues.len() > 0 {
            if t.bei_aenderung == KARTON { t.r.neues = Vec::new(); continue; }
            let Neues { s, von, .. } = t.r.neues.remove(0);
            let w = match t.r.sicht.hole(&s) { Some(w) => lies(w), None => KARTON };
            if sig() { return; }
            let von = if von.is_empty() { KARTON } else { neu_str(&von) };
            rufe_frei(t.bei_aenderung, &[neu_str(&s), w, von], knoten);
        } else { return; }
    }
}
fn lies(w: &str) -> W { match j_lies(w.as_bytes()) { Some(j) => auslagern(&j), None => KARTON } }

fn feld<'a>(j: &'a J, name: &str) -> Option<&'a J> { if let J::Obj(o) = j { o.iter().find(|(k, _)| k == name).map(|x| &x.1) } else { None } }
fn ftext<'a>(j: &'a J, name: &str) -> &'a str { if let Some(J::Str(s)) = feld(j, name) { s } else { "" } }
fn fzahl(j: &J, name: &str) -> f64 { if let Some(J::Num(x)) = feld(j, name) { *x } else { 0.0 } }
fn fja(j: &J, name: &str) -> bool { matches!(feld(j, name), Some(J::Bool(true))) }
fn fliste<'a>(j: &'a J, name: &str) -> &'a [J] { if let Some(J::Arr(v)) = feld(j, name) { v } else { &[] } }

fn ereignis(ev: &J, knoten: i32) {
    if fzahl(ev, "nr") != t().verbindung || t().r.status == Status::Zu { return; }
    match ftext(ev, "typ") {
        "verbunden" => betrete_n(false),
        "getrennt" => { if t().r.status == Status::Offen { t().r.status = Status::Getrennt; schmutzig(t().w, F_RAUM); } }
        "fehlt" => { if t().r.marke.is_none() { fehlt(); } }
        "dienst" => { if let Some(n @ J::Obj(_)) = feld(ev, "n") { dienst(n, knoten); } }
        _ => {}
    }
}
fn betrete_n(mit_stand: bool) {
    let r = &t().r;
    let mut n = String::from("{\"v\":1,\"typ\":\"betrete\",\"bereich\":");
    j_text(s(obj::<TischObj>(t().w).bereich), &mut n);
    n.push_str(",\"code\":"); j_text(r.code.as_deref().unwrap_or(""), &mut n);
    n.push_str(",\"profil\":"); n.push_str(&r.profil);
    n.push_str(if r.zuschauen { ",\"zuschauen\":true" } else { ",\"zuschauen\":false" });
    if let Some(m) = r.marke.as_ref() { n.push_str(",\"marke\":"); j_text(m, &mut n); n.push_str(",\"platz\":"); n.push_str(&zahl_text(r.platz)); }
    if mit_stand { n.push_str(",\"stand\":"); r.stand.text(&mut n); }
    n.push('}');
    sende_n(&n);
}
fn gast(j: &J) -> Gast {
    Gast { id: String::from(ftext(j, "id")), platz: fzahl(j, "platz"), profil: js(feld(j, "profil").unwrap_or(&J::Null)), zuschauen: fja(j, "zuschauen") }
}
fn paare_aus(liste: &[J]) -> Karte {
    let mut k = Karte::default();
    for p in liste { if let J::Arr(q) = p { if let [J::Str(s), w] = q.as_slice() { k.setze(s, &js(w)); } } }
    k
}
fn dienst(n: &J, knoten: i32) {
    match ftext(n, "typ") {
        "raum" => return raum(n),
        "unbekannt" => {
            // Der Dienst hat neu begonnen: Raum aus dem bestätigten Stand wiederherstellen
            if t().r.marke.is_some() && t().r.status == Status::Getrennt { betrete_n(true); }
            return;
        }
        "abgelehnt" => {
            // Ein Rückkehrer versucht es bei Überlast weiter (der Host verbindet neu); sonst ist hier Schluss
            let voll = ftext(n, "grund") == "voll";
            if t().r.marke.is_some() && !voll { return; }
            tu_nr("trenne");
            return zu(Some(if voll { "voll" } else { "überlastet" }));
        }
        _ => {}
    }
    if t().r.status != Status::Offen { return; }
    let r = &mut t().r;
    match ftext(n, "typ") {
        "gast" => {
            let g = gast(feld(n, "gast").unwrap_or(&J::Null));
            match r.gaeste.iter_mut().find(|x| x.id == g.id) { Some(x) => *x = g, None => r.gaeste.push(g) }
            r.gaeste_neu = true;
            schmutzig(t().w, F_RAUM);
        }
        "ging" => {
            let id = ftext(n, "id");
            r.gaeste.retain(|x| x.id != id);
            r.gaeste_neu = true;
            schmutzig(t().w, F_RAUM);
        }
        "nachricht" => {
            if t().bei_nachricht == KARTON { return; }
            let w = auslagern(feld(n, "wert").unwrap_or(&J::Null));
            if sig() { return; }
            rufe_frei(t().bei_nachricht, &[w, neu_str(ftext(n, "von"))], knoten);
        }
        "zustand" => {
            let mut weg = Karte::default();
            for s in fliste(n, "weg") { if let J::Str(s) = s { weg.setze(s, ""); } }
            let betroffen = uebernimm(&Vorgang { nr: 0.0, frei: false, paare: paare_aus(fliste(n, "paare")), weg, ersetze: fja(n, "ersetze"), unterwegs: false });
            rechne(&betroffen, ftext(n, "von"));
        }
        "quittung" => {
            let nr = fzahl(n, "nr");
            let Some(i) = r.offen.iter().position(|o| o.nr == nr) else { return };
            let o = r.offen.remove(i);
            if fja(n, "ok") {
                let betroffen = uebernimm(&o);
                let ich = t().r.ich.clone().unwrap_or_default();
                rechne(&betroffen, &ich);
            } else {
                let betroffen: Vec<String> = if o.ersetze { r.sicht.namen().chain(r.stand.namen()).collect() } else { o.paare.namen().chain(o.weg.namen()).collect() };
                rechne(&betroffen, "");
            }
        }
        _ => {}
    }
}
/// Schreibvorgang in den bestätigten Stand übernehmen → betroffene Schlüssel
fn uebernimm(o: &Vorgang) -> Vec<String> {
    let r = &mut t().r;
    let eigene = o.paare.namen().chain(o.weg.namen());
    if o.ersetze {
        let b = r.stand.namen().chain(r.sicht.namen()).chain(eigene).collect();
        r.stand = o.paare.clone();
        return b;
    }
    for (s, w) in o.paare.e.iter() { r.stand.setze(s, w); }
    for (s, _) in o.weg.e.iter() { r.stand.weg(s); }
    eigene.collect()
}
/// Antwort auf betrete: der ganze Raum. Beim ersten Mal gilt er einfach, nach einer Rückkehr wird nur der Unterschied gemeldet.
fn raum(n: &J) {
    let r = &mut t().r;
    let zurueck = r.marke.is_some();
    let mut gaeste: Vec<Gast> = fliste(n, "gaeste").iter().map(gast).collect();
    if !zurueck || gaeste != r.gaeste { r.gaeste_neu = true; }
    r.status = Status::Offen;
    r.code = Some(String::from(ftext(n, "code"))); r.ich = Some(String::from(ftext(n, "ich"))); r.marke = Some(String::from(ftext(n, "marke")));
    let (mut profil, mut zuschauen) = (false, false);
    if let Some(g) = gaeste.iter_mut().find(|g| g.id == ftext(n, "ich")) {
        r.platz = g.platz;
        // seit dem betrete geändert
        if g.profil != r.profil { g.profil = r.profil.clone(); profil = true; }
        if g.zuschauen != r.zuschauen { g.zuschauen = r.zuschauen; zuschauen = true; }
    }
    r.gaeste = gaeste;
    if profil { sende_profil(); }
    if zuschauen { sende_zuschauen(); }
    let r = &mut t().r;
    if !zurueck { r.neu = fja(n, "neu"); }
    schmutzig(t().w, F_RAUM);
    let mut betroffen: Vec<String> = r.stand.namen().chain(r.sicht.namen()).collect();
    r.stand = paare_aus(fliste(n, "stand"));
    betroffen.extend(r.stand.namen());
    // Was der Dienst schon hat, steckt im Stand; den Rest noch einmal schicken
    let bestaetigt = fzahl(n, "bestaetigt");
    r.offen.retain(|o| o.nr > bestaetigt);
    for o in r.offen.iter_mut() { o.unterwegs = false; }
    rechne(&betroffen, "");
    if !zurueck { t().r.neues = Vec::new(); }
}

// ---------------------------------------------------------------- Methoden
const METHODEN: [(&str, bool); 21] = [
    // (Name, in einer Bindung erlaubt)
    ("beiStatus", true), ("beiGaesten", true), ("beiNachricht", true), ("beiAenderung", true),
    ("status", true), ("grund", true), ("code", true), ("ich", true), ("istNeu", true), ("gaeste", true), ("hole", true), ("schlüssel", true), ("alsText", true),
    ("betrete", false), ("verlasse", false), ("setzeProfil", false), ("setzeZuschauen", false), ("sende", false),
    ("lege", false), ("legeAlle", false), ("entferne", false),
];
const WENN_FREI: &str = "legeWennFrei";
fn eintrag(id: u32) -> Option<(&'static str, bool)> {
    let b = bytes(name_text(id));
    if b == WENN_FREI.as_bytes() { return Some((WENN_FREI, false)); }
    METHODEN.iter().find(|m| m.0.as_bytes() == b).copied()
}
pub fn tabelle_hat(id: u32) -> bool { eintrag(id).is_some() }

fn opt_text(x: &Option<String>) -> W { match x { Some(x) => neu_str(x), None => KARTON } }

pub fn methode(o: W, id: u32, pos: &[W], ben: &Ben, knoten: i32) -> W {
    let Some((name, rein)) = eintrag(id) else { return crate::std_m::nicht_gefunden(o, id) };
    if crate::kueche::nur_hauptkueche(T_TISCH) { return KARTON; }
    if !rein && crate::theke::bindung_laeuft() {
        let mut tb = Tb::neu(); tb.s("Eine Bindung rechnet nur – '").s(name).s("' ist darin nicht erlaubt.");
        wirf_tb(K_LAUFZEIT, &tb);
        return KARTON;
    }
    let _frei = crate::freigeben();   // Karten, JSON und Befehle gehören der Laufzeit
    let erstes = oder_karton(a(pos, 0));
    match name {
        "beiStatus" | "beiGaesten" | "beiNachricht" | "beiAenderung" => {
            let Some(f) = ui_funktion(a(pos, 0), name) else { return KARTON };
            match name { "beiStatus" => t().bei_status = f, "beiGaesten" => t().bei_gaesten = f, "beiNachricht" => t().bei_nachricht = f, _ => t().bei_aenderung = f }
            o
        }
        "betrete" => {
            let c = ben_arg(pos, ben, 0, "code");
            let roh = if c == UNDEF || c == KARTON { neu_str("") } else { text(c) };
            if sig() { return KARTON; }
            let code = s(roh).trim_matches(|c| matches!(c, ' ' | '\t' | '\r' | '\n')).to_ascii_uppercase();
            let gut = |c: u8| (c.is_ascii_uppercase() && c != b'I' && c != b'O') || (b'2'..=b'9').contains(&c);
            if !(code.is_empty() || code.len() == 4 && code.bytes().all(gut)) {
                let mut tb = Tb::neu(); tb.s("Ungültiger Raumcode '").t(roh).s("' (vier Zeichen: A–Z ohne I und O, 2–9).");
                wirf_tb(K_LAUFZEIT, &tb);
                return KARTON;
            }
            let Some(profil) = profil_text(oder_karton(ben_arg(pos, ben, 1, "profil"))) else { return KARTON };
            let zs = ben_arg(pos, ben, 2, "zuschauen");
            let zuschauen = zs != UNDEF && bool_pruefen(zs);
            if sig() { return KARTON; }
            verlasse();
            t().knoten = knoten;
            t().verbindung += 1.0;
            if !tu_nr("verbinde") { fehlt(); return o; }
            let r = &mut t().r;
            if !code.is_empty() { r.code = Some(code); }
            r.profil = profil; r.zuschauen = zuschauen;
            r.status = Status::Verbindet;
            schmutzig(o, F_RAUM);
            o
        }
        "verlasse" => { verlasse(); o }
        "status" => { quelle(o, F_RAUM); neu_str(t().r.status.text()) }
        "grund" => { quelle(o, F_RAUM); match t().r.grund { Some(g) => neu_str(g), None => KARTON } }
        "code" => { quelle(o, F_RAUM); if t().r.drin() { opt_text(&t().r.code) } else { KARTON } }
        "ich" => { quelle(o, F_RAUM); opt_text(&t().r.ich) }
        "istNeu" => { quelle(o, F_RAUM); bool_w(t().r.neu) }
        "gaeste" => {
            quelle(o, F_RAUM);
            let mut v = Vec::new();
            for g in t().r.gaeste.iter() {
                let m = crate::karte::neu_karte();
                for (k, w) in [("id", neu_str(&g.id)), ("platz", zahl(g.platz)), ("profil", lies(&g.profil)), ("zuschauen", bool_w(g.zuschauen))] {
                    if sig() { return KARTON; }
                    crate::karte::lege(crate::karte::karte(m), neu_str(k), w);
                }
                v.push(m);
            }
            blech(v)
        }
        "setzeProfil" => {
            let Some(p) = profil_text(erstes) else { return KARTON };
            if t().r.status == Status::Zu || p == t().r.profil { return o; }
            t().r.profil = p;
            ich_neu();
            if t().r.status == Status::Offen { sende_profil(); }
            o
        }
        "setzeZuschauen" => {
            let zs = bool_pruefen(erstes);
            if sig() { return KARTON; }
            if t().r.status == Status::Zu || zs == t().r.zuschauen { return o; }
            schicke(true);   // was vorher geschrieben wurde, zählt noch
            t().r.zuschauen = zs;
            ich_neu();
            if t().r.status == Status::Offen { sende_zuschauen(); }
            o
        }
        "sende" => {
            let Some(w) = wert_text(erstes, Some((NACHRICHT_MAX, "Die Nachricht ist zu groß (höchstens 16 KiB)."))) else { return KARTON };
            if t().r.status != Status::Offen { return o; }
            schicke(true);   // erst der Zustand, dann die Nachricht dazu
            let mut n = String::from("{\"v\":1,\"typ\":\"sende\",\"wert\":"); n.push_str(&w); n.push('}');
            sende_n(&n);
            o
        }
        "lege" => {
            let Some(s) = schluessel(a(pos, 0)) else { return KARTON };
            let Some(w) = wert_text(oder_karton(a(pos, 1)), None) else { return KARTON };
            let (mut paare, mut weg) = (Karte::default(), Karte::default());
            if w == "null" { weg.setze(&s, ""); } else { paare.setze(&s, &w); }
            schreibe(paare, weg, false);
            if sig() { KARTON } else { o }
        }
        "legeAlle" => {
            if art(erstes) != A_KARTE {
                let mut tb = Tb::neu(); tb.s("legeAlle() braucht eine Speisekarte, nicht "); darstellung(erstes, &mut tb); tb.s(".");
                wirf_tb(K_TYP, &tb);
                return KARTON;
            }
            let e = ben_arg(pos, ben, 1, "ersetze");
            let ersetze = e != UNDEF && bool_pruefen(e);
            if sig() { return KARTON; }
            let (mut paare, mut weg) = (Karte::default(), Karte::default());
            let m = crate::karte::karte(erstes);
            for i in 0..crate::karte::schluessel(m).len() {
                let Some(s) = schluessel(crate::karte::schluessel(m)[i]) else { return KARTON };
                let Some(w) = wert_text(crate::karte::werte(m)[i], None) else { return KARTON };
                if w != "null" { paare.setze(&s, &w); } else if !ersetze { weg.setze(&s, ""); }
            }
            schreibe(paare, weg, ersetze);
            if sig() { KARTON } else { o }
        }
        "entferne" => {
            let Some(s) = schluessel(a(pos, 0)) else { return KARTON };
            let mut weg = Karte::default();
            weg.setze(&s, "");
            schreibe(Karte::default(), weg, false);
            o
        }
        WENN_FREI => {
            let Some(s) = schluessel(a(pos, 0)) else { return KARTON };
            let Some(w) = wert_text(oder_karton(a(pos, 1)), None) else { return KARTON };
            let r = &mut t().r;
            if !r.drin() || r.zuschauen || w == "null" || r.sicht.hole(&s).is_some() { return o; }
            // schon gefragt, noch keine Antwort
            if r.offen.iter().any(|x| x.frei && x.paare.e[0].0 == s) { return o; }
            if !platz(r.sicht_bytes + gewicht(&s, &w), r.sicht.len() + 1) { return KARTON; }
            let mut paare = Karte::default();
            paare.setze(&s, &w);
            r.nr += 1.0;
            r.offen.push(Vorgang { nr: r.nr, frei: true, paare, weg: Karte::default(), ersetze: false, unterwegs: false });
            o
        }
        "hole" => {
            let Some(s) = schluessel(a(pos, 0)) else { return KARTON };
            quelle(o, F_ZUSTAND);
            if let Some(w) = t().r.sicht.hole(&s) { return lies(w); }
            oder_karton(ben_arg(pos, ben, 1, "ersatz"))
        }
        "schlüssel" => { quelle(o, F_ZUSTAND); blech(t().r.sicht.e.iter().map(|x| neu_str(&x.0)).collect()) }
        _ => text(o),
    }
}
