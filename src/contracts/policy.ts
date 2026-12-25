// A grant and its evidence have the same shape in the event log, status and reports.

import { goalGrant } from './goal.js'
import { maintenanceGrant } from './maintenance.js'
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
import { strings, workType } from './shared.js'
import { signalGrant } from './signals.js'

export const POLICY_POINTS = ['spec', 'result', 'ready', 'integrate'] as const
export const POLICY_ENDPOINTS = ['planned', 'built', 'draft', 'ready', 'integrated'] as const
export const policyPoint = oneOf(...POLICY_POINTS)
export const allowance = object({ run: number, day: number })
export const policyGrant = object({
  id: string,
  root: string,
  grantedAt: string,
  changedAt: string,
  expiresAt: string,
  revoked: boolean,
  until: oneOf(...POLICY_ENDPOINTS),
  integration: nullable(string),
  points: array(policyPoint),
  kinds: array(workType),
  paths: strings,
  forbid: strings,
  attempts: number,
  maxDiff: number,
  runs: number,
  tokens: allowance,
  seconds: allowance,
  comment: boolean,
  queue: optional(string),
  /** The fingerprint of the command that may move cards. Without it, none moves (#547). */
  move: optional(string),
  maintain: optional(array(maintenanceGrant)),
  /** The sources that the factory may read, as they were at the grant (#551). */
  signals: optional(array(signalGrant)),
  /** The goals that the factory may work for, as they were agreed at the grant (#606). */
  goals: optional(array(goalGrant)),
  /**
   * The names of `turn-env` at the grant, which its turns and their checks receive besides the usual
   * ones (#608). Without it, they receive every variable.
   */
  variables: optional(strings),
  /** Its turns only run in an environment whose limits were tried (#610). */
  isolated: optional(literal(true)),
  /** Who settles a question of a plan. Without it, only the person. */
  questions: optional(literal('model')),
  /** The policy accepts criteria that wl proposed, once the review of the spec reaches this (#546). */
  criteria: optional(
    object({
      by: literal('proposed'),
      minimum: number,
      angles: array(object({ angle: string, minimum: number })),
    }),
  ),
  /** Whose review counts. Without it, only the person's. The angles are those that they saw. */
  review: optional(
    object({
      by: literal('angles'),
      minimum: number,
      angles: array(object({ angle: string, minimum: number })),
    }),
  ),
})
/** The criteria that wl proposed for a task without any, and who accepted them (#546). */
export const agreedCriteria = object({
  accepted: optional(oneOf('person', 'policy', 'nobody')),
  /** From the task and the code, or from what the person answered to an earlier proposal. */
  lines: optional(array(object({ text: string, from: oneOf('task', 'answer') }))),
})
const decisionFields = {
  id: string,
  point: policyPoint,
  heard: literal('policy'),
  evidence: string,
  /** The scores that stood in for a review by the person. */
  angles: optional(array(nullable(number))),
}
export const policyDecision = object(decisionFields)
export const policyRecordFields = {
  ...decisionFields,
  at: string,
  replaced: optional(string),
}
/** Names only. A value of a variable is never printed or recorded. */
export const policyVariables = object({
  all: boolean,
  received: strings,
  signIn: strings,
  credentials: strings,
  missing: strings,
})
export const policyRecord = object(policyRecordFields)
export const policyUsage = object({ runs: number, tokens: nullable(number), seconds: number })
export const policySummaryFields = {
  policy: nullable(policyGrant),
  active: boolean,
  warning: optional(string),
}
export const policySummary = object(policySummaryFields)
export const reviewEvidence = object({
  tree: string,
  findings: strings,
  heard: oneOf('yes', 'no session'),
})
export const trackerItem = object({ id: string, title: string, body: string, url: string })
