// The issue a piece of work comes from, read once at plan start (#53). An issue is often the
// best spec a team already has, so the plan starts from its text rather than from a summary.
import { execFileSync } from 'node:child_process'

interface IssueJson {
  number: number
  title: string
  body?: string
  url?: string
  labels?: { name: string }[]
}

/** The issue as the agent reads it: title, labels and body, nothing else to fetch. */
export function formatIssue(issue: IssueJson): string {
  const labels = (issue.labels ?? []).map((label) => label.name).filter(Boolean)
  return [
    `# #${issue.number} ${issue.title.trim()}`,
    '',
    ...(labels.length ? [`Labels: ${labels.join(', ')}`] : []),
    ...(issue.url ? [`URL: ${issue.url}`] : []),
    ...(labels.length || issue.url ? [''] : []),
    (issue.body ?? '').trim() || '(The issue has no description.)',
    '',
  ].join('\n')
}

/**
 * Reads an issue of the current repository with gh. Never throws: a plan can always start from
 * the idea alone, so a missing gh, a sign-in problem or an unknown issue becomes a reason.
 */
export function readIssue(
  root: string,
  env: NodeJS.ProcessEnv,
  number: number,
): { text: string; title: string } | { problem: string } {
  let output: string
  try {
    output = execFileSync(
      'gh',
      ['issue', 'view', String(number), '--json', 'number,title,body,labels,url'],
      { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000 },
    )
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return { problem: 'the GitHub CLI (gh) is not installed' }
    const detail = String((error as { stderr?: unknown }).stderr ?? '')
      .trim()
      .split('\n')
      .at(-1)
      ?.replace(/[.\s]+$/, '')
    return { problem: detail || 'gh could not read it' }
  }
  try {
    const issue = JSON.parse(output) as IssueJson
    return { text: formatIssue(issue), title: issue.title.trim() }
  } catch {
    return { problem: 'gh returned something that is not an issue' }
  }
}
