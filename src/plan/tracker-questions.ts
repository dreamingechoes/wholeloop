// A tracker item can say what its author has not decided. Only the person can close that, so a policy
// waits for their answer. One rule decides it for the plan check and for the approval.
import { markdownSection } from '../shared/markdown-headings.js'
import type { RunEvent } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { isEmpty, type Spec } from './spec.js'

const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ x]\]\s*)?/i
// What an issue form writes for a field that was left empty.
const NO_RESPONSE = /^_no response_$/i

/** The questions under the item's Open questions, one for each list item or paragraph. */
export function trackerQuestions(item: NonNullable<RunState['tracker']>): string[] {
  const section = markdownSection(item.body, 'Open questions') ?? ''
  const questions: string[] = []
  let open = false
  for (const line of section.replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
    // A heading inside the section groups questions and is not one.
    const text = /^ {0,3}#{1,6}\s/.test(line) ? '' : line.replace(ITEM, '').trim()
    if (open && text && !ITEM.test(line)) questions.push(`${questions.pop()} ${text}`)
    else if (text) questions.push(text)
    open = Boolean(text)
  }
  return questions.filter((question) => !isEmpty(question) && !NO_RESPONSE.test(question))
}

/** The questions that still wait for the person, who answers a stopped plan through wl. */
export function unansweredQuestions(
  item: NonNullable<RunState['tracker']>,
  events: readonly RunEvent[],
): string[] {
  let step: string | undefined
  for (const event of events) {
    if (event.type === 'headless.stopped') step = event.stop.step
    if (event.type === 'headless.replied' && step === 'plan') return []
  }
  return trackerQuestions(item)
}

const ALONE = /^\s*[-*]\s+(?:\*\*)?Decided without the person:(?:\*\*)?\s*(.+)$/i

/** How a plan writes what it chose with nobody to ask. The pull request lists these lines (#559). */
export const DECIDED_ALONE = '- Decided without the person: <question> <choice>, because <reason>'

/**
 * The answers that a model gave to a question of the task, which it has to mark. They are shown to
 * the person and never count as theirs.
 */
export const decidedAlone = (spec: Pick<Spec, 'sections'>): string[] =>
  [...spec.sections.values()].flatMap((body) =>
    body.split('\n').flatMap((line) => ALONE.exec(line)?.[1]?.trim() ?? []),
  )

/** The questions that keep a policy from approving. Empty when there are none. */
export function openQuestionLines(questions: readonly string[]): string[] {
  if (!questions.length) return []
  return [
    'The tracker item has open questions. A policy cannot approve the spec until the person answers them:',
    ...questions.map((question) => `- ${question}`),
    'Ask the person and end the turn. Do not choose an answer for them.',
  ]
}
