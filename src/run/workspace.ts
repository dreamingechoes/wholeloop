// A queued plan reads code on a detached worktree. Only an approved plan opens its build branch.
import { existsSync } from 'node:fs'
import type { RunContext } from '../build/context.js'
import { startPoint } from '../build/start-point.js'
import { openWorktree } from '../build/worktree.js'
import { ask } from '../policy/policy.js'
import { asRefusal } from '../shared/errors.js'
import { defaultBranch, git } from '../shared/git.js'
import { appendEvent } from '../state/store.js'
import { checkoutPath, worktreePath } from '../workspace/paths.js'

/**
 * The folder where a queued plan reads the code. It has no branch, and the one that exists is used
 * again.
 */
export function openPlanWorktree(context: RunContext): string {
  const { root, store, run } = context
  const path = run.planningWorktree ?? worktreePath(root, run.slug, `${run.slug}-plan`)
  const directory = checkoutPath(root, path)
  if (run.planningWorktree && existsSync(directory)) return directory
  if (existsSync(directory)) return ask(`Inspect the existing planning worktree for ${run.slug}.`)
  try {
    const base = startPoint(root, store, run.integrationBase ?? defaultBranch(root))
    openWorktree(root, run.slug, null, base, path)
  } catch (error) {
    throw asRefusal(error, `inspect the worktree for ${run.slug} before continuing.`)
  }
  appendEvent(store, run.id, root, { type: 'factory.worktree', path })
  return directory
}

/** Remove it before the build. Refuses when somebody left changes there. */
export function removePlanWorktree({ root, run }: RunContext) {
  const path = run.planningWorktree && checkoutPath(root, run.planningWorktree)
  if (!path || !existsSync(path)) return
  try {
    git(root, ['worktree', 'remove', path])
  } catch (error) {
    throw asRefusal(error, `inspect ${run.planningWorktree} before building ${run.slug}.`)
  }
}
