// A grant comes from the person and is stored separately from any branch it authorizes.

import { loadRun } from '../build/context.js'
import { workingTree } from '../build/tree.js'
import { requireRoot } from '../check/command.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { LATER_POINTS, POLICY_ENDPOINTS, POLICY_POINTS } from '../contracts/policy.js'
import { enoughFor, enoughLine } from '../cost/forecast.js'
import { readSamples } from '../cost/samples.js'
import { queueRules } from '../factory/choose.js'
import { cardNames, moveBinding, moveProblem } from '../factory/move.js'
import { taskBindings } from '../factory/queue.js'
import { itemBinding, itemProblem } from '../factory/task-now.js'
import { factoryClients } from '../factory/work.js'
import { goalUseLine, goalUseOf, grantGoal } from '../goal/grant.js'
import { routineUse, useLine } from '../maintenance/grant.js'
import { routineNamed } from '../maintenance/routines.js'
import { isWorkType } from '../plan/naming.js'
import { buildGate, reviewRounds, specGate } from '../run/clients.js'
import { isOwnTerminal } from '../run/guard.js'
import { differenceLines, seenLines } from '../seen/words.js'
import { defaultBranch, validBranchName } from '../shared/git.js'
import { signalUseLine, signalUseOf } from '../signals/grant.js'
import { grantedSources } from '../signals/pass.js'
import { signalPreference } from '../signals/sources.js'
import { storeRoot } from '../state/location.js'
import { checkedTree } from '../state/project.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, keepGrant, newRunId, readRun, writeRepositoryState } from '../state/store.js'
import { grantProblem } from './angle-review.js'
import { decisionLine, personDecides } from './decision.js'
import { EXPOSED, exposeFrom, LEARNED, learnFrom, releaseFrom } from './expose-grant.js'
import { isolationLines, lastTrial, trialLines, tryLimits } from './isolation.js'
import {
  keptLine,
  keptPoints,
  laterLine,
  mergeConditions,
  mergeMethodFor,
  mergeRulesOf,
  mergesToday,
} from './later.js'
import {
  ask,
  costDefaults,
  DAY,
  endOf,
  LATER_ENDS,
  laterPoints,
  type Policy,
  policyReach,
  policySummary,
  relativePolicyPath,
  storedPolicy,
  usageFor,
} from './policy.js'
import { specGrantProblem } from './proposal.js'
import { reservedFrom, reservedLines, reservingOf } from './reserved-grant.js'
import { noteShown, requirePerson } from './shown.js'
import { turnEnv, underGrant, variableLines, variablesOf } from './variables.js'

const GRANT =
  'wl policy grant [--preset overnight|week] [--until planned|built|draft|ready|integrated|merged|released|exposed|learned] [--integration <branch>] [--points <list>] [--kinds <list>] [--paths <list>] [--forbid <list>] [--attempts <n>] [--max-diff <n>] [--runs <n>] [--tokens <run,day>] [--hours <run,day>] [--expires <days>] [--review person|angles] [--check-changes] [--questions person|model] [--criteria person|proposed] [--comment] [--move] [--maintain <routine>=<n>,...] [--signals <source>=<n>,...] [--goals <goal>=<n>,...] [--merges <n>] [--revert] [--expose <flag>=<percent>,...] [--follow-ups] [--iterations <n>] [--isolated] [--reserved] [--preview] [--json]'
const REVIEW = 'wl policy review <slug> [--finding "<open finding>"] [--json]'
const OVERRIDE = 'wl policy override <slug> <point> --note "<why>" [--json]'
export const PRESETS = {
  overnight: {
    attempts: 2,
    maxDiff: 150,
    runs: 2,
    tokens: { run: 16_000, day: 24_000 },
    seconds: { run: 1800, day: 7200 },
  },
  week: {
    attempts: 3,
    maxDiff: 300,
    runs: 4,
    tokens: { run: 24_000, day: 64_000 },
    seconds: { run: 3600, day: 14400 },
  },
}
/** The ends after a ready pull request, which a published `until` does not have. */
const ENDS = Object.values(LATER_ENDS)
const NAMED_LATER: readonly string[] = LATER_POINTS
const text = { type: 'string' } as const
const bool = { type: 'boolean' } as const
const list = (raw: string | undefined, fallback: string[] = []) =>
  raw === undefined
    ? fallback
    : [
        ...new Set(
          raw
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean),
        ),
      ]

function number(raw: string, name: string, max = Number.MAX_SAFE_INTEGER): number {
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < 1 || value > max)
    throw usageError(`${name} must be a positive whole number up to ${max}.`, GRANT)
  return value
}

function pair(raw: string, name: string) {
  const [run, day = run, extra] = raw.split(',')
  const factor = name === 'hours' ? 3600 : 1
  const valid = (part = '') =>
    /^\d+(?:\.\d+)?$/.test(part.trim()) &&
    Number(part) > 0 &&
    Number.isSafeInteger(Number(part) * factor)
  if (extra !== undefined || !valid(run) || !valid(day) || Number(run) > Number(day))
    throw usageError(
      `${name} needs a positive per-run and daily limit, with the daily limit at least as large.`,
      GRANT,
    )
  return { run: Number(run) * factor, day: Number(day) * factor }
}

function paths(input: string[]) {
  return input.map((path) => {
    const relative = relativePolicyPath(path)
    if (!relative) throw usageError(`Use a repository-relative path: ${path}.`, GRANT)
    return relative
  })
}

/** Names with their number for seven days, as in dependencies=2,licenses=1. */
function pairs(raw: string | undefined, what: 'routine' | 'source' | 'goal', example: string) {
  const granted = list(raw).map((part) => {
    const [name = '', limit = '', extra] = part.split('=')
    if (!name || extra !== undefined)
      throw usageError(`Give each ${what} its number for seven days, as in ${example}.`, GRANT)
    return { name, limit: number(limit, `The number for ${name}`) }
  })
  if (raw !== undefined && !granted.length)
    throw usageError(`Name a ${what} and its number for seven days, as in ${example}.`, GRANT)
  if (new Set(granted.map(({ name }) => name)).size < granted.length)
    throw usageError(`Name each ${what} once.`, GRANT)
  return granted
}

/** The routines of a grant, each pinned to the command that the person can see now. */
const routines = (raw: string | undefined, root: string, store: string): Policy['maintain'] =>
  pairs(raw, 'routine', 'dependencies=2').map(({ name, limit }) => ({
    routine: name,
    limit,
    command: routineNamed({ root, store }, name).fingerprint,
  }))

const NEEDS = {
  merge:
    'Requires the checks of the exact commit, a review by angles at its minimum, and what the repository asks for.',
  release: 'Requires a deployment that ended well.',
  expose: 'Requires every number of the step, read by a command, and every guardrail held.',
  learn: 'Requires every measure of the plan, read by a command at its last date.',
}

/** How far a policy goes here, with the points that come after a ready pull request. */
function reachOf(policy: Policy, root: string, store: string, env: NodeJS.ProcessEnv) {
  const kept = keptPoints(root, store)
  const given = laterPoints(policy)
  const left = { ...policy }
  for (const point of given) if (kept.includes(point)) delete left[point]
  const reach = policyReach(left, root, env)
  return {
    ...reach,
    points: [
      ...reach.points,
      ...given.map((point) => ({
        point,
        delegated: !kept.includes(point),
        detail: kept.includes(point) ? keptLine(point) : NEEDS[point],
      })),
    ],
  }
}

function show(
  io: Io,
  root: string,
  store: string,
  json?: boolean,
  enough?: ReturnType<typeof enoughFor>,
) {
  const summary = policySummary(store, root)
  const { active, policy, warning } = summary
  const usage = policy ? usageFor(policy, store, io.env).day : { runs: 0, tokens: 0, seconds: 0 }
  const reach = policy ? reachOf(policy, root, store, io.env) : undefined
  const rounds = reviewRounds(root, store)
  const signals = (policy?.signals ?? []).map((entry) =>
    signalUseOf({ root, store }, entry, io.clock?.now() ?? Date.now()),
  )
  const goals = (policy?.goals ?? []).map((entry) =>
    goalUseOf({ root, store }, entry, io.clock?.now() ?? Date.now()),
  )
  const variables = policy
    ? variablesOf(policy, io.env, factoryClients({ root, store, io, options: {} }, policy))
    : undefined
  const maintenance = (policy?.maintain ?? []).map((entry) =>
    routineUse({ root, store }, entry, io.clock?.now() ?? Date.now()),
  )
  const reserving = policy ? reservingOf({ root, store, env: io.env }, policy) : null
  const trial = lastTrial(store, root)
  if (json)
    printJson(io, 'wholeloop/policy@1', {
      ...summary,
      usage,
      ...(reach ? { reach } : {}),
      ...(maintenance.length ? { maintenance } : {}),
      ...(signals.length ? { signals } : {}),
      ...(goals.length ? { goals } : {}),
      ...(variables ? { variables } : {}),
      ...(enough ? { enough } : {}),
      ...(policy?.isolated && trial ? { isolation: trial } : {}),
      ...(reserving ? { reserving } : {}),
    })
  else if (!policy) io.out('No policy for this repository. Grant one with wl policy grant.')
  else
    io.out(
      [
        `Policy ${policy.id}: ${active ? 'active' : policy.revoked ? 'revoked' : 'expired'}, expires ${policy.expiresAt}.`,
        `Endpoint: ${endOf(policy)}${policy.integration ? ` on ${policy.integration}` : ''}. Points: ${[...policy.points, ...laterPoints(policy)].join(', ') || 'none'}.`,
        ...(reach
          ? [
              ...reach.points.map(
                ({ point, delegated, detail }) =>
                  `${point}: ${delegated ? 'delegated' : 'not delegated'}, ${detail}`,
              ),
              `Practical endpoint: ${reach.endpoint}.`,
            ]
          : []),
        `Kinds: ${policy.kinds.join(', ')}. Paths: ${policy.paths.join(', ')}. Forbidden: ${policy.forbid.join(', ') || 'none declared'}.`,
        `Per build: ${policy.attempts} attempts, ${policy.maxDiff} diff lines, ${policy.tokens.run} output tokens and ${policy.seconds.run}s.`,
        ...(rounds && rounds > policy.attempts
          ? [
              `A build can be reviewed ${rounds} times, and each correction is an attempt, so it stops after ${policy.attempts}. Grant --attempts ${rounds} to use every round.`,
            ]
          : []),
        `Today: ${usage.runs}/${policy.runs} runs, ${usage.tokens ?? 'unknown'}/${policy.tokens.day} output tokens and ${usage.seconds}/${policy.seconds.day}s.`,
        ...reviewLines(policy, root, store, io.env),
        ...checkChangeLines(policy),
        ...reservedLines(policy, { root, store, env: io.env }),
        ...laterLines(policy, root, store, io.clock?.now() ?? Date.now()),
        ...(policy.questions
          ? [
              'Questions of a plan: the model takes the safest answer and says so in the pull request.',
            ]
          : []),
        ...criteriaLines(policy, root, store, io.env),
        ...isolationLines(policy, root, store, io.env, io.clock?.now() ?? Date.now()),
        ...(variables ? variableLines(variables) : []),
        ...(enough ? [enoughLine(enough)] : []),
        `Tracker comments: ${policy.comment ? 'one per item' : 'off'}.`,
        ...[itemProblem(policy, root, store) ?? []].flat(),
        ...moveLines(policy, root, store),
        ...goals.map(goalUseLine),
        ...maintenance.map(useLine),
        ...signals.map((use) =>
          signalUseLine(use, signalPreference({ root, store }, 'signals-interval')),
        ),
        ...(signals.some(({ limit }) => limit)
          ? [
              'Their text comes from outside. Each correction ends in a draft, with a test that failed before it.',
            ]
          : []),
        ...(warning ? [warning] : []),
      ].join('\n'),
    )
  return EXIT.ok
}

/** The points that ask for a review, as the person names them. */
const REVIEWED: readonly string[] = ['result', 'ready', 'integrate']

/** What the person lets the angles decide. The grant keeps what they saw, and not a setting. */
function reviewFrom(
  by: string | undefined,
  points: readonly string[],
  root: string,
  store: string,
  io: Io,
): Policy['review'] {
  if (by === undefined || by === 'person') return undefined
  if (by !== 'angles') throw usageError('Choose person or angles for --review.', GRANT)
  if (!points.some((point) => REVIEWED.includes(point)))
    throw usageError(
      `--review angles needs a point that asks for a review: ${REVIEWED.join(', ')}.`,
      GRANT,
    )
  const gate = buildGate(root, store, io.env)
  if (!gate)
    throw new CliError(
      'A review by angles can count only when it has a minimum, and this repository has none.',
      EXIT.refused,
      'set it with wl config set review-minimum 10 --user, then grant the policy again.',
    )
  return { by, minimum: gate.minimum, angles: gate.angles }
}

/** The person can say beforehand that nobody will answer. The choices then are in the draft (#559). */
function questionsFrom(who: string | undefined, points: readonly string[]): Policy['questions'] {
  if (who === undefined || who === 'person') return undefined
  if (who !== 'model') throw usageError('Choose person or model for --questions.', GRANT)
  if (!points.includes('spec'))
    throw usageError('--questions model needs the point that approves a plan: spec.', GRANT)
  return who
}

/** A task without criteria can be built with nobody there. The grant keeps the minimum they saw. */
function criteriaFrom(
  who: string | undefined,
  points: readonly string[],
  root: string,
  store: string,
  io: Io,
): Policy['criteria'] {
  if (who === undefined || who === 'person') return undefined
  if (who !== 'proposed') throw usageError('Choose person or proposed for --criteria.', GRANT)
  if (!points.includes('spec'))
    throw usageError('--criteria proposed needs the point that approves a plan: spec.', GRANT)
  const gate = specGate(root, store, io.env)
  if (!gate)
    throw new CliError(
      'Criteria that wl proposes can be accepted only after a review with a minimum, and plans have none here.',
      EXIT.refused,
      'set it with wl config set plan-minimum 10 --user, then grant the policy again.',
    )
  return { by: who, minimum: gate.minimum, angles: gate.angles }
}

/** Moving a card writes in the tracker, so the grant keeps the command that the person can see now. */
function moveFrom(root: string, store: string) {
  const binding = moveBinding(root, store)
  if (!binding)
    throw new CliError(
      'There is no command to move the cards of your board.',
      EXIT.refused,
      'bind one with wl config bind tasks.move command "<command>", then grant the policy again.',
    )
  return binding.fingerprint
}

function moveLines(policy: Policy, root: string, store: string): string[] {
  if (!policy.move) return []
  const names = Object.entries(cardNames(root, store)).map(([state, name]) => `${state}: ${name}`)
  return [moveProblem(policy, root, store) ?? `Cards move to ${names.join(', ')}.`]
}

/** Reading a source runs its command, so all of them are pinned. Only the named ones start work. */
function signalsFrom(
  raw: string | undefined,
  kinds: readonly string[],
  root: string,
  store: string,
): NonNullable<Policy['signals']> {
  const sources = grantedSources({ root, store })
  const named = pairs(raw, 'source', 'app-errors=3')
  if (named.length && !kinds.includes('fix'))
    throw usageError('--signals needs fix among the kinds of work.', GRANT)
  for (const { name } of named)
    if (!sources.some(({ source }) => source === name))
      throw new CliError(
        `There is no source of signals named ${name} that the factory can read.`,
        EXIT.refused,
        `bind one with wl config bind signals.${name} command "<command>", or look at them with wl signals.`,
      )
  return sources.map((entry) => {
    const limit = named.find(({ name }) => name === entry.source)?.limit
    return limit ? { ...entry, limit } : entry
  })
}

function criteriaLines(
  { criteria }: Policy,
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
): string[] {
  if (!criteria) return []
  const problem = specGrantProblem(criteria, root, store, env)
  const least = Math.min(...criteria.angles.map(({ minimum }) => minimum))
  return [
    `Tasks without criteria: those that wl proposes are accepted once every angle of the review of the spec gives ${least} or more. A question still waits for you.`,
    ...(queueRules(root, store).incomplete === 'propose'
      ? []
      : ['wl proposes none yet. Turn it on with wl config set queue-incomplete propose.']),
    ...(problem ? [problem] : []),
  ]
}

function reviewLines(
  { review, points, until, integration, merge }: Policy,
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
): string[] {
  if (!review) return []
  const counted = points.filter((point) => REVIEWED.includes(point))
  const least = Math.min(...review.angles.map(({ minimum }) => minimum))
  const problem = grantProblem(review, () => buildGate(root, store, env))
  const end = merge
    ? 'it is merged'
    : until === 'integrated'
      ? `it is on ${integration}. Merging that branch is yours`
      : until === 'ready'
        ? 'it is ready. Merging it is yours'
        : 'its draft. Merging it is yours'
  return [
    `A review by angles counts for ${counted.join(', ').replace(/, ([^,]*)$/, ' and $1')}: ${review.angles.length} ${review.angles.length === 1 ? 'angle' : 'angles'}, minimum ${least}${least === review.minimum ? '' : ` to ${review.minimum}`}.`,
    `Nobody reads a change before ${end}.`,
    ...(problem ? [problem] : []),
  ]
}

/** What the person read before they gave each later point. */
const conditionsOf = (policy: Policy) =>
  laterPoints(policy).flatMap((point) => policy[point]?.conditions ?? [])

function laterLines(policy: Policy, root: string, store: string, now: number): string[] {
  const { merge } = policy
  const kept = keptPoints(root, store)
  return [
    ...conditionsOf(policy),
    ...(merge
      ? [`Merged by the policy today: ${mergesToday(store, root, now)} of ${merge.limit}.`]
      : []),
    ...laterPoints(policy)
      .filter((point) => kept.includes(point))
      .map(keptLine),
  ]
}

/** Said either way, because it decides whether some changes wait for the person. */
const checkChangeLines = ({ review, checkChanges }: Policy) =>
  !review
    ? []
    : [
        checkChanges
          ? 'A change that alters how it is checked: the policy accepts it after its review, and says so in the pull request.'
          : 'A change that alters how it is checked waits for you. --check-changes lets the policy accept it.',
      ]

const MERGED =
  'wl policy grant --until merged --points spec,result,ready,merge --review angles --merges 3'

/** The merge of a grant, or nothing. It is asked for twice, because nobody undoes it by accident. */
function mergeFrom(
  given: {
    /** The end of the grant, when it comes after a ready pull request. */
    end: string | undefined
    points: readonly string[]
    merges: string | undefined
    revert: boolean
    runs: number
  },
  review: Policy['review'],
  root: string,
  store: string,
  io: Io,
): Policy['merge'] {
  const named = given.points.includes('merge')
  // A person can merge and leave the rest to the policy, so a later end does not need this point.
  if (given.end !== 'merged' && !named) {
    if (given.merges === undefined && !given.revert) return undefined
    throw usageError('--merges and --revert belong to the point merge.', MERGED)
  }
  if (!given.end || !named || !given.points.includes('ready') || !review)
    throw usageError(
      'Merging needs --until merged or a later end, the points ready and merge by their names, and --review angles.',
      MERGED,
    )
  if (keptPoints(root, store).includes('merge')) return ask(keptLine('merge'))
  const branch = defaultBranch(root)
  const rules = mergeRulesOf(root, io.env, branch)
  const readsTask = taskBindings(root, store).queue ? itemBinding(root, store) !== null : null
  const merge = {
    limit: number(given.merges ?? String(given.runs), 'merges'),
    ...(given.revert ? { revert: true as const } : {}),
  }
  return {
    ...merge,
    conditions: mergeConditions(
      branch,
      merge,
      review,
      rules,
      mergeMethodFor(root, store, rules),
      readsTask,
    ),
  }
}

/** The points after the merge. Each one is named, and the end says that nobody forgot one. */
function afterMergeFrom(
  given: {
    end: string | undefined
    points: readonly string[]
    expose: string | undefined
    followUps: boolean
    iterations: string | undefined
  },
  merges: boolean,
  root: string,
  store: string,
  io: Io,
): Pick<Policy, 'release' | 'expose' | 'learn'> {
  const { end, points, expose, followUps, iterations } = given
  const moves = points.includes('expose')
  const wanted = [
    ...(end === 'released' || end === 'exposed' || end === 'learned' ? ['release'] : []),
    // A change can be measured without a rollout, or after one that the person takes further.
    ...(end === 'exposed' || (end === 'learned' && moves) ? ['expose'] : []),
    ...(end === 'learned' ? ['learn'] : []),
  ]
  const named = ['release', 'expose', 'learn'].filter((point) => points.includes(point))
  if (end !== 'learned' && (points.includes('learn') || followUps || iterations !== undefined))
    throw usageError(
      'Deciding after a release needs --until learned with the points release and learn. --follow-ups and --iterations belong to it.',
      LEARNED,
    )
  if (end === 'learned' && named.join() !== wanted.join())
    throw usageError('--until learned needs the points release and learn by their names.', LEARNED)
  if (named.join() !== wanted.join() || (expose !== undefined && !moves))
    throw usageError(
      'Releasing needs --until released with the point release. Moving a rollout needs --until exposed with release, expose and --expose <flag>=<percent>.',
      EXPOSED,
    )
  const kept = keptPoints(root, store)
  for (const point of LATER_POINTS)
    if (wanted.includes(point) && kept.includes(point)) return ask(keptLine(point))
  return {
    ...(wanted.includes('release') ? { release: releaseFrom(merges) } : {}),
    ...(wanted.includes('expose') ? { expose: exposeFrom(expose, root, store, io.env) } : {}),
    ...(wanted.includes('learn')
      ? { learn: learnFrom(number(iterations ?? '2', 'iterations'), followUps) }
      : {}),
  }
}

/** The person reads what each later point does before they give it, wherever they give it from. */
async function confirmLater(
  conditions: readonly string[],
  given: { summary: string; json: boolean | undefined },
  root: string,
  io: Io,
): Promise<void> {
  requirePerson(root, io, given.summary, 'ask the person to run it in their own terminal.')
  // A caller that reads the answer still has a person in front, who sees this before it is given.
  ;(given.json ? io.err : io.out)(conditions.join('\n'))
  if (given.json || !io.line || !isOwnTerminal(io.env)) return
  const answer = await io.line('Grant it? [y/N] ')
  if (!/^y(?:es)?$/i.test(answer?.trim() ?? ''))
    throw new CliError(
      'The policy was not granted.',
      EXIT.refused,
      'run it again when you want it.',
    )
}

/** Before the policy is written, so that nothing starts with one whose limits do not hold. */
async function tryBefore(policy: Policy, io: Io, root: string, store: string) {
  const clients = factoryClients({ root, store, io, options: {} }, policy)
  const { env } = underGrant(io, policy)
  const trial = await tryLimits({ root, store, env, clients }, io.clock?.now() ?? Date.now())
  if (trial.passed) return
  throw new CliError(
    [
      'The policy was not granted, because something got through.',
      ...trialLines(trial, 'tried just now'),
    ].join('\n'),
    EXIT.refused,
    'ask the person to correct the environment and to grant it again.',
  )
}

async function grant(args: string[], io: Io, root: string, store: string) {
  const { values } = parse(
    args,
    {
      preset: text,
      until: text,
      integration: text,
      points: text,
      kinds: text,
      paths: text,
      forbid: text,
      attempts: text,
      'max-diff': text,
      runs: text,
      tokens: text,
      hours: text,
      expires: text,
      review: text,
      questions: text,
      criteria: text,
      comment: bool,
      move: bool,
      maintain: text,
      signals: text,
      goals: text,
      merges: text,
      revert: bool,
      expose: text,
      'follow-ups': bool,
      iterations: text,
      isolated: bool,
      'check-changes': bool,
      reserved: bool,
      preview: bool,
      json: bool,
    },
    GRANT,
  )
  const presetName = values.preset ?? 'week'
  if (presetName !== 'week' && presetName !== 'overnight')
    throw usageError('Choose overnight or week.', GRANT)
  const preset = PRESETS[presetName]
  const end = ENDS.find((name) => name === values.until)
  const until = POLICY_ENDPOINTS.find(
    (item) => item === (end ? 'ready' : (values.until ?? 'draft')),
  )
  if (!until)
    throw usageError(`Choose an endpoint from ${[...POLICY_ENDPOINTS, ...ENDS].join(', ')}.`, GRANT)
  const named = list(values.points)
  const points = named
    .filter((value) => !NAMED_LATER.includes(value))
    .map(
      (value) =>
        POLICY_POINTS.find((point) => point === value) ??
        ask(
          `${value} stays with the person. The policy points are ${[...POLICY_POINTS, ...LATER_POINTS].join(', ')}.`,
        ),
    )
  const kinds = list(values.kinds, ['fix']).map((kind) => {
    if (!isWorkType(kind)) throw usageError(`Unknown work kind ${kind}.`, GRANT)
    return kind
  })
  const integration = values.integration ?? null
  if ((until === 'integrated') !== Boolean(integration))
    throw usageError('Name an integration branch only for the integrated endpoint.', GRANT)
  if (integration && (!validBranchName(root, integration) || integration === defaultBranch(root)))
    return ask('The integration branch must be a valid branch distinct from the default branch.')
  const review = reviewFrom(values.review, points, root, store, io)
  if (values['check-changes'] && !review)
    throw usageError(
      '--check-changes needs --review angles: somebody has to look at how the change is checked.',
      GRANT,
    )
  const reserved = reservedFrom(
    values.reserved === true,
    { points, until },
    { root, store, env: io.env },
    GRANT,
  )
  const questions = questionsFrom(values.questions, points)
  const criteria = criteriaFrom(values.criteria, points, root, store, io)
  const move = values.move ? moveFrom(root, store) : undefined
  const previous = storedPolicy(store, root)
  personDecides(root, io, Date.parse(previous?.changedAt ?? '') || 0)
  const baselines =
    (!values.preset || presetName === 'overnight') &&
    (!values.tokens || !values.hours || !values.runs)
      ? costDefaults(root, store, io.env, kinds)
      : null
  const runs = number(
    values.runs ??
      String(
        presetName === 'overnight' && baselines?.seconds
          ? Math.max(1, Math.floor(preset.seconds.day / baselines.seconds))
          : preset.runs,
      ),
    'runs',
  )
  const tokens = values.tokens
    ? pair(values.tokens, 'tokens')
    : baselines?.tokens
      ? { run: baselines.tokens, day: baselines.tokens * runs }
      : preset.tokens
  const seconds = values.hours
    ? pair(values.hours, 'hours')
    : baselines?.seconds
      ? { run: baselines.seconds, day: baselines.seconds * runs }
      : preset.seconds
  const merge = mergeFrom(
    {
      ...{ end, points: named, runs, merges: values.merges },
      revert: values.revert === true,
    },
    review,
    root,
    store,
    io,
  )
  const later = {
    ...(merge ? { merge } : {}),
    ...afterMergeFrom(
      {
        ...{ end, points: named, expose: values.expose, iterations: values.iterations },
        followUps: values['follow-ups'] === true,
      },
      Boolean(merge),
      ...([root, store, io] as const),
    ),
  }
  const summary = JSON.stringify([
    args.filter((arg) => arg !== '--preview' && arg !== '--json'),
    later,
  ])
  const now = new Date()
  const expiry = number(values.expires ?? '7', 'expires', 30)
  const { fingerprint: queue } = taskBindings(root, store)
  const task = itemBinding(root, store)?.fingerprint
  const maintain = routines(values.maintain, root, store)
  const signals = signalsFrom(values.signals, kinds, root, store)
  const goals = pairs(values.goals, 'goal', 'lighter-home=3').map(({ name, limit }) =>
    grantGoal({ root, store }, name, limit),
  )
  if (goals.length && !points.includes('spec'))
    throw usageError('--goals needs the point that approves a plan: spec.', GRANT)
  const allPaths = paths(list(values.paths, ['.']))
  if (!kinds.length || !allPaths.length)
    throw usageError('Name at least one work kind and one allowed path.', GRANT)
  const policy: Policy = {
    ...preset,
    root,
    id: newRunId('policy'),
    grantedAt: now.toISOString(),
    changedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + expiry * DAY).toISOString(),
    revoked: false,
    until,
    integration,
    points,
    kinds,
    paths: allPaths,
    forbid: paths(list(values.forbid)),
    tokens,
    seconds,
    attempts: number(values.attempts ?? String(preset.attempts), 'attempts'),
    maxDiff: number(values['max-diff'] ?? String(preset.maxDiff), 'max-diff'),
    runs,
    comment: values.comment === true,
    variables: turnEnv(root, store),
    ...(queue ? { queue } : {}),
    // Also without a queue, because wl looks at the tasks that it makes and at the cards that it moves.
    ...(task ? { task } : {}),
    ...(move ? { move } : {}),
    ...(maintain?.length ? { maintain } : {}),
    ...(signals.length ? { signals } : {}),
    ...(goals.length ? { goals } : {}),
    ...later,
    ...(review ? { review } : {}),
    ...(reserved ? { reserved } : {}),
    ...(questions ? { questions } : {}),
    ...(criteria ? { criteria } : {}),
    ...(values.isolated ? { isolated: true } : {}),
    ...(values['check-changes'] ? { checkChanges: true } : {}),
  }
  if (values.preview) {
    noteShown(root, io, summary)
    return preview(policy, io, root, store, values.json)
  }
  const conditions = conditionsOf(policy)
  if (conditions.length) await confirmLater(conditions, { summary, json: values.json }, root, io)
  if (values.isolated) await tryBefore(policy, io, root, store)
  writeRepositoryState(store, 'policy', root, policy)
  keepGrant(store, policy.id, policy)
  return show(io, root, store, values.json, enoughFor(readSamples(store).items, root, policy))
}

/** What a grant would let wl do. It writes no policy, so the person can read it first. */
function preview(policy: Policy, io: Io, root: string, store: string, json?: boolean) {
  const reach = reachOf(policy, root, store, io.env)
  const reserving = reservingOf({ root, store, env: io.env }, policy)
  if (json)
    printJson(io, 'wholeloop/policy@1', {
      ...{ policy, active: false, preview: true as const, reach },
      ...(reserving ? { reserving } : {}),
      usage: usageFor(policy, store, io.env).day,
    })
  else
    io.out(
      [
        'Nothing is granted yet. This is what the policy would let wl do:',
        `It ends at ${reach.endpoint}, in ${policy.expiresAt.slice(0, 10)}. Points: ${[...policy.points, ...laterPoints(policy)].join(', ') || 'none'}.`,
        `Kinds: ${policy.kinds.join(', ')}. Paths: ${policy.paths.join(', ')}. Forbidden: ${policy.forbid.join(', ') || 'none declared'}.`,
        `For each change: ${policy.attempts} attempts, ${policy.maxDiff} changed lines, ${policy.tokens.run} output tokens and ${policy.seconds.run}s.`,
        `For each day: ${policy.runs} runs, ${policy.tokens.day} output tokens and ${policy.seconds.day}s.`,
        ...reviewLines(policy, root, store, io.env),
        ...checkChangeLines(policy),
        ...reservedLines(policy, { root, store, env: io.env }),
        ...conditionsOf(policy),
        'To give it, run the same command without --preview.',
      ].join('\n'),
    )
  return EXIT.ok
}

export const policyCommand: Command = {
  summary: 'Grant, inspect or revoke a repository policy',
  usage: [
    GRANT,
    'wl policy show|revoke [--json]',
    'wl policy extend [--expires <days>] [--json]',
    'wl policy report [--since <date>] [--json]',
    REVIEW,
    OVERRIDE,
  ],
  async run(args, io) {
    const [sub, ...rest] = args
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    if (sub === 'grant') return grant(rest, io, root, store)
    if (sub === 'show')
      return show(io, root, store, parse(rest, { json: bool }, 'wl policy show').values.json)
    if (sub === 'report') {
      const { values } = parse(
        rest,
        { json: bool, since: text },
        'wl policy report [--since <date>]',
      )
      const since = values.since ? Date.parse(values.since) : 0
      if (!Number.isFinite(since))
        throw usageError('Use an ISO date for --since.', 'wl policy report [--since <date>]')
      const summary = policySummary(store, root)
      const runs = listRuns(store, { repo: root })
      const decisions = runs
        .flatMap(({ slug, policyDecisions }) =>
          (policyDecisions ?? [])
            .filter(({ at }) => Date.parse(at) >= since)
            .map((item) => ({ slug, ...item })),
        )
        .sort((a, b) => a.at.localeCompare(b.at))
      const later = runs
        .flatMap(({ slug, laterDecisions }) =>
          (laterDecisions ?? [])
            .filter(({ at }) => Date.parse(at) >= since)
            .map((item) => ({ slug, ...item })),
        )
        .sort((a, b) => a.at.localeCompare(b.at))
      // What a person did by themselves is not something that a policy answers for.
      const changed = runs.flatMap(({ slug, seen = [], policyDecisions, laterDecisions }) => {
        const own = policyDecisions || laterDecisions
        const recent = seen.filter(({ at }) => Date.parse(at) >= since)
        return own && recent.length ? [{ slug, seen: recent }] : []
      })
      const seen = changed.flatMap(({ slug, seen }) => seen.map((one) => ({ slug, seen: one })))
      if (values.json)
        printJson(io, 'wholeloop/policy-report@1', {
          ...{ ...summary, decisions },
          ...(later.length ? { later } : {}),
          ...(seen.length ? { seen } : {}),
        })
      else
        io.out(
          [
            ...differenceLines(changed),
            ...decisions.map(
              (record) =>
                `${record.slug}: ${decisionLine(record)}${record.replaced ? ` Replaced by the person: ${record.replaced}` : ''}`,
            ),
            ...later.map(
              (record) =>
                `${record.slug}: ${laterLine(record)}${record.replaced ? ` Replaced by the person: ${record.replaced}` : ''}`,
            ),
            ...changed.flatMap(({ slug, seen }) =>
              seenLines(seen).map((line) => `${slug}: ${line}`),
            ),
            ...(!decisions.length && !later.length ? ['No decisions recorded by a policy.'] : []),
            ...(summary.warning ? [summary.warning] : []),
          ].join('\n'),
        )
      return EXIT.ok
    }
    if (sub === 'extend' || sub === 'revoke') {
      const { values } = parse(
        rest,
        { json: bool, ...(sub === 'extend' ? { expires: text } : {}) },
        `wl policy ${sub}`,
      )
      const prior = storedPolicy(store, root) ?? ask('There is no policy for this repository.')
      personDecides(root, io, Date.parse(prior.changedAt))
      const now = new Date()
      if (sub === 'extend' && prior.revoked) return ask('A revoked policy needs a new grant.')
      writeRepositoryState(store, 'policy', root, {
        ...prior,
        changedAt: now.toISOString(),
        ...(sub === 'revoke'
          ? { revoked: true }
          : {
              expiresAt: new Date(
                now.getTime() +
                  number(typeof values.expires === 'string' ? values.expires : '7', 'expires', 30) *
                    DAY,
              ).toISOString(),
            }),
      })
      return show(io, root, store, values.json)
    }
    if (sub === 'review' || sub === 'override') {
      const {
        values,
        positionals: [slug, point, ...extra],
      } = parse(
        rest,
        { json: bool, finding: text, note: text },
        sub === 'review' ? REVIEW : OVERRIDE,
        true,
      )
      if (!slug || extra.length || (sub === 'review' && point))
        throw usageError('Name one build.', sub === 'review' ? REVIEW : OVERRIDE)
      const { run, work } = loadRun(io, slug, sub === 'review' ? REVIEW : OVERRIDE)
      const events = readRun(store, run.id)
      if (sub === 'override') {
        const selected = POLICY_POINTS.find((item) => item === point)
        const prior = run.policyDecisions
          ?.filter((item) => item.point === selected && !item.replaced)
          .at(-1)
        if (!selected || !prior || !values.note?.trim())
          return ask('Name a recorded policy decision and the person’s reason to replace it.')
        personDecides(root, io, Date.parse(prior.at))
        appendEvent(store, run.id, root, {
          type: 'policy.overridden',
          point: selected,
          note: values.note.trim(),
        })
        return show(io, root, store, values.json)
      }
      const heard = personDecides(root, io, Date.parse(events.at(-1)?.at ?? '') || 0)
      const tree = workingTree(work)
      if (!run.lastCheck?.passed || !checkedTree(run.lastCheck, tree))
        return ask('Run the checks on this tree before recording its review.')
      const review = {
        tree,
        findings: values.finding?.trim() ? [values.finding.trim()] : [],
        heard,
      }
      appendEvent(store, run.id, root, { type: 'policy.reviewed', review })
      if (values.json) printJson(io, 'wholeloop/policy-review@1', { slug, run: run.id, review })
      else
        io.out(
          `Review for ${tree}: ${review.findings.length ? 'open finding recorded' : 'no open finding recorded'}.`,
        )
      return EXIT.ok
    }
    throw usageError('Choose grant, show, extend, revoke, review, override or report.', GRANT)
  },
}
