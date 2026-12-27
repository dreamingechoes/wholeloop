// wl plan start | approve: create a spec for an idea and record the person's approval (#9).

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { detectSession } from '../agent/session.js'
import { skillInvoker } from '../agent/skill.js'
import { loadRun, requireActiveRun, requireOwnPlan } from '../build/context.js'
import { chainOn, readConfig, siteOrigin } from '../check/config.js'
import { outlookLine } from '../cost/forecast.js'
import { lookAhead, lookAheadHere } from '../cost/outlook.js'
import { rehearsalGaps } from '../learn/success.js'
import { heardReply, requireReply, UNHEARD_LINE } from '../person/heard.js'
import {
  actor,
  authorize,
  decisionLine,
  policyDecides,
  proof,
  specEvidence,
} from '../policy/decision.js'
import { ask, HEADLESS } from '../policy/policy.js'
import { PUBLISH_USAGE, publishPlan } from '../publication/command.js'
import { repositoryPreferences } from '../rules/inventory.js'
import { choiceName } from '../run/choice.js'
import { REPLY, requireHeadlessReply } from '../run/guard.js'
import { builderOf, otherClient, plannedLevel } from '../run/planned-model.js'
import { syncPlanFile } from '../run/work-files.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { parseIssue } from '../shared/issue-number.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import type { NewEvent, Slice } from '../state/events.js'
import { storeRoot } from '../state/location.js'
import { isUncommittedBuild, type RunState } from '../state/project.js'
import { findRun, listRuns, noRunNamed } from '../state/runs.js'
import { appendEvent, readRun, readRunFile, writeRunFile } from '../state/store.js'
import { checkoutPath, initiativePath, linkedSpec, specPath } from '../workspace/paths.js'
import { approvalHash, isRequested, requireRequestedPlan } from './approval.js'
import { budgetOf, CHECK_USAGE, measurePlan, planCheck, plannedLine, splitSpend } from './budget.js'
import { initiativeComplete, sliceCommand, sliceRuns, waitingFor } from './initiative.js'
import { isWorkType } from './naming.js'
import { readPrdFields } from './prd-fields.js'
import { agreedField, agreedOn } from './proposal.js'
import { RESERVE_USAGE, reservePlan } from './reserve-command.js'
import { changesSinceApproval, keepApproved, readReserved, reservedProblems } from './reserved.js'
import { planReview, REVIEW_USAGE, requirePassed } from './review.js'
import { planStanding } from './review-gate.js'
import { scopeChanges, sliceChanges } from './revise-initiative.js'
import { recordScopes } from './scope-runs.js'
import { bodyHash, bodyWithoutSuccess, parseSpec, withFrontMatter } from './spec.js'
import { START_USAGE, startPlan } from './start.js'
import {
  approvalProblemMessage,
  changeApprovalProblems,
  initiativeApprovalProblems,
} from './validation.js'

const USAGE = `${START_USAGE} | ${CHECK_USAGE} | wl plan approve <slug> [--by policy] [--json]`

/**
 * Who an approval is recorded as (#257). Only with approvals none may the agent approve its own
 * plan; at any other level the command stands for the person's own words, and says so, so a run
 * where they never answered shows the step anyway.
 */
function approver(root: string, env: NodeJS.ProcessEnv): 'person' | 'agent' {
  try {
    return repositoryPreferences(root, env, readConfig(root)).approvals.value === 'none'
      ? 'agent'
      : 'person'
  } catch {
    // A broken config is reported by wl check; the stricter reading applies meanwhile.
    return 'person'
  }
}

const approvedLine = (by: 'person' | 'agent', slug: string) =>
  by === 'person' ? `Approved by the person: ${slug}` : `Approved ${slug}`

/**
 * The Success lines a rehearsal will not run on a preview, when the project has a site to
 * rehearse against (#258); null without one, since nothing is rehearsed then.
 */
function unrehearsed(root: string, specText: string) {
  let site: string | null = null
  try {
    site = siteOrigin(readConfig(root)?.site)
  } catch {
    // A broken config is reported by wl check; approval does not depend on it.
  }
  return site ? rehearsalGaps(specText, site) : null
}

/** wl plan approve for an initiative: its slices are checked, then recorded in order (#138). */
function approveInitiative(store: string, root: string, run: RunState, io: Io, json: boolean) {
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
  const first = slices[0] as Slice
  const chain = chainOn(root)
  const { scopes: _earlier, ...unsplit } = run
  const split = scopes.length ? { scopes } : {}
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
  const moved = scopeChanges(run, slices, scopes)
  const changes = run.slices
    ? { ...sliceChanges(run.slices, slices), ...(moved ? { scopes: moved } : {}) }
    : null
  const amount = `${slices.length} slices${scopes.length ? ` in ${scopes.length} scopes` : ''}`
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

type Split = ReturnType<typeof splitSpend>

/** Exploring and writing as recorded and reported: null for both when the split is unknown. */
const splitFields = (split: Split) => ({
  exploring: split?.exploring ?? null,
  writing: split?.writing ?? null,
})

const APPROVE_USAGE = 'wl plan approve <slug> [--by policy] [--accept "<why>"] [--json]'

async function approve(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    { json: { type: 'boolean' }, by: { type: 'string' }, accept: { type: 'string' } },
    USAGE,
    true,
  )
  const slug = positionals[0]
  if (!slug || positionals.length > 1) throw usageError('Name one spec.', APPROVE_USAGE)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const run = findRun(store, root, slug)
  const file = specPath(root, slug)
  if (!run)
    throw noRunNamed(slug, {
      what: 'plan *',
      next: `wl plan start ${slug} "<idea>"`,
      among: listRuns(store, { repo: root }).filter(
        (run) => run.kind === 'change' || run.kind === 'initiative',
      ),
    })
  if (run.kind === 'problem')
    throw new CliError(
      `${slug} is a framed problem: it is decided, not approved.`,
      EXIT.refused,
      `wl frame decide ${slug} go|hold|drop --note "<why>"`,
    )
  if (run.kind === 'question')
    throw new CliError(
      `${slug} is a researched question: its brief is finished, not approved.`,
      EXIT.refused,
      `wl discover finish ${slug}`,
    )
  requireActiveRun(run)
  requireOwnPlan(run)
  const delegated =
    run.tracker || run.goalOf
      ? policyDecides(values.by, { root, store, work: root }, io.env, 'spec', () =>
          Boolean(io.env[REPLY]),
        )
      : actor(values.by)
  const accept = values.accept?.trim()
  if (values.accept !== undefined && (!accept || accept.includes('\n') || delegated))
    throw usageError(
      'Only the person accepts what a review left open, with their reason in one quoted line.',
      APPROVE_USAGE,
    )
  if (accept && io.env[HEADLESS]) ask('Accept what a review left open from your own terminal.')
  if (accept && (run.kind === 'initiative' || !run.planReviews?.gate))
    throw new CliError(
      `The review of ${slug} holds nothing back, so there is nothing to accept.`,
      EXIT.refused,
      `wl plan approve ${slug}`,
    )
  if ((delegated || io.env[HEADLESS]) && run.kind === 'initiative')
    ask('A policy cannot approve an initiative’s PRD.')
  if (run.kind === 'initiative')
    return approveInitiative(store, root, run, io, values.json === true)
  if (!existsSync(file))
    throw new CliError(
      `The spec at ${file} is not written yet.`,
      EXIT.refused,
      `write the spec there, then run wl plan approve ${slug}.`,
    )
  const text = readFileSync(file, 'utf8')
  const spec = parseSpec(text)
  const hash = bodyHash(spec)
  // The front matter is the person's last word on the type and the issue.
  const declaredType = spec.frontMatter.type ?? ''
  const workType = isWorkType(declaredType) ? declaredType : run.workType
  const declaredIssue = spec.frontMatter.issue
  const issue = declaredIssue === undefined ? run.issue : parseIssue(declaredIssue)
  const history = readRun(store, run.id)
  const difficulty = plannedLevel(store, root, run, spec)
  const sameLevel = (difficulty?.level ?? 'normal') === (run.difficulty?.level ?? 'normal')
  const reserved = readReserved(store, run.id)
  const reservedChanged = reserved.hash !== (run.reserved?.hash ?? null)
  const changed =
    reservedChanged ||
    run.specHash !== hash ||
    workType !== run.workType ||
    issue !== run.issue ||
    !sameLevel
  // A model can correct a line after its check. Nobody has to see that text again when no person
  // approves it, so it is checked here instead of ending the run.
  // The same for reserved checks that the person added after the turn that wrote the plan.
  const added = Boolean(io.env[HEADLESS]) && isRequested(history, text, changed)
  if ((delegated || added) && !isRequested(history, text, changed, reserved.hash)) {
    const code = await planCheck([slug], { ...io, out() {} })
    return code === EXIT.ok ? approve(args, io) : code
  }
  const problems = [
    ...changeApprovalProblems(root, store, run, spec),
    ...reservedProblems(reserved, slug, io.env),
  ]
  if (problems.length)
    throw new CliError(
      approvalProblemMessage('spec', problems),
      EXIT.refused,
      `fix each problem in the spec, show the person what changed, then run wl plan check ${slug}.`,
    )
  requireRequestedPlan(history, slug, text, changed, reserved.hash)
  const priorText = run.phase === 'in review' ? readRunFile(store, run.id, 'spec.md') : null
  const prior = priorText ? parseSpec(priorText) : null
  const successOnly =
    prior !== null &&
    !reservedChanged &&
    bodyHash(prior) === run.specHash &&
    bodyWithoutSuccess(prior) === bodyWithoutSuccess(spec) &&
    workType === run.workType &&
    issue === run.issue &&
    sameLevel
  // Nothing needs the person between approval and the draft pull request, so with chain on the
  // build starts in the same turn (#140); the approvals setting still decides where it stops.
  const chain = chainOn(root)
  const { skill, args: skillArgs, command } = skillInvoker(io.env, root)('wl-build', slug)
  const retry = `Next: wl learn ${slug} --rehearse`
  const other = successOnly ? null : otherClient(root, store, io.env, run, difficulty)
  const elsewhere = other ? { otherClient: other } : {}
  const next = successOnly
    ? retry
    : other
      ? `Next: ask the person where to build it. Your settings build ${difficulty?.level ?? 'normal'} tasks with ${choiceName(other)}: ${other.command} does it. To build it here instead, use ${command}.`
      : chain
        ? `Next: build it now with ${command}${run.partOf ? ', in this turn' : ''}.`
        : `Next: ${command}`
  if (!changed) {
    if (values.json)
      printJson(io, 'wholeloop/plan-approve@1', {
        run: run.id,
        slug,
        hash,
        changed: false,
        chain,
        ...elsewhere,
        ...(successOnly ? { successOnly, next: retry } : { skill, args: skillArgs }),
      })
    else io.out(`${slug} is already approved. ${next}`)
    return EXIT.ok
  }
  // What an attempt of a goal changes is only known in its plan. The policy still says which kinds.
  const chosen = Boolean(run.goalOf && !run.tracker) && issue === run.issue
  if ((delegated || run.tracker) && !chosen && (workType !== run.workType || issue !== run.issue))
    ask('The tracker item and type must stay as recorded.')
  const standing = planStanding(run.planReviews, approvalHash(text))
  if (!accept) requirePassed(run, approvalHash(text))
  // A reason for what is not open would say in the record that something was.
  const accepted =
    accept && standing !== 'passed'
      ? {
          note: accept,
          ...(standing === 'review'
            ? {}
            : { review: run.planReviews?.reviews.at(-1)?.review ?? '' }),
        }
      : null
  const scope = delegated ? loadRun(io, slug, USAGE) : null
  const policy = scope
    ? proof(authorize({ ...scope, run: { ...run, workType } }, io, 'spec'), 'spec', {
        evidence: specEvidence(scope, spec, approvalHash(text), io.env),
      })
    : null
  const by = policy ? undefined : io.env[HEADLESS] || accepted ? 'person' : approver(root, io.env)
  // Before anything is written, so a refusal leaves the spec as it was (#275).
  const hearing = by === 'person' ? requireReply(history, root, io) : null
  const heard = hearing?.heard
  const criteria = agreedOn(
    history,
    spec,
    policy ? 'policy' : by === 'person' ? 'person' : 'nobody',
  )
  const approvedText = withFrontMatter(text, {
    status: 'approved',
    approved: new Date().toISOString().slice(0, 10),
    ...(criteria ? { criteria: agreedField(criteria) } : {}),
  })
  writeFileSync(file, approvedText)
  if (io.env[HEADLESS] && run.planningWorktree)
    syncPlanFile(file, linkedSpec(checkoutPath(root, run.planningWorktree), slug))
  // Named only when they told the builder something, which already knows them.
  const since = changesSinceApproval(store, run.id, reserved)
  const corrected = (run.reserved?.told ?? []).flatMap(({ rule }) =>
    [...since.changed, ...since.removed].includes(rule) ? [rule] : [],
  )
  // Only the first approval closes the plan step; a revision is not measured against it.
  const first = run.phase === 'planning'
  const approval = (spent: number | null, split: Split = null): NewEvent => ({
    type: 'plan.approved',
    hash,
    workType,
    issue,
    ...(difficulty ? { difficulty } : {}),
    ...(by ? { by } : {}),
    ...(policy ? { policy } : {}),
    ...(criteria ? { criteria } : {}),
    ...(hearing?.reply ? { replyAt: hearing.reply.at } : {}),
    ...(heard ? { heard } : {}),
    ...(successOnly ? { successOnly } : {}),
    ...(accepted ? { accepted } : {}),
    ...(reserved.hash
      ? {
          reserved: {
            ...{ hash: reserved.hash, count: reserved.rules.length },
            ...(corrected.length ? { corrected } : {}),
          },
        }
      : {}),
    ...(first ? { spent, budget: budgetOf(root, run), ...splitFields(split) } : {}),
  })
  const spend = first ? measurePlan(io, store, root, run, approval(null)) : null
  const split = spend ? splitSpend(spend.spent, run.planBudget?.explored) : null
  appendEvent(store, run.id, root, {
    ...approval(spend?.spent ?? null, split),
    ...(spend?.cost ? { cost: spend.cost } : {}),
  } as NewEvent)
  const planned = spend ? plannedLine(spend.spent, spend.budget, split) : null
  writeRunFile(store, run.id, 'spec.md', approvedText)
  if (reservedChanged) keepApproved(store, run.id, reserved)
  const duringBuild = isUncommittedBuild(run)
  const build = { step: 'build' as const, level: difficulty?.level ?? ('normal' as const) }
  // An unattended run says it when the build starts, and a build in progress has its own already.
  const usually =
    successOnly || duringBuild || run.commit || io.env[HEADLESS]
      ? null
      : other || !detectSession(io.env)
        ? // Outside a client, only wl run can build it.
          lookAhead(store, run, {
            ...build,
            ...(other ?? builderOf(root, store, io.env, run, build).choice),
            repo: root,
          })
        : lookAheadHere(io.env, store, run, build)
  const gaps = unrehearsed(root, approvedText)
  if (values.json)
    printJson(io, 'wholeloop/plan-approve@1', {
      run: run.id,
      slug,
      hash,
      changed: true,
      chain,
      ...(difficulty ? { difficulty } : {}),
      ...elsewhere,
      ...(by ? { approvedBy: by } : {}),
      ...(policy ? { policy } : {}),
      ...(heard ? { heard } : {}),
      ...(spend ? { spent: spend.spent, budget: spend.budget, ...splitFields(split) } : {}),
      ...(gaps ? { notRehearsed: gaps } : {}),
      ...(usually ? { usually: usually.forecast } : {}),
      ...(successOnly
        ? { successOnly, next: retry }
        : duringBuild
          ? { duringBuild }
          : { skill, args: skillArgs }),
    })
  else {
    if (planned) io.out(planned)
    if (successOnly) io.out(`Approved the updated Success checks for ${slug}. ${retry}`)
    else if (duringBuild)
      io.out(
        `Approved ${slug} again during its build. Next: carry on with the build; wl check --for ${slug} checks the new criteria.`,
      )
    else
      io.out(`${policy ? decisionLine(policy) : `${approvedLine(by ?? 'person', slug)}.`} ${next}`)
    if (usually) io.out(outlookLine(usually))
    if (heard === 'unknown') io.out(UNHEARD_LINE)
    if (gaps?.length)
      io.out(
        [
          'Not rehearsed on the preview, so the person checks these after the merge unless the spec is changed:',
          ...gaps.map(({ text, reasons }) => `- ${text}: ${reasons.join('; ')}`),
        ].join('\n'),
      )
  }
  return EXIT.ok
}

export const planCommand: Command = {
  summary: 'Start, check, review and approve a spec, or publish a PRD',
  usage: [START_USAGE, CHECK_USAGE, REVIEW_USAGE, RESERVE_USAGE, APPROVE_USAGE, PUBLISH_USAGE],
  async run(args, io) {
    const [sub, ...rest] = args
    if (sub === 'start') return startPlan(rest, io)
    if (sub === 'check') return planCheck(rest, io)
    if (sub === 'review') return planReview(rest, io)
    if (sub === 'reserve') return reservePlan(rest, io)
    if (sub === 'approve') return approve(rest, io)
    if (sub === 'publish') return publishPlan(rest, io)
    throw usageError('Choose start, check, review, reserve, approve or publish.', USAGE)
  },
}
