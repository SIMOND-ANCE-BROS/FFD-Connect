#!/usr/bin/env bash
# Registers a locally built binary on expo.dev (`eas upload`), and tells an
# exhausted monthly quota apart from a real failure (#1242).
#
# Usage (from apps/client): eas-upload.sh <platform> <path> [fingerprint]
#
# The JSON output (install link, build id) is dropped on purpose: logs are
# public and an uploaded build can be downloaded without login (#511).
set -euo pipefail

PLATFORM="${1:?platform missing}"
BUILD_PATH="${2:?build path missing}"
FINGERPRINT="${3:-}"

args=(--platform "$PLATFORM" --build-path "$BUILD_PATH" --non-interactive --json)
if [ -n "$FINGERPRINT" ]; then
  args+=(--fingerprint "$FINGERPRINT")
fi

errors=$(mktemp)
trap 'rm -f "$errors"' EXIT

if eas upload "${args[@]}" < /dev/null 2> "$errors" > /dev/null; then
  cat "$errors" >&2
  exit 0
fi
cat "$errors" >&2

# « This account has used its local builds from the free plan this month,
#   which will reset in 8 days (on Fri Jan 01 2027). »
if grep -qi "used its local builds" "$errors"; then
  reset=$(sed -nE 's/.*used its local builds.*\(on ([A-Za-z0-9 ]+)\).*/\1/p' "$errors" | head -n 1)
  message="quota mensuel de builds locaux Expo atteint (remise à zéro : ${reset:-début du mois prochain}). Le binaire est bon mais n'est pas conservé : relancer le build après cette date. Ce n'est pas une panne."
  echo "::error title=Quota Expo atteint::$message"
  echo "⛔ $PLATFORM : $message" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
else
  echo "::error::eas upload a échoué : binaire perdu (non conservé), le prochain push le reconstruira"
fi
exit 1
