// Repository points name how a team reads its metrics without a provider in the core (#299, #305).
import type { Config } from '../check/config.js'
import type { metricBinding } from '../contracts/metrics.js'
import type { Value } from '../contracts/schema.js'

export type MetricBinding = Value<typeof metricBinding>
const POINT = /^metric\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

export function bindingFor(point: string, channel: string, source: string): MetricBinding | string {
  if (!POINT.test(point)) return 'Use a metric point such as metric.signup-rate.'
  if (channel !== 'command' && channel !== 'person') return 'The channel must be command or person.'
  if (!source.trim()) return 'Give the command or where the person reads the metric.'
  return { point, channel, source: source.trim() }
}

export function metricBindings(config: Config | null): MetricBinding[] {
  const bindings = config?.bindings
  if (bindings === undefined) return []
  if (!bindings || typeof bindings !== 'object' || Array.isArray(bindings))
    throw new Error('bindings must be an object keyed by integration point.')
  return Object.entries(bindings)
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([point, entry]) => {
      if (!point.startsWith('metric.')) return []
      const binding = bindingFor(
        point,
        typeof entry?.channel === 'string' ? entry.channel : '',
        typeof entry?.source === 'string' ? entry.source : '',
      )
      if (typeof binding === 'string') throw new Error(`${point}: ${binding}`)
      return [binding]
    })
}

export function withBinding(
  config: Config | null,
  { point, channel, source }: MetricBinding,
): Config {
  return {
    ...config,
    bindings: { ...(config?.bindings as object | undefined), [point]: { channel, source } },
  }
}
