// Reads both versions of the project, so that a build can say what it alters of its own checks (#664). The
// names of the tests that ran on the base are kept by its tree, because a base is not checked twice.
import { existsSync } from 'node:fs'
import { testPaths } from '../check/chosen.js'
import { type Check, CONFIG_PATH, readConfig } from '../check/config.js'
import { conventionCatalog, conventionsIn } from '../check/conventions.js'
import { type CheckOutcome, testsOf } from '../check/run.js'
import { settingIn } from '../check/settings.js'
import { contains, git, treeOf } from '../shared/git.js'
import type { RunState } from '../state/run-state.js'
import {
  readRepositoryState,
  readRunFile,
  writeRepositoryState,
  writeRunFile,
} from '../state/store.js'
import { type Altered, alteredChecks, goneTests, type RanBefore, type Version } from './altered.js'
import { buildBase } from './changes.js'
import type { RunContext } from './context.js'

const FILE = 'base-tests.json'
const KEPT = 5
interface Ran {
  tree: string
  tests: RanBefore
}

function known(store: string, root: string): Ran[] {
  try {
    const value = readRepositoryState(store, 'base-tests', root)
    return Array.isArray(value) ? (value as Ran[]) : []
  } catch {
    // Without them, wl only says less.
    return []
  }
}

/** Keeps the names of the tests that passed on a base, each one as many times as it did. */
export function rememberTests(
  store: string,
  root: string,
  tree: string,
  checks: readonly CheckOutcome[],
): void {
  const tests = Object.fromEntries(
    checks.map((check) => [
      check.name,
      [...testsOf(check).times].flatMap(([name, { passed }]) => Array<string>(passed).fill(name)),
    ]),
  )
  const others = known(store, root).filter((one) => one.tree !== tree)
  writeRepositoryState(store, 'base-tests', root, [{ tree, tests }, ...others].slice(0, KEPT))
}

/**
 * Keeps in the run which tests its base had, because the results of other bases take their place
 * while the build goes on.
 */
export function keepTestsOfBase(store: string, root: string, run: RunState, tree: string): void {
  const own = known(store, root).find((one) => one.tree === tree)
  if (own) writeRunFile(store, run.id, FILE, `${JSON.stringify(own)}\n`)
}

function ranBefore(store: string, run: RunState): Ran | null {
  try {
    return JSON.parse(readRunFile(store, run.id, FILE) ?? 'null') as Ran | null
  } catch {
    return null
  }
}

/** What an update brought from the base is not part of the change, so it is compared with the last one. */
function baseOf(work: string, run: RunState): string | null {
  const updated = run.merging?.base ?? run.gate?.base
  if (updated) return updated
  if (!run.base) return null
  const own = buildBase(work, run)
  return contains(work, run.base, own) ? own : run.base
}

/**
 * Both versions of a file. Most of the names that a convention knows are not in a project, and a process
 * for each of them took a third of a second, so the base says once which files it has.
 */
function versions(work: string, base: string, tree: string, changed: readonly string[]) {
  const there = new Set(git(work, ['ls-tree', '-r', '-z', '--name-only', base]).split('\0'))
  const altered = new Set(changed)
  const read = new Map<string, string | null>()
  const show = (object: string) => {
    if (!read.has(object))
      try {
        read.set(object, git(work, ['show', object]))
      } catch {
        read.set(object, null)
      }
    return read.get(object) ?? null
  }
  const before: Version = (path) => (there.has(path) ? show(`${base}:${path}`) : null)
  const after: Version = (path) => (altered.has(path) ? show(`${tree}:${path}`) : before(path))
  return { before, after }
}

/** A builder that says which files do not count while the checks run decides about its own result (#703). */
function ownSetting({
  before,
  after,
}: Pick<ReturnType<typeof versions>, 'before' | 'after'>): Altered[] {
  const value = (text: string | null): unknown => {
    try {
      return (JSON.parse(text ?? 'null') as Record<string, unknown> | null)?.['rewritten-files']
    } catch {
      return undefined
    }
  }
  return value(before(CONFIG_PATH)) === value(after(CONFIG_PATH))
    ? []
    : [{ path: CONFIG_PATH, reason: 'rewritten-files has another value' }]
}

interface HowChecked {
  altered: Altered[]
  /** Adds the tests that ran on the base and do not run now, once the checks said which ones ran. */
  withTests: (checks: readonly CheckOutcome[]) => Altered[]
}

/**
 * What this change alters of its own checks. The tests that no longer run are only known after the
 * checks, so `withTests` completes the answer then.
 */
export function howChecked(
  { store, root, run, work }: Pick<RunContext, 'store' | 'root' | 'run' | 'work'>,
  tree: string,
  checks: readonly Check[],
): HowChecked {
  const base = baseOf(work, run)
  if (!base) return { altered: [], withTests: () => [] }
  const changed = git(work, ['diff', '--name-only', '--no-renames', '-z', base, tree])
    .split('\0')
    .filter(Boolean)
  if (!changed.length) return { altered: [], withTests: () => [] }
  const config = readConfig(work)
  const own = settingIn(config, 'check-files')
  const compared = {
    changed,
    ...versions(work, base, tree, changed),
    testPaths: testPaths(config, conventionsIn(work).tests),
  }
  const altered = [
    ...ownSetting(compared),
    ...alteredChecks({
      ...compared,
      // A check that has another command now is said apart, and both commands lead to what decides.
      checks: [
        ...checks,
        ...(run.startChecks ?? []).filter(
          ({ name, command }) =>
            checks.find((check) => check.name === name && check.command !== command) !== undefined,
        ),
      ],
      conventions: conventionCatalog(existsSync(work) ? work : root).loaded.values(),
      checkFiles: !own || own === 'none' ? [] : String(own).split(','),
    }),
  ]
  return {
    altered,
    withTests: (outcomes) => {
      const ran = ranBefore(store, run)
      return [
        ...altered,
        ...goneTests({
          ...compared,
          ran: ran?.tests ?? null,
          sameBase: ran?.tree === treeOf(work, base),
          now: new Map(outcomes.map((check) => [check.name, testsOf(check)])),
          altered: altered.some(({ checks }) => checks?.length),
        }),
      ]
    },
  }
}
