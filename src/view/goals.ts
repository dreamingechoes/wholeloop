// Every agreed goal with the number that each attempt reached, for the page to draw (#605).
import { attemptsOf } from '../goal/attempts.js'
import { standingText, summaryOf } from '../goal/standing.js'
import type { GoalState } from '../state/goals.js'
import type { RunState } from '../state/run-state.js'
import type { ViewGoal } from './report.js'
import { lineOf } from './results.js'

/** A goal with its readings, or null when nothing was agreed yet. */
export function goalOf(
  goal: GoalState,
  {
    project,
    runs,
    now,
    patience,
    titleOf,
  }: {
    project: string
    runs: readonly RunState[]
    now: number
    patience: number
    titleOf: (run: RunState) => string
  },
): ViewGoal | null {
  const { agreed, readings, id, slug, ended } = goal
  // Until the person agrees it, nothing says that it is worth reaching.
  if (!agreed) return null
  const { terms } = agreed
  const { metric, target } = terms.measure
  const attempts = attemptsOf(goal, runs, titleOf)
  const summary = summaryOf(goal, attempts, now, patience)
  const first = readings[0]?.measure
  return {
    ...{ run: id, project, slug, goal: terms.goal, state: summary.state },
    says: standingText(summary),
    ...{ metric, target, start: first?.value ?? null },
    ...(first?.unit ? { unit: first.unit } : {}),
    line: lineOf(target, first ? { ...first, provenance: '' } : null),
    ...(summary.number ? { now: summary.number.value } : {}),
    ...(ended ? { ended: ended.reason } : {}),
    attempts: attempts.map(({ run, slug, title, result, after, text }) => ({
      ...{ run, slug, title, result, text },
      value: after?.value ?? null,
    })),
  }
}
