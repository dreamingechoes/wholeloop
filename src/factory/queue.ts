// Treat tracker output as data. The grant pins the commands that may read or comment on it.
import { createHash } from 'node:crypto'
import type { trackerItem } from '../contracts/policy.js'
import type { Value } from '../contracts/schema.js'
import { resolveBindings } from '../integrations/bindings.js'
import { ask, type Policy } from '../policy/policy.js'
import { jsonEntries } from '../shared/json-entries.js'
import { runCommand } from '../shared/process.js'
import { webUrl } from '../shared/web-url.js'

export type Task = Value<typeof trackerItem>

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
        .update(JSON.stringify([queue.source, comment?.source ?? null]))
        .digest('hex')
    : undefined
  return { queue, comment, fingerprint }
}

/**
 * The commands that a grant covers now. A policy with routines alone has no queue to read, and what
 * was bound since then stays unread until the person grants it.
 */
export function grantedBindings(grant: Policy, root: string, store: string) {
  if (!grant.queue && grant.maintain?.length) return {}
  const { queue, comment, fingerprint } = taskBindings(root, store)
  return queue && fingerprint && grant.queue === fingerprint
    ? { queue, comment }
    : ask('The task bindings changed or were never granted. Review them and grant a policy again.')
}

export function parseQueue(text: string): Task[] {
  const entries = jsonEntries(text)
  if (!entries) return ask('The task queue needs a JSON list or one JSON item per line.')
  const unique = new Map<string, Task>()
  const links = new Map<string, string>()
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') return ask('The task queue contains an invalid item.')
    const { id, number, title, body, url } = entry as Record<string, unknown>
    const raw = id ?? number
    const key =
      typeof raw === 'string' || (typeof raw === 'number' && Number.isSafeInteger(raw))
        ? String(raw)
        : ''
    const link = typeof url === 'string' ? webUrl(url)?.href : undefined
    if (
      !/^[a-z0-9][a-z0-9._/-]*$/i.test(key) ||
      typeof title !== 'string' ||
      !title.trim() ||
      typeof body !== 'string' ||
      !link ||
      (links.has(link) && links.get(link) !== key)
    )
      return ask('A queued item needs a stable id, title, body and unique HTTP link.')
    const item = { id: key, title: title.trim(), body, url: link }
    const prior = unique.get(key)
    if (prior && JSON.stringify(prior) !== JSON.stringify(item))
      return ask(`The task queue returned conflicting records for ${key}.`)
    links.set(link, key)
    unique.set(key, item)
  }
  return [...unique.values()]
}

export async function readQueue(root: string, env: NodeJS.ProcessEnv, command: string) {
  const result = await runCommand(command, {
    cwd: root,
    env,
    timeoutMs: 30_000,
    captureStdout: true,
  })
  if (result.exitCode !== 0 || result.truncated)
    return ask('The bound task queue command failed or returned too much data.')
  return parseQueue(result.stdout ?? '')
}

export async function commentOnTask(
  root: string,
  env: NodeJS.ProcessEnv,
  source: string,
  item: Task,
  text: string,
) {
  const result = await runCommand(source, {
    cwd: root,
    timeoutMs: 30_000,
    env: {
      ...env,
      WHOLELOOP_TASK_ID: item.id,
      WHOLELOOP_TASK_URL: item.url,
      WHOLELOOP_TASK_COMMENT: text,
    },
  })
  return result.exitCode === 0
}
