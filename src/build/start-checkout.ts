// Starts a build in the checkout of the person, for a repository that turned the worktrees off.
import { type Check, CONFIG_PATH } from '../check/config.js'
import { detectOrRefuse } from '../check/report.js'
import { asRefusal, CliError, EXIT } from '../shared/errors.js'
import { branchExists, currentBranch, git, uncommittedPaths } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { checkBase } from './baseline.js'
import { refuseStaleBase } from './branch.js'
import { prepareConfigCommit } from './config-commit.js'
import type { RunContext } from './context.js'
import { verifyChosenSettings } from './settings-choice.js'
import type { BuildPlace } from './start-worktree.js'
import { commitTree } from './tree.js'

/**
 * Every refusal comes before the first change, so one that is refused leaves the branch and the
 * files as they were. Refuses with changes that nobody committed.
 */
export async function startInCheckout(
  context: RunContext,
  { branch, base, recheck, selected }: BuildPlace,
  record: (started: { checks: Check[]; configCommit: string | null }) => void,
  io: Io,
) {
  const { root, run } = context
  const here = currentBranch(root)
  if (here !== branch && here !== base)
    throw new CliError(
      `A build starts from ${base} or resumes on ${branch}, and the current branch is neither.`,
      EXIT.refused,
      `ask the person to switch to ${base}.`,
    )
  // Declaring the checks is setup, not part of the change: when the config is the only pending
  // change, it gets a commit of its own on the build branch instead of riding in the feature.
  const pending = here === branch ? [] : uncommittedPaths(root)
  const declaresChecks =
    selected?.choice === 'commit' && pending.length === 1 && pending[0] === CONFIG_PATH
  if (pending.length && !declaresChecks)
    throw new CliError(
      'There are uncommitted changes.',
      EXIT.refused,
      'ask the person to commit or stash them before the build starts.',
    )
  if (!run.branch && here === base) refuseStaleBase(root, base, run.slug, io)
  const checks = detectOrRefuse(root).checks
  // A resumed build already checked its base when it started.
  const baseCheck = run.branch ? null : await checkBase(context, checks, io, recheck)
  if (declaresChecks && selected) verifyChosenSettings(root, selected)
  const config = declaresChecks ? prepareConfigCommit(root, checks, run.slug, io.env) : null

  // Every refusal is above this line. A refused start leaves the branch and the run's events
  // exactly as they were, so the cause can be fixed and the command run again. Only a commit
  // hook may have changed a file, which it would also have done on a commit made by hand.
  let configCommit: string | null = null
  try {
    const resuming = branchExists(root, branch)
    if (here !== branch)
      git(
        root,
        resuming ? ['switch', '--quiet', branch] : ['switch', '--quiet', '--create', branch],
      )
    configCommit = config ? commitTree(root, config.tree, config.message) : null
    record({ checks, configCommit })
  } catch (error) {
    throw asRefusal(
      error,
      `ask the person to look at the repository's state, then run wl build start ${run.slug} again.`,
    )
  }
  return { checks, configCommit, baseCheck, prepared: null }
}
