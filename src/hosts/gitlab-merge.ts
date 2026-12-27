// Merging on GitLab (#646). The host names the rule that stops a merge request, so nothing is guessed.
import { CliError, EXIT } from '../shared/errors.js'
import type { CodeHost, MergeMethod, MergeStanding } from './types.js'

interface Api {
  api<T>(suffix: string, options?: { method?: string; input?: object; timeout?: number }): T
  mrPath(target: string): string
}
interface Project {
  merge_method?: 'merge' | 'rebase_merge' | 'ff'
  squash_option?: 'never' | 'always' | 'default_on' | 'default_off'
  merge_trains_enabled?: boolean
  only_allow_merge_if_pipeline_succeeds?: boolean
}
interface Raw {
  state: string
  title: string
  sha: string
  diff_refs?: { head_sha?: string }
  target_branch: string
  draft?: boolean
  detailed_merge_status?: string
}

const WAITING = [
  ...['approvals_syncing', 'checking', 'preparing', 'unchecked'],
  ...['ci_still_running', 'ci_must_pass'],
]
const RULES: Record<string, string> = {
  discussions_not_resolved: 'every thread has to be resolved',
  jira_association_missing: 'its title or description has to name a task of the tracker',
  merge_request_blocked: 'another merge request goes before it',
  merge_time: 'it cannot be merged before a date',
  not_approved: 'it needs an approval, which can be of a code owner',
  requested_changes: 'a reviewer asked for changes',
  security_policy_pipeline_check: 'a security policy asks for its pipelines',
  security_policy_violations: 'a security policy is not met',
  status_checks_must_pass: 'an external check has to pass',
  locked_paths: 'somebody locked a path that it changes',
  locked_lfs_files: 'somebody locked a file that it changes',
  title_regex: 'its title has not the form that the project asks for',
  commits_status: 'its branch has no commits',
}

/**
 * What GitLab asks for before a merge, how a merge request stands against it, and the merge itself.
 */
export function gitlabMerge({
  api,
  mrPath,
}: Api): Pick<CodeHost, 'mergeRules' | 'mergeStanding' | 'mergeChange'> {
  const gateOf = (status: string | undefined): MergeStanding['gate'] => {
    // A draft is said apart, because wl itself takes the mark away.
    if (status === 'mergeable' || status === 'draft_status') return 'clear'
    if (status === 'conflict') return 'conflict'
    if (status === 'need_rebase') return 'behind'
    return !status || WAITING.includes(status) ? 'waiting' : 'blocked'
  }
  return {
    mergeRules() {
      const project = api<Project>('')
      // Somebody who can only look gets a project without its settings, which is not the same as none.
      if (project.only_allow_merge_if_pipeline_succeeds === undefined)
        throw new CliError(
          'The rules of the project could not be read: GitLab does not show them to this account.',
          EXIT.refused,
          'sign in with an account that can merge, and try again.',
        )
      const { merge_method: method = 'merge', squash_option: squash = 'default_off' } = project
      const plain: MergeMethod = method === 'ff' ? 'rebase' : 'merge'
      const methods: MergeMethod[] = [
        ...(squash === 'never' ? [] : (['squash'] as const)),
        ...(squash === 'always' ? [] : [plain]),
      ]
      return {
        checks: project.only_allow_merge_if_pipeline_succeeds ? ['the pipeline'] : [],
        methods,
        usual: squash === 'always' || squash === 'default_on' ? 'squash' : plain,
        queue: project.merge_trains_enabled === true,
      }
    },
    mergeStanding(url) {
      const mr = api<Raw>(mrPath(url))
      const status = mr.detailed_merge_status
      const gate = gateOf(status)
      let queued = false
      if (mr.state === 'opened')
        try {
          const { status: place } = api<{ status?: string }>(`merge_trains/${mrPath(url)}`)
          queued = ['idle', 'fresh', 'stale', 'merging'].includes(place ?? '')
        } catch {
          // A project without trains, or a merge request that is in none, has no answer here.
        }
      return {
        state: mr.state === 'opened' ? 'OPEN' : mr.state.toUpperCase(),
        head: mr.diff_refs?.head_sha ?? mr.sha,
        base: mr.target_branch,
        draft: mr.draft ?? false,
        gate,
        ...(gate === 'blocked'
          ? { rule: RULES[status ?? ''] ?? `a rule of the project blocks it: ${status}` }
          : {}),
        queued,
      }
    },
    mergeChange({ url, head, method, queue }) {
      const squash = method === 'squash'
      if (queue)
        api(`merge_trains/${mrPath(url)}`, { method: 'POST', input: { sha: head, squash } })
      else api(`${mrPath(url)}/merge`, { method: 'PUT', input: { sha: head, squash } })
    },
  }
}
