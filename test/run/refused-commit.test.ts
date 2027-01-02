// A commit that the model tries by itself costs the turn one call. Only wl commits what passed.
import { expect, it } from 'vitest'
import { reportLines } from '../../src/run/command.js'
import { SPEC } from '../helpers/flow.js'
import { fixture, idea } from './headless-fixture.js'
import { approved, refused, turnsIn } from './refused-fixture.js'
import { ready } from './review-fixture.js'

const COMMIT = 'git add titles.js && git commit -m "fix: collapse spaces" && git status --short'
const builds = (log: string) => turnsIn(log).filter(({ step }) => step === 'build')

it('commits with wl in the same turn after a refused commit', async () => {
  const f = await approved()
  const { code, result } = await f.build(refused('ls', COMMIT))
  expect({ code, stop: result.stop.reason }).toEqual({ code: 0, stop: 'endpoint' })
  const turn = result.turns.at(-1)
  expect(turn).toMatchObject({ step: 'build', looks: { count: 2, first: 'ls', commits: 1 } })
  expect(turn.recorded).toContain('build.committed')
  for (const key of ['denied', 'corrected']) expect(turn).not.toHaveProperty(key)
  expect(reportLines(result).join('\n')).toContain(
    '1 refused look at the repository and 1 refused commit, first ls.',
  )
})

it.each([
  ['idle-once', 'Run wl check --for <slug> instead.', 'These files already passed'],
  ['checked-once', 'These files already passed. Run wl build finish <slug> instead', 'wl check'],
])(
  'names the next command to a build that ends there (%s), with the same permissions',
  async (mode, said, unsaid) => {
    const f = await approved()
    const { result } = await f.build({
      ...refused(COMMIT),
      WHOLELOOP_TEST_RUN_LOOKS_ONCE: '1',
      WHOLELOOP_TEST_RUN_MODE: mode,
    })
    expect(result.stop, JSON.stringify(result)).toMatchObject({ reason: 'endpoint' })
    expect(result.turns.slice(-2)).toMatchObject([
      { step: 'build', refused: true, denied: COMMIT },
      { step: 'build', corrected: true, recorded: expect.arrayContaining(['build.committed']) },
    ])
    const [first, second] = builds(f.log)
    const rule = second?.prompt.split('\n').at(-1)
    expect(rule).toContain(said.replace('<slug>', f.slug))
    expect(rule).not.toContain(unsaid)
    expect(second?.config).toBe(first?.config)
  },
)

it('gives one corrected turn, and then stops', async () => {
  const f = await approved()
  const { result } = await f.build({ ...refused(COMMIT), WHOLELOOP_TEST_RUN_MODE: 'idle' })
  expect(result.stop).toMatchObject({ reason: 'person' })
  expect(builds(f.log)).toHaveLength(2)
})

it.each([[`${COMMIT} && git push`], ['git commit --amend --no-edit']])(
  'stops at %s',
  async (command) => {
    const f = await approved()
    const { result } = await f.build(refused(command))
    expect(result.stop).toMatchObject({
      reason: 'refused',
      message: `The client refused ${command}.`,
    })
  },
)

it('waits for the person when their approval comes before the commit', async () => {
  const f = await fixture('spec-and-result')
  await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned', '--hours', '0.1'])
  const { slug } = (await f.invoke(idea, { WHOLELOOP_TEST_RUN_SPEC: SPEC })).result
  await f.invoke(['run', slug, '--reply', 'I approve the spec as written.'])
  await f.invoke(['policy', 'grant', '--without-walls', '--until', 'built', '--hours', '0.1'])
  const { result } = await f.invoke(['run', slug], refused(COMMIT))
  expect(result.stop, JSON.stringify(result)).toMatchObject({ reason: 'person', step: 'build' })
  expect(builds(f.log)).toHaveLength(1)
})

it('says nothing about a commit in a plan', async () => {
  const f = await fixture()
  await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned', '--hours', '0.1'])
  await f.invoke(idea, { ...refused(COMMIT), WHOLELOOP_TEST_RUN_MODE: 'idle-once' })
  const rule = turnsIn(f.log).at(-1)?.prompt.split('\n').at(-1)
  expect(rule).toContain('only plain wl commands run in this step')
  expect(rule).not.toContain('commit')
})

it('says nothing about a commit in a review', async () => {
  const { f, slug } = await ready()
  const { result } = await f.invoke(['run', slug], {
    ...refused(COMMIT),
    WHOLELOOP_TEST_RUN_REVIEW_IDLE: 'once',
  })
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  const rule = turnsIn(f.log)
    .filter(({ step }) => step === 'review')
    .at(-1)
    ?.prompt.split('\n')
    .at(-1)
  expect(rule).toContain('only plain wl commands run in this step')
  expect(rule).not.toContain('commit')
})
