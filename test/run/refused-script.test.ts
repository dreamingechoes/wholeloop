// A task that works alone goes on without a script that the client refused, and nobody has to come back.
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { isolatePath } from '../factory/fixture.js'
import { watchFixture } from '../factory/watch-fixture.js'
import { approved, refused, turnsIn } from './refused-fixture.js'

const SCRIPT = `python3 -c "import json; print(json.load(open('titles.json')))"`

async function alone(env: NodeJS.ProcessEnv) {
  const f = watchFixture()
  isolatePath(f)
  await configureFactory(f, QUEUE.slice(0, 1))
  const grant = ['--points', 'spec', '--until', 'built', '--hours', '0.1,1', '--questions', 'model']
  await f.scripted('policy', 'grant', ...grant)
  Object.assign(f.env, env)
  const { report } = await f.watch([f.stop])
  return { f, report, turns: f.runFor('31').headless?.turns }
}

it('reaches the end of the task in the same turns, and the report counts them', async () => {
  const { f, report, turns } = await alone(refused('ls', SCRIPT))
  expect(report.items).toEqual([expect.objectContaining({ id: '31', endpoint: 'built' })])
  expect(turns).toMatchObject([
    { step: 'plan', looks: { count: 2, first: 'ls', scripts: 1 } },
    { step: 'build', looks: { count: 2, first: 'ls', scripts: 1 } },
  ])
  for (const turn of turns ?? [])
    for (const key of ['refused', 'denied', 'corrected']) expect(turn).not.toHaveProperty(key)
  expect(await f.scripted('factory', 'report')).toContain(
    '2 refused looks at the repository and 2 refused scripts, first ls.',
  )
}, 20_000)

it('gives each step that ends there one more turn, with the same permissions', async () => {
  const { f, turns } = await alone({ ...refused(SCRIPT), WHOLELOOP_TEST_RUN_MODE: 'idle-once' })
  expect(turns).toMatchObject([
    { step: 'plan', refused: true, denied: SCRIPT },
    { step: 'plan', corrected: true },
    { step: 'build', refused: true, denied: SCRIPT },
    { step: 'build', corrected: true },
  ])
  const [plan, planAgain, build, buildAgain] = turnsIn(f.log)
  expect(planAgain?.config).toBe(plan?.config)
  expect(buildAgain?.config).toBe(build?.config)
  const { slug } = f.runFor('31')
  for (const turn of [planAgain, buildAgain])
    expect(turn?.prompt).toContain('Go on without it, and do not look for another way to run it.')
  expect(planAgain?.prompt).toContain(`The spec is at .wholeloop/work/${slug}/spec.md`)
  expect(buildAgain?.prompt).toContain(`run wl check --for ${slug}, which runs every check`)
}, 20_000)

it('stops for the person when the next turn ends there too', async () => {
  const { turns, f } = await alone({ ...refused(SCRIPT), WHOLELOOP_TEST_RUN_MODE: 'idle' })
  expect(turns).toMatchObject([
    { step: 'plan', denied: SCRIPT },
    { step: 'plan', corrected: true, looks: { count: 1, scripts: 1 } },
  ])
  expect(f.runFor('31').headless?.stop).toMatchObject({ reason: 'person', step: 'plan' })
}, 20_000)

it('stops at the script when the person did not say that nobody is there', async () => {
  const f = await approved()
  const { result } = await f.build(refused(SCRIPT))
  expect(result.stop).toMatchObject({
    reason: 'refused',
    message: `The client refused ${SCRIPT}.`,
  })
})
