// Pin how a number is read before running a channel. Retries reuse that definition and its baseline.

import { CliError, EXIT } from '../cli/errors.js'
import { previewCommand } from '../learn/success.js'
import { baselineProvenance } from '../plan/prd-fields.js'
import { withFailureOutput } from '../shared/evidence.js'
import { requireHeard } from '../shared/heard.js'
import { runCommand } from '../shared/process.js'
import type {
  MetricBaseline,
  MetricDefinition,
  MetricReport,
  MetricWhen,
  RunEvent,
} from '../state/events.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, readRun } from '../state/store.js'
import { type MetricScope, metricName, plannedMetrics } from './plan.js'
import { meetsTarget, metricValue, relativeChange } from './value.js'

type Observation = Pick<
  MetricReport,
  'value' | 'unit' | 'state' | 'channel' | 'evidence' | 'detail'
>
export interface ReadingOptions {
  when: MetricWhen
  cwd: string
  env: NodeJS.ProcessEnv
  refresh?: boolean
  preview?: { site: string; origin: string }
  declaration?: { metric: string; value: string }
  redefine?: { metric: string; note: string }
}

const definitionEvents = (events: RunEvent[]) =>
  events.filter((event) => event.type === 'metric.defined')
const readings = (events: RunEvent[]) => events.filter((event) => event.type === 'metric.read')

function comparable(a: MetricDefinition, b: MetricDefinition): boolean {
  return (
    a.binding.point === b.binding.point &&
    a.binding.channel === b.binding.channel &&
    a.binding.source === b.binding.source &&
    a.window === b.window &&
    a.closingRule === b.closingRule
  )
}

function plannedBaseline(planned: string | null): MetricBaseline | null {
  if (!planned) return null
  const label = baselineProvenance(planned)
  const raw = /^(.+?)\s+\(?(?:measured\s|unverified\s|inherited\s)/i.exec(planned)?.[1]
  const measurement =
    raw && (label === 'measured' || label === 'inherited') ? metricValue(raw) : null
  return { value: null, ...measurement, provenance: planned }
}

function latestBaseline(definition: MetricDefinition, events: RunEvent[]): MetricBaseline | null {
  let latest: MetricBaseline | null = null
  let current: MetricDefinition | undefined
  for (const event of events) {
    if (event.type === 'metric.defined' && event.definition.metric === definition.metric) {
      if (current && !comparable(current, event.definition)) latest = null
      current = event.definition
    }
    if (
      event.type === 'metric.read' &&
      event.report.metric === definition.metric &&
      event.report.when === 'baseline'
    )
      latest = event.report.baseline
  }
  return current && comparable(current, definition) ? latest : null
}

function baselineOf(
  observation: Observation,
  previous: MetricBaseline | null,
  at: string,
): MetricBaseline {
  if (
    previous &&
    (observation.state === 'waiting' ||
      observation.state === 'not run' ||
      (observation.state !== 'value' && previous.value !== null))
  )
    return previous
  const { value, unit, state, channel } = observation
  const provenance =
    state === 'value'
      ? observation.evidence === 'declared by the person'
        ? 'declared by the person'
        : `measured ${at.slice(0, 10)} · ${channel}`
      : state === 'waiting' && previous
        ? previous.provenance
        : `${state} · ${channel}`
  return { value, ...(unit ? { unit } : {}), provenance }
}

function personReading(definition: MetricDefinition, value: string | undefined): Observation {
  if (value === undefined)
    return {
      value: null,
      state: 'waiting',
      channel: 'person',
      evidence: 'unavailable',
      detail: definition.binding.source,
    }
  const parsed = metricValue(value)
  if (!parsed && value.trim().toLowerCase() !== 'no data')
    throw new CliError(
      'Give a metric number with an optional unit, or no data.',
      EXIT.usage,
      'quote the value after --value.',
    )
  return {
    value: null,
    ...parsed,
    state: parsed ? 'value' : 'no data',
    channel: 'person',
    evidence: 'declared by the person',
  }
}

async function observe(
  definition: MetricDefinition,
  options: ReadingOptions,
  value?: string,
): Promise<Observation> {
  const { channel, source } = definition.binding
  const label = definition.plannedBaseline && baselineProvenance(definition.plannedBaseline)
  if (
    options.when === 'baseline' &&
    (label === 'none by construction' || label === 'not instrumented')
  )
    return { value: null, state: 'not run', channel, evidence: 'unavailable', detail: label }
  if (channel === 'person') return personReading(definition, value)
  const command = options.preview
    ? previewCommand(source, options.preview.site, options.preview.origin)
    : source
  if (command === null)
    return {
      value: null,
      state: 'not run',
      channel,
      evidence: 'unavailable',
      detail: 'the command does not use the site origin',
    }
  const result = await runCommand(command, {
    cwd: options.cwd,
    env: { ...options.env, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' },
    timeoutMs: 10 * 60 * 1000,
  })
  if (result.timedOut || result.exitCode !== 0)
    return {
      value: null,
      state: 'failed',
      channel,
      evidence: 'observed',
      detail: withFailureOutput(
        result.timedOut ? 'command timed out' : `command exited ${result.exitCode}`,
        result.output,
      ),
    }
  const parsed = metricValue(result.output.trimEnd().split('\n').at(-1) ?? '')
  return {
    value: null,
    ...parsed,
    state: parsed ? 'value' : 'no data',
    channel,
    evidence: 'observed',
  }
}

/** An initiative uses the production baseline already read by a slice for the same definition. */
function earlierSliceReadings(scope: MetricScope): RunEvent[] {
  if (scope.run.kind !== 'initiative') return []
  return listRuns(scope.store, { repo: scope.root })
    .filter(({ partOf }) => partOf?.run === scope.run.id)
    .flatMap(({ id }) => readRun(scope.store, id))
    .sort((a, b) => a.at.localeCompare(b.at))
}

function earlierSliceBaseline(
  definition: MetricDefinition,
  events: RunEvent[],
): MetricBaseline | null {
  const matching = definitionEvents(events).find(
    ({ definition: earlier }) =>
      earlier.metric === definition.metric && comparable(earlier, definition),
  )
  return matching
    ? latestBaseline(
        definition,
        events.filter(({ run }) => run === matching.run),
      )
    : null
}

function requireMetric(definitions: MetricDefinition[], requested: string): MetricDefinition {
  const metric = definitions.find((definition) => definition.metric === metricName(requested))
  if (!metric)
    throw new CliError(
      `No approved metric named ${requested}.`,
      EXIT.refused,
      'check the approved Measurement plan and Success section.',
    )
  return metric
}

export async function readMetrics(
  scope: MetricScope,
  options: ReadingOptions,
): Promise<MetricReport[]> {
  const fresh = plannedMetrics(scope).definitions
  const { store, root, run } = scope
  const history = readRun(store, run.id)
  const inherited = fresh.length ? earlierSliceReadings(scope) : []
  const chosen = options.declaration?.metric ?? options.redefine?.metric
  const selected = chosen ? [requireMetric(fresh, chosen)] : fresh
  if (options.declaration || options.redefine) requireHeard(history, root, options.env)
  const recorded = definitionEvents(history)
  const reports: MetricReport[] = []
  for (const candidate of selected) {
    const pinned = [...recorded]
      .reverse()
      .find(({ definition }) => definition.metric === candidate.metric)
    const earlier = definitionEvents(inherited).find(
      ({ definition }) => definition.metric === candidate.metric,
    )
    const definition = options.redefine
      ? candidate
      : (pinned?.definition ?? earlier?.definition ?? candidate)
    if (options.declaration && definition.binding.channel !== 'person')
      throw new CliError(
        `${definition.metric} is bound to ${definition.binding.channel}.`,
        EXIT.refused,
        'run its bound channel to read the metric.',
      )
    const old = readings(history)
      .reverse()
      .find(
        ({ report, at }) =>
          report.metric === definition.metric &&
          report.when === options.when &&
          (!pinned || at >= pinned.at),
      )
    if (
      old &&
      !options.declaration &&
      !options.redefine &&
      ((options.when === 'baseline' && !options.refresh) ||
        (definition.binding.channel === 'person' &&
          old.report.evidence === 'declared by the person'))
    ) {
      reports.push(old.report)
      continue
    }

    const changed = Boolean(
      options.redefine && pinned && !comparable(pinned.definition, definition),
    )
    const prior = latestBaseline(definition, history) ?? earlierSliceBaseline(definition, inherited)
    const before =
      changed || (pinned?.note && !prior)
        ? { value: null, provenance: 'unverified — definition changed' }
        : (prior ?? plannedBaseline(definition.plannedBaseline))
    // Validate a supplied value before any event is written. A bad declaration cannot pin a definition.
    if (options.declaration) personReading(definition, options.declaration.value)
    if (!pinned || options.redefine)
      appendEvent(store, run.id, root, {
        type: 'metric.defined',
        definition,
        ...(options.redefine ? { note: options.redefine.note } : {}),
      })
    const observation = await observe(definition, options, options.declaration?.value)
    const now = new Date()
    const baseline =
      options.when === 'baseline' ? baselineOf(observation, before, now.toISOString()) : before
    const report: MetricReport = {
      ...observation,
      metric: definition.metric,
      target: definition.target,
      when: options.when,
      baseline,
      change: options.when === 'baseline' ? null : relativeChange(observation, baseline),
      met:
        options.when === 'baseline' ? null : meetsTarget(observation, baseline, definition.target),
    }
    appendEvent(store, run.id, root, { type: 'metric.read', report }, now)
    reports.push(report)
  }
  return reports
}

const displayValue = (value: number | null, unit?: string) =>
  value === null ? 'unavailable' : `${value}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`

export function metricLines(reports: readonly MetricReport[]): string[] {
  return reports.map(
    ({
      metric,
      value,
      unit,
      state,
      evidence,
      channel,
      detail,
      baseline,
      change,
      target,
      met,
      when,
    }) => {
      const before = baseline
        ? `${displayValue(baseline.value, baseline.unit)} before (${baseline.provenance})`
        : 'baseline unavailable'
      const latest = `${state === 'value' ? displayValue(value, unit) : state} ${when === 'preview' ? 'on preview' : 'now'} (${evidence} · ${channel})`
      const comparison =
        change === null ? '' : `, ${change < 0 ? '' : '+'}${Number(change.toPrecision(4))}%`
      const outcome = target
        ? `: target ${target}, ${met === null ? 'unverified' : met ? 'met' : 'not met'}`
        : ''
      return `${metric}: ${when === 'baseline' ? before : `${before}, ${latest}${comparison}${outcome}`}${detail ? `\n  ${detail.replaceAll('\n', '\n  ')}` : ''}`
    },
  )
}
