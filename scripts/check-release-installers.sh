#!/usr/bin/env bash
set -euo pipefail

# Gives TAG the latest mark once its release holds every file the landing page
# and the updater download, and opens an issue when one is missing. Reads TAG,
# GH_TOKEN, GH_REPO, and GITHUB_RUN_ID, the run whose failed jobs a rerun repeats.

REQUIRED=(
  Frameboard-win-x64.exe
  Frameboard-mac-arm64.dmg
  Frameboard-mac-x64.dmg
  Frameboard-linux-x86_64.AppImage
  Frameboard-linux-amd64.deb
  latest.yml
  latest-linux.yml
)
TITLE="Frameboard $TAG is missing installers"

is_newer() {
  [ "$1" != "$2" ] && [ "$(printf '%s\n' "$1" "$2" | sort -V | tail -n 1)" = "$1" ]
}

# Lists issues rather than searching, since the search index lags a new issue.
# A refused list has to return itself, as bash drops set -e in a substitution.
open_issue() {
  local issues
  issues=$(gh issue list --state open --limit 1000 --json number,title --jq '.[] | "\(.number)\t\(.title)"') || return 1
  awk -F '\t' -v title="$TITLE" '$2 == title && !seen++ { print $1 }' <<<"$issues"
}

# An upload that broke off stays listed as "starter" and answers no download.
if ! assets=$(gh release view "$TAG" --json assets --jq '.assets[] | "\(.state) \(.name)"'); then
  echo "::error::Could not read the $TAG release, so whether its installers are attached is unknown."
  exit 1
fi

missing=''
for name in "${REQUIRED[@]}"; do
  if ! grep -qxF "uploaded $name" <<<"$assets"; then
    missing+="- \`$name\`"$'\n'
  fi
done

if [ -n "$missing" ]; then
  printf '::error::%s is missing installers, so it does not take the latest mark.\n%s' "$TAG" "$missing"
  body="The $TAG release is missing these files:

$missing
The release marked latest stays as it was until they are attached. Rerun the failed jobs to build and attach them:

\`\`\`bash
gh run rerun $GITHUB_RUN_ID --failed
\`\`\`"
  issue=$(open_issue)
  if [ -n "$issue" ]; then
    gh issue comment "$issue" --body "$body"
  else
    gh issue create --title "$TITLE" --body "$body" --label bug --label desktop
  fi
  exit 1
fi

if ! latest=$(gh release view --json tagName --jq .tagName); then
  echo "::error::Could not read the latest release, so $TAG was not marked as the latest."
  exit 1
fi
if is_newer "$TAG" "$latest"; then
  gh release edit "$TAG" --latest
  echo "$TAG holds every installer and is now the latest release."
else
  echo "$TAG holds every installer, and $latest stays the latest release."
fi

issue=$(open_issue)
if [ -n "$issue" ]; then
  gh issue close "$issue" --comment "$TAG now holds every installer."
fi
