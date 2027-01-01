// Pin how a number is read before running a channel. Retries reuse that definition and its baseline.

import type { ClientToolBinding } from '../integrations/bindings.js'
import { readTool, TOOL_UNAVAILABLE, toolKey } from '../integrations/read-tool.js'
import { commandValue, filledArguments } from '../integrations/tool-value.js'
import { previewCommand } from '../learn/success.js'
import { requireReply } from '../person/heard.js'
import type { Asked } from '../person/place.js'
import { ownerOf } from '../plan/initiative.js'
import { baselineProvenance, baselineValue } from '../plan/prd-fields.js'
import { CliError, EXIT } from '../shared/errors.js'
import { withFailureOutput } from '../shared/evidence.js'
import { runCommand } from '../shared/process.js'
import type {
  LegacyMetricReport,
  MetricBaseline,
  MetricDefinition,
  MetricReport,
  MetricWhen,
  RunEvent,
  ToolMetricReport,
} from '../state/events.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, readRun } from '../state/store.js'
import { type MetricScope, metricName, plannedMetrics } from './plan.js'
import { unsetLine } from './unset.js'
import { amountText, meetsTarget, metricValue, relativeChange, uncompared } from './value.js'

type ObservationFields = 'value' | 'unit' | 'state' | 'channel' | 'evidence' | 'detail'
type Observation =
  | Pick<LegacyMetricReport, ObservationFields>
  | Pick<ToolMetricReport, ObservationFields | 'call'>
export interface ReadingOptions {
  when: MetricWhen
  cwd: string
  io: Asked
  refresh?: boolean
  period?: string
  personPeriod?: string
  window?: { start: string; end: string }
  /** The window is before the change, so a source that reads only the present says nothing. */
  past?: boolean
  preview?: { site: string; origin: string; toolOrigin?: string }
  declaration?: { metric: string; value: string }
  redefine?: { metric: string; note: string }
}

const definitionEvents = (events: RunEvent[]) =>
  events.filter((event) => event.type === 'metric.defined' || event.type === 'metric.tool-defined')
const readings = (events: RunEvent[]) =>
  events.filter((event) => event.type === 'metric.read' || event.type === 'metric.tool-read')

function comparable(a: MetricDefinition, b: MetricDefinition): boolean {
  return (
    a.binding.point === b.binding.point &&
    a.binding.channel === b.binding.channel &&
    a.binding.source === b.binding.source &&
    (a.binding.channel !== 'command' ||
      (b.binding.channel === 'command' && a.binding.value === b.binding.value)) &&
    (a.binding.channel !== 'client-tool' ||
      (b.binding.channel === 'client-tool' &&
        a.binding.tool.args === b.binding.tool.args &&
        a.binding.tool.value === b.binding.tool.value)) &&
    a.window === b.window &&
    a.closingRule === b.closingRule
  )
}

function plannedBaseline(planned: string | null): MetricBaseline | null {
  if (!planned) return null
  const label = baselineProvenance(planned)
  const measurement = baselineValue(planned)
  return {
    value: null,
    ...measurement,
    provenance: label === 'declared' ? `declared by the person · ${planned}` : planned,
  }
}

function latestBaseline(definition: MetricDefinition, events: RunEvent[]): MetricBaseline | null {
  let latest: MetricBaseline | null = null
  let current: MetricDefinition | undefined
  for (const event of events) {
    if (
      (event.type === 'metric.defined' || event.type === 'metric.tool-defined') &&
      event.definition.metric === definition.metric
    ) {
      if (current && !comparable(current, event.definition)) latest = null
      current = event.definition
    }
    if (
      (event.type === 'metric.read' || event.type === 'metric.tool-read') &&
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
        : `measured ${at.slice(0, 10)} · ${displayChannel(channel)}`
      : state === 'waiting' && previous
        ? previous.provenance
        : `${state} · ${displayChannel(channel)}`
  return { value, ...(unit ? { unit } : {}), provenance }
}

function personReading(
  definition: MetricDefinition,
  value: string | undefined,
  detail = definition.binding.source,
): Observation {
  if (value === undefined)
    return {
      value: null,
      state: 'waiting',
      channel: 'person',
      evidence: 'unavailable',
      detail,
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

/** Whether the binding itself says the period that it reads, so a past one can be asked for. */
const readsPeriods = ({ binding }: MetricDefinition) =>
  binding.channel === 'client-tool'
    ? binding.tool.args.includes('{window-start}')
    : binding.source.includes('WHOLELOOP_CHECKPOINT_FROM')

/** Reads one number through its channel, and leaves to the caller what it is recorded for. */
export async function observe(
  definition: MetricDefinition,
  options: ReadingOptions,
  scope: Pick<MetricScope, 'root' | 'store'> & { run: { id: string } },
  history: RunEvent[],
  key: string,
  previousRead?: string,
): Promise<Observation> {
  const { channel, source } = definition.binding
  const label = definition.plannedBaseline && baselineProvenance(definition.plannedBaseline)
  if (
    options.when === 'baseline' &&
    (label === 'none by construction' || label === 'not instrumented')
  )
    return { value: null, state: 'not run', channel, evidence: 'unavailable', detail: label }
  const value = options.declaration?.value
  if (options.past && value !== undefined) return personReading(definition, value)
  if (options.past && channel !== 'person' && !readsPeriods(definition))
    return {
      value: null,
      ...{ state: 'not run', channel, evidence: 'unavailable' },
      detail:
        'its source names no period, so it can only read the present. Ask the person for the value before the change',
    }
  if (channel === 'person') return personReading(definition, value)
  if (channel === 'client-tool') {
    const binding = toolForReading(definition, definition.binding, options)
    if (!binding)
      return {
        value: null,
        channel,
        state: 'not run',
        evidence: 'unavailable',
        detail: 'the tool arguments do not use the site origin',
      }
    const observation = readTool(
      scope,
      binding,
      key,
      options.io.env,
      history,
      options.refresh && previousRead ? Date.parse(previousRead) : 0,
    )
    if (!observation) return personReading(definition, value, TOOL_UNAVAILABLE)
    if (value !== undefined)
      throw new CliError(
        `${definition.metric} is bound to the client tool.`,
        EXIT.refused,
        'use its recorded result.',
      )
    return {
      value: null,
      ...observation.value,
      channel,
      state: observation.value ? 'value' : 'no data',
      evidence: 'observed',
      call: observation.call,
    }
  }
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
  const env = {
    ...options.io.env,
    ...(options.window
      ? {
          WHOLELOOP_CHECKPOINT_FROM: options.window.start,
          WHOLELOOP_CHECKPOINT_TO: options.window.end,
          WHOLELOOP_METRIC_WINDOW: definition.window ?? '',
          WHOLELOOP_METRIC_CLOSING_RULE: definition.closingRule ?? '',
        }
      : {}),
    CI: '1',
    NO_COLOR: '1',
    FORCE_COLOR: '0',
  }
  const result = await runCommand(command, {
    cwd: options.cwd,
    captureStdout: definition.binding.value !== undefined,
    env,
    timeoutMs: 10 * 60 * 1000,
  })
  if (result.timedOut || result.exitCode !== 0)
    return {
      value: null,
      state: 'failed',
      channel,
      evidence: 'observed',
      detail:
        withFailureOutput(
          result.timedOut ? 'command timed out' : `command exited ${result.exitCode}`,
          result.output,
        ) + unsetLine(command, env),
    }
  const parsed = commandValue(result.stdout ?? result.output, definition.binding.value)
  return {
    value: null,
    ...parsed,
    state: parsed ? 'value' : 'no data',
    channel,
    evidence: 'observed',
  }
}

function toolForReading(
  definition: MetricDefinition,
  binding: ClientToolBinding,
  options: ReadingOptions,
): ClientToolBinding | null {
  const args = options.preview
    ? previewCommand(
        binding.tool.args,
        options.preview.site,
        options.preview.toolOrigin ?? options.preview.origin,
      )
    : binding.tool.args
  if (args === null) return null
  const window = options.window
  if (!window) return { ...binding, tool: { ...binding.tool, args } }
  const expanded = filledArguments(args, {
    '{window-start}': window.start,
    '{window-end}': window.end,
    '{window}': definition.window ?? '',
    '{closing-rule}': definition.closingRule ?? '',
  })
  return { ...binding, tool: { ...binding.tool, args: expanded } }
}

/** An initiative or a scope uses the production baseline that a slice of its own already read. */
function earlierSliceReadings(scope: MetricScope): RunEvent[] {
  if (scope.run.kind !== 'initiative') return []
  const runs = listRuns(scope.store, { repo: scope.root })
  return runs
    .filter((run) => ownerOf(run, runs)?.id === scope.run.id)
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

/** A metric keeps the definition of its first reading, here or in a slice that read it before. */
function keptDefinition(
  candidate: MetricDefinition,
  recorded: ReturnType<typeof definitionEvents>,
  inherited: RunEvent[],
) {
  const same = ({ definition }: { definition: MetricDefinition }) =>
    definition.metric === candidate.metric
  const pinned = [...recorded].reverse().find(same)
  const earlier = definitionEvents(inherited).find(same)
  return { pinned, definition: pinned?.definition ?? earlier?.definition ?? candidate }
}

/**
 * The pin keeps readings comparable. The written baseline is plan text, so a plan approved again
 * after the first read must supply it rather than the pinned copy.
 */
function baselineBefore(
  candidate: MetricDefinition,
  prior: MetricBaseline | null,
  changed: boolean,
  redefined: boolean,
): MetricBaseline | null {
  if (changed || (redefined && prior?.value == null))
    return { value: null, provenance: 'unverified — definition changed' }
  return prior?.value != null ? prior : (plannedBaseline(candidate.plannedBaseline) ?? prior)
}

/** What is known about each metric now. It reads the record and runs no channel. */
export function knownMetrics(scope: MetricScope) {
  const { definitions } = plannedMetrics(scope)
  const history = readRun(scope.store, scope.run.id)
  const inherited = definitions.length ? earlierSliceReadings(scope) : []
  return definitions.map((candidate) => {
    const { pinned, definition } = keptDefinition(candidate, definitionEvents(history), inherited)
    const prior = latestBaseline(definition, history) ?? earlierSliceBaseline(definition, inherited)
    const reading = readings(history)
      .reverse()
      .find(
        ({ report }) =>
          report.metric === candidate.metric && report.when === 'current' && report.value !== null,
      )
    return {
      metric: candidate.metric,
      binding: definition.binding,
      baseline: baselineBefore(candidate, prior, false, Boolean(pinned?.note)),
      reading: reading ? { ...reading.report, at: reading.at } : null,
    }
  })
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

/**
 * Read the numbers of a change and record each one. How a number is read stays as it was the first
 * time, or it could not be compared. One that fails is recorded without a value.
 */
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
  const reply =
    options.declaration || options.redefine
      ? requireReply(history, root, options.io).reply
      : undefined
  const recorded = definitionEvents(history)
  const reports: MetricReport[] = []
  for (const candidate of selected) {
    const { pinned, definition: kept } = keptDefinition(candidate, recorded, inherited)
    const definition = options.redefine ? candidate : kept
    if (options.declaration && definition.binding.channel === 'command' && !options.past)
      throw new CliError(
        `${definition.metric} is bound to ${definition.binding.channel}.`,
        EXIT.refused,
        'run its bound channel to read the metric.',
      )
    const key =
      definition.binding.channel === 'client-tool'
        ? toolKey(
            definition.binding,
            JSON.stringify([
              options.when,
              options.preview?.toolOrigin ?? options.preview?.origin,
              options.period ?? '',
              options.redefine?.note ?? pinned?.note ?? '',
            ]),
          )
        : ''
    const readingPeriod =
      definition.binding.channel === 'person'
        ? (options.personPeriod ?? options.period)
        : options.period
    const old = readings(history)
      .reverse()
      .find(
        ({ report, at, ...event }) =>
          (event.type !== 'metric.tool-read' || event.key === key) &&
          (readingPeriod === undefined || event.period === readingPeriod) &&
          report.metric === definition.metric &&
          report.when === options.when &&
          (!pinned || at >= pinned.at),
      )
    const changed = Boolean(
      options.redefine && pinned && !comparable(pinned.definition, definition),
    )
    const prior = latestBaseline(definition, history) ?? earlierSliceBaseline(definition, inherited)
    const before = baselineBefore(candidate, prior, changed, Boolean(pinned?.note))
    if (
      old &&
      !options.declaration &&
      !options.redefine &&
      ((options.when === 'baseline' && !options.refresh) ||
        (old.type === 'metric.tool-read' && !options.refresh) ||
        (old.report.channel === 'person' && old.report.evidence === 'declared by the person'))
    ) {
      // Older records may predate extraction of the written plan baseline.
      const baseline = old.report.baseline?.value == null && !changed ? before : old.report.baseline
      reports.push({
        ...old.report,
        baseline,
        change: options.when === 'baseline' ? null : relativeChange(old.report, baseline),
        met:
          options.when === 'baseline' ? null : meetsTarget(old.report, baseline, definition.target),
      })
      continue
    }

    // Validate a supplied value before any event is written. A bad declaration cannot pin a definition.
    if (options.declaration) personReading(definition, options.declaration.value)
    const note = options.redefine ? { note: options.redefine.note } : {}
    const { binding } = definition
    if ((!pinned || options.redefine) && binding.channel !== 'client-tool')
      appendEvent(store, run.id, root, {
        type: 'metric.defined',
        definition: { ...definition, binding },
        ...note,
      })
    const observation = await observe(definition, options, scope, history, key, old?.at)
    // The pending tool request can span turns. Pin its definition when a reading can be recorded.
    if ((!pinned || options.redefine) && binding.channel === 'client-tool')
      appendEvent(store, run.id, root, {
        type: 'metric.tool-defined',
        definition: { ...definition, binding },
        ...note,
      })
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
    const period = readingPeriod ? { period: readingPeriod } : {}
    if (report.channel === 'client-tool')
      appendEvent(store, run.id, root, { type: 'metric.tool-read', report, key, ...period }, now)
    else
      appendEvent(
        store,
        run.id,
        root,
        {
          type: 'metric.read',
          report,
          ...period,
          ...(options.declaration && reply ? { replyAt: reply.at } : {}),
        },
        now,
      )
    reports.push(report)
  }
  return reports
}

/**
 * The numbers as fields of an answer. Those of a tool have a field of their own, so that whoever
 * reads the published ones is not surprised.
 */
export function metricOutput(reports: readonly MetricReport[]) {
  const metrics = reports.filter(
    (report): report is LegacyMetricReport => report.channel !== 'client-tool',
  )
  const toolMetrics = reports.filter(
    (report): report is ToolMetricReport => report.channel === 'client-tool',
  )
  return {
    ...(metrics.length ? { metrics } : {}),
    ...(toolMetrics.length ? { toolMetrics } : {}),
  }
}

const displayChannel = (channel: MetricReport['channel']) =>
  channel === 'client-tool' ? 'client tool' : channel

/** Each number as a line, with what it was before and whether it reaches its target. */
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
      const reason = when === 'baseline' ? null : uncompared({ value, unit, baseline, target, met })
      const before = baseline
        ? baseline.value === null
          ? `no baseline (${baseline.provenance})`
          : `${amountText(baseline)} before (${baseline.provenance})`
        : 'no baseline'
      const latest = `${state === 'value' ? amountText({ value, unit }) : state} ${when === 'preview' ? 'on preview' : 'now'} (${evidence} · ${displayChannel(channel)})`
      const comparison =
        change === null ? '' : `, ${change < 0 ? '' : '+'}${Number(change.toPrecision(4))}%`
      const outcome = target
        ? `: target ${target}, ${met === null ? 'unverified' : met ? 'met' : 'not met'}`
        : ''
      return `${metric}: ${when === 'baseline' ? before : `${before}, ${latest}${comparison}${outcome}`}${detail ? `\n  ${detail.replaceAll('\n', '\n  ')}` : ''}${reason ? `\n  ${reason}` : ''}`
    },
  )
}
