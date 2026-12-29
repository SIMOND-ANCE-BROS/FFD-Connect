#!/usr/bin/env bash
# TEMPORARY, never merged: the iPhone app held sideways, then the text at 200 % (#22).
set -uo pipefail
cd "$OUT"; T=$RUNNER_TEMP/flows/trial; PG="$(brew --prefix postgresql@15)/bin/psql"
W='- extendedWaitUntil: { visible: "zzz", timeout: 3500, optional: true }'
flow() { perl -e 'alarm shift; exec @ARGV' 600 maestro test --no-reinstall-driver --debug-output "$OUT/debug/$1" "$T/$1.yaml" > "$1.log" 2>&1 && echo "PASS $1" || { echo "FAIL $1"; grep -E 'FAILED|rror' "$1.log" | head -3; xcrun simctl io "$UDID" screenshot "fail-$1.png" > /dev/null 2>&1; }; }
start() { xcrun simctl terminate "$UDID" "$APP" 2> /dev/null; sleep 4; for _ in 1 2 3 4 5; do xcrun simctl launch "$UDID" "$APP" > /dev/null && break; sleep 10; done; sleep 20; }
step() { # name; commands on stdin: L R P (turn), S:name (picture), W (wait), or Maestro YAML
  python3 -c '
import sys
W=sys.argv[1]; T={"L":"LANDSCAPE_LEFT","R":"LANDSCAPE_RIGHT","P":"PORTRAIT"}
print("appId: fr.ffdanse.connect.beta\n---")
for l in sys.stdin.read().split("\n"):
    s=l.strip()
    if s in T: print("- setOrientation: "+T[s]); print(W)
    elif s=="W": print(W)
    elif s.startswith("S:"): print("- takeScreenshot: \"r-"+s[2:]+"\"")
    elif s: print(l)' "$W" > "$T/$1.yaml"; flow "$1"; }
both() { printf 'P\n%s\nW\nL\nS:%s-L\nR\nS:%s-R\nP\nS:%s-P\n' "$2" "$1" "$1" "$1" | step "$1"; }
tab() { echo "- tapOn: { id: \"tab-$1\" }"; }
BACK='- tapOn: { id: "back-button", optional: true }'

"$PG" -qAt "$DATABASE_URL" <<'Q'
update "User" set "extraRoles"='{CLUB}' where email='test.e2e@ffd.com' returning email,"extraRoles";
insert into "Result"(id,"eventId","userId",round,ranking,details)
 select gen_random_uuid()::text, e.id, 'essai-'||n, 'Finale', case when n>8 then 119+n else n end,
  json_build_object('participant','Couple Prenom-Compose Nomtreslong '||n||' / Partenaire Invente '||n,'bib',(100+n)::text,'club','Club de danse invente de la grande ville')
 from "Event" e join "Competition" c on c.id=e."competitionId", generate_series(1,12) n
 where c.title='Championnat National E2E' and e.category='Latin';
select count(*) from "Result";
Q
redis-cli flushall > /dev/null
xcrun simctl list devices booted | grep iPhone
xcrun simctl terminate "$UDID" "$APP" 2> /dev/null; xcrun simctl uninstall "$UDID" "$APP"; xcrun simctl keychain "$UDID" reset
xcrun simctl install "$UDID" "$BUNDLE"; sleep 5; xcrun simctl privacy "$UDID" grant location "$APP"
plutil -p "$BUNDLE/Info.plist" | grep -A5 -i orientation
start
step login <<'Y'
- tapOn: { text: "Autoriser|Allow", optional: true }
- extendedWaitUntil: { visible: { id: "login-email-input" }, timeout: 60000 }
L
S:login-L
- tapOn: { id: "login-email-input" }
W
S:login-kb-L
- tapOn: { text: "Terminé", optional: true }
R
S:login-R
P
S:login-P
Y
printf 'appId: fr.ffdanse.connect.beta\n---\n- setOrientation: PORTRAIT\n- runFlow: { file: signin-allow.yaml, env: { EMAIL: "test.e2e@ffd.com" } }\n' > "$T/in.yaml"
for _ in 1 2 3; do start; flow in | tee in.res; grep -q PASS in.res && break; done
start
both library "$(tab library)"
both events "$(tab competitions)"
both career "$(tab career)"
both license "$(tab license)"
both settings "$(tab settings)"
both detail "$(tab competitions)
W
- tapOn: \"Rappel Confirme.*\""
start
both results "$(tab competitions)
W
- tapOn: { text: \"En cours\", index: 0 }
W
- tapOn: \"Championnat National E2E.*\"
W
- scrollUntilVisible: { element: { text: \"Résultats.*\" }, direction: DOWN, timeout: 30000, optional: true }
- tapOn: { text: \"Résultats.*\", index: 0 }"
start
both about "$(tab settings)
- scrollUntilVisible: { element: { id: \"settings-tech-info-button\" }, direction: DOWN, timeout: 40000, visibilityPercentage: 60 }
- swipe: { start: \"50%,60%\", end: \"50%,35%\" }
W
- tapOn: { id: \"settings-tech-info-button\" }"
# The player, opened sideways.
start
step player <<'Y'
- tapOn: { id: "tab-library" }
- extendedWaitUntil: { visible: { id: "library-search" }, timeout: 20000 }
- runFlow: { file: type.yaml, env: { FIELD: "library-search", VALUE: "Essai Samba" } }
- pressKey: Enter
L
S:player-0-list-L
- tapOn: { text: "Essai Samba.*", index: 1, optional: true }
W
- runFlow:
    when: { notVisible: { id: "audio-player-back-button" } }
    commands:
      - tapOn: { text: "Essai Samba.*", index: 0 }
- extendedWaitUntil: { visible: { id: "audio-player-back-button" }, timeout: 20000 }
W
S:player-1-L
R
S:player-2-R
- tapOn: { id: "audio-player-queue-button" }
W
S:player-3-queue-R
L
S:player-4-queue-L
- tapOn: { text: "Fermer.*", optional: true }
W
P
S:player-5-P
L
- tapOn: { id: "audio-player-back-button" }
W
S:player-6-mini-L
R
S:player-7-mini-R
P
S:player-8-mini-P
Y
# Windows opened sideways; then upright with the window open.
start
step sheet <<'Y'
- tapOn: { id: "tab-competitions" }
W
L
- tapOn: { id: "competitions-filter-button" }
W
S:sheet-1-L
R
S:sheet-2-R
P
S:sheet-3-P
L
- tapOn: { text: "Fermer", index: 0 }
W
S:sheet-4-closed-L
P
S:sheet-5-closed-P
Y
start
step space <<'Y'
- tapOn: { id: "tab-settings" }
W
L
- tapOn: { id: "settings-space-pill" }
W
S:space-1-L
R
S:space-2-R
P
S:space-3-P
L
- tapOn: { text: "Fermer.*", index: 0 }
W
S:space-4-closed-L
P
S:space-5-closed-P
Y
start
step report <<'Y'
- tapOn: { id: "tab-settings" }
W
L
- scrollUntilVisible: { element: { id: "settings-report-bug-button" }, direction: DOWN, timeout: 60000, visibilityPercentage: 60, centerElement: true }
- tapOn: { id: "settings-report-bug-button" }
W
S:report-1-L
R
S:report-2-R
P
S:report-3-P
L
S:report-4-L
- tapOn: { id: "report-close-button" }
W
S:report-5-closed-L
- assertNotVisible: { id: "report-sheet" }
P
S:report-6-closed-P
Y
# Offline: the address the phone probes no longer answers.
echo '127.0.0.1 clients3.google.com' | sudo tee -a /etc/hosts > /dev/null; sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder
start; sleep 25
step offline <<'Y'
- tapOn: { id: "tab-competitions" }
W
S:offline-0-P
L
S:offline-1-L
R
S:offline-2-R
- tapOn: { id: "competitions-filter-button" }
W
S:offline-3-sheet-R
P
S:offline-4-sheet-P
- tapOn: { text: "Fermer", index: 0 }
W
S:offline-5-P
Y
sudo sed -i '' '/clients3.google.com/d' /etc/hosts; sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder
# Text at about 200 %, upright.
xcrun simctl ui "$UDID" content_size accessibility-large; echo "text: $(xcrun simctl ui "$UDID" content_size)"
start
big() { printf 'P\n%s\nW\nS:big-%s\n- swipe: { start: "50%%,70%%", end: "50%%,30%%" }\nW\nS:big-%s-2\n' "$2" "$1" "$1" | step "big-$1"; }
big career "$(tab career)"
big license "$(tab license)"
big library "$(tab library)"
big library-filters "$(tab library)
- tapOn: { id: \"library-filter-button\" }"
start
big events "$(tab competitions)"
start
big events-filters "$(tab competitions)
- tapOn: { id: \"competitions-filter-button\" }"
start
big settings "$(tab settings)"
start
big detail "$(tab competitions)
W
- scrollUntilVisible: { element: \"Rappel Confirme.*\", direction: DOWN, timeout: 30000 }
- tapOn: \"Rappel Confirme.*\""
start
big results "$(tab competitions)
W
- tapOn: { text: \"En cours\", index: 0 }
W
- scrollUntilVisible: { element: \"Championnat National E2E.*\", direction: DOWN, timeout: 30000 }
- tapOn: \"Championnat National E2E.*\"
W
- scrollUntilVisible: { element: { text: \"Résultats.*\" }, direction: DOWN, timeout: 30000, optional: true }
- tapOn: { text: \"Résultats.*\", index: 0 }"
xcrun simctl ui "$UDID" content_size large
