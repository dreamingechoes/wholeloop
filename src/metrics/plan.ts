// Measurements come from the approved change or the covered rows of its initiative (#300, #305).
import { criterionLines, type MetricCheck, parseSuccessCriterion } from '../plan/criteria.js'
import { planFile } from '../plan/document.js'
import { personSource, readPrdFields } from '../plan/prd-fields.js'
import { parseSpec, type Spec, SUCCESS } from '../plan/spec.js'
import type { MetricDefinition } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { readRunFile } from '../state/store.js'
import { metricBindings } from './bindings.js'
import { parseTarget } from './value.js'

export type MetricScope = { root: string; store: string; run: RunState }

/** The name of a metric without the point that it is bound to. */
export const metricName = (name: string) => name.replace(/^metric\./, '')

function successMetrics(spec: Spec): MetricCheck[] {
  return criterionLines(spec.sections.get(SUCCESS) ?? '').flatMap(
    (line) => parseSuccessCriterion(line)?.checks.filter((check) => check.kind === 'metric') ?? [],
  )
}

/**
 * Which numbers a change has to read, with their source and their target, and what is wrong with
 * them. A slice also has those that it covers of its initiative.
 */
export function plannedMetrics({ root, store, run }: MetricScope, draft?: Spec) {
  const spec = draft ?? parseSpec(readRunFile(store, run.id, planFile(run)) ?? '')
  const parent = run.partOf ? readRunFile(store, run.partOf.run, 'initiative.md') : null
  const parentMetrics = parent ? readPrdFields(parseSpec(parent).sections).metrics : []
  const coverage = run.partOf ? readRunFile(store, run.id, 'metric-coverage') : null
  const covered = new Set(coverage?.split('\n') ?? [])
  const own = readPrdFields(spec.sections).metrics
  const checks = successMetrics(spec)
  const measurements = new Map(
    [...parentMetrics.filter(({ metric }) => covered.has(metric)), ...own].map((row) => [
      row.metric,
      row,
    ]),
  )
  // A Success check may name an initiative row even if this slice did not add its instrumentation.
  for (const check of checks) {
    const name = metricName(check.name)
    const row = parentMetrics.find(({ metric }) => metric === name)
    if (row && !measurements.has(name)) measurements.set(name, row)
  }
  const names = new Set([...measurements.keys(), ...checks.map(({ name }) => metricName(name))])
  if (!names.size) return { definitions: [] as MetricDefinition[], problems: [] as string[] }
  const bindings = new Map(metricBindings(root, store).map((binding) => [binding.point, binding]))
  const pointFor = (name: string) => {
    const source = measurements.get(name)?.source
    return source && !personSource(source) ? source : `metric.${name}`
  }
  const problems: string[] = []
  for (const { name, target } of checks) {
    const point = pointFor(metricName(name))
    if (!bindings.has(point) && !personSource(measurements.get(metricName(name))?.source ?? ''))
      problems.push(`Metric ${point} is unbound. Bind it with wl config bind.`)
    if (!parseTarget(target))
      problems.push(
        `Metric ${name} has an unreadable target: ${target}. Use at most, at least, down or up.`,
      )
  }
  const definitions: MetricDefinition[] = [...names].map((metric) => {
    const row = measurements.get(metric)
    const point = pointFor(metric)
    return {
      metric,
      binding: bindings.get(point) ?? {
        point,
        channel: 'person',
        source: row && personSource(row.source) ? row.source : point,
      },
      target: checks.find(({ name }) => metricName(name) === metric)?.target ?? row?.target ?? '',
      window: row?.window ?? null,
      closingRule: row?.closingRule ?? null,
      plannedBaseline: row?.baseline ?? null,
    }
  })
  return { definitions, problems }
}
