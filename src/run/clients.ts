// Read the choice of client and model from the settings, and refuse to start work that a later step
// could not finish because its client is missing.
import { ADAPTERS, DEFAULT_ADAPTER } from '../../adapters/index.js'
import { clientModules } from '../../adapters/registry.js'
import { agentEnvironment, requireProjectEnvironment } from '../agent/environment.js'
import { detectSession } from '../agent/session.js'
import { requiredSources, reviewSettings } from '../check/chosen.js'
import {
  type Config,
  readConfig,
  readProjectConfig,
  readSharedConfig,
  reviewKeys,
  sharedConfigAt,
  withProjectConfig,
} from '../check/config.js'
import { resolvedSetting, SETTINGS, settingIn } from '../check/settings.js'
import type { ClientAdapter } from '../install/adapter.js'
import { LEVELS, type Level } from '../plan/difficulty.js'
import { angleFiles, angleProblem, type Reviewed, touches } from '../review/angle-files.js'
import { type Angle, MAX_ANGLES, MAX_MINIMUM } from '../review/angles.js'
import { type Asks, type Gate, gateOf } from '../review/gate.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { findOnPath } from '../shared/path-command.js'
import type { RunState } from '../state/run-state.js'
import { readUserConfig } from '../state/store.js'
import {
  type Choice,
  type Given,
  levelAbove,
  type ModelStep,
  type OwnLevel,
  type Resolved,
  resolveAgainst,
  resolveAngles,
  resolveChoices,
  resolveQa,
  resolveReaders,
  resolveReserve,
  reviewMode,
  verifyResearchOn,
} from './choice.js'

/** The client for a step that no command or setting names one for. */
export function fallbackClient(env: NodeJS.ProcessEnv) {
  const session = detectSession(env)?.client
  return session
    ? { client: session, from: 'the client you are in' }
    : { client: DEFAULT_ADAPTER.id, from: 'the default client' }
}

/**
 * Which client and model each step would use now, with where each one comes from. It does not look
 * at whether they are installed.
 */
export function currentChoices(
  root: string | null,
  store: string,
  env: NodeJS.ProcessEnv,
  given?: Given,
) {
  return resolveChoices({
    given,
    repository: root ? readConfig(root) : null,
    user: readUserConfig(store),
    fallback: fallbackClient(env),
  })
}

/** The same as `reviewMode`, for whoever has not read the settings yet. */
export const reviewModeOf = (root: string | null, store: string) =>
  reviewMode(root ? readConfig(root) : null, readUserConfig(store))

/** Whether a run reviews its builds, in any of the two ways. */
export const reviewsOn = (root: string | null, store: string) => reviewModeOf(root, store) !== 'off'

export interface AnglePlan {
  angles: { angle: Angle; choice: Resolved }[]
  refuter: Resolved
  parallel: number
  /** Angles that were chosen and that this change does not need, with the reason. */
  skipped: { angle: string; reason: string }[]
  /** Those that the repository asks of everybody. */
  floor: string[]
  /** Why a chosen angle cannot be used. A review does not start with one. */
  problems: string[]
}

type Settings = Config | null
/** What answers each question, and the second look, once the questions are known. */
function answering(
  kind: Reviewed,
  angles: readonly Angle[],
  env: NodeJS.ProcessEnv,
  { given, repository, user }: { given?: Given; repository: Settings; user: Settings },
  { review, client }: { review?: Choice; client?: string } = {},
): Pick<AnglePlan, 'angles' | 'refuter'> {
  const whole = resolveChoices({
    ...{
      given,
      repository,
      user,
      fallback: client ? { client, from: 'the run' } : fallbackClient(env),
    },
  }).review
  const resolved = resolveAngles({
    ...{ kind, angles, given, repository, user },
    review: review ? { ...whole, ...review } : whole,
  })
  return {
    angles: angles.flatMap((angle, index) => {
      const choice = resolved.angles[index]?.choice
      return choice ? [{ angle, choice }] : []
    }),
    refuter: resolved.refuter,
  }
}

const tooMany = (chosen: number) =>
  chosen > MAX_ANGLES
    ? [`A review has at most ${MAX_ANGLES} angles, and ${chosen} are chosen here.`]
    : []

interface PlanOptions {
  given?: Given
  /** The angles of this one review, in place of those that the person chose. */
  names?: readonly string[]
  review?: Choice
  /** The change under review. Its base decides which shared angles there are, and their settings. */
  change?: { base: string; paths?: readonly string[] }
}

/** The questions of a review now, and what answers each one. */
export function anglePlan(
  root: string | null,
  store: string,
  env: NodeJS.ProcessEnv,
  { given, names, review, change }: PlanOptions = {},
): AnglePlan {
  const user = readUserConfig(store)
  const current = root ? readSharedConfig(root) : null
  const shared =
    root && change
      ? {
          ...Object.fromEntries(
            Object.entries(current ?? {}).filter(([key]) => !(key in reviewKeys(current))),
          ),
          ...reviewKeys(sharedConfigAt(root, change.base)),
        }
      : current
  const repository = root ? withProjectConfig(root, shared) : null
  const settings = reviewSettings(
    { shared, project: root ? readProjectConfig(root) : null, user },
    names,
  )
  const files = angleFiles(root, env, change?.base)
  const now = change ? angleFiles(root, env) : files
  const skipped: AnglePlan['skipped'] = []
  const problems: string[] = []
  const angles = settings.angles.flatMap((name) => {
    const problem = angleProblem(files, name)
    const angle = files.angles.get(name)
    if (problem === undefined && angle) {
      if (!change?.paths || touches(angle, change.paths)) return [angle]
      skipped.push({ angle: name, reason: `the change does not touch ${angle.when?.join(', ')}` })
    } else if (problem && now.angles.get(name)?.source === 'repository' && !files.angles.has(name))
      // The change is older than the angle, or is the one that adds it.
      skipped.push({ angle: name, reason: 'the base of the change does not have it' })
    else if (problem) problems.push(problem)
    return []
  })
  return {
    ...answering('review', angles, env, { given, repository, user }, { review }),
    parallel: settings.parallel,
    floor: settings.floor,
    skipped,
    problems: [...problems, ...tooMany(settings.angles.length)],
  }
}

/** The questions of the review of a plan (#527). A question can be only for some difficulties. */
export function specAngles(
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
  {
    given,
    names,
    level,
    client,
  }: {
    given?: Given
    names?: readonly string[]
    level?: Level
    /** The client of the run, for a setting that names none. */
    client?: string
  } = {},
): AnglePlan {
  const user = readUserConfig(store)
  const settings = reviewSettings(
    { shared: readSharedConfig(root), project: readProjectConfig(root), user },
    names,
    'plan',
  )
  const files = angleFiles(root, env, undefined, 'plan')
  const chosen = settings.angles.map((name) => ({
    angle: files.angles.get(name),
    problem: angleProblem(files, name),
  }))
  const usable = chosen.flatMap(({ angle, problem }) => (angle && !problem ? [angle] : []))
  const wanted = ({ when }: Angle) => !level || !when || when.includes(level)
  return {
    ...answering(
      'plan',
      usable.filter(wanted),
      env,
      { given, repository: readConfig(root), user },
      { client },
    ),
    parallel: settings.parallel,
    floor: settings.floor,
    skipped: usable
      .filter((angle) => !wanted(angle))
      .map(({ name, when }) => ({
        angle: name,
        reason: `the difficulty is ${level}, and it is for ${when?.join(', ')}`,
      })),
    problems: [
      ...chosen.flatMap(({ problem }) => problem ?? []),
      ...tooMany(settings.angles.length),
    ],
  }
}

const minimumIn = (config: Config | null, kind: Reviewed = 'review') => {
  const value = settingIn(config, `${kind}-minimum`)
  return typeof value === 'number' ? value : undefined
}

/** The minimum that one side asks for, with the ones of its own angles. */
const asks = (
  from: Asks['from'],
  config: Config | null,
  angles: readonly Angle[],
  kind: Reviewed = 'review',
): Asks => {
  const minimum = minimumIn(config, kind)
  const own = (angle: Angle) => {
    const set = Number(config?.[`${kind}.${angle.name}.minimum`])
    if (Number.isInteger(set) && set >= 1 && set <= MAX_MINIMUM) return set
    return (angle.source === 'repository') === (from === 'repository') ? angle.minimum : undefined
  }
  return {
    from,
    ...(minimum === undefined ? {} : { minimum }),
    angles: Object.fromEntries(
      angles.flatMap((angle) => {
        const value = own(angle)
        return value === undefined ? [] : [[angle.name, value]]
      }),
    ),
  }
}

type Flow = NonNullable<RunState['flow']>

/** Snapshot just the selector. Explicit settings still belong to their own layers. */
export function flowOf(root: string, store: string): Flow {
  const flow = resolvedSetting('flow', readConfig(root), readUserConfig(store))
  return flow.value === 'full' ? 'full' : 'light'
}

const gateLayers = (root: string, store: string, flow?: Flow) => {
  const shared = readSharedConfig(root)
  const person = { ...readUserConfig(store), ...readProjectConfig(root) }
  return { shared, person, change: flow ? { flow } : null }
}
type GateLayers = ReturnType<typeof gateLayers>
const minimumChoice = ({ change, shared, person }: GateLayers, kind: Reviewed) =>
  resolvedSetting(`${kind}-minimum`, change, shared, person)

const held = (layers: GateLayers, kind: Reviewed = 'review') =>
  minimumChoice(layers, kind).flow ||
  [layers.shared, layers.person].some((config) => minimumIn(config, kind) !== undefined)

// Keep both sets of angle floors even when the flow supplies the overall score.
const requests = (layers: GateLayers, angles: Angle[], kind: Reviewed) => {
  const choice = minimumChoice(layers, kind)
  const own = asks('user', layers.person, angles, kind)
  if (choice.flow) {
    own.flow = true
    own.minimum = Number(choice.value)
  }
  return [asks('repository', layers.shared, angles, kind), own]
}
const roundsIn = ({ shared, person }: GateLayers, kind: Reviewed = 'review') => {
  const key = `${kind}-rounds` as const
  return Number(settingIn(shared, key) ?? settingIn(person, key) ?? SETTINGS[key].default)
}

/** How often a build that starts now can be reviewed, or null when it needs no minimum. */
export const reviewRounds = (root: string, store: string): number | null => {
  const layers = gateLayers(root, store)
  return held(layers) ? roundsIn(layers) : null
}

/** What a build that starts now has to reach before its commit, or null when nobody asks (#523). */
export function buildGate(
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
  flow?: Flow,
): Gate | null {
  const layers = gateLayers(root, store, flow)
  const qa = resolvedSetting('qa', layers.change, layers.shared, layers.person).value
  if (!held(layers) && qa === 'off') return null
  const plan = anglePlan(root, store, env)
  requireAngles(plan)
  const angles = plan.angles.map(({ angle }) => angle)
  const gate = gateOf(
    requests(layers, angles, 'review'),
    angles.map(({ name }) => name),
    roundsIn(layers),
  )
  if (qa === 'off') return gate
  const rounds = Number(
    settingIn(layers.shared, 'qa-rounds') ??
      settingIn(layers.person, 'qa-rounds') ??
      SETTINGS['qa-rounds'].default,
  )
  return {
    ...(gate ?? {
      minimum: 0,
      rounds: roundsIn(layers),
      angles: angles.map(({ name }) => ({ angle: name, minimum: 0 })),
      from: 'user' as const,
    }),
    qa: { mode: qa === 'each' ? ('each' as const) : ('whole' as const), rounds },
  }
}

/** What the spec of a plan that starts now has to reach before its approval, or null (#527). */
export function specGate(
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
  flow?: Flow,
): Gate | null {
  const layers = gateLayers(root, store, flow)
  if (!held(layers, 'plan')) return null
  const plan = specAngles(root, store, env)
  requireAngles(plan, 'plan')
  const angles = plan.angles.map(({ angle }) => angle)
  return gateOf(
    requests(layers, angles, 'plan'),
    angles.map(({ name }) => name),
    roundsIn(layers, 'plan'),
  )
}

/** Refuses a review that would leave out a question without anybody asking for it. */
export function requireAngles({ problems }: AnglePlan, kind: Reviewed = 'review') {
  if (problems.length)
    throw new CliError(
      problems.join('\n'),
      EXIT.refused,
      `correct it, or choose the angles with wl config set ${kind}-angles <name,name>. wl review angles${kind === 'plan' ? ' --plan' : ''} lists them.`,
    )
}

/** What has to be there for a review from several angles, said before its first turn. */
export const angleNeeds = <C extends Choice>(
  {
    angles,
    refuter,
  }: {
    angles: { angle: Angle; choice: C }[]
    refuter: C
  },
  kind: Reviewed = 'review',
) => [
  ...angles.map(({ angle: { name }, choice }) => ({
    name: `${name} angle of the review`,
    setting: `${kind}.${name}`,
    choice,
  })),
  { name: 'second look of the review', setting: 'review-refute', choice: refuter },
]

/** What each question of a research runs with, before anybody starts (#526). */
export const readerChoices = (
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
  angles: Parameters<typeof resolveReaders>[0]['angles'],
  given?: Given,
) =>
  resolveReaders({
    ...{ angles, given },
    repository: readConfig(root),
    user: readUserConfig(store),
    fallback: fallbackClient(env),
  })

/** How a research asks its sources here: with readers or not, how many at once, and what it needs. */
export function researchWays(root: string, store: string, flow?: Flow) {
  const layers = [readSharedConfig(root), readProjectConfig(root), readUserConfig(store)]
  return {
    on: resolvedSetting('research-angles', flow ? { flow } : null, ...layers).value === 'on',
    parallel: Number(resolvedSetting('research-parallel', ...layers).value),
    required: requiredSources(layers),
  }
}

/** What writes the case against a decision, and whether it is asked for each time (#528). */
export const againstChoice = (root: string, store: string, env: NodeJS.ProcessEnv) =>
  resolveAgainst(readConfig(root), readUserConfig(store), currentChoices(root, store, env).review)

export interface ReserveChoices {
  writer: Resolved
  reader: Resolved
}

/** What writes the checks that a builder does not see, and what looks at them again (#684). */
export function reserveChoices(
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
  given?: Given,
): ReserveChoices {
  const [repository, user] = [readConfig(root), readUserConfig(store)]
  const { review } = currentChoices(root, store, env, given)
  return {
    writer: resolveReserve(repository, user, review),
    reader: resolveAngles({ angles: [], repository, user, review }).refuter,
  }
}

/** The two models of the reserved checks with their settings, to say which one is missing. */
export const reserveNeeds = ({ writer, reader }: ReserveChoices) => [
  { name: 'writer of the reserved checks', setting: 'reserve', choice: writer },
  { name: 'second look at the reserved checks', setting: 'review-refute', choice: reader },
]

/**
 * What can build a task of the given difficulties. One can move up, so the levels above them count
 * too.
 */
export function buildersOf<C extends Choice>(
  { build, levels }: Pick<StepChoices<C>, 'build' | 'levels'>,
  covered: readonly Level[],
): C[] {
  const from = Math.min(...covered.map((level) => LEVELS.indexOf(level)))
  return LEVELS.slice(from).flatMap((level) =>
    level === 'normal' ? (build ?? []) : (levels?.[level] ?? build ?? []),
  )
}

/** Whether another model argues against each decision before the person takes it. */
export const asksAgainst = (root: string, store: string) =>
  [readConfig(root), readUserConfig(store)]
    .map((layer) => layer && settingIn(layer, 'decision-against'))
    .find((value) => value !== undefined) === 'on'

/** Whether somebody checks the findings of a brief before it is used. */
export const checksResearch = (root: string | null, store: string) =>
  verifyResearchOn(root ? readConfig(root) : null, readUserConfig(store))

/**
 * The adapter of a client. Refuses one that does not exist, and one of another program that failed
 * its tests.
 */
export function clientAdapter(client: string, usage: string): ClientAdapter {
  const failure = clientModules().find((module) => module.id === client && !module.loaded)
  if (failure)
    throw new CliError(
      `The client module ${client} failed: ${failure.findings
        .filter(({ ok }) => !ok)
        .map(({ name }) => name)
        .join(', ')}.`,
      EXIT.refused,
      `run wl doctor ${client} to inspect the module.`,
    )
  const adapter = Object.hasOwn(ADAPTERS, client) ? ADAPTERS[client] : undefined
  if (!adapter) throw usageError(`Name a client: ${Object.keys(ADAPTERS).join(', ')}.`, usage)
  return adapter
}

type StepChoices<C extends Choice> = Partial<Record<ModelStep, C>> & {
  levels?: Record<OwnLevel, C>
}
/** What the build can be: a level once the plan has it, and whether it can move up from there. */
interface BuildLevels {
  level?: Level
  escalate: boolean
}

/** Every choice that the steps can come to use, so what is missing is said before the first turn. */
export function neededChoices<C extends Choice>(
  steps: readonly ModelStep[],
  choices: StepChoices<C>,
  { level, escalate }: BuildLevels,
): { name: string; setting: string; choice: C }[] {
  return steps.flatMap((step) => {
    const choice = choices[step]
    if (!choice) return []
    const own = { name: `${step}${step === 'review' ? ' of the build' : ' step'}`, setting: step }
    const { build, levels } = choices
    if (step !== 'build' || !levels || !build) return [{ ...own, choice }]
    const above = level && escalate ? levelAbove({ build, levels }, level)?.level : undefined
    return LEVELS.filter((one) => !level || one === level || one === above).map((one) =>
      one === 'normal'
        ? { ...own, choice }
        : { name: `build step of ${one} tasks`, setting: `build-${one}`, choice: levels[one] },
    )
  })
}

/**
 * Every choice that a run can come to use when it reviews from several angles. The angles take the
 * place of the one reviewer, who would not work at all.
 */
export const withAngles = <C extends Choice>(
  needed: { name: string; setting: string; choice: C }[],
  plan: { angles: { angle: Angle; choice: C }[]; refuter: C } | null,
) =>
  plan && needed.some(({ setting }) => setting === 'review')
    ? [...needed.filter(({ setting }) => setting !== 'review'), ...angleNeeds(plan)]
    : needed

/**
 * Refuses when a client that a turn needs is not there. It cannot look for the model, because only
 * the client knows whether that exists.
 */
export function requireClients(
  needed: readonly { name: string; setting: string; choice: Choice }[],
  env: NodeJS.ProcessEnv,
  usage: string,
  /** The repository, when these turns run where its run.agent says. */
  root?: string,
) {
  const environment = root === undefined ? null : agentEnvironment(root, env)
  if (environment && root) requireProjectEnvironment(environment, root, env)
  for (const { name, setting, choice } of needed) {
    if (!choice.client) continue
    clientAdapter(choice.client, usage)
    // The client is in the environment, and the first turn says it if it is not.
    if (environment) continue
    if (!findOnPath(choice.client, env))
      throw new CliError(
        `The ${name} needs ${choice.client}, which is not on your PATH.`,
        EXIT.refused,
        `install it, or choose another client with --client or wl config set ${setting}${/^(?:review|research|plan)\./.test(setting) ? '.' : '-'}client <id>.`,
      )
  }
}

/** Resolve QA independently so the author of the change never selects the readers by a turn flag. */
export function qaPlan(root: string, store: string, env: NodeJS.ProcessEnv) {
  const repo = readConfig(root)
  const user = readUserConfig(store)
  const choices = resolveQa(repo, user, currentChoices(root, store, env).review)
  const readers = Number(
    settingIn(repo, 'qa-readers') ??
      settingIn(user, 'qa-readers') ??
      SETTINGS['qa-readers'].default,
  )
  const { parallel } = reviewSettings({
    shared: readSharedConfig(root),
    project: readProjectConfig(root),
    user,
  })
  return { ...choices, readers, parallel }
}
