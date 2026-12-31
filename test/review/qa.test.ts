// Real Git trees and shell assertions leave all counting and execution to the runner.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { withAcceptanceNotices } from '../../src/review/qa-report.js'
import { git } from '../../src/shared/git.js'
import { readQa } from '../../src/state/qa.js'
import { committed } from '../run/review-fixture.js'

import { BRANCH } from './angles-fixture.js'
import { failure, ok, project, replies } from './qa-fixture.js'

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
  expect(saved.result.schema).toBe('wholeloop/qa@1')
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
  ['pass', 'true', 'only', 'passed', 'unproven'],
  ['bad syntax', 'if', 'invalid', 'invalid', 'unproven'],
  ['missing tool', 'no_such_acceptance_program', 'only', 'invalid', 'unproven'],
  ['extra assumption', 'false', 'extra', 'rejected', 'unproven'],
  ['reserved exit', 'exit 125', 'only', 'invalid', 'unproven'],
  ['broken example', 'false', 'invalid', 'invalid', 'unproven'],
])('%s never returns the work', async (_, command, scope, outcome, state) => {
  const { run } = await project()
  const report = await run(
    {
      criterion: { answers: [{ ...failure, command }] },
      judge: { scope, reason: 'The rule only requires spaces.' },
      repair: { command, reason: 'One retry.' },
    },
    true,
  )
  expect(report.state).toBe(state)
  expect(report.criteria[0]?.status).toBe('cannot tell')
  expect(report.cases.at(-1)?.outcome).toBe(outcome)
  expect(report.cases.length).toBe(outcome === 'invalid' ? 2 : 1)
  expect(report.round).toBe(1)
  if (outcome !== 'passed') expect(report.notices.length).toBeGreaterThan(0)
})

it('names the silent reader after one retry and keeps the disagreement', async () => {
  const { f, run } = await project()
  await f.invoke(['config', 'set', 'reader-fallback', 'claude', '--user'])
  const result = await run({
    'reader-2': { answers: [{ ...ok, evidence: '' }] },
    'reader-3': { answers: [failure] },
    judge: { scope: 'extra', reason: 'Invented input.' },
  })
  expect(result.missing).toContain('reader-2')
  expect(result.turns.every(({ turn }) => !turn.insteadOf)).toBe(true)
  expect(result.turns.filter((entry) => entry.name === 'reader-2')).toHaveLength(2)
  expect(result.criteria[0]?.status).toBe('cannot tell')
  expect(result.notices.join(' ')).toMatch(/disagree/)
  const published = withAcceptanceNotices('Body', result)
  expect(published).toContain(result.criteria[0]?.criterion)
  expect(published).not.toContain('Part 1')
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

it('uses the selected test reader and second look and pins their identities on resume', async () => {
  const { f, run } = await project('opencode', 1)
  const set = async (key: string, value: string) => {
    const saved = await f.invoke(['config', 'set', key, value, '--user'])
    expect(saved.code, saved.err).toBe(0)
  }
  await set('qa-tests-client', 'claude')
  await set('qa-refute-model', 'judge')
  const cases = { 'reader-1': { answers: [failure] } }
  const report = await run(cases)
  const who = (name: string) => report.turns.find((item) => item.name.startsWith(name))?.turn
  expect(who('reader-')).toMatchObject({ client: 'opencode', model: 'fixture/reader' })
  expect(who('tests')).toMatchObject({ client: 'claude', model: null })
  expect(who('judge-')).toMatchObject({ client: 'opencode', model: 'judge' })
  const body = withAcceptanceNotices('Body', report)
  expect(body).toContain('QA tests: ` claude with its default model `')
  expect(body).toContain('QA second look: ` opencode judge `')
  expect(body).not.toContain(failure.command)
  expect(await f.text(['qa', 'show', '7'])).toContain('QA tests: claude with its default model')
  await set('qa-tests-model', 'coverage')
  const next = await run(cases)
  expect(next.id).not.toBe(report.id)
  expect(next.turns.find(({ name }) => name === 'tests')?.turn).toMatchObject({
    client: 'claude',
    model: 'coverage',
  })
})

it('moves only the tests to an alternative and keeps both clients in the reading', async () => {
  const { f, run } = await project('opencode', 1, {
    env: {
      WHOLELOOP_TEST_DENIED_QUESTION: 'tests',
      WHOLELOOP_TEST_RUN_ERROR: 'You have hit your usage limit.',
    },
  })
  const setting = await f.invoke(['config', 'set', 'reader-fallback', 'claude:separate', '--user'])
  expect(setting.code).toBe(0)
  const report = await run({})
  expect(report.turns.filter(({ name }) => name === 'tests').map(({ turn }) => turn)).toMatchObject(
    [
      { client: 'opencode', project: { kind: 'limit' } },
      {
        client: 'claude',
        model: 'separate',
        insteadOf: { client: 'opencode', model: 'fixture/reader' },
      },
    ],
  )
  expect(report.missing).toEqual([])
  expect(
    report.turns
      .filter(({ name }) => name !== 'tests')
      .every(({ turn }) => turn.client === 'opencode'),
  ).toBe(true)
  expect(withAcceptanceNotices('Body', report)).toContain(
    'claude separate instead of opencode fixture/reader',
  )
  expect(await f.text(['qa', 'show', '7'])).toContain(
    'claude separate instead of opencode fixture/reader',
  )
})
