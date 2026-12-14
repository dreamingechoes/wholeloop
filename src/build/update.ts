// wl build start --update (#247): bring the base branch into a build whose pull request fell
// behind it, such as a slice built alongside one that merged first. The merge is left in progress,
// conflicts or not, so the merged tree is checked like any other before wl build commit records
// it. Rebasing was rejected: it rewrites a pushed branch, and wl pr never force-pushes.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CliError, EXIT } from '../cli/errors.js'
import { currentBranch, defaultBranch, fetchBranch, git } from '../shared/git.js'
import type { RunState } from '../state/project.js'
import { workingTree } from './tree.js'

export interface Update {
  target: string
  base: string
  conflicts: string[]
  upToDate: boolean
}

/** Whether a merge is in progress in the work folder. */
export function merging(work: string): boolean {
  try {
    git(work, ['rev-parse', '--quiet', '--verify', 'MERGE_HEAD'])
    return true
  } catch {
    return false
  }
}

/** Merges the base into the build's work folder, leaving the merge uncommitted. */
export function mergeBase(root: string, work: string, run: RunState): Update {
  const branch = run.branch ?? ''
  if (!existsSync(work) || currentBranch(work) !== branch)
    throw new CliError(
      `${run.slug} is built on ${branch}, which is not checked out where it is built.`,
      EXIT.refused,
      `ask the person to switch to ${branch}, then run wl build start ${run.slug} --update again.`,
    )
  if (merging(work))
    throw new CliError(
      `A merge into ${branch} is already in progress.`,
      EXIT.refused,
      `resolve it with your editing tool, run wl check --for ${run.slug}, then wl build commit ${run.slug}.`,
    )
  if (workingTree(work) !== git(work, ['rev-parse', 'HEAD^{tree}']))
    throw new CliError(
      `${run.slug} has changes that are not committed.`,
      EXIT.refused,
      `check and commit them with wl check --for ${run.slug} and wl build commit ${run.slug}, then update.`,
    )
  const name = run.integrationBase ?? defaultBranch(root)
  // Origin's copy is what the pull request is compared with; without a network, the local one.
  const fetched = fetchBranch(root, name)
  let target = name
  if (fetched.ok) target = `origin/${name}`
  const base = git(root, ['rev-parse', target])
  try {
    git(work, ['merge-base', '--is-ancestor', base, 'HEAD'])
    return { target, base, conflicts: [], upToDate: true }
  } catch {
    // Not contained yet: merge it.
  }
  try {
    execFileSync('git', ['merge', '--no-ff', '--no-commit', '--quiet', base], {
      cwd: work,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (error) {
    if (!merging(work)) {
      const detail = String((error as { stderr?: unknown }).stderr ?? '').trim()
      throw new CliError(
        `Could not merge ${target} into ${branch}: ${detail.split('\n').at(-1) || 'git merge failed'}`,
        EXIT.refused,
        `ask the person to look at the repository's state, then run wl build start ${run.slug} --update again.`,
      )
    }
  }
  const conflicts = git(work, ['diff', '--name-only', '--diff-filter=U'])
    .split('\n')
    .filter(Boolean)
  return { target, base, conflicts, upToDate: false }
}

/**
 * The conflicting files that still hold a marker line. The session resolves them with its editing
 * tool and never stages them, so git's own index still lists them as unmerged and cannot tell.
 */
export function unresolved(work: string, conflicts: readonly string[]): string[] {
  return conflicts.filter((file) => {
    const path = join(work, file)
    if (!existsSync(path)) return false
    return /^(<{7}|>{7})( |$)/m.test(readFileSync(path, 'utf8'))
  })
}

/** The refusal while markers remain, the same from wl check --for and wl build commit. */
export function refuseUnresolved(work: string, run: RunState): void {
  const left = unresolved(work, run.merging?.conflicts ?? [])
  if (left.length)
    throw new CliError(
      `Conflict markers remain in ${left.join(', ')}.`,
      EXIT.refused,
      `resolve them with your editing tool, then run wl check --for ${run.slug}.`,
    )
}
