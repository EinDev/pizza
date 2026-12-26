//! Herd-Glut (Schicht 1, HERD.md §3.1): zeichnet **Bildpakete v1** des Herd-Kerns (`herd/README.md` §4) mit wgpu.
//! Sie lädt nur hoch und zeichnet – keine Geometrie, keine Szenenlogik.
//!
//! ```ignore
//! let mut glut = Glut::neu(Ziel::Offscreen { breite: 1280, hoehe: 720 }, &Optionen::default())?; // Software-Adapter
//! kern.bild(1);
//! let stat = glut.bild(kern.paket())?;
//! let rgba = glut.lies_pixel()?;           // 1280 × 720 × 4 Bytes, Zeilen von oben
//! ```
//!
//! Fenster (Paket H5): `Glut::neu(Ziel::Fenster { fenster: Arc::new(winit_fenster), breite, hoehe }, &opt)`, dann je Bild
//! `glut.bild(paket)` (zeichnet und zeigt an) und bei Größenänderung `glut.groesse(b, h)`.
//!
//! Browser (Paket H6, `herd/glut-web`): `Glut::neu_async(Ziel::OffscreenCanvas { canvas, breite, hoehe }, &opt).await`
//! (bzw. `Ziel::Canvas` im Hauptthread-Rückfall) – wgpu nimmt WebGPU, sonst WebGL2; gleiche Shader, gleiche Instanzformate.
//!
//! **Adapter:** Standard ist der Software-Adapter (WARP unter Windows, lavapipe/llvmpipe unter Linux); die echte GPU nur mit
//! `Optionen { adapter: Adapter::Gpu, .. }`. `HERD_SOFTWARE=1` erzwingt immer Software. Ohne Software-Adapter → Fehler,
//! nie ein stiller Rückfall auf die GPU.

use std::fmt;
use std::sync::Arc;
use std::time::Duration;

pub use herd_kern;
pub use wgpu;

use herd_kern::lichter::{LICHTER_KOPF_BYTES, LICHT_BYTES, MAX_ANSICHTEN, SCHATTENLICHTER_BYTES, SCHATTENLICHTER_KOPF_BYTES, SCHATTEN_ANSICHT_BYTES};
use herd_kern::paket::{abschnitt, flach_art, flag, zug, Leser, ECKE_BYTES, HIMMELSZELT_BYTES, INST2D_BYTES, INST3D_BYTES, ZUSATZ2D_BYTES, SCHATTEN_GROESSE, SZENE_BYTES, TEILCHEN3D_BYTES, ZUG_BYTES, ZUSATZ3D_BYTES, KARTEN3D_BYTES, ZUSATZ_TEILCHEN_BYTES};
use wgpu::util::DeviceExt as _;

/// Mehrfachabtastung (Kantenglättung), wenn der Adapter sie kann.
pub const MSAA_STANDARD: u32 = 4;
const TIEFE: wgpu::TextureFormat = wgpu::TextureFormat::Depth32Float;
const ATLAS_SEITE: u32 = herd_kern::ressourcen::SEITE as u32;
/// Eigene Texturen (TEXTUR, PROJEKTE PD3): Größenklassen 128, 256, 512, 1024, 2048 – je Klasse ein Textur-Array mit voller
/// Mip-Kette, eine Schicht je Bild (Stufe i an (0, 0) der Mip-Ebene i). Der Shader wählt Klasse und Schicht je Instanz.
const KLASSEN: usize = 5;
const KLASSE0: u32 = 128;
/// Glut-interne Kennung „Textur unbekannt“ (Klasse 7): 2D verwirft das Fragment, 3D zeichnet ohne Textur.
const KLASSE_UNBEKANNT: u32 = 7;
/// Schichten je Klasse höchstens (3D: 13 Bit für die Schicht in INST3D.textur)
const MAX_SCHICHTEN_3D: u32 = 1 << 13;
/// Viele Lichter (Abschnitt LICHTER): Lichter je Zeile der Licht-Textur (je Licht 3 Texel RGBA32F) und Breite der
/// Zellen-Textur (R32Uint, ein Wort je Texel).
const LICHTER_JE_ZEILE: u32 = 64;
const ZELLEN_BREITE: u32 = 1024;

const GEMEINSAM: &str = include_str!("../shader/gemeinsam.wgsl");
const FLACH: &str = include_str!("../shader/flach.wgsl");
const HIMMEL: &str = include_str!("../shader/himmel.wgsl");
const LICHT: &str = include_str!("../shader/licht.wgsl");
const SCHATTEN: &str = include_str!("../shader/schatten.wgsl");
const FUNKEN: &str = include_str!("../shader/funken.wgsl");
const NACHBILD: &str = include_str!("../shader/nachbild.wgsl");
const BILDRAUM: &str = include_str!("../shader/bildraum.wgsl");
const WASSER: &str = include_str!("../shader/wasser.wgsl");
/// Wasser (H-K28): Glut-Block an Bindung 25 im Layout `wasser` (Kopf 16 B aus dem Kern, Glut-Merkmale 16 B, 8 Flächen à 64 B),
/// Zellen je Kante des Rasters (wie `RASTER` in wasser.wgsl)
const WASSER_BLOCK: usize = 32 + 8 * 64;
const WASSER_RASTER: u32 = 128;
const WASSER_KOPF: usize = herd_kern::komponenten::wasser::WASSER_KOPF_BYTES;
const WASSER_FLAECHE: usize = herd_kern::komponenten::wasser::WASSER_FLAECHE_BYTES;
/// Bildschirmraum (H-K24): Glut-Block an Bindung 22 (Kern-Abschnitt BILDRAUM 32 B + Inverse von ansicht_proj, Viewport, Zielgröße)
const BILDRAUM_BLOCK: usize = 128;
const BILDRAUM_KERN: usize = herd_kern::komponenten::stimmung::BILDRAUM_BYTES;
/// Vorlauf: Normale oktaedrisch + Rauheit (10 Bit je Kanal), Glanz-Gewicht + SSR-Anteil; Verdeckung einkanalig
const VORLAUF_NORMALE: wgpu::TextureFormat = wgpu::TextureFormat::Rgb10a2Unorm;
const VORLAUF_GEWICHT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;
const VERDECKUNG: wgpu::TextureFormat = wgpu::TextureFormat::R8Unorm;
/// Farbstufen der HDR-Kopie für SSR (volle, halbe … sechzehntel Größe)
const FARBSTUFEN: usize = 5;
/// Stimmung: Uniform-Block (Bindung 17 im Haupt-Layout, 2 im Nachbild-Layout) und Zahl der Bloom-Stufen (wie nachbild.wgsl)
const STIMMUNG_BYTES: usize = herd_kern::komponenten::stimmung::STIMMUNG_BYTES;
/// Uniform-Block der Stimmung: der Abschnitt und dahinter die Zielgröße in Pixeln (vec4, nur Abschluss in nachbild.wgsl)
const STIMMUNG_BLOCK: usize = STIMMUNG_BYTES + 16;
/// Wind (H-K27): Uniform-Block an Bindung 24 (Haupt- und Schatten-Layout, nur Vertex)
const WIND_BYTES: usize = herd_kern::komponenten::wind::WIND_BYTES;
/// Streu (H-K27): Bytes je Instanz in der Ressource STREU (INST3D + ZUSATZ3D + KARTEN3D)
const STREU_INSTANZ: usize = INST3D_BYTES + ZUSATZ3D_BYTES + KARTEN3D_BYTES;
const BLOOM_STUFEN: usize = 6;

/// Welcher Grafikadapter.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Adapter {
    /// Software (WARP/lavapipe/llvmpipe) – Standard, reproduzierbar, belastet die GPU nicht.
    Software,
    /// Echte GPU – nur auf ausdrücklichen Wunsch (z. B. `herd-bild … --gpu`, Host-Fenster in H5).
    Gpu,
}

#[derive(Clone, Debug)]
pub struct Optionen {
    pub adapter: Adapter,
    /// 1 oder 4 (fällt auf 1 zurück, wenn das Format 4× nicht kann)
    pub msaa: u32,
    /// `false` = Grundlinie: ein Draw-Call je Objekt (HERD.md §6 „vorher/nachher“)
    pub instancing: bool,
    /// Fenster: auf Bildwiederholung warten
    pub vsync: bool,
    /// Sparstufe für Handys: ohne Bildschirmraum (Verdeckung, Bildspiegel), Spiegelbild immer „einfach“ (halbe Größe). Die
    /// Auflösung der 3D-Szene regelt `Glut::setze_skala3d`, die Kantenglättung `msaa`.
    pub sparsam: bool,
    /// Nur diese Schnittstellen versuchen (`None` = alle des Systems). Android geht damit von Vulkan auf OpenGL ES zurück, wenn
    /// der Vulkan-Treiber zwar da ist, aber kein Gerät zustande bringt. `WGPU_BACKEND` geht vor.
    pub schnittstellen: Option<wgpu::Backends>,
}

impl Default for Optionen {
    fn default() -> Self {
        Optionen { adapter: Adapter::Software, msaa: MSAA_STANDARD, instancing: true, vsync: true, sparsam: false, schnittstellen: None }
    }
}

/// Alles, was ein Fenster-Handle für wgpu braucht (z. B. `winit::window::Window`).
pub trait FensterHandle: raw_window_handle::HasWindowHandle + raw_window_handle::HasDisplayHandle + fmt::Debug + Send + Sync + 'static {}
impl<T: raw_window_handle::HasWindowHandle + raw_window_handle::HasDisplayHandle + fmt::Debug + Send + Sync + 'static> FensterHandle for T {}

/// Wohin die Glut zeichnet. Größen in Gerätepixeln; das Spielfeld wird seitentreu eingepasst (Ränder = Hintergrund).
pub enum Ziel {
    Offscreen { breite: u32, hoehe: u32 },
    Fenster { fenster: Arc<dyn FensterHandle>, breite: u32, hoehe: u32 },
    /// Browser: ein (per `transferControlToOffscreen` übertragenes) `OffscreenCanvas` im Render-Worker (H6).
    #[cfg(target_arch = "wasm32")]
    OffscreenCanvas { canvas: web_sys::OffscreenCanvas, breite: u32, hoehe: u32 },
    /// Browser-Rückfall: `<canvas>` im Hauptthread (ohne OffscreenCanvas/rAF im Worker).
    #[cfg(target_arch = "wasm32")]
    Canvas { canvas: web_sys::HtmlCanvasElement, breite: u32, hoehe: u32 },
}

#[derive(Debug)]
pub enum Fehler {
    /// Kein Adapter (nur bei `Adapter::Gpu`).
    KeinAdapter(String),
    /// Software verlangt, aber kein Software-Adapter vorhanden (es wird **nicht** auf die GPU ausgewichen).
    KeinSoftwareAdapter(String),
    KeinGeraet(String),
    Flaeche(String),
    /// Bildpaket unlesbar (Magie/Version/Abschnitte).
    Paket(String),
    Zeichnen(String),
    /// `lies_pixel` gibt es nur offscreen.
    NurOffscreen,
}

impl fmt::Display for Fehler {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Fehler::KeinAdapter(s) => write!(f, "kein Grafikadapter: {}", s),
            Fehler::KeinSoftwareAdapter(s) => write!(f, "kein Software-Grafikadapter (WARP/lavapipe): {}", s),
            Fehler::KeinGeraet(s) => write!(f, "Grafikgerät nicht verfügbar: {}", s),
            Fehler::Flaeche(s) => write!(f, "Fensterfläche: {}", s),
            Fehler::Paket(s) => write!(f, "Bildpaket unlesbar: {}", s),
            Fehler::Zeichnen(s) => write!(f, "Zeichnen fehlgeschlagen: {}", s),
            Fehler::NurOffscreen => write!(f, "Pixel lesen geht nur offscreen"),
        }
    }
}

impl std::error::Error for Fehler {}

/// Zahlen des letzten Bildes.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Statistik {
    /// Draw-Calls insgesamt (inkl. Schatten und Himmel)
    pub draw_calls: u32,
    pub schatten_draw_calls: u32,
    pub instanzen_2d: u32,
    /// 3D-Instanzen inkl. 3D-Teilchen (`TEILCHEN3D`)
    pub instanzen_3d: u32,
    /// gezeichnete Dreiecke (Haupt- und Schattendurchgang)
    pub dreiecke: u64,
    /// in diesem Bild hochgeladene Bytes (Ressourcen-Deltas + Instanzen + Uniforms)
    pub hochgeladen: u64,
}

struct Netz {
    ecken: wgpu::Buffer,
    indizes: wgpu::Buffer,
    anzahl: u32,
    /// Haut (H-K23b, Abschnitt HAUT): Gelenke + Gewichte je Ecke
    haut: Option<wgpu::Buffer>,
}

/// Wachsender GPU-Puffer (wird nie kleiner, nur bei Bedarf auf die nächste Zweierpotenz vergrößert).
struct Wachspuffer {
    puffer: wgpu::Buffer,
    groesse: u64,
    nutzung: wgpu::BufferUsages,
    name: &'static str,
}

impl Wachspuffer {
    fn neu(dev: &wgpu::Device, name: &'static str, nutzung: wgpu::BufferUsages) -> Self {
        let groesse = 4096;
        let puffer = dev.create_buffer(&wgpu::BufferDescriptor { label: Some(name), size: groesse, usage: nutzung | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        Wachspuffer { puffer, groesse, nutzung, name }
    }
    fn schreibe(&mut self, dev: &wgpu::Device, q: &wgpu::Queue, daten: &[u8]) {
        if daten.is_empty() {
            return;
        }
        let n = daten.len() as u64;
        if n > self.groesse {
            self.groesse = n.next_power_of_two();
            self.puffer = dev.create_buffer(&wgpu::BufferDescriptor { label: Some(self.name), size: self.groesse, usage: self.nutzung | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        }
        q.write_buffer(&self.puffer, 0, daten);
    }
}

/// Eine Größenklasse eigener Texturen: Textur-Array `kante²` mit voller Mip-Kette (Platzhalter 1 × 1, solange leer).
struct Klasse {
    textur: wgpu::Texture,
    ansicht: wgpu::TextureView,
    /// angelegte Schichten
    schichten: u32,
    /// belegte Schichten (Bilder), freie darunter in `frei` – eine Schicht behält ihre Nummer (Streu-Instanzen tragen sie fest)
    belegt: u32,
    frei: Vec<u32>,
    /// `false` = Platzhalter (1 × 1, eine Stufe) – nie abgetastet
    echt: bool,
}

/// Eigene Texturen aus TEXTUR-Abschnitten (Teiglinge): Textur-ID → (Klasse, Schicht, Wiederholungen – [`wiederholt`]).
struct EigeneTexturen {
    klassen: Vec<Klasse>,
    karte: std::collections::HashMap<u32, (u32, u32, u32)>,
    /// Bytes aller Stufen je Bild (für `nutz` beim Freigeben)
    bytes: std::collections::HashMap<u32, u64>,
    /// Summe der Stufen-Bytes aller geladenen Bilder (Nutzlast)
    nutz: u64,
}

/// Belegung der eigenen Texturen (PD3, Messung): Bilder, Nutzlast (Bytes aller Stufen) und angelegter Grafikspeicher.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TexturSpeicher {
    pub bilder: u32,
    pub nutz_bytes: u64,
    pub vram_bytes: u64,
}

/// RGBA8 mit Deckkraft malnehmen (so liegen eigene Texturen in der Glut)
fn vormultipliziert(px: &mut Vec<u8>, roh: &[u8]) {
    px.clear();
    px.extend_from_slice(roh);
    for q in px.chunks_exact_mut(4) {
        let a = q[3] as u32;
        if a != 255 {
            for c in &mut q[..3] {
                *c = ((*c as u32 * a + 127) / 255) as u8;
            }
        }
    }
}

/// Kantenlänge der Klasse `k` (128 · 2^k).
fn klasse_kante(k: usize) -> u32 {
    KLASSE0 << k
}

/// Größenklasse eines Bildes: kleinste Zweierpotenz ≥ max(b, h), mindestens 128 (`None` über 2048).
fn klasse_fuer(b: u32, h: u32) -> Option<usize> {
    let m = b.max(h).max(1).next_power_of_two().max(KLASSE0);
    let k = (m.trailing_zeros() - KLASSE0.trailing_zeros()) as usize;
    (k < KLASSEN).then_some(k)
}

/// Kachelung und Karten tasten die ganze Schicht wiederholend ab (`eigen_kachel`). Bilder mit Zweierpotenz-Kanten, die kleiner
/// sind als die kleinste Klasse, füllen sie nicht: Sie werden so oft wiederholt hineingelegt, wie sie passen. Ergebnis: log2 der
/// Wiederholungen je Achse als Bits 18–20 (u) und 21–23 (v) des 3D-Kennworts; 0 = einmal (Bild füllt die Schicht, ist größer
/// als 128 oder hat eine krumme Kante – solche Bilder bringt der Vorbacker für Modelle auf eine passende Größe).
fn wiederholt(b: u32, h: u32) -> u32 {
    if !b.is_power_of_two() || !h.is_power_of_two() || b.max(h) > KLASSE0 {
        return 0;
    }
    (KLASSE0 / b).trailing_zeros() << 18 | (KLASSE0 / h).trailing_zeros() << 21
}

/// `px` (`w` × `h` RGBA8) wiederholt auf `kante` × `kante`.
fn auslegen(px: &[u8], w: u32, h: u32, kante: u32) -> Vec<u8> {
    let (w, h, kante) = (w as usize, h as usize, kante as usize);
    let mut z = Vec::with_capacity(kante * kante * 4);
    for y in 0..kante {
        let zeile = &px[(y % h) * w * 4..][..w * 4];
        z.extend(zeile.iter().cycle().take(kante * 4));
    }
    z
}

/// Bytes eines Textur-Arrays `kante²` mit voller Mip-Kette.
fn array_bytes(kante: u32, schichten: u32) -> u64 {
    let mut n = 0u64;
    let mut k = kante as u64;
    loop {
        n += k * k * 4;
        if k == 1 {
            return n * schichten as u64;
        }
        k /= 2;
    }
}

/// Kopf eines TEXTUR-Abschnitts: `u32 id, u8 format, u8 stufen, u16 b, u16 h` (10 Bytes), dann die Stufen.
fn textur_kopf(d: &[u8]) -> Option<(u32, u8, u8, u32, u32)> {
    (d.len() >= 10).then(|| (u32_at(d, 0), d[4], d[5], u16_at(d, 6), u16_at(d, 8)))
}

/// Shader-Quelltext eines Programms: Sparstufe als Konstante (der Übersetzer wirft den anderen Zweig weg), gemeinsamer Teil, Programm.
fn quelltext(sparsam: bool, programm: &str) -> String {
    format!("const SPARSAM: bool = {sparsam};\n{GEMEINSAM}\n{programm}")
}

/// Pipeline, die erst beim ersten Zeichnen übersetzt wird. Ohne `sparsam` wärmt die Glut alle vor (kein Ruckeln mitten im Spiel);
/// Handys übersetzen nur, was das Programm wirklich zeichnet – Dutzende große Shader auf Vorrat dauern dort viele Sekunden.
type Faul = std::cell::LazyCell<wgpu::RenderPipeline, Bauer>;
/// Im Browser sind die wgpu-Griffe nicht `Send`, nativ bleibt die Glut es.
#[cfg(not(target_arch = "wasm32"))]
type Bauer = Box<dyn FnOnce() -> wgpu::RenderPipeline + Send>;
#[cfg(target_arch = "wasm32")]
type Bauer = Box<dyn FnOnce() -> wgpu::RenderPipeline>;
fn faul(f: impl FnOnce() -> wgpu::RenderPipeline + wgpu::WasmNotSend + 'static) -> Faul {
    Faul::new(Box::new(f))
}

/// Zeichenwege eines Körper-Zugs × [starr, Haut]: 0 volles Licht, 2 flach (`Belag.modell`, `zug::FLACH`), 4 flach ohne Bild
const WEGE: usize = 6;
/// Von der Glut gesetztes Zug-Merkmal zu `zug::FLACH`: keine Instanz hat ein Bild oder einen Ausschnitt → `fs_flach_farbe` ohne `discard`
const OHNE_BILD: u32 = 1 << 31;

/// Erster Index des Zeichenwegs in den Pipeline-Reihen (dazu 1 für Haut)
fn weg(merkmale: u32) -> usize {
    match (merkmale & zug::FLACH != 0, merkmale & OHNE_BILD != 0) {
        (false, _) => 0,
        (true, false) => 2,
        (true, true) => 4,
    }
}

struct Pipelines {
    format: wgpu::TextureFormat,
    /// Mehrfachabtastung dieser Pipelines (Ziel: `msaa`, HDR-Ziel der Stimmung: `hdr_msaa`)
    proben: u32,
    /// Abschluss der Stimmung (Tonkurve) in dieses Format
    abschluss: Faul,
    /// Ohne Stimmung kleiner gezeichnetes 3D-Bild (`Kleinbild`) in dieses Format
    vergroessern: Faul,
    flach: Faul,
    flach_zusatz: Faul,
    himmel: Faul,
    /// je `Weg` (volles Licht, flach mit Bild, flach ohne Bild) × [starr, Haut (H-K23b, `vs_haut`)], siehe [`weg`]
    fest: [Faul; WEGE],
    /// einseitige FEST-Züge (H-K26): ohne Rückseiten bzw. – Umlaufsinn gedreht – ohne Vorderseiten
    fest_ohne_hinten: [Faul; WEGE],
    fest_ohne_vorn: [Faul; WEGE],
    /// Sparstufe: Tiefen-Vorlauf der starren FEST-Züge [beidseitig, ohne hinten, ohne vorn] – danach rechnet `fs_licht` jeden
    /// Pixel nur einmal (wegen `discard` sortieren Handy-GPUs Verdecktes sonst nicht vorher aus)
    vorab: Option<[Faul; 3]>,
    durch_hinten: [Faul; WEGE],
    durch_vorn: [Faul; WEGE],
    funken_leuchtend: Faul,
    funken_deckend: Faul,
    /// Himmelszelt (H-K11b): `vs_himmel` + `fs_zelt`
    zelt: Faul,
    /// Wasser (H-K28, Layout `wasser`): `vs_wasser` + `fs_wasser`, deckend, schreibt Tiefe
    wasser: Faul,
}

/// Sparstufe ohne `Stimmung`: 3D-Szene in kleinerer Auflösung (`setze_skala3d`), gleiches Format wie das Ziel, der Hauptdurchgang
/// vergrößert sie und zeichnet 2D in voller Auflösung darüber
struct Kleinbild {
    breite: u32,
    hoehe: u32,
    format: wgpu::TextureFormat,
    farbe: wgpu::TextureView,
    tiefe: wgpu::TextureView,
    bg: wgpu::BindGroup,
}

/// HDR-Ziele der Stimmung für die aktuelle Zielgröße (angelegt beim ersten Paket mit STIMMUNG).
struct Nachbild {
    breite: u32,
    hoehe: u32,
    /// HDR mit Mehrfachabtastung (nur bei `hdr_msaa` > 1), aufgelöst nach `hdr`
    mehrfach: Option<wgpu::TextureView>,
    hdr: wgpu::TextureView,
    hdr_textur: wgpu::Texture,
    /// eigene Tiefe, wenn `hdr_msaa` ≠ `msaa` (sonst die des Ziels)
    tiefe: Option<wgpu::TextureView>,
    /// Bloom-Stufen (halbe, viertel … Größe) und Bindegruppen: [vorfilter, ab 1 … 5, auf 4 … 0, abschluss]
    stufen: Vec<wgpu::TextureView>,
    bg: Vec<wgpu::BindGroup>,
}

/// Spiegelbild (Stimmung.spiegelung): gespiegelte Szene in halber Zielgröße (`spiegelGuete` voll: volle Größe; HDR-Format,
/// einfach abgetastet) mit eigener Tiefe.
struct SpiegelZiel {
    breite: u32,
    hoehe: u32,
    farbe: wgpu::TextureView,
    tiefe: wgpu::TextureView,
}

/// Ziele des Bildschirmraums (H-K24) für die aktuelle Zielgröße: Vorlauf (Tiefe, Normale, Gewicht; volle Größe, ohne MSAA),
/// Verdeckung roh/quer/fertig (halbe Größe), Farbstufen der HDR-Kopie (nur wenn SSR möglich), Bindegruppen.
struct BildraumZiele {
    breite: u32,
    hoehe: u32,
    tiefe: wgpu::TextureView,
    normale: wgpu::TextureView,
    gewicht: wgpu::TextureView,
    ao_roh: wgpu::TextureView,
    ao_quer: wgpu::TextureView,
    ao: wgpu::TextureView,
    /// Stufe 0 als Textur (Kopierziel der aufgelösten HDR-Farbe)
    stufe0: Option<wgpu::Texture>,
    stufen: Vec<wgpu::TextureView>,
    /// [verdeckung, weich x, weich y, bildspiegel, verkleinern 1 … 4]
    bg: Vec<wgpu::BindGroup>,
}

/// Pipelines des Bildschirmraums (beim Anlegen der Glut vorab erzeugt).
struct BildraumPipelines {
    /// je [starr, Haut (H-K23b)]
    vorlauf: [Faul; 2],
    /// einseitige FEST-Züge (H-K26) wie `Pipelines::fest_ohne_*`
    vorlauf_ohne_hinten: [Faul; 2],
    vorlauf_ohne_vorn: [Faul; 2],
    verdeckung: Faul,
    weich_x: Faul,
    weich_y: Faul,
    /// nur wenn das HDR-Format Rgba16Float ist (sonst fällt SSR still aus)
    verkleinern: Option<Faul>,
    bildspiegel: Option<Faul>,
}

/// Pipelines des Nachbilds (HDR-Format, einfach abgetastet).
struct NachPipelines {
    vorfilter: wgpu::RenderPipeline,
    ab: wgpu::RenderPipeline,
    auf: wgpu::RenderPipeline,
}

enum ZielArt {
    Offscreen { textur: wgpu::Texture, ansicht: wgpu::TextureView, auslesen: wgpu::Buffer, zeile: u32 },
    /// `flaeche: None` = gerade ohne Fläche (Android: App verdeckt, [`Glut::flaeche_loesen`])
    Fenster { flaeche: Option<wgpu::Surface<'static>>, einrichtung: wgpu::SurfaceConfiguration, ansicht_format: wgpu::TextureFormat },
}

/// Die Glut.
pub struct Glut {
    pub instance: wgpu::Instance,
    pub adapter: wgpu::Adapter,
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    opt: Optionen,
    msaa: u32,
    lay_haupt: wgpu::BindGroupLayout,
    lay_schatten: wgpu::BindGroupLayout,
    pl_haupt: wgpu::PipelineLayout,
    mod_flach: wgpu::ShaderModule,
    mod_himmel: wgpu::ShaderModule,
    mod_licht: wgpu::ShaderModule,
    mod_funken: wgpu::ShaderModule,
    /// [starr, Haut (H-K23b)]
    schatten_pipeline: [wgpu::RenderPipeline; 2],
    pipelines: Vec<Pipelines>,
    s_linear: wgpu::Sampler,
    /// nächster Nachbar (Bildraum: Tiefe des Vorlaufs)
    s_punkt: wgpu::Sampler,
    s_vergleich: wgpu::Sampler,
    szene: wgpu::Buffer,
    ansicht: wgpu::Buffer,
    /// Uniform-Block des Himmelszelts (Bindung 13, HIMMELSZELT_BYTES; nur gelesen, wenn ein Paket den Abschnitt hat)
    zelt: wgpu::Buffer,
    /// Viele Lichter (Abschnitt LICHTER): Kopf (Bindung 14, 64 B; Anzahl 0 = aus, dann rechnet der Shader die 8 Lichter aus
    /// SZENE), Licht-Textur RGBA32F (15) und Zellen-Textur R32Uint (16); beide wachsen nur
    lichter_kopf: wgpu::Buffer,
    lichter_t: (wgpu::Texture, wgpu::TextureView),
    zellen_t: (wgpu::Texture, wgpu::TextureView),
    lichter_an: bool,
    /// Gelenk-Palette (H-K23b, Abschnitt GELENKE, Bindung 23 im Haupt- und Schatten-Layout): RGBA32F, wächst nur
    gelenke_t: (wgpu::Texture, wgpu::TextureView),
    /// Spiegelbild voll (H-K21, Abschnitt LICHTER_SPIEGEL): Kopf der zweiten Zellen-Tabelle (Bindung 14 der Spiegel-Bindegruppe;
    /// `frei.x` = ihr erstes Wort in `zellen_t`, Anzahl 0 = aus → die 8 Lichter aus SZENE wie beim einfachen Spiegel)
    lichter_kopf_spiegel: wgpu::Buffer,
    lichter_spiegel_an: bool,
    /// Stimmung (Abschnitt STIMMUNG): Uniform-Block, an/aus, HDR-Format (Rgba16Float, sonst Rgba8Unorm) und seine Abtastung,
    /// Nachbild-Layout, -Shader, -Pipelines und -Ziele (angelegt beim ersten Paket mit Stimmung)
    stimmung: wgpu::Buffer,
    stimmung_an: bool,
    hdr_format: wgpu::TextureFormat,
    hdr_msaa: u32,
    /// Auflösung der 3D-Szene im HDR-Weg im Verhältnis zum Ziel (`setze_skala3d`)
    skala3d: f32,
    gewartet: Duration,
    lay_nach: wgpu::BindGroupLayout,
    pl_nach: wgpu::PipelineLayout,
    mod_nach: wgpu::ShaderModule,
    nach_pipes: Option<NachPipelines>,
    klein: Option<Kleinbild>,
    /// Hatte das letzte Bild eine `Stimmung`? (`hat_stimmung`)
    stimmung_zuletzt: bool,
    nach: Option<Nachbild>,
    /// Spiegelung: gespiegelte Kopie von SZENE, Bindegruppe dafür (Bindung 19 = Platzhalter), Ziel, 1 × 1-Platzhalter
    szene_spiegel: wgpu::Buffer,
    bg_spiegel: Option<wgpu::BindGroup>,
    spiegel: Option<SpiegelZiel>,
    platzhalter: wgpu::TextureView,
    /// Bildschirmraum (H-K24, Abschnitt BILDRAUM): Glut-Block (Bindung 22; ohne Abschnitt Nullen → fs_licht wie vorher),
    /// Layout, Shader, Pipelines, Ziele (angelegt beim ersten Paket mit BILDRAUM)
    bildraum: wgpu::Buffer,
    bildraum_an: bool,
    lay_bild: wgpu::BindGroupLayout,
    bild_pipes: BildraumPipelines,
    bild: Option<BildraumZiele>,
    /// Wasser (H-K28, Abschnitt WASSER): eigenes Layout, Shader, Glut-Block (Bindung 25), Kopie der Szenenfarbe nach FEST
    /// (HDR-Weg; angelegt beim ersten Bild mit Wasser, neu bei Größenänderung)
    lay_wasser: wgpu::BindGroupLayout,
    pl_wasser: wgpu::PipelineLayout,
    mod_wasser: wgpu::ShaderModule,
    wasser_block: wgpu::Buffer,
    wasser_kopie: Option<(wgpu::Texture, wgpu::TextureView)>,
    /// Schatten-Tiefentextur (H-K18): Array aus Schichten 2048² – Schicht 0 = Sonne bzw. Kaskaden, dahinter die Atlas-Seiten
    /// der Punkt-/Spot-Kacheln; Array-Ansicht zum Abtasten (Bindung 2), je Schicht eine Ansicht als Tiefenziel
    schatten_map: wgpu::TextureView,
    schatten_schichten: Vec<wgpu::TextureView>,
    /// Abschnitt SCHATTENLICHTER als Uniform-Block (Bindung 18, SCHATTENLICHTER_BYTES; ohne Abschnitt Nullen → v1)
    schattenlichter: wgpu::Buffer,
    schattenlichter_an: bool,
    /// Ansicht·Projektion je Schatten-Zug (Bindung 20 im Schatten-Layout, dynamischer Versatz): Eintrag 0 = licht_proj,
    /// 1 + a = Ansicht a des Abschnitts SCHATTENLICHTER
    schatten_zug: wgpu::Buffer,
    zug_schritt: u64,
    atlas: (wgpu::Texture, wgpu::TextureView, u32),
    /// GL/WebGL2: ein Textur-Array mit nur einer Schicht wird dort zu TEXTURE_2D (wgpu-hal) und passt dann nicht zur
    /// D2Array-Ansicht → Atlas immer mit mindestens 2 Schichten anlegen (sonst 1)
    atlas_min: u32,
    schrift: (wgpu::Texture, wgpu::TextureView, u32, u32),
    eigen: EigeneTexturen,
    s_eigen: wgpu::Sampler,
    netze: Vec<Option<Netz>>,
    inst2d: Wachspuffer,
    zusatz2d: Wachspuffer,
    inst3d: Wachspuffer,
    /// Material-Zusatz je Instanz (ZUSATZ3D); ohne Abschnitt Nullen (`zusatz_null` Bytes sind sicher 0)
    zusatz3d: Wachspuffer,
    zusatz_null: usize,
    /// Belag-Karten je Instanz (KARTEN3D, H-K26); ohne Abschnitt Nullen (`karten_null` Bytes sind sicher 0)
    karten3d: Wachspuffer,
    karten_null: usize,

    teilchen: Wachspuffer,
    /// Zusatz je 3D-Teilchen (ZUSATZ_TEILCHEN: Strich, Licht); ohne Abschnitt Nullen (`teilchen_null` Bytes sind sicher 0)
    teilchen_zusatz: Wachspuffer,
    teilchen_null: usize,
    bg_haupt: Option<wgpu::BindGroup>,
    bg_schatten: Option<wgpu::BindGroup>,
    ziel: ZielArt,
    breite: u32,
    hoehe: u32,
    mehrfach: Option<wgpu::TextureView>,
    tiefe: wgpu::TextureView,
    stat: Statistik,
    zuege: Vec<[u32; 4]>,
    /// Wind (H-K27, Abschnitt WIND): Uniform-Block an Bindung 24 (ohne Abschnitt Nullen → kein Ausschlag)
    wind: wgpu::Buffer,
    wind_an: bool,
    /// Streu-Ressourcen (H-K27) nach ID − 1 und die Läufe des Bildes (Abschnitt STREU3D)
    streu: Vec<Option<StreuPuffer>>,
    streu_zuege: Vec<StreuZug>,
}

/// Instanzen einer Streu (H-K27, Ressource STREU): INST3D, ZUSATZ3D und KARTEN3D je in einem eigenen Puffer (Kennwörter beim
/// Hochladen umgeschrieben wie die Instanzen eines Bildes).
struct StreuPuffer {
    inst: wgpu::Buffer,
    zusatz: wgpu::Buffer,
    karten: wgpu::Buffer,
    anzahl: u32,
}

/// Ein Lauf sichtbarer Streu-Instanzen (H-K27): Ressource (ID − 1), Netz, Zug-Merkmale (EINSEITIG), Schatten-Ansichten der Sonne
/// (Bit 0 = licht_proj, Bit 1 + k = Kaskade k), erste Instanz, Anzahl.
#[derive(Clone, Copy, Debug)]
struct StreuZug {
    streu: usize,
    netz: u32,
    merkmale: u32,
    schatten: u32,
    erste: u32,
    anzahl: u32,
}

/// Welche Schnittstelle die Glut nutzt (im Browser WebGPU oder WebGL2; nativ immer `Nativ`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Schnittstelle {
    Nativ,
    WebGpu,
    WebGl2,
}

fn software_erzwungen() -> bool {
    std::env::var("HERD_SOFTWARE").map(|v| !v.is_empty() && v != "0").unwrap_or(false)
}

/// Uhr für [`Glut::gewartet`]; im Browser gibt es `Instant` nicht.
fn stoppuhr() -> Option<std::time::Instant> {
    (!cfg!(target_arch = "wasm32")).then(std::time::Instant::now)
}
fn seit(uhr: Option<std::time::Instant>) -> Duration {
    uhr.map_or(Duration::ZERO, |t| t.elapsed())
}

fn standard_backends() -> wgpu::Backends {
    if cfg!(target_arch = "wasm32") {
        wgpu::Backends::BROWSER_WEBGPU | wgpu::Backends::GL
    } else if cfg!(windows) {
        wgpu::Backends::DX12
    } else if cfg!(any(target_os = "linux", target_os = "android")) {
        wgpu::Backends::VULKAN | wgpu::Backends::GL
    } else {
        wgpu::Backends::PRIMARY
    }
}

/// Arten der vorhandenen Adapter dieser Schnittstellen, ohne ein Gerät anzulegen (leer = kein Treiber).
#[cfg(not(target_arch = "wasm32"))]
pub fn adapter_arten(schnittstellen: wgpu::Backends) -> Vec<wgpu::DeviceType> {
    let mut d = wgpu::InstanceDescriptor::new_without_display_handle();
    d.backends = schnittstellen;
    pollster::block_on(wgpu::Instance::new(d).enumerate_adapters(schnittstellen)).iter().map(|a| a.get_info().device_type).collect()
}

/// Adapterwahl. Software: `force_fallback_adapter` + Prüfung `DeviceType::Cpu`, sonst Fehler (kein Rückfall auf die GPU).
/// Hinweis: wgpu fragt beim Aufzählen unter DX12 die Fähigkeiten **aller** Adapter ab (kurzlebiges Gerät je Adapter,
/// ohne Zeichnen) – das lässt sich über die öffentliche wgpu-API nicht vermeiden.
async fn adapter_waehlen(inst: &wgpu::Instance, opt: &Optionen, flaeche: Option<&wgpu::Surface<'_>>) -> Result<wgpu::Adapter, Fehler> {
    let software = opt.adapter == Adapter::Software || software_erzwungen();
    if software {
        let a = inst
            .request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::LowPower,
                force_fallback_adapter: true,
                compatible_surface: flaeche,
                ..Default::default()
            })
            .await
            .map_err(|e| Fehler::KeinSoftwareAdapter(e.to_string()))?;
        let info = a.get_info();
        if info.device_type != wgpu::DeviceType::Cpu {
            return Err(Fehler::KeinSoftwareAdapter(format!("angeboten wurde {} ({:?}) – kein Software-Adapter", info.name, info.device_type)));
        }
        return Ok(a);
    }
    inst.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        force_fallback_adapter: false,
        compatible_surface: flaeche,
        ..Default::default()
    })
    .await
    .map_err(|e| Fehler::KeinAdapter(e.to_string()))
}

/// Browser: den Adapter wählt der Browser (WebGPU bzw. WebGL2 der Fläche). Kein Software-Zwang – in Tests sorgt der
/// Browser selbst dafür (Chrome headless `--disable-gpu` → SwiftShader).
#[cfg(target_arch = "wasm32")]
async fn adapter_web(inst: &wgpu::Instance, flaeche: &wgpu::Surface<'_>) -> Result<wgpu::Adapter, Fehler> {
    inst.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        force_fallback_adapter: false,
        compatible_surface: Some(flaeche),
        ..Default::default()
    })
    .await
    .map_err(|e| Fehler::KeinAdapter(e.to_string()))
}

const NETZ_ATTR: [wgpu::VertexAttribute; 3] = wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x2];
const INST3D_ATTR: [wgpu::VertexAttribute; 7] = wgpu::vertex_attr_array![
    3 => Float32x4, 4 => Float32x4, 5 => Float32x4, 6 => Unorm8x4, 7 => Float32x2, 8 => Uint16x4, 9 => Uint32
];
const INST2D_ATTR: [wgpu::VertexAttribute; 7] = wgpu::vertex_attr_array![
    0 => Float32x4, 1 => Float32x2, 2 => Float32x2, 3 => Float32x2, 4 => Unorm8x4, 5 => Uint32, 6 => Uint16x4
];
/// Zusatz je 2D-Instanz (ZUSATZ2D, K-222): Maske und Merkmale, Rechteck in der Maske, Bruchteile beider Rechtecke
const ZUSATZ2D_ATTR: [wgpu::VertexAttribute; 4] = wgpu::vertex_attr_array![7 => Uint32x2, 8 => Uint16x4, 9 => Unorm8x4, 10 => Unorm8x4];
const TEILCHEN3D_ATTR: [wgpu::VertexAttribute; 3] = wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32, 2 => Unorm8x4];
/// Zusatz je 3D-Teilchen (ZUSATZ_TEILCHEN, 16 B): halbe Strichachse, Merkmale (Licht)
const ZUSATZ_TEILCHEN_ATTR: [wgpu::VertexAttribute; 2] = wgpu::vertex_attr_array![3 => Float32x3, 4 => Uint32];
/// Material-Zusatz (ZUSATZ3D, 16 B je Instanz): relief, kachel + metall, merkmale
const ZUSATZ3D_ATTR: [wgpu::VertexAttribute; 3] = wgpu::vertex_attr_array![10 => Uint32, 11 => Float32x2, 12 => Uint32];
/// Belag-Karten (KARTEN3D, H-K26, 16 B je Instanz): normal, stoff, leucht, leuchtfarbe|schwelle – Attribut 13 (14 von 16 unter
/// WebGL2; H-K23b braucht noch 2)
const KARTEN3D_ATTR: [wgpu::VertexAttribute; 1] = wgpu::vertex_attr_array![13 => Uint32x4];
fn karten_layout() -> Option<wgpu::VertexBufferLayout<'static>> {
    Some(wgpu::VertexBufferLayout { array_stride: KARTEN3D_BYTES as u64, step_mode: wgpu::VertexStepMode::Instance, attributes: &KARTEN3D_ATTR })
}
/// Haut (H-K23b, Abschnitt HAUT, 16 B je Ecke): 4 × u16 Gelenk @14, 4 × u16 Gewicht (normiert) @15 – zweiter Ecken-Strom nur der
/// Haut-Pipelines; damit nimmt `vs_haut` 16 von 16 Attributen (WebGL2-Minimum)
const HAUT_BYTES: usize = 16;
const HAUT_ATTR: [wgpu::VertexAttribute; 2] = wgpu::vertex_attr_array![14 => Uint16x4, 15 => Unorm16x4];
fn haut_layout() -> Option<wgpu::VertexBufferLayout<'static>> {
    Some(wgpu::VertexBufferLayout { array_stride: HAUT_BYTES as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &HAUT_ATTR })
}
fn zusatz_layout() -> Option<wgpu::VertexBufferLayout<'static>> {
    Some(wgpu::VertexBufferLayout { array_stride: ZUSATZ3D_BYTES as u64, step_mode: wgpu::VertexStepMode::Instance, attributes: &ZUSATZ3D_ATTR })
}
/// Gelenk-Palette (H-K23b): RGBA32F, je Gelenk 3 Texel (Zeilen der 3 × 4-Matrix), 256 Gelenke je Zeile
const GELENKE_JE_ZEILE: u32 = 256;
const GELENK_BYTES: usize = 48;

// ---- Bindegruppen-Layouts (Tabelle „Bindungen und Einheiten“: herd/README.md §9; geprüft vom Bindungswächter, src/waechter.rs)

fn ubo_eintrag(b: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding: b,
        visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
        ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
        count: None,
    }
}

fn textur_eintrag(b: u32, sicht: wgpu::ShaderStages, sample_type: wgpu::TextureSampleType, view_dimension: wgpu::TextureViewDimension) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry { binding: b, visibility: sicht, ty: wgpu::BindingType::Texture { sample_type, view_dimension, multisampled: false }, count: None }
}

fn sampler_eintrag(b: u32, art: wgpu::SamplerBindingType) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry { binding: b, visibility: wgpu::ShaderStages::FRAGMENT, ty: wgpu::BindingType::Sampler(art), count: None }
}

/// Atlas (4): Seiten des Kern-Atlas, nur per `textureLoad`
fn atlas_eintrag() -> wgpu::BindGroupLayoutEntry {
    textur_eintrag(4, wgpu::ShaderStages::FRAGMENT, wgpu::TextureSampleType::Float { filterable: false }, wgpu::TextureViewDimension::D2Array)
}

/// eigene Texturen (PD3): Bindungen 7 … 11 = Klassen 128 … 2048 (filterbar), 12 = Sampler (linear, Stufen einzeln)
fn eigen_eintrag(b: u32) -> wgpu::BindGroupLayoutEntry {
    textur_eintrag(b, wgpu::ShaderStages::FRAGMENT, wgpu::TextureSampleType::Float { filterable: true }, wgpu::TextureViewDimension::D2Array)
}

/// Haupt-Layout (flach, himmel, licht, funken; Spiegeldurchgang mit eigener Bindegruppe desselben Layouts)
fn layout_haupt() -> Vec<wgpu::BindGroupLayoutEntry> {
    use wgpu::{SamplerBindingType as S, ShaderStages as St, TextureSampleType as T, TextureViewDimension as D};
    vec![
        ubo_eintrag(0),
        ubo_eintrag(1),
        // Schatten-Tiefentextur (Sonne, Kaskaden und Atlas-Seiten der Punkt-/Spot-Kacheln, H-K18): eine Einheit
        textur_eintrag(2, St::FRAGMENT, T::Depth, D::D2Array),
        sampler_eintrag(3, S::Comparison),
        atlas_eintrag(),
        textur_eintrag(5, St::FRAGMENT, T::Float { filterable: true }, D::D2),
        sampler_eintrag(6, S::Filtering),
        eigen_eintrag(7),
        eigen_eintrag(8),
        eigen_eintrag(9),
        eigen_eintrag(10),
        eigen_eintrag(11),
        sampler_eintrag(12, S::Filtering),
        // Himmelszelt (H-K11b)
        ubo_eintrag(13),
        // viele Lichter: Kopf, Lichter (RGBA32F), Zellen (R32Uint) – nur per textureLoad gelesen (auch im Vertex-Shader
        // der Funken: Licht je Teilchen)
        ubo_eintrag(14),
        textur_eintrag(15, St::VERTEX_FRAGMENT, T::Float { filterable: false }, D::D2),
        textur_eintrag(16, St::VERTEX_FRAGMENT, T::Uint, D::D2),
        // Stimmung (HDR-Ausgabe, Höhennebel)
        ubo_eintrag(17),
        // Schatten für Punkt-/Spotlichter und Kaskaden (H-K18): Uniform-Block, keine Textureinheit
        ubo_eintrag(18),
        // Spiegelbild (Stimmung.spiegelung)
        textur_eintrag(19, St::FRAGMENT, T::Float { filterable: true }, D::D2),
        // Verdeckung (H-K24, SSAO, halbe Größe; mit dem Sampler 6) und der Bildraum-Block
        textur_eintrag(21, St::FRAGMENT, T::Float { filterable: true }, D::D2),
        ubo_eintrag(22),
        // Gelenk-Palette (H-K23b, RGBA32F, nur textureLoad im Vertex-Shader `vs_haut`)
        textur_eintrag(23, St::VERTEX, T::Float { filterable: false }, D::D2),
        // Wind (H-K27): Uniform-Block, nur Vertex
        wind_eintrag(),
    ]
}

/// Wind (H-K27): Uniform-Block an Bindung 24, nur im Vertex-Stadium (`vs_licht`, `vs_haut`, `vs_schatten`, `vs_schatten_haut`)
fn wind_eintrag() -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding: 24,
        visibility: wgpu::ShaderStages::VERTEX,
        ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
        count: None,
    }
}

/// Bildraum (H-K24): 0 SZENE, 17 STIMMUNG, 22 Bildraum-Block, 23 Tiefe des Vorlaufs (+ 33 Sampler nächster Nachbar),
/// 24 Normale, 25 Gewicht (nur `textureLoad`), 26 Quelle + 27 Sampler linear, 28 … 32 Farbstufen der HDR-Kopie
fn layout_bildraum() -> Vec<wgpu::BindGroupLayoutEntry> {
    use wgpu::{ShaderStages as St, TextureSampleType as T, TextureViewDimension as D};
    let mut e = vec![ubo_eintrag(0), ubo_eintrag(17), ubo_eintrag(22)];
    for b in 23..=25 {
        e.push(textur_eintrag(b, St::FRAGMENT, T::Float { filterable: false }, D::D2));
    }
    e.push(textur_eintrag(26, St::FRAGMENT, T::Float { filterable: true }, D::D2));
    e.push(sampler_eintrag(27, wgpu::SamplerBindingType::Filtering));
    for b in 28..28 + FARBSTUFEN as u32 {
        e.push(textur_eintrag(b, St::FRAGMENT, T::Float { filterable: true }, D::D2));
    }
    // Tiefe über einen nicht filternden Sampler (WebGL2: nie ein übrig gebliebener Vergleichs-Sampler an der Einheit)
    e.push(sampler_eintrag(33, wgpu::SamplerBindingType::NonFiltering));
    e
}

/// Inverse einer 4 × 4-Matrix (spaltenweise, f64; Kofaktoren). Singulär → Einheitsmatrix.
fn invers4(m: &[f64; 16]) -> [f64; 16] {
    let mut r = [0.0f64; 16];
    r[0] = m[5] * m[10] * m[15] - m[5] * m[11] * m[14] - m[9] * m[6] * m[15] + m[9] * m[7] * m[14] + m[13] * m[6] * m[11] - m[13] * m[7] * m[10];
    r[4] = -m[4] * m[10] * m[15] + m[4] * m[11] * m[14] + m[8] * m[6] * m[15] - m[8] * m[7] * m[14] - m[12] * m[6] * m[11] + m[12] * m[7] * m[10];
    r[8] = m[4] * m[9] * m[15] - m[4] * m[11] * m[13] - m[8] * m[5] * m[15] + m[8] * m[7] * m[13] + m[12] * m[5] * m[11] - m[12] * m[7] * m[9];
    r[12] = -m[4] * m[9] * m[14] + m[4] * m[10] * m[13] + m[8] * m[5] * m[14] - m[8] * m[6] * m[13] - m[12] * m[5] * m[10] + m[12] * m[6] * m[9];
    r[1] = -m[1] * m[10] * m[15] + m[1] * m[11] * m[14] + m[9] * m[2] * m[15] - m[9] * m[3] * m[14] - m[13] * m[2] * m[11] + m[13] * m[3] * m[10];
    r[5] = m[0] * m[10] * m[15] - m[0] * m[11] * m[14] - m[8] * m[2] * m[15] + m[8] * m[3] * m[14] + m[12] * m[2] * m[11] - m[12] * m[3] * m[10];
    r[9] = -m[0] * m[9] * m[15] + m[0] * m[11] * m[13] + m[8] * m[1] * m[15] - m[8] * m[3] * m[13] - m[12] * m[1] * m[11] + m[12] * m[3] * m[9];
    r[13] = m[0] * m[9] * m[14] - m[0] * m[10] * m[13] - m[8] * m[1] * m[14] + m[8] * m[2] * m[13] + m[12] * m[1] * m[10] - m[12] * m[2] * m[9];
    r[2] = m[1] * m[6] * m[15] - m[1] * m[7] * m[14] - m[5] * m[2] * m[15] + m[5] * m[3] * m[14] + m[13] * m[2] * m[7] - m[13] * m[3] * m[6];
    r[6] = -m[0] * m[6] * m[15] + m[0] * m[7] * m[14] + m[4] * m[2] * m[15] - m[4] * m[3] * m[14] - m[12] * m[2] * m[7] + m[12] * m[3] * m[6];
    r[10] = m[0] * m[5] * m[15] - m[0] * m[7] * m[13] - m[4] * m[1] * m[15] + m[4] * m[3] * m[13] + m[12] * m[1] * m[7] - m[12] * m[3] * m[5];
    r[14] = -m[0] * m[5] * m[14] + m[0] * m[6] * m[13] + m[4] * m[1] * m[14] - m[4] * m[2] * m[13] - m[12] * m[1] * m[6] + m[12] * m[2] * m[5];
    r[3] = -m[1] * m[6] * m[11] + m[1] * m[7] * m[10] + m[5] * m[2] * m[11] - m[5] * m[3] * m[10] - m[9] * m[2] * m[7] + m[9] * m[3] * m[6];
    r[7] = m[0] * m[6] * m[11] - m[0] * m[7] * m[10] - m[4] * m[2] * m[11] + m[4] * m[3] * m[10] + m[8] * m[2] * m[7] - m[8] * m[3] * m[6];
    r[11] = -m[0] * m[5] * m[11] + m[0] * m[7] * m[9] + m[4] * m[1] * m[11] - m[4] * m[3] * m[9] - m[8] * m[1] * m[7] + m[8] * m[3] * m[5];
    r[15] = m[0] * m[5] * m[10] - m[0] * m[6] * m[9] - m[4] * m[1] * m[10] + m[4] * m[2] * m[9] + m[8] * m[1] * m[6] - m[8] * m[2] * m[5];
    let det = m[0] * r[0] + m[1] * r[4] + m[2] * r[8] + m[3] * r[12];
    if det.abs() < 1e-30 || !det.is_finite() {
        let mut e = [0.0; 16];
        e[0] = 1.0;
        e[5] = 1.0;
        e[10] = 1.0;
        e[15] = 1.0;
        return e;
    }
    r.map(|x| x / det)
}

/// Schatten-Layout: SZENE, Atlas und eigene Texturen (Deckkraft, nur `textureLoad`), Ansicht·Projektion je Zug (20,
/// dynamischer Versatz, H-K18)
/// Wasser (H-K28): 0 SZENE, 12 Sampler linear, 13 HIMMELSZELT (nur die Verlaufsfarben), 17 STIMMUNG, 19 Spiegelbild, 25 Wasser-Block,
/// 26 Kopie der Szenenfarbe (mit 12), 27 Tiefe des Vorlaufs (+ 28 Sampler nächster Nachbar) – 3 Texturen, 2 Sampler
fn layout_wasser() -> Vec<wgpu::BindGroupLayoutEntry> {
    use wgpu::{ShaderStages as St, TextureSampleType as T, TextureViewDimension as D};
    vec![
        ubo_eintrag(0),
        sampler_eintrag(12, wgpu::SamplerBindingType::Filtering),
        ubo_eintrag(13),
        ubo_eintrag(17),
        textur_eintrag(19, St::FRAGMENT, T::Float { filterable: true }, D::D2),
        ubo_eintrag(25),
        textur_eintrag(26, St::FRAGMENT, T::Float { filterable: true }, D::D2),
        textur_eintrag(27, St::FRAGMENT, T::Float { filterable: false }, D::D2),
        sampler_eintrag(28, wgpu::SamplerBindingType::NonFiltering),
    ]
}

fn layout_schatten() -> Vec<wgpu::BindGroupLayoutEntry> {
    let zug = wgpu::BindGroupLayoutEntry {
        binding: 20,
        visibility: wgpu::ShaderStages::VERTEX,
        ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: true, min_binding_size: wgpu::BufferSize::new(64) },
        count: None,
    };
    // Gelenk-Palette (H-K23b, `vs_schatten_haut`)
    let gelenke = textur_eintrag(23, wgpu::ShaderStages::VERTEX, wgpu::TextureSampleType::Float { filterable: false }, wgpu::TextureViewDimension::D2);
    vec![ubo_eintrag(0), atlas_eintrag(), eigen_eintrag(7), eigen_eintrag(8), eigen_eintrag(9), eigen_eintrag(10), eigen_eintrag(11), zug, gelenke, wind_eintrag()]
}

/// Nachbild: 0 Quelle, 1 Sampler, 2 Stimmung, 3 Bloom-Stufe 0
fn layout_nachbild() -> Vec<wgpu::BindGroupLayoutEntry> {
    let tex = |b: u32| textur_eintrag(b, wgpu::ShaderStages::FRAGMENT, wgpu::TextureSampleType::Float { filterable: true }, wgpu::TextureViewDimension::D2);
    vec![
        tex(0),
        sampler_eintrag(1, wgpu::SamplerBindingType::Filtering),
        wgpu::BindGroupLayoutEntry { binding: 2, visibility: wgpu::ShaderStages::FRAGMENT, ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None }, count: None },
        tex(3),
    ]
}
/// Puffer-Layouts des Licht-Shaders: Ecke, INST3D, ZUSATZ3D, KARTEN3D (der Schatten-Shader nimmt Ecke, INST3D und KARTEN3D)
/// Puffer-Layouts des Licht-Shaders: Ecke, INST3D, ZUSATZ3D (der Schatten-Shader nimmt nur die ersten beiden)
fn licht_layouts() -> [Option<wgpu::VertexBufferLayout<'static>>; 4] {
    let [e, i] = netz_layouts();
    [e, i, zusatz_layout(), karten_layout()]
}

/// Haut-Pipelines (H-K23b): dazu der Haut-Strom an Slot 4 (Licht) – Schatten: Ecke, INST3D, KARTEN3D, ZUSATZ3D (Palettenzeile), Haut
fn licht_haut_layouts() -> [Option<wgpu::VertexBufferLayout<'static>>; 5] {
    let [e, i, z, k] = licht_layouts();
    [e, i, z, k, haut_layout()]
}
fn schatten_layouts() -> [Option<wgpu::VertexBufferLayout<'static>>; 4] {
    let [e, i] = netz_layouts();
    [e, i, karten_layout(), zusatz_layout()]
}
fn schatten_haut_layouts() -> [Option<wgpu::VertexBufferLayout<'static>>; 5] {
    let [e, i] = netz_layouts();
    [e, i, karten_layout(), zusatz_layout(), haut_layout()]
}

fn netz_layouts() -> [Option<wgpu::VertexBufferLayout<'static>>; 2] {
    [
        Some(wgpu::VertexBufferLayout { array_stride: ECKE_BYTES as u64, step_mode: wgpu::VertexStepMode::Vertex, attributes: &NETZ_ATTR }),
        Some(wgpu::VertexBufferLayout { array_stride: INST3D_BYTES as u64, step_mode: wgpu::VertexStepMode::Instance, attributes: &INST3D_ATTR }),
    ]
}

const MISCHEN: wgpu::BlendState = wgpu::BlendState {
    color: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::SrcAlpha, dst_factor: wgpu::BlendFactor::OneMinusSrcAlpha, operation: wgpu::BlendOperation::Add },
    alpha: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::One, dst_factor: wgpu::BlendFactor::OneMinusSrcAlpha, operation: wgpu::BlendOperation::Add },
};
/// Leuchtende Teilchen: vormultiplizierte Farbe addieren, Deckkraft des Ziels behalten.
const ADDIEREN: wgpu::BlendState = wgpu::BlendState {
    color: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::One, dst_factor: wgpu::BlendFactor::One, operation: wgpu::BlendOperation::Add },
    alpha: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::Zero, dst_factor: wgpu::BlendFactor::One, operation: wgpu::BlendOperation::Add },
};
/// Farbe ersetzen, Deckkraft des Ziels behalten (das Bild bleibt undurchsichtig).
const ERSETZEN: wgpu::BlendState = wgpu::BlendState {
    color: wgpu::BlendComponent::REPLACE,
    alpha: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::Zero, dst_factor: wgpu::BlendFactor::One, operation: wgpu::BlendOperation::Add },
};

fn u32_at(b: &[u8], i: usize) -> u32 {
    u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]])
}
fn f32_at(b: &[u8], i: usize) -> f32 {
    f32::from_bits(u32_at(b, i))
}
fn u16_at(b: &[u8], i: usize) -> u32 {
    u16::from_le_bytes([b[i], b[i + 1]]) as u32
}

impl Glut {
    /// Neue Glut für ein Ziel (nativ: blockiert, bis Adapter und Gerät bereit sind).
    #[cfg(not(target_arch = "wasm32"))]
    pub fn neu(ziel: Ziel, opt: &Optionen) -> Result<Glut, Fehler> {
        pollster::block_on(Glut::neu_async(ziel, opt))
    }

    /// Neue Glut für ein Ziel, ohne zu blockieren (im Browser der einzige Weg; nativ gleichwertig zu `neu`).
    pub async fn neu_async(ziel: Ziel, opt: &Optionen) -> Result<Glut, Fehler> {
        let mut d = wgpu::InstanceDescriptor::new_without_display_handle();
        d.backends = wgpu::Backends::from_env().or(opt.schnittstellen).unwrap_or(standard_backends());
        match ziel {
            Ziel::Offscreen { breite, hoehe } => {
                let instance = wgpu::Instance::new(d);
                let adapter = adapter_waehlen(&instance, opt, None).await?;
                let (device, queue) = Glut::geraet(&adapter).await?;
                let format = wgpu::TextureFormat::Rgba8Unorm;
                let z = Glut::offscreen_ziel(&device, breite.max(1), hoehe.max(1), format);
                Glut::fertig(instance, adapter, device, queue, opt, z, breite.max(1), hoehe.max(1), format)
            }
            Ziel::Fenster { fenster, breite, hoehe } => {
                d.display = Some(Box::new(fenster.clone()));
                let instance = wgpu::Instance::new(d);
                let flaeche = instance.create_surface(wgpu::SurfaceTarget::DisplayAndWindow(Box::new(fenster))).map_err(|e| Fehler::Flaeche(e.to_string()))?;
                let adapter = adapter_waehlen(&instance, opt, Some(&flaeche)).await?;
                Glut::flaeche_glut(instance, adapter, flaeche, opt, breite, hoehe).await
            }
            #[cfg(target_arch = "wasm32")]
            Ziel::OffscreenCanvas { canvas, breite, hoehe } => {
                let instance = wgpu::util::new_instance_with_webgpu_detection(d).await;
                let flaeche = instance.create_surface(wgpu::SurfaceTarget::OffscreenCanvas(canvas)).map_err(|e| Fehler::Flaeche(e.to_string()))?;
                let adapter = adapter_web(&instance, &flaeche).await?;
                Glut::flaeche_glut(instance, adapter, flaeche, opt, breite, hoehe).await
            }
            #[cfg(target_arch = "wasm32")]
            Ziel::Canvas { canvas, breite, hoehe } => {
                let instance = wgpu::util::new_instance_with_webgpu_detection(d).await;
                let flaeche = instance.create_surface(wgpu::SurfaceTarget::Canvas(canvas)).map_err(|e| Fehler::Flaeche(e.to_string()))?;
                let adapter = adapter_web(&instance, &flaeche).await?;
                Glut::flaeche_glut(instance, adapter, flaeche, opt, breite, hoehe).await
            }
        }
    }

    /// Einrichtung einer Fläche: Format ohne sRGB-Umwandlung, undurchsichtig. Liefert dazu das Format der Ansicht.
    fn einrichtung(adapter: &wgpu::Adapter, flaeche: &wgpu::Surface<'_>, opt: &Optionen, breite: u32, hoehe: u32) -> Result<(wgpu::SurfaceConfiguration, wgpu::TextureFormat), Fehler> {
        let caps = flaeche.get_capabilities(adapter);
        if caps.formats.is_empty() {
            return Err(Fehler::Flaeche("die Fläche bietet kein Format an".into()));
        }
        // Shader geben sRGB-kodierte Werte aus → Ansicht ohne automatische sRGB-Umwandlung
        let format = caps.formats.iter().copied().find(|f| !f.has_srgb_suffix()).unwrap_or(caps.formats[0]);
        let ansicht_format = format.remove_srgb_suffix();
        let alpha = if caps.alpha_modes.contains(&wgpu::CompositeAlphaMode::Opaque) { wgpu::CompositeAlphaMode::Opaque } else { caps.alpha_modes[0] };
        let einrichtung = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            width: breite.max(1),
            height: hoehe.max(1),
            // VSync = Fifo (überall vorhanden, nie Tearing); nicht AutoVsync – das nimmt FifoRelaxed, wo es das gibt
            // (Vulkan), und das reißt genau dann, wenn ein Bild zu spät kommt (z. B. die ersten Bilder)
            present_mode: if opt.vsync { wgpu::PresentMode::Fifo } else { wgpu::PresentMode::AutoNoVsync },
            desired_maximum_frame_latency: 2,
            alpha_mode: alpha,
            view_formats: if ansicht_format != format { vec![ansicht_format] } else { vec![] },
            color_space: wgpu::SurfaceColorSpace::Auto,
        };
        Ok((einrichtung, ansicht_format))
    }

    /// Fenster bzw. Canvas: Gerät anlegen und die Fläche einrichten.
    async fn flaeche_glut(instance: wgpu::Instance, adapter: wgpu::Adapter, flaeche: wgpu::Surface<'static>, opt: &Optionen, breite: u32, hoehe: u32) -> Result<Glut, Fehler> {
        let (device, queue) = Glut::geraet(&adapter).await?;
        let (einrichtung, ansicht_format) = Glut::einrichtung(&adapter, &flaeche, opt, breite, hoehe)?;
        flaeche.configure(&device, &einrichtung);
        let z = ZielArt::Fenster { flaeche: Some(flaeche), einrichtung, ansicht_format };
        Glut::fertig(instance, adapter, device, queue, opt, z, breite.max(1), hoehe.max(1), ansicht_format)
    }

    async fn geraet(adapter: &wgpu::Adapter) -> Result<(wgpu::Device, wgpu::Queue), Fehler> {
        // WebGL2 und OpenGL ES 3.0 (ältere Handys) können weniger als „downlevel“ (z. B. keine Storage-Puffer) – die Glut
        // braucht davon nichts
        let webgl = cfg!(any(target_arch = "wasm32", target_os = "android")) && adapter.get_info().backend == wgpu::Backend::Gl;
        let grund = if webgl { wgpu::Limits::downlevel_webgl2_defaults() } else { wgpu::Limits::downlevel_defaults() };
        adapter
            .request_device(&wgpu::DeviceDescriptor {
                label: Some("herd glut"),
                required_features: wgpu::Features::empty(),
                required_limits: grund.using_resolution(adapter.limits()),
                ..Default::default()
            })
            .await
            .map_err(|e| Fehler::KeinGeraet(e.to_string()))
    }

    fn offscreen_ziel(dev: &wgpu::Device, breite: u32, hoehe: u32, format: wgpu::TextureFormat) -> ZielArt {
        let textur = dev.create_texture(&wgpu::TextureDescriptor {
            label: Some("herd bild"),
            size: wgpu::Extent3d { width: breite, height: hoehe, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let ansicht = textur.create_view(&Default::default());
        let zeile = (breite * 4).div_ceil(256) * 256;
        let auslesen = dev.create_buffer(&wgpu::BufferDescriptor {
            label: Some("herd auslesen"),
            size: zeile as u64 * hoehe as u64,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        ZielArt::Offscreen { textur, ansicht, auslesen, zeile }
    }

    #[allow(clippy::too_many_arguments)]
    fn fertig(
        instance: wgpu::Instance,
        adapter: wgpu::Adapter,
        device: wgpu::Device,
        queue: wgpu::Queue,
        opt: &Optionen,
        ziel: ZielArt,
        breite: u32,
        hoehe: u32,
        format: wgpu::TextureFormat,
    ) -> Result<Glut, Fehler> {
        let dev = &device;
        let msaa = {
            let kann = |f: wgpu::TextureFormat| adapter.get_texture_format_features(f).flags.sample_count_supported(4);
            if opt.msaa >= 4 && kann(format) && kann(TIEFE) {
                4
            } else {
                1
            }
        };
        let lay = |name: &str, e: &[wgpu::BindGroupLayoutEntry]| dev.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: Some(name), entries: e });
        let lay_haupt = lay("herd haupt", &layout_haupt());
        let lay_schatten = lay("herd schatten", &layout_schatten());
        let pl = |name: &str, l: &wgpu::BindGroupLayout| dev.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: Some(name), bind_group_layouts: &[Some(l)], immediate_size: 0 });
        let pl_haupt = pl("herd haupt", &lay_haupt);
        let lay_nach = lay("herd nachbild", &layout_nachbild());
        let pl_nach = pl("herd nachbild", &lay_nach);
        // HDR-Ziel der Stimmung: Rgba16Float, wenn der Adapter es rendern, filtern und mischen kann (WebGL2 braucht dafür
        // EXT_color_buffer_float), sonst Rgba8Unorm (dann ohne Werte über 1); Mehrfachabtastung wie das Ziel, wenn möglich
        let hdr_format = {
            let f = adapter.get_texture_format_features(wgpu::TextureFormat::Rgba16Float);
            let nutzung = wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING;
            let flags = wgpu::TextureFormatFeatureFlags::FILTERABLE | wgpu::TextureFormatFeatureFlags::BLENDABLE;
            if f.allowed_usages.contains(nutzung) && f.flags.contains(flags) {
                wgpu::TextureFormat::Rgba16Float
            } else {
                wgpu::TextureFormat::Rgba8Unorm
            }
        };
        let hdr_msaa = {
            let f = adapter.get_texture_format_features(hdr_format).flags;
            if msaa > 1 && f.sample_count_supported(4) && f.contains(wgpu::TextureFormatFeatureFlags::MULTISAMPLE_RESOLVE) {
                msaa
            } else {
                1
            }
        };
        let pl_schatten = pl("herd schatten", &lay_schatten);
        let modul = |name: &str, q: &str| dev.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some(name), source: wgpu::ShaderSource::Wgsl(quelltext(opt.sparsam, q).into()) });
        let mod_flach = modul("herd flach", FLACH);
        let mod_himmel = modul("herd himmel", HIMMEL);
        let mod_licht = modul("herd licht", LICHT);
        let mod_schatten = modul("herd schatten", SCHATTEN);
        let mod_funken = modul("herd funken", FUNKEN);
        let mod_nach = dev.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some("herd nachbild"), source: wgpu::ShaderSource::Wgsl(NACHBILD.into()) });
        // Bildschirmraum (H-K24): eigenes Layout, Pipelines vorab (wie alle anderen)
        let lay_bild = lay("herd bildraum", &layout_bildraum());
        let pl_bild = pl("herd bildraum", &lay_bild);
        let mod_bild = modul("herd bildraum", BILDRAUM);
        let bild_pipes = Glut::bildraum_pipelines(dev, &pl_haupt, &mod_licht, &pl_bild, &mod_bild, hdr_format, hdr_msaa, opt.sparsam);
        let bildraum = dev.create_buffer(&wgpu::BufferDescriptor { label: Some("herd bildraum"), size: BILDRAUM_BLOCK as u64, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        // Wasser (H-K28): eigenes Layout, Pipelines vorab je Zielformat in `pipelines`
        let lay_wasser = lay("herd wasser", &layout_wasser());
        let pl_wasser = pl("herd wasser", &lay_wasser);
        let mod_wasser = modul("herd wasser", WASSER);
        let wasser_block = dev.create_buffer(&wgpu::BufferDescriptor { label: Some("herd wasser"), size: WASSER_BLOCK as u64, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });

        // Schatten: Ecke, INST3D, KARTEN3D an Slot 2 (Schwelle, H-K26) und ZUSATZ3D an 3 (wiegen, H-K27); Haut (H-K23b): dazu
        // der Haut-Strom an 4
        let layouts = schatten_layouts();
        let layouts_haut = schatten_haut_layouts();
        let schatten_pipeline1 = |haut: bool| dev.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some(if haut { "herd schatten haut" } else { "herd schatten" }),
            layout: Some(&pl_schatten),
            vertex: if haut {
                wgpu::VertexState { module: &mod_schatten, entry_point: Some("vs_schatten_haut"), compilation_options: Default::default(), buffers: &layouts_haut }
            } else {
                wgpu::VertexState { module: &mod_schatten, entry_point: Some("vs_schatten"), compilation_options: Default::default(), buffers: &layouts }
            },
            primitive: wgpu::PrimitiveState { cull_mode: None, ..Default::default() },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: TIEFE,
                depth_write_enabled: Some(true),
                depth_compare: Some(wgpu::CompareFunction::Less),
                stencil: Default::default(),
                // Steigungsabhängiger Versatz gegen Schatten-Akne auf schrägen Flächen
                bias: wgpu::DepthBiasState { constant: 2, slope_scale: 1.5, clamp: 0.0 },
            }),
            multisample: Default::default(),
            fragment: Some(wgpu::FragmentState { module: &mod_schatten, entry_point: Some("fs_schatten"), compilation_options: Default::default(), targets: &[] }),
            multiview_mask: None,
            cache: None,
        });
        let schatten_pipeline = [schatten_pipeline1(false), schatten_pipeline1(true)];

        let sampler = |name: &str, filter: wgpu::FilterMode, vergleich: Option<wgpu::CompareFunction>| {
            dev.create_sampler(&wgpu::SamplerDescriptor {
                label: Some(name),
                address_mode_u: wgpu::AddressMode::ClampToEdge,
                address_mode_v: wgpu::AddressMode::ClampToEdge,
                address_mode_w: wgpu::AddressMode::ClampToEdge,
                mag_filter: filter,
                min_filter: filter,
                compare: vergleich,
                ..Default::default()
            })
        };
        let s_linear = sampler("herd linear", wgpu::FilterMode::Linear, None);
        let s_punkt = sampler("herd punkt", wgpu::FilterMode::Nearest, None);
        let s_vergleich = sampler("herd vergleich", wgpu::FilterMode::Linear, Some(wgpu::CompareFunction::LessEqual));
        // eigene Texturen: bilinear je Stufe; die Mischung zweier Stufen (trilinear) und die Vergrößerung (nächster Nachbar)
        // rechnet der Shader mit expliziter Stufe – gleich in WebGPU, WebGL2 und nativ. Derselbe Sampler dient dem Material-
        // Zusatz (Kachelung): wiederholend, Stufen linear gemischt, anisotrop wenn möglich, mit `textureSampleGrad`. Die
        // expliziten Abtastungen klemmen ihre Koordinaten selbst ins Bildrechteck (Rand und Stufenmischung ohne Wirkung) – so
        // braucht die Kachelung keinen eigenen Sampler (WebGL2/naga: eine Textur kann nur mit **einem** Sampler abgetastet werden).
        let aniso = if adapter.get_downlevel_capabilities().flags.contains(wgpu::DownlevelFlags::ANISOTROPIC_FILTERING) { 8 } else { 1 };
        let s_eigen = dev.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("herd eigen"),
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            anisotropy_clamp: aniso,
            ..Default::default()
        });
        let szene = dev.create_buffer(&wgpu::BufferDescriptor { label: Some("herd szene"), size: SZENE_BYTES as u64, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let ansicht = dev.create_buffer(&wgpu::BufferDescriptor { label: Some("herd ansicht"), size: 16, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let zelt = dev.create_buffer(&wgpu::BufferDescriptor { label: Some("herd himmelszelt"), size: HIMMELSZELT_BYTES as u64, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let szene_spiegel = dev.create_buffer(&wgpu::BufferDescriptor { label: Some("herd szene spiegel"), size: SZENE_BYTES as u64, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let platzhalter = dev
            .create_texture(&wgpu::TextureDescriptor {
                label: Some("herd platzhalter"),
                size: wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8Unorm,
                usage: wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
                texture_binding_view_dimension: None,
            })
            .create_view(&Default::default());
        let stimmung = dev.create_buffer(&wgpu::BufferDescriptor { label: Some("herd stimmung"), size: STIMMUNG_BLOCK as u64, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let lichter_kopf = dev.create_buffer(&wgpu::BufferDescriptor { label: Some("herd lichter"), size: LICHTER_KOPF_BYTES as u64, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let lichter_kopf_spiegel = dev.create_buffer(&wgpu::BufferDescriptor { label: Some("herd lichter spiegel"), size: LICHTER_KOPF_BYTES as u64, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let lichter_t = Glut::daten_textur(dev, "herd lichter", wgpu::TextureFormat::Rgba32Float, 3 * LICHTER_JE_ZEILE, 1);
        let zellen_t = Glut::daten_textur(dev, "herd zellen", wgpu::TextureFormat::R32Uint, ZELLEN_BREITE, 1);
        let gelenke_t = Glut::daten_textur(dev, "herd gelenke", wgpu::TextureFormat::Rgba32Float, 3 * GELENKE_JE_ZEILE, 1);
        let atlas_min = if adapter.get_info().backend == wgpu::Backend::Gl { 2 } else { 1 };
        let (schatten_map, schatten_schichten) = Glut::schatten_textur(dev, 1, atlas_min);
        let wind = dev.create_buffer(&wgpu::BufferDescriptor { label: Some("herd wind"), size: WIND_BYTES as u64, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let schattenlichter = dev.create_buffer(&wgpu::BufferDescriptor { label: Some("herd schattenlichter"), size: SCHATTENLICHTER_BYTES as u64, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let zug_schritt = (dev.limits().min_uniform_buffer_offset_alignment as u64).max(64);
        let schatten_zug = dev.create_buffer(&wgpu::BufferDescriptor { label: Some("herd schatten zug"), size: zug_schritt * (1 + MAX_ANSICHTEN as u64), usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let atlas = Glut::atlas_textur(dev, 1, atlas_min);
        let schrift = Glut::schrift_textur(dev, 1, 1);
        let eigen = EigeneTexturen { klassen: (0..KLASSEN).map(|k| Glut::klasse_textur(dev, k, atlas_min, false)).collect(), karte: Default::default(), bytes: Default::default(), nutz: 0 };
        let inst2d = Wachspuffer::neu(dev, "herd inst2d", wgpu::BufferUsages::VERTEX);
        let zusatz2d = Wachspuffer::neu(dev, "herd zusatz2d", wgpu::BufferUsages::VERTEX);
        let inst3d = Wachspuffer::neu(dev, "herd inst3d", wgpu::BufferUsages::VERTEX);
        let zusatz3d = Wachspuffer::neu(dev, "herd zusatz3d", wgpu::BufferUsages::VERTEX);
        let karten3d = Wachspuffer::neu(dev, "herd karten3d", wgpu::BufferUsages::VERTEX);
        let teilchen = Wachspuffer::neu(dev, "herd teilchen3d", wgpu::BufferUsages::VERTEX);
        let teilchen_zusatz = Wachspuffer::neu(dev, "herd teilchen zusatz", wgpu::BufferUsages::VERTEX);
        let (mehrfach, tiefe) = Glut::mehrfach_ziele(dev, breite, hoehe, format, msaa);
        let mut glut = Glut {
            instance,
            adapter,
            device,
            queue,
            opt: opt.clone(),
            msaa,
            lay_haupt,
            lay_schatten,
            pl_haupt,
            mod_flach,
            mod_himmel,
            mod_licht,
            mod_funken,
            schatten_pipeline,
            pipelines: Vec::new(),
            s_linear,
            s_punkt,
            s_vergleich,
            szene,
            ansicht,
            zelt,
            lichter_kopf,
            lichter_t,
            zellen_t,
            lichter_an: false,
            gelenke_t,
            lichter_kopf_spiegel,
            lichter_spiegel_an: false,
            stimmung,
            stimmung_an: false,
            hdr_format,
            hdr_msaa,
            skala3d: 1.0,
            gewartet: Duration::ZERO,
            lay_nach,
            pl_nach,
            mod_nach,
            nach_pipes: None,
            klein: None,
            stimmung_zuletzt: false,
            nach: None,
            szene_spiegel,
            bg_spiegel: None,
            spiegel: None,
            platzhalter,
            bildraum,
            bildraum_an: false,
            lay_bild,
            bild_pipes,
            bild: None,
            lay_wasser,
            pl_wasser,
            mod_wasser,
            wasser_block,
            wasser_kopie: None,
            schatten_map,
            schatten_schichten,
            schattenlichter,
            schattenlichter_an: false,
            schatten_zug,
            zug_schritt,
            atlas: (atlas.0, atlas.1, 0),
            atlas_min,
            schrift: (schrift.0, schrift.1, 1, 1),
            eigen,
            s_eigen,
            netze: Vec::new(),
            inst2d,
            zusatz2d,
            inst3d,
            zusatz3d,
            zusatz_null: 0,
            karten3d,
            karten_null: 0,
            teilchen,
            teilchen_zusatz,
            teilchen_null: 0,
            bg_haupt: None,
            bg_schatten: None,
            ziel,
            breite,
            hoehe,
            mehrfach,
            tiefe,
            stat: Statistik::default(),
            zuege: Vec::new(),
            wind,
            wind_an: false,
            streu: Vec::new(),
            streu_zuege: Vec::new(),
        };
        // Vorab (Warm-up): alle Pipelines fürs Zielformat jetzt übersetzen statt im ersten Bild – das kostet je nach
        // Schnittstelle Dutzende bis Hunderte ms (FXC, ANGLE) und fiele sonst in den laufenden Takt (Nachholen, Ruckeln)
        // – dazu die Pipelines der Stimmung (HDR-Format, Bloom), damit auch ein späteres Einschalten nicht ruckelt
        let (msaa, hdr_format, hdr_msaa) = (glut.msaa, glut.hdr_format, glut.hdr_msaa);
        glut.pipelines(format, msaa);
        glut.pipelines(hdr_format, hdr_msaa);
        glut.pipelines(hdr_format, 1);
        glut.nach_pipelines_bereit();
        Ok(glut)
    }

    /// Pipelines des Bildschirmraums (H-K24): Vorlauf (Haupt-Layout, `vs_licht` + `fs_vorlauf`, ohne MSAA), Verdeckung und
    /// Weichzeichnen (R8), Farbstufen und SSR (HDR-Format; SSR additiv mit der Abtastung des HDR-Ziels) – nur mit Rgba16Float.
    #[allow(clippy::too_many_arguments)]
    fn bildraum_pipelines(dev: &wgpu::Device, pl_haupt: &wgpu::PipelineLayout, mod_licht: &wgpu::ShaderModule, pl_bild: &wgpu::PipelineLayout, mod_bild: &wgpu::ShaderModule, hdr_format: wgpu::TextureFormat, hdr_msaa: u32, sparsam: bool) -> BildraumPipelines {
        let vorlauf1 = |name: &str, cull: Option<wgpu::Face>, haut: bool| {
            let (dev, pl_haupt, mod_licht, name, layouts, layouts_haut) = (dev.clone(), pl_haupt.clone(), mod_licht.clone(), name.to_string(), licht_layouts(), licht_haut_layouts());
            faul(move || dev.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some(&name),
            layout: Some(&pl_haupt),
            vertex: if haut {
                wgpu::VertexState { module: &mod_licht, entry_point: Some("vs_haut"), compilation_options: Default::default(), buffers: &layouts_haut }
            } else {
                wgpu::VertexState { module: &mod_licht, entry_point: Some("vs_licht"), compilation_options: Default::default(), buffers: &layouts }
            },
            primitive: wgpu::PrimitiveState { cull_mode: cull, front_face: wgpu::FrontFace::Ccw, ..Default::default() },
            depth_stencil: Some(wgpu::DepthStencilState { format: TIEFE, depth_write_enabled: Some(true), depth_compare: Some(wgpu::CompareFunction::Less), stencil: Default::default(), bias: Default::default() }),
            multisample: Default::default(),
            fragment: Some(wgpu::FragmentState {
                module: &mod_licht,
                entry_point: Some("fs_vorlauf"),
                compilation_options: Default::default(),
                targets: &[
                    Some(wgpu::ColorTargetState { format: VORLAUF_NORMALE, blend: None, write_mask: wgpu::ColorWrites::ALL }),
                    Some(wgpu::ColorTargetState { format: VORLAUF_GEWICHT, blend: None, write_mask: wgpu::ColorWrites::ALL }),
                ],
            }),
            multiview_mask: None,
            cache: None,
        }))
        };
        let vorlauf = |name: &str, cull: Option<wgpu::Face>| [vorlauf1(name, cull, false), vorlauf1(&format!("{name} haut"), cull, true)];
        let voll = |name: &'static str, fs: &'static str, format: wgpu::TextureFormat, blend: Option<wgpu::BlendState>, proben: u32| {
            let (dev, pl_bild, mod_bild) = (dev.clone(), pl_bild.clone(), mod_bild.clone());
            faul(move || dev.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(name),
                layout: Some(&pl_bild),
                vertex: wgpu::VertexState { module: &mod_bild, entry_point: Some("vs_bildraum"), compilation_options: Default::default(), buffers: &[] },
                primitive: Default::default(),
                depth_stencil: None,
                multisample: wgpu::MultisampleState { count: proben, ..Default::default() },
                fragment: Some(wgpu::FragmentState { module: &mod_bild, entry_point: Some(fs), compilation_options: Default::default(), targets: &[Some(wgpu::ColorTargetState { format, blend, write_mask: wgpu::ColorWrites::ALL })] }),
                multiview_mask: None,
                cache: None,
            }))
        };
        let ssr = hdr_format == wgpu::TextureFormat::Rgba16Float;
        let p = BildraumPipelines {
            vorlauf: vorlauf("herd vorlauf", None),
            vorlauf_ohne_hinten: vorlauf("herd vorlauf einseitig", Some(wgpu::Face::Back)),
            vorlauf_ohne_vorn: vorlauf("herd vorlauf einseitig gedreht", Some(wgpu::Face::Front)),
            verdeckung: voll("herd verdeckung", "fs_verdeckung", VERDECKUNG, None, 1),
            weich_x: voll("herd verdeckung weich x", "fs_weich_x", VERDECKUNG, None, 1),
            weich_y: voll("herd verdeckung weich y", "fs_weich_y", VERDECKUNG, None, 1),
            verkleinern: ssr.then(|| voll("herd farbstufe", "fs_verkleinern", hdr_format, None, 1)),
            // SSR: (Treffer − Umgebung) × Gewicht addieren (auch negativ, Float-Ziel), Deckkraft des Ziels behalten
            bildspiegel: ssr.then(|| voll("herd bildspiegel", "fs_bildspiegel", hdr_format, Some(ADDIEREN), hdr_msaa)),
        };
        if !sparsam {
            for x in [&p.verdeckung, &p.weich_x, &p.weich_y].into_iter().chain(&p.verkleinern).chain(&p.bildspiegel).chain([&p.vorlauf, &p.vorlauf_ohne_hinten, &p.vorlauf_ohne_vorn].into_iter().flatten()) {
                std::cell::LazyCell::force(x);
            }
        }
        p
    }

    /// Ziele des Bildschirmraums für die aktuelle Zielgröße (neu bei Größenänderung; die Haupt-Bindegruppen werden dann neu gebaut).
    fn bildraum_bereit(&mut self) {
        let (b, h) = self.groesse3d();
        if matches!(&self.bild, Some(z) if z.breite == b && z.hoehe == h) {
            return;
        }
        let dev = &self.device;
        let textur = |name: &str, b: u32, h: u32, format: wgpu::TextureFormat, kopie: bool| {
            dev.create_texture(&wgpu::TextureDescriptor {
                label: Some(name),
                size: wgpu::Extent3d { width: b.max(1), height: h.max(1), depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING | if kopie { wgpu::TextureUsages::COPY_DST } else { wgpu::TextureUsages::empty() },
                view_formats: &[],
                texture_binding_view_dimension: None,
            })
        };
        let ansicht = |t: wgpu::Texture| t.create_view(&Default::default());
        let tiefe = Glut::tiefen_textur(dev, "herd vorlauf tiefe", b, h, 1);
        let normale = ansicht(textur("herd vorlauf normale", b, h, VORLAUF_NORMALE, false));
        let gewicht = ansicht(textur("herd vorlauf gewicht", b, h, VORLAUF_GEWICHT, false));
        let (hb, hh) = ((b / 2).max(1), (h / 2).max(1));
        let ao_roh = ansicht(textur("herd verdeckung roh", hb, hh, VERDECKUNG, false));
        let ao_quer = ansicht(textur("herd verdeckung quer", hb, hh, VERDECKUNG, false));
        let ao = ansicht(textur("herd verdeckung", hb, hh, VERDECKUNG, false));
        let (stufe0, stufen) = if self.bild_pipes.bildspiegel.is_some() {
            let t0 = textur("herd farbstufe 0", b, h, self.hdr_format, true);
            let mut v = vec![t0.create_view(&Default::default())];
            for i in 1..FARBSTUFEN as u32 {
                v.push(ansicht(textur("herd farbstufe", b >> i, h >> i, self.hdr_format, false)));
            }
            (Some(t0), v)
        } else {
            (None, Vec::new())
        };
        let platz = &self.platzhalter;
        let gruppe = |quelle: &wgpu::TextureView, mit_stufen: bool| {
            let mut e = vec![
                wgpu::BindGroupEntry { binding: 0, resource: self.szene.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 17, resource: self.stimmung.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 22, resource: self.bildraum.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 23, resource: wgpu::BindingResource::TextureView(&tiefe) },
                wgpu::BindGroupEntry { binding: 24, resource: wgpu::BindingResource::TextureView(&normale) },
                wgpu::BindGroupEntry { binding: 25, resource: wgpu::BindingResource::TextureView(&gewicht) },
                wgpu::BindGroupEntry { binding: 26, resource: wgpu::BindingResource::TextureView(quelle) },
                wgpu::BindGroupEntry { binding: 27, resource: wgpu::BindingResource::Sampler(&self.s_linear) },
                wgpu::BindGroupEntry { binding: 33, resource: wgpu::BindingResource::Sampler(&self.s_punkt) },
            ];
            for i in 0..FARBSTUFEN {
                let v = if mit_stufen { stufen.get(i).unwrap_or(platz) } else { platz };
                e.push(wgpu::BindGroupEntry { binding: 28 + i as u32, resource: wgpu::BindingResource::TextureView(v) });
            }
            dev.create_bind_group(&wgpu::BindGroupDescriptor { label: Some("herd bildraum"), layout: &self.lay_bild, entries: &e })
        };
        // [verdeckung, weich x, weich y, bildspiegel, verkleinern 1 … 4]
        let mut bg = vec![gruppe(platz, false), gruppe(&ao_roh, false), gruppe(&ao_quer, false), gruppe(&ao, true)];
        for i in 1..stufen.len() {
            bg.push(gruppe(&stufen[i - 1], false));
        }
        self.bild = Some(BildraumZiele { breite: b, hoehe: h, tiefe, normale, gewicht, ao_roh, ao_quer, ao, stufe0, stufen, bg });
        self.bg_haupt = None;
    }

    fn tiefen_textur(dev: &wgpu::Device, name: &str, b: u32, h: u32, proben: u32) -> wgpu::TextureView {
        dev.create_texture(&wgpu::TextureDescriptor {
            label: Some(name),
            size: wgpu::Extent3d { width: b, height: h, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: proben,
            dimension: wgpu::TextureDimension::D2,
            format: TIEFE,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | if proben == 1 { wgpu::TextureUsages::TEXTURE_BINDING } else { wgpu::TextureUsages::empty() },
            view_formats: &[],
            texture_binding_view_dimension: None,
        })
        .create_view(&Default::default())
    }

    /// Schatten-Tiefentextur (H-K18): `schichten` Schichten `kante²`, Array-Ansicht zum Abtasten, je Schicht ein Tiefenziel.
    fn schatten_textur(dev: &wgpu::Device, kante: u32, schichten: u32) -> (wgpu::TextureView, Vec<wgpu::TextureView>) {
        let t = dev.create_texture(&wgpu::TextureDescriptor {
            label: Some("herd shadow-map"),
            size: wgpu::Extent3d { width: kante, height: kante, depth_or_array_layers: schichten },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: TIEFE,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
            // Array auch bei nur einer Schicht (GL legt den Texturtyp beim Anlegen fest)
            texture_binding_view_dimension: Some(wgpu::TextureViewDimension::D2Array),
        });
        let feld = t.create_view(&wgpu::TextureViewDescriptor { dimension: Some(wgpu::TextureViewDimension::D2Array), ..Default::default() });
        let einzeln = (0..schichten)
            .map(|s| t.create_view(&wgpu::TextureViewDescriptor { dimension: Some(wgpu::TextureViewDimension::D2), base_array_layer: s, array_layer_count: Some(1), ..Default::default() }))
            .collect();
        (feld, einzeln)
    }

    /// Datentextur (nur `textureLoad`, keine Mip-Stufen) – viele Lichter.
    fn daten_textur(dev: &wgpu::Device, name: &str, format: wgpu::TextureFormat, b: u32, h: u32) -> (wgpu::Texture, wgpu::TextureView) {
        let t = dev.create_texture(&wgpu::TextureDescriptor {
            label: Some(name),
            size: wgpu::Extent3d { width: b, height: h.max(1), depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let v = t.create_view(&Default::default());
        (t, v)
    }

    /// LICHTER: Kopf als Uniform, Lichter (je 3 Texel RGBA32F) und Zellen-Wörter (R32Uint) als Texturen hochladen.
    /// `spiegel` = Abschnitt LICHTER_SPIEGEL (H-K21: Kopf an Bindung 14 der Spiegel-Bindegruppe,
    /// Wörter direkt hinter denen von LICHTER in `zellen_t` – ihre Versätze sind schon absolut).
    fn lichter(&mut self, d: &[u8], spiegel: Option<&[u8]>) -> Result<u64, Fehler> {
        let kurz = || Fehler::Paket("Abschnitt LICHTER zu kurz".into());
        if d.len() < LICHTER_KOPF_BYTES + 8 {
            return Err(kurz());
        }
        let n = u32_at(d, LICHTER_KOPF_BYTES);
        let worte = u32_at(d, LICHTER_KOPF_BYTES + 4);
        let l0 = LICHTER_KOPF_BYTES + 8;
        let l1 = l0 + n as usize * LICHT_BYTES;
        let w1 = l1 + worte as usize * 4;
        let (lichter, zellen) = (d.get(l0..l1).ok_or_else(kurz)?, d.get(l1..w1).ok_or_else(kurz)?);
        let zellen_sp = match spiegel {
            Some(s) => {
                let kurz = || Fehler::Paket("Abschnitt LICHTER_SPIEGEL zu kurz".into());
                if s.len() < LICHTER_KOPF_BYTES + 4 {
                    return Err(kurz());
                }
                let w = u32_at(s, LICHTER_KOPF_BYTES) as usize;
                Some(s.get(LICHTER_KOPF_BYTES + 4..LICHTER_KOPF_BYTES + 4 + w * 4).ok_or_else(kurz)?)
            }
            None => None,
        };
        let worte = worte + zellen_sp.map(|z| (z.len() / 4) as u32).unwrap_or(0);
        // Lichter: Zeilen zu je LICHTER_JE_ZEILE (letzte aufgefüllt)
        let zeilen = n.div_ceil(LICHTER_JE_ZEILE).max(1);
        if self.lichter_t.0.height() < zeilen {
            self.lichter_t = Glut::daten_textur(&self.device, "herd lichter", wgpu::TextureFormat::Rgba32Float, 3 * LICHTER_JE_ZEILE, zeilen.next_power_of_two());
            self.bg_haupt = None;
        }
        let zeile_b = (LICHTER_JE_ZEILE as usize) * LICHT_BYTES;
        let mut l = lichter.to_vec();
        l.resize(zeilen as usize * zeile_b, 0);
        self.queue.write_texture(
            wgpu::TexelCopyTextureInfo { texture: &self.lichter_t.0, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
            &l,
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(zeile_b as u32), rows_per_image: Some(zeilen) },
            wgpu::Extent3d { width: 3 * LICHTER_JE_ZEILE, height: zeilen, depth_or_array_layers: 1 },
        );
        let zh = worte.div_ceil(ZELLEN_BREITE).max(1);
        if self.zellen_t.0.height() < zh {
            self.zellen_t = Glut::daten_textur(&self.device, "herd zellen", wgpu::TextureFormat::R32Uint, ZELLEN_BREITE, zh.next_power_of_two());
            self.bg_haupt = None;
        }
        let mut z = zellen.to_vec();
        if let Some(sp) = zellen_sp {
            z.extend_from_slice(sp);
        }
        z.resize((zh * ZELLEN_BREITE * 4) as usize, 0);
        self.queue.write_texture(
            wgpu::TexelCopyTextureInfo { texture: &self.zellen_t.0, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
            &z,
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(ZELLEN_BREITE * 4), rows_per_image: Some(zh) },
            wgpu::Extent3d { width: ZELLEN_BREITE, height: zh, depth_or_array_layers: 1 },
        );
        self.queue.write_buffer(&self.lichter_kopf, 0, &d[..LICHTER_KOPF_BYTES]);
        self.lichter_an = true;
        let mut kopf_sp = 0;
        if let Some(s) = spiegel {
            self.queue.write_buffer(&self.lichter_kopf_spiegel, 0, &s[..LICHTER_KOPF_BYTES]);
            self.lichter_spiegel_an = true;
            kopf_sp = LICHTER_KOPF_BYTES;
        }
        Ok((LICHTER_KOPF_BYTES + kopf_sp + l.len() + z.len()) as u64)
    }

    /// GELENKE (H-K23b): `u32 anzahl`, dann je Gelenk 3 × vec4 f32 → Palette RGBA32F (3 Texel je Gelenk, 256 Gelenke je Zeile).
    fn gelenke(&mut self, d: &[u8]) -> Result<u64, Fehler> {
        let kurz = || Fehler::Paket("Abschnitt GELENKE zu kurz".into());
        if d.len() < 4 {
            return Err(kurz());
        }
        let n = u32_at(d, 0);
        let g = d.get(4..4 + n as usize * GELENK_BYTES).ok_or_else(kurz)?;
        let zeilen = n.div_ceil(GELENKE_JE_ZEILE).max(1);
        if self.gelenke_t.0.height() < zeilen {
            self.gelenke_t = Glut::daten_textur(&self.device, "herd gelenke", wgpu::TextureFormat::Rgba32Float, 3 * GELENKE_JE_ZEILE, zeilen.next_power_of_two());
            self.bg_haupt = None;
            self.bg_schatten = None;
        }
        let zeile_b = GELENKE_JE_ZEILE as usize * GELENK_BYTES;
        let mut b = g.to_vec();
        b.resize(zeilen as usize * zeile_b, 0);
        self.queue.write_texture(
            wgpu::TexelCopyTextureInfo { texture: &self.gelenke_t.0, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
            &b,
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(zeile_b as u32), rows_per_image: Some(zeilen) },
            wgpu::Extent3d { width: 3 * GELENKE_JE_ZEILE, height: zeilen, depth_or_array_layers: 1 },
        );
        Ok(b.len() as u64)
    }

    /// STREU (H-K27): Instanzen einer Streu als drei Puffer (INST3D, ZUSATZ3D, KARTEN3D; Kennwörter umgeschrieben) unter
    /// ihrer ID – ein späterer Stand ersetzt sie.
    fn streu_ressource(&mut self, d: &[u8]) -> Result<u64, Fehler> {
        let kurz = || Fehler::Paket("STREU zu kurz".into());
        if d.len() < 8 {
            return Err(kurz());
        }
        let (id, n) = (u32_at(d, 0) as usize, u32_at(d, 4) as usize);
        if id == 0 {
            return Err(Fehler::Paket("STREU mit ID 0".into()));
        }
        let daten = d.get(8..8 + n * STREU_INSTANZ).ok_or_else(kurz)?;
        let (inst, rest) = daten.split_at(n * INST3D_BYTES);
        let (zusatz, karten) = rest.split_at(n * ZUSATZ3D_BYTES);
        let (_, inst_neu) = self.umschreiben(&[], inst);
        let zusatz = self.zusatz_umschreiben(zusatz);
        let karten = self.karten_umschreiben(karten);
        // leere Puffer kann wgpu nicht binden: mindestens eine Instanz Platz
        let puffer = |name: &'static str, b: &[u8], je: usize| {
            let mut v = b.to_vec();
            if v.is_empty() {
                v.resize(je, 0);
            }
            self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some(name), contents: &v, usage: wgpu::BufferUsages::VERTEX })
        };
        let sp = StreuPuffer {
            inst: puffer("herd streu inst", inst_neu.as_deref().unwrap_or(inst), INST3D_BYTES),
            zusatz: puffer("herd streu zusatz", &zusatz, ZUSATZ3D_BYTES),
            karten: puffer("herd streu karten", &karten, KARTEN3D_BYTES),
            anzahl: n as u32,
        };
        if self.streu.len() < id {
            self.streu.resize_with(id, || None);
        }
        self.streu[id - 1] = Some(sp);
        Ok(daten.len() as u64)
    }

    /// STREU3D (H-K27): je Eintrag die Läufe sichtbarer Instanzen; Läufe über die Ressource hinaus fallen weg.
    fn streu_laeufe(&mut self, d: &[u8]) -> Result<(), Fehler> {
        let kurz = || Fehler::Paket("STREU3D zu kurz".into());
        let n = u32_at(d.get(0..4).ok_or_else(kurz)?, 0) as usize;
        let mut o = 4;
        for _ in 0..n {
            let k = d.get(o..o + 20).ok_or_else(kurz)?;
            let (id, netz, merkmale, schatten, laeufe) = (u32_at(k, 0) as usize, u32_at(k, 4), u32_at(k, 8), u32_at(k, 12), u32_at(k, 16) as usize);
            o += 20;
            let l = d.get(o..o + laeufe * 8).ok_or_else(kurz)?;
            o += laeufe * 8;
            let Some(Some(sp)) = self.streu.get(id.wrapping_sub(1)) else { continue };
            for q in l.chunks_exact(8) {
                let (erste, anzahl) = (u32_at(q, 0), u32_at(q, 4));
                if anzahl > 0 && erste as u64 + anzahl as u64 <= sp.anzahl as u64 {
                    self.streu_zuege.push(StreuZug { streu: id - 1, netz, merkmale, schatten, erste, anzahl });
                }
            }
        }
        Ok(())
    }

    fn atlas_textur(dev: &wgpu::Device, kante: u32, schichten: u32) -> (wgpu::Texture, wgpu::TextureView) {
        let t = dev.create_texture(&wgpu::TextureDescriptor {
            label: Some("herd atlas"),
            size: wgpu::Extent3d { width: kante, height: kante, depth_or_array_layers: schichten },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            // Array auch bei nur einer Schicht (GL legt den Texturtyp beim Anlegen fest)
            texture_binding_view_dimension: Some(wgpu::TextureViewDimension::D2Array),
        });
        let v = t.create_view(&wgpu::TextureViewDescriptor { dimension: Some(wgpu::TextureViewDimension::D2Array), ..Default::default() });
        (t, v)
    }

    /// Textur-Array der Klasse `k` mit `schichten` Schichten und voller Mip-Kette (`echt`) bzw. Platzhalter 1 × 1.
    fn klasse_textur(dev: &wgpu::Device, k: usize, schichten: u32, echt: bool) -> Klasse {
        let kante = if echt { klasse_kante(k) } else { 1 };
        let textur = dev.create_texture(&wgpu::TextureDescriptor {
            label: Some("herd eigen"),
            size: wgpu::Extent3d { width: kante, height: kante, depth_or_array_layers: schichten },
            mip_level_count: 32 - kante.leading_zeros(),
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            // Array auch bei nur einer Schicht (GL legt den Texturtyp beim Anlegen fest)
            texture_binding_view_dimension: Some(wgpu::TextureViewDimension::D2Array),
        });
        let ansicht = textur.create_view(&wgpu::TextureViewDescriptor { dimension: Some(wgpu::TextureViewDimension::D2Array), ..Default::default() });
        Klasse { textur, ansicht, schichten, belegt: 0, frei: Vec::new(), echt }
    }

    fn schrift_textur(dev: &wgpu::Device, b: u32, h: u32) -> (wgpu::Texture, wgpu::TextureView) {
        let t = dev.create_texture(&wgpu::TextureDescriptor {
            label: Some("herd schrift"),
            size: wgpu::Extent3d { width: b, height: h, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::R8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let v = t.create_view(&Default::default());
        (t, v)
    }

    fn mehrfach_ziele(dev: &wgpu::Device, b: u32, h: u32, format: wgpu::TextureFormat, msaa: u32) -> (Option<wgpu::TextureView>, wgpu::TextureView) {
        let mehrfach = if msaa > 1 {
            Some(
                dev.create_texture(&wgpu::TextureDescriptor {
                    label: Some("herd msaa"),
                    size: wgpu::Extent3d { width: b, height: h, depth_or_array_layers: 1 },
                    mip_level_count: 1,
                    sample_count: msaa,
                    dimension: wgpu::TextureDimension::D2,
                    format,
                    usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                    view_formats: &[],
                    texture_binding_view_dimension: None,
                })
                .create_view(&Default::default()),
            )
        } else {
            None
        };
        (mehrfach, Glut::tiefen_textur(dev, "herd tiefe", b, h, msaa))
    }

    /// Browser: WebGPU oder WebGL2 (nativ: `Nativ`).
    pub fn schnittstelle(&self) -> Schnittstelle {
        match self.adapter.get_info().backend {
            wgpu::Backend::BrowserWebGpu => Schnittstelle::WebGpu,
            wgpu::Backend::Gl if cfg!(target_arch = "wasm32") => Schnittstelle::WebGl2,
            _ => Schnittstelle::Nativ,
        }
    }
    /// Angaben zum gewählten Adapter (Name, Backend, Gerätetyp).
    pub fn adapter_info(&self) -> wgpu::AdapterInfo {
        self.adapter.get_info()
    }
    /// Zahlen des letzten Bildes.
    pub fn statistik(&self) -> Statistik {
        self.stat
    }
    /// So lange stand das letzte Bild vor der Fläche an: Vulkan wartet beim Holen, OpenGL ES beim Zeigen, wenn Grafik oder
    /// Bildschirm nicht nachkommen. Im Browser immer 0.
    pub fn gewartet(&self) -> Duration {
        self.gewartet
    }
    /// Tatsächliche Mehrfachabtastung (1 oder 4).
    pub fn msaa(&self) -> u32 {
        self.msaa
    }
    /// Zielgröße in Gerätepixeln.
    pub fn ziel_groesse(&self) -> (u32, u32) {
        (self.breite, self.hoehe)
    }
    /// Instancing an/aus (Messung vorher/nachher).
    pub fn setze_instancing(&mut self, an: bool) {
        self.opt.instancing = an;
    }

    /// Auflösung der 3D-Szene im Verhältnis zum Ziel, 0.1 … 1: der Abschluss der Stimmung bzw. – Sparstufe ohne Stimmung – der
    /// Hauptdurchgang vergrößert sie, die 2D-Ebene (Anzeigen, Text) bleibt in voller Auflösung. Ohne beides ohne Wirkung.
    pub fn setze_skala3d(&mut self, skala: f32) {
        if skala.is_finite() {
            self.skala3d = skala.clamp(0.1, 1.0);
        }
    }
    /// Hatte das zuletzt gezeichnete Bild eine `Stimmung`? Ohne sie beginnen die Sparstufen-Regler in voller Auflösung: Dort zeichnet die
    /// Glut ohne Zwischenbild, und harte Kanten sieht man eher als mit Bloom und Tonkurve.
    pub fn hat_stimmung(&self) -> bool {
        self.stimmung_zuletzt
    }

    /// Größe der 3D-Ziele (Zielgröße × `skala3d`): mit Stimmung immer, ohne nur in der Sparstufe.
    pub fn groesse3d(&self) -> (u32, u32) {
        let f = |x: u32| if self.skala3d >= 1.0 { x.max(1) } else { ((x as f32 * self.skala3d).round() as u32).max(1) };
        (f(self.breite), f(self.hoehe))
    }

    /// Neue Zielgröße (Gerätepixel): Fenster-Größenänderung bzw. andere Offscreen-Auflösung.
    pub fn groesse(&mut self, breite: u32, hoehe: u32) {
        let (b, h) = (breite.max(1), hoehe.max(1));
        if (b, h) == (self.breite, self.hoehe) {
            return;
        }
        self.breite = b;
        self.hoehe = h;
        let format = match &mut self.ziel {
            ZielArt::Offscreen { .. } => {
                self.ziel = Glut::offscreen_ziel(&self.device, b, h, wgpu::TextureFormat::Rgba8Unorm);
                wgpu::TextureFormat::Rgba8Unorm
            }
            ZielArt::Fenster { flaeche, einrichtung, ansicht_format } => {
                einrichtung.width = b;
                einrichtung.height = h;
                if let Some(f) = flaeche {
                    f.configure(&self.device, einrichtung);
                }
                *ansicht_format
            }
        };
        let (m, t) = Glut::mehrfach_ziele(&self.device, b, h, format, self.msaa);
        self.mehrfach = m;
        self.tiefe = t;
    }

    /// Gibt die Fläche des Fensters frei, bevor das System sie wegnimmt (Android: App verdeckt, gedreht). Gerät, Texturen und
    /// Pipelines bleiben; [`Glut::bild`] lädt so lange nur hoch und zeichnet nichts. Offscreen ohne Wirkung.
    pub fn flaeche_loesen(&mut self) {
        if let ZielArt::Fenster { flaeche, .. } = &mut self.ziel {
            *flaeche = None;
        }
    }

    /// Zeichnet ab jetzt in ein anderes Fenster (nach [`Glut::flaeche_loesen`]) – ohne neues Gerät, alle Ressourcen bleiben.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn flaeche_setzen(&mut self, fenster: Arc<dyn FensterHandle>, breite: u32, hoehe: u32) -> Result<(), Fehler> {
        self.flaeche_loesen();
        let neu = self.instance.create_surface(wgpu::SurfaceTarget::DisplayAndWindow(Box::new(fenster))).map_err(|e| Fehler::Flaeche(e.to_string()))?;
        let (e, format) = Glut::einrichtung(&self.adapter, &neu, &self.opt, breite, hoehe)?;
        neu.configure(&self.device, &e);
        self.ziel = ZielArt::Fenster { flaeche: Some(neu), einrichtung: e, ansicht_format: format };
        (self.breite, self.hoehe) = (breite.max(1), hoehe.max(1));
        (self.mehrfach, self.tiefe) = Glut::mehrfach_ziele(&self.device, self.breite, self.hoehe, format, self.msaa);
        Ok(())
    }

    fn pipelines(&mut self, format: wgpu::TextureFormat, proben: u32) -> usize {
        if let Some(i) = self.pipelines.iter().position(|p| p.format == format && p.proben == proben) {
            return i;
        }
        let dev = self.device.clone();
        let (pl_haupt, pl_nach, pl_wasser) = (self.pl_haupt.clone(), self.pl_nach.clone(), self.pl_wasser.clone());
        let (mod_flach, mod_himmel, mod_licht, mod_funken, mod_nach, mod_wasser) = (self.mod_flach.clone(), self.mod_himmel.clone(), self.mod_licht.clone(), self.mod_funken.clone(), self.mod_nach.clone(), self.mod_wasser.clone());
        let ms = wgpu::MultisampleState { count: proben, ..Default::default() };
        let tiefe = move |schreiben: bool, vergleich: wgpu::CompareFunction| {
            Some(wgpu::DepthStencilState { format: TIEFE, depth_write_enabled: Some(schreiben), depth_compare: Some(vergleich), stencil: Default::default(), bias: Default::default() })
        };
        let ziel = |blend: wgpu::BlendState| [Some(wgpu::ColorTargetState { format, blend: Some(blend), write_mask: wgpu::ColorWrites::ALL })];
        let z_misch = ziel(MISCHEN);
        let z_ersetz = ziel(ERSETZEN);
        let flach_layout = [Some(wgpu::VertexBufferLayout { array_stride: INST2D_BYTES as u64, step_mode: wgpu::VertexStepMode::Instance, attributes: &INST2D_ATTR })];
        let flach = { let dev = dev.clone(); let pl_haupt = pl_haupt.clone(); let mod_flach = mod_flach.clone(); let flach_layout = flach_layout.clone(); let z_misch = z_misch.clone(); faul(move || dev.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("herd flach"),
            layout: Some(&pl_haupt),
            vertex: wgpu::VertexState { module: &mod_flach, entry_point: Some("vs_flach"), compilation_options: Default::default(), buffers: &flach_layout },
            primitive: Default::default(),
            depth_stencil: tiefe(false, wgpu::CompareFunction::Always),
            multisample: ms,
            fragment: Some(wgpu::FragmentState { module: &mod_flach, entry_point: Some("fs_flach"), compilation_options: Default::default(), targets: &z_misch }),
            multiview_mask: None,
            cache: None,
        })) };
        let flach_zusatz = { let dev = dev.clone(); let pl_haupt = pl_haupt.clone(); let mod_flach = mod_flach.clone(); let flach_layout = flach_layout.clone(); let z_misch = z_misch.clone(); faul(move || dev.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("herd flach zusatz"),
            layout: Some(&pl_haupt),
            vertex: wgpu::VertexState { module: &mod_flach, entry_point: Some("vs_flach_zusatz"), compilation_options: Default::default(), buffers: &[flach_layout[0].clone(), Some(wgpu::VertexBufferLayout { array_stride: ZUSATZ2D_BYTES as u64, step_mode: wgpu::VertexStepMode::Instance, attributes: &ZUSATZ2D_ATTR })] },
            primitive: Default::default(),
            depth_stencil: tiefe(false, wgpu::CompareFunction::Always),
            multisample: ms,
            fragment: Some(wgpu::FragmentState { module: &mod_flach, entry_point: Some("fs_flach_zusatz"), compilation_options: Default::default(), targets: &z_misch }),
            multiview_mask: None,
            cache: None,
        })) };
        let himmel = { let dev = dev.clone(); let pl_haupt = pl_haupt.clone(); let mod_himmel = mod_himmel.clone(); let z_ersetz = z_ersetz.clone(); faul(move || dev.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("herd himmel"),
            layout: Some(&pl_haupt),
            vertex: wgpu::VertexState { module: &mod_himmel, entry_point: Some("vs_himmel"), compilation_options: Default::default(), buffers: &[] },
            primitive: Default::default(),
            depth_stencil: tiefe(false, wgpu::CompareFunction::Always),
            multisample: ms,
            fragment: Some(wgpu::FragmentState { module: &mod_himmel, entry_point: Some("fs_himmel"), compilation_options: Default::default(), targets: &z_ersetz }),
            multiview_mask: None,
            cache: None,
        })) };
        let zelt = { let dev = dev.clone(); let pl_haupt = pl_haupt.clone(); let mod_himmel = mod_himmel.clone(); let z_ersetz = z_ersetz.clone(); faul(move || dev.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("herd himmelszelt"),
            layout: Some(&pl_haupt),
            vertex: wgpu::VertexState { module: &mod_himmel, entry_point: Some("vs_himmel"), compilation_options: Default::default(), buffers: &[] },
            primitive: Default::default(),
            depth_stencil: tiefe(false, wgpu::CompareFunction::Always),
            multisample: ms,
            fragment: Some(wgpu::FragmentState { module: &mod_himmel, entry_point: Some("fs_zelt"), compilation_options: Default::default(), targets: &z_ersetz }),
            multiview_mask: None,
            cache: None,
        })) };
        // mit Tiefen-Vorlauf steht die eigene Tiefe schon im Ziel
        let fest_vergleich = if self.opt.sparsam { wgpu::CompareFunction::LessEqual } else { wgpu::CompareFunction::Less };
        let licht1 = |name: &str, fs: &'static str, cull: Option<wgpu::Face>, schreiben: bool, ziele: &[Option<wgpu::ColorTargetState>], haut: bool| {
            let (name, layouts, layouts_haut) = (name.to_string(), licht_layouts(), licht_haut_layouts());
            let dev = dev.clone(); let pl_haupt = pl_haupt.clone(); let mod_licht = mod_licht.clone(); let ziele = ziele.to_vec();
            faul(move || dev.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(&name),
                layout: Some(&pl_haupt),
                vertex: wgpu::VertexState {
                    module: &mod_licht,
                    entry_point: Some(match (fs.starts_with("fs_flach"), haut) {
                        (false, false) => "vs_licht",
                        (false, true) => "vs_haut",
                        (true, false) => "vs_flach",
                        (true, true) => "vs_flach_haut",
                    }),
                    compilation_options: Default::default(),
                    buffers: if haut { &layouts_haut } else { &layouts },
                },
                primitive: wgpu::PrimitiveState { cull_mode: cull, front_face: wgpu::FrontFace::Ccw, ..Default::default() },
                depth_stencil: tiefe(schreiben, if schreiben { fest_vergleich } else { wgpu::CompareFunction::Less }),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &mod_licht, entry_point: Some(fs), compilation_options: Default::default(), targets: &ziele }),
                multiview_mask: None,
                cache: None,
            }))
        };
        let licht = |name: &str, cull: Option<wgpu::Face>, schreiben: bool, ziele: &[Option<wgpu::ColorTargetState>]| {
            // Reihenfolge wie `weg`
            let je = |fs: &'static str, haut: bool| licht1(&format!("{name}{}{}", if fs == "fs_licht" { "" } else { " flach" }, if haut { " haut" } else { "" }), fs, cull, schreiben, ziele, haut);
            [je("fs_licht", false), je("fs_licht", true), je("fs_flach", false), je("fs_flach", true), je("fs_flach_farbe", false), je("fs_flach_farbe", true)]
        };
        let fest = licht("herd fest", None, true, &z_ersetz);
        let fest_ohne_hinten = licht("herd fest einseitig", Some(wgpu::Face::Back), true, &z_ersetz);
        let fest_ohne_vorn = licht("herd fest einseitig gedreht", Some(wgpu::Face::Front), true, &z_ersetz);
        let durch_hinten = licht("herd durch hinten", Some(wgpu::Face::Front), false, &z_misch);
        let durch_vorn = licht("herd durch vorn", Some(wgpu::Face::Back), false, &z_misch);
        let z_nichts = [Some(wgpu::ColorTargetState { format, blend: None, write_mask: wgpu::ColorWrites::empty() })];
        let vorab = self.opt.sparsam.then(|| [None, Some(wgpu::Face::Back), Some(wgpu::Face::Front)].map(|cull| licht1("herd tiefe vorab", "fs_vorab", cull, true, &z_nichts, false)));
        let z_addier = ziel(ADDIEREN);
        let funken_layout = [
            Some(wgpu::VertexBufferLayout { array_stride: TEILCHEN3D_BYTES as u64, step_mode: wgpu::VertexStepMode::Instance, attributes: &TEILCHEN3D_ATTR }),
            Some(wgpu::VertexBufferLayout { array_stride: ZUSATZ_TEILCHEN_BYTES as u64, step_mode: wgpu::VertexStepMode::Instance, attributes: &ZUSATZ_TEILCHEN_ATTR }),
        ];
        let funken = |name: &'static str, fs: &'static str, ziele: &[Option<wgpu::ColorTargetState>]| {
            let dev = dev.clone(); let pl_haupt = pl_haupt.clone(); let mod_funken = mod_funken.clone(); let funken_layout = funken_layout.clone(); let ziele = ziele.to_vec();
            faul(move || dev.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(name),
                layout: Some(&pl_haupt),
                vertex: wgpu::VertexState { module: &mod_funken, entry_point: Some("vs_funke"), compilation_options: Default::default(), buffers: &funken_layout },
                primitive: wgpu::PrimitiveState { cull_mode: None, ..Default::default() },
                depth_stencil: tiefe(false, wgpu::CompareFunction::Less),
                multisample: ms,
                fragment: Some(wgpu::FragmentState { module: &mod_funken, entry_point: Some(fs), compilation_options: Default::default(), targets: &ziele }),
                multiview_mask: None,
                cache: None,
            }))
        };
        let funken_leuchtend = funken("herd funken leuchtend", "fs_leuchtend", &z_addier);
        let funken_deckend = funken("herd funken deckend", "fs_deckend", &z_misch);
        let z_voll = [Some(wgpu::ColorTargetState { format, blend: None, write_mask: wgpu::ColorWrites::ALL })];
        let voll = |name: &'static str, fs: &'static str| { let dev = dev.clone(); let pl_nach = pl_nach.clone(); let mod_nach = mod_nach.clone(); let z_voll = z_voll.clone(); faul(move || dev.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some(name),
            layout: Some(&pl_nach),
            vertex: wgpu::VertexState { module: &mod_nach, entry_point: Some("vs_voll"), compilation_options: Default::default(), buffers: &[] },
            primitive: Default::default(),
            depth_stencil: tiefe(false, wgpu::CompareFunction::Always),
            multisample: ms,
            fragment: Some(wgpu::FragmentState { module: &mod_nach, entry_point: Some(fs), compilation_options: Default::default(), targets: &z_voll }),
            multiview_mask: None,
            cache: None,
        })) };
        let abschluss = voll("herd abschluss", "fs_abschluss");
        let vergroessern = voll("herd vergrößern", "fs_vergroessern");
        let wasser = { let dev = dev.clone(); let pl_wasser = pl_wasser.clone(); let mod_wasser = mod_wasser.clone(); let z_ersetz = z_ersetz.clone(); faul(move || dev.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("herd wasser"),
            layout: Some(&pl_wasser),
            vertex: wgpu::VertexState { module: &mod_wasser, entry_point: Some("vs_wasser"), compilation_options: Default::default(), buffers: &[] },
            primitive: wgpu::PrimitiveState { cull_mode: None, ..Default::default() },
            depth_stencil: tiefe(true, wgpu::CompareFunction::Less),
            multisample: ms,
            fragment: Some(wgpu::FragmentState { module: &mod_wasser, entry_point: Some("fs_wasser"), compilation_options: Default::default(), targets: &z_ersetz }),
            multiview_mask: None,
            cache: None,
        })) };
        if !self.opt.sparsam {
            for p in [&flach, &flach_zusatz, &himmel, &zelt, &funken_leuchtend, &funken_deckend, &abschluss, &wasser].into_iter().chain([&fest, &fest_ohne_hinten, &fest_ohne_vorn, &durch_hinten, &durch_vorn].into_iter().flat_map(|w| &w[..2])) {
                std::cell::LazyCell::force(p);
            }
        }
        self.pipelines.push(Pipelines { format, proben, abschluss, vergroessern, flach, flach_zusatz, himmel, fest, fest_ohne_hinten, fest_ohne_vorn, vorab, durch_hinten, durch_vorn, funken_leuchtend, funken_deckend, zelt, wasser });
        self.pipelines.len() - 1
    }

    /// Nachbild (Stimmung): Pipelines einmal, Ziele für die aktuelle Zielgröße (neu bei Größenänderung).
    fn nachbild_bereit(&mut self) {
        self.nach_pipelines_bereit();
        let (b, h) = self.groesse3d();
        if matches!(&self.nach, Some(n) if n.breite == b && n.hoehe == h && (n.tiefe.is_some() || (b, h) == (self.breite, self.hoehe))) {
            return;
        }
        self.nachbild_ziele();
    }

    /// Bloom-Pipelines (HDR-Format, einfach abgetastet) einmal anlegen.
    fn nach_pipelines_bereit(&mut self) {
        let dev = &self.device;
        if self.nach_pipes.is_none() {
            let p = |name: &str, fs: &str, blend: Option<wgpu::BlendState>| {
                dev.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                    label: Some(name),
                    layout: Some(&self.pl_nach),
                    vertex: wgpu::VertexState { module: &self.mod_nach, entry_point: Some("vs_voll"), compilation_options: Default::default(), buffers: &[] },
                    primitive: Default::default(),
                    depth_stencil: None,
                    multisample: Default::default(),
                    fragment: Some(wgpu::FragmentState {
                        module: &self.mod_nach,
                        entry_point: Some(fs),
                        compilation_options: Default::default(),
                        targets: &[Some(wgpu::ColorTargetState { format: self.hdr_format, blend, write_mask: wgpu::ColorWrites::ALL })],
                    }),
                    multiview_mask: None,
                    cache: None,
                })
            };
            let plus = wgpu::BlendState {
                color: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::One, dst_factor: wgpu::BlendFactor::One, operation: wgpu::BlendOperation::Add },
                alpha: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::Zero, dst_factor: wgpu::BlendFactor::One, operation: wgpu::BlendOperation::Add },
            };
            self.nach_pipes = Some(NachPipelines { vorfilter: p("herd bloom vorfilter", "fs_vorfilter", None), ab: p("herd bloom ab", "fs_ab", None), auf: p("herd bloom auf", "fs_auf", Some(plus)) });
        }
    }

    /// Ziele für die kleinere 3D-Szene ohne Stimmung (neu bei Größenwechsel).
    fn kleinbild_bereit(&mut self, format: wgpu::TextureFormat) {
        let (b, h) = self.groesse3d();
        if matches!(&self.klein, Some(k) if (k.breite, k.hoehe, k.format) == (b, h, format)) {
            return;
        }
        let dev = &self.device;
        let farbe = dev
            .create_texture(&wgpu::TextureDescriptor {
                label: Some("herd klein"),
                size: wgpu::Extent3d { width: b, height: h, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
                texture_binding_view_dimension: None,
            })
            .create_view(&Default::default());
        let tiefe = Glut::tiefen_textur(dev, "herd klein tiefe", b, h, 1);
        let bg = self.nach_gruppe(&farbe, &farbe);
        self.klein = Some(Kleinbild { breite: b, hoehe: h, format, farbe, tiefe, bg });
    }

    /// Bindegruppe eines Nachbild-Schritts: Quelle und zweite Textur (Bloom-Stufe 0 im Abschluss).
    fn nach_gruppe(&self, quelle: &wgpu::TextureView, zweite: &wgpu::TextureView) -> wgpu::BindGroup {
        self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("herd nachbild"),
            layout: &self.lay_nach,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(quelle) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(&self.s_linear) },
                wgpu::BindGroupEntry { binding: 2, resource: self.stimmung.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(zweite) },
            ],
        })
    }

    /// HDR-Ziele und Bloom-Stufen für die aktuelle Zielgröße.
    fn nachbild_ziele(&mut self) {
        let dev = &self.device;
        let (b, h) = self.groesse3d();
        let textur = |name: &str, b: u32, h: u32, proben: u32| {
            dev.create_texture(&wgpu::TextureDescriptor {
                label: Some(name),
                size: wgpu::Extent3d { width: b.max(1), height: h.max(1), depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: proben,
                dimension: wgpu::TextureDimension::D2,
                format: self.hdr_format,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | if proben == 1 { wgpu::TextureUsages::TEXTURE_BINDING } else { wgpu::TextureUsages::empty() },
                view_formats: &[],
                texture_binding_view_dimension: None,
            })
            .create_view(&Default::default())
        };
        let mehrfach = (self.hdr_msaa > 1).then(|| textur("herd hdr msaa", b, h, self.hdr_msaa));
        // das aufgelöste HDR-Bild ist auch Kopierquelle (Farbstufe 0 der Bildraum-Spiegelung, H-K24)
        let hdr_textur = dev.create_texture(&wgpu::TextureDescriptor {
            label: Some("herd hdr"),
            size: wgpu::Extent3d { width: b.max(1), height: h.max(1), depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: self.hdr_format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let hdr = hdr_textur.create_view(&Default::default());
        let tiefe = (self.hdr_msaa != self.msaa || (b, h) != (self.breite, self.hoehe)).then(|| Glut::tiefen_textur(dev, "herd hdr tiefe", b, h, self.hdr_msaa));
        let stufen: Vec<wgpu::TextureView> = (0..BLOOM_STUFEN).map(|i| textur("herd bloom", (b >> (i + 1)).max(1), (h >> (i + 1)).max(1), 1)).collect();
        let gruppe = |quelle: &wgpu::TextureView, zweite: &wgpu::TextureView| self.nach_gruppe(quelle, zweite);
        let mut bg = vec![gruppe(&hdr, &hdr)];
        for i in 1..BLOOM_STUFEN {
            bg.push(gruppe(&stufen[i - 1], &hdr));
        }
        for i in (0..BLOOM_STUFEN - 1).rev() {
            bg.push(gruppe(&stufen[i + 1], &hdr));
        }
        bg.push(gruppe(&hdr, &stufen[0]));
        self.nach = Some(Nachbild { breite: b, hoehe: h, mehrfach, hdr, hdr_textur, tiefe, stufen, bg });
    }

    // ------------------------------------------------------------------------------------------ Ressourcen-Deltas

    fn atlas_schichten(&mut self, n: u32) {
        if n <= self.atlas.2 {
            return;
        }
        let (t, v) = Glut::atlas_textur(&self.device, ATLAS_SEITE, n.max(self.atlas_min));
        if self.atlas.2 > 0 {
            let mut enc = self.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("herd atlas kopie") });
            enc.copy_texture_to_texture(
                wgpu::TexelCopyTextureInfo { texture: &self.atlas.0, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                wgpu::TexelCopyTextureInfo { texture: &t, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                wgpu::Extent3d { width: ATLAS_SEITE, height: ATLAS_SEITE, depth_or_array_layers: self.atlas.2 },
            );
            self.queue.submit([enc.finish()]);
        }
        self.atlas = (t, v, n);
        self.bg_haupt = None;
        self.bg_schatten = None;
    }

    /// Klasse `k` auf mindestens `n` Schichten bringen (neues Array, belegte Schichten aller Stufen kopieren).
    fn klasse_wachse(&mut self, k: usize, n: u32) {
        let alt = &self.eigen.klassen[k];
        if alt.echt && n <= alt.schichten {
            return;
        }
        self.klasse_neu(k, n);
    }

    /// Klasse `k` mit `n` Schichten neu anlegen (`n` ≥ belegt; 0 = Platzhalter) und die belegten kopieren; das alte Array wird frei.
    fn klasse_neu(&mut self, k: usize, n: u32) {
        let alt = &self.eigen.klassen[k];
        let mut neu = Glut::klasse_textur(&self.device, k, n.max(self.atlas_min), n > 0);
        if alt.echt && alt.belegt > 0 {
            let mut enc = self.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("herd eigen kopie") });
            let kante = klasse_kante(k);
            for stufe in 0..32 - kante.leading_zeros() {
                let s = (kante >> stufe).max(1);
                enc.copy_texture_to_texture(
                    wgpu::TexelCopyTextureInfo { texture: &alt.textur, mip_level: stufe, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                    wgpu::TexelCopyTextureInfo { texture: &neu.textur, mip_level: stufe, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                    wgpu::Extent3d { width: s, height: s, depth_or_array_layers: alt.belegt },
                );
            }
            self.queue.submit([enc.finish()]);
        }
        neu.belegt = alt.belegt;
        neu.frei = alt.frei.clone();
        std::mem::replace(&mut self.eigen.klassen[k], neu).textur.destroy();
        self.bg_haupt = None;
        self.bg_schatten = None;
    }

    /// Vorlauf für die TEXTUR-Abschnitte eines Pakets: je Klasse einmal auf die nötige Schichtenzahl wachsen
    /// (statt je Bild neu anzulegen und zu kopieren).
    fn texturen_vorbereiten(&mut self, leser: &Leser<'_>) {
        let mut neu = [0u32; KLASSEN];
        let mut gesehen = std::collections::HashSet::new();
        for (art, d) in leser.abschnitte() {
            let Some((id, _, _, b, h)) = matches!(art, abschnitt::TEXTUR | abschnitt::TEXTUR_STUECK).then(|| textur_kopf(d)).flatten() else { continue };
            if self.eigen.karte.contains_key(&id) || !gesehen.insert(id) {
                continue;
            }
            if let Some(k) = klasse_fuer(b, h) {
                neu[k] += 1;
            }
        }
        let grenze = self.device.limits().max_texture_array_layers.min(MAX_SCHICHTEN_3D);
        for (k, &n) in neu.iter().enumerate() {
            if n > 0 {
                let kl = &self.eigen.klassen[k];
                let ziel = (kl.belegt + n.saturating_sub(kl.frei.len() as u32)).min(grenze);
                self.klasse_wachse(k, ziel);
            }
        }
    }

    /// ENTLADEN (K-219): Netze und eigene Texturen freigeben. Schichten am Ende einer Klasse verkleinern ihr Array, die übrigen
    /// nimmt das nächste Bild.
    fn entladen(&mut self, d: &[u8]) {
        let mut klassen = [false; KLASSEN];
        for q in d.chunks_exact(4) {
            let id = u32_at(q, 0);
            if let Some(n) = self.netze.get_mut(id as usize) {
                *n = None;
            }
            if let Some((k, s, _)) = self.eigen.karte.remove(&id) {
                self.eigen.nutz -= self.eigen.bytes.remove(&id).unwrap_or(0);
                self.eigen.klassen[k as usize].frei.push(s);
                klassen[k as usize] = true;
            }
        }
        for k in (0..KLASSEN).filter(|&k| klassen[k]) {
            let kl = &mut self.eigen.klassen[k];
            while let Some(i) = kl.belegt.checked_sub(1).and_then(|letzte| kl.frei.iter().position(|&s| s == letzte)) {
                kl.frei.swap_remove(i);
                kl.belegt -= 1;
            }
            let n = kl.belegt;
            if n == 0 || n.max(self.atlas_min) < kl.schichten {
                self.klasse_neu(k, n);
            }
        }
    }

    /// Zahl der geladenen eigenen Texturen (Statuszeile auf Handys: 0 = es kamen keine an).
    pub fn texturen(&self) -> usize {
        self.eigen.karte.len()
    }

    /// TEXTUR: Stufen in die nächste freie Schicht der Klasse laden – **vormultipliziert** (bilineare Mischung an
    /// durchsichtigen Rändern ohne dunkle Säume; der Shader teilt nach dem Abtasten wieder durch Alpha).
    fn textur(&mut self, d: &[u8]) -> Result<u64, Fehler> {
        let kurz = || Fehler::Paket("Abschnitt TEXTUR zu kurz".into());
        let (id, format, stufen, b, h) = textur_kopf(d).ok_or_else(kurz)?;
        if format != 0 {
            return Err(Fehler::Paket(format!("TEXTUR: Pixelformat {} unbekannt", format)));
        }
        if self.eigen.karte.contains_key(&id) || b == 0 || h == 0 {
            return Ok(0); // Ressourcen sind unveränderlich (paket_voll schickt sie erneut)
        }
        let Some((k, schicht)) = self.schicht_nehmen(b, h) else { return Ok(0) };
        let mut p = 10usize;
        let (mut w, mut hh) = (b, h);
        let mut px = Vec::new();
        let mut summe = 0u64;
        let wdh = wiederholt(b, h);
        for stufe in 0..stufen as u32 {
            let n = u32_at(d.get(p..p + 4).ok_or_else(kurz)?, 0) as usize;
            let roh = d.get(p + 4..p + 4 + n).ok_or_else(kurz)?;
            if n != (w * hh * 4) as usize {
                return Err(Fehler::Paket(format!("TEXTUR: Stufe {} hat {} Bytes", stufe, n)));
            }
            vormultipliziert(&mut px, roh);
            if wdh == 0 {
                self.schicht_schreiben(k, schicht, stufe, 0, &px, w, hh);
            } else {
                // die letzte Stufe (1 × 1) füllt auch die kleineren Mip-Ebenen der Schicht
                let ende = if stufe + 1 == stufen as u32 { KLASSE0.trailing_zeros() } else { stufe };
                for ebene in stufe..=ende {
                    let kante = KLASSE0 >> ebene;
                    self.schicht_schreiben(k, schicht, ebene, 0, &auslegen(&px, w, hh, kante), kante, kante);
                }
            }
            summe += n as u64;
            p += 4 + n;
            w = (w / 2).max(1);
            hh = (hh / 2).max(1);
        }
        self.eigen.karte.insert(id, (k as u32, schicht, wdh));
        self.eigen.bytes.insert(id, summe);
        self.eigen.nutz += summe;
        Ok(summe)
    }

    /// Eine Schicht für ein neues Bild `b × h`; `None` = zu groß oder Grenze der Schichten erreicht: Das Bild bleibt unbekannt
    /// (2D unsichtbar, 3D ohne Textur)
    fn schicht_nehmen(&mut self, b: u32, h: u32) -> Option<(usize, u32)> {
        let k = klasse_fuer(b, h)?;
        let kl = &mut self.eigen.klassen[k];
        if !kl.echt || (kl.frei.is_empty() && kl.belegt >= kl.schichten) {
            return None;
        }
        let schicht = kl.frei.pop().unwrap_or_else(|| {
            kl.belegt += 1;
            kl.belegt - 1
        });
        Some((k, schicht))
    }

    /// TEXTUR_STUECK (K-223): Zeilen einer Stufe; das erste Stück legt die Schicht an.
    fn textur_stueck(&mut self, d: &[u8]) -> Result<u64, Fehler> {
        let kurz = || Fehler::Paket("Abschnitt TEXTUR_STUECK zu kurz".into());
        let (id, format, stufen, b, h) = textur_kopf(d).ok_or_else(kurz)?;
        let k = d.get(10..16).ok_or_else(kurz)?;
        let (stufe, zeile, zeilen) = (u16_at(k, 0), u16_at(k, 2), u16_at(k, 4));
        if format != 0 {
            return Err(Fehler::Paket(format!("TEXTUR_STUECK: Pixelformat {} unbekannt", format)));
        }
        let (w, hh) = ((b >> stufe.min(31)).max(1), (h >> stufe.min(31)).max(1));
        let roh = d.get(16..16 + (w * zeilen * 4) as usize).ok_or_else(kurz)?;
        if stufe >= stufen as u32 || zeile + zeilen > hh {
            return Err(Fehler::Paket(format!("TEXTUR_STUECK: Stufe {}, Zeilen {} + {}", stufe, zeile, zeilen)));
        }
        if !self.eigen.karte.contains_key(&id) {
            if (stufe, zeile) != (0, 0) {
                return Ok(0); // Anfang fehlt: Das Bild bleibt unbekannt
            }
            let Some((k, s)) = self.schicht_nehmen(b, h) else { return Ok(0) };
            self.eigen.karte.insert(id, (k as u32, s, 0));
        }
        let (k, schicht, _) = self.eigen.karte[&id];
        let mut px = Vec::new();
        vormultipliziert(&mut px, roh);
        self.schicht_schreiben(k as usize, schicht, stufe, zeile, &px, w, zeilen);
        *self.eigen.bytes.entry(id).or_insert(0) += roh.len() as u64;
        self.eigen.nutz += roh.len() as u64;
        Ok(roh.len() as u64)
    }

    /// Pixel (`w` × `h` RGBA8) ab Zeile `y` in die Mip-Ebene `ebene` einer Schicht der Klasse `k` schreiben.
    fn schicht_schreiben(&self, k: usize, schicht: u32, ebene: u32, y: u32, px: &[u8], w: u32, h: u32) {
        self.queue.write_texture(
            wgpu::TexelCopyTextureInfo { texture: &self.eigen.klassen[k].textur, mip_level: ebene, origin: wgpu::Origin3d { x: 0, y, z: schicht }, aspect: wgpu::TextureAspect::All },
            px,
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(w * 4), rows_per_image: Some(h) },
            wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
        );
    }

    /// Kennwort einer 3D-Instanz (INST3D.textur, Relief, Karten, Himmelsseiten; Bit 17 = eigene Textur) auf die Glut-Kennung
    /// `Klasse << 13 | Schicht` umschreiben, die Wiederholungen in die Bits 18–23; unbekannt → Klasse 7. Andere Bits bleiben.
    fn kennwort3d(&self, t: u32) -> u32 {
        if t & 1 << 17 == 0 {
            return t;
        }
        match self.eigen.karte.get(&(t & 0xFFFF)) {
            Some(&(k, s, wdh)) => (t & !0x00FC_FFFF) | wdh | k << 13 | s,
            None => (t & !0x00FC_FFFF) | KLASSE_UNBEKANNT << 13,
        }
    }

    /// Art und Seite einer 2D-Instanz (INST2D Wort 11, ZUSATZ2D Wort 0) mit eigener Textur auf `6 | (klasse << 21 | schicht) << 8`
    /// umschreiben; andere Arten bleiben.
    fn kennwort2d(&self, w: u32) -> u32 {
        if w & 255 != flach_art::TEXTURBILD {
            return w;
        }
        let kennung = match self.eigen.karte.get(&(w >> 8)) {
            Some(&(k, s, _)) => k << 21 | s,
            None => KLASSE_UNBEKANNT << 21,
        };
        flach_art::TEXTURBILD | kennung << 8
    }

    /// Instanzen mit eigener Textur auf die Glut-interne Kennung umschreiben (das Paket selbst bleibt unverändert):
    /// INST2D `art 6 | id << 8` → `6 | (klasse << 21 | schicht) << 8`, INST3D wie [`Glut::kennwort3d`].
    /// Ohne geladene Texturen `None` (Bytes gehen unverändert hoch).
    fn umschreiben(&self, inst2d: &[u8], inst3d: &[u8]) -> (Option<Vec<u8>>, Option<Vec<u8>>) {
        if self.eigen.karte.is_empty() {
            return (None, None);
        }
        let mut a = inst2d.to_vec();
        for q in a.chunks_exact_mut(INST2D_BYTES) {
            let w = self.kennwort2d(u32_at(q, 44));
            q[44..48].copy_from_slice(&w.to_le_bytes());
        }
        let mut b = inst3d.to_vec();
        for q in b.chunks_exact_mut(INST3D_BYTES) {
            let t = self.kennwort3d(u32_at(q, 68));
            q[68..72].copy_from_slice(&t.to_le_bytes());
        }
        (Some(a), Some(b))
    }

    /// KARTEN3D (H-K26): die drei Karten-Kennwörter (Wörter 0–2, Bit 17 = eigene Textur) wie das Relief auf `Klasse << 13 |
    /// Schicht` umschreiben (unbekannt → Klasse 7 = ohne diese Karte); Bits 16, 17 und 24–31 (Stärke, Merkmale) bleiben.
    fn karten_umschreiben(&self, d: &[u8]) -> Vec<u8> {
        let mut z = d.to_vec();
        for q in z.chunks_exact_mut(KARTEN3D_BYTES) {
            for o in [0, 4, 8] {
                let t = self.kennwort3d(u32_at(q, o));
                q[o..o + 4].copy_from_slice(&t.to_le_bytes());
            }
        }
        z
    }

    /// ZUSATZ3D: Relief-Kennwort (Byte 0 jeder Instanz, Bit 17 = eigene Textur) auf die Glut-Kennung `Klasse << 13 | Schicht`
    /// umschreiben (unbekannt → Klasse 7 = ohne Relief).
    fn zusatz_umschreiben(&self, d: &[u8]) -> Vec<u8> {
        let mut z = d.to_vec();
        for q in z.chunks_exact_mut(ZUSATZ3D_BYTES) {
            let t = self.kennwort3d(u32_at(q, 0));
            q[0..4].copy_from_slice(&t.to_le_bytes());
        }
        z
    }

    /// HIMMELSZELT: Kennwörter der Seiten (ab Byte 176, je `u32` wie INST3D.textur) mit eigener Textur (Bit 17) auf die
    /// Glut-Kennung `Klasse << 13 | Schicht` umschreiben (unbekannt → Klasse 7 = Seite bleibt prozedural).
    fn zelt_umschreiben(&self, d: &[u8]) -> Vec<u8> {
        let mut z = d.to_vec();
        for i in 0..6 {
            let o = 176 + i * 4;
            let t = self.kennwort3d(u32_at(&z, o));
            z[o..o + 4].copy_from_slice(&t.to_le_bytes());
        }
        z
    }

    /// Belegung der eigenen Texturen (Messung, PD3).
    pub fn textur_speicher(&self) -> TexturSpeicher {
        let vram = self.eigen.klassen.iter().enumerate().filter(|(_, k)| k.echt).map(|(i, k)| array_bytes(klasse_kante(i), k.schichten)).sum();
        TexturSpeicher { bilder: self.eigen.karte.len() as u32, nutz_bytes: self.eigen.nutz, vram_bytes: vram }
    }

    fn ressource(&mut self, art: u32, d: &[u8]) -> Result<u64, Fehler> {
        let kurz = || Fehler::Paket(format!("Abschnitt {} zu kurz", art));
        match art {
            abschnitt::SCHRIFT => {
                if d.len() < 12 {
                    return Err(kurz());
                }
                let (b, h) = (u16_at(d, 0), u16_at(d, 2));
                let px = d.get(12..12 + (b * h) as usize).ok_or_else(kurz)?;
                if b == 0 || h == 0 {
                    return Ok(0);
                }
                let (t, v) = Glut::schrift_textur(&self.device, b, h);
                self.queue.write_texture(
                    wgpu::TexelCopyTextureInfo { texture: &t, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                    px,
                    wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(b), rows_per_image: Some(h) },
                    wgpu::Extent3d { width: b, height: h, depth_or_array_layers: 1 },
                );
                self.schrift = (t, v, b, h);
                self.bg_haupt = None;
                Ok(px.len() as u64)
            }
            abschnitt::ATLAS_SEITE => {
                if d.len() < 8 {
                    return Err(kurz());
                }
                self.atlas_schichten(u32_at(d, 0) + 1);
                Ok(0)
            }
            abschnitt::ATLAS_STUECK => {
                if d.len() < 12 {
                    return Err(kurz());
                }
                let (seite, x, y, b, h) = (u32_at(d, 0), u16_at(d, 4), u16_at(d, 6), u16_at(d, 8), u16_at(d, 10));
                let px = d.get(12..12 + (b * h * 4) as usize).ok_or_else(kurz)?;
                if b == 0 || h == 0 || x + b > ATLAS_SEITE || y + h > ATLAS_SEITE {
                    return Ok(0);
                }
                self.atlas_schichten(seite + 1);
                self.queue.write_texture(
                    wgpu::TexelCopyTextureInfo { texture: &self.atlas.0, mip_level: 0, origin: wgpu::Origin3d { x, y, z: seite }, aspect: wgpu::TextureAspect::All },
                    px,
                    wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(b * 4), rows_per_image: Some(h) },
                    wgpu::Extent3d { width: b, height: h, depth_or_array_layers: 1 },
                );
                Ok(px.len() as u64)
            }
            abschnitt::NETZ => {
                if d.len() < 36 {
                    return Err(kurz());
                }
                let (id, ecken, indizes) = (u32_at(d, 0) as usize, u32_at(d, 4) as usize, u32_at(d, 8) as usize);
                let e = d.get(36..36 + ecken * ECKE_BYTES).ok_or_else(kurz)?;
                let i = d.get(36 + ecken * ECKE_BYTES..36 + ecken * ECKE_BYTES + indizes * 4).ok_or_else(kurz)?;
                if self.netze.len() <= id {
                    self.netze.resize_with(id + 1, || None);
                }
                self.netze[id] = if ecken == 0 || indizes == 0 {
                    None
                } else {
                    let ecken = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("herd netz ecken"), contents: e, usage: wgpu::BufferUsages::VERTEX });
                    let ib = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("herd netz indizes"), contents: i, usage: wgpu::BufferUsages::INDEX });
                    Some(Netz { ecken, indizes: ib, anzahl: indizes as u32, haut: None })
                };
                Ok((e.len() + i.len()) as u64)
            }
            abschnitt::TEXTUR => self.textur(d),
            abschnitt::TEXTUR_STUECK => self.textur_stueck(d),
            abschnitt::STREU => self.streu_ressource(d),
            abschnitt::HAUT => {
                if d.len() < 8 {
                    return Err(kurz());
                }
                let (id, ecken) = (u32_at(d, 0) as usize, u32_at(d, 4) as usize);
                let h = d.get(8..8 + ecken * HAUT_BYTES).ok_or_else(kurz)?;
                // nur zu einem bekannten Netz mit gleicher Eckenzahl (sonst bleibt es starr)
                if let Some(Some(n)) = self.netze.get_mut(id) {
                    if n.ecken.size() == (ecken * ECKE_BYTES) as u64 && ecken > 0 {
                        n.haut = Some(self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("herd netz haut"), contents: h, usage: wgpu::BufferUsages::VERTEX }));
                    }
                }
                Ok(h.len() as u64)
            }
            _ => Ok(0),
        }
    }

    fn bindegruppen(&mut self, schichten: u32) {
        // Shadow-Map erst anlegen, wenn ein Bild Schatten hat (16 MB je Schicht 2048²) – auch wenn frühere Bilder keine hatten;
        // wächst nur (Kaskaden, Atlas-Seiten der Punkt-/Spot-Kacheln, H-K18)
        let t = self.schatten_map.texture();
        if schichten > 0 && (t.width() != SCHATTEN_GROESSE || t.depth_or_array_layers() < schichten) {
            let alt = if t.width() == SCHATTEN_GROESSE { t.depth_or_array_layers() } else { 0 };
            let n = schichten.max(alt).max(self.atlas_min);
            (self.schatten_map, self.schatten_schichten) = Glut::schatten_textur(&self.device, SCHATTEN_GROESSE, n);
            self.bg_haupt = None;
        }
        if self.bg_haupt.is_none() {
            let haupt = self.haupt_gruppe(&self.szene, &self.lichter_kopf, self.spiegel.as_ref().map(|s| &s.farbe).unwrap_or(&self.platzhalter));
            let spiegel = self.haupt_gruppe(&self.szene_spiegel, &self.lichter_kopf_spiegel, &self.platzhalter);
            self.bg_haupt = Some(haupt);
            self.bg_spiegel = Some(spiegel);
        }
        if self.bg_schatten.is_none() {
            self.bg_schatten = Some(self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("herd schatten"),
                layout: &self.lay_schatten,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: self.szene.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::TextureView(&self.atlas.1) },
                    wgpu::BindGroupEntry { binding: 20, resource: wgpu::BindingResource::Buffer(wgpu::BufferBinding { buffer: &self.schatten_zug, offset: 0, size: wgpu::BufferSize::new(64) }) },
                    wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::TextureView(&self.eigen.klassen[0].ansicht) },
                    wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(&self.eigen.klassen[1].ansicht) },
                    wgpu::BindGroupEntry { binding: 9, resource: wgpu::BindingResource::TextureView(&self.eigen.klassen[2].ansicht) },
                    wgpu::BindGroupEntry { binding: 10, resource: wgpu::BindingResource::TextureView(&self.eigen.klassen[3].ansicht) },
                    wgpu::BindGroupEntry { binding: 11, resource: wgpu::BindingResource::TextureView(&self.eigen.klassen[4].ansicht) },
                    wgpu::BindGroupEntry { binding: 23, resource: wgpu::BindingResource::TextureView(&self.gelenke_t.1) },
                    wgpu::BindGroupEntry { binding: 24, resource: self.wind.as_entire_binding() },
                ],
            }));
        }
    }

    /// Haupt-Bindegruppe mit gegebener SZENE (echt oder gespiegelt), Lichter-Kopf (LICHTER bzw. LICHTER_SPIEGEL) und
    /// Spiegelbild (bzw. Platzhalter).
    fn haupt_gruppe(&self, szene: &wgpu::Buffer, lichter_kopf: &wgpu::Buffer, spiegelbild: &wgpu::TextureView) -> wgpu::BindGroup {
        {
            self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("herd haupt"),
                layout: &self.lay_haupt,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: szene.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 1, resource: self.ansicht.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&self.schatten_map) },
                    wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::Sampler(&self.s_vergleich) },
                    wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::TextureView(&self.atlas.1) },
                    wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&self.schrift.1) },
                    wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::Sampler(&self.s_linear) },
                    wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::TextureView(&self.eigen.klassen[0].ansicht) },
                    wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(&self.eigen.klassen[1].ansicht) },
                    wgpu::BindGroupEntry { binding: 9, resource: wgpu::BindingResource::TextureView(&self.eigen.klassen[2].ansicht) },
                    wgpu::BindGroupEntry { binding: 10, resource: wgpu::BindingResource::TextureView(&self.eigen.klassen[3].ansicht) },
                    wgpu::BindGroupEntry { binding: 11, resource: wgpu::BindingResource::TextureView(&self.eigen.klassen[4].ansicht) },
                    wgpu::BindGroupEntry { binding: 12, resource: wgpu::BindingResource::Sampler(&self.s_eigen) },
                    wgpu::BindGroupEntry { binding: 13, resource: self.zelt.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 14, resource: lichter_kopf.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 15, resource: wgpu::BindingResource::TextureView(&self.lichter_t.1) },
                    wgpu::BindGroupEntry { binding: 16, resource: wgpu::BindingResource::TextureView(&self.zellen_t.1) },
                    wgpu::BindGroupEntry { binding: 17, resource: self.stimmung.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 18, resource: self.schattenlichter.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 19, resource: wgpu::BindingResource::TextureView(spiegelbild) },
                    wgpu::BindGroupEntry { binding: 21, resource: wgpu::BindingResource::TextureView(self.bild.as_ref().map(|z| &z.ao).unwrap_or(&self.platzhalter)) },
                    wgpu::BindGroupEntry { binding: 22, resource: self.bildraum.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 23, resource: wgpu::BindingResource::TextureView(&self.gelenke_t.1) },
                    wgpu::BindGroupEntry { binding: 24, resource: self.wind.as_entire_binding() },
                ],
            })
        }
    }

    /// Spiegelziel in halber Zielgröße bzw. bei `voll` (H-K21) in voller (neu bei Größenänderung; die Bindegruppen werden dann
    /// neu gebaut).
    fn spiegel_bereit(&mut self, voll: bool) {
        let (b, h) = self.groesse3d();
        let (b, h) = if voll { (b, h) } else { ((b / 2).max(1), (h / 2).max(1)) };
        if matches!(&self.spiegel, Some(s) if s.breite == b && s.hoehe == h) {
            return;
        }
        let farbe = self
            .device
            .create_texture(&wgpu::TextureDescriptor {
                label: Some("herd spiegel"),
                size: wgpu::Extent3d { width: b, height: h, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: self.hdr_format,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
                texture_binding_view_dimension: None,
            })
            .create_view(&Default::default());
        let tiefe = Glut::tiefen_textur(&self.device, "herd spiegel tiefe", b, h, 1);
        self.spiegel = Some(SpiegelZiel { breite: b, hoehe: h, farbe, tiefe });
        self.bg_haupt = None;
    }

    // ------------------------------------------------------------------------------------------ Zeichnen

    /// Lädt die Ressourcen-Deltas und Instanzen eines Bildpakets hoch und zeichnet es (offscreen: in die Zieltextur,
    /// Fenster: zeichnet und zeigt an). Liefert die Zahlen des Bildes.
    pub fn bild(&mut self, paket: &[u8]) -> Result<Statistik, Fehler> {
        let leser = Leser::neu(paket).ok_or_else(|| Fehler::Paket("Kopf (Magie/Version)".into()))?;
        let (feld_b, feld_h) = leser.feld();
        let flags = leser.flags();
        let mut stat = Statistik::default();
        let mut inst2d: &[u8] = &[];
        let mut zusatz2d: &[u8] = &[];
        let mut inst3d: &[u8] = &[];
        let mut teilchen: &[u8] = &[];
        let mut zelt: Option<&[u8]> = None;
        let mut lichter_da = false;
        let mut lichter_d: Option<&[u8]> = None;
        let mut lichter_sp: Option<&[u8]> = None;
        let mut stimmung: Option<[u8; STIMMUNG_BYTES]> = None;
        let mut bildraum_d: Option<&[u8]> = None;
        let mut wasser_d: Option<&[u8]> = None;
        let mut zusatz: Option<&[u8]> = None;
        let mut karten: Option<&[u8]> = None;
        let mut teilchen_zus: Option<&[u8]> = None;
        let mut schatten_d: Option<&[u8]> = None;
        let mut gelenke_d: Option<&[u8]> = None;
        let mut wind_d: Option<&[u8]> = None;
        let mut n_leuchtend = 0u32;
        self.zuege.clear();
        self.streu_zuege.clear();
        let mut szene_da = false;
        let mut szene_d: &[u8] = &[];
        let mut klar = wgpu::Color::BLACK;
        for (_, d) in leser.abschnitte().filter(|a| a.0 == abschnitt::ENTLADEN) {
            self.entladen(d);
        }
        self.texturen_vorbereiten(&leser);
        for (art, d) in leser.abschnitte() {
            match art {
                abschnitt::SZENE => {
                    if d.len() != SZENE_BYTES {
                        return Err(Fehler::Paket(format!("SZENE hat {} Bytes", d.len())));
                    }
                    self.queue.write_buffer(&self.szene, 0, d);
                    szene_d = d;
                    // hintergrund (sRGB) bei Byte 272 – das Ziel speichert sRGB-kodierte Werte
                    let f = |i: usize| f32::from_le_bytes([d[i], d[i + 1], d[i + 2], d[i + 3]]) as f64;
                    klar = wgpu::Color { r: f(272), g: f(276), b: f(280), a: 1.0 };
                    stat.hochgeladen += d.len() as u64;
                    szene_da = true;
                }
                abschnitt::INST3D => inst3d = d,
                abschnitt::INST2D => inst2d = d,
                abschnitt::ZUSATZ2D => zusatz2d = d,
                abschnitt::TEILCHEN3D => {
                    if d.len() < 8 {
                        return Err(Fehler::Paket("TEILCHEN3D zu kurz".into()));
                    }
                    let (l, k) = (u32_at(d, 0), u32_at(d, 4));
                    let n = l as usize + k as usize;
                    teilchen = d.get(8..8 + n * TEILCHEN3D_BYTES).ok_or_else(|| Fehler::Paket("TEILCHEN3D zu kurz".into()))?;
                    n_leuchtend = l;
                }
                abschnitt::HIMMELSZELT => {
                    if d.len() != HIMMELSZELT_BYTES {
                        return Err(Fehler::Paket(format!("HIMMELSZELT hat {} Bytes", d.len())));
                    }
                    zelt = Some(d);
                }
                abschnitt::ZUSATZ3D => zusatz = Some(d),
                abschnitt::KARTEN3D => karten = Some(d),
                abschnitt::GELENKE => gelenke_d = Some(d),
                abschnitt::ZUSATZ_TEILCHEN => teilchen_zus = Some(d),
                abschnitt::SCHATTENLICHTER => {
                    if d.len() < SCHATTENLICHTER_KOPF_BYTES || d.len() > SCHATTENLICHTER_BYTES || (d.len() - SCHATTENLICHTER_KOPF_BYTES) % SCHATTEN_ANSICHT_BYTES != 0 {
                        return Err(Fehler::Paket(format!("SCHATTENLICHTER hat {} Bytes", d.len())));
                    }
                    schatten_d = Some(d);
                }
                abschnitt::STIMMUNG => {
                    if d.len() != STIMMUNG_BYTES {
                        return Err(Fehler::Paket(format!("STIMMUNG hat {} Bytes", d.len())));
                    }
                    // Sparstufe: Spiegelbild immer einfach (spiegelGuete = 0)
                    let mut b = [0u8; STIMMUNG_BYTES];
                    b.copy_from_slice(d);
                    if self.opt.sparsam {
                        b[76..80].fill(0);
                    }
                    stimmung = Some(b);
                }
                abschnitt::WASSER => {
                    let n = if d.len() >= 4 { u32_at(d, 0) as usize } else { usize::MAX };
                    if n == 0 || n > 8 || d.len() != WASSER_KOPF + n * WASSER_FLAECHE {
                        return Err(Fehler::Paket(format!("WASSER hat {} Bytes", d.len())));
                    }
                    wasser_d = Some(d);
                }
                abschnitt::BILDRAUM => {
                    if d.len() != BILDRAUM_KERN {
                        return Err(Fehler::Paket(format!("BILDRAUM hat {} Bytes", d.len())));
                    }
                    bildraum_d = Some(d);
                }
                abschnitt::LICHTER => lichter_d = Some(d),
                abschnitt::LICHTER_SPIEGEL => lichter_sp = Some(d).filter(|_| !self.opt.sparsam),
                abschnitt::ZUEGE3D => {
                    for z in d.chunks_exact(ZUG_BYTES) {
                        self.zuege.push([u32_at(z, 0), u32_at(z, 4), u32_at(z, 8), u32_at(z, 12)]);
                    }
                }
                abschnitt::WIND => {
                    if d.len() != WIND_BYTES {
                        return Err(Fehler::Paket(format!("WIND hat {} Bytes", d.len())));
                    }
                    wind_d = Some(d);
                }
                abschnitt::STREU3D => self.streu_laeufe(d)?,
                _ => stat.hochgeladen += self.ressource(art, d)?,
            }
        }
        if !szene_da {
            return Err(Fehler::Paket("SZENE fehlt".into()));
        }
        // Lichter (mit der Spiegel-Tabelle dahinter, H-K21); ohne Spiegel-Tabelle deren Kopf auf 0 (Spiegel: 8 aus SZENE)
        if let Some(d) = lichter_d {
            stat.hochgeladen += self.lichter(d, lichter_sp)?;
            lichter_da = true;
        }
        if (lichter_d.is_none() || lichter_sp.is_none()) && self.lichter_spiegel_an {
            self.queue.write_buffer(&self.lichter_kopf_spiegel, 0, &[0u8; LICHTER_KOPF_BYTES]);
            self.lichter_spiegel_an = false;
        }
        // ohne LICHTER: Kopf auf 0 (Anzahl 0 → der Shader rechnet die 8 Lichter aus SZENE wie v1)
        if !lichter_da && self.lichter_an {
            self.queue.write_buffer(&self.lichter_kopf, 0, &[0u8; LICHTER_KOPF_BYTES]);
            self.lichter_an = false;
        }
        // Stimmung: Block hochladen bzw. ohne Abschnitt auf 0 (Shader wieder sRGB-Ausgabe wie v1)
        let bloom = match &stimmung {
            Some(d) => {
                self.queue.write_buffer(&self.stimmung, 0, d);
                let ziel: Vec<u8> = [self.breite as f32, self.hoehe as f32, 0.0, 0.0].iter().flat_map(|f| f.to_le_bytes()).collect();
                self.queue.write_buffer(&self.stimmung, STIMMUNG_BYTES as u64, &ziel);
                self.stimmung_an = true;
                stat.hochgeladen += d.len() as u64;
                f32::from_le_bytes([d[4], d[5], d[6], d[7]])
            }
            None => {
                if self.stimmung_an {
                    self.queue.write_buffer(&self.stimmung, 0, &[0u8; STIMMUNG_BYTES]);
                    self.stimmung_an = false;
                }
                0.0
            }
        };
        // Schatten für Punkt-/Spotlichter und Kaskaden (H-K18): Block hochladen bzw. ohne Abschnitt auf 0 (v1)
        match schatten_d {
            Some(d) => {
                let mut b = d.to_vec();
                b.resize(SCHATTENLICHTER_BYTES, 0);
                self.queue.write_buffer(&self.schattenlichter, 0, &b);
                self.schattenlichter_an = true;
                stat.hochgeladen += d.len() as u64;
            }
            None => {
                if self.schattenlichter_an {
                    self.queue.write_buffer(&self.schattenlichter, 0, &[0u8; SCHATTENLICHTER_BYTES]);
                    self.schattenlichter_an = false;
                }
            }
        }
        // Schatten-Ansichten: (Schicht, Rechteck x y kante) je Ansicht des Abschnitts
        let ansichten: Vec<(u32, [f32; 3])> = schatten_d
            .map(|d| {
                let f = |i: usize| f32::from_le_bytes([d[i], d[i + 1], d[i + 2], d[i + 3]]);
                (0..(d.len() - SCHATTENLICHTER_KOPF_BYTES) / SCHATTEN_ANSICHT_BYTES)
                    .map(|a| {
                        let o = SCHATTENLICHTER_KOPF_BYTES + a * SCHATTEN_ANSICHT_BYTES + 64;
                        (f(o) as u32, [f(o + 4), f(o + 8), f(o + 12)])
                    })
                    .collect()
            })
            .unwrap_or_default();
        let n2 = (inst2d.len() / INST2D_BYTES) as u32;
        let n3 = (inst3d.len() / INST3D_BYTES) as u32;
        // Sparstufe: Ohne Schatten und Punktlichter sieht ein klassischer Belag ohne Glanz, Nässe und Karten genauso aus wie `flach` –
        // solche Züge nehmen den schlanken Weg von selbst (K-213)
        if self.opt.sparsam && f32_at(szene_d, 156) < 0.5 && f32_at(szene_d, 320) < 0.5 && lichter_d.is_none() {
            let matt = |i: usize| {
                let k = &inst3d[i * INST3D_BYTES..];
                let zu = zusatz.and_then(|d| d.get(i * ZUSATZ3D_BYTES..(i + 1) * ZUSATZ3D_BYTES)).map_or([0; 4], |d| [0, 4, 8, 12].map(|o| u32_at(d, o)));
                let ka = karten.and_then(|d| d.get(i * KARTEN3D_BYTES..(i + 1) * KARTEN3D_BYTES)).map_or([0; 4], |d| [0, 4, 8, 12].map(|o| u32_at(d, o)));
                // Glanz 0 · kein Relief, pbr, Nässe · keine Normal-, Stoff-, Leucht-Karte
                f32_at(k, 52) == 0.0 && zu[0] == 0 && zu[3] & 0xFF01 == 0 && (ka[0] | ka[1] | ka[2]) & 3 << 16 == 0
            };
            for z in self.zuege.iter_mut().filter(|z| matches!(z[0] & zug::ART, zug::FEST | zug::DURCH) && z[2] as u64 + z[3] as u64 <= n3 as u64) {
                if z[0] & zug::FLACH == 0 && (z[2]..z[2] + z[3]).all(|i| matt(i as usize)) {
                    z[0] |= zug::FLACH;
                }
            }
        }
        // Flache Züge ohne ein einziges Bild (INST3D Wort 17, Bit 16) und ohne Ausschnitt (KARTEN3D Wort 3, Bits 0–7)
        for z in self.zuege.iter_mut().filter(|z| z[0] & zug::FLACH != 0) {
            let i = z[2] as usize..z[2] as usize + z[3] as usize;
            let bild = inst3d.chunks_exact(INST3D_BYTES).skip(i.start).take(i.len()).any(|k| u32_at(k, 68) & 1 << 16 != 0);
            if !bild && !karten.is_some_and(|d| d.chunks_exact(KARTEN3D_BYTES).skip(i.start).take(i.len()).any(|k| k[12] != 0)) {
                z[0] |= OHNE_BILD;
            }
        }
        let (neu2d, neu3d) = self.umschreiben(inst2d, inst3d);
        self.inst2d.schreibe(&self.device, &self.queue, neu2d.as_deref().unwrap_or(inst2d));
        let mit_zusatz2d = n2 > 0 && zusatz2d.len() == n2 as usize * ZUSATZ2D_BYTES;
        if mit_zusatz2d {
            let mut z = zusatz2d.to_vec();
            for q in z.chunks_exact_mut(ZUSATZ2D_BYTES) {
                let w = self.kennwort2d(u32_at(q, 0));
                q[..4].copy_from_slice(&w.to_le_bytes());
            }
            self.zusatz2d.schreibe(&self.device, &self.queue, &z);
            stat.hochgeladen += z.len() as u64;
        }
        self.inst3d.schreibe(&self.device, &self.queue, neu3d.as_deref().unwrap_or(inst3d));
        // Material-Zusatz: mit Abschnitt (Relief-Kennwort wie INST3D.textur umgeschrieben), sonst Nullen in passender Größe
        let zus_bytes = n3 as usize * ZUSATZ3D_BYTES;
        match zusatz {
            Some(d) if d.len() == zus_bytes => {
                let z = self.zusatz_umschreiben(d);
                self.zusatz3d.schreibe(&self.device, &self.queue, &z);
                self.zusatz_null = 0;
                stat.hochgeladen += z.len() as u64;
            }
            _ => {
                if zus_bytes > self.zusatz_null {
                    self.zusatz3d.schreibe(&self.device, &self.queue, &vec![0u8; zus_bytes]);
                    self.zusatz_null = zus_bytes;
                }
            }
        }
        // Belag-Karten (H-K26): mit Abschnitt (Kennwörter umgeschrieben), sonst Nullen in passender Größe
        match karten {
            Some(d) if d.len() == zus_bytes => {
                let z = self.karten_umschreiben(d);
                self.karten3d.schreibe(&self.device, &self.queue, &z);
                self.karten_null = 0;
                stat.hochgeladen += z.len() as u64;
            }
            _ => {
                if zus_bytes > self.karten_null {
                    self.karten3d.schreibe(&self.device, &self.queue, &vec![0u8; zus_bytes]);
                    self.karten_null = zus_bytes;
                }
            }
        }
        // Wind (H-K27): Block hochladen bzw. ohne Abschnitt auf 0 (kein Ausschlag)
        match wind_d {
            Some(d) => {
                self.queue.write_buffer(&self.wind, 0, d);
                self.wind_an = true;
                stat.hochgeladen += d.len() as u64;
            }
            None => {
                if self.wind_an {
                    self.queue.write_buffer(&self.wind, 0, &[0u8; WIND_BYTES]);
                    self.wind_an = false;
                }
            }
        }
        // Gelenk-Palette (H-K23b): Zeilen zu je GELENKE_JE_ZEILE Gelenken (letzte aufgefüllt); ohne Abschnitt bleibt sie liegen
        // (nur Haut-Züge lesen sie)
        if let Some(d) = gelenke_d {
            stat.hochgeladen += self.gelenke(d)?;
        }
        let nt = (teilchen.len() / TEILCHEN3D_BYTES) as u32;
        self.teilchen.schreibe(&self.device, &self.queue, teilchen);
        // Zusatz je Teilchen (Strich, Licht): mit Abschnitt hochladen, sonst Nullen in passender Größe (wie ZUSATZ3D)
        let tz_bytes = nt as usize * ZUSATZ_TEILCHEN_BYTES;
        match teilchen_zus {
            Some(d) if d.len() == tz_bytes => {
                self.teilchen_zusatz.schreibe(&self.device, &self.queue, d);
                self.teilchen_null = 0;
                stat.hochgeladen += d.len() as u64;
            }
            _ => {
                if tz_bytes > self.teilchen_null {
                    self.teilchen_zusatz.schreibe(&self.device, &self.queue, &vec![0u8; tz_bytes]);
                    self.teilchen_null = tz_bytes;
                }
            }
        }
        stat.hochgeladen += (inst2d.len() + inst3d.len() + teilchen.len()) as u64;
        stat.instanzen_2d = n2;
        stat.instanzen_3d = n3 + self.streu_zuege.iter().map(|z| z.anzahl).sum::<u32>();
        if let Some(d) = zelt {
            let z = self.zelt_umschreiben(d);
            self.queue.write_buffer(&self.zelt, 0, &z);
            stat.hochgeladen += z.len() as u64;
        }

        // Spielfeld seitentreu einpassen
        let (zb, zh) = (self.breite as f32, self.hoehe as f32);
        let s = (zb / feld_b.max(1) as f32).min(zh / feld_h.max(1) as f32);
        let (mut vb, mut vh) = (feld_b as f32 * s, feld_h as f32 * s);
        // Sparstufe: das Canvas hat schon das Seitenverhältnis des Spielfelds – der Rundungsrest wird gefüllt
        // (ganze CSS-Pixel mal Pixeldichte: bis knapp 3 Pixel; sonst bliebe am Rand ein heller Streifen)
        if self.opt.sparsam && zb - vb < 4.0 && zh - vh < 4.0 {
            (vb, vh) = (zb, zh);
        }
        let (vx, vy) = ((zb - vb) * 0.5, (zh - vh) * 0.5);
        // dieselbe Einpassung in den 3D-Zielen des HDR-Wegs (`skala3d`; bei 1 genau die des Ziels)
        let (b3, h3) = self.groesse3d();
        let (zb3, zh3) = (b3 as f32, h3 as f32);
        let (kx, ky) = (zb3 / zb, zh3 / zh);
        let (vx3, vy3) = (vx * kx, vy * ky);
        // volle Breite/Höhe genau übernehmen: vb · kx kann knapp darunter liegen, und WebGL2 schnitte die letzte Spalte ab
        let (vb3, vh3) = if (b3, h3) == (self.breite, self.hoehe) {
            (vb, vh)
        } else {
            (if vb == zb { zb3 } else { (vb * kx).min(zb3 - vx3) }, if vh == zh { zh3 } else { (vh * ky).min(zh3 - vy3) })
        };
        let ansicht = [s, ATLAS_SEITE as f32, self.schrift.2 as f32, self.schrift.3 as f32];
        let ab: Vec<u8> = ansicht.iter().flat_map(|f| f.to_le_bytes()).collect();
        self.queue.write_buffer(&self.ansicht, 0, &ab);

        // Sparstufe: nur Sonnenschatten (licht_proj und Kaskaden), keine Lampenschatten (bis zu 48 Kacheln je Bild)
        let ansichten_an = match schatten_d {
            Some(d) if self.opt.sparsam => f32::from_le_bytes([d[4], d[5], d[6], d[7]]) as usize,
            _ => ansichten.len(),
        };
        // Schatten-Züge: (Zug, Schicht, Ansicht + 1 bzw. 0 = licht_proj); Schichten der Tiefentextur
        let schatten_zuege: Vec<(usize, u32, u32)> = if flags & flag::SCHATTEN != 0 {
            self.zuege
                .iter()
                .enumerate()
                .filter_map(|(i, z)| {
                    if z[0] & 0xFF == zug::SCHATTEN {
                        Some((i, 0, 0))
                    } else if z[0] & 0xFF == zug::ANSICHT {
                        let a = ((z[0] >> 8) & 0xFF) as usize;
                        ansichten.get(a).filter(|_| a < ansichten_an).map(|v| (i, v.0, a as u32 + 1))
                    } else {
                        None
                    }
                })
                .collect()
        } else {
            Vec::new()
        };
        // Streu-Schatten (H-K27): (Lauf, Schicht, Ansicht + 1 bzw. 0) je gesetztem Bit der Sonnen-Ansichten
        let mut streu_schatten: Vec<(usize, u32, u32)> = Vec::new();
        if flags & flag::SCHATTEN != 0 {
            for (i, z) in self.streu_zuege.iter().enumerate() {
                for b in 0..32u32 {
                    if z.schatten & 1 << b == 0 {
                        continue;
                    }
                    if b == 0 {
                        streu_schatten.push((i, 0, 0));
                    } else if let Some(v) = ansichten.get(b as usize - 1) {
                        streu_schatten.push((i, v.0, b));
                    }
                }
            }
        }
        let schichten = schatten_zuege.iter().chain(streu_schatten.iter()).map(|z| z.1 + 1).max().unwrap_or(0);
        let schatten = schichten > 0;
        self.bindegruppen(schichten);
        if schatten {
            // Ansicht·Projektion je Zug: Eintrag 0 = licht_proj (SZENE @64), 1 + a = Ansicht a
            let schritt = self.zug_schritt as usize;
            let mut m = vec![0u8; schritt * (1 + ansichten.len())];
            m[..64].copy_from_slice(&szene_d[64..128]);
            if let Some(d) = schatten_d {
                for a in 0..ansichten.len() {
                    let o = SCHATTENLICHTER_KOPF_BYTES + a * SCHATTEN_ANSICHT_BYTES;
                    m[(1 + a) * schritt..(1 + a) * schritt + 64].copy_from_slice(&d[o..o + 64]);
                }
            }
            self.queue.write_buffer(&self.schatten_zug, 0, &m);
        }

        // Ziel-Ansicht
        let mut fenster_textur = None;
        let (format, ziel_ansicht) = match &self.ziel {
            ZielArt::Offscreen { ansicht, .. } => (wgpu::TextureFormat::Rgba8Unorm, ansicht.clone()),
            ZielArt::Fenster { flaeche: None, .. } => return Ok(stat),
            ZielArt::Fenster { flaeche: Some(flaeche), einrichtung, ansicht_format } => {
                let uhr = stoppuhr();
                let tex = flaeche.get_current_texture();
                self.gewartet = seit(uhr);
                let tex = match tex {
                    wgpu::CurrentSurfaceTexture::Success(t) | wgpu::CurrentSurfaceTexture::Suboptimal(t) => t,
                    wgpu::CurrentSurfaceTexture::Timeout | wgpu::CurrentSurfaceTexture::Occluded => return Ok(stat),
                    wgpu::CurrentSurfaceTexture::Outdated | wgpu::CurrentSurfaceTexture::Lost => {
                        flaeche.configure(&self.device, einrichtung);
                        return Ok(stat);
                    }
                    wgpu::CurrentSurfaceTexture::Validation => return Err(Fehler::Zeichnen("Fläche ungültig".into())),
                };
                let v = tex.texture.create_view(&wgpu::TextureViewDescriptor { format: Some(*ansicht_format), ..Default::default() });
                fenster_textur = Some(tex);
                (*ansicht_format, v)
            }
        };
        let hdr = stimmung.is_some();
        if hdr {
            self.nachbild_bereit();
        }
        // Spiegelung: gespiegelte SZENE (Ebene y = h): Ansicht·Projektion × Spiegelmatrix, Kamera gespiegelt, zahlen.y = 1, zahlen.z = h
        let spiegel_h = stimmung.as_ref().filter(|d| f32::from_le_bytes([d[64], d[65], d[66], d[67]]) > 0.0).map(|d| f32::from_le_bytes([d[68], d[69], d[70], d[71]]));
        // H-K21: spiegelGuete voll (STIMMUNG spiegel.w) → volle Größe, Durchsichtiges und Teilchen im Spiegel
        let spiegel_voll = spiegel_h.is_some() && stimmung.as_ref().is_some_and(|d| f32::from_le_bytes([d[76], d[77], d[78], d[79]]) > 0.5);
        if let Some(hh) = spiegel_h {
            self.spiegel_bereit(spiegel_voll);
            self.bindegruppen(schichten);
            let mut s = szene_d.to_vec();
            let f = |s: &[u8], i: usize| f32::from_le_bytes([s[i], s[i + 1], s[i + 2], s[i + 3]]);
            for r in 0..4 {
                let (c1, c3) = (f(&s, 16 + r * 4), f(&s, 48 + r * 4));
                s[16 + r * 4..20 + r * 4].copy_from_slice(&(-c1).to_le_bytes());
                s[48 + r * 4..52 + r * 4].copy_from_slice(&(2.0 * hh * c1 + c3).to_le_bytes());
            }
            let ky = f(&s, 132);
            s[132..136].copy_from_slice(&(2.0 * hh - ky).to_le_bytes());
            s[324..328].copy_from_slice(&1.0f32.to_le_bytes());
            s[328..332].copy_from_slice(&hh.to_le_bytes());
            self.queue.write_buffer(&self.szene_spiegel, 0, &s);
        }
        // Bildschirmraum (H-K24): nur mit Stimmung (HDR); SSR nur mit Rgba16Float (ohne EXT_color_buffer_float fällt nur sie aus)
        let bildraum_kern = bildraum_d.filter(|_| hdr && !self.opt.sparsam);
        let fk = |d: &[u8], i: usize| f32::from_le_bytes([d[i], d[i + 1], d[i + 2], d[i + 3]]);
        let ssao = bildraum_kern.is_some_and(|d| fk(d, 0) > 0.0);
        let ssr = bildraum_kern.is_some_and(|d| fk(d, 8) > 0.0) && self.bild_pipes.bildspiegel.is_some();
        match bildraum_kern {
            Some(d) => {
                self.bildraum_bereit();
                self.bindegruppen(schichten);
                let mut b = Vec::with_capacity(BILDRAUM_BLOCK);
                b.extend_from_slice(&d[..16]);
                for (i, an) in [(16, true), (20, true), (24, ssao), (28, ssr)] {
                    let w = if i < 24 { fk(d, i) } else if an { 1.0 } else { 0.0 };
                    b.extend_from_slice(&w.to_le_bytes());
                }
                let mut m = [0.0f64; 16];
                for (i, x) in m.iter_mut().enumerate() {
                    *x = fk(szene_d, i * 4) as f64;
                }
                for x in invers4(&m) {
                    b.extend_from_slice(&(x as f32).to_le_bytes());
                }
                for x in [vx3, vy3, vb3.max(1.0), vh3.max(1.0), zb3, zh3, 1.0 / zb3, 1.0 / zh3] {
                    b.extend_from_slice(&x.to_le_bytes());
                }
                debug_assert_eq!(b.len(), BILDRAUM_BLOCK);
                self.queue.write_buffer(&self.bildraum, 0, &b);
                self.bildraum_an = true;
                stat.hochgeladen += b.len() as u64;
            }
            None => {
                if self.bildraum_an {
                    self.queue.write_buffer(&self.bildraum, 0, &[0u8; BILDRAUM_BLOCK]);
                    self.bildraum_an = false;
                }
            }
        }
        // Wasser (H-K28): Flächen des Zugs WASSER; im HDR-Weg mit Kopien (Szenenfarbe nach FEST, Tiefe aus dem Bildraum-Vorlauf –
        // ohne BILDRAUM läuft der Vorlauf eigens), ohne Stimmung deckend ohne Kopien
        let wasser_n = match (wasser_d, self.zuege.iter().find(|z| z[0] & zug::ART == zug::WASSER)) {
            (Some(d), Some(z)) if z[2] == 0 && z[3] as usize <= u32_at(d, 0) as usize => z[3],
            _ => 0,
        };
        let wasser_kopien = wasser_n > 0 && hdr;
        let bg_wasser = if wasser_n > 0 {
            let d = wasser_d.expect("WASSER");
            if wasser_kopien {
                if bildraum_kern.is_none() {
                    self.bildraum_bereit();
                    self.bindegruppen(schichten);
                }
                let (b, h) = self.groesse3d();
                if !matches!(&self.wasser_kopie, Some((t, _)) if t.width() == b && t.height() == h) {
                    let t = self.device.create_texture(&wgpu::TextureDescriptor {
                        label: Some("herd wasser kopie"),
                        size: wgpu::Extent3d { width: b, height: h, depth_or_array_layers: 1 },
                        mip_level_count: 1,
                        sample_count: 1,
                        dimension: wgpu::TextureDimension::D2,
                        format: self.hdr_format,
                        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                        view_formats: &[],
                        texture_binding_view_dimension: None,
                    });
                    let v = t.create_view(&Default::default());
                    self.wasser_kopie = Some((t, v));
                }
            }
            let mut b = Vec::with_capacity(WASSER_BLOCK);
            b.extend_from_slice(&d[..WASSER_KOPF]);
            for x in [if wasser_kopien { 1.0f32 } else { 0.0 }, if zelt.is_some() { 1.0 } else { 0.0 }, 0.0, 0.0] {
                b.extend_from_slice(&x.to_le_bytes());
            }
            b.extend_from_slice(&d[WASSER_KOPF..]);
            b.resize(WASSER_BLOCK, 0);
            self.queue.write_buffer(&self.wasser_block, 0, &b);
            stat.hochgeladen += d.len() as u64;
            let platz = &self.platzhalter;
            let (farbe, tiefe) = match (wasser_kopien, &self.wasser_kopie, &self.bild) {
                (true, Some((_, k)), Some(bz)) => (k, &bz.tiefe),
                _ => (platz, platz),
            };
            let e = [
                wgpu::BindGroupEntry { binding: 0, resource: self.szene.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 12, resource: wgpu::BindingResource::Sampler(&self.s_linear) },
                wgpu::BindGroupEntry { binding: 13, resource: self.zelt.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 17, resource: self.stimmung.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 19, resource: wgpu::BindingResource::TextureView(self.spiegel.as_ref().filter(|_| spiegel_h.is_some()).map(|s| &s.farbe).unwrap_or(platz)) },
                wgpu::BindGroupEntry { binding: 25, resource: self.wasser_block.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 26, resource: wgpu::BindingResource::TextureView(farbe) },
                wgpu::BindGroupEntry { binding: 27, resource: wgpu::BindingResource::TextureView(tiefe) },
                wgpu::BindGroupEntry { binding: 28, resource: wgpu::BindingResource::Sampler(&self.s_punkt) },
            ];
            Some(self.device.create_bind_group(&wgpu::BindGroupDescriptor { label: Some("herd wasser"), layout: &self.lay_wasser, entries: &e }))
        } else {
            None
        };
        // Sparstufe ohne Stimmung: die 3D-Szene kleiner zeichnen, wenn der Regler es will (mit Stimmung macht das der HDR-Weg)
        let klein = !hdr && self.opt.sparsam && self.msaa == 1 && self.groesse3d() != (self.breite, self.hoehe) && !(n3 == 0 && self.streu_zuege.is_empty() && nt == 0 && wasser_n == 0);
        if klein {
            self.kleinbild_bereit(format);
        }
        self.stimmung_zuletzt = hdr;
        let pi = self.pipelines(format, self.msaa);
        let pi_hdr = if hdr { self.pipelines(self.hdr_format, self.hdr_msaa) } else { pi };
        let pi_spiegel = if spiegel_h.is_some() { self.pipelines(self.hdr_format, 1) } else { pi };
        let instancing = self.opt.instancing;
        let mut enc = self.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("herd bild") });

        // ---- Schattendurchgang: je benutzter Schicht ein Durchgang, je Zug Rechteck und Ansicht·Projektion (H-K18) ----
        for schicht in 0..schichten {
            if !schatten_zuege.iter().chain(streu_schatten.iter()).any(|z| z.1 == schicht) {
                continue;
            }
            let mut p = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("herd schatten"),
                color_attachments: &[],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &self.schatten_schichten[schicht as usize],
                    depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Store }),
                    stencil_ops: None,
                }),
                ..Default::default()
            });
            let g = SCHATTEN_GROESSE as f32;
            for &(i, _, a) in schatten_zuege.iter().filter(|z| z.1 == schicht) {
                let z = self.zuege[i];
                let Some(Some(n)) = self.netze.get(z[1] as usize) else { continue };
                // Haut (H-K23b): eigene Pipeline mit Haut-Strom und ZUSATZ3D (Palettenzeile); ohne HAUT-Daten starr
                let haut = n.haut.as_ref().filter(|_| z[0] & zug::HAUT != 0);
                p.set_pipeline(&self.schatten_pipeline[haut.is_some() as usize]);
                if z[2] + z[3] > n3 {
                    continue;
                }
                let r = if a == 0 { [0.0, 0.0, g] } else { ansichten[a as usize - 1].1 };
                if !(r[2] >= 1.0 && r[0] >= 0.0 && r[1] >= 0.0 && r[0] + r[2] <= g && r[1] + r[2] <= g) {
                    continue;
                }
                p.set_viewport(r[0], r[1], r[2], r[2], 0.0, 1.0);
                p.set_bind_group(0, self.bg_schatten.as_ref(), &[(a as u64 * self.zug_schritt) as u32]);
                p.set_vertex_buffer(0, n.ecken.slice(..));
                p.set_index_buffer(n.indizes.slice(..), wgpu::IndexFormat::Uint32);
                let anzahl = match haut {
                    Some(h) => {
                        p.set_vertex_buffer(4, h.slice(..));
                        Glut::zeichne_netz(&mut p, &self.inst3d.puffer, &[(2, &self.karten3d.puffer), (3, &self.zusatz3d.puffer)], n.anzahl, z[2], z[3], instancing)
                    }
                    None => Glut::zeichne_netz(&mut p, &self.inst3d.puffer, &[(2, &self.karten3d.puffer), (3, &self.zusatz3d.puffer)], n.anzahl, z[2], z[3], instancing),
                };
                stat.draw_calls += anzahl;
                stat.schatten_draw_calls += anzahl;
                stat.dreiecke += (n.anzahl / 3) as u64 * z[3] as u64;
            }
            // Streu (H-K27): Läufe der sichtbaren Zellen auch in die Sonnen-Ansichten dieser Schicht
            for &(i, _, a) in streu_schatten.iter().filter(|z| z.1 == schicht) {
                let z = self.streu_zuege[i];
                let (Some(Some(n)), Some(Some(sp))) = (self.netze.get(z.netz as usize), self.streu.get(z.streu)) else { continue };
                let r = if a == 0 { [0.0, 0.0, g] } else { ansichten[a as usize - 1].1 };
                if !(r[2] >= 1.0 && r[0] >= 0.0 && r[1] >= 0.0 && r[0] + r[2] <= g && r[1] + r[2] <= g) {
                    continue;
                }
                p.set_pipeline(&self.schatten_pipeline[0]);
                p.set_viewport(r[0], r[1], r[2], r[2], 0.0, 1.0);
                p.set_bind_group(0, self.bg_schatten.as_ref(), &[(a as u64 * self.zug_schritt) as u32]);
                p.set_vertex_buffer(0, n.ecken.slice(..));
                p.set_index_buffer(n.indizes.slice(..), wgpu::IndexFormat::Uint32);
                let anzahl = Glut::zeichne_netz(&mut p, &sp.inst, &[(2, &sp.karten), (3, &sp.zusatz)], n.anzahl, z.erste, z.anzahl, instancing);
                stat.draw_calls += anzahl;
                stat.schatten_draw_calls += anzahl;
                stat.dreiecke += (n.anzahl / 3) as u64 * z.anzahl as u64;
            }
        }

        // ---- Spiegelung: Szene an der Ebene gespiegelt (einfach: nur FEST und Himmel, halbe Größe; voll: alles, volle Größe) ----
        if let (Some(sp), true) = (&self.spiegel, spiegel_h.is_some()) {
            let pl = &self.pipelines[pi_spiegel];
            let mut p = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("herd spiegel"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &sp.farbe,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::BLACK), store: wgpu::StoreOp::Store },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &sp.tiefe,
                    depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Discard }),
                    stencil_ops: None,
                }),
                ..Default::default()
            });
            let k = if spiegel_voll { 1.0 } else { 0.5 };
            p.set_viewport(vx3 * k, vy3 * k, (vb3 * k).max(1.0), (vh3 * k).max(1.0), 0.0, 1.0);
            p.set_bind_group(0, self.bg_spiegel.as_ref(), &[]);
            let (st, sl) = if spiegel_voll { (nt, n_leuchtend) } else { (0, 0) };
            Glut::zeichne_3d(&mut p, pl, &self.zuege, &self.netze, &self.inst3d.puffer, (&self.zusatz3d.puffer, &self.karten3d.puffer), &self.teilchen.puffer, &self.teilchen_zusatz.puffer, n3, st, sl, zelt.is_some(), flags & flag::HIMMEL != 0, instancing, !spiegel_voll, false, true, (&self.streu_zuege, &self.streu), &mut stat);
        }

        // ---- Bildschirmraum (H-K24): Vorlauf (FEST ohne MSAA: Tiefe, Normale, Glanz-Gewicht), Verdeckung in halber Größe ----
        if let (Some(bz), true) = (&self.bild, bildraum_kern.is_some() || wasser_kopien) {
            let bp = &self.bild_pipes;
            {
                let leer = wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Store };
                let mut p = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("herd vorlauf"),
                    color_attachments: &[
                        Some(wgpu::RenderPassColorAttachment { view: &bz.normale, depth_slice: None, resolve_target: None, ops: leer }),
                        Some(wgpu::RenderPassColorAttachment { view: &bz.gewicht, depth_slice: None, resolve_target: None, ops: leer }),
                    ],
                    depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                        view: &bz.tiefe,
                        depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Store }),
                        stencil_ops: None,
                    }),
                    ..Default::default()
                });
                p.set_viewport(vx3, vy3, vb3.max(1.0), vh3.max(1.0), 0.0, 1.0);
                p.set_bind_group(0, self.bg_haupt.as_ref(), &[]);
                for z in self.zuege.iter().filter(|z| z[0] & zug::ART == zug::FEST) {
                    let Some(Some(n)) = self.netze.get(z[1] as usize) else { continue };
                    if z[2] + z[3] > n3 {
                        continue;
                    }
                    p.set_vertex_buffer(0, n.ecken.slice(..));
                    p.set_index_buffer(n.indizes.slice(..), wgpu::IndexFormat::Uint32);
                    let h = Glut::haut_binden(&mut p, n, z[0]);
                    // einseitig (H-K26) wie im Hauptdurchgang
                    p.set_pipeline(match (z[0] & zug::EINSEITIG != 0, z[0] & zug::GEDREHT != 0) {
                        (false, _) => &bp.vorlauf[h],
                        (true, false) => &bp.vorlauf_ohne_hinten[h],
                        (true, true) => &bp.vorlauf_ohne_vorn[h],
                    });
                    stat.draw_calls += Glut::zeichne_netz(&mut p, &self.inst3d.puffer, &[(2, &self.zusatz3d.puffer), (3, &self.karten3d.puffer)], n.anzahl, z[2], z[3], instancing);
                    stat.dreiecke += (n.anzahl / 3) as u64 * z[3] as u64;
                }
                Glut::zeichne_streu(&mut p, [[&bp.vorlauf[0], &bp.vorlauf_ohne_hinten[0], &bp.vorlauf_ohne_vorn[0]]; 2], (&self.streu_zuege, &self.streu), &self.netze, false, instancing, &mut stat);
            }
            if ssao {
                // halbe Größe (abgerundet): Viewport darf nicht über das Ziel hinaus
                let (hb, hh) = ((bz.breite / 2).max(1) as f32, (bz.hoehe / 2).max(1) as f32);
                let (hx, hy) = ((vx3 * 0.5).min(hb - 1.0), (vy3 * 0.5).min(hh - 1.0));
                for (k, ziel, pipe) in [(0, &bz.ao_roh, &bp.verdeckung), (1, &bz.ao_quer, &bp.weich_x), (2, &bz.ao, &bp.weich_y)] {
                    let mut p = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                        label: Some("herd verdeckung"),
                        color_attachments: &[Some(wgpu::RenderPassColorAttachment { view: ziel, depth_slice: None, resolve_target: None, ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::WHITE), store: wgpu::StoreOp::Store } })],
                        ..Default::default()
                    });
                    p.set_viewport(hx, hy, (vb3 * 0.5).min(hb - hx).max(1.0), (vh3 * 0.5).min(hh - hy).max(1.0), 0.0, 1.0);
                    p.set_pipeline(pipe);
                    p.set_bind_group(0, &bz.bg[k], &[]);
                    p.draw(0..3, 0..1);
                    stat.draw_calls += 1;
                }
            }
        }

        // ---- Stimmung: 3D linear ins HDR-Ziel, Bloom-Kette ----
        if hdr {
            let n = self.nach.as_ref().expect("nachbild_bereit");
            let pl = &self.pipelines[pi_hdr];
            let (ansicht, aufloesen) = match &n.mehrfach {
                Some(m) => (m, Some(&n.hdr)),
                None => (&n.hdr, None),
            };
            let lin = |c: f64| if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) };
            let klar_lin = wgpu::Color { r: lin(klar.r), g: lin(klar.g), b: lin(klar.b), a: 1.0 };
            // mit Bildraum-Spiegelung (H-K24) bzw. Wasser (H-K28) zweigeteilt: Himmel + FEST, dann SSR additiv bzw. die Kopie der
            // Szenenfarbe, dann Wasser, DURCH + Teilchen
            let teilen = (ssr || wasser_kopien) && self.bild.is_some();
            {
                let mut p = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("herd hdr"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: ansicht,
                        depth_slice: None,
                        resolve_target: aufloesen,
                        ops: wgpu::Operations { load: wgpu::LoadOp::Clear(klar_lin), store: if aufloesen.is_some() && !teilen { wgpu::StoreOp::Discard } else { wgpu::StoreOp::Store } },
                    })],
                    depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                        view: n.tiefe.as_ref().unwrap_or(&self.tiefe),
                        depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: if teilen { wgpu::StoreOp::Store } else { wgpu::StoreOp::Discard } }),
                        stencil_ops: None,
                    }),
                    ..Default::default()
                });
                p.set_viewport(vx3, vy3, vb3.max(1.0), vh3.max(1.0), 0.0, 1.0);
                p.set_bind_group(0, self.bg_haupt.as_ref(), &[]);
                let (st, sl) = if teilen { (0, 0) } else { (nt, n_leuchtend) };
                Glut::zeichne_3d(&mut p, pl, &self.zuege, &self.netze, &self.inst3d.puffer, (&self.zusatz3d.puffer, &self.karten3d.puffer), &self.teilchen.puffer, &self.teilchen_zusatz.puffer, n3, st, sl, zelt.is_some(), flags & flag::HIMMEL != 0, instancing, teilen, false, false, (&self.streu_zuege, &self.streu), &mut stat);
            }
            if let (true, Some(bz)) = (teilen, &self.bild) {
                let bp = &self.bild_pipes;
                // Wasser (H-K28): Kopie des aufgelösten HDR-Bilds nach FEST (Brechung, Tiefenfärbung)
                if let (true, Some((t, _))) = (wasser_kopien, &self.wasser_kopie) {
                    enc.copy_texture_to_texture(
                        wgpu::TexelCopyTextureInfo { texture: &n.hdr_textur, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                        wgpu::TexelCopyTextureInfo { texture: t, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                        wgpu::Extent3d { width: t.width(), height: t.height(), depth_or_array_layers: 1 },
                    );
                }
                // Farbstufe 0 = Kopie des aufgelösten HDR-Bilds, Stufen 1 … 4 je halbe Größe
                if let (true, Some(t0)) = (ssr, &bz.stufe0) {
                    enc.copy_texture_to_texture(
                        wgpu::TexelCopyTextureInfo { texture: &n.hdr_textur, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                        wgpu::TexelCopyTextureInfo { texture: t0, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                        wgpu::Extent3d { width: bz.breite, height: bz.hoehe, depth_or_array_layers: 1 },
                    );
                }
                if let (true, Some(vk)) = (ssr, &bp.verkleinern) {
                    for i in 1..bz.stufen.len() {
                        let mut p = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                            label: Some("herd farbstufe"),
                            color_attachments: &[Some(wgpu::RenderPassColorAttachment { view: &bz.stufen[i], depth_slice: None, resolve_target: None, ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::BLACK), store: wgpu::StoreOp::Store } })],
                            ..Default::default()
                        });
                        p.set_pipeline(vk);
                        p.set_bind_group(0, &bz.bg[3 + i], &[]);
                        p.draw(0..3, 0..1);
                        stat.draw_calls += 1;
                    }
                }
                if let (true, Some(sp)) = (ssr, &bp.bildspiegel) {
                    let mut p = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                        label: Some("herd bildspiegel"),
                        color_attachments: &[Some(wgpu::RenderPassColorAttachment { view: ansicht, depth_slice: None, resolve_target: None, ops: wgpu::Operations { load: wgpu::LoadOp::Load, store: wgpu::StoreOp::Store } })],
                        ..Default::default()
                    });
                    p.set_viewport(vx3, vy3, vb3.max(1.0), vh3.max(1.0), 0.0, 1.0);
                    p.set_pipeline(sp);
                    p.set_bind_group(0, &bz.bg[3], &[]);
                    p.draw(0..3, 0..1);
                    stat.draw_calls += 1;
                }
                let mut p = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("herd hdr durch"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: ansicht,
                        depth_slice: None,
                        resolve_target: aufloesen,
                        ops: wgpu::Operations { load: wgpu::LoadOp::Load, store: if aufloesen.is_some() { wgpu::StoreOp::Discard } else { wgpu::StoreOp::Store } },
                    })],
                    depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                        view: n.tiefe.as_ref().unwrap_or(&self.tiefe),
                        depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Load, store: wgpu::StoreOp::Discard }),
                        stencil_ops: None,
                    }),
                    ..Default::default()
                });
                p.set_viewport(vx3, vy3, vb3.max(1.0), vh3.max(1.0), 0.0, 1.0);
                if let Some(g) = &bg_wasser {
                    Glut::zeichne_wasser(&mut p, pl, g, wasser_n, &mut stat);
                }
                p.set_bind_group(0, self.bg_haupt.as_ref(), &[]);
                Glut::zeichne_3d(&mut p, pl, &self.zuege, &self.netze, &self.inst3d.puffer, (&self.zusatz3d.puffer, &self.karten3d.puffer), &self.teilchen.puffer, &self.teilchen_zusatz.puffer, n3, nt, n_leuchtend, zelt.is_some(), flags & flag::HIMMEL != 0, instancing, false, true, false, (&self.streu_zuege, &self.streu), &mut stat);
            }
            if bloom > 0.0 {
                let np = self.nach_pipes.as_ref().expect("nachbild_bereit");
                let mut k = 0;
                let mut schritt = |ziel: &wgpu::TextureView, pipe: &wgpu::RenderPipeline, laden: wgpu::LoadOp<wgpu::Color>, k: usize| {
                    let mut p = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                        label: Some("herd bloom"),
                        color_attachments: &[Some(wgpu::RenderPassColorAttachment { view: ziel, depth_slice: None, resolve_target: None, ops: wgpu::Operations { load: laden, store: wgpu::StoreOp::Store } })],
                        ..Default::default()
                    });
                    p.set_pipeline(pipe);
                    p.set_bind_group(0, &n.bg[k], &[]);
                    p.draw(0..3, 0..1);
                };
                let leer = wgpu::LoadOp::Clear(wgpu::Color::BLACK);
                schritt(&n.stufen[0], &np.vorfilter, leer, k);
                k += 1;
                for i in 1..BLOOM_STUFEN {
                    schritt(&n.stufen[i], &np.ab, leer, k);
                    k += 1;
                }
                for i in (0..BLOOM_STUFEN - 1).rev() {
                    schritt(&n.stufen[i], &np.auf, wgpu::LoadOp::Load, k);
                    k += 1;
                }
                stat.draw_calls += k as u32;
            }
        }

        // ---- 3D-Szene ohne Stimmung: im Hauptdurchgang oder (Sparstufe) vorher in kleinerer Auflösung ----
        let klein = self.klein.as_ref().filter(|_| klein);
        let szene_direkt = |p: &mut wgpu::RenderPass<'_>, stat: &mut Statistik| {
            let pl = &self.pipelines[pi];
            match &bg_wasser {
                // Wasser ohne Stimmung (H-K28): im selben Durchgang zwischen FEST und DURCH, ohne Kopien (deckend)
                Some(g) => {
                    Glut::zeichne_3d(p, pl, &self.zuege, &self.netze, &self.inst3d.puffer, (&self.zusatz3d.puffer, &self.karten3d.puffer), &self.teilchen.puffer, &self.teilchen_zusatz.puffer, n3, 0, 0, zelt.is_some(), flags & flag::HIMMEL != 0, instancing, true, false, false, (&self.streu_zuege, &self.streu), stat);
                    Glut::zeichne_wasser(p, pl, g, wasser_n, stat);
                    p.set_bind_group(0, self.bg_haupt.as_ref(), &[]);
                    Glut::zeichne_3d(p, pl, &self.zuege, &self.netze, &self.inst3d.puffer, (&self.zusatz3d.puffer, &self.karten3d.puffer), &self.teilchen.puffer, &self.teilchen_zusatz.puffer, n3, nt, n_leuchtend, zelt.is_some(), flags & flag::HIMMEL != 0, instancing, false, true, false, (&self.streu_zuege, &self.streu), stat);
                }
                None => Glut::zeichne_3d(p, pl, &self.zuege, &self.netze, &self.inst3d.puffer, (&self.zusatz3d.puffer, &self.karten3d.puffer), &self.teilchen.puffer, &self.teilchen_zusatz.puffer, n3, nt, n_leuchtend, zelt.is_some(), flags & flag::HIMMEL != 0, instancing, false, false, false, (&self.streu_zuege, &self.streu), stat),
            }
        };
        if let Some(k) = klein {
            let mut p = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("herd klein"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment { view: &k.farbe, depth_slice: None, resolve_target: None, ops: wgpu::Operations { load: wgpu::LoadOp::Clear(klar), store: wgpu::StoreOp::Store } })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &k.tiefe,
                    depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Discard }),
                    stencil_ops: None,
                }),
                ..Default::default()
            });
            p.set_viewport(vx3, vy3, vb3.max(1.0), vh3.max(1.0), 0.0, 1.0);
            p.set_bind_group(0, self.bg_haupt.as_ref(), &[]);
            szene_direkt(&mut p, &mut stat);
        }

        // ---- Hauptdurchgang ----
        {
            let pl = &self.pipelines[pi];
            let (ansicht, aufloesen) = match &self.mehrfach {
                Some(m) => (m, Some(&ziel_ansicht)),
                None => (&ziel_ansicht, None),
            };
            let mut p = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("herd haupt"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: ansicht,
                    depth_slice: None,
                    resolve_target: aufloesen,
                    ops: wgpu::Operations { load: wgpu::LoadOp::Clear(klar), store: if aufloesen.is_some() { wgpu::StoreOp::Discard } else { wgpu::StoreOp::Store } },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &self.tiefe,
                    depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Discard }),
                    stencil_ops: None,
                }),
                ..Default::default()
            });
            if let Some(k) = klein {
                p.set_pipeline(&pl.vergroessern);
                p.set_bind_group(0, &k.bg, &[]);
                p.draw(0..3, 0..1);
                stat.draw_calls += 1;
            }
            p.set_viewport(vx, vy, vb.max(1.0), vh.max(1.0), 0.0, 1.0);
            if hdr {
                // Abschluss: Belichtung, Bloom, Tonkurve → Ziel (dieselbe Einpassung), danach 2D wie immer
                let n = self.nach.as_ref().expect("nachbild_bereit");
                p.set_pipeline(&pl.abschluss);
                p.set_bind_group(0, &n.bg[n.bg.len() - 1], &[]);
                p.draw(0..3, 0..1);
                stat.draw_calls += 1;
            }
            p.set_bind_group(0, self.bg_haupt.as_ref(), &[]);
            if !hdr && klein.is_none() {
                szene_direkt(&mut p, &mut stat);
            }
            if n2 > 0 {
                p.set_pipeline(if mit_zusatz2d { &pl.flach_zusatz } else { &pl.flach });
                if instancing {
                    if mit_zusatz2d {
                        p.set_vertex_buffer(1, self.zusatz2d.puffer.slice(..n2 as u64 * ZUSATZ2D_BYTES as u64));
                    }
                    p.set_vertex_buffer(0, self.inst2d.puffer.slice(..n2 as u64 * INST2D_BYTES as u64));
                    p.draw(0..6, 0..n2);
                    stat.draw_calls += 1;
                } else {
                    for i in 0..n2 as u64 {
                        if mit_zusatz2d {
                            p.set_vertex_buffer(1, self.zusatz2d.puffer.slice(i * ZUSATZ2D_BYTES as u64..(i + 1) * ZUSATZ2D_BYTES as u64));
                        }
                        p.set_vertex_buffer(0, self.inst2d.puffer.slice(i * INST2D_BYTES as u64..(i + 1) * INST2D_BYTES as u64));
                        p.draw(0..6, 0..1);
                    }
                    stat.draw_calls += n2;
                }
                stat.dreiecke += 2 * n2 as u64;
            }
        }
        self.queue.submit([enc.finish()]);
        if let Some(t) = fenster_textur {
            let uhr = stoppuhr();
            self.queue.present(t);
            self.gewartet += seit(uhr);
        }
        self.stat = stat;
        Ok(stat)
    }

    /// Wasser (H-K28): alle Flächen als Instanzen eines Rasters aus `vertex_index` (Bindegruppe des Layouts `wasser`).
    fn zeichne_wasser(p: &mut wgpu::RenderPass<'_>, pl: &Pipelines, g: &wgpu::BindGroup, n: u32, stat: &mut Statistik) {
        p.set_pipeline(&pl.wasser);
        p.set_bind_group(0, g, &[]);
        p.draw(0..WASSER_RASTER * WASSER_RASTER * 6, 0..n);
        stat.draw_calls += 1;
        stat.dreiecke += 2 * (WASSER_RASTER * WASSER_RASTER) as u64 * n as u64;
    }

    /// Himmel, `FEST`, `DURCH` und 3D-Teilchen in einen Durchgang (Bindegruppe gesetzt) – ins Ziel bzw. ins HDR-Ziel.
    #[allow(clippy::too_many_arguments)]
    fn zeichne_3d(
        p: &mut wgpu::RenderPass<'_>,
        pl: &Pipelines,
        zuege: &[[u32; 4]],
        netze: &[Option<Netz>],
        inst3d: &wgpu::Buffer,
        zusatz: (&wgpu::Buffer, &wgpu::Buffer),
        teilchen: &wgpu::Buffer,
        teilchen_zusatz: &wgpu::Buffer,
        n3: u32,
        nt: u32,
        n_leuchtend: u32,
        zelt: bool,
        himmel: bool,
        instancing: bool,
        nur_fest: bool,
        nur_durch: bool,
        gespiegelt: bool,
        streu: (&[StreuZug], &[Option<StreuPuffer>]),
        stat: &mut Statistik,
    ) {
        {
            // Himmelszelt (H-K11b) statt des Verlaufs, sonst der Verlauf aus herd.himmel
            if nur_durch {
                // zweiter Teil des geteilten HDR-Durchgangs (H-K24): Himmel und FEST stehen schon
            } else if zelt {
                p.set_pipeline(&pl.zelt);
                p.draw(0..3, 0..1);
                stat.draw_calls += 1;
            } else if himmel {
                p.set_pipeline(&pl.himmel);
                p.draw(0..3, 0..1);
                stat.draw_calls += 1;
            }
            // Tiefen-Vorlauf (Sparstufe): nur starre FEST-Züge mit vollem Licht; der Rest prüft danach gegen diese Tiefe (flache Pixel
            // sind so billig wie der Vorlauf selbst)
            if let (Some(vorab), false, false) = (&pl.vorab, nur_durch, gespiegelt) {
                for z in zuege.iter().filter(|z| z[0] & zug::ART == zug::FEST && z[0] & (zug::HAUT | zug::FLACH) == 0 && z[2] + z[3] <= n3) {
                    let Some(Some(n)) = netze.get(z[1] as usize) else { continue };
                    p.set_vertex_buffer(0, n.ecken.slice(..));
                    p.set_index_buffer(n.indizes.slice(..), wgpu::IndexFormat::Uint32);
                    p.set_pipeline(&vorab[if z[0] & zug::EINSEITIG == 0 { 0 } else if z[0] & zug::GEDREHT == 0 { 1 } else { 2 }]);
                    stat.draw_calls += Glut::zeichne_netz(p, inst3d, &[(2, zusatz.0), (3, zusatz.1)], n.anzahl, z[2], z[3], instancing);
                    stat.dreiecke += (n.anzahl / 3) as u64 * z[3] as u64;
                }
            }
            // Streu (H-K27) nach FEST, vor DURCH
            let mut streu_offen = !nur_durch;
            for z in zuege.iter().filter(|z| (z[0] & zug::ART == zug::FEST && !nur_durch) || (z[0] & zug::ART == zug::DURCH && !nur_fest)) {
                if streu_offen && !streu.0.is_empty() && z[0] & zug::ART == zug::DURCH {
                    Glut::zeichne_streu(p, [0, 2].map(|w| [&*pl.fest[w], &*pl.fest_ohne_hinten[w], &*pl.fest_ohne_vorn[w]]), streu, netze, gespiegelt, instancing, stat);
                    streu_offen = false;
                }
                let Some(Some(n)) = netze.get(z[1] as usize) else { continue };
                if z[2] + z[3] > n3 {
                    continue;
                }
                p.set_vertex_buffer(0, n.ecken.slice(..));
                p.set_index_buffer(n.indizes.slice(..), wgpu::IndexFormat::Uint32);
                let mut h = weg(z[0]) + Glut::haut_binden(p, n, z[0]);
                // im Spiegeldurchgang verwirft der Shader, was unter der Ebene liegt
                if gespiegelt && h >= 4 {
                    h -= 2;
                }
                // einseitig (H-K26, Karten ohne beidseitig): nur Vorderseiten; gespiegelte Matrix (GEDREHT) oder Spiegeldurchgang
                // drehen den Umlaufsinn, dann gelten die „hinteren“ Dreiecke als vorn
                let einseitig = z[0] & zug::EINSEITIG != 0;
                let umgedreht = (z[0] & zug::GEDREHT != 0) != gespiegelt;
                // gespiegelt (H-K21) dreht sich der Umlaufsinn: erst „vorn“ (zeigt dann die Rückseiten), dann „hinten“
                let pipes: &[&wgpu::RenderPipeline] = if z[0] & zug::ART == zug::FEST {
                    if !einseitig {
                        &[&pl.fest[h]]
                    } else if umgedreht {
                        &[&pl.fest_ohne_vorn[h]]
                    } else {
                        &[&pl.fest_ohne_hinten[h]]
                    }
                } else if einseitig {
                    if umgedreht {
                        &[&pl.durch_hinten[h]]
                    } else {
                        &[&pl.durch_vorn[h]]
                    }
                } else if gespiegelt {
                    &[&pl.durch_vorn[h], &pl.durch_hinten[h]]
                } else {
                    &[&pl.durch_hinten[h], &pl.durch_vorn[h]]
                };
                for pipe in pipes {
                    p.set_pipeline(pipe);
                    stat.draw_calls += Glut::zeichne_netz(p, inst3d, &[(2, zusatz.0), (3, zusatz.1)], n.anzahl, z[2], z[3], instancing);
                    stat.dreiecke += (n.anzahl / 3) as u64 * z[3] as u64;
                }
            }
            if streu_offen && !streu.0.is_empty() {
                Glut::zeichne_streu(p, [0, 2].map(|w| [&*pl.fest[w], &*pl.fest_ohne_hinten[w], &*pl.fest_ohne_vorn[w]]), streu, netze, gespiegelt, instancing, stat);
            }
            // 3D-Teilchen: erst leuchtende (additiv), dann deckende (von hinten nach vorn) – je ein instanzierter Draw-Call
            for (pipe, erste, anzahl) in [(&pl.funken_leuchtend, 0, n_leuchtend.min(nt)), (&pl.funken_deckend, n_leuchtend.min(nt), nt - n_leuchtend.min(nt))] {
                if anzahl == 0 {
                    continue;
                }
                p.set_pipeline(pipe);
                let b = TEILCHEN3D_BYTES as u64;
                let zb = ZUSATZ_TEILCHEN_BYTES as u64;
                if instancing {
                    p.set_vertex_buffer(0, teilchen.slice(erste as u64 * b..(erste + anzahl) as u64 * b));
                    p.set_vertex_buffer(1, teilchen_zusatz.slice(erste as u64 * zb..(erste + anzahl) as u64 * zb));
                    p.draw(0..6, 0..anzahl);
                    stat.draw_calls += 1;
                } else {
                    for i in erste..erste + anzahl {
                        p.set_vertex_buffer(0, teilchen.slice(i as u64 * b..(i + 1) as u64 * b));
                        p.set_vertex_buffer(1, teilchen_zusatz.slice(i as u64 * zb..(i + 1) as u64 * zb));
                        p.draw(0..6, 0..1);
                    }
                    stat.draw_calls += anzahl;
                }
                stat.instanzen_3d += anzahl;
                stat.dreiecke += 2 * anzahl as u64;
            }
        }
    }

    /// Streu (H-K27): je Lauf ein Draw-Call (Pufferversatz statt `base_instance`), Pipelines [beidseitig, einseitig, einseitig
    /// mit gedrehtem Umlaufsinn (Spiegeldurchgang)], je für volles Licht und flach – Haupt-, Spiegel- und Vorlauf-Durchgang.
    fn zeichne_streu(p: &mut wgpu::RenderPass<'_>, pipes: [[&wgpu::RenderPipeline; 3]; 2], streu: (&[StreuZug], &[Option<StreuPuffer>]), netze: &[Option<Netz>], gespiegelt: bool, instancing: bool, stat: &mut Statistik) {
        for z in streu.0 {
            let (Some(Some(n)), Some(Some(sp))) = (netze.get(z.netz as usize), streu.1.get(z.streu)) else { continue };
            p.set_vertex_buffer(0, n.ecken.slice(..));
            p.set_index_buffer(n.indizes.slice(..), wgpu::IndexFormat::Uint32);
            let pipes = pipes[(z.merkmale & zug::FLACH != 0) as usize];
            p.set_pipeline(if z.merkmale & zug::EINSEITIG == 0 {
                pipes[0]
            } else if gespiegelt {
                pipes[2]
            } else {
                pipes[1]
            });
            stat.draw_calls += Glut::zeichne_netz(p, &sp.inst, &[(2, &sp.zusatz), (3, &sp.karten)], n.anzahl, z.erste, z.anzahl, instancing);
            stat.dreiecke += (n.anzahl / 3) as u64 * z.anzahl as u64;
        }
    }

    /// Haut (H-K23b): bei einem Haut-Zug mit HAUT-Daten des Netzes den Haut-Strom an Slot 4 binden → 1 (Haut-Pipeline), sonst 0
    /// (starr; ein Haut-Zug ohne Daten fällt so auf die Ruhelage zurück).
    fn haut_binden(p: &mut wgpu::RenderPass<'_>, n: &Netz, art: u32) -> usize {
        match n.haut.as_ref() {
            Some(h) if art & zug::HAUT != 0 => {
                p.set_vertex_buffer(4, h.slice(..));
                1
            }
            _ => 0,
        }
    }

    /// Zeichnet `anzahl` Instanzen ab `erste` mit dem gesetzten Netz: instanziert ein Draw-Call, sonst einer je Instanz.
    /// `zusatz`: weitere Instanzpuffer je (Slot, Puffer) – ZUSATZ3D und KARTEN3D, beide 16 B je Instanz.
    fn zeichne_netz(p: &mut wgpu::RenderPass<'_>, inst: &wgpu::Buffer, zusatz: &[(u32, &wgpu::Buffer)], indizes: u32, erste: u32, anzahl: u32, instancing: bool) -> u32 {
        const _: () = assert!(ZUSATZ3D_BYTES == KARTEN3D_BYTES);
        let b = INST3D_BYTES as u64;
        let zb = ZUSATZ3D_BYTES as u64;
        if anzahl == 0 {
            return 0;
        }
        if instancing {
            p.set_vertex_buffer(1, inst.slice(erste as u64 * b..(erste + anzahl) as u64 * b));
            for (slot, z) in zusatz {
                p.set_vertex_buffer(*slot, z.slice(erste as u64 * zb..(erste + anzahl) as u64 * zb));
            }
            p.draw_indexed(0..indizes, 0, 0..anzahl);
            1
        } else {
            for i in erste..erste + anzahl {
                p.set_vertex_buffer(1, inst.slice(i as u64 * b..(i + 1) as u64 * b));
                for (slot, z) in zusatz {
                    p.set_vertex_buffer(*slot, z.slice(i as u64 * zb..(i + 1) as u64 * zb));
                }
                p.draw_indexed(0..indizes, 0, 0..1);
            }
            anzahl
        }
    }

    /// Wartet, bis die GPU alle eingereichten Arbeiten erledigt hat (für Messungen).
    pub fn warte(&self) -> Result<(), Fehler> {
        self.device.poll(wgpu::PollType::Wait { submission_index: None, timeout: None }).map(|_| ()).map_err(|e| Fehler::Zeichnen(e.to_string()))
    }

    /// Liest das zuletzt gezeichnete Bild (nur offscreen): RGBA8, Zeilen dicht, oben zuerst, Größe = Zielgröße.
    pub fn lies_pixel(&mut self) -> Result<Vec<u8>, Fehler> {
        let ZielArt::Offscreen { textur, auslesen, zeile, .. } = &self.ziel else { return Err(Fehler::NurOffscreen) };
        let (b, h) = (self.breite, self.hoehe);
        let mut enc = self.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("herd auslesen") });
        enc.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo { texture: textur, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
            wgpu::TexelCopyBufferInfo { buffer: auslesen, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(*zeile), rows_per_image: Some(h) } },
            wgpu::Extent3d { width: b, height: h, depth_or_array_layers: 1 },
        );
        self.queue.submit([enc.finish()]);
        let scheibe = auslesen.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        scheibe.map_async(wgpu::MapMode::Read, move |r| {
            let _ = tx.send(r);
        });
        self.device.poll(wgpu::PollType::Wait { submission_index: None, timeout: None }).map_err(|e| Fehler::Zeichnen(e.to_string()))?;
        rx.recv().map_err(|e| Fehler::Zeichnen(e.to_string()))?.map_err(|e| Fehler::Zeichnen(e.to_string()))?;
        let mut aus = Vec::with_capacity((b * h * 4) as usize);
        {
            let daten = scheibe.get_mapped_range().map_err(|e| Fehler::Zeichnen(format!("{:?}", e)))?;
            for y in 0..h as usize {
                let s = y * *zeile as usize;
                aus.extend_from_slice(&daten[s..s + b as usize * 4]);
            }
        }
        auslesen.unmap();
        Ok(aus)
    }
}

#[cfg(test)]
mod waechter;

#[cfg(test)]
mod tests {
    use super::*;
    use raw_window_handle::{DisplayHandle, HandleError, HasDisplayHandle, HasWindowHandle, WindowHandle};

    /// Ein Fenster-Ersatz nur für den Typprüfer – es wird **nie** eine Glut damit angelegt (kein Fenster in Tests).
    #[derive(Debug)]
    struct KeinFenster;
    impl HasWindowHandle for KeinFenster {
        fn window_handle(&self) -> Result<WindowHandle<'_>, HandleError> {
            Err(HandleError::Unavailable)
        }
    }
    impl HasDisplayHandle for KeinFenster {
        fn display_handle(&self) -> Result<DisplayHandle<'_>, HandleError> {
            Err(HandleError::Unavailable)
        }
    }

    #[test]
    fn fenster_variante_kompiliert() {
        // nur bauen, nicht aufrufen: die H5-Schnittstelle (Arc<Fenster> → Ziel::Fenster) muss typprüfen
        let _baue = |f: Arc<KeinFenster>| Glut::neu(Ziel::Fenster { fenster: f, breite: 640, hoehe: 360 }, &Optionen { adapter: Adapter::Gpu, vsync: true, ..Default::default() });
        let o = Optionen::default();
        assert_eq!(o.adapter, Adapter::Software);
        assert!(o.instancing);
    }
}
