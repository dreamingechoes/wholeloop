// How findings become a score, without running anything.
import { describe, expect, it } from 'vitest'
import { type AngleFinding, type AngleReview, resultOf, scoreOf } from '../../src/review/score.js'

const finding = (given: Partial<AngleFinding> = {}): AngleFinding => ({
  number: 1,
  file: 'sort.js',
  line: 3,
  note: 'It sorts text.',
  level: 'serious',
  verdict: 'confirmed',
  ...given,
})
const angle = (findings: AngleFinding[], given: Partial<AngleReview> = {}): AngleReview => ({
  angle: 'correctness',
  question: 'hash',
  client: 'opencode',
  model: null,
  refuter: { client: 'opencode', model: null },
  read: true,
  findings,
  turns: [],
  score: null,
  ...given,
})

describe('the score of an angle', () => {
  it.each<[string, AngleFinding[], number | null]>([
    ['no findings', [], 10],
    ['a serious one', [finding()], 5],
    ['an important one', [finding({ level: 'important' })], 8],
    [
      'a minor one, which needs no second look',
      [finding({ level: 'minor', verdict: undefined })],
      10,
    ],
    ['a refuted one', [finding({ verdict: 'refuted', reason: 'It is a number.' })], 10],
    ['one that nobody could judge', [finding({ verdict: 'unsure' })], 5],
    [
      'one outside the change, without a reason',
      [finding({ apart: true, verdict: undefined })],
      10,
    ],
    ['one outside the change, with its reason', [finding({ because: 'It is called now.' })], 5],
    ['more than it can lose', [finding(), finding(), finding(), finding()], 0],
    [
      'some of each',
      [finding(), finding({ level: 'important' }), finding({ verdict: 'refuted' })],
      3,
    ],
    ['one still without its second look', [finding({ verdict: undefined })], null],
  ])('with %s', (_name, findings, score) => {
    expect(scoreOf(angle(findings))).toBe(score)
  })

  it('has none until its reader finished', () => {
    expect(scoreOf(angle([], { read: undefined }))).toBeNull()
  })
})

it('puts the worst first, and counts apart what does not count', () => {
  const result = resultOf([
    angle([
      finding({ level: 'important' }),
      finding({ number: 2, level: 'minor', verdict: undefined }),
      finding({ number: 3, verdict: 'refuted' }),
    ]),
    angle([finding(), finding({ number: 2, apart: true, verdict: undefined })], { angle: 'tests' }),
  ])
  expect(result).toMatchObject({
    state: 'complete',
    scores: [
      { angle: 'correctness', score: 8 },
      { angle: 'tests', score: 5 },
    ],
    findings: [
      { number: 1, angle: 'tests', level: 'serious' },
      { number: 2, angle: 'correctness', level: 'important' },
    ],
    leftOut: { minor: 1, refuted: 1, apart: 1 },
  })
})

it('is incomplete while an angle has no answer', () => {
  const result = resultOf([angle([]), angle([], { angle: 'tests', read: undefined })])
  expect(result.state).toBe('incomplete')
  expect(result.scores[1]).toEqual({ angle: 'tests', score: null })
})
