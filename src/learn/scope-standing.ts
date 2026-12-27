// A decision closes one scope. This says what it leaves open in the initiative, or that nothing is.
import { scopeRuns } from '../plan/initiative.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'

/** Which scopes of the initiative still wait for a decision. Empty for a change that is in none. */
export function openScopesLine(store: string, root: string, run: RunState): string[] {
  if (!run.scopeOf) return []
  const runs = listRuns(store, { repo: root })
  const initiative = runs.find(({ id }) => id === run.scopeOf?.run)
  if (!initiative) return []
  const open = scopeRuns(initiative, runs)
    .filter((scope) => scope.run?.phase !== 'learned' && scope.run?.phase !== 'dropped')
    .map(({ scope }) => scope.slug)
  return [
    open.length
      ? `Still open in ${initiative.slug}: ${open.join(', ')}.`
      : `Every scope of ${initiative.slug} has its decision. The initiative is done.`,
  ]
}
