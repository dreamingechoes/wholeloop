// An attempt to start the app in the shell costs the model one call. wl check starts it when needed.
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { reportLines } from '../../src/run/command.js'
import { watchFixture } from '../factory/watch-fixture.js'
import { SPEC } from '../helpers/flow.js'
import { approved, refused, startsWith, turnsIn } from './refused-fixture.js'
import { ready } from './review-fixture.js'

const APP = 'node server.js'
const START = `PORT=3117 HOST=127.0.0.1 ${APP}`
const builds = (log: string) => turnsIn(log).filter(({ step }) => step === 'build')

it('commits in the same turn after a refused start of the app', async () => {
  const f = await approved(SPEC, APP)
  const { code, result } = await f.build(refused('ls', START))
  expect({ code, stop: result.stop.reason }).toEqual({ code: 0, stop: 'endpoint' })
  const turn = result.turns.at(-1)
  expect(turn).toMatchObject({ step: 'build', looks: { count: 2, first: 'ls', starts: 1 } })
  expect(turn.recorded).toContain('build.committed')
  for (const key of ['denied', 'corrected']) expect(turn).not.toHaveProperty(key)
  expect(reportLines(result).join('\n')).toContain(
    '1 refused look at the repository and 1 refused start of the app, first ls.',
  )
})

it('takes a factory item on, and shows it in the report', async () => {
  const f = watchFixture()
  await configureFactory(f, QUEUE.slice(0, 1))
  await f.scripted('policy', 'grant', '--points', 'spec', '--until', 'built', '--hours', '0.1,1')
  Object.assign(f.env, refused(START))
  const { report } = await f.watch([f.stop])
  expect(report.items).toEqual([
    expect.objectContaining({ endpoint: 'built', looks: { count: 2, first: START, starts: 2 } }),
  ])
  expect(await f.scripted('factory', 'report')).toContain(
    `  2 refused starts of the app, first ${START}.`,
  )
}, 20_000)

it('names wl check once to a build that ends there, with the same permissions, and then stops', async () => {
  const f = await approved(SPEC, APP)
  const { result } = await f.build({ ...refused(START), WL_TEST_RUN_MODE: 'idle' })
  expect(result.turns.slice(-2)).toMatchObject([
    { step: 'build', denied: START },
    { step: 'build', corrected: true, looks: { count: 1, starts: 1 } },
  ])
  expect(result.stop).toMatchObject({ reason: 'person' })
  const [first, second, ...more] = builds(f.log)
  expect(more).toEqual([])
  expect(second?.prompt).toContain(`Run wl check --for ${f.slug} instead. It starts the app`)
  expect(second?.config).toBe(first?.config)
})

it.each([
  [`${APP}; git push`, APP],
  [APP, undefined],
])('stops at %s when the app starts with %s', async (command, app) => {
  const f = await approved(SPEC, app)
  const { result } = await f.build(refused(command))
  expect(result.stop).toMatchObject({
    reason: 'refused',
    message: `The client refused ${command}.`,
  })
})

it('lets a review go on, and tells one that ends there that the checks already ran', async () => {
  const { f, slug } = await ready()
  await startsWith(f, APP)
  const { result } = await f.invoke(['run', slug], {
    ...refused(START),
    WL_TEST_RUN_REVIEW_IDLE: 'once',
  })
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  const reviews = result.turns.filter(({ review }: { review?: string }) => review)
  expect(reviews).toMatchObject([{ denied: START }, { corrected: true, looks: { starts: 1 } }])
  const prompts = turnsIn(f.log).filter(({ step }) => step === 'review')
  expect(prompts.at(-1)?.prompt).toContain('The checks already ran on this commit')
})
