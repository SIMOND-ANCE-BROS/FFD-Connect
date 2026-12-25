#!/usr/bin/env bash
# TEMPORARY, never merged: silent push to a terminated app (#40).
set -uo pipefail
cd "$OUT"
pid() { xcrun simctl spawn "$UDID" launchctl list | grep "$APP" || echo "no process"; }
xcrun simctl spawn "$UDID" log stream --style compact --level debug \
  --predicate 'eventMessage CONTAINS "[TRIAL]" OR (eventMessage CONTAINS "fr.ffdanse.connect.beta" AND (eventMessage CONTAINS[c] "push" OR eventMessage CONTAINS[c] "background" OR eventMessage CONTAINS[c] "Bootstrapping" OR eventMessage CONTAINS[c] "Launch"))' \
  > push-device.log 2>&1 &
LOG=$!
sleep 5
mark() { echo "=== $1 $(date +%H:%M:%S)"; echo "=== $1 $(date +%H:%M:%S)" >> push-device.log; }
echo '{"aps":{"content-available":1},"gcm.message_id":"trial-1","kind":"trial"}' > silent.json
echo '{"aps":{"alert":{"title":"Essai","body":"Notification visible"}},"gcm.message_id":"trial-2"}' > alert.json
BUNDLE=$(ls -d "$RUNNER_TEMP"/*.app | head -1)
plutil -extract UIBackgroundModes json -o - "$BUNDLE/Info.plist"; echo
# Trial only: the simulator refuses to wake the app with the declared modes.
codesign -d --entitlements - --xml "$BUNDLE" > ent.plist 2>/dev/null
plutil -insert UIBackgroundModes.0 -string fetch "$BUNDLE/Info.plist"
plutil -extract UIBackgroundModes json -o - "$BUNDLE/Info.plist"; echo
codesign -f -s - --entitlements ent.plist "$BUNDLE" 2>&1 | tail -1
xcrun simctl uninstall "$UDID" "$APP"
for _ in $(seq 6); do xcrun simctl install "$UDID" "$BUNDLE" && break; sleep 20; done
sleep 10; mark "normal launch"
for _ in $(seq 8); do xcrun simctl launch "$UDID" "$APP" && break; sleep 20; done
sleep 60; pid
mark "silent push, app in background"
xcrun simctl launch "$UDID" com.apple.Preferences > /dev/null; sleep 8
xcrun simctl push "$UDID" "$APP" silent.json; sleep 30; pid
for n in 1 2 3; do
  mark "terminate $n"; xcrun simctl terminate "$UDID" "$APP"; sleep 8; pid
  mark "silent push $n, app terminated"; xcrun simctl push "$UDID" "$APP" silent.json; sleep 40; pid
  xcrun simctl io "$UDID" screenshot "push-$n-after-silent.png" > /dev/null 2>&1
done
mark "normal launch after a silent push"; xcrun simctl launch "$UDID" "$APP"; sleep 40; pid
xcrun simctl io "$UDID" screenshot push-z-open.png > /dev/null 2>&1
kill $LOG
grep -E "^===|TRIAL|declare the proper" push-device.log | cut -c1-900
