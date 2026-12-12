// The only code that touches store files (#6, #17). Everything else goes through these functions,
// so the on-disk format can change (for example to SQLite) without touching any command.
import { randomBytes } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import type { ClientSession, NewEvent, RunEvent } from './events.js'

export interface RepoEntry {
  path: string
  remote: string | null
  lastUsed: string
}

const runsDir = (store: string) => join(store, 'runs')
const runDir = (store: string, run: string) => join(runsDir(store), run)
const eventsFile = (store: string, run: string) => join(runDir(store, run), 'events.jsonl')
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
export function fullEvent(run: string, repo: string, event: NewEvent, now: Date = new Date()) {
  return {
    schema: 'wholeloop/event@1',
    at: now.toISOString(),
    run,
    repo,
    ...(currentSession ? { session: currentSession } : {}),
    ...event,
  } as RunEvent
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
  // One whole line per append: a crash can at worst leave a partial last line, which readers skip.
  appendFileSync(eventsFile(store, run), `${JSON.stringify(full)}\n`)
  return full
}

export function readRun(store: string, run: string): RunEvent[] {
  const file = eventsFile(store, run)
  if (!existsSync(file)) return []
  const events: RunEvent[] = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue
    try {
      events.push(JSON.parse(line) as RunEvent)
    } catch {
      // An incomplete final line from an interrupted write; every earlier event is still valid.
    }
  }
  return events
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
  mkdirSync(store, { recursive: true })
  writeAtomic(
    reposFile(store),
    `${JSON.stringify({ schema: 'wholeloop/repos@1', repos }, null, 2)}\n`,
  )
}

function writeAtomic(file: string, content: string): void {
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, content)
  renameSync(temporary, file)
}
