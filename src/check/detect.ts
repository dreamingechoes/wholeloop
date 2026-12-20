// Finds the target repository's own checks: an explicit list in .wholeloop/config.json, or the
// package.json scripts the project already uses, run with the package manager its lockfile names.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Check, configuredChecks, readConfig, settingValues } from './config.js'

export type { Check } from './config.js'

export interface Detection {
  source: 'config' | 'package.json' | 'none'
  checks: Check[]
  timeoutSeconds: number | null
}

// One script that runs everything is what the project's CI usually trusts, so it is used alone:
// adding the individual scripts would run the tests twice. A project whose aggregate script is
// not the right gate says so in .wholeloop/config.json.
const AGGREGATE_SCRIPTS = ['check', 'ci', 'verify', 'validate']

const SCRIPT_GROUPS: [name: string, scripts: string[]][] = [
  ['typecheck', ['typecheck', 'types', 'tsc']],
  ['lint', ['lint']],
  ['test', ['test']],
]

// The test script npm init writes; it fails on purpose and proves nothing.
const NPM_PLACEHOLDER = /no test specified/

const LOCKFILES: [file: string, manager: string][] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
]

/**
 * The command wl check --for runs before the checks to format the files (#259): the one the
 * repository declared, its package format script, or none. A session may not be allowed to run the
 * formatter, and a commit hook that reformats then stops the commit and costs a second check.
 */
export function formatCommand(root: string): { command: string; source: string } | null {
  let config: ReturnType<typeof readConfig> = null
  try {
    config = readConfig(root)
  } catch {
    // A broken config is reported by wl check itself.
  }
  const value = String(settingValues(config).find((setting) => setting.key === 'format')?.value)
  if (value === 'none') return null
  if (value !== 'detect') return { command: value, source: 'declared' }
  const packageFile = join(root, 'package.json')
  if (!existsSync(packageFile)) return null
  const scripts = (JSON.parse(readFileSync(packageFile, 'utf8')).scripts ?? {}) as Record<
    string,
    unknown
  >
  if (typeof scripts.format !== 'string') return null
  const manager = LOCKFILES.find(([file]) => existsSync(join(root, file)))?.[1] ?? 'npm'
  return { command: `${manager} run format`, source: 'package.json' }
}

export function detectChecks(root: string): Detection {
  const config = readConfig(root)
  const timeoutSeconds = typeof config?.timeoutSeconds === 'number' ? config.timeoutSeconds : null
  const configured = configuredChecks(config)
  if (configured) return { source: 'config', checks: configured, timeoutSeconds }

  const packageFile = join(root, 'package.json')
  if (!existsSync(packageFile)) return { source: 'none', checks: [], timeoutSeconds }
  const declared = (JSON.parse(readFileSync(packageFile, 'utf8')).scripts ?? {}) as Record<
    string,
    unknown
  >
  const usable = (name: string) =>
    typeof declared[name] === 'string' && !NPM_PLACEHOLDER.test(declared[name])
  const manager = LOCKFILES.find(([file]) => existsSync(join(root, file)))?.[1] ?? 'npm'
  const run = (script: string) => `${manager} run ${script}`

  const aggregate = AGGREGATE_SCRIPTS.find(usable)
  if (aggregate)
    return {
      source: 'package.json',
      checks: [{ name: aggregate, command: run(aggregate) }],
      timeoutSeconds,
    }
  const checks: Check[] = []
  for (const [name, candidates] of SCRIPT_GROUPS) {
    const script = candidates.find(usable)
    if (script) checks.push({ name, command: run(script) })
  }
  return { source: checks.length ? 'package.json' : 'none', checks, timeoutSeconds }
}

/**
 * The app-start a repository could adopt, from its dev or start script (#411). Only proposed: wl
 * sets PORT, and whether the script serves on it is for the person to confirm.
 */
export function detectAppStart(root: string): string | null {
  const packageFile = join(root, 'package.json')
  if (!existsSync(packageFile)) return null
  try {
    const scripts = (JSON.parse(readFileSync(packageFile, 'utf8')).scripts ?? {}) as Record<
      string,
      unknown
    >
    const script = ['dev', 'start'].find((name) => typeof scripts[name] === 'string')
    if (!script) return null
    const manager = LOCKFILES.find(([file]) => existsSync(join(root, file)))?.[1] ?? 'npm'
    return `${manager} run ${script}`
  } catch {
    return null
  }
}
