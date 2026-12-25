// Whether a change helped its goal (#605). Pure, so every answer is a row of a table.
import type { GoalAmount, GoalMeasured, GoalReading, GoalTerms } from '../state/goals.js'
import { lessIsBetter } from './document.js'

export type GainResult = GoalMeasured['result']

/**
 * The guardrails go first: a number that moved by breaking something else is no gain. Reaching the
 * target counts too, even when what was left was smaller than the smallest gain.
 */
export function gainOf(
  { measure, gain }: Pick<GoalTerms, 'measure' | 'gain'>,
  before: GoalAmount | undefined,
  after: GoalReading,
): { result: GainResult; broken?: string[] } {
  const broken = after.guardrails.filter(({ met }) => met !== true).map(({ metric }) => metric)
  if (broken.length) return { result: 'guardrail', broken }
  const now = after.measure.value
  if (before?.value == null || now === null) return { result: 'no gain' }
  const moved = lessIsBetter(measure.target) ? before.value - now : now - before.value
  // A sum of decimals leaves a tail that no measure has.
  const helped = Number(moved.toPrecision(12))
  if (helped >= gain || (after.measure.met === true && helped > 0)) return { result: 'gain' }
  return { result: helped < 0 ? 'worse' : 'no gain' }
}
