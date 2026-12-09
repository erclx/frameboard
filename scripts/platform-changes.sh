#!/usr/bin/env bash
# Usage: bash scripts/platform-changes.sh, with EVENT, REPO, PR, BEFORE, SHA,
# and GH_TOKEN in the environment. Prints code=false when every path the
# pull request or push changed ends in .md, and code=true otherwise.
set -euo pipefail

files=''
case "${EVENT:-}" in
  pull_request)
    files=$(gh api --paginate "repos/$REPO/pulls/$PR/files" --jq '.[].filename') || files=''
    ;;
  push)
    files=$(gh api "repos/$REPO/compare/$BEFORE...$SHA" --jq '.files[].filename') || files=''
    ;;
esac

# A list that cannot be read, or a manual run, reads as code.
if [ -n "$files" ] && ! printf '%s\n' "$files" | grep -qv '\.md$'; then
  code=false
else
  code=true
fi

printf 'Changed paths:\n%s\n' "${files:-(none read)}" >&2
echo "code=$code"
