// An idea must record the choice before a client can spend a turn.
import { expect, it } from 'vitest'
import { fixture, idea } from './headless-fixture.js'
import { eventsOf, grant, only } from './recovery-fixture.js'

it.each(['light', 'full'])(
  'takes %s only for this idea and keeps explicit choices',
  async (flow) => {
    const f = await fixture()
    await grant(f, 'planned')
    await f.invoke(['config', 'set', 'flow', flow === 'full' ? 'light' : 'full', '--shared'])
    await f.invoke(['config', 'set', 'plan-minimum', 'none', '--user'])
    const started = await f.invoke([...idea, '--flow', flow])
    expect(started.result).toHaveProperty('slug')
    expect(eventsOf(f)[0]).toMatchObject({ type: 'plan.started', flow })
    expect(only(f)).toMatchObject({ flow })
    expect(only(f).planReviews?.gate).toBeUndefined()
    const shown = await f.invoke(['flow'])
    expect(shown.result.flow).toBe(flow === 'full' ? 'light' : 'full')
  },
)

it('pins the full minimum at the first event and keeps a team score', async () => {
  const f = await fixture()
  await grant(f, 'planned')
  await f.invoke(['config', 'set', 'plan-minimum', '9', '--shared'])
  await f.invoke(['config', 'set', 'plan-minimum', '6', '--user'])
  await f.invoke([...idea, '--flow', 'full'])
  expect(eventsOf(f)[0]).toMatchObject({ flow: 'full', gate: { minimum: 9, from: 'repository' } })
})

it('rejects unknown values before it creates a change', async () => {
  const f = await fixture()
  await grant(f, 'planned')
  const invalid = await f.invoke([...idea, '--flow', 'medium'])
  expect(invalid.code).toBe(2)
  expect(JSON.stringify(invalid.result)).toContain('light or full')
})

it('refuses another choice before recording a turn or consuming an answer', async () => {
  const f = await fixture()
  await grant(f, 'planned')
  const first = await f.invoke(idea)
  const { slug } = only(f)
  const before = eventsOf(f)
  const refused = await f.invoke(['run', slug, '--flow', 'full', '--reply', 'A new choice'])
  expect(refused.code).toBe(3)
  expect(refused.result.message).toContain('flow light')
  expect(eventsOf(f)).toEqual(before)
  const same = await f.invoke(['run', slug, '--flow', 'light'])
  expect(same.result.slug).toBe(first.result.slug)
  expect(only(f).flow).toBe('light')
})
