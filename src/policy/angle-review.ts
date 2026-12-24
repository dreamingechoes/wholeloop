// When a review from several angles counts as the review that a policy needs (#524). The person says
// so in the grant, which keeps the angles and the minimum that they saw. A setting that changes later
// can ask for more, and never for less.
import type { RunContext } from '../build/context.js'
import { CliError } from '../cli/errors.js'
import type { policyGrant } from '../contracts/policy.js'
import type { Value } from '../contracts/schema.js'
import { type ReviewGate, scoresText } from '../review/gate.js'
import { standingNow } from '../review/round.js'
import { buildGate } from '../run/clients.js'
import type { Policy } from './policy.js'

export type AngleGrant = NonNullable<Value<typeof policyGrant>['review']>
type Asked = Pick<ReviewGate, 'minimum' | 'angles'>

/** Whether something asks for less than the person saw: another angle can be added, none removed. */
export const lower = (granted: Omit<AngleGrant, 'by'>, now: Asked) =>
  now.minimum < granted.minimum ||
  granted.angles.some(({ angle, minimum }) => {
    const same = now.angles.find((other) => other.angle === angle)
    return !same || same.minimum < minimum
  })

/** Why what was granted does not count with the settings of now, or null when it does. */
export function grantProblem(
  granted: Omit<AngleGrant, 'by'>,
  asked: () => Asked | null,
  /** What the person has to do without until there is a new grant. */
  lost = 'a review by angles does not count',
): string | null {
  try {
    const now = asked()
    return now && !lower(granted, now)
      ? null
      : `The minimum or the angles are lower than when the policy was granted, so ${lost} until there is a new grant.`
  } catch (error) {
    // An angle that cannot be read asks nothing, and its message says what to correct.
    if (error instanceof CliError) return error.message
    throw error
  }
}

/** What the angles prove about these files, or why their review does not count for the policy. */
export function angleReview(
  { root, store, run }: Pick<RunContext, 'root' | 'store' | 'run'>,
  { review: granted }: Pick<Policy, 'review'>,
  tree: string,
  env: NodeJS.ProcessEnv,
): { evidence: string; angles: (number | null)[] } | { problem: string } {
  if (!granted) return { problem: 'The policy counts only a review by the person.' }
  const { gate } = run
  if (!gate) return { problem: 'This build started without a minimum for its review.' }
  if (lower(granted, gate))
    return { problem: 'This build started with a lower minimum, or fewer angles, than the policy.' }
  const problem = grantProblem(granted, () => buildGate(root, store, env))
  if (problem) return { problem }
  const last = gate.reviews.at(-1)
  // What the person accepted below the minimum is their decision, and not a review that passed.
  if (!last?.passed && gate.accepted)
    return { problem: 'The person accepted what its review left open, so it did not pass.' }
  if (!last?.passed || standingNow(root, run, tree) !== 'passed')
    return { problem: 'No review by angles reached its minimum on these files.' }
  const angles = last.scores.map(({ score }) => score)
  return {
    angles,
    evidence: `R${scoresText(angles).slice(1)}, minimum ${gate.minimum}. No person read the change.`,
  }
}
