// The state of a run as every reader sees it: the terminal, the skills and the page. The projection of
// its events fills it, and nothing else writes it.
import type { recordedBoard } from '../contracts/board.js'
import type {
  checkpoints,
  flagRemoval,
  impactRow,
  nextTaskRecord,
} from '../contracts/checkpoints.js'
import type { cardMove } from '../contracts/factory.js'
import type { goalMeasured, goalRun, goalUnmeasured } from '../contracts/goal.js'
import type { headlessState, headlessStop } from '../contracts/headless.js'
import type { maintenanceRun } from '../contracts/maintenance.js'
import type { Outside } from '../contracts/outcome.js'
import type {
  agreedCriteria,
  laterRecord,
  policyMerge,
  policyRecord,
  reviewEvidence,
  trackerItem,
} from '../contracts/policy.js'
import type { knownError, repairOrigin } from '../contracts/product-errors.js'
import type { publication } from '../contracts/publication.js'
import type {
  briefCount,
  checkCost,
  doneWithout,
  researchPlace,
  reservedCost,
} from '../contracts/research.js'
import type {
  gateState,
  hostComment,
  hostFeedback,
  modelReview,
  planReviews,
  prObservation,
  replanned,
} from '../contracts/review.js'
import type { releaseLaunch, rollout } from '../contracts/rollout.js'
import type { Value } from '../contracts/schema.js'
import type { actionSeenRecord } from '../contracts/seen.js'
import type {
  changeFlow,
  ignoredFiles,
  reservedCheck,
  reservedStanding,
  reservedWritten,
  taskDifficulty,
} from '../contracts/shared.js'
import type { signalRun, unreproduced } from '../contracts/signals.js'
import type { WorkType } from '../contracts/work-types.js'
import type { BriefCheck } from './brief-check.js'
import type {
  AdoptedLesson,
  AfterRun,
  BaselineCheck,
  CheckResult,
  ClientSession,
  CriterionResult,
  FrameDecision,
  LegacyMetricReport,
  PersonCheck,
  RehearsalGap,
  RunEvent,
  Scope,
  Slice,
  ToolMetricReport,
} from './events.js'
import type { OpposingCase, Option } from './opposing-case.js'
import type { ResearchAngle } from './research-angles.js'

export type Phase =
  // A researched question's phases (#254): being researched, then briefed.
  | 'researching'
  | 'briefed'
  // A framed problem's phases (#242): being framed, decided go, or put on hold.
  | 'framing'
  | 'go'
  | 'on hold'
  | 'planning'
  | 'approved'
  | 'building'
  | 'blocked'
  | 'committed'
  | 'in review'
  | 'released'
  | 'learned'
  // The pull request was closed without merging; a later merge still counts (#149).
  | 'closed'
  | 'dropped'

export interface RunState {
  id: string
  repo: string
  slug: string
  /** Earlier changes still use the current defaults at the start of each step. */
  flow?: Value<typeof changeFlow>
  workType: WorkType
  issue: number | null
  tracker?: Value<typeof trackerItem>
  /** What was different in the task before the work was published. */
  taskNote?: string
  /** The changes of the task that the person goes on with. */
  tasksAccepted?: string[]
  requeuedFrom?: { run: string; slug: string }
  /** Why it went before the rest of the queue (#545). */
  chosen?: string
  /** Set when the task had no criteria and its plan proposes them (#546). */
  criteria?: Value<typeof agreedCriteria>
  sliceSlug?: string
  headless?: Value<typeof headlessState>
  factoryStop?: Value<typeof headlessStop>
  integrationBase?: string
  /** The routine that proposed the work, which the person or a policy started (#478). */
  maintenance?: Value<typeof maintenanceRun>
  /** The signal that it corrects (#551). */
  signal?: Value<typeof signalRun>
  /** Its failure could not be reproduced, and nobody has said more since then. */
  unreproduced?: Value<typeof unreproduced>
  planningWorktree?: string
  trackerComment?: 'attempted' | 'sent' | 'unconfirmed'
  /** The last move of its card on the board of the team (#547). */
  card?: Value<typeof cardMove>
  /** What was seen after each action that others see, the last time (#690). */
  seen?: Value<typeof actionSeenRecord>[]
  policyDecisions?: Value<typeof policyRecord>[]
  /** What a policy decided once the pull request was ready (#645). */
  laterDecisions?: Value<typeof laterRecord>[]
  /** The merge that a policy decided, and what came of it (#646). */
  policyMerge?: Value<typeof policyMerge>
  review?: Value<typeof reviewEvidence>
  prObservation?: Value<typeof prObservation>
  hostFeedback?: Value<typeof hostFeedback>
  /** How many times the code host sent the work back (#510). */
  followUps?: number
  /** Comments that a follow-up left for the person, until they are told. */
  waitingComments?: Value<typeof hostComment>[]
  /** The ids of the comments that the person was told about. */
  toldComments?: string[]
  modelReviews?: Value<typeof modelReview>[]
  /** What the review has to reach before a commit, and every round that looked at it (#523). */
  gate?: Value<typeof gateState>
  /** The spec was opened again for these findings, once for each build (#569). */
  replanned?: Value<typeof replanned>
  /** The same for the text of the plan, before its approval (#527). */
  planReviews?: Value<typeof planReviews>
  integrated?: { branch: string; commit: string }
  ready?: true
  /** The released run this one iterates on or removes (#97); null for new work. */
  after: AfterRun | null
  /** The lesson the run adopts into the repository's guidance (#117). */
  lesson: AdoptedLesson | null
  /**
   * A change, an initiative that plans slices and is never built itself (#138), or a framed
   * problem that a plan may start from (#242), or a question researched into a brief (#254).
   */
  kind: 'change' | 'initiative' | 'problem' | 'question'
  /** A researched question, its budget and what it last measured as spent (#254). */
  research?: {
    question: string
    budget: number
    spent: number | null
    /** The places this question can ask, when they are not just the usual two (#511). */
    sources?: Value<typeof researchPlace>[]
    /** What a second model said about the brief as it is now (#456). */
    check?: BriefCheck
    checkCosts?: Value<typeof checkCost>[]
    /** The question of each source, and what its reader brought (#526). */
    angles?: ResearchAngle[]
    /** What the person decided to do without. */
    without?: Value<typeof doneWithout>[]
    /** Absent for a brief finished before it was counted. */
    found?: Value<typeof briefCount>
  }
  /** A change that wl did not build, followed from its release (#591). */
  outside?: Outside
  /** The person ended it with what it has. Going on with it opens it again (#590). */
  ended?: { at: string; note?: string }
  /** A plan's budget and what it last measured as spent (#266). */
  /**
   * explored: the spend at the last check before the spec or initiative existed; writing: the
   * rest, recorded at the first approval (#283).
   */
  planBudget?: {
    budget: number
    spent: number | null
    explored?: number | null
    writing?: number | null
  }
  /** The guides that its steps read, in order (#583). */
  guides?: { at: string; step: string; name: string }[]
  /** The person's latest decision on a framed problem (#242). */
  frame?: { decision: FrameDecision; note: string; against?: Option }
  /** The latest decision was recorded where the client's records could not be read (#275). */
  unheard?: true
  /** Fingerprints of the evidence behind the latest rollout and learn decisions (#336). */
  decisionState?: { rollout?: string; checkpoint?: string; learn?: string }
  /**
   * The framed problem or finished brief this plan starts from, or the brief a frame starts from
   * (#244, #256); a slice inherits its initiative's.
   */
  from?: { run: string; slug: string }
  /** An initiative's slices, in order, once approved (#138). */
  slices: Slice[] | null
  /** The approved level of a change (#489). Absent means normal. */
  difficulty?: Value<typeof taskDifficulty>
  /** Where its milestone and issues are, once the person published the plan (#473). */
  publication?: Value<typeof publication>
  /** The parts it is released in, when it was approved with any. */
  scopes?: Scope[]
  /** The initiative this is a scope of. A scope is an initiative with some of its slices. */
  scopeOf?: { run: string; slug: string }
  /** The initiative this change is a slice of (#138). */
  partOf: { run: string; slug: string } | null
  phase: Phase
  specHash: string | null
  branch: string | null
  base: string | null
  /**
   * The build's own checkout, or null when it uses the person's (#157). Relative to the repository
   * root when it is inside, absolute in the person's folder (#463).
   */
  worktree: string | null
  /** The artifacts of a start that has yet to reach build.started (#215). */
  preparing?: { branch: string; worktree: string; base: string; pid?: number }
  setupCommits: string[]
  /** The checks in force when the build started. */
  startChecks?: Extract<RunEvent, { type: 'build.started' }>['checks']
  settingsDecision?: Extract<RunEvent, { type: 'build.settings-decided' }>['settings']
  attempts: number
  limit: number | null
  /** The approvals setting the build started under (#56); null before a build. */
  approvals: string | null
  /** The verify setting the build started under (#74); null before a build. */
  verify: string | null
  lastCheck: {
    attempt: number
    passed: boolean
    tree: string
    /** The tree the checks left, when they rewrote files (#284). */
    after?: string
    /** The files that `rewritten-files` names and the checks wrote again (#703). */
    rewrites?: string[]
    ignored?: Value<typeof ignoredFiles>
    checks: CheckResult[]
    /** Absent for attempts recorded before #38. */
    criteria: CriterionResult[] | null
    sensitivityProblem?: string
    checksChanged?: string[]
    altered?: Extract<RunEvent, { type: 'check.recorded' }>['altered']
    goal?: Value<typeof goalMeasured>
    reserved?: Value<typeof reservedCheck>
  } | null
  /** The reserved checks that the approval of the plan saw (#682). */
  reserved?: Value<typeof reservedStanding>
  /** What a model wrote of them for this spec, also when nothing was left (#684). */
  reservedWritten?: Value<typeof reservedWritten>
  /** Its turns, for a person who asked for them outside any headless run. */
  reserveCosts?: Value<typeof reservedCost>[]
  /** The goal that it is an attempt of, with when it started (#605). */
  goalOf?: Value<typeof goalRun>
  /** Why the last check could not say whether it helps its goal. */
  unmeasured?: Value<typeof goalUnmeasured>
  /** The versions of the measure's files that the person let it change. */
  goalAllowed?: string[]
  /** The checks that could not start the last time, until an attempt runs them (#593). */
  unable?: { name: string; reason: string }[]
  /** What changed in both rounds of the last check, which says nothing then (#703). */
  unsettled?: string[]
  /** The files as an earlier version left them after its checks, when nothing ran on them again. */
  again?: string
  /** Every attempt, oldest first, with the checks that failed in it. */
  history: {
    attempt: number
    passed: boolean
    failing: string[]
    followUp: number
    /** What each failed criterion's check reported, so a lesson can say what went wrong (#107). */
    failedEvidence?: string[]
    /** The reserved rules that sent it back, when nothing else did (#683). */
    reserved?: string[]
  }[]
  /** 0 for the build itself, then 1, 2… for each follow-up, whose attempts count afresh (#83). */
  followUp: number
  /** Follow-ups opened only to bring the base in, which say nothing about the spec (#247). */
  updates: number
  /** A merge of the base in progress, and the files it left in conflict (#247). */
  merging: { base: string; conflicts: string[] } | null
  baseline: {
    at: string
    commit: string
    tree: string
    passed: boolean
    checks: BaselineCheck[]
    variables?: string[] | undefined
  } | null
  commit: string | null
  /** Why the build had to fix its own check, one line each, oldest first (#116). */
  notes: string[]
  /** Why the person retired those notes: lessons no longer repeat them (#259). */
  notesRetired?: string
  /** Every commit the build made, oldest first; more than one after a follow-up (#76). */
  buildCommits: string[]
  committedTree: string | null
  why: string | null
  pr: { url: string; number: number; head?: string } | null
  /** The merge of the build's pull request, once wl release recorded it (#89). */
  merge: { commit: string; at: string; confirmed?: string[]; head?: string } | null
  deploymentPending?: true
  /** The person's decision after release, once wl learn recorded it (#90). */
  learned: { decision: string; note: string | null; against?: Option; policy?: string } | null
  /** The task of the work that the decision asked for (#648). */
  nextTask?: Value<typeof nextTaskRecord>
  /** The cases that another reader made against an option, the oldest first (#528). */
  cases?: OpposingCase[]
  /** Latest measurement and comparable baseline, when a metric was read (#305). */
  confirmations?: PersonCheck[]
  checkpoints?: Value<typeof checkpoints>
  impact?: Value<typeof impactRow>[]
  flagRemoval?: Value<typeof flagRemoval>
  /** Where the team follows the launch, and what that board showed when it was recorded (#496). */
  board?: Value<typeof recordedBoard>
  /** Errors that the person said are not from this change, or do not matter (#503). */
  knownErrors?: Value<typeof knownError>[]
  /** The released change that this fix repairs, and the error that it starts from. */
  repairs?: Value<typeof repairOrigin>
  launch?: Value<typeof releaseLaunch>
  rollout?: Value<typeof rollout>
  metrics?: LegacyMetricReport[]
  toolMetrics?: ToolMetricReport[]
  /** Why the latest rehearsal could not run, until one runs or the run is merged (#257). */
  unrehearsed?: RehearsalGap
  /** Why the person stopped this run before its merge (#177). */
  dropReason?: string
  /** When the build started, so builds can be placed before or after a merge (#118). */
  buildStartedAt: string | null
  /** The client session of the latest event, when one was recognised (#168). */
  lastSession: ClientSession | null
  updatedAt: string
  /** The lines of its record that cannot be read. Nothing is done with the run while there is one. */
  damaged?: number[]
}

/** Whether anything after the merge was done with its flag, its checkpoints or its decision. */
export function releaseStarted(run: RunState): boolean {
  const { rollout, checkpoints, learned } = run
  return Boolean(
    learned ||
      checkpoints?.history.length ||
      rollout?.steps.length ||
      rollout?.pending ||
      rollout?.exposure.percent,
  )
}

/** Whether the build has work in its worktree that no commit holds yet. */
export function isUncommittedBuild(run: RunState): boolean {
  return (run.phase === 'building' || run.phase === 'blocked') && run.commit === null
}

/**
 * Whether a working tree is the one the last check ran on: as it was checked, or as the checks
 * left it. They only differ in what `rewritten-files` names, because anything else that changes is
 * checked again (#703).
 */
export function checkedTree(last: { tree: string; after?: string }, tree: string): boolean {
  return tree === last.tree || tree === last.after
}
