// Harm goes back without waiting, and what is not known takes no step (#647).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { SLUG } from '../helpers/flow.js'
import { call, decide } from './fixture.js'
import { followed, STEPS } from './policy-fixture.js'

const project = followed()
const weekly = followed(STEPS.replace('| one day |', '| 7 days |'))

it('goes back at once when a guardrail is crossed, stops the factory and tells the person', async () => {
  const f = await project()
  await f.pass()
  await f.pass(25)
  expect(f.exposed()).toBe('50%')
  f.errors('9%')
  const report = await f.pass(1)
  expect([f.exposed(), f.asked().at(-1)]).toEqual(['10%', 'checkout 10'])
  expect(f.run().rollout.steps.at(-1)).toMatchObject({
    ...{ decision: 'rollback', exposure: { percent: 10 } },
    numbers: expect.arrayContaining([expect.objectContaining({ crossed: true, value: '9 %' })]),
  })
  expect(report.factory.message).toContain('took flag.checkout back to 10%')
  expect(f.told().filter((line) => line.includes('back to 10%'))).toHaveLength(1)
  expect((await f.invoke(['status'])).out).toContain('went back to 10% by the policy')
  // Good numbers later do not widen it again. The person does.
  f.errors('1%')
  await f.pass(48)
  await f.start()
  const after = await f.pass(48)
  expect(after.factory.message).not.toContain('took flag.checkout back')
  expect(f.exposed()).toBe('10%')
  expect((await f.invoke(decide('widen', 'The cause was corrected.'))).code).toBe(0)
  f.expose('50%')
  expect((await f.invoke([...call, '--applied'])).code).toBe(0)
  await f.pass(30)
  expect(f.exposed()).toBe('100%')
}, 60_000)

it('goes back again at each pass until the flag says that it is there', async () => {
  const f = await project()
  await f.pass()
  f.errors('9%')
  // The service accepts the change and keeps its percentage.
  const stuck = { EXPOSURE_FILE: join(f.temp, 'stuck') }
  writeFileSync(stuck.EXPOSURE_FILE, '10%')
  await f.bind(
    'flag.checkout',
    'cat "$EXPOSURE_FILE"',
    '--change',
    'echo "{flag} {percent}" >> "$TEMPLATE_RAN"',
  )
  await f.grant()
  await f.pass(1, stuck)
  const report = await f.pass(1, stuck)
  expect(f.asked()).toEqual(['checkout 10', 'checkout 0', 'checkout 0'])
  expect(report.factory.message).toContain('has to go back to 0%')
  writeFileSync(stuck.EXPOSURE_FILE, '0%')
  await f.pass(1, stuck)
  expect(f.run().rollout).toMatchObject({ pending: null, exposure: { percent: 0 } })
}, 60_000)

it.each(['no data', 'a source that fails', 'a failed deployment'])(
  'takes no step with %s',
  async (name) => {
    const f = await project()
    const file = join(f.temp, 'deployment.json')
    const failed = { statuses: [{ context: 'production', state: 'failure' }], check_runs: [] }
    writeFileSync(file, JSON.stringify(failed))
    const [env, reason] = {
      'no data': [{}, 'there is no number for'],
      'a source that fails': [{ ERROR_FILE: join(f.temp, 'missing') }, 'could not be read'],
      'a failed deployment': [{ FAKE_GH_DEPLOYMENT: file }, 'its deployment failed'],
    }[name] as [NodeJS.ProcessEnv, string]
    if (name === 'no data') f.errors('nothing yet')
    await f.pass(1, env)
    expect(f.asked()).toEqual([])
    expect(f.run().rollout.held?.reason).toContain(reason)
    expect(f.told().filter((line) => line.includes(reason))).toHaveLength(1)
  },
  60_000,
)

it('takes no step with a value that the person gave', async () => {
  const f = await project()
  await f.invoke(['config', 'bind', 'metric.errors', 'person', 'the dashboard', '--user'])
  await f.invoke(['learn', SLUG, '--redefine', 'errors', '--note', 'Only the dashboard has it.'])
  await f.pass()
  expect(f.run().rollout.held?.reason).toContain('needs a person')
  const said = await f.invoke(['learn', SLUG, '--metric', 'errors', '--value', '1%'])
  expect(said.code, said.err).toBe(0)
  await f.pass()
  expect([f.asked(), f.run().rollout.held?.reason]).toEqual([
    [],
    expect.stringContaining('needs a person'),
  ])
}, 60_000)

it('waits for a whole window of the numbers when it is longer than the time of a step', async () => {
  const f = await weekly()
  await f.pass()
  await f.pass(6 * 24)
  expect(f.exposed()).toBe('10%')
  await f.pass(25)
  expect(f.exposed()).toBe('50%')
}, 60_000)
