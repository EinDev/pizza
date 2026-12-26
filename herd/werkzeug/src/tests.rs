//! Pixeltest (K-129/K-134): Referenzbilder `tests/herd/bilder/*.herd` → offscreen auf dem **Software-Adapter** rendern und
//! mit `*.png` vergleichen (mittlere Abweichung ≤ 1,5 %, ≥ 98 % der Pixel innerhalb 10/255). Ohne Software-Adapter wird
//! der Test mit Hinweis übersprungen – nie auf die GPU ausgewichen.

use super::*;

fn ordner() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/herd/bilder")
}

/// (mittlere Abweichung in %, Anteil Pixel innerhalb 10/255 in %)
pub fn vergleiche(a: &[u8], b: &[u8]) -> (f64, f64) {
    assert_eq!(a.len(), b.len());
    let mut summe = 0u64;
    let mut gut = 0usize;
    let n = a.len() / 4;
    for i in 0..n {
        let mut max = 0u8;
        for k in 0..3 {
            let d = a[i * 4 + k].abs_diff(b[i * 4 + k]);
            summe += d as u64;
            max = max.max(d);
        }
        if max <= 10 {
            gut += 1;
        }
    }
    (summe as f64 / (n as f64 * 3.0 * 255.0) * 100.0, gut as f64 / n as f64 * 100.0)
}

fn software() -> Optionen {
    Optionen { adapter: Adapter::Software, ..Default::default() }
}

#[test]
fn referenzbilder_visuell_gleich() {
    let mut skripte: Vec<PathBuf> = std::fs::read_dir(ordner()).unwrap().map(|e| e.unwrap().path()).filter(|p| p.extension().map(|x| x == "herd").unwrap_or(false)).collect();
    skripte.sort();
    assert!(skripte.len() >= 3, "zu wenige Referenzbilder");
    for p in skripte {
        let text = std::fs::read_to_string(&p).unwrap();
        let (kb, kg) = kopf(&text);
        let auf = Aufruf { bilder: kb.map(|b| vec![b]), groesse: kg.unwrap_or((1280, 720)), glut: software(), vorgaben: Vec::new() };
        let mut glut = match neue_glut(&auf) {
            Ok(g) => g,
            Err(e @ herd_glut::Fehler::KeinSoftwareAdapter(_)) => {
                eprintln!("Pixeltest übersprungen: {}", e);
                return;
            }
            Err(e) => panic!("{}", e),
        };
        let bilder = rendere(&mut glut, &text, &auf).unwrap_or_else(|e| panic!("{}: {}", p.display(), e));
        let (_, ist) = bilder.last().expect("kein Bild");
        let ref_pfad = p.with_extension("png");
        let (b, h, soll) = lies_png(&ref_pfad).unwrap_or_else(|| panic!("{} fehlt (herd-bild referenz)", ref_pfad.display()));
        assert_eq!((b, h), auf.groesse, "{}: Größe", p.display());
        let (mittel, innerhalb) = vergleiche(ist, &soll);
        eprintln!("{}: mittlere Abweichung {:.3} %, {:.2} % innerhalb 10/255", p.display(), mittel, innerhalb);
        if !(mittel <= 1.5 && innerhalb >= 98.0) {
            let neu = std::env::temp_dir().join(format!("herd-ist-{}.png", p.file_stem().unwrap().to_string_lossy()));
            schreibe_png(&neu, b, h, ist);
            panic!("{}: nicht visuell gleich ({:.3} %, {:.2} %) – Ist-Bild: {}", p.display(), mittel, innerhalb, neu.display());
        }
    }
}

#[test]
fn instancing_aendert_das_bild_nicht() {
    // Grundlinie (ein Draw-Call je Objekt) und Instancing zeichnen dasselbe – nur mit anderer Zahl an Draw-Calls
    let p = ordner().join("2d-alles.herd");
    let text = std::fs::read_to_string(&p).unwrap();
    let auf = Aufruf { bilder: None, groesse: (320, 180), glut: software(), vorgaben: vec![("TAKTE".into(), 2.0)] };
    let Ok(mut g1) = neue_glut(&auf) else {
        eprintln!("übersprungen: kein Software-Adapter");
        return;
    };
    let a = rendere(&mut g1, &text, &auf).unwrap();
    let s1 = g1.statistik();
    let mut auf2 = auf.clone();
    auf2.glut.instancing = false;
    let mut g2 = neue_glut(&auf2).unwrap();
    let b = rendere(&mut g2, &text, &auf2).unwrap();
    let s2 = g2.statistik();
    let (m, inn) = vergleiche(&a.last().unwrap().1, &b.last().unwrap().1);
    assert!(m < 0.01 && inn > 99.99, "{} {}", m, inn);
    assert!(s1.draw_calls < s2.draw_calls, "{:?} {:?}", s1, s2);
    assert_eq!(s1.instanzen_2d, s2.instanzen_2d);
}

#[test]
fn kaputtes_paket_ist_ein_fehler() {
    let Ok(mut g) = neue_glut(&Aufruf { bilder: None, groesse: (64, 64), glut: software(), vorgaben: Vec::new() }) else {
        return;
    };
    assert!(matches!(g.bild(b"kein paket"), Err(herd_glut::Fehler::Paket(_))));
}

/// Szene mit einem Muster-Teigling (`teigling_muster`) als `Bild` der Größe `g` in der Feldmitte (320 × 180).
fn textur_szene(muster: u32, kante: u32, g: f64, tonung: &str) -> String {
    format!(
        "welt_neu 320 180 \"T\"\nwelt_hintergrund \"#000000\"\ntyp_nummer \"Bild\" -> T_B\nfeld_nummer T_B \"bildchen\" -> B_BILD\n\
feld_nummer T_B \"groesse\" -> B_GR\nfeld_nummer T_B \"farbe\" -> B_F\nteigling_muster {muster} {kante} {kante} -> T\n\
teil_neu 2 -> p\nteil_lage p 160 90 0\nkomp_neu T_B -> b\nsetze_zahl b B_BILD T\nsetze_zahl b B_GR {g}\nsetze_text b B_F \"{tonung}\"\n\
komp_haenge b p\nbild\n"
    )
}

fn pixel(px: &[u8], b: u32, x: u32, y: u32) -> [u8; 4] {
    let i = ((y * b + x) * 4) as usize;
    [px[i], px[i + 1], px[i + 2], px[i + 3]]
}

#[test]
fn eigene_textur_verkleinert_trilinear_ohne_moire() {
    // Schachbrett 512² (4-px-Felder) auf 1/16 verkleinert: nächster Nachbar träfe immer dieselbe Feldfarbe (hell oder
    // dunkel), über die Mipmaps ergibt sich die Mischfarbe – gleichmäßig über das ganze Viertel
    let auf = Aufruf { bilder: None, groesse: (320, 180), glut: software(), vorgaben: Vec::new() };
    let Ok(mut g) = neue_glut(&auf) else {
        eprintln!("übersprungen: kein Software-Adapter");
        return;
    };
    let px = rendere(&mut g, &textur_szene(1, 512, 0.0625, "weiss"), &auf).unwrap().pop().unwrap().1;
    // oberes linkes Viertel des Bildes (32 × 32 Pixel um 160, 90): Felder 244/232/204 und 176/52/36
    let mut gruen = Vec::new();
    for y in 76..88 {
        for x in 146..158 {
            gruen.push(pixel(&px, 320, x, y)[1] as f64);
        }
    }
    let mittel = gruen.iter().sum::<f64>() / gruen.len() as f64;
    let streu = (gruen.iter().map(|v| (v - mittel) * (v - mittel)).sum::<f64>() / gruen.len() as f64).sqrt();
    assert!((100.0..175.0).contains(&mittel) && streu < 12.0, "Grün im Viertel: Mittel {:.1}, Streuung {:.1}", mittel, streu);
    let s = g.statistik();
    assert_eq!((s.draw_calls, s.instanzen_2d), (1, 1), "eigene Texturen bleiben im einen 2D-Draw-Call");
    let sp = g.textur_speicher();
    assert_eq!(sp.bilder, 1);
    // Nutzlast = Teigling ohne Kopf (52) und Längenfelder (10 Stufen); Klasse 512: 1 398 100 Bytes je Schicht (GL: 2 Schichten)
    assert_eq!(sp.nutz_bytes, herd_skript::muster_teigling(1, 512, 512).len() as u64 - 52 - 4 * 10);
    assert!(sp.vram_bytes == 1_398_100 || sp.vram_bytes == 2 * 1_398_100, "{:?}", sp);
}

#[test]
fn eigene_textur_vergroessert_pixelscharf() {
    // Pizza 16² auf das 8-Fache: jedes Texel ein 8 × 8-Block gleicher Farbe (nächster Nachbar); der halb durchsichtige Rand
    // wird auf schwarzem Grund mit seiner eigenen Farbe und halber Deckkraft gemischt (vormultipliziert geladen und im
    // Shader zurückgerechnet – die Farbe bleibt)
    let auf = Aufruf { bilder: None, groesse: (320, 180), glut: Optionen { msaa: 1, ..software() }, vorgaben: Vec::new() };
    let Ok(mut g) = neue_glut(&auf) else {
        eprintln!("übersprungen: kein Software-Adapter");
        return;
    };
    let px = rendere(&mut g, &textur_szene(2, 16, 8.0, "weiss"), &auf).unwrap().pop().unwrap().1;
    // Bild 128 × 128 ab (96, 26): Texel (tx, ty) → Block ab (96 + 8 tx, 26 + 8 ty)
    for (tx, ty) in [(8u32, 8u32), (3, 8), (8, 2), (12, 12)] {
        let erwartet = herd_skript::muster_pixel(2, tx as i64, ty as i64, 16, 16);
        for (dx, dy) in [(1u32, 1u32), (6, 6), (1, 6)] {
            let p = pixel(&px, 320, 96 + 8 * tx + dx, 26 + 8 * ty + dy);
            if erwartet[3] == 255 {
                for k in 0..3 {
                    assert!(p[k].abs_diff(erwartet[k]) <= 2, "Texel {:?}: {:?} statt {:?}", (tx, ty), p, erwartet);
                }
            }
        }
    }
    // Randpixel halb durchsichtig (Alpha 128): Farbe · ½ auf Schwarz
    let rand = (0..16).find(|&x| herd_skript::muster_pixel(2, x, 8, 16, 16)[3] == 128).expect("Rand");
    let e = herd_skript::muster_pixel(2, rand, 8, 16, 16);
    let p = pixel(&px, 320, 96 + 8 * rand as u32 + 4, 26 + 8 * 8 + 4);
    for k in 0..3 {
        let soll = (e[k] as f64 * 128.0 / 255.0).round() as u8;
        assert!(p[k].abs_diff(soll) <= 3, "Rand: {:?} statt ≈ {:?}·½", p, e);
    }
}

/// ENTLADEN (K-219): Die übrigen Texturen behalten ihr Bild, das Array schrumpft, die freie Schicht nimmt das nächste Bild.
#[test]
fn entladene_texturen_geben_grafikspeicher_frei() {
    let auf = Aufruf { bilder: None, groesse: (320, 180), glut: software(), vorgaben: Vec::new() };
    if neue_glut(&auf).is_err() {
        eprintln!("übersprungen: kein Software-Adapter");
        return;
    }
    let kopf = textur_szene(1, 512, 0.25, "weiss");
    let drei = format!("{}teigling_muster 2 512 512 -> U\nteigling_muster 2 1024 1024 -> V\n", kopf.strip_suffix("bild\n").unwrap());
    let bild = |t: &str| {
        let mut g = neue_glut(&auf).unwrap();
        let px = rendere(&mut g, t, &auf).unwrap().pop().unwrap().1;
        (px, g.textur_speicher())
    };
    let (eins, voll) = bild(&format!("{drei}bild\n"));
    assert_eq!(voll.bilder, 3);
    // 1024 und die letzte 512er Schicht frei: gleiches Bild, die 1024er Klasse ist ganz weg
    let (zwei, sp) = bild(&format!("{drei}bild\nbildchen_entlade V\nbildchen_entlade U\nbild\n"));
    assert_eq!(sp.bilder, 1);
    assert!(sp.vram_bytes <= 2 * 1_398_100 && sp.nutz_bytes < voll.nutz_bytes, "{:?} → {:?}", voll, sp);
    assert!(eins == zwei, "Das bleibende Bild hat sich geändert");
    // die erste Schicht frei und neu belegt: U behält seine Schicht, das neue Bild zeigt sich selbst
    let (u, _) = bild(&format!("{drei}setze_zahl b B_BILD U\nbild\n"));
    let (tausch, sp) = bild(&format!("{drei}bild\nsetze_zahl b B_BILD U\nbildchen_entlade T\nbild\nteigling_muster 1 512 512 -> W\nbild\n"));
    assert!(u == tausch, "U hat sich geändert");
    assert_eq!(sp.bilder, 3);
    let (w, _) = bild(&format!("{drei}bild\nbildchen_entlade T\nteigling_muster 1 512 512 -> W\nsetze_zahl b B_BILD W\nbild\n"));
    assert!(eins == w, "Das neue Bild in der freien Schicht stimmt nicht");
    // nichts mehr da: kein Grafikspeicher für eigene Texturen
    let (_, sp) = bild(&format!("{drei}bild\nbildchen_entlade T\nbildchen_entlade U\nbildchen_entlade V\nbild\n"));
    assert_eq!((sp.bilder, sp.nutz_bytes, sp.vram_bytes), (0, 0, 0));
}

/// Streu trägt die Schicht ihrer Textur fest in der Glut: Nach dem Entladen darf sie weder das Bild zeigen, das die Schicht
/// übernimmt, noch über ein geschrumpftes Array hinausgreifen – auch ohne Takt zwischen Freigabe und Bild (K-219).
#[test]
fn streu_mit_entladenem_bild_zeichnet_ohne_textur() {
    let auf = Aufruf { bilder: None, groesse: (320, 180), glut: software(), vorgaben: Vec::new() };
    if neue_glut(&auf).is_err() {
        eprintln!("übersprungen: kein Software-Adapter");
        return;
    }
    let szene = "welt_neu 320 180 \"T\"\nwelt_hintergrund \"#000000\"\ntyp_nummer \"Belag\" -> T_B\ntyp_nummer \"Streu\" -> T_S\n\
feld_nummer T_B \"bild\" -> B_BILD\nfeld_nummer T_S \"form\" -> S_FORM\nfeld_nummer T_S \"belag\" -> S_BELAG\nfeld_nummer T_S \"anzahl\" -> S_N\n\
feld_nummer T_S \"breite\" -> S_B\nfeld_nummer T_S \"tiefe\" -> S_T\nfeld_nummer T_S \"saat\" -> S_SAAT\nform_grund 1 0 0 -> W\n\
teigling_muster 1 128 128 -> A\nteigling_muster 2 128 128 -> B\nteil_neu 3 -> tb\nkomp_neu T_B -> b\nkomp_haenge b tb\n\
teil_neu 3 -> ts\nkomp_neu T_S -> s\nsetze_zahl s S_FORM W\nsetze_zahl s S_BELAG tb\nsetze_zahl s S_N 12\nsetze_zahl s S_B 4\nsetze_zahl s S_T 4\n\
setze_zahl s S_SAAT 5\nkomp_haenge s ts\nteil_lage 1 0 3 6\nteil_schaue 1 0 0 0\n";
    let bild = |t: &str| {
        let mut g = neue_glut(&auf).unwrap();
        rendere(&mut g, &format!("{szene}{t}"), &auf).unwrap().pop().unwrap().1
    };
    let ohne = bild("takt\nbild\n");
    assert!(ohne.chunks_exact(4).any(|p| p[..3] != [0, 0, 0]), "Die Streu ist nicht im Bild");
    for x in ["A", "B"] {
        let mit = bild(&format!("setze_zahl b B_BILD {x}\ntakt\nbild\n"));
        assert!(mit != ohne, "Das Bild {x} ist nicht zu sehen");
        // A: Lücke, die das neue Bild füllt; B: letzte Schicht, das Array schrumpft
        for neu in ["", "teigling_muster 3 128 128 -> C\n"] {
            let danach = bild(&format!("setze_zahl b B_BILD {x}\ntakt\nbild\nbildchen_entlade {x}\n{neu}bild\n"));
            assert!(danach == ohne, "Streu mit entladenem Bild {x} (danach geladen: {:?}) zeigt noch eine Textur", !neu.is_empty());
        }
    }
}

/// Szene mit einem glatten `Bild` (K-222) in der Feldmitte; `rest` setzt weitere Felder von Komponente `b` an Teil `p`.
fn bild_szene(rest: &str) -> String {
    let mut s = textur_szene(1, 128, 1.0, "weiss").strip_suffix("bild\n").unwrap().to_string();
    for f in ["glatt", "maske", "stand", "saum", "tusche", "ausschnitt", "maskeAusschnitt"] {
        s += &format!("feld_nummer T_B \"{f}\" -> F_{f}\n");
    }
    s + rest + "bild\n"
}

/// Zusatz am `Bild` (K-222): Maske mit Saum und Stand gegen die Formel, Tusche, Instanzen ohne Zusatz unverändert, ein bewegtes
/// Stück liegt genau auf dem Bild, aus dem es stammt.
#[test]
fn bild_mit_maske_tusche_und_ausschnitt() {
    let auf = Aufruf { bilder: None, groesse: (320, 180), glut: Optionen { msaa: 1, ..software() }, vorgaben: Vec::new() };
    let Ok(mut g) = neue_glut(&auf) else {
        eprintln!("übersprungen: kein Software-Adapter");
        return;
    };
    let mut bild = |r: &str| rendere(&mut g, &bild_szene(r), &auf).unwrap().pop().unwrap().1;
    let ohne = bild("");
    // glatt bei 1 : 1 ist dasselbe Bild; ein Zusatz am zweiten Bild (außerhalb) ändert am ersten nichts
    let g1 = bild("setze_zahl b F_glatt 1\n");
    let (weit, wo) = g1.iter().zip(&ohne).enumerate().map(|(i, (a, b))| (a.abs_diff(*b), i / 4)).max().unwrap();
    assert!(weit <= 1, "glatt ändert ein Bild in Originalgröße um {weit} bei {}, {}", wo % 320, wo / 320);
    assert!(bild("teil_neu 2 -> q\nteil_lage q 5 5 0\nkomp_neu T_B -> c\nsetze_zahl c B_BILD T\nsetze_zahl c B_GR 0.01\nsetze_zahl c F_tusche 0.001\nkomp_haenge c q\n") == ohne);
    // Maske: Bildchen aus 5 Zeichen schwarz … weiß nebeneinander, über das ganze Bild gestreckt (weich)
    let maske = "bildchen_neu [\"01234\"] [\"0\",\"#000000\",\"1\",\"#404040\",\"2\",\"#808080\",\"3\",\"#c0c0c0\",\"4\",\"#ffffff\"] -> M\nsetze_zahl b F_maske M\n";
    for (stand, saum) in [(0.25f64, 0.2f64), (0.5, 0.2), (0.75, 0.5), (0.5, 0.0)] {
        let px = bild(&format!("{maske}setze_zahl b F_stand {stand}\nsetze_zahl b F_saum {saum}\n"));
        for x in 0..128u32 {
            let u = ((x as f64 + 0.5) / 128.0 * 5.0).clamp(0.5, 4.5) - 0.5;
            let w = [0.0, 64.0, 128.0, 192.0, 255.0];
            let i = (u as usize).min(3);
            let zeit = (w[i] + (w[i + 1] - w[i]) * (u - i as f64)) / 255.0;
            let q = ((stand * (1.0 + saum.max(0.04)) - zeit) / saum.max(0.04)).clamp(0.0, 1.0);
            let deck = q * q * (3.0 - 2.0 * q);
            let (soll, ist) = (pixel(&ohne, 320, 96 + x, 60)[0] as f64 * deck, pixel(&px, 320, 96 + x, 60)[0] as f64);
            // bei Saum 0 läuft die Kante über etwa ein Pixel aus: nur abseits davon prüfen
            if saum > 0.0 || (zeit - stand).abs() > 0.06 {
                assert!((soll - ist).abs() <= 6.0, "Stand {stand}, Saum {saum}, x {x}: {ist} statt {soll}");
            }
        }
    }
    assert!(bild(&format!("{maske}setze_zahl b F_stand 1\nsetze_zahl b F_saum 0.7\n")) == ohne, "Stand 1 ist nicht das ganze Bild");
    assert!(bild(&format!("{maske}setze_zahl b F_stand 0\nsetze_zahl b F_saum 0.7\n")).chunks_exact(4).all(|p| p[..3] == [0, 0, 0]));
    // Tusche: das helle Feld (244/232/204) verschwindet, das dunkle (176/52/36) bleibt grau
    let px = bild("setze_zahl b F_tusche 0.9\n");
    for (x, y) in (0..128u32).map(|i| (96 + i, 26 + i * 7 % 128)) {
        let (v, p) = (pixel(&ohne, 320, x, y), pixel(&px, 320, x, y));
        if v[0] == 244 {
            assert!(p[0] < 5, "helles Feld: {p:?}");
        } else if v[0] == 176 {
            assert!(p[0] == p[1] && p[1] == p[2] && p[0] > 60, "dunkles Feld: {p:?}");
        }
    }
    // Stück aus demselben Bild an seinem Platz: gebrochener Ausschnitt, vergrößert – innen kein Unterschied zum ganzen Bild
    let gross = bild("setze_zahl b F_glatt 1\nsetze_zahl b B_GR 1.7\n");
    let stueck = bild(
        "setze_zahl b F_glatt 1\nsetze_zahl b B_GR 1.7\nteil_neu 2 -> q\nteil_lage q (160 + (30.25 + 20 - 64) * 1.7) (90 + (40.5 + 15 - 64) * 1.7) 0\nteil_setze q 7 1\n\
komp_neu T_B -> c\nsetze_zahl c B_BILD T\nsetze_zahl c B_GR 1.7\nsetze_zahl c F_glatt 1\nsetze_zahlen c F_ausschnitt [30.25,40.5,40,30]\nkomp_haenge c q\n",
    );
    let anders = gross.chunks_exact(4).zip(stueck.chunks_exact(4)).filter(|(a, b)| (0..3).any(|i| a[i].abs_diff(b[i]) > 3)).count();
    assert!(anders < 330, "{anders} Pixel weichen ab (höchstens der Rand des Stücks darf es)");
}

/// Ein nebenbei geladenes Bild (K-223) kommt in Stücken an und sieht am Ende aus wie am Stück geladen; danach stimmen Entladen und
/// Speicherzahlen.
#[test]
fn nebenbei_geladenes_bild_sieht_gleich_aus() {
    let auf = Aufruf { bilder: None, groesse: (320, 180), glut: software(), vorgaben: Vec::new() };
    if neue_glut(&auf).is_err() {
        eprintln!("übersprungen: kein Software-Adapter");
        return;
    }
    let datei = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/faelle/herd-bild-nebenbei/bild.jpg");
    let bild = |neben: u32, schluss: &str| {
        let mut g = neue_glut(&auf).unwrap();
        let s = textur_szene(1, 16, 0.3, "weiss").replace("teigling_muster 1 16 16 -> T", &format!("quelle_datei {:?} {neben} -> T", datei.to_str().unwrap()));
        let s = s.strip_suffix("bild\n").unwrap().to_string() + "wiederhole 80\n  takt\n  bild\nende\n" + schluss;
        let px = rendere(&mut g, &s, &auf).unwrap().pop().unwrap().1;
        (px, g.textur_speicher())
    };
    let (ganz, sp) = bild(0, "");
    assert!(ganz.chunks_exact(4).any(|p| p[..3] != [0, 0, 0]));
    let (stuecke, sp2) = bild(1, "");
    assert!(ganz == stuecke && sp == sp2, "{sp:?} {sp2:?}");
    assert_eq!(bild(1, "bildchen_entlade T\nbild\n").1, herd_glut::TexturSpeicher::default());
}

#[test]
fn textur_mit_unbekanntem_format_ist_ein_fehler() {
    let Ok(mut g) = neue_glut(&Aufruf { bilder: None, groesse: (64, 64), glut: software(), vorgaben: Vec::new() }) else {
        return;
    };
    let mut k = Kern::neu();
    k.welt_neu(64.0, 64.0, b"T");
    assert!(k.bildchen_teigling(&herd_skript::muster_teigling(1, 4, 4)) > 0);
    k.bild(1);
    let mut p = k.paket().to_vec();
    // Abschnitt TEXTUR suchen und das Pixelformat (Byte 4 der Daten) auf 7 setzen
    let mut i = 32;
    while i + 8 <= p.len() {
        let art = u32::from_le_bytes([p[i], p[i + 1], p[i + 2], p[i + 3]]);
        let len = u32::from_le_bytes([p[i + 4], p[i + 5], p[i + 6], p[i + 7]]) as usize;
        if art == herd_kern::paket::abschnitt::TEXTUR {
            p[i + 8 + 4] = 7;
            break;
        }
        i += 8 + len.div_ceil(4) * 4;
    }
    assert!(matches!(g.bild(&p), Err(herd_glut::Fehler::Paket(_))));
}

#[test]
fn schatten_auch_wenn_das_erste_bild_keine_hat() {
    // Titelbild ohne 3D, dann Körper mit Schatten: die Shadow-Map muss nachträglich entstehen
    let text = "welt_neu 320 180 \"S\"\ntakte 1\ntyp_nummer \"Koerper\" -> T\nform_grund 1 0 0 -> W\nform_grund 5 0 0 -> E\n\
teil_neu 3 -> b\nteil_groesse b 20 1 20\nkomp_neu T -> k\nsetze_zahl k 1 E\nkomp_haenge k b\n\
teil_neu 3 -> w\nteil_lage w 0 0.5 0\nkomp_neu T -> k\nsetze_zahl k 1 W\nkomp_haenge k w\ntakte 1\n";
    let mut auf = Aufruf { bilder: Some(vec![1, 2]), groesse: (320, 180), glut: software(), vorgaben: Vec::new() };
    let Ok(mut g1) = neue_glut(&auf) else {
        eprintln!("übersprungen: kein Software-Adapter");
        return;
    };
    let a = rendere(&mut g1, text, &auf).unwrap();
    assert!(g1.statistik().schatten_draw_calls > 0);
    auf.bilder = Some(vec![2]);
    let mut g2 = neue_glut(&auf).unwrap();
    let b = rendere(&mut g2, text, &auf).unwrap();
    let (m, inn) = vergleiche(&a.last().unwrap().1, &b.last().unwrap().1);
    assert!(m < 0.05 && inn > 99.9, "Bild 2 hängt vom Vorgänger ab: {} {}", m, inn);
}

#[test]
fn sparstufe_und_kleinere_3d_aufloesung_zeichnen_dieselbe_szene() {
    // Handy-Stufe: ohne Bildschirmraum, einfaches Spiegelbild, 3D in halber Auflösung – dieselbe Szene, nur weicher
    let p = ordner().join("3d-spiegel-voll.herd");
    let text = std::fs::read_to_string(&p).unwrap();
    let auf = Aufruf { bilder: None, groesse: (640, 360), glut: Optionen { msaa: 1, ..software() }, vorgaben: Vec::new() };
    let Ok(mut voll) = neue_glut(&auf) else {
        eprintln!("übersprungen: kein Software-Adapter");
        return;
    };
    let a = rendere(&mut voll, &text, &auf).unwrap().pop().unwrap().1;
    let spar = Aufruf { glut: Optionen { sparsam: true, ..auf.glut.clone() }, ..auf.clone() };
    let mut g = neue_glut(&spar).unwrap();
    g.setze_skala3d(0.5);
    assert_eq!(g.groesse3d(), (320, 180));
    let b = rendere(&mut g, &text, &spar).unwrap().pop().unwrap().1;
    let (mittel, _) = vergleiche(&a, &b);
    assert!(mittel > 0.0 && mittel < 6.0, "mittlere Abweichung {:.3} %", mittel);
    // zurück auf volle Auflösung: die Ziele wachsen wieder mit
    g.setze_skala3d(1.0);
    assert_eq!(g.groesse3d(), (640, 360));
    rendere(&mut g, &text, &spar).unwrap();
}

/// Kopf der 3D-Szenen unten: Kamera schaut waagrecht auf die Mitte, Sonne `sonne` hinten oben, Belag-Teil `b` mit Komponente `m`.
fn belag_szene(sonne: f64, belag: &str, rest: &str) -> String {
    format!(
        "welt_neu 640 360 \"B\"\nwelt_himmel \"#ff00ff\" \"#ff00ff\"\nwelt_umgebung \"#ffffff\" 0.3\ntyp_nummer \"Koerper\" -> T_K\n\
typ_nummer \"Licht\" -> T_L\ntyp_nummer \"Belag\" -> T_B\ntyp_nummer \"Stimmung\" -> T_S\nform_grund 1 0 0 -> WUERFEL\n\
feld_nummer T_K \"form\" -> K_FORM\nfeld_nummer T_K \"belag\" -> K_BELAG\nfeld_nummer T_K \"farbe\" -> K_F\n\
feld_nummer T_K \"leuchten\" -> K_LE\nfeld_nummer T_K \"strahlen\" -> K_ST\nfeld_nummer T_L \"staerke\" -> L_ST\n\
komp_von 2 T_L -> SONNE\nsetze_zahl SONNE L_ST {sonne}\nteil_lage 2 0 1 -4\nteil_schaue 2 0 0 0\nteil_neu 3 -> b\nkomp_neu T_B -> m\n\
{belag}komp_haenge m b\n{rest}takte 2\n"
    )
}

/// Würfel mit Belag `b` (Lage, Größe).
fn belag_wuerfel(lage: &str, groesse: &str) -> String {
    format!("teil_neu 3 -> w\nteil_lage w {lage}\nteil_groesse w {groesse}\nkomp_neu T_K -> k\nsetze_zahl k K_FORM WUERFEL\nsetze_zahl k K_BELAG b\nkomp_haenge k w\n")
}

const BLICK_BODEN: &str = "teil_lage 1 0 1.5 6\nteil_schaue 1 0 1 0\n";

fn zeichne(g: Optionen, text: &str) -> Option<Vec<u8>> {
    let auf = Aufruf { bilder: None, groesse: (640, 360), glut: g, vorgaben: Vec::new() };
    let Ok(mut glut) = neue_glut(&auf) else {
        eprintln!("übersprungen: kein Software-Adapter");
        return None;
    };
    Some(rendere(&mut glut, text, &auf).unwrap().pop().unwrap().1)
}

#[test]
fn kleine_bilder_kacheln_ohne_loecher() {
    // Bilder unter 128 Pixeln füllen ihre Schicht nicht: Kachelung und Karten dürfen den leeren Rest nie treffen. Die
    // Vorderseite des Würfels füllt das Bild, der Himmel dahinter ist magenta
    let davor = format!("teil_lage 1 0 0 3\nteil_schaue 1 0 0 0\n{}", belag_wuerfel("0 0 -5", "10 10 10"));
    for sparsam in [false, true] {
        let g = || Optionen { msaa: 1, sparsam, ..software() };
        for (b, h) in [(128, 128), (64, 64), (16, 16), (1, 1), (64, 16), (128, 32)] {
            let t = belag_szene(0.0, &format!("teigling_muster 1 {b} {h} -> T\nfeld_nummer T_B \"bild\" -> F\nsetze_zahl m F T\nfeld_nummer T_B \"kachel\" -> F\nsetze_zahl m F 7\n"), &davor);
            let Some(px) = zeichne(g(), &t) else { return };
            let loecher = px.chunks_exact(4).filter(|p| p[0] > 200 && p[1] < 50 && p[2] > 200).count();
            assert_eq!(loecher, 0, "{b} × {h}, sparsam {sparsam}: Himmel im Würfel");
        }
        // Leucht-Karte ohne Kachelung: sie leuchtet auf der ganzen Fläche, nicht nur im oberen linken Eck
        for kante in [128, 64, 16] {
            let t = belag_szene(
                0.0,
                &format!("welt_umgebung \"#000000\" 0\nteigling_muster 1 {kante} {kante} -> T\nfeld_nummer T_B \"leuchtKarte\" -> F\nsetze_zahl m F T\nfeld_nummer T_B \"leuchten\" -> F\nsetze_zahl m F 1\n"),
                &format!("teil_lage 1 0 0 3\nteil_schaue 1 0 0 0\n{}", belag_wuerfel("0 0 -1", "2 2 2")),
            );
            let Some(px) = zeichne(g(), &t) else { return };
            for (x, y) in [(260, 120), (380, 120), (260, 240), (380, 240)] {
                let hell = (0..12).flat_map(|k| (0..12).map(move |l| (k, l))).map(|(k, l)| pixel(&px, 640, x + k, y + l)[0] as u32).sum::<u32>() / 144;
                assert!(hell > 60, "Leucht-Karte {kante}² bei ({x}, {y}), sparsam {sparsam}: {hell}");
            }
        }
    }
}

/// Modell flach (K-213) gegen klassisch ohne Glanz: dasselbe Bild, solange weder Schatten noch Punktlichter mitspielen.
#[test]
fn flach_wie_klassisch_ohne_glanz_und_schatten() {
    let ohne_schatten = "feld_nummer T_L \"schatten\" -> F\nsetze_zahl SONNE F 0\n";
    let bild = "teigling_muster 11 128 128 -> T\nfeld_nummer T_B \"bild\" -> F\nsetze_zahl m F T\n";
    let kacheln = "feld_nummer T_B \"kachel\" -> F\nsetze_zahl m F 3\n";
    let welt = "feld_nummer T_B \"abbildung\" -> F\nsetze_zahl m F 1\n";
    let schwelle = "feld_nummer T_B \"schwelle\" -> F\nsetze_zahl m F 0.5\n";
    let leuchten = "feld_nummer T_B \"leuchten\" -> F\nsetze_zahl m F 1\n";
    let durch = "feld_nummer T_B \"farbe\" -> F\nsetze_text m F \"#ff804080\"\n";
    let stimmung = "teil_neu 3 -> s\nkomp_neu T_S -> st\nkomp_haenge st s\n";
    let nebel = "welt_nebel \"#8090a0\" 2 12\n";
    let koerper = format!("{BLICK_BODEN}{}{}", belag_wuerfel("0 -0.5 0", "60 1 60"), belag_wuerfel("1 1 1", "1.5 1.5 1.5"));
    for (name, belag, rest) in [
        ("Farbe", String::new(), String::new()),
        ("Bild", bild.to_string(), String::new()),
        ("gekachelt", format!("{bild}{kacheln}"), String::new()),
        ("in Weltmaß, Nebel", format!("{bild}{kacheln}{welt}"), nebel.to_string()),
        ("Ausschnitt", format!("{bild}{kacheln}{schwelle}"), String::new()),
        ("leuchtet", format!("{bild}{leuchten}"), String::new()),
        ("durchsichtig", durch.to_string(), String::new()),
        ("mit Stimmung", bild.to_string(), stimmung.to_string()),
    ] {
        let mal = |modell: u32, sparsam: bool| {
            let b = format!("feld_nummer T_B \"glanz\" -> F\nsetze_zahl m F 0\nfeld_nummer T_B \"modell\" -> F\nsetze_zahl m F {modell}\n{belag}");
            zeichne(Optionen { msaa: 1, sparsam, ..software() }, &belag_szene(0.8, &b, &format!("{ohne_schatten}{rest}{koerper}")))
        };
        // immer gegen das volle Licht: In der Sparstufe nimmt auch `klassisch` hier den schlanken Weg
        let Some(a) = mal(0, false) else { return };
        for (modell, sparsam) in [(2, false), (2, true), (0, true)] {
            let Some(b) = mal(modell, sparsam) else { return };
            let anders = a.iter().zip(&b).filter(|(x, y)| x.abs_diff(**y) > 2).count();
            assert!(anders < a.len() / 5000, "{name}, Modell {modell}, sparsam {sparsam}: {anders} Werte weichen ab");
            let farben: std::collections::HashSet<&[u8]> = b.chunks_exact(4).collect();
            assert!(farben.len() > 1, "{name}: leeres Bild");
        }
    }
}

/// Sparstufe ohne Stimmung (K-214): `setze_skala3d` verkleinert auch hier die 3D-Szene, 2D bleibt scharf.
#[test]
fn kleinere_3d_aufloesung_ohne_stimmung() {
    let text = belag_szene(0.8, "", &format!("{BLICK_BODEN}{}", belag_wuerfel("0 1 0", "2 2 2")));
    let auf = Aufruf { bilder: None, groesse: (640, 360), glut: Optionen { msaa: 1, sparsam: true, ..software() }, vorgaben: Vec::new() };
    let Ok(mut g) = neue_glut(&auf) else {
        eprintln!("übersprungen: kein Software-Adapter");
        return;
    };
    let voll = rendere(&mut g, &text, &auf).unwrap().pop().unwrap().1;
    assert!(!g.hat_stimmung());
    g.setze_skala3d(0.5);
    let klein = rendere(&mut g, &text, &auf).unwrap().pop().unwrap().1;
    let (mittel, _) = vergleiche(&voll, &klein);
    assert!(mittel > 0.0 && mittel < 3.0, "mittlere Abweichung {mittel:.3} %");
    // Zwischentöne an der Kante: es wurde wirklich vergrößert
    let farben = |px: &[u8]| px.chunks_exact(4).map(|p| [p[0], p[1], p[2]]).collect::<std::collections::HashSet<_>>().len();
    assert!(farben(&klein) > farben(&voll), "{} statt {}", farben(&klein), farben(&voll));
    // zurück: bitgleich wie zuvor
    g.setze_skala3d(1.0);
    assert!(rendere(&mut g, &text, &auf).unwrap().pop().unwrap().1 == voll);
}

#[test]
fn glanzpunkte_ohne_schwarze_loecher() {
    // Fast spiegelnder Boden: der GGX-Glanzpunkt liegt über dem Bereich von Rgba16Float – im Bild steht dort Weiß, kein ∞/∞
    let rest = format!(
        "{BLICK_BODEN}{}teil_neu 3 -> s\nkomp_neu T_S -> st\nfeld_nummer T_S \"bloom\" -> F\nsetze_zahl st F 0.5\nkomp_haenge st s\n",
        belag_wuerfel("0 -0.5 0", "60 1 60")
    );
    let belag = "feld_nummer T_B \"modell\" -> F\nsetze_zahl m F 1\nfeld_nummer T_B \"metall\" -> F\nsetze_zahl m F 1\nfeld_nummer T_B \"glanz\" -> F\nsetze_zahl m F 1\n";
    for sonne in [20.0, 40.0, 10000.0] {
        let Some(px) = zeichne(software(), &belag_szene(sonne, belag, &rest)) else { return };
        let (schwarz, weiss) = px.chunks_exact(4).fold((0, 0), |(s, w), p| (s + (p[..3] == [0; 3]) as u32, w + (p[..3].iter().all(|&c| c > 250)) as u32));
        assert!(schwarz == 0 && weiss > 0, "Sonne {sonne}: {schwarz} schwarze, {weiss} weiße Pixel");
    }
}

#[test]
fn spiegelbild_laeuft_am_rand_nicht_um() {
    // Rote Wand nur am linken Rand: im Spiegelbild des matten Bodens darf sie am rechten Rand nicht auftauchen
    let boden = belag_wuerfel("0 -0.5 0", "60 1 60");
    let belag = "feld_nummer T_B \"modell\" -> F\nsetze_zahl m F 1\nfeld_nummer T_B \"metall\" -> F\nsetze_zahl m F 1\nfeld_nummer T_B \"glanz\" -> F\nsetze_zahl m F 0.45\n";
    let wand = "teil_neu 3 -> w\nteil_lage w -9 5 0\nteil_groesse w 0.2 10 30\nkomp_neu T_K -> k\nsetze_zahl k K_FORM WUERFEL\nsetze_text k K_F \"#ff2010\"\n\
setze_zahl k K_LE 1\nsetze_zahl k K_ST 6\nkomp_haenge k w\n";
    let rest = format!("welt_himmel \"#101018\" \"#101018\"\n{BLICK_BODEN}{boden}{wand}teil_neu 3 -> s\nkomp_neu T_S -> st\nfeld_nummer T_S \"spiegelung\" -> F\nsetze_zahl st F 1\nkomp_haenge st s\n");
    for sparsam in [false, true] {
        let Some(px) = zeichne(Optionen { msaa: 1, sparsam, ..software() }, &belag_szene(0.0, belag, &rest)) else { return };
        // Rotstich je Spalte, Mittel über die untere Bildhälfte
        let rot = |x: u32| (220..360).map(|y| pixel(&px, 640, x, y)).map(|p| p[0] as i32 - p[2] as i32).sum::<i32>() / 140;
        assert!(rot(5) > 60, "sparsam {sparsam}: links fehlt das Spiegelbild der Wand ({})", rot(5));
        for x in 600..640 {
            assert!(rot(x) < 5, "sparsam {sparsam}: Spalte {x} spiegelt die Wand vom linken Rand ({})", rot(x));
        }
    }
}
