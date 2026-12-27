// The API of one GitLab project, called with the CLI that the person signed in with. The project is always
// explicit, and no credential passes through here.
import { execFileSync } from 'node:child_process'
import { CliError, EXIT } from '../shared/errors.js'
import { webUrl } from '../shared/web-url.js'
import type { RepositoryAddress } from './remote.js'
import type { ChangeView } from './types.js'

export interface MergeRequest {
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
  /** The latest pipeline of the merge request. It can be of an earlier commit. */
  head_pipeline?: { id: number; sha: string } | null
}

/** The titles that make a draft in GitLab, where it is only a word before the title. */
export const DRAFT = /^(?:Draft:|WIP:|\[Draft\]|\[WIP\]|\(Draft\)|\(WIP\))\s*/i

/** A merge request in the shape that the rest of `wl` reads. */
export function asView(mr: MergeRequest): ChangeView {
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

export type GitlabApi = ReturnType<typeof gitlabApi>

/**
 * The calls to one project. An origin that is not a project refuses at the first call and not
 * before.
 */
export function gitlabApi(root: string, env: NodeJS.ProcessEnv, address: RepositoryAddress | null) {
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
  return { host, repositoryLink, call, endpoint, api, list, numberOf, mrPath, read, auth }
}
