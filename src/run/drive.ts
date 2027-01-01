// Takes a run forward, one step at a time, until its endpoint or until something needs the person. It
// advances from recorded state: what a client says about its own turn never stands in for a step.
import { quietGit } from '../agent/quiet.js'
import { loadRun } from '../build/context.js'
import { tell } from '../log/story.js'
import { activePolicy, type Policy, policyForRun, usageFor } from '../policy/policy.js'
import { readPrStatus } from '../pr/status.js'
import { patience } from '../shared/clock.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { unownedLock } from '../state/factory.js'
import { projectRun } from '../state/project.js'
import type { RunState } from '../state/run-state.js'
import { readRun, repositoryLock, takeRepositoryTask } from '../state/store.js'
import { type Admitted, admission } from './admission.js'
import { choiceName } from './choice.js'
import {
  clockOf,
  type Drive,
  finish,
  type HeadlessReport,
  lookup,
  type Options,
  recorded,
  type Talk,
  USAGE,
} from './driving.js'
import { earlierBuild } from './earlier-build.js'
import { movedInThisBuild, moveUp } from './escalation.js'
import { factsOf } from './facts.js'
import { openAttempt } from './interruption.js'
import { judge, type Result } from './judge.js'
import { withShare } from './limit.js'
import { nextStep } from './next-step.js'
import { announceEnd, announceStart, type PhaseIo } from './phase-lines.js'
import { type Moment, prepare, type Turn } from './prepare.js'
import { publish } from './publish.js'
import { settleRun } from './recovery.js'
import { RunBusy, workSinceStop } from './reply.js'
import { begin } from './resume.js'
import { keepCommit } from './review.js'
import { endpoint, needsRework, reaches } from './stage.js'
import { hostStop, type Stop, spentStop, stop, updateStop } from './stops.js'
import { takeTurn } from './turn.js'

/** How often the host is asked about its checks, and for how long before the draft is left as it is. */
const HOST_EVERY_MS = 15_000
const HOST_MS = 30 * 60_000

/** The run as it is now, when its policy still lets it take another step. */
function allowed(drive: Drive): Moment | Stop {
  const { root, store, io, grant, options } = drive
  const context = lookup(drive)
  const now = clockOf(drive).now()
  let own: Policy
  try {
    own = policyForRun(activePolicy(store, root), context.run)
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    return stop('refused', error.message, error.next)
  }
  if (own.id !== grant.id)
    return stop(
      'refused',
      'The repository policy changed during the run.',
      'Review the new policy and resume.',
    )
  const policy = options.share ? withShare(own, options.share) : own
  const usage = usageFor(policy, store, io.env, context.run, now)
  const spent = spentStop(context.run, policy, usage, now)
  if (spent) return spent
  return { context: keepCommit(context) ? lookup(drive) : context, policy, usage }
}

/** Waits for the checks of the host when the run may, and ends it with anything else. */
async function wait(drive: Drive, talk: Talk, { context }: Moment, found: Stop) {
  const { io, options, slug } = drive
  const clock = clockOf(drive)
  if (!found.waiting || !options.waits) return found
  if (talk.hostUntil === undefined) {
    talk.hostUntil = clock.now() + patience(io.env, 'WHOLELOOP_HOST_MS', HOST_MS)
    io.err(`${slug}: ${found.message}`)
  }
  if (clock.now() >= talk.hostUntil) return found
  await clock.sleep(clock.now() + HOST_EVERY_MS, () => false)
  try {
    readPrStatus(context, io)
    return null
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    return hostStop(error)
  }
}

/** What only a turn that builds is given: how the model below ended, and when to leave it to the next. */
function ofBuild(drive: Drive, talk: Talk, { context, next }: Turn) {
  if (next !== 'build') return {}
  const moved = movedInThisBuild(recorded(drive)) && !talk.session
  return {
    earlier: moved ? earlierBuild(context) : undefined,
    movesUp: () => {
      const events = recorded(drive)
      const seen = projectRun(events)
      return Boolean(seen && moveUp(seen, events, drive.choices.steps, drive.escalate))
    },
  }
}

async function take(drive: Drive, talk: Talk, turn: Turn): Promise<Result> {
  const { io, slug } = drive
  const { next, step, choice, adapter, review, guide, context, policy, usage, seconds } = turn
  const act = () =>
    step === 'pull request' || !adapter
      ? publish({ context, policy, seconds }, io)
      : takeTurn(
          {
            ...{ adapter, review, seconds, step, policy, context, guide },
            model: choice?.model,
            session: talk.session,
            reply: review ? undefined : talk.reply,
            reserved: {
              tokens: Math.min(
                policy.tokens.run - (usage.current.tokens ?? 0),
                policy.tokens.day - (usage.day.tokens ?? 0),
              ),
              seconds,
            },
            correction: talk.correction,
            ...ofBuild(drive, talk, turn),
          },
          io,
        )
  const phase = review
    ? 'Review'
    : step === 'plan'
      ? 'Plan'
      : step === 'build'
        ? 'Build'
        : 'Pull request'
  announceStart(io, context.run, phase, choice ? [choiceName(choice)] : [])
  // A turn can take minutes, and what it recorded last says that it goes on.
  const watched = io.live?.step(`${slug}: ${next}`, () =>
    [
      ...(choice ? [choiceName(choice)] : []),
      tell(recorded(drive), { slug, all: true }).at(-1)?.text,
    ].join(' · '),
  )
  try {
    const result = await act()
    watched?.end(!result.denied && !result.refusal && !('error' in result && result.error))
    return result
  } catch (error) {
    watched?.end(false)
    throw error
  }
}

async function advance(admitted: Admitted): Promise<HeadlessReport> {
  const { drive } = admitted
  const { io, options, gated } = drive
  const talk = await begin(admitted)
  if ('reason' in talk) return finish(drive, talk)
  for (let first = true; ; first = false) {
    // Not before the first step: an answer that was just taken has to reach its turn.
    const updated = first ? undefined : io.updated?.()
    if (updated) return finish(drive, updateStop(drive.slug, updated, clockOf(drive).now()))
    const moment = allowed(drive)
    if ('reason' in moment) return finish(drive, moment)
    const next = nextStep(
      factsOf(moment.context, moment.policy, io.env, {
        reply: Boolean(talk.reply),
        person: options.person,
        reviewing: drive.reviewing && !gated,
        now: clockOf(drive).now(),
      }),
    )
    if (typeof next !== 'string') {
      const ended = await wait(drive, talk, moment, next)
      if (ended) return finish(drive, ended)
      continue
    }
    const turn = await prepare(drive, talk, moment, next)
    if (turn === 'again' || 'reason' in turn) {
      announceEnd(drive, moment.context.run)
      if (turn === 'again') continue
      return finish(drive, turn)
    }
    const ended = judge(drive, talk, turn, await take(drive, talk, turn))
    announceEnd(drive, turn.context.run)
    if (ended) return finish(drive, ended)
  }
}

async function control(
  slug: string,
  io: Io,
  given: Options,
  recovered?: { unlock: () => void; parked: Stop | null },
): Promise<HeadlessReport> {
  const admitted = admission(slug, io, given, recovered?.parked)
  if (!('drive' in admitted)) return admitted
  const { store, root, run } = admitted.drive
  const unlock = recovered?.unlock ?? holdRun(store, root, run.id)
  try {
    return await advance(admitted)
  } finally {
    unlock()
  }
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

/**
 * Take a run as far as its policy allows. When the process that led it is gone, it first settles
 * what that one left. Two processes never lead the same run, and a step that was done is not
 * repeated.
 */
export async function drive(slug: string, io: PhaseIo, given: Options): Promise<HeadlessReport> {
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

/** Whether a run asked the person something and still waits for the answer. */
export const asked = (store: string, run: RunState | null) =>
  run?.headless?.stop?.reason === 'person' && !workSinceStop(readRun(store, run.id))

/** Whether a run has nothing to do until the person answers it or merges it. */
export const waits = (store: string, run: RunState | null, until: Policy['until']) =>
  asked(store, run) || (run !== null && !needsRework(run, true) && reaches(endpoint(run), until))
