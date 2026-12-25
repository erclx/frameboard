#!/usr/bin/env bash
# A fake gh that keeps one repository's releases and issues as files under
# GH_STUB: assets, latest, issues, and a body and a labels file per issue.
# A read whose file is missing fails, as gh does on a release it cannot reach.
set -euo pipefail

flag() {
  local wanted=$1
  shift
  while [ $# -gt 1 ]; do
    if [ "$1" = "$wanted" ]; then
      printf '%s\n' "$2"
    fi
    shift
  done
}

case "$1 $2" in
'release view')
  if [ "$3" = "$TAG" ]; then
    cat "$GH_STUB/assets"
  else
    cat "$GH_STUB/latest"
  fi
  ;;
'release edit')
  [ "$4" = --latest ]
  printf '%s\n' "$3" >"$GH_STUB/latest"
  ;;
'issue list')
  cat "$GH_STUB/issues"
  ;;
'issue create')
  touch "$GH_STUB/issues"
  number=$(($(wc -l <"$GH_STUB/issues") + 1))
  printf '%s\t%s\n' "$number" "$(flag --title "$@")" >>"$GH_STUB/issues"
  flag --body "$@" >"$GH_STUB/body-$number"
  flag --label "$@" >"$GH_STUB/labels-$number"
  ;;
'issue comment')
  flag --body "$@" >>"$GH_STUB/comments-$3"
  ;;
'issue close')
  grep -v "^$3	" "$GH_STUB/issues" >"$GH_STUB/open" || true
  mv "$GH_STUB/open" "$GH_STUB/issues"
  ;;
*)
  echo "gh-release-stub: unexpected call '$*'" >&2
  exit 2
  ;;
esac
