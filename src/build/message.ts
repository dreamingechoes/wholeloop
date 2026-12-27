// The build commit's message: a Conventional Commit subject, then why the change was made and what
// proved it, wrapped as most repositories expect (#32).
import { wrap } from '../shared/text.js'

const TYPES = 'feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert'
const SUBJECT = new RegExp(`^(${TYPES})(\\([\\w./-]+\\))?!?: \\S.*$`)

/** Why a subject cannot be used, or null. */
export function subjectProblem(subject: string): string | null {
  if (!SUBJECT.test(subject))
    return 'The message must be a Conventional Commit subject, for example "fix(titles): collapse repeated spaces".'
  if (subject.length > 72) return `The subject is ${subject.length} characters; keep it to 72.`
  if (/[.]$/.test(subject)) return 'The subject should not end with a period.'
  return null
}

interface CommitText {
  subject: string
  /** Why the change was made and what was rejected; the spec's goal when none was given. */
  why: string
  checks: string[]
  attempt: number
  limit: number
  /** Whether the base passed the same checks before the change; null when it was not checked. */
  basePassed: boolean | null
  issue: number | null
  trackerReference?: string
  /** The build commit this one follows up, after a review or the person's look (#76). */
  followUp?: string | null
  feedback?: string[]
  coAuthors?: string[]
}

/** Backticks are replaced, so the message is never misread if someone pastes it into a shell. */
export function plain(text: string): string {
  return text.replaceAll('`', "'").trim()
}

/**
 * The message of a commit. What it says of the checks comes from the record and never from whoever
 * wrote the reason.
 */
export function commitMessage(text: CommitText): string {
  const checks = [
    `Checks: ${text.checks.join(', ')} passed on attempt ${text.attempt} of ${text.limit}${text.followUp ? ' of this follow-up' : ''}.`,
    ...(text.basePassed ? ['The base passed the same checks before the change.'] : []),
  ].join(' ')
  const body = [
    wrap(plain(text.why)),
    ...(text.followUp ? [`Follows up ${text.followUp.slice(0, 7)}.`] : []),
    ...(text.feedback?.length
      ? [wrap(`Follow-up for review comments: ${text.feedback.join(', ')}.`)]
      : []),
    wrap(checks),
    ...(text.trackerReference
      ? [text.trackerReference]
      : text.issue
        ? [`Refs #${text.issue}`]
        : []),
    // Git reads trailers only from a last paragraph with nothing else in it.
    ...(text.coAuthors?.length
      ? [text.coAuthors.map((author) => `Co-authored-by: ${author}`).join('\n')]
      : []),
  ].filter(Boolean)
  return `${text.subject}\n\n${body.join('\n\n')}\n`
}
