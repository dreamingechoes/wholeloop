// The event types come from the schema readers and consumers use (#311).
import type { personCheck } from '../contracts/confirm.js'
import type { eventSchema } from '../contracts/events.js'
import type {
  metricBaseline,
  metricDefinition,
  metricReport,
  metricWhen,
  toolMetricDefinition,
  toolMetricReport,
} from '../contracts/metrics.js'
import type { Value } from '../contracts/schema.js'
import type {
  adoptedLesson,
  afterRun,
  baselineCheck,
  checkResult,
  clientSession,
  criterionResult,
  criterionStatus,
  frameDecision,
  heard,
  rehearsalGap,
  rehearsalResult,
  scope,
  slice,
} from '../contracts/shared.js'

type CurrentEvent = Value<typeof eventSchema>
export type RunEvent =
  | CurrentEvent
  | (DistributiveOmit<CurrentEvent, 'schema'> & {
      schema: 'wholeloop/event@1' | 'wholeloop/event@2'
    })
export type EventType = RunEvent['type']

/** The fields a caller supplies. The store fills in the log envelope. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
export type NewEvent = DistributiveOmit<RunEvent, 'schema' | 'at' | 'run' | 'repo'>

export type CheckResult = Value<typeof checkResult>
export type BaselineCheck = Value<typeof baselineCheck>
export type ClientSession = Value<typeof clientSession>
export type Heard = Value<typeof heard>
export type FrameDecision = Value<typeof frameDecision>
export type RehearsalGap = Value<typeof rehearsalGap>
export type AfterRun = Value<typeof afterRun>
export type Slice = Value<typeof slice>
export type Scope = Value<typeof scope>
export type AdoptedLesson = Value<typeof adoptedLesson>
export type CriterionStatus = Value<typeof criterionStatus>
export type CriterionResult = Value<typeof criterionResult>
export type RehearsalResult = Value<typeof rehearsalResult>
export type MetricDefinition = Omit<Value<typeof metricDefinition>, 'binding'> & {
  binding: (Value<typeof metricDefinition> | Value<typeof toolMetricDefinition>)['binding']
}
export type LegacyMetricReport = Value<typeof metricReport>
export type ToolMetricReport = Value<typeof toolMetricReport>
export type MetricReport = LegacyMetricReport | ToolMetricReport
export type MetricBaseline = Value<typeof metricBaseline>
export type MetricWhen = Value<typeof metricWhen>

export type PersonCheck = Value<typeof personCheck>

/** Records that wl makes on its own, also while nobody looks. They are not work of the person. */
export const unattended = (type: RunEvent['type']) =>
  /^(?:headless|factory)\.|^task\.noted$|^policy\.(?:merg|not-|revert)/.test(type) ||
  type === 'pr.observed'
