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

/** Whether a binding is of a metric that a command or a person gives. */
export function isMetricBinding(binding: Binding): binding is LegacyMetricBinding {
  return (
    binding.point.startsWith('metric.') &&
    (binding.channel === 'command' || binding.channel === 'person')
  )
}

/** Whether wl can read a number through it, whatever its channel. */
export const readableMetric = (binding: Binding): binding is MetricBinding =>
  isMetricBinding(binding) || (binding.point.startsWith('metric.') && isToolBinding(binding))

/** The metrics that can be read here. */
export const metricBindings = (root: string, store: string): MetricBinding[] =>
  resolveBindings(root, store).filter(readableMetric)
