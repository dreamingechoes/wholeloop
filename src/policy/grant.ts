// Reads the options of a grant into the policy that they describe. Giving it, showing it and trying it
// start from the same one, so that nobody tries something else than what they give.

import { LATER_POINTS, POLICY_ENDPOINTS, POLICY_POINTS } from '../contracts/policy.js'
import { chosenAuthors, requireAuthors, WRITERS } from '../factory/authors.js'
import { moveBinding } from '../factory/move.js'
import { taskBindings } from '../factory/queue.js'
import { itemBinding } from '../factory/task-now.js'
import { grantGoal } from '../goal/grant.js'
import { routineNamed } from '../maintenance/routines.js'
import { isWorkType } from '../plan/naming.js'
import { buildGate, specGate } from '../run/clients.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { defaultBranch, validBranchName } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { grantedSources } from '../signals/pass.js'
import { newRunId } from '../state/store.js'
import { EXPOSED, exposeFrom, LEARNED, learnFrom, releaseFrom } from './expose-grant.js'
import {
  keptLine,
  keptPoints,
  mergeConditions,
  mergeMethodFor,
  type mergeRulesOf,
} from './later.js'
import {
  ask,
  costDefaults,
  DAY,
  LATER_ENDS,
  laterPoints,
  type Policy,
  relativePolicyPath,
} from './policy.js'
import { reservedFrom } from './reserved-grant.js'
import { turnEnv } from './variables.js'

export const GRANT =
  'wl policy grant [--preset overnight|week] [--until planned|built|draft|ready|integrated|merged|released|exposed|learned] [--integration <branch>] [--points <list>] [--kinds <list>] [--paths <list>] [--forbid <list>] [--attempts <n>] [--max-diff <n>] [--runs <n>] [--tokens <run,day>] [--hours <run,day>] [--expires <days>] [--review person|angles] [--check-changes] [--questions person|model] [--criteria person|proposed] [--comment] [--move] [--maintain <routine>=<n>,...] [--signals <source>=<n>,...] [--goals <goal>=<n>,...] [--merges <n>] [--revert] [--expose <flag>=<percent>,...] [--follow-ups] [--iterations <n>] [--isolated|--without-walls] [--reserved] [--preview] [--json]'

/**
 * The limits that a person accepts by one name. Raising one gives more to whoever uses it next, so
 * it is as delicate as a grant.
 */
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

/** A limit from an option. Refuses zero, because a limit of zero would look like none. */
export function positiveNumber(raw: string, name: string, max = Number.MAX_SAFE_INTEGER): number {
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
    return { name, limit: positiveNumber(limit, `The number for ${name}`) }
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

/** The points that ask for a review, as the person names them. */
export const REVIEWED: readonly string[] = ['result', 'ready', 'integrate']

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

/** What the person read before they gave each later point. */
export const conditionsOf = (policy: Policy) =>
  laterPoints(policy).flatMap((point) => policy[point]?.conditions ?? [])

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
  rulesOf: typeof mergeRulesOf,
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
  const rules = rulesOf(root, io.env, branch)
  const readsTask = taskBindings(root, store).queue ? itemBinding(root, store) !== null : null
  const merge = {
    limit: positiveNumber(given.merges ?? String(given.runs), 'merges'),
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
      ? { learn: learnFrom(positiveNumber(iterations ?? '2', 'iterations'), followUps) }
      : {}),
  }
}

/** Walls are what nobody has to ask for, and living without them is what somebody has to say. */
function wallsOf(values: { isolated?: boolean; 'without-walls'?: boolean }) {
  if (values.isolated && values['without-walls'])
    throw usageError('Choose --isolated or --without-walls, and not both.', GRANT)
  return values['without-walls'] ? { withoutWalls: true as const } : { isolated: true as const }
}

/**
 * The policy that these options describe, with nothing written. `asked` is what goes between reading the
 * options and looking at what the policy would do, such as who may decide it.
 */
export function proposedPolicy(
  args: string[],
  io: Io,
  root: string,
  store: string,
  { asked, rules }: { asked(): void; rules: typeof mergeRulesOf },
) {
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
      ...{ isolated: bool, 'without-walls': bool },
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
  asked()
  const baselines =
    (!values.preset || presetName === 'overnight') &&
    (!values.tokens || !values.hours || !values.runs)
      ? costDefaults(root, store, io.env, kinds)
      : null
  const runs = positiveNumber(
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
    rules,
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
  const expiry = positiveNumber(values.expires ?? '7', 'expires', 30)
  const { queue: tasks, fingerprint: queue } = taskBindings(root, store)
  if (tasks) requireAuthors({ root, store, env: io.env }, tasks.source)
  const authors = chosenAuthors(root, store)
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
    attempts: positiveNumber(values.attempts ?? String(preset.attempts), 'attempts'),
    maxDiff: positiveNumber(values['max-diff'] ?? String(preset.maxDiff), 'max-diff'),
    runs,
    comment: values.comment === true,
    variables: turnEnv(root, store),
    ...(queue ? { queue, authors: authors.length ? authors : [WRITERS] } : {}),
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
    ...wallsOf(values),
    ...(values['check-changes'] ? { checkChanges: true } : {}),
  }
  return { policy, summary, values }
}
