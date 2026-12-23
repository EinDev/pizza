#!/bin/sh
# Entwicklung: macht aus der Vorlage eine installierbare Test-App – Programm dazulegen, mit einem Wegwerf-Schlüssel signieren.
#   host/android/probe.sh <vorlage.apk> <programm.pkarton> <ausgabe.apk> [paketname]
# Kein Ersatz für den Packer: Name, Version und Icon bleiben die der Vorlage. Paketname: Standard pizza.probe.
set -eu
[ $# -ge 3 ] || { echo "Aufruf: probe.sh <vorlage.apk> <programm.pkarton> <ausgabe.apk> [paketname]" >&2; exit 2; }
: "${ANDROID_HOME:?ANDROID_HOME fehlt (Android-SDK)}"
werkzeug=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -n 1)
jar=$(ls -d "$ANDROID_HOME"/platforms/android-* | sort -V | tail -n 1)/android.jar
hier=$(cd "$(dirname "$0")" && pwd)
paket=${4:-pizza.probe}
bau=$(mktemp -d "${TMPDIR:-/tmp}/pizza-probe-XXXXXX")
trap 'rm -rf "$bau"' EXIT
cp "$1" "$bau/a.apk"
mkdir "$bau/assets"
cp "$2" "$bau/assets/programm.pkarton"
(cd "$bau" && zip -qX0 a.apk assets/programm.pkarton)
# Paketname: nur das Manifest neu binden (Klassen und Ressourcen hängen nicht an ihm)
"$werkzeug/aapt2" compile --no-crunch --dir "$hier/res" -o "$bau/res.zip"
"$werkzeug/aapt2" link -I "$jar" --manifest "$hier/AndroidManifest.xml" --rename-manifest-package "$paket" --debug-mode --auto-add-overlay -o "$bau/m.apk" "$bau/res.zip"
(cd "$bau" && unzip -qo m.apk AndroidManifest.xml && zip -qX a.apk AndroidManifest.xml)
"$werkzeug/zipalign" -f -P 16 4 "$bau/a.apk" "$bau/b.apk"
keytool -genkeypair -keystore "$bau/schluessel.p12" -storetype PKCS12 -storepass wegwerf -alias probe -keyalg EC -groupname secp256r1 \
  -dname "CN=pizza Probe" -validity 30 2>/dev/null
"$werkzeug/apksigner" sign --ks "$bau/schluessel.p12" --ks-pass pass:wegwerf --min-sdk-version 26 --v4-signing-enabled false --out "$3" "$bau/b.apk"
"$werkzeug/apksigner" verify --min-sdk-version 26 "$3"
echo "$3 ($paket)"
