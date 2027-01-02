// The rules that order a queue. They are pure and written down, so a person can read why a task went
// first and correct it. Asking a model would cost a turn on every pass and could choose differently (#545).
import type { trackerItem } from '../contracts/policy.js'
import type { Value } from '../contracts/schema.js'

export type Task = Value<typeof trackerItem>

/** What a queue can also say of an item. Every field is optional. */
export interface Queued extends Task {
  priority?: string | number
  position?: number
  createdAt?: string
  /** The ids of what has to be finished before. Null when the queue gave something else. */
  blockedBy?: string[] | null
  type?: string
  /** Who has it. Empty when the queue says that nobody does. */
  assignees?: string[]
  /** Why its entry could not be read. It keeps its place, so that what depends on it waits. */
  unread?: string
}

export const QUEUE_ORDER = ['source', 'priority', 'position', 'oldest'] as const
type Order = (typeof QUEUE_ORDER)[number]
/** What happens with a task that has no acceptance criteria (#546). */
export const INCOMPLETE = ['skip', 'ask', 'propose'] as const
export type Incomplete = (typeof INCOMPLETE)[number]
/** Where the work of a task is, as its board can show it (#547). */
const CARD_STATES = ['taken', 'waiting', 'review', 'done', 'returned'] as const
export type CardState = (typeof CARD_STATES)[number]
/** `queued` puts a task that exists into the queue, which happens before any work on it (#551). */
export const QUEUE_STATES = ['queued', ...CARD_STATES] as const
type QueueState = (typeof QUEUE_STATES)[number]
/** What happens with a task that somebody has assigned. */
export const ASSIGNED = ['skip', 'take'] as const

/**
 * The first one goes first. A tracker with other names needs the setting, because `wl` does not
 * guess what they mean.
 */
export const DEFAULT_PRIORITIES = 'urgent,high,normal,low'

export interface QueueRules {
  order: readonly Order[]
  /** Highest first. A number is a place in the same scale, so 1 is the first name. */
  priorities: readonly string[]
}

/** The names that a team gives to the states, or null when the text is not that. */
export function parseStates(value: string): Partial<Record<QueueState, string>> | null {
  if (value.trim() === 'none') return {}
  const pairs = value.split(',').map((part) => {
    const at = part.indexOf('=')
    const state = QUEUE_STATES.find((known) => known === part.slice(0, at).trim())
    const name = part.slice(at + 1).trim()
    return at > 0 && state && name ? ([state, name] as const) : null
  })
  const known = pairs.filter((pair) => pair !== null)
  return known.length === pairs.length &&
    new Set(known.map(([state]) => state)).size === known.length
    ? Object.fromEntries(known)
    : null
}

/** The rules of a setting, or null when it is not one. */
export function parseOrder(value: string): Order[] | null {
  const names = value.split(',').map((name) => name.trim())
  const known = names.flatMap((name) => QUEUE_ORDER.find((order) => order === name) ?? [])
  // The order of the source already settles every tie, so naming it with others would say nothing.
  return known.length === names.length &&
    new Set(known).size === known.length &&
    (known.length === 1 || !known.includes('source'))
    ? known
    : null
}

/**
 * The place of a task by its priority, where a lower one goes first. Null when it has none that is
 * known, which is not the same as the last.
 */
export function priorityOf({ priority }: Queued, priorities: readonly string[]): number | null {
  if (priority === undefined) return null
  const name = String(priority).trim().toLowerCase()
  const named = priorities.findIndex((entry) => entry.toLowerCase() === name)
  if (named >= 0) return named + 1
  const number = Number(name)
  return name && Number.isFinite(number) ? number : null
}

function rank(item: Queued, by: Order, { priorities }: QueueRules): number | null {
  if (by === 'priority') return priorityOf(item, priorities)
  if (by === 'position') return item.position ?? null
  if (by === 'oldest') return item.createdAt === undefined ? null : Date.parse(item.createdAt)
  return null
}

/** Where an item belongs in the plan that it is a slice of. */
export type Place = { plan: string; index: number }

/**
 * The queue in the order of the rules. An item without a field goes after those that have it, and
 * the order of the source settles what is left. The slices of one plan share out the places that
 * they got among themselves, because the plan already says which of them comes first.
 */
export function sortQueue(
  items: readonly Queued[],
  rules: QueueRules,
  placeOf: (item: Queued) => Place | null = () => null,
): Queued[] {
  const sorted = [...items].sort((a, b) => {
    for (const by of rules.order) {
      const [first, second] = [rank(a, by, rules), rank(b, by, rules)]
      if (first === second) continue
      if (first === null) return 1
      if (second === null) return -1
      return first - second
    }
    return 0
  })
  const plans = new Map<string, { item: Queued; index: number; at: number }[]>()
  for (const [at, item] of sorted.entries()) {
    const place = placeOf(item)
    if (place)
      plans.set(place.plan, [...(plans.get(place.plan) ?? []), { item, index: place.index, at }])
  }
  for (const slices of plans.values()) {
    const planned = [...slices].sort((a, b) => a.index - b.index)
    for (const [index, { at }] of slices.entries()) {
      const slice = planned[index]
      if (slice) sorted[at] = slice.item
    }
  }
  return sorted
}

/** Why an item has its place, in the words of the fields that the rules looked at. */
export function whyFirst(item: Queued, queue: readonly Queued[], rules: QueueRules): string {
  const words = rules.order.flatMap((by) => {
    if (by === 'source') return `place ${queue.indexOf(item) + 1} in the queue`
    if (rank(item, by, rules) === null) return []
    if (by === 'priority') return `priority ${item.priority}`
    if (by === 'oldest') return `waiting since ${item.createdAt?.slice(0, 10)}`
    const before = queue.filter(({ position }) => (position ?? Infinity) < (item.position ?? 0))
    return before.length ? `place ${before.length + 1} in its column` : 'first in its column'
  })
  return words.join(', ') || `no ${rules.order.join(' or ')}, so after those that have it`
}

/** One circle for each item that waits for itself through others, starting at the item. */
export function circles(waits: ReadonlyMap<string, readonly string[]>): Map<string, string[]> {
  const found = new Map<string, string[]>()
  for (const start of waits.keys()) {
    const from = new Map<string, string>()
    const open = [start]
    const seen = new Set<string>()
    while (open.length && !found.has(start)) {
      const id = open.shift() ?? ''
      for (const next of waits.get(id) ?? []) {
        if (next === start) {
          const path = [start]
          for (let at: string | undefined = id; at && at !== start; at = from.get(at))
            path.splice(1, 0, at)
          found.set(start, [...path, start])
          break
        }
        if (seen.has(next)) continue
        seen.add(next)
        from.set(next, id)
        open.push(next)
      }
    }
  }
  return found
}

/** Everything that waits for an id, directly or through others. */
export function freedBy(id: string, waits: ReadonlyMap<string, readonly string[]>): string[] {
  const freed = new Set<string>()
  const open = [id]
  while (open.length) {
    const done = open.shift() ?? ''
    for (const [item, blockers] of waits)
      if (blockers.includes(done) && !freed.has(item) && item !== id) {
        freed.add(item)
        open.push(item)
      }
  }
  return [...freed]
}
