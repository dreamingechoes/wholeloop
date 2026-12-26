// Finds out whether a change needs a file that Git ignores (#703). The checks of the build see such a file
// and the commit does not have it. Only files that appeared during the work and that neither the setup nor
// the checks wrote are tried, because a clean copy costs another setup and another run of the checks.
import { constants, cpSync, lstatSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Check } from '../check/detect.js'
import { type RunOptions, runChecks } from '../check/run.js'
import { array, number, object, string, type Value } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import { ProjectEnvironmentError } from '../integrations/project-runner.js'
import { git, headCommit } from '../shared/git.js'
import { readRun, readRunFile, writeRunFile } from '../state/store.js'
import type { RunContext } from './context.js'
import type { IgnoredFiles } from './exact.js'
import { inCopy } from './sensitivity-trial.js'

const FILE = 'own-files.json'
const kept = object({
  /** When a command of wl was writing files, from and to. */
  times: array(array(number)),
  /** What the checks write by themselves in a clean copy. */
  made: array(string),
})
type Kept = Value<typeof kept>
type Place = Pick<RunContext, 'root' | 'store' | 'run' | 'work'>

/** Some file systems take the time of a file from a clock that is a little behind. */
const BEHIND_MS = 20
const RECORDED = 20
/** Past this, a list is only read again and again. The next clean copy finds out by itself. */
const REMEMBERED = 5000
/** The rest of a checkout can hold data of any size, and a copy of it has to be quick. */
const COPIED_BYTES = 500 * 1024 * 1024
const COPIED_FILES = 50_000

function readKept(store: string, run: string): Kept {
  try {
    const value: unknown = JSON.parse(readRunFile(store, run, FILE) ?? 'null')
    if (matches(kept, value)) return value
  } catch {
    // An unreadable file only costs one more clean copy.
  }
  return { times: [], made: [] }
}

const keep = (store: string, run: string, value: Kept) =>
  writeRunFile(store, run, FILE, `${JSON.stringify(value)}\n`)

/** Runs a command of wl, and remembers when, so that the files it writes are not taken for the change. */
export async function writing<T>(
  { store, run }: Pick<RunContext, 'store' | 'run'>,
  work: () => Promise<T>,
): Promise<T> {
  const from = Date.now()
  try {
    return await work()
  } finally {
    const now = readKept(store, run.id)
    keep(store, run.id, { ...now, times: [...now.times, [from, Date.now()]] })
  }
}

/** Every ignored file of the checkout that is there now, but not the ones of wl. */
const ignoredIn = (work: string) =>
  git(work, ['ls-files', '--others', '--ignored', '--exclude-standard', '-z'])
    .split('\0')
    .filter((path) => path && !path.endsWith('/') && !path.startsWith('.wholeloop/'))

/** The ignored files that appeared or changed since the build started, and that no command of wl wrote. */
function split({ store, run, work }: Place): { found: string[]; others: string[] } {
  const own = readKept(store, run.id)
  const events = readRun(store, run.id)
  const times = [...own.times]
  let preparing: number | null = null
  let start = Number.POSITIVE_INFINITY
  for (const { type, at } of events) {
    if (type === 'build.preparing') preparing = Date.parse(at)
    if (type !== 'build.started') continue
    start = Math.min(start, Date.parse(at))
    // A worktree that is made again gets its files again.
    if (preparing !== null) times.push([preparing, Date.parse(at)])
    preparing = null
  }
  const made = new Set(own.made)
  const found: string[] = []
  const others: string[] = []
  for (const path of ignoredIn(work)) {
    // The time that the system keeps, because a tool can give a file any date it wants.
    const changed = lstatSync(join(work, path), { throwIfNoEntry: false })?.ctimeMs
    if (changed === undefined) continue
    const known =
      changed <= start ||
      made.has(path) ||
      times.some(([from = 0, to = 0]) => changed >= from - BEHIND_MS && changed <= to)
    ;(known ? others : found).push(path)
  }
  return { found, others }
}

function copy(work: string, checkout: string, paths: readonly string[]): void {
  for (const path of paths) {
    mkdirSync(dirname(join(checkout, path)), { recursive: true })
    cpSync(join(work, path), join(checkout, path), {
      ...{ force: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE },
    })
  }
}

const small = (work: string, paths: readonly string[]) =>
  paths.length <= COPIED_FILES &&
  paths.reduce(
    (sum, path) => sum + (lstatSync(join(work, path), { throwIfNoEntry: false })?.size ?? 0),
    0,
  ) <= COPIED_BYTES

/**
 * Runs the checks on a clean copy of what will be committed when there are new ignored files. A failure
 * alone would also blame a project that nobody can set up from its commit, so it only counts when the same
 * copy passes with those files. Null when the change does not need any.
 */
export async function neededIgnored(
  context: Place,
  { tree, checks }: { tree: string; checks: Check[] },
  options: RunOptions,
): Promise<IgnoredFiles | null> {
  const { root, store, run, work } = context
  const { found, others } = split(context)
  if (!found.length) return null
  const told = (files: string[], rest: Omit<IgnoredFiles, 'files' | 'count'>): IgnoredFiles => ({
    ...{ files: files.slice(0, RECORDED), count: files.length },
    ...rest,
  })
  try {
    const result = await inCopy(
      root,
      headCommit(work),
      'copy',
      (git) => {
        git(['read-tree', '--reset', '-u', tree])
      },
      options,
      async (checkout, env) => {
        const missing = (paths: readonly string[]) =>
          paths.filter((path) => !lstatSync(join(checkout, path), { throwIfNoEntry: false }))
        const passes = async () =>
          (await runChecks(checks, { ...options, cwd: checkout, env })).passed
        if (await passes()) {
          const own = readKept(store, run.id)
          const absent = new Set(missing(found))
          const made = [...new Set([...own.made, ...found.filter((path) => !absent.has(path))])]
          if (made.length <= REMEMBERED) keep(store, run.id, { ...own, made })
          return null
        }
        const absent = missing(found)
        // What was there before the work belongs to the machine, as an installed tool does.
        const rest = missing(others)
        if (rest.length && small(work, rest)) {
          copy(work, checkout, rest)
          if (await passes()) return null
        }
        copy(work, checkout, found)
        const files = absent.length ? absent : found
        return told(files, { needed: await passes() })
      },
    )
    return result && 'reason' in result && !('files' in result)
      ? told(found, { needed: false, ...(result.reason ? { reason: result.reason } : {}) })
      : (result as IgnoredFiles | null)
  } catch (error) {
    if (!(error instanceof ProjectEnvironmentError)) throw error
    return told(found, { needed: false, reason: error.message.split('\n')[0] ?? error.message })
  }
}
