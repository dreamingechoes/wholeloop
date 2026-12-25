// The document that says how work is judged: a spec, the PRD of an initiative, or the outcome of a
// change that wl did not build (#591). Every reading asks here, so none looks for a spec in vain.
import type { RunState } from '../state/project.js'

export const planFile = ({ kind, outside }: Pick<RunState, 'kind' | 'outside'>) =>
  kind === 'initiative' ? 'initiative.md' : outside ? 'outcome.md' : 'spec.md'
