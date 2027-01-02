// A refused look at the repository costs the model one call, not the turn or the person's attention.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { headlessTurn } from '../../src/contracts/headless.js'
import { matches } from '../../src/contracts/validate.js'
import { reportLines } from '../../src/run/command.js'
import { watchFixture } from '../factory/watch-fixture.js'
import { fixture, idea } from './headless-fixture.js'

const CONTINUED = 'The fixture continued after a permission refusal.'
const looks = (...commands: string[]) => ({ WHOLELOOP_TEST_RUN_LOOKS: JSON.stringify(commands) })
const turnsIn = (log: string) =>
  readFileSync(log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{"step"'))
    .map((line) => JSON.parse(line) as { config: string; prompt: string })
/** The rules the client got are those of a turn that was refused nothing. */
const onlyWl = (log: string) => {
  for (const { config } of turnsIn(log)) {
    const allowed = JSON.parse(config).permissions.filter(
      (rule: { action: string; effect: string }) =>
        rule.action === 'shell' && rule.effect === 'allow',
    )
    expect(allowed).toEqual([{ action: 'shell', resource: 'wl *', effect: 'allow' }])
  }
}
const grant = (until: string) => [
  'policy',
  'grant',
  '--without-walls',
  '--until',
  until,
  '--hours',
  '0.1',
]

it('keeps a plan that tried the expression of a criterion on a line of text', async () => {
  const f = await fixture()
  await f.invoke(grant('planned'))
  const tried = `printf 'a  b' | sed -n 's/  */ /p'`
  const { result } = await f.invoke(idea, looks(tried))
  expect(result.stop, JSON.stringify(result.stop)).toMatchObject({ reason: 'person', step: 'plan' })
  expect(result.turns).toMatchObject([
    { step: 'plan', recorded: ['plan.checked'], looks: { count: 1 } },
  ])
  expect(result.turns[0]).not.toHaveProperty('refused')
  // The client still refuses it, and the instructions say who runs the criteria.
  onlyWl(f.log)
  expect(turnsIn(f.log)[0]?.prompt).toContain('do not try the command of a criterion')
})

it('lets a turn read the checks of the project and what it could connect', async () => {
  const f = await fixture()
  await f.invoke(grant('planned'))
  const reads = [
    ['check', '--list'],
    ['config', 'detect'],
  ]
  const { result } = await f.invoke(idea, { WHOLELOOP_TEST_RUN_READS: JSON.stringify(reads) })
  expect(result.stop, JSON.stringify(result.stop)).toMatchObject({ reason: 'person', step: 'plan' })
  expect(result.turns).toMatchObject([{ step: 'plan', recorded: ['plan.checked'] }])
})

it('goes on to the end of its step in the same turn, for a plan and for a build', async () => {
  const f = await fixture()
  await f.invoke(grant('built'))
  const env = looks('ls -la', 'git log; echo ---; git status')
  const planned = await f.invoke(idea, env)
  // The plan stops where any plan does: at the person's approval.
  expect(planned.result.stop).toMatchObject({ reason: 'person', step: 'plan' })
  const { slug } = planned.result
  const { code, result } = await f.invoke(
    ['run', slug, '--reply', 'I approve the spec as written.'],
    looks('git ls-files', 'git grep -n trim; git branch --show-current'),
  )
  expect({ code, stop: result.stop.reason }).toEqual({ code: 0, stop: 'endpoint' })
  const seen = { count: 2, first: 'ls -la' }
  const listed = { count: 2, first: 'git ls-files' }
  expect(result.turns).toMatchObject([
    { step: 'plan', recorded: ['plan.checked'], looks: seen },
    { step: 'plan', recorded: ['plan.approved'], looks: listed },
    { step: 'build', recorded: ['check.recorded', 'build.committed'], looks: listed },
  ])
  for (const turn of result.turns) {
    expect(turn).not.toHaveProperty('refused')
    expect(turn).not.toHaveProperty('denied')
  }
  expect(reportLines(result).join('\n')).toContain(
    '4 output tokens). 2 refused looks at the repository, first ls -la.',
  )
  onlyWl(f.log)
  // The commit does not name the next command, which is not the build's to run.
  const log = readFileSync(f.log, 'utf8')
  expect(log).toContain('The step is done: end the turn here, and the run goes on by itself.')
  expect(log).not.toContain(`wl pr ${slug}`)
  // A run recorded before this change has no looks, and still reads.
  const { looks: _, ...before } = result.turns[0]
  expect(matches(headlessTurn, before)).toBe(true)
})

it('takes a factory item to its endpoint, and the report shows what was refused', async () => {
  const f = watchFixture()
  await configureFactory(f, QUEUE.slice(0, 1))
  await f.scripted(
    'policy',
    'grant',
    '--without-walls',
    '--points',
    'spec',
    '--until',
    'draft',
    '--hours',
    '0.1,1',
  )
  Object.assign(f.env, looks('ls -la'))
  const { report } = await f.watch([f.stop])
  expect(report.items).toEqual([
    expect.objectContaining({ endpoint: 'draft', looks: { count: 2, first: 'ls -la' } }),
  ])
  expect(report).not.toHaveProperty('escalations')
  expect(await f.scripted('factory', 'report')).toContain(
    '  2 refused looks at the repository, first ls -la.',
  )
  onlyWl(f.log)
})

it('stops at once when a look is followed by anything else', async () => {
  const f = await fixture()
  await f.invoke(grant('planned'))
  const { result } = await f.invoke(idea, {
    ...looks('ls -la'),
    WHOLELOOP_TEST_RUN_MODE: 'permission',
    WHOLELOOP_TEST_RUN_DENIED: 'git push',
  })
  expect(result.stop).toMatchObject({ reason: 'refused', message: 'The client refused git push.' })
  expect(turnsIn(f.log)).toHaveLength(1)
  expect(readFileSync(f.log, 'utf8')).not.toContain(CONTINUED)
})

const write = "cat > titles.js <<'EOF'\nmodule.exports = (a) => a\nEOF"

it('goes on to the draft when the model tries to write with the shell and then uses its editor', async () => {
  const f = await fixture()
  await f.invoke(grant('draft'))
  const planned = await f.invoke(idea)
  const { result } = await f.invoke(
    ['run', planned.result.slug, '--reply', 'I approve the spec as written.'],
    looks(write),
  )
  expect(result, JSON.stringify(result.stop)).toMatchObject({ endpoint: 'draft' })
  expect(result.turns.some(({ corrected }: { corrected?: true }) => corrected)).toBe(false)
  onlyWl(f.log)
})

it('explains once how to write a file to a model that stops at that refusal', async () => {
  const f = await fixture()
  await f.invoke(grant('planned'))
  const { result } = await f.invoke(idea, {
    WHOLELOOP_TEST_RUN_MODE: 'compound-once',
    WHOLELOOP_TEST_RUN_DENIED: write,
  })
  expect(result, JSON.stringify(result)).toMatchObject({
    stop: { reason: 'person', step: 'plan' },
    turns: [{ refused: true }, { corrected: true, recorded: ['plan.checked'] }],
  })
  expect(turnsIn(f.log)[1]?.prompt).toContain('Create and change each file with your file tools')
  onlyWl(f.log)
})

const five = looks('ls', 'pwd', 'git status', 'cat titles.js', 'find .')

it('ends a turn at its fifth look, and explains the rule once', async () => {
  const f = await fixture()
  await f.invoke(grant('planned'))
  const once = await f.invoke(idea, { ...five, WHOLELOOP_TEST_RUN_LOOKS_ONCE: '1' })
  expect(once.result.turns).toMatchObject([
    { refused: true, denied: 'ls', looks: { count: 5, first: 'ls' }, recorded: [] },
    { corrected: true, recorded: ['plan.checked'] },
  ])
  expect(turnsIn(f.log)[1]?.prompt).toContain('list and read them with your file tools')
  const twice = await f.invoke(['run', '--idea', 'Trim list names', '--type', 'fix'], five)
  expect(twice.result.stop).toMatchObject({
    reason: 'refused',
    message: 'The client refused a second command after one correction: ls.',
  })
  expect(twice.result.turns).toHaveLength(2)
  expect(readFileSync(f.log, 'utf8')).not.toContain(CONTINUED)
})

it.each(['ls -la', `printf 'a  b' | tr -s ' '`])(
  'explains the rule once to a model that ends its turn at %s',
  async (look) => {
    const f = await fixture()
    await f.invoke(grant('planned'))
    const { result } = await f.invoke(idea, { ...looks(look), WHOLELOOP_TEST_RUN_MODE: 'idle' })
    expect(result.turns).toMatchObject([
      { refused: true, denied: look },
      { corrected: true, looks: { count: 1 } },
    ])
    expect(result.stop).toMatchObject({
      reason: 'person',
      message: 'The plan turn ended without the required recorded progress.',
    })
  },
)

it('follows the same rules in a client that names its refusals at the end', async () => {
  const f = await fixture()
  writeExecutable(
    join(dirname(f.log), 'claude'),
    readFileSync('test/fixtures/run/opencode.mjs', 'utf8'),
  )
  await f.invoke(grant('built'))
  const reply = ['--reply', 'I approve the spec as written.']
  const planned = await f.invoke([...idea, '--client', 'claude'], looks('ls -la'))
  expect(planned.result.stop).toMatchObject({ reason: 'person', step: 'plan' })
  // The fifth look is only known once the build is committed, and does not repeat it.
  const built = await f.invoke(['run', planned.result.slug, ...reply], five)
  expect(built.result.stop, JSON.stringify(built.result)).toMatchObject({ reason: 'endpoint' })
  expect(built.result.turns).toHaveLength(3)
  expect(built.result.turns[2]).toMatchObject({ step: 'build', looks: { count: 5 } })
  const other = ['run', '--idea', 'Trim list names', '--type', 'fix', '--client', 'claude']
  const denied = await f.invoke(other, looks('ls -la', 'git push'))
  expect(denied.result.stop).toMatchObject({ message: 'The client refused git push.' })
})
