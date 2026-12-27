// What wl discover prints.

import { keptForecast } from '../forecast.js'
import { startGuide } from '../guides.js'
import {
  angleFound,
  angleRead,
  briefCount,
  briefResults,
  checkCost,
  checkResultFields,
  doneWithout,
  placeFields,
  researchAngle,
  researchAngleFields,
  researchSources,
} from '../research.js'
import { array, literal, nullable, number, object, oneOf, optional, string } from '../schema.js'
import { strings } from '../shared.js'
import { budgetStanding, run } from './common.js'

export const discoverOutputs = {
  'wholeloop/discover-angles@1': object({
    ...run,
    angles: array(researchAngle),
    /** Questions of the team or of the person that apply only sometimes, and nobody decided yet. */
    undecided: array(object({ angle: string, about: string, when: string, source: string })),
    next: string,
  }),
  'wholeloop/discover-run@1': object({
    ...run,
    angles: array(
      object({
        ...researchAngleFields,
        outcome: oneOf('findings', 'nothing', 'failed', 'waiting'),
        /** Why only the session of the person can ask its source. */
        session: optional(string),
      }),
    ),
    spent: nullable(number),
    budget: number,
    changedCheckout: optional(literal(true)),
    next: string,
  }),
  'wholeloop/discover-finding@1': object({ ...run, ...angleFound }),
  'wholeloop/discover-read@1': object({ ...run, ...angleRead }),
  'wholeloop/discover-check@1': object({
    ...run,
    next: string,
    reason: optional(string),
    spent: nullable(number),
    budget: number,
    standing: budgetStanding,
  }),
  'wholeloop/discover-finish@1': object({
    ...run,
    brief: string,
    spent: nullable(number),
    budget: number,
    standing: budgetStanding,
    /** What the last check said about what is still in the brief. */
    results: optional(briefResults),
    sources: optional(researchSources),
    without: optional(array(doneWithout)),
    found: optional(briefCount),
    next: string,
  }),
  'wholeloop/discover-result@1': object({
    ...run,
    ...checkResultFields,
    /** Present for the second look at one angle, where the check has its name. */
    angle: optional(string),
  }),
  'wholeloop/discover-start@1': object({
    ...run,
    guide: optional(startGuide),
    site: optional(string),
    brief: string,
    sections: array(oneOf('Question', 'Answer', 'Findings', 'Unknowns')),
    budget: number,
    guidance: nullable(string),
    /** What a research usually costs. Null when there is not enough to compare. */
    usually: optional(nullable(keptForecast)),
    /** Present when a place is bound, or when the question leaves one out. */
    sources: optional(array(object({ ...placeFields, unreachable: optional(string) }))),
    required: optional(strings),
    /** Present when each source is asked by its own reader, with the questions of every research. */
    angles: optional(
      object({
        max: number,
        standing: array(
          object({
            angle: string,
            about: string,
            source: string,
            question: string,
            when: optional(string),
            file: string,
          }),
        ),
      }),
    ),
  }),
  'wholeloop/discover-ask@1': object({
    ...run,
    source: string,
    /** Null when the place did not answer. */
    answer: nullable(string),
    /** The answer was longer than what is kept of it. */
    cut: optional(literal(true)),
    problem: optional(string),
    next: string,
  }),
  'wholeloop/discover-verify@1': object({
    ...run,
    check: string,
    ...checkCost.properties,
    results: briefResults,
    sameModel: optional(literal(true)),
    changedCheckout: optional(literal(true)),
    problem: optional(string),
    next: string,
  }),
}
