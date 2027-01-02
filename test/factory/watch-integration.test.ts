// A watch carries reviewed work into the integration branch once the person approves it.
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { watchFixture } from './watch-fixture.js'

const [firstTask, secondTask] = QUEUE

it('integrates a pull request once the person answers its ready decision', async () => {
  const f = watchFixture()
  // The second one waits for the first, and is taken in the pass that integrates it.
  await configureFactory(f, [{ ...secondTask, blockedBy: [31] }, firstTask])
  await f.scripted(
    'policy',
    'grant',
    '--without-walls',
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
      const queue = JSON.parse(await f.scripted('factory', 'next', '--json'))
      expect(queue).toMatchObject({
        next: [],
        left: [{ id: '32', reason: 'waits for 31' }],
        merges: [{ url: parked.url, frees: ['32'] }],
        started: [{ id: '31', slug }],
      })
      expect(await f.scripted('status')).toContain(
        `Nothing in the queue can start before a merge. Look first at:\n  ${parked.url}, which frees 32`,
      )
      // Only approval of the reviewed tree can be recorded here, never another sentence.
      expect((await f.command(['answer', slug, 'Looks fine'])).code).toBe(3)
      expect((await f.command(['answer', slug, 'approve'])).code).toBe(0)
    },
    f.stop,
  ])
  const run = f.runFor('31')
  expect(next).toContain(`wl answer ${run.slug} "approve"`)
  expect(result.report.items).toHaveLength(2)
  expect(result.report.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: '31', endpoint: 'integrated' }),
      expect.objectContaining({
        ...{ id: '32', endpoint: 'draft' },
        chosen: 'place 1 in the queue, what it waited for is done: 31',
      }),
    ]),
  )
  expect(result.report.factory.watch).toMatchObject({ pass: 2 })
  expect(result.report.escalations).toContainEqual(
    expect.objectContaining({ ended: { at: expect.any(String), how: 'answered' } }),
  )
  expect(result.report.factory.integrationPullRequest).toContain('/pull/')
  expect(f.git('rev-parse', 'review/queue')).toBe(run.commit)
  expect(f.head()).toBe(base)
})
