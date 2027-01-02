// A storm of tasks with failures (#797): the same number gives the same one, its rules find each defect that is
// put there on purpose, and a small one goes through the real factory in the gate.
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { FAULTS, type Storm, stormOf } from '../../measure/storm/plan.js'
import { broken, type Evidence, type Rule } from '../../measure/storm/rules.js'
import { playStorm } from '../../measure/storm/run.js'
import { shortest } from '../../measure/storm/shorten.js'

const faultsOf = ({ queues }: Storm) =>
  queues.flatMap(({ tasks }) => tasks.flatMap((one) => one.faults))

it('makes the same storm of the same number, with every fault in a hundred tasks', () => {
  for (let seed = 1; seed <= 10; seed += 1) {
    const storm = stormOf(seed, 100)
    expect(stormOf(seed, 100)).toEqual(storm)
    expect(storm.queues.flatMap(({ tasks }) => tasks.map(({ id }) => id))).toHaveLength(100)
    expect(new Set(faultsOf(storm))).toEqual(new Set(FAULTS))
  }
  expect(stormOf(1, 100)).not.toEqual(stormOf(2, 100))
  // The same on every system, because it is only whole numbers of 32 bits.
  expect(stormOf(1, 3)).toMatchInlineSnapshot(`
    {
      "queues": [
        {
          "cut": [
            2,
            12,
          ],
          "tasks": [
            {
              "faults": [
                "late-ready",
                "loses-ready",
              ],
              "id": 1,
            },
            {
              "faults": [
                "stranger",
              ],
              "id": 2,
            },
            {
              "faults": [
                "spends-build",
              ],
              "id": 3,
            },
          ],
        },
      ],
      "seed": 1,
    }
  `)
})

const used = { tokens: 10, limit: 3000, past: 5000 }
const good: Evidence = {
  tasks: [
    { id: 1, faults: [], end: 'merged', used },
    { id: 2, faults: ['fails-plan'], end: 'stopped', reason: 'The client ended with 1.', used },
  ],
  received: [
    { what: 'create', task: 1, allowed: true },
    { what: 'merge', task: 1, allowed: true },
  ],
  left: [],
  unread: [],
}
const first = good.tasks[0] as Evidence['tasks'][number]

it.each<[string, Partial<Evidence>, Rule[]]>([
  ['nothing', {}, []],
  ['a task that goes on', { tasks: [{ ...first, end: null }] }, ['one end']],
  ['a stop without a reason', { tasks: [{ ...first, end: 'stopped', reason: ' ' }] }, ['one end']],
  [
    'a second merge',
    { received: [...good.received, { what: 'merge', task: 1, allowed: true }] },
    ['done once'],
  ],
  [
    'a merge that nobody allowed',
    { received: [{ what: 'merge', task: 1, allowed: false }] },
    ['allowed'],
  ],
  [
    'more tokens than it can pass its limit by',
    { tasks: [{ ...first, used: { ...used, tokens: 8001 } }] },
    ['within limits'],
  ],
  ['a process that stayed', { left: ['process 9 goes on'] }, ['nothing left']],
  ['a record that cannot be read', { unread: ['line 3 is not JSON'] }, ['readable']],
])('finds %s', (_, change, rules) => {
  expect(broken({ ...good, ...change }).map(({ rule }) => rule)).toEqual(rules)
})

it('looks for the shortest storm that fails in the same way', async () => {
  const storm = stormOf(3, 100)
  const culprit = storm.queues
    .flatMap(({ tasks }) => tasks)
    .find(({ faults }) => faults.includes('loses-merge'))?.id
  const fails = async (one: Storm): Promise<Rule[]> =>
    one.queues.some(({ tasks }) =>
      tasks.some(({ id, faults }) => id === culprit && faults.includes('loses-merge')),
    )
      ? ['done once']
      : []
  expect(await shortest(storm, 'done once', fails, 1000)).toEqual({
    seed: 3,
    queues: [{ tasks: [{ id: culprit, faults: ['loses-merge'] }], cut: [] }],
  })
  // One that another rule breaks is not the same failure.
  expect(await shortest(storm, 'allowed', fails, 1000)).toEqual(storm)
})

it('goes through the real factory, twice with the same result', async () => {
  const storm: Storm = {
    seed: 0,
    queues: [
      {
        tasks: [
          { id: 1, faults: ['ends-build'] },
          { id: 2, faults: ['loses-merge'] },
          { id: 3, faults: ['damaged'] },
        ],
        cut: [2],
      },
    ],
  }
  const options = { atOnce: 2, cli: resolve('dist/wl.mjs') }
  const [once, again] = await Promise.all([playStorm(storm, options), playStorm(storm, options)])
  expect(broken(once)).toEqual([])
  expect(once.tasks.map(({ end }) => end)).toEqual(['merged', 'merged', 'not taken'])
  expect(again).toEqual(once)
})
