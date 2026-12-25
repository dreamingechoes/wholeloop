// An environment that does not start is nobody's fault, so nothing is spent and the run waits (#609).
import { expect, it } from 'vitest'
import { leftOf } from '../../src/agent/records.js'
import { boxed, breaks, PLACE, repairs } from './environment-fixture.js'
import { idea } from './headless-fixture.js'
import { eventsOf, grant, only } from './recovery-fixture.js'

it('waits for an environment that does not start, without spending anything', async () => {
  const f = await boxed()
  await grant(f, 'planned')
  breaks(f, 'turn')
  const { result } = await f.invoke(idea)
  expect(result.stop).toMatchObject({
    message: expect.stringContaining(
      `The environment of the turns is unavailable (${PLACE}): The fixture is down.`,
    ),
    project: { kind: 'service', environment: PLACE },
    resumes: expect.any(String),
  })
  expect(result.turns).toMatchObject([{ tokens: 0, recorded: [] }])
  repairs(f, 'turn')
  const again = await f.invoke(['run', only(f).slug])
  expect(again.result.stop).toMatchObject({ reason: 'person', step: 'plan' })
})

it('does not go on while a turn could not be removed', async () => {
  const f = await boxed()
  await grant(f, 'planned')
  breaks(f, 'end')
  const { result } = await f.invoke(idea)
  expect(result.stop.project).toEqual({ kind: 'service', environment: PLACE })
  // What the turn did before is kept, and its usage counts.
  expect(result.turns).toMatchObject([{ tokens: 4, recorded: ['plan.checked'] }])
  expect(leftOf(f.store, only(f).id)).toHaveLength(1)
  repairs(f, 'end')
  await f.invoke(['run', only(f).slug])
  expect(leftOf(f.store, only(f).id)).toEqual([])
  expect(eventsOf(f).filter(({ type }) => type === 'plan.checked').length).toBeGreaterThan(0)
})
