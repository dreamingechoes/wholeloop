// What wl goal prints.

import { goalAmount, goalCheck, goalReport, goalSummary, goalTerms } from '../goal.js'
import { array, literal, nullable, object, oneOf, optional, string } from '../schema.js'
import { heard, strings } from '../shared.js'
import { run } from './common.js'

export const goalOutputs = {
  'wholeloop/goal-start@1': object({
    ...run,
    document: string,
    sections: array(oneOf('Goal', 'Measure', 'Guardrails', 'Limits')),
    guidance: nullable(string),
  }),
  'wholeloop/goal-check@1': goalCheck,
  'wholeloop/goal-approve@1': object({
    ...run,
    hash: string,
    terms: goalTerms,
    number: goalAmount,
    heard,
    /** The goal was agreed before, with these terms. */
    already: optional(literal(true)),
    next: string,
  }),
  'wholeloop/goal@1': goalReport,
  'wholeloop/goal-allow@1': object({ ...run, attempt: string, paths: strings, next: string }),
  'wholeloop/goals@1': object({ goals: array(goalSummary) }),
}
