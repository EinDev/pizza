#!/bin/sh
# Prüft eine Vorlage aus baue.sh auf alles, worauf sich Packer und Android verlassen (läuft in baue-ziele.sh und CI):
#   host/android/pruefe.sh <vorlage.apk>      PIZZA_ANDROID_ABIS wie baue.sh
# Ausrichtung (4 Byte, .so auf 16-KB-Seiten), Platzhalter des Manifests, keine Berechtigungen, nur die eine Activity nach außen,
# Speicherart der Einträge, Abhängigkeiten der Bibliotheken, Größe. Braucht ANDROID_HOME, unzip, readelf (oder das des NDK).
set -eu
[ $# -eq 1 ] || { echo "Aufruf: pruefe.sh <vorlage.apk>" >&2; exit 2; }
: "${ANDROID_HOME:?ANDROID_HOME fehlt (Android-SDK)}"
apk=$1
abis=${PIZZA_ANDROID_ABIS:-arm64-v8a armeabi-v7a x86_64}
# Obergrenzen in Bytes: ganze Vorlage und gepackt, wie sie der Webserver überträgt. Wächst eine App spürbar, soll das auffallen.
HOECHSTENS=22000000
HOECHSTENS_GEPACKT=10000000
werkzeug=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -n 1)
readelf=readelf
command -v readelf >/dev/null 2>&1 || readelf=$(ls "$ANDROID_NDK_HOME"/toolchains/llvm/prebuilt/*/bin/llvm-readelf)
bau=$(mktemp -d "${TMPDIR:-/tmp}/pizza-pruefe-XXXXXX")
trap 'rm -rf "$bau"' EXIT
fehler=0
falsch() { echo "FEHLER: $*" >&2; fehler=1; }
# hat <was> <genaue Zeile>
hat() { grep -Fxq -- "$2" "$bau/$1" || falsch "$1 ohne: $2"; }

"$werkzeug/zipalign" -c -P 16 4 "$apk" || falsch "zipalign: nicht ausgerichtet"

# ---- Manifest: Platzhalter wörtlich, sonst findet der Packer sie nicht
"$werkzeug/aapt2" dump badging "$apk" > "$bau/angaben" 2>/dev/null || falsch "aapt2 liest die Vorlage nicht"
grep -q "^package: name='pizza.vorlage' versionCode='1' versionName='PIZZA_VERSION' " "$bau/angaben" || falsch "Paket, versionCode oder versionName"
hat angaben "application-label:'PIZZA_NAME'"
hat angaben "minSdkVersion:'26'"
hat angaben "targetSdkVersion:'37'"
grep -q "^launchable-activity: name='pizza.huelle.Huelle'" "$bau/angaben" || falsch "Startseite pizza.huelle.Huelle fehlt"
for a in $abis; do echo "$a"; done | sort > "$bau/abis"
sed -n 's/^native-code: //p' "$bau/angaben" | tr -d "'" | tr ' ' '\n' | sort | cmp -s - "$bau/abis" || falsch "ABIs: $(sed -n 's/^native-code: //p' "$bau/angaben") statt $abis"
! grep "^uses-permission" "$bau/angaben" || falsch "Berechtigungen (es soll keine geben)"
"$werkzeug/aapt2" dump xmltree --file AndroidManifest.xml "$apk" > "$bau/manifest"
[ "$(grep -c 'android:exported.*=true' "$bau/manifest")" = 1 ] || falsch "genau eine Komponente darf von außen startbar sein"
! grep -q 'android:debuggable.*=true' "$bau/manifest" || falsch "debuggable"

# ---- Einträge: was Android einblendet bzw. der Packer tauscht, liegt unkomprimiert
unzip -Zv "$apk" > /dev/null || falsch "zip beschädigt"
unzip -v "$apk" | awk 'NF == 8 { print $2, $8 }' > "$bau/eintraege"
for a in $abis; do hat eintraege "Stored lib/$a/libpizza_host.so"; done
hat eintraege "Stored resources.arsc"
hat eintraege "Stored res/drawable-nodpi-v4/icon_vordergrund.png"
grep -q ' classes.dex$' "$bau/eintraege" || falsch "classes.dex fehlt"
for d in fenster.html fenster.js fenster.css theke.js theke.css; do grep -q " assets/theke/$d\$" "$bau/eintraege" || falsch "assets/theke/$d fehlt"; done
! grep -E ' (META-INF/|assets/programm\.pkarton)' "$bau/eintraege" || falsch "Signatur oder Programm in der Vorlage"

# ---- Bibliotheken: 16-KB-Seiten, nur NDK-Bibliotheken, die es ab Android 8 auf jedem Gerät gibt
unzip -q "$apk" 'lib/*' -d "$bau"
for a in $abis; do
  so=$bau/lib/$a/libpizza_host.so
  [ -f "$so" ] || continue
  "$readelf" -lW "$so" | awk '$1 == "LOAD" { n++; if ($NF != "0x4000") exit 1 } END { if (!n) exit 1 }' || falsch "$a: Segmente nicht auf 16 KB ausgerichtet"
  "$readelf" -dW "$so" > "$bau/dyn"
  fremd=$(sed -n 's/.*(NEEDED).*\[\(.*\)\].*/\1/p' "$bau/dyn" | grep -Evx 'lib(android|log|dl|m|c|aaudio)\.so' | tr '\n' ' ' || true)
  [ -z "$fremd" ] || falsch "$a: hängt ab von $fremd"
  ! grep -q TEXTREL "$bau/dyn" || falsch "$a: TEXTREL"
  "$readelf" -SW "$so" | grep -q '\.debug_info' && falsch "$a: enthält Debugdaten"
  echo "$a: $(wc -c < "$so") Bytes, gepackt $(gzip -9 -c "$so" | wc -c)"
done

groesse=$(wc -c < "$apk")
gepackt=$(gzip -9 -c "$apk" | wc -c)
echo "Vorlage: $groesse Bytes, gepackt $gepackt"
[ "$groesse" -le "$HOECHSTENS" ] || falsch "größer als $HOECHSTENS Bytes"
[ "$gepackt" -le "$HOECHSTENS_GEPACKT" ] || falsch "gepackt größer als $HOECHSTENS_GEPACKT Bytes"
[ "$fehler" = 0 ] && echo "Vorlage in Ordnung"
exit "$fehler"
