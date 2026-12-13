// The same metric readers and target comparison serve rollout criteria and guardrails.
import { metricName } from '../metrics/plan.js'
import { meetsTarget } from '../metrics/value.js'
import { parseSuccessCriterion } from '../plan/criteria.js'
import type { Measurement, Rollout } from '../plan/prd-fields.js'
import type { MetricReport } from '../state/events.js'
import type { RolloutState } from './state.js'

type Criterion = RolloutState['criteria'][number]
const observedValue = (report: MetricReport | undefined) =>
  report?.value === null || report?.value === undefined
    ? {}
    : { value: `${report.value}${report.unit ? ` ${report.unit}` : ''}` }

export function criteriaFor(
  plan: Rollout,
  step: number | null,
  next: number | null,
  metrics: MetricReport[],
  measurements: Measurement[],
  declared: boolean,
): Criterion[] {
  const rules: { kind: Criterion['kind']; text: string }[] = []
  const current = step === null ? null : plan.steps[step - 1]
  const upcoming = next === null ? null : plan.steps[next - 1]
  if (upcoming) rules.push({ kind: 'entry', text: upcoming.entry })
  if (current)
    rules.push({ kind: 'exit', text: current.exit }, { kind: 'rollback', text: current.rollback })
  for (const { metric, target, kind } of measurements)
    if (kind === 'guardrail')
      rules.push({ kind: 'guardrail', text: `metric "${metric}" ${target}` })
  return rules.flatMap(({ kind, text }): Criterion[] => {
    if (/^(?:always|none|n\/a)(?:\s*—.*)?$/i.test(text))
      return [
        {
          kind,
          text,
          met: kind !== 'rollback' || /^always$/i.test(text),
          evidence: 'declared by the person',
        },
      ]
    const named = measurements.find(({ metric }) => text.startsWith(`${metric} `))
    const namedMetric = named
      ? `metric "${named.metric}" ${text.slice(named.metric.length + 1)}`
      : text
    const parsed =
      parseSuccessCriterion(text) ?? parseSuccessCriterion(`Criteria — checked by ${namedMetric}`)
    const checks = parsed?.checks ?? [{ kind: 'person' as const }]
    return checks.map((check): Criterion => {
      if (check.kind !== 'metric')
        return {
          kind,
          text,
          met: declared ? kind !== 'rollback' : null,
          evidence: declared ? 'declared by the person' : 'unavailable',
        }
      const report = metrics.find(({ metric }) => metric === metricName(check.name))
      return {
        kind,
        text,
        met: report ? meetsTarget(report, report.baseline, check.target) : null,
        evidence: report?.evidence ?? 'unavailable',
        ...observedValue(report),
      }
    })
  })
}

export function preventsWidening(criteria: Criterion[]): Criterion[] {
  return criteria.filter(({ kind, met }) => (kind === 'rollback' ? met !== false : met !== true))
}
