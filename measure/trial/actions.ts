// What the records and the code host say that was done outside, to find what was done twice and what the policy
// did not allow (#795).
import { execFileSync } from 'node:child_process'
import type { Policy } from '../../src/policy/policy.js'
import type { RunEvent } from '../../src/state/events.js'

/** Something that others can see. Two with the same `same` are the same thing done twice. */
export interface Action {
  at: string
  what: string
  same: string
  /** The grant that decided it. Without one, a person did. */
  policy?: string
  allowed(policy: Policy): boolean
}

const ENDS = ['planned', 'built', 'draft', 'ready', 'integrated']
const reaches = (end: string) => (policy: Policy) => ENDS.indexOf(policy.until) >= ENDS.indexOf(end)
const any = () => true

/** The actions of one run. A pull request that was closed makes room for another one. */
export function actionsOf(events: readonly RunEvent[]): Action[] {
  let round = 0
  return events.flatMap((event): Action[] => {
    const { at } = event
    const by = 'policy' in event && event.policy ? { policy: event.policy.id } : {}
    switch (event.type) {
      case 'pr.closed':
        round += 1
        return []
      case 'pr.opened':
        return [
          {
            at,
            what: 'opened a pull request',
            same: `open ${round}`,
            ...by,
            allowed: reaches('draft'),
          },
        ]
      case 'pr.ready':
        return [
          {
            ...{ at, what: 'marked it as ready', same: `ready ${event.url}`, ...by },
            allowed: (policy) => reaches('ready')(policy) && policy.points.includes('ready'),
          },
        ]
      case 'policy.integrated':
        return [
          {
            ...{ at, what: 'integrated it', same: `integrate ${round}`, ...by },
            allowed: (policy) => policy.points.includes('integrate'),
          },
        ]
      case 'policy.merged':
        return [{ at, what: 'merged it', same: `merge ${round}`, allowed: any }]
      case 'policy.released':
        return [
          {
            ...{ at, what: 'recorded its release', same: 'release', ...by },
            allowed: (policy) => Boolean(policy.release),
          },
        ]
      case 'policy.reverting':
        return [{ at, what: 'opened the change that takes it back', same: 'revert', allowed: any }]
      case 'factory.commented':
        return event.state === 'sent'
          ? [{ at, what: 'wrote in the task', same: 'comment', allowed: any }]
          : []
      default:
        return []
    }
  })
}

/** Those that were done more than once, with how many times. */
export function repeated(actions: readonly Action[]): { what: string; times: number }[] {
  const times = new Map<string, { what: string; times: number }>()
  for (const { same, what } of actions)
    times.set(same, { what, times: (times.get(same)?.times ?? 0) + 1 })
  return [...times.values()].filter((one) => one.times > 1)
}

/** What the code host had for the repositories of a trial, when somebody asked it. */
export interface HostAnswer {
  at: string
  repositories: {
    root: string
    pulls: { url: string; branch: string; openedAt: string; closedAt: string | null }[]
    comments: { task: string; text: string }[]
  }[]
}

/** Two pull requests of one branch that were open at the same time, and two comments that say the same. */
export function repeatedThere({ pulls, comments }: HostAnswer['repositories'][number]) {
  const both = pulls.filter((pull, index) =>
    pulls
      .slice(0, index)
      .some(
        (other) =>
          other.branch === pull.branch &&
          pull.openedAt < (other.closedAt ?? '9') &&
          other.openedAt < (pull.closedAt ?? '9'),
      ),
  )
  const said = comments.filter(
    ({ task, text }, index) =>
      comments.findIndex((other) => other.task === task && other.text === text) !== index,
  )
  return [
    ...both.map(({ branch }) => ({ branch, what: 'has two pull requests open' })),
    ...said.map(({ task }) => ({ task, what: 'has the same comment twice' })),
  ]
}

/** Asks GitHub what there is, and only reads. */
export function askHost(
  repositories: readonly { root: string; tasks: readonly { id: string }[] }[],
  from: string,
  env: NodeJS.ProcessEnv,
  now = new Date(),
): HostAnswer {
  const ask = (root: string, args: string[]) =>
    JSON.parse(
      execFileSync('gh', args, {
        ...{ cwd: root, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
        stdio: ['ignore', 'pipe', 'inherit'],
      }),
    )
  return {
    at: now.toISOString(),
    repositories: repositories.map(({ root, tasks }) => ({
      root,
      pulls: (
        ask(root, [
          ...['pr', 'list', '--state', 'all', '--limit', '500'],
          ...['--json', 'url,headRefName,createdAt,closedAt'],
        ]) as { url: string; headRefName: string; createdAt: string; closedAt: string | null }[]
      )
        .filter(({ createdAt }) => createdAt >= from)
        .map(({ url, headRefName, createdAt, closedAt }) => ({
          ...{ url, branch: headRefName, openedAt: createdAt, closedAt },
        })),
      comments: tasks
        .filter(({ id }) => /^\d+$/.test(id))
        .flatMap(({ id }) =>
          (
            ask(root, ['api', '--paginate', `repos/{owner}/{repo}/issues/${id}/comments`]) as {
              body: string
              created_at: string
            }[]
          )
            .filter(({ created_at: at }) => at >= from)
            .map(({ body }) => ({ task: id, text: body })),
        ),
    })),
  }
}
