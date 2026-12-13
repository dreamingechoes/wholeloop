// Metric evidence crosses the event log, learn and status so readers use the same fields (#305).
import { boolean, nullable, number, object, oneOf, optional, string } from './schema.js'

export const metricChannel = oneOf('command', 'person')
export const metricBinding = object({ point: string, channel: metricChannel, source: string })
export const metricDefinition = object({
  metric: string,
  binding: metricBinding,
  target: string,
  window: nullable(string),
  closingRule: nullable(string),
  plannedBaseline: nullable(string),
})

export const metricBaseline = object({
  value: nullable(number),
  unit: optional(string),
  provenance: string,
})

export const metricWhen = oneOf('baseline', 'current', 'preview')
export const metricReport = object({
  metric: string,
  when: metricWhen,
  value: nullable(number),
  unit: optional(string),
  state: oneOf('value', 'no data', 'failed', 'waiting', 'not run'),
  evidence: oneOf('observed', 'declared by the person', 'unavailable'),
  channel: metricChannel,
  detail: optional(string),
  target: string,
  baseline: nullable(metricBaseline),
  change: nullable(number),
  met: nullable(boolean),
})
