// What a change alters of the way it is judged (#664). The command of a check can stay the same while what it
// runs is another thing, so the definitions behind it are compared in the base and in the change. It knows no
// tool by its name: it follows the words of the commands through the files that the conventions read.
import { basename, dirname, extname, posix } from 'node:path'
import type { Check } from '../check/config.js'
import { matchesTestPath } from '../check/test-paths.js'
import { fileCount, type TestResults } from '../check/tests.js'
import type { ConventionFile } from '../contracts/conventions.js'
import type { Value } from '../contracts/schema.js'
import type { alteredCheck } from '../contracts/shared.js'

export type Altered = Value<typeof alteredCheck>

/** One version of the project: a file by its path, or null when it is not there. */
export type Version = (path: string) => string | null

interface Compared {
  changed: readonly string[]
  before: Version
  after: Version
  /** The commands of the checks when the build started, and now. */
  checks: readonly Check[]
  conventions: Iterable<ConventionFile>
  testPaths: readonly string[]
  /** What the project says that decides and no command names. */
  checkFiles: readonly string[]
}

const PIPELINE =
  /^(?:\.github\/(?:workflows|actions)\/|\.circleci\/|\.buildkite\/|\.gitlab-ci\.ya?ml$|\.gitlab\/ci\/|\.woodpecker(?:\/|\.ya?ml$)|\.drone\.ya?ml$|azure-pipelines[\w.-]*\.ya?ml$|bitbucket-pipelines\.ya?ml$|(?:.*\/)?Jenkinsfile$)/
/** Files that have another name than their tool. The others are found by the word of the command. */
const KNOWN: readonly [file: RegExp, tool: string][] = [
  [/^tsconfig[\w.-]*\.json$/, 'tsc'],
  [/^vite\.config\.\w+$/, 'vitest'],
  [/^conftest\.py$/, 'pytest'],
]
const CONFIG = new Set(
  '.json .jsonc .json5 .yml .yaml .toml .ini .cfg .conf .xml .neon .dist .properties .rc'.split(
    ' ',
  ),
)
/** Words that say nothing of which tool runs. A data file can have any of them as its name. */
const COMMON = new Set(
  'test tests check checks run exec lint build start all and the src lib bin node npm npx sh bash env config'.split(
    ' ',
  ),
)
const NAMES_SHOWN = 3

/** The words of a command, without its quotes and signs. */
export const words = (text: string) =>
  text
    .split(/[\s"'`;|&()<>{}[\]=,$@\\]+/)
    .map((word) => word.replace(/^\.\//, '').replace(/:$/, ''))
    .filter(Boolean)

/** A target and the lines under it, which are the ones with more space before them. */
function blockAt(lines: readonly string[], start: number): string {
  const depth = (line: string) => line.length - line.trimStart().length
  const first = lines[start] ?? ''
  let end = start + 1
  while (end < lines.length && (!lines[end]?.trim() || depth(lines[end] ?? '') > depth(first)))
    end++
  return lines.slice(start, end).join('\n').trimEnd()
}

/** What each name of a file runs. A file that cannot be read defines nothing. */
function definitions(text: string | null, { key, pattern }: { key?: string; pattern?: string }) {
  const found = new Map<string, string>()
  const add = (name: string, what: string) =>
    found.set(name, [found.get(name), what].filter(Boolean).join('\n'))
  if (text === null) return found
  if (pattern) {
    const lines = text.split(/\r?\n/)
    const one = new RegExp(pattern)
    for (const [at, line] of lines.entries()) {
      const name = one.exec(line)?.[1]
      if (name) add(name, blockAt(lines, at))
    }
    return found
  }
  try {
    let value: unknown = JSON.parse(text)
    for (const part of key?.split('.') ?? [])
      value = value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : null
    for (const [name, what] of Object.entries(value ?? {})) add(name, JSON.stringify(what))
  } catch {
    // The checks themselves fail with a file that cannot be read.
  }
  return found
}

/** The lines that give a value to a word, such as a variable that the command of a target uses. */
const assigned = (text: string | null, word: string) => {
  const own = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return (text ?? '')
    .split(/\r?\n/)
    .filter((line) =>
      new RegExp(`^\\s*(?:export\\s+|override\\s+)?${own}\\s*(?::=|::=|\\?=|\\+=|=)`).test(line),
    )
    .join('\n')
}

/** The parts of a configuration file by their name, or null when its form is not one with parts. */
function parts(path: string, text: string | null): Map<string, string> | null {
  if (text === null) return null
  if (extname(path) === '.json') {
    try {
      const value: unknown = JSON.parse(text)
      return new Map(
        Object.entries(value ?? {}).map(([name, part]) => [name, JSON.stringify(part)]),
      )
    } catch {
      return null
    }
  }
  if (!['.toml', '.ini', '.cfg'].includes(extname(path))) return null
  const found = new Map<string, string>()
  let name = ''
  for (const line of text.split(/\r?\n/)) {
    name = /^\s*\[+([^\]]+)\]+\s*(?:#.*)?$/.exec(line)?.[1]?.trim() ?? name
    if (name) found.set(name, `${found.get(name) ?? ''}${line.trim()}\n`)
  }
  return found
}

interface Reached {
  words: Set<string>
  /** The names that the check reaches, by their file. */
  names: Map<string, Set<string>>
}
interface Definitions {
  file: string
  json: boolean
  before: Map<string, string>
  after: Map<string, string>
}

/** Every word that a check reaches: the ones of its command, and of each definition that they name. */
function reach(
  command: string,
  files: readonly Definitions[],
  { before, after }: Compared,
): Reached {
  const seen = new Set<string>()
  const names = new Map<string, Set<string>>()
  const waiting = words(command)
  for (let word = waiting.pop(); word !== undefined; word = waiting.pop()) {
    if (seen.has(word)) continue
    seen.add(word)
    for (const { file, json, before: old, after: now } of files) {
      // A runner of several can name them with a star, and call the package manager before the name.
      const wanted = word.replace(/^(?:npm|pnpm|yarn|bun):/, '')
      const star = wanted.endsWith('*') ? wanted.slice(0, -1) : null
      for (const name of new Set([...old.keys(), ...now.keys()])) {
        const named = star === null ? name === wanted : name.startsWith(star)
        const hook =
          json &&
          [`pre${wanted}`, `post${wanted}`, `pre-${wanted}`, `post-${wanted}`].includes(name)
        if (!named && !hook) continue
        names.set(file, (names.get(file) ?? new Set()).add(name))
        for (const text of [old.get(name), now.get(name)]) if (text) waiting.push(...words(text))
      }
      if (!json && /^[A-Za-z_]\w*$/.test(word))
        for (const side of [before, after]) waiting.push(...words(assigned(side(file), word)))
    }
  }
  return { words: seen, names }
}

/** Whether a word of a command is the name of the tool that a file or a part of one configures. */
function configures(name: string, reached: ReadonlySet<string>): boolean {
  const own = name.toLowerCase().replace(/^\.+/, '')
  return [...reached]
    .flatMap((word) => [word, ...word.split(/[-/:]/)])
    .map((word) => word.toLowerCase())
    .some(
      (word) => word.length > 2 && !COMMON.has(word) && /^[a-z]/.test(word) && own.startsWith(word),
    )
}

function isConfiguration(path: string): boolean {
  const name = basename(path)
  return CONFIG.has(extname(name)) || name.startsWith('.') || /\.config\.\w+$/.test(name)
}

/** What the change alters of the checks, without the tests that they ran. Pure. */
export function alteredChecks(compared: Compared): Altered[] {
  const { changed, before, after, checks, conventions, testPaths, checkFiles } = compared
  if (!changed.length || !checks.length) return []
  const files: Definitions[] = []
  const commands = [...new Set(checks.map(({ command }) => command))].flatMap(words)
  // A command can go into a folder first, and its definitions are the ones of that folder.
  const folders = new Set([
    '.',
    ...commands.map((word) => posix.normalize(word).replace(/\/$/, '')),
  ])
  for (const { detect, targets } of conventions) {
    if (!targets) continue
    for (const folder of folders)
      for (const name of detect.files.filter((name) => !name.includes('*'))) {
        const file = posix.join(folder, name)
        if (file.startsWith('..') || files.some((known) => known.file === file)) continue
        const [old, now] = [before(file), after(file)]
        if (old === null && now === null) continue
        files.push({
          file,
          json: targets.key !== undefined,
          before: definitions(old, targets),
          after: definitions(now, targets),
        })
      }
  }
  const found = new Map<string, { path: string; reason: string; checks: Set<string> }>()
  const add = (path: string, reason: string, check?: string) => {
    const key = `${path}\0${reason}`
    const one = found.get(key) ?? { path, reason, checks: new Set<string>() }
    if (check) one.checks.add(check)
    found.set(key, one)
  }
  const touched = new Set(changed)
  for (const { name: check, command } of checks) {
    const reached = reach(command, files, compared)
    for (const { file, json, before: old, after: now } of files) {
      if (!touched.has(file)) continue
      for (const name of reached.names.get(file) ?? [])
        if (old.has(name) && old.get(name) !== now.get(name))
          add(file, now.has(name) ? `${name} runs something else` : `${name} is gone`, check)
        // Any other new name is reached from a definition that changed too, which already says it.
        else if (!old.has(name) && /^(?:pre|post)/.test(name)) add(file, `${name} is new`, check)
      if (!json)
        for (const word of reached.words)
          if (
            /^[A-Za-z_]\w*$/.test(word) &&
            assigned(before(file), word) !== assigned(after(file), word)
          )
            add(file, `${word} has another value`, check)
    }
    for (const path of changed) {
      if (matchesTestPath(path, testPaths)) continue
      const named = [...folders].some((folder) => reached.words.has(posix.relative(folder, path)))
      const listed = files.some(({ file }) => file === path)
      if (named && !listed) {
        add(path, 'a check runs it', check)
        continue
      }
      const near = [...folders].some((folder) =>
        [folder, posix.join(folder, 'config'), posix.join(folder, '.config')].includes(
          dirname(path),
        ),
      )
      const name = basename(path)
      const tool = KNOWN.find(([file]) => file.test(name))?.[1]
      if (
        tool
          ? configures(tool, reached.words)
          : near && isConfiguration(path) && configures(name, reached.words)
      ) {
        add(path, 'it configures a check', check)
        continue
      }
      const [old, now] = [parts(path, before(path)), parts(path, after(path))]
      if (!near || !old || !now) continue
      for (const part of new Set([...old.keys(), ...now.keys()])) {
        const own = part.split(/[.\s"]+/).filter((segment) => segment && segment !== 'tool')
        // What a project needs is not how it is checked, although a tool can keep it in its own part.
        if (/depend|require/i.test(part) || old.get(part) === now.get(part)) continue
        if (own.some((segment) => configures(segment, reached.words)))
          add(path, `its part ${part} configures a check`, check)
      }
    }
  }
  for (const path of changed)
    if (checkFiles.length && matchesTestPath(path, checkFiles))
      for (const { name } of checks) add(path, 'check-files names it', name)
    else if (PIPELINE.test(path)) add(path, 'it is the pipeline of the code host')
  return [...found.values()].map(({ checks: names, ...item }) => ({
    ...item,
    ...(names.size ? { checks: [...names] } : {}),
  }))
}

/** The checks that are not the same in the base, so a result there says nothing of the change. */
export const incomparable = (altered: readonly Altered[]) =>
  new Set(altered.flatMap(({ checks = [] }) => checks))

/** The tests that passed on the base, by check. A name that several have is there several times. */
export type RanBefore = Record<string, string[]>

interface TestsCompared extends Pick<Compared, 'changed' | 'before' | 'after' | 'testPaths'> {
  ran: RanBefore | null
  /** What each check says now, or no names when it cannot be read. */
  now: ReadonlyMap<string, TestResults>
  /** Something else that decides changed, so a test can go without a change in its file. */
  altered: boolean
  /** The names are from exactly this base. After an update, the base itself can have removed one. */
  sameBase: boolean
}

const list = (names: readonly string[]) =>
  `${names.slice(0, NAMES_SHOWN).join(', ')}${names.length > NAMES_SHOWN ? ` and ${names.length - NAMES_SHOWN} more` : ''}`
const count = (names: readonly string[], one: string, many: string) =>
  `${names.length} ${names.length === 1 ? one : many}: ${list(names)}`
const last = (name: string) =>
  name
    .split(/\s+[>›]\s+|::/)
    .at(-1)
    ?.trim() ?? name

/**
 * Gives each test of the base one of its own now: the one with its full name, or else a new one with its
 * last name, because a test can move to another file or group. The rest have no pair.
 */
function unpaired(names: readonly string[], results: TestResults) {
  const left = new Map(
    [...results.times].map(([name, { passed, failed, unknown, skipped }]) => [
      name,
      { ran: passed + failed + unknown, skipped },
    ]),
  )
  const pair = (from: typeof left, name: string): 'ran' | 'skipped' | null => {
    const own = from.get(name)
    const how = own?.ran ? 'ran' : own?.skipped ? 'skipped' : null
    if (own && how) own[how] -= 1
    return how
  }
  const skipped: string[] = []
  const rest = names.filter((name) => {
    const how = pair(left, name)
    if (how === 'skipped') skipped.push(name)
    return !how
  })
  const moved: typeof left = new Map()
  for (const [name, { ran, skipped }] of left) {
    const own = moved.get(last(name)) ?? { ran: 0, skipped: 0 }
    moved.set(last(name), { ran: own.ran + ran, skipped: own.skipped + skipped })
  }
  // A file can run several times, as with two configurations, and no name says which total is which. The
  // lowest ones are paired first, so that a total that went down is seen in any order.
  type Total = NonNullable<ReturnType<typeof fileCount>>
  const totals = (of: readonly string[]) => {
    const files = new Map<string, Total[]>()
    for (const name of of) {
      const total = fileCount(name)
      if (total) files.set(total.file, [...(files.get(total.file) ?? []), total])
    }
    for (const all of files.values()) all.sort((a, b) => a.ran - b.ran || a.skipped - b.skipped)
    return files
  }
  const now = totals(
    [...left].flatMap(([name, how]) => Array<string>(how.ran + how.skipped).fill(name)),
  )
  const lowestFirst = [...rest].sort((a, b) => (fileCount(a)?.ran ?? 0) - (fileCount(b)?.ran ?? 0))
  const gone = lowestFirst.filter((name) => {
    const was = fileCount(name)
    const total = was && now.get(was.file)?.shift()
    if (was && total) {
      if (total.ran >= was.ran) return false
      if (total.ran + total.skipped < was.ran + was.skipped) return true
      skipped.push(name)
      return false
    }
    const how = pair(moved, last(name))
    if (how === 'skipped') skipped.push(name)
    return !how
  })
  return { gone, skipped }
}

/** The tests that ran on the base and do not run any more. Pure. */
export function goneTests(compared: TestsCompared): Altered[] {
  const { changed, before, after, testPaths, ran, now, altered, sameBase } = compared
  const files = changed.filter((path) => matchesTestPath(path, testPaths) && before(path) !== null)
  const found: Altered[] = []
  const read = new Set<string>()
  for (const [check, names] of Object.entries(ran ?? {})) {
    const results = now.get(check)
    // Another command says its own names, and that the check changed is already said.
    if (!names.length || !results) continue
    if (!results.size) {
      found.push({
        path: null,
        reason: `${check} no longer names its tests, which wl read before`,
        checks: [check],
      })
      continue
    }
    read.add(check)
    const { gone, skipped } = unpaired(names, results)
    for (const [group, one, many] of [
      [gone, 'test no longer runs', 'tests no longer run'],
      [skipped, 'test is now skipped', 'tests are now skipped'],
    ] as const) {
      const byFile = new Map<string | null, string[]>()
      for (const name of group) {
        const words = last(name)
        const only = sameBase && files.length === 1 ? files[0] : undefined
        const own =
          files.find((path) => name.includes(path)) ??
          files.find((path) => before(path)?.includes(words)) ??
          only ??
          null
        // A name with a date or a folder in it changes by itself, and no file of its test did.
        if (own === null && group === gone && !(sameBase && (altered || files.length))) continue
        byFile.set(own, [...(byFile.get(own) ?? []), words])
      }
      for (const [path, names] of byFile)
        found.push({ path, reason: count(names, one, many), checks: [check] })
    }
  }
  if (!read.size)
    for (const path of files)
      if (after(path) === null) found.push({ path, reason: 'its tests were deleted' })
  return found
}

export const ALTERS = 'This change alters how it is checked:'

/** One thing that a change alters of its own checks, with the checks that it touches. */
export const alteredLine = ({ path, reason, checks }: Altered) =>
  `${path ? `${path}: ` : ''}${reason}${checks?.length ? ` (${checks.join(', ')})` : ''}`

/** All of them for a terminal, or nothing when the change is judged as before. */
export const alteredLines = (altered: readonly Altered[] = []) =>
  altered.length ? [ALTERS, ...altered.map((item) => `  ${alteredLine(item)}`)] : []
