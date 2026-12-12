// What the person approves, printed by wl plan check once the file exists, so the session can ask
// for approval by pointing to it instead of writing the spec out again in its reply (#294).
import { criterionLines } from './criteria.js'
import { acceptanceItems } from './prd.js'
import { parseSpec } from './spec.js'

export interface Approval {
  file: string
  goal: string
  /** As written, without their checkboxes; empty for an initiative, whose slices are the file. */
  criteria: string[]
  /** Lines the spec marks as assumptions for the build to check first. */
  assumptions: string[]
  questions: string[]
}

const items = (section: string | undefined) =>
  (section ?? '')
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*]|\d+\.)\s*/, '').trim())
    .filter(Boolean)

export function approvalOf(text: string, file: string): Approval {
  const spec = parseSpec(text)
  // The spec guide asks for assumptions wherever they arise, mostly in Context, so they are found
  // by what they say rather than by a section of their own.
  const assumptions = [...spec.sections]
    .filter(([name]) => name !== 'Goal' && name !== 'Open questions')
    .flatMap(([, body]) => items(body))
    .filter((line) => /\bassum(?:e|es|ed|ing|ption|ptions)\b/i.test(line))
  return {
    file,
    goal: (spec.sections.get('Goal') ?? '').replace(/\s+/g, ' ').trim(),
    criteria: spec.sections.has('Acceptance')
      ? acceptanceItems(spec.sections.get('Acceptance') ?? '')
      : criterionLines(spec.sections.get('Acceptance criteria') ?? ''),
    assumptions,
    questions: items(spec.sections.get('Open questions')),
  }
}

export function approvalLines(approval: Approval): string[] {
  const list = (title: string, lines: string[], mark: (index: number) => string) =>
    lines.length ? [`${title}:`, ...lines.map((line, index) => `${mark(index)} ${line}`)] : []
  return [
    `To approve: ${approval.file}`,
    `Goal: ${approval.goal}`,
    ...list('Criteria', approval.criteria, (index) => `${index + 1}.`),
    ...list('Assumptions', approval.assumptions, () => '-'),
    ...list('Open questions', approval.questions, () => '-'),
  ]
}
