// Start the plan of one proposal, for the person or for the factory. Everything after it is the
// usual loop: the proposal takes the place that a tracker item has.
import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { isWorkType, taskSlug } from '../plan/naming.js'
import { startPlan } from '../plan/start.js'
import type { Policy } from '../policy/policy.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { findRun } from '../state/runs.js'
import { specPath } from '../workspace/paths.js'
import { roomIn, routineUse } from './grant.js'
import { hasCriteria, writtenType } from './items.js'
import { openProposal, type Place, type Proposal, withProposals } from './routines.js'

/** How the run names its proposal where a tracker item has its own id. */
export const trackerId = (routine: string, id: string) => `${routine}/${id}`

/** Why a policy cannot take a proposal, whatever room there is. */
export function outsideGrant({ body }: Pick<Proposal, 'body'>, policy: Policy): string | null {
  const type = writtenType(body)
  if (!type || !isWorkType(type)) return 'It needs a Type line, such as Type: chore.'
  if (!policy.kinds.includes(type)) return `The policy does not cover ${type} work.`
  return hasCriteria(body) ? null : 'It needs written acceptance criteria.'
}

/**
 * Plan the proposal and return the name of its run. With a policy, it counts again how many that
 * one allows.
 */
export function startProposal(
  place: Place,
  { routine, id }: { routine: string; id: string },
  io: Io,
  { policy, json, now = Date.now() }: { policy?: Policy; json?: boolean; now?: number } = {},
): Promise<string> {
  const { root, store } = place
  const refuse = (message: string, next: string): never => {
    throw new CliError(message, EXIT.refused, next)
  }
  return withProposals(place, async () => {
    const item = openProposal(place, routine, id)
    const { title, body, url } = item
    if (policy) {
      const grant = policy.maintain?.find((entry) => entry.routine === routine)
      const reason = !grant
        ? `The policy does not cover the routine ${routine}.`
        : roomIn(routineUse(place, grant, now)) < 1
          ? `The policy leaves no room for more of the routine ${routine}.`
          : outsideGrant(item, policy)
      if (reason) return refuse(reason, 'look at the grant with wl policy show.')
    }
    const type = writtenType(body)
    if (!type || !isWorkType(type))
      return refuse(
        `${id} has no Type line that wl knows, such as Type: chore.`,
        `add it to what the routine ${routine} prints.`,
      )
    const slug = taskSlug(
      title,
      trackerId(routine, id),
      (name) => Boolean(findRun(store, root, name)) || existsSync(dirname(specPath(root, name))),
    )
    await startPlan(['--type', type, ...(json ? ['--json'] : []), '--', slug, title], io, {
      // The contract of a tracker item always has a link, so one that is missing is empty.
      tracker: { id: trackerId(routine, id), title, body, url: url ?? '' },
      maintenance: { routine, item: id, ...(policy ? { policy: policy.id } : {}) },
    })
    return slug
  })
}
