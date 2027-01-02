// A project command can run in a chosen environment while the loop's own subprocesses stay local.

import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Config, readConfig } from '../check/config.js'
import { CliError, EXIT } from '../shared/errors.js'
import { repositoryRoots } from '../shared/git.js'
import { HEADLESS } from '../shared/headless.js'
import { untilCleaned } from '../shared/interrupt.js'
import { type CommandOptions, endOutside, runCommand } from '../shared/process.js'
import { oneLine } from '../shared/text.js'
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
function commandBinding(config: Config | null, point: string) {
  const bindings = config?.bindings
  if (
    !bindings ||
    typeof bindings !== 'object' ||
    Array.isArray(bindings) ||
    !Object.hasOwn(bindings, point)
  )
    return undefined
  return bindingsIn({
    bindings: { [point]: (bindings as Record<string, unknown>)[point] },
  })[0]
}

/**
 * A turn of an environment writes the settings of its own checkout, so it could choose this machine for
 * its checks. What counts then is what the main checkout says (#609).
 */
function trusted(folder: string, own: Config | null): string {
  // Only a linked checkout has a file here, and it is the only one that such a turn works in.
  if (!lstatSync(join(folder, '.git'), { throwIfNoEntry: false })?.isFile()) return folder
  const main = repositoryRoots(folder)?.main ?? folder
  const agent = commandBinding(own, 'run.agent') ?? commandBinding(readConfig(main), 'run.agent')
  return agent?.channel === 'command' ? main : folder
}

/** Where the commands of the project run: here, or in the environment that somebody bound. */
export const projectRunner = (root: string, env: NodeJS.ProcessEnv): ProjectRunner =>
  boundCommand('run.project', root, env)

/** The command of a point that says where something runs, or this machine without one. */
export function boundCommand(
  point: 'run.project' | 'run.agent',
  folder: string,
  env: NodeJS.ProcessEnv,
): ProjectRunner {
  try {
    const own = readUserConfig(storeRoot(env))
    const user = commandBinding(own, point)
    const root = trusted(folder, own)
    const repo = user ? undefined : commandBinding(readConfig(root), point)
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
      `ask the person to fix the ${point} binding.`,
    )
  }
}

/**
 * The environment could not start, so nothing is known about the command. A command can end with
 * any code, and that is why the wrapper says this in a file and not with its code.
 */
export class ProjectEnvironmentError extends CliError {}

/**
 * Run a command of the project where it belongs. Everything that runs the code of a change passes
 * here, so this is where the variables that it receives are limited.
 */
export async function runProjectCommand(
  command: string,
  given: CommandOptions,
  runner: ProjectRunner,
  /** Only the setup has to download something, so a wrapper can give a network to it alone (#508). */
  purpose: 'setup' | 'command' = 'command',
) {
  // Here, because everything that runs the code of a change passes through it.
  const records = { command: oneLine(command, 80), run: given.env?.[HEADLESS] }
  const options = { ...given, records, env: given.env && checkVariables(given.env) }
  const { source } = runner
  if (!source) return runCommand(command, options)
  return untilCleaned(async () => {
    // The names of a container are as those of a turn, so the same order removes it.
    const names = { run: records.run ?? '', turn: `wl-check-${randomBytes(6).toString('hex')}` }
    const ends = { source, directory: runner.directory ?? options.cwd, ...names }
    const folder = mkdtempSync(join(tmpdir(), 'wl-project-runner-'))
    const failure = join(folder, 'error')
    try {
      const result = await runCommand(source, {
        ...{ ...options, records: { ...records, ends } },
        // A detached trial must use the selected wrapper even if its script differs on the base.
        cwd: runner.directory ?? options.cwd,
        env: {
          ...options.env,
          WHOLELOOP_COMMAND: command,
          WHOLELOOP_PURPOSE: purpose,
          WHOLELOOP_WORKTREE: realpathSync(options.cwd),
          WHOLELOOP_WRAPPER_ERROR: failure,
          ...{ WHOLELOOP_RUN: names.run, WHOLELOOP_TURN: names.turn },
        },
      })
      // A wrapper that was ended by force had no time to remove what it started.
      if (result.exitCode === null) await endOutside(ends, options.env)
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
