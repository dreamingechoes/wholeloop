// Looks at one task after wl made it or moved its card (#690). Only the command that a grant covers runs
// with nobody there.
import type { Task } from '../factory/order.js'
import { itemBinding, readItem } from '../factory/task-now.js'
import { hostFor } from '../hosts/index.js'
import { trackerIssueNumber } from '../plan/issue.js'
import type { Policy } from '../policy/policy.js'
import type { ActionSeen } from './words.js'

export interface Reader {
  root: string
  store: string
  env: NodeJS.ProcessEnv
  /** Without it, a person ran the command, and their own settings are enough. */
  grant?: Pick<Policy, 'task'> | undefined
}
type Look =
  | { is: 'read'; item: Task; state: 'open' | 'closed'; card?: string[] }
  /** The command answered that there is no such task. */
  | { is: 'absent' }
  | { is: 'unread'; reason: string }
  | { is: 'unbound'; reason: string }

const TRACKER = 'in the tracker'
const NO_READER = 'nothing reads one task here (tasks.item)'
const UNREAD = 'the task could not be read'
const same = (one: string, other: string) =>
  one.replace(/\s+/g, ' ').trim().toLowerCase() === other.replace(/\s+/g, ' ').trim().toLowerCase()

async function look(
  { root, store, env, grant }: Reader,
  task: Pick<Task, 'id' | 'url'>,
): Promise<Look> {
  const binding = itemBinding(root, store)
  if (!binding) return { is: 'unbound', reason: NO_READER }
  if (grant && grant.task !== binding.fingerprint)
    return {
      is: 'unbound',
      reason: 'the policy was not granted with the command that reads a task (tasks.item)',
    }
  const found = await readItem({ root, env }, binding.source, task)
  if (found === 'absent') return { is: 'absent' }
  return found ? { is: 'read', ...found } : { is: 'unread', reason: UNREAD }
}

/** The first time, what differs can be a tracker that has not caught up. */
function settled(seen: ActionSeen, again: boolean): ActionSeen {
  if (again || seen.result !== 'different') return seen
  const { action, asked, found } = seen
  return {
    ...{ action, asked, result: 'not known' },
    reason: `the tracker had not caught up: ${found}`,
  }
}

/** Where a card is now, or null when nothing here can say it. */
export async function seeCard(
  reader: Reader,
  task: Pick<Task, 'id' | 'url'>,
  asked: string,
  again: boolean,
): Promise<ActionSeen> {
  const found = await look(reader, task)
  const of = { action: 'card' as const, asked }
  if (found.is === 'unbound') return { ...of, result: 'not seen', reason: found.reason }
  if (found.is === 'unread')
    return { ...of, result: again ? 'not seen' : 'not known', reason: found.reason }
  if (found.is === 'absent')
    return settled(
      { ...of, result: 'different', where: TRACKER, found: 'its task is not there' },
      again,
    )
  const { card } = found
  if (!card)
    return {
      ...{ ...of, result: 'not seen' },
      reason: 'the command that reads a task does not say where its card is',
    }
  if (card.some((name) => same(name, asked))) return { ...of, result: 'seen', where: TRACKER }
  return settled(
    {
      ...{ ...of, result: 'different', where: TRACKER },
      found: card.length ? `it is in ${card.join(', ')}` : 'it is in no column',
    },
    again,
  )
}

/** The id of a task that is only known by its link: a number, a key as in WEB-12, or the end of it. */
function idIn(url: string): string {
  if (!URL.canParse(url)) return url
  const parts = new URL(url).pathname.split('/').filter(Boolean)
  return (
    parts.filter((part) => /^(?:[a-z][a-z0-9]*-)?\d+$/i.test(part)).at(-1) ?? parts.at(-1) ?? url
  )
}

/** A task that is only known by its link, as the command that reads one asks for it. */
export const taskAt = ({ root, env }: Pick<Reader, 'root' | 'env'>, url: string) => {
  const number = trackerIssueNumber(root, env, { id: '', title: '', body: '', url })
  return { id: String(number ?? idIn(url)), url, number }
}

/** What is wrong with a task, or undefined. A tracker can put its own words around a title. */
function wrongWith(
  found: Extract<Look, { is: 'read' | 'absent' }>,
  { url, title, card }: { url: string; title: string; card?: string | undefined },
) {
  if (found.is === 'absent') return `there is no task in ${url}`
  if (found.state === 'closed') return `${url} is closed`
  if (!found.item.title.toLowerCase().includes(title.trim().toLowerCase()))
    return `${url} is “${found.item.title}”`
  return card && found.card && !found.card.some((name) => same(name, card))
    ? `${url} is in ${found.card.join(', ') || 'no column'}, and not in ${card}`
    : undefined
}

/** Whether a task that was just made is there, with its title and in the column where it was put. */
export async function seeTask(
  reader: Reader,
  task: { url: string; title: string; card?: string | undefined },
  again: boolean,
): Promise<ActionSeen> {
  const { url, title } = task
  const of = { action: 'task' as const, asked: title }
  const { number, id } = taskAt(reader, url)
  let found = await look(reader, { id, url })
  if (found.is === 'unbound' && number) found = onHost(reader, number, url)
  if (found.is === 'unbound') return { ...of, result: 'not seen', reason: found.reason }
  if (found.is === 'unread')
    return { ...of, result: again ? 'not seen' : 'not known', reason: found.reason }
  const wrong = wrongWith(found, task)
  return wrong
    ? settled({ ...of, result: 'different', where: TRACKER, found: wrong }, again)
    : { ...of, result: 'seen', where: TRACKER }
}

/** An issue of the code host needs no command to be read. */
function onHost({ root, env }: Reader, number: number, url: string): Look {
  try {
    const read = hostFor(root, env).readIssue(number)
    if (!('issue' in read)) return { is: 'unread', reason: UNREAD }
    const { title } = read.issue
    return { is: 'read', state: 'open', item: { id: String(number), title, body: '', url } }
  } catch {
    return { is: 'unread', reason: UNREAD }
  }
}
