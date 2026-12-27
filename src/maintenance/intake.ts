// What the factory may start from the granted routines in one pass. Each routine is read once a day
// at most, because a pass repeats every few minutes and what it looks for changes slowly.

import type { Policy } from '../policy/policy.js'
import { CliError } from '../shared/errors.js'
import { roomIn, routineUse } from './grant.js'
import {
  type Place,
  type Proposal,
  readRoutine,
  recordOf,
  routineNamed,
  routineStanding,
  settleRequests,
} from './routines.js'
import { outsideGrant } from './start.js'

const DAY = 86_400_000

/** The proposals that can start now. */
export async function maintenanceWork(
  place: Place,
  policy: Policy,
  env: NodeJS.ProcessEnv,
  now: number,
  notes: string[],
): Promise<{ routine: string; item: Proposal }[]> {
  const found: { routine: string; item: Proposal }[] = []
  for (const grant of policy.maintain ?? []) {
    const note = (text: string) => notes.push(`Maintenance ${grant.routine}: ${text}`)
    try {
      found.push(...(await proposalsOf(place, policy, grant, env, now, note)))
    } catch (error) {
      // One routine must not keep the queue and the others from their work.
      note(error instanceof CliError ? error.message : 'It could not be read.')
    }
  }
  return found
}

async function proposalsOf(
  place: Place,
  policy: Policy,
  grant: NonNullable<Policy['maintain']>[number],
  env: NodeJS.ProcessEnv,
  now: number,
  note: (text: string) => void,
) {
  const { routine, command } = grant
  const use = routineUse(place, grant, now)
  if (use.stopped) {
    note(use.stopped)
    return []
  }
  const last = recordOf(place, routine)
  const problem =
    last?.command === command && now - Date.parse(last.readAt) < DAY
      ? last.problem
      : await readRoutine(place, routineNamed(place, routine), env, now)
  if (problem) note(problem)
  const items = recordOf(place, routine)?.items ?? []
  const wanted = routineStanding(place, routine).open.flatMap(({ id }) => {
    const item = items.find((entry) => entry.id === id)
    const reason = item && outsideGrant(item, policy)
    if (reason) note(`${id} was not started. ${reason}`)
    return item && !reason ? [item] : []
  })
  if (!wanted.length) return []
  let room = roomIn(use)
  // A draft that was merged or closed on the host leaves its place, so ask only when that matters.
  if (!room && use.started < use.limit) {
    await settleRequests(place, routine, env)
    room = roomIn(routineUse(place, grant, now))
  }
  return wanted.slice(0, room).map((item) => ({ routine, item }))
}
