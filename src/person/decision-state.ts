// Compare the evidence a decision actually sees, independent of read times and call IDs (#336).
import { createHash } from 'node:crypto'
import type { Checkpoint, ImpactRow } from '../learn/impact.js'
import type { RolloutState } from '../rollout/state.js'
import type { CriterionResult, RunEvent } from '../state/events.js'

export type Observation = { name: string; value: string }[]
const result = (value: boolean | null) =>
  value === null ? 'unverified' : value ? 'met' : 'not met'

/** What a person sees when they decide about a rollout. */
export function rolloutObservation(state: RolloutState): Observation {
  return [
    {
      name: 'exposure',
      value: state.exposure.percent === null ? 'unavailable' : `${state.exposure.percent}%`,
    },
    { name: 'exposure evidence', value: `${state.exposure.evidence} (${state.exposure.channel})` },
    { name: 'rollout step', value: state.step === null ? 'none' : String(state.step) },
    { name: 'next rollout action', value: state.due },
    { name: 'prepared exposure', value: state.pending ? `${state.pending.percent}%` : 'none' },
    ...state.criteria.map(({ kind, text, met, value, evidence, note }) => ({
      name: `${kind} ${text}`,
      value: [result(met), value, evidence, note].filter(Boolean).join(' · '),
    })),
  ]
}

/** What they see when they decide whether a change helped. */
export function learnObservation(
  impact: readonly ImpactRow[],
  success: readonly CriterionResult[],
): Observation {
  return [
    ...impact.map(
      ({ metric, kind, value, unit, state, target, met, evidence, channel, baseline, change }) => ({
        name: `metric ${metric}`,
        value: [
          value === null ? state : `${value}${unit ?? ''}`,
          kind,
          result(met),
          target,
          evidence,
          channel,
          baseline &&
            `baseline ${baseline.value ?? 'unavailable'}${baseline.unit ?? ''} (${baseline.provenance})`,
          change !== null && `change ${change}%`,
        ]
          .filter(Boolean)
          .join(' · '),
      }),
    ),
    ...success.map(({ text, status, evidence }) => ({
      name: `check ${text}`,
      value: `${status} · ${evidence.replace(/\bin \d+(?:\.\d+)?s\b/g, '')}`,
    })),
  ]
}

/** What a person sees when they decide on one day of measuring, with its dates. */
export const checkpointObservation = (checkpoint: Checkpoint): Observation => [
  {
    name: 'checkpoint window',
    value: `D+${checkpoint.day} (${checkpoint.window.start} to ${checkpoint.window.end})`,
  },
  ...learnObservation(checkpoint.impact, checkpoint.success),
]

/**
 * What identifies what they saw. The order of the rows does not count, and neither does when they
 * were read.
 */
export function decisionFingerprint(evidence: Observation): string {
  const rows = [...evidence].sort(
    (a, b) => a.name.localeCompare(b.name) || a.value.localeCompare(b.value),
  )
  return createHash('sha256')
    .update(JSON.stringify(rows.map(({ name, value }) => [name, value])))
    .digest('hex')
}

/**
 * A change as the table shows it. What is recorded keeps every decimal, because rounding it there
 * would make each decision that is waiting look as if its evidence had changed.
 */
const readable = (value: string) =>
  value.replace(
    /(?<=\bchange )-?\d[\d.e+-]*(?=%)/g,
    (number) => `${Number(Number(number).toPrecision(4))}`,
  )

/** The first thing that is different between two of them, in words, or undefined. */
export function observationChange(before: Observation, after: Observation): string | undefined {
  if (decisionFingerprint(before) === decisionFingerprint(after)) return undefined
  const old = new Map(before.map((row) => [row.name, row.value]))
  const row = after.find(({ name, value }) => old.get(name) !== value)
  if (row) {
    const before = old.get(row.name) ?? 'no recorded value'
    const [now, then] = [readable(row.value), readable(before)]
    return now === then
      ? `${row.name} read ${row.value} instead of ${before}`
      : `${row.name} read ${now} instead of ${then}`
  }
  const removed = before.find(({ name }) => !after.some((row) => row.name === name))
  return removed ? `${removed.name} is no longer shown` : 'the recorded evidence changed'
}

/** What an event showed to the person, or undefined when it showed nothing to decide. */
export function observedDecisionState(event: RunEvent): Observation | undefined {
  if (event.type === 'build.settings-requested')
    return [{ name: 'uncommitted settings', value: event.hash }]
  if (event.type === 'plan.checked' && event.approvalHash)
    return [{ name: 'approval document', value: event.approvalHash }]
  if (event.type === 'plan.publication-shown')
    return [{ name: 'the text to publish', value: event.digest }]
  if (event.type === 'rollout.updated' && !event.heard) return rolloutObservation(event.rollout)
  if (event.type === 'learn.checkpoint' && !event.checkpoint.decision)
    return checkpointObservation(event.checkpoint)
  if (event.type === 'learn.checked') return event.observation
  return undefined
}
