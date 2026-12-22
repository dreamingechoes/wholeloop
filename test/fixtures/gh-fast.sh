#!/usr/bin/env bash
# Fast paths return the same fixture data without a Node process for each simple host read.
set -euo pipefail
folder=${0%/*}
mode=''
case "${1:-}:${2:-}" in
  auth:*) mode=auth ;;
  pr:list) mode=list ;;
  pr:view) mode=view ;;
  pr:checks) mode=checks ;;
  api:*/commits/*/check-runs) if [[ -z ${FAKE_GH_DEPLOYMENT:-} ]]; then mode=runs; fi ;;
  api:*/commits/*/status) if [[ -z ${FAKE_GH_DEPLOYMENT:-} ]]; then mode=statuses; fi ;;
  api:*/deployments*) if [[ -z ${FAKE_GH_PREVIEW:-} ]]; then mode=deployments; fi ;;
  api:*/pulls/*/comments|api:*/pulls/*/reviews|api:*/issues/*/comments) mode=comments ;;
esac
# The JSON log is part of the test evidence. Let the original fixture handle unusual arguments.
if [[ -z $mode ]]; then exec "$folder/gh-slow" "$@"; fi
for arg in "$@"; do
  if [[ $arg =~ [[:cntrl:]] ]]; then exec "$folder/gh-slow" "$@"; fi
done
{
  printf '['
  separator=''
  for arg in "$@"; do
    arg=${arg//\\/\\\\}
    arg=${arg//\"/\\\"}
    printf '%s"%s"' "$separator" "$arg"
    separator=','
  done
  printf ']\n'
} >> "$folder/gh.log"
case "$mode" in
  auth) if [[ ${FAKE_GH_AUTH:-} == fail ]]; then exit 1; fi ;;
  list) printf '%s\n' "${FAKE_GH_EXISTING:-[]}" ;;
  view)
    if [[ -n ${FAKE_GH_VIEW:-} ]]; then printf '%s\n' "$FAKE_GH_VIEW"
    elif [[ -f $folder/pr-record.json ]]; then cat "$folder/pr-record.json"
    else printf '%s\n' '{"state":"OPEN","title":"x","url":"https://github.com/example/fixture/pull/7","mergedAt":null,"mergeCommit":null}'
    fi ;;
  checks) printf '%s\n' '[]' ;;
  runs) printf '%s\n' '[{"check_runs":[]}]' ;;
  statuses) printf '%s\n' '[{"statuses":[]}]' ;;
  deployments) printf '%s\n' '[[]]' ;;
  comments) printf '%s\n' '[[]]' ;;
esac
