// A policy that was given before somebody asked for a trial goes on (#688), and says so once.
import { expect, it } from 'vitest'
import { followed } from '../rollout/policy-fixture.js'

const project = followed()

it('goes on, and tells the person once that its trial is missing', async () => {
  const f = await project()
  await f.pass()
  const about = () => f.told().filter((line) => line.includes('ask for a good trial'))
  expect(about()).toEqual([])
  await f.invoke(['config', 'set', 'policy-rehearsal', 'require', '--user'])
  await f.pass(30)
  await f.pass(30)
  expect(about()).toHaveLength(1)
  expect(about()[0]).toContain('nobody has tried it here')
  // The flag went on with its steps meanwhile.
  expect(f.asked().length).toBeGreaterThan(0)
})
