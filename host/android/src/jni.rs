//! JNI-Hilfen: Grenze gegen Paniken, Texte, `Kern.wecke()` aus jedem Faden.
//!
//! Regel: **jeder** Eingang (`Java_…`) besteht aus genau einem [`grenze`]-Aufruf. Aus Rust wird Java nur an einer Stelle
//! gerufen ([`wecke`]); alles andere holt sich der UI-Faden selbst ab. Texte gehen als UTF-16 hinüber (die `UTF`-Funktionen
//! von JNI nutzen ein abgewandeltes UTF-8 und verlieren Emoji und NUL).

use std::cell::RefCell;
use std::ffi::{c_void, CString};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::ptr::null_mut;
use std::sync::OnceLock;

use jni_sys::{jclass, jint, jmethodID, jstring, JNIEnv, JavaVM, JavaVMAttachArgs, JNI_OK, JNI_VERSION_1_6};

use crate::lauf::{lauf, panik_text};

/// Führt einen JNI-Eingang aus; eine Panik wird zur Meldung in der App und liefert den Vorgabewert.
pub fn grenze<T: Default>(was: impl FnOnce() -> T) -> T {
    catch_unwind(AssertUnwindSafe(was)).unwrap_or_else(|e| {
        let text = panik_text(&*e);
        // auch das Melden darf nicht über die Grenze
        let _ = catch_unwind(AssertUnwindSafe(|| {
            if let Some(l) = lauf() {
                l.panik(&text);
            }
        }));
        T::default()
    })
}

struct Java {
    vm: *mut JavaVM,
    kern: jclass,
    wecke: jmethodID,
}
// VM und globale Verweise gelten in jedem Faden.
unsafe impl Send for Java {}
unsafe impl Sync for Java {}

static JAVA: OnceLock<Java> = OnceLock::new();

/// Merkt sich VM und `Kern.wecke()` (aus `JNI_OnLoad`: nur dort findet `FindClass` sicher die Klassen der App).
pub fn anmelden(vm: *mut JavaVM) -> Option<()> {
    unsafe {
        let mut env = null_mut::<c_void>();
        if ((**vm).v1_4.GetEnv)(vm, &mut env, JNI_VERSION_1_6) != JNI_OK {
            return None;
        }
        let env = env as *mut JNIEnv;
        let f = &(**env).v1_6;
        let k = (f.FindClass)(env, c"pizza/huelle/Kern".as_ptr());
        if k.is_null() {
            return None;
        }
        let kern = (f.NewGlobalRef)(env, k);
        let wecke = (f.GetStaticMethodID)(env, kern, c"wecke".as_ptr(), c"()V".as_ptr());
        if wecke.is_null() {
            return None;
        }
        JAVA.set(Java { vm, kern, wecke }).ok()
    }
}

/// Meldet einen Rust-Faden bei der VM an und beim Fadenende wieder ab (ohne Abmelden bricht ART den Prozess ab).
struct Angemeldet(*mut JavaVM, *mut JNIEnv, bool);
impl Drop for Angemeldet {
    fn drop(&mut self) {
        if self.2 {
            unsafe { ((**self.0).v1_4.DetachCurrentThread)(self.0) };
        }
    }
}
thread_local! {
    static ANGEMELDET: RefCell<Option<Angemeldet>> = const { RefCell::new(None) };
}

fn umgebung(j: &Java) -> Option<*mut JNIEnv> {
    ANGEMELDET.with(|a| {
        let mut a = a.borrow_mut();
        if a.is_none() {
            let mut env = null_mut::<c_void>();
            unsafe {
                let f = &(**j.vm).v1_4;
                let schon = (f.GetEnv)(j.vm, &mut env, JNI_VERSION_1_6) == JNI_OK;
                // ohne Namen tauft ART den Faden um (`Thread-2` statt `pizza-programm`)
                let name = CString::new(std::thread::current().name().unwrap_or("pizza")).unwrap_or_default();
                let mut wie = JavaVMAttachArgs { version: JNI_VERSION_1_6, name: name.as_ptr() as *mut _, group: null_mut() };
                if !schon && (f.AttachCurrentThreadAsDaemon)(j.vm, &mut env, &mut wie as *mut _ as *mut c_void) != JNI_OK {
                    return None;
                }
                *a = Some(Angemeldet(j.vm, env as *mut JNIEnv, !schon));
            }
        }
        a.as_ref().map(|a| a.1)
    })
}

/// `Kern.wecke()`: der UI-Faden soll das Postfach leeren (jeder Faden, blockiert nicht).
pub fn wecke() {
    if let Some(j) = JAVA.get() {
        if let Some(env) = umgebung(j) {
            unsafe {
                let f = &(**env).v1_6;
                (f.CallStaticVoidMethodA)(env, j.kern, j.wecke, std::ptr::null());
                if (f.ExceptionCheck)(env) {
                    (f.ExceptionDescribe)(env);
                    (f.ExceptionClear)(env);
                }
            }
        }
    }
}

/// Java-Text → Rust (`null` → leer).
pub fn rust_text(env: *mut JNIEnv, s: jstring) -> String {
    if s.is_null() {
        return String::new();
    }
    unsafe {
        let f = &(**env).v1_6;
        let n = (f.GetStringLength)(env, s);
        let mut puf = vec![0u16; n.max(0) as usize];
        (f.GetStringRegion)(env, s, 0, n, puf.as_mut_ptr());
        String::from_utf16_lossy(&puf)
    }
}

/// Rust → Java-Text (bei Speichermangel `null` mit anstehender Java-Ausnahme).
pub fn java_text(env: *mut JNIEnv, s: &str) -> jstring {
    let u: Vec<u16> = s.encode_utf16().collect();
    unsafe { ((**env).v1_6.NewString)(env, u.as_ptr(), u.len() as jint) }
}

thread_local! {
    static ZULETZT: RefCell<String> = const { RefCell::new(String::new()) };
}

/// Text zum Rückgabewert dieses Eingangs; Java holt ihn gleich darauf im selben Faden mit `Kern.text()`.
pub fn merke_text(t: String) {
    ZULETZT.with(|z| z.replace(t));
}
pub fn gemerkter_text() -> String {
    ZULETZT.with(|z| z.take())
}
