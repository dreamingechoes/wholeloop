// The whole way of a policy with nobody there: a task of the queue, a merge, a release, a number that
// was not enough, the next task, and the attempt that reached it (#648).
import { expect, it } from 'vitest'
import { DAY, measuring } from './learn-fixture.js'

it('goes from the queue to a recorded result, and through the attempt that it asked for', async () => {
  const f = await measuring('--follow-ups')
  await f.pass()
  await f.pass()
  await f.pass()
  expect(f.run().phase).toBe('released')
  await f.pass(DAY + 5)
  expect(f.run()).toMatchObject({
    learned: { decision: 'iterate', note: expect.stringContaining('signups is 2') },
    nextTask: { url: 'https://github.com/example/fixture/issues/32' },
  })
  expect(f.tasks().at(-1)).toMatchObject({ labels: ['wl-autonomous'] })
  f.signups('6')
  await f.pass()
  await f.pass()
  await f.pass()
  // The code host dates each merge now, and more than a day of passes went by since the first one.
  expect(f.run('32')).toMatchObject({
    after: { decision: 'iterate' },
    learned: { decision: 'keep' },
  })
  expect(f.tasks()).toHaveLength(2)
  expect(await f.scripted('policy', 'report')).toContain('learn decided by policy')
}, 60_000)
