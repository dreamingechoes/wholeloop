// Factory status and reports share the recorded queue, stop and cost shapes.

import { headlessStop } from './headless.js'
import { policyRecord, trackerItem } from './policy.js'
import { array, nullable, number, object, oneOf, optional, string } from './schema.js'
import { runLink } from './shared.js'

export const factoryState = object({
  phase: oneOf('running', 'stopping', 'stopped'),
  started: string,
  reason: optional(oneOf('empty', 'limit', 'policy', 'requested', 'queue', 'integration')),
  message: optional(string),
  notes: optional(array(string)),
  integrationPullRequest: optional(string),
})
const factoryCost = object({ seconds: number, tokens: nullable(number) })
export const factoryReport = object({
  factory: nullable(factoryState),
  items: array(
    object({
      ...trackerItem.properties,
      run: string,
      slug: string,
      requeuedFrom: optional(runLink),
      endpoint: string,
      pullRequest: nullable(string),
      decisions: array(policyRecord),
      stop: optional(headlessStop),
      cost: factoryCost,
      comment: optional(oneOf('attempted', 'sent', 'unconfirmed')),
    }),
  ),
  total: factoryCost,
  warning: optional(string),
})
