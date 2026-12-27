// The evidence that a decision already has, as numbered facts (#528). The reader of a case gets only
// this, so what is not recorded cannot be part of it, and what is missing has to be said here.
import { evidenceItems, parseProblem } from '../frame/problem.js'
import { DAY_MS } from '../learn/checkpoints.js'
import type { Checkpoint, ImpactRow } from '../learn/impact.js'
import { impactRows } from '../learn/impact.js'
import { amountText } from '../metrics/value.js'
import { MEASUREMENT, notApplicable, readPrdFields } from '../plan/prd-fields.js'
import { parseSpec, SUCCESS } from '../plan/spec.js'
import type { RunEvent } from '../state/events.js'
import { type Evidence, MISSING } from '../state/opposing-case.js'
import type { RunState } from '../state/run-state.js'

const PLANNED = 'planned'
/** What a plan said that a decision can be judged by. The rest is about how to build it. */
const PLAN_SECTIONS = ['Problem', 'Hypothesis', 'Goal', 'Acceptance', SUCCESS, 'Risks']
const SOURCE = /\s*\bsource:\s*(\S.*)$/i
/** A long section would take the place of everything else, and this is read in half a minute. */
const LONGEST = 500
const LONGEST_LABEL = 80

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()
const cut = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text
const fact = (text: string, label: string): Evidence => ({
  text: cut(oneLine(text), LONGEST),
  label: cut(oneLine(label), LONGEST_LABEL),
})
/** The items of a section, or all of it as one when it is written as a paragraph. */
const parts = (section: string) => {
  const items = evidenceItems(section)
  return items.length ? items : [section]
}
const nothing = (text: string) => /^none\b|^n\/a\b/i.test(text.trim())

/** The facts of a framed problem, with what is not known as one of them. */
export function frameEvidence(text: string): Evidence[] {
  const { sections } = parseProblem(text)
  const section = (name: string) => sections.get(name)?.trim() ?? ''
  const whole = (name: string) =>
    section(name) ? [fact(`${name}: ${section(name)}`, 'the frame')] : []
  return [
    ...whole('Problem'),
    ...whole('Owner'),
    ...evidenceItems(section('Evidence')).map((item) =>
      fact(item.replace(SOURCE, ''), SOURCE.exec(item)?.[1]?.replace(/\.$/, '') ?? 'the frame'),
    ),
    ...parts(section('Unknowns'))
      .filter((item) => item && !nothing(item))
      .map((item) => fact(`Not known: ${item}`, MISSING)),
    ...whole('Success measure'),
  ]
}

const goal = (target: string) => (target && target !== '—' ? ` Its target is ${target}.` : '')

function reading(row: ImpactRow, when: string): Evidence {
  const { metric, kind, state, value, unit, target, met, baseline, change, evidence } = row
  if (state !== 'value')
    return fact(`${metric} (${kind}) has no reading${when}.${goal(target)}`, MISSING)
  return fact(
    [
      `${metric} (${kind}) was ${amountText({ value, unit })}${when}.`,
      baseline && baseline.value !== null
        ? ` It was ${amountText(baseline)} before (${baseline.provenance}).`
        : ` Nothing says what it was before${baseline ? ` (${baseline.provenance})` : ''}.`,
      change === null ? '' : ` That is a change of ${Number(change.toPrecision(4))}%.`,
      goal(target),
      met === null ? '' : met ? ' It met it.' : ' It did not meet it.',
    ].join(''),
    evidence,
  )
}

function check({ text, status, evidence }: Checkpoint['success'][number]): Evidence {
  if (status === 'passed' || status === 'failed')
    return fact(`${text}: ${status}. ${evidence}`, 'observed')
  return fact(`${text}: nobody has the answer. ${evidence}`, MISSING)
}

/** The checks that wl learn recorded without a checkpoint, which keeps them as one line of text. */
const recordedCheck = (name: string, value: string): Evidence =>
  fact(`${name}: ${value}`, /^(?:passed|failed)\b/.test(value) ? 'observed' : MISSING)

/**
 * What wl learn recorded after the release, next to what the plan promised. Null when nothing was read
 * for this decision, because a case made only from the plan would argue against a guess.
 */
export function learnEvidence(
  run: RunState,
  events: readonly RunEvent[],
  text: string,
  history: readonly Checkpoint[] = [],
  /** The days that the plan gives to look at it. */
  days: readonly number[] = [],
): Evidence[] | null {
  const { sections } = parseSpec(text)
  const { metrics: planned } = readPrdFields(sections)
  const looked = events.flatMap((event) =>
    event.type === 'learn.checked' ? [event.observation] : [],
  )
  if (!history.length && !looked.length) return null
  const rows = history.length
    ? history.flatMap(({ day, window, impact }) =>
        impact.map((row) => ({
          row,
          when: ` at D+${day}, from ${window.start.slice(0, 10)} to ${window.end.slice(0, 10)}`,
        })),
      )
    : impactRows(
        [...(run.metrics ?? []), ...(run.toolMetrics ?? [])].filter(
          ({ when }) => when === 'current',
        ),
        planned,
      ).map((row) => ({ row, when: ' after the release' }))
  const read = new Set(rows.map(({ row }) => row.metric))
  const checks = history.length
    ? (history.at(-1)?.success ?? []).map(check)
    : (looked.at(-1) ?? []).flatMap(({ name, value }) =>
        name.startsWith('check ') ? [recordedCheck(name.slice('check '.length), value)] : [],
      )
  const errors = events.flatMap((event) => (event.type === 'errors.read' ? [event.reading] : []))
  const seen = errors.at(-1)
  // The reading that is being decided is still the next one of the plan, so the date comes after it.
  const latest = history.at(-1)
  const later = latest && days.find((day) => day > latest.day)
  const due = latest && later && new Date(Date.parse(latest.due) + (later - latest.day) * DAY_MS)
  return [
    ...PLAN_SECTIONS.flatMap((name) => {
      const section = sections.get(name)?.trim() ?? ''
      return section && !notApplicable(section)
        ? parts(section).map((item) =>
            fact(
              `${name}: ${item.replace(/^\[[ x]\]\s*/i, '')}`,
              // Nobody planned it here: it was written once the change was out.
              run.outside ? 'written after the change' : PLANNED,
            ),
          )
        : []
    }),
    ...rows.map(({ row, when }) => reading(row, when)),
    ...planned
      .filter(({ metric }) => !read.has(metric))
      .map(({ metric, kind, target }) =>
        fact(
          `${metric} (${kind}) is in the ${MEASUREMENT.toLowerCase()}, and nobody read it.${goal(target)}`,
          MISSING,
        ),
      ),
    ...checks,
    ...(run.confirmations ?? []).map(({ criterion, note }) =>
      fact(
        `The person looked at this: ${criterion.replace(/^[-*]\s*(?:\[[ x]\]\s*)?/i, '')} They saw: ${note}`,
        'declared by the person',
      ),
    ),
    ...(seen?.errors ?? []).map(({ title, count }) =>
      fact(
        `A new error since the release, seen ${count} times: ${title}`,
        seen?.evidence ?? 'observed',
      ),
    ),
    ...(due
      ? [fact(`The next reading is at D+${later}, on ${due.toISOString().slice(0, 10)}.`, PLANNED)]
      : []),
  ]
}
