// How far a policy carries what the factory found by itself, for every reach that it can have.
import { expect, it } from 'vitest'
import { type Policy, policyForRun } from '../../src/policy/policy.js'

const ALL = ['spec', 'result', 'ready', 'integrate']
const own = { signal: { signal: {} }, routine: { maintenance: {} } }

it.each([
  ['planned', 1, null, 1],
  ['built', 2, null, 2],
  ['draft', 2, null, 2],
  ['ready', 3, null, 2],
  ['integrated', 4, 'review/queue', 2],
])(
  'goes no further than a draft under a policy that reaches %s',
  (until, points, integration, left) => {
    const policy = { until, integration, points: ALL.slice(0, points) } as unknown as Policy
    for (const run of Object.values(own)) {
      const limited = policyForRun(policy, run as never)
      expect(limited).toEqual({
        until: ['ready', 'integrated'].includes(until) ? 'draft' : until,
        integration: null,
        points: ALL.slice(0, left),
      })
    }
    // An item of the queue keeps all that the person granted.
    expect(policyForRun(policy, {})).toEqual(policy)
    // So does an attempt at a goal, which the person agreed too.
    expect(policyForRun(policy, { goalOf: {} } as never)).toEqual(policy)
  },
)
