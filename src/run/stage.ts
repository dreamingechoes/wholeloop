// How far a run is, read only from its state: whether it still has something to build, and which endpoint of
// a policy it has reached.
import type { Policy } from '../policy/policy.js'
import { feedbackFor } from '../pr/status.js'
import type { RunState } from '../state/run-state.js'
import type { ModelStep } from './choice.js'
import { pendingReview } from './review.js'

/** The person or another reviewer left findings on the committed tree. */
const reviewOpen = (run: RunState) =>
  Boolean(run.review?.findings.length && run.review.tree === run.committedTree)

/** Whether a commit has to be opened again, for its review or for comments that count. */
export function needsRework(run: RunState, person: boolean) {
  return Boolean(
    !run.merge &&
      !run.integrated &&
      run.phase !== 'building' &&
      run.phase !== 'blocked' &&
      run.commit &&
      (reviewOpen(run) || feedbackFor(run, person)),
  )
}

const unbuilt = (run: RunState) =>
  !run.commit || run.phase === 'building' || run.phase === 'blocked'

/** Whether there is still something to build, for the first time or again. */
export const building = (run: RunState, person: boolean) => unbuilt(run) || needsRework(run, person)

/** The steps of a run that will still need a model to reach the policy's endpoint. */
export function modelSteps(
  run: RunState | null,
  until: Policy['until'],
  reviewing = false,
  person = false,
): ModelStep[] {
  const builds = until !== 'planned' && (!run || building(run, person))
  // A committed build that still has to be reviewed can come back for a follow-up.
  const reviews =
    reviewing && until !== 'planned' && (builds || (run && pendingReview(run, true) !== null))
  return [
    ...(run?.specHash ? [] : (['plan'] as const)),
    ...(builds || reviews ? (['build'] as const) : []),
    ...(reviews ? (['review'] as const) : []),
  ]
}

/**
 * How far the work is. Something that the build still has to answer takes it back, but a pull
 * request that is open stays open.
 */
export function endpoint(run: RunState): Policy['until'] | 'none' {
  if (run.integrated) return 'integrated'
  // What the host asks for later does not take back the pull request that is there.
  if (unbuilt(run) || (reviewOpen(run) && !run.merge)) return run.specHash ? 'planned' : 'none'
  if (run.pr?.head && run.pr.head !== run.commit) return 'built'
  if (run.ready) return 'ready'
  if (run.pr) return 'draft'
  if (run.commit) return 'built'
  return run.specHash ? 'planned' : 'none'
}

const ENDPOINTS = ['none', 'planned', 'built', 'draft', 'ready', 'integrated']

/** Whether something that got to `now` is at `until` or past it. */
export const reaches = (now: Policy['until'] | 'none', until: Policy['until']) =>
  ENDPOINTS.indexOf(now) >= ENDPOINTS.indexOf(until)
