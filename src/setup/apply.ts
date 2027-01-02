// Writes what the page of wl setup proposed, and nothing else (#483). Everything is worked out before
// the first write, so a choice that cannot apply leaves the machine as it was.
import { ADAPTERS } from '../../adapters/index.js'
import {
  type Check,
  type Config,
  configFile,
  PROJECT_CONFIG,
  readProjectConfig,
  readSharedConfig,
  targetName,
  withCheck,
  writeTarget,
} from '../check/config.js'
import { type SettingKey, settingValues, withSetting } from '../check/settings.js'
import type { SetupChoice, SetupQuestion, SetupReport } from '../contracts/setup.js'
import { chosenAuthors, requireAuthors, WRITERS } from '../factory/authors.js'
import type { ClientAdapter } from '../install/adapter.js'
import {
  clientFiles,
  clientReady,
  type Installed,
  installClient,
  refusedText,
} from '../install/client.js'
import { filled, withRecipe } from '../integrations/apply.js'
import { resolveBindings } from '../integrations/bindings.js'
import { missingVariables, recipeFor } from '../integrations/recipes.js'
import { repositoryPreferences } from '../rules/inventory.js'
import { APPROVAL_DEFAULT, USER_CONFIG } from '../rules/order.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { findOnPath } from '../shared/path-command.js'
import { storeRoot } from '../state/location.js'
import {
  readSetupAnswers,
  readUserConfig,
  repositoryStatePath,
  type SetupAnswers,
  writeSetupAnswers,
} from '../state/store.js'
import { aloneLines, MINIMUM } from './alone.js'
import { checkName } from './commands.js'
import { headlessClient, type Look } from './look.js'
import {
  AUTHORS,
  isWork,
  PART_NAMES,
  PARTS,
  type Part,
  WALLS,
  WORK,
  type Work,
} from './questions.js'

type Name =
  SetupChoice['name'] | SetupQuestion['name'] | 'check' | 'prepare' | 'tests' | 'decides' | Part
export interface Picks {
  choices: ReadonlyMap<Name, string>
  /** What a recipe asks for, as in <recipe>.<name>=<text>. */
  values: ReadonlyMap<string, readonly string[]>
  /** The commands that prove a change, as in check=<command> or check.<name>=<command>. */
  checks: readonly Check[]
}
export const NO_PICKS: Picks = { choices: new Map(), values: new Map(), checks: [] }
const NAMES: readonly Name[] = [
  ...([
    'check',
    'prepare',
    'tests',
    'decides',
    'work',
    'flow',
    'client',
    'tasks',
    'approvals',
    'models',
    'links',
  ] as const),
  ...(['recipes', 'format'] as const),
  ...PART_NAMES,
]
type Layer = 'shared' | 'project'
interface Write {
  key: SettingKey
  value: string
  layer: Layer
}

export interface Plan {
  checks: (Check & { layer: Layer })[]
  /** The clients that still need their skills. */
  clients: ClientAdapter[]
  settings: Write[]
  recipes: string[]
  /** What the recipes read and this environment does not have. */
  variables: { recipe: string; name: string; help: string }[]
  /** The settings with everything above in them, for each layer that changes. */
  configs: Partial<Record<Layer, Config>>
  outside: string[]
  /** What the person lets wl decide alone, as they read it before giving it. */
  policy: string[] | null
  /** They said that its turns can work on this computer as them. */
  withoutWalls: boolean
  /** What the next repository proposes. */
  answers: SetupAnswers | null
}

/** The choices of a command line. Refuses one that is not known and two that say the same. */
export function picksFrom(args: string[], usage: string): Picks {
  const choices = new Map<Name, string>()
  const values = new Map<string, string[]>()
  const checks: Check[] = []
  for (const arg of args) {
    const [, own, command] = /^check(?:\.([a-z][a-z0-9-]*))?=(.*)$/s.exec(arg) ?? []
    if (command?.trim()) {
      const taken = checks.map(({ name }) => name)
      if (command.trim() !== 'none')
        checks.push({ name: own ?? checkName(command, taken), command: command.trim() })
      continue
    }
    const [, recipe, entry] = /^([a-z][a-z0-9-]*)\.([a-z][a-z0-9-]*=.*)$/s.exec(arg) ?? []
    if (recipe && entry) {
      values.set(recipe, [...(values.get(recipe) ?? []), entry])
      continue
    }
    const [, given, value] = /^([a-z]+)=(.*)$/s.exec(arg) ?? []
    const name = NAMES.find((known) => known === given)
    if (!name || !value?.trim())
      throw usageError(
        `Write each choice as <choice>=<value>, where the choice is ${NAMES.join(', ')}.`,
        usage,
      )
    choices.set(name, value.trim())
  }
  if (choices.has('work') && choices.has('approvals'))
    throw usageError('work already says when wl waits for you: leave approvals out.', usage)
  return { choices, values, checks }
}

const items = (value: string) => value.split(/[\s,]+/).filter(Boolean)

function clientFor(id: string, env: NodeJS.ProcessEnv): ClientAdapter {
  const adapter = Object.hasOwn(ADAPTERS, id) ? ADAPTERS[id] : undefined
  if (!adapter || !findOnPath(id, env))
    throw new CliError(
      adapter ? `${id} is not on your PATH.` : `${id} is not a client that wl knows.`,
      EXIT.refused,
      `choose one of ${Object.keys(ADAPTERS).join(', ')} that is installed.`,
    )
  return adapter
}

/** "<client>:<model>". The name of a model can have a colon too, and the one of a client cannot. */
function partOf(answer: string): { client: string; model?: string } {
  const [client = '', ...model] = answer.split(':')
  return { client: client.trim(), ...(model.length ? { model: model.join(':').trim() } : {}) }
}

/** A level that keeps a decision for the person also keeps it from a policy, so alone keeps none. */
const APPROVALS_OF: Record<Work, string> = {
  each: 'spec-and-result',
  spec: 'spec',
  alone: 'none',
}

const isClientKey = (key: string) => key.endsWith('-client')

/** What the next repository proposes. Another list of clients takes the place of the whole earlier one. */
function answersOf(given: Picks['choices'], last: SetupAnswers): SetupAnswers | null {
  const answers: SetupAnswers = {}
  for (const name of ['work', 'client', 'models', ...PART_NAMES] as const) {
    const answer = given.get(name)
    if (answer && answer !== 'none') answers[name] = answer
  }
  if (!Object.keys(answers).length) return null
  if (!answers.client) return { ...last, ...answers }
  return { ...(last.work ? { work: last.work } : {}), ...answers }
}

/** The authors that the policy would have, with the ones that this setup writes. */
function authorsOf(settings: readonly Write[], root: string, store: string): string[] {
  const written = settings.flatMap(({ key, value }) => (key === 'queue-authors' ? [value] : []))
  const chosen = written.length ? written : chosenAuthors(root, store)
  return chosen.length ? chosen : [WRITERS]
}

function planChecks(
  picks: Picks,
  again: boolean,
  configs: Plan['configs'],
  layers: Record<Layer, Config | null>,
  own: Layer,
) {
  const checks: Plan['checks'] = []
  // A second answer takes the place of the one that did not work.
  if (again) configs[own] = { ...layers[own], checks: [] }
  for (const check of picks.checks) {
    const result = withCheck(configs[own] ?? layers[own], check, true)
    if ('problem' in result)
      throw new CliError(result.problem, EXIT.refused, 'write it as check.<name>=<command>.')
    configs[own] = result.config
    checks.push({ ...check, layer: own })
  }
  return checks
}

/** The minimum of a review that each layer of settings asks for. */
const minimumsIn = (layers: readonly (Record<string, unknown> | null | undefined)[]): number[] =>
  layers.flatMap((layer) => {
    const minimum = layer?.['review-minimum']
    return minimum === undefined ? [] : [Number(minimum)]
  })

/** Whether they said that the turns work as them. Without walls and without that word, nothing is set. */
function choseNoWalls(picks: Picks, bound: readonly string[]): boolean {
  if (picks.values.get('alone')?.includes(`${WALLS}=none`)) return true
  if (bound.includes('run.agent')) return false
  throw new CliError(
    'Nothing was set: to work alone, the turns need walls, and no environment is connected.',
    EXIT.refused,
    'connect one with wl config apply agent-docker and wl config apply container-docker. If they can work on this computer as you, add alone.walls=none to the choices.',
  )
}

/** What the choices of the page, with the ones given instead, would write. */
export function planSetup(look: Look, picks: Picks, shared: boolean, again = false): Plan {
  const { root, context, config } = look
  const given = picks.choices
  const { env } = context
  const value = (name: Name) => {
    const chosen = given.get(name) ?? look.choices.find((choice) => choice.name === name)?.value
    return chosen === 'none' ? undefined : chosen
  }
  const layers = { shared: readSharedConfig(root), project: readProjectConfig(root) }
  const configs: Plan['configs'] = {}
  const settings: Write[] = []
  const own: Layer = shared ? 'shared' : 'project'

  const set = (key: SettingKey, chosen: string, layer: Layer) => {
    const result = withSetting(configs[layer] ?? layers[layer], key, chosen)
    if ('problem' in result)
      throw new CliError(result.problem, EXIT.refused, 'read the choices with wl setup.')
    const agreed = layers.shared?.[key]
    if (layer === 'project' && agreed !== undefined && agreed !== result.config[key])
      throw new CliError(
        `${key} is ${agreed} for everyone who uses this repository, in ${targetName('shared')}.`,
        EXIT.refused,
        'leave that choice out with <choice>=none, or agree the change with the team.',
      )
    configs[layer] = result.config
    settings.push({ key, value: String(result.config[key]), layer })
  }
  /** Only what differs from what already applies is written, or shared for the first time. */
  const change = (key: SettingKey, chosen: string, effective: string | number | undefined) => {
    const known = shared && layers.shared?.[key] === undefined ? undefined : effective
    const standard = settingValues(null).find((setting) => setting.key === key)?.value
    if (chosen !== String(known ?? standard)) set(key, chosen, own)
  }

  const checks = planChecks(picks, again, configs, layers, own)
  // Save the answer itself. Expanding it would freeze the defaults and hide later choices.
  const flow = value('flow')
  if (flow) set('flow', flow, own)
  const prepare = value('prepare')
  if (prepare || (again && given.has('prepare'))) set('setup', prepare ?? 'none', own)

  if (given.has('tests')) set('test-paths', value('tests') ?? 'none', own)
  if (given.has('decides')) set('check-files', value('decides') ?? 'none', own)

  const chosen = items(value('client') ?? '').map((id) => clientFor(id, env))
  const [adapter] = chosen
  if (adapter && headlessClient(config, env).client !== adapter.id)
    set('run-client', adapter.id, 'project')

  const models = value('models')
  if (models) {
    const [plan, build, ...more] = models.split(',').map((model) => model.trim())
    if (!plan || build === '' || more.length)
      throw new CliError(
        'models takes one model, or two as <plan>,<build>.',
        EXIT.refused,
        'write it again, or leave it out for the default of the client.',
      )
    if (build === undefined) set('run-model', plan, 'project')
    else {
      set('plan-model', plan, 'project')
      set('build-model', build, 'project')
    }
  }

  const parts = PART_NAMES.flatMap((name) => {
    const answer = given.get(name)
    return answer && answer !== 'none' ? [{ name, ...partOf(answer) }] : []
  })
  if (parts.length && given.has('models'))
    throw new CliError(
      'models is for all the work, and somebody else was named for a part of it.',
      EXIT.refused,
      'leave models out, or the parts.',
    )
  for (const { name, client: who, model } of parts) {
    const worker = clientFor(who, env)
    if (!chosen.some(({ id }) => id === worker.id)) {
      // Without a list of clients, naming one for a part of the work adds it.
      if (given.has('client'))
        throw new CliError(
          `${name} names ${who}, which is not one of the clients of this project.`,
          EXIT.refused,
          `add it, as in client=${[...chosen.map(({ id }) => id), who].join(',')}.`,
        )
      chosen.push(worker)
    }
    set(`${PARTS[name].key}-client`, worker.id, 'project')
    if (model) set(`${PARTS[name].key}-model`, model, 'project')
  }
  // A personal setting for every repository would still start a client that was left out here.
  if (given.has('client') && adapter) {
    const now = { ...readUserConfig(storeRoot(env)), ...config, ...configs.project }
    for (const { key, value: who } of settingValues(now))
      if (isClientKey(key) && typeof who === 'string' && who in ADAPTERS)
        if (!chosen.some(({ id }) => id === who)) set(key, adapter.id, 'project')
  }
  const clients = chosen.filter((one) => !clientReady(one, context))

  const work = given.get('work')
  if (work !== undefined && !isWork(work))
    throw new CliError(
      `work is one of ${WORK.join(', ')}.`,
      EXIT.refused,
      'read the questions with wl setup --json.',
    )
  const approvals = work ? APPROVALS_OF[work] : value('approvals')
  if (approvals) {
    const current = repositoryPreferences(root, env, config).approvals
    const settable = [targetName('shared'), PROJECT_CONFIG, USER_CONFIG, APPROVAL_DEFAULT]
    if (approvals !== current.value && !settable.includes(current.file))
      throw new CliError(
        `approvals is set by ${current.file}.`,
        EXIT.refused,
        `change the rule in ${current.file}.`,
      )
    // Nobody decides for a team that nothing waits for its people.
    if (work !== 'alone') change('approvals', approvals, current.value)
    else if (current.value !== approvals) set('approvals', approvals, 'project')
  }
  const effective = (key: SettingKey) =>
    settingValues(config).find((setting) => setting.key === key)?.value
  const links = value('links')
  if (links) change('worktree-links', items(links).join(' '), effective('worktree-links'))
  const format = value('format')
  if (format) change('format', format, effective('format'))

  const recipes: string[] = []
  const variables: Plan['variables'] = []
  const wanted = [...items(value('recipes') ?? ''), ...items(value('tasks') ?? '')]
  for (const name of wanted) {
    const recipe = recipeFor(root, storeRoot(env), name)
    if (!recipe)
      throw new CliError(
        `Unknown recipe ${name}.`,
        EXIT.refused,
        'run wl config detect for matching recipes.',
      )
    const entries = picks.values.get(name) ?? []
    const isAuthors = (entry: string) => entry.startsWith(`${AUTHORS}=`)
    const result = withRecipe(
      configs[own] ?? layers[own],
      resolveBindings(root, storeRoot(env)),
      name,
      {
        bindings: filled(
          name,
          recipe,
          entries.filter((entry) => !isAuthors(entry)),
        ),
      },
    )
    if (!result.added.length || !result.config) continue
    configs[own] = result.config
    const authors = entries.find(isAuthors)?.slice(AUTHORS.length + 1)
    if (authors) set('queue-authors', authors, own)
    recipes.push(name)
    variables.push(...missingVariables(recipe, env).map((one) => ({ recipe: name, ...one })))
  }
  const bound = [
    ...resolveBindings(root, storeRoot(env)).map(({ point }) => point),
    ...wanted.flatMap(
      (name) => recipeFor(root, storeRoot(env), name)?.bindings.map(({ point }) => point) ?? [],
    ),
  ]
  let policy: string[] | null = null
  let withoutWalls = false
  if (work === 'alone') {
    const tasks =
      wanted
        .flatMap((name) => recipeFor(root, storeRoot(env), name)?.bindings ?? [])
        .find(({ point }) => point === 'tasks.queue') ??
      resolveBindings(root, storeRoot(env)).find(({ point }) => point === 'tasks.queue')
    // Before the first write, because the policy that comes at the end would be refused.
    const asking = wanted.find((name) =>
      recipeFor(root, storeRoot(env), name)?.bindings.some(({ point }) => point === 'tasks.queue'),
    )
    if (tasks && !settings.some(({ key }) => key === 'queue-authors'))
      requireAuthors(
        { root, store: storeRoot(env), env },
        tasks.source,
        asking
          ? `add ${asking}.${AUTHORS}=<names|anyone> to the choices.`
          : 'run wl config set queue-authors <names|anyone>, and set it up again.',
      )
    const agreed = minimumsIn([
      layers.shared,
      { ...readUserConfig(storeRoot(env)), ...layers.project },
    ])
    // Nobody reads the result before its commit, so a review with a minimum has to.
    if (!agreed.length) set('review-minimum', String(MINIMUM), 'project')
    withoutWalls = choseNoWalls(picks, bound)
    policy = aloneLines(
      Math.max(...agreed, agreed.length ? 1 : MINIMUM),
      bound.includes('tasks.queue') ? authorsOf(settings, root, storeRoot(env)) : null,
      withoutWalls,
    )
  }
  return {
    checks,
    clients,
    ...{ policy, withoutWalls },
    answers: answersOf(given, readSetupAnswers(storeRoot(env))),
    settings,
    recipes,
    variables,
    configs,
    outside: [
      ...clients.flatMap((one) => clientFiles(one, context)),
      ...(configs.project ? [repositoryStatePath(storeRoot(env), 'settings', root)] : []),
    ],
  }
}

/** Whether everything that was chosen is already there. */
export const changesNothing = ({ clients, configs, policy }: Plan) =>
  !clients.length && !configs.shared && !configs.project && !policy

/** The skills go first: they are the one part that can still refuse, over a file of the person. */
export function applySetup(look: Look, plan: Plan) {
  const { root, context } = look
  const installed: { id: string; client: Installed }[] = []
  for (const adapter of plan.clients) {
    const client = installClient(adapter, 'user', context)
    if (client.result.status === 'refused')
      throw new CliError(
        `${refusedText(client)}\n${installed.length ? `Only the skills of ${installed.map(({ id }) => id).join(', ')} were written.` : 'Nothing was applied.'}`,
        EXIT.refused,
        'move them aside, then run it again.',
      )
    installed.push({ id: adapter.id, client })
  }
  for (const layer of ['shared', 'project'] as const) {
    const config = plan.configs[layer]
    if (config) writeTarget(root, layer, config)
  }
  if (plan.answers) writeSetupAnswers(storeRoot(context.env), plan.answers)
  return installed
}

const fileOf = (root: string, layer: Layer) =>
  layer === 'shared' ? configFile(root) : PROJECT_CONFIG

/** What was written, for a script. */
export const appliedReport = (
  { root }: Look,
  plan: Plan,
  installed: ReturnType<typeof applySetup>,
  policy?: string,
): NonNullable<SetupReport['applied']> => {
  const clients = installed.map(({ id, client: { dir, result } }) => ({
    id,
    dir,
    status: result.status,
  }))
  return {
    ...(clients[0] ? { client: clients[0] } : {}),
    ...(clients.length > 1 ? { clients } : {}),
    ...(policy ? { policy } : {}),
    ...planReport({ root }, plan),
  }
}

/** What applying writes, with the file of each setting. */
export const planReport = ({ root }: Pick<Look, 'root'>, plan: Plan) => ({
  ...(plan.checks.length
    ? {
        checks: plan.checks.map(({ name, command, layer }) => ({
          name,
          command,
          file: fileOf(root, layer),
        })),
      }
    : {}),
  settings: plan.settings.map(({ key, value, layer }) => ({
    key,
    value,
    file: fileOf(root, layer),
  })),
  recipes: plan.recipes,
  ...(plan.variables.length ? { variables: plan.variables } : {}),
  outside: plan.outside,
})
