// The issue a piece of work comes from, read once at plan start (#53). An issue is often the
// best spec a team already has, so the plan starts from its text rather than from a summary.
import type { Task } from '../factory/queue.js'
import { githubIssueNumber } from '../hosts/github.js'
import { hostFor } from '../hosts/index.js'
import type { HostIssue } from '../hosts/types.js'

/** The issue as the agent reads it: title, labels and body, nothing else to fetch. */
export function formatIssue(
  issue: HostIssue,
  /** What whoever reads it has to know of who opened it. */
  stranger = false,
): string {
  const labels = (issue.labels ?? []).map((label) => label.name).filter(Boolean)
  return [
    `# #${issue.number} ${issue.title.trim()}`,
    '',
    ...(labels.length ? [`Labels: ${labels.join(', ')}`] : []),
    ...(issue.url ? [`URL: ${issue.url}`] : []),
    ...(stranger ? [`Opened by: ${issue.author}, who cannot write to this repository`] : []),
    ...(labels.length || issue.url || stranger ? [''] : []),
    (issue.body ?? '').trim() || '(The issue has no description.)',
    '',
  ].join('\n')
}

/**
 * A plan can start from the idea alone when the host cannot read the linked issue.
 */
export function readIssue(
  root: string,
  env: NodeJS.ProcessEnv,
  number: number,
  { asksAuthor = false } = {},
): { text: string; title: string } | { problem: string } {
  const host = hostFor(root, env)
  const result = host.readIssue(number)
  if ('problem' in result) return result
  try {
    const { author, url } = result.issue
    let stranger = false
    try {
      stranger = Boolean(asksAuthor && author && url && !host.canWrite(author, url))
    } catch {
      // The person chose this issue, so not knowing it keeps nothing from them.
    }
    return { text: formatIssue(result.issue, stranger), title: result.issue.title.trim() }
  } catch {
    return { problem: `${host.cli} returned something that is not an issue` }
  }
}

/**
 * The number of an issue on GitHub when it belongs to this repository, or null. The number of
 * another repository would close the wrong issue.
 */
export function sameRepositoryIssue(remote: string, item: Task): number | null {
  return githubIssueNumber(remote, item)
}

/**
 * The number of an issue on the code host of this repository, whichever it is, or null when it
 * belongs somewhere else.
 */
export function trackerIssueNumber(
  root: string,
  env: NodeJS.ProcessEnv,
  item: Task,
): number | null {
  return hostFor(root, env).issueNumber(item)
}

/**
 * The line of a commit or a pull request that names the task. It closes only an issue of this
 * repository, and any other task is just mentioned.
 */
export function trackerReference(root: string, env: NodeJS.ProcessEnv, item: Task | undefined) {
  if (!item) return undefined
  const issue = trackerIssueNumber(root, env, item)
  // A maintenance proposal can have no link.
  return issue ? `Closes #${issue}` : item.url ? `Refs ${item.url}` : undefined
}
