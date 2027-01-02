// The place that each correction gets around the queue, for every order that a person can set.
import { expect, it } from 'vitest'
import { goesLast, signalsFor } from '../../src/factory/work.js'
import { storedPolicy } from '../../src/policy/policy.js'
import { signalsPass } from '../../src/signals/pass.js'
import { reported, signalled } from './fixture.js'

it.each([
  ['after', 'none', { before: [], after: ['E-1', 'E-2'] }],
  ['before', 'none', { before: ['E-1', 'E-2'], after: [] }],
  ['urgent', 'none', { before: [], after: ['E-1', 'E-2'] }],
  ['urgent', 'people >= 50', { before: ['E-2'], after: ['E-1'] }],
])('puts the corrections %s the queue with the urgent rule %s', async (order, urgent, expected) => {
  const f = signalled()
  await f.bind()
  await f.set('signals.app-errors.when', 'people >= 5')
  await f.set('signals.app-errors.urgent', urgent)
  await f.set('queue-signals', order)
  f.prints([reported('E-1', { people: 40 }), reported('E-2', { people: 60 })])
  await f.must(
    ...['policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'planned'],
    ...['--signals', 'app-errors=2'],
  )
  const policy = storedPolicy(f.store, f.repo)
  if (!policy) throw new Error('no policy')
  await signalsPass(f.place, policy, f.env, f.time.now, [])
  const work = signalsFor({ ...f.place, io: { env: f.env } as never }, policy, f.time.now)
  const ids = (last: boolean) =>
    work
      .filter((entry) => goesLast(entry) === last)
      .map(({ item }) => item.id)
      .sort()
  expect({ before: ids(false), after: ids(true) }).toEqual(expected)
})
