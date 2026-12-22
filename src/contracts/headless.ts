// The same run record drives the headless report, status and factory summary.

import { policyRecord } from './policy.js'
import { array, literal, nullable, number, object, oneOf, optional, string } from './schema.js'
import { clientSession, strings } from './shared.js'

export const headlessStep = oneOf('plan', 'build', 'pull request')
export const headlessTurn = object({
  step: headlessStep,
  at: string,
  seconds: number,
  tokens: nullable(number),
  inputTokens: optional(nullable(number)),
  recorded: strings,
  /** The client's last message in a turn that did not finish its step, such as a question. */
  message: optional(string),
  refused: optional(literal(true)),
  /** The command the client refused in this turn. */
  denied: optional(string),
  /** The turn repeated a refused one with the rule it had missed. */
  corrected: optional(literal(true)),
  /** The controller died during the turn. A later one measured it from the client's own record. */
  interrupted: optional(literal(true)),
  session: optional(clientSession),
})
export const headlessStop = object({
  reason: oneOf('endpoint', 'refused', 'person', 'limit', 'client', 'timeout'),
  message: string,
  next: string,
  fingerprint: optional(string),
  step: optional(headlessStep),
})
/** When a controller was last known to work on a run it never finished, and at which step. */
export const headlessInterruption = object({ at: string, step: optional(headlessStep) })
export const headlessState = object({
  started: string,
  client: string,
  model: nullable(string),
  turns: array(headlessTurn),
  stop: optional(headlessStop),
  /** The turn in progress. */
  current: optional(object({ step: headlessStep, at: string })),
  /** Set when read, or once recovered: the controller is gone and the work waits to go on. */
  interrupted: optional(headlessInterruption),
  /** Set when read: a lock that does not say who holds it, for the person to look at. */
  lock: optional(string),
})
export const headlessReport = object({
  run: string,
  slug: string,
  endpoint: string,
  started: string,
  client: string,
  model: nullable(string),
  turns: array(headlessTurn),
  stop: headlessStop,
  decisions: array(policyRecord),
  pullRequest: nullable(string),
  warning: optional(string),
})
