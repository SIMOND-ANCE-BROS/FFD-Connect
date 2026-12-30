#!/usr/bin/env bash
# TEMPORARY, never merged: the same screens at the usual text size and at about 200 % (#22).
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

shot() { # name; opening commands: a picture at the top, then one lower
  printf 'P\n%s\nW\nS:%s\n- swipe: { start: "50%%,70%%", end: "50%%,30%%" }\nW\nS:%s-2\n' "$2" "$1" "$1" | step "$1"; }
tour() { # prefix
  start; shot "$1-library" "$(tab library)"
  shot "$1-license" "$(tab license)"
  start; shot "$1-events" "$(tab competitions)"
  start; shot "$1-detail" "$(tab competitions)
W
- scrollUntilVisible: { element: \"Rappel Confirme.*\", direction: DOWN, timeout: 30000 }
- tapOn: \"Rappel Confirme.*\""
  step "$1-epreuves" <<Y
- tapOn: { text: "Épreuves.*", index: 0, optional: true }
W
- scrollUntilVisible: { element: { id: "event-body-.*" }, direction: DOWN, timeout: 60000, centerElement: true }
W
S:$1-epreuves
- swipe: { start: "50%,70%", end: "50%,45%" }
W
S:$1-epreuves-2
- swipe: { start: "50%,70%", end: "50%,45%" }
W
S:$1-epreuves-3
Y
  start; shot "$1-results" "$(tab competitions)
W
- tapOn: { text: \"En cours\", index: 0 }
W
- scrollUntilVisible: { element: \"Championnat National E2E.*\", direction: DOWN, timeout: 30000 }
- tapOn: \"Championnat National E2E.*\"
W
S:$1-champ
- scrollUntilVisible: { element: { text: \"Résultats.*\" }, direction: DOWN, timeout: 30000, optional: true }
W
S:$1-champ-2
- tapOn: { text: \"Résultats.*\", index: 0 }"
  step "$1-ranks" <<Y
- scrollUntilVisible: { element: "Prenom-Compose Nomtreslong 5.*", direction: DOWN, timeout: 60000, centerElement: true }
W
S:$1-ranks-5
- scrollUntilVisible: { element: "Prenom-Compose Nomtreslong 9.*", direction: DOWN, timeout: 60000, centerElement: true }
W
S:$1-ranks-128
Y
}
echo "text: $(xcrun simctl ui "$UDID" content_size)"
tour usual
if [ "$TRIAL" = after ]; then
  xcrun simctl ui "$UDID" content_size accessibility-large; echo "text: $(xcrun simctl ui "$UDID" content_size)"
  tour big
  xcrun simctl ui "$UDID" content_size large
fi
