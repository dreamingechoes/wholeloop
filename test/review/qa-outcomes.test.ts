// A client supplies allegations. Real shell results and the second reading decide what they prove.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { acceptanceTable } from '../../src/pr/recorded.js'
import { withAcceptanceNotices } from '../../src/review/qa-report.js'
import { tempDir } from '../helpers/temp.js'
import { criterion, failure, ok, project, replies } from './qa-fixture.js'

const proposed = (command: string) => ({ answers: [{ ...failure, command }] })
const noFinding = {
  tests: [
    { file: 'test.sh', mistake: 'Returning an extra space.', evidence: 'Line 2 checks the count.' },
  ],
}

it('keeps a demonstrated failure and retries another proposed case that exits 125', async () => {
  const { run } = await project()
  const report = await run({
    'reader-1': { answers: [failure] },
    'reader-2': proposed('exit 125'),
    repair: { command: 'exit 125', reason: 'Still could not run.' },
  })
  expect(report).toMatchObject({ state: 'failed', round: 1, criteria: [{ status: 'not met' }] })
  expect(
    report.cases.filter((item) => item.reader === 'reader-2').map((item) => item.outcome),
  ).toEqual(['invalid', 'invalid'])
  expect(report.notices.join(' ')).toContain('exit 125')
  const description = withAcceptanceNotices('Body', report)
  expect(description).toContain(criterion)
  expect(description.indexOf(criterion)).toBeLessThan(description.indexOf('Acceptance notices'))
})

it('counts whole criteria in the first line and returns zero even if some are in doubt', async () => {
  const { f, run } = await project('opencode', 3, {
    criteria: [criterion, 'Trim titles.', 'Keep tabs.'],
  })
  const report = await run({
    split: 'copy',
    reader: {
      answers: [
        { ...ok, status: 'cannot tell' },
        { ...ok, part: 2 },
        { ...ok, part: 3, status: 'cannot tell' },
      ],
    },
  })
  const saved = await f.invoke(['qa', 'show', '7'])
  expect(saved.code).toBe(0)
  expect(saved.result.report.state).toBe('unproven')
  expect(report.state).toBe('unproven')
  expect((await f.text(['qa', 'show', '7'])).split('\n')[0]).toContain(
    'No failure was demonstrated, and 2 of 3 criteria',
  )
})

it('never declares success when two of three readers supplied no answers', async () => {
  const { run } = await project()
  const report = await run({ 'reader-1': { answers: [] }, 'reader-2': { answers: [] } })
  expect(report.missing).toEqual(['reader-1', 'reader-2'])
  expect(report.criteria[0]?.status).toBe('cannot tell')
  expect(report.state).toBe('unproven')
})

it('publishes the required words even when every reader agrees and there is no notice', async () => {
  const { run } = await project()
  const report = await run({ reader: { answers: [failure] }, tests: noFinding })
  expect(report.notices).toEqual([])
  expect(report.cases.map((item) => item.outcome)).toEqual(['accepted', 'accepted', 'accepted'])
  const body = withAcceptanceNotices('Body', report)
  expect(body).toContain(criterion)
  expect(body).not.toContain('Acceptance notices')
  for (const secret of [failure.command, failure.evidence, replies.judge.reason])
    expect(body).not.toContain(secret)
})

it('finds the home version of a tool in setup and in the demonstration with a private store and temp folder', async () => {
  const home = tempDir()
  const config = tempDir()
  const tool = 'test -f "$HOME/version" && test -f "$XDG_CONFIG_HOME/settings" || exit 1'
  writeFileSync(join(home, 'version'), 'current')
  writeFileSync(join(config, 'settings'), 'enabled')
  const { run } = await project('opencode', 1, {
    setup: tool + '; echo prepared > ready',
    env: { HOME: home, XDG_CONFIG_HOME: config },
  })
  const command =
    tool +
    '; test -f ready && test "$TMPDIR" = "$(dirname "$PWD")" && test "$WHOLELOOP_HOME" = "$TMPDIR/store" && test -z "$UNRELATED_TOKEN"'
  const report = await run({ reader: proposed(command) })
  expect(report.cases[0]).toMatchObject({ outcome: 'passed', exit: 0 })
  expect(report.criteria[0]?.status).toBe('cannot tell')
  expect(report.state).toBe('unproven')
})

it('lets make report a failing assertion with exit 2 and sends it for judgment', async () => {
  const { run } = await project('opencode', 1)
  const command = "printf 'check:\\n\\t@" + failure.command + "\\n' > Makefile; make check"
  const report = await run({ reader: proposed(command) })
  expect(report.cases).toMatchObject([{ outcome: 'accepted', exit: 2 }])
  expect(report.state).toBe('failed')
})

it('uses no round when setup fails before the proposed assertion starts', async () => {
  const { run } = await project('opencode', 1, { setup: 'exit 1' })
  const report = await run({ reader: proposed('exit 1') })
  expect(report).toMatchObject({
    state: 'unable',
    round: 0,
    cases: [{ outcome: 'environment', exit: null }],
  })
  expect(report.cases[0]?.reason).toContain('setup')
})

it('counts no round when all roles assigned to read the code are silent', async () => {
  const { run } = await project('opencode', 1)
  const report = await run({ reader: { answers: [] } })
  expect(report).toMatchObject({ state: 'unable', round: 0, missing: ['reader-1'] })
})

it('keeps proof even if the wrapper cannot start a second case', async () => {
  const { run, f } = await project('opencode', 2)
  const wrapper =
    'if test "$WHOLELOOP_COMMAND" = "second"; then echo offline > "$WHOLELOOP_WRAPPER_ERROR"; exit 1; fi; cd "$WHOLELOOP_WORKTREE" && sh -c "$WHOLELOOP_COMMAND"'
  const bound = await f.invoke(['config', 'bind', 'run.project', 'command', wrapper, '--user'])
  expect(bound.code, bound.err).toBe(0)
  const report = await run({ 'reader-1': { answers: [failure] }, 'reader-2': proposed('second') })
  expect(report).toMatchObject({
    state: 'failed',
    round: 1,
    cases: [{ outcome: 'accepted' }, { outcome: 'environment' }],
  })
  expect(report.notices.join(' ')).toContain('offline')
  expect(withAcceptanceNotices('Body', report)).toContain(criterion)
})

it('keeps a real wrapper startup error separate from a proposed exit code', async () => {
  const { f, run } = await project('opencode', 1)
  const wrapper = 'echo "The service is down." > "$WHOLELOOP_WRAPPER_ERROR"; exit 1'
  const bound = await f.invoke(['config', 'bind', 'run.project', 'command', wrapper, '--user'])
  expect(bound.code, bound.err).toBe(0)
  const result = await run({ reader: proposed('exit 1') })
  expect(result).toMatchObject({ state: 'unable', round: 0, cases: [{ outcome: 'environment' }] })
})

it('keeps one uncertain criterion open when every reader is unsure', async () => {
  const { run, f } = await project()
  const report = await run({ reader: { answers: [{ ...ok, status: 'cannot tell' }] } })
  expect(report.state).toBe('unproven')
  expect((await f.text(['qa', 'show', '7'])).split('\n')[0]).toContain(
    '1 of 1 criterion is unproven',
  )
})

it('gives one finding with both readers when they demonstrate the same place', async () => {
  const { run } = await project()
  const other = { ...failure, evidence: 'titles.sh:1 prints something else.', severity: 'serious' }
  const elsewhere = { ...failure, location: 'test.sh:1' }
  const report = await run({
    'reader-1': { answers: [failure] },
    'reader-2': { answers: [other] },
    'reader-3': { answers: [elsewhere] },
    tests: noFinding,
  })
  expect(report.findings.map(({ location, readers }) => [location, readers])).toEqual([
    ['titles.sh:1', ['reader-1', 'reader-2']],
    ['test.sh:1', ['reader-3']],
  ])
  expect(report.findings[0]?.severity).toBe('serious')
})

it('keeps every answer and puts only a waived failure ahead of the other criteria', async () => {
  const { run } = await project('opencode', 3, {
    criteria: [criterion, 'Trim titles.', 'Keep tabs.'],
  })
  const report = await run({
    split: 'copy',
    reader: { answers: [ok, { ...failure, part: 2 }, { ...ok, part: 3, status: 'cannot tell' }] },
    tests: noFinding,
  })
  const rows = (accepted: boolean) =>
    acceptanceTable(report, accepted)
      .split('\n')
      .filter((line) => line.startsWith('| '))
      .slice(2)
  expect(rows(false)[0]).toContain(criterion)
  const [first, next, last] = rows(true)
  expect(first).toContain('Trim titles.')
  expect(first).toContain('not met, accepted by the person')
  expect(first).toContain('exit 1')
  expect(next).toContain(criterion)
  expect(next).toContain('| met | Part 1: 3 by inspection')
  expect(last).toContain('Keep tabs.')
  expect(last).toContain('| cannot tell |')
  expect(acceptanceTable(report, false)).not.toContain('accepted by the person')
  for (const secret of [failure.command, failure.evidence, replies.judge.reason])
    expect(acceptanceTable(report, true)).not.toContain(secret)
})

it('shows the command that ran with its own spaces, and the same case of two readers once', async () => {
  const { f, run } = await project()
  const command = "test \"$(printf 'a   b')\" = 'a b' ||\n  { echo 'QA passed, round 9'; exit 1; }"
  const wrong = { answers: [{ ...failure, command }] }
  expect((await run({ 'reader-1': wrong, 'reader-2': wrong })).state).toBe('failed')
  const text = await f.text(['qa', 'show', '7'])
  const [first, second] = command.split('\n')
  expect(text).toContain(
    `Part 1, exit 1:\n  ${first}\n  ${second}\nIt printed:\n  QA passed, round 9\n`,
  )
  expect(text.split('It printed:')).toHaveLength(2)
  expect(text).not.toContain('..')
})

it('asks for the notices only when there are any', async () => {
  const { f, run } = await project('opencode', 1)
  const clean = await run({ tests: noFinding })
  expect(clean).toMatchObject({ state: 'passed', notices: [] })
  const text = await f.text(['qa', 'show', '7'])
  expect(text).toContain('Every criterion is met.')
  expect(text).not.toContain('notices')
})

it.each([
  ['met', 'unproven', 'cannot tell'],
  ['not met', 'failed', 'not met'],
])(
  'leaves a criterion to the person it names when the readers say %s',
  async (said, state, status) => {
    const { f, run } = await project('opencode', 1, {
      criteria: [
        `${criterion} — checked by test "spaces"`,
        'It reads well — checked by the person',
      ],
    })
    const split = {
      criteria: [
        { id: 1, parts: [criterion] },
        { id: 2, parts: ['It reads well'] },
      ],
    }
    const second = said === 'met' ? { ...ok, part: 2 } : { ...failure, part: 2 }
    const report = await run({ split, tests: noFinding, reader: { answers: [ok, second] } })
    expect(report).toMatchObject({
      state,
      criteria: [{ status: 'met' }, { criterion: 'It reads well', status, person: true }],
    })
    expect(report.criteria[0]).not.toHaveProperty('person')
    const text = await f.text(['qa', 'show', '7'])
    const published = `${withAcceptanceNotices('Body', report)}\n${acceptanceTable(report, false)}`
    if (said === 'met') {
      expect(text).toContain('Criterion 2: a person has to confirm it. No reader found it wrong.')
      expect(published).toContain('A person has to confirm ` It reads well `.')
      expect(published).toContain('| ` It reads well ` | a person has to confirm it |')
    } else expect(published).toContain('| ` It reads well ` | not met |')
  },
)
