//! NDK-Funktionen (libandroid, liblog, libc) – von Hand deklariert, es sind wenige.

use std::ffi::{c_char, c_int, c_void, CString};
use std::fs::{File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::os::fd::FromRawFd;
use std::path::Path;
use std::ptr::NonNull;
use std::sync::Mutex;

use jni_sys::{jobject, JNIEnv};
use raw_window_handle::{AndroidNdkWindowHandle, DisplayHandle, HandleError, HasDisplayHandle, HasWindowHandle, RawWindowHandle, WindowHandle};

use crate::lauf::LETZTE_PANIK;
use crate::sperre;

#[link(name = "android")]
extern "C" {
    fn ANativeWindow_fromSurface(env: *mut JNIEnv, surface: jobject) -> *mut c_void;
    fn ANativeWindow_release(w: *mut c_void);
    fn AAssetManager_fromJava(env: *mut JNIEnv, manager: jobject) -> *mut c_void;
    fn AAssetManager_open(m: *mut c_void, name: *const c_char, mode: c_int) -> *mut c_void;
    fn AAsset_getBuffer(a: *mut c_void) -> *const c_void;
    fn AAsset_getLength64(a: *mut c_void) -> i64;
}
#[link(name = "log")]
extern "C" {
    fn __android_log_write(prio: c_int, tag: *const c_char, text: *const c_char) -> c_int;
}
extern "C" {
    fn pipe(fds: *mut c_int) -> c_int;
    fn dup2(alt: c_int, neu: c_int) -> c_int;
    fn close(fd: c_int) -> c_int;
    fn setpriority(was: c_int, wer: u32, nice: c_int) -> c_int;
}

/// Gibt dem rufenden Faden den Vorrang eines Anzeige-Fadens (`Process.THREAD_PRIORITY_DISPLAY`).
pub fn vorrang() {
    const PRIO_PROCESS: c_int = 0;
    const DISPLAY: c_int = -4;
    // 0 = nur dieser Faden (Linux); lehnt das System ab, bleibt alles, wie es war
    unsafe { setpriority(PRIO_PROCESS, 0, DISPLAY) };
}

/// Fläche einer `SurfaceView`. Hält das `ANativeWindow` fest, bis der Letzte loslässt.
#[derive(Debug)]
pub struct NativesFenster(NonNull<c_void>);
// ANativeWindow ist fadenübergreifend nutzbar und atomar gezählt.
unsafe impl Send for NativesFenster {}
unsafe impl Sync for NativesFenster {}

impl NativesFenster {
    pub fn aus_java(env: *mut JNIEnv, surface: jobject) -> Option<NativesFenster> {
        NonNull::new(unsafe { ANativeWindow_fromSurface(env, surface) }).map(NativesFenster)
    }
}
impl Drop for NativesFenster {
    fn drop(&mut self) {
        unsafe { ANativeWindow_release(self.0.as_ptr()) }
    }
}
impl HasWindowHandle for NativesFenster {
    fn window_handle(&self) -> Result<WindowHandle<'_>, HandleError> {
        Ok(unsafe { WindowHandle::borrow_raw(RawWindowHandle::AndroidNdk(AndroidNdkWindowHandle::new(self.0))) })
    }
}
impl HasDisplayHandle for NativesFenster {
    fn display_handle(&self) -> Result<DisplayHandle<'_>, HandleError> {
        Ok(DisplayHandle::android())
    }
}

/// Datei aus `assets/`, bis zum Prozessende offen (unkomprimiert gespeichert ist sie nur eingeblendet, nicht kopiert).
/// `verwalter` muss global verwiesen sein.
pub fn anlage(env: *mut JNIEnv, verwalter: jobject, name: &std::ffi::CStr) -> Option<&'static [u8]> {
    const AASSET_MODE_BUFFER: c_int = 3;
    unsafe {
        let m = AAssetManager_fromJava(env, verwalter);
        if m.is_null() {
            return None;
        }
        let a = AAssetManager_open(m, name.as_ptr(), AASSET_MODE_BUFFER);
        if a.is_null() {
            return None;
        }
        let p = AAsset_getBuffer(a) as *const u8;
        let n = AAsset_getLength64(a);
        if p.is_null() || n < 0 {
            return None;
        }
        Some(std::slice::from_raw_parts(p, n as usize))
    }
}

/// Gewöhnlicher Vorrang für diesen Faden (und die Köche, die er startet). Er erbt sonst den erhöhten des UI-Fadens, und ein Programm,
/// das ununterbrochen rechnet, nähme der Anzeige auf Geräten mit wenigen Kernen die Zeit weg.
pub fn gewoehnlicher_vorrang() {
    // PRIO_PROCESS, 0 = der rufende Faden (Linux)
    unsafe { setpriority(0, 0, 0) };
}

/// Datei `protokoll` für den Fehlerbericht (K-191) und wie viel diese Seite noch schreiben darf; `Protokoll.java` hängt an dieselbe an.
static DATEI: Mutex<Option<(File, usize)>> = Mutex::new(None);

pub fn protokoll_auch_nach(pfad: &Path) {
    *sperre(&DATEI) = OpenOptions::new().append(true).open(pfad).ok().map(|f| (f, 1 << 20));
}

fn protokoll(prio: c_int, zeile: &str) {
    if let Some((f, rest)) = &mut *sperre(&DATEI) {
        let z = format!("{}\tkern\t{}\n", pizzahost::ortszeit::systemzeit_ms(), zeile);
        if z.len() <= *rest && f.write_all(z.as_bytes()).is_ok() {
            *rest -= z.len();
        }
    }
    let t = CString::new(zeile.replace('\0', "\u{fffd}")).unwrap_or_default();
    unsafe { __android_log_write(prio, c"pizza".as_ptr(), t.as_ptr()) };
}

/// Paniken und alles, was der Host auf stdout/stderr schreibt, ins Systemprotokoll (`adb logcat -s pizza`) – Android wirft
/// beides sonst weg.
pub fn protokolliere() {
    std::panic::set_hook(Box::new(|i| {
        let grund = i.payload().downcast_ref::<&str>().map(|s| s.to_string()).or_else(|| i.payload().downcast_ref::<String>().cloned()).unwrap_or_default();
        let t = match i.location() {
            Some(o) => format!("{} ({}:{})", grund, o.file(), o.line()),
            None => grund,
        };
        protokoll(6, &format!("Panik: {}", t));
        LETZTE_PANIK.with(|p| p.set(Some(t)));
    }));
    unsafe {
        let mut fds = [0; 2];
        if pipe(fds.as_mut_ptr()) != 0 {
            return;
        }
        dup2(fds[1], 1);
        dup2(fds[1], 2);
        close(fds[1]);
        let lesen = File::from_raw_fd(fds[0]);
        let _ = std::thread::Builder::new().name("pizza-protokoll".into()).spawn(move || {
            let mut r = BufReader::new(lesen);
            let mut z = Vec::new();
            while matches!(r.read_until(b'\n', &mut z), Ok(n) if n > 0) {
                protokoll(4, String::from_utf8_lossy(&z).trim_end());
                z.clear();
            }
        });
    }
}
