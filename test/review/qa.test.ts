// Real Git trees and shell assertions leave all counting and execution to the runner.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import type { QaReport } from '../../src/contracts/qa.js'
import { withAcceptanceNotices } from '../../src/review/qa-report.js'
import { git } from '../../src/shared/git.js'
import { readQa } from '../../src/state/qa.js'
import { committed } from '../run/review-fixture.js'
import { BRANCH, branch, requestOn } from './angles-fixture.js'

const criterion = 'Collapse the spaces.'
const ok = {
  part: 1,
  status: 'met',
  evidence: 'titles.sh:1 handles a pair.',
  example: 'Three spaces.',
}
const failure = {
  ...ok,
  status: 'not met',
  location: 'titles.sh:1',
  command: 'sh titles.sh | grep -qx fixed',
}
const replies = {
  split: { criteria: [{ id: 1, parts: [criterion] }] },
  reader: { answers: [ok] },
  tests: { tests: [{ file: 'test.sh', mistake: 'none', evidence: 'Line 1 ignores the result.' }] },
  judge: { scope: 'only', reason: 'Only spaces are required.' },
}
async function project(client = 'opencode', readers = 3) {
  const f = await branch()
  git(f.root, ['switch', '-q', BRANCH])
  writeFileSync(join(f.root, 'titles.sh'), 'echo broken\n')
  writeFileSync(join(f.root, 'test.sh'), 'true\n')
  git(f.root, ['add', 'titles.sh', 'test.sh'])
  git(f.root, ['commit', '-qm', 'fix: collapse spaces'])
  git(f.root, ['switch', '-q', '-'])
  const pull = await requestOn(f, 'github')
  if (client === 'codex')
    writeExecutable(
      join(dirname(f.log), client),
      readFileSync('test/fixtures/run/opencode.mjs', 'utf8'),
    )
  const view = JSON.parse(pull.env.FAKE_GH_VIEW ?? '{}')
  const config = join(f.root, '.wholeloop', 'config.json')
  const settings = JSON.parse(readFileSync(config, 'utf8'))
  writeFileSync(
    config,
    JSON.stringify({
      ...settings,
      'qa-client': client,
      'qa-readers': readers,
      'qa-model': 'fixture/reader',
      'test-paths': 'test.sh',
    }),
  )
  const run = async (cases: Record<string, unknown>, each = false) => {
    const answer = await f.invoke(['qa', 'run', '7', ...(each ? ['--each'] : [])], {
      FAKE_GH_VIEW: JSON.stringify({ ...view, body: `## Acceptance criteria\n- [ ] ${criterion}` }),
      WHOLELOOP_TEST_QA: JSON.stringify({ ...replies, ...cases }),
      UNRELATED_TOKEN: 'never-forward-this',
    })
    expect(
      answer.result.report,
      answer.err + JSON.stringify(answer.result).slice(0, 350),
    ).toBeDefined()
    return answer.result.report as QaReport
  }
  return { f, run, view }
}

it('runs a shell case outside the build and lets a demonstrated minority win', async () => {
  const { f, run, view } = await project()
  const command =
    'test -z "$UNRELATED_TOKEN" && test -z "$(git remote)" || exit 2; if grep -q fixed titles.sh; then exit 0; fi; echo "echo isolated" > titles.sh && sh titles.sh && exit 1'
  const report = await run({ 'reader-2': { answers: [{ ...failure, command }] } })
  expect(report).toMatchObject({
    state: 'failed',
    round: 1,
    criteria: [{ status: 'not met' }],
    cases: [{ outcome: 'accepted', command, exit: 1, output: 'isolated' }],
  })
  expect(report.criteria[0]?.parts[0]?.answers).toHaveLength(3)
  expect(report.findings.some((item) => item.location === 'test.sh')).toBe(true)
  expect(git(f.root, ['show', `${BRANCH}:titles.sh`])).toBe('echo broken')
  const saved = await f.invoke(['qa', 'show', '7'])
  expect(saved.result.report).toEqual(report)
  const calls = readFileSync(f.log, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((item) => item.name)
  expect(new Set(calls.map((item) => item.cwd)).size).toBe(calls.length)
  expect(calls.filter((item) => item.name.startsWith('reader-'))).toHaveLength(3)
  expect(report.model).toBe('fixture/reader')
  expect(calls.find((item) => item.name.startsWith('judge')).prompt).not.toContain('reader-2')
  git(f.root, ['switch', '-q', BRANCH])
  writeFileSync(join(f.root, 'titles.sh'), 'echo fixed\n')
  git(f.root, ['commit', '-qam', 'fix: handle the boundary'])
  const head = git(f.root, ['rev-parse', 'HEAD'])
  git(f.root, ['switch', '-q', '-'])
  view.headRefOid = head
  const corrected = await run({})
  expect(corrected.round).toBe(2)
  expect(corrected.cases[0]).toMatchObject({ command, reader: 'repeat-1', outcome: 'passed' })
  expect(corrected.turns.some((turn) => turn.name === 'split')).toBe(false)
})

it.each([
  ['pass', 'true', 'only', 'passed', 'passed'],
  ['bad syntax', 'if', 'only', 'invalid', 'passed'],
  ['missing tool', 'no_such_acceptance_program', 'only', 'invalid', 'passed'],
  ['extra assumption', 'false', 'extra', 'rejected', 'passed'],
  ['broken project', 'exit 125', 'only', 'environment', 'unable'],
  ['broken example', 'false', 'invalid', 'invalid', 'passed'],
])('%s never returns the work', async (_, command, scope, outcome, state) => {
  const { run } = await project()
  const report = await run(
    {
      criterion: { answers: [{ ...failure, command }] },
      judge: { scope, reason: 'The rule only requires spaces.' },
      test: { command, reason: 'One retry.' },
    },
    true,
  )
  expect(report.state).toBe(state)
  expect(report.criteria[0]?.status).toBe('cannot tell')
  expect(report.cases.at(-1)?.outcome).toBe(outcome)
  expect(report.cases.length).toBe(outcome === 'invalid' ? 2 : 1)
  if (state === 'unable') expect(report.round).toBe(0)
  if (outcome !== 'passed') expect(report.notices.length).toBeGreaterThan(0)
})

it('names the silent reader after one retry and keeps the disagreement', async () => {
  const { run } = await project()
  const result = await run({
    'reader-2': { answers: [{ ...ok, evidence: '' }] },
    'reader-3': { answers: [failure] },
    judge: { scope: 'extra', reason: 'Invented input.' },
  })
  expect(result.missing).toContain('reader-2')
  expect(result.turns.filter((entry) => entry.name === 'reader-2')).toHaveLength(2)
  expect(result.criteria[0]?.status).toBe('cannot tell')
  expect(result.notices.join(' ')).toMatch(/disagree/)
  const published = withAcceptanceNotices('Body', result)
  expect(published).toContain('Readers disagree')
  expect(published).toContain('extra requirement')
  expect(published).not.toContain(failure.command)
  expect(withAcceptanceNotices('Body', undefined)).toBe('Body')
  expect(result.notices.join(' ')).toContain('Invented input.')
})

it('checks only the approved tree of a build and gives every role its goal and check results', async () => {
  const { f, slug } = await committed()
  const { result, err } = await f.invoke(['qa', 'run', slug, '--each'], {
    WHOLELOOP_TEST_QA: JSON.stringify({ ...replies, split: 'copy', criterion: 'copy' }),
  })
  expect(result.report, err + JSON.stringify(result).slice(0, 250)).toBeDefined()
  const first = JSON.parse(
    readFileSync(f.log, 'utf8')
      .trim()
      .split('\n')
      .find((line) => line.startsWith('{"name":"split"')) ?? '{}',
  )
  expect(first.prompt).toContain('test passed')
  const record = readQa(f.store, f.root)[0]
  expect(record?.tasks.some((task) => task.name === 'criterion-1')).toBe(true)
})

it.each(['claude', 'codex'])(
  'can change the reading client to %s without changing who builds',
  async (client) => {
    const { run } = await project(client, 1)
    const report = await run({})
    expect(report).toMatchObject({
      client,
      model: 'fixture/reader',
      state: 'passed',
      criteria: [{ status: 'met' }],
    })
    expect(report.turns.filter((item) => item.name.startsWith('reader-'))).toHaveLength(1)
  },
)
