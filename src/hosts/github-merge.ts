// Merging on GitHub (#646). It reads why the host would refuse before it asks, because the token of an
// administrator can merge around a rule that the host only warns about.
import { CliError, EXIT } from '../shared/errors.js'
import type { CodeHost, MergeMethod, MergeStanding } from './types.js'
import { pullRequestRepo } from './types.js'

type Call = (args: string[], timeout?: number) => string
const TIMEOUT = 30_000

interface Rule {
  type: string
  parameters?: {
    required_status_checks?: { context: string }[]
    required_approving_review_count?: number
    require_code_owner_review?: boolean
    required_review_thread_resolution?: boolean
  }
}
interface RawPull {
  id: string
  state: string
  isDraft: boolean
  headRefOid: string
  baseRefName: string
  mergeable: string
  mergeStateStatus: string
  reviewDecision: string | null
  isInMergeQueue: boolean
  isMergeQueueEnabled: boolean
}

const PULL = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      id state isDraft headRefOid baseRefName mergeable mergeStateStatus reviewDecision
      isInMergeQueue isMergeQueueEnabled
    }
  }
}`
const REPOSITORY = `query($owner: String!, $name: String!, $branch: String!) {
  repository(owner: $owner, name: $name) {
    squashMergeAllowed mergeCommitAllowed rebaseMergeAllowed viewerDefaultMergeMethod
    mergeQueue(branch: $branch) { id }
  }
}`
const ENQUEUE = `mutation($id: ID!, $head: GitObjectID!) {
  enqueuePullRequest(input: { pullRequestId: $id, expectedHeadOid: $head }) {
    mergeQueueEntry { id }
  }
}`

const METHODS: Record<string, MergeMethod> = { SQUASH: 'squash', MERGE: 'merge', REBASE: 'rebase' }
/** A head without a problem. Unstable is a check that the repository does not require. */
const CLEAR = ['CLEAN', 'HAS_HOOKS', 'UNSTABLE']
/** The rules that a pull request can fail without its review or its checks saying so. */
const OTHER: Record<string, string> = {
  required_signatures: 'signed commits',
  required_deployments: 'a deployment before the merge',
  required_linear_history: 'a history without merge commits',
  code_scanning: 'the results of a code scan',
  code_quality: 'the results of a quality scan',
  workflows: 'a workflow of the organization',
}

/**
 * What GitHub asks for before a merge, how a pull request stands against it, and the merge itself.
 */
export function githubMerge(
  call: Call,
  link: () => string | null,
): Pick<CodeHost, 'mergeRules' | 'mergeStanding' | 'mergeChange'> {
  const placeOf = (url: string) => {
    const target = pullRequestRepo(url)
    const number = Number(/\/pull\/(\d+)/.exec(url)?.[1])
    const [owner = '', name = ''] = target?.repo.split('/') ?? []
    if (!target || !number) throw new Error('The pull request has no readable address.')
    return { ...target, owner, name, number }
  }
  const graphql = <T>(
    hostname: string,
    query: string,
    text: Record<string, string>,
    numbers: Record<string, number> = {},
  ): T => {
    const answer = JSON.parse(
      call(
        [
          ...['api', 'graphql', '--hostname', hostname, '-f', `query=${query}`],
          ...Object.entries(text).flatMap(([key, value]) => ['-f', `${key}=${value}`]),
          ...Object.entries(numbers).flatMap(([key, value]) => ['-F', `${key}=${value}`]),
        ],
        TIMEOUT,
      ),
    ) as { data?: T }
    if (!answer.data) throw new Error('GitHub answered without data.')
    return answer.data
  }
  /** Reads something that a branch can lack. What cannot be read is never taken for none (#705). */
  const orNone = <T>(branch: string, none: T, read: () => T): T => {
    try {
      return read()
    } catch (error) {
      const said = String((error as { stderr?: unknown })?.stderr ?? '').trim()
      // A plan without rules for private repositories says so instead of giving an empty list.
      if (/HTTP 403/.test(said) && /upgrade to github/i.test(said)) return none
      throw new CliError(
        `The rules of ${branch} could not be read: ${said.split('\n').at(-1) || 'GitHub gave no reason'}`,
        EXIT.refused,
        'check that gh can read the repository, and try again.',
      )
    }
  }
  /** Rules can come from the repository or from its organization, and anybody who reads it sees them. */
  const rulesOf = (repo: string, hostname: string, branch: string): Rule[] =>
    orNone(branch, [], () =>
      (
        JSON.parse(
          call(
            [
              ...['api', `repos/${repo}/rules/branches/${encodeURIComponent(branch)}`],
              ...['--hostname', hostname, '--paginate', '--slurp'],
            ],
            TIMEOUT,
          ),
        ) as Rule[][]
      ).flat(),
    )
  /** The older protection of a branch. Its other rules need an administrator, and these do not. */
  const protectedChecks = (repo: string, hostname: string, branch: string): string[] =>
    orNone(branch, [], () => {
      const { protection } = JSON.parse(
        call(
          ['api', `repos/${repo}/branches/${encodeURIComponent(branch)}`, '--hostname', hostname],
          TIMEOUT,
        ),
      ) as { protection?: { required_status_checks?: { contexts?: string[] } } }
      return protection?.required_status_checks?.contexts ?? []
    })
  const pullOf = (url: string) => {
    const place = placeOf(url)
    const { owner, name, number, hostname } = place
    const { repository } = graphql<{ repository: { pullRequest: RawPull | null } }>(
      hostname,
      PULL,
      { owner, name },
      { number },
    )
    if (!repository.pullRequest) throw new Error('GitHub returned no pull request.')
    return { ...place, pull: repository.pullRequest }
  }
  /** What a person has to look for when the host only says that it is blocked. */
  const ruleOf = (repo: string, hostname: string, pull: RawPull): string => {
    if (pull.reviewDecision === 'CHANGES_REQUESTED') return 'a reviewer asked for changes'
    let rules: Rule[] = []
    try {
      rules = rulesOf(repo, hostname, pull.baseRefName)
    } catch {
      // It is blocked already, and this only puts the reason in better words.
    }
    const owners = rules.some(({ parameters }) => parameters?.require_code_owner_review)
    if (pull.reviewDecision === 'REVIEW_REQUIRED')
      return owners
        ? 'it needs an approving review, also of a code owner'
        : 'it needs an approving review, which can be of a code owner'
    const named = rules.flatMap(({ type, parameters }) => [
      ...(parameters?.required_review_thread_resolution ? ['every conversation resolved'] : []),
      ...(OTHER[type] ? [OTHER[type]] : []),
    ])
    return named.length
      ? `${pull.baseRefName} asks for ${[...new Set(named)].join(', ')}`
      : `a rule of ${pull.baseRefName} blocks it, and the host does not say which one`
  }
  const gateOf = (pull: RawPull): MergeStanding['gate'] => {
    const { mergeStateStatus: status, reviewDecision } = pull
    if (status === 'DIRTY' || pull.mergeable === 'CONFLICTING') return 'conflict'
    if (reviewDecision === 'CHANGES_REQUESTED' || reviewDecision === 'REVIEW_REQUIRED')
      return 'blocked'
    // With a queue, every pull request that is not in it reads as blocked. The host checks its rules
    // again when it is asked for a place, and refuses without one.
    if (pull.isMergeQueueEnabled) return pull.mergeable === 'UNKNOWN' ? 'waiting' : 'clear'
    if (CLEAR.includes(status)) return 'clear'
    if (status === 'BEHIND') return 'behind'
    return status === 'BLOCKED' ? 'blocked' : 'waiting'
  }
  return {
    mergeRules(branch) {
      const target = pullRequestRepo(`${link() ?? ''}/pull/1`)
      if (!target) throw new Error('The repository has no readable address.')
      const { repo, hostname } = target
      const [owner = '', name = ''] = repo.split('/')
      const { repository } = graphql<{
        repository: {
          squashMergeAllowed: boolean
          mergeCommitAllowed: boolean
          rebaseMergeAllowed: boolean
          viewerDefaultMergeMethod: string
          mergeQueue: { id: string } | null
        }
      }>(hostname, REPOSITORY, { owner, name, branch })
      return {
        checks: [
          ...new Set([
            ...rulesOf(repo, hostname, branch).flatMap(({ parameters }) =>
              (parameters?.required_status_checks ?? []).map(({ context }) => context),
            ),
            ...protectedChecks(repo, hostname, branch),
          ]),
        ],
        methods: [
          ...(repository.squashMergeAllowed ? (['squash'] as const) : []),
          ...(repository.mergeCommitAllowed ? (['merge'] as const) : []),
          ...(repository.rebaseMergeAllowed ? (['rebase'] as const) : []),
        ],
        usual: METHODS[repository.viewerDefaultMergeMethod] ?? null,
        queue: repository.mergeQueue !== null,
      }
    },
    mergeStanding(url) {
      const { repo, hostname, pull } = pullOf(url)
      const gate = gateOf(pull)
      return {
        state: pull.state,
        head: pull.headRefOid,
        base: pull.baseRefName,
        draft: pull.isDraft,
        gate,
        ...(gate === 'blocked' ? { rule: ruleOf(repo, hostname, pull) } : {}),
        queued: pull.isInMergeQueue,
      }
    },
    mergeChange({ url, head, method, queue }) {
      if (queue) {
        const { hostname, pull } = pullOf(url)
        graphql(hostname, ENQUEUE, { id: pull.id, head })
        return
      }
      const { repo, hostname, number } = placeOf(url)
      call(
        [
          ...['api', `repos/${repo}/pulls/${number}/merge`, '--hostname', hostname],
          ...['--method', 'PUT', '-f', `sha=${head}`, '-f', `merge_method=${method}`],
        ],
        TIMEOUT,
      )
    },
  }
}
