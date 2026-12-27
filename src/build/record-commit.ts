// Records a commit of wl, with what the turn that made it cost, and answers with it.
import { buildCost } from '../cost/report.js'
import { hostFor } from '../hosts/index.js'
import { decisionLine } from '../policy/decision.js'
import { HEADLESS, type PolicyDecision } from '../policy/policy.js'
import { SUMMARY } from '../pr/summary.js'
import { type RepositoryRule, rulesLines, rulesPayload } from '../rules/inventory.js'
import { EXIT } from '../shared/errors.js'
import { treeOf } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { ISOLATED } from '../shared/isolated.js'
import { printJson } from '../shared/output.js'
import type { NewEvent } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent, fullEvent, writeRunFile } from '../state/store.js'
import type { RunContext } from './context.js'
import type { HookName } from './hooks.js'

/** A headless build ends at its commit. Naming the next command there would lead it to a refusal. */
const STEP_DONE = 'The step is done: end the turn here, and the run goes on by itself.'

/**
 * The commit exists already, so this cannot refuse. `recovered` says that Git had made it before
 * `wl` could write it down.
 */
export function recordCommit(
  io: Io,
  { root, store, run }: RunContext,
  sha: string,
  why: string | null,
  json: boolean | undefined,
  recovered: boolean,
  rules: RepositoryRule[],
  hooks: HookName[] = [],
  { summary, ...audit }: { policy?: PolicyDecision; heard?: 'yes'; summary?: string } = {},
  leftOut: string[] = [],
): number {
  const { policy } = audit
  const committed: NewEvent = {
    type: 'build.committed',
    ...audit,
    commit: sha,
    tree: treeOf(root, sha),
    ...(why ? { why } : {}),
    ...(hooks.length ? { hooks } : {}),
    ...(io.env[ISOLATED] ? { environment: io.env[ISOLATED] } : {}),
    ...(run.hostFeedback?.comments.length
      ? { feedback: run.hostFeedback.comments.map(({ id }) => id) }
      : {}),
  }
  const cost = buildCost(store, run, io.env, fullEvent(run.id, root, committed))
  if (summary) writeRunFile(store, run.id, SUMMARY, summary)
  appendEvent(store, run.id, root, { ...committed, ...cost })
  if (json)
    printJson(io, 'wholeloop/build-commit@1', {
      run: run.id,
      slug: run.slug,
      commit: sha,
      recovered,
      hooks,
      ...(leftOut.length ? { leftOut } : {}),
      ...(policy ? { policy } : {}),
      ...rulesPayload(rules),
    })
  else
    io.out(
      [
        `${recovered ? 'Recorded the existing commit' : 'Committed'} ${sha.slice(0, 7)} on ${run.branch}. ${io.env[HEADLESS] ? STEP_DONE : `Open a ${hostFor(root, io.env, run.pr?.url).change} with wl pr ${run.slug}.`}`,
        ...rulesLines(rules),
        ...(leftOut.length
          ? [`Left out of the commit (attribution is drop): ${leftOut.join(' · ')}`]
          : []),
        ...(policy ? [decisionLine(policy)] : []),
        ...(hooks.length
          ? [`The repository's ${hooks.join(' and ')} hook${hooks.length > 1 ? 's' : ''} passed.`]
          : []),
      ].join('\n'),
    )
  return EXIT.ok
}

/** A follow-up that only answered its findings keeps the commit that it had. */
export function reportKept(
  io: Io,
  run: RunState,
  commit: string,
  json: boolean | undefined,
): number {
  if (json)
    printJson(io, 'wholeloop/build-commit@1', {
      run: run.id,
      slug: run.slug,
      commit,
      recovered: true,
      hooks: [],
    })
  else
    io.out(
      `Kept ${commit.slice(0, 7)}: every finding has an answer and nothing changed.${io.env[HEADLESS] ? ` ${STEP_DONE}` : ''}`,
    )
  return EXIT.ok
}
