// Observe production while the pull request can still be corrected, and keep the result for retries.
import type { RunContext } from '../build/context.js'
import { readConfig } from '../check/config.js'
import { siteOrigin } from '../check/settings/work.js'
import { checkSuccess, hasSuccessCommandAtSite } from '../learn/success.js'
import { bodyHash, parseSpec } from '../plan/spec.js'
import { CliError, EXIT } from '../shared/errors.js'
import { headCommit, treeOf } from '../shared/git.js'
import { appendEvent, readRun, readRunFile } from '../state/store.js'

/**
 * How the outcome reads in production before the change, so that later there is something to
 * compare with. It is asked once for each tree. Refuses when the files are not the ones that were
 * checked.
 */
export async function observeBeforeChange(
  { root, store, run, work }: RunContext,
  tree: string,
  env: NodeJS.ProcessEnv,
  noWait: boolean,
) {
  if (run.merge) return undefined
  const site = siteOrigin(readConfig(root)?.site)
  const spec = readRunFile(store, run.id, 'spec.md') ?? ''
  if (!site || !hasSuccessCommandAtSite(spec, site)) return undefined
  const specHash = bodyHash(parseSpec(spec))
  const previous = readRun(store, run.id).find(
    (event) =>
      event.type === 'success.before-change' &&
      event.tree === tree &&
      event.specHash === specHash &&
      event.site === site,
  )
  if (previous?.type === 'success.before-change') return previous.success
  if (noWait) return undefined

  // Success scripts may live in the build. A clean checkout of some other tree proves nothing.
  if ((run.worktree && root === work) || treeOf(work, headCommit(work)) !== tree)
    throw new CliError(
      'The checked build is not present in the checkout for the Success checks.',
      EXIT.refused,
      `restore the build checkout and run wl pr ${run.slug} again, or pass --no-wait to skip the checks.`,
    )
  const success = await checkSuccess(spec, { cwd: work, env, timeoutMs: 10 * 60 * 1000 }, { site })
  appendEvent(store, run.id, root, { type: 'success.before-change', tree, specHash, site, success })
  return success
}
