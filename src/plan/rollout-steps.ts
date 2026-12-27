// The approved steps of a rollout, for the board that shows them and for the rollout that takes them.
import type { Rollout } from './prd-fields.js'

export const derivedExit = (text: string) => /^(\d+(?:\.\d+)?)% exit met$/i.exec(text.trim())

export function stepNumbers(plan: Rollout, percent: number | null) {
  if (percent === null) return { step: null, next: null }
  const exact = plan.steps.findIndex(({ exposure }) => exposure === percent)
  if (exact < 0 && percent !== 0) return { step: null, next: null }
  return {
    step: exact < 0 ? null : exact + 1,
    next: exact + 1 < plan.steps.length ? exact + 2 : null,
  }
}
