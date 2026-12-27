// Translate GitLab's project-scoped API into the loop's change and evidence contracts.
// Explicit project paths and CLI sign-in keep credentials and host selection out of the store.
import { join } from 'node:path'
import { repositoryEntries } from '../rules/files.js'
import { CliError, EXIT } from '../shared/errors.js'
import { parseIssue } from '../shared/issue-number.js'
import { webUrl } from '../shared/web-url.js'
import { gitlabApi } from './gitlab-api.js'
import { gitlabChanges } from './gitlab-changes.js'
import { gitlabChecks } from './gitlab-checks.js'
import { gitlabMerge } from './gitlab-merge.js'
import { gitlabPlan } from './gitlab-plan.js'
import { gitlabReview } from './gitlab-review.js'
import type { RepositoryAddress } from './remote.js'
import type { CodeHost, HostIssue } from './types.js'

/** GitLab as a code host, with the parts of the other files. */
export function gitlab(
  root: string,
  env: NodeJS.ProcessEnv,
  address: RepositoryAddress | null,
): CodeHost {
  const connection = gitlabApi(root, env, address)
  const { api, list, auth, repositoryLink } = connection
  return {
    id: 'gitlab',
    cli: 'glab',
    change: 'merge request',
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
          author?: { username?: string }
        }>(`issues/${number}`)
        const issue: HostIssue = {
          number: raw.iid,
          title: raw.title,
          body: raw.description,
          url: raw.web_url,
          labels: raw.labels?.map((name) => ({ name })),
          author: raw.author?.username,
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
    ...gitlabChanges(root, connection),
    ...gitlabMerge(connection),
    ...gitlabChecks(connection),
    ...gitlabReview(connection),
  }
}
