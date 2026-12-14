// Whether the person spoke after the run last asked them something, read from the client's own
// records (#274). Rules in the skills did not keep sessions from taking decisions that are the
// person's when a question could not reach them, so the decision commands check instead.
import { homedir } from 'node:os'
import { ADAPTERS } from '../../adapters/index.js'
import { CliError, EXIT } from '../cli/errors.js'
import { detectSession } from '../cli/session.js'
import type { Heard, RunEvent } from '../state/events.js'
import { type Observation, observationChange, observedDecisionState } from './decision-state.js'

/** Measurements a session takes on its own; they ask the person nothing. */
const MEASURES: ReadonlySet<RunEvent['type']> = new Set([
  'plan.checked',
  'discover.checked',
  'integration.tool-requested',
  'metric.defined',
  'metric.tool-defined',
  'metric.read',
  'metric.tool-read',
])

const DECISIONS = [
  'plan.approved',
  'frame.decided',
  'learn.recorded',
  'rollout.updated',
  'criterion.confirmed',
] as const
type Decision = (typeof DECISIONS)[number]

function decisionBoundary(event: RunEvent, decision?: Decision): boolean {
  if (event.type === 'plan.checked') return Boolean(event.approvalHash)
  if (
    MEASURES.has(event.type) ||
    event.type.startsWith('headless.') ||
    event.type.startsWith('factory.')
  )
    return false
  if (event.type === 'learn.checkpoint' && event.checkpoint.decision)
    return !decision || decision === 'learn.recorded'
  // Recording a different decision in this same turn does not ask a new question.
  return !decision || !DECISIONS.some((kind) => event.type === kind && kind !== decision)
}

function latestBoundary(events: readonly RunEvent[], decision?: Decision) {
  const seen = new Map<string, Observation>()
  let latest: { at: string; changed?: string } | undefined
  for (const event of events) {
    const observed = observedDecisionState(event)
    if (observed) {
      const before = seen.get(event.type)
      seen.set(event.type, observed)
      const changed = before && observationChange(before, observed)
      if ((!before || changed) && decisionBoundary(event, decision))
        latest = { at: event.at, changed }
    } else if (decisionBoundary(event, decision)) {
      // Confirmed decisions and state transitions still require a new reply on that point.
      if (
        event.type === 'rollout.updated' ||
        event.type === 'learn.checkpoint' ||
        event.type === 'learn.recorded'
      )
        seen.clear()
      latest = { at: event.at }
    }
  }
  return latest
}

export const UNHEARD_LINE = "The client's records could not show that the person answered."

/**
 * 'yes' when the session this command runs in holds a message the person wrote, or an answer to
 * the client's question tool, after the most recent request or decision boundary; 'no' when it holds none. 'unknown'
 * when the client's records cannot be read, and 'no session' outside any client session, where
 * the person runs wl themselves.
 */
export function personSpoke(
  events: readonly RunEvent[],
  root: string,
  env: NodeJS.ProcessEnv,
  decision?: Decision,
  sinceAt = 0,
): Heard | 'no' {
  const session = detectSession(env)
  if (!session) return 'no session'
  const context = { home: env.HOME || homedir(), env, root }
  const entries = ADAPTERS[session.client]?.readSession?.(session.id, context) ?? null
  if (!entries) return 'unknown'
  const asked = latestBoundary(events, decision)
  const since = entries.reduce(
    (latest, entry) =>
      entry.question && !entry.subagent ? Math.max(Date.parse(entry.at) || 0, latest) : latest,
    Math.max(sinceAt, Date.parse(asked?.at ?? '') || 0),
  )
  return entries.some(
    (entry) =>
      !entry.subagent && (entry.role === 'person' || entry.answer) && Date.parse(entry.at) > since,
  )
    ? 'yes'
    : 'no'
}

/** Refuses a decision the person has not given since they were asked (#275). */
export function requireHeard(
  events: readonly RunEvent[],
  root: string,
  env: NodeJS.ProcessEnv,
  decision?: Decision,
) {
  const heard = personSpoke(events, root, env, decision)
  if (heard === 'no') {
    const changed = latestBoundary(events, decision)?.changed
    throw new CliError(
      `${changed ? `The state changed: ${changed}. ` : ''}The person has not answered since they were asked, so their decision cannot be recorded. A cancelled question, or the session's own reading of an earlier message, is not their answer.`,
      EXIT.refused,
      'ask the person for the decision in your reply, and wait for their answer before running this again.',
    )
  }
  return heard
}
