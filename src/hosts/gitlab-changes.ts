// The merge requests of GitLab: finding, opening, editing and reading them.
import { readFileSync } from 'node:fs'
import { fetchBranch, git, validBranchName } from '../shared/git.js'
import { shellWord } from '../shared/shell.js'
import { asView, DRAFT, type GitlabApi, type MergeRequest } from './gitlab-api.js'
import { type ChangeView, type CodeHost, commitId } from './types.js'

type Changes = Pick<
  CodeHost,
  'listOpen' | 'create' | 'editBody' | 'ready' | 'view' | 'merge' | 'closeDraftCommand' | 'comment'
>

/**
 * The part of the code host that opens, edits and finds merge requests. Those that come from a fork
 * are left out.
 */
export function gitlabChanges(
  root: string,
  { api, list, numberOf, mrPath, read, repositoryLink }: GitlabApi,
): Changes {
  return {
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
  }
}
