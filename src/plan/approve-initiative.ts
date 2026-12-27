// wl plan approve for an initiative: its slices are checked, then recorded in order (#138).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { skillInvoker } from '../agent/skill.js'
import { chainOn } from '../check/chosen.js'
import { heardReply, requireReply, UNHEARD_LINE } from '../person/heard.js'
import { HEADLESS } from '../policy/policy.js'
import { requireHeadlessReply } from '../run/guard.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import type { NewEvent, Slice } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent, readRun, readRunFile, writeRunFile } from '../state/store.js'
import { initiativePath } from '../workspace/paths.js'
import { approvalHash, requireRequestedPlan } from './approval.js'
import { approvedLine, approver, type Split, splitFields } from './approve-shared.js'
import { budgetOf, measurePlan, plannedLine, splitSpend } from './budget.js'
import { initiativeComplete, sliceCommand, sliceRuns, waitingFor } from './initiative.js'
import { readPrdFields } from './prd-fields.js'
import { scopeChanges, sliceChanges } from './revise-initiative.js'
import { recordScopes } from './scope-runs.js'
import { bodyHash, parseSpec, type Spec, withFrontMatter } from './spec.js'
import { approvalProblemMessage, initiativeApprovalProblems } from './validation.js'

/**
 * Approve an initiative or a new version of it. The order and the parts of its slices are recorded
 * then, so an edit of the file changes nothing until it is approved again.
 */
export function approveInitiative(
  store: string,
  root: string,
  run: RunState,
  io: Io,
  json: boolean,
): number {
  const file = initiativePath(root, run.slug)
  if (!existsSync(file))
    throw new CliError(
      `The initiative at ${file} is not written yet.`,
      EXIT.refused,
      `write it there, then run wl plan approve ${run.slug}.`,
    )
  const text = readFileSync(file, 'utf8')
  const spec = parseSpec(text)
  const history = readRun(store, run.id)
  const hash = bodyHash(spec)
  const { runs, slices, scopes, problems } = initiativeApprovalProblems(root, store, run, spec)
  if (problems.length)
    throw new CliError(
      approvalProblemMessage('initiative', problems),
      EXIT.refused,
      `fix each problem in the initiative, show the person what changed, then run wl plan approve ${run.slug}.`,
    )
  requireRequestedPlan(history, run.slug, text, run.specHash !== hash)
  const split = scopes.length ? { scopes } : {}
  const { next, follow, chain } = nextOf({ root, run, spec, slices, split, runs }, io)
  if (run.specHash === hash) {
    const stored = readRunFile(store, run.id, 'initiative.md')
    // The body's hash is already approved. Restore a missing snapshot without a new decision.
    if (!stored || bodyHash(parseSpec(stored)) !== hash)
      writeRunFile(store, run.id, 'initiative.md', withFrontMatter(text, { status: 'approved' }))
    recordScopes(store, root, run, spec)
    if (json)
      printJson(io, 'wholeloop/plan-approve@1', {
        run: run.id,
        slug: run.slug,
        hash,
        changed: false,
        slices,
        ...split,
      })
    else io.out(`${run.slug} is already approved. ${next}`)
    return EXIT.ok
  }
  const approved = { store, root, run, spec, slices, split, text, hash, history }
  const recorded = record(approved, file, io)
  const moved = scopeChanges(run, slices, scopes)
  const changes = run.slices
    ? { ...sliceChanges(run.slices, slices), ...(moved ? { scopes: moved } : {}) }
    : null
  const amount = `${slices.length} slices${scopes.length ? ` in ${scopes.length} scopes` : ''}`
  const { by, heard, spend, parts, planned } = recorded
  if (json)
    printJson(io, 'wholeloop/plan-approve@1', {
      run: run.id,
      slug: run.slug,
      hash,
      changed: true,
      slices,
      ...split,
      ...(run.slices && follow ? { chain, next } : {}),
      approvedBy: by,
      ...(heard ? { heard } : {}),
      ...(spend ? { spent: spend.spent, budget: spend.budget, ...splitFields(parts) } : {}),
      ...(changes ? { changes } : {}),
    })
  else if (changes)
    io.out(
      [
        `Approved ${run.slug} again with ${amount}.`,
        ...(changes.scopes?.added ?? []).map((slug) => `Added scope ${slug}.`),
        ...(changes.scopes?.removed ?? []).map((slug) => `Removed scope ${slug}.`),
        ...(changes.scopes?.slices ?? []).map(
          ({ slug, after }) => `${slug} is now in ${after ?? 'no scope'}.`,
        ),
        ...changes.added.map((slug) => `Added slice ${slug}.`),
        ...changes.removed.map((slug) => `Removed slice ${slug}.`),
        ...changes.dependencies.map(
          ({ slug, before, after }) =>
            `${slug} now waits for ${after.join(', ') || 'none'} (was ${before.join(', ') || 'none'}).`,
        ),
        ...changes.moved.map((slug) => `Moved slice ${slug}.`),
        ...(run.publication
          ? [
              `The published text is still the earlier one. wl plan publish ${run.slug} shows the change.`,
            ]
          : []),
        next,
      ].join('\n'),
    )
  else
    io.out(
      [
        ...(planned ? [planned] : []),
        `${approvedLine(by, run.slug)}, with ${amount}. ${next}`,
        ...(heard === 'unknown' ? [UNHEARD_LINE] : []),
      ].join('\n'),
    )
  return EXIT.ok
}

interface Read {
  root: string
  run: RunState
  spec: Spec
  slices: Slice[]
  split: Pick<RunState, 'scopes'>
}

/** What the person does after the approval: the first slice that can be planned, or the rollout. */
function nextOf({ root, run, spec, slices, split, runs }: Read & { runs: RunState[] }, io: Io) {
  const first = slices[0] as Slice
  const chain = chainOn(root)
  const { scopes: _earlier, ...unsplit } = run
  const revised: RunState = { ...unsplit, slices, ...split }
  const work = sliceRuns(revised, runs)
  const unplanned = work.find(
    (item, index) => !item.run && !waitingFor(revised, work, index).length,
  )
  const follow = unplanned
    ? sliceCommand(run.slug, unplanned.slice)
    : initiativeComplete(revised, runs) && readPrdFields(spec.sections).rollout
      ? skillInvoker(io.env, root)('wl-rollout', run.slug).command
      : null
  const next = run.slices
    ? follow
      ? `Next: ${follow}${chain ? ', in this turn.' : ''}`
      : 'Next: wl next'
    : `Next: plan its first slice${chain ? ' now' : ''}: ${sliceCommand(run.slug, first)}`
  return { next, follow, chain }
}

interface Approved extends Read {
  store: string
  text: string
  hash: string
  history: ReturnType<typeof readRun>
}

/** Asks for the words that approve it, and only then writes the document and the record. */
function record(
  { store, root, run, spec, slices, split, text, hash, history }: Approved,
  file: string,
  io: Io,
) {
  const by = approver(root, io.env)
  // Before anything is written, so a refusal leaves the initiative as it was (#275).
  const hearing =
    by !== 'person'
      ? null
      : io.env[HEADLESS]
        ? {
            heard: requireHeadlessReply(history, root, io, approvalHash(text)),
            reply: heardReply(history, root, io),
          }
        : requireReply(history, root, io)
  const heard = hearing?.heard
  const approvedText = withFrontMatter(text, {
    status: 'approved',
    approved: new Date().toISOString().slice(0, 10),
  })
  writeFileSync(file, approvedText)
  const approval = (spent: number | null, parts: Split = null): NewEvent => ({
    type: 'plan.approved',
    hash,
    issue: run.issue,
    slices,
    ...split,
    by,
    ...(hearing?.reply ? { replyAt: hearing.reply.at } : {}),
    ...(heard ? { heard } : {}),
    ...(run.slices ? {} : { spent, budget: budgetOf(root, run), ...splitFields(parts) }),
  })
  // Only a first approval closes the plan step; a revision is not measured against it.
  const spend = run.slices ? null : measurePlan(io, store, root, run, approval(null))
  const parts = spend ? splitSpend(spend.spent, run.planBudget?.explored) : null
  appendEvent(store, run.id, root, approval(spend?.spent ?? null, parts))
  const planned = spend ? plannedLine(spend.spent, spend.budget, parts, 'initiative') : null
  writeRunFile(store, run.id, 'initiative.md', approvedText)
  recordScopes(store, root, run, spec)
  return { by, heard, spend, parts, planned }
}
