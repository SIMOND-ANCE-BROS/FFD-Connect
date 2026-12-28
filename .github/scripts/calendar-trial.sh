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
for tz in Europe/Paris America/Cayenne; do
  adb root > /dev/null 2>&1; sleep 2; adb wait-for-device
  adb shell cmd time_zone_detector set_auto_detection_enabled false > /dev/null 2>&1
  adb shell setprop persist.sys.timezone $tz
  adb shell cmd alarm set-timezone $tz > /dev/null 2>&1
  adb shell am broadcast -a android.intent.action.TIMEZONE_CHANGED > /dev/null 2>&1
  echo "== $tz: $(adb shell date)"
  for c in "utc-exclusive 2027-03-05T00:00Z 2027-03-08T00:00Z" "utc-inclusive 2027-03-05T00:00Z 2027-03-07T00:00Z" "noon 2027-03-05T12:00Z 2027-03-07T12:00Z" "oneday-exclusive 2027-03-05T00:00Z 2027-03-06T00:00Z" "oneday-noon 2027-03-05T12:00Z 2027-03-05T12:00Z"; do
    set -- $c
    for p in $(adb shell pm list packages | grep -iE '\.calendar$' | cut -d: -f2 | tr -d '\r'); do adb shell am force-stop "$p"; done
    adb shell am start -W -a android.intent.action.INSERT -d content://com.android.calendar/events \
      --es title Essai --ez allDay true --el beginTime "$(ms "$2")" --el endTime "$(ms "$3")" --es eventLocation Lyon --es eventTimezone UTC | grep -E "Activity|Error"
    sleep 9
    for _ in 1 2 3 4 5; do
      T=$(dump)
      echo "$T" | grep -qiE "Got it|Skip|Allow|Next|While using" || break
      XY=$(adb exec-out cat /sdcard/u.xml | tr '>' '\n' | grep -iE '(text|content-desc)="(Got it|Skip|Allow|While using the app|Next|Next page)"' | head -1 | grep -oE 'bounds="[^"]+"' | tr -c '0-9\n' ' ')
      set -- $1 $2 $3 $XY
      [ $# -ge 7 ] && adb shell input tap $((($4 + $6) / 2)) $((($5 + $7) / 2))
      echo "$T" | grep -qi "next page" && for _ in 1 2 3 4; do adb shell input swipe 950 1200 100 1200 150; sleep 1; done
      sleep 3
    done
    echo "-- $1: $T"
    adb exec-out screencap -p > "$OUT/${tz//\//-}-$1.png"
  done
done
