//! Theke: Brücke zwischen Programm und Theke-Seite (dieselbe wie im Fenster der EXE, `site/js/theke/`) in der WebView.
//!
//! **Programm → Seite:** Die Nachrichten warten hier. [`art::THEKE`] sagt der Ansicht nur, dass es etwas gibt; sie holt das nächste
//! Stück JavaScript ([`Theke::hole`]) und erst nach dessen Quittung das übernächste. So bleibt die Reihenfolge, die WebView
//! bekommt nie mehr als ein Stück auf einmal, und was sich inzwischen ansammelt, geht gemeinsam hinüber.
//! - Ein Stück fasst höchstens etwa [`STUECK`] Zeichen; eine längere Nachricht kommt in Teilen und wird in der Seite zusammengesetzt.
//! - Was eine neuere Nachricht vollständig ersetzt (`baum` alles davor, `fenster` den Titel davor), entfällt.
//! - Zeigt das Programm schneller, als die Seite zeichnet, wartet es ab [`VOLL`] Bytes in `ui_senden`, bis wieder Platz ist.
//!
//! **Seite → Programm:** `window.ipc.postMessage(json)` → [`Theke::von_seite`]. Ist das Fenster zu, zählt kein Ereignis mehr.
//!
//! **Zurück** heißt `geschlossen`. Meldet der Host mit [`WARTE`], dass `bediene()` wartet (K-182, wie `host/src/theke.rs`), halten sich
//! die Ereignisse in der Seite auf: Dann reiht sie auch das Schließen hinter die wartenden ein, und bis das Programm es abgeholt hat,
//! gelten seine Nachrichten dem alten Fenster. Ohne diese Meldung geht `geschlossen` sofort ans Programm.
//!
//! Anzeige in `Theke.java`; die WebView gehört dort dem Prozess, nicht der Activity, deshalb überlebt der Zustand der Seite eine
//! neue Activity. Das Programm startet erst, wenn die WebView da ist ([`Theke::warte_auf_seite`]).

use std::collections::VecDeque;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use pizzahost::herd_fenster::{json_feld_text, GESCHLOSSEN};
use pizzahost::laufen::WARTE;

use crate::lauf::{Ansicht, Lauf};
use crate::post::{art, Post};
use crate::sperre;

/// Der Prozess der WebView ist abgestürzt.
pub const VERLOREN: &str = "Das Theke-Fenster ist abgestürzt (Android System WebView). Bitte die App neu starten.";
/// Android hat den Prozess der WebView beendet.
pub const BEENDET: &str = "Android hat das Theke-Fenster beendet, weil der Arbeitsspeicher knapp wurde. Bitte die App neu starten.";
/// Es gibt keine nutzbare WebView (deaktiviert, wird gerade aktualisiert, fehlt) – wie `anzeige::WEBVIEW2_FEHLT` (K-096).
pub const FEHLT: &str = "Dieses Programm braucht „Android System WebView“ für sein Theke-Fenster. Bitte im Play Store installieren bzw. in den Einstellungen aktivieren.";

/// So viele Zeichen JavaScript bekommt die WebView höchstens auf einmal (ein Zeichen kann als Escape sechs belegen). Der Java-Speicher
/// einer App ist auf kleinen Geräten knapp, und ein Text liegt auf dem Weg mehrfach darin.
const STUECK: usize = 128 * 1024;
/// Ab so vielen wartenden Bytes wartet das Programm, bis die Seite nachkommt.
const VOLL: usize = 4 * 1024 * 1024;

/// Brücken-Nachricht an die Seite: der Nutzer hat das Fenster geschlossen (K-182).
const X_GEDRUECKT: &str = "{\"op\":\"geschlossen\"}";
/// Brücken-Nachricht: Zurück-Taste für ein Programm mit `theke.beiZurueck` (K-186); die Seite reiht `{"typ":"zurueck"}` ein.
const ZURUECK: &str = "{\"op\":\"zurueck\"}";
/// So lange darf die Seite nach dem Schließen brauchen, bis sie dem wartenden Programm antwortet.
const FRIST: Duration = Duration::from_secs(2);

#[derive(Clone, Copy, Default, PartialEq, Eq)]
enum Seite {
    /// noch nicht angelegt
    #[default]
    Keine,
    /// angelegt, lädt noch
    Da,
    /// hat `bereit` gemeldet
    Bereit,
    /// abgestürzt oder gar nicht erst entstanden
    Weg,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Op {
    Fenster,
    Baum,
    Schliesse,
    /// [`WARTE`], [`X_GEDRUECKT`], [`ZURUECK`]: gehört nicht zum Inhalt, nichts ersetzt es
    Bruecke,
    Sonst,
}

#[derive(Default)]
struct Innen {
    an: Option<Sender<String>>,
    seite: Seite,
    /// Nachrichten an die Seite; von der vordersten sind die ersten `gesendet` Bytes schon drüben
    wartend: VecDeque<(Op, String)>,
    gesendet: usize,
    bytes: usize,
    /// die Ansicht weiß, dass es etwas gibt, und holt weiter, bis nichts mehr da ist
    gemeldet: bool,
    /// das Programm hat ein Fenster offen
    offen: bool,
    /// der Host meldet, wann das Programm wartet ([`WARTE`])
    mit_warte: bool,
    /// das Programm wartet, noch kein Ereignis geliefert
    wartet: bool,
    /// das Programm will die Zurück-Taste (`"zurueck":true` im letzten `fenster`)
    zurueck: bool,
    /// eine Zurück-Taste ist unterwegs, das Programm noch nicht damit fertig; `true`: es hat sie schon bekommen
    zurueck_seit: Option<(Instant, bool)>,
    /// der Nutzer hat geschlossen, das Programm hat es noch nicht abgeholt
    x_offen: bool,
    /// `geschlossen` ging nach [`FRIST`] an der Seite vorbei; meldet sie es doch noch, zählt es nicht ein zweites Mal
    ueberholt: bool,
    /// Die Seite ging verloren, als kein Fenster offen war: erst das nächste `zeige` scheitert, mit dieser Meldung
    verlust: Option<&'static str>,
}

impl Innen {
    fn dazu(&mut self, op: Op, m: String) {
        // Die Seite baut bei `baum` und `schliesse` alles neu, `fenster` nennt immer alles. Angefangenes bleibt.
        let ab = (self.gesendet > 0) as usize;
        let mut i = 0;
        let bytes = &mut self.bytes;
        self.wartend.retain(|(alt, t)| {
            let ersetzt = i >= ab
                && match op {
                    Op::Baum | Op::Schliesse => !matches!(alt, Op::Fenster | Op::Bruecke),
                    Op::Fenster => *alt == Op::Fenster,
                    Op::Bruecke | Op::Sonst => false,
                };
            i += 1;
            *bytes -= if ersetzt { t.len() } else { 0 };
            !ersetzt
        });
        self.bytes += m.len();
        self.wartend.push_back((op, m));
    }

    /// `geschlossen` ans Programm, an der Seite vorbei
    fn geschlossen(&mut self) -> bool {
        (self.wartet, self.x_offen) = (false, false);
        self.an.as_ref().is_some_and(|a| a.send(GESCHLOSSEN.to_string()).is_ok())
    }
}

pub struct Theke {
    innen: Mutex<Innen>,
    /// Platz in der Schlange, Seite da oder weg, Fenster zu
    bewegt: Condvar,
    post: Arc<Post>,
}

/// `op` einer Protokoll-Nachricht (THEKE.md §3). Nur bis dorthin gelesen: Es steht vorn, ein Baum kann groß und tief sein.
fn operation(m: &str) -> Op {
    /// Text in Anführungszeichen am Anfang von `s` (roh) und der Rest dahinter
    fn text(s: &str) -> Option<(&str, &str)> {
        let s = s.strip_prefix('"')?;
        let mut esc = false;
        let ende = s.bytes().position(|b| {
            let da = b == b'"' && !esc;
            esc = b == b'\\' && !esc;
            da
        })?;
        Some((&s[..ende], &s[ende + 1..]))
    }
    let mut tiefe = 0;
    let mut rest = m;
    while let Some(c) = rest.bytes().next() {
        if c == b'"' {
            let Some((name, danach)) = text(rest) else { break };
            rest = danach;
            if tiefe == 1 && name == "op" {
                if let Some(wert) = danach.trim_start().strip_prefix(':') {
                    return match text(wert.trim_start()) {
                        Some(("fenster", _)) => Op::Fenster,
                        Some(("baum", _)) => Op::Baum,
                        Some(("schliesse", _)) => Op::Schliesse,
                        _ => Op::Sonst,
                    };
                }
            }
            continue;
        }
        match c {
            b'{' | b'[' => tiefe += 1,
            b'}' | b']' => tiefe -= 1,
            _ => {}
        }
        rest = &rest[rest.chars().next().map_or(1, char::len_utf8)..];
    }
    Op::Sonst
}

/// Inhalt eines JavaScript-Texts in Anführungszeichen. U+2028/2029 beenden vor ES2019 (WebView vor Chrome 66) eine Zeile.
fn js_text(ziel: &mut String, c: char) {
    match c {
        '"' => ziel.push_str("\\\""),
        '\\' => ziel.push_str("\\\\"),
        '\u{2028}' => ziel.push_str("\\u2028"),
        '\u{2029}' => ziel.push_str("\\u2029"),
        c if (c as u32) < 0x20 => ziel.push_str(&format!("\\u{:04x}", c as u32)),
        c => ziel.push(c),
    }
}

impl Theke {
    pub fn neu(post: Arc<Post>) -> Theke {
        Theke { innen: Mutex::default(), bewegt: Condvar::new(), post }
    }

    fn warte<'a>(&self, i: MutexGuard<'a, Innen>, solange: impl Fn(&Innen) -> bool) -> MutexGuard<'a, Innen> {
        self.bewegt.wait_while(i, |i| solange(i)).unwrap_or_else(|e| e.into_inner())
    }

    // ------------------------------------------------------------ vom Programm (Programm-Faden)

    /// Ereignisse der Seite für `ui_warte`.
    pub fn quelle(&self) -> Receiver<String> {
        let (tx, rx) = mpsc::channel();
        sperre(&self.innen).an = Some(tx);
        rx
    }

    /// Wartet, bis die Ansicht ihre WebView angelegt hat. `false`: es gibt keine, das Programm darf nicht starten (K-096).
    pub fn warte_auf_seite(&self) -> bool {
        self.warte(sperre(&self.innen), |i| i.seite == Seite::Keine).seite != Seite::Weg
    }

    /// `ui_senden`
    pub fn nachricht(&self, lauf: &Lauf, m: String) {
        if m == WARTE {
            return self.programm_wartet();
        }
        let op = operation(&m);
        {
            let mut i = sperre(&self.innen);
            if i.seite == Seite::Weg {
                let verlust = i.verlust.take_if(|_| op == Op::Baum);
                drop(i);
                if let Some(meldung) = verlust {
                    lauf.abbruch(meldung);
                    sperre(&self.innen).geschlossen();
                }
                return;
            }
            // gilt noch dem alten Fenster (langsamer Rückruf)
            if i.x_offen {
                return;
            }
            match op {
                Op::Baum => i.offen = true,
                // `fenster` ist flach, in Texten sind Anführungszeichen maskiert
                Op::Fenster => i.zurueck = m.contains("\"zurueck\":true"),
                // die Seite erfährt es erst, wenn man sie nicht mehr sieht (`verdeckt`)
                Op::Schliesse => i.offen = false,
                // in der geschlossenen Theke gibt es nichts zu ändern
                Op::Sonst if !i.offen => return,
                _ => {}
            }
            if op != Op::Schliesse {
                i.dazu(op, m);
                self.melde(&mut i);
            }
        }
        if matches!(op, Op::Baum | Op::Schliesse) {
            lauf.fenster_nach(Ansicht::Theke, op == Op::Baum, || sperre(&self.innen).offen);
        }
        drop(self.warte(sperre(&self.innen), |i| i.bytes > VOLL && i.offen && i.seite != Seite::Weg));
    }

    /// [`WARTE`]: kehrt zurück, sobald ein Ereignis da ist – das Programm liest gleich danach. Schweigt die Seite nach dem Schließen
    /// (hängt), beendet [`FRIST`] das Warten.
    fn programm_wartet(&self) {
        let mut i = sperre(&self.innen);
        i.mit_warte = true;
        i.zurueck_seit.take_if(|(_, da)| *da);
        if i.seite == Seite::Weg {
            return;
        }
        i.wartet = true;
        i.dazu(Op::Bruecke, WARTE.into());
        self.melde(&mut i);
        let mut bis = None;
        while i.wartet {
            if !i.x_offen {
                i = self.bewegt.wait(i).unwrap_or_else(|e| e.into_inner());
                continue;
            }
            let rest = bis.get_or_insert_with(|| Instant::now() + FRIST).saturating_duration_since(Instant::now());
            // Lädt die Seite noch, kann kein Ereignis davor warten
            if rest.is_zero() || i.seite != Seite::Bereit {
                i.ueberholt = true;
                i.geschlossen();
            } else {
                i = self.bewegt.wait_timeout(i, rest).unwrap_or_else(|e| e.into_inner()).0;
            }
        }
    }

    /// Das Programm ist zu Ende (vielleicht ohne `schliesse`): Die Seite braucht ihren Baum nicht mehr.
    pub fn ende(&self) {
        let mut i = sperre(&self.innen);
        (i.offen, i.x_offen, i.an) = (false, false, None);
    }

    fn melde(&self, i: &mut Innen) {
        if i.seite == Seite::Bereit && !i.wartend.is_empty() && !std::mem::replace(&mut i.gemeldet, true) {
            self.post.sende_stand(art::THEKE, 0, "");
        }
    }

    // ------------------------------------------------------------ von der Seite (Faden der WebView)

    /// `window.ipc.postMessage` der Seite. `bereit` geht nicht ans Programm.
    pub fn von_seite(&self, json: &str) {
        // Klick auf einen Verweis: eine Bitte an die Hülle, kein Ereignis (K-184). `fenster.js` schreibt genau so
        if json.starts_with("{\"typ\":\"oeffne\",") {
            if let Some(url) = json_feld_text(json, "url").filter(|u| pizzahost::verweis::adresse_ok(u)) {
                self.post.sende(art::OEFFNE, 0, url);
            }
            return;
        }
        let typ = (json.len() < 64).then(|| json_feld_text(json, "typ")).flatten().unwrap_or_default();
        let mut i = sperre(&self.innen);
        if typ == "bereit" {
            if i.seite != Seite::Weg {
                i.seite = Seite::Bereit;
                self.melde(&mut i);
            }
        } else if typ == "geschlossen" {
            if std::mem::take(&mut i.ueberholt) {
                // die Meldung kann das Warten verbraucht haben, das inzwischen einem neuen Fenster gilt
                if i.wartet {
                    i.dazu(Op::Bruecke, WARTE.into());
                    self.melde(&mut i);
                }
            } else if i.x_offen {
                i.geschlossen();
                self.bewegt.notify_all();
            }
        } else if let (true, Some(an)) = (i.offen || i.x_offen, &i.an) {
            let _ = an.send(json.to_string());
            if typ == "zurueck" {
                i.zurueck_seit = i.zurueck_seit.map(|(seit, _)| (seit, true));
            }
            i.wartet = false;
            self.bewegt.notify_all();
        }
    }

    // ------------------------------------------------------------ von der Ansicht (UI-Faden)

    /// Die Ansicht hat eine WebView (auch: eine neue Activity hat sie übernommen).
    pub fn verbinde(&self) {
        let mut i = sperre(&self.innen);
        if i.seite == Seite::Keine {
            i.seite = Seite::Da;
            self.bewegt.notify_all();
        }
        // die Meldung kann verfallen sein, solange es keine Ansicht gab
        i.gemeldet = false;
        self.melde(&mut i);
    }

    /// Nächstes Stück JavaScript für die Seite; `None`: nichts da (oder die Seite lädt noch).
    pub fn hole(&self) -> Option<String> {
        let mut i = sperre(&self.innen);
        if i.seite != Seite::Bereit {
            return None;
        }
        i.gemeldet = !i.wartend.is_empty();
        let mut js = String::new();
        while js.len() < STUECK {
            let ab = i.gesendet;
            let Some((_, m)) = i.wartend.front() else { break };
            js.push_str(if ab == 0 { "pizzaThekeEmpfange(\"" } else { "pizzaTeil+=\"" });
            let vorn = js.len();
            let mut bis = m.len();
            for (n, c) in m[ab..].char_indices() {
                if js.len() >= STUECK {
                    bis = ab + n;
                    break;
                }
                js_text(&mut js, c);
            }
            if bis < m.len() {
                if ab == 0 {
                    js.replace_range(vorn - "pizzaThekeEmpfange(\"".len()..vorn, "var pizzaTeil=\"");
                }
                js.push_str("\";");
                i.gesendet = bis;
                break;
            }
            js.push_str(if ab == 0 { "\");" } else { "\";pizzaThekeEmpfange(pizzaTeil);pizzaTeil=\"\";" });
            i.gesendet = 0;
            let (_, m) = i.wartend.pop_front().unwrap_or((Op::Sonst, String::new()));
            i.bytes -= m.len();
        }
        self.bewegt.notify_all();
        // Rückgabewert der Auswertung klein halten
        (!js.is_empty()).then(|| js + "0")
    }

    /// Die Ansicht ist nicht mehr zu sehen: Ist das Fenster zu, räumt die Seite jetzt auf (Takte, Baum). Vorher sähe man sie dabei.
    pub fn verdeckt(&self) {
        let mut i = sperre(&self.innen);
        // nach dem Schließen durch den Nutzer räumt die Seite selbst auf
        if !i.offen && !i.x_offen && i.seite != Seite::Weg {
            i.dazu(Op::Schliesse, "{\"v\":1,\"op\":\"schliesse\"}".into());
            self.melde(&mut i);
        }
    }

    /// Zurück-Taste. Will das Programm sie haben (K-186), entscheidet es selbst; sonst – oder wenn es auf die vorige seit [`FRIST`]
    /// nicht reagiert hat – ist das Fenster geschlossen. `false`: es war keines offen.
    pub fn schliessen(&self, lauf: &Lauf) -> bool {
        {
            let mut i = sperre(&self.innen);
            if i.offen && i.zurueck && i.mit_warte && i.seite == Seite::Bereit && !i.zurueck_seit.is_some_and(|(t, _)| t.elapsed() > FRIST) {
                i.zurueck_seit.get_or_insert_with(|| (Instant::now(), false));
                i.dazu(Op::Bruecke, ZURUECK.into());
                self.melde(&mut i);
                return true;
            }
            i.zurueck_seit = None;
            if !std::mem::take(&mut i.offen) {
                return false;
            }
            if i.mit_warte && i.an.is_some() {
                i.x_offen = true;
                i.dazu(Op::Bruecke, X_GEDRUECKT.into());
                self.melde(&mut i);
            } else if !i.geschlossen() {
                return false;
            }
            self.bewegt.notify_all();
        }
        lauf.fenster_nach(Ansicht::Theke, true, || sperre(&self.innen).offen);
        true
    }

    /// Die Seite ist weg oder kam nie: Das Programm kann nicht weiter und läuft aus. Ist gerade kein Fenster offen (schon geschlossen,
    /// Programm zu Ende), stört es niemanden, bis das Programm wieder eines zeigen will.
    pub fn verloren(&self, lauf: &Lauf, meldung: &'static str) {
        let mut i = sperre(&self.innen);
        let gebraucht = i.seite == Seite::Keine || i.offen;
        if gebraucht {
            // erst die Meldung, dann das Programm wecken; Sperren nie in dieser Reihenfolge halten (README „Fäden“)
            drop(i);
            lauf.abbruch(meldung);
            i = sperre(&self.innen);
        } else {
            i.verlust = Some(meldung);
        }
        i.seite = Seite::Weg;
        i.wartend = VecDeque::new();
        (i.gesendet, i.bytes) = (0, 0);
        if std::mem::take(&mut i.offen) || i.x_offen {
            i.geschlossen();
        }
        self.bewegt.notify_all();
    }
}

#[cfg(target_os = "android")]
mod eingang {
    //! JNI-Eingänge von `Theke.java`.
    use jni_sys::{jboolean, jclass, jint, jstring, JNIEnv};

    use crate::jni::{grenze, merke_text, rust_text};
    use crate::lauf::lauf;

    /// `static native void verbinde()` (UI-Faden)
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Theke_verbinde(_env: *mut JNIEnv, _k: jclass) {
        grenze(|| {
            if let Some(l) = lauf() {
                l.theke.verbinde();
            }
        })
    }

    /// `static native boolean hole()` (UI-Faden): JavaScript mit `Kern.text()`; `false` = nichts da
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Theke_hole(_env: *mut JNIEnv, _k: jclass) -> jboolean {
        grenze(|| match lauf().and_then(|l| l.theke.hole()) {
            Some(js) => {
                merke_text(js);
                true
            }
            None => false,
        })
    }

    /// `static native void vonSeite(String json)` (Faden der WebView)
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Theke_vonSeite(env: *mut JNIEnv, _k: jclass, json: jstring) {
        grenze(|| {
            if let Some(l) = lauf() {
                l.theke.von_seite(&rust_text(env, json));
            }
        })
    }

    /// `static native void verloren(int grund)` (UI-Faden): 0 = gibt es nicht, 1 = abgestürzt, 2 = von Android beendet
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Theke_verloren(_env: *mut JNIEnv, _k: jclass, grund: jint) {
        grenze(|| {
            if let Some(l) = lauf() {
                l.theke.verloren(l, [super::FEHLT, super::VERLOREN, super::BEENDET][grund.clamp(0, 2) as usize]);
            }
        })
    }

    /// `static native void verdeckt()` (UI-Faden)
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Theke_verdeckt(_env: *mut JNIEnv, _k: jclass) {
        grenze(|| {
            if let Some(l) = lauf() {
                l.theke.verdeckt();
            }
        })
    }

    /// `static native boolean schliessen()` (UI-Faden)
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Theke_schliessen(_env: *mut JNIEnv, _k: jclass) -> jboolean {
        grenze(|| lauf().is_some_and(|l| l.theke.schliessen(l)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    const BAUM: &str = "{\"v\":1,\"op\":\"baum\",\"wurzel\":{}}";

    fn neu() -> Arc<Lauf> {
        Lauf::neu(Post::neu(Box::new(|| {})))
    }
    /// Lauf mit geladener Seite und offenem Fenster, alles schon drüben
    fn offen() -> (Arc<Lauf>, Receiver<String>) {
        let l = neu();
        let von = l.theke.quelle();
        l.theke.verbinde();
        l.theke.von_seite("{\"typ\":\"bereit\"}");
        l.theke.nachricht(&l, BAUM.into());
        drueben(&l);
        while l.post.nimm().is_some() {}
        (l, von)
    }
    /// Spielt die Seite: liest die Stücke wie JavaScript und liefert, was bei `pizzaThekeEmpfange` ankommt.
    fn drueben(l: &Lauf) -> Vec<String> {
        let (mut an, mut teil) = (vec![], String::new());
        while let Some(js) = l.theke.hole() {
            assert!(js.len() <= STUECK + 200, "{}", js.len());
            let mut rest = js.strip_suffix('0').unwrap();
            while !rest.is_empty() {
                if let Some(r) = rest.strip_prefix("pizzaThekeEmpfange(pizzaTeil);pizzaTeil=\"\";") {
                    an.push(std::mem::take(&mut teil));
                    rest = r;
                    continue;
                }
                let (was, r) = rest.split_once('"').unwrap();
                let mut text = String::new();
                let mut z = r.chars();
                loop {
                    match z.next().unwrap() {
                        '"' => break,
                        '\\' => match z.next().unwrap() {
                            'u' => {
                                let hex: String = z.by_ref().take(4).collect();
                                text.push(char::from_u32(u32::from_str_radix(&hex, 16).unwrap()).unwrap());
                            }
                            c => text.push(c),
                        },
                        c => {
                            assert!(!matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}'), "Zeilenende im JS-Text");
                            text.push(c)
                        }
                    }
                }
                rest = z.as_str();
                match was {
                    "pizzaThekeEmpfange(" => {
                        an.push(text);
                        rest = rest.strip_prefix(");").unwrap();
                    }
                    "var pizzaTeil=" => {
                        teil = text;
                        rest = rest.strip_prefix(';').unwrap();
                    }
                    "pizzaTeil+=" => {
                        teil += &text;
                        rest = rest.strip_prefix(';').unwrap();
                    }
                    w => panic!("{}", w),
                }
            }
        }
        an
    }

    /// K-186: Will das Programm die Zurück-Taste, bleibt das Fenster offen und die Seite bekommt sie; sonst schließt sie.
    #[test]
    fn zurueck_gehoert_dem_programm() {
        let fenster = |z: bool| format!("{{\"v\":1,\"op\":\"fenster\",\"titel\":\"\\\"zurueck\\\":true\"{}}}", if z { ",\"zurueck\":true" } else { "" });
        let (l, von) = offen();
        l.theke.innen.lock().unwrap().mit_warte = true;
        l.theke.nachricht(&l, fenster(true));
        assert!(l.theke.schliessen(&l) && l.theke.schliessen(&l));
        // ein neuer Baum verwirft sie nicht, und beide kommen an
        l.theke.nachricht(&l, BAUM.into());
        assert_eq!(drueben(&l), [fenster(true), ZURUECK.into(), ZURUECK.into(), BAUM.into()]);
        l.theke.von_seite("{\"typ\":\"zurueck\"}");
        assert_eq!(von.try_recv().unwrap(), "{\"typ\":\"zurueck\"}");
        assert!(l.theke.innen.lock().unwrap().offen);
        // Hängt das Programm seit der ersten länger als die Frist, schließt die nächste
        l.theke.innen.lock().unwrap().zurueck_seit = Some((Instant::now() - FRIST - Duration::from_millis(1), true));
        assert!(l.theke.schliessen(&l));
        assert_eq!(drueben(&l), [X_GEDRUECKT]);
        // kein Rückruf (mehr): schließt sofort, auch wenn der Titel so aussieht
        let (l, _von) = offen();
        l.theke.innen.lock().unwrap().mit_warte = true;
        l.theke.nachricht(&l, fenster(true));
        l.theke.nachricht(&l, fenster(false));
        assert!(l.theke.schliessen(&l));
        assert_eq!(drueben(&l), [fenster(false), X_GEDRUECKT.into()]);
    }

    /// K-184: Verweise gehen an die Hülle, nie ans Programm – und nur geprüfte Adressen.
    #[test]
    fn verweis_geht_an_die_huelle() {
        let (l, von) = offen();
        for (url, geht) in [("https://a.de/?b=1&c", true), ("http://a.de", false), ("intent://x#Intent;end", false), ("https://a@b", false)] {
            l.theke.von_seite(&format!("{{\"typ\":\"oeffne\",\"url\":\"{}\"}}", url));
            assert_eq!(l.post.nimm().map(|n| (n.art, n.text)), geht.then(|| (art::OEFFNE, url.to_string())), "{}", url);
        }
        assert!(von.try_recv().is_err());
        let e = "{\"typ\":\"aenderung\",\"wert\":\"{\\\"typ\\\":\\\"oeffne\\\",\"}";
        l.theke.von_seite(e);
        assert_eq!(von.try_recv().unwrap(), e);
    }

    #[test]
    fn puffert_bis_bereit_und_schliesst_einmal() {
        let l = neu();
        let von = l.theke.quelle();
        l.theke.verbinde();
        l.theke.nachricht(&l, "{\"op\":\"baum\",\"t\":\"a\\\"b\"}".into());
        assert_eq!(l.post.nimm().map(|n| (n.art, n.zahl)), Some((art::ANSICHT, 2)));
        assert_eq!(l.post.nimm(), None);
        assert_eq!(l.theke.hole(), None);
        l.theke.von_seite("{\"typ\": \"bereit\"}");
        assert_eq!(l.post.nimm().map(|n| n.art), Some(art::THEKE));
        assert_eq!(l.theke.hole().as_deref(), Some("pizzaThekeEmpfange(\"{\\\"op\\\":\\\"baum\\\",\\\"t\\\":\\\"a\\\\\\\"b\\\"}\");0"));
        assert_eq!(l.theke.hole(), None);
        assert!(von.try_recv().is_err(), "bereit geht nicht ans Programm");
        l.theke.von_seite("{\"typ\":\"klick\"}");
        assert_eq!(von.try_recv().as_deref(), Ok("{\"typ\":\"klick\"}"));
        assert!(l.theke.schliessen(&l) && !l.theke.schliessen(&l));
        assert_eq!(von.try_recv().as_deref(), Ok(GESCHLOSSEN));
    }

    #[test]
    fn reihenfolge_und_ganze_texte_auch_in_teilen() {
        let (l, _von) = offen();
        let boese = "</script>\");alert(1);//\\\n\r\t\0\u{2028}\u{2029}'`${x}🍕\u{7f}";
        let gross: String = std::iter::repeat_n(boese, 20_000).collect();
        let soll: Vec<String> = vec!["{\"op\":\"aendere\",\"n\":1}".into(), boese.into(), gross.clone(), "x".into(), gross, "ende".into()];
        for m in &soll {
            l.theke.nachricht(&l, m.clone());
        }
        assert_eq!(drueben(&l), soll);
        assert_eq!(sperre(&l.theke.innen).bytes, 0);
    }

    #[test]
    fn meldet_nur_einmal_bis_alles_geholt_ist() {
        let (l, _von) = offen();
        l.theke.nachricht(&l, "1".into());
        l.theke.nachricht(&l, "2".into());
        assert_eq!(l.post.nimm().map(|n| n.art), Some(art::THEKE));
        assert!(l.theke.hole().is_some());
        // unterwegs: nach der Quittung holt die Ansicht ohnehin
        l.theke.nachricht(&l, "3".into());
        assert_eq!(l.post.nimm(), None);
        assert_eq!(drueben(&l), ["3"]);
        l.theke.nachricht(&l, "4".into());
        assert_eq!(l.post.nimm().map(|n| n.art), Some(art::THEKE));
        // eine neue Activity: die Meldung kommt noch einmal
        l.theke.verbinde();
        assert_eq!(l.post.nimm().map(|n| n.art), Some(art::THEKE));
    }

    #[test]
    fn neuer_baum_ersetzt_wartendes_aber_nichts_angefangenes() {
        let (l, _von) = offen();
        let fenster = |t: &str| format!("{{\"op\":\"fenster\",\"titel\":\"{}\"}}", t);
        for m in [fenster("a"), BAUM.into(), "aendern".into(), fenster("b"), BAUM.into(), "danach".into()] {
            l.theke.nachricht(&l, m);
        }
        assert_eq!(drueben(&l), [fenster("b"), BAUM.into(), "danach".into()]);

        let gross = "g".repeat(STUECK * 2);
        l.theke.nachricht(&l, gross.clone());
        l.theke.nachricht(&l, "weg".into());
        let anfang = l.theke.hole().unwrap();
        assert!(anfang.starts_with("var pizzaTeil=\"ggg"));
        l.theke.nachricht(&l, BAUM.into());
        let i = sperre(&l.theke.innen);
        assert_eq!((i.wartend.len(), i.bytes), (2, gross.len() + BAUM.len()));
    }

    #[test]
    fn volle_schlange_haelt_das_programm_an_bis_platz_ist() {
        for wie in 0..3 {
            let (l, _von) = offen();
            let l2 = l.clone();
            let f = std::thread::spawn(move || {
                for _ in 0..12 {
                    l2.theke.nachricht(&l2, "x".repeat(1024 * 1024));
                }
            });
            let mut stand = 0;
            while stand <= VOLL {
                stand = sperre(&l.theke.innen).bytes;
                std::thread::yield_now();
            }
            std::thread::sleep(Duration::from_millis(30));
            assert!(!f.is_finished());
            assert_eq!(sperre(&l.theke.innen).bytes, 5 * 1024 * 1024);
            match wie {
                0 => {
                    while !f.is_finished() {
                        l.theke.hole();
                    }
                }
                1 => assert!(l.theke.schliessen(&l)),
                _ => l.theke.verloren(&l, VERLOREN),
            }
            f.join().unwrap();
        }
    }

    #[test]
    fn geschlossen_zaehlt_kein_ereignis_und_die_seite_raeumt_erst_verdeckt_auf() {
        let (l, von) = offen();
        l.theke.verdeckt(); // nur vorübergehend (Eingabe in der Konsole)
        assert_eq!(l.theke.hole(), None);
        assert!(l.theke.schliessen(&l));
        assert_eq!(l.post.nimm().map(|n| (n.art, n.zahl)), Some((art::ANSICHT, Ansicht::Konsole as i64)));
        assert_eq!(l.theke.hole(), None);
        l.theke.von_seite("{\"typ\":\"takt\",\"id\":\"z1\",\"anzahl\":1}");
        l.theke.nachricht(&l, "{\"op\":\"aendere\",\"aenderungen\":[]}".into());
        assert_eq!(von.try_iter().collect::<Vec<_>>(), [GESCHLOSSEN]);
        l.theke.verdeckt();
        assert_eq!(drueben(&l), ["{\"v\":1,\"op\":\"schliesse\"}"]);
        // `zeige` öffnet wieder
        l.theke.nachricht(&l, BAUM.into());
        assert!(std::iter::from_fn(|| l.post.nimm()).any(|n| (n.art, n.zahl) == (art::ANSICHT, Ansicht::Theke as i64)));
        l.theke.von_seite("{\"typ\":\"klick\",\"id\":\"z1\"}");
        assert_eq!(von.try_iter().count(), 1);
        // Programm zu Ende ohne `schliesse` (Panik): auch das räumt auf, Zurück verlässt die App
        drueben(&l);
        l.theke.ende();
        l.theke.verdeckt();
        assert_eq!(drueben(&l).len(), 1);
        assert!(!l.theke.schliessen(&l));
    }

    /// Programm-Faden, der wie `laufen::ui_warte` auf ein Ereignis wartet
    fn wartet(l: &Arc<Lauf>, von: Receiver<String>) -> std::thread::JoinHandle<(String, Receiver<String>)> {
        let l2 = l.clone();
        let f = std::thread::spawn(move || {
            let e = von.try_recv().unwrap_or_else(|_| {
                l2.theke.nachricht(&l2, WARTE.into());
                von.recv().unwrap()
            });
            (e, von)
        });
        while !f.is_finished() && !sperre(&l.theke.innen).wartet {
            std::thread::yield_now();
        }
        f
    }

    #[test]
    fn schliessen_reiht_sich_hinter_die_wartenden_ereignisse() {
        const KLICK: &str = "{\"typ\":\"klick\",\"id\":\"z1\"}";
        let (l, von) = offen();
        let f = wartet(&l, von);
        assert_eq!(drueben(&l), [WARTE]);
        l.theke.von_seite(KLICK);
        let (e, von) = f.join().unwrap();
        assert_eq!(e, KLICK);
        // Zurück während des Rückrufs: sein `zeige` öffnet nicht wieder
        assert!(l.theke.schliessen(&l) && !l.theke.schliessen(&l));
        l.theke.nachricht(&l, BAUM.into());
        l.theke.verdeckt();
        assert_eq!(drueben(&l), [X_GEDRUECKT]);
        assert!(!sperre(&l.theke.innen).offen);
        // erst noch ein wartendes Ereignis, dann das Schließen
        let f = wartet(&l, von);
        assert_eq!(drueben(&l), [WARTE]);
        l.theke.von_seite("{\"typ\":\"aenderung\",\"id\":\"z2\",\"wert\":\"geschlossen\"}");
        let (e, von) = f.join().unwrap();
        assert!(e.contains("aenderung"));
        let f = wartet(&l, von);
        l.theke.von_seite(GESCHLOSSEN);
        let (e, von) = f.join().unwrap();
        assert_eq!(e, GESCHLOSSEN);
        // abgeholt: ab jetzt darf das Programm wieder öffnen
        l.theke.nachricht(&l, BAUM.into());
        assert!(sperre(&l.theke.innen).offen && von.try_recv().is_err());
    }

    #[test]
    fn schliessen_beendet_das_warten_auch_ohne_antwort_der_seite() {
        // Seite lädt noch: sofort
        let l = neu();
        let von = l.theke.quelle();
        l.theke.verbinde();
        l.theke.nachricht(&l, BAUM.into());
        let f = wartet(&l, von);
        let seit = Instant::now();
        assert!(l.theke.schliessen(&l));
        assert_eq!(f.join().unwrap().0, GESCHLOSSEN);
        assert!(seit.elapsed() < FRIST);

        // Seite hängt: nach der Frist; ihre späte Meldung zählt nicht noch einmal, und das neue Fenster wartet weiter
        let (l, von) = offen();
        let f = wartet(&l, von);
        assert!(l.theke.schliessen(&l));
        let (e, von) = f.join().unwrap();
        assert_eq!(e, GESCHLOSSEN);
        l.theke.nachricht(&l, BAUM.into());
        let f = wartet(&l, von);
        assert_eq!(drueben(&l), [WARTE, X_GEDRUECKT, BAUM, WARTE]);
        l.theke.von_seite(GESCHLOSSEN);
        assert_eq!(drueben(&l), [WARTE]);
        assert!(!f.is_finished());
        // Seite stürzt ab: auch das weckt
        l.theke.verloren(&l, VERLOREN);
        assert_eq!(f.join().unwrap().0, GESCHLOSSEN);
    }

    #[test]
    fn verlorene_seite_zaehlt_erst_wenn_ein_fenster_offen_ist() {
        let enden = |l: &Lauf| std::iter::from_fn(|| l.post.nimm()).filter(|n| n.art == art::ENDE).map(|n| n.zahl).collect::<Vec<_>>();
        // geschlossen, Programm läuft in der Konsole weiter
        let (l, von) = offen();
        l.theke.nachricht(&l, "{\"v\":1,\"op\":\"schliesse\"}".into());
        l.theke.verloren(&l, BEENDET);
        assert!(enden(&l).is_empty() && !l.konsole.fehler_gemeldet());
        l.theke.verdeckt();
        assert_eq!(sperre(&l.theke.innen).bytes, 0);
        // will es wieder ein Fenster, geht es nicht weiter
        l.theke.nachricht(&l, BAUM.into());
        l.theke.nachricht(&l, BAUM.into());
        assert_eq!((enden(&l), von.try_iter().collect::<Vec<_>>()), (vec![2], vec![GESCHLOSSEN.to_string()]));

        // Programm zu Ende, seine Mitschrift bleibt, wie sie ist
        let (l, _von) = offen();
        l.theke.ende();
        l.fertig(3);
        l.theke.verloren(&l, BEENDET);
        assert!(enden(&l) == [3] && !l.konsole.fehler_gemeldet());
    }

    #[test]
    fn ohne_webview_startet_das_programm_nicht() {
        use crate::zeichner::pruef::Attrappe;
        // „Vorher“ ausgeben, Fenster und Baum zeigen, auf ein Ereignis warten, „Nachher“ ausgeben
        const PROGRAMM: &str = r#"(module
          (import "pizza" "ausgabe" (func $ausgabe (param i32 i32)))
          (import "pizza" "ui_senden" (func $senden (param i32 i32)))
          (import "pizza" "ui_warte" (func $warte (param i32 i32) (result i32)))
          (memory (export "memory") 1)
          (data (i32.const 0) "VorherNachher")
          (data (i32.const 100) "{\"v\":1,\"op\":\"fenster\",\"titel\":\"T\"}")
          (data (i32.const 200) "{\"v\":1,\"op\":\"baum\",\"wurzel\":{}}")
          (func (export "start") (result i32)
            (call $ausgabe (i32.const 0) (i32.const 6))
            (call $senden (i32.const 100) (i32.const 34))
            (call $senden (i32.const 200) (i32.const 31))
            (drop (call $warte (i32.const 1000) (i32.const 1000)))
            (call $ausgabe (i32.const 6) (i32.const 7))
            i32.const 0))"#;
        for geht in [true, false] {
            let l = neu();
            l.starte(Vec::leak(wat::parse_str(PROGRAMM).unwrap()), None, None, Attrappe::neu);
            std::thread::sleep(Duration::from_millis(50));
            assert_eq!(sperre(&l.theke.innen).wartend.len(), 0, "wartet auf die Ansicht");
            if geht {
                l.theke.verbinde();
                l.theke.von_seite("{\"typ\":\"bereit\"}");
                let mut an = vec![];
                while an.len() < 2 {
                    an.extend(drueben(&l));
                }
                assert_eq!((operation(&an[0]), operation(&an[1])), (Op::Fenster, Op::Baum));
                assert!(l.theke.schliessen(&l));
            } else {
                l.theke.verloren(&l, FEHLT);
            }
            let ende = loop {
                match l.post.nimm() {
                    Some(n) if n.art == art::ENDE || n.art == art::SCHLIESSEN => break n,
                    Some(_) => {}
                    None => std::thread::yield_now(),
                }
            };
            l.konsole.verbinde();
            let text: String = std::iter::from_fn(|| l.konsole.hole()).map(|s| s.1).collect();
            if geht {
                assert_eq!((ende.art, text.as_str()), (art::SCHLIESSEN, "Vorher\nNachher\n"));
            } else {
                assert_eq!((ende.zahl, text), (2, format!("{}\n— Programm beendet (Exit-Code 2)\n", FEHLT)));
            }
        }
    }

    #[test]
    fn operation_nur_die_eigene() {
        assert!(operation("{\"v\":1,\"op\":\"baum\",\"wurzel\":{\"op\":\"schliesse\"}}") == Op::Baum);
        assert!(operation("{ \"titel\" : \"\\\"op\\\":\\\"baum\", \"x\":[{\"op\":\"baum\"}], \"op\" : \"fenster\" }") == Op::Fenster);
        for m in ["", "{", "\"", "{\"op\"", "{\"op\":", "{\"op\":3}", "{\"a\":\"op\",\"ü\":1}", "[\"op\",\"baum\"]", "{\"op\":\"aendere\"}"] {
            assert!(operation(m) == Op::Sonst, "{}", m);
        }
        // tiefer als ein JSON-Leser mit Rekursionsgrenze mitmacht
        let tief = "{\"kinder\":[".repeat(500);
        assert!(operation(&format!("{{\"v\":1,\"wurzel\":{}{},\"op\":\"baum\"}}", tief, "]}".repeat(500))) == Op::Baum);
    }
}
