// Translate GitLab's project-scoped API into the loop's change and evidence contracts.
// Explicit project paths and CLI sign-in keep credentials and host selection out of the store.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CliError, EXIT } from '../cli/errors.js'
import { parseIssue } from '../plan/naming.js'
import { repositoryEntries } from '../rules/files.js'
import { fetchBranch, git, validBranchName } from '../shared/git.js'
import { shellWord } from '../shared/shell.js'
import { webUrl } from '../shared/web-url.js'
import { gitlabPlan } from './gitlab-plan.js'
import type { RepositoryAddress } from './remote.js'
import {
  type ChangeView,
  type CodeHost,
  commitId,
  type Deployment,
  type HostIssue,
} from './types.js'

interface MergeRequest {
  iid: number
  web_url: string
  title: string
  description: string | null
  state: 'opened' | 'closed' | 'merged' | 'locked'
  draft?: boolean
  work_in_progress?: boolean
  merged_at: string | null
  merge_commit_sha: string | null
  squash_commit_sha?: string | null
  merged_commit_sha?: string | null
  sha: string
  source_branch: string
  target_branch: string
  source_project_id?: number
  target_project_id?: number
  diff_refs?: { base_sha?: string; head_sha?: string }
  detailed_merge_status?: string
}

const DRAFT = /^(?:Draft:|WIP:|\[Draft\]|\[WIP\]|\(Draft\)|\(WIP\))\s*/i
const pending = new Set([
  'created',
  'waiting_for_resource',
  'preparing',
  'waiting_for_callback',
  'pending',
  'running',
  'canceling',
  'scheduled',
  'manual',
])
const failed = new Set(['failed', 'canceled'])
const complete = new Set(['success', 'skipped'])

function asView(mr: MergeRequest): ChangeView {
  const merge = mr.merged_commit_sha ?? mr.merge_commit_sha ?? mr.squash_commit_sha
  return {
    number: mr.iid,
    url: mr.web_url,
    title: mr.title,
    body: mr.description ?? '',
    state: mr.state === 'opened' ? 'OPEN' : mr.state.toUpperCase(),
    isDraft: mr.draft ?? mr.work_in_progress ?? DRAFT.test(mr.title),
    mergedAt: mr.merged_at,
    mergeCommit: merge ? { oid: merge } : null,
    headRefOid: mr.diff_refs?.head_sha ?? mr.sha,
    baseRefOid: mr.diff_refs?.base_sha,
    headRefName: mr.source_branch,
    baseRefName: mr.target_branch,
    mergeable: mr.detailed_merge_status === 'conflict' ? 'CONFLICTING' : 'UNKNOWN',
  }
}

function needsGitHub(feature: string): never {
  throw new CliError(
    `${feature} needs GitHub for now.`,
    EXIT.refused,
    'use the code host to handle this step personally.',
  )
}

export function gitlab(
  root: string,
  env: NodeJS.ProcessEnv,
  address: RepositoryAddress | null,
): CodeHost {
  const host = address?.hostname ?? 'gitlab.com'
  const repositoryLink = address ? `${address.origin}/${address.project}` : null
  const project = address ? `projects/${encodeURIComponent(address.project)}` : null
  const call = (args: string[], input?: object, timeout = 30_000) =>
    execFileSync('glab', args, {
      cwd: root,
      // HTTP debugging prints credentials. The caller only needs the parsed response.
      env: { ...env, GLAB_DEBUG_HTTP: undefined },
      timeout,
      encoding: 'utf8',
      stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      ...(input ? { input: JSON.stringify(input) } : {}),
    }).trim()
  const endpoint = (suffix: string) => {
    if (!project)
      throw new CliError(
        'GitLab needs a readable origin project.',
        EXIT.refused,
        'check the repository origin.',
      )
    return suffix ? `${project}/${suffix}` : project
  }
  const api = <T>(
    suffix: string,
    options: { method?: string; input?: object; timeout?: number } = {},
  ): T =>
    JSON.parse(
      call(
        [
          'api',
          endpoint(suffix),
          '--hostname',
          host,
          ...(options.method ? ['--method', options.method] : []),
          ...(options.input ? ['--input', '-'] : []),
        ],
        options.input,
        options.timeout,
      ),
    ) as T
  // NDJSON makes pagination unambiguous. Every result is read before a decision is recorded.
  const list = <T>(suffix: string, timeout?: number): T[] =>
    call(
      ['api', endpoint(suffix), '--hostname', host, '--paginate', '--output', 'ndjson'],
      undefined,
      timeout,
    )
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as T)
  const numberOf = (target: string) => {
    if (/^[1-9]\d*$/.test(target)) return Number(target)
    const url = webUrl(target)
    const match = url && /^(.*)\/-\/merge_requests\/([1-9]\d*)\/?$/.exec(url.pathname)
    if (!match || url?.host !== host || match[1] !== `/${address?.project}`)
      throw new CliError(
        'The merge request does not belong to this GitLab project.',
        EXIT.refused,
        'check the repository origin and recorded merge request.',
      )
    return Number(match[2])
  }
  const mrPath = (target: string) => `merge_requests/${numberOf(target)}`
  const read = (target: string, timeout?: number) => {
    const mr = api<MergeRequest>(mrPath(target), { timeout })
    if (numberOf(mr.web_url) !== mr.iid || mr.iid !== numberOf(target))
      throw new Error('GitLab returned a different merge request')
    return mr
  }
  const auth = (timeout?: number) =>
    call(['auth', 'status', '--hostname', host], undefined, timeout)
  const timeLeft = (deadline: number) => {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw new Error('Host read reached its deadline')
    return Math.min(8000, remaining)
  }
  return {
    id: 'gitlab',
    cli: 'glab',
    change: 'merge request',
    hostedReview: false,
    integration: false,
    requireAuth() {
      try {
        auth()
      } catch (error) {
        const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
        throw new CliError(
          missing ? 'The GitLab CLI (glab) is not installed.' : 'glab is not signed in.',
          EXIT.refused,
          missing
            ? 'ask the person to install glab and sign in.'
            : 'ask the person to sign in with glab.',
        )
      }
    },
    signedIn() {
      try {
        auth(8000)
        return true
      } catch {
        return false
      }
    },
    repositoryLink: () => repositoryLink,
    plan: gitlabPlan({ api, list }),
    issueNumber(item) {
      const url = webUrl(item.url)
      const match = url && /^(.*)\/-\/issues\/([1-9]\d*)\/?$/.exec(url.pathname)
      if (
        !address ||
        !match ||
        url?.host !== address.hostname ||
        match[1] !== `/${address.project}`
      )
        return null
      const issue = parseIssue(match[2] ?? '')
      const id = parseIssue(item.id)
      return issue && Number.isSafeInteger(issue) && (id === null || id === issue) ? issue : null
    },
    templateFiles(checkout) {
      const dir = '.gitlab/merge_request_templates'
      return repositoryEntries(checkout, dir)
        .filter((name) => /\.md$/i.test(name))
        .map((name) => join(dir, name))
    },
    readIssue(number) {
      try {
        const raw = api<{
          iid: number
          title: string
          description?: string
          labels?: string[]
          web_url?: string
        }>(`issues/${number}`)
        const issue: HostIssue = {
          number: raw.iid,
          title: raw.title,
          body: raw.description,
          url: raw.web_url,
          labels: raw.labels?.map((name) => ({ name })),
        }
        issue.title.trim()
        return { issue }
      } catch (error) {
        return {
          problem:
            (error as NodeJS.ErrnoException).code === 'ENOENT'
              ? 'the GitLab CLI (glab) is not installed'
              : 'glab could not read it',
        }
      }
    },
    listOpen(branch, base) {
      const query = new URLSearchParams({
        state: 'opened',
        scope: 'all',
        source_branch: branch,
        ...(base ? { target_branch: base } : {}),
      })
      return list<MergeRequest>(`merge_requests?${query}`)
        .filter((mr) => mr.source_project_id === mr.target_project_id)
        .map((mr) => {
          if (
            numberOf(mr.web_url) !== mr.iid ||
            mr.source_branch !== branch ||
            (base && mr.target_branch !== base)
          )
            throw new Error('GitLab returned a different merge request')
          return asView(mr)
        })
    },
    create({ branch, base, title, bodyFile, draft }) {
      const mr = api<MergeRequest>('merge_requests', {
        method: 'POST',
        input: {
          source_branch: branch,
          target_branch: base,
          title: draft ? `Draft: ${title}` : title,
          description: readFileSync(bodyFile, 'utf8'),
        },
      })
      if (numberOf(mr.web_url) !== mr.iid)
        throw new Error('GitLab returned a different merge request')
      return { url: mr.web_url, number: mr.iid }
    },
    editBody(number, file, timeout) {
      api(mrPath(String(number)), {
        method: 'PUT',
        input: { description: readFileSync(file, 'utf8') },
        timeout,
      })
    },
    ready(number) {
      const mr = read(String(number))
      if (mr.state !== 'opened') throw new Error('The merge request is no longer open')
      if (DRAFT.test(mr.title)) {
        const updated = api<MergeRequest>(mrPath(String(number)), {
          method: 'PUT',
          input: { title: mr.title.replace(DRAFT, '') },
        })
        if (asView(updated).isDraft)
          throw new Error('GitLab still reports the merge request as a draft')
      } else if (mr.draft ?? mr.work_in_progress)
        throw new Error('Cannot remove the draft marker from the merge request title')
    },
    view<K extends keyof ChangeView>(target: string, fields: readonly K[], timeout?: number) {
      const view = asView(read(target, timeout))
      return Object.fromEntries(fields.map((field) => [field, view[field]])) as Pick<ChangeView, K>
    },
    merge(reference) {
      const view = asView(read(reference.url))
      // A fast-forward may have no separate merge commit. Only use the recorded head if
      // the fetched target still points exactly to it; ancestry alone does not pin the merge.
      if (
        view.state === 'MERGED' &&
        !view.mergeCommit &&
        commitId(view.headRefOid) &&
        view.baseRefName &&
        validBranchName(root, view.baseRefName) === view.baseRefName &&
        fetchBranch(root, view.baseRefName).ok
      ) {
        try {
          if (
            git(root, ['rev-parse', `refs/remotes/origin/${view.baseRefName}`]) === view.headRefOid
          )
            view.mergeCommit = { oid: view.headRefOid }
        } catch {
          // Unavailable evidence stays unavailable, so release refuses it.
        }
      }
      return view
    },
    closeDraftCommand(url) {
      return `glab mr close ${numberOf(url)} --repo ${shellWord(repositoryLink ?? '')}`
    },
    comment(url, body) {
      api(`${mrPath(url)}/notes`, {
        method: 'POST',
        input: { body: 'text' in body ? body.text : readFileSync(body.file, 'utf8') },
      })
    },
    commitChecks(commit, url, deadline): Deployment {
      const result = (state: Deployment['state'], contexts: string[] = []) => ({
        commit,
        state,
        contexts,
      })
      try {
        numberOf(url)
        const pipelines = list<{ id: number; sha: string; status: string }>(
          `pipelines?sha=${encodeURIComponent(commit)}`,
          timeLeft(deadline),
        )
        if (pipelines.some(({ sha }) => sha !== commit)) return result('unknown')
        const contexts = (states: Set<string>) =>
          pipelines.filter(({ status }) => states.has(status)).map(({ id }) => `Pipeline ${id}`)
        if (pipelines.some(({ status }) => pending.has(status)))
          return result('pending', contexts(pending))
        if (pipelines.some(({ status }) => failed.has(status)))
          return result('failed', contexts(failed))
        if (pipelines.some(({ status }) => !complete.has(status))) return result('unknown')
        return result(pipelines.length ? 'completed' : 'absent')
      } catch {
        return result('unknown')
      }
    },
    preview(url, head, site, deadline) {
      try {
        numberOf(url)
        const deployments = list<{
          id: number
          sha: string
          status: string
          environment?: { name?: string; external_url?: string }
        }>('deployments?order_by=id&sort=desc', timeLeft(deadline))
        for (const deployment of deployments
          .filter(({ sha }) => sha === head)
          .sort((a, b) => b.id - a.id)) {
          if (deployment.environment?.name?.toLowerCase() === 'production') continue
          if (pending.has(deployment.status)) return { state: 'pending' }
          const origin = webUrl(deployment.environment?.external_url ?? '')?.origin
          if (deployment.status === 'success' && origin && origin !== site)
            return { state: 'ready', origin }
        }
        return { state: 'absent' }
      } catch {
        return { state: 'unknown' }
      }
    },
    reviewPull: () => needsGitHub('Reviewing a hosted merge request'),
    reviewComments: () => needsGitHub('Reviewing a hosted merge request'),
    observe: () => needsGitHub('Reviewing a hosted merge request with CI and comments'),
  }
}
