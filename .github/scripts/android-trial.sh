#!/usr/bin/env bash
# TEMPORARY, never merged: Android journeys of the « In Beta » issues.
set -uo pipefail
F=$GITHUB_WORKSPACE/apps/client/.maestro/trial-android
export ANDROID_SERIAL=emulator-5554
start() { adb shell am start -W -n "$APP/$ACT" > /dev/null; sleep 6; }
fresh() { adb uninstall "$APP" > /dev/null; adb install "$GITHUB_WORKSPACE/app.apk" > /dev/null; start; }
flow() { # name, [env]
  local n=$1; shift
  timeout 900 maestro test --debug-output "$OUT/debug/$n$*" "$@" "$F/$n.yaml" > "$OUT/$n${*//[^a-zA-Z0-9]/}.log" 2>&1 && echo "PASS $n $*" \
    || { echo "FAIL $n $*"; grep -E 'FAILED|Assertion|not found|Error' "$OUT/$n${*//[^a-zA-Z0-9]/}.log" | head -4; adb exec-out screencap -p > "$OUT/end-$n${*//[^a-zA-Z0-9]/}.png"; }
}
cd "$OUT"
adb logcat -c
ACT=$(adb install "$GITHUB_WORKSPACE/app.apk" > /dev/null; adb shell cmd package resolve-activity --brief "$APP" | tail -1 | cut -d/ -f2)
echo "activity $ACT, Android $(adb shell getprop ro.build.version.release)"
fresh
adb shell dumpsys package "$APP" | grep -A1 POST_NOTIFICATIONS | tee before-permission.log
flow a1-permission
adb shell dumpsys package "$APP" | grep -A1 POST_NOTIFICATIONS | tee after-permission.log
flow a2-play
flow a2b-mini
for g in FINE COARSE; do adb shell pm grant "$APP" android.permission.ACCESS_${g}_LOCATION; done
flow a5-modal -e N=normal
adb shell settings put system font_scale 1.5; sleep 3; adb shell am force-stop "$APP"; start
flow a5-modal -e N=grand
adb shell settings put system font_scale 1.0
fresh
flow a3-login
adb shell dumpsys package "$APP" | grep -B1 -A1 "permission.CAMERA" | tee camera.log
adb logcat -c
flow a3-scanner
adb logcat -d | grep -iE "permission|camera" | tail -80 > "$OUT/logcat-camera.log"
adb shell dumpsys package "$APP" | grep "permission.CAMERA" | tee -a camera.log
adb logcat -b crash -d > "$OUT/crash.log"
adb logcat -d | grep -E "ReactNativeJS|AndroidRuntime|ClassNotFound|NoSuchMethod" | grep -v "ReactNativeJS: Running" | tail -400 > "$OUT/js.log"
