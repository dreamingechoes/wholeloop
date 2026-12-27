// The document that says how work is judged: a spec, the PRD of an initiative, or the outcome of a
// change that wl did not build (#591). Every reading asks here, so none looks for a spec in vain.
import type { RunState } from '../state/run-state.js'

/**
 * The name of that document in the folder of the work. A file with that name may not be there yet.
 */
export const planFile = ({ kind, outside }: Pick<RunState, 'kind' | 'outside'>) =>
  kind === 'initiative' ? 'initiative.md' : outside ? 'outcome.md' : 'spec.md'

/** What a person writes to propose a branch that wl did not build (#592). */
export const DESCRIPTION = 'pr.md'
/** What there is to read now: until its merge, such a branch has only its description. */
export const writtenFile = (run: Pick<RunState, 'kind' | 'outside' | 'merge'>) =>
  run.outside?.branch && !run.merge ? DESCRIPTION : planFile(run)
