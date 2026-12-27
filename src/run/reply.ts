// The person's words resume a run only while the step they were asked about is unchanged. A reply
// typed at the terminal and an answer recorded for the watch go through the same check.
import { workingTree } from '../build/tree.js'
import type { headlessStop } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { CliError } from '../shared/errors.js'
import { type RunEvent, unattended } from '../state/events.js'
import { checkedTree, type RunState } from '../state/run-state.js'
import type { Choice } from './choice.js'

type Stop = Value<typeof headlessStop>

/** The recorded answer no longer fits the run, so the person has to be asked again. */
export class AnswerRefused extends CliError {}
/** Another controller has the run for now. A recorded answer stays valid until it lets go. */
export class RunBusy extends CliError {}

export const SPEC_DECISION = 'The checked spec needs the person’s approval.'

/** What is asked when the person answered before there was a spec to approve (#623). */
export const SPEC_READY =
  'The spec was not ready when you answered. It is now: read it, and approve it if it is right.'
export const RESULT_DECISION = 'The result needs a person’s review or approval.'

/** How the reason begins when only another spec lets the build go on (#569). */
export const SPEC_CHANGE =
  'The review found something that the approved spec does not let the build correct.'

/** The model recorded why it changed nothing, and its last words only say it again (#552). */
export const UNREPRODUCED = 'could not be reproduced, so nothing was changed.'

/** The stop asks for the approval of a spec that the person can read now. */
export const asksForSpec = ({ message }: Pick<Stop, 'message'>) =>
  message === SPEC_DECISION || message === SPEC_READY

const NOT_READY = 'There is nothing to approve yet'
/** What keeps a spec from its approval, in the words of its last check (#623). */
export const notReadyText = (problems: readonly string[]) =>
  `${NOT_READY}, because the spec still has ${problems.length === 1 ? 'a problem' : `${problems.length} problems`}: ${problems.map((problem) => problem.replace(/\.$/, '')).join('; ')}.`

/** The problems that the last check of the plan found, when it let no text through. */
export function openProblems(events: readonly RunEvent[]): string[] {
  const last = events.filter((event) => event.type === 'plan.checked').at(-1)
  return last?.type === 'plan.checked' ? (last.problems ?? []) : []
}

/**
 * The person answered while there was no spec to approve, and there is one since then. Their words
 * cannot approve it, because they had not seen it.
 */
export function readySinceReply(events: readonly RunEvent[]): boolean {
  const at = events.map(({ type }) => type).lastIndexOf('headless.replied')
  const reply = events[at]
  return (
    reply?.type === 'headless.replied' &&
    !reply.fingerprint &&
    events.slice(at).some((event) => event.type === 'plan.checked' && event.approvalHash)
  )
}

/** A stop where the client asked something, as opposed to one asking to approve checked work. */
export const isQuestion = (stop: Pick<Stop, 'reason' | 'step' | 'message' | 'held' | 'criteria'>) =>
  stop.reason === 'person' &&
  !stop.held &&
  !stop.criteria &&
  (stop.step === 'plan' || stop.step === 'build') &&
  !asksForSpec(stop) &&
  !stop.message.startsWith(RESULT_DECISION)

/**
 * What the client asked in the turn before a stop. After wl refused a build, its last words are what
 * it was about to do, so the reason of the refusal is what the person needs.
 */
export const askedWords = (
  stop: Pick<Stop, 'reason' | 'step' | 'message' | 'held' | 'criteria' | 'proposal'>,
  turn: { message?: string; refused?: boolean } | undefined,
) =>
  isQuestion(stop) &&
  !stop.proposal &&
  !stop.message.startsWith(SPEC_CHANGE) &&
  !stop.message.includes(UNREPRODUCED) &&
  !(stop.step === 'build' && turn?.refused)
    ? // The client can say that its spec is ready, so what wl found goes first.
      stop.message.startsWith(NOT_READY) && turn?.message
      ? `${stop.message} It said: ${turn.message}`
      : turn?.message
    : undefined

const sinceStop = (events: readonly RunEvent[]) =>
  events.slice(events.map(({ type }) => type).lastIndexOf('headless.stopped') + 1)

/**
 * Whether somebody did something in the run after it stopped, so that an answer could be about
 * something else.
 */
export const workSinceStop = (events: readonly RunEvent[]) =>
  sinceStop(events).some(
    (event) =>
      !unattended(event.type) &&
      // Checks that a model wrote for the person wait for the same answer as the plan (#684).
      !(event.type === 'reserved.written' && !event.grant),
  )

/** The code host said something new, which can answer what the run stopped at. */
export const heardSinceStop = (events: readonly RunEvent[]) =>
  sinceStop(events).some(({ type }) => type === 'pr.observed')

/** A ready decision approves one committed tree instead of answering a client's session. */
export const readyDecision = (stop: Stop | undefined) =>
  Boolean(stop?.reason === 'person' && stop.step === 'pull request' && stop.fingerprint)

/**
 * The turn whose conversation asked the person. The reviewers of a build with a minimum work after it,
 * in conversations that end with them.
 */
export const askingTurn = (headless: RunState['headless']) =>
  headless?.stop?.reason === 'person'
    ? headless.turns.filter(({ review }) => !review).at(-1)
    : headless?.turns.at(-1)

/**
 * Why these words cannot make the run go on, or null. A review that holds the work back is not
 * solved with words.
 */
export function replyProblem(
  run: RunState,
  events: readonly RunEvent[],
  text: string,
  work: string,
  /** What the reply would run with. Without one, the session that asked goes on as it was. */
  using?: Choice,
): string | null {
  const stop = run.headless?.stop
  const last = askingTurn(run.headless)
  const session = last?.session
  const changed = workSinceStop(events)
  if (stop?.held)
    return `Words do not let this ${stop.step === 'plan' ? 'spec' : 'build'} through. ${stop.next}`
  if (readyDecision(stop))
    return changed ||
      text.trim().toLowerCase() !== 'approve' ||
      stop?.fingerprint !== run.committedTree ||
      workingTree(work) !== run.committedTree ||
      !run.lastCheck?.passed ||
      !checkedTree(run.lastCheck, run.committedTree ?? '')
      ? 'Review the unchanged committed tree and answer approve, or record a finding with wl policy review.'
      : null
  return stop?.reason !== 'person' ||
    (stop.step !== 'plan' && stop.step !== 'build') ||
    !session ||
    (using && (session.client !== using.client || using.model !== (last.model ?? null))) ||
    changed
    ? 'There is no unchanged step waiting for a reply in this session.'
    : null
}

/** The answer an event recorded, unless the run stopped again after the person gave it. */
export function recordedAnswer(events: readonly RunEvent[], id: string): string | null {
  const index = events.findIndex((event) => event.type === 'factory.answered' && event.id === id)
  const event = events[index]
  const later = events
    .slice(index + 1)
    .some(({ type }) => type === 'headless.started' || type === 'headless.stopped')
  return event?.type === 'factory.answered' && !later ? event.text : null
}
