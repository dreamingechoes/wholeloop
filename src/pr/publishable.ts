import type { loadRun } from '../build/context.js'
import { leavesSettingsUncommitted, verifyUsedSettings } from '../build/settings-choice.js'
import { CONFIG_PATH } from '../check/config.js'
import { hostFor } from '../hosts/index.js'
import {
  actor,
  authorize,
  checkedDiff,
  policyDecides,
  proof,
  reviewedTree,
} from '../policy/decision.js'
import { ask, HEADLESS } from '../policy/policy.js'
import { hostWait } from '../run/pull-request.js'
import { CliError, EXIT } from '../shared/errors.js'
import { hasOrigin, isClean, revision, uncommittedPaths } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { readRun } from '../state/store.js'

export interface PullOptions {
  ready?: boolean
  update?: boolean
  section?: string
  note?: string
  by?: string
  'no-wait'?: boolean
  json?: boolean
}

type Context = ReturnType<typeof loadRun>

/** Who marks the pull request ready: the policy, or the person that runs this. */
export function readyByPolicy(context: Context, values: PullOptions, io: Io) {
  const { root, run } = context
  const host = hostFor(root, io.env, run.pr?.url)
  const delegated = values.ready
    ? policyDecides(values.by, context, io.env, 'ready')
    : actor(values.by)
  if (delegated && !values.ready) ask('The policy decision applies to --ready.')
  if (io.env[HEADLESS] && values.ready && !delegated)
    ask(`Marking a ${host.change} ready needs a policy decision.`)
  // Without any approval, a person still reviews before anything merges (#55).
  if (
    run.approvals === 'none' &&
    values.ready &&
    !delegated &&
    !(run.review?.tree === run.committedTree && !run.review?.findings.length)
  )
    throw new CliError(
      `This repository's approvals setting is none, so the ${host.change} stays a draft until a person reviews it.`,
      EXIT.refused,
      `ask the person to review the draft ${host.change} and mark it ready themselves.`,
    )
  return delegated
}

/** The build as it was committed, which is the only thing that wl can vouch for. */
export function readBuild(
  { root, run, work }: Context,
  build: { commit: string; branch: string },
  change: string,
) {
  const { branch } = build
  // The build is identified by its tree, not its SHA: rewording the commit message keeps the
  // tree that passed the checks, so it is accepted; changing the content is not (#31).
  const head = revision(root, `refs/heads/${branch}`)
  const committedTree = run.committedTree ?? revision(root, `${build.commit}^{tree}`)
  if (!head || !committedTree || revision(root, `${head}^{tree}`) !== committedTree)
    throw new CliError(
      `${branch} no longer holds the build of ${run.slug} as it was committed, so wl cannot vouch for it.`,
      EXIT.refused,
      `ask the person whether to move ${branch} back to ${build.commit.slice(0, 7)}, or to open the ${change} by hand.`,
    )
  // The build's own checkout: with a worktree, the person's may hold changes of its own (#157).
  verifyUsedSettings(work, run)
  if (
    !isClean(work) &&
    !(
      leavesSettingsUncommitted(run) && uncommittedPaths(work).every((path) => path === CONFIG_PATH)
    )
  )
    throw new CliError(
      'There are uncommitted changes.',
      EXIT.refused,
      'ask the person to commit or stash them, then run wl pr again.',
    )
  if (!hasOrigin(root))
    throw new CliError(
      'This repository has no origin remote to push to.',
      EXIT.refused,
      'ask the person to add an origin remote.',
    )
  return { head, committedTree }
}

/** The policy that allows it, when there is one, and the proof of its decision. */
export function readGrant(context: Context, committedTree: string, delegated: boolean, io: Io) {
  const { store, run } = context
  const grant =
    delegated || io.env[HEADLESS] ? authorize(context, io, delegated ? 'ready' : 'draft') : null
  if (grant) checkedDiff(context, io, grant, committedTree)
  if (delegated && grant?.review && run.review?.tree !== committedTree) {
    const waits = hostWait(run, readRun(store, run.id), Date.now())
    if (waits) ask(waits)
  }
  const policy =
    grant && delegated
      ? proof(grant, 'ready', reviewedTree(context, committedTree, grant, io.env))
      : undefined
  return { grant, policy }
}
