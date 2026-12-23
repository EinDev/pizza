#!/bin/sh
# Rauchtest der fertigen Images im gehärteten Betrieb aus compose.yaml.
#   docker compose build && sh scripts/ci/rauchtest.sh
# Prüft: beide Dienste healthy, Startseite, Sicherheits-Header, Größengrenze, Android-Vorlage (PIZZA_MIT_ANDROID=1: muss da sein),
# Teilen einmal hin und zurück.
set -eu
cd "$(dirname "$0")/../.."
PIZZA_PORT=${PIZZA_PORT:-8080}
export PIZZA_PORT
U=http://127.0.0.1:$PIZZA_PORT
dc() { docker compose -p pizza-rauchtest -f compose.yaml -f compose.lokal.yaml "$@"; }
aus=$(mktemp -d)
ende() { r=$?; [ $r = 0 ] || dc logs || true; dc down -v >/dev/null 2>&1 || true; rm -rf "$aus"; exit $r; }
trap ende EXIT
fehler() { echo "FEHLER: $*" >&2; exit 1; }
status() { curl -sS -o "$aus/antwort" -w '%{http_code}' "$@"; }

dc up -d --no-build --wait --wait-timeout 90

[ "$(curl -fsS "$U/healthz")" = ok ] || fehler "/healthz"
curl -fsS -D "$aus/kopf" "$U/" | grep -qi '<html' || fehler "Startseite"
for h in Content-Security-Policy X-Content-Type-Options X-Frame-Options Referrer-Policy Permissions-Policy \
         Strict-Transport-Security Cross-Origin-Opener-Policy Cross-Origin-Embedder-Policy; do
  grep -qi "^$h:" "$aus/kopf" || fehler "Header $h fehlt"
done
! grep -qiE '^server: *nginx/' "$aus/kopf" || fehler "Server-Header verrät die nginx-Version"
curl -fsS -o /dev/null "$U/js/pizza.js" || fehler "pizza.js"
[ "$(status "$U/.env")" = 404 ] || fehler "versteckte Datei nicht 404"
head -c 5000 /dev/zero > "$aus/gross"
[ "$(status --data-binary @"$aus/gross" "$U/")" = 413 ] || fehler "großer POST auf / nicht 413"

# Native Vorlagen (fehlen bei SKIP_EXE=1). Android: gepackt übertragen und nach dem Auspacken genau die Datei aus ziele.json
if [ "$(status "$U/bin/ziele.json")" = 200 ] && grep '"id": "android"' "$aus/antwort" > "$aus/android"; then
  apk=$(sed 's/.*"datei": "\([^"]*\)".*/\1/' "$aus/android")
  sha=$(sed 's/.*"sha256": "\([^"]*\)".*/\1/' "$aus/android")
  curl -fsS -D "$aus/kopf" -H 'Accept-Encoding: gzip' "$U/bin/$apk" | gzip -dc | sha256sum | grep -q "^$sha " || fehler "$apk gepackt: falscher Inhalt"
  for h in 'Content-Type: application/vnd.android.package-archive' 'Content-Encoding: gzip' 'Cache-Control: public, max-age=31536000, immutable'; do
    tr -d '\r' < "$aus/kopf" | grep -Fqix "$h" || fehler "$apk ohne „${h}“"
  done
  curl -fsS "$U/bin/$apk" | sha256sum | grep -q "^$sha " || fehler "$apk: falscher Inhalt"
elif [ "${PIZZA_MIT_ANDROID:-0}" = 1 ]; then
  fehler "keine Android-Vorlage im Image"
fi

curl -fsS "$U/api/konfig" | grep -q '"teilen":true' || fehler "Teilen-Dienst nicht erreichbar"
printf 'Bote.sage(("Rauchtest"));\n' > "$aus/datei"
sha=$(sha256sum "$aus/datei" | cut -d' ' -f1)
s=$(status -X PUT -H 'Content-Type: application/octet-stream' --data-binary @"$aus/datei" "$U/api/blob/$sha")
[ "$s" = 201 ] || fehler "Hochladen: HTTP $s"
curl -fsS "$U/api/blob/$sha" | cmp - "$aus/datei" || fehler "Zurücklesen weicht ab"

echo "Rauchtest ok"
