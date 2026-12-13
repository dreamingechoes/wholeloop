// Metrics only use channels whose readings the core knows how to verify (#305, #310).
import type { metricBinding } from '../contracts/metrics.js'
import type { Value } from '../contracts/schema.js'
import {
  type Binding,
  type ClientToolBinding,
  isToolBinding,
  resolveBindings,
} from '../integrations/bindings.js'

type LegacyMetricBinding = Value<typeof metricBinding>
export type MetricBinding = LegacyMetricBinding | ClientToolBinding

export function isMetricBinding(binding: Binding): binding is LegacyMetricBinding {
  return (
    binding.point.startsWith('metric.') &&
    (binding.channel === 'command' || binding.channel === 'person')
  )
}

export function metricBindings(root: string, store: string): MetricBinding[] {
  return resolveBindings(root, store).filter(
    (binding): binding is MetricBinding =>
      isMetricBinding(binding) || (binding.point.startsWith('metric.') && isToolBinding(binding)),
  )
}
