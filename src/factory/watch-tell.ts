// What a watch says to the person after each look: the parked runs, the notices, the pause and the pull
// request that collects the integrated work.

import { policySummary } from '../policy/policy.js'
import { rehearsalNotices } from '../rehearse/record.js'
import { differentNotices } from '../seen/tasks.js'
import { listRuns } from '../state/runs.js'
import { openRuns, pauseLine } from './escalation.js'
import { integrationPullRequest } from './integration.js'
import { parkedRuns } from './notify.js'
import { cause as causeOf } from './pass.js'
import { samePause } from './pause.js'
import { heldNotices } from './rollouts.js'
import {
  authorNotices,
  emptyNotice,
  goalNotices,
  pauseNotices,
  policyNotices,
  reviewNotices,
  tellNotices,
} from './tell.js'
import { busySlugs, log, say, type Watch } from './watch-state.js'

/** Collect integrated work for review once nothing is moving the branch. */
export function publishIntegration(watch: Watch) {
  const { root, store, io, notes, clock } = watch
  const current = policySummary(store, root, clock.now()).policy
  if (current?.until !== 'integrated' || watch.active.size) return
  const count = listRuns(store, { repo: root }).filter(
    (run) => run.integrated?.branch === current.integration,
  ).length
  if (!count || count === watch.integrated) return
  watch.integrated = count
  try {
    watch.pull = integrationPullRequest(root, store, io, current) ?? watch.pull
  } catch (error) {
    notes.push(causeOf(error))
  }
}

/**
 * Tell the person what is new since the last time. A cause that they already heard is not repeated,
 * and a command that fails is tried again.
 */
export async function tell(watch: Watch, retry: boolean, now: number) {
  const { root, store, io, notes, paused, empty, goalStops, waits } = watch
  const { policy } = policySummary(store, root, now)
  const busy = busySlugs(watch)
  const runs = openRuns(store, root).filter(({ slug }) => !busy.has(slug))
  const { escalated, due } = parkedRuns(io, store, root, runs, retry, notes)
  for (const { slug, kind, message, next } of escalated)
    say(watch, `Parked ${slug} (${kind}): ${message} Next: ${next}`)
  // A service can come back in a moment, and then there was nothing to tell.
  const brief = paused?.kind === 'service' && now - Date.parse(paused.since) < watch.every
  await tellNotices(
    { root, store, io },
    {
      ...{ now, retry, notes, parked: due },
      known: {
        policy: [
          ...policyNotices({ root, store }, now),
          ...(policy ? rehearsalNotices({ root, store, env: io.env }, policy) : []),
        ],
        paused: [
          ...(brief ? [] : pauseNotices(paused)),
          ...watch.hostNotices,
          ...heldNotices(listRuns(store, { repo: root })),
          ...authorNotices(waits.left, policy?.id ?? ''),
          ...differentNotices(root, store),
        ],
        review: reviewNotices({ root, store }, waits.merges),
        // Without a look at the queue nobody knows, so what was known stays.
        ...(empty === undefined ? {} : { empty: empty ? [emptyNotice] : [] }),
        ...(goalStops ? { goal: goalNotices(goalStops) } : {}),
      },
    },
  )
}

/** Record and say that intake paused or goes on, once for each change. */
export function tellPause(watch: Watch) {
  const { paused, announcedPause } = watch
  if (paused?.since === announcedPause?.since && samePause(paused, announcedPause)) return
  if (announcedPause) log(watch, { type: 'factory.unpaused', since: announcedPause.since })
  if (paused) {
    log(watch, { type: 'factory.paused', pause: paused })
    say(watch, pauseLine(paused))
  } else
    say(watch, `It takes new work again, after the pause that began at ${announcedPause?.since}.`)
  watch.announcedPause = paused
}
