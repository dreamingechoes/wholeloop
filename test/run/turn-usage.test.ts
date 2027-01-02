// A turn killed at a refusal is measured late, or counted in full, but never left out of the policy.
import { expect, it } from 'vitest'
import { reportLines } from '../../src/run/command.js'
import { held } from '../helpers/held.js'
import { fixture, idea } from './headless-fixture.js'
import { ready } from './review-fixture.js'

const grant = [
  'policy',
  'grant',
  '--without-walls',
  '--until',
  'planned',
  '--tokens',
  '500,1200',
  '--hours',
  '0.1,1',
]
const unmeasured = (usage: 'late' | 'never') => ({
  WHOLELOOP_TEST_RUN_MODE: 'permission',
  WHOLELOOP_TEST_RUN_USAGE: usage,
  WHOLELOOP_LATE_USAGE_MS: usage === 'late' ? '2000' : '300',
})

it('measures a client that records its usage after it was killed', async () => {
  const f = await fixture()
  await f.invoke(grant)
  const { result } = await f.invoke(idea, unmeasured('late'))
  expect(result.stop).toMatchObject({ reason: 'refused' })
  expect(result.turns).toEqual([expect.objectContaining({ tokens: 4 })])
  expect(result.turns[0]).not.toHaveProperty('allowance')
})

it('counts all a turn was allowed when its usage never appears, and only for its run', async () => {
  const f = await fixture()
  await f.invoke(grant)
  const { result } = await f.invoke(idea, unmeasured('never'))
  expect(result.stop).toMatchObject({ reason: 'refused' })
  expect(result.turns).toEqual([expect.objectContaining({ tokens: 500, allowance: true })])
  expect(reportLines(result)[1]).toContain(
    '500 output tokens, all it was allowed, because the client recorded no usage). The client refused npm test.',
  )
  // The run has nothing left. Another one still has its share of the day.
  const again = await f.invoke(['run', result.slug])
  expect(again.result.stop.message).toContain('The run reached its 500 output token limit.')
  const other = await f.invoke(['run', '--idea', 'Trim list names', '--type', 'fix'])
  expect(other.result.turns).toEqual([expect.objectContaining({ tokens: 4 })])
})

// Several conversations share the file, and a busy disk can take seconds for the write of one of them.
it('goes on when somebody else writes the records for longer than a second', async () => {
  const { f, slug } = await ready()
  const { ended } = await held(f.environment().OPENCODE_DB ?? '', 2500)
  const { result } = await f.invoke(['run', slug])
  expect(result.stop).toMatchObject({ reason: 'endpoint' })
  await ended
})

it('still stops when no turn of the client could be measured', async () => {
  const f = await fixture()
  await f.invoke(grant)
  // The client fails before it has a record store at all.
  const { result } = await f.invoke(idea, { WHOLELOOP_TEST_RUN_MODE: 'client' })
  expect(result.turns).toEqual([expect.objectContaining({ tokens: null })])
  const other = await f.invoke(['run', '--idea', 'Trim list names', '--type', 'fix'])
  expect(other).toMatchObject({
    code: 3,
    result: { message: 'The recorded output token cost is unavailable.' },
  })
})
