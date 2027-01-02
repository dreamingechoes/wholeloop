// Resolve the person's grant and budget from the repository's recorded work (#338).
import { homedir } from 'node:os'
import { normalize, sep } from 'node:path'
import { CONFIG_PATH, configSource, PROJECT_CONFIG, readConfig } from '../check/config.js'
import {
  LATER_POINTS,
  type policyDecision,
  policyGrant,
  type policyPoint,
} from '../contracts/policy.js'
import type { Value } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import { costReport } from '../cost/report.js'
import { runSteps } from '../cost/steps.js'
import { repositoryFile } from '../rules/files.js'
import { repositoryPreferences, ruleDocuments } from '../rules/inventory.js'
import { APPROVAL_DEFAULT, declarations, USER_CONFIG } from '../rules/order.js'
import { CliError, EXIT } from '../shared/errors.js'
import { HEADLESS } from '../shared/headless.js'
import type { Io } from '../shared/io.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { readGrant, readRepositoryState, readRun } from '../state/store.js'
import { laterVersion } from '../state/written-by.js'

export type Policy = Value<typeof policyGrant>
export type Point = Value<typeof policyPoint>
export type PolicyDecision = Value<typeof policyDecision>
export const DAY = 86_400_000
export { HEADLESS }

/** Refuse because only the person can go on. It never returns. */
export const ask = (message: string): never => {
  throw new CliError(message, EXIT.refused, 'ask the person to decide, or to change the policy.')
}

/** Approving a plan and showing it to a team are two decisions, and the second is never delegated. */
export const personPublishes = (): never => {
  throw new CliError(
    'Only the person decides to publish a plan. A policy or a headless turn cannot.',
    EXIT.refused,
    'ask the person to run wl plan publish <initiative> in a session of their own.',
  )
}

/** The team sees a board, so nobody creates one on behalf of the person. */
export const personCreatesBoard = (): never => {
  throw new CliError(
    'Only the person decides to create or update a board. A policy or a headless turn cannot.',
    EXIT.refused,
    'ask the person to run wl learn <slug> --board in a session of their own.',
  )
}

/** Anybody who uses the product can write the text of an error, so it never starts work by itself. */
export const personStartsFix = (): never => {
  throw new CliError(
    'Only the person decides to start a fix from an error. A policy or a headless turn cannot.',
    EXIT.refused,
    'ask the person to run wl plan start with --error in a session of their own.',
  )
}

/** A signal can hold the words of strangers, so a turn of a model never decides about one (#551). */
export const personStartsSignal = (): never => {
  throw new CliError(
    'Only the person decides what is done with a signal. A headless turn cannot.',
    EXIT.refused,
    'ask the person to run it in a session of their own.',
  )
}

/**
 * The last grant, also when it ended or was revoked. Use `activePolicy` to decide something. One of
 * another repository or that cannot be read is null.
 */
export function storedPolicy(store: string, root: string): Policy | null {
  return readPolicy(store, root).policy
}

/** The policy of this repository as it is stored, or why what is there cannot be used as one. */
export function readPolicy(
  store: string,
  root: string,
): { policy: Policy | null; problem?: string } {
  let value: unknown
  try {
    value = readRepositoryState(store, 'policy', root)
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    return { policy: null, problem: code ? `it cannot be opened (${code})` : 'it is not JSON' }
  }
  if (matches(policyGrant, value) && (value as Policy).root === root)
    return { policy: value as Policy }
  if (value === null) return { policy: null }
  const later = laterVersion(store)
  return {
    policy: null,
    problem: later
      ? `wl ${later} wrote it, and this one is older`
      : 'it does not have what a policy has',
  }
}

/** What the person reads of a policy that cannot be used. Nothing of it counts until they give another one. */
export const policyProblem = (store: string, root: string): string | undefined => {
  const { problem } = readPolicy(store, root)
  return problem && `The policy cannot be read: ${problem}. Nothing is allowed without it.`
}

/**
 * What the policy with this id allowed, also when another one took its place. Null for one from
 * before grants were kept.
 */
export function grantNamed(store: string, root: string, id: string): Policy | null {
  const kept = readGrant(store, id)
  if (matches(policyGrant, kept)) return kept as Policy
  const now = storedPolicy(store, root)
  return now?.id === id ? now : null
}

/** Nobody was asked whether its turns can work as the person, so it does not decide it for them. */
export const beforeWalls = ({
  isolated,
  withoutWalls,
}: Pick<Policy, 'isolated' | 'withoutWalls'>) => !isolated && !withoutWalls

/** What the person reads once about a policy from before walls were needed. */
export const wallsText = ({ id }: Pick<Policy, 'id'>) =>
  `Policy ${id} is from before a policy needed walls for its turns, so it starts nothing. What is open waits. Grant another one with wl policy grant, or with --without-walls if its turns can reach what you can.`

/** The same words wherever a person looks at the work of a policy. */
export const WITHOUT_WALLS =
  'Its turns work without walls: on this computer, as you, with everything that you can read and reach.'

/** The last grant, whether it counts now, and a warning when it is about to end. */
export function policySummary(store: string, root: string, now = Date.now()) {
  const policy = storedPolicy(store, root)
  const remaining = policy ? Date.parse(policy.expiresAt) - now : 0
  const active = Boolean(policy && !policy.revoked && remaining > 0 && !beforeWalls(policy))
  return {
    policy,
    active,
    ...(policy && active && remaining <= DAY
      ? { warning: `Policy ${policy.id} expires within 24 hours (${policy.expiresAt}).` }
      : {}),
    ...(policy && !policy.revoked && remaining > 0 && beforeWalls(policy)
      ? { warning: wallsText(policy) }
      : {}),
  }
}

/** The grant that counts at this moment, or a refusal that says why there is none. */
export function activePolicy(store: string, root: string, now = Date.now()): Policy {
  const policy = storedPolicy(store, root)
  if (!policy) return ask(policyProblem(store, root) ?? 'There is no policy for this repository.')
  if (policy.revoked) return ask(`Policy ${policy.id} was revoked.`)
  if (Date.parse(policy.expiresAt) <= now) return ask(`Policy ${policy.id} expired.`)
  if (beforeWalls(policy)) return ask(wallsText(policy))
  return policy
}

/** How the end of a policy is called when its last point comes after a ready pull request. */
export const LATER_ENDS = {
  merge: 'merged',
  release: 'released',
  expose: 'exposed',
  learn: 'learned',
} as const
type Later = Pick<Policy, (typeof LATER_POINTS)[number]>

/** The points after a ready pull request that this grant has, in their order. */
export const laterPoints = (policy: Later) => LATER_POINTS.filter((point) => policy[point])

/** Where a policy ends, with the names of the later points, which `until` does not know. */
export const endOf = (policy: Later & Pick<Policy, 'until'>): string => {
  const last = laterPoints(policy).at(-1)
  return last ? LATER_ENDS[last] : policy.until
}

/** What no person wrote ends at a draft, however far the policy reaches for the work of the queue. */
export const policyForRun = (
  policy: Policy,
  run: Pick<RunState, 'maintenance' | 'signal'>,
): Policy => {
  if (
    !(run.maintenance || run.signal) ||
    (policy.until !== 'ready' && policy.until !== 'integrated')
  )
    return policy
  const { merge: _merge, release: _release, expose: _expose, learn: _learn, ...rest } = policy
  return {
    ...rest,
    until: 'draft',
    integration: null,
    points: policy.points.filter((point) => point !== 'ready' && point !== 'integrate'),
  }
}

/**
 * What each run cost, read from the sessions of the clients. It reads many files, so name the runs
 * with `selected` when a few are enough.
 */
export function projectCosts(
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
  selected?: ReadonlySet<string>,
) {
  const runs = listRuns(store, { repo: root })
  const events = new Map(runs.map((run) => [run.id, readRun(store, run.id)]))
  const steps = new Map([...events].map(([id, log]) => [id, runSteps(log)]))
  const context = { root, env, home: env.HOME || homedir() }
  return runs
    .filter((run) => !selected || selected.has(run.id))
    .map((run) => {
      const log = events.get(run.id) ?? []
      const report = costReport(run, context, steps)
      // A refusal belongs to a turn that is measured on its own, so it leaves no other cost to find.
      const attended = log.some(({ session, type }) => session && type !== 'headless.refused')
      const stepsMeasured = report.steps.every(({ tokens, sessions }) => tokens || !sessions.length)
      const measuredOutput =
        stepsMeasured && (report.total.tokens || !attended)
          ? (report.total.tokens?.output ?? 0)
          : null
      const turns = run.headless?.turns ?? []
      const turnOutput = turns.reduce((sum, { tokens }) => sum + (tokens ?? 0), 0)
      const output = turns.some(({ tokens }) => tokens === null)
        ? null
        : // The step's session is known to hold no usage, and the turn already counts all it had.
          measuredOutput === null && attended && !turns.some(({ allowance }) => allowance)
          ? null
          : Math.max(measuredOutput ?? 0, turnOutput)
      const turnSeconds = turns.reduce((sum, { seconds }) => sum + seconds, 0)
      const opened = log[0]?.at ?? run.updatedAt
      const elapsed = Math.max(
        0,
        Math.ceil((Date.parse(run.updatedAt) - Date.parse(opened)) / 1000),
      )
      return {
        run,
        opened,
        output: turns.length ? output : measuredOutput,
        seconds: run.headless ? turnSeconds : Math.max(elapsed, report.total.seconds),
      }
    })
}

function median(values: number[]) {
  values.sort((a, b) => a - b)
  const middle = Math.floor(values.length / 2)
  return !values.length
    ? null
    : ((values[middle] ?? 0) +
        (values.length % 2 ? (values[middle] ?? 0) : (values[middle - 1] ?? 0))) /
        2
}

/**
 * The limits to propose: twice what a change usually costs here, for the cheapest kind that the
 * policy allows. Null when nothing was measured.
 */
export function costDefaults(
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
  kinds: Policy['kinds'],
) {
  const complete = projectCosts(root, store, env).filter(
    ({ run }) => run.pr && kinds.includes(run.workType),
  )
  const byKind = (values: (item: (typeof complete)[number]) => number | null) =>
    kinds.flatMap((kind) => {
      const sample = complete
        .filter(({ run }) => run.workType === kind)
        .flatMap((run) => {
          const measured = values(run)
          return measured !== null && measured > 0 ? [measured] : []
        })
      const middle = median(sample)
      return middle === null ? [] : [Math.ceil(middle * 2)]
    })
  const tokens = byKind(({ output }) => output)
  const seconds = byKind((run) => run.seconds)
  return {
    tokens: tokens.length ? Math.min(...tokens) : null,
    seconds: seconds.length ? Math.min(...seconds) : null,
  }
}

/** Whether a run counts towards a UTC day's allowance. */
export const activeOn = (run: RunState, date: string) =>
  Boolean(
    run.headless?.started.startsWith(date) ||
      run.headless?.turns.some(({ at }) => at.startsWith(date)) ||
      run.policyDecisions?.some(({ at }) => at.startsWith(date)),
  )

/**
 * What was used today and what this run used. One turn without a known cost makes the sum null, so
 * that nobody takes it for less than it was.
 */
export function usageFor(
  policy: Policy,
  store: string,
  env: NodeJS.ProcessEnv,
  current?: RunState,
  now = Date.now(),
) {
  const date = new Date(now).toISOString().slice(0, 10)
  const roster = listRuns(store, { repo: policy.root }).filter(
    (run) => run.id === current?.id || activeOn(run, date),
  )
  const items = projectCosts(policy.root, store, env, new Set(roster.map(({ id }) => id)))
  const currentCost = items.find(({ run }) => run.id === current?.id)
  const daily = items.flatMap((item) => {
    const { run } = item
    if (!run.headless) return [item]
    const turns = run.headless.turns.filter(({ at }) => at.startsWith(date))
    if (!turns.length && !run.headless.started.startsWith(date)) return []
    return [
      {
        ...item,
        output: turns.some(({ tokens }) => tokens === null)
          ? null
          : turns.reduce((sum, { tokens }) => sum + (tokens ?? 0), 0),
        seconds: turns.reduce((sum, { seconds }) => sum + seconds, 0),
      },
    ]
  })
  return {
    day: {
      runs: daily.length,
      tokens: daily.some(({ output }) => output === null)
        ? null
        : daily.reduce((sum, { output }) => sum + (output ?? 0), 0),
      seconds: daily.reduce((sum, item) => sum + item.seconds, 0),
    },
    current: { tokens: currentCost ? currentCost.output : 0, seconds: currentCost?.seconds ?? 0 },
  }
}

/** The use, or a refusal when a limit was reached. */
export function applyBudget(policy: Policy, store: string, env: NodeJS.ProcessEnv, run?: RunState) {
  const usage = usageFor(policy, store, env, run)
  const problem = budgetProblem(policy, usage, !run)
  if (problem) ask(problem)
  return usage
}

/** Whether a refusal only says that nothing is left to spend. wl refuses its own commands with it. */
export const budgetRefusal = (message: string) =>
  /^The (?:run|day) reached its \d+(?: output token|s time) limit\.$|^The daily run limit is \d+\.$/.test(
    message,
  )

/** The first limit that was reached, or null. A cost that is not known counts as a limit. */
export function budgetProblem(
  policy: Pick<Policy, 'runs' | 'tokens' | 'seconds'>,
  { current, day }: ReturnType<typeof usageFor>,
  starting: boolean,
) {
  if (day.runs > policy.runs || (starting && day.runs >= policy.runs))
    return `The daily run limit is ${policy.runs}.`
  if (current.tokens === null || day.tokens === null)
    return 'The recorded output token cost is unavailable.'
  if (current.tokens >= policy.tokens.run)
    return `The run reached its ${policy.tokens.run} output token limit.`
  if (day.tokens >= policy.tokens.day)
    return `The day reached its ${policy.tokens.day} output token limit.`
  if (current.seconds >= policy.seconds.run)
    return `The run reached its ${policy.seconds.run}s time limit.`
  if (day.seconds >= policy.seconds.day)
    return `The day reached its ${policy.seconds.day}s time limit.`
  return null
}

/**
 * A path of a policy, clean and inside the repository, or null. One that could go out is not
 * corrected, because it would then mean another folder.
 */
export function relativePolicyPath(path: string): string | null {
  if (
    !path ||
    path.startsWith('/') ||
    path.includes('\\') ||
    /[\0\r\n]/.test(path) ||
    path.split('/').includes('..')
  )
    return null
  return normalize(path).split(sep).join('/').replace(/\/$/, '') || '.'
}

/**
 * What the documents of the repository keep from any policy: who approves and which paths are
 * closed. A rule that cannot be understood closes everything.
 */
export function restrictions(root: string, env: NodeJS.ProcessEnv) {
  const sources = ruleDocuments(root, env)
  const requiring = sources.flatMap(({ file }) => {
    const level = declarations(repositoryFile(root, file) ?? '').get('approvals')
    return level === 'spec' || level === 'spec-and-result' ? [{ file, value: level }] : []
  })
  const { file: source, value } = repositoryPreferences(root, env).approvals
  if (value !== 'none' && ![APPROVAL_DEFAULT, USER_CONFIG].includes(source))
    requiring.push({ file: source, value })
  const documents = sources.flatMap(({ file }) => {
    const line = /^ {0,3}(?:[-*] )?Policy forbidden paths: `([^`]+)`\.?\s*$/im.exec(
      repositoryFile(root, file) ?? '',
    )
    return line?.[1]
      ? [{ file, paths: line[1].split(',').map((part) => relativePolicyPath(part.trim()) ?? '.') }]
      : []
  })
  const file = readConfig(root)?.policyForbid
  if (file !== undefined)
    documents.push({
      file: configSource(root, 'policyForbid'),
      paths: Array.isArray(file)
        ? file.map((part) => (typeof part === 'string' ? (relativePolicyPath(part) ?? '.') : '.'))
        : ['.'],
    })
  return {
    approval: requiring.find(({ value }) => value === 'spec-and-result') ?? requiring[0] ?? null,
    documents,
  }
}

/**
 * What the documents of the repository keep from the policy, for a person. Empty without a policy.
 */
export function restrictionLines(root: string, io: Io) {
  if (!storedPolicy(storeRoot(io.env), root)) return []
  const { approval, documents } = restrictions(root, io.env)
  return [
    ...(approval
      ? [
          `Policy: ${approval.file} keeps ${approval.value === 'spec' ? 'spec approval' : 'spec and result approval'} with the person.`,
        ]
      : []),
    ...documents.map(({ file, paths }) => `Policy: ${file} forbids ${paths.join(', ')}.`),
  ]
}

/**
 * The document that keeps this point with the person, or null. What a repository asks for is
 * stronger than the grant of one person.
 */
export function approvalRestriction(
  root: string,
  env: NodeJS.ProcessEnv,
  point: Point | 'draft' | 'build',
) {
  if (point !== 'spec' && point !== 'result') return null
  return pointRestriction(restrictions(root, env).approval, point)
}

function pointRestriction(approval: ReturnType<typeof restrictions>['approval'], point: Point) {
  return approval &&
    (point === 'spec' || (point === 'result' && approval.value === 'spec-and-result'))
    ? approval
    : null
}

/** Which points the policy can decide here in practice, and why it cannot decide the others. */
export function policyReach(policy: Policy, root: string, env: NodeJS.ProcessEnv) {
  const endpoint = ['planned', 'built', 'draft', 'ready', 'integrated'].indexOf(policy.until)
  const minimum = { spec: 0, result: 1, ready: 3, integrate: 4 }
  const approval = restrictions(root, env).approval
  const points = policy.points.map((point) => {
    const rule = pointRestriction(approval, point)
    if (rule)
      return {
        point,
        delegated: false,
        detail: `${rule.file} sets approvals to ${rule.value}. To delegate it, ${[CONFIG_PATH, PROJECT_CONFIG].includes(rule.file) ? 'run wl config set approvals none' : `change the rule in ${rule.file}`}, or remove the point.`,
      }
    if (endpoint < minimum[point])
      return { point, delegated: false, detail: `The grant ends at ${policy.until}.` }
    if (point === 'ready' || point === 'result')
      return {
        point,
        delegated: true,
        detail: policy.review
          ? 'Requires passing checks and a review by angles at its minimum, or your clear wl policy review.'
          : 'Requires passing checks and a clear wl policy review.',
      }
    if (point === 'spec')
      return {
        point,
        delegated: true,
        detail: `Requires a checked spec preserving the tracker item’s criteria${policy.criteria ? ', or those that wl proposed once their review reaches its minimum' : ''}.`,
      }
    return {
      point,
      delegated: true,
      detail: 'Requires reviewed ready work on the granted integration branch.',
    }
  })
  // With the angles, nothing waits for the person at a point that the grant delegates.
  const review = policy.review ? [] : ['your wl policy review']
  const dependencies = []
  if (!policy.points.includes('spec') || pointRestriction(approval, 'spec'))
    dependencies.push('your spec approval')
  if (
    endpoint >= 1 &&
    (pointRestriction(approval, 'result') ||
      (repositoryPreferences(root, env).approvals.value === 'spec-and-result' &&
        !policy.points.includes('result')))
  )
    dependencies.push('your result approval')
  if (
    endpoint >= 1 &&
    repositoryPreferences(root, env).approvals.value === 'spec-and-result' &&
    policy.points.includes('result') &&
    !pointRestriction(approval, 'result')
  )
    dependencies.push(...review)
  if (endpoint >= 3)
    dependencies.push(...(policy.points.includes('ready') ? review : ['your ready decision']))
  if (endpoint === 4 && !policy.points.includes('integrate'))
    dependencies.push('your integration decision')
  return {
    points,
    endpoint: `${endOf(policy)}${dependencies.length ? ` after ${[...new Set(dependencies)].join(' and ')}` : ''}`,
  }
}
