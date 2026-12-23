//! Theke: Brücke zwischen Programm und Theke-Seite (dieselbe wie im Fenster der EXE, `site/js/theke/`) in der WebView.
//!
//! Programm → Seite: jede Nachricht als Aufruf `pizzaThekeEmpfange("…")` ([`art::THEKE`]), gepuffert bis zum `bereit` der Seite.
//! Seite → Programm: `window.ipc.postMessage(json)` → [`Theke::von_seite`]. Anzeige in `Theke.java`; die WebView gehört dort dem
//! Prozess, nicht der Activity, deshalb überlebt der Zustand der Seite eine neue Activity.

use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};

use pizzahost::ereignis::json_text;
use pizzahost::herd_fenster::GESCHLOSSEN;

use crate::lauf::{Ansicht, Lauf};
use crate::post::{art, Post};
use crate::sperre;

/// Der Prozess der WebView ist abgestürzt oder wurde beendet.
pub const VERLOREN: &str = "Das Theke-Fenster ist abgestürzt (Android System WebView). Bitte die App neu starten.";
/// Es gibt keine nutzbare WebView (deaktiviert, wird gerade aktualisiert, fehlt) – wie `anzeige::WEBVIEW2_FEHLT` (K-096).
pub const FEHLT: &str = "Dieses Programm braucht „Android System WebView“ für sein Theke-Fenster. Bitte im Play Store installieren bzw. in den Einstellungen aktivieren.";

#[derive(Default)]
struct Innen {
    an: Option<Sender<String>>,
    bereit: bool,
    warteschlange: Vec<String>,
    offen: bool,
}

pub struct Theke {
    innen: Mutex<Innen>,
    post: Arc<Post>,
}

/// JavaScript für eine Nachricht. U+2028/2029 sind in JS-Texten seit ES2019 erlaubt (WebView ab Chrome 66).
fn aufruf(nachricht: &str) -> String {
    format!("pizzaThekeEmpfange({});", json_text(nachricht))
}

impl Theke {
    pub fn neu(post: Arc<Post>) -> Theke {
        Theke { innen: Mutex::default(), post }
    }

    /// Ereignisse der Seite für `ui_warte`.
    pub fn quelle(&self) -> Receiver<String> {
        let (tx, rx) = mpsc::channel();
        sperre(&self.innen).an = Some(tx);
        rx
    }

    /// `ui_senden` (Programm-Faden).
    pub fn nachricht(&self, lauf: &Lauf, m: String) {
        let op = operation(&m);
        let mut i = sperre(&self.innen);
        match op.as_deref() {
            Some("baum") => i.offen = true,
            Some("schliesse") => i.offen = false,
            _ => {}
        }
        if i.bereit {
            self.post.sende(art::THEKE, 0, aufruf(&m));
        } else {
            i.warteschlange.push(aufruf(&m));
        }
        drop(i);
        match op.as_deref() {
            Some("baum") => lauf.fenster(Ansicht::Theke, true),
            Some("schliesse") => lauf.fenster(Ansicht::Theke, false),
            _ => {}
        }
    }

    /// `window.ipc.postMessage` der Seite (Faden der WebView). `bereit` geht nicht ans Programm.
    pub fn von_seite(&self, json: &str) {
        let mut i = sperre(&self.innen);
        if json.chars().filter(|c| !c.is_whitespace()).collect::<String>().contains("\"typ\":\"bereit\"") {
            i.bereit = true;
            for a in std::mem::take(&mut i.warteschlange) {
                self.post.sende(art::THEKE, 0, a);
            }
        } else if let Some(an) = &i.an {
            let _ = an.send(json.to_string());
        }
    }

    /// Zurück-Taste: Fenster geschlossen. `false`: es war keines offen.
    pub fn schliessen(&self) -> bool {
        let mut i = sperre(&self.innen);
        if !std::mem::take(&mut i.offen) {
            return false;
        }
        i.an.as_ref().is_some_and(|a| a.send(GESCHLOSSEN.to_string()).is_ok())
    }
}

/// `op` einer Protokoll-Nachricht (THEKE.md §3).
fn operation(m: &str) -> Option<String> {
    pizzahost::herd_fenster::json_feld_text(m, "op")
}

#[cfg(target_os = "android")]
mod eingang {
    //! JNI-Eingänge von `Theke.java`.
    use jni_sys::{jboolean, jclass, jstring, JNIEnv};

    use crate::jni::{grenze, rust_text};
    use crate::lauf::lauf;

    /// `static native void vonSeite(String json)` (Faden der WebView)
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Theke_vonSeite(env: *mut JNIEnv, _k: jclass, json: jstring) {
        grenze(|| {
            if let Some(l) = lauf() {
                l.theke.von_seite(&rust_text(env, json));
            }
        })
    }

    /// `static native void verloren(boolean abgestuerzt)` (UI-Faden)
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Theke_verloren(_env: *mut JNIEnv, _k: jclass, abgestuerzt: jboolean) {
        grenze(|| {
            if let Some(l) = lauf() {
                l.abbruch(if abgestuerzt { super::VERLOREN } else { super::FEHLT });
                l.theke.schliessen();
            }
        })
    }

    /// `static native boolean schliessen()` (UI-Faden)
    #[no_mangle]
    pub extern "system" fn Java_pizza_huelle_Theke_schliessen(_env: *mut JNIEnv, _k: jclass) -> jboolean {
        grenze(|| lauf().is_some_and(|l| l.theke.schliessen()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn puffert_bis_bereit_und_schliesst_einmal() {
        let l = Lauf::neu(Post::neu(Box::new(|| {})));
        let von = l.theke.quelle();
        l.theke.nachricht(&l, "{\"op\":\"baum\",\"t\":\"a\\\"b\"}".into());
        assert_eq!(l.post.nimm().map(|n| (n.art, n.zahl)), Some((art::ANSICHT, 2)));
        assert_eq!(l.post.nimm(), None);
        l.theke.von_seite("{\"typ\": \"bereit\"}");
        assert_eq!(l.post.nimm().map(|n| n.text).as_deref(), Some("pizzaThekeEmpfange(\"{\\\"op\\\":\\\"baum\\\",\\\"t\\\":\\\"a\\\\\\\"b\\\"}\");"));
        assert!(von.try_recv().is_err(), "bereit geht nicht ans Programm");
        l.theke.von_seite("{\"typ\":\"klick\"}");
        assert_eq!(von.try_recv().as_deref(), Ok("{\"typ\":\"klick\"}"));
        assert!(l.theke.schliessen() && !l.theke.schliessen());
        assert_eq!(von.try_recv().as_deref(), Ok(GESCHLOSSEN));
    }
}
