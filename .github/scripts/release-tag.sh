#!/usr/bin/env bash
# Pose le tag vX.Y.Z et la GitHub Release du commit courant de master (#1324).
# Rien à faire pour une version 0.x (bêta) ou déjà publiée : une promotion sans
# changement de version, côté serveur seulement, est un cas normal.
# Variables : GH_TOKEN, GH_REPO (voir release.yml).
set -euo pipefail

VERSION=$(sed -nE 's/.*version: "([^"]+)", \/\/ x-release-please-version.*/\1/p' apps/client/app.config.js)
if ! [[ "$VERSION" =~ ^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$ ]]; then
  echo "::error::version introuvable dans apps/client/app.config.js (annotation x-release-please-version)"
  exit 1
fi
TAG="v$VERSION"

if [[ "$VERSION" == 0.* ]]; then
  echo "::notice::version $VERSION : bêta, pas de release officielle avant la 1.0.0"
  exit 0
fi
if git rev-parse -q --verify "refs/tags/$TAG" > /dev/null; then
  echo "::notice::$TAG déjà publiée sur $(git rev-list -n 1 --abbrev-commit "refs/tags/$TAG") : rien à taguer"
  exit 0
fi

NOTES=$(mktemp)
if PREVIOUS=$(git describe --tags --match 'v[0-9]*' --abbrev=0 HEAD 2> /dev/null); then
  # Sections « Pour les testeurs » des PR depuis la release précédente.
  node scripts/generate-changelog.mjs --since "$PREVIOUS" --format testers > "$NOTES"
else
  echo "Première version officielle." > "$NOTES"
fi

gh release create "$TAG" --title "$TAG" --notes-file "$NOTES" --target "$(git rev-parse HEAD)"
echo "🏷️ Release \`$TAG\`" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
