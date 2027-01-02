// What a power cut leaves half written in a checkout of wl and in its branch. Git sees a change that nobody made, or
// a command that nobody runs, so the recovery of a run settles both before it looks at them (#798).
import { existsSync, lstatSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { RunContext } from '../build/context.js'
import { git } from '../shared/git.js'
import type { RunState } from '../state/run-state.js'
import { takeRepositoryTask } from '../state/store.js'
import { checkoutPath } from '../workspace/paths.js'

/** The system can keep the name of a file and even its length, and nothing of what was inside. */
const hasNothing = (file: string) =>
  existsSync(file) && lstatSync(file).isFile() && readFileSync(file).every((byte) => byte === 0)

/**
 * Fill the files of this checkout that have nothing inside and had something in this tree, and name them. Nothing
 * that somebody wrote is lost. It is for the checkouts of wl alone: in the one of a person, an empty file can be
 * what they want.
 */
function fillEmptied(checkout: string, tree: string): string[] {
  const emptied = git(checkout, [
    ...['diff', '--name-only', '--no-renames', '--diff-filter=M', '-z', tree],
  ])
    .split('\0')
    .filter((path) => path && hasNothing(join(checkout, path)))
  if (emptied.length)
    git(checkout, [
      ...['--literal-pathspecs', 'restore', `--source=${tree}`, '--worktree', '--'],
      ...emptied,
    ])
  return emptied
}

/**
 * Remove the locks that an ended push or commit left on the branch of a run, and say how many. Only its controller
 * writes that branch, so whoever calls this holds the run and has ended what it left working.
 */
function freeBranch(root: string, branch: string): number {
  const locks = [`refs/heads/${branch}.lock`, `refs/remotes/origin/${branch}.lock`]
    .map((path) => resolve(root, git(root, ['rev-parse', '--git-path', path])))
    .filter((path) => existsSync(path))
  for (const path of locks) rmSync(path, { force: true })
  return locks.length
}

/** Settle the branch and the checkout of a run that nobody else works on, and say what was done. */
export function settleCut({
  root,
  run,
  work,
}: Pick<RunContext, 'root' | 'run' | 'work'>): string[] {
  if (!run.branch) return []
  const done = freeBranch(root, run.branch)
    ? [`Removed the lock that an ended Git command left on ${run.branch}.`]
    : []
  if (work === root || !existsSync(work)) return done
  const checked = run.phase === 'building' ? run.lastCheck?.tree : undefined
  const count = fillEmptied(work, checked ?? 'HEAD').length
  if (count) done.push(`Brought back ${count === 1 ? 'a file' : `${count} files`} left empty.`)
  return done
}

/**
 * Settle the branch and the checkout of each of these runs, and say what was done in which one. A power cut empties
 * the files of a run that waits too, such as one that is ready to merge. One that another command holds is left alone.
 */
export function settleCuts(store: string, root: string, runs: readonly RunState[]): string[] {
  return runs.flatMap((run) => {
    const release = run.worktree ? takeRepositoryTask(store, root, run.id) : null
    if (!release || !run.worktree) return []
    try {
      const work = checkoutPath(root, run.worktree)
      return settleCut({ root, run, work }).map((line) => `${run.slug}: ${line}`)
    } finally {
      release()
    }
  })
}
