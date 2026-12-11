// Which builds in review have a pull request that conflicts with its base (#247), so wl status
// and wl next can point to wl build start --update. Only those commands ask: it costs one gh call
// per pull request, and anything gh cannot answer reads as no conflict.
import { gh } from '../shared/gh.js'
import type { RunState } from '../state/project.js'

export function conflictingRuns(
  root: string,
  env: NodeJS.ProcessEnv,
  runs: readonly RunState[],
): Set<string> {
  const found = new Set<string>()
  for (const run of runs) {
    if (run.phase !== 'in review' || !run.pr) continue
    try {
      const view = JSON.parse(
        gh(root, env, ['pr', 'view', run.pr.url, '--json', 'mergeable'], 8000),
      )
      // GitHub answers UNKNOWN while it computes; only a known conflict is reported.
      if (view?.mergeable === 'CONFLICTING') found.add(run.id)
    } catch {
      // No gh, no network or no such pull request: nothing to report.
    }
  }
  return found
}
