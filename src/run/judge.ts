// What a turn leaves is judged here from what was recorded, never from what its client says. It either ends
// the run, or sets what the next turn is told and lets the run choose its step again.
import { unsettledNext, unsettledText } from '../build/exact.js'
import { hostProblem } from '../hosts/answer.js'
import { UNANSWERED } from '../person/heard.js'
import { decidesAlone } from '../policy/decision.js'
import { budgetRefusal, usageFor } from '../policy/policy.js'
import { readPrStatus } from '../pr/status.js'
import { CliError } from '../shared/errors.js'
import type { RunState } from '../state/run-state.js'
import { clockOf, type Drive, lookup, record, recorded, type Talk } from './driving.js'
import { factsOf } from './facts.js'
import type { HeadlessStep } from './guard.js'
import { limitDetails, resumesAt } from './limit.js'
import { nextStep } from './next-step.js'
import type { Turn } from './prepare.js'
import { baseProblem } from './project-problem.js'
import type { publish } from './publish.js'
import { notReadyText, openProblems, readySinceReply, SPEC_READY, workSinceStop } from './reply.js'
import { keepCommit, recordReview, reviewStop } from './review.js'
import {
  hostStop,
  needsPerson,
  projectOf,
  type Stop,
  spentStop,
  stop,
  unableText,
} from './stops.js'
import type { takeTurn } from './turn.js'
import type { Reply } from './turn-request.js'

export type Result = Awaited<ReturnType<typeof takeTurn>> | Awaited<ReturnType<typeof publish>>

/** Each one is a new session, and the limits of the run count all of them. */
const READ_CORRECTIONS = 3

/** A review that ends says that it was the review, and that the build itself is as it was. */
const halted = ({ slug }: Drive, { review }: Turn, outcome: Stop) =>
  review ? reviewStop(slug, outcome) : outcome

/** The refusals of wl that only a person can answer. */
const DECISION =
  /(?:requires the person's approval at (?:spec|result)|policy does not cover (?:spec|result)|no verified reply for the current|(?:spec|tracker item) still has open questions|spec does not preserve the tracker item|spec did not start from a tracker item|checked tree needs a recorded review|to the person that nobody asked for|wl proposed the acceptance criteria|criteria that wl propose|This plan started with|said that this is not met|and say if (?:it|each one) is met)/
/** What a plan leaves to a person who will not come, and can still settle in one more turn. */
const SETTLES = /spec still has open questions\.|to the person that nobody asked for/

/** wl refused what the turn asked for. */
function refusedByWl(
  drive: Drive,
  talk: Talk,
  turn: Turn,
  { message, next: advice }: { message: string; next: string },
): Stop | null {
  const { slug, store, io, options } = drive
  const { step, next, review, policy } = turn
  // The turn met the limit before it ended, and the run stops for the same reason as after it.
  if (budgetRefusal(message)) {
    const { run } = lookup(drive)
    const now = clockOf(drive).now()
    const spent = spentStop(run, policy, usageFor(policy, store, io.env, run, now), now)
    if (spent) return halted(drive, turn, spent)
  }
  if (
    step === 'plan' &&
    !review &&
    talk.corrected !== next &&
    decidesAlone(policy, lookup(drive), io.env) &&
    SETTLES.test(message)
  ) {
    talk.correction = 'question'
    talk.corrected = next
    return null
  }
  // Their words came before the text, so wl was right to refuse and they only have to read it.
  const early = step === 'plan' && message.includes(UNANSWERED) && readySinceReply(recorded(drive))
  if (!review && (DECISION.test(message) || early) && (step === 'plan' || step === 'build')) {
    const { person } = options
    const observed = nextStep(factsOf(lookup(drive), policy, io.env, { person }))
    if (typeof observed !== 'string' && observed.reason === 'person') return observed
    return needsPerson(slug, step, early ? SPEC_READY : message)
  }
  return halted(drive, turn, {
    ...stop('refused', message, advice, step),
    ...projectOf(step === 'pull request' ? hostProblem(message) : baseProblem(message)),
  })
}

/** The client refused something that one more turn can do another way. */
function correct(
  drive: Drive,
  talk: Talk,
  turn: Turn,
  { correction, denied }: Pick<Result, 'correction' | 'denied'>,
  answered: Reply | undefined,
): Stop | null {
  const { step, next } = turn
  const again = talk.corrected === next
  const reads = correction === 'read' ? (again ? talk.refusedReads : 0) + 1 : 0
  // A new session often goes on where the last one lost its way, and nobody has to say so.
  if (again && (!reads || reads > READ_CORRECTIONS))
    return halted(
      drive,
      turn,
      stop(
        'refused',
        reads
          ? `The client refused to read outside the checkout ${reads} times: ${denied}.`
          : `The client refused a second command after one correction: ${denied}.`,
        `${correction === 'read' ? 'A step reads only its own checkout.' : 'Only plain wl commands run in this step.'} Resume to try again in a new session.`,
        step,
      ),
    )
  // An answer is only valid for the step the person saw, which the refused turn may have moved.
  if (answered && workSinceStop(recorded(drive)))
    return stop(
      'refused',
      `The client refused ${denied} after the ${step} changed, so the answer was not repeated.`,
      'Resume to see the current state and answer again if it asks.',
      step,
    )
  talk.correction = correction
  talk.corrected = next
  talk.refusedReads = reads
  // A fresh session forgets the refusal, but an answer only means something, and only
  // counts as heard, in the session that asked for it.
  talk.reply = answered
  // A review that only missed its commands was refused nothing, and still knows what it read.
  if (!answered && correction !== 'review') talk.session = undefined
  return null
}

/** The turn reached the end of its time, which can be that of the run or what the day had left. */
function timedOut(drive: Drive, turn: Turn, error: string | undefined): Stop {
  const { store, io } = drive
  const { policy, usage, seconds, step } = turn
  const { run } = lookup(drive)
  const now = clockOf(drive).now()
  const granted = (policy.granted ?? policy).seconds
  const remainingRun = granted.run - usage.current.seconds
  const scope = remainingRun <= granted.day - usage.day.seconds ? 'run' : 'day'
  const spent = usageFor(policy, store, io.env, run, now)
  const resumes = remainingRun > seconds ? resumesAt(policy, spent, now) : null
  const details = limitDetails(
    run,
    spent,
    resumes
      ? `The turn reached the end of the time that the day had for it: ${error}. The limit of the run itself was not reached.`
      : `The ${scope} reached its ${granted[scope]}s time limit: ${error}.`,
    resumes ?? undefined,
  )
  return {
    ...stop('timeout', details.message, details.next, step),
    ...(resumes ? { resumes } : {}),
  }
}

/** Why the turn itself failed, whatever it recorded. */
function failure(drive: Drive, turn: Turn, result: Result): Stop | null {
  const { step, review } = turn
  if (result.denied)
    return halted(
      drive,
      turn,
      stop(
        'refused',
        `The client refused ${result.denied}.`,
        'Review the blocked step with the person.',
        step,
      ),
    )
  if (result.changedCheckout)
    return halted(
      drive,
      turn,
      stop(
        'refused',
        review
          ? 'It changed files in the checkout.'
          : 'The plan turn changed files outside the spec.',
        'Review the checkout before resuming.',
        step,
      ),
    )
  if ('silent' in result && result.silent)
    return halted(
      drive,
      turn,
      stop(
        'timeout',
        `${result.silent} It was the second time.`,
        `Look at the client, then continue with wl run ${drive.slug}. If it is only slow, give it more time with wl config set turn-silence.`,
        step,
      ),
    )
  if (result.timeout) return halted(drive, turn, timedOut(drive, turn, result.error))
  if (!result.error) return null
  if (step === 'pull request')
    return {
      ...stop(
        'refused',
        `The pull request step failed: ${result.error}`,
        `Fix the cause, then continue with wl run ${drive.slug}.`,
        step,
      ),
      ...projectOf(hostProblem(result.error)),
    }
  return halted(drive, turn, {
    ...stop(
      'client',
      result.error,
      'Review the client error and resume when it is resolved.',
      step,
    ),
    ...projectOf('project' in result ? result.project : undefined),
  })
}

function progressed(step: HeadlessStep, before: RunState, after: RunState): boolean {
  if (step === 'plan') return after.specHash !== before.specHash
  if (step === 'build') return after.commit !== before.commit || after.phase === 'committed'
  return (
    after.pr?.url !== before.pr?.url ||
    after.pr?.head !== before.pr?.head ||
    after.ready !== before.ready
  )
}

/** Another turn would meet the same, and the person can solve it without reading the change. */
function stuck({ unable, unsettled }: RunState, slug: string): Stop | null {
  if (unable)
    return stop(
      'refused',
      `The checks could not run: ${unableText(unable)}. No attempt was used.`,
      `Install what is missing or correct the command, then continue with wl run ${slug}.`,
      'build',
    )
  if (unsettled)
    return stop(
      'refused',
      `${unsettledText(unsettled)} No attempt was used.`,
      `${unsettledNext(unsettled).replace(/^w/, 'W')} Then continue with wl run ${slug}.`,
      'build',
    )
  return null
}

/** A turn that recorded nothing which moves the run can still have left something that goes on. */
function withoutProgress(
  drive: Drive,
  talk: Talk,
  turn: Turn,
  answered: Reply | undefined,
): Stop | null {
  const { slug, io, options, gated } = drive
  const { step, next, policy, context } = turn
  const after = lookup(drive)
  const { run } = after
  const blocked = step === 'build' ? stuck(run, slug) : null
  if (blocked) return blocked
  const { person } = options
  const reviewing = drive.reviewing && !gated
  const observed = nextStep(factsOf(after, policy, io.env, { person, reviewing }))
  // Their words settled the criteria, and the policy still has to approve the spec.
  if (observed === 'plan' && step === 'plan' && answered?.proposal && !talk.approving) {
    talk.approving = true
    return null
  }
  // It cannot correct the review under this spec, and the plan can.
  if (observed === 'plan' && step === 'build') return null
  // The checks passed, so the build ended where its review starts.
  if (observed === 'review' && (gated || !run.specHash)) return null
  // A correction that broke a check is not finished. Its attempts say when to stop trying.
  const tried = run.history.length > context.run.history.length
  if (observed === 'build' && tried && (run.gate?.used || run.gate?.qa?.used)) return null
  // The base brought other files in, so the review still holds and only the commit is left.
  if (observed === 'build' && tried && run.merging && run.lastCheck?.passed) return null
  if (typeof observed !== 'string') return observed
  // It ended with a question or without a word, and nobody will answer. One more turn says so.
  if (
    observed === step &&
    step !== 'pull request' &&
    !answered &&
    talk.corrected !== next &&
    decidesAlone(policy, after, io.env)
  ) {
    talk.correction = step === 'plan' ? 'question' : 'build question'
    talk.corrected = next
    return null
  }
  const problems = step === 'plan' ? openProblems(recorded(drive)) : []
  return needsPerson(
    slug,
    step,
    problems.length
      ? notReadyText(problems)
      : `The ${step} turn ended without the required recorded progress.`,
    step !== 'pull request'
      ? undefined
      : `Review the recorded state with wl status, then continue ${slug}.`,
  )
}

/** Ends the run with a reason, or lets it go on with nothing (null). */
export function judge(drive: Drive, talk: Talk, turn: Turn, result: Result): Stop | null {
  const { step, next, review, context } = turn
  talk.about = next
  const refused = result.refusal || result.denied || result.changedCheckout
  record(drive, {
    type: 'headless.turn',
    turn: { ...result.report, ...(refused ? { refused: true as const } : {}) },
  })
  talk.session = result.report.session ?? talk.session
  const answered = talk.reply
  talk.reply = undefined
  talk.correction = undefined
  if (result.refusal?.type === 'headless.refused')
    return refusedByWl(drive, talk, turn, result.refusal)
  if (result.correction && !result.changedCheckout)
    return correct(drive, talk, turn, result, answered)
  // It can have been one connection that never ended, so the same step has one more turn.
  if ('silent' in result && result.silent && talk.silent !== next && !result.changedCheckout) {
    talk.silent = next
    talk.reply = answered
    return null
  }
  const failed = failure(drive, turn, result)
  if (failed) return failed
  // The next turn starts the model above, in a conversation of its own.
  if ('movesUp' in result && result.movesUp) return null
  // The limits are looked at before the next turn, and say what was reached and when it goes on.
  if ('spent' in result && result.spent) return null
  if (review)
    return recordReview(context, review)
      ? null
      : halted(drive, turn, stop('refused', 'The turn ended without recording it.', '', step))
  if (!talk.session && step !== 'pull request')
    return stop(
      'client',
      'The client returned no session ID.',
      'Check the client’s headless configuration.',
      step,
    )
  if (keepCommit(lookup(drive))) return null
  const after = lookup(drive)
  if (!progressed(step, context.run, after.run)) return withoutProgress(drive, talk, turn, answered)
  if (step !== 'pull request' || !after.run.pr || after.run.pr.head !== after.run.commit)
    return null
  try {
    readPrStatus(after, drive.io)
    return null
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    return hostStop(error)
  }
}
