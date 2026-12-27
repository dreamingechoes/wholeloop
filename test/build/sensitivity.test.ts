// The normal build flow must record what a real test does with and without the production change.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { workingTree } from '../../src/build/tree.js'
import { run } from '../../src/cli/run.js'
import { gitWorktrees } from '../../src/shared/git.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { fakeGh, SLUG, SPEC, titleTests } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { run as git, tempDir, tempRepo } from '../helpers/temp.js'

const original = 'module.exports = (value) => value.trim()\n'
const fixed = "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n"
const sensitive = "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"
const insensitive = "test('collapses spaces', () => assert.equal(title(' a '), 'a'))"
const runner = `const fs = require('node:fs')
const { execFileSync, spawnSync } = require('node:child_process')
const source = fs.readFileSync('titles.js', 'utf8')
const tests = fs.readFileSync('titles.test.js', 'utf8')
fs.appendFileSync(process.env.WHOLELOOP_TEST_TRIAL_LOG, JSON.stringify({cwd: process.cwd(), source, tests, head: execFileSync('git', ['rev-parse', 'HEAD'], {encoding:'utf8'}).trim()}) + '\\n')
const trial = !source.includes('.replace') && tests.includes('collapses spaces')
const onBase = process.cwd().includes('wl-sensitivity-')
if (onBase && process.env.WHOLELOOP_TEST_TRIAL_MODE === 'unrelated') { console.log('✖ unrelated failure'); process.exit(1) }
const quiet = trial && process.env.WHOLELOOP_TEST_TRIAL_MODE?.startsWith('quiet')
const result = spawnSync(process.execPath, ['titles.test.js'], {stdio: quiet ? 'ignore' : 'inherit'})
process.exitCode = process.env.WHOLELOOP_TEST_TRIAL_MODE === 'quiet pass' && trial ? 0 : result.status ?? 1
`

async function build({
  mode = 'required',
  type = 'fix',
  test = sensitive,
  trialMode,
  guards = false,
  guardOnly = false,
}: {
  mode?: string
  type?: string
  test?: string
  trialMode?: string
  guards?: boolean
  guardOnly?: boolean
} = {}) {
  const guard = "test('keeps single spaces', () => assert.equal(title('a b'), 'a b'))"
  const baseTests = titleTests(...(guards ? [guard] : []))
  const buildTests = guards ? titleTests(guard, test) : titleTests(test)
  const root = tempRepo({
    '.wholeloop/config.json': JSON.stringify({
      approvals: 'spec',
      'test-sensitivity': mode,
      checks: [{ name: 'test', command: 'node runner.cjs' }],
    }),
    '.github/pull_request_template.md': '## Why\n\n## Verification\n',
    'titles.js': original,
    'titles.test.js': baseTests,
    'runner.cjs': runner,
  })
  const store = tempDir()
  const origin = tempDir()
  git(origin, 'git', ['init', '--quiet', '--bare', '--initial-branch=main'])
  git(root, 'git', ['remote', 'add', 'origin', origin])
  const gh = fakeGh()
  const audit = join(tempDir(), 'trial.jsonl')
  const env = isolatedClientEnv()
  const io = () =>
    memoryIo(root, {
      ...env,
      WHOLELOOP_HOME: store,
      PATH: [gh.bin, env.PATH].join(delimiter),
      WHOLELOOP_TEST_TRIAL_LOG: audit,
      WHOLELOOP_TEST_TRIAL_MODE: trialMode,
    })
  const wl = async (...args: string[]) => {
    const output = io()
    const code = await run(args, output)
    return { code, out: output.stdout.join('\n'), err: output.stderr.join('\n') }
  }
  expect((await wl('plan', 'start', SLUG, '--type', type, 'Tidy titles')).code).toBe(0)
  const guardCriteria =
    '- [ ] Ends stay trimmed — checked by test "trims titles"\n- [ ] Single spaces stay — checked by test "keeps single spaces"'
  const spec = guardOnly
    ? SPEC.replace(/- \[ \] .*checked by test .*\n/, `${guardCriteria}\n`)
    : guards
      ? SPEC.replace('\n## Out of scope', `\n${guardCriteria}\n\n## Out of scope`)
      : SPEC
  writeFileSync(specPath(root, SLUG), spec)
  expect((await wl('plan', 'approve', SLUG)).code).toBe(0)
  const started = await wl('build', 'start', SLUG)
  expect(started.code, started.err).toBe(0)
  const state = () => findRun(store, root, SLUG)
  const work = join(root, state()?.worktree ?? '')
  expect(work).not.toBe(root)
  writeFileSync(join(work, 'titles.js'), fixed)
  if (!guardOnly) writeFileSync(join(work, 'titles.test.js'), buildTests)
  writeFileSync(join(root, 'person.txt'), 'The person is editing here.\n')
  const rootTree = workingTree(root)
  const buildTree = workingTree(work)
  const worktrees = gitWorktrees(root)
  const checked = await wl('check', '--for', SLUG, '--json')
  expect(workingTree(root)).toBe(rootTree)
  expect(workingTree(work)).toBe(buildTree)
  expect(gitWorktrees(root)).toEqual(worktrees)
  const calls = readFileSync(audit, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { cwd: string; source: string; tests: string; head: string })
  const trial = calls.find(({ cwd }) => cwd !== work)
  if (trial) {
    expect(trial.head).toBe(state()?.base)
    expect(trial.source).toBe(original)
    expect(trial.tests).toBe(guardOnly ? baseTests : buildTests)
    expect(existsSync(trial.cwd)).toBe(false)
  }
  const record = readRun(store, state()?.id ?? '')
    .reverse()
    .find(({ type }) => type === 'check.recorded')
  return { root, work, gh, wl, checked, record, state, trial }
}

it('records a sensitive test on the detached base and commits the checked change', async () => {
  const f = await build()
  expect(f.checked.code, f.checked.out).toBe(0)
  expect(f.trial).toBeDefined()
  expect(f.record).toMatchObject({
    attempt: 1,
    passed: true,
    criteria: [
      {
        status: 'passed',
        sensitivity: [
          {
            test: 'collapses spaces',
            check: 'test',
            status: 'sensitive',
            base: 'failed',
            change: 'passed',
          },
        ],
      },
    ],
  })
  expect(
    (await f.wl('build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces')).code,
  ).toBe(0)
  expect(f.state()?.commit).toBeTruthy()
})

it.each(['required', 'reported'])(
  'handles a passing base test with sensitivity %s',
  async (mode) => {
    const f = await build({ mode, test: insensitive })
    expect(f.trial).toBeDefined()
    expect(f.checked.code, f.checked.out).toBe(mode === 'required' ? 1 : 0)
    expect(f.record).toMatchObject({
      attempt: 1,
      passed: mode === 'reported',
      criteria: [
        {
          status: mode === 'reported' ? 'passed' : 'failed',
          evidence:
            'test "collapses spaces" passed in test; test "collapses spaces" passes without the change; exercise what changed',
          sensitivity: [
            { test: 'collapses spaces', status: 'insensitive', base: 'passed', change: 'passed' },
          ],
        },
      ],
    })
    const commit = await f.wl('build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces')
    if (mode === 'required') {
      expect(commit.code).toBe(3)
      expect(f.state()?.commit).toBeFalsy()
    } else {
      expect(commit.code, commit.err).toBe(0)
      const pr = await f.wl('pr', SLUG)
      expect(pr.code, pr.err).toBe(0)
      const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
      expect(body).toContain(
        '- [x] \'a  b\' becomes \'a b\' — test "collapses spaces" passed in test; test "collapses spaces" passes without the change; exercise what changed',
      )
    }
  },
)

it.each([
  { type: 'refactor', mode: 'required', reason: 'the spec type is refactor' },
  { type: 'fix', mode: 'off', reason: 'test-sensitivity is off' },
])(
  'records why a $type trial with $mode sensitivity is skipped',
  async ({ type, mode, reason }) => {
    const f = await build({ type, mode })
    expect(f.checked.code, f.checked.out).toBe(0)
    expect(f.trial).toBeUndefined()
    expect(f.record).toMatchObject({
      criteria: [{ status: 'passed', sensitivity: [{ status: 'not tried', reason }] }],
    })
  },
)

it.each([
  { trialMode: 'quiet pass', reason: 'the base check does not list readable test names' },
  { trialMode: 'unrelated', reason: 'the base check failed for another reason' },
])('does not claim sensitivity when the trial is $trialMode', async ({ trialMode, reason }) => {
  const f = await build({ trialMode })
  expect(f.checked.code, f.checked.out).toBe(1)
  expect(f.trial).toBeDefined()
  expect(f.record).toMatchObject({
    criteria: [{ status: 'unverified', sensitivity: [{ status: 'not tried', reason }] }],
  })
})

// It fails only with the new test in place, and the cause needs no name (#640).
it('takes a check that fails without a word as proof, once it passes without the test', async () => {
  const f = await build({ trialMode: 'quiet' })
  expect(f.checked.code, f.checked.out).toBe(0)
  expect(f.record).toMatchObject({
    criteria: [{ status: 'passed', sensitivity: [{ status: 'sensitive', base: 'not reported' }] }],
  })
})

it('keeps existing guards even when the new test fails the same base check', async () => {
  const f = await build({ guards: true })
  expect(f.checked.code, f.checked.out).toBe(0)
  expect(f.record).toMatchObject({
    passed: true,
    criteria: [
      { status: 'passed', sensitivity: [{ status: 'sensitive' }] },
      { status: 'passed', sensitivity: [{ status: 'kept' }] },
      { status: 'passed', sensitivity: [{ status: 'kept' }] },
    ],
  })
  expect(f.checked.out).not.toContain('another reason')
  expect(
    (await f.wl('build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces')).code,
  ).toBe(0)
  const pr = await f.wl('pr', SLUG)
  expect(pr.code, pr.err).toBe(0)
  const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
  expect(body).toContain('test "collapses spaces" fails without the change, passes with it')
  expect(body).toContain('test "trims titles" passes with and without the change')
  expect(body).toContain('test "keeps single spaces" passes with and without the change')
})

it('keeps guards in unchanged files but requires sensitive proof for the spec', async () => {
  const f = await build({ guards: true, guardOnly: true })
  const problem =
    'A fix or feature needs a criterion test or app command that fails without the change.'
  expect(f.checked.code, f.checked.out).toBe(1)
  expect(f.trial).toBeDefined()
  expect(f.record).toMatchObject({
    passed: false,
    sensitivityProblem: problem,
    criteria: [
      { status: 'passed', sensitivity: [{ status: 'kept' }] },
      { status: 'passed', sensitivity: [{ status: 'kept' }] },
    ],
  })
  expect(JSON.parse(f.checked.out).sensitivityProblem).toBe(problem)
  const commit = await f.wl('build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces')
  expect(commit.code).toBe(3)
  expect(commit.err).toContain(problem)
})
