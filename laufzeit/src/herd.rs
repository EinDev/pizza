//! Herd – Spiel-Engine (SPEC §18, HERD.md, herd/README.md §3): dünne Anbindung an den Herd-Kern über die
//! Importgruppe `herd` (HOST-ABI §2). Szene, Systeme, Prüfungen und Fehlertexte leben im Kern; hier stehen nur
//! Sprachtypen, Objektidentität (Handle → Objekt), Textformen, Spielschleife, Eingabe und Fenster-Ereignisse.
//!
//! Spiegel von `site/js/pizza.js` (Abschnitt HERD): dieselbe Folge von Kern-Aufrufen ⇒ bitgleiche Szenen-/Paket-Hashes.
//! Komponenten kommen generisch aus dem Schema des geladenen Kerns (`schema_json`) – eine neue Komponente braucht
//! hier keine Änderung (HERD.md §9).
//!
//! Importe: Modul `herd` = die Exporte von `kern.wasm` unter gleichem Namen (Zeiger zeigen in den Speicher **des
//! Kerns**; die Laufzeit dereferenziert sie nie), Modul `pizza`: `herd_kern`, `herd_schreibe`/`herd_lies`
//! (Kopierweg Programm-Speicher ↔ Kern-Speicher), `herd_warte`, `herd_senden`.

use crate::klassen::*;
use crate::ops::*;
use crate::namen::*;
use crate::text::*;
use crate::wert::*;
use crate::{sig, z, zahl as zl};
use alloc::string::String;
use alloc::vec::Vec;

pub const A_HERD: u32 = 40;
pub const A_TEIL: u32 = 41;
pub const A_KOMP: u32 = 42;
pub const A_FORM: u32 = 43;
pub const A_BILDCHEN: u32 = 44;
/// Modell (H-K16); 45/46 gehören Klang/Spur
pub const A_MODELL: u32 = 47;

#[repr(C)] pub struct HWelt { pub art: u32, pub _r: u32 }
#[repr(C)] pub struct HTeil { pub art: u32, pub id: u32 }
#[repr(C)] pub struct HKomp { pub art: u32, pub h: u32, pub typ: u32, pub teil: u32 }
#[repr(C)] pub struct HForm { pub art: u32, pub id: u32 }
#[repr(C)] pub struct HBildchen { pub art: u32, pub id: u32, pub breite: f64, pub hoehe: f64 }
#[repr(C)] pub struct HModell { pub art: u32, pub id: u32, pub pfad: W }

pub const T_HERD: &str = "Den Herd gibt es nur in der Hauptküche.";
const W0104: &str = "Kein Herd verfügbar – Fenster wird nicht angezeigt.";

// ---------------------------------------------------------------- Importe
#[link(wasm_import_module = "herd")]
extern "C" {
    #[link_name = "puffer"] fn k_puffer(len: i32) -> i32;
    #[link_name = "fehler_art"] fn k_fehler_art() -> i32;
    #[link_name = "fehler_text"] fn k_fehler_text(p: i32, kap: i32) -> i32;
    #[link_name = "fehler_neu"] fn k_fehler_neu() -> i32;
    #[link_name = "melde_typfehler"] fn k_melde_typfehler(typ: i32, feld: i32, p: i32, n: i32) -> i32;
    #[link_name = "welt_neu"] fn k_welt_neu(b: f64, h: f64, p: i32, n: i32) -> i32;
    #[link_name = "welt_groesse"] fn k_welt_groesse(b: f64, h: f64) -> i32;
    #[link_name = "welt_titel"] fn k_welt_titel(p: i32, n: i32) -> i32;
    #[link_name = "welt_hintergrund"] fn k_welt_hintergrund(p: i32, n: i32) -> i32;
    #[link_name = "welt_himmel"] fn k_welt_himmel(op: i32, on: i32, up: i32, un: i32) -> i32;
    #[link_name = "welt_umgebung"] fn k_welt_umgebung(p: i32, n: i32, s: f64) -> i32;
    #[link_name = "welt_nebel"] fn k_welt_nebel(p: i32, n: i32, von: f64, bis: f64) -> i32;
    #[link_name = "teil_neu"] fn k_teil_neu(raum: i32) -> i32;
    #[link_name = "teil_entferne"] fn k_teil_entferne(t: i32) -> i32;
    #[link_name = "teil_kopie"] fn k_teil_kopie(t: i32) -> i32;
    #[link_name = "teil_haenge"] fn k_teil_haenge(t: i32, an: i32) -> i32;
    #[link_name = "teil_kinder"] fn k_teil_kinder(t: i32, p: i32, kap: i32) -> i32;
    #[link_name = "teil_setze"] fn k_teil_setze(t: i32, feld: i32, w: f64) -> i32;
    #[link_name = "teil_hole"] fn k_teil_hole(t: i32, feld: i32) -> f64;
    #[link_name = "teil_lage"] fn k_teil_lage(t: i32, x: f64, y: f64, z: f64) -> i32;
    #[link_name = "teil_verschiebe"] fn k_teil_verschiebe(t: i32, x: f64, y: f64, z: f64) -> i32;
    #[link_name = "teil_groesse"] fn k_teil_groesse(t: i32, x: f64, y: f64, z: f64) -> i32;
    #[link_name = "teil_schaue"] fn k_teil_schaue(t: i32, x: f64, y: f64, z: f64) -> i32;
    #[link_name = "teil_trifft"] fn k_teil_trifft(a: i32, b: i32) -> i32;
    #[link_name = "komp_neu"] fn k_komp_neu(typ: i32) -> i32;
    #[link_name = "komp_haenge"] fn k_komp_haenge(k: i32, t: i32) -> i32;
    #[link_name = "komp_loese"] fn k_komp_loese(k: i32) -> i32;
    #[link_name = "komp_von"] fn k_komp_von(t: i32, typ: i32) -> i32;
    #[link_name = "komp_info"] fn k_komp_info(k: i32, was: i32) -> i32;
    #[link_name = "typ_nummer"] fn k_typ_nummer(p: i32, n: i32) -> i32;
    #[link_name = "feld_nummer"] fn k_feld_nummer(typ: i32, p: i32, n: i32) -> i32;
    #[link_name = "setze_zahl"] fn k_setze_zahl(k: i32, feld: i32, w: f64) -> i32;
    #[link_name = "hole_zahl"] fn k_hole_zahl(k: i32, feld: i32) -> f64;
    #[link_name = "setze_text"] fn k_setze_text(k: i32, feld: i32, p: i32, n: i32) -> i32;
    #[link_name = "hole_text"] fn k_hole_text(k: i32, feld: i32, p: i32, kap: i32) -> i32;
    #[link_name = "setze_liste"] fn k_setze_liste(k: i32, feld: i32, p: i32, n: i32) -> i32;
    #[link_name = "hole_liste"] fn k_hole_liste(k: i32, feld: i32, p: i32, kap: i32) -> i32;
    #[link_name = "setze_zahlen"] fn k_setze_zahlen(k: i32, feld: i32, p: i32, n: i32) -> i32;
    #[link_name = "hole_zahlen"] fn k_hole_zahlen(k: i32, feld: i32, p: i32, kap: i32) -> i32;
    #[link_name = "form_grund"] fn k_form_grund(art: i32, teile: f64, dicke: f64) -> i32;
    #[link_name = "form_eigene"] fn k_form_eigene(pp: i32, pn: i32, dp: i32, dn: i32, glatt: i32) -> i32;
    #[link_name = "bildchen_neu"] fn k_bildchen_neu(zp: i32, zn: i32, fp: i32, fn_: i32) -> i32;
    #[link_name = "bildchen_quelle"] fn k_bildchen_quelle(p: i32, n: i32, nebenbei: i32) -> i32;
    #[link_name = "bildchen_fertig"] fn k_bildchen_fertig(id: i32, jetzt: i32) -> i32;
    #[link_name = "ressource_hole"] fn k_ressource_hole(id: i32, was: i32) -> f64;
    #[link_name = "bildchen_entlade"] fn k_bildchen_entlade(id: i32) -> i32;
    #[link_name = "modell_entlade"] fn k_modell_entlade(id: i32) -> i32;
    #[link_name = "modell_teig"] fn k_modell_teig(p: i32, n: i32) -> i32;
    #[link_name = "modell_teil"] fn k_modell_teil(id: i32, x: f64, y: f64, z: f64) -> i32;
    #[link_name = "modell_info"] fn k_modell_info(id: i32, was: i32) -> f64;
    #[link_name = "modell_text"] fn k_modell_text(id: i32, was: i32, i: i32, p: i32, kap: i32) -> i32;
    #[link_name = "teil_finde"] fn k_teil_finde(t: i32, p: i32, n: i32) -> i32;
    #[link_name = "eingabe"] fn k_eingabe(maus_x: f64, maus_y: f64, knoepfe: i32) -> i32;
    #[link_name = "takt"] fn k_takt() -> i32;
    #[link_name = "bild"] fn k_bild(n: i32) -> i32;
    #[link_name = "klangbild"] fn k_klangbild(p: i32, kap: i32) -> i32;
    #[link_name = "paket_voll"] fn k_paket_voll() -> i32;
    #[link_name = "hash_szene"] fn k_hash_szene(p: i32) -> i32;
    #[link_name = "hash_paket"] fn k_hash_paket(p: i32) -> i32;
    #[link_name = "schema_json"] fn k_schema_json(p: i32, kap: i32) -> i32;
}

#[link(wasm_import_module = "pizza")]
extern "C" {
    /// 1 = Kern da; 0 = fehlt (pflicht = 1: der Host hat `fehler HOST` gemeldet, K-128)
    fn herd_kern(pflicht: i32) -> i32;
    /// Kopierweg Programm → Kern: `len` Bytes ab `prog` nach `kern` (Zeiger im Kern-Speicher)
    fn herd_schreibe(kern: i32, prog: *const u8, len: i32);
    /// Kopierweg Kern → Programm
    fn herd_lies(prog: *mut u8, kern: i32, len: i32);
    /// wie ui_warte (K-013-Retry, kap = -1 → Abfrage „Renderer da?“)
    fn herd_warte(p: *mut u8, kap: i32) -> i32;
    /// Ereignis (JSON ohne `typ`) an den Host; paket_len ≥ 0: Bildpaket liegt im Kern ab `bild_zeiger()`
    fn herd_senden(p: *const u8, n: i32, paket_len: i32);
    /// Aufräumen (K-218) nativ ausführen; `p` = Auftrag (kehren.rs); 0 = macht die Laufzeit selbst
    fn herd_kehre(p: u32) -> i32;
}

// ---------------------------------------------------------------- Schema (generisch aus dem Kern)
const HF_ZAHL: u8 = 1;
const HF_GANZ: u8 = 2;
const HF_DIAVOLO: u8 = 3;
const HF_TEXT: u8 = 4;
const HF_WAHL: u8 = 5;
const HF_FARBE: u8 = 6;
const HF_TEIL: u8 = 7;
const HF_FORM: u8 = 8;
const HF_BILDCHEN: u8 = 9;
const HF_LISTE: u8 = 10;
const HF_TEIL_LISTE: u8 = 11;
const HF_ZAHL_LISTE: u8 = 12;
const HF_KLANG: u8 = 13;

struct HFeld { name: W, nummer: u32, t: u8, typ: W, get_id: u32, set_id: u32 }
struct HArt { name: W, nummer: u32, name_id: u32, felder: Vec<HFeld> }

struct Kern {
    arten: Vec<HArt>,            // in Schema-Reihenfolge; HKomp.typ = Index (ein Name je Eintrag, Typnummer in HArt.nummer)
    teil_m: Vec<u8>,             // Namens-ID → Teil-Methode (1 …)
    herd_m: Vec<u8>,             // Namens-ID → Herd-Methode
    zugriff: Vec<u16>,           // Namens-ID → Index + 1 (teil.<komponente>())
    teile: Vec<W>,               // Teil-ID → Objekt (Identität)
    komps: Vec<W>,               // Handle → Objekt
    res: Vec<W>,                 // Ressourcen-ID → Form | Bildchen
    id_hole: u32, id_setze: u32, id_teil: u32, id_breite: u32, id_hoehe: u32, id_id: u32, id_farbe: u32,
    id_herd: u32, id_teilk: u32, id_form: u32, id_bildchen: u32,
    // Modell (H-K16)
    id_namen: u32, id_folgen: u32, id_belaege: u32, id_tiefe: u32, id_entlade: u32, id_fertig: u32,
}

static mut KERN: Option<Kern> = None;
/// 0 = noch nicht versucht, 1 = geladen, 2 = fehlt
static mut ZUSTAND_K: u8 = 0;
/// 0 = Programm ohne Gruppe herd, 1 = Gruppe herd, 2 = Kern vor dem Start Pflicht
static mut NOETIG: i32 = 0;

/// Welt-Zustand der Sprache (eine Welt je Programm)
struct Welt {
    w: W, titel: W, breite: f64, hoehe: f64, basis: (f64, f64), fuellen: bool, offen: bool, bildnummer: f64, uhr_basis: f64, schliessen: bool, im_rueckruf: bool,
    // Klangzeit ohne Fenster (K-181): Summe bisheriger Pausen, Uhrstand beim Zugehen (Sekunden)
    pause: f64, zu_seit: Option<f64>,
    tasten: Vec<Vec<u8>>, vor_tasten: Vec<Vec<u8>>, maus_x: f64, maus_y: f64, knoepfe: u32, vor_knoepfe: u32, erster: bool,
    // Mausfang (SPEC §18.3): Wunsch des Programms, gemeldeter Zustand, Rohbewegung/Rad des letzten takt-Ereignisses
    fang_wunsch: bool, gefangen: bool, bewegung_x: f64, bewegung_y: f64, rad: f64,
}
static mut WELT: Option<Welt> = None;

const TEIL_NAMEN: [&str; 34] = ["x", "y", "z", "setzeLage", "verschiebe", "drehung", "setzeDrehung", "neigung", "setzeNeigung",
    "rollen", "setzeRollen", "schaueAuf", "groesse", "groesseX", "groesseY", "groesseZ", "setzeGroesse", "ebene", "setzeEbene",
    "sichtbar", "haenge", "eltern", "kinder", "entferne", "entfernt", "kopie", "trifft", "mit", "ohne", "raum", "id", "kniffe", "finde", "alsText"];
const HERD_NAMEN: [&str; 36] = ["backe", "schliesse", "titel", "setzeTitel", "breite", "hoehe", "bildnummer", "zeit", "taste",
    "gedrueckt", "losgelassen", "mausX", "mausY", "maus", "klick", "hintergrund", "himmel", "umgebung", "nebel", "kamera", "sonne",
    "rechteck", "kreis", "text", "bild", "gruppe", "koerper", "licht", "raum", "alsText",
    "mausFangen", "mausGefangen", "mausDX", "mausDY", "mausrad", "modell"];
const FORM_MOD_NAMEN: [&str; 6] = ["wuerfel", "kugel", "zylinder", "kegel", "ebene", "ring"];

fn nid(s: &str) -> u32 { name_id(neu_str(s)) }
fn tab_setze(t: &mut Vec<u8>, id: u32, c: u8) { if t.len() <= id as usize { t.resize(id as usize + 1, 0); } t[id as usize] = c; }
fn erster_gross(s: &str) -> String { let mut o = String::new(); let mut c = s.chars(); if let Some(x) = c.next() { for u in x.to_uppercase() { o.push(u); } } o.push_str(c.as_str()); o }
fn erster_klein(s: &str) -> String { let mut o = String::new(); let mut c = s.chars(); if let Some(x) = c.next() { for u in x.to_lowercase() { o.push(u); } } o.push_str(c.as_str()); o }

fn k() -> &'static mut Kern { unsafe { KERN.as_mut().unwrap() } }
fn geladen() -> bool { unsafe { ZUSTAND_K == 1 } }

/// Kern holen (lazy). pflicht = 1: fehlt er, meldet der Host den HOST-Fehler (nur vor dem Start).
fn lade(pflicht: bool) -> bool {
    unsafe {
        if ZUSTAND_K == 1 { return true; }
        if ZUSTAND_K == 2 && !pflicht { return false; }
        if crate::in_kueche() { return false; }   // Klone rufen nie Herd-Importe (Trap)
        if herd_kern(if pflicht { 1 } else { 0 }) != 1 { ZUSTAND_K = 2; return false; }
        let roh = match lies_text(|p, kap| k_schema_json(p, kap)) { Some(b) => b, None => { ZUSTAND_K = 2; return false; } };
        let j = match Json::lies(&roh) { Some(j) => j, None => { ZUSTAND_K = 2; return false; } };
        let mut kern = Kern {
            arten: Vec::new(), teil_m: Vec::new(), herd_m: Vec::new(), zugriff: Vec::new(), teile: Vec::new(), komps: Vec::new(), res: Vec::new(),
            id_hole: nid("hole"), id_setze: nid("setze"), id_teil: nid("teil"), id_breite: nid("breite"), id_hoehe: nid("hoehe"), id_id: nid("id"),
            id_farbe: nid("farbe"), id_herd: nid("Herd"), id_teilk: nid("Teil"), id_form: nid("Form"), id_bildchen: nid("Bildchen"),
            id_namen: nid("namen"), id_folgen: nid("folgen"), id_belaege: nid("belaege"), id_tiefe: nid("tiefe"), id_entlade: nid("entlade"), id_fertig: nid("fertig"),
        };
        for (i, n) in TEIL_NAMEN.iter().enumerate() { tab_setze(&mut kern.teil_m, nid(n), i as u8 + 1); }
        for (i, n) in HERD_NAMEN.iter().enumerate() { tab_setze(&mut kern.herd_m, nid(n), i as u8 + 1); }
        if let Some(Json::A(ks)) = j.feld("komponenten") {
            for kj in ks.iter() {
                let name = kj.text("name").unwrap_or_default();
                let nummer = kj.zahl("nummer").unwrap_or(0.0) as u32;
                let mut art = HArt { name: neu_str(&name), nummer, name_id: nid(&name), felder: Vec::new() };
                if let Some(Json::A(fs)) = kj.feld("felder") {
                    for fj in fs.iter() {
                        let fname = fj.text("name").unwrap_or_default();
                        let typ = fj.text("typ").unwrap_or_default();
                        let t = match typ.as_str() {
                            "zahl" => HF_ZAHL, "ganz" => HF_GANZ, "diavolo" => HF_DIAVOLO, "text" => HF_TEXT, "wahl" => HF_WAHL,
                            "farbe" => HF_FARBE, "teil" => HF_TEIL, "form" => HF_FORM, "bildchen" => HF_BILDCHEN, "bildchen-liste" => HF_LISTE,
                            "teil-liste" => HF_TEIL_LISTE, "zahl-liste" => HF_ZAHL_LISTE, "klang" => HF_KLANG, _ => 0,
                        };
                        let mut setter = String::from("setze");
                        setter.push_str(&erster_gross(&fname));
                        art.felder.push(HFeld { name: neu_str(&fname), nummer: fj.zahl("nummer").unwrap_or(0.0) as u32, t, typ: neu_str(&typ), get_id: nid(&fname), set_id: nid(&setter) });
                    }
                }
                let zid = nid(&erster_klein(&name));
                if kern.zugriff.len() <= zid as usize { kern.zugriff.resize(zid as usize + 1, 0); }
                kern.zugriff[zid as usize] = (kern.arten.len() + 1) as u16;
                kern.arten.push(art);
            }
        }
        KERN = Some(kern);
        ZUSTAND_K = 1;
        true
    }
}

/// vom Programm gesetzt, wenn es die Gruppe herd importiert: pflicht = 1, wenn es `neu Herd/Form/Bildchen` oder
/// `Form.…`/`Herd.…` enthält (Startprüfung K-128), sonst 0
#[no_mangle]
pub extern "C" fn rt_herd_noetig(pflicht: i32) { unsafe { NOETIG = if pflicht == 1 { 2 } else { 1 }; } }
/// vor `vorbereiten`: false = Kern fehlt (Host hat gemeldet) → Exit 2. Mit Gruppe herd wird das Schema immer schon hier
/// geladen (reine Lese-Aufrufe, ändert keinen Hash): Komponentennamen sind dann – wie im Interpreter – von Anfang an bekannt,
/// auch für Typprüfungen und für Küchen-Klone (die den Kern nie rufen dürfen).
pub fn start() -> bool { match unsafe { NOETIG } { 2 => lade(true), 1 => { lade(false); true } _ => true } }

/// für Ressourcen/Komponenten zur Laufzeit: Kern muss da sein
fn kern_noetig() -> bool {
    if lade(false) { return true; }
    wirf_ananas(K_LAUFZEIT, "Interner Fehler im Herd: der Herd-Kern fehlt (kern.wasm).");
    false
}

// ---------------------------------------------------------------- Kopierweg und Fehlerprotokoll
fn kp(len: usize) -> i32 { unsafe { k_puffer(if len == 0 { 1 } else { len as i32 }) } }
/// Bytes in den Austauschpuffer des Kerns → (Zeiger, Länge)
fn kt(b: &[u8]) -> (i32, i32) {
    let p = kp(b.len());
    if !b.is_empty() { unsafe { herd_schreibe(p, b.as_ptr(), b.len() as i32); } }
    (p, b.len() as i32)
}
fn lies_text(f: impl Fn(i32, i32) -> i32) -> Option<Vec<u8>> {
    let mut kap: i32 = 64;
    loop {
        let p = kp(kap as usize);
        let n = f(p, kap);
        if n < 0 { return None; }
        if n <= kap {
            let mut v = alloc::vec![0u8; n as usize];
            if n > 0 { unsafe { herd_lies(v.as_mut_ptr(), p, n); } }
            return Some(v);
        }
        kap = n;
    }
}
fn lies_liste(f: impl Fn(i32, i32) -> i32) -> Option<Vec<u32>> {
    let mut kap: i32 = 16;
    loop {
        let p = kp(kap as usize * 4);
        let n = f(p, kap);
        if n < 0 { return None; }
        if n <= kap {
            let mut b = alloc::vec![0u8; n as usize * 4];
            if n > 0 { unsafe { herd_lies(b.as_mut_ptr(), p, n * 4); } }
            return Some(b.chunks(4).map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect());
        }
        kap = n;
    }
}
/// Klangbild des letzten Bilds (H-K22, je Eintrag 7 Zahlen)
pub fn klangbild_lesen() -> Option<Vec<f64>> { lies_zahlen(|p, kap| unsafe { k_klangbild(p, kap) }) }
fn lies_zahlen(f: impl Fn(i32, i32) -> i32) -> Option<Vec<f64>> {
    let mut kap: i32 = 16;
    loop {
        let p = kp(kap as usize * 8);
        let n = f(p, kap);
        if n < 0 { return None; }
        if n <= kap {
            let mut b = alloc::vec![0u8; n as usize * 8];
            if n > 0 { unsafe { herd_lies(b.as_mut_ptr(), p, n * 8); } }
            return Some(b.chunks(8).map(|c| f64::from_le_bytes([c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7]])).collect());
        }
        kap = n;
    }
}
fn hash(f: impl Fn(i32) -> i32) -> Vec<u8> {
    let p = kp(16);
    f(p);
    let mut v = alloc::vec![0u8; 16];
    unsafe { herd_lies(v.as_mut_ptr(), p, 16); }
    v
}

/// Kern-Fehler → Ananas (Art 1 TypAnanas, 2 LaufzeitAnanas, 3 intern); setzt die NaN-Markierung zurück
fn fehler() { fehler_mit(&[]); }
/// wie `fehler`, mit `<praefix> ` vor dem Kern-Text (Bildchen.laden: Pfad vor Code 61/62, herd/README.md §3)
fn fehler_mit(praefix: &[u8]) {
    let art = unsafe { k_fehler_art() };
    let text = lies_text(|p, kap| unsafe { k_fehler_text(p, kap) }).unwrap_or_default();
    unsafe { k_fehler_neu(); }
    let mut t = Tb::neu();
    if !praefix.is_empty() && art != 3 { t.b(praefix).s(" "); }
    match art {
        1 => { t.b(&text); wirf_tb(K_TYP, &t); }
        2 => { t.b(&text); wirf_tb(K_LAUFZEIT, &t); }
        _ => { t.s("Interner Fehler im Herd: ").b(&text); wirf_tb(K_LAUFZEIT, &t); }
    }
}
fn hi(r: i32) -> Option<i32> { if r < 0 { fehler(); None } else { Some(r) } }
fn hf(r: f64) -> Option<f64> { if r != r && unsafe { k_fehler_neu() } == 1 { fehler(); None } else { Some(r) } }

// ---------------------------------------------------------------- Argumente (Sprachtypen)
fn argn(pos: &[W], ben: &Ben, i: usize, name: &str) -> W {
    if i < pos.len() { return pos[i]; }
    for &(n, w) in ben.iter() { if bytes(name_text(n)) == name.as_bytes() { return w; } }
    UNDEF
}
fn leer(v: W) -> bool { v == UNDEF || v == KARTON }
/// herdZahl: Zahl verlangt; fehlend/karton → std (None = keiner → Fehler)
fn zahl_arg(v: W, wo: &str, param: &str, std: Option<f64>) -> Option<f64> {
    if leer(v) { if let Some(s) = std { return Some(s); } }
    else if ist_zahl(v) { return Some(f(v)); }
    let mut t = Tb::neu();
    t.s(wo).s("() braucht eine Zahl für '").s(param).s("', nicht ");
    darstellung(if v == UNDEF { KARTON } else { v }, &mut t);
    if sig() { return None; }
    t.s(".");
    wirf_tb(K_TYP, &t);
    None
}
/// herdZahl mit Standard null: Some(None) = fehlt
fn zahl_opt(v: W, wo: &str, param: &str) -> Option<Option<f64>> {
    if leer(v) { return Some(None); }
    zahl_arg(v, wo, param, None).map(Some)
}
fn textform(v: W) -> Option<W> { let t = text(if v == UNDEF { KARTON } else { v }); if sig() { None } else { Some(t) } }
fn farb_text(v: W) -> Option<W> { if art(v) == A_TEXT { Some(v) } else { textform(v) } }

// ---------------------------------------------------------------- Objekte (Identität)
fn teil_obj(id: u32) -> W {
    let kk = k();
    let i = id as usize;
    if kk.teile.len() <= i { kk.teile.resize(i + 1, KARTON); }
    if kk.teile[i] == KARTON { kk.teile[i] = neu_w(HTeil { art: A_TEIL, id }); }
    kk.teile[i]
}
fn komp_obj(h: u32, typ: u32) -> W {
    let kk = k();
    let i = h as usize;
    if kk.komps.len() <= i { kk.komps.resize(i + 1, KARTON); }
    if kk.komps[i] == KARTON { kk.komps[i] = neu_w(HKomp { art: A_KOMP, h, typ, teil: 0 }); }
    kk.komps[i]
}
fn res_setze(id: u32, w: W) { let kk = k(); let i = id as usize; if kk.res.len() <= i { kk.res.resize(i + 1, KARTON); } kk.res[i] = w; }
fn res_hole(id: u32) -> W { k().res.get(id as usize).copied().unwrap_or(KARTON) }
fn form_obj(r: i32) -> W {
    let id = match hi(r) { Some(i) => i as u32, None => return KARTON };
    let w = res_hole(id);
    if w != KARTON { return w; }
    let w = neu_w(HForm { art: A_FORM, id });
    res_setze(id, w);
    w
}
fn art_von(typ: u32) -> &'static HArt { &k().arten[typ as usize] }
fn art_nach_name(b: &[u8]) -> Option<u32> { k().arten.iter().position(|a| bytes(a.name) == b).map(|i| i as u32) }

pub fn ist_herd_obj(w: W) -> bool { matches!(art(w), A_HERD | A_TEIL | A_KOMP | A_FORM | A_BILDCHEN | A_MODELL) }

// ---------------------------------------------------------------- Textformen, Typen
pub fn text_in(v: W, tb: &mut Tb) {
    match art(v) {
        A_TEIL => { tb.s("Teil(").n(obj::<HTeil>(v).id as f64).s(")"); }
        A_KOMP => {
            // lose: <Name>(); zerstört: das Teil, an dem sie zuletzt hing
            let o = obj::<HKomp>(v);
            let mut t = o.teil as i32;
            // Küchen-Klone rufen keine Herd-Importe (Trap) – dort gilt das zuletzt bekannte Teil
            if !crate::in_kueche() && unsafe { k_komp_info(o.h as i32, 3) } != 1 { t = unsafe { k_komp_info(o.h as i32, 2) }; }
            tb.t(art_von(o.typ).name).s("(");
            if t > 0 { tb.n(t as f64); }
            tb.s(")");
        }
        A_HERD => { tb.s("Herd("); if let Some(w) = unsafe { WELT.as_ref() } { tb.t(w.titel); } tb.s(")"); }
        A_FORM => { tb.s("Form(").n(obj::<HForm>(v).id as f64).s(")"); }
        A_BILDCHEN => { let b = obj::<HBildchen>(v); tb.s("Bildchen(").n(b.breite).s("×").n(b.hoehe).s(")"); }
        A_MODELL => { tb.s("Modell(").t(obj::<HModell>(v).pfad).s(")"); }
        _ => { tb.s("?"); }
    }
}
pub fn typ_name(v: W, tb: &mut Tb) {
    match art(v) {
        A_HERD => { tb.s("Herd"); }
        A_TEIL => { tb.s("Teil"); }
        A_FORM => { tb.s("Form"); }
        A_BILDCHEN => { tb.s("Bildchen"); }
        A_MODELL => { tb.s("Modell"); }
        A_KOMP => { tb.t(art_von(obj::<HKomp>(v).typ).name); }
        _ => { tb.s("Unbekanntes"); }
    }
}
/// `<Art>` eines nicht kartonfähigen Werts (Küchenbrigade)
pub fn karton_art(v: W) -> &'static str {
    match art(v) { A_HERD => "Ein Herd", A_TEIL => "Ein Teil", A_KOMP => "Eine Komponente", A_FORM => "Eine Form", A_MODELL => "Ein Modell", _ => "Ein Bildchen" }
}
/// Typprüfung für Herd-Typen (eigene Klassen hat der Aufrufer schon ausgeschlossen); None = kein Herd-Typ
pub fn typ_passt(typ: u32, v: W) -> Option<bool> {
    let n = bytes(name_text(typ));
    let fest = match n { b"Herd" => Some(A_HERD), b"Teil" => Some(A_TEIL), b"Form" => Some(A_FORM), b"Bildchen" => Some(A_BILDCHEN), b"Modell" => Some(A_MODELL), _ => None };
    if let Some(a) = fest { return Some(art(v) == a); }
    if !geladen() { return None; }
    let nr = art_nach_name(n)?;
    Some(art(v) == A_KOMP && obj::<HKomp>(v).typ == nr)
}

// ---------------------------------------------------------------- Module Herd, Form und Bildchen (statisch)
fn modul_art(m: u32) -> u8 { match bytes(name_text(m)) { b"Herd" => 1, b"Form" => 2, b"Bildchen" => 3, b"Modell" => 4, _ => 0 } }
/// globaler Name Herd/Form/Bildchen/Modell (nach eigenen Klassen; der Aufrufer prüft die Reihenfolge)
pub fn modul_wert(id: u32) -> Option<W> {
    static mut CACHE: [W; 5] = [KARTON; 5];
    let m = modul_art(id);
    if m == 0 { return None; }
    unsafe {
        if CACHE[m as usize] == KARTON { CACHE[m as usize] = neu_w(Ref { art: A_MODUL, id }); }
        Some(CACHE[m as usize])
    }
}
pub fn modul_hat(m: u32, id: u32) -> bool {
    let n = bytes(name_text(id));
    match modul_art(m) {
        1 => n == b"farbe",
        2 => FORM_MOD_NAMEN.iter().any(|x| x.as_bytes() == n),
        3 | 4 => n == b"laden",
        _ => false,
    }
}
pub fn ist_modul(m: u32) -> bool { modul_art(m) != 0 }
pub fn modul_methode(m: u32, id: u32, pos: &[W], ben: &Ben) -> W {
    let _frei = crate::freigeben();
    if crate::kueche::nur_hauptkueche(T_HERD) { return KARTON; }
    let n = bytes(name_text(id));
    if modul_art(m) == 1 {
        // Herd.farbe(r, g, b, a = 1) → "#rrggbbaa" (reine Hilfe, kein Kern-Aufruf)
        let mut s = String::from("#");
        for (i, p) in ["r", "g", "b"].iter().enumerate() {
            let x = match zahl_arg(argn(pos, ben, i, p), "farbe", p, None) { Some(x) => x, None => return KARTON };
            hex(zl::js_round(js_min(255.0, js_max(0.0, zl::js_round(x)))), &mut s);
        }
        let al = match zahl_arg(argn(pos, ben, 3, "a"), "farbe", "a", Some(1.0)) { Some(x) => x, None => return KARTON };
        hex(zl::js_round(js_min(1.0, js_max(0.0, al)) * 255.0), &mut s);
        return neu_str(&s);
    }
    if modul_art(m) == 3 { return bildchen_laden(pos, ben); }
    if modul_art(m) == 4 { return modell_laden(pos, ben); }
    if !kern_noetig() { return KARTON; }
    let r = unsafe {
        match n {
            b"wuerfel" => k_form_grund(1, 0.0, 0.0),
            b"ebene" => k_form_grund(5, 0.0, 0.0),
            b"kugel" | b"zylinder" | b"kegel" => {
                let (art, std, wo) = match n { b"kugel" => (2, 24.0, "kugel"), b"zylinder" => (3, 32.0, "zylinder"), _ => (4, 32.0, "kegel") };
                match zahl_arg(argn(pos, ben, 0, "teile"), wo, "teile", Some(std)) { Some(t) => k_form_grund(art, t, 0.0), None => return KARTON }
            }
            _ => {
                let d = match zahl_arg(argn(pos, ben, 0, "dicke"), "ring", "dicke", Some(0.3)) { Some(x) => x, None => return KARTON };
                let t = match zahl_arg(argn(pos, ben, 1, "teile"), "ring", "teile", Some(32.0)) { Some(x) => x, None => return KARTON };
                k_form_grund(6, t, d)
            }
        }
    };
    form_obj(r)
}
fn js_max(a: f64, b: f64) -> f64 { if a != a || b != b { f64::NAN } else if a > b { a } else { b } }
fn js_min(a: f64, b: f64) -> f64 { if a != a || b != b { f64::NAN } else if a < b { a } else { b } }
fn hex(v: f64, s: &mut String) {
    if v != v { s.push_str("NaN"); return; }
    let n = v as u32;
    let h = b"0123456789abcdef";
    if n >= 16 { s.push(h[((n >> 4) & 15) as usize] as char); } else { s.push('0'); }
    s.push(h[(n & 15) as usize] as char);
}

// ---------------------------------------------------------------- neu <Herd-Klasse>
/// Ist `id` (ohne eigene Klasse) eine Herd-Klasse? Komponenten nur aus dem Schema des geladenen Kerns.
pub fn neu_moeglich(id: u32) -> bool {
    match bytes(name_text(id)) {
        b"Herd" | b"Teil" | b"Form" | b"Bildchen" | b"Modell" => true,
        n => {
            if !geladen() { if crate::in_kueche() || unsafe { ZUSTAND_K } == 2 { return false; } if !lade(false) { return false; } }
            art_nach_name(n).is_some()
        }
    }
}
pub fn neu(id: u32, pos: &[W], ben: &Ben) -> W {
    let _frei = crate::freigeben();
    if crate::kueche::nur_hauptkueche(T_HERD) { return KARTON; }
    let n = bytes(name_text(id));
    if n == b"Teil" { wirf_ananas(K_ROHLING, "'Teil' kann man nicht mit neu backen."); return KARTON; }
    if n == b"Modell" { wirf_ananas(K_ROHLING, "'Modell' kann man nicht mit neu backen."); return KARTON; }   // H-K16: Modell.laden
    if !kern_noetig() { return KARTON; }
    match n {
        b"Herd" => neuer_herd(pos, ben),
        b"Form" => neue_form(pos, ben),
        b"Bildchen" => neues_bildchen(pos, ben),
        _ => {
            let nr = match art_nach_name(n) { Some(x) => x, None => return KARTON };
            let ar = art_von(nr);
            // unbekannte benannte Argumente zuerst (Kern-Text), dann komp_neu und Felder in Schema-Reihenfolge
            for &(bn, _) in ben.iter() {
                if !ar.felder.iter().any(|f| f.get_id == bn) { feld_nach_name(ar, name_text(bn)); return KARTON; }
            }
            let h = match hi(unsafe { k_komp_neu(ar.nummer as i32) }) { Some(h) => h as u32, None => return KARTON };
            let o = komp_obj(h, nr);
            for (i, f) in ar.felder.iter().enumerate() {
                let w = argn(pos, ben, i, s(f.name));
                if !leer(w) && !setze(h, ar, f, w) { return KARTON; }
            }
            o
        }
    }
}
fn neuer_herd(pos: &[W], ben: &Ben) -> W {
    let tw = argn(pos, ben, 0, "titel");
    let titel = if tw == UNDEF { neu_str("") } else { match textform(tw) { Some(t) => t, None => return KARTON } };
    let b = argn(pos, ben, 1, "breite");
    let b = if leer(b) { 640.0 } else if ist_zahl(b) { f(b) } else { match ganz_pruefen(b, "Herd(breite: …)") { Some(x) => x, None => return KARTON } };
    let h = argn(pos, ben, 2, "hoehe");
    let h = if leer(h) { 360.0 } else if ist_zahl(h) { f(h) } else { match ganz_pruefen(h, "Herd(hoehe: …)") { Some(x) => x, None => return KARTON } };
    let fu = argn(pos, ben, 3, "fuellen");
    let fuellen = if leer(fu) { false } else { let x = bool_pruefen(fu); if sig() { return KARTON; } x };
    let (p, n) = kt(bytes(titel));
    if hi(unsafe { k_welt_neu(b, h, p, n) }).is_none() { return KARTON; }
    let w = neu_w(HWelt { art: A_HERD, _r: 0 });
    unsafe {
        WELT = Some(Welt { w, titel, breite: b, hoehe: h, basis: (b, h), fuellen, offen: false, bildnummer: 0.0, uhr_basis: crate::klang::uhr(), schliessen: false, im_rueckruf: false,
            pause: 0.0, zu_seit: None,
            tasten: Vec::new(), vor_tasten: Vec::new(), maus_x: 0.0, maus_y: 0.0, knoepfe: 0, vor_knoepfe: 0, erster: false,
            fang_wunsch: false, gefangen: false, bewegung_x: 0.0, bewegung_y: 0.0, rad: 0.0 });
    }
    w
}
fn zahlen_blech(w: W) -> Option<&'static Vec<W>> { if art(w) == A_BLECH && blech_v(w).iter().all(|&x| ist_zahl(x)) { Some(blech_v(w)) } else { None } }
fn neue_form(pos: &[W], ben: &Ben) -> W {
    let pu = argn(pos, ben, 0, "punkte");
    let dr = argn(pos, ben, 1, "dreiecke");
    let gl = argn(pos, ben, 2, "glatt");
    let glatt = if leer(gl) { false } else { let b = bool_pruefen(gl); if sig() { return KARTON; } b };
    // kein Zahlen-Blech → eine Länge, die nicht durch 3 teilbar ist: der Kern meldet seinen Text (Code 42/43)
    let pz = zahlen_blech(pu);
    let dz = zahlen_blech(dr);
    let np = pz.map(|v| v.len()).unwrap_or(1);
    let nd = dz.map(|v| v.len()).unwrap_or(1);
    let mut b: Vec<u8> = Vec::with_capacity((np + nd) * 8);
    for i in 0..np { let x = pz.map(|v| f(v[i])).unwrap_or(0.0); b.extend_from_slice(&x.to_le_bytes()); }
    for i in 0..nd { let x = dz.map(|v| f(v[i])).unwrap_or(0.0); b.extend_from_slice(&x.to_le_bytes()); }
    let p = kp(b.len().max(8));
    unsafe { herd_schreibe(p, b.as_ptr(), b.len() as i32); }
    form_obj(unsafe { k_form_eigene(p, np as i32, p + np as i32 * 8, nd as i32, glatt as i32) })
}
fn neues_bildchen(pos: &[W], ben: &Ben) -> W {
    let zw = argn(pos, ben, 0, "zeilen");
    let fw = argn(pos, ben, 1, "farben");
    // kein Blech aus Texten → keine Zeilen: der Kern meldet „braucht Zeilen als nicht leeres Blech aus Texten“
    let zeilen: Vec<W> = if art(zw) == A_BLECH && blech_v(zw).iter().all(|&x| art(x) == A_TEXT) { blech_v(zw).clone() } else { Vec::new() };
    let mut farben: Vec<W> = Vec::new();
    if !leer(fw) {
        if art(fw) != A_KARTE {
            let mut t = Tb::neu();
            t.s("Bildchen() braucht eine Speisekarte für 'farben', nicht ");
            darstellung(fw, &mut t);
            if sig() { return KARTON; }
            t.s(".");
            wirf_tb(K_TYP, &t);
            return KARTON;
        }
        let mut i = 0;
        while i < crate::karte::karte(fw).k.len() {
            let (kk, vv) = { let m = crate::karte::karte(fw); (m.k[i], m.v[i]) };
            i += 1;
            if kk == UNDEF { continue; }
            let a1 = match textform(kk) { Some(t) => t, None => return KARTON };
            let a2 = match farb_text(vv) { Some(t) => t, None => return KARTON };
            farben.push(a1); farben.push(a2);
        }
    }
    let mut b: Vec<u8> = Vec::new();
    let mut zl_ = 0;
    for (i, &t) in zeilen.iter().chain(farben.iter()).enumerate() {
        let x = bytes(t);
        b.extend_from_slice(&(x.len() as u32).to_le_bytes());
        b.extend_from_slice(x);
        if i + 1 == zeilen.len() { zl_ = b.len(); }
    }
    let p = kp(b.len().max(4));
    if !b.is_empty() { unsafe { herd_schreibe(p, b.as_ptr(), b.len() as i32); } }
    let n = b.len() as i32;
    let id = match hi(unsafe { k_bildchen_neu(p, zl_ as i32, p + zl_ as i32, n - zl_ as i32) }) { Some(i) => i as u32, None => return KARTON };
    let br = match hf(unsafe { k_ressource_hole(id as i32, 2) }) { Some(x) => x, None => return KARTON };
    let ho = match hf(unsafe { k_ressource_hole(id as i32, 3) }) { Some(x) => x, None => return KARTON };
    let w = neu_w(HBildchen { art: A_BILDCHEN, id, breite: br, hoehe: ho });
    res_setze(id, w);
    w
}

/// Pfad → schon geladenes Bildchen (gleicher Pfad = dasselbe Bildchen, keine neue Ressource; SPEC §18.5)
static mut GELADEN: Vec<(W, W)> = Vec::new();

/// `Bildchen.laden(pfad, nebenbei: nein)` (SPEC §18.5, K-145, K-223): die Bilddatei aus der Kiste (Datensegment) über den Kopierweg
/// in den Kern, dann `bildchen_quelle`. Prüfreihenfolge: kein Text → TypAnanas · vor `neu Herd` (Kern-Text) · fehlt in der Kiste ·
/// kein Bild (Kern-Codes 61/62/70, mit Pfad davor).
fn bildchen_laden(pos: &[W], ben: &Ben) -> W {
    let pw = argn(pos, ben, 0, "pfad");
    if art(pw) != A_TEXT {
        let mut t = Tb::neu();
        t.s("Bildchen.laden() braucht einen Text für 'pfad', nicht ");
        darstellung(if pw == UNDEF { KARTON } else { pw }, &mut t);
        if sig() { return KARTON; }
        t.s(".");
        wirf_tb(K_TYP, &t);
        return KARTON;
    }
    // nebenbei: ja = sofort zurück, gebacken wird in den folgenden Takten (K-223)
    let nw = argn(pos, ben, 1, "nebenbei");
    let nebenbei = if leer(nw) { false } else { let b = bool_pruefen(nw); if sig() { return KARTON; } b };
    if !kern_noetig() { return KARTON; }
    // vor neu Herd: der Kern meldet „Erst braucht es einen Herd (neu Herd(…)).“ (Welt fehlt, die Bytes prüft er dann nicht)
    if unsafe { WELT.is_none() } { let _ = hi(unsafe { k_bildchen_quelle(kp(1), 0, 0) }); return KARTON; }
    let pb = bytes(pw);
    if let Some(&(_, w)) = unsafe { GELADEN.iter().find(|x| bytes(x.0) == pb) } {
        // backt es noch und wird jetzt gebraucht: sofort fertig
        if !nebenbei && unsafe { k_bildchen_fertig(obj::<HBildchen>(w).id as i32, 1) } < 0 { fehler_mit(pb); return KARTON; }
        return w;
    }
    let e = match crate::kiste::finde(pb) {
        Some(e) => e,
        None => {
            let mut t = Tb::neu();
            t.s("Die Datei \"").b(pb).s("\" liegt nicht in der Kiste.");
            wirf_tb(K_LAUFZEIT, &t);
            return KARTON;
        }
    };
    if e.art != crate::kiste::ART_BILD {
        let mut t = Tb::neu();
        t.b(pb).s(" ist kein lesbares Bild (PNG oder JPEG).");
        wirf_tb(K_LAUFZEIT, &t);
        return KARTON;
    }
    // Kopierweg: Datensegment → (Stück für Stück) → Kern-Speicher (HOST-ABI §2 `bildchen_quelle`)
    let kz = kp(e.len as usize);
    crate::kiste::stueckweise(&e, |o, b| unsafe { herd_schreibe(kz + o as i32, b.as_ptr(), b.len() as i32) });
    let r = unsafe { k_bildchen_quelle(kz, e.len as i32, nebenbei as i32) };
    if r < 0 { fehler_mit(pb); return KARTON; }
    let id = r as u32;
    let br = match hf(unsafe { k_ressource_hole(id as i32, 2) }) { Some(x) => x, None => return KARTON };
    let ho = match hf(unsafe { k_ressource_hole(id as i32, 3) }) { Some(x) => x, None => return KARTON };
    let w = neu_w(HBildchen { art: A_BILDCHEN, id, breite: br, hoehe: ho });
    res_setze(id, w);
    unsafe { GELADEN.push((neu_text(pb), w)); }
    w
}

/// Pfad → schon geladenes Modell (H-K16, wie GELADEN)
static mut MODELLE: Vec<(W, W)> = Vec::new();

/// `Modell.laden(pfad)` (H-K16, K-161): Modellteig aus der Kiste (Datensegment) über den Kopierweg in den Kern, dann
/// `modell_teig`. Prüfreihenfolge wie `Bildchen.laden`: kein Text → TypAnanas · vor `neu Herd` (Kern-Text) · fehlt in der
/// Kiste · kein Modell (andere Endung: leerer Teig → Kern-Code 63) / Fehler-Modellteig (63 … 67, Text aus dem Teig, Pfad davor).
fn modell_laden(pos: &[W], ben: &Ben) -> W {
    let pw = argn(pos, ben, 0, "pfad");
    if art(pw) != A_TEXT {
        let mut t = Tb::neu();
        t.s("Modell.laden() braucht einen Text für 'pfad', nicht ");
        darstellung(if pw == UNDEF { KARTON } else { pw }, &mut t);
        if sig() { return KARTON; }
        t.s(".");
        wirf_tb(K_TYP, &t);
        return KARTON;
    }
    if !kern_noetig() { return KARTON; }
    if unsafe { WELT.is_none() } { let _ = hi(unsafe { k_modell_teig(kp(1), 0) }); return KARTON; }
    let pb = bytes(pw);
    if let Some(&(_, w)) = unsafe { MODELLE.iter().find(|x| bytes(x.0) == pb) } { return w; }
    let e = match crate::kiste::finde(pb) {
        Some(e) => e,
        None => {
            let mut t = Tb::neu();
            t.s("Die Datei \"").b(pb).s("\" liegt nicht in der Kiste.");
            wirf_tb(K_LAUFZEIT, &t);
            return KARTON;
        }
    };
    let r = if e.art != crate::kiste::ART_MODELL {
        unsafe { k_modell_teig(kp(1), 0) }
    } else {
        let kz = kp(e.len as usize);
        crate::kiste::stueckweise(&e, |o, b| unsafe { herd_schreibe(kz + o as i32, b.as_ptr(), b.len() as i32) });
        unsafe { k_modell_teig(kz, e.len as i32) }
    };
    if r < 0 { fehler_mit(pb); return KARTON; }
    let w = neu_w(HModell { art: A_MODELL, id: r as u32, pfad: neu_text(pb) });
    unsafe { MODELLE.push((neu_text(pb), w)); }
    w
}

/// `bildchen.entlade()`, `modell.entlade()` (K-219): im Kern freigeben; `laden` mit demselben Pfad lädt danach neu
fn entlade(o: W, geladen: &mut Vec<(W, W)>, r: i32) -> W {
    if hi(r).is_some() { geladen.retain(|x| x.1 != o); }
    KARTON
}

/// Modell-Methoden: namen()/folgen() (ohne leere Namen), belaege(), breite()/hoehe()/tiefe()
fn modell_methode(o: W, id: u32) -> W {
    let kk = k();
    let mid = obj::<HModell>(o).id as i32;
    let info = |was: i32| hf(unsafe { k_modell_info(mid, was) });
    if id == kk.id_namen || id == kk.id_folgen {
        let was = if id == kk.id_namen { 1 } else { 2 };
        let n = match info(was) { Some(x) => x as i32, None => return KARTON };
        let mut v = Vec::new();
        for i in 0..n {
            match lies_text(|p, kap| unsafe { k_modell_text(mid, was, i, p, kap) }) {
                Some(t) => { if !t.is_empty() { v.push(neu_text(&t)); } }
                None => { fehler(); return KARTON; }
            }
        }
        return blech(v);
    }
    if id == kk.id_belaege {
        let n = match info(3) { Some(x) => x as i32, None => return KARTON };
        let mut v = Vec::new();
        for i in 0..n { match info(100 + i) { Some(t) => v.push(teil_obj(t as u32)), None => return KARTON } }
        return blech(v);
    }
    if id == kk.id_entlade { return entlade(o, unsafe { &mut *core::ptr::addr_of_mut!(MODELLE) }, unsafe { k_modell_entlade(mid) }); }
    let was = if id == kk.id_breite { 4 } else if id == kk.id_hoehe { 5 } else if id == kk.id_tiefe { 6 } else { return text(o) };
    match info(was) { Some(x) => zahl(x), None => KARTON }
}

// ---------------------------------------------------------------- Felder setzen/lesen (generisch nach Feldtyp)
/// Feld nach Name (hole/setze); unbekannt → Kern-Text „<Name> hat kein Feld 'x'.“
fn feld_nach_name(ar: &'static HArt, n: W) -> Option<&'static HFeld> {
    let name = textform(n)?;
    let id = name_id(name);
    if let Some(f) = ar.felder.iter().find(|f| f.get_id == id) { return Some(f); }
    let (p, l) = kt(bytes(name));
    hi(unsafe { k_feld_nummer(ar.nummer as i32, p, l) })?;
    let mut t = Tb::neu();
    t.s("Interner Fehler im Herd: Feld '").t(name).s("' fehlt im Schema.");
    wirf_tb(K_LAUFZEIT, &t);
    None
}
fn typfehler(ar: &HArt, fd: &HFeld, v: W) {
    let mut t = Tb::neu();
    darstellung(if v == UNDEF { KARTON } else { v }, &mut t);
    if sig() { return; }
    let (p, n) = kt(&t.0);
    unsafe { k_melde_typfehler(ar.nummer as i32, fd.nummer as i32, p, n); }
    fehler();
}
/// true = gesetzt; false = geworfen
fn setze(h: u32, ar: &HArt, fd: &HFeld, v: W) -> bool {
    let (hh, fn_) = (h as i32, fd.nummer as i32);
    let r = unsafe {
        match fd.t {
            HF_ZAHL | HF_GANZ => { if !ist_zahl(v) { typfehler(ar, fd, v); return false; } k_setze_zahl(hh, fn_, f(v)) }
            HF_DIAVOLO => { if !ist_bool(v) { typfehler(ar, fd, v); return false; } k_setze_zahl(hh, fn_, if v == JA { 1.0 } else { 0.0 }) }
            HF_TEXT | HF_WAHL | HF_FARBE => {
                if fd.t != HF_TEXT && art(v) != A_TEXT { typfehler(ar, fd, v); return false; }
                let t = if fd.t == HF_TEXT { match textform(v) { Some(t) => t, None => return false } } else { v };
                let (p, n) = kt(bytes(t));
                k_setze_text(hh, fn_, p, n)
            }
            HF_TEIL | HF_FORM | HF_BILDCHEN => {
                let soll = match fd.t { HF_TEIL => A_TEIL, HF_FORM => A_FORM, _ => A_BILDCHEN };
                let id = if leer(v) { 0 } else if art(v) == soll { obj::<HTeil>(v).id } else { typfehler(ar, fd, v); return false; };
                k_setze_zahl(hh, fn_, id as f64)
            }
            HF_KLANG => {
                let id = if leer(v) { 0 } else { match crate::klang::klang_id(v) { Some(i) => i, None => { typfehler(ar, fd, v); return false; } } };
                k_setze_zahl(hh, fn_, id as f64)
            }
            HF_LISTE => {
                if art(v) != A_BLECH || !blech_v(v).iter().all(|&x| art(x) == A_BILDCHEN) { typfehler(ar, fd, v); return false; }
                let mut b: Vec<u8> = Vec::new();
                for &x in blech_v(v).iter() { b.extend_from_slice(&obj::<HBildchen>(x).id.to_le_bytes()); }
                let p = kp(b.len().max(4));
                if !b.is_empty() { herd_schreibe(p, b.as_ptr(), b.len() as i32); }
                k_setze_liste(hh, fn_, p, blech_v(v).len() as i32)
            }
            HF_TEIL_LISTE => {
                if art(v) != A_BLECH || !blech_v(v).iter().all(|&x| art(x) == A_TEIL) { typfehler(ar, fd, v); return false; }
                let mut b: Vec<u8> = Vec::new();
                for &x in blech_v(v).iter() { b.extend_from_slice(&obj::<HTeil>(x).id.to_le_bytes()); }
                let p = kp(b.len().max(4));
                if !b.is_empty() { herd_schreibe(p, b.as_ptr(), b.len() as i32); }
                k_setze_liste(hh, fn_, p, blech_v(v).len() as i32)
            }
            HF_ZAHL_LISTE => {
                if art(v) != A_BLECH || !blech_v(v).iter().all(|&x| ist_zahl(x)) { typfehler(ar, fd, v); return false; }
                let mut b: Vec<u8> = Vec::new();
                for &x in blech_v(v).iter() { b.extend_from_slice(&f(x).to_le_bytes()); }
                let p = kp(b.len().max(8));
                if !b.is_empty() { herd_schreibe(p, b.as_ptr(), b.len() as i32); }
                k_setze_zahlen(hh, fn_, p, blech_v(v).len() as i32)
            }
            _ => {
                let mut t = Tb::neu();
                t.s("Interner Fehler im Herd: Feldtyp '").t(fd.typ).s("' kennt diese Sprache noch nicht.");
                wirf_tb(K_LAUFZEIT, &t);
                return false;
            }
        }
    };
    hi(r).is_some()
}
fn hole(h: u32, fd: &HFeld) -> W {
    let (hh, fn_) = (h as i32, fd.nummer as i32);
    unsafe {
        match fd.t {
            HF_ZAHL | HF_GANZ => match hf(k_hole_zahl(hh, fn_)) { Some(x) => zahl(x), None => KARTON },
            HF_DIAVOLO => match hf(k_hole_zahl(hh, fn_)) { Some(x) => bool_w(x != 0.0), None => KARTON },
            HF_TEXT | HF_WAHL | HF_FARBE => match lies_text(|p, kap| k_hole_text(hh, fn_, p, kap)) { Some(b) => neu_text(&b), None => { fehler(); KARTON } },
            HF_TEIL => match hf(k_hole_zahl(hh, fn_)) { Some(x) => if x == 0.0 { KARTON } else { teil_obj(x as u32) }, None => KARTON },
            HF_FORM | HF_BILDCHEN => match hf(k_hole_zahl(hh, fn_)) { Some(x) => if x == 0.0 { KARTON } else { res_hole(x as u32) }, None => KARTON },
            HF_KLANG => match hf(k_hole_zahl(hh, fn_)) { Some(x) => if x == 0.0 { KARTON } else { crate::klang::klang_von_id(x as u32) }, None => KARTON },
            HF_LISTE => match lies_liste(|p, kap| k_hole_liste(hh, fn_, p, kap)) {
                Some(ids) => blech(ids.iter().map(|&i| res_hole(i)).collect()),
                None => { fehler(); KARTON }
            },
            HF_TEIL_LISTE => match lies_liste(|p, kap| k_hole_liste(hh, fn_, p, kap)) {
                Some(ids) => blech(ids.iter().map(|&i| teil_obj(i)).collect()),
                None => { fehler(); KARTON }
            },
            HF_ZAHL_LISTE => match lies_zahlen(|p, kap| k_hole_zahlen(hh, fn_, p, kap)) {
                Some(xs) => blech(xs.iter().map(|&x| zahl(x)).collect()),
                None => { fehler(); KARTON }
            },
            _ => {
                let mut t = Tb::neu();
                t.s("Interner Fehler im Herd: Feldtyp '").t(fd.typ).s("' kennt diese Sprache noch nicht.");
                wirf_tb(K_LAUFZEIT, &t);
                KARTON
            }
        }
    }
}

// ---------------------------------------------------------------- Methoden
pub fn tabelle_hat(o: W, id: u32) -> bool {
    if !geladen() { return false; }
    let kk = k();
    let i = id as usize;
    match art(o) {
        A_TEIL => kk.teil_m.get(i).copied().unwrap_or(0) != 0 || kk.zugriff.get(i).copied().unwrap_or(0) != 0,
        A_HERD => kk.herd_m.get(i).copied().unwrap_or(0) != 0,
        A_KOMP => {
            let ar = art_von(obj::<HKomp>(o).typ);
            id == kk.id_hole || id == kk.id_setze || id == kk.id_teil || id == crate::namen::N_ALSTEXT
                || ar.felder.iter().any(|f| f.get_id == id || f.set_id == id)
        }
        A_FORM => id == kk.id_id || id == crate::namen::N_ALSTEXT,
        A_BILDCHEN => id == kk.id_id || id == kk.id_breite || id == kk.id_hoehe || id == kk.id_entlade || id == kk.id_fertig || id == crate::namen::N_ALSTEXT,
        A_MODELL => id == kk.id_namen || id == kk.id_folgen || id == kk.id_belaege || id == kk.id_breite || id == kk.id_hoehe
            || id == kk.id_tiefe || id == kk.id_entlade || id == crate::namen::N_ALSTEXT,
        _ => false,
    }
}

pub fn methode(o: W, id: u32, pos: &[W], ben: &Ben, knoten: i32) -> W {
    let _frei = crate::freigeben();   // gilt auch für die Spielschleife (backe); Rückrufe und Kniffe laufen ohne
    if !tabelle_hat(o, id) { return crate::std_m::nicht_gefunden(o, id); }
    if crate::kueche::nur_hauptkueche(T_HERD) { return KARTON; }
    match art(o) {
        A_TEIL => teil_methode(o, id, pos, ben, knoten),
        A_HERD => herd_methode(o, id, pos, ben, knoten),
        A_KOMP => komp_methode(o, id, pos, ben),
        A_FORM => if id == crate::namen::N_ALSTEXT { text(o) } else { zahl(obj::<HForm>(o).id as f64) },
        A_MODELL => modell_methode(o, id),
        _ => {
            let b = obj::<HBildchen>(o);
            let kk = k();
            if id == kk.id_entlade { return entlade(o, unsafe { &mut *core::ptr::addr_of_mut!(GELADEN) }, unsafe { k_bildchen_entlade(b.id as i32) }); }
            if id == kk.id_fertig { return match hi(unsafe { k_bildchen_fertig(b.id as i32, 0) }) { Some(x) => bool_w(x != 0), None => KARTON }; }
            if id == kk.id_breite { zahl(b.breite) } else if id == kk.id_hoehe { zahl(b.hoehe) } else if id == kk.id_id { zahl(b.id as f64) } else { text(o) }
        }
    }
}

fn komp_methode(o: W, id: u32, pos: &[W], ben: &Ben) -> W {
    let kk = k();
    let ko = obj::<HKomp>(o);
    let ar = art_von(ko.typ);
    let h = ko.h;
    if let Some(f) = ar.felder.iter().find(|f| f.get_id == id) { return hole(h, f); }
    if let Some(f) = ar.felder.iter().find(|f| f.set_id == id) {
        if setze_wert(h, ar, f, if pos.is_empty() { KARTON } else { pos[0] }) { return o; }
        return KARTON;
    }
    if id == kk.id_hole {
        return match feld_nach_name(ar, argn(pos, ben, 0, "feld")) { Some(f) => hole(h, f), None => KARTON };
    }
    if id == kk.id_setze {
        let f = match feld_nach_name(ar, argn(pos, ben, 0, "feld")) { Some(f) => f, None => return KARTON };
        let w = argn(pos, ben, 1, "wert");
        if setze_wert(h, ar, f, if w == UNDEF { KARTON } else { w }) { return o; }
        return KARTON;
    }
    if id == kk.id_teil {
        // zerstört (komp_info 3) → Kern-Text „Teil 7 ist schon entfernt.“ über das zuletzt bekannte Teil
        if unsafe { k_komp_info(h as i32, 3) } == 1 && hf(unsafe { k_teil_hole(ko.teil as i32, 1) }).is_none() { return KARTON; }
        let t = match hi(unsafe { k_komp_info(h as i32, 2) }) { Some(t) => t as u32, None => return KARTON };
        ko.teil = t;
        return if t == 0 { KARTON } else { teil_obj(t) };
    }
    text(o)
}
/// Setter: karton setzt (Feldtyp entscheidet: teil/form/bildchen → 0, sonst Typfehler)
fn setze_wert(h: u32, ar: &HArt, f: &HFeld, v: W) -> bool { setze(h, ar, f, v) }

fn teil_id_arg(v: W, wo: &str, param: &str) -> Option<i32> {
    if leer(v) { return Some(0); }
    if art(v) == A_TEIL { return Some(obj::<HTeil>(v).id as i32); }
    let mut t = Tb::neu();
    t.s(wo).s("() braucht ein Teil für '").s(param).s("', nicht ");
    darstellung(v, &mut t);
    if sig() { return None; }
    t.s(".");
    wirf_tb(K_TYP, &t);
    None
}
fn typ_fehler_arg(wo: &str, was: &str, param: &str, v: W) {
    let mut t = Tb::neu();
    t.s(wo).s("() braucht ").s(was).s(" für '").s(param).s("', nicht ");
    darstellung(if v == UNDEF { KARTON } else { v }, &mut t);
    if sig() { return; }
    t.s(".");
    wirf_tb(K_TYP, &t);
}
fn komp_von(t: W, nr: u32) -> W {
    let h = match hi(unsafe { k_komp_von(obj::<HTeil>(t).id as i32, art_von(nr).nummer as i32) }) { Some(h) => h as u32, None => return KARTON };
    if h == 0 { return KARTON; }
    let o = komp_obj(h, nr);
    obj::<HKomp>(o).teil = obj::<HTeil>(t).id;
    o
}

fn teil_methode(t: W, id: u32, pos: &[W], ben: &Ben, knoten: i32) -> W {
    let kk = k();
    let tid = obj::<HTeil>(t).id as i32;
    let code = kk.teil_m.get(id as usize).copied().unwrap_or(0);
    if code == 0 { return komp_von(t, kk.zugriff[id as usize] as u32 - 1); }
    let lies = |feld: i32| -> W { match hf(unsafe { k_teil_hole(tid, feld) }) { Some(x) => zahl(x), None => KARTON } };
    let ok = |r: i32| -> W { if hi(r).is_some() { t } else { KARTON } };
    macro_rules! z { ($i:expr, $n:expr, $wo:expr) => { match zahl_arg(argn(pos, ben, $i, $n), $wo, $n, None) { Some(x) => x, None => return KARTON } };
                     ($i:expr, $n:expr, $wo:expr, $s:expr) => { match zahl_arg(argn(pos, ben, $i, $n), $wo, $n, Some($s)) { Some(x) => x, None => return KARTON } }; }
    unsafe {
        match TEIL_NAMEN[code as usize - 1] {
            "x" => lies(1), "y" => lies(2), "z" => lies(3),
            "setzeLage" => { let x = z!(0, "x", "setzeLage"); let y = z!(1, "y", "setzeLage"); let zz = z!(2, "z", "setzeLage", 0.0); ok(k_teil_lage(tid, x, y, zz)) }
            "verschiebe" => { let x = z!(0, "dx", "verschiebe"); let y = z!(1, "dy", "verschiebe"); let zz = z!(2, "dz", "verschiebe", 0.0); ok(k_teil_verschiebe(tid, x, y, zz)) }
            "drehung" => lies(4),
            "setzeDrehung" => { let g = z!(0, "g", "setzeDrehung"); ok(k_teil_setze(tid, 4, g)) }
            "neigung" => lies(5),
            "setzeNeigung" => { let g = z!(0, "g", "setzeNeigung"); ok(k_teil_setze(tid, 5, g)) }
            "rollen" => lies(6),
            "setzeRollen" => { let g = z!(0, "g", "setzeRollen"); ok(k_teil_setze(tid, 6, g)) }
            "schaueAuf" => { let x = z!(0, "x", "schaueAuf"); let y = z!(1, "y", "schaueAuf"); let zz = z!(2, "z", "schaueAuf"); ok(k_teil_schaue(tid, x, y, zz)) }
            "groesse" | "groesseX" => lies(7), "groesseY" => lies(8), "groesseZ" => lies(9),
            "setzeGroesse" => {
                let sx = z!(0, "sx", "setzeGroesse");
                let sy = z!(1, "sy", "setzeGroesse", sx);
                let sz = z!(2, "sz", "setzeGroesse", sx);
                ok(k_teil_groesse(tid, sx, sy, sz))
            }
            "ebene" => lies(10),
            "setzeEbene" => { let n = z!(0, "n", "setzeEbene"); ok(k_teil_setze(tid, 10, n)) }
            "sichtbar" => {
                let d = argn(pos, ben, 0, "d");
                if d == UNDEF { return match hf(k_teil_hole(tid, 11)) { Some(x) => bool_w(x != 0.0), None => KARTON }; }
                let b = bool_pruefen(d);
                if sig() { return KARTON; }
                ok(k_teil_setze(tid, 11, if b { 1.0 } else { 0.0 }))
            }
            "haenge" => { let an = match teil_id_arg(argn(pos, ben, 0, "an"), "haenge", "an") { Some(x) => x, None => return KARTON }; ok(k_teil_haenge(tid, an)) }
            "eltern" => match hf(k_teil_hole(tid, 13)) { Some(x) => if x == 0.0 { KARTON } else { teil_obj(x as u32) }, None => KARTON },
            "kinder" => match lies_liste(|p, kap| k_teil_kinder(tid, p, kap)) { Some(ids) => blech(ids.iter().map(|&i| teil_obj(i)).collect()), None => { fehler(); KARTON } },
            "entferne" => { kniff_entferne(tid, knoten); KARTON }   // H-K13: danach beimEntfernen
            "entfernt" => match hf(k_teil_hole(tid, 14)) { Some(x) => bool_w(x != 0.0), None => KARTON },
            "kopie" => match hi(k_teil_kopie(tid)) { Some(i) => teil_obj(i as u32), None => KARTON },
            "trifft" => {
                let b = argn(pos, ben, 0, "anderes");
                if art(b) != A_TEIL { typ_fehler_arg("trifft", "ein Teil", "anderes", b); return KARTON; }
                match hi(k_teil_trifft(tid, obj::<HTeil>(b).id as i32)) { Some(r) => bool_w(r == 1), None => KARTON }
            }
            "mit" => {
                let ko = argn(pos, ben, 0, "komponente");
                if ist_kniff(ko) { return kniff_mit(tid as u32, ko); }   // H-K13: eigener Kniff statt Kern-Komponente
                if art(ko) != A_KOMP { typ_fehler_arg("mit", "eine Komponente", "komponente", ko); return KARTON; }
                if hi(k_komp_haenge(obj::<HKomp>(ko).h as i32, tid)).is_none() { return KARTON; }
                obj::<HKomp>(ko).teil = tid as u32;
                ko
            }
            "ohne" => {
                let n = argn(pos, ben, 0, "name");
                if ist_kniff(n) { return kniff_ohne(tid as u32, n, knoten); }   // H-K13
                let nr = if art(n) == A_KOMP { obj::<HKomp>(n).typ } else {
                    let name = match textform(n) { Some(x) => x, None => return KARTON };
                    match art_nach_name(bytes(name)) {
                        Some(x) => x,
                        None => {   // unbekannt → Kern-Text „Eine Komponente 'X' gibt es nicht.“ (typ_nummer, Code 19)
                            let (p, l) = kt(bytes(name));
                            if hi(k_typ_nummer(p, l)).is_none() { return KARTON; }
                            let mut tb = Tb::neu();
                            tb.s("Interner Fehler im Herd: Komponente ").t(name).s(" fehlt im Schema.");
                            wirf_tb(K_LAUFZEIT, &tb);
                            return KARTON;
                        }
                    }
                };
                let h = match hi(k_komp_von(tid, art_von(nr).nummer as i32)) { Some(h) => h as u32, None => return KARTON };
                if h == 0 { return KARTON; }
                let o = komp_obj(h, nr);
                if hi(k_komp_loese(h as i32)).is_none() { return KARTON; }
                obj::<HKomp>(o).teil = 0;
                o
            }
            "raum" => match hf(k_teil_hole(tid, 12)) { Some(x) => neu_str(if x == 3.0 { "3D" } else { "2D" }), None => KARTON },
            "id" => match hf(k_teil_hole(tid, 12)) { Some(_) => zahl(tid as f64), None => KARTON },
            "kniffe" => kniff_liste(tid as u32),   // H-K13: Blech<Kniff> in Anhängereihenfolge
            "finde" => {   // H-K16: erstes Teil im Teilbaum mit diesem Etikett, sonst karton
                let n = argn(pos, ben, 0, "name");
                if art(n) != A_TEXT { typ_fehler_arg("finde", "einen Text", "name", n); return KARTON; }
                let (p, l) = kt(bytes(n));
                match hi(k_teil_finde(tid, p, l)) { Some(0) => KARTON, Some(i) => teil_obj(i as u32), None => KARTON }
            }
            _ => text(t),
        }
    }
}

fn welt() -> &'static mut Welt { unsafe { WELT.as_mut().unwrap() } }

fn herd_methode(hw: W, id: u32, pos: &[W], ben: &Ben, knoten: i32) -> W {
    let code = k().herd_m.get(id as usize).copied().unwrap_or(0);
    macro_rules! z { ($i:expr, $n:expr, $wo:expr) => { match zahl_arg(argn(pos, ben, $i, $n), $wo, $n, None) { Some(x) => x, None => return KARTON } };
                     ($i:expr, $n:expr, $wo:expr, $s:expr) => { match zahl_arg(argn(pos, ben, $i, $n), $wo, $n, Some($s)) { Some(x) => x, None => return KARTON } }; }
    macro_rules! zo { ($i:expr, $n:expr, $wo:expr) => { match zahl_opt(argn(pos, ben, $i, $n), $wo, $n) { Some(x) => x, None => return KARTON } }; }
    let h = welt();
    unsafe {
        match HERD_NAMEN[code as usize - 1] {
            "backe" => { let f0 = argn(pos, ben, 0, "fn"); backe(if leer(f0) { KARTON } else { f0 }, knoten); KARTON }
            "schliesse" => { if h.im_rueckruf { h.schliessen = true; } else { schliesse_fenster(); } KARTON }
            "titel" => h.titel,
            "setzeTitel" => {
                let t = match textform(argn(pos, ben, 0, "t")) { Some(t) => t, None => return KARTON };
                let (p, n) = kt(bytes(t));
                if hi(k_welt_titel(p, n)).is_none() { return KARTON; }
                h.titel = t;
                if h.offen { sende_fenster(); }
                hw
            }
            "breite" => zahl(h.breite),
            "hoehe" => zahl(h.hoehe),
            "bildnummer" => zahl(h.bildnummer),
            "zeit" => zahl(h.bildnummer / 60.0),
            "taste" => match taste(argn(pos, ben, 0, "n")) { Some(n) => bool_w(enthaelt(&h.tasten, &n)), None => KARTON },
            "gedrueckt" => match taste(argn(pos, ben, 0, "n")) { Some(n) => bool_w(h.erster && enthaelt(&h.tasten, &n) && !enthaelt(&h.vor_tasten, &n)), None => KARTON },
            "losgelassen" => match taste(argn(pos, ben, 0, "n")) { Some(n) => bool_w(h.erster && !enthaelt(&h.tasten, &n) && enthaelt(&h.vor_tasten, &n)), None => KARTON },
            "mausX" => zahl(h.maus_x),
            "mausY" => zahl(h.maus_y),
            "maus" => match maus_bit(argn(pos, ben, 0, "k"), "maus") { Some(b) => bool_w(h.knoepfe & b != 0), None => KARTON },
            "klick" => match maus_bit(argn(pos, ben, 0, "k"), "klick") { Some(b) => bool_w(h.erster && h.knoepfe & b != 0 && h.vor_knoepfe & b == 0), None => KARTON },
            // Mausfang und relative Bewegung (SPEC §18.3): Bewegung/Rad nur im ersten Takt eines Ereignisses, sonst 0
            "mausFangen" => {
                let d = argn(pos, ben, 0, "an");
                let an = if d == UNDEF { true } else { let b = bool_pruefen(d); if sig() { return KARTON; } b };
                if an != h.fang_wunsch {
                    h.fang_wunsch = an;
                    sende(if an { b"{\"art\":\"mausfang\",\"an\":true}" } else { b"{\"art\":\"mausfang\",\"an\":false}" }, -1);
                }
                hw
            }
            "mausGefangen" => bool_w(h.gefangen),
            "mausDX" => zahl(if h.erster { h.bewegung_x } else { 0.0 }),
            "mausDY" => zahl(if h.erster { h.bewegung_y } else { 0.0 }),
            "mausrad" => zahl(if h.erster { h.rad } else { 0.0 }),
            "hintergrund" => {
                let fa = match farb_text(argn(pos, ben, 0, "f")) { Some(x) => x, None => return KARTON };
                let (p, n) = kt(bytes(fa));
                if hi(k_welt_hintergrund(p, n)).is_none() { return KARTON; }
                hw
            }
            "himmel" => {
                let o = match farb_text(argn(pos, ben, 0, "oben")) { Some(x) => x, None => return KARTON };
                let uw = argn(pos, ben, 1, "unten");
                let u = if leer(uw) { neu_str("") } else { match farb_text(uw) { Some(x) => x, None => return KARTON } };
                // beide Texte in einen Austauschpuffer
                let mut b: Vec<u8> = Vec::new();
                b.extend_from_slice(bytes(o));
                b.extend_from_slice(bytes(u));
                let (p, _) = kt(&b);
                let lo = bytes(o).len() as i32;
                if hi(k_welt_himmel(p, lo, p + lo, bytes(u).len() as i32)).is_none() { return KARTON; }
                hw
            }
            "umgebung" => {
                let fa = match farb_text(argn(pos, ben, 0, "f")) { Some(x) => x, None => return KARTON };
                let st = z!(1, "staerke", "umgebung", 0.35);
                let (p, n) = kt(bytes(fa));
                if hi(k_welt_umgebung(p, n, st)).is_none() { return KARTON; }
                hw
            }
            "nebel" => {
                let fa = match farb_text(argn(pos, ben, 0, "f")) { Some(x) => x, None => return KARTON };
                let von = z!(1, "von", "nebel");
                let bis = z!(2, "bis", "nebel");
                let (p, n) = kt(bytes(fa));
                if hi(k_welt_nebel(p, n, von, bis)).is_none() { return KARTON; }
                hw
            }
            "kamera" => teil_obj(1),
            "sonne" => teil_obj(2),
            // Fabriken (Teil anlegen + Komponente anhängen; Reihenfolge der Kern-Aufrufe ist Vertrag für alle Motoren)
            "rechteck" => {
                let x = z!(0, "x", "rechteck"); let y = z!(1, "y", "rechteck");
                let b = z!(2, "b", "rechteck"); let ho = z!(3, "h", "rechteck");
                let ru = zo!(5, "rundung", "rechteck"); let um = zo!(6, "umriss", "rechteck");
                fabrik(2, x, y, 0.0, "Rechteck", &[("breite", zahl(b)), ("hoehe", zahl(ho)), ("farbe", argn(pos, ben, 4, "farbe")), ("rundung", opt_w(ru)), ("umriss", opt_w(um))])
            }
            "kreis" => {
                let x = z!(0, "x", "kreis"); let y = z!(1, "y", "kreis");
                let r = z!(2, "r", "kreis");
                let um = zo!(4, "umriss", "kreis");
                fabrik(2, x, y, 0.0, "Kreis", &[("radius", zahl(r)), ("farbe", argn(pos, ben, 3, "farbe")), ("umriss", opt_w(um))])
            }
            "text" => {
                let tw = argn(pos, ben, 0, "t");
                let x = z!(1, "x", "text"); let y = z!(2, "y", "text");
                let g = zo!(3, "groesse", "text");
                let inhalt = if tw == UNDEF { KARTON } else { match textform(tw) { Some(t) => t, None => return KARTON } };
                fabrik(2, x, y, 0.0, "Text", &[("inhalt", inhalt), ("groesse", opt_w(g)), ("farbe", argn(pos, ben, 4, "farbe")), ("ausrichtung", argn(pos, ben, 5, "ausrichtung"))])
            }
            "bild" => {
                let b = argn(pos, ben, 0, "b");
                let x = z!(1, "x", "bild"); let y = z!(2, "y", "bild");
                let g = zo!(3, "groesse", "bild");
                fabrik(2, x, y, 0.0, "Bild", &[("bildchen", b), ("groesse", opt_w(g))])
            }
            "gruppe" => { let x = z!(0, "x", "gruppe", 0.0); let y = z!(1, "y", "gruppe", 0.0); fabrik(2, x, y, 0.0, "", &[]) }
            "koerper" => {
                let form = argn(pos, ben, 0, "form");
                let x = z!(1, "x", "koerper", 0.0); let y = z!(2, "y", "koerper", 0.0); let zz = z!(3, "z", "koerper", 0.0);
                let gl = zo!(5, "glanz", "koerper"); let le = zo!(6, "leuchten", "koerper");
                fabrik(3, x, y, zz, "Koerper", &[("form", form), ("farbe", argn(pos, ben, 4, "farbe")), ("glanz", opt_w(gl)), ("leuchten", opt_w(le)), ("bild", argn(pos, ben, 7, "bild"))])
            }
            "licht" => {
                let x = z!(0, "x", "licht"); let y = z!(1, "y", "licht"); let zz = z!(2, "z", "licht");
                let rw = zo!(4, "reichweite", "licht");
                fabrik(3, x, y, zz, "Licht", &[("farbe", argn(pos, ben, 3, "farbe")), ("reichweite", opt_w(rw))])
            }
            "raum" => { let x = z!(0, "x", "raum", 0.0); let y = z!(1, "y", "raum", 0.0); let zz = z!(2, "z", "raum", 0.0); fabrik(3, x, y, zz, "", &[]) }
            "modell" => {   // H-K16: herd.modell(m, x, y, z) → Wurzel-Teil (Kern modell_teil)
                let m = argn(pos, ben, 0, "modell");
                if art(m) != A_MODELL { typ_fehler_arg("modell", "ein Modell", "modell", m); return KARTON; }
                let x = z!(1, "x", "modell", 0.0); let y = z!(2, "y", "modell", 0.0); let zz = z!(3, "z", "modell", 0.0);
                match hi(k_modell_teil(obj::<HModell>(m).id as i32, x, y, zz)) { Some(i) => teil_obj(i as u32), None => KARTON }
            }
            _ => text(hw),
        }
    }
}
fn opt_w(x: Option<f64>) -> W { match x { Some(v) => zahl(v), None => KARTON } }
fn taste(n: W) -> Option<Vec<u8>> { textform(n).map(|t| bytes(t).to_vec()) }
fn enthaelt(l: &[Vec<u8>], n: &[u8]) -> bool { l.iter().any(|x| x.as_slice() == n) }
fn maus_bit(kw: W, wo: &str) -> Option<u32> {
    let n = zahl_arg(kw, wo, "k", Some(1.0))?;
    if n == 1.0 { return Some(1); }
    if n == 2.0 { return Some(2); }
    if n == 3.0 { return Some(4); }
    let mut t = Tb::neu();
    t.s("Maustaste ").n(n).s(" gibt es nicht (1 links, 2 rechts, 3 Mitte).");
    wirf_tb(K_LAUFZEIT, &t);
    None
}

/// Fabrik (README §3, Vertrag für alle Motoren): teil_neu → teil_lage → komp_neu → Setter in Schema-Reihenfolge
/// (fehlende/karton-Werte ohne Aufruf) → komp_haenge
fn fabrik(raum: i32, x: f64, y: f64, zz: f64, art_name: &str, felder: &[(&str, W)]) -> W {
    if !kern_noetig() { return KARTON; }
    let id = match hi(unsafe { k_teil_neu(raum) }) { Some(i) => i, None => return KARTON };
    if hi(unsafe { k_teil_lage(id, x, y, zz) }).is_none() { return KARTON; }
    if !art_name.is_empty() {
        let nr = match art_nach_name(art_name.as_bytes()) {
            Some(n) => n,
            None => {
                let mut t = Tb::neu();
                t.s("Interner Fehler im Herd: Komponente ").s(art_name).s(" fehlt im Schema.");
                wirf_tb(K_LAUFZEIT, &t);
                return KARTON;
            }
        };
        let ar = art_von(nr);
        let h = match hi(unsafe { k_komp_neu(ar.nummer as i32) }) { Some(h) => h as u32, None => return KARTON };
        for &(n, w) in felder.iter() {
            if leer(w) { continue; }
            let fd = match ar.felder.iter().find(|f| bytes(f.name) == n.as_bytes()) { Some(f) => f, None => continue };
            if !setze(h, ar, fd, w) { return KARTON; }
        }
        if hi(unsafe { k_komp_haenge(h as i32, id) }).is_none() { return KARTON; }
    }
    teil_obj(id as u32)
}

// ---------------------------------------------------------------- Spielschleife (SPEC §18.2)
fn json_zahl(x: f64, out: &mut Vec<u8>) { zl::js_text(x, out); }
pub fn host_kehrt(auftrag: u32) -> bool { unsafe { herd_kehre(auftrag) != 0 } }
fn sende(json: &[u8], paket_len: i32) { unsafe { herd_senden(json.as_ptr(), json.len() as i32, paket_len); } }
fn sende_fenster() {
    let h = welt();
    let mut s = String::from("{\"art\":\"fenster\",\"titel\":");
    crate::theke::json_text(bytes(h.titel), &mut s);
    let mut b = s.into_bytes();
    b.extend_from_slice(b",\"breite\":");
    json_zahl(h.basis.0, &mut b);
    b.extend_from_slice(b",\"hoehe\":");
    json_zahl(h.basis.1, &mut b);
    if h.fuellen { b.extend_from_slice(b",\"fuellen\":true"); }
    b.push(b'}');
    sende(&b, -1);
}
fn oeffne() {
    let h = welt();
    if let Some(s) = h.zu_seit.take() { h.pause += crate::klang::uhr() - s; }   // K-181
    h.offen = true;
    unsafe { k_paket_voll(); }   // neues Fenster: das nächste Paket enthält wieder alle Ressourcen
    sende_fenster();
}
/// Fenster zu (schliesse, vom Nutzer geschlossen, Programmende): Schalle in Schleife aus, gesammelte Klang-Ereignisse hinaus (K-153);
/// der Mausfang endet mit dem Fenster (SPEC §18.3)
fn fenster_zu() {
    crate::klang::schall_aus();
    let h = welt();
    h.offen = false;
    h.zu_seit = Some(crate::klang::uhr());   // ab hier läuft die Klangzeit mit der Uhr (K-181)
    h.gefangen = false;
    crate::klang::flush();
}
fn schliesse_fenster() {
    if !welt().offen { return; }
    fenster_zu();
    sende(b"{\"art\":\"schliesse\"}", -1);
}
fn bild() -> bool {
    let h = welt();
    let len = match hi(unsafe { k_bild(h.bildnummer as i32) }) { Some(l) => l, None => return false };
    let sz = hash(|p| unsafe { k_hash_szene(p) });
    let pa = hash(|p| unsafe { k_hash_paket(p) });
    let mut b: Vec<u8> = Vec::from(&b"{\"art\":\"bild\",\"bildnummer\":"[..]);
    json_zahl(h.bildnummer, &mut b);
    b.extend_from_slice(b",\"szene\":\"");
    b.extend_from_slice(&sz);
    b.extend_from_slice(b"\",\"paket\":\"");
    b.extend_from_slice(&pa);
    b.extend_from_slice(b"\"}");
    if crate::klang::geladen() { crate::klang::schall_bild(); }   // H-K22: Klangbild des Kerns → Spuren der Schalle
    crate::klang::flush();   // K-153: Klänge dieser Takte starten mit diesem Bild
    sende(&b, len);
    true
}
fn naechstes() -> Option<Vec<u8>> {
    let mut puf: Vec<u8> = alloc::vec![0u8; 1024];
    loop {
        let n = unsafe { herd_warte(puf.as_mut_ptr(), puf.len() as i32) };
        if n < 0 { return None; }
        let n = n as usize;
        if n > puf.len() { puf = alloc::vec![0u8; n]; continue; }
        puf.truncate(n);
        return Some(puf);
    }
}
fn eingabe(ev: &Json) {
    let h = welt();
    h.vor_tasten = h.tasten.clone();
    h.vor_knoepfe = h.knoepfe;
    if let Some(Json::A(t)) = ev.feld("tasten") {
        if t.iter().all(|x| matches!(x, Json::S(_))) {
            h.tasten = t.iter().map(|x| if let Json::S(s) = x { s.as_bytes().to_vec() } else { Vec::new() }).collect();
        }
    }
    if let Some(Json::A(m)) = ev.feld("maus") {
        if let [Json::N(x), Json::N(y)] = m.as_slice() { if x.is_finite() && y.is_finite() { h.maus_x = *x; h.maus_y = *y; } }
    }
    if let Some(Json::N(kn)) = ev.feld("knoepfe") {
        if zl::ist_ganz(*kn) && *kn >= 0.0 && *kn <= 7.0 { h.knoepfe = *kn as u32; }
    }
    // Rohbewegung und Rad: Summe seit dem letzten Ereignis (fehlt/ungültig → 0); gefangen: Zustand (fehlt → unverändert)
    (h.bewegung_x, h.bewegung_y) = match ev.feld("bewegung") {
        Some(Json::A(b)) => match b.as_slice() { [Json::N(x), Json::N(y)] if x.is_finite() && y.is_finite() => (*x, *y), _ => (0.0, 0.0) },
        _ => (0.0, 0.0),
    };
    h.rad = match ev.feld("rad") { Some(Json::N(r)) if r.is_finite() => *r, _ => 0.0 };
    if let Some(Json::B(g)) = ev.feld("gefangen") { h.gefangen = *g; }
    // neue Spielfeldgröße (nur mit fuellen: ja; fehlt/ungültig → unverändert)
    if let (true, Some(Json::A(g))) = (h.fuellen, ev.feld("feld")) {
        let gut = |x: f64| zl::ist_ganz(x) && x >= 64.0 && x <= 4096.0;
        if let [Json::N(b), Json::N(ho)] = g.as_slice() {
            if gut(*b) && gut(*ho) && (*b != h.breite || *ho != h.hoehe) && hi(unsafe { k_welt_groesse(*b, *ho) }).is_some() { h.breite = *b; h.hoehe = *ho; }
        }
    }
}
/// nach einem Rückruf aus der Spielschleife (fn oder Kniff-Phase): Panik beendet sofort (kein schliesse, §18.2), ein
/// schliesse() wirkt jetzt. false = backe kehrt zurück (Signal oder Fenster zu; `erster` ist dann schon nein).
fn nach_rueckruf() -> bool {
    if z().sig == SIG_PANIK { welt().schliessen = false; }
    let h = welt();
    h.im_rueckruf = false;
    if h.schliessen {
        h.schliessen = false;
        schliesse_fenster();   // nur ein Host-Aufruf – ein schwebendes Signal bleibt
    }
    if sig() || !welt().offen { welt().erster = false; return false; }
    true
}
fn backe(fw: W, knoten: i32) {
    if fw != KARTON && !ist_funktion(fw) { wirf_ananas(K_TYP, "backe() braucht eine Funktion, z. B. () -> { … }."); return; }
    if !welt().offen { oeffne(); }
    if unsafe { herd_warte(core::ptr::null_mut(), -1) } <= 0 {   // ohne Renderer (wie K-063)
        crate::start::warnung("W0104", W0104, knoten);
        schliesse_fenster();
        return;
    }
    crate::muell::beginne();
    // `n` = Takte dieses Bildes, 0 = Ereignis ohne Bild
    while let Some(n) = ein_bild(fw, knoten) {
        if n == 0 { continue; }
        // Einzige Stelle, an der Programmwerte frei werden (K-218). Hier dürfen nur Zahlen und `fw` (von vor der Schleife) leben: siehe muell.rs
        crate::muell::vielleicht(welt().knoepfe == 0 && welt().tasten.is_empty(), n);
        // K-089: auch ein Spiel ohne eigene Prüfstellen bekommt die fangbare Kühlschrank-Ananas statt eines Traps
        crate::speicher_pruefen();
        if sig() { return; }
    }
}
/// Ein Ereignis der Spielschleife bis zum fertigen Bild → Zahl der Takte (0 = kein Takt-Ereignis), None = die Schleife endet. Eigene Funktion (nie eingebettet),
/// damit alles hier Angelegte vor dem Aufräumen weg ist.
#[inline(never)]
fn ein_bild(fw: W, knoten: i32) -> Option<u32> {
    let ev = match naechstes().and_then(|b| Json::lies(&b)) { Some(j) => j, None => { fenster_zu(); return None; } };
    let typ = match &ev { Json::O(_) => ev.text("typ"), _ => None };
    if !matches!(ev, Json::O(_) | Json::A(_)) { fenster_zu(); return None; }
    if typ.as_deref() == Some("geschlossen") { fenster_zu(); return None; }
    if typ.as_deref() != Some("takt") { return Some(0); }
    eingabe(&ev);
    let n = match ev.feld("anzahl") { Some(Json::N(a)) if zl::ist_ganz(*a) && *a >= 1.0 => if *a > 4.0 { 4 } else { *a as u32 }, _ => 1 };
    for i in 0..n {
        // Stammtisch (SPEC §19): Rückrufe vor fn dieses Takts
        if crate::stammtisch::da() {
            welt().im_rueckruf = true;
            crate::stammtisch::abholen(KARTON, knoten);
            if !nach_rueckruf() { return None; }
        }
        let h = welt();
        h.bildnummer += 1.0;
        h.erster = i == 0;
        // H-K12 (K-151): Eingabezustand an den Kern – je Takt vor fn() (UI-Bausteine, Blick.mausX)
        if hi(unsafe { k_eingabe(h.maus_x, h.maus_y, h.knoepfe as i32) }).is_none() { return None; }
        let h = welt();
        // K-087: jeder Takt beginnt mit frischem Schrittbudget (P0002 je Takt)
        unsafe { crate::pf::LIMIT_BASIS = z().schritte; }
        crate::pf::neu_grenze();
        if fw != KARTON {
            h.im_rueckruf = true;
            rufe(fw, &[], &[], knoten);
            if !nach_rueckruf() { return None; }   // schliesse() im Rückruf: Systeme und Bild entfallen
        }
        if hi(unsafe { k_takt() }).is_none() { welt().erster = false; return None; }
        // H-K13 (K-152): Kniff-Rückrufe nach Systemen und Nachlauf; gedrueckt/klick gelten wie in fn
        if unsafe { !KNIFF_AN.is_empty() } {
            welt().im_rueckruf = true;
            kniff_phase(knoten);
            if !nach_rueckruf() { return None; }   // schliesse() in einem Kniff: übrige Kniffe und Bild entfallen
        }
        // H-K14 (K-153): Spur.beimEnde nach den Kniffen (Spuren nach Nummer, die bis zu diesem Takt ausgelaufen sind)
        if crate::klang::hat_enden() {
            welt().im_rueckruf = true;
            crate::klang::ende_phase(knoten);
            if !nach_rueckruf() { return None; }
        }
        welt().erster = false;
    }
    if !bild() { return None; }
    crate::stammtisch::nach_bild();
    Some(n)
}
/// Programmende (wie K-061): offenes Fenster schließen (nicht bei Panik – der Aufrufer prüft das)
pub fn ende() { if unsafe { WELT.is_some() } { schliesse_fenster(); } }
/// Klang (K-153): Bildzeit samt Uhrzeit ohne Fenster nach dem Schließen (K-181) und Uhrstand bei „neu Herd“ (Sekunden), wenn es
/// einen Herd gibt (Zeitbasis der Spuren), sonst None
pub fn bildzeit() -> Option<(f64, f64)> {
    let w = unsafe { WELT.as_ref()? };
    let pause = match w.zu_seit { Some(s) => w.pause + (crate::klang::uhr() - s), None => w.pause };
    Some((w.bildnummer / 60.0 + pause, w.uhr_basis))
}
/// Klang: ist das Herd-Fenster offen? (dann warten Klang-Ereignisse auf das nächste Bild)
pub fn fenster_offen() -> bool { unsafe { WELT.as_ref().map(|w| w.offen).unwrap_or(false) } }
/// Klang: hat ein Rückruf schliesse() verlangt?
pub fn schliessen_angefordert() -> bool { unsafe { WELT.as_ref().map(|w| w.schliessen).unwrap_or(false) } }

// ---------------------------------------------------------------- Kniff (H-K13, K-152)
// Spiegel von site/js/pizza/herd/kniff.js – der Kern kennt keine Kniffe. Bitgleich, daher fest: Teile nach aufsteigender ID,
// je Teil Kniffe in Anhängereihenfolge, Schnappschuss zu Beginn der Phase (später angehängte laufen ab dem nächsten Takt),
// vor jedem Rückruf „hängt noch an diesem Teil“, dieselbe Folge von Kern-Aufrufen wie der Interpreter.
const TF_ENTFERNT: i32 = 14;
const TF_KINDER: i32 = 18;
const TF_RUHT: i32 = 19;

struct KniffZ { teil: u32, gestartet: bool }
/// Zustand je Kniff-Objekt (`Obj.kniff` = Index + 1)
static mut KNIFF_Z: Vec<KniffZ> = Vec::new();
/// Teil-ID (aufsteigend) → Kniffe in Anhängereihenfolge
static mut KNIFF_AN: Vec<(u32, Vec<W>)> = Vec::new();

pub fn ist_kniff(v: W) -> bool { art(v) == A_OBJ && ist_kniff_klasse(obj::<Obj>(v).klasse as i32) }
fn kz(o: W) -> Option<&'static mut KniffZ> {
    let i = obj::<Obj>(o).kniff;
    if i == 0 { None } else { unsafe { Some(&mut KNIFF_Z[i as usize - 1]) } }
}
fn kz_neu(o: W) -> &'static mut KniffZ {
    unsafe {
        if obj::<Obj>(o).kniff == 0 {
            KNIFF_Z.push(KniffZ { teil: 0, gestartet: false });
            obj::<Obj>(o).kniff = KNIFF_Z.len() as u32;
        }
        &mut KNIFF_Z[obj::<Obj>(o).kniff as usize - 1]
    }
}
fn kniff_teil(o: W) -> u32 { kz(o).map(|z| z.teil).unwrap_or(0) }
fn an_pos(id: u32) -> Result<usize, usize> { unsafe { KNIFF_AN.binary_search_by_key(&id, |x| x.0) } }
fn kniff_ids() -> Vec<u32> { unsafe { KNIFF_AN.iter().map(|x| x.0).collect() } }

/// eingebaute Methoden der Basisklasse Kniff (None = kein Kniff bzw. kein solcher Name): `teil()` → Teil oder karton, die
/// Rückrufe sind leer
pub fn kniff_methode(o: W, id: u32) -> Option<W> {
    if !kniff_name(id) || art(o) != A_OBJ || !ist_kniff_klasse(obj::<Obj>(o).klasse as i32) { return None; }
    if id != unsafe { KNIFF_N[KN_TEIL] } { return Some(KARTON); }
    if crate::kueche::nur_hauptkueche(T_HERD) { return Some(KARTON); }
    let t = kniff_teil(o);
    Some(if t == 0 { KARTON } else { teil_obj(t) })
}
/// teil.mit(kniff): Teil lebt (Kern-Text), Kniff hängt noch nirgends
fn kniff_mit(tid: u32, ko: W) -> W {
    if hf(unsafe { k_teil_hole(tid as i32, 12) }).is_none() { return KARTON; }
    let z = kz_neu(ko);
    if z.teil != 0 {
        let mut t = Tb::neu();
        t.s("Dieser Kniff hängt schon an Teil ").n(z.teil as f64).s(".");
        wirf_tb(K_LAUFZEIT, &t);
        return KARTON;
    }
    z.teil = tid;
    unsafe {
        match an_pos(tid) { Ok(i) => KNIFF_AN[i].1.push(ko), Err(i) => KNIFF_AN.insert(i, (tid, alloc::vec![ko])) }
    }
    ko
}
fn kniff_loese(ko: W, tid: u32) {
    if let Some(z) = kz(ko) { z.teil = 0; }
    unsafe {
        if let Ok(i) = an_pos(tid) {
            let l = &mut KNIFF_AN[i].1;
            if let Some(j) = l.iter().position(|&x| x == ko) { l.remove(j); }
            if l.is_empty() { KNIFF_AN.remove(i); }
        }
    }
}
/// teil.ohne(kniff) → der Kniff (danach beimEntfernen) oder karton, wenn er nicht an diesem Teil hängt
fn kniff_ohne(tid: u32, ko: W, knoten: i32) -> W {
    if hf(unsafe { k_teil_hole(tid as i32, 12) }).is_none() { return KARTON; }
    if kniff_teil(ko) != tid { return KARTON; }
    kniff_loese(ko, tid);
    kniff_rufe(ko, KN_ENTFERNEN, &[], knoten);
    if sig() { return KARTON; }
    ko
}
fn kniff_liste(tid: u32) -> W {
    if hf(unsafe { k_teil_hole(tid as i32, 12) }).is_none() { return KARTON; }
    match an_pos(tid) { Ok(i) => blech(unsafe { KNIFF_AN[i].1.clone() }), Err(_) => blech(Vec::new()) }
}
/// teil.entferne(): erst der Kern (samt Kindern), dann lösen sich alle Kniffe der entfernten Teile (nach ID, je Teil in
/// Anhängereihenfolge) und bekommen danach beimEntfernen() – ohne Kinder wird nur das Teil selbst geprüft
fn kniff_entferne(tid: i32, knoten: i32) {
    if unsafe { KNIFF_AN.is_empty() } { hi(unsafe { k_teil_entferne(tid) }); return; }
    let weg = match hf(unsafe { k_teil_hole(tid, TF_ENTFERNT) }) { Some(x) => x, None => return };
    let kinder = if weg == 0.0 { match hf(unsafe { k_teil_hole(tid, TF_KINDER) }) { Some(x) => x, None => return } } else { 0.0 };
    if hi(unsafe { k_teil_entferne(tid) }).is_none() { return; }
    let mut ids: Vec<u32> = Vec::new();
    if kinder == 0.0 {
        if an_pos(tid as u32).is_ok() { ids.push(tid as u32); }
    } else {
        for id in kniff_ids() {
            match hf(unsafe { k_teil_hole(id as i32, TF_ENTFERNT) }) { Some(x) => if x != 0.0 { ids.push(id); }, None => return }
        }
    }
    let mut liste: Vec<W> = Vec::new();
    for id in ids {
        if let Ok(i) = an_pos(id) {
            let (_, l) = unsafe { KNIFF_AN.remove(i) };
            for &ko in l.iter() { if let Some(z) = kz(ko) { z.teil = 0; } liste.push(ko); }
        }
    }
    // eine Ananas hält die übrigen nicht auf (sie hängen schon nirgends mehr, ihr Aufräumen käme nie): die erste fliegt am Ende.
    // Panik, Schrittlimit und Budget brechen sofort ab
    let mut wurf: Option<(W, i32)> = None;
    for ko in liste {
        kniff_rufe(ko, KN_ENTFERNEN, &[], knoten);
        if sig() {
            unsafe {
                if z().sig != crate::ops::SIG_ANANAS { return; }
                if wurf.is_none() { wurf = Some((crate::ops::WURF_OBJ, crate::ops::WURF_POS)); }
                z().sig = 0;
            }
        }
    }
    if let Some((o, pos)) = wurf { crate::ops::wirf_obj(o, pos); }
}
/// überschriebener Rückruf? (die Basisklasse Kniff hat keine Methoden-Deklarationen – ihre Rückrufe sind leer)
fn kniff_hat(ko: W, n: usize) -> bool { finde_methode_liste(obj::<Obj>(ko).klasse as i32, unsafe { KNIFF_N[n] }).is_some() }
fn kniff_rufe(ko: W, n: usize, args: &[W], knoten: i32) {
    if let Some(m) = finde_methode(obj::<Obj>(ko).klasse as i32, unsafe { KNIFF_N[n] }, args.len(), -1) {
        rufe_decl(m, ko, args, &[], knoten, 0);
    }
}
fn feld_von(art: Option<u32>, name: &[u8]) -> Option<&'static HFeld> {
    art.and_then(|a| art_von(a).felder.iter().find(|f| bytes(f.name) == name))
}
/// nach einem Rückruf der Phase abbrechen? (Ananas/Panik/Budget oder herd.schliesse())
fn kniff_halt() -> bool { sig() || welt().schliessen }
/// Kniff-Phase je Takt (nach Systemen und Nachlauf, SPEC §18.2): Teile nach ID (ruhende ausgelassen, Stand zu Beginn), je
/// Kniff: start() einmal, beimBetreten/beimVerlassen je Eintrag aus Fuehler.betreten/verlassen, beimKlick bei
/// Taster.geklickt, takt()
fn kniff_phase(knoten: i32) {
    let mut plan: Vec<(u32, Vec<W>)> = Vec::new();
    for id in kniff_ids() {
        match hf(unsafe { k_teil_hole(id as i32, TF_RUHT) }) { Some(r) => if r != 0.0 { continue; }, None => return }
        if let Ok(i) = an_pos(id) { plan.push((id, unsafe { KNIFF_AN[i].1.clone() })); }
    }
    let (fu, ta) = (art_nach_name(b"Fuehler"), art_nach_name(b"Taster"));
    let (f_betreten, f_verlassen, f_geklickt) = (feld_von(fu, b"betreten"), feld_von(fu, b"verlassen"), feld_von(ta, b"geklickt"));
    for (id, liste) in plan.iter() {
        let id = *id;
        for &kn in liste.iter() {
            if kniff_teil(kn) != id { continue; }
            if let Some(z) = kz(kn) {
                if !z.gestartet {
                    z.gestartet = true;
                    kniff_rufe(kn, KN_START, &[], knoten);
                    if kniff_halt() { return; }
                }
            }
            for &(n, f) in [(KN_BETRETEN, f_betreten), (KN_VERLASSEN, f_verlassen)].iter() {
                let f = match f { Some(f) => f, None => continue };
                if kniff_teil(kn) != id || !kniff_hat(kn, n) { continue; }
                let fh = match hi(unsafe { k_komp_von(id as i32, art_von(fu.unwrap()).nummer as i32) }) { Some(h) => h as u32, None => return };
                if fh == 0 { continue; }
                // wie hole() (Teil-Liste), aber ohne je Takt ein Blech für das Programm anzulegen
                let andere = match lies_liste(|p, kap| unsafe { k_hole_liste(fh as i32, f.nummer as i32, p, kap) }) { Some(l) => l, None => { fehler(); return; } };
                for &anderes in andere.iter() {
                    if kniff_teil(kn) != id { break; }
                    // ein früherer Rückruf hat das Teil inzwischen entfernt: es fällt aus der Liste
                    match hf(unsafe { k_teil_hole(anderes as i32, TF_ENTFERNT) }) { Some(x) => if x != 0.0 { continue; }, None => return }
                    kniff_rufe(kn, n, &[teil_obj(anderes)], knoten);
                    if kniff_halt() { return; }
                }
            }
            if kniff_teil(kn) == id && f_geklickt.is_some() && kniff_hat(kn, KN_KLICK) {
                let th = match hi(unsafe { k_komp_von(id as i32, art_von(ta.unwrap()).nummer as i32) }) { Some(h) => h as u32, None => return };
                if th != 0 {
                    let g = hole(th, f_geklickt.unwrap());
                    if sig() { return; }
                    if g == JA {
                        kniff_rufe(kn, KN_KLICK, &[], knoten);
                        if kniff_halt() { return; }
                    }
                }
            }
            if kniff_teil(kn) == id && kniff_hat(kn, KN_TAKT) {
                kniff_rufe(kn, KN_TAKT, &[], knoten);
                if kniff_halt() { return; }
            }
        }
    }
}

// ---------------------------------------------------------------- JSON (Schema und takt-Ereignisse)
pub enum Json { N(f64), S(String), B(bool), Null, A(Vec<Json>), O(Vec<(String, Json)>) }
impl Json {
    pub fn lies(b: &[u8]) -> Option<Json> {
        let mut i = 0;
        let j = wert(b, &mut i)?;
        leer_weg(b, &mut i);
        if i == b.len() { Some(j) } else { None }
    }
    pub fn feld(&self, k: &str) -> Option<&Json> { if let Json::O(v) = self { v.iter().rev().find(|x| x.0 == k).map(|x| &x.1) } else { None } }
    fn text(&self, k: &str) -> Option<String> { if let Some(Json::S(s)) = self.feld(k) { Some(s.clone()) } else { None } }
    fn zahl(&self, k: &str) -> Option<f64> { if let Some(Json::N(x)) = self.feld(k) { Some(*x) } else { None } }
}
fn leer_weg(b: &[u8], i: &mut usize) { while *i < b.len() && matches!(b[*i], b' ' | b'\t' | b'\n' | b'\r') { *i += 1; } }
fn wert(b: &[u8], i: &mut usize) -> Option<Json> {
    leer_weg(b, i);
    let c = *b.get(*i)?;
    match c {
        b'{' => {
            *i += 1;
            let mut v = Vec::new();
            leer_weg(b, i);
            if b.get(*i) == Some(&b'}') { *i += 1; return Some(Json::O(v)); }
            loop {
                leer_weg(b, i);
                let k = match wert(b, i)? { Json::S(s) => s, _ => return None };
                leer_weg(b, i);
                if b.get(*i) != Some(&b':') { return None; }
                *i += 1;
                let w = wert(b, i)?;
                v.push((k, w));
                leer_weg(b, i);
                match b.get(*i) { Some(b',') => { *i += 1; } Some(b'}') => { *i += 1; return Some(Json::O(v)); } _ => return None }
            }
        }
        b'[' => {
            *i += 1;
            let mut v = Vec::new();
            leer_weg(b, i);
            if b.get(*i) == Some(&b']') { *i += 1; return Some(Json::A(v)); }
            loop {
                v.push(wert(b, i)?);
                leer_weg(b, i);
                match b.get(*i) { Some(b',') => { *i += 1; } Some(b']') => { *i += 1; return Some(Json::A(v)); } _ => return None }
            }
        }
        b'"' => {
            *i += 1;
            let mut s: Vec<u8> = Vec::new();
            loop {
                let c = *b.get(*i)?;
                *i += 1;
                match c {
                    b'"' => return String::from_utf8(s).ok().map(Json::S),
                    b'\\' => {
                        let e = *b.get(*i)?;
                        *i += 1;
                        match e {
                            b'"' => s.push(b'"'), b'\\' => s.push(b'\\'), b'/' => s.push(b'/'), b'b' => s.push(8), b'f' => s.push(12),
                            b'n' => s.push(b'\n'), b'r' => s.push(b'\r'), b't' => s.push(b'\t'),
                            b'u' => {
                                let mut cp = hex4(b, i)?;
                                if (0xD800..0xDC00).contains(&cp) && b.get(*i) == Some(&b'\\') && b.get(*i + 1) == Some(&b'u') {
                                    let save = *i;
                                    *i += 2;
                                    let lo = hex4(b, i)?;
                                    if (0xDC00..0xE000).contains(&lo) { cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00); } else { *i = save; }
                                }
                                let ch = char::from_u32(cp).unwrap_or('\u{FFFD}');
                                let mut buf = [0u8; 4];
                                s.extend_from_slice(ch.encode_utf8(&mut buf).as_bytes());
                            }
                            _ => return None,
                        }
                    }
                    _ => s.push(c),
                }
            }
        }
        b't' => { if b[*i..].starts_with(b"true") { *i += 4; Some(Json::B(true)) } else { None } }
        b'f' => { if b[*i..].starts_with(b"false") { *i += 5; Some(Json::B(false)) } else { None } }
        b'n' => { if b[*i..].starts_with(b"null") { *i += 4; Some(Json::Null) } else { None } }
        _ => {
            let a0 = *i;
            while *i < b.len() && matches!(b[*i], b'-' | b'+' | b'.' | b'e' | b'E' | b'0'..=b'9') { *i += 1; }
            if a0 == *i { return None; }
            let t = core::str::from_utf8(&b[a0..*i]).ok()?;
            t.parse::<f64>().ok().map(Json::N)
        }
    }
}
fn hex4(b: &[u8], i: &mut usize) -> Option<u32> {
    let mut v = 0u32;
    for _ in 0..4 {
        let c = *b.get(*i)?;
        *i += 1;
        v = v * 16 + match c { b'0'..=b'9' => (c - b'0') as u32, b'a'..=b'f' => (c - b'a' + 10) as u32, b'A'..=b'F' => (c - b'A' + 10) as u32, _ => return None };
    }
    Some(v)
}
