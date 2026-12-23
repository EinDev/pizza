//! Herd-Fenster: JNI-Eingänge von `Fenster.java` (alle im UI-Faden). Der Ablauf steht in `zeichner.rs`.

use std::sync::mpsc;
use std::sync::Arc;
use std::time::Duration;

use jni_sys::{jboolean, jclass, jfloat, jint, jobject, jstring, JNIEnv};
use pizzahost::herd_fenster::w3c_tastenname;

use crate::jni::{grenze, rust_text};
use crate::lauf::lauf;
use crate::system::NativesFenster;
use crate::zeichner::{AnHerd, Tun};

/// So lange hält `surfaceDestroyed` den UI-Faden höchstens auf (Android meldet „reagiert nicht“ nach 5 s). Danach zeichnet
/// der Herd-Faden schlimmstenfalls noch in ein abgemeldetes Fenster – das meldet Fehler, stürzt aber nicht ab, weil
/// [`NativesFenster`] es festhält.
const WARTEN: Duration = Duration::from_secs(4);

fn an_herd(n: AnHerd) -> bool {
    lauf().is_some_and(|l| l.an_herd(n))
}

fn tun(t: Tun) {
    an_herd(AnHerd::Tun(t));
}

/// `static native void verbinde()`: neue Ansicht; Titel und Mausfang kommen noch einmal
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_verbinde(_env: *mut JNIEnv, _k: jclass) {
    grenze(|| {
        an_herd(AnHerd::Verbinde);
    })
}

/// `static native void flaeche(Surface s, int breite, int hoehe)`: neue Fläche
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_flaeche(env: *mut JNIEnv, _k: jclass, surface: jobject, b: jint, h: jint) {
    grenze(|| {
        if let Some(f) = NativesFenster::aus_java(env, surface) {
            an_herd(AnHerd::Flaeche(Arc::new(f), (b.max(1) as u32, h.max(1) as u32)));
        }
    })
}

/// `static native void groesse(int breite, int hoehe)`
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_groesse(_env: *mut JNIEnv, _k: jclass, b: jint, h: jint) {
    grenze(|| {
        an_herd(AnHerd::Groesse(b.max(1) as u32, h.max(1) as u32));
    })
}

/// `static native void flaecheWeg()`: kehrt zurück, wenn niemand mehr auf die Fläche zeichnet
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_flaecheWeg(_env: *mut JNIEnv, _k: jclass) {
    grenze(|| {
        let (tx, rx) = mpsc::channel();
        if an_herd(AnHerd::FlaecheWeg(tx)) {
            let _ = rx.recv_timeout(WARTEN);
        }
    })
}

/// `static native void schliessen()`: Zurück-Taste → `geschlossen` ans Programm
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_schliessen(_env: *mut JNIEnv, _k: jclass) {
    grenze(|| {
        an_herd(AnHerd::Schliessen);
    })
}

/// `static native void zeiger(float x, float y)` (Pixel der Fläche)
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_zeiger(_env: *mut JNIEnv, _k: jclass, x: jfloat, y: jfloat) {
    grenze(|| tun(Tun::Zeiger(x as f64, y as f64)))
}

/// `static native void knopf(int bit, boolean unten)` (1 links bzw. Finger, 2 rechts, 4 Mitte)
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_knopf(_env: *mut JNIEnv, _k: jclass, bit: jint, unten: jboolean) {
    grenze(|| tun(Tun::Knopf(bit as u32, unten)))
}

/// `static native void bewegung(float dx, float dy)`: Rohbewegung zum Umsehen
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_bewegung(_env: *mut JNIEnv, _k: jclass, dx: jfloat, dy: jfloat) {
    grenze(|| tun(Tun::Bewegung(dx as f64, dy as f64)))
}

/// `static native void rad(float rasten)` (positiv = zum Nutzer hin)
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_rad(_env: *mut JNIEnv, _k: jclass, r: jfloat) {
    grenze(|| tun(Tun::Rad(r as f64)))
}

/// `static native void gefangen(boolean an)`
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_gefangen(_env: *mut JNIEnv, _k: jclass, an: jboolean) {
    grenze(|| tun(Tun::Gefangen(an)))
}

/// `static native void loslassen()`
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_loslassen(_env: *mut JNIEnv, _k: jclass) {
    grenze(|| tun(Tun::Loslassen))
}

/// `static native void taste(String name, boolean unten)`: `name` wie `KeyboardEvent.key` im Browser (`a`, `ArrowLeft`)
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_taste(env: *mut JNIEnv, _k: jclass, name: jstring, unten: jboolean) {
    grenze(|| {
        let n = rust_text(env, name);
        let deutsch = match n.as_str() {
            " " => Some("Leertaste".to_string()),
            z if z.chars().count() == 1 => Some(n),
            _ => w3c_tastenname(&n),
        };
        if let Some(d) = deutsch {
            tun(Tun::Taste(d, unten));
        }
    })
}
