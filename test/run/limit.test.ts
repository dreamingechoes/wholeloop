// The end of a day's allowance asks a run to wait, and its own limit is for the person to raise (#568).
import { expect, it } from 'vitest'
import type { Policy } from '../../src/policy/policy.js'
import { limitProblem, resumesAt, withShare } from '../../src/run/limit.js'

const policy = {
  ...{ runs: 3, tokens: { run: 400, day: 1000 }, seconds: { run: 60, day: 600 } },
} as Policy
const now = Date.parse('2026-12-01T15:00:00.000Z')
const usage = (current: [number | null, number], day: [number | null, number], runs = 1) => ({
  current: { tokens: current[0], seconds: current[1] },
  day: { runs, tokens: day[0], seconds: day[1] },
})
const MIDNIGHT = '2026-12-02T00:00:00.000Z'
const NOW = '2026-12-01T15:00:00.000Z'

it.each([
  ['the tokens of the run', usage([400, 1], [500, 1]), null],
  ['the time of the run', usage([1, 60], [500, 60]), null],
  ['a run and a day at once', usage([400, 1], [1000, 1]), null],
  ['a run that nobody could measure', usage([null, 1], [null, 1]), null],
  ['the tokens of the day', usage([339, 1], [1000, 1]), MIDNIGHT],
  ['the time of the day', usage([1, 20], [500, 600]), MIDNIGHT],
  ['the runs of the day', usage([1, 1], [1, 1], 4), MIDNIGHT],
  ['its part of the tokens', usage([100, 1], [600, 1]), NOW],
  ['its part of the time', usage([1, 20], [600, 100]), NOW],
])('knows what ended a run: %s', (_name, used, resumes) => {
  const shared = withShare(policy, { tokens: 100, seconds: 20 })
  expect(resumesAt(shared, used, now)).toBe(resumes)
})

it('names the limit that ended it, and never the part of a day as one of the run', () => {
  const shared = withShare(policy, { tokens: 339, seconds: 60 })
  expect(limitProblem(shared, usage([339, 1], [1000, 1]), now)).toEqual({
    problem:
      'The day reached its 1000 output token limit. The limit of the run itself was not reached.',
    resumes: MIDNIGHT,
  })
  expect(limitProblem(shared, usage([339, 1], [900, 1]), now)?.problem).toContain(
    "The run used the part of the day's allowance that it was given.",
  )
  expect(limitProblem(shared, usage([400, 1], [900, 1]), now)).toEqual({
    problem: 'The run reached its 400 output token limit.',
  })
  expect(limitProblem(shared, usage([10, 1], [900, 1]), now)).toBeNull()
})
