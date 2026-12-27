// Apply the same grant and evidence rules before every delegated decision (#338).
import type { RunContext } from '../build/context.js'
import { criteriaStop, personCriteria } from '../confirm/standing.js'
import { goalGrantProblem } from '../goal/grant.js'
import { personSpoke } from '../person/heard.js'
import { requirePlace } from '../person/place.js'
import { unaccepted } from '../plan/proposal.js'
import type { Spec } from '../plan/spec.js'
import {
  changedMeasures,
  MEASURES_NEXT,
  trackerCriteria,
  UNASKED_NEXT,
  unaskedChecks,
} from '../plan/tracker-criteria.js'
import { decidedAlone, unansweredQuestions } from '../plan/tracker-questions.js'
import { scoresText } from '../review/gate.js'
import { CliError, EXIT } from '../shared/errors.js'
import { defaultBranch, git } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { checkedTree } from '../state/run-state.js'
import { readRun, readRunFile } from '../state/store.js'
import { angleReview } from './angle-review.js'
import {
  activePolicy,
  applyBudget,
  approvalRestriction,
  ask,
  HEADLESS,
  type Point,
  type Policy,
  type PolicyDecision,
  policyForRun,
  restrictions,
} from './policy.js'
import { proposalProblem } from './proposal.js'
import { reservedProblem, reservedProof } from './reserved.js'

const MINIMUM: Record<Point, number> = { spec: 0, result: 1, ready: 3, integrate: 4 }

/**
 * Whether a decision comes from the policy. Refuses any other name, so that nobody signs for the
 * person.
 */
export function actor(value: string | undefined) {
  if (value !== undefined && value !== 'policy')
    ask('Use --by policy only for a delegated decision.')
  return value === 'policy'
}

/**
 * Whether the policy takes a decision. In a turn that wl started nobody else can, unless the person
 * answered it, so a model that leaves --by out has not asked the person anything.
 */
export function policyDecides(
  value: string | undefined,
  { root, work, store }: Pick<RunContext, 'root' | 'work' | 'store'>,
  env: NodeJS.ProcessEnv,
  point: Point,
  answered: () => boolean = () => false,
) {
  if (actor(value)) return true
  return Boolean(
    env[HEADLESS] &&
      activePolicy(store, root).points.includes(point) &&
      !approvalRestriction(root, env, point) &&
      !approvalRestriction(work, env, point) &&
      !answered(),
  )
}

/** Whether the person asked for this work: with a task, or with a goal that the policy covers (#606). */
export const askedFor = (
  { tracker, goalOf }: Pick<RunContext['run'], 'tracker' | 'goalOf'>,
  { goals }: Pick<Policy, 'goals'>,
) => Boolean(tracker || goals?.some(({ run }) => run === goalOf?.run))

/** Whether the plan of this run settles its questions, because the person granted it (#559). */
export const decidesAlone = (
  policy: Policy,
  { root, work, run }: Pick<RunContext, 'root' | 'work' | 'run'>,
  env: NodeJS.ProcessEnv,
) =>
  Boolean(
    policy.questions === 'model' &&
      askedFor(run, policy) &&
      policy.points.includes('spec') &&
      !approvalRestriction(root, env, 'spec') &&
      !approvalRestriction(work, env, 'spec'),
  )

/** A decision that no policy, headless turn or silent session can take. */
export function personDecides(root: string, io: Io, since = 0, kept = 'nothing was recorded') {
  // A headless turn has its own answer below, whatever started it.
  if (!io.env[HEADLESS]) requirePlace(io, kept)
  const heard = io.env[HEADLESS] ? 'no' : personSpoke([], root, io, undefined, since)
  if (heard === 'yes' || heard === 'no session') return heard
  return ask('This authorization needs the person’s recorded answer or their own terminal.')
}

/**
 * The policy, when it can decide this now, or a refusal with what is missing. Every delegated
 * decision starts here, and it reads the grant again each time.
 */
export function authorize(context: RunContext, io: Io, point: Point | 'draft' | 'build') {
  const { root, run, store, work } = context
  const policy = policyForRun(activePolicy(store, root), run)
  const endpoint = ['planned', 'built', 'draft', 'ready', 'integrated'].indexOf(policy.until)
  const needed = point === 'build' ? 1 : point === 'draft' ? 2 : MINIMUM[point]
  if (point !== 'build' && point !== 'draft' && !policy.points.includes(point))
    ask(`The policy does not cover ${point}.`)
  if (endpoint < needed) ask(`The policy endpoint is ${policy.until}.`)
  if (run.kind !== 'change' || !policy.kinds.includes(run.workType))
    ask(`The policy does not cover ${run.workType} ${run.kind} work.`)
  const approval =
    approvalRestriction(root, io.env, point) ??
    (work !== root ? approvalRestriction(work, io.env, point) : null)
  if (approval) ask(`${approval.file} requires the person's approval at ${point}.`)
  // A new policy, or a goal that was agreed again, also decides about the attempts that go on.
  const uncovered = run.goalOf?.policy && goalGrantProblem(store, policy, run)
  if (uncovered) ask(uncovered)
  if (run.history.length > policy.attempts) ask(`The policy allows ${policy.attempts} attempts.`)
  applyBudget(policy, store, io.env, run)
  return policy
}

type Evidence = Pick<PolicyDecision, 'evidence' | 'angles'>

/** The record of a decision, which says that a policy took it and never a person. */
export const proof = (policy: Policy, point: Point, given: Evidence): PolicyDecision => ({
  id: policy.id,
  point,
  heard: 'policy',
  ...given,
})

/**
 * What allows a policy to approve this spec. Refuses with questions that nobody answered, or when
 * the spec lost a criterion of its task.
 */
export function specEvidence(
  context: RunContext,
  spec: Spec,
  fingerprint: string,
  env: NodeJS.ProcessEnv,
) {
  const { run, store } = context
  const policy = activePolicy(store, context.root)
  if (!run.tracker && !run.goalOf)
    return ask('The spec did not start from a tracker item authorized by the person.')
  const uncovered = run.tracker ? null : goalGrantProblem(store, policy, run)
  if (uncovered) return ask(uncovered)
  // The person agreed the number and not the way, so an attempt has no criteria to preserve.
  const item = run.tracker ?? { id: '', title: '', body: '', url: '' }
  const questions = unansweredQuestions(item, readRun(store, run.id))
  if (questions.length)
    throw new CliError(
      `The tracker item still has open questions for the person: ${questions.map((question) => `“${question}”`).join(', ')}.`,
      EXIT.refused,
      'ask the person these questions and end the turn. Do not choose an answer for them.',
    )
  if (
    spec.sections.get('Open questions')?.trim() &&
    !/^(?:none\.?|n\/a(?:\s*—.*)?)$/i.test(spec.sections.get('Open questions')?.trim() ?? '')
  )
    ask('The spec still has open questions.')
  const shown = readRun(store, run.id)
    .reverse()
    .find((event) => event.type === 'plan.checked' && event.approvalHash)
  if (shown?.type !== 'plan.checked' || shown.approvalHash !== fingerprint)
    ask('The current spec was not shown by wl plan check.')
  // Require the tracker's written criteria in the spec. The grant cannot infer equivalent intent.
  const { written, changed } = trackerCriteria(item, spec)
  const proposed = run.criteria && proposalProblem(context, policy, spec, fingerprint, env)
  if (proposed) ask(proposed)
  if ((!written.length && !run.criteria && run.tracker) || changed.length)
    ask(
      `The spec does not preserve the tracker item’s written acceptance criteria${changed.length ? `: ${changed.map((line) => `“${line}”`).join(', ')}` : ''}.`,
    )
  const measures = changedMeasures(item, spec)
  if (measures.length)
    throw new CliError(
      `The spec does not keep how the tracker item says that it will be measured: ${measures.map((line) => `“${line}”`).join(', ')}.`,
      EXIT.refused,
      MEASURES_NEXT,
    )
  const chosen = policy.questions ? [] : decidedAlone(spec)
  if (chosen.length)
    throw new CliError(
      `The spec still has open questions, and settles them without the person: ${chosen.map((line) => `“${line}”`).join(', ')}.`,
      EXIT.refused,
      'ask the person and end the turn. Do not choose an answer for them.',
    )
  const added = unaskedChecks(item, spec, readRun(store, run.id))
  if (added.length)
    throw new CliError(
      `The spec leaves a check to the person that nobody asked for: ${added.map((line) => `“${line}”`).join(', ')}.`,
      EXIT.refused,
      UNASKED_NEXT,
    )
  const last = run.planReviews?.gate ? run.planReviews.reviews.at(-1) : undefined
  const scores = last?.passed
    ? ` Its r${scoresText(last.scores.map(({ score }) => score)).slice(1)}, minimum ${run.planReviews?.gate?.minimum}.`
    : ''
  // The person's own yes needs no other proof, and the record of the spec has it.
  const by = unaccepted(readRun(store, run.id), spec).length
    ? ' wl proposed its criteria, and no person read them.'
    : ''
  const origin = run.tracker ? `tracker item ${item.id}` : `the goal ${run.goalOf?.slug}`
  return `Checked spec ${fingerprint} for ${origin}.${scores}${by}`
}

/**
 * Refuses a change with a file or a size that the policy does not allow. A binary file is refused,
 * because its size in lines means nothing.
 */
export function checkedDiff(context: RunContext, io: Io, policy: Policy, tree: string) {
  const { root, work, run } = context
  // Files that an update brought from the base are not part of the change, nor the policy's to allow.
  const base = run.gate?.base ?? run.base ?? defaultBranch(root)
  const rows = git(work, ['diff', '--no-renames', '--numstat', '-z', base, tree])
    .split('\0')
    .filter(Boolean)
  const forbidden = [
    '.git',
    '.wholeloop',
    ...policy.forbid,
    ...restrictions(root, io.env).documents.flatMap(({ paths }) => paths),
    ...(work === root ? [] : restrictions(work, io.env).documents.flatMap(({ paths }) => paths)),
  ]
  const includes = (rule: string, path: string) =>
    rule === '.' || path === rule || path.startsWith(`${rule}/`)
  let lines = 0
  for (const row of rows) {
    const [added, deleted, ...name] = row.split('\t')
    const path = name.join('\t')
    if (
      !policy.paths.some((rule) => includes(rule, path)) ||
      forbidden.some((rule) => includes(rule, path))
    )
      ask(`The policy does not allow changes to ${path}.`)
    if (added === '-' || deleted === '-')
      ask(`The policy cannot measure the binary diff for ${path}.`)
    lines += Number(added) + Number(deleted)
  }
  if (lines > policy.maxDiff)
    ask(`The diff is ${lines} lines and the policy allows ${policy.maxDiff}.`)
}

/** The evidence of a delegated decision: the checks, and the review that the grant counts. */
export function reviewedTree(
  context: Pick<RunContext, 'root' | 'store' | 'run'>,
  tree: string,
  policy: Policy,
  env: NodeJS.ProcessEnv,
): Evidence {
  const { run } = context
  // What only the person can check counts once they said that it is met on these files.
  const criteria = personCriteria(run, readRunFile(context.store, run.id, 'spec.md') ?? '')
  const met = new Set(criteria.flatMap(({ text, met }) => (met ? [text] : [])))
  const waiting = criteriaStop(run.slug, criteria)
  if (run.lastCheck?.passed && checkedTree(run.lastCheck, tree) && waiting)
    throw new CliError(waiting.message, EXIT.refused, waiting.next)
  if (
    !run.lastCheck?.passed ||
    !checkedTree(run.lastCheck, tree) ||
    run.lastCheck.criteria?.some(
      ({ status, text }) => status !== 'passed' && !(status === 'person' && met.has(text)),
    )
  )
    ask('The current result needs passing checks and verified criteria.')
  const attempt = `Passing attempt ${run.lastCheck?.attempt}`
  const reserved = reservedProof(run)
  if (run.review?.tree === tree) {
    if (!run.review.findings.length)
      return { evidence: `${attempt} and clear review for tree ${tree}.${reserved}` }
    // The person read these files, so what they found counts more than any score.
    return ask('The checked tree needs a recorded review with no open finding.')
  }
  const angles = angleReview(context, policy, tree, env)
  // The person who read these files needs no other proof. With nobody there, the grant can ask for it.
  const unproved = reservedProblem(context, policy)
  if (unproved) return ask(unproved)
  if ('evidence' in angles)
    return {
      evidence: `${angles.evidence} ${attempt} for tree ${tree}.${reserved}${angles.accepted ?? ''}`,
      angles: angles.angles,
    }
  return ask(
    `The checked tree needs a recorded review with no open finding.${policy.review ? ` ${angles.problem}` : ''}`,
  )
}

/** How a decision of a policy is told. */
export const decisionLine = ({ id, point, evidence }: PolicyDecision) =>
  `${point} decided by policy ${id}. ${evidence}`
