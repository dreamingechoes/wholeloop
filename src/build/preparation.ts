// Recover only the artifacts of the recorded start. Git still guards checked-out branches (#215).
import { existsSync } from 'node:fs'
import {
  buildWorktree,
  deleteBranchArgs,
  preparationRunning,
  removeWorktreeArgs,
} from '../clean/repository.js'
import { asRefusal, CliError, EXIT } from '../shared/errors.js'
import { branchExists, commitsBeyond, defaultBranch, git, gitWorktrees } from '../shared/git.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent } from '../state/store.js'
import { checkoutPath, ownsWorktree } from '../workspace/paths.js'
import type { RunContext } from './context.js'

type Preparation = NonNullable<RunState['preparing']>

/**
 * Remove what a start that was interrupted left. Refuses when that branch or that folder has any
 * work, or is not the one of that start. Says whether there was something to remove.
 */
export function clearPreparation(
  { root, store, run }: RunContext,
  prep: Preparation,
  failed: boolean,
): boolean {
  const { branch, worktree, base } = prep
  const retry = `wl build start ${run.slug}`
  const discard = `review the changes, then run wl clean ${run.slug} --discard to remove them.`
  if (!failed && preparationRunning(prep.pid))
    throw new CliError(
      `Setup for ${run.slug} is still running.`,
      EXIT.refused,
      `wait for it to finish before running ${retry} again.`,
    )
  const owned = buildWorktree(root, { slug: run.slug, branch, worktree })
  const local = branchExists(root, branch)
  try {
    if (
      branch === defaultBranch(root) ||
      !ownsWorktree(root, run.slug, worktree) ||
      (!owned && existsSync(checkoutPath(root, worktree))) ||
      gitWorktrees(root).some((tree) => tree.branch === branch && tree.path !== owned?.path)
    )
      throw new CliError(
        'The interrupted start no longer owns its checkout.',
        EXIT.refused,
        'inspect the worktree and branch before trying again.',
      )
    const beyond = local ? commitsBeyond(root, branch, [base]) : []
    if (beyond?.length || (!failed && owned?.uncommitted.length))
      throw new CliError(
        'The interrupted start has commits or uncommitted changes.',
        EXIT.refused,
        discard,
      )
    if (owned) git(root, removeWorktreeArgs(owned.path, failed))
    if (local) git(root, deleteBranchArgs(branch))
  } catch (error) {
    throw asRefusal(error, discard)
  }
  appendEvent(store, run.id, root, { type: 'build.preparation-cleared' })
  return Boolean(owned || local)
}
