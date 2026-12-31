#!/bin/bash
# Stops a release unless the repository's "release" environment needs an approval. The release job in
# release.yml uses that environment, but GitHub creates a missing one by itself, without any rules, and
# then the job would publish without asking. Needs GH_TOKEN with "actions: read".
set -euo pipefail

rules=$(gh api "repos/$GITHUB_REPOSITORY/environments/release" --jq '[.protection_rules[].type] | join(" ")')
echo "The release environment's rules: $rules"
if [[ " $rules " != *" required_reviewers "* ]]; then
  echo "::error::The release environment has no required reviewer, so nothing is published (see CLAUDE.md, Releases)"
  exit 1
fi
