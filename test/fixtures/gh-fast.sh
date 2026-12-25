#!/bin/bash
# Fast paths return the same fixture data without a Node process for each simple host call.
# Both platforms have this Bash, and naming it saves the start of env a thousand times.
set -euo pipefail
folder=${0%/*}
mode=''
case "${1:-}:${2:-}" in
  auth:*) mode=auth ;;
  pr:list) mode=list ;;
  pr:view) mode=view ;;
  pr:checks) mode=checks ;;
  pr:create) if [[ -z ${FAKE_GH_CREATE_FAIL_ONCE:-} ]]; then mode=create; fi ;;
  pr:ready) if [[ ${FAKE_GH_READY:-} != fail ]]; then mode=quiet; fi ;;
  pr:close) mode=quiet ;;
  repo:view) mode=unknown; if [[ -n ${FAKE_GH_REPO:-} ]]; then mode=repo; fi ;;
  pr:comment) if [[ ${FAKE_GH_COMMENT:-} != fail ]]; then mode=quiet; fi ;;
  issue:view) if [[ ${FAKE_GH_ISSUE:-} != fail ]]; then mode=issue; fi ;;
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
if [[ $mode == create ]]; then
  previous=''
  for arg in "$@"; do
    case "$previous" in
      --body-file) file=$arg ;;
      --head) head=$arg ;;
      --base) base=$arg ;;
    esac
    previous=$arg
  done
  # Reading up to a NUL keeps every line break. Without one, read ends with an error at the end.
  IFS= read -r -d '' body < "$file" || true
  body=${body//\\/\\\\}
  body=${body//\"/\\\"}
  body=${body//$'\n'/\\n}
  body=${body//$'\t'/\\t}
  if [[ $body =~ [[:cntrl:]] ]]; then exec "$folder/gh-slow" "$@"; fi
fi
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
  quiet) ;;
  issue)
    if [[ -n ${FAKE_GH_ISSUE:-} ]]; then printf '%s\n' "$FAKE_GH_ISSUE"
    else printf '{"number":%s,"title":"Fixture issue","body":"","labels":[]}\n' "$3"
    fi ;;
  unknown) exit 2 ;;
  repo) printf '{"url":"%s"}\n' "$FAKE_GH_REPO" ;;
  create)
    cp "$file" "$folder/body.md"
    # One Git process answers for both branches.
    commits=$(git rev-parse "$head" "$base")
    url=https://github.com/example/fixture/pull/7
    printf '{"number":7,"state":"OPEN","title":"Fixture pull request","url":"%s","headRefName":"%s","headRefOid":"%s","baseRefName":"%s","baseRefOid":"%s","body":"%s","mergedAt":null,"mergeCommit":null,"reviews":[],"comments":[]}' \
      "$url" "$head" "${commits%%$'\n'*}" "$base" "${commits##*$'\n'}" "$body" > "$folder/pr-record.json"
    printf '%s\n' "$url" ;;
esac
