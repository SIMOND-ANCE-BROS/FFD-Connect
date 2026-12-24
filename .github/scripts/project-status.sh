#!/usr/bin/env bash
# Move issues across the « FFD Connect — Roadmap » Project Status column.
#
# Usage: project-status.sh <status> <issue-number>...
#        project-status.sh --from <status> <new-status>
#        project-status.sh --list
#   status: one of the Project's Status option names (Todo, In Progress,
#   In Review, Merged, In Beta, Done). Issues missing from the Project are added.
#   --from moves every card currently in <status> (used when a promotion to
#   staging ships all of develop: Merged → In Beta).
#   --list prints the number, state and Status of every card, and moves nothing.
#   A closed issue only ever goes to Done, whatever status is asked for: a
#   `Refs` PR or a promotion merged after the closing must not reopen its card.
#
# Env: GH_TOKEN (org Projects read/write + repo issues read),
#      GITHUB_REPOSITORY, PROJECT_OWNER, PROJECT_NUMBER.
# Lifecycle and rules: docs/guides/gestion-des-issues.md §8.
set -euo pipefail

FROM=""
LIST=""
if [ "${1:-}" = "--list" ]; then
  LIST=1
  STATUS="Done" # Any valid option: nothing is written.
  shift
else
  if [ "${1:-}" = "--from" ]; then
    FROM="${2:?--from needs a status}"
    shift 2
  fi
  STATUS="${1:?status required}"
  shift
fi
[ -n "$FROM$LIST" ] || [ "$#" -gt 0 ] || { echo "No issue to move."; exit 0; }

OWNER="${PROJECT_OWNER:?}"
NUMBER="${PROJECT_NUMBER:?}"
REPO_OWNER="${GITHUB_REPOSITORY%/*}"
REPO_NAME="${GITHUB_REPOSITORY#*/}"

# shellcheck disable=SC2016
project=$(gh api graphql -f owner="$OWNER" -F number="$NUMBER" -f query='
  query($owner: String!, $number: Int!) {
    organization(login: $owner) {
      projectV2(number: $number) {
        id
        field(name: "Status") {
          ... on ProjectV2SingleSelectField { id options { id name } }
        }
      }
    }
  }')

PROJECT_ID=$(jq -r '.data.organization.projectV2.id' <<<"$project")
FIELD_ID=$(jq -r '.data.organization.projectV2.field.id' <<<"$project")
option_id() {
  jq -r --arg s "$1" \
    '.data.organization.projectV2.field.options[] | select(.name == $s) | .id' <<<"$project"
}
OPTION_ID=$(option_id "$STATUS")
DONE_ID=$(option_id "Done")

if [ -z "$OPTION_ID" ]; then
  echo "::error::Status option '$STATUS' not found in the Project."
  exit 1
fi

# target <issue-state>: the status the card really gets, and its option id.
target() {
  if [ "$1" = "CLOSED" ]; then echo "$DONE_ID Done"; else echo "$OPTION_ID $STATUS"; fi
}

# set_status <item-id> <option-id>
set_status() {
  # shellcheck disable=SC2016
  gh api graphql -f project="$PROJECT_ID" -f item="$1" -f field="$FIELD_ID" -f option="$2" -f query='
    mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) {
      updateProjectV2ItemFieldValue(input: {
        projectId: $project, itemId: $item, fieldId: $field,
        value: { singleSelectOptionId: $option }
      }) { projectV2Item { id } }
    }' >/dev/null
}

if [ -n "$FROM$LIST" ]; then
  # Every card of this repo, or only those whose Status is $FROM (paginated, 100 per page).
  cursor=""
  moved=0
  while :; do
    args=(-f project="$PROJECT_ID")
    [ -z "$cursor" ] || args+=(-f after="$cursor")
    # shellcheck disable=SC2016
    page=$(gh api graphql "${args[@]}" -f query='
      query($project: ID!, $after: String) {
        node(id: $project) {
          ... on ProjectV2 {
            items(first: 100, after: $after) {
              pageInfo { hasNextPage endCursor }
              nodes {
                id
                fieldValueByName(name: "Status") {
                  ... on ProjectV2ItemFieldSingleSelectValue { name }
                }
                content { ... on Issue { number state repository { nameWithOwner } } }
              }
            }
          }
        }
      }')
    while IFS=$'\t' read -r item number state current; do
      [ -n "$item" ] || continue
      if [ -n "$LIST" ]; then
        echo "#$number $state $current"
        continue
      fi
      read -r option name <<<"$(target "$state")"
      set_status "$item" "$option"
      echo "#$number → $name"
      moved=$((moved + 1))
    done < <(jq -r --arg from "$FROM" --arg repo "$GITHUB_REPOSITORY" '
      .data.node.items.nodes[]
      | select(.content.repository.nameWithOwner == $repo)
      | (.fieldValueByName.name // "-") as $current
      | select($from == "" or $current == $from)
      | [.id, (.content.number | tostring), .content.state, $current] | @tsv' <<<"$page")
    [ "$(jq -r '.data.node.items.pageInfo.hasNextPage' <<<"$page")" = "true" ] || break
    cursor=$(jq -r '.data.node.items.pageInfo.endCursor' <<<"$page")
  done
  [ -n "$LIST" ] || echo "$moved card(s) moved from $FROM to $STATUS."
  exit 0
fi

for issue in "$@"; do
  # shellcheck disable=SC2016
  node=$(gh api graphql -f owner="$REPO_OWNER" -f name="$REPO_NAME" -F number="$issue" -f query='
    query($owner: String!, $name: String!, $number: Int!) {
      repository(owner: $owner, name: $name) {
        issue(number: $number) { id state }
      }
    }' --jq '.data.repository.issue | select(. != null) | "\(.id) \(.state)"' 2>/dev/null || true)

  read -r node state <<<"$node"
  if [ -z "$node" ]; then
    echo "#$issue is not an issue of this repo — skipped."
    continue
  fi

  # Idempotent: returns the existing item when the issue is already in the Project.
  # shellcheck disable=SC2016
  item=$(gh api graphql -f project="$PROJECT_ID" -f content="$node" -f query='
    mutation($project: ID!, $content: ID!) {
      addProjectV2ItemById(input: { projectId: $project, contentId: $content }) { item { id } }
    }' --jq '.data.addProjectV2ItemById.item.id')

  read -r option name <<<"$(target "$state")"
  set_status "$item" "$option"
  echo "#$issue → $name"
done
