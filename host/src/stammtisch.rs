//! Stammtisch (SPEC §19, K-204; HOST-ABI §2, Gruppe `stammtisch`): das Rohr zwischen Programm und Dienst. Die Raumlogik steckt im
//! Programm; hier gehen nur Befehle hinaus (`verbinde`, `sende`, `trenne`) und Ereignisse herein (`verbunden`, `getrennt`, `fehlt`,
//! `dienst`). Gegenstück im Browser: `ui/src/stammtisch.js` – gleiche Fristen, gleiche Grenzen.
//!
//! Die Adresse kommt nie aus dem Programm selbst, sondern aus dem Wasm-Abschnitt [`ABSCHNITT`], den der Export im Playground aus seiner
//! eigenen Herkunft schreibt, oder von `--stammtisch=<adresse>` bzw. `PIZZA_STAMMTISCH`.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

#[cfg(feature = "stammtisch")]
use crate::laufen::json_feld;

/// Wasm-Abschnitt mit der Adresse des Dienstes (`wss://…/api/stammtisch`, UTF-8).
pub const ABSCHNITT: &str = "pizza-stammtisch";

/// Adresse aus dem Programm, falls dort eine brauchbare steht.
pub fn adresse_aus(pkarton: &[u8]) -> Option<String> {
    let t = std::str::from_utf8(crate::karton::abschnitt(pkarton, ABSCHNITT)?).ok()?;
    adresse_gueltig(t).then(|| t.to_string())
}

/// `ws://` oder `wss://` mit Host, ohne Leer- und Steuerzeichen und ohne Zugangsdaten.
pub fn adresse_gueltig(a: &str) -> bool {
    let Some(rest) = a.strip_prefix("wss://").or_else(|| a.strip_prefix("ws://")) else { return false };
    let host = rest.split(['/', '?']).next().unwrap_or("");
    a.len() <= 2000 && !host.is_empty() && !host.starts_with(':') && !host.contains('@') && a.bytes().all(|b| b.is_ascii_graphic() && b != b'#')
}

/// Ereignisse für das Programm. `wartet`: Es steht in `ui_warte` und will geweckt werden, sobald etwas kommt.
#[derive(Default)]
struct Eingang {
    schlange: Mutex<Schlange>,
    wartet: AtomicBool,
    wecker: Mutex<Option<Wecker>>,
}
type Wecker = Box<dyn Fn() + Send>;

#[derive(Default)]
struct Schlange {
    /// (vom Dienst?, JSON)
    e: VecDeque<(bool, String)>,
    bytes: usize,
}

/// Auch nach einer Panik in einem anderen Faden weiterlesen: Die Daten hier sind nach jedem Schritt vollständig.
fn sperre<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl Eingang {
    #[cfg_attr(not(feature = "stammtisch"), allow(dead_code))]
    fn lege(&self, dienst: bool, json: String) -> usize {
        let bytes = {
            let mut s = sperre(&self.schlange);
            s.bytes += json.len();
            s.e.push_back((dienst, json));
            s.bytes
        };
        self.wecke();
        bytes
    }

    #[cfg_attr(not(feature = "stammtisch"), allow(dead_code))]
    fn nimm(&self) -> Option<String> {
        let mut s = sperre(&self.schlange);
        let (_, t) = s.e.pop_front()?;
        s.bytes -= t.len();
        Some(t)
    }

    /// Nach einem Abbruch kommt der ganze Raum neu – was noch wartet, ist überholt.
    #[cfg(feature = "stammtisch")]
    fn verwerfe_dienst(&self) {
        let mut s = sperre(&self.schlange);
        s.e.retain(|(dienst, _)| !dienst);
        s.bytes = s.e.iter().map(|(_, t)| t.len()).sum();
    }

    fn wecke(&self) {
        if self.wartet.swap(false, Ordering::SeqCst) {
            if let Some(w) = &*sperre(&self.wecker) {
                w();
            }
        }
    }
}

/// Die Anbindung eines Laufs (`Optionen.stammtisch`).
pub struct Stammtisch {
    eingang: Arc<Eingang>,
    art: Art,
}

enum Art {
    /// Tests (`--stammtisch-ereignisse`): vorgegebene Ereignisse, `None` = beim Abholen gerade nichts.
    Vorgabe(VecDeque<Option<String>>),
    #[cfg(feature = "stammtisch")]
    Netz(netz::Netz),
}

impl std::fmt::Debug for Stammtisch {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Stammtisch")
    }
}

impl Stammtisch {
    pub fn vorgabe(ereignisse: impl IntoIterator<Item = Option<String>>) -> Self {
        Stammtisch { eingang: Arc::default(), art: Art::Vorgabe(ereignisse.into_iter().collect()) }
    }

    /// Echter Dienst; `None`, wenn die Adresse unbrauchbar ist.
    #[cfg(feature = "stammtisch")]
    pub fn netz(adresse: &str, zeiten: Zeiten) -> Option<Self> {
        adresse_gueltig(adresse).then(|| {
            let eingang = Arc::<Eingang>::default();
            Stammtisch { art: Art::Netz(netz::Netz::neu(adresse.to_string(), zeiten, eingang.clone())), eingang }
        })
    }

    pub(crate) fn vorgegeben(&self) -> bool {
        matches!(self.art, Art::Vorgabe(_))
    }

    /// Befehl des Programms (JSON).
    pub(crate) fn befehl(&mut self, _json: &str) {
        match &mut self.art {
            Art::Vorgabe(_) => {}
            #[cfg(feature = "stammtisch")]
            Art::Netz(n) => n.befehl(_json),
        }
    }

    /// Nächstes Ereignis, ohne zu warten.
    pub(crate) fn naechstes(&mut self) -> Option<String> {
        match &mut self.art {
            Art::Vorgabe(v) => v.pop_front().flatten(),
            #[cfg(feature = "stammtisch")]
            Art::Netz(_) => self.eingang.nimm(),
        }
    }

    /// Weckt das Theke-Fenster: Es soll `{"typ":"stammtisch"}` hinter seine Ereignisse legen.
    pub(crate) fn wecker(&self, w: Box<dyn Fn() + Send>) {
        *sperre(&self.eingang.wecker) = Some(w);
    }

    /// Das Programm wartet gleich auf das nächste Fenster-Ereignis (`true`) bzw. hat eines (`false`).
    pub(crate) fn wartet(&self, d: bool) {
        self.eingang.wartet.store(d, Ordering::SeqCst);
        // Kam inzwischen etwas, hat es noch niemanden geweckt
        if d && !sperre(&self.eingang.schlange).e.is_empty() {
            self.eingang.wecke();
        }
    }

    /// Ende des Laufs: Raum verlassen, vorher Geschicktes noch ausliefern (kurz begrenzt).
    pub(crate) fn ende(self) {
        *sperre(&self.eingang.wecker) = None;
        #[cfg(feature = "stammtisch")]
        if let Art::Netz(n) = self.art {
            n.ende();
        }
    }
}

/// Fristen (wie `ZEITEN` in `ui/src/stammtisch.js`); Tests verkürzen sie.
#[cfg(feature = "stammtisch")]
#[derive(Clone, Copy, Debug)]
pub struct Zeiten {
    pub erster_versuch: std::time::Duration,
    pub laengste_pause: std::time::Duration,
    pub versuche: u32,
    pub oeffnen: std::time::Duration,
    pub stille: std::time::Duration,
    pub stabil: std::time::Duration,
}

#[cfg(feature = "stammtisch")]
impl Default for Zeiten {
    fn default() -> Self {
        use std::time::Duration as D;
        Zeiten {
            erster_versuch: D::from_millis(500),
            laengste_pause: D::from_secs(8),
            versuche: 4,
            oeffnen: D::from_secs(10),
            stille: D::from_secs(50),
            stabil: D::from_secs(10),
        }
    }
}

#[cfg(feature = "stammtisch")]
mod netz {
    use super::*;
    use std::net::{TcpStream, ToSocketAddrs};
    use std::sync::Condvar;
    use std::time::{Duration, Instant};

    use polling::{Event, Events, Poller};
    use tungstenite::client::IntoClientRequest;
    use tungstenite::protocol::{frame::coding::CloseCode, CloseFrame, WebSocketConfig};
    use tungstenite::stream::MaybeTlsStream;
    use tungstenite::{Error, Message, WebSocket};

    const STAU_HIN: usize = 8 * 1024 * 1024;
    const STAU_HER: usize = 16 * 1024 * 1024;
    /// Größte Nachricht des Dienstes: ein voller Raum passt mehrfach hinein.
    const NACHRICHT_MAX: usize = 4 * 1024 * 1024;
    /// So lange darf das Verabschieden dauern.
    const ABSCHIED: Duration = Duration::from_secs(2);

    type Draht = WebSocket<MaybeTlsStream<TcpStream>>;

    pub(super) struct Netz {
        adresse: String,
        zeiten: Zeiten,
        eingang: Arc<Eingang>,
        leitung: Option<Arc<Leitung>>,
    }

    /// Eine Verbindung aus Sicht des Programms (`nr`), über Abbrüche hinweg; ihr gehört ein Faden.
    struct Leitung {
        nr: u64,
        z: Mutex<Hinaus>,
        geaendert: Condvar,
        poller: Poller,
    }

    #[derive(Default)]
    struct Hinaus {
        /// steht die Verbindung? Nur dann nimmt sie Nachrichten an (sonst schickt das Programm nach der Rückkehr alles neu)
        offen: bool,
        schlange: VecDeque<String>,
        bytes: usize,
        /// `trenne` oder Ende des Laufs
        schluss: bool,
        fertig: bool,
    }

    impl Netz {
        pub fn neu(adresse: String, zeiten: Zeiten, eingang: Arc<Eingang>) -> Self {
            Netz { adresse, zeiten, eingang, leitung: None }
        }

        pub fn befehl(&mut self, json: &str) {
            let nr = json_feld(json, "nr").and_then(|n| n.parse::<u64>().ok());
            let (Some(tu), Some(nr)) = (json_feld(json, "tu"), nr) else { return };
            if tu == "\"verbinde\"" {
                self.trenne();
                self.leitung = Leitung::starte(nr, self.adresse.clone(), self.zeiten, self.eingang.clone());
                if self.leitung.is_none() {
                    self.eingang.lege(false, ereignis("fehlt", nr));
                }
                return;
            }
            let Some(l) = self.leitung.as_ref().filter(|l| l.nr == nr) else { return };
            match (tu, json_feld(json, "n")) {
                ("\"trenne\"", _) => drop(self.trenne()),
                ("\"sende\"", Some(n)) => l.sende(n),
                _ => {}
            }
        }

        fn trenne(&mut self) -> Option<Arc<Leitung>> {
            let l = self.leitung.take()?;
            sperre(&l.z).schluss = true;
            l.wecke();
            Some(l)
        }

        pub fn ende(mut self) {
            let Some(l) = self.trenne() else { return };
            // Der Prozess endet gleich: warten, bis das Letzte draußen ist. Steht gerade keine Verbindung, gibt es nichts zu sagen.
            let _ = l.geaendert.wait_timeout_while(sperre(&l.z), ABSCHIED, |z| z.offen && !z.fertig);
        }
    }

    fn ereignis(typ: &str, nr: u64) -> String {
        format!("{{\"typ\":\"{typ}\",\"nr\":{nr}}}")
    }

    impl Leitung {
        fn starte(nr: u64, adresse: String, zeiten: Zeiten, eingang: Arc<Eingang>) -> Option<Arc<Self>> {
            let l = Arc::new(Leitung { nr, z: Mutex::default(), geaendert: Condvar::new(), poller: Poller::new().ok()? });
            let l2 = l.clone();
            std::thread::Builder::new().name("pizza-stammtisch".into()).spawn(move || l2.halte(&adresse, zeiten, &eingang)).ok()?;
            Some(l)
        }

        fn wecke(&self) {
            self.geaendert.notify_all();
            let _ = self.poller.notify();
        }

        fn sende(&self, n: &str) {
            let mut z = sperre(&self.z);
            if z.offen {
                z.bytes += n.len();
                z.schlange.push_back(n.to_string());
                drop(z);
                let _ = self.poller.notify();
            }
        }

        fn schluss(&self) -> bool {
            sperre(&self.z).schluss
        }

        /// Faden der Leitung: verbinden, reden, nach einem Abbruch wiederkommen.
        fn halte(&self, adresse: &str, zeiten: Zeiten, eingang: &Eingang) {
            let (mut pause, mut versuche, mut je) = (zeiten.erster_versuch, 0u32, false);
            while !self.schluss() {
                if let Some(mut draht) = oeffne(adresse, zeiten.oeffnen) {
                    je = true;
                    let seit = Instant::now();
                    let offen = {
                        let mut z = sperre(&self.z);
                        z.offen = !z.schluss;
                        z.offen
                    };
                    if offen {
                        eingang.lege(false, ereignis("verbunden", self.nr));
                    }
                    self.rede(&mut draht, zeiten.stille, eingang);
                    let _ = self.poller.delete(tcp(&draht));
                    let mut z = sperre(&self.z);
                    (z.offen, z.bytes) = (false, 0);
                    z.schlange.clear();
                    if z.schluss {
                        break;
                    }
                    drop(z);
                    eingang.lege(false, ereignis("getrennt", self.nr));
                    if seit.elapsed() >= zeiten.stabil {
                        pause = zeiten.erster_versuch;
                    }
                }
                versuche += 1;
                if !je && versuche >= zeiten.versuche {
                    if !self.schluss() {
                        eingang.lege(false, ereignis("fehlt", self.nr));
                    }
                    break;
                }
                // etwas gestreut: Nach einem Neustart des Dienstes kommen nicht alle im selben Augenblick
                let streu = 0.8 + 0.4 * (crate::laufen::echte_saat() / u32::MAX as f64);
                let _ = self.geaendert.wait_timeout_while(sperre(&self.z), pause.mul_f64(streu), |z| !z.schluss);
                pause = (pause * 2).min(zeiten.laengste_pause);
            }
            sperre(&self.z).fertig = true;
            self.geaendert.notify_all();
        }

        /// Bis zum Abbruch, zu langer Stille oder `trenne`.
        fn rede(&self, draht: &mut Draht, stille: Duration, eingang: &Eingang) {
            // SAFETY: `halte` nimmt den Socket wieder aus dem Poller, bevor er geschlossen wird.
            if tcp(draht).set_nonblocking(true).is_err() || unsafe { self.poller.add(tcp(draht), Event::none(1)) }.is_err() {
                return;
            }
            let (mut gehoert, mut abschied, mut ereignisse) = (Instant::now(), None::<Instant>, Events::new());
            loop {
                // Erst hinaus: Schreiben kann nebenbei lesen (TLS), darum zuletzt lesen, bis nichts mehr da ist.
                let (neu, schluss) = {
                    let mut z = sperre(&self.z);
                    if z.bytes > STAU_HIN && !z.schluss {
                        return;
                    }
                    z.bytes = 0;
                    (std::mem::take(&mut z.schlange), z.schluss)
                };
                for n in neu {
                    // `WouldBlock`: liegt schon im Schreibpuffer
                    match draht.write(Message::text(n)) {
                        Ok(()) => {}
                        Err(e) if blockiert(&e) => {}
                        Err(_) => return,
                    }
                }
                if schluss && abschied.is_none() {
                    abschied = Some(Instant::now() + ABSCHIED);
                    match draht.close(Some(CloseFrame { code: CloseCode::Normal, reason: "".into() })) {
                        Err(e) if !blockiert(&e) => return,
                        _ => {}
                    }
                }
                let stau = match draht.flush() {
                    Ok(()) => false,
                    Err(e) if blockiert(&e) => true,
                    Err(_) => return,
                };
                let mut gelesen = false;
                loop {
                    match draht.read() {
                        Ok(m) => {
                            gelesen = true;
                            gehoert = Instant::now();
                            if let (Message::Text(t), false) = (&m, schluss) {
                                if !self.annehmen(t, eingang) {
                                    return;
                                }
                            }
                        }
                        Err(e) if blockiert(&e) => break,
                        Err(_) => return, // auch: ordentlich geschlossen
                    }
                }
                if gelesen {
                    continue;
                }
                let bis = abschied.unwrap_or(gehoert + stille);
                let rest = bis.saturating_duration_since(Instant::now());
                if rest.is_zero() {
                    return;
                }
                let will = Event::new(1, true, stau);
                if self.poller.modify(tcp(draht), will).is_err() {
                    return;
                }
                ereignisse.clear();
                match self.poller.wait(&mut ereignisse, Some(rest)) {
                    Err(e) if e.kind() != std::io::ErrorKind::Interrupted => return,
                    _ => {}
                }
            }
        }

        /// `false`: Das Programm kommt nicht nach – neu verbinden, dann bekommt es den Raum in einem Stück.
        fn annehmen(&self, text: &str, eingang: &Eingang) -> bool {
            match json_feld(text, "typ") {
                None | Some("\"puls\"") => true,
                Some(_) => {
                    let bytes = eingang.lege(true, format!("{{\"typ\":\"dienst\",\"nr\":{},\"n\":{}}}", self.nr, text));
                    if bytes > STAU_HER {
                        eingang.verwerfe_dienst();
                    }
                    bytes <= STAU_HER
                }
            }
        }
    }

    fn blockiert(e: &Error) -> bool {
        matches!(e, Error::Io(e) if e.kind() == std::io::ErrorKind::WouldBlock)
    }

    fn tcp(d: &Draht) -> &TcpStream {
        match d.get_ref() {
            MaybeTlsStream::Plain(s) => s,
            #[cfg(target_os = "linux")]
            MaybeTlsStream::Rustls(s) => s.get_ref(),
            #[cfg(not(target_os = "linux"))]
            MaybeTlsStream::NativeTls(s) => s.get_ref(),
            _ => unreachable!("unbekannte Verschlüsselung"),
        }
    }

    /// Verbindung samt TLS und Handschlag, höchstens etwa `frist`. Kein `Origin` – daran erkennt der Dienst native Programme.
    fn oeffne(adresse: &str, frist: Duration) -> Option<Draht> {
        let bis = Instant::now() + frist;
        let anfrage = adresse.into_client_request().ok()?;
        let uri = anfrage.uri();
        let port = uri.port_u16().unwrap_or(if uri.scheme_str() == Some("wss") { 443 } else { 80 });
        let host = uri.host()?.trim_start_matches('[').trim_end_matches(']').to_string();
        let ziele: Vec<_> = (host.as_str(), port).to_socket_addrs().ok()?.take(6).collect();
        let mut strom = None;
        for (i, z) in ziele.iter().enumerate() {
            // Ein Host mit totem IPv6 darf nicht die ganze Frist verbrauchen
            let rest = bis.saturating_duration_since(Instant::now()) / (ziele.len() - i) as u32;
            if rest.is_zero() {
                break;
            }
            if let Ok(s) = TcpStream::connect_timeout(z, rest) {
                strom = Some(s);
                break;
            }
        }
        let strom = strom?;
        let rest = bis.saturating_duration_since(Instant::now()).max(Duration::from_millis(100));
        strom.set_read_timeout(Some(rest)).ok()?;
        strom.set_write_timeout(Some(rest)).ok()?;
        let _ = strom.set_nodelay(true); // kleine Nachrichten sofort
        let k = WebSocketConfig::default().max_message_size(Some(NACHRICHT_MAX)).max_frame_size(Some(NACHRICHT_MAX)).max_write_buffer_size(2 * STAU_HIN);
        tungstenite::client_tls_with_config(anfrage, strom, Some(k), None).ok().map(|(d, _)| d)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adressen() {
        for a in ["wss://pizza.example.com/api/stammtisch", "ws://localhost:8080/api/stammtisch", "ws://[::1]:9/x"] {
            assert!(adresse_gueltig(a), "{a}");
        }
        for a in ["", "https://a.b/", "wss://", "wss:///x", "ws://:80/", "wss://ich:geheim@a.b/", "wss://a.b/\r\nX: 1", "wss://a.b/ü", "wss://a.b/#x"] {
            assert!(!adresse_gueltig(a), "{a}");
        }
    }

    #[test]
    fn weckt_nur_wer_wartet_und_nur_einmal() {
        use std::sync::atomic::AtomicUsize;
        let s = Stammtisch::vorgabe([]);
        let n = Arc::new(AtomicUsize::new(0));
        let n2 = n.clone();
        s.wecker(Box::new(move || {
            n2.fetch_add(1, Ordering::SeqCst);
        }));
        let geweckt = || n.swap(0, Ordering::SeqCst);
        s.eingang.lege(true, "1".into());
        assert_eq!(geweckt(), 0, "niemand wartet");
        s.wartet(true);
        assert_eq!(geweckt(), 1, "es lag schon etwas da");
        s.eingang.lege(true, "2".into());
        assert_eq!(geweckt(), 0, "schon geweckt");
        assert_eq!((s.eingang.nimm().as_deref(), s.eingang.nimm().as_deref(), s.eingang.nimm()), (Some("1"), Some("2"), None));
        s.wartet(true);
        assert_eq!(geweckt(), 0);
        s.eingang.lege(true, "3".into());
        s.eingang.lege(true, "4".into());
        assert_eq!(geweckt(), 1);
    }
}

/// Gegen einen kleinen WebSocket-Dienst in diesem Prozess.
#[cfg(all(test, feature = "stammtisch"))]
mod netz_tests {
    use super::*;
    use std::net::{TcpListener, TcpStream};
    use std::time::{Duration, Instant};
    use tungstenite::{accept, accept_hdr, Message, WebSocket};

    fn ms(n: u64) -> Duration {
        Duration::from_millis(n)
    }

    fn zeiten() -> Zeiten {
        Zeiten { erster_versuch: ms(20), laengste_pause: ms(80), versuche: 3, oeffnen: ms(2000), stille: ms(5000), stabil: ms(10_000) }
    }

    fn dienst() -> (TcpListener, String) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let a = format!("ws://{}/api/stammtisch", l.local_addr().unwrap());
        (l, a)
    }

    fn naechstes(s: &mut Stammtisch) -> String {
        let bis = Instant::now() + ms(10_000);
        while Instant::now() < bis {
            if let Some(e) = s.naechstes() {
                return e;
            }
            std::thread::sleep(ms(2));
        }
        panic!("kein Ereignis");
    }

    fn lies(ws: &mut WebSocket<TcpStream>) -> String {
        ws.read().unwrap().to_text().unwrap().to_string()
    }

    #[test]
    fn reden_puls_und_abschied() {
        let (l, adresse) = dienst();
        let mut s = Stammtisch::netz(&adresse, zeiten()).unwrap();
        s.befehl(r#"{"tu":"verbinde","nr":1}"#);
        let mut kopf = None;
        let mut ws = accept_hdr(l.accept().unwrap().0, |anfrage: &tungstenite::handshake::server::Request, antwort| {
            kopf = Some((anfrage.uri().to_string(), anfrage.headers().contains_key("origin")));
            Ok(antwort)
        })
        .unwrap();
        assert_eq!(kopf, Some(("/api/stammtisch".into(), false)), "native Programme nennen keine Herkunft");
        assert_eq!(naechstes(&mut s), r#"{"typ":"verbunden","nr":1}"#);

        // unverändert weitergereicht: Reihenfolge der Felder, Zahlen, Umlaute; andere nr gilt nicht
        s.befehl(r#"{"tu":"sende","nr":7,"n":{"falsch":1}}"#);
        s.befehl(r#"{"tu":"sende","nr":1,"n":{"z":1e21,"a":[0.10,"ü\n😀"]}}"#);
        assert_eq!(lies(&mut ws), r#"{"z":1e21,"a":[0.10,"ü\n😀"]}"#);

        // Puls, Unsinn und Binäres sieht das Programm nicht; Großes kommt ganz an
        for t in [r#"{"v":1,"typ":"puls"}"#, "kein JSON", "[1]"] {
            ws.send(Message::text(t)).unwrap();
        }
        ws.send(Message::binary(vec![1, 2])).unwrap();
        ws.send(Message::Ping(vec![9].into())).unwrap();
        let gross = format!(r#"{{"typ":"nachricht","wert":"{}"}}"#, "ä".repeat(300_000));
        ws.send(Message::text(gross.clone())).unwrap();
        assert_eq!(naechstes(&mut s), format!(r#"{{"typ":"dienst","nr":1,"n":{gross}}}"#));
        assert!(matches!(ws.read().unwrap(), Message::Pong(_)));

        // Ende: alles Geschickte kommt noch an, dann der Abschied
        for i in 0..200 {
            s.befehl(&format!(r#"{{"tu":"sende","nr":1,"n":{i}}}"#));
        }
        let leser = std::thread::spawn(move || {
            for i in 0..200 {
                assert_eq!(lies(&mut ws), i.to_string());
            }
            assert!(matches!(ws.read().unwrap(), Message::Close(Some(c)) if c.code == 1000u16.into()));
            while ws.read().is_ok() {}
        });
        let seit = Instant::now();
        s.ende();
        assert!(seit.elapsed() < ms(1500), "wartet nur, bis der Abschied durch ist");
        leser.join().unwrap();
    }

    #[test]
    fn kommt_nach_einem_abbruch_wieder() {
        let (l, adresse) = dienst();
        let mut s = Stammtisch::netz(&adresse, zeiten()).unwrap();
        s.befehl(r#"{"tu":"verbinde","nr":2}"#);
        for _ in 0..5 {
            let ws = accept(l.accept().unwrap().0).unwrap();
            assert_eq!(naechstes(&mut s), r#"{"typ":"verbunden","nr":2}"#);
            drop(ws);
            assert_eq!(naechstes(&mut s), r#"{"typ":"getrennt","nr":2}"#);
            s.befehl(r#"{"tu":"sende","nr":2,"n":"geht verloren"}"#);
        }
        // neue nr: die alte Leitung schweigt
        s.befehl(r#"{"tu":"verbinde","nr":3}"#);
        let annahme = std::thread::spawn(move || while let Ok((t, _)) = l.accept() {
            // die alte Leitung kann gerade noch einmal angeklopft haben
            std::thread::spawn(move || accept(t).map(|mut ws| while ws.read().is_ok() {}));
        });
        let e = naechstes(&mut s);
        assert_eq!(e, r#"{"typ":"verbunden","nr":3}"#);
        s.ende();
        drop(annahme);
    }

    #[test]
    fn niemand_da() {
        let (l, adresse) = dienst();
        drop(l);
        let mut s = Stammtisch::netz(&adresse, zeiten()).unwrap();
        s.befehl(r#"{"tu":"verbinde","nr":1}"#);
        assert_eq!(naechstes(&mut s), r#"{"typ":"fehlt","nr":1}"#);
        std::thread::sleep(ms(200));
        assert_eq!(s.naechstes(), None);
        s.ende();
    }

    #[test]
    fn stille_heisst_tote_leitung() {
        let (l, adresse) = dienst();
        let mut s = Stammtisch::netz(&adresse, Zeiten { stille: ms(150), ..zeiten() }).unwrap();
        s.befehl(r#"{"tu":"verbinde","nr":1}"#);
        let mut ws = accept(l.accept().unwrap().0).unwrap();
        assert_eq!(naechstes(&mut s), r#"{"typ":"verbunden","nr":1}"#);
        for _ in 0..6 {
            std::thread::sleep(ms(60));
            ws.send(Message::text(r#"{"v":1,"typ":"puls"}"#)).unwrap();
        }
        assert_eq!(s.naechstes(), None, "der Puls hält sie am Leben");
        assert_eq!(naechstes(&mut s), r#"{"typ":"getrennt","nr":1}"#);
        s.ende();
    }

    #[test]
    fn wer_nicht_abholt_bekommt_den_raum_neu() {
        let (l, adresse) = dienst();
        let mut s = Stammtisch::netz(&adresse, zeiten()).unwrap();
        s.befehl(r#"{"tu":"verbinde","nr":1}"#);
        let mut ws = accept(l.accept().unwrap().0).unwrap();
        let brocken = format!(r#"{{"typ":"nachricht","wert":"{}"}}"#, "x".repeat(1_000_000));
        for _ in 0..40 {
            if ws.send(Message::text(brocken.clone())).is_err() {
                break;
            }
        }
        let _ws = accept(l.accept().unwrap().0).unwrap();
        let folge: Vec<_> = (0..3).map(|_| naechstes(&mut s)).collect();
        assert_eq!(folge, [r#"{"typ":"verbunden","nr":1}"#, r#"{"typ":"getrennt","nr":1}"#, r#"{"typ":"verbunden","nr":1}"#]);
        s.ende();
    }

    #[test]
    fn stummer_dienst_haelt_das_ende_nicht_auf() {
        let (l, adresse) = dienst();
        let mut s = Stammtisch::netz(&adresse, zeiten()).unwrap();
        s.befehl(r#"{"tu":"verbinde","nr":1}"#);
        // nimmt an, antwortet nie auf den Handschlag
        let _stumm = l.accept().unwrap();
        let seit = Instant::now();
        s.ende();
        assert!(seit.elapsed() < ms(500));
    }
}
