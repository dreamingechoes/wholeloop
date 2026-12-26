// The controller advances from recorded state. Native summaries never stand in for a step.

import { AgentEnvironmentError, agentEnvironment } from '../agent/environment.js'
import { quietGit } from '../agent/quiet.js'
import { endLeftovers } from '../agent/turn.js'
import { buildCommand } from '../build/command.js'
import { loadRun, type RunContext, requireActiveRun, requireOwnPlan } from '../build/context.js'
import { unsettledNext, unsettledText } from '../build/exact.js'
import { workingTree } from '../build/tree.js'
import { requireRoot } from '../check/command.js'
import { readConfig, worktreesOn } from '../check/config.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { criteriaStop, personCriteria } from '../confirm/standing.js'
import type { headlessReport, headlessStop } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { outlookLine, tightLine } from '../cost/forecast.js'
import { modelCosts, modelLine } from '../cost/models.js'
import { forecastResults, lookAhead } from '../cost/outlook.js'
import { standing } from '../factory/escalation.js'
import { moveCards } from '../factory/move.js'
import { GO_ON, goesOn, taskStop } from '../factory/task-now.js'
import { unmeasuredText } from '../goal/lines.js'
import { GuideProblem, type PickedGuide, pickGuide } from '../guides/give.js'
import { hostProblem } from '../hosts/answer.js'
import { tell } from '../log/story.js'
import { approvalLines } from '../plan/approval.js'
import { approvalFor } from '../plan/budget.js'
import { startPlan } from '../plan/command.js'
import { sliceRuns, waitingFor } from '../plan/initiative.js'
import { isWorkType } from '../plan/naming.js'
import { answerTo, proposalStop, refusedStop } from '../plan/proposal.js'
import {
  reservedMoved,
  reservedRounds,
  reservedSpent,
  reservedStands,
  reservedStop,
} from '../plan/reserved.js'
import { reviewedLines } from '../plan/review-lines.js'
import { planFile, proposedText, readyText, standingOf } from '../plan/standing.js'
import { shownPath } from '../plan/workspace.js'
import { ALTERED, angleReview } from '../policy/angle-review.js'
import { askedFor, decidesAlone, decisionLine } from '../policy/decision.js'
import { requireIsolation } from '../policy/isolation.js'
import {
  activePolicy,
  applyBudget,
  approvalRestriction,
  ask,
  budgetRefusal,
  type Policy,
  policyForRun,
  policySummary,
  usageFor,
} from '../policy/policy.js'
import { proposalNow } from '../policy/proposal.js'
import {
  noneReserved,
  reservedLevels,
  reservedNeed,
  reservedProblem,
  reservesHere,
} from '../policy/reserved.js'
import { underGrant } from '../policy/variables.js'
import { prCommand } from '../pr/command.js'
import { feedbackFor, forCurrentHead, readPrStatus, strangersNote } from '../pr/status.js'
import { choicesFor as gateChoices, stopText } from '../review/gate.js'
import { heldGate } from '../review/held.js'
import { standingNow } from '../review/round.js'
import { patience, systemClock } from '../shared/clock.js'
import { baseCommit, defaultBranch } from '../shared/git.js'
import { UNANSWERED } from '../shared/heard.js'
import { unreproducedText } from '../signals/proof.js'
import { unownedLock } from '../state/factory.js'
import { storeRoot } from '../state/location.js'
import { checkedTree, isUncommittedBuild, projectRun, type RunState } from '../state/project.js'
import { findRun, listRuns } from '../state/runs.js'
import {
  appendEvent,
  newRunId,
  readRun,
  readRunFile,
  repositoryLock,
  takeRepositoryTask,
} from '../state/store.js'
import { keepProofs } from '../view/proof/keep.js'
import { reviewFromAngles, reviewSpecFromAngles, runPlan, specPlan } from './angles.js'
import { buildChoice, choiceName, choicesFor, type ModelStep } from './choice.js'
import {
  angleNeeds,
  buildersOf,
  buildGate,
  clientAdapter,
  currentChoices,
  neededChoices,
  requireAngles,
  requireClients,
  reserveChoices,
  reserveNeeds,
  reviewModeOf,
  reviewsOn,
  withAngles,
} from './clients.js'
import type { Correction } from './correction.js'
import { earlierBuild } from './earlier-build.js'
import { buildLevel, escalationOn, movedInThisBuild, movedLine, moveUp } from './escalation.js'
import { type HeadlessStep, isOwnTerminal, ownTerminal, type RunStep } from './guard.js'
import { answerInUse, openAttempt } from './interruption.js'
import { limitDetails, limitProblem, resumesAt, type SharedPolicy, withShare } from './limit.js'
import {
  baseProblem,
  environmentProblem,
  type ProjectProblem,
  untilSolved,
} from './project-problem.js'
import { publish } from './publish.js'
import { hostWait, pullRequestStop, waitingStop } from './pull-request.js'
import { settleRun } from './recovery.js'
import { specWanted, specWantedStop } from './replan.js'
import {
  AnswerRefused,
  askingTurn,
  asksForSpec,
  heardSinceStop,
  isQuestion,
  notReadyText,
  openProblems,
  RESULT_DECISION,
  RunBusy,
  readyDecision,
  readySinceReply,
  recordedAnswer,
  replyProblem,
  SPEC_DECISION,
  SPEC_READY,
  workSinceStop,
} from './reply.js'
import { reserveForRun } from './reserve.js'
import {
  keepCommit,
  openReview,
  pendingReview,
  type RunReview,
  recordReview,
  reviewLines,
  reviewStop,
  reviewSummaryOf,
} from './review.js'
import { specStop } from './spec-review.js'
import { type Reply, takeTurn } from './turn.js'
import { turnLine } from './turn-line.js'
import { openPlanWorktree, removePlanWorktree } from './workspace.js'

const USAGE =
  'wl run <slug> [--reply "<answer>"] [--client <id>] [--model <id>] [--guide <name>] [--json]'
/** How often the host is asked about its checks, and for how long before the draft is left as it is. */
const HOST_EVERY_MS = 15_000
const HOST_MS = 30 * 60_000
const IDEA =
  'wl run --idea "<text>" --type <kind> [--client <id>] [--model <id>] [--guide <name>] [--json]'
export type HeadlessReport = Value<typeof headlessReport>
type Stop = Value<typeof headlessStop>

function stop(reason: Stop['reason'], message: string, next: string, step?: HeadlessStep): Stop {
  return { reason, message, next, ...(step ? { step } : {}) }
}

/** Why a run may start nothing more, when its limits or those of the day say so. */
function spentStop(
  run: RunState,
  policy: SharedPolicy,
  usage: ReturnType<typeof usageFor>,
  now: number,
): Stop | null {
  const limited = limitProblem(policy, usage, now)
  if (!limited) return null
  const { problem, resumes } = limited
  const { message, next } =
    resumes || /(?:output token|time) limit/.test(problem)
      ? limitDetails(run, usage, problem, resumes)
      : { message: problem, next: 'Review wl policy show and the run cost.' }
  return { ...stop('limit', message, next), ...(resumes ? { resumes } : {}) }
}

const projectOf = (project: ProjectProblem | undefined) => (project ? { project } : {})

const unableText = (checks: NonNullable<RunState['unable']>) =>
  checks.map(({ name, reason }) => `${name}, because ${reason}`).join('; ')

const hostStop = ({ message, next }: CliError): Stop => ({
  ...stop('refused', message, next, 'pull request'),
  ...projectOf(hostProblem(message)),
})

function needsPerson(slug: string, step: HeadlessStep, message: string, next?: string) {
  return stop('person', message, next ?? `wl run ${slug} --reply "<answer>"`, step)
}

/** What the person is asked to approve, as wl plan check shows it. */
function shownSpec(
  context: RunContext,
  cwd: string,
  env: NodeJS.ProcessEnv,
): Pick<HeadlessReport, 'approve'> {
  const text = readyText(context)
  if (text === null) return {}
  const file = shownPath(cwd, planFile(context.root, context.run))
  return { approve: approvalFor(context, text, file, env) }
}

/** The person or another reviewer left findings on the committed tree. */
const reviewOpen = (run: RunState) =>
  Boolean(run.review?.findings.length && run.review.tree === run.committedTree)

function needsRework(run: RunState, person: boolean) {
  return Boolean(
    !run.merge &&
      !run.integrated &&
      run.phase !== 'building' &&
      run.phase !== 'blocked' &&
      run.commit &&
      (reviewOpen(run) || feedbackFor(run, person)),
  )
}

const unbuilt = (run: RunState) =>
  !run.commit || run.phase === 'building' || run.phase === 'blocked'
const building = (run: RunState, person: boolean) => unbuilt(run) || needsRework(run, person)

/** What the review of a build says about its files now, once their checks passed. */
function heldNow({ root, run, work }: RunContext) {
  if (!heldGate(run) || !run.lastCheck?.passed) return null
  const tree = workingTree(work)
  return checkedTree(run.lastCheck, tree) ? standingNow(root, run, tree) : null
}

/** The criteria of the checked files that the person has not said to be met. */
function criteriaLeft({ run, store, work }: RunContext, step: HeadlessStep): Stop | null {
  if (!run.lastCheck?.passed || !checkedTree(run.lastCheck, workingTree(work))) return null
  const left = criteriaStop(
    run.slug,
    personCriteria(run, readRunFile(store, run.id, 'spec.md') ?? ''),
    step === 'pull request',
  )
  return left ? { ...needsPerson(run.slug, step, left.message, left.next), ...left } : null
}

/** The person approves the result, and first reads that it alters how it is checked. */
const resultText = (review: ReturnType<typeof angleReview>) =>
  'problem' in review && review.problem.startsWith(ALTERED)
    ? `${RESULT_DECISION} ${review.problem}`
    : RESULT_DECISION

/** The steps of a run that will still need a model to reach the policy's endpoint. */
export function modelSteps(
  run: RunState | null,
  until: Policy['until'],
  reviewing = false,
  person = false,
): ModelStep[] {
  const builds = until !== 'planned' && (!run || building(run, person))
  // A committed build that still has to be reviewed can come back for a follow-up.
  const reviews =
    reviewing && until !== 'planned' && (builds || (run && pendingReview(run, true) !== null))
  return [
    ...(run?.specHash ? [] : (['plan'] as const)),
    ...(builds || reviews ? (['build'] as const) : []),
    ...(reviews ? (['review'] as const) : []),
  ]
}

export function endpoint(run: RunState): Policy['until'] | 'none' {
  if (run.integrated) return 'integrated'
  // What the host asks for later does not take back the pull request that is there.
  if (unbuilt(run) || (reviewOpen(run) && !run.merge)) return run.specHash ? 'planned' : 'none'
  if (run.pr?.head && run.pr.head !== run.commit) return 'built'
  if (run.ready) return 'ready'
  if (run.pr) return 'draft'
  if (run.commit) return 'built'
  return run.specHash ? 'planned' : 'none'
}

/** Each one is a new session, and the limits of the run count all of them. */
const READ_CORRECTIONS = 3

const endpoints = ['none', 'planned', 'built', 'draft', 'ready', 'integrated']
function nextStep(
  context: RunContext,
  grant: Policy,
  reply: boolean,
  env: NodeJS.ProcessEnv,
  person = false,
  reviewing = false,
  now = Date.now(),
): RunStep | Stop {
  const { run, store, work, root } = context
  if (run.phase === 'dropped' && run.goalOf)
    return stop(
      'limit',
      `${run.slug} ended: ${(run.dropReason ?? 'dropped').replace(/\.$/, '')}.`,
      `wl goal ${run.goalOf.slug} shows what is left.`,
    )
  if (run.unmeasured && !reply)
    return needsPerson(
      run.slug,
      'build',
      `${unmeasuredText(run.unmeasured)} No attempt was used.`,
      run.unmeasured.kind === 'measure changed'
        ? `Let it with wl goal ${run.unmeasured.goal.slug} --allow ${run.slug} and continue with wl run ${run.slug}. Or ask for another way with wl run ${run.slug} --reply "<answer>".`
        : `Correct what failed, then continue with wl run ${run.slug} --reply "<what you did>".`,
    )
  const held = grant.until === 'planned' ? null : heldNow(context)
  const asked = pullRequestStop(run, readRun(store, run.id), grant, person)
  if (asked) return asked
  // A person who says more about the failure starts the build again with their words.
  if (run.unreproduced && !reply)
    return needsPerson(
      run.slug,
      'build',
      unreproducedText(run, run.unreproduced),
      `Answer with what is missing: wl run ${run.slug} --reply "<answer>". Or end it with wl drop ${run.slug} "<why>".`,
    )
  if (reviewing && run.specHash && grant.until !== 'planned') {
    const pending = pendingReview(run, run.history.length < grant.attempts)
    if (pending) return pending === 'review' ? 'review' : 'build'
  }
  const rework = needsRework(run, person)
  if (!person && !rework && forCurrentHead(run)) {
    const waiting = waitingStop(run)
    if (waiting) return waiting
  }
  if (!rework && endpoints.indexOf(endpoint(run)) >= endpoints.indexOf(grant.until))
    return stop('endpoint', `Reached ${grant.until}.`, 'Review the recorded work.')
  if (!run.specHash) {
    const standing = reply ? null : standingOf(context)
    if (standing === 'review') return 'review'
    if (standing === 'correct') return 'plan'
    const written = reply || !run.criteria || standing === 'stopped' ? null : proposedText(context)
    const proposed = written && proposalNow(context, grant, written, env)
    // What the review asks is in the text by now, next to the criteria that it is about.
    if (
      proposed &&
      (proposed.problem ||
        standing === 'question' ||
        (proposed.questions.length && !decidesAlone(grant, context, env)))
    ) {
      const { message, next, proposal } = proposalStop(run, proposed)
      return { ...needsPerson(run.slug, 'plan', message, next), proposal }
    }
    if (standing === 'question') {
      const { message } = specStop(run, standing)
      return needsPerson(run.slug, 'plan', message)
    }
    if (standing === 'stopped') {
      const { message, next } = specStop(run, standing)
      return { ...needsPerson(run.slug, 'plan', message, next), held: true }
    }
    const checked = readRun(store, run.id)
      .slice()
      .reverse()
      .find((event) => event.type === 'plan.checked')
    if (
      !reply &&
      checked?.type === 'plan.checked' &&
      checked.approvalHash &&
      (!askedFor(run, grant) ||
        !grant.points.includes('spec') ||
        approvalRestriction(root, env, 'spec') ||
        (work !== root && approvalRestriction(work, env, 'spec')))
    )
      return needsPerson(
        run.slug,
        'plan',
        readySinceReply(readRun(store, run.id)) ? SPEC_READY : SPEC_DECISION,
      )
    return 'plan'
  }
  if (building(run, person)) {
    // A turn would only find out at its first check, and nobody but the person can approve them.
    if (!reservedStands(store, run)) {
      const { message, next } = reservedMoved(run.slug)
      return needsPerson(run.slug, 'build', message, next)
    }
    const rounds = reservedRounds(root, store)
    const spent = reservedSpent(run, rounds)
    if (spent.length) {
      const { message, next } = reservedStop(run.slug, spent, rounds)
      return { ...needsPerson(run.slug, 'build', message, next), held: true }
    }
    const wanted = reply ? null : specWanted(run)
    if (wanted) {
      // What a pull request already shows is changed by the person, and not by a plan behind it.
      const able = isUncommittedBuild(run) && run.phase !== 'blocked'
      const left = run.history.length < grant.attempts
      if (able && left && !run.replanned && decidesAlone(grant, context, env)) return 'plan'
      const { message, next } = specWantedStop(run.slug, wanted, Boolean(run.replanned))
      return needsPerson(run.slug, 'build', message, next)
    }
    if (
      run.phase === 'blocked' ||
      (run.history.length >= grant.attempts && (rework || !run.lastCheck?.passed))
    )
      return stop(
        'limit',
        `The build reached its ${run.history.length >= grant.attempts ? grant.attempts : (run.limit ?? grant.attempts)} attempts.`,
        rework
          ? 'Review the remaining authorization with wl policy show.'
          : `Review the failed checks with wl build finish ${run.slug}.`,
      )
    if (held === 'review') return 'review'
    if (held === 'stopped' && run.gate)
      return {
        ...needsPerson(
          run.slug,
          'build',
          `${stopText(run.gate)} Nothing was committed.`,
          `Look at it with wl review show ${run.slug}. Then choose one: ${gateChoices(run.slug, run.gate.rounds).join('; ')}.`,
        ),
        held: true,
      }
    if (held === 'correct' && run.history.length >= grant.attempts)
      return stop(
        'limit',
        `The build used its ${grant.attempts} attempts, and its review still has open findings. Nothing was committed.`,
        `See them with wl review show ${run.slug}.`,
      )
    if (held === 'correct') return 'build'
    const unproved = grant.points.includes('result') ? reservedProblem(context, grant) : null
    if (
      !reply &&
      !rework &&
      (run.approvals === 'spec-and-result' ||
        approvalRestriction(root, env, 'result') ||
        (work !== root && approvalRestriction(work, env, 'result'))) &&
      run.lastCheck?.passed &&
      checkedTree(run.lastCheck, workingTree(work)) &&
      (!grant.points.includes('result') ||
        approvalRestriction(root, env, 'result') ||
        (work !== root && approvalRestriction(work, env, 'result')) ||
        (run.review && checkedTree(run.lastCheck, run.review.tree)
          ? run.review.findings.length
          : held !== 'passed' ||
            unproved ||
            'problem' in angleReview(context, grant, workingTree(work), env)))
    )
      return needsPerson(
        run.slug,
        'build',
        `${resultText(angleReview(context, grant, workingTree(work), env))}${unproved ? ` ${unproved}` : ''}`,
        `Review with wl build finish ${run.slug}, then answer with wl run ${run.slug} --reply "<answer>".`,
      )
    // The policy takes the result, and some of its criteria can be only for the person to see.
    const decides = run.approvals === 'spec-and-result' && grant.points.includes('result')
    const left = !reply && !rework && decides ? criteriaLeft(context, 'build') : null
    if (left) return left
    return 'build'
  }
  if (!run.pr || (run.pr.head && run.pr.head !== run.commit)) return 'pull request'
  if (run.ready)
    return needsPerson(
      run.slug,
      'pull request',
      'The integration branch has not received the reviewed pull request.',
      'Run wl factory to integrate reviewed work under an integration policy.',
    )
  const read = run.review?.tree === run.committedTree
  const angles =
    read || !run.committedTree ? null : angleReview(context, grant, run.committedTree, env)
  const unproved = reservedProblem(context, grant)
  if (
    !grant.points.includes('ready') ||
    (read ? run.review?.findings.length : !angles || 'problem' in angles || unproved)
  )
    return {
      ...needsPerson(
        run.slug,
        'pull request',
        `Review the committed tree ${run.committedTree}. Marking the pull request ready needs a clear review and authorization.${grant.review && angles && 'problem' in angles ? ` ${angles.problem}` : ''}${unproved && !read ? ` ${unproved}` : ''}`,
        `Review ${run.pr.url}, then run wl run ${run.slug} --reply "approve", or wl policy review ${run.slug} --finding "<finding>".`,
      ),
      ...(run.committedTree ? { fingerprint: run.committedTree } : {}),
    }
  const left = criteriaLeft(context, 'pull request')
  if (left) return left
  const waits = read ? null : hostWait(run, readRun(store, run.id), now)
  if (waits)
    return {
      ...stop(
        'endpoint',
        waits,
        `A factory watch marks it ready once they pass. wl run ${run.slug} waits for them too.`,
      ),
      waiting: true,
    }
  return 'pull request'
}

/**
 * What a published pull request asks of a policy, with nobody typing: a follow-up, the person, or
 * nothing (null).
 */
export function pullRequestNext(
  context: RunContext,
  grant: Policy,
  env: NodeJS.ProcessEnv,
  now = Date.now(),
): 'follow-up' | 'ready' | Stop | null {
  const { run, store } = context
  if (endpoints.indexOf(grant.until) < endpoints.indexOf('draft')) return null
  const asked =
    pullRequestStop(run, readRun(store, run.id), grant, false) ??
    (feedbackFor(run, false) ? null : waitingStop(run))
  if (asked) return asked
  if (feedbackFor(run, false)) {
    const next = nextStep(context, grant, false, env)
    return typeof next === 'string' ? 'follow-up' : next
  }
  // Only a review by angles goes on by itself. A person who has to review was already told.
  if (!grant.review || run.ready || endpoints.indexOf(grant.until) < endpoints.indexOf('ready'))
    return null
  const next = nextStep(context, grant, false, env, false, false, now)
  if (next === 'pull request') return 'ready'
  return typeof next === 'string' || next.reason === 'endpoint' ? null : next
}

/** Whether no turn of the plan or of the first build has started yet. */
const startsStep = (run: RunState, step: 'plan' | 'build') =>
  !run.commit && !run.headless?.turns.some((turn) => turn.step === step && !turn.review)

interface Options {
  client?: string
  model?: string
  /** The guide of its steps, whatever the settings say. */
  guide?: string
  reply?: string
  share?: { tokens: number; seconds: number }
  person?: boolean
  /**
   * Stay until the checks of the host end. The factory looks again at its next pass instead, except
   * with an integration branch, where the next item needs this one.
   */
  waits?: boolean
  /** The id of an answer wl answer recorded from the person's own terminal. */
  answer?: string
}

function holdRun(store: string, root: string, run: string): () => void {
  const release = takeRepositoryTask(store, root, run)
  if (release) return release
  const lock = repositoryLock(store, root, run)
  if (lock?.state === 'unknown')
    throw new RunBusy(
      'This run has a lock that does not show whether its controller is still running.',
      EXIT.refused,
      unownedLock(lock.path),
    )
  throw new RunBusy(
    'A controller already holds this run. Check whether it is still running.',
    EXIT.refused,
    'ask the person to decide, or to change the policy.',
  )
}

export async function drive(slug: string, io: Io, given: Options): Promise<HeadlessReport> {
  if (given.reply !== undefined) ownTerminal(io.env)
  const { root, store, run } = loadRun(io, slug, USAGE)
  if (openAttempt(readRun(store, run.id)) < 0) {
    const restore = quietGit(root, io.env)
    try {
      return await control(slug, io, given)
    } finally {
      restore()
    }
  }
  const grant = activePolicy(store, root)
  // The record of a dead controller reads like that of a live one. Only the lock tells them apart,
  // so it is held from before the recovery until the run stops.
  const unlock = holdRun(store, root, run.id)
  const restore = quietGit(root, io.env)
  try {
    const parked = await settleRun(slug, io, policyForRun(grant, run))
    return await control(slug, io, given, { unlock, parked })
  } finally {
    restore()
    unlock()
  }
}

async function control(
  slug: string,
  own: Io,
  given: Options,
  recovered?: { unlock: () => void; parked: Stop | null },
): Promise<HeadlessReport> {
  let initial = loadRun(own, slug, USAGE)
  const { root, store } = initial
  const grant = policyForRun(activePolicy(store, root), initial.run)
  const io = underGrant(own, grant)
  let inspectionError: CliError | undefined
  if (
    initial.run.pr &&
    initial.run.pr.head === initial.run.commit &&
    !initial.run.merge &&
    !initial.run.integrated
  ) {
    try {
      readPrStatus(initial, io)
      initial = loadRun(io, slug, USAGE)
    } catch (error) {
      if (!(error instanceof CliError)) throw error
      inspectionError = error
    }
  }
  const changed =
    given.reply === undefined
      ? undefined
      : standing(initial.run, readRun(store, initial.run.id)).stop?.task
  if (changed && given.reply !== undefined) {
    if (!goesOn(given.reply))
      return ask(
        `Its task changed. Answer ${GO_ON} to go on with the work as it is, or leave it with wl drop ${slug} "<why>".`,
      )
    appendEvent(store, initial.run.id, root, { type: 'task.accepted', task: changed })
    given = { ...given, reply: undefined }
    initial = loadRun(io, slug, USAGE)
  }
  const { run } = initial
  if (run.kind !== 'change' || !grant.kinds.includes(run.workType))
    return ask(`The policy does not cover ${run.workType} ${run.kind} work.`)
  // With a minimum the review comes before the commit, whatever the setting for advice says.
  const gated = run.branch ? Boolean(run.gate) : buildGate(root, store, io.env) !== null
  const mode = gated ? 'angles' : reviewModeOf(root, store)
  const reviewing = mode !== 'off'
  if (
    (endpoints.indexOf(endpoint(run)) < endpoints.indexOf(grant.until) ||
      needsRework(run, Boolean(given.person)) ||
      (reviewing && !gated && grant.until !== 'planned' && pendingReview(run, false))) &&
    (!worktreesOn(readConfig(root)) || (run.branch && initial.work === root))
  )
    return ask(
      'Headless builds need an available worktree and the repository’s worktree setting on.',
    )
  const events = readRun(store, run.id)
  // What a dead controller was doing with the person's words is judged from the stop they answered.
  const interrupted = openAttempt(events) >= 0
  const inUse = given.reply === undefined && given.answer === undefined ? answerInUse(events) : null
  const asked = inUse?.asked ?? run
  const last = askingTurn(asked.headless)
  const priorStop = asked.headless?.stop
  // The answer is read from the record, so no caller can supply the person's words itself.
  const answer = given.answer === undefined ? null : recordedAnswer(events, given.answer)
  if (given.answer !== undefined && answer === null)
    throw new AnswerRefused(
      'The run moved on after the answer was recorded.',
      EXIT.refused,
      `continue with wl run ${slug}.`,
    )
  const options: Options = inUse
    ? // The words only count in the session that asked for them, whatever client was named since.
      { ...given, reply: inUse.text, client: undefined, model: undefined }
    : answer === null
      ? given
      : { ...given, reply: answer }
  const choices = choicesFor(run, options, currentChoices(root, store, io.env, options), reviewing)
  const { client, model, steps } = choices
  if (options.client) clientAdapter(options.client, USAGE)
  // Read once, so a setting changed in the middle of a run cannot move its build.
  const escalate = escalationOn(root, store)
  /** What a step runs with now. A build follows the level of its task. */
  const choiceOf = (step: ModelStep, run: RunState) =>
    step === 'build' ? buildChoice(steps, buildLevel(run)) : steps[step]
  const format = (state: RunContext, outcome: Stop): HeadlessReport => {
    const { run } = state
    const warning = policySummary(store, root).warning
    const turns = run.headless?.turns ?? []
    const models = modelCosts(turns)
    const forecasts = forecastResults(readRun(store, run.id))
    const review = reviewSummaryOf(run)
    return {
      run: run.id,
      slug: run.slug,
      endpoint: endpoint(run),
      started: run.headless?.started ?? new Date().toISOString(),
      client,
      model,
      steps,
      ...(run.difficulty ? { difficulty: run.difficulty } : {}),
      ...(run.headless?.movedUp ? { movedUp: run.headless.movedUp } : {}),
      turns,
      ...(models.length ? { models } : {}),
      ...(forecasts.length ? { forecasts } : {}),
      ...(run.planReviews?.reviews.length ? { planReviews: run.planReviews } : {}),
      ...(review ? { review } : {}),
      stop: outcome,
      ...(asksForSpec(outcome) ? shownSpec(state, io.cwd, io.env) : {}),
      decisions: run.policyDecisions ?? [],
      pullRequest: run.pr?.url ?? null,
      ...(warning ? { warning } : {}),
    }
  }
  if (recovered?.parked) return format(initial, recovered.parked)
  // An attempt of a goal that brought no gain ends in its own turn, and that is how the run ends too.
  const lookup = () => {
    const now = loadRun(io, slug, USAGE, { allowDropped: true })
    if (!now.run.goalOf) requireActiveRun(now.run)
    return now
  }
  const readyReply = Boolean(options.reply && readyDecision(priorStop))
  if (options.reply) {
    const step = priorStop?.step === 'plan' ? 'plan' : 'build'
    const chosen = choiceOf(step, run) ?? steps[step]
    const problem = replyProblem(asked, events, options.reply, initial.work, chosen)
    if (problem && inUse) {
      const refusal = stop(
        'refused',
        `The work moved on while your answer was in use, so it was not used again: "${inUse.text}"`,
        `Continue from the recorded state with wl run ${slug}.`,
        priorStop?.step,
      )
      appendEvent(store, run.id, root, { type: 'headless.stopped', stop: refusal })
      return format(loadRun(io, slug, USAGE), refusal)
    }
    if (problem && answer !== null)
      throw new AnswerRefused(problem, EXIT.refused, `continue with wl run ${slug}.`)
    if (problem) return ask(problem)
  }
  if (
    !options.reply &&
    priorStop?.reason === 'person' &&
    // The task can be as it was again, so it is read once more.
    !priorStop.task &&
    !workSinceStop(events) &&
    !heardSinceStop(events) &&
    !inspectionError &&
    // Reserved checks that changed since then are what it waits for now.
    (reservedStands(store, run) || priorStop.message === reservedMoved(run.slug).message) &&
    !(
      (options.person || grant.points.includes('result')) &&
      feedbackFor(run, Boolean(options.person))
    )
  )
    return format(initial, priorStop)
  const planFor = (change?: { base: string; paths?: readonly string[] }, gate = run.gate) =>
    runPlan(root, store, io.env, options, run.headless?.steps?.review, change, gate)
  const plan = mode === 'angles' ? planFor(run.base ? { base: run.base } : undefined) : null
  // Said before the build is paid for, and again with the change itself.
  if (plan) requireAngles(plan)
  const needed = withAngles(
    neededChoices(modelSteps(run, grant.until, reviewing, Boolean(options.person)), steps, {
      escalate: escalate && !run.headless?.movedUp,
      ...(run.specHash ? { level: buildLevel(run) } : {}),
    }),
    plan,
  )
  const reviewsSpec =
    !run.specHash && run.planReviews?.gate ? specPlan(initial, io.env, options) : null
  if (reviewsSpec) requireAngles(reviewsSpec, 'plan')
  const reserving =
    grant.until !== 'planned' &&
    !run.reserved &&
    !run.reservedWritten &&
    !run.commit &&
    reservesHere(root, store, grant)
  const wants = [
    ...needed,
    ...(reviewsSpec ? angleNeeds(reviewsSpec, 'plan') : []),
    ...(reserving ? reserveNeeds(reserveChoices(root, store, io.env, options)) : []),
  ]
  requireClients(wants, io.env, USAGE, root)
  const clients = [...new Set(wants.flatMap(({ choice }) => choice.client ?? []))]
  const unlock = recovered?.unlock ?? holdRun(store, root, run.id)
  const record = (event: Parameters<typeof appendEvent>[3]) =>
    appendEvent(store, run.id, root, event)
  const finish = (found: Stop) => {
    const now = (io.clock ?? systemClock).now()
    const outcome = untilSolved(found, { slug, events: readRun(store, run.id), now })
    record({ type: 'headless.stopped', stop: outcome })
    return format(lookup(), outcome)
  }
  try {
    const admit =
      takeRepositoryTask(store, root, 'headless admission') ??
      ask('Another run is being admitted. Try again.')
    if (given.answer !== undefined) record({ type: 'factory.resumed', answer: given.answer })
    try {
      record({ type: 'headless.started', client, model, steps })
    } finally {
      admit()
    }
    if (inspectionError) return finish(hostStop(inspectionError))
    try {
      // What a turn left when it could not be removed goes before anything else, also when no turn follows.
      await endLeftovers(root, store, run.id, io.env)
    } catch (error) {
      if (!(error instanceof AgentEnvironmentError)) throw error
      return finish({
        ...stop('client', error.message, error.next ?? `continue with wl run ${slug}.`),
        project: environmentProblem(agentEnvironment(root, io.env)),
      })
    }
    // A session that met a refusal remembers it and tries the same read another way, so a
    // resumed run starts a new session once the person has dealt with the cause.
    let session =
      last?.session &&
      last.step !== 'pull request' &&
      !last.review &&
      last.session.client === choiceOf(last.step, run)?.client &&
      // The model that a build moved up from had another conversation.
      !(last.step === 'build' && run.headless?.movedUp && last.at < run.headless.movedUp.at) &&
      priorStop?.reason !== 'refused' &&
      // A command that the limit refused in the turn reads like any other refusal to its session.
      !(priorStop?.reason === 'limit' && last.refused) &&
      (!interrupted || inUse)
        ? last.session
        : undefined
    let conversationStep: RunStep | undefined = last?.review ? 'review' : last?.step
    let correction: Correction | undefined
    let correctedStep: typeof conversationStep
    let refusedReads = 0
    let approving = false
    let reply: Reply | undefined
    if (readyReply && run.committedTree) {
      record({
        type: 'policy.reviewed',
        review: { tree: run.committedTree, findings: [], heard: 'no session' },
      })
      if (!grant.points.includes('ready')) {
        await prCommand.run([slug, '--ready', '--no-wait'], { ...io, out() {}, err() {} })
      }
      session = undefined
    }
    if (options.reply && session && !readyReply) {
      const said = priorStop?.proposal && answerTo(options.reply, priorStop.proposal === 'question')
      const shown = events
        .slice()
        .reverse()
        .find((event) => event.type === 'plan.checked')
      const fingerprint =
        priorStop?.step === 'build'
          ? (run.lastCheck?.after ?? run.lastCheck?.tree)
          : shown?.type === 'plan.checked'
            ? shown.approvalHash
            : undefined
      reply = {
        id: newRunId('reply'),
        text: options.reply,
        question: Boolean(priorStop && isQuestion(priorStop)),
        ...(said && said !== 'refused' ? { proposal: said } : {}),
      }
      record({
        type: 'headless.replied',
        id: reply.id,
        text: reply.text,
        conversation: session,
        ...(fingerprint ? { fingerprint } : {}),
      })
      if (said === 'refused') {
        const { message, next, proposal } = refusedStop(run)
        return finish({ ...needsPerson(slug, 'plan', message, next), proposal })
      }
    }
    const clock = io.clock ?? systemClock
    let hostUntil: number | undefined
    for (;;) {
      let context = lookup()
      let current: SharedPolicy
      try {
        current = policyForRun(activePolicy(store, root), context.run)
      } catch (error) {
        if (!(error instanceof CliError)) throw error
        return finish(stop('refused', error.message, error.next))
      }
      if (current.id !== grant.id)
        return finish(
          stop(
            'refused',
            'The repository policy changed during the run.',
            'Review the new policy and resume.',
          ),
        )
      if (options.share) current = withShare(current, options.share)
      const usage = usageFor(current, store, io.env, context.run, clock.now())
      const spent = spentStop(context.run, current, usage, clock.now())
      if (spent) return finish(spent)
      if (keepCommit(context)) context = lookup()
      const next = nextStep(
        context,
        current,
        Boolean(reply),
        io.env,
        options.person,
        reviewing && !gated,
        clock.now(),
      )
      if (typeof next !== 'string') {
        if (!next.waiting || !options.waits) return finish(next)
        if (hostUntil === undefined) {
          hostUntil = clock.now() + patience(io.env, 'WHOLELOOP_HOST_MS', HOST_MS)
          io.err(`${slug}: ${next.message}`)
        }
        if (clock.now() >= hostUntil) return finish(next)
        await clock.sleep(clock.now() + HOST_EVERY_MS, () => false)
        try {
          readPrStatus(context, io)
        } catch (error) {
          if (!(error instanceof CliError)) throw error
          return finish(hostStop(error))
        }
        continue
      }
      if (next === 'pull request') {
        const { pr, commit, taskNote } = context.run
        const marksReady = pr?.head === commit && current.points.includes('ready')
        const task = await taskStop({ root, store, env: io.env }, context.run, current, marksReady)
        if (task.stop) return finish(task.stop)
        if (task.note !== taskNote) {
          record({ type: 'task.noted', ...(task.note ? { note: task.note } : {}) })
          if (task.note) io.err(`${slug}: ${task.note}`)
          context = lookup()
        }
      }
      const wanted = next === 'plan' ? specWanted(context.run) : null
      if (wanted) {
        // The build waits on its branch, with its change and its attempts, until the plan is approved.
        record({ type: 'build.replanned', replanned: wanted })
        io.err(`${slug}: the plan is open again for what the review of the build found.`)
        continue
      }
      if (current.isolated && next !== 'pull request')
        try {
          await requireIsolation({ root, store, env: io.env, clients }, clock.now())
        } catch (error) {
          if (!(error instanceof AgentEnvironmentError)) throw error
          return finish({
            ...stop('client', error.message, error.next),
            project: environmentProblem(
              agentEnvironment(root, io.env) ?? { location: 'run.agent' },
            ),
          })
        }
      if (next === 'review' && !context.run.specHash) {
        // The plan goes on in its own conversation after it, which the reviewers do not share.
        const outcome = await reviewSpecFromAngles({ context, policy: current, given: options }, io)
        if (outcome) return finish(outcome)
        continue
      }
      // The published names of the steps know no review, so its records say it is part of the build.
      const step: HeadlessStep = next === 'review' ? 'build' : next
      /** Before the branch of a build exists too, because a guide that cannot be used stops it. */
      const guideOf = ({ run }: RunContext) =>
        next === 'plan' || next === 'build'
          ? pickGuide({ root, store, env: io.env }, next, {
              run: run.id,
              ...(next === 'build'
                ? { base: run.base ?? baseCommit(root, run.integrationBase ?? defaultBranch(root)) }
                : {}),
              given: options.guide,
              reader: choiceOf(next, run),
            })
          : undefined
      const guideStop = (error: unknown) => {
        if (!(error instanceof GuideProblem)) throw error
        // Every other task would meet it too, so the factory takes none until it is corrected.
        const { message, next: advice } = error
        return finish({ ...stop('refused', message, advice, step), project: { kind: 'base' } })
      }
      try {
        guideOf(context)
      } catch (error) {
        return guideStop(error)
      }
      if (
        next === 'build' &&
        (!context.run.branch ||
          ((needsRework(context.run, Boolean(options.person)) ||
            context.run.phase === 'committed') &&
            context.run.phase !== 'building'))
      ) {
        const reopening = Boolean(context.run.commit)
        if (reopening) session = undefined
        try {
          removePlanWorktree(context)
          await buildCommand.run(
            [
              'start',
              slug,
              '--limit',
              String(
                Math.min(
                  current.attempts - (reopening ? context.run.history.length : 0),
                  context.run.limit ?? Number(readConfig(root)?.limit ?? 3),
                ),
              ),
            ],
            { ...io, unattended: true, out() {}, err() {} },
          )
          context = lookup()
        } catch (error) {
          if (!(error instanceof CliError)) throw error
          return finish({
            ...stop('refused', error.message, error.next, step),
            ...projectOf(baseProblem(error.message)),
          })
        }
      }
      // A build whose plan was opened again has its branch, so it does not start here.
      if (next === 'build' && context.run.replanned) removePlanWorktree(context)
      // Before the first attempt, unless the policy asks for them later than that.
      const need =
        next === 'build' && !reply && !context.run.reserved ? reservedNeed(context, current) : null
      if (need === 'required' && context.run.reservedWritten)
        return finish(needsPerson(slug, 'build', ...noneReserved(slug)))
      if (
        need &&
        !context.run.reservedWritten &&
        (need === 'required' || !context.run.history.length)
      ) {
        const outcome = await reserveForRun(
          {
            ...{ context, policy: current, required: need === 'required' },
            choices: reserveChoices(root, store, io.env, options),
            builders: buildersOf(steps, current.reserved?.for ?? reservedLevels(root, store)),
          },
          io,
        )
        if (outcome) return finish(outcome)
        continue
      }
      // Apart from the start of the build, because the controller can die between the two.
      const feedback =
        next === 'build' && !context.run.hostFeedback
          ? feedbackFor(context.run, Boolean(options.person))
          : undefined
      if (feedback) {
        record({ type: 'pr.followUp', feedback })
        context = lookup()
        // Said before the work starts, so the person can still stop it.
        const unknown = strangersNote(feedback)
        if (unknown) io.err(unknown)
      }
      const move =
        next === 'build' && !reply
          ? moveUp(context.run, readRun(store, run.id), steps, escalate)
          : null
      if (move) {
        record({ type: 'headless.moved-up', ...move })
        session = undefined
        correction = undefined
        correctedStep = undefined
        context = lookup()
      }
      const seconds = Math.min(
        current.seconds.run - usage.current.seconds,
        current.seconds.day - usage.day.seconds,
      )
      // The build goes on in its own conversation after its review, which has others.
      if (next !== conversationStep && !(gated && next === 'review')) {
        session = undefined
        correctedStep = undefined
      }
      if (step === 'plan') {
        const work = openPlanWorktree(context)
        context = { ...lookup(), work }
      }
      const choice = next === 'pull request' ? undefined : choiceOf(next, context.run)
      const adapter =
        step === 'pull request' ? undefined : clientAdapter(choice?.client ?? client, USAGE)
      if (next === 'review' && plan) {
        const outcome = await reviewFromAngles({ context, policy: current, planFor }, io)
        if (!gated) {
          session = undefined
          conversationStep = next
        }
        correction = undefined
        if (outcome) return finish(outcome)
        continue
      }
      let review: RunReview | undefined
      if (next === 'review' && adapter) {
        try {
          review = await openReview(context, io.env, adapter)
        } catch (error) {
          if (!(error instanceof CliError)) throw error
          return finish(reviewStop(slug, stop('refused', error.message, '')))
        }
        // The controller can have died after the model finished and before it was recorded here.
        if (recordReview(context, review)) continue
      }
      if (choice && (next === 'plan' || next === 'build') && startsStep(context.run, next)) {
        const seen = lookAhead(store, run, {
          step: next,
          client: choice.client,
          model: choice.model,
          repo: root,
          ...(next === 'build' ? { level: context.run.difficulty?.level ?? 'normal' } : {}),
        })
        io.err(`${slug}, ${next}. ${outlookLine(seen)}`)
        const left = (what: 'tokens' | 'seconds') => ({
          run: current[what].run - (usage.current[what] ?? 0),
          day: current[what].day - (usage.day[what] ?? 0),
        })
        const tight =
          seen.forecast &&
          tightLine(seen.forecast, { tokens: left('tokens'), seconds: left('seconds') })
        if (tight) io.err(tight)
      }
      let guide: PickedGuide | undefined
      try {
        // Its model can be another one since the check above, when the build moved up.
        guide = review ? undefined : guideOf(context)
      } catch (error) {
        return guideStop(error)
      }
      const take = () =>
        step === 'pull request' || !adapter
          ? publish({ context, policy: current, seconds }, io)
          : takeTurn(
              {
                adapter,
                model: choice?.model,
                review,
                session,
                reply: review ? undefined : reply,
                seconds,
                reserved: {
                  tokens: Math.min(
                    current.tokens.run - (usage.current.tokens ?? 0),
                    current.tokens.day - (usage.day.tokens ?? 0),
                  ),
                  seconds,
                },
                step,
                policy: current,
                context,
                correction,
                guide,
                ...(next === 'build'
                  ? {
                      earlier:
                        movedInThisBuild(readRun(store, run.id)) && !session
                          ? earlierBuild(context)
                          : undefined,
                      movesUp: () => {
                        const events = readRun(store, run.id)
                        const seen = projectRun(events)
                        return Boolean(seen && moveUp(seen, events, steps, escalate))
                      },
                    }
                  : {}),
              },
              io,
            )
      // A turn can take minutes, and what it recorded last says that it goes on.
      const watched = io.live?.step(`${slug}: ${next}`, () =>
        [
          ...(choice ? [choiceName(choice)] : []),
          tell(readRun(store, run.id), { slug, all: true }).at(-1)?.text,
        ].join(' · '),
      )
      let result: Awaited<ReturnType<typeof takeTurn>> | Awaited<ReturnType<typeof publish>>
      try {
        result = await take()
        watched?.end(!result.denied && !result.refusal && !('error' in result && result.error))
      } catch (error) {
        watched?.end(false)
        throw error
      }
      conversationStep = next
      record({
        type: 'headless.turn',
        turn: {
          ...result.report,
          ...(result.refusal || result.denied || result.changedCheckout
            ? { refused: true as const }
            : {}),
        },
      })
      session = result.report.session ?? session
      const answered = reply
      reply = undefined
      correction = undefined
      const halt = (outcome: Stop) => finish(review ? reviewStop(slug, outcome) : outcome)
      if (result.refusal?.type === 'headless.refused') {
        // The turn met the limit before it ended, and the run stops for the same reason as after it.
        if (budgetRefusal(result.refusal.message)) {
          const { run } = lookup()
          const used = usageFor(current, store, io.env, run, clock.now())
          const spent = spentStop(run, current, used, clock.now())
          if (spent) return halt(spent)
        }
        const decisionRefusal =
          /(?:requires the person's approval at (?:spec|result)|policy does not cover (?:spec|result)|no verified reply for the current|(?:spec|tracker item) still has open questions|spec does not preserve the tracker item|spec did not start from a tracker item|checked tree needs a recorded review|to the person that nobody asked for|wl proposed the acceptance criteria|criteria that wl propose|This plan started with|said that this is not met|and say if (?:it|each one) is met)/.test(
            result.refusal.message,
          )
        // The plan left a question or a check to a person who will not come, and can still settle it.
        const settles =
          step === 'plan' &&
          !review &&
          correctedStep !== next &&
          decidesAlone(current, lookup(), io.env) &&
          /spec still has open questions\.|to the person that nobody asked for/.test(
            result.refusal.message,
          )
        if (settles) {
          correction = 'question'
          correctedStep = next
          continue
        }
        // Their words came before the text, so wl was right to refuse and they only have to read it.
        const early =
          step === 'plan' &&
          result.refusal.message.includes(UNANSWERED) &&
          readySinceReply(readRun(store, run.id))
        if (!review && (decisionRefusal || early) && (step === 'plan' || step === 'build')) {
          const observed = nextStep(lookup(), current, false, io.env, options.person)
          if (typeof observed !== 'string' && observed.reason === 'person') return finish(observed)
          return finish(needsPerson(slug, step, early ? SPEC_READY : result.refusal.message))
        }
        const { message, next: advice } = result.refusal
        return halt({
          ...stop('refused', message, advice, step),
          ...projectOf(step === 'pull request' ? hostProblem(message) : baseProblem(message)),
        })
      }
      if (result.correction && !result.changedCheckout) {
        const again = correctedStep === next
        const reads = result.correction === 'read' ? (again ? refusedReads : 0) + 1 : 0
        // A new session often goes on where the last one lost its way, and nobody has to say so.
        if (again && (!reads || reads > READ_CORRECTIONS))
          return halt(
            stop(
              'refused',
              reads
                ? `The client refused to read outside the checkout ${reads} times: ${result.denied}.`
                : `The client refused a second command after one correction: ${result.denied}.`,
              `${result.correction === 'read' ? 'A step reads only its own checkout.' : 'Only plain wl commands run in this step.'} Resume to try again in a new session.`,
              step,
            ),
          )
        // An answer is only valid for the step the person saw, which the refused turn may have moved.
        if (answered && workSinceStop(readRun(store, run.id)))
          return finish(
            stop(
              'refused',
              `The client refused ${result.denied} after the ${step} changed, so the answer was not repeated.`,
              'Resume to see the current state and answer again if it asks.',
              step,
            ),
          )
        correction = result.correction
        correctedStep = next
        refusedReads = reads
        // A fresh session forgets the refusal, but an answer only means something, and only
        // counts as heard, in the session that asked for it.
        reply = answered
        // A review that only missed its commands was refused nothing, and still knows what it read.
        if (!answered && correction !== 'review') session = undefined
        continue
      }
      if (result.denied)
        return halt(
          stop(
            'refused',
            `The client refused ${result.denied}.`,
            'Review the blocked step with the person.',
            step,
          ),
        )
      if (result.changedCheckout)
        return halt(
          stop(
            'refused',
            review
              ? 'It changed files in the checkout.'
              : 'The plan turn changed files outside the spec.',
            'Review the checkout before resuming.',
            step,
          ),
        )
      if (result.timeout) {
        const timed = lookup().run
        const granted = (current.granted ?? current).seconds
        const remainingRun = granted.run - usage.current.seconds
        const scope = remainingRun <= granted.day - usage.day.seconds ? 'run' : 'day'
        const spent = usageFor(current, store, io.env, timed, clock.now())
        const resumes = remainingRun > seconds ? resumesAt(current, spent, clock.now()) : null
        const details = limitDetails(
          timed,
          spent,
          resumes
            ? `The turn reached the end of the time that the day had for it: ${result.error}. The limit of the run itself was not reached.`
            : `The ${scope} reached its ${granted[scope]}s time limit: ${result.error}.`,
          resumes ?? undefined,
        )
        return halt({
          ...stop('timeout', details.message, details.next, step),
          ...(resumes ? { resumes } : {}),
        })
      }
      if (result.error && step === 'pull request')
        return finish({
          ...stop(
            'refused',
            `The pull request step failed: ${result.error}`,
            `Fix the cause, then continue with wl run ${slug}.`,
            step,
          ),
          ...projectOf(hostProblem(result.error)),
        })
      if (result.error)
        return halt({
          ...stop(
            'client',
            result.error,
            'Review the client error and resume when it is resolved.',
            step,
          ),
          ...projectOf('project' in result ? result.project : undefined),
        })
      // The next turn starts the model above, in a conversation of its own.
      if ('movesUp' in result && result.movesUp) continue
      if (review) {
        if (recordReview(context, review)) continue
        return halt(stop('refused', 'The turn ended without recording it.', '', step))
      }
      if (!session && step !== 'pull request')
        return finish(
          stop(
            'client',
            'The client returned no session ID.',
            'Check the client’s headless configuration.',
            step,
          ),
        )
      if (keepCommit(lookup())) continue
      let after = lookup()
      const progress =
        step === 'plan'
          ? after.run.specHash !== context.run.specHash
          : step === 'build'
            ? after.run.commit !== context.run.commit || after.run.phase === 'committed'
            : after.run.pr?.url !== context.run.pr?.url ||
              after.run.pr?.head !== context.run.pr?.head ||
              after.run.ready !== context.run.ready
      if (
        step === 'pull request' &&
        progress &&
        after.run.pr &&
        after.run.pr.head === after.run.commit
      ) {
        try {
          readPrStatus(after, io)
          after = lookup()
        } catch (error) {
          if (!(error instanceof CliError)) throw error
          return finish(hostStop(error))
        }
      }
      if (!progress) {
        // Another turn would meet the same, and the person can solve it without reading the change.
        if (step === 'build' && after.run.unable)
          return finish(
            stop(
              'refused',
              `The checks could not run: ${unableText(after.run.unable)}. No attempt was used.`,
              `Install what is missing or correct the command, then continue with wl run ${slug}.`,
              step,
            ),
          )
        if (step === 'build' && after.run.unsettled)
          return finish(
            stop(
              'refused',
              `${unsettledText(after.run.unsettled)} No attempt was used.`,
              `${unsettledNext(after.run.unsettled).replace(/^w/, 'W')} Then continue with wl run ${slug}.`,
              step,
            ),
          )
        const observed = nextStep(
          after,
          current,
          false,
          io.env,
          options.person,
          reviewing && !gated,
        )
        // Their words settled the criteria, and the policy still has to approve the spec.
        if (observed === 'plan' && step === 'plan' && answered?.proposal && !approving) {
          approving = true
          continue
        }
        // It cannot correct the review under this spec, and the plan can.
        if (observed === 'plan' && step === 'build') continue
        // The checks passed, so the build ended where its review starts.
        if (observed === 'review' && (gated || !after.run.specHash)) continue
        // A correction that broke a check is not finished. Its attempts say when to stop trying.
        const tried = after.run.history.length > context.run.history.length
        if (observed === 'build' && tried && after.run.gate?.used) continue
        // The base brought other files in, so the review still holds and only the commit is left.
        if (observed === 'build' && tried && after.run.merging && after.run.lastCheck?.passed)
          continue
        if (typeof observed !== 'string') return finish(observed)
        // It ended with a question or without a word, and nobody will answer. One more turn says so.
        if (
          observed === step &&
          step !== 'pull request' &&
          !answered &&
          correctedStep !== next &&
          decidesAlone(current, after, io.env)
        ) {
          correction = step === 'plan' ? 'question' : 'build question'
          correctedStep = next
          continue
        }
        const problems = step === 'plan' ? openProblems(readRun(store, run.id)) : []
        return finish(
          needsPerson(
            slug,
            step,
            problems.length
              ? notReadyText(problems)
              : `The ${step} turn ended without the required recorded progress.`,
            step !== 'pull request'
              ? undefined
              : `Review the recorded state with wl status, then continue ${slug}.`,
          ),
        )
      }
    }
  } finally {
    unlock()
  }
}

export function reportLines(report: HeadlessReport) {
  return [
    `${report.slug}: ${report.endpoint}.`,
    ...report.turns.map((turn) => `- ${turnLine(turn)}`),
    ...(report.movedUp ? [movedLine(report.movedUp)] : []),
    ...(report.models && report.models.length > 1 ? [modelLine(report.models)] : []),
    ...(report.planReviews
      ? ['Review of the spec, a score for each round:', ...reviewedLines(report.planReviews)]
      : []),
    ...(report.review ? reviewLines(report.review) : []),
    ...report.decisions.map((decision) => `- ${decisionLine(decision)}`),
    ...(report.pullRequest ? [report.pullRequest] : []),
    ...(report.stop ? [report.stop.message] : []),
    ...(report.approve ? approvalLines(report.approve) : []),
    ...(report.stop ? [`Next: ${report.stop.next}`] : []),
    ...(report.warning ? [report.warning] : []),
  ]
}

function ideaSlug(text: string) {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? []
  const stem = words.slice(0, 4).join('-').slice(0, 33).replace(/-+$/, '') || 'new'
  return newRunId(stem)
}

/** Whether a run asked the person something and still waits for the answer. */
const asked = (store: string, run: RunState | null) =>
  run?.headless?.stop?.reason === 'person' && !workSinceStop(readRun(store, run.id))

/** Whether a run has nothing to do until the person answers it or merges it. */
const waits = (store: string, run: RunState | null, until: Policy['until']) =>
  asked(store, run) ||
  (run !== null &&
    !needsRework(run, true) &&
    endpoints.indexOf(endpoint(run)) >= endpoints.indexOf(until))

async function initiativeSlug(
  io: Io,
  context: RunContext,
  starting: () => void,
  { until, integration }: Pick<Policy, 'until' | 'integration'>,
  replying: boolean,
) {
  const integrationBase = integration ?? undefined
  const { root, store, run } = context
  requireOwnPlan(run)
  if (!run.slices || !run.specHash) return ask('The initiative needs the person’s approved PRD.')
  const slices = sliceRuns(run, listRuns(store, { repo: root }))
  const done = (slice: RunState) =>
    Boolean(slice.merge || (integrationBase && slice.integrated?.branch === integrationBase))
  const open = slices.filter(
    ({ run: current }, index) =>
      !(current && (done(current) || current.scopeOf)) &&
      !waitingFor(run, slices, index, done).length,
  )
  // One scope must not hold the others while its slice waits for the person.
  const asking = run.scopes ? open.filter(({ run: current }) => asked(store, current)) : []
  if (replying && asking.length > 1)
    throw new CliError(
      `${asking.map(({ slice }) => slice.slug).join(' and ')} wait for an answer, and it can only be for one.`,
      EXIT.refused,
      `answer each with wl run <slug> --reply "<answer>".`,
    )
  const [ready = open[0]] = !run.scopes
    ? open
    : replying
      ? asking
      : open.filter(({ run: current }) => !waits(store, current, until))
  if (!ready) return ask('The initiative has no next slice with all prerequisites recorded.')
  if (!ready.run) {
    starting()
    await startPlan(['--in', run.slug, '--', ready.slice.slug, ready.slice.delivers], io, {
      integrationBase,
    })
  }
  return ready.slice.slug
}

export const runCommand: Command = {
  summary: 'Advance a run under the repository’s policy',
  usage: [USAGE, IDEA],
  async run(args, io) {
    const {
      values,
      positionals: [named, ...extra],
    } = parse(
      args,
      {
        idea: { type: 'string' },
        type: { type: 'string' },
        reply: { type: 'string' },
        client: { type: 'string' },
        model: { type: 'string' },
        guide: { type: 'string' },
        json: { type: 'boolean' },
      },
      USAGE,
      true,
    )
    const idea = values.idea?.trim()
    if (
      extra.length ||
      Boolean(named) === Boolean(idea) ||
      (idea && values.reply !== undefined) ||
      (!idea && values.type) ||
      (values.reply !== undefined && !values.reply.trim())
    )
      throw usageError('Name one slug or describe one new idea with its type.', USAGE)
    if (values.reply !== undefined) ownTerminal(io.env)
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    const grant = activePolicy(store, root)
    const quiet: Io = { ...io, unattended: true, out() {}, err() {} }
    // Before anything is recorded, so a refusal leaves no run behind.
    const starting = () =>
      requireClients(
        neededChoices(
          modelSteps(null, grant.until, reviewsOn(root, store)),
          currentChoices(root, store, io.env, values),
          { escalate: escalationOn(root, store) },
        ),
        io.env,
        USAGE,
        root,
      )
    let slug = named ?? ideaSlug(idea ?? '')
    if (idea) {
      if (!values.type || !isWorkType(values.type))
        throw usageError('A new idea needs its work type.', IDEA)
      if (!grant.kinds.includes(values.type))
        return ask(`The policy does not cover ${values.type} work.`)
      applyBudget(grant, store, io.env)
      starting()
      await startPlan(['--type', values.type, '--', slug, idea], quiet)
    } else if (findRun(store, root, slug)?.kind === 'initiative') {
      applyBudget(grant, store, io.env)
      slug = await initiativeSlug(
        quiet,
        loadRun(io, slug, USAGE),
        starting,
        grant,
        values.reply !== undefined,
      )
    }
    const notes: string[] = []
    const report = await drive(slug, io, {
      ...values,
      person: Boolean(named && isOwnTerminal(io.env)),
      waits: true,
    }).finally(() => moveCards({ root, store, io, notes }, slug))
    keepProofs({ root, store, env: io.env, now: io.clock?.now() ?? Date.now() }, notes)
    for (const note of notes) io.err(note)
    if (values.json) printJson(io, 'wholeloop/run@1', report)
    else io.out(reportLines(report).join('\n'))
    return report.stop?.reason === 'endpoint' ? EXIT.ok : EXIT.refused
  },
}
