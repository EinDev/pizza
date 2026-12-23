#!/bin/sh
# Startet ein leeres Telefon im Emulator (ohne Bild und Ton) und wartet, bis es bereit ist – für test-geraet.js.
#   host/android/emulator.sh <ordner>     legt dort AVD und Protokoll (emulator.log) ab; beenden: adb emu kill
# Braucht ANDROID_HOME mit dem Paket „emulator“ (sdk.sh) und /dev/kvm – ohne KVM dauert allein der Start eine Viertelstunde.
set -eu
[ $# -eq 1 ] || { echo "Aufruf: emulator.sh <ordner>" >&2; exit 2; }
: "${ANDROID_HOME:?ANDROID_HOME fehlt (Android-SDK)}"
mkdir -p "$1/pizza.avd"
ordner=$(cd "$1" && pwd)
export ANDROID_AVD_HOME="$ordner" ANDROID_SDK_ROOT="$ANDROID_HOME"
adb=$ANDROID_HOME/platform-tools/adb
bild=$(cd "$ANDROID_HOME" && ls -d system-images/android-*/default/x86_64 | sort -V | tail -n 1)
[ -n "$bild" ] || { echo "System-Image fehlt: sdk.sh <ordner> emulator" >&2; exit 2; }

printf 'avd.ini.encoding=UTF-8\npath=%s\n' "$ordner/pizza.avd" > "$ordner/pizza.ini"
cat > "$ordner/pizza.avd/config.ini" <<EOF
AvdId=pizza
PlayStore.enabled=false
abi.type=x86_64
avd.ini.encoding=UTF-8
disk.dataPartition.size=2G
hw.cpu.arch=x86_64
hw.cpu.ncore=2
hw.gpu.enabled=yes
hw.gpu.mode=swiftshader_indirect
hw.keyboard=yes
hw.lcd.density=320
hw.lcd.height=1280
hw.lcd.width=720
hw.ramSize=2048
image.sysdir.1=$bild/
tag.id=default
EOF

"$ANDROID_HOME/emulator/emulator" -avd pizza -no-window -no-audio -no-boot-anim -no-metrics -no-snapshot -gpu swiftshader_indirect \
  > "$ordner/emulator.log" 2>&1 &
pid=$!
start=$(date +%s)
while [ $(($(date +%s) - start)) -lt "${PIZZA_EMULATOR_WARTEN:-300}" ]; do
  if [ "$(timeout 20 "$adb" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; then
    echo "Emulator bereit nach $(($(date +%s) - start)) s ($bild)"
    exit 0
  fi
  kill -0 "$pid" 2>/dev/null || break
  sleep 2
done
echo "Der Emulator startet nicht:" >&2
tail -n 40 "$ordner/emulator.log" >&2
kill "$pid" 2>/dev/null || true
exit 1
