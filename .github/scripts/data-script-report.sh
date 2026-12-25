#!/bin/sh
# Reads the logs of a staging data script on stdin and prints ONLY the
# counters of its final report (#774: the repository is public). Each output
# token is a fixed label or digits, so no log text can be echoed.
# Test: sh .github/scripts/data-script-report.test.sh
set -eu

IN=$(mktemp)
trap 'rm -f "$IN"' EXIT
cat >"$IN"

# recompute-track-mpm: "scanned=12 corrected=3 cleared=1 skipped=0"
MPM=$(grep -oE 'scanned=[0-9]+ corrected=[0-9]+ cleared=[0-9]+ skipped=[0-9]+' "$IN" | tail -n 1 || true)
# backfill-competition-organizer-club: "4 unlinked competition(s) scanned,
# 2 would be linked, 1 unmatched, 1 ambiguous."
CLUB=$(grep -oE '[0-9]+ unlinked competition\(s\) scanned, [0-9]+ (would be )?linked, [0-9]+ unmatched, [0-9]+ ambiguous' "$IN" | tail -n 1 || true)

if [ -n "$MPM" ]; then
  echo "$MPM"
elif [ -n "$CLUB" ]; then
  echo "$CLUB"
else
  echo "Aucun bilan trouvé dans les journaux"
fi
