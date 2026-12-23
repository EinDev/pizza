#!/usr/bin/env node
/*
 * Test für site/js/apk.js mit den echten Android-Werkzeugen:  node host/test-apk-js.js
 *  - baut aus dem Vertrag eine winzige Vorlage (aapt2, javac, d8, zipalign) und daraus mit PizzaExe/PizzaApk fertige APKs
 *  - prüft sie mit apksigner (v2 + v3, ab Android 8), zipalign (4 Byte, .so 16 KiB), aapt2 (Paket, Name, Version, Symbol)
 *  - unterschreibt mit vorhandenen Schlüsseln aus frischen keytool-Dateien (K-189) und vergleicht das Zertifikat mit keytool
 *  - optional auf einem laufenden Gerät/Emulator (PIZZA_APK_GERAET=1): installieren, Programm lesen, Update behält Daten
 * Braucht ANDROID_HOME (build-tools, platforms) und Java; fehlt eines, wird der Test übersprungen (Exit 0). Das Format selbst
 * prüft ui/test/apk.mjs immer, ohne SDK.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const PizzaExe = require(path.join(__dirname, '..', 'site', 'js', 'exe.js'));
const PizzaApk = require(path.join(__dirname, '..', 'site', 'js', 'apk.js'));

const win = process.platform === 'win32';
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || '';
const neueste = (ordner) => {
  try { return path.join(sdk, ordner, fs.readdirSync(path.join(sdk, ordner)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop()); } catch (e) { return ''; }
};
const bt = neueste('build-tools'), plattform = path.join(neueste('platforms'), 'android.jar');
const fehlt = !sdk ? 'ANDROID_HOME ist nicht gesetzt' : !fs.existsSync(bt) ? 'build-tools fehlen' : !fs.existsSync(plattform) ? 'platforms fehlen'
  : spawnSync('javac', ['-version']).status !== 0 ? 'javac fehlt' : '';
if (fehlt) { console.log('ÜBERSPRUNGEN: APK-Prüfung mit dem Android-SDK (' + fehlt + ').'); process.exit(0); }

let fehler = 0;
const ok = (b, t) => { console.log((b ? '  ✓  ' : '  ✗  ') + t); if (!b) fehler++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pizza-apk-js-'));
function lauf(cmd, args, opt) {
  const r = spawnSync(cmd, args, Object.assign({ encoding: 'utf8', maxBuffer: 1 << 26, shell: win && /\.bat$/.test(cmd) }, opt));
  return { status: r.status, aus: (r.stdout || '') + (r.stderr || '') + (r.error ? r.error.message : '') };
}
const werkzeug = (n) => path.join(bt, n + (win ? (/^(d8|apksigner)$/.test(n) ? '.bat' : '.exe') : ''));
function muss(cmd, args, opt) {
  const r = lauf(cmd, args, opt);
  if (r.status !== 0) { console.error(path.basename(cmd) + ' ' + args.join(' ') + '\n' + r.aus); process.exit(2); }
  return r.aus;
}

/** Einfarbiges quadratisches PNG. */
function png(n, farbe) {
  const stueck = (art, d) => { const k = Buffer.concat([Buffer.from(art), d]), aus = Buffer.alloc(k.length + 8); aus.writeUInt32BE(d.length); k.copy(aus, 4); aus.writeUInt32BE(zlib.crc32 ? zlib.crc32(k) : crc(k), k.length + 4); return aus; };
  const kopf = Buffer.alloc(13); kopf.writeUInt32BE(n, 0); kopf.writeUInt32BE(n, 4); kopf[8] = 8; kopf[9] = 2;
  const zeile = Buffer.concat([Buffer.from([0]), Buffer.concat(Array(n).fill(Buffer.from(farbe)))]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), stueck('IHDR', kopf), stueck('IDAT', zlib.deflateSync(Buffer.concat(Array(n).fill(zeile)))), stueck('IEND', Buffer.alloc(0))]);
}
function crc(b) { let c = -1; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return (c ^ -1) >>> 0; }

const MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="pizza.vorlage" android:versionCode="1" android:versionName="PIZZA_VERSION">
  <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="37"/>
  <application android:label="PIZZA_NAME" android:icon="@mipmap/symbol" android:allowBackup="false" android:extractNativeLibs="false">
    <activity android:name="pizza.huelle.Huelle" android:exported="true" android:label="PIZZA_NAME">
      <intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter>
    </activity>
  </application>
</manifest>`;
// Meldet Paket, Name, Programmgröße und wie oft diese Installation schon gestartet wurde (Daten überleben ein Update).
const HUELLE = `package pizza.huelle;
public class Huelle extends android.app.Activity {
  protected void onCreate(android.os.Bundle b) {
    super.onCreate(b);
    try (java.io.InputStream e = getAssets().open("programm.pkarton")) {
      android.content.SharedPreferences p = getSharedPreferences("s", 0);
      int n = p.getInt("starts", 0) + 1;
      p.edit().putInt("starts", n).commit();
      android.util.Log.i("PizzaApkTest", getPackageName() + "|" + getApplicationInfo().loadLabel(getPackageManager()) + "|" + e.readAllBytes().length + "|start " + n
        + "|symbol " + getApplicationInfo().loadIcon(getPackageManager()).getIntrinsicWidth());
    } catch (Exception f) { android.util.Log.e("PizzaApkTest", "Fehler", f); }
  }
}`;

/** adaptiv: das Symbol ist zusätzlich ein <adaptive-icon> mit PNG-Vordergrund (so macht es die echte Vorlage). */
function baueVorlage(adaptiv) {
  const v = path.join(tmp, adaptiv ? 'vorlage-adaptiv' : 'vorlage'), p = (...x) => path.join(v, ...x);
  for (const d of ['res/mipmap-mdpi', 'res/mipmap-xxhdpi', 'java/pizza/huelle', 'klassen', 'lib/x86_64', 'lib/arm64-v8a']) fs.mkdirSync(p(d), { recursive: true });
  fs.writeFileSync(p('AndroidManifest.xml'), MANIFEST);
  fs.writeFileSync(p('java/pizza/huelle/Huelle.java'), HUELLE);
  fs.writeFileSync(p('res/mipmap-mdpi/symbol.png'), png(48, [216, 64, 47]));
  fs.writeFileSync(p('res/mipmap-xxhdpi/symbol.png'), png(144, [216, 64, 47]));
  if (adaptiv) {
    for (const d of ['res/mipmap-anydpi-v26', 'res/drawable-nodpi', 'res/values']) fs.mkdirSync(p(d));
    fs.writeFileSync(p('res/drawable-nodpi/vorn.png'), png(432, [216, 64, 47]));
    fs.writeFileSync(p('res/values/farben.xml'), '<resources><color name="grund">#fff</color></resources>');
    fs.writeFileSync(p('res/mipmap-anydpi-v26/symbol.xml'), '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/grund"/><foreground android:drawable="@drawable/vorn"/></adaptive-icon>');
  }
  for (const abi of ['x86_64', 'arm64-v8a']) fs.writeFileSync(p('lib', abi, 'libpizza_host.so'), crypto.randomBytes(70001));
  muss(werkzeug('aapt2'), ['compile', '--dir', p('res'), '-o', p('res.zip')]);
  muss(werkzeug('aapt2'), ['link', '-I', plattform, '--manifest', p('AndroidManifest.xml'), '-o', p('roh.apk'), p('res.zip')]);
  muss('javac', ['--release', '17', '-Xlint:-options', '-classpath', plattform, '-d', p('klassen'), p('java/pizza/huelle/Huelle.java')]);
  muss(werkzeug('d8'), ['--release', '--min-api', '26', '--lib', plattform, '--output', v, p('klassen/pizza/huelle/Huelle.class')]);
  muss(werkzeug('aapt'), ['add', '-0', 'so', 'roh.apk', 'classes.dex', 'lib/x86_64/libpizza_host.so', 'lib/arm64-v8a/libpizza_host.so'], { cwd: v });
  muss(werkzeug('zipalign'), ['-f', '-P', '16', '4', p('roh.apk'), p('vorlage.apk')]);
  return fs.readFileSync(p('vorlage.apk'));
}

(async () => {
  const vorlage = baueVorlage();
  const pkarton = fs.readFileSync(path.join(__dirname, 'tests', 'demo.pkarton'));
  const ziel = { id: 'android', name: 'Android (APK)', triple: 'android', art: 'apk', endung: '.apk', datei: 'vorlage.apk', groesse: vorlage.length,
    sha256: crypto.createHash('sha256').update(vorlage).digest('hex'), theke: true, gruppen: ['theke', 'vorrat', 'echtzeit', 'kueche', 'herd', 'klang'] };
  const fetch = async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array(vorlage).buffer });
  const schluessel = await PizzaApk.schluessel.holeOderErzeuge();
  const baue = async (datei, optionen, programm = pkarton) => {
    const blob = await PizzaExe.baue(programm, ziel, Object.assign({ basis: 'bin', fetch, projektId: 'test-apk-js', name: 'Test', schluessel }, optionen));
    const p = path.join(tmp, datei + '.apk');
    fs.writeFileSync(p, Buffer.from(await blob.arrayBuffer()));
    return p;
  };
  const pruefe = (p, was, abdruck = schluessel.fingerabdruck) => {
    const s = lauf(werkzeug('apksigner'), ['verify', '--verbose', '--print-certs', '--min-sdk-version', '26', p]);
    ok(s.status === 0 && /Scheme v2\): true/.test(s.aus) && /Scheme v3\): true/.test(s.aus) && !/WARNING/.test(s.aus) && s.aus.includes('SHA-256 digest: ' + abdruck), was + ': apksigner v2 + v3, Zertifikat des Schlüssels' + (s.status ? '\n' + s.aus : ''));
    const z = lauf(werkzeug('zipalign'), ['-c', '-P', '16', '4', p]);
    ok(z.status === 0, was + ': zipalign 4 Byte / 16 KiB' + (z.status ? '\n' + z.aus : ''));
    const b = lauf(werkzeug('aapt2'), ['dump', 'badging', p]);
    if (b.status !== 0) { ok(false, was + ': aapt2 dump badging\n' + b.aus); return {}; }
    const m = /^package: name='([^']*)' versionCode='(\d+)' versionName='([^']*)'/m.exec(b.aus) || [];
    const label = /^application-label:'(.*)'$/m.exec(b.aus);
    // aapt2 schreibt " und \ mit \ davor
    return { paket: m[1], versionCode: Number(m[2]), versionName: m[3], label: label && label[1].replace(/\\(.)/g, '$1'), aus: b.aus };
  };

  const paket = await PizzaApk.anwendungsId('test-apk-js');
  const erste = await baue('erste', { name: 'Teigball.pizza', versionCode: 1000 });
  const e = pruefe(erste, 'einfach');
  ok(e.paket === paket && e.label === 'Teigball' && e.versionCode === 1000 && /launchable-activity: name='pizza\.huelle\.Huelle' +label='Teigball'/.test(e.aus) && !/uses-permission/.test(e.aus), 'Paket, Name, Version, Startseite (' + e.paket + ', ' + e.versionName + ')');
  ok(lauf(werkzeug('zipalign'), ['-c', '-P', '16', '4', erste]).status === 0 && !lauf(werkzeug('aapt2'), ['dump', 'xmlstrings', erste, '--file', 'AndroidManifest.xml']).aus.match(/PIZZA_|pizza\.vorlage/), 'keine Platzhalter mehr im Manifest');

  for (const [name, soll] of [['Süße Käse-Größe', 'Süße Käse-Größe'], ['🍕 Spiel 👩‍🍳', '🍕 Spiel 👩‍🍳'], ['Luigi\'s "Beste" <&> \\n', 'Luigi\'s "Beste" <&> \\n'], ['', 'pizza'], ['x'.repeat(5000), 'x'.repeat(80)], ['日本のピザ', '日本のピザ'], ['@string/app', '@string/app']]) {
    const r = pruefe(await baue('name', { name }), 'Name ' + JSON.stringify(name.slice(0, 20)));
    ok(r.label === soll, '  Name erscheint als ' + JSON.stringify(r.label));
  }

  // Alle Größen des Symbols ersetzt, Datei byte-gleich in der APK
  const symbol = png(512, [20, 120, 60]);
  const mit = await baue('symbol', { symbol });
  const r = pruefe(mit, 'eigenes Symbol');
  const pfade = [...new Set([...String(r.aus).matchAll(/^application-icon-\d+:'(.*)'$/gm)].map((m) => m[1]))];
  const aus = path.join(tmp, 'aus');
  fs.mkdirSync(aus);
  muss('jar', ['xf', mit], { cwd: aus });
  ok(pfade.length === 2 && pfade.every((p) => fs.readFileSync(path.join(aus, p)).equals(symbol)), 'Symbol ersetzt: ' + pfade.join(', '));
  ok(fs.readFileSync(path.join(aus, 'assets', 'programm.pkarton')).equals(pkarton), 'assets/programm.pkarton byte-gleich');

  const pa = path.join(tmp, 'adaptiv.apk'), da = path.join(tmp, 'aus-adaptiv');
  fs.writeFileSync(pa, await PizzaApk.baue(baueVorlage(true), pkarton, { name: 'Test', projektId: 'test-apk-js', schluessel, symbol }));
  pruefe(pa, 'adaptives Symbol');
  fs.mkdirSync(da);
  muss('jar', ['xf', pa], { cwd: da });
  const bilder = fs.readdirSync(path.join(da, 'res'), { recursive: true }).filter((n) => /\.png$/.test(n));
  ok(bilder.length === 3 && bilder.every((n) => fs.readFileSync(path.join(da, 'res', n)).equals(symbol)), 'Vordergrund des adaptiven Symbols ersetzt: ' + bilder.join(', '));

  // Großes Programm (Custom Section mit 70 MB, wie viele eingebackene Modelle)
  const n = 70e6, leb = []; for (let x = n; ;) { leb.push(x > 127 ? (x & 127) | 128 : x); x >>>= 7; if (!x) break; }
  const gross = Buffer.concat([pkarton, Buffer.from([0, ...leb]), Buffer.from([1, 0x78]), Buffer.alloc(n - 2, 7)]);
  pruefe(await baue('gross', {}, gross), 'großes Programm (' + Math.round(gross.length / 1e6) + ' MB)');

  // Erneuter Export: gleiche App, höhere Version, gleiches Zertifikat; nach Sicherung/Laden derselbe Schlüssel
  const wieder = await PizzaApk.schluessel.laden(await PizzaApk.schluessel.sichern());
  ok(wieder.fingerabdruck === schluessel.fingerabdruck, 'Sicherung laden → gleicher Schlüssel');
  const zweite = await baue('zweite', { name: 'Teigball', versionCode: 1001, schluessel: wieder, symbol });
  const z = pruefe(zweite, 'erneuter Export');
  ok(z.paket === e.paket && z.versionCode === 1001, 'Update derselben App');

  // Vorhandene Schlüssel: neue und alte keytool-Verschlüsselung, RSA und EC; ein mit apksigner gebautes „altes“ APK hat dasselbe Zertifikat
  const geheim = 'geheim fuer 3 APKs';
  for (const [name, alt, ...art] of [['ec', false, '-keyalg', 'EC', '-groupname', 'secp256r1'], ['rsa2048', true, '-keyalg', 'RSA', '-keysize', '2048'],
    ['rsa3072', false, '-keyalg', 'RSA', '-keysize', '3072'], ['rsa4096', false, '-keyalg', 'RSA', '-keysize', '4096'], ['ec-alt', true, '-keyalg', 'EC', '-groupname', 'secp256r1']]) {
    const ks = path.join(tmp, name + '.keystore'), zugang = ['-keystore', ks, '-storepass', geheim, '-alias', 'verzug'];
    muss('keytool', [...(alt ? ['-J-Dkeystore.pkcs12.legacy'] : []), '-genkeypair', '-storetype', 'PKCS12', ...zugang, ...art, '-dname', 'CN=Alte App, O=Test', '-validity', '9999']);
    const [s] = await PizzaApk.schluessel.oeffne(fs.readFileSync(ks), geheim);
    const soll = /SHA256: ([0-9A-F:]+)/.exec(muss('keytool', ['-list', '-v', ...zugang]))[1].replace(/:/g, '').toLowerCase();
    ok(s.fingerabdruck === soll, name + ': Fingerabdruck wie keytool');
    const alteApp = path.join(tmp, name + '-alt.apk');
    muss(werkzeug('apksigner'), ['sign', '--ks', ks, '--ks-pass', 'pass:' + geheim, '--out', alteApp, path.join(tmp, 'vorlage', 'vorlage.apk')]);
    ok(lauf(werkzeug('apksigner'), ['verify', '--print-certs', alteApp]).aus.includes('SHA-256 digest: ' + soll), name + ': die „installierte“ App hat dieses Zertifikat');
    const r = pruefe(await baue(name, { schluessel: s, paket: 'dev.ein.verzugsrechner', versionCode: 5, versionName: '2.0', name: 'Verzugsrechner' }), name, soll);
    ok(r.paket === 'dev.ein.verzugsrechner' && r.versionCode === 5 && r.versionName === '2.0' && r.label === 'Verzugsrechner', name + ': Paket, Version, Name');
  }

  if (process.env.PIZZA_APK_GERAET === '1') {
    const adb = path.join(sdk, 'platform-tools', 'adb' + (win ? '.exe' : ''));
    const zeile = () => {
      lauf(adb, ['logcat', '-c']);
      const s = lauf(adb, ['shell', 'am', 'start', '-W', '-n', paket + '/pizza.huelle.Huelle']);
      for (let i = 0; i < 60; i++) {
        const l = lauf(adb, ['logcat', '-d', '-v', 'raw', '-s', 'PizzaApkTest:*']).aus.split(/\r?\n/).find((x) => x.startsWith(paket + '|') || /Fehler/.test(x));
        if (l) return l;
        spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},2000)']);
      }
      return 'keine Meldung: ' + s.aus;
    };
    const i1 = lauf(adb, ['install', erste]);
    ok(/Success/.test(i1.aus), 'Gerät: installiert ' + i1.aus.trim());
    const l1 = zeile();
    ok(l1.startsWith(paket + '|Teigball|' + pkarton.length + '|start 1|'), 'Gerät: läuft – ' + l1);
    const i2 = lauf(adb, ['install', '-r', zweite]);
    ok(/Success/.test(i2.aus), 'Gerät: Update angenommen ' + i2.aus.trim());
    const l2 = zeile();
    ok(l2.startsWith(paket + '|Teigball|' + pkarton.length + '|start 2|'), 'Gerät: Daten überleben das Update – ' + l2);
    lauf(adb, ['uninstall', paket]);
  }

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fehler ? '\n' + fehler + ' Fehler' : '\nAlles gut.');
  process.exit(fehler ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
