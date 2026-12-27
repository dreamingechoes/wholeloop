// A goal is agreed once and read many times, so what was agreed and each reading cross the log, the
// output of the commands and the page with the same fields (#603, #604).
import { clientToolBinding } from './integrations.js'
import { clientToolCall, definitionFields, metricBinding, metricState } from './metrics.js'
import {
  array,
  boolean,
  literal,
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
  /** What the measure is made of. An attempt that changes any of it stops for the person (#605). */
  files: optional(array(object({ path: string, id: string }))),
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

/** The goal that a change works for, and what it moved before its commit (#605). */
export const goalLink = object({ run: string, slug: string })
/** The same for the plan that starts it, with the policy that did when it was the factory (#606). */
const origin = { run: string, slug: string, policy: optional(string) }
export const goalOrigin = object(origin)

/**
 * The goal that a run is an attempt of, as the state of the run keeps it, with the moment it
 * started.
 */
export const goalRun = object({ ...origin, at: string })
export const goalResult = oneOf('gain', 'no gain', 'worse', 'guardrail')
export const goalMeasured = object({
  ...{ goal: goalLink, result: goalResult },
  /** The commit that the attempt started from, and the files that were checked. */
  ...{ before: goalReading, after: goalReading },
  /** The guardrails that broke. */
  broken: optional(array(string)),
})
/** Why an attempt says nothing yet. Neither is counted as no gain. */
export const goalUnmeasured = object({
  goal: goalLink,
  kind: oneOf('failed', 'measure changed'),
  /** What to correct, or what the attempt changed of the measure. */
  detail: string,
})

/** One change that was made for a goal, in the order in which they started. */
export const goalAttempt = object({
  ...{ run: string, slug: string, title: string, at: string },
  /** `unknown` for one that ended before anything could be measured. */
  result: oneOf('open', 'gain', 'none', 'unknown'),
  before: optional(goalAmount),
  after: optional(goalAmount),
  /** Where it is, or why it was not proposed. */
  text: string,
  /** A pull request showed it to the person. */
  proposed: boolean,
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
  /** It was met, and a later change of the default branch took that back. */
  spoiled: optional(literal(true)),
}
export const goalSummary = object(summary)

/** How many attempts at a goal a policy lets the factory start, for what the person saw then (#606). */
export const goalGrant = object({
  ...{ goal: string, run: string },
  /** Fingerprint of the terms that were agreed. Others need a new grant. */
  agreed: string,
  /** In any seven days. */
  limit: number,
})
export const goalUse = object({
  ...{ goal: string, limit: number, started: number },
  /** The attempt that has to end first. */
  waiting: optional(string),
  /** Why the factory starts nothing else for it. */
  stopped: optional(string),
  standing: optional(goalSummary),
})

export const goalCheck = object({
  ...{ run: string, slug: string },
  /** Whether the person can agree it as it is. */
  ready: boolean,
  terms: goalTerms,
  reading: goalReading,
  /** What is different from the terms agreed before, for a goal that has some. */
  changed: optional(array(string)),
  /** Files that the commands read and an attempt can change. */
  reads: optional(array(string)),
  /** Metrics bound to a tool that is not in the settings of the client. */
  unconnected: optional(array(string)),
  next: string,
})

export const goalReport = object({
  ...summary,
  /** The last time that its numbers were read. */
  reading: optional(goalReading),
  history: optional(array(goalAttempt)),
  /** What the document or the bindings say now and nobody agreed yet. */
  changed: optional(array(string)),
  /** Why the number of today could not be read. */
  problem: optional(string),
  next: string,
})
