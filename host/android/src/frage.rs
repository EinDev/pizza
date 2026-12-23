//! Fragen Rust → Java mit Antwort: Zwischenablage (K-187) und Übernahme alter Daten (K-190).
//!
//! Der Programm-Faden fragt über das Postfach und wartet; der UI-Faden antwortet mit `Kern.antwort(nummer, text)`. Ohne Antwort
//! in der Frist gibt es keine – und eine noch nicht abgeholte Frage verfällt, damit sie nicht viel später doch noch wirkt.

use std::sync::{Condvar, Mutex};
use std::time::Duration;

use crate::post::Post;
use crate::sperre;

#[derive(Default)]
struct Stand {
    nummer: i64,
    antwort: Option<String>,
}

#[derive(Default)]
pub struct Fragen {
    stand: Mutex<Stand>,
    da: Condvar,
}

impl Fragen {
    /// Fragt und wartet. Es fragt immer nur der Programm-Faden, also höchstens eine Frage zugleich.
    pub fn stelle(&self, post: &Post, art: i32, text: String, frist: Duration) -> Option<String> {
        let nummer = {
            let mut s = sperre(&self.stand);
            s.nummer += 1;
            s.antwort = None;
            s.nummer
        };
        post.sende(art, nummer, text);
        self.warte(nummer, frist).or_else(|| {
            // schon abgeholt: Die Antwort ist unterwegs
            if post.zieh_zurueck(art, nummer) { None } else { self.warte(nummer, frist) }
        })
    }

    fn warte(&self, nummer: i64, frist: Duration) -> Option<String> {
        let (mut s, _) = self
            .da
            .wait_timeout_while(sperre(&self.stand), frist, |s| s.nummer == nummer && s.antwort.is_none())
            .unwrap_or_else(|e| e.into_inner());
        s.antwort.take()
    }

    /// Antwort aus Java; eine verspätete zu einer älteren Frage zählt nicht.
    pub fn antwort(&self, nummer: i64, text: String) {
        let mut s = sperre(&self.stand);
        if s.nummer == nummer {
            s.antwort = Some(text);
            self.da.notify_all();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    #[test]
    fn antwort_verspaetung_und_verfall() {
        let post = Post::neu(Box::new(|| {}));
        let f = Arc::new(Fragen::default());
        // niemand holt sie ab: keine Antwort, und die Frage ist weg
        assert_eq!(f.stelle(&post, 500, "a".into(), Duration::from_millis(5)), None);
        assert_eq!(post.nimm(), None);
        // die späte Antwort auf Frage 1 zählt nicht für Frage 2
        let g = f.clone();
        let p = Arc::new(post);
        let q = p.clone();
        let t = std::thread::spawn(move || loop {
            if let Some(n) = q.nimm() {
                g.antwort(n.zahl - 1, "alt".into());
                g.antwort(n.zahl, n.text + "!");
                break;
            }
            std::thread::yield_now();
        });
        assert_eq!(f.stelle(&p, 500, "b".into(), Duration::from_secs(20)).as_deref(), Some("b!"));
        t.join().unwrap();
    }
}
