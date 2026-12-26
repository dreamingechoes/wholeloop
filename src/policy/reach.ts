// How far a policy goes in this repository (#645). Its settings can leave a point with a person whatever
// the grant says, so what it names and what it decides are not always the same.
import { keptLine, keptPoints } from './later.js'
import { laterPoints, type Policy, policyReach } from './policy.js'

const NEEDS = {
  merge:
    'Requires the checks of the exact commit, a review by angles at its minimum, and what the repository asks for.',
  release: 'Requires a deployment that ended well.',
  expose: 'Requires every number of the step, read by a command, and every guardrail held.',
  learn: 'Requires every measure of the plan, read by a command at its last date.',
}

/** How far a policy goes here, with the points that come after a ready pull request. */
export function reachOf(policy: Policy, root: string, store: string, env: NodeJS.ProcessEnv) {
  const kept = keptPoints(root, store)
  const given = laterPoints(policy)
  const left = { ...policy }
  for (const point of given) if (kept.includes(point)) delete left[point]
  const reach = policyReach(left, root, env)
  return {
    ...reach,
    points: [
      ...reach.points,
      ...given.map((point) => ({
        point,
        delegated: !kept.includes(point),
        detail: kept.includes(point) ? keptLine(point) : NEEDS[point],
      })),
    ],
  }
}
