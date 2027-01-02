// The commit that a review from several angles reads, and a checkout of it that nobody else uses. The
// person can go on working, and a change in that checkout can only come from a reviewer.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { openWorktree } from '../build/worktree.js'
import { git, kept } from '../shared/git.js'
import { program } from '../shared/program.js'
import type { ReviewSession } from '../state/reviews.js'
import { checkoutPath, WORK_DIR, worktreePath } from '../workspace/paths.js'
import type { AngleReview } from './score.js'

/** What every reviewer finds in its folder. The prompts name these files. */
export const PREPARED = ['description.md', 'change.diff', 'commits.txt'] as const
/** What is different since the last round, in a review that had one. */
const SINCE = 'since.diff'
/** An angle that waited has a file of its own, since more than one round changed what it reads. */
export const sinceFile = ({ angle, waits }: Pick<AngleReview, 'angle' | 'waits'>) =>
  waits ? `since-${angle}.diff` : SINCE
/** What the review of a plan reads: what was asked, and the text itself (#527). */
export const PLANNED = ['asked.md', 'spec.md'] as const

/**
 * A commit with exactly the checked tree, for a build that nobody committed yet. No branch points to
 * it. Its author and dates are fixed, so the same tree is the same commit and a review can go on.
 */
export function pinTree(root: string, tree: string, parent: string): string {
  const who = { NAME: 'wholeloop', EMAIL: 'review@wholeloop.invalid', DATE: '@0 +0000' }
  const env = { ...process.env }
  for (const role of ['AUTHOR', 'COMMITTER'])
    for (const [name, value] of Object.entries(who)) env[`GIT_${role}_${name}`] = value
  return execFileSync(
    program('git'),
    kept('commit-tree', tree, '-p', parent, '-m', 'The checked tree of a build, for its review'),
    { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim()
}

const checkoutOf = (root: string, id: string) => checkoutPath(root, worktreePath(root, id))

/**
 * Remove the checkout of a review. What a reviewer left in it goes too, and nothing of the person
 * is there.
 */
export function closeCheckout(root: string, id: string): void {
  const dir = checkoutOf(root, id)
  if (!existsSync(dir)) return
  try {
    git(root, ['worktree', 'remove', '--force', dir])
  } catch {
    // A folder that Git no longer knows is still only a copy.
    rmSync(dir, { recursive: true, force: true })
    git(root, ['worktree', 'prune'])
  }
}

/** Opens the checkout with only the prepared files of this review next to the source. */
export function openCheckout(
  root: string,
  record: Pick<ReviewSession, 'id' | 'head' | 'folder' | 'plan'>,
) {
  closeCheckout(root, record.id)
  const dir = openWorktree(root, record.id, null, record.head)
  // The link would lead to every other piece of work, and outside the folder that a client may read.
  const work = join(dir, WORK_DIR)
  rmSync(work)
  const folder = join(work, basename(record.folder))
  mkdirSync(folder, { recursive: true })
  const since = readdirSync(record.folder).filter((name) => /^since(-.+)?\.diff$/.test(name))
  for (const name of [...(record.plan ? PLANNED : PREPARED), ...since])
    copyFileSync(join(record.folder, name), join(folder, name))
  return { dir, folder: join(WORK_DIR, basename(record.folder)) }
}
