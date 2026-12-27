// The branch and the checkout that a new build gets, and why it is refused one.
import { CONFIG_PATH } from '../check/config.js'
import { branchName, DEFAULT_BRANCH_PATTERN } from '../plan/naming.js'
import { CliError, EXIT } from '../shared/errors.js'
import {
  branchExists,
  commitsBehind,
  fetchBranch,
  remoteBranchExists,
  validBranchName,
} from '../shared/git.js'
import type { Io } from '../shared/io.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { worktreePath } from '../workspace/paths.js'
import type { RunContext } from './context.js'

/** Where a build keeps its checkout: where it started, or where a new one belongs. */
export const checkoutOf = (root: string, run: RunState) =>
  run.worktree ?? worktreePath(root, run.slug)

/** The branch for a new build, from the project's pattern; refuses a name git would reject. */
export function newBranch(
  root: string,
  run: RunState,
  rule: { value: string; file: string } | undefined,
): string {
  const pattern = rule?.value ?? DEFAULT_BRANCH_PATTERN
  const name = branchName(pattern, { slug: run.slug, type: run.workType, issue: run.issue })
  const valid = validBranchName(root, name)
  if (!valid)
    throw new CliError(
      `The branch pattern "${pattern}" gives "${name}", which is not a valid branch name.`,
      EXIT.refused,
      `ask the person to fix "branch" in ${rule?.file ?? CONFIG_PATH}.`,
    )
  return valid
}

/**
 * A new build only ever creates its branch. One that already exists, here or on origin, was left
 * by other work, such as an earlier run of the same spec, and is never adopted (#68).
 */
export function refuseTakenBranch({ root, store, run }: RunContext, branch: string): void {
  const local = branchExists(root, branch)
  if (!local && !remoteBranchExists(root, branch)) return
  const owner = listRuns(store, { repo: root }).find(
    (other) => other.id !== run.id && other.branch === branch,
  )
  const where = local ? '' : ' on origin'
  throw new CliError(
    `The branch ${branch} already exists${where}${owner ? `, from the earlier run ${owner.id}` : ''}, and this build did not create it.`,
    EXIT.refused,
    `ask the person to remove ${branch}${where} or keep it under another name, or to choose another branch pattern with wl config set branch "<pattern>", then run wl build start ${run.slug} again.`,
  )
}

/**
 * A base behind origin would build on code that is already out of date: the pull request would
 * conflict with, or quietly undo, work merged since (#99). Without a network the local base is
 * all there is, so a failed fetch is reported and the build goes on.
 */
export function refuseStaleBase(root: string, base: string, slug: string, io: Io): void {
  const fetched = fetchBranch(root, base)
  if (!fetched.ok && !fetched.missing)
    io.err(
      `Could not reach origin to compare ${base} (${fetched.detail}); building on the local ${base}.`,
    )
  const behind = commitsBehind(root, base)
  if (behind)
    throw new CliError(
      `${base} is ${behind === 1 ? '1 commit' : `${behind} commits`} behind origin/${base}.`,
      EXIT.refused,
      `ask the person to run git pull --ff-only on ${base}, then wl build start ${slug}.`,
    )
}
