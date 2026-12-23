// A project check asked for in the shell costs the model one call. Only wl check records a result.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { reportLines } from '../../src/run/command.js'
import { watchFixture } from '../factory/watch-fixture.js'
import { SPEC } from '../helpers/flow.js'
import { fixture, idea } from './headless-fixture.js'

const CHECK = 'node titles.test.js 2>&1 | tail -20'
const refused = (...commands: string[]) => ({ WL_TEST_RUN_LOOKS: JSON.stringify(commands) })
const grant = (until: string) => ['policy', 'grant', '--until', until, '--hours', '0.1']
const turnsIn = (log: string) =>
  readFileSync(log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{"step"'))
    .map((line) => JSON.parse(line) as { step: string; config: string; prompt: string })

/** A run with its spec approved, so the next turn is the first of its build. */
async function approved(spec = SPEC) {
  const f = await fixture()
  await f.invoke(grant('planned'))
  const { slug } = (await f.invoke(idea, { WL_TEST_RUN_SPEC: spec })).result
  await f.invoke(['run', slug, '--reply', 'I approve the spec as written.'])
  await f.invoke(grant('built'))
  return { ...f, slug, build: (env: NodeJS.ProcessEnv) => f.invoke(['run', slug], env) }
}

it('commits in the same turn after a refused check or criterion command', async () => {
  const command = 'node --check titles.js'
  const f = await approved(
    SPEC.replace(
      '## Out of scope',
      `- [ ] The module still parses — checked by command "${command}"\n\n## Out of scope`,
    ),
  )
  const { code, result } = await f.build(refused('ls', CHECK, command))
  expect({ code, stop: result.stop.reason }).toEqual({ code: 0, stop: 'endpoint' })
  const turn = result.turns.at(-1)
  expect(turn).toMatchObject({ step: 'build', looks: { count: 3, first: 'ls', checks: 2 } })
  expect(turn.recorded).toEqual(expect.arrayContaining(['check.recorded', 'build.committed']))
  for (const key of ['refused', 'denied', 'corrected']) expect(turn).not.toHaveProperty(key)
  expect(reportLines(result).join('\n')).toContain(
    '1 refused look at the repository and 2 refused project checks, first ls.',
  )
})

it('takes a factory item on, with the permissions of a turn that was refused nothing', async () => {
  const f = watchFixture()
  await configureFactory(f, QUEUE.slice(0, 1))
  await f.scripted('policy', 'grant', '--points', 'spec', '--until', 'built', '--hours', '0.1,1')
  Object.assign(f.env, refused(CHECK))
  const { report } = await f.watch([f.stop])
  expect(report.items).toEqual([
    expect.objectContaining({ endpoint: 'built', looks: { count: 2, first: CHECK, checks: 2 } }),
  ])
  expect(await f.scripted('factory', 'report')).toContain(
    `  2 refused project checks, first ${CHECK}.`,
  )
  for (const { config } of turnsIn(f.log)) {
    const allowed = JSON.parse(config).permissions.filter(
      (rule: { action: string; effect: string }) =>
        rule.action === 'shell' && rule.effect === 'allow',
    )
    expect(allowed).toEqual([{ action: 'shell', resource: 'wl *', effect: 'allow' }])
  }
}, 20_000)

it('names wl check once to a build that ends at a refused check, and then stops', async () => {
  const f = await approved()
  const { result } = await f.build({ ...refused(CHECK), WL_TEST_RUN_MODE: 'idle' })
  expect(result.turns.slice(-2)).toMatchObject([
    { step: 'build', refused: true, denied: CHECK },
    { step: 'build', corrected: true, looks: { count: 1, checks: 1 } },
  ])
  expect(result.stop).toMatchObject({
    reason: 'person',
    message: 'The build turn ended without the required recorded progress.',
  })
  const [first, second, ...more] = turnsIn(f.log).filter(({ step }) => step === 'build')
  expect(more).toEqual([])
  expect(first?.prompt).not.toContain('The client refused a project check')
  expect(second?.prompt).toContain(`Run wl check --for ${f.slug} instead.`)
  expect(second?.config).toBe(first?.config)
})

it('reaches the commit in the corrected turn', async () => {
  const f = await approved()
  const { result } = await f.build({
    ...refused(CHECK),
    WL_TEST_RUN_LOOKS_ONCE: '1',
    WL_TEST_RUN_MODE: 'idle-once',
  })
  expect(result.stop).toMatchObject({ reason: 'endpoint' })
  expect(result.turns.at(-1)).toMatchObject({
    corrected: true,
    recorded: expect.arrayContaining(['build.committed']),
  })
})

it.each([`${CHECK}; git push`, 'npm test', 'node server.js'])(
  'stops at %s, which wl check does not run',
  async (command) => {
    const f = await approved()
    const { result } = await f.build(refused(command))
    expect(result.stop).toMatchObject({
      reason: 'refused',
      message: `The client refused ${command}.`,
    })
  },
)
