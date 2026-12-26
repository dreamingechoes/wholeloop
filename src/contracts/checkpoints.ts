// The same recorded impact appears in learn, status, release notes and the following plan.
import { metricBaseline } from './metrics.js'
import { array, boolean, nullable, number, object, oneOf, optional, string } from './schema.js'
import { clientSession, rehearsalResult } from './shared.js'

export const checkpointDecision = oneOf('continue', 'keep', 'iterate', 'remove')
export const impactRow = object({
  metric: string,
  kind: oneOf('adoption', 'guardrail'),
  baseline: nullable(metricBaseline),
  value: nullable(number),
  unit: optional(string),
  state: oneOf('value', 'no data yet', 'unavailable'),
  change: nullable(number),
  target: string,
  met: nullable(boolean),
  evidence: oneOf('observed', 'declared by the person', 'unavailable'),
  channel: oneOf('command', 'client-tool', 'person'),
})
export const checkpointWindow = object({ start: string, end: string })
export const checkpoint = object({
  day: number,
  due: string,
  anchor: string,
  window: checkpointWindow,
  impact: array(impactRow),
  success: array(rehearsalResult),
  recordedAt: string,
  decision: nullable(checkpointDecision),
  note: nullable(string),
})
export const checkpoints = object({
  next: nullable(object({ day: number, due: string, ready: boolean })),
  waitingForExposure: boolean,
  history: array(checkpoint),
})
export const flagRemoval = object({
  file: string,
  evidence: oneOf('prepared', 'observed'),
  call: optional(object({ session: clientSession, id: string })),
  detail: optional(string),
})
/** The work that a decision asks for, as a task of the team. */
const nextTaskFields = {
  title: string,
  to: string,
  /** What the person read before they sent it. */
  digest: optional(string),
  mark: optional(string),
  url: optional(string),
  /** Why it is not in the queue. */
  note: optional(string),
}
export const nextTask = object(nextTaskFields)
export const nextTaskRecord = object({ ...nextTaskFields, at: string })
