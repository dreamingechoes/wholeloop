// What the measure of a goal is made of (#605): the files that its commands run, the ones in goal-files
// and the settings behind them. An attempt that could change any of it could reach the goal without
// moving anything.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { CONFIG_PATH, type Config, readConfig } from '../check/config.js'
import { settingValues } from '../check/settings.js'
import { CliError, EXIT } from '../shared/errors.js'
import { git } from '../shared/git.js'
import type { MetricDefinition } from '../state/events.js'
import type { GoalTerms } from '../state/goals.js'

export type MeasureFiles = NonNullable<GoalTerms['files']>

const idOf = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 40)

/** Null when the commit has no such file. */
function textOf(root: string, commit: string, path: string): string | null {
  try {
    return git(root, ['cat-file', 'blob', `${commit}:${path}`])
  } catch {
    return null
  }
}

function jsonOf(text: string | null): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text ?? '{}')
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

const field = (value: unknown, name: string) =>
  value && typeof value === 'object' ? (value as Record<string, unknown>)[name] : undefined

const pathOf = (word: string): string | null => {
  const path = posix.normalize(word)
  return !word ||
    word.startsWith('-') ||
    path.startsWith('/') ||
    path === '.' ||
    path.startsWith('..')
    ? null
    : path
}

/** The words of a shell command that can be the path of a file of the repository. */
const pathsIn = (command: string): string[] => [
  ...new Set(command.split(/[\s'"`=(){};&|<>,]+/).flatMap((word) => pathOf(word) ?? [])),
]

const INTERPRETER =
  /^(?:.*\/)?(?:node|bun|deno|tsx|ts-node|python[\d.]*|ruby|perl|php|bash|sh|zsh|source|\.)$/
/** These only start what comes after them. */
const PREFIX = /^(?:\w+=.*|npx|bunx|env|time|exec|--)$/

/**
 * The files that a command runs, and those that settle how, such as --config=<file>. The files that it
 * only reads are what a goal is about: with them out of reach, "wc -c home.html" could never improve.
 */
export function ranIn(command: string): string[] {
  const parts = command.split(/&&|\|\||\$\(|[;|\n&`()]/)
  return [
    ...new Set(
      parts.flatMap((part) => {
        const words = part
          .trim()
          .split(/\s+/)
          .map((word) => word.replace(/^['"]|['"]$/g, ''))
        const options = words.flatMap((word) => /^-[^=]*=(.+)$/.exec(word)?.[1] ?? [])
        const rest = words.filter((word) => !PREFIX.test(word))
        const [program = ''] = rest
        const started = INTERPRETER.test(program)
          ? rest.slice(1).find((word) => !word.startsWith('-') && word !== 'run')
          : program === 'make'
            ? 'Makefile'
            : program
        return [...options, started ?? ''].flatMap((word) => pathOf(word) ?? [])
      }),
    ),
  ]
}

const SCRIPT =
  /\b(?:npm|pnpm|yarn|bun)\s+(?:-\S+\s+)*(?:run(?:-script)?\s+(?:-\S+\s+)*)?([\w:.-]+)/g

/** A command can start a script of package.json, which can start another one. */
function expanded(commands: readonly string[], scripts: Record<string, unknown>) {
  const used = new Map<string, string>()
  const texts = [...commands]
  for (const text of texts)
    for (const [, name = ''] of text.matchAll(SCRIPT)) {
      const script = scripts[name]
      if (used.has(name) || typeof script !== 'string') continue
      used.set(name, script)
      texts.push(script)
    }
  return { used, texts }
}

export function goalFiles(config: Config | null): string[] {
  const value = settingValues(config).find(({ key }) => key === 'goal-files')?.value
  return value === undefined || value === 'none' ? [] : String(value).split(',')
}

interface Definitions {
  measure: MetricDefinition
  guardrails: readonly MetricDefinition[]
}

const scriptsAt = (root: string, commit: string) =>
  (field(jsonOf(textOf(root, commit, 'package.json')), 'scripts') ?? {}) as Record<string, unknown>

/** The commands of a goal, with the scripts of package.json that they start. */
const commandsOf = (root: string, commit: string, { measure, guardrails }: Definitions) =>
  expanded(
    [measure, ...guardrails].flatMap(({ binding }) =>
      binding.channel === 'command' ? [binding.source] : [],
    ),
    scriptsAt(root, commit),
  )

/** The files that the commands name and an attempt can change, for the person to see them. */
export function openFiles(root: string, commit: string, terms: GoalTerms): string[] {
  const kept = new Set(terms.files?.map(({ path }) => path))
  const named = commandsOf(root, commit, terms).texts.flatMap(pathsIn)
  const paths = new Set(git(root, ['ls-tree', '-r', '-z', '--name-only', commit]).split('\0'))
  return [...new Set(named)].filter((path) => paths.has(path) && !kept.has(path)).sort()
}

/** Every file that decides how the numbers are read, with its version in this commit. */
export function measureFiles(
  root: string,
  commit: string,
  terms: Definitions,
  patterns = goalFiles(readConfig(root)),
): MeasureFiles {
  const { used, texts } = commandsOf(root, commit, terms)
  const named = new Set(texts.flatMap(ranIn))
  const entries = git(root, ['ls-tree', '-r', '-z', commit])
    .split('\0')
    .flatMap((line): MeasureFiles => {
      const [about = '', path = ''] = line.split('\t')
      const id = about.split(' ')[2]
      const known =
        named.has(path) || patterns.some((pattern) => posix.matchesGlob(path, pattern.trim()))
      return id && known ? [{ path, id }] : []
    })
  return [
    ...entries,
    ...[...used].map(([name, script]) => ({
      path: `package.json (the script ${name})`,
      id: idOf(script),
    })),
  ].sort((a, b) => (a.path < b.path ? -1 : 1))
}

/**
 * How the shared settings say that the goal is read. The agreement has its own copy, and only an
 * attempt that writes another one for the next agreement has to be seen.
 */
export function sharedReading(root: string, commit: string, terms: Definitions): MeasureFiles {
  const shared = jsonOf(textOf(root, commit, CONFIG_PATH))
  const settings = [
    ...[terms.measure, ...terms.guardrails].map(({ metric }) =>
      field(shared.bindings, `metric.${metric}`),
    ),
    shared['goal-files'],
  ]
  return settings.some((setting) => setting !== undefined)
    ? [{ path: `${CONFIG_PATH} (how the goal is read)`, id: idOf(settings) }]
    : []
}

const SCRIPT_PART = /^package\.json \(the script (.+)\)$/
const PART = / \(the script .+\)$/

/** Puts the agreed measure in a checkout that wl throws away afterwards. */
export function restoreMeasure(checkout: string, agreedAt: string, files: MeasureFiles): void {
  const whole = files.flatMap(({ path }) => (PART.test(path) ? [] : [`:(top,literal)${path}`]))
  if (whole.length) git(checkout, ['checkout', '--quiet', agreedAt, '--', ...whole])
  const names = files.flatMap(({ path }) => SCRIPT_PART.exec(path)?.[1] ?? [])
  const file = join(checkout, 'package.json')
  if (!names.length || !existsSync(file)) return
  // Only its scripts: the rest of package.json belongs to the change.
  const project = jsonOf(readFileSync(file, 'utf8'))
  const agreed = scriptsAt(checkout, agreedAt)
  const scripts = { ...(field(project, 'scripts') as object | undefined) } as Record<
    string,
    unknown
  >
  if (names.every((name) => scripts[name] === agreed[name])) return
  for (const name of names) scripts[name] = agreed[name]
  writeFileSync(file, `${JSON.stringify({ ...project, scripts }, null, 2)}\n`)
}

/** What is different between two versions, with the version that each part has now. */
export function changedFiles(before: MeasureFiles, after: MeasureFiles): MeasureFiles {
  const versions = [before, after].map((files) => new Map(files.map(({ path, id }) => [path, id])))
  const paths = new Set([...before, ...after].map(({ path }) => path))
  return [...paths].sort().flatMap((path) => {
    const [was, is] = versions.map((files) => files.get(path))
    return was === is ? [] : [{ path, id: is ?? 'removed' }]
  })
}

/** A pattern that finds nothing protects nothing, and nobody would notice. */
export function requireGoalFiles(root: string, commit: string): void {
  const patterns = goalFiles(readConfig(root))
  if (!patterns.length) return
  const paths = git(root, ['ls-tree', '-r', '-z', '--name-only', commit]).split('\0')
  const missing = patterns.filter(
    (pattern) => !paths.some((path) => posix.matchesGlob(path, pattern.trim())),
  )
  if (missing.length)
    throw new CliError(
      `goal-files names ${missing.join(', ')}, and the default branch has no such file.`,
      EXIT.refused,
      'commit it first, or correct the setting with wl config set goal-files "<paths>".',
    )
}
