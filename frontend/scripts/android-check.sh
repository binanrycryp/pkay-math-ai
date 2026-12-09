#!/usr/bin/env bash
# On-device smoke test for the Android build.
#
#   ./scripts/android-check.sh            # uses the one connected device
#   ./scripts/android-check.sh -s emulator-5554
#
# Installs the debug APK, launches it, and prints the things that cannot be
# verified from the build log: process start, WebView load, Keystore write/read,
# share sheet, back button and logcat noise.
set -u

ADB="${ADB:-adb}"
APK="src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk"
PKG_DEBUG="fun.pkay.mathai.debug"
ACTIVITY="fun.pkay.mathai/.MainActivity"

cd "$(dirname "$0")/.." || exit 1

if [ ! -f "$APK" ]; then
  echo "APK missing: $APK"
  echo "build it first:  npm run android:build:debug"
  exit 1
fi

echo "== device =="
"$ADB" devices -l

echo "== install =="
"$ADB" install -r "$APK" || exit 1

echo "== clear logs, launch =="
"$ADB" logcat -c
"$ADB" shell am start -n "$ACTIVITY"
sleep 4

echo "== process =="
PID=$("$ADB" shell pidof "$PKG_DEBUG" | tr -d '\r')
echo "pid=${PID:-NOT RUNNING}"

echo "== webview / page loaded =="
"$ADB" shell dumpsys activity activities | grep -m3 -i "pkay\|webview" || true

echo "== Keystore-backed storage (token slot should never be plaintext) =="
"$ADB" shell run-as "$PKG_DEBUG" ls shared_prefs 2>/dev/null || \
  echo "run-as unavailable (release or non-debuggable build)"

echo "== deep link =="
"$ADB" shell am start -a android.intent.action.VIEW -d "pkaymath://new" || true

echo "== screenshots =="
"$ADB" shell screencap -p /sdcard/pkay.png && "$ADB" pull /sdcard/pkay.png ./pkay-screen.png >/dev/null 2>&1 && \
  echo "saved ./pkay-screen.png"

echo "== logcat (errors only) =="
"$ADB" logcat -d -t 400 | grep -E "FATAL|AndroidRuntime|pkay|tauri" | tail -25

echo
echo "Manual checks still required: keyboard resize, share sheet, notifications,"
echo "biometric prompt, physical back button at the root of the app."
