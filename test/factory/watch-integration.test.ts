// A watch carries reviewed work into the integration branch once the person approves it.
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { watchFixture } from './watch-fixture.js'

const [firstTask] = QUEUE

it('integrates a pull request once the person answers its ready decision', async () => {
  const f = watchFixture()
  await configureFactory(f, [firstTask])
  await f.scripted(
    'policy',
    'grant',
    '--until',
    'integrated',
    '--integration',
    'review/queue',
    '--points',
    'spec,integrate',
  )
  const base = f.head()
  let next = ''
  const result = await f.watch([
    async () => {
      const { slug } = f.runFor('31')
      const [parked] = JSON.parse(await f.scripted('status', '--json')).parked
      expect(parked).toMatchObject({
        slug,
        kind: 'decision',
        url: expect.stringContaining('/pull/'),
      })
      next = parked.next
      // Only approval of the reviewed tree can be recorded here, never another sentence.
      expect((await f.command(['answer', slug, 'Looks fine'])).code).toBe(3)
      expect((await f.command(['answer', slug, 'approve'])).code).toBe(0)
    },
    f.stop,
  ])
  const run = f.runFor('31')
  expect(next).toContain(`wl answer ${run.slug} "approve"`)
  expect(result.report.items).toEqual([
    expect.objectContaining({ id: '31', endpoint: 'integrated' }),
  ])
  expect(result.report.escalations).toEqual([
    expect.objectContaining({ ended: { at: expect.any(String), how: 'answered' } }),
  ])
  expect(result.report.factory.integrationPullRequest).toContain('/pull/')
  expect(f.git('rev-parse', 'review/queue')).toBe(run.commit)
  expect(f.head()).toBe(base)
}, 30_000)
