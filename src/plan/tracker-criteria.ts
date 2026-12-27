// The person authorized a tracker item, so its written criteria have to reach the spec word for word
// before a policy can approve it. One rule decides it for the plan check and for the approval.
import { markdownSection } from '../shared/markdown-headings.js'
import type { RunEvent } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { checkedByPerson, criterionLines, parseCriterion } from './criteria.js'
import { MEASUREMENT, type Measurement, readPrdFields, validName } from './prd-fields.js'
import type { Spec } from './spec.js'

const normalized = (line: string) =>
  line
    .replace(/\s+[—-]\s+checked by .+$/i, '')
    .replace(/`/g, '')
    .trim()
    .replace(/\s+/g, ' ')

/** What the person wrote as criteria. A task without that heading can have them as a checklist. */
export const writtenCriteria = (body: string) =>
  criterionLines(markdownSection(body, 'Acceptance criteria') ?? body)

/** The item's criteria as written, and the ones the spec does not keep. */
export function trackerCriteria(item: NonNullable<RunState['tracker']>, spec: Spec) {
  const written = writtenCriteria(item.body)
  const planned = criterionLines(spec.sections.get('Acceptance criteria') ?? '').map(normalized)
  return { written, changed: written.filter((line) => !planned.includes(normalized(line))) }
}

const measuresIn = (text: string | undefined) => readPrdFields(new Map([[MEASUREMENT, text ?? '']]))

/**
 * How the item says that the change will be measured. A row that only lacks a detail still counts,
 * because the check of the spec asks for it. A text without the table is a note of the person.
 */
const askedMeasures = (item: NonNullable<RunState['tracker']>) => {
  const { metrics, checkpoints } = measuresIn(markdownSection(item.body, MEASUREMENT) ?? undefined)
  const named = metrics.filter(({ metric }) => validName.test(metric))
  return named.length ? { metrics: named, checkpoints } : null
}

// People explain the source in its own cell, where the spec has only the name.
const sourceName = (text: string) => /\bmetric\.[a-z0-9-]+/.exec(text)?.[0] ?? normalized(text)

// The baseline is left out: a plan can read the one that the item did not know yet.
const sameMeasure = (a: Measurement, b: Measurement) =>
  sourceName(a.source) === sourceName(b.source) &&
  (['metric', 'kind', 'target', 'window', 'closingRule'] as const).every(
    (key) => normalized(a[key]) === normalized(b[key]),
  )

/**
 * What the item says about how it will be measured, and the spec does not keep. Without its table,
 * nothing reads the numbers later and the decision goes back to a person who had already written
 * how to take it.
 */
export function changedMeasures(item: NonNullable<RunState['tracker']>, spec: Spec): string[] {
  const asked = askedMeasures(item)
  if (!asked) return []
  const planned = measuresIn(spec.sections.get(MEASUREMENT))
  const days = asked.checkpoints?.length ? asked.checkpoints : null
  return [
    ...asked.metrics
      .filter((row) => !planned.metrics.some((other) => sameMeasure(row, other)))
      .map(({ metric, target }) => `${metric}: ${target}`),
    ...(days && days.join() !== planned.checkpoints?.join()
      ? [`Checkpoints: ${days.map((day) => `D+${day}`).join(', ')}`]
      : []),
  ]
}

/**
 * What the task asks for now and did not before, and the other way round (#665). A ticked box asks for the
 * same as before.
 */
export function changedRequest(
  before: Pick<NonNullable<RunState['tracker']>, 'body'>,
  now: Pick<NonNullable<RunState['tracker']>, 'body'>,
): { added: string[]; gone: string[] } {
  const linesOf = ({ body }: { body: string }) => {
    const { metrics, checkpoints } = measuresIn(markdownSection(body, MEASUREMENT) ?? undefined)
    return [
      ...writtenCriteria(body),
      ...metrics
        .filter(({ metric }) => validName.test(metric))
        .map(({ metric, target, window, kind, closingRule, source }) =>
          [metric, kind, target, window, sourceName(source), closingRule]
            .filter(Boolean)
            .join(', '),
        ),
      ...(checkpoints?.length
        ? [`Checkpoints: ${checkpoints.map((day) => `D+${day}`).join(', ')}`]
        : []),
    ].map((line) => line.trim().replace(/\s+/g, ' '))
  }
  const [old, latest] = [linesOf(before), linesOf(now)]
  return {
    added: latest.filter((line) => !old.includes(line)),
    gone: old.filter((line) => !latest.includes(line)),
  }
}

export const MEASURES_NEXT =
  'copy the Measurement plan section of the tracker item into the spec, with its table and its Checkpoints line. Only a baseline can change.'

/**
 * What to restore in the spec when it lost how its task says that it will be measured. Empty when
 * nothing was lost.
 */
export function changedMeasuresLines(changed: readonly string[]): string[] {
  if (!changed.length) return []
  return [
    'The tracker item says how the change will be measured, and the spec does not keep it:',
    ...changed.map((line) => `- ${line}`),
    `${MEASURES_NEXT.charAt(0).toUpperCase()}${MEASURES_NEXT.slice(1)}`,
  ]
}

export const UNASKED_NEXT =
  'prove it with a test, a command or the running app, or leave it out. If only the person can judge it, ask them and end the turn.'

const byPerson = (line: string) => {
  const parsed = parseCriterion(line)
  return parsed ? checkedByPerson(parsed) : false
}

/**
 * The checks that a spec leaves to the person and that neither the item nor an answer of theirs asked
 * for. With nobody there, one of them stops work that needed no person. An answer counts for the
 * checks that the plan had when it was given. After the release a person is expected, unless the item
 * already says which numbers decide.
 */
export function unaskedChecks(
  item: NonNullable<RunState['tracker']>,
  spec: Spec,
  events: readonly RunEvent[],
): string[] {
  const { written } = trackerCriteria(item, spec)
  const wanted = criterionLines(markdownSection(item.body, 'Success') ?? '')
  const asked = new Set([...written, ...wanted].filter(byPerson).map(normalized))
  let shown: readonly string[] = []
  let step: string | undefined
  for (const event of events) {
    if (event.type === 'plan.checked') shown = event.personChecks ?? []
    if (event.type === 'headless.stopped') step = event.stop.step
    if (event.type === 'headless.replied' && step === 'plan')
      for (const line of shown) asked.add(normalized(line))
  }
  const sections = ['Acceptance criteria', ...(askedMeasures(item) ? ['Success'] : [])]
  return sections
    .flatMap((name) => criterionLines(spec.sections.get(name) ?? ''))
    .filter((line) => byPerson(line) && !asked.has(normalized(line)))
}

/**
 * The criteria that the spec leaves to the person and the task did not. A policy could otherwise be
 * stopped by a question that nobody asked.
 */
export function unaskedCheckLines(lines: readonly string[]): string[] {
  if (!lines.length) return []
  return [
    'The spec leaves checks to the person that nobody asked for. A policy cannot approve them:',
    ...lines.map((line) => `- [ ] ${line}`),
    `${UNASKED_NEXT.charAt(0).toUpperCase()}${UNASKED_NEXT.slice(1)}`,
  ]
}

/** The criteria of the task that are not word for word in the spec. Empty when all are. */
export function changedCriteriaLines(changed: readonly string[]): string[] {
  if (!changed.length) return []
  return [
    'The tracker item has criteria that the spec does not keep word for word. Restore them before asking for the approval:',
    ...changed.map((line) => `- [ ] ${line}`),
    'Put an answer of the person in the Context, or in a criterion of its own next to the original.',
  ]
}
