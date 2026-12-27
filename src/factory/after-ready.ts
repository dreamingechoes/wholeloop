// What a policy does with a change after its pull request is ready, in the order that lets harm stop the
// rest: first what users already see, then what merges, and last what is
// released and what its numbers said (#647, #648).
import type { Policy } from '../policy/policy.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { brokenPause, lookAtMerges, mergedLine } from './after-merge.js'
import { learnPass } from './learn-pass.js'
import type { Factory } from './pass.js'
import type { Pulls } from './pulls.js'
import { followRollouts, rolloutPause } from './rollouts.js'
import { releasePass } from './settle-release.js'
import type { Notice } from './tell.js'

type Place = Pick<Factory, 'root' | 'store' | 'io' | 'usage' | 'notes'>

/** Why the factory takes nothing new: the main branch is broken, or a rollout did harm. */
export const harmPause = (runs: readonly RunState[], store: string, root: string) =>
  brokenPause(runs) ?? rolloutPause(runs, store, root)

interface AfterReady {
  due: RunState[]
  parked: RunState[]
  /** What was done, for whoever is watching. */
  said: string[]
  /** What waits on the code host. Without an answer of the host nobody knows. */
  notices?: Notice[]
  harm?: ReturnType<typeof harmPause>
}

/**
 * Go once through everything that the policy decides after a pull request is ready. Harm in a
 * rollout stops the merges, and a host that does not answer stops all but the rollouts.
 */
export async function lookAfterReady(
  place: Place,
  grant: Policy,
  /** Nothing when the code host did not answer. A rollout goes on without it. */
  pulls: Pulls | undefined,
  given: { busy?: ReadonlySet<string>; spent: boolean; now: number },
): Promise<AfterReady> {
  const { root, store } = place
  const said = await followRollouts(place, grant, given.now)
  const harm = () => harmPause(listRuns(store, { repo: root }), store, root)
  if (!pulls || pulls.silent) return { due: [], parked: [], said, harm: harm() }
  const merges = await lookAtMerges(place, grant, pulls, { ...given, held: Boolean(harm()) })
  if (merges.merged) said.push(mergedLine(merges.merged))
  const releases = await releasePass(place, grant, given.now)
  said.push(...releases.released.map((slug) => `Released ${slug}, by the policy.`))
  const learned = await learnPass(place, grant, given.now)
  said.push(...learned.said)
  return {
    ...{ due: merges.due, parked: merges.parked, said },
    notices: [...merges.notices, ...releases.notices, ...learned.notices],
    harm: harm(),
  }
}
