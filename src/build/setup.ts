// Build setup is proof for a set of dependency files, separate from a check attempt.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setupCommand } from '../check/chosen.js'
import type { Config } from '../check/config.js'
import { conventionCatalog } from '../check/conventions.js'
import { projectRunner, runProjectCommand } from '../integrations/project-runner.js'
import { CliError, EXIT } from '../shared/errors.js'
import { uncommittedPaths } from '../shared/git.js'
import { appendEvent, readRun } from '../state/store.js'
import type { RunContext } from './context.js'
import { writing } from './ignored.js'

const MANIFESTS = [
  'package.json',
  'pnpm-workspace.yaml',
  'Gemfile',
  'mix.exs',
  'pyproject.toml',
  'go.mod',
  'Cargo.toml',
]
const LOCKS = ['uv.lock', 'poetry.lock', 'go.sum', 'Cargo.lock']
/** The files that say what a project needs, with the ones of every convention, also of its own (#641). */
function dependencyFiles(work: string): { manifests: string[]; locks: string[] } {
  const known = [...conventionCatalog(work).loaded.values()].filter(
    ({ prepare }) => prepare?.length,
  )
  const locks = known.flatMap(({ prepare = [] }) => prepare.map(({ file }) => file))
  const manifests = known.flatMap(({ detect }) =>
    detect.files.filter((name) => !name.includes('*')),
  )
  return {
    manifests: [...new Set([...MANIFESTS, ...manifests])],
    locks: [...new Set([...locks, ...LOCKS])],
  }
}
const UPDATE_LOCK: Record<string, string> = {
  'package-lock.json': 'npm install',
  'pnpm-lock.yaml': 'pnpm install --no-frozen-lockfile',
  'yarn.lock': 'YARN_ENABLE_IMMUTABLE_INSTALLS=false yarn install',
}
const TIMEOUT = 15 * 60 * 1000

export interface SetupResult {
  command: string
  source: string
  seconds: number
}

function fingerprint(dir: string, names: string[]): string {
  const hash = createHash('sha256')
  for (const name of names) {
    const path = join(dir, name)
    if (existsSync(path)) hash.update(name).update('\0').update(readFileSync(path)).update('\0')
  }
  return hash.digest('hex')
}

/**
 * Run the setup of the project when it is needed, and record it. The same dependencies are not
 * prepared twice unless `fresh` asks for it. Null when there is nothing to do.
 */
export async function prepareBuildSetup(
  { root, store, run, work }: RunContext,
  config: Config | null,
  env: NodeJS.ProcessEnv,
  fresh = false,
  runner = projectRunner(work, env),
): Promise<SetupResult | null> {
  const configured = setupCommand(config, work)
  const command = configured?.command ?? null
  const files = dependencyFiles(work)
  const manifests = fingerprint(work, files.manifests)
  const locks = fingerprint(work, files.locks)
  const previous = fresh
    ? undefined
    : [...readRun(store, run.id)].reverse().find((event) => event.type === 'build.setup')
  if (
    previous?.type === 'build.setup' &&
    previous.command === command &&
    (previous.bindingSource ?? null) === runner.source &&
    previous.manifests === manifests &&
    previous.locks === locks
  )
    return null

  // A resolver must bring an unchanged lockfile up to date before a frozen install can use it.
  // When the lockfile changed too, use the repository's normal command against what it pins.
  const edits = !fresh && !previous ? uncommittedPaths(work) : []
  const manifestChanged =
    previous?.type === 'build.setup'
      ? previous.manifests !== manifests
      : files.manifests.some((file) => edits.includes(file))
  const lockChanged =
    previous?.type === 'build.setup'
      ? previous.locks !== locks
      : files.locks.some((file) => edits.includes(file))
  const refresh =
    configured?.steps && manifestChanged && !lockChanged
      ? configured.steps.map(({ command, file }) => UPDATE_LOCK[file] ?? command).join(' && ')
      : undefined
  const setup = configured
    ? { source: configured.source, command: refresh ?? configured.command }
    : manifestChanged && (config?.setup === undefined || config.setup === 'detect') && usesNpm(work)
      ? { source: 'package.json', command: 'npm install' }
      : null
  let result: SetupResult | null = null
  if (setup) {
    const declaredNpmCi = setup.source === 'declared' && /^npm ci(?:\s|$)/.test(setup.command)
    const commands =
      declaredNpmCi && manifestChanged && !lockChanged
        ? ['npm install --package-lock-only', setup.command]
        : [setup.command]
    let ms = 0
    for (const command of commands) {
      const installed = await writing({ store, run }, () =>
        runProjectCommand(command, { cwd: work, env, timeoutMs: TIMEOUT }, runner, 'setup'),
      )
      if (installed.exitCode !== 0 || installed.timedOut)
        throw new CliError(
          [
            `Setup failed in the build's worktree: ${command} ${installed.timedOut ? 'timed out' : `exited with ${installed.exitCode}`}.`,
            installed.output.trimEnd().split('\n').slice(-20).join('\n'),
          ]
            .filter(Boolean)
            .join('\n'),
          EXIT.refused,
          'ask the person for the command that installs what the checks need, then run wl config set setup "<command>", or wl config set setup none.',
        )
      ms += installed.durationMs
    }
    result = { ...setup, seconds: Math.round(ms / 1000) }
  }
  if (fingerprint(work, files.manifests) !== manifests)
    throw new CliError(
      'A manifest changed during setup.',
      EXIT.refused,
      'run the command again with the current manifest.',
    )
  // A resolver may have written the lockfile that the next attempt should test and commit.
  const after = setupCommand(config, work)
  appendEvent(store, run.id, root, {
    type: 'build.setup',
    command: after?.command ?? null,
    ...(runner.source ? { bindingSource: runner.source } : {}),
    manifests,
    locks: fingerprint(work, files.locks),
  })
  return result
}

/** An existing project with no lockfile only needs an install once it declares dependencies. */
function usesNpm(work: string): boolean {
  try {
    const pkg: unknown = JSON.parse(readFileSync(join(work, 'package.json'), 'utf8'))
    if (!pkg || typeof pkg !== 'object') return false
    const fields = pkg as Record<string, unknown>
    if (typeof fields.packageManager === 'string' && !fields.packageManager.startsWith('npm@'))
      return false
    return ['dependencies', 'devDependencies', 'optionalDependencies'].some((key) => {
      const dependencies = fields[key]
      return (
        dependencies && typeof dependencies === 'object' && Object.keys(dependencies).length > 0
      )
    })
  } catch {
    return false // The project's checks report an unreadable manifest.
  }
}
