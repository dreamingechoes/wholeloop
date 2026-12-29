// Pin the change once, before either kind of reader starts. Never switch the current branch.
import { loadRun, requireApprovedSpec } from '../build/context.js'
import { workingTree } from '../build/tree.js'
import { CliError, EXIT } from '../shared/errors.js'
import { headCommit } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { checkedTree } from '../state/run-state.js'
import { findRun } from '../state/runs.js'
import { readRunFile } from '../state/store.js'
import { intentOf } from './intent.js'
import type { Prepared } from './open-angles.js'
import { pinTree } from './pinned.js'
import { reviewBase } from './round.js'
import { branchTarget, reviewTarget } from './target.js'

/** The change of a build: its commit, or the tree that passed the checks before there is one. */
function buildUnderReview(io: Io, slug: string, usage: string, qa: boolean): Prepared {
  const context = loadRun(io, slug, usage)
  const { root, store, run, work } = context
  if (qa && !run.commit) requireApprovedSpec(context)
  const base = reviewBase(run)
  const spec = readRunFile(store, run.id, 'spec.md')
  if (!base || !spec)
    throw new CliError(`${slug} has no build to review.`, EXIT.refused, `wl build start ${slug}`)
  const open = run.phase === 'building' || run.phase === 'blocked'
  const tree = open ? workingTree(work) : null
  if (tree && (!run.lastCheck?.passed || !checkedTree(run.lastCheck, tree)))
    throw new CliError(
      `The files of ${slug} have not passed the checks as they are now.`,
      EXIT.refused,
      `run wl check --for ${slug}, then review it.`,
    )
  const head = tree ? pinTree(root, tree, headCommit(work)) : run.commit
  if (!head)
    throw new CliError(`${slug} has no build to review.`, EXIT.refused, `wl build start ${slug}`)
  return {
    target: `run:${slug}`,
    url: null,
    head,
    base,
    intent: `Approved spec for ${slug} as intent.`,
    text: spec,
  }
}

/** Resolves a build before a similarly named branch and pins any outside request at the host. */
export function underReview(
  root: string,
  store: string,
  io: Io,
  name: string,
  usage: string,
  qa = false,
): Prepared {
  const run = findRun(store, root, name)
  if (run?.kind === 'change' && run.phase !== 'dropped' && run.base && !run.outside)
    return buildUnderReview(io, name, usage, qa)
  const named = branchTarget(store, root, name)
  const resolved = reviewTarget(root, io.env, named)
  const { intent, text } = intentOf(root, store, io.env, named, resolved)
  const { target, url, head, base } = resolved
  return { target, url, head, base, intent, text }
}
