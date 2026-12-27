// A person ends a goal with the commands that end any other work (#604). Its last number is recorded
// with it, so that nobody has to measure again to know how far it got.

import { amountText } from '../metrics/value.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { requireRoot } from '../shared/root.js'
import { findGoal, type GoalState } from '../state/goals.js'
import { storeRoot } from '../state/location.js'
import { findRun } from '../state/runs.js'
import { appendEvent } from '../state/store.js'
import { summaryOf } from './standing.js'

interface Named {
  root: string
  store: string
  goal: GoalState
}

/** The goal of this name, when nothing else has it. */
export function namedGoal(io: Io, slug: string | undefined): Named | null {
  if (!slug) return null
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const goal = findRun(store, root, slug) ? null : findGoal(store, root, slug)
  return goal && { root, store, goal }
}

const numberText = (goal: GoalState): string => {
  const { metric, number } = summaryOf(goal)
  return metric && number ? `${metric} at ${amountText(number)}` : 'no number read'
}

function end({ root, store, goal }: Named, reason: 'done' | 'dropped', note?: string): string {
  if (!goal.ended || (reason === 'dropped' && goal.ended.reason !== 'dropped'))
    appendEvent(store, goal.id, root, {
      type: 'goal.ended',
      ...{ reason, number: summaryOf(goal).number ?? { value: null } },
      ...(note ? { note } : {}),
    })
  return numberText(goal)
}

/** End a goal that the person has enough of. Ending it twice keeps the first reason. */
export function finishGoal(named: Named, note?: string) {
  const { slug, phase, ended } = named.goal
  if (phase === 'proposed')
    throw new CliError(
      `${slug} is not agreed yet.`,
      EXIT.refused,
      `ask the person to agree it, or abandon it with wl drop ${slug} "<why>".`,
    )
  // What was said the first time is what the record has.
  const said = ended ? ended.note : note
  return { result: end(named, 'done', note), already: ended?.reason, note: said }
}

/** End a goal that is not wanted any more. */
export const dropGoal = (named: Named, reason: string) => ({
  result: end(named, 'dropped', reason),
  reason: named.goal.ended?.reason === 'dropped' ? (named.goal.ended.note ?? reason) : reason,
})
