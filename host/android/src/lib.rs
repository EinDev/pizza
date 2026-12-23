//! pizza-host-android – der native Host als App (`libpizza_host.so`, geladen von `java/pizza/huelle/Kern.java`).
//!
//! **1 Prozess = 1 Lauf** wie bei der EXE: das Programm (`assets/programm.pkarton`) startet einmal je Prozess und lebt
//! unabhängig von der Activity. Eine neu erzeugte Activity verbindet sich nur wieder mit dem laufenden Programm.
//!
//! | Datei | Aufgabe |
//! |---|---|
//! | `lauf.rs` | der Lauf: Programm-Faden, Wahl der Ansicht, Ende, Fehler, Sichtbarkeit |
//! | `post.rs` | Nachrichten Rust → Java (Postfach, das der UI-Faden leert) |
//! | `konsole.rs` | Mitschrift der Ausgaben, Eingabezeile |
//! | `zeichner.rs` | Herd: Ablauf des Herd-Fadens (Takte, Fläche, Pause) – ohne Android testbar |
//! | `regler.rs` | Herd: Auflösung der 3D-Szene nach der Bildrate |
//! | `lage.rs` | Herd: wo das Spielfeld auf dem Schirm liegt |
//! | `steuerung.rs` | Herd: Handy-Steuerung (Laufknüppel, Umsehen, Sprungknopf) |
//! | `fenster.rs` | Herd: `ANativeWindow`, Eingaben aus Java |
//! | `theke.rs` | Theke: Brücke zur WebView |
//! | `klang.rs` | Wiedergabe anlegen, Tonfokus |
//! | `frage.rs` | Fragen an Java mit Antwort (Zwischenablage, Übernahme) |
//! | `uebernahme.rs` | einmalig: Daten einer früheren App in eine Vorratskammer |
//! | `vorrat.rs` | Vorratskammern: Reste eines abgebrochenen Schreibens entfernen |
//! | `kern.rs`, `jni.rs`, `system.rs` | allgemeine JNI-Eingänge, JNI-Hilfen, NDK-Funktionen |
//!
//! Fäden und Regeln: `README.md` in diesem Ordner.

pub mod frage;
pub mod klang;
pub mod konsole;
pub mod lage;
pub mod lauf;
pub mod post;
pub mod regler;
pub mod steuerung;
pub mod theke;
pub mod uebernahme;
pub mod vorrat;
pub mod zeichner;

#[cfg(target_os = "android")]
mod fenster;
#[cfg(target_os = "android")]
mod jni;
#[cfg(target_os = "android")]
mod kern;
#[cfg(target_os = "android")]
mod system;

use std::sync::{Mutex, MutexGuard};

/// Sperren, auch wenn ein anderer Faden mit einer Panik ausgestiegen ist (die Meldung darüber soll noch ankommen).
fn sperre<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}
