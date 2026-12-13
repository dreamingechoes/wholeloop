// The event log keeps the observed step separate from an action the person still has to take.
import type { rollout } from '../contracts/rollout.js'
import type { Value } from '../contracts/schema.js'
import type { Rollout } from '../plan/prd-fields.js'
import type { RunState } from '../state/project.js'
import { unknownExposure } from './exposure.js'

export type RolloutState = Value<typeof rollout>
export type PendingRollout = NonNullable<RolloutState['pending']>
export type RolloutDecision = NonNullable<RolloutState['decision']>['decision']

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

export function stepNumbers(plan: Rollout, percent: number | null) {
  if (percent === null) return { step: null, next: null }
  const exact = plan.steps.findIndex(({ exposure }) => exposure === percent)
  if (exact < 0 && percent !== 0) return { step: null, next: null }
  return {
    step: exact < 0 ? null : exact + 1,
    next: exact + 1 < plan.steps.length ? exact + 2 : null,
  }
}

export function rolloutDue(state: RolloutState, next: number | null): RolloutState['due'] {
  if (state.pending) return 'apply'
  if (state.exposure.percent === null) return 'observe'
  if (next === null && state.step !== null) return 'complete'
  return 'decide'
}

export function rolloutLine(run: Pick<RunState, 'rollout'>): string | null {
  const state = run.rollout
  if (!state) return null
  if (state.drift)
    return `${state.flag} drifted from ${state.drift.recorded}% to ${state.drift.observed}%`
  const percent = state.exposure.percent === null ? 'unavailable' : `${state.exposure.percent}%`
  const decision = {
    observe: 'read exposure',
    decide: 'widen, hold or roll back',
    apply: `read back ${state.pending?.percent ?? 0}% after applying the prepared change`,
    complete: 'complete',
  }[state.due]
  return `${state.flag} at ${percent}${state.step ? ` (step ${state.step})` : ''}, ${decision}`
}

export const rolloutPersonPeriod = (run: Pick<RunState, 'rollout'>) =>
  `rollout-person:${run.rollout?.steps.at(-1)?.id ?? 'start'}`
