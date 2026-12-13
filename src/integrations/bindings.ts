// Named points keep tool choices in the repository or user layer, outside the loop (#299).
import type { Config } from '../check/config.js'
import { readConfig } from '../check/config.js'
import type { integrationBinding } from '../contracts/integrations.js'
import type { Value } from '../contracts/schema.js'
import { readUserConfig } from '../state/store.js'

export type Binding = Value<typeof integrationBinding>
export const FILE_POINTS = ['prd.import', 'prd.publish', 'tasks.track'] as const
const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

export function bindingFor(point: string, channel: string, source: string): Binding | string {
  const match = /^(metric|flag|comms)\.(.+)$/.exec(point)
  if (!(FILE_POINTS as readonly string[]).includes(point) && !NAME.test(match?.[2] ?? ''))
    return 'Use an integration point such as metric.signup-rate, flag.checkout or prd.import.'
  if (channel === 'none')
    return source.trim() ? 'The none channel takes no source.' : { point, channel, source: '' }
  if (
    channel !== 'command' &&
    channel !== 'person' &&
    channel !== 'client-tool' &&
    channel !== 'repository-skill'
  )
    return 'The channel must be command, person, client-tool, repository-skill or none.'
  if (!source.trim()) return 'Give the command, tool or source for the channel.'
  return { point, channel, source: source.trim() }
}

export function bindingsIn(config: Config | null): Binding[] {
  const bindings = config?.bindings
  if (bindings === undefined) return []
  if (!bindings || typeof bindings !== 'object' || Array.isArray(bindings))
    throw new Error('bindings must be an object keyed by integration point.')
  return Object.entries(bindings).map(([point, entry]) => {
    const binding = bindingFor(
      point,
      typeof entry?.channel === 'string' ? entry.channel : '',
      typeof entry?.source === 'string' ? entry.source : '',
    )
    if (typeof binding === 'string') throw new Error(`${point}: ${binding}`)
    return binding
  })
}

export function withBinding(config: Config | null, { point, channel, source }: Binding): Config {
  return {
    ...config,
    bindings: { ...(config?.bindings as object | undefined), [point]: { channel, source } },
  }
}

export function effectiveBindings(store: string, repository: Config | null): Binding[] {
  return [
    ...new Map(
      [...bindingsIn(repository), ...bindingsIn(readUserConfig(store))].map((binding) => [
        binding.point,
        binding,
      ]),
    ).values(),
  ].sort((a, b) => a.point.localeCompare(b.point))
}

export const resolveBindings = (root: string, store: string) =>
  effectiveBindings(store, readConfig(root))
