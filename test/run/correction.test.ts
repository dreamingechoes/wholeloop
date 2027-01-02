// A refused look around costs one corrected turn. Anything else stops the run for the person.

import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { refusedCommand } from '../../adapters/headless.js'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { reportLines } from '../../src/run/command.js'
import { correctable, harmless, strayRead } from '../../src/run/correction.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { watchFixture } from '../factory/watch-fixture.js'
import { fixture, idea } from './headless-fixture.js'

const [firstTask] = QUEUE
const turnsIn = (log: string) =>
  readFileSync(log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line) as { prompt: string; argv: string[]; config: string })

it.each([
  'git status',
  'git status --porcelain; git log --oneline -5',
  'git --no-pager diff main...HEAD -- src && git show HEAD',
  'git -C . status 2>&1',
  'git status 2>/dev/null; wl status',
  'git log --oneline -20; echo ---; git status --short',
  'git log | head -5',
  'git ls-files',
  'git --no-pager -C . ls-files --others --exclude-standard | head -50',
  'git ls-tree -r --name-only HEAD; ls src',
  'git rev-parse HEAD && wl status',
  'git blame -L 1,20 titles.js',
  'git status --short; git check-ignore -v .wholeloop/work/titles/summary.md; wl build finish --help',
  'cat .gitignore 2>/dev/null; which wl; node --version',
  'git grep -nE "trim|TODO" -- src 2>/dev/null',
  'git grep --only-matching -n OLD_NAME',
  'git branch --show-current; git status --short',
  'wl status; git branch --show-current 2>&1',
  'ls -la',
  "ls -la && find . -type f -not -path './.git/*' -not -path './node_modules/*' | head -50",
  'ls -R . -I .wholeloop | head -50',
  'cat titles.js | wc -l',
  'grep -rnE "trim|title" . 2>/dev/null',
  "rg 'a > b; $(x)' src",
  'tree -L 2; pwd',
  'wl policy show; echo ---; wl plan check tidy-titles; echo exit:$?',
  'wl check --for tidy-titles | tail -5',
  'ls -a . .wholeloop; git log --oneline | head -5; git ls-files | head -100; command -v wl',
  'which node npm; type wl 2>/dev/null',
  // An expression of a criterion, tried on a line of text.
  `printf '%s' '[{"id":"b","url":"https://example.com/one"}]' | sed -n 's/.*"id":"\\([^"]*\\)","url":"https:\\/\\/example\\.com\\/one".*/\\1/p'`,
  `printf '%s' '{"id":"abc"}' | grep -o '"id":"[^"]*"' | cut -d '"' -f 4`,
  `printf 'a,b\\n' | tr ',' '\\n' | sort -u | uniq -c`,
  `echo '{"id":1}' | jq -r '.[] | select(.id > 0)'`,
  "awk -F, '{print $2}' list.csv | head -3",
  "awk 'NR==2 {print $1}'",
  "sed -n '1,20p' titles.js",
  "sed -E 's|https?://||g' links.txt",
  // One loop that reads several files.
  'cat guide.md; echo ----; ls -la work/; for f in work/*.md; do echo "== $f"; cat "$f"; done',
  'for f in AGENTS.md titles.js; do echo "=== $f"; cat -n "$f"; done; echo; git diff; git log --oneline -3',
  'for f in work/*; do case "$f" in *guide.md) ;; *) echo "=== $f"; cat "$f";; esac; done',
  'for f in a.js b.js; do if [ -f "$f" ]; then wc -l "$f"; else echo none; fi; done | head -20',
  '[ -f README.md ] && cat README.md',
  '../bin/wl plan check tidy-titles; echo "exit=$?"',
])('lets a turn go on after %s', (command) => {
  expect(harmless(command)).toBe('look')
})

it('corrects a chain of wl calls', () => {
  expect(harmless('wl status; wl rules')).toBeUndefined()
  expect(correctable('wl status; wl rules')).toBe(true)
})

it.each([
  'git push',
  'git',
  'git stash; git status',
  'git status; npm test',
  'wl status; git push',
  'ls; git push',
  'ls && npm test',
  'ls > files.txt',
  'echo done >> notes.md',
  'cat <<EOF',
  'cat $(npm test)',
  'echo "$(npm test)"',
  'echo `npm test`',
  'find . -name "*.tmp" -delete',
  'find . -exec rm {} +',
  'find . -fprint files.txt',
  'tree -o files.txt',
  'rg --pre ./run.sh title',
  'lsof',
  'sed -i s/a/b/ titles.js',
  "sed -i '' 's/a/b/' titles.js",
  "sed 's/a/b/' titles.js -i",
  "sed -n 's/a/b/w out.txt' titles.js",
  "sed 's/a/b/;w out.txt' titles.js",
  "sed 's/a/npm test/e' titles.js",
  "sed '1e npm test' titles.js",
  'sed -f edit.sed titles.js',
  `awk '{print > "out.txt"}' titles.js`,
  `awk 'BEGIN {system("npm test")}'`,
  `awk '{print | "npm test"}'`,
  `awk '{"npm test" | getline line}'`,
  'awk -f edit.awk titles.js',
  'sort -o titles.js titles.js',
  'sort -uo titles.js titles.js',
  'sort --output=titles.js titles.js',
  'sort "-o" titles.js titles.js',
  'sort --comp=./run.sh titles.js',
  'uniq titles.js out.txt',
  'printf x > out.txt',
  'printf x | tee out.txt',
  'printf x | sh',
  'printf x | xargs npm test',
  'printf "$(npm test)"',
  'wl status; git status; npm test',
  'git diff > changes.patch',
  'git diff --output=changes.patch',
  'git log $(npm test)',
  'git show `npm test`',
  'git -c core.pager=less log',
  'git status-all',
  'git ls-files > files.txt',
  'git ls-files | xargs rm',
  'git ls-files; git push',
  'git rev-parse HEAD; npm test',
  'git grep -O title',
  'git grep -nOless title',
  'git grep --open-files-in-pager=./run.sh title',
  'git grep --open title',
  'git branch',
  'git branch tidy-titles',
  'git branch -D tidy-titles',
  'git branch --show-current tidy-titles',
  'git fetch',
  'git stash list',
  'git blame-all',
  'git check-ignore titles.js > ignored.txt',
  'node --version server.js',
  './server.js --version',
  'npm test',
  'wl status',
  'edit README.md',
  'for f in *.js; do rm "$f"; done',
  'for f in *.js; do "$f"; done',
  'for f in *.js; do cat "$f" > "$f.old"; done',
  'for f in -delete; do find . $f; done',
  'for f in "-delete"; do find . $f; done',
  'for f in $(npm test); do echo "$f"; done',
  'for f in a.js; do sh "$f"; done',
  'case a in a) npm test;; esac',
  'if npm test; then echo yes; fi',
  'while true; do echo x; done',
])('stops at %s', (command) => {
  expect(correctable(command)).toBe(false)
  expect(harmless(command)).toBeUndefined()
})

const HEREDOC = `git commit -q -F - <<'EOF'
fix: collapse repeated spaces

It's one space now; "tabs" stay && nothing else, see \`trim\`.

Reviewed-by: Sam <sam@example.com>
EOF`
const SUBSTITUTED = `git commit -m "$(cat <<'EOF'
fix: don't keep repeated spaces

- one \`space\` | git push
EOF
)"`

it.each([
  'git add titles.js titles.test.js',
  'git add -A && git commit -m "fix: collapse spaces"',
  'git -C . commit -am "fix: collapse spaces"',
  `git commit -m 'fix: collapse spaces' -m "Tabs stay; it's && as before <now>" -m "Refs #31"`,
  'git commit -m "fix: \\"one\\" \\`space\\`" && git log --oneline -1',
  // The words of a message are not options.
  'git commit -m "docs: explain --amend and --no-verify -n"',
  "git commit -m \"don't\" && git log --format='%h'",
  'git add . && \\\n  git commit -m "fix: spaces"',
  HEREDOC,
  `git add titles.js && ${HEREDOC}\ngit log --oneline -1 && git status --short`,
  HEREDOC.replace("<<'EOF'", "<<'EOF' && git status"),
  SUBSTITUTED,
  `git add -A && ${SUBSTITUTED} && git status`,
  'wl check --for tidy-titles && git commit -m "fix: spaces"',
])('lets a turn go on after the commit in %s', (command) => {
  expect(harmless(command)).toBe('commit')
  expect(correctable(command)).toBe(true)
})

it.each([
  'git commit --amend --no-edit',
  'git commit --am -m "fix: spaces"',
  'git commit --no-verify -m "fix: spaces"',
  'git commit -nm "fix: spaces"',
  'git commit -an -m "fix: spaces"',
  'git -c core.hooksPath=/dev/null commit -m "fix: spaces"',
  'git add . && git commit -m "fix: spaces" && git push',
  // An apostrophe in the message hides nothing that comes after it.
  "git commit -m \"don't\" && git push && echo 'done'",
  `${HEREDOC}\ngit push`,
  `${SUBSTITUTED}; git reset --hard`,
  'git commit -m "$(git push)"',
  'git commit -m "$(cat notes.md)"',
  'git commit -F - < notes.md',
  HEREDOC.replace("'EOF'", 'EOF'),
  "cat <<'EOF'\nfix: spaces\nEOF",
  "sh <<'EOF'\ngit push\nEOF",
  "git status <<'EOF'\nfix: spaces\nEOF",
  'git add . > added.txt',
  'git reset',
  'git checkout -- titles.js',
  'git stash',
  'git commit-tree HEAD',
  'command rm titles.js',
  'command -v',
  'type wl; git push',
])('stops at %s, which does more than commit', (command) => {
  expect(correctable(command)).toBe(false)
  expect(harmless(command)).toBeUndefined()
})

it('names a commit first when one command asks for a check too', () => {
  expect(harmless('npm test && git commit -am "fix: spaces"', { checks: ['npm test'] })).toBe(
    'commit',
  )
})

const TEXT = "<<'EOF'\nmodule.exports = (a) => a > `b` && $(c)\nEOF"

it.each([
  `cat > titles.js ${TEXT}`,
  `cat >> src/titles.js ${TEXT}`,
  `cat ${TEXT.replace("'EOF'", "'EOF' > ./titles.js")}`,
  `cat > titles.js ${TEXT}\ncat > titles.test.js ${TEXT}\nls -la`,
  'cat > .wholeloop/work/tidy-titles/spec.md <<EOF\n# Tidy titles\nEOF',
])('lets a turn go on after it writes a file of its folder with the shell: %s', (command) => {
  expect(harmless(command)).toBe('edit')
})

it.each([
  `cat > /etc/hosts ${TEXT}`,
  `cat > ../titles.js ${TEXT}`,
  `cat > src/../../titles.js ${TEXT}`,
  `cat > ~/.profile ${TEXT}`,
  `cat > "$HOME/.profile" ${TEXT}`,
  `cat > -x ${TEXT}`,
  'cat > titles.js <<EOF\n$(git push)\nEOF',
  `cat > titles.js ${TEXT} | sh`,
  `cat > titles.js ${TEXT}\nsh titles.js`,
  `cat > titles.js ${TEXT}\nrm titles.js`,
  `cat ${TEXT}`,
  'cat titles.js > other.js',
])('stops at %s, which does more than write a file of its folder', (command) => {
  expect(harmless(command)).toBeUndefined()
})

const projectChecks = ['npm run test', 'npm run lint && npm run types', 'node -e "check(1)"']

it.each([
  'npm run test',
  // The same script under its short name.
  'npm test',
  '  npm test  ',
  'npm test 2>&1 | tail -20',
  'npm test > /dev/null 2>&1; echo $?',
  'npm test >/dev/null && wl status',
  'ls -la; npm test',
  'npm test\nwl check --for tidy-titles',
  'npm run lint && npm run types',
  'git status && npm run lint && npm run types | head -5',
  'node -e "check(1)" | grep passed',
])('lets a turn go on after the project check in %s', (command) => {
  expect(harmless(command, { checks: projectChecks })).toBe('check')
  // Without that check in the project it is any other command.
  expect(harmless(command)).toBeUndefined()
})

it.each([
  'npm test && git push',
  'npm test; rm -rf dist',
  'npm test > results.txt',
  'npm test $(git push)',
  'npm test -- --watch',
  'npm test-all',
  'npm run test:unit',
  'npm run lint',
  'CI=1 npm test',
  'npx npm test',
  'node --test',
  'node server.js & npm test',
  'cd packages && npm test',
  'node -e "check(2)"',
])('stops at %s, which is not a check of the project', (command) => {
  expect(harmless(command, { checks: projectChecks })).toBeUndefined()
})

it.each([
  ['node server.js', 'node server.js'],
  ['node server.js', '  node server.js > /dev/null 2>&1 &'],
  ['node server.js', 'PORT=3117 HOST=127.0.0.1 node server.js'],
  ['node server.js', `NAME="a b" FILE='x y' node server.js`],
  ['node server.js', 'ls; node server.js 2>&1 | head -5'],
  ['node server.js', 'wl check --for tidy-titles && node server.js'],
  ['npm run seed && npm run dev', 'PORT=1 npm run seed && npm run dev'],
])('lets a turn go on after an attempt to start %s with %s', (app, command) => {
  expect(harmless(command, { checks: projectChecks, app })).toBe('app')
  expect(harmless(command, { checks: projectChecks })).toBeUndefined()
})

it.each([
  'node server.js --watch',
  'node server.json',
  'node other.js',
  'node server.js & curl http://localhost:3000/tasks',
  'node server.js & kill $!',
  'node server.js; git push',
  'node server.js > server.log',
  'PORT=$(git push) node server.js',
  'PORT=`git push` node server.js',
  'NAME="$(git push)" node server.js',
  'nohup node server.js',
  'npx node server.js',
])('stops at %s, which does more than start the app', (command) => {
  expect(harmless(command, { checks: projectChecks, app: 'node server.js' })).toBeUndefined()
})

it('names a check first when one command asks for both', () => {
  expect(harmless('npm test; npm start', { checks: ['npm test'], app: 'npm start' })).toBe('check')
})

it('knows the two names of the test script only where they are the same command', () => {
  expect(harmless('pnpm run test', { checks: ['pnpm test'] })).toBe('check')
  expect(harmless('bun test', { checks: ['bun run test'] })).toBeUndefined()
  expect(harmless('npm lint', { checks: ['npm run lint'] })).toBeUndefined()
})

it.each([
  ['/project/.wholeloop/work/tidy/spec.md', true],
  ['/project/titles.js', true],
  ['../../work/tidy/spec.md', true],
  ['../other/titles.js', true],
  ['/project', true],
  ['/project-two/titles.js', true],
  ['/elsewhere/titles.js', true],
  ['../../../../elsewhere', true],
  ['titles.js', false],
  ['/project/.wholeloop/worktrees/tidy/titles.js', false],
  ['.', false],
])('knows whether %s is outside the checkout of the step', (path, stray) => {
  expect(strayRead(path, '/project/.wholeloop/worktrees/tidy')).toBe(stray)
})

const built = [
  'policy',
  'grant',
  '--without-walls',
  '--points',
  'spec',
  '--until',
  'built',
  '--hours',
  '0.1',
]

it('explains a read of the main checkout once in each step, and the step goes on', async () => {
  const f = watchFixture()
  await configureFactory(f, [firstTask])
  await f.scripted(...built)
  Object.assign(f.env, {
    WHOLELOOP_TEST_RUN_MODE: 'compound-once',
    WHOLELOOP_TEST_RUN_DENIED_FILE: `read ${f.project}/.wholeloop/work/<slug>/spec.md`,
  })
  const { report } = await f.watch([f.stop])
  expect(report.items).toEqual([expect.objectContaining({ id: '31', endpoint: 'built' })])
  const { slug, headless } = f.runFor('31')
  const denied = `read .wholeloop/work/${slug}/spec.md`
  expect(headless?.turns).toMatchObject([
    { step: 'plan', refused: true, denied },
    { step: 'plan', corrected: true },
    { step: 'build', refused: true, denied },
    { step: 'build', corrected: true },
  ])
  const turns = turnsIn(f.log)
  for (const { prompt } of turns) {
    expect(prompt).toContain('The repository is checked out in the current directory')
    expect(prompt).not.toMatch(/(?:^|\s)\/(?!\/)\w/m)
  }
  expect(turns[3]?.prompt).toContain(`the spec is at .wholeloop/work/${slug}/spec.md`)
  // The main checkout stays closed to the step.
  expect(turns[1]?.config).toBe(turns[0]?.config)
  expect(turns[3]?.config).toBe(turns[2]?.config)
})

it.each([
  ['compound', 'read <root>/titles.js', 4, 'read outside the checkout 4 times: read titles.js'],
  ['compound', 'edit <root>/titles.js', 1, 'client refused edit titles.js'],
  ['compound', 'read /etc/hosts', 4, 'read outside the checkout 4 times: read '],
  ['compound', 'grep /etc', 4, 'read outside the checkout 4 times: grep '],
  // What is refused inside the checkout is closed on purpose, and another turn would not open it.
  ['compound', 'read .env', 1, 'client refused read .env'],
])(
  'stops a %s turn refused on %s after %i turn(s) of files',
  async (mode, file, count, message) => {
    const f = await fixture()
    await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned', '--hours', '0.01'])
    const { result } = await f.invoke(idea, {
      WHOLELOOP_TEST_RUN_MODE: mode,
      WHOLELOOP_TEST_RUN_DENIED_FILE: file.replace('<root>', f.root),
    })
    expect(result.stop).toMatchObject({
      reason: 'refused',
      message: expect.stringContaining(message),
    })
    expect(turnsIn(f.log)).toHaveLength(count)
  },
)

it('gives a refused inspection one corrected turn with the same permissions', async () => {
  const f = await fixture()
  await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned', '--hours', '0.01'])
  const denied = 'git status; git log'
  const { result } = await f.invoke(idea, {
    WHOLELOOP_TEST_RUN_MODE: 'compound-once',
    WHOLELOOP_TEST_RUN_DENIED: denied,
  })
  // The corrected turn checks its spec and stops where any plan does: at the person's approval.
  expect(result, JSON.stringify(result)).toMatchObject({
    stop: { reason: 'person', step: 'plan' },
    turns: [
      { refused: true, denied, recorded: [], tokens: 4 },
      { corrected: true, recorded: ['plan.checked'] },
    ],
  })
  const report = reportLines(result).join('\n')
  expect(report).toContain(`4 output tokens). The client refused ${denied}.`)
  expect(report).toContain('- plan, corrected: plan.checked')
  const [first, second] = turnsIn(f.log)
  expect(second?.config).toBe(first?.config)
  expect(second?.argv).not.toContain('--session')
  expect(second?.prompt).toContain('only plain wl commands run in this step')
  expect(second?.prompt).toContain(`The spec is at .wholeloop/work/${result.slug}/spec.md`)
})

it.each([
  [
    'compound',
    'wl status; wl rules',
    2,
    'a second command after one correction: wl status; wl rules',
  ],
  ['compound', 'git push', 1, 'client refused git push'],
  ['compound', 'git status; npm test', 1, 'client refused git status; npm test'],
  ['refusal', 'git status', 1, 'outside the recorded headless step'],
])('stops a %s turn refused on %s after %i turn(s)', async (mode, denied, turns, message) => {
  const f = await fixture()
  await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned', '--hours', '0.01'])
  const { result } = await f.invoke(idea, {
    WHOLELOOP_TEST_RUN_MODE: mode,
    WHOLELOOP_TEST_RUN_DENIED: denied,
  })
  expect(result.stop).toMatchObject({
    reason: 'refused',
    message: expect.stringContaining(message),
  })
  expect(turnsIn(f.log)).toHaveLength(turns)
})

const REFUSED = {
  WHOLELOOP_TEST_RUN_MODE: 'compound-once',
  WHOLELOOP_TEST_RUN_DENIED: 'git status',
}

it('repeats a typed answer in the session that asked', async () => {
  const f = await fixture('spec')
  await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned', '--hours', '0.01'])
  const { slug } = (await f.invoke(idea)).result
  const words = 'I approve the spec as written.'
  const answered = await f.invoke(['run', slug, '--reply', words], REFUSED)
  expect(answered, JSON.stringify(answered.result)).toMatchObject({
    code: 0,
    result: { endpoint: 'planned', stop: { reason: 'endpoint' } },
  })
  const [, refused, corrected] = turnsIn(f.log)
  expect(refused?.prompt).toBe(words)
  expect(corrected?.prompt.startsWith(`${words}\n\nFrom wl, not the person: `)).toBe(true)
  expect(corrected?.config).toBe(refused?.config)
  const session = (turn?: { argv: string[] }) => turn?.argv[turn.argv.indexOf('--session') + 1]
  expect(session(corrected)).toBe(session(refused))
  const events = readRun(f.store, findRun(f.store, f.root, slug)?.id ?? '')
  expect(events.filter(({ type }) => type === 'headless.replied')).toHaveLength(1)
  expect(events).toContainEqual(
    expect.objectContaining({ type: 'plan.approved', heard: 'yes', by: 'person' }),
  )
})

it('does not repeat an answer once the refused turn has moved its step', async () => {
  const f = await fixture('spec')
  await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned', '--hours', '0.01'])
  const { slug } = (await f.invoke(idea)).result
  const { result } = await f.invoke(['run', slug, '--reply', 'I approve the spec as written.'], {
    ...REFUSED,
    WHOLELOOP_TEST_RUN_DENIED: 'wl status; wl rules',
    WHOLELOOP_TEST_RUN_BEFORE_DENIAL: JSON.stringify(['plan', 'check', slug]),
  })
  expect(result.stop, JSON.stringify(result)).toMatchObject({
    reason: 'refused',
    message:
      'The client refused wl status; wl rules after the plan changed, so the answer was not repeated.',
  })
  expect(turnsIn(f.log)).toHaveLength(2)
})

it('repeats a recorded answer when the watch resumes the run', async () => {
  const f = watchFixture()
  await configureFactory(f, [{ ...firstTask, body: `fixture question\n${firstTask.body}` }])
  await f.scripted(
    ...['policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'planned'],
  )
  const words = 'Use an ellipsis.'
  const result = await f.watch([
    async () => {
      await f.scripted('answer', f.runFor('31').slug, words)
      Object.assign(f.env, REFUSED)
    },
    f.stop,
  ])
  expect(result.report.items, result.text).toEqual([
    expect.objectContaining({ id: '31', endpoint: 'planned' }),
  ])
  const [, refused, corrected] = turnsIn(f.log)
  expect(refused?.prompt).toBe(words)
  expect(corrected?.prompt.startsWith(`${words}\n\n`)).toBe(true)
  expect(corrected?.config).toBe(refused?.config)
})

it.each([
  'cd src && ls -la',
  'cd ../records/work/tidy-titles && ls -la && for f in *.md *.json; do echo "== $f"; cat "$f"; done 2>/dev/null',
  'cat titles.js; cd test && head -5 titles.test.js | wc -l',
  'W=../records/work/tidy-titles; ls -la "$W"; for f in "$W"/*.md; do echo "== $f"; cat "$f"; done 2>/dev/null | head -150',
  "find .wholeloop -name '*.md' -path '*tidy*' -exec echo {} \\; ; cat titles.js",
  'find . -name "*.js" -exec grep -l trim {} +',
  'for f in CLAUDE.md AGENTS.md; do [ -f "$f" ] && { echo "== $f"; cat "$f"; }; done',
  `git ls-files; for f in $(git ls-files | grep -iE '(agents|style)' ); do echo "== $f"; cat -n "$f"; done`,
])('goes on after a look with more words around it: %s', (command) => {
  expect(harmless(command, { checks: projectChecks })).toBe('look')
})

it.each([
  'cd src',
  'cd src && rm titles.js && ls',
  'cd src; git push; cat titles.js',
  'cd "$(git push)" && ls',
  'cd - && ls',
  'W=rm; $W -rf dist; ls',
  'W=$(git push); ls',
  'W=--output=a.txt; git log $W',
  'W=dist rm titles.js; ls',
  'PATH=./tools; ls',
  'ls && { cat titles.js; rm titles.js; }',
  'for f in $(git ls-files); do rm "$f"; done',
  'for f in $(git push); do cat "$f"; done',
  'for f in $(git ls-files | xargs rm); do cat "$f"; done',
  'for f in $(cat $(git push)); do cat "$f"; done',
  'cat $(git ls-files)',
  'find . -name "*.js" -exec rm {} +',
  'find . -name "*.js" -execdir cat {} +',
  // None of them would be of this checkout.
  'cd packages && cat titles.js && npm test',
  'cd packages && git status && git commit -m "fix: spaces"',
  "cd packages && ls && cat > a.js <<'EOF'\nok\nEOF",
])('does not take %s for a look', (command) => {
  expect(harmless(command, { checks: projectChecks })).toBeUndefined()
})

it('corrects a turn that calls wl by its path, and no other program of that folder', () => {
  expect(correctable('../bin/wl plan check tidy-titles')).toBe(true)
  expect(correctable('/opt/tools/wl status; npm publish')).toBe(true)
  expect(correctable('../bin/wl-copy titles.js')).toBe(false)
  expect(correctable('cd /tmp/wl && npm publish')).toBe(false)
  expect(correctable('wl status')).toBe(false)
})

it('tells a turn that called wl by its path how to call it', async () => {
  const f = await fixture()
  await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned', '--hours', '0.01'])
  const { result } = await f.invoke(idea, {
    WHOLELOOP_TEST_RUN_MODE: 'compound-once',
    WHOLELOOP_TEST_RUN_DENIED: '../bin/wl plan check tidy-titles',
  })
  expect(result, JSON.stringify(result)).toMatchObject({
    stop: { reason: 'person', step: 'plan' },
    turns: [{ refused: true }, { corrected: true, recorded: ['plan.checked'] }],
  })
  expect(turnsIn(f.log)[1]?.prompt).toContain('Call it wl, without its folder.')
})

it.each([
  // The end of an expression is not a path, and shortening it would change the expression.
  [`printf 'a  b' | sed -n 's/  */ /p'`, `printf 'a  b' | sed -n 's/  */ /p'`],
  [`sed "s|a| /b|" /project/titles.js`, `sed "s|a| /b|" titles.js`],
  // A real folder is still shortened inside one, so that no record names it.
  [`sed 's| /etc/hosts||' titles.js`, `sed 's| ../etc/hosts||' titles.js`],
  [`cat /project/src/list.js`, 'cat src/list.js'],
  // What the rules know by its name stays as it was.
  ['ls /project/src 2>/dev/null | head', 'ls src 2>/dev/null | head'],
  ['cat a.js > /dev/null; cat /dev/nullish', 'cat a.js > /dev/null; cat ../dev/nullish'],
  ["cat > a.js <<'EOF'\n// One line.\nEOF", "cat > a.js <<'EOF'\n// One line.\nEOF"],
])('shows %s with the paths of the step', (command, shown) => {
  expect(refusedCommand(command, { cwd: '/project', roots: [] })).toBe(shown)
})
