// A merge of the policy ends when the default branch says how it went (#646). Until then nothing else
// merges. A branch that broke stops the factory, and the way back is prepared before the person looks.
import { hostFor } from '../hosts/index.js'
import type { CodeHost } from '../hosts/types.js'
import { countedCi, countingChecks } from '../hosts/types.js'
import { keptPoints, mergeMethodFor } from '../policy/later.js'
import type { Policy } from '../policy/policy.js'
import { contains, fetchBranch, revision, treeOf } from '../shared/git.js'
import { readIntake } from '../state/intake.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent } from '../state/store.js'
import { lastLook } from './last-look.js'
import { hostWords, type Merge, type Merged, mergedRuns, mergePass, settleMerges } from './merge.js'
import type { Factory } from './pass.js'
import type { Pulls } from './pulls.js'
import { Held, openRevert } from './revert.js'
import { factoryPreference } from './settings.js'
import { unsettledChecks } from './settled.js'
import type { Notice } from './tell.js'

type Place = Pick<Factory, 'root' | 'store' | 'io' | 'usage' | 'notes'>
/** A pipeline takes a moment to start. After this, none means that there is none. */
const NONE_MS = 2 * 60_000
const ANSWER_MS = 20_000
const MINUTE = 60_000

const short = (commit = '') => commit.slice(0, 7)
const checksOf = (host: CodeHost, commit: string, url: string) =>
  host.commitChecks(commit, url, Date.now() + ANSWER_MS)
const headOf = (root: string, branch: string) => revision(root, `refs/remotes/origin/${branch}`)

/** A merge that broke its branch, and that nobody has solved yet. */
const broken = (merge: Merge | undefined): merge is Merge =>
  merge?.pipeline === 'failed' && !merge.over
const watching = ({ commit, pipeline }: Merge): boolean => Boolean(commit && !pipeline)
/** A host can list another check some time after the others passed, such as a deployment. */
const watchedStill = ({ pipeline, checkedAt, over }: Merge, now: number, watch: number): boolean =>
  Boolean(pipeline && pipeline !== 'failed' && checkedAt && !over) &&
  now - Date.parse(checkedAt ?? '') < watch

/** Why nothing new starts after a merge that failed, in the words that the person reads. */
export function brokenPause(runs: readonly RunState[]) {
  const run = runs.find(({ policyMerge }) => broken(policyMerge))
  const merge = run?.policyMerge
  if (!run || !merge) return undefined
  const { branch, checks = [], commit, broke, revert, notReverted } = merge
  const back = revert
    ? revert.commit
      ? `The change was taken back as ${short(revert.commit)}.`
      : `${revert.url} takes the change back.`
    : notReverted
      ? `The change could not be taken back: ${notReverted}`
      : broke
        ? 'The change is being taken back.'
        : 'The commit before it had not passed either, so nothing was taken back.'
  return {
    kind: 'base' as const,
    message: `The pipeline of ${branch} failed after the policy merged ${run.slug} as ${short(commit)}${checks.length ? `: ${checks.join(', ')}` : ''}. ${back}`,
    next: `It goes on when ${branch} passes its checks, or with wl factory start.`,
  }
}

/** Merges the draft that takes a change back, when the person granted that too. */
function mergeRevert(
  { root, store, io, notes }: Place,
  run: RunState,
  merge: Merge,
  grant: Policy,
) {
  const { revert, branch, base } = merge
  if (!revert || !grant.merge?.revert || keptPoints(root, store).includes('merge')) return
  const refused = () => {
    const why = lastLook({ root, store }, grant, 'revert')
    if (why) notes.push(`${revert.url} was not merged. ${why}.`)
    return Boolean(why)
  }
  const host = hostFor(root, io.env, revert.url)
  const left = (why: string) => notes.push(`${revert.url} waits for you: ${why}.`)
  const main = headOf(root, branch)
  // It has to leave exactly what passed before. With another commit on top, nobody has checked that.
  if (!main || main !== merge.commit || !contains(root, main, revert.head))
    return left(`${branch} has other commits`)
  if (treeOf(root, revert.head) !== treeOf(root, base)) return left('it leaves other files')
  const seen = host.observe(revert.url)
  if (seen.state !== 'OPEN' || seen.head !== revert.head) return left('somebody changed it')
  const ci = countedCi(seen.checks)
  if (ci === 'pending') return
  if (ci === 'failed') return left('its own checks failed')
  if (!countingChecks(seen.checks).some(({ bucket }) => bucket === 'pass'))
    return left('no check passed on it')
  let standing = host.mergeStanding(revert.url)
  if (standing.queued) return
  if (standing.draft) {
    if (refused()) return
    host.ready(revert.number)
    standing = host.mergeStanding(revert.url)
  }
  if (standing.gate === 'waiting') return
  if (standing.gate !== 'clear')
    return left(standing.rule ?? `the host says that it is ${standing.gate}`)
  const rules = host.mergeRules(branch)
  const early = unsettledChecks({ root, store }, host, rules, {
    ...{ url: revert.url, head: revert.head, checks: countingChecks(seen.checks) },
  })
  if (early) return void notes.push(`${revert.url} waits: ${early}.`)
  const method = mergeMethodFor(root, store, rules)
  if (refused()) return
  // The next pass looks at the host for what was asked here, whatever ends this one.
  appendEvent(store, run.id, root, {
    type: 'policy.revert-merging',
    ...{ url: revert.url, head: revert.head },
  })
  host.mergeChange({ url: revert.url, head: revert.head, queue: rules.queue, method })
  const view = host.merge(revert)
  if (view.state === 'MERGED' && view.mergeCommit)
    appendEvent(store, run.id, root, { type: 'policy.reverted', commit: view.mergeCommit.oid })
}

async function goBack(
  place: Place,
  run: RunState,
  merge: Merge,
  grant: Policy,
  /** Its draft was looked at in this pass, so it can be merged in it. */
  merges = false,
) {
  const { root, store, io, notes } = place
  const add = (event: Parameters<typeof appendEvent>[3]) => appendEvent(store, run.id, root, event)
  const { revert } = merge
  if (!revert) {
    if (!merge.broke || merge.notReverted) return
    try {
      const look = () => lastLook(place, grant, 'revert draft')
      add({ type: 'policy.reverting', ...(await openRevert(root, io, run, merge, look)) })
    } catch (error) {
      if (error instanceof Held)
        return void notes.push(`The way back from ${run.slug} was not opened. ${error.message}.`)
      add({ type: 'policy.not-reverted', reason: hostWords(error) })
    }
    return
  }
  if (revert.commit) return
  const view = hostFor(root, io.env, revert.url).merge(revert)
  if (view.state === 'MERGED' && view.mergeCommit)
    return void add({ type: 'policy.reverted', commit: view.mergeCommit.oid })
  if (view.state === 'OPEN' && merges) mergeRevert(place, run, merge, grant)
}

interface After {
  /** Something about a merge is still open, so no other one starts. */
  held: boolean
  notices: Notice[]
}

/** Looks at every merge of the policy that has not ended, or that is still watched. */
async function afterMerges(place: Place, grant: Policy, now: number): Promise<After> {
  const { root, store, io, notes } = place
  const found: After = { held: false, notices: [] }
  const watch = Number(factoryPreference(root, store, 'merge-watch')) * MINUTE
  for (const run of mergedRuns(store, root)) {
    const { policyMerge: merge } = run
    const late = Boolean(merge && watchedStill(merge, now, watch))
    if (!merge?.commit || !(late || watching(merge) || broken(merge))) continue
    const { commit, branch, url } = merge
    const add = (event: Parameters<typeof appendEvent>[3]) =>
      appendEvent(store, run.id, root, event)
    try {
      const host = hostFor(root, io.env, url)
      if (late || watching(merge)) {
        const { state, contexts } = checksOf(host, commit, url)
        // It passed before, so only a failure says something new.
        if (late && state !== 'failed') continue
        const waited = now - Date.parse(merge.mergedAt ?? merge.at)
        if (state === 'completed')
          add({ type: 'policy.merge-checked', commit, pipeline: 'passed', checks: [] })
        else if (state === 'absent' && waited >= NONE_MS)
          add({ type: 'policy.merge-checked', commit, pipeline: 'absent', checks: [] })
        else if (state === 'failed') {
          const { state: before } = checksOf(host, merge.base, url)
          // Whether to go back depends on it, so without an answer the next pass asks again.
          if (before === 'unknown') {
            found.held = true
            continue
          }
          const broke = before === 'completed'
          add({
            type: 'policy.merge-checked',
            ...{ commit, pipeline: 'failed', checks: contexts },
            ...(broke ? { broke: true as const } : {}),
          })
          found.held = true
          fetchBranch(root, branch)
          await goBack(
            place,
            run,
            { ...merge, pipeline: 'failed', checks: contexts, ...(broke ? { broke: true } : {}) },
            grant,
          )
        } else {
          found.held = true
          const limit = Number(factoryPreference(root, store, 'merge-wait'))
          if (waited >= limit * MINUTE)
            found.notices.push({
              key: `merge ${commit}`,
              text: `The pipeline of ${branch} has not ended ${limit} minutes after the merge of ${run.slug}. Nothing else merges until it does.`,
              next: `Look at the pipeline of ${short(commit)} on ${branch}.`,
              url,
            })
        }
        continue
      }
      // The person knows about it and lets the factory go on.
      if ((readIntake(store, root).after ?? '') > (merge.checkedAt ?? '')) {
        add({ type: 'policy.merge-over', by: 'person' })
        continue
      }
      found.held = true
      fetchBranch(root, branch)
      const head = headOf(root, branch)
      // Its own pipeline can pass too, when somebody runs it again.
      if (head && checksOf(host, head, url).state === 'completed') {
        await goBack(place, run, merge, grant)
        add({ type: 'policy.merge-over', by: 'pipeline' })
        found.held = false
        continue
      }
      await goBack(place, run, merge, grant, true)
    } catch (error) {
      found.held = true
      notes.push(`${run.slug}: ${hostWords(error)} The next pass tries again.`)
    }
  }
  return found
}

/** Everything that a pass does about merges, after it read the open pull requests. */
export async function lookAtMerges(
  place: Place,
  grant: Policy,
  pulls: Pulls,
  given: { busy?: ReadonlySet<string>; spent: boolean; now: number; held?: boolean },
): Promise<Merged & Pick<After, 'notices'>> {
  const { waiting, stopped } = settleMerges(place)
  const { held, notices } = await afterMerges(place, grant, given.now)
  const { busy = new Set<string>(), spent, now } = given
  const merged = await mergePass(place, grant, pulls, {
    busy,
    held: waiting || held || given.held === true,
    spent,
    now,
  })
  return { ...merged, parked: [...stopped, ...merged.parked], notices }
}

/** How a merge of the policy is told. In a queue of the host it has not happened yet. */
export const mergedLine = ({ slug, url, queued }: NonNullable<Merged['merged']>) =>
  queued ? `${slug} entered the merge queue: ${url}.` : `Merged ${slug} by the policy: ${url}.`
