#!/usr/bin/env bash
# TEMPORARY, never merged: a tapped push after Android killed the app (#1490).
set -uo pipefail
F=$GITHUB_WORKSPACE/apps/client/.maestro/trial-android
export ANDROID_SERIAL=emulator-5554
M=00000000-0000-4000-8000-0000000000aa
C=$(psql -qAt postgresql://postgres@localhost:5432/ffd -c "select id from \"Competition\" where title='Rappel Confirme'")
C2=$(psql -qAt postgresql://postgres@localhost:5432/ffd -c "select id from \"Competition\" where title='Rappel Ete'")
cd "$OUT"; adb root > /dev/null; sleep 5; adb wait-for-device; adb reverse tcp:3000 tcp:3000
adb install "$GITHUB_WORKSPACE/app.apk" > /dev/null
mkdir -p shots; for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION POST_NOTIFICATIONS; do adb shell pm grant "$APP" android.permission.$p 2> /dev/null; done
ACT=$(adb shell cmd package resolve-activity --brief "$APP" | tail -1 | cut -d/ -f2)
echo "Android $(adb shell getprop ro.build.version.release), activity $ACT"
adb shell am start -W -n "$APP/$ACT" > /dev/null; sleep 8
timeout 900 maestro test --debug-output "$OUT/debug" -e EMAIL=test.e2e@ffd.com "$F/b-login.yaml" > "$OUT/login.log" 2>&1 && echo "PASS login" || { echo "FAIL login"; grep -E 'FAILED' login.log | head -3; adb exec-out screencap -p > end-login.png; }
dump() { timeout 25 adb shell uiautomator dump /sdcard/u.xml > /dev/null 2>&1 && adb shell cat /sdcard/u.xml; }
seen() { dump | grep -qE "resource-id=\"($1)\""; }
wait_for() { for _ in $(seq "$2"); do seen "$1" && return 0; sleep 1; done; return 1; }
home_tab() { wait_for tab-career 5 && return; adb shell am start -n "$APP/$ACT" > /dev/null 2>&1; sleep 8; }
pid() { adb shell pidof "$APP" | tr -d '\r'; }
task() { adb shell dumpsys activity recents | grep -E "Recent #.*$APP" | grep -oE '#[0-9]+ ' | sed -n '2p;1p' | tail -1; }
N=0
tap() { # what
  N=$((N + 1)); local x=(--es google.message_id "essai-$N-$RANDOM" --es from 123456789012)
  case ${1} in chat) x+=(--es type PARTNER_SEARCH --es matchId "$M");; comp) x+=(--es competitionId "$C");; comp2) x+=(--es competitionId "$C2");; esac
  adb logcat -c; adb shell am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n "$APP/$ACT" -f 0x14000000 "${x[@]}" 2>&1 | grep -iE 'warn|error|brought' ; }
check() { # name what
  local id='partner-messages|partner-conversation-keyboard'; [ "$2" = comp ] && id='competition-detail-scroll-view'
  local r=FAIL again=no title='Rappel Confirme'; [ "$2" = comp2 ] && { id='competition-detail-scroll-view'; title='Rappel Ete'; }; [ "$2" = chat ] && title='Bonjour essai'
  wait_for "$id" 25 && { sleep 3; dump | grep -q "$title" && r=PASS; }
  sleep 3; adb exec-out screencap -p > "tap-$N-$1-$2.png"
  if [ $r = PASS ]; then adb shell input keyevent BACK; sleep 4; seen "$id" && again=YES; adb exec-out screencap -p > "tap-$N-$1-$2-back.png"; fi
  echo "$r $1 $2 (opened again after Back: $again; on a tab: $(wait_for tab-career 8 && echo yes || echo no))"; adb shell dumpsys window | grep mCurrentFocus; home_tab; }
kill_app() { adb shell input keyevent HOME; sleep 4; for _ in $(seq 10); do adb shell am kill "$APP"; sleep 1; [ -z "$(pid)" ] && break; done
  echo "-- killed: process [$(pid)], in the recent apps: $(adb shell dumpsys activity recents | grep -cE "Recent #.*$APP")"; }
swipe_app() { adb shell input keyevent HOME; sleep 3
  T=$(adb shell dumpsys activity recents | grep -A3 -E "Recent #.*$APP" | grep -oE '(Task\{[0-9a-f]+ #|id=|taskId=|persistentId=)[0-9]+' | grep -oE '[0-9]+$' | head -1)
  [ -n "$T" ] && timeout 20 adb shell am stack remove "$T"; sleep 3; adb shell am kill "$APP"; sleep 2
  echo "-- swiped away: process [$(pid)], in the recent apps: $(adb shell dumpsys activity recents | grep -cE "Recent #.*$APP")"; }
icon() { # name
  adb shell am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n "$APP/$ACT" -f 0x10200000 > /dev/null 2>&1; sleep 25
  local r=FAIL; seen tab-career && ! seen 'competition-detail-scroll-view|partner-messages|partner-conversation-keyboard' && r=PASS
  adb exec-out screencap -p > "icon-$1.png"; echo "$r icon $1: stays on a tab"; home_tab; }
for w in chat comp; do kill_app; tap $w; check killed $w; done
for w in chat comp; do swipe_app; tap $w; check swiped $w; done
for w in chat comp; do adb shell input keyevent HOME; sleep 4; echo "-- background: process [$(pid)]"; tap $w; check background $w; done
# 1) launched by a push, killed, opened again by its icon.
for w in comp chat; do swipe_app; tap $w; check launched $w; kill_app; icon "after-$w"; kill_app; icon "after-$w-twice"; done
# 2) launched by a push, killed, then ANOTHER push.
swipe_app; tap comp; check launched comp; kill_app; tap comp2; check another comp2; kill_app; icon after-another
swipe_app; tap comp; check launched comp; kill_app; tap chat; check another chat
swipe_app; tap chat; check launched chat; kill_app; tap comp2; check another comp2
adb logcat -d | grep -E 'FATAL EXCEPTION' | head -5
