// A project command can run in a chosen environment while the loop's own subprocesses stay local.

import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Config, readConfig } from '../check/config.js'
import { CliError, EXIT } from '../cli/errors.js'
import { untilCleaned } from '../shared/interrupt.js'
import { type CommandOptions, runCommand } from '../shared/process.js'
import { checkVariables } from '../shared/variables.js'
import { storeRoot } from '../state/location.js'
import { readUserConfig } from '../state/store.js'
import { bindingsIn } from './bindings.js'

export interface ProjectRunner {
  location: string
  source: string | null
  scope: 'repository' | 'user' | 'default'
  directory?: string
}

// A malformed declaration for an unrelated integration must not change local check execution.
function projectBinding(config: Config | null) {
  const bindings = config?.bindings
  if (
    !bindings ||
    typeof bindings !== 'object' ||
    Array.isArray(bindings) ||
    !Object.hasOwn(bindings, 'run.project')
  )
    return undefined
  return bindingsIn({
    bindings: { 'run.project': (bindings as Record<string, unknown>)['run.project'] },
  })[0]
}

export function projectRunner(root: string, env: NodeJS.ProcessEnv): ProjectRunner {
  try {
    const user = projectBinding(readUserConfig(storeRoot(env)))
    const repo = user ? undefined : projectBinding(readConfig(root))
    const binding = user ?? repo
    const scope = user ? 'user' : repo ? 'repository' : 'default'
    return binding?.channel === 'command'
      ? {
          location: binding.recipe ?? binding.source,
          source: binding.source,
          scope,
          directory: root,
        }
      : { location: 'local', source: null, scope }
  } catch (error) {
    throw new CliError(
      String(error instanceof Error ? error.message : error),
      EXIT.refused,
      'ask the person to fix the run.project binding.',
    )
  }
}

// A command can exit with any status, including 125 or 255. An out-of-band error file lets a
// wrapper report an unavailable environment without stealing any of the command's exit codes.
export class ProjectEnvironmentError extends CliError {}

export async function runProjectCommand(
  command: string,
  given: CommandOptions,
  runner: ProjectRunner,
  /** Only the setup has to download something, so a wrapper can give a network to it alone (#508). */
  purpose: 'setup' | 'command' = 'command',
) {
  // Here, because everything that runs the code of a change passes through it.
  const options = given.env ? { ...given, env: checkVariables(given.env) } : given
  const { source } = runner
  if (!source) return runCommand(command, options)
  return untilCleaned(async () => {
    const folder = mkdtempSync(join(tmpdir(), 'wl-project-runner-'))
    const failure = join(folder, 'error')
    try {
      const result = await runCommand(source, {
        ...options,
        // A detached trial must use the selected wrapper even if its script differs on the base.
        cwd: runner.directory ?? options.cwd,
        env: {
          ...options.env,
          WHOLELOOP_COMMAND: command,
          WHOLELOOP_PURPOSE: purpose,
          WHOLELOOP_WORKTREE: realpathSync(options.cwd),
          WHOLELOOP_WRAPPER_ERROR: failure,
        },
      })
      if (existsSync(failure)) {
        const reason =
          readFileSync(failure, 'utf8').trim() || 'The wrapper could not start the environment.'
        throw new ProjectEnvironmentError(
          [
            `Project environment unavailable (${runner.location}): ${reason}`,
            result.output.trimEnd().split('\n').slice(-20).join('\n'),
          ]
            .filter(Boolean)
            .join('\n'),
          EXIT.refused,
          'ask the person to fix the run.project environment, then run the command again.',
        )
      }
      return result
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })
}
