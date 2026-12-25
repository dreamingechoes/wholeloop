// A grant comes from the person and is stored separately from any branch it authorizes.

import { loadRun } from '../build/context.js'
import { workingTree } from '../build/tree.js'
import { requireRoot } from '../check/command.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { POLICY_ENDPOINTS, POLICY_POINTS } from '../contracts/policy.js'
import { enoughFor, enoughLine } from '../cost/forecast.js'
import { readSamples } from '../cost/samples.js'
import { queueRules } from '../factory/choose.js'
import { cardNames, moveBinding, moveProblem } from '../factory/move.js'
import { taskBindings } from '../factory/queue.js'
import { factoryClients } from '../factory/work.js'
import { goalUseLine, goalUseOf, grantGoal } from '../goal/grant.js'
import { routineUse, useLine } from '../maintenance/grant.js'
import { routineNamed } from '../maintenance/routines.js'
import { isWorkType } from '../plan/naming.js'
import { buildGate, reviewRounds, specGate } from '../run/clients.js'
import { defaultBranch, validBranchName } from '../shared/git.js'
import { signalUseLine, signalUseOf } from '../signals/grant.js'
import { grantedSources } from '../signals/pass.js'
import { signalPreference } from '../signals/sources.js'
import { storeRoot } from '../state/location.js'
import { checkedTree } from '../state/project.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, newRunId, readRun, writeRepositoryState } from '../state/store.js'
import { grantProblem } from './angle-review.js'
import { decisionLine, personDecides } from './decision.js'
import { isolationLines, lastTrial, trialLines, tryLimits } from './isolation.js'
import {
  ask,
  costDefaults,
  DAY,
  type Policy,
  policyReach,
  policySummary,
  relativePolicyPath,
  storedPolicy,
  usageFor,
} from './policy.js'
import { specGrantProblem } from './proposal.js'
import { turnEnv, underGrant, variableLines, variablesOf } from './variables.js'

const GRANT =
  'wl policy grant [--preset overnight|week] [--until planned|built|draft|ready|integrated] [--integration <branch>] [--points <list>] [--kinds <list>] [--paths <list>] [--forbid <list>] [--attempts <n>] [--max-diff <n>] [--runs <n>] [--tokens <run,day>] [--hours <run,day>] [--expires <days>] [--review person|angles] [--questions person|model] [--criteria person|proposed] [--comment] [--move] [--maintain <routine>=<n>,...] [--signals <source>=<n>,...] [--goals <goal>=<n>,...] [--isolated] [--json]'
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
  const reach = policy ? policyReach(policy, root, io.env) : undefined
  const rounds = reviewRounds(root, store)
  const signals = (policy?.signals ?? []).map((entry) =>
    signalUseOf({ root, store }, entry, io.clock?.now() ?? Date.now()),
  )
  const goals = (policy?.goals ?? []).map((entry) =>
    goalUseOf({ root, store }, entry, io.clock?.now() ?? Date.now()),
  )
  const variables = policy
    ? variablesOf(policy, io.env, factoryClients({ root, store, io, options: {} }, policy.until))
    : undefined
  const maintenance = (policy?.maintain ?? []).map((entry) =>
    routineUse({ root, store }, entry, io.clock?.now() ?? Date.now()),
  )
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
    })
  else if (!policy) io.out('No policy for this repository. Grant one with wl policy grant.')
  else
    io.out(
      [
        `Policy ${policy.id}: ${active ? 'active' : policy.revoked ? 'revoked' : 'expired'}, expires ${policy.expiresAt}.`,
        `Endpoint: ${policy.until}${policy.integration ? ` on ${policy.integration}` : ''}. Points: ${policy.points.join(', ') || 'none'}.`,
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
  { review, points, until, integration }: Policy,
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
): string[] {
  if (!review) return []
  const counted = points.filter((point) => REVIEWED.includes(point))
  const least = Math.min(...review.angles.map(({ minimum }) => minimum))
  const problem = grantProblem(review, () => buildGate(root, store, env))
  const end =
    until === 'integrated'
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

/** Before the policy is written, so that nothing starts with one whose limits do not hold. */
async function tryBefore(policy: Policy, io: Io, root: string, store: string) {
  const clients = factoryClients({ root, store, io, options: {} }, policy.until)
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
      isolated: bool,
      json: bool,
    },
    GRANT,
  )
  const presetName = values.preset ?? 'week'
  if (presetName !== 'week' && presetName !== 'overnight')
    throw usageError('Choose overnight or week.', GRANT)
  const preset = PRESETS[presetName]
  const until = POLICY_ENDPOINTS.find((item) => item === (values.until ?? 'draft'))
  if (!until) throw usageError(`Choose an endpoint from ${POLICY_ENDPOINTS.join(', ')}.`, GRANT)
  const points = list(values.points).map(
    (value) =>
      POLICY_POINTS.find((point) => point === value) ??
      ask(`${value} stays with the person. The policy points are ${POLICY_POINTS.join(', ')}.`),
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
  const now = new Date()
  const expiry = number(values.expires ?? '7', 'expires', 30)
  const { fingerprint: queue } = taskBindings(root, store)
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
    ...(move ? { move } : {}),
    ...(maintain?.length ? { maintain } : {}),
    ...(signals.length ? { signals } : {}),
    ...(goals.length ? { goals } : {}),
    ...(review ? { review } : {}),
    ...(questions ? { questions } : {}),
    ...(criteria ? { criteria } : {}),
    ...(values.isolated ? { isolated: true } : {}),
  }
  if (values.isolated) await tryBefore(policy, io, root, store)
  writeRepositoryState(store, 'policy', root, policy)
  return show(io, root, store, values.json, enoughFor(readSamples(store).items, root, policy))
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
      const decisions = listRuns(store, { repo: root })
        .flatMap(({ slug, policyDecisions }) =>
          (policyDecisions ?? [])
            .filter(({ at }) => Date.parse(at) >= since)
            .map((item) => ({ slug, ...item })),
        )
        .sort((a, b) => a.at.localeCompare(b.at))
      if (values.json) printJson(io, 'wholeloop/policy-report@1', { ...summary, decisions })
      else
        io.out(
          [
            ...decisions.map(
              (record) =>
                `${record.slug}: ${decisionLine(record)}${record.replaced ? ` Replaced by the person: ${record.replaced}` : ''}`,
            ),
            ...(!decisions.length ? ['No decisions recorded by a policy.'] : []),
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
