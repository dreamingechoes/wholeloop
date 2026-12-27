// Codex rollouts are append-only JSONL. Keep the client's events, usage counters and paths here
// so cost can read them through SessionEntry without depending on the rollout format (#192).
import { closeSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { SessionEntry, TokenUsage, ToolCall, ToolsUsed } from '../../src/install/adapter.js'
import { toolResult } from '../tool-result.js'

type Fields = Record<string, unknown>
type Rollout = { at: string; type: string; payload: Fields }
type Metadata = { file: string; id: string; cwd: string; parent: string | null }

const object = (value: unknown): Fields | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined
const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const number = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0

function record(line: string): Rollout | null {
  try {
    const parsed = object(JSON.parse(line))
    const payload = object(parsed?.payload)
    const at = text(parsed?.timestamp)
    return payload && Number.isFinite(Date.parse(at))
      ? { at, type: text(parsed?.type), payload }
      : null
  } catch {
    return null
  }
}

function metadata(file: string): Metadata | null {
  // The first line holds the session id and cwd. There is no need to read every file's transcript.
  let descriptor: number | undefined
  try {
    descriptor = openSync(file, 'r')
    const buffer = Buffer.alloc(256 * 1024)
    const bytes = readSync(descriptor, buffer, 0, buffer.length, 0)
    const head = record(buffer.toString('utf8', 0, bytes).split('\n', 1)[0] ?? '')
    if (head?.type !== 'session_meta') return null
    const { id, cwd, source, parent_thread_id } = head.payload
    const spawn = object(object(object(source)?.subagent)?.thread_spawn)
    return typeof id === 'string' && typeof cwd === 'string'
      ? { file, id, cwd, parent: text(parent_thread_id) || text(spawn?.parent_thread_id) || null }
      : null
  } catch {
    return null
  } finally {
    if (descriptor !== undefined) closeSync(descriptor)
  }
}

function records(home: string): Metadata[] {
  return ['sessions', 'archived_sessions'].flatMap((folder) => {
    const root = join(home, folder)
    let names: string[]
    try {
      names = readdirSync(root, { recursive: true, encoding: 'utf8' })
    } catch {
      return []
    }
    return names
      .filter((name) => /(?:^|\/)rollout-[^/]+\.jsonl$/.test(name))
      .flatMap((name) => metadata(join(root, name)) ?? [])
  })
}

function usage(fields: Fields | undefined): TokenUsage | null {
  if (
    !fields ||
    typeof fields.input_tokens !== 'number' ||
    typeof fields.output_tokens !== 'number'
  )
    return null
  const cacheRead = number(fields.cached_input_tokens)
  return {
    input: Math.max(0, number(fields.input_tokens) - cacheRead),
    output: number(fields.output_tokens),
    cacheRead,
    cacheWrite: number(fields.cache_write_input_tokens),
  }
}

function delta(current: TokenUsage, previous: TokenUsage): TokenUsage {
  return {
    input: current.input - previous.input,
    output: current.output - previous.output,
    cacheRead: current.cacheRead - previous.cacheRead,
    cacheWrite: current.cacheWrite - previous.cacheWrite,
  }
}

const mention = (input: string) => /(?:^|\s)\$(wl-[\w-]+)(?=\s|$)/.exec(input)?.[1]
// User-role messages injected by Codex CLI 0.175.0, in rollouts without user_message events.
const CLIENT_TEXT = [
  '# AGENTS.md instructions',
  '<skill>',
  '<environment_context>',
  '<user_instructions>',
]
const messageText = (content: unknown) =>
  Array.isArray(content)
    ? content.map((item) => text(object(item)?.text)).join('\n')
    : text(content)

/** Some rollouts record the prompt twice. Prefer the explicit person event when it exists. */
export function parseRollout(content: string, id: string, subagent = false): SessionEntry[] {
  const lines = content.split('\n').flatMap((line) => record(line) ?? [])
  const explicit = lines.some(
    ({ type, payload }) => type === 'event_msg' && payload.type === 'user_message',
  )
  const calls = new Set<string>()
  let previous: TokenUsage | null = null
  const entries: SessionEntry[] = []
  let model = ''
  for (const { at, type, payload } of lines) {
    const item = text(payload.type)
    if (type === 'turn_context') model = text(payload.model)
    if (type === 'event_msg' && item === 'token_count') {
      const info = object(payload.info)
      const total = usage(object(info?.total_token_usage))
      const last = usage(object(info?.last_token_usage))
      const increment = total && previous ? delta(total, previous) : null
      if (total) previous = total
      const more =
        increment && Object.values(increment).every((count) => count >= 0)
          ? increment
          : (last ?? total)
      // Repeated snapshots carry the previous response's usage again.
      if (more && (!increment || Object.values(increment).some(Boolean)))
        entries.push({
          at,
          role: 'agent',
          message: `${id}:${entries.length}`,
          ...(model ? { model } : {}),
          usage: more,
        })
    } else if (
      type === 'response_item' &&
      ['function_call', 'custom_tool_call', 'web_search_call', 'local_shell_call'].includes(item)
    ) {
      const call = text(payload.call_id) || text(payload.id)
      if (!call || !calls.has(call)) entries.push({ at, role: 'agent', toolCalls: 1 })
      if (call) calls.add(call)
    } else if (
      (type === 'event_msg' && item === 'user_message') ||
      (type === 'response_item' && item === 'message' && payload.role === 'user')
    ) {
      const input = text(payload.message) || messageText(payload.content)
      if (
        subagent ||
        (type === 'response_item' &&
          CLIENT_TEXT.some((start) => input.trimStart().startsWith(start)))
      )
        entries.push({ at, role: 'other' })
      else if (!explicit || type === 'event_msg') {
        // Only written messages mark the person here: Codex offers its question tool in plan mode
        // alone, and no recorded answer was available to learn its shape from (#275).
        const skill = mention(input)
        entries.push({ at, role: 'person', ...(skill ? { skill } : {}) })
      }
    } else if (type === 'response_item' && item === 'message' && payload.role === 'assistant') {
      const message = text(payload.id)
      entries.push({
        at,
        role: 'agent',
        ...(message ? { message: `${id}:item:${message}` } : {}),
        ...(!subagent && messageText(payload.content).trimEnd().endsWith('?')
          ? { question: true }
          : {}),
      })
    } else if (
      type === 'response_item' &&
      ['function_call_output', 'custom_tool_call_output'].includes(item)
    ) {
      entries.push({ at, role: 'other' })
    }
  }
  return subagent ? entries.map((entry) => ({ ...entry, subagent: true, subagentId: id })) : entries
}

function read(session: Metadata): SessionEntry[] {
  try {
    return parseRollout(readFileSync(session.file, 'utf8'), session.id, Boolean(session.parent))
  } catch {
    return []
  }
}

/** A session with its subagents, or null when its record is not there. */
function family(home: string, id: string): Metadata[] | null {
  const rollouts = records(home)
  if (!rollouts.some((session) => session.id === id)) return null
  const tree = new Set([id])
  for (let size = 0; size !== tree.size; ) {
    size = tree.size
    for (const session of rollouts)
      if (session.parent && tree.has(session.parent)) tree.add(session.id)
  }
  const found = new Map(
    rollouts
      .filter((session) => tree.has(session.id))
      .reverse()
      .map((session) => [session.id, session]),
  )
  return [...found.values()]
}

/**
 * The entries of a session with those of its subagents. Null when there are none with their use,
 * because a sum without it would be a zero that nobody measured.
 */
export function readSession(home: string, id: string): SessionEntry[] | null {
  const sessions = family(home, id)
  if (!sessions) return null
  const entries = sessions.flatMap(read).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  return entries.some((entry) => entry.usage) ? entries : null
}

/** The finished calls of a tool since a moment, with their arguments and what they answered. */
export function readToolCalls(home: string, id: string, tool: string, since: number): ToolCall[] {
  const session = records(home).find((candidate) => candidate.id === id)
  if (!session) return []
  const calls = new Map<string, ToolCall>()
  for (const line of readFileSync(session.file, 'utf8').split('\n')) {
    const entry = record(line)
    if (entry?.type !== 'event_msg' || entry.payload.type !== 'item_completed') continue
    const item = object(entry.payload.item)
    if (
      item?.type !== 'McpToolCall' ||
      `${item.server}.${item.tool}` !== tool ||
      typeof item.id !== 'string'
    )
      continue
    const start = number(entry.payload.started_at_ms)
    if (start <= since || start > 8.64e15) continue
    const result = object(item.result)
    calls.set(item.id, {
      id: item.id,
      at: new Date(start).toISOString(),
      args: item.arguments,
      result: toolResult(result),
      failed: item.status !== 'completed' || result?.isError === true,
    })
  }
  return [...calls.values()]
}

/** The tools that the session and its subagents called, with the web as one of them. */
export function toolsUsed(home: string, id: string, since: number): ToolsUsed | null {
  const sessions = family(home, id)
  if (!sessions) return null
  const calls: ToolsUsed['calls'] = []
  for (const { file } of sessions)
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const entry = record(line)
      if (entry?.type === 'response_item' && entry.payload.type === 'web_search_call') {
        if (Date.parse(entry.at) > since) calls.push({ tool: 'web', failed: false })
        continue
      }
      if (entry?.type !== 'event_msg' || entry.payload.type !== 'item_completed') continue
      const item = object(entry.payload.item)
      if (item?.type !== 'McpToolCall' || number(entry.payload.started_at_ms) <= since) continue
      calls.push({
        tool: `${item.server}.${item.tool}`,
        failed: item.status !== 'completed' || object(item.result)?.isError === true,
      })
    }
  return { calls, hidden: [] }
}

/**
 * The sessions that worked in a folder during a time, the nearest first. For steps that recorded
 * none.
 */
export function findSessions(home: string, root: string, from: Date, to: Date): string[] {
  const earliest = from.getTime() - 60_000
  const latest = to.getTime() + 60_000
  return records(home)
    .flatMap((session) => {
      const path = relative(root, session.cwd)
      if (session.parent || path === '..' || path.startsWith(`..${sep}`)) return []
      const entries = read(session)
      if (!entries.some((entry) => entry.usage)) return []
      const times = entries
        .map((entry) => Date.parse(entry.at))
        .filter((at) => at >= earliest && at <= latest)
      const distance = Math.min(...times.map((at) => Math.abs(at - from.getTime())))
      return Number.isFinite(distance) ? [{ id: session.id, distance }] : []
    })
    .sort((a, b) => a.distance - b.distance)
    .map((session) => session.id)
}
