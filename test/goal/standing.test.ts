// Every way in which a goal ends, and what its numbers have to be first (#604).
import { describe, expect, it } from 'vitest'
import { middle, numberOf } from '../../src/goal/measure.js'
import { type Attempt, endOf, standingText, summaryOf } from '../../src/goal/standing.js'
import type { MetricDefinition } from '../../src/state/events.js'
import type { GoalNumber, GoalReading, GoalState } from '../../src/state/goals.js'

const AGREED = '2026-12-25T10:00:00.000Z'
const NOW = Date.parse('2027-01-10T10:00:00.000Z')
const definition = (metric: string, target: string): MetricDefinition => ({
  ...{ metric, target, window: null, closingRule: null, plannedBaseline: null },
  binding: { point: `metric.${metric}`, channel: 'command', source: `cat ${metric}` },
})
const number = (metric: string, value: number | null, met: boolean | null): GoalNumber => ({
  ...{ metric, value, met, target: 'at most 200', channel: 'command', evidence: 'observed' },
  state: value === null ? 'failed' : 'value',
})
const reading = (value: number | null, met: boolean | null, guarded = true): GoalReading => ({
  at: AGREED,
  measure: number('page-weight', value, met),
  guardrails: [number('page-errors', guarded ? 0 : 1, guarded)],
})

function goal(readings: GoalReading[], parts: Partial<GoalState> = {}): GoalState {
  return {
    ...{ id: 'run', repo: '/project', slug: 'lighter-home', goal: 'A light page', phase: 'open' },
    agreed: {
      ...{ hash: 'h', at: AGREED, heard: 'yes' },
      terms: {
        goal: 'A light page',
        measure: definition('page-weight', 'at most 200'),
        guardrails: [definition('page-errors', 'at most 0')],
        ...{ read: 'on each commit', gain: 5, attempts: 3, until: '2027-02-01' },
      },
    },
    ...{
      readings,
      read: [],
      since: AGREED,
      patience: AGREED,
      lastSession: null,
      updatedAt: AGREED,
    },
    ...parts,
  }
}
/** One attempt a day after the goal was agreed, in the order of the results. */
const tried = (...results: Attempt['result'][]): Attempt[] =>
  results.map((result, day) => ({
    ...{ slug: `attempt-${day}`, result },
    at: new Date(Date.parse(AGREED) + (day + 1) * 86_400_000).toISOString(),
  }))

const far = reading(412, false)
describe('endOf', () => {
  it.each<[string, GoalReading[], Attempt[], number, ReturnType<typeof endOf>]>([
    ['goes on', [far], [], NOW, null],
    ['is met', [far, reading(190, true)], tried('gain'), NOW, 'met'],
    ['is met on its last day and later', [far, reading(190, true)], [], NOW * 2, 'met'],
    ['is not met with a broken guardrail', [far, reading(190, true, false)], [], NOW, null],
    ['is not met by a number that failed', [far, reading(null, null)], [], NOW, null],
    ['is not met once a later change spoils it', [reading(190, true), far], [], NOW, null],
    ['has its date behind', [far], [], Date.parse('2027-02-03'), 'past its date'],
    ['has its date behind and a change open', [far], tried('open'), NOW * 2, 'past its date'],
    ['has no attempts left', [far], tried('gain', 'none', 'gain'), NOW, 'no more attempts'],
    ['waits for the last attempt', [far], tried('gain', 'gain', 'open'), NOW, null],
    ['makes no progress', [far], tried('none', 'none'), NOW, 'no progress'],
    ['has one attempt without a gain', [far], tried('gain', 'none'), NOW, null],
    ['has a gain in between', [far], tried('none', 'gain'), NOW, null],
  ])('%s', (_name, readings, attempts, now, end) => {
    expect(endOf(goal(readings), attempts, now)).toBe(end)
  })

  it('forgets the attempts without a gain once the person says to go on', () => {
    const state = goal([far], { patience: '2027-01-05T00:00:00.000Z' })
    expect(endOf(state, tried('none', 'none'), NOW)).toBeNull()
  })

  it('needs an agreement', () => {
    const { agreed: _agreed, ...rest } = goal([far])
    expect(endOf(rest, [], NOW * 2)).toBeNull()
  })
})

it('says where a goal is and how it ended, with its last number', () => {
  const state = goal([far, reading(318, false), reading(null, null)])
  expect(standingText(summaryOf(state, tried('gain'), NOW))).toBe(
    'page-weight: 318, from 412. The goal is at most 200. 1 of 3 attempts, until 2027-02-01.',
  )
  const over = summaryOf(state, tried('none', 'none'), NOW)
  expect(over).toMatchObject({ state: 'ended', ended: 'no progress', number: { value: 318 } })
  expect(standingText(over)).toBe(
    'Ended with no progress. page-weight: 318, from 412. The goal was at most 200. 2 of 3 attempts.',
  )
})

it.each([
  [[412], 412],
  [[430, 410, 420], 420],
  [[1, 2], 1.5],
  [[0.1, 0.2], 0.15],
])('takes the middle of %j', (values, expected) => {
  expect(middle(values)).toBe(expected)
})

describe('numberOf', () => {
  const kilobytes = (value: number) => ({ value: { value, unit: 'KB' } })
  const down = definition('page-weight', 'down 20%')
  const before = { measure: { ...number('page-weight', 400, false), unit: 'KB' }, guardrails: [] }

  it('compares a relative target with the number that was agreed first', () => {
    expect(numberOf(down, [kilobytes(330)], before).met).toBe(false)
    expect(numberOf(down, [kilobytes(310)], before).met).toBe(true)
    // Without one, this is the first, and nothing went down yet.
    expect(numberOf(down, [kilobytes(310)], undefined).met).toBe(false)
  })

  it('has no number when any time of it failed, or gave another unit', () => {
    const failed = { state: 'failed', detail: 'its command exited 1' } as const
    expect(numberOf(down, [kilobytes(330), failed], before)).toMatchObject({
      ...{ value: null, state: 'failed', met: null },
    })
    expect(numberOf(down, [kilobytes(330), { value: { value: 1 } }], before)).toMatchObject({
      ...{ state: 'no data', detail: 'it gave KB and then no unit for the same files' },
    })
  })
})
