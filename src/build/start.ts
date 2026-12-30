// wl build start: starts the build of an approved spec, or goes on with one that has its branch.
import { worktreesOn } from '../check/chosen.js'
import type { Check } from '../check/config.js'
import { pickGuide } from '../guides/give.js'
import { HEADLESS } from '../policy/policy.js'
import { buildGate } from '../run/clients.js'
import { baseCommit, defaultBranch } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { appendEvent } from '../state/store.js'
import { checkoutOf, newBranch, refuseTakenBranch } from './branch.js'
import { loadRun, type RunContext } from './context.js'
import { clearPreparation } from './preparation.js'
import { startInCheckout } from './start-checkout.js'
import { optionsOf, type StartOptions, startArgs } from './start-options.js'
import { startPoint } from './start-point.js'
import { reportStart } from './start-report.js'
import { startUpdate } from './start-update.js'
import { startInWorktree } from './start-worktree.js'
import { USAGE } from './usage.js'
import type { Prepared } from './worktree.js'

/**
 * `wl build start`. A new build gets its branch, its folder and a base that was checked. One that
 * exists goes on, also after its commit when a review asks for something.
 */
export async function start(args: string[], io: Io): Promise<number> {
  const { values, positionals } = startArgs(args)
  const context = loadRun(io, positionals[0], USAGE)
  const { root, store, run } = context
  const options = optionsOf(context, values, io)
  const { reopening, selected, settings, preferences, limit, rounds } = options
  // Read before anything is created, because an angle that cannot be used has to be corrected first.
  const gate = run.branch || run.gate ? null : buildGate(root, store, io.env, run.flow)
  const extend = () => {
    if (rounds !== null) appendEvent(store, run.id, root, { type: 'review.extended', rounds })
  }
  if (values.update) {
    extend()
    return startUpdate(context, { reopening, limit }, values.json === true, io)
  }
  const recovered = run.preparing ? clearPreparation(context, run.preparing, false) : false
  const branch = run.branch ?? newBranch(root, run, preferences.branch)
  if (!run.branch) refuseTakenBranch(context, branch)
  const named = run.integrationBase ?? defaultBranch(root)
  const base =
    !run.branch && (io.unattended || io.env[HEADLESS]) && worktreesOn(settings)
      ? startPoint(root, store, named)
      : named
  const guide = io.unattended
    ? null
    : pickGuide({ root, store, env: io.env }, 'build', {
        ...(reopening ? {} : { run: run.id }),
        base: run.base ?? baseCommit(root, base),
        given: values.guide,
        inTurn: Boolean(io.env[HEADLESS]),
      })
  const choice = selected?.choice
  // A new build runs in its own worktree unless the repository turned that off; a build already
  // on the person's checkout stays there, and one in a worktree stays in it (#157).
  const apart =
    run.worktree !== null ||
    (!run.branch && (worktreesOn(settings) || choice === 'use' || choice === 'leave'))
  const worktree = apart ? checkoutOf(root, run) : null
  const asked = { branch, base, recheck: values['recheck-base'] === true, selected }
  const record = (started: Made) => {
    recordStart(context, options, { branch, base, worktree, gate, ...started })
    extend()
  }
  const started = apart
    ? await startInWorktree(context, asked, io)
    : await startInCheckout(context, asked, record, io)
  if (apart) record(started)
  return reportStart(io, values.json === true, {
    ...{ context, branch, worktree, guide },
    ...(apart ? { recovered } : {}),
    ...options,
    ...started,
  })
}

interface Made {
  checks: Check[]
  configCommit: string | null
  prepared?: Prepared | null
}

function recordStart(
  { root, store, run }: RunContext,
  { reopening, limit, approvals, verify }: StartOptions,
  made: Made & {
    branch: string
    base: string
    worktree: string | null
    gate: ReturnType<typeof buildGate>
  },
): void {
  const { branch, base, worktree, checks, configCommit, prepared, gate } = made
  if (reopening) {
    appendEvent(store, run.id, root, { type: 'build.reopened', limit })
    return
  }
  const changedLimit = run.limit !== null && limit !== run.limit
  // A spec approved again during the build sets the run back to approved; resuming records the
  // start again, or the run would stay approved and no check could run (#151).
  if (run.branch && !changedLimit && !configCommit && run.phase !== 'approved') return
  appendEvent(store, run.id, root, {
    type: 'build.started',
    branch,
    base: run.base ?? baseCommit(root, base),
    limit,
    approvals,
    verify,
    ...(worktree ? { worktree } : {}),
    ...(prepared?.setup
      ? { setup: { command: prepared.setup.command, seconds: prepared.setup.seconds } }
      : {}),
    ...(configCommit ? { setupCommit: configCommit } : {}),
    checks,
    ...(gate ? { gate } : {}),
  })
}
