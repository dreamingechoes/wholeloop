// Keep both generations of the client's SQLite records behind the same read-only interface.
import { copyFileSync, existsSync, lstatSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { SessionEntry, TokenUsage, ToolCall } from '../../src/install/adapter.js'
import { toolResult } from '../tool-result.js'

type Fields = Record<string, unknown>
type SessionMeta = { id: string; parentId: string | null; directory: string }

const object = (value: unknown): Fields | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined
const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const number = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
const instant = (ms: number): string | null =>
  ms > 0 && ms <= 8.64e15 ? new Date(ms).toISOString() : null

function blob(value: unknown): Fields | undefined {
  if (typeof value !== 'string') return object(value)
  try {
    return object(JSON.parse(value))
  } catch {
    return undefined
  }
}

// OpenCode keeps reasoning tokens apart from output; providers bill them at output rates, and
// TokenUsage has no reasoning field, so they are folded into output rather than dropped.
function usage(fields: unknown): TokenUsage | null {
  const tokens = object(fields)
  if (!tokens || typeof tokens.input !== 'number' || typeof tokens.output !== 'number') return null
  const cache = object(tokens.cache)
  return {
    input: number(tokens.input),
    output: number(tokens.output) + number(tokens.reasoning),
    cacheRead: number(cache?.read),
    cacheWrite: number(cache?.write),
  }
}

/** Both generations name the provider and the model, in different places. */
function modelOf(fields: Fields): { model?: string } {
  const current = object(fields.model)
  const [provider, model] = current
    ? [text(current.providerID), text(current.id)]
    : [text(fields.providerID), text(fields.modelID)]
  return provider && model ? { model: `${provider}/${model}` } : {}
}

// A person invokes a skill by mentioning it, as in `@wl-plan Trim names`; the mention is stored
// literally in the user message (checked against a live run under OpenCode 2.3.2).
const skillMention = (input: string) => /(?:^|\s)@(wl-[\w-]+)(?=\s|$)/.exec(input)?.[1]

/**
 * The person's answer through the question tool (#275). OpenCode 2.3 records it as a completed
 * `question` part with the answers in its metadata; a question it could not ask ends in an error.
 */
function answer(tool: unknown, state: unknown): { answer?: true } {
  const fields = object(state)
  if (tool !== 'question' || fields?.status !== 'completed') return {}
  const answers = object(fields.metadata)?.answers
  if (answers === undefined) return { answer: true }
  return given(answers) ? { answer: true } : {}
}

/** Whether answers, recorded as one list of choices per question, hold anything chosen. */
const given = (value: unknown): boolean =>
  Array.isArray(value) ? value.some(given) : typeof value === 'string' && value.trim() !== ''

function markSubagent(entries: SessionEntry[], session: SessionMeta): SessionEntry[] {
  if (!session.parentId) return entries
  return entries.map((entry) => ({ ...entry, subagent: true, subagentId: session.id }))
}

type V2Message = { id: string; type: string; at: number; data: Fields }

function parseV2(messages: V2Message[], subagent: boolean): SessionEntry[] {
  const entries: SessionEntry[] = []
  for (const message of messages) {
    const at = instant(message.at)
    if (!at) continue
    const fields = message.data
    if (message.type === 'user') {
      // A child session's first user message is the task its parent handed it, not a person.
      if (subagent) entries.push({ at, role: 'other' })
      else {
        const skill = skillMention(text(fields.text))
        entries.push({ at, role: 'person', ...(skill ? { skill } : {}) })
      }
    } else if (message.type === 'assistant') {
      // One assistant row is one model response; its content parts share the row id, so the
      // usage carried by the row is attached to the first part entry only and counts once.
      // A tool part holds its own result (state.content at time.completed), unlike clients
      // that record tool results as later messages.
      const id = `assistant:${message.id}`
      const tokens = usage(fields.tokens)
      const named = modelOf(fields)
      let counted = false
      const parts = Array.isArray(fields.content) ? fields.content : []
      for (const partValue of parts) {
        const part = object(partValue)
        if (!part) continue
        const partAt = instant(number(object(part.time)?.created) || message.at)
        if (!partAt) continue
        if (part.type === 'tool') {
          entries.push({
            at: partAt,
            role: 'agent',
            message: id,
            toolCalls: 1,
            ...(!subagent && part.name === 'question' ? { question: true } : {}),
            ...(tokens && !counted ? { ...named, usage: tokens } : {}),
          })
          counted = true
          const done = instant(number(object(part.time)?.completed))
          if (done && done >= partAt)
            entries.push({ at: done, role: 'other', ...answer(part.name, part.state) })
        } else if (part.type === 'text' || part.type === 'reasoning') {
          entries.push({
            at: partAt,
            role: 'agent',
            message: id,
            ...(!subagent && part.type === 'text' && text(part.text).trimEnd().endsWith('?')
              ? { question: true }
              : {}),
            ...(tokens && !counted ? { ...named, usage: tokens } : {}),
          })
          counted = true
        }
      }
      if (!counted && tokens)
        entries.push({ at, role: 'agent', message: id, ...named, usage: tokens })
    } else if (message.type === 'synthetic' || message.type === 'system') {
      // Instruction loads and notices are rows OpenCode injects itself, not anything a person
      // or the model wrote.
      entries.push({ at, role: 'other' })
    }
    // idle, agent-switched and model-switched rows carry no cost and are skipped.
  }
  return entries
}

type V1Part = { at: number; data: Fields }
type V1Message = { id: string; at: number; data: Fields; parts: V1Part[] }

function parseV1(messages: V1Message[], subagent: boolean): SessionEntry[] {
  const entries: SessionEntry[] = []
  for (const message of messages) {
    const at = instant(message.at)
    if (!at) continue
    const fields = message.data
    if (fields.role === 'user') {
      if (subagent) entries.push({ at, role: 'other' })
      else {
        const body =
          text(fields.text) ||
          message.parts
            .filter((part) => part.data.type === 'text')
            .map((part) => text(part.data.text))
            .join('\n')
        const skill = skillMention(body)
        entries.push({ at, role: 'person', ...(skill ? { skill } : {}) })
      }
    } else if (fields.role === 'assistant') {
      const id = `assistant:${message.id}`
      const stepFinish = message.parts.find((part) => part.data.type === 'step-finish')
      const tokens = usage(fields.tokens) ?? usage(stepFinish?.data.tokens)
      const named = modelOf(fields)
      let counted = false
      for (const part of message.parts) {
        const partAt = instant(part.at) ?? at
        if (part.data.type === 'text' || part.data.type === 'reasoning') {
          entries.push({
            at: partAt,
            role: 'agent',
            message: id,
            ...(!subagent &&
            part.data.type === 'text' &&
            text(part.data.text).trimEnd().endsWith('?')
              ? { question: true }
              : {}),
            ...(tokens && !counted ? { ...named, usage: tokens } : {}),
          })
          counted = true
        } else if (part.data.type === 'tool') {
          const state = object(part.data.state)
          const start = instant(number(object(state?.time)?.start) || part.at) ?? at
          entries.push({
            at: start,
            role: 'agent',
            message: id,
            toolCalls: 1,
            ...(!subagent && part.data.tool === 'question' ? { question: true } : {}),
            ...(tokens && !counted ? { ...named, usage: tokens } : {}),
          })
          counted = true
          const done = instant(number(object(state?.time)?.end))
          if (done && done >= start)
            entries.push({ at: done, role: 'other', ...answer(part.data.tool, state) })
        } else if (part.data.type === 'compaction') {
          entries.push({ at: partAt, role: 'other' })
        }
        // step-start and step-finish parts carry no entry of their own; the row's tokens are
        // counted once above.
      }
      if (!counted && tokens)
        entries.push({ at, role: 'agent', message: id, ...named, usage: tokens })
    }
  }
  return entries
}

function openDb(path: string): DatabaseSync | null {
  try {
    if (!existsSync(path)) return null
    // Older runtimes must still reach doctor and its upgrade advice.
    const sqlite = process.getBuiltinModule?.('node:sqlite')
    if (!sqlite) return null
    const db = new sqlite.DatabaseSync(path, { readOnly: true })
    // Every conversation shares this file. Without a wait, one being written in another run made
    // this one read as empty, and its cost as unknown. That ends a run under a policy, and a slow
    // disk can take seconds for one write, so this only ends what would stay busy.
    db.exec('PRAGMA busy_timeout = 15000')
    return db
  } catch {
    return null
  }
}

function tableNames(db: DatabaseSync): Set<string> {
  try {
    const rows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Fields[]
    return new Set(rows.map((row) => text(row.name)))
  } catch {
    return new Set()
  }
}

function sessions(db: DatabaseSync, table: string): SessionMeta[] {
  const rows = db.prepare(`SELECT id, parent_id, directory FROM ${table}`).all() as Fields[]
  return rows.flatMap((row) =>
    typeof row.id === 'string'
      ? [{ id: row.id, parentId: text(row.parent_id) || null, directory: text(row.directory) }]
      : [],
  )
}

function tree(db: DatabaseSync, table: string, rootId: string): SessionMeta[] {
  // UNION also terminates if a malformed record links back to a visited session.
  const rows = db
    .prepare(`
    WITH RECURSIVE tree(id, parent_id, directory) AS (
      SELECT id, parent_id, directory FROM ${table} WHERE id = ?
      UNION
      SELECT child.id, child.parent_id, child.directory
      FROM ${table} AS child JOIN tree ON child.parent_id = tree.id
    )
    SELECT id, parent_id, directory FROM tree
  `)
    .all(rootId)
  return rows.map((row) => ({
    id: text(row.id),
    parentId: text(row.parent_id) || null,
    directory: text(row.directory),
  }))
}

function v2Entries(db: DatabaseSync, metas: SessionMeta[]): SessionEntry[] {
  const query = db.prepare(
    'SELECT id, type, time_created, data FROM session_message WHERE session_id = ? ORDER BY seq',
  )
  const entries: SessionEntry[] = []
  for (const meta of metas) {
    const rows = query.all(meta.id) as Fields[]
    const messages: V2Message[] = rows.flatMap((row) => {
      const data = blob(row.data)
      const created = number(object(data?.time)?.created)
      const at = number(row.time_created) || created
      return data && at ? [{ id: text(row.id), type: text(row.type), at, data }] : []
    })
    entries.push(...markSubagent(parseV2(messages, Boolean(meta.parentId)), meta))
  }
  return entries
}

function v1Entries(db: DatabaseSync, metas: SessionMeta[]): SessionEntry[] {
  const messageQuery = db.prepare(
    'SELECT id, time_created, data FROM message WHERE session_id = ? ORDER BY time_created, id',
  )
  const partQuery = db.prepare(
    'SELECT message_id, time_created, data FROM part WHERE session_id = ? ORDER BY time_created, id',
  )
  const entries: SessionEntry[] = []
  for (const meta of metas) {
    const partsByMessage = new Map<string, V1Part[]>()
    for (const row of partQuery.all(meta.id) as Fields[]) {
      const data = blob(row.data)
      if (!data) continue
      const list = partsByMessage.get(text(row.message_id)) ?? []
      list.push({ at: number(row.time_created), data })
      partsByMessage.set(text(row.message_id), list)
    }
    const messages: V1Message[] = (messageQuery.all(meta.id) as Fields[]).flatMap((row) => {
      const data = blob(row.data)
      const at = number(row.time_created) || number(object(data?.time)?.created)
      return data && at
        ? [{ id: text(row.id), at, data, parts: partsByMessage.get(text(row.id)) ?? [] }]
        : []
    })
    entries.push(...markSubagent(parseV1(messages, Boolean(meta.parentId)), meta))
  }
  return entries
}

function readWith(db: DatabaseSync, id: string, tables: Set<string>): SessionEntry[] | null {
  // A session id lives in one generation's tables; v2 is what the current client writes, so
  // it wins when both name the id.
  if (tables.has('session_v2') && tables.has('session_message')) {
    const metas = tree(db, 'session_v2', id)
    if (metas.length) {
      const entries = v2Entries(db, metas).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      return entries.some((entry) => entry.usage) ? entries : null
    }
  }
  if (tables.has('session') && tables.has('message') && tables.has('part')) {
    const metas = tree(db, 'session', id)
    if (metas.length) {
      const entries = v1Entries(db, metas).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      return entries.some((entry) => entry.usage) ? entries : null
    }
  }
  return null
}

/**
 * Whether the database opens with a session table. The client writes a session's messages only
 * as its turns complete, so a readable database without the session means none are written yet.
 */
export function canReadStore(dbPath: string): boolean {
  const db = openDb(dbPath)
  if (!db) return false
  try {
    const tables = tableNames(db)
    return tables.has('session_v2') || tables.has('session')
  } finally {
    db.close()
  }
}

/**
 * A container can still have its database open, and its locks are not seen from this system. What was
 * not yet written into the file is in the one beside it, so both are copied and read here.
 */
export function readElsewhere(dbPath: string, id: string): SessionEntry[] | null {
  const folder = mkdtempSync(join(tmpdir(), 'wl-records-'))
  try {
    const copy = join(folder, 'copy.db')
    for (const end of ['', '-wal'])
      if (lstatSync(dbPath + end, { throwIfNoEntry: false })?.isFile())
        copyFileSync(dbPath + end, copy + end)
    return readSession(copy, id)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/** The entries of a session with those of its subagents, or null when they cannot be read. */
export function readSession(dbPath: string, id: string): SessionEntry[] | null {
  const db = openDb(dbPath)
  if (!db) return null
  try {
    return readWith(db, id, tableNames(db))
  } catch {
    return null
  } finally {
    db.close()
  }
}

/** The V2 tool part contains the native result. An execute part contains program output instead. */
export function readToolCalls(dbPath: string, id: string, name: string, since: number): ToolCall[] {
  const db = openDb(dbPath)
  if (!db) return []
  try {
    const tables = tableNames(db)
    if (tables.has('session_message')) {
      const rows = db
        .prepare('SELECT data FROM session_message WHERE session_id = ? AND type = ? ORDER BY seq')
        .all(id, 'assistant') as Fields[]
      const parts = rows.flatMap(({ data }) => {
        const content = blob(data)?.content
        return Array.isArray(content) ? content : []
      })
      const calls = parts.flatMap((value): ToolCall[] => {
        const part = object(value)
        const state = object(part?.state)
        const time = object(part?.time)
        const start = number(time?.created)
        const at = instant(start)
        if (
          !at ||
          start <= since ||
          number(time?.completed) < start ||
          part?.type !== 'tool' ||
          part.name !== name ||
          typeof part.id !== 'string' ||
          (state?.status !== 'completed' && state?.status !== 'error')
        )
          return []
        return [
          {
            id: part.id,
            at,
            args: state.input,
            result: toolResult(state.content),
            failed: state.status !== 'completed',
          },
        ]
      })
      if (calls.length) return calls
    }
    if (!tables.has('part')) return []
    const rows = db
      .prepare('SELECT data FROM part WHERE session_id = ? ORDER BY time_created, id')
      .all(id) as Fields[]
    return rows.flatMap(({ data }): ToolCall[] => {
      const part = blob(data)
      const state = object(part?.state)
      const time = object(state?.time)
      const start = number(time?.start)
      const at = instant(start)
      if (
        !at ||
        start <= since ||
        number(time?.end) < start ||
        part?.type !== 'tool' ||
        part.tool !== name ||
        typeof part.callID !== 'string' ||
        (state?.status !== 'completed' && state?.status !== 'error')
      )
        return []
      return [
        {
          id: part.callID,
          at,
          args: state.input,
          result: state.output,
          failed: state.status !== 'completed',
        },
      ]
    })
  } finally {
    db.close()
  }
}

/** Every completed tool call of the session and its subagents, by the client's own tool name. */
export function toolNames(
  dbPath: string,
  id: string,
  since: number,
): { name: string; failed: boolean }[] | null {
  const db = openDb(dbPath)
  if (!db) return null
  try {
    const tables = tableNames(db)
    const own = (table: string) => {
      const metas = sessions(db, table)
      if (!metas.some((meta) => meta.id === id)) return []
      return [id, ...metas.flatMap((meta) => (meta.parentId === id ? [meta.id] : []))]
    }
    const found: { name: string; failed: boolean }[] = []
    const add = (name: unknown, start: number, status: unknown) => {
      if (
        typeof name === 'string' &&
        start > since &&
        (status === 'completed' || status === 'error')
      )
        found.push({ name, failed: status === 'error' })
    }
    const recent =
      tables.has('session_v2') && tables.has('session_message') ? own('session_v2') : []
    for (const session of recent)
      for (const { data } of db
        .prepare('SELECT data FROM session_message WHERE session_id = ? AND type = ?')
        .all(session, 'assistant') as Fields[]) {
        const content = blob(data)?.content
        for (const value of Array.isArray(content) ? content : []) {
          const part = object(value)
          if (part?.type === 'tool')
            add(part.name, number(object(part.time)?.created), object(part.state)?.status)
        }
      }
    const earlier = tables.has('session') && tables.has('part') ? own('session') : []
    for (const session of earlier)
      for (const { data } of db
        .prepare('SELECT data FROM part WHERE session_id = ?')
        .all(session) as Fields[]) {
        const part = blob(data)
        const state = object(part?.state)
        if (part?.type === 'tool') add(part.tool, number(object(state?.time)?.start), state?.status)
      }
    return recent.length || earlier.length ? found : null
  } catch {
    return null
  } finally {
    db.close()
  }
}

function within(root: string, directory: string): boolean {
  const path = relative(root, directory)
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`))
}

function candidates(
  db: DatabaseSync,
  tables: Set<string>,
  root: string,
  from: number,
  to: number,
  seen: Set<string>,
): { id: string; distance: number }[] {
  const families: { table: string; entries: (metas: SessionMeta[]) => SessionEntry[] }[] = []
  if (tables.has('session_v2') && tables.has('session_message'))
    families.push({ table: 'session_v2', entries: (metas) => v2Entries(db, metas) })
  if (tables.has('session') && tables.has('message') && tables.has('part'))
    families.push({ table: 'session', entries: (metas) => v1Entries(db, metas) })
  const found: { id: string; distance: number }[] = []
  for (const family of families) {
    for (const meta of sessions(db, family.table)) {
      if (meta.parentId || seen.has(meta.id) || !within(root, meta.directory)) continue
      seen.add(meta.id)
      const entries = family.entries([meta])
      if (!entries.some((entry) => entry.usage)) continue
      const times = entries
        .map((entry) => Date.parse(entry.at))
        .filter((at) => at >= from - 60_000 && at <= to + 60_000)
      if (!times.length) continue
      found.push({ id: meta.id, distance: Math.min(...times.map((at) => Math.abs(at - from))) })
    }
  }
  return found
}

/**
 * The sessions that worked in a folder during a time, the nearest first. For steps that recorded
 * none.
 */
export function findSessions(dbPath: string, root: string, from: Date, to: Date): string[] {
  const db = openDb(dbPath)
  if (!db) return []
  try {
    return candidates(db, tableNames(db), root, from.getTime(), to.getTime(), new Set())
      .sort((a, b) => a.distance - b.distance)
      .map((session) => session.id)
  } catch {
    return []
  } finally {
    db.close()
  }
}
