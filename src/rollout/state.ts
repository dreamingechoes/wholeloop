// The event log keeps the observed step separate from an action the person still has to take.
import type { rollout } from '../contracts/rollout.js'
import type { Value } from '../contracts/schema.js'
import type { RunState } from '../state/run-state.js'
import { unknownExposure } from './exposure.js'

export type RolloutState = Value<typeof rollout>
export type PendingRollout = NonNullable<RolloutState['pending']>

/** A rollout about which nothing is known yet. */
export const startingRollout = (flag: string): RolloutState => ({
  flag,
  step: null,
  exposure: unknownExposure(),
  due: 'observe',
  criteria: [],
  pending: null,
  decision: null,
  steps: [],
  sent: [],
})

/** The step in which the policy went back, until the person decides something. */
export function wentBack({ steps, decision }: Pick<RolloutState, 'steps' | 'decision'>) {
  const last = steps.at(-1)
  return last?.policy && last.decision === 'rollback' && decision?.policy ? last : null
}

/** The drafts of the last step that nobody sent. Those of an earlier one no longer say the truth. */
export function unsent({ steps, sent }: Pick<RolloutState, 'steps' | 'sent'>) {
  const last = steps.at(-1)
  return last
    ? last.messages.filter(
        ({ audience }) =>
          !sent.some((item) => item.activity === last.id && item.audience === audience),
      )
    : []
}

/**
 * What it waits for. A prepared change goes first, because the person may have applied it already.
 */
export function rolloutDue(state: RolloutState, next: number | null): RolloutState['due'] {
  if (state.pending) return 'apply'
  if (state.exposure.percent === null) return 'observe'
  if (next === null && state.step !== null) return 'complete'
  return 'decide'
}

/** Where the rollout of a run is, in one line, or null without one. */
export function rolloutLine(run: Pick<RunState, 'rollout'>): string | null {
  const state = run.rollout
  if (!state) return null
  if (state.drift)
    return `${state.flag} drifted from ${state.drift.recorded}% to ${state.drift.observed}%`
  const percent = state.exposure.percent === null ? 'unavailable' : `${state.exposure.percent}%`
  const back = wentBack(state)
  if (back)
    return `${state.flag} went back to ${back.exposure.percent}% by the policy, and waits for you. ${back.note}`
  if (state.held) return `${state.flag} at ${percent}, waits for you: ${state.held.reason}`
  const decision = {
    observe: 'read exposure',
    decide: 'widen, hold or roll back',
    apply: `read back ${state.pending?.percent ?? 0}% after applying the prepared change`,
    complete: 'complete',
  }[state.due]
  return `${state.flag} at ${percent}${state.step ? ` (step ${state.step})` : ''}, ${decision}`
}

/**
 * What ties a number that the person gave to one step, so that it does not count for the next one.
 */
export const rolloutPersonPeriod = (run: Pick<RunState, 'rollout'>) =>
  `rollout-person:${run.rollout?.steps.at(-1)?.id ?? 'start'}`
