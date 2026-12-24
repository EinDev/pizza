//! Herd: Ablauf des Herd-Fadens. Er besitzt Glut, Takt-Uhr und Eingabezustand; alle anderen Fäden schicken ihm [`AnHerd`].
//!
//! Ein Takt wird nur angefordert, solange Fenster, Fläche und App sichtbar sind; sonst wartet das Programm in `herd_warte`, bis es
//! weitergeht ([`Taktgeber::weiter`], ohne Nachholen). Bildpakete sind Deltas: keines geht verloren, auch ohne Fläche nicht.
//! Geht nur die Fläche weg (App verdeckt, gedreht), behält die Glut Gerät und Ressourcen und bekommt später eine neue.
//!
//! **Tempo auf Handys:** Die Glut läuft in der Sparstufe, [`Regler`] stellt die Auflösung der 3D-Szene nach der Bildrate ein. Ist
//! beim Eintreffen eines Bildes schon der nächste Takt fällig, geht er **vor** dem Zeichnen hinaus: Programm und Zeichner
//! rechnen dann nebeneinander. Bremst dagegen die Grafik, bleibt es bei der Reihenfolge der EXE (sonst hinkte das Bild nach).

use std::collections::VecDeque;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::atomic::Ordering;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};

use herd_glut::wgpu::{Backends, DeviceType};
use herd_glut::{adapter_arten, Adapter, FensterHandle, Glut, Optionen as GlutOptionen, Ziel};
use pizzahost::herd_fenster::{fuellendes_feld, spielfeld_punkt, AnFenster, Eingabe, Taktgeber, GESCHLOSSEN};

use crate::lauf::{panik_text, Ansicht, Lauf};
use crate::post::art;
use crate::regler::Regler;

/// Meldung ohne nutzbaren Grafiktreiber (Android-Fassung von `anzeige::HERD_KEINE_GRAFIK`).
pub const KEINE_GRAFIK: &str = "Dieses Programm braucht für sein Herd-Fenster Vulkan oder OpenGL ES 3. Das Gerät bietet beides nicht in der nötigen Form an.";

/// Wartete das letzte Bild länger auf Grafik oder Bildschirm, bremst nicht der Prozessor.
const GRAFIK_BREMST: Duration = Duration::from_millis(3);
/// Längere Lücken (Laden) sagen nichts über die Bildrate.
const MESSLUECKE: Duration = Duration::from_secs(3);

/// Eingabe des Nutzers; Punkte in Gerätepixeln der Fläche.
#[derive(Clone, Debug, PartialEq)]
pub enum Tun {
    /// Taste mit deutschem Namen (K-110) gedrückt oder losgelassen
    Taste(String, bool),
    /// Zeiger bzw. Finger steht hier
    Zeiger(f64, f64),
    /// Knopf 1 links, 2 rechts, 4 Mitte (Finger = 1)
    Knopf(u32, bool),
    /// Knopf los, auch wenn ihn noch kein Takt gemeldet hat (zweiter Finger, K-210)
    KnopfZurueck(u32),
    /// Rohbewegung (Umsehen)
    Bewegung(f64, f64),
    /// Rasten, positiv zum Nutzer hin
    Rad(f64),
    /// Maus gefangen bzw. frei (die Handy-Steuerung zählt als gefangen)
    Gefangen(bool),
    /// alles loslassen (Fokus weg, Berührung abgebrochen)
    Loslassen,
}

/// Nachrichten an den Herd-Faden.
pub enum AnHerd {
    Programm(AnFenster),
    /// Das Programm holt sein nächstes Ereignis (`pizzahost::herd::WARTE`)
    Wartet,
    /// neue Fläche mit Größe in Gerätepixeln (ersetzt eine vorhandene)
    Flaeche(Arc<dyn FensterHandle>, (u32, u32)),
    Groesse(u32, u32),
    /// Die Fläche geht gleich weg; geantwortet wird, wenn niemand mehr darauf zeichnet
    FlaecheWeg(Sender<()>),
    Sichtbar(bool),
    /// Neue Ansicht: Spielfeld, Titel und Mausfang noch einmal melden
    Verbinde,
    Tun(Tun),
    /// Der Nutzer schließt das Fenster (Zurück)
    Schliessen,
}

/// Zeichner des Fensters; in Tests eine Attrappe.
pub trait Grafik {
    /// Neues Fenster des Programms: alles neu.
    fn oeffne(&mut self, f: Arc<dyn FensterHandle>, groesse: (u32, u32)) -> Result<(), String>;
    /// Weiter auf einer anderen Fläche, Ressourcen bleiben.
    fn flaeche(&mut self, f: Arc<dyn FensterHandle>, groesse: (u32, u32)) -> Result<(), String>;
    fn flaeche_weg(&mut self);
    fn groesse(&mut self, breite: u32, hoehe: u32) -> Result<(), String>;
    fn bild(&mut self, paket: &[u8]) -> Result<(), String>;
    /// So lange stand das letzte Bild vor der Fläche an (Grafik oder Bildschirm kam nicht nach).
    fn gewartet(&self) -> Duration;
    /// Auflösung der 3D-Szene in Pixeln ([`Regler`]).
    fn pixel3d(&mut self, pixel: f64);
    /// Pixel der ganzen Fläche, wenn das zuletzt gezeichnete Bild keine `Stimmung` hatte ([`Regler::beginne_voll`]).
    fn ohne_stimmung(&self) -> Option<f64>;
    fn schliesse(&mut self);
}

/// Vulkan zuerst, außer dahinter steckt nur der Prozessor und OpenGL ES hat eine echte Grafik.
fn reihenfolge(vulkan: &[DeviceType], gl: impl FnOnce() -> Vec<DeviceType>) -> [Backends; 2] {
    let echt = |a: &[DeviceType]| a.iter().any(|t| *t != DeviceType::Cpu);
    if echt(vulkan) || !echt(&gl()) {
        [Backends::VULKAN, Backends::GL]
    } else {
        [Backends::GL, Backends::VULKAN]
    }
}

/// wgpu meldet manche Fehler als Panik, etwa eine Fläche, die es nicht mehr gibt.
fn versuche<T>(was: impl FnOnce() -> Result<T, herd_glut::Fehler>) -> Result<T, String> {
    catch_unwind(AssertUnwindSafe(|| was().map_err(|e| e.to_string()))).unwrap_or_else(|e| Err(panik_text(&*e)))
}

/// Die Glut (wgpu: Vulkan, sonst OpenGL ES) mit den Sparregeln der Handy-Ansicht des Playgrounds.
#[derive(Default)]
pub struct GlutGrafik {
    glut: Option<Glut>,
    pixel3d: f64,
}

impl GlutGrafik {
    fn skaliere(&mut self) {
        if let Some(g) = &mut self.glut {
            let (b, h) = g.ziel_groesse();
            g.setze_skala3d((self.pixel3d / (b as f64 * h as f64)).sqrt() as f32);
        }
    }
}

impl Grafik for GlutGrafik {
    fn oeffne(&mut self, fenster: Arc<dyn FensterHandle>, (breite, hoehe): (u32, u32)) -> Result<(), String> {
        self.glut = None;
        let mut fehler = Vec::new();
        for s in reihenfolge(&adapter_arten(Backends::VULKAN), || adapter_arten(Backends::GL)) {
            let opt = GlutOptionen { adapter: Adapter::Gpu, msaa: 1, vsync: true, sparsam: true, schnittstellen: Some(s), ..Default::default() };
            let ziel = Ziel::Fenster { fenster: fenster.clone(), breite, hoehe };
            match versuche(|| Glut::neu(ziel, &opt)) {
                Ok(g) => {
                    let i = g.adapter_info();
                    println!("Herd: {} ({:?}), {} × {}", i.name, i.backend, breite, hoehe);
                    self.glut = Some(g);
                    self.skaliere();
                    return Ok(());
                }
                Err(e) => fehler.push(format!("{:?}: {}", s, e)),
            }
        }
        Err(fehler.join("; "))
    }
    fn flaeche(&mut self, f: Arc<dyn FensterHandle>, (b, h): (u32, u32)) -> Result<(), String> {
        versuche(|| self.glut.as_mut().map_or(Ok(()), |g| g.flaeche_setzen(f, b, h)))?;
        self.skaliere();
        Ok(())
    }
    fn flaeche_weg(&mut self) {
        if let Some(g) = &mut self.glut {
            g.flaeche_loesen();
        }
    }
    fn groesse(&mut self, breite: u32, hoehe: u32) -> Result<(), String> {
        versuche(|| {
            if let Some(g) = &mut self.glut {
                g.groesse(breite, hoehe);
            }
            Ok(())
        })?;
        self.skaliere();
        Ok(())
    }
    fn bild(&mut self, paket: &[u8]) -> Result<(), String> {
        versuche(|| self.glut.as_mut().map_or(Ok(()), |g| g.bild(paket).map(|_| ())))
    }
    fn gewartet(&self) -> Duration {
        self.glut.as_ref().map_or(Duration::ZERO, |g| g.gewartet())
    }
    fn ohne_stimmung(&self) -> Option<f64> {
        self.glut.as_ref().filter(|g| !g.hat_stimmung()).map(|g| {
            let (b, h) = g.ziel_groesse();
            b as f64 * h as f64
        })
    }

    fn pixel3d(&mut self, pixel: f64) {
        self.pixel3d = pixel;
        self.skaliere();
    }
    fn schliesse(&mut self) {
        self.glut = None;
    }
}

pub struct Zeichner<G: Grafik> {
    lauf: Arc<Lauf>,
    /// Ereignisse ans Programm (`herd_warte`)
    von: Sender<String>,
    grafik: G,
    flaeche: Option<(Arc<dyn FensterHandle>, (u32, u32))>,
    /// So viele [`AnHerd::FlaecheWeg`] sind bearbeitet
    abgemeldet: u32,
    sichtbar: bool,
    /// Das Programm hat ein Fenster offen
    offen: bool,
    /// … und die Grafik dazu steht
    bereit: bool,
    feld: (f64, f64),
    /// Angegebenes Spielfeld bei `fuellen: ja`.
    basis: Option<(f64, f64)>,
    titel: String,
    /// `herd.mausFangen`: Wunsch des Programms
    fang: bool,
    /// Die Handy-Steuerung bekommt einen Sprungknopf
    springen: bool,
    takt: Taktgeber,
    eingabe: Eingabe,
    zeiger: Option<(f64, f64)>,
    pakete: VecDeque<Vec<u8>>,
    /// Takt angefordert, Bild noch nicht da
    ausstehend: bool,
    /// Ereignisse ans Programm und wie oft es eines holen wollte
    gesendet: u64,
    geholt: u64,
    gezeigt: bool,
    /// Lief es zuletzt? (Übergänge: loslassen bzw. ohne Nachholen weiter)
    lief: bool,
    regler: Regler,
    /// Beginn der laufenden Messsekunde und Bilder seither
    messung: (Instant, u32),
}

impl<G: Grafik> Zeichner<G> {
    pub fn neu(lauf: Arc<Lauf>, von: Sender<String>, grafik: G) -> Self {
        Zeichner {
            lauf,
            von,
            grafik,
            flaeche: None,
            abgemeldet: 0,
            sichtbar: true,
            offen: false,
            bereit: false,
            feld: (640.0, 360.0),
            basis: None,
            titel: String::new(),
            fang: false,
            springen: false,
            takt: Taktgeber::default(),
            eingabe: Eingabe::default(),
            zeiger: None,
            pakete: VecDeque::new(),
            ausstehend: false,
            gesendet: 0,
            geholt: 0,
            gezeigt: false,
            lief: false,
            regler: Regler::default(),
            messung: (Instant::now(), 0),
        }
    }

    pub fn mit_sprung(mut self, springen: bool) -> Self {
        self.springen = springen;
        self
    }

    /// Läuft bis zum Prozessende.
    pub fn schleife(mut self, rx: Receiver<AnHerd>) {
        loop {
            let warten = if self.laeuft() && !self.ausstehend { self.takt.faellig() } else { None };
            let n = match warten {
                Some(t) => rx.recv_timeout(t.saturating_duration_since(Instant::now())),
                None => rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
            };
            match n {
                Ok(n) => self.stapel(n, &rx),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            self.weiter(Instant::now());
        }
    }

    /// Alles, was wartet, Eingaben zuerst: Ein Bild kann den nächsten Takt schon vor dem Zeichnen anfordern, und der soll die
    /// neueste Eingabe tragen.
    fn stapel(&mut self, erste: AnHerd, rx: &Receiver<AnHerd>) {
        let mut n = Some(erste);
        while let Some(erste) = n {
            let (eingaben, rest): (Vec<_>, Vec<_>) = std::iter::once(erste).chain(rx.try_iter()).partition(|n| matches!(n, AnHerd::Tun(_)));
            for n in eingaben.into_iter().chain(rest) {
                self.nachricht(n, Instant::now());
            }
            n = rx.try_recv().ok();
        }
    }

    fn laeuft(&self) -> bool {
        self.offen && self.bereit && self.sichtbar && self.flaeche.is_some()
    }

    fn melde_fenster(&self) {
        // 0 = die Fläche füllt die Ansicht (`lage.rs`)
        let seiten = if self.basis.is_some() { 0.0 } else { self.feld.0 / self.feld.1 };
        self.lauf.post.sende_stand(art::FELD, 0, seiten.to_string());
        self.lauf.post.sende_stand(art::TITEL, 0, self.titel.clone());
    }

    fn melde_fang(&self) {
        self.lauf.post.sende_schalter(art::MAUSFANG, if self.fang { 1 + self.springen as i64 } else { 0 });
    }

    fn nachricht(&mut self, n: AnHerd, jetzt: Instant) {
        match n {
            AnHerd::Programm(AnFenster::Fenster { titel, breite, hoehe, fuellen }) => {
                self.schliesse();
                self.offen = true;
                self.feld = (breite.max(1.0), hoehe.max(1.0));
                self.basis = fuellen.then_some(self.feld);
                self.takt.zuruecksetzen();
                self.eingabe = Eingabe::default();
                self.fuelle();
                (self.ausstehend, self.gezeigt, self.lief) = (false, false, false);
                self.regler = Regler::default();
                self.grafik.pixel3d(self.regler.pixel());
                self.titel = titel;
                self.melde_fenster();
                self.lauf.fenster(Ansicht::Herd, true);
                self.oeffne();
            }
            AnHerd::Programm(AnFenster::Titel(titel)) => {
                self.titel = titel;
                self.lauf.post.sende_stand(art::TITEL, 0, self.titel.clone());
            }
            AnHerd::Programm(AnFenster::Bild(p)) => {
                self.ausstehend = false;
                if self.offen {
                    self.pakete.push_back(p);
                    // spät dran: Das Programm rechnet schon weiter, während wir zeichnen (erst nach dem Anlauf der Uhr)
                    if self.gezeigt && self.grafik.gewartet() < GRAFIK_BREMST {
                        self.weiter(jetzt);
                    }
                    self.zeichne();
                }
            }
            AnHerd::Programm(AnFenster::Schliesse) => {
                if self.offen {
                    self.schliesse();
                    self.lauf.fenster(Ansicht::Herd, false);
                }
            }
            AnHerd::Programm(AnFenster::Mausfang(an)) => {
                if !an {
                    self.eingabe.gefangen = false;
                }
                self.fang = an;
                self.melde_fang();
            }
            AnHerd::Wartet => {
                self.geholt += 1;
                // Alles Geschickte ist abgeholt und es kam kein Bild: Eine Ananas hat `backe` verlassen, und das Programm backt weiter
                if self.geholt > self.gesendet {
                    self.ausstehend = false;
                }
            }
            AnHerd::Verbinde => {
                if self.offen {
                    self.melde_fenster();
                }
                self.melde_fang();
            }
            // das Ende meldet der Programm-Faden selbst (`Lauf::fertig`)
            AnHerd::Programm(AnFenster::Fertig(_)) => {}
            AnHerd::Flaeche(f, groesse) => {
                self.flaeche = Some((f.clone(), groesse));
                self.fuelle();
                if !self.bereit {
                    self.oeffne();
                } else if let Err(e) = self.grafik.flaeche(f, groesse) {
                    if !self.flaeche_fort() {
                        self.keine_grafik(&e);
                    }
                }
                self.zeichne();
            }
            AnHerd::Groesse(b, h) => {
                if let Some((_, g)) = &mut self.flaeche {
                    if *g != (b, h) {
                        *g = (b, h);
                        if let Err(e) = self.grafik.groesse(b, h) {
                            self.zeichnet_nicht(&e);
                        }
                    }
                }
                self.fuelle();
                self.maus();
            }
            AnHerd::FlaecheWeg(weg) => {
                self.abgemeldet = self.abgemeldet.wrapping_add(1);
                self.grafik.flaeche_weg();
                self.flaeche = None;
                let _ = weg.send(());
            }
            AnHerd::Sichtbar(an) => {
                self.sichtbar = an;
                self.zeichne();
            }
            AnHerd::Tun(t) => self.tun(t),
            AnHerd::Schliessen => {
                if self.offen {
                    self.schliesse();
                    self.sende(GESCHLOSSEN.to_string());
                }
            }
        }
    }

    fn tun(&mut self, t: Tun) {
        match t {
            Tun::Taste(name, unten) => self.eingabe.taste(&name, unten),
            Tun::Zeiger(x, y) => {
                self.zeiger = Some((x, y));
                self.maus();
            }
            Tun::Knopf(bit, unten) => self.eingabe.knopf(bit, unten),
            Tun::KnopfZurueck(bit) => self.eingabe.knopf_zurueck(bit),
            Tun::Bewegung(dx, dy) => self.eingabe.bewegung(dx, dy),
            Tun::Rad(r) => self.eingabe.rad(r),
            Tun::Gefangen(an) => self.eingabe.gefangen = an,
            Tun::Loslassen => self.eingabe.loslassen(),
        }
    }

    /// `fuellen: ja`: Spielfeld an die Fläche anpassen und dem Programm mit dem nächsten Takt melden.
    fn fuelle(&mut self) {
        if let (Some(basis), Some((_, g))) = (self.basis, &self.flaeche) {
            self.feld = fuellendes_feld(basis, *g);
            self.eingabe.feld = Some(self.feld);
        }
    }

    fn maus(&mut self) {
        if let (Some((x, y)), Some((_, g))) = (self.zeiger, &self.flaeche) {
            self.eingabe.maus = spielfeld_punkt(x, y, *g, self.feld);
        }
    }

    /// Grafik für das offene Fenster, sobald eine Fläche da ist.
    fn oeffne(&mut self) {
        if !self.offen {
            return;
        }
        if let Some((f, g)) = self.flaeche.clone() {
            match self.grafik.oeffne(f, g) {
                Ok(()) => self.bereit = true,
                Err(e) if !self.flaeche_fort() => self.keine_grafik(&e),
                Err(_) => {}
            }
        }
    }

    /// Kam der Fehler nur daher, dass Android die Fläche schon weggenommen hat? Der UI-Faden wartet nicht ewig auf uns
    /// (`fenster.rs`), und das erste Bild einer großen Szene kann länger dauern. Dann geht es auf der nächsten Fläche weiter.
    fn flaeche_fort(&mut self) -> bool {
        let fort = self.lauf.abgemeldet.load(Ordering::SeqCst) != self.abgemeldet;
        if fort {
            self.grafik.flaeche_weg();
            self.flaeche = None;
        }
        fort
    }

    /// Wie im Fenster der EXE: Meldung, Fenster zu, das Programm bekommt `geschlossen`.
    fn zeichnet_nicht(&mut self, fehler: &str) {
        if !self.offen || self.flaeche_fort() {
            return;
        }
        self.lauf.konsole.fehlermeldung(&format!("Der Herd konnte nicht zeichnen: {}", fehler));
        self.schliesse();
        self.sende(GESCHLOSSEN.to_string());
    }

    /// Ereignis ans Programm; `false`: es hört nicht mehr zu
    fn sende(&mut self, e: String) -> bool {
        self.gesendet += 1;
        self.von.send(e).is_ok()
    }

    fn keine_grafik(&mut self, detail: &str) {
        eprintln!("detail: {}", detail);
        self.schliesse();
        self.lauf.abbruch(KEINE_GRAFIK);
        self.sende(GESCHLOSSEN.to_string());
    }

    fn zeichne(&mut self) {
        if !self.laeuft() {
            return;
        }
        while let Some(p) = self.pakete.pop_front() {
            if let Err(e) = self.grafik.bild(&p) {
                self.zeichnet_nicht(&e);
                return;
            }
            self.messung.1 += 1;
            if !std::mem::replace(&mut self.gezeigt, true) {
                if let Some(voll) = self.grafik.ohne_stimmung() {
                    self.regler.beginne_voll(voll);
                    self.grafik.pixel3d(self.regler.pixel());
                }
                self.takt.erstes_bild(Instant::now());
            }
        }
    }

    fn schliesse(&mut self) {
        self.grafik.schliesse();
        self.pakete.clear();
        (self.offen, self.bereit) = (false, false);
    }

    /// Pause und Weiter erkennen, nächsten Takt anfordern, wenn er fällig ist.
    fn weiter(&mut self, jetzt: Instant) {
        let laeuft = self.laeuft();
        if laeuft != self.lief {
            self.lief = laeuft;
            self.messung = (jetzt, 0);
            if laeuft {
                self.takt.weiter(jetzt);
            } else {
                self.eingabe.loslassen();
            }
        }
        if laeuft {
            self.regle(jetzt);
        }
        if !laeuft || self.ausstehend {
            return;
        }
        if let Some(n) = self.takt.anfordern(jetzt) {
            let takt = self.eingabe.takt_json(n);
            self.ausstehend = self.sende(takt);
        }
    }

    /// Einmal je Sekunde: passt die Auflösung der 3D-Szene zur Bildrate?
    fn regle(&mut self, jetzt: Instant) {
        let (seit, bilder) = self.messung;
        let dauer = jetzt.saturating_duration_since(seit);
        if dauer < Duration::from_secs(1) {
            return;
        }
        self.messung = (jetzt, 0);
        let fps = (bilder as f64 / dauer.as_secs_f64()).round();
        if dauer < MESSLUECKE && self.regler.sekunde(fps) {
            println!("Herd: {} Bilder/s, 3D-Szene jetzt mit {:.0} Pixeln", fps, self.regler.pixel());
            self.grafik.pixel3d(self.regler.pixel());
        }
    }
}

#[cfg(test)]
pub mod pruef {
    //! Attrappe der Grafik: schreibt mit, was der Zeichner von ihr will.
    use super::*;
    use std::sync::Mutex;

    #[derive(Default, Clone)]
    pub struct Attrappe {
        /// Antwort auf `ohne_stimmung`
        pub voll: Arc<Mutex<Option<f64>>>,
        pub tat: Arc<Mutex<Vec<String>>>,
        pub kaputt: bool,
        /// `flaeche`, `groesse` und `bild` scheitern
        pub stoerung: Arc<Mutex<bool>>,
        /// Antwort auf `gewartet`
        pub wartet: Arc<Mutex<Duration>>,
        /// zuletzt eingestellte 3D-Auflösung
        pub pixel: Arc<Mutex<f64>>,
    }
    impl Attrappe {
        pub fn neu() -> Attrappe {
            Attrappe::default()
        }
        fn t(&self, s: String) -> Result<(), String> {
            self.tat.lock().unwrap().push(s);
            if *self.stoerung.lock().unwrap() { Err("Fläche weg".into()) } else { Ok(()) }
        }
    }
    impl Grafik for Attrappe {
        fn oeffne(&mut self, _: Arc<dyn FensterHandle>, g: (u32, u32)) -> Result<(), String> {
            self.t(format!("oeffne {}x{}", g.0, g.1))?;
            if self.kaputt { Err("kein Vulkan".into()) } else { Ok(()) }
        }
        fn flaeche(&mut self, _: Arc<dyn FensterHandle>, g: (u32, u32)) -> Result<(), String> {
            self.t(format!("flaeche {}x{}", g.0, g.1))
        }
        fn flaeche_weg(&mut self) {
            let _ = self.t("weg".into());
        }
        fn groesse(&mut self, b: u32, h: u32) -> Result<(), String> {
            self.t(format!("groesse {}x{}", b, h))
        }
        fn bild(&mut self, p: &[u8]) -> Result<(), String> {
            self.t(format!("bild {}", p[0]))
        }
        fn gewartet(&self) -> Duration {
            *self.wartet.lock().unwrap()
        }
        fn pixel3d(&mut self, pixel: f64) {
            *self.pixel.lock().unwrap() = pixel;
        }
        fn ohne_stimmung(&self) -> Option<f64> {
            *self.voll.lock().unwrap()
        }
        fn schliesse(&mut self) {
            let _ = self.t("schliesse".into());
        }
    }

    #[derive(Debug)]
    pub struct Blech;
    impl raw_window_handle::HasWindowHandle for Blech {
        fn window_handle(&self) -> Result<raw_window_handle::WindowHandle<'_>, raw_window_handle::HandleError> {
            Err(raw_window_handle::HandleError::Unavailable)
        }
    }
    impl raw_window_handle::HasDisplayHandle for Blech {
        fn display_handle(&self) -> Result<raw_window_handle::DisplayHandle<'_>, raw_window_handle::HandleError> {
            Err(raw_window_handle::HandleError::Unavailable)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::pruef::{Attrappe, Blech};
    use super::*;
    use crate::post::Post;
    use pizzahost::herd_fenster::SCHRITT;
    use std::sync::mpsc;

    struct Probe {
        z: Zeichner<Attrappe>,
        von: Receiver<String>,
        a: Attrappe,
        jetzt: Instant,
    }
    impl Probe {
        fn neu(kaputt: bool) -> Probe {
            let a = Attrappe { kaputt, ..Default::default() };
            let (tx, von) = mpsc::channel();
            Probe { z: Zeichner::neu(Lauf::neu(Post::neu(Box::new(|| {}))), tx, a.clone()), von, a, jetzt: Instant::now() }
        }
        fn an(&mut self, n: AnHerd) {
            self.z.nachricht(n, self.jetzt);
            self.z.weiter(self.jetzt);
        }
        fn offen(kaputt: bool) -> Probe {
            let mut p = Probe::neu(kaputt);
            p.an(AnHerd::Programm(AnFenster::Fenster { titel: "T".into(), breite: 640.0, hoehe: 360.0, fuellen: false }));
            p.an(AnHerd::Flaeche(Arc::new(Blech), (1280, 720)));
            p
        }
        fn bild(&mut self, n: u8) {
            self.an(AnHerd::Programm(AnFenster::Bild(vec![n])));
        }
        fn taten(&self) -> String {
            std::mem::take(&mut *self.a.tat.lock().unwrap()).join(",")
        }
        fn weg(&mut self) {
            self.z.lauf.abgemeldet.fetch_add(1, Ordering::SeqCst);
            let (tx, rx) = mpsc::channel();
            self.an(AnHerd::FlaecheWeg(tx));
            rx.try_recv().expect("sofort bestätigt");
        }
    }

    #[test]
    fn takt_erst_mit_flaeche_und_je_bild_einer() {
        let mut p = Probe::neu(false);
        p.an(AnHerd::Programm(AnFenster::Fenster { titel: "T".into(), breite: 640.0, hoehe: 360.0, fuellen: false }));
        assert!(p.von.try_recv().is_err());
        p.an(AnHerd::Flaeche(Arc::new(Blech), (1280, 720)));
        assert!(p.von.try_recv().unwrap().contains("\"anzahl\":1"));
        p.jetzt += Duration::from_secs(1);
        p.an(AnHerd::Groesse(1280, 720));
        assert!(p.von.try_recv().is_err(), "erst das Bild, dann der nächste Takt");
        p.bild(7);
        assert_eq!(p.taten(), "schliesse,oeffne 1280x720,bild 7");
    }

    #[test]
    fn takt_ohne_bild_ist_erledigt_wenn_das_programm_wieder_wartet() {
        let mut p = Probe::offen(false);
        p.von.try_recv().unwrap();
        p.an(AnHerd::Wartet); // dafür war der erste Takt
        p.jetzt += Duration::from_secs(1);
        p.an(AnHerd::Groesse(1280, 720));
        assert!(p.von.try_recv().is_err(), "das Programm rechnet noch");
        p.an(AnHerd::Wartet); // Ananas gefangen, wieder backe()
        assert!(p.von.try_recv().unwrap().contains("\"anzahl\":"));
        // Ein Bild hat den nächsten Takt schon angefordert, bevor das Warten ankommt: kein zweiter
        p.bild(1);
        p.jetzt = Instant::now() + Duration::from_secs(1);
        p.an(AnHerd::Groesse(1280, 720));
        assert!(p.von.try_recv().is_ok());
        p.jetzt += Duration::from_secs(1);
        p.an(AnHerd::Wartet);
        assert!(p.von.try_recv().is_err());
    }

    #[test]
    fn flaeche_weg_verliert_weder_bild_noch_ressourcen() {
        let mut p = Probe::offen(false);
        p.von.try_recv().unwrap();
        p.taten();
        p.z.nachricht(AnHerd::Tun(Tun::Taste("Links".into(), true)), p.jetzt);
        p.weg();
        // das Bild zum letzten Takt kommt erst jetzt: liegen lassen
        p.bild(1);
        assert_eq!(p.taten(), "weg");
        p.jetzt += Duration::from_secs(30);
        p.an(AnHerd::Flaeche(Arc::new(Blech), (720, 1280)));
        assert_eq!(p.taten(), "flaeche 720x1280,bild 1");
        let t = p.von.try_recv().unwrap();
        assert!(t.contains("\"anzahl\":1"), "nichts nachholen: {}", t);
    }

    #[test]
    fn fehler_auf_einer_schon_weggenommenen_flaeche_beendet_nichts() {
        for beim in ["bild", "groesse", "flaeche", "oeffne"] {
            let mut p = if beim == "oeffne" { Probe::neu(false) } else { Probe::offen(false) };
            if beim == "oeffne" {
                p.an(AnHerd::Programm(AnFenster::Fenster { titel: "T".into(), breite: 640.0, hoehe: 360.0, fuellen: false }));
            } else {
                p.von.try_recv().unwrap();
            }
            // der UI-Faden hat abgemeldet und nicht länger gewartet; seine Nachricht liegt noch in der Schlange
            p.z.lauf.abgemeldet.fetch_add(1, Ordering::SeqCst);
            *p.a.stoerung.lock().unwrap() = true;
            match beim {
                "bild" => p.bild(1),
                "groesse" => p.an(AnHerd::Groesse(720, 1280)),
                _ => p.an(AnHerd::Flaeche(Arc::new(Blech), (720, 1280))),
            }
            *p.a.stoerung.lock().unwrap() = false;
            p.an(AnHerd::FlaecheWeg(mpsc::channel().0));
            assert!(p.von.try_recv().is_err() && !p.z.lauf.konsole.fehler_gemeldet(), "{}", beim);
            p.an(AnHerd::Flaeche(Arc::new(Blech), (1280, 720)));
            assert!(p.z.laeuft(), "{}", beim);
            // eine echte Störung bleibt eine
            if beim != "oeffne" && beim != "flaeche" {
                *p.a.stoerung.lock().unwrap() = true;
                p.bild(2);
                assert!(p.z.lauf.konsole.fehler_gemeldet());
                assert_eq!(std::iter::from_fn(|| p.von.try_recv().ok()).last().as_deref(), Some(GESCHLOSSEN));
            }
        }
    }

    #[test]
    fn verdeckt_kein_takt_und_tasten_los() {
        let mut p = Probe::offen(false);
        p.von.try_recv().unwrap();
        p.bild(1);
        p.jetzt = Instant::now() + Duration::from_millis(20);
        p.an(AnHerd::Tun(Tun::Taste("Links".into(), true)));
        assert!(p.von.try_recv().unwrap().contains("Links"));
        p.an(AnHerd::Sichtbar(false));
        p.bild(2);
        p.jetzt += Duration::from_secs(60);
        p.an(AnHerd::Groesse(1280, 720));
        assert!(p.von.try_recv().is_err());
        p.an(AnHerd::Sichtbar(true));
        assert_eq!(p.von.try_recv().unwrap(), "{\"typ\":\"takt\",\"anzahl\":1,\"tasten\":[],\"maus\":[0,0],\"knoepfe\":0}");
    }

    #[test]
    fn zeiger_in_spielfeld_koordinaten_auch_nach_dem_drehen() {
        let mut p = Probe::offen(false);
        p.von.try_recv().unwrap();
        p.an(AnHerd::Tun(Tun::Zeiger(640.0, 360.0)));
        assert_eq!(p.z.eingabe.maus, (320.0, 180.0));
        p.an(AnHerd::Groesse(640, 360));
        assert_eq!(p.z.eingabe.maus, (640.0, 360.0));
    }

    #[test]
    fn spaetes_bild_laesst_das_programm_schon_weiterrechnen() {
        let mut p = Probe::offen(false);
        p.von.try_recv().unwrap();
        // Anlauf: erst das erste Bild zeigen, dann den zweiten Takt
        p.jetzt += Duration::from_millis(300);
        p.z.nachricht(AnHerd::Programm(AnFenster::Bild(vec![1])), p.jetzt);
        assert!(p.von.try_recv().is_err());
        p.jetzt = Instant::now() + SCHRITT;
        p.an(AnHerd::Groesse(1280, 720));
        p.von.try_recv().unwrap();
        // Bild 2 kommt 20 ms später: Takt 3 ist fällig und wartet nicht aufs Zeichnen
        p.jetzt += Duration::from_millis(20);
        p.z.nachricht(AnHerd::Programm(AnFenster::Bild(vec![2])), p.jetzt);
        assert!(p.von.try_recv().unwrap().contains("\"anzahl\":1"));
        // bremst die Grafik, erst zeichnen
        *p.a.wartet.lock().unwrap() = Duration::from_millis(9);
        p.jetzt += Duration::from_millis(20);
        p.z.nachricht(AnHerd::Programm(AnFenster::Bild(vec![3])), p.jetzt);
        assert!(p.von.try_recv().is_err());
        p.z.weiter(p.jetzt);
        assert!(p.von.try_recv().is_ok());
        assert!(p.taten().ends_with("bild 1,bild 2,bild 3"));
    }

    #[test]
    fn frueher_takt_traegt_die_eingabe_hinter_dem_bild() {
        let mut p = Probe::offen(false);
        p.von.try_recv().unwrap();
        p.bild(1);
        std::thread::sleep(SCHRITT * 2);
        p.z.weiter(Instant::now());
        p.von.try_recv().unwrap();
        std::thread::sleep(SCHRITT * 2);
        let (tx, rx) = mpsc::channel();
        tx.send(AnHerd::Tun(Tun::Taste("Links".into(), true))).unwrap();
        p.z.stapel(AnHerd::Programm(AnFenster::Bild(vec![2])), &rx);
        assert!(p.von.try_recv().unwrap().contains("Links"));
    }

    #[test]
    fn fuellen_meldet_jede_neue_groesse() {
        let mut p = Probe::offen(false);
        while p.von.try_recv().is_ok() {}
        p.an(AnHerd::Programm(AnFenster::Fenster { titel: "T".into(), breite: 360.0, hoehe: 640.0, fuellen: true }));
        let alle = |p: &Probe| std::iter::from_fn(|| p.von.try_recv().ok()).collect::<Vec<_>>().concat();
        let erste = alle(&p);
        assert!(erste.contains("\"feld\":["), "gleich mit dem ersten Takt: {}", erste);
        p.bild(1);
        p.jetzt += Duration::from_secs(1);
        p.an(AnHerd::Groesse(1080, 2340));
        p.bild(2);
        p.jetzt += Duration::from_secs(1);
        p.an(AnHerd::Groesse(1080, 2340));
        assert!(alle(&p).contains("\"feld\":[360,780]"));
        assert_eq!(std::iter::from_fn(|| p.z.lauf.post.nimm()).filter(|n| n.art == art::FELD).last().unwrap().text, "0");
    }

    #[test]
    fn ruckelt_es_wird_die_3d_szene_groeber() {
        let mut p = Probe::offen(false);
        assert_eq!(*p.a.pixel.lock().unwrap(), crate::regler::START);
        for i in 0..90 {
            p.jetzt += Duration::from_millis(33);
            p.bild(i);
        }
        assert!(*p.a.pixel.lock().unwrap() < crate::regler::START, "30 Bilder je Sekunde sind zu wenig");
        // eine Pause ist kein Ruckeln
        let vorher = *p.a.pixel.lock().unwrap();
        p.an(AnHerd::Sichtbar(false));
        p.jetzt += Duration::from_secs(2);
        p.an(AnHerd::Sichtbar(true));
        p.jetzt += Duration::from_millis(20);
        p.bild(0);
        assert_eq!(*p.a.pixel.lock().unwrap(), vorher);
    }

    #[test]
    fn ohne_stimmung_beginnt_es_in_voller_aufloesung() {
        let mut p = Probe::offen(false);
        *p.a.voll.lock().unwrap() = Some(921_600.0);
        p.bild(0);
        assert_eq!(*p.a.pixel.lock().unwrap(), 921_600.0);
        for i in 0..90 {
            p.jetzt += Duration::from_millis(33);
            p.bild(i);
        }
        assert!(*p.a.pixel.lock().unwrap() < 921_600.0, "und wird kleiner, wenn es ruckelt");
    }

    #[test]
    fn die_ansicht_erfaehrt_spielfeld_titel_und_mausfang() {
        let mut p = Probe::neu(false);
        p.z.springen = true;
        p.an(AnHerd::Programm(AnFenster::Mausfang(true)));
        p.an(AnHerd::Programm(AnFenster::Fenster { titel: "T".into(), breite: 1280.0, hoehe: 640.0, fuellen: false }));
        let stand = |p: &Probe| -> Vec<(i32, i64, String)> {
            std::iter::from_fn(|| p.z.lauf.post.nimm()).filter(|n| n.art >= 200).map(|n| (n.art, n.zahl, n.text)).collect()
        };
        assert_eq!(stand(&p), [(art::MAUSFANG, 2, "".into()), (art::FELD, 0, "2".into()), (art::TITEL, 0, "T".into())]);
        // neue Activity
        p.an(AnHerd::Verbinde);
        assert_eq!(stand(&p), [(art::FELD, 0, "2".into()), (art::TITEL, 0, "T".into()), (art::MAUSFANG, 2, "".into())]);
        p.an(AnHerd::Programm(AnFenster::Mausfang(false)));
        assert_eq!(stand(&p), [(art::MAUSFANG, 0, "".into())]);
        // nein und ja, bevor die Ansicht nachsieht: Sie muss das Nein sehen, sonst meldete die Steuerung den Fang nie wieder
        p.an(AnHerd::Programm(AnFenster::Mausfang(true)));
        assert_eq!(stand(&p), [(art::MAUSFANG, 2, "".into())]);
        p.an(AnHerd::Programm(AnFenster::Mausfang(false)));
        p.an(AnHerd::Programm(AnFenster::Mausfang(true)));
        assert_eq!(stand(&p), [(art::MAUSFANG, 0, "".into()), (art::MAUSFANG, 2, "".into())]);
    }

    #[test]
    fn vulkan_vor_opengl_ausser_es_waere_nur_der_prozessor() {
        use DeviceType::{Cpu, IntegratedGpu, Other};
        const V: [Backends; 2] = [Backends::VULKAN, Backends::GL];
        const G: [Backends; 2] = [Backends::GL, Backends::VULKAN];
        for (vulkan, gl, soll) in [(vec![IntegratedGpu], vec![Other], V), (vec![Cpu], vec![Other], G), (vec![Cpu], vec![Cpu], V), (vec![], vec![Other], G)] {
            assert_eq!(reihenfolge(&vulkan, || gl.clone()), soll, "{:?} {:?}", vulkan, gl);
        }
        assert_eq!(reihenfolge(&[IntegratedGpu], || panic!("OpenGL ES gar nicht erst laden")), V);
    }

    #[test]
    fn zurueck_sendet_einmal_geschlossen() {
        let mut p = Probe::offen(false);
        p.von.try_recv().unwrap();
        p.an(AnHerd::Schliessen);
        p.an(AnHerd::Schliessen);
        assert_eq!(p.von.try_recv().as_deref(), Ok(GESCHLOSSEN));
        assert!(p.von.try_recv().is_err());
    }

    #[test]
    fn ohne_grafik_meldung_statt_schwarz() {
        let p = Probe::offen(true);
        assert!(p.z.lauf.konsole.fehler_gemeldet());
        assert_eq!(p.von.try_recv().as_deref(), Ok(GESCHLOSSEN));
        assert!(std::iter::from_fn(|| p.z.lauf.post.nimm()).any(|n| (n.art, n.zahl) == (art::ENDE, crate::lauf::ABBRUCH as i64)));
    }
}
