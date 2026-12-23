//! Zwischenablage des Systems (nur schreiben, SPEC §11.3, K-187). `laufen.rs` kennt nur den Rückruf `Ablage` (HOST-ABI §2, Gruppe
//! `zwischenablage`); hier steht die Desktop-Fassung mit `arboard` (Windows, macOS, Linux mit X11 oder Wayland).

/// Legt einen Text in die Zwischenablage: `true` = kopiert. Läuft im Programm-Thread; das Programm wartet darauf.
pub struct Ablage(Box<dyn FnMut(&str) -> bool + Send>);

impl Ablage {
    pub fn neu(lege: impl FnMut(&str) -> bool + Send + 'static) -> Self {
        Ablage(Box::new(lege))
    }

    /// Über `MAX` → `false`, ohne den Rückruf zu rufen.
    pub fn lege(&mut self, text: &str) -> bool {
        text.len() <= MAX && (self.0)(text)
    }
}

impl std::fmt::Debug for Ablage {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Ablage")
    }
}

/// Größter Text je Aufruf (UTF-8), wie in Interpreter und JS-Host – darüber `nein`, ohne den Rückruf zu rufen.
pub const MAX: usize = 262_144;

/// Zwischenablage des Systems, erst beim ersten `lege` geöffnet (ohne Anzeige: `false`, beim nächsten Mal ein neuer Versuch).
/// Unter Linux liefert dieser Prozess den Inhalt selbst aus – darum bleibt die Verbindung bis zum Ende des Laufs offen; danach
/// behält ihn nur eine Zwischenablage-Verwaltung der Arbeitsumgebung.
#[cfg(any(target_os = "linux", target_os = "macos", windows))]
pub fn system() -> Option<Ablage> {
    let mut offen: Option<arboard::Clipboard> = None;
    Some(Ablage::neu(move |text| {
        if offen.is_none() {
            offen = arboard::Clipboard::new().ok();
        }
        // Windows-Programme erwarten \r\n (so schreiben auch die Browser dort)
        #[cfg(windows)]
        let text = text.replace("\r\n", "\n").replace('\n', "\r\n");
        let ok = offen.as_mut().is_some_and(|a| a.set_text(text).is_ok());
        if !ok {
            offen = None;
        }
        ok
    }))
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
pub fn system() -> Option<Ablage> {
    None
}
