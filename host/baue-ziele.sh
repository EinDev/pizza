#!/bin/sh
# Baut vorgefertigte pizza-host-Binaries für den EXE-Download im Browser (site/js/exe.js).
#
#   sh host/baue-ziele.sh <ausgabeverzeichnis>     (Standard: $AUSGABE_DIR, sonst host/ziele)
#
# Läuft unter Linux (Docker-Stage "exe", siehe Dockerfile). Ziele (Auswahl über PIZZA_ZIELE):
#   windows-x64  x86_64-pc-windows-msvc    xwin + rust-lld   mit Theke-Fenster (WebView2) und Herd (winit + wgpu/DX12), CRT statisch, keine Zusatz-DLL
#   linux-x64    x86_64-unknown-linux-gnu  gcc + webkit2gtk  mit Theke-Fenster (glibc ≥ 2.34; WebKitGTK 4.1 nur für Theke-Programme) und Herd
#                Zwei Schritte (src/starter.rs): pizza-host nur mit Theke (gegen WebKitGTK gelinkt) = „Theke-Teil“, dann der
#                Starter (--no-default-features --features starter,herd,stammtisch, nur glibc), der den Theke-Teil einbettet. Ausgeliefert
#                wird der Starter: läuft ohne WebKitGTK, Theke-Programme melden dann verständlich, was fehlt (Exit 2).
#                Herd-Programme führt der Starter selbst aus (winit/wgpu laden X11/Wayland/Vulkan/GL per dlopen, K-130) –
#                geprüft per readelf: keine neue NEEDED-Bibliothek.
#   android      drei ABIs                 NDK + Android-SDK  Vorlage-APK aus host/android/baue.sh (ohne Programm, unsigniert; der Packer in
#                site/js/apk.js macht daraus die App), geprüft mit host/android/pruefe.sh. Braucht ANDROID_HOME, ANDROID_NDK_HOME
#                (beides holt host/android/sdk.sh) und Java 17+.
# Nur Varianten mit Theke-Fenster (Browser und nativ verhalten sich gleich); ohne Fenster wird nichts angeboten.
# Alle Builds brauchen site/js/theke/ (wird per build.rs eingebettet bzw. in die APK gelegt). Scheitern linux-x64 oder android,
# werden sie übersprungen (außer STRICT_BUILD=1); windows-x64 muss gelingen.
# Windows-SDK/MSVC-CRT: `xwin --accept-license splat` nach $XWIN_DIR/splat (einmalig, danach Cache; Lizenz vom
# Nutzer freigegeben). Die Download-Rohdaten werden nach dem Entpacken gelöscht.
# macOS wird nicht gebaut: ohne Apple-SDK/Codesignatur nicht sinnvoll (siehe host/README.md).
#
# Ausgabe (direkt in <ausgabeverzeichnis>):
#   pizza-host-<ziel>-<sha12>[.exe|.apk]   (Dateiname enthält Inhalts-Hash → nginx darf "immutable" cachen)
#   ziele.json  { version, format, trailer, ziele: [{ id, name, triple, datei, endung, groesse, sha256, art, theke, gruppen, voraussetzung }] }
#               art = "apk": Vorlage für den APK-Packer; fehlt art, hängt exe.js das Programm mit Trailer an.
#               gruppen = optionale Importgruppen, die dieser Host kennt (site/js/exe.js prüft sie vor dem Einbetten).
set -eu

HIER=$(cd "$(dirname "$0")" && pwd)
AUS=${1:-${AUSGABE_DIR:-$HIER/ziele}}
ZIELE=${PIZZA_ZIELE:-"windows-x64 linux-x64 android"}
ZIELDIR=${CARGO_TARGET_DIR:-$HIER/target}
STRIKT=${STRICT_BUILD:-0}

mkdir -p "$AUS"
AUS=$(cd "$AUS" && pwd)
# CR entfernen: unter Windows ausgecheckt hat Cargo.toml CRLF (sonst landet \r in ziele.json → ungültiges JSON).
VERSION=$(tr -d '\r' < "$HIER/Cargo.toml" | sed -n 's/^version *= *"\(.*\)"/\1/p' | head -n 1)

triple() {
  case "$1" in
    windows-x64) echo x86_64-pc-windows-msvc ;;
    linux-x64) echo x86_64-unknown-linux-gnu ;;
    android) echo android ;;
    *) return 1 ;;
  esac
}
# Rust-Ziele, die dafür installiert sein müssen
rust_ziele() {
  case "$1" in
    android) echo aarch64-linux-android armv7-linux-androideabi x86_64-linux-android ;;
    *) triple "$1" ;;
  esac
}
anzeigename() {
  case "$1" in
    windows-x64) echo "Windows (x64)" ;;
    linux-x64) echo "Linux (x64)" ;;
    android) echo "Android (APK)" ;;
  esac
}
voraussetzung() {
  case "$1" in
    windows-x64) echo "Windows 10/11 (x64). Theke-Fenster über die Microsoft-Edge-WebView2-Runtime (ab Windows 10/11 meist vorinstalliert), Herd-Spiele über DirectX 12." ;;
    # Installationsbefehle wortgleich mit WEBKIT_FEHLT in src/starter.rs (Meldung beim Start ohne WebKitGTK).
    linux-x64) echo "Linux x64 mit glibc ab 2.34 (z. B. Ubuntu 22.04+, Debian 12+, Fedora 36+). Programme mit Theke-Fenster brauchen WebKitGTK 4.1 (Debian/Ubuntu: sudo apt install libwebkit2gtk-4.1-0, Fedora: sudo dnf install webkit2gtk4.1) – fehlt es, sagt das Programm das beim Start. Herd-Spiele brauchen einen Vulkan- oder OpenGL-Treiber (Mesa). Programme ohne Theke laufen auch ohne." ;;
    android) echo "Android 8.0 oder neuer. Theke-Fenster über die Android System WebView (vorinstalliert), Herd-Spiele über Vulkan oder OpenGL ES 3." ;;
  esac
}
endung() { case "$1" in windows-*) echo ".exe" ;; android) echo ".apk" ;; *) echo "" ;; esac; }
hat_ziel() { rustup target list --installed 2>/dev/null | grep -qx "$1"; }

# MSVC-CRT + Windows-SDK für das msvc-Ziel bereitstellen (gibt das splat-Verzeichnis aus).
xwin_splat() {
  basis=${XWIN_DIR:-$HIER/target/xwin}
  if [ ! -f "$basis/splat/.fertig" ]; then
    command -v xwin >/dev/null 2>&1 || { echo ">> FEHLER: xwin fehlt (cargo install --locked xwin)" >&2; return 1; }
    echo ">> xwin: lade MSVC-CRT + Windows-SDK …" >&2
    rm -rf "$basis/splat"
    xwin --accept-license --cache-dir "$basis/dl" splat --output "$basis/splat" >&2 || return 1
    rm -rf "$basis/dl"
    touch "$basis/splat/.fertig"
  fi
  echo "$basis/splat"
}

# cargo build für ein Ziel (immer mit Theke-Fenster = Standard-Features).
baue() {
  z=$1; t=$2
  set -- build --release --locked --manifest-path "$HIER/Cargo.toml" --target "$t" --bin pizza-host
  case "$t" in
    x86_64-pc-windows-msvc)
      x=$(xwin_splat) || return 1
      CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER=rust-lld       CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS="-C target-feature=+crt-static -Lnative=$x/crt/lib/x86_64 -Lnative=$x/sdk/lib/um/x86_64 -Lnative=$x/sdk/lib/ucrt/x86_64"         cargo "$@" ;;
    x86_64-unknown-linux-gnu)
      # 1) Theke-Teil (nur Theke, gegen WebKitGTK gelinkt) beiseitelegen, 2) Starter (mit Herd) mit eingebettetem Theke-Teil.
      cargo "$@" --no-default-features --features theke,stammtisch || return 1
      teil="$ZIELDIR/$t/theke-teil/pizza-host"
      mkdir -p "$(dirname "$teil")"
      cp "$ZIELDIR/$t/release/pizza-host" "$teil"
      PIZZA_THEKE_EXE="$teil" cargo "$@" --no-default-features --features starter,herd,stammtisch || return 1
      # Der Starter darf keine GTK-/WebKitGTK-Bibliothek direkt brauchen (sonst startet er ohne sie nicht), und Herd
      # (winit/wgpu) keine Fenster-/Grafikbibliothek (K-130: X11, Wayland, xkbcommon, Vulkan, GL/EGL nur per dlopen).
      if command -v readelf >/dev/null 2>&1; then
        echo ">> Starter NEEDED: $(readelf -d "$ZIELDIR/$t/release/pizza-host" | grep NEEDED | sed 's/.*\[\(.*\)\]/\1/' | tr '\n' ' ')"
        if readelf -d "$ZIELDIR/$t/release/pizza-host" | grep -Eiq 'NEEDED.*(webkit|gtk|soup|javascriptcore|x11|xcb|wayland|xkbcommon|vulkan|libgl|egl)'; then
          echo ">> FEHLER: Starter hängt direkt von WebKitGTK/GTK oder einer Fenster-/Grafikbibliothek ab" >&2; return 1
        fi
      fi ;;
    android)
      rm -rf "$ZIELDIR/android"
      sh "$HIER/android/baue.sh" "$ZIELDIR/android" >/dev/null || return 1
      mv "$ZIELDIR"/android/pizza-host-android-*.apk "$ZIELDIR/android/pizza-host.apk"
      sh "$HIER/android/pruefe.sh" "$ZIELDIR/android/pizza-host.apk" ;;
    *) cargo "$@" ;;
  esac
}
# Fertige Datei nach baue()
ergebnis() { case "$1" in android) echo "$ZIELDIR/android/pizza-host.apk" ;; *) echo "$ZIELDIR/$2/release/pizza-host$(endung "$1")" ;; esac; }

eintraege=""
gebaut=0
for z in $ZIELE; do
  t=$(triple "$z") || { echo ">> Unbekanntes Ziel: $z" >&2; exit 2; }
  # Android nur, wenn seine Werkzeuge da sind: Wer Windows und Linux baut, braucht weder SDK noch die drei Rust-Ziele.
  if [ "$z" = android ] && { [ -z "${ANDROID_HOME:-}" ] || [ -z "${ANDROID_NDK_HOME:-}" ]; }; then
    [ "$STRIKT" != "1" ] || { echo ">> FEHLER: android braucht ANDROID_HOME und ANDROID_NDK_HOME (host/android/sdk.sh)" >&2; exit 1; }
    echo ">> WARNUNG: ANDROID_HOME oder ANDROID_NDK_HOME fehlt (host/android/sdk.sh) – android übersprungen."
    continue
  fi
  for r in $(rust_ziele "$z"); do
    if hat_ziel "$r"; then continue; fi
    echo ">> Ziel $r fehlt – versuche rustup target add …"
    if ! rustup target add "$r" >/dev/null 2>&1; then
      if [ "$z" = android ] && [ "$STRIKT" != "1" ]; then
        echo ">> WARNUNG: Ziel $r nicht verfügbar – android übersprungen."
        continue 2
      fi
      echo ">> FEHLER: Ziel $r nicht verfügbar." >&2
      exit 1
    fi
  done
  echo ">> Baue $z ($t) …"
  if ! baue "$z" "$t"; then
    if [ "$STRIKT" = "1" ]; then echo ">> FEHLER: $z fehlgeschlagen" >&2; exit 1; fi
    case "$z" in
      linux-x64 | android)
        echo ">> WARNUNG: $z fehlgeschlagen – übersprungen."
        continue ;;
      *) exit 1 ;;
    esac
  fi
  e=$(endung "$z")
  quelle=$(ergebnis "$z" "$t")
  [ -f "$quelle" ] || { echo ">> FEHLER: $quelle fehlt" >&2; exit 1; }
  sha=$(sha256sum "$quelle" | cut -d' ' -f1)
  kurz=$(printf '%s' "$sha" | cut -c1-12)
  datei="pizza-host-$z-$kurz$e"
  rm -f "$AUS"/pizza-host-"$z"-[0-9a-f]*
  cp "$quelle" "$AUS/$datei"
  chmod "$(case "$z" in android) echo 644 ;; *) echo 755 ;; esac)" "$AUS/$datei"
  groesse=$(wc -c < "$AUS/$datei" | tr -d ' ')
  eintrag=$(printf '    { "id": "%s", "name": "%s", "triple": "%s", "datei": "%s", "endung": "%s", "groesse": %s, "sha256": "%s", %s"theke": true, "gruppen": ["theke", "vorrat", "echtzeit", "kueche", "herd", "klang", "zwischenablage", "stammtisch", "link"], "voraussetzung": "%s" }' \
    "$z" "$(anzeigename "$z")" "$t" "$datei" "$e" "$groesse" "$sha" "$(case "$z" in android) printf '"art": "apk", ' ;; esac)" "$(voraussetzung "$z")")
  # Die Android-Hülle hat keine Netzberechtigung und darum keinen Stammtisch (SPEC §19, K-204)
  if [ "$z" = android ]; then eintrag=$(printf '%s' "$eintrag" | sed 's/, "stammtisch"\]/]/'); fi
  if [ -z "$eintraege" ]; then eintraege="$eintrag"; else eintraege="$eintraege,
$eintrag"; fi
  gebaut=$((gebaut + 1))
  echo ">> $datei ($groesse Bytes)"
done

[ "$gebaut" -gt 0 ] || { echo ">> FEHLER: kein Ziel gebaut" >&2; exit 1; }

cat > "$AUS/ziele.json" <<EOF
{
  "version": "$VERSION",
  "format": "pkarton/1",
  "trailer": "PKARTON1",
  "ziele": [
$eintraege
  ]
}
EOF
echo ">> $AUS/ziele.json ($gebaut Ziele)"
