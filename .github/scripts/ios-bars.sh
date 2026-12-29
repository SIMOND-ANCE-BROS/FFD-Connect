#!/usr/bin/env bash
# TEMPORARY, never merged: the time above an open keyboard (#1509), phone and app in different themes.
set -uo pipefail
cd "$OUT"; T=$RUNNER_TEMP/flows/trial; H='appId: fr.ffdanse.connect.beta'
W='- extendedWaitUntil: { visible: "zzz", timeout: 4000, optional: true }'
flow() { perl -e 'alarm shift; exec @ARGV' 900 maestro test --no-reinstall-driver --debug-output "$OUT/debug/$1" "$T/$1.yaml" > "$1.log" 2>&1 && echo "PASS $1" || { echo "FAIL $1"; grep -E 'FAILED' "$1.log" | head -3; }; xcrun simctl io "$UDID" screenshot "z-$1.png" > /dev/null 2>&1; }
start() { xcrun simctl terminate "$UDID" "$APP" 2> /dev/null; sleep 4; for _ in 1 2 3 4 5; do xcrun simctl launch "$UDID" "$APP" > /dev/null && break; sleep 10; done; sleep 15; }
cat > windows.expr <<'X'
expression -l objc -O -- @import UIKit; NSMutableString *s = [NSMutableString string]; for (UIWindowScene *c in [[UIApplication sharedApplication] connectedScenes]) { [s appendFormat:@"WIN scene %@ statusBarStyle=%ld\n", NSStringFromClass([c class]), (long)[[c statusBarManager] statusBarStyle]]; for (UIWindow *w in [c windows]) [s appendFormat:@"WIN  listed %@ override=%ld actual=%ld hidden=%d level=%.0f\n", NSStringFromClass([w class]), (long)[w overrideUserInterfaceStyle], (long)[[w traitCollection] userInterfaceStyle], (int)[w isHidden], (double)[w windowLevel]]; } for (UIWindow *w in (NSArray *)[UIWindow performSelector:@selector(allWindowsIncludingInternalWindows:onlyVisibleWindows:) withObject:@YES withObject:nil]) [s appendFormat:@"WIN  all    %@ override=%ld actual=%ld hidden=%d level=%.0f\n", NSStringFromClass([w class]), (long)[w overrideUserInterfaceStyle], (long)[[w traitCollection] userInterfaceStyle], (int)[w isHidden], (double)[w windowLevel]]; s
X
windows() { local p; p=$(pgrep -f "$(basename "$BUNDLE")/" | head -1); echo "-- windows: $1 (pid $p)"
  perl -e 'alarm shift; exec @ARGV' 150 sudo xcrun lldb --batch -p "$p" -s windows.expr -o detach > "lldb-$1.log" 2>&1; grep -E '^ *WIN' "lldb-$1.log" || { grep -iE 'error' "lldb-$1.log" | head -4; }; }
step() { # name, commands
  printf '%s\n---\n%s\n%s\n' "$H" "$2" "$W" > "$T/$1.yaml"; flow "$1"; [ "${3:-}" = w ] && windows "$1"; }
OPEN='- tapOn: { id: "competitions-search" }'
COMP='- extendedWaitUntil: { visible: { id: "tab-competitions" }, timeout: 90000 }
- tapOn: { id: "tab-competitions" }
'$W
set_theme() { printf -- '- tapOn: { id: "tab-settings" }\n%s\n- tapOn: { id: "settings-open-display" }\n%s\n- tapOn: "%s"' "$W" "$W" "$1"; }
xcrun simctl terminate "$UDID" "$APP" 2> /dev/null; xcrun simctl uninstall "$UDID" "$APP"; xcrun simctl keychain "$UDID" reset
xcrun simctl install "$UDID" "$BUNDLE"; sleep 5; xcrun simctl privacy "$UDID" grant location "$APP"
printf '%s\n---\n- runFlow: { file: signin-allow.yaml, env: { EMAIL: "test.e2e@ffd.com" } }\n' "$H" > "$T/in.yaml"
for _ in 1 2 3; do start; flow in | tee in.res; grep -q PASS in.res && break; done
xcrun simctl ui "$UDID" appearance dark; sleep 5; echo "phone: $(xcrun simctl ui "$UDID" appearance)"
# A. A keyboard has already served, then « Clair » is chosen.
SHEET='- tapOn: { id: "competitions-filter-button" }'
UNSHEET='- tapOn: { id: "filter-sheet-backdrop", optional: true }
- tapOn: { text: "Fermer", optional: true }'
BACK='- tapOn: { id: "back-button", optional: true }'
start; step a0-auto-keyboard "$COMP
$OPEN"
step a1-auto-closed '- pressKey: Enter' w
step a2-settings-clair "$(set_theme Clair)" w
step a3-clair-second-keyboard "$BACK
$COMP
$OPEN" w
step a4-clair-closed '- pressKey: Enter'
# B. Cold start with « Clair » saved.
start; step b0-cold "$COMP" w
step b1-first-keyboard "$OPEN" w
step b2-closed '- pressKey: Enter' w
step b3-second-keyboard "$OPEN"
step b4-closed '- pressKey: Enter'
step b5-sheet-open "$SHEET" w
step b6-sheet-closed "$UNSHEET" w
# C. The inverse.
xcrun simctl ui "$UDID" appearance light; sleep 5; start; step c0-settings-sombre "$(set_theme Sombre)" w
start; step c1-first-keyboard "$COMP
$OPEN" w
step c2-closed '- pressKey: Enter' w
step c3-second-keyboard "$OPEN"
step c4-closed '- pressKey: Enter'
step c5-sheet-open "$SHEET"
step c6-sheet-closed "$UNSHEET" w
# D. Sign-in screen, phone dark, app « Clair ».
xcrun simctl ui "$UDID" appearance dark; sleep 5; start; step d0-settings-clair "$(set_theme Clair)"
start; step d1-out '- tapOn: { id: "tab-settings" }
'"$W"'
- scrollUntilVisible: { element: { id: "settings-logout-button" }, direction: DOWN, timeout: 40000, visibilityPercentage: 60 }
- swipe: { start: "50%,60%", end: "50%,30%" }
'"$W"'
- tapOn: { id: "settings-logout-button" }
'"$W"'
- tapOn: { point: "50%,56%" }
- extendedWaitUntil: { visible: { id: "login-email-input" }, timeout: 60000 }'
start; step d2-login-cold '- extendedWaitUntil: { visible: { id: "login-email-input" }, timeout: 60000 }'
step d3-login-first-keyboard '- tapOn: { id: "login-email-input" }' w
step d4-login-closed '- tapOn: { text: "Terminé", optional: true }' w
