// The board of a launch: what the team follows between two decisions, taken from the approved plan.
import { array, nullable, number, object, oneOf, optional, string } from './schema.js'

const line = { value: nullable(number), unit: optional(string) }

export const boardMetric = object({
  metric: string,
  kind: oneOf('adoption', 'guardrail'),
  baseline: object({
    ...line,
    /** A number that was read and one that a person declared are never shown alike. */
    label: oneOf(
      'measured',
      'declared',
      'inherited',
      'unverified',
      'none by construction',
      'not instrumented',
      'unavailable',
    ),
    on: optional(string),
  }),
  target: object({
    text: string,
    /** Where its line goes. A relative target has none until the baseline has a number. */
    ...line,
    limit: optional(oneOf('at least', 'at most')),
  }),
  window: string,
  closingRule: string,
  /** The integration point that reads it, and never the command behind that point. */
  source: string,
  /** Who reads it, when no tool does, and the last value they gave. */
  reader: optional(string),
  reading: optional(object({ ...line, on: string })),
})

export const board = object({
  title: string,
  goal: string,
  metrics: array(boardMetric),
  flag: optional(string),
  marks: array(object({ on: string, exposure: number, decision: oneOf('widen', 'rollback') })),
  next: optional(object({ exposure: number, when: optional(string) })),
  decisions: object({ days: array(number), after: oneOf('full exposure', 'the merge') }),
})

export const boardDestination = object({
  channel: oneOf('command', 'client-tool', 'repository-skill', 'person'),
  source: string,
})

/** Fingerprints of the parts that can change after the team has its board. */
export const boardContent = object({ plan: string, baselines: string, steps: string })

const evidence = oneOf('observed', 'declared by the person')

export const recordedBoard = object({
  destination: string,
  url: optional(string),
  evidence: optional(evidence),
  at: optional(string),
  content: optional(boardContent),
  /** Text for a person or a skill. It is no proof that the board has it. */
  prepared: optional(object({ file: string, content: boardContent })),
})

export const boardStanding = object({
  slug: string,
  url: nullable(string),
  evidence: optional(evidence),
  behind: array(string),
  file: optional(string),
  command: string,
})
