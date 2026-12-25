// What a later round of a build with a minimum reads, and what it can still hold back (#566).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { asked, told } from '../review/angles-fixture.js'
import { corrections, FOUND, rounds } from './held-fixture.js'
import { CODE, FIRST, LATE, NEXT, NO, readers, SMALL, started, YES } from './held-rounds-fixture.js'

it('leaves a content angle waiting, and holds nothing back for what comes late', async () => {
  const { f, slug } = await started()
  const { result } = await f.invoke(['run', slug], {
    WHOLELOOP_TEST_HELD: CODE,
    ...told({
      correctness: { rounds: [[FOUND], [NEXT], [LATE]] },
      'correctness/refute': { verdictRounds: [YES, FIRST, NO] },
      tests: { rounds: [[SMALL], []] },
    }),
  })
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  expect(rounds(f)).toMatchObject([
    { passed: false, aside: [SMALL] },
    { passed: false, scores: [{ score: 5 }, { score: 10, kept: true, waits: true }] },
    { passed: true, scores: [{ score: 10 }, { score: 10 }], findings: [] },
  ])
  // It read twice in three rounds, and the second time it saw both corrections.
  expect(readers(f, 'tests')).toHaveLength(2)
  expect(asked(f).lastIndexOf('tests')).toBeGreaterThan(asked(f).lastIndexOf('correctness/refute'))
  const last = readers(f, 'tests')[1].prompt
  expect(last).toContain('since-tests.diff has only what is different since then')
  expect(last).toContain(`- titles.js:1, minor: ${SMALL.note}`)
  // Nobody checked what came late, and what was small is no longer there.
  expect(rounds(f)[2]?.aside.filter(({ why }) => why !== 'refuted')).toEqual([
    { ...LATE, angle: 'correctness', why: 'apart', late: true },
  ])
  expect(corrections(f)[1].brief).toContain(`- titles.js:1 (tests): ${SMALL.note}`)
  expect(corrections(f)[1].prompt).toContain('The findings without a number hold nothing back.')
  const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
  expect(body).toContain('| tests | 10 | 10 | 10 (waited) | 10 |')
  expect(body).toContain('1 finding about the change that came late, for whoever reviews it')
  expect(body).toContain(LATE.note)
  expect(body).not.toContain(SMALL.note)
}, 15_000)

it('still holds a build back for what the correction causes, and for a serious problem', async () => {
  const { f, slug } = await started()
  const because = 'The last line changed what the name means.'
  const { result } = await f.invoke(['run', slug], {
    WHOLELOOP_TEST_HELD: CODE,
    ...told({
      correctness: {
        rounds: [
          [FOUND],
          [NEXT],
          [
            { ...LATE, because },
            { ...FOUND, note: 'New.' },
          ],
        ],
      },
      'correctness/refute': { verdictRounds: [YES, FIRST, FIRST] },
    }),
  })
  expect(result.endpoint).toBe('planned')
  expect(rounds(f)[2]?.findings.map(({ note }) => note)).toEqual(['New.', LATE.note])
  const judged = readers(f, 'correctness/refute')[2].prompt
  expect(judged).toContain(`the finding says that the correction causes it: ${because}`)
  expect(readers(f, 'tests')).toHaveLength(1)
}, 15_000)
