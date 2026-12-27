// Whether each change did what it was for, from the numbers that were recorded. What is not known has
// its reason next to it, because an empty place would look like a zero (#600).
import { checkpointStanding } from '../learn/checkpoints.js'
import type { ImpactRow } from '../learn/impact.js'
import { targetLine, uncompared } from '../metrics/value.js'
import type { Measurement } from '../plan/prd-fields.js'
import type { RunState } from '../state/run-state.js'
import type { ViewResult } from './report.js'

type Metric = ViewResult['metrics'][number]

/** The target as a line to draw, or null when it is not a number. */
export function lineOf(target: string, baseline: ImpactRow['baseline']): Metric['line'] {
  const line = targetLine(target, baseline)
  return line && line.value !== null ? { limit: line.limit, value: line.value } : null
}

function noteOf(row: ImpactRow): string | null {
  if (row.state === 'no data yet') return 'Its source has no data yet.'
  if (row.state === 'unavailable') return 'Its value could not be read.'
  if (row.baseline?.value == null) return 'It has no number from before the change.'
  return uncompared(row)
}

const measured = (row: ImpactRow): Metric => {
  const note = noteOf(row)
  return {
    metric: row.metric,
    kind: row.kind,
    before: row.baseline?.value ?? null,
    after: row.value,
    ...(row.unit ? { unit: row.unit } : {}),
    target: row.target,
    line: lineOf(row.target, row.baseline),
    met: row.met,
    evidence: row.evidence,
    ...(note ? { note } : {}),
  }
}

/** A number that the plan names and nobody read after the release. */
const awaited = ({ metric, kind, target }: Measurement, run: RunState): Metric => {
  const known = [...(run.metrics ?? []), ...(run.toolMetrics ?? [])]
    .filter((report) => report.metric === metric)
    .at(-1)
  const before =
    known?.when === 'baseline' && known.value !== null
      ? { value: known.value, unit: known.unit }
      : known?.baseline
  const unit = before?.unit
  return {
    metric,
    kind,
    before: before?.value ?? null,
    after: null,
    ...(unit ? { unit } : {}),
    target,
    line: lineOf(target, before ? { ...before, provenance: '' } : null),
    met: null,
    note:
      before?.value == null
        ? 'It has no number from before the change, and none after it yet.'
        : 'It was not read after the change yet.',
  }
}

/** Every number has to agree. One guardrail that broke is enough for a change not to have helped. */
function helped(metrics: readonly Metric[]): ViewResult['helped'] {
  if (metrics.some(({ met }) => met === false)) return 'no'
  const goals = metrics.filter(({ kind }) => kind === 'adoption')
  return goals.length && goals.every(({ met }) => met) ? 'yes' : 'not known yet'
}

/** What a change was for and what it moved, or null while there is nothing to measure. */
export function resultOf(
  run: RunState,
  { project, title, plan }: { project: string; title: string; plan: readonly Measurement[] },
): ViewResult | null {
  if (run.phase === 'dropped' || run.phase === 'closed') return null
  const read = run.checkpoints?.history.at(-1)
  const rows = run.impact ?? read?.impact ?? []
  const released = Boolean(run.merge || run.outside || run.checkpoints || run.learned)
  if (!rows.length && !(plan.length && released)) return null
  const metrics = [
    ...rows.map(measured),
    ...plan
      .filter(({ metric }) => !rows.some((row) => row.metric === metric))
      .map((item) => awaited(item, run)),
  ]
  const next = run.learned ? null : checkpointStanding(run.checkpoints)
  return {
    run: run.id,
    project,
    slug: run.slug,
    title,
    helped: helped(metrics),
    ...(read ? { day: read.day } : {}),
    ...(next ? { next } : {}),
    ...(run.learned ? { decision: run.learned.decision } : {}),
    metrics,
  }
}
