// Turns a run's events into its current state. Pure, so phases are easy to test and every reader
// (terminal, skills, a future app) gets the same answer from the same log.

import type { Reducers } from './areas/area.js'
import { buildEvents } from './areas/build.js'
import { checkEvents } from './areas/check.js'
import { elsewhereEvents } from './areas/elsewhere.js'
import { factoryEvents } from './areas/factory.js'
import { learnEvents } from './areas/learn.js'
import { planEvents } from './areas/plan.js'
import { policyEvents } from './areas/policy.js'
import { pullRequestEvents } from './areas/pull-request.js'
import { releaseEvents } from './areas/release.js'
import { researchEvents } from './areas/research.js'
import { reservedEvents } from './areas/reserved.js'
import { reviewEvents } from './areas/review.js'
import { startOf } from './areas/start.js'
import { turnsEvents } from './areas/turns.js'
import type { RunEvent } from './events.js'
import type { RunState } from './run-state.js'

/** Every type of event belongs to an area. One that no area takes fails the types here. */
const EVENTS: Reducers = {
  ...buildEvents,
  ...checkEvents,
  ...elsewhereEvents,
  ...factoryEvents,
  ...learnEvents,
  ...planEvents,
  ...policyEvents,
  ...pullRequestEvents,
  ...releaseEvents,
  ...researchEvents,
  ...reservedEvents,
  ...reviewEvents,
  ...turnsEvents,
}

type Take = (state: RunState, event: RunEvent) => ReturnType<Reducers[RunEvent['type']]>

/**
 * The state that a list of events gives. Null when it does not begin as a run does. The same events
 * always give the same state, and nothing is read from anywhere else.
 */
export function projectRun(events: readonly RunEvent[]): RunState | null {
  const state = startOf(events[0])
  if (!state) return null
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
    // A log can have types of a later version, which say nothing to this one.
    const take = EVENTS[event.type] as Take | undefined
    if (take?.(state, event) === 'ended') return state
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
