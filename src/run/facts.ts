// Reads what the next step of a run depends on. Each fact is read the first time that the decision asks for
// it, because the ones about files start Git and most steps need none of them.
import type { RunContext } from '../build/context.js'
import { workingTree } from '../build/tree.js'
import { personCriteria } from '../confirm/standing.js'
import { reservedRounds, reservedStands } from '../plan/reserved.js'
import { proposedText, standingOf } from '../plan/standing.js'
import { angleReview } from '../policy/angle-review.js'
import { decidesAlone } from '../policy/decision.js'
import { approvalRestriction, type Policy } from '../policy/policy.js'
import { proposalNow } from '../policy/proposal.js'
import { reservedProblem } from '../policy/reserved.js'
import { heldGate } from '../review/held.js'
import { standingNow } from '../review/round.js'
import { checkedTree } from '../state/run-state.js'
import { readRun, readRunFile } from '../state/store.js'
import { afterPublishing, type Facts } from './next-step.js'

type Asked = Partial<Pick<Facts, 'reply' | 'person' | 'reviewing' | 'now'>>

/**
 * What is known of the run at this moment. The answers can change after each step, so do not keep
 * it for the next one.
 */
export function factsOf(
  context: RunContext,
  grant: Policy,
  env: NodeJS.ProcessEnv,
  { reply = false, person = false, reviewing = false, now = Date.now() }: Asked = {},
): Facts {
  const { root, store, run, work } = context
  const withheld = (point: 'spec' | 'result') =>
    Boolean(
      approvalRestriction(root, env, point) ||
        (work !== root && approvalRestriction(work, env, point)),
    )
  return {
    ...{ run, grant, reply, person, reviewing, now },
    get events() {
      return readRun(store, run.id)
    },
    get standing() {
      return standingOf(context)
    },
    get proposed() {
      const written = proposedText(context)
      return written && proposalNow(context, grant, written, env)
    },
    withheld: {
      get spec() {
        return withheld('spec')
      },
      get result() {
        return withheld('result')
      },
    },
    get decidesAlone() {
      return decidesAlone(grant, context, env)
    },
    get reservedStands() {
      return reservedStands(store, run)
    },
    get reservedRounds() {
      return reservedRounds(root, store)
    },
    get unproved() {
      return reservedProblem(context, grant)
    },
    get checked() {
      return Boolean(run.lastCheck && checkedTree(run.lastCheck, workingTree(work)))
    },
    get held() {
      if (grant.until === 'planned' || !heldGate(run) || !run.lastCheck?.passed) return null
      const tree = workingTree(work)
      return checkedTree(run.lastCheck, tree) ? standingNow(root, run, tree) : null
    },
    get angles() {
      return angleReview(context, grant, workingTree(work), env)
    },
    get committedAngles() {
      return run.committedTree ? angleReview(context, grant, run.committedTree, env) : null
    },
    get criteria() {
      return personCriteria(run, readRunFile(store, run.id, 'spec.md') ?? '')
    },
  }
}

/** What a published pull request asks of a policy, with nobody typing. */
export const pullRequestNext = (
  context: RunContext,
  grant: Policy,
  env: NodeJS.ProcessEnv,
  now = Date.now(),
) => afterPublishing(factsOf(context, grant, env, { now }))
