// Reads Claude Code's session files for wl cost (#130). The format is the client's own and not
// documented, so everything that depends on it stays in this file, and a line it does not
// recognise is skipped rather than failing the report.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { SessionEntry, TokenUsage, ToolCall, ToolsUsed } from '../../src/install/adapter.js'
import { toolResult } from '../tool-result.js'

/** Output wrapped by the client around what a command printed: not something the person wrote. */
const CLIENT_TEXT = /^<(bash-stdout|bash-stderr|local-command-stdout|local-command-caveat)>/
const SKILL = /<command-name>\/?([^<\s]+)<\/command-name>/

type Line = Record<string, unknown> & {
  type?: string
  timestamp?: string
  isMeta?: boolean
  isSidechain?: boolean
  isCompactSummary?: boolean
  message?: { id?: string; model?: unknown; content?: unknown; usage?: Record<string, number> }
  toolUseResult?: unknown
}

/**
 * Whether a tool result is the person's answer to the client's question tool: the client records
 * the answers next to the result, and a cancelled or empty question has none (#275).
 */
function answered(line: Line): boolean {
  const result = line.toolUseResult
  if (!result || typeof result !== 'object') return false
  const answers = (result as { answers?: unknown }).answers
  return (
    !!answers &&
    typeof answers === 'object' &&
    Object.values(answers).some((value) => typeof value === 'string' && value.trim() !== '')
  )
}

/** One line of a session file as an entry; subagent files hold no person's messages. */
export function parseLine(text: string, subagent = false): SessionEntry | null {
  let line: Line
  try {
    line = JSON.parse(text) as Line
  } catch {
    return null
  }
  const at = line.timestamp
  if (typeof at !== 'string' || !line.message) return null
  if (line.type === 'assistant') {
    const content = Array.isArray(line.message.content)
      ? (line.message.content as { type?: string; text?: string; name?: string }[])
      : []
    const question = content.some(
      (block) =>
        (block?.type === 'text' && block.text?.trimEnd().endsWith('?')) ||
        (block?.type === 'tool_use' && block.name === 'AskUserQuestion'),
    )
    const usage = line.message.usage ?? {}
    return {
      at,
      role: 'agent',
      ...(!subagent && question ? { question: true } : {}),
      message: line.message.id ?? at,
      ...(typeof line.message.model === 'string' ? { model: line.message.model } : {}),
      toolCalls: content.filter((block) => (block as { type?: string })?.type === 'tool_use')
        .length,
      usage: {
        output: usage.output_tokens ?? 0,
        input: usage.input_tokens ?? 0,
        cacheWrite: usage.cache_creation_input_tokens ?? 0,
        cacheRead: usage.cache_read_input_tokens ?? 0,
      } satisfies TokenUsage,
    }
  }
  if (line.type !== 'user') return null
  if (subagent || line.isMeta || line.isSidechain || line.isCompactSummary)
    return { at, role: 'other' }
  const content = line.message.content
  if (typeof content === 'string') {
    if (CLIENT_TEXT.test(content) || content.startsWith('[Request interrupted'))
      return { at, role: 'other' }
    const skill = SKILL.exec(content)?.[1]
    return skill ? { at, role: 'person', skill } : { at, role: 'person' }
  }
  const blocks = Array.isArray(content) ? (content as { type?: string }[]) : []
  if (blocks.some((block) => block?.type === 'tool_result'))
    return answered(line) ? { at, role: 'other', answer: true } : { at, role: 'other' }
  return blocks.some((block) => block?.type === 'text' || block?.type === 'image')
    ? { at, role: 'person' }
    : { at, role: 'other' }
}

function parseFile(file: string, subagent: boolean): SessionEntry[] {
  const entries: SessionEntry[] = []
  for (const text of readFileSync(file, 'utf8').split('\n')) {
    if (!text) continue
    const entry = parseLine(text, subagent)
    if (entry) entries.push(subagent ? { ...entry, subagent: true, subagentId: file } : entry)
  }
  return entries
}

/** They sit in a folder named after the session. */
function subagentFiles(file: string): string[] {
  const folder = join(file.slice(0, -'.jsonl'.length), 'subagents')
  if (!existsSync(folder)) return []
  return readdirSync(folder)
    .filter((name) => name.endsWith('.jsonl'))
    .sort()
    .map((name) => join(folder, name))
}

/** A session's file and its subagents' files. */
function readFiles(file: string): SessionEntry[] {
  const entries = parseFile(file, false)
  for (const subagent of subagentFiles(file)) entries.push(...parseFile(subagent, true))
  return entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

/** Every project folder may hold the session: looking in all of them avoids guessing its name. */
function sessionFile(projects: string, id: string): string | null {
  if (!existsSync(projects) || !/^[\w-]+$/.test(id)) return null
  for (const folder of readdirSync(projects)) {
    const file = join(projects, folder, `${id}.jsonl`)
    if (existsSync(file)) return file
  }
  return null
}

/**
 * The entries of a session with those of its subagents, or null when it is not on this computer.
 */
export function readSession(projects: string, id: string): SessionEntry[] | null {
  const file = sessionFile(projects, id)
  return file ? readFiles(file) : null
}

/** The finished calls of a tool since a moment, with their arguments and what they answered. */
export function readToolCalls(
  projects: string,
  id: string,
  tool: string,
  since: number,
): ToolCall[] {
  const file = sessionFile(projects, id)
  if (!file) return []
  const name = `mcp__${tool.replace('.', '__')}`
  const pending = new Map<string, { at: string; args: unknown }>()
  const results = new Map<string, ToolCall>()
  for (const text of readFileSync(file, 'utf8').split('\n')) {
    let line: Line
    try {
      line = JSON.parse(text) as Line
    } catch {
      continue
    }
    const at = line?.timestamp ?? ''
    if (!(Date.parse(at) > since) || line.isSidechain || line.isCompactSummary) continue
    const content = line.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (
        line.type === 'assistant' &&
        block?.type === 'tool_use' &&
        block.name === name &&
        typeof block.id === 'string'
      )
        pending.set(block.id, { at, args: block.input })
      else if (line.type === 'user' && block?.type === 'tool_result') {
        const call = pending.get(block.tool_use_id)
        if (call && Date.parse(at) >= Date.parse(call.at))
          results.set(block.tool_use_id, {
            ...call,
            id: block.tool_use_id,
            result: toolResult(block.content),
            failed: block.is_error === true,
          })
      }
    }
  }
  return [...results.values()]
}

const WEB = new Set(['WebSearch', 'WebFetch'])
/** The tools that the session and its subagents called, with the web as one of them. */
export function toolsUsed(projects: string, id: string, since: number): ToolsUsed | null {
  const main = sessionFile(projects, id)
  if (!main) return null
  const names = new Map<string, string>()
  const failed = new Set<string>()
  for (const file of [main, ...subagentFiles(main)])
    for (const text of readFileSync(file, 'utf8').split('\n')) {
      let line: Line
      try {
        line = JSON.parse(text) as Line
      } catch {
        continue
      }
      const content = line?.message?.content
      if (!(Date.parse(line?.timestamp ?? '') > since) || !Array.isArray(content)) continue
      for (const block of content) {
        if (block?.type === 'tool_result' && block.is_error === true) failed.add(block.tool_use_id)
        if (block?.type !== 'tool_use' || typeof block.name !== 'string') continue
        const server = /^mcp__(.+?)__(.+)$/.exec(block.name)
        const tool = server ? `${server[1]}.${server[2]}` : WEB.has(block.name) ? 'web' : null
        if (tool) names.set(block.id, tool)
      }
    }
  return {
    calls: [...names].map(([call, tool]) => ({ tool, failed: failed.has(call) })),
    hidden: [],
  }
}

/** The client names a repository's folder after its path, with every other character a dash. */
export const projectFolder = (root: string) => root.replace(/[^a-zA-Z0-9]/g, '-')

/** Slack around the step, so the entry that ran the command before its event still counts. */
const SLACK = 60_000

/**
 * The sessions that worked in a folder during a time, the nearest first. For steps that recorded
 * none.
 */
export function findSessions(projects: string, root: string, from: Date, to: Date): string[] {
  const folder = join(projects, projectFolder(root))
  if (!existsSync(folder)) return []
  const start = from.getTime() - SLACK
  const end = to.getTime() + SLACK
  const found: { id: string; distance: number }[] = []
  for (const name of readdirSync(folder)) {
    if (!name.endsWith('.jsonl')) continue
    const file = join(folder, name)
    // A file last written before the step cannot cover it, so it is not read.
    if (statSync(file).mtimeMs < start) continue
    let distance = Number.POSITIVE_INFINITY
    for (const entry of parseFile(file, false)) {
      const at = Date.parse(entry.at)
      if (at >= start && at <= end) distance = Math.min(distance, Math.abs(at - from.getTime()))
    }
    if (Number.isFinite(distance)) found.push({ id: name.slice(0, -'.jsonl'.length), distance })
  }
  return found.sort((a, b) => a.distance - b.distance).map((item) => item.id)
}
