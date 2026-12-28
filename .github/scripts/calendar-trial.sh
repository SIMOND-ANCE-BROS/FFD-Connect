#!/usr/bin/env bash
# Opens the phone's own "new event" screen with several ways of writing the same
# all-day event (5 to 7 March 2027) and notes what the screen shows.
set -uo pipefail
adb shell settings put global window_animation_scale 0
adb shell pm list packages | grep -i calendar
adb root > /dev/null 2>&1; sleep 2; adb wait-for-device
SYNC='caller_is_syncadapter=true&account_name=essai&account_type=LOCAL'
adb shell "content insert --uri 'content://com.android.calendar/calendars?$SYNC' --bind account_name:s:essai --bind account_type:s:LOCAL --bind name:s:essai --bind calendar_displayName:s:essai --bind calendar_color:i:255 --bind calendar_access_level:i:700 --bind ownerAccount:s:essai --bind visible:i:1 --bind sync_events:i:1"
adb shell content query --uri content://com.android.calendar/calendars --projection _id:name:account_type
for p in $(adb shell pm list packages | grep -iE '\.calendar$' | cut -d: -f2 | tr -d '\r'); do
  for g in READ_CALENDAR WRITE_CALENDAR READ_CONTACTS GET_ACCOUNTS POST_NOTIFICATIONS; do adb shell pm grant "$p" android.permission.$g > /dev/null 2>&1; done
done
ms() { echo $(($(date -u -d "$1" +%s) * 1000)); }
dump() {
  adb shell uiautomator dump /sdcard/u.xml > /dev/null 2>&1
  adb exec-out cat /sdcard/u.xml | grep -oE '(text|content-desc)="[^"]+"' | cut -d'"' -f2 | sort -u | grep -v '^$' | tr '\n' '|'
  echo
}
PKG=$(adb shell pm list packages | grep -E '(google.android|com.android).calendar$' | cut -d: -f2 | tr -d '\r' | head -1)
tap() { # taps the first element whose text or description is $1
  local XY
  XY=$(adb exec-out cat /sdcard/u.xml | tr '>' '\n' | grep -iE "(text|content-desc)=\"($1)\"" | head -1 | grep -oE 'bounds="[^"]+"' | tr -c '0-9\n' ' ')
  set -- $XY
  [ $# -eq 4 ] && adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2))
}
# First launch: the app's own introduction.
adb shell monkey -p "$PKG" 1 > /dev/null 2>&1; sleep 10
for _ in 1 2 3 4 5 6; do
  T=$(dump); echo "intro: ${T:0:120}"
  echo "$T" | grep -qiE "next page|got it" || break
  for _ in 1 2 3; do adb shell input swipe 950 1200 100 1200 200; sleep 1; done
  dump | head -c 200
  adb exec-out cat /sdcard/u.xml | tr '>' '\n' | grep -iE 'got it|next page' | cut -c1-600
  tap "got it"; sleep 3
done
N=0
one() { # name start end [timed zone]
  adb shell am force-stop "$PKG"; adb logcat -c
  local ALL=true ZONE=()
  [ -n "${4:-}" ] && ALL=false ZONE=(--es eventTimezone "$4")
  N=$((N + 1))
  adb shell am start -a android.intent.action.INSERT -d content://com.android.calendar/events \
    --es title "Essai$N" --ez allDay $ALL --el beginTime "$2" --el endTime "$3" --es eventLocation Lyon "${ZONE[@]}" > /dev/null 2>&1
  sleep 7
  T=$(dump); echo "-- $1: ${T:0:420}"
  adb exec-out screencap -p > "$OUT/$N-$1.png"
  tap "Save|Done"; sleep 3
  echo "   saved: $(adb shell "content query --uri content://com.android.calendar/events --projection title:dtstart:dtend:allDay:eventTimezone --where \"title='Essai$N'\"")"
  adb logcat -d | grep -A6 "FATAL EXCEPTION" | head -8
}
for tz in Europe/Paris America/Cayenne Pacific/Noumea; do
  adb shell cmd time_zone_detector set_auto_detection_enabled false > /dev/null 2>&1
  adb shell setprop persist.sys.timezone $tz
  adb shell cmd alarm set-timezone $tz > /dev/null 2>&1
  echo "== $tz: $(adb shell date)"
  l() { echo $(($(TZ=$tz date -d "$1" +%s) * 1000)); }
  one noon "$(l '2027-03-05 12:00')" "$(l '2027-03-07 12:00')"
  one oneday-noon "$(l '2027-03-05 12:00')" "$(l '2027-03-05 12:00')"
  one midnight-exclusive "$(l '2027-03-05 00:00')" "$(l '2027-03-08 00:00')"
  one timed "$(ms 2027-03-05T09:00Z)" "$(ms 2027-03-05T17:00Z)" Europe/Paris
done
