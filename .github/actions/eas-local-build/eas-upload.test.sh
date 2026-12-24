#!/bin/sh
# Tests for eas-upload.sh, with a stub `eas` on the PATH (no network).
set -eu

here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
failures=0

cat > "$tmp/eas" <<'STUB'
#!/bin/sh
echo "$@" > "$STUB_ARGS"
echo '{"id":"secret-build-id"}'
[ -z "${STUB_ERROR:-}" ] && exit 0
echo "$STUB_ERROR" >&2
exit 1
STUB
chmod +x "$tmp/eas"

run() {
  status=0
  : > "$tmp/summary"
  STUB_ARGS="$tmp/args" STUB_ERROR="$1" GITHUB_STEP_SUMMARY="$tmp/summary" PATH="$tmp:$PATH" \
    bash "$here/eas-upload.sh" ios app.ipa abc123 > "$tmp/out" 2>&1 || status=$?
}

check() {
  if eval "$2"; then
    echo "ok - $1"
  else
    echo "not ok - $1"
    cat "$tmp/out"
    failures=$((failures + 1))
  fi
}

run ""
check "a successful upload exits 0" '[ "$status" -eq 0 ]'
check "the platform, path and fingerprint are passed on" \
  'grep -q -- "upload --platform ios --build-path app.ipa .*--fingerprint abc123" "$tmp/args"'
check "the build id is never printed" '! grep -q secret-build-id "$tmp/out" "$tmp/summary"'

run "This account has used its local builds from the free plan this month, which will reset in 8 days (on Fri Jan 01 2027)."
check "an exhausted quota still fails the job" '[ "$status" -eq 1 ]'
check "an exhausted quota gives its reset date" 'grep -q "::error title=Quota Expo.*Fri Jan 01 2027" "$tmp/out"'
check "an exhausted quota shows in the run summary" 'grep -q "Fri Jan 01 2027" "$tmp/summary"'

run "This account has used its local builds from the free plan this month."
check "a quota message without a date is still recognised" 'grep -q "début du mois prochain" "$tmp/out"'

run "Error: GraphQL request failed."
check "any other failure fails the job" '[ "$status" -eq 1 ]'
check "any other failure is not reported as a quota" '! grep -qi quota "$tmp/out" && grep -q "::error::eas upload" "$tmp/out"'

[ "$failures" -eq 0 ]
