// Decides whether a guide ships, with the rule that was written before the first run (#584).

export interface Run {
  task: string
  guide: string
  /** Small or large, as the person who measures named it. */
  size: 'small' | 'large'
  model: string
  attempt: number
  finished: boolean
  stop: string
  /** The hidden checks that passed, out of those that the task has. */
  passed: number
  checks: number
  failed: readonly string[]
  /** What the reviewer found and a second look did not refute. Null when the review did not finish. */
  serious: number | null
  findings: number | null
  /** Everything that the model read, with what the provider had in its cache. */
  input: number | null
  output: number | null
  seconds: number
}

const total = (runs: readonly Run[], of: (run: Run) => number | null) =>
  runs.reduce<number | null>((sum, run) => {
    const value = of(run)
    return sum === null || value === null ? null : sum + value
  }, 0)

export const totals = (runs: readonly Run[]) => ({
  runs: runs.length,
  finished: runs.filter(({ finished }) => finished).length,
  passed: total(runs, ({ passed }) => passed) ?? 0,
  checks: total(runs, ({ checks }) => checks) ?? 0,
  // A change that does not exist has nothing to review, and already counts as not finished.
  serious: total(runs, ({ finished, serious }) => (finished ? serious : 0)),
  findings: total(runs, ({ finished, findings }) => (finished ? findings : 0)),
  input: total(runs, ({ input }) => input),
  output: total(runs, ({ output }) => output),
  seconds: total(runs, ({ seconds }) => seconds) ?? 0,
})
export type Totals = ReturnType<typeof totals>

export interface Condition {
  says: string
  met: boolean
}

const known = (a: number | null, b: number | null, holds: (a: number, b: number) => boolean) =>
  a !== null && b !== null && holds(a, b)

/** Pure. What could not be measured counts as not met, because a doubtful result is a no. */
export function conditions(name: 'short' | 'detailed', own: Totals, standard: Totals): Condition[] {
  const complete = { says: 'Every run was made', met: own.runs > 0 && own.runs === standard.runs }
  const finishes = {
    says: 'It finishes at least as many tasks',
    met: own.finished >= standard.finished,
  }
  if (name === 'short')
    return [
      complete,
      finishes,
      { says: 'It passes at least as many hidden checks', met: own.passed >= standard.passed },
      {
        says: 'It has no more serious findings',
        met: known(own.serious, standard.serious, (a, b) => a <= b),
      },
      {
        says: 'It uses fewer input tokens, or finishes more',
        met: own.finished > standard.finished || known(own.input, standard.input, (a, b) => a < b),
      },
    ]
  return [
    complete,
    finishes,
    {
      says: 'It passes more hidden checks, or has fewer findings',
      met: own.passed > standard.passed || known(own.findings, standard.findings, (a, b) => a < b),
    },
    {
      says: 'It uses at most 25% more output tokens',
      met: known(own.output, standard.output, (a, b) => a <= b * 1.25),
    },
  ]
}

export const ships = (found: readonly Condition[]) => found.every(({ met }) => met)
