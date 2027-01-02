// wl plan approve: records that the person, or a policy of theirs, approves the plan of a change.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { detectSession } from '../agent/session.js'
import { skillInvoker } from '../agent/skill.js'
import { loadRun, requireActiveRun, requireOwnPlan } from '../build/context.js'
import { chainOn } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { siteOrigin } from '../check/settings/work.js'
import { outlookLine } from '../cost/forecast.js'
import { lookAhead, lookAheadHere } from '../cost/outlook.js'
import { rehearsalGaps } from '../learn/success.js'
import { requireReply, UNHEARD_LINE } from '../person/heard.js'
import {
  actor,
  authorize,
  decisionLine,
  policyDecides,
  proof,
  specEvidence,
} from '../policy/decision.js'
import { ask, HEADLESS } from '../policy/policy.js'
import { choiceName } from '../run/choice.js'
import { REPLY } from '../run/guard.js'
import { builderOf, otherClient, plannedLevel } from '../run/planned-model.js'
import { syncPlanFile } from '../run/work-files.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { parseIssue } from '../shared/issue-number.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import type { NewEvent } from '../state/events.js'
import { storeRoot } from '../state/location.js'
import { isUncommittedBuild, type RunState } from '../state/run-state.js'
import { listRuns, noRunNamed, soundRun } from '../state/runs.js'
import { appendEvent, readRun, readRunFile, writeRunFile } from '../state/store.js'
import { checkoutPath, linkedSpec, specPath } from '../workspace/paths.js'
import { approvalHash, isRequested, requireRequestedPlan } from './approval.js'
import { approveInitiative } from './approve-initiative.js'
import { approvedLine, approver, type Split, splitFields } from './approve-shared.js'
import { budgetOf, CHECK_USAGE, measurePlan, planCheck, plannedLine, splitSpend } from './budget.js'
import { isWorkType } from './naming.js'
import { agreedField, agreedOn } from './proposal.js'
import { changesSinceApproval, keepApproved, readReserved, reservedProblems } from './reserved.js'
import { requirePassed } from './review.js'
import { planStanding } from './review-gate.js'
import { bodyHash, bodyWithoutSuccess, parseSpec, type Spec, withFrontMatter } from './spec.js'
import { START_USAGE } from './start-args.js'
import { approvalProblemMessage, changeApprovalProblems } from './validation.js'

const USAGE = `${START_USAGE} | ${CHECK_USAGE} | wl plan approve <slug> [--by policy] [--json]`

export const APPROVE_USAGE = 'wl plan approve <slug> [--by policy] [--accept "<why>"] [--json]'

/**
 * Record the approval of a plan. Refuses a text that is not complete and one that changed since the
 * person saw it. When a policy approves, nobody has to see it again, so the check runs here.
 */
export async function approvePlan(args: string[], io: Io): Promise<number> {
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
  const run = planNamed(root, store, slug)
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
  const file = specPath(root, slug)
  if (!existsSync(file))
    throw new CliError(
      `The spec at ${file} is not written yet.`,
      EXIT.refused,
      `write the spec there, then run wl plan approve ${slug}.`,
    )
  const text = readFileSync(file, 'utf8')
  const spec = parseSpec(text)
  const hash = bodyHash(spec)
  const history = readRun(store, run.id)
  const read = { root, store, run, file, text, spec, hash, history }
  const found = comparePlan(read)
  const { changed, reserved } = found
  // A model can correct a line after its check. Nobody has to see that text again when no person
  // approves it, so it is checked here instead of ending the run.
  // The same for reserved checks that the person added after the turn that wrote the plan.
  const added = Boolean(io.env[HEADLESS]) && isRequested(history, text, changed)
  if ((delegated || added) && !isRequested(history, text, changed, reserved.hash)) {
    const code = await planCheck([slug], { ...io, out() {} })
    return code === EXIT.ok ? approvePlan(args, io) : code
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
  const plan: Plan = { ...read, ...found, successOnly: onlySuccess(read, found) }
  const then = nextOf(plan, io)
  if (!changed) return alreadyApproved(plan, then, values.json === true, io)
  const decision = decide(plan, { delegated, accept }, io)
  const approved = { plan, then, decision, recorded: record(plan, decision, io) }
  if (values.json) printJson(io, 'wholeloop/plan-approve@1', payload(approved, io))
  else say(approved, io)
  return EXIT.ok
}

/** The plan that a name means, when it is one that can be approved. */
function planNamed(root: string, store: string, slug: string): RunState {
  const run = soundRun(store, root, slug)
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
  return run
}

interface Read {
  root: string
  store: string
  run: RunState
  file: string
  text: string
  spec: Spec
  hash: string
  history: ReturnType<typeof readRun>
}

type Found = ReturnType<typeof comparePlan>
type Plan = Read & Found & { successOnly: boolean }

/** What the plan says now, next to what the record holds. */
function comparePlan({ root, store, run, spec, hash }: Read) {
  // The front matter is the person's last word on the type and the issue.
  const declaredType = spec.frontMatter.type ?? ''
  const workType = isWorkType(declaredType) ? declaredType : run.workType
  const declaredIssue = spec.frontMatter.issue
  const issue = declaredIssue === undefined ? run.issue : parseIssue(declaredIssue)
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
  return { workType, issue, difficulty, sameLevel, reserved, reservedChanged, changed }
}

/** Whether only the Success checks changed after the merge, which nobody has to build. */
function onlySuccess(
  { store, run, spec }: Read,
  { workType, issue, sameLevel, reservedChanged }: Found,
): boolean {
  const priorText = run.phase === 'in review' ? readRunFile(store, run.id, 'spec.md') : null
  const prior = priorText ? parseSpec(priorText) : null
  return (
    prior !== null &&
    !reservedChanged &&
    bodyHash(prior) === run.specHash &&
    bodyWithoutSuccess(prior) === bodyWithoutSuccess(spec) &&
    workType === run.workType &&
    issue === run.issue &&
    sameLevel
  )
}

/** Where the person goes from here. */
function nextOf({ root, store, run, difficulty, successOnly }: Plan, io: Io) {
  const { slug } = run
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
  return { next, retry, chain, skill, skillArgs, other, elsewhere }
}

type Then = ReturnType<typeof nextOf>

function alreadyApproved(
  { run, hash, successOnly }: Plan,
  { next, retry, chain, skill, skillArgs, elsewhere }: Then,
  json: boolean,
  io: Io,
): number {
  const { slug } = run
  if (json)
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

type Decision = ReturnType<typeof decide>

/** Who approves it, and on what. Everything that can refuse does it before anything is written. */
function decide(
  { root, run, text, spec, history, workType, issue }: Plan,
  { delegated, accept }: { delegated: boolean; accept: string | undefined },
  io: Io,
) {
  const { slug } = run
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
  return { by, policy, heard, accepted, criteria, replyAt: hearing?.reply?.at }
}

type Recorded = ReturnType<typeof record>

/** Writes the approval in the document and in the record, with what the plan took to write. */
function record(plan: Plan, decision: Decision, io: Io) {
  const { root, store, run, file, text, hash, workType, issue, successOnly } = plan
  const { difficulty, reserved, reservedChanged } = plan
  const { by, policy, criteria, heard, accepted, replyAt } = decision
  const { slug } = run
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
    ...(replyAt ? { replyAt } : {}),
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
  return { approvedText, spend, split, planned }
}

interface Approved {
  plan: Plan
  then: Then
  decision: Decision
  recorded: Recorded
}

/** What the build of this plan usually takes, for a person who can still choose another way. */
function outlook({ plan, then: { other } }: Approved, io: Io) {
  const { root, store, run, difficulty, successOnly } = plan
  const build = { step: 'build' as const, level: difficulty?.level ?? ('normal' as const) }
  // An unattended run says it when the build starts, and a build in progress has its own already.
  return successOnly || isUncommittedBuild(run) || run.commit || io.env[HEADLESS]
    ? null
    : other || !detectSession(io.env)
      ? // Outside a client, only wl run can build it.
        lookAhead(store, run, {
          ...build,
          ...(other ?? builderOf(root, store, io.env, run, build).choice),
          repo: root,
        })
      : lookAheadHere(io.env, store, run, build)
}

function payload(approved: Approved, io: Io) {
  const { plan, then, decision, recorded } = approved
  const { root, run, hash, difficulty, successOnly } = plan
  const { chain, elsewhere, retry, skill, skillArgs } = then
  const { by, policy, heard } = decision
  const { approvedText, spend, split } = recorded
  const { slug } = run
  const duringBuild = isUncommittedBuild(run)
  const usually = outlook(approved, io)
  const gaps = unrehearsed(root, approvedText)
  return {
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
  }
}

function say(approved: Approved, io: Io) {
  const { plan, then, decision, recorded } = approved
  const { root, run, successOnly } = plan
  const { next, retry } = then
  const { by, policy, heard } = decision
  const { slug } = run
  const usually = outlook(approved, io)
  const gaps = unrehearsed(root, recorded.approvedText)
  if (recorded.planned) io.out(recorded.planned)
  if (successOnly) io.out(`Approved the updated Success checks for ${slug}. ${retry}`)
  else if (isUncommittedBuild(run))
    io.out(
      `Approved ${slug} again during its build. Next: carry on with the build; wl check --for ${slug} checks the new criteria.`,
    )
  else io.out(`${policy ? decisionLine(policy) : `${approvedLine(by ?? 'person', slug)}.`} ${next}`)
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
