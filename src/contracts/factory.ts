// Factory status and reports share the recorded queue, stop and cost shapes.

import {
  headlessInterruption,
  headlessStop,
  modelCost,
  refusedLooks,
  refusedReads,
} from './headless.js'
import { maintenanceRun } from './maintenance.js'
import { policyRecord, trackerItem } from './policy.js'
import { reviewSummary } from './review.js'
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
} from './schema.js'
import { runLink, strings } from './shared.js'

export const escalationKind = oneOf('question', 'decision', 'refusal', 'limit')
export const notificationState = oneOf('attempted', 'sent', 'failed')
/** One stop that needed the person, from the moment the run was parked to how it ended. */
export const escalation = object({
  run: string,
  slug: string,
  kind: escalationKind,
  message: string,
  next: string,
  url: optional(string),
  since: string,
  waited: number,
  sends: number,
  notification: optional(notificationState),
  answered: optional(string),
  ended: optional(
    object({
      at: string,
      how: oneOf(
        'answered',
        'answer refused',
        'continued by the person',
        'stopped again',
        'integrated',
        'merged',
        'closed',
        'dropped',
      ),
    }),
  ),
})
export const factoryWatch = object({
  started: string,
  pid: number,
  process: optional(string),
  interval: number,
  pass: number,
  nextPass: optional(string),
  waiting: optional(string),
  active: strings,
  notes: optional(strings),
  /** Set when read: the recorded process is no longer running. */
  stale: optional(literal(true)),
})
export const factoryState = object({
  phase: oneOf('running', 'stopping', 'stopped'),
  started: string,
  reason: optional(oneOf('empty', 'limit', 'policy', 'requested', 'queue', 'integration')),
  message: optional(string),
  notes: optional(array(string)),
  integrationPullRequest: optional(string),
  watch: optional(factoryWatch),
})
const factoryCost = object({
  seconds: number,
  tokens: nullable(number),
  /** The same cost for each client and model of the headless turns. */
  models: optional(array(modelCost)),
})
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
      /** What the code host last said of it, and the follow-up it is on. */
      pullStatus: optional(string),
      followUps: optional(number),
      decisions: array(policyRecord),
      stop: optional(headlessStop),
      interrupted: optional(headlessInterruption),
      cost: factoryCost,
      /** In all the turns of the item. */
      looks: optional(refusedLooks),
      reads: optional(refusedReads),
      /** What the review by another model left for the person. */
      review: optional(reviewSummary),
      comment: optional(oneOf('attempted', 'sent', 'unconfirmed')),
      /** The routine that proposed the item, which is not from the queue. */
      maintenance: optional(maintenanceRun),
    }),
  ),
  total: factoryCost,
  escalations: optional(array(escalation)),
  warning: optional(string),
})
export const answerReport = object({
  run: string,
  slug: string,
  answer: string,
  question: string,
  watching: boolean,
  next: string,
})
