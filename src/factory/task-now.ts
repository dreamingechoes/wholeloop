// Reads the task of a run again before something that others see (#665). Hours can pass since the factory
// took it, and somebody may have closed it, given it to a person or asked for something else by then.
import { createHash } from 'node:crypto'
import type { headlessStop } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { resolveBindings } from '../integrations/bindings.js'
import { changedRequest } from '../plan/tracker-criteria.js'
import type { Policy } from '../policy/policy.js'
import { jsonEntries } from '../shared/json-entries.js'
import { runCommand } from '../shared/process.js'
import { oneLine } from '../shared/text.js'
import type { RunState } from '../state/run-state.js'
import { trustOf } from './authors.js'
import { isFor, onTracker } from './claims.js'
import type { Task } from './order.js'
import { grantedBindings, parseQueue, readQueue } from './queue.js'
import { queueRules } from './queue-rules.js'

type Stop = Value<typeof headlessStop>
type Tracker = NonNullable<RunState['tracker']>

/** The command that reads one task by its id, wherever its card is. */
export function itemBinding(root: string, store: string) {
  const found = resolveBindings(root, store).find(
    ({ point, channel }) => point === 'tasks.item' && channel === 'command',
  )
  return found
    ? {
        source: found.source,
        fingerprint: createHash('sha256').update(found.source).digest('hex'),
      }
    : null
}

/** What the person has to know of a policy that cannot read each task by itself, or null. */
export function itemProblem(
  { queue, task }: Pick<Policy, 'queue' | 'task'>,
  root: string,
  store: string,
): string | null {
  const binding = itemBinding(root, store)
  if (!queue || (binding && binding.fingerprint === task)) return null
  return binding
    ? `wl looks for each task only in its queue: the command of tasks.item was ${task ? 'changed' : 'bound'} after the grant. Review it and grant the policy again.`
    : null
}

/** Also one object written over several lines, which a queue cannot be. */
function entriesOf(text: string): unknown[] {
  try {
    const whole: unknown = JSON.parse(text)
    return Array.isArray(whole) ? whole : [whole]
  } catch {
    return jsonEntries(text) ?? []
  }
}

/** The names of the places where a card is: its column, or the labels that stand for one. */
function cardIn(entry: unknown): string[] | null {
  const { card } = entry as { card?: unknown }
  if (card === undefined || card === null) return null
  const names = Array.isArray(card) ? card : [card]
  return names.every((name) => typeof name === 'string')
    ? names.flatMap((name) => oneLine(name, 80) || [])
    : null
}

/** One task as the tracker has it now. Null when what the command printed is something else. */
export function parseItem(text: string, wanted: Pick<Task, 'id' | 'url'>) {
  const [entry, another] = entriesOf(text)
  const said = (entry as { state?: unknown } | undefined)?.state
  const state = typeof said === 'string' ? said.toLowerCase() : ''
  if (another || (state !== 'open' && state !== 'closed')) return null
  try {
    const [item] = parseQueue(JSON.stringify([entry]))
    const same =
      item && !item.unread && (item.id === wanted.id || (item.url && item.url === wanted.url))
    if (!same) return null
    const card = cardIn(entry)
    return { item, state: state as 'open' | 'closed', ...(card ? { card } : {}) }
  } catch {
    return null
  }
}

/**
 * Runs the command that reads one task. An answer without any task says that it is not there, and null
 * is an answer that says nothing.
 */
export async function readItem(
  { root, env }: { root: string; env: NodeJS.ProcessEnv },
  source: string,
  task: Pick<Task, 'id' | 'url'>,
) {
  const result = await runCommand(source, {
    cwd: root,
    timeoutMs: 30_000,
    captureStdout: true,
    env: { ...env, WHOLELOOP_TASK_ID: task.id, WHOLELOOP_TASK_URL: task.url },
  })
  if (result.exitCode !== 0 || result.truncated) return null
  const text = (result.stdout ?? '').trim()
  return ['', '[]', 'null'].includes(text) ? 'absent' : parseItem(text, task)
}

type Seen =
  | { is: 'known'; item: Task; state: 'open' | 'closed' }
  /** Out of the queue, and nothing here reads a task that is not in it. */
  | { is: 'unlisted' }
  | { is: 'unread' }

/** Only what the grant covers runs. Without the command of one task, its queue is the only place to look. */
async function look(
  { root, store, env }: { root: string; store: string; env: NodeJS.ProcessEnv },
  grant: Policy,
  tracker: Tracker,
): Promise<Seen> {
  const own = itemBinding(root, store)
  if (own && own.fingerprint === grant.task) {
    const found = await readItem({ root, env }, own.source, tracker)
    return found && found !== 'absent'
      ? { is: 'known', item: found.item, state: found.state }
      : { is: 'unread' }
  }
  if (!grant.queue) return { is: 'unlisted' }
  try {
    const { queue } = grantedBindings(grant, root, store)
    if (!queue) return { is: 'unlisted' }
    const item = (await readQueue(root, env, queue.source)).find((one) =>
      isFor(one, { tracker } as RunState),
    )
    if (item?.unread) return { is: 'unread' }
    return item ? { is: 'known', item, state: 'open' } : { is: 'unlisted' }
  } catch {
    return { is: 'unread' }
  }
}

interface Change {
  /** What the person has to decide. Empty when the work can go on. */
  stops: string[]
  /** What they can want to know, and holds nothing back. */
  note?: string
  /** Names this change, so that it is asked once. */
  task?: string
}

const plain = (text: string) => text.replace(/\s+/g, ' ').trim()
const quoted = (lines: readonly string[]) => lines.map((line) => `“${line}”`).join(', ')

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/**
 * Whether both links are of one task. Some trackers write its title after its id, so what follows the id
 * does not count. The project can be anywhere else: in the path, in a parameter or after the #.
 */
function sameLink(id: string, one: string, other: string): boolean {
  const upTo = (path: string) => {
    const parts = path.split('/').filter(Boolean).map(decoded)
    const at = parts.map((part) => part.toLowerCase()).lastIndexOf(id.toLowerCase())
    return { found: at >= 0, parts: at < 0 ? parts : parts.slice(0, at) }
  }
  const place = (link: string) => {
    if (!URL.canParse(link)) return link
    const { host, pathname, searchParams, hash } = new URL(link)
    const path = upTo(pathname)
    const given = [...searchParams].map((pair) => JSON.stringify(pair)).sort()
    // With the id in the path, what is after the # is only a part of the page.
    return JSON.stringify([host, path, given, path.found ? null : upTo(hash.slice(1))])
  }
  return place(one) === place(other)
}

/** What changed since the factory took the task. */
export function compareTask(
  before: Tracker,
  { item, state }: { item: Task; state: 'open' | 'closed' },
  /** Whether a task with somebody assigned is taken too. */
  taken: boolean,
  /** Why nobody trusts who opened it now. */
  stranger?: string,
): Change {
  const people = before.assignees
  // A queue that never said who has a task cannot tell a new person from an old one.
  const added =
    taken || !people ? [] : (item.assignees ?? []).filter((name) => !people.includes(name))
  const asked = changedRequest(before, item)
  // Another project can have a task with the same number.
  const elsewhere =
    before.id === item.id && before.url && item.url && !sameLink(item.id, before.url, item.url)
  const stops = [
    ...(stranger ? [`${stranger.charAt(0).toUpperCase()}${stranger.slice(1)}.`] : []),
    ...(elsewhere
      ? [`The tracker answers with ${item.url}, and the task was taken from ${before.url}.`]
      : []),
    ...(state === 'closed' ? ['It was closed.'] : []),
    ...(added.length ? [`It was assigned to ${added.join(', ')}.`] : []),
    ...(asked.added.length ? [`It asks for something new: ${quoted(asked.added)}.`] : []),
    ...(asked.gone.length ? [`It no longer asks for ${quoted(asked.gone)}.`] : []),
  ]
  if (stops.length)
    return { stops, task: createHash('sha256').update(JSON.stringify(stops)).digest('hex') }
  const same = plain(before.title) === plain(item.title) && plain(before.body) === plain(item.body)
  return same ? { stops } : { stops, note: 'The text of its task changed after it was taken.' }
}

type Answer =
  /** Nothing keeps the work from going on. */
  | { is: 'same'; note?: string }
  | { is: 'changed'; message: string; next: string; task: string }
  /** The queue does not have it, which says nothing of whether it is open. */
  | { is: 'unlisted'; note: string }
  | { is: 'unread'; note: string }

/** What the person writes to go on with the work as it is. Other words could mean the opposite. */
export const GO_ON = 'go on'

/** Whether the answer of the person is to keep the work although its task changed. */
export const goesOn = (text: string) => text.trim().toLowerCase().replace(/[.!]$/, '') === GO_ON

/** What the task of a run says now. Work that is no item of a tracker has nothing to read. */
export async function taskNow(
  place: { root: string; store: string; env: NodeJS.ProcessEnv },
  run: RunState,
  grant: Policy,
): Promise<Answer> {
  if (!onTracker(run)) return { is: 'same' }
  const { tracker, slug } = run
  const seen = await look(place, grant, tracker)
  if (seen.is === 'unread')
    return { is: 'unread', note: `Its task ${tracker.id} could not be read again.` }
  if (seen.is === 'unlisted')
    return {
      is: 'unlisted',
      note: `Its task ${tracker.id} is not in the queue now, and nothing here can say whether it is still open.`,
    }
  const { assigned } = queueRules(place.root, place.store)
  // What wl found or proposed by itself has its own rules, and its task was made by wl.
  const own = run.signal || run.maintenance || run.goalOf
  // Whoever opened a task does not change, so a command that leaves them out here says nothing new.
  const { author = tracker.author } = seen.item
  const trust = own ? null : trustOf(place, { ...seen.item, ...(author ? { author } : {}) }, grant)
  if (trust?.is === 'unknown')
    return { is: 'unread', note: `Its task ${tracker.id} was read, and ${trust.why}.` }
  const stranger = trust?.is === 'stranger' && !trust.before ? trust.why : undefined
  const { stops, note, task } = compareTask(tracker, seen, assigned, stranger)
  if (!task) return { is: 'same', ...(note ? { note } : {}) }
  // Whoever reads the pull request has not heard that decision.
  if (run.tasksAccepted?.includes(task))
    return {
      is: 'same',
      note: `The person went on with the work as it is, although its task changed. ${stops.join(' ')}`,
    }
  return {
    is: 'changed',
    task,
    message: `Its task ${tracker.id} changed after the factory took it. ${stops.join(' ')}`,
    next: `To go on with the work as it is, run wl run ${slug} --reply "${GO_ON}". To leave it, run wl drop ${slug} "<why>": a task that is still in the queue is then taken again and planned from its new text.`,
  }
}

/** Whether a pull request can be opened, updated or marked ready now, with what is worth a note. */
export async function taskStop(
  place: { root: string; store: string; env: NodeJS.ProcessEnv },
  run: RunState,
  grant: Policy,
  marksReady: boolean,
): Promise<{ stop?: Stop; note?: string }> {
  const found = await taskNow(place, run, grant)
  if (found.is === 'changed')
    return {
      stop: {
        reason: 'person',
        step: 'pull request',
        message: `${found.message} ${run.pr ? `Its pull request stays ${marksReady ? 'a draft' : 'as it was'}` : 'No pull request was opened'}.`,
        next: found.next,
        task: found.task,
      },
    }
  if (found.is === 'unread' && marksReady)
    return {
      stop: {
        reason: 'endpoint',
        step: 'pull request',
        message: `${found.note} Its pull request stays a draft until then.`,
        next: `The next pass of wl factory tries again, and wl run ${run.slug} does it now.`,
        waiting: true,
      },
    }
  // A card that wl moved is out of many queues, so that is nothing to say before a merge.
  return found.is !== 'unlisted' && found.note ? { note: found.note } : {}
}
