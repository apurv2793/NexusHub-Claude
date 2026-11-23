#!/usr/bin/env bash
# Merge a PR only when every CI check passed (S-8, 23 Nov). GitHub's plan here can't enforce "green before merge",
# so this is the one way NexusHub PRs are merged. Merging still needs the owner's word in chat.
#   bash scripts/merge.sh <PR number>
set -euo pipefail
pr=${1:?usage: scripts/merge.sh <PR number>}
repo=apurv2793/NexusHub-Claude
bad=$(gh pr view "$pr" -R "$repo" --json statusCheckRollup -q '[.statusCheckRollup[] | select((.conclusion // .state) != "SUCCESS")] | length')
total=$(gh pr view "$pr" -R "$repo" --json statusCheckRollup -q '.statusCheckRollup | length')
[ "$total" -gt 0 ] || { echo "PR $pr has no CI checks yet — not merged"; exit 1; }
[ "$bad" = 0 ] || { echo "PR $pr: $bad of $total checks are not green — not merged"; gh pr checks "$pr" -R "$repo" || true; exit 1; }
gh pr merge "$pr" -R "$repo" --merge
