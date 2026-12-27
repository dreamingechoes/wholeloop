// How much of a routine a policy lets the factory start. The recorded runs are counted each time, so
// a restart, a second lane or a new grant cannot start more than the person allowed.
import type { maintenanceUse } from '../contracts/maintenance.js'
import type { Value } from '../contracts/schema.js'
import type { Policy } from '../policy/policy.js'
import type { RunState } from '../state/run-state.js'
import { type Place, routinesOf, runsOf, unfinishedRuns } from './routines.js'

const WEEK = 7 * 86_400_000
type Use = Value<typeof maintenanceUse>

/** How much of a granted routine is used, and what stopped it. */
export function routineUse(
  place: Place,
  { routine, limit, command }: NonNullable<Policy['maintain']>[number],
  now: number,
): Use {
  const waiting = unfinishedRuns(place, routine).length
  const recent = ({ maintenance }: RunState) =>
    Boolean(maintenance?.policy && Date.parse(maintenance.at) > now - WEEK)
  const bound = routinesOf(place).find(({ name }) => name === routine)
  return {
    routine,
    limit,
    started: runsOf(place, routine).filter(recent).length,
    waiting,
    ...(!bound
      ? { stopped: 'It is no longer bound to a command.' }
      : bound.fingerprint !== command
        ? { stopped: 'Its command changed after the grant. Review it and grant a policy again.' }
        : {}),
  }
}

/** How many can start now. What nobody has read yet takes a place, so they do not pile up. */
export const roomIn = ({ limit, started, waiting, stopped }: Use) =>
  stopped ? 0 : Math.max(0, limit - Math.max(started, waiting))

/** How much of the grant of a routine is used, in one line. */
export const useLine = ({ routine, limit, started, waiting, stopped }: Use) =>
  `Maintenance ${routine}: ${started} of ${limit} started in seven days, ${waiting} of ${limit} unfinished or in a draft.${stopped ? ` ${stopped}` : ''}`
