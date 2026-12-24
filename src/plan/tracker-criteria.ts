// The person authorized a tracker item, so its written criteria have to reach the spec word for word
// before a policy can approve it. One rule decides it for the plan check and for the approval.
import { markdownSection } from '../shared/markdown-headings.js'
import type { RunEvent } from '../state/events.js'
import type { RunState } from '../state/project.js'
import { checkedByPerson, criterionLines, parseCriterion } from './criteria.js'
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

export const UNASKED_NEXT =
  'prove it with a test, a command or the running app, or leave it out. If only the person can judge it, ask them and end the turn.'

const byPerson = (line: string) => {
  const parsed = parseCriterion(line)
  return parsed ? checkedByPerson(parsed) : false
}

/**
 * The checks that a spec leaves to the person and that neither the item nor an answer of theirs asked
 * for. With nobody there, one of them stops work that needed no person. An answer counts for the
 * checks that the plan had when it was given.
 */
export function unaskedChecks(
  item: NonNullable<RunState['tracker']>,
  spec: Spec,
  events: readonly RunEvent[],
): string[] {
  const { written } = trackerCriteria(item, spec)
  const asked = new Set(written.filter(byPerson).map(normalized))
  let shown: readonly string[] = []
  let step: string | undefined
  for (const event of events) {
    if (event.type === 'plan.checked') shown = event.personChecks ?? []
    if (event.type === 'headless.stopped') step = event.stop.step
    if (event.type === 'headless.replied' && step === 'plan')
      for (const line of shown) asked.add(normalized(line))
  }
  return criterionLines(spec.sections.get('Acceptance criteria') ?? '').filter(
    (line) => byPerson(line) && !asked.has(normalized(line)),
  )
}

export function unaskedCheckLines(lines: readonly string[]): string[] {
  if (!lines.length) return []
  return [
    'The spec leaves checks to the person that nobody asked for. A policy cannot approve them:',
    ...lines.map((line) => `- [ ] ${line}`),
    `${UNASKED_NEXT.charAt(0).toUpperCase()}${UNASKED_NEXT.slice(1)}`,
  ]
}

export function changedCriteriaLines(changed: readonly string[]): string[] {
  if (!changed.length) return []
  return [
    'The tracker item has criteria that the spec does not keep word for word. Restore them before asking for the approval:',
    ...changed.map((line) => `- [ ] ${line}`),
    'Put an answer of the person in the Context, or in a criterion of its own next to the original.',
  ]
}
