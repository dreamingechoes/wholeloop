// The last look before wl does something outside (#705). The host, a hook and a number take their time to
// answer, and the person can take the grant away or stop the factory meanwhile. Every action asks here,
// so that a new one cannot forget a part of it.
import { keptPoints, type LaterPoint } from '../policy/later.js'
import { activePolicy, type Policy } from '../policy/policy.js'
import { readFactory } from '../state/factory.js'

interface Rule {
  /** What the policy of this moment has to give. */
  gives(policy: Policy): unknown
  /** The point that `policy-person` can leave with a person. */
  point?: LaterPoint
  /** Goes on after wl factory stop. */
  finishes?: true
}

const RULES = {
  merge: { gives: ({ merge }) => merge, point: 'merge' },
  revert: { gives: ({ merge }) => merge?.revert, point: 'merge' },
  /** The draft that takes a change back merges nothing, so any policy can open it. */
  'revert draft': { gives: () => true },
  release: { gives: ({ release }) => release, point: 'release' },
  flag: { gives: ({ expose }) => expose, point: 'expose' },
  // Harm does not wait for more than the policy.
  'flag back': { gives: ({ expose }) => expose, finishes: true },
  card: { gives: ({ move }) => move },
  task: { gives: () => true },
  comment: { gives: ({ comment }) => comment },
  'merge comment': { gives: () => true },
  // The work that is open when the factory stops ends on the integration branch, as before.
  integration: { gives: ({ until }) => until === 'integrated', finishes: true },
} satisfies Record<string, Rule>

export type Outside = keyof typeof RULES
export const OUTSIDE = Object.keys(RULES) as Outside[]

export interface Looks {
  root: string
  store: string
  /** A person runs this command by hand, so no factory has to be running. */
  byHand?: true
}

/**
 * Why this cannot be done now, as the start of a sentence, or null when it can. Call it right before the
 * action, after everything that waits for an answer.
 */
export function lastLook(
  { root, store, byHand }: Looks,
  /** The policy that decided it. Without one, any policy in force will do. */
  grant: Pick<Policy, 'id'> | undefined,
  action: Outside,
): string | null {
  const { gives, point, finishes }: Rule = RULES[action]
  let policy: Policy
  try {
    policy = activePolicy(store, root)
  } catch (error) {
    return (error as Error).message.replace(/\.$/, '')
  }
  if (grant && policy.id !== grant.id) return 'The policy changed'
  if (!gives(policy)) return 'The policy no longer covers it'
  if (point && keptPoints(root, store).includes(point))
    return `The settings of this repository leave ${point} with a person`
  if (!finishes && !byHand && readFactory(store, root)?.phase !== 'running')
    return 'The factory was stopped'
  return null
}
