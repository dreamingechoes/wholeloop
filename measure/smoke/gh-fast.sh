#!/bin/bash
# These fixture queries have constant answers until host feedback is configured.
set -euo pipefail
folder=${0%/*}
case "${1:-}:${2:-}" in
  auth:*) exit 0 ;;
  api:*/collaborators/maintainer/permission) printf '%s\n' '{"permission":"write"}'; exit 0 ;;
  repo:view) printf '%s\n' '{"url":"https://github.com/example/fixture"}'; exit 0 ;;
esac
# Every pass of a factory reads the queue. When all of it has the only label asked for, the answer is
# the file as it is. A queue with other labels is left to the full fixture.
if [[ ${1:-}:${2:-} == issue:list && -z ${WL_SMOKE_TASK_SIGNAL:-} && -f ${WL_SMOKE_TASKS:-} ]]; then
  queue=$(<"$WL_SMOKE_TASKS")
  others=${queue//'"labels":["wl-autonomous"]'/}
  if [[ $* == *'--label wl-autonomous'* && $others != *'"labels"'* && $queue != *'"author"'* ]]; then
    # Without another author, a task is of somebody who can write.
    labels='"labels":[' author='"author":{"login":"maintainer"},"labels":['
    printf '%s\n' "${queue//"$labels"/$author}"; exit 0
  fi
fi
# Without any pull request there is none to list.
if [[ ${1:-}:${2:-} == pr:list && ! -f ${WL_SMOKE_PR:-} && ! -d ${WL_SMOKE_PR:-}.items ]]; then
  printf '%s\n' '[]'; exit 0
fi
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
    pr:view)
      record=''
      request=${3:-}
      if [[ -z ${WL_SMOKE_TASKS:-} ]]; then record=${WL_SMOKE_PR:-}
      else
        if [[ $request == https://github.com/example/fixture/pull/* ]]; then request=${request##*/}; fi
        if [[ $request =~ ^[0-9]+$ ]]; then record=${WL_SMOKE_PR:-}.items/$request.json; fi
      fi
      # A request named by its branch, or one that does not exist, is left to the full fixture.
      if [[ -n $record && -f $record ]]; then
        content=$(<"$record")
        printf '%s,"comments":[],"reviews":[],"reviewDecision":null}\n' "${content%\}}"; exit 0
      fi ;;
    api:*/pulls/*/comments|api:*/pulls/*/reviews|api:*/issues/*/comments) printf '%s\n' '[[]]'; exit 0 ;;
    api:*/deployments*)
      if [[ -z ${WL_SMOKE_PREVIEW:-} ]]; then printf '%s\n' '[[]]'; exit 0; fi ;;
    api:*/commits/*/check-runs|api:*/commits/*/status)
      printf '%s\n' '[{"statuses":[],"check_runs":[]}]'; exit 0 ;;
  esac
fi
# A test run has one process for the rest. A comment comes through the input, and a signal waits, so
# those two have a process of their own.
port='__PORT__'
if [[ $port == __* || ${1:-}:${2:-} == issue:comment || -n ${WL_SMOKE_TASK_SIGNAL:-} ]] ||
  ! { exec 3<>"/dev/tcp/127.0.0.1/$port"; } 2>/dev/null; then
  exec "$folder/gh-slow" "$@"
fi
{
  printf '%s\x1f' "$PWD" "${WL_SMOKE_PR:-}" "${WL_SMOKE_TASKS:-}" "${WL_SMOKE_FEEDBACK:-}" "${WL_SMOKE_PREVIEW:-}" "$@"
  printf '\x1e'
} >&3
read -r code stream <&3
if [[ $stream == err ]]; then exec 1>&2; fi
if [[ $code == 0 ]]; then exec cat <&3; fi
cat <&3
exit "$code"
