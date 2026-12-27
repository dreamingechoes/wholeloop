// The only code that touches store files (#6, #17). Everything else goes through these functions,
// so the on-disk format can change (for example to SQLite) without touching any command.
import { createHash, randomBytes } from 'node:crypto'
import {
  appendFileSync,
  closeSync,
  existsSync,
  fstatSync,
  linkSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import eventV1 from '../../schemas/event@1.json' with { type: 'json' }
import { eventSchema, eventSchemaName } from '../contracts/events.js'
import type { Schema } from '../contracts/schema.js'
import { matches, valid } from '../contracts/validate.js'
import { ownProcess, type ProcessRecord, processState } from '../shared/processes.js'
import type { ClientSession, NewEvent, RunEvent } from './events.js'
import { repositoryKey } from './repositories.js'

export interface RepoEntry {
  path: string
  remote: string | null
  lastUsed: string
}

const runsDir = (store: string) => join(store, 'runs')
const runDir = (store: string, run: string) => join(runsDir(store), run)
const eventsFile = (store: string, run: string) => join(runDir(store, run), 'events.jsonl')
const NEWLINE = 0x0a
const reposFile = (store: string) => join(store, 'repos.json')

/** Run ids are the slug plus a short random suffix, so a slug can be reused after it is done. */
export function newRunId(slug: string): string {
  return `${slug}-${randomBytes(3).toString('hex')}`
}

/**
 * The client session of the command being run, stamped on every event it records (#129). It is set
 * once per command by the CLI: threading the environment through every writer would touch each
 * command for a value none of them uses.
 */
let currentSession: ClientSession | null = null

export function setEventSession(session: ClientSession | null): void {
  currentSession = session
}

/** An event as appendEvent would record it, so a command can measure before it records (#254). */
export function fullEvent(
  run: string,
  repo: string,
  event: NewEvent,
  now: Date = new Date(),
): RunEvent {
  return {
    schema: eventSchemaName,
    at: now.toISOString(),
    run,
    repo,
    ...(currentSession ? { session: currentSession } : {}),
    ...event,
  }
}

export function appendEvent(
  store: string,
  run: string,
  repo: string,
  event: NewEvent,
  now: Date = new Date(),
): RunEvent {
  const full = fullEvent(run, repo, event, now)
  mkdirSync(runDir(store, run), { recursive: true })
  appendLine(eventsFile(store, run), JSON.stringify(full))
  return full
}

/** Whether a crash cut the last line of a file short. Only its last byte is read, at every append. */
function endsOpen(file: string): boolean {
  let open: number
  try {
    open = openSync(file, 'r')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
  try {
    const { size } = fstatSync(open)
    const last = Buffer.alloc(1)
    return size > 0 && readSync(open, last, 0, 1, size - 1) === 1 && last[0] !== NEWLINE
  } finally {
    closeSync(open)
  }
}

/**
 * One whole line in one write, so that a crash can at worst cut the last one. It is ended here before
 * the next, which would otherwise join it and be lost too.
 */
function appendLine(file: string, line: string): void {
  appendFileSync(file, `${endsOpen(file) ? '\n' : ''}${line}\n`)
}

/** Ends a line that a crash cut short, before somebody reads what comes after it. */
export function closePartialEvent(store: string, run: string): void {
  const file = eventsFile(store, run)
  if (endsOpen(file)) appendFileSync(file, '\n')
}

export interface InvalidEvent {
  run: string
  line: number
}

export function invalidEventLine({ run, line }: InvalidEvent): string {
  return `Run ${run}, line ${line} of events.jsonl: invalid event skipped.`
}

export function readRun(store: string, run: string, invalid?: InvalidEvent[]): RunEvent[] {
  const file = eventsFile(store, run)
  if (!existsSync(file)) return []
  const events: RunEvent[] = []
  const lines = readFileSync(file, 'utf8').split('\n')
  for (const [index, line] of lines.entries()) {
    if (!line) continue
    let value: unknown
    try {
      value = JSON.parse(line)
    } catch {
      // Only a missing final newline can indicate an append interrupted before the line ended.
      if (index === lines.length - 1) continue
    }
    if (matches(eventSchema, value)) events.push(value)
    // The v1 schema is frozen: every valid v1 shape is also a v2 shape apart from its tag.
    else if (valid(eventV1 as unknown as Schema, value)) events.push(value as RunEvent)
    else invalid?.push({ run, line: index + 1 })
  }
  return events
}

/**
 * The first event of a run and those of some types. A comparison over every run reads only what it
 * needs, because checking every line of hundreds of runs would be the slowest part of a command.
 */
export function readRunTypes(
  store: string,
  run: string,
  types: ReadonlySet<RunEvent['type']>,
): RunEvent[] {
  const text = readRunFile(store, run, 'events.jsonl')
  return (text ?? '').split('\n').flatMap((line, index) => {
    if (!line || (index && !types.has(TYPE.exec(line)?.[1] as RunEvent['type']))) return []
    try {
      const value: unknown = JSON.parse(line)
      return matches(eventSchema, value) ? [value] : []
    } catch {
      return []
    }
  })
}
// Every nested object comes after the type of the event, and a quote inside a text is escaped.
const TYPE = /"type":"([^"]+)"/

function lockPath(store: string, root: string, task: string) {
  const key = createHash('sha256')
    .update(repositoryKey(store, root))
    .update('\0')
    .update(task)
    .digest('hex')
  return join(store, 'locks', key)
}

interface RepositoryLock {
  path: string
  /** `unknown` when the lock has no readable owner, or its owner cannot be told from another. */
  state: 'held' | 'gone' | 'unknown'
  owner?: ProcessRecord & { at: string }
}

/** Who holds a task, or null when nobody does. */
export function repositoryLock(store: string, root: string, task: string): RepositoryLock | null {
  const path = lockPath(store, root, task)
  if (!existsSync(path)) return null
  let owner: RepositoryLock['owner']
  try {
    const { pid, process, at } = JSON.parse(readFileSync(path, 'utf8'))
    if (Number.isSafeInteger(pid) && pid > 0 && typeof at === 'string')
      owner = { pid, at, ...(typeof process === 'string' ? { process } : {}) }
  } catch {
    // Released a moment ago, or left by a version that recorded no owner.
    if (!existsSync(path)) return null
  }
  if (!owner) return { path, state: 'unknown' }
  const state = processState(owner)
  return {
    path,
    owner,
    state: state === 'same' ? 'held' : state === 'unknown' ? 'unknown' : 'gone',
  }
}

/**
 * One file prevents two unattended controllers from advancing the same run. It names its owner
 * from the moment it exists, because a crash could otherwise leave a lock that says nothing.
 */
export function lockRepositoryTask(store: string, root: string, task: string): (() => void) | null {
  const path = lockPath(store, root, task)
  mkdirSync(dirname(path), { recursive: true })
  const content = `${JSON.stringify({ ...ownProcess(), at: new Date().toISOString(), id: randomBytes(6).toString('hex') })}\n`
  const pending = `${path}.${randomBytes(6).toString('hex')}`
  writeFileSync(pending, content)
  try {
    linkSync(pending, path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return null
    throw error
  } finally {
    rmSync(pending)
  }
  return () => {
    // Only its own lock: another controller may have replaced this one.
    if (existsSync(path) && readFileSync(path, 'utf8') === content) rmSync(path)
  }
}

/** Take a task that is free or whose owner is gone. A second lock keeps two from replacing it. */
export function takeRepositoryTask(store: string, root: string, task: string): (() => void) | null {
  const free = lockRepositoryTask(store, root, task)
  if (free || repositoryLock(store, root, task)?.state !== 'gone') return free
  const done = takeRepositoryTask(store, root, `${task} takeover`)
  if (!done) return null
  try {
    if (repositoryLock(store, root, task)?.state === 'gone') rmSync(lockPath(store, root, task))
    return lockRepositoryTask(store, root, task)
  } finally {
    done()
  }
}

export function listRunIds(store: string): string[] {
  const dir = runsDir(store)
  return existsSync(dir) ? readdirSync(dir).filter((name) => !name.startsWith('.')) : []
}

export function writeRunFile(store: string, run: string, name: string, content: string): void {
  mkdirSync(runDir(store, run), { recursive: true })
  writeAtomic(join(runDir(store, run), name), content)
}

export function readRunFile(store: string, run: string, name: string): string | null {
  const file = join(runDir(store, run), name)
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

export function readRepos(store: string): RepoEntry[] {
  const file = reposFile(store)
  if (!existsSync(file)) return []
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { repos?: RepoEntry[] }
    return Array.isArray(parsed.repos) ? parsed.repos : []
  } catch {
    return []
  }
}

export function registerRepo(
  store: string,
  path: string,
  remote: string | null,
  now: Date = new Date(),
): void {
  const repos = readRepos(store).filter((entry) => entry.path !== path)
  repos.push({ path, remote, lastUsed: now.toISOString() })
  repos.sort((a, b) => a.path.localeCompare(b.path))
  writeRepos(store, repos)
}

function writeRepos(store: string, repos: RepoEntry[]): void {
  mkdirSync(store, { recursive: true })
  writeAtomic(
    reposFile(store),
    `${JSON.stringify({ schema: 'wholeloop/repos@1', repos }, null, 2)}\n`,
  )
}

/** The list of used repositories after one of them moved. */
export function moveRepo(store: string, from: string, to: string): void {
  const known = readRepos(store).find((entry) => entry.path === from)
  if (!known) return
  registerRepo(store, to, known.remote, new Date(known.lastUsed))
  writeRepos(
    store,
    readRepos(store).filter((entry) => entry.path !== from),
  )
}

// User overrides belong beside the store, so they never enter a repository commit.
export function readUserConfig(store: string): Record<string, unknown> | null {
  const file = join(store, 'config.json')
  if (!existsSync(file)) return null
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error('The per-user config.json must contain a JSON object.')
  return parsed as Record<string, unknown>
}

export function writeUserConfig(store: string, config: Record<string, unknown>): void {
  mkdirSync(store, { recursive: true })
  writeAtomic(join(store, 'config.json'), `${JSON.stringify(config, null, 2)}\n`)
}

/**
 * What the person answered in the last repository that they got ready (#627). It is only proposed in the
 * next one: as a setting of theirs, it would also change the repositories that they already use.
 */
const ANSWERS = ['work', 'client', 'models', 'plan', 'easy', 'build', 'hard', 'review'] as const
export type SetupAnswers = Partial<Record<(typeof ANSWERS)[number], string>>
const answersFile = (store: string) => join(store, 'setup.json')

export function readSetupAnswers(store: string): SetupAnswers {
  try {
    const parsed: unknown = JSON.parse(readFileSync(answersFile(store), 'utf8'))
    if (!parsed || typeof parsed !== 'object') return {}
    return Object.fromEntries(
      Object.entries(parsed).filter(
        ([name, value]) => ANSWERS.some((known) => known === name) && typeof value === 'string',
      ),
    )
  } catch {
    // A proposal that cannot be read is no reason to stop, because the person is asked anyway.
    return {}
  }
}

export function writeSetupAnswers(store: string, answers: SetupAnswers): void {
  mkdirSync(store, { recursive: true })
  writeAtomic(answersFile(store), `${JSON.stringify(answers, null, 2)}\n`)
}

/**
 * What wl view derives from the records. It joins the work of every project, so it has a folder that
 * only its owner can open.
 */
const viewFile = (store: string, name: string) => join(store, 'view', name)

export function readViewFile(store: string, name: string): string | null {
  const file = viewFile(store, name)
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

export function writeViewFile(store: string, name: string, content: string): string {
  const file = viewFile(store, name)
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  writeAtomic(file, content, 0o600)
  return file
}

function writeAtomic(file: string, content: string, mode?: number): void {
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, content, { mode })
  renameSync(temporary, file)
}

const REPOSITORY_STATES = [
  'policy',
  'factory',
  'maintenance',
  'signals',
  'watch',
  'service',
  'hold',
  'intake',
  'base-tests',
  'notices',
  'runner',
  'reviews',
  'log',
  'settings',
  'isolation',
  'rehearsal',
  'setup',
  'rollouts',
  'learning',
  'checks',
  'accepted',
] as const
type RepositoryState = (typeof REPOSITORY_STATES)[number]

/** Repository-scoped authorization and queue state stay out of branch-controlled files. */
export function repositoryStatePath(store: string, kind: RepositoryState, root: string) {
  return join(store, kind, `${repositoryKey(store, root)}.json`)
}

export const hasRepositoryState = (store: string, root: string): boolean =>
  REPOSITORY_STATES.some((kind) => existsSync(repositoryStatePath(store, kind, root)))

export function readRepositoryState(store: string, kind: RepositoryState, root: string): unknown {
  const path = repositoryStatePath(store, kind, root)
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null
}

export function writeRepositoryState(
  store: string,
  kind: RepositoryState,
  root: string,
  value: unknown,
): void {
  mkdirSync(join(store, kind), { recursive: true })
  writeAtomic(repositoryStatePath(store, kind, root), `${JSON.stringify(value, null, 2)}\n`)
}

/**
 * Each grant by its id. The repository keeps only the last one, and what a change was allowed to do has
 * to be known after that one is replaced (#685).
 */
const grantFile = (store: string, id: string) => join(store, 'grants', `${id}.json`)

export function keepGrant(store: string, id: string, value: unknown): void {
  mkdirSync(join(store, 'grants'), { recursive: true })
  writeAtomic(grantFile(store, id), `${JSON.stringify(value, null, 2)}\n`)
}

export function readGrant(store: string, id: string): unknown {
  if (!/^[\w-]+$/.test(id) || !existsSync(grantFile(store, id))) return null
  try {
    return JSON.parse(readFileSync(grantFile(store, id), 'utf8'))
  } catch {
    return null
  }
}

/**
 * A watch's passes belong to no run. They have a log of their own because every command reads
 * all run logs, and a week of passes there would slow each one down.
 */
export function appendWatchEvent(
  store: string,
  watch: string,
  repo: string,
  event: NewEvent,
  now: Date,
): void {
  const directory = join(store, 'watch-logs')
  mkdirSync(directory, { recursive: true })
  appendLine(join(directory, `${watch}.jsonl`), JSON.stringify(fullEvent(watch, repo, event, now)))
}
