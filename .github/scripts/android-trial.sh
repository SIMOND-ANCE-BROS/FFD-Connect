#!/usr/bin/env bash
# TEMPORARY, never merged: reminders, sharing, calendar and font on Android.
set -uo pipefail
F=$GITHUB_WORKSPACE/apps/client/.maestro/trial-android
export ANDROID_SERIAL=emulator-5554
sql() { psql -qAt postgresql://postgres@localhost:5432/ffd -c "$1"; docker exec "$(docker ps -qf ancestor=redis:7)" redis-cli flushall > /dev/null; }
ensure() { adb get-state > /dev/null 2>&1 && return; echo "!! emulator died, restarting"; tail -5 "$RUNNER_TEMP/emu.log"
  ANDROID_AVD_HOME=$HOME/.android/avd nohup "$ANDROID_HOME/emulator/emulator" -avd trial -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 -cores 3 >> "$RUNNER_TEMP/emu.log" 2>&1 &
  timeout 300 adb wait-for-device; for _ in $(seq 90); do [ "$(adb shell getprop sys.boot_completed 2>/dev/null)" = 1 ] && break; sleep 2; done
  adb root > /dev/null; sleep 5; adb wait-for-device; adb reverse tcp:3000 tcp:3000; sleep 10; }
flow() { local n=$1; shift; ensure
  timeout 900 maestro test --debug-output "$OUT/debug/$n$*" "$@" "$F/$n.yaml" > "$OUT/$n${*//[^a-zA-Z0-9]/}.log" 2>&1 && echo "PASS $n $*" \
    || { echo "FAIL $n $*"; grep -E 'FAILED|Assertion|not found|Error' "$OUT/$n${*//[^a-zA-Z0-9]/}.log" | head -4; adb exec-out screencap -p > "$OUT/end-$n.png"; }; }
alarms() { echo "-- alarms: $1"; adb shell dumpsys alarm | grep -A6 -E "^ +(RTC|ELAPSED)[A-Z_]* #.*$APP" | grep -vE 'FirebaseMessaging|androidx.work' | grep -E "#|origWhen|when=|tag=" | grep -B1 -A2 -iE "notif|origWhen" | cut -c1-200 | head -24; }
career() { flow c-career; }
cd "$OUT"
adb root > /dev/null; sleep 5; adb wait-for-device; adb reverse tcp:3000 tcp:3000
adb shell settings put global auto_time 0; adb shell settings put global auto_time_zone 0
adb shell setprop persist.sys.timezone Europe/Paris; adb shell am broadcast -a android.intent.action.TIMEZONE_CHANGED > /dev/null
adb shell date
adb shell "content insert --uri 'content://com.android.calendar/calendars?caller_is_syncadapter=true&account_name=essai&account_type=LOCAL' --bind account_name:s:essai --bind account_type:s:LOCAL --bind name:s:Essai --bind calendar_displayName:s:Essai --bind calendar_access_level:i:700 --bind ownerAccount:s:essai --bind visible:i:1 --bind sync_events:i:1 --bind calendar_timezone:s:Europe/Paris --bind calendar_color:i:255"
adb install "$GITHUB_WORKSPACE/app.apk" > /dev/null
ACT=$(adb shell cmd package resolve-activity --brief "$APP" | tail -1 | cut -d/ -f2)
echo "Android $(adb shell getprop ro.build.version.release)"
adb shell am start -W -n "$APP/$ACT" > /dev/null; sleep 6
flow b-login -e EMAIL=test.e2e@ffd.com
restart() { ensure; adb shell am force-stop "$APP"; }
case $PART in
reminder)
echo "expected: $(sql "select title||' '||date||' '||status from \"Competition\" where title like 'Rappel%' order by date" | tr '\n' ';')"
career; alarms "right after the first sign-in"
restart; career; alarms "after a restart: one confirmed (day+2), one pending, one cancelled, one confirmed in summer"
sql "update \"Competition\" set date=date+interval '1 day' where title='Rappel Confirme'"; restart; career; alarms "date moved by one day"
sql "update \"Competition\" set date=date-interval '1 day' where title='Rappel Confirme'"; restart; career
sql "update \"Competition\" set status='CANCELLED' where title='Rappel Ete'"; restart; career; alarms "summer one cancelled"
sql "update \"Competition\" set status='UPCOMING' where title='Rappel Ete'"; restart; career; alarms "summer one back"
sql "update \"Registration\" set status='CANCELLED' where id='r-ete'"; restart; career; alarms "summer one: unregistered"
adb shell input keyevent HOME; sleep 2; adb shell am kill "$APP"; sleep 2; echo "process: $(adb shell pidof "$APP")"
T=$(TZ=Europe/Paris date -d 'tomorrow 17:59:30' +%s); adb shell "date @$T; am broadcast -a android.intent.action.TIME_SET" > /dev/null; sleep 5; adb shell date
echo "-- before 18:00: $(adb shell dumpsys notification --noredact | grep -c 'Compétition demain')"
adb shell dumpsys deviceidle disable > /dev/null
sleep 60; echo "at 18:00+: $(adb shell dumpsys notification --noredact | grep -c 'Compétition demain')"; T2=$(TZ=Europe/Paris date -d 'tomorrow 19:00:30' +%s); adb shell "date @$T2; am broadcast -a android.intent.action.TIME_SET" > /dev/null
for i in $(seq 24); do adb shell dumpsys notification --noredact | grep -q 'Compétition demain' && break; sleep 10; done
echo "shown at $(adb shell date)"; adb shell dumpsys notification --noredact | grep -E 'android.(title|text)=.*(Comp|Rappel)' | sort | uniq -c
adb shell cmd statusbar expand-notifications; sleep 3; adb exec-out screencap -p > "$OUT/eve-shade.png"
flow c-tap; adb exec-out screencap -p > "$OUT/eve-opened.png"; adb shell cmd statusbar collapse
sql "update \"Registration\" set status='CONFIRMED' where id='r-ete'"; restart; career; alarms "registered again"
flow c-logout; alarms "signed out" ;;
share)
flow c-share; flow c-event
echo "-- calendar rows"; adb shell content query --uri content://com.android.calendar/events --projection title:dtstart:dtend:allDay:eventTimezone:eventLocation:description
sql "select title,\"startsAt\",\"endsAt\" from \"Workshop\"" ;;
font)
flow c-font -e N=normal
adb shell settings put system font_scale 1.5; sleep 3; restart; flow c-font -e N=large ;;
esac
