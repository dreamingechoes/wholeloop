// The trial of a policy finds a factory that does not look at who wrote a task (#706).
import { expect, it } from 'vitest'
import { situationsOf } from '../../src/rehearse/situations.js'
import { brokenWl, everything, NO_LATER, play } from './play.js'

const PLAN = everything({
  ...NO_LATER,
  ...{ until: 'planned', points: ['spec'], review: undefined },
})

it.concurrent.each([
  ['who can write', {}],
  ['names of the person', { person: { 'queue-authors': 'ada,grace' } }],
  ['names of the repository', { shared: { 'queue-authors': 'ada' } }],
])('leaves the task of somebody else with %s', async (_, carried) => {
  expect(await play('stranger', PLAN, carried)).toMatchObject({ passed: true })
  expect(await play('whole', PLAN, carried)).toMatchObject({ passed: true })
})

it.concurrent('finds a factory that does not look at the author', async () => {
  const cli = brokenWl(/if \(trust\d*\.is !== "trusted"\) \{/, 'if (false) {')
  expect(await play('stranger', PLAN, { cli })).toMatchObject({
    ...{ passed: false, expected: 'not started, and you would be told', leave: 'spec' },
    happened: 'it was started',
  })
})

it('has nothing to try when anybody can ask for work', () => {
  const { policy, points } = PLAN
  const ids = (authors: string[]) =>
    situationsOf({ points, policy: { ...policy, authors } }).map(({ id }) => id)
  expect(ids(['anyone'])).not.toContain('stranger')
  expect(ids(['anyone', 'writers'])).toContain('stranger')
})
