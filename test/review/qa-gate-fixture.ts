// A build that acceptance holds, and what its readers answer, shared by the loop and the decisions about it.
import { expect } from 'vitest'
import { minimum } from '../run/held-fixture.js'
import { ready } from '../run/review-fixture.js'
import { told } from './angles-fixture.js'
import { ok, replies } from './qa-fixture.js'

/** One answer about the criterion, with nothing else to say in either phase. */
export const evidence = (answer: typeof ok & { command?: string } = ok) => ({
  ...told({ correctness: { findings: [] }, tests: { findings: [] } }),
  WHOLELOOP_TEST_QA: JSON.stringify({
    ...replies,
    split: 'copy',
    criterion: 'copy',
    reader: { answers: [answer] },
    tests: {
      tests: [{ file: 'titles.test.js', mistake: 'A wrong delimiter.', evidence: 'No assertion.' }],
    },
  }),
})

/** An approved spec whose build has to pass acceptance and reach 10 in the review. */
export async function enabled(mode = 'on', rounds = 4) {
  const { f, slug } = await ready()
  await minimum(f)
  for (const [key, value] of Object.entries({
    qa: mode,
    'qa-rounds': rounds,
    'qa-readers': 1,
    'review-angles': 'correctness,tests',
    'review-minimum': 10,
  })) {
    const result = await f.invoke(['config', 'set', key, String(value), '--user'])
    expect(result.code, result.err + JSON.stringify(result.result).slice(0, 200)).toBe(0)
  }
  return { f, slug }
}
