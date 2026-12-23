// The person authorized a tracker item, so its written criteria have to reach the spec word for word
// before a policy can approve it. One rule decides it for the plan check and for the approval.
import { markdownSection } from '../shared/markdown-headings.js'
import type { RunState } from '../state/project.js'
import { criterionLines } from './criteria.js'
import type { Spec } from './spec.js'

const normalized = (line: string) =>
  line
    .replace(/\s+[—-]\s+checked by .+$/i, '')
    .replace(/`/g, '')
    .trim()
    .replace(/\s+/g, ' ')

/** The item's criteria as written, and the ones the spec does not keep. */
export function trackerCriteria(item: NonNullable<RunState['tracker']>, spec: Spec) {
  const written = criterionLines(markdownSection(item.body, 'Acceptance criteria') ?? item.body)
  const planned = criterionLines(spec.sections.get('Acceptance criteria') ?? '').map(normalized)
  return { written, changed: written.filter((line) => !planned.includes(normalized(line))) }
}

export function changedCriteriaLines(changed: readonly string[]): string[] {
  if (!changed.length) return []
  return [
    'The tracker item has criteria that the spec does not keep word for word. Restore them before asking for the approval:',
    ...changed.map((line) => `- [ ] ${line}`),
    'Put an answer of the person in the Context, or in a criterion of its own next to the original.',
  ]
}
