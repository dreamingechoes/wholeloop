// A script in the command is known by its shape, in any language. What does more than run it is not.
import { expect, it } from 'vitest'
import { correctable, harmless } from '../../src/run/correction.js'

const none = { checks: [] }
const PYTHON = `python3 -c "import json; print(json.load(open('titles.json')))"`

it.each([
  PYTHON,
  "python3 -c 'print(1)' 2>&1 | head -20",
  "python - <<'EOF'\nimport json\nprint(json.load(open('titles.json')))\nEOF",
  "python3 <<'PY' | tail -5\nprint('a; b > c')\nPY",
  `node -e 'const titles = require("./titles.js"); console.log(titles("a  b"))'`,
  `node --input-type=module --eval "import('./titles.js').then(console.log)"`,
  `node -p "require('./package.json').version"`,
  `deno eval 'console.log(Deno.cwd())'`,
  `ruby -e 'puts File.read("titles.rb")'`,
  `ruby -rjson -e 'puts JSON.parse(File.read("a.json"))'`,
  `perl -ne 'print if /title/' titles.pl`,
  `php -r 'echo strlen("a b");'`,
  `lua -e 'print(#"a b")'`,
  `elixir -e 'IO.puts(String.trim(" a "))'`,
  `Rscript -e 'print(nchar("a b"))'`,
  `pwsh -Command 'Get-Content titles.txt | Measure-Object'`,
  `bash -lc 'for file in *.js; do echo "$file"; done'`,
  `uv run python -c 'import titles; print(titles.trim(" a"))'`,
  `/usr/bin/env python3 -c 'print(1 + 1)'`,
  `TZ=UTC python3 -c 'import time; print(time.tzname)'`,
  `awk '{ if (length($0) > 80) print FILENAME ": " $0 }' titles.js`,
  `awk -F ',' 'BEGIN { x = 1 } { print $x; next }' list.csv`,
  `sed -n '/start/,/end/{ s/a/b/; p; }' titles.js`,
  `${PYTHON} && wl status; ls -la`,
  `cd src && ${PYTHON}`,
])('is a script when nobody is there: %s', (command) => {
  expect(harmless(command, none, true)).toBe('script')
  // With a person there it stops, as before.
  expect(harmless(command)).toBeUndefined()
})

it.each([
  `python3 -c "import os; os.system('git push')"`,
  "python3 - <<'EOF'\nimport os\nos.system('git push')\nEOF",
  `git -c 'alias.x=!echo a b' x`,
  `${PYTHON} && git push`,
  `${PYTHON}; npm install`,
  `git push; ${PYTHON}`,
  `${PYTHON} > titles.txt`,
  `python3 -c 'print(1)' >> titles.txt`,
  // The shell runs these before the script.
  'python3 -c "print($(npm test))"',
  'python3 -c "print(`npm test`)"',
  'python3 <<EOF\nprint("$(npm test)")\nEOF',
  `sudo python3 -c 'print(1)'`,
  `ssh host python3 -c 'print(1)'`,
  `perl -pi -e 's/a b/c/' titles.js`,
  `sed -i 's/a b/c d/; p' titles.js`,
  `sed -i '' 's/a b/c d/; p' titles.js`,
  `sed --in-place 's/a b/c d/; p' titles.js`,
  `ruby -i -pe '$_.upcase! (x)' titles.rb`,
  `rm -r 'old (copy)'`,
  `find . -name 'a b' -delete`,
  `ls | xargs sh -c 'rm (a)'`,
  "cat > titles.js <<'EOF'\nexport const a = 1;\nEOF",
  "cat <<'EOF'\na b\nEOF",
  "tee titles.js <<'EOF'\nexport const a = 1;\nEOF",
  'python3 check.py',
  './check.sh',
  'npm install',
  `curl -X POST -d 'a b' https://example.com`,
  'python3 -c "print(1)',
  'cd src',
  'cd src; npm test',
])('still stops for the person at %s', (command) => {
  expect(harmless(command, none, true)).toBeUndefined()
  expect(correctable(command)).toBe(false)
})

it('names the check or the commit first when a command asks for them too', () => {
  const check = 'node -e "check(1)"'
  expect(harmless(check, { checks: [check] }, true)).toBe('check')
  expect(harmless(`${PYTHON} && ${check}`, { checks: [check] }, true)).toBe('check')
  expect(harmless(`${PYTHON} && git commit -m "fix: a b"`, none, true)).toBe('commit')
})

it('reads a long command that is no script without delay', () => {
  const long = `run ${'a '.repeat(20_000)}-c`
  const started = Date.now()
  expect(harmless(long, none, true)).toBeUndefined()
  expect(harmless(`python3 -c "${'a b '.repeat(20_000)}`, none, true)).toBeUndefined()
  expect(harmless(`awk ${"-F ',' ".repeat(2000)}`, none, true)).toBeUndefined()
  expect(Date.now() - started).toBeLessThan(15_000)
})
