// Reconstruct the evidence before inputs from the reply being recorded (#352).
// A different session, a newer reply or an automatic reading never carries this exemption.
import { isDeepStrictEqual } from 'node:util'
import type { MetricReport, PersonCheck, RunEvent } from '../state/events.js'
import { decisionFingerprint, type Observation, observationChange } from './decision-state.js'
import { type Reply, sameReply } from './heard.js'

type Reading = Extract<RunEvent, { type: 'metric.read' | 'metric.tool-read' }>
const isReading = (event: RunEvent): event is Reading =>
  event.type === 'metric.read' || event.type === 'metric.tool-read'

/**
 * The values as they were before the message that brought them. Without this, recording the number
 * that the person gave would look like a change since they decided.
 */
export function priorInputs(
  history: readonly RunEvent[],
  anchor: RunEvent | undefined,
  reply: Reply | undefined,
  metrics: readonly MetricReport[],
  confirmations: readonly PersonCheck[] = [],
  period?: string,
) {
  const index = anchor ? history.indexOf(anchor) : -1
  const earlier = history.slice(0, index + 1)
  const later = history.slice(index + 1)
  const remaining = [...confirmations]
  let adjusted = false
  if (!reply || index < 0) return { metrics: [...metrics], confirmations: remaining, adjusted }

  for (const confirmation of confirmations) {
    const last = [...later]
      .reverse()
      .find(
        (event) =>
          event.type === 'criterion.confirmed' &&
          event.confirmation.criterion === confirmation.criterion,
      )
    if (last?.type !== 'criterion.confirmed' || !sameReply(last, reply)) continue
    const prior = [...earlier]
      .reverse()
      .find(
        (event) =>
          event.type === 'criterion.confirmed' &&
          event.confirmation.criterion === confirmation.criterion,
      )
    const at = remaining.indexOf(confirmation)
    remaining.splice(at, 1, ...(prior?.type === 'criterion.confirmed' ? [prior.confirmation] : []))
    adjusted = true
  }

  const readings = metrics.map((report): MetricReport => {
    if (report.channel !== 'person' || report.evidence !== 'declared by the person') return report
    const sameMetric = (event: RunEvent): event is Reading =>
      isReading(event) &&
      event.report.metric === report.metric &&
      event.report.when === report.when &&
      (period === undefined || event.period === period)
    const last = [...later].reverse().find(sameMetric)
    if (!last || !sameReply(last, reply) || !isDeepStrictEqual(last.report, report)) return report
    const prior = [...earlier]
      .reverse()
      .find((event) => sameMetric(event) && event.period === last.period)
    if (!prior || !isReading(prior)) return report
    adjusted = true
    return prior.report
  })
  return { metrics: readings, confirmations: remaining, adjusted }
}

/**
 * What to keep of that in the record of a decision, or nothing when it took no value from the
 * message.
 */
export function inputState(
  reply: Reply | undefined,
  prior: Observation | undefined,
  adjusted: Observation | undefined,
) {
  if (!reply || !prior || !adjusted) return {}
  const changed = observationChange(prior, adjusted)
  return {
    replyAt: reply.at,
    inputState: decisionFingerprint(prior),
    ...(changed ? { inputChange: changed } : {}),
  }
}
