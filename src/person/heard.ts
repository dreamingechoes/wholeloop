// Whether the person spoke after the run last asked them something, read from the client's own
// records (#274). Rules in the skills did not keep sessions from taking decisions that are the
// person's when a question could not reach them, so the decision commands check instead.

import { homedir } from 'node:os'
import { sessionEntries } from '../agent/records.js'
import { CliError, EXIT } from '../shared/errors.js'
import { HEADLESS } from '../shared/headless.js'
import type { ClientSession, Heard, RunEvent } from '../state/events.js'
import {
  decisionFingerprint,
  type Observation,
  observationChange,
  observedDecisionState,
} from './decision-state.js'
import { ASK_NEXT, type Asked, nobodyHere, whereFrom } from './place.js'

/** Measurements a session takes on its own; they ask the person nothing. */
const MEASURES: ReadonlySet<RunEvent['type']> = new Set([
  'plan.checked',
  'discover.asked',
  'step.forecast',
  'discover.checked',
  'integration.tool-requested',
  'metric.defined',
  'metric.tool-defined',
  'metric.read',
  'metric.tool-read',
  'goal.read',
  'goal.unmeasured',
  'pr.observed',
])

const DECISIONS = [
  'plan.approved',
  'frame.decided',
  'learn.recorded',
  'rollout.updated',
  'criterion.confirmed',
  'build.settings-decided',
  'pr.body-updated',
  'plan.published',
  'learn.board',
  'errors.known',
  'review.accepted',
  'outcome.written',
  // Several numbers can come in one answer, and each one is a check of its own (#604).
  'goal.checked',
  'goal.agreed',
  'goal.continued',
] as const
type Decision = (typeof DECISIONS)[number]

function decisionBoundary(event: RunEvent, reply?: Reply): boolean {
  if (
    MEASURES.has(event.type) ||
    (event.type === 'pr.body-updated' && event.section === undefined) ||
    event.type.startsWith('headless.') ||
    // What readers do on their own. The angles themselves are shown to the person.
    event.type.startsWith('discover.angle-') ||
    // A case is advice. Asking for it, or not getting it, never takes an answer back.
    event.type.startsWith('decision.case-') ||
    event.type.startsWith('factory.')
  )
    return false
  // Only records from the reply being used are inputs that the person has already seen.
  if (
    (event.type === 'learn.checkpoint' && event.checkpoint.decision) ||
    DECISIONS.some((kind) => event.type === kind)
  )
    return !sameReply(event, reply)
  return true
}

export interface Reply {
  session: ClientSession
  at: string
}

/** Whether an event was recorded because of this very message of the person. */
export function sameReply(event: RunEvent, reply: Reply | undefined) {
  return Boolean(
    reply &&
      'replyAt' in event &&
      event.replyAt === reply.at &&
      event.session?.client === reply.session.client &&
      event.session.id === reply.session.id,
  )
}

function latestBoundary(events: readonly RunEvent[], reply?: Reply) {
  const seen = new Map<string, Observation>()
  const errors = new Set<string>()
  let latest: { at: string; changed?: string } | undefined
  for (const event of events) {
    if (event.type === 'errors.read') {
      // One that nobody was shown asks for an answer. One that grows or goes away does not (#503).
      const added = event.reading.errors.filter(({ id }) => !errors.has(id))
      for (const { id } of added) errors.add(id)
      if (added.length)
        latest = { at: event.at, changed: `new errors, ${added.map(({ id }) => id).join(', ')}` }
      continue
    }
    const observed = observedDecisionState(event)
    if (observed) {
      const before = seen.get(event.type)
      seen.set(event.type, observed)
      let changed = before && observationChange(before, observed)
      // Readbacks may incorporate the same reply's inputs. The command pins the comparison
      // before those inputs, so only that reply can reuse the previous boundary.
      const own =
        before &&
        sameReply(event, reply) &&
        'inputState' in event &&
        event.inputState === decisionFingerprint(before)
      if (own) changed = 'inputChange' in event ? event.inputChange : undefined
      if (!before || changed) latest = { at: event.at, changed }
    } else if (decisionBoundary(event, reply)) {
      latest = { at: event.at }
    }
  }
  return latest
}

function hearing(
  events: readonly RunEvent[],
  root: string,
  io: Asked,
  sinceAt = 0,
): { heard: Heard | 'no'; reply?: Reply; changed?: string; nobody?: string } {
  const { env } = io
  const place = whereFrom(io)
  // What a turn of wl may decide is settled by its policy and by the reply that started it.
  if (place.is === 'terminal' || (place.is !== 'session' && env[HEADLESS]))
    return { heard: 'no session' }
  if (place.is !== 'session') return { heard: 'no', nobody: nobodyHere(place) }
  const { session } = place
  const context = { home: env.HOME || homedir(), env, root }
  const entries = sessionEntries(session.client, session.id, context)
  if (!entries) return { heard: 'unknown' }
  const person = entries
    .filter((entry) => !entry.subagent && (entry.role === 'person' || entry.answer))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
  const reply = person ? { session, at: person.at } : undefined
  const asked = latestBoundary(events, reply)
  const since = entries.reduce(
    (latest, entry) =>
      entry.question && !entry.subagent ? Math.max(Date.parse(entry.at) || 0, latest) : latest,
    Math.max(sinceAt, Date.parse(asked?.at ?? '') || 0),
  )
  return reply && Date.parse(reply.at) > since
    ? { heard: 'yes', reply }
    : { heard: 'no', changed: asked?.changed }
}

export const UNANSWERED = 'The person has not answered since they were asked'
export const UNHEARD_LINE = "The client's records could not show that the person answered."

/**
 * 'yes' when the session this command runs in holds a message the person wrote, or an answer to
 * the client's question tool, after the most recent request or decision boundary; 'no' when it holds none. 'unknown'
 * when the client's records cannot be read, and 'no session' in the person's own terminal, where
 * they run wl themselves.
 */
export function personSpoke(
  events: readonly RunEvent[],
  root: string,
  io: Asked,
  _decision?: Decision,
  sinceAt = 0,
): Heard | 'no' {
  return hearing(events, root, io, sinceAt).heard
}

/** Refuses a decision the person has not given since they were asked (#275). */
export function requireHeard(
  events: readonly RunEvent[],
  root: string,
  io: Asked,
  _decision?: Decision,
) {
  return requireReply(events, root, io).heard
}

/** Read the reply and its hearing result together, so its recorded identity cannot race the check. */
export function requireReply(
  events: readonly RunEvent[],
  root: string,
  io: Asked,
  /** What waits for the person, when it is not a decision. */
  wanted = { kept: 'their decision cannot be recorded', ask: 'the decision' },
  /** Nothing that the person said before this moment counts, such as what they had not seen yet. */
  sinceAt = 0,
) {
  const { heard, reply, changed, nobody } = hearing(events, root, io, sinceAt)
  if (nobody) throw new CliError(`${nobody}, so ${wanted.kept}.`, EXIT.refused, ASK_NEXT)
  if (heard === 'no')
    throw new CliError(
      `${changed ? `The state changed: ${changed}. ` : ''}${UNANSWERED}, so ${wanted.kept}. A cancelled question, or the session's own reading of an earlier message, is not their answer.`,
      EXIT.refused,
      `ask the person for ${wanted.ask} in your reply, and wait for their answer before running this again.`,
    )
  return { heard, reply }
}

/** For reads, an unanswered new question is allowed, but cannot reuse a person's prior input. */
export function heardReply(events: readonly RunEvent[], root: string, io: Asked) {
  return hearing(events, root, io).reply
}
