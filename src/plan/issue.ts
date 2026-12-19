// The issue a piece of work comes from, read once at plan start (#53). An issue is often the
// best spec a team already has, so the plan starts from its text rather than from a summary.
import { execFileSync } from 'node:child_process'
import type { Task } from '../factory/queue.js'
import { gh } from '../shared/gh.js'
import { remoteUrl } from '../shared/git.js'
import { webUrl } from '../shared/web-url.js'
import { parseIssue } from './naming.js'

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

// A numeric tracker id alone cannot establish that GitHub should close an issue here.
function repositoryIdentity(remote: string) {
  const scp = /^(?:[^@/]+@)?([^:/]+):([\w.-]+\/[\w.-]+)(?:\.git)?$/.exec(remote)
  if (scp) return `${scp[1]}/${scp[2]}`.replace(/\.git$/, '').toLowerCase()
  try {
    const url = new URL(remote)
    if (!['https:', 'http:', 'ssh:', 'git:'].includes(url.protocol)) return null
    const path = url.pathname.replace(/\/$/, '').replace(/\.git$/, '')
    return /^\/[\w.-]+\/[\w.-]+$/.test(path) ? `${url.host}${path}`.toLowerCase() : null
  } catch {
    return null
  }
}

export function sameRepositoryIssue(remote: string, item: Task): number | null {
  const url = webUrl(item.url)
  const match = url && /^\/([\w.-]+\/[\w.-]+)\/issues\/([1-9]\d*)\/?$/.exec(url.pathname)
  if (!url || !match || repositoryIdentity(remote) !== `${url.host}/${match[1]}`.toLowerCase())
    return null
  const issue = parseIssue(match[2] ?? '')
  const id = parseIssue(item.id)
  return issue && Number.isSafeInteger(issue) && (id === null || id === issue) ? issue : null
}

export function trackerIssueNumber(
  root: string,
  env: NodeJS.ProcessEnv,
  item: Task,
): number | null {
  const remote = remoteUrl(root) ?? ''
  const identity = repositoryIdentity(remote)
  if (identity) {
    const override = env.GH_REPO
    if (override && ![identity, identity.replace(/^[^/]+\//, '')].includes(override.toLowerCase()))
      return null
    return sameRepositoryIssue(remote, item)
  }
  // An origin without a web identity, including a local mirror, may still be resolved by gh.
  try {
    const { url } = JSON.parse(
      gh(root, { ...env, GH_REPO: undefined }, ['repo', 'view', '--json', 'url'], 30_000),
    )
    return typeof url === 'string' ? sameRepositoryIssue(url, item) : null
  } catch {
    return null
  }
}

export function trackerReference(root: string, env: NodeJS.ProcessEnv, item: Task | undefined) {
  if (!item) return undefined
  const issue = trackerIssueNumber(root, env, item)
  return issue ? `Closes #${issue}` : `Refs ${item.url}`
}
