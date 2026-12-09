// Status and doctor report the worktrees Git still knows about. The run log decides whether
// wholeloop is still using one; loose directories only look like worktrees (#179).
import { existsSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { WORKTREES_DIR } from '../build/worktree.js'
import { gitWorktrees } from '../shared/git.js'
import { shellWord } from '../shared/shell.js'
import type { Phase, RunState } from './project.js'

interface LeftoverWorktree {
  path: string
  command: string
}

const FINISHED: ReadonlySet<Phase> = new Set(['released', 'learned', 'closed', 'dropped'])

export function leftoverWorktrees(
  root: string,
  runs: readonly RunState[],
  cwd: string,
): LeftoverWorktree[] {
  if (!existsSync(join(root, WORKTREES_DIR))) return []
  const active = runs.filter((run) => run.repo === root && run.worktree && !FINISHED.has(run.phase))
  return gitWorktrees(root).flatMap(({ path, branch }) => {
    const name = relative(root, path)
    if (!name.startsWith(`${WORKTREES_DIR}${sep}`) || !existsSync(path)) return []
    // A worktree path can be reused. Match the branch as well so an unrelated checkout does not
    // look active just because a run once recorded the same folder.
    if (active.some((run) => run.worktree === name && run.branch === branch)) return []
    const shown = cwd === root ? name : path
    return [{ path: shown, command: `git worktree remove ${shellWord(shown)}` }]
  })
}

export const leftoverLine = ({ path, command }: LeftoverWorktree) =>
  `Leftover worktree ${path}: ${command}`
