#!/usr/bin/env bash
# TEMPORARY, never merged: the time above an open keyboard (#1509), phone and app in different themes.
set -uo pipefail
cd "$OUT"; T=$RUNNER_TEMP/flows/trial; H='appId: fr.ffdanse.connect.beta'
W='- extendedWaitUntil: { visible: "zzz", timeout: 5000, optional: true }'
flow() { perl -e 'alarm shift; exec @ARGV' 900 maestro test --no-reinstall-driver --debug-output "$OUT/debug/$1" "$T/$1.yaml" > "$1.log" 2>&1 && echo "PASS $1" || { echo "FAIL $1"; grep -E 'FAILED|not found' "$1.log" | head -4; }; xcrun simctl io "$UDID" screenshot "end-$1.png" > /dev/null 2>&1; }
start() { xcrun simctl terminate "$UDID" "$APP" 2> /dev/null; sleep 4; for _ in 1 2 3 4 5; do xcrun simctl launch "$UDID" "$APP" > /dev/null && break; sleep 10; done; sleep 15; }
xcrun simctl terminate "$UDID" "$APP" 2> /dev/null; xcrun simctl uninstall "$UDID" "$APP"; xcrun simctl keychain "$UDID" reset
xcrun simctl install "$UDID" "$BUNDLE"; sleep 5; xcrun simctl privacy "$UDID" grant location "$APP"
theme() { # file label
  printf '%s\n---\n- tapOn: { id: "tab-settings" }\n%s\n- tapOn: { id: "settings-open-display" }\n%s\n- tapOn: "%s"\n%s\n- takeScreenshot: "%s-set"\n' "$H" "$W" "$W" "$2" "$W" "$1" > "$T/$1.yaml"; start; flow "$1"; }
inapp() { # name: first keyboard after a cold start, in the app
  printf '%s\n---\n- extendedWaitUntil: { visible: { id: "tab-competitions" }, timeout: 90000 }\n%s\n- takeScreenshot: "%s-0-closed"\n- tapOn: { id: "tab-competitions" }\n%s\n- tapOn: { id: "competitions-search" }\n%s\n- takeScreenshot: "%s-1-first-keyboard"\n- pressKey: Enter\n%s\n- takeScreenshot: "%s-2-closed-again"\n- tapOn: { id: "competitions-search" }\n%s\n- takeScreenshot: "%s-3-second-keyboard"\n' "$H" "$W" "$1" "$W" "$W" "$1" "$W" "$1" "$W" "$1" > "$T/$1.yaml"; start; flow "$1"; }
login() { # name: first keyboard after a cold start, signed out
  printf '%s\n---\n- extendedWaitUntil: { visible: { id: "login-email-input" }, timeout: 90000 }\n%s\n- takeScreenshot: "%s-0-closed"\n- tapOn: { id: "login-email-input" }\n%s\n- takeScreenshot: "%s-1-first-keyboard"\n' "$H" "$W" "$1" "$W" "$1" > "$T/$1.yaml"; start; flow "$1"; }
printf '%s\n---\n- runFlow: { file: signin-allow.yaml, env: { EMAIL: "test.e2e@ffd.com" } }\n' "$H" > "$T/in.yaml"
printf '%s\n---\n- tapOn: { id: "tab-settings" }\n%s\n- scrollUntilVisible: { element: { id: "settings-logout-button" }, direction: DOWN, timeout: 40000, visibilityPercentage: 60 }\n- swipe: { start: "50%%,60%%", end: "50%%,30%%" }\n%s\n- tapOn: { id: "settings-logout-button" }\n%s\n- tapOn: { text: "Se déconnecter|Déconnexion", index: 0, optional: true }\n%s\n- tapOn: { text: "Se déconnecter|Déconnexion", optional: true }\n- extendedWaitUntil: { visible: { id: "login-email-input" }, timeout: 60000 }\n' "$H" "$W" "$W" "$W" "$W" > "$T/out.yaml"
for _ in 1 2 3; do start; flow in | tee in.res; grep -q PASS in.res && break; done
xcrun simctl ui "$UDID" appearance dark; sleep 5; echo "phone: $(xcrun simctl ui "$UDID" appearance)"
theme a-light "Clair"; inapp b-phone-dark-app-light
xcrun simctl ui "$UDID" appearance light; sleep 5; theme c-dark "Sombre"; inapp d-phone-light-app-dark
xcrun simctl ui "$UDID" appearance dark; sleep 5; theme e-light "Clair"; start; flow out; login f-login-phone-dark-app-light
