#!/usr/bin/env bash
# =============================================================================
# staging-load-data.sh: create or delete the fictitious load-test data (#488)
# =============================================================================
#
# Used by staging-load-test.yml. Runs apps/backend/test/load/seed-load-test.ts
# against the STAGING database inside the existing migration job (ADR-0025),
# with the image backend-staging serves. That image does not ship the test
# folder, so the bundled script is passed to `node -e`.
#
# Usage: staging-load-data.sh <bundle.js> seed|purge
# Env: CONTAINER_APP, MIGRATE_JOB, RESOURCE_GROUP, LOAD_PASSWORD,
#      LOAD_LICENSEE_COUNT, LOAD_SCANNER_COUNT, LOAD_PASSWORD_HASH (optional,
#      replaces the password).
# The repo is public: the job's own output is never printed.
set -euo pipefail

bundle=$1
action=$2
case "$action" in seed | purge) ;; *) echo "::error::seed or purge"; exit 1 ;; esac

api='2024-03-01'
image=$(az containerapp show -n "$CONTAINER_APP" -g "$RESOURCE_GROUP" \
  --query 'properties.template.containers[0].image' -o tsv)
job_id=$(az containerapp job show -n "$MIGRATE_JOB" -g "$RESOURCE_GROUP" --query id -o tsv)

body="$RUNNER_TEMP/load-data-$action.json"
jq -n --arg image "$image" --rawfile code "$bundle" --arg action "$action" \
  --arg password "$LOAD_PASSWORD" --arg licensees "$LOAD_LICENSEE_COUNT" \
  --arg scanners "$LOAD_SCANNER_COUNT" --arg hash "${LOAD_PASSWORD_HASH:-}" '{containers: [{
    name: "migrate",
    image: $image,
    command: ["node"],
    args: (["-e", $code] + (if $action == "purge" then ["--", "--purge"] else [] end)),
    env: [
      {name: "DATABASE_URL", secretRef: "db-url"},
      {name: "LOAD_SEED_ALLOW_REMOTE", value: "yes"},
      {name: "LOAD_TEST_PASSWORD", value: $password},
      {name: "LOAD_TEST_PASSWORD_HASH", value: $hash},
      {name: "LOAD_LICENSEE_COUNT", value: $licensees},
      {name: "LOAD_SCANNER_COUNT", value: $scanners}
    ],
    resources: {cpu: 0.5, memory: "1Gi"}
  }]}' > "$body"

execution=$(az rest --method post \
  --uri "https://management.azure.com${job_id}/start?api-version=${api}" \
  --headers "Content-Type=application/json" --body "@$body" --query name -o tsv)
[ -n "$execution" ] || { echo "::error::Could not start $MIGRATE_JOB"; exit 1; }

for _ in $(seq 60); do
  status=$(az containerapp job execution show -n "$MIGRATE_JOB" -g "$RESOURCE_GROUP" \
    --job-execution-name "$execution" --query properties.status -o tsv 2>/dev/null || true)
  case "$status" in
    Succeeded) echo "Load data: $action done"; exit 0 ;;
    Failed | Stopped | Degraded) break ;;
  esac
  sleep 5
done
echo "::error::Load data: $action ended as '${status:-unknown}' ($execution)"
exit 1
