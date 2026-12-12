// Queries over all runs in the store, used by commands that look a run up by repository and slug.
import { projectRun, type RunState } from './project.js'
import { type InvalidEvent, listRunIds, readRun } from './store.js'

export function listRuns(
  store: string,
  filter: { repo?: string; invalidEvents?: InvalidEvent[] } = {},
): RunState[] {
  const runs: RunState[] = []
  for (const id of listRunIds(store)) {
    const state = projectRun(readRun(store, id, filter.invalidEvents))
    if (state && (!filter.repo || state.repo === filter.repo)) runs.push(state)
  }
  return runs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/** The most recent run for a slug in a repository, or null. */
export function findRun(store: string, repo: string, slug: string): RunState | null {
  return listRuns(store, { repo }).find((run) => run.slug === slug) ?? null
}

/**
 * The most recent base check recorded for a repository, from any run, optionally only for one
 * tree. Reading every run is fine at the scale of one person's work; an index can come later.
 */
export function latestBaseline(
  store: string,
  repo: string,
  tree?: string,
): NonNullable<RunState['baseline']> | null {
  let latest: RunState['baseline'] = null
  for (const run of listRuns(store, { repo }))
    if (run.baseline && (!tree || run.baseline.tree === tree))
      if (!latest || run.baseline.at > latest.at) latest = run.baseline
  return latest
}
