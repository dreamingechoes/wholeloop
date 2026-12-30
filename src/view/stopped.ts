// What a person needs to decide about work that stopped or waits for them (#687): one reason first, how
// it was before, the lines of it, what is left and what wl accepts now. A part that the record cannot
// give is named instead of filled.
import { homedir } from 'node:os'
import { readFailure } from '../build/check-output.js'
import { ignoredLine, unsettledText } from '../build/exact.js'
import { testPaths } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { conventionsIn } from '../check/conventions.js'
import { matchesTestPath } from '../check/test-paths.js'
import { duration, takenByFactory } from '../factory/escalation.js'
import { criterionLines, parseCriterion } from '../plan/criteria.js'
import { parseSpec } from '../plan/spec.js'
import type { Policy, usageFor } from '../policy/policy.js'
import { choicesFor } from '../review/gate.js'
import { isQuestion } from '../run/reply.js'
import { aimedAt } from '../shared/aimed.js'
import { count } from '../shared/count.js'
import { withoutSecrets } from '../shared/secrets.js'
import { pendingGate } from '../state/areas/rounds.js'
import type { RunEvent } from '../state/events.js'
import { momentOf } from '../state/moment.js'
import type { RunState } from '../state/run-state.js'
import type { Attention } from '../status/attention.js'
import type { ViewWork } from './report.js'
import { changedPaths, linesAt, type Place, placeIn } from './where.js'

type Ask = NonNullable<ViewWork['ask']>
type Parts = Pick<
  Ask,
  'reason' | 'before' | 'where' | 'files' | 'left' | 'can' | 'others' | 'unknown'
>
type Reason = NonNullable<Ask['reason']>
type Can = NonNullable<Ask['can']>[number]

/** What the policy of the project still lets its work use. Reading it takes time, so it is asked late. */
export interface Allowed {
  policy: Policy | null
  active: boolean
  /** Null when it cannot be read. */
  usage(run: RunState): ReturnType<typeof usageFor> | null
}
interface StoppedInput {
  store: string
  env: NodeJS.ProcessEnv
  state: RunState
  events: readonly RunEvent[]
  document: string
  attention: Attention
  /** What the page asks and offers without these parts. */
  asked: Ask
  allowed: Allowed
}
/** A reason with what is needed to look further into it. */
interface Cause extends Reason {
  /** Its name in the results of an attempt. */
  key?: string
  /** The text that can name a place. */
  said?: string
  place?: Place
  tree?: string | undefined
}

const PRINTED = 12
const FILES = 20
const OTHERS = 8
type Check = Extract<RunEvent, { type: 'check.recorded' }>

const checksIn = (events: readonly RunEvent[]) =>
  events.filter((event): event is Check => event.type === 'check.recorded')

/** How the plan says that a criterion is checked. */
function checkOf(document: string, text: string): string | undefined {
  const lines = criterionLines(parseSpec(document).sections.get('Acceptance criteria') ?? '')
  const check = lines
    .map((line) => parseCriterion(line))
    .find((criterion) => criterion?.text === text)?.checks[0]
  if (!check || check.kind === 'person') return undefined
  return `${check.kind} "${check.kind === 'test' ? check.name : check.command}"`
}

/** Everything that was wrong in the last attempt, what the plan asks for first. */
function failures({ store, state, document }: StoppedInput): Cause[] {
  const last = state.lastCheck
  if (!last || last.passed) return []
  const kept = readFailure(store, state.id, last)
  const printed = kept?.checks.flatMap(({ lines }) => lines) ?? []
  const attempt = { number: last.attempt, ...(state.limit ? { of: state.limit } : {}) }
  const { tree } = last
  const criteria = (last.criteria ?? []).flatMap(({ text, status, evidence }): Cause[] => {
    if (status !== 'failed') return []
    const [now = '', ...rest] = evidence.split('\n')
    const check = checkOf(document, text)
    // The output of the whole check can start with other tests.
    const name = /^test "(.*)"$/.exec(check ?? '')?.[1]
    const from = name ? printed.findIndex((line) => line.includes(name)) : -1
    const lines = (rest.length ? rest : printed.slice(Math.max(0, from))).slice(0, PRINTED)
    return [
      {
        ...{ kind: 'criterion', state: 'not met', text, now: now.replace(/:$/, ''), attempt },
        ...(check ? { check } : {}),
        ...(lines.length ? { lines } : {}),
        ...{ key: text, said: [evidence, ...lines].join('\n'), tree },
      },
    ]
  })
  const checks = last.checks.flatMap(({ name, passed }): Cause[] => {
    // A criterion already says it, in the words of the person.
    if (passed || criteria.some(({ now }) => now?.endsWith(` in ${name}`))) return []
    const lines = kept?.checks.find((check) => check.name === name)?.lines.slice(0, PRINTED) ?? []
    return [
      {
        ...{ kind: 'check', state: 'failed', text: `The check ${name} failed.`, attempt },
        ...(lines.length ? { lines } : {}),
        ...{ check: name, key: name, said: lines.join('\n'), tree },
      },
    ]
  })
  const rules = (last.reserved?.failed ?? []).map(
    (rule): Cause => ({
      ...{ kind: 'rule', state: 'not met', text: rule, attempt, key: rule, tree },
      now: 'A check that the builder did not see failed.',
    }),
  )
  return [
    ...criteria,
    ...checks,
    ...rules,
    ...(last.sensitivityProblem
      ? [
          {
            ...{ kind: 'check' as const, state: 'failed' as const, attempt, tree },
            ...{ text: 'Nothing shows what its tests say without the change.' },
            now: last.sensitivityProblem,
          },
        ]
      : []),
    ...(last.ignored?.needed
      ? [
          {
            ...{ kind: 'check' as const, state: 'failed' as const, attempt, tree },
            ...{ text: 'It needs a file that Git ignores.', now: ignoredLine(last.ignored) },
          },
        ]
      : []),
    ...(last.goal && last.goal.result !== 'gain'
      ? [
          {
            ...{ kind: 'check' as const, state: 'not met' as const, attempt, tree },
            text: 'It does not help its goal.',
          },
        ]
      : []),
  ]
}

/** What the last review left open. */
function findings({ state }: StoppedInput): Cause[] {
  const review = pendingGate(state)?.reviews.at(-1)
  if (!review || review.passed) return []
  return review.findings.map((finding): Cause => {
    const score = review.scores.find(({ angle }) => angle === finding.angle)
    return {
      ...{
        kind: 'finding',
        state: 'to correct',
        text: review.qa ? (finding.note.split('\nCommand:')[0] ?? finding.note) : finding.note,
        tree: review.tree,
      },
      ...(score && score.score !== null
        ? { now: `${score.angle} gives ${score.score} of 10, and needs ${score.minimum}.` }
        : {}),
      place: { file: finding.file, line: finding.line },
    }
  })
}

const unable = ({ state }: StoppedInput): Cause[] =>
  state.unsettled
    ? [
        {
          ...{ kind: 'cannot run', state: 'could not run', key: 'unsettled' },
          ...{ text: 'The checks have no result.', now: unsettledText(state.unsettled) },
        },
      ]
    : (state.unable ?? []).map(({ name, reason }) => ({
        ...{ kind: 'cannot run', state: 'could not run', check: name, key: name },
        ...{ text: `The check ${name} could not run.`, now: `${reason.replace(/\.$/, '')}.` },
      }))

/** The reason that the person has to look at first, and the others after it. */
function causes(input: StoppedInput): Cause[] {
  const { state, attention } = input
  const { stop } = state.factoryStop ? { stop: state.factoryStop } : (state.headless ?? {})
  const text = input.asked.question
  const own = (kind: Cause['kind'], is: Cause['state']): Cause => ({ kind, state: is, text })
  const failed = failures(input)
  if (state.unable || state.unsettled) return [...unable(input), ...failed]
  // A rule that keeps failing stops the build before any review reads it.
  if (stop?.held) {
    const held = failed.some(({ kind }) => kind === 'rule')
      ? failed.sort((a, b) => Number(b.kind === 'rule') - Number(a.kind === 'rule'))
      : [...findings(input), ...failed]
    return held.length ? held : [own('decision', 'asks you')]
  }
  if (attention.stop && stop?.reason === 'person')
    return [isQuestion(stop) ? own('question', 'asks you') : own('decision', 'asks you'), ...failed]
  const tried = state.phase === 'blocked' || (stop?.reason === 'limit' && failed.length > 0)
  if (tried) return failed.length ? failed : [...findings(input), own('limit', 'used up')]
  if (!attention.stop) return [own('decision', 'asks you'), ...failed]
  if (stop?.reason === 'limit' || stop?.reason === 'timeout')
    return [own('limit', 'used up'), ...findings(input)]
  return [own('error', 'failed'), ...failed]
}

/** Numbers of a time or a process change each time, and the reason stays the same. */
const alike = (text = '') => text.replace(/\d+(?:\.\d+)?/g, '0')

function beforeOf({ state, events }: StoppedInput, cause: Cause): string | null {
  if (cause.kind === 'finding') {
    const { place, text } = cause
    const previous = pendingGate(state)?.reviews.at(-2)
    if (!previous) return null
    return previous.findings.some(({ file, note }) => file === place?.file && note === text)
      ? 'The round before said it too.'
      : 'The round before did not say it.'
  }
  const passed = state.baseline?.checks.find(({ name }) => name === cause.key)?.passed
  const base =
    passed === undefined
      ? null
      : passed
        ? 'It passed before the change.'
        : 'It failed before the change too.'
  if (cause.kind === 'cannot run') return base && 'It ran before the change.'
  const [last, previous] = checksIn(events).reverse()
  // A follow-up counts its attempts again, and starts from a change that passed.
  if (!last || !previous || previous.attempt >= last.attempt) return base
  if (cause.kind === 'criterion') {
    const find = (check: Check) => check.criteria?.find(({ text }) => text === cause.key)
    const then = find(previous)
    if (then?.status === 'failed')
      return alike(then.evidence) === alike(find(last)?.evidence)
        ? 'The attempt before failed too, for the same reason.'
        : 'The attempt before failed too, in another way.'
    if (then?.status === 'passed') return 'It was met in the attempt before.'
    return 'The attempt before did not get to it.'
  }
  if (cause.kind === 'rule')
    return previous.reserved?.failed.includes(cause.key ?? '')
      ? 'The attempt before failed it too.'
      : 'The attempt before did not fail it.'
  const check = previous.checks.find(({ name }) => name === cause.key)
  if (!check) return base
  return check.passed ? 'It passed in the attempt before.' : 'The attempt before failed it too.'
}

function withoutTests(root: string, files: readonly string[]): string[] {
  try {
    const patterns = testPaths(readConfig(root), conventionsIn(root).tests)
    return files.filter((file) => !matchesTestPath(file, patterns))
  } catch {
    // Settings that cannot be read only leave the order in which the output names them.
    return []
  }
}

function whereOf(
  { state, events }: StoppedInput,
  cause: Cause,
): Pick<Parts, 'where' | 'files'> & { why?: string } {
  const tree = cause.tree ?? state.lastCheck?.tree ?? state.committedTree
  const { repo } = state
  // What its base brought later is not part of the change.
  const brought = events.filter((event) => event.type === 'build.updating').at(-1)
  const base = brought?.type === 'build.updating' ? brought.base : state.base
  if (!tree || !base) return { why: 'It has no change yet, so there are no lines to show.' }
  try {
    const files = changedPaths(repo, base, tree)
    const said = cause.said ?? ''
    // A failure names its test first, and what the person has to judge is the code.
    const place = cause.place ?? placeIn(said, withoutTests(repo, files)) ?? placeIn(said, files)
    const where = place && linesAt(repo, base, tree, place)
    if (where) return { where }
    const listed = files.slice(0, FILES)
    return {
      files: listed,
      why: `Nothing says which lines it is about. ${files.length ? `The change has ${files.length === 1 ? 'this file' : 'these files'}${files.length > listed.length ? ` and ${files.length - listed.length} more` : ''}.` : 'The change has no file yet.'}`,
    }
  } catch {
    return { why: 'The repository does not have those files any more, so its lines are not shown.' }
  }
}

const some = (value: number, one: string) =>
  `${value > 0 ? count(value) : 'no'} ${one}${value === 1 ? '' : 's'}`

function leftOf({ state, allowed }: StoppedInput, cause: Cause): string[] {
  const { limit, attempts, headless } = state
  const gate = pendingGate(state)
  const lines: string[] = []
  if (state.specHash && limit)
    lines.push(`${some(limit - attempts, 'attempt')} of ${limit}`.replace(/^no/, 'No'))
  if (gate && cause.kind === 'finding')
    lines.push(
      `${some(gate.rounds - gate.used, 'review round')} of ${gate.rounds}`.replace(/^no/, 'No'),
    )
  // A person in their own client has no other limit.
  if (!headless && !takenByFactory(state)) return lines
  const { policy, active } = allowed
  if (!policy || !active)
    return [
      ...lines,
      policy
        ? `The policy ended on ${policy.expiresAt.slice(0, 10)}, so nothing goes on without you.`
        : 'There is no policy, so nothing goes on without you.',
    ]
  const usage = allowed.usage(state)
  if (!usage) return [...lines, 'What it used of the policy could not be read.']
  const { current, day } = usage
  const { tokens, seconds } = policy
  const spent = (used: number | null, most: number) =>
    used === null ? null : `${count(Math.max(0, most - used))} of ${count(most)} output tokens`
  const run = spent(current.tokens, tokens.run)
  const today = spent(day.tokens, tokens.day)
  return [
    ...lines,
    `This change: ${run ?? 'its tokens are not known'}, and ${duration(Math.max(0, seconds.run - current.seconds))} of ${duration(seconds.run)}`,
    `Today: ${today ?? 'its tokens are not known'}, and ${duration(Math.max(0, seconds.day - day.seconds))} of ${duration(seconds.day)}. It is counted again at 00:00 UTC`,
  ]
}

/** What each command is for, in the words of a person who decides. */
const FOR: readonly [RegExp, string][] = [
  [/^wl run .*--reply|^wl answer /, 'Answer it'],
  [/^wl confirm /, 'Say how it is'],
  [/^wl drop /, 'Leave it'],
  [/^wl build start .*--limit/, 'Let it try again'],
  [/^wl build start .*--review-rounds/, 'Give it more rounds'],
  [/^wl build start /, 'Go on with the build'],
  [/^wl open /, 'Read the plan'],
  [/^wl learn /, 'Decide'],
  [/^wl release /, 'Release it'],
  [/^wl review accept /, 'Go on with what is open'],
  [/^wl plan approve /, 'Approve the plan'],
  [/^wl plan (?:reserve .*--last|check )/, 'Look at the check'],
  [/^wl plan reserve .*--more/, 'Let it try again'],
  [/^wl plan reserve .*--accept/, 'Take the change as it is'],
  [/^wl policy review /, 'Say what is wrong'],
  [/^wl policy grant/, 'Allow more'],
  [/^wl (?:policy show|log|review show|build finish|status)/, 'Look further'],
  [/^wl run /, 'Go on'],
  [/^wl check /, 'Check it again'],
]
/** Before its merge, any work can be left. */
const OPEN = ['planning', 'approved', 'building', 'blocked', 'committed', 'in review']

const forWhat = (command: string) => FOR.find(([form]) => form.test(command))?.[1] ?? 'Go on'

function canOf({ state, asked, attention }: StoppedInput, cause: Cause): Can[] {
  const { slug, headless, phase } = state
  const limit = state.limit ?? 0
  const own =
    cause.kind === 'cannot run'
      ? [headless ? `wl run ${slug}` : `wl check --for ${slug}`]
      : cause.kind === 'finding'
        ? choicesFor(slug, pendingGate(state)?.rounds ?? 0).map((line) => line.split('  ')[0] ?? '')
        : phase === 'blocked'
          ? [`wl build start ${slug} --limit ${limit + 2}`]
          : []
  const wrong = cause.kind === 'criterion' || cause.kind === 'rule'
  const all = [
    ...own,
    // Without more attempts, the build that wl next offers is refused.
    ...(phase === 'blocked' && !attention.stop ? [] : asked.commands),
    ...(wrong ? [`wl open ${slug}`] : []),
    `wl drop ${slug} "<why>"`,
  ]
  const seen = new Set<string>()
  return all.flatMap((command) => {
    // Two ways to leave it are one choice.
    const key = command.replace(/"[^"]*"/g, '""')
    if (!command || seen.has(key)) return []
    seen.add(key)
    return [{ text: forWhat(command), command }]
  })
}

/** Everything that a page or an app shows is without secrets and without the folder of this person. */
export function tidy<T>(value: T, env: NodeJS.ProcessEnv, folders: readonly string[] = []): T {
  const home = env.HOME || homedir()
  const own =
    home.length > 1 &&
    new RegExp(`${home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-]|\\.\\w)`, 'g')
  const text = (given: string) => {
    let clean = withoutSecrets(given, env)
    for (const folder of folders) if (folder) clean = clean.replaceAll(`${folder}/`, '')
    return own ? clean.replace(own, '~') : clean
  }
  const walk = (inner: unknown): unknown => {
    if (typeof inner === 'string') return text(inner)
    if (Array.isArray(inner)) return inner.map(walk)
    if (!inner || typeof inner !== 'object') return inner
    return Object.fromEntries(Object.entries(inner).map(([key, one]) => [key, walk(one)]))
  }
  return walk(value) as T
}

/** The parts of that decision. For work that does not wait there are only the commands. */
export function stoppedParts(input: StoppedInput): Parts {
  const { state, env, events, asked, attention } = input
  const moment = momentOf(state.id, events)
  const aimed = ({ text, command }: Can) => ({
    text,
    command: aimedAt(tidy(command, env), { project: state.repo, moment, env }),
  })
  const waits = attention.group === 'waiting' || attention.group === 'stopped'
  const [cause, ...rest] = waits && state.kind === 'change' ? causes(input) : []
  if (!cause || state.merge || !OPEN.includes(state.phase))
    return { can: asked.commands.map((command) => aimed({ text: forWhat(command), command })) }
  const can = canOf(input, cause).map(aimed)
  const { key: _key, said: _said, place: _place, tree: _tree, ...reason } = cause
  const about = ['criterion', 'check', 'rule', 'finding', 'cannot run'].includes(cause.kind)
  const before = about ? beforeOf(input, cause) : null
  const looked = cause.kind === 'cannot run' ? {} : whereOf(input, cause)
  const { why, ...where } = looked
  const left = leftOf(input, cause)
  const unknown = [
    ...((cause.kind === 'criterion' || cause.kind === 'check') && !cause.lines && !cause.now?.length
      ? ['What the check printed was not kept.']
      : []),
    ...(about && !before ? ['Nothing says how it was before.'] : []),
    ...(why ? [why] : []),
    ...(left.length ? [] : ['It has no limit that is known.']),
  ]
  const others = rest
    .slice(0, OTHERS)
    .map(({ text, place }) => (place ? `${place.file}:${place.line}: ${text}` : text))
  const parts = tidy(
    {
      reason,
      ...(before ? { before } : {}),
      ...where,
      ...(left.length ? { left } : {}),
      ...(others.length
        ? {
            others: [
              ...others,
              ...(rest.length > OTHERS ? [`And ${rest.length - OTHERS} more.`] : []),
            ],
          }
        : {}),
      ...(unknown.length ? { unknown } : {}),
    },
    env,
    [state.worktree ?? '', state.repo],
  )
  return { ...parts, can }
}
