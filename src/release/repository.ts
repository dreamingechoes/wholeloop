// What the repository needs after a merge before the next change can start (#99). wl release
// only reports it: switching, pulling and deleting branches stay the person's to do.
import { cleanPrompt } from '../clean/repository.js'
import { shellWord } from '../shared/shell.js'
import { worktreeDiscardNotice } from '../shared/worktree-removal.js'

export interface RepositoryState {
  slug: string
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

/** How to remove what the change left behind, or null when it left nothing. */
export const repositoryClean = (state: RepositoryState) =>
  state.worktree || localBranch(state) === 'merged'
    ? cleanPrompt(state.slug, state.worktreeUncommitted)
    : null

/** The lines wl release prints before its next step, each command on its own line. */
export function repositoryLines(state: RepositoryState, merged: string): string[] {
  const { current, branch, base, behind, remoteBranch, localBeyond } = state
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
      ...(switching ? [`  git switch ${shellWord(base)}`] : []),
      ...(pulling || current === branch ? ['  git pull --ff-only'] : []),
    )
  const clean = repositoryClean(state)
  if (clean)
    lines.push(
      ...worktreeDiscardNotice(state.worktreeUncommitted ?? []),
      'To clean up the local build:',
      `  ${clean}`,
    )
  if (localBeyond?.length)
    lines.push(
      `The merged branch is still here, with ${localBeyond.length === 1 ? '1 commit' : `${localBeyond.length} commits`} the build did not record. Look at them before removing it:`,
      ...localBeyond.map((line) => `  ${line}`),
    )
  if (remoteBranch)
    lines.push(
      'The merged branch is still on origin. To remove it:',
      `  git push origin --delete ${shellWord(branch)}`,
    )
  return lines
}
