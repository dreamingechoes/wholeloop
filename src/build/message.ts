// Conventional Commit subjects, checked before wl build commit writes anything.
const TYPES = 'feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert'
const SUBJECT = new RegExp(`^(${TYPES})(\\([\\w./-]+\\))?!?: \\S.*$`)

export function subjectProblem(subject: string): string | null {
  if (!SUBJECT.test(subject))
    return 'The message must be a Conventional Commit subject, for example "fix(titles): collapse repeated spaces".'
  if (subject.length > 72) return `The subject is ${subject.length} characters; keep it to 72.`
  if (/[.]$/.test(subject)) return 'The subject should not end with a period.'
  return null
}

export function commitMessage(
  subject: string,
  goal: string,
  checks: string,
  attempt: string,
  issue: number | null = null,
): string {
  const body = [
    goal.trim(),
    `Checks: ${checks} passed (attempt ${attempt}).`,
    issue ? `Refs #${issue}` : '',
  ].filter(Boolean)
  return `${subject}\n\n${body.join('\n\n')}\n`
}
