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
printf 'appId: fr.ffdanse.connect.beta\n---\n- setOrientation: PORTRAIT\n- runFlow: { file: signin-allow.yaml, env: { EMAIL: "test.e2e@ffd.com" } }\n' > "$T/in.yaml"
for _ in 1 2 3; do start; flow in | tee in.res; grep -q PASS in.res && break; done
start
step tabs <<'Y'
- tapOn: { id: "tab-license" }
W
S:tabs-1-first-tap
- tapOn: { id: "tab-library" }
W
S:tabs-2
- tapOn: { id: "tab-career" }
W
P
- tapOn: { id: "tab-license" }
W
S:tabs-3-after-portrait
- tapOn: { id: "tab-license" }
W
S:tabs-4-second-tap
L
S:license-L
- swipe: { start: "50%,70%", end: "50%,25%" }
W
S:license-scrolled-L
R
S:license-R
- tapOn: { id: "tab-library" }
W
S:tabs-5-sideways-R
P
S:license-P
Y
# Windows opened sideways; then upright with the window open.
start
step sheet <<'Y'
W
- tapOn: { id: "tab-competitions" }
W
- tapOn: { id: "tab-competitions" }
W
S:sheet-0-P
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
# Text at about 200 %, upright.
xcrun simctl ui "$UDID" content_size accessibility-large; echo "text: $(xcrun simctl ui "$UDID" content_size)"
start
big() { printf 'P\n%s\nW\nS:big-%s\n- swipe: { start: "50%%,70%%", end: "50%%,30%%" }\nW\nS:big-%s-2\n' "$2" "$1" "$1" | step "big-$1"; }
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
step big-ranks <<'Y'
- scrollUntilVisible: { element: "Prenom-Compose Nomtreslong 5.*", direction: DOWN, timeout: 60000, centerElement: true }
W
S:big-ranks-5
- scrollUntilVisible: { element: "Prenom-Compose Nomtreslong 9.*", direction: DOWN, timeout: 60000, centerElement: true }
W
S:big-ranks-128
- scrollUntilVisible: { element: "Prenom-Compose Nomtreslong 12.*", direction: DOWN, timeout: 60000, centerElement: true }
W
S:big-ranks-131
Y
xcrun simctl ui "$UDID" content_size large
