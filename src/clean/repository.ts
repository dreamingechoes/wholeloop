// Only a registered worktree on the recorded branch belongs to the build. Its path may have
// been reused since the run ended (#207).
import { existsSync } from 'node:fs'
import { commitsBeyond, git, gitWorktrees, uncommittedPaths } from '../shared/git.js'
import { shellWord } from '../shared/shell.js'
import type { RunState } from '../state/run-state.js'
import { checkoutPath, ownsWorktree } from '../workspace/paths.js'

/** Whether a run is over, so that what it left can go. */
export const canClean = (run: RunState) => Boolean(run.merge) || run.phase === 'dropped'

/** The command that cleans a run. It says that something would be lost when that is so. */
export const cleanPrompt = (slug: string, uncommitted: readonly string[] = []) =>
  `wl clean ${shellWord(slug)}${uncommitted.length ? ' --discard' : ''}`

/** The arguments that remove a worktree. Without `discard`, Git refuses to lose changes. */
export const removeWorktreeArgs = (path: string, discard: boolean) => [
  'worktree',
  'remove',
  ...(discard ? ['--force'] : []),
  '--',
  path,
]

/**
 * The arguments that remove a branch, also when Git does not see it as merged, which happens after
 * a squash. The caller knows that it was.
 */
export const deleteBranchArgs = (branch: string) => ['branch', '-D', '--', branch]

/** Whether a process is still there. One of another user counts as there. */
export function preparationRunning(pid: number | undefined): boolean {
  if (!pid || pid < 1) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * The worktree of a build with its uncommitted files, or null when it cannot be sure that it is the
 * one of this build.
 */
export function buildWorktree(root: string, run: Pick<RunState, 'slug' | 'worktree' | 'branch'>) {
  const name = run.worktree
  if (!name || !ownsWorktree(root, run.slug, name) || !run.branch) return null
  const path = checkoutPath(root, name)
  const registered = gitWorktrees(root).find((tree) => tree.path === path)
  if (registered?.branch !== run.branch) return null
  const uncommitted = existsSync(path) ? [...new Set(uncommittedPaths(path))] : []
  return { name, path, uncommitted }
}

/** A squash keeps a new commit on the base, so also exclude the merged pull request's head. */
export function unmergedCommits(
  root: string,
  branch: string,
  merge: NonNullable<RunState['merge']>,
) {
  const commits = [merge.commit, ...(merge.head ? [merge.head] : [])].flatMap((rev) => {
    try {
      return git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${rev}^{commit}`])
    } catch {
      return []
    }
  })
  return commits.length ? commitsBeyond(root, branch, commits) : null
}
