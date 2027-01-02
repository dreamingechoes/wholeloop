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
import { eventSchemaName } from '../contracts/event-envelope.js'
import { eventSchema } from '../contracts/events.js'
import type { Schema } from '../contracts/schema.js'
import { matches, valid } from '../contracts/validate.js'
import { onDisk } from '../shared/durable.js'
import { ownProcess, type ProcessRecord, processState } from '../shared/processes.js'
import { VERSION } from '../version.js'
import type { ClientSession, NewEvent, RunEvent } from './events.js'
import { canRepeat } from './repeatable.js'
import { repositoryKey } from './repositories.js'
import { beforeWriting, laterVersion } from './written-by.js'

interface RepoEntry {
  path: string
  remote: string | null
  lastUsed: string
}

const runsDir = (store: string) => join(store, 'runs')
const runDir = (store: string, run: string) => join(runsDir(store), run)
/** The log of a run. It is for asking the disk about it: `readRun` reads it, and `appendEvent` adds to it. */
export const eventsFile = (store: string, run: string) => join(runDir(store, run), 'events.jsonl')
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

/**
 * From here on, each event of this process carries this session. Set it once, at the start of a
 * command.
 */
export function setEventSession(session: ClientSession | null): void {
  currentSession = session
}

/** Work starts with these, so they say which wl does it. Here none of their writers can forget it. */
const NAMES_WL: readonly string[] = ['headless.turn-started', 'factory.watch-started']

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
    ...(NAMES_WL.includes(event.type) ? { wl: VERSION } : {}),
    ...event,
  }
}

/**
 * Add what happened to the end of the log of a run. This is the only way to change a run, and
 * nothing written before is ever touched. The event is complete when this returns. What a person decided,
 * what is about to happen outside and what came of it are on the disk too, so a power cut does not take them.
 */
export function appendEvent(
  store: string,
  run: string,
  repo: string,
  event: NewEvent,
  now: Date = new Date(),
): RunEvent {
  const full = fullEvent(run, repo, event, now)
  beforeWriting(store)
  const file = eventsFile(store, run)
  const isNew = !existsSync(file)
  mkdirSync(runDir(store, run), { recursive: true })
  appendLine(file, JSON.stringify(full))
  // The first event of a run also gives a name to its file and to its folder, which the later ones count on.
  if (canRepeat(event.type) && !isNew) return full
  onDisk(file)
  if (isNew) for (const folder of [runDir(store, run), runsDir(store)]) onDisk(folder)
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
 * How a line that a crash cut short ends once wl found it. Its command never ended, so it says nothing. Without
 * this, it would look like one that somebody damaged, of which nobody knows what it said.
 */
const CUT = ' (cut)'

/** What ends the last line of a file, when a crash left it open. It can also have only lost its end of line. */
function ending(file: string): string {
  if (!endsOpen(file)) return ''
  const line = readFileSync(file, 'utf8').split('\n').at(-1) ?? ''
  try {
    JSON.parse(line)
    return '\n'
  } catch {
    return `${CUT}\n`
  }
}

/**
 * One whole line in one write, so that a crash can at worst cut the last one. It is ended here before
 * the next, which would otherwise join it and be lost too.
 */
function appendLine(file: string, line: string): void {
  appendFileSync(file, `${ending(file)}${line}\n`)
}

/** Ends a line that a crash cut short, before somebody reads what comes after it. */
export function closePartialEvent(store: string, run: string): void {
  const file = eventsFile(store, run)
  const end = ending(file)
  if (end && !laterVersion(store)) appendFileSync(file, end)
}

export interface InvalidEvent {
  run: string
  line: number
  /** A crash cut it short, so nobody was told that it was done. The others could say anything. */
  cut?: true
}

/** How a line that could not be read is told to the person. */
export function invalidEventLine({ run, line, cut }: InvalidEvent): string {
  if (cut) return `Run ${run}, line ${line} of events.jsonl was cut short by a crash, and skipped.`
  return `Run ${run}, line ${line} of events.jsonl cannot be read, so nothing is done with that run. Correct or remove the line.`
}

/**
 * The events of a run in their order. A line that is not a valid event is left out and named in
 * `invalid`. A last line that was cut halfway is left out in silence, because its command never
 * ended.
 */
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
      if (line.endsWith(CUT)) {
        invalid?.push({ run, line: index + 1, cut: true })
        continue
      }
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
  beforeWriting(store)
  mkdirSync(dirname(path), { recursive: true })
  const content = `${JSON.stringify({ ...ownProcess(), at: new Date().toISOString(), id: randomBytes(6).toString('hex') })}\n`
  const pending = `${path}.${randomBytes(6).toString('hex')}`
  writeFileSync(pending, content)
  // A power cut could leave the name of the lock without its owner, and then nobody could take it over.
  onDisk(pending)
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

/** The run that each folder of the store holds, in no useful order. */
export function listRunIds(store: string): string[] {
  const dir = runsDir(store)
  return existsSync(dir) ? readdirSync(dir).filter((name) => !name.startsWith('.')) : []
}

/** Write a file beside the events of a run, all of it or nothing. */
export function writeRunFile(store: string, run: string, name: string, content: string): void {
  beforeWriting(store)
  mkdirSync(runDir(store, run), { recursive: true })
  writeAtomic(join(runDir(store, run), name), content)
}

/** A file beside the events of a run, or null when the run does not have it. */
export function readRunFile(store: string, run: string, name: string): string | null {
  const file = join(runDir(store, run), name)
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

/**
 * The repositories where `wl` was used. Empty when the list cannot be read, because each command
 * adds its own again.
 */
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

/** Remember that `wl` was used here now. One path is there only once. */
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
  beforeWriting(store)
  mkdirSync(store, { recursive: true })
  writeAtomic(
    reposFile(store),
    `${JSON.stringify({ schema: 'wholeloop/repos@1', repos }, null, 2)}\n`,
    // Each command adds its own again.
    { keeps: false },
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

/**
 * The settings of the person for every repository, or null. They live beside the store, so they
 * never enter a commit. It throws when the file is broken, because going on without them would
 * change what `wl` may do.
 */
export function readUserConfig(store: string): Record<string, unknown> | null {
  const file = join(store, 'config.json')
  if (!existsSync(file)) return null
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error('The per-user config.json must contain a JSON object.')
  return parsed as Record<string, unknown>
}

/** Replace all of them. Read them before, or the others are lost. */
export function writeUserConfig(store: string, config: Record<string, unknown>): void {
  beforeWriting(store)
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

/**
 * What the person answered in their last repository, to propose it here. They are asked anyway, so
 * whatever cannot be read is left out.
 */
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

/** Remember the answers for the next repository. */
export function writeSetupAnswers(store: string, answers: SetupAnswers): void {
  beforeWriting(store)
  mkdirSync(store, { recursive: true })
  writeAtomic(answersFile(store), `${JSON.stringify(answers, null, 2)}\n`)
}

/**
 * What wl view derives from the records. It joins the work of every project, so it has a folder that
 * only its owner can open.
 */
const viewFile = (store: string, name: string) => join(store, 'view', name)

/** A file of the page or of the costs, or null. */
export function readViewFile(store: string, name: string): string | null {
  const file = viewFile(store, name)
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

/**
 * Write one and give its path. Only this person can read it, because the page has the work of all
 * their projects. It is worked out from the records and is not one, so any version can write it again.
 */
export function writeViewFile(store: string, name: string, content: string): string {
  const file = viewFile(store, name)
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  writeAtomic(file, content, { mode: 0o600, keeps: false })
  return file
}

/**
 * Replaces a file with all of its content, or leaves the one before. The content is always on the disk before it
 * has the name, because a power cut could leave the name with nothing inside. With `keeps`, the name is on the disk
 * too when this returns. Without it, a cut can bring back the file before, which is right for what is worked out.
 */
function writeAtomic(
  file: string,
  content: string,
  { mode, keeps = true }: { mode?: number; keeps?: boolean } = {},
): void {
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, content, { mode })
  onDisk(temporary)
  renameSync(temporary, file)
  if (keeps) onDisk(dirname(file))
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
  'qa',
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
/** What a pass or a check writes again by itself. The rest was decided by somebody, or says what was sent. */
const WORKED_OUT: readonly RepositoryState[] = [
  ...(['factory', 'watch', 'service', 'base-tests', 'runner', 'log', 'isolation'] as const),
]

/** Repository-scoped authorization and queue state stay out of branch-controlled files. */
export function repositoryStatePath(store: string, kind: RepositoryState, root: string) {
  return join(store, kind, `${repositoryKey(store, root)}.json`)
}

/** Whether the store knows anything of this repository besides its runs. */
export const hasRepositoryState = (store: string, root: string): boolean =>
  REPOSITORY_STATES.some((kind) => existsSync(repositoryStatePath(store, kind, root)))

/**
 * A record of the repository as it was written, or null. It is not validated here: compare it with
 * its contract before using it.
 */
export function readRepositoryState(store: string, kind: RepositoryState, root: string): unknown {
  const path = repositoryStatePath(store, kind, root)
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null
}

/**
 * Replace one record of the repository, all of it or nothing. Two commands that write the same one
 * at a time need a lock, because the last one wins.
 */
export function writeRepositoryState(
  store: string,
  kind: RepositoryState,
  root: string,
  value: unknown,
): void {
  beforeWriting(store)
  mkdirSync(join(store, kind), { recursive: true })
  writeAtomic(repositoryStatePath(store, kind, root), `${JSON.stringify(value, null, 2)}\n`, {
    keeps: !WORKED_OUT.includes(kind),
  })
}

/**
 * Each grant by its id. The repository keeps only the last one, and what a change was allowed to do has
 * to be known after that one is replaced (#685).
 */
const grantFile = (store: string, id: string) => join(store, 'grants', `${id}.json`)

/**
 * Keep a grant as it was given, with its own name, for whoever asks later under which one something
 * was done.
 */
export function keepGrant(store: string, id: string, value: unknown): void {
  beforeWriting(store)
  mkdirSync(join(store, 'grants'), { recursive: true })
  writeAtomic(grantFile(store, id), `${JSON.stringify(value, null, 2)}\n`)
}

/** A grant of before, or null when it is not there, cannot be read or its name could be a path. */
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
  beforeWriting(store)
  mkdirSync(directory, { recursive: true })
  appendLine(join(directory, `${watch}.jsonl`), JSON.stringify(fullEvent(watch, repo, event, now)))
}
