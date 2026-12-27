// Release notes name each verified exposure and the person's recorded decisions.
import type { RolloutState } from './state.js'

export const ROLLOUT_NOTES = 'Rollout progress'

/** What happened in the rollout, step by step. */
export function rolloutNotes(state: RolloutState | undefined): string[] {
  if (!state) return []
  return [
    ...state.steps.map(
      ({ exposure, decision, correction, at, note, policy }) =>
        `- ${at.slice(0, 10)} · ${correction ?? decision} to ${exposure.percent}% (${exposure.evidence})${policy ? `, by policy ${policy}` : ''} · ${note}`,
    ),
    ...(state.decision?.decision === 'hold' ? [`- Hold · ${state.decision.note}`] : []),
    ...state.sent.map(
      ({ audience, note, evidence }) => `- Sent to ${audience} (${evidence}) · ${note}`,
    ),
  ]
}
