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
fresh
flow b1-bar
adb shell uiautomator dump /sdcard/bar.xml > /dev/null; adb shell cat /sdcard/bar.xml | grep -oE 'content-desc="[^"]+"|tooltip-text="[^"]+"|hint="[^"]+"' | sort | uniq -c > "$OUT/bar-labels.log"
fresh
flow b2-scanner
fresh
flow b3-count -e EMAIL=demo.e2e@ffd.com -e V=demo -e DEMO=1
fresh
flow b3-count -e EMAIL=admin.e2e@ffd.com -e V=admin -e DEMO=0
