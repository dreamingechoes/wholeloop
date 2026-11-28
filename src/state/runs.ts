// Queries over all runs in the store, used by commands that look a run up by repository and slug.
import { projectRun, type RunState } from './project.js'
import { listRunIds, readRun } from './store.js'

export function listRuns(store: string, filter: { repo?: string } = {}): RunState[] {
  const runs: RunState[] = []
  for (const id of listRunIds(store)) {
    const state = projectRun(readRun(store, id))
    if (state && (!filter.repo || state.repo === filter.repo)) runs.push(state)
  }
  return runs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/** The most recent run for a slug in a repository, or null. */
export function findRun(store: string, repo: string, slug: string): RunState | null {
  return listRuns(store, { repo }).find((run) => run.slug === slug) ?? null
}
