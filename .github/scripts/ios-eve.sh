#!/usr/bin/env bash
# TEMPORARY, never merged: the day-before reminder on a simulated iPhone (#1459).
set -uo pipefail
cd "$OUT"; T=$RUNNER_TEMP/flows/trial; PG="$(brew --prefix postgresql@15)/bin/psql"
shot() { xcrun simctl io "$UDID" screenshot "$1.png" > /dev/null 2>&1; }
paris() { TZ=Europe/Paris date "$@"; }
flow() { perl -e 'alarm shift; exec @ARGV' 700 maestro test --no-reinstall-driver --debug-output "$OUT/debug/$1" "$2" > "$1.log" 2>&1 && echo "PASS $1" || { echo "FAIL $1"; grep -E 'FAILED|not found' "$1.log" | head -4; }; shot "end-$1"; }
pending() { echo "-- pending: $1 ($(paris +%H:%M:%S))"
  find "$HOME/Library/Developer/CoreSimulator/Devices/$UDID/data/Library/UserNotifications" -name '*ending*' | while read -r q; do cp "$q" "$OUT/pending-$(date +%s).log"
    plutil -p "$q" | grep -iE 'competition_eve|demain|Rappel|nterval|NS.time|Trigger' | head -30; done; }
xcrun simctl terminate "$UDID" "$APP" 2> /dev/null; xcrun simctl uninstall "$UDID" "$APP"; xcrun simctl keychain "$UDID" reset
xcrun simctl install "$UDID" "$BUNDLE"; sleep 5; xcrun simctl privacy "$UDID" grant location "$APP"
# The clock moves before the sign-in only: the next 17:45 in Paris.
sudo systemsetup -setusingnetworktime off > /dev/null 2>&1
REAL=$(date +%s); M0=$(perl -MTime::HiRes=clock_gettime,CLOCK_MONOTONIC -e 'print int clock_gettime(CLOCK_MONOTONIC)')
D=$(paris +%Y%m%d); [ "$(paris +%H%M)" -gt 1745 ] && D=$(paris -v+1d +%Y%m%d)
S=$(TZ=Europe/Paris date -j -f '%Y%m%d %H:%M:%S' "$D 17:45:00" +%s)
sudo date -u "$(date -u -r "$S" +%m%d%H%M%Y.%S)" > /dev/null; echo "clock: $(paris)"
"$PG" -qAt "$DATABASE_URL" -c "update \"Competition\" set date=to_timestamp($S)+interval '18 hours' where title='Rappel Confirme' returning title||' '||date"
redis-cli flushall > /dev/null
for _ in 1 2 3 4 5; do xcrun simctl launch "$UDID" "$APP" > /dev/null && break; sleep 10; done; sleep 10
printf 'appId: fr.ffdanse.connect.beta\n---\n- runFlow: { file: signin-allow.yaml, env: { EMAIL: "test.e2e@ffd.com" } }\n' > "$T/eve-in.yaml"
flow signin "$T/eve-in.yaml"
sleep 10; pending "right after the first sign-in, only Career was shown"
xcrun simctl terminate "$UDID" "$APP"; sleep 3; echo "process: $(xcrun simctl spawn "$UDID" launchctl list | grep -c "$APP") ($(paris +%H:%M:%S))"; shot before
cat > "$T/eve-banner.yaml" <<'Y'
appId: fr.ffdanse.connect.beta
---
- extendedWaitUntil: { visible: ".*Compétition demain.*", timeout: 200000 }
- tapOn: { point: "45%,11%", retryTapIfNoChange: false, waitToSettleTimeoutMs: 50 }
- extendedWaitUntil:
    { visible: { id: "competition-detail-scroll-view" }, timeout: 90000 }
- assertVisible: "Rappel Confirme.*"
- takeScreenshot: "eve-opened"
Y
W=$((S + 900 - $(date +%s) - 75)); [ "$W" -gt 0 ] && sleep "$W" || echo "!! 18:00 already passed"
flow banner "$T/eve-banner.yaml" | tee banner.res & BANNER=$!
while [ "$(date +%s)" -lt $((S + 896)) ]; do sleep 1; done
for i in $(seq 14); do shot "at-$(paris +%H%M%S)"; sleep 1; done
wait "$BANNER"
cat > "$T/eve-tap.yaml" <<'Y'
appId: fr.ffdanse.connect.beta
---
- swipe: { start: "20%,0%", end: "20%,90%" }
- extendedWaitUntil: { visible: "zzz", timeout: 4000, optional: true }
- takeScreenshot: "eve-center-0"
- tapOn: { text: ".*1 notification.*", optional: true }
- extendedWaitUntil: { visible: "zzz", timeout: 4000, optional: true }
- runFlow:
    when: { notVisible: ".*Compétition demain.*" }
    commands:
      - swipe: { start: "50%,80%", end: "50%,35%" }
- extendedWaitUntil: { visible: ".*Compétition demain.*", timeout: 30000 }
- takeScreenshot: "eve-center"
- tapOn: ".*Compétition demain.*"
- extendedWaitUntil: { visible: { id: "competition-detail-scroll-view" }, timeout: 40000, optional: true }
- takeScreenshot: "eve-after-tap"
- runFlow:
    when: { notVisible: { id: "competition-detail-scroll-view" } }
    commands:
      - swipe: { start: "15%,83%", end: "95%,83%", duration: 700 }
      - tapOn: { text: "Ouvrir|Open", optional: true }
- extendedWaitUntil:
    { visible: { id: "competition-detail-scroll-view" }, timeout: 60000 }
- assertVisible: "Rappel Confirme.*"
- takeScreenshot: "eve-opened"
Y
grep -q PASS banner.res || flow tap "$T/eve-tap.yaml"; pending "after"
M1=$(perl -MTime::HiRes=clock_gettime,CLOCK_MONOTONIC -e 'print int clock_gettime(CLOCK_MONOTONIC)')
sudo date -u "$(date -u -r $((REAL + M1 - M0)) +%m%d%H%M%Y.%S)" > /dev/null; sudo sntp -sS time.apple.com > /dev/null 2>&1; echo "clock back: $(date -u)"
