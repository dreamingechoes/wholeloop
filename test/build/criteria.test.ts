// Each acceptance criterion is verified after the checks of an attempt and recorded (#38), on real
// repositories with node's own test runner.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { specPath } from '../../src/plan/workspace.js'
import { findRun } from '../../src/state/runs.js'
import { titleTests } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { repeatFixture, run as sh, tempDir, tempRepo } from '../helpers/temp.js'

const SLUG = 'collapse-title-spaces'
const COLLAPSE = "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"
const FIXED = "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n"
const MESSAGE = 'fix(titles): collapse repeated spaces'

const spec = (criteria: string[]) => `---
slug: ${SLUG}
type: fix
status: draft
---
# Collapse repeated spaces in titles

## Goal
Titles never contain repeated spaces.

## Acceptance criteria
${criteria.map((criterion) => `- [ ] ${criterion}`).join('\n')}

## Checks
npm test
`

/** A build of the given criteria, with the fix and its test in place, ready for an attempt. */
async function prepareBuild(criteria: string[], files: Record<string, string> = {}) {
  const repo = tempRepo({
    '.wholeloop/config.json': JSON.stringify({
      worktrees: 'off',
      checks: [{ name: 'test', command: 'node titles.test.js' }],
    }),
    'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node --test' } }),
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'titles.test.js': titleTests(),
    'README.md': '# Titles\n',
    '.gitignore': 'data.json\n',
    ...files,
  })
  const store = tempDir()
  const io = () => memoryIo(repo, { ...process.env, WHOLELOOP_HOME: store })
  await run(['plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces in titles'], io())
  writeFileSync(specPath(repo, SLUG), spec(criteria))
  expect(await run(['plan', 'approve', SLUG], io())).toBe(0)
  expect(await run(['build', 'start', SLUG], io())).toBe(0)
  writeFileSync(join(repo, 'titles.test.js'), titleTests(COLLAPSE))
  writeFileSync(join(repo, 'titles.js'), FIXED)
  const state = () => findRun(store, repo, SLUG)
  const check = async (...extra: string[]) => {
    const out = io()
    const code = await run(['check', '--for', SLUG, ...extra], out)
    return { code, text: out.stdout.join('\n') }
  }
  return { repo, store, io, state, check }
}

const reuseBuild = (criteria: string[], files: Record<string, string>) =>
  repeatFixture(
    () => prepareBuild(criteria, files),
    ({ repo, store }) => [repo, store],
  )
const builds = new Map<string, ReturnType<typeof reuseBuild>>()
function build(criteria: string[], files: Record<string, string> = {}) {
  const key = JSON.stringify([criteria, files])
  const existing = builds.get(key) ?? reuseBuild(criteria, files)
  builds.set(key, existing)
  return existing()
}

describe('verifying each criterion', () => {
  it('records a test, a command and the person, and the pull request ticks what wl verified', async () => {
    const { io, state, check } = await build([
      "'a  b' becomes 'a b' — checked by test \"collapses spaces\"",
      'Data stays out of git — checked by command "git check-ignore -q data.json"',
      'It reads well — checked by the person on the dashboard',
    ])
    const { code, text } = await check()
    expect(code).toBe(0)
    expect(text).toMatch(
      /Criteria:\n {2}✓ 'a {2}b' becomes 'a b': test "collapses spaces" passed in test; test "collapses spaces" fails without the change, passes with it\n {2}✓ Data stays out of git: command "git check-ignore -q data.json" exited 0 in \d+\.\ds\n {2}◦ It reads well: for the person, on the dashboard\nAttempt 1 of 3\.$/,
    )
    expect(state()?.lastCheck?.criteria?.map((criterion) => criterion.status)).toEqual([
      'passed',
      'passed',
      'person',
    ])
    const finish = io()
    expect(await run(['build', 'finish', SLUG], finish)).toBe(0)
    expect(finish.stdout.join('\n')).toContain(
      'Criteria:\n  ✓ \'a  b\' becomes \'a b\': test "collapses spaces" passed in test; test "collapses spaces" fails without the change, passes with it\n',
    )
  })

  it('fails an attempt whose checks pass when a criterion fails, and refuses to commit it', async () => {
    const { repo, io, state, check } = await build([
      "'a  b' becomes 'a b' — checked by test \"collapses spaces\"",
      'The README stays unchanged — checked by command "git diff --quiet main -- README.md"',
    ])
    writeFileSync(join(repo, 'README.md'), '# Titles, now tidy\n')
    const { code, text } = await check()
    expect(code).toBe(1)
    expect(text).toContain('PASS (1 checks')
    expect(text).toContain(
      '  ✗ The README stays unchanged: command "git diff --quiet main -- README.md" exited 1',
    )
    expect(text.endsWith('Attempt 1 of 3 failed: a criterion failed.')).toBe(true)
    expect(state()?.lastCheck?.passed).toBe(false)
    expect(state()?.history.at(-1)?.failing).toEqual(['criterion 2'])
    const out = io()
    expect(await run(['build', 'commit', SLUG, '--message', MESSAGE], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      `The checks for ${SLUG} passed, but a criterion did not: The README stays unchanged.\nNext: fix the cause, then run wl check --for ${SLUG}`,
    )
  })

  it.each([
    ['a test that failed', "test('collapses spaces', () => assert.equal(1, 2))", 'failed in test'],
    [
      'a test that was skipped',
      "test('collapses spaces', { skip: true }, () => {})",
      'was skipped in test',
    ],
    [
      'a test that is missing',
      "test('something else', () => {})",
      'no test named "collapses spaces" ran',
    ],
  ])('fails the criterion of %s', async (_name, testCase, evidence) => {
    const { repo, state, check } = await build([
      "'a  b' becomes 'a b' — checked by test \"collapses spaces\"",
    ])
    writeFileSync(join(repo, 'titles.test.js'), titleTests(testCase))
    expect((await check()).code).toBe(1)
    const [criterion] = state()?.lastCheck?.criteria ?? []
    expect(criterion?.status).toBe('failed')
    expect(criterion?.evidence).toContain(evidence)
  })

  it('stops a command that hangs, and records it as failed', async () => {
    const { state, check } = await build([
      "'a  b' becomes 'a b' — checked by test \"collapses spaces\"",
      'It answers — checked by command "sleep 30"',
    ])
    expect((await check('--timeout', '1')).code).toBe(1)
    expect(state()?.lastCheck?.criteria?.[1]).toEqual({
      text: 'It answers',
      status: 'failed',
      evidence: 'command "sleep 30" timed out after 1s',
    })
  }, 20_000)

  it('runs a script from the spec folder, which never reaches the commit', async () => {
    const script = `.wholeloop/work/${SLUG}/verify.js`
    const { repo, io, check } = await build([
      "'a  b' becomes 'a b' — checked by test \"collapses spaces\"",
      `Every title is clean — checked by command "node ${script}"`,
    ])
    writeFileSync(
      join(repo, script),
      "const title = require('../../../titles.js')\nprocess.exit(title('x   y') === 'x y' ? 0 : 1)\n",
    )
    expect((await check()).code).toBe(0)
    expect(await run(['build', 'commit', SLUG, '--message', MESSAGE], io())).toBe(0)
    expect(sh(repo, 'git', ['show', '--name-only', '--format=', 'HEAD'])).toBe(
      'titles.js\ntitles.test.js',
    )
  })

  it('leaves a test criterion unverified when the checks do not name their tests', async () => {
    const { repo, state, check } = await build(
      ["'a  b' becomes 'a b' — checked by test \"collapses spaces\""],
      {
        '.wholeloop/config.json': JSON.stringify({ worktrees: 'off' }),
        'package.json': JSON.stringify({
          name: 'fixture',
          scripts: { test: 'node --test --test-reporter=dot' },
        }),
      },
    )
    expect(readFileSync(join(repo, 'package.json'), 'utf8')).toContain('dot')
    expect((await check()).code).toBe(1)
    const [criterion] = state()?.lastCheck?.criteria ?? []
    expect(criterion?.status).toBe('unverified')
    expect(criterion?.evidence).toContain('a check with a verbose reporter would')
  })

  it('runs a command once per attempt however many criteria name it', async () => {
    const counter = join(tempDir(), 'runs.txt')
    const count = `node -e "require('fs').appendFileSync('${counter}', 'x')"`
    const { state, check } = await build([
      "'a  b' becomes 'a b' — checked by test \"collapses spaces\"",
      `The list shows it — checked by command \`${count}\``,
      `The page shows it — checked by command \`${count}\``,
    ])
    expect((await check()).code).toBe(0)
    expect(readFileSync(counter, 'utf8')).toBe('x')
    expect(state()?.lastCheck?.criteria?.[2]).toEqual({
      text: 'The page shows it',
      status: 'passed',
      evidence: `command \`${count}\`: same result as criterion 2`,
    })
  })

  it('reuses the result of a check instead of running its command again', async () => {
    const { state, check } = await build([
      "'a  b' becomes 'a b' — checked by test \"collapses spaces\"",
      'Nothing else breaks — checked by command "node titles.test.js"',
    ])
    expect((await check()).code).toBe(0)
    expect(state()?.lastCheck?.criteria?.[1]?.evidence).toBe(
      'command "node titles.test.js" is the check test, which passed in this attempt',
    )
  })

  it('does not run commands when the checks already failed', async () => {
    const { repo, state, check } = await build([
      "'a  b' becomes 'a b' — checked by test \"collapses spaces\"",
      'It answers — checked by command "sleep 30"',
    ])
    writeFileSync(join(repo, 'titles.js'), 'module.exports = (value) => value\n')
    expect((await check()).code).toBe(1)
    expect(state()?.lastCheck?.criteria?.[1]).toMatchObject({
      status: 'not run',
      evidence: 'the checks failed first',
    })
  })
})
