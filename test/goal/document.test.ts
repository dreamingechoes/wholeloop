// What a goal needs before anything is measured (#604). Each refusal says what to do about it.
import { describe, expect, it } from 'vitest'
import {
  changedTerms,
  lessIsBetter,
  measureHash,
  readGoal,
  termsHash,
} from '../../src/goal/document.js'
import type { Binding } from '../../src/integrations/bindings.js'
import type { GoalTerms } from '../../src/state/goals.js'
import { goalText } from './goal-text.js'

const NOW = Date.parse('2026-12-25T10:00:00.000Z')
const command = (name: string): Binding => ({
  ...{ point: `metric.${name}`, channel: 'command', source: `cat ${name}` },
})
const BOUND = [command('page-weight'), command('page-errors')]
const read = (text: string, bindings: readonly Binding[] = BOUND) => readGoal(text, bindings, NOW)

describe('readGoal', () => {
  it('reads the four sections into what the person agrees', () => {
    expect(read(goalText({ until: 'Until: 2027-02-01' }))).toEqual({
      problems: [],
      terms: {
        goal: 'The home page weighs less than 200 KB, because half of the visits come from a phone.',
        measure: {
          ...{ metric: 'page-weight', target: 'at most 200', binding: BOUND[0] },
          ...{ window: null, closingRule: null, plannedBaseline: null },
        },
        guardrails: [
          {
            ...{ metric: 'page-errors', target: 'at most 0', binding: BOUND[1] },
            ...{ window: null, closingRule: null, plannedBaseline: null },
          },
        ],
        ...{ read: 'on each commit', gain: 5, attempts: 5, until: '2027-02-01' },
      },
    })
  })

  it.each<[string, Parameters<typeof goalText>[0]]>([
    ['list marks', { read: '- **Read:** After each release.', gain: '* Smallest gain: 5 KB' }],
    ['no guardrail', { guardrails: 'None' }],
    ['the last day', { until: 'Until: 2026-12-25' }],
  ])('takes %s', (_name, parts) => {
    expect(read(goalText(parts)).problems).toEqual([])
  })

  it.each<[string, Parameters<typeof goalText>[0], readonly Binding[], string]>([
    ['no goal', { goal: '' }, BOUND, 'Say in ## Goal what should be true'],
    ['a wish', { measure: '' }, BOUND, 'A goal needs a number that wl can read. Add one line'],
    [
      'a measure for a person to judge',
      { measure: '- [ ] It feels fast — checked by the person' },
      BOUND,
      'The measure needs one number',
    ],
    [
      'two numbers',
      {
        measure:
          '- [ ] Light — checked by metric "page-weight" at most 200\n- [ ] Quick — checked by metric "page-errors" at most 0',
      },
      BOUND,
      'Move the others to ## Guardrails.',
    ],
    [
      'a target in words',
      { measure: '- [ ] Light — checked by metric "page-weight" as low as possible' },
      BOUND,
      'page-weight has a target that wl cannot read: "as low as possible".',
    ],
    ['no moment', { read: '' }, BOUND, '"Read: on each commit" for what a command measures'],
    ['another moment', { read: 'Read: every Monday' }, BOUND, 'Say in ## Measure when'],
    ['no smallest gain', { gain: '' }, BOUND, 'such as "Smallest gain: 5"'],
    ['a gain of nothing', { gain: 'Smallest gain: 0' }, BOUND, 'such as "Smallest gain: 5"'],
    [
      'no binding',
      {},
      [command('page-errors')],
      'metric.page-weight is not bound, so nothing can read it. Bind it with wl config bind metric.page-weight command "<command>".',
    ],
    [
      'a guardrail with no binding',
      {},
      [command('page-weight')],
      'metric.page-errors is not bound',
    ],
    [
      'a binding that was turned off',
      {},
      [{ point: 'metric.page-weight', channel: 'none', source: '' }, command('page-errors')],
      'metric.page-weight is not bound',
    ],
    [
      'a person who reads a commit',
      {},
      [
        { point: 'metric.page-weight', channel: 'person', source: 'the report' },
        command('page-errors'),
      ],
      'metric.page-weight is read by a person, and a commit needs a command',
    ],
    [
      'a guardrail without a number',
      { guardrails: '- [ ] Nothing breaks — checked by the person' },
      BOUND,
      'A guardrail needs one number',
    ],
    [
      'a guardrail in prose',
      { guardrails: 'Nothing breaks.' },
      BOUND,
      'Write each guardrail as a line of its own, or None',
    ],
    [
      'the measure as its own guardrail',
      { guardrails: '- [ ] Light — checked by metric "page-weight" at most 900' },
      BOUND,
      'page-weight is there twice.',
    ],
    ['no attempts', { attempts: '' }, BOUND, 'such as "Attempts: 5"'],
    ['attempts without an end', { attempts: 'Attempts: many' }, BOUND, 'such as "Attempts: 5"'],
    ['no last day', { until: '' }, BOUND, 'such as "Until: 2027-02-01"'],
    ['a day that does not exist', { until: 'Until: 2027-02-30' }, BOUND, 'Say in ## Limits'],
    ['a date in the past', { until: 'Until: 2026-12-24' }, BOUND, '2026-12-24 is in the past.'],
    ['a gap', { goal: '<What should be true>' }, BOUND, 'Goal still contains a <placeholder>'],
  ])('refuses %s, with what to do', (_name, parts, bindings, message) => {
    const { terms, problems } = read(goalText(parts), bindings)
    expect(terms).toBeNull()
    expect(problems.join('\n')).toContain(message)
  })
})

const terms = (parts = {}, bindings?: readonly Binding[]) =>
  read(goalText(parts), bindings).terms as GoalTerms

it.each<[string, Parameters<typeof goalText>[0], readonly Binding[], string[], boolean]>([
  ['nothing', {}, BOUND, [], true],
  [
    'its command',
    {},
    [{ ...command('page-weight'), source: 'echo 1' } as Binding, command('page-errors')],
    ['how the measure is read'],
    false,
  ],
  [
    'its target',
    { measure: '- [ ] Light — checked by metric "page-weight" at most 300' },
    BOUND,
    ['its target'],
    false,
  ],
  ['a guardrail', { guardrails: 'None' }, BOUND, ['the guardrails'], false],
  ['a limit', { attempts: 'Attempts: 8' }, BOUND, ['the limits'], true],
  ['its reason', { goal: 'A light page.' }, BOUND, ['the goal'], true],
])('sees a change of %s', (_name, parts, bindings, changed, sameNumber) => {
  const now = terms(parts, bindings)
  expect(changedTerms(terms(), now)).toEqual(changed)
  expect(termsHash(now) === termsHash(terms())).toBe(!changed.length)
  // Its first number and its count of attempts go on only while the number means the same.
  expect(measureHash(now) === measureHash(terms())).toBe(sameNumber)
})

it.each([
  ['at most 200', true],
  ['down 20%', true],
  ['at least 40%', false],
  ['up 10%', false],
])('knows which way is better for %s', (target, less) => {
  expect(lessIsBetter(target)).toBe(less)
})
