//! Klang-Wiedergabe des nativen Hosts (SPEC §18.8, K-153): **Mischer** (Spuren mit Lautstärke, Tonhöhe, Panorama, Raum am
//! Hörer = Kamera des Herds) und Ziel – das Gerät oder eine WAV-Datei (`--klang-datei`). Nicht Teil der Bitgleichheit.
//!
//! - **Gerät:** Windows `waveOut` (winmm.dll, zur Laufzeit geladen), Linux ALSA (`libasound.so.2` per `dlopen`, kein
//!   Link-Zwang, K-130), Android AAudio (`wiedergabe/aaudio.rs`). Geöffnet erst beim ersten Klang-Ereignis; geht es nicht,
//!   eine Meldung auf stderr und das Programm läuft stumm weiter. Tests, JSON-Modus, `--ui-ereignisse`, `--herd-bilder` und
//!   `PIZZA_KLANG=0` öffnen nie ein Gerät.
//! - **Datei:** `--klang-datei=x.wav` mischt im Programm-Thread mit, getaktet von den Herd-Bildern (je Takt 800 Frames bei
//!   48 kHz) – so lässt sich ein Spiel offline (`--herd-bilder`) anhören. Ohne Herd beginnt alles bei 0 und läuft aus.
//! - **Zwei Wege zum Mischer:** Windows, Linux und die Datei mischen unter einer Sperre in Blöcken zu 20 ms. Unter Android mischt
//!   der Echtzeit-Faden des Geräts selbst, wenige Millisekunden je Block: Aufträge kommen sperrfrei (`wiedergabe/zulauf.rs`),
//!   Pegel und Tonhöhe gleiten unabhängig von der Blocklänge ([`Mischer::fein`]).
//! - **Hörer:** aus dem SZENE-Block jedes Bildpakets (`kamera` und die Rechts-Achse der Ansicht), Formel `herd_klang::raum`
//!   – dieselbe wie im Browser (`site/js/klang/spieler.js`).

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use herd_klang::{raum, Hoerer, RATE};

#[cfg(any(target_os = "android", test))]
mod aaudio;
#[cfg_attr(not(any(target_os = "android", test)), allow(dead_code))]
mod zulauf;

use zulauf::Zulauf;

/// Frames je Takt (48 kHz / 60).
pub const FRAMES_JE_TAKT: usize = RATE / 60;

// ---------------------------------------------------------------- JSON (Ereignisse des Moduls, feste Form)

/// Rohwert eines Felds (`"name":…`) im flachen Ereignis-JSON.
fn feld<'a>(json: &'a str, name: &str) -> Option<&'a str> {
    let schluessel = format!("\"{}\":", name);
    let rest = &json[json.find(&schluessel)? + schluessel.len()..];
    let rest = rest.trim_start();
    let ende = if rest.starts_with('[') {
        rest.find(']')? + 1
    } else if let Some(r) = rest.strip_prefix('"') {
        r.find('"')? + 2
    } else {
        rest.find([',', '}']).unwrap_or(rest.len())
    };
    Some(rest[..ende].trim())
}
fn zahl(json: &str, name: &str) -> Option<f64> {
    feld(json, name)?.parse().ok()
}
fn text<'a>(json: &'a str, name: &str) -> Option<&'a str> {
    feld(json, name)?.strip_prefix('"')?.strip_suffix('"')
}
fn lage(json: &str) -> Option<(f64, f64, f64)> {
    let v = feld(json, "lage")?;
    let v = v.strip_prefix('[')?.strip_suffix(']')?;
    let mut it = v.split(',').map(|x| x.trim().parse::<f64>().ok());
    Some((it.next()??, it.next()??, it.next()??))
}

/// Hörer aus einem Bildpaket (Abschnitt SZENE = 10: `ansicht_proj` spaltenweise, `kamera` ab Byte 128); None ohne SZENE.
pub fn hoerer_aus_paket(p: &[u8]) -> Option<Hoerer> {
    let u32_an = |i: usize| -> Option<u32> { Some(u32::from_le_bytes(p.get(i..i + 4)?.try_into().ok()?)) };
    let f32_an = |i: usize| -> Option<f64> { Some(f32::from_le_bytes(p.get(i..i + 4)?.try_into().ok()?) as f64) };
    if p.get(0..4)? != b"HZP1" {
        return None;
    }
    let n = u32_an(20)? as usize;
    let mut i = 32;
    for _ in 0..n {
        let (art, laenge) = (u32_an(i)?, u32_an(i + 4)? as usize);
        let d = i + 8;
        if art == 10 {
            let (rx, ry, rz) = (f32_an(d)?, f32_an(d + 16)?, f32_an(d + 32)?);
            let l = (rx * rx + ry * ry + rz * rz).sqrt();
            let (rx, ry, rz) = if l > 1e-9 { (rx / l, ry / l, rz / l) } else { (1.0, 0.0, 0.0) };
            return Some(Hoerer { x: f32_an(d + 128)?, y: f32_an(d + 132)?, z: f32_an(d + 136)?, rechts_x: rx, rechts_y: ry, rechts_z: rz });
        }
        i = d + ((laenge + 3) & !3);
    }
    None
}

// ---------------------------------------------------------------- Mischer

/// PCM eines Klangs: Samples (verschachtelt), Abtastrate, Kanäle (H-K19a: geladene Klänge mit eigener Rate, mono/stereo).
#[derive(Clone)]
struct KlangDaten {
    pcm: Arc<[i16]>,
    rate: u32,
    kanaele: usize,
}

/// PCM-Übergabe an die Wiedergabe: Samples, Abtastrate (Hz), Kanäle.
pub type Pcm<'a> = (&'a [i16], u32, u8);

/// Gleitender Wert: in `rest` Schritten geradewegs zum Ziel.
#[derive(Clone, Copy, Default)]
struct Gleiter {
    ist: f32,
    ziel: f32,
    je: f32,
    rest: usize,
}

impl Gleiter {
    fn bei(wert: f32) -> Gleiter {
        Gleiter { ist: wert, ziel: wert, ..Default::default() }
    }
    /// Neues Ziel in `frames` Schritten; unterwegs zum selben Ziel bleibt alles, wie es ist.
    fn auf(&mut self, ziel: f32, frames: usize) {
        if self.rest == 0 || ziel != self.ziel {
            *self = Gleiter { ist: self.ist, ziel, je: (ziel - self.ist) / frames as f32, rest: frames };
        }
    }
    fn weiter(&mut self) -> f32 {
        if self.rest > 0 {
            self.rest -= 1;
            self.ist += self.je;
            // Rundungsrest: Stille soll wirklich 0 sein
            if self.rest == 0 && self.ziel == 0.0 {
                self.ist = 0.0;
            }
        }
        self.ist
    }
}

struct Stimme {
    spur: u32,
    pcm: Arc<[i16]>,
    /// Kanäle der PCM (1 oder 2)
    kanaele: usize,
    /// Abtastrate der Quelle
    rate: f64,
    /// Lage in Quell-Frames
    pos: f64,
    laut: f64,
    ton: f64,
    pan: f64,
    lage: Option<(f64, f64, f64)>,
    reichweite: f64,
    schleife: bool,
    /// gestoppt: auf 0 ausblenden (in einem Block, fein: 30 ms), dann weg
    aus: bool,
    gl: Gleiter,
    gr: Gleiter,
    /// nur fein: gleitende Tonhöhe (Doppler)
    gt: Gleiter,
    tief: f32,
    tief_r: f32,
    neu: bool,
}

impl Stimme {
    fn frames(&self) -> usize {
        self.pcm.len() / self.kanaele
    }
    /// Sample (−1 … 1) von Kanal `k` an Frame `i`
    fn wert(&self, i: usize, k: usize) -> f32 {
        self.pcm[i * self.kanaele + k] as f32 / 32767.0
    }
}

/// PCM der gespielten Klänge nach Hash (das Modul schickt sie nur einmal).
#[derive(Default)]
struct Klangspeicher(HashMap<String, KlangDaten>);

/// Ein Ereignis des Moduls, gelesen und mit allem versehen, was der Mischer braucht.
enum Auftrag {
    Spiele(Stimme),
    Stoppe(u32),
    /// fehlende Werte bleiben; `lage` gibt es nur bei `setze`, bei `raum` (H-K22) bleibt sie unberührt
    Setze { spur: u32, laut: Option<f64>, ton: Option<f64>, pan: Option<f64>, lage: Option<Option<(f64, f64, f64)>>, reichweite: Option<f64> },
    Hoerer(Hoerer),
    /// leere Liste mit mehr Platz für die Spuren (zulauf.rs)
    Platz(Vec<Stimme>),
    /// schon ausgeführt
    Nichts,
}

impl Klangspeicher {
    /// Ein Ereignis des Moduls (`spiele` mit PCM, `stoppe`, `setze`, `raum`); `None` = nichts zu tun.
    /// Nach dem Abarbeiten hält der Speicher die PCM weiter, deshalb gibt der Mischer nie welche frei.
    fn auftrag(&mut self, json: &str, pcm: Option<Pcm<'_>>) -> Option<Auftrag> {
        let art = text(json, "art").unwrap_or("");
        let spur = zahl(json, "spur").unwrap_or(0.0) as u32;
        Some(match art {
            "spiele" => {
                let hash = text(json, "klang").unwrap_or("").to_string();
                if let Some((p, rate, kanaele)) = pcm {
                    let kanaele = (kanaele as usize).clamp(1, 2);
                    let rate = if rate == 0 { RATE as u32 } else { rate };
                    if p.len() >= kanaele {
                        self.0.entry(hash.clone()).or_insert_with(|| KlangDaten { pcm: Arc::from(p), rate, kanaele });
                    }
                }
                let k = self.0.get(&hash).cloned()?;
                Auftrag::Spiele(Stimme {
                    spur,
                    pcm: k.pcm,
                    kanaele: k.kanaele,
                    rate: k.rate as f64,
                    pos: 0.0,
                    laut: zahl(json, "lautstaerke").unwrap_or(1.0),
                    ton: zahl(json, "tonhoehe").unwrap_or(1.0),
                    pan: zahl(json, "panorama").unwrap_or(0.0),
                    lage: None,
                    reichweite: 30.0,
                    schleife: feld(json, "schleife") == Some("true"),
                    aus: false,
                    gl: Gleiter::default(),
                    gr: Gleiter::default(),
                    gt: Gleiter::default(),
                    tief: 0.0,
                    tief_r: 0.0,
                    neu: true,
                })
            }
            "stoppe" => Auftrag::Stoppe(spur),
            // H-K22 Schall („raum“): Pegel und Panorama hat der Kern schon am Hörer gerechnet – keine Lage, kein Raum hier
            "setze" | "raum" => Auftrag::Setze {
                spur,
                laut: zahl(json, "lautstaerke"),
                ton: zahl(json, "tonhoehe"),
                pan: zahl(json, "panorama"),
                lage: (art == "setze").then(|| lage(json)),
                reichweite: zahl(json, "reichweite").filter(|_| art == "setze"),
            },
            _ => return None,
        })
    }
}

/// Mischt alle laufenden Spuren zu Stereo (f32, verschränkt).
pub struct Mischer {
    klaenge: Klangspeicher,
    stimmen: Vec<Stimme>,
    hoerer: Hoerer,
    /// Gesamtlautstärke (0 … 1)
    pub laut: f32,
    /// Abtastrate der Ausgabe
    rate: f64,
    /// kurze Blöcke: Pegel und Tonhöhe gleiten über feste Zeiten statt über einen Block
    fein: bool,
    /// nur fein: Pause und Tonfokus
    #[cfg_attr(not(any(target_os = "android", test)), allow(dead_code))]
    blende: Gleiter,
    /// seit dem letzten Verbuchen beendete Spuren, davon ohne Schleife (zulauf.rs)
    beendet: (usize, usize),
}

impl Default for Mischer {
    fn default() -> Mischer {
        Mischer {
            klaenge: Klangspeicher::default(),
            stimmen: Vec::new(),
            hoerer: Hoerer::default(),
            laut: 0.8,
            rate: RATE as f64,
            fein: false,
            blende: Gleiter::bei(1.0),
            beendet: (0, 0),
        }
    }
}

/// Fein: gestoppte Spuren, Pause und Tonfokus blenden so lange (s) – wie im Browser.
const BLENDE: f64 = 0.03;
/// Fein: geänderte Pegel und Tonhöhen gleiten so lange (s) – so lang ist der Block der anderen Geräte.
const GLEITEN: f64 = 0.02;

impl Mischer {
    /// Für Geräte, die viele kurze Blöcke beliebiger Länge abholen.
    pub fn fein() -> Mischer {
        Mischer { fein: true, ..Default::default() }
    }

    /// Ein Ereignis des Moduls (`spiele` mit PCM, `stoppe`, `setze`, `raum`).
    pub fn ereignis(&mut self, json: &str, pcm: Option<Pcm<'_>>) {
        if let Some(mut a) = self.klaenge.auftrag(json, pcm) {
            self.tue(&mut a);
        }
    }

    /// Führt einen Auftrag aus. Verbrauchtes bleibt in `a` liegen, freigegeben wird hier nichts.
    fn tue(&mut self, a: &mut Auftrag) {
        match a {
            Auftrag::Spiele(_) => {
                if let Auftrag::Spiele(s) = std::mem::replace(a, Auftrag::Nichts) {
                    self.stimmen.push(s);
                }
            }
            Auftrag::Stoppe(spur) => {
                for s in self.stimmen.iter_mut().filter(|s| s.spur == *spur) {
                    s.aus = true;
                }
            }
            Auftrag::Setze { spur, laut, ton, pan, lage, reichweite } => {
                for s in self.stimmen.iter_mut().filter(|s| s.spur == *spur) {
                    s.laut = laut.unwrap_or(s.laut);
                    s.ton = ton.unwrap_or(s.ton);
                    s.pan = pan.unwrap_or(s.pan);
                    s.lage = lage.unwrap_or(s.lage);
                    s.reichweite = reichweite.unwrap_or(s.reichweite);
                }
            }
            Auftrag::Hoerer(h) => self.hoerer = *h,
            Auftrag::Platz(v) => {
                v.append(&mut self.stimmen);
                std::mem::swap(v, &mut self.stimmen);
            }
            Auftrag::Nichts => {}
        }
    }

    pub fn setze_hoerer(&mut self, h: Hoerer) {
        self.hoerer = h;
    }

    /// Laufende Spuren (für Tests).
    pub fn anzahl(&self) -> usize {
        self.stimmen.len()
    }

    fn frames(&self, sekunden: f64) -> usize {
        (sekunden * self.rate) as usize
    }

    /// Entfernt, was `weg` nennt, und zählt es (gibt nichts frei: die PCM hält auch der Klangspeicher).
    fn entferne(&mut self, weg: impl Fn(&Stimme) -> bool) {
        let b = &mut self.beendet;
        self.stimmen.retain(|s| {
            let w = weg(s);
            b.0 += w as usize;
            b.1 += (w && !s.schleife) as usize;
            !w
        });
    }

    /// Neuer Geräte-Strom (der alte ist zu): seine Abtastrate; nach einer Unterbrechung sanft einsetzen, inzwischen Gestopptes
    /// nicht mehr anspielen.
    #[cfg(any(target_os = "android", test))]
    fn neuer_strom(&mut self, rate: f64, unterbrochen: bool) {
        self.rate = rate;
        if unterbrochen {
            self.blende = Gleiter::default();
            self.entferne(|s| s.aus);
        }
        for s in &mut self.stimmen {
            s.neu = true;
        }
    }

    /// `aus.len() / 2` Frames mischen (überschreibt `aus`).
    pub fn mische(&mut self, aus: &mut [f32]) {
        for x in aus.iter_mut() {
            *x = 0.0;
        }
        let frames = aus.len() / 2;
        if frames == 0 {
            return;
        }
        let h = self.hoerer;
        let gesamt = self.laut;
        let (rate, fein) = (self.rate, self.fein);
        let (gleiten, ausblenden) = if fein { (self.frames(GLEITEN), self.frames(BLENDE)) } else { (frames, frames) };
        for s in self.stimmen.iter_mut() {
            // Ziel-Werte dieses Blocks
            let (mut g, mut pan, mut fc) = (s.laut, s.pan, 20_000.0);
            if let Some(l) = s.lage {
                let (gr, pr, tr) = raum(l, s.reichweite, &h);
                g *= gr;
                pan = (pan + pr).clamp(-1.0, 1.0);
                fc = tr;
            }
            if s.aus {
                g = 0.0;
            }
            let w = (pan + 1.0) * std::f64::consts::FRAC_PI_4;
            let (zl, zr) = ((g * w.cos()) as f32 * gesamt, (g * w.sin()) as f32 * gesamt);
            if s.neu {
                s.gl = Gleiter::bei(zl);
                s.gr = Gleiter::bei(zr);
                s.gt = Gleiter::bei(s.ton as f32);
                s.neu = false;
            }
            let dauer = if s.aus { ausblenden } else { gleiten };
            s.gl.auf(zl, dauer);
            s.gr.auf(zr, dauer);
            s.gt.auf(s.ton as f32, gleiten);
            let a = if fc >= 19_000.0 { 1.0 } else { (1.0 - (-2.0 * std::f64::consts::PI * fc / rate).exp()) as f32 };
            let n = s.frames();
            // Stereo-Klänge ohne Lage behalten links/rechts (Panorama als Balance, Mitte = volle Stärke); mit Lage mono gemischt
            let stereo = s.kanaele == 2 && s.lage.is_none();
            // Quell-Frames je Geräte-Frame bei Tonhöhe 1
            let je = s.rate / rate;
            let schritt = s.ton * je;
            for f in 0..frames {
                if s.pos >= n as f64 {
                    if s.schleife && n > 0 {
                        s.pos %= n as f64; // winziger Klang, hohe Tonhöhe: ein Schritt überspringt ihn auch mehrfach
                    } else {
                        break;
                    }
                }
                let i = s.pos as usize;
                let t = (s.pos - i as f64) as f32;
                let j = if i + 1 < n { Some(i + 1) } else if s.schleife { Some(0) } else { None };
                let lies = |k: usize| {
                    let a0 = s.wert(i, k);
                    let a1 = j.map(|j| s.wert(j, k)).unwrap_or(0.0);
                    a0 + (a1 - a0) * t
                };
                let (xl, xr) = if s.kanaele == 2 { (lies(0), lies(1)) } else { let x = lies(0); (x, x) };
                let (gl, gr) = (s.gl.weiter(), s.gr.weiter());
                if stereo {
                    s.tief += a * (xl - s.tief);
                    s.tief_r += a * (xr - s.tief_r);
                    aus[2 * f] += s.tief * gl * std::f32::consts::SQRT_2;
                    aus[2 * f + 1] += s.tief_r * gr * std::f32::consts::SQRT_2;
                } else {
                    let x = if s.kanaele == 2 { (xl + xr) * 0.5 } else { xl };
                    s.tief += a * (x - s.tief);
                    aus[2 * f] += s.tief * gl;
                    aus[2 * f + 1] += s.tief * gr;
                }
                s.pos += if fein { s.gt.weiter() as f64 * je } else { schritt };
            }
        }
        self.entferne(|s| s.aus && s.gl.rest == 0 && s.gr.rest == 0 || !s.schleife && s.pos >= s.frames() as f64);
        for x in aus.iter_mut() {
            *x = x.clamp(-1.0, 1.0);
        }
    }
}

/// f32 (−1 … 1) → i16
fn als_i16(x: f32) -> i16 {
    (x * 32767.0).round().clamp(-32768.0, 32767.0) as i16
}

// ---------------------------------------------------------------- Wiedergabe

enum Ziel {
    Geraet,
    Datei { pfad: PathBuf, daten: Vec<i16>, bild: u64 },
}

/// Wiedergabe eines Laufs (geteilt zwischen Programm-Thread und Gerät).
pub struct Wiedergabe {
    mischer: Mutex<Mischer>,
    ziel: Mutex<Ziel>,
    laeuft: AtomicBool,
    /// App verdeckt (Android): Stille, die Spuren bleiben stehen
    pausiert: AtomicBool,
    gestartet: AtomicBool,
    halt: Arc<AtomicBool>,
    /// Aufträge für einen Mischer im Echtzeit-Faden; `None`: Mischer unter der Sperre
    zulauf: Option<Zulauf>,
    /// Faden des Geräts, wenn er auf Pause und Ende wartet
    wecker: OnceLock<std::thread::Thread>,
    bei_start: OnceLock<Box<dyn Fn() + Send + Sync>>,
    faden: Mutex<Option<std::thread::JoinHandle<()>>>,
}

impl std::fmt::Debug for Wiedergabe {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Wiedergabe")
    }
}

impl Wiedergabe {
    /// Wiedergabe über das Gerät (geöffnet beim ersten Ereignis).
    pub fn geraet() -> Arc<Wiedergabe> {
        let w = Wiedergabe::mit(Ziel::Geraet, cfg!(target_os = "android"));
        // Prüfhilfe `PIZZA_KLANG_STILL=1`: das Gerät läuft, gespielt wird Stille (Gerätepfad testen, ohne etwas zu hören)
        if std::env::var("PIZZA_KLANG_STILL").map(|v| v == "1").unwrap_or(false) {
            w.mischer().laut = 0.0;
        }
        w
    }
    /// Wiedergabe in eine WAV-Datei (48 kHz, 16 Bit, stereo), geschrieben bei [`Wiedergabe::ende`].
    pub fn datei(pfad: PathBuf) -> Arc<Wiedergabe> {
        Wiedergabe::mit(Ziel::Datei { pfad, daten: Vec::new(), bild: 0 }, false)
    }
    fn mit(ziel: Ziel, echtzeit: bool) -> Arc<Wiedergabe> {
        Arc::new(Wiedergabe {
            mischer: Mutex::new(if echtzeit { Mischer::fein() } else { Mischer::default() }),
            ziel: Mutex::new(ziel),
            laeuft: AtomicBool::new(true),
            pausiert: AtomicBool::new(false),
            gestartet: AtomicBool::new(false),
            halt: Arc::new(AtomicBool::new(false)),
            zulauf: echtzeit.then(Zulauf::default),
            wecker: OnceLock::new(),
            bei_start: OnceLock::new(),
            faden: Mutex::new(None),
        })
    }

    fn mischer(&self) -> std::sync::MutexGuard<'_, Mischer> {
        self.mischer.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Ereignis des Moduls (Programm-Thread).
    pub fn ereignis(self: &Arc<Self>, json: &str, pcm: Option<Pcm<'_>>) {
        if !self.laeuft.load(Ordering::Relaxed) {
            return;
        }
        match &self.zulauf {
            Some(z) => {
                let verdeckt = self.pausiert.load(Ordering::Relaxed);
                z.ereignis(json, pcm, verdeckt);
                if verdeckt {
                    self.wecke_geraet();
                }
            }
            None => self.mischer().ereignis(json, pcm),
        }
        let geraet = matches!(*self.ziel.lock().unwrap_or_else(|e| e.into_inner()), Ziel::Geraet);
        if geraet && !self.gestartet.swap(true, Ordering::Relaxed) {
            if let Some(f) = self.bei_start.get() {
                f();
            }
            let w = self.clone();
            let halt = self.halt.clone();
            let faden = std::thread::Builder::new().name("klang".into()).spawn(move || {
                if let Err(grund) = geraet::spiele(&w, &halt) {
                    eprintln!("Kein Ton: {} – das Programm läuft stumm weiter.", grund);
                    w.verstumme();
                }
            });
            if let Ok(f) = faden {
                *self.faden.lock().unwrap_or_else(|e| e.into_inner()) = Some(f);
            }
        }
    }

    /// `was` läuft einmal, sobald zum ersten Mal ein Gerät gebraucht wird (Programm-Thread; Android: Tonfokus anfordern).
    pub fn bei_start(&self, was: impl Fn() + Send + Sync + 'static) {
        let _ = self.bei_start.set(Box::new(was));
    }

    /// Tonfokus (Android): 1 = voll, 0 = eine andere App hat das Wort. Die Spuren laufen weiter, das Programm auch.
    pub fn fokus(&self, pegel: f32) {
        if let Some(z) = &self.zulauf {
            z.setze_fokus(pegel);
        }
    }

    /// Klingt noch etwas aus? Angehaltenes nicht: es rückt nicht vor.
    fn klingt_aus(&self) -> bool {
        match &self.zulauf {
            Some(z) => z.klingt() && !self.pausiert.load(Ordering::Relaxed),
            None => self.mischer().stimmen.iter().any(|s| !s.schleife),
        }
    }

    /// Kein Gerät (mehr) oder der Geräte-Faden hört auf: alles freigeben, weitere Ereignisse entfallen, nichts klingt aus.
    fn verstumme(&self) {
        self.laeuft.store(false, Ordering::Relaxed);
        self.mischer().stimmen = Vec::new();
        if let Some(z) = &self.zulauf {
            z.vergiss();
        }
    }

    /// Verdeckt oder zu Ende: kein Ton, das Gerät darf zu.
    #[cfg(any(target_os = "android", test))]
    fn soll_ruhen(&self) -> bool {
        self.pausiert.load(Ordering::Acquire) || self.halt.load(Ordering::Acquire)
    }

    fn wecke_geraet(&self) {
        std::sync::atomic::fence(Ordering::SeqCst);
        if let Some(f) = self.wecker.get() {
            f.unpark();
        }
    }

    /// Ein Herd-Bild wurde gesendet: Hörer aus dem Bildpaket; bei Datei-Ziel die Takte bis hierher mischen.
    pub fn bild(&self, bildnummer: u64, paket: Option<&[u8]>) {
        if let Some(h) = paket.and_then(hoerer_aus_paket) {
            match &self.zulauf {
                Some(z) => z.hoerer(h),
                None => self.mischer().setze_hoerer(h),
            }
        }
        let mut z = self.ziel.lock().unwrap_or_else(|e| e.into_inner());
        if let Ziel::Datei { daten, bild, .. } = &mut *z {
            if bildnummer > *bild {
                let frames = (bildnummer - *bild) as usize * FRAMES_JE_TAKT;
                *bild = bildnummer;
                let mut puf = vec![0f32; frames * 2];
                self.mischer().mische(&mut puf);
                daten.extend(puf.iter().map(|&x| als_i16(x)));
            }
        }
    }

    /// Programmende: Gerät anhalten bzw. Datei schreiben (Rest bis höchstens 10 s auslaufen lassen).
    pub fn ende(&self) {
        self.laeuft.store(false, Ordering::Relaxed);
        // Gerät: Spuren ohne Schleife ausklingen lassen (höchstens 10 s) – ein Programm ohne Herd ist sonst schneller fertig
        // als sein erster Ton
        if self.gestartet.load(Ordering::Relaxed) {
            let t0 = std::time::Instant::now();
            // ist der Gerätefaden fertig (kein Gerät), mischt niemand mehr
            let fertig = || self.faden.lock().unwrap_or_else(|e| e.into_inner()).as_ref().map_or(true, |f| f.is_finished());
            while t0.elapsed() < std::time::Duration::from_secs(10) && !fertig() && self.klingt_aus() {
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
        }
        self.halt.store(true, Ordering::Relaxed);
        self.wecke_geraet();
        if let Some(f) = self.faden.lock().unwrap_or_else(|e| e.into_inner()).take() {
            let _ = f.join();
        }
        let mut z = self.ziel.lock().unwrap_or_else(|e| e.into_inner());
        if let Ziel::Datei { pfad, daten, bild } = &mut *z {
            let mut puf = vec![0f32; FRAMES_JE_TAKT * 2];
            // ohne Herd-Bilder: mindestens 5 s (Schleifen hörbar), sonst bis die letzte Spur ohne Schleife aus ist
            let mindestens = if *bild == 0 { 300 } else { 0 };
            for i in 0..600 {
                let mut m = self.mischer();
                if i >= mindestens && m.stimmen.iter().all(|s| s.schleife) {
                    break;
                }
                m.mische(&mut puf);
                drop(m);
                daten.extend(puf.iter().map(|&x| als_i16(x)));
            }
            if let Err(e) = std::fs::write(&*pfad, wav(daten)) {
                eprintln!("Klang-Datei {} lässt sich nicht schreiben: {}", pfad.display(), e);
            }
        }
    }

    /// Anhalten bzw. weiterspielen (App verdeckt oder wieder da): so lange liefert das Gerät Stille, die Spuren rücken nicht vor.
    /// Unter Android blendet der Ton dabei aus und ein, und das Gerät ist so lange zu. Blockiert nicht.
    pub fn pausiere(&self, an: bool) {
        self.pausiert.store(an, Ordering::Relaxed);
        self.wecke_geraet();
    }

    /// Mischt einen Block im Echtzeit-Faden: wartet nie, fordert keinen Speicher an und gibt keinen frei. Den Mischer hat dieser
    /// Faden für sich; nur solange kein Strom offen ist, nimmt ihn der Geräte-Faden.
    #[cfg(any(target_os = "android", test))]
    fn block_echtzeit(&self, puf: &mut [f32]) {
        use std::sync::TryLockError;
        let mut m = match (self.mischer.try_lock(), &self.zulauf) {
            (Ok(m), Some(_)) => m,
            (Err(TryLockError::Poisoned(e)), Some(_)) => e.into_inner(),
            _ => return puf.fill(0.0),
        };
        let Some(z) = &self.zulauf else { return };
        z.leere_in(&mut m);
        let halt = self.soll_ruhen() || z.schliesst.load(Ordering::Acquire);
        let still = |m: &Mischer| halt && m.blende.ist == 0.0;
        if still(&m) {
            puf.fill(0.0);
        } else {
            m.mische(puf);
            let dauer = m.frames(BLENDE);
            m.blende.auf(if halt { 0.0 } else { z.fokus() }, dauer);
            for f in puf.chunks_exact_mut(2) {
                let g = m.blende.weiter();
                f[0] *= g;
                f[1] *= g;
            }
            z.verbuche(&mut m);
        }
        z.still.store(still(&m), Ordering::Release);
    }

    /// Mischt einen Block (Gerät).
    #[cfg_attr(target_os = "android", allow(dead_code))]
    fn block(&self, puf: &mut [f32]) {
        if self.pausiert.load(Ordering::Relaxed) {
            puf.fill(0.0);
            return;
        }
        self.mischer().mische(puf);
    }
}

/// WAV-Datei (RIFF, PCM 16 Bit, stereo, 48 kHz).
pub fn wav(daten: &[i16]) -> Vec<u8> {
    let n = (daten.len() * 2) as u32;
    let mut b = Vec::with_capacity(44 + n as usize);
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(36 + n).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&2u16.to_le_bytes());
    b.extend_from_slice(&(RATE as u32).to_le_bytes());
    b.extend_from_slice(&(RATE as u32 * 4).to_le_bytes());
    b.extend_from_slice(&4u16.to_le_bytes());
    b.extend_from_slice(&16u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&n.to_le_bytes());
    for s in daten {
        b.extend_from_slice(&s.to_le_bytes());
    }
    b
}

// ---------------------------------------------------------------- Geräte

/// Frames je Geräte-Puffer (20 ms).
#[cfg(any(windows, target_os = "linux"))]
const BLOCK: usize = 960;

#[cfg(windows)]
mod geraet {
    //! Windows: `waveOut` aus winmm.dll (zur Laufzeit geladen), Ereignis-Rückruf, vier Puffer à 20 ms.
    use super::{als_i16, Wiedergabe, BLOCK};
    use herd_klang::RATE;
    use std::sync::atomic::{AtomicBool, Ordering};

    #[repr(C)]
    struct WaveFormat {
        format: u16,
        kanaele: u16,
        rate: u32,
        bytes_je_s: u32,
        block: u16,
        bits: u16,
        extra: u16,
    }
    #[repr(C)]
    struct WaveHdr {
        daten: *mut u8,
        laenge: u32,
        aufgenommen: u32,
        nutzer: usize,
        flags: u32,
        schleifen: u32,
        naechster: *mut WaveHdr,
        reserviert: usize,
    }
    const WHDR_DONE: u32 = 1;
    const CALLBACK_EVENT: u32 = 0x0005_0000;
    const WAVE_MAPPER: u32 = 0xFFFF_FFFF;
    type Open = unsafe extern "system" fn(*mut usize, u32, *const WaveFormat, usize, usize, u32) -> u32;
    type Hdr = unsafe extern "system" fn(usize, *mut WaveHdr, u32) -> u32;
    type Einfach = unsafe extern "system" fn(usize) -> u32;

    #[link(name = "kernel32")]
    extern "system" {
        fn LoadLibraryW(name: *const u16) -> isize;
        fn GetProcAddress(m: isize, name: *const u8) -> *const core::ffi::c_void;
        fn CreateEventW(attr: *const core::ffi::c_void, manuell: i32, start: i32, name: *const u16) -> isize;
        fn WaitForSingleObject(h: isize, ms: u32) -> u32;
        fn CloseHandle(h: isize) -> i32;
    }

    pub fn spiele(w: &Wiedergabe, halt: &AtomicBool) -> Result<(), String> {
        unsafe {
            let name: Vec<u16> = "winmm.dll\0".encode_utf16().collect();
            let dll = LoadLibraryW(name.as_ptr());
            if dll == 0 {
                return Err("winmm.dll fehlt".into());
            }
            let f = |n: &[u8]| GetProcAddress(dll, n.as_ptr());
            let (o, p, wr, up, rs, cl) = (f(b"waveOutOpen\0"), f(b"waveOutPrepareHeader\0"), f(b"waveOutWrite\0"), f(b"waveOutUnprepareHeader\0"), f(b"waveOutReset\0"), f(b"waveOutClose\0"));
            if [o, p, wr, up, rs, cl].iter().any(|x| x.is_null()) {
                return Err("waveOut fehlt in winmm.dll".into());
            }
            let (open, prep, write, unprep, reset, close): (Open, Hdr, Hdr, Hdr, Einfach, Einfach) = (
                core::mem::transmute(o),
                core::mem::transmute(p),
                core::mem::transmute(wr),
                core::mem::transmute(up),
                core::mem::transmute(rs),
                core::mem::transmute(cl),
            );
            let ereignis = CreateEventW(core::ptr::null(), 0, 0, core::ptr::null());
            let fmt = WaveFormat { format: 1, kanaele: 2, rate: RATE as u32, bytes_je_s: RATE as u32 * 4, block: 4, bits: 16, extra: 0 };
            let mut h: usize = 0;
            if open(&mut h, WAVE_MAPPER, &fmt, ereignis as usize, 0, CALLBACK_EVENT) != 0 {
                CloseHandle(ereignis);
                return Err("kein Audiogerät (waveOutOpen)".into());
            }
            let mut puffer: Vec<Vec<i16>> = (0..4).map(|_| vec![0i16; BLOCK * 2]).collect();
            let mut kopf: Vec<WaveHdr> = puffer
                .iter_mut()
                .map(|b| WaveHdr { daten: b.as_mut_ptr() as *mut u8, laenge: (BLOCK * 4) as u32, aufgenommen: 0, nutzer: 0, flags: 0, schleifen: 0, naechster: core::ptr::null_mut(), reserviert: 0 })
                .collect();
            let gr = core::mem::size_of::<WaveHdr>() as u32;
            for k in kopf.iter_mut() {
                prep(h, k, gr);
                k.flags |= WHDR_DONE;
            }
            let mut mix = vec![0f32; BLOCK * 2];
            while !halt.load(Ordering::Relaxed) {
                let mut geschrieben = false;
                for (i, k) in kopf.iter_mut().enumerate() {
                    if k.flags & WHDR_DONE != 0 {
                        w.block(&mut mix);
                        for (z, &x) in puffer[i].iter_mut().zip(mix.iter()) {
                            *z = als_i16(x);
                        }
                        k.flags &= !WHDR_DONE;
                        write(h, k, gr);
                        geschrieben = true;
                    }
                }
                if !geschrieben {
                    WaitForSingleObject(ereignis, 50);
                }
            }
            reset(h);
            for k in kopf.iter_mut() {
                unprep(h, k, gr);
            }
            close(h);
            CloseHandle(ereignis);
            Ok(())
        }
    }
}

#[cfg(target_os = "linux")]
mod geraet {
    //! Linux: ALSA aus `libasound.so.2` per `dlopen` (keine NEEDED-Bibliothek, K-130), Gerät „default“, 60 ms Latenz.
    use super::{als_i16, Wiedergabe, BLOCK};
    use core::ffi::{c_char, c_int, c_long, c_uint, c_ulong, c_void};
    use herd_klang::RATE;
    use std::sync::atomic::{AtomicBool, Ordering};

    extern "C" {
        fn dlopen(name: *const c_char, flags: c_int) -> *mut c_void;
        fn dlsym(h: *mut c_void, name: *const c_char) -> *mut c_void;
    }
    type Open = unsafe extern "C" fn(*mut *mut c_void, *const c_char, c_int, c_int) -> c_int;
    type Params = unsafe extern "C" fn(*mut c_void, c_int, c_int, c_uint, c_uint, c_int, c_uint) -> c_int;
    type Writei = unsafe extern "C" fn(*mut c_void, *const c_void, c_ulong) -> c_long;
    type Recover = unsafe extern "C" fn(*mut c_void, c_int, c_int) -> c_int;
    type Close = unsafe extern "C" fn(*mut c_void) -> c_int;

    pub fn spiele(w: &Wiedergabe, halt: &AtomicBool) -> Result<(), String> {
        unsafe {
            let lib = dlopen(c"libasound.so.2".as_ptr(), 2);
            if lib.is_null() {
                return Err("libasound.so.2 fehlt (ALSA)".into());
            }
            let f = |n: &core::ffi::CStr| dlsym(lib, n.as_ptr());
            let (o, p, wr, rc, cl) = (f(c"snd_pcm_open"), f(c"snd_pcm_set_params"), f(c"snd_pcm_writei"), f(c"snd_pcm_recover"), f(c"snd_pcm_close"));
            if [o, p, wr, rc, cl].iter().any(|x| x.is_null()) {
                return Err("ALSA-Funktionen fehlen".into());
            }
            let (open, params, writei, recover, close): (Open, Params, Writei, Recover, Close) =
                (core::mem::transmute(o), core::mem::transmute(p), core::mem::transmute(wr), core::mem::transmute(rc), core::mem::transmute(cl));
            let mut pcm: *mut c_void = core::ptr::null_mut();
            if open(&mut pcm, c"default".as_ptr(), 0, 0) < 0 {
                return Err("kein Audiogerät (snd_pcm_open)".into());
            }
            // S16_LE = 2, RW_INTERLEAVED = 3, stereo, 48 kHz, Resampling erlaubt, 60 ms
            if params(pcm, 2, 3, 2, RATE as c_uint, 1, 60_000) < 0 {
                close(pcm);
                return Err("Audiogerät lehnt 48 kHz stereo ab".into());
            }
            let mut mix = vec![0f32; BLOCK * 2];
            let mut aus = vec![0i16; BLOCK * 2];
            while !halt.load(Ordering::Relaxed) {
                w.block(&mut mix);
                for (z, &x) in aus.iter_mut().zip(mix.iter()) {
                    *z = als_i16(x);
                }
                let mut rest = 0usize;
                while rest < BLOCK && !halt.load(Ordering::Relaxed) {
                    let n = writei(pcm, aus[rest * 2..].as_ptr() as *const c_void, (BLOCK - rest) as c_ulong);
                    if n < 0 {
                        if recover(pcm, n as c_int, 1) < 0 {
                            close(pcm);
                            return Err("Audiogerät verloren".into());
                        }
                    } else {
                        rest += n as usize;
                    }
                }
            }
            close(pcm);
            Ok(())
        }
    }
}

#[cfg(target_os = "android")]
use aaudio as geraet;

#[cfg(not(any(windows, target_os = "linux", target_os = "android")))]
mod geraet {
    use super::Wiedergabe;
    use std::sync::atomic::AtomicBool;
    pub fn spiele(_w: &Wiedergabe, _halt: &AtomicBool) -> Result<(), String> {
        Err("auf diesem System gibt es noch keine Tonausgabe".into())
    }
}

/// Zählt je Faden, wie oft Speicher angefordert oder freigegeben wurde (der Echtzeit-Weg darf beides nicht).
#[cfg(test)]
mod pruef {
    use std::alloc::{GlobalAlloc, Layout, System};
    use std::cell::Cell;

    struct Zaehler;
    thread_local! {
        static ZAHL: Cell<usize> = const { Cell::new(0) };
    }
    fn zaehle() {
        let _ = ZAHL.try_with(|z| z.set(z.get() + 1));
    }
    unsafe impl GlobalAlloc for Zaehler {
        unsafe fn alloc(&self, l: Layout) -> *mut u8 {
            zaehle();
            unsafe { System.alloc(l) }
        }
        unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
            zaehle();
            unsafe { System.dealloc(p, l) }
        }
    }
    #[global_allocator]
    static SPEICHER: Zaehler = Zaehler;

    pub fn speicher() -> usize {
        ZAHL.with(|z| z.get())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ton(k: &mut herd_klang::Klaenge) -> Vec<i16> {
        let id = k.ton(440.0, 0.1, "sinus", 0.5, 0.0, 0.0, 0.0).unwrap();
        k.pcm(id).unwrap().to_vec()
    }

    #[test]
    fn json_felder() {
        let j = "{\"art\":\"setze\",\"spur\":3,\"lautstaerke\":0.5,\"tonhoehe\":1,\"panorama\":-0.25,\"lage\":[1,2.5,-3],\"reichweite\":30}";
        assert_eq!(text(j, "art"), Some("setze"));
        assert_eq!(zahl(j, "spur"), Some(3.0));
        assert_eq!(zahl(j, "panorama"), Some(-0.25));
        assert_eq!(lage(j), Some((1.0, 2.5, -3.0)));
        assert_eq!(lage("{\"lage\":null}"), None);
    }

    #[test]
    fn mischen_spielen_stoppen() {
        let mut k = herd_klang::Klaenge::neu();
        let p = ton(&mut k);
        let mut m = Mischer::default();
        m.ereignis("{\"art\":\"spiele\",\"spur\":1,\"klang\":\"aa\",\"lautstaerke\":1,\"tonhoehe\":1,\"panorama\":0,\"schleife\":false}", Some((&p, 48_000, 1)));
        m.ereignis("{\"art\":\"spiele\",\"spur\":2,\"klang\":\"aa\",\"lautstaerke\":1,\"tonhoehe\":2,\"panorama\":1,\"schleife\":true}", None);
        assert_eq!(m.anzahl(), 2);
        let mut puf = vec![0f32; 2 * 2400];
        m.mische(&mut puf);
        assert!(puf.iter().any(|&x| x.abs() > 0.05), "es klingt");
        // Spur 2 ganz rechts: links nur Spur 1
        m.mische(&mut puf);
        assert_eq!(m.anzahl(), 1, "Spur 1 ist nach 0.1 s aus");
        m.ereignis("{\"art\":\"stoppe\",\"spur\":2}", None);
        m.mische(&mut puf);
        assert_eq!(m.anzahl(), 0);
    }

    /// Winzige Klänge in Schleife bei höchster Tonhöhe: ein Schritt überspringt den ganzen Klang – kein Griff daneben
    #[test]
    fn winzige_schleife() {
        for p in [&[1000i16][..], &[1000, 2000, 3000, 2000, 1000]] {
            let mut m = Mischer::default();
            m.ereignis("{\"art\":\"spiele\",\"spur\":1,\"klang\":\"aa\",\"lautstaerke\":1,\"tonhoehe\":8,\"panorama\":0,\"schleife\":true}", Some((p, 96_000, 1)));
            let mut puf = vec![0f32; 2 * 2400];
            m.mische(&mut puf);
            assert_eq!(m.anzahl(), 1);
            assert!(puf.iter().any(|&x| x > 0.001), "es klingt");
        }
    }

    /// Ohne Gerät mischt niemand: Spuren sammeln sich nicht an, und das Programmende wartet nicht auf sie
    #[test]
    fn ohne_geraet_kein_warten() {
        let mut k = herd_klang::Klaenge::neu();
        let p = ton(&mut k);
        let spiele = "{\"art\":\"spiele\",\"spur\":1,\"klang\":\"aa\",\"lautstaerke\":1,\"tonhoehe\":1,\"panorama\":0,\"schleife\":false}";
        let w = Wiedergabe::mit(Ziel::Geraet, false);
        w.gestartet.store(true, Ordering::Relaxed); // kein echtes Gerät im Test
        let g = w.clone();
        *w.faden.lock().unwrap() = Some(std::thread::spawn(move || g.verstumme()));
        while !w.faden.lock().unwrap().as_ref().unwrap().is_finished() {
            std::thread::yield_now();
        }
        w.ereignis(spiele, Some((&p, 48_000, 1)));
        assert_eq!(w.mischer().anzahl(), 0);
        // Ereignis zwischen Prüfung und Verstummen: die Spur bleibt liegen, das Ende wartet trotzdem nicht
        w.mischer().ereignis(spiele, Some((&p, 48_000, 1)));
        let t0 = std::time::Instant::now();
        w.ende();
        assert!(t0.elapsed() < std::time::Duration::from_secs(5));
    }

    /// H-K22 Schall: „raum“ setzt Pegel, Tonhöhe und Panorama (vom Kern am Hörer gerechnet), ohne Lage
    #[test]
    fn raum_setzt_pegel_und_panorama() {
        let mut k = herd_klang::Klaenge::neu();
        let p = ton(&mut k);
        let mut m = Mischer::default();
        m.ereignis("{\"art\":\"spiele\",\"spur\":1,\"klang\":\"aa\",\"lautstaerke\":1,\"tonhoehe\":1,\"panorama\":0,\"schleife\":true}", Some((&p, 48_000, 1)));
        m.ereignis("{\"art\":\"raum\",\"spur\":1,\"lautstaerke\":0.5,\"tonhoehe\":1.25,\"panorama\":1}", None);
        assert_eq!((m.stimmen[0].laut, m.stimmen[0].ton, m.stimmen[0].pan, m.stimmen[0].lage), (0.5, 1.25, 1.0, None));
        let mut puf = vec![0f32; 2 * 2400];
        m.mische(&mut puf);
        m.mische(&mut puf);
        assert!(puf.iter().step_by(2).all(|&x| x.abs() < 1e-6), "links still");
        assert!(puf.iter().skip(1).step_by(2).any(|&x| x.abs() > 0.02), "rechts klingt");
    }

    /// H-K19a: geladener Klang mit eigener Rate (24 kHz → halb so viele Quell-Frames je Geräte-Frame) und Stereo
    #[test]
    fn eigene_rate_und_stereo() {
        let mut m = Mischer::default();
        // 0,1 s Stereo bei 24 kHz: links laut, rechts still
        let p: Vec<i16> = (0..2400).flat_map(|i| [if i % 2 == 0 { 20_000 } else { -20_000 }, 0]).collect();
        let spiele = |spur: u32| format!("{{\"art\":\"spiele\",\"spur\":{},\"klang\":\"st\",\"lautstaerke\":1,\"tonhoehe\":1,\"panorama\":0,\"schleife\":false}}", spur);
        m.ereignis(&spiele(1), Some((&p, 24_000, 2)));
        let mut puf = vec![0f32; 2 * 4800];
        m.mische(&mut puf);
        assert!(puf.iter().step_by(2).any(|&x| x.abs() > 0.1), "links klingt");
        assert!(puf.iter().skip(1).step_by(2).all(|&x| x.abs() < 1e-6), "rechts still");
        assert_eq!(m.anzahl(), 0, "0,1 s bei 24 kHz sind nach 4800 Geräte-Frames vorbei");
        m.ereignis(&spiele(2), None);
        let mut kurz = vec![0f32; 2 * 4799];
        m.mische(&mut kurz);
        assert_eq!(m.anzahl(), 1, "ein Frame fehlt noch");
    }

    #[test]
    fn hoerer_aus_bildpaket() {
        let mut k = herd_kern::Kern::neu();
        let t = b"";
        assert!(k.welt_neu(320.0, 180.0, t) >= 0);
        let n = k.bild(1);
        assert!(n > 0);
        let h = hoerer_aus_paket(k.paket()).expect("SZENE");
        assert!((h.rechts_x * h.rechts_x + h.rechts_y * h.rechts_y + h.rechts_z * h.rechts_z - 1.0).abs() < 1e-6);
        assert!(hoerer_aus_paket(b"XXXX").is_none());
    }

    #[test]
    fn pause_haelt_die_spuren_an() {
        let mut k = herd_klang::Klaenge::neu();
        let p = ton(&mut k);
        let w = Wiedergabe::mit(Ziel::Geraet, false);
        w.mischer().ereignis("{\"art\":\"spiele\",\"spur\":1,\"klang\":\"aa\",\"lautstaerke\":1,\"tonhoehe\":1,\"panorama\":0,\"schleife\":false}", Some((&p, 48_000, 1)));
        let mut puf = vec![1f32; 2 * 4800];
        w.pausiere(true);
        for _ in 0..3 {
            w.block(&mut puf);
            assert!(puf.iter().all(|&x| x == 0.0), "Stille");
        }
        w.pausiere(false);
        w.block(&mut puf);
        assert!(puf.iter().any(|&x| x.abs() > 0.05), "der ganze Ton kommt erst nach der Pause");
    }

    const LOOP: &str = "{\"art\":\"spiele\",\"spur\":1,\"klang\":\"aa\",\"lautstaerke\":1,\"tonhoehe\":1,\"panorama\":0,\"schleife\":true}";

    /// Fein: dieselbe Ausgabe, egal wie lang die Blöcke des Geräts sind; ein Stopp blendet 30 ms aus statt einen Block
    #[test]
    fn fein_haengt_nicht_an_der_blocklaenge() {
        let laut = vec![20_000i16; 4800];
        let lauf = |block: usize| -> Vec<f32> {
            let mut m = Mischer::fein();
            m.ereignis(LOOP, Some((&laut, 48_000, 1)));
            let mut aus = vec![];
            let mut puf = vec![0f32; 2 * block];
            while aus.len() < 2 * 9600 {
                match aus.len() / 2 {
                    960 => m.ereignis("{\"art\":\"raum\",\"spur\":1,\"lautstaerke\":0.5,\"tonhoehe\":2,\"panorama\":0}", None),
                    4800 => m.ereignis("{\"art\":\"stoppe\",\"spur\":1}", None),
                    _ => {}
                }
                m.mische(&mut puf);
                aus.extend(&puf);
            }
            assert_eq!(m.anzahl(), 0);
            aus
        };
        let (kurz, lang) = (lauf(96), lauf(960));
        assert!(kurz.iter().zip(&lang).all(|(a, b)| (a - b).abs() < 1e-3), "96 und 960 Frames klingen gleich");
        assert!(kurz.chunks_exact(2).map(|f| f[0]).collect::<Vec<_>>().windows(2).all(|w| (w[0] - w[1]).abs() < 0.001), "kein Sprung, kein Knacken");
        assert!(kurz[2 * (4800 + 1400)] > 0.0 && kurz[2 * (4800 + 1440)..].iter().all(|&x| x == 0.0), "nach 30 ms still");
        assert!((kurz[2 * 4700] / kurz[0] - 0.5).abs() < 0.01, "halber Pegel");
    }

    /// Winzige Schleife, hohe Tonhöhe, langsames Gerät: ein Schritt überspringt den Klang mehrfach – kein Griff daneben
    #[test]
    fn fein_winzige_schleife() {
        for p in [&[1000i16][..], &[1000, 2000, 3000, 2000, 1000]] {
            let mut m = Mischer::fein();
            m.neuer_strom(16_000.0, false);
            m.ereignis(&LOOP.replace("\"tonhoehe\":1", "\"tonhoehe\":8"), Some((p, 96_000, 1)));
            let mut puf = [0f32; 2 * 96];
            m.mische(&mut puf);
            assert_eq!(m.anzahl(), 1);
            assert!(puf.iter().any(|&x| x > 0.001), "es klingt");
        }
    }

    /// Doppler (K-170): die Tonhöhe gleitet in 20 ms zum neuen Wert, statt zu springen
    #[test]
    fn fein_gleitet_die_tonhoehe() {
        let mut m = Mischer::fein();
        m.ereignis(LOOP, Some((&vec![1000i16; 48_000], 48_000, 1)));
        let mut puf = [0f32; 2 * 96];
        m.mische(&mut puf);
        m.ereignis("{\"art\":\"raum\",\"spur\":1,\"lautstaerke\":1,\"tonhoehe\":2,\"panorama\":0}", None);
        let mut wege = vec![];
        for _ in 0..12 {
            let vorher = m.stimmen[0].pos;
            m.mische(&mut puf);
            wege.push((m.stimmen[0].pos - vorher) / 96.0);
        }
        assert!(wege[0] > 1.0 && wege[0] < 1.1, "{wege:?}");
        assert!(wege.windows(2).all(|w| w[1] >= w[0] - 1e-6 && w[1] - w[0] < 0.11), "{wege:?}");
        assert!((wege[10] - 2.0).abs() < 1e-4, "{wege:?}");
    }

    /// Geräte mit anderer Rate: gleiche Tonhöhe und Dauer
    #[test]
    fn ausgabe_mit_der_rate_des_geraets() {
        let mut k = herd_klang::Klaenge::neu();
        let p = ton(&mut k);
        let nulldurchgaenge = |rate: f64| {
            let mut m = Mischer::fein();
            m.neuer_strom(rate, false);
            m.ereignis("{\"art\":\"spiele\",\"spur\":1,\"klang\":\"aa\",\"lautstaerke\":1,\"tonhoehe\":1,\"panorama\":0,\"schleife\":false}", Some((&p, 48_000, 1)));
            let mut puf = vec![0f32; 2 * (rate * 0.1) as usize + 4];
            m.mische(&mut puf);
            assert_eq!(m.anzahl(), 0, "0,1 s bei {rate} Hz");
            let l: Vec<f32> = puf.chunks_exact(2).map(|f| f[0]).collect();
            l.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count()
        };
        assert_eq!(nulldurchgaenge(48_000.0), 44);
        assert_eq!(nulldurchgaenge(44_100.0), 44);
        assert_eq!(nulldurchgaenge(16_000.0), 44);
    }

    #[test]
    fn wav_kopf() {
        let b = wav(&[0, 1, 2, 3]);
        assert_eq!(&b[0..4], b"RIFF");
        assert_eq!(b.len(), 44 + 8);
        assert_eq!(u32::from_le_bytes(b[24..28].try_into().unwrap()), 48_000);
    }
}
