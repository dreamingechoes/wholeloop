// A later round finds what a correction broke for an angle that waited (#566).
import { expect, it } from 'vitest'
import { told } from '../review/angles-fixture.js'
import { FOUND, rounds } from './held-fixture.js'
import { CODE, NEXT, NO, readers, started, YES } from './held-rounds-fixture.js'

it('finds what a correction broke for an angle that waited, also after an interruption', async () => {
  const { f, slug } = await started()
  const env = {
    WHOLELOOP_TEST_HELD: CODE,
    ...told({
      correctness: { rounds: [[FOUND], []] },
      'correctness/refute': { verdictRounds: [YES, NO] },
      tests: { rounds: [[], [NEXT], [NEXT], [NEXT], []] },
      'tests/refute': { silent: 2, verdictRounds: [YES, YES, YES, NO] },
    }),
  }
  const stopped = await f.invoke(['run', slug], env)
  expect(stopped.result.stop).toMatchObject({ reason: 'client' })
  expect(stopped.result.stop.message).toContain('No answer from tests.')
  expect(rounds(f)).toHaveLength(1)
  const { result } = await f.invoke(['run', slug], env)
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  expect(rounds(f)).toMatchObject([
    { passed: false },
    { passed: false, findings: [{ angle: 'tests', note: NEXT.note }] },
    { passed: true },
  ])
  // The others had answered, so only the one without an answer was asked again.
  expect(readers(f, 'correctness')).toHaveLength(3)
}, 15_000)
