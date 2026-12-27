// An initiative without checkpoints has no date to ask for its last decision, so what is left to
// decide is read from its own record (#462). wl next and wl status share it, to say the same.
import { planFile } from '../plan/document.js'
import { initiativeComplete, sliceRuns } from '../plan/initiative.js'
import { parseSpec, SUCCESS } from '../plan/spec.js'
import type { RunState } from '../state/run-state.js'
import { readRunFile } from '../state/store.js'

/** Whether the approved document of a run has a Success section, which only the store can tell. */
export const successIn = (store: string) => (run: RunState) => {
  const name = planFile(run)
  return Boolean(
    parseSpec(readRunFile(store, run.id, name) ?? '')
      .sections.get(SUCCESS)
      ?.trim(),
  )
}

/**
 * Scopes take their own decisions, and checkpoints ask for theirs when they are due. With neither
 * a rollout nor a Success section nothing was measured, so there is nothing to decide.
 */
export const initiativeDecisionDue = (
  run: RunState,
  runs: readonly RunState[],
  hasSuccess: (run: RunState) => boolean,
): boolean =>
  !run.scopes &&
  !run.scopeOf &&
  !run.learned &&
  !run.checkpoints &&
  initiativeComplete(run, runs) &&
  // With every slice dropped, nothing was released.
  sliceRuns(run, runs).some(({ run }) => run?.merge) &&
  (run.rollout ? run.rollout.due === 'complete' : hasSuccess(run))

/** Whether nothing but the decision of the person is left, for any kind of released work. */
export const decisionDue = (
  run: RunState,
  runs: readonly RunState[],
  hasSuccess: (run: RunState) => boolean,
): boolean =>
  initiativeDecisionDue(run, runs, hasSuccess) ||
  // A scope closes with a decision even when nothing else asks for one.
  ((run.scopeOf
    ? initiativeComplete(run, runs) && !run.learned
    : run.phase === 'released' && hasSuccess(run)) &&
    !run.checkpoints &&
    (!run.rollout || run.rollout.due === 'complete'))
