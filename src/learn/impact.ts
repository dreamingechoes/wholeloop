// Retain the number, its evidence and its comparison. Format the same table wherever it follows.
import type { checkpoint, checkpoints, impactRow } from '../contracts/checkpoints.js'
import type { Value } from '../contracts/schema.js'
import { amountText, uncompared } from '../metrics/value.js'
import { type Measurement, table } from '../plan/prd-fields.js'
import type { MetricReport } from '../state/events.js'

export type Checkpoint = Value<typeof checkpoint>
export type Checkpoints = Value<typeof checkpoints>
export type ImpactRow = Value<typeof impactRow>
export type CheckpointDecision = NonNullable<Checkpoint['decision']>
export const CHECKPOINT_NOTES = 'Outcome checkpoints'

export function impactRows(reports: MetricReport[], measurements: Measurement[]): ImpactRow[] {
  const planned = new Map(measurements.map(({ metric, kind }) => [metric, kind]))
  const rows = reports.map(
    (report): ImpactRow => ({
      metric: report.metric,
      kind: planned.get(report.metric) ?? 'adoption',
      value: report.value,
      state:
        report.value !== null
          ? 'value'
          : report.state === 'no data'
            ? 'no data yet'
            : 'unavailable',
      ...(report.unit ? { unit: report.unit } : {}),
      baseline: report.baseline,
      target: report.target,
      met: report.met,
      change: report.change,
      evidence: report.evidence,
      channel: report.channel,
    }),
  )
  const priority = ({ kind, met }: ImpactRow) => (kind === 'guardrail' && met === false ? 0 : 1)
  return rows.sort((a, b) => priority(a) - priority(b))
}

export function impactTable(rows: ImpactRow[]): string {
  return table(
    ['Metric', 'Kind', 'Baseline', 'Value', 'Change', 'Target', 'Met', 'Evidence'],
    rows.map(
      ({ metric, kind, baseline, value, unit, state, change, target, met, evidence, channel }) => [
        metric,
        kind,
        baseline
          ? `${baseline.value === null ? 'no baseline' : amountText(baseline)} (${baseline.provenance})`
          : 'no baseline',
        state === 'value' ? amountText({ value, unit }) : state,
        change === null ? '—' : `${Number(change.toPrecision(4))}%`,
        target || '—',
        met === null ? '—' : met ? 'yes' : 'no',
        `${evidence} · ${channel === 'client-tool' ? 'client tool' : channel}`,
      ],
    ),
  )
}

/** The metrics with a reading and nothing before it, so nobody takes a decision for a comparison. */
export const notCompared = (rows: readonly ImpactRow[]) =>
  rows
    .filter(({ state, baseline }) => state === 'value' && baseline?.value == null)
    .map(({ metric }) => metric)

export const notComparedLines = (rows: readonly ImpactRow[]) => {
  const names = notCompared(rows)
  return names.length
    ? [
        `Not compared with anything before the change, because there is no baseline: ${names.join(', ')}.`,
      ]
    : []
}

export function checkpointLines(checkpoint: Checkpoint): string[] {
  return [
    `D+${checkpoint.day} · due ${checkpoint.due.slice(0, 10)}`,
    impactTable(checkpoint.impact),
    ...checkpoint.impact.flatMap((row) => {
      const reason = uncompared(row)
      return reason ? [`${row.metric}: ${reason}`] : []
    }),
    ...(checkpoint.decision ? notComparedLines(checkpoint.impact) : []),
    ...(checkpoint.decision
      ? [`Recorded: ${checkpoint.decision}.${checkpoint.note ? ` Reason: ${checkpoint.note}` : ''}`]
      : []),
  ]
}

export function checkpointNotes(history: Checkpoint[]): string[] {
  return history.flatMap((checkpoint) => [
    `### D+${checkpoint.day} · ${checkpoint.due.slice(0, 10)}`,
    '',
    ...checkpointLines(checkpoint).slice(1),
    '',
  ])
}
