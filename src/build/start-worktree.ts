// Starts a build in a worktree of its own, which leaves the person's checkout as it is.
import { existsSync } from 'node:fs'
import { type Check, CONFIG_PATH } from '../check/config.js'
import { detectOrRefuse } from '../check/report.js'
import { asRefusal, CliError, EXIT } from '../shared/errors.js'
import { baseCommit, branchExists, uncommittedPaths } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { appendEvent } from '../state/store.js'
import { checkoutPath } from '../workspace/paths.js'
import { checkBase } from './baseline.js'
import { checkoutOf, refuseStaleBase } from './branch.js'
import { configOrNull, prepareConfigCommit } from './config-commit.js'
import type { RunContext } from './context.js'
import { clearPreparation } from './preparation.js'
import { copySettings, type SettingsDecision, verifyChosenSettings } from './settings-choice.js'
import { prepareBuildSetup } from './setup.js'
import { commitTree } from './tree.js'
import { openWorktree, type Prepared, prepareWorktreeLinks } from './worktree.js'

/** Where a build goes, and what its start was told to do there. */
export interface BuildPlace {
  branch: string
  base: string
  /** Checks the base again, although it was checked before. */
  recheck: boolean
  selected?: SettingsDecision
}

/**
 * The worktree half of wl build start (#157). The person's checkout is never switched and may hold
 * uncommitted changes; only a pending config, which declares the checks, is brought into the
 * build as a commit of its own. A refused new build removes the worktree and branch it created,
 * so the start can be run again as if it had never happened.
 */
export async function startInWorktree(
  context: RunContext,
  { branch, base, recheck, selected }: BuildPlace,
  io: Io,
): Promise<{
  checks: Check[]
  configCommit: string | null
  baseCheck: Awaited<ReturnType<typeof checkBase>> | null
  prepared: Prepared | null
}> {
  const { root, store, run } = context
  if (!run.branch && branchExists(root, base)) refuseStaleBase(root, base, run.slug, io)
  const fresh = !branchExists(root, branch)
  const existed = existsSync(checkoutPath(root, checkoutOf(root, run)))
  if (fresh && existed)
    throw new CliError(
      'The build worktree path already exists.',
      EXIT.refused,
      `inspect it before running wl build start ${run.slug} again.`,
    )
  const prep = fresh
    ? {
        branch,
        worktree: checkoutOf(root, run),
        base: baseCommit(root, base),
        pid: process.pid,
      }
    : null
  if (prep) appendEvent(store, run.id, root, { type: 'build.preparing', ...prep })
  let work: string
  try {
    work = openWorktree(root, run.slug, branch, prep?.base ?? null, checkoutOf(root, run))
  } catch (error) {
    throw asRefusal(
      error,
      `ask the person to look at the repository's state, then run wl build start ${run.slug} again.`,
    )
  }
  const inside: RunContext = { ...context, work }
  try {
    // A worktree made now, new or again for a follow-up, needs what git does not track (#158).
    const declaresChecks =
      !run.branch && selected?.choice === 'commit' && uncommittedPaths(root).includes(CONFIG_PATH)
    if (selected && (declaresChecks || (selected.choice === 'use' && !existed)))
      copySettings(root, work, selected)
    const configInWorktree = configOrNull(work)
    const links = existed
      ? { linked: [], skipped: [] }
      : prepareWorktreeLinks(root, work, configInWorktree)
    const setup = await prepareBuildSetup(inside, configInWorktree, io.env, !existed)
    const prepared = !existed || setup ? { ...links, setup } : null
    const checks = detectOrRefuse(work).checks
    // A resumed build already checked its base when it started.
    const baseCheck = run.branch ? null : await checkBase(inside, checks, io, recheck)
    if (declaresChecks && selected) verifyChosenSettings(work, selected)
    const config = declaresChecks ? prepareConfigCommit(work, checks, run.slug, io.env) : null
    const configCommit = config ? commitTree(work, config.tree, config.message) : null
    return { checks, configCommit, baseCheck, prepared }
  } catch (error) {
    if (prep) {
      try {
        clearPreparation(context, prep, true)
      } catch (cleanup) {
        const failure = asRefusal(error, `wl build start ${run.slug}`)
        const recovery = asRefusal(cleanup, `wl clean ${run.slug} --discard`)
        throw new CliError(
          `${failure.message}\nCleanup: ${recovery.message}`,
          failure.code,
          recovery.next,
        )
      }
    }
    throw error
  }
}
