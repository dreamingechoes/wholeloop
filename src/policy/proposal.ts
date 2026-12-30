// When a policy accepts the criteria that wl proposed for a task (#546). The person grants it with the
// minimum that they saw, and one rule decides it for the run and for the approval.
import type { RunContext } from '../build/context.js'
import { proposedIn, unaccepted } from '../plan/proposal.js'
import { parseSpec, type Spec } from '../plan/spec.js'
import { specGate } from '../run/clients.js'
import { readRun } from '../state/store.js'
import { type AngleGrant, grantProblem, lower } from './angle-review.js'
import type { Policy } from './policy.js'

type Scope = Pick<RunContext, 'root' | 'store' | 'run'>

/** Why the policy does not accept the proposal, or null when it does. */
function refusal(
  { root, store, run }: Scope,
  { criteria: granted }: Pick<Policy, 'criteria'>,
  hash: string,
  env: NodeJS.ProcessEnv,
): string | null {
  if (!granted)
    return 'wl proposed the acceptance criteria of this task, and only the person accepts them.'
  const { gate, reviews = [] } = run.planReviews ?? {}
  if (!gate) return 'This plan started without a minimum for its review.'
  if (lower(granted, gate))
    return 'This plan started with a lower minimum, or fewer angles, than the policy.'
  const problem = specGrantProblem(granted, root, store, env, run.flow)
  if (problem) return problem
  const last = reviews.at(-1)
  return last?.passed && last.hash === hash
    ? null
    : 'No review by angles reached its minimum on the criteria that wl proposed.'
}

/**
 * Why a policy cannot accept proposed criteria here, or null. The review of the spec has to be at
 * least what the person saw when they gave it.
 */
export const specGrantProblem = (
  granted: Omit<AngleGrant, 'by'>,
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
  flow?: RunContext['run']['flow'],
) =>
  grantProblem(
    granted,
    () => specGate(root, store, env, flow),
    'criteria that wl proposes are not accepted',
  )

/** Why the criteria of this spec still need the person, or null when they do not. */
export function proposalProblem(
  scope: Scope,
  policy: Pick<Policy, 'criteria'>,
  spec: Pick<Spec, 'sections'>,
  hash: string,
  env: NodeJS.ProcessEnv,
): string | null {
  const left = unaccepted(readRun(scope.store, scope.run.id), spec)
  return left.length ? refusal(scope, policy, hash, env) : null
}

/** The criteria and the questions of a written spec, with why they wait. */
export function proposalNow(
  scope: Scope,
  policy: Pick<Policy, 'criteria'>,
  { text, hash }: { text: string; hash: string },
  env: NodeJS.ProcessEnv,
) {
  if (!scope.run.criteria) return null
  const spec = parseSpec(text)
  return { ...proposedIn(spec), problem: proposalProblem(scope, policy, spec, hash, env) }
}
