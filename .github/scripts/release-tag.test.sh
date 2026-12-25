#!/usr/bin/env bash
# Tests de release-tag.sh : dépôt git temporaire et faux `gh`.
#   bash .github/scripts/release-tag.test.sh
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/bin" "$TMP/repo/apps/client" "$TMP/repo/scripts"
cp "$HERE/../../scripts/generate-changelog.mjs" "$HERE/../../scripts/tester-notes.mjs" "$TMP/repo/scripts/"
cat > "$TMP/bin/gh" << 'GH'
#!/usr/bin/env bash
if [ "$1" = pr ]; then
  printf '## Pour les testeurs\n\nLe bouton Payer est plus grand.\n'
  exit 0
fi
echo "$*" >> "$GH_LOG"
while [ $# -gt 0 ]; do
  if [ "$1" = --notes-file ]; then cat "$2" >> "$GH_LOG"; fi
  shift
done
GH
chmod +x "$TMP/bin/gh"
export PATH="$TMP/bin:$PATH" GH_LOG="$TMP/gh.log"
cd "$TMP/repo"
g() { git -c user.name=t -c user.email=t@example.com -c commit.gpgsign=false -c core.hooksPath=/dev/null "$@"; }
g init -q

# run <version> <message> : commit cette version puis lance le script.
run() {
  printf 'module.exports = {\n  version: "%s", // x-release-please-version\n};\n' "$1" > apps/client/app.config.js
  g add .
  g commit -q --allow-empty -m "$2"
  : > "$GH_LOG"
  bash "$HERE/release-tag.sh" > "$TMP/out"
}
fail() { echo "✗ $1"; cat "$TMP/out" "$GH_LOG"; exit 1; }

run 0.9.0 'feat(client): a'
[ ! -s "$GH_LOG" ] || fail 'une 0.x ne doit pas être publiée'

run 1.0.0 'chore: 1.0.0'
grep -q "release create v1.0.0 .*--target $(git rev-parse HEAD)" "$GH_LOG" || fail 'v1.0.0 attendue'
grep -q 'Première version officielle' "$GH_LOG" || fail 'notes de la première version attendues'
git tag v1.0.0

run 1.0.0 'fix(backend): b (#12)'
[ ! -s "$GH_LOG" ] || fail 'une version déjà publiée ne doit pas être retaguée'

run 1.1.0 'feat(client): c (#13)'
grep -q 'release create v1.1.0' "$GH_LOG" || fail 'v1.1.0 attendue'
grep -q 'Le bouton Payer est plus grand' "$GH_LOG" || fail 'notes tirées des PR attendues'

echo '✓ release-tag.sh'
