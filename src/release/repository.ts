// What the repository needs after a merge before the next change can start (#99). wl release
// only reports it: switching, pulling and deleting branches stay the person's to do.
import { worktreeDiscardNotice, worktreeRemoval } from '../shared/worktree-removal.js'

export interface RepositoryState {
  /** The branch checked out now, or null when HEAD is detached. */
  current: string | null
  /** The build's worktree, relative to the root, while it is still there (#157). */
  worktree: string | null
  worktreeUncommitted?: string[]
  /** The build's branch, which the pull request merged. */
  branch: string
  /** The default branch the next change starts from. */
  base: string
  /** Commits origin's default branch has that the local one lacks, or null when unknown. */
  behind: number | null
  /** Whether the merged branch is still on origin, or null when origin could not be asked. */
  remoteBranch: boolean | null
  /**
   * The commits the local merged branch has beyond the build's last one, or null when the branch
   * is gone (#110). Empty means it holds nothing the pull request did not merge.
   */
  localBeyond: string[] | null
}

/** What the local merged branch holds: only the merge, more than it, or no branch at all. */
export function localBranch(state: RepositoryState): 'merged' | 'ahead' | null {
  if (state.localBeyond === null) return null
  return state.localBeyond.length ? 'ahead' : 'merged'
}

/** The lines wl release prints before its next step, each command on its own line. */
export function repositoryLines(state: RepositoryState, merged: string): string[] {
  const { current, branch, base, behind, remoteBranch, localBeyond, worktree } = state
  const switching = current !== base
  const pulling = (behind ?? 0) > 0
  const lines: string[] = []
  if (current === branch)
    lines.push(`The project is still on ${branch}, merged as ${merged.slice(0, 7)}.`)
  else if (pulling)
    lines.push(
      `${base} is ${behind === 1 ? '1 commit' : `${behind} commits`} behind origin/${base}.`,
    )
  if (current === branch || pulling)
    lines.push(
      `To start the next change from ${base}:`,
      ...(switching ? [`  git switch ${base}`] : []),
      ...(pulling || current === branch ? ['  git pull --ff-only'] : []),
    )
  // Git refuses to delete a branch a worktree holds, so the worktree goes first.
  if (worktree)
    lines.push(
      ...worktreeDiscardNotice(state.worktreeUncommitted ?? []),
      "The build's worktree is still here. Remove it before the branch:",
      `  ${worktreeRemoval(worktree, state.worktreeUncommitted ?? [])}`,
    )
  // A squash merge leaves the build's commits outside the default branch, so git branch -d refuses
  // the branch. -D is offered only when wl can see the branch holds nothing beyond what it recorded.
  if (localBranch(state) === 'merged')
    lines.push(
      'The merged branch is still here. It holds nothing beyond the merge, so it is safe to remove:',
      `  git branch -D ${branch}`,
    )
  else if (localBeyond?.length)
    lines.push(
      `The merged branch is still here, with ${localBeyond.length === 1 ? '1 commit' : `${localBeyond.length} commits`} the build did not record. Look at them before removing it:`,
      ...localBeyond.map((line) => `  ${line}`),
    )
  if (remoteBranch)
    lines.push(
      'The merged branch is still on origin. To remove it:',
      `  git push origin --delete ${branch}`,
    )
  return lines
}
