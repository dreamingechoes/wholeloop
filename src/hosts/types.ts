// The loop speaks in recorded change requests and evidence, independent of the host CLI.
import type { mergeMethod } from '../contracts/policy.js'
import type { hostCheck, hostComment, prObservation } from '../contracts/review.js'
import type { Value } from '../contracts/schema.js'
import type { PlanHost } from './plan-host.js'

export type HostId = 'github' | 'gitlab'
export type HostComment = Value<typeof hostComment>
export type HostCheck = Value<typeof hostCheck>
export type PrObservation = Value<typeof prObservation>

/** Whether it is a draft is only read, because a record that kept it would change with each mark. */
export type Observed = PrObservation & { draft?: boolean }

export interface HostPull {
  number: number
  url: string
  title: string
  body: string
  state: string
  headRefOid: string
  isDraft?: boolean
  baseRefOid?: string
  baseRefName?: string
  headRefName?: string
  reviewDecision?: string
  closingIssuesReferences?: { number?: number; url?: string }[]
}

export interface ChangeView extends HostPull {
  mergedAt: string | null
  mergeCommit: { oid: string } | null
  mergeable?: string
}

export interface ChangeSummary {
  url: string
  number: number
  isDraft?: boolean
  body?: string
}

interface ChangeDraft {
  branch: string
  base: string
  title: string
  bodyFile: string
  draft: boolean
  integration?: boolean
}

export interface HostIssue {
  number: number
  title: string
  body?: string
  url?: string
  labels?: { name: string }[]
  /** The account that opened it. */
  author?: string
}

export type DeploymentState = 'pending' | 'failed' | 'completed' | 'absent' | 'unknown'
export interface Deployment {
  commit: string
  state: DeploymentState
  contexts: string[]
}

export type Preview =
  | { state: 'ready'; origin: string }
  | { state: 'pending'; checks?: string[] }
  | { state: 'absent' | 'unknown' }

export type MergeMethod = Value<typeof mergeMethod>
/** How a repository merges, as far as somebody who can read it is told. */
export interface MergeRules {
  /** The names of the checks that the branch requires. */
  checks: string[]
  /** What the host accepts, and the one that it offers first. */
  methods: MergeMethod[]
  usual: MergeMethod | null
  /** Changes enter a queue of the host, which merges them. */
  queue: boolean
}
/** What the host says now of the merge of a change request. */
export interface MergeStanding {
  state: string
  head: string
  base: string
  draft: boolean
  /** Waiting is a host that has not worked it out, and blocked is a rule of the repository. */
  gate: 'clear' | 'waiting' | 'conflict' | 'behind' | 'blocked'
  /** The rule that blocks it, in words. */
  rule?: string
  /** It has a place in the queue of the host. */
  queued: boolean
}

export interface CodeHost {
  id: HostId
  cli: string
  change: string
  integration: boolean
  requireAuth(): void
  signedIn(): boolean
  repositoryLink(): string | null
  issueNumber(item: { id: string; url: string }): number | null
  templateFiles(checkout: string): string[]
  readIssue(number: number): { issue: HostIssue } | { problem: string }
  listOpen(branch: string, base?: string): ChangeSummary[]
  create(request: ChangeDraft): { url: string; number: number }
  editBody(number: number, file: string, timeout?: number): void
  ready(number: number): void
  view<K extends keyof ChangeView>(
    target: string,
    fields: readonly K[],
    timeout?: number,
  ): Pick<ChangeView, K>
  merge(reference: {
    number: number
    url: string
  }): Pick<
    ChangeView,
    'state' | 'title' | 'url' | 'mergedAt' | 'mergeCommit' | 'body' | 'headRefOid'
  >
  mergeRules(branch: string): MergeRules
  mergeStanding(url: string): MergeStanding
  /**
   * Merges one head, or gives it a place in the queue, and nothing else: the host refuses when the head
   * has moved. It never asks for the rights of an administrator.
   */
  mergeChange(request: { url: string; head: string; method: MergeMethod; queue: boolean }): void
  closeDraftCommand(url: string): string
  comment(url: string, body: { text: string } | { file: string }): void
  commitChecks(commit: string, url: string, deadline: number): Deployment
  preview(url: string, head: string, site: string, deadline: number): Preview
  /** A change request by its number, its link or the branch that it comes from. */
  reviewPull(target: string): HostPull
  /** Whether a change request belongs to the repository of this checkout. */
  ownsPull(pull: HostPull): boolean
  /** Where the host publishes the head of a change request, also one from a fork. */
  pullRef(number: number): string
  reviewComments(pull: HostPull): HostComment[]
  observe(url: string): Observed
  /** Whether an account can write to the repository of a change request or an issue. Bots and unknown accounts cannot. */
  canWrite(account: string, url: string): boolean
  /** The names of the checks that failed on a commit, or none when the host has no answer. */
  failedChecks(commit: string, url: string): string[]
  plan: PlanHost
}

/** One word for all the checks. One that failed weighs more than those that still run. */
export const ciOf = (checks: readonly HostCheck[]): PrObservation['ci'] => {
  const has = (...buckets: string[]) => checks.some(({ bucket }) => buckets.includes(bucket))
  return has('fail', 'cancel')
    ? 'failed'
    : has('pending')
      ? 'pending'
      : checks.length
        ? 'passed'
        : 'none'
}

/** A repository that requires no check would never have a red one, so there every check counts. */
export function countingChecks<T extends Pick<HostCheck, 'required'>>(checks: readonly T[]): T[] {
  const required = checks.filter((check) => check.required)
  return required.length ? required : [...checks]
}

/** The state of the checks of a pull request, without the ones that nobody has to wait for. */
export const countedCi = (checks: readonly HostCheck[]) => ciOf(countingChecks(checks))

/** Whether a value of a host is a whole commit id, before it reaches a Git command. */
export const commitId = (value: unknown): value is string =>
  typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(value)

/** The repository of a pull request of GitHub, or null for any other address. */
export function pullRequestRepo(pr: string): { repo: string; hostname: string } | null {
  try {
    const url = new URL(pr)
    const repo = /^\/([\w.-]+\/[\w.-]+)\/pull\/\d+\/?$/.exec(url.pathname)?.[1]
    return repo && /^https?:$/.test(url.protocol) ? { repo, hostname: url.hostname } : null
  } catch {
    return null
  }
}
