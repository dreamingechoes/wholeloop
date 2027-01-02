// A scheduled prompt cannot answer for the person, or select a different run or step.
import { ADAPTERS } from '../../adapters/index.js'
import { detectSession } from '../agent/session.js'
import type { headlessStep } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import type { ClientAdapter } from '../install/adapter.js'
import { personSpoke } from '../person/heard.js'
import { type Asked, nobodyHere, whereFrom } from '../person/place.js'
import { standingOf } from '../plan/standing.js'
import {
  activePolicy,
  applyBudget,
  ask,
  HEADLESS,
  type Policy,
  personCreatesBoard,
  personPublishes,
  personStartsFix,
  personStartsSignal,
} from '../policy/policy.js'
import { CliError, EXIT } from '../shared/errors.js'
import { repositoryRoots } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { formsOf } from '../shared/suggest.js'
import { checkNames, pick } from '../shared/variables.js'
import type { RunEvent } from '../state/events.js'
import { storeRoot } from '../state/location.js'
import { readRunState } from '../state/runs.js'
import { appendEvent, readRun } from '../state/store.js'
import { checkoutPath, linkedSpec, specPath } from '../workspace/paths.js'
import { syncPlanFile } from './work-files.js'

export type HeadlessStep = Value<typeof headlessStep>
/** The review runs with limits of its own, and is recorded as part of the build step. */
export type RunStep = HeadlessStep | 'review'

/**
 * The variable that tells a command that a turn started it, and which step that is. What a turn may
 * do depends on it, so `wl` sets it and nobody else.
 */
export const STEP = 'WHOLELOOP_HEADLESS_STEP'
/** The check of a brief that a command records its results for (#456). */
export const CHECK = 'WHOLELOOP_HEADLESS_CHECK'
export const VERIFY = 'verify'
/** One question of a review, which the same variable names with who answers it (#521). */
export const ANGLE = 'angle'
/** One question of a research, named in the same way (#526). */
export const RESEARCH = 'research'
/** The case against a decision, whose reader the same variable names (#528). */
export const AGAINST = 'against'
/** What writes the checks that a builder does not see, or reads them after it (#684). */
export const RESERVE = 'reserve'
export const REPLY = 'WHOLELOOP_HEADLESS_REPLY'
const TOKENS = 'WHOLELOOP_HEADLESS_TOKENS'
const SECONDS = 'WHOLELOOP_HEADLESS_SECONDS'

/** The caller's environment without its own client session, which no step may act for. */
export function withoutSessions(own: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...own }
  for (const known of Object.values(ADAPTERS))
    for (const variable of known.environment.sessionVariables) delete env[variable]
  return env
}

/**
 * What a turn of this client receives: everything where the person is there or gave a grant from before
 * the list, and else only the names of the list and what the client needs for itself (#608).
 */
export function turnVariables(
  own: NodeJS.ProcessEnv,
  { environment }: ClientAdapter,
): NodeJS.ProcessEnv {
  const env = withoutSessions(own)
  const names = checkNames(env)
  if (!names) return env
  // The wl of a turn also counts what the other clients of its run spent, so it has to find their
  // records. A variable that holds a whole configuration, instead of its place, can hold a key.
  const places = Object.values(ADAPTERS)
    .flatMap((known) => known.environment.configVariables)
    .filter((name) => !/[{\n]/.test(env[name] ?? ''))
  return pick(env, [
    ...[...names, ...places, ...environment.configVariables],
    ...(environment.signInVariables ?? []),
  ])
}

/** What limits the wl commands of one step. Spread it last, so that no client can replace it. */
export const stepLimits = (
  run: string,
  step: RunStep,
  policy: Policy,
  reply?: string,
): NodeJS.ProcessEnv => ({
  [HEADLESS]: run,
  [STEP]: step,
  [REPLY]: reply,
  [TOKENS]: String(policy.tokens.run),
  [SECONDS]: String(policy.seconds.run),
})

const inspect = new Set([
  'flow',
  'status',
  'log',
  'rules',
  'next',
  'cost',
  'doctor',
  'guides',
  'template',
  'view',
])

/** Whether a command of wl only shows something. A turn can use it, and no answer of it is a refusal. */
function onlyLooks(command: string, args: readonly string[]): boolean {
  const sub = args.find((arg) => arg !== '--json')
  if (inspect.has(command)) return true
  if (['policy', 'config', 'qa', 'review'].includes(command) && sub === 'show') return true
  // It says where the work is or prints it. The other forms open a program or write a file.
  if (command === 'open') return !args.some((arg) => /^--(?:editor|to)\b/.test(arg))
  // Neither runs anything: one reads the checks of the project, and the other what it could connect.
  if (command === 'check' && args.includes('--list')) return true
  if (command === 'config' && sub === 'detect') return true
  // Looking is free. Applying and trying are for the person, whatever a policy grants (#483).
  return command === 'setup' && !args.some((arg) => arg === '--apply' || arg === '--try')
}

/** What only the person says, in a place where they can say it. */
export function ownTerminal(
  io: Asked,
  kept = 'nothing was recorded',
  {
    session = `Only you can do this, from your own terminal, so ${kept}.`,
    next = 'ask the person to run it in their own terminal.',
  } = {},
): void {
  const place = whereFrom(io)
  if (place.is === 'terminal') return
  throw new CliError(
    place.is === 'session' ? session : `${nobodyHere(place)}, so ${kept}.`,
    EXIT.refused,
    next,
  )
}

function scopedRun(io: Io) {
  const id = io.env[HEADLESS]
  if (!id || !/^[a-z0-9-]+$/.test(id)) return null
  const roots = repositoryRoots(io.cwd)
  if (!roots) return null
  const { main: root, checkout } = roots
  const store = storeRoot(io.env)
  const events = readRun(store, id)
  const run = readRunState(store, events)
  if (run?.repo !== root || !run.headless || run.headless.stop) return null
  return { root, checkout, store, id, events, run }
}

/** The check that this command runs in, or null when it is over or belongs to other work. */
export function openCheck(io: Io, slug: string | undefined) {
  const { [HEADLESS]: id, [STEP]: step, [CHECK]: check } = io.env
  const root = repositoryRoots(io.cwd)?.main
  if (!root || !check || step !== VERIFY || !id || !/^[a-z0-9-]+$/.test(id)) return null
  const store = storeRoot(io.env)
  const run = readRunState(store, readRun(store, id))
  const current = run?.research?.check
  return run?.repo === root && run.slug === slug && current?.id === check && !current.ended
    ? { root, store, run, check: current }
    : null
}

/** The question that this command answers, as wl said it when it started the reviewer. */
export function angleTurn(env: NodeJS.ProcessEnv) {
  const [angle, refute] = env[CHECK]?.split('/') ?? []
  return env[STEP] === ANGLE && env[HEADLESS] && angle
    ? { review: env[HEADLESS], angle, refutes: refute === 'refute' }
    : null
}

/** The question of a research that this command answers, while its turn is open. */
export function openAngle(io: Io, slug: string | undefined) {
  const { [HEADLESS]: id, [STEP]: step, [CHECK]: reader } = io.env
  const root = repositoryRoots(io.cwd)?.main
  if (!root || !reader || step !== RESEARCH || !id || !/^[a-z0-9-]+$/.test(id)) return null
  const store = storeRoot(io.env)
  const run = readRunState(store, readRun(store, id))
  const [name, second] = reader.split('/')
  const angle = run?.research?.angles?.find((item) => item.angle === name)
  const refutes = second === 'refute'
  return run?.repo === root &&
    run.slug === slug &&
    angle?.working &&
    Boolean(angle.working.refutes) === refutes
    ? { root, store, run, angle, reader, refutes }
    : null
}

/** The case that this command writes, while its turn is open. */
export function openCase(io: Io, slug: string | undefined) {
  const { [HEADLESS]: id, [STEP]: step, [CHECK]: reader } = io.env
  const root = repositoryRoots(io.cwd)?.main
  if (!root || !reader || step !== AGAINST || !id || !/^[a-z0-9-]+$/.test(id)) return null
  const store = storeRoot(io.env)
  const run = readRunState(store, readRun(store, id))
  const own = run?.cases?.find((known) => known.id === reader)
  return run?.repo === root && run.slug === slug && own?.working ? { root, store, run, own } : null
}

type Scope = NonNullable<ReturnType<typeof scopedRun>>

/**
 * The review comes after the turn, so asking for it is early and not wrong. A refusal would stop the run, and
 * this one only ends the turn.
 */
function refuseEarlyReview({ root, checkout, store, run }: Scope, sub: string | undefined) {
  if (!run.planReviews?.gate || (sub !== 'review' && sub !== 'approve')) return
  if (run.planningWorktree && checkout === checkoutPath(root, run.planningWorktree))
    syncPlanFile(linkedSpec(checkout, run.slug), specPath(root, run.slug))
  if (sub === 'review' || standingOf({ root, store, run }) !== 'passed')
    throw new CliError(
      'wl reviews this spec by itself after the turn, and only then can it be approved.',
      EXIT.negative,
      `run wl plan check ${run.slug} if the text changed since the last one, then end the turn.`,
    )
}

/**
 * Once the step of a turn is recorded, wl starts the next one. Asking for that one is early in the same way,
 * and as a refusal it would stop a run whose plan or build is done (#750). Starting the plan of this
 * turn again is late, and changes as little.
 */
function refuseEarly(
  { run, events }: Scope,
  step: string | undefined,
  [command, sub, target]: string[],
  turnStart: number,
) {
  const recorded = (end: RunEvent['type']) =>
    events.slice(turnStart).some(({ type }) => type === end)
  const build = command === 'build' && sub === 'start' && target === run.slug
  const pr = command === 'pr' && sub === run.slug
  // A model that follows its skill from the top starts the plan that this turn is writing.
  if (step === 'plan' && command === 'plan' && sub === 'start' && target === run.slug)
    throw new CliError(
      `The plan of ${run.slug} is already started, and this turn writes it.`,
      EXIT.negative,
      `write .wholeloop/work/${run.slug}/spec.md, then run wl plan check ${run.slug}.`,
    )
  if (
    (step === 'plan' && build && recorded('plan.approved')) ||
    (step === 'build' && pr && recorded('build.committed'))
  )
    throw new CliError(
      'This turn has done its step, and wl starts the next one by itself.',
      EXIT.negative,
      'end the turn here.',
    )
}

/**
 * Refuses what a turn without a person must not do: another run, another step, an answer or a
 * permission. Each command goes through it before it starts. In a terminal of a person it does
 * nothing.
 */
export function guardHeadless(
  command: string,
  args: string[],
  io: Io,
  usage: readonly string[] = [],
) {
  if (!io.env[HEADLESS]) return
  // The checker has no run of its own to stop, so a refused command only does not happen.
  if (io.env[STEP] === VERIFY) {
    const [sub, slug] = args
    if (command === 'discover' && (sub === 'result' || sub === 'ask') && openCheck(io, slug)) return
    return ask('A check of a brief can only record its own results with wl discover result.')
  }
  if (io.env[STEP] === RESEARCH) {
    const [sub, slug] = args
    const open = openAngle(io, slug)
    const own = open?.refutes ? ['result', 'ask'] : ['finding', 'read', 'ask']
    if (open && command === 'discover' && own.includes(sub ?? '')) return
    throw new CliError(
      'A reader of a research can only ask its source and record what it says.',
      EXIT.refused,
      `use only ${own.map((name) => `wl discover ${name} ${slug ?? '<slug>'}`).join(', ')}.`,
    )
  }
  if (io.env[STEP] === AGAINST) {
    const words = command === 'frame' && args[0] === 'decide' ? args.slice(1) : args
    // It argues against a decision, so the one thing that it can never do is take it.
    if (
      (command === 'learn' || words !== args) &&
      openCase(io, words[0]) &&
      ['--point', '--settles'].includes(words[1] ?? '')
    )
      return
    throw new CliError(
      'The reader of a case can only record its points and what would settle the question.',
      EXIT.refused,
      'use the two commands that you were given, with --point or --settles right after the name.',
    )
  }
  if (io.env[STEP] === RESERVE)
    throw new CliError(
      'This turn can only read files. Its last message is its answer.',
      EXIT.refused,
      'write the answer in the last message, and end the turn.',
    )
  if (io.env[STEP] === ANGLE) {
    const turn = angleTurn(io.env)
    const [sub, id] = args
    const own = turn?.refutes ? ['verdict'] : ['finding', 'finish']
    if (
      turn &&
      command === 'review' &&
      id === turn.review &&
      own.includes(sub ?? '') &&
      !args.some((arg) => /^--post\b/.test(arg))
    )
      return
    const allowed = own.map((name) => `wl review ${name} ${turn?.review ?? '<id>'}`).join(' or ')
    throw new CliError(
      'A reviewer can only read files and record its answer.',
      EXIT.refused,
      `use only ${allowed}.`,
    )
  }
  // A turn that builds one thing has no reason to read what strangers wrote about others.
  if (command === 'signals') return personStartsSignal()
  const scope = scopedRun(io) ?? ask('There is no active headless turn for this repository.')
  // The form of the answer can be anywhere, and changes nothing of what is asked.
  const [sub, target, ...options] = args.filter((arg) => arg !== '--json')
  const step = io.env[STEP]
  const { root, checkout, store, run, events } = scope
  // Only this turn stops at its refusal. One that wl starts to correct it needs its commands again.
  const types = events.map(({ type }) => type)
  const turnStart = Math.max(
    ...(['headless.started', 'headless.turn-started'] as const).map((type) =>
      types.lastIndexOf(type),
    ),
  )
  if (events.slice(turnStart).some(({ type }) => type === 'headless.refused'))
    return ask('A command in this run was refused. Stop the turn.')
  if (onlyLooks(command, args)) return
  if (command === 'plan' && sub === 'publish') return personPublishes()
  if (command === 'learn' && args.includes('--board')) return personCreatesBoard()
  if (command === 'plan' && sub === 'start' && args.some((arg) => /^--error(?:=|$)/.test(arg)))
    return personStartsFix()
  const planning = step === 'plan' && command === 'plan' && target === run.slug
  if (planning) refuseEarlyReview(scope, sub)
  const plan = planning && (sub === 'check' || sub === 'approve')
  const build =
    step === 'build' &&
    target === run.slug &&
    ((command === 'build' &&
      (['finish', 'note', 'answer', 'commit', 'remove', 'unreproduced'].includes(sub ?? '') ||
        (sub === 'start' && !options.length))) ||
      (command === 'check' && sub === '--for' && !options.length))
  const pr = step === 'pull request' && command === 'pr' && sub === run.slug
  // An attempt that cannot help its goal says so and ends. Without this it would wait for a person, or
  // force a change that nobody wants (#606).
  const hopeless =
    Boolean(run.goalOf && !run.commit && !run.pr) &&
    (step === 'plan' || step === 'build') &&
    command === 'drop' &&
    sub === run.slug
  // The model can only say what it found in the review that wl prepared for it.
  const review =
    step === 'review' &&
    command === 'review' &&
    (sub === 'finding' || sub === 'finish') &&
    target === run.headless?.current?.review &&
    !options.includes('--post')
  // A form that does not exist can do nothing, so a model that guesses one reads that and goes on.
  // As a refusal it would stop the run (#584).
  const forms = formsOf(usage)
  if (forms.length && sub && !sub.startsWith('-') && !forms.includes(sub))
    throw new CliError(
      `wl ${command} has no "${sub}".`,
      EXIT.usage,
      `use only the wl commands that this step names. wl status ${run.slug} shows the run.`,
    )
  refuseEarly(scope, step, [command, ...args], turnStart)
  if (!plan && !build && !pr && !review && !hopeless)
    return ask('This command is outside the recorded headless step.')
  const assigned = plan ? run.planningWorktree : run.worktree
  if (assigned && checkout !== checkoutPath(root, assigned))
    return ask('Continue the headless step from its recorded worktree.')
  const grant = activePolicy(store, root)
  const capped = (value: string | undefined, limit: number) => {
    const cap = Number(value)
    return Number.isSafeInteger(cap) && cap > 0 ? Math.min(cap, limit) : limit
  }
  applyBudget(
    {
      ...grant,
      tokens: { ...grant.tokens, run: capped(io.env[TOKENS], grant.tokens.run) },
      seconds: { ...grant.seconds, run: capped(io.env[SECONDS], grant.seconds.run) },
    },
    store,
    io.env,
    run,
  )
  if (command === 'check' && run.history.length >= grant.attempts)
    return ask(`The policy allows ${grant.attempts} attempts.`)
  if (plan && assigned) syncPlanFile(linkedSpec(checkout, run.slug), specPath(root, run.slug))
}

/**
 * Write down why `wl` refused something inside a turn, because the client may never show it to
 * anybody.
 */
export function recordHeadlessRefusal(
  io: Io,
  error: CliError,
  command: string,
  args: readonly string[],
) {
  const step = io.env[STEP]
  if (
    !io.env[HEADLESS] ||
    onlyLooks(command, args) ||
    (step !== 'plan' && step !== 'build' && step !== 'pull request' && step !== 'review')
  )
    return
  const scope = scopedRun(io)
  if (scope)
    appendEvent(scope.store, scope.id, scope.root, {
      type: 'headless.refused',
      step: step === 'review' ? 'build' : step,
      message: error.message,
      next: error.next,
    })
}

/** Whether the person answered this exact text or result, in the conversation that goes on now. */
export function answeredHeadless(
  events: RunEvent[],
  root: string,
  io: Asked,
  fingerprint: string,
  step: 'plan' | 'build' = 'plan',
) {
  const recorded = events
    .slice()
    .reverse()
    .find((event) => event.type === 'headless.replied')
  const { env } = io
  const session = detectSession(env)
  return (
    recorded?.type === 'headless.replied' &&
    recorded.id === env[REPLY] &&
    env[STEP] === step &&
    recorded.fingerprint === fingerprint &&
    session?.client === recorded.conversation.client &&
    session?.id === recorded.conversation.id &&
    personSpoke(events, root, io, step === 'plan' ? 'plan.approved' : undefined) === 'yes'
  )
}

/**
 * The answer of the person to exactly this spec or this result, or a refusal. What the turn says
 * about it does not count.
 */
export function requireHeadlessReply(...asked: Parameters<typeof answeredHeadless>) {
  const step = asked[4] ?? 'plan'
  if (!answeredHeadless(...asked))
    throw new CliError(
      `This headless turn has no verified reply for the current ${step === 'plan' ? 'spec' : 'checked result'}.`,
      EXIT.refused,
      'show the current evidence to the person and wait for their reply.',
    )
  return 'yes' as const
}
