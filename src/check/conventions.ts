// What the conventions of a project say about its checks (#641). It reads files as text and runs nothing, and
// a convention only has data, so one of a cloned repository can do no more than its settings already can.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, posix } from 'node:path'
import {
  type ConventionFile,
  type ConventionSource,
  conventionSchema,
} from '../contracts/conventions.js'
import { matches } from '../contracts/validate.js'
import { locationEnv, storeRoot } from '../state/location.js'

declare const __WL_CONVENTIONS__: Record<string, unknown>
const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const LARGEST = 1024 * 1024
const MEMBERS = 20

export interface FoundCheck {
  name: string
  command: string
  /** The file of the project that says it. */
  file: string
  convention: string
}
export interface FoundCommand {
  command: string
  file: string
}
export interface Conventions {
  checks: FoundCheck[]
  /** One command for each language that pins what it installs. */
  prepare: FoundCommand[]
  format: FoundCommand | null
  /** Every name that can be run, for a person to choose from. */
  targets: FoundCommand[]
  tests: string[]
  lines: string[]
  report: string[]
  /** The file that could not be read, so the checks may not be all of them. */
  problem?: string
}

type List = { key?: string; pattern?: string }
type Named = ConventionFile & { name: string }

function read(path: string): string | null {
  try {
    const stat = statSync(path)
    return stat.isFile() && stat.size <= LARGEST ? readFileSync(path, 'utf8') : null
  } catch {
    return null
  }
}

function json(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text)
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function present(root: string, names: readonly string[]): string[] {
  // By its exact name: a file system without case would call a Makefile by another one.
  const entries = readdirSync(root).sort()
  return names.flatMap((name) =>
    entries.filter((entry) =>
      name.includes('*') ? posix.matchesGlob(entry, name) : entry === name,
    ),
  )
}
const having = (root: string, found: readonly string[], has?: string) =>
  has === undefined
    ? found[0]
    : found.find((name) => new RegExp(has, 'm').test(read(join(root, name)) ?? ''))

/** The names in a file, with what each one does when the file says it. */
function listed(text: string, { key, pattern }: List): Map<string, string> {
  if (pattern)
    return new Map(
      [...text.matchAll(new RegExp(pattern, 'gm'))].map(([line, name = '']) => [name, line]),
    )
  let value: unknown = json(text)
  for (const part of key?.split('.') ?? [])
    value = value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : null
  // Some tools let a workspace be a list or an object with one.
  if (value && typeof value === 'object' && 'packages' in value) value = value.packages
  if (Array.isArray(value))
    return new Map(value.filter((one) => typeof one === 'string').map((one) => [one, one]))
  return new Map(
    Object.entries(value ?? {}).flatMap(([name, what]) =>
      typeof what === 'string' || Array.isArray(what) ? [[name, String(what)] as const] : [],
    ),
  )
}

/** What one convention finds in one folder, or null when it is not the one of this folder. */
function apply(root: string, convention: Named): Conventions | null {
  const { detect, targets, everything = [], launcher } = convention
  const file = having(root, present(root, detect.files), detect.has)
  if (!file) return null
  const text = targets ? (read(join(root, file)) ?? '') : ''
  let names = new Map<string, string>()
  let problem: string | undefined
  try {
    if (targets && text) names = listed(text, targets)
  } catch (error) {
    problem = `${file}: ${error instanceof Error ? error.message : String(error)}`
  }
  const not = targets?.not
  if (not) for (const [name, what] of names) if (new RegExp(not).test(what)) names.delete(name)
  const starter =
    Object.entries(launcher?.files ?? {}).find(([one]) => existsSync(join(root, one)))?.[1] ??
    launcher?.default ??
    ''
  const complete = (command: string, name = '') =>
    command.replaceAll('{launcher}', starter).replaceAll('{name}', name).trim()
  const run = (name: string) => complete(convention.run ?? '{name}', name)

  const whole = everything.find((name) => names.has(name))
  const checks: FoundCheck[] = []
  for (const check of convention.checks) {
    if (whole || checks.some(({ name }) => name === check.name)) continue
    const conditions = (check.when ?? []).map(({ files, has }) =>
      having(root, present(root, files), has),
    )
    if (conditions.some((found) => !found)) continue
    const target = check.targets?.find((name) => names.has(name))
    const command = target ? run(target) : check.command && complete(check.command)
    if (command)
      checks.push({
        name: check.name,
        command,
        file: conditions[0] ?? file,
        convention: convention.title,
      })
  }
  const prepare = convention.prepare?.find((one) => existsSync(join(root, one.file)))
  const format = convention.format?.find((name) => names.has(name))
  return {
    checks: whole
      ? [{ name: whole, command: run(whole), file, convention: convention.title }]
      : checks,
    prepare: prepare ? [{ command: prepare.command, file: prepare.file }] : [],
    format: format ? { command: run(format), file } : null,
    targets: targets ? [...names.keys()].map((name) => ({ command: run(name), file })) : [],
    tests: convention.tests ?? [],
    lines: convention.lines ? [convention.lines] : [],
    report: convention.report ?? [],
    ...(problem ? { problem } : {}),
  }
}

/** The folders of a workspace, with the stars that its file has. */
function memberFolders(root: string, convention: Named): string[] {
  return (convention.members ?? []).flatMap(({ file, ...list }) => {
    const text = read(join(root, file))
    let entries: string[] = []
    try {
      if (text !== null) entries = [...listed(text, list).keys()]
    } catch {
      // The convention of that file already says that it cannot be read.
    }
    return entries.flatMap((entry) => {
      const folder = posix.normalize(entry).replace(/\/$/, '')
      if (folder.startsWith('..') || posix.isAbsolute(folder)) return []
      const star = folder.split('/').findIndex((part) => part.includes('*'))
      if (star < 0) return [folder]
      const parent = folder.split('/').slice(0, star).join('/')
      const pattern = folder.split('/')[star] ?? '*'
      try {
        return readdirSync(join(root, parent), { withFileTypes: true })
          .filter((one) => one.isDirectory() && !one.name.startsWith('.'))
          .filter(({ name }) => name !== 'node_modules' && posix.matchesGlob(name, pattern))
          .map(({ name }) => posix.join(parent, name))
          .sort()
      } catch {
        return []
      }
    })
  })
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** Checks with the same name are told apart by their language, or by their folder. */
function apart(checks: readonly FoundCheck[]): FoundCheck[] {
  const taken = new Set<string>()
  return checks.map((check) => {
    let name = check.name
    if (taken.has(name)) name = `${check.name}-${slug(check.convention)}`
    for (let number = 2; taken.has(name); number++)
      name = `${check.name}-${slug(check.convention)}-${number}`
    taken.add(name)
    return { ...check, name }
  })
}

/** The conventions of a project, one of them for each tool and language that it uses. */
export function conventionsIn(root: string, catalog = conventionCatalog(root).loaded): Conventions {
  const all = [...catalog].map(([name, convention]) => ({ ...convention, name }))
  const inside = (folder: string) =>
    all.flatMap((convention) => {
      const found = apply(folder, convention)
      return found ? [{ convention, found }] : []
    })
  const here = inside(root)
  const runners = here.filter(({ convention }) => convention.runner)
  const languages = here.filter(({ convention }) => !convention.runner)
  const whole = runners.find(
    ({ convention, found }) =>
      found.checks.length === 1 &&
      convention.everything?.includes(found.checks[0]?.name ?? '') &&
      !convention.checks.some(({ name }) => name === found.checks[0]?.name),
  )
  const named = runners.flatMap(({ found }) => found.checks)
  let checks = whole
    ? whole.found.checks
    : apart([
        ...named,
        // What a task runner already names is what it runs, so a language adds only the rest.
        ...languages
          .flatMap(({ found }) => found.checks)
          .filter(({ name }) => !named.some((one) => one.name === name)),
      ])
  if (!checks.length) {
    const folders = [...new Set(here.flatMap(({ convention }) => memberFolders(root, convention)))]
    checks = apart(
      folders.slice(0, MEMBERS).flatMap((folder) =>
        inside(join(root, folder)).flatMap(({ found }) =>
          found.checks.map((check) => ({
            ...check,
            name: `${check.name}-${slug(folder)}`,
            command: `cd ${quoted(folder)} && ${check.command}`,
            file: `${folder}/${check.file}`,
          })),
        ),
      ),
    )
  }
  const problem = here.find(({ found }) => found.problem)?.found.problem
  const of = <K extends 'tests' | 'lines' | 'report' | 'targets'>(key: K) =>
    here.flatMap(({ found }) => found[key] as Conventions[K][number][])
  return {
    checks,
    prepare: here.flatMap(({ found }) => found.prepare),
    format: here.find(({ found }) => found.format)?.found.format ?? null,
    targets: of('targets') as FoundCommand[],
    tests: of('tests') as string[],
    lines: of('lines') as string[],
    report: of('report') as string[],
    ...(problem ? { problem } : {}),
  }
}
const quoted = (folder: string) =>
  /^[\w./-]+$/.test(folder) ? folder : `'${folder.replaceAll("'", `'\\''`)}'`

/** Whether it says how to find a check, and every expression in it can be read. */
function valid(raw: unknown): raw is ConventionFile {
  if (!matches(conventionSchema, raw)) return false
  const convention = raw as ConventionFile
  const lists = [convention.targets, ...(convention.members ?? [])].filter(
    (one) => one !== undefined,
  )
  const patterns = [
    convention.detect.has,
    convention.targets?.not,
    ...convention.checks.flatMap(({ when = [] }) => when.map(({ has }) => has)),
    ...lists.map(({ pattern }) => pattern),
  ]
  try {
    for (const pattern of patterns) if (pattern !== undefined) new RegExp(pattern, 'm')
  } catch {
    return false
  }
  return (
    convention.detect.files.length > 0 &&
    convention.checks.every(({ targets, command }) => targets || command) &&
    lists.every(({ key, pattern }) => (key === undefined) !== (pattern === undefined)) &&
    [
      ...convention.detect.files,
      ...convention.checks.flatMap(({ when = [] }) => when.flatMap(({ files }) => files)),
    ].every((name) => name !== '' && !name.includes('/'))
  )
}

/** The ones of wl, of the person and of the repository. The last one with a name is the one that is used. */
export function conventionCatalog(root: string | null) {
  const store = storeRoot(locationEnv())
  const at = (folder: string, source: string) => {
    try {
      return readdirSync(folder)
        .filter((name) => NAME.test(name))
        .map((name) => ({ name, source, file: join(folder, name, 'convention.json') }))
        .filter(({ file }) => existsSync(file))
    } catch {
      return []
    }
  }
  const candidates: { name: string; source: string; file?: string; raw?: unknown }[] = [
    ...Object.entries(__WL_CONVENTIONS__).map(([name, raw]) => ({ name, source: 'bundled', raw })),
    ...at(join(store, 'conventions'), 'user'),
    ...(root ? at(join(root, '.wholeloop', 'conventions'), 'repository') : []),
  ]
  const loaded = new Map<string, ConventionFile>()
  const sources: ConventionSource[] = []
  for (const { name, source, file, raw } of candidates) {
    let value = raw
    try {
      if (file) value = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      value = null
    }
    const usable = valid(value)
    if (usable) {
      for (const earlier of sources) if (earlier.name === name) earlier.loaded = false
      loaded.set(name, value as ConventionFile)
    }
    sources.push({ name, source, ...(file ? { file } : {}), loaded: usable, valid: usable })
  }
  return { loaded, sources }
}
