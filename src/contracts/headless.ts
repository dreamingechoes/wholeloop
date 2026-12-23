// The same run record drives the headless report, status and factory summary.

import { policyRecord } from './policy.js'
import { array, literal, nullable, number, object, oneOf, optional, string } from './schema.js'
import { clientSession, strings } from './shared.js'

export const headlessStep = oneOf('plan', 'build', 'pull request')
/** The steps that use a model. wl runs the pull request step by itself. */
export const modelStep = oneOf('plan', 'build')
/** A null model is the client's own default. */
export const stepChoice = object({ client: string, model: nullable(string) })
export const stepChoices = object({ plan: stepChoice, build: stepChoice })
/** What a step would run with now, and the settings that decide it. */
export const stepSource = object({
  step: modelStep,
  client: string,
  model: nullable(string),
  clientFrom: string,
  modelFrom: nullable(string),
})
/** What one client and model spent, over the steps it worked on. */
export const modelCost = object({
  client: string,
  model: nullable(string),
  steps: array(headlessStep),
  turns: number,
  tokens: nullable(number),
  seconds: number,
})
/**
 * Refused commands that changed nothing, so the turn could go on: looks at the repository and, among
 * them in `checks`, project checks that wl check has to run instead.
 */
export const refusedLooks = object({ count: number, first: string, checks: optional(number) })
export const headlessTurn = object({
  step: headlessStep,
  at: string,
  seconds: number,
  tokens: nullable(number),
  /** The client recorded no usage for the turn, so tokens is all it was allowed to use. */
  allowance: optional(literal(true)),
  inputTokens: optional(nullable(number)),
  recorded: strings,
  /** The client's last message in a turn that did not finish its step, such as a question. */
  message: optional(string),
  refused: optional(literal(true)),
  /** The refused command that ended this turn. */
  denied: optional(string),
  looks: optional(refusedLooks),
  /** The turn repeated a refused one with the rule it had missed. */
  corrected: optional(literal(true)),
  /** The controller died during the turn. A later one measured it from the client's own record. */
  interrupted: optional(literal(true)),
  session: optional(clientSession),
  /** What the turn ran with. Absent when the step uses no model. */
  client: optional(string),
  model: optional(nullable(string)),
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
  /** Fixed when the run starts, so a setting changed later does not affect it. */
  steps: optional(stepChoices),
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
  steps: optional(stepChoices),
  turns: array(headlessTurn),
  models: optional(array(modelCost)),
  stop: headlessStop,
  decisions: array(policyRecord),
  pullRequest: nullable(string),
  warning: optional(string),
})
