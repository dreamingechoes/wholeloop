// Merges what the policy lets wl merge (#646). Every condition is read from the host or from a record in
// the same pass that merges, one change goes at a time, and what is not known is never good enough.

import { loadRun, type RunContext } from '../build/context.js'
import { start } from '../build/start.js'
import type { headlessStop } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { goalGrantProblem } from '../goal/grant.js'
import { hostSilent } from '../hosts/answer.js'
import { hostFor } from '../hosts/index.js'
import { type CodeHost, countedCi, countingChecks } from '../hosts/types.js'
import { askedFor, checkedDiff, reviewedTree } from '../policy/decision.js'
import {
  keptPoints,
  type LaterDecision,
  laterProof,
  mergeMethodFor,
  mergesAlone,
  mergesToday,
} from '../policy/later.js'
import { type Policy, policyForRun } from '../policy/policy.js'
import { feedbackFor, readPrStatus } from '../pr/status.js'
import { pullRequestStop, SETTLES_MS } from '../run/pull-request.js'
import { lostAnswer, onHost, record } from '../seen/record.js'
import { nextUtcDay } from '../shared/clock.js'
import { CliError } from '../shared/errors.js'
import { contains, defaultBranch, fetchBranch, revision, treeOf } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import type { RunState } from '../state/run-state.js'
import { findRun, readableRuns } from '../state/runs.js'
import { appendEvent, readRun } from '../state/store.js'
import { openRuns, standing } from './escalation.js'
import { lastLook } from './last-look.js'
import { cause, type Factory } from './pass.js'
import type { Pulls } from './pulls.js'
import { unsettledChecks } from './settled.js'
import { taskNow } from './task-now.js'

type Stop = Value<typeof headlessStop>
type Place = Pick<Factory, 'root' | 'store' | 'io' | 'usage' | 'notes'>
export type Merge = NonNullable<RunState['policyMerge']>

/** What the host and the records say of one change, before anything is asked of the host. */
type Verdict =
  | { is: 'ready'; policy: LaterDecision; base: string }
  /** It can change by itself, and nobody has to know. */
  | { is: 'waits'; why?: string }
  | { is: 'behind' }
  | { is: 'person'; why: string; next: string; task?: string }

/** The runs that the policy merged. The ones that a person merged are not there. */
export const mergedRuns = (store: string, root: string) =>
  readableRuns(store, root).filter(({ policyMerge }) => policyMerge)

/** Asked of the host, and not yet known to have ended one way or the other. */
const unsettled = (merge: Merge | undefined): merge is Merge =>
  Boolean(merge && !merge.commit && !merge.refused)

const quiet = (io: Io): Io => ({ ...io, unattended: true, out() {}, err() {} })
const short = (commit: string) => commit.slice(0, 7)
const person = (why: string, next: string): Verdict => ({ is: 'person', why, next })

/** The words of the host, without the rest of what its client prints. */
export const hostWords = (error: unknown) =>
  String((error as { stderr?: unknown })?.stderr ?? '')
    .trim()
    .split('\n')
    .at(-1) || cause(error)

/** What somebody reads who only looks at the pull request. */
const mergeComment = ({ id, evidence }: LaterDecision, branch: string) =>
  [
    `Merged into ${branch} by the policy ${id}, with nobody there.`,
    '',
    evidence,
    '',
    'No person read this change before its merge.',
  ].join('\n')

/** Tells a merge in its pull request. One that was interrupted can have told it already. */
function tellMerge(place: Place, run: RunState, url: string, branch: string, again: boolean) {
  const { root, io, notes } = place
  const decision = run.laterDecisions?.find(({ point }) => point === 'merge')
  if (!decision) return
  const host = hostFor(root, io.env, url)
  const text = mergeComment(decision, branch)
  try {
    const [first = text] = text.split('\n')
    if (again && host.reviewComments(host.reviewPull(url)).some(({ body }) => body.includes(first)))
      return
    const refused = lastLook(place, undefined, 'merge comment')
    if (refused) notes.push(`${run.slug}: the merge was not told in ${url}. ${refused}.`)
    else host.comment(url, { text })
  } catch (error) {
    // Without knowing whether it is there, it is not written again.
    notes.push(`${run.slug}: the merge was not told in ${url}: ${hostWords(error)}`)
  }
}

/**
 * Records a merge that the host confirms. Returns false while it does not say the commit. `again` is one
 * that an earlier pass asked for.
 */
function recordMerge(place: Place, run: RunState, again = false): boolean {
  const { root, store, io, usage, notes } = place
  const { policyMerge: merge, pr } = run
  if (!merge || !pr) return false
  const host = hostFor(root, io.env, pr.url)
  const view = host.merge(pr)
  if (view.state !== 'MERGED' || !view.mergeCommit || !view.mergedAt) return false
  const add = (event: Parameters<typeof appendEvent>[3]) => appendEvent(store, run.id, root, event)
  if (view.headRefOid && view.headRefOid !== merge.head) {
    add({
      type: 'policy.not-merged',
      head: merge.head,
      reason: `Somebody merged another commit, ${short(view.headRefOid)}.`,
    })
    record(
      { root, store, run: run.id },
      onHost(
        'merge',
        merge.branch,
        `it was merged with the commit ${short(view.headRefOid)}, and not ${short(merge.head)}`,
      ),
    )
    return true
  }
  // Before the record, because the next pass would not come back for it.
  tellMerge(place, run, pr.url, merge.branch, again)
  fetchBranch(root, merge.branch)
  const commit = view.mergeCommit.oid
  // A queue can merge others in between, so the parent says more than what was read before.
  const parent = merge.method === 'rebase' ? null : revision(root, `${commit}^1`)
  add({ type: 'policy.merged', commit, base: parent ?? merge.base, mergedAt: view.mergedAt })
  record({ root, store, run: run.id }, onHost('merge', merge.branch))
  try {
    // From here every reader of the pull request knows that it is no longer open.
    readPrStatus(loadRun(io, run.slug, usage), io)
  } catch (error) {
    notes.push(`${run.slug}: ${cause(error)}`)
  }
  return true
}

/** Whether one change can be merged now, with the reason when it cannot. */
function judge(
  context: RunContext,
  grant: Policy,
  io: Io,
  { host, branch, now }: { host: CodeHost; branch: string; now: number },
): Verdict {
  const { root, store, run } = context
  const { pr, commit, committedTree: tree, prObservation: seen, slug } = run
  const { merge, review } = policyForRun(grant, run)
  if (!merge || !review || !pr || !commit || !tree || !seen) return { is: 'waits' }
  if (seen.head !== commit || pr.head !== commit || treeOf(root, commit) !== tree)
    return person(
      `Its pull request no longer shows the commit that was reviewed, ${short(commit)}.`,
      `Look at ${pr.url} before it goes on.`,
    )
  if (run.kind !== 'change' || !grant.kinds.includes(run.workType))
    return person(`The policy does not cover ${run.workType} work.`, `Merge ${pr.url} yourself.`)
  const uncovered = run.goalOf?.policy && goalGrantProblem(store, grant, run)
  if (uncovered || !askedFor(run, grant))
    return person(
      uncovered || 'Nobody asked for this change with a task or a goal.',
      `Merge ${pr.url} yourself.`,
    )
  // What it says of its checks comes first, because a host blocks a change that still waits for them.
  const counting = countingChecks(seen.checks)
  const ci = countedCi(seen.checks)
  if (ci === 'pending' || ci === 'failed') return { is: 'waits' }
  if (!counting.some(({ bucket }) => bucket === 'pass')) {
    const pushed = readRun(store, run.id)
      .filter(({ type }) => type === 'pr.opened' || type === 'pr.updated')
      .at(-1)
    if (pushed && now - Date.parse(pushed.at) < SETTLES_MS) return { is: 'waits' }
    return person(
      'No check of the code host passed on it, and a policy never merges without one.',
      `Review ${pr.url} and merge it when it is right.`,
    )
  }
  let proof: Pick<LaterDecision, 'evidence' | 'angles'>
  try {
    const { evidence, angles } = reviewedTree(context, tree, grant, io.env)
    checkedDiff(context, io, grant, tree)
    proof = { evidence, ...(angles ? { angles } : {}) }
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    return person(error.message, `Review ${pr.url} and merge it when it is right.`)
  }
  const before = mergesToday(store, root, now)
  if (before >= merge.limit)
    return {
      is: 'waits',
      why: `the policy merges ${merge.limit} a day, and goes on at ${new Date(nextUtcDay(now)).toISOString()}`,
    }
  const place = host.mergeStanding(pr.url)
  if (place.state !== 'OPEN' || place.queued) return { is: 'waits' }
  if (place.head !== commit)
    return person(
      `A commit arrived after its review: ${short(place.head)}.`,
      `Look at ${pr.url} before it goes on.`,
    )
  if (place.base !== branch)
    return person(
      `It goes into ${place.base}, and the policy merges into ${branch}.`,
      `Look at ${pr.url} before it goes on.`,
    )
  if (place.draft) return { is: 'waits' }
  if (place.gate === 'conflict')
    return person(
      `It conflicts with ${branch}.`,
      `Bring it up to date with wl build start ${slug} --update, or merge ${pr.url} yourself.`,
    )
  if (place.gate === 'waiting') return { is: 'waits' }
  if (!fetchBranch(root, branch).ok) return { is: 'waits', why: `origin/${branch} was not read` }
  const base = revision(root, `refs/remotes/origin/${branch}`)
  if (!base) return { is: 'waits', why: `origin/${branch} was not read` }
  const rules = host.mergeRules(branch)
  if (place.gate === 'blocked') {
    const absent = rules.checks.filter((name) => !seen.checks.some((check) => check.name === name))
    if (absent.length && host.id === 'github')
      return { is: 'waits', why: `the host did not start ${absent.join(', ')} yet` }
    return person(
      `The code host does not let it merge: ${place.rule}.`,
      `Look at ${pr.url}. The policy merges it once the rule is met, or merge it yourself.`,
    )
  }
  // A queue checks the result of the merge by itself, so nothing has to be brought in before.
  if (!rules.queue && (place.gate === 'behind' || !contains(root, base, commit)))
    return { is: 'behind' }
  const early = unsettledChecks(context, host, rules, {
    ...{ url: pr.url, head: commit, checks: counting },
  })
  if (early) return { is: 'waits', why: early }
  const passed = counting.filter(({ bucket }) => bucket === 'pass').map(({ name }) => name)
  return {
    is: 'ready',
    base,
    policy: laterProof(grant, 'merge', {
      ...proof,
      evidence: `${proof.evidence} Passed on ${short(commit)}: ${passed.join(', ')}. Merge ${before + 1} of ${merge.limit} today.`,
    }),
  }
}

/** The verdict, unless the task was closed or asks for something else since it was taken. */
async function stillAsked(
  { root, store, io, notes }: Place,
  run: RunState,
  grant: Policy,
  verdict: Verdict,
): Promise<Verdict> {
  const found = await taskNow({ root, store, env: io.env }, run, grant)
  if (found.is === 'changed')
    return { is: 'person', why: found.message, next: found.next, task: found.task }
  if (found.is === 'unread')
    return { is: 'waits', why: `its task ${run.tracker?.id} could not be read again` }
  if (found.is === 'unlisted')
    return person(
      found.note,
      `Merge ${run.pr?.url} yourself if somebody still wants it. A policy knows it once tasks.item is bound and you grant it again.`,
    )
  if (found.note) notes.push(`${run.slug}: ${found.note}`)
  return verdict
}

/** Asks the host for the merge. The intent is written first, so an interruption is not repeated blindly. */
function perform(
  place: Place,
  run: RunState,
  grant: Policy,
  { policy, base }: Extract<Verdict, { is: 'ready' }>,
  branch: string,
): Stop | null {
  const { root, store, io } = place
  const { pr, commit: head, slug } = run
  if (!pr || !head) return null
  const host = hostFor(root, io.env, pr.url)
  const rules = host.mergeRules(branch)
  const method = mergeMethodFor(root, store, rules)
  const refused = lastLook(place, grant, 'merge')
  if (refused) {
    place.notes.push(`${slug} was not merged. ${refused}.`)
    return null
  }
  appendEvent(store, run.id, root, {
    type: 'policy.merging',
    ...{ url: pr.url, number: pr.number, branch, head, base, method, policy },
    ...(rules.queue ? { queued: true as const } : {}),
  })
  try {
    host.mergeChange({ url: pr.url, head, method, queue: rules.queue })
  } catch (error) {
    // Without an answer it may have merged, so the next pass asks before it does anything else.
    if (hostSilent(error)) {
      lostAnswer({ root, store, run: run.id }, { action: 'merge', asked: branch })
      return null
    }
    const words = hostWords(error)
    let merged = false
    try {
      merged = host.mergeStanding(pr.url).state === 'MERGED'
    } catch {
      return null
    }
    if (!merged) {
      appendEvent(store, run.id, root, { type: 'policy.not-merged', head, reason: words })
      return {
        reason: 'person',
        step: 'pull request',
        message: `The code host refused the merge of ${slug}: ${words}`,
        next: `Look at ${pr.url}, and merge it yourself when it is right.`,
      }
    }
  }
  return null
}

/** Goes back to what was asked of the host. Returns whether a merge is still on its way. */
export function settleMerges(place: Place): { waiting: boolean; stopped: RunState[] } {
  const { root, store, io, notes } = place
  const found = { waiting: false, stopped: [] as RunState[] }
  for (const run of mergedRuns(store, root)) {
    const merge = run.policyMerge
    if (!unsettled(merge) || run.merge || run.phase === 'dropped') continue
    try {
      if (recordMerge(place, run, true)) continue
      const { state, queued, head } = hostFor(root, io.env, merge.url).mergeStanding(merge.url)
      if (state === 'OPEN' && queued && head === merge.head) {
        found.waiting = true
        continue
      }
      // Merged, and the host has yet to say as which commit.
      if (state === 'MERGED') {
        found.waiting = true
        continue
      }
      const reason =
        state !== 'OPEN'
          ? `The pull request is ${state.toLowerCase()}.`
          : merge.queued
            ? 'The merge queue of the code host let it out.'
            : 'It was interrupted before the host merged it.'
      appendEvent(store, run.id, root, { type: 'policy.not-merged', head: merge.head, reason })
      if (state === 'OPEN' && merge.queued) {
        appendEvent(store, run.id, root, {
          type: 'factory.stopped',
          stop: {
            reason: 'person',
            step: 'pull request',
            message: `${run.slug} did not merge. ${reason}`,
            next: `Look at ${merge.url} to see why, and merge it yourself when it is right.`,
          },
        })
        found.stopped.push(run)
      }
    } catch (error) {
      found.waiting = true
      notes.push(`${run.slug}: ${hostWords(error)} The next pass tries again.`)
    }
  }
  return found
}

/**
 * A change that was reopened to bring the last base in, and that has not come back yet. `left` is one that
 * the factory reopened and that nobody works on, because its pass was cut.
 */
function updating(run: RunState, store: string): { left: boolean } | null {
  if (run.ready || !run.updates) return null
  const events = readRun(store, run.id)
  const last = events.filter(({ type }) => type === 'build.reopened').at(-1)
  const { stop, running, answer } = standing(run, events)
  if (last?.type !== 'build.reopened' || !last.update || stop) return null
  return { left: last.unattended === true && !running && !answer }
}

export interface Merged {
  /** Runs to carry on, because they need the last base first. */
  due: RunState[]
  parked: RunState[]
  /** What was merged in this pass, for whoever is watching. */
  merged?: { slug: string; url: string; queued: boolean }
}

/**
 * Merges at most one change. `held` is why nothing merges now, such as a pipeline that has not ended,
 * and `spent` a day without allowance, when an update could not be built.
 */
export async function mergePass(
  place: Place,
  grant: Policy,
  pulls: Pulls,
  {
    busy,
    held,
    spent,
    now,
  }: { busy: ReadonlySet<string>; held: boolean; spent: boolean; now: number },
): Promise<Merged> {
  const { root, store, io, usage, notes } = place
  const found: Merged = { due: [], parked: [] }
  const open = openRuns(store, root).reverse()
  const coming = open.flatMap((run) => {
    const state = updating(run, store)
    return state ? [{ run, ...state }] : []
  })
  if (!spent && !pulls.silent)
    for (const { run, left } of coming) if (left && !busy.has(run.slug)) found.due.push(run)
  if (held || pulls.silent || !mergesAlone(grant, root, store)) {
    if (grant.merge && keptPoints(root, store).includes('merge'))
      notes.push('The settings of this repository leave each merge with a person (policy-person).')
    return found
  }
  const branch = defaultBranch(root)
  // The one that is being brought up to date goes first, or another merge would leave it behind again.
  if (coming.length) return found
  const behind: RunState[] = []
  for (const seen of open) {
    if (!seen.ready || !pulls.read.has(seen.id) || busy.has(seen.slug)) continue
    if (pulls.due.some(({ id }) => id === seen.id)) continue
    try {
      const context = loadRun(io, seen.slug, usage)
      const { run } = context
      const events = readRun(store, run.id)
      const { stop, running, answer } = standing(run, events)
      if (running || answer || run.prObservation?.state !== 'OPEN') continue
      if (pullRequestStop(run, events, grant, false) || feedbackFor(run, false)) continue
      const host = hostFor(root, io.env, run.pr?.url)
      const judged = judge(context, grant, io, { host, branch, now })
      // Read last, because it says whether anybody still wants the change that is about to merge.
      const verdict = judged.is === 'ready' ? await stillAsked(place, run, grant, judged) : judged
      if (verdict.is === 'behind') behind.push(run)
      if (verdict.is === 'waits' && verdict.why) notes.push(`${run.slug} waits: ${verdict.why}.`)
      const refused: Stop | null =
        verdict.is === 'person'
          ? {
              ...{ reason: 'person', step: 'pull request' },
              message: `${run.slug} is not merged by the policy. ${verdict.why}`,
              next: verdict.next,
              ...(verdict.task ? { task: verdict.task } : {}),
            }
          : verdict.is === 'ready'
            ? perform(place, run, grant, verdict, branch)
            : null
      if (refused) {
        // What this pass already told goes first, and the next one says this.
        if (refused.message !== stop?.message && !pulls.parked.some(({ id }) => id === run.id)) {
          appendEvent(store, run.id, root, { type: 'factory.stopped', stop: refused })
          found.parked.push(run)
        }
        continue
      }
      if (verdict.is !== 'ready') continue
      const after = findRun(store, root, run.slug)
      if (!after?.policyMerge || !unsettled(after.policyMerge)) return found
      const recorded = recordMerge(place, after)
      found.merged = {
        ...{ slug: run.slug, url: after.policyMerge.url },
        queued: !recorded && after.policyMerge.queued === true,
      }
      return found
    } catch (error) {
      notes.push(`${seen.slug}: ${hostWords(error)} The next pass tries again.`)
    }
  }
  const [oldest] = behind
  if (!oldest || spent) return found
  try {
    await start([oldest.slug, '--update'], quiet(io))
    const run = findRun(store, root, oldest.slug)
    if (run && !run.ready) found.due.push(run)
  } catch (error) {
    appendEvent(store, oldest.id, root, {
      type: 'factory.stopped',
      stop: {
        reason: 'person',
        step: 'pull request',
        message: `${oldest.slug} is behind ${branch} and could not be brought up to date: ${cause(error)}`,
        next: error instanceof CliError ? error.next : `Look at ${oldest.pr?.url}.`,
      },
    })
    found.parked.push(oldest)
  }
  return found
}
