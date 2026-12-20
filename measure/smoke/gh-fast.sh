#!/usr/bin/env bash
# These fixture queries have constant answers until host feedback is configured.
set -euo pipefail
folder=${0%/*}
case "${1:-}:${2:-}" in
  auth:*) exit 0 ;;
  repo:view) printf '%s\n' '{"url":"https://github.com/example/fixture"}'; exit 0 ;;
esac
if [[ -z ${WL_SMOKE_FEEDBACK:-} || ! -f $WL_SMOKE_FEEDBACK ]]; then
  case "${1:-}:${2:-}" in
    pr:checks)
      # A missing pull request is an error, even when it has no configured checks.
      if [[ -z ${WL_SMOKE_TASKS:-} && -f ${WL_SMOKE_PR:-} ]]; then
        printf '%s\n' '[]'; exit 0
      fi
      request=${3:-}
      if [[ $request == https://github.com/example/fixture/pull/* ]]; then request=${request##*/}; fi
      if [[ -n ${WL_SMOKE_TASKS:-} && $request =~ ^[0-9]+$ && -f ${WL_SMOKE_PR:-}.items/$request.json ]]; then
        printf '%s\n' '[]'; exit 0
      fi ;;
    api:*/pulls/*/comments|api:*/pulls/*/reviews|api:*/issues/*/comments) printf '%s\n' '[[]]'; exit 0 ;;
  esac
fi
exec "$folder/gh-slow" "$@"
