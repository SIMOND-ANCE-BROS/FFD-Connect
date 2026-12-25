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
adb logcat -G 16M
for v in asked granted restart; do
  fresh
  if [ "$v" = granted ]; then
    adb shell am force-stop "$APP"; adb shell pm clear "$APP" > /dev/null
    adb shell pm grant "$APP" android.permission.POST_NOTIFICATIONS
    for g in FINE COARSE; do adb shell pm grant "$APP" android.permission.ACCESS_${g}_LOCATION; done
    start
  fi
  flow a3-login -e V=$v
  if [ "$v" = restart ]; then adb shell am force-stop "$APP"; for g in FINE COARSE; do adb shell pm grant "$APP" android.permission.ACCESS_${g}_LOCATION; done; start; fi
  adb logcat -c
  flow a3-scanner -e V=$v
  adb logcat -d > "$OUT/logcat-$v.log"
  adb shell dumpsys package "$APP" | grep -A1 "permission.CAMERA: " | tee "camera-$v.log"
  adb shell run-as "$APP" ls shared_prefs 2>&1 | tail -3
  adb shell dumpsys activity activities | grep -iE "GrantPerm|topResumed" | tee -a "camera-$v.log"
done
