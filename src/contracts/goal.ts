// A goal is agreed once and read many times, so what was agreed and each reading cross the log, the
// output of the commands and the page with the same fields (#603, #604).
import { clientToolBinding } from './integrations.js'
import { clientToolCall, definitionFields, metricBinding, metricState } from './metrics.js'
import {
  array,
  boolean,
  nullable,
  number,
  object,
  oneOf,
  optional,
  string,
  union,
} from './schema.js'

export const goalRead = oneOf('on each commit', 'after each release')
const definition = object({
  ...definitionFields,
  binding: union(metricBinding, clientToolBinding),
})

/** Everything that a new agreement is needed for. */
export const goalTerms = object({
  goal: string,
  measure: definition,
  guardrails: array(definition),
  read: goalRead,
  gain: number,
  /** Absent when it is written without one, and then it is in the unit of the measure. */
  gainUnit: optional(string),
  attempts: number,
  /** The last day, as YYYY-MM-DD. */
  until: string,
})

export const goalAmount = object({ value: nullable(number), unit: optional(string) })

/** One metric of a goal, read as many times as the moment allows. The middle value counts. */
export const goalNumber = object({
  metric: string,
  target: string,
  value: nullable(number),
  unit: optional(string),
  state: metricState,
  channel: oneOf('command', 'person', 'client-tool'),
  evidence: oneOf('observed', 'declared by the person', 'unavailable'),
  /** Every value, for a metric that was read more than once. */
  readings: optional(array(number)),
  detail: optional(string),
  /** Null when the value cannot be compared with its target. */
  met: nullable(boolean),
  call: optional(clientToolCall),
})

export const goalReading = object({
  at: string,
  /** The commit that was measured. Absent for a goal that is read after each release. */
  commit: optional(string),
  measure: goalNumber,
  guardrails: array(goalNumber),
})

export const goalEnd = oneOf(
  'met',
  'no more attempts',
  'past its date',
  'no progress',
  'done',
  'dropped',
)

/** A goal in one line, the same in its own command, in wl status and in the page. */
const summary = {
  run: string,
  slug: string,
  goal: string,
  state: oneOf('proposed', 'open', 'ended'),
  /** Absent until its measure could be read once. */
  metric: optional(string),
  target: optional(string),
  read: optional(goalRead),
  number: optional(goalAmount),
  /** The first number, once there is a later one. */
  from: optional(goalAmount),
  attempts: optional(object({ used: number, limit: number })),
  until: optional(string),
  ended: optional(goalEnd),
  note: optional(string),
}
export const goalSummary = object(summary)

export const goalCheck = object({
  ...{ run: string, slug: string },
  /** Whether the person can agree it as it is. */
  ready: boolean,
  terms: goalTerms,
  reading: goalReading,
  /** What is different from the terms agreed before, for a goal that has some. */
  changed: optional(array(string)),
  /** Metrics bound to a tool that is not in the settings of the client. */
  unconnected: optional(array(string)),
  next: string,
})

export const goalReport = object({
  ...summary,
  /** The last time that its numbers were read. */
  reading: optional(goalReading),
  /** What the document or the bindings say now and nobody agreed yet. */
  changed: optional(array(string)),
  /** Why the number of today could not be read. */
  problem: optional(string),
  next: string,
})
