#!/bin/bash
# Signing in and reading the project are half of the calls to plan-host.mjs, and their answers are
# constant. Answered here, they do not start Node. Everything else goes to the script itself.
set -euo pipefail
folder=${0%/*}
name=${0##*/}
case "$name:$*" in
  *:auth\ status*) answer='' ;;
  gh:repo\ view*) answer="{\"url\":\"https://github.com/example/fixture\",\"visibility\":\"${PLAN_HOST_VISIBILITY:-PRIVATE}\"}" ;;
  *) exec "$folder/$name-slow" "$@" ;;
esac
# The log of calls is evidence, so anything that needs escaping is left to the script.
list=''
for arg in "$@"; do
  if [[ ! $arg =~ ^[A-Za-z0-9,./_-]+$ ]]; then exec "$folder/$name-slow" "$@"; fi
  list+="${list:+,}\"$arg\""
done
printf '{"args":[%s],"input":null}\n' "$list" >> "$folder/calls"
if [[ $1 == auth && ${PLAN_HOST_AUTH:-} == fail ]]; then exit 1; fi
if [[ -n $answer ]]; then printf '%s\n' "$answer"; fi
