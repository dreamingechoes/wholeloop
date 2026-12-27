// The approved steps of a rollout, for the board that shows them and for the rollout that takes them.
import type { Rollout } from './prd-fields.js'

/**
 * The percentage of an entry condition that only asks for the step before, as in `5% exit met`, or
 * null. Nobody has to confirm that one, because its answer is already recorded.
 */
export const derivedExit = (text: string) => /^(\d+(?:\.\d+)?)% exit met$/i.exec(text.trim())

/**
 * The step where a rollout is and the next one, counted from 1. Both are null when the exposure is
 * not one of the approved steps, because then nobody can say which comes next.
 */
export function stepNumbers(plan: Rollout, percent: number | null) {
  if (percent === null) return { step: null, next: null }
  const exact = plan.steps.findIndex(({ exposure }) => exposure === percent)
  if (exact < 0 && percent !== 0) return { step: null, next: null }
  return {
    step: exact < 0 ? null : exact + 1,
    next: exact + 1 < plan.steps.length ? exact + 2 : null,
  }
}
