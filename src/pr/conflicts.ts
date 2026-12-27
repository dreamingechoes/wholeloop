// Which builds in review have a pull request that conflicts with its base (#247), so wl next
// can point to wl build start --update. Only that command asks: it costs one gh call per pull request, and anything gh cannot answer reads as no conflict.
import { hostFor } from '../hosts/index.js'
import type { RunState } from '../state/run-state.js'

/** The runs whose conflict is known. One that the host could not answer for is not there. */
export function conflictingRuns(
  root: string,
  env: NodeJS.ProcessEnv,
  runs: readonly RunState[],
): Set<string> {
  const found = new Set<string>()
  for (const run of runs) {
    if (run.phase !== 'in review' || !run.pr) continue
    try {
      const view = hostFor(run.repo || root, env, run.pr.url).view(run.pr.url, ['mergeable'], 8000)
      // GitHub answers UNKNOWN while it computes; only a known conflict is reported.
      if (view?.mergeable === 'CONFLICTING') found.add(run.id)
    } catch {
      // No gh, no network or no such pull request: nothing to report.
    }
  }
  return found
}
