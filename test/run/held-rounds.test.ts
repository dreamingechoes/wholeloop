// What a later round of a build with a minimum reads, and what it can still hold back (#566).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { asked, heard, told } from '../review/angles-fixture.js'
import { corrections, FOUND, type found, held, more, rounds } from './held-fixture.js'

type Held = Awaited<ReturnType<typeof found>>['f']
/** Twelve lines, so that the first one of the file is no longer next to what changes after them. */
const LONG = Array.from({ length: 12 }, (_, index) => `// line ${index}`).join('\n')
const CODE = JSON.stringify([{ code: LONG }, { code: '// the last line' }, { code: '// more' }])
const NEXT = { level: 'serious', file: 'titles.js', line: 8, note: 'This line is wrong.' }
const LATE = { level: 'important', file: 'titles.js', line: 1, note: 'The name says nothing.' }
const SMALL = { level: 'minor', file: 'titles.js', line: 1, note: 'It could be shorter.' }
const [YES, NO] = [
  ['confirmed', 'It happens.'],
  ['refuted', 'It is gone.'],
]
/** The one from before is solved, and what this round found is confirmed. */
const FIRST = { 1: NO }
const readers = (f: Held, name: string) => heard(f).filter(({ angle }) => angle === name)
const started = async () => {
  const { f, slug } = await held()
  await f.invoke(['config', 'set', 'review-rounds', '4', '--user'])
  await more(f)
  return { f, slug }
}

it('leaves a content angle waiting, and holds nothing back for what comes late', async () => {
  const { f, slug } = await started()
  const { result } = await f.invoke(['run', slug], {
    WL_TEST_HELD: CODE,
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
    WL_TEST_HELD: CODE,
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

it('finds what a correction broke for an angle that waited, also after an interruption', async () => {
  const { f, slug } = await started()
  const env = {
    WL_TEST_HELD: CODE,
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
