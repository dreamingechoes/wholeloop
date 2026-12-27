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

/**
 * The tasks of what a tracker printed. One that is not complete refuses the whole queue, because it
 * can be the first one. What is wrong in a field that can be missing goes to `problems`.
 */
export function parseQueue(text: string, problems: string[] = []): Queued[] {
  const entries = jsonEntries(text)
  if (!entries) return ask('The task queue needs a JSON list or one JSON item per line.')
  const unique = new Map<string, Queued>()
  const links = new Map<string, string>()
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') return ask('The task queue contains an invalid item.')
    const { id, number, title, body, url } = entry as Record<string, unknown>
    const key = idOf(id ?? number)
    // A list in a file has no page for each task.
    const link =
      url === undefined || url === null || url === ''
        ? ''
        : typeof url === 'string'
          ? webUrl(url)?.href
          : undefined
    if (
      !ID.test(key) ||
      typeof title !== 'string' ||
      !title.trim() ||
      typeof body !== 'string' ||
      link === undefined ||
      (link && links.has(link) && links.get(link) !== key)
    )
      return ask(
        'A queued item needs a stable id, a title and a body, and its url has to be an HTTP link of its own.',
      )
    const item = {
      id: key,
      title: title.trim(),
      body,
      url: link,
      ...turnFields(entry as Record<string, unknown>, key, problems),
    }
    const prior = unique.get(key)
    if (prior && JSON.stringify(prior) !== JSON.stringify(item))
      return ask(`The task queue returned conflicting records for ${key}.`)
    if (link) links.set(link, key)
    unique.set(key, item)
  }
  return [...unique.values()]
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
