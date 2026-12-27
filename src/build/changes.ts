// What a build will commit, and what else is on its branch. Both are computed from git on every
// call, so a rebase or a moved default branch never leaves a stale answer (#31).
import { defaultBranch, git } from '../shared/git.js'
import type { RunState } from '../state/run-state.js'
import { packageDependenciesDiffer, worthALook } from './attention.js'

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
  // One Git process prints the three formats, one after another: a line with the status of each
  // file, a line with its counts and the summary for people, whose lines start with a space.
  const output = git(root, ['diff', '--raw', '--numstat', '--stat', '--no-renames', from, to])
  const lines = output.split('\n')
  // Binary files show "-" instead of line counts.
  const count = (value: string) => (value === '-' ? null : Number(value))
  const counts = new Map<string, [number | null, number | null]>()
  for (const line of lines) {
    const [, added, removed, path] = /^(\d+|-)\t(\d+|-)\t(.*)$/.exec(line) ?? []
    if (added && removed && path) counts.set(path, [count(added), count(removed)])
  }
  const files = lines.flatMap((line) => {
    const [, status, path] = /^:.* ([A-Z])\d*\t(.*)$/.exec(line) ?? []
    if (!status || !path) return []
    const [insertions = null, deletions = null] = counts.get(path) ?? []
    return [{ path, status, insertions, deletions }]
  })
  const stat = lines.filter((line) => line.startsWith(' '))
  return { stat: stat.join('\n').trim(), files }
}

/**
 * Where the branch left its base, now; falls back to the base recorded at start. Compared with the
 * default branch, a build that starts from an integration branch would also own what came before it
 * (#606). Once integrated it is part of that branch, so only the recorded start still tells.
 */
function forkPoint(root: string, run: RunState, tip: string): string | null {
  if (run.integrated && run.base) return run.base
  try {
    return git(root, ['merge-base', tip, run.integrationBase ?? defaultBranch(root)])
  } catch {
    return run.base
  }
}

/** The commit that a build is compared with. A merge of its base moves it, so only its own work counts. */
export function buildBase(work: string, run: RunState): string {
  const base = forkPoint(work, run, 'HEAD')
  if (!base) throw new Error(`The build of ${run.slug} has no commit to start from.`)
  return git(work, ['rev-parse', `${base}^{commit}`])
}

/** Commits up to `tip` on the build branch that wl did not make, oldest first. */
export function otherCommits(root: string, run: RunState, tip = 'HEAD'): Commit[] {
  const from = forkPoint(root, run, tip)
  if (!from) return []
  const own = new Set([
    ...run.setupCommits,
    ...run.buildCommits,
    ...(run.commit ? [run.commit] : []),
  ])
  // The first parent only: commits a merge of the base brought in are the base's, not others' (#247).
  return git(root, ['log', '--reverse', '--first-parent', '--format=%H%x09%s', `${from}..${tip}`])
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [sha = '', subject = ''] = line.split('\t')
      return { sha, subject }
    })
    .filter((commit) => !own.has(commit.sha))
}

function fileAt(root: string, revision: string, path: string): string | null {
  try {
    return git(root, ['show', `${revision}:${path}`])
  } catch {
    return null
  }
}

/**
 * What deserves a closer look between two trees or commits (#39). Both may be tree ids, such as
 * the working tree fingerprint, which git show reads like any revision. The caller has already
 * listed the files, for what it prints.
 */
export function attentionBetween(
  root: string,
  { from, to, files }: { from: string; to: string; files: FileChange[] },
  specText: string,
) {
  return worthALook(
    files,
    specText,
    (path) => packageDependenciesDiffer(fileAt(root, from, path), fileAt(root, to, path)),
    (path) => fileAt(root, to, path),
  )
}
