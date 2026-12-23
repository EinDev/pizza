//! Herd: Ablauf des Herd-Fadens. Er besitzt Glut, Takt-Uhr und Eingabezustand; alle anderen Fäden schicken ihm [`AnHerd`].
//!
//! Ein Takt wird nur angefordert, solange Fenster, Fläche und App sichtbar sind; sonst wartet das Programm in `herd_warte`, bis es
//! weitergeht ([`Taktgeber::weiter`], ohne Nachholen). Bildpakete sind Deltas: keines geht verloren, auch ohne Fläche nicht.
//! Geht nur die Fläche weg (App verdeckt, gedreht), behält die Glut Gerät und Ressourcen und bekommt später eine neue.

use std::collections::VecDeque;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::time::Instant;

use herd_glut::{Adapter, FensterHandle, Glut, Optionen as GlutOptionen, Ziel};
use pizzahost::herd_fenster::{spielfeld_punkt, AnFenster, Eingabe, Taktgeber, GESCHLOSSEN};

use crate::lauf::{Ansicht, Lauf};
use crate::post::art;

/// Meldung ohne nutzbaren Grafiktreiber (Android-Fassung von `anzeige::HERD_KEINE_GRAFIK`).
pub const KEINE_GRAFIK: &str = "Dieses Programm braucht für sein Herd-Fenster Vulkan oder OpenGL ES 3. Das Gerät bietet beides nicht in der nötigen Form an.";

/// Eingabe des Nutzers; Punkte in Gerätepixeln der Fläche.
#[derive(Clone, Debug, PartialEq)]
pub enum Tun {
    /// Taste mit deutschem Namen (K-110) gedrückt oder losgelassen
    Taste(String, bool),
    /// Zeiger bzw. Finger steht hier
    Zeiger(f64, f64),
    /// Knopf 1 links, 2 rechts, 4 Mitte (Finger = 1)
    Knopf(u32, bool),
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
    /// neue Fläche mit Größe in Gerätepixeln (ersetzt eine vorhandene)
    Flaeche(Arc<dyn FensterHandle>, (u32, u32)),
    Groesse(u32, u32),
    /// Die Fläche geht gleich weg; geantwortet wird, wenn niemand mehr darauf zeichnet
    FlaecheWeg(Sender<()>),
    Sichtbar(bool),
    /// Neue Ansicht: Titel und Mausfang noch einmal melden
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
    fn groesse(&mut self, breite: u32, hoehe: u32);
    fn bild(&mut self, paket: &[u8]) -> Result<(), String>;
    fn schliesse(&mut self);
}

/// Die Glut (wgpu: Vulkan, sonst OpenGL ES) mit den Sparregeln der Handy-Ansicht des Playgrounds.
#[derive(Default)]
pub struct GlutGrafik(Option<Glut>);

impl Grafik for GlutGrafik {
    fn oeffne(&mut self, fenster: Arc<dyn FensterHandle>, (breite, hoehe): (u32, u32)) -> Result<(), String> {
        self.0 = None;
        let mut opt = GlutOptionen { adapter: Adapter::Gpu, msaa: 1, vsync: true, sparsam: true, ..Default::default() };
        let g = Glut::neu(Ziel::Fenster { fenster: fenster.clone(), breite, hoehe }, &opt).or_else(|e1| {
            opt.adapter = Adapter::Software;
            Glut::neu(Ziel::Fenster { fenster, breite, hoehe }, &opt).map_err(|e2| format!("{}; {}", e1, e2))
        })?;
        let i = g.adapter_info();
        println!("Herd: {} ({:?})", i.name, i.backend);
        self.0 = Some(g);
        Ok(())
    }
    fn flaeche(&mut self, f: Arc<dyn FensterHandle>, (b, h): (u32, u32)) -> Result<(), String> {
        self.0.as_mut().map_or(Ok(()), |g| g.flaeche_setzen(f, b, h).map_err(|e| e.to_string()))
    }
    fn flaeche_weg(&mut self) {
        if let Some(g) = &mut self.0 {
            g.flaeche_loesen();
        }
    }
    fn groesse(&mut self, breite: u32, hoehe: u32) {
        if let Some(g) = &mut self.0 {
            g.groesse(breite, hoehe);
        }
    }
    fn bild(&mut self, paket: &[u8]) -> Result<(), String> {
        self.0.as_mut().map_or(Ok(()), |g| g.bild(paket).map(|_| ()).map_err(|e| e.to_string()))
    }
    fn schliesse(&mut self) {
        self.0 = None;
    }
}

pub struct Zeichner<G: Grafik> {
    lauf: Arc<Lauf>,
    /// Ereignisse ans Programm (`herd_warte`)
    von: Sender<String>,
    grafik: G,
    flaeche: Option<(Arc<dyn FensterHandle>, (u32, u32))>,
    sichtbar: bool,
    /// Das Programm hat ein Fenster offen
    offen: bool,
    /// … und die Grafik dazu steht
    bereit: bool,
    feld: (f64, f64),
    titel: String,
    /// `herd.mausFangen`: Wunsch des Programms
    fang: bool,
    takt: Taktgeber,
    eingabe: Eingabe,
    zeiger: Option<(f64, f64)>,
    pakete: VecDeque<Vec<u8>>,
    /// Takt angefordert, Bild noch nicht da
    ausstehend: bool,
    gezeigt: bool,
    /// Lief es zuletzt? (Übergänge: loslassen bzw. ohne Nachholen weiter)
    lief: bool,
}

impl<G: Grafik> Zeichner<G> {
    pub fn neu(lauf: Arc<Lauf>, von: Sender<String>, grafik: G) -> Self {
        Zeichner {
            lauf,
            von,
            grafik,
            flaeche: None,
            sichtbar: true,
            offen: false,
            bereit: false,
            feld: (640.0, 360.0),
            titel: String::new(),
            fang: false,
            takt: Taktgeber::default(),
            eingabe: Eingabe::default(),
            zeiger: None,
            pakete: VecDeque::new(),
            ausstehend: false,
            gezeigt: false,
            lief: false,
        }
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
                Ok(n) => {
                    self.nachricht(n);
                    // alles Wartende zuerst: der nächste Takt soll die neueste Eingabe tragen
                    while let Ok(n) = rx.try_recv() {
                        self.nachricht(n);
                    }
                }
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            self.weiter(Instant::now());
        }
    }

    fn laeuft(&self) -> bool {
        self.offen && self.bereit && self.sichtbar && self.flaeche.is_some()
    }

    fn nachricht(&mut self, n: AnHerd) {
        match n {
            AnHerd::Programm(AnFenster::Fenster { titel, breite, hoehe }) => {
                self.schliesse();
                self.offen = true;
                self.feld = (breite.max(1.0), hoehe.max(1.0));
                self.takt.zuruecksetzen();
                self.eingabe = Eingabe::default();
                (self.ausstehend, self.gezeigt, self.lief) = (false, false, false);
                self.titel = titel;
                self.lauf.post.sende_stand(art::TITEL, 0, self.titel.clone());
                self.lauf.fenster(Ansicht::Herd, true);
                self.oeffne();
            }
            AnHerd::Programm(AnFenster::Bild(p)) => {
                self.ausstehend = false;
                if self.offen {
                    self.pakete.push_back(p);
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
                self.lauf.post.sende_stand(art::MAUSFANG, an as i64, "");
            }
            AnHerd::Verbinde => {
                if self.offen {
                    self.lauf.post.sende_stand(art::TITEL, 0, self.titel.clone());
                }
                self.lauf.post.sende_stand(art::MAUSFANG, self.fang as i64, "");
            }
            // das Ende meldet der Programm-Faden selbst (`Lauf::fertig`)
            AnHerd::Programm(AnFenster::Fertig(_)) => {}
            AnHerd::Flaeche(f, groesse) => {
                self.flaeche = Some((f.clone(), groesse));
                if !self.bereit {
                    self.oeffne();
                } else if let Err(e) = self.grafik.flaeche(f, groesse) {
                    self.keine_grafik(&e);
                }
                self.zeichne();
            }
            AnHerd::Groesse(b, h) => {
                if let Some((_, g)) = &mut self.flaeche {
                    if *g != (b, h) {
                        *g = (b, h);
                        self.grafik.groesse(b, h);
                    }
                }
                self.maus();
            }
            AnHerd::FlaecheWeg(weg) => {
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
                    let _ = self.von.send(GESCHLOSSEN.to_string());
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
            Tun::Bewegung(dx, dy) => self.eingabe.bewegung(dx, dy),
            Tun::Rad(r) => self.eingabe.rad(r),
            Tun::Gefangen(an) => self.eingabe.gefangen = an,
            Tun::Loslassen => self.eingabe.loslassen(),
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
                Err(e) => self.keine_grafik(&e),
            }
        }
    }

    fn keine_grafik(&mut self, detail: &str) {
        eprintln!("detail: {}", detail);
        self.schliesse();
        self.lauf.abbruch(KEINE_GRAFIK);
        let _ = self.von.send(GESCHLOSSEN.to_string());
    }

    fn zeichne(&mut self) {
        if !self.laeuft() {
            return;
        }
        while let Some(p) = self.pakete.pop_front() {
            if let Err(e) = self.grafik.bild(&p) {
                // wie im Fenster der EXE: Meldung, Fenster zu, das Programm bekommt `geschlossen`
                self.lauf.konsole.fehlermeldung(&format!("Der Herd konnte nicht zeichnen: {}", e));
                self.schliesse();
                let _ = self.von.send(GESCHLOSSEN.to_string());
                return;
            }
            if !std::mem::replace(&mut self.gezeigt, true) {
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
            if laeuft {
                self.takt.weiter(jetzt);
            } else {
                self.eingabe.loslassen();
            }
        }
        if !laeuft || self.ausstehend {
            return;
        }
        if let Some(n) = self.takt.anfordern(jetzt) {
            self.ausstehend = self.von.send(self.eingabe.takt_json(n)).is_ok();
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
        pub tat: Arc<Mutex<Vec<String>>>,
        pub kaputt: bool,
    }
    impl Attrappe {
        pub fn neu() -> Attrappe {
            Attrappe::default()
        }
        fn t(&self, s: String) {
            self.tat.lock().unwrap().push(s);
        }
    }
    impl Grafik for Attrappe {
        fn oeffne(&mut self, _: Arc<dyn FensterHandle>, g: (u32, u32)) -> Result<(), String> {
            self.t(format!("oeffne {}x{}", g.0, g.1));
            if self.kaputt { Err("kein Vulkan".into()) } else { Ok(()) }
        }
        fn flaeche(&mut self, _: Arc<dyn FensterHandle>, g: (u32, u32)) -> Result<(), String> {
            self.t(format!("flaeche {}x{}", g.0, g.1));
            Ok(())
        }
        fn flaeche_weg(&mut self) {
            self.t("weg".into());
        }
        fn groesse(&mut self, b: u32, h: u32) {
            self.t(format!("groesse {}x{}", b, h));
        }
        fn bild(&mut self, p: &[u8]) -> Result<(), String> {
            self.t(format!("bild {}", p[0]));
            Ok(())
        }
        fn schliesse(&mut self) {
            self.t("schliesse".into());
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
    use std::sync::mpsc;
    use std::time::Duration;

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
            self.z.nachricht(n);
            self.z.weiter(self.jetzt);
        }
        fn offen(kaputt: bool) -> Probe {
            let mut p = Probe::neu(kaputt);
            p.an(AnHerd::Programm(AnFenster::Fenster { titel: "T".into(), breite: 640.0, hoehe: 360.0 }));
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
            let (tx, rx) = mpsc::channel();
            self.an(AnHerd::FlaecheWeg(tx));
            rx.try_recv().expect("sofort bestätigt");
        }
    }

    #[test]
    fn takt_erst_mit_flaeche_und_je_bild_einer() {
        let mut p = Probe::neu(false);
        p.an(AnHerd::Programm(AnFenster::Fenster { titel: "T".into(), breite: 640.0, hoehe: 360.0 }));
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
    fn flaeche_weg_verliert_weder_bild_noch_ressourcen() {
        let mut p = Probe::offen(false);
        p.von.try_recv().unwrap();
        p.taten();
        p.z.nachricht(AnHerd::Tun(Tun::Taste("Links".into(), true)));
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
