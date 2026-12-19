// The same run record drives the headless report, status and factory summary.

import { policyRecord } from './policy.js'
import { array, nullable, number, object, oneOf, optional, string } from './schema.js'
import { clientSession, strings } from './shared.js'

export const headlessStep = oneOf('plan', 'build', 'pull request')
export const headlessTurn = object({
  step: headlessStep,
  at: string,
  seconds: number,
  tokens: nullable(number),
  inputTokens: optional(nullable(number)),
  recorded: strings,
  session: optional(clientSession),
})
export const headlessStop = object({
  reason: oneOf('endpoint', 'refused', 'person', 'limit', 'client', 'timeout'),
  message: string,
  next: string,
  fingerprint: optional(string),
  step: optional(headlessStep),
})
export const headlessState = object({
  started: string,
  client: string,
  model: nullable(string),
  turns: array(headlessTurn),
  stop: optional(headlessStop),
})
export const headlessReport = object({
  run: string,
  slug: string,
  endpoint: string,
  ...headlessState.properties,
  decisions: array(policyRecord),
  pullRequest: nullable(string),
  warning: optional(string),
})
