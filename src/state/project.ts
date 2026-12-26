// Turns a run's events into its current state. Pure, so phases are easy to test and every reader
// (terminal, skills, a future app) gets the same answer from the same log.

import { afterDecision, type OpposingCase, type Option, withCase } from '../against/case.js'
import type { recordedBoard } from '../contracts/board.js'
import type { nextTaskRecord } from '../contracts/checkpoints.js'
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
import type { briefCount, checkCost, doneWithout, researchPlace } from '../contracts/research.js'
import type {
  hostComment,
  hostFeedback,
  modelReview,
  prObservation,
  replanned,
} from '../contracts/review.js'
import type { Value } from '../contracts/schema.js'
import type { actionSeenRecord } from '../contracts/seen.js'
import type {
  ignoredFiles,
  reservedCheck,
  reservedStanding,
  reservedWritten,
} from '../contracts/shared.js'
import type { signalRun, unreproduced } from '../contracts/signals.js'
import { type ResearchAngle, withAngle } from '../discover/angles.js'
import {
  type BriefCheck,
  carried,
  ended,
  lookedAt,
  started,
  withResult,
} from '../discover/results.js'
import type { FlagRemoval } from '../learn/follow-up.js'
import type { Checkpoints, ImpactRow } from '../learn/impact.js'
import type { Difficulty } from '../plan/difficulty.js'
import type { WorkType } from '../plan/naming.js'
import type { PlanReviews } from '../plan/review-gate.js'
import type { ReleaseLaunch } from '../release/launch.js'
import type { ReviewGate } from '../review/gate.js'
import type { RolloutState } from '../rollout/state.js'
import type {
  AdoptedLesson,
  AfterRun,
  BaselineCheck,
  CheckResult,
  ClientSession,
  CriterionResult,
  FrameDecision,
  Heard,
  LegacyMetricReport,
  PersonCheck,
  RehearsalGap,
  RunEvent,
  Scope,
  Slice,
  ToolMetricReport,
} from './events.js'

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
  gate?: ReviewGate
  /** The spec was opened again for these findings, once for each build (#569). */
  replanned?: Value<typeof replanned>
  /** The same for the text of the plan, before its approval (#527). */
  planReviews?: PlanReviews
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
  difficulty?: Difficulty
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
  reserveCosts?: Value<typeof checkCost>[]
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
  checkpoints?: Checkpoints
  impact?: ImpactRow[]
  flagRemoval?: FlagRemoval
  /** Where the team follows the launch, and what that board showed when it was recorded (#496). */
  board?: Value<typeof recordedBoard>
  /** Errors that the person said are not from this change, or do not matter (#503). */
  knownErrors?: Value<typeof knownError>[]
  /** The released change that this fix repairs, and the error that it starts from. */
  repairs?: Value<typeof repairOrigin>
  launch?: ReleaseLaunch
  rollout?: RolloutState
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

export function isUncommittedBuild(run: RunState): boolean {
  return (run.phase === 'building' || run.phase === 'blocked') && run.commit === null
}

/** Another series of rounds. What earlier ones said stays, because later ones read only what changed. */
function restartRounds(state: RunState) {
  if (!state.gate) return
  state.gate.used = 0
  delete state.gate.stopped
}

/** The findings that waited for another spec, or for the words of the person, are the build's again. */
function settleSpecAnswers(state: RunState, by: 'spec' | 'person') {
  const last = state.gate?.used ? state.gate.reviews.at(-1) : undefined
  if (!state.gate || !last?.answers.some(({ spec }) => spec)) return
  // With an answer left the review would come first, and the build has not read those words yet.
  last.answers = by === 'person' ? [] : last.answers.filter(({ spec }) => !spec)
  // Another spec has its own rounds. The last one stays, because the build still has to correct it.
  if (by === 'spec') state.gate.used = 1
}

/** Which option the person had read a case against when they decided. */
const seenCase = ({ against }: { against?: Option }) => (against ? { against } : {})

function closeFollowUp(state: RunState) {
  const review = state.modelReviews?.at(-1)
  if (review?.followUp === 'open') review.followUp = 'done'
}

function tellComments(state: RunState, ids: string[] | undefined) {
  if (!ids?.length) return
  state.toldComments = [...new Set([...(state.toldComments ?? []), ...ids])]
  delete state.waitingComments
}

export function projectRun(events: readonly RunEvent[]): RunState | null {
  const first = events[0]
  if (
    first?.type !== 'plan.started' &&
    first?.type !== 'scope.started' &&
    first?.type !== 'frame.started' &&
    first?.type !== 'discover.started' &&
    first?.type !== 'outcome.started' &&
    first?.type !== 'branch.started'
  )
    return null
  const plan = first.type === 'plan.started' ? first : null
  const question = first.type === 'discover.started' ? first : null
  const scope = first.type === 'scope.started' ? first : null
  const outcome = first.type === 'outcome.started' ? first : null
  const written = first.type === 'branch.started' ? first : null
  const state: RunState = {
    id: first.run,
    repo: first.repo,
    slug: first.slug,
    workType: plan?.workType ?? 'feat',
    issue: plan?.issue ?? written?.issue ?? null,
    ...(plan?.tracker ? { tracker: plan.tracker } : {}),
    ...(plan?.requeuedFrom ? { requeuedFrom: plan.requeuedFrom } : {}),
    ...(plan?.chosen ? { chosen: plan.chosen } : {}),
    ...(plan?.criteria ? { criteria: {} } : {}),
    ...(plan?.sliceSlug ? { sliceSlug: plan.sliceSlug } : {}),
    ...(plan?.integrationBase ? { integrationBase: plan.integrationBase } : {}),
    ...(plan?.maintenance ? { maintenance: { ...plan.maintenance, at: plan.at } } : {}),
    ...(plan?.signal ? { signal: { ...plan.signal, at: plan.at } } : {}),
    after: plan?.after ?? null,
    ...(plan?.repairs ? { repairs: plan.repairs } : {}),
    lesson: plan?.lesson ?? null,
    kind: plan
      ? (plan.kind ?? 'change')
      : scope
        ? 'initiative'
        : question
          ? 'question'
          : outcome || written
            ? 'change'
            : 'problem',
    ...(scope ? { scopeOf: scope.initiative } : {}),
    ...(question
      ? {
          research: {
            question: question.question,
            budget: question.budget,
            spent: null,
            ...(question.sources ? { sources: question.sources } : {}),
          },
        }
      : {}),
    ...(plan?.gate ? { planReviews: { gate: { ...plan.gate }, used: 0, reviews: [] } } : {}),
    ...(plan?.budget === undefined ? {} : { planBudget: { budget: plan.budget, spent: null } }),
    slices: null,
    partOf: plan?.partOf ?? null,
    ...('from' in first && first.from ? { from: first.from } : {}),
    ...(plan?.goalOf ? { goalOf: { ...plan.goalOf, at: plan.at } } : {}),
    phase:
      plan || scope
        ? 'planning'
        : question
          ? 'researching'
          : outcome
            ? 'released'
            : written
              ? 'committed'
              : 'framing',
    specHash: null,
    branch: null,
    worktree: null,
    base: null,
    setupCommits: [],
    attempts: 0,
    limit: null,
    approvals: null,
    verify: null,
    lastCheck: null,
    history: [],
    followUp: 0,
    updates: 0,
    merging: null,
    baseline: null,
    commit: null,
    notes: [],
    buildStartedAt: null,
    buildCommits: [],
    committedTree: null,
    why: null,
    pr:
      outcome?.change?.url && outcome.number
        ? { url: outcome.change.url, number: outcome.number }
        : null,
    merge: outcome?.change ? { commit: outcome.change.commit, at: outcome.change.at } : null,
    ...(outcome
      ? {
          outside: {
            ...(outcome.purpose ? { purpose: outcome.purpose } : {}),
            ...(outcome.change ? { change: outcome.change } : {}),
            ...(outcome.since ? { since: outcome.since } : {}),
            ...(outcome.rollout ? { rollout: outcome.rollout } : {}),
          },
        }
      : {}),
    learned: null,
    lastSession: null,
    updatedAt: first.at,
  }
  for (const event of events) {
    // The turn that ends an attempt goes on after it, and what it cost is recorded then (#605).
    if (state.phase === 'dropped' && !event.type.startsWith('headless.')) continue
    state.updatedAt = event.at
    // The checker records its results from a conversation of its own, which holds no work.
    if (
      !event.type.startsWith('headless.') &&
      !event.type.startsWith('factory.') &&
      event.type !== 'discover.result' &&
      event.type !== 'decision.case-point' &&
      event.type !== 'decision.case-settled'
    )
      state.lastSession = event.session ?? null
    if (
      event.type === 'policy.released' ||
      event.type === 'rollout.updated' ||
      event.type === 'learn.recorded'
    ) {
      if (event.policy)
        state.laterDecisions = [...(state.laterDecisions ?? []), { ...event.policy, at: event.at }]
    } else if ('policy' in event && event.policy && event.type !== 'policy.merging')
      state.policyDecisions = [...(state.policyDecisions ?? []), { ...event.policy, at: event.at }]
    switch (event.type) {
      case 'factory.stopped':
        state.factoryStop = event.stop
        tellComments(state, event.stop.comments)
        break
      case 'factory.worktree':
        state.planningWorktree = event.path
        break
      case 'factory.moved':
        state.card = event.card
        break
      case 'factory.seen':
        state.seen = [
          ...(state.seen ?? []).filter(({ action }) => action !== event.seen.action),
          { ...event.seen, at: event.at },
        ]
        break
      case 'factory.commented':
        state.trackerComment = event.state
        break
      case 'headless.started':
        state.headless = {
          started: event.at,
          client: event.client,
          model: event.model,
          ...(event.steps ? { steps: event.steps } : {}),
          turns: state.headless?.turns ?? [],
          ...(state.headless?.movedUp ? { movedUp: state.headless.movedUp } : {}),
        }
        break
      case 'headless.turn-started':
        if (state.headless)
          state.headless.current = {
            step: event.step,
            at: event.at,
            ...(event.review ? { review: event.review } : {}),
            ...(event.angles ? { angles: event.angles } : {}),
            ...(event.reserves ? { reserves: event.reserves } : {}),
          }
        break
      case 'headless.interrupted':
        if (state.headless) state.headless.interrupted = event.interruption
        break
      case 'headless.turn':
        // Older turns did not say what they ran with, but the run around them did.
        state.headless?.turns.push({
          ...event.turn,
          ...(event.turn.client || !event.turn.session
            ? {}
            : { client: event.turn.session.client, model: state.headless.model }),
        })
        // The angles of a review work at the same time, so one that ended says nothing of the rest.
        if (!event.turn.angle) delete state.headless?.current
        break
      case 'guide.given':
        state.guides = [
          ...(state.guides ?? []),
          { at: event.at, step: event.step, name: event.name },
        ]
        break
      case 'headless.moved-up':
        if (state.headless) {
          const { at, from, to, before, after, attempts } = event
          state.headless.movedUp = { at, from, to, before, after, attempts }
        }
        break
      case 'headless.stopped': {
        tellComments(state, event.stop.comments)
        if (state.headless) {
          state.headless.stop = event.stop
          delete state.headless.current
          delete state.headless.interrupted
          // Older turns did not flag refusals. The stopped event identifies the last turn
          // when it is from the current invocation and the same step.
          const last = state.headless.turns.at(-1)
          if (
            last &&
            last.at >= state.headless.started &&
            event.stop.reason === 'refused' &&
            event.stop.step === last.step
          )
            last.refused = true
        }
        break
      }
      case 'task.noted':
        if (event.note) state.taskNote = event.note
        else delete state.taskNote
        break
      case 'task.accepted':
        state.tasksAccepted = [...(state.tasksAccepted ?? []), event.task]
        break
      case 'policy.reviewed':
        state.review = event.review
        break
      case 'headless.reviewed':
        state.modelReviews = [
          ...(state.modelReviews ?? []),
          {
            id: event.review,
            commit: event.commit,
            tree: event.tree,
            findings: event.findings,
            ...(event.scores ? { scores: event.scores } : {}),
            answers: [],
          },
        ]
        delete state.headless?.current
        break
      case 'build.reviewed': {
        const { gate } = state
        if (!gate) break
        const { stopped, passed } = event.result
        gate.reviews.push({ ...event.result, answers: [] })
        delete gate.stopped
        if (stopped) gate.stopped = stopped
        // After one that passed, a new change has all its rounds again.
        gate.used = passed ? 0 : gate.used + 1
        // The attempts are for making the checks pass, and a correction starts that again.
        if (!passed) state.attempts = 0
        break
      }
      case 'review.extended':
        if (state.gate) {
          state.gate.rounds = event.rounds
          delete state.gate.stopped
        }
        break
      case 'review.accepted':
        heardFrom(state, event.heard)
        if (state.gate) {
          state.gate.accepted = { ...event.accepted, at: event.at }
          restartRounds(state)
        }
        break
      case 'build.answered': {
        // Rounds in use mean that this review holds the build. Later, answers are for its follow-up.
        const review = state.gate?.used ? state.gate.reviews.at(-1) : state.modelReviews?.at(-1)
        if (review)
          review.answers = [
            ...review.answers.filter(({ finding }) => finding !== event.finding),
            {
              finding: event.finding,
              reason: event.reason,
              ...(event.spec ? { spec: event.spec } : {}),
            },
          ].sort((a, b) => a.finding - b.finding)
        break
      }
      case 'build.replanned':
        state.replanned = event.replanned
        // Nothing is approved until the plan is again, so no command builds or commits meanwhile.
        state.specHash = null
        break
      case 'headless.replied':
        settleSpecAnswers(state, 'person')
        delete state.unreproduced
        break
      case 'build.kept':
        closeFollowUp(state)
        state.phase = 'committed'
        break
      case 'policy.overridden':
        state.policyDecisions = state.policyDecisions?.map((decision) =>
          decision.point === event.point && !decision.replaced
            ? { ...decision, replaced: event.note }
            : decision,
        )
        break
      case 'policy.integrated':
        state.integrated = { branch: event.branch, commit: event.commit }
        delete state.factoryStop
        if (state.headless)
          state.headless.stop = {
            reason: 'endpoint',
            message: 'Reached integrated.',
            next: 'Review the integration pull request.',
          }
        break
      case 'policy.merging': {
        const { url, number, branch, head, base, method, at, queued, policy } = event
        state.policyMerge = {
          ...{ url, number, branch, head, base, method, at },
          ...(queued ? { queued } : {}),
        }
        // A merge that was asked for again after an interruption is still one decision.
        state.laterDecisions = [
          ...(state.laterDecisions ?? []).filter(({ point }) => point !== 'merge'),
          { ...policy, at },
        ]
        break
      }
      case 'policy.not-merged':
        if (state.policyMerge) state.policyMerge.refused = event.reason
        // The answer that was lost is known by now.
        if (state.seen)
          state.seen = state.seen.filter(
            ({ action, result }) => action !== 'merge' || result !== 'not known',
          )
        state.laterDecisions = state.laterDecisions?.filter(({ point }) => point !== 'merge')
        break
      case 'policy.merged':
        if (!state.policyMerge) break
        Object.assign(state.policyMerge, {
          commit: event.commit,
          base: event.base,
          mergedAt: event.mergedAt,
        })
        delete state.factoryStop
        if (state.headless)
          state.headless.stop = {
            reason: 'endpoint',
            message: `Merged into ${state.policyMerge.branch} by the policy.`,
            next: `wl release ${state.slug}`,
          }
        break
      case 'policy.merge-checked':
        if (!state.policyMerge) break
        Object.assign(state.policyMerge, {
          ...{ pipeline: event.pipeline, checkedAt: event.at },
          ...(event.checks.length ? { checks: event.checks } : {}),
          ...(event.broke ? { broke: true } : {}),
        })
        break
      case 'policy.reverting':
        if (state.policyMerge)
          state.policyMerge.revert = { url: event.url, number: event.number, head: event.head }
        break
      case 'policy.not-reverted':
        if (state.policyMerge) state.policyMerge.notReverted = event.reason
        break
      case 'policy.reverted':
        if (state.policyMerge?.revert) state.policyMerge.revert.commit = event.commit
        break
      case 'policy.merge-over':
        if (state.policyMerge) state.policyMerge.over = event.by
        break
      case 'pr.ready':
        state.ready = true
        break
      case 'discover.verifying':
        if (state.research) {
          const { client, model } = event
          state.research.check = started(state.research.check, event)
          // A check that is cut short has spent something, and nobody knows how much.
          state.research.checkCosts = [
            ...(state.research.checkCosts ?? []),
            { client, model, seconds: 0, tokens: null },
          ]
        }
        break
      case 'discover.result':
        if (state.research?.check?.id === event.check)
          state.research.check = withResult(state.research.check, event)
        break
      case 'discover.verified':
        if (state.research?.check?.id === event.check) {
          state.research.check = ended(state.research.check, event)
          const cost = state.research.checkCosts?.at(-1)
          if (cost) Object.assign(cost, { seconds: event.seconds, tokens: event.tokens })
        }
        break
      case 'discover.angle':
      case 'discover.angle-reading':
      case 'discover.angle-found':
      case 'discover.angle-read':
      case 'discover.angle-looked':
      case 'discover.angle-turn':
        if (state.research) {
          const angles = withAngle(state.research.angles, event)
          if (angles) state.research.angles = angles
        }
        break
      case 'discover.checked':
      case 'discover.finished':
        if (state.research)
          state.research = { ...state.research, budget: event.budget, spent: event.spent }
        if (event.type === 'discover.finished') {
          state.phase = 'briefed'
          const { answer, findings } = event
          if (state.research && event.looked)
            state.research.check = lookedAt(event.looked, event.at, answer ?? '')
          else if (state.research?.check && answer !== undefined && findings)
            state.research.check = carried(state.research.check, { answer, findings })
          if (state.research && event.without) state.research.without = event.without
          if (state.research && event.found) state.research.found = event.found
        }
        break
      case 'plan.checked':
        if (state.phase !== 'planning') break
        state.planBudget = {
          ...state.planBudget,
          budget: event.budget,
          spent: event.spent,
          ...(event.written === false ? { explored: event.spent } : {}),
        }
        break
      case 'plan.reviewed': {
        const reviews: PlanReviews = state.planReviews ?? { used: 0, reviews: [] }
        state.planReviews = reviews
        const { passed, stopped } = event.result
        reviews.reviews.push(event.result)
        delete reviews.stopped
        if (stopped) reviews.stopped = stopped
        // A question for the person takes no round: their answer changes what there is to review.
        if (passed) reviews.used = 0
        else if (!event.result.asked) reviews.used += 1
        break
      }
      case 'plan.review-extended':
        if (state.planReviews?.gate) {
          state.planReviews.gate.rounds = event.rounds
          delete state.planReviews.stopped
        }
        break
      case 'decision.case-started':
      case 'decision.case-point':
      case 'decision.case-settled':
      case 'decision.case-ended':
        state.cases = withCase(state.cases, event)
        break
      case 'branch.started':
      case 'branch.checked':
        state.base = event.base
        state.commit = event.commit
        state.issue = event.issue ?? state.issue
        if (event.type === 'branch.started') state.branch = event.branch
        state.outside = {
          ...state.outside,
          branch: { name: state.branch ?? '', checks: event.checks },
        }
        state.phase = state.pr?.head === event.commit ? 'in review' : 'committed'
        break
      case 'outcome.updated':
        if (state.outside)
          state.outside = {
            ...state.outside,
            purpose: event.purpose,
            ...(event.rollout ? { rollout: event.rollout } : {}),
          }
        break
      case 'outcome.written':
        heardFrom(state, event.heard)
        if (state.outside) state.outside = { ...state.outside, hash: event.hash }
        break
      case 'run.done':
        state.ended = { at: event.at, ...(event.note ? { note: event.note } : {}) }
        break
      case 'frame.decided':
        delete state.ended
        heardFrom(state, event.heard)
        state.frame = { decision: event.decision, note: event.note, ...seenCase(event) }
        if (state.cases) state.cases = afterDecision(state.cases)
        if (event.decision === 'drop') return { ...state, phase: 'dropped', dropReason: event.note }
        state.phase = event.decision === 'go' ? 'go' : 'on hold'
        break
      case 'plan.approved':
        delete state.ended
        // A new spec needs fresh proof, but the same build keeps its attempts. Keep a failure
        // so reaching the limit still blocks the run (#174).
        if (isUncommittedBuild(state)) {
          const other =
            state.specHash !== event.hash || state.reserved?.hash !== event.reserved?.hash
          if (other && state.lastCheck?.passed) state.lastCheck = null
        } else if (!event.successOnly) state.phase = 'approved'
        if (state.specHash !== event.hash) {
          settleSpecAnswers(state, 'spec')
          // Another spec can need checks that the last one did not.
          if (state.specHash) delete state.reservedWritten
        }
        if (state.planReviews) {
          // What was approved ends its rounds, and a later revision has all of them again.
          state.planReviews.used = 0
          delete state.planReviews.stopped
          if (event.accepted) state.planReviews.accepted = { ...event.accepted, at: event.at }
          else delete state.planReviews.accepted
        }
        if (event.criteria) state.criteria = event.criteria
        approveReserved(state, event.reserved)
        state.specHash = event.hash
        state.workType = event.workType ?? state.workType
        state.issue = event.issue === undefined ? state.issue : event.issue
        state.slices = event.slices ?? state.slices
        if (event.difficulty) state.difficulty = event.difficulty
        else delete state.difficulty
        if (event.slices) {
          // Each scope has a rollout of its own, and this one had not started.
          if (event.scopes) delete state.rollout
          if (event.scopes) state.scopes = event.scopes
          else delete state.scopes
        }
        heardFrom(state, event.heard)
        if (event.budget !== undefined)
          state.planBudget = {
            ...state.planBudget,
            budget: event.budget,
            spent: event.spent ?? null,
            writing: event.writing ?? null,
          }
        break
      case 'plan.published': {
        const { destination, item } = event
        // The items of an earlier destination say nothing about this one.
        const now =
          state.publication?.destination === destination
            ? state.publication
            : { destination, issues: [] }
        const known = now.issues.some(({ slice }) => slice === item.slice)
        const issues = known
          ? now.issues.map((other) => (other.slice === item.slice ? item : other))
          : [...now.issues, item]
        state.publication = item.slice ? { ...now, issues } : { ...now, milestone: item }
        break
      }
      case 'scope.approved':
        if (!releaseStarted(state)) delete state.rollout
        state.slices = event.slices
        if (state.phase === 'planning') state.phase = 'approved'
        break
      case 'build.preparing':
        delete state.ended
        state.preparing = {
          branch: event.branch,
          worktree: event.worktree,
          base: event.base,
          ...(event.pid === undefined ? {} : { pid: event.pid }),
        }
        break
      case 'build.preparation-cleared':
        delete state.preparing
        break
      case 'build.settings-decided':
        state.settingsDecision = event.settings
        heardFrom(state, event.heard)
        break
      case 'build.started':
        delete state.ended
        delete state.planningWorktree
        delete state.preparing
        state.buildStartedAt = event.at
        state.branch = event.branch
        state.base = event.base
        // A build that resumes keeps the checks it began with.
        if (event.checks) state.startChecks ??= event.checks
        state.worktree = event.worktree ?? state.worktree
        state.limit = event.limit
        state.approvals = event.approvals ?? state.approvals
        state.verify = event.verify ?? state.verify
        if (event.gate) state.gate ??= { ...event.gate, used: 0, reviews: [] }
        if (event.setupCommit) state.setupCommits.push(event.setupCommit)
        state.phase = 'building'
        break
      case 'check.unable':
        delete state.unsettled
        state.unable = event.checks
        break
      case 'check.unsettled':
        delete state.unable
        state.unsettled = event.files
        break
      case 'reserved.written': {
        const { count, left, hash, writer, sameModel, grant, problem, turns } = event
        if (turns) state.reserveCosts = [...(state.reserveCosts ?? []), ...turns]
        if (problem) break
        state.reservedWritten = {
          ...{ at: event.at, count, left, writer },
          ...(sameModel ? { sameModel } : {}),
          ...(grant ? { grant } : {}),
        }
        if (!grant || !hash) break
        state.reserved = { hash, count, by: 'model' }
        // They did not run in a check that came before them.
        if (state.lastCheck?.passed && isUncommittedBuild(state)) state.lastCheck = null
        break
      }
      case 'reserved.extended':
        for (const told of state.reserved?.told ?? []) told.since = 0
        break
      case 'reserved.accepted': {
        const last = state.lastCheck
        const attempt = state.history.at(-1)
        if (!last?.reserved || !attempt || !checkedTree(last, event.tree)) break
        last.passed = true
        last.reserved = { ...last.reserved, accepted: event.note }
        attempt.passed = true
        break
      }
      case 'check.recorded':
        delete state.unreproduced
        delete state.unable
        delete state.unsettled
        delete state.unmeasured
        // It takes the place of the one that has the same number.
        if (state.again && state.history.at(-1)?.attempt === event.attempt) state.history.pop()
        delete state.again
        if (event.passed && event.after && !event.rewrites) state.again = event.after
        state.attempts = Math.max(state.attempts, event.attempt)
        state.lastCheck = {
          attempt: event.attempt,
          passed: event.passed,
          tree: event.tree,
          ...(event.after && !state.again ? { after: event.after } : {}),
          ...(event.rewrites?.length ? { rewrites: event.rewrites } : {}),
          ...(event.ignored ? { ignored: event.ignored } : {}),
          checks: event.checks,
          criteria: event.criteria ?? null,
          ...(event.sensitivityProblem ? { sensitivityProblem: event.sensitivityProblem } : {}),
          ...(event.checksChanged ? { checksChanged: event.checksChanged } : {}),
          ...(event.altered ? { altered: event.altered } : {}),
          ...(event.goal ? { goal: event.goal } : {}),
          ...(event.reserved ? { reserved: event.reserved } : {}),
        }
        if (event.reserved && state.reserved) tellReserved(state.reserved, event.reserved.failed)
        state.history.push({
          ...(event.reserved?.failed.length ? { reserved: event.reserved.failed } : {}),
          followUp: state.followUp,
          attempt: event.attempt,
          passed: event.passed,
          failing: [
            ...(event.sensitivityProblem ? ['test sensitivity'] : []),
            ...event.checks.filter((check) => !check.passed).map((check) => check.name),
            ...(event.criteria ?? []).flatMap((criterion, index) =>
              criterion.status === 'failed' ? [`criterion ${index + 1}`] : [],
            ),
            ...(event.reserved?.failed.length ? ['reserved checks'] : []),
            ...(event.ignored?.needed ? ['files that Git ignores'] : []),
            ...(event.goal && event.goal.result !== 'gain' ? ['no gain for its goal'] : []),
          ],
          failedEvidence: [
            ...(event.sensitivityProblem ? [event.sensitivityProblem] : []),
            ...(event.criteria ?? [])
              .filter((criterion) => criterion.status === 'failed')
              .map((criterion) => criterion.evidence),
          ],
        })
        break
      case 'goal.unmeasured':
        state.unmeasured = event.unmeasured
        break
      case 'goal.allowed':
        state.goalAllowed = [...(state.goalAllowed ?? []), ...event.ids]
        delete state.unmeasured
        break
      case 'check.baseline':
        state.baseline = {
          at: event.checkedAt ?? event.at,
          commit: event.commit,
          tree: event.tree,
          passed: event.passed,
          checks: event.checks,
          ...(event.variables ? { variables: event.variables } : {}),
        }
        break
      case 'pr.observed':
        state.prObservation = event.observation
        break
      case 'pr.followUp':
        state.hostFeedback = event.feedback
        state.followUps = (state.followUps ?? 0) + 1
        if (event.feedback.waiting) state.waitingComments = event.feedback.waiting
        break
      case 'build.committed':
        delete state.hostFeedback
        closeFollowUp(state)
        // A reworded commit replaces the one it rewords; any other is one more build commit.
        if (event.reworded && state.commit)
          state.buildCommits = state.buildCommits.map((sha) =>
            sha === state.commit ? event.commit : sha,
          )
        else state.buildCommits.push(event.commit)
        state.commit = event.commit
        state.committedTree = event.tree ?? null
        // It was committed like that, and a later check cannot take it back.
        if (state.again && state.lastCheck) state.lastCheck.after = state.again
        delete state.again
        state.merging = null
        state.why = event.why ?? state.why
        // A reworded commit keeps the build in review if a pull request is already open.
        // A follow-up can end without a change, and then its pull request is still the same one.
        if (!event.reworded)
          state.phase = state.pr?.head === event.commit ? 'in review' : 'committed'
        break
      case 'build.updating':
        state.merging = { base: event.base, conflicts: event.conflicts }
        // From here on, what the base brought is not part of the change.
        if (state.gate) state.gate.base = event.base
        break
      case 'build.reopened':
        delete state.ready
        // Read before the phase changes: only a build waiting on its review reopens for it.
        if (state.phase === 'committed' && !state.pr) {
          const review = state.modelReviews?.at(-1)
          if (review?.findings.length && !review.followUp && review.tree === state.committedTree)
            review.followUp = 'open'
        }
        state.phase = 'building'
        restartRounds(state)
        state.followUp += 1
        if (event.update) state.updates += 1
        state.attempts = 0
        state.lastCheck = null
        delete state.again
        delete state.unsettled
        state.limit = event.limit ?? state.limit
        break
      case 'pr.updated':
        if (state.pr) state.pr.head = event.commit
        state.phase = 'in review'
        break
      case 'pr.closed':
        state.phase = 'closed'
        break
      case 'run.dropped':
        // A build already in flight can finish a command after the drop. The drop is final;
        // the events stay in the log, but they cannot put that run back in progress (#177).
        // Following a change that wl did not build can stop, and the change stays where it is.
        if (state.merge && !state.outside) break
        if (!state.goalOf) return { ...state, phase: 'dropped', dropReason: event.reason }
        state.phase = 'dropped'
        state.dropReason = event.reason
        break
      case 'rehearse.refused':
        state.unrehearsed = event.reason
        break
      case 'success.rehearsed':
        delete state.unrehearsed
        break
      case 'pr.merged': {
        delete state.unrehearsed
        // Older merges only record their result. Use the published head, not a local follow-up.
        const head = event.head ?? state.pr?.head
        state.merge = {
          commit: event.commit,
          at: event.mergedAt,
          ...(event.confirmed === undefined ? {} : { confirmed: event.confirmed }),
          ...(head ? { head } : {}),
        }
        state.phase = 'released'
        break
      }
      case 'release.launch':
        state.launch = event.launch
        break
      case 'release.deployment-pending':
        state.deploymentPending = true
        break
      case 'release.deployment-settled':
      case 'learn.checked':
        delete state.deploymentPending
        break
      case 'learn.slice-completed':
        delete state.deploymentPending
        state.phase = 'learned'
        break
      case 'rollout.updated':
        heardFrom(state, event.heard)
        state.rollout = event.rollout
        if (event.decisionState)
          state.decisionState = { ...state.decisionState, rollout: event.decisionState }
        break
      case 'metric.read':
        state.metrics = [
          ...(state.metrics ?? []).filter(({ metric }) => metric !== event.report.metric),
          event.report,
        ]
        if (state.toolMetrics)
          state.toolMetrics = state.toolMetrics.filter(
            ({ metric }) => metric !== event.report.metric,
          )
        break
      case 'metric.tool-read':
        state.toolMetrics = [
          ...(state.toolMetrics ?? []).filter(({ metric }) => metric !== event.report.metric),
          event.report,
        ]
        if (state.metrics)
          state.metrics = state.metrics.filter(({ metric }) => metric !== event.report.metric)
        break
      case 'criterion.confirmed':
        state.confirmations = [
          ...(state.confirmations ?? []).filter(
            ({ criterion }) => criterion !== event.confirmation.criterion,
          ),
          event.confirmation,
        ]
        break
      case 'learn.flag-removal':
        state.flagRemoval = event.followUp
        break
      case 'learn.board': {
        const { destination, evidence, url, file, content, at } = event
        heardFrom(state, event.heard)
        // Text for somebody else to use leaves the board as it was until they say that it is done.
        state.board =
          evidence === 'prepared'
            ? { destination, ...state.board, prepared: { file: file ?? '', content } }
            : { destination, ...(url ? { url } : {}), evidence, at, content }
        break
      }
      case 'errors.known':
        heardFrom(state, event.heard)
        state.knownErrors = [
          ...(state.knownErrors ?? []).filter(({ id }) => id !== event.error.id),
          event.error,
        ]
        break
      case 'learn.checkpoint':
        delete state.deploymentPending
        if (event.checkpoint.decision && state.cases) state.cases = afterDecision(state.cases)
        if (event.decisionState)
          state.decisionState = { ...state.decisionState, checkpoint: event.decisionState }
        state.checkpoints = {
          next: null,
          waitingForExposure: false,
          history: [
            ...(state.checkpoints?.history ?? []).filter(
              ({ anchor, day }) =>
                anchor !== event.checkpoint.anchor || day !== event.checkpoint.day,
            ),
            event.checkpoint,
          ],
        }
        break
      case 'learn.recorded':
        delete state.deploymentPending
        if (event.decisionState)
          state.decisionState = { ...state.decisionState, learn: event.decisionState }
        if (event.impact) state.impact = event.impact
        heardFrom(state, event.heard)
        // The person can always change it, and the record keeps both.
        if (!event.policy && state.laterDecisions)
          state.laterDecisions = state.laterDecisions.map((made) =>
            made.point === 'learn' && !made.replaced
              ? { ...made, replaced: `${event.decision}${event.note ? `: ${event.note}` : ''}` }
              : made,
          )
        if (state.learned?.decision !== event.decision) delete state.nextTask
        state.learned = {
          ...{ decision: event.decision, note: event.note ?? null, ...seenCase(event) },
          ...(event.policy ? { policy: event.policy.id } : {}),
        }
        if (state.cases) state.cases = afterDecision(state.cases)
        state.phase = 'learned'
        break
      case 'learn.next-task':
        state.nextTask = { ...event.task, at: event.at }
        break
      case 'notes.retired':
        state.notesRetired = event.reason
        break
      case 'build.unreproduced':
        state.unreproduced = event.found
        break
      case 'build.noted':
        state.notes.push(event.note)
        break
      case 'pr.opened':
        state.pr = {
          url: event.url,
          number: event.number,
          ...(state.commit ? { head: state.commit } : {}),
        }
        state.phase = 'in review'
        if (event.policy?.point === 'ready') state.ready = true
        break
    }
  }
  if (
    state.phase === 'building' &&
    state.lastCheck &&
    !state.lastCheck.passed &&
    state.limit !== null &&
    state.attempts >= state.limit
  )
    state.phase = 'blocked'
  return state
}

type Reserved = NonNullable<RunState['reserved']>

/** The builder reads each rule that failed, and learns a little about it every time. */
function tellReserved(reserved: Reserved, failed: readonly string[]): void {
  // The change got past all of them, so what comes later is other work.
  if (!failed.length) for (const told of reserved.told ?? []) told.since = 0
  for (const rule of failed) {
    const told = reserved.told?.find((known) => known.rule === rule)
    if (told) {
      told.times += 1
      told.since += 1
    } else reserved.told = [...(reserved.told ?? []), { rule, times: 1, since: 1 }]
  }
}

/** A rule that the person corrected was wrong, so what it sent back was no attempt of the builder. */
function approveReserved(
  state: RunState,
  now: Extract<RunEvent, { type: 'plan.approved' }>['reserved'],
): void {
  const corrected = now?.corrected ?? state.reserved?.told?.map(({ rule }) => rule) ?? []
  const wrong = (rules: readonly string[] | undefined) =>
    Boolean(
      rules?.length && (!now || now.corrected) && rules.every((rule) => corrected.includes(rule)),
    )
  const given = state.history.filter(({ reserved }) => wrong(reserved))
  if (given.length) {
    state.history = state.history.filter((attempt) => !given.includes(attempt))
    const own = given.filter(({ followUp }) => followUp === state.followUp)
    state.attempts = Math.max(0, state.attempts - own.length)
  }
  if (wrong(state.lastCheck?.reserved?.failed)) state.lastCheck = null
  const told = state.reserved?.told?.filter(({ rule }) => !(now?.corrected ?? []).includes(rule))
  const by = state.reserved?.hash === now?.hash ? state.reserved?.by : undefined
  if (now)
    state.reserved = {
      ...{ hash: now.hash, count: now.count },
      ...(told?.length ? { told } : {}),
      ...(by ? { by } : {}),
    }
  else delete state.reserved
}

/** Keeps whether the latest decision went unchecked, so wl status can say so (#275). */
function heardFrom(state: RunState, heard: Heard | undefined): void {
  if (heard === 'unknown') state.unheard = true
  else delete state.unheard
}

/**
 * Whether a working tree is the one the last check ran on: as it was checked, or as the checks
 * left it. They only differ in what `rewritten-files` names, because anything else that changes is
 * checked again (#703).
 */
export function checkedTree(last: { tree: string; after?: string }, tree: string): boolean {
  return tree === last.tree || tree === last.after
}
