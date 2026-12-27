// Opens or updates the pull request of a build, for a person and for a run that goes on after a stop.

import { skillInvoker } from '../agent/skill.js'
import { loadRun } from '../build/context.js'
import { hostFor } from '../hosts/index.js'
import { activePolicy, ask } from '../policy/policy.js'
import { launchForPr } from '../release/launch.js'
import { rulesFor } from '../rules/inventory.js'
import { changedRulePaths } from '../rules/matching.js'
import { parse } from '../shared/args.js'
import { asRefusal, CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { appendEvent, readRunFile } from '../state/store.js'
import { publishBranch, startBranch } from './branch.js'
import {
  chosenTemplate,
  observe,
  type Publication,
  readBodyNote,
  reviewersFor,
} from './publication.js'
import { createPull, updatePull } from './publish.js'
import { readBuild, readGrant, readyByPolicy } from './publishable.js'
import { pushBranch } from './push.js'
import { reportCreated, reportOpen } from './report.js'
import { printPrStatus } from './status.js'

export const USAGE =
  'wl pr <slug> [--ready [--by policy] | --update [--section "<name>" --note "<text>"]] [--no-wait] [--json]'

export const STATUS = 'wl pr <slug> --status [--json]'

async function openPullRequest(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    {
      ready: { type: 'boolean' },
      status: { type: 'boolean' },
      update: { type: 'boolean' },
      section: { type: 'string' },
      note: { type: 'string' },
      by: { type: 'string' },
      'no-wait': { type: 'boolean' },
      json: { type: 'boolean' },
    },
    USAGE,
    true,
  )
  if (values.update && (values.ready || values.by))
    throw usageError('Update the body and mark it ready in separate commands.', USAGE)
  if (
    (values.section !== undefined || values.note !== undefined) &&
    (!values.update || !values.section?.trim() || !values.note?.trim())
  )
    throw usageError('Give --update, --section and --note together.', USAGE)
  const context = loadRun(io, positionals[0], USAGE, { allowOutside: true })
  const { root, store, run, work } = context
  const host = hostFor(root, io.env, run.pr?.url)
  if (values.status) {
    if (
      values.ready ||
      values.update ||
      values.by ||
      values.section ||
      values.note ||
      values['no-wait']
    )
      throw usageError('Use --status on its own.', STATUS)
    printPrStatus(context, io, values.json)
    return EXIT.ok
  }
  if (run.outside) {
    if (values.section || values.by)
      throw usageError('This description is edited on the code host, by a person.', USAGE)
    return publishBranch(context, io, { ready: values.ready, json: values.json })
  }
  if (!run.commit || !run.branch)
    throw new CliError(
      `${run.slug} has no committed build.`,
      EXIT.refused,
      `ask the person to finish the build with ${skillInvoker(io.env, root)('wl-build', run.slug).command}.`,
    )
  const delegated = Boolean(readyByPolicy(context, values, io))
  // Read from the run's events, never recomputed, so a changed branch pattern cannot break it.
  const { branch, commit } = run
  const { head, committedTree } = readBuild(context, { branch, commit }, host.change)
  const { grant, policy } = readGrant(context, committedTree, delegated, io)
  const assertGrant = () => {
    if (grant && activePolicy(store, root).id !== grant.id)
      ask('The policy changed before publication.')
  }
  const withDecision = policy
    ? {
        ...run,
        policyDecisions: [
          ...(run.policyDecisions ?? []),
          { ...policy, at: new Date().toISOString() },
        ],
      }
    : run
  const launch = launchForPr(context)
  const rules = rulesFor(
    work,
    io.env,
    'pr',
    readRunFile(store, run.id, 'spec.md') ?? run.slug,
    changedRulePaths(work, run.base, head),
  )
  const { template, templateProblem, ownTemplate } = chosenTemplate(context, io)
  const { ownersFile, reviewers } = reviewersFor(context, rules, head)
  const publication: Publication = {
    ...{ io, context, values, host, branch, head, committedTree, policy, withDecision, launch },
    ...{ template, ownTemplate, templateProblem, rules, reviewers, ownersFile, assertGrant },
  }
  host.requireAuth()

  const existing = host.listOpen(branch)
  const open = existing[0]
  if (values.update && !open)
    throw new CliError(
      `There is no open ${host.change} to update.`,
      EXIT.refused,
      `run wl pr ${run.slug} to open it.`,
    )
  const bodyNote = readBodyNote(publication)
  if (head !== run.commit)
    appendEvent(store, run.id, root, {
      type: 'build.committed',
      commit: head,
      tree: committedTree,
      reworded: true,
    })
  // A follow-up commit goes to the same pull request (#76). A rejected push does not run checks.
  const followUp = Boolean(open && run.phase === 'committed' && run.pr !== null)
  assertGrant()
  if (!open || followUp) pushBranch(root, branch)
  const observed = await observe(publication)
  if (open) {
    const done = updatePull(publication, open, observed, { followUp, bodyNote })
    reportOpen(publication, open, observed, { followUp, ...done })
  } else reportCreated(publication, createPull(publication, observed), observed)
  return EXIT.ok
}

/** What wl pr does, also when a run goes on after a stop. */
export async function pullRequest(args: string[], io: Io): Promise<number> {
  try {
    return await (args[0] === 'start' ? startBranch(args.slice(1), io) : openPullRequest(args, io))
  } catch (error) {
    // A git or gh failure wl did not foresee still ends with what to do (#68).
    throw asRefusal(
      error,
      `ask the person to look at the repository's state, then run wl pr ${args[0] ?? '<slug>'} again.`,
    )
  }
}
