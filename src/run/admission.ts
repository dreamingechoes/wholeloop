// Whether a run can go forward now: its policy covers it, its words still answer what was asked, and every
// client that it can need is there. Nothing is recorded until all of it holds.
import type { RunContext } from '../build/context.js'
import { loadRun } from '../build/context.js'
import { worktreesOn } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { standing } from '../factory/escalation.js'
import { GO_ON, goesOn } from '../factory/task-now.js'
import { reservedMoved, reservedStands } from '../plan/reserved.js'
import { activePolicy, ask, type Policy, policyForRun } from '../policy/policy.js'
import { reservesHere } from '../policy/reserved.js'
import { underGrant } from '../policy/variables.js'
import { feedbackFor, readPrStatus } from '../pr/status.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { appendEvent, readRun } from '../state/store.js'
import { runPlan, specPlan } from './angles.js'
import { choicesFor } from './choice.js'
import {
  angleNeeds,
  buildGate,
  clientAdapter,
  currentChoices,
  neededChoices,
  requireAngles,
  requireClients,
  reserveChoices,
  reserveNeeds,
  reviewModeOf,
  withAngles,
} from './clients.js'
import {
  choiceOf,
  type Drive,
  type HeadlessReport,
  type Options,
  record,
  report,
  USAGE,
} from './driving.js'
import { buildLevel, escalationOn } from './escalation.js'
import { answerInUse, openAttempt } from './interruption.js'
import {
  AnswerRefused,
  askingTurn,
  heardSinceStop,
  readyDecision,
  recordedAnswer,
  replyProblem,
  workSinceStop,
} from './reply.js'
import { pendingReview } from './review.js'
import { endpoint, modelSteps, needsRework, reaches } from './stage.js'
import { type Stop, stop } from './stops.js'

/** The stop that the words of the person answer, and the turn that asked for them. */
export interface Before {
  last: ReturnType<typeof askingTurn>
  stop: Stop | undefined
  /** The last controller died, and these words were in use when it did. */
  interrupted: boolean
  inUse: ReturnType<typeof answerInUse>
  /** They only say that the result is right, so no turn has to read them. */
  ready: boolean
}

interface Opened {
  initial: RunContext
  given: Options
  grant: Policy
  io: Io
  /** The host did not answer about its pull request. */
  unread?: CliError
}

function open(slug: string, own: Io, given: Options): Opened {
  let initial = loadRun(own, slug, USAGE)
  const { root, store } = initial
  const grant = policyForRun(activePolicy(store, root), initial.run)
  const io = underGrant(own, grant)
  let unread: CliError | undefined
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
      unread = error
    }
  }
  const changed =
    given.reply === undefined
      ? undefined
      : standing(initial.run, readRun(store, initial.run.id)).stop?.task
  if (!changed || given.reply === undefined) return { initial, given, grant, io, unread }
  if (!goesOn(given.reply))
    return ask(
      `Its task changed. Answer ${GO_ON} to go on with the work as it is, or leave it with wl drop ${slug} "<why>".`,
    )
  appendEvent(store, initial.run.id, root, { type: 'task.accepted', task: changed })
  return {
    initial: loadRun(io, slug, USAGE),
    given: { ...given, reply: undefined },
    grant,
    io,
    unread,
  }
}

/** How the build of a run is reviewed, once its policy covers the run and has where to build it. */
function covered({ initial, given, grant, io }: Opened) {
  const { root, store, run } = initial
  if (run.kind !== 'change' || !grant.kinds.includes(run.workType))
    return ask(`The policy does not cover ${run.workType} ${run.kind} work.`)
  // With a minimum the review comes before the commit, whatever the setting for advice says.
  const gated = run.branch ? Boolean(run.gate) : buildGate(root, store, io.env, run.flow) !== null
  const mode = gated ? 'angles' : reviewModeOf(root, store)
  const reviewing = mode !== 'off'
  if (
    (!reaches(endpoint(run), grant.until) ||
      needsRework(run, Boolean(given.person)) ||
      (reviewing && !gated && grant.until !== 'planned' && pendingReview(run, false))) &&
    (!worktreesOn(readConfig(root)) || (run.branch && initial.work === root))
  )
    return ask(
      'Headless builds need an available worktree and the repository’s worktree setting on.',
    )
  return { gated, mode, reviewing }
}

/** The words that this run goes on with, read from the record so that no caller can supply them. */
function wordsOf({ initial: { run }, given }: Opened, events: Drive['events']) {
  // What a dead controller was doing with the person's words is judged from the stop they answered.
  const inUse = given.reply === undefined && given.answer === undefined ? answerInUse(events) : null
  const asked = inUse?.asked ?? run
  const answer = given.answer === undefined ? null : recordedAnswer(events, given.answer)
  if (given.answer !== undefined && answer === null)
    throw new AnswerRefused(
      'The run moved on after the answer was recorded.',
      EXIT.refused,
      `continue with wl run ${run.slug}.`,
    )
  const options: Options = inUse
    ? // The words only count in the session that asked for them, whatever client was named since.
      { ...given, reply: inUse.text, client: undefined, model: undefined }
    : answer === null
      ? given
      : { ...given, reply: answer }
  const before: Before = {
    last: askingTurn(asked.headless),
    stop: asked.headless?.stop,
    interrupted: openAttempt(events) >= 0,
    inUse,
    ready: Boolean(options.reply && readyDecision(asked.headless?.stop)),
  }
  return { asked, options, before }
}

type Found = Omit<Drive, 'plan' | 'planFor' | 'clients'>

/** Words that no longer answer what was asked. Those in use when a controller died end the run here. */
function outdated(found: Found, words: ReturnType<typeof wordsOf>, work: string) {
  const { slug, run, options, events, choices } = found
  const { asked, before } = words
  if (!options.reply) return null
  const step = before.stop?.step === 'plan' ? 'plan' : 'build'
  const chosen = choiceOf(found, step, run) ?? choices.steps[step]
  const problem = replyProblem(asked, events, options.reply, work, chosen)
  if (problem && before.inUse) {
    const refusal = stop(
      'refused',
      `The work moved on while your answer was in use, so it was not used again: "${before.inUse.text}"`,
      `Continue from the recorded state with wl run ${slug}.`,
      before.stop?.step,
    )
    record(found, { type: 'headless.stopped', stop: refusal })
    return report(found, loadRun(found.io, slug, USAGE), refusal)
  }
  if (problem && options.answer !== undefined)
    throw new AnswerRefused(problem, EXIT.refused, `continue with wl run ${slug}.`)
  return problem ? ask(problem) : null
}

/** The run asked something that nobody has answered, and nothing changed since. */
const stillAsks = (
  { store, run, options, events, grant }: Found,
  prior: Stop | undefined,
  unread?: CliError,
) =>
  !options.reply &&
  prior?.reason === 'person' &&
  // The task can be as it was again, so it is read once more.
  !prior.task &&
  !workSinceStop(events) &&
  !heardSinceStop(events) &&
  !unread &&
  // Reserved checks that changed since then are what it waits for now.
  (reservedStands(store, run) || prior.message === reservedMoved(run.slug).message) &&
  !(
    (options.person || grant.points.includes('result')) &&
    feedbackFor(run, Boolean(options.person))
  )

/** Every client that the run can need, which has to be there before anything is paid for. */
function clientsFor(found: Found, plan: Drive['plan'], initial: RunContext): string[] {
  const { root, store, io, run, grant, options, choices, escalate, reviewing } = found
  const steps = modelSteps(run, grant.until, reviewing, Boolean(options.person))
  const needed = withAngles(
    neededChoices(steps, choices.steps, {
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
  return [...new Set(wants.flatMap(({ choice }) => choice.client ?? []))]
}

export type Admitted = { drive: Drive; before: Before; unread?: CliError }

/**
 * Everything that has to hold before a run goes on. It answers with a report when something does
 * not, and nothing was recorded in that case.
 */
export function admission(
  slug: string,
  own: Io,
  asked: Options,
  /** Where a controller that died had left the run, when that already ends it. */
  parked?: Stop | null,
): Admitted | HeadlessReport {
  const opened = open(slug, own, asked)
  const { initial, grant, io, unread } = opened
  const { root, store, run } = initial
  const { gated, mode, reviewing } = covered(opened)
  const events = readRun(store, run.id)
  const words = wordsOf(opened, events)
  const { options, before } = words
  const choices = choicesFor(run, options, currentChoices(root, store, io.env, options), reviewing)
  if (options.client) clientAdapter(options.client, USAGE)
  const found: Found = {
    ...{ slug, root, store, io, options, grant, run, events, gated, reviewing, choices },
    escalate: escalationOn(root, store),
  }
  if (parked) return report(found, initial, parked)
  const refused = outdated(found, words, initial.work)
  if (refused) return refused
  if (before.stop && stillAsks(found, before.stop, unread))
    return report(found, initial, before.stop)
  const planFor: Drive['planFor'] = (change, gate = run.gate) =>
    runPlan(root, store, io.env, options, run.headless?.steps?.review, change, gate)
  const plan = mode === 'angles' ? planFor(run.base ? { base: run.base } : undefined) : null
  // Said before the build is paid for, and again with the change itself.
  if (plan) requireAngles(plan)
  const clients = clientsFor(found, plan, initial)
  return { drive: { ...found, plan, planFor, clients }, before, unread }
}
