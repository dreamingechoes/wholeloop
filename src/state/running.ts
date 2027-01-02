// What wl has started and not seen end (#789). Each one is a file of its own, because several wl work at the
// same time, and the one that wrote it may be gone when somebody has to end what it left.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { mainRoot } from '../shared/git.js'
import { endOutside } from '../shared/process.js'
import {
  endGroup,
  ownProcess,
  type ProcessRecord,
  processStart,
  processState,
  stopGroup,
} from '../shared/processes.js'
import { program } from '../shared/program.js'
import { MARK, recordStarted, type Starting } from '../shared/running.js'

/** One of the records of what a wl started, until it ended. */
export interface Running extends Starting, ProcessRecord {
  schema: 'wholeloop/running@1'
  /** The wl that started it. While that one goes on, it is the one that ends it. */
  owner: ProcessRecord
  at: string
  /** The repository that it works for, by its first checkout. */
  repo?: string
  /** The mark of the turn where that wl works, when something of this same store started it. */
  parent?: string
  /** The person already heard of it. */
  told?: boolean
  /** When the next wl ended it. It stays until its run goes on, which has to record it and count its time. */
  ended?: string
}

const folderOf = (store: string) => join(store, 'running')
const fileOf = (store: string, mark: string) => join(folderOf(store), `${mark}.json`)

function save(store: string, record: Running) {
  mkdirSync(folderOf(store), { recursive: true })
  const file = fileOf(store, record.mark)
  writeFileSync(`${file}.tmp`, `${JSON.stringify(record)}\n`)
  renameSync(`${file}.tmp`, file)
}

const CLOSED = ['EACCES', 'EPERM', 'EROFS', 'ENOSPC', 'ENOTDIR']
const isClosed = (error: unknown) => CLOSED.includes((error as NodeJS.ErrnoException).code ?? '')

/**
 * What `act` starts is written down in this store. Where it cannot be written, as in the
 * sandbox of a client, it starts without it: whoever started that client is the one that ends everything.
 */
export function keepStarted<T>(
  { store, env, cwd }: { store: string; env: NodeJS.ProcessEnv; cwd: string },
  act: () => T,
): T {
  const place = createHash('sha256').update(store).digest('hex').slice(0, 8)
  const above = env[MARK]
  const parent = above?.startsWith(`${place}-`) ? above : undefined
  // Asked only when something starts, because most commands start nothing.
  let repo: string | null | undefined
  const recorder = {
    place,
    write(starting: Starting, pid: number) {
      const start = processStart(pid)
      if (repo === undefined) repo = mainRoot(cwd)
      try {
        save(store, {
          ...{ schema: 'wholeloop/running@1', ...starting, pid },
          ...(start ? { process: start } : {}),
          ...{ owner: ownProcess(), at: new Date().toISOString() },
          ...(parent ? { parent } : {}),
          ...(repo ? { repo } : {}),
        })
      } catch (error) {
        if (!isClosed(error)) throw error
        return () => Promise.resolve()
      }
      return async () => {
        rmSync(fileOf(store, starting.mark), { force: true })
        await endInside(store, starting.mark, env)
      }
    },
  }
  return recordStarted(recorder, act)
}

/** Everything that may go on. */
export const listRunning = (store: string): Running[] =>
  recorded(store).filter(({ ended }) => !ended)

/** What was ended of this run without its own recovery, to record it there. It is given only once. */
export function takeEnded(store: string, run: string): Running[] {
  const ended = recorded(store).filter((record) => record.ended && record.run === run)
  for (const { mark } of ended) rmSync(fileOf(store, mark), { force: true })
  return ended
}

/** A file that cannot be read is from nobody that can be ended. */
function recorded(store: string): Running[] {
  if (!existsSync(folderOf(store))) return []
  return readdirSync(folderOf(store))
    .filter((name) => name.endsWith('.json'))
    .sort()
    .flatMap((name) => {
      try {
        const record = JSON.parse(readFileSync(join(folderOf(store), name), 'utf8')) as Running
        return record.schema === 'wholeloop/running@1' &&
          Number.isInteger(record.pid) &&
          record.pid > 1
          ? [record]
          : []
      } catch {
        // Another wl can have forgotten it since the folder was read.
        return []
      }
    })
}

/** The processes of a group, whoever they belong to. */
function membersOf(group: number): number[] {
  try {
    return execFileSync(program('ps'), ['-A', '-o', 'pid=,pgid=,stat='], { encoding: 'utf8' })
      .split('\n')
      .map((line) => line.trim().split(/\s+/))
      .filter(([, pgid, stat = '']) => Number(pgid) === group && !stat.startsWith('Z'))
      .map(([pid]) => Number(pid))
  } catch {
    return []
  }
}

/** What a process was started with. ps writes the variables after the command, and hides those of the system. */
const startedWith = (pid: number): string[] =>
  process.platform === 'linux'
    ? readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0')
    : execFileSync(program('ps'), ['-E', '-ww', '-o', 'command=', '-p', String(pid)], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .trim()
        .split(/\s+/)

/**
 * Whether a process was started with this mark. Undefined when nothing says it: its environment cannot be
 * read, or has no mark at all because the program that started it gave it a clean one.
 */
function hasMark(pid: number, mark: string): boolean | undefined {
  try {
    const all = startedWith(pid)
    if (all.includes(`${MARK}=${mark}`)) return true
    return all.some((one) => one.startsWith(`${MARK}=`)) ? false : undefined
  } catch {
    return undefined
  }
}

/** How long a process that is ending can show nothing of itself. */
const ENDING_MS = 1000

/**
 * The processes of its group, and whether each one has its mark. One that is ending is still there and shows
 * no mark, so nobody is told of it until it had time to end. After that, each look is at once.
 */
async function knownMembers({ pid, mark, told }: Running) {
  const until = Date.now() + (told ? 0 : ENDING_MS)
  for (;;) {
    const members = membersOf(pid)
    const marks = members.map((member) => hasMark(member, mark))
    if (!members.length || marks.some((known) => known !== undefined) || Date.now() >= until)
      return { members, marks }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

/**
 * Ends what is certainly of this record. What is left is what goes on and could be of somebody else, with
 * nothing that says whose it is.
 */
async function endProcesses(record: Running): Promise<{ left: number[]; stopped?: true }> {
  const state = processState(record)
  if (state === 'unknown') return { left: [record.pid] }
  // Something else has its number, so its group had ended before.
  if (state === 'reused') return { left: [] }
  if (state === 'same') {
    const how = await stopGroup(record)
    return {
      left: how === false ? [record.pid] : [],
      ...(how === 'stopped' ? { stopped: true } : {}),
    }
  }
  const { members, marks } = await knownMembers(record)
  // A number is not given again while its group has somebody, so one of them says whose all of them are.
  if (!marks.includes(true)) return { left: marks.includes(false) ? [] : members }
  return { left: (await endGroup(record.pid)) ? [] : membersOf(record.pid) }
}

/** Something that may be of wl and that nobody can tell. */
interface Left {
  record: Running
  pids: number[]
  /** The wrapper could not remove what it had started. */
  outside: boolean
  /** The person did not hear of it before. */
  first: boolean
}

async function endRecord(
  store: string,
  record: Running,
  env: NodeJS.ProcessEnv,
  outsideMs?: number,
): Promise<Left[]> {
  const { left: pids, stopped } = await endProcesses(record)
  const outside = record.ends ? !(await endOutside(record.ends, env, outsideMs)) : false
  const inside = await endInside(store, record.mark, env)
  if (!pids.length && !outside) {
    if (stopped && record.run) save(store, { ...record, ended: new Date().toISOString() })
    else rmSync(fileOf(store, record.mark), { force: true })
    return inside
  }
  if (!record.told) save(store, { ...record, told: true })
  return [{ record, pids, outside, first: !record.told }, ...inside]
}

/** A wl that worked in a turn can go on after it, with its check. Its turn ended, so nobody waits for it. */
async function endInside(store: string, mark: string, env: NodeJS.ProcessEnv): Promise<Left[]> {
  const left: Left[] = []
  for (const record of listRunning(store).filter(({ parent }) => parent === mark)) {
    await endOwner(record.owner)
    left.push(...(await endRecord(store, record, env)))
  }
  return left
}

/** Lets it end its own check first. It is certainly ours: only a wl of that turn wrote this record. */
async function endOwner(owner: ProcessRecord): Promise<void> {
  for (const signal of ['SIGTERM', 'SIGKILL'] as const) {
    if (processState(owner) !== 'same') return
    try {
      process.kill(owner.pid, signal)
    } catch {
      return
    }
    const until = Date.now() + 3000
    while (processState(owner) === 'same' && Date.now() < until)
      await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

/** Ends all of these at the same time, whoever started them, each one with this time for its environment. */
export async function endRecords(
  store: string,
  records: readonly Running[],
  env: NodeJS.ProcessEnv,
  outsideMs: number,
): Promise<Left[]> {
  const marks = new Set(records.map(({ mark }) => mark))
  // What works inside another one ends with it.
  const first = records.filter(({ parent }) => !parent || !marks.has(parent))
  return (await Promise.all(first.map((record) => endRecord(store, record, env, outsideMs)))).flat()
}

/**
 * Ends everything that a wl which is gone had started. What nobody can tell whose it is goes on, and comes
 * back here each time until it ends.
 */
export async function endLeft(store: string, env: NodeJS.ProcessEnv): Promise<Left[]> {
  const left: Left[] = []
  for (const record of listRunning(store))
    if (['gone', 'reused'].includes(processState(record.owner)))
      try {
        left.push(...(await endRecord(store, record, env)))
      } catch (error) {
        // In the sandbox of a client, which cannot write it. The next wl outside does it.
        if (!isClosed(error)) throw error
      }
  return left
}

/** What the person reads once about each of them, with how to look at it. */
export const leftLine = ({ record, pids }: Left): string =>
  pids.length
    ? `wl cannot tell whose ${pids.length === 1 ? 'process' : 'processes'} ${pids.join(', ')} ${pids.length === 1 ? 'is' : 'are'}, which may come from: ${record.command}. So it goes on. Look at it with ps -fp ${pids.join(',')}, and end it if it is not yours.`
    : `The environment of the checks could not remove what was left of: ${record.command}. Look at it there, under the name ${record.ends?.turn}.`
