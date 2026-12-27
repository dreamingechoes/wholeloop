// Status and doctor report the worktrees Git still knows about. The run log decides whether
// wholeloop is still using one; loose directories only look like worktrees (#179).
import { existsSync } from 'node:fs'
import { basename, sep } from 'node:path'
import { canClean, cleanPrompt } from '../clean/repository.js'
import { gitWorktrees, uncommittedPaths } from '../shared/git.js'
import { worktreeDiscardNotice, worktreeRemoval } from '../shared/worktree-removal.js'
import type { Phase, RunState } from '../state/run-state.js'
import { shownPath, worktreeFolders } from '../workspace/paths.js'

interface LeftoverWorktree {
  path: string
  command: string
  clean?: string
  uncommitted?: string[]
}

const FINISHED: ReadonlySet<Phase> = new Set(['released', 'learned', 'closed', 'dropped'])

/** The worktrees that no open work uses. It removes none. */
export function leftoverWorktrees(
  root: string,
  runs: readonly RunState[],
  cwd: string,
  /** Reviews with a client at work. Each one reads a checkout with its own name. */
  reviewing: readonly string[] = [],
): LeftoverWorktree[] {
  const folders = worktreeFolders(root).filter((folder) => existsSync(folder))
  if (!folders.length) return []
  const here = runs.filter((run) => run.repo === root)
  const active = here.filter((run) => !FINISHED.has(run.phase)).map((run) => run.preparing ?? run)
  return gitWorktrees(root).flatMap(({ path, branch }) => {
    if (!folders.some((folder) => path.startsWith(folder + sep)) || !existsSync(path)) return []
    const name = shownPath(root, path)
    // A worktree path can be reused. Match the branch as well so an unrelated checkout does not
    // look active just because a run once recorded the same folder.
    if (active.some((run) => run.worktree === name && run.branch === branch)) return []
    if (!branch && here.some((run) => !FINISHED.has(run.phase) && run.planningWorktree === name))
      return []
    if (!branch && reviewing.includes(basename(path))) return []
    const shown = cwd === root ? name : path
    const uncommitted = [...new Set(uncommittedPaths(path))]
    // The command resolves the latest run for its slug. A replaced run cannot own the offer.
    const owner = here.find(
      (run) =>
        run.worktree === name &&
        run.branch === branch &&
        canClean(run) &&
        here.find((other) => other.slug === run.slug) === run,
    )
    return [
      {
        path: shown,
        command: worktreeRemoval(shown, uncommitted),
        ...(owner ? { clean: cleanPrompt(owner.slug, uncommitted) } : {}),
        ...(uncommitted.length ? { uncommitted } : {}),
      },
    ]
  })
}

/** A worktree that no open work uses, with how to remove it and what would be lost. */
export const leftoverLine = ({ path, command, uncommitted }: LeftoverWorktree) =>
  [...worktreeDiscardNotice(uncommitted ?? []), `Leftover worktree ${path}: ${command}`].join('\n')

/**
 * A worktree that no open work uses, for `wl status`. It offers a command only when the work is
 * known to be over.
 */
export function statusLeftoverLine({ path, clean, uncommitted }: LeftoverWorktree, from?: string) {
  const instruction = clean
    ? `${clean}${from ? ` (run from ${from})` : ''}`
    : 'review it before removing it.'
  return [
    ...worktreeDiscardNotice(uncommitted ?? []),
    `Leftover worktree ${path}: ${instruction}`,
  ].join('\n')
}
