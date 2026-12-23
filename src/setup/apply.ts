// Writes what the page of wl setup proposed, and nothing else (#483). Everything is worked out before
// the first write, so a choice that cannot apply leaves the machine as it was.
import { ADAPTERS } from '../../adapters/index.js'
import {
  type Config,
  configFile,
  PROJECT_CONFIG,
  readProjectConfig,
  readSharedConfig,
  type SettingKey,
  settingValues,
  targetName,
  withSetting,
  writeTarget,
} from '../check/config.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { SetupChoice, SetupReport } from '../contracts/setup.js'
import type { ClientAdapter } from '../install/adapter.js'
import {
  clientFiles,
  clientReady,
  type Installed,
  installClient,
  refusedText,
} from '../install/client.js'
import { resolveBindings } from '../integrations/bindings.js'
import { withRecipe } from '../integrations/command.js'
import { recipeFor } from '../integrations/recipes.js'
import { repositoryPreferences } from '../rules/inventory.js'
import { APPROVAL_DEFAULT, USER_CONFIG } from '../rules/order.js'
import { findOnPath } from '../shared/path-command.js'
import { storeRoot } from '../state/location.js'
import { repositoryStatePath } from '../state/store.js'
import { headlessClient, type Look } from './look.js'

type Name = SetupChoice['name']
export type Picks = ReadonlyMap<Name, string>
const NAMES: readonly Name[] = ['client', 'approvals', 'models', 'links', 'recipes', 'format']
type Layer = 'shared' | 'project'
interface Write {
  key: SettingKey
  value: string
  layer: Layer
}

export interface Plan {
  client: ClientAdapter | null
  settings: Write[]
  recipes: string[]
  /** The settings with everything above in them, for each layer that changes. */
  configs: Partial<Record<Layer, Config>>
  outside: string[]
}

export function picksFrom(args: string[], usage: string): Picks {
  const picks = new Map<Name, string>()
  for (const arg of args) {
    const [, given, value] = /^([a-z]+)=(.*)$/s.exec(arg) ?? []
    const name = NAMES.find((known) => known === given)
    if (!name || !value?.trim())
      throw usageError(
        `Write each choice as <choice>=<value>, where the choice is ${NAMES.join(', ')}.`,
        usage,
      )
    picks.set(name, value.trim())
  }
  return picks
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

/** What the choices of the page, with the ones given instead, would write. */
export function planSetup(look: Look, picks: Picks, shared: boolean): Plan {
  const { root, context, config } = look
  const { env } = context
  const value = (name: Name) => {
    const chosen = picks.get(name) ?? look.choices.find((choice) => choice.name === name)?.value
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
    const given = layers.shared?.[key]
    if (layer === 'project' && given !== undefined && given !== result.config[key])
      throw new CliError(
        `${key} is ${given} for everyone who uses this repository, in ${targetName('shared')}.`,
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

  const id = value('client')
  const adapter = id ? clientFor(id, env) : null
  const client = adapter && !clientReady(adapter, context) ? adapter : null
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

  const approvals = value('approvals')
  if (approvals) {
    const current = repositoryPreferences(root, env, config).approvals
    const settable = [targetName('shared'), PROJECT_CONFIG, USER_CONFIG, APPROVAL_DEFAULT]
    if (approvals !== current.value && !settable.includes(current.file))
      throw new CliError(
        `approvals is set by ${current.file}.`,
        EXIT.refused,
        `change the rule in ${current.file}.`,
      )
    change('approvals', approvals, current.value)
  }
  const effective = (key: SettingKey) =>
    settingValues(config).find((setting) => setting.key === key)?.value
  const links = value('links')
  if (links) change('worktree-links', items(links).join(' '), effective('worktree-links'))
  const format = value('format')
  if (format) change('format', format, effective('format'))

  const recipes: string[] = []
  for (const name of items(value('recipes') ?? '')) {
    const recipe = recipeFor(root, storeRoot(env), name)
    if (!recipe)
      throw new CliError(
        `Unknown recipe ${name}.`,
        EXIT.refused,
        'run wl config detect for matching recipes.',
      )
    const result = withRecipe(
      configs[own] ?? layers[own],
      resolveBindings(root, storeRoot(env)),
      name,
      recipe,
    )
    if (!result.added.length || !result.config) continue
    configs[own] = result.config
    recipes.push(name)
  }
  return {
    client,
    settings,
    recipes,
    configs,
    outside: [
      ...(client ? clientFiles(client, context) : []),
      ...(configs.project ? [repositoryStatePath(storeRoot(env), 'settings', root)] : []),
    ],
  }
}

export const changesNothing = ({ client, configs }: Plan) =>
  !client && !configs.shared && !configs.project

/** The skills go first: they are the one part that can still refuse, over a file of the person. */
export function applySetup(look: Look, plan: Plan) {
  const { root, context } = look
  const installed = plan.client ? installClient(plan.client, 'user', context) : null
  if (installed?.result.status === 'refused')
    throw new CliError(
      `${refusedText(installed)}\nNothing was applied.`,
      EXIT.refused,
      'move them aside, then run it again.',
    )
  for (const layer of ['shared', 'project'] as const) {
    const config = plan.configs[layer]
    if (config) writeTarget(root, layer, config)
  }
  return installed
}

const fileOf = (root: string, layer: Layer) =>
  layer === 'shared' ? configFile(root) : PROJECT_CONFIG

export const appliedReport = (
  { root }: Look,
  plan: Plan,
  installed: Installed | null,
): NonNullable<SetupReport['applied']> => ({
  ...(installed && plan.client
    ? { client: { id: plan.client.id, dir: installed.dir, status: installed.result.status } }
    : {}),
  settings: plan.settings.map(({ key, value, layer }) => ({
    key,
    value,
    file: fileOf(root, layer),
  })),
  recipes: plan.recipes,
  outside: plan.outside,
})
