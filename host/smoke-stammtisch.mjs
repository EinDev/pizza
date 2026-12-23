// Smoke-Test Stammtisch im nativen Host (SPEC §19):  xvfb-run -a node host/smoke-stammtisch.mjs [pfad/zu/pizza-host]
// Zwei Programme mit echtem (unsichtbarem) Theke-Fenster treffen sich über den echten Dienst (durchreiche/): Adresse aus dem Programm und
// aus --stammtisch, Wecken einer wartenden Theke, Neustart des Dienstes, Abschied am Programmende. Braucht eine Anzeige und WebKitGTK
// bzw. WebView2.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:tls";
import { fileURLToPath } from "node:url";

import { starte } from "../durchreiche/server.mjs";

const require = createRequire(import.meta.url);
globalThis.PizzaLang = require("../site/js/pizza.js");
const Pizzaiolo = require("../site/js/pizzaiolo.js");
const exe = process.argv[2] || fileURLToPath(new URL("target/release/pizza-host" + (process.platform === "win32" ? ".exe" : ""), import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "pizza-stammtisch-"));

const PROGRAMM = `
klasse Haupt {
  tiefkühl leer hauptgang(Blech<margherita> args) {
    margherita ich = args.stück(1);
    margherita du = args.stück(2);
    Stammtisch tisch = neu Stammtisch("smoke");
    Theke theke = neu Theke("Smoke", 200, 100);
    tisch.beiStatus(s -> {
      Bote.sage(("status " + s));
      falls (s == "offen") { tisch.lege(ich, 1); }
      falls (s == "zu") { theke.schliesse(); }
    });
    // Runde 1: beide da → Runde 2: nach dem Neustart des Dienstes noch einmal
    tisch.beiAenderung((k, w, von) -> {
      Bote.sage((k + " = " + w));
      falls (tisch.hole("neustart") == ja && tisch.hole(ich) == 1) { tisch.lege(ich, 2); }
      falls (tisch.hole(ich) == 2 && tisch.hole(du) == 2) { tisch.sende("Tschüss von " + ich); }
    });
    tisch.beiNachricht((w, von) -> { Bote.sage((w)); theke.schliesse(); });
    theke.zeige(neu Schild("x"));
    tisch.betrete("SMQK", ich);
    theke.bediene();
    Bote.sage(("fertig"));
  }
}
`;

const k = Pizzaiolo.kompiliere(PROGRAMM);
if (!k.ok) throw new Error("nicht kompilierbar: " + JSON.stringify(k.fehler || k.nichtUnterstuetzt));

/** Programm mit Adresse als Wasm-Abschnitt (wie site/js/exe.js). */
function mitAdresse(adresse) {
  const n = Buffer.from("pizza-stammtisch"), a = Buffer.from(adresse);
  return Buffer.concat([Buffer.from(k.pkarton), Buffer.from([0, 1 + n.length + a.length, n.length]), n, a]);
}

function starteProgramm(name, pkarton, args) {
  const datei = join(tmp, name + ".pkarton");
  writeFileSync(datei, pkarton);
  const env = { ...process.env, NO_COLOR: "1", PIZZA_KEIN_DIALOG: "1", PIZZA_THEKE_UNSICHTBAR: "1", ...args.env };
  const p = spawn(exe, ["--kein-vorrat", "--saat=1", ...(args.optionen || []), datei, ...args.programm], { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const l = { name, aus: "", err: "" };
  p.stdout.on("data", (d) => { l.aus += d; });
  p.stderr.on("data", (d) => { l.err += d; });
  l.ende = new Promise((ok) => p.on("close", (code) => { l.code = code; ok(); }));
  l.toete = () => p.kill();
  return l;
}

let fehler = 0;
const ok = (b, t, l) => {
  console.log((b ? "  ✓  " : "  ✗  ") + t);
  if (!b) { fehler++; for (const x of l || []) console.log(`--- ${x.name} (Exit ${x.code})\n${x.aus}${x.err}`); }
};
async function bis(bedingung, was, laeufe, ms = 60_000) {
  const ende = Date.now() + ms;
  while (!bedingung()) {
    if (Date.now() > ende) { ok(false, was, laeufe); return false; }
    await new Promise((r) => setTimeout(r, 50));
  }
  ok(true, was);
  return true;
}

let dienst = await starte({ port: 0, host: "127.0.0.1", konfig: { daten: join(tmp, "daten") }, log() {} });
const port = dienst.port;
const adresse = `ws://127.0.0.1:${port}/api/stammtisch`;
const laeufe = [];

/** TLS vor dem Dienst mit eigener Zertifizierungsstelle (Linux, braucht openssl): bert kommt dann über wss://. */
async function tls() {
  if (process.platform !== "linux") return null;
  const d = (n) => join(tmp, n);
  const openssl = (...a) => spawnSync("openssl", a, { stdio: "ignore" }).status === 0;
  writeFileSync(d("san"), "subjectAltName=DNS:localhost\nbasicConstraints=CA:FALSE\n");
  const da = openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", d("ca.key"), "-out", d("ca.pem"), "-days", "2", "-subj", "/CN=Test-CA")
    && openssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", d("k.key"), "-out", d("k.csr"), "-subj", "/CN=localhost")
    && openssl("x509", "-req", "-in", d("k.csr"), "-CA", d("ca.pem"), "-CAkey", d("ca.key"), "-CAcreateserial", "-out", d("k.pem"), "-days", "2", "-extfile", d("san"));
  if (!da) { console.log("  –  openssl fehlt: wss:// nicht geprüft"); return null; }
  const s = createServer({ key: readFileSync(d("k.key")), cert: readFileSync(d("k.pem")) }, (c) => {
    const z = connect(port, "127.0.0.1");
    for (const [x, y] of [[c, z], [z, c]]) { x.on("error", () => y.destroy()); x.on("close", () => y.destroy()); x.pipe(y); }
  });
  s.on("tlsClientError", () => {});
  await new Promise((ok) => s.listen(0, ok));
  s.unref();
  return { adresse: `wss://localhost:${s.address().port}/api/stammtisch`, ca: d("ca.pem") };
}
try {
  const a = starteProgramm("anna", mitAdresse(adresse), { programm: ["anna", "bert"], env: { PIZZA_STAMMTISCH: undefined } });
  const sicher = await tls();
  const b = starteProgramm("bert", Buffer.from(k.pkarton), { programm: ["bert", "anna"], optionen: ["--stammtisch=" + (sicher?.adresse || adresse)], env: sicher ? { SSL_CERT_FILE: sicher.ca } : {} });
  laeufe.push(a, b);
  await bis(() => /bert = 1/.test(a.aus) && (/anna = 1/.test(b.aus) || /status offen/.test(b.aus)), "zwei Programme sitzen im selben Raum" + (sicher ? " (eines über wss://)" : ""), laeufe);

  await dienst.schliesse();
  await bis(() => laeufe.every((l) => /status getrennt/.test(l.aus)), "Dienst weg: beide merken es", laeufe);
  dienst = await starte({ port, host: "127.0.0.1", konfig: { daten: join(tmp, "daten") }, log() {} });
  await bis(() => laeufe.every((l) => /getrennt[^]*status offen/.test(l.aus)), "Dienst wieder da: beide kehren zurück", laeufe);

  // ein dritter Gast (Node) ruft Runde 2 aus
  const ws = new WebSocket(adresse);
  ws.onopen = () => ws.send(JSON.stringify({ v: 1, typ: "betrete", bereich: "smoke", code: "SMQK", profil: "C", zuschauen: false }));
  let stand = null;
  ws.onmessage = (m) => {
    const n = JSON.parse(m.data);
    if (n.typ === "raum") { stand = n.stand; ws.send(JSON.stringify({ v: 1, typ: "lege", nr: 1, paare: [["neustart", true]] })); }
  };
  await Promise.race([Promise.all(laeufe.map((l) => l.ende)), new Promise((r) => setTimeout(r, 60_000).unref())]);
  ok(JSON.stringify(stand) === '[["anna",1],["bert",1]]', "der Raum ist nach dem Neustart wieder voll", laeufe);
  ok(laeufe.every((l) => l.code === 0 && /fertig/.test(l.aus)), "Änderungen und Nachrichten wecken die wartende Theke, beide enden mit Exit 0", laeufe);
  ok(laeufe.every((l) => /Tschüss von/.test(l.aus)), "die letzte Nachricht kommt vor dem Programmende noch hinaus", laeufe);
  ws.close();

  if (sicher) {
    const fremd = starteProgramm("fremd", Buffer.from(k.pkarton), { programm: ["a", "b"], optionen: ["--stammtisch=" + sicher.adresse] });
    await fremd.ende;
    ok(/status zu/.test(fremd.aus) && !/offen/.test(fremd.aus), "unbekanntes Zertifikat: keine Verbindung", [fremd]);
  }

  const ohne = starteProgramm("ohne", Buffer.from(k.pkarton), { programm: ["a", "b"], env: { PIZZA_STAMMTISCH: "" } });
  setTimeout(() => ohne.toete(), 8000).unref();
  await ohne.ende;
  ok(/W0105/.test(ohne.err + ohne.aus), "ohne Adresse: W0105", [ohne]);
} finally {
  for (const l of laeufe) if (l.code === undefined) l.toete();
  await dienst.schliesse();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(fehler ? `\n${fehler} Fehler` : "\nAlles gut.");
process.exit(fehler ? 1 : 0);
