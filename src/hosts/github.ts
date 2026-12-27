// GitHub's CLI and API shapes stay here. The person's gh sign-in is the only credential.
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { repositoryEntries } from '../rules/files.js'
import { CliError, EXIT } from '../shared/errors.js'
import { remoteUrl } from '../shared/git.js'
import { parseIssue } from '../shared/issue-number.js'
import { program } from '../shared/program.js'
import { shellWord } from '../shared/shell.js'
import { webUrl } from '../shared/web-url.js'
import { hostSilent, NO_SIGN_IN, silentHost } from './answer.js'
import { githubMerge } from './github-merge.js'
import { githubPlan } from './github-plan.js'
import { hostText } from './text.js'
import {
  type ChangeSummary,
  type ChangeView,
  type CodeHost,
  ciOf,
  commitId,
  countingChecks,
  type Deployment,
  type DeploymentState,
  type HostCheck,
  type HostComment,
  type HostIssue,
  type HostPull,
  type Observed,
  type Preview,
  pullRequestRepo,
} from './types.js'

function gh(cwd: string, env: NodeJS.ProcessEnv, args: string[], timeout?: number): string {
  return execFileSync(program('gh', env), args, {
    cwd,
    env,
    timeout,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

function requireGh(cwd: string, env: NodeJS.ProcessEnv): void {
  try {
    gh(cwd, env, ['auth', 'status'])
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
    // Without a network it cannot check the sign-in, which is not the same as having none.
    if (hostSilent(error))
      throw new CliError(silentHost('gh cannot be used'), EXIT.refused, 'try again later.')
    throw new CliError(
      missing ? 'The GitHub CLI (gh) is not installed.' : NO_SIGN_IN,
      EXIT.refused,
      missing
        ? 'ask the person to install gh from https://cli.github.com and run gh auth login.'
        : 'ask the person to run gh auth login.',
    )
  }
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
  'number,url,title,body,state,isDraft,headRefOid,baseRefOid,baseRefName,headRefName,reviewDecision,closingIssuesReferences'

function refused(message: string) {
  return new CliError(
    message,
    EXIT.refused,
    'check the pull request on the code host and try again.',
  )
}

function readHostPull(root: string, env: NodeJS.ProcessEnv, target: string): HostPull {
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
  } catch (error) {
    throw refused(
      hostSilent(error)
        ? silentHost(`the pull request ${target} was not read`)
        : `Could not read the pinned pull request ${target}.`,
    )
  }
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

function hostComments(root: string, env: NodeJS.ProcessEnv, view: HostPull): HostComment[] {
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
      // An empty summary that asks for changes comes with inline findings, which are the request.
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

function observeHost(root: string, env: NodeJS.ProcessEnv, url: string): Observed {
  const view = readHostPull(root, env, url)
  if (view.url !== url) throw refused('The host returned a different pull request.')
  const all = checks(root, env, url, false)
  const required = checks(root, env, url, true)
  const key = (check: RawCheck) => `${check.workflow ?? ''}\0${check.name}`
  const requiredNames = new Set(required.map(key))
  const combined = [...all.filter((check) => !requiredNames.has(key(check))), ...required].map(
    (check) => ({ ...check, required: requiredNames.has(key(check)) }),
  )
  const counting = new Set(countingChecks(combined))
  const observed: HostCheck[] = combined.map((check) => {
    const output =
      counting.has(check) && ['fail', 'cancel'].includes(check.bucket)
        ? failureOutput(root, env, view, check)
        : undefined
    return {
      name: check.name,
      workflow: check.workflow ?? '',
      state: check.state,
      bucket: check.bucket,
      required: check.required,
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
    ...(view.isDraft === undefined ? {} : { draft: view.isDraft }),
    ci: ciOf(observed),
    checks: observed,
    comments,
    reviewDecision: view.reviewDecision ?? null,
  }
}

function canWrite(root: string, env: NodeJS.ProcessEnv, account: string, page: string): boolean {
  const target = pullRequestRepo(page.replace(/\/issues\/(\d+)\/?$/, '/pull/$1'))
  // An app, such as example[bot], is not a collaborator, so there is nothing to ask.
  if (!target || !/^[a-z\d](?:[a-z\d]|-(?=[a-z\d]))*$/i.test(account)) return false
  try {
    // A role in the organization does not say what the account can do in this repository.
    const { permission } = JSON.parse(
      gh(
        root,
        env,
        [
          'api',
          `repos/${target.repo}/collaborators/${account}/permission`,
          '--hostname',
          target.hostname,
        ],
        30_000,
      ),
    ) as { permission?: string }
    return permission === 'admin' || permission === 'write'
  } catch (error) {
    if (/HTTP 404/.test(String((error as { stderr?: unknown }).stderr ?? ''))) return false
    throw refused(`Could not read whether ${account} can write to the repository.`)
  }
}

const RUN_FAILED = new Set(['failure', 'timed_out', 'startup_failure'])
function failedChecks(root: string, env: NodeJS.ProcessEnv, commit: string, pr: string): string[] {
  const target = pullRequestRepo(pr)
  if (!target || !commitId(commit)) return []
  const pages = <T>(path: string) =>
    JSON.parse(
      gh(
        root,
        env,
        [
          'api',
          `repos/${target.repo}/commits/${commit}/${path}`,
          '--hostname',
          target.hostname,
          '--paginate',
          '--slurp',
        ],
        30_000,
      ),
    ) as T[]
  try {
    return [
      ...pages<CheckPage>('check-runs')
        .flatMap((page) => page.check_runs)
        .filter(({ conclusion }) => RUN_FAILED.has(conclusion ?? ''))
        .map(({ name }) => name),
      ...pages<StatusPage>('status')
        .flatMap((page) => page.statuses)
        .filter(({ state }) => state === 'failure' || state === 'error')
        .map(({ context }) => context),
    ]
  } catch {
    // Without the answer, the failure counts as one of the change, which is what it looks like.
    return []
  }
}

interface StatusPage {
  statuses: { state: string; context: string }[]
}
interface CheckPage {
  check_runs: { status: string; conclusion: string | null; name: string }[]
}
const CHECK_OK = new Set(['success', 'neutral', 'skipped'])
interface RunPage {
  workflow_runs?: { status: string | null; name?: string | null }[]
}

/** The workflows that began and have not listed their checks yet, which the list of checks cannot say. */
function startedRuns(read: () => RunPage[]): string[] {
  try {
    return read()
      .flatMap((page) => page.workflow_runs ?? [])
      .filter(({ status }) => status !== 'completed')
      .map(({ name }) => name ?? 'a workflow')
  } catch (error) {
    // An account can see the checks of a commit and not the workflows. The checks still count then.
    if (/HTTP 40[34]/.test(String((error as { stderr?: unknown })?.stderr ?? ''))) return []
    throw error
  }
}

function readDeployment(
  root: string,
  env: NodeJS.ProcessEnv,
  commit: string,
  pr: string | undefined,
  deadline = Infinity,
): Deployment {
  const result = (state: DeploymentState, contexts: string[] = []) => ({
    commit,
    state,
    contexts: [...new Set(contexts)],
  })
  if (!pr) return result('absent')
  try {
    const target = pullRequestRepo(pr)
    if (!target) return result('unknown')
    const { repo, hostname } = target
    const endpoint = `repos/${repo}/commits/${encodeURIComponent(commit)}`
    const page = <T>(path: string, from = endpoint): T[] => {
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw new Error('Deployment wait reached its deadline')
      return JSON.parse(
        gh(
          root,
          env,
          ['api', `${from}/${path}`, '--hostname', hostname, '--paginate', '--slurp'],
          Math.min(8000, remaining),
        ),
      ) as T[]
    }
    const statuses = page<StatusPage>('status').flatMap((response) => response.statuses)
    const checks = page<CheckPage>('check-runs').flatMap((response) => response.check_runs)
    const pending = [
      ...statuses.filter(({ state }) => state === 'pending').map(({ context }) => context),
      ...checks.filter(({ status }) => status !== 'completed').map(({ name }) => name),
    ]
    if (pending.length) return result('pending', pending)
    const started = startedRuns(() =>
      page<RunPage>(`actions/runs?head_sha=${commit}`, `repos/${repo}`),
    )
    if (started.length) return result('pending', started)
    const failed = [
      ...statuses
        .filter(({ state }) => state === 'failure' || state === 'error')
        .map(({ context }) => context),
      ...checks.filter(({ conclusion }) => !CHECK_OK.has(conclusion ?? '')).map(({ name }) => name),
    ]
    if (failed.length) return result('failed', failed)
    return result(statuses.length || checks.length ? 'completed' : 'absent')
  } catch {
    return result('unknown')
  }
}

interface PreviewDeployment {
  id: number
  created_at?: string
  environment?: string
  production_environment?: boolean
}

interface Status {
  id: number
  created_at?: string
  state: string
  environment?: string
  environment_url?: string
}

const pending = new Set(['queued', 'pending', 'in_progress'])
const newestFirst = (a: { id: number; created_at?: string }, b: typeof a) =>
  Date.parse(b.created_at ?? '') - Date.parse(a.created_at ?? '') || b.id - a.id
const production = (name?: string) => name?.toLowerCase() === 'production'

function readPreview(
  root: string,
  env: NodeJS.ProcessEnv,
  target: { repo: string; hostname: string },
  head: string,
  site: string,
  deadline: number,
): Preview {
  const page = <T>(endpoint: string): T[] => {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw new Error('Preview wait reached its deadline')
    return (
      JSON.parse(
        gh(
          root,
          env,
          [
            'api',
            `repos/${target.repo}/deployments${endpoint}`,
            '--hostname',
            target.hostname,
            '--paginate',
            '--slurp',
          ],
          Math.min(8000, remaining),
        ),
      ) as T[][]
    ).flat()
  }
  try {
    const deployments = page<PreviewDeployment>(`?sha=${encodeURIComponent(head)}`).sort(
      newestFirst,
    )
    for (const deployment of deployments) {
      if (deployment.production_environment || production(deployment.environment)) continue
      const status = page<Status>(`/${deployment.id}/statuses`).sort(newestFirst)[0]
      if (!status || pending.has(status.state)) return { state: 'pending' }
      if (status.state !== 'success' || production(status.environment)) continue
      const origin = webUrl(status.environment_url ?? '')?.origin
      if (origin && origin !== site) return { state: 'ready', origin }
    }
    return { state: 'absent' }
  } catch {
    return { state: 'unknown' }
  }
}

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

/** The number of an issue here, or null. The id of a tracker alone does not prove that it is one. */
export function githubIssueNumber(
  remote: string,
  item: { id: string; url: string },
): number | null {
  const url = webUrl(item.url)
  const match = url && /^\/([\w.-]+\/[\w.-]+)\/issues\/([1-9]\d*)\/?$/.exec(url.pathname)
  if (!url || !match || repositoryIdentity(remote) !== `${url.host}/${match[1]}`.toLowerCase())
    return null
  const issue = parseIssue(match[2] ?? '')
  const id = parseIssue(item.id)
  return issue && Number.isSafeInteger(issue) && (id === null || id === issue) ? issue : null
}

/** GitHub as a code host. Nothing is asked until one of its functions is called. */
export function github(root: string, env: NodeJS.ProcessEnv): CodeHost {
  const call = (args: string[], timeout?: number) => gh(root, env, args, timeout)
  const repositoryLink = () => {
    const { url } = JSON.parse(
      gh(root, { ...env, GH_REPO: undefined }, ['repo', 'view', '--json', 'url'], 30_000),
    )
    return typeof url === 'string' ? url : null
  }
  return {
    id: 'github',
    cli: 'gh',
    change: 'pull request',
    integration: true,
    requireAuth: () => requireGh(root, env),
    signedIn() {
      try {
        call(['auth', 'status'], 8000)
        return true
      } catch {
        return false
      }
    },
    repositoryLink,
    issueNumber(item) {
      const remote = remoteUrl(root) ?? ''
      const identity = repositoryIdentity(remote)
      if (identity) {
        const override = env.GH_REPO
        if (
          override &&
          ![identity, identity.replace(/^[^/]+\//, '')].includes(override.toLowerCase())
        )
          return null
        return githubIssueNumber(remote, item)
      }
      try {
        const url = this.repositoryLink()
        return url ? githubIssueNumber(url, item) : null
      } catch {
        return null
      }
    },
    templateFiles(checkout) {
      const locations = ['.github', '.', 'docs']
      return [
        ...locations.flatMap((base) =>
          repositoryEntries(checkout, base)
            .filter((name) => name.toLowerCase() === 'pull_request_template.md')
            .map((name) => join(base, name)),
        ),
        ...locations
          .map((base) => join(base, 'PULL_REQUEST_TEMPLATE'))
          .flatMap((dir) =>
            repositoryEntries(checkout, dir)
              .filter((name) => /\.md$/i.test(name))
              .map((name) => join(dir, name)),
          ),
      ]
    },
    readIssue(number) {
      let output: string
      try {
        output = call(
          ['issue', 'view', String(number), '--json', 'number,title,body,labels,url,author'],
          30_000,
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
        const { author, ...issue } = JSON.parse(output) as Omit<HostIssue, 'author'> & {
          author?: { login?: string }
        }
        // A missing title was rejected by the former issue formatter as well.
        issue.title.trim()
        return { issue: { ...issue, author: author?.login } }
      } catch {
        return { problem: 'gh returned something that is not an issue' }
      }
    },
    listOpen(branch, base) {
      return JSON.parse(
        call(
          [
            'pr',
            'list',
            '--head',
            branch,
            ...(base ? ['--base', base] : []),
            '--state',
            'open',
            '--json',
            base ? 'url,number' : 'url,number,isDraft,body',
          ],
          base ? 20_000 : undefined,
        ) || '[]',
      ) as ChangeSummary[]
    },
    create({ branch, base, title, bodyFile, draft, integration }) {
      const url = call(
        [
          'pr',
          'create',
          ...(draft ? ['--draft'] : []),
          ...(integration
            ? ['--head', branch, '--base', base]
            : ['--base', base, '--head', branch]),
          '--title',
          title,
          '--body-file',
          bodyFile,
        ],
        integration ? 20_000 : undefined,
      )
        .split('\n')
        .at(-1) as string
      return { url, number: Number(/\/pull\/(\d+)/.exec(url)?.[1] ?? 0) }
    },
    editBody(number, file, timeout) {
      call(['pr', 'edit', String(number), '--body-file', file], timeout)
    },
    ready(number) {
      call(['pr', 'ready', String(number)])
    },
    view<K extends keyof ChangeView>(target: string, fields: readonly K[], timeout?: number) {
      return JSON.parse(call(['pr', 'view', target, '--json', fields.join(',')], timeout)) as Pick<
        ChangeView,
        K
      >
    },
    merge(reference) {
      return this.view(String(reference.number), [
        'state',
        'title',
        'url',
        'mergedAt',
        'mergeCommit',
        'body',
        'headRefOid',
      ])
    },
    ...githubMerge(call, repositoryLink),
    closeDraftCommand(url) {
      return `gh pr close ${shellWord(url)}`
    },
    comment(url, body) {
      call(
        [
          'pr',
          'comment',
          url,
          ...('text' in body ? ['--body', body.text] : ['--body-file', body.file]),
        ],
        30_000,
      )
    },
    commitChecks: (commit, url, deadline) => readDeployment(root, env, commit, url, deadline),
    preview(url, head, site, deadline) {
      const target = pullRequestRepo(url)
      return target ? readPreview(root, env, target, head, site, deadline) : { state: 'unknown' }
    },
    reviewPull: (target) => readHostPull(root, env, target),
    ownsPull({ url, number }) {
      const target = pullRequestRepo(url)
      // The identity check of closing issue references also knows local mirrors.
      return (
        target !== null &&
        this.issueNumber({
          id: String(number),
          url: `${new URL(url).origin}/${target.repo}/issues/${number}`,
        }) === number
      )
    },
    pullRef: (number) => `refs/pull/${number}/head`,
    reviewComments: (pull) => hostComments(root, env, pull),
    observe: (url) => observeHost(root, env, url),
    canWrite: (account, url) => canWrite(root, env, account, url),
    failedChecks: (commit, url) => failedChecks(root, env, commit, url),
    plan: githubPlan(root, env),
  }
}
