#!/bin/sh
# Lädt die Android-Werkzeuge in festen Fassungen mit Prüfsumme von dl.google.com – dieselben für Docker-Image und CI.
#   host/android/sdk.sh <ordner> <paket>…     Pakete: ndk · build-tools · platform (zum Bauen) · emulator (für die Prüfung am Gerät)
# Danach: ANDROID_HOME=<ordner> ANDROID_NDK_HOME=<ordner>/ndk/<fassung> (die Zeilen gibt das Skript am Ende aus).
#
# Ausgepackt wird nur, was baue.sh braucht (NDK 2,3 GB → 0,4 GB). Braucht curl, unzip, sha256sum. Schon Vorhandenes bleibt.
# Neue Fassung: Dateiname aus https://dl.google.com/android/repository/repository2-3.xml (System-Image: sys-img/android/sys-img2-3.xml),
# laden, gegen die SHA-1 dort prüfen, hier `sha256sum` eintragen. Mit dem Laden gilt die Lizenz des Android-SDK
# (https://developer.android.com/studio/terms).
set -eu
[ $# -ge 2 ] || { echo "Aufruf: sdk.sh <ordner> <paket>…" >&2; exit 2; }
mkdir -p "$1"
ziel=$(cd "$1" && pwd)
shift
temp=$ziel/.laden-$$
trap 'rm -rf "$temp"' EXIT

NDK=30.0.16248370 # r30
BUILD_TOOLS=37.0.0
PLATTFORM=android-37.0
ANDROID=34 # Fassung des Telefons im Emulator

# hole <datei> <sha256> <ordner in der zip> <zielordner> <muster>… – Muster relativ zum Ordner in der zip, ohne = alles
hole() {
  datei=$1 sha=$2 innen=$3 nach=$ziel/$4
  shift 4
  if [ -f "$nach/.fertig" ] && [ "$(cat "$nach/.fertig")" = "$sha" ]; then return; fi
  echo ">> $datei" >&2
  rm -rf "$temp" "$nach"
  mkdir -p "$temp" "$(dirname "$nach")"
  curl -fsSL --retry 5 --retry-all-errors --connect-timeout 30 -o "$temp/a.zip" "https://dl.google.com/android/repository/$datei"
  echo "$sha  $temp/a.zip" | sha256sum -c - >/dev/null || { echo "Prüfsumme von $datei stimmt nicht" >&2; exit 1; }
  n=$#
  while [ "$n" -gt 0 ]; do
    set -- "$@" "$innen/$1"
    shift
    n=$((n - 1))
  done
  unzip -q "$temp/a.zip" "$@" -d "$temp"
  mv "$temp/$innen" "$nach"
  rm -rf "$temp"
  echo "$sha" > "$nach/.fertig"
}

for paket in "$@"; do
  case $paket in
    ndk) # Compiler nur zum Linken; Bibliotheken nur für die drei ABIs ab Android 8 (API 26)
      l=toolchains/llvm/prebuilt/linux-x86_64
      hole android-ndk-r30-linux.zip 753611f410d002cfcd3f3dc2ef49aad532089d3180b436c060a90bf0fcb64df2 android-ndk-r30 "ndk/$NDK" \
        source.properties NOTICE "$l/bin/clang" "$l/bin/clang-[0-9]*" "$l/bin/*android*26-clang" "$l/bin/ld" "$l/bin/ld.lld" "$l/bin/lld" \
        "$l/bin/llvm-ar" "$l/bin/llvm-readelf" "$l/bin/llvm-readobj" "$l/lib/libxml2*" "$l/lib/clang/*/include/*" \
        "$l/lib/clang/*/lib/linux/libclang_rt.builtins-*" "$l/lib/clang/*/lib/linux/aarch64/*" "$l/lib/clang/*/lib/linux/arm/*" \
        "$l/lib/clang/*/lib/linux/x86_64/*" "$l/sysroot/usr/include/*" "$l/sysroot/usr/lib/aarch64-linux-android/26/*" \
        "$l/sysroot/usr/lib/arm-linux-androideabi/26/*" "$l/sysroot/usr/lib/x86_64-linux-android/26/*" ;;
    build-tools)
      hole build-tools_r37_linux.zip 01af179347cbcd9c208b7f8171f7b21f6dd1d2f85bcd15e88caa51d5d7b86060 android-37.0 "build-tools/$BUILD_TOOLS" \
        source.properties NOTICE.txt aapt aapt2 apksigner core-lambda-stubs.jar d8 zipalign 'lib/*' 'lib64/libc++*' ;;
    platform)
      hole platform-37.0_r02.zip 840b23e827f96e64aea4c89a1194aac3dc5f6bad37edb231c5c795d890330e8d android-37.0 "platforms/$PLATTFORM" \
        source.properties android.jar ;;
    emulator)
      hole platform-tools_r37.0.3-linux.zip 214548146cadb2ca3508143d8a1d4be4c59de5bb837253e3ede89ed74cf450d1 platform-tools platform-tools
      hole emulator-linux_x64-16970787.zip a4405349d8a9c52136ab7861e5331dc40e85574bd91cb8889a298a2ff4c52e26 emulator emulator
      hole sys-img/android/x86_64-34_r04.zip b57f6386af25b0fe5488e77196b43c03778c6760e6f4311611d090391b9cb2b3 x86_64 "system-images/android-$ANDROID/default/x86_64" ;;
    *) echo "Unbekanntes Paket: $paket" >&2; exit 2 ;;
  esac
done
echo "ANDROID_HOME=$ziel"
echo "ANDROID_NDK_HOME=$ziel/ndk/$NDK"
