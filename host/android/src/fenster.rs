//! Herd-Fenster: JNI-Eingänge von `Fenster.java` (alle im UI-Faden). Der Ablauf steht in `zeichner.rs`.

use std::cell::RefCell;
use std::sync::atomic::Ordering;
use std::sync::mpsc;
use std::sync::Arc;
use std::time::Duration;

use jni_sys::{jboolean, jclass, jfloat, jfloatArray, jint, jintArray, jlong, jobject, jstring, JNIEnv};
use pizzahost::herd_fenster::w3c_tastenname;

use crate::jni::{grenze, rust_text};
use crate::lage::spielfeld;
use crate::lauf::lauf;
use crate::steuerung::{Finger, Fingermaus, Steuerung};
use crate::system::NativesFenster;
use crate::zeichner::{AnHerd, Tun};

/// So lange hält `surfaceDestroyed` den UI-Faden höchstens auf (Android meldet „reagiert nicht“ nach 5 s). Danach zeichnet
/// der Herd-Faden schlimmstenfalls noch in ein abgemeldetes Fenster – das meldet Fehler, stürzt aber nicht ab, weil
/// [`NativesFenster`] es festhält; an [`Lauf::abgemeldet`](crate::lauf::Lauf) erkennt er, dass sie nichts bedeuten.
const WARTEN: Duration = Duration::from_secs(4);

fn an_herd(n: AnHerd) -> bool {
    lauf().is_some_and(|l| l.an_herd(n))
}

fn tun(t: Tun) {
    an_herd(AnHerd::Tun(t));
}

/// Handy-Steuerung und Mausfang der Ansicht, die gerade da ist (alles im UI-Faden).
#[derive(Default)]
struct Bedienung {
    steuerung: Option<Steuerung>,
    /// Finger, solange es sie nicht gibt; kennt auch die Lage des Spielfelds
    finger: Fingermaus,
    /// Die Maus ist gefangen (`requestPointerCapture`)
    maus: bool,
}
thread_local! {
    static BEDIENUNG: RefCell<Bedienung> = RefCell::default();
}

/// Ändert die Bedienung und meldet dem Programm, wenn dadurch der Mausfang beginnt oder endet: gefangen ist er durch die Maus
/// oder seit der ersten Berührung der Handy-Steuerung.
fn bediene<T>(was: impl FnOnce(&mut Bedienung) -> (T, Vec<Tun>)) -> T {
    BEDIENUNG.with_borrow_mut(|b| {
        let gefangen = |b: &Bedienung| b.maus || b.steuerung.as_ref().is_some_and(|s| s.gefangen());
        let vorher = gefangen(b);
        let (t, eingaben) = was(b);
        eingaben.into_iter().filter(|e| !matches!(e, Tun::Gefangen(_))).for_each(tun);
        if gefangen(b) != vorher {
            tun(Tun::Gefangen(!vorher));
        }
        t
    })
}

/// `static native void lage(int breite, int hoehe, int links, int oben, int rechts, int unten, float seiten, float dichte, int[] aus)`:
/// Lage der Fläche in der Ansicht und Größe ihres Bildpuffers → `aus` = x, y, Breite, Höhe, Pufferbreite, Pufferhöhe (Pixel).
/// Die Steuerung erfährt dabei ihre Größe.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "system" fn Java_pizza_huelle_Fenster_lage(env: *mut JNIEnv, _k: jclass, b: jint, h: jint, links: jint, oben: jint, rechts: jint, unten: jint, seiten: jfloat, dichte: jfloat, aus: jintArray) {
    grenze(|| {
        let rand = [links, oben, rechts, unten];
        let l = spielfeld((b, h), rand, seiten as f64, dichte as f64);
        let z = [l.x, l.y, l.breite, l.hoehe, l.puffer.0, l.puffer.1];
        unsafe { ((**env).v1_6.SetIntArrayRegion)(env, aus, 0, z.len() as jint, z.as_ptr()) };
        BEDIENUNG.with_borrow_mut(|bed| {
            bed.finger.lege(l, dichte.max(0.1) as f64);
            if let Some(s) = &mut bed.steuerung {
                let d = dichte.max(0.1) as f64;
                s.lege((b as f64 / d, h as f64 / d), rand.map(|x| x as f64 / d));
            }
        });
    })
}

/// `static native void steuerung(boolean an, boolean springen)`: Handy-Steuerung neu beginnen bzw. entfernen
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_steuerung(_env: *mut JNIEnv, _k: jclass, an: jboolean, springen: jboolean) {
    grenze(|| {
        bediene(|b| {
            // ein Finger, der bis eben die Maus war, ist es nicht mehr
            let mut los = b.finger.los();
            los.extend(b.steuerung.take().map(|mut s| s.los()).unwrap_or_default());
            b.steuerung = an.then(|| Steuerung::neu(springen));
            ((), los)
        })
    })
}

/// `static native void finger(int was, int id, float x, float y, long zeit)`: ein Finger (logische Pixel der
/// Ansicht, Millisekunden) auf der Handy-Steuerung, ohne sie als Maus; `was` wie [`Finger`]
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_finger(_env: *mut JNIEnv, _k: jclass, was: jint, id: jint, x: jfloat, y: jfloat, zeit: jlong) {
    grenze(|| {
        let was = match was {
            0 => Finger::Unten,
            1 => Finger::Bewegt,
            2 => Finger::Hoch,
            _ => Finger::Abbruch,
        };
        let (x, y) = (x as f64, y as f64);
        bediene(|b| {
            let t = match &mut b.steuerung {
                Some(s) => s.finger(was, id, x, y, zeit),
                None => b.finger.finger(was, id, x, y),
            };
            ((), t)
        })
    })
}

/// `static native void steuerungsbild(float[] aus)`: was `Steuerung.java` zeichnet (logische Pixel) → Knüppel x, y, Knauf-Versatz x, y,
/// Sprint, Sprungknopf x, y (−1 = keiner), Sprungknopf gedrückt
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_steuerungsbild(env: *mut JNIEnv, _k: jclass, aus: jfloatArray) {
    grenze(|| {
        let b = BEDIENUNG.with_borrow(|b| b.steuerung.as_ref().map(|s| s.bild()).unwrap_or_default());
        let s = b.sprung.unwrap_or((-1.0, -1.0));
        let ja = |x: bool| if x { 1.0 } else { 0.0 };
        let z = [b.knueppel.0, b.knueppel.1, b.knauf.0, b.knauf.1, ja(b.sprint), s.0, s.1, ja(b.sprung_unten)].map(|x| x as jfloat);
        unsafe { ((**env).v1_6.SetFloatArrayRegion)(env, aus, 0, z.len() as jint, z.as_ptr()) };
    })
}

/// `static native void verbinde()`: neue Ansicht; Spielfeld, Titel und Mausfang kommen noch einmal
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_verbinde(_env: *mut JNIEnv, _k: jclass) {
    grenze(|| {
        // Finger und gefangene Maus der alten Ansicht gibt es nicht mehr
        bediene(|b| (*b = Bedienung::default(), Vec::new()));
        tun(Tun::Loslassen);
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
        if let Some(l) = lauf() {
            l.abgemeldet.fetch_add(1, Ordering::SeqCst);
        }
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

/// `static native void zeiger(float x, float y)`: Lage der Maus (Gerätepixel der Ansicht)
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_zeiger(_env: *mut JNIEnv, _k: jclass, x: jfloat, y: jfloat) {
    grenze(|| bediene(|b| ((), b.finger.zeiger(x as f64, y as f64).into_iter().collect())))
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

/// `static native void gefangen(boolean an)`: die Maus (nicht die Handy-Steuerung) ist gefangen bzw. frei
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_gefangen(_env: *mut JNIEnv, _k: jclass, an: jboolean) {
    grenze(|| bediene(|b| (b.maus = an, Vec::new())))
}

/// `static native void loslassen()`: alle Tasten, Knöpfe und Finger
#[no_mangle]
pub extern "system" fn Java_pizza_huelle_Fenster_loslassen(_env: *mut JNIEnv, _k: jclass) {
    grenze(|| {
        bediene(|b| {
            b.finger.los();
            ((), b.steuerung.as_mut().map(|s| s.los()).unwrap_or_default())
        });
        tun(Tun::Loslassen)
    })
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
