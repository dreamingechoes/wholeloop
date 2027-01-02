// Which queued items can start now, in which order, and why each of the others stays (#545). A pass
// and wl factory next share it, so what a person reads beforehand is what happens.
import type { awaitedMerge, leftItem } from '../contracts/factory.js'
import type { Value } from '../contracts/schema.js'
import { writtenType } from '../maintenance/items.js'
import { sliceRuns, waitingFor } from '../plan/initiative.js'
import { isWorkType, taskSlug } from '../plan/naming.js'
import { writtenCriteria } from '../plan/tracker-criteria.js'
import type { Policy } from '../policy/policy.js'
import { wrongTasks } from '../seen/tasks.js'
import { andList, oneLine } from '../shared/text.js'
import { recordedTasks } from '../signals/sources.js'
import { signalNamed } from '../signals/text.js'
import type { RunState } from '../state/run-state.js'
import { damagedText, findRun, isOfSlug, readableRuns, type Unreadable } from '../state/runs.js'
import { type Asking, type Trust, trustOf } from './authors.js'
import { claimOf, type HostReading, isFor, onTracker, requestState } from './claims.js'
import {
  circles,
  freedBy,
  type Incomplete,
  type Place,
  priorityOf,
  type Queued,
  sortQueue,
  type Task,
  whyFirst,
} from './order.js'
import { queueRules } from './queue-rules.js'

export type Left = Value<typeof leftItem>

export type AwaitedMerge = Value<typeof awaitedMerge>

export interface Chosen {
  item: Task
  why: string
  /** The kind of work that the queue names, when the text of the item does not. */
  type?: string
  /** It has no acceptance criteria, and its plan proposes them. */
  proposes?: boolean
  earlier?: RunState
  /** The runs it waited for that only the code host knows as merged. */
  merged: string[]
}

export interface Choice {
  free: Chosen[]
  left: Left[]
  started: { id: string; run: string; slug: string }[]
  merges: AwaitedMerge[]
}

/** Something an item waits for. The key is its id in the queue, when it is there. */
interface Blocker {
  key: string
  words: string
  run?: RunState
}

/** The plan and the slice that an item names, as its text was published. */
export function sliceNamed(body: string) {
  return {
    initiative: /^Initiative:\s*([a-z0-9-]+)\s*$/im.exec(body)?.[1],
    slice: /^Slice:\s*([a-z0-9-]+)\s*$/im.exec(body)?.[1],
  }
}

function kindProblem({ body, type }: Queued, { kinds }: Policy): string | undefined {
  const kind = writtenType(body) ?? type
  const covered = `the policy covers ${andList(kinds)}`
  if (!kind) return kinds.length === 1 ? undefined : `names no kind of work, and ${covered}`
  if (!isWorkType(kind)) return `of kind ${kind}, which is not a kind of work, and ${covered}`
  return kinds.includes(kind) ? undefined : `of kind ${kind}, and ${covered}`
}

function incompleteProblem(body: string, incomplete: Incomplete, earlier?: RunState) {
  if (incomplete === 'skip') return 'has no acceptance criteria'
  // Without this, a refused proposal would come back in the next pass, and cost the same again.
  const refused = earlier?.phase === 'dropped' && earlier.criteria && !earlier.specHash
  return incomplete === 'propose' && refused && earlier.tracker?.body === body
    ? `has no acceptance criteria, and ${earlier.slug} was dropped with those that wl proposed`
    : undefined
}

/** What the person can do about a task that waits because of who opened it. */
const strangerNext = (id: string, trust: Trust): Pick<Left, 'next' | 'author'> =>
  trust.is !== 'stranger'
    ? {}
    : trust.elsewhere
      ? {
          author: 'queue',
          next: 'say whose tasks count with wl config set queue-authors <names|anyone>, and grant the policy again.',
        }
      : {
          author: 'task',
          next: `read it, and accept its text as it is now with wl factory accept ${id}.`,
        }

const UNCLAIMED: ReturnType<typeof claimOf> = { state: 'free' }

/**
 * Why nobody can say how each of these tasks is. What is not known can be that it was merged, so its task is
 * neither free nor at work.
 */
function unknownItems(
  queue: readonly Queued[],
  attached: readonly RunState[],
  unreadable: readonly Unreadable[],
): Map<string, string> {
  const problemOf = (item: Queued) => {
    // It can be at work already, and then it does not matter.
    if (item.unread) return undefined
    const run = attached.find((one) => one.damaged && isFor(item, one))
    if (run) return damagedText(run)
    const slug = taskSlug(item.title, item.id, () => false)
    const hidden = unreadable.find((one) => isOfSlug(one.run, slug))
    return hidden && `the record of ${hidden.run} cannot be read: ${hidden.problem}`
  }
  return new Map(
    queue.flatMap((item) => {
      const problem = problemOf(item)
      return problem ? [[item.id, problem] as const] : []
    }),
  )
}

function waitProblem(
  { blockedBy }: Queued,
  pending: readonly Blocker[],
  circle?: readonly string[],
): string | undefined {
  if (blockedBy === null)
    return 'its blockedBy is not a list of ids, so what it waits for is unknown'
  if (circle)
    return circle.length === 2 ? 'waits for itself' : `waits in a circle: ${circle.join(', ')}`
  return pending.length
    ? `waits for ${andList([...new Set(pending.map(({ words }) => words))])}`
    : undefined
}

const signalProblem = ({ source, id }: { source: string; id: string }, grant?: Policy) =>
  grant?.signals?.some((one) => one.limit && one.source === source)
    ? `it comes from the signal ${id}, and the policy counts it with those of ${source}`
    : `it comes from the signal ${id} of ${source}. Start it with wl signals start ${source} ${id}`

/**
 * The tasks that can start, in order, and the reason of each one that cannot. It starts nothing and
 * changes nothing.
 */
export function chooseItems({
  queue,
  grant,
  reading,
  notes,
}: {
  queue: readonly Queued[]
  /** Without one, the kinds of work are not judged. */
  grant?: Policy
  reading: HostReading & Pick<Asking, 'authors'>
  notes: string[]
}): Choice {
  const { root, store } = reading
  const rules = queueRules(root, store)
  const unreadable: Unreadable[] = []
  const runs = readableRuns(store, root, unreadable)
  const attached = runs.filter(onTracker)
  const merged = (run: RunState) => {
    if (run.merge || run.policyMerge?.commit) return true
    // On the host its request is merged too, and only into the branch that collects the work.
    if (run.integrated)
      return grant?.until === 'integrated' && run.integrated.branch === grant.integration
    return requestState(run, reading) === 'merged'
  }

  const plans = new Map<string, ReturnType<typeof sliceRuns> | null>()
  const planOf = (name: string) => {
    if (!plans.has(name)) {
      const found = findRun(store, root, name)
      plans.set(name, found?.kind === 'initiative' && found.slices ? sliceRuns(found, runs) : null)
    }
    return plans.get(name) ?? null
  }
  const placeOf = ({ body }: Queued): Place | null => {
    const { initiative, slice } = sliceNamed(body)
    const index = initiative
      ? (planOf(initiative)?.findIndex((entry) => entry.slice.slug === slice) ?? -1)
      : -1
    return initiative && index >= 0 ? { plan: initiative, index } : null
  }

  const blockersOf = (item: Queued): Blocker[] => {
    const named = (item.blockedBy ?? []).flatMap((id): Blocker[] => {
      const found = attached.filter((run) => isFor({ id, url: id }, run))
      if (found.some(merged)) return []
      const run = found.find(
        (other) => other.phase !== 'dropped' && requestState(other, reading) !== 'closed',
      )
      const queued = queue.find((other) => other.id === id || other.url === id)
      const branch = run?.integrated?.branch
      return [
        {
          key: queued?.id ?? run?.tracker?.id ?? id,
          words: branch
            ? `${id} (only on ${branch})`
            : queued || run
              ? id
              : `${id} (not in the queue)`,
          ...(run ? { run } : {}),
        },
      ]
    })
    const place = placeOf(item)
    const slices = place && planOf(place.plan)
    const initiative = place && findRun(store, root, place.plan)
    if (!slices || !initiative) return named
    return [
      ...named,
      ...waitingFor(initiative, slices, place.index, merged).map(({ slice, run }): Blocker => {
        const queued = queue.find((other) => {
          const written = sliceNamed(other.body)
          return written.initiative === place.plan && written.slice === slice.slug
        })
        return {
          key: queued?.id ?? run?.tracker?.id ?? `${place.plan}/${slice.slug}`,
          words: `the slice ${slice.slug}${queued || run ? '' : ' (not in the queue)'}`,
          ...(run ? { run } : {}),
        }
      }),
    ]
  }

  const unknowns = unknownItems(queue, attached, unreadable)
  const choice: Choice = { free: [], left: [], started: [], merges: [] }
  const signals = recordedTasks({ root, store })
  const wrong = wrongTasks(root, store)
  /** Its text came from outside, so being in the queue is not enough for anybody to work on it. */
  const signalOf = ({ body, url }: Queued) => {
    const known = signals.find((task) => task.url && task.url === url)
    return known ? { source: known.source, id: known.id } : signalNamed(body)
  }
  const claims = new Map(
    queue.map((item) => [
      item.id,
      unknowns.has(item.id) ? UNCLAIMED : claimOf(item, attached, reading, notes),
    ]),
  )
  const open = queue.filter(({ id }) => claims.get(id)?.state === 'free')
  const blockers = new Map(open.map((item) => [item.id, blockersOf(item)]))
  const waits = new Map([...blockers].map(([id, found]) => [id, found.map(({ key }) => key)]))
  const round = circles(waits)
  for (const [id, { state, run }] of claims)
    if (state === 'taken' && run) choice.started.push({ id, run: run.id, slug: run.slug })
  for (const item of sortQueue(open, rules, placeOf)) {
    const { id, title, body, url, type } = item
    const earlier = claims.get(id)?.earlier
    if (rules.order.includes('priority') && item.priority !== undefined)
      if (priorityOf(item, rules.priorities) === null)
        notes.push(
          `Item ${id}: queue-priorities does not have its priority ${item.priority}, so it goes after the others.`,
        )
    const lacking = !writtenCriteria(body).length
    const pending = blockers.get(id) ?? []
    const circle = round.get(id)
    const signal = signalOf(item)
    const reason =
      (item.unread && `it cannot be read: ${item.unread}`) ??
      unknowns.get(id) ??
      (signal ? signalProblem(signal, grant) : undefined) ??
      (url && wrong.has(url)
        ? 'it is not as wl made it. Look at it before anybody works on it'
        : undefined) ??
      (grant && kindProblem(item, grant)) ??
      (item.assignees?.length && !rules.assigned
        ? `${andList(item.assignees)} ${item.assignees.length === 1 ? 'has' : 'have'} it`
        : undefined) ??
      waitProblem(item, pending, circle) ??
      (lacking ? incompleteProblem(body, rules.incomplete, earlier) : undefined)
    if (reason) {
      choice.left.push({ id, title, reason })
      continue
    }
    // Last, because it can ask the code host, and what waits for something else has not to be read yet.
    const trust = trustOf(reading, item, grant)
    if (trust.is !== 'trusted') {
      choice.left.push({ id, title, reason: trust.why, ...strangerNext(id, trust) })
      continue
    }
    const done = [...new Set(item.blockedBy ?? [])]
    choice.free.push({
      item: {
        ...{ id, title, body, url },
        ...(item.assignees ? { assignees: item.assignees } : {}),
        ...(item.author ? { author: item.author } : {}),
      },
      why: [
        whyFirst(item, queue, rules),
        ...(done.length ? [`what it waited for is done: ${done.join(', ')}`] : []),
      ].join(', '),
      ...(type ? { type } : {}),
      ...(lacking && rules.incomplete === 'propose' ? { proposes: true } : {}),
      ...(earlier ? { earlier } : {}),
      merged: runs
        .filter((run) => !run.merge && reading.said.get(run.id) === 'merged')
        .map((run) => run.id),
    })
  }
  if (!choice.free.length) choice.merges = awaited(choice.left, blockers, waits)
  return choice
}

/** The open pull requests that queued work waits for, the one that frees most first. */
function awaited(
  left: readonly Left[],
  blockers: ReadonlyMap<string, readonly Blocker[]>,
  waits: ReadonlyMap<string, readonly string[]>,
): AwaitedMerge[] {
  const pulls = new Map<string, string>()
  for (const { key, run } of [...blockers.values()].flat())
    if (run?.pr && !run.integrated && !run.policyMerge?.commit) pulls.set(key, run.pr.url)
  const waiting = new Set(left.map(({ id }) => id))
  return [...pulls]
    .map(([key, url]) => ({ url, frees: freedBy(key, waits).filter((id) => waiting.has(id)) }))
    .sort((a, b) => b.frees.length - a.frees.length)
}

const leftLine = ({ id, title, reason }: Left) => `  ${id}  ${oneLine(title, 80)}: ${reason}`

const nextLines = (left: readonly Left[]) => [
  ...new Set(left.flatMap(({ next }) => (next ? [`  Next: ${next}`] : []))),
]

/** Queue items go after the work that is already open and before what the factory finds by itself. */
export function beforeOwnWork<T>(
  others: readonly T[],
  items: readonly T[],
  own: (entry: T) => boolean,
): T[] {
  const first = others.findIndex(own)
  const at = first < 0 ? others.length : first
  return [...others.slice(0, at), ...items, ...others.slice(at)]
}

/** What a person reads of the queue, without the items that can start. */
export function queueLines({ left = [], merges = [] }: Partial<Pick<Choice, 'left' | 'merges'>>) {
  return [
    ...(left.length ? ['Not now:', ...left.map(leftLine), ...nextLines(left)] : []),
    ...mergeLines(merges),
  ]
}

/** The merges that others wait for, so that the person knows which one to look at first. */
export const mergeLines = (merges: readonly AwaitedMerge[]) =>
  merges.length
    ? [
        'Nothing in the queue can start before a merge. Look first at:',
        ...merges.map(({ url, frees }) => `  ${url}, which frees ${andList(frees)}`),
      ]
    : []
