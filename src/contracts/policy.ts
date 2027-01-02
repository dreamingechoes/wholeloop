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
  union,
} from './schema.js'
import { difficultyLevel, strings, workType } from './shared.js'
import { signalGrant } from './signals.js'

export const POLICY_POINTS = ['spec', 'result', 'ready', 'integrate'] as const
export const POLICY_ENDPOINTS = ['planned', 'built', 'draft', 'ready', 'integrated'] as const
export const policyPoint = oneOf(...POLICY_POINTS)
export const allowance = object({ run: number, day: number })
/** What a policy can decide once a pull request is ready. Each one is granted by its name (#645). */
export const LATER_POINTS = ['merge', 'release', 'expose', 'learn'] as const
export const MERGE_METHODS = ['squash', 'merge', 'rebase'] as const
export const mergeMethod = oneOf(...MERGE_METHODS)
/**
 * Merging into the default branch. It is apart from `until` and `points`, whose published values are
 * closed: a program that knows only those reads a policy that ends at ready.
 */
export const mergeGrant = object({
  /** How many changes in a day. */
  limit: number,
  /** What the person read before they gave it. */
  conditions: strings,
  /** Whether it may also merge the change that takes a failed one back. */
  revert: optional(literal(true)),
})
/** Recording the merge once its deployment ended well (#647). */
export const releaseGrant = object({ conditions: strings })
/** Following the rollout of some flags. The commands are those that the person read. */
export const exposeGrant = object({
  flags: array(
    object({
      flag: string,
      /** The most that the policy may give, in percent. */
      limit: number,
      read: string,
      change: string,
    }),
  ),
  /** The hours that a step lasts at least. */
  wait: number,
  conditions: strings,
})
/** Deciding about each change once its last date to measure came (#648). */
export const learnGrant = object({
  /** How many attempts in a row it may ask for the same result. */
  iterations: number,
  /** Whether it writes the next task where the team has its tasks. */
  followUps: optional(literal(true)),
  conditions: strings,
})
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
  merge: optional(mergeGrant),
  release: optional(releaseGrant),
  expose: optional(exposeGrant),
  learn: optional(learnGrant),
  queue: optional(string),
  /** Whose tasks of that queue it takes. Without it, those of who can write to the repository (#706). */
  authors: optional(strings),
  /** The fingerprint of the command that reads one task. Without it, only the queue is read (#665). */
  task: optional(string),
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
  /**
   * The person gave it knowing that its turns work as them (#790). A grant with neither this nor
   * `isolated` is from before anybody was asked, so it starts nothing.
   */
  withoutWalls: optional(literal(true)),
  /** It also accepts a change that alters how it is checked (#664). */
  checkChanges: optional(literal(true)),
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
  /** A change of these difficulties needs checks that its builder does not see (#684). */
  reserved: optional(object({ for: array(difficultyLevel) })),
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
const laterFields = {
  id: string,
  point: oneOf(...LATER_POINTS),
  heard: literal('policy'),
  evidence: string,
  /** The scores that stood in for a review by the person. */
  angles: optional(array(nullable(number))),
}
export const laterDecision = object(laterFields)
export const laterRecordFields = {
  ...laterFields,
  at: string,
  /** What the person decided instead. */
  replaced: optional(string),
}
export const laterRecord = object(laterRecordFields)
export const pipelineState = oneOf('passed', 'failed', 'absent')
/** A merge that the policy decided, from the moment before the host was asked. */
export const policyMerge = object({
  url: string,
  number: number,
  branch: string,
  head: string,
  /** The default branch before the merge. */
  base: string,
  method: mergeMethod,
  at: string,
  /** The host puts it in its queue and merges it later. */
  queued: optional(literal(true)),
  /** Why the host did not merge this head. */
  refused: optional(string),
  commit: optional(string),
  mergedAt: optional(string),
  /** How the pipeline of the default branch ended. Without it, it has not. */
  pipeline: optional(pipelineState),
  checks: optional(strings),
  /** The commit before had passed, so this merge broke it. */
  broke: optional(literal(true)),
  checkedAt: optional(string),
  /** The change that takes it back, or why there is none. */
  revert: optional(object({ url: string, number: number, head: string, commit: optional(string) })),
  notReverted: optional(string),
  /** The default branch works again, or the person said that the factory goes on. */
  over: optional(oneOf('pipeline', 'person')),
})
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
/** How the limit of output tokens is held: for a change and for a day, when somebody can say it. */
export const policyTokens = union(
  object({ word: literal('passed by at most'), run: number, day: number }),
  object({ word: oneOf('looked at between answers', 'looked at between turns') }),
)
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
/** The fields of a task, for what adds more of them. */
export const trackerFields = {
  id: string,
  title: string,
  body: string,
  url: string,
  /** Who had it when it was taken. A queue that does not say it leaves it out. */
  assignees: optional(strings),
  /** The account that opened it. Whoever takes it with nobody there asks whether it is trusted (#706). */
  author: optional(string),
}
export const trackerItem = object(trackerFields)
