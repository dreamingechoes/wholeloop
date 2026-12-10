// Only a registered worktree on the recorded branch belongs to the build. Its path may have
// been reused since the run ended (#207).
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { worktreePath } from '../build/worktree.js'
import { commitsBeyond, git, gitWorktrees, uncommittedPaths } from '../shared/git.js'
import { shellWord } from '../shared/shell.js'
import type { RunState } from '../state/project.js'

export const canClean = (run: RunState) => Boolean(run.merge) || run.phase === 'dropped'

export const cleanPrompt = (slug: string, uncommitted: readonly string[] = []) =>
  `wl clean ${shellWord(slug)}${uncommitted.length ? ' --discard' : ''}`

export const removeWorktreeArgs = (path: string, discard: boolean) => [
  'worktree',
  'remove',
  ...(discard ? ['--force'] : []),
  '--',
  path,
]
export const deleteBranchArgs = (branch: string) => ['branch', '-D', '--', branch]

export function preparationRunning(pid: number | undefined): boolean {
  if (!pid || pid < 1) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function buildWorktree(root: string, run: Pick<RunState, 'slug' | 'worktree' | 'branch'>) {
  const name = run.worktree
  if (!name || name !== worktreePath(run.slug) || !run.branch) return null
  const path = join(root, name)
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
