#!/usr/bin/env bash
# TEMPORARY, never merged: the navigation bar of Android 11 follows the theme of the app (#1509).
set -uo pipefail
F=$GITHUB_WORKSPACE/apps/client/.maestro/trial-android; export ANDROID_SERIAL=emulator-5554
cd "$OUT"; mkdir -p shots; adb root > /dev/null; sleep 5; adb wait-for-device; adb reverse tcp:3000 tcp:3000
adb shell cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.threebutton; sleep 5
echo "navigation mode (0: three buttons): $(adb shell settings get secure navigation_mode)"
adb install "$GITHUB_WORKSPACE/app.apk" > /dev/null
for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION POST_NOTIFICATIONS; do adb shell pm grant "$APP" android.permission.$p 2> /dev/null; done
echo "Android $(adb shell getprop ro.build.version.release)"; python3 -c 'import PIL' 2> /dev/null || pip install -q --break-system-packages pillow
flow() { timeout 600 maestro test --debug-output "$OUT/debug/$1" "${@:3}" "$2" > "$1.log" 2>&1 && echo "PASS $1" || { echo "FAIL $1"; grep FAILED "$1.log" | head -3; }; }
start() { adb shell am force-stop "$APP"; sleep 2; adb shell am start -W -n "$APP/.MainActivity" > /dev/null; sleep 25; }
shot() { adb exec-out screencap -p > "shots/$1.png"
  python3 - "$1" <<'P'
import sys
from PIL import Image
i=Image.open(f'shots/{sys.argv[1]}.png').convert('L');w,h=i.size;b=i.crop((0,h-int(h*.05),w,h));p=sorted(b.getdata());n=len(p)
print(f'{sys.argv[1]}: bar {p[n//2]}, darkest {p[0]}, lightest {p[-1]}; page {sorted(i.crop((0,h//4,w,h//2)).getdata())[w*(h//4)//2]}')
P
}
theme() { printf 'appId: fr.ffdanse.connect.beta\n---\n- tapOn: { id: "tab-settings" }\n- tapOn: { id: "settings-open-display" }\n- waitForAnimationToEnd: { timeout: 4000 }\n- tapOn: "%s"\n- waitForAnimationToEnd: { timeout: 4000 }\n' "$1" > "$F/theme.yaml"; flow "theme-$1" "$F/theme.yaml"; }
adb shell cmd uimode night no; adb shell am start -W -n "$APP/.MainActivity" > /dev/null; sleep 8; flow login "$F/b-login.yaml" -e EMAIL=test.e2e@ffd.com
shot 0-phone-light-app-auto
theme Sombre; shot 1-phone-light-app-dark-at-once; start; shot 2-phone-light-app-dark-restarted
adb shell input keyevent HOME; sleep 3; adb shell am start -n "$APP/.MainActivity" > /dev/null; sleep 6; shot 3-phone-light-app-dark-back
adb shell cmd uimode night yes; sleep 3; start; theme Clair; shot 4-phone-dark-app-light-at-once; start; shot 5-phone-dark-app-light-restarted
adb shell input keyevent HOME; sleep 3; adb shell am start -n "$APP/.MainActivity" > /dev/null; sleep 6; shot 6-phone-dark-app-light-back
theme Auto; shot 7-phone-dark-app-auto; adb shell cmd uimode night no; sleep 6; shot 8-phone-turned-light-app-auto
