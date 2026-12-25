#!/bin/bash
# Stands before Node on the PATH of the fixtures. Hundreds of cases check the same two small files.
# Node really runs each pair once, and after that its own output and exit code come back. Any other
# call, and any file that could see more than the other one, goes straight to Node.
set -uo pipefail
real='__NODE__'
seen=${WHOLELOOP_TEST_REPO_SEEDS:-}
if [[ $# -ne 1 || $1 != titles.test.js || -z $seen || -n ${NODE_OPTIONS:-} ]] ||
  [[ ! -f titles.js || ! -f titles.test.js ]]; then
  exec "$real" "$@"
fi
code=$(<titles.js)$(<titles.test.js)
for known in "require('node:test')" "require('node:assert/strict')" "require('./titles.js')"; do
  code=${code//"$known"/}
done
beyond='require|import|process|global|Date|Math|setTimeout|eval|__'
# A package can also change how Node reads the two files.
module='"type"'
if [[ $code =~ $beyond || (-f package.json && $(<package.json) =~ $module) ]]; then
  exec "$real" "$@"
fi

# What the check sets in the environment decides the colours, so it is part of the name.
sums=$(cksum titles.js titles.test.js)
kept="$seen/node-once/${sums//[^0-9]/-}${CI:+-ci}${NO_COLOR:+-plain}-${FORCE_COLOR:-}"
if [[ ! -f $kept/code ]]; then
  made=$(mktemp -d "$seen/pending-XXXXXX")
  "$real" "$@" >"$made/out" 2>"$made/err"
  code=$?
  # A failure names the files with their folder, which is another one in the next case.
  if [[ $(<"$made/out")$(<"$made/err") == *"${PWD##*/}"* ]]; then
    cat "$made/out"
    cat "$made/err" >&2
    rm -rf "$made"
    exit "$code"
  fi
  # The code comes last, because it says that the rest is there. Another worker writes the same.
  printf '%s' "$code" >"$made/code"
  mkdir -p "$kept"
  for part in out err code; do mv -f "$made/$part" "$kept/$part"; done
  rm -rf "$made"
fi
if [[ -s $kept/out ]]; then printf '%s\n' "$(<"$kept/out")"; fi
if [[ -s $kept/err ]]; then printf '%s\n' "$(<"$kept/err")" >&2; fi
exit "$(<"$kept/code")"
