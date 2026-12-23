//! Allgemeine JNI-Eingänge von `Kern.java`: Laden, Starten, Verbinden, Postfach.

use std::cell::Cell;
use std::ffi::c_void;
use std::path::PathBuf;

use jni_sys::{jboolean, jclass, jint, jlong, jobject, jstring, JNIEnv, JavaVM, JNI_VERSION_1_6};

use crate::jni::{anmelden, gemerkter_text, grenze, java_text, merke_text, rust_text, wecke};
use crate::lauf::{lauf, lege_an};
use crate::post::Post;
use crate::system;
use crate::zeichner::GlutGrafik;

const KEIN_PROGRAMM: &str = "Diese App enthält kein Programm (assets/programm.pkarton fehlt).";

#[no_mangle]
pub extern "system" fn JNI_OnLoad(vm: *mut JavaVM, _: *mut c_void) -> jint {
    grenze(|| {
        system::protokolliere();
        // ohne Kern-Klasse lädt die Bibliothek nicht (Java meldet UnsatisfiedLinkError)
        anmelden(vm).map_or(-1, |_| JNI_VERSION_1_6)
    })
}

/// `static native boolean starte(AssetManager anlagen, String datenordner, String diagnose, boolean geoeffnet)`: startet das Programm beim ersten
/// Aufruf im Prozess; danach verbindet sich nur die neue Activity. `true`: der Lauf ist vorbei, neu starten ([`Lauf::verbinde`](crate::lauf::Lauf::verbinde)).
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Kern_starte(env: *mut JNIEnv, _k: jclass, anlagen: jobject, ordner: jstring, diagnose: jstring, geoeffnet: jboolean) -> jboolean {
    grenze(|| {
        let (l, neu) = lege_an(|| Post::neu(Box::new(wecke)));
        if !neu {
            return l.verbinde(geoeffnet);
        }
        let diagnose = rust_text(env, diagnose);
        if !diagnose.is_empty() {
            let diagnose = PathBuf::from(diagnose);
            system::protokoll_auch_nach(&diagnose.join("protokoll"));
            let _ = l.diagnose.set(diagnose);
        }
        // Verweis bleibt bis zum Prozessende: die eingeblendete Datei gehört dem AssetManager
        let anlagen = unsafe { ((**env).v1_6.NewGlobalRef)(env, anlagen) };
        let uebernahme = system::anlage(env, anlagen, c"uebernahme.json").map(|b| String::from_utf8_lossy(b).into_owned());
        match system::anlage(env, anlagen, c"programm.pkarton") {
            Some(p) => l.starte(p, Some(PathBuf::from(rust_text(env, ordner)).join("vorrat")), uebernahme, grafik),
            None => l.abbruch(KEIN_PROGRAMM),
        }
        false
    })
}

/// Läuft im Herd-Faden: Dort geht die Zeit bis zum nächsten Bild vor Hintergrundarbeit.
fn grafik() -> GlutGrafik {
    system::vorrang();
    GlutGrafik::default()
}

/// `static native void sichtbar(boolean an)`
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Kern_sichtbar(_env: *mut JNIEnv, _k: jclass, an: jboolean) {
    grenze(|| {
        if let Some(l) = lauf() {
            l.sichtbar(an);
        }
    })
}

thread_local! {
    static ZAHL: Cell<i64> = const { Cell::new(0) };
}

/// `static native void antwort(long nummer, String text)`: Antwort auf eine Frage aus `frage.rs`
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Kern_antwort(env: *mut JNIEnv, _k: jclass, nummer: jlong, text: jstring) {
    grenze(|| {
        if let Some(l) = lauf() {
            l.fragen.antwort(nummer, rust_text(env, text));
        }
    })
}

/// `static native int naechste()`: Art der nächsten Nachricht, 0 = Postfach leer; dazu `zahl()` und `text()`.
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Kern_naechste(_env: *mut JNIEnv, _k: jclass) -> jint {
    grenze(|| match lauf().and_then(|l| l.post.nimm()) {
        Some(n) => {
            ZAHL.with(|z| z.set(n.zahl));
            merke_text(n.text);
            n.art
        }
        None => 0,
    })
}

#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Kern_zahl(_env: *mut JNIEnv, _k: jclass) -> jlong {
    grenze(|| ZAHL.with(|z| z.get()))
}

/// Text zur letzten Antwort von `naechste()` bzw. `Konsole.holeStueck()`; leert den Zwischenspeicher.
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Kern_text(env: *mut JNIEnv, _k: jclass) -> jstring {
    grenze(|| Text(java_text(env, &gemerkter_text()))).0
}

struct Text(jstring);
impl Default for Text {
    fn default() -> Self {
        Text(std::ptr::null_mut())
    }
}
