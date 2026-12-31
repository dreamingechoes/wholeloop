// Which client and model each step of a headless run uses, and where that choice came from. A model
// belongs to the client it was chosen for, so changing the client never carries over a model that
// the new one does not know.
import type { Kind } from '../angles/files.js'
import type { modelStep, stepChoice } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { LEVELS, type Level } from '../plan/difficulty.js'
import type { RunState } from '../state/run-state.js'

/** The review belongs to the build step in the published records, but chooses its own model. */
export type ModelStep = Value<typeof modelStep> | 'review'
export type Choice = Value<typeof stepChoice>
export interface Given {
  client?: string
  model?: string
}
type Settings = Record<string, unknown> | null | undefined
interface Source extends Given {
  from: string
}
export interface Resolved extends Choice {
  clientFrom: string
  modelFrom: string | null
}

/** The levels with settings of their own. Normal uses those of the build. */
export type OwnLevel = Exclude<Level, 'normal'>
/** What each step resolves to. `levels` is there once a setting tells the levels apart. */
export type AllResolved = Record<ModelStep | 'run', Resolved> & {
  levels?: Record<OwnLevel, Resolved>
}

export const MODEL_STEPS = ['plan', 'build'] as const satisfies readonly Value<typeof modelStep>[]
export const REPOSITORY = 'the repository settings'
export const PERSONAL = 'your settings'

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined)

/** Both files at one level, with the repository's first. */
const level = (prefix: string, repository: Settings, user: Settings): Source[] =>
  [
    { settings: repository, from: REPOSITORY },
    { settings: user, from: PERSONAL },
  ].map(({ settings, from }) => ({
    client: text(settings?.[`${prefix}-client`]),
    model: text(settings?.[`${prefix}-model`]),
    from: `${prefix}-%s in ${from}`,
  }))

function choose(levels: Source[][]): Resolved {
  const clientAt = (index: number) =>
    levels
      .slice(index)
      .flat()
      .find(({ client }) => client)
  const chosen = clientAt(0)
  const client = chosen?.client ?? ''
  // A source that names only a model chose it for the client in force at its own level.
  const model = levels
    .flatMap((sources, index) =>
      sources.map((source) => ({ ...source, owner: source.client ?? clientAt(index)?.client })),
    )
    .find((source) => source.model && source.owner === client)
  return {
    client,
    model: model?.model ?? null,
    clientFrom: chosen?.from.replace('%s', 'client') ?? '',
    modelFrom: model?.from.replace('%s', 'model') ?? null,
  }
}

/** The choice for each step and, as the reports have always shown, the one for the whole run. */
export function resolveChoices({
  given = {},
  repository,
  user,
  fallback,
}: {
  given?: Given
  repository: Settings
  user: Settings
  fallback: { client: string; from: string }
}): AllResolved {
  const command: Source[] = [{ client: text(given.client), model: text(given.model), from: '--%s' }]
  const whole = [level('run', repository, user), [fallback]]
  const build = level('build', repository, user)
  const easy = level('build-easy', repository, user)
  const hard = level('build-hard', repository, user)
  return {
    run: choose([command, ...whole]),
    plan: choose([command, level('plan', repository, user), ...whole]),
    build: choose([command, build, ...whole]),
    review: choose([command, level('review', repository, user), ...whole]),
    ...([...easy, ...hard].some(({ client, model }) => client || model)
      ? {
          levels: {
            easy: choose([command, easy, build, ...whole]),
            hard: choose([command, hard, build, ...whole]),
          },
        }
      : {}),
  }
}

/** The first choice of these levels, or else a whole one that was resolved before. */
function orElse(levels: Source[][], whole: Resolved): Resolved {
  const chosen = choose([
    ...levels,
    [{ client: whole.client, model: whole.model ?? undefined, from: '%s' }],
  ])
  return {
    ...chosen,
    clientFrom: chosen.clientFrom === 'client' ? whole.clientFrom : chosen.clientFrom,
    modelFrom: chosen.modelFrom === 'model' ? whole.modelFrom : chosen.modelFrom,
  }
}

/** What writes the case against a decision (#528). Without its own settings, what reviews. */
export const resolveAgainst = (repository: Settings, user: Settings, review: Resolved) =>
  orElse([level('against', repository, user)], review)

/** The standalone acceptance readers inherit the review choice, including the owner of the model. */
export const resolveQa = (repository: Settings, user: Settings, review: Resolved) => {
  const choice = orElse([level('qa', repository, user)], review)
  return {
    choice,
    tests: orElse([level('qa-tests', repository, user)], choice),
    refuter: orElse([level('qa-refute', repository, user)], choice),
  }
}

/** What writes the checks that a builder does not see (#684). Without its own settings, what reviews. */
export const resolveReserve = (repository: Settings, user: Settings, review: Resolved) =>
  orElse([level('reserve', repository, user)], review)

/**
 * Whether two choices can be one model. A client can name the provider before the model, and one
 * without a name is the default of its client, which nobody can tell from a named one.
 */
export function sameModel(one: Choice, other: Choice): boolean {
  const bare = ({ model }: Choice) => model?.split('/').at(-1)?.toLowerCase()
  return one.model && other.model ? bare(one) === bare(other) : one.client === other.client
}

/** What each angle of a review runs with, and what looks a second time at its findings (#521). */
export function resolveAngles({
  angles,
  given = {},
  repository,
  user,
  review,
  kind = 'review',
}: {
  /** With the client and the model that the file of an angle names, which come after its settings. */
  angles: readonly { name: string; client?: string; model?: string; file?: string }[]
  given?: Given
  repository: Settings
  user: Settings
  /** What a whole review would run with, which decides for an angle without a choice of its own. */
  review: Resolved
  /** The angles of a plan have settings of their own names (#527). */
  kind?: 'review' | 'plan'
}): { angles: { angle: string; choice: Resolved }[]; refuter: Resolved } {
  const command = commandLevel(given)
  const pick = (levels: Source[][]) => orElse(levels, review)
  return {
    angles: angles.map((angle) => ({
      angle: angle.name,
      choice: pick([command, ...ownLevels(kind, angle, repository, user)]),
    })),
    refuter: pick([command, level('review-refute', repository, user)]),
  }
}

const commandLevel = (given: Given): Source[] => [
  { client: text(given.client), model: text(given.model), from: '--%s' },
]

interface OwnChoice {
  name: string
  client?: string
  model?: string
  file?: string
}
/** What was chosen for one angle: its settings, and then what its file names. */
const ownLevels = (
  kind: Kind,
  { name, client, model, file }: OwnChoice,
  repository: Settings,
  user: Settings,
): Source[][] => [
  [
    { settings: repository, from: REPOSITORY },
    { settings: user, from: PERSONAL },
  ].map(({ settings, from }) => ({
    client: text(settings?.[`${kind}.${name}.client`]),
    model: text(settings?.[`${kind}.${name}.model`]),
    from: `${kind}.${name}.%s in ${from}`,
  })),
  [{ client, model, from: `%s in ${file}` }],
]

/** What each reader of a research runs with (#526). Its second look runs with the same. */
export const resolveReaders = ({
  angles,
  given = {},
  repository,
  user,
  fallback,
}: {
  angles: readonly OwnChoice[]
  given?: Given
  repository: Settings
  user: Settings
  /** The client of the session, which already knows its own sources. */
  fallback: { client: string; from: string }
}): Resolved[] =>
  angles.map((angle) =>
    choose([
      commandLevel(given),
      ...ownLevels('research', angle, repository, user),
      level('research', repository, user),
      [fallback],
    ]),
  )

/** How a build is reviewed, with the repository's word before the person's. */
type ReviewMode = 'off' | 'on' | 'angles'

/**
 * How a build is reviewed. The setting of the repository wins, and anything that is not understood
 * is the same as off.
 */
export function reviewMode(repository: Settings, user: Settings): ReviewMode {
  const value = text(repository?.['run-review']) ?? text(user?.['run-review'])
  return value === 'on' || value === 'angles' ? value : 'off'
}

/** Whether a finished brief asks for a check of its sources, in the same order. */
export const verifyResearchOn = (repository: Settings, user: Settings) =>
  (text(repository?.['verify-research']) ?? text(user?.['verify-research'])) === 'on'

/** Whether a build whose checks keep failing goes on with the model of the next level. */
export const escalates = (repository: Settings, user: Settings) =>
  (text(repository?.escalate) ?? text(user?.escalate)) !== 'off'

export interface Choices extends Choice {
  steps: Record<Value<typeof modelStep>, Choice> & {
    review?: Choice
    levels?: Record<OwnLevel, Choice>
  }
}

/** What builds a task of this level. */
export const buildChoice = (
  { build, levels }: Pick<Choices['steps'], 'build' | 'levels'>,
  difficulty: Level,
): Choice => (difficulty === 'normal' ? build : (levels?.[difficulty] ?? build))

/** The next level that builds with something else, or null when there is none above. */
export function levelAbove(
  steps: Pick<Choices['steps'], 'build' | 'levels'>,
  difficulty: Level,
): { level: Level; choice: Choice } | null {
  const now = buildChoice(steps, difficulty)
  return (
    LEVELS.slice(LEVELS.indexOf(difficulty) + 1)
      .map((above) => ({ level: above, choice: buildChoice(steps, above) }))
      .find(({ choice }) => choice.client !== now.client || choice.model !== now.model) ?? null
  )
}

const plain = ({ client, model }: Choice): Choice => ({ client, model })

/**
 * A run keeps the choice it started with. Only a command that names another client or model
 * changes it, and a new client then gets its own model from the settings.
 */
export function choicesFor(
  run: Pick<RunState, 'headless'>,
  given: Given,
  resolved: AllResolved,
  /** Read again whenever the run goes on, so a review that cannot finish can be turned off. */
  reviewing = false,
): Choices {
  const recorded = run.headless
  const kept = (before: Choice | undefined, fresh: Choice) =>
    !before || (given.client && given.client !== before.client)
      ? plain(fresh)
      : { client: before.client, model: given.model ?? before.model }
  const all = recorded && plain(recorded)
  // A run that started before the levels had settings keeps the one model it had.
  const levels = recorded ? recorded.steps?.levels : resolved.levels
  return {
    ...kept(all, resolved.run),
    steps: {
      plan: kept(recorded?.steps?.plan ?? all, resolved.plan),
      build: kept(recorded?.steps?.build ?? all, resolved.build),
      ...(reviewing ? { review: kept(recorded?.steps?.review, resolved.review) } : {}),
      ...(levels
        ? {
            levels: {
              easy: kept(recorded && levels.easy, resolved.levels?.easy ?? resolved.build),
              hard: kept(recorded && levels.hard, resolved.levels?.hard ?? resolved.build),
            },
          }
        : {}),
    },
  }
}

/** A client with its model, as the person reads it. */
export const choiceName = ({ client, model }: Choice) =>
  model ? `${client} ${model}` : `${client} with its default model`
