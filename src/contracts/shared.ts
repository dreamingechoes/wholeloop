// Values that cross both the JSON output and event boundaries use the same schema.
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
import { WORK_TYPES } from './work-types.js'

export const strings = array(string)
export const changeFlow = oneOf('light', 'full')
export const workType = oneOf(...WORK_TYPES)
export const runLink = object({ run: string, slug: string })
export const clientSession = object({ client: string, id: string })
/** The choice a reader replaced, without any information about its sign-in. */
export const intendedReader = object({ client: string, model: nullable(string) })
export const heard = oneOf('yes', 'unknown', 'no session')
export const frameDecision = oneOf('go', 'hold', 'drop')
export const learnDecision = oneOf('keep', 'iterate', 'remove')
export const rehearsalGap = oneOf('protected', 'no preview', 'no origin')
export const afterRun = object({ run: string, slug: string, decision: oneOf('iterate', 'remove') })
export const adoptedLesson = object({
  id: string,
  finding: string,
  runs: strings,
  file: optional(string),
})
export const checkResult = object({ name: string, passed: boolean, location: optional(string) })
/** Something that decides whether a change passes, and that the change alters (#664). */
export const alteredCheck = object({
  /** Null when no file says it, as with a check that stopped naming its tests. */
  path: nullable(string),
  reason: string,
  /** The checks that it decides about. Without them, it runs somewhere else. */
  checks: optional(array(string)),
})
/** New files that Git ignores, when the change needs them or nobody knows whether it does (#703). */
export const ignoredFiles = object({
  /** The first ones, because a tool can write thousands. */
  files: array(string),
  count: number,
  /** The checks fail in a clean copy without them and pass with them. */
  needed: boolean,
  /** Why it could not be found out. */
  reason: optional(string),
})
/** The reserved checks of an attempt (#682). Only the rules that failed are named. */
export const reservedCheck = object({
  /** The rules and files that ran, which are the ones that the plan was approved with. */
  hash: string,
  count: number,
  failed: array(string),
  /** Whether a visible test changed since the attempt that one of them sent back. */
  tested: optional(boolean),
  /** Why the person took the change with a rule that failed. */
  accepted: optional(string),
})
/** The reserved checks of an approved plan, and how often each rule sent the change back (#683). */
export const reservedStanding = object({
  hash: string,
  count: number,
  told: optional(
    array(
      object({
        rule: string,
        times: number,
        /** Since all of them last passed, or the person let the builder go on. */
        since: number,
      }),
    ),
  ),
  /** A policy took what a model wrote, and no person read them (#684). */
  by: optional(literal('model')),
})
/** What a model wrote of them, without a word of it (#684). */
export const reservedWritten = object({
  at: string,
  count: number,
  /** Those that wl or the second reader took away. */
  left: number,
  writer: object({ client: string, model: nullable(string) }),
  sameModel: optional(literal(true)),
  grant: optional(string),
})
/** What the reserved checks printed, which only the person reads. */
export const reservedOutput = object({
  at: string,
  /** Absent when they ran on the code of today. */
  tree: optional(string),
  results: array(
    object({
      rule: string,
      commands: array(string),
      status: oneOf('passed', 'failed', 'no answer'),
      reason: optional(string),
      output: string,
    }),
  ),
})
/** The reserved checks of a plan, for whoever approves it. */
export const reservedPlan = object({
  count: number,
  /** Since the last approval. The rules are named only in the person's own terminal. */
  changes: optional(object({ added: number, changed: number, removed: number })),
  rules: optional(object({ added: array(string), changed: array(string), removed: array(string) })),
})
export const baselineCheck = object({
  name: string,
  command: string,
  passed: boolean,
  location: optional(string),
  bindingSource: optional(string),
})
export const baseline = object({
  at: string,
  commit: string,
  tree: string,
  passed: boolean,
  checks: array(baselineCheck),
  /** The names of `turn-env` that the checks received, when they did not receive every variable (#608). */
  variables: optional(array(string)),
})
export const criterionStatus = oneOf('passed', 'failed', 'not run', 'unverified', 'person')
export const sensitivityResult = object({
  test: string,
  check: optional(string),
  status: oneOf('sensitive', 'kept', 'insensitive', 'not tried'),
  base: optional(oneOf('passed', 'failed', 'skipped', 'not reported')),
  change: optional(literal('passed')),
  reason: optional(string),
})
// An app command has no file on the base to be kept by, so it is sensitive, kept or not tried.
export const appSensitivityResult = object({
  command: string,
  status: oneOf('sensitive', 'kept', 'not tried'),
  base: optional(oneOf('passed', 'failed')),
  reason: optional(string),
})
export const criterionResult = object({
  text: string,
  status: criterionStatus,
  evidence: string,
  sensitivity: optional(array(sensitivityResult)),
  appSensitivity: optional(array(appSensitivityResult)),
})
// Rehearsals have always kept the originating line, so the PR can cite the approved spec.
export const rehearsalResult = object({
  text: string,
  status: criterionStatus,
  evidence: string,
  line: optional(string),
})
export const deployment = object({
  commit: string,
  state: oneOf('unknown', 'failed', 'absent', 'pending', 'completed'),
  contexts: strings,
})
// A part of an initiative with a release, a measurement and a decision of its own.
export const scope = object({
  slug: string,
  delivers: string,
  after: optional(strings),
  metrics: strings,
  flag: optional(string),
})
export const difficultyLevel = oneOf('easy', 'normal', 'hard')
/** How difficult a task is, with the reason in one line (#489). */
export const taskDifficulty = object({
  level: difficultyLevel,
  why: optional(string),
  /** The initiative that said it, when the spec of its slice does not. */
  initiative: optional(string),
})
export const slice = object({
  slug: string,
  type: workType,
  delivers: string,
  scope: optional(string),
  // Absent still means the previous slice. An empty list means no dependencies (#159).
  after: optional(strings),
  measures: optional(literal(true)),
  covers: optional(object({ acceptance: array(number), metrics: strings, flag: optional(string) })),
  difficulty: optional(object({ level: difficultyLevel, why: optional(string) })),
  /** What whoever takes the slice has to know, for the issue that it becomes (#564). */
  why: optional(string),
  leavesOut: optional(string),
  risk: optional(string),
})
export const worktreeSetup = object({ command: string, seconds: number })

export const buildSettingsChoice = oneOf('commit', 'use', 'leave')
export const buildSettingsDecision = object({
  choice: buildSettingsChoice,
  hash: string,
  contentHash: string,
})
