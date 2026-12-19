// Keep code host reads at one edge. The GitHub CLI uses the person's existing sign-in.
import { CliError, EXIT } from '../cli/errors.js'
import type { hostCheck, hostComment, prObservation } from '../contracts/review.js'
import type { Value } from '../contracts/schema.js'
import { gh, pullRequestRepo } from '../shared/gh.js'

export type HostComment = Value<typeof hostComment>
export type HostCheck = Value<typeof hostCheck>
export type PrObservation = Value<typeof prObservation>
export interface HostPull {
  number: number
  url: string
  title: string
  body: string
  state: string
  headRefOid: string
  baseRefOid?: string
  baseRefName?: string
  headRefName?: string
  reviewDecision?: string
  closingIssuesReferences?: { number?: number; url?: string }[]
}
interface RawComment {
  id?: string | number
  author?: { login?: string }
  user?: { login?: string }
  body?: string
  createdAt?: string
  submittedAt?: string
  submitted_at?: string
  pull_request_review_id?: number
  created_at?: string
  updated_at?: string
  url?: string
  html_url?: string
  path?: string
  line?: number | null
  original_line?: number
  commit_id?: string
  state?: string
}

const FIELDS =
  'number,url,title,body,state,headRefOid,baseRefOid,baseRefName,headRefName,reviewDecision,closingIssuesReferences'
export const commitId = (value: unknown): value is string =>
  typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(value)

function refused(message: string) {
  return new CliError(
    message,
    EXIT.refused,
    'check the pull request on the code host and try again.',
  )
}

export function readHostPull(root: string, env: NodeJS.ProcessEnv, target: string): HostPull {
  try {
    if (target.startsWith('-')) throw new Error('invalid target')
    const view = JSON.parse(
      gh(root, env, ['pr', 'view', target, '--json', FIELDS], 30_000),
    ) as HostPull
    if (
      !Number.isSafeInteger(view.number) ||
      view.number < 1 ||
      !pullRequestRepo(view.url) ||
      !commitId(view.headRefOid) ||
      !['OPEN', 'CLOSED', 'MERGED'].includes(view.state)
    )
      throw new Error('incomplete pull request')
    return view
  } catch {
    throw refused(`Could not read the pinned pull request ${target}.`)
  }
}

// Host output can contain masked or exposed tokens. Keep the failure evidence without obvious credentials.
function hostText(text: string) {
  return text
    .replace(/(Bearer\s+|[?&](?:token|key)=)\S+/gi, '$1<hidden>')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)\b/g, '<hidden>')
    .replace(/(https?:\/\/)[^/\s@]+:[^/\s@]+@/gi, '$1<hidden>@')
    .replace(/((?:TOKEN|API_KEY|SECRET|PASSWORD)\s*=\s*)[^\s]+/gi, '$1<hidden>')
}

function comment(raw: RawComment, kind: HostComment['kind'], head: string): HostComment[] {
  const id = String(raw.id ?? '')
  const at =
    raw.updated_at ?? raw.created_at ?? raw.submitted_at ?? raw.submittedAt ?? raw.createdAt
  const body =
    raw.body?.trim() ||
    (raw.state === 'CHANGES_REQUESTED' ? 'Requested changes without a review comment.' : '')
  if (!body) return []
  if (!/^[a-zA-Z0-9._:=/-]+$/.test(id) || !at || !Number.isFinite(Date.parse(at)))
    throw new Error('incomplete comment')
  const placed = raw.line ?? (raw.commit_id === head ? raw.original_line : undefined)
  // Review summaries can name a location explicitly; otherwise they need the person's reading.
  const location = kind === 'inline' ? undefined : /(?:^|\s|`)([\w./-]+\.[\w]+):(\d+)\b/.exec(body)
  const path = raw.path ?? location?.[1]
  const line = placed ?? (location ? Number(location[2]) : undefined)
  const url = raw.html_url ?? raw.url
  return [
    {
      id: `${kind}:${id}`,
      kind,
      author: raw.user?.login ?? raw.author?.login ?? 'unknown reviewer',
      body: hostText(body),
      at,
      ...(url ? { url } : {}),
      ...(path && Number.isSafeInteger(line) && Number(line) > 0
        ? { path, line: Number(line) }
        : {}),
      ...(raw.state === 'CHANGES_REQUESTED' || kind === 'inline' ? { requested: true } : {}),
    },
  ]
}

export function hostComments(root: string, env: NodeJS.ProcessEnv, view: HostPull): HostComment[] {
  const host = pullRequestRepo(view.url)
  if (!host) throw refused('The pull request has no readable repository URL.')
  try {
    const read = (suffix: string) => {
      const pages = JSON.parse(
        gh(
          root,
          env,
          [
            'api',
            `repos/${host.repo}/${suffix}`,
            '--hostname',
            host.hostname,
            '--paginate',
            '--slurp',
          ],
          30_000,
        ),
      ) as RawComment[][]
      if (!Array.isArray(pages) || pages.some((page) => !Array.isArray(page)))
        throw new Error('invalid comments')
      return pages.flat()
    }
    const inline = read(`pulls/${view.number}/comments`)
    const reviews = read(`pulls/${view.number}/reviews`)
    const conversation = read(`issues/${view.number}/comments`)
    return [
      ...conversation.flatMap((raw) => comment(raw, 'comment', view.headRefOid)),
      // An empty requested-changes summary often accompanies inline findings. Those findings
      // carry the actual request; do not turn the empty summary into an unplaced question.
      ...reviews
        .filter(
          (raw) =>
            raw.body?.trim() ||
            !inline.some((item) => item.pull_request_review_id === raw.id && item.body?.trim()),
        )
        .flatMap((raw) => comment(raw, 'review', view.headRefOid)),
      ...inline.flatMap((raw) => comment(raw, 'inline', view.headRefOid)),
    ].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
  } catch {
    throw refused(`Could not read the review comments on ${view.url}.`)
  }
}

interface RawCheck {
  name: string
  workflow?: string
  state: string
  bucket: string
  link?: string
  description?: string
}
function checks(root: string, env: NodeJS.ProcessEnv, url: string, required: boolean): RawCheck[] {
  const args = [
    'pr',
    'checks',
    url,
    ...(required ? ['--required'] : []),
    '--json',
    'name,workflow,state,bucket,link,description',
  ]
  let output: string
  try {
    output = gh(root, env, args, 30_000)
  } catch (error) {
    const result = error as { stdout?: string; stderr?: string; status?: number }
    if (/no (?:required )?checks reported/i.test(result.stderr ?? '')) return []
    // gh returns 1 for failed checks and 8 for pending checks, even with valid JSON stdout.
    if (![1, 8].includes(result.status ?? 0) || !result.stdout)
      throw refused(`Could not read CI on ${url}.`)
    output = result.stdout
  }
  try {
    const values = JSON.parse(output) as RawCheck[]
    if (
      !Array.isArray(values) ||
      values.some(
        (value) =>
          typeof value.name !== 'string' ||
          typeof value.state !== 'string' ||
          !['pass', 'fail', 'pending', 'skipping', 'cancel'].includes(value.bucket),
      )
    )
      throw new Error('invalid checks')
    return values
  } catch {
    throw refused(`Could not read CI on ${url}.`)
  }
}

function failureOutput(root: string, env: NodeJS.ProcessEnv, view: HostPull, check: RawCheck) {
  const host = pullRequestRepo(view.url)
  if (!host || !check.link) return check.description
  try {
    const url = new URL(check.link)
    const job = new RegExp(
      `^/${host.repo.replaceAll('.', '\\.')}/actions/runs/\\d+/job/(\\d+)$`,
    ).exec(url.pathname)?.[1]
    if (url.hostname !== host.hostname || !job) return check.description
    return (
      gh(
        root,
        env,
        ['run', 'view', '--repo', `${host.hostname}/${host.repo}`, '--job', job, '--log-failed'],
        30_000,
      ).slice(-12_000) || check.description
    )
  } catch {
    return check.description
  }
}

export function observeHost(root: string, env: NodeJS.ProcessEnv, url: string): PrObservation {
  const view = readHostPull(root, env, url)
  if (view.url !== url) throw refused('The host returned a different pull request.')
  const all = checks(root, env, url, false)
  const required = checks(root, env, url, true)
  const key = (check: RawCheck) => `${check.workflow ?? ''}\0${check.name}`
  const requiredNames = new Set(required.map(key))
  const combined = [...all.filter((check) => !requiredNames.has(key(check))), ...required]
  const observed: HostCheck[] = combined.map((check) => {
    const mandatory = requiredNames.has(key(check))
    const output =
      mandatory && ['fail', 'cancel'].includes(check.bucket)
        ? failureOutput(root, env, view, check)
        : undefined
    return {
      name: check.name,
      workflow: check.workflow ?? '',
      state: check.state,
      bucket: check.bucket,
      required: mandatory,
      ...(check.link ? { link: check.link } : {}),
      ...(output ? { output: hostText(output) } : {}),
    }
  })
  const comments = hostComments(root, env, view)
  const after = readHostPull(root, env, url)
  if (after.headRefOid !== view.headRefOid || after.state !== view.state)
    throw refused('The pull request changed while CI and comments were being read.')
  return {
    url,
    head: view.headRefOid,
    state: view.state,
    ci: observed.some(({ bucket }) => ['fail', 'cancel'].includes(bucket))
      ? 'failed'
      : observed.some(({ bucket }) => bucket === 'pending')
        ? 'pending'
        : observed.length
          ? 'passed'
          : 'none',
    checks: observed,
    comments,
    reviewDecision: view.reviewDecision ?? null,
  }
}
