// Milestones and issues through GitHub's API. gh has no command for milestones, and its command for
// issues names a milestone by title, so both use the API with the person's own sign-in.
import { execFileSync } from 'node:child_process'
import { program } from '../shared/program.js'
import { type HostItem, type HostText, hostItem, notFound, type PlanHost } from './plan-host.js'

interface RawItem {
  number?: number
  title?: string
  body?: string | null
  description?: string | null
  html_url?: string
}
type Node = Omit<RawItem, 'html_url'> & { url?: string }
type Page = { [field in 'milestones' | 'issues']?: { nodes: Node[] } }

const MILESTONES = `query($owner: String!, $name: String!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    milestones(first: 100, after: $endCursor) {
      nodes { number title description url }
      pageInfo { hasNextPage endCursor }
    }
  }
}`
const ISSUES = `query($owner: String!, $name: String!, $number: Int!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    milestone(number: $number) {
      issues(first: 100, after: $endCursor) {
        nodes { number title body url }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`

const RECENT = `query($owner: String!, $name: String!, $since: DateTime!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    issues(first: 100, after: $endCursor, filterBy: {since: $since}) {
      nodes { number title body url }
      pageInfo { hasNextPage endCursor }
    }
  }
}`

const item = (raw: RawItem): HostItem =>
  hostItem({ ...raw, body: raw.body ?? raw.description, url: raw.html_url })

/** The milestones and issues of the repository of this checkout. */
export function githubPlan(root: string, env: NodeJS.ProcessEnv): PlanHost {
  const gh = (args: string[], input?: object) =>
    execFileSync(program('gh', env), args, {
      cwd: root,
      // The plan belongs to this checkout's repository, whatever the shell was pointed at.
      env: { ...env, GH_REPO: undefined },
      timeout: 30_000,
      encoding: 'utf8',
      stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      ...(input ? { input: JSON.stringify(input) } : {}),
    }).trim()
  let known: { url: string; public: boolean } | undefined
  const project = () => {
    if (known) return known
    const { url, visibility } = JSON.parse(gh(['repo', 'view', '--json', 'url,visibility']))
    // A visibility that cannot be read is told as public, which is the one that needs the warning.
    known = { url: new URL(url).href, public: !['PRIVATE', 'INTERNAL'].includes(visibility) }
    return known
  }
  const api = (suffix: string, options: string[], input?: object) => {
    const { hostname, pathname } = new URL(project().url)
    return JSON.parse(
      gh(
        [
          'api',
          `repos${pathname.replace(/\/$/, '')}/${suffix}`,
          '--hostname',
          hostname,
          ...options,
          ...(input ? ['--input', '-'] : []),
        ],
        input,
      ),
    )
  }
  // The REST lists leave out a new item for some seconds, and a retry in that time would create it
  // again. GraphQL shows it at once.
  const list = (field: 'milestones' | 'issues', query: string, variables: string[] = []) => {
    const { hostname, pathname } = new URL(project().url)
    const [owner, name] = pathname.split('/').filter(Boolean)
    const pages = JSON.parse(
      gh([
        'api',
        'graphql',
        '--hostname',
        hostname,
        '--paginate',
        '--slurp',
        '-f',
        `owner=${owner}`,
        '-f',
        `name=${name}`,
        ...variables,
        '-f',
        `query=${query}`,
      ]),
    ) as { data: { repository: Page & { milestone?: Page | null } } }[]
    return pages.flatMap(({ data: { repository } }) =>
      ((repository.milestone ?? repository)[field]?.nodes ?? []).map((node) =>
        hostItem({ ...node, body: node.body ?? node.description }),
      ),
    )
  }
  const send = (method: 'POST' | 'PATCH', suffix: string, input: object) =>
    item(api(suffix, ['--method', method], input))
  const milestone = ({ title, body }: HostText) => ({ title, description: body })
  return {
    project,
    milestones: () => list('milestones', MILESTONES),
    createMilestone: (text) => send('POST', 'milestones', milestone(text)),
    updateMilestone(number, text) {
      send('PATCH', `milestones/${number}`, milestone(text))
    },
    milestoneIssues: (number) => list('issues', ISSUES, ['-F', `number=${number}`]),
    issue(number) {
      try {
        return item(api(`issues/${number}`, []))
      } catch (error) {
        if (notFound(error)) return null
        throw error
      }
    },
    createIssue: (text) => send('POST', 'issues', text),
    issuesSince: (moment) => list('issues', RECENT, ['-f', `since=${moment.toISOString()}`]),
    updateIssue(number, { title, body }) {
      send('PATCH', `issues/${number}`, { title, body })
    },
  }
}
