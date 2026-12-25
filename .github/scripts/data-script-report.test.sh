#!/bin/sh
# Test of data-script-report.sh: counters come out, log text never does.
set -eu
cd "$(dirname "$0")"

check() {
  ACTUAL=$(printf '%s\n' "$2" | sh ./data-script-report.sh)
  if [ "$ACTUAL" != "$3" ]; then
    echo "FAIL $1: got « $ACTUAL »" >&2
    exit 1
  fi
  echo "ok   $1"
}

check "track report, ids hidden" \
  "[recompute-track-mpm] some-track-id: 87 → 29
[recompute-track-mpm] dry run: scanned=12 corrected=3 cleared=1 skipped=0" \
  "scanned=12 corrected=3 cleared=1 skipped=0"
check "organiser report, names hidden" \
  "  - some-id « Club inventé »
[backfill] [dry-run] 4 unlinked competition(s) scanned, 2 would be linked, 1 unmatched, 1 ambiguous." \
  "4 unlinked competition(s) scanned, 2 would be linked, 1 unmatched, 1 ambiguous"
check "failure text hidden" \
  "[recompute-track-mpm] failed: secret detail" \
  "Aucun bilan trouvé dans les journaux"
