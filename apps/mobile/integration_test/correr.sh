#!/usr/bin/env bash
# Corre la prueba en el emulador que ya está prendido y hace lo que ella pide desde afuera.
set -euo pipefail
cd "$(dirname "$0")/.."

APP=io.github.agustinluconi.playnido
FOTOS=build/fotos
mkdir -p "$FOTOS"

revisar_sesion() {
  # Lo que Android sabe de la reproducción es lo que muestra en la pantalla bloqueada. Se mira
  # varias veces porque justo al apagarse puede estar cargando un instante.
  adb shell dumpsys power | grep mWakefulness= > "$FOTOS/pantalla.txt" || true
  for _ in 1 2 3 4 5 6; do
    adb shell dumpsys media_session > "$FOTOS/sesion.txt"
    grep -A12 "package=$APP" "$FOTOS/sesion.txt" | grep " state=" || true
    sleep 1
  done
}

# Toca la primera foto del selector de Android.
elegir_foto() {
  for _ in 1 2 3 4 5 6; do
    sleep 3
    adb shell uiautomator dump /sdcard/pantalla.xml > /dev/null || true
    adb shell cat /sdcard/pantalla.xml > "$FOTOS/selector.xml" || true
    lugar="$(grep -oE 'content-desc="(Photo|Media) [^"]*"[^>]*bounds="[^"]*"' "$FOTOS/selector.xml" |
      head -1 | grep -oE '[0-9]+,[0-9]+' | tr ',\n' '  ' || true)"
    if [ -n "$lugar" ]; then
      read -r x1 y1 x2 y2 <<< "$lugar"
      adb shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2))
      return
    fi
  done
  adb exec-out screencap -p > "$FOTOS/selector.png"
}

atender() {
  case "$1" in
    foto*) adb exec-out screencap -p > "$FOTOS/$(echo "${1#foto }" | tr ' ' '-').png" ;;
    apagar) adb shell input keyevent KEYCODE_SLEEP; sleep 2; revisar_sesion ;;
    prender) adb shell input keyevent KEYCODE_WAKEUP; sleep 3 ;;
    desbloquear) adb shell wm dismiss-keyguard ;;
    "elegir foto") elegir_foto ;;
    "abrir avisos") adb shell cmd statusbar expand-notifications; sleep 3 ;;
    "cerrar avisos") adb shell cmd statusbar collapse; sleep 1 ;;
    atras) adb shell input keyevent KEYCODE_BACK; sleep 2 ;;
    pausa) adb shell cmd media_session dispatch pause ;;
    sigue) adb shell cmd media_session dispatch play ;;
    inicio) adb shell input keyevent KEYCODE_HOME ;;
    volver) adb shell monkey -p "$APP" -c android.intent.category.LAUNCHER 1 ;; # Como tocar el ícono.
    "prender animaciones") adb shell settings put global transition_animation_scale 1; sleep 2 ;;
    "apagar animaciones") adb shell settings put global transition_animation_scale 0; sleep 2 ;;
    "modo oscuro") adb shell cmd uimode night yes; sleep 3 ;;
    "modo claro") adb shell cmd uimode night no; sleep 3 ;;
    "cortar internet") adb shell cmd connectivity airplane-mode enable ;;
    "volver internet") adb shell cmd connectivity airplane-mode disable ;;
  esac
}

# El emulador de GitHub es lento: menos puntos para dibujar y sin carteles de otras apps.
adb shell wm size 720x1600
adb shell wm density 280
adb shell settings put global hide_error_dialogs 1
ffmpeg -v error -y -f lavfi -i mandelbrot=s=1600x1200:start_scale=0.3 -frames:v 1 build/imagen.jpg
adb push build/imagen.jpg /sdcard/Pictures/imagen.jpg
adb shell content call --uri content://media --method scan_volume --arg external_primary > /dev/null
adb logcat -c
adb logcat -v raw -s flutter:I | while read -r linea; do
  case "$linea" in
    "ESTADO "* | "SILENCIO "*) echo "  $linea" ;;
    "PEDIDO "*)
      echo "→ ${linea#PEDIDO }"
      atender "${linea#PEDIDO }" < /dev/null || true
      adb shell run-as "$APP" touch files/hecho < /dev/null
      ;;
  esac
done &
trap 'kill $! 2>/dev/null || true; adb logcat -d > "$FOTOS/registro.txt" || true' EXIT

flutter test integration_test/app_test.dart --reporter expanded -d emulator-5554 \
  --dart-define=E2E_SERVER=http://10.0.2.2:8080 \
  --dart-define=E2E_EMAIL="$E2E_EMAIL" \
  --dart-define=E2E_PASSWORD="$E2E_PASSWORD"

SESION="$(grep -A12 "package=$APP" "$FOTOS/sesion.txt" || true)"
echo "Pantalla: $(cat "$FOTOS/pantalla.txt")"
echo "$SESION"
grep -q "Asleep\|Dozing" "$FOTOS/pantalla.txt"
grep -q "state=PLAYING\|state=3" <<< "$SESION"
grep -q "Primer tema" <<< "$SESION"
echo "Con la pantalla apagada, Android mostraba el tema sonando."
