// Metric evidence crosses the event log, learn and status so readers use the same fields (#305).
import { clientToolBinding } from './integrations.js'
import { boolean, literal, nullable, number, object, oneOf, optional, string } from './schema.js'
import { clientSession } from './shared.js'

export const metricChannel = oneOf('command', 'person')
export const metricBinding = object({
  point: string,
  channel: metricChannel,
  source: string,
  value: optional(string),
})
export const definitionFields = {
  metric: string,
  target: string,
  window: nullable(string),
  closingRule: nullable(string),
  plannedBaseline: nullable(string),
}
export const metricDefinition = object({ ...definitionFields, binding: metricBinding })
export const toolMetricDefinition = object({ ...definitionFields, binding: clientToolBinding })

export const metricBaseline = object({
  value: nullable(number),
  unit: optional(string),
  provenance: string,
})

export const metricWhen = oneOf('baseline', 'current', 'preview')
export const metricState = oneOf('value', 'no data', 'failed', 'waiting', 'not run')
/** The call of a client that a value comes from, in the client's own record. */
export const clientToolCall = object({
  session: clientSession,
  id: string,
  excerpt: optional(string),
})
const reportFields = {
  metric: string,
  when: metricWhen,
  value: nullable(number),
  unit: optional(string),
  state: metricState,
  evidence: oneOf('observed', 'declared by the person', 'unavailable'),
  detail: optional(string),
  target: string,
  baseline: nullable(metricBaseline),
  change: nullable(number),
  met: nullable(boolean),
}
export const metricReport = object({ ...reportFields, channel: metricChannel })
export const toolMetricReport = object({
  ...reportFields,
  channel: literal('client-tool'),
  call: optional(clientToolCall),
})
