// Treat tracker output as data. The grant pins the commands that may read or comment on it.
import { createHash } from 'node:crypto'
import { resolveBindings } from '../integrations/bindings.js'
import { ask, type Policy } from '../policy/policy.js'
import { jsonEntries } from '../shared/json-entries.js'
import { runCommand } from '../shared/process.js'
import { oneLine } from '../shared/text.js'
import { webUrl } from '../shared/web-url.js'
import { startsOwnWork } from '../signals/grant.js'
import type { Queued } from './order.js'

export type { Queued, Task } from './order.js'

/**
 * The commands that read the queue and write in it, with what identifies both. When that changes,
 * the grant no longer covers them.
 */
export function taskBindings(root: string, store: string) {
  const bindings = resolveBindings(root, store)
  const queue = bindings.find(
    ({ point, channel }) => point === 'tasks.queue' && channel === 'command',
  )
  const comment = bindings.find(
    ({ point, channel }) => point === 'tasks.comment' && channel === 'command',
  )
  const fingerprint = queue
    ? createHash('sha256')
        .update(
          JSON.stringify([
            queue.source,
            comment?.source ?? null,
            // Sending twice is part of what the person agrees to. Without it, older grants go on.
            ...(comment?.repeatable ? ['repeatable'] : []),
          ]),
        )
        .digest('hex')
    : undefined
  return { queue, comment, fingerprint }
}

/**
 * The commands that a grant covers now. A policy with routines or signals alone has no queue to read, and what
 * was bound since then stays unread until the person grants it.
 */
export function grantedBindings(grant: Policy, root: string, store: string) {
  if (!grant.queue && startsOwnWork(grant)) return {}
  const { queue, comment, fingerprint } = taskBindings(root, store)
  return queue && fingerprint && grant.queue === fingerprint
    ? { queue, comment }
    : ask('The task bindings changed or were never granted. Review them and grant a policy again.')
}

const ID = /^[a-z0-9][a-z0-9._/-]*$/i
const idOf = (raw: unknown) =>
  typeof raw === 'string' || (typeof raw === 'number' && Number.isSafeInteger(raw))
    ? oneLine(String(raw), 200)
    : ''

/** A name, or a person as a tracker describes them. */
function personOf(raw: unknown) {
  const { login, name } = (raw && typeof raw === 'object' ? raw : { name: raw }) as {
    login?: unknown
    name?: unknown
  }
  const found = [login, name].find((value) => typeof value === 'string' && value.trim())
  return typeof found === 'string' ? oneLine(found, 80) : ''
}

/**
 * What an item says of its turn. A queue could print a field of this name before wl read it, so one
 * that cannot be read is left out and named. Only blockedBy holds the item back: starting work that
 * has to wait would be worse than asking.
 */
function turnFields(entry: Record<string, unknown>, key: string, problems: string[]) {
  const given = Object.fromEntries(
    ['priority', 'position', 'createdAt', 'type', 'blockedBy', 'assignees', 'author'].flatMap(
      (name) =>
        entry[name] === undefined || entry[name] === null || entry[name] === ''
          ? []
          : [[name, entry[name]]],
    ),
  )
  const wrong = (name: string, needs: string) => {
    problems.push(`Item ${key}: its ${name} is not ${needs}, so it does not count.`)
    return {}
  }
  const { priority, position, createdAt, type, blockedBy, assignees, author } = given
  const text = (value: unknown): value is string => typeof value === 'string'
  const number = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value)
  const people = Array.isArray(assignees) ? assignees.map(personOf) : []
  const ids = Array.isArray(blockedBy) ? blockedBy.map(idOf) : []
  return {
    ...(priority === undefined
      ? {}
      : text(priority) || number(priority)
        ? { priority: text(priority) ? oneLine(priority, 40) : priority }
        : wrong('priority', 'a name or a number')),
    ...(position === undefined
      ? {}
      : number(position)
        ? { position }
        : wrong('position', 'a number')),
    ...(createdAt === undefined
      ? {}
      : text(createdAt) && Number.isFinite(Date.parse(createdAt))
        ? { createdAt: new Date(createdAt).toISOString() }
        : wrong('createdAt', 'a date')),
    ...(type === undefined
      ? {}
      : text(type)
        ? { type: oneLine(type, 40).toLowerCase() }
        : wrong('type', 'a name')),
    ...(assignees === undefined
      ? {}
      : Array.isArray(assignees) && people.every(Boolean)
        ? { assignees: people }
        : wrong('assignees', 'a list of names')),
    ...(author === undefined
      ? {}
      : personOf(author)
        ? { author: personOf(author) }
        : wrong('author', 'the name of an account')),
    ...(blockedBy === undefined
      ? {}
      : {
          blockedBy: Array.isArray(blockedBy) && ids.every(Boolean) ? [...new Set(ids)] : null,
        }),
  }
}

/** One object for each line says nothing about a line that is missing, so the last one has to say it. */
const COMPLETE = 'complete'

/** The entries of a complete answer. Half a queue looks like a whole one, so a cut one is refused. */
function entriesOf(text: string): unknown[] {
  const entries = jsonEntries(text)
  if (!entries) return ask('The task queue needs a JSON list or one JSON item per line.')
  if (!text.trim() || text.trim().startsWith('[')) return entries
  const last = entries.at(-1)
  return last && typeof last === 'object' && (last as Record<string, unknown>)[COMPLETE] === true
    ? entries.slice(0, -1)
    : ask(
        'The task queue prints one item per line, and nothing says that it is complete. Print {"complete": true} in the last line, or a JSON list.',
      )
}

const damaged = (id: string, title: unknown, unread: string): Queued => ({
  ...{ id, title: typeof title === 'string' ? title.trim() : '', body: '', url: '', unread },
})

/** One entry, with what is wrong with it when it cannot be a task. */
function itemOf(entry: unknown, place: number, problems: string[]): Queued {
  const fields = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>
  const { id, number, title, body, url } = fields
  const key = idOf(id ?? number)
  // No id has a space, so nothing can wait for this name by mistake.
  if (!ID.test(key))
    return damaged(`item ${place}`, title, 'it has no id, so nothing can wait for it by its name')
  if (typeof title !== 'string' || !title.trim()) return damaged(key, title, 'it has no title')
  if (typeof body !== 'string') return damaged(key, title, 'its body is not a text')
  // A list in a file has no page for each task.
  const none = url === undefined || url === null || url === ''
  const link = none ? '' : typeof url === 'string' ? webUrl(url)?.href : undefined
  if (link === undefined) return damaged(key, title, 'its url is not an HTTP link')
  return { id: key, title: title.trim(), body, url: link, ...turnFields(fields, key, problems) }
}

/**
 * The tasks of what a tracker printed. One that cannot be read stays in its place with the reason, and holds back
 * only what waits for it. What is wrong in a field that can be missing goes to `problems`.
 */
export function parseQueue(text: string, problems: string[] = []): Queued[] {
  const unique = new Map<string, Queued>()
  for (const [index, entry] of entriesOf(text).entries()) {
    const item = itemOf(entry, index + 1, problems)
    const prior = unique.get(item.id)
    unique.set(
      item.id,
      prior && JSON.stringify(prior) !== JSON.stringify(item)
        ? damaged(
            item.id,
            item.title || prior.title,
            'the queue has it twice, with different texts',
          )
        : item,
    )
  }
  const items = [...unique.values()]
  // The page is how the work of a task is found again, so two with the same one could be confused.
  return items.map((item) => {
    const other = item.url && items.find(({ id, url }) => id !== item.id && url === item.url)
    return other ? damaged(item.id, item.title, `${other.id} has the same url`) : item
  })
}

/**
 * Run the command of the queue and read what it prints. Refuses when it fails or when there is too
 * much, because half a queue looks like a whole one.
 */
export async function readQueue(
  root: string,
  env: NodeJS.ProcessEnv,
  command: string,
  problems: string[] = [],
) {
  const result = await runCommand(command, {
    cwd: root,
    env,
    timeoutMs: 30_000,
    captureStdout: true,
  })
  if (result.exitCode !== 0 || result.truncated)
    return ask('The bound task queue command failed or returned too much data.')
  return parseQueue(result.stdout ?? '', problems)
}
