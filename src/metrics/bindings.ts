// Metrics only use channels whose readings the core knows how to verify (#305, #310).
import type { metricBinding } from '../contracts/metrics.js'
import type { Value } from '../contracts/schema.js'
import { type Binding, resolveBindings } from '../integrations/bindings.js'

export type MetricBinding = Value<typeof metricBinding>

export function isMetricBinding(binding: Binding): binding is MetricBinding {
  return (
    binding.point.startsWith('metric.') &&
    (binding.channel === 'command' || binding.channel === 'person')
  )
}

export function metricBindings(root: string, store: string): MetricBinding[] {
  return resolveBindings(root, store).filter(isMetricBinding)
}
