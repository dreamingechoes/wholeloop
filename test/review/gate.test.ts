// What a review has to reach, what each angle reads again, and when another round makes no sense.
import { describe, expect, it } from 'vitest'
import type { Angle } from '../../src/review/angles.js'
import {
  type GateReview,
  gateOf,
  lastReading,
  lookOf,
  type ReviewGate,
  roundOf,
  standingOf,
  stayed,
  turnOfWaiting,
  waitsFor,
} from '../../src/review/gate.js'
import { gateMarkdown } from '../../src/review/gate-lines.js'
import type { AngleFinding, AngleReview } from '../../src/review/score.js'

const angle = (name: string, when?: string[]): Angle => ({
  ...{ name, about: name, question: '?', source: 'repository' },
  ...(when ? { when } : {}),
})
const found = (name: string, level: 'serious' | 'important' = 'serious', line = 1) => ({
  ...{ file: 'titles.js', line, note: `${name} ${line}`, angle: name, level },
})
const review = (more: Partial<GateReview> = {}): GateReview => ({
  ...{ review: 'r1', round: 1, tree: 't1', base: 'b', passed: false, aside: [], answers: [] },
  scores: ['tests', 'security'].map((name) => ({
    ...{ angle: name, score: name === 'tests' ? 5 : 10, minimum: 10 },
    ...{ client: 'opencode', model: null },
  })),
  findings: [found('tests')],
  ...more,
})
const gate = (more: Partial<ReviewGate> = {}): ReviewGate => ({
  ...{ minimum: 10, from: 'user', rounds: 3, used: 0, reviews: [] },
  angles: [
    { angle: 'tests', minimum: 10 },
    { angle: 'security', minimum: 10 },
  ],
  ...more,
})

describe('the minimum of a build', () => {
  const both = ['tests', 'security']
  it.each([
    ['nobody asks', [{}, {}], null],
    ['only an angle has one', [{ angles: { tests: 8 } }, {}], null],
    ['the person asks', [{}, { minimum: 9 }], [9, 'user', 9, 9]],
    ['the repository asks for more', [{ minimum: 10 }, { minimum: 7 }], [10, 'repository', 10, 10]],
    ['the person asks for more', [{ minimum: 7 }, { minimum: 9 }], [9, 'user', 9, 9]],
    ['an angle needs less', [{}, { minimum: 10, angles: { tests: 8 } }], [10, 'user', 8, 10]],
    [
      'the person lowers what the repository asks',
      [{ minimum: 10 }, { minimum: 10, angles: { tests: 2 } }],
      [10, 'repository', 10, 10],
    ],
    [
      'the file of the repository needs more',
      [{ angles: { tests: 10 } }, { minimum: 6 }],
      [6, 'user', 10, 6],
    ],
  ])('when %s', (_name, [repository, user], expected) => {
    const result = gateOf(
      [
        { from: 'repository', angles: {}, ...repository },
        { from: 'user', angles: {}, ...user },
      ],
      both,
      3,
    )
    expect(
      result && [result.minimum, result.from, ...result.angles.map(({ minimum }) => minimum)],
    ).toEqual(expected)
  })
})

describe('what an angle does in the next round', () => {
  const ui = ['src/ui/**']
  const answers = [{ finding: 1, reason: 'It is asked for.' }]
  it.each([
    ['reads everything the first time', angle('tests'), undefined, ['titles.js'], undefined, []],
    ['reads everything when it is new', angle('extra'), review(), ['titles.js'], undefined, []],
    [
      'reads everything when it had no answer',
      angle('tests'),
      review({
        scores: [
          { ...{ angle: 'tests', score: null, minimum: 10 }, client: 'opencode', model: null },
        ],
      }),
      ['titles.js'],
      undefined,
      [],
    ],
    ['reads what changed after it passed', angle('security'), review(), ['a.js'], 'changes', []],
    [
      'keeps its score when nothing changed',
      angle('security'),
      review({ answers }),
      [],
      'kept',
      [],
    ],
    [
      'keeps its score when its files did not change',
      angle('security', ui),
      review(),
      ['titles.js'],
      'kept',
      [],
    ],
    [
      'judges what was corrected and reads the rest',
      angle('tests'),
      review(),
      ['titles.js'],
      'changes',
      [[undefined, undefined]],
    ],
    [
      'judges an answer without reading anything',
      angle('tests'),
      review({ answers }),
      [],
      'answers',
      [['It is asked for.', undefined]],
    ],
    [
      'judges an answer about files that did not change',
      angle('tests', ui),
      review({ answers }),
      ['titles.js'],
      'answers',
      [['It is asked for.', undefined]],
    ],
    [
      'judges nothing that nobody answered or touched',
      angle('tests', ui),
      review(),
      ['titles.js'],
      'kept',
      [[undefined, 'confirmed']],
    ],
  ] as const)('%s', (_name, one, before, changed, look, findings) => {
    const result = lookOf(one, before, changed)
    expect(result.look).toBe(look)
    expect(result.findings.map(({ carried, verdict }) => [carried?.answer, verdict])).toEqual(
      findings,
    )
  })
})

describe('what a round says', () => {
  const finding = (more: Partial<AngleFinding> = {}): AngleFinding => ({
    ...{ number: 1, file: 'titles.js', line: 1, note: 'x', level: 'important' },
    verdict: 'confirmed',
    ...more,
  })
  const answer = (findings: AngleFinding[], more: Partial<AngleReview> = {}): AngleReview => ({
    ...{ angle: 'tests', question: 'q', client: 'opencode', model: null, turns: [] },
    ...{ refuter: { client: 'opencode', model: null }, read: true, findings, score: null },
    ...more,
  })
  const at = { review: 'r2', tree: 't2', base: 'b' }
  const old = { carried: {} }

  it.each([
    ['passes with nothing open', gate(), [], true, undefined],
    ['passes with only a minor one', gate(), [finding({ level: 'minor' })], true, undefined],
    ['goes on after the first', gate(), [finding()], false, undefined],
    [
      'passes at a lower minimum of the angle',
      gate({ angles: [{ angle: 'tests', minimum: 8 }] }),
      [finding()],
      true,
      undefined,
    ],
    [
      'goes on when it closed one of two',
      gate({ used: 1 }),
      [finding({ ...old, verdict: 'refuted' }), finding(old)],
      false,
      undefined,
    ],
    ['stops when it closed none', gate({ used: 1 }), [finding(old)], false, 'no progress'],
    [
      'stops when it closed none, whoever else came',
      gate({ used: 1 }),
      [finding({ ...old, verdict: 'unsure' }), finding()],
      false,
      'no progress',
    ],
    [
      'goes on when a new change after a pass has new findings',
      gate({ used: 0 }),
      [finding()],
      false,
      undefined,
    ],
    [
      'stops at the last one',
      gate({ used: 2 }),
      [finding({ ...old, verdict: 'refuted' }), finding()],
      false,
      'rounds',
    ],
    ['stops at once with a single round', gate({ rounds: 1 }), [finding()], false, 'rounds'],
  ] as const)('%s', (_name, held, findings, passed, stopped) => {
    const result = roundOf(held, [answer([...findings])], at)
    expect([result.passed, result.stopped]).toEqual([passed, stopped])
    expect(result.round).toBe(held.used + 1)
  })

  it('keeps apart what holds nothing back, with the reason', () => {
    const { findings, aside, scores } = roundOf(
      gate(),
      [
        answer([
          finding({ note: 'open' }),
          finding({ note: 'small', level: 'minor' }),
          finding({ note: 'wrong', verdict: 'refuted', reason: 'See line 3.' }),
          finding({ note: 'old', apart: true }),
        ]),
        answer([], { angle: 'security', look: 'kept' }),
      ],
      at,
    )
    expect(findings.map(({ note }) => note)).toEqual(['open'])
    expect(aside.map(({ note, why, reason }) => [note, why, reason])).toEqual([
      ['small', 'minor', undefined],
      ['wrong', 'refuted', 'See line 3.'],
      ['old', 'apart', undefined],
    ])
    expect(scores).toMatchObject([{ score: 8 }, { score: 10, kept: true }])
  })
})

describe('what a build needs before its commit', () => {
  const passed = review({ passed: true, findings: [] })
  const accepted = { review: 'r1', tree: 't1', note: 'It is fine.', at: '2026-12-01' }
  it.each([
    ['a review at first', gate(), 't1', false, 'review'],
    ['nothing after one that passed', gate({ reviews: [passed] }), 't1', true, 'passed'],
    ['another for other files', gate({ reviews: [passed] }), 't2', false, 'review'],
    ['nothing when only its base moved', gate({ reviews: [passed] }), 't2', true, 'passed'],
    ['a correction', gate({ reviews: [review()] }), 't1', false, 'correct'],
    ['a review of the correction', gate({ reviews: [review()] }), 't2', false, 'review'],
    [
      'a review of an answer',
      gate({ reviews: [review({ answers: [{ finding: 1, reason: 'No.' }] })] }),
      't1',
      false,
      'review',
    ],
    [
      'the person once it stopped',
      gate({ reviews: [review()], stopped: 'rounds' }),
      't2',
      false,
      'stopped',
    ],
    [
      'nothing once the person accepted',
      gate({ reviews: [review()], accepted }),
      't1',
      false,
      'passed',
    ],
    [
      'a review of what came after the person accepted',
      gate({ reviews: [review()], accepted }),
      't2',
      false,
      'review',
    ],
  ] as const)('needs %s', (_name, held, tree, same, standing) => {
    expect(standingOf(held, tree, same)).toBe(standing)
  })
})

describe('the angles that wait for the others', () => {
  const one = (name: string, more: Partial<AngleReview> = {}): AngleReview => ({
    ...{ angle: name, question: 'q', client: 'other', model: 'new', turns: [] },
    ...{ refuter: { client: 'opencode', model: null }, findings: [], score: null },
    ...more,
  })
  const open = {
    ...{ number: 1, file: 'a.js', line: 1, note: 'x', level: 'important' as const },
    verdict: 'confirmed' as const,
  }
  const waiting = one('security', { waits: { client: 'opencode', model: null }, look: 'changes' })
  const score = (value: number | null) => ({
    ...{ angle: 'security', score: value, minimum: 10, client: 'opencode', model: null },
  })

  it.each([
    ['one with nothing to correct', gate(), 'changes', [], score(10), true],
    ['one below its minimum', gate(), 'changes', [], score(8), false],
    ['one with something open', gate(), 'changes', [open], score(10), false],
    ['one with no answer yet', gate(), 'changes', [], score(null), false],
    ['one that has nothing to read', gate(), 'kept', [], score(10), false],
    ['one without a minimum', undefined, 'changes', [], score(10), false],
  ] as const)('are decided for %s', (_name, held, look, findings, known, waits) => {
    const looked = { look, findings: [...findings] }
    expect(Boolean(waitsFor(held, 'security', looked, known).waits)).toBe(waits)
  })

  it.each([
    ['wait while another has no answer', [one('tests')], 'wait'],
    ['read once every other one passed', [one('tests', { read: true })], 'read'],
    ['read when nobody else is left', [], 'read'],
    ['stay when another did not pass', [one('tests', { read: true, findings: [open] })], 'stay'],
  ] as const)('%s', (_name, others, expected) => {
    expect(turnOfWaiting(gate(), [...others, waiting])).toBe(expected)
  })

  it('keep the score and the reviewer of their last reading', () => {
    const kept = stayed({
      ...waiting,
      small: [{ file: 'a.js', line: 2, note: 'y', level: 'minor' }],
    })
    const round = roundOf(gate(), [kept], { review: 'r2', tree: 't2', base: 'b' })
    expect(round.scores).toEqual([{ ...score(10), kept: true, waits: true }])
    expect(round.aside).toMatchObject([{ note: 'y', why: 'minor', angle: 'security' }])
    const last = lastReading([review(), { ...round, answers: [] } as GateReview], 'security')
    expect(last?.review).toBe('r1')
  })
})

describe('the small findings in a pull request', () => {
  const small = { file: 'a.js', line: 1, note: 'Small.', angle: 'tests', why: 'minor' as const }
  const passed = { passed: true, round: 2, findings: [] }
  it.each([
    ['are the ones that are left', { whole: true as const }, false],
    ['are all of them in an earlier record', {}, true],
  ])('%s', (_name, more, shown) => {
    const reviews = [review({ aside: [small] }), review({ ...passed, ...more })]
    const text = gateMarkdown(gate({ reviews }), 't1').join('\n')
    expect(text.includes('Small.')).toBe(shown)
  })
})
