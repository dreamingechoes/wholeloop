// Finds other builds carrying the same settings commit (#259). Kept apart from the commit message,
// which is pure: this reads git objects.
import { CONFIG_PATH } from '../check/config.js'
import { git } from '../shared/git.js'
import type { RunState } from '../state/run-state.js'

/**
 * Other builds in progress whose own settings commit holds the same configuration as `commit`
 * (#259). Slices started from one uncommitted change each commit it, so each pull request shows it
 * until one merges; the person is told rather than left to wonder.
 */
export function sharedSettings(
  root: string,
  run: RunState,
  commit: string,
  runs: readonly RunState[],
): { slug: string; branch: string }[] {
  const blob = (sha: string) => {
    try {
      return git(root, ['rev-parse', `${sha}:${CONFIG_PATH}`])
    } catch {
      return null
    }
  }
  const mine = blob(commit)
  if (!mine) return []
  return runs.flatMap((other) =>
    other.id !== run.id &&
    other.slug !== run.slug &&
    other.branch &&
    !other.merge &&
    other.phase !== 'dropped' &&
    other.setupCommits.some((sha) => blob(sha) === mine)
      ? [{ slug: other.slug, branch: other.branch }]
      : [],
  )
}
