//! Android: AAudio aus `libaaudio.so` per `dlopen` (Android 8.0+; Funktionen aus Android 9 nur, wenn es sie gibt).
//!
//! **Zwei Fäden.** Der Echtzeit-Faden von AAudio ruft [`daten`] und mischt darin sofort ([`Wiedergabe::block_echtzeit`]) – ohne
//! Zwischenpuffer, deshalb die kurze Verzögerung. Der Faden `klang` ([`spiele`]) öffnet und schließt den Strom und schläft sonst.
//!
//! - **Rate:** die des Geräts (kein Umrechnen im System, das kostete den schnellen Weg); der Mischer rechnet darauf um.
//! - **Verzögerung:** exklusiv und `LOW_LATENCY`, wo das Gerät es kann; der Puffer beginnt mit zwei Stößen (bursts) und wächst bei
//!   jedem Aussetzer um einen.
//! - **Pause** (App verdeckt): 30 ms ausblenden, Strom schließen. Zurück: neu öffnen, einblenden, an derselben Stelle weiter.
//! - **Gerät weg** (Kopfhörer gezogen, Bluetooth): AAudio beendet den Strom, sofort geht es auf dem neuen Ausgabegerät weiter.
//! - **Kein Gerät:** eine Meldung, dann laufen die Spuren still nach der Uhr weiter; alle paar Sekunden ein neuer Versuch.

use core::ffi::{c_char, c_void, CStr};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::ptr::null_mut;
use std::sync::atomic::{fence, AtomicBool, AtomicI32, AtomicPtr, AtomicU32, Ordering};
use std::sync::Arc;
use std::thread::{self, Thread};
use std::time::{Duration, Instant};

use super::Wiedergabe;

// Werte aus <aaudio/AAudio.h>
const OK: i32 = 0;
const FORMAT_FLOAT: i32 = 2;
const EXKLUSIV: i32 = 0;
const LOW_LATENCY: i32 = 12;
const USAGE_GAME: i32 = 14;
const WEITER: i32 = 0;
const AUFHOEREN: i32 = 1;

type Bauer = c_void;
type Strom = c_void;
type Daten = extern "C" fn(*mut Strom, *mut c_void, *mut c_void, i32) -> i32;
type Fehler = extern "C" fn(*mut Strom, *mut c_void, i32);
type Setze = unsafe extern "C" fn(*mut Bauer, i32);
type Frage = unsafe extern "C" fn(*mut Strom) -> i32;

/// Die benutzten Funktionen von AAudio (Tests setzen ein nachgebildetes Gerät ein).
struct Api {
    text: unsafe extern "C" fn(i32) -> *const c_char,
    bauer: unsafe extern "C" fn(*mut *mut Bauer) -> i32,
    bauer_weg: Frage,
    kanaele: Setze,
    format: Setze,
    teilen: Setze,
    leistung: Setze,
    /// erst ab Android 9
    zweck: Option<Setze>,
    bei_daten: unsafe extern "C" fn(*mut Bauer, Daten, *mut c_void),
    bei_fehler: unsafe extern "C" fn(*mut Bauer, Fehler, *mut c_void),
    oeffne: unsafe extern "C" fn(*mut Bauer, *mut *mut Strom) -> i32,
    starte: Frage,
    halte: Frage,
    schliesse: Frage,
    rate: Frage,
    stoss: Frage,
    platz: Frage,
    puffer: Frage,
    setze_puffer: unsafe extern "C" fn(*mut Strom, i32) -> i32,
    aussetzer: Frage,
}

impl Api {
    #[cfg(target_os = "android")]
    fn lade() -> Result<Api, String> {
        extern "C" {
            fn dlopen(name: *const c_char, flags: i32) -> *mut c_void;
            fn dlsym(h: *mut c_void, name: *const c_char) -> *mut c_void;
        }
        // SAFETY: Namen und Signaturen wie in <aaudio/AAudio.h>; die Bibliothek bleibt bis zum Prozessende geladen.
        unsafe {
            let lib = dlopen(c"libaaudio.so".as_ptr(), 2);
            if lib.is_null() {
                return Err("libaaudio.so fehlt".into());
            }
            macro_rules! f {
                ($name:literal) => {{
                    let p = dlsym(lib, $name.as_ptr());
                    if p.is_null() {
                        return Err(format!("{} fehlt in libaaudio.so", $name.to_string_lossy()));
                    }
                    core::mem::transmute(p)
                }};
            }
            let zweck = dlsym(lib, c"AAudioStreamBuilder_setUsage".as_ptr());
            Ok(Api {
                text: f!(c"AAudio_convertResultToText"),
                bauer: f!(c"AAudio_createStreamBuilder"),
                bauer_weg: f!(c"AAudioStreamBuilder_delete"),
                kanaele: f!(c"AAudioStreamBuilder_setChannelCount"),
                format: f!(c"AAudioStreamBuilder_setFormat"),
                teilen: f!(c"AAudioStreamBuilder_setSharingMode"),
                leistung: f!(c"AAudioStreamBuilder_setPerformanceMode"),
                zweck: (!zweck.is_null()).then(|| core::mem::transmute::<*mut c_void, Setze>(zweck)),
                bei_daten: f!(c"AAudioStreamBuilder_setDataCallback"),
                bei_fehler: f!(c"AAudioStreamBuilder_setErrorCallback"),
                oeffne: f!(c"AAudioStreamBuilder_openStream"),
                starte: f!(c"AAudioStream_requestStart"),
                halte: f!(c"AAudioStream_requestStop"),
                schliesse: f!(c"AAudioStream_close"),
                rate: f!(c"AAudioStream_getSampleRate"),
                stoss: f!(c"AAudioStream_getFramesPerBurst"),
                platz: f!(c"AAudioStream_getBufferCapacityInFrames"),
                puffer: f!(c"AAudioStream_getBufferSizeInFrames"),
                setze_puffer: f!(c"AAudioStream_setBufferSizeInFrames"),
                aussetzer: f!(c"AAudioStream_getXRunCount"),
            })
        }
    }
}

/// Was die Rückrufe von AAudio sehen. Lebt bis zum Prozessende: auf manchen Geräten kommt noch nach dem Schließen ein Rückruf.
struct Anschluss {
    w: Arc<Wiedergabe>,
    api: Api,
    faden: Thread,
    /// der gültige Strom; andere bekommen Stille
    strom: AtomicPtr<Strom>,
    verloren: AtomicBool,
    /// abgeholte Blöcke (läuft über)
    bloecke: AtomicU32,
    aussetzer: AtomicI32,
}

/// Der Echtzeit-Faden holt `frames` Frames ab.
extern "C" fn daten(strom: *mut Strom, a: *mut c_void, puffer: *mut c_void, frames: i32) -> i32 {
    // SAFETY: `a` ist der geleakte Anschluss, `puffer` fasst laut AAudio `frames` Frames zu zwei f32.
    let (a, puf) = unsafe { (&*(a as *const Anschluss), core::slice::from_raw_parts_mut(puffer as *mut f32, 2 * frames.max(0) as usize)) };
    if a.strom.load(Ordering::Acquire) != strom {
        puf.fill(0.0);
        return AUFHOEREN;
    }
    a.bloecke.fetch_add(1, Ordering::Relaxed);
    if catch_unwind(AssertUnwindSafe(|| a.w.block_echtzeit(puf))).is_err() {
        // steht im Protokoll; über die C-Grenze darf sie nicht
        puf.fill(0.0);
        a.verloren.store(true, Ordering::Release);
        a.faden.unpark();
        return AUFHOEREN;
    }
    // Aussetzer: einen Stoß mehr puffern. AAudio erlaubt diese Aufrufe hier ausdrücklich.
    // SAFETY: `strom` ist offen, solange sein Rückruf läuft.
    unsafe {
        let n = (a.api.aussetzer)(strom);
        if n > a.aussetzer.swap(n, Ordering::Relaxed) {
            (a.api.setze_puffer)(strom, ((a.api.puffer)(strom) + (a.api.stoss)(strom)).min((a.api.platz)(strom)));
        }
    }
    WEITER
}

/// AAudio meldet das Ende des Stroms (eigener Faden, der ihn nicht schließen darf).
extern "C" fn fehler(strom: *mut Strom, a: *mut c_void, _grund: i32) {
    // SAFETY: siehe `daten`
    let a = unsafe { &*(a as *const Anschluss) };
    if a.strom.load(Ordering::Acquire) == strom {
        a.verloren.store(true, Ordering::Release);
        a.faden.unpark();
    }
}

impl Anschluss {
    fn pruefe(&self, r: i32) -> Result<(), String> {
        if r == OK {
            return Ok(());
        }
        // SAFETY: AAudio liefert einen festen C-Text (oder null).
        let t = unsafe {
            let p = (self.api.text)(r);
            if p.is_null() { "?".into() } else { CStr::from_ptr(p).to_string_lossy() }
        };
        Err(format!("kein Audiogerät (AAudio: {t}, {r})"))
    }

    /// Öffnet und startet einen Strom auf dem aktuellen Ausgabegerät.
    fn oeffne(&'static self, unterbrochen: bool) -> Result<(), String> {
        let ich = self as *const Anschluss as *mut c_void;
        let api = &self.api;
        // SAFETY: Reihenfolge und Werte nach <aaudio/AAudio.h>; den Bauer sieht nur dieser Aufruf.
        unsafe {
            let mut b = null_mut();
            self.pruefe((api.bauer)(&mut b))?;
            (api.kanaele)(b, 2);
            (api.format)(b, FORMAT_FLOAT);
            (api.teilen)(b, EXKLUSIV);
            (api.leistung)(b, LOW_LATENCY);
            if let Some(f) = api.zweck {
                f(b, USAGE_GAME);
            }
            (api.bei_daten)(b, daten, ich);
            (api.bei_fehler)(b, fehler, ich);
            let mut s = null_mut();
            let r = (api.oeffne)(b, &mut s);
            (api.bauer_weg)(b);
            self.pruefe(r)?;
            let rate = (api.rate)(s);
            if rate <= 0 {
                (api.schliesse)(s);
                return Err(format!("kein Audiogerät (AAudio meldet {rate} Hz)"));
            }
            (api.setze_puffer)(s, (2 * (api.stoss)(s)).min((api.platz)(s)));
            {
                let mut m = self.w.mischer();
                if let Some(z) = &self.w.zulauf {
                    z.leere_in(&mut m);
                    m.neuer_strom(rate as f64, unterbrochen);
                    z.verbuche(&mut m);
                    z.still.store(false, Ordering::Release);
                }
            }
            self.aussetzer.store(0, Ordering::Relaxed);
            self.verloren.store(false, Ordering::Release);
            self.strom.store(s, Ordering::Release);
            let r = self.pruefe((api.starte)(s));
            if r.is_err() {
                self.schliesse();
            }
            r
        }
    }

    fn schliesse(&self) {
        let s = self.strom.load(Ordering::Acquire);
        if s.is_null() {
            return;
        }
        // SAFETY: Nur dieser Faden schließt, und genau einmal. Kurz warten, weil ältere Geräte nach dem Anhalten noch einen
        // Rückruf schicken.
        unsafe {
            (self.api.halte)(s);
            thread::sleep(Duration::from_millis(10));
            self.strom.store(null_mut(), Ordering::Release);
            (self.api.schliesse)(s);
        }
    }

    /// Wartet, bis der Echtzeit-Faden ausgeblendet hat und der Puffer mit dem Ausklang gespielt ist. `false`: Inzwischen soll es
    /// weitergehen (Activity neu, kurz verdeckt) – der Strom bleibt offen, der Echtzeit-Faden blendet von selbst wieder ein.
    /// `true`: Er bleibt still, bis `schliesst` zurückgenommen ist. Sonst spielte ein Ende der Pause in diesem Augenblick noch
    /// Blöcke auf dem alten Strom an, und der neue setzte wieder bei null ein – ein Knacken.
    fn blende_aus(&self) -> bool {
        self.schliesst(true);
        let zu = self.warte_auf_stille();
        if !zu {
            self.schliesst(false);
        }
        zu
    }

    fn schliesst(&self, ja: bool) {
        if let Some(z) = &self.w.zulauf {
            z.schliesst.store(ja, Ordering::Release);
        }
    }

    fn warte_auf_stille(&self) -> bool {
        // ein `still` von der vorigen Pause zählt nicht; der Echtzeit-Faden setzt es mit jedem Block
        if let Some(z) = &self.w.zulauf {
            z.still.store(false, Ordering::Release);
        }
        let bis = Instant::now() + Duration::from_millis(200);
        let still = || self.w.zulauf.as_ref().is_none_or(|z| z.still.load(Ordering::Acquire));
        while !still() && !self.verloren.load(Ordering::Acquire) && Instant::now() < bis {
            if !self.w.soll_ruhen() {
                return false;
            }
            thread::sleep(Duration::from_millis(5));
        }
        // SAFETY: der Strom ist noch offen (`schliesse` folgt erst)
        let ms = unsafe {
            let s = self.strom.load(Ordering::Acquire);
            (self.api.puffer)(s) as i64 * 1000 / (self.api.rate)(s).max(1) as i64
        };
        thread::sleep(Duration::from_millis(ms.clamp(0, 100) as u64));
        self.w.soll_ruhen()
    }
}

/// Nächster Versuch nach einem Fehlschlag; höchstens so lange.
const WARTE_MIN: Duration = Duration::from_millis(250);
const WARTE_MAX: Duration = Duration::from_secs(4);
/// So lange muss ein Strom gehalten haben, damit nach seinem Ende sofort der nächste folgt.
const GEHALTEN: Duration = Duration::from_secs(2);
/// Holt ein offener Strom so lange nichts ab, gilt er als verloren.
const STEHT: Duration = Duration::from_secs(4);

/// Faden `klang`: läuft bis zum Programmende.
#[cfg(target_os = "android")]
pub fn spiele(w: &Arc<Wiedergabe>, _halt: &AtomicBool) -> Result<(), String> {
    lauf(w, Api::lade().inspect_err(|_| w.verstumme())?);
    Ok(())
}

fn lauf(w: &Arc<Wiedergabe>, api: Api) {
    let a: &'static Anschluss = Box::leak(Box::new(Anschluss {
        w: w.clone(),
        api,
        faden: thread::current(),
        strom: AtomicPtr::new(null_mut()),
        verloren: AtomicBool::new(false),
        bloecke: AtomicU32::new(0),
        aussetzer: AtomicI32::new(0),
    }));
    let _ = w.wecker.set(thread::current());
    // Gegenstück in `wecke_geraet`: entweder sieht jener den Wecker oder dieser Faden schon den neuen Stand
    fence(Ordering::SeqCst);
    let mut offen: Option<Instant> = None;
    let mut unterbrochen = false;
    let mut gemeldet = false;
    let (mut warte, mut versuch) = (Duration::ZERO, Instant::now());
    let mut uhr = Uhr::neu();
    let mut zuletzt = (0, Instant::now());
    loop {
        if w.soll_ruhen() {
            if offen.is_some() {
                if !a.blende_aus() {
                    continue;
                }
                a.schliesse();
                a.schliesst(false);
                offen = None;
                unterbrochen = true;
            }
            if w.halt.load(Ordering::Acquire) {
                break;
            }
            if let Some(z) = &w.zulauf {
                z.ziehe_nach(&mut w.mischer());
            }
            // `pausiere`, `ende` und neue Aufträge wecken
            thread::park();
            (warte, versuch, uhr) = (Duration::ZERO, Instant::now(), Uhr::neu());
            continue;
        }
        if let Some(seit) = offen {
            let n = a.bloecke.load(Ordering::Relaxed);
            if n != zuletzt.0 {
                zuletzt = (n, Instant::now());
            }
            if !a.verloren.load(Ordering::Acquire) && zuletzt.1.elapsed() < STEHT {
                thread::park_timeout(Duration::from_secs(1));
                continue;
            }
            offen = None;
            unterbrochen = true;
            a.schliesse();
            if seit.elapsed() >= GEHALTEN {
                (warte, gemeldet) = (Duration::ZERO, false);
            } else {
                warte = (warte * 2).clamp(WARTE_MIN, WARTE_MAX);
            }
            (versuch, uhr) = (Instant::now() + warte, Uhr::neu());
        } else if Instant::now() >= versuch {
            match a.oeffne(unterbrochen) {
                Ok(()) => {
                    offen = Some(Instant::now());
                    zuletzt = (a.bloecke.load(Ordering::Relaxed), Instant::now());
                }
                Err(grund) => {
                    if !std::mem::replace(&mut gemeldet, true) {
                        eprintln!("Kein Ton: {grund} – das Programm läuft stumm weiter.");
                    }
                    warte = (warte * 2).clamp(WARTE_MIN, WARTE_MAX);
                    versuch = Instant::now() + warte;
                }
            }
        } else {
            // was hier stumm vorbeizieht, setzt später mitten im Klang ein
            unterbrochen = true;
            uhr.weiter(w);
            thread::park_timeout(Duration::from_millis(20));
        }
    }
    w.verstumme();
}

/// Ohne Gerät: die Spuren rücken nach der Uhr vor, damit sie enden und nach der Rückkehr des Geräts an der richtigen Stelle sind.
struct Uhr(Instant);

impl Uhr {
    fn neu() -> Uhr {
        Uhr(Instant::now())
    }
    fn weiter(&mut self, w: &Wiedergabe) {
        let mut puf = [0f32; 2 * 480];
        // nach einem Stillstand (Gerät schlief) nicht alles nachholen
        if self.0.elapsed() > Duration::from_secs(1) {
            *self = Uhr::neu();
        }
        let rate = w.mischer().rate;
        while self.0.elapsed().as_secs_f64() * rate >= 480.0 {
            w.block_echtzeit(&mut puf);
            self.0 += Duration::from_secs_f64(480.0 / rate);
        }
    }
}

#[cfg(test)]
mod tests {
    //! Der ganze Ablauf auf einem nachgebildeten AAudio: ein Faden je Strom ruft `daten` alle paar Millisekunden.
    use super::*;
    use crate::wiedergabe::{pruef, Ziel};
    use std::sync::atomic::AtomicUsize;
    use std::sync::{Mutex, MutexGuard};
    use std::thread::JoinHandle;

    const STOSS: usize = 96;

    /// Das nachgebildete Gerät (eines je Prozess, Tests nacheinander).
    struct Geraet {
        da: AtomicBool,
        rate: AtomicI32,
        geoeffnet: AtomicUsize,
        offen: AtomicUsize,
        aussetzer: AtomicI32,
        puffer: AtomicI32,
        /// Rückrufe, in denen Speicher angefordert oder freigegeben wurde
        speicher: AtomicUsize,
        gespielt: Mutex<Vec<f32>>,
    }
    static G: Geraet = Geraet {
        da: AtomicBool::new(true),
        rate: AtomicI32::new(48_000),
        geoeffnet: AtomicUsize::new(0),
        offen: AtomicUsize::new(0),
        aussetzer: AtomicI32::new(0),
        puffer: AtomicI32::new(0),
        speicher: AtomicUsize::new(0),
        gespielt: Mutex::new(Vec::new()),
    };
    static NACHEINANDER: Mutex<()> = Mutex::new(());
    /// wer beim nächsten `halte` weiterspielt
    static BEIM_HALTEN: Mutex<Option<Arc<Wiedergabe>>> = Mutex::new(None);

    #[derive(Default)]
    struct FBauer {
        daten: Option<Daten>,
        fehler: Option<Fehler>,
        a: usize,
        werte: Vec<i32>,
    }
    struct FStrom {
        b: FBauer,
        halt: Arc<AtomicBool>,
        faden: Option<JoinHandle<()>>,
    }
    fn gespielt() -> MutexGuard<'static, Vec<f32>> {
        G.gespielt.lock().unwrap_or_else(|e| e.into_inner())
    }

    unsafe extern "C" fn text(_: i32) -> *const c_char {
        c"AAUDIO_ERROR_UNAVAILABLE".as_ptr()
    }
    unsafe extern "C" fn bauer(b: *mut *mut Bauer) -> i32 {
        unsafe { *b = Box::into_raw(Box::<FBauer>::default()) as *mut Bauer };
        OK
    }
    unsafe extern "C" fn bauer_weg(b: *mut Bauer) -> i32 {
        drop(unsafe { Box::from_raw(b as *mut FBauer) });
        OK
    }
    unsafe extern "C" fn setze(b: *mut Bauer, w: i32) {
        unsafe { &mut *(b as *mut FBauer) }.werte.push(w);
    }
    unsafe extern "C" fn bei_daten(b: *mut Bauer, f: Daten, a: *mut c_void) {
        let b = unsafe { &mut *(b as *mut FBauer) };
        (b.daten, b.a) = (Some(f), a as usize);
    }
    unsafe extern "C" fn bei_fehler(b: *mut Bauer, f: Fehler, _: *mut c_void) {
        unsafe { &mut *(b as *mut FBauer) }.fehler = Some(f);
    }
    unsafe extern "C" fn oeffne(b: *mut Bauer, s: *mut *mut Strom) -> i32 {
        if !G.da.load(Ordering::SeqCst) {
            return -889;
        }
        let b = std::mem::take(unsafe { &mut *(b as *mut FBauer) });
        assert_eq!(b.werte, [2, FORMAT_FLOAT, EXKLUSIV, LOW_LATENCY, USAGE_GAME]);
        G.geoeffnet.fetch_add(1, Ordering::SeqCst);
        G.offen.fetch_add(1, Ordering::SeqCst);
        unsafe { *s = Box::into_raw(Box::new(FStrom { b, halt: Arc::default(), faden: None })) as *mut Strom };
        OK
    }
    unsafe extern "C" fn starte(s: *mut Strom) -> i32 {
        let ich = s as usize;
        let f = unsafe { &mut *(s as *mut FStrom) };
        let (daten, fehler, a, halt) = (f.b.daten.unwrap(), f.b.fehler.unwrap(), f.b.a, f.halt.clone());
        f.faden = Some(thread::spawn(move || {
            let (s, a) = (ich as *mut Strom, a as *mut c_void);
            let mut puf = [9f32; 2 * STOSS];
            while !halt.load(Ordering::SeqCst) {
                if !G.da.load(Ordering::SeqCst) {
                    return fehler(s, a, -899);
                }
                let vorher = pruef::speicher();
                let r = daten(s, a, puf.as_mut_ptr() as *mut c_void, STOSS as i32);
                if pruef::speicher() != vorher {
                    G.speicher.fetch_add(1, Ordering::SeqCst);
                }
                gespielt().extend(puf);
                if r != WEITER {
                    return;
                }
                thread::sleep(Duration::from_millis(1));
            }
        }));
        OK
    }
    unsafe extern "C" fn halte(s: *mut Strom) -> i32 {
        // Die Pause endet genau jetzt, und das Gerät holt noch ein paar Blöcke ab
        if let Some(w) = BEIM_HALTEN.lock().unwrap_or_else(|e| e.into_inner()).take() {
            w.pausiere(false);
            thread::sleep(Duration::from_millis(20));
        }
        unsafe { &*(s as *mut FStrom) }.halt.store(true, Ordering::SeqCst);
        OK
    }
    unsafe extern "C" fn schliesse(s: *mut Strom) -> i32 {
        let mut f = unsafe { Box::from_raw(s as *mut FStrom) };
        if let Some(f) = f.faden.take() {
            f.join().unwrap();
        }
        G.offen.fetch_sub(1, Ordering::SeqCst);
        OK
    }
    unsafe extern "C" fn rate(_: *mut Strom) -> i32 {
        G.rate.load(Ordering::SeqCst)
    }
    unsafe extern "C" fn stoss(_: *mut Strom) -> i32 {
        STOSS as i32
    }
    unsafe extern "C" fn platz(_: *mut Strom) -> i32 {
        4 * STOSS as i32
    }
    unsafe extern "C" fn puffer(_: *mut Strom) -> i32 {
        G.puffer.load(Ordering::SeqCst)
    }
    unsafe extern "C" fn setze_puffer(_: *mut Strom, n: i32) -> i32 {
        G.puffer.store(n, Ordering::SeqCst);
        n
    }
    unsafe extern "C" fn aussetzer(_: *mut Strom) -> i32 {
        G.aussetzer.load(Ordering::SeqCst)
    }
    fn api() -> Api {
        Api {
            text,
            bauer,
            bauer_weg,
            kanaele: setze,
            format: setze,
            teilen: setze,
            leistung: setze,
            zweck: Some(setze),
            bei_daten,
            bei_fehler,
            oeffne,
            starte,
            halte,
            schliesse,
            rate,
            stoss,
            platz,
            puffer,
            setze_puffer,
            aussetzer,
        }
    }

    /// Ein Lauf mit dem nachgebildeten Gerät statt eines echten.
    struct Probe {
        w: Arc<Wiedergabe>,
        _allein: MutexGuard<'static, ()>,
    }
    fn probe(da: bool) -> Probe {
        let allein = NACHEINANDER.lock().unwrap_or_else(|e| e.into_inner());
        G.da.store(da, Ordering::SeqCst);
        G.rate.store(48_000, Ordering::SeqCst);
        G.aussetzer.store(0, Ordering::SeqCst);
        for z in [&G.geoeffnet, &G.speicher] {
            z.store(0, Ordering::SeqCst);
        }
        gespielt().clear();
        let w = Wiedergabe::mit(Ziel::Geraet, true);
        // sonst öffnete das erste Ereignis das Gerät dieses Rechners
        w.gestartet.store(true, Ordering::Relaxed);
        let w2 = w.clone();
        *w.faden.lock().unwrap() = Some(thread::spawn(move || lauf(&w2, api())));
        Probe { w, _allein: allein }
    }
    impl Drop for Probe {
        fn drop(&mut self) {
            self.w.pausiere(true);
            self.w.ende();
            if !thread::panicking() {
                assert_eq!(G.offen.load(Ordering::SeqCst), 0, "jeder Strom ist geschlossen");
                assert_eq!(G.speicher.load(Ordering::SeqCst), 0, "Speicherverwaltung im Echtzeit-Faden");
            }
        }
    }
    impl Probe {
        /// Gleichspannung 0,5 (nach Panorama und Gesamtlautstärke rund 0,28) – jede Blende ist direkt zu sehen
        fn spiele(&self, spur: u32, sekunden: f64, schleife: bool) {
            let p = vec![16_384i16; (sekunden * 48_000.0) as usize];
            let j = format!("{{\"art\":\"spiele\",\"spur\":{spur},\"klang\":\"g{sekunden}\",\"lautstaerke\":1,\"tonhoehe\":1,\"panorama\":0,\"schleife\":{schleife}}}");
            self.w.ereignis(&j, Some((&p, 48_000, 1)));
        }
    }
    fn bis(was: &str, f: impl Fn() -> bool) {
        let t = Instant::now();
        while !f() {
            assert!(t.elapsed() < Duration::from_secs(20), "wartet vergeblich: {was}");
            thread::sleep(Duration::from_millis(2));
        }
    }
    fn laut() -> bool {
        gespielt().last().is_some_and(|&x| x > 0.25)
    }
    /// größter Sprung zwischen zwei Frames, ab dem ersten lauten
    fn sprung() -> f32 {
        let g = gespielt();
        let l: Vec<f32> = g.chunks_exact(2).map(|f| f[0]).skip_while(|&x| x == 0.0).collect();
        l.windows(2).map(|w| (w[0] - w[1]).abs()).fold(0.0, f32::max)
    }
    fn position(w: &Wiedergabe) -> f64 {
        w.mischer().stimmen[0].pos
    }

    #[test]
    fn pause_blendet_schliesst_und_setzt_fort() {
        let p = probe(true);
        p.spiele(1, 1.0, true);
        bis("Ton", laut);
        assert!(gespielt().iter().find(|&&x| x != 0.0).is_some_and(|&x| x > 0.25), "der erste Klang setzt ohne Einblenden ein");
        p.w.pausiere(true);
        bis("geschlossen", || G.offen.load(Ordering::SeqCst) == 0);
        assert_eq!(gespielt().last(), Some(&0.0), "ausgeblendet, bevor der Strom zugeht");
        let stelle = position(&p.w);
        // Klänge aus der Pause: einzelne entfallen, Schleifen setzen danach ein, Gestopptes bleibt still
        p.spiele(2, 5.0, false);
        thread::sleep(Duration::from_millis(50));
        assert_eq!(position(&p.w), stelle, "steht");
        p.w.pausiere(false);
        bis("wieder Ton", laut);
        assert_eq!(G.geoeffnet.load(Ordering::SeqCst), 2);
        assert_eq!(p.w.mischer().anzahl(), 1);
        assert!(sprung() < 0.001, "Sprung {}", sprung());
    }

    /// Eine neue Activity verdeckt die App nur einen Augenblick: mitten in der Blende geht es ohne Knacken zurück.
    #[test]
    fn kurze_pause_knackt_nicht() {
        let p = probe(true);
        p.spiele(1, 1.0, true);
        bis("Ton", laut);
        for ms in [0, 1, 3, 5, 8, 12, 20, 30, 45, 3, 3, 3] {
            p.w.pausiere(true);
            thread::sleep(Duration::from_millis(ms));
            p.w.pausiere(false);
            thread::sleep(Duration::from_millis(ms));
        }
        bis("wieder Ton", laut);
        assert!(sprung() < 0.001, "Sprung {}", sprung());
    }

    /// Zurück in dem Augenblick, in dem der Strom schon zugeht: Er darf nicht noch einen Block weit einblenden.
    #[test]
    fn zurueck_beim_schliessen_knackt_nicht() {
        let p = probe(true);
        p.spiele(1, 1.0, true);
        bis("Ton", laut);
        *BEIM_HALTEN.lock().unwrap() = Some(p.w.clone());
        p.w.pausiere(true);
        bis("neuer Strom", || G.geoeffnet.load(Ordering::SeqCst) == 2);
        // laut genügt nicht: Das kann noch der alte Strom gewesen sein
        let bisher = gespielt().len();
        bis("der neue Strom spielt", || gespielt().len() > bisher + 60 * STOSS && laut());
        assert!(sprung() < 0.001, "Sprung {}", sprung());
    }

    /// Ein Konsolen- oder Theke-Programm läuft verdeckt weiter: seine Aufträge werden abgearbeitet statt gesammelt.
    #[test]
    fn verdeckt_sammelt_sich_nichts() {
        let p = probe(true);
        p.spiele(1, 1.0, true);
        bis("Ton", laut);
        p.w.pausiere(true);
        bis("geschlossen", || G.offen.load(Ordering::SeqCst) == 0);
        for spur in 2..50 {
            p.spiele(spur, 1.0, true);
            p.w.ereignis(&format!("{{\"art\":\"stoppe\",\"spur\":{spur}}}"), None);
        }
        p.w.ereignis("{\"art\":\"raum\",\"spur\":1,\"lautstaerke\":0.5,\"tonhoehe\":1,\"panorama\":0}", None);
        bis("abgearbeitet", || p.w.mischer().stimmen[0].laut == 0.5);
        assert_eq!(p.w.mischer().anzahl(), 1);
        assert_eq!(G.geoeffnet.load(Ordering::SeqCst), 1, "der Strom bleibt zu");
    }

    #[test]
    fn neues_geraet_mit_anderer_rate() {
        let p = probe(true);
        p.spiele(1, 1.0, true);
        bis("Ton", laut);
        // Kopfhörer gezogen, danach Lautsprecher mit 44,1 kHz
        G.da.store(false, Ordering::SeqCst);
        bis("geschlossen", || G.offen.load(Ordering::SeqCst) == 0);
        gespielt().clear();
        G.rate.store(44_100, Ordering::SeqCst);
        G.da.store(true, Ordering::SeqCst);
        bis("Ton auf dem neuen Gerät", laut);
        assert_eq!(p.w.mischer().rate, 44_100.0);
        assert!(sprung() < 0.001, "blendet ein: {}", sprung());
    }

    #[test]
    fn ohne_geraet_laeuft_alles_stumm_weiter() {
        let p = probe(false);
        p.spiele(1, 1.0, false);
        p.spiele(2, 0.5, true);
        assert!(p.w.zulauf.as_ref().unwrap().klingt());
        // die einzelne Spur endet nach der Uhr – `ende` wartet nicht vergeblich auf sie
        let t = Instant::now();
        bis("Spur 1 zu Ende", || !p.w.klingt_aus());
        assert!(t.elapsed() > Duration::from_millis(300) && t.elapsed() < Duration::from_secs(9), "{:?}", t.elapsed());
        assert_eq!(G.geoeffnet.load(Ordering::SeqCst), 0);
        G.da.store(true, Ordering::SeqCst);
        bis("Gerät da, Schleife klingt", laut);
        assert!(sprung() < 0.001);
    }

    #[test]
    fn tonfokus_blendet_die_spuren_laufen_weiter() {
        let p = probe(true);
        p.spiele(1, 3.0, false);
        bis("Ton", laut);
        p.w.fokus(0.0);
        bis("still", || gespielt().last() == Some(&0.0));
        assert_eq!(G.offen.load(Ordering::SeqCst), 1, "der Strom bleibt offen");
        let stelle = position(&p.w);
        bis("läuft weiter", || position(&p.w) > stelle);
        p.w.fokus(0.2);
        bis("leise", || gespielt().last().is_some_and(|&x| (x - 0.2 * 0.2829).abs() < 0.001));
        p.w.fokus(1.0);
        bis("wieder voll", laut);
        assert!(sprung() < 0.001, "Sprung {}", sprung());
    }

    #[test]
    fn aussetzer_vergroessern_den_puffer() {
        let p = probe(true);
        p.spiele(1, 1.0, true);
        bis("Ton", laut);
        assert_eq!(G.puffer.load(Ordering::SeqCst), 2 * STOSS as i32);
        for (n, soll) in [(1, 3), (4, 4), (5, 4)] {
            G.aussetzer.store(n, Ordering::SeqCst);
            let da = gespielt().len();
            bis("zwei Blöcke", || gespielt().len() >= da + 8 * STOSS);
            assert_eq!(G.puffer.load(Ordering::SeqCst), soll * STOSS as i32, "nach {n} Aussetzern, höchstens der ganze Platz");
        }
    }

    #[test]
    fn ende_laesst_ausklingen_und_blendet_schleifen() {
        let p = probe(true);
        p.spiele(1, 0.3, false);
        p.spiele(2, 1.0, true);
        bis("Ton", laut);
        p.w.ende();
        assert!(!p.w.klingt_aus());
        assert_eq!(G.offen.load(Ordering::SeqCst), 0);
        assert_eq!(gespielt().last(), Some(&0.0));
        // Nach unten springt nur Spur 1, sie endet mit ihrer letzten vollen Welle selbst hart (Gleichspannung); die Schleife blendet.
        // Nach oben springen höchstens die beiden Einsätze: Holt das Gerät vor oder zwischen ihnen schon Blöcke ab, sind beide zu sehen.
        let g = gespielt();
        let l: Vec<f32> = g.chunks_exact(2).map(|f| f[0]).collect();
        let hoch = l.windows(2).filter(|w| w[1] - w[0] > 0.01).count();
        let runter = l.windows(2).filter(|w| w[0] - w[1] > 0.01).count();
        assert!(hoch <= 2 && runter <= 1, "{hoch} Sprünge nach oben, {runter} nach unten");
    }

    /// Ein Rückruf nach dem Schließen (kommt auf manchen Geräten vor) bekommt Stille und beendet seinen Strom.
    #[test]
    fn verspaeteter_rueckruf() {
        let a: &'static Anschluss = Box::leak(Box::new(Anschluss {
            w: Wiedergabe::mit(Ziel::Geraet, true),
            api: api(),
            faden: thread::current(),
            strom: AtomicPtr::new(null_mut()),
            verloren: AtomicBool::new(false),
            bloecke: AtomicU32::new(0),
            aussetzer: AtomicI32::new(0),
        }));
        let mut puf = [1f32; 8];
        let (alt, ich) = (8 as *mut Strom, a as *const Anschluss as *mut c_void);
        assert_eq!(daten(alt, ich, puf.as_mut_ptr() as *mut c_void, 4), AUFHOEREN);
        assert_eq!(puf, [0.0; 8]);
        fehler(alt, ich, -899);
        assert!(!a.verloren.load(Ordering::Relaxed));
    }
}
