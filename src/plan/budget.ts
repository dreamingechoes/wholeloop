// wl plan check, and the spend wl plan approve reports (#266). A planning session cannot tell what
// it has spent, so wl reads it from the client's own records and says when to write the spec;
// the budget informs the person and never refuses their approval.
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { relative } from 'node:path'
import { requireActiveRun, requireOwnPlan } from '../build/context.js'
import { planBudget, prdBudget } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import type { stepCost } from '../contracts/forecast.js'
import type { Value } from '../contracts/schema.js'
import { PLAN_WRITE_AT, type Standing, standing } from '../cost/budget.js'
import { spentSoFar } from '../cost/report.js'
import type { AdapterContext } from '../install/adapter.js'
import { unconnectedMetrics } from '../integrations/connected.js'
import { plannedMetrics } from '../metrics/plan.js'
import { isOwnTerminal } from '../person/place.js'
import { builderOf, plannedLevel } from '../run/planned-model.js'
import { undecided } from '../run/replan.js'
import { parse } from '../shared/args.js'
import { count } from '../shared/count.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import type { NewEvent } from '../state/events.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/run-state.js'
import { listRuns, noRunNamed, soundRun } from '../state/runs.js'
import { appendEvent, fullEvent, readRun, readRunFile } from '../state/store.js'
import { initiativePath, linkedSpec, shownPath, specPath } from '../workspace/paths.js'
import { type Approval, approvalHash, approvalLines, approvalOf } from './approval.js'
import type { Difficulty } from './difficulty.js'
import { parseSlices } from './initiative.js'
import { PRD_DRAFT_HASH } from './prd.js'
import { proposedIn } from './proposal.js'
import { changesSinceApproval, readReserved, reservedProblems } from './reserved.js'
import { planStanding } from './review-gate.js'
import { scoreLine } from './review-lines.js'
import { nextOf } from './review-next.js'
import { bodyHash, parseSpec, type Spec, STILL_OPEN } from './spec.js'
import type { PlanContext } from './standing.js'
import {
  changedCriteriaLines,
  changedMeasures,
  changedMeasuresLines,
  trackerCriteria,
  unaskedCheckLines,
  unaskedChecks,
} from './tracker-criteria.js'
import { openQuestionLines, unansweredQuestions } from './tracker-questions.js'
import {
  approvalProblemMessage,
  changeApprovalProblems,
  initiativeApprovalProblems,
} from './validation.js'

export const CHECK_USAGE = 'wl plan check <slug> [--json]'

/** The repository's plan budget, or the default when its config cannot be read. */
export function configuredBudget(root: string, initiative = false): number {
  const budget = initiative ? prdBudget : planBudget
  try {
    return budget(readConfig(root))
  } catch {
    // A broken config is reported by wl check; the default still applies.
    return budget(null)
  }
}

/** The budget a plan keeps: fixed when it started, or the setting for runs recorded before. */
export const budgetOf = (root: string, run: RunState): number =>
  run.planBudget?.budget ?? configuredBudget(root, run.kind === 'initiative')

/** The plan's spend as if `pending` were recorded, for the caller to record with it. */
export function measurePlan(
  io: Io,
  store: string,
  root: string,
  run: RunState,
  pending: NewEvent,
): {
  spent: number | null
  budget: number
  reason: string | null
  standing: Standing
  cost?: Value<typeof stepCost>
} {
  const budget = budgetOf(root, run)
  const context: AdapterContext = { home: io.env.HOME || homedir(), env: io.env, root }
  const { cost, spent, reason } = spentSoFar(store, run, context, fullEvent(run.id, root, pending))
  return {
    ...(cost ? { cost } : {}),
    spent,
    budget,
    reason,
    standing: standing(spent, budget, PLAN_WRITE_AT),
  }
}

/**
 * A plan's spend split at the last check before its file existed (#282): the budget applies to
 * exploring, which a session can cut short, while writing follows the length of the file. Null
 * when no check ran before the file, or the spend cannot be read.
 */
export function splitSpend(
  spent: number | null,
  explored: number | null | undefined,
): { exploring: number; writing: number } | null {
  if (!spent || explored === null || explored === undefined || explored > spent) return null
  return { exploring: explored, writing: spent - explored }
}

/** The levels that the person approves with the plan. Nothing where no level can matter. */
function plannedDifficulty(
  root: string,
  store: string,
  run: RunState,
  spec: Spec,
  env: NodeJS.ProcessEnv,
): Pick<Approval, 'difficulty'> {
  const built = (difficulty: Difficulty) => builderOf(root, store, env, run, difficulty)
  if (run.kind === 'initiative') {
    const slices = parseSlices(spec.sections.get('Slices') ?? '').slices
    const planned = slices.flatMap(({ slug, difficulty }) =>
      difficulty ? [{ slug, ...difficulty, ...built(difficulty).choice }] : [],
    )
    return planned.length ? { difficulty: planned } : {}
  }
  const written = plannedLevel(store, root, run, spec)
  const difficulty = written ?? { level: 'normal' as const }
  const { choice, byLevel } = built(difficulty)
  return written || byLevel ? { difficulty: [{ ...difficulty, ...choice }] } : {}
}

/** What the person reads before they approve this text, in a check and where a run stops for it. */
/** What the person approves of the reserved checks. A session can build the change, so it only counts. */
function plannedReserved(
  store: string,
  run: RunState,
  env: NodeJS.ProcessEnv,
): Pick<Approval, 'reserved'> {
  const now = readReserved(store, run.id)
  const { added, changed, removed } = changesSinceApproval(store, run.id, now)
  const moved = added.length + changed.length + removed.length > 0
  if (!now.hash && !moved) return {}
  return {
    reserved: {
      count: now.rules.length,
      ...(run.specHash && moved
        ? {
            changes: { added: added.length, changed: changed.length, removed: removed.length },
            ...(isOwnTerminal(env) ? { rules: { added, changed, removed } } : {}),
          }
        : {}),
    },
  }
}

/**
 * What the person has to know, with what only the project can tell: the metrics that nothing reads,
 * the model that each difficulty gets and the reserved checks.
 */
export function approvalFor(
  { root, store, run }: PlanContext,
  text: string,
  file: string,
  env: NodeJS.ProcessEnv,
  ready = true,
): Approval {
  const shown = approvalOf(text, file)
  // An invalid level or metric is one of the problems, which are said instead of these.
  if (!ready) return shown
  const spec = parseSpec(text)
  const { definitions } = plannedMetrics({ root, store, run }, spec)
  const unconnected = unconnectedMetrics(definitions, env, root)
  return {
    ...shown,
    ...(unconnected.length ? { unconnected } : {}),
    ...plannedDifficulty(root, store, run, spec, env),
    ...plannedReserved(store, run, env),
  }
}

/** The line wl plan approve prints first, or nothing when the spend cannot be read. */
export function plannedLine(
  spent: number | null,
  budget: number,
  split: { exploring: number; writing: number } | null = null,
  file = 'spec',
): string | null {
  // Zero means no client session recorded the plan, such as a person running wl by hand.
  if (!spent) return null
  if (split)
    return `Planned in ${count(spent)}: ${count(split.exploring)} exploring, ${split.exploring > budget ? 'over' : 'within'} its budget of ${count(budget)}, and ${count(split.writing)} writing the ${file}.`
  return `Planned in ${count(spent)} of ${count(budget)} output tokens${spent > budget ? ', over its budget' : ''}.`
}

/** Plans counted for what writing costs in a repository: recent enough to reflect its specs. */
const MEDIAN_OF = 10

/**
 * The median writing spend of the repository's latest measured plans, once there are three, so
 * a planning session knows what the write ahead of it costs here (#283).
 */
export function writingMedian(runs: readonly RunState[]): { median: number; plans: number } | null {
  const spends = runs
    .map((run) => run.planBudget?.writing)
    .filter((writing): writing is number => typeof writing === 'number' && writing > 0)
    .slice(0, MEDIAN_OF)
  if (spends.length < 3) return null
  const sorted = [...spends].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const median =
    sorted.length % 2
      ? (sorted[middle] ?? 0)
      : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
  return { median: Math.round(median), plans: spends.length }
}

/** What a document of this kind usually costs here, for whoever is about to write one. */
export const writingLine = (found: { median: number; plans: number }, file = 'spec') =>
  `Writing a ${file} here has cost a median of ${count(found.median)} over the last ${found.plans} plans.`

/**
 * `wl plan check`: what is wrong with a plan and what approving it means. Showing it is what allows
 * its approval, and it records that this text was shown.
 */
export function planCheck(args: string[], io: Io): number {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } }, CHECK_USAGE, true)
  const slug = positionals[0]
  if (!slug || positionals.length > 1) throw usageError('Name one plan.', CHECK_USAGE)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const run = soundRun(store, root, slug)
  if (!run || (run.kind !== 'change' && run.kind !== 'initiative'))
    throw noRunNamed(slug, {
      what: 'plan *',
      next: `wl plan start ${slug} "<idea>"`,
      among: listRuns(store, { repo: root }).filter(
        (run) => run.kind === 'change' || run.kind === 'initiative',
      ),
    })
  requireActiveRun(run)
  requireOwnPlan(run)
  const file = run.kind === 'initiative' ? 'PRD' : 'spec'
  const path = run.kind === 'initiative' ? initiativePath(root, run.slug) : specPath(root, run.slug)
  const text = existsSync(path) ? readFileSync(path, 'utf8') : null
  const seed = run.kind === 'initiative' ? readRunFile(store, run.id, PRD_DRAFT_HASH) : null
  // Reserving a PRD writes the skeleton before exploration. Its unchanged body spends no writing.
  const written = text !== null && (seed === null || bodyHash(parseSpec(text)) !== seed)
  const approvedSpec = () => {
    const kept = readRunFile(store, run.id, 'spec.md')
    return kept === null ? null : parseSpec(kept)
  }
  const reserved = readReserved(store, run.id)
  const found =
    written && text !== null
      ? run.kind === 'initiative'
        ? initiativeApprovalProblems(root, store, run, parseSpec(text)).problems
        : [
            ...changeApprovalProblems(root, store, run, parseSpec(text)),
            ...reservedProblems(reserved, slug, io.env),
            // A person who takes the plan over decides it, and has nothing to declare.
            ...(io.env.WHOLELOOP_HEADLESS ? undecided(run, parseSpec(text), approvedSpec()) : []),
          ]
      : []
  // With nobody there, what is not clear in a proposal is asked by wl, next to its criteria (#546).
  const asks = Boolean(
    run.criteria && io.env.WHOLELOOP_HEADLESS && found.length === 1 && found[0] === STILL_OPEN,
  )
  const problems = asks ? [] : found
  const approve: Approval | null =
    written && text !== null
      ? approvalFor(
          { root, store, run },
          text,
          run.kind === 'change' && io.env.WHOLELOOP_HEADLESS
            ? relative(io.cwd, linkedSpec(io.cwd, slug))
            : shownPath(io.cwd, path),
          io.env,
          !problems.length,
        )
      : null
  const request =
    approve && text !== null && !found.length ? { approvalHash: approvalHash(text) } : {}
  // Said here because the approval, which refuses it, is too late to fix it in the same turn.
  const changed =
    run.kind === 'change' && run.tracker && written && text !== null
      ? trackerCriteria(run.tracker, parseSpec(text)).changed
      : []
  const measures =
    run.kind === 'change' && run.tracker && written && text !== null
      ? changedMeasures(run.tracker, parseSpec(text))
      : []
  const questions =
    run.kind === 'change' && run.tracker && !run.specHash
      ? unansweredQuestions(run.tracker, readRun(store, run.id))
      : []
  const unasked =
    run.kind === 'change' && run.tracker && !run.specHash && written && text !== null
      ? unaskedChecks(run.tracker, parseSpec(text), readRun(store, run.id))
      : []
  const proposed =
    run.criteria && written && text !== null && !problems.length
      ? proposedIn(parseSpec(text)).criteria
      : []
  const itemFields = {
    ...(unasked.length ? { personChecks: unasked } : {}),
    ...(changed.length ? { changedCriteria: changed } : {}),
    ...(measures.length ? { changedMeasures: measures } : {}),
    ...(questions.length ? { openQuestions: questions } : {}),
  }
  // The review of a text comes between its check and its approval (#527).
  const reviewed = text !== null && request.approvalHash ? request.approvalHash : null
  const standingNow = reviewed ? planStanding(run.planReviews, reviewed) : null
  const held =
    standingNow && standingNow !== 'passed'
      ? io.env.WHOLELOOP_HEADLESS
        ? ['end the turn here. wl reviews the spec before its approval.']
        : nextOf(run, standingNow, run.planReviews)
      : null
  const heldNext = asks
    ? 'Next: end the turn here. wl asks the person about the criteria and what is not clear.'
    : held && [`Next: ${held[0]}`, ...held.slice(1).map((line) => `      ${line}`)].join('\n')
  const itemLines = [
    ...changedCriteriaLines(changed),
    ...changedMeasuresLines(measures),
    ...openQuestionLines(questions),
    ...unaskedCheckLines(unasked),
    ...(proposed.length
      ? [
          'The task has no acceptance criteria, so these are a proposal until somebody accepts them.',
        ]
      : []),
    ...(reviewed ? scoreLine(run.planReviews, reviewed) : []),
  ]
  const rejectProblems = () => {
    if (problems.length)
      throw new CliError(
        approvalProblemMessage(run.kind === 'initiative' ? 'initiative' : 'spec', problems),
        EXIT.negative,
        `fix each problem in the ${file} and run wl plan check ${slug} again.`,
      )
  }
  const pending = (spent: number | null): NewEvent => ({
    type: 'plan.checked',
    spent,
    budget: budgetOf(root, run),
    writeAt: PLAN_WRITE_AT,
    written,
    ...request,
    ...(!found.length && reserved.hash ? { reserved: reserved.hash } : {}),
    ...(problems.length ? { problems } : {}),
    ...(unasked.length ? { personChecks: unasked } : {}),
    ...(proposed.length ? { proposed } : {}),
  })
  // A revision opens another approval request without adding its spend to the original plan.
  if (run.phase !== 'planning') {
    if (!approve)
      throw new CliError(`The ${file} is missing.`, EXIT.refused, `write it at ${path}.`)
    const next = heldNext ?? `Next: show the person the revised ${file} and ask for approval.`
    appendEvent(store, run.id, root, pending(null))
    rejectProblems()
    if (values.json)
      printJson(io, 'wholeloop/plan-check@1', {
        run: run.id,
        slug,
        spent: null,
        budget: budgetOf(root, run),
        standing: 'unknown',
        approve,
        ...request,
        ...itemFields,
        next,
      })
    else io.out([...approvalLines(approve), ...itemLines, next].join('\n'))
    return EXIT.ok
  }
  const result = measurePlan(io, store, root, run, pending(null))
  appendEvent(store, run.id, root, pending(result.spent))
  // An invalid draft still spends the recorded session budget, but has no approval fingerprint.
  rejectProblems()
  // Once the file exists, the budget has done its work: what remains is writing (#283).
  const split = written ? splitSpend(result.spent, run.planBudget?.explored) : null
  if (split) {
    const next = heldNext ?? `Next: finish the ${file} and ask the person to approve it.`
    if (values.json) {
      printJson(io, 'wholeloop/plan-check@1', {
        run: run.id,
        slug,
        spent: result.spent,
        budget: result.budget,
        standing: standing(split.exploring, result.budget, PLAN_WRITE_AT),
        ...split,
        approve,
        ...request,
        ...itemFields,
        next,
      })
      return EXIT.ok
    }
    io.out(
      [
        `Exploring: ${count(split.exploring)} of ${count(result.budget)} output tokens${split.exploring > result.budget ? ', over budget' : ''}.`,
        `Writing so far: ${count(split.writing)}.`,
        ...(approve ? approvalLines(approve) : []),
        ...itemLines,
        next,
      ].join('\n'),
    )
    return EXIT.ok
  }
  const usual = {
    under: `Next: keep planning, and write the ${file} as soon as the person's answers are in: writing it costs about as much as everything before. Run wl plan check ${slug} after the next step.`,
    near: `Next: write the ${file} now with what is known, and ask the person only what blocks it. Read nothing more unless a criterion needs it.`,
    over: `Next: stop exploring. Finish the ${file}, put what is left under assumptions or open questions for the person, then ask for approval.`,
    unknown: `Next: keep the plan short: read only what the ${file} needs, then write it.`,
  }[result.standing]
  const next = heldNext ?? usual
  if (values.json) {
    printJson(io, 'wholeloop/plan-check@1', {
      run: run.id,
      slug,
      spent: result.spent,
      budget: result.budget,
      standing: result.standing,
      ...(result.reason ? { reason: result.reason } : {}),
      ...(approve ? { approve } : {}),
      ...request,
      ...itemFields,
      next,
    })
    return EXIT.ok
  }
  const head =
    result.spent === null
      ? `The budget of ${count(result.budget)} output tokens cannot be checked here: ${result.reason ?? 'the client keeps no records wl can read'}.`
      : `Spent: ${count(result.spent)} of ${count(result.budget)} output tokens${result.standing === 'over' ? ', over budget' : ''}.`
  io.out([head, ...(approve ? approvalLines(approve) : []), ...itemLines, next].join('\n'))
  return EXIT.ok
}
