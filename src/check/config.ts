// The one place that reads and writes .wholeloop/config.json, so its format is defined once.
// The agent never writes this file by hand: wl config add-check does it (#27).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const CONFIG_PATH = '.wholeloop/config.json'

export interface Check {
  name: string
  command: string
}

export type Config = Record<string, unknown>

const CHECK_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/

export function configFile(root: string): string {
  return join(root, CONFIG_PATH)
}

export function readConfig(root: string): Config | null {
  const file = configFile(root)
  if (!existsSync(file)) return null
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error(`${CONFIG_PATH} must contain a JSON object.`)
  return parsed as Config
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

/** The branch pattern a project sets in its config, if any (#29). */
export function branchPattern(config: Config | null): string | null {
  return typeof config?.branch === 'string' && config.branch ? config.branch : null
}

export function writeConfig(root: string, config: Config): void {
  const file = configFile(root)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`)
}
