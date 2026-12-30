// The person grants a ceiling before knowing which defaults the next change will need.
import { expect, it } from 'vitest'
import { storedPolicy } from '../../src/policy/policy.js'
import { fixture, idea } from './headless-fixture.js'
import { APPROVE, eventsOf, grant, only } from './recovery-fixture.js'

it('stops full on the old limit, keeps the checked plan and resumes after a new grant', async () => {
  const f = await fixture()
  await grant(f, 'planned', '--tokens', '4,100')
  const policy = () => storedPolicy(f.store, f.root)
  const before = policy()
  const first = await f.invoke([...idea, '--flow', 'full'])
  expect(first.result.stop, JSON.stringify(first)).toMatchObject({ reason: 'limit' })
  expect(first.result.stop.message).toContain('4 output tokens')
  const { slug } = only(f)
  const events = eventsOf(f)
  expect(events.map((e) => e.type)).toContain('plan.checked')
  expect(events.map((e) => e.type)).not.toContain('plan.approved')
  expect(only(f).planReviews?.gate?.minimum).toBe(8)
  expect(policy()).toEqual(before)
  const stopped = await f.invoke(['run', slug])
  expect(stopped.result.stop ?? stopped.result).toMatchObject({
    message: expect.stringContaining('4 output tokens'),
  })
  expect(eventsOf(f).filter((e) => e.type === 'plan.checked')).toHaveLength(1)
  await grant(f, 'planned')
  const again = await f.invoke(['run', slug])
  expect(again.result.stop).toMatchObject({ reason: 'person', step: 'plan' })
  expect(only(f).planReviews?.reviews.at(-1)?.passed).toBe(true)
  expect((await f.invoke(['run', slug, '--reply', APPROVE])).result.endpoint).toBe('planned')
  expect(eventsOf(f).filter((e) => e.type === 'plan.started')).toHaveLength(1)
  expect(eventsOf(f).filter((e) => e.type === 'plan.checked')).toHaveLength(1)
  expect(eventsOf(f).slice(0, events.length)).toEqual(events)
})
