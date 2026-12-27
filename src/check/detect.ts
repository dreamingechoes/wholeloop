// Finds the target repository's own checks: an explicit list in the settings, or what the conventions of the
// project say (#641). A declared check always wins, and finding the others runs nothing.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Check, configuredChecks, readConfig } from './config.js'
import { conventionsIn, type FoundCheck } from './conventions.js'
import { settingValues } from './settings.js'

export type { Check } from './config.js'

export interface Detection {
  source: 'config' | 'package.json' | 'convention' | 'none'
  checks: Check[]
  /** The file and the convention of each check that nobody declared. */
  found?: FoundCheck[]
  timeoutSeconds: number | null
}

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
  const format = conventionsIn(root).format
  return format && { command: format.command, source: format.file }
}

/**
 * The checks of the project. The ones in the settings win, and only without them it looks at the
 * conventions. It throws when a file that it needs is broken, because going on would leave checks
 * out.
 */
export function detectChecks(root: string): Detection {
  const config = readConfig(root)
  const timeoutSeconds = typeof config?.timeoutSeconds === 'number' ? config.timeoutSeconds : null
  const configured = configuredChecks(config)
  if (configured) return { source: 'config', checks: configured, timeoutSeconds }

  const { checks: found, problem } = conventionsIn(root)
  // Going on would leave out the checks that the broken file names.
  if (problem) throw new Error(problem)
  return {
    source: !found.length
      ? 'none'
      : found.every(({ file }) => file === 'package.json')
        ? 'package.json'
        : 'convention',
    checks: found.map(({ name, command }) => ({ name, command })),
    timeoutSeconds,
    ...(found.length ? { found } : {}),
  }
}

/** The files and the conventions of the checks, as in "Makefile (Make)". */
export const checkOrigin = ({ found = [] }: Pick<Detection, 'found'>) =>
  [...new Set(found.map(({ file, convention }) => `${file} (${convention})`))].join(', ')

const LOCKFILES: [file: string, manager: string][] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
]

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
