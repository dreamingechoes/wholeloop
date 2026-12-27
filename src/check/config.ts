// The one place that reads and writes the settings of a repository, so their format is defined
// once: the .wholeloop/config.json a team shares and the person's own, which stay in the per-user
// store (#463). The agent never writes either by hand: wl config add-check does it (#27).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileAt } from '../shared/commit-files.js'
import { git, mainRoot } from '../shared/git.js'
import { locationEnv, storeRoot } from '../state/location.js'
import { readRepositoryState, readUserConfig, writeRepositoryState } from '../state/store.js'
import { WORKSPACES } from './settings/places.js'
import { SETTINGS } from './settings.js'

/**
 * The file that is committed with the project, so that everybody in the team has the same settings.
 */
export const CONFIG_PATH = '.wholeloop/config.json'

/** How a command names the settings that only this person has, for this repository. */
export const PROJECT_CONFIG = 'your settings for this repository'

export interface Check {
  name: string
  command: string
}

export type Config = Record<string, unknown>

const CHECK_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** Where the settings of the team are, whether the file exists or not. */
export function configFile(root: string): string {
  return join(root, CONFIG_PATH)
}

/**
 * The settings of a repository name the program of a client. It is refused, because anybody who can
 * write in the repository would choose what runs on this computer.
 */
export class RepositoryClientDeclaration extends Error {}

/** The settings the repository itself carries, which everyone who clones it shares. */
export function readSharedConfig(root: string): Config | null {
  const file = configFile(root)
  if (!existsSync(file)) return null
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error(`${CONFIG_PATH} must contain a JSON object.`)
  if (Object.keys(parsed).some((key) => key === 'client' || key.startsWith('client.')))
    throw new RepositoryClientDeclaration(
      `${CONFIG_PATH} cannot declare client modules. Loading code from a cloned repository would run it on everyone who opens it. Use wl config set client.<id> <path> in the per-user settings.`,
    )
  return parsed as Config
}

/** The person's own settings for the repository of a checkout, build checkouts included. */
export function readProjectConfig(root: string): Config | null {
  const store = storeRoot(locationEnv())
  if (!existsSync(join(store, 'settings'))) return null
  const value = readRepositoryState(store, 'settings', mainRoot(root) ?? root)
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Config) : null
}

/** What applies in a repository: its shared settings first, then the person's own for it. */
export const readConfig = (root: string): Config | null =>
  withProjectConfig(root, readSharedConfig(root))

/**
 * The settings that count here: the ones of the team win over the ones of the person, except for
 * the bindings, where each point is chosen apart.
 */
export function withProjectConfig(root: string, shared: Config | null): Config | null {
  const project = readProjectConfig(root)
  if (!project || !shared) return shared ?? project
  // Each integration point is a choice of its own, so sharing one does not hide the others.
  const bindings = [project.bindings, shared.bindings].filter(
    (value) => value && typeof value === 'object' && !Array.isArray(value),
  )
  return {
    ...project,
    ...shared,
    ...(bindings.length === 2 ? { bindings: Object.assign({}, ...bindings) } : {}),
  }
}

/** Which of the two a setting comes from, for messages that say where to change it. */
export function configSource(root: string, key: string): string {
  const has = (read: (root: string) => Config | null) => {
    try {
      return read(root)?.[key] !== undefined
    } catch {
      return false
    }
  }
  return !has(readSharedConfig) && has(readProjectConfig) ? PROJECT_CONFIG : CONFIG_PATH
}

/** The checks listed in the config, validated; null when the config does not list any. */
export function configuredChecks(config: Config | null): Check[] | null {
  if (!config || !Array.isArray(config.checks)) return null
  return config.checks.map((entry, index) => {
    const { name, command } = (entry ?? {}) as Partial<Check>
    if (typeof name !== 'string' || typeof command !== 'string' || !name || !command)
      throw new Error(`${CONFIG_PATH} checks[${index}] needs a name and a command.`)
    return { name, command }
  })
}

/** Copy only missing names so the worktree can keep deliberate changes to existing checks. */
export function missingChecks(primary: Config | null, local: Config | null): Check[] {
  const present = new Set((configuredChecks(local) ?? []).map(({ name }) => name))
  return (configuredChecks(primary) ?? []).filter(({ name }) => !present.has(name))
}

/**
 * The config with one check added, or replaced when `replace` is set. Pure, so every rule is
 * tested without touching the disk. Returns a problem instead of a config when it cannot apply.
 */
export function withCheck(
  config: Config | null,
  check: Check,
  replace: boolean,
): { config: Config } | { problem: string } {
  if (!CHECK_NAME.test(check.name))
    return { problem: 'Name the check with lowercase letters, digits and dashes, such as test.' }
  if (!check.command.trim()) return { problem: 'Give the command that runs the check.' }
  const checks = configuredChecks(config) ?? []
  const index = checks.findIndex((existing) => existing.name === check.name)
  if (index >= 0 && !replace)
    return {
      problem: `A check named ${check.name} already exists. Add --replace to change its command.`,
    }
  const next = { name: check.name, command: check.command.trim() }
  const updated =
    index >= 0 ? checks.map((existing, at) => (at === index ? next : existing)) : [...checks, next]
  return { config: { ...config, checks: updated } }
}

/** The workspace the settings ask for. The variable decides for one command, such as in CI. */
export function workspaceSetting(root: string | null): (typeof WORKSPACES)[number] {
  const read = (config: () => Config | null) => {
    try {
      return config()?.workspace
    } catch {
      return undefined
    }
  }
  const env = locationEnv()
  const given = [
    () => env.WHOLELOOP_WORKSPACE ?? process.env.WHOLELOOP_WORKSPACE,
    () => read(() => (root ? readConfig(root) : null)),
    () => read(() => readUserConfig(storeRoot(env))),
  ]
  for (const value of given) {
    const found = WORKSPACES.find((workspace) => workspace === value())
    if (found) return found
  }
  return SETTINGS.workspace.default
}

/** Whether wl config writes the repository's own file or the person's settings for it (#463). */
export type ConfigTarget = 'shared' | 'project'

/**
 * A shared file that exists keeps receiving the settings, or a team's would split in two without
 * anyone noticing. The workspace itself never creates that file: it says where one person works.
 */
export const configTarget = (root: string, shared = false, key?: string): ConfigTarget =>
  shared ||
  existsSync(configFile(root)) ||
  (key !== 'workspace' && workspaceSetting(root) === 'repository')
    ? 'shared'
    : 'project'

/**
 * Only the settings of one file, without what the other one or the defaults add. Use it to change
 * one and write it back.
 */
export const readTarget = (root: string, target: ConfigTarget): Config | null =>
  target === 'shared' ? readSharedConfig(root) : readProjectConfig(root)

/**
 * Replace the settings of that file with these. Read them with `readTarget` first, or the others
 * are lost.
 */
export function writeTarget(root: string, target: ConfigTarget, config: Config): void {
  if (target === 'shared') writeConfig(root, config)
  else writeRepositoryState(storeRoot(locationEnv()), 'settings', mainRoot(root) ?? root, config)
}

/** Whether the repository's file is only in this checkout, so nobody else has it yet. */
export function unsharedConfig(root: string): boolean {
  if (!existsSync(configFile(root))) return false
  try {
    git(root, ['ls-files', '--error-unmatch', '--', CONFIG_PATH])
    return false
  } catch {
    return true
  }
}

/** How a file of settings is named to the person: the one of the team or their own. */
export const targetName = (target: ConfigTarget): string =>
  target === 'shared' ? CONFIG_PATH : PROJECT_CONFIG

function writeConfig(root: string, config: Config): void {
  const file = configFile(root)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`)
}

/** What a change could loosen for its own review, so a review reads it from the base (#522). */
export const reviewKeys = (config: Config | null): Config =>
  Object.fromEntries(Object.entries(config ?? {}).filter(([key]) => /^review[-.]/.test(key)))

/** The shared settings as a commit has them. One that cannot be read there chose nothing. */
export function sharedConfigAt(root: string, commit: string): Config | null {
  try {
    const parsed: unknown = JSON.parse(fileAt(root, commit, CONFIG_PATH) ?? 'null')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Config)
      : null
  } catch {
    return null
  }
}
