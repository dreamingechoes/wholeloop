// An incomplete reading can say that something is unknown. It can never make a missing obligation pass.
import { type QaAnswer, type QaCheck, type QaReading, qaAnswer, qaCheck } from '../contracts/qa.js'
import { array, number, object, oneOf, string } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'

const division = object({ criteria: array(object({ id: number, parts: array(string) })) })
const response = object({ answers: array(qaAnswer) })
const coverage = object({ tests: array(qaCheck) })
const verdict = object({ scope: oneOf('only', 'extra', 'invalid', 'unsure'), reason: string })
const text = (s: string) => s.trim().length > 0
const words = (s: string) => s.replace(/\s+/g, ' ').trim()

/** Keep the approved words in order. A reader can insert a boundary, never replace an obligation. */
export function divide(criteria: string[], value: unknown): QaReading['parts'] | null {
  if (!matches(division, value) || criteria.length !== value.criteria.length) return null
  const parts: QaReading['parts'] = []
  for (const [index, criterion] of criteria.entries()) {
    const entry = value.criteria[index]
    if (
      !entry ||
      entry.id !== index + 1 ||
      !entry.parts.every(text) ||
      words(entry.parts.join(' ')) !== words(criterion)
    )
      return null
    // The words are cut from the criterion, because a copy can lose spaces that are what it asks for.
    const pieces = [...criterion.trim().matchAll(/\S+\s*/g)].map(([piece]) => piece)
    for (const part of entry.parts)
      parts.push({
        criterion: index + 1,
        text: pieces.splice(0, words(part).split(' ').length).join('').trimEnd(),
      })
  }
  return parts
}

/** One wrong id or duplicate must not fill somebody else's part. Evidence is required in both directions. */
export function answersOf(ids: number[], value: unknown): QaAnswer[] | null {
  if (!matches(response, value) || value.answers.length !== ids.length) return null
  const answers: QaAnswer[] = []
  for (const part of ids) {
    const answer = value.answers.find((item) => item.part === part)
    if (!answer || !text(answer.evidence) || !text(answer.example)) return null
    if (answer.command && answer.status !== 'not met') return null
    answers.push(answer)
  }
  return answers
}

/** Require a falsifying mistake or an explicit finding for every requested test file. */
export function testsOf(files: string[], value: unknown): QaCheck[] | null {
  if (
    !matches(coverage, value) ||
    !files.every((file) => value.tests.some((test) => test.file === file))
  )
    return null
  return value.tests.every(
    (test) => files.includes(test.file) && text(test.evidence) && text(test.mistake),
  )
    ? value.tests.filter((test) => test.mistake.trim().toLowerCase() !== 'no tests')
    : null
}

/** A second look cannot approve a case without naming the obligation it tests. */
export const verdictOf = (value: unknown) =>
  matches(verdict, value) && text(value.reason) ? value : null

/**
 * The object that ends the message. Words before it are allowed, because the request only says how to
 * end and a discarded answer also discards its objection. Anything after it leaves no answer, so an
 * earlier example is never taken for one.
 */
export function reply(raw: string | undefined): unknown {
  if (!raw || raw.length > 100_000) return null
  const message = raw.trim().replace(/\n```$/, '')
  // The first line that opens an object reaching the end is the whole one, and not a piece of it.
  for (const { index } of message.matchAll(/^\{/gm)) {
    try {
      return JSON.parse(message.slice(index))
    } catch {
      // Another object can begin further down.
    }
  }
  return null
}
