//! Theke (THEKE.md §4): eigenes Fenster über die System-WebView (wry + tao).
//!
//! - Das Wasm-Programm läuft in einem eigenen Thread; der Hauptthread wartet auf die erste UI-Nachricht.
//!   Erst dann entstehen Event-Loop, Fenster und WebView (Programme ohne Theke bleiben reine Konsolenprogramme).
//! - Renderer = unverändert `site/js/theke/` (eine Render-Engine für Browser und nativ), eingebettet per build.rs
//!   und ausgeliefert über das Custom-Protocol `theke://lokal/…` (WebView2: `http://theke.localhost/…`), damit
//!   die CSP der Seite (`script-src 'self'`) passt – kein Server, kein Netzwerk.
//! - Brücke (site/js/theke/README.md): Seite → Host `window.ipc.postMessage(json)`, zuerst einmal `{"typ":"bereit"}`
//!   (nicht ans Programm); Host → Seite `pizzaThekeEmpfange(<JSON als JS-String>)`, gepuffert bis `bereit`.
//! - Ereignisse warten in der Seite (`fenster.js`), bis `bediene()` wartet ([`WARTE`]); je Warten geht genau eines hinaus (K-182).
//! - Nutzer schließt das Fenster → die Seite reiht `{"typ":"geschlossen"}` hinter die wartenden Ereignisse; bis das Programm es
//!   abgeholt hat, bleibt das Fenster zu ([`Bruecke`]). `op: "schliesse"` → Fenster zu.
//! - Klick auf einen Verweis → `{"typ":"oeffne","url":…}` (nicht ans Programm): der Browser des Systems öffnet ihn ([`crate::verweis`],
//!   K-184). Das Fenster selbst lädt nie etwas anderes als seine eigene Seite.
//! - `op: "vollbild"` und `{"typ":"vollbild","an":false}` (Esc in der Seite) schalten das Fenster um; den Stand meldet [`huelle`] der
//!   Seite, nach `bereit` und nach jedem Wechsel (K-198).
//! - Programmende → Fenster zu, Prozess endet mit dem Exit-Code des Programms.
//! - Kein Fenster möglich (keine Anzeige, WebView2/WebKitGTK fehlt) → verständliche Meldung, Exit 2 (K-096):
//!   vorab per [`fenster_moeglich`] (main.rs, nur für Programme mit Theke), sonst beim Öffnen des Fensters.

use std::borrow::Cow;
use std::cell::RefCell;
use std::io::Write;
use std::rc::Rc;
use std::sync::mpsc::{self, Receiver, Sender};
use std::thread;
use std::time::{Duration, Instant};

use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::window::{Fullscreen, WindowBuilder};
use wry::http::{header::CONTENT_TYPE, Response, StatusCode};
use wry::{WebContext, WebViewBuilder};

use crate::laufen::{ist_geschlossen, Ui, WARTE};

mod dateien {
    include!(concat!(env!("OUT_DIR"), "/theke_dateien.rs"));
}

const GESCHLOSSEN: &str = "{\"typ\":\"geschlossen\"}";
/// Brücken-Nachricht an die Seite: der Nutzer hat das Fenster geschlossen (`fenster.js`, K-182).
const X_GEDRUECKT: &str = "{\"op\":\"geschlossen\"}";
const START_URL: &str = "theke://lokal/fenster.html";

/// So lange darf die Seite nach dem X brauchen, bis sie dem wartenden Programm antwortet.
const FRIST: Duration = Duration::from_secs(2);

/// Liegt die Adresse auf der eigenen Seite? (WebView2 zeigt das Custom-Protocol als `http://theke.localhost/`.)
fn eigene_seite(url: &str) -> bool {
    url.starts_with("theke://lokal/") || url.starts_with("http://theke.localhost/")
}

/// Brücken-Nachricht an die Seite: Diese Hülle kann Vollbild, so steht es gerade (`fenster.js`, K-198).
fn huelle(vollbild: bool) -> String {
    format!("{{\"op\":\"huelle\",\"vollbild\":{vollbild}}}")
}

/// Bitte der Seite, das Vollbild zu verlassen (Esc, K-198); kein Ereignis fürs Programm.
fn vollbild_wunsch(json: &str) -> Option<bool> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    (v.get("typ")?.as_str()? == "vollbild").then(|| v.get("an").and_then(|a| a.as_bool()).unwrap_or(false))
}

/// Adresse aus der Brücken-Nachricht `oeffne`; `None` = etwas anderes (ein Ereignis fürs Programm).
fn oeffne_adresse(json: &str) -> Option<String> {
    let v = serde_json::from_str::<serde_json::Value>(json).ok()?;
    (v.get("typ")?.as_str()? == "oeffne").then(|| v.get("url").and_then(|u| u.as_str()).unwrap_or("").to_string())
}

enum AnHaupt {
    Nachricht(String),
    Fertig(i32),
}

#[derive(Debug)]
enum Fe {
    Nachricht(String),
    Bereit,
    Vollbild(bool),
    Fertig(i32),
}

/// Gibt es überhaupt eine Anzeige? (Linux ohne DISPLAY/WAYLAND_DISPLAY → nein; `PIZZA_THEKE=0` schaltet ab.)
pub fn anzeige_verfuegbar() -> bool {
    !crate::anzeige::theke_abgeschaltet() && crate::anzeige::anzeige_vorhanden()
}

/// Vorprüfung für Programme mit Theke (K-096), bevor das Programm startet: Anzeige da (Linux), WebView2-Runtime
/// installiert (Windows)? `Err((meldung, detail))` → Abbruch mit Exit 2. `PIZZA_TEST_OHNE_WEBVIEW2=1` (Windows)
/// tut so, als fehle die Runtime (Tests).
pub fn fenster_moeglich() -> Result<(), (&'static str, Option<String>)> {
    if !crate::anzeige::anzeige_vorhanden() {
        return Err((crate::anzeige::KEINE_ANZEIGE, None));
    }
    #[cfg(windows)]
    {
        if std::env::var_os("PIZZA_TEST_OHNE_WEBVIEW2").is_some() {
            return Err((crate::anzeige::WEBVIEW2_FEHLT, Some("PIZZA_TEST_OHNE_WEBVIEW2".into())));
        }
        if let Err(e) = wry::webview_version() {
            return Err((crate::anzeige::WEBVIEW2_FEHLT, Some(e.to_string())));
        }
    }
    Ok(())
}

/// Datenordner der WebView (Nutzerentscheidung): `%LOCALAPPDATA%\pizza\theke` bzw. `$XDG_DATA_HOME/pizza/theke`
/// (`~/.local/share/pizza/theke`), nie neben der EXE. Wird vorab angelegt.
fn datenordner() -> Option<std::path::PathBuf> {
    let basis = if cfg!(windows) {
        std::env::var_os("LOCALAPPDATA").map(std::path::PathBuf::from)
    } else {
        std::env::var_os("XDG_DATA_HOME")
            .map(std::path::PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".local").join("share")))
    };
    let p = basis.unwrap_or_else(std::env::temp_dir).join("pizza").join("theke");
    std::fs::create_dir_all(&p).ok()?;
    Some(p)
}

/// Antwort des Custom-Protocols `theke://lokal/<datei>` aus den eingebetteten Renderer-Dateien.
fn ausliefern(pfad: &str) -> Response<Cow<'static, [u8]>> {
    let name = pfad.trim_start_matches('/');
    let name = if name.is_empty() { "fenster.html" } else { name };
    match dateien::DATEIEN.iter().find(|(n, _, _)| *n == name) {
        Some((_, mime, inhalt)) => Response::builder()
            .header(CONTENT_TYPE, *mime)
            .body(Cow::Borrowed(*inhalt))
            .unwrap_or_else(|_| Response::new(Cow::Borrowed(&[][..]))),
        None => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .header(CONTENT_TYPE, "text/plain")
            .body(Cow::Borrowed(&b"nicht gefunden"[..]))
            .unwrap_or_else(|_| Response::new(Cow::Borrowed(&[][..]))),
    }
}

/// Führt `lauf` (das Programm) in einem eigenen Thread aus und betreibt bei Bedarf das Fenster im
/// aufrufenden (Haupt-)Thread. Liefert den Exit-Code (oder beendet den Prozess selbst mit ihm).
/// Scheitert das Fenster, endet der Prozess mit Meldung und Exit 2 (K-096); `debug` zeigt dann das Detail.
pub fn starte<F>(debug: bool, lauf: F) -> i32
where
    F: FnOnce(Option<Ui>) -> i32 + Send + 'static,
{
    // Ohne Anzeige kommen hier nur Programme ohne Theke an (die Vorprüfung in main.rs hat Theke-Programme
    // schon abgebrochen) oder `PIZZA_THEKE=0` (Tests/CI → W0100).
    if !anzeige_verfuegbar() || dateien::DATEIEN.is_empty() {
        return lauf(None);
    }
    let (tx, rx) = mpsc::channel::<AnHaupt>();
    let (von_tx, von_rx) = mpsc::channel::<String>();
    let tx_ui = tx.clone();
    let ui = Ui::Fenster {
        an: Box::new(move |m| {
            let _ = tx_ui.send(AnHaupt::Nachricht(m));
        }),
        von: von_rx,
    };
    let programm = thread::Builder::new()
        .name("pizza-programm".into())
        .stack_size(16 * 1024 * 1024)
        .spawn(move || {
            let code = lauf(Some(ui));
            let _ = tx.send(AnHaupt::Fertig(code));
        })
        .expect("Programm-Thread");

    match rx.recv() {
        Err(_) => {
            let _ = programm.join();
            1
        }
        Ok(AnHaupt::Fertig(code)) => {
            let _ = programm.join();
            code
        }
        Ok(AnHaupt::Nachricht(m)) => match fenster(m, rx, von_tx) {
            Ok(nie) => match nie {},
            Err((meldung, detail)) => {
                // K-096: kein stiller Weiterlauf ohne Fenster → Meldung (Theke-EXE ohne Terminal unter Windows:
                // zusätzlich Meldungsfenster) und sofort Exit 2 – nicht zurückkehren, sonst liefe der Programm-Thread weiter.
                let code = crate::anzeige::abbruch(meldung, Some(&detail), debug);
                let _ = std::io::stdout().flush();
                let _ = std::io::stderr().flush();
                std::process::exit(code);
            }
        },
    }
}

/// Fenstergröße aus einer `fenster`-Nachricht, falls sie zu setzen ist. `setzeTitel` schickt Breite und Höhe jedes Mal
/// mit; die vom Nutzer gezogene Größe bleibt, solange das Programm keine andere verlangt oder neu öffnet (`zu`).
fn neue_groesse(letzte: &mut Option<(f64, f64)>, zu: bool, breite: Option<f64>, hoehe: Option<f64>) -> Option<(f64, f64)> {
    if breite.is_none() && hoehe.is_none() {
        return None;
    }
    let neu = Some((breite.unwrap_or(480.0), hoehe.unwrap_or(360.0)));
    if *letzte == neu && !zu {
        return None;
    }
    *letzte = neu;
    neu
}

/// Stand der Brücke Seite ↔ Programm (K-182), nur im Hauptthread.
#[derive(Default)]
struct Bruecke {
    /// Die Seite hat sich gemeldet (`bereit`).
    bereit: bool,
    /// Das Programm wartet auf ein Ereignis ([`WARTE`] ist gekommen, noch keines geliefert).
    wartet: bool,
    /// Der Nutzer hat das Fenster geschlossen, das Programm hat `geschlossen` noch nicht abgeholt.
    x_offen: bool,
    /// `geschlossen` ging nach [`FRIST`] an der Seite vorbei; meldet sie es doch noch, zählt es nicht ein zweites Mal.
    ueberholt: bool,
    /// Nachrichten bis `bereit`.
    puffer: Vec<String>,
}

/// Was der Host daraufhin tut.
#[derive(Debug, PartialEq)]
enum Weiter {
    Nichts,
    /// Nachrichten der Reihe nach an die Seite.
    Seite(Vec<String>),
    /// `geschlossen` direkt ans Programm (die Seite ist noch nicht bereit, also kann kein Ereignis davor warten).
    Geschlossen,
}

impl Bruecke {
    fn seite(&mut self, m: &str) -> Weiter {
        if self.bereit {
            return Weiter::Seite(vec![m.to_string()]);
        }
        self.puffer.push(m.to_string());
        Weiter::Nichts
    }
    fn direkt(&mut self) -> Weiter {
        self.wartet = false;
        self.x_offen = false;
        Weiter::Geschlossen
    }
    /// Das Programm wartet.
    fn warte(&mut self) -> Weiter {
        self.wartet = true;
        match (self.bereit, self.x_offen) {
            (true, _) => self.seite(WARTE),
            (false, true) => self.direkt(),
            (false, false) => Weiter::Nichts, // `bereit` holt es nach
        }
    }
    /// Der Nutzer schließt das Fenster.
    fn x(&mut self) -> Weiter {
        self.x_offen = true;
        match (self.bereit, self.wartet) {
            (true, _) => self.seite(X_GEDRUECKT),
            (false, true) => self.direkt(),
            (false, false) => Weiter::Nichts, // `bereit` oder das nächste `warte` holt es nach
        }
    }
    /// Das Programm wartet auf das `geschlossen` der Seite – bleibt es aus, ist sie abgestürzt oder hängt.
    fn schuldet(&self) -> bool {
        self.bereit && self.x_offen && self.wartet
    }
    /// Die Frist ist um: das Schließen geht an der Seite vorbei.
    fn frist_um(&mut self) -> Weiter {
        self.ueberholt = true;
        self.direkt()
    }
    fn bereit(&mut self) -> Weiter {
        self.bereit = true;
        let mut m = std::mem::take(&mut self.puffer);
        if self.x_offen {
            m.push(X_GEDRUECKT.to_string());
        }
        if self.wartet {
            m.push(WARTE.to_string());
        }
        Weiter::Seite(m)
    }
    /// Die Seite liefert dem Programm ein Ereignis; `false` = nicht weiterreichen.
    fn ereignis(&mut self, e: &str) -> bool {
        if ist_geschlossen(e) {
            if std::mem::take(&mut self.ueberholt) {
                return false;
            }
            self.x_offen = false;
        }
        self.wartet = false;
        true
    }
}

enum Nie {}

/// Öffnet Fenster + WebView und betreibt die Event-Loop (kehrt bei Erfolg nie zurück).
/// `Err((meldung, detail))`: kein Fenster möglich.
fn fenster(erste: String, rx: Receiver<AnHaupt>, von: Sender<String>) -> Result<Nie, (&'static str, String)> {
    #[cfg(windows)]
    const FEHLT: &str = crate::anzeige::WEBVIEW2_FEHLT;
    #[cfg(not(windows))]
    const FEHLT: &str = crate::anzeige::FENSTER_FEHLGESCHLAGEN;
    // Test-/CI-Modus: Fenster nie sichtbar machen (Smoke-Test ohne aufpoppende Fenster).
    // PIZZA_KEIN_DIALOG schließt das ein: Tests lösen nie ein sichtbares Fenster aus.
    let unsichtbar = std::env::var_os("PIZZA_THEKE_UNSICHTBAR").is_some() || crate::konsole::dialoge_unterdrueckt();
    let event_loop = EventLoopBuilder::<Fe>::with_user_event().build();
    let fenster = match WindowBuilder::new()
        .with_title("Theke")
        .with_inner_size(LogicalSize::new(480.0, 360.0))
        .with_visible(false)
        .build(&event_loop)
    {
        Ok(w) => w,
        Err(e) => return Err((FEHLT, e.to_string())),
    };

    let proxy = event_loop.create_proxy();
    let mut kontext = WebContext::new(datenordner());
    let ipc_von = von.clone();
    let ipc_proxy = proxy.clone();
    let bruecke = Rc::new(RefCell::new(Bruecke::default()));
    let ipc_bruecke = bruecke.clone();
    let builder = WebViewBuilder::new_with_web_context(&mut kontext)
        .with_custom_protocol("theke".into(), |_id, req| ausliefern(req.uri().path()))
        .with_url(START_URL)
        .with_ipc_handler(move |req| {
            let text = req.body();
            let kompakt: String = text.chars().filter(|c| !c.is_whitespace()).collect();
            if kompakt.contains("\"typ\":\"bereit\"") {
                let _ = ipc_proxy.send_event(Fe::Bereit);
            } else if let Some(url) = oeffne_adresse(text) {
                crate::verweis::oeffne(&url);
            } else if let Some(an) = vollbild_wunsch(text) {
                let _ = ipc_proxy.send_event(Fe::Vollbild(an));
            } else if ipc_bruecke.borrow_mut().ereignis(text) {
                let _ = ipc_von.send(text.clone());
            }
        })
        .with_navigation_handler(|url| eigene_seite(&url))
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny);

    // F5, Strg+R & Co. lüden die Seite neu – der Inhalt der Theke wäre weg (Kontextmenü: fenster.js).
    #[cfg(windows)]
    let builder = wry::WebViewBuilderExtWindows::with_browser_accelerator_keys(builder, false);

    #[cfg(not(all(unix, not(target_os = "macos"))))]
    let webview = builder.build(&fenster);
    #[cfg(all(unix, not(target_os = "macos")))]
    let webview = {
        use tao::platform::unix::WindowExtUnix;
        use wry::WebViewBuilderExtUnix;
        match fenster.default_vbox() {
            Some(vbox) => builder.build_gtk(vbox),
            None => Err(wry::Error::MessageSender),
        }
    };
    let webview = match webview {
        Ok(w) => w,
        Err(e) => {
            drop(fenster);
            return Err((FEHLT, e.to_string()));
        }
    };

    // Programm-Nachrichten in die Event-Loop weiterreichen.
    {
        let p = proxy.clone();
        thread::Builder::new()
            .name("pizza-theke-bruecke".into())
            .spawn(move || {
                for m in rx {
                    let fe = match m {
                        AnHaupt::Nachricht(n) => Fe::Nachricht(n),
                        AnHaupt::Fertig(c) => Fe::Fertig(c),
                    };
                    let fertig = matches!(fe, Fe::Fertig(_));
                    if p.send_event(fe).is_err() || fertig {
                        break;
                    }
                }
            })
            .expect("Brücken-Thread");
    }

    // Host → Seite: Protokoll-JSON doppelt kodiert als JS-String (README der Theke).
    let tue = move |wv: &wry::WebView, w: Weiter| match w {
        Weiter::Nichts => {}
        Weiter::Seite(liste) => {
            for m in liste {
                let js = format!("pizzaThekeEmpfange({});", serde_json::to_string(&m).unwrap_or_else(|_| "\"\"".into()));
                let _ = wv.evaluate_script(&js);
            }
        }
        Weiter::Geschlossen => {
            let _ = von.send(GESCHLOSSEN.to_string());
        }
    };

    let mut zu = false;
    let mut vollbild = false;
    let mut groesse: Option<(f64, f64)> = None;
    let mut frist: Option<Instant> = None;
    let _ = proxy.send_event(Fe::Nachricht(erste));

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::UserEvent(Fe::Nachricht(m)) if m == WARTE => {
                frist = None; // die Seite hat inzwischen geliefert
                let w = bruecke.borrow_mut().warte();
                tue(&webview, w);
            }
            // Hat das Programm das X noch nicht abgeholt (langsamer Rückruf), gilt seine Nachricht dem alten Fenster – es bleibt zu.
            Event::UserEvent(Fe::Nachricht(_)) if bruecke.borrow().x_offen => {}
            Event::UserEvent(Fe::Nachricht(m)) => {
                // Fenster-Steuerung aus der Nachricht (THEKE.md §3).
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&m) {
                    match v.get("op").and_then(|o| o.as_str()) {
                        Some("fenster") => {
                            if let Some(t) = v.get("titel").and_then(|t| t.as_str()) {
                                fenster.set_title(t);
                            }
                            let b = v.get("breite").and_then(|x| x.as_f64());
                            let h = v.get("hoehe").and_then(|x| x.as_f64());
                            if let Some((b, h)) = neue_groesse(&mut groesse, zu, b, h) {
                                fenster.set_inner_size(LogicalSize::new(b, h));
                            }
                        }
                        Some("baum") => {
                            zu = false;
                            if !unsichtbar {
                                fenster.set_visible(true);
                                fenster.set_focus();
                            }
                        }
                        Some("vollbild") => {
                            let _ = proxy.send_event(Fe::Vollbild(v.get("an").and_then(|a| a.as_bool()).unwrap_or(false)));
                        }
                        Some("schliesse") => {
                            zu = true;
                            let _ = proxy.send_event(Fe::Vollbild(false));
                            fenster.set_visible(false);
                        }
                        _ => {}
                    }
                }
                let w = bruecke.borrow_mut().seite(&m);
                tue(&webview, w);
            }
            Event::UserEvent(Fe::Vollbild(an)) => {
                if an != vollbild {
                    vollbild = an;
                    fenster.set_fullscreen(an.then_some(Fullscreen::Borderless(None)));
                    let w = bruecke.borrow_mut().seite(&huelle(an));
                    tue(&webview, w);
                }
            }
            Event::UserEvent(Fe::Bereit) => {
                tue(&webview, Weiter::Seite(vec![huelle(vollbild)]));
                let w = bruecke.borrow_mut().bereit();
                tue(&webview, w);
                // Smoke-Test (CI/xvfb): ersten Knopf oder Verweis automatisch klicken → kompletter Rundweg über die WebView.
                if std::env::var_os("PIZZA_THEKE_SMOKE").is_some() {
                    let _ = webview.evaluate_script(
                        "setTimeout(function(){var b=document.querySelector('button,a[href]');if(b)b.click();},300);",
                    );
                }
            }
            Event::UserEvent(Fe::Fertig(code)) => {
                // Programmende = Fenster zu, Prozess endet mit dem Exit-Code des Programms.
                fenster.set_visible(false);
                let _ = std::io::stdout().flush();
                let _ = std::io::stderr().flush();
                std::process::exit(code & 0xff);
            }
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => {
                fenster.set_visible(false);
                if !zu {
                    zu = true;
                    let w = bruecke.borrow_mut().x();
                    tue(&webview, w);
                }
            }
            _ => {}
        }
        if !bruecke.borrow().schuldet() {
            frist = None;
        } else if Instant::now() >= *frist.get_or_insert_with(|| Instant::now() + FRIST) {
            frist = None;
            let w = bruecke.borrow_mut().frist_um();
            tue(&webview, w);
        }
        if let Some(f) = frist {
            *control_flow = ControlFlow::WaitUntil(f);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{eigene_seite, huelle, neue_groesse, oeffne_adresse, vollbild_wunsch, Bruecke, Weiter, GESCHLOSSEN, WARTE, X_GEDRUECKT};

    fn seite(m: &[&str]) -> Weiter {
        Weiter::Seite(m.iter().map(|x| x.to_string()).collect())
    }

    /// K-182: X während eines Rückrufs – bis das Programm `geschlossen` abgeholt hat, bleibt das Fenster zu.
    #[test]
    fn x_bleibt_offen_bis_abgeholt() {
        let mut b = Bruecke::default();
        assert_eq!(b.seite("baum"), Weiter::Nichts);
        assert_eq!(b.warte(), Weiter::Nichts);
        assert_eq!(b.bereit(), seite(&["baum", WARTE]));
        b.ereignis(r#"{"typ":"klick","id":"z1"}"#);
        assert_eq!(b.x(), seite(&[X_GEDRUECKT]));
        assert!(b.x_offen);
        assert_eq!(b.warte(), seite(&[WARTE]));
        // erst kommt noch ein wartendes Ereignis, dann das Schließen
        b.ereignis(r#"{"typ":"aenderung","id":"z2","wert":"\"typ\":\"geschlossen\""}"#);
        assert!(b.x_offen);
        b.warte();
        b.ereignis(GESCHLOSSEN);
        assert!(!b.x_offen && !b.wartet);
    }

    /// Kommt die Seite nie oder spät, beendet das X trotzdem das Warten.
    #[test]
    fn x_vor_bereit() {
        let mut b = Bruecke::default();
        b.warte();
        assert_eq!(b.x(), Weiter::Geschlossen);
        assert_eq!(b.bereit(), seite(&[]));
        let mut b = Bruecke::default();
        assert_eq!(b.x(), Weiter::Nichts);
        assert_eq!(b.warte(), Weiter::Geschlossen);
        assert!(!b.x_offen && !b.wartet);
        let mut b = Bruecke::default();
        b.x();
        assert_eq!(b.bereit(), seite(&[X_GEDRUECKT]));
    }

    /// Stürzt die Seite ab, beendet das X das Programm trotzdem; eine nur langsame Seite schließt kein zweites Mal.
    #[test]
    fn x_ohne_antwort_der_seite() {
        let mut b = Bruecke::default();
        b.bereit();
        b.x();
        assert!(!b.schuldet());
        b.warte();
        assert!(b.schuldet());
        assert_eq!(b.frist_um(), Weiter::Geschlossen);
        assert!(!b.schuldet() && !b.x_offen);
        b.warte();
        assert!(!b.ereignis(GESCHLOSSEN) && b.wartet);
        b.x();
        assert!(b.ereignis(GESCHLOSSEN) && !b.x_offen);
    }

    /// K-198: Esc in der Seite ist eine Bitte an den Host, und `fenster.js` vergleicht die Nachricht Zeichen für Zeichen.
    #[test]
    fn vollbild() {
        assert_eq!(huelle(true), r#"{"op":"huelle","vollbild":true}"#);
        assert_eq!(huelle(false), r#"{"op":"huelle","vollbild":false}"#);
        assert_eq!(vollbild_wunsch(r#"{"typ":"vollbild","an":false}"#), Some(false));
        assert_eq!(vollbild_wunsch(r#"{"typ":"klick","id":"vollbild"}"#), None);
    }

    /// K-184: nur `oeffne` geht am Programm vorbei, und das Fenster bleibt auf seiner Seite.
    #[test]
    fn verweise() {
        assert_eq!(oeffne_adresse(r#"{"typ":"oeffne","url":"https://a/?b=\u0031"}"#).as_deref(), Some("https://a/?b=1"));
        assert_eq!(oeffne_adresse(r#"{"typ":"oeffne"}"#).as_deref(), Some(""));
        assert_eq!(oeffne_adresse(r#"{"typ":"aenderung","id":"e","wert":"{\"typ\":\"oeffne\",\"url\":\"https://a\"}"}"#), None);
        assert_eq!(oeffne_adresse("oeffne"), None);
        assert!(eigene_seite("theke://lokal/fenster.html") && eigene_seite("http://theke.localhost/fenster.html"));
        assert!(!eigene_seite("https://a/") && !eigene_seite("theke://fremd/") && !eigene_seite("http://theke.localhost.example/"));
    }

    #[test]
    fn titel_aendert_die_groesse_nicht() {
        let mut g = None;
        assert_eq!(neue_groesse(&mut g, false, None, None), None);
        assert_eq!(neue_groesse(&mut g, false, Some(400.0), Some(300.0)), Some((400.0, 300.0)));
        // setzeTitel: dieselbe Größe noch einmal → die vom Nutzer gezogene bleibt
        assert_eq!(neue_groesse(&mut g, false, Some(400.0), Some(300.0)), None);
        assert_eq!(neue_groesse(&mut g, false, Some(500.0), None), Some((500.0, 360.0)));
        // neu geöffnet: wieder die Größe des Programms
        assert_eq!(neue_groesse(&mut g, true, Some(500.0), Some(360.0)), Some((500.0, 360.0)));
    }
}
