// Gets one step of a run ready: its branch and its worktree, the checks it reserves, the review it waits
// for, and the model and the time of its turn. Each part either lets the step go on, ends the run, or did
// something that changes which step is next.
import { AgentEnvironmentError, agentEnvironment } from '../agent/environment.js'
import type { RunContext } from '../build/context.js'
import { start } from '../build/start.js'
import { readConfig } from '../check/config.js'
import { outlookLine, tightLine } from '../cost/forecast.js'
import { lookAhead } from '../cost/outlook.js'
import { taskStop } from '../factory/task-now.js'
import { GuideProblem, type PickedGuide, pickGuide } from '../guides/give.js'
import { requireIsolation } from '../policy/isolation.js'
import type { usageFor } from '../policy/policy.js'
import { noneReserved, reservedLevels, reservedNeed } from '../policy/reserved.js'
import { feedbackFor, strangersNote } from '../pr/status.js'
import { CliError } from '../shared/errors.js'
import { baseCommit, defaultBranch } from '../shared/git.js'
import type { RunState } from '../state/run-state.js'
import { reviewFromAngles, reviewSpecFromAngles } from './angles.js'
import type { Choice } from './choice.js'
import { buildersOf, clientAdapter, reserveChoices } from './clients.js'
import {
  choiceOf,
  clockOf,
  type Drive,
  lookup,
  record,
  recorded,
  type Talk,
  USAGE,
} from './driving.js'
import { moveUp } from './escalation.js'
import type { HeadlessStep, RunStep } from './guard.js'
import type { SharedPolicy } from './limit.js'
import { baseProblem, environmentProblem } from './project-problem.js'
import { specWanted } from './replan.js'
import { reserveForRun } from './reserve.js'
import { openReview, type RunReview, recordReview, reviewStop } from './review.js'
import { needsRework } from './stage.js'
import { needsPerson, projectOf, type Stop, stop } from './stops.js'
import { openPlanWorktree, removePlanWorktree } from './workspace.js'

/** The run as it is before a step, with what its policy lets it still use. */
export interface Moment {
  context: RunContext
  policy: SharedPolicy
  usage: ReturnType<typeof usageFor>
}

/** A turn that is ready to be taken. */
export interface Turn extends Moment {
  next: RunStep
  /** The published names of the steps know no review, so its records say it is part of the build. */
  step: HeadlessStep
  seconds: number
  choice?: Choice
  adapter?: ReturnType<typeof clientAdapter>
  review?: RunReview
  guide?: PickedGuide
}

const AGAIN = 'again'
type Again = typeof AGAIN

/** The task can have changed while it was built, which is asked before anything is published. */
async function askTask(drive: Drive, moment: Moment): Promise<Stop | null> {
  const { root, store, io, slug } = drive
  const { context, policy } = moment
  const { pr, commit, taskNote } = context.run
  const marksReady = pr?.head === commit && policy.points.includes('ready')
  const task = await taskStop({ root, store, env: io.env }, context.run, policy, marksReady)
  if (task.stop) return task.stop
  if (task.note !== taskNote) {
    record(drive, { type: 'task.noted', ...(task.note ? { note: task.note } : {}) })
    if (task.note) io.err(`${slug}: ${task.note}`)
    moment.context = lookup(drive)
  }
  return null
}

async function isolated(drive: Drive): Promise<Stop | null> {
  const { root, store, io, clients } = drive
  try {
    await requireIsolation({ root, store, env: io.env, clients }, clockOf(drive).now())
    return null
  } catch (error) {
    if (!(error instanceof AgentEnvironmentError)) throw error
    return {
      ...stop('client', error.message, error.next),
      project: environmentProblem(agentEnvironment(root, io.env) ?? { location: 'run.agent' }),
    }
  }
}

/** The guide of a step. One that cannot be used stops the run before the branch of a build exists. */
function guideFor(drive: Drive, next: RunStep, run: RunState): PickedGuide | Stop | undefined {
  const { root, store, io, options } = drive
  if (next !== 'plan' && next !== 'build') return undefined
  try {
    return pickGuide({ root, store, env: io.env }, next, {
      run: run.id,
      ...(next === 'build'
        ? { base: run.base ?? baseCommit(root, run.integrationBase ?? defaultBranch(root)) }
        : {}),
      given: options.guide,
      reader: choiceOf(drive, next, run),
    })
  } catch (error) {
    if (!(error instanceof GuideProblem)) throw error
    // Every other task would meet it too, so the factory takes none until it is corrected.
    return { ...stop('refused', error.message, error.next, next), project: { kind: 'base' } }
  }
}

const stops = (found: PickedGuide | Stop | undefined): found is Stop =>
  found !== undefined && 'reason' in found

/** Starts the branch of a build, or opens a committed one again for what was found in it. */
async function startBuild(drive: Drive, talk: Talk, moment: Moment): Promise<Stop | null> {
  const { root, io, slug, options } = drive
  const { context, policy } = moment
  const { run } = context
  const starts =
    !run.branch ||
    ((needsRework(run, Boolean(options.person)) || run.phase === 'committed') &&
      run.phase !== 'building')
  if (starts) {
    const reopening = Boolean(run.commit)
    if (reopening) talk.session = undefined
    try {
      removePlanWorktree(context)
      const limit = Math.min(
        policy.attempts - (reopening ? run.history.length : 0),
        run.limit ?? Number(readConfig(root)?.limit ?? 3),
      )
      await start([slug, '--limit', String(limit)], {
        ...io,
        unattended: true,
        out() {},
        err() {},
      })
      moment.context = lookup(drive)
    } catch (error) {
      if (!(error instanceof CliError)) throw error
      return {
        ...stop('refused', error.message, error.next, 'build'),
        ...projectOf(baseProblem(error.message)),
      }
    }
  }
  // A build whose plan was opened again has its branch, so it does not start here.
  if (moment.context.run.replanned) removePlanWorktree(moment.context)
  return null
}

/** Reserves the checks before the first attempt, unless the policy asks for them later than that. */
async function reserve(drive: Drive, { context, policy }: Moment): Promise<Stop | Again | null> {
  const { root, store, io, slug, options, choices } = drive
  const { run } = context
  const need = run.reserved ? null : reservedNeed(context, policy)
  if (need === 'required' && run.reservedWritten)
    return needsPerson(slug, 'build', ...noneReserved(slug))
  if (!need || run.reservedWritten || (need !== 'required' && run.history.length)) return null
  const outcome = await reserveForRun(
    {
      ...{ context, policy, required: need === 'required' },
      choices: reserveChoices(root, store, io.env, options),
      builders: buildersOf(choices.steps, policy.reserved?.for ?? reservedLevels(root, store)),
    },
    io,
  )
  return outcome ?? AGAIN
}

/** Records what the pull request asks, apart from the start: the controller can die between the two. */
function hearFeedback(drive: Drive, moment: Moment) {
  const { run } = moment.context
  const feedback = run.hostFeedback ? undefined : feedbackFor(run, Boolean(drive.options.person))
  if (!feedback) return
  record(drive, { type: 'pr.followUp', feedback })
  moment.context = lookup(drive)
  // Said before the work starts, so the person can still stop it.
  const unknown = strangersNote(feedback)
  if (unknown) drive.io.err(unknown)
}

/** A build that does not get there goes on with the model of the next level. */
function changeModel(drive: Drive, talk: Talk, moment: Moment) {
  const { choices, escalate } = drive
  const move = moveUp(moment.context.run, recorded(drive), choices.steps, escalate)
  if (!move) return
  record(drive, { type: 'headless.moved-up', ...move })
  talk.session = undefined
  talk.correction = undefined
  talk.corrected = undefined
  moment.context = lookup(drive)
}

async function prepareBuild(drive: Drive, talk: Talk, moment: Moment) {
  const refused = await startBuild(drive, talk, moment)
  if (refused) return refused
  const reserved = talk.reply ? null : await reserve(drive, moment)
  if (reserved) return reserved
  hearFeedback(drive, moment)
  if (!talk.reply) changeModel(drive, talk, moment)
  return null
}

/** Whether no turn of the plan or of the first build has started yet. */
const startsStep = (run: RunState, step: 'plan' | 'build') =>
  !run.commit && !run.headless?.turns.some((turn) => turn.step === step && !turn.review)

/** Says what a step usually takes before it starts, while the person can still stop it. */
function sayOutlook(
  drive: Drive,
  { context: { run }, policy, usage }: Moment,
  next: RunStep,
  choice: Choice,
) {
  const { root, store, io, slug } = drive
  if ((next !== 'plan' && next !== 'build') || !startsStep(run, next)) return
  const seen = lookAhead(store, drive.run, {
    step: next,
    client: choice.client,
    model: choice.model,
    repo: root,
    ...(next === 'build' ? { level: run.difficulty?.level ?? 'normal' } : {}),
  })
  io.err(`${slug}, ${next}. ${outlookLine(seen)}`)
  const left = (what: 'tokens' | 'seconds') => ({
    run: policy[what].run - (usage.current[what] ?? 0),
    day: policy[what].day - (usage.day[what] ?? 0),
  })
  const tight =
    seen.forecast && tightLine(seen.forecast, { tokens: left('tokens'), seconds: left('seconds') })
  if (tight) io.err(tight)
}

/** Takes the review of a build when several angles do it, or opens the one that a turn will do. */
async function prepareReview(
  drive: Drive,
  talk: Talk,
  { context, policy }: Moment,
  adapter: Turn['adapter'],
): Promise<Stop | Again | RunReview | undefined> {
  const { io, plan, planFor, gated, slug } = drive
  if (plan) {
    const outcome = await reviewFromAngles({ context, policy, planFor }, io)
    if (!gated) {
      talk.session = undefined
      talk.about = 'review'
    }
    talk.correction = undefined
    return outcome ?? AGAIN
  }
  if (!adapter) return undefined
  let review: RunReview
  try {
    review = await openReview(context, io.env, adapter)
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    return reviewStop(slug, stop('refused', error.message, ''))
  }
  // The controller can have died after the model finished and before it was recorded here.
  return recordReview(context, review) ? AGAIN : review
}

/** Everything that comes before the step has a branch or a worktree. */
async function beforeStep(drive: Drive, moment: Moment, next: RunStep) {
  const { io, slug, options } = drive
  if (next === 'pull request') {
    const changed = await askTask(drive, moment)
    if (changed) return changed
  }
  const wanted = next === 'plan' ? specWanted(moment.context.run) : null
  if (wanted) {
    // The build waits on its branch, with its change and its attempts, until the plan is approved.
    record(drive, { type: 'build.replanned', replanned: wanted })
    io.err(`${slug}: the plan is open again for what the review of the build found.`)
    return AGAIN
  }
  if (moment.policy.isolated && next !== 'pull request') {
    const open = await isolated(drive)
    if (open) return open
  }
  if (next === 'review' && !moment.context.run.specHash) {
    // The plan goes on in its own conversation after it, which the reviewers do not share.
    const { context, policy } = moment
    return (await reviewSpecFromAngles({ context, policy, given: options }, io)) ?? AGAIN
  }
  const guide = guideFor(drive, next, moment.context.run)
  return stops(guide) ? guide : null
}

/**
 * Everything that comes before a turn. `Again` means that it did something, such as a review, and
 * that the next step has to be decided again.
 */
export async function prepare(
  drive: Drive,
  talk: Talk,
  moment: Moment,
  next: RunStep,
): Promise<Turn | Stop | Again> {
  const early =
    (await beforeStep(drive, moment, next)) ??
    (next === 'build' ? await prepareBuild(drive, talk, moment) : null)
  if (early) return early
  const step = next === 'review' ? 'build' : next
  const { policy, usage } = moment
  const seconds = Math.min(
    policy.seconds.run - usage.current.seconds,
    policy.seconds.day - usage.day.seconds,
  )
  // The build goes on in its own conversation after its review, which has others.
  if (next !== talk.about && !(drive.gated && next === 'review')) {
    talk.session = undefined
    talk.corrected = undefined
  }
  if (step === 'plan') {
    const work = openPlanWorktree(moment.context)
    moment.context = { ...lookup(drive), work }
  }
  const choice = next === 'pull request' ? undefined : choiceOf(drive, next, moment.context.run)
  const adapter =
    step === 'pull request'
      ? undefined
      : clientAdapter(choice?.client ?? drive.choices.client, USAGE)
  const review = next === 'review' ? await prepareReview(drive, talk, moment, adapter) : undefined
  if (review === AGAIN || (review && 'reason' in review)) return review
  if (choice) sayOutlook(drive, moment, next, choice)
  // Its model can be another one since the check above, when the build moved up.
  const guide = guideFor(drive, next, moment.context.run)
  if (stops(guide)) return guide
  return { ...moment, next, step, seconds, choice, adapter, review, guide }
}
