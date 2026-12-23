#!/bin/sh
# Baut die APK-Vorlage für kompilierte pizza-Programme (ohne Programm, ohne Signatur) – ohne Gradle, nur mit dem SDK:
#   host/android/baue.sh <ausgabeordner>   → <ausgabeordner>/pizza-host-android-<sha12>.apk
# Der Packer (Playground, bin/pizza.js) ersetzt Name, Paket, Version und Icon, legt assets/programm.pkarton dazu und signiert.
#
# Braucht: ANDROID_HOME (platforms, build-tools), ANDROID_NDK_HOME, Java 17+, cargo mit den Rust-Zielen der ABIs, zip.
#   PIZZA_ANDROID_ABIS     Standard "arm64-v8a armeabi-v7a x86_64"; Entwicklung am Emulator: x86_64
#   PIZZA_ANDROID_PROFIL   Cargo-Profil, Standard release; `schnell` baut in einem Bruchteil der Zeit (größer, langsamer)
#   PIZZA_ANDROID_JOBS     cargo -j
#   PIZZA_ANDROID_NUR_RUST 1 = nur cargo, keine Vorlage (Docker baut so die Abhängigkeiten vorab)
#   CARGO_TARGET_DIR       Standard host/android/target
set -eu
export TZ=UTC # touch und zip müssen dieselbe Zeitzone meinen
hier=$(cd "$(dirname "$0")" && pwd)
[ $# -eq 1 ] || { echo "Aufruf: baue.sh <ausgabeordner>" >&2; exit 2; }
: "${ANDROID_HOME:?ANDROID_HOME fehlt (Android-SDK)}" "${ANDROID_NDK_HOME:?ANDROID_NDK_HOME fehlt (Android-NDK)}"
mkdir -p "$1"
aus=$(cd "$1" && pwd)
MIN=26 # wie minSdkVersion im Manifest

# neueste installierte Fassung
neueste() { ls -d "$1"* 2>/dev/null | sort -V | tail -n 1; }
werkzeug=$(neueste "$ANDROID_HOME/build-tools/")
jar=$(neueste "$ANDROID_HOME/platforms/android-")/android.jar
[ -x "$werkzeug/aapt2" ] && [ -f "$jar" ] || { echo "build-tools oder platforms fehlen in $ANDROID_HOME" >&2; exit 2; }
llvm=$(neueste "$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/")/bin

abis=${PIZZA_ANDROID_ABIS:-arm64-v8a armeabi-v7a x86_64}
profil=${PIZZA_ANDROID_PROFIL:-release}
ziel=${CARGO_TARGET_DIR:-$hier/target}
bau=$(mktemp -d "${TMPDIR:-/tmp}/pizza-apk-XXXXXX")
trap 'rm -rf "$bau"' EXIT
mkdir -p "$bau/apk" "$bau/klassen" "$bau/r" "$bau/assets/theke"

# ---- Rust: libpizza_host.so je ABI
for abi in $abis; do
  case $abi in
    arm64-v8a) tripel=aarch64-linux-android clang=aarch64-linux-android ;;
    armeabi-v7a) tripel=armv7-linux-androideabi clang=armv7a-linux-androideabi ;;
    x86_64) tripel=x86_64-linux-android clang=x86_64-linux-android ;;
    *) echo "Unbekannte ABI: $abi" >&2; exit 2 ;;
  esac
  gross=$(echo "$tripel" | tr 'a-z-' 'A-Z_')
  # 16-KB-Seiten (Android 15+); Verweistabellen gepackt (ab API 23, spart rund 6 %); Pfade des Baurechners raus, damit gleiche
  # Quellen die gleiche Vorlage ergeben
  env "CARGO_TARGET_${gross}_LINKER=$llvm/$clang$MIN-clang" \
      "CARGO_TARGET_${gross}_RUSTFLAGS=-Clink-arg=-Wl,-z,max-page-size=16384 -Clink-arg=-Wl,--pack-dyn-relocs=android -Clink-arg=-Wl,--build-id=none --remap-path-prefix=$(cd "$hier/../.." && pwd)=pizza --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=cargo" \
      "CC_$(echo "$tripel" | tr - _)=$llvm/$clang$MIN-clang" "AR_$(echo "$tripel" | tr - _)=$llvm/llvm-ar" \
      cargo build --manifest-path "$hier/Cargo.toml" --locked --profile "$profil" --target "$tripel" ${PIZZA_ANDROID_JOBS:+-j "$PIZZA_ANDROID_JOBS"}
  mkdir -p "$bau/apk/lib/$abi"
  cp "$ziel/$tripel/$profil/libpizza_host.so" "$bau/apk/lib/$abi/"
done
[ "${PIZZA_ANDROID_NUR_RUST:-0}" != 1 ] || exit 0

# ---- Ressourcen und Manifest (PNG unverändert lassen: der Packer tauscht das Icon Byte für Byte)
cp "$hier"/../../site/js/theke/fenster.html "$hier"/../../site/js/theke/*.js "$hier"/../../site/js/theke/*.css "$bau/assets/theke/"
"$werkzeug/aapt2" compile --no-crunch --dir "$hier/res" -o "$bau/res.zip"
"$werkzeug/aapt2" link -I "$jar" --manifest "$hier/AndroidManifest.xml" -A "$bau/assets" --java "$bau/r" --custom-package pizza.huelle \
  --auto-add-overlay -o "$bau/ressourcen.apk" "$bau/res.zip"

# ---- Java → DEX. Java 8 als Quellstand: nur so nimmt javac die Klassen aus android.jar statt der eigenen.
javac -nowarn -Xlint:all,-options,-processing,-classfile -Werror -encoding UTF-8 -source 8 -target 8 \
  -bootclasspath "$jar:$werkzeug/core-lambda-stubs.jar" -d "$bau/klassen" "$hier"/java/pizza/huelle/*.java "$bau/r/pizza/huelle/R.java"
find "$bau/klassen" -name '*.class' | LC_ALL=C sort > "$bau/klassen.txt"
"$werkzeug/d8" --release --min-api "$MIN" --lib "$jar" --output "$bau/apk" @"$bau/klassen.txt"

# ---- Zusammensetzen: feste Zeitstempel und Reihenfolge; Bibliotheken unkomprimiert (extractNativeLibs=false)
cp "$bau/ressourcen.apk" "$bau/roh.apk"
find "$bau/apk" -exec touch -t 198001010000 {} +
(cd "$bau/apk" && zip -qX "$bau/roh.apk" classes.dex && find lib -name '*.so' | LC_ALL=C sort | zip -qX0 "$bau/roh.apk" -@)
"$werkzeug/zipalign" -f -P 16 4 "$bau/roh.apk" "$bau/vorlage.apk"
"$werkzeug/zipalign" -c -P 16 4 "$bau/vorlage.apk"

sha=$(sha256sum "$bau/vorlage.apk" | cut -c1-12)
mv "$bau/vorlage.apk" "$aus/pizza-host-android-$sha.apk"
chmod 644 "$aus/pizza-host-android-$sha.apk"
echo "$aus/pizza-host-android-$sha.apk"
