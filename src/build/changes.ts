// What a build will commit, and what else is on its branch. Both are computed from git on every
// call, so a rebase or a moved default branch never leaves a stale answer (#31).
import { defaultBranch, git } from '../shared/git.js'
import type { RunState } from '../state/project.js'

export interface FileChange {
  path: string
  status: string
  insertions: number | null
  deletions: number | null
}

export interface Commit {
  sha: string
  subject: string
}

/**
 * The difference between two trees or commits. From HEAD to the working tree fingerprint it is
 * exactly what committing that tree adds, new untracked files included, unlike `git diff`.
 */
export function treeChanges(
  root: string,
  from: string,
  to: string,
): { stat: string; files: FileChange[] } {
  const range = ['--no-renames', from, to]
  // Binary files show "-" instead of line counts.
  const count = (value: string) => (value === '-' ? null : Number(value))
  const counts = new Map<string, [number | null, number | null]>()
  const numstat = git(root, ['diff', '--numstat', ...range])
  for (const line of numstat.split('\n').filter(Boolean)) {
    const [added = '-', removed = '-', path = ''] = line.split('\t')
    counts.set(path, [count(added), count(removed)])
  }
  const files = git(root, ['diff', '--name-status', ...range])
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [status = '', path = ''] = line.split('\t')
      const [insertions = null, deletions = null] = counts.get(path) ?? []
      return { path, status, insertions, deletions }
    })
  return { stat: git(root, ['diff', '--stat', ...range]), files }
}

/** Where the branch left the default branch, now; falls back to the base recorded at start. */
function forkPoint(root: string, run: RunState, tip: string): string | null {
  try {
    return git(root, ['merge-base', tip, defaultBranch(root)])
  } catch {
    return run.base
  }
}

/** Commits up to `tip` on the build branch that wl did not make, oldest first. */
export function otherCommits(root: string, run: RunState, tip = 'HEAD'): Commit[] {
  const from = forkPoint(root, run, tip)
  if (!from) return []
  const own = new Set([...run.setupCommits, ...(run.commit ? [run.commit] : [])])
  return git(root, ['log', '--reverse', '--format=%H%x09%s', `${from}..${tip}`])
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [sha = '', subject = ''] = line.split('\t')
      return { sha, subject }
    })
    .filter((commit) => !own.has(commit.sha))
}
