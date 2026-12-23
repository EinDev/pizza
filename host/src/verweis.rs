//! Verweise der Theke (K-184): Adresse prüfen und im Browser des Systems öffnen – ohne Shell, ein Fehlschlag bleibt still.

/// Darf diese Adresse hinaus? Nur `https://`, Host ohne Anmeldedaten, sonst druckbares ASCII ohne Leerzeichen und
/// `" < > \ ^` Backtick `{ | }`, höchstens 2048 Zeichen – dieselbe Regel wie im Programm (`url_ok` in laufzeit/src/theke.rs).
/// Die Seite schickt nur geprüfte Adressen; hier zählt, dass nichts anderes je beim System ankommt.
pub fn adresse_ok(url: &str) -> bool {
    let b = url.as_bytes();
    if b.len() > 2048 || b.len() < 8 || !b[..8].eq_ignore_ascii_case(b"https://") {
        return false;
    }
    let ab = |v: usize, ok: fn(&u8) -> bool| v + b[v..].iter().take_while(|c| ok(c)).count();
    let host = ab(8, |c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-'));
    let mut i = host;
    if b.get(i) == Some(&b':') {
        i = ab(i + 1, u8::is_ascii_digit);
        if !(2..=6).contains(&(i - host)) {
            return false;
        }
    }
    host > 8 && (i == b.len() || matches!(b[i], b'/' | b'?' | b'#') && ab(i, |c| c.is_ascii_graphic() && !b"\"<>\\^`{|}".contains(c)) == b.len())
}

/// Öffnet eine geprüfte Adresse im Browser des Systems. Wartet nicht darauf.
#[cfg(not(target_os = "android"))]
pub fn oeffne(url: &str) {
    if adresse_ok(url) {
        let url = url.to_string();
        let _ = std::thread::Builder::new().name("pizza-verweis".into()).spawn(move || starte(&url));
    }
}

#[cfg(all(unix, not(target_os = "android")))]
fn starte(url: &str) {
    use std::process::{Command, Stdio};
    let programm = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
    let _ = Command::new(programm).arg(url).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status();
}

#[cfg(windows)]
fn starte(url: &str) {
    use std::ffi::c_void;
    #[link(name = "ole32")]
    extern "system" {
        fn CoInitializeEx(reserviert: *const c_void, art: u32) -> i32;
        fn CoUninitialize();
    }
    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(fenster: *const c_void, was: *const u16, datei: *const u16, parameter: *const u16, ordner: *const u16, zeige: i32) -> *const c_void;
    }
    const APARTMENT_OHNE_DDE: u32 = 0x2 | 0x4;
    const SW_SHOWNORMAL: i32 = 1;
    let breit = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (was, datei) = (breit("open"), breit(url));
    // SAFETY: beide Texte enden mit 0 und leben bis nach dem Aufruf; COM gehört nur diesem Thread (Shell-Erweiterungen brauchen es).
    unsafe {
        let com = CoInitializeEx(std::ptr::null(), APARTMENT_OHNE_DDE);
        ShellExecuteW(std::ptr::null(), was.as_ptr(), datei.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL);
        if com >= 0 {
            CoUninitialize();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::adresse_ok;

    /// Dieselben Fälle wie tests/faelle/theke-fehlerfaelle.pizza (Interpreter und Wasm-Laufzeit).
    #[test]
    fn nur_https_adressen() {
        for u in ["https://www.gesetze-im-internet.de/bgb/__288.html", "HTTPS://Pizza.example:8443", "https://a?b=1&c=%20#d", "https://a.b/[x]~'(y)*;@!$", "https://a:1"] {
            assert!(adresse_ok(u), "{u}");
        }
        for u in [
            "http://a", "javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "https:/a", "https://", "https:///a", "https://nutzer@a/",
            "https://a:b@c/", "https://a:/", "https://a:123456/", "https://a:80x", "https://ä.de", "https://a/ä", "https://a/ b", " https://a", "https://a/\n",
            "https://a/\0", "https://a\\b", "https://a/\"", "https://a/<", "https://a/>", "https://a/^", "https://a/`", "https://a/{", "https://a/|", "https://a/}",
            "", "https://a_b/", "-https://a", "https:/ä",
        ] {
            assert!(!adresse_ok(u), "{u}");
        }
        let lang = |n: usize| format!("https://a/{}", "b".repeat(n - 10));
        assert!(adresse_ok(&lang(2048)) && !adresse_ok(&lang(2049)));
    }
}
