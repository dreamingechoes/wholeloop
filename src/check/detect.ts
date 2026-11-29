// Finds the target repository's own checks: an explicit list in .wholeloop/config.json, or the
// usual package.json scripts, run with the package manager the lockfile points to.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Check {
  name: string
  command: string
}

export interface Detection {
  source: 'config' | 'package.json' | 'none'
  checks: Check[]
  timeoutSeconds: number | null
}

const SCRIPT_GROUPS: [name: string, scripts: string[]][] = [
  ['typecheck', ['typecheck', 'types', 'tsc']],
  ['lint', ['lint']],
  ['test', ['test']],
]

const LOCKFILES: [file: string, manager: string][] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
]

export function readConfig(root: string): Record<string, unknown> | null {
  const file = join(root, '.wholeloop', 'config.json')
  if (!existsSync(file)) return null
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error('.wholeloop/config.json must contain a JSON object.')
  return parsed as Record<string, unknown>
}

export function detectChecks(root: string): Detection {
  const config = readConfig(root)
  const timeoutSeconds = typeof config?.timeoutSeconds === 'number' ? config.timeoutSeconds : null
  if (config && Array.isArray(config.checks)) {
    const checks = config.checks.map((entry, index) => {
      const { name, command } = (entry ?? {}) as Partial<Check>
      if (typeof name !== 'string' || typeof command !== 'string' || !name || !command)
        throw new Error(`.wholeloop/config.json checks[${index}] needs a name and a command.`)
      return { name, command }
    })
    return { source: 'config', checks, timeoutSeconds }
  }
  const packageFile = join(root, 'package.json')
  if (!existsSync(packageFile)) return { source: 'none', checks: [], timeoutSeconds }
  const scripts = (JSON.parse(readFileSync(packageFile, 'utf8')).scripts ?? {}) as Record<
    string,
    unknown
  >
  const manager = LOCKFILES.find(([file]) => existsSync(join(root, file)))?.[1] ?? 'npm'
  const checks: Check[] = []
  for (const [name, candidates] of SCRIPT_GROUPS) {
    const script = candidates.find((candidate) => typeof scripts[candidate] === 'string')
    if (script) checks.push({ name, command: `${manager} run ${script}` })
  }
  return { source: checks.length ? 'package.json' : 'none', checks, timeoutSeconds }
}
